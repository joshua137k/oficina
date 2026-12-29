//! Calor: condução numa grelha (implícita, estável com qualquer passo) e trocas entre corpos (condução, convecção, radiação).
use crate::Real;

/// Constante de Stefan-Boltzmann, W/(m²·K⁴).
pub const SIGMA: Real = 5.670374419e-8;

/// Resolve um sistema tridiagonal: a·x[i−1] + b·x[i] + c·x[i+1] = d.
fn tridiagonal(a: &[Real], b: &[Real], c: &[Real], d: &mut [Real]) {
    let n = d.len();
    let mut cp = vec![0.; n];
    let mut m = b[0];
    d[0] /= m;
    for i in 1..n {
        cp[i - 1] = c[i - 1] / m;
        m = b[i] - a[i] * cp[i - 1];
        d[i] = (d[i] - a[i] * d[i - 1]) / m;
    }
    for i in (0..n - 1).rev() {
        d[i] -= cp[i] * d[i + 1];
    }
}

/// Chapa 2D com condutividade e capacidade por célula. As margens são isoladas; `fixa` prende a temperatura.
pub struct Chapa {
    pub nx: usize,
    pub ny: usize,
    pub dx: Real,
    pub t: Vec<Real>,
    /// Condutividade, W/(m·K).
    pub k: Vec<Real>,
    /// Capacidade por volume ρ·c, J/(m³·K).
    pub c: Vec<Real>,
    /// Fonte de calor, W/m³.
    pub fonte: Vec<Real>,
    pub fixa: Vec<bool>,
}
impl Chapa {
    pub fn nova(nx: usize, ny: usize, dx: Real, t: Real, k: Real, c: Real) -> Chapa {
        let n = nx * ny;
        Chapa { nx, ny, dx, t: vec![t; n], k: vec![k; n], c: vec![c; n], fonte: vec![0.; n], fixa: vec![false; n] }
    }
    /// Condutância entre duas células (média harmónica: respeita a fronteira entre materiais).
    fn g(&self, a: usize, b: usize) -> Real { 2. * self.k[a] * self.k[b] / (self.k[a] + self.k[b]).max(1e-300) / (self.dx * self.dx) }
    /// Um meio passo: implícito numa direção, explícito na outra (Peaceman-Rachford, 2.ª ordem).
    fn meio(&mut self, dt: Real, em_x: bool) {
        let (n1, n2) = if em_x { (self.nx, self.ny) } else { (self.ny, self.nx) };
        let id = |i: usize, j: usize| if em_x { j * self.nx + i } else { i * self.nx + j };
        let velho = self.t.clone();
        let mut novo = velho.clone();
        for j in 0..n2 {
            let (mut a, mut b, mut c, mut d) = (vec![0.; n1], vec![1.; n1], vec![0.; n1], vec![0.; n1]);
            for i in 0..n1 {
                let o = id(i, j);
                d[i] = velho[o];
                if self.fixa[o] {
                    continue;
                }
                let r = dt / 2. / self.c[o];
                if i > 0 {
                    a[i] = -r * self.g(o, id(i - 1, j));
                }
                if i + 1 < n1 {
                    c[i] = -r * self.g(o, id(i + 1, j));
                }
                b[i] = 1. - a[i] - c[i];
                if j > 0 {
                    let v = id(i, j - 1);
                    d[i] += r * self.g(o, v) * (velho[v] - velho[o]);
                }
                if j + 1 < n2 {
                    let v = id(i, j + 1);
                    d[i] += r * self.g(o, v) * (velho[v] - velho[o]);
                }
                d[i] += r * self.fonte[o];
            }
            tridiagonal(&a, &b, &c, &mut d);
            for i in 0..n1 {
                novo[id(i, j)] = d[i];
            }
        }
        self.t = novo;
    }
    pub fn passo(&mut self, dt: Real) {
        self.meio(dt, true);
        self.meio(dt, false);
    }
    /// Calor guardado, em J por metro de espessura (em relação a 0).
    pub fn energia(&self) -> Real { self.t.iter().zip(&self.c).map(|(t, c)| t * c).sum::<Real>() * self.dx * self.dx }
}

#[derive(Clone, Copy, Debug)]
pub enum Troca {
    /// Condução ou convecção: G em W/K.
    Linear { a: usize, b: usize, g: Real },
    /// Radiação entre superfícies: emissividade × área × fator de forma, em m².
    Radiacao { a: usize, b: usize, ea: Real },
}
/// Rede de corpos com temperatura uniforme (temperaturas em kelvin). Capacidade infinita = ambiente.
#[derive(Default)]
pub struct Rede {
    pub t: Vec<Real>,
    /// Capacidade térmica, J/K.
    pub c: Vec<Real>,
    pub trocas: Vec<Troca>,
}
impl Rede {
    pub fn corpo(&mut self, t: Real, c: Real) -> usize {
        self.t.push(t);
        self.c.push(c);
        self.t.len() - 1
    }
    /// Calor vindo de fora: atrito, choques, corrente elétrica (J).
    pub fn aquecer(&mut self, i: usize, joules: Real) { self.t[i] += joules / self.c[i]; }
    fn fluxo(&self, t: &[Real]) -> Vec<Real> {
        let mut q = vec![0.; t.len()];
        for x in &self.trocas {
            let (a, b, f) = match *x {
                Troca::Linear { a, b, g } => (a, b, g * (t[a] - t[b])),
                Troca::Radiacao { a, b, ea } => (a, b, SIGMA * ea * (t[a].powi(4) - t[b].powi(4))),
            };
            q[a] -= f;
            q[b] += f;
        }
        q
    }
    pub fn passo(&mut self, dt: Real) {
        // subpassos para ficar longe do limite de estabilidade do RK4
        let mut taxa = vec![0.; self.t.len()];
        for x in &self.trocas {
            let (a, b, g) = match *x {
                Troca::Linear { a, b, g } => (a, b, g),
                Troca::Radiacao { a, b, ea } => (a, b, 4. * SIGMA * ea * self.t[a].max(self.t[b]).powi(3)),
            };
            taxa[a] += g / self.c[a];
            taxa[b] += g / self.c[b];
        }
        let n = (dt * taxa.iter().fold(0., |a: Real, x| a.max(*x)) * 4.).ceil().max(1.);
        let h = dt / n;
        for _ in 0..n as usize {
            let t0 = self.t.clone();
            let f = |s: &Rede, t: &[Real]| -> Vec<Real> { s.fluxo(t).iter().zip(&s.c).map(|(q, c)| q / c).collect() };
            let mais = |k: &[Real], x: Real| -> Vec<Real> { t0.iter().zip(k).map(|(t, k)| t + x * k).collect() };
            let k1 = f(self, &t0);
            let k2 = f(self, &mais(&k1, h / 2.));
            let k3 = f(self, &mais(&k2, h / 2.));
            let k4 = f(self, &mais(&k3, h));
            for i in 0..t0.len() {
                self.t[i] = t0[i] + h / 6. * (k1[i] + 2. * k2[i] + 2. * k3[i] + k4[i]);
            }
        }
    }
}
