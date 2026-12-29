//! Forças entre corpos e do meio: gravitação, eletromagnetismo, molas, arrasto e impulsão.
use crate::dominio::*;
use crate::mat::*;
use crate::{como_any, Real};

/// Constante de gravitação (CODATA 2018), m³/(kg·s²).
pub const G: Real = 6.6743e-11;
/// Constante de Coulomb, N·m²/C².
pub const K_E: Real = 8.9875517923e9;

/// Atração entre todos os pares de corpos (lei de Newton, soma direta).
pub struct Gravitacao {
    pub g: Real,
    /// Suavização para encontros muito próximos. Zero = lei exata.
    pub epsilon: Real,
}
impl Dominio for Gravitacao {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        for i in 0..v.n() {
            for j in i + 1..v.n() {
                if v.massa[i].is_infinite() || v.massa[j].is_infinite() {
                    continue;
                }
                let d = v.pos(j) - v.pos(i);
                let r2 = d.n2() + self.epsilon * self.epsilon;
                let a = d * (self.g * v.massa[i] * v.massa[j] / (r2 * r2.sqrt()));
                f.centro(i, a);
                f.centro(j, -a);
            }
        }
    }
    fn potencial(&self, v: &Vista) -> Option<Real> {
        let mut e = 0.;
        for i in 0..v.n() {
            for j in i + 1..v.n() {
                if v.massa[i].is_finite() && v.massa[j].is_finite() {
                    let r2 = (v.pos(j) - v.pos(i)).n2() + self.epsilon * self.epsilon;
                    e -= self.g * v.massa[i] * v.massa[j] / r2.sqrt();
                }
            }
        }
        Some(e)
    }
    como_any!();
}

/// Cargas elétricas: lei de Coulomb entre corpos e força de Lorentz num campo uniforme.
pub struct Eletromagnetismo {
    /// Carga de cada corpo, em coulomb.
    pub carga: Vec<Real>,
    pub k: Real,
    pub campo_e: V3,
    pub campo_b: V3,
}
impl Eletromagnetismo {
    fn q(&self, i: usize) -> Real { self.carga.get(i).copied().unwrap_or(0.) }
}
impl Dominio for Eletromagnetismo {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        for i in 0..v.n() {
            let qi = self.q(i);
            if qi == 0. {
                continue;
            }
            f.centro(i, (self.campo_e + v.vel(i).cruz(self.campo_b)) * qi);
            for j in i + 1..v.n() {
                let d = v.pos(j) - v.pos(i);
                let r2 = d.n2();
                let a = d * (self.k * qi * self.q(j) / (r2 * r2.sqrt()));
                f.centro(i, -a);
                f.centro(j, a);
            }
        }
    }
    // A força magnética é perpendicular à velocidade: não faz trabalho.
    fn potencial(&self, v: &Vista) -> Option<Real> {
        let mut e = 0.;
        for i in 0..v.n() {
            e -= self.q(i) * self.campo_e.dot(v.pos(i));
            for j in i + 1..v.n() {
                e += self.k * self.q(i) * self.q(j) / (v.pos(j) - v.pos(i)).norma();
            }
        }
        Some(e)
    }
    fn depende_da_velocidade(&self) -> bool { self.campo_b != V3::ZERO }
    como_any!();
}

/// Mola com amortecedor entre dois pontos (`FIXO` prende ao mundo).
#[derive(Clone, Copy, Debug)]
pub struct Mola {
    pub a: usize,
    pub ra: V3,
    pub b: usize,
    pub rb: V3,
    pub repouso: Real,
    pub k: Real,
    pub c: Real,
}
#[derive(Default)]
pub struct Molas(pub Vec<Mola>);
impl Dominio for Molas {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        for m in &self.0 {
            let ((pa, va, ba), (pb, vb, bb)) = (v.ponto(m.a, m.ra), v.ponto(m.b, m.rb));
            let d = pb - pa;
            let l = d.norma();
            if l == 0. {
                // comprimento nulo: só o amortecedor atua, em todas as direções
                let a = (vb - va) * m.c;
                f.em(m.a, a, ba);
                f.em(m.b, -a, bb);
                continue;
            }
            let n = d * (1. / l);
            let forca = if m.repouso == 0. {
                d * m.k + (vb - va) * m.c
            } else {
                n * (m.k * (l - m.repouso) + m.c * (vb - va).dot(n))
            };
            f.em(m.a, forca, ba);
            f.em(m.b, -forca, bb);
        }
    }
    fn potencial(&self, v: &Vista) -> Option<Real> {
        if self.depende_da_velocidade() {
            return None;
        }
        Some(self.0.iter().map(|m| {
            let x = (v.ponto(m.b, m.rb).0 - v.ponto(m.a, m.ra).0).norma() - m.repouso;
            0.5 * m.k * x * x
        }).sum())
    }
    fn depende_da_velocidade(&self) -> bool { self.0.iter().any(|m| m.c != 0.) }
    como_any!();
}

/// Corpo mergulhado num fluido: arrasto quadrático, impulsão e efeito Magnus.
#[derive(Clone, Copy, Debug, Default)]
pub struct Exposicao {
    pub corpo: usize,
    pub area: Real,
    pub cd: Real,
    pub volume: Real,
    /// Sustentação de rotação: F = magnus · ρ · volume · ω × v.
    pub magnus: Real,
}
/// Ar, água, ou outro meio uniforme, com vento e superfície livre opcional (altura y).
pub struct Meio {
    pub densidade: Real,
    pub vento: V3,
    pub gravidade: V3,
    pub superficie: Option<Real>,
    pub corpos: Vec<Exposicao>,
}
impl Dominio for Meio {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        for e in &self.corpos {
            // fração submersa de uma esfera com o mesmo volume
            let s = self.superficie.map_or(1., |y| {
                let r = libm::cbrt(3. * e.volume / (4. * PI));
                if r == 0. { return if v.pos(e.corpo)[1] < y { 1. } else { 0. }; }
                let a = ((y - v.pos(e.corpo)[1] + r) / (2. * r)).clamp(0., 1.);
                a * a * (3. - 2. * a)
            });
            let rho = self.densidade * s;
            let vr = v.vel(e.corpo) - self.vento;
            f.centro(e.corpo, vr * (-0.5 * rho * e.cd * e.area * vr.norma()));
            f.centro(e.corpo, self.gravidade * (-rho * e.volume));
            f.centro(e.corpo, v.omega(e.corpo).cruz(vr) * (e.magnus * rho * e.volume));
        }
    }
    fn depende_da_velocidade(&self) -> bool { true }
    como_any!();
}
