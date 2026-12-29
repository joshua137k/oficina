//! Sustentação: perfil por painéis (Hess-Smith) e asa de envergadura finita (linha de sustentação de Prandtl).
//! O ar não tem viscosidade aqui: não há atrito nem perda de sustentação a ângulos grandes.
use crate::linear::Lu;
use crate::mat::*;
use crate::Real;

type P2 = [Real; 2];
pub struct Perfil {
    /// Contorno, do bordo de fuga por baixo até ao bordo de fuga por cima. Corda ~1.
    pub p: Vec<P2>,
    fonte: Vec<Real>,
    remoinho: Real,
    pub angulo: Real,
    /// Coeficiente de pressão a meio de cada painel.
    pub cp: Vec<Real>,
    pub cl: Real,
    /// Sustentação pela circulação (Kutta-Joukowski): tem de dar o mesmo.
    pub cl_circulacao: Real,
}
/// Perfil NACA de 4 algarismos: curvatura e posição dela, espessura (frações da corda). `n` painéis.
pub fn naca(m: Real, pos: Real, t: Real, n: usize) -> Vec<P2> {
    (0..=n).map(|i| {
        let a = 2. * PI * i as Real / n as Real;
        let x = 0.5 * (1. + cos(a));
        let y = 5. * t * (0.2969 * x.sqrt() - 0.126 * x - 0.3516 * x * x + 0.2843 * x * x * x - 0.1036 * x * x * x * x);
        let (c, d) = if m == 0. { (0., 0.) } else if x < pos {
            (m / (pos * pos) * (2. * pos * x - x * x), 2. * m / (pos * pos) * (pos - x))
        } else {
            (m / ((1. - pos) * (1. - pos)) * (1. - 2. * pos + 2. * pos * x - x * x), 2. * m / ((1. - pos) * (1. - pos)) * (pos - x))
        };
        let s = if a < PI { -1. } else { 1. };
        let th = atan(d);
        [x - s * y * sen(th), c + s * y * cos(th)]
    }).collect()
}
/// Velocidade em `x` de um painel com fonte de intensidade 1; a do remoinho é a mesma rodada 90°.
fn painel(a: P2, b: P2, x: P2, dentro: bool) -> P2 {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let l = dx.hypot(dy);
    let (c, s) = (dx / l, dy / l);
    let (u, w) = ((x[0] - a[0]) * c + (x[1] - a[1]) * s, -(x[0] - a[0]) * s + (x[1] - a[1]) * c);
    let (r1, r2) = (u * u + w * w, (u - l) * (u - l) + w * w);
    let vt = ln((r1 / r2.max(1e-14)).max(1e-14)) / (4. * PI);
    // em cima do próprio painel conta o lado de fora
    let vn = if dentro { 0.5 } else { (atan2(w, u - l) - atan2(w, u)) / (2. * PI) };
    [vt * c - vn * s, vt * s + vn * c]
}
impl Perfil {
    /// Resolve o escoamento à volta do contorno com o vento a `angulo` (radianos), velocidade 1.
    pub fn novo(mut p: Vec<P2>, angulo: Real) -> Perfil {
        let n = p.len() - 1;
        p[n] = p[0];
        let meio: Vec<P2> = (0..n).map(|i| [0.5 * (p[i][0] + p[i + 1][0]), 0.5 * (p[i][1] + p[i + 1][1])]).collect();
        let tan: Vec<P2> = (0..n).map(|i| { let (x, y) = (p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); let l = x.hypot(y); [x / l, y / l] }).collect();
        // os painéis andam no sentido dos ponteiros do relógio: a normal para fora está à esquerda
        let nor: Vec<P2> = tan.iter().map(|t| [-t[1], t[0]]).collect();
        let v0 = [cos(angulo), sen(angulo)];
        let dot = |a: P2, b: P2| a[0] * b[0] + a[1] * b[1];
        let inf: Vec<Vec<P2>> = (0..n).map(|i| (0..n).map(|j| painel(p[j], p[j + 1], meio[i], i == j)).collect()).collect();
        let vira = |v: P2| [v[1], -v[0]];
        let m = n + 1;
        let (mut a, mut b) = (vec![0.; m * m], vec![0.; m]);
        for i in 0..n {
            for j in 0..n {
                a[i * m + j] = dot(inf[i][j], nor[i]);
                a[i * m + n] += dot(vira(inf[i][j]), nor[i]);
            }
            b[i] = -dot(v0, nor[i]);
        }
        // Kutta: o ar larga o bordo de fuga com a mesma velocidade dos dois lados
        for i in [0, n - 1] {
            for j in 0..n {
                a[n * m + j] += dot(inf[i][j], tan[i]);
                a[n * m + n] += dot(vira(inf[i][j]), tan[i]);
            }
            b[n] -= dot(v0, tan[i]);
        }
        let s = Lu::nova(a, m, 0.).expect("perfil degenerado").resolver(&b);
        let (fonte, g) = (s[..n].to_vec(), s[n]);
        let cp: Vec<Real> = (0..n).map(|i| {
            let v = (0..n).fold(dot(v0, tan[i]), |v, j| v + fonte[j] * dot(inf[i][j], tan[i]) + g * dot(vira(inf[i][j]), tan[i]));
            1. - v * v
        }).collect();
        let corda = p.iter().map(|q| q[0]).fold(-1e9, Real::max) - p.iter().map(|q| q[0]).fold(1e9, Real::min);
        let (mut f, mut volta) = ([0.; 2], 0.);
        for i in 0..n {
            let l = (p[i + 1][0] - p[i][0]).hypot(p[i + 1][1] - p[i][1]);
            f[0] -= cp[i] * nor[i][0] * l;
            f[1] -= cp[i] * nor[i][1] * l;
            volta += l;
        }
        Perfil { cl: (f[1] * v0[0] - f[0] * v0[1]) / corda, cl_circulacao: 2. * g * volta / corda, p, fonte, remoinho: g, angulo, cp }
    }
    /// Velocidade do ar num ponto fora do perfil.
    pub fn velocidade(&self, x: P2) -> P2 {
        let mut v = [cos(self.angulo), sen(self.angulo)];
        for (i, s) in self.fonte.iter().enumerate() {
            let q = painel(self.p[i], self.p[i + 1], x, false);
            v[0] += s * q[0] + self.remoinho * q[1];
            v[1] += s * q[1] - self.remoinho * q[0];
        }
        v
    }
    pub fn dentro(&self, x: P2) -> bool {
        let mut d = false;
        for w in self.p.windows(2) {
            if (w[0][1] > x[1]) != (w[1][1] > x[1]) && x[0] < w[0][0] + (x[1] - w[0][1]) / (w[1][1] - w[0][1]) * (w[1][0] - w[0][0]) {
                d = !d;
            }
        }
        d
    }
}
/// Asa de envergadura `b` com corda `c(y)`, `y` de −1 a 1. Devolve (CL, CD induzido, alongamento).
/// `a0`: inclinação da sustentação do perfil (~2π por radiano); `alfa`: ângulo a partir da sustentação nula.
pub fn asa_finita(b: Real, c: impl Fn(Real) -> Real, a0: Real, alfa: Real) -> (Real, Real, Real) {
    let n = 40;
    let (mut m, mut r) = (vec![0.; n * n], vec![0.; n]);
    let area = (0..2000).map(|i| c(-1. + (i as Real + 0.5) / 1000.)).sum::<Real>() * b / 2000.;
    for i in 0..n {
        let th = PI * (i as Real + 0.5) / n as Real;
        let u = a0 * c(cos(th)) / (4. * b);
        for j in 0..n {
            let k = (j + 1) as Real;
            m[i * n + j] = sen(k * th) * (sen(th) + u * k);
        }
        r[i] = u * alfa * sen(th);
    }
    let a = Lu::nova(m, n, 0.).expect("asa degenerada").resolver(&r);
    let ar = b * b / area;
    let cl = PI * ar * a[0];
    (cl, PI * ar * a.iter().enumerate().map(|(k, x)| (k + 1) as Real * x * x).sum::<Real>(), ar)
}
