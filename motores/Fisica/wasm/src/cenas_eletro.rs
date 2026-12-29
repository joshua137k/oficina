//! Cenas de eletricidade, magnetismo, energia, asa, som e átomos (24 a 33).
use crate::*;
use fisica::asa::*;
use fisica::atomo::*;
use fisica::campos::Eletromagnetismo;
use fisica::central::*;
use fisica::colisao3::*;
use fisica::d3::*;
use fisica::dominio::Dominio;
use fisica::eletrico::*;
use fisica::fratura::Sorte;
use fisica::otica::incandescencia;
use fisica::som::*;
use fisica::Modo;

pub fn criar(id: u32) -> Option<Box<dyn Cena>> {
    Some(match id {
        24 => Box::new(Cargas::novo(0.)),
        25 => Box::new(Rlc::novo()),
        26 => Box::new(MotorDc::novo()),
        27 => Box::new(Imas::novo()),
        28 => Box::new(Bobina::novo()),
        29 => Box::new(Hidro::novo()),
        30 => Box::new(Asa::novo(5., 0.02, 0.12)),
        31 => Box::new(Sino::novo()),
        32 => Box::new(Atomo::novo(2, 1, 0)),
        33 => Box::new(Decai::novo()),
        _ => return None,
    })
}
const VERMELHO: [f64; 3] = [0.85, 0.12, 0.06];
const AZUL: [f64; 3] = [0.06, 0.25, 0.85];
fn ima(v: [f64; 3]) -> V3 { V3(v) }
/// A força que a simulação faz mesmo: dois corpos de 1 kg parados à distância `d`, sem gravidade, e um passo curto.
/// Sai da velocidade ganha (F = m·Δv/h), e não da fórmula: se o domínio estiver errado, a verificação falha.
fn forca_medida(dominio: Box<dyn Dominio>, d: f64) -> f64 {
    const H: f64 = 1e-4;
    let mut m = Mundo3::novo(Modo::Preciso);
    m.gravidade = V3::ZERO;
    m.corpo(1., M3::ID, V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO);
    let b = m.corpo(1., M3::ID, V3::X * d, Quat::ID, V3::ZERO, V3::ZERO);
    m.dominios.push(dominio);
    match m.passo(H) { Ok(()) => m.v[b].norma() / H, Err(_) => f64::NAN }
}

// ---------- 24: cargas ----------
struct Cargas {
    m: Mundo3,
    b: f64,
    e0: f64,
    rasto: Vec<(V3, bool)>,
    /// força entre duas cargas a 30 cm, medida na simulação
    coulomb: f64,
}
const QC: f64 = 1e-6;
const K_COULOMB: f64 = 8.9875e9;
const N_CARGAS: usize = 10;
const CAIXA: f64 = 0.75;
impl Cargas {
    fn novo(b: f64) -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        let mut s = Sorte(11);
        let mut carga = vec![];
        for i in 0..N_CARGAS {
            let a = i as f64 * 2.4;
            let r = 0.18 + 0.05 * i as f64;
            m.solido(Forma3::esfera(0, 0.03).ressalto(1.).atrito(0.), 400., v3(r * cos(a), 0.15 * (s.u() - 0.5), r * sen(a)), Quat::ID, v3(-sen(a), 0.2 * (s.u() - 0.5), cos(a)) * 0.25, V3::ZERO);
            carga.push(if i % 2 == 0 { QC } else { -QC });
        }
        // caixa de paredes elásticas, para não fugirem do ecrã
        for k in 0..3 {
            for s in [-1., 1.] {
                let (mut x, mut h) = (V3::ZERO, v3(2., 2., 2.));
                x[k] = s * (CAIXA + 0.5);
                h[k] = 0.5;
                let p = m.fixo(x, Quat::ID);
                m.formas.push(Forma3::caixa(p, h).ressalto(1.).atrito(0.));
            }
        }
        m.dominios.push(Box::new(Eletromagnetismo { carga, k: K_COULOMB, campo_e: V3::ZERO, campo_b: v3(0., b, 0.) }));
        m.preparar();
        let coulomb = forca_medida(Box::new(Eletromagnetismo { carga: vec![QC, QC], k: K_COULOMB, campo_e: V3::ZERO, campo_b: V3::ZERO }), 0.3);
        Cargas { e0: m.energia(), m, b, rasto: vec![], coulomb }
    }
}
impl Cena for Cargas {
    fn descricao(&self) -> String {
        let o = (0..N_CARGAS).map(|i| geo(&Geo3::Esfera { c: V3::ZERO, r: 0.03 }, if i % 2 == 0 { "#d8402a" } else { "#2f6fd0" }, 0.4)).collect();
        desc(v3(1.1, 1.3, 2.7), V3::ZERO, None, o, vec![comando("Campo magnético, para cima", 0., 60000., 2000., self.b, "T"), botao("Recomeçar")], ",\"escuro\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) { *self = Cargas::novo(if i == 0 { v } else { self.b }); }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..8 {
            let _ = self.m.passo_seguro(dt / 8., 0);
        }
        (0..N_CARGAS).for_each(|i| self.rasto.push((self.m.pos(i), i % 2 == 0)));
        if self.rasto.len() > N_CARGAS * 60 {
            self.rasto.drain(..N_CARGAS);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        (0..N_CARGAS).for_each(|i| q.corpo(self.m.pos(i), self.m.quat(i), true));
        for a in 0..8usize {
            for k in 0..3 {
                if a >> k & 1 == 0 {
                    let p = |a: usize| V3(std::array::from_fn(|k| if a >> k & 1 == 0 { -CAIXA } else { CAIXA }));
                    q.linha(p(a), p(a | 1 << k), v3(0.12, 0.14, 0.16));
                }
            }
        }
        for k in N_CARGAS..self.rasto.len() {
            let c = if self.rasto[k].1 { VERMELHO } else { AZUL };
            q.linha(self.rasto[k - N_CARGAS].0, self.rasto[k].0, ima(c) * 0.7);
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        vec![
            cmp("Força entre duas cargas a 30 cm (Coulomb)", self.coulomb, 8.987551787e9 * QC * QC / 0.09, 1e-5, "N"),
            med("Energia dos movimentos", self.m.cinetica(), "J"),
            cmp("Energia total: desvio", self.m.energia() - self.e0, 0., 0.02 * self.e0.abs().max(0.02), "J"),
        ]
    }
}

// ---------- 25: circuito RLC ----------
struct Rlc {
    c: Circuito,
    r: f64,
    f: f64,
    corrente: Vec<f64>,
    carga: f64,
    lento: f64,
}
const L_H: f64 = 0.01;
const C_F: f64 = 1e-5;
impl Rlc {
    fn novo() -> Self { Self::com(8., 503.) }
    fn com(r: f64, f: f64) -> Self {
        let mut c = Circuito::novo(4);
        c.por(Peca::Fonte { dc: 0., amp: 10., f }, 1, 0);
        c.por(Peca::Resistencia(r), 1, 2);
        c.por(Peca::Bobina { l: L_H, r: 0. }, 2, 3);
        c.por(Peca::Condensador(C_F), 3, 0);
        Rlc { c, r, f, corrente: vec![], carga: 0., lento: 400. }
    }
    fn teoria(&self, f: f64) -> f64 { let w = 2. * PI * f; 10. / self.r.hypot(w * L_H - 1. / (w * C_F)) }
}
impl Cena for Rlc {
    fn descricao(&self) -> String {
        let mut o = vec![geo(&Geo3::Esfera { c: V3::ZERO, r: 0.13 }, "#ffffff", 0.3).replace("\"brilho\"", "\"brilha\":true,\"brilho\"")];
        // fonte, bobina (anéis) e condensador
        o.push(cil_z(0.14, 0.06, "#c9a53c", 0.4));
        for _ in 0..7 { o.push(format!("{{\"f\":\"capsula\",\"a\":[0,-0.07,0],\"b\":[0,0.07,0],\"r\":0.022,\"cor\":\"#c46a3a\",\"brilho\":0.6}}")); }
        for _ in 0..2 { o.push(caixa(v3(0.16, 0.012, 0.1), "#7fa6c4")); }
        desc(v3(0., 0.4, 3.4), v3(0., 0.12, 0.), None, o, vec![comando("Frequência da fonte", 100., 1500., 1., self.f, "Hz"), comando("Resistência da lâmpada", 2., 60., 1., self.r, "Ω"), comando("Câmara lenta", 100., 2000., 100., self.lento, "×")], ",\"escuro\":true,\"pontos\":0.022")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => {
                self.f = v;
                // a fonte muda de ritmo sem dar um salto: conta-se o tempo a partir de agora
                self.c.t = 0.;
                self.c.r[0].p = Peca::Fonte { dc: 0., amp: 10., f: v };
            }
            1 => {
                self.r = v;
                self.c.r[1].p = Peca::Resistencia(v);
            }
            _ => self.lento = v,
        }
    }
    fn avancar(&mut self, dt: f64) {
        let h = dt / self.lento;
        let n = (h * self.f * 400.).max(h / 1e-5).ceil().max(1.);
        for _ in 0..n as usize {
            let _ = self.c.passo(h / n);
            self.carga += self.c.r[1].i * h / n;
        }
        self.corrente.push(self.c.r[1].i);
        if self.corrente.len() > 240 { self.corrente.remove(0); }
    }
    fn quadro(&self, q: &mut Quadro) {
        let i = self.c.r[1].i;
        // potência média na lâmpada decide o brilho
        let p = 0.5 * self.r * self.teoria(self.f).powi(2);
        let luz = ((i * i * self.r) / 6.).min(3.) * if p > 0. { 1. } else { 0. };
        q.corpo(v3(0.9, 0.2, 0.), Quat::ID, true);
        q.cor(v3(1., 0.72, 0.3) * luz + v3(0.02, 0.018, 0.015), 1.);
        q.corpo(v3(-0.9, 0.2, 0.), Quat::ID, true);
        for k in 0..7 { q.corpo(v3(-0.24 + 0.08 * k as f64, 0.8, 0.), Quat::eixo(V3::Z, 0.35), true); }
        for s in [-1., 1.] { q.corpo(v3(0., -0.4 + 0.045 * s, 0.), Quat::ID, true); }
        (0..10).for_each(|_| q.cor(v3(1., 1., 1.), 0.));
        // fios e as cargas a andar neles
        let cantos = [v3(-0.9, 0.8, 0.), v3(0.9, 0.8, 0.), v3(0.9, -0.4, 0.), v3(-0.9, -0.4, 0.)];
        for k in 0..4 { q.linha(cantos[k], cantos[(k + 1) % 4], v3(0.18, 0.2, 0.22)); }
        let total = 2. * (1.8 + 1.2);
        for k in 0..60 {
            let mut s = (k as f64 / 60. * total + self.carga * 1500.).rem_euclid(total);
            let mut a = 0;
            let lado = [1.8, 1.2, 1.8, 1.2];
            while s > lado[a] { s -= lado[a]; a += 1; }
            let x = cantos[a] + (cantos[(a + 1) % 4] - cantos[a]) * (s / lado[a]);
            // dentro do condensador não passa carga
            if !(a == 2 && x[0].abs() < 0.17) { q.ponto(x + v3(0., 0., 0.02), [0.9, 0.8, 0.15]); }
        }
        // gráfico da corrente
        for k in 1..self.corrente.len() {
            let p = |k: usize| v3(-0.6 + k as f64 * 0.005, 0.2 + 0.15 * self.corrente[k], 0.);
            q.linha(p(k - 1), p(k), v3(0.1, 0.7, 0.35));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let mx = self.corrente.iter().fold(0f64, |a, b| a.max(b.abs()));
        let t = self.teoria(self.f);
        let ciclos = self.corrente.len() as f64 / 60. / self.lento * self.f;
        let pronto = self.c.t > 12. * 2. * L_H / self.r && ciclos > 1.;
        vec![
            med("Corrente agora", self.c.r[1].i, "A"),
            if pronto { cmp("Corrente máxima (10 V / |Z|)", mx, t, 0.04 * t, "A") } else { med("Corrente máxima, ainda a assentar", mx, "A") },
            med("Frequência de ressonância 1/(2π√LC)", 1. / (2. * PI * (L_H * C_F).sqrt()), "Hz"),
            med("Tensão no condensador", self.c.r[3].v, "V"),
            cmp("Soma da energia de todas as peças", self.c.r.iter().map(|r| r.energia).sum(), 0., 1e-7, "J"),
        ]
    }
}

// ---------- 26: motor elétrico ----------
struct MotorDc {
    m: MotorEletrico,
    v: f64,
    lento: f64,
}
impl MotorDc {
    fn novo() -> Self { MotorDc { m: MotorEletrico::novo(12.), v: 12., lento: 10. } }
}
impl Cena for MotorDc {
    fn descricao(&self) -> String {
        let mut o = vec![cil_z(0.05, 0.9, "#aeb6bd", 0.7)];
        for _ in 0..3 { o.push(caixa(v3(0.3, 0.05, 0.28), "#8a5a34")); o.push(caixa(v3(0.08, 0.13, 0.3), "#c46a3a")); }
        o.push(caixa(v3(0.09, 0.32, 0.34), "#d8402a"));
        o.push(caixa(v3(0.09, 0.32, 0.34), "#2f6fd0"));
        o.push(cil_z(0.3, 0.04, "#d2a24c", 0.4));
        o.push(caixa(v3(0.03, 0.12, 0.045), "#3b4148"));
        desc(v3(1.7, 1.1, 2.1), v3(0., 0., 0.1), None, o, vec![comando("Tensão da pilha", 0., 24., 0.5, self.v, "V"), comando("Travão no veio", 0., 1., 0.01, self.m.carga, "N·m"), comando("Câmara lenta", 1., 50., 1., self.lento, "×")], "")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => { self.v = v; self.m.c.r[0].p = Peca::Fonte { dc: v, amp: 0., f: 0. }; }
            1 => self.m.carga = v,
            _ => self.lento = v,
        }
    }
    fn avancar(&mut self, dt: f64) {
        let n = (dt / self.lento / 5e-5).ceil();
        (0..n as usize).for_each(|_| { let _ = self.m.passo(dt / self.lento / n); });
    }
    fn quadro(&self, q: &mut Quadro) {
        let r = Quat::eixo(V3::Z, self.m.th);
        q.corpo(v3(0., 0., 0.2), r, true);
        for k in 0..3 {
            let a = Quat::eixo(V3::Z, self.m.th + k as f64 * 2. * PI / 3.);
            q.corpo(a.mat().v(v3(0.17, 0., 0.)), a, true);
            q.corpo(a.mat().v(v3(0.27, 0., 0.)), a, true);
        }
        q.corpo(v3(-0.62, 0., 0.), Quat::ID, true);
        q.corpo(v3(0.62, 0., 0.), Quat::ID, true);
        q.corpo(v3(0., 0., 0.95), r, true);
        q.corpo(v3(0., 0., 0.95) + r.mat().v(v3(0., 0.15, 0.)), r, true);
        // corrente nos fios da pilha
        let i = (self.m.corrente() / 15.).clamp(-1., 1.).abs();
        for (x, c) in [(-0.1, VERMELHO), (0.1, AZUL)] { q.linha(v3(x, -0.05, -0.75), v3(x * 3., -0.7, -0.75), ima(c) * (0.15 + i)); }
    }
    fn medidas(&self) -> Vec<Medida> {
        let m = &self.m;
        let w = ((self.v * m.k / 0.8 - m.carga) / (m.k * m.k / 0.8 + m.atrito)).max(0.);
        let entra = self.v * m.corrente();
        let mut r = vec![
            cmp("Rotação (U = R·I + K·ω)", m.w * 30. / PI, w * 30. / PI, (w * 30. / PI * 0.01).max(1.), "rpm"),
            med("Corrente", m.corrente(), "A"), med("Potência que sai da pilha", entra, "W"), med("Potência no veio", m.carga * m.w, "W"),
            med("Calor no fio", 0.8 * m.corrente().powi(2), "W"),
        ];
        if m.w > 1. && entra > 0. { r.push(med("Rendimento", m.carga * m.w / entra * 100., "%")); }
        r
    }
}

// ---------- 27: ímanes ----------
struct Imas {
    m: Mundo3,
    gira: f64,
    ang: f64,
    /// força entre os dois ímanes alinhados a 20 cm, medida na simulação
    alinhados: f64,
}
const MI: f64 = 9.;
const NB: i32 = 6;
impl Imas {
    /// Um íman que tu rodas, outro solto na mesa, e uma rede de bússolas.
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        let chao = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(chao, v3(5., 0.5, 5.)).atrito(0.12));
        let a = m.fixo(v3(0., 0.02, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(a, v3(0.05, 0.0125, 0.0125)).atrito(0.2));
        let b = m.solido(Forma3::caixa(0, v3(0.05, 0.0125, 0.0125)).atrito(0.2), 7500., v3(0.24, 0.0126, 0.06), Quat::eixo(V3::Y, 1.2), V3::ZERO, V3::ZERO);
        m.dominios.push(Box::new(Imanes { l: vec![Iman { corpo: a, m: V3::X * MI }, Iman { corpo: b, m: V3::X * MI }], campo: V3::ZERO }));
        let par = |corpo| Iman { corpo, m: V3::X * MI };
        let alinhados = forca_medida(Box::new(Imanes { l: vec![par(0), par(1)], campo: V3::ZERO }), 0.2);
        Imas { m, gira: 20., ang: 0., alinhados }
    }
}
impl Cena for Imas {
    fn descricao(&self) -> String {
        let mut o = vec![];
        for _ in 0..2 { o.push(caixa(v3(0.025, 0.0125, 0.0125), "#d8402a")); o.push(caixa(v3(0.025, 0.0125, 0.0125), "#2f6fd0")); }
        desc(v3(0.05, 0.62, 0.48), v3(0.06, 0., 0.03), Some(0.), o, vec![comando("Rodar o íman do meio", -180., 180., 5., self.gira, "°/s"), botao("Pôr o outro no sítio")], "")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 0 { self.gira = v } else { let g = self.gira; *self = Imas::novo(); self.gira = g; }
    }
    fn avancar(&mut self, dt: f64) {
        self.ang += self.gira.to_radians() * dt;
        self.m.q[7 + 3..7 + 7].copy_from_slice(&Quat::eixo(V3::Y, self.ang).0);
        for _ in 0..4 { let _ = self.m.passo_seguro(dt / 4., 0); }
    }
    fn quadro(&self, q: &mut Quadro) {
        let mo: Vec<(V3, V3)> = [1, 2].iter().map(|&b| (self.m.pos(b), self.m.quat(b).mat().col(0))).collect();
        for (k, b) in [1, 2].into_iter().enumerate() {
            for s in [1., -1.] { q.corpo(mo[k].0 + mo[k].1 * (0.025 * s), self.m.quat(b), true); }
        }
        // agulhas de bússola: apontam para onde o campo manda
        for i in -NB..=NB {
            for j in -NB..=NB {
                let x = v3(0.06 + i as f64 * 0.05, 0.004, 0.03 + j as f64 * 0.045);
                if mo.iter().any(|(p, _)| (*p - x).norma() < 0.065) { continue; }
                let b = mo.iter().fold(V3::ZERO, |s, (p, u)| s + campo_dipolo(*u * MI, x - *p));
                let n = v3(b[0], 0., b[2]);
                let n = n * (0.018 / n.norma().max(1e-12));
                q.linha(x, x + n, ima(VERMELHO));
                q.linha(x, x - n, v3(0.75, 0.78, 0.8));
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let d = (self.m.pos(2) - self.m.pos(1)).norma();
        vec![
            med("Distância entre os ímanes", d * 100., "cm"),
            med("Campo do íman do meio no outro", campo_dipolo(self.m.quat(1).mat().col(0) * MI, self.m.pos(2) - self.m.pos(1)).norma() * 1e3, "mT"),
            cmp("Força alinhados a 20 cm: 3µ₀m²/2πd⁴", self.alinhados, 3. * MU0 * MI * MI / (2. * PI * 0.2f64.powi(4)), 1e-5, "N"),
            med("Velocidade do íman solto", self.m.v[2].norma() * 100., "cm/s"),
        ]
    }
}

// ---------- 28: indução ----------
struct Bobina {
    s: Inducao,
    fechado: bool,
    e0: f64,
    ultimas: Vec<f64>,
}
impl Bobina {
    fn novo() -> Self { Self::com(5., true) }
    fn com(r: f64, fechado: bool) -> Self {
        let s = Inducao { m: 1.2, massa: 0.05, espiras: 400., raio: 0.02, resistencia: if fechado { r } else { 1e9 }, indutancia: 5e-3, mola: 12., z: 0.06, v: 0., i: 0., calor: 0. };
        Bobina { e0: s.energia(), s, fechado, ultimas: vec![] }
    }
}
impl Cena for Bobina {
    fn descricao(&self) -> String {
        let mut o = vec![format!("{{\"f\":\"cily\",\"r\":0.011,\"m\":0.012,\"cor\":\"#d8402a\",\"brilho\":0.4}}"), format!("{{\"f\":\"cily\",\"r\":0.011,\"m\":0.012,\"cor\":\"#2f6fd0\",\"brilho\":0.4}}")];
        o.push(geo(&Geo3::Esfera { c: V3::ZERO, r: 0.012 }, "#ffffff", 0.3).replace("\"brilho\"", "\"brilha\":true,\"brilho\""));
        o.push(caixa(v3(0.03, 0.004, 0.02), "#4b545e"));
        desc(v3(0.13, 0.06, 0.24), v3(0.02, 0.01, 0.), None, o, vec![interruptor("Circuito fechado", self.fechado), comando("Resistência", 1., 50., 1., 5., "Ω"), botao("Puxar o íman outra vez")], ",\"escuro\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => *self = Bobina::com(5., v > 0.),
            1 => *self = Bobina::com(v, true),
            _ => { let r = self.s.resistencia; *self = if self.fechado { Bobina::com(r, true) } else { Bobina::com(5., false) }; }
        }
    }
    fn avancar(&mut self, dt: f64) {
        // aberto não há corrente: só a mola
        if !self.fechado {
            let w = (self.s.mola / self.s.massa).sqrt();
            let (c, s) = (cos(w * dt), sen(w * dt));
            (self.s.z, self.s.v) = (self.s.z * c + self.s.v / w * s, self.s.v * c - self.s.z * w * s);
        } else {
            let n = (dt * self.s.resistencia / self.s.indutancia / 0.5).max(dt / 2e-4).ceil();
            (0..n as usize).for_each(|_| self.s.passo(dt / n));
        }
        self.ultimas.push(self.s.i);
        if self.ultimas.len() > 200 { self.ultimas.remove(0); }
    }
    fn quadro(&self, q: &mut Quadro) {
        let z = v3(0., self.s.z, 0.);
        q.corpo(z + v3(0., 0.012, 0.), Quat::ID, true);
        q.corpo(z - v3(0., 0.012, 0.), Quat::ID, true);
        q.corpo(v3(0.075, 0., 0.), Quat::ID, true);
        q.corpo(v3(0., 0.125, 0.), Quat::ID, true);
        let p = self.s.i * self.s.i * if self.fechado { self.s.resistencia } else { 0. };
        q.cor(v3(1., 1., 1.), 0.);
        q.cor(v3(1., 1., 1.), 0.);
        q.cor(v3(1., 0.7, 0.3) * (p * 40.).min(4.) + v3(0.02, 0.02, 0.02), 1.);
        q.cor(v3(1., 1., 1.), 0.);
        // enrolamento: a cor diz para que lado vai a corrente
        let k = (self.s.i / 0.12).clamp(-1., 1.);
        let c = v3(0.35 + 0.6 * k.max(0.), 0.2, 0.1 + 0.8 * (-k).max(0.));
        for n in 0..5 {
            for a in 0..24 {
                let p = |a: usize| { let t = a as f64 * PI / 12.; v3(0.02 * cos(t), -0.008 + 0.004 * n as f64, 0.02 * sen(t)) };
                q.linha(p(a), p(a + 1), c);
            }
        }
        for y in [-0.008, 0.008] { q.linha(v3(0.02, y, 0.), v3(0.065, y, 0.), if self.fechado { c } else { v3(0.08, 0.08, 0.08) }); }
        // mola
        let topo = z[1] + 0.024;
        let ponto = |i: usize| { let s = i as f64 / 60.; let t = s * 12. * PI; v3(0.005 * cos(t), topo + (0.121 - topo) * s, 0.005 * sen(t)) };
        (0..60).for_each(|i| q.linha(ponto(i), ponto(i + 1), v3(0.5, 0.52, 0.55)));
        for k in 1..self.ultimas.len() {
            let p = |k: usize| v3(-0.05 + k as f64 * 0.0007, -0.05 + self.ultimas[k] * 0.12, 0.03);
            q.linha(p(k - 1), p(k), v3(0.1, 0.7, 0.35));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        vec![
            med("Corrente na bobina", self.s.i * 1e3, "mA"),
            med("Energia do movimento e da mola", self.s.energia() * 1e3, "mJ"),
            med("Calor na lâmpada e no fio", self.s.calor * 1e3, "mJ"),
            cmp("Total (não pode mudar)", (self.s.energia() + self.s.calor) * 1e3, self.e0 * 1e3, 1e-6 * self.e0 * 1e3, "mJ"),
        ]
    }
}

// ---------- 29: central hidroelétrica ----------
struct Hidro {
    c: Central,
    vel: f64,
    gota: f64,
}
impl Hidro {
    fn novo() -> Self { Hidro { c: Central::nova(), vel: 1., gota: 0. } }
}
impl Cena for Hidro {
    fn descricao(&self) -> String {
        let mut o = vec![geo(&Geo3::Esfera { c: V3::ZERO, r: 0.22 }, "#ffffff", 0.3).replace("\"brilho\"", "\"brilha\":true,\"brilho\"")];
        o.push(caixa(v3(1.4, 0.5, 0.9), "#2f7fb0"));
        o.push(caixa(v3(0.08, 0.75, 1.0), "#8b8f94"));
        o.push(caixa(v3(1.6, 1.25, 1.0), "#6f6a5e"));
        o.push(format!("{{\"f\":\"capsula\",\"a\":[-1.125,0.99,0],\"b\":[1.125,-0.99,0],\"r\":0.09,\"cor\":\"#4b545e\",\"brilho\":0.5}}"));
        o.push(cil_z(0.42, 0.06, "#aeb6bd", 0.7));
        for _ in 0..12 { o.push(caixa(v3(0.03, 0.09, 0.1), "#d2a24c")); }
        o.push(cil_z(0.28, 0.24, "#3f7fb5", 0.4));
        o.push(cil_z(0.04, 0.5, "#c9ced4", 0.7));
        o.push(caixa(v3(0.05, 0.6, 0.05), "#4b545e"));
        let cm = vec![comando("Abertura da água", 0., 1., 0.01, self.c.abertura, ""), comando("Altura do lago", 5., 40., 0.5, self.c.altura, "m"), interruptor("Lâmpada ligada", true), comando("Tempo acelerado", 1., 10., 1., 1., "×")];
        desc(v3(1.6, 3.6, 10.6), v3(-0.5, 1.4, 0.), Some(0.), o, cm, ",\"pontos\":0.035")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => self.c.abertura = v,
            1 => self.c.altura = v,
            2 => self.c.ligada = v > 0.,
            _ => self.vel = v,
        }
    }
    fn avancar(&mut self, dt: f64) {
        self.c.passo(dt * self.vel);
        self.gota += dt * self.c.jato() * 0.12;
    }
    fn quadro(&self, q: &mut Quadro) {
        let c = &self.c;
        let branco = |q: &mut Quadro, n: usize| (0..n).for_each(|_| q.cor(v3(1., 1., 1.), 0.));
        q.corpo(v3(2.6, 1.4, 0.), Quat::ID, true);
        let l = incandescencia(c.t.max(300.), 2900.);
        q.cor(l * 1.5 + v3(0.03, 0.03, 0.03), 1.);
        // o nível desenhado sobe e desce com a altura escolhida, sem ser à escala
        q.corpo(v3(-3.2, 2.05 + 0.02 * c.altura, 0.), Quat::ID, true);
        q.corpo(v3(-1.75, 2.75, 0.), Quat::ID, true);
        q.corpo(v3(-3.35, 1.25, 0.), Quat::ID, true);
        q.corpo(v3(-0.625, 1.71, 0.), Quat::ID, true);
        let eixo = v3(1.05, 0.98, 0.);
        let r = Quat::eixo(V3::Z, c.th);
        q.corpo(eixo, r, true);
        for k in 0..12 {
            let a = Quat::eixo(V3::Z, c.th + k as f64 * PI / 6.);
            q.corpo(eixo + a.mat().v(v3(0., 0.47, 0.)), a, true);
        }
        q.corpo(eixo + v3(0., 0., -0.65), r, true);
        q.corpo(eixo + v3(0., 0., -0.3), r, true);
        q.corpo(v3(2.6, 0.6, 0.), Quat::ID, true);
        branco(q, 20);
        // jato a bater nas pás e a cair
        if c.q > 1e-6 {
            for k in 0..26 {
                let s = (k as f64 / 26. * 0.5 + self.gota).rem_euclid(0.5);
                q.ponto(v3(0.5 + s, 0.68 - 0.16 * s, 0.), [0.25, 0.55, 0.85]);
                let t = (k as f64 / 26. + self.gota * 0.7).rem_euclid(1.);
                q.ponto(v3(1.0 + 0.35 * t * if k % 2 == 0 { 1. } else { -0.6 }, 0.55 * (1. - t * t), 0.12 * ((k % 5) as f64 - 2.) * t), [0.25, 0.55, 0.85]);
            }
        }
        let fio = if c.i > 0.02 { v3(0.9, 0.65, 0.1) } else { v3(0.15, 0.15, 0.15) };
        q.linha(eixo + v3(0.25, 0.1, -0.65), v3(1.8, 0.35, -0.3), fio);
        q.linha(v3(1.8, 0.35, -0.3), v3(2.6, 1.18, 0.), fio);
    }
    fn medidas(&self) -> Vec<Medida> {
        let c = &self.c;
        let (e, s) = c.contas();
        let mut r = vec![
            med("Caudal", c.q * 1e3, "L/s"), med("Velocidade do jato", c.jato(), "m/s"), med("Rotação da turbina", c.w * 30. / PI, "rpm"),
            med("Temperatura do filamento", c.t, "K"), med("Potência na lâmpada", c.i * c.i * c.resistencia(), "W"), med("Energia que a água deu", e, "J"),
        ];
        if e > 1. {
            for (n, x) in DESTINOS.into_iter().zip(s) { r.push(med(n, x / e * 100., "%")); }
            r.push(cmp("Soma de todos os destinos", s.iter().sum::<f64>() / e * 100., 100., 1e-5, "%"));
        }
        r
    }
}

// ---------- 30: asa ----------
struct Asa {
    p: Perfil,
    g: f64,
    curva: f64,
    t: f64,
    campo: Vec<[f64; 3]>,
    fumo: Vec<[f64; 2]>,
}
const AW: usize = 480;
const AH: usize = 270;
const GW: usize = 121;
const GH: usize = 69;
const CEL: f64 = 3. / 120.;
impl Asa {
    fn novo(g: f64, curva: f64, t: f64) -> Self {
        let p = Perfil::novo(naca(curva, 0.4, t, 100), g.to_radians());
        let campo = (0..GW * GH).map(|k| {
            let x = Self::mundo((k % GW) as f64, (k / GW) as f64);
            let v = p.velocidade(x);
            [v[0], v[1], 1. - v[0] * v[0] - v[1] * v[1]]
        }).collect();
        // linhas de fumo largadas à esquerda, uma de cada vez
        let fumo = (0..26 * 90).map(|k| [-0.98 + (k / 26) as f64 * 0.0333, -0.8 + (k % 26) as f64 * 0.064]).collect();
        let mut a = Asa { p, g, curva, t, campo, fumo };
        (0..170).for_each(|_| a.avancar(1. / 60.));
        a
    }
    fn mundo(i: f64, j: f64) -> [f64; 2] { [-1. + i * CEL, -0.85 + j * CEL] }
    fn ler(&self, x: [f64; 2]) -> [f64; 3] {
        let (u, w) = (((x[0] + 1.) / CEL).clamp(0., GW as f64 - 1.001), ((x[1] + 0.85) / CEL).clamp(0., GH as f64 - 1.001));
        let (i, j) = (u as usize, w as usize);
        let (a, b) = (u - i as f64, w - j as f64);
        std::array::from_fn(|k| {
            let c = |i: usize, j: usize| self.campo[j * GW + i][k];
            (c(i, j) * (1. - a) + c(i + 1, j) * a) * (1. - b) + (c(i, j + 1) * (1. - a) + c(i + 1, j + 1) * a) * b
        })
    }
}
impl Cena for Asa {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Ângulo de ataque", -8., 14., 0.5, self.g, "°"), comando("Curvatura", 0., 0.08, 0.01, self.curva, ""), comando("Espessura", 0.05, 0.25, 0.01, self.t, "")], &format!(",\"campo\":[{AW},{AH}]"))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        let mut x = [self.g, self.curva, self.t];
        x[i] = v;
        *self = Asa::novo(x[0], x[1], x[2]);
    }
    fn avancar(&mut self, dt: f64) {
        let mut f = std::mem::take(&mut self.fumo);
        for (k, p) in f.iter_mut().enumerate() {
            let v = self.ler(*p);
            let m = [p[0] + 0.5 * dt * v[0], p[1] + 0.5 * dt * v[1]];
            let v = self.ler(m);
            *p = [p[0] + dt * v[0], p[1] + dt * v[1]];
            if p[0] > 1.98 { *p = [-0.98, -0.8 + (k % 26) as f64 * 0.064]; }
        }
        self.fumo = f;
    }
    fn quadro(&self, q: &mut Quadro) {
        let e = 3. / AW as f64;
        let mut im = vec![[0.; 3]; AW * AH];
        for j in 0..AH {
            for i in 0..AW {
                let x = [-1. + i as f64 * e, -0.84 + j as f64 * e];
                let c = self.ler(x)[2];
                // azul: puxa; vermelho: empurra
                let (a, b) = ((-c / 1.6).clamp(0., 1.), c.clamp(0., 1.));
                im[j * AW + i] = [0.05 + 0.75 * b, 0.06 + 0.12 * a + 0.05 * b, 0.08 + 0.85 * a];
            }
        }
        for p in &self.fumo {
            let (i, j) = (((p[0] + 1.) / e) as usize, ((p[1] + 0.84) / e) as usize);
            if i + 1 < AW && j < AH { for d in 0..2 { im[j * AW + i + d] = [0.85, 0.88, 0.9]; } }
        }
        for j in 0..AH {
            for i in 0..AW {
                if self.p.dentro([-1. + i as f64 * e, -0.84 + j as f64 * e]) { im[j * AW + i] = [0.32, 0.34, 0.37]; }
            }
        }
        for j in (0..AH).rev() { for i in 0..AW { q.pixel(im[j * AW + i]); } }
    }
    fn medidas(&self) -> Vec<Medida> {
        // asa de 10 m por 1,2 m a 60 m/s ao nível do mar
        let (inc, zero) = { let a = |g: f64| Perfil::novo(naca(self.curva, 0.4, self.t, 60), g).cl; let i = (a(0.05) - a(-0.05)) / 0.1; (i, -a(0.) / i) };
        let (cl, cd, _) = asa_finita(10., |_| 1.2, inc, self.g.to_radians() - zero);
        let q = 0.5 * 1.225 * 60. * 60. * 12.;
        vec![
            cmp("Coeficiente de sustentação, pela pressão e pela circulação", self.p.cl, self.p.cl_circulacao, 0.04 * self.p.cl.abs() + 0.01, ""),
            cmp("Sustentação ganha por radiano (teoria fina: 2π(1 + 0,77·esp.))", inc, 2. * PI * (1. + 0.77 * self.t), 0.35, ""),
            med("Asa de 10 m a 216 km/h: levanta", cl * q / 9.81, "kg"),
            med("E trava, só por ter pontas", cd * q, "N"),
        ]
    }
}

// ---------- 31: som ----------
struct Sino {
    b: Barra,
    mat: usize,
    onde: f64,
    alto: f64,
    y: f64,
    v: f64,
    t: f64,
    som: Vec<f32>,
    vez: u32,
    vb: f64,
}
const RB: f64 = 0.012;
const TAXA: f64 = 48000.;
impl Sino {
    fn novo() -> Self { Self::com(0, 0.25, 0.3, 0.2) }
    fn com(mat: usize, l: f64, onde: f64, alto: f64) -> Self {
        Sino { b: Barra { mat: SONOROS[mat], l, esp: 0.006, larg: 0.03 }, mat, onde, alto, y: alto, v: 0., t: 0., som: vec![], vez: 0, vb: 0. }
    }
    fn massa_bola() -> f64 { 7850. * 4. / 3. * PI * RB * RB * RB }
    /// Duração do choque de uma esfera de aço contra o material (Hertz).
    fn duracao(&self, v: f64) -> f64 {
        let e = 1. / (0.91 / 210e9 + 0.91 / self.b.mat.e);
        2.87 * (Self::massa_bola().powi(2) / (RB * e * e * v.max(0.01))).powf(0.2)
    }
}
impl Cena for Sino {
    fn descricao(&self) -> String {
        let cor = ["#9aa3ad", "#cfd6dc", "#9fd4cf", "#b07a45", "#d85a4a"][self.mat];
        let mut o: Vec<String> = (0..40).map(|_| caixa(v3(self.b.l / 80. + 0.0002, 0.003, 0.015), cor)).collect();
        o.push(geo(&Geo3::Esfera { c: V3::ZERO, r: RB }, "#c9ced4", 0.8));
        o.push(cil_z(0.004, 0.03, "#4b545e", 0.2));
        o.push(cil_z(0.004, 0.03, "#4b545e", 0.2));
        let cm = vec![
            botao("Largar a bola"), comando("Material: 0 aço, 1 alumínio, 2 vidro, 3 madeira, 4 plástico", 0., 4., 1., self.mat as f64, ""), comando("Comprimento da barra", 0.1, 0.5, 0.01, self.b.l, "m"),
            comando("Onde bate (0 = ponta, 0,5 = meio)", 0., 0.5, 0.02, self.onde, ""), comando("Altura da queda", 0.02, 0.4, 0.02, self.alto, "m"),
        ];
        desc(v3(0.12, 0.2, 0.55), v3(0., 0.04, 0.), Some(-0.012), o, cm, "")
    }
    fn versao(&self) -> u32 { self.mat as u32 * 1000 + (self.b.l * 100.) as u32 }
    fn som(&self) -> (u32, &[f32]) { (self.vez, &self.som) }
    fn mudar(&mut self, i: usize, v: f64) {
        let vez = self.vez;
        *self = match i {
            1 => Sino::com(v as usize, self.b.l, self.onde, self.alto),
            2 => Sino::com(self.mat, v, self.onde, self.alto),
            3 => Sino::com(self.mat, self.b.l, v, self.alto),
            4 => Sino::com(self.mat, self.b.l, self.onde, v),
            _ => Sino::com(self.mat, self.b.l, self.onde, self.alto),
        };
        self.vez = vez;
    }
    fn avancar(&mut self, dt: f64) {
        self.t += dt;
        if self.vb < 0. { return; }
        self.v -= 9.81 * dt;
        self.y += self.v * dt;
        if self.y < 0. && self.v < 0. {
            let vi = -self.v;
            (self.y, self.v) = (0., 0.45 * vi);
            if vi < 0.15 {
                // já não salta: fica a bola pousada fora do caminho
                (self.v, self.vb) = (0., -1.);
                return;
            }
            let novo = self.b.tocar(1.45 * Self::massa_bola() * vi, self.onde, self.duracao(vi), TAXA, 3.);
            // o que ainda soa junta-se à pancada nova
            let atraso = (self.t * TAXA) as usize;
            let resto = self.som.get(atraso..).unwrap_or(&[]).to_vec();
            self.som = novo;
            self.som.iter_mut().zip(resto).for_each(|(a, b)| *a += b);
            self.t = 0.;
            self.vez += 1;
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        // forma da vibração, muito aumentada e em câmara lenta
        let m = self.b.modos();
        let i = (self.t * TAXA) as usize;
        let forca = self.som.get(i..(i + 800).min(self.som.len())).unwrap_or(&[]).iter().fold(0f32, |a, b| a.max(b.abs())) as f64;
        let dobra = (forca * 0.12).min(0.012) * sen(self.t * 40.);
        for k in 0..40 {
            let u = (k as f64 + 0.5) / 40.;
            let y = m.first().map_or(0., |m| Barra::forma(m, u) * dobra);
            q.corpo(v3((u - 0.5) * self.b.l, y, 0.), Quat::ID, true);
        }
        q.corpo(v3((self.onde - 0.5) * self.b.l, self.y + RB + 0.003, 0.), Quat::ID, true);
        for s in [0.224, 0.776] { q.corpo(v3((s - 0.5) * self.b.l, -0.008, 0.), Quat::ID, true); }
    }
    fn medidas(&self) -> Vec<Medida> {
        let m = self.b.modos();
        let c = (self.b.mat.e / self.b.mat.densidade).sqrt() * self.b.esp / 12f64.sqrt() / (self.b.l * self.b.l) / (2. * PI);
        let mut r = vec![med("Tons que se ouvem", m.len() as f64, "")];
        if let Some(a) = m.first() {
            r.push(cmp("Tom mais grave (22,37·√(EI/ρA)/2πL²)", a.f, 22.3733 * c, 0.01 * a.f, "Hz"));
            if let Some(b) = m.get(1) { r.push(cmp("2.º tom a dividir pelo 1.º", b.f / a.f, 2.7565, 1e-3, "")); }
            r.push(med("O som cai para um décimo em", ln(10.) / a.cai, "s"));
        }
        r.push(med("Duração do choque (Hertz)", self.duracao((2. * 9.81 * self.alto).sqrt()) * 1e6, "µs"));
        r
    }
}

// ---------- 32: hidrogénio ----------
struct Atomo {
    o: Orbital,
    p: Vec<(V3, bool)>,
    s: Sorte,
    soma: [f64; 2],
}
const PONTOS: usize = 2400;
impl Atomo {
    fn novo(n: usize, l: usize, m: i32) -> Self {
        let l = l.min(n - 1);
        Atomo { o: Orbital::novo(n, l, m.clamp(-(l as i32), l as i32)), p: vec![], s: Sorte(77), soma: [0.; 2] }
    }
}
impl Cena for Atomo {
    fn descricao(&self) -> String {
        let cm = vec![comando("n: camada", 1., 4., 1., self.o.n as f64, ""), comando("l: forma (até n − 1)", 0., 3., 1., self.o.l as f64, ""), comando("m: orientação (de −l a l)", -3., 3., 1., self.o.m as f64, "")];
        desc(v3(1., 0.9, 2.4), V3::ZERO, None, vec![geo(&Geo3::Esfera { c: V3::ZERO, r: 0.012 }, "#ffd070", 0.3)], cm, ",\"escuro\":true,\"pontos\":0.0085")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        let mut x = [self.o.n as i32, self.o.l as i32, self.o.m];
        x[i] = v as i32;
        *self = Atomo::novo(x[0] as usize, x[1] as usize, x[2]);
    }
    fn avancar(&mut self, _dt: f64) {
        // cada medição dá um ponto; a nuvem é só o conjunto delas
        for _ in 0..24 {
            let x = self.o.medir(&mut self.s);
            self.soma[0] += x.0.norma();
            self.soma[1] += 1.;
            if self.p.len() < PONTOS { self.p.push(x) } else { let k = self.soma[1] as usize % PONTOS; self.p[k] = x; }
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(V3::ZERO, Quat::ID, true);
        let e = 0.55 / self.o.raio_medio();
        for (x, s) in &self.p { q.ponto(*x * e, if *s { [0.95, 0.45, 0.12] } else { [0.15, 0.5, 0.95] }); }
    }
    fn medidas(&self) -> Vec<Medida> {
        let n = self.o.n as f64;
        let r = (3. * n * n - (self.o.l * (self.o.l + 1)) as f64) / 2. * 0.0529177;
        let medio = self.soma[0] / self.soma[1].max(1.) * 0.0529177;
        let mut v = vec![
            cmp("Energia do eletrão (−13,6 eV / n²)", self.o.energia, -13.5983 / n / n, 2e-3, "eV"),
            cmp("Distância média ao núcleo, medida ponto a ponto", medio, r, r * 2.5 / self.soma[1].max(1.).sqrt(), "nm"),
        ];
        if self.o.n > 2 {
            let nm = HC / (self.o.energia + 13.5983 / 4.);
            v.push(cmp("Cor da luz ao cair para n = 2", nm, if self.o.n == 3 { 656.47 } else { 486.27 }, 0.5, "nm"));
        }
        v.push(med("Medições feitas", self.soma[1], ""));
        v
    }
}

// ---------- 33: radioatividade ----------
struct Decai {
    r: Radioativo,
    t: [f64; 2],
    vel: f64,
    hist: Vec<(f64, f64, f64)>,
}
const ND: usize = 60;
const DW: usize = 520;
const DH: usize = 260;
impl Decai {
    fn novo() -> Self { Self::com(5., 12.) }
    fn com(a: f64, b: f64) -> Self { Decai { r: Radioativo::novo(ND * ND, vec![a, b, f64::INFINITY], 3), t: [a, b], vel: 1., hist: vec![] } }
}
impl Cena for Decai {
    fn descricao(&self) -> String {
        desc(V3::ZERO, V3::ZERO, None, vec![], vec![comando("Meia-vida do pai (laranja)", 1., 20., 0.5, self.t[0], "s"), comando("Meia-vida do filho (azul)", 1., 40., 0.5, self.t[1], "s"), botao("Recomeçar")], &format!(",\"campo\":[{DW},{DH}]"))
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i < 2 { self.t[i] = v; }
        *self = Decai::com(self.t[0], self.t[1]);
    }
    fn avancar(&mut self, dt: f64) {
        self.r.passo(dt * self.vel);
        let n = (ND * ND) as f64;
        self.hist.push((self.r.t, self.r.quantos(0) as f64 / n, self.r.quantos(1) as f64 / n));
    }
    fn quadro(&self, q: &mut Quadro) {
        let cores = [[0.9, 0.4, 0.05], [0.08, 0.35, 0.85], [0.1, 0.11, 0.12]];
        let mut im = vec![[0.012; 3]; DW * DH];
        for (k, c) in self.r.nucleo.iter().enumerate() {
            let (x, y) = (10 + k % ND * 4, 10 + k / ND * 4);
            for a in 0..3 { for b in 0..3 { im[(y + a) * DW + x + b] = cores[*c as usize]; } }
        }
        // gráfico: pontos medidos e, por cima, a curva da teoria
        let (x0, y0, w, h) = (275usize, 14usize, 230., 226.);
        for i in 0..230 { im[(DH - 1 - y0) * DW + x0 + i] = [0.3; 3]; }
        for j in 0..226 { im[(y0 + j) * DW + x0] = [0.3; 3]; }
        let tm = (6. * self.t[0]).max(self.r.t);
        let mut por = |t: f64, f: f64, c: [f64; 3]| {
            let (x, y) = (x0 + (t / tm * (w - 1.)) as usize, DH - 1 - y0 - (f * (h - 1.)) as usize);
            im[y * DW + x] = c;
            im[(y - 1) * DW + x] = c;
        };
        for p in &self.hist { por(p.0, p.1, cores[0]); por(p.0, p.2, cores[1]); }
        let mut e = Radioativo::novo(0, self.r.meia_vida.clone(), 1);
        for i in 0..230 {
            e.t = tm * i as f64 / 230.;
            let (a, b) = e.exato();
            if i % 6 < 3 { por(e.t, a, [0.9; 3]); por(e.t, b, [0.9; 3]); }
        }
        im.into_iter().for_each(|p| q.pixel(p));
    }
    fn medidas(&self) -> Vec<Medida> {
        let n = (ND * ND) as f64;
        let (a, b) = self.r.exato();
        // o acaso pode desviar uns 4 desvios-padrão
        let tol = |p: f64| 4. * (n * p * (1. - p)).sqrt() + 1.;
        vec![
            med("Tempo", self.r.t, "s"),
            cmp("Núcleos pai que restam", self.r.quantos(0) as f64, n * a, tol(a), ""),
            cmp("Núcleos filho", self.r.quantos(1) as f64, n * b, tol(b), ""),
            med("Decaimentos", self.r.decaimentos as f64, ""),
        ]
    }
}
