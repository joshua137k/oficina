//! Ondas: luz (equações de Maxwell em 2D, método de Yee) e matéria (equação de Schrödinger em 2D).
//! A dualidade aparece ao medir: a onda dá a probabilidade, cada partícula chega inteira a um só ponto.
use crate::fratura::Sorte;
use crate::mat::*;
use crate::Real;

/// Velocidade da luz no vácuo (m/s), constante de Planck (J·s), carga elementar (C), massa do eletrão (kg).
pub const C_LUZ: Real = 299_792_458.;
pub const H_PLANCK: Real = 6.62607015e-34;
pub const CARGA_E: Real = 1.602176634e-19;
pub const M_ELETRAO: Real = 9.1093837015e-31;

/// Energia de um fotão com comprimento de onda `l` (m), em joule.
pub fn energia_fotao(l: Real) -> Real { H_PLANCK * C_LUZ / l }
/// Efeito fotoelétrico: energia cinética máxima do eletrão (J), ou `None` se a luz não o arrancar.
pub fn fotoeletrico(l: Real, trabalho: Real) -> Option<Real> {
    let k = energia_fotao(l) - trabalho;
    (k > 0.).then_some(k)
}
/// Comprimento de onda de De Broglie de uma partícula não relativista.
pub fn de_broglie(m: Real, v: Real) -> Real { H_PLANCK / (m * v) }
/// Efeito Compton: comprimento de onda depois de o fotão ser desviado `ang` por um eletrão parado.
pub fn compton(l: Real, ang: Real) -> Real { l + H_PLANCK / (M_ELETRAO * C_LUZ) * (1. - cos(ang)) }

// ---------- luz ----------
/// Campo eletromagnético 2D (Ez, Hx, Hy) em unidades com c = 1 e impedância 1. Margens absorventes.
pub struct Luz {
    pub nx: usize,
    pub ny: usize,
    pub dx: Real,
    pub dt: Real,
    pub ez: Vec<Real>,
    pub hx: Vec<Real>,
    pub hy: Vec<Real>,
    /// Permitividade relativa (n² do vidro) de cada célula.
    pub eps: Vec<Real>,
    /// Condutor perfeito: Ez = 0.
    pub metal: Vec<bool>,
    sig: Vec<Real>,
    pub t: Real,
}
impl Luz {
    pub fn nova(nx: usize, ny: usize, dx: Real, margem: usize) -> Luz {
        let n = nx * ny;
        let mut sig = vec![0.; n];
        for j in 0..ny {
            for i in 0..nx {
                // condutividade elétrica e magnética iguais: a margem não reflete a onda que entra
                let d = |k: usize, m: usize| (margem as Real - k.min(m - 1 - k) as Real).max(0.) / margem.max(1) as Real;
                let (a, b) = (d(i, nx), d(j, ny));
                sig[j * nx + i] = (a * a * a + b * b * b) * 0.35 / dx;
            }
        }
        Luz { nx, ny, dx, dt: dx * 0.5, ez: vec![0.; n], hx: vec![0.; n], hy: vec![0.; n], eps: vec![1.; n], metal: vec![false; n], sig, t: 0. }
    }
    pub fn passo(&mut self) {
        let (nx, ny, k) = (self.nx, self.ny, self.dt / self.dx);
        for j in 0..ny - 1 {
            for i in 0..nx - 1 {
                let c = j * nx + i;
                let s = 0.5 * self.sig[c] * self.dt;
                let (a, b) = ((1. - s) / (1. + s), k / (1. + s));
                self.hx[c] = a * self.hx[c] - b * (self.ez[c + nx] - self.ez[c]);
                self.hy[c] = a * self.hy[c] + b * (self.ez[c + 1] - self.ez[c]);
            }
        }
        for j in 1..ny - 1 {
            for i in 1..nx - 1 {
                let c = j * nx + i;
                if self.metal[c] {
                    self.ez[c] = 0.;
                    continue;
                }
                let s = 0.5 * self.sig[c] * self.dt;
                let rot = (self.hy[c] - self.hy[c - 1]) - (self.hx[c] - self.hx[c - nx]);
                self.ez[c] = (1. - s) / (1. + s) * self.ez[c] + k / (self.eps[c] * (1. + s)) * rot;
            }
        }
        self.t += self.dt;
    }
    pub fn energia(&self) -> Real {
        let s: Real = (0..self.ez.len()).map(|c| self.eps[c] * self.ez[c] * self.ez[c] + self.hx[c] * self.hx[c] + self.hy[c] * self.hy[c]).sum();
        0.5 * s * self.dx * self.dx
    }
}

// ---------- matéria ----------
pub type Cx = [Real; 2];
fn cm(a: Cx, b: Cx) -> Cx { [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]] }

/// Transformada de Fourier rápida (tamanho potência de 2), com fatores já calculados.
struct Fft {
    n: usize,
    w: Vec<Cx>,
}
impl Fft {
    fn nova(n: usize) -> Fft {
        assert!(n.is_power_of_two(), "o tamanho da grelha tem de ser uma potência de 2");
        Fft { n, w: (0..n / 2).map(|k| { let a = -2. * PI * k as Real / n as Real; [cos(a), sen(a)] }).collect() }
    }
    fn correr(&self, x: &mut [Cx], inversa: bool) {
        let n = self.n;
        let bits = n.trailing_zeros();
        for i in 0..n {
            let j = i.reverse_bits() >> (usize::BITS - bits);
            if j > i {
                x.swap(i, j);
            }
        }
        let mut m = 2;
        while m <= n {
            let salto = n / m;
            for b in x.chunks_exact_mut(m) {
                let (p, q) = b.split_at_mut(m / 2);
                for k in 0..m / 2 {
                    let w = self.w[k * salto];
                    let t = cm(q[k], [w[0], if inversa { -w[1] } else { w[1] }]);
                    q[k] = [p[k][0] - t[0], p[k][1] - t[1]];
                    p[k] = [p[k][0] + t[0], p[k][1] + t[1]];
                }
            }
            m *= 2;
        }
        if inversa {
            let k = 1. / n as Real;
            x.iter_mut().for_each(|c| *c = [c[0] * k, c[1] * k]);
        }
    }
}

/// Função de onda 2D. Avança por passos separados (potencial/cinética), exato em norma.
pub struct Onda {
    pub nx: usize,
    pub ny: usize,
    pub dx: Real,
    pub hbar: Real,
    pub m: Real,
    pub psi: Vec<Cx>,
    pub v: Vec<Real>,
    /// Absorção junto às margens, para a onda não voltar pelo outro lado (0 = nenhuma).
    pub absorve: Vec<Real>,
    pub t: Real,
    fx: Fft,
    fy: Fft,
}
impl Onda {
    pub fn nova(nx: usize, ny: usize, dx: Real, hbar: Real, m: Real) -> Onda {
        let n = nx * ny;
        Onda { nx, ny, dx, hbar, m, psi: vec![[0.; 2]; n], v: vec![0.; n], absorve: vec![0.; n], t: 0., fx: Fft::nova(nx), fy: Fft::nova(ny) }
    }
    pub fn x(&self, i: usize) -> Real { (i as Real - (self.nx / 2) as Real) * self.dx }
    pub fn y(&self, j: usize) -> Real { (j as Real - (self.ny / 2) as Real) * self.dx }
    /// Pacote gaussiano centrado em (x0, y0), larguras (sx, sy) e número de onda (kx, ky).
    pub fn pacote(&mut self, x0: Real, y0: Real, sx: Real, sy: Real, kx: Real, ky: Real) {
        for j in 0..self.ny {
            for i in 0..self.nx {
                let (x, y) = (self.x(i) - x0, self.y(j) - y0);
                let a = exp(-x * x / (4. * sx * sx) - if sy.is_finite() { y * y / (4. * sy * sy) } else { 0. });
                let f = kx * x + ky * y;
                self.psi[j * self.nx + i] = [a * cos(f), a * sen(f)];
            }
        }
        let n = self.norma().sqrt();
        self.psi.iter_mut().for_each(|c| *c = [c[0] / n, c[1] / n]);
        self.t = 0.;
    }
    pub fn margens(&mut self, largura: usize, forca: Real) {
        for j in 0..self.ny {
            for i in 0..self.nx {
                let d = |k: usize, m: usize| (largura as Real - k.min(m - 1 - k) as Real).max(0.) / largura as Real;
                let (a, b) = (d(i, self.nx), if self.ny > 1 { d(j, self.ny) } else { 0. });
                self.absorve[j * self.nx + i] = forca * (a * a + b * b);
            }
        }
    }
    pub fn densidade(&self, c: usize) -> Real { let p = self.psi[c]; p[0] * p[0] + p[1] * p[1] }
    fn area(&self) -> Real { self.dx * if self.ny > 1 { self.dx } else { 1. } }
    /// Probabilidade total (1 enquanto nada for absorvido).
    pub fn norma(&self) -> Real { (0..self.psi.len()).map(|c| self.densidade(c)).sum::<Real>() * self.area() }
    fn transformar(&mut self, inversa: bool) {
        for l in self.psi.chunks_exact_mut(self.nx) {
            self.fx.correr(l, inversa);
        }
        if self.ny > 1 {
            let mut col = vec![[0.; 2]; self.ny];
            for i in 0..self.nx {
                for j in 0..self.ny {
                    col[j] = self.psi[j * self.nx + i];
                }
                self.fy.correr(&mut col, inversa);
                for j in 0..self.ny {
                    self.psi[j * self.nx + i] = col[j];
                }
            }
        }
    }
    fn k(i: usize, n: usize, dx: Real) -> Real {
        let i = if i < n / 2 { i as Real } else { i as Real - n as Real };
        if n > 1 { 2. * PI * i / (n as Real * dx) } else { 0. }
    }
    fn meio_potencial(&mut self, dt: Real) {
        for c in 0..self.psi.len() {
            let f = -self.v[c] * dt / (2. * self.hbar);
            let a = exp(-self.absorve[c] * dt / 2.);
            self.psi[c] = cm(self.psi[c], [a * cos(f), a * sen(f)]);
        }
    }
    pub fn passo(&mut self, dt: Real) {
        self.meio_potencial(dt);
        self.transformar(false);
        let fase = |n: usize, dx: Real, h: Real, m: Real| -> Vec<Cx> {
            (0..n).map(|i| { let k = Self::k(i, n, dx); let f = -h * k * k * dt / (2. * m); [cos(f), sen(f)] }).collect()
        };
        let (px, py) = (fase(self.nx, self.dx, self.hbar, self.m), fase(self.ny, self.dx, self.hbar, self.m));
        for j in 0..self.ny {
            for i in 0..self.nx {
                let c = j * self.nx + i;
                self.psi[c] = cm(self.psi[c], cm(px[i], py[j]));
            }
        }
        self.transformar(true);
        self.meio_potencial(dt);
        self.t += dt;
    }
    /// Energia média ⟨H⟩.
    pub fn energia(&mut self) -> Real {
        let copia = self.psi.clone();
        let pot: Real = (0..copia.len()).map(|c| self.v[c] * self.densidade(c)).sum::<Real>() * self.area();
        self.transformar(false);
        let mut cin = 0.;
        for j in 0..self.ny {
            for i in 0..self.nx {
                let k2 = pot2(Self::k(i, self.nx, self.dx)) + pot2(Self::k(j, self.ny, self.dx));
                cin += self.hbar * self.hbar * k2 / (2. * self.m) * self.densidade(j * self.nx + i);
            }
        }
        self.psi = copia;
        cin * self.area() / (self.nx * self.ny) as Real + pot
    }
    /// Mede a posição: devolve uma célula sorteada com probabilidade |ψ|² e colapsa a onda à volta dela.
    pub fn medir(&mut self, s: &mut Sorte, largura: Real) -> (Real, Real) {
        let c = sortear((0..self.psi.len()).map(|c| self.densidade(c)), s);
        let (x, y) = (self.x(c % self.nx), self.y(c / self.nx));
        let t = self.t;
        self.pacote(x, y, largura, if self.ny > 1 { largura } else { Real::INFINITY }, 0., 0.);
        self.t = t;
        (x, y)
    }
    /// Probabilidade que atravessa a coluna `i` para a direita, por unidade de tempo, em cada linha.
    pub fn corrente(&self, i: usize) -> Vec<Real> {
        (0..self.ny).map(|j| {
            let c = j * self.nx + i;
            let (p, a, b) = (self.psi[c], self.psi[c - 1], self.psi[c + 1]);
            let d = [(b[0] - a[0]) / (2. * self.dx), (b[1] - a[1]) / (2. * self.dx)];
            self.hbar / self.m * (p[0] * d[1] - p[1] * d[0])
        }).collect()
    }
}
fn pot2(x: Real) -> Real { x * x }

/// Sorteia um índice com probabilidade proporcional a `p` (valores negativos contam como zero).
pub fn sortear(p: impl Iterator<Item = Real> + Clone, s: &mut Sorte) -> usize {
    let total: Real = p.clone().map(|x| x.max(0.)).sum();
    let mut r = s.u() * total;
    let mut ultimo = 0;
    for (i, x) in p.enumerate() {
        if x > 0. {
            ultimo = i;
            r -= x;
            if r < 0. {
                break;
            }
        }
    }
    ultimo
}
