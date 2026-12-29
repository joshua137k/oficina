//! Juntas e atuadores 2D: cada um dá linhas de jacobiano (e o erro de posição, ou a folga).
use crate::colisao2::{dot, sub, P2};
use crate::mat::*;
use crate::{Real, FIXO};

#[derive(Clone, Debug)]
pub enum Junta2 {
    /// Pontos coincidentes (revoluta).
    Pino { a: usize, ra: P2, b: usize, rb: P2 },
    /// O ponto `ra` de A anda sobre uma reta de B que passa em `rb`; `n` é a normal da reta, em B.
    Reta { a: usize, ra: P2, b: usize, rb: P2, n: P2 },
    /// Distância fixa entre dois pontos (barra).
    Barra { a: usize, ra: P2, b: usize, rb: P2, l: Real },
    /// Σ kᵢ·θᵢ = c. Serve para ângulo fixo, engrenagens, diferencial e planetárias.
    Razao { t: [(usize, Real); 3], c: Real },
    /// Roda dentada A de raio `r` que faz andar B ao longo de `e` (no referencial do suporte S).
    Cremalheira { a: usize, b: usize, s: usize, e: P2, r: Real, c: Real },
}

/// Linha limitada: motor, travão, embraiagem ou batente.
#[derive(Clone, Debug)]
pub enum Atuador2 {
    /// Leva ω_a − ω_b até `vel`, com binário até `max`. Com `vel = 0` é travão, embraiagem ou atrito seco.
    Rotacao { a: usize, b: usize, vel: Real, max: Real },
    /// Só empurra no sentido positivo, com binário até `max` (motor de arranque, roda de bicicleta).
    RodaLivre { a: usize, b: usize, vel: Real, max: Real },
    /// Como `Rotacao`, mas ao longo da direção `e` do corpo B.
    Linear { a: usize, b: usize, e: P2, vel: Real, max: Real },
    /// min ≤ θ_a − θ_b ≤ max.
    LimiteRotacao { a: usize, b: usize, min: Real, max: Real },
    /// min ≤ e·(x_a − x_b) ≤ max.
    LimiteLinear { a: usize, b: usize, e: P2, min: Real, max: Real },
    /// Distância máxima entre dois pontos (corda).
    Corda { a: usize, ra: P2, b: usize, rb: P2, max: Real },
}

/// Linha de jacobiano: até 3 corpos.
#[derive(Clone, Copy, Default, Debug)]
pub struct Linha {
    pub k: usize,
    pub b: [usize; 3],
    pub j: [[Real; 3]; 3],
}

impl Linha {
    pub fn mais(&mut self, b: usize, j: [Real; 3]) {
        if b == FIXO {
            return;
        }
        if let Some(i) = self.b[..self.k].iter().position(|&x| x == b) {
            for c in 0..3 {
                self.j[i][c] += j[c];
            }
            return;
        }
        self.b[self.k] = b;
        self.j[self.k] = j;
        self.k += 1;
    }
    pub fn vezes(&self, u: &[Real]) -> Real {
        (0..self.k).map(|i| {
            let (o, j) = (3 * self.b[i], &self.j[i]);
            j[0] * u[o] + j[1] * u[o + 1] + j[2] * u[o + 2]
        }).sum()
    }
    /// u += k · M⁻¹ · Jᵀ
    pub fn aplicar(&self, w: &[Real], k: Real, u: &mut [Real]) {
        for i in 0..self.k {
            for c in 0..3 {
                let o = 3 * self.b[i] + c;
                u[o] += w[o] * self.j[i][c] * k;
            }
        }
    }
    /// J · M⁻¹ · Oᵀ
    pub fn acopla(&self, w: &[Real], o: &Linha) -> Real {
        let mut s = 0.;
        for i in 0..self.k {
            for l in 0..o.k {
                if self.b[i] == o.b[l] {
                    let e = 3 * self.b[i];
                    s += self.j[i][0] * o.j[l][0] * w[e] + self.j[i][1] * o.j[l][1] * w[e + 1] + self.j[i][2] * o.j[l][2] * w[e + 2];
                }
            }
        }
        s
    }
}

fn ponto(q: &[Real], b: usize, r: P2) -> (P2, P2) {
    if b == FIXO {
        return (r, [0., 0.]);
    }
    let d = rodar2(q[3 * b + 2], r);
    ([q[3 * b] + d[0], q[3 * b + 1] + d[1]], d)
}
pub fn ang(q: &[Real], b: usize) -> Real { if b == FIXO { 0. } else { q[3 * b + 2] } }
fn pos(q: &[Real], b: usize) -> P2 { if b == FIXO { [0., 0.] } else { [q[3 * b], q[3 * b + 1]] } }

/// Reta de B com normal `n` (no mundo) e ponto `p` de A com braço `ra`: valor n·(p − x_b) e a sua linha.
fn linha_reta(q: &[Real], a: usize, p: P2, ra: P2, b: usize, n: P2) -> (Real, Linha) {
    let d = sub(p, pos(q, b));
    let mut l = Linha::default();
    l.mais(a, [n[0], n[1], cz(ra, n)]);
    l.mais(b, [-n[0], -n[1], -cz(d, n)]);
    (dot(n, d), l)
}
/// Distância entre dois pontos e a sua linha.
fn linha_dist(q: &[Real], a: usize, ra: P2, b: usize, rb: P2) -> (Real, Linha) {
    let ((pa, da), (pb, db)) = (ponto(q, a, ra), ponto(q, b, rb));
    let d = sub(pb, pa);
    let l = dot(d, d).sqrt();
    let n = if l > 1e-300 { [d[0] / l, d[1] / l] } else { [0., 1.] };
    let mut x = Linha::default();
    x.mais(a, [-n[0], -n[1], -cz(da, n)]);
    x.mais(b, [n[0], n[1], cz(db, n)]);
    (l, x)
}

impl Junta2 {
    pub fn corpos(&self) -> Vec<usize> {
        match self {
            Junta2::Pino { a, b, .. } | Junta2::Reta { a, b, .. } | Junta2::Barra { a, b, .. } => vec![*a, *b],
            Junta2::Razao { t, .. } => t.iter().filter(|x| x.1 != 0.).map(|x| x.0).collect(),
            Junta2::Cremalheira { a, b, s, .. } => vec![*a, *b, *s],
        }
    }
    /// Junta o erro de posição C(q) e as linhas ∂C/∂q.
    pub fn linhas(&self, q: &[Real], c: &mut Vec<Real>, l: &mut Vec<Linha>) {
        match *self {
            Junta2::Pino { a, ra, b, rb } => {
                let ((pa, da), (pb, db)) = (ponto(q, a, ra), ponto(q, b, rb));
                let mut x = Linha::default();
                x.mais(a, [1., 0., -da[1]]);
                x.mais(b, [-1., 0., db[1]]);
                let mut y = Linha::default();
                y.mais(a, [0., 1., da[0]]);
                y.mais(b, [0., -1., -db[0]]);
                c.extend([pa[0] - pb[0], pa[1] - pb[1]]);
                l.extend([x, y]);
            }
            Junta2::Reta { a, ra, b, rb, n } => {
                let (pa, da) = ponto(q, a, ra);
                let (v, x) = linha_reta(q, a, pa, da, b, rodar2(ang(q, b), n));
                c.push(v - dot(n, rb));
                l.push(x);
            }
            Junta2::Barra { a, ra, b, rb, l: comp } => {
                let (d, x) = linha_dist(q, a, ra, b, rb);
                c.push(d - comp);
                l.push(x);
            }
            Junta2::Razao { t, c: c0 } => {
                let mut x = Linha::default();
                let mut v = -c0;
                for (b, k) in t {
                    if k != 0. {
                        v += k * ang(q, b);
                        x.mais(b, [0., 0., k]);
                    }
                }
                c.push(v);
                l.push(x);
            }
            Junta2::Cremalheira { a, b, s, e, r, c: c0 } => {
                let (v, mut x) = linha_reta(q, b, pos(q, b), [0., 0.], s, rodar2(ang(q, s), e));
                x.mais(a, [0., 0., -r]);
                x.mais(s, [0., 0., r]);
                c.push(v - r * (ang(q, a) - ang(q, s)) - c0);
                l.push(x);
            }
        }
    }
}

/// Uma linha de atuador na posição `q`.
pub struct LinhaAtuador {
    pub l: Linha,
    /// Batente: folga (≥ 0 quando livre). Motor: velocidade pedida.
    pub x: Real,
    pub min: Real,
    pub max: Real,
    pub batente: bool,
}
impl Atuador2 {
    pub fn linha(&self, q: &[Real]) -> LinhaAtuador {
        let rot = |a: usize, b: usize, k: Real| {
            let mut l = Linha::default();
            l.mais(a, [0., 0., k]);
            l.mais(b, [0., 0., -k]);
            l
        };
        let motor = |l: Linha, x: Real, max: Real| LinhaAtuador { l, x, min: -max, max, batente: false };
        let batente = |l: Linha, x: Real| LinhaAtuador { l, x, min: 0., max: Real::INFINITY, batente: true };
        match *self {
            Atuador2::Rotacao { a, b, vel, max } => motor(rot(a, b, 1.), vel, max),
            Atuador2::RodaLivre { a, b, vel, max } => LinhaAtuador { min: 0., ..motor(rot(a, b, 1.), vel, max) },
            Atuador2::Linear { a, b, e, vel, max } => {
                motor(linha_reta(q, a, pos(q, a), [0., 0.], b, rodar2(ang(q, b), e)).1, vel, max)
            }
            Atuador2::LimiteRotacao { a, b, min, max } => {
                let d = ang(q, a) - ang(q, b);
                if d - min < max - d { batente(rot(a, b, 1.), d - min) } else { batente(rot(a, b, -1.), max - d) }
            }
            Atuador2::LimiteLinear { a, b, e, min, max } => {
                let e = rodar2(ang(q, b), e);
                let (d, l) = linha_reta(q, a, pos(q, a), [0., 0.], b, e);
                if d - min < max - d {
                    batente(l, d - min)
                } else {
                    batente(linha_reta(q, a, pos(q, a), [0., 0.], b, [-e[0], -e[1]]).1, max - d)
                }
            }
            Atuador2::Corda { a, ra, b, rb, max } => {
                let (d, mut l) = linha_dist(q, a, ra, b, rb);
                for j in &mut l.j {
                    *j = j.map(|x| -x);
                }
                batente(l, max - d)
            }
        }
    }
}
