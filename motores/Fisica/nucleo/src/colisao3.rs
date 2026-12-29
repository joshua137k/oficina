//! Colisão 3D entre esferas, cápsulas e sólidos convexos.
use crate::mat::*;
use crate::Real;

#[derive(Clone, Debug)]
pub enum Geo3 {
    Esfera { c: V3, r: Real },
    Capsula { a: V3, b: V3, r: Real },
    Convexo(Convexo),
}
/// Poliedro convexo: vértices e faces (índices em sentido anti-horário visto de fora).
#[derive(Clone, Debug)]
pub struct Convexo {
    pub v: Vec<V3>,
    pub faces: Vec<Vec<usize>>,
    pub normais: Vec<V3>,
    pub arestas: Vec<(usize, usize)>,
}
impl Convexo {
    pub fn novo(v: Vec<V3>, faces: Vec<Vec<usize>>) -> Convexo {
        let normais = faces.iter().map(|f| {
            // Newell: aguenta faces com muitos vértices
            let mut n = V3::ZERO;
            for i in 0..f.len() {
                n += v[f[i]].cruz(v[f[(i + 1) % f.len()]]);
            }
            n.unit()
        }).collect();
        let mut arestas = vec![];
        for f in &faces {
            for i in 0..f.len() {
                let (a, b) = (f[i], f[(i + 1) % f.len()]);
                if !arestas.contains(&(a.min(b), a.max(b))) {
                    arestas.push((a.min(b), a.max(b)));
                }
            }
        }
        Convexo { v, faces, normais, arestas }
    }
    pub fn caixa(h: V3) -> Convexo {
        let v = (0..8).map(|i| v3(if i & 1 > 0 { h[0] } else { -h[0] }, if i & 2 > 0 { h[1] } else { -h[1] }, if i & 4 > 0 { h[2] } else { -h[2] })).collect();
        Self::novo(v, vec![vec![0, 4, 6, 2], vec![1, 3, 7, 5], vec![0, 1, 5, 4], vec![2, 6, 7, 3], vec![0, 2, 3, 1], vec![4, 5, 7, 6]])
    }
    /// Prisma regular de `n` lados ao longo de z (aproxima um cilindro).
    pub fn cilindro(r: Real, meia: Real, n: usize) -> Convexo {
        let mut v = vec![];
        for z in [-meia, meia] {
            v.extend((0..n).map(|i| { let a = 2. * PI * i as Real / n as Real; v3(r * cos(a), r * sen(a), z) }));
        }
        let mut faces = vec![(0..n).rev().collect::<Vec<_>>(), (n..2 * n).collect()];
        faces.extend((0..n).map(|i| vec![i, (i + 1) % n, n + (i + 1) % n, n + i]));
        Self::novo(v, faces)
    }
    /// Volume, centroide e tensor de inércia (densidade 1) em torno da origem.
    pub fn massa(&self) -> (Real, V3, M3) {
        let (mut vol, mut c) = (0., V3::ZERO);
        let mut s = M3::ZERO; // ∫ x xᵀ
        for f in &self.faces {
            for i in 1..f.len() - 1 {
                let t = [self.v[f[0]], self.v[f[i]], self.v[f[i + 1]]];
                let d = t[0].dot(t[1].cruz(t[2]));
                let soma = t[0] + t[1] + t[2];
                vol += d / 6.;
                c += soma * (d / 24.);
                s = s + (M3::externo(soma, soma) + M3::externo(t[0], t[0]) + M3::externo(t[1], t[1]) + M3::externo(t[2], t[2])) * (d / 120.);
            }
        }
        (vol, c * (1. / vol), M3::ID * s.traco() - s)
    }
}

#[derive(Clone, Debug)]
pub struct Forma3 {
    pub corpo: usize,
    pub g: Geo3,
    pub atrito: Real,
    pub ressalto: Real,
    /// Resistência ao rolamento: distância (m) a que o apoio avança em relação ao centro. Soma-se à da outra forma.
    pub rolamento: Real,
    pub grupo: u32,
    pub mascara: u32,
    pub sensor: bool,
}
impl Forma3 {
    pub fn nova(corpo: usize, g: Geo3) -> Forma3 {
        Forma3 { corpo, g, atrito: 0.5, ressalto: 0., rolamento: 0., grupo: 1, mascara: u32::MAX, sensor: false }
    }
    pub fn esfera(corpo: usize, r: Real) -> Forma3 { Self::nova(corpo, Geo3::Esfera { c: V3::ZERO, r }) }
    pub fn capsula(corpo: usize, a: V3, b: V3, r: Real) -> Forma3 { Self::nova(corpo, Geo3::Capsula { a, b, r }) }
    pub fn caixa(corpo: usize, h: V3) -> Forma3 { Self::nova(corpo, Geo3::Convexo(Convexo::caixa(h))) }
    pub fn convexo(corpo: usize, c: Convexo) -> Forma3 { Self::nova(corpo, Geo3::Convexo(c)) }
    pub fn atrito(mut self, m: Real) -> Forma3 {
        self.atrito = m;
        self
    }
    pub fn ressalto(mut self, e: Real) -> Forma3 {
        self.ressalto = e;
        self
    }
    pub fn rolamento(mut self, b: Real) -> Forma3 {
        self.rolamento = b;
        self
    }
    /// Volume, centroide e inércia com densidade 1, em torno da origem do corpo.
    pub fn massa(&self) -> (Real, V3, M3) {
        let steiner = |m: Real, c: V3| (M3::ID * c.n2() - M3::externo(c, c)) * m;
        match &self.g {
            Geo3::Esfera { c, r } => {
                let m = 4. / 3. * PI * r * r * r;
                (m, *c, M3::ID * (0.4 * m * r * r) + steiner(m, *c))
            }
            Geo3::Capsula { a, b, r } => {
                let (d, c) = (*b - *a, (*a + *b) * 0.5);
                let l = d.norma();
                let e = d.unit();
                let (mc, ms) = (PI * r * r * l, 4. / 3. * PI * r * r * r);
                let ax = mc * r * r / 2. + 0.4 * ms * r * r;
                // as duas meias esferas juntas: ao meio da cápsula mais o deslocamento do centroide
                let tr = mc * (l * l / 12. + r * r / 4.) + ms * (0.4 * r * r + l * l / 4. + 3. * l * r / 8.);
                (mc + ms, c, M3::ID * tr + M3::externo(e, e) * (ax - tr) + steiner(mc + ms, c))
            }
            Geo3::Convexo(k) => k.massa(),
        }
    }
    /// Maior distância de um ponto da forma à origem do corpo.
    pub fn alcance(&self) -> Real {
        match &self.g {
            Geo3::Esfera { c, r } => c.norma() + r,
            Geo3::Capsula { a, b, r } => a.norma().max(b.norma()) + r,
            Geo3::Convexo(k) => k.v.iter().map(|p| p.norma()).fold(0., Real::max),
        }
    }
    pub fn caixa_mundo(&self, x: V3, r: &M3) -> (V3, V3) {
        let (mut lo, mut hi) = (v3(1e300, 1e300, 1e300), v3(-1e300, -1e300, -1e300));
        let mut p = |v: V3, raio: Real| {
            let w = x + r.v(v);
            for k in 0..3 {
                lo[k] = lo[k].min(w[k] - raio);
                hi[k] = hi[k].max(w[k] + raio);
            }
        };
        match &self.g {
            Geo3::Esfera { c, r } => p(*c, *r),
            Geo3::Capsula { a, b, r } => {
                p(*a, *r);
                p(*b, *r);
            }
            Geo3::Convexo(k) => k.v.iter().for_each(|v| p(*v, 0.)),
        }
        (lo, hi)
    }
}

/// Contacto entre duas formas. A normal vai de A para B.
#[derive(Clone, Copy, Debug)]
pub struct Contacto3 {
    pub fa: usize,
    pub fb: usize,
    pub a: usize,
    pub b: usize,
    /// Pontos no centro do arredondamento, no referencial de cada corpo.
    pub la: V3,
    pub lb: V3,
    pub normal: Normal3,
    pub ra: Real,
    pub rb: Real,
    pub mu: Real,
    pub e: Real,
    pub rol: Real,
    pub id: (u32, u32, u32),
    /// Impulsos (normal, tangente 1, tangente 2) das fases 1 e 2.
    pub d1: V3,
    pub d2: V3,
    /// Binários de rolamento e de pião, em impulso, das duas fases.
    pub r1: V3,
    pub r2: V3,
}
#[derive(Clone, Copy, Debug)]
pub enum Normal3 {
    FaceA(V3),
    FaceB(V3),
    Pontos,
    /// Perpendicular a uma aresta de cada corpo (direções locais).
    Arestas(V3, V3),
}
impl Contacto3 {
    /// (normal, folga, ponto) com os corpos em (xa, Ra) e (xb, Rb).
    pub fn geo(&self, xa: V3, ra: &M3, xb: V3, rb: &M3) -> (V3, Real, V3) {
        let (pa, pb) = (xa + ra.v(self.la), xb + rb.v(self.lb));
        let d = pb - pa;
        let n = match self.normal {
            Normal3::FaceA(n) => ra.v(n),
            Normal3::FaceB(n) => -rb.v(n),
            Normal3::Pontos => if d.n2() > 1e-300 { d.unit() } else { V3::Y },
            Normal3::Arestas(u, v) => ra.v(u).cruz(rb.v(v)).unit(),
        };
        let p = if let Normal3::FaceB(_) = self.normal { pa + n * self.ra } else { pb - n * self.rb };
        (n, n.dot(d) - self.ra - self.rb, p)
    }
}

/// Pontos mais próximos entre dois segmentos: frações (s, t).
pub fn segmentos(p1: V3, q1: V3, p2: V3, q2: V3) -> (Real, Real) {
    let (d1, d2, r) = (q1 - p1, q2 - p2, p1 - p2);
    let (a, e, f) = (d1.n2(), d2.n2(), d2.dot(r));
    if a <= 1e-300 {
        return (0., if e <= 1e-300 { 0. } else { (f / e).clamp(0., 1.) });
    }
    let c = d1.dot(r);
    if e <= 1e-300 {
        return ((-c / a).clamp(0., 1.), 0.);
    }
    let b = d1.dot(d2);
    let det = a * e - b * b;
    let mut s = if det > 1e-12 * a * e { ((b * f - c * e) / det).clamp(0., 1.) } else { 0. };
    let mut t = (b * s + f) / e;
    if t < 0. {
        t = 0.;
        s = (-c / a).clamp(0., 1.);
    } else if t > 1. {
        t = 1.;
        s = ((b - c) / a).clamp(0., 1.);
    }
    (s, t)
}

/// Convexo em coordenadas do mundo.
pub struct Mundial {
    v: Vec<V3>,
    n: Vec<V3>,
}
/// Vértices e normais no mundo de cada forma, feitos uma vez por deteção em vez de uma vez por par.
#[derive(Default)]
pub struct Mundiais(Vec<Option<Mundial>>);
impl Mundiais {
    pub fn para(n: usize) -> Mundiais { Mundiais((0..n).map(|_| None).collect()) }
    fn por(&mut self, i: usize, f: &Forma3, p: &Pose) {
        if self.0.len() <= i {
            self.0.resize_with(i + 1, || None);
        }
        if let (None, Geo3::Convexo(k)) = (&self.0[i], &f.g) {
            self.0[i] = Some(mundial(k, p.x, &p.r));
        }
    }
}
fn mundial(k: &Convexo, x: V3, r: &M3) -> Mundial {
    Mundial { v: k.v.iter().map(|&p| x + r.v(p)).collect(), n: k.normais.iter().map(|&n| r.v(n)).collect() }
}
/// Ponto do poliedro mais próximo de `p`. Dentro: (face, distância negativa).
fn ponto_convexo(k: &Convexo, w: &Mundial, p: V3) -> (V3, Real, Option<usize>) {
    let mut melhor = (Real::NEG_INFINITY, 0);
    for (i, f) in k.faces.iter().enumerate() {
        let d = w.n[i].dot(p - w.v[f[0]]);
        if d > melhor.0 {
            melhor = (d, i);
        }
    }
    if melhor.0 <= 1e-12 {
        return (p - w.n[melhor.1] * melhor.0, melhor.0, Some(melhor.1));
    }
    let mut r = (V3::ZERO, Real::INFINITY, None);
    for (i, f) in k.faces.iter().enumerate() {
        let d = w.n[i].dot(p - w.v[f[0]]);
        if d <= 0. {
            continue;
        }
        let q = p - w.n[i] * d;
        let dentro = (0..f.len()).all(|j| {
            let (a, b) = (w.v[f[j]], w.v[f[(j + 1) % f.len()]]);
            w.n[i].cruz(b - a).dot(q - a) >= 0.
        });
        if dentro && d < r.1 {
            r = (q, d, Some(i));
        }
        if !dentro {
            for j in 0..f.len() {
                let (a, b) = (w.v[f[j]], w.v[f[(j + 1) % f.len()]]);
                let t = ((p - a).dot(b - a) / (b - a).n2()).clamp(0., 1.);
                let q = a + (b - a) * t;
                let d = (p - q).norma();
                if d < r.1 {
                    r = (q, d, None);
                }
            }
        }
    }
    r
}

pub struct Pose {
    pub x: V3,
    pub r: M3,
}
impl Pose {
    fn local(&self, p: V3) -> V3 { self.r.tv(p - self.x) }
}

/// Junta a `saida` os contactos entre duas formas com folga até `margem`.
pub fn colidir3(formas: &[Forma3], fa: usize, fb: usize, pa: &Pose, pb: &Pose, margem: Real, saida: &mut Vec<Contacto3>) {
    colidir3_com(formas, fa, fb, pa, pb, margem, saida, &mut Mundiais::default())
}
/// O mesmo, com os vértices no mundo guardados entre pares. As poses de cada forma não podem mudar enquanto se usa.
#[allow(clippy::too_many_arguments)]
pub fn colidir3_com(formas: &[Forma3], fa: usize, fb: usize, pa: &Pose, pb: &Pose, margem: Real, saida: &mut Vec<Contacto3>, mundo: &mut Mundiais) {
    mundo.por(fa, &formas[fa], pa);
    mundo.por(fb, &formas[fb], pb);
    let mundo = &*mundo;
    let (sa, sb) = (&formas[fa], &formas[fb]);
    let mut junta = |a: V3, b: V3, ra: Real, rb: Real, normal: Normal3, id: u32| {
        let c = Contacto3 {
            fa, fb, a: sa.corpo, b: sb.corpo, la: pa.local(a), lb: pb.local(b), normal, ra, rb,
            mu: (sa.atrito * sb.atrito).sqrt(), e: sa.ressalto.max(sb.ressalto), id: (fa as u32, fb as u32, id), d1: V3::ZERO, d2: V3::ZERO,
            rol: sa.rolamento + sb.rolamento, r1: V3::ZERO, r2: V3::ZERO,
        };
        if c.geo(pa.x, &pa.r, pb.x, &pb.r).1 <= margem {
            saida.push(c);
        }
    };
    // esferas e cápsulas são segmentos com raio
    let seg = |g: &Geo3, p: &Pose| match g {
        Geo3::Esfera { c, r } => Some((p.x + p.r.v(*c), p.x + p.r.v(*c), *r)),
        Geo3::Capsula { a, b, r } => Some((p.x + p.r.v(*a), p.x + p.r.v(*b), *r)),
        Geo3::Convexo(_) => None,
    };
    match (seg(&sa.g, pa), seg(&sb.g, pb)) {
        (Some((a1, a2, ra)), Some((b1, b2, rb))) => {
            let (da, db) = (a2 - a1, b2 - b1);
            // cápsulas paralelas: dois apoios em vez de um, para não balançarem
            if da.n2() > 0. && db.n2() > 0. && da.cruz(db).n2() < 1e-4 * da.n2() * db.n2() {
                let t = |p: V3| (p - a1).dot(da) / da.n2();
                let (t1, t2) = (t(b1).clamp(0., 1.), t(b2).clamp(0., 1.));
                if (t1 - t2).abs() > 1e-3 {
                    for (k, t) in [(0, t1), (1, t2)] {
                        let p = a1 + da * t;
                        let s = ((p - b1).dot(db) / db.n2()).clamp(0., 1.);
                        junta(p, b1 + db * s, ra, rb, Normal3::Pontos, 1 + k);
                    }
                    return;
                }
            }
            let (s, t) = segmentos(a1, a2, b1, b2);
            junta(a1 + da * s, b1 + db * t, ra, rb, Normal3::Pontos, 0);
        }
        (sega, segb) => {
            let (Geo3::Convexo(k), Some((p1, p2, r)), trocado) = (match (&sa.g, &sb.g) {
                (Geo3::Convexo(_), Geo3::Convexo(_)) => {
                    convexos(sa, sb, pa, pb, (mundo.0[fa].as_ref().unwrap(), mundo.0[fb].as_ref().unwrap()), margem, &mut |a, b, n, id| junta(a, b, 0., 0., n, id));
                    return;
                }
                (g @ Geo3::Convexo(_), _) => (g, segb, false),
                (_, g) => (g, sega, true),
            }) else { return };
            let pose = if trocado { pb } else { pa };
            let w = mundo.0[if trocado { fb } else { fa }].as_ref().unwrap();
            let mut poe = |no_k: V3, no_s: V3, normal: Option<V3>, id: u32| {
                let nl = normal.map(|n| pose.r.tv(n));
                if trocado {
                    junta(no_s, no_k, r, 0., nl.map_or(Normal3::Pontos, Normal3::FaceB), id)
                } else {
                    junta(no_k, no_s, 0., r, nl.map_or(Normal3::Pontos, Normal3::FaceA), id)
                }
            };
            let pontas = if p1 == p2 { vec![p1] } else { vec![p1, p2] };
            let mut perto = Real::INFINITY;
            for (i, p) in pontas.iter().enumerate() {
                let (q, d, face) = ponto_convexo(k, w, *p);
                perto = perto.min(d);
                poe(q, *p, face.map(|f| w.n[f]), 1 + i as u32);
            }
            // o meio da cápsula pode tocar numa aresta antes das pontas
            if pontas.len() == 2 {
                let mut m = (Real::INFINITY, V3::ZERO, V3::ZERO, 0);
                for (i, &(a, b)) in k.arestas.iter().enumerate() {
                    let (s, t) = segmentos(p1, p2, w.v[a], w.v[b]);
                    let (x, y) = (p1 + (p2 - p1) * s, w.v[a] + (w.v[b] - w.v[a]) * t);
                    let d = (x - y).norma();
                    if s > 0.01 && s < 0.99 && d < m.0 {
                        m = (d, y, x, i);
                    }
                }
                if m.0 > 1e-9 && m.0 < perto - 1e-6 {
                    poe(m.1, m.2, None, 16 + m.3 as u32);
                }
            }
        }
    }
}

/// Teste dos eixos separadores com recorte da face incidente. `junta(ponto de A, ponto de B, normal, id)`.
fn convexos(sa: &Forma3, sb: &Forma3, pa: &Pose, pb: &Pose, (wa, wb): (&Mundial, &Mundial), margem: Real, junta: &mut dyn FnMut(V3, V3, Normal3, u32)) {
    let (Geo3::Convexo(ka), Geo3::Convexo(kb)) = (&sa.g, &sb.g) else { return };
    let face = |k: &Convexo, w: &Mundial, o: &Mundial| {
        let mut m = (Real::NEG_INFINITY, 0);
        for (i, f) in k.faces.iter().enumerate() {
            let base = w.n[i].dot(w.v[f[0]]);
            let s = o.v.iter().map(|p| w.n[i].dot(*p)).fold(Real::INFINITY, Real::min) - base;
            if s > m.0 {
                m = (s, i);
            }
        }
        m
    };
    let (s1, i1) = face(ka, wa, wb);
    if s1 > margem {
        return;
    }
    let (s2, i2) = face(kb, wb, wa);
    if s2 > margem {
        return;
    }
    let centro = pb.x - pa.x;
    let mut ar = (Real::NEG_INFINITY, 0, 0, V3::ZERO);
    let dbs: Vec<(V3, Real)> = kb.arestas.iter().map(|&(b1, b2)| { let d = wb.v[b2] - wb.v[b1]; (d, d.n2()) }).collect();
    for (i, &(a1, a2)) in ka.arestas.iter().enumerate() {
        let da = wa.v[a2] - wa.v[a1];
        let da2 = da.n2();
        for (j, &(b1, _)) in kb.arestas.iter().enumerate() {
            let (db, db2) = dbs[j];
            let c = da.cruz(db);
            if c.n2() < 1e-6 * da2 * db2 {
                continue;
            }
            // quase todos os pares caem aqui, sem raiz quadrada: a mesma pergunta de baixo, com folga a mais
            {
                let c = if c.dot(centro) < 0. { -c } else { c };
                let folga = 4e-9 * (1. + da2) * (1. + db2);
                let (x, y) = (c.dot(wa.v[a1]) + folga, c.dot(wb.v[b1]) - folga);
                if wa.v.iter().any(|p| c.dot(*p) > x) || wb.v.iter().any(|p| c.dot(*p) < y) {
                    continue;
                }
            }
            let mut n = c.unit();
            if n.dot(centro) < 0. {
                n = -n;
            }
            let ma = n.dot(wa.v[a1]);
            // só interessa se a aresta for mesmo o extremo de A nesta direção
            if wa.v.iter().any(|p| n.dot(*p) > ma + 1e-9) {
                continue;
            }
            let mb = n.dot(wb.v[b1]);
            if wb.v.iter().any(|p| n.dot(*p) < mb - 1e-9) {
                continue;
            }
            if mb - ma > ar.0 {
                ar = (mb - ma, i, j, n);
            }
        }
    }
    let sf = s1.max(s2);
    if ar.0 > margem {
        return;
    }
    // aresta com aresta só quando é claramente melhor do que uma face
    if ar.0 > sf + 1e-4 + 0.02 * sf.abs() {
        let ((a1, a2), (b1, b2)) = (ka.arestas[ar.1], kb.arestas[ar.2]);
        let (s, t) = segmentos(wa.v[a1], wa.v[a2], wb.v[b1], wb.v[b2]);
        let (da, db) = (wa.v[a2] - wa.v[a1], wb.v[b2] - wb.v[b1]);
        let (u, v) = (pa.r.tv(da.unit()), pb.r.tv(db.unit()));
        let u = if da.cruz(db).dot(ar.3) < 0. { -u } else { u };
        junta(wa.v[a1] + da * s, wb.v[b1] + db * t, Normal3::Arestas(u, v), 1 << 30 | (ar.1 as u32) << 12 | ar.2 as u32);
        return;
    }
    let usa_b = s2 > s1 + 1e-4 + 0.02 * s1.abs();
    let (kr, wr, ki, wi, ir, pr) = if usa_b { (kb, wb, ka, wa, i2, pb) } else { (ka, wa, kb, wb, i1, pa) };
    let n = wr.n[ir];
    let inc = (0..ki.faces.len()).min_by(|&x, &y| wi.n[x].dot(n).total_cmp(&wi.n[y].dot(n))).unwrap();
    let fr = &kr.faces[ir];
    let mut pol: Vec<(V3, u32)> = ki.faces[inc].iter().enumerate().map(|(i, &v)| (wi.v[v], i as u32)).collect();
    let mut novo = Vec::with_capacity(12);
    for j in 0..fr.len() {
        let (a, b) = (wr.v[fr[j]], wr.v[fr[(j + 1) % fr.len()]]);
        let lado = n.cruz(b - a);
        novo.clear();
        for i in 0..pol.len() {
            let ((p, ip), (q, _)) = (pol[i], pol[(i + 1) % pol.len()]);
            let (dp, dq) = (lado.dot(p - a), lado.dot(q - a));
            if dp >= 0. {
                novo.push((p, ip));
            }
            if (dp > 0. && dq < 0.) || (dp < 0. && dq > 0.) {
                novo.push((p + (q - p) * (dp / (dp - dq)), 32 + (ip & 31) + 32 * j as u32));
            }
        }
        std::mem::swap(&mut pol, &mut novo);
        if pol.is_empty() {
            break;
        }
    }
    let base = wr.v[fr[0]];
    let mut pts: Vec<(V3, Real, u32)> = pol.iter().map(|&(p, id)| (p, n.dot(p - base), id)).filter(|x| x.1 <= margem).collect();
    if pts.is_empty() {
        // canto fora da face: ponto mais próximo entre as duas peças
        let mut m = (Real::INFINITY, V3::ZERO, V3::ZERO, 0);
        for (i, &(a1, a2)) in ka.arestas.iter().enumerate() {
            for (j, &(b1, b2)) in kb.arestas.iter().enumerate() {
                let (s, t) = segmentos(wa.v[a1], wa.v[a2], wb.v[b1], wb.v[b2]);
                let (x, y) = (wa.v[a1] + (wa.v[a2] - wa.v[a1]) * s, wb.v[b1] + (wb.v[b2] - wb.v[b1]) * t);
                if (x - y).norma() < m.0 {
                    m = ((x - y).norma(), x, y, (i as u32) << 12 | j as u32);
                }
            }
        }
        if m.0 > 1e-9 {
            junta(m.1, m.2, Normal3::Pontos, 3 << 30 | m.3);
        }
        return;
    }
    // ficar com 4 pontos: o mais fundo, o mais longe dele, e os que dão mais área de cada lado
    if pts.len() > 4 {
        let mut fica = vec![(0..pts.len()).min_by(|&a, &b| pts[a].1.total_cmp(&pts[b].1)).unwrap()];
        let p0 = pts[fica[0]].0;
        let melhor = |f: &dyn Fn(V3) -> Real| (0..pts.len()).max_by(|&a, &b| f(pts[a].0).total_cmp(&f(pts[b].0))).unwrap();
        fica.push(melhor(&|p| (p - p0).n2()));
        let p1 = pts[fica[1]].0;
        let area = |p: V3| (p1 - p0).cruz(p - p0).dot(n);
        fica.push(melhor(&area));
        fica.push(melhor(&|p| -area(p)));
        fica.sort();
        fica.dedup();
        pts = fica.iter().map(|&i| pts[i]).collect();
    }
    let nl = pr.r.tv(n);
    let cod = (usa_b as u32) << 28 | (ir as u32) << 20;
    for (p, d, id) in pts {
        let q = p - n * d;
        if usa_b { junta(p, q, Normal3::FaceB(nl), cod | id) } else { junta(q, p, Normal3::FaceA(nl), cod | id) }
    }
}
