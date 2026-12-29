//! Quebra de sólidos. O corpo é dividido em células de Voronoi coladas por interfaces elásticas.
//! Num choque, resolve-se o equilíbrio elástico da rede com a força do contacto; partem as interfaces
//! em que a tensão passa a resistência do material, enquanto houver energia para abrir a fenda (Griffith).
use crate::colisao3::*;
use crate::d3::*;
use crate::linear::Lu;
use crate::mat::*;
use crate::Real;

#[derive(Clone, Copy, Debug)]
pub struct Material {
    pub densidade: Real,
    /// Módulo de Young (Pa) e coeficiente de Poisson.
    pub e: Real,
    pub nu: Real,
    /// Resistência à tração e ao corte (Pa).
    pub tracao: Real,
    pub corte: Real,
    /// Energia de fratura (J/m²).
    pub gc: Real,
}
impl Material {
    // Valores típicos de manual, à temperatura ambiente. Variam muito com o fabrico e os defeitos.
    pub const VIDRO: Material = Material { densidade: 2500., e: 70e9, nu: 0.22, tracao: 45e6, corte: 60e6, gc: 8. };
    pub const BETAO: Material = Material { densidade: 2400., e: 30e9, nu: 0.2, tracao: 3e6, corte: 6e6, gc: 100. };
    pub const MADEIRA: Material = Material { densidade: 600., e: 11e9, nu: 0.35, tracao: 50e6, corte: 8e6, gc: 500. };
    pub const ACO: Material = Material { densidade: 7850., e: 210e9, nu: 0.3, tracao: 400e6, corte: 240e6, gc: 1e5 };
}

/// Gerador determinístico (xorshift64*).
#[derive(Clone)]
pub struct Sorte(pub u64);
impl Sorte {
    pub fn u(&mut self) -> Real {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        (self.0.wrapping_mul(0x2545F4914F6CDD1D) >> 11) as Real / (1u64 << 53) as Real
    }
    /// Distribuição normal (média 0, desvio 1).
    pub fn normal(&mut self) -> Real { (-2. * ln(1. - self.u())).sqrt() * cos(2. * PI * self.u()) }
}

/// Poliedro em construção: polígonos com a etiqueta da célula vizinha.
type Poli = Vec<(Vec<V3>, usize)>;
/// Fica com a parte de `p` em que n·x ≤ d; a face nova leva a etiqueta `tag`.
fn cortar(p: &Poli, n: V3, d: Real, tag: usize) -> Poli {
    let mut r: Poli = vec![];
    let mut tampa: Vec<V3> = vec![];
    for (f, t) in p {
        let mut g = vec![];
        for i in 0..f.len() {
            let (a, b) = (f[i], f[(i + 1) % f.len()]);
            let (da, db) = (n.dot(a) - d, n.dot(b) - d);
            if da <= 0. {
                g.push(a);
            }
            if (da < 0. && db > 0.) || (da > 0. && db < 0.) {
                let c = a + (b - a) * (da / (da - db));
                g.push(c);
                tampa.push(c);
            }
        }
        if g.len() >= 3 {
            r.push((g, *t));
        }
    }
    if tampa.len() >= 3 {
        let c = tampa.iter().fold(V3::ZERO, |s, x| s + *x) * (1. / tampa.len() as Real);
        let u = n.perp();
        let v = n.cruz(u);
        tampa.sort_by(|a, b| {
            let g = |p: &V3| atan2((*p - c).dot(v), (*p - c).dot(u));
            g(a).total_cmp(&g(b))
        });
        tampa.dedup_by(|a, b| (*a - *b).n2() < 1e-20);
        if tampa.len() >= 3 {
            r.push((tampa, tag));
        }
    }
    r
}
fn em_convexo(p: &Poli) -> Convexo {
    let mut v: Vec<V3> = vec![];
    let mut faces = vec![];
    for (f, _) in p {
        let mut g: Vec<usize> = vec![];
        for x in f {
            let i = v.iter().position(|y| (*y - *x).n2() < 1e-18).unwrap_or_else(|| {
                v.push(*x);
                v.len() - 1
            });
            if g.last() != Some(&i) && g.first() != Some(&i) {
                g.push(i);
            }
        }
        if g.len() >= 3 {
            faces.push(g);
        }
    }
    Convexo::novo(v, faces)
}

/// Interface colada entre duas células.
#[derive(Clone, Debug)]
pub struct Ligacao {
    pub a: usize,
    pub b: usize,
    pub p: V3,
    pub n: V3,
    pub area: Real,
    /// Segundo momento de área médio e distância à fibra mais afastada.
    pub i: Real,
    pub c: Real,
    pub partida: bool,
}
#[derive(Clone, Debug)]
pub struct Celula {
    pub corpo: usize,
    pub forma: usize,
    /// Geometria no referencial da peça original.
    pub g: Convexo,
    pub cm: V3,
    pub massa: Real,
    pub inercia: M3,
}
/// Peça que se pode partir. As células começam todas no mesmo corpo rígido.
pub struct Quebravel {
    pub mat: Material,
    pub cel: Vec<Celula>,
    pub lig: Vec<Ligacao>,
    /// Onde está a origem da peça original no referencial de cada corpo.
    origem: Vec<(usize, V3)>,
    /// Energia já gasta a abrir fendas (J).
    pub energia: Real,
    /// Peça original e sítio para onde as células atuais foram feitas.
    inteira: Convexo,
    foco: Option<V3>,
}

/// Divide um convexo em `n` células de Voronoi. `foco`: sementes mais densas perto deste ponto.
pub fn voronoi(g: &Convexo, n: usize, foco: Option<V3>, sorte: &mut Sorte) -> (Vec<Convexo>, Vec<Ligacao>) {
    let (mut lo, mut hi) = (g.v[0], g.v[0]);
    for p in &g.v {
        for k in 0..3 {
            lo[k] = lo[k].min(p[k]);
            hi[k] = hi[k].max(p[k]);
        }
    }
    let dentro = |p: V3| g.faces.iter().zip(&g.normais).all(|(f, n)| n.dot(p - g.v[f[0]]) < 0.);
    let mut s: Vec<V3> = vec![];
    // placa: fendas em teia, com anéis cada vez mais largos à volta do choque
    let lados = hi - lo;
    let fino = (0..3).min_by(|&a, &b| lados[a].total_cmp(&lados[b])).unwrap();
    let (e1, e2) = ((fino + 1) % 3, (fino + 2) % 3);
    if let Some(f) = foco.filter(|_| lados[fino] < 0.1 * lados[e1].min(lados[e2])) {
        let (raios, rmax) = (9 + (sorte.u() * 5.) as usize, lados[e1].hypot(lados[e2]));
        let fase = sorte.u() * 6.28;
        let mut r = (1.5 * lados[fino]).max(0.018 * rmax);
        while r < rmax && s.len() < n {
            for k in 0..raios {
                let t = fase + (k as Real + 0.35 * (sorte.u() - 0.5)) * 2. * PI / raios as Real;
                let d = r * (1. + 0.3 * (sorte.u() - 0.5));
                let mut p = (lo + hi) * 0.5;
                p[e1] = f[e1] + d * cos(t);
                p[e2] = f[e2] + d * sen(t);
                if dentro(p) && s.len() < n {
                    s.push(p);
                }
            }
            r *= 1.75;
        }
    }
    while s.len() < n {
        let mut p = v3(lo[0] + (hi[0] - lo[0]) * sorte.u(), lo[1] + (hi[1] - lo[1]) * sorte.u(), lo[2] + (hi[2] - lo[2]) * sorte.u());
        if let Some(f) = foco {
            let k = sorte.u();
            p = f + (p - f) * k;
        }
        if dentro(p) {
            s.push(p);
        }
    }
    let cheio: Poli = g.faces.iter().map(|f| (f.iter().map(|&i| g.v[i]).collect(), usize::MAX)).collect();
    let (mut cel, mut lig) = (vec![], vec![]);
    for i in 0..n {
        let mut p = cheio.clone();
        for j in (0..n).filter(|&j| j != i) {
            let d = (s[j] - s[i]).unit();
            p = cortar(&p, d, d.dot((s[i] + s[j]) * 0.5), j);
        }
        for (f, t) in p.iter().filter(|x| x.1 != usize::MAX && x.1 > i) {
            let c0 = f[0];
            let nn = (s[*t] - s[i]).unit();
            let (mut area, mut c) = (0., V3::ZERO);
            for k in 1..f.len() - 1 {
                let a = (f[k] - c0).cruz(f[k + 1] - c0).norma() / 2.;
                area += a;
                c += (c0 + f[k] + f[k + 1]) * (a / 3.);
            }
            if area < 1e-12 {
                continue;
            }
            let c = c * (1. / area);
            // momento polar da área, triângulo a triângulo; metade é o momento médio de flexão
            let polar: Real = (1..f.len() - 1).map(|k| {
                let (a, b, e) = (c0 - c, f[k] - c, f[k + 1] - c);
                (b - a).cruz(e - a).norma() / 12. * (a.n2() + b.n2() + e.n2() + a.dot(b) + b.dot(e) + e.dot(a))
            }).sum();
            let fibra = f.iter().map(|x| (*x - c).norma()).fold(0., Real::max);
            lig.push(Ligacao { a: i, b: *t, p: c, n: nn, area, i: polar / 2., c: fibra, partida: false });
        }
        cel.push(em_convexo(&p));
    }
    (cel, lig)
}

/// Força aplicada numa célula: (célula, força, ponto), no referencial da peça.
pub type Carga = (usize, V3, V3);

impl Quebravel {
    /// Cria a peça no mundo como um só corpo rígido, pronta a partir.
    #[allow(clippy::too_many_arguments)]
    pub fn novo(m: &mut Mundo3, g: &Convexo, mat: Material, n: usize, foco: Option<V3>, sorte: &mut Sorte, x: V3, q: Quat) -> Quebravel {
        let (cs, lig) = voronoi(g, n, foco, sorte);
        let corpo = m.corpo(1., M3::ID, x, q, V3::ZERO, V3::ZERO);
        let mut cel = vec![];
        for g in cs {
            let (vol, cm, i) = g.massa();
            let i = i - (M3::ID * cm.n2() - M3::externo(cm, cm)) * vol; // em torno do próprio centro
            m.formas.push(Forma3::convexo(corpo, g.clone()));
            cel.push(Celula { corpo, forma: m.formas.len() - 1, g, cm, massa: vol * mat.densidade, inercia: i * mat.densidade });
        }
        let mut s = Quebravel { mat, cel, lig, origem: vec![(corpo, V3::ZERO)], energia: 0., inteira: g.clone(), foco };
        let todas: Vec<usize> = (0..s.cel.len()).collect();
        s.montar(m, corpo, &todas, x, q, V3::ZERO, V3::ZERO);
        s
    }
    pub fn corpos(&self) -> Vec<usize> { self.origem.iter().map(|o| o.0).collect() }
    /// Posição e rotação com que se desenha a célula `c` (geometria no referencial da peça original).
    pub fn pose(&self, m: &Mundo3, c: usize) -> (V3, Quat) {
        let b = self.cel[c].corpo;
        let q = m.quat(b);
        (m.pos(b) + q.mat().v(self.origem_de(b)), q)
    }
    /// Volta a dividir uma peça ainda inteira, com as fendas a nascer em `foco` (referencial da peça).
    /// A forma de fora, a massa e o movimento não mudam.
    fn refazer(&mut self, m: &mut Mundo3, foco: V3) {
        let corpo = self.origem[0].0;
        let (q, w) = (m.quat(corpo), m.omega(corpo));
        let o = self.origem[0].1;
        let r = q.mat();
        let (x0, v0) = (m.pos(corpo) + r.v(o), m.v[corpo] + r.v(w.cruz(o)));
        // o mesmo choque dá sempre as mesmas fendas; outro sítio dá outras
        let semente = foco.0.iter().fold(0x9E3779B97F4A7C15u64, |h, x| (h ^ ((x * 1e4).round() as i64 as u64)).wrapping_mul(0x100000001B3)) | 1;
        let mut sorte = Sorte(semente);
        (0..4).for_each(|_| { sorte.u(); });
        let (cs, lig) = voronoi(&self.inteira, self.cel.len(), Some(foco), &mut sorte);
        for (c, g) in self.cel.iter_mut().zip(cs) {
            let (vol, cm, i) = g.massa();
            let i = i - (M3::ID * cm.n2() - M3::externo(cm, cm)) * vol;
            *c = Celula { cm, massa: vol * self.mat.densidade, inercia: i * self.mat.densidade, g, ..*c };
        }
        self.lig = lig;
        self.foco = Some(foco);
        let todas: Vec<usize> = (0..self.cel.len()).collect();
        self.montar(m, corpo, &todas, x0, q, v0, w);
    }
    fn origem_de(&self, b: usize) -> V3 { self.origem.iter().find(|o| o.0 == b).unwrap().1 }

    /// Faz de `cs` um só corpo rígido. `x0`: posição da origem da peça; `v0`, `w`: movimento rígido nesse ponto (w no corpo).
    #[allow(clippy::too_many_arguments)]
    fn montar(&mut self, m: &mut Mundo3, b: usize, cs: &[usize], x0: V3, q: Quat, v0: V3, w: V3) {
        let massa: Real = cs.iter().map(|&c| self.cel[c].massa).sum();
        let cm = cs.iter().fold(V3::ZERO, |s, &c| s + self.cel[c].cm * self.cel[c].massa) * (1. / massa);
        let mut i = M3::ZERO;
        for &c in cs {
            let k = &self.cel[c];
            let d = k.cm - cm;
            i = i + k.inercia + (M3::ID * d.n2() - M3::externo(d, d)) * k.massa;
        }
        let r = q.mat();
        m.redefinir(b, massa, i, x0 + r.v(cm), q, v0 + r.v(w.cruz(cm)), w);
        self.origem.retain(|o| o.0 != b);
        self.origem.push((b, -cm));
        for &c in cs {
            self.cel[c].corpo = b;
            let mut g = self.cel[c].g.clone();
            g.v.iter_mut().for_each(|p| *p -= cm);
            let f = self.cel[c].forma;
            m.formas[f].corpo = b;
            m.formas[f].g = Geo3::Convexo(g);
        }
    }

    /// Grupos de células ainda ligadas entre si, dentro de `cs`.
    fn grupos(&self, cs: &[usize]) -> Vec<Vec<usize>> {
        let mut falta: Vec<usize> = cs.to_vec();
        let mut r = vec![];
        while let Some(c) = falta.pop() {
            let mut g = vec![c];
            let mut k = 0;
            while k < g.len() {
                for l in self.lig.iter().filter(|l| !l.partida) {
                    let o = if l.a == g[k] { l.b } else if l.b == g[k] { l.a } else { continue };
                    if let Some(i) = falta.iter().position(|&x| x == o) {
                        falta.swap_remove(i);
                        g.push(o);
                    }
                }
                k += 1;
            }
            g.sort();
            r.push(g);
        }
        r
    }

    /// Aproveitamento (tensão/resistência) de cada ligação de um grupo livre no espaço, sujeito a `cargas`.
    /// A aceleração do grupo entra como força de inércia, por isso a soma das forças é zero.
    pub fn tensoes(&self, g: &[usize], cargas: &[Carga]) -> Vec<(usize, Real)> {
        let massa: Real = g.iter().map(|&c| self.cel[c].massa).sum();
        let cm = g.iter().fold(V3::ZERO, |s, &c| s + self.cel[c].cm * self.cel[c].massa) * (1. / massa);
        let (mut f, mut t, mut inercia) = (V3::ZERO, V3::ZERO, M3::ZERO);
        for (c, fo, p) in cargas {
            if g.contains(c) {
                f += *fo;
                t += (*p - cm).cruz(*fo);
            }
        }
        for &c in g {
            let d = self.cel[c].cm - cm;
            inercia = inercia + self.cel[c].inercia + (M3::ID * d.n2() - M3::externo(d, d)) * self.cel[c].massa;
        }
        let (acel, alfa) = (f * (1. / massa), inercia.inv().v(t));
        let n = g.len() * 6;
        let lugar = |c: usize| g.iter().position(|&x| x == c);
        // escala: rotações em unidades de comprimento, para a matriz ficar equilibrada
        let esc = g.iter().map(|&c| (self.cel[c].cm - cm).norma()).fold(1e-6, Real::max);
        let mut k = vec![0.; n * n];
        let mut b = vec![0.; n];
        for (i, &c) in g.iter().enumerate() {
            let ce = &self.cel[c];
            let fi = (acel + alfa.cruz(ce.cm - cm)) * -ce.massa;
            let ti = ce.inercia.v(alfa) * -1.;
            for a in 0..3 {
                b[6 * i + a] += fi[a];
                b[6 * i + 3 + a] += ti[a] / esc;
            }
        }
        for (c, fo, p) in cargas {
            if let Some(i) = lugar(*c) {
                let ti = (*p - self.cel[*c].cm).cruz(*fo);
                for a in 0..3 {
                    b[6 * i + a] += fo[a];
                    b[6 * i + 3 + a] += ti[a] / esc;
                }
            }
        }
        // linhas de deformação de cada ligação: 3 de abertura e 3 de rotação
        let gm = self.mat.e / (2. * (1. + self.mat.nu));
        let mut linhas = vec![];
        for (il, l) in self.lig.iter().enumerate().filter(|x| !x.1.partida) {
            let (Some(i), Some(j)) = (lugar(l.a), lugar(l.b)) else { continue };
            let d = (self.cel[l.b].cm - self.cel[l.a].cm).norma();
            let u = l.n.perp();
            let v = l.n.cruz(u);
            let mut ls = [([0.; 12], 0.); 6];
            for (q, e) in [l.n, u, v].into_iter().enumerate() {
                let (ra, rb) = ((l.p - self.cel[l.a].cm).cruz(e), (l.p - self.cel[l.b].cm).cruz(e));
                for a in 0..3 {
                    ls[q].0[a] = -e[a];
                    ls[q].0[3 + a] = -ra[a] / esc;
                    ls[q].0[6 + a] = e[a];
                    ls[q].0[9 + a] = rb[a] / esc;
                    ls[3 + q].0[3 + a] = -e[a] / esc;
                    ls[3 + q].0[9 + a] = e[a] / esc;
                }
                ls[q].1 = if q == 0 { self.mat.e } else { gm } * l.area / d;
                ls[3 + q].1 = if q == 0 { 2. * gm } else { self.mat.e } * l.i / d;
            }
            for (x, r) in &ls {
                for a in 0..12 {
                    let ia = if a < 6 { 6 * i + a } else { 6 * j + a - 6 };
                    for c in 0..12 {
                        let ic = if c < 6 { 6 * i + c } else { 6 * j + c - 6 };
                        k[ia * n + ic] += r * x[a] * x[c];
                    }
                }
            }
            linhas.push((il, i, j, ls));
        }
        let Some(lu) = Lu::nova(k, n, 1e-10) else { return vec![] };
        let x = lu.resolver(&b);
        linhas.iter().map(|(il, i, j, ls)| {
            let l = &self.lig[*il];
            let r: Vec<Real> = ls.iter().map(|(c, r)| r * (0..6).map(|a| c[a] * x[6 * i + a] + c[6 + a] * x[6 * j + a]).sum::<Real>()).collect();
            // tração + flexão; corte + torção
            let s = r[0] / l.area + (r[4] * r[4] + r[5] * r[5]).sqrt() * l.c / l.i;
            let t = (r[1] * r[1] + r[2] * r[2]).sqrt() / l.area + r[3].abs() * l.c / (2. * l.i);
            (*il, (s / self.mat.tracao).max(t / self.mat.corte))
        }).collect()
    }

    /// Parte as ligações de um corpo que não aguentam as cargas. Devolve quantas partiram.
    pub fn partir(&mut self, corpo: usize, cargas: &[Carga], mut energia: Real) -> usize {
        let cs: Vec<usize> = (0..self.cel.len()).filter(|&c| self.cel[c].corpo == corpo).collect();
        let mut total = 0;
        loop {
            let mut maus: Vec<(usize, Real)> = vec![];
            for g in self.grupos(&cs) {
                if g.len() > 1 && cargas.iter().any(|c| g.contains(&c.0)) {
                    maus.extend(self.tensoes(&g, cargas).into_iter().filter(|x| x.1 > 1.));
                }
            }
            // primeiro as piores: cada rotura muda a distribuição das tensões
            maus.sort_by(|a, b| b.1.total_cmp(&a.1));
            let Some(&(_, pior)) = maus.first() else { break };
            let mut houve = false;
            for (l, x) in maus {
                let custo = self.mat.gc * self.lig[l].area;
                if x < 0.7 * pior || custo > energia {
                    break;
                }
                energia -= custo;
                self.energia += custo;
                self.lig[l].partida = true;
                total += 1;
                houve = true;
            }
            if !houve {
                break;
            }
        }
        total
    }

    /// Separa em corpos novos os grupos que ficaram soltos, com a velocidade que cada pedaço tinha.
    fn separar(&mut self, m: &mut Mundo3, corpo: usize) {
        let cs: Vec<usize> = (0..self.cel.len()).filter(|&c| self.cel[c].corpo == corpo).collect();
        let mut gs = self.grupos(&cs);
        if gs.len() < 2 {
            return;
        }
        gs.sort_by_key(|g| std::cmp::Reverse(g.len()));
        let (q, w) = (m.quat(corpo), m.omega(corpo));
        let r = q.mat();
        let o = self.origem_de(corpo);
        let (x0, v0) = (m.pos(corpo) + r.v(o), m.v[corpo] + r.v(w.cruz(o)));
        for (k, g) in gs.iter().enumerate() {
            let b = if k == 0 { corpo } else { m.corpo(1., M3::ID, V3::ZERO, q, V3::ZERO, V3::ZERO) };
            self.montar(m, b, g, x0, q, v0, w);
        }
    }
}

/// Duração de um choque de Hertz entre um corpo de massa efetiva `m` e raio de contacto `r`, à velocidade `v`.
pub fn duracao_hertz(m: Real, r: Real, e: Real, v: Real) -> Real { 2.87 * pot(m * m / (r * e * e * v.max(1e-6)), 0.2) }

/// Avança o mundo um passo; se algum choque partir uma peça, repete o passo com ela já partida,
/// para o projétil não perder a velocidade toda contra um corpo que afinal cedeu.
/// `raio`: raio de contacto típico (m), que fixa a duração do choque.
pub fn passo_com_fratura(m: &mut Mundo3, pecas: &mut [Quebravel], h: Real, raio: Real) -> Result<usize, String> { fraturar(m, pecas, h, raio, 0) }
fn fraturar(m: &mut Mundo3, pecas: &mut [Quebravel], h: Real, raio: Real, nivel: u32) -> Result<usize, String> {
    let mut total = 0;
    for _ in 0..12 {
        let ini = m.gravar();
        if let Err(e) = m.passo(h) {
            // um caco pequeno a rodar depressa demais para este passo: divide-se em dois
            if nivel >= 6 {
                return Err(e);
            }
            m.repor(&ini);
            return Ok(total + fraturar(m, pecas, h / 2., raio, nivel + 1)? + fraturar(m, pecas, h / 2., raio, nivel + 1)?);
        }
        let mut partiu: Vec<(usize, usize)> = vec![];
        let mut refeita = false;
        let p = Poses::de(&ini.q);
        for (ip, peca) in pecas.iter_mut().enumerate() {
            for corpo in peca.corpos() {
                let mut cargas: Vec<Carga> = vec![];
                let mut energia = 0.;
                for c in m.contactos.iter().filter(|c| c.a == corpo || c.b == corpo) {
                    let sinal = if c.a == corpo { -1. } else { 1. };
                    let (n, _, x) = c.geo(p.x[c.a], &p.r[c.a], p.x[c.b], &p.r[c.b]);
                    let t = n.perp();
                    let imp = (n * (c.d1[0] + c.d2[0]) + t * (c.d1[1] + c.d2[1]) + n.cruz(t) * (c.d1[2] + c.d2[2])) * sinal;
                    if imp.n2() == 0. {
                        continue;
                    }
                    let vel = |b: usize| ini.v[b] + p.r[b].v(m.inversa(b).v(ini.pi[b])).cruz(x - p.x[b]);
                    let vn = (vel(c.a) - vel(c.b)).dot(n).max(0.);
                    let (ma, mb) = (m.massa[c.a], m.massa[c.b]);
                    let me = if ma.is_infinite() { mb } else if mb.is_infinite() { ma } else { ma * mb / (ma + mb) };
                    // apoio (sem velocidade): a força é a do passo; choque: a de um impulso curto
                    let dt = if vn > 0.05 { duracao_hertz(me, raio, peca.mat.e, vn).min(h) } else { h };
                    let pico = if dt < h { PI / 2. } else { 1. };
                    energia += 0.5 * imp.norma() * vn;
                    let f = if c.a == corpo { c.fa } else { c.fb };
                    let Some(ic) = peca.cel.iter().position(|k| k.forma == f) else { continue };
                    let o = peca.origem_de(corpo);
                    cargas.push((ic, p.r[corpo].tv(imp * (pico / dt)), p.local(corpo, x) - o));
                }
                // o choque foi longe de onde as células nasceram: repete-se com as fendas a sair do sítio certo
                let novo = cargas.iter().max_by(|a, b| a.1.n2().total_cmp(&b.1.n2())).map(|c| c.2);
                if let (Some(f), true) = (novo, energia > 0. && peca.lig.iter().all(|l| !l.partida)) {
                    if peca.foco.map_or(true, |o| (o - f).norma() > 0.02) {
                        m.repor(&ini);
                        peca.refazer(m, f);
                        refeita = true;
                        break;
                    }
                }
                if energia > 0. && peca.partir(corpo, &cargas, energia) > 0 {
                    partiu.push((ip, corpo));
                }
            }
        }
        if refeita {
            continue;
        }
        if partiu.is_empty() {
            return Ok(total);
        }
        total += partiu.len();
        m.repor(&ini);
        for (ip, corpo) in partiu {
            pecas[ip].separar(m, corpo);
        }
    }
    m.passo_seguro(h, 0)?;
    Ok(total)
}
