//! Cordas, tecidos e estruturas de barras: nós com massa ligados por fios que esticam, cedem e partem.
use crate::como_any;
use crate::dominio::*;
use crate::mat::*;
use crate::{Real, FIXO};

#[derive(Clone, Copy, Debug)]
pub struct Fio {
    pub a: usize,
    pub b: usize,
    pub l0: Real,
    /// Rigidez (N/m) e amortecimento (N·s/m).
    pub k: Real,
    pub c: Real,
    /// Uma corda puxa mas não empurra.
    pub so_puxa: bool,
    /// Força a que cede e fica com outro comprimento, e força a que parte.
    pub cede: Real,
    pub parte: Real,
    pub inteiro: bool,
    orig: Real,
}
/// Nó agarrado a um corpo rígido (ou ao mundo, com `FIXO`).
#[derive(Clone, Copy, Debug)]
pub struct Agarra {
    pub no: usize,
    pub corpo: usize,
    pub local: V3,
}
#[derive(Default)]
pub struct Malha {
    pub x: Vec<V3>,
    pub v: Vec<V3>,
    pub massa: Vec<Real>,
    pub fios: Vec<Fio>,
    pub tri: Vec<[usize; 3]>,
    pub agarra: Vec<Agarra>,
    pub gravidade: V3,
    /// Vento (m/s) e densidade do ar (kg/m³): empurra os triângulos.
    pub vento: V3,
    pub ar: Real,
    /// Travagem proporcional à massa, 1/s.
    pub amortece: Real,
    /// Altura do chão e atrito.
    pub chao: Option<(Real, Real)>,
    /// Parede em x: os nós não passam para lá dela.
    pub parede: Option<Real>,
    pub esferas: Vec<(V3, Real)>,
    /// Energia gasta a amolgar e impulso total dado pela parede.
    pub amolgar: Real,
    pub impulso_parede: Real,
    f: Vec<V3>,
    /// Força média em cada ponto agarrado no último passo.
    pub puxao: Vec<V3>,
    /// Força em cada corpo e a média do passo anterior.
    corpos: Vec<(V3, V3)>,
    media: Vec<(V3, V3)>,
    dt_max: Real,
}
impl Malha {
    pub fn nova(gravidade: Real) -> Malha { Malha { gravidade: v3(0., -gravidade, 0.), ..Default::default() } }
    pub fn no(&mut self, x: V3, massa: Real) -> usize {
        self.x.push(x);
        self.v.push(V3::ZERO);
        self.massa.push(massa);
        self.dt_max = 0.;
        self.x.len() - 1
    }
    pub fn fio(&mut self, a: usize, b: usize, k: Real, c: Real) -> usize {
        let l0 = (self.x[a] - self.x[b]).norma();
        self.fios.push(Fio { a, b, l0, k, c, so_puxa: false, cede: Real::INFINITY, parte: Real::INFINITY, inteiro: true, orig: l0 });
        self.dt_max = 0.;
        self.fios.len() - 1
    }
    pub fn agarrar(&mut self, no: usize, corpo: usize, local: V3) {
        self.agarra.push(Agarra { no, corpo, local });
        self.puxao.push(V3::ZERO);
    }
    /// Corda de `p` a `q` com comprimento total `l`. `ea`: rigidez à tração (N), `mu`: massa por metro.
    pub fn corda(&mut self, p: V3, q: V3, l: Real, n: usize, ea: Real, mu: Real) -> Vec<usize> {
        let l0 = l / n as Real;
        let nos: Vec<usize> = (0..=n).map(|i| self.no(p + (q - p) * (i as Real / n as Real), mu * l0 * if i == 0 || i == n { 0.5 } else { 1. })).collect();
        for w in nos.windows(2) {
            let k = ea / l0;
            let i = self.fio(w[0], w[1], k, 0.02 * (k * mu * l0).sqrt());
            let f = &mut self.fios[i];
            (f.l0, f.orig, f.so_puxa) = (l0, l0, true);
        }
        nos
    }
    /// Pano retangular de `n` por `m` quadrados. `e`: rigidez do tecido (N/m), `massa`: kg/m².
    pub fn pano(&mut self, o: V3, u: V3, w: V3, n: usize, m: usize, e: Real, massa: Real) -> Vec<Vec<usize>> {
        let (du, dw) = (u.norma() / n as Real, w.norma() / m as Real);
        let g: Vec<Vec<usize>> = (0..=m).map(|j| (0..=n).map(|i| {
            let borda = |k: usize, n: usize| if k == 0 || k == n { 0.5 } else { 1. };
            self.no(o + u * (i as Real / n as Real) + w * (j as Real / m as Real), massa * du * dw * borda(i, n) * borda(j, m))
        }).collect()).collect();
        let c = 0.05 * (e * massa * du * dw).sqrt();
        for j in 0..=m {
            for i in 0..=n {
                if i < n { self.fio(g[j][i], g[j][i + 1], e, c); }
                if j < m { self.fio(g[j][i], g[j + 1][i], e, c); }
                if i < n && j < m {
                    // o tecido torce com muito mais facilidade do que estica
                    self.fio(g[j][i], g[j + 1][i + 1], 0.1 * e, c);
                    self.fio(g[j][i + 1], g[j + 1][i], 0.1 * e, c);
                    self.tri.push([g[j][i], g[j + 1][i], g[j + 1][i + 1]]);
                    self.tri.push([g[j][i], g[j + 1][i + 1], g[j][i + 1]]);
                }
                // dobrar: ligações fracas de dois em dois
                if i + 2 <= n { self.fio(g[j][i], g[j][i + 2], 0.004 * e, 0.2 * c); }
                if j + 2 <= m { self.fio(g[j][i], g[j + 2][i], 0.004 * e, 0.2 * c); }
            }
        }
        g
    }
    /// Carro inteiro como estrutura que se esmaga: frente e traseira moles, habitáculo rijo.
    /// A força a que a frente cede está afinada para um carro de 1400 kg esmagar ~0,6 m a 56 km/h, como nos ensaios de choque.
    pub fn carro(v: Real) -> Malha {
        let mut s = Malha { gravidade: v3(0., -9.81, 0.), chao: Some((0., 0.6)), ..Default::default() };
        let (nx, ny, nz) = (15usize, 4usize, 5usize);
        let (dx, dz) = (4.4 / nx as Real, 1.76 / nz as Real);
        // altura do carro ao longo do comprimento: mala, tejadilho, para-brisas, capô
        let topo = |x: Real| -> Real {
            let p = [(-2.2, 0.95), (-1.5, 1.05), (-0.9, 1.42), (0.3, 1.45), (1.05, 1.0), (2.2, 0.78)];
            let i = p.windows(2).position(|w| x <= w[1].0 + 1e-9).unwrap_or(4);
            let t = ((x - p[i].0) / (p[i + 1].0 - p[i].0)).clamp(0., 1.);
            p[i].1 + (p[i + 1].1 - p[i].1) * t
        };
        let id = |i: usize, j: usize, k: usize| (i * (ny + 1) + j) * (nz + 1) + k;
        for i in 0..=nx {
            for j in 0..=ny {
                for k in 0..=nz {
                    let x = -2.2 + i as Real * dx;
                    let y = 0.3 + (topo(x) - 0.3) * j as Real / ny as Real;
                    let aperta = if j == ny { 0.86 } else { 1. };
                    // o motor pesa à frente, em baixo
                    let peso = if (1.0..1.9).contains(&x) && j < 3 { 2.6 } else if j > 2 { 0.5 } else { 1. };
                    s.no(v3(x, y, (-0.88 + k as Real * dz) * aperta), peso);
                }
            }
        }
        let total: Real = s.massa.iter().sum();
        s.massa.iter_mut().for_each(|m| *m *= 1400. / total);
        for i in 0..=nx {
            for j in 0..=ny {
                for k in 0..=nz {
                    for (a, b, c) in [(1, 0, 0), (0, 1, 0), (0, 0, 1), (1, 1, 0), (1, -1, 0), (1, 0, 1), (1, 0, -1), (0, 1, 1), (0, 1, -1)] {
                        let (p, q, r) = (i as i64 + a, j as i64 + b, k as i64 + c);
                        if p > nx as i64 || q < 0 || q > ny as i64 || r < 0 || r > nz as i64 {
                            continue;
                        }
                        let x = -2.2 + (i as Real + 0.5 * a as Real) * dx;
                        let rijo = if (-1.3..0.9).contains(&x) { 5. } else { 1. + 0.5 * ((1.6 - x.abs()) / 0.7).clamp(0., 1.) };
                        let n = s.fio(id(i, j, k), id(p as usize, q as usize, r as usize), 3e6 * rijo, 60. * rijo);
                        s.fios[n].cede = 4300. * rijo;
                    }
                }
            }
        }
        let mut face = |a: usize, b: usize, c: usize, d: usize| s.tri.extend([[a, b, c], [a, c, d]]);
        for i in 0..nx {
            for k in 0..nz {
                face(id(i, 0, k), id(i + 1, 0, k), id(i + 1, 0, k + 1), id(i, 0, k + 1));
                face(id(i, ny, k), id(i, ny, k + 1), id(i + 1, ny, k + 1), id(i + 1, ny, k));
            }
            for j in 0..ny {
                face(id(i, j, 0), id(i, j + 1, 0), id(i + 1, j + 1, 0), id(i + 1, j, 0));
                face(id(i, j, nz), id(i + 1, j, nz), id(i + 1, j + 1, nz), id(i, j + 1, nz));
            }
        }
        for j in 0..ny {
            for k in 0..nz {
                face(id(0, j, k), id(0, j, k + 1), id(0, j + 1, k + 1), id(0, j + 1, k));
                face(id(nx, j, k), id(nx, j + 1, k), id(nx, j + 1, k + 1), id(nx, j, k + 1));
            }
        }
        s.v.iter_mut().for_each(|x| *x = v3(v, 0., 0.));
        s
    }

    /// Passo máximo estável: a oscilação mais rápida que algum nó pode ter.
    fn limite(&self) -> Real {
        let mut s = vec![(0., 0.); self.x.len()];
        for f in &self.fios {
            for (i, o) in [(f.a, f.b), (f.b, f.a)] {
                let m = 1. / self.massa[i] + 1. / self.massa[o];
                s[i].0 += f.k * m;
                s[i].1 += f.c * m;
            }
        }
        // ω²h² + c·h < 4 com folga
        s.iter().map(|(k, c)| 1.2 / ((c * c + 4. * k).sqrt() + c)).fold(1e-3, Real::min)
    }
    fn forcas_nos(&mut self) {
        let g = self.gravidade;
        self.f.resize(self.x.len(), V3::ZERO);
        for ((f, m), v) in self.f.iter_mut().zip(&self.massa).zip(&self.v) {
            *f = (g - *v * self.amortece) * *m;
        }
        for s in &mut self.fios {
            if !s.inteiro {
                continue;
            }
            let d = self.x[s.b] - self.x[s.a];
            let l = d.norma();
            if l < 1e-12 || (s.so_puxa && l <= s.l0) {
                continue;
            }
            let n = d * (1. / l);
            let mut t = s.k * (l - s.l0);
            // esmagado até um terço já não há por onde ceder: fica maciço
            if t.abs() > s.cede && (t > 0. || s.l0 > 0.35 * s.orig) {
                let novo = l - s.cede * t.signum() / s.k;
                self.amolgar += s.cede * (novo - s.l0).abs();
                s.l0 = novo;
                t = s.cede * t.signum();
            }
            if t > s.parte {
                s.inteiro = false;
                continue;
            }
            t += s.c * (self.v[s.b] - self.v[s.a]).dot(n);
            if s.so_puxa {
                t = t.max(0.);
            }
            self.f[s.a] += n * t;
            self.f[s.b] -= n * t;
        }
        if self.ar > 0. {
            for t in &self.tri {
                let [a, b, c] = t.map(|i| self.x[i]);
                let n = (b - a).cruz(c - a) * 0.5; // área com direção
                let area = n.norma().max(1e-12);
                let rel = self.vento - (self.v[t[0]] + self.v[t[1]] + self.v[t[2]]) * (1. / 3.);
                let u = n * (1. / area);
                let un = rel.dot(u);
                // placa: pressão de través (coeficiente 1,2) e um pouco de atrito ao longo
                let f = (u * (1.2 * un * un.abs()) + (rel - u * un) * (0.02 * rel.norma())) * (0.5 * self.ar * area / 3.);
                t.iter().for_each(|i| self.f[*i] += f);
            }
        }
    }
    /// Avança com os pontos agarrados a irem de `de(k)` para `ate(k)`: (posição, velocidade).
    fn andar(&mut self, dt: Real, de: &[V3], ate: &[(V3, V3)]) {
        if self.dt_max == 0. {
            self.dt_max = self.limite();
        }
        let n = (dt / self.dt_max).ceil().max(1.) as usize;
        let h = dt / n as Real;
        let mut puxao = vec![V3::ZERO; self.agarra.len()];
        for k in 0..n {
            self.forcas_nos();
            for i in 0..self.x.len() {
                self.v[i] += self.f[i] * (h / self.massa[i]);
            }
            let s = (k + 1) as Real / n as Real;
            for (j, a) in self.agarra.iter().enumerate() {
                puxao[j] += self.f[a.no];
                self.v[a.no] = (de[j] + (ate[j].0 - de[j]) * s - self.x[a.no]) * (1. / h);
            }
            for i in 0..self.x.len() {
                let mut p = self.x[i] + self.v[i] * h;
                if let Some((y, mu)) = self.chao {
                    if p[1] < y {
                        p[1] = y;
                        let dv = (-self.v[i][1]).max(0.);
                        let t = v3(self.v[i][0], 0., self.v[i][2]);
                        self.v[i] = t * (1. - (mu * dv / t.norma().max(1e-300)).min(1.));
                    }
                }
                if let Some(x) = self.parede {
                    if p[0] > x && self.v[i][0] > 0. {
                        self.impulso_parede += self.massa[i] * self.v[i][0];
                        p[0] = x.max(self.x[i][0]);
                        self.v[i][0] = 0.;
                    }
                }
                for (c, r) in &self.esferas {
                    let d = p - *c;
                    if d.n2() < r * r {
                        let u = d.unit();
                        p = *c + u * *r;
                        let vn = self.v[i].dot(u).min(0.);
                        let t = self.v[i] - u * self.v[i].dot(u);
                        self.v[i] = t * (1. - (0.4 * -vn / t.norma().max(1e-300)).min(1.));
                    }
                }
                self.x[i] = p;
            }
        }
        self.puxao = puxao.into_iter().map(|f| f * (1. / n as Real)).collect();
    }
    /// Avança sozinha: os pontos agarrados ficam em `local`, no mundo.
    pub fn passo(&mut self, dt: Real) {
        let p: Vec<V3> = self.agarra.iter().map(|a| a.local).collect();
        let q: Vec<(V3, V3)> = p.iter().map(|p| (*p, V3::ZERO)).collect();
        self.andar(dt, &p, &q);
    }
    pub fn tensao(&self, i: usize) -> Real {
        let f = &self.fios[i];
        let t = f.k * ((self.x[f.a] - self.x[f.b]).norma() - f.l0);
        if !f.inteiro || (f.so_puxa && t < 0.) { 0. } else { t }
    }
    pub fn cinetica(&self) -> Real { self.v.iter().zip(&self.massa).map(|(v, m)| 0.5 * m * v.n2()).sum() }
    pub fn elastica(&self) -> Real { (0..self.fios.len()).map(|i| 0.5 * self.tensao(i).powi(2) / self.fios[i].k).sum() }
}
/// Dentro de um mundo, os nós agarrados seguem os corpos e puxam por eles.
impl Dominio for Malha {
    fn forcas(&self, _v: &Vista, f: &mut Forcas) {
        for (i, (r, t)) in self.corpos.iter().enumerate() {
            f.centro(i, *r);
            f.binario(i, *t);
        }
    }
    fn depende_da_velocidade(&self) -> bool { true }
    fn avancar(&mut self, a: &Vista, b: &Vista, dt: Real) {
        let de: Vec<V3> = self.agarra.iter().map(|g| a.ponto(g.corpo, g.local).0).collect();
        let ate: Vec<(V3, V3)> = self.agarra.iter().map(|g| { let p = b.ponto(g.corpo, g.local); (p.0, p.1) }).collect();
        self.andar(dt, &de, &ate);
        let mut soma = vec![(V3::ZERO, V3::ZERO); b.n()];
        for (g, f) in self.agarra.iter().zip(&self.puxao) {
            if g.corpo != FIXO {
                soma[g.corpo].0 += *f;
                soma[g.corpo].1 += b.ponto(g.corpo, g.local).2.cruz(*f);
            }
        }
        // a média do passo vale para o meio dele: leva-se até ao fim, senão o atraso dava energia ao cabo
        self.media.resize(b.n(), (V3::ZERO, V3::ZERO));
        self.corpos = soma.iter().zip(&self.media).map(|(n, a)| (n.0 + (n.0 - a.0) * 0.5, n.1 + (n.1 - a.1) * 0.5)).collect();
        self.media = soma;
    }
    fn gravar(&self) -> Vec<Real> {
        let mut s: Vec<Real> = self.x.iter().chain(&self.v).chain(&self.puxao).flat_map(|v| v.0).collect();
        s.extend(self.fios.iter().flat_map(|f| [f.l0, f.inteiro as u8 as Real]));
        s.extend([self.amolgar, self.impulso_parede]);
        s.extend(self.corpos.iter().chain(&self.media).flat_map(|(a, b)| [a[0], a[1], a[2], b[0], b[1], b[2]]));
        s
    }
    fn repor(&mut self, b: &[Real]) {
        let (n, m) = (self.x.len(), self.puxao.len());
        let v: Vec<V3> = b[..3 * (2 * n + m)].chunks_exact(3).map(V3::de).collect();
        self.x.copy_from_slice(&v[..n]);
        self.v.copy_from_slice(&v[n..2 * n]);
        self.puxao.copy_from_slice(&v[2 * n..]);
        let b = &b[3 * (2 * n + m)..];
        for (f, s) in self.fios.iter_mut().zip(b.chunks_exact(2)) {
            (f.l0, f.inteiro) = (s[0], s[1] > 0.);
        }
        let b = &b[2 * self.fios.len()..];
        (self.amolgar, self.impulso_parede) = (b[0], b[1]);
        self.corpos = b[2..].chunks_exact(6).map(|c| (V3::de(c), V3::de(&c[3..]))).collect();
        self.media = self.corpos.split_off(self.corpos.len() / 2);
    }
    como_any!();
}
