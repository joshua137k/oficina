// cargo run --release --example afinar -- <clima> <anos> <semente> <casas> <celula> [tipo]
use vida::ecossistema::Mundo;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let v = serde_json::json!({ "semente": a[3], "geologia": { "casas": a[4].parse::<u32>().unwrap(), "celula": a[5].parse::<f64>().unwrap(), "tipo": a.get(6).cloned().unwrap_or("continente".into()), "relevo": 500 }, "clima": a[1], "mana": std::env::var("MANA").map_or(0.0, |x| x.parse::<f64>().unwrap()), "especies": "auto" });
    let t = std::time::Instant::now();
    let mut m = Mundo::novo(&v).unwrap();
    let t0 = t.elapsed();
    let ver = std::env::var("VER").is_ok();
    for _ in 0..a[2].parse::<u32>().unwrap() * 365 { m.passo(); if ver && m.dia % 30 == 0 { let p = m.estado(); let q = &p["plantas"]; eprintln!("a{:.2} T{:.0} erva {:.0} arb {:.0} neve {:.0} N{:.0} {:?}", m.dia as f64 / 365.0, m.hoje.t, q["erva"].as_f64().unwrap(), q["arbustos"].as_f64().unwrap(), q["neve"].as_f64().unwrap(), q["azoto"].as_f64().unwrap(), m.contar()); } }
    let e = m.estado();
    println!("== {} s{} {:.0} km² | criar {:.1}s simular {:.1}s | erva {:.0} arb {:.0} fruto {:.1} ins {:.1}", a[1], a[3], e["terraKm2"].as_f64().unwrap(), t0.as_secs_f64(), (t.elapsed() - t0).as_secs_f64(), e["plantas"]["erva"].as_f64().unwrap(), e["plantas"]["arbustos"].as_f64().unwrap(), e["plantas"]["frutos"].as_f64().unwrap(), e["plantas"]["insetos"].as_f64().unwrap());
    for (i, x) in e["especies"].as_array().unwrap().iter().enumerate() {
        let h: Vec<String> = (0..=10).map(|k| format!("{:.0}", m.historico[(m.historico.len() - 1) * k / 10][i + 1])).collect();
        println!("{:16} {:>8.2}/km² res {:.2} | {} | {}", x["id"].as_str().unwrap(), x["densidade"].as_f64().unwrap(), x["reserva"].as_f64().unwrap(), h.join(" "), m.contas[i].mortos.iter().zip(vida::ecossistema::CAUSAS).map(|(n, c)| format!("{} {n}", &c[..3])).collect::<Vec<_>>().join(" "));
    }
}
