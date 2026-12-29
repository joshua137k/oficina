//! Mundo voxel: geração procedural por pedaços de 16 x 80 x 16, malhas com oclusão ambiente,
//! raio contra blocos e colisão de uma caixa (o jogador). Sem dependências.
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

const L: i32 = 16;
const ALT: i32 = 80;
const MAR: i32 = 28;
const VOLUME: usize = (16 * 16 * 80) as usize;

const AR: u8 = 0;
const RELVA: u8 = 1;
const TERRA: u8 = 2;
const PEDRA: u8 = 3;
const AREIA: u8 = 4;
const AGUA: u8 = 5;
const TRONCO: u8 = 6;
const FOLHAS: u8 = 7;
const NEVE: u8 = 8;
const VIDRO: u8 = 11;
const CARVAO: u8 = 12;
const OURO: u8 = 13;
const LUZ: u8 = 14;
const CACTO: u8 = 15;

const NATURAL: u8 = 0;
const ILHAS: u8 = 1;

#[derive(Clone, Copy, PartialEq)]
enum Bioma {
    Planicie,
    Floresta,
    Deserto,
    Frio,
}

// ---------- ruído ----------

fn mistura(x: i32, y: i32, z: i32, s: u32) -> u32 {
    let mut h = (x as u32).wrapping_mul(374_761_393)
        ^ (y as u32).wrapping_mul(668_265_263)
        ^ (z as u32).wrapping_mul(1_440_662_683)
        ^ s.wrapping_mul(2_246_822_519);
    h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    h ^ (h >> 16)
}

fn acaso(x: i32, y: i32, z: i32, s: u32) -> f32 {
    (mistura(x, y, z, s) >> 8) as f32 / 16_777_216.0
}

fn curva(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

fn lerp(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

/// Ruído de valores em 2D, de -1 a 1.
fn ruido2(x: f32, z: f32, s: u32) -> f32 {
    let (xi, zi) = (x.floor(), z.floor());
    let (u, v) = (curva(x - xi), curva(z - zi));
    let (xi, zi) = (xi as i32, zi as i32);
    let a = lerp(acaso(xi, 0, zi, s), acaso(xi + 1, 0, zi, s), u);
    let b = lerp(acaso(xi, 0, zi + 1, s), acaso(xi + 1, 0, zi + 1, s), u);
    lerp(a, b, v) * 2.0 - 1.0
}

fn ruido3(x: f32, y: f32, z: f32, s: u32) -> f32 {
    let (xf, yf, zf) = (x.floor(), y.floor(), z.floor());
    let (u, v, w) = (curva(x - xf), curva(y - yf), curva(z - zf));
    let (xi, yi, zi) = (xf as i32, yf as i32, zf as i32);
    let plano = |k: i32| {
        let a = lerp(acaso(xi, yi, zi + k, s), acaso(xi + 1, yi, zi + k, s), u);
        let b = lerp(acaso(xi, yi + 1, zi + k, s), acaso(xi + 1, yi + 1, zi + k, s), u);
        lerp(a, b, v)
    };
    lerp(plano(0), plano(1), w) * 2.0 - 1.0
}

fn fbm2(x: f32, z: f32, s: u32, oitavas: u32) -> f32 {
    let (mut soma, mut amp, mut f, mut total) = (0.0, 1.0, 1.0, 0.0);
    for i in 0..oitavas {
        soma += ruido2(x * f, z * f, s.wrapping_add(i * 101)) * amp;
        total += amp;
        amp *= 0.5;
        f *= 2.03;
    }
    soma / total
}

// ---------- geração ----------

struct Gerador {
    semente: u32,
    modo: u8,
}

impl Gerador {
    fn bioma(&self, x: i32, z: i32) -> Bioma {
        let t = fbm2(x as f32 / 190.0, z as f32 / 190.0, self.semente.wrapping_add(11), 3);
        let h = fbm2(x as f32 / 130.0, z as f32 / 130.0, self.semente.wrapping_add(23), 2);
        if t > 0.24 {
            Bioma::Deserto
        } else if t < -0.26 {
            Bioma::Frio
        } else if h > 0.06 {
            Bioma::Floresta
        } else {
            Bioma::Planicie
        }
    }

    fn altura(&self, x: i32, z: i32) -> i32 {
        if self.modo != NATURAL {
            return MAR + 1;
        }
        let (fx, fz) = (x as f32, z as f32);
        let continente = fbm2(fx / 240.0, fz / 240.0, self.semente, 4);
        let colinas = fbm2(fx / 56.0, fz / 56.0, self.semente.wrapping_add(5), 4);
        let monte = (fbm2(fx / 130.0, fz / 130.0, self.semente.wrapping_add(7), 3) * 1.8).clamp(0.0, 1.0);
        let crista = 1.0 - fbm2(fx / 70.0, fz / 70.0, self.semente.wrapping_add(9), 4).abs();
        let h = MAR as f32 + 4.0 + continente * 22.0 + colinas * 7.0 + monte * crista * crista * 34.0;
        (h as i32).clamp(4, ALT - 10)
    }

    fn gruta(&self, x: i32, y: i32, z: i32) -> bool {
        let s = self.semente.wrapping_add(41);
        let a = ruido3(x as f32 / 17.0, y as f32 / 12.0, z as f32 / 17.0, s);
        if a < 0.3 {
            return false;
        }
        a + ruido3(x as f32 / 8.0, y as f32 / 8.0, z as f32 / 8.0, s.wrapping_add(1)) * 0.35 > 0.46
    }

    /// Ilhas flutuantes: há chão onde a densidade passa o limite.
    fn denso(&self, x: i32, y: i32, z: i32) -> bool {
        if !(14..=62).contains(&y) {
            return false;
        }
        let queda = (y as f32 - 36.0) / 20.0;
        let base = ruido3(x as f32 / 34.0, y as f32 / 22.0, z as f32 / 34.0, self.semente);
        if base - queda * queda < 0.14 {
            return false;
        }
        base + ruido3(x as f32 / 11.0, y as f32 / 9.0, z as f32 / 11.0, self.semente.wrapping_add(3)) * 0.35
            - queda * queda
            > 0.22
    }

    fn minerio(&self, x: i32, y: i32, z: i32) -> u8 {
        let a = acaso(x >> 1, y >> 1, z >> 1, self.semente.wrapping_add(57));
        if y < 22 && a < 0.006 {
            OURO
        } else if a < 0.024 {
            CARVAO
        } else {
            PEDRA
        }
    }

    fn coluna(&self, x: i32, z: i32, fora: &mut [u8; ALT as usize]) {
        fora.fill(AR);
        if self.modo == ILHAS {
            let mut acima = 0; // blocos sólidos já postos por cima, seguidos
            for y in (0..ALT).rev() {
                if self.denso(x, y, z) {
                    fora[y as usize] = match acima {
                        0 => RELVA,
                        1..=3 => TERRA,
                        _ => self.minerio(x, y, z),
                    };
                    acima += 1;
                } else {
                    acima = 0;
                }
            }
            return;
        }
        let h = self.altura(x, z);
        let bioma = self.bioma(x, z);
        let praia = self.modo == NATURAL && h <= MAR + 1;
        for y in 0..=h {
            let fundo = h - y;
            let mut t = if fundo > 3 { self.minerio(x, y, z) } else { TERRA };
            if praia || bioma == Bioma::Deserto {
                if fundo <= 3 {
                    t = AREIA;
                }
            } else if fundo == 0 {
                t = if h > 56 || bioma == Bioma::Frio { NEVE } else { RELVA };
            }
            if h > 50 && fundo <= 3 && h <= 56 && bioma != Bioma::Frio {
                t = if fundo == 0 && acaso(x, 1, z, self.semente) < 0.5 { RELVA } else { PEDRA };
            }
            // as grutas não abrem buracos por baixo do mar
            if self.modo == NATURAL && y > 2 && (h > MAR + 2 || fundo > 6) && self.gruta(x, y, z) {
                t = AR;
            }
            fora[y as usize] = t;
        }
        if self.modo == NATURAL {
            for y in (h + 1)..=MAR {
                fora[y as usize] = AGUA;
            }
        }
    }

    /// Chão onde pode nascer uma árvore: (altura, tipo do chão). Não depende dos pedaços já feitos.
    fn chao_de_planta(&self, x: i32, z: i32) -> Option<(i32, u8)> {
        if self.modo == ILHAS {
            return (14..=62).rev().find(|&y| self.denso(x, y, z)).map(|y| (y, RELVA));
        }
        let h = self.altura(x, z);
        if h <= MAR + 1 || h > 52 || (self.modo == NATURAL && self.gruta(x, h, z)) {
            return None;
        }
        Some((h, if self.bioma(x, z) == Bioma::Deserto { AREIA } else { RELVA }))
    }

    fn pedaco(&self, cx: i32, cz: i32) -> Vec<u8> {
        let mut dados = vec![AR; VOLUME];
        let mut col = [AR; ALT as usize];
        for z in 0..L {
            for x in 0..L {
                self.coluna(cx * L + x, cz * L + z, &mut col);
                for y in 0..ALT {
                    dados[indice(x, y, z)] = col[y as usize];
                }
            }
        }
        if self.modo != NATURAL && self.modo != ILHAS {
            return dados;
        }
        // árvores: olha também para 2 blocos à volta, para as copas atravessarem os limites
        let por = |dados: &mut Vec<u8>, x: i32, y: i32, z: i32, t: u8, por_cima: bool| {
            let (lx, lz) = (x - cx * L, z - cz * L);
            if (0..L).contains(&lx) && (0..L).contains(&lz) && (0..ALT).contains(&y) {
                let i = indice(lx, y, lz);
                if por_cima || dados[i] == AR {
                    dados[i] = t;
                }
            }
        };
        for z in (cz * L - 2)..(cz * L + L + 2) {
            for x in (cx * L - 2)..(cx * L + L + 2) {
                let a = acaso(x, 0, z, self.semente.wrapping_add(31));
                if a > 0.045 {
                    continue;
                }
                let bioma = self.bioma(x, z);
                let densidade = match bioma {
                    Bioma::Floresta => 0.045,
                    Bioma::Planicie => 0.004,
                    Bioma::Frio => 0.012,
                    Bioma::Deserto => 0.005,
                };
                if a > densidade {
                    continue;
                }
                let Some((h, chao)) = self.chao_de_planta(x, z) else {
                    continue;
                };
                let alto = 4 + (mistura(x, 7, z, self.semente) % 3) as i32;
                if chao == AREIA {
                    for k in 1..=(alto - 2) {
                        por(&mut dados, x, h + k, z, CACTO, true);
                    }
                    continue;
                }
                let topo = h + alto;
                for dy in -2i32..=1 {
                    let r: i32 = if dy < 0 { 2 } else { 1 };
                    for dz in -r..=r {
                        for dx in -r..=r {
                            let canto = dx.abs() == r && dz.abs() == r;
                            if canto && (dy == 1 || mistura(x + dx, topo + dy, z + dz, self.semente) & 1 == 0) {
                                continue;
                            }
                            por(&mut dados, x + dx, topo + dy, z + dz, FOLHAS, false);
                        }
                    }
                }
                for k in 1..alto {
                    por(&mut dados, x, h + k, z, TRONCO, true);
                }
            }
        }
        dados
    }
}

fn indice(x: i32, y: i32, z: i32) -> usize {
    (y * 256 + z * 16 + x) as usize
}

// ---------- malhas ----------

#[derive(Default)]
struct Malha {
    posicao: Vec<f32>,
    normal: Vec<f32>,
    cor: Vec<f32>,
    indices: Vec<u32>,
    min_y: f32,
    max_y: f32,
}

struct Face {
    n: [i32; 3],
    cantos: [[i32; 3]; 4],
}

// cantos no sentido contrário aos ponteiros do relógio, visto de fora
const FACES: [Face; 6] = [
    Face { n: [1, 0, 0], cantos: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
    Face { n: [-1, 0, 0], cantos: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
    Face { n: [0, 1, 0], cantos: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
    Face { n: [0, -1, 0], cantos: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
    Face { n: [0, 0, 1], cantos: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
    Face { n: [0, 0, -1], cantos: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

/// Cor em sRGB (0-255) de um tipo, conforme a face: 2 topo, 3 fundo, o resto lados.
fn paleta(t: u8, face: usize) -> [u8; 3] {
    let topo = face == 2;
    match t {
        RELVA if topo => [104, 170, 66],
        RELVA => [128, 112, 62],
        TERRA => [134, 96, 66],
        PEDRA => [128, 128, 134],
        AREIA => [220, 204, 144],
        AGUA => [52, 118, 200],
        TRONCO if topo || face == 3 => [176, 140, 90],
        TRONCO => [104, 74, 46],
        FOLHAS => [62, 128, 52],
        NEVE => [236, 242, 250],
        9 => [188, 146, 92],   // tábuas
        10 => [170, 82, 66],   // tijolo
        VIDRO => [190, 232, 240],
        CARVAO => [62, 62, 68],
        OURO => [214, 176, 70],
        LUZ => [255, 224, 150],
        CACTO => [72, 140, 70],
        _ => [255, 0, 255],
    }
}

fn opaco(t: u8) -> bool {
    t != AR && t != AGUA && t != VIDRO
}

fn solido(t: u8) -> bool {
    t != AR && t != AGUA
}

#[wasm_bindgen]
pub struct Voxel {
    gerador: Gerador,
    pedacos: HashMap<(i32, i32), Vec<u8>>,
    alteracoes: HashMap<(i32, i32), HashMap<usize, u8>>,
    opaca: Malha,
    transparente: Malha,
}

#[wasm_bindgen]
impl Voxel {
    /// modo: 0 natural, 1 ilhas flutuantes, 2 plano
    #[wasm_bindgen(constructor)]
    pub fn new(semente: u32, modo: u8) -> Voxel {
        Voxel {
            gerador: Gerador { semente, modo },
            pedacos: HashMap::new(),
            alteracoes: HashMap::new(),
            opaca: Malha::default(),
            transparente: Malha::default(),
        }
    }

    fn garantir(&mut self, cx: i32, cz: i32) {
        if self.pedacos.contains_key(&(cx, cz)) {
            return;
        }
        let mut dados = self.gerador.pedaco(cx, cz);
        if let Some(a) = self.alteracoes.get(&(cx, cz)) {
            for (&i, &t) in a {
                dados[i] = t;
            }
        }
        self.pedacos.insert((cx, cz), dados);
    }

    /// Tira da memória os blocos gerados longe de (cx, cz). As mudanças do jogador ficam.
    pub fn descartar_longe(&mut self, cx: i32, cz: i32, raio: i32) {
        self.pedacos.retain(|&(x, z), _| (x - cx).abs().max((z - cz).abs()) <= raio);
    }

    pub fn pedacos_em_memoria(&self) -> u32 {
        self.pedacos.len() as u32
    }

    pub fn obter(&mut self, x: i32, y: i32, z: i32) -> u8 {
        if y < 0 {
            return PEDRA;
        }
        if y >= ALT {
            return AR;
        }
        let chave = (x.div_euclid(L), z.div_euclid(L));
        self.garantir(chave.0, chave.1);
        self.pedacos[&chave][indice(x.rem_euclid(L), y, z.rem_euclid(L))]
    }

    /// Muda um bloco. A mudança fica guardada mesmo que o pedaço não esteja em memória.
    pub fn definir(&mut self, x: i32, y: i32, z: i32, t: u8) -> bool {
        if !(0..ALT).contains(&y) || t > CACTO {
            return false;
        }
        let chave = (x.div_euclid(L), z.div_euclid(L));
        let i = indice(x.rem_euclid(L), y, z.rem_euclid(L));
        self.alteracoes.entry(chave).or_default().insert(i, t);
        if let Some(p) = self.pedacos.get_mut(&chave) {
            p[i] = t;
        }
        true
    }

    /// Todas as mudanças: [x, y, z, tipo, x, y, z, tipo, ...]
    pub fn alteracoes(&self) -> Vec<i32> {
        let mut fora = Vec::new();
        for (&(cx, cz), mapa) in &self.alteracoes {
            for (&i, &t) in mapa {
                let i = i as i32;
                fora.extend_from_slice(&[cx * L + (i & 15), i >> 8, cz * L + ((i >> 4) & 15), t as i32]);
            }
        }
        fora
    }

    /// Altura do chão em (x, z): o y logo acima do bloco sólido mais alto.
    pub fn altura(&mut self, x: i32, z: i32) -> i32 {
        for y in (0..ALT).rev() {
            if solido(self.obter(x, y, z)) {
                return y + 1;
            }
        }
        0
    }

    /// Cria as malhas de um pedaço. Lê-as com malha_posicao(...) etc. Devolve o número de triângulos.
    pub fn malha(&mut self, cx: i32, cz: i32) -> u32 {
        for dz in -1..=1 {
            for dx in -1..=1 {
                self.garantir(cx + dx, cz + dz);
            }
        }
        // cópia com uma margem de 1 bloco, para não procurar vizinhos no HashMap
        const W: usize = 18;
        const A: usize = ALT as usize + 2;
        let mut b = vec![AR; W * W * A];
        for z in -1..=L {
            for x in -1..=L {
                let p = &self.pedacos[&(cx + x.div_euclid(L), cz + z.div_euclid(L))];
                let (lx, lz) = (x.rem_euclid(L), z.rem_euclid(L));
                let base = (z + 1) as usize * W + (x + 1) as usize;
                b[base] = PEDRA; // por baixo do mundo não se desenha
                for y in 0..ALT {
                    b[(y + 1) as usize * W * W + base] = p[indice(lx, y, lz)];
                }
            }
        }
        self.opaca = Malha { min_y: ALT as f32, ..Malha::default() };
        self.transparente = Malha { min_y: ALT as f32, ..Malha::default() };
        let ler = |x: i32, y: i32, z: i32| -> u8 { b[(y + 1) as usize * W * W + (z + 1) as usize * W + (x + 1) as usize] };
        // sRGB -> linear, uma vez
        let mut linear = [0.0f32; 256];
        for (i, v) in linear.iter_mut().enumerate() {
            *v = (i as f32 / 255.0).powf(2.2);
        }
        for y in 0..ALT {
            for z in 0..L {
                for x in 0..L {
                    let t = ler(x, y, z);
                    if t == AR {
                        continue;
                    }
                    let (wx, wz) = (cx * L + x, cz * L + z);
                    let variacao = 0.9 + acaso(wx, y, wz, 99) * 0.2;
                    for (f, face) in FACES.iter().enumerate() {
                        let [nx, ny, nz] = face.n;
                        let vizinho = ler(x + nx, y + ny, z + nz);
                        let visivel = match t {
                            AGUA => vizinho == AR,
                            VIDRO => !opaco(vizinho) && vizinho != VIDRO,
                            _ => !opaco(vizinho),
                        };
                        if !visivel {
                            continue;
                        }
                        let claro = t == AGUA || t == VIDRO;
                        let alfa = match t {
                            AGUA => 0.66,
                            VIDRO => 0.3,
                            LUZ => 0.0, // o shader lê isto como "brilha"
                            _ => 1.0,
                        };
                        let rgb = paleta(t, f);
                        let baixa = t == AGUA && ler(x, y + 1, z) != AGUA;
                        let mut oclusao = [3u8; 4];
                        let m = if claro { &mut self.transparente } else { &mut self.opaca };
                        let primeiro = (m.posicao.len() / 3) as u32;
                        for (k, c) in face.cantos.iter().enumerate() {
                            if !claro && t != LUZ {
                                // os dois eixos da face, para o lado deste canto
                                let mut d = [[0i32; 3]; 2];
                                let mut e = 0;
                                for eixo in 0..3 {
                                    if face.n[eixo] == 0 {
                                        d[e][eixo] = if c[eixo] == 1 { 1 } else { -1 };
                                        e += 1;
                                    }
                                }
                                let cheio = |ax: i32, ay: i32, az: i32| {
                                    let yy = y + ny + ay;
                                    yy < ALT + 1 && opaco(ler(x + nx + ax, yy.min(ALT), z + nz + az))
                                };
                                let a = cheio(d[0][0], d[0][1], d[0][2]) as u8;
                                let bb = cheio(d[1][0], d[1][1], d[1][2]) as u8;
                                let canto = cheio(d[0][0] + d[1][0], d[0][1] + d[1][1], d[0][2] + d[1][2]) as u8;
                                oclusao[k] = if a == 1 && bb == 1 { 0 } else { 3 - (a + bb + canto) };
                            }
                            let py = (y + c[1]) as f32 - if baixa && c[1] == 1 { 0.12 } else { 0.0 };
                            m.min_y = m.min_y.min(py);
                            m.max_y = m.max_y.max(py);
                            m.posicao.extend_from_slice(&[(wx + c[0]) as f32, py, (wz + c[2]) as f32]);
                            m.normal.extend_from_slice(&[nx as f32, ny as f32, nz as f32]);
                            let s = [0.38, 0.58, 0.78, 1.0][oclusao[k] as usize] * variacao;
                            m.cor.extend_from_slice(&[
                                linear[rgb[0] as usize] * s,
                                linear[rgb[1] as usize] * s,
                                linear[rgb[2] as usize] * s,
                                alfa,
                            ]);
                        }
                        // a diagonal do quadrado segue a oclusão, para não fazer riscas
                        let ordem: [u32; 6] = if oclusao[0] + oclusao[2] >= oclusao[1] + oclusao[3] {
                            [0, 1, 2, 0, 2, 3]
                        } else {
                            [1, 2, 3, 1, 3, 0]
                        };
                        m.indices.extend(ordem.iter().map(|&i| primeiro + i));
                    }
                }
            }
        }
        ((self.opaca.indices.len() + self.transparente.indices.len()) / 3) as u32
    }

    pub fn malha_posicao(&mut self, transparente: bool) -> Vec<f32> {
        std::mem::take(&mut self.escolher(transparente).posicao)
    }
    pub fn malha_normal(&mut self, transparente: bool) -> Vec<f32> {
        std::mem::take(&mut self.escolher(transparente).normal)
    }
    pub fn malha_cor(&mut self, transparente: bool) -> Vec<f32> {
        std::mem::take(&mut self.escolher(transparente).cor)
    }
    pub fn malha_indices(&mut self, transparente: bool) -> Vec<u32> {
        std::mem::take(&mut self.escolher(transparente).indices)
    }
    /// [y mínimo, y máximo] da malha.
    pub fn malha_limites(&mut self, transparente: bool) -> Vec<f32> {
        let m = self.escolher(transparente);
        vec![m.min_y, m.max_y]
    }

    fn escolher(&mut self, transparente: bool) -> &mut Malha {
        if transparente {
            &mut self.transparente
        } else {
            &mut self.opaca
        }
    }

    /// Primeiro bloco no caminho de um raio: [x, y, z, nx, ny, nz, distância, tipo], ou vazio.
    #[allow(clippy::too_many_arguments)]
    pub fn raio(&mut self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max: f32) -> Vec<f32> {
        let comp = (dx * dx + dy * dy + dz * dz).sqrt();
        if !(comp > 1e-6) {
            return Vec::new();
        }
        let d = [dx / comp, dy / comp, dz / comp];
        let o = [ox, oy, oz];
        let mut c = [ox.floor() as i32, oy.floor() as i32, oz.floor() as i32];
        let mut passo = [0i32; 3];
        let mut proximo = [f32::INFINITY; 3];
        let mut delta = [f32::INFINITY; 3];
        for e in 0..3 {
            if d[e] > 1e-8 {
                passo[e] = 1;
                delta[e] = 1.0 / d[e];
                proximo[e] = (c[e] as f32 + 1.0 - o[e]) * delta[e];
            } else if d[e] < -1e-8 {
                passo[e] = -1;
                delta[e] = -1.0 / d[e];
                proximo[e] = (o[e] - c[e] as f32) * delta[e];
            }
        }
        for _ in 0..1024 {
            let e = if proximo[0] < proximo[1] && proximo[0] < proximo[2] {
                0
            } else if proximo[1] < proximo[2] {
                1
            } else {
                2
            };
            let dist = proximo[e];
            if dist > max {
                break;
            }
            c[e] += passo[e];
            proximo[e] += delta[e];
            if c[1] < 0 {
                break;
            }
            let t = self.obter(c[0], c[1], c[2]);
            if solido(t) {
                let mut n = [0.0f32; 3];
                n[e] = -passo[e] as f32;
                return vec![c[0] as f32, c[1] as f32, c[2] as f32, n[0], n[1], n[2], dist, t as f32];
            }
        }
        Vec::new()
    }

    fn colide(&mut self, p: [f32; 3], meia: f32, alto: f32) -> bool {
        const E: f32 = 1e-4;
        for y in (p[1] + E).floor() as i32..=(p[1] + alto - E).floor() as i32 {
            for z in (p[2] - meia + E).floor() as i32..=(p[2] + meia - E).floor() as i32 {
                for x in (p[0] - meia + E).floor() as i32..=(p[0] + meia - E).floor() as i32 {
                    if solido(self.obter(x, y, z)) {
                        return true;
                    }
                }
            }
        }
        false
    }

    /// Move uma caixa (posição = centro dos pés) sem atravessar blocos.
    /// Devolve [x, y, z, marcas]: 1 no chão, 2 bateu no teto, 4 bateu numa parede.
    #[allow(clippy::too_many_arguments)]
    pub fn mover(&mut self, x: f32, y: f32, z: f32, meia: f32, alto: f32, dx: f32, dy: f32, dz: f32) -> Vec<f32> {
        let mut p = [x, y, z];
        // puseram um bloco em cima de quem aqui está: sobe até sair
        if self.colide(p, meia, alto) {
            return vec![x, y.floor() + 1.001, z, 0.0];
        }
        let passos = ((dx.abs().max(dy.abs()).max(dz.abs()) / 0.4).ceil() as i32).clamp(1, 64);
        let mut d = [dx / passos as f32, dy / passos as f32, dz / passos as f32];
        let mut marcas = 0u32;
        const FOLGA: f32 = 0.001;
        for _ in 0..passos {
            for e in [1usize, 0, 2] {
                if d[e] == 0.0 {
                    continue;
                }
                let mut q = p;
                q[e] += d[e];
                if !self.colide(q, meia, alto) {
                    p = q;
                    continue;
                }
                // encosta à face do bloco que travou
                let junto = if e == 1 {
                    if d[e] < 0.0 {
                        q[1].floor() + 1.0 + FOLGA
                    } else {
                        (q[1] + alto).floor() - alto - FOLGA
                    }
                } else if d[e] > 0.0 {
                    (q[e] + meia).floor() - meia - FOLGA
                } else {
                    (q[e] - meia).floor() + 1.0 + meia + FOLGA
                };
                let mut r = p;
                r[e] = junto;
                if (junto - p[e]) * d[e] > 0.0 && !self.colide(r, meia, alto) {
                    p = r;
                }
                marcas |= if e != 1 {
                    4
                } else if d[e] < 0.0 {
                    1
                } else {
                    2
                };
                d[e] = 0.0;
            }
        }
        vec![p[0], p[1], p[2], marcas as f32]
    }
}
