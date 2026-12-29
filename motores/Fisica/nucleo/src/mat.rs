//! Vetores, matrizes 3x3 e quaterniões. A trigonometria vem toda da `libm` em Rust puro.
use crate::Real;
use std::ops::{Add, AddAssign, Index, IndexMut, Mul, Neg, Sub, SubAssign};

pub const PI: Real = std::f64::consts::PI;
pub fn sen(x: Real) -> Real { libm::sin(x) }
pub fn cos(x: Real) -> Real { libm::cos(x) }
pub fn exp(x: Real) -> Real { libm::exp(x) }
pub fn ln(x: Real) -> Real { libm::log(x) }
pub fn pot(x: Real, y: Real) -> Real { libm::pow(x, y) }
pub fn atan(x: Real) -> Real { libm::atan(x) }
pub fn atan2(y: Real, x: Real) -> Real { libm::atan2(y, x) }
pub fn asen(x: Real) -> Real { libm::asin(x) }

/// Produto externo em 2D (componente z).
pub fn cz(a: [Real; 2], b: [Real; 2]) -> Real { a[0] * b[1] - a[1] * b[0] }
/// Roda um vetor 2D.
pub fn rodar2(t: Real, v: [Real; 2]) -> [Real; 2] {
    let (s, c) = (sen(t), cos(t));
    [c * v[0] - s * v[1], s * v[0] + c * v[1]]
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct V3(pub [Real; 3]);
pub const fn v3(x: Real, y: Real, z: Real) -> V3 { V3([x, y, z]) }
impl V3 {
    pub const ZERO: V3 = v3(0., 0., 0.);
    pub const X: V3 = v3(1., 0., 0.);
    pub const Y: V3 = v3(0., 1., 0.);
    pub const Z: V3 = v3(0., 0., 1.);
    pub fn de(s: &[Real]) -> V3 { v3(s[0], s[1], s[2]) }
    pub fn dot(self, o: V3) -> Real { self[0] * o[0] + self[1] * o[1] + self[2] * o[2] }
    pub fn cruz(self, o: V3) -> V3 {
        v3(self[1] * o[2] - self[2] * o[1], self[2] * o[0] - self[0] * o[2], self[0] * o[1] - self[1] * o[0])
    }
    pub fn n2(self) -> Real { self.dot(self) }
    pub fn norma(self) -> Real { self.n2().sqrt() }
    pub fn unit(self) -> V3 {
        let n = self.norma();
        if n > 0. { self * (1. / n) } else { V3::X }
    }
    /// Um vetor unitário perpendicular a este.
    pub fn perp(self) -> V3 {
        let e = if self[0].abs() < 0.6 * self.norma() { V3::X } else { V3::Y };
        self.cruz(e).unit()
    }
}
impl Index<usize> for V3 { type Output = Real; fn index(&self, i: usize) -> &Real { &self.0[i] } }
impl IndexMut<usize> for V3 { fn index_mut(&mut self, i: usize) -> &mut Real { &mut self.0[i] } }
impl Add for V3 { type Output = V3; fn add(self, o: V3) -> V3 { v3(self[0] + o[0], self[1] + o[1], self[2] + o[2]) } }
impl Sub for V3 { type Output = V3; fn sub(self, o: V3) -> V3 { v3(self[0] - o[0], self[1] - o[1], self[2] - o[2]) } }
impl Neg for V3 { type Output = V3; fn neg(self) -> V3 { v3(-self[0], -self[1], -self[2]) } }
impl Mul<Real> for V3 { type Output = V3; fn mul(self, k: Real) -> V3 { v3(self[0] * k, self[1] * k, self[2] * k) } }
impl AddAssign for V3 { fn add_assign(&mut self, o: V3) { *self = *self + o } }
impl SubAssign for V3 { fn sub_assign(&mut self, o: V3) { *self = *self - o } }

/// Matriz 3x3 por linhas.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct M3(pub [V3; 3]);
impl M3 {
    pub const ZERO: M3 = M3([V3::ZERO; 3]);
    pub const ID: M3 = M3([V3::X, V3::Y, V3::Z]);
    pub fn diag(a: Real, b: Real, c: Real) -> M3 { M3([v3(a, 0., 0.), v3(0., b, 0.), v3(0., 0., c)]) }
    pub fn colunas(a: V3, b: V3, c: V3) -> M3 { M3([a, b, c]).t() }
    pub fn externo(a: V3, b: V3) -> M3 { M3([b * a[0], b * a[1], b * a[2]]) }
    /// Matriz antissimétrica: `anti(a)·b = a × b`.
    pub fn anti(a: V3) -> M3 { M3([v3(0., -a[2], a[1]), v3(a[2], 0., -a[0]), v3(-a[1], a[0], 0.)]) }
    pub fn col(&self, j: usize) -> V3 { v3(self.0[0][j], self.0[1][j], self.0[2][j]) }
    pub fn t(&self) -> M3 { M3([self.col(0), self.col(1), self.col(2)]) }
    pub fn v(&self, x: V3) -> V3 { v3(self.0[0].dot(x), self.0[1].dot(x), self.0[2].dot(x)) }
    /// `selfᵀ·x`
    pub fn tv(&self, x: V3) -> V3 { self.0[0] * x[0] + self.0[1] * x[1] + self.0[2] * x[2] }
    pub fn det(&self) -> Real { self.0[0].dot(self.0[1].cruz(self.0[2])) }
    pub fn inv(&self) -> M3 {
        let [a, b, c] = self.0;
        let k = 1. / self.det();
        M3::colunas(b.cruz(c) * k, c.cruz(a) * k, a.cruz(b) * k)
    }
    pub fn traco(&self) -> Real { self.0[0][0] + self.0[1][1] + self.0[2][2] }
}
impl Add for M3 { type Output = M3; fn add(self, o: M3) -> M3 { M3([self.0[0] + o.0[0], self.0[1] + o.0[1], self.0[2] + o.0[2]]) } }
impl Sub for M3 { type Output = M3; fn sub(self, o: M3) -> M3 { M3([self.0[0] - o.0[0], self.0[1] - o.0[1], self.0[2] - o.0[2]]) } }
impl Mul<Real> for M3 { type Output = M3; fn mul(self, k: Real) -> M3 { M3([self.0[0] * k, self.0[1] * k, self.0[2] * k]) } }
impl Mul for M3 { type Output = M3; fn mul(self, o: M3) -> M3 { M3([o.tv(self.0[0]), o.tv(self.0[1]), o.tv(self.0[2])]) } }

/// Quaternião (w, x, y, z), do referencial do corpo para o do mundo.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Quat(pub [Real; 4]);
impl Quat {
    pub const ID: Quat = Quat([1., 0., 0., 0.]);
    pub fn de(s: &[Real]) -> Quat { Quat([s[0], s[1], s[2], s[3]]) }
    pub fn eixo(e: V3, ang: Real) -> Quat { let v = e.unit() * sen(ang / 2.); Quat([cos(ang / 2.), v[0], v[1], v[2]]) }
    pub fn vet(self) -> V3 { v3(self.0[1], self.0[2], self.0[3]) }
    pub fn conj(self) -> Quat { let q = self.0; Quat([q[0], -q[1], -q[2], -q[3]]) }
    pub fn vezes(self, o: Quat) -> Quat {
        let (a, b, u, v) = (self.0[0], o.0[0], self.vet(), o.vet());
        let r = v * a + u * b + u.cruz(v);
        Quat([a * b - u.dot(v), r[0], r[1], r[2]])
    }
    pub fn unit(self) -> Quat {
        let q = self.0;
        let k = 1. / (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
        Quat([q[0] * k, q[1] * k, q[2] * k, q[3] * k])
    }
    pub fn mat(self) -> M3 {
        let s = M3::anti(self.vet());
        M3::ID + s * (2. * self.0[0]) + (s * s) * 2.
    }
    pub fn de_mat(m: &M3) -> Quat {
        let a = |i: usize, j: usize| m.0[i][j];
        let t = m.traco();
        let q = if t > 0. {
            Quat([1. + t, a(2, 1) - a(1, 2), a(0, 2) - a(2, 0), a(1, 0) - a(0, 1)])
        } else if a(0, 0) >= a(1, 1) && a(0, 0) >= a(2, 2) {
            Quat([a(2, 1) - a(1, 2), 1. + a(0, 0) - a(1, 1) - a(2, 2), a(0, 1) + a(1, 0), a(0, 2) + a(2, 0)])
        } else if a(1, 1) >= a(2, 2) {
            Quat([a(0, 2) - a(2, 0), a(0, 1) + a(1, 0), 1. - a(0, 0) + a(1, 1) - a(2, 2), a(1, 2) + a(2, 1)])
        } else {
            Quat([a(1, 0) - a(0, 1), a(0, 2) + a(2, 0), a(1, 2) + a(2, 1), 1. - a(0, 0) - a(1, 1) + a(2, 2)])
        };
        q.unit()
    }
}
