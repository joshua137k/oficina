//! Clima: latitude, altitude, chuva de montanha, estações, tempo de cada dia, Köppen e bioma.
use crate::geologia::Geologia;
use crate::leis;
use crate::sorte::Sorte;
use serde::Deserialize;
use serde_json::{Map, Value};

#[derive(Deserialize, Clone, Default)]
#[serde(default, deny_unknown_fields)]
pub struct OpcoesClima { pub clima: Option<String>, pub nome: Option<String>, pub latitude: Option<f64>, pub media: Option<f64>, pub amplitude: Option<f64>, pub chuva: Option<f64>, pub estacao: Option<f64>, pub diaria: Option<f64>, pub vento: Option<f64> }

const MEIO: [f64; 12] = [15., 46., 74., 105., 135., 166., 196., 227., 258., 288., 319., 349.];
const DIAS: [f64; 12] = [31., 28., 31., 30., 31., 30., 31., 31., 30., 31., 30., 31.];

#[derive(Clone, Copy, Default)]
pub struct Dia { pub t: f64, pub amplitude: f64, pub chuva: f64, pub ra: f64, pub rs: f64, pub horas: f64, pub doano: f64 }

#[derive(Clone)]
pub struct Regime { pub nome: String, pub latitude: f64, pub media: f64, pub amplitude: f64, pub chuva: f64, pub estacao: f64, pub diaria: f64, pub vento: f64 }
impl Regime {
    pub fn sul(&self) -> bool { self.latitude < 0.0 }
    fn onda(&self, dia: f64) -> f64 { (std::f64::consts::TAU * (dia - if self.sul() { 15.0 } else { 197.0 }) / 365.0).cos() }
    /// Valores médios desse dia do ano (1..365), ao nível do mar.
    pub fn normal(&self, dia: f64) -> Dia {
        let (ra, horas) = leis::radiacao_topo(self.latitude, dia);
        let o = self.onda(dia);
        Dia { t: self.media + self.amplitude * o, chuva: self.chuva / 365.0 * (1.0 + self.estacao * o), amplitude: self.diaria, ra, rs: leis::radiacao_solo(ra, self.diaria), horas, doano: dia }
    }
}
pub struct Clima { pub regime: Regime, pub temperatura: Vec<f32>, pub chuva: Vec<f32>, pub pet: Vec<f32>, pub orografia: Vec<f32>, pub koppen: Vec<String>, pub bioma: Vec<u8>, pub biomas: Vec<String> }

/// Os limites aproximam o diagrama de Whittaker (1975); os verões secos de Köppen dão o mediterrânico.
pub fn classificar(t: f64, p: f64, k: &str) -> &'static str {
    let b = k.as_bytes();
    if k == "EF" { return "gelo"; }
    if k == "ET" || t < -5.0 { return "tundra"; }
    if b[0] == b'B' {
        return if b[1] == b'W' { if t >= 15.0 { "deserto" } else { "desertoFrio" } } else if t >= 20.0 { "savana" } else if b[2] == b'k' || t < 16.0 { "pradaria" } else { "matoMediterranico" };
    }
    if t >= 20.0 { return if p >= 1900.0 { "florestaTropical" } else if p >= 450.0 { "savana" } else { "deserto" }; }
    if (b[0] == b'C' || b[0] == b'D') && b[1] == b's' && t > 8.0 { return "matoMediterranico"; }
    if t < 3.5 { return if p < 250.0 { "tundra" } else { "taiga" }; }
    if p < 250.0 + 12.0 * t { return "pradaria"; }
    if p > 1700.0 { "florestaHumidaTemperada" } else { "florestaTemperada" }
}
pub fn criar(g: &Geologia, o: &OpcoesClima) -> Result<Clima, String> {
    let todos: Map<String, Value> = serde_json::from_str(include_str!("../dados/climas.json")).unwrap();
    let nome = o.clima.clone().unwrap_or("temperadoOceanico".into());
    let b = todos.get(&nome).ok_or_else(|| format!("clima desconhecido: {nome}. Há: {}", todos.keys().cloned().collect::<Vec<_>>().join(", ")))?;
    let v = |k: &str, x: Option<f64>| x.unwrap_or_else(|| b[k].as_f64().unwrap());
    let r = Regime { latitude: v("latitude", o.latitude), media: v("media", o.media), amplitude: v("amplitude", o.amplitude), chuva: v("chuva", o.chuva), estacao: v("estacao", o.estacao), diaria: v("diaria", o.diaria), vento: o.vento.unwrap_or(270.0), nome };
    if r.latitude.abs() > 90.0 || r.chuva <= 0.0 || r.diaria <= 0.0 || r.estacao.abs() > 1.0 || r.amplitude < 0.0 || !r.media.is_finite() { return Err("clima impossível: latitude -90..90, chuva e diaria acima de 0, estacao -1..1, amplitude 0 ou mais".into()); }
    let (n, t) = (g.n, g.n * g.n);
    // chuva de montanha: o ar sobe, chove e segue mais seco
    let ang = r.vento.to_radians();
    let (wx, wy) = (-ang.sin(), ang.cos());
    let mut ordem: Vec<usize> = (0..t).collect();
    let proj = |c: usize| (c % n) as f64 * wx + (c / n) as f64 * wy;
    ordem.sort_by(|&a, &b| proj(a).total_cmp(&proj(b)).then(a.cmp(&b)));
    let m = wx.abs().max(wy.abs());
    let (px, py) = (wx / m, wy / m);
    let solo = |c: usize| (g.altura[c] as f64).max(0.0);
    let (mut humido, mut fator, mut soma, mut terra) = (vec![0.0; t], vec![0.0; t], 0.0, 0.0f64);
    for &c in &ordem {
        let (x, y) = (((c % n) as f64 - px).round(), ((c / n) as f64 - py).round());
        let a = (x >= 0.0 && y >= 0.0 && x < n as f64 && y < n as f64).then(|| y as usize * n + x as usize);
        let (q, sobe): (f64, f64) = a.map_or((1.0, 0.0), |a| (humido[a], (solo(c) - solo(a)).max(0.0)));
        let chove = q * (0.35 + (sobe / 120.0).clamp(0.0, 2.0));
        fator[c] = chove;
        humido[c] = (q - chove * 3.2 / n as f64 + (1.0 - q) * 2.2 / n as f64 + if g.mar[c] { 0.02 } else { 0.0 }).clamp(0.15, 1.0);
        if !g.mar[c] { soma += chove; terra += 1.0; }
    }
    for _ in 0..3 { for y in 1..n - 1 { for x in 1..n - 1 { let c = y * n + x; fator[c] = (fator[c] * 2.0 + fator[c - 1] + fator[c + 1] + fator[c - n] + fator[c + n]) / 6.0; } } }
    let media = soma / terra.max(1.0);
    let biomas: Vec<String> = serde_json::from_str::<Map<String, Value>>(include_str!("../dados/biomas.json")).unwrap().keys().cloned().collect();
    let mut k = Clima { regime: r, temperatura: vec![0.0; t], chuva: vec![0.0; t], pet: vec![0.0; t], orografia: vec![0.0; t], koppen: Vec::with_capacity(t), bioma: vec![0; t], biomas };
    for c in 0..t {
        k.orografia[c] = (fator[c] / media).clamp(0.25, 3.0) as f32;
        let frio = -0.0065 * solo(c);
        let (tm, pm, em) = k.mensal(frio, k.orografia[c] as f64);
        let (tt, pp) = (k.regime.media + frio, pm.iter().sum::<f64>());
        k.temperatura[c] = tt as f32; k.chuva[c] = pp as f32; k.pet[c] = em.iter().sum::<f64>() as f32;
        let kp = leis::koppen(&tm, &pm, k.regime.sul());
        let b = if g.mar[c] { "mar" } else if g.lago[c] > 0.0 { "agua" } else { classificar(tt, pp, &kp) };
        k.bioma[c] = k.biomas.iter().position(|x| x == b).unwrap() as u8;
        k.koppen.push(kp);
    }
    Ok(k)
}
impl Clima {
    /// Temperatura, chuva e evapotranspiração de cada mês, com um desvio de temperatura e um fator de chuva.
    pub fn mensal(&self, frio: f64, chuva: f64) -> ([f64; 12], [f64; 12], [f64; 12]) {
        let (mut t, mut p, mut e) = ([0.0; 12], [0.0; 12], [0.0; 12]);
        for i in 0..12 { let d = self.regime.normal(MEIO[i]); t[i] = d.t + frio; p[i] = d.chuva * DIAS[i] * chuva; e[i] = leis::evapotranspiracao(d.ra, t[i], self.regime.diaria) * DIAS[i]; }
        (t, p, e)
    }
}
/// Tempo de cada dia. Chuva: cadeia de Markov com quantidades exponenciais (Richardson 1981). Temperatura: AR(1).
pub struct Tempo { s: Sorte, molhado: bool, anomalia: f64 }
impl Tempo {
    pub fn novo(semente: &str) -> Self { Tempo { s: Sorte::nova(&format!("{semente}-tempo")), molhado: false, anomalia: 0.0 } }
    pub fn dia(&mut self, r: &Regime, d: u32) -> Dia {
        let m = r.normal((d % 365) as f64 + 1.0);
        let f = (0.04 + m.chuva * 0.11).clamp(0.02, 0.75);
        let pmm = f + 0.25 * (1.0 - f);
        self.molhado = { let p = if self.molhado { pmm } else { f * (1.0 - pmm) / (1.0 - f) }; self.s.chance(p) };
        let chuva = if self.molhado { -(1.0 - self.s.n()).ln() * m.chuva / f } else { 0.0 };
        self.anomalia = 0.75 * self.anomalia + self.s.normal() * 1.9;
        let amplitude = r.diaria * if self.molhado { 0.65 } else { 1.12 };
        Dia { t: m.t + self.anomalia, amplitude, chuva, rs: leis::radiacao_solo(m.ra, amplitude), ..m }
    }
}
