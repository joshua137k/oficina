//! Fichas de espécies. O que não disseres é calculado pela massa, com as leis alométricas (e fica em «derivados»).
use crate::flora::{Comida, COMIDAS};
use crate::leis;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Deserialize, Serialize, Clone, Default, Debug)]
#[serde(default, deny_unknown_fields)]
pub struct Dieta { pub erva: f64, pub folhas: f64, pub frutos: f64, pub insetos: f64, pub algas: f64, pub mana: f64, pub carne: f64 }
impl Dieta {
    pub fn de(&self, c: Comida) -> f64 { match c { Comida::Erva => self.erva, Comida::Folhas => self.folhas, Comida::Frutos => self.frutos, Comida::Insetos => self.insetos, Comida::Algas => self.algas, Comida::Mana => self.mana } }
    pub fn vegetal(&self) -> f64 { COMIDAS.iter().map(|&c| self.de(c)).fold(0.0, f64::max) }
}
#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
struct Ficha {
    nome: Option<String>, cientifico: Option<String>, classe: Option<String>, habitat: Option<String>, massa: Option<f64>, dieta: Option<Dieta>, necrofago: Option<f64>,
    social: Option<String>, grupo: Option<f64>, atividade: Option<String>, biomas: Option<Vec<String>>, gestacao: Option<f64>, ninhada: Option<f64>, intervalo: Option<f64>,
    maturidade: Option<f64>, longevidade: Option<f64>, desmame: Option<f64>, cio: Option<[f64; 2]>, vmax: Option<f64>, territorio: Option<f64>, percurso: Option<f64>,
    detecao: Option<f64>, sucesso: Option<f64>, presa: Option<[f64; 2]>, densidade_max: Option<f64>, abrigo: Option<f64>, anca: Option<f64>, massa_cria: Option<f64>,
    mortalidade_juvenil: Option<f64>, hiberna: Option<bool>, agua_metabolica: Option<bool>, isolamento: Option<f64>, coragem: Option<f64>,
    voa: Option<bool>, pernas: Option<u8>, assexuada: Option<bool>, explicacao: Option<String>, inventado: Option<String>, poderes: Option<Vec<String>>, reinos: Option<Vec<String>>, estudos: Option<Vec<String>>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Especie {
    pub id: String, pub nome: String, pub cientifico: String, pub classe: String, pub habitat: String,
    /// kg, adulto
    pub massa: f64, pub dieta: Dieta, pub necrofago: f64, pub social: String, pub grupo: f64, pub atividade: String, pub biomas: Vec<String>,
    /// dias (longevidade em anos)
    pub gestacao: f64, pub ninhada: f64, pub intervalo: f64, pub maturidade: f64, pub longevidade: f64, pub desmame: f64, pub cio: [f64; 2],
    /// km/h, km², km/dia, m
    pub vmax: f64, pub territorio: f64, pub percurso: f64, pub detecao: f64, pub sucesso: f64, pub presa: [f64; 2], pub densidade_max: f64, pub abrigo: f64, pub anca: f64,
    pub massa_cria: f64, pub mortalidade_juvenil: f64, pub hiberna: bool, pub agua_metabolica: bool,
    /// condutância do pelo ou das penas em relação à média da massa: 1 é o normal, 0,4 é um animal do Ártico (Scholander et al. 1950)
    pub isolamento: f64, /// 0 a 1: abaixo de 0,35 foge de uma pessoa; acima enfrenta-a (avisa e, se for preciso, ataca)
    pub coragem: f64, pub voa: bool, pub pernas: u8, /// cria sozinha: partenogénese ou divisão
    pub assexuada: bool,
    /// criaturas de ficção: a ciência que as explica e o que foi inventado
    pub fantastico: bool, pub explicacao: String, pub inventado: String, pub poderes: Vec<String>, pub reinos: Vec<String>, pub estudos: Vec<String>, pub nivel_trofico: String, pub derivados: Vec<String>,
    #[serde(skip)] pub taxa_crescer: f64,
}
impl Especie {
    pub fn carnivoro(&self) -> bool { self.dieta.carne > 0.0 }
    pub fn so_carne(&self) -> bool { self.dieta.carne > 0.0 && self.dieta.vegetal() <= 0.0 }
    /// Come esta presa? A massa decide.
    pub fn caca(&self, presa: &Especie) -> bool { self.carnivoro() && self.id != presa.id && self.habitat == presa.habitat && presa.massa >= self.presa[0] && presa.massa <= self.presa[1] && !(presa.dieta.carne >= 0.25 && presa.massa > self.massa * 0.25) }
    pub fn massa_na_idade(&self, dias: f64) -> f64 { leis::crescimento(dias, self.massa, self.massa_cria, self.taxa_crescer) }
}
pub fn criar(id: &str, v: &Value) -> Result<Especie, String> {
    let f: Ficha = serde_json::from_value(v.clone()).map_err(|e| format!("espécie «{id}»: {e}"))?;
    let m = f.massa.ok_or_else(|| format!("espécie «{id}»: falta a «massa» em kg"))?;
    if !(m > 1e-4 && m < 2e5) { return Err(format!("espécie «{id}»: massa fora de 0,0001 a 200 000 kg")); }
    let dieta = f.dieta.ok_or_else(|| format!("espécie «{id}»: falta a «dieta», ex.: {{ \"erva\": 1, \"folhas\": 0.4 }}"))?;
    if dieta.vegetal() <= 0.0 && dieta.carne <= 0.0 { return Err(format!("espécie «{id}»: a dieta está vazia")); }
    if COMIDAS.iter().map(|&c| dieta.de(c)).chain([dieta.carne]).any(|x| !(0.0..=1.0).contains(&x)) { return Err(format!("espécie «{id}»: os valores da dieta vão de 0 a 1")); }
    let mut derivados = vec![];
    let classe = f.classe.unwrap_or("mamifero".into());
    if !["mamifero", "ave", "reptil", "peixe", "amorfo"].contains(&classe.as_str()) { return Err(format!("espécie «{id}»: classe tem de ser mamifero, ave, reptil, peixe ou amorfo")); }
    let habitat = f.habitat.unwrap_or(if classe == "peixe" { "agua" } else { "terra" }.into());
    if habitat != "terra" && habitat != "agua" { return Err(format!("espécie «{id}»: habitat tem de ser terra ou agua")); }
    let atividade = f.atividade.unwrap_or("diurno".into());
    if !["diurno", "noturno", "crepuscular", "sempre"].contains(&atividade.as_str()) { return Err(format!("espécie «{id}»: atividade tem de ser diurno, noturno, crepuscular ou sempre")); }
    let (ave, carne) = (classe == "ave", dieta.carne > 0.5);
    let grupo = f.grupo.unwrap_or(1.0).max(1.0);
    let mut d = |nome: &str, x: Option<f64>, calc: f64| x.unwrap_or_else(|| { derivados.push(nome.to_string()); calc });
    let gestacao = d("gestacao", f.gestacao, if ave { 52.0 * m.powf(0.24) } else { leis::gestacao(m) });
    let ninhada = d("ninhada", f.ninhada, if ave { 4.8 } else { leis::ninhada(m).max(1.0) });
    let maturidade = d("maturidade", f.maturidade, leis::maturidade(m, ave));
    let longevidade = d("longevidade", f.longevidade, leis::longevidade(m) * 0.8);
    let desmame = d("desmame", f.desmame, (maturidade * 0.2).max(15.0));
    let intervalo = d("intervalo", f.intervalo, (gestacao + desmame).max(if m > 10.0 { 365.0 } else { 60.0 }));
    let voa = f.voa.unwrap_or(ave);
    let modo = if voa { "voa" } else if classe == "peixe" { "nada" } else { "corre" };
    let vmax = d("vmax", f.vmax, leis::velocidade_maxima(m, modo));
    let territorio = d("territorio", f.territorio, leis::area_vital(m, carne).clamp(0.02, 200.0));
    let percurso = d("percurso", f.percurso, leis::percurso_diario(m, carne));
    let detecao = d("detecao", f.detecao, 25.0 * m.max(0.05).powf(0.35));
    let sucesso = d("sucesso", f.sucesso, if grupo > 2.0 { 0.18 } else { 0.25 });
    let presa = f.presa.unwrap_or_else(|| leis::presa_tipica(m, grupo));
    let densidade_max = d("densidadeMax", f.densidade_max, if carne { f64::INFINITY } else { leis::densidade_herbivoros(m) * 4.0 });
    let anca = d("anca", f.anca, 0.16 * m.powf(0.36));
    let coragem = d("coragem", f.coragem, if carne { ((m / 70.0).sqrt() * 0.55).min(0.9) } else if m > 1000.0 { 0.7 } else { ((m / 70.0).powf(0.4) * 0.15).min(0.34) }).clamp(0.0, 1.0);
    let massa_cria = d("massaCria", f.massa_cria, if classe == "peixe" { m * 0.0005 } else { leis::massa_cria(m).min(m * 0.3) });
    let mortalidade_juvenil = d("mortalidadeJuvenil", f.mortalidade_juvenil, 0.35);
    if [gestacao, ninhada, maturidade, longevidade, desmame, intervalo, vmax, territorio, percurso, detecao, anca, massa_cria].iter().any(|x| !(*x > 0.0)) || !(0.0..1.0).contains(&mortalidade_juvenil) || massa_cria >= m { return Err(format!("espécie «{id}»: há valores que têm de ser maiores do que zero (e a cria mais leve do que o adulto)")); }
    // a taxa que leva o animal a 90 % da massa adulta na maturidade
    let taxa_crescer = ((1.0 - (massa_cria / m).powf(0.25)) / (1.0 - 0.9f64.powf(0.25))).ln().max(0.1) / maturidade;
    let veg = dieta.vegetal();
    let nivel_trofico = if dieta.carne > 0.0 && veg <= 0.0 { "carnívoro" } else if dieta.carne > 0.0 || (dieta.insetos > 0.0 && dieta.insetos < veg) || f.necrofago.unwrap_or(0.0) > 0.0 { "omnívoro" } else if dieta.insetos >= 1.0 { "insetívoro" } else { "herbívoro" }.to_string();
    Ok(Especie { id: id.into(), nome: f.nome.unwrap_or(id.into()), cientifico: f.cientifico.unwrap_or_default(), habitat, massa: m, necrofago: f.necrofago.unwrap_or(0.0), social: f.social.unwrap_or("solitario".into()), grupo, atividade, biomas: f.biomas.unwrap_or_default(),
        gestacao, ninhada, intervalo, maturidade, longevidade, desmame, cio: f.cio.unwrap_or([0.0, 365.0]), vmax, territorio, percurso, detecao, sucesso, presa, densidade_max, abrigo: f.abrigo.unwrap_or(0.15).clamp(0.0, 0.95), anca, massa_cria, mortalidade_juvenil,
        hiberna: f.hiberna.unwrap_or(false), agua_metabolica: f.agua_metabolica.unwrap_or(false), isolamento: f.isolamento.unwrap_or(1.0).clamp(0.1, 3.0), coragem, voa, pernas: f.pernas.unwrap_or(match classe.as_str() { "ave" => 2, "peixe" | "amorfo" => 0, _ => 4 }).min(8), assexuada: f.assexuada.unwrap_or(false),
        fantastico: f.inventado.is_some() || dieta.mana > 0.0, explicacao: f.explicacao.unwrap_or_default(), inventado: f.inventado.unwrap_or_default(), poderes: f.poderes.unwrap_or_default(), reinos: f.reinos.unwrap_or_default(), estudos: f.estudos.unwrap_or_default(), nivel_trofico, derivados, taxa_crescer, classe, dieta })
}
pub fn fantasticos() -> Map<String, Value> { serde_json::from_str(include_str!("../dados/fantasticos.json")).expect("fantasticos.json") }
/// Todas as fichas: as reais primeiro, depois as de ficção.
pub fn dados() -> Map<String, Value> { let mut m: Map<String, Value> = serde_json::from_str(include_str!("../dados/especies.json")).expect("especies.json"); m.extend(fantasticos()); m }
pub fn todas() -> Vec<Especie> { dados().iter().map(|(k, v)| criar(k, v).unwrap()).collect() }
/// «coelho», ou uma ficha tua { "id": "dragao", "massa": 900, "dieta": {...} }. Com «base», parte de uma que existe.
pub fn resolver(v: &Value) -> Result<Especie, String> {
    let base = dados();
    let achar = |s: &str| base.get(s).ok_or_else(|| format!("espécie desconhecida: {s}. Há: {}", base.keys().cloned().collect::<Vec<_>>().join(", ")));
    match v {
        Value::String(s) => criar(s, achar(s)?),
        Value::Object(o) => {
            let mut o = o.clone();
            for k in ["quantos", "derivados", "nivelTrofico", "fantastico"] { o.remove(k); }
            let id = o.remove("id").and_then(|x| x.as_str().map(String::from)).ok_or("a espécie precisa de «id»")?;
            let mut f = match o.remove("base") { Some(Value::String(b)) => achar(&b)?.as_object().unwrap().clone(), _ => base.get(&id).filter(|_| !o.contains_key("massa")).and_then(|x| x.as_object().cloned()).unwrap_or_default() };
            f.extend(o);
            criar(&id, &Value::Object(f))
        }
        _ => Err("espécie: usa o nome ou uma ficha".into()),
    }
}
/// As espécies que vivem num bioma.
/// Reinos zoogeográficos (Wallace; Holt et al. 2013, doi:10.1126/science.1228282).
pub const REINOS: [&str; 5] = ["paleartico", "neartico", "neotropical", "afrotropical", "saaroArabico"];
pub fn do_bioma(b: &str) -> Vec<Especie> { todas().into_iter().filter(|e| e.biomas.iter().any(|x| x == b)).collect() }
