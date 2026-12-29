//! Cenas de moléculas, fluidos, calor, luz e mecânica quântica.
use crate::*;
use fisica::calor::{Chapa, Rede, Troca, SIGMA};
use fisica::colisao2::Forma2;
use fisica::d2::Mundo2;
use fisica::fratura::Sorte;
use fisica::ondas::*;
use fisica::otica::*;
use fisica::particulas::*;
use fisica::Modo;

pub fn criar(id: u32) -> Option<Box<dyn Cena>> {
    Some(match id {
        12 => Box::new(Gas::novo(2.)),
        13 => Box::new(Boiar::novo(500.)),
        14 => Box::new(Karman::novo(100.)),
        15 => Box::new(Calor::novo()),
        16 => Box::new(Fendas::novo(16., 64.)),
        17 => Box::new(Dualidade::novo(false)),
        18 => Box::new(Tunel::novo(0.6, 2.)),
        19 => Box::new(Prisma { inc: 59.8, meio: 0 }),
        20 => Box::new(Metal::novo(1600.)),
        21 => Box::new(Bolha { cima: 80., baixo: 750. }),
        22 => Box::new(Render),
        _ => return None,
    })
}
/// Azul → branco → vermelho.
fn divergente(x: f64) -> [f64; 3] {
    let x = x.clamp(-1., 1.);
    let (a, f) = (x.abs(), if x < 0. { [0.03, 0.2, 0.5] } else { [0.75, 0.13, 0.03] });
    std::array::from_fn(|k| 0.86 * (1. - a) + f[k] * a)
}

// ---------- 12: gás de moléculas ----------
struct Gas {
    m: Moleculas,
    e0: f64,
    t0: f64,
    temp: f64,
    vel: f64,
    n: f64,
}
const LG: f64 = 22.;
impl Gas {
    fn novo(t: f64) -> Self {
        let mut m = Moleculas::novas(3, 343, v3(LG, LG, LG), t, &mut Sorte(11));
        for _ in 0..1500 {
            m.passo(0.004);
        }
        m.impulso_paredes = 0.;
        Gas { e0: m.energia(), t0: m.t, m, temp: 0., vel: 0., n: 0. }
    }
}
impl Cena for Gas {
    fn descricao(&self) -> String {
        desc(v3(1.5, 0.9, 2.2), V3::ZERO, None, vec![], vec![comando("Temperatura inicial", 0.5, 6., 0.5, 2., "ε/k")], ",\"pontos\":0.024")
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Gas::novo(v); }
    fn avancar(&mut self, _: f64) {
        for _ in 0..6 {
            self.m.passo(0.004);
            self.temp += self.m.temperatura();
            self.vel += self.m.v.iter().map(|v| v.norma()).sum::<f64>() / self.m.v.len() as f64;
            self.n += 1.;
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let k = 1.6 / LG;
        for (x, v) in self.m.x.iter().zip(&self.m.v) {
            let s = (v.norma() / 5.).min(1.);
            q.ponto((*x - v3(LG, LG, LG) * 0.5) * k, [0.1 + 0.9 * s, 0.35, 0.8 * (1. - s) + 0.05]);
        }
        let c = |i: usize| v3(if i & 1 > 0 { 0.8 } else { -0.8 }, if i & 2 > 0 { 0.8 } else { -0.8 }, if i & 4 > 0 { 0.8 } else { -0.8 });
        for i in 0..8 {
            for b in [1, 2, 4] {
                if i & b == 0 {
                    q.linha(c(i), c(i | b), v3(0.3, 0.33, 0.37));
                }
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let n = self.m.x.len() as f64;
        let t = self.temp / self.n.max(1.);
        let p = self.m.impulso_paredes / (6. * LG * LG * (self.m.t - self.t0).max(1e-9));
        // segundo coeficiente do virial: corrige N·k·T/V pelas forças entre moléculas
        let (rho, h) = (n / (LG * LG * LG), 0.002);
        let ic = 1. / 2.5f64;
        let (uc, fc) = (4. * (ic.powi(12) - ic.powi(6)), 24. * (2. * ic.powi(13) - ic.powi(7)));
        let b2: f64 = (1..1250).map(|i| {
            let r = i as f64 * h;
            let u = 4. * (r.powi(-12) - r.powi(-6)) - uc + (r - 2.5) * fc;
            -2. * std::f64::consts::PI * ((-u / t).exp() - 1.) * r * r * h
        }).sum();
        let pt = rho * t * (1. + b2 * rho);
        vec![
            med("Moléculas", n, ""),
            med("Temperatura média", t, "ε/k"),
            cmp("Pressão nas paredes contra N·k·T/V corrigido", p, pt, 0.12 * pt + pt * 3. / (self.m.t - self.t0).max(1.), "ε/σ³"),
            cmp("Velocidade média (Maxwell-Boltzmann)", self.vel / self.n.max(1.), (8. * t / std::f64::consts::PI).sqrt(), 0.03 * t.sqrt(), "σ/τ"),
            cmp("Energia: desvio relativo", self.m.energia() / self.e0 - 1., 0., 5e-3, ""),
        ]
    }
}

// ---------- 13: madeira a boiar ----------
struct Boiar {
    m: Mundo2,
    rho: f64,
    media: f64,
}
impl Boiar {
    fn novo(rho: f64) -> Self {
        let mut m = Mundo2::novo(Modo::Jogo);
        let e = 0.025;
        let mut l = Liquido::novo(2, e, 1000., 1.5);
        l.viscosidade = 0.1;
        l.caixa(v3(0., 0., 0.), v3(1., 0.8, 0.));
        l.encher(V3::ZERO, v3(1., 0.4, 0.));
        let b = m.solido(Forma2::caixa(0, 0.12, 0.08), rho, [0.5, 0.52, 0.], [0.; 3]);
        let mut p = vec![];
        for i in 0..=10 {
            for j in 0..=6 {
                if i == 0 || j == 0 || i == 10 || j == 6 {
                    p.push(v3(-0.1075 + 0.215 * i as f64 / 10., -0.0675 + 0.135 * j as f64 / 6., 0.));
                }
            }
        }
        l.por_parede(b, &p);
        m.dominios.push(Box::new(l));
        Boiar { m, rho, media: rho / 1000. }
    }
    fn fundo_e_topo(&self) -> (f64, f64) {
        let l = self.m.dominio_ref::<Liquido>().unwrap();
        // superfície: média das partículas mais altas em cada coluna longe do bloco
        let (mut s, mut n) = (0., 0.);
        for k in 0..10 {
            let (a, b) = (k as f64 * 0.1, (k + 1) as f64 * 0.1);
            if (3..7).contains(&k) {
                continue;
            }
            let t = l.x.iter().filter(|x| x[0] >= a && x[0] < b).map(|x| x[1]).fold(0., f64::max);
            s += t;
            n += 1.;
        }
        (self.m.q[1] - 0.08, s / n + 0.0125)
    }
}
impl Cena for Boiar {
    fn descricao(&self) -> String {
        let o = vec![caixa(v3(0.12, 0.08, 0.06), "#c08a4e"), caixa(v3(0.52, 0.01, 0.08), "#4b545e"), caixa(v3(0.01, 0.41, 0.08), "#4b545e"), caixa(v3(0.01, 0.41, 0.08), "#4b545e")];
        desc(v3(0.15, 0.45, 1.65), v3(0., 0.02, 0.), None, o, vec![comando("Densidade do bloco", 150., 900., 50., self.rho, "kg/m³")], ",\"pontos\":0.0135")
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Boiar::novo(v); }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..2 {
            let _ = self.m.passo(dt / 2.);
        }
        let (f, t) = self.fundo_e_topo();
        self.media += ((t - f) / 0.16 - self.media) * dt.min(1.);
    }
    fn quadro(&self, q: &mut Quadro) {
        let o = v3(-0.5, -0.4, 0.);
        q.corpo(v3(self.m.q[0], self.m.q[1], 0.) + o, Quat::eixo(V3::Z, self.m.q[2]), true);
        q.corpo(v3(0., -0.41, 0.), Quat::ID, true);
        q.corpo(v3(-0.51, 0., 0.), Quat::ID, true);
        q.corpo(v3(0.51, 0., 0.), Quat::ID, true);
        let l = self.m.dominio_ref::<Liquido>().unwrap();
        for (x, v) in l.x.iter().zip(&l.v) {
            let s = (v.norma() / 1.2).min(1.);
            q.ponto(*x + o, [0.03 + 0.5 * s, 0.22 + 0.5 * s, 0.6 + 0.3 * s]);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let l = self.m.dominio_ref::<Liquido>().unwrap();
        vec![
            med("Tempo", self.m.t, "s"),
            med("Partículas de água", l.x.len() as f64, ""),
            cmp("Parte mergulhada (Arquimedes)", self.media, self.rho / 1000., 0.13, ""),
        ]
    }
}

// ---------- 14: vórtices ----------
struct Karman {
    v: Vento,
    re: f64,
    ant: f64,
    t: f64,
    sobe: Vec<f64>,
    arr: f64,
}
const KX: usize = 280;
const KY: usize = 180;
const KD: f64 = 12.;
const KU: f64 = 0.1;
impl Karman {
    fn novo(re: f64) -> Self {
        let mut v = Vento::novo(KX, KY, KU * KD / re, KU);
        v.entrada = Some(KU);
        for j in 0..KY {
            for i in 0..KX {
                // uma pequena perturbação para não esperar pela instabilidade
                if (i as f64 - 100.).hypot(j as f64 - 100.) < 8. {
                    v.uy[j * KX + i] = 0.02;
                }
            }
        }
        v.por_solido(|x, y| (x - 75.).powi(2) + (y - 90.3).powi(2) < KD * KD / 4.);
        Karman { v, re, ant: 0., t: 0., sobe: vec![], arr: 1.35 }
    }
}
impl Cena for Karman {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Número de Reynolds", 20., 180., 10., self.re, "")], &format!(",\"campo\":[{KX},{KY}]"))
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Karman::novo(v); }
    fn avancar(&mut self, _: f64) {
        for _ in 0..6 {
            self.v.passo();
            self.t += 1.;
            // o som dentro da caixa também abana o cilindro: filtra-se, porque é muito mais rápido do que os vórtices
            let l = self.ant + (self.v.arrasto[1] - self.ant) * 0.01;
            if self.ant < 0. && l >= 0. && self.t > 3000. {
                self.sobe.push(self.t + self.ant / (self.ant - l));
            }
            self.ant = l;
            self.arr += (self.v.arrasto[0] / (0.5 * KU * KU * KD) - self.arr) * 1e-3;
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let v = &self.v;
        for j in (0..KY).rev() {
            for i in 0..KX {
                let c = j * KX + i;
                if v.solido[c] {
                    q.pixel([0.02, 0.02, 0.025]);
                    continue;
                }
                let w = if i > 0 && j > 0 && i + 1 < KX && j + 1 < KY { v.uy[c + 1] - v.uy[c - 1] - v.ux[c + KX] + v.ux[c - KX] } else { 0. };
                q.pixel(divergente(w * 22.));
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let mut r = vec![med("Passos de tempo", self.t, ""), med("Coeficiente de arrasto", self.arr, "")];
        let n = self.sobe.len();
        if n >= 4 {
            let p = (self.sobe[n - 1] - self.sobe[n - 4]) / 3.;
            // Williamson (1989), válido de Re 49 a 178; as paredes da caixa aceleram um pouco o escoamento
            let e = 0.2175 - 5.1064 / self.re;
            r.push(if self.re >= 50. { cmp("Número de Strouhal", KD / (KU * p), e, 0.08 * e, "") } else { med("Número de Strouhal", KD / (KU * p), "") });
        } else if self.re < 47. {
            r.push(med("Abaixo de Re 47 não há vórtices", 0., ""));
        }
        r
    }
}

// ---------- 15: calor ----------
struct Calor {
    c: Chapa,
    dado: f64,
    pot: f64,
    e0: f64,
    lig: bool,
    t: f64,
}
const CX: usize = 150;
const CY: usize = 90;
impl Calor {
    fn novo() -> Self {
        let mut c = Chapa::nova(CX, CY, 0.002, 293., 390., 3.45e6); // cobre
        for j in 0..CY {
            for i in CX / 2..CX {
                let o = j * CX + i;
                (c.k[o], c.c[o]) = (16., 4.0e6); // aço inoxidável
            }
        }
        // rasgo com ar: o calor tem de contornar
        for j in 20..70 {
            for i in 45..48 {
                let o = j * CX + i;
                (c.k[o], c.c[o]) = (0.026, 1.2e3);
            }
        }
        Calor { e0: c.energia(), c, dado: 0., pot: 400., lig: true, t: 0. }
    }
}
impl Cena for Calor {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Potência do maçarico", 0., 1500., 50., 400., "W"), interruptor("Maçarico ligado", true)], &format!(",\"campo\":[{CX},{CY}]"))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 { self.pot = v } else { self.lig = v > 0. }
    }
    fn avancar(&mut self, dt: f64) {
        // chapa com 5 mm de espessura; o tempo corre 4 vezes mais depressa
        let dt = dt * 4.;
        let (mut n, mut s) = (0., vec![]);
        for j in 0..CY {
            for i in 0..CX {
                if (i as f64 - 25.).hypot(j as f64 - 45.) < 6. {
                    n += 1.;
                    s.push(j * CX + i);
                }
            }
        }
        let f = if self.lig { self.pot / (0.005 * n * 0.002 * 0.002) } else { 0. };
        s.iter().for_each(|&o| self.c.fonte[o] = f);
        self.c.passo(dt);
        self.t += dt;
        self.dado += if self.lig { self.pot * dt } else { 0. };
    }
    fn quadro(&self, q: &mut Quadro) {
        let mx = self.c.t.iter().fold(0., |a: f64, b| a.max(*b)).max(330.);
        for j in (0..CY).rev() {
            for i in 0..CX {
                let x = ((self.c.t[j * CX + i] - 293.) / (mx - 293.)).clamp(0., 1.);
                let risca = if i == CX / 2 || ((44..=48).contains(&i) && (20..70).contains(&j) && (i == 44 || i == 48)) { 0.25 } else { 0. };
                q.pixel([(x * 2.2).min(1.) * 0.95 + 0.015 + risca, (x * 2. - 0.6).clamp(0., 1.) * 0.85 + 0.02 + risca, (x * 4. - 3.).clamp(0., 1.) + 0.05 + 0.12 * (x * 6.).min(1.) * (1. - x) + risca]);
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let g = (self.c.energia() - self.e0) * 0.005;
        let m = |i: usize| self.c.t[45 * CX + i] - 273.15;
        vec![
            med("Tempo simulado", self.t, "s"),
            med("Debaixo do maçarico", m(25), "°C"),
            med("Lado do cobre, junto à emenda", m(70), "°C"),
            med("Lado do aço inox, ponta", m(145), "°C"),
            cmp("Calor guardado = calor dado", g, self.dado, 1e-6 * self.dado + 1e-3, "J"),
        ]
    }
}

// ---------- 16: dupla fenda com luz ----------
struct Fendas {
    l: Luz,
    lam: f64,
    d: f64,
    soma: Vec<f64>,
    media: Vec<f64>,
    cor: V3,
}
const FX: usize = 340;
const FY: usize = 460;
const FP: usize = 60;
const FR: f64 = 240.;
impl Fendas {
    fn novo(lam: f64, d: f64) -> Self {
        let mut l = Luz::nova(FX, FY, 1., 24);
        for j in 0..FY {
            let y = j as f64 - FY as f64 / 2.;
            if (y.abs() - d / 2.).abs() > 5. {
                (0..3).for_each(|k| l.metal[j * FX + FP + k] = true);
            }
        }
        // 12 a 24 células fazem de conta que são 430 a 660 nm, só para dar cor
        let nm = 430. + (lam - 12.) / 12. * 230.;
        let c = mostravel(xyz_rgb(cie(nm)));
        Fendas { l, lam, d, soma: vec![0.; 161], media: vec![0.; FX * FY], cor: c * (1. / c[0].max(c[1]).max(c[2])) }
    }
    fn angulo(k: usize) -> f64 { k as f64 * 0.25 }
}
impl Cena for Fendas {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Comprimento de onda", 12., 24., 1., self.lam, "células"), comando("Distância entre fendas", 40., 100., 4., self.d, "células")], &format!(",\"campo\":[{FX},{FY}]"))
    }
    fn mudar(&mut self, i: usize, v: f64) { *self = if i == 0 { Fendas::novo(v, self.d) } else { Fendas::novo(self.lam, v) }; }
    fn avancar(&mut self, _: f64) {
        for _ in 0..4 {
            self.l.passo();
            let s = 0.5 * sen(2. * PI * self.l.t / self.lam) * (self.l.t / 60.).min(1.);
            for j in 1..FY - 1 {
                self.l.ez[j * FX + 32] += s;
            }
            if self.l.t > 420. {
                for (k, s) in self.soma.iter_mut().enumerate() {
                    let a = Self::angulo(k).to_radians();
                    // média dos dois lados, com interpolação
                    for lado in [-1., 1.] {
                        let (x, y) = (FP as f64 + FR * cos(a), FY as f64 / 2. + lado * FR * sen(a));
                        let e = self.l.ez[y.round() as usize * FX + x.round() as usize];
                        *s += e * e;
                    }
                }
            }
        }
        for (m, e) in self.media.iter_mut().zip(&self.l.ez) {
            *m += (e * e - *m) * 0.03;
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let mx = self.soma.iter().fold(1e-9, |a: f64, b| a.max(*b));
        for j in (0..FY).rev() {
            let y = j as f64 - FY as f64 / 2.;
            for i in 0..FX {
                let c = j * FX + i;
                if self.l.metal[c] {
                    q.pixel([0.35, 0.36, 0.38]);
                } else if i > 300 {
                    // o ecrã: intensidade média medida naquele ângulo
                    let a = (y.abs() / FR).min(1.).asin().to_degrees();
                    let v = if a < 40. { self.soma[(a / 0.25) as usize] / mx } else { 0. };
                    q.pixel(std::array::from_fn(|k| self.cor[k] * v));
                } else {
                    let e = self.l.ez[c];
                    let v = if e > 0. { e * 1.1 } else { 0. } + if i > FP { self.media[c] * 1.2 } else { 0. };
                    q.pixel(std::array::from_fn(|k| self.cor[k] * v + 0.006));
                }
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let t = (self.lam / self.d).asin().to_degrees();
        let mut r = vec![med("Tempo (células de luz)", self.l.t, "")];
        if self.l.t > 700. && t < 36. {
            let perto = |a: f64, d: f64| (0..161usize).filter(move |&k| (Self::angulo(k) - a).abs() < d);
            // centro do máximo e do mínimo, pesado pela intensidade
            let mx = perto(t, t * 0.35).max_by(|&a, &b| self.soma[a].total_cmp(&self.soma[b])).unwrap();
            let m = (self.lam / self.d / 2.).asin().to_degrees();
            let mn = perto(m, t * 0.35).min_by(|&a, &b| self.soma[a].total_cmp(&self.soma[b])).unwrap();
            r.push(cmp("1.ª risca clara: sen θ = λ/d", Self::angulo(mx), t, 0.09 * t + 0.25, "°"));
            r.push(cmp("1.ª risca escura: sen θ = λ/2d", Self::angulo(mn), m, 0.06 * m + 0.25, "°"));
            r.push(med("Luz na risca escura / no centro", 100. * self.soma[mn] / self.soma[0], "%"));
        }
        r
    }
}

// ---------- 17: dualidade ----------
struct Dualidade {
    o: Onda,
    fase: usize,
    sabe: bool,
    p: f64,
    ecra: Vec<f64>,
    hist: Vec<f64>,
    pontos: Vec<(u16, u16)>,
    s: Sorte,
    ritmo: f64,
    n: f64,
    /// Densidade somada ao longo da passagem: por onde a onda andou.
    caminho: Vec<f64>,
}
const DN: usize = 128;
const DM: usize = 256;
const DE: usize = 72;
impl Dualidade {
    fn onda(abertas: [bool; 2]) -> Onda {
        let mut o = Onda::nova(DN, DM, 0.25, 1., 1.);
        for j in 0..DM {
            let y = o.y(j);
            if !((abertas[0] && (y - 3.).abs() < 0.8) || (abertas[1] && (y + 3.).abs() < 0.8)) {
                (40..44).for_each(|i| o.v[j * DN + i] = 100.);
            }
        }
        o.margens(12, 6.);
        o.pacote(-10., 0., 1.6, 4., 5., 0.);
        o
    }
    fn novo(sabe: bool) -> Self {
        Dualidade {
            o: Self::onda([true, !sabe]), fase: 0, sabe, p: 0., ecra: vec![0.; DM], hist: vec![0.; DM], pontos: vec![], s: Sorte(5), ritmo: 60., n: 0., caminho: vec![0.; DN * DM],
        }
    }
    fn feitas(&self) -> bool { self.fase >= if self.sabe { 2 } else { 1 } }
}
fn contraste(p: &[f64]) -> f64 {
    // riscas a λL/d = 3,8 unidades = 15 células: vê-se uma risca e meia para cada lado
    let c = &p[DM / 2 - 12..DM / 2 + 13];
    let (mx, mn) = (c.iter().cloned().fold(0., f64::max), c.iter().cloned().fold(f64::INFINITY, f64::min));
    (mx - mn) / (mx + mn).max(1e-300)
}
impl Cena for Dualidade {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![interruptor("Descobrir por que fenda passou", self.sabe), comando("Eletrões por segundo", 1., 2000., 1., 60., "")], &format!(",\"campo\":[{},{DM}]", DN + 2 * DE))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 {
            let r = self.ritmo;
            *self = Dualidade::novo(v > 0.);
            self.ritmo = r;
        } else {
            self.ritmo = v;
        }
    }
    fn avancar(&mut self, dt: f64) {
        if !self.feitas() {
            for _ in 0..3 {
                self.o.passo(0.015);
                self.p += 0.015;
                for (e, c) in self.ecra.iter_mut().zip(self.o.corrente(110)) {
                    *e += c * 0.015 * 0.25;
                }
            }
            for (c, s) in self.caminho.iter_mut().enumerate() {
                *s += self.o.densidade(c);
            }
            if self.p > 8.4 {
                self.p = 0.;
                self.fase += 1;
                if !self.feitas() {
                    self.o = Self::onda([false, true]);
                }
            }
            return;
        }
        self.n += self.ritmo * dt;
        while self.n >= 1. {
            self.n -= 1.;
            // a onda dá a probabilidade; o eletrão chega inteiro a um só ponto
            let j = sortear(self.ecra.iter().copied(), &mut self.s);
            self.hist[j] += 1.;
            if self.pontos.len() < 60000 {
                let x = (self.s.u() * (DE - 4) as f64) as u16;
                self.pontos.push((x, j as u16));
            }
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let l = DN + 2 * DE;
        let mx = (0..DN * DM).map(|c| self.o.densidade(c)).fold(1e-4, f64::max);
        let mc = self.caminho.iter().enumerate().filter(|(c, _)| c % DN > 46).fold(1e-12, |a: f64, b| a.max(*b.1));
        let me = self.ecra.iter().fold(1e-12, |a: f64, b| a.max(*b));
        let mh = self.hist.iter().fold(1., |a: f64, b| a.max(*b));
        let mut im = vec![[0.012; 3]; l * DM];
        let larg = |j: usize| (self.ecra[j].max(0.) / me * (DE - 4) as f64) as usize;
        for j in 0..DM {
            for i in 0..DN {
                let c = j * DN + i;
                im[j * l + i] = if self.o.v[c] > 0. { [0.35, 0.36, 0.38] } else {
                    let (d, p) = ((self.o.densidade(c) / mx).sqrt(), self.o.psi[c]);
                    // a cor é a fase da onda
                    let a = atan2(p[1], p[0]);
                    if self.feitas() {
                        let v = (self.caminho[c] / mc).min(1.).sqrt() * 0.4;
                        [0.012 + 0.3 * v, 0.012 + 0.7 * v, 0.012 + v]
                    } else { [d * (0.45 + 0.4 * cos(a)), d * (0.42 + 0.35 * cos(a - 2.1)), d * (0.5 + 0.5 * cos(a - 4.2))] }
                };
            }
            // curva: probabilidade (linha) e contagem (barras)
            let (a, ant, b) = (larg(j), larg(j.saturating_sub(1)), (self.hist[j] / mh * (DE - 4) as f64) as usize);
            for i in 0..DE - 4 {
                if i < b && self.feitas() {
                    im[j * l + DN + DE + i] = [0.5, 0.15, 0.04];
                }
                if i >= a.min(ant) && i <= a.max(ant) {
                    im[j * l + DN + DE + i] = [1., 0.8, 0.35];
                }
            }
        }
        for (x, j) in &self.pontos {
            let c = &mut im[*j as usize * l + DN + 2 + *x as usize];
            *c = c.map(|v| (v + 0.35).min(1.));
        }
        for j in (0..DM).rev() {
            (0..l).for_each(|i| q.pixel(im[j * l + i]));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let tot: f64 = self.hist.iter().sum();
        let mut r = vec![med("Eletrões detetados", tot, "")];
        if self.feitas() {
            let c = contraste(&self.ecra);
            r.push(if self.sabe { cmp("Contraste das riscas (sabendo a fenda)", c, 0., 0.15, "") } else { cmp("Contraste das riscas (sem saber)", c, 1., 0.1, "") });
        }
        if tot > 500. {
            let te: f64 = self.ecra.iter().map(|x| x.max(0.)).sum();
            let meio = |p: &[f64], t: f64| 100. * p[DM / 2 - 4..DM / 2 + 5].iter().sum::<f64>() / t;
            let e = meio(&self.ecra, te);
            r.push(cmp("Eletrões na faixa do centro", meio(&self.hist, tot), e, 400. * (e / 100. * (1. - e / 100.) / tot).sqrt(), "%"));
        }
        r
    }
}

// ---------- 18: túnel ----------
struct Tunel {
    o: Onda,
    v0: f64,
    a: f64,
    t: f64,
}
const TN: usize = 2048;
impl Tunel {
    fn novo(v0: f64, a: f64) -> Self {
        let mut o = Onda::nova(TN, 1, 0.1, 1., 1.);
        for i in 0..TN {
            if o.x(i) >= -0.001 && o.x(i) < a - 0.001 {
                o.v[i] = v0;
            }
        }
        o.pacote(-45., 0., 9., f64::INFINITY, 1., 0.);
        Tunel { o, v0, a, t: 0. }
    }
    fn formula(&self) -> f64 {
        let f = |k: f64| {
            let (e, v0) = (k * k / 2., self.v0);
            let q = 2. * (v0 - e);
            let s = if q > 0. { (q.sqrt() * self.a).sinh().powi(2) } else { -((-q).sqrt() * self.a).sin().powi(2) };
            if (e - v0).abs() < 1e-9 { 1. / (1. + v0 * self.a * self.a / 2.) } else { 1. / (1. + v0 * v0 * s / (4. * e * (v0 - e))) }
        };
        let (mut n, mut s) = (0., 0.);
        for i in -400..=400 {
            let dk = i as f64 / 400. * 6. / 18.;
            let p = (-(dk * 18.).powi(2) / 2.).exp();
            n += p;
            s += p * f(1. + dk);
        }
        s / n
    }
}
const TW: usize = 512;
const TH: usize = 256;
impl Cena for Tunel {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Altura da barreira", 0.1, 1.5, 0.05, self.v0, "(partícula: 0,5)"), comando("Largura da barreira", 0.5, 6., 0.5, self.a, "")], &format!(",\"campo\":[{TW},{TH}]"))
    }
    fn mudar(&mut self, i: usize, v: f64) { *self = if i == 0 { Tunel::novo(v, self.a) } else { Tunel::novo(self.v0, v) }; }
    fn avancar(&mut self, dt: f64) {
        if self.t < 95. {
            for _ in 0..4 {
                self.o.passo(0.05);
                self.t += 0.05;
            }
        } else {
            self.t += dt * 3.;
            if self.t > 110. {
                *self = Tunel::novo(self.v0, self.a);
            }
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let mut im = vec![[0.012; 3]; TW * TH];
        let alto = |v: f64| (30. + v * 120.) as usize;
        for i in 0..TW {
            let c = (0..4).map(|k| i * 4 + k).max_by(|&a, &b| self.o.densidade(a).total_cmp(&self.o.densidade(b))).unwrap();
            let b = (0..4).any(|k| self.o.v[i * 4 + k] > 0.);
            if b {
                (30..alto(self.v0).min(TH)).for_each(|j| im[j * TW + i] = [0.25, 0.27, 0.3]);
            }
            let p = self.o.psi[c];
            let h = (self.o.densidade(c) * 2600.) as usize;
            let a = atan2(p[1], p[0]);
            for j in 30..(30 + h).min(TH) {
                im[j * TW + i] = [0.45 + 0.4 * cos(a), 0.42 + 0.35 * cos(a - 2.1), 0.5 + 0.5 * cos(a - 4.2)];
            }
            if i % 8 < 5 {
                im[alto(0.5) * TW + i] = [1., 0.75, 0.2];
            }
            im[29 * TW + i] = [0.3; 3];
        }
        for j in (0..TH).rev() {
            (0..TW).for_each(|i| q.pixel(im[j * TW + i]));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let t: f64 = (0..TN).filter(|&i| self.o.x(i) > self.a).map(|i| self.o.densidade(i)).sum::<f64>() * self.o.dx;
        let f = self.formula();
        let r = if self.t > 90. { cmp("Atravessou a barreira", t * 100., f * 100., 3., "%") } else { med("Do outro lado da barreira", t * 100., "%") };
        vec![r, med("Previsão da fórmula exata", f * 100., "%"), med("Previsão da física clássica", if self.v0 > 0.5 { 0. } else { 100. }, "%"), cmp("Probabilidade total", self.o.norma(), 1., 1e-9, "")]
    }
}

// ---------- 19: prisma ----------
struct Prisma {
    inc: f64,
    meio: usize,
}
impl Prisma {
    fn n(&self, l: f64) -> f64 {
        match self.meio {
            // vidro flint denso N-SF10 (Schott)
            0 => {
                let q = l * l * 1e-6;
                (1. + 1.62153902 * q / (q - 0.0122241457) + 0.256287842 * q / (q - 0.0595736775) + 1.64447552 * q / (q - 147.468793)).sqrt()
            }
            1 => Meio::Vidro.n(l),
            _ => Meio::Agua.n(l),
        }
    }
    /// Segue um raio pelo triângulo com a lei de Snell na forma vetorial. Devolve os pontos e a direção de saída.
    fn raio(&self, l: f64) -> (Vec<V3>, Option<V3>) {
        let n = self.n(l);
        let v: [V3; 3] = std::array::from_fn(|k| { let a = PI / 2. + 2. * PI * k as f64 / 3.; v3(cos(a), sen(a), 0.) * 0.6 });
        // entra a meio da face esquerda (entre o topo e a esquerda), a `inc` graus da normal
        let m = (v[0] + v[1]) * 0.5 + (v[0] - v[1]) * 0.05;
        let na = m.unit() * 1.;
        let na = { let e = (v[1] - v[0]).unit(); let c = v3(-e[1], e[0], 0.); if c.dot(na) > 0. { c } else { -c } };
        let ang = atan2(na[1], na[0]) + self.inc.to_radians();
        let de = v3(cos(ang), sen(ang), 0.);
        let mut p = vec![m + de * 1.6, m];
        let refrata = |d: V3, n: V3, eta: f64| {
            let c = -d.dot(n);
            let k = 1. - eta * eta * (1. - c * c);
            (k >= 0.).then(|| (d * eta + n * (eta * c - k.sqrt())).unit())
        };
        let mut d = refrata(-de, na, 1. / n).unwrap();
        let mut x = m;
        for _ in 0..4 {
            // próxima face
            let (mut t, mut nf) = (1e9, V3::ZERO);
            for k in 0..3 {
                let (a, b) = (v[k], v[(k + 1) % 3]);
                let e = (b - a).unit();
                let f = v3(e[1], -e[0], 0.);
                let q = d.dot(f);
                if q > 1e-9 {
                    let s = (a - x).dot(f) / q;
                    if s > 1e-6 && s < t {
                        (t, nf) = (s, f);
                    }
                }
            }
            x += d * t;
            p.push(x);
            if let Some(s) = refrata(d, -nf, n) {
                p.push(x + s * 2.4);
                return (p, Some(s));
            }
            d = d - nf * (2. * d.dot(nf)); // reflexão total
        }
        (p, None)
    }
    fn desvio(&self, l: f64) -> Option<f64> {
        let (p, s) = self.raio(l);
        let d = (p[1] - p[0]).unit();
        s.map(|s| libm_acos(d.dot(s)).to_degrees())
    }
}
fn libm_acos(x: f64) -> f64 { atan2((1. - x * x).max(0.).sqrt(), x) }
impl Cena for Prisma {
    fn descricao(&self) -> String {
        let v: Vec<V3> = (0..6).map(|k| { let a = PI / 2. + 2. * PI * (k % 3) as f64 / 3.; v3(0.6 * cos(a), 0.6 * sen(a), if k < 3 { -0.25 } else { 0.25 }) }).collect();
        let c = fisica::colisao3::Convexo::novo(v, vec![vec![2, 1, 0], vec![3, 4, 5], vec![0, 1, 4, 3], vec![1, 2, 5, 4], vec![2, 0, 3, 5]]);
        let o = vec![geo(&Geo3::Convexo(c), "#ffffff", 0.95).replace("\"brilho\"", "\"vidro\":true,\"brilho\"")];
        desc(v3(0.35, 0.3, 3.2), v3(0.2, -0.05, 0.), None, o, vec![comando("Ângulo de entrada", 30., 85., 0.2, self.inc, "°"), comando("Vidro (0 flint, 1 comum, 2 água)", 0., 2., 1., self.meio as f64, "")], ",\"luz\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 { self.inc = v } else { self.meio = v as usize }
    }
    fn avancar(&mut self, _: f64) {}
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(V3::ZERO, Quat::ID, true);
        let n = 48;
        for k in 0..n {
            let l = 400. + 300. * k as f64 / (n - 1) as f64;
            let c = mostravel(xyz_rgb(cie(l)));
            let (p, _) = self.raio(l);
            for i in 0..p.len() - 1 {
                if i == 0 && k > 0 {
                    continue;
                }
                let cor = if i == 0 { v3(1.6, 1.6, 1.6) } else { c * 1.5 };
                q.linha(p[i], p[i + 1], cor);
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        // desvio pela fórmula clássica do prisma de 60°, contra o raio seguido com vetores
        let f = |l: f64| {
            let (n, i, a) = (self.n(l), self.inc.to_radians(), PI / 3.);
            let r2 = a - (i.sin() / n).asin();
            let s = n * r2.sin();
            (s.abs() <= 1.).then(|| (i + s.asin() - a).to_degrees())
        };
        let mut r = vec![];
        for (nome, l) in [("Desvio do vermelho (656 nm)", 656.3), ("Desvio do amarelo (588 nm)", 587.6), ("Desvio do azul (486 nm)", 486.1)] {
            if let (Some(a), Some(b)) = (self.desvio(l), f(l)) {
                r.push(cmp(nome, a, b, 1e-6, "°"));
            }
        }
        if let (Some(a), Some(b)) = (self.desvio(700.), self.desvio(400.)) {
            r.push(med("Abertura do arco-íris", b - a, "°"));
        } else {
            r.push(med("Há reflexão total: parte da luz não sai por aqui", 0., ""));
        }
        r
    }
}

// ---------- 20: metal quente ----------
struct Metal {
    r: Rede,
    t: f64,
    ini: f64,
    vel: f64,
}
const NM: usize = 3;
const RAIOS: [f64; NM] = [0.1, 0.17, 0.26];
impl Metal {
    fn novo(ini: f64) -> Self {
        let mut r = Rede::default();
        let e = r.corpo(0., f64::INFINITY);
        for raio in RAIOS {
            // ferro: ρ = 7870 kg/m³, c = 650 J/(kg·K) a quente, emissividade 0,8
            let b = r.corpo(ini, 7870. * 650. * 4. / 3. * PI * raio.powi(3) / 8.);
            r.trocas.push(Troca::Radiacao { a: b, b: e, ea: 0.8 * 4. * PI * raio * raio / 4. });
        }
        Metal { r, t: 0., ini, vel: 60. }
    }
}
impl Cena for Metal {
    fn descricao(&self) -> String {
        let o = RAIOS.iter().map(|&r| geo(&Geo3::Esfera { c: V3::ZERO, r }, "#4a4644", 0.35).replace("\"brilho\"", "\"brilha\":true,\"brilho\"")).collect();
        desc(v3(0.2, 0.7, 2.1), v3(0., 0.2, 0.), Some(0.), o, vec![comando("Temperatura inicial", 700., 2500., 50., self.ini, "K"), comando("Tempo acelerado", 1., 300., 1., 60., "×")], ",\"luz\":true,\"lampadas\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 {
            let k = self.vel;
            *self = Metal::novo(v);
            self.vel = k;
        } else {
            self.vel = v;
        }
    }
    fn avancar(&mut self, dt: f64) {
        self.r.passo(dt * self.vel);
        self.t += dt * self.vel;
    }
    fn quadro(&self, q: &mut Quadro) {
        for (i, x) in [-0.52, -0.13, 0.42].iter().enumerate() {
            q.corpo(v3(*x, RAIOS[i], 0.), Quat::ID, true);
            // a referência fixa a exposição da «câmara»: 1500 K tem brilho 1
            let c = incandescencia(self.r.t[i + 1].max(300.), 1500.);
            let m = c[0].max(c[1]).max(c[2]);
            q.cor(c * if m > 6. { 6. / m } else { 1. }, 1.);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        // só radiação para o vazio a 0 K: 1/T³ = 1/T₀³ + 3εσA·t/C
        let nomes = ["Esfera de 5 cm de raio", "Esfera de 8,5 cm de raio", "Esfera de 13 cm de raio"];
        let mut r = vec![med("Tempo simulado", self.t / 60., "min")];
        for i in 0..NM {
            let Troca::Radiacao { ea, .. } = self.r.trocas[i] else { continue };
            let e = (self.ini.powi(-3) + 3. * SIGMA * ea * self.t / self.r.c[i + 1]).powf(-1. / 3.);
            r.push(cmp(nomes[i], self.r.t[i + 1], e, 0.01 + 1e-4 * e, "K"));
        }
        r
    }
}

// ---------- 21: bolha ----------
struct Bolha {
    cima: f64,
    baixo: f64,
}
const BN: usize = 64;
impl Cena for Bolha {
    fn descricao(&self) -> String {
        let cm = vec![comando("Espessura em cima", 0., 1000., 10., self.cima, "nm"), comando("Espessura em baixo", 0., 1000., 10., self.baixo, "nm")];
        desc(v3(0., 0.15, 2.4), V3::ZERO, None, vec![], cm, &format!(",\"bolha\":[{BN},{}]", 4 * BN))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 { self.cima = v } else { self.baixo = v }
    }
    fn avancar(&mut self, _: f64) {}
    fn quadro(&self, q: &mut Quadro) {
        // tabela: x = cos do ângulo, y = altura na bolha. O desenho só a consulta.
        for j in 0..4 * BN {
            let d = self.baixo + (self.cima - self.baixo) * j as f64 / (4 * BN - 1) as f64;
            for i in 0..BN {
                let c = cor_pelicula((i as f64 + 0.5) / BN as f64, d, 1., 1.33, 1.);
                q.pixel(c.0);
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let n2 = 1.33f64 * 1.33;
        vec![
            cmp("Reflexo máximo a 550 nm (e = λ/4n)", 100. * pelicula(550., 1., 550. / 4. / 1.33, 1., 1.33, 1.), 100. * ((n2 - 1.) / (n2 + 1.)).powi(2), 1e-9, "%"),
            cmp("Reflexo com espessura quase zero (preto)", 100. * pelicula(550., 1., 0.5, 1., 1.33, 1.), 0., 0.01, "%"),
            med("Espessura a meio", 0.5 * (self.cima + self.baixo), "nm"),
        ]
    }
}

// ---------- 22: imagem do Light Render ----------
struct Render;
impl Cena for Render {
    fn descricao(&self) -> String { desc(V3::ZERO, V3::ZERO, None, vec![], vec![], ",\"imagem\":\"recursos/otica.png\"") }
    fn avancar(&mut self, _: f64) {}
    fn quadro(&self, _: &mut Quadro) {}
    fn medidas(&self) -> Vec<Medida> {
        // as contas que o render usa são as do núcleo; aqui confirmam-se contra valores publicados
        let pico = (600..3000).max_by(|a, b| planck(*a as f64, 1500.).total_cmp(&planck(*b as f64, 1500.))).unwrap() as f64;
        vec![
            cmp("Índice do vidro a 588 nm", Meio::Vidro.n(587.6), 1.5168, 1e-4, ""),
            cmp("Índice da água a 589 nm", Meio::Agua.n(589.3), 1.333, 1e-4, ""),
            cmp("Pico de emissão a 1500 K (lei de Wien)", pico, 2.897771955e6 / 1500., 1.5, "nm"),
        ]
    }
}
