pub type V3 = [f32; 3];

pub fn mais(a: V3, b: V3) -> V3 { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
pub fn menos(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
pub fn por(a: V3, k: f32) -> V3 { [a[0] * k, a[1] * k, a[2] * k] }
pub fn ponto(a: V3, b: V3) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
pub fn cruz(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
pub fn comprimento(a: V3) -> f32 { ponto(a, a).sqrt() }
pub fn normalizar(a: V3) -> V3 {
    let l = comprimento(a);
    if l > 0.0 { por(a, 1.0 / l) } else { [0.0, 1.0, 0.0] }
}
pub fn minimo(a: V3, b: V3) -> V3 { [a[0].min(b[0]), a[1].min(b[1]), a[2].min(b[2])] }
pub fn maximo(a: V3, b: V3) -> V3 { [a[0].max(b[0]), a[1].max(b[1]), a[2].max(b[2])] }
pub fn lum(a: V3) -> f32 { 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2] }

/// Matriz afim 3x4 por linhas.
pub type M34 = [f32; 12];
pub const IDENTIDADE: M34 = [1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0];

pub fn transformar(m: &M34, p: V3) -> V3 {
    [
        m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
        m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
        m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
    ]
}
/// Normais: cofatores da parte 3x3 (serve com escalas diferentes por eixo).
pub fn transformar_normal(m: &M34, n: V3) -> V3 {
    let (a, b, c) = ([m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]);
    let (x, y, z) = (cruz(b, c), cruz(c, a), cruz(a, b));
    let sinal = if ponto(a, x) < 0.0 { -1.0 } else { 1.0 };
    normalizar(por([ponto(x, n), ponto(y, n), ponto(z, n)], sinal))
}
