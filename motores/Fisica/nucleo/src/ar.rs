//! Ar com calor em 3D: o ar leva o calor, o ar quente sobe, e os sólidos aquecem e arrefecem com ele.
//!
//! - Escoamento: Lattice Boltzmann D3Q19 com colisão regularizada até à terceira ordem.
//! - Remoinhos mais pequenos do que a malha: WALE (anula-se sozinho junto às paredes).
//! - Calor: volumes finitos em energia. O calor viaja com a mesma massa que o ar troca entre células, por isso
//!   nada se perde nem se cria, e o fluxo é contínuo na superfície dos sólidos.
//! - Impulsão: Boussinesq (o ar só pesa menos por estar mais quente do que a sala).
//!
//! Por fora tudo é SI: metros, segundos, watts e °C. As unidades de grelha ficam cá dentro.
use crate::Real;
use std::ops::{Add, Div, Mul, Neg, Sub};
use std::sync::atomic::{AtomicUsize, Ordering};

/// Direções: 0 é parado; depois aos pares opostos (k ímpar, k + 1).
pub(crate) const C: [[i64; 3]; 19] = [
    [0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1],
    [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1],
];
const W: [Real; 19] = {
    let (a, b) = (1. / 18., 1. / 36.);
    [1. / 3., a, a, a, a, a, a, b, b, b, b, b, b, b, b, b, b, b, b]
};
#[inline(always)]
const fn oposto(k: usize) -> usize { if k == 0 { 0 } else { ((k - 1) ^ 1) + 1 } }
/// Qual é a direção com estas componentes.
fn direcao(c: [i64; 3]) -> usize { C.iter().position(|&d| d == c).unwrap_or(0) }

/// Propriedades do ar (ou de outro fluido).
#[derive(Clone, Copy, Debug)]
pub struct Fluido {
    /// Densidade (kg/m³), viscosidade cinemática (m²/s), calor específico (J/(kg·K)), condutividade (W/(m·K)), dilatação (1/K).
    pub rho: Real,
    pub nu: Real,
    pub cp: Real,
    pub k: Real,
    pub beta: Real,
}
/// Ar seco a 25 °C e 1 atm (Incropera, tabela A.4, interpolada a 298 K).
pub const AR_25: Fluido = Fluido { rho: 1.169, nu: 1.571e-5, cp: 1007., k: 0.0261, beta: 1. / 298.15 };

/// Um material sólido: condutividade (W/(m·K)), densidade (kg/m³) e calor específico (J/(kg·K)).
#[derive(Clone, Copy, Debug)]
pub struct Material {
    pub k: Real,
    pub rho: Real,
    pub cp: Real,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Calor {
    Isolada,
    /// Parede a uma temperatura fixa (°C).
    Temp(Real),
    /// Calor que entra pela parede (W/m²).
    Fluxo(Real),
}
/// O que há em cada lado da caixa de cálculo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Lado {
    Periodico,
    /// O ar escorrega sem atrito e sem trocar calor (plano de simetria).
    Livre,
    Parede { vel: [Real; 3], calor: Calor },
    /// Sala: o ar entra e sai à vontade. O que entra vem à temperatura da sala.
    Aberto,
    /// Ar soprado com esta velocidade (m/s) e temperatura (°C).
    Entrada { vel: [Real; 3], temp: Real },
}
pub const PAREDE: Lado = Lado::Parede { vel: [0.; 3], calor: Calor::Isolada };

#[derive(Clone, Debug)]
pub struct Solido {
    pub nome: String,
    pub material: Material,
    /// Calor produzido lá dentro (W), espalhado por todo o volume.
    pub watts: Real,
    pub celulas: usize,
}
/// Ventoinha: um disco que empurra o ar. A pressão vem da curva dela e do caudal que está a passar.
#[derive(Clone, Debug)]
pub struct Ventoinha {
    pub centro: [Real; 3],
    /// Para onde sopra (é normalizada).
    pub direcao: [Real; 3],
    pub diametro: Real,
    pub espessura: Real,
    /// Pontos (caudal em m³/h, pressão em Pa) à rotação `rpm_curva`, do caudal zero ao caudal livre.
    pub curva: Vec<(Real, Real)>,
    pub rpm_curva: Real,
    pub rpm: Real,
    /// O que está a passar agora (m³/h) e a pressão estática que faz (Pa).
    pub caudal: Real,
    pub pressao: Real,
    celulas: Vec<u32>,
    camadas: Real,
    /// Área do disco na malha (m²).
    area: Real,
}
impl Ventoinha {
    pub fn nova(centro: [Real; 3], direcao: [Real; 3], diametro: Real, espessura: Real, curva: &[(Real, Real)], rpm_curva: Real) -> Ventoinha {
        let n = direcao.iter().map(|x| x * x).sum::<Real>().sqrt();
        Ventoinha {
            centro, direcao: direcao.map(|x| x / n), diametro, espessura, curva: curva.to_vec(), rpm_curva, rpm: rpm_curva,
            caudal: 0., pressao: 0., celulas: Vec::new(), camadas: 1., area: 0.25 * std::f64::consts::PI * diametro * diametro,
        }
    }
    /// Pressão (Pa) que faz com este caudal (m³/h), à rotação atual. Leis de semelhança: caudal ∝ n, pressão ∝ n².
    pub fn pressao_a(&self, caudal: Real) -> Real {
        let s = self.rpm / self.rpm_curva;
        if s <= 0. || self.curva.len() < 2 {
            return 0.;
        }
        let q = caudal / s;
        // fora da curva continua o último troço: com ar a mais trava, com ar ao contrário empurra um pouco mais
        let i = self.curva.windows(2).position(|p| q <= p[1].0).unwrap_or(self.curva.len() - 2);
        let ((qa, pa), (qb, pb)) = (self.curva[i], self.curva[i + 1]);
        (pa + (pb - pa) * (q - qa) / (qb - qa)) * s * s
    }
    /// Pressão que o disco tem de dar ao ar (Pa). A curva dos fabricantes é estática (ISO 5801): já desconta a pressão dinâmica
    /// ½·ρ·v² com que o ar sai, e essa também tem de vir do disco.
    fn empurra(&self, rho: Real) -> Real {
        let v = (self.caudal / 3600. / self.area).max(0.);
        if self.rpm > 0. { self.pressao + 0.5 * rho * v * v } else { 0. }
    }
}
/// Perda de carga de uma chapa furada fina, pela fração aberta: Δp = ½·ρ·K·v² (Idelchik, furos de aresta viva).
pub fn perda_painel(aberto: Real) -> Real {
    let a = aberto.clamp(0.01, 1.);
    let s = 0.707 * crate::mat::pot(1. - a, 0.375) + 1. - a;
    s * s / (a * a)
}

#[derive(Clone, Copy)]
enum Extra {
    Ventoinha(usize),
    Painel { eixo: usize, k: Real },
}
const SOLIDO: u8 = 1;
const BORDA: u8 = 2;
const EXTRA: u8 = 4;
/// Ar sem nada à volta, nem à volta das vizinhas: pode ir às oito de cada vez.
const LISA: u8 = 8;

/// Para cada direção k, de onde vem o ar que chega a esta célula vindo de `-C[k]`.
#[derive(Clone, Copy)]
struct Borda {
    tipo: [u8; 19],
    par: [u32; 19],
    dir: [u8; 19],
}
const AR: u8 = 0; // outra célula de ar
const MATERIA: u8 = 1; // um sólido
const ESPELHO: u8 = 2; // parede sem atrito: vem da célula do lado
const FACE: u8 = 10; // + número do lado: parede, aberto ou entrada

/// Potências do balanço de energia (W). Em regime estável, `fontes + paredes` = `sai_ar + radiacao`.
#[derive(Clone, Copy, Debug, Default)]
pub struct Balanco {
    pub fontes: Real,
    /// Calor que entra pelas paredes do domínio.
    pub paredes: Real,
    /// Calor que o ar leva pelas aberturas, acima da temperatura da sala.
    pub sai_ar: Real,
    /// Calor que as superfícies trocam com a sala por radiação (positivo: sai).
    pub radiacao: Real,
    /// Calor que ficou guardado, por segundo.
    pub guardado: Real,
}

pub struct Ar {
    pub n: [usize; 3],
    pub dx: Real,
    pub dt: Real,
    pub fluido: Fluido,
    /// Lados: -x, +x, -y, +y, -z, +z.
    pub lados: [Lado; 6],
    pub gravidade: [Real; 3],
    /// Temperatura da sala (°C): é a referência da impulsão.
    pub sala: Real,
    /// Constante do modelo WALE (0,5 é o habitual). 0 desliga-o: serve para ar calmo, a Reynolds baixo.
    pub remoinhos: Real,
    pub prandtl_turbulento: Real,
    /// Divide a inércia térmica dos sólidos. Não muda a temperatura final, só o tempo que se demora a lá chegar.
    pub pressa: Real,
    /// Células junto aos lados abertos onde o ar é mais viscoso, para os remoinhos saírem sem bater.
    pub esponja: usize,
    /// Faz as contas do calor. Sem isto só há escoamento.
    pub com_calor: bool,
    /// Quantos fios usar no PC (no browser é sempre 1).
    pub fios: usize,
    pub solidos: Vec<Solido>,
    pub ventoinhas: Vec<Ventoinha>,
    pub passos: u64,
    f: [Vec<f32>; 2],
    /// Agora, há um passo e a seguir, a rodar: `passos % 3` é o agora.
    t: [Vec<Real>; 3],
    /// Três tabelas seguidas: x, y, z.
    u: [Vec<f32>; 2],
    nt: [Vec<f32>; 2],
    /// 0 = ar; senão, o sólido n - 1.
    pub mat: Vec<u16>,
    marca: Vec<u8>,
    qual: Vec<u32>,
    bordas: Vec<Borda>,
    extra: std::collections::BTreeMap<u32, Extra>,
    esp: Vec<f32>,
    pronto: bool,
    balanco: Balanco,
    tempo_balanco: Real,
    pub media_t: Vec<Real>,
    pub media_u: Vec<[Real; 3]>,
    amostras: usize,
    pub avisos: Vec<String>,
    rapidez: Real,
    radiacao: Option<Radiacao>,
    /// Calor que a radiação põe em cada célula (W).
    ganho: Vec<Real>,
}

/// Um remendo de superfície: umas quantas faces de célula do mesmo sólido, viradas para o mesmo lado.
struct Remendo {
    faces: Vec<(u32, u8)>,
    emissividade: Real,
    /// Radiosidade (W/m²).
    j: Real,
}
/// Radiação entre superfícies e com a sala: fatores de forma por raios e método das radiosidades.
struct Radiacao {
    remendos: Vec<Remendo>,
    /// Área vezes fator de forma, em faces de célula, por par de remendos; simétrica.
    af: Vec<Real>,
    /// O mesmo para a sala.
    fora: Vec<Real>,
    para_a_sala: Real,
}
const NORMAL: [[i64; 3]; 6] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
/// De quantos em quantos passos se refaz a radiação.
const CADENCIA: usize = 200;

/// Barreira que espera acordada: um passo demora menos do que adormecer e acordar um fio.
struct Barreira {
    n: usize,
    chegaram: AtomicUsize,
    volta: AtomicUsize,
}
impl Barreira {
    fn nova(n: usize) -> Barreira { Barreira { n, chegaram: AtomicUsize::new(0), volta: AtomicUsize::new(0) } }
    fn espera(&self) {
        let v = self.volta.load(Ordering::Acquire);
        if self.chegaram.fetch_add(1, Ordering::AcqRel) + 1 == self.n {
            self.chegaram.store(0, Ordering::Release);
            self.volta.store(v.wrapping_add(1), Ordering::Release);
            return;
        }
        let mut i = 0;
        while self.volta.load(Ordering::Acquire) == v {
            i += 1;
            // com o PC cheio de trabalho, dá a vez a quem ainda não chegou
            if i > 4000 { std::thread::yield_now() } else { std::hint::spin_loop() }
        }
    }
}
struct Ponteiros<T>(*mut T);
unsafe impl<T> Sync for Ponteiros<T> {}
unsafe impl<T> Send for Ponteiros<T> {}
impl<T> Ponteiros<T> {
    #[inline(always)]
    #[allow(clippy::mut_from_ref)]
    unsafe fn em(&self, i: usize) -> &mut T { &mut *self.0.add(i) }
    fn ptr(&self) -> *mut T { self.0 }
}

impl Ar {
    /// `tamanho` em metros e `dx` o lado da célula. `velocidade`: a maior que se espera (m/s); dela sai o passo de tempo.
    pub fn novo(tamanho: [Real; 3], dx: Real, fluido: Fluido, velocidade: Real) -> Ar {
        let n = tamanho.map(|l| ((l / dx).round() as usize).max(1));
        Ar::com_celulas(n, dx, fluido, 0.08 * dx / velocidade)
    }
    pub fn com_celulas(n: [usize; 3], dx: Real, fluido: Fluido, dt: Real) -> Ar {
        let m = n[0] * n[1] * n[2];
        Ar {
            n, dx, dt, fluido, lados: [PAREDE; 6], gravidade: [0., 0., -9.81], sala: 25., remoinhos: 0., prandtl_turbulento: 0.85, pressa: 1.,
            esponja: 3, com_calor: true, fios: 1, solidos: Vec::new(), ventoinhas: Vec::new(), passos: 0,
            f: [vec![0.; m * 19], vec![0.; m * 19]], t: [vec![0.; m], vec![0.; m], vec![0.; m]], u: [vec![0.; m * 3], vec![0.; m * 3]],
            nt: [Vec::new(), Vec::new()], mat: vec![0; m], marca: vec![0; m], qual: vec![0; m], bordas: Vec::new(), extra: Default::default(), esp: Vec::new(),
            pronto: false, balanco: Balanco::default(), tempo_balanco: 0., media_t: Vec::new(), media_u: Vec::new(), amostras: 0,
            avisos: Vec::new(), rapidez: 0., radiacao: None, ganho: Vec::new(),
        }
    }
    #[inline(always)]
    pub fn indice(&self, i: usize, j: usize, k: usize) -> usize { (k * self.n[1] + j) * self.n[0] + i }
    pub fn centro(&self, c: usize) -> [Real; 3] {
        let (i, j, k) = (c % self.n[0], c / self.n[0] % self.n[1], c / self.n[0] / self.n[1]);
        [i, j, k].map(|q| (q as Real + 0.5) * self.dx)
    }

    // ---------- montar a cena ----------

    /// Sólido de qualquer forma: `dentro` recebe um ponto em metros. Devolve o número do sólido.
    pub fn por(&mut self, nome: &str, material: Material, watts: Real, dentro: impl Fn([Real; 3]) -> bool) -> usize {
        let id = self.solidos.len();
        self.solidos.push(Solido { nome: nome.into(), material, watts, celulas: 0 });
        for c in 0..self.mat.len() {
            if dentro(self.centro(c)) {
                self.mat[c] = id as u16 + 1;
            }
        }
        self.pronto = false;
        id
    }
    /// Caixa entre dois cantos (m). As faces vão para a face de célula mais próxima; nunca fica mais fina do que uma célula.
    pub fn por_caixa(&mut self, nome: &str, material: Material, watts: Real, min: [Real; 3], max: [Real; 3]) -> usize {
        let (a, b) = self.encaixar(min, max);
        self.por(nome, material, watts, |p| (0..3).all(|q| p[q] > a[q] && p[q] < b[q]))
    }
    /// Os cantos de uma caixa, levados às faces das células.
    pub fn encaixar(&self, min: [Real; 3], max: [Real; 3]) -> ([Real; 3], [Real; 3]) {
        let (mut a, mut b) = ([0.; 3], [0.; 3]);
        for q in 0..3 {
            let (i, mut j) = ((min[q] / self.dx).round(), (max[q] / self.dx).round());
            if j <= i {
                j = i + 1.;
            }
            (a[q], b[q]) = (i * self.dx, j * self.dx);
        }
        (a, b)
    }
    pub fn por_cilindro(&mut self, nome: &str, material: Material, watts: Real, a: [Real; 3], b: [Real; 3], raio: Real) -> usize {
        self.por(nome, material, watts, |p| dist_eixo(p, a, b).is_some_and(|d| d < raio))
    }
    /// Painel furado: uma camada de células que trava o ar. `eixo`: 0, 1 ou 2, a direção que o atravessa. `aberto`: a fração de furos.
    pub fn por_painel(&mut self, eixo: usize, onde: Real, min: [Real; 3], max: [Real; 3], aberto: Real) {
        self.por_perda(eixo, onde, min, max, perda_painel(aberto));
    }
    /// O mesmo, com o coeficiente de perda já conhecido: Δp = ½·ρ·K·v².
    pub fn por_perda(&mut self, eixo: usize, onde: Real, min: [Real; 3], max: [Real; 3], k: Real) {
        let fila = ((onde / self.dx).floor() as usize).min(self.n[eixo] - 1);
        for c in 0..self.mat.len() {
            let p = self.centro(c);
            let q = [c % self.n[0], c / self.n[0] % self.n[1], c / self.n[0] / self.n[1]][eixo];
            if q == fila && (0..3).all(|a| a == eixo || (p[a] > min[a] && p[a] < max[a])) {
                self.extra.insert(c as u32, Extra::Painel { eixo, k });
            }
        }
        self.pronto = false;
    }
    /// Ventoinha. Com `aro`, enche de plástico o quadrado à volta do disco (a caixa da ventoinha), para o ar não voltar por ali.
    pub fn por_ventoinha(&mut self, v: Ventoinha, aro: Option<Material>) -> usize {
        let (d, meia, raio) = (v.direcao, 0.5 * v.espessura.max(self.dx), 0.5 * v.diametro);
        let (a, b): ([Real; 3], [Real; 3]) = (std::array::from_fn(|q| v.centro[q] - d[q] * meia), std::array::from_fn(|q| v.centro[q] + d[q] * meia));
        if let Some(m) = aro {
            let (min, max) = (std::array::from_fn(|q| a[q].min(b[q]) - raio * (1. - d[q].abs())), std::array::from_fn(|q| a[q].max(b[q]) + raio * (1. - d[q].abs())));
            let (min, max) = self.encaixar(min, max);
            self.por("aro da ventoinha", m, 0., |p| (0..3).all(|q| p[q] > min[q] && p[q] < max[q]) && dist_eixo(p, a, b).is_none_or(|x| x >= raio));
        }
        self.ventoinhas.push(v);
        self.pronto = false;
        self.ventoinhas.len() - 1
    }

    fn preparar(&mut self) {
        let [nx, ny, _] = self.n;
        // as ventoinhas ocupam as células de ar do disco delas
        self.extra.retain(|_, e| !matches!(e, Extra::Ventoinha(_)));
        for i in 0..self.ventoinhas.len() {
            let (d, raio, centro) = (self.ventoinhas[i].direcao, 0.5 * self.ventoinhas[i].diametro, self.ventoinhas[i].centro);
            let eixo = (0..3).max_by(|&a, &b| d[a].abs().total_cmp(&d[b].abs())).unwrap();
            let direita = d[eixo].abs() > 0.999;
            let camadas = (self.ventoinhas[i].espessura / self.dx).round().max(1.);
            let meia = 0.5 * camadas * self.dx;
            let mut meio = centro;
            if direita {
                // as faces do disco caem em faces de células
                meio[eixo] = ((centro[eixo] - meia) / self.dx).round() * self.dx + meia;
            }
            let (a, b): ([Real; 3], [Real; 3]) = (std::array::from_fn(|q| meio[q] - d[q] * meia), std::array::from_fn(|q| meio[q] + d[q] * meia));
            let lista: Vec<u32> = (0..self.mat.len()).filter(|&c| self.mat[c] == 0 && dist_eixo(self.centro(c), a, b).is_some_and(|x| x < raio)).map(|c| c as u32).collect();
            for &c in &lista {
                self.extra.insert(c, Extra::Ventoinha(i));
            }
            if lista.is_empty() {
                self.avisos.push(format!("a ventoinha {i} não tem ar nenhum no disco dela"));
            }
            self.ventoinhas[i].area = lista.len().max(1) as Real / camadas * self.dx * self.dx;
            if self.passos == 0 {
                // arranca do caudal livre: a partir do zero dava um esticão com a pressão toda
                let v = &mut self.ventoinhas[i];
                v.caudal = v.curva.last().map_or(0., |c| c.0) * v.rpm / v.rpm_curva;
                v.pressao = v.pressao_a(v.caudal);
            }
            (self.ventoinhas[i].celulas, self.ventoinhas[i].camadas) = (lista, camadas);
        }
        for (i, s) in self.solidos.iter_mut().enumerate() {
            s.celulas = self.mat.iter().filter(|&&m| m == i as u16 + 1).count();
            if s.celulas == 0 {
                self.avisos.push(format!("o sólido «{}» não apanha nenhuma célula: a malha é grossa de mais", s.nome));
            }
        }
        self.bordas.clear();
        for c in 0..self.mat.len() {
            let p = [c % nx, c / nx % ny, c / nx / ny];
            let solido = self.mat[c] != 0;
            let mut m = if solido { SOLIDO } else { 0 };
            let dentro = (0..3).all(|q| p[q] > 0 && p[q] + 1 < self.n[q]);
            let simples = dentro && (solido || (1..19).all(|k| self.mat[(c as i64 + self.salto(k)) as usize] == 0));
            if !simples {
                m |= BORDA;
                self.qual[c] = self.bordas.len() as u32;
                let b = self.borda(p, solido);
                self.bordas.push(b);
            }
            if self.extra.contains_key(&(c as u32)) && !solido {
                m |= EXTRA;
            }
            self.marca[c] = m;
        }
        for c in 0..self.mat.len() {
            if self.marca[c] == 0 && (1..19).all(|k| self.marca[(c as i64 + self.salto(k)) as usize] & BORDA == 0) {
                self.marca[c] = LISA;
            }
        }
        if self.nt[0].is_empty() {
            self.nt = [vec![0.; self.mat.len()], vec![0.; self.mat.len()]];
        }
        self.esp = Vec::new();
        if self.esponja > 0 && self.lados.contains(&Lado::Aberto) {
            self.esp = (0..self.mat.len())
                .map(|c| {
                    let p = [c % nx, c / nx % ny, c / nx / ny];
                    let mut v: Real = 0.;
                    for l in 0..6 {
                        if self.lados[l] == Lado::Aberto {
                            let d = if l % 2 == 0 { p[l / 2] } else { self.n[l / 2] - 1 - p[l / 2] };
                            v = v.max(1. - d as Real / self.esponja as Real);
                        }
                    }
                    (0.05 * v * v) as f32
                })
                .collect();
        }
        self.pronto = true;
    }
    fn salto(&self, k: usize) -> i64 { (C[k][2] * self.n[1] as i64 + C[k][1]) * self.n[0] as i64 + C[k][0] }
    fn borda(&self, p: [usize; 3], solido: bool) -> Borda {
        let mut b = Borda { tipo: [AR; 19], par: [0; 19], dir: [0; 19] };
        for k in 1..19 {
            b.dir[k] = k as u8;
            let mut q: [i64; 3] = std::array::from_fn(|a| p[a] as i64 - C[k][a]);
            let mut parede = None;
            let mut d = C[k];
            let mut espelho = false;
            for a in 0..3 {
                let n = self.n[a] as i64;
                if q[a] >= 0 && q[a] < n {
                    continue;
                }
                let l = 2 * a + (q[a] >= n) as usize;
                match self.lados[l] {
                    Lado::Periodico => q[a] = q[a].rem_euclid(n),
                    Lado::Livre => {
                        // reflete: vem da célula do lado, com a componente normal trocada
                        q[a] = p[a] as i64;
                        d[a] = -d[a];
                        espelho = true;
                    }
                    outro => {
                        // num canto manda a entrada (para soprar o caudal todo), depois a parede e só depois a abertura
                        let peso = |x: Lado| match x { Lado::Entrada { .. } => 3, Lado::Parede { .. } => 2, _ => 1 };
                        if parede.is_none_or(|o: usize| peso(outro) > peso(self.lados[o])) {
                            parede = Some(l);
                        }
                    }
                }
            }
            if let Some(l) = parede {
                b.tipo[k] = FACE + l as u8;
                continue;
            }
            let c = self.indice(q[0] as usize, q[1] as usize, q[2] as usize);
            b.par[k] = c as u32;
            b.tipo[k] = if self.mat[c] != 0 && !solido { MATERIA } else if espelho { ESPELHO } else { AR };
            if espelho {
                b.dir[k] = direcao(d) as u8;
            }
        }
        b
    }

    /// Liga a radiação entre as superfícies dos sólidos e com a sala (tudo o que fica fora do domínio conta como corpo negro à
    /// temperatura da sala). `emissividade`: uma por sólido. `bloco`: lado de cada remendo, em células. `raios`: por remendo.
    /// Chama-se depois de pôr todos os sólidos. O ar não absorve nem emite.
    pub fn ligar_radiacao(&mut self, emissividade: &[Real], bloco: usize, raios: usize) {
        let mut de = std::collections::BTreeMap::new();
        let mut dono = vec![u32::MAX; self.mat.len() * 6];
        let mut remendos: Vec<Remendo> = Vec::new();
        for c in 0..self.mat.len() {
            if self.mat[c] == 0 {
                continue;
            }
            let p = self.celula(c);
            for l in 0..6 {
                if !matches!(self.ao_lado(p, l), Some((v, _)) if self.mat[v] == 0) {
                    continue;
                }
                // o plano da face entra na chave: duas faces de frente uma para a outra não se misturam
                let mut b = p.map(|x| x / bloco.max(1));
                b[l / 2] = p[l / 2];
                let i = *de.entry((self.mat[c], l, b)).or_insert_with(|| {
                    let e = emissividade.get(self.mat[c] as usize - 1).copied().unwrap_or(0.9);
                    remendos.push(Remendo { faces: Vec::new(), emissividade: e.clamp(0.01, 1.), j: 0. });
                    remendos.len() - 1
                });
                remendos[i].faces.push((c as u32, l as u8));
                dono[c * 6 + l] = i as u32;
            }
        }
        let n = remendos.len();
        let (mut af, mut fora) = (vec![0.; n * n], vec![0.; n]);
        let mut semente = 0x9e3779b97f4a7c15u64;
        let mut sorte = move || {
            semente ^= semente << 13;
            semente ^= semente >> 7;
            semente ^= semente << 17;
            (semente >> 11) as Real / (1u64 << 53) as Real
        };
        for i in 0..n {
            let peso = remendos[i].faces.len() as Real / raios as Real;
            for _ in 0..raios {
                let (c, l) = remendos[i].faces[((sorte() * remendos[i].faces.len() as Real) as usize).min(remendos[i].faces.len() - 1)];
                // direção com distribuição de Lambert: seno² uniforme
                let (s2, a) = (sorte(), 2. * std::f64::consts::PI * sorte());
                let (e, s) = (l as usize / 2, s2.sqrt());
                let mut d = [0.; 3];
                d[e] = NORMAL[l as usize][e] as Real * (1. - s2).sqrt();
                d[(e + 1) % 3] = s * crate::mat::cos(a);
                d[(e + 2) % 3] = s * crate::mat::sen(a);
                let mut x = self.celula(c as usize).map(|q| q as Real);
                for q in 0..3 {
                    x[q] += if q == e { (l % 2) as Real } else { sorte() };
                }
                match self.raio(x, d, c as usize, l as usize) {
                    Some((v, face)) => af[i * n + dono[v * 6 + face] as usize] += peso,
                    None => fora[i] += peso,
                }
            }
        }
        // reciprocidade (A·F simétrica) e soma certa em cada remendo, para não se criar nem perder energia
        for i in 0..n {
            for j in 0..i {
                let m = 0.5 * (af[i * n + j] + af[j * n + i]);
                (af[i * n + j], af[j * n + i]) = (m, m);
            }
        }
        for _ in 0..60 {
            let k: Vec<Real> = (0..n).map(|i| (remendos[i].faces.len() as Real / (af[i * n..(i + 1) * n].iter().sum::<Real>() + fora[i])).sqrt()).collect();
            for i in 0..n {
                for j in 0..n {
                    af[i * n + j] *= k[i] * k[j];
                }
                fora[i] *= k[i] * k[i];
            }
        }
        self.ganho = vec![0.; self.mat.len()];
        self.radiacao = Some(Radiacao { remendos, af, fora, para_a_sala: 0. });
    }
    fn celula(&self, c: usize) -> [usize; 3] { [c % self.n[0], c / self.n[0] % self.n[1], c / self.n[0] / self.n[1]] }
    /// A célula do outro lado da face `l`, e se foi preciso refletir. `None`: fora do domínio.
    fn ao_lado(&self, p: [usize; 3], l: usize) -> Option<(usize, bool)> {
        let (a, n) = (l / 2, self.n[l / 2]);
        let mut q = p;
        let borda = if l % 2 == 0 { p[a] == 0 } else { p[a] + 1 == n };
        if borda {
            match self.lados[l] {
                Lado::Periodico => q[a] = if l % 2 == 0 { n - 1 } else { 0 },
                Lado::Livre => return Some((self.indice(p[0], p[1], p[2]), true)),
                _ => return None,
            }
        } else if l % 2 == 0 { q[a] -= 1 } else { q[a] += 1 }
        Some((self.indice(q[0], q[1], q[2]), false))
    }
    /// Segue um raio pelo ar, célula a célula, até bater num sólido: (célula, face em que bateu). `None`: foi para a sala.
    fn raio(&self, x: [Real; 3], mut d: [Real; 3], c: usize, l: usize) -> Option<(usize, usize)> {
        let (mut c, _) = self.ao_lado(self.celula(c), l)?;
        let p = self.celula(c);
        // distância até à próxima face em cada eixo, e entre faces
        let passo = d.map(|v| 1. / v.abs().max(1e-12));
        let mut t: [Real; 3] = std::array::from_fn(|q| {
            if q == l / 2 {
                return passo[q];
            }
            let dentro = (x[q] - p[q] as Real).clamp(0., 1.);
            (if d[q] > 0. { 1. - dentro } else { dentro }) * passo[q]
        });
        for _ in 0..100_000 {
            let a = if t[0] <= t[1] && t[0] <= t[2] { 0 } else if t[1] <= t[2] { 1 } else { 2 };
            let lado = 2 * a + (d[a] > 0.) as usize;
            let (v, espelho) = self.ao_lado(self.celula(c), lado)?;
            t[a] += passo[a];
            if espelho {
                d[a] = -d[a];
                continue;
            }
            if self.mat[v] != 0 {
                return Some((v, lado ^ 1));
            }
            c = v;
        }
        None
    }
    /// Refaz as radiosidades com as temperaturas de agora e reparte o calor pelas células da superfície.
    fn radiar(&mut self) {
        let Some(mut r) = self.radiacao.take() else { return };
        let n = r.remendos.len();
        let agora = self.agora();
        let sigma = crate::calor::SIGMA;
        let negro = |t: Real| { let k = (t + 273.15) * (t + 273.15); sigma * k * k };
        let sala = negro(self.sala);
        let e: Vec<Real> = r.remendos.iter().map(|m| m.faces.iter().map(|f| negro(self.t[agora][f.0 as usize] + self.sala)).sum::<Real>() / m.faces.len() as Real).collect();
        // J = ε·σT⁴ + (1 − ε)·(o que chega), por Gauss-Seidel a partir da última solução
        for _ in 0..200 {
            let mut muda: Real = 0.;
            for i in 0..n {
                let chega = ((0..n).map(|j| r.af[i * n + j] * r.remendos[j].j).sum::<Real>() + r.fora[i] * sala) / r.remendos[i].faces.len() as Real;
                let m = &mut r.remendos[i];
                let j = m.emissividade * e[i] + (1. - m.emissividade) * chega;
                muda = muda.max((j - m.j).abs());
                m.j = j;
            }
            if muda < 1e-6 {
                break;
            }
        }
        self.ganho.iter_mut().for_each(|g| *g = 0.);
        let area = self.dx * self.dx;
        r.para_a_sala = 0.;
        for i in 0..n {
            let eu = r.remendos[i].j;
            let sai = ((0..n).map(|j| r.af[i * n + j] * (eu - r.remendos[j].j)).sum::<Real>() + r.fora[i] * (eu - sala)) * area;
            r.para_a_sala += sai;
            let por_face = sai / r.remendos[i].faces.len() as Real;
            for &(c, _) in &r.remendos[i].faces {
                self.ganho[c as usize] -= por_face;
            }
        }
        self.radiacao = Some(r);
    }

    /// Sólido a partir de uma malha fechada (triângulos em metros, ver `ler_stl`): uma célula é sólida se o centro dela está lá dentro.
    pub fn por_malha(&mut self, nome: &str, material: Material, watts: Real, tri: &[[[Real; 3]; 3]]) -> usize {
        let [nx, ny, nz] = self.n;
        let mut cheio = vec![false; self.mat.len()];
        let mut cortes = vec![Vec::new(); ny * nz];
        // um desvio minúsculo evita que o raio passe mesmo em cima de uma aresta
        let (oy, oz) = (self.dx * (0.5 + 1.3e-6), self.dx * (0.5 + 2.7e-6));
        for t in tri {
            let faixa = |q: usize, o: Real, n: usize| {
                let (a, b) = (t.iter().map(|v| v[q]).fold(Real::INFINITY, Real::min), t.iter().map(|v| v[q]).fold(Real::NEG_INFINITY, Real::max));
                (((a - o) / self.dx).ceil().max(0.) as usize, (((b - o) / self.dx).floor() + 1.).clamp(0., n as Real) as usize)
            };
            let ((j0, j1), (k0, k1)) = (faixa(1, oy, ny), faixa(2, oz, nz));
            let [a, b, c] = t;
            let det = (b[1] - a[1]) * (c[2] - a[2]) - (c[1] - a[1]) * (b[2] - a[2]);
            if det == 0. {
                continue;
            }
            for k in k0..k1 {
                for j in j0..j1 {
                    let (y, z) = (j as Real * self.dx + oy - a[1], k as Real * self.dx + oz - a[2]);
                    let u = (y * (c[2] - a[2]) - (c[1] - a[1]) * z) / det;
                    let v = ((b[1] - a[1]) * z - y * (b[2] - a[2])) / det;
                    if u >= 0. && v >= 0. && u + v <= 1. {
                        cortes[k * ny + j].push(a[0] + u * (b[0] - a[0]) + v * (c[0] - a[0]));
                    }
                }
            }
        }
        let mut aberta = false;
        for k in 0..nz {
            for j in 0..ny {
                let x = &mut cortes[k * ny + j];
                x.sort_by(Real::total_cmp);
                aberta |= x.len() % 2 == 1;
                for par in x.chunks_exact(2) {
                    for i in 0..nx {
                        let q = (i as Real + 0.5) * self.dx;
                        if q > par[0] && q < par[1] {
                            cheio[k * ny * nx + j * nx + i] = true;
                        }
                    }
                }
            }
        }
        if aberta {
            self.avisos.push(format!("a malha «{nome}» não está fechada: algumas filas ficaram sem encher"));
        }
        // `por` percorre as células por ordem, uma vez cada
        let c = std::cell::Cell::new(0);
        self.por(nome, material, watts, |_| { let i: usize = c.get(); c.set(i + 1); cheio[i] })
    }

    /// Temperatura inicial (°C) em toda a parte. Também define o ar parado.
    pub fn temperatura_inicial(&mut self, t: impl Fn([Real; 3]) -> Real) {
        for c in 0..self.mat.len() {
            let v = t(self.centro(c)) - self.sala;
            (self.t[0][c], self.t[1][c], self.t[2][c]) = (v, v, v);
        }
    }

    // ---------- avançar ----------

    /// Avança `segundos` de tempo real.
    pub fn avancar(&mut self, segundos: Real) { self.correr((segundos / self.dt).ceil() as usize) }
    pub fn passo(&mut self) { self.correr(1) }
    /// Regime estável: avança janelas de `janela` segundos até as médias dos sólidos mudarem menos de `tolerancia` °C entre duas
    /// janelas e o calor guardado ficar abaixo de 1 % das fontes. As médias e o balanço que ficam são os da última janela.
    /// Usa-se com `pressa` alta: a temperatura final é a mesma, porque a inércia só conta enquanto a temperatura muda.
    /// Devolve o tempo que correu, ou `None` se chegou a `maximo` sem assentar.
    pub fn regime(&mut self, janela: Real, tolerancia: Real, maximo: Real) -> Option<Real> {
        let mut antes = vec![Real::INFINITY; self.solidos.len()];
        let mut t = 0.;
        while t < maximo {
            self.zerar_medias();
            self.zerar_balanco();
            for _ in 0..40 {
                self.avancar(janela / 40.);
                self.amostrar();
            }
            t += janela;
            let agora: Vec<Real> = (0..self.solidos.len()).map(|i| self.temperatura(i).0).collect();
            let muda = agora.iter().zip(&antes).map(|(a, b)| (a - b).abs()).fold(0., |m: Real, x| if x <= m { m } else { x });
            antes = agora;
            let b = self.balanco();
            if muda < tolerancia && b.guardado.abs() <= 0.01 * (b.fontes.abs() + b.paredes.abs()) {
                return Some(t);
            }
            if !muda.is_finite() && t > janela {
                return None;
            }
        }
        None
    }

    pub fn correr(&mut self, passos: usize) {
        if self.radiacao.is_none() {
            return self.troco(passos);
        }
        let mut falta = passos;
        while falta > 0 {
            let n = falta.min(CADENCIA);
            self.radiar();
            self.troco(n);
            let r = self.radiacao.as_ref().map_or(0., |r| r.para_a_sala);
            self.balanco.radiacao += r * n as Real * self.dt;
            falta -= n;
        }
    }
    fn troco(&mut self, passos: usize) {
        if passos == 0 {
            return;
        }
        if !self.pronto {
            self.preparar();
        }
        let fios = if cfg!(target_arch = "wasm32") { 1 } else { self.fios.clamp(1, self.n[2].max(1)) };
        let (dx, dt) = (self.dx, self.dt);
        // tudo em unidades de grelha
        let nu = self.fluido.nu * dt / (dx * dx);
        if nu > 0.35 && !self.avisos.iter().any(|a| a.starts_with("o ar é viscoso")) {
            self.avisos.push(format!("o ar é viscoso de mais para esta malha ({nu:.2} em unidades de grelha, convém menos de 0,35): dá uma velocidade prevista maior"));
        }
        let kar = self.fluido.k / (self.fluido.rho * self.fluido.cp) * dt / (dx * dx);
        let g = self.gravidade.map(|g| -g * self.fluido.beta * dt * dt / dx);
        let cap = self.fluido.rho * self.fluido.cp;
        // por sólido: condutividade, 1/capacidade e fonte por célula, relativas ao ar
        let mats: Vec<[Real; 3]> = self.solidos.iter().map(|s| {
            let k = s.material.k / cap * dt / (dx * dx);
            // a condução explícita só é estável até k/c = 1/6: a pressa para aí e, se nem assim chegar, baixa-se a condutividade
            let inteira = s.material.rho * s.material.cp / cap;
            let c = (inteira / self.pressa).max(k / 0.12).min(inteira);
            if k > 0.16 * inteira && !self.avisos.iter().any(|a| a.contains(&s.nome)) {
                self.avisos.push(format!("«{}» conduz calor depressa de mais para esta malha: usei {:.0} W/(m·K) em vez de {:.0}", s.nome, 0.16 * inteira / k * s.material.k, s.material.k));
            }
            [k.min(0.16 * c), 1. / c, s.watts / s.celulas.max(1) as Real / (cap * dx * dx * dx) * dt]
        }).collect();
        let vel = dt / dx;
        let ctx = Contexto {
            n: self.n, nu, kar, g, mats: &mats, lados: self.lados.map(|l| match l {
                Lado::Parede { vel: v, calor } => LadoG { tipo: 1, vel: v.map(|x| x * vel), calor: match calor {
                    Calor::Isolada => (0., 0.),
                    Calor::Temp(t) => (1., t - self.sala),
                    Calor::Fluxo(q) => (2., q * dt / (cap * dx)),
                } },
                Lado::Entrada { vel: v, temp } => LadoG { tipo: 2, vel: v.map(|x| x * vel), calor: (0., temp - self.sala) },
                _ => LadoG { tipo: 3, vel: [0.; 3], calor: (0., 0.) },
            }),
            wale: self.remoinhos * self.remoinhos, prt: 1. / self.prandtl_turbulento, com_calor: self.com_calor,
            mat: &self.mat, marca: &self.marca, qual: &self.qual, bordas: &self.bordas, extra: &self.extra, esp: &self.esp, ganho: &self.ganho, por_watt: dt / (cap * dx * dx * dx),
            saltos: std::array::from_fn(|k| self.salto(k)), sopros: self.ventoinhas.iter().map(|v| v.direcao).collect(),
        };
        let [fa, fb] = &mut self.f;
        let [ta, tb, tc] = &mut self.t;
        let [na, nb] = &mut self.nt;
        let [ua, ub] = &mut self.u;
        let f = [Ponteiros(fa.as_mut_ptr()), Ponteiros(fb.as_mut_ptr())];
        let t = [Ponteiros(ta.as_mut_ptr()), Ponteiros(tb.as_mut_ptr()), Ponteiros(tc.as_mut_ptr())];
        let u = [Ponteiros(ua.as_mut_ptr()), Ponteiros(ub.as_mut_ptr())];
        let nt = [Ponteiros(na.as_mut_ptr()), Ponteiros(nb.as_mut_ptr())];
        let (par, trio) = ((self.passos % 2) as usize, (self.passos % 3) as usize);
        // o que só um fio mexe, entre barreiras
        let forca: Vec<Real> = self.ventoinhas.iter().map(|v| v.empurra(self.fluido.rho) / (self.fluido.rho * v.camadas) * vel * vel).collect();
        let forca = forca.into_boxed_slice();
        let pf = Ponteiros(Box::into_raw(forca) as *mut Real);
        let nv = self.ventoinhas.len();
        let vents = Ponteiros(&mut self.ventoinhas as *mut Vec<Ventoinha>);
        let (rho, area, m) = (self.fluido.rho, dx * dx, self.mat.len());
        // abre as entradas em dez travessias do som: abrir de repente dava uma pancada de pressão (golpe de aríete)
        let (inicio, abertura) = (self.passos, 17. * *self.n.iter().max().unwrap() as Real);
        let barreira = Barreira::nova(fios);
        let trabalho = |fio: usize| -> Somas {
            let (z0, z1) = (ctx.n[2] * fio / fios, ctx.n[2] * (fio + 1) / fios);
            let mut s = Somas::default();
            for i in 0..passos {
                let a = (par + i) % 2;
                // SEGURANÇA: cada fio só escreve nas suas camadas do lado novo; o lado velho só se lê. `forca` só muda entre as duas barreiras.
                unsafe {
                    let forcas = std::slice::from_raw_parts(pf.ptr(), nv);
let p = Passo {
                        f: &f[a], g: &f[1 - a], t: &t[(trio + i) % 3], ta: &t[(trio + i + 2) % 3], tn: &t[(trio + i + 1) % 3],
                        u: &u[a], un: &u[1 - a], nt: &nt[a], nn: &nt[1 - a], ventos: forcas,
                        abre: ((inicio + i as u64) as Real / abertura).min(1.),
                    };
                    ctx.camadas(z0, z1, &p, &mut s);
                }
                if fios > 1 {
                    barreira.espera();
                }
                if fio == 0 && nv > 0 {
                    unsafe {
                        for (j, v) in vents.em(0).iter_mut().enumerate() {
                            let soma: Real = v.celulas.iter().map(|&c| (0..3).map(|q| *u[1 - a].em(q * m + c as usize) as Real * v.direcao[q]).sum::<Real>()).sum();
                            // as pás têm inércia: seguem o caudal, mas não o som. A responder a cada passo, alimentavam ondas de pressão.
                            v.caudal += (soma / vel * area / v.camadas * 3600. - v.caudal) * 0.002;
                            v.pressao = v.pressao_a(v.caudal);
                            *pf.em(j) = v.empurra(rho) / (rho * v.camadas) * vel * vel;
                        }
                    }
                }
                if fios > 1 && nv > 0 {
                    barreira.espera();
                }
            }
            s
        };
        let mut s = Somas::default();
        if fios == 1 {
            s = trabalho(0);
        } else {
            std::thread::scope(|e| {
                let outros: Vec<_> = (1..fios).map(|i| { let t = &trabalho; e.spawn(move || t(i)) }).collect();
                s.junta(&trabalho(0));
                for o in outros {
                    s.junta(&o.join().expect("um fio do ar parou"));
                }
            });
        }
        // SEGURANÇA: já não há fios; é a mesma caixa criada em cima.
        unsafe { drop(Box::from_raw(std::ptr::slice_from_raw_parts_mut(pf.0, nv))) };
        self.passos += passos as u64;
        let w = cap * dx * dx * dx / dt;
        self.balanco.fontes += s.fontes * w * dt;
        self.balanco.paredes += s.paredes * w * dt;
        self.balanco.sai_ar += s.sai * w * dt;
        self.balanco.guardado += s.guardado * w * dt;
        self.tempo_balanco += passos as Real * dt;
        self.rapidez = s.rapidez.sqrt();
        self.vigiar(s.quente);
    }
    fn vigiar(&mut self, quente: Real) {
        let mut diz = |chave: &str, texto: String| {
            if !self.avisos.iter().any(|a| a.starts_with(chave)) {
                self.avisos.push(texto);
            }
        };
        if !self.rapidez.is_finite() || !quente.is_finite() {
            diz("o cálculo rebentou", "o cálculo rebentou: usa um passo de tempo mais curto ou liga os remoinhos".into());
        } else if self.rapidez > 0.1 {
            diz("a velocidade de grelha", format!("a velocidade de grelha chegou a {:.2}: acima de 0,1 o ar deixa de se portar como incompressível. Dá uma velocidade prevista maior.", self.rapidez));
        }
        if quente > 30. && self.gravidade != [0.; 3] {
            diz("há ar mais de 30 °C", format!("há ar mais de 30 °C acima da sala ({quente:.0} °C): a aproximação de Boussinesq perde precisão"));
        }
    }
    /// Maior velocidade no último pedaço (em unidades de grelha; deve ficar abaixo de 0,1).
    pub fn velocidade_de_grelha(&self) -> Real { self.rapidez }

    // ---------- ler ----------

    fn lado(&self) -> usize { (self.passos % 2) as usize }
    fn agora(&self) -> usize { (self.passos % 3) as usize }
    /// Temperatura (°C) de uma célula.
    pub fn temp(&self, c: usize) -> Real { self.t[self.agora()][c] + self.sala }
    /// Velocidade do ar (m/s) numa célula.
    pub fn vel(&self, c: usize) -> [Real; 3] { std::array::from_fn(|i| self.u[self.lado()][i * self.mat.len() + c] as Real * self.dx / self.dt) }
    /// Pressão (Pa) em relação à sala, sem o peso do ar.
    pub fn pressao(&self, c: usize) -> Real {
        let m = self.mat.len();
        let r: Real = (0..19).map(|k| self.f[self.lado()][k * m + c] as Real).sum();
        r / 3. * self.fluido.rho * (self.dx / self.dt).powi(2)
    }
    /// Massa de todo o ar, em relação à que lá estava no início (0 = igual).
    pub fn massa_a_mais(&self) -> Real {
        let m = self.mat.len();
        let f = &self.f[self.lado()];
        let livres = self.mat.iter().filter(|&&x| x == 0).count() as Real;
        (0..19).map(|k| (0..m).filter(|&c| self.mat[c] == 0).map(|c| f[k * m + c] as Real).sum::<Real>()).sum::<Real>() / livres
    }
    /// Temperatura média e máxima de um sólido (°C).
    pub fn temperatura(&self, id: usize) -> (Real, Real) {
        let com_media = !self.media_t.is_empty() && self.amostras > 0;
        let (mut soma, mut max, mut n) = (0., Real::NEG_INFINITY, 0.);
        for c in 0..self.mat.len() {
            if self.mat[c] == id as u16 + 1 {
                let t = if com_media { self.media_t[c] / self.amostras as Real + self.sala } else { self.temp(c) };
                soma += t;
                max = max.max(t);
                n += 1.;
            }
        }
        (soma / n, max)
    }
    /// Potências médias desde a última chamada a `zerar_balanco` (W).
    pub fn balanco(&self) -> Balanco {
        let t = self.tempo_balanco.max(1e-300);
        Balanco { fontes: self.balanco.fontes / t, paredes: self.balanco.paredes / t, sai_ar: self.balanco.sai_ar / t, radiacao: self.balanco.radiacao / t, guardado: self.balanco.guardado / t }
    }
    pub fn zerar_balanco(&mut self) {
        self.balanco = Balanco::default();
        self.tempo_balanco = 0.;
    }
    /// Junta o instante atual às médias no tempo (`media_t` acima da sala, `media_u` em m/s: divide por `amostras`).
    pub fn amostrar(&mut self) {
        if self.media_t.is_empty() {
            self.media_t = vec![0.; self.mat.len()];
            self.media_u = vec![[0.; 3]; self.mat.len()];
        }
        let l = self.agora();
        for c in 0..self.mat.len() {
            self.media_t[c] += self.t[l][c];
            let v = self.vel(c);
            for q in 0..3 {
                self.media_u[c][q] += v[q];
            }
        }
        self.amostras += 1;
    }
    pub fn amostras(&self) -> usize { self.amostras }
    pub fn zerar_medias(&mut self) {
        self.media_t.clear();
        self.media_u.clear();
        self.amostras = 0;
    }
    /// Calor que entra por um lado de parede neste instante (W).
    pub fn calor_do_lado(&self, l: usize) -> Real {
        let (a, fim) = (l / 2, l % 2 == 1);
        let mut s = 0.;
        for c in 0..self.mat.len() {
            let p = [c % self.n[0], c / self.n[0] % self.n[1], c / self.n[0] / self.n[1]];
            if p[a] != if fim { self.n[a] - 1 } else { 0 } {
                continue;
            }
            if let Lado::Parede { calor, .. } = self.lados[l] {
                let k = if self.mat[c] == 0 { self.fluido.k } else { self.solidos[self.mat[c] as usize - 1].material.k };
                s += match calor {
                    Calor::Isolada => 0.,
                    Calor::Temp(t) => 2. * k * (t - self.temp(c)) * self.dx,
                    Calor::Fluxo(q) => q * self.dx * self.dx,
                };
            }
        }
        s
    }
}

/// Lê um STL, binário ou de texto. `escala` passa as unidades do ficheiro a metros (0,001 para milímetros).
pub fn ler_stl(dados: &[u8], escala: Real) -> Result<Vec<[[Real; 3]; 3]>, String> {
    let n = dados.get(80..84).map_or(0, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize);
    if n > 0 && dados.len() == 84 + n * 50 {
        let num = |i: usize| f32::from_le_bytes([dados[i], dados[i + 1], dados[i + 2], dados[i + 3]]) as Real * escala;
        return Ok((0..n).map(|t| std::array::from_fn(|v| std::array::from_fn(|q| num(84 + t * 50 + 12 + v * 12 + q * 4)))).collect());
    }
    let texto = std::str::from_utf8(dados).map_err(|_| "não é um STL: o tamanho não bate certo e também não é texto")?;
    let mut v = Vec::new();
    for l in texto.lines() {
        if let Some(r) = l.trim().strip_prefix("vertex") {
            let n: Vec<Real> = r.split_whitespace().filter_map(|x| x.parse::<Real>().ok()).map(|x| x * escala).collect();
            v.push(<[Real; 3]>::try_from(n).map_err(|_| format!("vértice mal escrito: {l}"))?);
        }
    }
    if v.is_empty() || v.len() % 3 != 0 {
        return Err("o STL não tem triângulos completos".into());
    }
    Ok(v.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect())
}

fn dist_eixo(p: [Real; 3], a: [Real; 3], b: [Real; 3]) -> Option<Real> {
    let d: [Real; 3] = std::array::from_fn(|q| b[q] - a[q]);
    let l2: Real = d.iter().map(|x| x * x).sum();
    let s = (0..3).map(|q| (p[q] - a[q]) * d[q]).sum::<Real>() / l2;
    if !(0. ..=1.).contains(&s) {
        return None;
    }
    Some((0..3).map(|q| (p[q] - a[q] - d[q] * s).powi(2)).sum::<Real>().sqrt())
}

#[derive(Default, Clone, Copy)]
struct Somas {
    fontes: Real,
    paredes: Real,
    sai: Real,
    guardado: Real,
    rapidez: Real,
    quente: Real,
}
impl Somas {
    fn junta(&mut self, o: &Somas) {
        self.fontes += o.fontes;
        self.paredes += o.paredes;
        self.sai += o.sai;
        self.guardado += o.guardado;
        // max() deitava fora um NaN
        if !(o.rapidez <= self.rapidez) { self.rapidez = o.rapidez }
        if !(o.quente <= self.quente) { self.quente = o.quente }
    }
}
#[derive(Clone, Copy)]
struct LadoG {
    tipo: u8, // 1 parede, 2 entrada, 3 aberto
    vel: [Real; 3],
    calor: (Real, Real), // (0 isolada, 1 temperatura, 2 fluxo; valor)
}
struct Contexto<'a> {
    n: [usize; 3],
    nu: Real,
    kar: Real,
    g: [Real; 3],
    mats: &'a [[Real; 3]],
    lados: [LadoG; 6],
    wale: Real,
    prt: Real,
    com_calor: bool,
    mat: &'a [u16],
    marca: &'a [u8],
    qual: &'a [u32],
    bordas: &'a [Borda],
    extra: &'a std::collections::BTreeMap<u32, Extra>,
    esp: &'a [f32],
    ganho: &'a [Real],
    por_watt: Real,
    saltos: [i64; 19],
    sopros: Vec<[Real; 3]>,
}
/// Um número, ou oito de uma vez: as contas escrevem-se uma vez e servem os dois.
trait Num: Copy + Add<Output = Self> + Sub<Output = Self> + Mul<Output = Self> + Div<Output = Self> + Neg<Output = Self> {
    fn de(v: Real) -> Self;
    fn raiz(self) -> Self;
    fn menor(self, o: Self) -> Self;
    fn maior(self, o: Self) -> Self;
    /// `a` onde `self` > 0, senão `b`.
    fn positivo(self, a: Self, b: Self) -> Self;
}
impl Num for Real {
    #[inline(always)]
    fn de(v: Real) -> Real { v }
    #[inline(always)]
    fn raiz(self) -> Real { self.sqrt() }
    #[inline(always)]
    fn menor(self, o: Real) -> Real { if self < o { self } else { o } }
    #[inline(always)]
    fn maior(self, o: Real) -> Real { if self > o { self } else { o } }
    #[inline(always)]
    fn positivo(self, a: Real, b: Real) -> Real { if self > 0. { a } else { b } }
}
const L: usize = 8;
/// Parte da tensão que vem das populações na regularização híbrida; o resto vem do gradiente.
const HIBRIDA: Real = 0.9;
#[derive(Clone, Copy)]
struct Oito([Real; L]);
impl Oito {
    #[inline(always)]
    fn com(self, o: Oito, f: impl Fn(Real, Real) -> Real) -> Oito {
        let mut v = [0.; L];
        for i in 0..L {
            v[i] = f(self.0[i], o.0[i]);
        }
        Oito(v)
    }
    #[inline(always)]
    unsafe fn ler(p: *const Real) -> Oito { Oito(*(p as *const [Real; L])) }
    #[inline(always)]
    unsafe fn ler32(p: *const f32) -> Oito {
        let a = *(p as *const [f32; L]);
        let mut v = [0.; L];
        for i in 0..L {
            v[i] = a[i] as Real;
        }
        Oito(v)
    }
    #[inline(always)]
    unsafe fn por32(self, p: *mut f32) {
        let mut v = [0f32; L];
        for i in 0..L {
            v[i] = self.0[i] as f32;
        }
        *(p as *mut [f32; L]) = v;
    }
    #[inline(always)]
    fn soma(self) -> Real { self.0.iter().sum() }
}
macro_rules! conta {
    ($t:ident, $f:ident, $o:tt) => {
        impl $t for Oito {
            type Output = Oito;
            #[inline(always)]
            fn $f(self, o: Oito) -> Oito { self.com(o, |a, b| a $o b) }
        }
    };
}
conta!(Add, add, +);
conta!(Sub, sub, -);
conta!(Mul, mul, *);
conta!(Div, div, /);
impl Neg for Oito {
    type Output = Oito;
    #[inline(always)]
    fn neg(self) -> Oito { self.com(self, |a, _| -a) }
}
impl Num for Oito {
    #[inline(always)]
    fn de(v: Real) -> Oito { Oito([v; L]) }
    #[inline(always)]
    fn raiz(self) -> Oito { self.com(self, |a, _| a.sqrt()) }
    #[inline(always)]
    fn menor(self, o: Oito) -> Oito { self.com(o, |a, b| if a < b { a } else { b }) }
    #[inline(always)]
    fn maior(self, o: Oito) -> Oito { self.com(o, |a, b| if a > b { a } else { b }) }
    #[inline(always)]
    fn positivo(self, a: Oito, b: Oito) -> Oito {
        let mut v = [0.; L];
        for i in 0..L {
            v[i] = if self.0[i] > 0. { a.0[i] } else { b.0[i] };
        }
        Oito(v)
    }
}

/// Temperatura na passagem entre `a` (de onde vem o ar) e `b`, com `tras` antes de `a`.
/// Terceira ordem onde é liso, sem ondas falsas onde não é (Koren, 1993).
#[inline(always)]
fn koren<N: Num>(tras: N, a: N, b: N) -> N {
    let (d, e) = (b - a, a - tras);
    let (dois, terco) = (N::de(2.), N::de(1. / 3.));
    let m = |d: N, e: N| (dois * e).menor((d + dois * e) * terco).menor(dois * d).maior(N::de(0.));
    a + N::de(0.5) * (m(d, e) - m(-d, -e))
}
/// Viscosidade dos remoinhos por resolver e a deformação do ar (xx, yy, zz, xy, xz, yz), a partir de g[i][j] = du_i/dx_j.
/// (Sd:Sd)^1,5 / ((S:S)^2,5 + (Sd:Sd)^1,25) (Nicoud e Ducros, 1999).
#[inline(always)]
fn remoinhos<N: Num>(g: &[[N; 3]; 3]) -> (N, [N; 6]) {
    let q = |i: usize, j: usize| g[i][0] * g[0][j] + g[i][1] * g[1][j] + g[i][2] * g[2][j];
    let (meio, dois) = (N::de(0.5), N::de(2.));
    let e = [g[0][0], g[1][1], g[2][2], meio * (g[0][1] + g[1][0]), meio * (g[0][2] + g[2][0]), meio * (g[1][2] + g[2][1])];
    let (a, b, c) = (q(0, 0), q(1, 1), q(2, 2));
    let tr = (a + b + c) * N::de(1. / 3.);
    let d = [a - tr, b - tr, c - tr, meio * (q(0, 1) + q(1, 0)), meio * (q(0, 2) + q(2, 0)), meio * (q(1, 2) + q(2, 1))];
    let quadrado = |v: &[N; 6]| v[0] * v[0] + v[1] * v[1] + v[2] * v[2] + dois * (v[3] * v[3] + v[4] * v[4] + v[5] * v[5]);
    let (ss, dd) = (quadrado(&e), quadrado(&d));
    let r = dd.raiz();
    let baixo = ss * ss * ss.raiz() + dd * r.raiz();
    (dd * r / baixo.maior(N::de(1e-30)), e)
}
/// Colisão regularizada até à terceira ordem, com força (Guo). `p` são os desvios em relação ao ar parado, `r` a densidade.
#[inline(always)]
fn colidir<N: Num>(p: &[N; 19], r: N, r1: N, u: [N; 3], fo: [N; 3], nu: N, e: [N; 6]) -> [N; 19] {
    let n_ = N::de;
    let [x, y, z] = u;
    let [fx, fy, fz] = fo;
    let (s1, s2, s3) = (p[7] + p[8] + p[9] + p[10], p[11] + p[12] + p[13] + p[14], p[15] + p[16] + p[17] + p[18]);
    let (xx, yy, zz) = (p[1] + p[2] + s1 + s2, p[3] + p[4] + s1 + s3, p[5] + p[6] + s2 + s3);
    let (xy, xz, yz) = (p[7] + p[8] - p[9] - p[10], p[11] + p[12] - p[13] - p[14], p[15] + p[16] - p[17] - p[18]);
    let meio = n_(0.5);
    let cs = r1 * n_(1. / 3.);
    // o que está fora do equilíbrio, já com a parte da força
    let q = [x * x, y * y, z * z, x * y, x * z, y * z].map(|v| r * v);
    let h = [x * fx, y * fy, z * fz, meio * (x * fy + y * fx), meio * (x * fz + z * fx), meio * (y * fz + z * fy)];
    let mut n = [xx - cs - q[0] + h[0], yy - cs - q[1] + h[1], zz - cs - q[2] + h[2], xy - q[3] + h[3], xz - q[4] + h[4], yz - q[5] + h[5]];
    let tau = n_(3.) * nu + meio;
    // regularização híbrida (Jacob, Malaspinas e Sagaut, 2018): parte da tensão vem do gradiente da velocidade `e`.
    // O artigo usa 2 %. Aqui são 10 %: com 2 %, a cavidade com tampa a Re = 1000 oscilava numa malha de 48 (nenhum passo de tempo
    // razoável a assentava); com 10 % dá o mesmo que com um passo quatro vezes mais curto. É um valor escolhido por ensaio (2, 10 e 30 %), não deduzido.
    let k = n_((1. - HIBRIDA) * 2. / 3.) * r * tau;
    for i in 0..6 {
        n[i] = n_(HIBRIDA) * n[i] - k * e[i];
    }
    let fica = n_(1.) - n_(1.) / tau;
    let n = n.map(|v| v * fica);
    let a: [N; 6] = [q[0] + n[0] + h[0], q[1] + n[1] + h[1], q[2] + n[2] + h[2], q[3] + n[3] + h[3], q[4] + n[4] + h[4], q[5] + n[5] + h[5]];
    // momentos de terceira ordem que a malha D3Q19 consegue ter (a mais do que os de segunda ordem)
    let dois = n_(2.);
    let xyy = q[3] * y + dois * y * n[3] + x * n[1];
    let xzz = q[4] * z + dois * z * n[4] + x * n[2];
    let yxx = q[3] * x + dois * x * n[3] + y * n[0];
    let yzz = q[5] * z + dois * z * n[5] + y * n[2];
    let zxx = q[4] * x + dois * x * n[4] + z * n[0];
    let zyy = q[5] * y + dois * y * n[5] + z * n[1];
    let base = r1 - n_(1.5) * (a[0] + a[1] + a[2]);
    let (jx, jy, jz) = (n_(3.) * (r * x + meio * fx), n_(3.) * (r * y + meio * fy), n_(3.) * (r * z + meio * fz));
    let mut g = [n_(1. / 3.) * base; 19];
    let mut poe = |k: usize, w: Real, par: N, impar: N, terceira: N| {
        let (e, o) = (n_(w) * (base + n_(4.5) * par), n_(w) * impar + terceira);
        g[k] = e + o;
        g[k + 1] = e - o;
    };
    let (w1, w2, m, t) = (1. / 18., 1. / 36., n_(-0.5), n_(0.25));
    poe(1, w1, a[0], jx, m * (xyy + xzz));
    poe(3, w1, a[1], jy, m * (yxx + yzz));
    poe(5, w1, a[2], jz, m * (zxx + zyy));
    poe(7, w2, a[0] + a[1] + dois * a[3], jx + jy, t * (xyy + yxx));
    poe(9, w2, a[0] + a[1] - dois * a[3], jx - jy, t * (xyy - yxx));
    poe(11, w2, a[0] + a[2] + dois * a[4], jx + jz, t * (xzz + zxx));
    poe(13, w2, a[0] + a[2] - dois * a[4], jx - jz, t * (xzz - zxx));
    poe(15, w2, a[1] + a[2] + dois * a[5], jy + jz, t * (yzz + zyy));
    poe(17, w2, a[1] + a[2] - dois * a[5], jy - jz, t * (yzz - zyy));
    g
}
#[inline(always)]
fn soma_de<N: Num>(p: &[N; 19]) -> N {
    p[0] + (p[1] + p[2] + p[3] + p[4] + p[5] + p[6]) + (p[7] + p[8] + p[9] + p[10] + p[11] + p[12]) + (p[13] + p[14] + p[15] + p[16] + p[17] + p[18])
}
#[inline(always)]
fn impulso<N: Num>(p: &[N; 19]) -> [N; 3] {
    [
        p[1] - p[2] + p[7] - p[8] + p[9] - p[10] + p[11] - p[12] + p[13] - p[14],
        p[3] - p[4] + p[7] - p[8] - p[9] + p[10] + p[15] - p[16] + p[17] - p[18],
        p[5] - p[6] + p[11] - p[12] - p[13] + p[14] + p[15] - p[16] - p[17] + p[18],
    ]
}
/// Os dados de um passo: `f`, `u`, `nt`, `t` e `ta` só se leem; `g`, `un`, `nn` e `tn` só se escrevem, cada fio nas suas camadas.
struct Passo<'a> {
    f: &'a Ponteiros<f32>,
    g: &'a Ponteiros<f32>,
    t: &'a Ponteiros<Real>,
    ta: &'a Ponteiros<Real>,
    tn: &'a Ponteiros<Real>,
    u: &'a Ponteiros<f32>,
    un: &'a Ponteiros<f32>,
    nt: &'a Ponteiros<f32>,
    nn: &'a Ponteiros<f32>,
    ventos: &'a [Real],
    /// Quanto já abriram as entradas e as ventoinhas, de 0 a 1.
    abre: Real,
}
impl Contexto<'_> {
    unsafe fn camadas(&self, z0: usize, z1: usize, p: &Passo, s: &mut Somas) {
        #[cfg(target_arch = "x86_64")]
        if std::is_x86_feature_detected!("avx2") {
            return self.camadas_avx2(z0, z1, p, s);
        }
        self.camadas_base(z0, z1, p, s)
    }
    #[cfg(target_arch = "x86_64")]
    #[target_feature(enable = "avx2")]
    unsafe fn camadas_avx2(&self, z0: usize, z1: usize, p: &Passo, s: &mut Somas) { self.camadas_base(z0, z1, p, s) }
    #[inline(always)]
    unsafe fn camadas_base(&self, z0: usize, z1: usize, p: &Passo, s: &mut Somas) {
        let plano = self.n[0] * self.n[1];
        let (mut c, fim) = (z0 * plano, z1 * plano);
        while c < fim {
            if c + L <= fim && self.marca[c..c + L].iter().all(|&m| m & LISA != 0) {
                self.oito(c, p, s);
                c += L;
            } else {
                self.uma(c, p, s);
                c += 1;
            }
        }
    }

    /// Oito células de ar seguidas, longe de paredes e de ventoinhas.
    #[inline(always)]
    unsafe fn oito(&self, c: usize, d: &Passo, s: &mut Somas) {
        let m = self.mat.len();
        let n_ = Oito::de;
        let viz = |k: usize| (c as i64 - self.saltos[k]) as usize;
        let mut p = [n_(0.); 19];
        for k in 0..19 {
            p[k] = Oito::ler32(d.f.ptr().add(k * m + viz(k)));
        }
        let r1 = soma_de(&p);
        let r = n_(1.) + r1;
        let te = Oito::ler(d.t.ptr().add(c));
        let mut tnovo = te;
        if self.com_calor {
            let meio = |c: usize| n_(1.5) * Oito::ler(d.t.ptr().add(c)) - n_(0.5) * Oito::ler(d.ta.ptr().add(c));
            let kt = |c: usize| if self.wale > 0. { n_(self.kar) + Oito::ler32(d.nt.ptr().add(c)) * n_(self.prt) } else { n_(self.kar) };
            let ka = kt(c);
            let mut calor = n_(0.);
            for k in 1..7 {
                let v = viz(k);
                let kb = kt(v);
                calor = calor + n_(2.) * ka * kb / (ka + kb) * (Oito::ler(d.t.ptr().add(v)) - te);
            }
            let eu = meio(c);
            let mut velha = Oito::ler32(d.f.ptr().add(c));
            // pares de vizinhas opostas: cada uma já é o «atrás» da outra
            for k in (1..19).step_by(2) {
                let (va, vb) = (viz(k), viz(k + 1));
                let (ta, tb) = (meio(va), meio(vb));
                let (sa, sb) = (Oito::ler32(d.f.ptr().add((k + 1) * m + c)), Oito::ler32(d.f.ptr().add(k * m + c)));
                velha = velha + sa + sb;
                let (ma, mb) = (sa - p[k], sb - p[k + 1]);
                let (longe_a, longe_b) = (meio((va as i64 - self.saltos[k]) as usize), meio((vb as i64 + self.saltos[k]) as usize));
                let qa = ma.positivo(koren(tb, eu, ta), koren(longe_a, ta, eu));
                let qb = mb.positivo(koren(ta, eu, tb), koren(longe_b, tb, eu));
                calor = calor - ma * qa - mb * qb;
            }
            let e = (n_(1.) + velha) * te;
            tnovo = (e + calor) / r;
            s.guardado += (r * tnovo - e).soma();
            for &v in &tnovo.0 {
                if !(v <= s.quente) { s.quente = v }
            }
        }
        *(d.tn.ptr().add(c) as *mut [Real; L]) = tnovo.0;
        let rt = r * tnovo;
        let fo = [rt * n_(self.g[0]), rt * n_(self.g[1]), rt * n_(self.g[2])];
        let j = impulso(&p);
        let ir = n_(1.) / r;
        let u = [(j[0] + n_(0.5) * fo[0]) * ir, (j[1] + n_(0.5) * fo[1]) * ir, (j[2] + n_(0.5) * fo[2]) * ir];
        let mut nu = n_(self.nu);
        let grad;
        {
            let mut g = [[n_(0.); 3]; 3];
            for a in 0..3 {
                let (tras, frente) = (viz(2 * a + 1), viz(2 * a + 2));
                for i in 0..3 {
                    g[i][a] = n_(0.5) * (Oito::ler32(d.u.ptr().add(i * m + frente)) - Oito::ler32(d.u.ptr().add(i * m + tras)));
                }
            }
            let (v, e) = remoinhos(&g);
            let v = v * n_(self.wale);
            v.por32(d.nn.ptr().add(c));
            nu = nu + v;
            grad = e;
        }
        if !self.esp.is_empty() {
            nu = nu + Oito::ler32(self.esp.as_ptr().add(c));
        }
        let g = colidir(&p, r, r1, u, fo, nu, grad);
        for k in 0..19 {
            g[k].por32(d.g.ptr().add(k * m + c));
        }
        for i in 0..3 {
            u[i].por32(d.un.ptr().add(i * m + c));
        }
        for &v in &(u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).0 {
            if !(v <= s.rapidez) { s.rapidez = v }
        }
    }

    /// Temperatura do ar que passa de `de` para `para` ao longo da direção k.
    #[inline(always)]
    unsafe fn passa(&self, ta: &impl Fn(usize) -> Real, de: usize, para: usize, k: usize) -> Real {
        let tras = if self.marca[de] & BORDA == 0 { (de as i64 - self.saltos[k]) as usize } else {
            let w = &self.bordas[self.qual[de] as usize];
            if w.tipo[k] != AR {
                return 0.5 * (ta(de) + ta(para));
            }
            w.par[k] as usize
        };
        koren(ta(tras), ta(de), ta(para))
    }
    /// Uma célula qualquer: sólido, ar junto a uma parede, ventoinha ou painel.
    #[inline(always)]
    unsafe fn uma(&self, c: usize, d: &Passo, s: &mut Somas) {
        let m = self.mat.len();
        let (f, t) = (d.f, d.t);
        // a temperatura a meio do passo: dá segunda ordem no tempo
        let meio = |c: usize| 1.5 * *t.em(c) - 0.5 * *d.ta.em(c);
        let marca = self.marca[c];
        let borda = if marca & BORDA != 0 { Some(&self.bordas[self.qual[c] as usize]) } else { None };
        // vizinho na direção de onde vem k (só interessa se não for parede)
        let viz = |k: usize| match borda { None => (c as i64 - self.saltos[k]) as usize, Some(b) => b.par[k] as usize };
        let tipo = |k: usize| match borda { None => AR, Some(b) => b.tipo[k] };
        let solido = marca & SOLIDO != 0;
        let te = *t.em(c);
        let kt = |c: usize| if self.wale > 0. { self.kar + *d.nt.em(c) as Real * self.prt } else { self.kar };
        // ---------- calor que passa por condução ----------
        let mut calor = 0.;
        if self.com_calor {
            let ka = if solido { self.mats[self.mat[c] as usize - 1][0] } else { kt(c) };
            for k in 1..7 {
                let q = tipo(k);
                if q >= FACE {
                    let l = &self.lados[(q - FACE) as usize];
                    if l.tipo == 1 {
                        let w = if l.calor.0 == 1. { 2. * ka * (l.calor.1 - te) } else if l.calor.0 == 2. { l.calor.1 } else { 0. };
                        calor += w;
                        s.paredes += w;
                    }
                    continue;
                }
                if q == ESPELHO {
                    continue;
                }
                let v = viz(k);
                let kb = if self.mat[v] != 0 { self.mats[self.mat[v] as usize - 1][0] } else { kt(v) };
                calor += 2. * ka * kb / (ka + kb) * (*t.em(v) - te);
            }
        }
        if solido {
            if self.com_calor {
                let [_, inv, fonte] = self.mats[self.mat[c] as usize - 1];
                s.fontes += fonte;
                let calor = calor + fonte + if self.ganho.is_empty() { 0. } else { self.ganho[c] * self.por_watt };
                s.guardado += calor;
                *d.tn.em(c) = te + calor * inv;
            }
            return;
        }
        // ---------- o ar que chega ----------
        let mut p = [0. as Real; 19];
        p[0] = *f.em(c) as Real;
        match borda {
            None => {
                for k in 1..19 {
                    p[k] = *f.em(k * m + (c as i64 - self.saltos[k]) as usize) as Real;
                }
            }
            Some(b) => {
                for k in 1..19 {
                    p[k] = match b.tipo[k] {
                        AR | ESPELHO => *f.em(b.dir[k] as usize * m + b.par[k] as usize) as Real,
                        MATERIA => *f.em(oposto(k) * m + c) as Real,
                        q => {
                            let l = &self.lados[(q - FACE) as usize];
                            let vai = *f.em(oposto(k) * m + c) as Real;
                            let cu = |v: [Real; 3]| C[k][0] as Real * v[0] + C[k][1] as Real * v[1] + C[k][2] as Real * v[2];
                            if l.tipo != 3 {
                                vai + 6. * W[k] * cu(l.vel) * if l.tipo == 2 { d.abre } else { 1. }
                            } else {
                                // aberto: à saída a pressão é a da sala; à entrada o ar da sala acelera e a pressão desce ½·v²
                                let v: [Real; 3] = std::array::from_fn(|i| *d.u.em(i * m + c) as Real);
                                let v2 = v[0] * v[0] + v[1] * v[1] + v[2] * v[2];
                                let a = ((q - FACE) / 2) as usize;
                                let entra = if (q - FACE) % 2 == 0 { v[a] > 0. } else { v[a] < 0. };
                                let r = if entra { -1.5 * v2 } else { 0. };
                                let x = cu(v);
                                -vai + 2. * W[k] * (r + 4.5 * x * x - 1.5 * v2)
                            }
                        }
                    };
                }
            }
        }
        let r1 = soma_de(&p);
        let r = 1. + r1;
        // ---------- calor levado pelo ar: a massa que troca com cada vizinho, vezes a temperatura dela ----------
        let mut tnovo = te;
        if self.com_calor {
            let mut velha = *f.em(c) as Real;
            let mut energia = 0.;
            for k in 1..19 {
                // sai f_o desta célula na direção contrária, e chega p[k] da vizinha
                let o = oposto(k);
                let sai = *f.em(o * m + c) as Real;
                velha += sai;
                let q = tipo(k);
                if q == MATERIA {
                    continue;
                }
                let massa = sai - p[k];
                if q >= FACE {
                    let l = &self.lados[(q - FACE) as usize];
                    if l.tipo == 1 {
                        // uma parede a deslizar empurra o ar mas não deixa passar calor
                        energia -= massa * te;
                        continue;
                    }
                    let quente = if massa > 0. { meio(c) } else { l.calor.1 };
                    energia -= massa * quente;
                    s.sai += massa * quente;
                    continue;
                }
                let v = viz(k);
                energia -= massa * if q == ESPELHO { 0.5 * (meio(c) + meio(v)) } else if massa > 0. { self.passa(&meio, c, v, o) } else { self.passa(&meio, v, c, k) };
            }
            let e = (1. + velha) * te;
            tnovo = (e + energia + calor) / r;
            s.guardado += r * tnovo - e;
            if !(tnovo <= s.quente) { s.quente = tnovo }
        }
        // ---------- forças ----------
        let mut fo = [r * tnovo * self.g[0], r * tnovo * self.g[1], r * tnovo * self.g[2]];
        let j = impulso(&p);
        if marca & EXTRA != 0 {
            match self.extra[&(c as u32)] {
                Extra::Ventoinha(i) => {
                    for q in 0..3 {
                        fo[q] += r * d.ventos[i] * d.abre * self.sopros[i][q];
                    }
                }
                Extra::Painel { eixo, k } => {
                    // travão ½·K·v·|v|, resolvido com a velocidade já travada: nunca inverte o ar
                    let v = (j[eixo] + 0.5 * fo[eixo]) / r;
                    let w = if k > 0. { (-1. + (1. + k * v.abs()).sqrt()) / (0.5 * k) * v.signum() } else { v };
                    fo[eixo] += 2. * r * (w - v);
                }
            }
        }
        let u: [Real; 3] = std::array::from_fn(|q| (j[q] + 0.5 * fo[q]) / r);
        // ---------- remoinhos por resolver ----------
        let (v, grad) = remoinhos(&self.gradiente(c, borda, d.u, d.abre));
        *d.nn.em(c) = (v * self.wale) as f32;
        let mut nu = self.nu + v * self.wale;
        if !self.esp.is_empty() {
            nu += self.esp[c] as Real;
        }
        let g = colidir(&p, r, r1, u, fo, nu, grad);
        for k in 0..19 {
            *d.g.em(k * m + c) = g[k] as f32;
        }
        for i in 0..3 {
            *d.un.em(i * m + c) = u[i] as f32;
        }
        *d.tn.em(c) = tnovo;
        let v2 = u[0] * u[0] + u[1] * u[1] + u[2] * u[2];
        if !(v2 <= s.rapidez) { s.rapidez = v2 }
    }
    /// g[i][j] = du_i/dx_j por diferenças centradas.
    #[inline(always)]
    unsafe fn gradiente(&self, c: usize, borda: Option<&Borda>, u: &Ponteiros<f32>, abre: Real) -> [[Real; 3]; 3] {
        let m = self.mat.len();
        let em = |c: usize| -> [Real; 3] { std::array::from_fn(|i| *u.em(i * m + c) as Real) };
        let eu = em(c);
        // a velocidade do vizinho; do lado de lá de uma parede é a espelhada, para dar zero na superfície
        let viz = |k: usize| -> [Real; 3] {
            match borda {
                None => em((c as i64 - self.saltos[k]) as usize),
                Some(b) => match b.tipo[k] {
                    AR => em(b.par[k] as usize),
                    MATERIA => eu.map(|x| -x),
                    ESPELHO => { let mut v = eu; let a = (k - 1) / 2; v[a] = -v[a]; v }
                    q => { let l = &self.lados[(q - FACE) as usize]; if l.tipo == 3 { eu } else { { let q = if l.tipo == 2 { abre } else { 1. }; std::array::from_fn(|i| 2. * q * l.vel[i] - eu[i]) } } }
                },
            }
        };
        let mut g = [[0.; 3]; 3];
        for a in 0..3 {
            let (tras, frente) = (viz(2 * a + 1), viz(2 * a + 2));
            for i in 0..3 {
                g[i][a] = 0.5 * (frente[i] - tras[i]);
            }
        }
        g
    }
}
