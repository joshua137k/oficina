//! Malhas de triângulos fixas (terrenos, cenários): árvore de caixas, raio e contactos de um só lado.
//! O lado de fora é o da normal (sentido anti-horário). Um mundo sem malhas não passa por aqui.
use crate::colisao3::*;
use crate::mat::*;
use crate::Real;

#[derive(Clone)]
struct No {
    lo: V3,
    hi: V3,
    /// Folha: [início, quantos] em `ordem`. Ramo: o filho esquerdo é o nó seguinte e `a` é o direito.
    a: usize,
    n: usize,
}
#[derive(Clone)]
pub struct Malha3 {
    /// Forma que dá o corpo, o atrito, o ressalto e o grupo. Não entra na deteção normal.
    pub forma: usize,
    pub v: Vec<V3>,
    pub tri: Vec<[usize; 3]>,
    normais: Vec<V3>,
    ordem: Vec<usize>,
    nos: Vec<No>,
}

impl Malha3 {
    /// Os vértices estão no referencial do corpo. Triângulos sem área são ignorados.
    pub fn nova(forma: usize, v: Vec<V3>, tri: Vec<[usize; 3]>) -> Malha3 {
        let area = |t: &[usize; 3]| (v[t[1]] - v[t[0]]).cruz(v[t[2]] - v[t[0]]);
        let tri: Vec<[usize; 3]> = tri.into_iter().filter(|t| area(t).n2() > 1e-20).collect();
        let normais = tri.iter().map(|t| area(t).unit()).collect();
        let mut m = Malha3 { forma, ordem: (0..tri.len()).collect(), v, tri, normais, nos: vec![] };
        if !m.tri.is_empty() {
            m.dividir(0, m.tri.len());
        }
        m
    }
    fn centro(&self, t: usize) -> V3 { self.tri[t].iter().fold(V3::ZERO, |s, &i| s + self.v[i]) * (1. / 3.) }
    fn dividir(&mut self, de: usize, ate: usize) {
        let (mut lo, mut hi) = (v3(1e300, 1e300, 1e300), v3(-1e300, -1e300, -1e300));
        for &t in &self.ordem[de..ate] {
            for &i in &self.tri[t] {
                for k in 0..3 {
                    lo[k] = lo[k].min(self.v[i][k]);
                    hi[k] = hi[k].max(self.v[i][k]);
                }
            }
        }
        let eu = self.nos.len();
        self.nos.push(No { lo, hi, a: de, n: ate - de });
        if ate - de <= 4 {
            return;
        }
        let d = hi - lo;
        let k = if d[0] >= d[1] && d[0] >= d[2] { 0 } else if d[1] >= d[2] { 1 } else { 2 };
        let mut parte: Vec<(Real, usize)> = self.ordem[de..ate].iter().map(|&t| (self.centro(t)[k], t)).collect();
        parte.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        for (i, p) in parte.iter().enumerate() {
            self.ordem[de + i] = p.1;
        }
        let meio = (de + ate) / 2;
        self.dividir(de, meio);
        let direito = self.nos.len();
        self.dividir(meio, ate);
        (self.nos[eu].a, self.nos[eu].n) = (direito, 0);
    }
    /// Chama `f` com cada triângulo cuja caixa pode tocar em [lo, hi] (no referencial do corpo).
    pub fn na_caixa(&self, lo: V3, hi: V3, f: &mut dyn FnMut(usize)) {
        let mut pilha = if self.nos.is_empty() { vec![] } else { vec![0] };
        while let Some(i) = pilha.pop() {
            let no = &self.nos[i];
            if (0..3).any(|k| no.lo[k] > hi[k] || no.hi[k] < lo[k]) {
                continue;
            }
            if no.n > 0 {
                self.ordem[no.a..no.a + no.n].iter().for_each(|&t| f(t));
            } else {
                pilha.extend([no.a, i + 1]);
            }
        }
    }
    /// Primeiro triângulo ao longo do raio, dos dois lados: (distância, normal virada para a origem).
    pub fn raio(&self, o: V3, d: V3, max: Real) -> Option<(Real, V3)> {
        let mut melhor: Option<(Real, V3)> = None;
        let mut lim = max;
        let mut pilha = if self.nos.is_empty() { vec![] } else { vec![0] };
        while let Some(i) = pilha.pop() {
            let no = &self.nos[i];
            let (mut t0, mut t1): (Real, Real) = (0., lim);
            for k in 0..3 {
                if d[k].abs() < 1e-300 {
                    if o[k] < no.lo[k] || o[k] > no.hi[k] {
                        t1 = -1.;
                    }
                    continue;
                }
                let (a, b) = ((no.lo[k] - o[k]) / d[k], (no.hi[k] - o[k]) / d[k]);
                t0 = t0.max(a.min(b));
                t1 = t1.min(a.max(b));
            }
            if t0 > t1 {
                continue;
            }
            if no.n == 0 {
                pilha.extend([no.a, i + 1]);
                continue;
            }
            for &t in &self.ordem[no.a..no.a + no.n] {
                let [a, b, c] = self.tri[t].map(|i| self.v[i]);
                let (e1, e2) = (b - a, c - a);
                let p = d.cruz(e2);
                let det = e1.dot(p);
                if det.abs() < 1e-300 {
                    continue;
                }
                let s = o - a;
                let u = s.dot(p) / det;
                let q = s.cruz(e1);
                let w = d.dot(q) / det;
                let x = e2.dot(q) / det;
                if u >= 0. && w >= 0. && u + w <= 1. && x >= 0. && x < lim {
                    lim = x;
                    let n = self.normais[t];
                    melhor = Some((x, if n.dot(d) > 0. { -n } else { n }));
                }
            }
        }
        melhor
    }
    /// Entre `de` e `ate` entra-se por alguma face? Então `ate` está do outro lado de um sólido.
    fn ha_face_pelo_meio(&self, de: V3, ate: V3) -> bool {
        let d = ate - de;
        let (mut lo, mut hi) = (de, de);
        for k in 0..3 {
            lo[k] = lo[k].min(ate[k]);
            hi[k] = hi[k].max(ate[k]);
        }
        let mut ha = false;
        self.na_caixa(lo, hi, &mut |t| {
            let n = self.normais[t];
            let avanco = n.dot(d);
            // as faces por onde se sai não contam
            if ha || avanco >= 0. {
                return;
            }
            let k = self.tri[t].map(|i| self.v[i]);
            let fracao = n.dot(k[0] - de) / avanco;
            if fracao > 1e-9 && fracao <= 1. + 1e-6 {
                let p = de + d * fracao;
                ha = (0..3).all(|j| n.cruz((k[(j + 1) % 3] - k[j]).unit()).dot(p - k[j]) >= -1e-9);
            }
        });
        ha
    }
    /// Contactos com uma forma móvel, do lado de fora da malha.
    pub fn contactos(&self, formas: &[Forma3], pm: &Pose, fb: usize, pb: &Pose, margem: Real, saida: &mut Vec<Contacto3>) {
        let (sa, sb) = (&formas[self.forma], &formas[fb]);
        // a forma no referencial da malha
        let l = Pose { x: pm.r.tv(pb.x - pm.x), r: pm.r.t() * pb.r };
        let (lo, hi) = sb.caixa_mundo(l.x, &l.r);
        let m = v3(margem, margem, margem);
        // abaixo da superfície por mais do que isto, já é o outro lado
        let grossura = 0.25 + 0.5 * (hi - lo).norma();
        let centro = (lo + hi) * 0.5;
        let mut poe = |la: V3, no_b: V3, normal: Normal3, rb: Real, id: usize| {
            let c = Contacto3 {
                fa: self.forma, fb, a: sa.corpo, b: sb.corpo, la, lb: l.r.tv(no_b - l.x), normal, ra: 0., rb, mu: (sa.atrito * sb.atrito).sqrt(),
                e: sa.ressalto.max(sb.ressalto), rol: sa.rolamento + sb.rolamento, id: (self.forma as u32, fb as u32, id as u32), d1: V3::ZERO, d2: V3::ZERO, r1: V3::ZERO, r2: V3::ZERO,
            };
            saida.push(c);
        };
        // pontos de contacto por triângulo; dos convexos ficam só os 4 melhores de cada direção
        let mut planos: Vec<(V3, V3, V3, Real, usize)> = vec![];
        self.na_caixa(lo - m, hi + m, &mut |t| {
            let k = self.tri[t].map(|i| self.v[i]);
            let n = self.normais[t];
            let dentro = |p: V3, folga: Real| (0..3).all(|j| n.cruz((k[(j + 1) % 3] - k[j]).unit()).dot(p - k[j]) >= -folga);
            // o corpo está atrás desta face: se houver outra pelo meio, é a de trás de um chão ou de uma parede
            let atras = n.dot(centro - k[0]) < 0.;
            let tapado = |q: V3| atras && self.ha_face_pelo_meio(centro, q);
            let segmento = |p1: V3, p2: V3, r: Real, planos: &mut Vec<(V3, V3, V3, Real, usize)>, poe: &mut dyn FnMut(V3, V3, Normal3, Real, usize)| {
                let mut faces = 0;
                for (i, p) in [p1, p2].into_iter().enumerate().take(if p1 == p2 { 1 } else { 2 }) {
                    let d = n.dot(p - k[0]);
                    if dentro(p, 1e-9) && d - r <= margem && d > -grossura && !tapado(p - n * d) {
                        planos.push((p - n * d, p, n, d - r, t * 32 + i));
                        faces += 1;
                    }
                }
                if faces > 0 {
                    return;
                }
                // arestas e vértices: só quando tocam mesmo, para não haver tropeções entre triângulos planos
                let mut m = (Real::INFINITY, V3::ZERO, V3::ZERO, 0);
                for j in 0..3 {
                    let (a, b) = (k[j], k[(j + 1) % 3]);
                    let (s, u) = segmentos(p1, p2, a, b);
                    let (x, y) = (p1 + (p2 - p1) * s, a + (b - a) * u);
                    if (x - y).norma() < m.0 {
                        m = ((x - y).norma(), y, x, j);
                    }
                }
                if m.0 > 1e-9 && m.0 <= r && (m.2 - m.1).dot(n) > 0.05 * m.0 {
                    poe(m.1, m.2, Normal3::Pontos, r, t * 32 + 4 + m.3);
                }
            };
            match &sb.g {
                Geo3::Esfera { c, r } => { let c = l.x + l.r.v(*c); segmento(c, c, *r, &mut planos, &mut poe) }
                Geo3::Capsula { a, b, r } => segmento(l.x + l.r.v(*a), l.x + l.r.v(*b), *r, &mut planos, &mut poe),
                Geo3::Convexo(c) => {
                    let ln = l.r.tv(n);
                    let base = n.dot(l.x - k[0]);
                    let fundo = c.v.iter().map(|p| ln.dot(*p)).fold(Real::INFINITY, Real::min) + base;
                    if fundo > margem || fundo < -grossura {
                        return;
                    }
                    let f = (0..c.faces.len()).min_by(|&x, &y| c.normais[x].dot(ln).total_cmp(&c.normais[y].dot(ln))).unwrap();
                    // recorta a face da peça pelos lados do triângulo
                    let mut pol: Vec<V3> = c.faces[f].iter().map(|&i| l.x + l.r.v(c.v[i])).collect();
                    for j in 0..3 {
                        let lado = n.cruz(k[(j + 1) % 3] - k[j]);
                        let mut novo = vec![];
                        for i in 0..pol.len() {
                            let (p, q) = (pol[i], pol[(i + 1) % pol.len()]);
                            let (dp, dq) = (lado.dot(p - k[j]), lado.dot(q - k[j]));
                            if dp >= 0. {
                                novo.push(p);
                            }
                            if (dp > 0. && dq < 0.) || (dp < 0. && dq > 0.) {
                                novo.push(p + (q - p) * (dp / (dp - dq)));
                            }
                        }
                        pol = novo;
                    }
                    for (i, p) in pol.into_iter().enumerate() {
                        let d = n.dot(p - k[0]);
                        if d <= margem && d > -grossura && !tapado(p - n * d) {
                            planos.push((p - n * d, p, n, d, t * 32 + 8 + i.min(23)));
                        }
                    }
                }
            }
        });
        let raio = match &sb.g { Geo3::Esfera { r, .. } | Geo3::Capsula { r, .. } => *r, _ => 0. };
        // junta os triângulos com a mesma normal e guarda os pontos que seguram a peça
        while let Some(&(_, _, n, _, _)) = planos.first() {
            let (mut g, resto): (Vec<_>, Vec<_>) = planos.into_iter().partition(|p| p.2.dot(n) > 0.9999);
            planos = resto;
            if g.len() > 4 {
                let p0 = (0..g.len()).min_by(|&a, &b| g[a].3.total_cmp(&g[b].3)).unwrap();
                let melhor = |f: &dyn Fn(V3) -> Real| (0..g.len()).max_by(|&a, &b| f(g[a].1).total_cmp(&f(g[b].1))).unwrap();
                let x0 = g[p0].1;
                let p1 = melhor(&|p| (p - x0).n2());
                let x1 = g[p1].1;
                let area = |p: V3| (x1 - x0).cruz(p - x0).dot(n);
                let mut fica = vec![p0, p1, melhor(&area), melhor(&|p| -area(p))];
                fica.sort();
                fica.dedup();
                g = fica.into_iter().map(|i| g[i]).collect();
            }
            for (la, p, n, _, id) in g {
                poe(la, p, Normal3::FaceA(n), raio, id);
            }
        }
    }
}
