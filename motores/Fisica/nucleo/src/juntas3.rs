//! Juntas e atuadores 3D. As linhas usam a velocidade linear no mundo e a angular no referencial do corpo.
use crate::mat::*;
use crate::{Real, FIXO};

/// Posição e rotação de todos os corpos.
#[derive(Clone, Debug, Default)]
pub struct Poses {
    pub x: Vec<V3>,
    pub r: Vec<M3>,
}
impl Poses {
    pub fn de(q: &[Real]) -> Poses {
        Poses { x: q.chunks_exact(7).map(V3::de).collect(), r: q.chunks_exact(7).map(|c| Quat::de(&c[3..]).mat()).collect() }
    }
    pub fn pos(&self, b: usize) -> V3 { if b == FIXO { V3::ZERO } else { self.x[b] } }
    pub fn rot(&self, b: usize, v: V3) -> V3 { if b == FIXO { v } else { self.r[b].v(v) } }
    pub fn inv(&self, b: usize, v: V3) -> V3 { if b == FIXO { v } else { self.r[b].tv(v) } }
    pub fn ponto(&self, b: usize, r: V3) -> V3 { self.pos(b) + self.rot(b, r) }
    pub fn local(&self, b: usize, p: V3) -> V3 { self.inv(b, p - self.pos(b)) }
}

#[derive(Clone, Copy, Debug)]
pub struct Linha3 {
    pub k: usize,
    pub b: [usize; 4],
    /// (linear no mundo, angular no corpo)
    pub j: [(V3, V3); 4],
}
impl Default for Linha3 {
    fn default() -> Self { Linha3 { k: 0, b: [0; 4], j: [(V3::ZERO, V3::ZERO); 4] } }
}
impl Linha3 {
    pub fn mais(&mut self, b: usize, l: V3, a: V3) {
        if b == FIXO {
            return;
        }
        if let Some(i) = self.b[..self.k].iter().position(|&x| x == b) {
            self.j[i].0 += l;
            self.j[i].1 += a;
            return;
        }
        self.b[self.k] = b;
        self.j[self.k] = (l, a);
        self.k += 1;
    }
    /// J·u, com u = (v, ω no corpo) por corpo.
    pub fn vezes(&self, u: &[(V3, V3)]) -> Real {
        (0..self.k).map(|i| { let (v, w) = u[self.b[i]]; self.j[i].0.dot(v) + self.j[i].1.dot(w) }).sum()
    }
}

/// Eixo de rotação entre dois corpos, com o ângulo medido e contado em voltas.
#[derive(Clone, Copy, Debug)]
pub struct Eixo {
    pub a: usize,
    pub s: usize,
    /// Direção do eixo no referencial do suporte.
    pub e: V3,
    /// Referências perpendiculares ao eixo, em A e no suporte.
    pub ua: V3,
    pub us: V3,
}
impl Eixo {
    pub fn novo(p: &Poses, a: usize, s: usize, e: V3) -> Eixo {
        let u = e.perp();
        Eixo { a, s, e: p.inv(s, e.unit()), ua: p.inv(a, u), us: p.inv(s, u) }
    }
    /// Ângulo mais próximo de `perto` (para acumular voltas).
    pub fn angulo(&self, p: &Poses, perto: Real) -> Real {
        let w = p.inv(self.s, p.rot(self.a, self.ua));
        let t = atan2(self.us.cruz(w).dot(self.e), self.us.dot(w));
        t + ((perto - t) / (2. * PI)).round() * 2. * PI
    }
    pub fn linha(&self, p: &Poses, k: Real, l: &mut Linha3) {
        let e = p.rot(self.s, self.e);
        l.mais(self.a, V3::ZERO, p.inv(self.a, e) * k);
        l.mais(self.s, V3::ZERO, self.e * -k);
    }
}

/// A medida de uma junta: ângulo à volta de um eixo, ou distância ao longo dele (`e` e `rb` em B).
#[derive(Clone, Copy, Debug)]
pub enum Coord3 {
    Roda(Eixo),
    Desliza { a: usize, ra: V3, b: usize, rb: V3, e: V3 },
}
impl Coord3 {
    /// Desliza a partir da posição atual: agora vale zero.
    pub fn desliza(p: &Poses, a: usize, b: usize, ponto: V3, e: V3) -> Coord3 {
        Coord3::Desliza { a, ra: p.local(a, ponto), b, rb: p.local(b, ponto), e: p.inv(b, e.unit()) }
    }
    pub fn corpos(&self) -> [usize; 2] {
        match self {
            Coord3::Roda(e) => [e.a, e.s],
            Coord3::Desliza { a, b, .. } => [*a, *b],
        }
    }
    /// Devolve o valor e soma `k` × a sua derivada à linha.
    pub fn linha(&self, p: &Poses, ang: &mut Real, k: Real, l: &mut Linha3) -> Real {
        match *self {
            Coord3::Roda(e) => {
                *ang = e.angulo(p, *ang);
                e.linha(p, k, l);
                *ang
            }
            Coord3::Desliza { a, ra, b, rb, e } => {
                let (d, w) = (p.local(b, p.ponto(a, ra)), p.rot(b, e));
                l.mais(a, w * k, ra.cruz(p.inv(a, w)) * k);
                l.mais(b, w * -k, d.cruz(e) * -k);
                e.dot(d - rb)
            }
        }
    }
}

#[derive(Clone, Debug)]
pub enum Junta3 {
    /// Pontos coincidentes (rótula): 3 linhas.
    Rotula { a: usize, ra: V3, b: usize, rb: V3 },
    /// O ponto `ra` de A fica no plano de B que passa em `rb` com normal `n` (em B).
    Plano { a: usize, ra: V3, b: usize, rb: V3, n: V3 },
    /// Direções perpendiculares: (Rₐ·ua)·(R_b·ub) = 0.
    Perp { a: usize, ua: V3, b: usize, ub: V3 },
    Barra { a: usize, ra: V3, b: usize, rb: V3, l: Real },
    /// r₁·ângulo₁ + r₂·ângulo₂ = c. Os eixos podem não ser paralelos (engrenagens cónicas).
    Engrenagem { e1: Eixo, r1: Real, e2: Eixo, r2: Real, c: Real },
    /// c1 = razao · c2 + desvio, com a força a passar nos dois sentidos. Serve para rodas, calhas e misturas (cremalheira).
    Mimica { c1: Coord3, c2: Coord3, razao: Real, desvio: Real },
}
impl Junta3 {
    pub fn corpos(&self) -> Vec<usize> {
        match self {
            Junta3::Rotula { a, b, .. } | Junta3::Plano { a, b, .. } | Junta3::Perp { a, b, .. } | Junta3::Barra { a, b, .. } => vec![*a, *b],
            Junta3::Engrenagem { e1, e2, .. } => vec![e1.a, e2.a, e1.s, e2.s],
            Junta3::Mimica { c1, c2, .. } => [c1.corpos(), c2.corpos()].concat(),
        }
    }
    pub fn n_linhas(&self) -> usize { if let Junta3::Rotula { .. } = self { 3 } else { 1 } }
    /// `ang`: ângulos acumulados da engrenagem (ficam atualizados).
    pub fn linhas(&self, p: &Poses, ang: &mut [Real; 2], c: &mut Vec<Real>, l: &mut Vec<Linha3>) {
        match *self {
            Junta3::Rotula { a, ra, b, rb } => {
                let d = p.ponto(a, ra) - p.ponto(b, rb);
                for (k, e) in [V3::X, V3::Y, V3::Z].into_iter().enumerate() {
                    let mut x = Linha3::default();
                    x.mais(a, e, ra.cruz(p.inv(a, e)));
                    x.mais(b, -e, -rb.cruz(p.inv(b, e)));
                    c.push(d[k]);
                    l.push(x);
                }
            }
            Junta3::Plano { a, ra, b, rb, n } => {
                let d = p.local(b, p.ponto(a, ra));
                let nw = p.rot(b, n);
                let mut x = Linha3::default();
                x.mais(a, nw, ra.cruz(p.inv(a, nw)));
                x.mais(b, -nw, -d.cruz(n));
                c.push(n.dot(d - rb));
                l.push(x);
            }
            Junta3::Perp { a, ua, b, ub } => {
                let (wa, wb) = (p.rot(a, ua), p.rot(b, ub));
                let mut x = Linha3::default();
                x.mais(a, V3::ZERO, ua.cruz(p.inv(a, wb)));
                x.mais(b, V3::ZERO, ub.cruz(p.inv(b, wa)));
                c.push(wa.dot(wb));
                l.push(x);
            }
            Junta3::Barra { a, ra, b, rb, l: comp } => {
                let (d, x) = linha_dist3(p, a, ra, b, rb);
                c.push(d - comp);
                l.push(x);
            }
            Junta3::Engrenagem { e1, r1, e2, r2, c: c0 } => {
                ang[0] = e1.angulo(p, ang[0]);
                ang[1] = e2.angulo(p, ang[1]);
                let mut x = Linha3::default();
                e1.linha(p, r1, &mut x);
                e2.linha(p, r2, &mut x);
                c.push(r1 * ang[0] + r2 * ang[1] - c0);
                l.push(x);
            }
            Junta3::Mimica { c1, c2, razao, desvio } => {
                let mut x = Linha3::default();
                let v1 = c1.linha(p, &mut ang[0], 1., &mut x);
                let v2 = c2.linha(p, &mut ang[1], -razao, &mut x);
                c.push(v1 - razao * v2 - desvio);
                l.push(x);
            }
        }
    }
}
fn linha_dist3(p: &Poses, a: usize, ra: V3, b: usize, rb: V3) -> (Real, Linha3) {
    let d = p.ponto(b, rb) - p.ponto(a, ra);
    let n = d.unit();
    let mut x = Linha3::default();
    x.mais(a, -n, -ra.cruz(p.inv(a, n)));
    x.mais(b, n, rb.cruz(p.inv(b, n)));
    (d.norma(), x)
}

#[derive(Clone, Debug)]
pub enum Atuador3 {
    /// Leva a velocidade em torno do eixo até `vel` com binário entre `min` e `max`.
    Rotacao { e: Eixo, vel: Real, min: Real, max: Real },
    LimiteRotacao { e: Eixo, min: Real, max: Real },
    /// Motor linear de A em relação a B, na direção `e` de B.
    Linear { a: usize, b: usize, e: V3, vel: Real, max: Real },
    LimiteLinear { a: usize, b: usize, e: V3, min: Real, max: Real },
    Corda { a: usize, ra: V3, b: usize, rb: V3, max: Real },
    /// Leva a junta à velocidade `vel` com força (ou binário) até `max`. Com vel = 0 é um travão.
    Motor { c: Coord3, vel: Real, max: Real },
    /// Mola com amortecedor e força máxima: puxa a junta para `alvo`.
    Mola { c: Coord3, alvo: Real, k: Real, am: Real, max: Real },
    Limite { c: Coord3, min: Real, max: Real },
    /// Puxa o ponto `ra` de A para `alvo` (no mundo), só na direção do eixo `n` (0, 1 ou 2). Para agarrar com o rato.
    MolaPonto { a: usize, ra: V3, alvo: V3, n: usize, k: Real, am: Real, max: Real },
}
pub struct LinhaAtuador3 {
    pub l: Linha3,
    pub x: Real,
    pub min: Real,
    pub max: Real,
    pub batente: bool,
    /// (rigidez, amortecimento): `x` é o desvio, e não uma velocidade.
    pub mola: Option<(Real, Real)>,
}
impl Atuador3 {
    pub fn corpos(&self) -> [usize; 2] {
        match self {
            Atuador3::Rotacao { e, .. } | Atuador3::LimiteRotacao { e, .. } => [e.a, e.s],
            Atuador3::Linear { a, b, .. } | Atuador3::LimiteLinear { a, b, .. } | Atuador3::Corda { a, b, .. } => [*a, *b],
            Atuador3::Motor { c, .. } | Atuador3::Mola { c, .. } | Atuador3::Limite { c, .. } => c.corpos(),
            Atuador3::MolaPonto { a, .. } => [*a, FIXO],
        }
    }
    pub fn linha(&self, p: &Poses, ang: &mut Real) -> LinhaAtuador3 {
        let batente = |l, x| LinhaAtuador3 { l, x, min: 0., max: Real::INFINITY, batente: true, mola: None };
        // distância de x_a ao centro de B ao longo de `e` (em B)
        let reta = |a: usize, b: usize, e: V3| {
            let d = p.local(b, p.pos(a));
            let mut l = Linha3::default();
            l.mais(a, p.rot(b, e), V3::ZERO);
            l.mais(b, -p.rot(b, e), -d.cruz(e));
            (e.dot(d), l)
        };
        match *self {
            Atuador3::Rotacao { e, vel, min, max } => {
                *ang = e.angulo(p, *ang);
                let mut l = Linha3::default();
                e.linha(p, 1., &mut l);
                LinhaAtuador3 { l, x: vel, min, max, batente: false, mola: None }
            }
            Atuador3::LimiteRotacao { e, min, max } => {
                *ang = e.angulo(p, *ang);
                let baixo = *ang - min < max - *ang;
                let mut l = Linha3::default();
                e.linha(p, if baixo { 1. } else { -1. }, &mut l);
                batente(l, if baixo { *ang - min } else { max - *ang })
            }
            Atuador3::Linear { a, b, e, vel, max } => LinhaAtuador3 { l: reta(a, b, e).1, x: vel, min: -max, max, batente: false, mola: None },
            Atuador3::LimiteLinear { a, b, e, min, max } => {
                let (d, l) = reta(a, b, e);
                if d - min < max - d { batente(l, d - min) } else { batente(reta(a, b, -e).1, max - d) }
            }
            Atuador3::Corda { a, ra, b, rb, max } => {
                let (d, mut l) = linha_dist3(p, a, ra, b, rb);
                for j in &mut l.j {
                    *j = (-j.0, -j.1);
                }
                batente(l, max - d)
            }
            Atuador3::Motor { c, vel, max } => {
                let mut l = Linha3::default();
                c.linha(p, ang, 1., &mut l);
                LinhaAtuador3 { l, x: vel, min: -max, max, batente: false, mola: None }
            }
            Atuador3::Mola { c, alvo, k, am, max } => {
                let mut l = Linha3::default();
                let x = c.linha(p, ang, 1., &mut l) - alvo;
                LinhaAtuador3 { l, x, min: -max, max, batente: false, mola: Some((k, am)) }
            }
            Atuador3::Limite { c, min, max } => {
                let (mut l, mut m) = (Linha3::default(), Linha3::default());
                let x = c.linha(p, ang, 1., &mut l);
                c.linha(p, ang, -1., &mut m);
                if x - min < max - x { batente(l, x - min) } else { batente(m, max - x) }
            }
            Atuador3::MolaPonto { a, ra, alvo, n, k, am, max } => {
                let e = [V3::X, V3::Y, V3::Z][n];
                let mut l = Linha3::default();
                l.mais(a, e, ra.cruz(p.inv(a, e)));
                LinhaAtuador3 { l, x: (p.ponto(a, ra) - alvo)[n], min: -max, max, batente: false, mola: Some((k, am)) }
            }
        }
    }
}
