//! Sólidos deformáveis por elementos finitos: tetraedros com material neo-Hookeano (grandes deformações).
//! Com `plastico`, o material cede e fica dobrado (von Mises, grandes deformações), amolece e dilata com o calor.
//! Um elemento cuja tração principal passa a resistência rasga e deixa de fazer força.
use crate::mat::*;
use crate::Real;

/// Metal que cede: a partir daqui a deformação é permanente.
#[derive(Clone, Copy, Debug)]
pub struct Plastico {
    /// Tensão de cedência a frio e quanto sobe por unidade de deformação plástica (Pa).
    pub cede: Real,
    pub endurece: Real,
    /// Calor específico (J/kg·K), condutividade (W/m·K), dilatação (1/K) e temperatura de fusão (K).
    pub calor: Real,
    pub conduz: Real,
    pub dilata: Real,
    pub funde: Real,
}
impl Plastico {
    pub const COBRE: Plastico = Plastico { cede: 400e6, endurece: 100e6, calor: 385., conduz: 400., dilata: 17e-6, funde: 1356. };
    pub const ACO: Plastico = Plastico { cede: 250e6, endurece: 800e6, calor: 480., conduz: 45., dilata: 12e-6, funde: 1790. };
    /// Fração da resistência que sobra à temperatura `t` (Johnson-Cook com expoente 1).
    pub fn mole(&self, t: Real) -> Real { (1. - (t - T0) / (self.funde - T0)).clamp(0.01, 1.2) }
}
/// Temperatura de referência, K.
pub const T0: Real = 293.;
/// Bola rígida que bate no sólido.
#[derive(Clone, Copy, Debug)]
pub struct Bola {
    pub x: V3,
    pub v: V3,
    pub r: Real,
    pub m: Real,
}

pub struct Solido {
    pub x: Vec<V3>,
    pub v: Vec<V3>,
    pub massa: Vec<Real>,
    pub preso: Vec<bool>,
    pub tet: Vec<[usize; 4]>,
    /// Inversa da matriz de forma em repouso e volume de cada elemento.
    inv: Vec<(M3, Real)>,
    pub vivo: Vec<bool>,
    pub mu: Real,
    pub lambda: Real,
    /// Amortecimento proporcional à massa (1/s).
    pub amortece: Real,
    pub gravidade: V3,
    /// Tração principal a que o material rasga (Pa).
    pub resistencia: Real,
    /// Chão: altura e atrito.
    pub chao: Option<(Real, Real)>,
    pub plastico: Option<Plastico>,
    /// Deformação plástica acumulada em cada elemento e temperatura de cada nó.
    pub amolgado: Vec<Real>,
    pub temp: Vec<Real>,
    /// Trabalho gasto a deformar para sempre, J.
    pub trabalho: Real,
    /// Forças de fora aplicadas em nós.
    pub carga: Vec<(usize, V3)>,
    pub bola: Option<Bola>,
    /// Inversa do tensor plástico de cada elemento e volume de repouso à volta de cada nó.
    cpi: Vec<M3>,
    vol_no: Vec<Real>,
    f: Vec<V3>,
    pot: Real,
    dt_max: Real,
}

/// Maior valor próprio de uma matriz simétrica 3x3.
fn maior_valor(m: &M3) -> Real {
    let q = m.traco() / 3.;
    let d = *m - M3::ID * q;
    let p2: Real = d.0.iter().map(|l| l.n2()).sum::<Real>() / 6.;
    if p2 < 1e-300 {
        return q;
    }
    let p = p2.sqrt();
    let r = ((d * (1. / p)).det() / 2.).clamp(-1., 1.);
    q + 2. * p * cos(libm::acos(r) / 3.)
}

impl Solido {
    /// Bloco de `n` cubos por lado, cada um dividido em 6 tetraedros. `e`: Young, `nu`: Poisson.
    pub fn bloco(lo: V3, tam: V3, n: [usize; 3], densidade: Real, e: Real, nu: Real) -> Solido {
        let (x, tet) = Self::malha(lo, tam, n);
        Self::novo(x, tet, densidade, e, nu)
    }
    /// Cilindro ao alto, com a base em y = 0.
    pub fn cilindro(r: Real, alt: Real, n: usize, na: usize, densidade: Real, e: Real, nu: Real) -> Solido {
        let (mut x, tet) = Self::malha(v3(-1., 0., -1.), v3(2., alt, 2.), [n, na, n]);
        for p in &mut x {
            // quadrado para disco, sem cantos esmagados
            let (u, w) = (p[0], p[2]);
            (p[0], p[2]) = (r * u * (1. - w * w / 2.).sqrt(), r * w * (1. - u * u / 2.).sqrt());
        }
        Self::novo(x, tet, densidade, e, nu)
    }
    fn malha(lo: V3, tam: V3, n: [usize; 3]) -> (Vec<V3>, Vec<[usize; 4]>) {
        let id = |i: usize, j: usize, k: usize| (k * (n[1] + 1) + j) * (n[0] + 1) + i;
        let mut x = vec![];
        for k in 0..=n[2] {
            for j in 0..=n[1] {
                for i in 0..=n[0] {
                    x.push(lo + v3(tam[0] * i as Real / n[0] as Real, tam[1] * j as Real / n[1] as Real, tam[2] * k as Real / n[2] as Real));
                }
            }
        }
        let mut tet = vec![];
        for k in 0..n[2] {
            for j in 0..n[1] {
                for i in 0..n[0] {
                    let c = |b: usize| id(i + (b & 1), j + (b >> 1 & 1), k + (b >> 2 & 1));
                    // os 6 tetraedros à volta da diagonal 0-7
                    for (a, b) in [(1, 3), (3, 2), (2, 6), (6, 4), (4, 5), (5, 1)] {
                        tet.push([c(0), c(a), c(b), c(7)]);
                    }
                }
            }
        }
        (x, tet)
    }
    pub fn novo(x: Vec<V3>, mut tet: Vec<[usize; 4]>, densidade: Real, e: Real, nu: Real) -> Solido {
        let n = x.len();
        let mut massa = vec![0.; n];
        let mut inv = vec![];
        let mut lmin = Real::INFINITY;
        for t in &mut tet {
            let forma = |t: &[usize; 4]| M3::colunas(x[t[1]] - x[t[0]], x[t[2]] - x[t[0]], x[t[3]] - x[t[0]]);
            if forma(t).det() < 0. {
                t.swap(1, 2);
            }
            let d = forma(t);
            let vol = d.det() / 6.;
            for i in t.iter() {
                massa[*i] += densidade * vol / 4.;
            }
            // altura mais pequena do tetraedro: limita o passo
            let i = d.inv();
            lmin = i.0.iter().map(|l| 1. / l.norma()).fold(lmin, Real::min).min(1. / (i.0[0] + i.0[1] + i.0[2]).norma());
            inv.push((i, vol));
        }
        let (mu, lambda) = (e / (2. * (1. + nu)), e * nu / ((1. + nu) * (1. - 2. * nu)));
        let c = ((lambda + 2. * mu) / densidade).sqrt();
        let nt = tet.len();
        let mut vol_no = vec![0.; n];
        for (t, (_, v)) in tet.iter().zip(&inv) {
            t.iter().for_each(|i| vol_no[*i] += v / 4.);
        }
        let mut s = Solido {
            v: vec![V3::ZERO; n], massa, preso: vec![false; n], vivo: vec![true; nt], tet, inv, mu, lambda, amortece: 0., gravidade: V3::ZERO,
            plastico: None, amolgado: vec![0.; nt], temp: vec![T0; n], trabalho: 0., carga: vec![], bola: None, cpi: vec![M3::ID; nt], vol_no,
            resistencia: Real::INFINITY, chao: None, f: vec![V3::ZERO; n], pot: 0., dt_max: 0.4 * lmin / c, x,
        };
        s.forcas();
        s
    }
    fn forcas(&mut self) {
        self.f.iter_mut().zip(&self.massa).for_each(|(f, m)| *f = self.gravidade * *m);
        self.carga.iter().for_each(|(i, f)| self.f[*i] += *f);
        self.pot = 0.;
        if let Some(p) = self.plastico {
            return self.forcas_plasticas(&p);
        }
        for (k, t) in self.tet.iter().enumerate() {
            if !self.vivo[k] {
                continue;
            }
            let (i, vol) = &self.inv[k];
            let d = M3::colunas(self.x[t[1]] - self.x[t[0]], self.x[t[2]] - self.x[t[0]], self.x[t[3]] - self.x[t[0]]);
            let f = d * *i;
            let j = f.det();
            if j <= 0.02 {
                // elemento esmagado ou virado do avesso: já não representa o material
                self.vivo[k] = false;
                continue;
            }
            let lj = ln(j);
            let fit = f.inv().t();
            // 1.ª tensão de Piola: P = μ(F − F⁻ᵀ) + λ·ln(J)·F⁻ᵀ
            let p = (f - fit) * self.mu + fit * (self.lambda * lj);
            if self.resistencia.is_finite() && maior_valor(&(p * f.t() * (1. / j))) > self.resistencia {
                self.vivo[k] = false;
                continue;
            }
            let tr: Real = f.0.iter().map(|l| l.n2()).sum();
            self.pot += vol * (0.5 * self.mu * (tr - 3.) - self.mu * lj + 0.5 * self.lambda * lj * lj);
            let h = p * i.t() * -*vol;
            for a in 0..3 {
                self.f[t[a + 1]] += h.col(a);
                self.f[t[0]] -= h.col(a);
            }
        }
    }
    /// Plasticidade de von Mises em grandes deformações (Simo, 1988). A pressão é calculada nos nós
    /// (Bonet e Burton, 1998): com ela em cada tetraedro, a malha ficava presa e dura de mais.
    fn forcas_plasticas(&mut self, pl: &Plastico) {
        let k = self.lambda + 2. / 3. * self.mu;
        let mut agora = vec![0.; self.x.len()];
        let mut fj = Vec::with_capacity(self.tet.len());
        for (e, t) in self.tet.iter().enumerate() {
            let (i, vol) = &self.inv[e];
            let f = M3::colunas(self.x[t[1]] - self.x[t[0]], self.x[t[2]] - self.x[t[0]], self.x[t[3]] - self.x[t[0]]) * *i;
            let j = f.det();
            self.vivo[e] &= j > 0.02;
            t.iter().for_each(|a| agora[*a] += vol * j.max(0.02) / 4.);
            fj.push((f, j));
        }
        let pn: Vec<Real> = agora.iter().zip(&self.vol_no).zip(&self.temp).map(|((a, v), t)| {
            let l = ln(a / v) - 3. * pl.dilata * (t - T0);
            self.pot += 0.5 * k * l * l * v;
            k * l * v / a
        }).collect();
        let mut lmin = Real::INFINITY;
        for (e, t) in self.tet.iter().enumerate() {
            if !self.vivo[e] {
                continue;
            }
            let ((i, vol), (f, j)) = (&self.inv[e], fj[e]);
            let fi = f.inv();
            let di = *i * fi;
            lmin = di.0.iter().map(|l| 1. / l.norma()).fold(lmin, Real::min).min(1. / (di.0[0] + di.0[1] + di.0[2]).norma());
            let temp = t.iter().map(|a| self.temp[*a]).sum::<Real>() / 4.;
            let mole = pl.mole(temp);
            let mu = self.mu * (0.5 + 0.5 * mole);
            let j23 = 1. / libm::cbrt(j * j);
            let b = f * self.cpi[e] * f.t() * j23;
            let tr = b.traco();
            let mut dev = b - M3::ID * (tr / 3.);
            let n2: Real = dev.0.iter().map(|l| l.n2()).sum();
            let q = (1.5 * n2).sqrt() * mu;
            let limite = (pl.cede + pl.endurece * self.amolgado[e]) * mole;
            let mut tr1 = tr;
            if q > limite {
                let m3 = mu * tr; // 3 × μ médio
                let d = (q - limite) / (m3 + pl.endurece * mole);
                let s = 1. - m3 * d / q;
                dev = dev * s;
                // o metal a ceder não muda de volume: escolhe-se o traço que mantém o determinante em 1
                let (c, det) = (0.5 * n2 * s * s, dev.det());
                let mut a = tr / 3.;
                for _ in 0..6 {
                    a -= (a * a * a - c * a + det - 1.) / (3. * a * a - c);
                }
                tr1 = 3. * a;
                self.cpi[e] = fi * (dev + M3::ID * a) * fi.t() * (1. / j23);
                self.amolgado[e] += d;
                let w = vol * limite * d;
                self.trabalho += w;
                // nove décimos do trabalho viram calor (Taylor e Quinney)
                let m: Real = t.iter().map(|a| self.massa[*a]).sum();
                t.iter().for_each(|a| self.temp[*a] += 0.9 * w / (m * pl.calor));
            }
            self.pot += 0.5 * mu * vol * (tr1 - 3.);
            let pe = t.iter().map(|a| pn[*a]).sum::<Real>() / 4.;
            let h = (dev * mu + M3::ID * (pe * j)) * fi.t() * i.t() * -*vol;
            for a in 0..3 {
                self.f[t[a + 1]] += h.col(a);
                self.f[t[0]] -= h.col(a);
            }
        }
        let rho = self.massa.iter().sum::<Real>() / self.vol_no.iter().sum::<Real>();
        self.dt_max = 0.4 * lmin / ((k + 4. / 3. * self.mu) / rho).sqrt();
    }
    /// Condução de calor na malha durante `dt`; `fonte`: watts que entram em cada nó.
    pub fn conduzir(&mut self, dt: Real, fonte: &[(usize, Real)]) {
        let Some(pl) = self.plastico else { return };
        // condutância de cada elemento: −k·V·(∇Na·∇Nb), na forma de repouso
        let mut diag = vec![0.; self.x.len()];
        let g: Vec<[V3; 4]> = self.inv.iter().map(|(i, _)| [-(i.0[0] + i.0[1] + i.0[2]), i.0[0], i.0[1], i.0[2]]).collect();
        for ((t, g), (_, v)) in self.tet.iter().zip(&g).zip(&self.inv) {
            (0..4).for_each(|a| diag[t[a]] += pl.conduz * v * g[a].n2());
        }
        let taxa = diag.iter().zip(&self.massa).map(|(d, m)| d / (m * pl.calor)).fold(0., Real::max);
        let n = (dt * taxa * 1.2).ceil().max(1.);
        let h = dt / n;
        for _ in 0..n as usize {
            let mut q = vec![0.; self.x.len()];
            fonte.iter().for_each(|(i, w)| q[*i] += w);
            for ((t, g), (_, v)) in self.tet.iter().zip(&g).zip(&self.inv) {
                let grad = (0..4).fold(V3::ZERO, |s, a| s + g[a] * self.temp[t[a]]);
                (0..4).for_each(|a| q[t[a]] -= pl.conduz * v * g[a].dot(grad));
            }
            for (i, q) in q.iter().enumerate() {
                self.temp[i] += h * q / (self.massa[i] * pl.calor);
            }
        }
    }
    /// Maior tração principal no elemento `k`, em Pa.
    pub fn tensao(&self, k: usize) -> Real {
        let t = self.tet[k];
        let f = M3::colunas(self.x[t[1]] - self.x[t[0]], self.x[t[2]] - self.x[t[0]], self.x[t[3]] - self.x[t[0]]) * self.inv[k].0;
        let j = f.det();
        maior_valor(&(((f * f.t() - M3::ID) * self.mu + M3::ID * (self.lambda * ln(j.max(1e-3)))) * (1. / j)))
    }
    pub fn passo_maximo(&self) -> Real { self.dt_max }
    /// Avança `dt`, com os subpassos que a velocidade do som no material exige.
    pub fn passo(&mut self, dt: Real) {
        let mut falta = dt;
        while falta > 1e-9 * dt {
            let h = falta / (falta / self.dt_max - 1e-9).ceil().max(1.);
            falta -= h;
            let trava = exp(-self.amortece * h);
            if let Some(b) = &mut self.bola {
                b.x += b.v * h;
            }
            for i in 0..self.x.len() {
                if self.preso[i] {
                    self.v[i] = V3::ZERO;
                    continue;
                }
                self.v[i] = (self.v[i] + self.f[i] * (0.5 * h / self.massa[i])) * trava;
                let v = self.v[i];
                self.x[i] += v * h;
                if let Some(b) = &mut self.bola {
                    let d = self.x[i] - b.x;
                    if d.n2() < b.r * b.r {
                        let n = d.unit();
                        self.x[i] = b.x + n * b.r;
                        let vn = (self.v[i] - b.v).dot(n);
                        if vn < 0. {
                            let j = -vn / (1. / self.massa[i] + 1. / b.m);
                            self.v[i] += n * (j / self.massa[i]);
                            b.v -= n * (j / b.m);
                        }
                    }
                }
                if let Some((y, mu)) = self.chao {
                    if self.x[i][1] < y {
                        self.x[i][1] = y;
                        let dv = (-self.v[i][1]).max(0.);
                        self.v[i][1] = self.v[i][1].max(0.);
                        let t = v3(self.v[i][0], 0., self.v[i][2]);
                        self.v[i] -= t * (mu * dv / t.norma().max(1e-300)).min(1.);
                    }
                }
            }
            self.forcas();
            for i in 0..self.x.len() {
                if !self.preso[i] {
                    let a = self.f[i] * (0.5 * h / self.massa[i]);
                    self.v[i] += a;
                }
            }
        }
    }
    pub fn cinetica(&self) -> Real { self.v.iter().zip(&self.massa).map(|(v, m)| 0.5 * m * v.n2()).sum() }
    /// Cinética + elástica + gravítica + a que se gastou a amolgar.
    pub fn energia(&self) -> Real {
        self.cinetica() + self.pot + self.trabalho - self.x.iter().zip(&self.massa).map(|(x, m)| m * self.gravidade.dot(*x)).sum::<Real>()
    }
    pub fn rasgados(&self) -> usize { self.vivo.iter().filter(|v| !**v).count() }
}
