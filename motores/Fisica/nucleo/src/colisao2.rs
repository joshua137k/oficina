//! Colisão 2D: círculos, cápsulas e polígonos convexos. Um polígono arredondado cobre os três casos:
//! 1 vértice + raio = círculo, 2 vértices + raio = cápsula, 3 ou mais = polígono.
use crate::mat::*;
use crate::Real;

pub type P2 = [Real; 2];
pub(crate) fn sub(a: P2, b: P2) -> P2 { [a[0] - b[0], a[1] - b[1]] }
pub(crate) fn som(a: P2, b: P2) -> P2 { [a[0] + b[0], a[1] + b[1]] }
pub(crate) fn dot(a: P2, b: P2) -> Real { a[0] * b[0] + a[1] * b[1] }
pub(crate) fn esc(a: P2, k: Real) -> P2 { [a[0] * k, a[1] * k] }

#[derive(Clone, Debug)]
pub struct Forma2 {
    pub corpo: usize,
    /// Vértices no referencial do corpo, em sentido anti-horário.
    pub v: Vec<P2>,
    pub raio: Real,
    pub atrito: Real,
    pub ressalto: Real,
    /// Só colidem formas em que `grupo & máscara` dos dois lados é diferente de zero.
    pub grupo: u32,
    pub mascara: u32,
    /// Deteta toques mas não empurra.
    pub sensor: bool,
}

impl Forma2 {
    pub fn poligono(corpo: usize, v: Vec<P2>) -> Forma2 {
        Forma2 { corpo, v, raio: 0., atrito: 0.5, ressalto: 0., grupo: 1, mascara: u32::MAX, sensor: false }
    }
    pub fn caixa(corpo: usize, hx: Real, hy: Real) -> Forma2 {
        Self::poligono(corpo, vec![[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]])
    }
    pub fn circulo(corpo: usize, r: Real) -> Forma2 {
        Forma2 { raio: r, ..Self::poligono(corpo, vec![[0., 0.]]) }
    }
    pub fn capsula(corpo: usize, a: P2, b: P2, r: Real) -> Forma2 {
        Forma2 { raio: r, ..Self::poligono(corpo, vec![a, b]) }
    }
    pub fn atrito(mut self, m: Real) -> Forma2 {
        self.atrito = m;
        self
    }
    pub fn ressalto(mut self, e: Real) -> Forma2 {
        self.ressalto = e;
        self
    }
    pub fn grupos(mut self, g: u32, m: u32) -> Forma2 {
        self.grupo = g;
        self.mascara = m;
        self
    }
    /// Vértices no referencial do mundo.
    pub fn mundo(&self, q: &[Real]) -> Vec<P2> {
        let i = 3 * self.corpo;
        let (s, c) = (sen(q[i + 2]), cos(q[i + 2]));
        self.v.iter().map(|p| [q[i] + c * p[0] - s * p[1], q[i + 1] + s * p[0] + c * p[1]]).collect()
    }
    /// Área, momento de inércia (por unidade de densidade) em torno da origem do corpo, e centroide.
    pub fn massa(&self) -> (Real, Real, P2) {
        let (r, n) = (self.raio, self.v.len());
        let disco = PI * r * r;
        if n == 1 {
            return (disco, disco * (r * r / 2. + dot(self.v[0], self.v[0])), self.v[0]);
        }
        if n == 2 {
            let (d, c) = (sub(self.v[1], self.v[0]), esc(som(self.v[0], self.v[1]), 0.5));
            let l = dot(d, d).sqrt();
            let ret = 2. * r * l;
            // semicírculos: o centro de massa fica a 4r/3π da base
            let k = 4. * r / (3. * PI);
            let i = ret * (l * l + 4. * r * r) / 12. + disco * (r * r / 2. - k * k + (l / 2. + k) * (l / 2. + k));
            return (ret + disco, i + (ret + disco) * dot(c, c), c);
        }
        let (mut a, mut i, mut c) = (0., 0., [0., 0.]);
        for k in 0..n {
            let (p, s) = (self.v[k], self.v[(k + 1) % n]);
            let w = cz(p, s) / 2.;
            a += w;
            c = som(c, esc(som(p, s), w / 3.));
            i += w * (dot(p, p) + dot(p, s) + dot(s, s)) / 6.;
        }
        (a, i, esc(c, 1. / a))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Normal {
    /// Perpendicular a uma face do corpo A (vetor no referencial de A).
    FaceA(P2),
    FaceB(P2),
    /// Pela linha entre os dois pontos (vértices e círculos).
    Pontos,
}

#[derive(Clone, Copy, Debug)]
pub struct Contacto2 {
    /// Índices das formas e dos corpos.
    pub fa: usize,
    pub fb: usize,
    pub a: usize,
    pub b: usize,
    pub la: P2,
    pub lb: P2,
    pub normal: Normal,
    pub ra: Real,
    pub rb: Real,
    pub mu: Real,
    pub e: Real,
    /// Identifica o mesmo contacto de um passo para o outro.
    pub id: (u32, u32, u32),
    /// Impulsos acumulados (normal, tangente) da fase 1 e da fase 2.
    pub d1: P2,
    pub d2: P2,
}

impl Contacto2 {
    /// Normal (de A para B), folga e ponto de contacto na posição `q`.
    pub fn geo(&self, q: &[Real]) -> (P2, Real, P2) {
        let (i, j) = (3 * self.a, 3 * self.b);
        let pa = som([q[i], q[i + 1]], rodar2(q[i + 2], self.la));
        let pb = som([q[j], q[j + 1]], rodar2(q[j + 2], self.lb));
        let d = sub(pb, pa);
        let n = match self.normal {
            Normal::FaceA(n) => rodar2(q[i + 2], n),
            Normal::FaceB(n) => esc(rodar2(q[j + 2], n), -1.),
            Normal::Pontos => {
                let l = dot(d, d).sqrt();
                if l > 1e-300 { esc(d, 1. / l) } else { [0., 1.] }
            }
        };
        // o ponto incidente é o do corpo que não tem a face
        let p = match self.normal {
            Normal::FaceB(_) => som(pa, esc(n, self.ra)),
            _ => sub(pb, esc(n, self.rb)),
        };
        (n, dot(n, d) - self.ra - self.rb, p)
    }
}

fn local(q: &[Real], c: usize, p: P2) -> P2 {
    rodar2(-q[3 * c + 2], sub(p, [q[3 * c], q[3 * c + 1]]))
}
fn normal_face(v: &[P2], i: usize) -> P2 {
    let d = sub(v[(i + 1) % v.len()], v[i]);
    let l = dot(d, d).sqrt();
    [d[1] / l, -d[0] / l]
}
/// Face de `a` com maior separação em relação a `b`.
fn separacao(a: &[P2], b: &[P2]) -> (Real, usize) {
    let mut m = (Real::NEG_INFINITY, 0);
    for i in 0..a.len() {
        let n = normal_face(a, i);
        let s = b.iter().map(|&p| dot(n, sub(p, a[i]))).fold(Real::INFINITY, Real::min);
        if s > m.0 {
            m = (s, i);
        }
    }
    m
}
/// Fração 0..1 do ponto do segmento mais próximo de `p`.
fn fracao(a: P2, b: P2, p: P2) -> Real {
    let d = sub(b, a);
    (dot(sub(p, a), d) / dot(d, d)).clamp(0., 1.)
}

/// Junta a `saida` os contactos entre duas formas com folga até `margem`.
pub fn colidir(formas: &[Forma2], fa: usize, fb: usize, q: &[Real], margem: Real, saida: &mut Vec<Contacto2>) {
    let (sa, sb) = (&formas[fa], &formas[fb]);
    let (va, vb) = (sa.mundo(q), sb.mundo(q));
    let r = sa.raio + sb.raio;
    let mut junta = |pa: P2, pb: P2, normal: Normal, id: u32| {
        let c = Contacto2 {
            fa,
            fb,
            a: sa.corpo,
            b: sb.corpo,
            la: local(q, sa.corpo, pa),
            lb: local(q, sb.corpo, pb),
            normal,
            ra: sa.raio,
            rb: sb.raio,
            mu: (sa.atrito * sb.atrito).sqrt(),
            e: sa.ressalto.max(sb.ressalto),
            id: (fa as u32, fb as u32, id),
            d1: [0.; 2],
            d2: [0.; 2],
        };
        if c.geo(q).1 <= margem {
            saida.push(c);
        }
    };
    if va.len() == 1 && vb.len() == 1 {
        junta(va[0], vb[0], Normal::Pontos, 0);
        return;
    }
    // um dos lados é um círculo
    if va.len() == 1 || vb.len() == 1 {
        let trocado = va.len() == 1;
        let (p, v, corpo) = if trocado { (va[0], &vb, sb.corpo) } else { (vb[0], &va, sa.corpo) };
        let (s, i) = separacao(v, &[p]);
        if s > r + margem {
            return;
        }
        let j = (i + 1) % v.len();
        let t = fracao(v[i], v[j], p);
        let c = som(v[i], esc(sub(v[j], v[i]), t));
        let (normal, id) = if s > 1e-12 && (t == 0. || t == 1.) {
            (Normal::Pontos, if t == 0. { i } else { j } as u32)
        } else {
            let n = rodar2(-q[3 * corpo + 2], normal_face(v, i));
            (if trocado { Normal::FaceB(n) } else { Normal::FaceA(n) }, 100 + i as u32)
        };
        if trocado { junta(p, c, normal, id) } else { junta(c, p, normal, id) }
        return;
    }
    let ((s1, i1), (s2, i2)) = (separacao(&va, &vb), separacao(&vb, &va));
    if s1.max(s2) > r + margem {
        return;
    }
    // preferir a face de A quando empatam, para o contacto não saltar entre passos
    let usa_b = s2 > s1 + 1e-4 * (s1.abs() + r + 1e-3);
    let (rf, inc, i, s, corpo_ref) = if usa_b { (&vb, &va, i2, s2, sb.corpo) } else { (&va, &vb, i1, s1, sa.corpo) };
    let n = normal_face(rf, i);
    let (r1, r2) = (rf[i], rf[(i + 1) % rf.len()]);
    let k = (0..inc.len())
        .min_by(|&x, &y| dot(normal_face(inc, x), n).total_cmp(&dot(normal_face(inc, y), n)))
        .unwrap();
    let (c1, c2) = (inc[k], inc[(k + 1) % inc.len()]);
    let base_id = ((usa_b as u32) << 20) | ((i as u32) << 12) | ((k as u32) << 4);
    // separados e canto com canto: a normal é a linha entre os cantos, não a da face
    if s > 1e-9 {
        let mut melhor = (Real::INFINITY, r1, c1, false);
        for (a, b, p, p_incidente) in [(r1, r2, c1, true), (r1, r2, c2, true), (c1, c2, r1, false), (c1, c2, r2, false)] {
            let t = fracao(a, b, p);
            let x = som(a, esc(sub(b, a), t));
            let d2 = dot(sub(p, x), sub(p, x));
            if d2 < melhor.0 * (1. - 1e-9) {
                let canto = t == 0. || t == 1.;
                melhor = if p_incidente { (d2, x, p, canto) } else { (d2, p, x, canto) };
            }
        }
        if melhor.3 {
            let (pr, pi) = (melhor.1, melhor.2);
            if usa_b { junta(pi, pr, Normal::Pontos, base_id | 15) } else { junta(pr, pi, Normal::Pontos, base_id | 15) }
            return;
        }
    }
    // recortar a aresta incidente pelos lados da face de referência
    let l = dot(sub(r2, r1), sub(r2, r1)).sqrt();
    let t = esc(sub(r2, r1), 1. / l);
    let (x1, x2) = (dot(sub(c1, r1), t), dot(sub(c2, r1), t));
    let nl = rodar2(-q[3 * corpo_ref + 2], n);
    let mut feitos: Vec<Real> = vec![];
    for (m, x) in [(0u32, x1), (1, x2)] {
        let alvo = x.clamp(0., l);
        let f = if x == alvo { m as Real } else if x1 == x2 { continue } else { (alvo - x1) / (x2 - x1) };
        if !(0. ..=1.).contains(&f) || feitos.contains(&f) {
            continue;
        }
        feitos.push(f);
        let p = som(c1, esc(sub(c2, c1), f));
        let na_ref = som(r1, esc(t, alvo));
        if usa_b { junta(p, na_ref, Normal::FaceB(nl), base_id | m) } else { junta(na_ref, p, Normal::FaceA(nl), base_id | m) }
    }
}
