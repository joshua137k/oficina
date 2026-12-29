//! Quanto custa um monte de caixas: cargo run --release --example monte -- 200 dormir
use fisica::{colisao3::*, d3::Mundo3, mat::*, Modo};
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let n: usize = a.get(1).and_then(|x| x.parse().ok()).unwrap_or(200);
    let mut m = Mundo3::novo(Modo::Jogo);
    m.gravidade = v3(0., -20., 0.);
    let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
    m.formas.push(Forma3::nova(c, Geo3::Convexo(Convexo::caixa(v3(20., 0.5, 20.)))).atrito(0.6));
    for i in 0..n {
        let (x, y, z) = ((i % 5) as f64 * 1.1 - 2.2, 0.6 + (i / 25) as f64 * 1.15, ((i / 5) % 5) as f64 * 1.1 - 2.2);
        m.solido(Forma3::nova(0, Geo3::Convexo(Convexo::caixa(v3(0.5, 0.5, 0.5)))).atrito(0.6), 1., v3(x + 0.01 * (i % 7) as f64, y, z), Quat::ID, V3::ZERO, V3::ZERO);
    }
    for s in 0..6 {
        let t = std::time::Instant::now();
        for _ in 0..60 { m.avancar(1. / 60.).unwrap(); if a.len() > 2 { m.descansar(1. / 60.); } }
        let soma: f64 = m.q.iter().sum();
        println!("segundo {s}: {:.3} ms por fotograma, {} contactos, energia {:.5}, soma {:.12}", t.elapsed().as_secs_f64() * 1000. / 60., m.contactos.len(), m.cinetica(), soma);
    }
}
