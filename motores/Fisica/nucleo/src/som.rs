//! Som que nasce de um choque: modos de vibração de uma barra solta (Euler-Bernoulli), excitados pela pancada.
use crate::mat::*;
use crate::Real;

#[derive(Clone, Copy, Debug)]
pub struct Sonoro {
    pub nome: &'static str,
    pub densidade: Real,
    /// Módulo de Young (Pa).
    pub e: Real,
    /// Fração da energia perdida por radiano: diz quanto tempo o som dura. Valor típico de manual.
    pub perda: Real,
}
pub const SONOROS: [Sonoro; 5] = [
    Sonoro { nome: "Aço", densidade: 7850., e: 210e9, perda: 4e-4 },
    Sonoro { nome: "Alumínio", densidade: 2700., e: 70e9, perda: 3e-4 },
    Sonoro { nome: "Vidro", densidade: 2500., e: 70e9, perda: 1.5e-3 },
    Sonoro { nome: "Madeira", densidade: 650., e: 12e9, perda: 1.2e-2 },
    Sonoro { nome: "Plástico", densidade: 1200., e: 3e9, perda: 5e-2 },
];
/// Barra retangular solta: comprimento, espessura (na direção da pancada) e largura.
#[derive(Clone, Copy, Debug)]
pub struct Barra {
    pub mat: Sonoro,
    pub l: Real,
    pub esp: Real,
    pub larg: Real,
}
#[derive(Clone, Copy, Debug)]
pub struct ModoSom {
    pub f: Real,
    /// Amortecimento, 1/s.
    pub cai: Real,
    beta: Real,
}
impl Barra {
    pub fn massa(&self) -> Real { self.mat.densidade * self.l * self.esp * self.larg }
    /// Raízes de cosh(x)·cos(x) = 1.
    pub fn raiz(n: usize) -> Real {
        let mut x = (n as Real + 0.5) * PI;
        for _ in 0..20 {
            let s = 1. / libm::cosh(x);
            x -= (cos(x) - s) / (-sen(x) + s * libm::tanh(x));
        }
        x
    }
    pub fn modos(&self) -> Vec<ModoSom> {
        let c = (self.mat.e / self.mat.densidade).sqrt() * self.esp / 12f64.sqrt();
        (1..40).map(|n| {
            let beta = Self::raiz(n);
            let w = beta * beta * c / (self.l * self.l);
            // perda no material mais o ar a levar energia, maior nos agudos
            ModoSom { f: w / (2. * PI), cai: 0.5 * self.mat.perda * w + 0.6 + 2e-8 * w * w, beta }
        }).take_while(|m| m.f < 18e3).collect()
    }
    /// Forma do modo no ponto `x` (0 a 1), com média quadrática 1.
    pub fn forma(m: &ModoSom, x: Real) -> Real {
        let b = m.beta;
        // cosh − s·sinh, com s ≈ 1: escrito com exponenciais que não crescem, para não perder tudo por arredondamento
        let (ch, sh) = (libm::cosh(b), libm::sinh(b));
        let s = (ch - cos(b)) / (sh - sen(b));
        let menos = (sh - sen(b) - ch + cos(b)) / (sh - sen(b)); // 1 − s
        let hip = 0.5 * (menos * exp(b * x) + (1. + s) * exp(-b * x));
        hip + cos(b * x) - s * sen(b * x)
    }
    /// Som de uma pancada: impulso `j` (N·s) no ponto `x`, com a duração `dur` do choque. Devolve velocidade da barra (m/s).
    pub fn tocar(&self, j: Real, x: Real, dur: Real, taxa: Real, segundos: Real) -> Vec<f32> {
        let n = (taxa * segundos) as usize;
        let mut s = vec![0f64; n];
        for m in self.modos() {
            let w = 2. * PI * m.f;
            // espetro de meia onda de seno: uma pancada mole não acorda os agudos
            let y = m.f * dur;
            let filtro = if (2. * y - 1.).abs() < 1e-6 { PI / 4. } else { cos(PI * y) / (1. - 4. * y * y) };
            let v = j / self.massa() * Self::forma(&m, x).abs() * filtro.abs();
            // rotação recursiva: muito mais barata do que um seno por amostra
            let k = exp(-m.cai / taxa);
            let (c, sn) = (cos(w / taxa) * k, sen(w / taxa) * k);
            let (mut a, mut b) = (0., v);
            for o in s.iter_mut() {
                *o += a;
                (a, b) = (a * c + b * sn, b * c - a * sn);
            }
        }
        s.into_iter().map(|x| x as f32).collect()
    }
}
