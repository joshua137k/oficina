//! Sorteios com semente (o mesmo mundo repete-se) e ruído de Perlin. Iguais aos de motor/extras.
#[derive(Clone)]
pub struct Sorte { a: u32, normal: Option<f64> }

pub fn semear(s: &str) -> u32 {
    s.chars().fold(2166136261u32, |h, c| (h ^ c as u32).wrapping_mul(16777619))
}
impl Sorte {
    pub fn nova(s: &str) -> Self { Sorte { a: semear(s), normal: None } }
    /// 0..1
    pub fn n(&mut self) -> f64 {
        self.a = self.a.wrapping_add(0x6d2b79f5);
        let a = self.a;
        let mut t = (a ^ (a >> 15)).wrapping_mul(1 | a);
        t = t.wrapping_add((t ^ (t >> 7)).wrapping_mul(61 | t)) ^ t;
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
    pub fn entre(&mut self, a: f64, b: f64) -> f64 { a + self.n() * (b - a) }
    pub fn indice(&mut self, n: usize) -> usize { ((self.n() * n as f64) as usize).min(n.saturating_sub(1)) }
    pub fn chance(&mut self, p: f64) -> bool { self.n() < p }
    pub fn normal(&mut self) -> f64 {
        if let Some(v) = self.normal.take() { return v; }
        let r = (-2.0 * (1.0 - self.n()).ln()).sqrt();
        let a = std::f64::consts::TAU * self.n();
        self.normal = Some(r * a.sin());
        r * a.cos()
    }
    pub fn poisson(&mut self, m: f64) -> u32 {
        if m <= 0.0 { return 0; }
        if m > 30.0 { return (m + m.sqrt() * self.normal()).round().max(0.0) as u32; }
        let l = (-m).exp();
        let (mut k, mut p) = (0u32, 1.0);
        loop { k += 1; p *= self.n(); if p <= l { return k - 1; } }
    }
    /// quantos de k têm sucesso
    pub fn binomial(&mut self, k: u32, p: f64) -> u32 {
        if k == 0 || p <= 0.0 { return 0; }
        if p >= 1.0 { return k; }
        if k > 40 {
            let m = k as f64 * p;
            if m < 10.0 { return self.poisson(m).min(k); }
            if k as f64 - m < 10.0 { return k - self.poisson(k as f64 - m).min(k); }
            return (m + (m * (1.0 - p)).sqrt() * self.normal()).round().clamp(0.0, k as f64) as u32;
        }
        (0..k).filter(|_| self.n() < p).count() as u32
    }
}
/// 0 fora de [a, d], 1 entre b e c: aptidão de uma espécie a um fator do clima.
pub fn trapezio(v: f64, t: &[f64; 4]) -> f64 {
    if v <= t[0] || v >= t[3] { 0.0 } else if v < t[1] { (v - t[0]) / (t[1] - t[0]) } else if v > t[2] { (t[3] - v) / (t[3] - t[2]) } else { 1.0 }
}
pub struct Ruido { p: [u8; 512] }
impl Ruido {
    pub fn novo(s: &str) -> Self {
        let mut r = Sorte::nova(s);
        let mut b: Vec<u8> = (0..=255).collect();
        for i in (1..256).rev() { let j = (r.n() * (i as f64 + 1.0)) as usize; b.swap(i, j); }
        let mut p = [0; 512];
        for i in 0..512 { p[i] = b[i & 255]; }
        Ruido { p }
    }
    pub fn d3(&self, x: f64, y: f64, z: f64) -> f64 {
        let (xi, yi, zi) = (x.floor(), y.floor(), z.floor());
        let (gx, gy, gz) = ((xi as i64 & 255) as usize, (yi as i64 & 255) as usize, (zi as i64 & 255) as usize);
        let (x, y, z) = (x - xi, y - yi, z - zi);
        let c = |t: f64| t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
        let m = |a: f64, b: f64, t: f64| a + (b - a) * t;
        let g = |h: u8, x: f64, y: f64, z: f64| {
            let k = h & 15;
            let u = if k < 8 { x } else { y };
            let v = if k < 4 { y } else if k == 12 || k == 14 { x } else { z };
            (if k & 1 == 0 { u } else { -u }) + (if k & 2 == 0 { v } else { -v })
        };
        let p = |i: usize| self.p[i & 511] as usize;
        let (u, v, w) = (c(x), c(y), c(z));
        let (a, b) = (p(gx) + gy, p(gx + 1) + gy);
        let (aa, ab, ba, bb) = (p(a) + gz, p(a + 1) + gz, p(b) + gz, p(b + 1) + gz);
        let q = |i: usize| self.p[i & 511];
        m(
            m(m(g(q(aa), x, y, z), g(q(ba), x - 1.0, y, z), u), m(g(q(ab), x, y - 1.0, z), g(q(bb), x - 1.0, y - 1.0, z), u), v),
            m(m(g(q(aa + 1), x, y, z - 1.0), g(q(ba + 1), x - 1.0, y, z - 1.0), u), m(g(q(ab + 1), x, y - 1.0, z - 1.0), g(q(bb + 1), x - 1.0, y - 1.0, z - 1.0), u), v),
            w,
        )
    }
    pub fn d2(&self, x: f64, y: f64) -> f64 { self.d3(x, y, 0.37) }
    pub fn fbm(&self, x: f64, y: f64) -> f64 {
        let (mut s, mut k, mut t, mut f) = (0.0, 1.0, 0.0, 1.0);
        for i in 0..4 { s += self.d3(x * f, y * f, i as f64 * 7.31 + 0.37) * k; t += k; k *= 0.5; f *= 2.0; }
        s / t
    }
    pub fn cristas(&self, x: f64, y: f64) -> f64 {
        let (mut s, mut k, mut t, mut f) = (0.0, 1.0, 0.0, 1.0);
        for i in 0..4 { let v = 1.0 - self.d3(x * f, y * f, i as f64 * 5.17 + 0.61).abs(); s += v * v * k; t += k; k *= 0.5; f *= 2.0; }
        s / t
    }
}
