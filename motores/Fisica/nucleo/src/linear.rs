//! Solver direto denso (LU com pivô parcial). Os sistemas têm poucas dezenas de linhas por mecanismo.
use crate::Real;

/// Fatorização LU de uma matriz n x n guardada por linhas.
#[derive(Clone, Default)]
pub struct Lu {
    n: usize,
    a: Vec<Real>,
    p: Vec<usize>,
}
impl Lu {
    /// `reg` soma `reg × traço médio` à diagonal: resolve sistemas com linhas redundantes.
    pub fn nova(mut a: Vec<Real>, n: usize, reg: Real) -> Option<Lu> {
        let tr = (0..n).map(|i| a[i * n + i]).sum::<Real>().abs() / n.max(1) as Real;
        for i in 0..n {
            a[i * n + i] += reg * tr;
        }
        let mut p: Vec<usize> = (0..n).collect();
        for k in 0..n {
            let mut m = k;
            for i in k + 1..n {
                if a[i * n + k].abs() > a[m * n + k].abs() {
                    m = i;
                }
            }
            if !(a[m * n + k].abs() > 0.) {
                return None; // singular ou NaN
            }
            if m != k {
                p.swap(m, k);
                for j in 0..n {
                    a.swap(m * n + j, k * n + j);
                }
            }
            let (cima, baixo) = a.split_at_mut((k + 1) * n);
            let pivo = &cima[k * n..];
            let d = 1. / pivo[k];
            for lin in baixo.chunks_exact_mut(n) {
                if lin[k] == 0. {
                    continue;
                }
                let f = lin[k] * d;
                lin[k] = f;
                for j in k + 1..n {
                    lin[j] -= f * pivo[j];
                }
            }
        }
        Some(Lu { n, a, p })
    }
    pub fn resolver(&self, b: &[Real]) -> Vec<Real> {
        let n = self.n;
        let mut x: Vec<Real> = self.p.iter().map(|&i| b[i]).collect();
        for i in 0..n {
            let s: Real = (0..i).map(|j| self.a[i * n + j] * x[j]).sum();
            x[i] -= s;
        }
        for i in (0..n).rev() {
            let s: Real = (i + 1..n).map(|j| self.a[i * n + j] * x[j]).sum();
            x[i] = (x[i] - s) / self.a[i * n + i];
        }
        x
    }
}
