//! A física da Oficina (Oficina/Fisica/nucleo) com o mesmo contrato do Mundo3D do Rapier.
//! Só entra nos jogos com default = ["fisicareal"] (projeto.json: "fisica": "real" ou "preciso").
use fisica::colisao3::*;
use fisica::d3::{Atuador3, Coord3, Junta3, Malha3, Mundo3};
use fisica::mat::*;
use fisica::{Modo, FIXO};
use wasm_bindgen::prelude::*;

const PASSO: usize = 8;
/// Folga que o personagem mantém das paredes, e quanto procura chão por baixo (em alturas dele).
const PELE: f64 = 0.01;
const COLAR: f64 = 0.2;
const RAMPA: f64 = 0.7071;

#[derive(Clone, Copy, PartialEq)]
enum Tipo {
    Livre,
    Fixo,
    Dinamico,
    Cinematico,
    Malha,
}

/// Uma junta do jogo: as linhas e os atuadores que ela ocupa no núcleo.
#[derive(Default)]
struct Junta {
    tipo: u32,
    /// Suporte (FIXO: o mundo) e peça.
    corpos: [usize; 2],
    juntas: Vec<usize>,
    atuadores: Vec<usize>,
    motor: Option<usize>,
    limite: Option<usize>,
    coord: Option<Coord3>,
    /// Sítio da junta na peça.
    ponto: V3,
    /// Outras juntas de que esta depende (mímica).
    de: [u32; 2],
    ang: f64,
    leitura: Vec<f32>,
}

/// O id de um corpo é o índice do corpo e da forma no mundo; os lugares vagos voltam a ser usados.
#[wasm_bindgen]
pub struct Mundo3DReal {
    m: Mundo3,
    tipo: Vec<Tipo>,
    livres: Vec<u32>,
    /// Para onde vai cada corpo cinemático no próximo passo.
    alvo: Vec<V3>,
    antes: Vec<[f32; 7]>,
    agora: Vec<[f32; 7]>,
    saida: Vec<f32>,
    pares: Vec<(u32, u32, u32)>,
    toques: Vec<(u32, u32, u32)>,
    eventos: Vec<u32>,
    falhas: u32,
    /// Por corpo: travão da velocidade e da rotação (1/s).
    travao: Vec<(f64, f64)>,
    juntas: Vec<Option<Junta>>,
    /// Pares sem choque, um por junta.
    pares_junta: Vec<(u32, (usize, usize))>,
}

fn f(x: f32) -> f64 { x as f64 }

#[wasm_bindgen]
impl Mundo3DReal {
    /// `preciso`: contacto duro, com o instante de cada choque. Mais lento.
    #[wasm_bindgen(constructor)]
    pub fn new(gx: f32, gy: f32, gz: f32, preciso: bool) -> Mundo3DReal {
        let mut m = Mundo3::novo(if preciso { Modo::Preciso } else { Modo::Jogo });
        m.gravidade = v3(f(gx), f(gy), f(gz));
        Mundo3DReal {
            m, tipo: vec![], livres: vec![], alvo: vec![], antes: vec![], agora: vec![], saida: vec![], pares: vec![], toques: vec![], eventos: vec![], falhas: 0, travao: vec![], juntas: vec![], pares_junta: vec![],
        }
    }

    /// O mesmo `p` do Mundo3D. O cilindro é um prisma de 16 lados.
    pub fn criar(&mut self, p: &[f32]) -> u32 {
        let (a, b, c) = (f(p[8]), f(p[9]), f(p[10]));
        let g = match p[1] as u32 {
            1 => Geo3::Esfera { c: V3::ZERO, r: a },
            2 => Geo3::Capsula { a: v3(0., -b, 0.), b: v3(0., b, 0.), r: a },
            3 => {
                let k = Convexo::cilindro(a, b, 16);
                Geo3::Convexo(Convexo::novo(k.v.iter().map(|v| v3(v[0], v[2], -v[1])).collect(), k.faces))
            }
            _ => Geo3::Convexo(Convexo::caixa(v3(a, b, c))),
        };
        let r = v3(f(p[5]), f(p[6]), f(p[7]));
        let q = if r.norma() > 1e-9 { Quat::eixo(r, r.norma()) } else { Quat::ID };
        let mut forma = Forma3::nova(0, g).atrito(f(p[12])).ressalto(f(p[13]));
        forma.sensor = p[14] > 0.;
        let tipo = match p[0] as u32 { 0 => Tipo::Fixo, 2 => Tipo::Cinematico, _ => Tipo::Dinamico };
        self.registar(tipo, forma, v3(f(p[2]), f(p[3]), f(p[4])), q, f(p[11]), p[15] > 0.)
    }

    /// Cenário fixo de triângulos. O lado de fora é o da normal. Devolve o id, ou -1 se a malha não serve.
    #[allow(clippy::too_many_arguments)]
    pub fn criar_malha(&mut self, vertices: &[f32], indices: &[u32], x: f32, y: f32, z: f32, atrito: f32, ressalto: f32) -> i32 {
        let n = vertices.len() / 3;
        if n == 0 || indices.len() < 3 || indices.iter().any(|&i| i as usize >= n) {
            return -1;
        }
        let v = vertices.chunks_exact(3).map(|p| v3(f(p[0]), f(p[1]), f(p[2]))).collect();
        let t = indices.chunks_exact(3).map(|t| [t[0] as usize, t[1] as usize, t[2] as usize]).collect();
        // grupo 0: esta forma só dá o atrito e o ressalto; quem toca é a malha
        let mut forma = Forma3::esfera(0, 1e-6).atrito(f(atrito)).ressalto(f(ressalto));
        forma.grupo = 0;
        let id = self.registar(Tipo::Malha, forma, v3(f(x), f(y), f(z)), Quat::ID, 0., false);
        self.m.malhas.push(Malha3::nova(id as usize, v, t));
        id as i32
    }

    pub fn remover(&mut self, id: u32) {
        let i = id as usize;
        if self.tipo(id) == Tipo::Livre {
            return;
        }
        for j in 0..self.juntas.len() as u32 {
            if self.juntas[j as usize].as_ref().is_some_and(|x| x.corpos.contains(&i)) {
                self.remover_junta(j);
            }
        }
        self.tipo[i] = Tipo::Livre;
        self.m.congelar(i, v3(0., -1e6, 0.), Quat::ID);
        let mut vazia = Forma3::esfera(i, 1e-6);
        (vazia.grupo, vazia.mascara) = (0, 0);
        self.m.formas[i] = vazia;
        self.m.malhas.retain(|m| m.forma != i);
        self.m.contactos.retain(|c| c.fa != i && c.fb != i);
        self.pares.retain(|p| p.0 != id && p.1 != id);
        self.toques.retain(|p| p.0 != id && p.1 != id);
        self.livres.push(id);
    }

    pub fn passo(&mut self, dt: f32) {
        let dt = f(dt);
        let base = if self.m.modo == Modo::Jogo { dt / 4. } else { dt };
        let n = (dt / base.min(self.m.passo_maximo())).ceil().clamp(1., 64.);
        let moveis: Vec<usize> = (0..self.tipo.len()).filter(|&i| self.tipo[i] == Tipo::Cinematico).collect();
        for &i in &moveis {
            self.m.v[i] = (self.alvo[i] - self.m.pos(i)) * (1. / dt);
        }
        let ha_juntas = self.juntas.iter().any(Option::is_some);
        self.m.medir = ha_juntas;
        self.m.zerar_reacoes();
        for j in self.juntas.iter().flatten().filter(|j| j.tipo == 7) {
            // o que está agarrado não fica a baloiçar para sempre
            self.m.pi[j.corpos[1]] = self.m.pi[j.corpos[1]] * (-3. * dt).exp();
        }
        for (i, &(l, a)) in self.travao.iter().enumerate() {
            if (l > 0. || a > 0.) && self.tipo[i] == Tipo::Dinamico && !self.m.dorme(i) {
                self.m.v[i] = self.m.v[i] * (-l * dt).exp();
                self.m.pi[i] = self.m.pi[i] * (-a * dt).exp();
            }
        }
        let mut novos = std::mem::take(&mut self.toques);
        for k in 0..n as usize {
            if self.m.passo_seguro(dt / n, 0).is_err() {
                self.falhas += 1;
            }
            for &i in &moveis {
                let x = self.m.pos(i) + (self.alvo[i] - self.m.pos(i)) * (1. / (n - k as f64));
                self.m.q[7 * i..7 * i + 3].copy_from_slice(&x.0);
            }
            for c in &self.m.contactos {
                if self.m.formas[c.fa].sensor || self.m.formas[c.fb].sensor {
                    continue;
                }
                if c.d1[0] + c.d2[0] > 0. || self.folga(c) < 1e-3 {
                    novos.push((c.a.min(c.b) as u32, c.a.max(c.b) as u32, 0));
                }
            }
        }
        self.m.aplicadas.clear();
        if ha_juntas {
            self.ler_juntas();
        }
        for &i in &moveis {
            self.m.v[i] = V3::ZERO;
        }
        for i in 0..self.tipo.len() {
            self.antes[i] = self.agora[i];
            self.agora[i] = self.ler(i);
        }
        // o que adormeceu continua a tocar no que tocava
        novos.extend(self.pares.iter().filter(|p| p.2 == 0 && self.parados(p.0, p.1)));
        self.m.descansar(dt);
        self.sensores(&mut novos);
        self.recolher_eventos(novos);
    }

    /// Escreve na saída as posições entre o penúltimo e o último passo (alfa 0..1).
    pub fn interpolar(&mut self, alfa: f32) {
        for i in 0..self.tipo.len() {
            let (p, q) = (self.antes[i], self.agora[i]);
            let sinal = if (3..7).map(|k| p[k] * q[k]).sum::<f32>() < 0. { -1. } else { 1. };
            let mut r = [0f32; 7];
            for k in 0..7 {
                r[k] = p[k] + (q[k] * if k > 2 { sinal } else { 1. } - p[k]) * alfa;
            }
            let n = r[3..].iter().map(|x| x * x).sum::<f32>().sqrt().max(1e-6);
            r[3..].iter_mut().for_each(|x| *x /= n);
            self.escrever(i, r);
        }
    }

    pub fn ponteiro(&self) -> *const f32 { self.saida.as_ptr() }
    pub fn comprimento(&self) -> usize { self.saida.len() }

    /// [x, y, z, qx, qy, qz, qw, vx, vy, vz, wx, wy, wz]
    pub fn estado(&self, id: u32) -> Vec<f32> {
        if self.tipo(id) == Tipo::Livre {
            return vec![];
        }
        let mut e = self.ler(id as usize).to_vec();
        e.extend(self.m.v[id as usize].0.map(|x| x as f32));
        e.extend(self.roda(id as usize).0.map(|x| x as f32));
        e
    }

    pub fn velocidade(&mut self, id: u32, vx: f32, vy: f32, vz: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            self.m.acordar(id as usize);
            self.m.v[id as usize] = v3(f(vx), f(vy), f(vz));
        }
    }

    pub fn impulso(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            let i = id as usize;
            self.m.acordar(i);
            self.m.v[i] += v3(f(x), f(y), f(z)) * (1. / self.m.massa[i]);
        }
    }

    /// Força constante durante o próximo passo, no centro ou num ponto do mundo (`no_ponto`), mais um binário. Várias somam-se.
    #[allow(clippy::too_many_arguments)]
    pub fn forca(&mut self, id: u32, x: f32, y: f32, z: f32, no_ponto: bool, px: f32, py: f32, pz: f32, bx: f32, by: f32, bz: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            let i = id as usize;
            self.m.acordar(i);
            if self.m.aplicadas.len() <= i {
                self.m.aplicadas.resize(self.m.n(), (V3::ZERO, V3::ZERO));
            }
            let fo = v3(f(x), f(y), f(z));
            let mut b = v3(f(bx), f(by), f(bz));
            if no_ponto {
                b += (v3(f(px), f(py), f(pz)) - self.m.pos(i)).cruz(fo);
            }
            self.m.aplicadas[i].0 += fo;
            self.m.aplicadas[i].1 += b;
        }
    }

    /// Travão do ar e do atrito interno (1/s), na velocidade e na rotação. 0: nenhum.
    pub fn amortecer(&mut self, id: u32, linear: f32, angular: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            self.travao[id as usize] = (f(linear).max(0.), f(angular).max(0.));
        }
    }

    /// Impulso num ponto do mundo: também faz rodar.
    #[allow(clippy::too_many_arguments)]
    pub fn impulso_em(&mut self, id: u32, x: f32, y: f32, z: f32, px: f32, py: f32, pz: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            self.impulso(id, x, y, z);
            let i = id as usize;
            let b = (v3(f(px), f(py), f(pz)) - self.m.pos(i)).cruz(v3(f(x), f(y), f(z)));
            self.impulso_rodar(id, b[0] as f32, b[1] as f32, b[2] as f32);
        }
    }

    /// Impulso de rotação (N·m·s), no mundo.
    pub fn impulso_rodar(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if self.tipo(id) == Tipo::Dinamico {
            let i = id as usize;
            self.m.acordar(i);
            let l = self.m.quat(i).mat().tv(v3(f(x), f(y), f(z)));
            self.m.pi[i] += l;
        }
    }

    /// Corpos da mesma equipa (1 a 31) não chocam entre si. 0: chocam com todos.
    pub fn equipa(&mut self, id: u32, n: u32) {
        if self.tipo(id) == Tipo::Livre {
            return;
        }
        let i = id as usize;
        let f = &mut self.m.formas[i];
        if f.grupo == 0 && f.mascara == 0 {
            return; // a forma de uma malha: quem toca é a malha
        }
        (f.grupo, f.mascara) = if n == 0 || n > 31 { (1, u32::MAX) } else { (1 << n, !(1 << n)) };
        self.m.acordar(i);
    }

    /// Camadas: «sou» são os bits das camadas deste corpo, «choco» os das camadas com que choca. Dois corpos chocam se cada um aceitar o outro.
    pub fn camadas(&mut self, id: u32, sou: u32, choco: u32) {
        if self.tipo(id) == Tipo::Livre {
            return;
        }
        let i = id as usize;
        let f = &mut self.m.formas[i];
        if f.grupo == 0 && f.mascara == 0 {
            return;
        }
        (f.grupo, f.mascara) = (sou, choco);
        self.m.acordar(i);
    }

    pub fn massa(&self, id: u32) -> f32 { if self.tipo(id) == Tipo::Dinamico { self.m.massa[id as usize] as f32 } else { 0. } }

    /// p = [tipo, suporte (-1: o mundo), peça, x, y, z (ponto), ex, ey, ez (eixo), chocam, x2, y2, z2, comprimento]
    /// tipo: 0 soldada, 1 dobradiça, 2 calha, 3 rótula, 4 cilíndrica (roda e desliza), 5 corda (ponto no suporte, ponto 2 na peça).
    /// Devolve o id da junta, ou -1.
    pub fn criar_junta(&mut self, p: &[f32]) -> i32 {
        let serve = |s: &Self, x: f32| x >= 0. && s.tipo(x as u32) != Tipo::Livre;
        if !serve(self, p[2]) || (p[1] >= 0. && !serve(self, p[1])) || p[1] == p[2] {
            return -1;
        }
        let (s, b) = (if p[1] < 0. { FIXO } else { p[1] as usize }, p[2] as usize);
        let (x, e, x2) = (v3(f(p[3]), f(p[4]), f(p[5])), v3(f(p[6]), f(p[7]), f(p[8])), v3(f(p[10]), f(p[11]), f(p[12])));
        let e = if e.norma() > 1e-9 { e.unit() } else { V3::Y };
        let (j0, tipo, poses) = (self.m.juntas.len(), p[0] as u32, self.m.poses());
        let mut j = Junta { tipo, corpos: [s, b], ponto: poses.local(b, x), de: [u32::MAX; 2], ..Default::default() };
        match tipo {
            0 => self.m.soldar(b, s, x),
            1 => j.coord = Some(Coord3::Roda(self.m.revoluta(b, s, x, e))),
            2 => self.m.prismatica(b, s, x, e),
            3 => { self.m.rotula(b, s, x); }
            4 => self.m.cilindrica(b, s, x, e),
            _ => {
                j.ponto = poses.local(b, x2);
                j.atuadores.push(self.m.atuador(Atuador3::Corda { a: s, ra: poses.local(s, x), b, rb: j.ponto, max: f(p[13]) }));
            }
        }
        if tipo == 2 || tipo == 4 {
            j.coord = Some(Coord3::desliza(&poses, b, s, x, e));
        }
        j.juntas = (j0..self.m.juntas.len()).collect();
        let id = self.guardar_junta(j);
        if p[9] <= 0. && s != FIXO {
            self.pares_junta.push((id, (s.min(b), s.max(b))));
            self.refazer_pares();
        }
        id as i32
    }

    /// modo: 0 solto, 1 velocidade (alvo em rad/s ou m/s), 2 posição (mola para o alvo, com rigidez e amortecimento).
    pub fn junta_motor(&mut self, id: u32, modo: u32, alvo: f32, forca: f32, rigidez: f32, amortecimento: f32) {
        let Some(j) = self.junta(id) else { return };
        let Some(c) = j.coord else { return };
        let (motor, max) = (j.motor, f(forca));
        let novo = match modo {
            0 => None,
            1 => Some(Atuador3::Motor { c, vel: f(alvo), max }),
            _ => Some(Atuador3::Mola { c, alvo: f(alvo), k: f(rigidez), am: f(amortecimento), max }),
        };
        if let Some(i) = self.trocar_atuador(motor, novo) {
            self.juntas[id as usize].as_mut().unwrap().motor = i;
        }
    }

    pub fn junta_limites(&mut self, id: u32, min: f32, max: f32) {
        let Some(j) = self.junta(id) else { return };
        let Some(c) = j.coord else { return };
        let limite = j.limite;
        let novo = (min <= max).then_some(Atuador3::Limite { c, min: f(min), max: f(max) });
        if let Some(i) = self.trocar_atuador(limite, novo) {
            self.juntas[id as usize].as_mut().unwrap().limite = i;
        }
    }

    /// A junta `id` passa a valer razao × (junta `de`) + desvio. A força passa nos dois sentidos. Devolve o id da ligação, ou -1.
    pub fn junta_copiar(&mut self, id: u32, de: u32, razao: f32, desvio: f32) -> i32 {
        let c = |s: &Self, i: u32| s.junta(i).and_then(|j| j.coord);
        let (Some(c1), Some(c2)) = (c(self, id), c(self, de)) else { return -1 };
        if id == de {
            return -1;
        }
        let k = self.m.junta(Junta3::Mimica { c1, c2, razao: f(razao), desvio: f(desvio) });
        self.guardar_junta(Junta { tipo: 6, corpos: [FIXO; 2], juntas: vec![k], de: [id, de], ..Default::default() }) as i32
    }

    /// Muda o comprimento de uma corda (guincho).
    pub fn junta_comprimento(&mut self, id: u32, l: f32) {
        let Some(&i) = self.junta(id).and_then(|j| j.atuadores.first()) else { return };
        if let Atuador3::Corda { max, .. } = &mut self.m.atuadores[i] {
            *max = f(l.max(0.));
        }
        self.acordar_junta(id);
    }

    /// [posição, velocidade, força do motor, força do batente, fx, fy, fz, bx, by, bz]: a força e o binário que a junta faz na peça.
    pub fn junta_estado(&self, id: u32) -> Vec<f32> { self.junta(id).map_or(vec![], |j| j.leitura.clone()) }

    /// Puxa o ponto (do mundo) do corpo com uma mola até `forca` newtons. Devolve o id, para junta_puxar e remover_junta.
    #[allow(clippy::too_many_arguments)]
    pub fn agarrar(&mut self, id: u32, x: f32, y: f32, z: f32, forca: f32, rigidez: f32, amortecimento: f32) -> i32 {
        if self.tipo(id) != Tipo::Dinamico {
            return -1;
        }
        let (b, alvo) = (id as usize, v3(f(x), f(y), f(z)));
        let ra = self.m.poses().local(b, alvo);
        let atuadores = (0..3).map(|n| self.m.atuador(Atuador3::MolaPonto { a: b, ra, alvo, n, k: f(rigidez), am: f(amortecimento), max: f(forca) })).collect();
        self.guardar_junta(Junta { tipo: 7, corpos: [FIXO, b], atuadores, ponto: ra, de: [u32::MAX; 2], ..Default::default() }) as i32
    }

    pub fn junta_puxar(&mut self, id: u32, x: f32, y: f32, z: f32) {
        let Some(j) = self.junta(id) else { return };
        for i in j.atuadores.clone() {
            if let Atuador3::MolaPonto { alvo, .. } = &mut self.m.atuadores[i] {
                *alvo = v3(f(x), f(y), f(z));
            }
        }
    }

    pub fn remover_junta(&mut self, id: u32) {
        let Some(j) = self.juntas.get_mut(id as usize).and_then(Option::take) else { return };
        for b in j.corpos {
            if b != FIXO {
                self.m.acordar(b);
            }
        }
        for i in j.juntas.into_iter().rev() {
            self.m.tirar_junta(i);
            self.juntas.iter_mut().flatten().flat_map(|j| &mut j.juntas).filter(|k| **k > i).for_each(|k| *k -= 1);
        }
        let mut a = [j.atuadores, j.motor.into_iter().chain(j.limite).collect()].concat();
        a.sort_unstable();
        a.into_iter().rev().for_each(|i| self.tirar_atuador(i));
        self.pares_junta.retain(|p| p.0 != id);
        self.refazer_pares();
        // quem a copiava deixa de copiar
        for k in 0..self.juntas.len() as u32 {
            if self.junta(k).is_some_and(|x| x.de.contains(&id)) {
                self.remover_junta(k);
            }
        }
    }

    /// Teletransporta (sem interpolação) e pára o corpo.
    pub fn posicao(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if self.tipo(id) == Tipo::Livre {
            return;
        }
        let (i, p) = (id as usize, v3(f(x), f(y), f(z)));
        self.m.acordar(i);
        self.m.q[7 * i..7 * i + 3].copy_from_slice(&p.0);
        self.m.v[i] = V3::ZERO;
        self.alvo[i] = p;
        self.agora[i][..3].copy_from_slice(&[x, y, z]);
        self.antes[i] = self.agora[i];
    }

    pub fn mover_para(&mut self, id: u32, x: f32, y: f32, z: f32) {
        if self.tipo(id) == Tipo::Cinematico {
            self.alvo[id as usize] = v3(f(x), f(y), f(z));
        }
    }

    /// Move um personagem cinemático sem atravessar nada. Devolve 1 se está no chão, +2 se escorrega.
    pub fn mover_personagem(&mut self, id: u32, dx: f32, dy: f32, dz: f32, dt: f32) -> u32 {
        if self.tipo(id) != Tipo::Cinematico {
            return 0;
        }
        let i = id as usize;
        let r = self.m.quat(i).mat();
        let (lo, hi) = self.m.formas[i].caixa_mundo(V3::ZERO, &r);
        let t = hi - lo;
        let fino = 0.4 * t[0].min(t[1]).min(t[2]);
        let mut x = self.m.pos(i);
        let mut falta = v3(f(dx), f(dy), f(dz));
        let descia = dy <= 0.;
        let quer = falta * (1. / f(dt).max(1e-6));
        // o personagem empurra com a massa de uma pessoa do tamanho dele
        let massa = self.m.formas[i].massa().0 * 1000.;
        let (mut chao, mut escorrega) = (false, false);
        let n = (falta.norma() / fino).ceil().clamp(1., 32.);
        falta = falta * (1. / n);
        for _ in 0..n as usize {
            x += falta;
            for _ in 0..4 {
                let mut mexeu = false;
                for (o, nor, g) in self.a_volta(i, x, &r, PELE) {
                    if g >= PELE - 1e-6 {
                        continue;
                    }
                    self.toques.push((id.min(o as u32), id.max(o as u32), 0));
                    if self.tipo[o] == Tipo::Dinamico && nor[1] < RAMPA {
                        let falta_v = (self.m.v[o] - quer).dot(nor);
                        if falta_v > 0. {
                            self.m.acordar(o);
                            self.m.v[o] -= nor * (falta_v * massa / (massa + self.m.massa[o]));
                        }
                    }
                    let mut nn = nor;
                    if nor[1] > RAMPA {
                        chao = true;
                    } else if nor[1] > 0.02 {
                        // rampa a pique: conta como parede, não se sobe
                        escorrega = true;
                        if falta[1] >= 0. || chao {
                            nn = v3(nor[0], 0., nor[2]).unit();
                        }
                    }
                    if nor[1] > RAMPA {
                        // no chão sai-se a direito para cima: parado numa rampa não escorrega
                        x += v3(0., (PELE - g) / nor[1], 0.);
                        falta[1] = falta[1].max(0.);
                    } else {
                        x += nn * ((PELE - g) / nn.dot(nor).max(0.2));
                        falta -= nn * falta.dot(nn).min(0.);
                    }
                    mexeu = true;
                    break;
                }
                if !mexeu {
                    break;
                }
            }
        }
        if !chao && descia && self.esteve_no_chao(i, &r) {
            // cola ao chão a descer rampas e degraus pequenos
            let perto = self.a_volta(i, x, &r, COLAR * t[1]).into_iter().filter(|c| c.1[1] > RAMPA).map(|c| (c.2 - PELE) / c.1[1]).fold(f64::INFINITY, f64::min);
            if perto <= COLAR * t[1] {
                x -= v3(0., perto, 0.);
                chao = true;
            }
        }
        self.alvo[i] = x;
        chao as u32 | ((escorrega && !chao) as u32) << 1
    }

    /// Como mover_personagem, mas fica logo feito: estado() já dá o sítio novo, antes do passo.
    pub fn mover_ja(&mut self, id: u32, dx: f32, dy: f32, dz: f32, dt: f32) -> u32 {
        let toques = self.mover_personagem(id, dx, dy, dz, dt);
        if self.tipo(id) != Tipo::Cinematico {
            return 0;
        }
        let i = id as usize;
        let para = self.alvo[i];
        self.m.q[7 * i..7 * i + 3].copy_from_slice(&para.0);
        self.agora[i][..3].copy_from_slice(&[para[0] as f32, para[1] as f32, para[2] as f32]);
        self.antes[i] = self.agora[i];
        toques
    }

    /// [id, distância, nx, ny, nz] do primeiro corpo atingido, ou vazio.
    #[allow(clippy::too_many_arguments)]
    pub fn raio(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max: f32, ignorar: i32) -> Vec<f32> {
        self.raio_em(ox, oy, oz, dx, dy, dz, max, ignorar, u32::MAX, false)
    }

    /// Como raio, só contra as camadas de «choco» e, com «fixos», só contra o que nunca se mexe.
    #[allow(clippy::too_many_arguments)]
    pub fn raio_em(&self, ox: f32, oy: f32, oz: f32, dx: f32, dy: f32, dz: f32, max: f32, ignorar: i32, choco: u32, fixos: bool) -> Vec<f32> {
        let (o, d) = (v3(f(ox), f(oy), f(oz)), v3(f(dx), f(dy), f(dz)));
        let mut melhor: Option<(usize, f64, V3)> = None;
        for i in 0..self.tipo.len() {
            let forma = &self.m.formas[i];
            if self.tipo[i] == Tipo::Livre || forma.sensor || i as i32 == ignorar || (forma.grupo != 0 && forma.grupo & choco == 0) || (fixos && matches!(self.tipo[i], Tipo::Dinamico | Tipo::Cinematico)) {
                continue;
            }
            let lim = melhor.map_or(f(max), |m| m.1);
            let r = self.m.quat(i).mat();
            let (lo, ld) = (r.tv(o - self.m.pos(i)), r.tv(d));
            let bate = if self.tipo[i] == Tipo::Malha {
                self.m.malhas.iter().find(|m| m.forma == i).and_then(|m| m.raio(lo, ld, lim))
            } else {
                raio_forma(&forma.g, lo, ld, lim)
            };
            if let Some((t, n)) = bate {
                if t < lim || melhor.is_none() {
                    melhor = Some((i, t, r.v(n)));
                }
            }
        }
        melhor.map_or(vec![], |(i, t, n)| vec![i as f32, t as f32, n[0] as f32, n[1] as f32, n[2] as f32])
    }

    pub fn eventos(&mut self) -> Vec<u32> { std::mem::take(&mut self.eventos) }

    /// [energia cinética, energia potencial, passos que falharam, penetração máxima]
    pub fn contas(&self) -> Vec<f64> { vec![self.m.cinetica(), self.m.potencial(), self.falhas as f64, self.m.est.penetracao_max, self.m.est.passos as f64, self.m.contactos.len() as f64] }
}

/// Raio contra uma forma no seu referencial, com a direção unitária. De dentro: distância 0.
fn raio_forma(g: &Geo3, o: V3, d: V3, max: f64) -> Option<(f64, V3)> {
    let bola = |c: V3, r: f64| {
        let m = o - c;
        let (b, c2) = (m.dot(d), m.n2() - r * r);
        if c2 <= 0. {
            return Some((0., -d));
        }
        let h = b * b - c2;
        let t = -b - h.max(0.).sqrt();
        (h >= 0. && t >= 0. && t <= max).then(|| (t, (m + d * t) * (1. / r)))
    };
    match g {
        Geo3::Esfera { c, r } => bola(*c, *r),
        Geo3::Capsula { a, b, r } => {
            let e = (*b - *a).unit();
            let l = (*b - *a).norma();
            let m = o - *a;
            let (dp, mp) = (d - e * d.dot(e), m - e * m.dot(e));
            let (qa, qb, qc) = (dp.n2(), dp.dot(mp), mp.n2() - r * r);
            let mut melhor: Option<(f64, V3)> = None;
            let h = qb * qb - qa * qc;
            if qa > 1e-12 && h >= 0. {
                let t = ((-qb - h.sqrt()) / qa).max(0.);
                let s = m.dot(e) + t * d.dot(e);
                let p = mp + dp * t;
                if s >= 0. && s <= l && t <= max && p.norma() <= r * 1.000001 {
                    melhor = Some((t, if t > 0. { p.unit() } else { -d }));
                }
            }
            for x in [bola(*a, *r), bola(*b, *r)].into_iter().flatten() {
                if melhor.is_none_or(|m| x.0 < m.0) {
                    melhor = Some(x);
                }
            }
            melhor
        }
        Geo3::Convexo(k) => {
            let (mut t0, mut t1, mut n) = (0f64, max, -d);
            for (i, f) in k.faces.iter().enumerate() {
                let (nn, dist) = (k.normais[i], k.normais[i].dot(k.v[f[0]] - o));
                let v = nn.dot(d);
                if v.abs() < 1e-300 {
                    if dist < 0. {
                        return None;
                    }
                } else if v < 0. {
                    if dist / v > t0 {
                        (t0, n) = (dist / v, nn);
                    }
                } else {
                    t1 = t1.min(dist / v);
                }
            }
            (t0 <= t1).then_some((t0, n))
        }
    }
}

impl Mundo3DReal {
    fn junta(&self, id: u32) -> Option<&Junta> { self.juntas.get(id as usize).and_then(Option::as_ref) }
    fn guardar_junta(&mut self, j: Junta) -> u32 {
        let id = self.juntas.iter().position(Option::is_none).unwrap_or(self.juntas.len());
        if id == self.juntas.len() {
            self.juntas.push(None);
        }
        self.juntas[id] = Some(j);
        id as u32
    }
    fn acordar_junta(&mut self, id: u32) {
        let Some(c) = self.junta(id).map(|j| j.corpos) else { return };
        c.into_iter().filter(|&b| b != FIXO).for_each(|b| self.m.acordar(b));
    }
    fn refazer_pares(&mut self) {
        self.m.sem_choque = self.pares_junta.iter().map(|p| p.1).collect();
        self.m.sem_choque.sort_unstable();
        self.m.sem_choque.dedup();
    }
    fn tirar_atuador(&mut self, i: usize) {
        self.m.tirar_atuador(i);
        let desce = |k: &mut usize| if *k > i { *k -= 1 };
        for j in self.juntas.iter_mut().flatten() {
            j.atuadores.iter_mut().for_each(desce);
            j.motor.iter_mut().for_each(desce);
            j.limite.iter_mut().for_each(desce);
        }
    }
    /// Põe, muda ou tira um atuador. Devolve o índice novo, se mudou.
    fn trocar_atuador(&mut self, i: Option<usize>, novo: Option<Atuador3>) -> Option<Option<usize>> {
        match (i, novo) {
            (Some(i), Some(a)) => { self.m.atuadores[i] = a; None }
            (None, Some(a)) => Some(Some(self.m.atuador(a))),
            (Some(i), None) => { self.tirar_atuador(i); Some(None) }
            (None, None) => None,
        }
    }
    /// Velocidade angular no mundo.
    fn roda(&self, i: usize) -> V3 { self.m.quat(i).mat().v(self.m.omega(i)) }
    fn ler_juntas(&mut self) {
        let k = 1. / self.m.reac_tempo.max(1e-9);
        let p = self.m.poses();
        let u: Vec<(V3, V3)> = (0..self.tipo.len()).map(|i| (self.m.v[i], self.m.omega(i))).collect();
        for j in self.juntas.iter_mut().flatten() {
            let mut linha = fisica::d3::Linha3::default();
            let mut le = |i: &Option<usize>| i.map_or(0., |i| self.m.reac_atuadores[i] * k);
            let (motor, mut batente) = (le(&j.motor), le(&j.limite));
            let (mut fo, mut bi) = (V3::ZERO, V3::ZERO);
            for &i in &j.juntas {
                fo += self.m.reacoes[i][0] * k;
                bi += self.m.reacoes[i][1] * k;
            }
            let b = j.corpos[1];
            let mut pos = 0.;
            if let Some(c) = &j.coord {
                pos = c.linha(&p, &mut j.ang, 1., &mut linha);
            }
            if b != FIXO {
                bi -= p.rot(b, j.ponto).cruz(fo);
            }
            if j.tipo == 5 {
                if let Atuador3::Corda { a, ra, b, rb, .. } = self.m.atuadores[j.atuadores[0]] {
                    let d = p.ponto(a, ra) - p.ponto(b, rb);
                    pos = d.norma();
                    batente = self.m.reac_atuadores[j.atuadores[0]] * k;
                    fo = d * (batente / pos.max(1e-9));
                }
            }
            if j.tipo == 7 {
                fo = V3([0, 1, 2].map(|n| self.m.reac_atuadores[j.atuadores[n]] * k));
            }
            // o batente empurra para dentro: positivo se faz a junta crescer
            if let Some(Atuador3::Limite { min, max, .. }) = j.limite.map(|i| &self.m.atuadores[i]) {
                if pos - min >= max - pos {
                    batente = -batente;
                }
            }
            j.leitura = [pos, linha.vezes(&u), motor, batente].into_iter().chain(fo.0).chain(bi.0).map(|x| x as f32).collect();
        }
    }
    fn parados(&self, a: u32, b: u32) -> bool {
        let p = |x: u32| self.tipo[x as usize] != Tipo::Dinamico || self.m.dorme(x as usize);
        p(a) && p(b) && (self.m.dorme(a as usize) || self.m.dorme(b as usize))
    }
    fn tipo(&self, id: u32) -> Tipo { self.tipo.get(id as usize).copied().unwrap_or(Tipo::Livre) }

    fn registar(&mut self, tipo: Tipo, mut forma: Forma3, x: V3, q: Quat, densidade: f64, travar: bool) -> u32 {
        let (massa, _, inercia) = forma.massa();
        let (massa, mut inercia) = ((massa * densidade).max(1e-6), inercia * densidade.max(1e-9));
        if travar {
            inercia = M3::ID * 1e12;
        }
        let i = match self.livres.pop() {
            Some(i) => i as usize,
            None => {
                self.m.formas.push(forma.clone());
                self.tipo.push(tipo);
                self.alvo.push(x);
                self.antes.push([0.; 7]);
                self.agora.push([0.; 7]);
                self.saida.resize(self.tipo.len() * PASSO, 0.);
                self.travao.push((0., 0.));
                self.m.fixo(x, q)
            }
        };
        self.travao[i] = (0., 0.);
        if tipo == Tipo::Dinamico {
            self.m.redefinir(i, massa, inercia, x, q.unit(), V3::ZERO, V3::ZERO);
        } else {
            self.m.congelar(i, x, q);
        }
        forma.corpo = i;
        self.m.formas[i] = forma;
        self.tipo[i] = tipo;
        self.alvo[i] = x;
        let e = self.ler(i);
        (self.antes[i], self.agora[i]) = (e, e);
        self.escrever(i, e);
        i as u32
    }

    fn ler(&self, i: usize) -> [f32; 7] {
        let (x, q) = (self.m.pos(i), self.m.quat(i).0);
        [x[0] as f32, x[1] as f32, x[2] as f32, q[1] as f32, q[2] as f32, q[3] as f32, q[0] as f32]
    }

    fn escrever(&mut self, i: usize, e: [f32; 7]) {
        let s = &mut self.saida[i * PASSO..(i + 1) * PASSO];
        s[..3].copy_from_slice(&e[..3]);
        s[3] = 1.;
        s[4..].copy_from_slice(&e[3..]);
    }

    fn pose(&self, i: usize) -> Pose { Pose { x: self.m.pos(i), r: self.m.quat(i).mat() } }

    fn folga(&self, c: &Contacto3) -> f64 {
        let (a, b) = (self.pose(c.a), self.pose(c.b));
        c.geo(a.x, &a.r, b.x, &b.r).1
    }

    /// O que está a menos de `margem` da forma `i`, se ela estivesse em `x`: (corpo, normal para fora, folga). Do mais fundo ao mais longe.
    /// As camadas e as equipas dos dois deixam? A forma de uma malha (grupo 0) choca com todos.
    fn chocam(&self, a: usize, b: usize) -> bool {
        let (a, b) = (&self.m.formas[a], &self.m.formas[b]);
        a.grupo == 0 || b.grupo == 0 || (a.grupo & b.mascara != 0 && b.grupo & a.mascara != 0)
    }

    fn a_volta(&self, i: usize, x: V3, r: &M3, margem: f64) -> Vec<(usize, V3, f64)> {
        let eu = Pose { x, r: *r };
        let (lo, hi) = self.m.formas[i].caixa_mundo(x, r);
        let mut saida = vec![];
        let mut cs = vec![];
        for o in 0..self.tipo.len() {
            if o == i || self.tipo[o] == Tipo::Livre || self.m.formas[o].sensor || !self.chocam(i, o) {
                continue;
            }
            let p = self.pose(o);
            cs.clear();
            if self.tipo[o] == Tipo::Malha {
                if let Some(m) = self.m.malhas.iter().find(|m| m.forma == o) {
                    m.contactos(&self.m.formas, &p, i, &eu, margem, &mut cs);
                }
                saida.extend(cs.iter().map(|c| { let g = c.geo(p.x, &p.r, eu.x, &eu.r); (o, g.0, g.1) }));
            } else {
                let (l2, h2) = self.m.formas[o].caixa_mundo(p.x, &p.r);
                if (0..3).any(|k| l2[k] > hi[k] + margem || h2[k] < lo[k] - margem) {
                    continue;
                }
                colidir3(&self.m.formas, i, o, &eu, &p, margem, &mut cs);
                saida.extend(cs.iter().map(|c| { let g = c.geo(eu.x, &eu.r, p.x, &p.r); (o, -g.0, g.1) }));
            }
        }
        saida.sort_by(|a, b| a.2.total_cmp(&b.2));
        saida
    }

    fn esteve_no_chao(&self, i: usize, r: &M3) -> bool { self.a_volta(i, self.m.pos(i), r, 3. * PELE).iter().any(|c| c.1[1] > RAMPA) }

    /// O núcleo não junta pares de corpos parados: os sensores veem tudo (personagens e plataformas incluídos).
    fn sensores(&self, novos: &mut Vec<(u32, u32, u32)>) {
        let vivos: Vec<usize> = (0..self.tipo.len()).filter(|&i| self.tipo[i] != Tipo::Livre).collect();
        let mut cs = vec![];
        for &s in vivos.iter().filter(|&&i| self.m.formas[i].sensor) {
            let ps = self.pose(s);
            let (lo, hi) = self.m.formas[s].caixa_mundo(ps.x, &ps.r);
            for &o in &vivos {
                if o == s || (self.m.formas[o].sensor && o < s) {
                    continue;
                }
                let po = self.pose(o);
                cs.clear();
                if self.tipo[o] == Tipo::Malha {
                    if let Some(m) = self.m.malhas.iter().find(|m| m.forma == o) {
                        m.contactos(&self.m.formas, &po, s, &ps, 0., &mut cs);
                    }
                } else {
                    let (l2, h2) = self.m.formas[o].caixa_mundo(po.x, &po.r);
                    if (0..3).any(|k| l2[k] > hi[k] || h2[k] < lo[k]) {
                        continue;
                    }
                    colidir3(&self.m.formas, s, o, &ps, &po, 0., &mut cs);
                }
                if !cs.is_empty() {
                    novos.push((s.min(o) as u32, s.max(o) as u32, 1));
                }
            }
        }
    }

    fn recolher_eventos(&mut self, mut novos: Vec<(u32, u32, u32)>) {
        novos.sort_unstable();
        novos.dedup();
        for n in &novos {
            if self.pares.binary_search(n).is_err() {
                self.eventos.extend([1, n.0, n.1, n.2]);
            }
        }
        for v in &self.pares {
            if novos.binary_search(v).is_err() {
                self.eventos.extend([0, v.0, v.1, v.2]);
            }
        }
        self.pares = novos;
        if self.eventos.len() > 4096 {
            self.eventos.drain(..self.eventos.len() - 4096);
        }
    }
}
