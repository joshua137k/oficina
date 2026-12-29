//! Como um quadrúpede se mexe: o número de Froude escolhe o passo, o trote ou o galope, e diz onde está cada pata.
use crate::leis;
/// 0 parado, 1 passo, 2 trote, 3 galope (e 4 no ar ou na água, 5 a rastejar). Transições de Alexander & Jayes (1983).
pub fn andamento(v: f64, anca: f64) -> u8 { let f = leis::froude(v, anca); if v < 0.03 { 0 } else if f < 0.5 { 1 } else if f < 2.5 { 2 } else { 3 } }
/// Atraso de cada pata no ciclo: trás-esquerda, frente-esquerda, trás-direita, frente-direita.
const FASES: [[f64; 4]; 4] = [[0.0; 4], [0.0, 0.25, 0.5, 0.75], [0.0, 0.5, 0.5, 0.0], [0.0, 0.55, 0.1, 0.45]];
/// Fração do ciclo com a pata no chão.
const APOIO: [f64; 4] = [1.0, 0.65, 0.45, 0.28];
/// (comprimento da passada em m, passadas por segundo)
pub fn passada(v: f64, anca: f64) -> (f64, f64) { if v < 0.03 { (0.0, 0.0) } else { let l = leis::passada(v, anca).max(anca * 0.4); (l, v / l) } }
/// Com duas pernas, contam a primeira e a terceira posição, sempre meia passada uma da outra.
/// Posição de cada pata em relação à articulação de cima: [para a frente, altura do chão] em metros.
pub fn patas(v: f64, anca: f64, fase: f64, pernas: u32) -> [[f32; 2]; 4] {
    let a = andamento(v, anca) as usize;
    if a == 0 { return [[0.0; 2]; 4]; }
    let (l, apoio) = (passada(v, anca).0, APOIO[a]);
    let meio = (l * apoio / 2.0).min(anca * 0.8);
    std::array::from_fn(|i| {
        let f = (fase + if pernas == 2 { FASES[2][i] } else { FASES[a][i] }).rem_euclid(1.0);
        if f < apoio { [(meio * (1.0 - 2.0 * f / apoio)) as f32, 0.0] } else {
            let q = (f - apoio) / (1.0 - apoio);
            [(-meio * (q * std::f64::consts::PI).cos()) as f32, ((q * std::f64::consts::PI).sin() * anca * [0.0, 0.1, 0.17, 0.26][a]) as f32]
        }
    })
}
