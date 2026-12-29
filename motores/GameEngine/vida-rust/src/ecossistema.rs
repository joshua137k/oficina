//! O ecossistema, dia a dia: cada animal (ou grupo de animais iguais, ver «n») come, anda, caça, foge, cresce, cria e morre.
//! Ninguém escreve quantos lobos devem existir: a população sai da comida, das caçadas e das ninhadas.
use crate::clima::{self, Clima, Dia, OpcoesClima, Tempo};
use crate::especies::{self, Especie};
use crate::flora::{Flora, COMIDAS};
use crate::genetica::{self, Genoma};
use crate::geologia::{self, Geologia, OpcoesGeologia};
use crate::leis;
use crate::sorte::Sorte;
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::rc::Rc;

pub const CAUSAS: [&str; 7] = ["fome", "sede", "predacao", "doenca", "velhice", "juvenil", "acidente"];
/// kJ metabolizáveis por kg de presa fresca (30 % de matéria seca a 18 kJ/g)
pub const KJ_CARNE: f64 = 5400.0;
pub const KJ_GORDURA: f64 = 39300.0;

#[derive(Clone)]
pub struct Animal {
    /// quantos animais iguais este representa (super-indivíduo, Scheffer et al. 1995)
    pub n: u32, pub esp: u16, pub macho: bool, pub idade: f64, pub massa: f64,
    /// gordura (0..1), sede (0..1)
    pub reserva: f64, pub sede: f64, pub casa: u32, pub grupo: u32,
    /// dias que faltam para o parto (< 0: não está prenhe); dias até poder engravidar; dias de leite e crias por fêmea
    pub prenhe: f64, pub espera: f64, pub leite: f64, pub crias: f64,
    pub genes: Genoma, pub pai: Option<Box<Genoma>>, pub tr: [f64; 5],
}
struct Grupo { esp: u16, centro: u32, despensa: f64, vago: bool }
#[derive(Default, Clone)]
pub struct Conta { pub inicio: u32, pub nascidos: u64, pub mortos: [u64; 7], pub extinta: Option<u32>, pub imigrantes: u64 }

pub struct Mundo {
    /// reino zoogeográfico pedido para «auto» (vazio = o que tiver mais espécies próprias destes biomas)
    pub reino: String,
    pub semente: String, pub g: Geologia, pub clima: Clima, pub caudal: Vec<f32>, pub largura: Vec<f32>, pub flora: Flora, pub hoje: Dia, pub dia: u32,
    pub especies: Vec<Rc<Especie>>, pub animais: Vec<Animal>, pub contas: Vec<Conta>, pub dist_agua: Vec<f32>, pub risco: Vec<f32>,
    /// a cada 10 dias: [dia, animais de cada espécie...]
    pub historico: Vec<Vec<f32>>, pub eventos: Vec<Value>, pub limite: usize, pub imigracao: f64,
    pub tempo: Tempo, grupos: BTreeMap<u32, Grupo>, /// kg de carne morta por casa
    carcacas: Vec<f64>, seguinte: u32, s: Sorte, /// intensidade da mana (0 = mundo real)
    pub mana: f64, terra_km2: f64, agua_km2: f64,
}

pub fn no_cio(e: &Especie, doano: f64, sul: bool) -> bool {
    let d = if sul { (doano + 182.0) % 365.0 } else { doano };
    if e.cio[0] <= e.cio[1] { d >= e.cio[0] && d <= e.cio[1] } else { d >= e.cio[0] || d <= e.cio[1] }
}
/// Gasto de energia de um dia, em kJ, sem crias.
pub fn gasto_dia(e: &Especie, massa: f64, tr: &[f64; 5], t: f64, horas: f64) -> f64 {
    let campo = leis::metabolismo_campo(massa, &e.classe, t);
    if e.classe != "mamifero" && e.classe != "ave" { return campo; } // sangue frio: não gasta para se aquecer
    // hibernar corta o gasto para cerca de um quinto
    if e.hiberna && t < 7.0 && horas < 11.0 { return campo * 0.2; }
    // o frio só custa mais quando o calor preciso passa o que o corpo já gasta
    let frio = leis::custo_frio(massa, t) * 86.4 * e.isolamento;
    campo.max(frio) * genetica::custo(tr)
}
/// Quanto o animal acha para comer numa casa (0..1), pela dieta.
pub fn fartura(f: &crate::flora::Casa, e: &Especie) -> f64 {
    let m = e.dieta.vegetal();
    if m <= 0.0 { return 0.0; }
    let s: f64 = COMIDAS.iter().map(|&c| { let p = e.dieta.de(c); if p > 0.0 { let a = f.acessivel(c, e.massa); p * a / (a + c.meia(e.massa)) } else { 0.0 } }).sum();
    (s / m).min(1.0)
}

pub fn opcoes_mundo(v: &Value) -> Result<(String, OpcoesGeologia, OpcoesClima, u32), String> {
    let semente = match v.get("semente") { None | Some(Value::Null) => "1".into(), Some(Value::String(s)) => s.clone(), Some(x) => x.to_string() };
    let geo = match v.get("geologia") { None | Some(Value::Null) => OpcoesGeologia::default(), Some(x) => serde_json::from_value(x.clone()).map_err(|e| format!("geologia: {e}"))? };
    let cl = match v.get("clima") { None | Some(Value::Null) => OpcoesClima::default(), Some(Value::String(s)) => OpcoesClima { clima: Some(s.clone()), ..Default::default() }, Some(x) => serde_json::from_value(x.clone()).map_err(|e| format!("clima: {e}"))? };
    let anos = v.get("amadurecer").and_then(Value::as_u64).unwrap_or(80).min(1000) as u32;
    Ok((semente, geo, cl, anos))
}

impl Mundo {
    pub fn novo(v: &Value) -> Result<Mundo, String> {
        let (semente, og, oc, anos) = opcoes_mundo(v)?;
        let g = geologia::criar(&semente, &og)?;
        let cl = clima::criar(&g, &oc)?;
        let t = g.n * g.n;
        let esc: Vec<f64> = (0..t).map(|c| { let p = cl.chuva[c] as f64; p * (1.0 - leis::budyko(cl.pet[c] as f64, p)) }).collect();
        let caudal = g.caudal(&esc);
        let largura: Vec<f32> = caudal.iter().map(|&q| leis::largura_rio(q as f64) as f32).collect();
        let mut flora = Flora::nova(&g, &cl, &largura, &semente);
        let mana = v.get("mana").and_then(Value::as_f64).unwrap_or_else(|| {
            // quem pede criaturas que vivem de mana recebe um mundo com mana
            let pede = v.get("especies").and_then(Value::as_array).map_or(false, |a| a.iter().any(|x| especies::resolver(x).map_or(false, |e| e.dieta.mana > 0.0)));
            f64::from(pede)
        }).clamp(0.0, 100.0);
        if mana > 0.0 {
            // veios: linhas de fratura por onde sobe mais, como as nascentes quentes
            let r = crate::sorte::Ruido::novo(&format!("{semente}-mana"));
            for c in 0..t { let (x, y) = ((c % g.n) as f64 / g.n as f64, (c / g.n) as f64 / g.n as f64); flora.casas[c].mana_fluxo = leis::fluxo_mana(mana, &g.nomes[g.rocha[c] as usize]) * (0.4 + 2.0 * r.cristas(x * 3.0, y * 3.0).powi(3)); }
        }
        flora.amadurecer(&cl, anos);
        flora.eventos.clear();
        // distância à água de beber: lagos, rios de caudal permanente
        let mut dist = vec![f32::INFINITY; t];
        let mut fila: std::collections::VecDeque<usize> = (0..t).filter(|&c| flora.casas[c].aquatica == 1 || (caudal[c] > 0.01 && !g.mar[c] && !g.vedada[c])).collect();
        for &c in &fila { dist[c] = 0.0; }
        while let Some(c) = fila.pop_front() {
            for (v, d) in geologia::vizinhas(c, g.n) { let x = dist[c] + (d * g.celula / 1000.0) as f32; if !g.mar[v] && x + 1e-6 < dist[v] { dist[v] = x; fila.push_back(v); } }
        }
        let km2 = g.celula * g.celula / 1e6;
        let terra = flora.casas.iter().filter(|c| c.aquatica == 0).count() as f64 * km2;
        let agua = flora.casas.iter().filter(|c| c.aquatica == 1).count() as f64 * km2;
        let mut m = Mundo {
            s: Sorte::nova(&format!("{semente}-animais")), tempo: Tempo::novo(&semente), hoje: cl.regime.normal(1.0), reino: v.get("reino").and_then(Value::as_str).unwrap_or("").into(), semente, dia: 0, caudal, largura, flora, especies: vec![], animais: vec![], contas: vec![],
            dist_agua: dist, risco: vec![0.0; t], historico: vec![], eventos: vec![], limite: v.get("agentes").and_then(Value::as_u64).unwrap_or(220).clamp(20, 5000) as usize,
            imigracao: v.get("imigracao").and_then(Value::as_f64).unwrap_or(0.0).max(0.0), grupos: BTreeMap::new(), carcacas: vec![0.0; t], seguinte: 1, mana, terra_km2: terra, agua_km2: agua, g, clima: cl,
        };
        match v.get("especies") {
            None | Some(Value::Null) => {}
            Some(Value::String(s)) if s == "auto" => { let l = m.comunidade(); m.povoar(l)?; }
            Some(Value::Array(a)) => { let l = a.iter().map(|x| Ok((especies::resolver(x)?, x.get("quantos").and_then(Value::as_u64).map(|q| q as u32)))).collect::<Result<Vec<_>, String>>()?; m.povoar(l)?; }
            _ => return Err("«especies» é uma lista de nomes ou fichas, ou \"auto\"".into()),
        }
        Ok(m)
    }
    pub fn area(&self, e: &Especie) -> f64 { if e.habitat == "agua" { self.agua_km2 } else { self.terra_km2 } }
    /// Espécies da biblioteca que vivem nos biomas deste mundo (pelo menos 30 % da terra) e que cabem nele.
    pub fn comunidade(&self) -> Vec<(Especie, Option<u32>)> {
        let mut conta: BTreeMap<&str, f64> = BTreeMap::new();
        for c in 0..self.flora.casas.len() { if self.flora.casas[c].aquatica == 0 { *conta.entry(&self.clima.biomas[self.clima.bioma[c] as usize]).or_default() += 1.0; } }
        let terra: f64 = conta.values().sum();
        self.do_reino(especies::todas().into_iter().filter(|e| self.mana > 0.0 || !e.fantastico).filter(|e| if e.habitat == "agua" { self.agua_km2 > 0.05 } else { e.biomas.iter().map(|b| conta.get(b.as_str()).copied().unwrap_or(0.0)).sum::<f64>() > 0.3 * terra }).collect()).into_iter()
            // um predador precisa de espaço para pelo menos dois territórios
            .filter(|e| !(e.dieta.carne > 0.5) || self.area(e) >= e.territorio * 2.0).map(|e| (e, None)).collect()
    }
    /// O mesmo, sem exigir espaço para os territórios: para os habitats pequenos em tempo real.
    pub fn comunidade_livre(&self) -> Vec<Especie> {
        let t = self.flora.casas.len() as f64;
        self.do_reino(especies::todas().into_iter().filter(|e| self.mana > 0.0 || !e.fantastico).filter(|e| if e.habitat == "agua" { self.agua_km2 > 0.0 } else { e.biomas.iter().any(|b| self.clima.bioma.iter().filter(|&&x| &self.clima.biomas[x as usize] == b).count() as f64 > 0.3 * t) }).collect())
    }
    /// Só junta animais que vivem mesmo na mesma parte do mundo: não há elefantes com capivaras.
    fn do_reino(&self, l: Vec<Especie>) -> Vec<Especie> {
        let conta = |r: &str| l.iter().filter(|e| e.reinos.iter().any(|x| x == r)).count();
        let r = if self.reino.is_empty() { especies::REINOS.iter().rev().max_by_key(|r| conta(r)).unwrap().to_string() } else { self.reino.clone() };
        l.into_iter().filter(|e| e.reinos.is_empty() || e.reinos.contains(&r)).collect()
    }
    /// Quantos graus esta casa está acima da média do clima.
    pub fn flora_desvio(&self, c: usize) -> f64 { self.clima.temperatura[c] as f64 - self.clima.regime.media }
    fn serve(&self, e: &Especie, c: usize) -> bool { self.flora.casas[c].aquatica == u8::from(e.habitat == "agua") }
    pub fn povoar(&mut self, lista: Vec<(Especie, Option<u32>)>) -> Result<(), String> {
        let mut lista = lista;
        // primeiro as presas: os predadores contam-se pela carne que há
        lista.sort_by(|a, b| (a.0.dieta.carne > 0.5).cmp(&(b.0.dieta.carne > 0.5)).then((a.0.carnivoro() && b.0.caca(&a.0)).cmp(&(b.0.carnivoro() && a.0.caca(&b.0)))));
        for (e, quantos) in lista {
            if self.especies.iter().any(|x| x.id == e.id) { return Err(format!("a espécie «{}» já cá está", e.id)); }
            let area = self.area(&e);
            let casas: Vec<usize> = (0..self.flora.casas.len()).filter(|&c| self.serve(&e, c)).collect();
            if casas.is_empty() { return Err(format!("não há {} neste mundo para «{}»", if e.habitat == "agua" { "água doce" } else { "terra" }, e.id)); }
            let npp = casas.iter().map(|&c| leis::miami(self.clima.temperatura[c] as f64, self.clima.chuva[c] as f64)).sum::<f64>() / casas.len() as f64;
            let caca = e.dieta.carne > 0.5;
            let total = quantos.unwrap_or_else(|| {
                let x = if caca {
                    let presas: f64 = self.animais.iter().filter(|a| e.caca(&self.especies[a.esp as usize])).map(|a| a.n as f64 * a.massa).sum();
                    (leis::biomassa_predador(presas) / e.massa).min(area / e.territorio * 0.7 * e.grupo.min(4.0))
                } else { (if e.classe == "peixe" { e.densidade_max * 0.3 } else { leis::densidade_herbivoros(e.massa).min(e.densidade_max * 0.5) }) * area * (npp / 900.0).clamp(0.08, 1.2) };
                x.max(if caca { 4.0 } else { 12.0 }) as u32
            });
            if total == 0 { continue; }
            let id = self.especies.len() as u16;
            let agentes = if caca { total.min(400) } else { total.min(self.limite as u32) };
            // a comida diz onde começam
            let mut boas: Vec<(f64, usize)> = casas.iter().map(|&c| (fartura(&self.flora.casas[c], &e) + self.s.n() * 0.3 - (self.dist_agua[c] as f64 / e.percurso).min(1.0) * 0.5, c)).collect();
            boas.sort_by(|a, b| b.0.total_cmp(&a.0));
            let boas = &boas[..(boas.len() * 6 / 10).max(1)];
            self.especies.push(Rc::new(e.clone()));
            self.contas.push(Conta { inicio: total, ..Default::default() });
            let mut grupo = 0;
            for i in 0..agentes {
                let n = total / agentes + u32::from(i < total % agentes);
                if caca {
                    let tam = e.grupo.min(4.0).max(2.0) as u32;
                    if i % tam == 0 { let c = self.lugar_livre(id, 40).unwrap_or_else(|| boas[self.s.indice(boas.len())].1 as u32); grupo = self.novo_grupo(id, c, false); }
                }
                // pirâmide de idades: muitos novos, poucos velhos
                let (vida, idade) = (e.longevidade * 365.0, -(1.0 - self.s.n() * 0.95).ln() * 0.22);
                let idade = if caca { e.maturidade * 1.1 + idade * vida * 0.6 } else { (idade * vida).max(e.desmame) }.min(vida * 0.8);
                let genes = genetica::fundador(&mut self.s);
                let tr = genetica::tracos(&genes);
                let casa = if caca { self.grupos[&grupo].centro } else { boas[self.s.indice(boas.len())].1 as u32 };
                self.animais.push(Animal { n, esp: id, macho: i % 2 == 1 && !e.assexuada, idade, massa: e.massa_na_idade(idade) * tr[1], reserva: 0.7, sede: 0.0, casa, grupo, prenhe: -1.0, espera: 0.0, leite: 0.0, crias: 0.0, genes, pai: None, tr });
            }
        }
        if self.historico.is_empty() { self.registar(); } else { for h in &mut self.historico { h.resize(1 + self.especies.len(), 0.0); } }
        Ok(())
    }
    fn novo_grupo(&mut self, esp: u16, centro: u32, vago: bool) -> u32 { let id = self.seguinte; self.seguinte += 1; self.grupos.insert(id, Grupo { esp, centro, despensa: 0.0, vago }); id }
    fn raio_casas(&self, e: &Especie) -> f64 { ((e.territorio / std::f64::consts::PI).sqrt() * 1000.0 / self.g.celula).max(0.7) }
    fn dist_casas(&self, a: u32, b: u32) -> f64 { let n = self.g.n as u32; ((a % n) as f64 - (b % n) as f64).hypot((a / n) as f64 - (b / n) as f64) }
    /// Um centro de território longe dos vizinhos da mesma espécie.
    fn lugar_livre(&mut self, esp: u16, tentativas: u32) -> Option<u32> {
        let e = self.especies[esp as usize].clone();
        let r = self.raio_casas(&e);
        for _ in 0..tentativas {
            let c = self.s.indice(self.flora.casas.len());
            if self.serve(&e, c) && self.grupos.values().all(|g| g.esp != esp || g.vago || self.dist_casas(g.centro, c as u32) > r * 1.8) { return Some(c as u32); }
        }
        None
    }
    pub fn contar(&self) -> Vec<u32> { let mut v = vec![0; self.especies.len()]; for a in &self.animais { v[a.esp as usize] += a.n; } v }
    fn registar(&mut self) { let mut h = vec![self.dia as f32]; h.extend(self.contar().iter().map(|&x| x as f32)); self.historico.push(h); }

    pub fn passo(&mut self) {
        self.hoje = self.tempo.dia(&self.clima.regime, self.dia);
        let hoje = self.hoje;
        self.flora.passo(&hoje, 1.0);
        for (fogo, casas) in &self.flora.eventos { if casas.len() > 2 && self.eventos.len() < 5000 { self.eventos.push(json!({ "dia": self.dia, "tipo": if *fogo { "fogo" } else { "tempestade" }, "casas": casas.len(), "casa": casas[0] })); } }
        for r in &mut self.risco { *r *= 0.95; }
        self.alimentar(&hoje);
        self.cacar(&hoje);
        self.viver(&hoje);
        self.dia += 1;
        if self.dia % 10 == 5 { self.reamostrar(); }
        if self.dia % 10 == 0 { self.registar(); }
    }
    fn temperatura(&self, d: &Dia, c: u32) -> f64 { d.t + self.clima.temperatura[c as usize] as f64 - self.clima.regime.media }
    fn gasto(&self, a: &Animal, d: &Dia) -> f64 {
        let e = &self.especies[a.esp as usize];
        if a.idade < e.desmame { return 0.0; } // vive do leite: quem paga é a mãe
        let mut k = gasto_dia(e, a.massa, &a.tr, self.temperatura(d, a.casa), d.horas);
        if a.leite > 0.0 && e.classe != "peixe" { k += 1.2 * a.crias * leis::metabolismo_campo(e.massa_na_idade(e.desmame - a.leite), &e.classe, 15.0); }
        k
    }
    /// Andar e comer plantas, insetos e algas; beber.
    fn alimentar(&mut self, d: &Dia) {
        let (n, area) = (self.g.n as i64, self.g.celula * self.g.celula);
        let total = self.animais.len();
        if total == 0 { return; }
        let salto = self.s.indice(total); // ninguém come sempre primeiro
        for k in 0..total {
            let i = (k + salto) % total;
            let e = &self.especies[self.animais[i].esp as usize].clone();
            let mut a = self.animais[i].clone();
            if a.idade < e.desmame { continue; }
            let veg = e.dieta.vegetal();
            let caca = e.dieta.carne > 0.5;
            if !caca {
                let aqui = fartura(&self.flora.casas[a.casa as usize], e);
                if aqui < 0.85 || self.s.chance(0.2) || a.sede > 0.25 {
                    // com sede, procura água mais longe
                    let sede = if a.sede > 0.25 { 3.0 } else { 1.0 };
                    let alcance = e.percurso * 500.0 / self.g.celula * sede;
                    let r = if alcance >= 1.0 { alcance as i64 } else if self.s.chance(alcance) { 1 } else { 0 };
                    if r > 0 {
                        let nota = |m: &Mundo, c: usize| {
                            let x = &m.flora.casas[c];
                            fartura(x, e) - (m.dist_agua[c] as f64 / (e.percurso * 0.6)).min(1.0) * if e.agua_metabolica { 0.05 } else { 0.35 * sede } - m.risco[c] as f64 * 0.35 * a.tr[3] - m.g.declive[c] as f64 * 0.3
                        };
                        let mut melhor = (nota(self, a.casa as usize) + 0.03, a.casa);
                        for _ in 0..4 {
                            let (x, y) = (a.casa as i64 % n + (self.s.n() * (2 * r + 1) as f64) as i64 - r, a.casa as i64 / n + (self.s.n() * (2 * r + 1) as f64) as i64 - r);
                            if x < 0 || y < 0 || x >= n || y >= n { continue; }
                            let c = (y * n + x) as usize;
                            if !self.serve(e, c) { continue; }
                            let v = nota(self, c);
                            if v > melhor.0 { melhor = (v, c as u32); }
                        }
                        a.casa = melhor.1;
                    }
                }
            }
            let gasto = self.gasto(&a, d);
            let cap = leis::gordura(a.massa) * KJ_GORDURA;
            let (mut ganho, mut agua) = (0.0, 0.0);
            if veg > 0.0 {
                let parte = if caca && a.reserva > 0.35 { 1.2 * veg / (veg + e.dieta.carne) } else { 1.0 };
                let quer = gasto * parte * (1.0 + ((1.0 - a.reserva) * 1.5).min(0.8));
                let x = &self.flora.casas[a.casa as usize];
                let pesos = COMIDAS.map(|c| { let q = x.acessivel(c, e.massa); e.dieta.de(c) * q / (q + c.meia(e.massa)) });
                let soma: f64 = pesos.iter().sum();
                let kj = quer.min(1.8 * gasto * (soma / veg).min(1.0));
                if soma > 1e-9 {
                    for (j, &c) in COMIDAS.iter().enumerate() {
                        if pesos[j] <= 0.0 { continue; }
                        let g = kj * pesos[j] / soma / c.energia(); // g de matéria seca por animal
                        let limite = self.flora.casas[a.casa as usize].acessivel(c, e.massa) * 0.3;
                        let come = self.flora.casas[a.casa as usize].comer(c, (g * a.n as f64 / area).min(limite), e.massa) * area / a.n as f64;
                        ganho += come * c.energia();
                        agua += come / 1000.0 * c.agua();
                    }
                }
            }
            if !caca && e.necrofago > 0.0 && a.reserva < 0.95 && self.carcacas[a.casa as usize] > 0.05 {
                let q = (gasto * 0.5 * e.necrofago * a.n as f64 / KJ_CARNE).min(self.carcacas[a.casa as usize]);
                self.carcacas[a.casa as usize] -= q;
                ganho += q * KJ_CARNE / a.n as f64;
            }
            a.reserva = (a.reserva + (ganho - gasto) / cap).clamp(0.0, 1.0);
            let bebe = e.habitat == "agua" || self.dist_agua[a.casa as usize] as f64 <= e.percurso * 0.6 || d.chuva > 3.0 || a.massa < 3.0 && { let c = &self.flora.casas[a.casa as usize]; c.agua > 0.35 * c.capacidade } /* orvalho e poças */ || self.flora.casas[a.casa as usize].neve > 2.0 || caca;
            if bebe { a.sede = 0.0; } else {
                let t = self.temperatura(d, a.casa);
                let precisa = leis::agua_diaria(a.massa, &e.classe) * (1.0 + (t - 25.0).max(0.0) * 0.05) * if e.agua_metabolica { 0.25 } else { 1.0 };
                a.sede = (a.sede + (precisa - agua) / precisa * 0.25).clamp(0.0, 1.0);
            }
            self.animais[i] = a;
        }
    }
    /// As casas de um território.
    fn zona(&self, e: &Especie, centro: u32, r: f64) -> Vec<usize> {
        let n = self.g.n as i64;
        let (x, y, k) = (centro as i64 % n, centro as i64 / n, r.ceil() as i64);
        let mut v = vec![];
        for b in (y - k).max(0)..=(y + k).min(n - 1) { for a in (x - k).max(0)..=(x + k).min(n - 1) {
            let c = (b * n + a) as usize;
            if ((a - x) as f64).hypot((b - y) as f64) <= r + 0.3 && self.serve(e, c) { v.push(c); }
        } }
        v
    }
    fn cacar(&mut self, d: &Dia) {
        if self.grupos.is_empty() { return; }
        let ne = self.especies.len();
        // animais de cada casa, em lista ligada (cabeca da casa, seguinte do animal)
        let mut cabeca = vec![u32::MAX; self.flora.casas.len()];
        let mut prox = vec![u32::MAX; self.animais.len()];
        let come: Vec<Vec<bool>> = (0..ne).map(|p| (0..ne).map(|q| self.especies[p].caca(&self.especies[q])).collect()).collect();
        let refugios: Vec<f64> = self.especies.iter().map(|x| 0.05 * x.densidade_max.min(leis::densidade_herbivoros(x.massa) * 4.0)).collect();
        let (mut agentes, mut juntos) = (vec![0usize; ne], vec![false; ne]);
        let mut membros: BTreeMap<u32, Vec<usize>> = BTreeMap::new();
        for (i, a) in self.animais.iter().enumerate() {
            prox[i] = cabeca[a.casa as usize]; cabeca[a.casa as usize] = i as u32;
            agentes[a.esp as usize] += 1; if a.n > 3 { juntos[a.esp as usize] = true; }
            if a.grupo > 0 { membros.entry(a.grupo).or_default().push(i); }
        }
        self.grupos.retain(|id, _| membros.contains_key(id));
        // carcaças: apodrecem mais depressa com calor
        let podre = (0.06 * 2f64.powf((d.t - 10.0) / 10.0)).clamp(0.01, 0.5);
        for c in &mut self.carcacas { *c *= 1.0 - podre; }
        let mut ordem: Vec<u32> = membros.keys().copied().collect();
        for i in (1..ordem.len()).rev() { ordem.swap(i, self.s.indice(i + 1)); }
        for gid in ordem {
            let v = &membros[&gid];
            let (esp, centro, vago) = { let g = &self.grupos[&gid]; (g.esp as usize, g.centro, g.vago) };
            let e = self.especies[esp].clone();
            let r = self.raio_casas(&e) * if vago { 1.5 } else { 1.0 };
            let mut adultos = 0.0;
            let (mut falta, mut massa, mut fome, mut vel) = (0.0, 0.0, 0.0, 0.0);
            let mut quer = Vec::with_capacity(v.len());
            for &i in v {
                let a = &self.animais[i];
                if a.idade < e.desmame { quer.push(0.0); continue; }
                let cap = leis::gordura(a.massa) * KJ_GORDURA;
                let q = ((1.0 - a.reserva) * cap).min(2.5 * self.gasto(a, d)).max(0.0) * a.n as f64; // «alimentar» já descontou o gasto
                quer.push(q); falta += q; massa += a.massa * a.n as f64; fome += (1.0 - a.reserva) * a.n as f64; adultos += a.n as f64; vel += a.tr[0] * a.tr[2].sqrt() * a.n as f64;
            }
            if adultos == 0.0 { continue; }
            vel /= adultos; fome /= adultos;
            let zona = self.zona(&e, centro, r);
            let mut despensa = self.grupos[&gid].despensa * (1.0 - podre);
            let precisa = falta / KJ_CARNE;
            if e.necrofago > 0.0 && despensa < precisa {
                for &c in &zona { if despensa < precisa && self.carcacas[c] > 0.05 && self.s.chance(0.25 * e.necrofago) { let q = self.carcacas[c].min(precisa * 1.5); self.carcacas[c] -= q; despensa += q; } }
            }
            if despensa < precisa && fome > 0.08 {
                // área varrida num dia (modelo de encontros de gás ideal); os vagos caçam pior
                let equipas = if e.grupo > 2.0 { 1.0 } else { adultos };
                let varrida = 2.0 * e.detecao / 1000.0 * e.percurso * equipas * if vago { 0.6 } else { 1.0 };
                let mut presas: Vec<(usize, f64)> = vec![]; // (animal, soma dos pesos até ele)
                let mut soma = 0.0; // presas por km², já com o efeito dos refúgios
                for q in 0..ne {
                    if !come[esp][q] || agentes[q] == 0 { continue; }
                    // um agente que vale por muitos animais está, na verdade, espalhado: alarga-se a procura até ela apanhar uns 10
                    let rq = r.max((10.0 * self.flora.casas.len() as f64 / agentes[q] as f64 / std::f64::consts::PI).sqrt() * if juntos[q] { 1.0 } else { 0.0 });
                    let larga;
                    let z = if rq > r { larga = self.zona(&e, centro, rq); &larga } else { &zona };
                    let area = z.len() as f64 * self.g.celula * self.g.celula / 1e6;
                    let de = presas.len();
                    let mut local = 0.0;
                    for &c in z { let mut k = cabeca[c]; while k != u32::MAX { let a = &self.animais[k as usize]; if a.esp as usize == q && a.n > 0 && a.massa >= e.presa[0] * 0.3 { presas.push((k as usize, a.n as f64)); local += a.n as f64; } k = prox[k as usize]; } }
                    // tipo III: poucas presas acham-se mal (refúgios, e o predador muda de presa)
                    let peso = local / (local + refugios[q] * area) / area;
                    for x in &mut presas[de..] { soma += x.1 * peso; x.1 = soma; }
                }
                let encontros = varrida * soma;
                let tentativas = if encontros > 60.0 { 60 } else { self.s.poisson(encontros) };
                let lote = (encontros / 60.0).max(1.0);
                for _ in 0..tentativas {
                    if despensa >= precisa * 1.05 { break; }
                    let x = self.s.n() * soma;
                    let j = presas[presas.partition_point(|v| v.1 <= x).min(presas.len() - 1)].0;
                    let (pn, pm, pc, p) = { let a = &self.animais[j]; (a.n, a.massa, a.casa, a.esp as usize) };
                    if pn == 0 { continue; }
                    let a = &self.animais[j];
                    let x = &self.especies[p];
                    // apanha sobretudo os novos, os velhos e os fracos
                    let fraco = if a.idade < x.maturidade * 0.5 { 1.8 } else if a.idade > x.longevidade * 365.0 * 0.75 { 1.7 } else { 1.0 } * if a.reserva < 0.2 { 1.5 } else { 1.0 };
                    let corrida = (e.vmax * vel / (x.vmax * a.tr[0] * a.tr[2].sqrt())).powf(1.5).clamp(0.3, 2.0);
                    let porte = (massa.min(e.massa * 8.0) / pm).sqrt().min(1.0);
                    let sucesso = (e.sucesso * fraco * corrida * porte * (1.0 - x.abrigo * 0.6)).min(0.9);
                    let vezes = lote.floor() as u32 + u32::from(self.s.chance(lote.fract()));
                    let mortos = self.s.binomial(vezes, sucesso).min(pn).min(((precisa * 1.5 - despensa) / (pm * 0.65)).ceil().max(1.0) as u32);
                    self.risco[pc as usize] = (self.risco[pc as usize] + 0.01).min(0.6);
                    if mortos > 0 {
                        self.animais[j].n -= mortos;
                        self.contas[p].mortos[2] += mortos as u64;
                        despensa += pm * 0.65 * mortos as f64;
                    }
                }
            }
            let come = despensa.min(precisa);
            despensa -= come;
            // o que sobra fica para os necrófagos
            if despensa > 4.0 * massa * 0.1 { let sobra = despensa * 0.3; despensa -= sobra; self.carcacas[centro as usize] += sobra; }
            self.grupos.get_mut(&gid).unwrap().despensa = despensa;
            if falta > 0.0 { let k = come / precisa.max(1e-9); for (q, &i) in quer.iter().zip(v) { let a = &mut self.animais[i]; if a.n > 0 && a.idade >= e.desmame { a.reserva = (a.reserva + q * k / a.n as f64 / (leis::gordura(a.massa) * KJ_GORDURA)).min(1.0); } } }
        }
    }
    /// Idade, crescimento, mortes, cio, partos e territórios.
    fn viver(&mut self, d: &Dia) {
        let ne = self.especies.len();
        let num = self.contar();
        let mut machos: Vec<Vec<usize>> = vec![vec![]; ne];
        let mut dominante: BTreeMap<u32, (f64, usize)> = BTreeMap::new();
        let mut adultos: BTreeMap<u32, [u32; 2]> = BTreeMap::new();
        for (i, a) in self.animais.iter().enumerate() {
            if a.n == 0 { continue; }
            let e = &self.especies[a.esp as usize];
            if a.idade < e.maturidade { continue; }
            if a.macho { machos[a.esp as usize].push(i); }
            if a.grupo > 0 {
                adultos.entry(a.grupo).or_default()[usize::from(a.macho)] += a.n;
                if !a.macho && dominante.get(&a.grupo).map_or(true, |x| a.idade > x.0) { dominante.insert(a.grupo, (a.idade, i)); }
            }
        }
        let mut crias: Vec<Animal> = vec![];
        let sul = self.clima.regime.sul();
        for i in 0..self.animais.len() {
            if self.animais[i].n == 0 { continue; }
            let esp = self.animais[i].esp as usize;
            let e = self.especies[esp].clone();
            let cheio = num[esp] as f64 / (e.densidade_max * self.area(&e)).max(1.0); // 1 = lotação
            let vago = self.grupos.get(&self.animais[i].grupo).map_or(false, |g| g.vago);
            {
                let a = &mut self.animais[i];
                a.idade += 1.0;
                a.massa = e.massa_na_idade(a.idade) * a.tr[1];
                let vida = e.longevidade * 365.0;
                let nova = a.idade < e.maturidade;
                let p = [
                    if a.reserva <= 0.0 && a.idade >= e.desmame { 0.12 } else { 0.0 },
                    if a.sede >= 1.0 { 0.3 } else { 0.0 }, 0.0,
                    0.5 * cheio * cheio / 365.0 / (e.longevidade / 8.0).max(0.2),
                    2.0 / 365.0 * ((a.idade / vida - 0.85) / 0.06).min(6.0).exp(),
                    if nova { -(1.0 - e.mortalidade_juvenil).ln() / e.maturidade } else { 0.0 },
                    0.35 / vida + if vago { 2.0 / 365.0 } else { 0.0 },
                ];
                let soma: f64 = p.iter().sum();
                let mortos = self.s.binomial(a.n, 1.0 - (-soma).exp());
                if mortos > 0 {
                    a.n -= mortos;
                    let mut x = self.s.n() * soma;
                    let k = p.iter().position(|q| { x -= q; x <= 0.0 && *q > 0.0 }).unwrap_or(6);
                    self.contas[esp].mortos[k] += mortos as u64;
                    if a.massa > 0.3 { self.carcacas[a.casa as usize] += a.massa * 0.65 * mortos as f64; }
                }
                if a.n == 0 { continue; }
                a.espera -= 1.0; a.leite -= 1.0;
            }
            let a = &self.animais[i];
            let caca = a.grupo > 0;
            // ---- parto ----
            if a.prenhe >= 0.0 {
                self.animais[i].prenhe -= 1.0;
                if self.animais[i].prenhe < 0.0 {
                    let (mn, mgenes, casa, grupo, fert, res) = { let a = &self.animais[i]; (a.n, a.genes, a.casa, a.grupo, a.tr[4], a.reserva) };
                    let pai = self.animais[i].pai.take().map_or(mgenes, |b| *b);
                    let media = e.ninhada * fert * (0.5 + 0.5 * res) / (1.0 + 4.0 * cheio * cheio);
                    let tot = self.s.poisson(media * mn as f64).min((mn as f64 * e.ninhada * 2.5) as u32 + 1);
                    self.contas[esp].nascidos += tot as u64;
                    let femeas = if e.assexuada { tot } else { self.s.binomial(tot, 0.5) };
                    for (macho, q) in [(false, femeas), (true, tot - femeas)] {
                        // nas espécies de um só animal por agente, cada cria tem os seus genes
                        let lotes = if mn == 1 { q.min(6) } else { u32::from(q > 0) };
                        for l in 0..lotes {
                            let genes = genetica::cruzar(&mgenes, &pai, &mut self.s);
                            let tr = genetica::tracos(&genes);
                            crias.push(Animal { n: q / lotes + u32::from(l < q % lotes), esp: esp as u16, macho, idade: 0.0, massa: e.massa_cria, reserva: 0.6, sede: 0.0, casa, grupo, prenhe: -1.0, espera: 0.0, leite: 0.0, crias: 0.0, genes, pai: None, tr });
                        }
                    }
                    let a = &mut self.animais[i];
                    a.crias = tot as f64 / mn as f64; a.leite = e.desmame; a.espera = (e.intervalo - e.gestacao).max(e.desmame * 0.5);
                }
                continue;
            }
            // ---- cio ----
            if !a.macho && a.idade >= e.maturidade && a.espera <= 0.0 && a.reserva > if caca { 0.5 } else { 0.3 } && (e.assexuada || !machos[esp].is_empty()) && !vago && no_cio(&e, d.doano, sul)
                && (e.social != "matilha" || dominante.get(&a.grupo).map_or(false, |x| x.1 == i)) && self.s.chance(0.12) {
                let j = if e.assexuada { i } else { machos[esp][self.s.indice(machos[esp].len())] };
                let pai = self.animais[j].genes;
                let a = &mut self.animais[i];
                a.pai = Some(Box::new(pai)); a.prenhe = e.gestacao;
            }
            // ---- territórios: os novos partem quando crescem ----
            if caca && self.animais[i].idade > e.maturidade && self.s.chance(if vago { 0.06 } else { 0.02 }) {
                let g = self.animais[i].grupo;
                let ad = adultos.get(&g).copied().unwrap_or([0, 0]);
                let macho = usize::from(self.animais[i].macho);
                let demais = ad[0] + ad[1] > e.grupo as u32 || (e.grupo <= 3.0 && ad[macho] > 1 && dominante.get(&g).map_or(true, |x| x.1 != i));
                if vago || demais {
                    // uma vaga num grupo sem par, ou um território novo
                    let vaga = self.grupos.iter().find(|(id, x)| x.esp as usize == esp && !x.vago && **id != g && adultos.get(id).map_or(false, |q| q[macho] == 0)).map(|(id, _)| *id);
                    let novo = vaga.or_else(|| self.lugar_livre(esp as u16, 6).map(|c| self.novo_grupo(esp as u16, c, false)));
                    let destino = match novo { Some(x) => x, None if vago => g, None => { let c = self.animais[i].casa; self.novo_grupo(esp as u16, c, true) } };
                    if destino != g { adultos.entry(destino).or_default()[macho] += self.animais[i].n; self.animais[i].grupo = destino; self.animais[i].casa = self.grupos[&destino].centro; }
                }
            }
        }
        self.animais.append(&mut crias);
        self.animais.retain(|a| a.n > 0);
        // imigrantes de fora, se o mundo for aberto
        if self.imigracao > 0.0 {
            for esp in 0..ne {
                let k = self.s.poisson(self.imigracao / 365.0);
                if k == 0 { continue; }
                let e = self.especies[esp].clone();
                let caca = e.dieta.carne > 0.5;
                for j in 0..k * 2 {
                    let sorteadas: Vec<usize> = (0..60).map(|_| self.s.indice(self.flora.casas.len())).collect();
                    let Some(c) = sorteadas.into_iter().find(|&c| self.serve(&e, c)) else { break };
                    let grupo = if caca { let l = self.lugar_livre(esp as u16, 10); self.novo_grupo(esp as u16, l.unwrap_or(c as u32), l.is_none()) } else { 0 };
                    let genes = genetica::fundador(&mut self.s);
                    let tr = genetica::tracos(&genes);
                    self.animais.push(Animal { n: 1, esp: esp as u16, macho: j % 2 == 0 && !e.assexuada, idade: e.maturidade * 1.2, massa: e.massa, reserva: 0.6, sede: 0.0, casa: c as u32, grupo, prenhe: -1.0, espera: 0.0, leite: 0.0, crias: 0.0, genes, pai: None, tr });
                    self.contas[esp].imigrantes += 1;
                }
                self.contas[esp].extinta = None;
            }
        }
        let depois = self.contar();
        for i in 0..ne { if depois[i] == 0 && self.contas[i].extinta.is_none() && self.contas[i].inicio > 0 { self.contas[i].extinta = Some(self.dia); self.eventos.push(json!({ "dia": self.dia, "tipo": "extincao", "especie": self.especies[i].id })); } }
    }
    /// Junta animais parecidos quando há agentes a mais e separa-os quando há a menos. O número de animais não muda.
    fn reamostrar(&mut self) {
        for esp in 0..self.especies.len() {
            if self.especies[esp].dieta.carne > 0.5 { continue; }
            let mut v: Vec<usize> = (0..self.animais.len()).filter(|&i| self.animais[i].esp as usize == esp).collect();
            if v.len() > self.limite * 3 / 2 {
                v.sort_by(|&a, &b| { let (a, b) = (&self.animais[a], &self.animais[b]); a.macho.cmp(&b.macho).then((a.prenhe >= 0.0).cmp(&(b.prenhe >= 0.0))).then(a.idade.total_cmp(&b.idade)) });
                let mut sobram = v.len() - self.limite;
                let mut k = 0;
                while k + 1 < v.len() && sobram > 0 {
                    let (i, j) = (v[k], v[k + 1]);
                    if self.animais[i].macho == self.animais[j].macho && (self.animais[i].prenhe >= 0.0) == (self.animais[j].prenhe >= 0.0) {
                        let (a, b) = (self.animais[i].clone(), self.animais[j].clone());
                        // os genes, a casa e a gravidez são os de um deles, sorteado pelo peso de cada um
                        let (mut fica, sai) = if self.s.chance(a.n as f64 / (a.n + b.n) as f64) { (a, b) } else { (b, a) };
                        let (x, y) = (fica.n as f64, sai.n as f64);
                        fica.reserva = (fica.reserva * x + sai.reserva * y) / (x + y);
                        fica.idade = (fica.idade * x + sai.idade * y) / (x + y);
                        fica.n += sai.n;
                        self.animais[i] = fica; self.animais[j].n = 0;
                        sobram -= 1;
                    }
                    k += 2;
                }
            } else if v.len() < self.limite / 2 {
                v.sort_by(|&a, &b| self.animais[b].n.cmp(&self.animais[a].n));
                for &i in v.iter().take(self.limite / 2) { if self.animais[i].n > 1 { let mut b = self.animais[i].clone(); b.n /= 2; self.animais[i].n -= b.n; self.animais.push(b); } }
            }
        }
        self.animais.retain(|a| a.n > 0);
    }

    // ---------- leitura ----------
    pub fn estado(&self) -> Value {
        let num = self.contar();
        let presas: Vec<Value> = self.especies.iter().enumerate().map(|(i, e)| {
            let v: Vec<&Animal> = self.animais.iter().filter(|a| a.esp as usize == i).collect();
            let t = (num[i] as f64).max(1.0);
            let med = |f: &dyn Fn(&Animal) -> f64| v.iter().map(|a| f(a) * a.n as f64).sum::<f64>() / t;
            let c = &self.contas[i];
            json!({ "id": e.id, "nome": e.nome, "nivelTrofico": e.nivel_trofico, "animais": num[i], "inicio": c.inicio, "densidade": num[i] as f64 / self.area(e).max(1e-9), "biomassaKg": med(&|a| a.massa) * num[i] as f64,
                "reserva": med(&|a| a.reserva), "idadeAnos": med(&|a| a.idade / 365.0), "adultos": med(&|a| f64::from(a.idade >= e.maturidade)), "grupos": self.grupos.values().filter(|g| g.esp as usize == i && !g.vago).count(),
                "nascidos": c.nascidos, "mortos": CAUSAS.iter().zip(c.mortos).map(|(k, v)| (k.to_string(), json!(v))).collect::<Map<_, _>>(), "extinta": c.extinta, "imigrantes": c.imigrantes,
                "genes": genetica::TRACOS.iter().enumerate().map(|(k, n)| (n.to_string(), json!(med(&|a| a.tr[k])))).collect::<Map<_, _>>(), "heterozigotia": med(&|a| genetica::heterozigotia(&a.genes)),
                "come": self.especies.iter().filter(|x| e.caca(x)).map(|x| x.id.clone()).collect::<Vec<_>>() })
        }).collect();
        let casas: Vec<_> = self.flora.casas.iter().filter(|c| c.aquatica == 0).collect();
        let q = (casas.len() as f64).max(1.0);
        let m = |f: &dyn Fn(&crate::flora::Casa) -> f64| casas.iter().map(|c| f(c)).sum::<f64>() / q;
        json!({ "dia": self.dia, "ano": self.dia / 365, "diaDoAno": self.dia % 365 + 1, "temperatura": self.hoje.t, "chuva": self.hoje.chuva, "horasDia": self.hoje.horas, "terraKm2": self.terra_km2, "aguaKm2": self.agua_km2,
            "plantas": { "erva": m(&|c| c.erva), "arbustos": m(&|c| c.arbusto), "folhas": m(&|c| c.folha), "lenho": m(&|c| c.lenho), "frutos": m(&|c| c.fruto), "insetos": m(&|c| c.insetos), "mana": m(&|c| c.mana), "neve": m(&|c| c.neve), "aguaSolo": m(&|c| c.agua / c.capacidade), "azoto": m(&|c| c.azoto()) },
            "especies": presas })
    }
    pub fn resumo(&self) -> Value {
        let mut b: BTreeMap<String, u32> = BTreeMap::new();
        let mut k: BTreeMap<String, u32> = BTreeMap::new();
        let mut ar: BTreeMap<String, u32> = BTreeMap::new();
        let mut ro: BTreeMap<String, u32> = BTreeMap::new();
        for c in 0..self.flora.casas.len() {
            *b.entry(self.clima.biomas[self.clima.bioma[c] as usize].clone()).or_default() += 1;
            if self.g.mar[c] { continue; }
            *k.entry(self.clima.koppen[c].clone()).or_default() += 1;
            *ro.entry(self.g.nomes[self.g.rocha[c] as usize].clone()).or_default() += 1;
            let e = self.flora.casas[c].especie;
            if e != crate::flora::SEM_ARVORE { *ar.entry(self.flora.arvores[e as usize].0.clone()).or_default() += 1; }
        }
        let f = |v: &[f32]| { let t: Vec<f64> = (0..v.len()).filter(|&c| !self.g.mar[c]).map(|c| v[c] as f64).collect(); let n = t.len().max(1) as f64; json!({ "min": t.iter().cloned().fold(f64::MAX, f64::min), "media": t.iter().sum::<f64>() / n, "max": t.iter().cloned().fold(f64::MIN, f64::max) }) };
        json!({ "semente": self.semente, "casas": self.g.n, "celula": self.g.celula, "clima": self.clima.regime.nome, "terraKm2": self.terra_km2, "aguaDoceKm2": self.agua_km2, "altura": f(&self.g.altura), "temperatura": f(&self.clima.temperatura), "chuva": f(&self.clima.chuva), "maiorCaudal": self.caudal.iter().cloned().fold(0.0, f32::max),
            "biomas": b, "koppen": k, "rochas": ro, "arvores": ar, "especies": self.especies.iter().map(|e| e.id.clone()).collect::<Vec<_>>() })
    }
    /// Um mapa: um número por casa, linha a linha a partir do norte.
    pub fn camada(&self, nome: &str) -> Result<Vec<f32>, String> {
        let f = |x: &dyn Fn(&crate::flora::Casa) -> f64| self.flora.casas.iter().map(|c| x(c) as f32).collect::<Vec<f32>>();
        Ok(match nome {
            "altura" => self.g.altura.clone(), "declive" => self.g.declive.clone(), "rocha" => self.g.rocha.clone(), "solo" => self.g.solo.clone(), "lago" => self.g.lago.clone(), "areia" => self.g.areia.clone(), "argila" => self.g.argila.clone(), "ph" => self.g.ph.clone(), "nutrientes" => self.g.nutrientes.clone(),
            "caudal" => self.caudal.clone(), "larguraRio" => self.largura.clone(), "temperatura" => self.clima.temperatura.clone(), "chuva" => self.clima.chuva.clone(), "pet" => self.clima.pet.clone(), "bioma" => self.clima.bioma.iter().map(|&b| b as f32).collect(),
            "agua" => f(&|c| c.aquatica as f64), "erva" => f(&|c| c.erva), "arbustos" => f(&|c| c.arbusto), "folhas" => f(&|c| c.folha), "lenho" => f(&|c| c.lenho), "frutos" => f(&|c| c.fruto), "insetos" => f(&|c| c.insetos), "algas" => f(&|c| c.algas), "neve" => f(&|c| c.neve), "mana" => f(&|c| c.mana),
            "aguaSolo" => f(&|c| if c.aquatica > 0 { 1.0 } else { c.agua / c.capacidade }), "npp" => f(&|c| c.npp), "arvore" => f(&|c| c.especie as f64), "distAgua" => self.dist_agua.clone(), "risco" => self.risco.clone(),
            _ => match nome.strip_prefix("animais:").and_then(|id| self.especies.iter().position(|e| e.id == id)) {
                Some(i) => { let mut v = vec![0.0; self.flora.casas.len()]; for a in &self.animais { if a.esp as usize == i { v[a.casa as usize] += a.n as f32; } } v }
                None => return Err(format!("camada desconhecida: {nome}")),
            },
        })
    }
    /// Lê o histórico e diz se o habitat se aguenta.
    pub fn avaliar(&self) -> Value {
        let h = &self.historico;
        let ult = &h[h.len().saturating_sub(73)..]; // os últimos dois anos
        let mut avisos: Vec<String> = vec![];
        let esp: Vec<Value> = self.especies.iter().enumerate().map(|(i, e)| {
            let s: Vec<f64> = h.iter().map(|x| x[i + 1] as f64).collect();
            let m = s.iter().sum::<f64>() / s.len() as f64;
            let dp = (s.iter().map(|x| (x - m).powi(2)).sum::<f64>() / s.len() as f64).sqrt();
            let fim = ult.iter().map(|x| x[i + 1] as f64).sum::<f64>() / ult.len() as f64;
            let estado = if self.contas[i].extinta.is_some() { "extinta" } else if fim < self.contas[i].inicio as f64 * 0.15 { "em queda" } else { "persiste" };
            if estado == "extinta" { avisos.push(format!("{}: extinta no dia {}", e.nome, self.contas[i].extinta.unwrap())); }
            if estado == "em queda" { avisos.push(format!("{}: caiu para menos de 15 % do início", e.nome)); }
            if e.carnivoro() && e.dieta.carne > 0.5 && !self.especies.iter().any(|x| e.caca(x)) { avisos.push(format!("{}: não tem presas neste mundo", e.nome)); }
            if e.dieta.carne > 0.5 && self.area(e) < e.territorio * 2.0 { avisos.push(format!("{}: um território tem {} km² e o mundo só tem {:.0} km²", e.nome, e.territorio, self.area(e))); }
            json!({ "id": e.id, "estado": estado, "inicio": self.contas[i].inicio, "fim": fim, "minimo": s.iter().cloned().fold(f64::MAX, f64::min), "maximo": s.iter().cloned().fold(0.0, f64::max), "media": m, "variacao": if m > 0.0 { dp / m } else { 0.0 } })
        }).collect();
        let vivos = self.contas.iter().filter(|c| c.extinta.is_none()).count();
        for e in &self.especies { if e.dieta.mana >= 0.5 && self.mana <= 0.0 { avisos.push(format!("{}: vive de mana e este mundo não tem («mana»: 1)", e.nome)); } }
        let herbivoros = self.especies.iter().any(|e| e.dieta.erva > 0.3 || e.dieta.folhas > 0.3 || e.dieta.mana > 0.3);
        if !self.especies.is_empty() && !herbivoros { avisos.push("não há herbívoros: os predadores não têm base de comida".into()); }
        json!({ "anos": self.dia as f64 / 365.0, "persistem": vivos, "total": self.especies.len(), "avisos": avisos, "especies": esp })
    }
}
