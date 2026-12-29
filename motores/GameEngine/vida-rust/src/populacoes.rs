//! Modelos clássicos de populações, para ensinar, comparar e afinar. Integração Runge-Kutta de 4.ª ordem.
use serde_json::{json, Value};

pub const MODELOS: [(&str, &str, &str); 9] = [
    ("logistico", "dN/dt = r·N·(1 − N/K)", "N, r, K"),
    ("allee", "dN/dt = r·N·(N/A − 1)·(1 − N/K)", "N, r, K, A"),
    ("lotkaVolterra", "dN/dt = r·N − a·N·P; dP/dt = e·a·N·P − m·P", "N, P, r, a, e, m"),
    ("rosenzweigMacArthur", "dN/dt = r·N·(1 − N/K) − a·N·P/(1 + a·h·N); dP/dt = e·a·N·P/(1 + a·h·N) − m·P", "N, P, r, K, a, h, e, m"),
    ("competicao", "dN/dt = r1·N·(1 − (N + a12·P)/K1); dP/dt = r2·P·(1 − (P + a21·N)/K2)", "N, P, r1, r2, K1, K2, a12, a21"),
    ("sir", "dS/dt = −b·S·I/T; dI/dt = b·S·I/T − g·I; dR/dt = g·I", "S, I, R, b, g"),
    ("zombies", "dS/dt = −b·S·Z/T; dZ/dt = (b − k)·S·Z/T; dR/dt = k·S·Z/T (SZR, Alemi et al. 2015; b/k = 1,25 nos filmes)", "S, Z, b, k"),
    ("vampiros", "dH/dt = r·H·(1 − H/K) − a·H·V; dV/dt = c·a·H·V − m·V (c = fração das mordidas que cria um vampiro; m = caçadores de vampiros)", "H, V, r, K, a, c, m"),
    ("ilhas", "dp/dt = c·p·(1 − p) − e·p (metapopulação de Levins)", "p, c, e"),
];
pub fn correr(v: &Value) -> Result<Value, String> {
    let tipo = v.get("tipo").and_then(Value::as_str).unwrap_or("");
    let ficha = MODELOS.iter().find(|m| m.0 == tipo).ok_or_else(|| format!("modelo desconhecido: «{tipo}». Há: {}", MODELOS.map(|m| m.0).join(", ")))?;
    let f = |n: &str| v.get(n).and_then(Value::as_f64).ok_or_else(|| format!("«{tipo}» precisa de «{n}» ({})", ficha.2));
    let tempo = v.get("tempo").and_then(Value::as_f64).unwrap_or(100.0);
    let dt = v.get("dt").and_then(Value::as_f64).unwrap_or(0.02);
    if !(dt > 0.0 && tempo > 0.0 && tempo / dt <= 5e6) { return Err("«tempo» e «dt» têm de ser positivos, com 5 milhões de passos no máximo".into()); }
    let mut y: Vec<f64>;
    let g: Box<dyn Fn(&[f64]) -> Vec<f64>> = match tipo {
        "logistico" => { y = vec![f("N")?]; let (r, k) = (f("r")?, f("K")?); Box::new(move |y| vec![r * y[0] * (1.0 - y[0] / k)]) }
        "allee" => { y = vec![f("N")?]; let (r, k, a) = (f("r")?, f("K")?, f("A")?); Box::new(move |y| vec![r * y[0] * (y[0] / a - 1.0) * (1.0 - y[0] / k)]) }
        "lotkaVolterra" => { y = vec![f("N")?, f("P")?]; let (r, a, e, m) = (f("r")?, f("a")?, f("e")?, f("m")?); Box::new(move |y| vec![r * y[0] - a * y[0] * y[1], e * a * y[0] * y[1] - m * y[1]]) }
        "rosenzweigMacArthur" => { y = vec![f("N")?, f("P")?]; let (r, k, a, h, e, m) = (f("r")?, f("K")?, f("a")?, f("h")?, f("e")?, f("m")?); Box::new(move |y| { let q = a * y[0] * y[1] / (1.0 + a * h * y[0]); vec![r * y[0] * (1.0 - y[0] / k) - q, e * q - m * y[1]] }) }
        "competicao" => { y = vec![f("N")?, f("P")?]; let (r1, r2, k1, k2, a, b) = (f("r1")?, f("r2")?, f("K1")?, f("K2")?, f("a12")?, f("a21")?); Box::new(move |y| vec![r1 * y[0] * (1.0 - (y[0] + a * y[1]) / k1), r2 * y[1] * (1.0 - (y[1] + b * y[0]) / k2)]) }
        "sir" => { y = vec![f("S")?, f("I")?, f("R")?]; let (b, g) = (f("b")?, f("g")?); Box::new(move |y| { let t: f64 = y.iter().sum(); let x = b * y[0] * y[1] / t; vec![-x, x - g * y[1], g * y[1]] }) }
        "zombies" => { y = vec![f("S")?, f("Z")?, 0.0]; let (b, k, t) = (f("b")?, f("k")?, y[0] + y[1]); Box::new(move |y| { let x = y[0] * y[1] / t; vec![-b * x, (b - k) * x, k * x] }) }
        "vampiros" => { y = vec![f("H")?, f("V")?]; let (r, kk, a, c, m) = (f("r")?, f("K")?, f("a")?, f("c")?, f("m")?); Box::new(move |y| { let x = a * y[0] * y[1]; vec![r * y[0] * (1.0 - y[0] / kk) - x, c * x - m * y[1]] }) }
        _ => { y = vec![f("p")?]; let (c, e) = (f("c")?, f("e")?); Box::new(move |y| vec![c * y[0] * (1.0 - y[0]) - e * y[0]]) }
    };
    let passos = (tempo / dt).round() as usize;
    let cada = (passos / 200).max(1);
    let mut serie = vec![];
    for i in 0..=passos {
        if i % cada == 0 { serie.push(std::iter::once(i as f64 * dt).chain(y.iter().copied()).collect::<Vec<_>>()); }
        if i == passos { break; }
        let mais = |k: &[f64], q: f64| y.iter().zip(k).map(|(a, b)| a + b * q).collect::<Vec<_>>();
        let k1 = g(&y); let k2 = g(&mais(&k1, dt / 2.0)); let k3 = g(&mais(&k2, dt / 2.0)); let k4 = g(&mais(&k3, dt));
        for j in 0..y.len() { y[j] = (y[j] + dt / 6.0 * (k1[j] + 2.0 * k2[j] + 2.0 * k3[j] + k4[j])).max(0.0); }
    }
    Ok(json!({ "tipo": tipo, "equacao": ficha.1, "serie": serie, "fim": y }))
}
