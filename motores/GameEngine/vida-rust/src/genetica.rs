//! Genética quantitativa diploide: 5 características, 3 genes cada, dois alelos por gene (um da mãe, um do pai).
//! O valor de cada característica é e^(soma dos alelos): 1 é a média da espécie. Ser melhor tem um custo.
use crate::sorte::Sorte;
pub const TRACOS: [&str; 5] = ["velocidade", "tamanho", "visao", "medo", "fertilidade"];
pub const GENES: usize = 3;
pub type Genoma = [f32; 5 * GENES * 2];
const DESVIO: f64 = 0.035;

pub fn fundador(s: &mut Sorte) -> Genoma { std::array::from_fn(|_| (s.normal() * DESVIO) as f32) }
/// Meiose: de cada gene passa um dos dois alelos, ao acaso, com mutações raras.
pub fn cruzar(mae: &Genoma, pai: &Genoma, s: &mut Sorte) -> Genoma {
    std::array::from_fn(|i| {
        let g = if i % 2 == 0 { mae } else { pai };
        let a = g[i / 2 * 2 + usize::from(s.chance(0.5))];
        if s.chance(0.002) { a + (s.normal() * DESVIO) as f32 } else { a }
    })
}
pub fn traco(g: &Genoma, t: usize) -> f64 { g[t * GENES * 2..(t + 1) * GENES * 2].iter().map(|&v| v as f64).sum::<f64>().exp() }
pub fn tracos(g: &Genoma) -> [f64; 5] { std::array::from_fn(|t| traco(g, t)) }
/// Gasto a mais de quem é mais rápido, vê melhor ou é mais fértil.
pub fn custo(t: &[f64; 5]) -> f64 { (t[0].powf(0.6) * t[2].powf(0.25) * t[4].powf(0.3)).clamp(0.5, 2.0) }
/// Fração de genes com dois alelos diferentes. Desce quando a população é pequena e se cruza entre parentes.
pub fn heterozigotia(g: &Genoma) -> f64 { g.chunks(2).filter(|p| p[0] != p[1]).count() as f64 / (g.len() / 2) as f64 }
