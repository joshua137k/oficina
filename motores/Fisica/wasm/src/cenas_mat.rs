//! Cenas de metal que amolga, cordas, tecidos e água em 3D (34 a 40).
use crate::*;
use fisica::colisao3::*;
use fisica::d3::*;
use fisica::deformavel::*;
use fisica::fios::*;
use fisica::otica::incandescencia;
use fisica::particulas::Liquido;
use fisica::{Modo, FIXO};

pub fn criar(id: u32) -> Option<Box<dyn Cena>> {
    Some(match id {
        34 => Box::new(Taylor::novo(227.)),
        35 => Box::new(Chapa::novo(30.)),
        36 => Box::new(Viga::novo()),
        37 => Box::new(Choque::novo(56.)),
        38 => Box::new(Cabo::novo(20.)),
        39 => Box::new(Bandeira::novo()),
        40 => Box::new(Barragem::novo(0.4)),
        _ => return None,
    })
}
/// Faces de fora de uma malha de tetraedros, com o elemento a que pertencem.
fn casca(s: &Solido) -> Vec<([usize; 3], usize)> {
    let mut m = std::collections::BTreeMap::new();
    for (k, t) in s.tet.iter().enumerate() {
        for f in [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]] {
            let f = f.map(|i| t[i]);
            let mut c = f;
            c.sort();
            if m.remove(&c).is_none() { m.insert(c, (f, k)); }
        }
    }
    m.into_values().collect()
}
fn triangulo(q: &mut Quadro, p: [V3; 3], c: V3) { p.iter().for_each(|x| q.tri.extend([x[0], x[1], x[2], c[0], c[1], c[2]].map(|v| v as f32))); }
/// Cinzento onde está intacto, laranja a vermelho onde cedeu.
fn cor_amolgado(e: f64) -> V3 {
    let a = e.clamp(0., 1.);
    v3(0.13 + 0.7 * a, 0.15 - 0.02 * a, 0.18 - 0.16 * a)
}
fn media_nos(s: &Solido) -> Vec<f64> {
    let (mut a, mut n) = (vec![0.; s.x.len()], vec![0.; s.x.len()]);
    for (t, e) in s.tet.iter().zip(&s.amolgado) { t.iter().for_each(|i| { a[*i] += e; n[*i] += 1.; }); }
    a.iter().zip(&n).map(|(a, n): (&f64, &f64)| a / n.max(1.)).collect()
}
fn desenhar(s: &Solido, faces: &[([usize; 3], usize)], escala: f64, q: &mut Quadro, cor: impl Fn(usize) -> V3) {
    for (f, k) in faces {
        if s.vivo[*k] { triangulo(q, f.map(|i| s.x[i] * escala), f.iter().fold(V3::ZERO, |a, i| a + cor(*i)) * (1. / 3.)); }
    }
}

// ---------- 34: barra de Taylor ----------
struct Taylor {
    s: Solido,
    faces: Vec<([usize; 3], usize)>,
    v: f64,
    t: f64,
    e0: f64,
}
const CHEGA: f64 = 80e-6;
impl Taylor {
    fn novo(v: f64) -> Self {
        let mut s = Solido::cilindro(3.2e-3, 32.4e-3, 4, 18, 8930., 117e9, 0.35);
        s.plastico = Some(Plastico { dilata: 0., funde: 1e9, ..Plastico::COBRE });
        s.chao = Some((0., 0.));
        s.v.iter_mut().for_each(|x| *x = v3(0., -v, 0.));
        Taylor { faces: casca(&s), e0: s.cinetica(), s, v, t: 0. }
    }
    fn comprimento(&self) -> f64 { self.s.x.iter().map(|x| x[1]).fold(0., f64::max) * 1e3 }
}
impl Cena for Taylor {
    fn descricao(&self) -> String { desc(v3(0.8, 0.9, 1.7), v3(0., 0.45, 0.), Some(0.), vec![], vec![comando("Velocidade", 50., 300., 1., self.v, "m/s"), botao("Outra vez")], ",\"tri\":true") }
    fn mudar(&mut self, i: usize, v: f64) { *self = Taylor::novo(if i == 0 { v } else { self.v }); }
    fn avancar(&mut self, dt: f64) {
        // 80 milionésimos de segundo esticados para 10 s
        let h = (dt * 8e-6).min(CHEGA - self.t);
        if h > 1e-12 { self.s.passo(h); self.t += h; }
    }
    fn quadro(&self, q: &mut Quadro) {
        let m = media_nos(&self.s);
        desenhar(&self.s, &self.faces, 30., q, |i| cor_amolgado(m[i] / 2.) + v3(0.12, 0.02, -0.05));
    }
    fn medidas(&self) -> Vec<Medida> {
        let r = self.s.x.iter().map(|x| x[0].hypot(x[2])).fold(0., f64::max) * 1e3;
        let l = self.comprimento();
        let fim = self.t > CHEGA - 1e-9 && self.v == 227.;
        vec![
            med("Tempo", self.t * 1e6, "µs"),
            if fim { cmp("Comprimento final (códigos de referência)", l, 21.4, 0.9, "mm") } else { med("Comprimento", l, "mm") },
            if fim { cmp("Raio do pé (códigos de referência)", r, 7.1, 0.9, "mm") } else { med("Raio do pé", r, "mm") },
            med("Aqueceu até", self.s.temp.iter().fold(0f64, |a, b| a.max(*b)) - 273., "°C"),
            cmp("Energia total", self.s.energia(), self.e0, 0.05 * self.e0, "J"),
        ]
    }
}

// ---------- 35: chapa ----------
struct Chapa {
    s: Solido,
    faces: Vec<([usize; 3], usize)>,
    v: f64,
    t: f64,
    e0: f64,
}
const RBOLA: f64 = 0.035;
impl Chapa {
    fn novo(v: f64) -> Self {
        let n = 14;
        let mut s = Solido::bloco(v3(-0.1, -0.006, -0.1), v3(0.2, 0.006, 0.2), [n, 1, n], 7850., 210e9, 0.3);
        s.plastico = Some(Plastico::ACO);
        s.amortece = 60.;
        for i in 0..s.x.len() { s.preso[i] = s.x[i][0].abs() > 0.0999 || s.x[i][2].abs() > 0.0999; }
        let m = 7850. * 4. / 3. * PI * RBOLA.powi(3);
        s.bola = Some(Bola { x: v3(0., RBOLA + 0.002, 0.), v: v3(0., -v, 0.), r: RBOLA, m });
        Chapa { faces: casca(&s), s, v, t: 0., e0: 0.5 * m * v * v }
    }
}
impl Cena for Chapa {
    fn descricao(&self) -> String {
        let mut o = vec![geo(&Geo3::Esfera { c: V3::ZERO, r: RBOLA * 5. }, "#5b636c", 0.8)];
        for k in 0..4 { o.push(caixa(if k < 2 { v3(0.56, 0.02, 0.03) } else { v3(0.03, 0.02, 0.56) }, "#4b545e")); }
        desc(v3(0.7, 1.7, 1.7), v3(0., 0.45, 0.), Some(0.), o, vec![comando("Velocidade da bola", 5., 80., 1., self.v, "m/s"), botao("Chapa nova")], ",\"tri\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) { *self = Chapa::novo(if i == 0 { v } else { self.v }); }
    fn avancar(&mut self, dt: f64) {
        // a pancada dura uns milissegundos: 2000 vezes mais devagar, e pára quando a chapa já não muda
        if self.t < 4e-3 { self.s.passo(dt * 5e-4); self.t += dt * 5e-4; }
    }
    fn quadro(&self, q: &mut Quadro) {
        let y = v3(0., 0.5, 0.);
        q.corpo(self.s.bola.unwrap().x * 5. + y, Quat::ID, true);
        for (x, z) in [(0., 0.53), (0., -0.53), (0.53, 0.), (-0.53, 0.)] { q.corpo(v3(x, 0.485, z), Quat::ID, true); }
        let m = media_nos(&self.s);
        for (f, _) in &self.faces { triangulo(q, f.map(|i| self.s.x[i] * 5. + y), f.iter().fold(V3::ZERO, |a, i| a + cor_amolgado(m[*i] / 0.1)) * (1. / 3.)); }
    }
    fn medidas(&self) -> Vec<Medida> {
        let b = self.s.bola.unwrap();
        let fundo = self.s.x.iter().map(|x| x[1]).fold(0., f64::min) + 0.006;
        let bola = 0.5 * b.m * b.v.n2();
        vec![
            med("Tempo", self.t * 1e3, "ms"), med("Fundura da mossa", -fundo * 1e3, "mm"), med("Velocidade da bola", b.v[1], "m/s"),
            med("Energia que a bola trazia", self.e0, "J"), med("Energia gasta a amolgar", self.s.trabalho, "J"),
            cmp("Energia: não pode aparecer do nada", (bola + self.s.energia()).max(self.e0) - self.e0, 0., 0.02 * self.e0, "J"),
        ]
    }
}

// ---------- 36: viga aquecida ----------
struct Viga {
    s: Solido,
    faces: Vec<([usize; 3], usize)>,
    ponta: Vec<usize>,
    quente: Vec<usize>,
    macarico: f64,
    peso: f64,
    t: f64,
    /// Cor da brasa de 10 em 10 K.
    brasa: Vec<V3>,
}
/// Densidade aumentada: a viga dobra devagar e a inércia não conta. O calor específico desce na mesma medida.
const PESADA: f64 = 1e4;
const VL: f64 = 0.4;
const FOGO: f64 = 0.12;
impl Viga {
    fn novo() -> Self {
        let mut s = Solido::bloco(v3(0., -0.01, -0.01), v3(VL, 0.02, 0.02), [64, 2, 1], 7850. * PESADA, 210e9, 0.3);
        s.plastico = Some(Plastico { calor: 480. / PESADA, ..Plastico::ACO });
        s.amortece = 13.;
        let nos = |f: &dyn Fn(V3) -> bool| (0..s.x.len()).filter(|&i| f(s.x[i])).collect::<Vec<_>>();
        let (ponta, quente, presos) = (nos(&|x| x[0] > VL - 1e-6), nos(&|x| (x[0] - FOGO).abs() < 0.031 && x[1] < -0.009), nos(&|x| x[0] < 1e-6));
        presos.iter().for_each(|&i| s.preso[i] = true);
        let brasa = (0..=180).map(|k| V3(incandescencia((k as f64 * 10.).max(300.), 1500.).0.map(|x| x.min(1.5)))).collect();
        Viga { faces: casca(&s), s, ponta, quente, macarico: 0., peso: 45., t: 0., brasa }
    }
    fn descida(&self) -> f64 { -self.ponta.iter().map(|&i| self.s.x[i][1]).sum::<f64>() / self.ponta.len() as f64 }
}
impl Cena for Viga {
    fn descricao(&self) -> String {
        let o = vec![caixa(v3(0.08, 0.3, 0.2), "#4b545e"), caixa(v3(0.1, 0.1, 0.1), "#d2a24c"), format!("{{\"f\":\"cily\",\"r\":0.03,\"m\":0.12,\"cor\":\"#3f7fb5\",\"brilho\":0.4}}")];
        desc(v3(1.2, 1.35, 2.6), v3(0.75, 0.8, 0.), Some(0.), o, vec![comando("Maçarico", 0., 5000., 50., 0., "W"), comando("Peso na ponta", 0., 60., 1., self.peso, "kg"), botao("Viga nova")], ",\"tri\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => self.macarico = v,
            1 => self.peso = v,
            _ => { let (a, b) = (self.macarico, self.peso); *self = Viga::novo(); (self.macarico, self.peso) = (a, b); }
        }
    }
    fn avancar(&mut self, dt: f64) {
        // o peso entra em meio segundo; o calor corre 20 vezes mais depressa do que no relógio
        self.t += dt;
        let f = self.peso * 9.81 * (self.t * 2.).min(1.);
        self.s.carga = self.ponta.iter().map(|&i| (i, v3(0., -f / self.ponta.len() as f64, 0.))).collect();
        let w = self.macarico / self.quente.len() as f64;
        // arrefece para o ar na superfície toda: 20 W/m²K mais radiação
        let area = 4. * 0.02 * VL / self.s.x.len() as f64;
        let mut fonte: Vec<(usize, f64)> = self.s.temp.iter().enumerate().map(|(i, t)| (i, -area * (20. * (t - T0) + 0.8 * fisica::calor::SIGMA * (t.powi(4) - T0.powi(4))))).collect();
        self.quente.iter().for_each(|&i| fonte[i].1 += w);
        self.s.conduzir(dt * 20., &fonte);
        self.s.temp.iter_mut().for_each(|t| *t = t.min(1750.));
        self.s.passo(dt * 0.15);
    }
    fn quadro(&self, q: &mut Quadro) {
        let (e, y) = (4., v3(0., 0.95, 0.));
        q.corpo(v3(-0.08, 0.95, 0.), Quat::ID, true);
        let p = self.ponta.iter().fold(V3::ZERO, |s, &i| s + self.s.x[i]) * (e / self.ponta.len() as f64) + y;
        q.corpo(p - v3(0.02, 0.3, 0.), Quat::ID, true);
        q.linha(p, p - v3(0.02, 0.2, 0.), v3(0.2, 0.2, 0.2));
        q.corpo(v3(FOGO * e, 0.55, 0.), Quat::ID, true);
        if self.macarico > 0. {
            for k in -2i32..=2 { q.linha(v3(FOGO * e, 0.67, 0.), v3(FOGO * e + 0.03 * k as f64, 0.67 + 0.2 * (self.macarico / 5000.).sqrt(), 0.), v3(1.2, 0.5, 0.1)); }
        }
        desenhar(&self.s, &self.faces, e, q, |i| {
            v3(0.33, 0.36, 0.4) + self.brasa[(self.s.temp[i] / 10.).clamp(0., 180.) as usize]
        });
        for v in q.tri.chunks_exact_mut(6) { v[1] += 0.95; }
    }
    fn medidas(&self) -> Vec<Medida> {
        let mx = self.s.temp.iter().fold(0f64, |a, b| a.max(*b));
        let mole = Plastico::ACO.mole(mx);
        let sig = 6. * self.peso * 9.81 * (VL - FOGO) / 8e-6 / 1e6;
        let mut r = vec![med("Temperatura mais alta", mx - 273., "°C"), med("Tensão junto ao maçarico", sig, "MPa"), med("Tensão a que o aço cede a essa temperatura", 250. * mole, "MPa"), med("A ponta desceu", self.descida() * 1e3, "mm"), med("Trabalho de dobrar para sempre", self.s.trabalho, "J")];
        if self.s.trabalho == 0. && mx < 310. && self.t > 9. {
            // viga de Euler: F·L³/3EI. Tetraedros deste tamanho são um pouco rijos de mais
            let d = self.peso * 9.81 * VL.powi(3) / (3. * 210e9 * 0.02f64.powi(4) / 12.) * 1e3;
            r.push(cmp("Descida a frio (F·L³/3EI)", self.descida() * 1e3, d, 0.3 * d + 0.02, "mm"));
        }
        r
    }
}

// ---------- 37: carro contra a parede ----------
struct Choque {
    m: Malha,
    v: f64,
    lento: f64,
    t: f64,
    x0: Vec<V3>,
    hab: Vec<usize>,
    esmaga: f64,
    pico: f64,
}
const PAREDE: f64 = 2.5;
impl Choque {
    fn novo(kmh: f64) -> Self {
        let mut m = Malha::carro(kmh / 3.6);
        m.parede = Some(PAREDE);
        let hab = (0..m.x.len()).filter(|&i| m.x[i][0].abs() < 0.3).collect();
        Choque { x0: m.x.clone(), m, v: kmh, lento: 10., t: 0., hab, esmaga: 0., pico: 0. }
    }
    fn media(&self, f: impl Fn(usize) -> f64) -> f64 { self.hab.iter().map(|&i| f(i) * self.m.massa[i]).sum::<f64>() / self.hab.iter().map(|&i| self.m.massa[i]).sum::<f64>() }
}
impl Cena for Choque {
    fn descricao(&self) -> String {
        let mut o = vec![caixa(v3(0.3, 0.9, 1.6), "#8b8f94")];
        for _ in 0..4 { o.push(cil_z(0.31, 0.1, "#1b1d20", 0.15)); }
        desc(v3(-0.6, 2.2, 6.4), v3(0.4, 0.6, 0.), Some(0.), o, vec![comando("Velocidade do choque", 10., 120., 1., self.v, "km/h"), comando("Câmara lenta", 1., 40., 1., self.lento, "×"), botao("Carro novo")], ",\"tri\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 1 { self.lento = v; return; }
        let l = self.lento;
        *self = Choque::novo(if i == 0 { v } else { self.v });
        self.lento = l;
    }
    fn avancar(&mut self, dt: f64) {
        // o carro cai uns centímetros para o chão (as rodas são só desenho) e desliza até à parede
        let h = dt / self.lento;
        if self.t > 2. { return; }
        let v0 = self.media(|i| self.m.v[i][0]);
        // os nós de baixo assentam nas rodas: o chão fica à altura do fundo
        self.m.chao = Some((0.28, if self.m.impulso_parede > 0. { 0.6 } else { 0.02 }));
        self.m.passo(h);
        self.t += h;
        let a = (v0 - self.media(|i| self.m.v[i][0])) / h / 9.81;
        self.pico = self.pico.max(a);
        let encurta = self.x0.iter().map(|x| x[0]).fold(-9., f64::max) - self.media(|i| self.x0[i][0]);
        let agora = PAREDE - self.media(|i| self.m.x[i][0]);
        self.esmaga = self.esmaga.max(encurta - agora);
    }
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(v3(PAREDE + 0.3, 0.9, 0.), Quat::ID, true);
        // rodas presas aos nós de baixo mais próximos dos eixos
        let id = |i: usize, k: usize| i * 5 * 6 + k;
        for (i, k) in [(3, 0), (3, 5), (12, 0), (12, 5)] {
            let p = self.m.x[id(i, k)];
            q.corpo(v3(p[0], 0.31, p[2]), Quat::ID, true);
        }
        let mut dano = vec![(0., 0.); self.m.x.len()];
        for f in &self.m.fios {
            let e = (1. - f.l0 / (self.x0[f.a] - self.x0[f.b]).norma()).abs();
            for i in [f.a, f.b] { dano[i].0 += e; dano[i].1 += 1.; }
        }
        for (n, t) in self.m.tri.iter().enumerate() {
            // cor igual nas duas metades de cada quadrado
            let par = [self.m.tri[n & !1], self.m.tri[n | 1]];
            let x0 = par.iter().flatten().fold(V3::ZERO, |s, i| s + self.x0[*i]) * (1. / 6.);
            let topo = (x0[1] - 0.3) > 0.75 * (1.42 - 0.3) * if x0[0] > 1.05 { 9. } else { 1. };
            let vidro = !topo && x0[1] > 0.98 && (-1.3..1.05).contains(&x0[0]) || (x0[1] > 1.02 && (0.35..1.05).contains(&x0[0]));
            let d = (t.iter().map(|i| dano[*i].0 / dano[*i].1).sum::<f64>() / 3. * 3.).min(1.);
            let c = if vidro { v3(0.06, 0.09, 0.12) } else { v3(0.75, 0.13, 0.04) * (1. - 0.55 * d) + v3(0.1, 0.1, 0.11) * d };
            triangulo(q, t.map(|i| self.m.x[i]), c);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let e0 = 0.5 * 1400. * (self.v / 3.6).powi(2);
        let mut r = vec![
            med("Velocidade do habitáculo", self.media(|i| self.m.v[i][0]) * 3.6, "km/h"),
            med("A frente encolheu", self.esmaga.max(0.), "m"),
            med("Travagem mais forte nos passageiros", self.pico, "g"),
            med("Energia do carro antes", e0 / 1e3, "kJ"),
            med("Energia gasta a amolgar", self.m.amolgar / 1e3, "kJ"),
        ];
        let tem = (self.m.cinetica() + self.m.elastica() + self.m.amolgar) / 1e3;
        r.push(cmp("Energia: não pode aparecer do nada", tem.max(e0 / 1e3) - e0 / 1e3, 0., 0.03 * e0 / 1e3 + 1., "kJ"));
        r
    }
}

// ---------- 38: cabo com carga ----------
struct Cabo {
    m: Mundo3,
    nos: Vec<usize>,
    peso: f64,
    caixa: usize,
}
const VAO: f64 = 2.;
const LC: f64 = 2.5;
const PARTE: f64 = 900.;
impl Cabo {
    /// Cabo pendurado entre dois postes com uma caixa presa a meio por outro cabo mais curto.
    fn novo(peso: f64) -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        let lado = 0.12;
        let mut k = Malha::nova(9.81);
        k.amortece = 0.4;
        let n = k.corda(v3(-VAO / 2., 1.9, 0.), v3(VAO / 2., 1.9, 0.), LC, 40, 6e4, 0.08);
        // começa já em V para não haver um esticão
        let fundo = ((LC / 2.).powi(2) - (VAO / 2f64).powi(2)).sqrt();
        for (i, &j) in n.iter().enumerate() { k.x[j][1] = 1.9 - fundo * (1. - (i as f64 / 20. - 1.).abs()); }
        k.fios.iter_mut().for_each(|f| f.parte = PARTE);
        k.agarrar(n[0], FIXO, k.x[n[0]]);
        k.agarrar(n[40], FIXO, k.x[n[40]]);
        let c = m.solido(Forma3::caixa(0, v3(lado, lado, lado)), peso / (8. * lado * lado * lado), v3(0., 1.9 - fundo - lado, 0.), Quat::ID, v3(0., 0., 0.8), V3::ZERO);
        k.agarrar(n[20], c, v3(0., lado, 0.));
        let chao = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(chao, v3(9., 0.5, 9.)).atrito(0.5));
        m.dominios.push(Box::new(k));
        m.preparar();
        Cabo { m, nos: n, peso, caixa: c }
    }
    fn malha(&self) -> &Malha { self.m.dominios[0].any_ref().downcast_ref().unwrap() }
    fn partido(&self) -> bool { self.malha().fios.iter().any(|f| !f.inteiro) }
}
impl Cena for Cabo {
    fn descricao(&self) -> String {
        let o = vec![caixa(v3(0.12, 0.12, 0.12), "#d2a24c"), caixa(v3(0.04, 0.97, 0.04), "#4b545e"), caixa(v3(0.04, 0.97, 0.04), "#4b545e")];
        desc(v3(1.6, 1.7, 3.6), v3(0., 1., 0.), Some(0.), o, vec![comando("Peso da caixa (o cabo parte aos 900 N)", 1., 160., 1., self.peso, "kg"), botao("Empurrar a caixa"), botao("Cabo novo")], "")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => *self = Cabo::novo(v),
            1 => { let c = self.caixa; self.m.v[c] += v3(0., 0., 1.5); }
            _ => *self = Cabo::novo(self.peso),
        }
    }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..16 { let _ = self.m.passo_seguro(dt / 16., 0); }
    }
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(self.m.pos(self.caixa), self.m.quat(self.caixa), true);
        for s in [-1., 1.] { q.corpo(v3(s * (VAO / 2. + 0.04), 0.97, 0.), Quat::ID, true); }
        let k = self.malha();
        for (i, f) in k.fios.iter().enumerate() {
            if !f.inteiro { continue; }
            let t = (k.tensao(i) / PARTE).clamp(0., 1.);
            q.linha(k.x[f.a], k.x[f.b], v3(0.15 + 0.85 * t, 0.17 * (1. - t), 0.18 * (1. - t)));
        }
        let _ = &self.nos;
    }
    fn medidas(&self) -> Vec<Medida> {
        let k = self.malha();
        let puxa = k.puxao.first().map_or(0., |p| p.norma());
        let mut r = vec![med("Força na ponta do cabo", puxa, "N")];
        if self.partido() {
            r.push(med("O cabo partiu", 1., ""));
        } else {
            // caixa parada: cada lado segura metade do peso, ao ângulo do cabo
            let c = (1. - (VAO / LC).powi(2)).sqrt();
            let t = (self.peso + 0.08 * LC) * 9.81 / 2. / c;
            r.push(med("Força prevista com a caixa parada: P/(2·cos)", t, "N"));
            let v: f64 = -k.puxao[0][1] - k.puxao[1][1];
            r.push(med("Peso seguro pelos postes", v / 9.81, "kg"));
            let comprido: f64 = k.fios.iter().map(|f| (k.x[f.a] - k.x[f.b]).norma()).sum();
            r.push(cmp("Comprimento do cabo", comprido, LC, 0.02 * LC, "m"));
        }
        r
    }
}

// ---------- 39: pano ----------
struct Bandeira {
    m: Malha,
    vento: f64,
    t: f64,
    bola: bool,
    n: usize,
}
const MASTRO: usize = 0;
impl Bandeira {
    fn novo() -> Self { Self::com(6., false) }
    fn com(vento: f64, bola: bool) -> Self {
        let mut m = Malha::nova(9.81);
        m.ar = 1.2;
        m.amortece = 0.15;
        let n;
        if bola {
            let g = m.pano(v3(-0.6, 1.35, -0.6), v3(1.2, 0., 0.), v3(0., 0., 1.2), 26, 26, 350., 0.18);
            m.esferas.push((v3(0., 0.75, 0.), 0.36));
            m.chao = Some((0.006, 0.5));
            n = g.len();
        } else {
            let g = m.pano(v3(-0.75, 1.95, 0.), v3(1.5, 0., 0.02), v3(0., -0.9, 0.), 30, 18, 500., 0.12);
            for l in &g { m.agarrar(l[MASTRO], FIXO, m.x[l[MASTRO]]); }
            n = g.len();
        }
        Bandeira { m, vento, t: 0., bola, n }
    }
}
impl Cena for Bandeira {
    fn descricao(&self) -> String {
        let o = vec![format!("{{\"f\":\"cily\",\"r\":0.02,\"m\":1.02,\"cor\":\"#c9ced4\",\"brilho\":0.7}}"), geo(&Geo3::Esfera { c: V3::ZERO, r: 0.35 }, "#3f7fb5", 0.5)];
        desc(v3(0.9, 1.6, 3.2), v3(0., 1.1, 0.), Some(0.), o, vec![comando("Vento", 0., 20., 0.5, self.vento, "m/s"), interruptor("Pano a cair sobre uma bola", self.bola), botao("Outra vez")], ",\"tri\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => self.vento = v,
            1 => *self = Bandeira::com(if v > 0. { 0. } else { 6. }, v > 0.),
            _ => *self = Bandeira::com(self.vento, self.bola),
        }
    }
    fn avancar(&mut self, dt: f64) {
        self.t += dt;
        // vento de verdade nunca é constante: rajadas para os lados e para cima
        let (t, v) = (self.t, self.vento);
        self.m.vento = v3(v * (1. + 0.12 * sen(1.7 * t)), v * 0.1 * sen(2.9 * t), v * (0.28 * sen(3.3 * t) + 0.14 * sen(7.1 * t + 1.)));
        self.m.passo(dt);
    }
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(v3(-0.775, 1.02, 0.), Quat::ID, !self.bola);
        q.corpo(v3(0., 0.75, 0.), Quat::ID, self.bola);
        for (k, t) in self.m.tri.iter().enumerate() {
            let col = k / 2 % if self.bola { 26 } else { 30 };
            let c = if self.bola { if (col / 2 + k / 104) % 2 == 0 { v3(0.75, 0.13, 0.05) } else { v3(0.8, 0.72, 0.6) } } else if col < 12 { v3(0.02, 0.28, 0.08) } else { v3(0.72, 0.04, 0.03) };
            triangulo(q, t.map(|i| self.m.x[i]), c);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let peso: f64 = self.m.massa.iter().sum::<f64>() * 9.81;
        let estica = self.m.fios.iter().filter(|f| f.k > 100.).map(|f| (self.m.x[f.a] - self.m.x[f.b]).norma() / f.l0 - 1.).fold(0., f64::max);
        let mut r = vec![med("Peso do pano", peso, "N"), med("Fio mais esticado", estica * 100., "%")];
        if !self.bola {
            let p = self.m.puxao.iter().fold(V3::ZERO, |s, p| s + *p);
            r.push(med("Puxão no mastro", p.norma(), "N"));
            if self.vento == 0. && self.m.cinetica() < 1e-3 { r.push(cmp("O mastro segura o peso todo", -p[1], peso, 0.03 * peso, "N")); }
        }
        let _ = self.n;
        r
    }
}

// ---------- 40: barragem em 3D ----------
struct Barragem {
    l: Liquido,
    alto: f64,
    t: f64,
    frente: Option<f64>,
    lento: f64,
}
const EB: f64 = 0.04;
const COLUNA: f64 = 0.4;
const TANQUE: V3 = v3(1.6, 0.8, 0.4);
impl Barragem {
    fn novo(alto: f64) -> Self {
        let mut l = Liquido::novo(3, EB, 1000., 2.5);
        l.viscosidade = 0.08;
        l.caixa(V3::ZERO, TANQUE);
        l.encher(V3::ZERO, v3(COLUNA, alto, TANQUE[2]));
        Barragem { l, alto, t: 0., frente: None, lento: 4. }
    }
}
impl Cena for Barragem {
    fn descricao(&self) -> String {
        let v = |h: V3| caixa(h, "#9fd4cf").replace("\"brilho\"", "\"vidro\":true,\"brilho\"");
        let o = vec![v(v3(0.8, 0.4, 0.008)), v(v3(0.008, 0.4, 0.2)), v(v3(0.008, 0.4, 0.2))];
        desc(v3(0.5, 0.9, 2.5), v3(0., 0.28, 0.), Some(-0.005), o, vec![comando("Altura da água", 0.2, 0.6, 0.04, self.alto, "m"), comando("Câmara lenta", 1., 10., 1., self.lento, "×"), botao("Rebentar outra vez")], &format!(",\"pontos\":{}", EB * 0.55))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 1 { self.lento = v; return; }
        let l = self.lento;
        *self = Barragem::novo(if i == 0 { v } else { self.alto });
        self.lento = l;
    }
    fn avancar(&mut self, dt: f64) {
        self.l.passo(dt / self.lento);
        self.t += dt / self.lento;
        let f = self.l.x.iter().map(|x| x[0]).fold(0., f64::max);
        if self.frente.is_none() && f > 3. * COLUNA { self.frente = Some(self.t); }
    }
    fn quadro(&self, q: &mut Quadro) {
        let o = v3(-0.8, 0., -0.2);
        q.corpo(v3(0., 0.4, -0.21), Quat::ID, true);
        q.corpo(v3(-0.81, 0.4, 0.), Quat::ID, true);
        q.corpo(v3(0.81, 0.4, 0.), Quat::ID, true);
        for (x, v) in self.l.x.iter().zip(&self.l.v) {
            let s = (v.norma() / 2.5).min(1.);
            q.ponto(*x + o, [0.03 + 0.6 * s, 0.2 + 0.55 * s, 0.6 + 0.35 * s]);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let mut r = vec![med("Tempo", self.t, "s"), med("Partículas de água", self.l.x.len() as f64, ""), med("Velocidade máxima", self.l.v.iter().map(|v| v.norma()).fold(0., f64::max), "m/s")];
        if let (Some(t), true) = (self.frente, (self.alto - COLUNA).abs() < 1e-9) {
            r.push(cmp("A frente anda 3 larguras em t·√(2g/a) (experiência de 1952)", t * (2. * 9.81 / COLUNA).sqrt(), 3.1, 0.4, ""));
        }
        let dentro = self.l.x.iter().filter(|x| x[0] > -0.02 && x[0] < TANQUE[0] + 0.02 && x[1] > -0.02 && x[2] > -0.02 && x[2] < TANQUE[2] + 0.02).count();
        r.push(cmp("Água que ficou no tanque", dentro as f64 / self.l.x.len() as f64 * 100., 100., 0.5, "%"));
        r
    }
}
