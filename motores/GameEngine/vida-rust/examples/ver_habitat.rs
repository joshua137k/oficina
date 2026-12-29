// cargo run --release --example ver_habitat -- <clima> <minutos reais> <semente> <escala>
// Mostra em que gastam o dia os animais em tempo real, as caçadas e as mortes.
use vida::habitat::*;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let mut h = Habitat::novo(&serde_json::json!({ "semente": a[3], "clima": a[1], "especies": "auto", "mana": a.get(5).map_or(0.0, |x| x.parse().unwrap()), "escala": a[4].parse::<f64>().unwrap() })).unwrap();
    println!("== {} | {:.0} m, água {:.4} km²", a[1], h.tamanho(), h.m.resumo()["aguaDoceKm2"].as_f64().unwrap());
    let ne = h.especies.len();
    let (mut tempo, mut dist, mut vm) = (vec![[0u32; 13]; ne], vec![0.0; ne], vec![0.0f64; ne]);
    let ini: Vec<usize> = (0..ne).map(|e| h.bichos.iter().filter(|b| b.esp == e).count()).collect();
    let mut soma = vec![0.0; ne];
    let mut ev: std::collections::BTreeMap<String, u32> = Default::default();
    let t = std::time::Instant::now();
    let passos = (a[2].parse::<f64>().unwrap() * 60.0 * 30.0) as usize;
    for _ in 0..passos {
        h.passo(1.0 / 30.0);
        for b in &h.bichos { tempo[b.esp][b.acao as usize] += 1; dist[b.esp] += b.v / 30.0; vm[b.esp] = vm[b.esp].max(b.v); soma[b.esp] += b.reserva; assert!(b.x.is_finite() && b.z.is_finite()); }
        for e in h.eventos.drain(..) { let n = format!("{} {} {}", e["tipo"].as_str().unwrap(), e["especie"].as_str().unwrap_or(""), e["causa"].as_str().or(e["especiePresa"].as_str()).unwrap_or("")); *ev.entry(n).or_default() += 1; }
    }
    println!("{} passos em {:.1} s ({:.3} ms por fotograma)", passos, t.elapsed().as_secs_f64(), t.elapsed().as_secs_f64() * 1000.0 / passos as f64);
    for e in 0..ne {
        let s: u32 = tempo[e].iter().sum::<u32>().max(1);
        let q: Vec<String> = tempo[e].iter().enumerate().filter(|x| *x.1 as f64 / s as f64 > 0.005).map(|(k, v)| format!("{} {:.0}%", ACOES[k], *v as f64 / s as f64 * 100.0)).collect();
        println!("{:14} {:>3}->{:<3} vmax {:>4.1}/{:<4.1} res {:.2} | {}", h.especies[e].id, ini[e], h.bichos.iter().filter(|b| b.esp == e).count(), vm[e] * 3.6, h.especies[e].vmax, soma[e] / s as f64, q.join(" "));
    }
    println!("{}", ev.iter().map(|(k, v)| format!("{k}: {v}")).collect::<Vec<_>>().join(" | "));
}
