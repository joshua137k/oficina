//! Carga de 500 kg numa corrente de elos finos de 1 kg. Dá-se um empurrão e mede-se a energia: nunca pode subir.
use fisica::{d3::*, mat::*, Modo, FIXO};
fn main() {
    let arg: Vec<String> = std::env::args().collect();
    let s: usize = arg.get(1).and_then(|x| x.parse().ok()).unwrap_or(16);
    for (nome, fina, modo) in [("cheios", false, Modo::Jogo), ("finos", true, Modo::Jogo), ("finos preciso", true, Modo::Preciso)] {
        let mut m = Mundo3::novo(modo);
        let (e, n) = (0.5, 10);
        let mut antes = FIXO;
        for i in 0..n {
            let x = v3(0., -e * (i as f64 + 0.5), 0.);
            let (t, a) = if fina { (0.0211, 0.0006) } else { (0.1, 0.1) };
            let b = m.corpo(1., M3::diag(t, a, t), x, Quat::ID, V3::ZERO, V3::ZERO);
            m.rotula(b, antes, v3(0., -e * i as f64, 0.));
            antes = b;
        }
        let c = m.corpo(500., M3::ID * 83., v3(0., -e * n as f64 - 0.5, 0.), Quat::ID, v3(1., 0., 0.2), V3::ZERO);
        m.rotula(c, antes, v3(0., -e * n as f64, 0.));
        let e0 = m.energia();
        print!("{nome:14}");
        let t0 = std::time::Instant::now();
        for k in 1..=s * 60 {
            if let Err(x) = m.avancar(1. / 60.) { println!(" ERRO {x}"); break; }
            if k % 120 == 0 { print!(" {:.1}/{:.1}", m.energia() - e0, m.v[..n].iter().map(|v| v.norma()).fold(0., f64::max)); }
        }
        println!("  ({} ms, {} passos por imagem)", t0.elapsed().as_millis(), m.est.passos as usize / (s * 60));
    }
}
