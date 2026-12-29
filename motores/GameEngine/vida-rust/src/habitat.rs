//! Animais vivos, um a um, em tempo real: veem, têm fome, sede, sono e medo, escolhem o que fazer e mexem-se com as leis do corpo.
//! O terreno, o tempo e as plantas são os mesmos do ecossistema (um «Mundo» sem animais, com casas de poucos metros).
//! O jogo chama passo(dt) em cada fotograma e lê «vista»: PASSO_VISTA números por animal.
use crate::ecossistema::{fartura, gasto_dia, no_cio, Mundo, KJ_CARNE, KJ_GORDURA};
use crate::especies::{self, Especie};
use crate::flora::COMIDAS;
use crate::genetica::{self, Genoma};
use crate::{geologia, leis, locomocao};
use crate::sorte::Sorte;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::f64::consts::{PI, TAU};
use std::rc::Rc;

pub const PASSO_VISTA: usize = 28;
pub const CAMPOS: [&str; PASSO_VISTA] = ["id", "especie", "x", "y", "z", "rumo", "velocidade", "acao", "massa", "barriga", "sede", "sono", "medo", "folego", "reserva", "idadeAnos", "macho", "fase", "andamento", "prenhe",
    "pata0x", "pata0y", "pata1x", "pata1y", "pata2x", "pata2y", "pata3x", "pata3y"];
pub const ACOES: [&str; 15] = ["parado", "vaguear", "pastar", "beber", "dormir", "fugir", "espreitar", "perseguir", "comerCarne", "seguirGrupo", "seguirMae", "acasalar", "alerta", "ameacar", "atacar"];
use Acao::*;
#[derive(Clone, Copy, PartialEq, Debug)]
#[repr(u8)]
pub enum Acao { Parado, Vaguear, Pastar, Beber, Dormir, Fugir, Espreitar, Perseguir, ComerCarne, SeguirGrupo, SeguirMae, Acasalar, Alerta, Ameacar, Atacar }

pub struct Bicho {
    pub id: u32, pub esp: usize, pub macho: bool, pub idade: f64, pub massa: f64, pub tr: [f64; 5], genes: Genoma, pai: Option<Box<Genoma>>,
    pub x: f64, pub z: f64, pub alto: f64, pub rumo: f64, pub v: f64, pub fase: f64,
    pub acao: Acao, alvo: u32, destino: Option<(f64, f64)>, espera: f64, pub desde: f64, ziguezague: f64, falhou: f64,
    pub reserva: f64, pub barriga: f64, pub sede: f64, pub sono: f64, pub medo: f64, pub folego: f64,
    pub prenhe: f64, descanso: f64, pub mae: u32, pub grupo: u32, porque: [f64; 15], /// segundos até poder carregar outra vez; a carga é só de aviso?; já avisou este intruso?
    calma: f64, finge: bool, avisou: bool, morto: Option<&'static str>, assassino: u32,
}
pub struct Carcaca { pub id: u32, pub x: f64, pub z: f64, pub kg: f64, pub esp: usize, pub dias: f64 }
/// Algo que mete medo e não é um bicho do habitat: o jogador, um carro, um tiro.
pub struct Ameaca { pub x: f64, pub z: f64, pub v: f64, pub raio: f64, /// kg: uma pessoa tem 70; um carro pesa tanto que ninguém o enfrenta
    pub massa: f64 }

pub struct Habitat {
    pub m: Mundo, pub especies: Vec<Rc<Especie>>, pub bichos: Vec<Bicho>, pub carcacas: Vec<Carcaca>, pub ameacas: Vec<Ameaca>, pub eventos: Vec<Value>, pub vista: Vec<f32>,
    /// segundos do corpo por segundo real (240: um dia dura 6 minutos); vezes que a idade corre mais depressa ainda
    pub escala: f64, pub escala_vida: f64, pub limite: usize, pub segundos: f64, pub hora: f64,
    idx: HashMap<u32, usize>, agua: Vec<u32>, come: Vec<Vec<bool>>, grelha: Vec<Vec<u32>>, lado: usize, tam: f64, seguinte: u32, s: Sorte,
}

fn dif(a: f64) -> f64 { (a + PI).rem_euclid(TAU) - PI }
/// Velocidades de cruzeiro (m/s): Froude 0,25 a passo e 1,2 a trote.
fn ritmo(e: &Especie, fr: f64) -> f64 { if e.habitat == "agua" { (e.vmax / 3.6 * fr * 0.25).max(0.05) } else { (fr * 9.81 * e.anca).sqrt().min(e.vmax / 3.6 * 0.6) } }
/// Fração da velocidade máxima que o animal aguenta sem ficar sem ar. Lobos e hienas são de fundo, os gatos são de arranque.
fn critica(e: &Especie) -> f64 { if e.social == "matilha" || e.id == "hiena" { 0.72 } else if e.dieta.carne > 0.5 { 0.4 } else { 0.55 } }

impl Habitat {
    pub fn novo(v: &Value) -> Result<Habitat, String> {
        let mut w = v.clone();
        let o = w.as_object_mut().ok_or("habitat: falta o objeto de opções")?;
        let lista = o.remove("especies").unwrap_or(Value::Null);
        if !o.contains_key("mana") && lista.as_array().map_or(false, |a| a.iter().any(|x| especies::resolver(x).map_or(false, |e| e.dieta.mana > 0.0))) { o.insert("mana".into(), json!(1)); }
        let geo = o.entry("geologia").or_insert(json!({}));
        if let Some(g) = geo.as_object_mut() { for (k, x) in [("casas", json!(48)), ("celula", json!(12)), ("relevo", json!(30)), ("tipo", json!("continente")), ("lagoa", json!(70))] { g.entry(k).or_insert(x); } }
        let mut m = Mundo::novo(&w)?;
        // começar noutro dia do ano: as plantas e a neve vivem esses dias primeiro
        for _ in 1..v.get("dia").and_then(Value::as_u64).unwrap_or(1).clamp(1, 365) { m.passo(); }
        let n = m.g.n;
        // de cada casa, qual é a água doce mais perto
        let mut agua = vec![u32::MAX; n * n];
        let mut fila: std::collections::VecDeque<usize> = (0..n * n).filter(|&c| m.dist_agua[c] == 0.0).collect();
        for &c in &fila { agua[c] = c as u32; }
        while let Some(c) = fila.pop_front() { for (q, _) in geologia::vizinhas(c, n) { if agua[q] == u32::MAX && !m.g.mar[q] { agua[q] = agua[c]; fila.push_back(q); } } }
        let f = |k: &str, d: f64| v.get(k).and_then(Value::as_f64).unwrap_or(d);
        let tam = (n as f64 * m.g.celula / 32.0).max(10.0);
        let mut h = Habitat { s: Sorte::nova(&format!("{}-habitat", m.semente)), especies: vec![], bichos: vec![], carcacas: vec![], ameacas: vec![], eventos: vec![], vista: vec![], escala: f("escala", 240.0).clamp(1.0, 5000.0), escala_vida: f("escalaVida", 1.0).clamp(0.0, 2000.0), limite: f("limite", 600.0).clamp(1.0, 4000.0) as usize,
            segundos: 0.0, hora: f("hora", 7.0).rem_euclid(24.0), idx: HashMap::new(), agua, come: vec![], grelha: vec![vec![]; 32 * 32], lado: 32, tam, seguinte: 1, m };
        match lista {
            Value::Null => {}
            Value::String(s) if s == "auto" => { let l = h.m.comunidade_livre(); let nomes = l.clone(); for e in l { if e.massa < 0.02 || e.habitat == "agua" || e.dieta.carne > 0.5 && (e.massa < 1.0 || !nomes.iter().any(|x| e.caca(x))) { continue; } let q = if e.dieta.carne > 0.5 { if e.grupo > 2.0 { 4 } else { 2 } } else { (h.m.area(&e) * e.densidade_max.min(leis::densidade_herbivoros(e.massa) * 3.0)).clamp(4.0, 30.0) as u32 }; h.por(e, q, None)?; } }
            Value::Array(a) => for x in &a { let q = x.get("quantos").and_then(Value::as_u64).map(|q| q as u32); let e = especies::resolver(x)?; let q = q.unwrap_or((e.grupo as u32).max(2)); h.por(e, q, None)?; },
            _ => return Err("«especies» é uma lista de nomes ou fichas, ou \"auto\"".into()),
        }
        h.escrever();
        Ok(h)
    }
    pub fn tamanho(&self) -> f64 { self.m.g.n as f64 * self.m.g.celula }
    fn casa(&self, x: f64, z: f64) -> usize { let (n, c) = (self.m.g.n, self.m.g.celula); ((z / c) as usize).min(n - 1) * n + ((x / c) as usize).min(n - 1) }
    fn centro(&self, c: usize) -> (f64, f64) { let (n, k) = (self.m.g.n, self.m.g.celula); (((c % n) as f64 + 0.5) * k, ((c / n) as f64 + 0.5) * k) }
    fn serve(&self, e: &Especie, x: f64, z: f64) -> bool { let t = self.tamanho(); x >= 1.0 && z >= 1.0 && x < t - 1.0 && z < t - 1.0 && self.m.flora.casas[self.casa(x, z)].aquatica == u8::from(e.habitat == "agua") }
    /// Põe animais no habitat. Sem posição, cada grupo começa num sítio com comida.
    pub fn por(&mut self, e: Especie, quantos: u32, onde: Option<(f64, f64)>) -> Result<Vec<u32>, String> {
        let esp = match self.especies.iter().position(|x| x.id == e.id) { Some(i) => i, None => {
            self.especies.push(Rc::new(e.clone()));
            self.come = self.especies.iter().map(|p| self.especies.iter().map(|q| p.caca(q)).collect()).collect();
            self.especies.len() - 1
        } };
        let e = self.especies[esp].clone();
        let casas: Vec<usize> = (0..self.m.flora.casas.len()).filter(|&c| { let (x, z) = self.centro(c); self.serve(&e, x, z) }).collect();
        if casas.is_empty() { return Err(format!("não há sítio para «{}» neste habitat", e.id)); }
        if let Some((x, z)) = onde { if !self.serve(&e, x, z) { return Err(format!("«{}» não pode viver nesse sítio", e.id)); } }
        let mut ids = vec![];
        let (mut centro, mut grupo) = ((0.0, 0.0), 0);
        let porgrupo = if e.social == "solitario" { 1 } else { (e.grupo as u32).max(2) };
        for i in 0..quantos {
            if self.bichos.len() >= self.limite { break; }
            if i % porgrupo == 0 {
                grupo = self.seguinte;
                centro = onde.unwrap_or_else(|| { let mut m = (f64::MIN, casas[0]); for _ in 0..8 { let c = casas[self.s.indice(casas.len())]; let v = fartura(&self.m.flora.casas[c], &e) + self.s.n() * 0.4; if v > m.0 { m = (v, c); } } self.centro(m.1) });
            }
            let raio = 3.0 + e.anca * 4.0 * (porgrupo as f64).sqrt();
            let mut p = centro;
            for _ in 0..12 { let (a, r) = (self.s.n() * TAU, self.s.n().sqrt() * raio); let q = (centro.0 + a.cos() * r, centro.1 + a.sin() * r); if self.serve(&e, q.0, q.1) { p = q; break; } }
            let vida = e.longevidade * 365.0;
            let idade = e.maturidade * 1.05 + (vida * 0.7 - e.maturidade).max(0.0) * self.s.n().powi(2);
            let genes = genetica::fundador(&mut self.s);
            let id = self.nascer(esp, i % 2 == 1 && !e.assexuada, idade, genes, p, 0, grupo);
            ids.push(id);
        }
        self.escrever();
        Ok(ids)
    }
    fn nascer(&mut self, esp: usize, macho: bool, idade: f64, genes: Genoma, p: (f64, f64), mae: u32, grupo: u32) -> u32 {
        let id = self.seguinte; self.seguinte += 1;
        let e = self.especies[esp].clone();
        let tr = genetica::tracos(&genes);
        self.idx.insert(id, self.bichos.len());
        self.bichos.push(Bicho { id, esp, macho, idade, massa: e.massa_na_idade(idade) * tr[1], tr, genes, pai: None, x: p.0, z: p.1, alto: 0.0, rumo: self.s.n() * TAU, v: 0.0, fase: self.s.n(), acao: Parado, alvo: 0, destino: None, espera: self.s.n() * 0.5, desde: 0.0, ziguezague: 0.0, falhou: 0.0,
            reserva: 0.7, barriga: 0.3 + 0.4 * self.s.n(), sede: self.s.n() * 0.4, sono: self.s.n() * 0.4, medo: 0.0, folego: 1.0, prenhe: -1.0, descanso: 0.0, mae, grupo, porque: [0.0; 15], calma: 0.0, finge: false, avisou: false, morto: None, assassino: 0 });
        id
    }
    fn evento(&mut self, v: Value) { if self.eventos.len() >= 1000 { self.eventos.drain(..500); } self.eventos.push(v); }
    pub fn achar(&self, id: u32) -> Option<usize> { self.idx.get(&id).copied() }
    /// Quanta luz há (0 noite, 1 dia).
    pub fn luz(&self) -> f64 { let meio = self.m.hoje.horas / 2.0; ((meio - (self.hora - 12.0).abs()) / 0.8 + 0.5).clamp(0.0, 1.0) }
    fn ativo(&self, e: &Especie) -> f64 {
        let l = self.luz();
        let meio = self.m.hoje.horas / 2.0;
        match e.atividade.as_str() { "diurno" => l, "noturno" => 1.0 - l, "crepuscular" => (1.5 - ((self.hora - 12.0).abs() - meio).abs() / 2.0).clamp(0.15, 1.0), _ => 0.7 }
    }
    fn visao(&self, e: &Especie) -> f64 { let l = self.luz(); match e.atividade.as_str() { "diurno" => 0.3 + 0.7 * l, "noturno" => 1.0 - 0.15 * l, _ => 0.65 + 0.35 * l } }

    pub fn passo(&mut self, dt: f64) {
        // com quadros lentos, anda em fatias: a perseguição não salta por cima da presa
        let k = (dt / 0.05).ceil().clamp(1.0, 40.0) as usize;
        for _ in 0..k { self.fatia(dt.min(2.0) / k as f64); }
        self.escrever();
    }
    fn fatia(&mut self, dt: f64) {
        self.segundos += dt;
        let dias = dt * self.escala / 86400.0;
        self.hora += dias * 24.0;
        while self.hora >= 24.0 { self.hora -= 24.0; self.m.passo(); }
        for g in &mut self.grelha { g.clear(); }
        for (i, b) in self.bichos.iter().enumerate() { let c = |v: f64| ((v / self.tam) as usize).min(self.lado - 1); self.grelha[c(b.z) * self.lado + c(b.x)].push(i as u32); }
        for i in 0..self.bichos.len() {
            if self.bichos[i].morto.is_some() { continue; }
            self.bichos[i].espera -= dt; self.bichos[i].desde += dt;
            if self.bichos[i].espera <= 0.0 {
                self.decidir(i);
                let b = &mut self.bichos[i];
                b.espera = if matches!(b.acao, Fugir | Perseguir | Atacar | Ameacar) { 0.12 } else if b.acao == Dormir { 1.0 } else { 0.35 } * (0.8 + 0.4 * self.s.n());
            }
            self.agir(i, dt, dias);
            self.corpo(i, dt, dias);
        }
        let podre = 0.06 * 2f64.powf((self.m.hoje.t - 10.0) / 10.0);
        for c in &mut self.carcacas { c.kg *= 1.0 - (podre * dias).min(1.0); c.dias += dias; }
        self.carcacas.retain(|c| c.kg > 0.02);
        if self.bichos.iter().any(|b| b.morto.is_some()) {
            for i in 0..self.bichos.len() {
                let Some(causa) = self.bichos[i].morto else { continue };
                let (id, esp, x, z, kg, por) = { let b = &self.bichos[i]; (b.id, b.esp, b.x, b.z, b.massa * 0.65, b.assassino) };
                let nome = self.especies[esp].id.clone();
                self.carcacas.push(Carcaca { id, x, z, kg, esp, dias: 0.0 });
                self.evento(json!({ "t": self.segundos, "tipo": "morte", "id": id, "especie": nome, "causa": causa, "por": if por > 0 { json!(por) } else { Value::Null }, "x": x, "z": z }));
            }
            self.bichos.retain(|b| b.morto.is_none());
            self.idx = self.bichos.iter().enumerate().map(|(i, b)| (b.id, i)).collect();
        }
    }
    fn perto(&self, x: f64, z: f64, r: f64, mut f: impl FnMut(usize, f64)) {
        let c = |v: f64| ((v / self.tam).max(0.0) as usize).min(self.lado - 1);
        for j in c(z - r)..=c(z + r) { for i in c(x - r)..=c(x + r) { for &k in &self.grelha[j * self.lado + i] {
            let b = &self.bichos[k as usize];
            if b.morto.is_some() { continue; }
            let d = (b.x - x).hypot(b.z - z);
            if d <= r { f(k as usize, d); }
        } } }
    }
    /// Até que distância «a» dá por «b»: visão, luz, mato, sono, ângulo e a furtividade de quem vem devagar.
    fn alcance(&self, a: &Bicho, b: &Bicho) -> f64 {
        let (e, o) = (&self.especies[a.esp], &self.especies[b.esp]);
        if a.acao == Dormir { return e.detecao * 0.12; }
        let ang = dif((b.z - a.z).atan2(b.x - a.x) - a.rumo).abs();
        // as presas têm os olhos de lado e veem quase tudo; os predadores veem para a frente
        let campo = if e.dieta.carne > 0.5 { 1.9 } else { 2.7 };
        let c = &self.m.flora.casas[self.casa(b.x, b.z)];
        let mato = 1.0 - 0.5 * ((c.arbusto + c.folha) / 500.0).min(1.0);
        let porte = (o.massa / e.massa).powf(0.2).clamp(0.5, 1.6);
        e.detecao * a.tr[2] * self.visao(e) * mato * porte * if ang < campo { 1.0 } else { 0.3 } * if b.acao == Espreitar { 0.35 } else if b.v < 0.1 { 0.7 } else { 1.0 } * if matches!(a.acao, Alerta | Fugir) { 1.4 } else { 1.0 }
    }
    fn decidir(&mut self, i: usize) {
        let b = &self.bichos[i];
        let e = self.especies[b.esp].clone();
        let (bx, bz, caca, novo) = (b.x, b.z, e.dieta.carne > 0.5, b.idade < e.desmame);
        let mut p = [0.0f64; 15];
        // ---- quem está à volta ----
        let vej = e.detecao * 1.6;
        let mut perigo: Option<(f64, f64, f64, f64)> = None; // (urgência, x, z, distância)
        let mut presa: Option<(f64, usize, f64)> = None;
        let mut par: Option<(f64, usize)> = None;
        let (mut gx, mut gz, mut gn, mut susto) = (0.0, 0.0, 0.0, 0.0f64);
        let cio = b.idade >= e.maturidade && no_cio(&e, self.m.hoje.doano, self.m.clima.regime.sul());
        let companheiros = if caca && e.grupo > 2.0 { let mut n = 0.0; self.perto(bx, bz, 60.0, |j, _| if self.bichos[j].grupo == b.grupo { n += 1.0; }); n } else { 1.0f64 };
        let fome = (1.0 - b.barriga) * 0.6 + (1.0 - b.reserva) * 0.7;
        self.perto(bx, bz, vej, |j, d| {
            if j == i { return; }
            let o = &self.bichos[j];
            if self.come[o.esp][b.esp] && !(o.acao == Dormir) {
                if d > self.alcance(b, o) { return; }
                let oe = &self.especies[o.esp];
                // distância a que vale a pena fugir (Ydenberg & Dill 1986), maior se vem na minha direção
                let vem = dif((bz - o.z).atan2(bx - o.x) - o.rumo).abs() < 0.6 && o.v > ritmo(oe, 0.3);
                let fid = leis::distancia_fuga(oe.vmax, e.vmax) * b.tr[3] * if vem { 1.8 } else { 1.0 } * if o.acao == Perseguir { 1.6 } else { 1.0 };
                let u = (fid / d.max(0.5)).min(4.0);
                if perigo.map_or(true, |q| u > q.0) { perigo = Some((u, o.x, o.z, d)); }
            } else if o.esp == b.esp {
                if o.grupo == b.grupo { gx += o.x; gz += o.z; gn += 1.0; }
                if d < e.detecao * 0.5 && o.acao == Fugir { susto = susto.max(o.medo * 0.8); } // o medo pega-se
                if cio && !e.assexuada && o.macho != b.macho && o.idade >= e.maturidade { let f = if b.macho { o } else { b }; if f.prenhe < 0.0 && f.descanso <= 0.0 && f.reserva > 0.3 && par.map_or(true, |q| d < q.0) { par = Some((d, j)); } }
            } else if !novo && self.come[b.esp][o.esp] && fome > 0.25 {
                if d > self.alcance(b, o) { return; }
                let oe = &self.especies[o.esp];
                let porte = (b.massa * companheiros.min(8.0) / o.massa).sqrt().min(1.0);
                let fraco = if o.idade < oe.maturidade * 0.5 { 1.6 } else { 1.0 } * if o.reserva < 0.2 { 1.4 } else { 1.0 };
                let ganho = (o.massa * 0.65 / (b.massa * 0.12)).min(1.0);
                // caça-se o que dá mais por menos corrida; quem já foi escolhido mantém-se
                let v = ganho * porte * porte * fraco * (e.vmax / (oe.vmax * (o.massa / oe.massa).powf(0.2))).clamp(0.4, 2.5) / (1.0 + d / e.detecao * 1.5) * if o.id == b.alvo { 1.5 } else { 1.0 };
                if presa.map_or(true, |q| v > q.0) { presa = Some((v, j, d)); }
            }
        });
        // uma pessoa: os medrosos fogem, os corajosos enfrentam-na. As crias defendidas dão coragem.
        let perto_cria = !novo && self.bichos.iter().any(|o| o.mae == b.id && o.idade < e.desmame && (o.x - bx).hypot(o.z - bz) < 40.0);
        let mut intruso: Option<(f64, f64, f64, f64, f64)> = None; // (distância, x, z, velocidade, massa)
        for a in &self.ameacas { let d = (a.x - bx).hypot(a.z - bz);
            let coragem = (e.coragem + if perto_cria { 0.2 } else { 0.0 }) / b.tr[3].max(0.5) * (b.massa * companheiros.min(4.0) * 2.0 / a.massa).sqrt().min(1.0);
            if !novo && e.habitat != "agua" && coragem >= 0.35 { if intruso.map_or(true, |q| d < q.0) { intruso = Some((d, a.x, a.z, a.v, a.massa)); } continue; }
            let r = a.raio * (0.6 + 0.4 * (a.v / 3.0).min(2.0)) * b.tr[3] * if b.acao == Dormir { 0.3 } else { 1.0 } * if e.massa > 1000.0 { 0.4 } else { 1.0 }; if d < r * 2.0 { let u = r / d.max(0.5); if perigo.map_or(true, |q| u > q.0) { perigo = Some((u.min(4.0), a.x, a.z, d)); } } }
        // ---- a utilidade de cada ação ----
        let ativo = self.ativo(&e);
        let f = &self.m.flora.casas[self.casa(bx, bz)];
        let veg = e.dieta.vegetal();
        let aqui = fartura(f, &e);
        p[Vaguear as usize] = 0.08 + 0.12 * ativo;
        p[Dormir as usize] = b.sono * (1.15 - ativo) * 1.1 + if b.acao == Dormir { 0.25 } else { 0.0 };
        p[Beber as usize] = if e.habitat == "agua" || caca && b.sede < 0.4 { 0.0 } else { b.sede.powi(2) * 1.5 + if b.acao == Beber && b.sede > 0.05 { 0.35 } else { 0.0 } };
        if e.agua_metabolica { p[Beber as usize] *= 0.3; }
        if !novo && veg > 0.0 { p[Pastar as usize] = fome * (0.45 + 0.55 * ativo) * if caca { 0.5 } else { 1.0 } + if b.acao == Pastar && b.barriga < 0.95 { 0.1 } else { 0.0 }; }
        if let Some((u, ..)) = perigo { if u >= 1.0 { p[Fugir as usize] = 1.2 + u; } else if u > 0.35 { p[Alerta as usize] = 0.35 + u * 0.5; } }
        let aviso = (8.0 + 1.6 * b.massa.powf(0.33)) * if perto_cria { 1.6 } else { 1.0 } * if b.acao == Dormir { 0.5 } else { 1.0 };
        let mut finge = b.finge;
        if let Some((d, _, _, v, massa)) = intruso {
            susto = 0.0; // quem enfrenta não se assusta com a fuga dos outros
            let presa = caca && massa >= e.presa[0] && massa <= e.presa[1] && fome > if self.luz() < 0.3 && ativo > 0.5 { 0.45 } else { 0.6 };
            // carrega quando está encostado, quando tem fome, ou quando alguém corre ao pé de um caçador
            let motivo = d < aviso * 0.45 || (presa || caca && v > 4.0) && d < aviso * 1.5;
            if d < aviso * 2.0 { p[Alerta as usize] = 0.7 - 0.2 * d / aviso; }
            if d < aviso { p[Ameacar as usize] = 1.3 + 0.5 * (1.0 - d / aviso); }
            if b.calma <= 0.0 && b.folego > 0.05 && (motivo || b.acao == Atacar && d < aviso * 2.5) { p[Atacar as usize] = 2.5; if b.acao != Atacar { finge = !presa && !b.avisou && b.id % 4 != 0; } }
        }
        let avisou = b.avisou && intruso.map_or(false, |q| q.0 < aviso * 3.0);
        if susto > 0.4 && p[Fugir as usize] == 0.0 { p[if perigo.is_some() || susto > 0.6 { Fugir } else { Alerta } as usize] = 0.6 + susto; }
        if b.medo > 0.5 && b.acao == Fugir { p[Fugir as usize] = p[Fugir as usize].max(0.9 + b.medo * 0.4); }
        let mut comida = None;
        if e.dieta.carne > 0.0 && fome > 0.12 && !novo {
            let mut m = f64::MAX;
            for c in &self.carcacas { let d = (c.x - bx).hypot(c.z - bz); if c.esp != b.esp && c.kg > 0.05 && d < e.detecao * 3.0 && d < m && (e.necrofago > 0.3 || c.dias < 1.0) { m = d; comida = Some(c.id); } }
            if comida.is_some() { p[ComerCarne as usize] = fome * 1.4 + 0.15 + if b.acao == ComerCarne { 0.2 } else { 0.0 }; }
        } else if e.necrofago > 0.5 && b.reserva < 0.5 && !novo { for c in &self.carcacas { if (c.x - bx).hypot(c.z - bz) < 40.0 { comida = Some(c.id); p[ComerCarne as usize] = fome * 0.6; } } }
        if let Some((v, _, d)) = presa {
            let u = fome * (0.35 + 0.65 * ativo.max(0.3)) * 1.3 * v.min(1.0).powf(0.3);
            // arranca quando está perto que chegue para o fôlego que tem
            let arranque = (e.vmax / 3.6 * if critica(&e) > 0.6 { 9.0 } else { 3.0 }).min(e.detecao * 0.8).max(4.0) * b.folego;
            if b.acao == Perseguir && b.folego > 0.03 && b.falhou <= 0.0 { p[Perseguir as usize] = u + 0.5; }
            else if b.falhou <= 0.0 && b.folego > 0.8 { p[if d < arranque { Perseguir } else { Espreitar } as usize] = u + 0.05; }
        }
        if let Some((d, _)) = par { if d < 150.0 && b.reserva > 0.3 { p[Acasalar as usize] = 0.42; } }
        let longe = if gn > 0.0 { (gx / gn - bx).hypot(gz / gn - bz) } else { 0.0 };
        if gn > 0.0 && e.social != "solitario" { p[SeguirGrupo as usize] = ((longe - 5.0 - e.anca * 3.0 * (gn as f64).sqrt()) / 40.0).clamp(0.0, 0.7); }
        if b.mae > 0 { if let Some(j) = self.achar(b.mae) { let d = (self.bichos[j].x - bx).hypot(self.bichos[j].z - bz); if novo { p[SeguirMae as usize] = if d > 2.0 + e.anca * 3.0 { 0.75 } else { 0.0 }; if self.bichos[j].acao == Fugir { p[Fugir as usize] = p[Fugir as usize].max(1.5); } } } }
        let k = (0..15).max_by(|&a, &c| p[a].total_cmp(&p[c])).unwrap();
        let nova = [Parado, Vaguear, Pastar, Beber, Dormir, Fugir, Espreitar, Perseguir, ComerCarne, SeguirGrupo, SeguirMae, Acasalar, Alerta, Ameacar, Atacar][k];
        // ---- para onde ----
        let mut destino = self.bichos[i].destino;
        let mudou = nova != self.bichos[i].acao;
        let mut alvo = 0;
        match nova {
            Fugir => {
                let (px, pz) = perigo.map_or_else(|| { let b = &self.bichos[i]; (b.x - b.rumo.cos() * 10.0, b.z - b.rumo.sin() * 10.0) }, |q| (q.1, q.2));
                // experimenta 12 rumos: longe do perigo, sem ir dar à água nem à borda do mapa
                let fuga = (bz - pz).atan2(bx - px) + self.bichos[i].ziguezague;
                let mut m = (f64::MIN, fuga);
                for k in 0..12 { let a = k as f64 * TAU / 12.0; let livre = [6.0, 14.0, 28.0].iter().filter(|&&r| self.serve(&e, bx + a.cos() * r, bz + a.sin() * r)).count() as f64; let v = dif(a - fuga).cos() + livre * 0.7 + if gn > 0.0 { 0.25 * dif(a - (gz / gn - bz).atan2(gx / gn - bx)).cos() } else { 0.0 }; if v > m.0 { m = (v, a); } }
                destino = Some((bx + m.1.cos() * 25.0, bz + m.1.sin() * 25.0));
            }
            Pastar => {
                let chegou = destino.map_or(true, |d| (d.0 - bx).hypot(d.1 - bz) < 1.5);
                if mudou || chegou {
                    // fica enquanto o sítio rende (Charnov 1976); senão procura melhor
                    if aqui > 0.75 && self.s.chance(0.7) || aqui > 0.3 && self.s.chance(0.4) { destino = Some(self.volta(&e, bx, bz, 1.0 + e.anca * 2.0)); }
                    else {
                        let r = (e.percurso * 40.0).clamp(12.0, 120.0);
                        let mut m = (f64::MIN, (bx, bz));
                        for _ in 0..7 { let q = self.volta(&e, bx, bz, r); let v = fartura(&self.m.flora.casas[self.casa(q.0, q.1)], &e) - (q.0 - bx).hypot(q.1 - bz) / r * 0.15 - if gn > 0.0 { (q.0 - gx / gn).hypot(q.1 - gz / gn) / r * 0.3 } else { 0.0 }; if v > m.0 { m = (v, q); } }
                        destino = Some(m.1);
                    }
                }
            }
            Beber => {
                let a = self.agua[self.casa(bx, bz)];
                destino = if a == u32::MAX { Some(self.volta(&e, bx, bz, 60.0)) } else { Some(self.centro(a as usize)) };
            }
            Vaguear => if mudou || destino.map_or(true, |d| (d.0 - bx).hypot(d.1 - bz) < 2.0) || self.bichos[i].desde > 40.0 {
                let r = (e.percurso * 30.0).clamp(10.0, 150.0);
                let c = if gn > 0.0 { (bx * 0.4 + gx / gn * 0.6, bz * 0.4 + gz / gn * 0.6) } else { (bx, bz) };
                destino = Some(self.volta(&e, c.0, c.1, r)); self.bichos[i].desde = 0.0;
            },
            SeguirGrupo => destino = Some((gx / gn, gz / gn)),
            SeguirMae => { alvo = self.bichos[i].mae; }
            Acasalar => alvo = self.bichos[par.unwrap().1].id,
            Espreitar | Perseguir => { let j = presa.unwrap().1; alvo = self.bichos[j].id; if mudou && nova == Perseguir { let (a, o) = (self.bichos[i].id, self.bichos[j].id); let (n1, n2) = (e.id.clone(), self.especies[self.bichos[j].esp].id.clone()); self.evento(json!({ "t": self.segundos, "tipo": "perseguicao", "id": a, "especie": n1, "presa": o, "especiePresa": n2 })); } }
            ComerCarne => alvo = comida.unwrap(),
            _ => destino = None,
        }
        if matches!(nova, Alerta | Ameacar) { if let Some((px, pz)) = perigo.map(|q| (q.1, q.2)).or(intruso.map(|q| (q.1, q.2))) { let a = (pz - bz).atan2(px - bx); destino = Some((bx + a.cos(), bz + a.sin())); } }
        let b = &mut self.bichos[i];
        b.porque = p; b.finge = finge; b.avisou = avisou;
        if let Some((u, ..)) = perigo { b.medo = b.medo.max((u * 0.5).min(1.0)); }
        b.medo = b.medo.max(susto);
        if b.acao == Perseguir && nova != Perseguir && b.desde > 0.5 { b.falhou = 25.0; }
        if mudou { b.desde = 0.0; }
        b.acao = nova; b.destino = destino; b.alvo = alvo;
    }
    fn volta(&mut self, e: &Especie, x: f64, z: f64, r: f64) -> (f64, f64) {
        for _ in 0..8 { let (a, d) = (self.s.n() * TAU, self.s.n().sqrt() * r); let q = (x + a.cos() * d, z + a.sin() * d); if self.serve(e, q.0, q.1) { return q; } }
        (x, z)
    }
    fn agir(&mut self, i: usize, dt: f64, dias: f64) {
        let e = self.especies[self.bichos[i].esp].clone();
        let (passo, trote) = (ritmo(&e, 0.25), ritmo(&e, 1.2));
        let area = self.m.g.celula * self.m.g.celula;
        let (mut quer, mut meta) = (0.0, self.bichos[i].destino);
        let (bx, bz) = (self.bichos[i].x, self.bichos[i].z);
        let alvo = self.achar(self.bichos[i].alvo).filter(|&j| self.bichos[j].morto.is_none()).map(|j| { let o = &self.bichos[j]; (j, o.x, o.z, o.v, o.rumo) });
        let max = {
            let b = &self.bichos[i];
            let top = e.vmax / 3.6 * b.tr[0] * (b.massa / e.massa).powf(0.2).min(1.05) * (0.6 + 0.4 * (b.reserva * 4.0).min(1.0));
            if b.folego <= 0.02 { top * critica(&e) * 0.8 } else { top }
        };
        match self.bichos[i].acao {
            Parado | Dormir => {}
            Alerta | Ameacar => quer = 0.001,
            Atacar => if let Some((d, x, z)) = self.ameacas.iter().map(|a| ((a.x - bx).hypot(a.z - bz), a.x, a.z)).min_by(|a, b| a.0.total_cmp(&b.0)) {
                meta = Some((x, z)); quer = max;
                let b = &mut self.bichos[i];
                let (id, massa, finge) = (b.id, b.massa, b.finge);
                // a maior parte das cargas de defesa para antes de tocar
                if d < if finge { 3.5 + e.anca } else { 0.8 + e.anca * 0.9 } {
                    b.calma = if finge { 4.0 } else { 2.5 }; b.avisou = true; b.espera = 0.0; b.v *= 0.2; quer = 0.0;
                    self.evento(json!({ "t": self.segundos, "tipo": if finge { "cargaAviso" } else { "ataque" }, "id": id, "especie": e.id, "massa": massa, "x": x, "z": z }));
                }
            } else { self.bichos[i].espera = 0.0; },
            Vaguear => quer = passo,
            SeguirGrupo => quer = trote,
            Fugir => quer = max,
            Pastar => {
                let d = meta.map_or(0.0, |m| (m.0 - bx).hypot(m.1 - bz));
                quer = if d > 8.0 { passo } else { passo * 0.25 };
                if d < 12.0 && self.bichos[i].v < passo {
                    // a comer, um animal enche-se em cerca de um terço do dia
                    let c = self.casa(bx, bz);
                    let b = &self.bichos[i];
                    let gasto = gasto_dia(&e, b.massa, &b.tr, self.m.hoje.t, self.m.hoje.horas);
                    let cel = &self.m.flora.casas[c];
                    let pesos = COMIDAS.map(|q| { let a = cel.acessivel(q, e.massa); e.dieta.de(q) * a / (a + q.meia(e.massa)) });
                    let soma: f64 = pesos.iter().sum();
                    if soma > 1e-6 && b.barriga < 1.0 {
                        let kj = 3.5 * gasto * dias * (soma / e.dieta.vegetal()).min(1.0);
                        let (mut ganho, mut agua) = (0.0, 0.0);
                        for (k, &q) in COMIDAS.iter().enumerate() { if pesos[k] > 0.0 { let g = self.m.flora.casas[c].comer(q, kj * pesos[k] / soma / q.energia() / area, e.massa) * area; ganho += g * q.energia(); agua += g / 1000.0 * q.agua(); } }
                        let b = &mut self.bichos[i];
                        b.barriga = (b.barriga + ganho / (gasto * 0.6)).min(1.0); // barriga cheia = 0,6 dias de gasto
                        b.sede = (b.sede - agua / leis::agua_diaria(b.massa, &e.classe)).max(0.0);
                    }
                }
            }
            Beber => {
                // bebe da margem
                let d = meta.map_or(f64::MAX, |m| (m.0 - bx).hypot(m.1 - bz));
                if d < self.m.g.celula * 0.95 || !self.serve(&e, bx + self.bichos[i].rumo.cos() * 2.0, bz + self.bichos[i].rumo.sin() * 2.0) && self.agua_perto(bx, bz) { self.bichos[i].sede = (self.bichos[i].sede - dt * 0.12).max(0.0); if self.bichos[i].sede <= 0.0 { self.bichos[i].espera = 0.0; } } else { quer = if self.bichos[i].sede > 0.55 { trote } else { passo }; }
            }
            SeguirMae => if let Some((_, x, z, v, _)) = alvo { meta = Some((x, z)); let d = (x - bx).hypot(z - bz); quer = if d < 1.0 + e.anca { 0.0 } else { (v * 1.2).max(trote).min(max) }; },
            Acasalar => if let Some((j, x, z, ..)) = alvo {
                meta = Some((x, z));
                let d = (x - bx).hypot(z - bz);
                if d > 1.0 + e.anca * 1.5 { quer = passo * 1.3; } else if self.bichos[i].desde > 4.0 && !self.bichos[i].macho && self.bichos[i].prenhe < 0.0 {
                    let pai = self.bichos[j].genes;
                    let b = &mut self.bichos[i];
                    b.pai = Some(Box::new(pai)); b.prenhe = e.gestacao; b.espera = 0.0;
                    let id = b.id;
                    self.evento(json!({ "t": self.segundos, "tipo": "acasalamento", "id": id, "especie": e.id, "com": self.bichos[j].id }));
                }
            },
            Espreitar => if let Some((_, x, z, ..)) = alvo { meta = Some((x, z)); let d = (x - bx).hypot(z - bz); quer = if d > e.detecao * 0.7 { trote } else { passo * 0.8 }; },
            Perseguir => if let Some((j, x, z, v, r)) = alvo {
                let d = (x - bx).hypot(z - bz);
                // aponta para onde a presa vai estar
                let t = (d / max.max(0.1)).min(1.5) * 0.7;
                meta = Some((x + r.cos() * v * t, z + r.sin() * v * t));
                quer = max;
                let po = self.especies[self.bichos[j].esp].clone();
                let toque = 0.5 + e.anca * 0.9 + po.anca * 0.4;
                if d < toque && self.bichos[i].falhou <= -0.6 {
                    let mut n = 0.0; let g = self.bichos[i].grupo;
                    self.perto(x, z, 25.0, |k, _| if self.bichos[k].grupo == g { n += self.bichos[k].massa; });
                    let porte = (n / self.bichos[j].massa).sqrt().min(1.0);
                    let (id, oid) = (self.bichos[i].id, self.bichos[j].id);
                    self.bichos[i].falhou = 0.0;
                    if self.s.chance(0.55 * porte) {
                        self.bichos[j].morto = Some("predacao"); self.bichos[j].assassino = id;
                        self.evento(json!({ "t": self.segundos, "tipo": "caca", "id": id, "especie": e.id, "presa": oid, "especiePresa": po.id }));
                        let b = &mut self.bichos[i]; b.acao = ComerCarne; b.alvo = oid; b.espera = 0.2; b.desde = 0.0;
                    }
                }
            } else { self.bichos[i].espera = 0.0; },
            ComerCarne => { let id = self.bichos[i].alvo; if let Some(k) = self.carcacas.iter().position(|c| c.id == id) {
                let c = &self.carcacas[k];
                meta = Some((c.x, c.z));
                if (c.x - bx).hypot(c.z - bz) > 1.0 + e.anca { quer = trote; } else {
                    // um carnívoro come até um quinto do seu peso de uma vez, em cerca de uma hora do seu tempo
                    let b = &mut self.bichos[i];
                    let cheio = b.massa * 0.15;
                    let come = (cheio * dt * self.escala / 3600.0).min(self.carcacas[k].kg).min(cheio * (1.0 - b.barriga));
                    self.carcacas[k].kg -= come;
                    b.barriga += come / cheio; b.sede = (b.sede - come * 0.7 / leis::agua_diaria(b.massa, &e.classe)).max(0.0);
                    if b.barriga > 0.99 { b.espera = 0.0; }
                }
            } else { self.bichos[i].espera = 0.0; } }
        }
        self.mover(i, &e, quer.min(max), meta, dt);
    }
    fn agua_perto(&self, x: f64, z: f64) -> bool { let c = self.casa(x, z); self.m.dist_agua[c] as f64 * 1000.0 <= self.m.g.celula * 1.5 }
    fn mover(&mut self, i: usize, e: &Especie, mut quer: f64, meta: Option<(f64, f64)>, dt: f64) {
        let (x, z, rumo, v, grupo, acao, esp) = { let b = &self.bichos[i]; (b.x, b.z, b.rumo, b.v, b.grupo, b.acao, b.esp) };
        let (mut dx, mut dz) = meta.map_or((rumo.cos(), rumo.sin()), |m| { let (a, b) = (m.0 - x, m.1 - z); let l = a.hypot(b).max(1e-6); (a / l, b / l) });
        if quer > 0.01 || v > 0.05 {
            // manadas: afasta-se de quem está colado, alinha com quem está perto (Couzin et al. 2002)
            let colado = 0.4 + e.anca * 1.2;
            let (mut sx, mut sz, mut ax, mut az) = (0.0, 0.0, 0.0, 0.0);
            self.perto(x, z, colado * 4.0, |j, d| { if j == i { return; } let o = &self.bichos[j]; if o.id == self.bichos[i].alvo { return; } if d < colado && d > 1e-6 { sx += (x - o.x) / d * (1.0 - d / colado); sz += (z - o.z) / d * (1.0 - d / colado); } else if o.esp == esp && o.grupo == grupo { ax += o.rumo.cos() * o.v; az += o.rumo.sin() * o.v; } });
            let l = ax.hypot(az);
            if l > 0.1 && matches!(acao, Vaguear | SeguirGrupo | Fugir) { dx += ax / l * 0.5; dz += az / l * 0.5; }
            dx += sx * 1.6; dz += sz * 1.6;
            // desvia-se da água, do mar e da borda
            if !e.voa || v < 2.0 {
                let a = dz.atan2(dx);
                let frente = (v * 0.8).clamp(1.5, 12.0);
                if !(acao == Beber) && !self.serve(e, x + a.cos() * frente, z + a.sin() * frente) {
                    for k in [0.5, -0.5, 1.0, -1.0, 1.6, -1.6, 2.3, -2.3, 3.1] { let q = a + k; if self.serve(e, x + q.cos() * frente, z + q.sin() * frente) { dx = q.cos(); dz = q.sin(); break; } }
                }
            }
        }
        let decl = self.m.g.declive[self.casa(x, z)] as f64;
        if !e.voa { quer *= 1.0 - (decl * 0.6).min(0.6); }
        let b = &mut self.bichos[i];
        let falta = dif(dz.atan2(dx) - b.rumo);
        // quanto mais depressa vai, mais larga é a curva: v²/r ≤ μ·g
        let gira = if v > 0.3 { (v / leis::raio_curva(v, 0.9)).min(5.0) } else { 4.0 };
        if quer > 0.0005 { b.rumo = dif(b.rumo + falta.clamp(-gira * dt, gira * dt)); }
        if falta.abs() > 1.2 && quer > 1.0 { quer *= 0.45; } // trava para virar
        // arrancar gasta mais do que travar; os pequenos arrancam melhor
        let ac = (9.0 * b.massa.powf(-0.1)).clamp(2.5, 11.0);
        b.v += (quer - b.v).clamp(-ac * 1.4 * dt, ac * dt);
        if b.v < 0.002 { b.v = 0.0; }
        let (nx, nz) = (x + b.rumo.cos() * b.v * dt, z + b.rumo.sin() * b.v * dt);
        let (vv, anca) = (b.v, e.anca * (b.massa / e.massa).powf(0.33));
        b.fase = (b.fase + if e.classe == "amorfo" && e.pernas == 0 { (0.5 + vv) * dt } else if e.voa && b.alto > 0.3 { 3.0 * e.massa.powf(-0.2) * dt } else { locomocao::passada(vv, anca).1 * dt }).fract();
        let voa = e.voa && (matches!(acao, Fugir | Perseguir | Atacar) || e.dieta.carne > 0.5 && matches!(acao, Vaguear | Espreitar | SeguirGrupo));
        let ceu = if !voa { 0.0 } else if matches!(acao, Perseguir | Atacar) { 0.0 } else if e.dieta.carne > 0.5 { 25.0 } else { 6.0 };
        b.alto += (ceu - b.alto).clamp(-9.0 * dt, 4.0 * dt);
        let livre = self.serve(e, nx, nz) || (self.bichos[i].alto > 1.0 && nx > 1.0 && nz > 1.0 && nx < self.tamanho() - 1.0 && nz < self.tamanho() - 1.0);
        let b = &mut self.bichos[i];
        if livre { b.x = nx; b.z = nz; } else { b.v *= 0.3; b.rumo = dif(b.rumo + 2.5 * dt * if b.id % 2 == 0 { 1.0 } else { -1.0 }); }
        // fôlego: potência crítica (Monod & Scherrer 1965)
        let top = e.vmax / 3.6; let vc = critica(e) * top;
        b.folego = (b.folego + if b.v > vc { -(b.v - vc) / (top * 9.0) * dt } else { (vc - b.v) / (top * 25.0) * dt }).clamp(0.0, 1.0);
        if acao == Fugir { if self.s.chance(dt * 1.6) { self.bichos[i].ziguezague = (self.s.n() - 0.5) * 2.4 * e.massa.powf(-0.08); } } else { self.bichos[i].ziguezague = 0.0; }
    }
    fn corpo(&mut self, i: usize, dt: f64, dias: f64) {
        let e = self.especies[self.bichos[i].esp].clone();
        let (hoje, ativo) = (self.m.hoje, self.ativo(&e));
        let vida = dias * self.escala_vida;
        // uma oscilação do dia: mais frio às 5 h, mais quente às 15 h
        let t = hoje.t + self.m.flora_desvio(self.casa(self.bichos[i].x, self.bichos[i].z)) + hoje.amplitude / 2.0 * ((self.hora - 15.0) / 24.0 * TAU).cos();
        let mae = self.achar(self.bichos[i].mae).filter(|&j| self.bichos[j].esp == self.bichos[i].esp);
        // os pequenos tiram quase toda a água da comida e do orvalho; com neve, todos bebem onde estão
        let molhado = if self.m.flora.casas[self.casa(self.bichos[i].x, self.bichos[i].z)].neve > 2.0 { 0.0 } else { (e.massa / 20.0).powf(0.5).clamp(0.12, 1.0) };
        let b = &mut self.bichos[i];
        b.falhou -= dt; b.calma -= dt;
        b.medo = (b.medo - dt / 15.0).max(0.0);
        b.idade += vida; b.descanso -= vida;
        b.massa = e.massa_na_idade(b.idade) * b.tr[1];
        b.sono = (b.sono + if b.acao == Dormir { -dias * 2.6 } else { dias * (1.6 - ativo * 0.8) }).clamp(0.0, 1.0);
        let gasto = gasto_dia(&e, b.massa, &b.tr, t, hoje.horas);
        let cap = leis::gordura(b.massa) * KJ_GORDURA;
        // andar e correr custam por metro (Taylor et al. 1982)
        let corre = leis::custo_transporte(b.massa) * b.massa * b.v * dt / 1000.0;
        let digere = if e.dieta.carne > 0.5 { b.massa * 0.15 * KJ_CARNE } else { gasto * 0.6 }; // kJ numa barriga cheia
        let novo = b.idade < e.desmame;
        let mut ganho = 0.0;
        if novo && mae.is_some() { ganho = gasto * dias * 1.1; b.sede = 0.0; } else {
            let q = (dias * if e.dieta.carne > 0.5 { 1.2 } else { 2.2 }).min(b.barriga);
            // o que não cabe na gordura fica na barriga
            let q = if b.reserva >= 1.0 { q.min(gasto * dias / digere) } else { q };
            b.barriga -= q; ganho += q * digere;
            if e.habitat != "agua" { b.sede = (b.sede + dias * (1.0 + (t - 25.0).max(0.0) * 0.05) * if e.agua_metabolica { 0.25 } else { 1.0 } * if hoje.chuva > 3.0 { 0.5 } else { 1.0 } * molhado).min(1.0); } else { b.sede = 0.0; }
        }
        b.reserva = (b.reserva + (ganho - gasto * dias - corre) / cap).clamp(0.0, 1.0);
        let maturo = b.idade >= e.maturidade;
        let anos = b.idade / 365.0;
        let taxas = [("fome", if b.reserva <= 0.0 { 0.25 * dias } else { 0.0 }), ("sede", if b.sede >= 1.0 { 0.5 * dias } else { 0.0 }), ("velhice", 2.0 / 365.0 * ((anos / e.longevidade - 0.85) / 0.06).min(6.0).exp() * vida), ("juvenil", if maturo { 0.0 } else { -(1.0 - e.mortalidade_juvenil).ln() / e.maturidade * 0.5 * vida })];
        for (c, p) in taxas { if p > 0.0 && self.s.chance(1.0 - (-p).exp()) { self.bichos[i].morto = Some(c); return; } }
        if e.assexuada && self.bichos[i].prenhe < 0.0 && self.bichos[i].descanso <= 0.0 && maturo && self.bichos[i].reserva > 0.6 && self.bichos.len() < self.limite { let b = &mut self.bichos[i]; b.prenhe = e.gestacao; }
        // parto
        if self.bichos[i].prenhe >= 0.0 {
            self.bichos[i].prenhe -= vida;
            if self.bichos[i].prenhe < 0.0 {
                let (genes, x, z, id, grupo, fert) = { let b = &self.bichos[i]; (b.genes, b.x, b.z, b.id, b.grupo, b.tr[4]) };
                let pai = self.bichos[i].pai.take().map_or(genes, |p| *p);
                self.bichos[i].descanso = (e.intervalo - e.gestacao).max(e.desmame * 0.5);
                let q = self.s.poisson(e.ninhada * fert).clamp(1, 12);
                let mut crias = vec![];
                for _ in 0..q { if self.bichos.len() >= self.limite { break; } let g = genetica::cruzar(&genes, &pai, &mut self.s); let m = !e.assexuada && self.s.chance(0.5); crias.push(self.nascer(self.bichos[i].esp, m, 0.0, g, (x, z), id, grupo)); }
                self.evento(json!({ "t": self.segundos, "tipo": "nascimento", "id": id, "especie": e.id, "crias": crias }));
            }
        }
    }
    fn escrever(&mut self) {
        self.vista.clear();
        for b in &self.bichos {
            let e = &self.especies[b.esp];
            let anca = e.anca * (b.massa / e.massa).powf(0.33);
            let agua = e.habitat == "agua";
            let chao = self.m.g.altura_em(b.x, b.z);
            let y = if agua { chao + self.m.g.lago[self.casa(b.x, b.z)] as f64 * 0.5 } else { chao + b.alto };
            let l = [b.id as f64, b.esp as f64, b.x, y, b.z, b.rumo, b.v, b.acao as u8 as f64, b.massa, b.barriga, b.sede, b.sono, b.medo, b.folego, b.reserva, b.idade / 365.0, f64::from(b.macho), b.fase, if agua || b.alto > 0.3 { 4.0 } else if e.pernas == 0 { if b.v > 0.03 { 5.0 } else { 0.0 } } else { locomocao::andamento(b.v, anca) as f64 }, f64::from(b.prenhe >= 0.0)];
            self.vista.extend(l.iter().map(|&v| v as f32));
            for p in if agua || b.alto > 0.3 || e.pernas == 0 { [[0.0; 2]; 4] } else { locomocao::patas(b.v, anca, b.fase, e.pernas as u32) } { self.vista.extend(p); }
        }
    }
    pub fn agente(&self, id: u32) -> Option<Value> {
        let b = &self.bichos[self.achar(id)?];
        let e = &self.especies[b.esp];
        let mut p: Vec<(usize, f64)> = b.porque.iter().copied().enumerate().filter(|x| x.1 > 0.0).collect();
        p.sort_by(|a, c| c.1.total_cmp(&a.1));
        Some(json!({ "id": b.id, "especie": e.id, "nome": e.nome, "macho": b.macho, "idadeAnos": b.idade / 365.0, "massa": b.massa, "acao": ACOES[b.acao as usize], "haSegundos": b.desde, "alvo": if b.alvo > 0 { json!(b.alvo) } else { Value::Null }, "destino": b.destino.map(|d| json!({ "x": d.0, "z": d.1 })),
            "x": b.x, "z": b.z, "velocidade": b.v, "barriga": b.barriga, "reserva": b.reserva, "sede": b.sede, "sono": b.sono, "medo": b.medo, "folego": b.folego, "prenhe": b.prenhe >= 0.0, "diasParaParto": b.prenhe.max(0.0), "mae": b.mae, "grupo": b.grupo,
            "genes": genetica::TRACOS.iter().enumerate().map(|(k, n)| (n.to_string(), json!(b.tr[k]))).collect::<serde_json::Map<_, _>>(),
            "porque": p.iter().map(|x| json!({ "acao": ACOES[x.0], "vontade": x.1 })).collect::<Vec<_>>() }))
    }
    pub fn matar(&mut self, id: u32) -> bool { match self.achar(id) { Some(i) => { self.bichos[i].morto = Some("jogador"); true } None => false } }
    pub fn ambiente(&self) -> Value {
        let mut conta = vec![0u32; self.especies.len()];
        for b in &self.bichos { conta[b.esp] += 1; }
        let h = &self.m.hoje;
        let sul = self.m.clima.regime.sul();
        let d = if sul { (h.doano + 182.0) % 365.0 } else { h.doano };
        json!({ "segundos": self.segundos, "dia": self.m.dia, "diaDoAno": h.doano, "hora": self.hora, "luz": self.luz(), "horasDia": h.horas, "temperatura": h.t + h.amplitude / 2.0 * ((self.hora - 15.0) / 24.0 * TAU).cos(), "chuva": h.chuva, "estacao": if d < 79.0 || d >= 355.0 { "inverno" } else if d < 172.0 { "primavera" } else if d < 266.0 { "verao" } else { "outono" },
            "tamanho": self.tamanho(), "especies": self.especies.iter().zip(conta).map(|(e, n)| json!({ "id": e.id, "nome": e.nome, "animais": n })).collect::<Vec<_>>(), "carcacas": self.carcacas.iter().map(|c| json!({ "id": c.id, "especie": self.especies[c.esp].id, "x": c.x, "z": c.z, "kg": c.kg })).collect::<Vec<_>>() })
    }
}
