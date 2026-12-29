//! Átomo de hidrogénio (equação de Schrödinger radial resolvida em grelha) e decaimento radioativo.
use crate::fratura::Sorte;
use crate::mat::*;
use crate::Real;

/// Energia de Hartree (eV) e correção da massa reduzida do eletrão no hidrogénio.
pub const HARTREE: Real = 27.211386245988;
pub const REDUZIDA: Real = 1. / (1. + 1. / 1836.15267343);
/// h·c em eV·nm.
pub const HC: Real = 1239.841984;

/// Estado (n, l, m) do hidrogénio, em unidades de raio de Bohr.
pub struct Orbital {
    pub n: usize,
    pub l: usize,
    pub m: i32,
    /// Energia em eV, tirada da grelha (não da fórmula).
    pub energia: Real,
    h: Real,
    /// u(r) = r·R(r), normalizada.
    pub u: Vec<Real>,
    max: Real,
}
impl Orbital {
    /// Resolve −u″/2 + (l(l+1)/2r² − 1/r)·u = E·u numa grelha de `r`.
    pub fn novo(n: usize, l: usize, m: i32) -> Orbital {
        assert!(l < n && m.unsigned_abs() as usize <= l);
        let raio = 8. + 3.2 * (n * n) as Real + 6. * n as Real;
        let np = 6000;
        let h = raio / (np + 1) as Real;
        let v: Vec<Real> = (1..=np).map(|i| {
            let r = i as Real * h;
            (l * (l + 1)) as Real / (2. * r * r) - 1. / r
        }).collect();
        // matriz tridiagonal: quantos valores próprios há abaixo de `e` (sequência de Sturm)
        let (d, o2) = (1. / (h * h), 0.25 / (h * h * h * h));
        let abaixo = |e: Real| {
            let (mut q, mut c) = (1., 0);
            for (i, x) in v.iter().enumerate() {
                q = d + x - e - if i == 0 { 0. } else { o2 / q };
                if q.abs() < 1e-300 {
                    q = 1e-300;
                }
                if q < 0. {
                    c += 1;
                }
            }
            c
        };
        let (mut a, mut b) = (-0.6, 0.);
        for _ in 0..55 {
            let e = 0.5 * (a + b);
            if abaixo(e) > n - l - 1 { b = e } else { a = e }
        }
        let e = 0.5 * (a + b);
        // função de onda: de dentro para fora e de fora para dentro, coladas perto da última barriga
        let meio = ((n * n) as Real * 1.2 / h) as usize;
        let mut u = vec![0.; np];
        u[0] = 1e-30;
        let k = |i: usize| 2. * h * h * (v[i] - e) + 2.;
        for i in 1..=meio {
            u[i] = k(i - 1) * u[i - 1] - if i > 1 { u[i - 2] } else { 0. };
        }
        let mut w = vec![0.; np];
        w[np - 1] = 1e-30;
        for i in (meio..np - 1).rev() {
            w[i] = k(i + 1) * w[i + 1] - if i + 2 < np { w[i + 2] } else { 0. };
        }
        let c = u[meio] / w[meio];
        (meio..np).for_each(|i| u[i] = w[i] * c);
        let s = (u.iter().map(|x| x * x).sum::<Real>() * h).sqrt();
        u.iter_mut().for_each(|x| *x /= s);
        let mut r = Orbital { n, l, m, energia: e * HARTREE * REDUZIDA, h, u, max: 0. };
        // o máximo em φ está sempre em cos ou sen iguais a ±1
        let fi = if m < 0 { PI / (2. * -m as Real) } else { 0. };
        r.max = (0..=2000).map(|i| r.angular(-1. + i as Real / 1000., fi).powi(2)).fold(0., Real::max) * 1.001;
        r
    }
    /// Harmónico esférico real, a menos de uma constante: `c` = cos θ.
    fn angular(&self, c: Real, fi: Real) -> Real {
        let m = self.m.unsigned_abs() as usize;
        let s = (1. - c * c).max(0.).sqrt();
        let mut pmm = 1.;
        for k in 0..m {
            pmm *= -((2 * k + 1) as Real) * s;
        }
        let mut p = pmm;
        if self.l > m {
            let mut a = pmm;
            p = c * (2 * m + 1) as Real * pmm;
            for l in m + 2..=self.l {
                let b = (c * (2 * l - 1) as Real * p - (l + m - 1) as Real * a) / (l - m) as Real;
                a = p;
                p = b;
            }
        }
        p * if self.m > 0 { cos(m as Real * fi) } else if self.m < 0 { sen(m as Real * fi) } else { 1. }
    }
    /// Raio médio, em raios de Bohr.
    pub fn raio_medio(&self) -> Real { self.u.iter().enumerate().map(|(i, u)| u * u * (i + 1) as Real * self.h).sum::<Real>() * self.h }
    /// Mede a posição do eletrão uma vez: sorteia um ponto com a probabilidade |ψ|². Devolve também o sinal da onda.
    pub fn medir(&self, s: &mut Sorte) -> (V3, bool) {
        let alvo = s.u() / self.h;
        let mut ac = 0.;
        let i = self.u.iter().position(|u| {
            ac += u * u;
            ac >= alvo
        }).unwrap_or(self.u.len() - 1);
        let r = (i as Real + 0.5 + s.u()) * self.h;
        loop {
            let (c, fi) = (2. * s.u() - 1., 2. * PI * s.u());
            let y = self.angular(c, fi);
            if y * y >= s.u() * self.max {
                let sn = (1. - c * c).sqrt();
                return (v3(r * sn * cos(fi), r * c, r * sn * sen(fi)), (y > 0.) == (self.u[i] > 0.));
            }
        }
    }
}
/// Comprimento de onda (nm, no vazio) da luz emitida ao cair do nível `de` para o `para`.
pub fn risca(de: usize, para: usize) -> Real { HC / (Orbital::novo(de, 0, 0).energia - Orbital::novo(para, 0, 0).energia) }

/// Cadeia de decaimento: cada núcleo tem, em cada instante, a mesma probabilidade de decair. Nada mais.
pub struct Radioativo {
    /// Meia-vida de cada espécie; a última costuma ser estável (infinita).
    pub meia_vida: Vec<Real>,
    /// Espécie de cada núcleo.
    pub nucleo: Vec<u8>,
    pub t: Real,
    pub sorte: Sorte,
    pub decaimentos: usize,
}
impl Radioativo {
    pub fn novo(n: usize, meia_vida: Vec<Real>, semente: u64) -> Radioativo { Radioativo { meia_vida, nucleo: vec![0; n], t: 0., sorte: Sorte(semente), decaimentos: 0 } }
    pub fn passo(&mut self, h: Real) {
        let p: Vec<Real> = self.meia_vida.iter().map(|m| 1. - pot(0.5, h / m)).collect();
        for x in &mut self.nucleo {
            if self.sorte.u() < p[*x as usize] {
                *x += 1;
                self.decaimentos += 1;
            }
        }
        self.t += h;
    }
    pub fn quantos(&self, k: usize) -> usize { self.nucleo.iter().filter(|x| **x as usize == k).count() }
    /// Solução exata (Bateman) para a primeira e a segunda espécie: fração de núcleos em cada uma.
    pub fn exato(&self) -> (Real, Real) {
        let l = |k: usize| ln(2.) / self.meia_vida[k];
        let (a, b, t) = (l(0), l(1), self.t);
        let filho = if (a - b).abs() < 1e-9 * a { a * t * exp(-a * t) } else { a / (b - a) * (exp(-a * t) - exp(-b * t)) };
        (exp(-a * t), filho)
    }
}
