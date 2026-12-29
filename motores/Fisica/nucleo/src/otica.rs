//! Ponte entre a luz física (comprimentos de onda) e um render (cores RGB lineares).
//! Tudo o que aqui sai já vem em sRGB linear, que é o que os shaders do motor de jogos e o Light Render usam.
use crate::mat::*;
use crate::ondas::{C_LUZ, H_PLANCK};
use crate::Real;

pub const K_BOLTZMANN: Real = 1.380649e-23;
/// Gama visível e passo usados nas somas (nm).
const L0: usize = 380;
const L1: usize = 780;
const PASSO: usize = 5;

/// Resposta do olho (CIE 1931) a um comprimento de onda em nm. Ajuste de Wyman, Sloan e Shirley (2013).
pub fn cie(l: Real) -> V3 {
    let g = |m: Real, a: Real, b: Real| { let t = (l - m) / if l < m { a } else { b }; exp(-0.5 * t * t) };
    v3(
        1.056 * g(599.8, 37.9, 31.0) + 0.362 * g(442.0, 16.0, 26.7) - 0.065 * g(501.1, 20.4, 26.2),
        0.821 * g(568.8, 46.9, 40.5) + 0.286 * g(530.9, 16.3, 31.1),
        1.217 * g(437.0, 11.8, 36.0) + 0.681 * g(459.0, 26.0, 13.8),
    )
}
/// XYZ → sRGB linear. Cores que o ecrã não consegue mostrar dão componentes negativas.
pub fn xyz_rgb(c: V3) -> V3 {
    v3(
        3.2404542 * c[0] - 1.5371385 * c[1] - 0.4985314 * c[2],
        -0.9692660 * c[0] + 1.8760108 * c[1] + 0.0415560 * c[2],
        0.0556434 * c[0] - 0.2040259 * c[1] + 1.0572252 * c[2],
    )
}
/// Cor de um espetro qualquer (função do comprimento de onda em nm).
pub fn cor(espetro: impl Fn(Real) -> Real) -> V3 {
    let s = (L0..=L1).step_by(PASSO).fold(V3::ZERO, |s, l| s + cie(l as Real) * espetro(l as Real));
    xyz_rgb(s * PASSO as Real)
}
/// Tira as componentes negativas juntando o mínimo de branco.
pub fn mostravel(c: V3) -> V3 {
    let m = c[0].min(c[1]).min(c[2]).min(0.);
    v3(c[0] - m, c[1] - m, c[2] - m)
}

/// Radiância espetral do corpo negro (lei de Planck), em W/(m²·sr·m). `l` em nm, `t` em kelvin.
pub fn planck(l: Real, t: Real) -> Real {
    let l = l * 1e-9;
    2. * H_PLANCK * C_LUZ * C_LUZ / pot(l, 5.) / (exp((H_PLANCK * C_LUZ / (l * K_BOLTZMANN * t)).min(700.)) - 1.)
}
/// Cor de um corpo quente. O brilho é relativo ao de um corpo a `referencia` kelvin (luminância 1).
pub fn incandescencia(t: Real, referencia: Real) -> V3 {
    let y: Real = (L0..=L1).step_by(PASSO).map(|l| cie(l as Real)[1] * planck(l as Real, referencia)).sum::<Real>() * PASSO as Real;
    mostravel(cor(|l| planck(l, t) / y))
}

// ---------- índices de refração ----------
#[derive(Clone, Copy, Debug)]
pub enum Meio {
    /// Vidro de prisma e lentes (Schott N-BK7).
    Vidro,
    /// Água a 20 °C (Quan e Fry, 1995).
    Agua,
    /// Diamante (Peter, 1923).
    Diamante,
    Fixo(Real),
}
impl Meio {
    pub fn n(self, l: Real) -> Real {
        let q = l * l * 1e-6; // µm²
        match self {
            Meio::Vidro => (1. + 1.03961212 * q / (q - 0.00600069867) + 0.231792344 * q / (q - 0.0200179144) + 1.01046945 * q / (q - 103.560653)).sqrt(),
            Meio::Agua => 1.31405 - 2.02e-6 * 400. + (15.868 - 0.00423 * 20.) / l - 4382. / (l * l) + 1.1455e6 / (l * l * l),
            Meio::Diamante => (1. + 4.3356 * q / (q - 0.1060 * 0.1060) + 0.3306 * q / (q - 0.1750 * 0.1750)).sqrt(),
            Meio::Fixo(n) => n,
        }
    }
}

/// Uma faixa do espetro para desenhar com o Light Render: mesma cena, outro índice de refração.
#[derive(Clone, Copy, Debug)]
pub struct Faixa {
    pub l: Real,
    pub ior: Real,
    /// Peso RGB com que a imagem desta faixa entra na soma final. Os pesos somam branco (1, 1, 1).
    pub peso: V3,
}
/// Divide o visível em `n` faixas. Somar as `n` imagens com estes pesos dá dispersão verdadeira.
pub fn faixas(meio: Meio, n: usize) -> Vec<Faixa> {
    let (a, b) = (420., 680.);
    let larg = (b - a) / n as Real;
    let mut f: Vec<Faixa> = (0..n).map(|i| {
        let (l0, l1) = (a + larg * i as Real, a + larg * (i + 1) as Real);
        // a primeira e a última faixa levam também as pontas do espetro
        let peso = cor(|l| if (l >= l0 || i == 0) && (l < l1 || i == n - 1) { 1. } else { 0. });
        let l = 0.5 * (l0 + l1);
        Faixa { l, ior: meio.n(l), peso }
    }).collect();
    let s = f.iter().fold(V3::ZERO, |s, x| s + x.peso);
    f.iter_mut().for_each(|x| (0..3).for_each(|k| x.peso[k] /= s[k]));
    f
}

// ---------- interferência ----------
/// Refletância de uma película fina (sabão, óleo) para luz não polarizada: soma de Airy com todas as reflexões internas.
/// `n0` por cima, `n1` película de espessura `d` (nm), `n2` por baixo.
pub fn pelicula(l: Real, cosi: Real, d: Real, n0: Real, n1: Real, n2: Real) -> Real {
    let sen2 = (1. - cosi * cosi) * n0 * n0;
    let (q1, q2) = (1. - sen2 / (n1 * n1), 1. - sen2 / (n2 * n2));
    if q1 <= 0. || q2 <= 0. {
        return 1.; // reflexão total
    }
    let (c0, c1, c2) = (cosi, q1.sqrt(), q2.sqrt());
    let fase = cos(4. * PI * n1 * d * c1 / l);
    let r = |a: Real, b: Real|
        // r01 = a, r12 = b
        (a * a + b * b + 2. * a * b * fase) / (1. + a * a * b * b + 2. * a * b * fase);
    let s = r((n0 * c0 - n1 * c1) / (n0 * c0 + n1 * c1), (n1 * c1 - n2 * c2) / (n1 * c1 + n2 * c2));
    let p = r((n1 * c0 - n0 * c1) / (n1 * c0 + n0 * c1), (n2 * c1 - n1 * c2) / (n2 * c1 + n1 * c2));
    0.5 * (s + p)
}
/// Cor do reflexo de uma película sob luz branca (1, 1, 1 = espelho).
pub fn cor_pelicula(cosi: Real, d: Real, n0: Real, n1: Real, n2: Real) -> V3 {
    let (c, b) = (cor(|l| pelicula(l, cosi, d, n0, n1, n2)), cor(|_| 1.));
    v3(c[0] / b[0], c[1] / b[1], c[2] / b[2])
}

/// Intensidade de `fendas` fendas iguais (1 no centro). Larguras e distâncias em nm.
pub fn fendas(l: Real, sen_t: Real, n: usize, largura: Real, distancia: Real) -> Real {
    let a = PI * largura * sen_t / l;
    let b = PI * distancia * sen_t / l;
    let um = if a.abs() < 1e-9 { 1. } else { sen(a) / a };
    let v = if sen(b).abs() < 1e-9 { 1. } else { sen(n as Real * b) / (n as Real * sen(b)) };
    um * um * v * v
}
/// Cor num ecrã atrás das fendas, com luz branca.
pub fn cor_fendas(sen_t: Real, n: usize, largura: Real, distancia: Real) -> V3 {
    let (c, b) = (cor(|l| fendas(l, sen_t, n, largura, distancia)), cor(|_| 1.));
    mostravel(v3(c[0] / b[0], c[1] / b[1], c[2] / b[2]))
}

// ---------- tabelas para texturas ----------
/// RGB linear por ordem de linhas: x = cos do ângulo (0..1), y = espessura (0..`dmax` nm). Para a cor de bolhas e manchas de óleo.
pub fn tabela_pelicula(nx: usize, ny: usize, dmax: Real, n0: Real, n1: Real, n2: Real) -> Vec<f32> {
    let mut t = Vec::with_capacity(nx * ny * 3);
    for j in 0..ny {
        for i in 0..nx {
            let c = cor_pelicula((i as Real + 0.5) / nx as Real, dmax * j as Real / (ny - 1) as Real, n0, n1, n2);
            t.extend(c.0.map(|x| x.clamp(0., 1.) as f32));
        }
    }
    t
}
