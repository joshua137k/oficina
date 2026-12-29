//! Geologia: rochas em camadas, levantamento, erosão por rios, lagos, rios e solo.
//! O ruído só diz onde o chão sobe. Quem faz os vales é a água.
use crate::leis;
use crate::sorte::Ruido;
use serde::Deserialize;
use std::cmp::Ordering;
use std::collections::BinaryHeap;

#[derive(Deserialize, Clone)]
pub struct Rocha { pub nome: String, pub erodibilidade: f64, pub areia: f64, pub argila: f64, pub ph: f64, pub nutrientes: f64 }

#[derive(Deserialize, Clone)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct OpcoesGeologia { pub casas: usize, pub celula: f64, pub relevo: f64, pub tipo: String, pub historia: String, pub passos: usize,
    /// diâmetro (m) de uma lagoa escavada no sítio mais baixo do interior; 0 = nenhuma. Serve mapas pequenos, onde não nascem rios.
    pub lagoa: f64,
    /// Um relevo teu, em metros, casa a casa (casas × casas, linha a linha). Com ele não há relevo sorteado nem erosão; «relevo», «tipo» e «lagoa» não contam.
    pub alturas: Vec<f64>,
    /// Com «alturas»: metros de água em cada casa (0 = seco). Sem isto, a água fica nas covas do relevo.
    pub agua: Vec<f64>,
    /// Com «alturas»: casas onde nenhum animal entra (paredes, rochas, troncos).
    pub vedadas: Vec<bool> }
impl Default for OpcoesGeologia { fn default() -> Self { OpcoesGeologia { casas: 64, celula: 250.0, relevo: 900.0, tipo: "ilha".into(), historia: "sedimentar".into(), passos: 60, lagoa: 0.0, alturas: vec![], agua: vec![], vedadas: vec![] } } }

pub struct Geologia {
    pub n: usize, pub celula: f64, pub nomes: Vec<String>, pub rochas: Vec<Rocha>,
    pub altura: Vec<f32>, pub rocha: Vec<f32>, pub declive: Vec<f32>, pub area: Vec<f64>, pub lago: Vec<f32>, pub solo: Vec<f32>,
    pub areia: Vec<f32>, pub argila: Vec<f32>, pub ph: Vec<f32>, pub nutrientes: Vec<f32>, pub mar: Vec<bool>, pub vedada: Vec<bool>,
    pub drenagem: Drenagem,
}
pub struct Drenagem { pub recetor: Vec<usize>, pub ordem: Vec<usize>, pub cheio: Vec<f64> }

#[derive(PartialEq)]
struct Casa(f64, usize);
impl Eq for Casa {}
impl Ord for Casa { fn cmp(&self, o: &Self) -> Ordering { o.0.total_cmp(&self.0).then(o.1.cmp(&self.1)) } }
impl PartialOrd for Casa { fn partial_cmp(&self, o: &Self) -> Option<Ordering> { Some(self.cmp(o)) } }

pub fn vizinhas(c: usize, n: usize) -> impl Iterator<Item = (usize, f64)> {
    let (x, y) = ((c % n) as i64, (c / n) as i64);
    (0..9).filter(|k| *k != 4).filter_map(move |k: i64| {
        let (dx, dy) = (k % 3 - 1, k / 3 - 1);
        let (a, b) = (x + dx, y + dy);
        (a >= 0 && b >= 0 && a < n as i64 && b < n as i64).then(|| ((b * n as i64 + a) as usize, if dx != 0 && dy != 0 { std::f64::consts::SQRT_2 } else { 1.0 }))
    })
}
/// Para onde escorre a água (priority-flood, Barnes et al. 2014): parte das saídas e sobe; enche as covas.
pub fn drenar(z: &[f64], n: usize, saida: &[bool]) -> Drenagem {
    let t = n * n;
    let (mut recetor, mut ordem, mut cheio, mut visto) = (vec![0usize; t], Vec::with_capacity(t), z.to_vec(), vec![false; t]);
    let mut monte = BinaryHeap::with_capacity(t);
    for c in 0..t { if saida[c] { visto[c] = true; recetor[c] = c; monte.push(Casa(cheio[c], c)); } }
    while let Some(Casa(_, c)) = monte.pop() {
        ordem.push(c);
        for (v, _) in vizinhas(c, n) {
            if visto[v] { continue; }
            visto[v] = true;
            recetor[v] = c;
            if cheio[v] < cheio[c] { cheio[v] = cheio[c]; }
            monte.push(Casa(cheio[v], v));
        }
    }
    for c in 0..t {
        if saida[c] || cheio[c] > z[c] { continue; }
        let mut melhor = 0.0;
        for (v, d) in vizinhas(c, n) { let s = (z[c] - cheio[v]) / d; if s > melhor { melhor = s; recetor[c] = v; } }
    }
    Drenagem { recetor, ordem, cheio }
}
pub fn acumular(d: &Drenagem, valor: Vec<f64>) -> Vec<f64> {
    let mut t = valor;
    for &c in d.ordem.iter().rev() { let r = d.recetor[c]; if r != c { t[r] += t[c]; } }
    t
}

pub fn criar(semente: &str, o: &OpcoesGeologia) -> Result<Geologia, String> {
    let pilha: &[&str] = match o.historia.as_str() {
        "sedimentar" => &["argilito", "arenito", "calcario", "argilito", "arenito", "calcario"],
        "antiga" => &["xisto", "quartzito", "xisto", "granito", "xisto"],
        "vulcanica" => &["basalto", "argilito", "basalto", "basalto", "arenito"],
        _ => return Err("«historia» tem de ser: sedimentar, antiga ou vulcanica".into()),
    };
    if !["ilha", "costa", "continente"].contains(&o.tipo.as_str()) { return Err("«tipo» tem de ser: ilha, costa ou continente".into()); }
    if !(8..=256).contains(&o.casas) { return Err("«casas» vai de 8 a 256".into()); }
    if !(o.celula >= 1.0 && o.celula <= 5000.0) { return Err("«celula» vai de 1 a 5000 metros".into()); }
    if !(o.relevo >= 1.0 && o.relevo <= 9000.0) { return Err("«relevo» vai de 1 a 9000 metros".into()); }
    if !(1..=400).contains(&o.passos) { return Err("«passos» vai de 1 a 400".into()); }
    let casas2 = o.casas * o.casas;
    let dado = !o.alturas.is_empty();
    if !dado && !(o.agua.is_empty() && o.vedadas.is_empty()) { return Err("«agua» e «vedadas» só servem com «alturas»".into()); }
    for (nome, l) in [("alturas", o.alturas.len()), ("agua", o.agua.len()), ("vedadas", o.vedadas.len())] { if l != 0 && l != casas2 { return Err(format!("«{nome}» precisa de casas × casas valores ({casas2}) e tem {l}")); } }
    if o.alturas.iter().any(|h| !(h.abs() <= 9000.0)) || o.agua.iter().any(|h| !(0.0..=9000.0).contains(h)) { return Err("«alturas» e «agua» são metros, até 9000".into()); }
    let (baixo, alto) = o.alturas.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &h| (a.min(h), b.max(h)));
    let base: serde_json::Map<String, serde_json::Value> = serde_json::from_str(include_str!("../dados/rochas.json")).unwrap();
    let nomes: Vec<String> = base.keys().cloned().collect();
    let rochas: Vec<Rocha> = base.values().map(|v| serde_json::from_value(v.clone()).unwrap()).collect();
    let id = |s: &str| nomes.iter().position(|x| x == s).unwrap();
    let pilha: Vec<usize> = pilha.iter().map(|s| id(s)).collect();
    let (granito, aluviao) = (id("granito"), id("aluviao"));

    let (n, t, r) = (o.casas, o.casas * o.casas, Ruido::novo(&format!("{semente}-geo")));
    let nf = n as f64;
    let (mut subida, mut saida, mut mar, mut margem, mut z) = (vec![0.0; t], vec![false; t], vec![false; t], vec![1.0; t], vec![0.0; t]);
    for c in 0..t {
        let (x, y) = (c % n, c / n);
        let (u, v) = ((x as f64 + 0.5) / nf, (y as f64 + 0.5) / nf);
        let borda = x == 0 || y == 0 || x == n - 1 || y == n - 1;
        if dado { saida[c] = borda; z[c] = (o.alturas[c] - baixo) / (alto - baixo).max(1e-6); continue; }
        let dentro = match o.tipo.as_str() {
            "ilha" => 0.92 - (u - 0.5).hypot(v - 0.5) * 2.0 + r.fbm(u * 3.0, v * 3.0) * 0.55,
            "costa" => (u - 0.18 + r.fbm(u * 3.0, v * 3.0) * 0.22) * 2.5,
            _ => 1.0,
        };
        margem[c] = dentro;
        mar[c] = dentro <= 0.0 || (o.tipo == "ilha" && borda);
        saida[c] = mar[c] || (borda && o.tipo != "ilha");
        if !mar[c] {
            subida[c] = ((dentro * 2.0).clamp(0.05, 1.0) * (0.25 + 0.75 * r.cristas(u * 2.2 + 3.0, v * 2.2).powi(2) + 0.3 * r.fbm(u * 4.0, v * 4.0))).max(0.02);
            z[c] = r.d2(u * 9.0, v * 9.0) * 0.01 + 0.02;
        }
    }
    // camadas dobradas; onde o ruído é alto entrou granito
    let limite = if o.historia == "vulcanica" { 0.45 } else { 0.3 };
    let dobra: Vec<Option<f64>> = (0..t).map(|c| {
        let (u, v) = ((c % n) as f64 / nf, (c / n) as f64 / nf);
        (r.fbm(u * 2.5 + 9.0, v * 2.5 - 4.0) <= limite).then(|| r.fbm(u * 1.7 - 5.0, v * 1.7 + 2.0) * 5.0 + u * 1.5)
    }).collect();
    let camada = |c: usize, h: f64| match dobra[c] { None => granito, Some(d) => pilha[((h * 3.0 + d).floor() as i64).rem_euclid(pilha.len() as i64) as usize] };
    let dt = 1.0 / o.passos as f64;
    for _ in 0..if dado { 0 } else { o.passos } {
        for c in 0..t { if !saida[c] { z[c] += subida[c] * dt * 3.0; } }
        let d = drenar(&z, n, &saida);
        let a = acumular(&d, vec![1.0 / t as f64; t]);
        // solução implícita (Braun & Willett 2013), de jusante para montante
        for &c in &d.ordem {
            let q = d.recetor[c];
            if q == c || saida[c] || z[c] <= z[q] { continue; }
            let dist = (if q % n != c % n && q / n != c / n { std::f64::consts::SQRT_2 } else { 1.0 }) / nf;
            let f = leis::erosao_fluvial(6.0 * rochas[camada(c, z[c])].erodibilidade, a[c], 1.0) * dt / dist;
            z[c] = (z[c] + f * z[q]) / (1.0 + f);
        }
        let velho = z.clone();
        for y in 1..n - 1 { for x in 1..n - 1 { let c = y * n + x; if !saida[c] { z[c] += 0.12 * (velho[c - 1] + velho[c + 1] + velho[c - n] + velho[c + n] - 4.0 * velho[c]); } } }
    }
    let topo = z.iter().cloned().fold(1e-9, f64::max);
    let mut rocha: Vec<usize> = (0..t).map(|c| camada(c, z[c])).collect();
    let mut alt: Vec<f64> = if dado { o.alturas.clone() } else { (0..t).map(|c| {
        let (u, v) = ((c % n) as f64 / nf, (c / n) as f64 / nf);
        if mar[c] { -((0.02 - margem[c].min(0.0)) * o.relevo * 0.6).min(o.relevo * 0.25).max(1f64.min(o.relevo * 0.1)) } else { (z[c] / topo * o.relevo + r.fbm(u * 13.0, v * 13.0) * o.relevo * 0.018).max(0.3f64.min(o.relevo * 0.02)) }
    }).collect() };
    let cel = o.celula;
    if o.lagoa > 0.0 && !dado {
        let raio = (o.lagoa / 2.0 / cel).max(1.2);
        let dist = |a: usize, b: usize| ((a % n) as f64 - (b % n) as f64).hypot((a / n) as f64 - (b / n) as f64);
        let folga = raio + 2.0;
        let centro = (0..t).filter(|&c| !mar[c] && (c % n) as f64 > folga && (c / n) as f64 > folga && ((n - c % n) as f64) > folga && ((n - c / n) as f64) > folga && (0..t).all(|q| !mar[q] || dist(c, q) > folga)).min_by(|&a, &b| alt[a].total_cmp(&alt[b]));
        if let Some(c) = centro {
            let borda = (0..t).filter(|&q| { let x = dist(c, q); x > raio && x <= raio + 1.5 }).map(|q| alt[q]).fold(f64::INFINITY, f64::min);
            let fundo = (o.lagoa * 0.06).clamp(1.0, 8.0);
            for q in 0..t { let x = dist(c, q) / raio; if x <= 1.0 { alt[q] = borda - 0.5 - fundo * (1.0 - x * x); } }
        }
    }
    let d = drenar(&alt, n, &saida);
    let area = acumular(&d, vec![cel * cel; t]);
    let zero = || vec![0f32; t];
    let (mut lago, mut declive, mut solo, mut areia, mut argila, mut ph, mut nutrientes) = (zero(), zero(), zero(), zero(), zero(), zero(), zero());
    for c in 0..t {
        let (x, y) = (c % n, c / n);
        let (e, w) = (if x < n - 1 { c + 1 } else { c }, if x > 0 { c - 1 } else { c });
        let (s, no) = (if y < n - 1 { c + n } else { c }, if y > 0 { c - n } else { c });
        let dc = ((alt[e] - alt[w]) / (cel * (e - w).max(1) as f64)).hypot((alt[s] - alt[no]) / (cel * ((s - no) / n).max(1) as f64));
        declive[c] = dc as f32;
        if mar[c] { continue; }
        let funda = d.cheio[c] - alt[c];
        if !o.agua.is_empty() { lago[c] = o.agua[c] as f32; } else if funda > (if dado { 0.2 } else { (o.relevo * 0.002).max(0.2) }) { lago[c] = funda as f32; }
        // solo em equilíbrio: a produção iguala a erosão da encosta. O que é côncavo acumula.
        let erosao = -0.005 * (alt[e] + alt[w] + alt[s] + alt[no] - 4.0 * alt[c]) / (cel * cel);
        let h = (if erosao <= 0.0 { 1.5 } else { 0.23 * (7.7e-5 / erosao).ln() }).clamp(0.08, 1.5) * (1.25 - dc).clamp(0.15, 1.0);
        let al = (((area[c] / (cel * cel)).log10() - 1.0) / 1.2).clamp(0.0, 1.0) * (1.0 - dc * 6.0).clamp(0.0, 1.0);
        let (q, b) = (&rochas[rocha[c]], &rochas[aluviao]);
        let mix = |a: f64, b: f64| (a + (b - a) * al) as f32;
        areia[c] = mix(q.areia, b.areia); argila[c] = mix(q.argila, b.argila); ph[c] = mix(q.ph, b.ph); nutrientes[c] = mix(q.nutrientes, b.nutrientes);
        solo[c] = (h + al * 0.8).min(2.0) as f32;
        if al > 0.6 { rocha[c] = aluviao; }
    }
    Ok(Geologia { n, celula: cel, nomes, rochas, altura: alt.iter().map(|&v| v as f32).collect(), rocha: rocha.iter().map(|&v| v as f32).collect(), declive, area, lago, solo, areia, argila, ph, nutrientes, mar, vedada: if o.vedadas.is_empty() { vec![false; t] } else { o.vedadas.clone() }, drenagem: d })
}
impl Geologia {
    /// Caudal em m³/s a partir do escoamento em mm por ano.
    pub fn caudal(&self, escoamento: &[f64]) -> Vec<f32> {
        let k = self.celula * self.celula / 1000.0 / 31557600.0;
        acumular(&self.drenagem, (0..self.n * self.n).map(|c| if self.mar[c] { 0.0 } else { escoamento[c] * k }).collect()).iter().map(|&v| v as f32).collect()
    }
    /// Altura entre casas (bilinear). x e z em metros, origem no canto.
    pub fn altura_em(&self, x: f64, z: f64) -> f64 {
        let n = self.n;
        let l = (n - 1) as f64 - 1e-6;
        let (u, v) = ((x / self.celula - 0.5).clamp(0.0, l), (z / self.celula - 0.5).clamp(0.0, l));
        let (i, j) = (u as usize, v as usize);
        let (a, b) = (u - i as f64, v - j as f64);
        let h = |i: usize, j: usize| self.altura[j * n + i] as f64;
        h(i, j) * (1.0 - a) * (1.0 - b) + h(i + 1, j) * a * (1.0 - b) + h(i, j + 1) * (1.0 - a) * b + h(i + 1, j + 1) * a * b
    }
}
