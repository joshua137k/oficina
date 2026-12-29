//! VIDA: a biblioteca de conhecimento do GameEngine sobre a Terra e os seres vivos (e alguns que não existem).
//! Uma só porta: chamar({ "op": ..., ... }) em JSON. O que muda a cada fotograma lê-se direto da memória (vista_*).
pub mod clima; pub mod ecossistema; pub mod especies; pub mod flora; pub mod genetica; pub mod geologia; pub mod habitat; pub mod leis; pub mod locomocao; pub mod populacoes; pub mod sorte;

use ecossistema::Mundo;
use habitat::Habitat;
use serde_json::{json, Map, Value};
use std::cell::RefCell;
use std::collections::BTreeMap;

pub const VERSAO: &str = "1.0.0";
#[derive(Default)]
struct Estado { mundos: BTreeMap<u32, Mundo>, habitats: BTreeMap<u32, Habitat>, seguinte: u32, saida: Vec<u8>, camada: Vec<f32> }
thread_local! { static E: RefCell<Estado> = RefCell::new(Estado::default()); }

fn json_de(s: &str) -> Value { serde_json::from_str(s).unwrap() }
fn sem_acentos(s: &str) -> String { s.to_lowercase().chars().map(|c| match c { 'á' | 'à' | 'â' | 'ã' => 'a', 'é' | 'ê' => 'e', 'í' => 'i', 'ó' | 'ô' | 'õ' => 'o', 'ú' => 'u', 'ç' => 'c', c => c }).collect() }

pub const OPS: [(&str, &str); 34] = [
    ("ajuda", "esta lista"),
    ("leis", "{ procurar?, area? } fichas das leis: fórmula, unidades, validade, fonte e confiança"),
    ("lei", "{ id, args } calcula uma lei"),
    ("especies", "{ bioma?, fantasticos? } lista curta; fantasticos: true só as de ficção, false só as reais"),
    ("especie", "{ especie } ficha completa; aceita uma ficha tua (só massa e dieta são obrigatórias)"),
    ("estudos", "{ procurar? } estudos usados, com ligação e o que dizem"),
    ("arvores", "fichas das árvores"), ("rochas", "fichas das rochas"), ("climas", "climas prontos"), ("biomas", "biomas e cores"), ("comidas", "energia, água e azoto de cada comida"),
    ("esqueleto", "{ especie, diametro, altura?, semente?, niveis? } tronco e ramos de uma árvore"),
    ("passada", "{ especie?, anca?, velocidade } andamento, comprimento da passada e posição das patas num ciclo"),
    ("modelo", "{ tipo, ... } modelos clássicos de populações: logistico, lotkaVolterra, sir, zombies..."),
    ("teia", "{ especies: [...] } quem come quem"),
    ("mundo", "{ semente, geologia, clima, amadurecer, especies, reino, mana, agentes, imigracao } cria um mundo; devolve { id, resumo }"),
    ("povoar", "{ mundo, especies }"), ("passo", "{ mundo, dias }"), ("estado", "{ mundo }"), ("resumo", "{ mundo }"), ("historico", "{ mundo, desde? } [dia, animais de cada espécie] de 10 em 10 dias"),
    ("eventos", "{ mundo | habitat, limpar? }"), ("avaliar", "{ mundo } diz quem persiste e porquê"), ("camadas", "nomes dos mapas"), ("camada", "{ mundo | habitat, nome } um mapa; em JS vem como Float32Array"),
    ("casa", "{ mundo | habitat, casa | x, z } tudo sobre um sítio"), ("arvoresDaCasa", "{ mundo | habitat, casa, maximo? } posição e tamanho de cada árvore"),
    ("habitat", "{ semente, clima, geologia, especies, reino, mana, escala, escalaVida, dia, hora, limite } animais vivos em tempo real; devolve { id, campos, acoes, ... }"),
    ("por", "{ habitat, especie, quantos, x?, z? }"), ("agente", "{ habitat, id } estado de um animal e porque faz o que faz"), ("ambiente", "{ habitat } hora, luz, tempo, estação, carcaças"),
    ("ameacas", "{ habitat, lista: [{ x, z, v, raio, massa }] } o jogador, um carro ou um tiro: uns fogem, os corajosos avisam e atacam"), ("matar", "{ habitat, id }"), ("libertar", "{ mundo | habitat }"),
];

fn chamar_valor(st: &mut Estado, p: &Value) -> Result<Value, String> {
    let op = p.get("op").and_then(Value::as_str).ok_or("falta «op»")?;
    let num = |k: &str| p.get(k).and_then(Value::as_f64);
    let txt = |k: &str| p.get(k).and_then(Value::as_str);
    let id = |k: &str| num(k).map(|x| x as u32).ok_or_else(|| format!("«{op}» precisa de «{k}» (o id)"));
    macro_rules! mundo { () => {{ let i = id("mundo")?; st.mundos.get_mut(&i).ok_or_else(|| format!("não há mundo {i}"))? }}; }
    macro_rules! hab { () => {{ let i = id("habitat")?; st.habitats.get_mut(&i).ok_or_else(|| format!("não há habitat {i}"))? }}; }
    macro_rules! um { () => { if p.get("habitat").is_some() { &mut hab!().m } else { mundo!() } }; }
    let filtra = |m: Map<String, Value>| -> Value {
        let q = txt("procurar").map(sem_acentos);
        let area = txt("area");
        Value::Object(m.into_iter().filter(|(k, v)| q.as_ref().map_or(true, |q| { let t = sem_acentos(&format!("{k} {v}")); q.split_whitespace().all(|w| t.contains(w)) }) && area.map_or(true, |a| v["area"] == a)).collect())
    };
    Ok(match op {
        "ajuda" => json!({ "versao": VERSAO, "ops": OPS.iter().map(|(a, b)| (a.to_string(), json!(b))).collect::<Map<_, _>>() }),
        "leis" => filtra(leis::catalogo()),
        "lei" => { let i = txt("id").ok_or("«lei» precisa de «id»")?; let f = leis::catalogo(); let v = leis::calcular(i, p.get("args").unwrap_or(&Value::Null)).map_err(|e| f.get(i).map_or(e.clone(), |x| format!("{e}. Argumentos: {}", x["argumentos"])))?; json!({ "valor": v, "unidades": f[i]["unidades"], "confianca": f[i]["confianca"], "fonte": f[i]["fonte"] }) }
        "especies" => {
            let l = match txt("bioma") { Some(b) => especies::do_bioma(b), None => especies::todas() };
            let f = p.get("fantasticos").and_then(Value::as_bool);
            json!(l.iter().filter(|e| f.map_or(true, |f| f == e.fantastico)).map(|e| json!({ "id": e.id, "nome": e.nome, "cientifico": e.cientifico, "massa": e.massa, "nivelTrofico": e.nivel_trofico, "classe": e.classe, "biomas": e.biomas, "reinos": e.reinos, "fantastico": e.fantastico })).collect::<Vec<_>>())
        }
        "especie" => {
            let e = especies::resolver(p.get("especie").ok_or("«especie» precisa de «especie» (nome ou ficha)")?)?;
            let todas = especies::todas();
            let mut v = serde_json::to_value(&e).unwrap();
            let o = v.as_object_mut().unwrap();
            if !e.densidade_max.is_finite() { o.insert("densidadeMax".into(), Value::Null); }
            o.insert("come".into(), json!(todas.iter().filter(|x| e.caca(x)).map(|x| &x.id).collect::<Vec<_>>()));
            o.insert("comidaPor".into(), json!(todas.iter().filter(|x| x.caca(&e)).map(|x| &x.id).collect::<Vec<_>>()));
            o.insert("gastoKJdia".into(), json!(leis::metabolismo_campo(e.massa, &e.classe, 15.0)));
            o.insert("aguaLitrosDia".into(), json!(leis::agua_diaria(e.massa, &e.classe)));
            let est = json_de(include_str!("../dados/estudos.json"));
            o.insert("estudos".into(), json!(e.estudos.iter().map(|k| est[k].clone()).collect::<Vec<_>>()));
            v
        }
        "estudos" => filtra(json_de(include_str!("../dados/estudos.json")).as_object().unwrap().clone()),
        "arvores" => json_de(include_str!("../dados/arvores.json")), "rochas" => json_de(include_str!("../dados/rochas.json")), "climas" => json_de(include_str!("../dados/climas.json")), "biomas" => json_de(include_str!("../dados/biomas.json")), "comidas" => json_de(include_str!("../dados/comida.json")),
        "esqueleto" => flora::esqueleto(txt("especie").unwrap_or("carvalho"), num("diametro").unwrap_or(40.0), num("altura"), txt("semente").unwrap_or("1"), num("niveis").unwrap_or(4.0) as u32)?,
        "passada" => {
            let (anca, pernas) = match p.get("especie") { Some(e) => { let e = especies::resolver(e)?; (e.anca, e.pernas as u32) } None => (num("anca").ok_or("«passada» precisa de «especie» ou «anca»")?, num("pernas").unwrap_or(4.0) as u32) };
            if !(anca > 0.0) { return Err("«anca» tem de ser maior do que zero".into()); }
            let v = num("velocidade").ok_or("«passada» precisa de «velocidade» em m/s")?;
            let (l, f) = locomocao::passada(v, anca);
            json!({ "anca": anca, "froude": leis::froude(v, anca), "andamento": (["parado", "passo", "trote", "galope"][locomocao::andamento(v, anca) as usize]), "comprimento": l, "porSegundo": f, "ciclo": (0..24).map(|i| json!(locomocao::patas(v, anca, i as f64 / 24.0, pernas))).collect::<Vec<_>>() })
        }
        "modelo" => populacoes::correr(p)?,
        "teia" => {
            let l: Vec<especies::Especie> = p.get("especies").and_then(Value::as_array).ok_or("«teia» precisa de «especies» (lista)")?.iter().map(especies::resolver).collect::<Result<_, _>>()?;
            json!(l.iter().map(|e| (e.id.clone(), json!({ "nivel": e.nivel_trofico, "plantas": flora::COMIDAS.iter().filter(|&&c| e.dieta.de(c) > 0.0).map(|c| format!("{c:?}").to_lowercase()).collect::<Vec<_>>(), "come": l.iter().filter(|x| e.caca(x)).map(|x| &x.id).collect::<Vec<_>>() }))).collect::<Map<_, _>>())
        }
        "mundo" => { let m = Mundo::novo(p)?; st.seguinte += 1; let r = m.resumo(); st.mundos.insert(st.seguinte, m); json!({ "id": st.seguinte, "resumo": r }) }
        "povoar" => { let l = p.get("especies").and_then(Value::as_array).ok_or("«povoar» precisa de «especies» (lista)")?.iter().map(|x| Ok((especies::resolver(x)?, x.get("quantos").and_then(Value::as_u64).map(|q| q as u32)))).collect::<Result<Vec<_>, String>>()?; let m = mundo!(); m.povoar(l)?; m.estado() }
        "passo" => { let d = num("dias").unwrap_or(1.0); if !(0.0..=36500.0).contains(&d) { return Err("«dias» vai de 0 a 36500".into()); } let m = mundo!(); for _ in 0..d as u32 { m.passo(); } json!({ "dia": m.dia }) }
        "estado" => mundo!().estado(), "resumo" => um!().resumo(), "avaliar" => mundo!().avaliar(),
        "historico" => { let d = num("desde").unwrap_or(-1.0) as f32; let m = mundo!(); json!({ "especies": m.especies.iter().map(|e| &e.id).collect::<Vec<_>>(), "linhas": m.historico.iter().filter(|h| h[0] > d).collect::<Vec<_>>() }) }
        "eventos" => { let limpa = p.get("limpar").and_then(Value::as_bool).unwrap_or(false); let v = if p.get("habitat").is_some() { &mut hab!().eventos } else { &mut mundo!().eventos }; let r = json!(v); if limpa { v.clear(); } r }
        "camadas" => json!(["altura", "declive", "rocha", "solo", "lago", "areia", "argila", "ph", "nutrientes", "caudal", "larguraRio", "temperatura", "chuva", "pet", "bioma", "agua", "erva", "arbustos", "folhas", "lenho", "frutos", "insetos", "algas", "mana", "neve", "aguaSolo", "npp", "arvore", "distAgua", "risco", "animais:<especie>"]),
        "camada" => { let nome = txt("nome").ok_or("«camada» precisa de «nome»")?; let m = um!(); let n = m.g.n; let v = m.camada(nome)?; let nomes = match nome { "rocha" => json!(m.g.nomes), "bioma" => json!(m.clima.biomas), "arvore" => json!(m.flora.arvores.iter().map(|a| &a.0).collect::<Vec<_>>()), _ => Value::Null }; let r = json!({ "casas": n, "celula": m.g.celula, "nomes": nomes, "valores": if p.get("semValores").is_some() { Value::Null } else { json!(v) } }); st.camada = v; r }
        "casa" => {
            let (c, x, z) = (num("casa"), num("x"), num("z"));
            let m = um!();
            let n = m.g.n;
            let c = match (c, x, z) { (Some(c), ..) => c as usize, (_, Some(x), Some(z)) => { let k = |v: f64| ((v / m.g.celula).max(0.0) as usize).min(n - 1); k(z) * n + k(x) } _ => return Err("«casa» precisa de «casa» ou de «x» e «z»".into()) };
            if c >= n * n { return Err(format!("casa fora do mapa (0 a {})", n * n - 1)); }
            let f = &m.flora.casas[c];
            json!({ "casa": c, "coluna": c % n, "linha": c / n, "altura": m.g.altura[c], "declive": m.g.declive[c], "rocha": m.g.nomes[m.g.rocha[c] as usize], "solo": m.g.solo[c], "ph": m.g.ph[c], "areia": m.g.areia[c], "argila": m.g.argila[c], "caudal": m.caudal[c], "agua": (["terra", "agua doce", "mar", "vedada"][f.aquatica as usize]), "distAguaKm": if m.dist_agua[c].is_finite() { json!(m.dist_agua[c]) } else { Value::Null },
                "temperatura": m.clima.temperatura[c], "chuva": m.clima.chuva[c], "koppen": m.clima.koppen[c], "bioma": m.clima.biomas[m.clima.bioma[c] as usize], "arvore": if f.especie == flora::SEM_ARVORE { Value::Null } else { json!(m.flora.arvores[f.especie as usize].0) },
                "erva": f.erva, "arbustos": f.arbusto, "folhas": f.folha, "lenho": f.lenho, "frutos": f.fruto, "insetos": f.insetos, "algas": f.algas, "mana": f.mana, "manaFluxoW": f.mana_fluxo, "neve": f.neve, "npp": f.npp, "azotoMineral": f.n_mineral, "azotoOrganico": f.n_organico,
                "animais": m.especies.iter().enumerate().map(|(i, e)| (e.id.clone(), m.animais.iter().filter(|a| a.casa as usize == c && a.esp as usize == i).map(|a| a.n).sum::<u32>())).filter(|x| x.1 > 0).map(|(k, v)| (k, json!(v))).collect::<Map<_, _>>() })
        }
        "arvoresDaCasa" => { let c = num("casa").ok_or("«arvoresDaCasa» precisa de «casa»")? as usize; let q = num("maximo").unwrap_or(400.0) as usize; let m = um!(); if c >= m.flora.casas.len() { return Err("casa fora do mapa".into()); } json!(flora::arvores_da_casa(&m.flora, m.g.celula, c, q.min(5000), &m.semente)) }
        "habitat" => {
            let h = Habitat::novo(p)?;
            st.seguinte += 1;
            let r = json!({ "id": st.seguinte, "tamanho": h.tamanho(), "casas": h.m.g.n, "celula": h.m.g.celula, "campos": habitat::CAMPOS, "acoes": habitat::ACOES, "passoVista": habitat::PASSO_VISTA, "especies": h.especies.iter().map(|e| json!({ "id": e.id, "nome": e.nome, "classe": e.classe, "massa": e.massa, "anca": e.anca, "pernas": e.pernas, "voa": e.voa, "fantastico": e.fantastico, "nivelTrofico": e.nivel_trofico })).collect::<Vec<_>>(), "resumo": h.m.resumo() });
            st.habitats.insert(st.seguinte, h); r
        }
        "por" => { let e = especies::resolver(p.get("especie").ok_or("«por» precisa de «especie»")?)?; let q = num("quantos").unwrap_or(1.0).clamp(0.0, 4000.0) as u32; let o = num("x").zip(num("z")); let h = hab!(); let ids = h.por(e, q, o)?; json!({ "ids": ids, "especies": h.especies.iter().map(|e| json!({ "id": e.id, "nome": e.nome, "classe": e.classe, "massa": e.massa, "anca": e.anca, "pernas": e.pernas, "voa": e.voa, "fantastico": e.fantastico, "nivelTrofico": e.nivel_trofico })).collect::<Vec<_>>() }) }
        "agente" => { let i = id("id")?; hab!().agente(i).unwrap_or(Value::Null) }
        "ambiente" => hab!().ambiente(),
        "ameacas" => { let l = p.get("lista").and_then(Value::as_array).cloned().unwrap_or_default(); let h = hab!(); h.ameacas = l.iter().map(|a| { let f = |k: &str, d: f64| a.get(k).and_then(Value::as_f64).unwrap_or(d); habitat::Ameaca { x: f("x", 0.0), z: f("z", 0.0), v: f("v", 0.0), raio: f("raio", 20.0), massa: f("massa", 70.0).max(0.1) } }).collect(); json!(h.ameacas.len()) }
        "matar" => { let i = id("id")?; json!(hab!().matar(i)) }
        "libertar" => { let a = num("mundo").map_or(false, |i| st.mundos.remove(&(i as u32)).is_some()); let b = num("habitat").map_or(false, |i| st.habitats.remove(&(i as u32)).is_some()); json!(a || b) }
        _ => return Err(format!("operação desconhecida: «{op}». Há: {}", OPS.map(|o| o.0).join(", "))),
    })
}
/// Porta para Rust: recebe e devolve JSON. { "ok": ... } ou { "erro": "..." }.
pub fn chamar_texto(pedido: &str) -> String {
    let r = serde_json::from_str::<Value>(pedido).map_err(|e| format!("JSON inválido: {e}")).and_then(|v| E.with(|e| chamar_valor(&mut e.borrow_mut(), &v)));
    match r { Ok(v) => json!({ "ok": v }), Err(e) => json!({ "erro": e }) }.to_string()
}

// ---------- WebAssembly ----------
#[no_mangle] pub extern "C" fn vida_alocar(n: usize) -> *mut u8 { let mut v = Vec::<u8>::with_capacity(n.max(1)); let p = v.as_mut_ptr(); std::mem::forget(v); p }
/// # Safety
/// `p` e `n` são os que vida_alocar devolveu e recebeu.
#[no_mangle] pub unsafe extern "C" fn vida_libertar(p: *mut u8, n: usize) { drop(Vec::from_raw_parts(p, 0, n.max(1))) }
/// # Safety
/// `p` aponta para `n` bytes de UTF-8 válidos. A resposta fica em vida_saida() com o tamanho devolvido, até à chamada seguinte.
#[no_mangle] pub unsafe extern "C" fn vida_chamar(p: *const u8, n: usize) -> usize {
    let r = match std::str::from_utf8(std::slice::from_raw_parts(p, n)) { Ok(s) => chamar_texto(s), Err(_) => "{\"erro\":\"texto inválido\"}".into() };
    E.with(|e| { let mut e = e.borrow_mut(); e.saida = r.into_bytes(); e.saida.len() })
}
#[no_mangle] pub extern "C" fn vida_saida() -> *const u8 { E.with(|e| e.borrow().saida.as_ptr()) }
/// Avança um habitat e devolve quantos animais há (-1 se não existe).
#[no_mangle] pub extern "C" fn vida_habitat_passo(id: u32, dt: f64) -> i32 { E.with(|e| e.borrow_mut().habitats.get_mut(&id).map_or(-1, |h| { if dt.is_finite() && dt > 0.0 { h.passo(dt); } h.bichos.len() as i32 })) }
#[no_mangle] pub extern "C" fn vida_habitat_vista(id: u32) -> *const f32 { E.with(|e| e.borrow().habitats.get(&id).map_or(std::ptr::null(), |h| h.vista.as_ptr())) }
#[no_mangle] pub extern "C" fn vida_habitat_vista_n(id: u32) -> usize { E.with(|e| e.borrow().habitats.get(&id).map_or(0, |h| h.vista.len())) }
/// Altura do chão num ponto (habitat primeiro, depois mundo).
#[no_mangle] pub extern "C" fn vida_altura(id: u32, x: f64, z: f64) -> f64 { E.with(|e| { let e = e.borrow(); e.habitats.get(&id).map(|h| h.m.g.altura_em(x, z)).or_else(|| e.mundos.get(&id).map(|m| m.g.altura_em(x, z))).unwrap_or(0.0) }) }
/// A última camada pedida.
#[no_mangle] pub extern "C" fn vida_camada() -> *const f32 { E.with(|e| e.borrow().camada.as_ptr()) }
#[no_mangle] pub extern "C" fn vida_camada_n() -> usize { E.with(|e| e.borrow().camada.len()) }
