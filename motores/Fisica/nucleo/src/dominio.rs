//! Contrato entre o mundo mecânico e os outros ramos da física (campos, gás, pneus...).
//! O mesmo domínio serve em 2D e em 3D: vê os corpos por `Vista` e soma forças em `Forcas`.
use crate::mat::*;
use crate::Real;
use std::any::Any;

/// Fotografia dos corpos num instante. Em 2D o plano é z = 0 e a rotação é em z.
pub struct Vista<'a> {
    pub dim: usize,
    pub q: &'a [Real],
    /// Velocidades no referencial do mundo: 2D `[vx, vy, ω]`, 3D `[v, ω]`.
    pub u: &'a [Real],
    /// Massa de cada corpo; infinita se for fixo.
    pub massa: &'a [Real],
    pub t: Real,
}
impl Vista<'_> {
    pub fn n(&self) -> usize { self.massa.len() }
    pub fn pos(&self, i: usize) -> V3 {
        if self.dim == 2 { v3(self.q[3 * i], self.q[3 * i + 1], 0.) } else { V3::de(&self.q[7 * i..]) }
    }
    pub fn vel(&self, i: usize) -> V3 {
        if self.dim == 2 { v3(self.u[3 * i], self.u[3 * i + 1], 0.) } else { V3::de(&self.u[6 * i..]) }
    }
    pub fn omega(&self, i: usize) -> V3 {
        if self.dim == 2 { v3(0., 0., self.u[3 * i + 2]) } else { V3::de(&self.u[6 * i + 3..]) }
    }
    /// Vetor do corpo para o mundo. `FIXO` é o próprio mundo.
    pub fn rodar(&self, i: usize, r: V3) -> V3 {
        if i == crate::FIXO {
            r
        } else if self.dim == 2 {
            let a = rodar2(self.q[3 * i + 2], [r[0], r[1]]);
            v3(a[0], a[1], r[2])
        } else {
            Quat::de(&self.q[7 * i + 3..]).mat().v(r)
        }
    }
    /// Ponto do corpo no mundo: (posição, velocidade, braço).
    pub fn ponto(&self, i: usize, r: V3) -> (V3, V3, V3) {
        if i == crate::FIXO {
            return (r, V3::ZERO, V3::ZERO);
        }
        let b = self.rodar(i, r);
        (self.pos(i) + b, self.vel(i) + self.omega(i).cruz(b), b)
    }
}

pub struct Forcas<'a> {
    pub dim: usize,
    pub f: &'a mut [Real],
}
impl Forcas<'_> {
    /// Força `f` aplicada à distância `braco` do centro de massa.
    pub fn em(&mut self, i: usize, f: V3, braco: V3) {
        if i == crate::FIXO {
            return;
        }
        let t = braco.cruz(f);
        if self.dim == 2 {
            self.f[3 * i] += f[0];
            self.f[3 * i + 1] += f[1];
            self.f[3 * i + 2] += t[2];
        } else {
            for k in 0..3 {
                self.f[6 * i + k] += f[k];
                self.f[6 * i + 3 + k] += t[k];
            }
        }
    }
    pub fn centro(&mut self, i: usize, f: V3) { self.em(i, f, V3::ZERO) }
    pub fn binario(&mut self, i: usize, t: V3) {
        if i == crate::FIXO {
            return;
        }
        if self.dim == 2 {
            self.f[3 * i + 2] += t[2];
        } else {
            for k in 0..3 {
                self.f[6 * i + 3 + k] += t[k];
            }
        }
    }
}

pub trait Dominio: Any {
    fn forcas(&self, v: &Vista, f: &mut Forcas);
    /// Energia potencial, se as forças vierem de uma. `None`: o trabalho conta como externo.
    fn potencial(&self, _v: &Vista) -> Option<Real> { None }
    fn depende_da_velocidade(&self) -> bool { false }
    /// Avança o estado próprio do domínio. Corre UMA vez por passo, com a posição nova já fechada.
    fn avancar(&mut self, _antes: &Vista, _depois: &Vista, _h: Real) {}
    fn passo_maximo(&self, _v: &Vista) -> Real { Real::INFINITY }
    fn gravar(&self) -> Vec<Real> { Vec::new() }
    fn repor(&mut self, _b: &[Real]) {}
    fn any(&mut self) -> &mut dyn Any;
    fn any_ref(&self) -> &dyn Any;
}
#[macro_export]
macro_rules! como_any {
    () => {
        fn any(&mut self) -> &mut dyn std::any::Any { self }
        fn any_ref(&self) -> &dyn std::any::Any { self }
    };
}

/// Balanço de energia desde o início (ou desde a última chamada a `zerar_contas`).
#[derive(Clone, Copy, Debug, Default)]
pub struct Contas {
    pub cinetica: Real,
    pub potencial: Real,
    /// Trabalho dos domínios não conservativos e dos motores.
    pub externo: Real,
    /// Trabalho dos contactos (negativo: atrito e choques).
    pub contacto: Real,
    /// Energia que apareceu ou desapareceu só por erro numérico.
    pub residuo: Real,
}
