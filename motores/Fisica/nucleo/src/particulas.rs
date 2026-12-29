//! Partículas: moléculas (Lennard-Jones), líquidos (SPH) e gases em grelha (Lattice Boltzmann).
use crate::como_any;
use crate::dominio::*;
use crate::fratura::Sorte;
use crate::mat::*;
use crate::{Real, FIXO};

/// Grelha de vizinhos: ordena as partículas por célula de lado `h`.
#[derive(Default)]
struct Grelha {
    lo: V3,
    h: Real,
    n: [usize; 3],
    inicio: Vec<usize>,
    ordem: Vec<usize>,
}
impl Grelha {
    fn fazer(&mut self, x: &[V3], h: Real) {
        let (mut lo, mut hi) = (v3(1e300, 1e300, 1e300), v3(-1e300, -1e300, -1e300));
        for p in x {
            for k in 0..3 {
                lo[k] = lo[k].min(p[k]);
                hi[k] = hi[k].max(p[k]);
            }
        }
        self.lo = lo;
        self.h = h;
        // limite de células: partículas perdidas ao longe não podem esgotar a memória
        self.n = std::array::from_fn(|k| (((hi[k] - lo[k]) / h) as usize + 1).min(400));
        let total = self.n[0] * self.n[1] * self.n[2];
        self.inicio.clear();
        self.inicio.resize(total + 1, 0);
        let cel: Vec<usize> = x.iter().map(|p| { let c = self.celula(*p); (c[2] * self.n[1] + c[1]) * self.n[0] + c[0] }).collect();
        for c in &cel {
            self.inicio[c + 1] += 1;
        }
        for i in 0..total {
            self.inicio[i + 1] += self.inicio[i];
        }
        let mut pos = self.inicio.clone();
        self.ordem.clear();
        self.ordem.resize(x.len(), 0);
        for (i, c) in cel.iter().enumerate() {
            self.ordem[pos[*c]] = i;
            pos[*c] += 1;
        }
    }
    fn celula(&self, p: V3) -> [usize; 3] { std::array::from_fn(|k| (((p[k] - self.lo[k]) / self.h).max(0.) as usize).min(self.n[k] - 1)) }
    fn vizinhos(&self, p: V3, mut f: impl FnMut(usize)) {
        let mut lim = [(0usize, 0usize); 3];
        for k in 0..3 {
            let c = ((p[k] - self.lo[k]) / self.h).floor();
            if c < -1. || c > self.n[k] as Real {
                return;
            }
            lim[k] = ((c - 1.).max(0.) as usize, ((c + 1.).max(0.) as usize).min(self.n[k] - 1));
        }
        for z in lim[2].0..=lim[2].1 {
            for y in lim[1].0..=lim[1].1 {
                let l = (z * self.n[1] + y) * self.n[0];
                for &i in &self.ordem[self.inicio[l + lim[0].0]..self.inicio[l + lim[0].1 + 1]] {
                    f(i);
                }
            }
        }
    }
}

// ---------- moléculas ----------
/// Moléculas com potencial de Lennard-Jones numa caixa de paredes elásticas. Unidades reduzidas (ε = σ = m = k_B = 1).
pub struct Moleculas {
    pub dim: usize,
    pub x: Vec<V3>,
    pub v: Vec<V3>,
    pub caixa: V3,
    f: Vec<V3>,
    pot: Real,
    /// Impulso total dado às paredes: dá a pressão.
    pub impulso_paredes: Real,
    pub t: Real,
    grelha: Grelha,
}
const CORTE: Real = 2.5;
impl Moleculas {
    /// `n` moléculas numa rede regular, com velocidades de Maxwell-Boltzmann à temperatura `temp`.
    pub fn novas(dim: usize, n: usize, caixa: V3, temp: Real, s: &mut Sorte) -> Moleculas {
        let lado = if dim == 2 { (n as Real).sqrt().ceil() } else { libm::cbrt(n as Real).ceil() } as usize;
        let passo: V3 = V3(std::array::from_fn(|k| if k < dim { caixa[k] / lado as Real } else { 0. }));
        let x = (0..n).map(|i| {
            let c = [i % lado, i / lado % lado, i / lado / lado];
            V3(std::array::from_fn(|k| if k < dim { (c[k] as Real + 0.5) * passo[k] } else { 0. }))
        }).collect();
        let mut v: Vec<V3> = (0..n).map(|_| V3(std::array::from_fn(|k| if k < dim { s.normal() * temp.sqrt() } else { 0. }))).collect();
        let med = v.iter().fold(V3::ZERO, |a, b| a + *b) * (1. / n as Real);
        v.iter_mut().for_each(|a| *a -= med);
        let mut m = Moleculas { dim, x, v, caixa, f: vec![V3::ZERO; n], pot: 0., impulso_paredes: 0., t: 0., grelha: Grelha::default() };
        m.forcas();
        m
    }
    fn forcas(&mut self) {
        self.grelha.fazer(&self.x, CORTE);
        let mut pot = 0.;
        // deslocado para o potencial e a força serem zero no corte
        let ic2 = 1. / (CORTE * CORTE);
        let ic6 = ic2 * ic2 * ic2;
        let (uc, fc) = (4. * ic6 * (ic6 - 1.), 24. * ic6 * (2. * ic6 - 1.) / CORTE);
        for i in 0..self.x.len() {
            let p = self.x[i];
            let mut f = V3::ZERO;
            self.grelha.vizinhos(p, |j| {
                if j == i {
                    return;
                }
                let d = p - self.x[j];
                let r2 = d.n2();
                if r2 < CORTE * CORTE {
                    let (r, i2) = (r2.sqrt(), 1. / r2);
                    let i6 = i2 * i2 * i2;
                    f += d * (24. * i6 * (2. * i6 - 1.) * i2 - fc / r);
                    pot += 0.5 * (4. * i6 * (i6 - 1.) - uc + (r - CORTE) * fc);
                }
            });
            self.f[i] = f;
        }
        self.pot = pot;
    }
    pub fn passo(&mut self, h: Real) {
        for i in 0..self.x.len() {
            self.v[i] += self.f[i] * (0.5 * h);
            self.x[i] += self.v[i] * h;
            for k in 0..self.dim {
                let (x, v) = (self.x[i][k], self.v[i][k]);
                if (x < 0. && v < 0.) || (x > self.caixa[k] && v > 0.) {
                    self.impulso_paredes += 2. * v.abs();
                    self.v[i][k] = -v;
                    self.x[i][k] = if x < 0. { -x } else { 2. * self.caixa[k] - x };
                }
            }
        }
        self.forcas();
        for i in 0..self.x.len() {
            self.v[i] += self.f[i] * (0.5 * h);
        }
        self.t += h;
    }
    pub fn cinetica(&self) -> Real { 0.5 * self.v.iter().map(|v| v.n2()).sum::<Real>() }
    pub fn energia(&self) -> Real { self.cinetica() + self.pot }
    pub fn temperatura(&self) -> Real { 2. * self.cinetica() / (self.dim * self.x.len()) as Real }
}

// ---------- líquido ----------
/// Alcance do núcleo em distâncias entre partículas. Mais alcance é mais exato e mais lento.
const ALCANCE: Real = 2.3;
/// Líquido por partículas (SPH pouco compressível). Funciona em 2D e 3D e empurra corpos rígidos nos dois sentidos.
pub struct Liquido {
    pub dim: usize,
    pub x: Vec<V3>,
    pub v: Vec<V3>,
    pub rho: Vec<Real>,
    pub rho0: Real,
    /// Raio do núcleo e distância entre partículas.
    pub h: Real,
    pub e: Real,
    pub massa: Real,
    pub gravidade: V3,
    /// Velocidade do som numérica: dez vezes a velocidade máxima esperada mantém a variação de densidade em ~1 %.
    pub som: Real,
    pub viscosidade: Real,
    /// Pontos das paredes e dos corpos: (corpo ou `FIXO`, posição local, volume).
    pub parede: Vec<(usize, V3, Real)>,
    pw: Vec<V3>,
    vw: Vec<V3>,
    /// Força média do líquido em cada corpo no último passo: (força, binário no centro).
    reacao: Vec<(V3, V3)>,
    a: Vec<V3>,
    pronto: bool,
    grelha: Grelha,
    gp: Grelha,
    pares: Vec<(u32, u32, V3, Real)>,
    junto: Vec<(u32, u32, V3, Real)>,
    /// Paredes fixas já arrumadas na grelha.
    arrumadas: bool,
}
impl Liquido {
    pub fn novo(dim: usize, espaco: Real, rho0: Real, vmax: Real) -> Liquido {
        Liquido {
            dim, x: vec![], v: vec![], rho: vec![], rho0, h: ALCANCE * espaco, e: espaco, massa: rho0 * pot(espaco, dim as Real), gravidade: v3(0., -9.81, 0.),
            som: 10. * vmax, viscosidade: 0.05, parede: vec![], pw: vec![], vw: vec![], reacao: vec![], a: vec![], pronto: false,
            grelha: Grelha::default(), gp: Grelha::default(), pares: vec![], junto: vec![], arrumadas: false,
        }
    }
    /// Núcleo de Wendland C2 e a sua derivada dividida por r (suporte = h).
    fn w(&self, r: Real) -> Real {
        let q = r / self.h;
        if q >= 1. { return 0.; }
        let s = if self.dim == 2 { 7. / (PI * self.h * self.h) } else { 21. / (2. * PI * self.h * self.h * self.h) };
        let a = 1. - q;
        s * a * a * a * a * (4. * q + 1.)
    }
    fn dw(&self, r: Real) -> Real {
        let q = r / self.h;
        if q >= 1. { return 0.; }
        let s = if self.dim == 2 { 7. / (PI * self.h * self.h) } else { 21. / (2. * PI * self.h * self.h * self.h) };
        let a = 1. - q;
        -20. * s * a * a * a / (self.h * self.h)
    }
    /// Enche uma caixa com partículas à distância `e`.
    pub fn encher(&mut self, lo: V3, hi: V3) {
        let e = self.e;
        let n: [usize; 3] = std::array::from_fn(|k| if k < self.dim { ((hi[k] - lo[k]) / e + 1e-6) as usize } else { 1 });
        for z in 0..n[2] {
            for y in 0..n[1] {
                for x in 0..n[0] {
                    let c = [x, y, z];
                    self.x.push(V3(std::array::from_fn(|k| if k < self.dim { lo[k] + (c[k] as Real + 0.5) * e } else { 0. })));
                    self.v.push(V3::ZERO);
                }
            }
        }
        self.pronto = false;
        self.arrumadas = false;
    }
    /// Junta pontos de parede (posições no mundo se `corpo == FIXO`, senão locais).
    pub fn por_parede(&mut self, corpo: usize, pontos: &[V3]) {
        // o volume de cada ponto depende da densidade de pontos à volta (Akinci et al., 2012)
        for p in pontos {
            let s: Real = pontos.iter().map(|q| self.w((*p - *q).norma())).sum();
            self.parede.push((corpo, *p, 1. / s));
        }
        self.pronto = false;
        self.arrumadas = false;
    }
    /// Paredes de uma caixa aberta em cima: três camadas do lado de fora, a continuar a rede da água.
    pub fn caixa(&mut self, lo: V3, hi: V3) {
        let e = self.e;
        let n: [i64; 3] = std::array::from_fn(|k| if k < self.dim { ((hi[k] - lo[k]) / e).round() as i64 } else { 1 });
        let g = if self.dim == 3 { 3 } else { 0 };
        for z in -g..n[2] + g {
            for y in -3..n[1] {
                for x in -3..n[0] + 3 {
                    let c = [x, y, z];
                    if (0..self.dim).any(|k| c[k] < 0 || (c[k] >= n[k] && k != 1)) {
                        let p = V3(std::array::from_fn(|k| if k < self.dim { lo[k] + (c[k] as Real + 0.5) * e } else { 0. }));
                        self.parede.push((FIXO, p, pot(e, self.dim as Real)));
                    }
                }
            }
        }
        self.pronto = false;
        self.arrumadas = false;
    }
    pub fn pressao(&self, rho: Real) -> Real {
        // Tait com γ = 7; sem pressões negativas, que juntam as partículas em grumos
        (self.rho0 * self.som * self.som / 7. * ((rho / self.rho0).powi(7) - 1.)).max(0.)
    }
    fn acelerar(&mut self, reacao: &mut [(V3, V3)], centro: &[V3]) {
        let h = self.h;
        self.grelha.fazer(&self.x, h);
        if !self.pw.is_empty() && !self.arrumadas {
            self.gp.fazer(&self.pw, h);
            self.arrumadas = self.parede.iter().all(|p| p.0 == FIXO);
        }
        let n = self.x.len();
        self.rho.resize(n, 0.);
        self.a.resize(n, V3::ZERO);
        let (h2, k0) = (h * h, self.massa * self.w(0.));
        let mut rho = std::mem::take(&mut self.rho);
        let mut pares = std::mem::take(&mut self.pares);
        pares.clear();
        let mut junto = std::mem::take(&mut self.junto);
        junto.clear();
        rho.fill(k0);
        // cada par uma vez só: serve para a densidade e para as forças
        for i in 0..n {
            let p = self.x[i];
            self.grelha.vizinhos(p, |j| {
                if j < i {
                    let d = p - self.x[j];
                    let r2 = d.n2();
                    if r2 < h2 {
                        let r = r2.sqrt();
                        let w = self.massa * self.w(r);
                        rho[i] += w;
                        rho[j] += w;
                        pares.push((i as u32, j as u32, d, r));
                    }
                }
            });
            if !self.pw.is_empty() {
                self.gp.vizinhos(p, |j| {
                    let d = p - self.pw[j];
                    let r2 = d.n2();
                    if r2 < h2 {
                        let r = r2.sqrt();
                        rho[i] += self.rho0 * self.parede[j].2 * self.w(r);
                        junto.push((i as u32, j as u32, d, r));
                    }
                });
            }
        }
        let pr: Vec<Real> = rho.iter().map(|r| self.pressao(*r) / (r * r)).collect();
        // viscosidade artificial de Monaghan: conserva os momentos linear e angular
        let visc = |d: V3, dv: V3, r2: Real, rm: Real| {
            let x = d.dot(dv);
            if x < 0. { -self.viscosidade * h * self.som * x / (r2 + 0.01 * h2) / rm } else { 0. }
        };
        let mut a = std::mem::take(&mut self.a);
        a.fill(self.gravidade);
        for &(i, j, d, r) in &pares {
            let (i, j) = (i as usize, j as usize);
            let t = pr[i] + pr[j] + visc(d, self.v[i] - self.v[j], r * r, 0.5 * (rho[i] + rho[j]));
            let f = d * (self.massa * t * self.dw(r));
            a[i] -= f;
            a[j] += f;
        }
        for &(i, j, d, r) in &junto {
            let (i, j) = (i as usize, j as usize);
            // pressão no ponto da parede: a da partícula mais o peso da água até lá (Adami et al., 2012)
            let ro2 = rho[i] * rho[i];
            let pw = (pr[i] * ro2 - rho[i] * self.gravidade.dot(d)).max(0.);
            let t = pr[i] + pw / ro2 + visc(d, self.v[i] - self.vw[j], r * r, rho[i]);
            let f = d * (-self.rho0 * self.parede[j].2 * t * self.dw(r));
            a[i] += f;
            let b = self.parede[j].0;
            if b != FIXO {
                let r = f * -self.massa;
                reacao[b].0 += r;
                reacao[b].1 += (self.pw[j] - centro[b]).cruz(r);
            }
        }
        self.pares = pares;
        self.junto = junto;
        self.rho = rho;
        self.a = a;
    }
    fn mover_paredes(&mut self, a: &Vista, b: &Vista, x: Real) -> Vec<V3> {
        if self.arrumadas {
            return vec![];
        }
        self.pw.clear();
        self.vw.clear();
        for (c, p, _) in &self.parede {
            let ((pa, _, _), (pb, vb, _)) = (a.ponto(*c, *p), b.ponto(*c, *p));
            self.pw.push(pa + (pb - pa) * x);
            self.vw.push(vb);
        }
        (0..a.n()).map(|i| a.pos(i) + (b.pos(i) - a.pos(i)) * x).collect()
    }
    /// Avança o líquido sozinho, com as paredes paradas.
    pub fn passo(&mut self, dt: Real) {
        let v = Vista { dim: self.dim, q: &[], u: &[], massa: &[], t: 0. };
        self.avancar(&v, &v, dt);
    }
    pub fn energia(&self) -> Real { self.x.iter().zip(&self.v).map(|(x, v)| self.massa * (0.5 * v.n2() - self.gravidade.dot(*x))).sum() }
}
impl Dominio for Liquido {
    fn forcas(&self, _v: &Vista, f: &mut Forcas) {
        for (i, (r, t)) in self.reacao.iter().enumerate() {
            f.centro(i, *r);
            f.binario(i, *t);
        }
    }
    fn avancar(&mut self, a: &Vista, b: &Vista, dt: Real) {
        let vm = self.v.iter().map(|v| v.n2()).fold(0., Real::max).sqrt();
        let n = (dt / (0.4 * self.e / (self.som + vm))).ceil().max(1.) as usize;
        let h = dt / n as Real;
        let mut reacao = vec![(V3::ZERO, V3::ZERO); a.n()];
        if !self.pronto {
            let c = self.mover_paredes(a, b, 0.);
            self.acelerar(&mut reacao, &c);
            reacao.fill((V3::ZERO, V3::ZERO));
            self.pronto = true;
        }
        for k in 0..n {
            for i in 0..self.x.len() {
                self.v[i] += self.a[i] * (h / 2.);
                let v = self.v[i];
                self.x[i] += v * h;
            }
            let c = self.mover_paredes(a, b, (k + 1) as Real / n as Real);
            self.acelerar(&mut reacao, &c);
            for i in 0..self.x.len() {
                self.v[i] += self.a[i] * (h / 2.);
            }
        }
        let k = 1. / n as Real;
        self.reacao = reacao.into_iter().map(|(f, t)| (f * k, t * k)).collect();
    }
    fn gravar(&self) -> Vec<Real> {
        let mut s = vec![self.x.len() as Real];
        for l in [&self.x, &self.v, &self.a] {
            s.extend(l.iter().flat_map(|v| v.0));
        }
        s.extend(self.reacao.iter().flat_map(|(f, t)| [f[0], f[1], f[2], t[0], t[1], t[2]]));
        s.push(self.pronto as u8 as Real);
        s
    }
    fn repor(&mut self, b: &[Real]) {
        let n = b[0] as usize;
        let c: Vec<V3> = b[1..b.len() - 1].chunks_exact(3).map(V3::de).collect();
        self.x = c[..n].to_vec();
        self.v = c[n..2 * n].to_vec();
        let m = if self.a.is_empty() { 0 } else { n };
        self.a = c[2 * n..2 * n + m].to_vec();
        self.reacao = c[2 * n + m..].chunks_exact(2).map(|x| (x[0], x[1])).collect();
        self.pronto = b[b.len() - 1] > 0.;
    }
    como_any!();
}

// ---------- escoamento em grelha ----------
const DX: [i64; 9] = [0, 1, 0, -1, 0, 1, -1, -1, 1];
const DY: [i64; 9] = [0, 0, 1, 0, -1, 1, 1, -1, -1];
const PESO: [Real; 9] = [4. / 9., 1. / 9., 1. / 9., 1. / 9., 1. / 9., 1. / 36., 1. / 36., 1. / 36., 1. / 36.];
const OPOSTO: [usize; 9] = [0, 3, 4, 1, 2, 7, 8, 5, 6];
/// Escoamento 2D (Lattice Boltzmann D2Q9, dois tempos de relaxação). Unidades de grelha: célula = passo = 1.
pub struct Vento {
    pub nx: usize,
    pub ny: usize,
    f: Vec<[Real; 9]>,
    g: Vec<[Real; 9]>,
    pub solido: Vec<bool>,
    pub ux: Vec<Real>,
    pub uy: Vec<Real>,
    pub rho: Vec<Real>,
    pub viscosidade: Real,
    /// Força por volume (por exemplo, a diferença de pressão num canal).
    pub forca: [Real; 2],
    /// Velocidade de entrada à esquerda, com saída livre à direita. `None`: periódico em x.
    pub entrada: Option<Real>,
    /// Força do escoamento nos sólidos no último passo.
    pub arrasto: [Real; 2],
    /// Paredes curvas: (célula, direção que chega da parede) → distância à parede em fração da ligação.
    curva: std::collections::BTreeMap<(usize, usize), Real>,
}
#[inline(always)]
fn equilibrio(r: Real, u: Real, v: Real) -> [Real; 9] {
    let q = 1. - 1.5 * (u * u + v * v);
    let f = |w: Real, c: Real| { let c = 3. * c; w * r * (q + c + 0.5 * c * c) };
    let (a, b) = (1. / 9., 1. / 36.);
    [4. / 9. * r * q, f(a, u), f(a, v), f(a, -u), f(a, -v), f(b, u + v), f(b, v - u), f(b, -u - v), f(b, u - v)]
}
impl Vento {
    pub fn novo(nx: usize, ny: usize, viscosidade: Real, u: Real) -> Vento {
        let n = nx * ny;
        let f = vec![equilibrio(1., u, 0.); n];
        Vento {
            nx, ny, g: f.clone(), f, solido: vec![false; n], ux: vec![u; n], uy: vec![0.; n], rho: vec![1.; n], viscosidade,
            forca: [0.; 2], entrada: None, arrasto: [0.; 2], curva: Default::default(),
        }
    }
    /// Sólido de contorno qualquer: `dentro` diz se um ponto (em células) está no sólido.
    /// A parede fica onde o contorno está, e não em degraus de meia célula (Bouzidi et al., 2001).
    pub fn por_solido(&mut self, dentro: impl Fn(Real, Real) -> bool) {
        let (nx, ny) = (self.nx, self.ny);
        for j in 0..ny {
            for i in 0..nx {
                self.solido[j * nx + i] |= dentro(i as Real, j as Real);
            }
        }
        for j in 1..ny - 1 {
            for i in 1..nx - 1 {
                if self.solido[j * nx + i] {
                    continue;
                }
                for k in 1..9 {
                    let (x, y) = (i as Real, j as Real);
                    let (dx, dy) = (-DX[k] as Real, -DY[k] as Real);
                    if !dentro(x + dx, y + dy) {
                        continue;
                    }
                    let (mut a, mut b) = (0., 1.);
                    for _ in 0..40 {
                        let m = 0.5 * (a + b);
                        if dentro(x + dx * m, y + dy * m) { b = m } else { a = m }
                    }
                    self.curva.insert((j * nx + i, k), b.max(1e-3));
                }
            }
        }
    }
    pub fn passo(&mut self) {
        let (nx, ny) = (self.nx, self.ny);
        // dois tempos de relaxação com parâmetro 3/16: a parede fica exatamente a meio da célula
        let tp = 3. * self.viscosidade + 0.5;
        let tm = 3. / 16. / (tp - 0.5) + 0.5;
        let (ip, im) = (1. / tp, 1. / tm);
        let [fx, fy] = self.forca;
        for c in 0..nx * ny {
            if self.solido[c] {
                continue;
            }
            let f = self.f[c];
            let r: Real = f.iter().sum();
            let u = (f[1] - f[3] + f[5] - f[6] - f[7] + f[8] + 0.5 * fx) / r;
            let v = (f[2] - f[4] + f[5] + f[6] - f[7] - f[8] + 0.5 * fy) / r;
            (self.rho[c], self.ux[c], self.uy[c]) = (r, u, v);
            let e = equilibrio(r, u, v);
            let g = &mut self.g[c];
            g[0] = f[0] - (f[0] - e[0]) * ip;
            // direções aos pares: parte simétrica com um tempo, antissimétrica com outro
            for (k, o) in [(1, 3), (2, 4), (5, 7), (6, 8)] {
                let p = 0.5 * ((f[k] + f[o]) - (e[k] + e[o])) * ip;
                let m = 0.5 * ((f[k] - f[o]) - (e[k] - e[o])) * im;
                g[k] = f[k] - p - m;
                g[o] = f[o] - p + m;
            }
            if fx != 0. || fy != 0. {
                let s: [Real; 9] = std::array::from_fn(|k| {
                    let (cx, cy) = (DX[k] as Real, DY[k] as Real);
                    PESO[k] * (3. * ((cx - u) * fx + (cy - v) * fy) + 9. * (cx * u + cy * v) * (cx * fx + cy * fy))
                });
                for k in 0..9 {
                    let o = OPOSTO[k];
                    g[k] += (1. - 0.5 * ip) * 0.5 * (s[k] + s[o]) + (1. - 0.5 * im) * 0.5 * (s[k] - s[o]);
                }
            }
        }
        self.arrasto = [0.; 2];
        for j in 0..ny {
            for i in 0..nx {
                let c = j * nx + i;
                if self.solido[c] {
                    continue;
                }
                let dentro = i > 0 && j > 0 && i + 1 < nx && j + 1 < ny;
                for k in 0..9 {
                    let o = if dentro { (c as i64 - DY[k] * nx as i64 - DX[k]) as usize } else {
                        let x = (i as i64 - DX[k]).rem_euclid(nx as i64) as usize;
                        let y = (j as i64 - DY[k]).rem_euclid(ny as i64) as usize;
                        y * nx + x
                    };
                    if self.solido[o] {
                        // ressalto na parede: devolve o que saiu na direção contrária
                        let vai = self.g[c][OPOSTO[k]];
                        let volta = match self.curva.get(&(c, k)) {
                            None => vai,
                            Some(&q) if q < 0.5 => {
                                let tras = (c as i64 + DY[k] * nx as i64 + DX[k]) as usize;
                                let longe = if self.solido[tras] { vai } else { self.g[tras][OPOSTO[k]] };
                                2. * q * vai + (1. - 2. * q) * longe
                            }
                            Some(&q) => vai / (2. * q) + (2. * q - 1.) / (2. * q) * self.g[c][k],
                        };
                        self.f[c][k] = volta;
                        self.arrasto[0] -= (vai + volta) * DX[k] as Real;
                        self.arrasto[1] -= (vai + volta) * DY[k] as Real;
                    } else {
                        self.f[c][k] = self.g[o][k];
                    }
                }
            }
        }
        if let Some(u) = self.entrada {
            // densidade média da coluna: uma por célula deixava crescer um xadrez de ruído junto à entrada
            let livres = (0..ny).map(|j| j * nx + 1).filter(|&c| !self.solido[c]);
            let (s, n) = livres.fold((0., 0.), |(s, n), c| (s + self.rho[c], n + 1.));
            let r = s / n;
            for j in 0..ny {
                let (e, s) = (j * nx, j * nx + nx - 1);
                if !self.solido[e] {
                    self.f[e] = equilibrio(r, u, 0.);
                }
                if !self.solido[s] {
                    self.f[s] = self.f[s - 1];
                }
            }
        }
    }
}
