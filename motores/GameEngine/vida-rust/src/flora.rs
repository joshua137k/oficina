//! Plantas: erva, arbustos, árvores, frutos e insetos por casa, com luz, água e azoto.
//! Biomassa em g de matéria seca por m². O azoto é um ciclo fechado: solo -> planta -> folhada ou estrume -> solo.
use crate::clima::{Clima, Dia};
use crate::geologia::Geologia;
use crate::leis;
use crate::sorte::{trapezio, Sorte};
use serde::{Deserialize, Serialize};
use serde_json::{json, Map, Value};

#[derive(Deserialize, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Arvore {
    pub nome: String, pub cientifico: String, pub folha: String, pub media: [f64; 4], pub humidade: [f64; 4], pub frio_min: f64, pub densidade: f64,
    pub altura: f64, pub diametro: f64, pub idade: f64, pub fruto: String, pub fruto_fracao: f64, pub copa: String, pub angulo: f64, pub apical: f64, pub cor: String,
}
pub fn arvores() -> Vec<(String, Arvore)> {
    serde_json::from_str::<Map<String, Value>>(include_str!("../dados/arvores.json")).unwrap().into_iter().map(|(k, v)| (k, serde_json::from_value(v).unwrap())).collect()
}
/// Que árvores servem para um clima, da melhor para a pior.
pub fn arvores_para(lista: &[(String, Arvore)], t: f64, humidade: f64, frio: f64) -> Vec<(usize, f64)> {
    let mut v: Vec<(usize, f64)> = lista.iter().enumerate()
        .map(|(i, (_, a))| (i, trapezio(t, &a.media).min(trapezio(humidade, &a.humidade)) * ((frio - a.frio_min) / 2.0 + 1.0).clamp(0.0, 1.0)))
        .filter(|x| x.1 > 0.02).collect();
    v.sort_by(|a, b| b.1.total_cmp(&a.1));
    v
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Comida { Erva, Folhas, Frutos, Insetos, Algas, /// ficção: só existe em mundos com «mana»
    Mana }
pub const COMIDAS: [Comida; 6] = [Comida::Erva, Comida::Folhas, Comida::Frutos, Comida::Insetos, Comida::Algas, Comida::Mana];
impl Comida {
    /// kJ metabolizáveis por g de matéria seca
    pub fn energia(self) -> f64 { match self { Comida::Erva => 9.5, Comida::Folhas => 8.5, Comida::Frutos => 14.5, Comida::Insetos => 17.0, Comida::Algas => 10.0, Comida::Mana => leis::KJ_MANA } }
    /// litros de água por kg de matéria seca
    pub fn agua(self) -> f64 { let a = match self { Comida::Erva => 0.72, Comida::Folhas => 0.62, Comida::Frutos => 0.45, Comida::Insetos => 0.7, Comida::Algas => 0.9, Comida::Mana => 0.0 }; a / (1.0 - a) }
    /// g/m² com que um animal come a metade do ritmo máximo. Uma boca pequena vive de comida mais rala.
    pub fn meia(self, massa: f64) -> f64 { (match self { Comida::Erva => 12.0, Comida::Folhas => 4.0, Comida::Frutos => 2.5, Comida::Insetos => 0.6, Comida::Algas => 6.0, Comida::Mana => 3.0 }) * (massa / 100.0).powf(0.25).clamp(0.12, 1.5) }
}
const N_ERVA: f64 = 0.02; const N_ARB: f64 = 0.012; const N_FOLHA: f64 = 0.018; const N_LENHO: f64 = 0.002; const N_FRUTO: f64 = 0.012; const N_INSETO: f64 = 0.1;

pub const SEM_ARVORE: u8 = 255;
#[derive(Clone, Default)]
pub struct Casa {
    pub erva: f64, pub arbusto: f64, pub folha: f64, pub lenho: f64, pub fruto: f64, pub insetos: f64, pub algas: f64, pub mana: f64, /// W/m²
    pub mana_fluxo: f64,
    pub agua: f64, pub neve: f64, pub n_mineral: f64, pub n_organico: f64, pub npp: f64, pub escorrido: f64,
    pub capacidade: f64, pub aptidao: f64, pub especie: u8, pub aquatica: u8, // 0 terra, 1 água doce, 2 mar, 3 vedada
    quente: bool, fria: bool, pega_fogo: bool, lai_max: f64, apt_arbusto: f64, retorno: f64, desvio: f64, orografia: f64,
}
pub struct Flora { pub n: usize, pub casas: Vec<Casa>, pub arvores: Vec<(String, Arvore)>, pub eventos: Vec<(bool, Vec<usize>)>, s: Sorte }

fn ft(t: f64, a: f64, o: f64, b: f64) -> f64 { if t <= a || t >= b { 0.0 } else if t < o { 1.0 - ((o - t) / (o - a)).powi(2) } else { 1.0 - ((t - o) / (b - o)).powi(2) } }

impl Casa {
    pub fn azoto(&self) -> f64 { self.n_organico + self.n_mineral + self.erva * N_ERVA + self.arbusto * N_ARB + self.folha * N_FOLHA + self.lenho * N_LENHO + self.fruto * N_FRUTO + self.insetos * N_INSETO }
    /// O que um animal desta massa alcança, em g/m²: fica sempre um resto rente ao chão, a neve tapa a erva
    /// (menos aos roedores, que vivem debaixo dela) e só os grandes chegam às copas.
    pub fn acessivel(&self, c: Comida, massa: f64) -> f64 {
        let neve = if massa < 0.2 { 1.0 } else { let x = (-self.neve / (35.0 * (massa / 10.0).powf(0.25))).exp(); // os grandes escavam melhor
            // onde não há árvores, o vento varre as cristas e deixa sempre algum chão à vista
            if self.lenho < 300.0 { 0.15 + 0.85 * x } else { x } };
        match c {
            Comida::Erva => (self.erva - 5.0).max(0.0) * neve,
            Comida::Folhas => (self.arbusto - 5.0).max(0.0) * 0.35 + self.folha * if massa > 500.0 { 0.15 } else { 0.015 },
            Comida::Frutos => self.fruto * neve,
            Comida::Insetos => self.insetos * 0.5,
            Comida::Algas => if self.aquatica > 0 { (self.algas - 1.0).max(0.0) } else { 0.0 },
            Comida::Mana => self.mana * 0.8,
        }
    }
    /// Um animal come q g/m². O azoto volta ao solo com o estrume. Devolve o que comeu.
    pub fn comer(&mut self, c: Comida, q: f64, massa: f64) -> f64 {
        let q = q.min(self.acessivel(c, massa)).max(0.0);
        let k = match c {
            Comida::Erva => { self.erva -= q; N_ERVA }
            Comida::Folhas => { let da = q.min((self.arbusto - 5.0).max(0.0)); self.arbusto -= da; self.folha -= q - da; self.n_organico += (q - da) * (N_FOLHA - N_ARB); N_ARB }
            Comida::Frutos => { self.fruto -= q; N_FRUTO }
            Comida::Insetos => { self.insetos -= q; N_INSETO }
            Comida::Algas => { self.algas -= q; 0.0 }
            Comida::Mana => { self.mana -= q; 0.0 }
        };
        if self.aquatica == 0 { self.n_organico += q * k; }
        q
    }
    /// Abate a vegetação: fogo ou tempestade. O azoto fica na casa (não se conta o que o fogo leva no ar).
    pub fn perturbar(&mut self, fogo: bool, forca: f64) {
        let antes = self.azoto();
        self.lenho *= 1.0 - forca; self.folha *= 1.0 - forca; self.fruto *= 1.0 - forca * 0.7;
        if fogo { self.erva = (self.erva * 0.15).max(self.erva.min(6.0)); self.arbusto = (self.arbusto * 0.2).max(self.arbusto.min(4.0)); }
        let solto = antes - self.azoto();
        let cinza = if fogo { 0.3 } else { 0.0 };
        self.n_mineral += solto * cinza;
        self.n_organico += solto * (1.0 - cinza);
    }
    fn passo(&mut self, d: &Dia, dt: f64, esp: Option<&Arvore>) {
        let (t, par) = (d.t + self.desvio, d.rs * 0.48);
        // a mana entra pelo chão a ritmo constante e dissipa-se em 60 dias
        if self.mana_fluxo > 0.0 { let teto = self.mana_fluxo * 86.4 / leis::KJ_MANA * 60.0; self.mana += (teto - self.mana) * (1.0 - (-dt / 60.0).exp()); }
        if self.aquatica == 3 { return; }
        if self.aquatica > 0 {
            let cresce = 0.25 * ft(t + 3.0, 0.0, 22.0, 38.0) * par / 9.0;
            self.algas = (self.algas + dt * (cresce * self.algas * (1.0 - self.algas / 60.0) + 0.05 - 0.02 * self.algas)).max(0.5);
            self.insetos = (self.insetos + dt * (0.004 * self.algas * (t / 15.0).clamp(0.0, 1.0) - 0.02 * self.insetos)).max(0.0);
            return;
        }
        // ---- água ----
        let p = d.chuva * self.orografia * dt;
        let mut entra = p;
        if t < 0.0 { self.neve += p; entra = 0.0; }
        if t > 0.0 && self.neve > 0.0 { let q = self.neve.min(3.0 * t * dt); self.neve -= q; entra += q; }
        let persistente = esp.map_or(false, |e| e.folha == "persistente");
        let lai_a = self.folha * if persistente { 0.0095 } else { 0.017 };
        let (lai_b, lai_e) = (self.arbusto * 0.35 * 0.011, self.erva * 0.014);
        let w = self.agua / self.capacidade;
        let fa = (w / 0.45).min(1.0);
        let cobre = 1.0 - (-0.5 * (lai_a + lai_b + lai_e)).exp();
        let aet = (leis::evapotranspiracao(d.ra, t, d.amplitude) * dt * fa * (0.15 + 0.85 * cobre)).min(self.agua + entra);
        let agua = self.agua + entra - aet;
        self.escorrido = (agua - self.capacidade).max(0.0);
        self.agua = agua.min(self.capacidade);
        // ---- luz: primeiro as árvores, depois os arbustos, por fim a erva ----
        let f_n = self.n_mineral / (self.n_mineral + 0.8);
        let (ia, ib, ie) = (leis::luz_interceptada(lai_a), leis::luz_interceptada(lai_b), leis::luz_interceptada(lai_e));
        let luz_b = 1.0 - ia;
        let luz_e = luz_b * (1.0 - ib);
        let base = par * fa * f_n * dt;
        let curva = if self.quente { ft(t, 8.0, 30.0, 46.0) } else if self.fria { ft(t, -3.0, 13.0, 32.0) } else { ft(t, 0.0, 19.0, 38.0) };
        let mut pa = if esp.is_some() { 0.95 * base * ia * if self.quente { curva } else { ft(t, -1.0, 18.0, 37.0) } } else { 0.0 };
        let mut pb = 0.8 * self.apt_arbusto * base * luz_b * ib * curva;
        let mut pe = if self.quente { 1.35 } else { 1.05 } * base * luz_e * ie * curva * (-self.neve / 25.0).exp();
        let pede = pa * 0.006 + pb * N_ARB * 0.7 + pe * N_ERVA * 0.7;
        if pede > self.n_mineral * 0.6 { let k = self.n_mineral * 0.6 / pede; pa *= k; pb *= k; pe *= k; }
        self.npp = (pa + pb + pe) / dt;
        let (mut tira, mut folhada, mut volta) = (0.0, 0.0, 0.0); // g de N, g de matéria, g de N
        if let Some(e) = esp {
            let caduca = !persistente;
            let dorme = caduca && if self.quente { w < 0.18 } else { t < 5.0 || d.horas < 10.4 };
            let alvo = if dorme { 0.0 } else { (self.lai_max / if caduca { 0.017 } else { 0.0095 }).min(self.lenho * 0.06 + 3.0) * (0.3 + 0.7 * self.aptidao) };
            let mut folhas = 0.0;
            if self.folha < alvo {
                folhas = (alvo - self.folha).min(pa * 0.6);
                // as folhas da primavera vêm das reservas da madeira
                if caduca && t > 7.0 && self.folha < alvo * 0.5 { let r = (alvo * 0.04 * dt).min(self.lenho * 0.004 * dt); self.lenho -= r; self.folha += r; tira += r * (N_FOLHA - N_LENHO); }
            }
            let frutos = if !dorme && (self.quente || d.horas > 10.5) { pa * e.fruto_fracao } else { 0.0 };
            let resto = (pa - folhas - frutos).max(0.0);
            let madeira = resto * 0.72;
            self.folha += folhas; self.lenho += madeira; self.fruto += frutos;
            tira += folhas * N_FOLHA + madeira * N_LENHO + frutos * N_FRUTO;
            folhada += resto - madeira;
            let cai = self.folha * (dt * if dorme { 0.06 } else if caduca { 0.0012 } else { 0.0011 }).min(1.0);
            let morre = (self.lenho - 20.0).max(0.0) * dt * 0.00006;
            self.folha -= cai; self.lenho -= morre;
            folhada += cai + morre; volta += cai * N_FOLHA + morre * N_LENHO;
        }
        // ---- arbustos e erva (parte vai para as raízes) ----
        self.arbusto += pb * 0.6; self.erva += pe * 0.6;
        tira += pb * 0.6 * N_ARB + pe * 0.6 * N_ERVA; folhada += (pb + pe) * 0.4;
        let bagas = if t > 8.0 { self.arbusto * 0.00025 * dt } else { 0.0 };
        self.arbusto -= bagas; self.fruto += bagas; tira += bagas * (N_FRUTO - N_ARB);
        let mb = (self.arbusto - 4.0).max(0.0) * dt * if self.arbusto > 900.0 { 0.0031 } else { 0.0011 };
        let me = (self.erva - 8.0).max(0.0) * (dt * if self.fria { 0.0025 } else if t < 2.0 || w < 0.12 { 0.012 } else { 0.0045 }).min(0.5);
        let mf = self.fruto * dt * if t > 3.0 { 0.012 } else { 0.005 };
        self.arbusto -= mb; self.erva -= me; self.fruto -= mf;
        folhada += mb + me + mf; volta += mb * N_ARB + me * N_ERVA + mf * N_FRUTO;
        // ---- insetos e minhocas vivem da folhada ----
        let ci = (folhada * 0.035 * (t / 12.0).clamp(0.0, 1.0)).min(0.2 * dt);
        let mi = self.insetos * (dt * 0.012).min(0.5);
        self.insetos += ci - mi; volta += mi * N_INSETO;
        // ---- azoto; os micróbios voltam a prender o que ninguém usa ----
        // nos climas frios há mais matéria orgânica fácil e micróbios adaptados
        let solta = self.n_organico * leis::decomposicao(if self.fria { 0.00017 } else { 0.000075 }, t) * (0.2 + w).min(1.0) * dt;
        let prende = (self.n_mineral - 8.0).max(0.0) * (0.02 * dt).min(0.5);
        self.n_organico += volta - solta - ci * N_INSETO + prende;
        self.n_mineral += solta - tira - prende;
        if self.n_mineral < 0.0 { self.n_organico += self.n_mineral; self.n_mineral = 0.0; }
    }
}
impl Flora {
    pub fn nova(g: &Geologia, k: &Clima, largura_rio: &[f32], semente: &str) -> Flora {
        let mut s = Sorte::nova(&format!("{semente}-flora"));
        let lista = arvores();
        let casas = (0..g.n * g.n).map(|c| {
            let aquatica = if g.vedada[c] { 3 } else if g.mar[c] { 2 } else if g.lago[c] > 0.0 || largura_rio[c] as f64 > g.celula * 0.4 { 1 } else { 0 };
            let t = k.temperatura[c] as f64;
            let base = Casa { especie: SEM_ARVORE, aquatica, desvio: t - k.regime.media, orografia: k.orografia[c] as f64, capacidade: 1.0, ..Default::default() };
            if aquatica > 0 { return Casa { algas: if aquatica == 3 { 0.0 } else { 20.0 }, ..base }; }
            let a = leis::agua_solo(g.areia[c] as f64, g.argila[c] as f64, 2.5);
            let solo = g.solo[c] as f64;
            // as raízes tiram também água da rocha alterada
            let capacidade = ((a.campo - a.murchidao) * solo * 900.0 + 20.0).max(12.0);
            let u = k.chuva[c] as f64 / (k.pet[c] as f64).max(50.0);
            let seco = k.koppen[c].as_bytes().get(1) == Some(&b's');
            let mut x = Casa {
                erva: 60.0, arbusto: 40.0, fruto: 2.0, insetos: 1.0, capacidade, agua: capacidade * 0.6, n_mineral: 2.0,
                n_organico: 550.0 * (0.35 + 0.65 * g.nutrientes[c] as f64) * (solo / 0.8).clamp(0.25, 1.3),
                quente: t > 19.0, fria: t < 2.0, lai_max: (u * 3.4).clamp(0.05, 6.0), apt_arbusto: if t < 2.0 { 0.8 } else { ((u - 0.2) / 0.5).clamp(0.12, 1.0) }.max(if u < 0.2 { 0.5 } else { 0.0 }),
                // anos entre perturbações: a ordem de grandeza é conhecida, os valores são deste motor
                retorno: if t > 19.0 { if u < 0.9 { 18.0 } else { 180.0 } } else if seco { 45.0 } else if t < 3.0 { 110.0 } else { 130.0 },
                pega_fogo: u < 0.95 || seco || t < 3.0, ..base
            };
            let l = arvores_para(&lista, t, u, t - k.regime.amplitude);
            if let Some(&(_, m)) = l.first() {
                // espécies com aptidão parecida misturam-se
                let boas = l.iter().filter(|v| v.1 > m * 0.6).count();
                let e = l[((s.n() * s.n() * boas as f64) as usize).min(boas - 1)];
                x.especie = e.0 as u8; x.aptidao = e.1;
                x.lenho = 14000.0 * e.1 * u.min(1.0) * solo.min(1.0); x.folha = 150.0 * e.1;
            }
            x
        }).collect();
        Flora { n: g.n, casas, arvores: lista, eventos: vec![], s }
    }
    pub fn passo(&mut self, d: &Dia, dt: f64) {
        self.perturbacoes(dt);
        for c in &mut self.casas { let e = (c.especie != SEM_ARVORE).then(|| &self.arvores[c.especie as usize].1); c.passo(d, dt, e); }
    }
    fn perturbacoes(&mut self, dt: f64) {
        self.eventos.clear();
        let (n, t) = (self.n, self.casas.len());
        for _ in 0..self.s.poisson(t as f64 * dt / 365.0 / 18.0) {
            let c = self.s.indice(t);
            let q = &self.casas[c];
            if q.aquatica > 0 || self.s.n() > 18.0 / q.retorno { continue; }
            if !q.pega_fogo { let f = 0.5 + self.s.n() * 0.45; self.casas[c].perturbar(false, f); self.eventos.push((false, vec![c])); continue; }
            // o fogo precisa de combustível e de chão seco
            let arde = |q: &Casa| q.aquatica == 0 && q.erva + q.arbusto + q.folha > 70.0 && q.agua < 0.35 * q.capacidade;
            if !arde(q) { continue; }
            let mut v = vec![c];
            let mut i = 0;
            while i < v.len() && v.len() < 60 {
                for (x, dist) in crate::geologia::vizinhas(v[i], n) { if dist == 1.0 && !v.contains(&x) && arde(&self.casas[x]) && self.s.chance(0.35) { v.push(x); } }
                i += 1;
            }
            // nas savanas o fogo é rasteiro: as árvores grandes aguentam
            for &x in &v { let f = if self.casas[x].quente { 0.2 + self.s.n() * 0.4 } else { 0.35 + self.s.n() * 0.55 }; self.casas[x].perturbar(true, f); }
            self.eventos.push((true, v));
        }
    }
    /// Anos de crescimento só das plantas, com o clima médio.
    pub fn amadurecer(&mut self, k: &Clima, anos: u32) {
        for _ in 0..anos { for i in 0..73 { let d = k.regime.normal(i as f64 * 5.0 + 3.0); self.passo(&d, 5.0); } }
    }
}

/// As árvores de uma casa, uma a uma, a partir da biomassa (autodesbaste de Reineke e biomassa de Chave).
pub fn arvores_da_casa(f: &Flora, celula: f64, c: usize, maximo: usize, semente: &str) -> Vec<Value> {
    let q = &f.casas[c];
    if q.especie == SEM_ARVORE || q.lenho < 200.0 { return vec![]; }
    let (id, e) = &f.arvores[q.especie as usize];
    let mut s = Sorte::nova(&format!("{semente}-arv-{c}"));
    let peso = |d: f64| leis::biomassa_arvore(e.densidade, d, leis::altura_arvore(d, e.altura));
    let kg_ha = q.lenho * 10.0;
    let mut dm = 5.0;
    while dm < e.diametro * 0.6 && leis::autodesbaste(dm) * peso(dm) < kg_ha { dm *= 1.04; }
    let alvo = kg_ha * celula * celula / 10000.0;
    let (mut kg, mut l): (f64, Vec<(f64, f64, f64, f64, f64)>) = (0.0, vec![]);
    while kg < alvo && l.len() < maximo {
        let d = (dm * (s.normal() * 0.35 - 0.06).exp()).clamp(4.0, e.diametro);
        let p = peso(d);
        if kg + p > alvo && s.n() > (alvo - kg) / p { break; }
        let h = leis::altura_arvore(d, e.altura);
        let copa = (0.5 + 0.105 * d * if e.copa == "conica" { 0.6 } else { 1.0 }).min(h * 0.45);
        let mut melhor = (0.0, 0.0, f64::MIN);
        for _ in 0..6 {
            let (x, z) = (s.n() * celula, s.n() * celula);
            let perto = l.iter().map(|o| (o.0 - x).hypot(o.1 - z) - o.4 - copa).fold(f64::INFINITY, f64::min);
            if perto > melhor.2 { melhor = (x, z, perto); }
            if perto > 0.0 { break; }
        }
        l.push((melhor.0, melhor.1, d, h, copa));
        kg += p;
    }
    let (x0, z0) = ((c % f.n) as f64 * celula, (c / f.n) as f64 * celula);
    l.iter().map(|o| json!({ "x": x0 + o.0, "z": z0 + o.1, "especie": id, "diametro": o.2, "altura": o.3, "copa": o.4 })).collect()
}

/// Esqueleto de uma árvore: tronco e ramos com a regra de Da Vinci, sem desenhar nada.
pub fn esqueleto(id: &str, diametro: f64, altura: Option<f64>, semente: &str, niveis: u32) -> Result<Value, String> {
    let l = arvores();
    let e = &l.iter().find(|x| x.0 == id).ok_or_else(|| format!("árvore desconhecida: {id}. Há: {}", l.iter().map(|x| x.0.as_str()).collect::<Vec<_>>().join(", ")))?.1;
    if !(diametro > 0.0 && diametro <= 1000.0) || !(1..=6).contains(&niveis) { return Err("diametro de 0 a 1000 cm e niveis de 1 a 6".into()); }
    let h = altura.unwrap_or(leis::altura_arvore(diametro, e.altura));
    let mut s = Sorte::nova(semente);
    type V = [f64; 3];
    struct R { de: V, ate: V, a: f64, b: f64, nivel: u32 }
    let (mut ramos, mut folhas): (Vec<R>, Vec<(V, f64)>) = (vec![], vec![]);
    let r0 = diametro / 200.0;
    fn roda(d: V, ang: f64, giro: f64) -> V {
        let a: V = if d[1].abs() < 0.95 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] };
        let x = |p: V, q: V| [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        let mut u = x(d, a);
        let l = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
        for v in &mut u { *v /= l; }
        let w = x(d, u);
        std::array::from_fn(|i| d[i] * ang.cos() + (u[i] * giro.cos() + w[i] * giro.sin()) * ang.sin())
    }
    if e.copa == "conica" {
        let andares = 5 + niveis * 2;
        let raio = |y: f64| r0 * (1.0 - y / h) + 0.005;
        let mut y0 = 0.0;
        for a in 0..=andares {
            let y = h * (0.18 + 0.82 * a as f64 / andares as f64);
            ramos.push(R { de: [0.0, y0, 0.0], ate: [0.0, y, 0.0], a: raio(y0), b: raio(y), nivel: 0 });
            y0 = y;
            if a == andares { folhas.push(([0.0, y, 0.0], h * 0.03)); break; }
            let comp = (h - y) * 0.27 + 0.2;
            for i in 0..5 {
                let g = i as f64 * 1.2566 + a as f64 * 0.7 + s.normal() * 0.1;
                let ate = [g.cos() * comp, y + comp * e.angulo.to_radians().cos() * 0.6, g.sin() * comp];
                ramos.push(R { de: [0.0, y, 0.0], ate, a: raio(y) * 0.3, b: 0.005, nivel: 1 });
                folhas.push(([ate[0] * 0.65, (ate[1] + y) / 2.0, ate[2] * 0.65], comp * 0.4));
            }
        }
    } else {
        let mut pilha = vec![([0.0; 3], [0.0, 1.0, 0.0], h * 0.3, r0, 0u32, s.n() * 6.28)];
        while let Some((de, dir, comp, raio, nivel, giro)) = pilha.pop() {
            let ate: V = std::array::from_fn(|i| de[i] + dir[i] * comp);
            let fim = nivel >= niveis || raio < 0.004;
            ramos.push(R { de, ate, a: raio, b: raio * if fim { 0.5 } else { 0.94 }, nivel });
            if fim { folhas.push((ate, (comp * 0.75).max(0.25))); continue; }
            // o ramo principal fica com a fração «apical» da secção e os outros dividem o resto: Σ r² = r²
            let filhos = if nivel == 0 { 4 } else { 3 };
            let ap = e.apical.max(1.0 / filhos as f64);
            for i in 0..filhos {
                let parte = if i == 0 { ap } else { (1.0 - ap) / (filhos - 1) as f64 };
                let ang = (if i == 0 { e.angulo * 0.22 } else { e.angulo } + s.normal() * 6.0).to_radians();
                let mut d = roda(dir, ang, giro + i as f64 * 2.39996);
                if e.copa == "plana" { d[1] *= if nivel > 1 { 0.35 } else { 0.9 }; } else { d[1] += 0.12; }
                let m = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
                let c2 = comp * if i == 0 { 0.82 } else { 0.68 } * (0.88 + s.n() * 0.24);
                pilha.push((ate, d.map(|v| v / m), c2, raio * 0.94 * parte.sqrt(), nivel + 1, giro + 1.2 + i as f64));
            }
        }
        let k = h / folhas.iter().map(|f| f.0[1]).fold(0.01, f64::max);
        for r in &mut ramos { r.de = r.de.map(|v| v * k); r.ate = r.ate.map(|v| v * k); }
        for f in &mut folhas { f.0 = f.0.map(|v| v * k); f.1 *= k; }
    }
    Ok(json!({ "especie": id, "altura": h, "diametro": diametro,
        "ramos": ramos.iter().map(|r| json!({ "de": r.de, "ate": r.ate, "raioDe": r.a, "raioAte": r.b, "nivel": r.nivel })).collect::<Vec<_>>(),
        "folhas": folhas.iter().map(|f| json!({ "pos": f.0, "raio": f.1 })).collect::<Vec<_>>() }))
}
