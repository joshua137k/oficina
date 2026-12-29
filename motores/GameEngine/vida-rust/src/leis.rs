//! Leis publicadas de geologia, clima, plantas, fisiologia, locomoção e ecologia.
//! As fichas (fórmula, unidades, limites, fonte e grau de confiança) estão em dados/leis.json.
use serde_json::{json, Value};
use std::f64::consts::PI;

// ---------- geologia ----------
pub fn erosao_fluvial(k: f64, area: f64, declive: f64) -> f64 { k * area.sqrt() * declive }
pub fn producao_solo(h: f64) -> f64 { 7.7e-5 * (-h / 0.23).exp() }
pub fn largura_rio(q: f64) -> f64 { 4.0 * q.sqrt() }
pub fn fundo_rio(q: f64) -> f64 { 0.3 * q.powf(0.4) }
pub struct AguaSolo { pub murchidao: f64, pub campo: f64, pub saturacao: f64, pub condutividade: f64 }
pub fn agua_solo(s: f64, c: f64, om: f64) -> AguaSolo {
    let w = -0.024 * s + 0.487 * c + 0.006 * om + 0.005 * s * om - 0.013 * c * om + 0.068 * s * c + 0.031;
    let murchidao = (w + 0.14 * w - 0.02).max(0.01);
    let k = -0.251 * s + 0.195 * c + 0.011 * om + 0.006 * s * om - 0.027 * c * om + 0.452 * s * c + 0.299;
    let campo = k + 1.283 * k * k - 0.374 * k - 0.015;
    let t = 0.278 * s + 0.034 * c + 0.022 * om - 0.018 * s * om - 0.027 * c * om - 0.584 * s * c + 0.078;
    let saturacao = campo + t + 0.636 * t - 0.107 - 0.097 * s + 0.043;
    let lambda = (campo.ln() - murchidao.ln()) / (1500f64.ln() - 33f64.ln());
    AguaSolo { murchidao, campo, saturacao, condutividade: 1930.0 * (saturacao - campo).max(0.0).powf(3.0 - lambda) }
}
// ---------- clima ----------
pub fn temperatura_altitude(t0: f64, z: f64) -> f64 { t0 - 0.0065 * z }
/// (Ra em MJ/m²/dia, horas de luz)
pub fn radiacao_topo(latitude: f64, dia: f64) -> (f64, f64) {
    let (phi, a) = (latitude.to_radians(), 2.0 * PI * dia / 365.0);
    let (dr, d) = (1.0 + 0.033 * a.cos(), 0.409 * (a - 1.39).sin());
    let ws = (-phi.tan() * d.tan()).clamp(-1.0, 1.0).acos();
    let ra = 24.0 * 60.0 / PI * 0.082 * dr * (ws * phi.sin() * d.sin() + phi.cos() * d.cos() * ws.sin());
    (ra.max(0.0), 24.0 / PI * ws)
}
pub fn radiacao_solo(ra: f64, amplitude: f64) -> f64 { (0.16 * amplitude.sqrt()).min(0.75) * ra }
pub fn evapotranspiracao(ra: f64, t: f64, amplitude: f64) -> f64 { (0.0023 * 0.408 * ra * (t + 17.8) * amplitude.sqrt()).max(0.0) }
pub fn budyko(pet: f64, p: f64) -> f64 { let x = pet / p.max(1e-6); if x < 1e-6 { 0.0 } else { (x * (1.0 / x).tanh() * (1.0 - (-x).exp())).sqrt() } }
pub fn koppen(t: &[f64; 12], p: &[f64; 12], sul: bool) -> String {
    let verao = |m: usize| (3..9).contains(&m) != sul;
    let soma = |f: &dyn Fn(usize) -> bool| (0..12).filter(|&m| f(m)).map(|m| p[m]).sum::<f64>();
    let ext = |f: &dyn Fn(usize) -> bool, max: bool| (0..12).filter(|&m| f(m)).map(|m| p[m]).fold(if max { f64::MIN } else { f64::MAX }, |a, b| if max { a.max(b) } else { a.min(b) });
    let (map, mat) = (p.iter().sum::<f64>(), t.iter().sum::<f64>() / 12.0);
    let (hot, cold) = (t.iter().cloned().fold(f64::MIN, f64::max), t.iter().cloned().fold(f64::MAX, f64::min));
    let m10 = t.iter().filter(|&&x| x >= 10.0).count();
    let inv = |m: usize| !verao(m);
    let (pv, pi) = (soma(&verao), soma(&inv));
    let limiar = if pi >= 0.7 * map { 2.0 * mat } else if pv >= 0.7 * map { 2.0 * mat + 28.0 } else { 2.0 * mat + 14.0 };
    if hot < 10.0 { return if hot > 0.0 { "ET" } else { "EF" }.into(); }
    if map < 10.0 * limiar { return format!("B{}{}", if map < 5.0 * limiar { "W" } else { "S" }, if mat >= 18.0 { "h" } else { "k" }); }
    if cold >= 18.0 { let s = ext(&|_| true, false); return if s >= 60.0 { "Af" } else if s >= 100.0 - map / 25.0 { "Am" } else { "Aw" }.into(); }
    let sv = ext(&verao, false);
    let s = sv < 40.0 && sv < ext(&inv, true) / 3.0;
    let w = ext(&inv, false) < ext(&verao, true) / 10.0;
    let ch = if s && w { if pv > pi { "w" } else { "s" } } else if s { "s" } else if w { "w" } else { "f" };
    let ca = if hot >= 22.0 { "a" } else if m10 >= 4 { "b" } else if cold < -38.0 { "d" } else { "c" };
    format!("{}{}{}", if cold > 0.0 { "C" } else { "D" }, ch, ca)
}
// ---------- plantas ----------
pub fn miami(t: f64, p: f64) -> f64 { (3000.0 / (1.0 + (1.315 - 0.119 * t).exp())).min(3000.0 * (1.0 - (-0.000664 * p).exp())) }
pub fn luz_interceptada(lai: f64) -> f64 { 1.0 - (-0.5 * lai).exp() }
pub fn biomassa_arvore(rho: f64, d: f64, h: f64) -> f64 { 0.0673 * (rho * d * d * h).powf(0.976) }
pub fn altura_arvore(d: f64, hmax: f64) -> f64 { 1.3 + (hmax - 1.3) * (1.0 - (-d / (hmax - 1.3)).exp()) }
pub fn autodesbaste(d: f64) -> f64 { 900.0 * (d / 25.4).powf(-1.605) }
pub fn decomposicao(k15: f64, t: f64) -> f64 { if t < -5.0 { 0.0 } else { k15 * 2f64.powf((t - 15.0) / 10.0) } }
// ---------- fisiologia (M em kg) ----------
pub fn metabolismo_basal(m: f64) -> f64 { 3.39 * m.powf(0.75) }
/// kJ por dia. Peixes dependem da temperatura da água.
pub fn metabolismo_campo(m: f64, classe: &str, t: f64) -> f64 {
    match classe {
        "peixe" | "amorfo" => metabolismo_temperatura(m, t) * 86.4 * 2.0,
        "ave" => 10.5 * (m * 1000.0).powf(0.681),
        "reptil" => 0.196 * (m * 1000.0).powf(0.889),
        _ => 4.82 * (m * 1000.0).powf(0.734),
    }
}
pub fn metabolismo_temperatura(m: f64, t: f64) -> f64 { 0.14 * m.powf(0.75) * (-0.65 / 8.617e-5 * (1.0 / (t + 273.15) - 1.0 / 293.15)).exp() }
pub fn condutancia(m: f64) -> f64 { 0.224 * m.powf(0.574) }
pub fn custo_frio(m: f64, t: f64) -> f64 { condutancia(m) * (38.0 - t).max(0.0) }
pub fn agua_diaria(m: f64, classe: &str) -> f64 { match classe { "ave" => 0.059 * m.powf(0.67), "mamifero" => 0.099 * m.powf(0.9), _ => 0.02 * m.powf(0.9) } }
pub fn gordura(m: f64) -> f64 { 0.075 * m.powf(1.19) }
pub fn gestacao(m: f64) -> f64 { 65.3 * m.powf(0.258) }
pub fn maturidade(m: f64, ave: bool) -> f64 { if ave { 45.0 * m.powf(0.37) } else { 591.0 * m.powf(0.32) } }
pub fn longevidade(m: f64) -> f64 { 11.8 * m.powf(0.2) }
pub fn massa_cria(m: f64) -> f64 { 0.0452 * m.powf(0.888) }
pub fn ninhada(m: f64) -> f64 { 2.45 * m.powf(-0.136) }
/// Crescimento (West et al. 2001) com a taxa k = a/(4·M^¼) por dia.
pub fn crescimento(t: f64, adulto: f64, cria: f64, k: f64) -> f64 { adulto * (1.0 - (1.0 - (cria / adulto).powf(0.25)) * (-k * t).exp()).powi(4) }
// ---------- locomoção ----------
pub fn velocidade_maxima(m: f64, modo: &str) -> f64 {
    let (a, b, h, i) = match modo { "voa" => (142.8, 0.24, 2.4, -0.72), "nada" => (11.2, 0.36, 19.5, -0.56), _ => (25.5, 0.26, 22.0, -0.6) };
    a * m.powf(b) * (1.0 - (-h * m.powf(i)).exp())
}
pub fn custo_transporte(m: f64) -> f64 { 10.7 * m.powf(-0.316) }
pub fn froude(v: f64, anca: f64) -> f64 { v * v / (9.81 * anca) }
pub fn passada(v: f64, anca: f64) -> f64 { 2.4 * anca * froude(v, anca).powf(0.34) }
pub fn raio_curva(v: f64, mu: f64) -> f64 { v * v / (mu * 9.81) }
// ---------- ecologia ----------
pub fn densidade_herbivoros(m: f64) -> f64 { 10f64.powf(4.23) * (m * 1000.0).powf(-0.75) }
pub fn biomassa_predador(presas: f64) -> f64 { presas * 0.009 }
pub fn presa_tipica(m: f64, grupo: f64) -> [f64; 2] { if m < 21.5 { [m * 0.002, m * 1.2] } else { [m * 0.03, m * if grupo > 2.0 { 8.0 } else { 2.0 }] } }
pub fn area_vital(m: f64, carnivoro: bool) -> f64 { (if carnivoro { 1.39 * m.powf(1.39) } else { 0.032 * m.powf(0.998) }).min(500.0) }
pub fn percurso_diario(m: f64, carnivoro: bool) -> f64 { if carnivoro { 3.87 * m.powf(0.22) } else { 1.04 * m.powf(0.25) } }
pub fn distancia_fuga(vp: f64, v: f64) -> f64 { 8.0 + 30.0 * (vp / v.max(0.1) - 0.5).max(0.15) }

// ---------- ficção com contas certas ----------
/// kJ por «grama» de mana (a unidade é nossa: vale o mesmo que 1 g de comida muito rica)
pub const KJ_MANA: f64 = 20.0;
/// Fluxo de mana em W/m²: o calor que sai da Terra (0,07 W/m² em média nos continentes) vezes o que a rocha faz.
pub fn fluxo_mana(intensidade: f64, rocha: &str) -> f64 { 0.07 * intensidade * match rocha { "granito" => 1.6, "basalto" => 1.4, "quartzito" => 1.3, "xisto" => 1.0, "aluviao" => 0.6, _ => 0.8 } }
pub fn reserva_mana(m: f64) -> f64 { gordura(m) * 39300.0 * 0.1 }
pub fn metano_dia(m: f64) -> f64 { 0.2 * (m / 600.0).powf(0.75) }
/// (velocidade mínima m/s, potência precisa W, potência que o músculo aguenta W)
pub fn voo(m: f64, envergadura: f64) -> (f64, f64, f64) {
    let area = envergadura * envergadura / 9.0; // alongamento 9
    let v = (2.0 * m * 9.81 / (1.225 * area * 1.4)).sqrt();
    (v, m * 9.81 * v / 14.0 * 1.2, m * 0.17 * 190.0 * m.powf(-1.0 / 6.0)) // asas grandes batem mais devagar, e o músculo dá menos por kg
}
pub fn catalogo() -> serde_json::Map<String, Value> { serde_json::from_str(include_str!("../dados/leis.json")).expect("leis.json") }

/// Calcula uma lei pelo nome, com argumentos por nome. Os que faltam usam o valor entre parênteses em «argumentos».
pub fn calcular(id: &str, a: &Value) -> Result<Value, String> {
    let f = |n: &str, d: f64| a.get(n).and_then(Value::as_f64).unwrap_or(d);
    let need = |n: &str| a.get(n).and_then(Value::as_f64).ok_or_else(|| format!("«{id}» precisa de «{n}» (número)"));
    let t = |n: &str, d: &str| a.get(n).and_then(Value::as_str).unwrap_or(d).to_string();
    let b = |n: &str| a.get(n).and_then(Value::as_bool).unwrap_or(false);
    let lista = |n: &str| -> Result<[f64; 12], String> {
        let v: Vec<f64> = a.get(n).and_then(Value::as_array).map(|v| v.iter().filter_map(Value::as_f64).collect()).unwrap_or_default();
        v.try_into().map_err(|_| format!("«{n}» tem de ter 12 números"))
    };
    Ok(match id {
        "erosaoFluvial" => json!(need("K")? * need("area")?.powf(f("m", 0.5)) * need("declive")?.powf(f("n", 1.0))),
        "difusaoEncosta" => json!(need("D")? * need("laplaciano")?),
        "producaoSolo" => json!(producao_solo(need("h")?)),
        "larguraRio" => json!(f("a", 4.0) * need("Q")?.sqrt()),
        "fundoRio" => json!(f("c", 0.3) * need("Q")?.powf(0.4)),
        "aguaSolo" => { let r = agua_solo(need("areia")?, need("argila")?, f("materiaOrganica", 2.5)); json!({ "murchidao": r.murchidao, "campo": r.campo, "saturacao": r.saturacao, "condutividade": r.condutividade }) }
        "gradienteTermico" => json!(temperatura_altitude(need("T0")?, need("z")?)),
        "radiacaoTopo" => { let r = radiacao_topo(need("latitude")?, need("dia")?); json!({ "Ra": r.0, "horasDia": r.1 }) }
        "radiacaoSolo" => json!(radiacao_solo(need("Ra")?, need("amplitude")?)),
        "evapotranspiracao" => json!(evapotranspiracao(need("Ra")?, need("T")?, need("amplitude")?)),
        "budyko" => json!(budyko(need("pet")?, need("chuva")?)),
        "koppen" => json!(koppen(&lista("T")?, &lista("P")?, b("sul"))),
        "miami" => json!(miami(need("T")?, need("P")?)),
        "luzInterceptada" => json!(1.0 - (-f("k", 0.5) * need("lai")?).exp()),
        "eficienciaLuz" => json!(need("eps")? * need("fpar")? * need("par")? * f("limites", 1.0)),
        "biomassaArvore" => json!(biomassa_arvore(need("densidade")?, need("D")?, need("H")?)),
        "alturaArvore" => json!(altura_arvore(need("D")?, need("Hmax")?)),
        "autodesbaste" => json!(f("SDI", 900.0) * (need("D")? / 25.4).powf(-1.605)),
        "ramosDaVinci" => { let d = f("delta", 2.0); json!(a.get("filhos").and_then(Value::as_array).ok_or("«ramosDaVinci» precisa de «filhos» (lista)")?.iter().filter_map(Value::as_f64).map(|x| x.powf(d)).sum::<f64>().powf(1.0 / d)) }
        "decomposicao" => json!(decomposicao(need("k15")?, need("T")?)),
        "metabolismoBasal" => json!(metabolismo_basal(need("M")?)),
        "metabolismoCampo" => json!(metabolismo_campo(need("M")?, &t("classe", "mamifero"), f("T", 15.0))),
        "metabolismoTemperatura" => json!(metabolismo_temperatura(need("M")?, need("T")?)),
        "condutancia" => json!(condutancia(need("M")?)),
        "custoFrio" => json!(custo_frio(need("M")?, need("T")?)),
        "aguaDiaria" => json!(agua_diaria(need("M")?, &t("classe", "mamifero"))),
        "gordura" => json!(gordura(need("M")?)),
        "crescimento" => { let m = need("M")?; json!(crescimento(need("t")?, m, need("m0")?, need("a")? / (4.0 * m.powf(0.25)))) }
        "gestacao" => json!(gestacao(need("M")?)),
        "maturidade" => json!(maturidade(need("M")?, t("classe", "mamifero") == "ave")),
        "longevidade" => json!(longevidade(need("M")?)),
        "massaCria" => json!(massa_cria(need("M")?)),
        "ninhada" => json!(ninhada(need("M")?)),
        "velocidadeMaxima" => json!(velocidade_maxima(need("M")?, &t("modo", "corre"))),
        "custoTransporte" => json!(custo_transporte(need("M")?)),
        "froude" => json!(froude(need("v")?, need("anca")?)),
        "passada" => json!(passada(need("v")?, need("anca")?)),
        "curva" => json!(raio_curva(need("v")?, f("mu", 0.8))),
        "folego" => { let (v, vc) = (need("v")?, need("vc")?); if v <= vc { Value::Null } else { json!(need("D")? / (v - vc)) } }
        "densidadeHerbivoros" => json!(densidade_herbivoros(need("M")?)),
        "biomassaPredador" => json!(biomassa_predador(need("presasKg")?)),
        "presaTipica" => json!(presa_tipica(need("M")?, f("grupo", 1.0))),
        "areaVital" => json!(area_vital(need("M")?, b("carnivoro"))),
        "percursoDiario" => json!(percurso_diario(need("M")?, b("carnivoro"))),
        "encontros" => json!(2.0 * need("d")? * need("v")? * need("D")?),
        "holling2" => { let (n, k, h) = (need("N")?, need("a")?, need("h")?); json!(k * n / (1.0 + k * h * n)) }
        "holling3" => { let (n, k, h) = (need("N")?, need("a")?, need("h")?); json!(k * n * n / (1.0 + k * h * n * n)) }
        "distanciaFuga" => json!(distancia_fuga(need("vPredador")?, need("vPresa")?)),
        "fluxoMana" => json!(fluxo_mana(f("intensidade", 1.0), &t("rocha", "granito"))),
        "reservaMana" => { let m = need("M")?; json!({ "reservaKJ": reserva_mana(m), "recuperaW": metabolismo_basal(m) * 0.5, "horasParaEncher": reserva_mana(m) * 1000.0 / (metabolismo_basal(m) * 0.5) / 3600.0 }) }
        "feitico" => {
            let tipo = t("tipo", "");
            let util = match tipo.as_str() { // kJ de trabalho verdadeiro
                "levitar" => need("M")? * 9.81 * need("altura")? / 1000.0,
                "empurrar" | "escudo" => 0.5 * need("M")? * need("v")?.powi(2) / 1000.0,
                "aquecer" => need("agua")? * 4.18 * need("graus")?,
                "ferver" => { let a = need("agua")?; a * (4.18 * (100.0 - f("T", 20.0)) + 2257.0) }
                "gelar" => { let a = need("agua")?; a * (4.18 * f("T", 20.0) + 334.0) / 3.0 } // máquina frigorífica: tira 3 kJ por cada kJ gasto
                "curar" => need("tecido")? * 7000.0,
                "luz" => need("lumens")? / 683.0 * need("segundos")? / 1000.0,
                "raio" => 3000.0 * need("metros")? * f("carga", 0.001), // 3 MV/m para rasgar o ar × carga em coulombs
                _ => return Err("«feitico»: tipo tem de ser levitar, empurrar, escudo, aquecer, ferver, gelar, curar, luz ou raio".into()),
            };
            let k = util / f("eficiencia", 0.3).clamp(0.01, 1.0);
            let m = f("Mago", 70.0);
            json!({ "utilKJ": util, "manaKJ": k, "calorPerdidoKJ": k - util, "mana": k / KJ_MANA, "fracaoDaReserva": k / reserva_mana(m), "aqueceOMagoGraus": (k - util) / (m * 3.5) })
        }
        "soproFogo" => { let (m, q) = (need("M")?, need("combustivel")?); let s = f("segundos", 3.0); json!({ "energiaMJ": q * 50.0, "potenciaMW": q * 50.0 / s, "litrosDeGas": q / 0.657 * 1000.0, "diasParaRepor": q / metano_dia(m), "alcanceM": 6.0 * (q * 50.0 / s).powf(0.4) }) }
        "vooGigante" => { let m = need("M")?; let env = f("envergadura", 1.74 * m.powf(1.0 / 3.0)); let (v, p, d) = voo(m, env); json!({ "envergadura": env, "velocidadeMinima": v, "potenciaPrecisa": p, "potenciaMuscular": d, "voaSemMagia": p <= d, "manaW": (p - d).max(0.0), "manaPorHora": (p - d).max(0.0) * 3.6 / KJ_MANA }) }
        "escalaCorpo" => { let k = need("fator")?; json!({ "massa": k.powi(3), "forcaDoOsso": k.powi(2), "pressaoNosOssos": k, "calorPorKg": 1.0 / k, "velocidadeDeQueda": k.sqrt() }) }
        "tamanhoSlime" => { let l = (8.0 * f("D", 2e-9) * f("oxigenio", 0.26) / f("consumo", 1e-3)).sqrt(); json!({ "espessuraMaximaMm": l * 1000.0 }) }
        "regeneracao" => { let (q, m) = (need("tecido")?, need("M")?); let w = metabolismo_basal(m) * f("esforco", 0.5); json!({ "energiaMJ": q * 7.0, "diasSemMana": q * 7e6 / w / 86400.0, "mana": q * 7000.0 / KJ_MANA }) }
        "especiesArea" => json!(f("c", 10.0) * need("A")?.powf(f("z", 0.25))),
        "transferenciaTrofica" => json!(need("energia")? * 0.1f64.powf(f("niveis", 1.0))),
        _ => return Err(format!("lei desconhecida: {id}")),
    })
}
