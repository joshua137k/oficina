//! Quantos milhões de células por segundo faz o ar, por tamanho e número de fios.
use fisica::ar::*;
fn main() {
    for n in [[61usize, 53, 47], [101, 75, 61], [150, 110, 90]] {
        for (fios, calor, wale) in [(1, true, 0.5), (1, false, 0.5), (1, false, 0.), (4, true, 0.5), (8, true, 0.5), (12, true, 0.5)] {
            let m = n[0] * n[1] * n[2];
            let mut a = Ar::com_celulas(n, 0.01, AR_25, 3e-4);
            a.remoinhos = wale;
            a.com_calor = calor;
            a.fios = fios;
            a.temperatura_inicial(|p| 25. + 5. * p[0]);
            let passos = (10_000_000 * if fios > 1 { 3 } else { 1 } / m).max(4);
            a.correr(2);
            let t = std::time::Instant::now();
            a.correr(passos);
            println!("{n:?} ({m} células), {fios} fios, calor {calor}, remoinhos {wale}: {:.1} M células/s", (passos * m) as f64 / t.elapsed().as_secs_f64() / 1e6);
        }
    }
}
