//! Cenas de mecânica: corpos rígidos, motor, choques, fratura e deformáveis.
use crate::*;
use fisica::campos::Gravitacao;
use fisica::colisao3::*;
use fisica::d3::*;
use fisica::deformavel::Solido;
use fisica::fratura::*;
use fisica::motor::*;
use fisica::motor3::Motor43;
use fisica::ode::dp5;
use fisica::{Modo, FIXO};

pub fn criar(id: u32) -> Option<Box<dyn Cena>> {
    Some(match id {
        0 => Box::new(Motor::novo()),
        1 => Box::new(Dzhanibekov::novo()),
        2 => Box::new(Piao::novo()),
        3 => Box::new(Biela::novo()),
        4 => Box::new(Conica::novo()),
        5 => Box::new(Atrito::novo(0.3)),
        6 => Box::new(Rampa::novo(0.2)),
        7 => Box::new(Bolas::novo()),
        8 => Box::new(Monte::novo()),
        9 => Box::new(Vidro::novo(15., [0.2, 0.15])),
        10 => Box::new(Barra::novo()),
        11 => Box::new(Orbita::novo(0.5)),
        _ => return None,
    })
}
const ACO: &str = "#9aa3ad";
const LARANJA: &str = "#e8622c";
const AZUL: &str = "#3f7fb5";
const OCRE: &str = "#d2a24c";

fn corpos3(m: &Mundo3, lista: impl Iterator<Item = usize>, q: &mut Quadro) { lista.for_each(|b| q.corpo(m.pos(b), m.quat(b), true)); }

// ---------- 0: motor de 4 cilindros ----------
struct Motor {
    m: Motor43,
    tremor: f64,
    lento: f64,
    t: f64,
}
const ZC: [f64; 4] = [-0.15, -0.05, 0.05, 0.15];
const Q90: f64 = std::f64::consts::FRAC_PI_2;
impl Motor {
    fn novo() -> Motor { Motor::com(false) }
    fn com(solto: bool) -> Motor {
        let mut m = Motor43::novo(Modo::Preciso, 1500., solto);
        m.gas().borboleta = 0.35;
        m.carga = 40.;
        Motor { m, tremor: 20., lento: 20., t: 0. }
    }
}
impl Cena for Motor {
    fn descricao(&self) -> String {
        let c = &self.m.cfg;
        let mut o = vec![];
        // veio, volante e os 4 moentes com os seus braços
        o.push(cil_z(0.024, 0.235, ACO, 0.6));
        o.push(cil_z(0.12, 0.012, "#5b636c", 0.4));
        for _ in 0..4 {
            o.push(cil_z(0.022, 0.018, "#c9ced4", 0.8));
            o.push(caixa(v3(0.026, 0.055, 0.008), "#7c858f"));
            o.push(caixa(v3(0.026, 0.055, 0.008), "#7c858f"));
        }
        for _ in 0..4 {
            o.push(caixa(v3(0.011, c.l / 2. - 0.012, 0.009), OCRE));
            o.push(cil_z(0.032, 0.012, OCRE, 0.4));
            o.push(format!("{{\"f\":\"cily\",\"r\":{:.4},\"m\":0.026,\"cor\":\"#c4cad1\",\"brilho\":0.7}}", c.d / 2. - 0.001));
            // gás: um disco de altura variável
            o.push(format!("{{\"f\":\"cily\",\"r\":{:.4},\"m\":0.5,\"cor\":\"#ffffff\",\"brilho\":0,\"brilha\":true}}", c.d / 2. - 0.002));
            for _ in 0..2 {
                o.push("{\"f\":\"cily\",\"r\":0.016,\"m\":0.0025,\"cor\":\"#d8dde2\",\"brilho\":0.8}".into());
                o.push("{\"f\":\"cily\",\"r\":0.0035,\"m\":0.045,\"cor\":\"#d8dde2\",\"brilho\":0.8}".into());
            }
        }
        // bloco em corte: só a parede de trás de cada cilindro
        for _ in 0..5 {
            o.push(caixa(v3(0.052, 0.075, 0.0025), "#39414a"));
        }
        o.push(caixa(v3(0.003, 0.075, 0.2), "#39414a"));
        let cm = vec![
            comando("Borboleta (acelerador)", 0.02, 1., 0.01, 0.35, ""), comando("Carga no veio", 0., 160., 1., 40., "N·m"),
            comando("Câmara lenta", 1., 60., 1., 20., "×"), interruptor("Faísca", true), interruptor("Motor de arranque", false),
            interruptor("Motor solto em apoios de borracha", self.m.bloco != FIXO), comando("Aumentar o tremor no desenho", 1., 100., 1., self.tremor, "×"),
        ];
        desc(v3(0.62, 0.32, 0.5), v3(0., 0.1, 0.), None, o, cm, "")
    }
    fn avancar(&mut self, dt: f64) {
        self.t += dt / self.lento;
        let _ = self.m.avancar(dt / self.lento, 0.012);
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => self.m.gas().borboleta = v,
            1 => self.m.carga = v,
            2 => self.lento = v,
            3 => self.m.gas().ignicao = v > 0.,
            4 => self.m.arranque = v > 0.,
            5 => {
                let (b, c, l, t) = (self.m.gas().borboleta, self.m.carga, self.lento, self.tremor);
                *self = Motor::com(v > 0.);
                self.m.gas().borboleta = b;
                (self.m.carga, self.lento, self.tremor) = (c, l, t);
            }
            _ => self.tremor = v,
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let (m, c) = (&self.m.m, &self.m.cfg);
        // tudo se desenha visto do bloco; no fim junta-se o tremor dele
        let (xb, rb) = if self.m.bloco == FIXO { (V3::ZERO, Quat::ID) } else { (m.pos(self.m.bloco), m.quat(self.m.bloco)) };
        let p = |b: usize| { let x = rb.mat().tv(m.pos(b) - xb); v3(x[0], x[1], 0.) };
        let th = self.m.angulo();
        let rz = Quat::eixo(V3::Z, th);
        let r = rz.mat();
        let cor = |q: &mut Quadro| q.cores.extend([1., 1., 1., 0.]);
        q.corpo(V3::ZERO, rz, true);
        q.corpo(v3(0., 0., -0.24), rz, true);
        for i in 0..4 {
            let z = v3(0., 0., ZC[i]);
            q.corpo(r.v(v3(0., LADO[i] * c.r, 0.)) + z, rz, true);
            for s in [-1., 1.] {
                q.corpo(r.v(v3(0., LADO[i] * c.r * 0.35, 0.)) + z + v3(0., 0., s * 0.024), rz, true);
            }
        }
        (0..14).for_each(|_| cor(q));
        let gas = self.m.gas_ref();
        let teto = c.l + c.r + c.cilindrada() / c.area() / (c.taxa - 1.);
        for i in 0..4 {
            let z = v3(0., 0., ZC[i]);
            let pist = p(self.m.pistao[i]);
            let pe = r.v(v3(0., LADO[i] * c.r, 0.));
            let d = pist - pe;
            q.corpo((pist + pe) * 0.5 + z, Quat::eixo(V3::Z, atan2(-d[0], d[1])), true);
            q.corpo(pe + z, Quat::ID, true);
            q.corpo(pist + z - v3(0., 0.012, 0.), Quat::ID, true);
            (0..3).for_each(|_| cor(q));
            // a altura do gás vai no campo «visível»: o desenho estica o disco
            let topo = pist[1] + 0.014;
            q.corpos.extend([0., (topo + teto + 0.014) as f32 / 2., ZC[i] as f32, (teto + 0.014 - topo).max(0.001) as f32, 0., 0., 0., 1.]);
            let t = gas.y[3 * i + 1];
            let k = ((gas.p[i] / 1e5).ln() / 4.2).clamp(0.02, 1.);
            let quente = if t > 750. { fisica::otica::incandescencia(t, 2300.) } else { V3::ZERO };
            let brilho = quente * 0.9 + v3(0.02, 0.05, 0.09) * if t > 1100. { 0.2 } else { 1. + 3. * k };
            q.cor(v3(brilho[0].min(3.), brilho[1].min(3.), brilho[2].min(3.)), 1.);
            let g = ciclo(th, i);
            for (x, j, max) in [(-0.021, c.adm, 0.0095), (0.021, c.esc, 0.0085)] {
                let e = elevacao(g, j, max);
                q.corpo(v3(x, teto + 0.011 - e, ZC[i]), Quat::ID, true);
                q.corpo(v3(x, teto + 0.058 - e, ZC[i]), Quat::ID, true);
                cor(q);
                cor(q);
            }
        }
        let meio = teto - 0.055;
        for k in 0..5 {
            q.corpo(v3(-0.0, meio, -0.2 + 0.1 * k as f64), Quat::ID, k == 0);
            cor(q);
        }
        q.corpo(v3(-0.0475, meio, 0.), Quat::ID, true);
        cor(q);
        let gira = rb.vet() * (2. * self.tremor);
        if self.m.bloco != FIXO {
            let (g, x) = (Quat::eixo(if gira.norma() > 1e-12 { gira } else { V3::Z }, gira.norma().min(0.5)), xb * self.tremor);
            for c in q.corpos.chunks_exact_mut(8) {
                let f = |k: usize| c[k] as f64;
                let p = g.mat().v(v3(f(0), f(1), f(2))) + x;
                let r = g.vezes(Quat([f(7), f(4), f(5), f(6)])).0;
                (0..3).for_each(|k| c[k] = p[k] as f32);
                (0..4).for_each(|k| c[[7, 4, 5, 6][k]] = r[k] as f32);
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let g = self.m.gas_ref();
        let pm = (0..4).map(|i| g.mem[i].p_max).fold(0., f64::max) / 1e5;
        // calor libertado = perdido nas paredes + trabalho + saída + o que ficou no gás
        vec![
            med("Rotação", self.m.rpm(), "rpm"),
            med("Binário do gás (média do ciclo)", self.m.binario_indicado, "N·m"),
            med("Potência do gás", self.m.binario_indicado * self.m.omega() / 1000., "kW"),
            med("Pressão máxima no cilindro", pm, "bar"),
            med("O bloco mexe-se", if self.m.bloco == FIXO { 0. } else { self.m.m.quat(self.m.bloco).vet().norma() * 2. * 0.25 * 1e3 }, "mm"),
            cmp("Folga das juntas", self.m.m.erro_juntas() * 1e9, 0., 1., "nm"),
        ]
    }
}

// ---------- 1: Dzhanibekov ----------
struct Dzhanibekov {
    m: Mundo3,
    e0: f64,
    l0: V3,
    ant: f64,
    viradas: Vec<f64>,
}
impl Dzhanibekov {
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        m.corpo(1., M3::diag(1., 2., 3.), V3::ZERO, Quat::ID, V3::ZERO, v3(0.01, 10., 0.01));
        Dzhanibekov { e0: m.energia(), l0: m.momento_angular(), m, ant: 1., viradas: vec![] }
    }
}
impl Cena for Dzhanibekov {
    fn descricao(&self) -> String {
        let o = vec![cil_z(0.07, 0.5, ACO, 0.7), caixa(v3(0.42, 0.06, 0.06), LARANJA), caixa(v3(0.05, 0.28, 0.05), AZUL)];
        desc(v3(1.1, 0.7, 1.7), V3::ZERO, None, o, vec![], "")
    }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..16 {
            let _ = self.m.passo(dt / 16.);
            let w = self.m.omega(0)[1];
            if w * self.ant < 0. {
                self.viradas.push(self.m.t);
            }
            self.ant = w;
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        // o eixo do meio (y do corpo) é o cabo: desenha-se ao alto
        let b = self.m.quat(0);
        q.corpo(V3::ZERO, b.vezes(Quat::eixo(V3::X, Q90)), true);
        q.corpo(b.mat().v(v3(0., 0.5, 0.)), b, true);
        q.corpo(b.mat().v(v3(0., -0.3, 0.)), b.vezes(Quat::eixo(V3::X, Q90)), true);
    }
    fn medidas(&self) -> Vec<Medida> {
        let mut r = vec![
            cmp("Energia: desvio relativo", self.m.energia() / self.e0 - 1., 0., 1e-10, ""),
            cmp("Momento angular: desvio relativo", (self.m.momento_angular() - self.l0).norma() / self.l0.norma(), 0., 1e-10, ""),
            med("Viradas completas", self.viradas.len() as f64, ""),
        ];
        if let [.., a, b] = self.viradas[..] {
            r.push(cmp("Tempo entre viradas", b - a, 2.753084, 0.002, "s"));
        }
        r
    }
}

// ---------- 2: pião pesado ----------
struct Piao {
    m: Mundo3,
    y: [f64; 7],
    lento: f64,
    e0: f64,
    rasto: Vec<V3>,
}
const PI_I: [f64; 3] = [0.234375, 0.46875, 0.234375];
impl Piao {
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        let w0 = v3(0., 150., -4.61538);
        // eixo de simetria deitado, gravidade para baixo: rodado para y ser a vertical do ecrã
        m.gravidade = v3(0., 0., -9.81);
        let b = m.corpo(15., M3::diag(PI_I[0], PI_I[1], PI_I[2]), V3::Y, Quat::ID, w0.cruz(V3::Y), w0);
        m.junta(Junta3::Rotula { a: b, ra: -V3::Y, b: FIXO, rb: V3::ZERO });
        m.preparar();
        Piao { e0: m.energia(), m, y: [1., 0., 0., 0., w0[0], w0[1], w0[2]], lento: 4., rasto: vec![] }
    }
    fn exato(&self) -> V3 { Quat::de(&self.y).unit().mat().v(V3::Y) }
}
fn deitar() -> Quat { Quat::eixo(V3::X, -Q90) }
impl Cena for Piao {
    fn descricao(&self) -> String {
        let o = vec![
            "{\"f\":\"cily\",\"r\":0.25,\"m\":0.05,\"cor\":\"#e8622c\",\"brilho\":0.5}".into(), caixa(v3(0.26, 0.052, 0.02), "#fff3e6"),
            "{\"f\":\"cily\",\"r\":0.018,\"m\":0.62,\"cor\":\"#c9ced4\",\"brilho\":0.8}".into(),
            "{\"f\":\"cily\",\"r\":0.03,\"m\":0.65,\"cor\":\"#4b545e\",\"brilho\":0.3}".into(),
        ];
        desc(v3(1.8, 1.3, 2.6), v3(0., -0.15, 0.), Some(-1.3), o, vec![comando("Câmara lenta", 1., 20., 1., 4., "×")], "")
    }
    fn mudar(&mut self, _: usize, v: f64) { self.lento = v; }
    fn avancar(&mut self, dt: f64) {
        let h = dt / self.lento;
        let n = (h * 2000.).ceil().max(1.);
        for _ in 0..n as usize {
            let _ = self.m.passo(h / n);
        }
        let i = M3::diag(PI_I[0], PI_I[1], PI_I[2]);
        let ip = i + (M3::ID - M3::externo(V3::Y, V3::Y)) * 15.;
        let inv = ip.inv();
        let _ = dp5(|_, y, d| {
            let (q, w) = (Quat::de(y), V3::de(&y[4..]));
            let dq = q.vezes(Quat([0., w[0], w[1], w[2]]));
            let t = ip.v(w).cruz(w) + V3::Y.cruz(q.unit().mat().tv(v3(0., 0., -9.81)) * 15.);
            (0..4).for_each(|k| d[k] = 0.5 * dq.0[k]);
            d[4..].copy_from_slice(&inv.v(t).0);
        }, 0., h, &mut self.y, 1e-11, 1e-12);
        self.rasto.push(deitar().mat().v(self.m.pos(0)));
        if self.rasto.len() > 400 {
            self.rasto.remove(0);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let g = deitar();
        let b = g.vezes(self.m.quat(0));
        let x = g.mat().v(self.m.pos(0));
        q.corpo(x, b, true);
        q.corpo(x, b, true);
        q.corpo(x * 0.62, b, true);
        q.corpo(v3(0., -0.65, 0.), Quat::ID, true);
        for w in self.rasto.windows(2) {
            q.linha(w[0], w[1], v3(0.9, 0.5, 0.2));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        vec![
            med("Tempo simulado", self.m.t, "s"),
            cmp("Distância à solução de referência", (self.m.pos(0) - self.exato()).norma() * 1000., 0., 5. + 3. * self.m.t, "mm"),
            cmp("Energia: desvio relativo", self.m.energia() / self.e0 - 1., 0., 1e-4, ""),
            cmp("Folga da ponta", self.m.erro_juntas() * 1e9, 0., 1., "nm"),
        ]
    }
}

// ---------- 3: biela-manivela espacial ----------
struct Biela {
    m: Mundo3,
    e0: f64,
    max: f64,
}
impl Biela {
    fn novo() -> Self {
        let (pa, pb, pc) = (v3(0., 0.1, 0.12), v3(0., 0.1, 0.2), v3(0.2, 0., 0.));
        let ex = (pc - pb).unit();
        let ez = (pb - ex * pb.dot(ex)).unit();
        let r = M3::colunas(ex, ez.cruz(ex), ez);
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = v3(0., 0., -9.81);
        let man = m.corpo(0.12, M3::diag(1e-4, 1e-4, 1e-5), pa + v3(0., 0., 0.04), Quat::ID, v3(0., -0.24, 0.), v3(6., 0., 0.));
        let bie = m.corpo(0.5, M3::diag(4e-4, 4e-3, 4e-3), (pb + pc) * 0.5, Quat::de_mat(&r), v3(0.12, -0.24, 0.), r.tv(v3(1.92, -0.96, 0.48)));
        let cur = m.corpo(2., M3::diag(1e-4, 1e-4, 1e-4), pc, Quat::ID, v3(0.24, 0., 0.), V3::ZERO);
        m.revoluta(man, FIXO, pa, V3::X);
        m.rotula(man, bie, pb);
        m.prismatica(cur, FIXO, pc, V3::X);
        m.cardan(cur, V3::Z, bie, ex.cruz(V3::Z).unit(), pc);
        m.preparar();
        Biela { e0: m.energia(), m, max: 0. }
    }
}
impl Cena for Biela {
    fn descricao(&self) -> String {
        let g = |r| geo(&Geo3::Esfera { c: V3::ZERO, r }, "#c9ced4", 0.8);
        let o = vec![caixa(v3(0.008, 0.01, 0.045), AZUL), caixa(v3(0.147, 0.006, 0.006), OCRE), caixa(v3(0.022, 0.018, 0.018), LARANJA), caixa(v3(0.2, 0.004, 0.004), "#5b636c"), g(0.012), g(0.012), caixa(v3(0.03, 0.012, 0.012), "#5b636c")];
        desc(v3(0.42, 0.34, 0.36), v3(0.12, 0.08, -0.05), Some(-0.08), o, vec![], "")
    }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..32 {
            let _ = self.m.passo(dt / 32.);
            self.max = self.max.max((self.m.energia() - self.e0).abs());
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let g = deitar();
        let gm = g.mat();
        for b in 0..3 {
            q.corpo(gm.v(self.m.pos(b)), g.vezes(self.m.quat(b)), true);
        }
        q.corpo(gm.v(v3(0.2, 0., 0.)), g, true);
        q.corpo(gm.v(self.m.pos(0) + self.m.quat(0).mat().v(v3(0., 0., 0.04))), g, true);
        q.corpo(gm.v(self.m.pos(2)), g, true);
        q.corpo(gm.v(v3(-0.03, 0.1, 0.12)), g, true);
    }
    fn medidas(&self) -> Vec<Medida> {
        let p = Poses::de(&self.m.q);
        let (a, b) = (p.ponto(0, v3(0., 0., 0.04)), p.pos(2));
        vec![
            cmp("Comprimento da biela", (a - b).norma(), 0.3, 1e-10, "m"),
            cmp("Folga máxima das juntas", self.m.erro_juntas() * 1e9, 0., 1., "nm"),
            cmp("Pior erro de energia", self.max * 1000., 0., 0.05, "mJ"),
            med("Velocidade da manivela", self.m.omega(0)[0], "rad/s"),
        ]
    }
}

// ---------- 4: engrenagem cónica ----------
struct Conica {
    m: Mundo3,
    alvo: f64,
}
impl Conica {
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        let c = m.corpo(10., M3::diag(1., 1.2, 1.4), V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO);
        let a = m.corpo(1., M3::diag(0.02, 0.01, 0.01), v3(-0.2, 0., 0.), Quat::ID, V3::ZERO, V3::ZERO);
        let b = m.corpo(1., M3::diag(0.02, 0.04, 0.02), v3(0., 0.2, 0.), Quat::ID, V3::ZERO, V3::ZERO);
        let e1 = m.revoluta(a, c, v3(-0.2, 0., 0.), V3::X);
        let e2 = m.revoluta(b, c, v3(0., 0.2, 0.), V3::Y);
        m.engrenar(e1, 0.05, e2, 0.1);
        m.atuador(Atuador3::Rotacao { e: e1, vel: 8., min: -1., max: 1. });
        Conica { m, alvo: 8. }
    }
}
/// Roda cónica com `n` dentes ao longo de +y: raio `r`, afunila para `y` negativo.
fn roda(r: f64, meia: f64, n: usize) -> Vec<Convexo> {
    let tronco = |r0: f64, r1: f64, a0: f64, a1: f64, k: usize| {
        let mut v = vec![];
        for (y, r) in [(-meia, r0), (meia, r1)] {
            v.extend((0..k).map(|i| { let a = a0 + (a1 - a0) * i as f64 / (k - 1) as f64; v3(r * cos(a), y, r * sen(a)) }));
        }
        v
    };
    let k = 24;
    let v = tronco(r * 0.62, r * 0.9, 0., 2. * PI * (k - 1) as f64 / k as f64, k);
    let mut f: Vec<Vec<usize>> = vec![(0..k).collect(), (k..2 * k).rev().collect()];
    f.extend((0..k).map(|i| vec![i, k + i, k + (i + 1) % k, (i + 1) % k]));
    let mut o = vec![Convexo::novo(v, f)];
    for d in 0..n {
        let a = 2. * PI * d as f64 / n as f64;
        let l = PI / n as f64 * 0.5;
        let p = |r: f64, y: f64, da: f64| v3(r * cos(a + da), y, r * sen(a + da));
        let v = vec![
            p(r * 0.6, -meia, -l), p(r * 0.6, -meia, l), p(r * 0.74, -meia, l * 0.6), p(r * 0.74, -meia, -l * 0.6),
            p(r * 0.86, meia, -l), p(r * 0.86, meia, l), p(r * 1.06, meia, l * 0.6), p(r * 1.06, meia, -l * 0.6),
        ];
        o.push(Convexo::novo(v, vec![vec![0, 1, 2, 3], vec![7, 6, 5, 4], vec![0, 4, 5, 1], vec![1, 5, 6, 2], vec![2, 6, 7, 3], vec![3, 7, 4, 0]]));
    }
    o
}
impl Cena for Conica {
    fn descricao(&self) -> String {
        let junta = |c: Vec<Convexo>, cor: &str| {
            let (mut v, mut f) = (vec![], vec![]);
            for x in c {
                let b = v.len();
                v.extend(x.v.iter().map(|p| v3j(*p)));
                f.extend(x.faces.iter().map(|f| format!("{:?}", f.iter().map(|i| i + b).collect::<Vec<_>>())));
            }
            format!("{{\"f\":\"malha\",\"v\":[{}],\"i\":[{}],\"cor\":\"{cor}\",\"brilho\":0.6}}", v.join(","), f.join(","))
        };
        let e = |c: &str| format!("{{\"f\":\"cily\",\"r\":0.012,\"m\":0.11,\"cor\":\"{c}\",\"brilho\":0.7}}");
        let o = vec![
            junta(roda(0.05, 0.022, 12), LARANJA), junta(roda(0.1, 0.013, 24), OCRE), e(ACO), e(ACO),
            caixa(v3(0.006, 0.16, 0.13), "#39414a"), caixa(v3(0.16, 0.006, 0.13), "#39414a"), caixa(v3(0.17, 0.16, 0.004), "#39414a"),
        ];
        desc(v3(0.42, 0.22, 0.75), v3(-0.02, 0.04, 0.), None, o, vec![comando("Velocidade do motor", -30., 30., 1., 8., "rad/s")], "")
    }
    fn mudar(&mut self, _: usize, x: f64) {
        self.alvo = x;
        if let Atuador3::Rotacao { vel, .. } = &mut self.m.atuadores[0] {
            *vel = x;
        }
    }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..8 {
            let _ = self.m.passo(dt / 8.);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let p = Poses::de(&self.m.q);
        let (qa, qb, qc) = (self.m.quat(1), self.m.quat(2), self.m.quat(0));
        let deita = Quat::eixo(V3::Z, Q90);
        // meio dente de avanço para os dentes encaixarem
        q.corpo(p.ponto(0, v3(-0.088, 0., 0.)), qa.vezes(deita).vezes(Quat::eixo(V3::Y, PI / 12.)), true);
        q.corpo(p.ponto(0, v3(0., 0.044, 0.)), qb, true);
        q.corpo(p.ponto(0, v3(-0.17, 0., 0.)), qa.vezes(deita), true);
        q.corpo(p.ponto(0, v3(0., 0.13, 0.)), qb, true);
        q.corpo(p.ponto(0, v3(-0.2, 0.0, 0.)), qc, true);
        q.corpo(p.ponto(0, v3(0., 0.2, 0.)), qc, true);
        q.corpo(p.ponto(0, v3(-0.03, 0.04, -0.13)), qc, true);
    }
    fn medidas(&self) -> Vec<Medida> {
        let p = Poses::de(&self.m.q);
        let rel = |b: usize, e: V3| (p.rot(b, self.m.omega(b)) - p.rot(0, self.m.omega(0))).dot(p.rot(0, e));
        let (a, b) = (rel(1, V3::X), rel(2, V3::Y));
        vec![
            med("Roda pequena", a, "rad/s"),
            cmp("Roda grande (metade, ao contrário)", b, -a / 2., 1e-6, "rad/s"),
            med("Caixa (reação)", self.m.omega(0).norma(), "rad/s"),
            cmp("Momento angular total", self.m.momento_angular().norma(), 0., 1e-8, "kg·m²/s"),
        ]
    }
}

// ---------- 5: cone de atrito ----------
struct Atrito {
    m: Mundo3,
    mu: f64,
}
const NB: usize = 12;
impl Atrito {
    fn novo(mu: f64) -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(c, v3(40., 0.5, 40.)).atrito(mu));
        for i in 0..NB {
            let a = 2. * PI * i as f64 / NB as f64;
            let d = v3(cos(a), 0., sen(a));
            m.solido(Forma3::caixa(0, v3(0.12, 0.03, 0.12)).atrito(mu), 500., d + v3(0., 0.03, 0.), Quat::ID, d * 3., V3::ZERO);
        }
        Atrito { m, mu }
    }
}
impl Cena for Atrito {
    fn descricao(&self) -> String {
        let o = (0..NB).map(|i| caixa(v3(0.12, 0.03, 0.12), if i % 3 == 0 { LARANJA } else { AZUL })).collect();
        desc(v3(0., 7.2, 5.), v3(0., 0., 0.35), Some(0.), o, vec![comando("Atrito", 0.1, 1., 0.05, self.mu, "")], "")
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Atrito::novo(v); }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..4 {
            let _ = self.m.passo(dt / 4.);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        corpos3(&self.m, 1..=NB, q);
        let r = 1. + 9. / (2. * self.mu * 9.81);
        for k in 0..72 {
            let p = |k: usize| { let a = 2. * PI * k as f64 / 72.; v3(r * cos(a), 0.004, r * sen(a)) };
            q.linha(p(k), p(k + 1), v3(1., 0.75, 0.2));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let d: Vec<f64> = (1..=NB).map(|b| { let p = self.m.pos(b); (p[0] * p[0] + p[2] * p[2]).sqrt() - 1. }).collect();
        let (mi, ma) = d.iter().fold((9e9f64, 0f64), |(a, b), x| (a.min(*x), b.max(*x)));
        let exato = 9. / (2. * self.mu * 9.81);
        let parado = self.m.v.iter().all(|v| v.norma() < 1e-6);
        let mut r = vec![med("Bloco que andou menos", mi, "m"), cmp("Diferença entre direções", (ma - mi) * 1000., 0., 0.05, "mm")];
        r.push(if parado { cmp("Distância até parar", ma, exato, 0.01 * exato, "m") } else { med("Distância prevista v²/2µg", exato, "m") });
        r
    }
}

// ---------- 6: corrida na rampa ----------
struct Rampa {
    m: Mundo3,
    a: f64,
}
impl Rampa {
    fn novo(a: f64) -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = v3(9.81 * sen(a), -9.81 * cos(a), 0.);
        let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(c, v3(60., 0.5, 10.)).atrito(0.9));
        m.solido(Forma3::caixa(0, v3(0.15, 0.1, 0.12)).atrito(0.), 300., v3(0., 0.1, -0.6), Quat::ID, V3::ZERO, V3::ZERO);
        m.solido(Forma3::esfera(0, 0.15).atrito(0.9), 300., v3(0., 0.15, 0.), Quat::ID, V3::ZERO, V3::ZERO);
        // casca oca: toda a massa à superfície, I = 2/3 m r²
        let (mm, r) = (4., 0.15);
        let i = 2. / 3. * mm * r * r;
        let b = m.corpo(mm, M3::diag(i, i, i), v3(0., 0.15, 0.6), Quat::ID, V3::ZERO, V3::ZERO);
        m.formas.push(Forma3::esfera(b, r).atrito(0.9));
        Rampa { m, a }
    }
}
impl Cena for Rampa {
    fn descricao(&self) -> String {
        let o = vec![caixa(v3(0.15, 0.1, 0.12), AZUL), geo(&Geo3::Esfera { c: V3::ZERO, r: 0.15 }, LARANJA, 0.4), geo(&Geo3::Esfera { c: V3::ZERO, r: 0.15 }, OCRE, 0.4),
            caixa(v3(0.153, 0.02, 0.153), "#26221f"), caixa(v3(0.153, 0.02, 0.153), "#26221f"), caixa(v3(4., 0.03, 1.), "#59636e")];
        desc(v3(0.5, 2.2, 5.2), v3(0.2, 0., 0.), None, o, vec![comando("Inclinação", 2., 40., 1., (self.a.to_degrees()).round(), "°")], "")
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Rampa::novo(v.to_radians()); }
    fn avancar(&mut self, dt: f64) {
        if self.m.pos(1)[0] > 7. {
            *self = Rampa::novo(self.a);
        }
        for _ in 0..4 {
            let _ = self.m.passo(dt / 4.);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        let r = Quat::eixo(V3::Z, -self.a);
        let g = r.mat();
        let x0 = g.v(v3(-3.6, 0., 0.));
        for b in [1, 2, 3, 2, 3] {
            q.corpo(x0 + g.v(self.m.pos(b)), r.vezes(self.m.quat(b)), true);
        }
        q.corpo(g.v(v3(0., -0.03, 0.)), r, true);
    }
    fn medidas(&self) -> Vec<Medida> {
        let s = 0.5 * 9.81 * sen(self.a) * self.m.t * self.m.t;
        let t = 1e-4 * s.max(0.01);
        vec![
            cmp("Bloco sem atrito: g·sen α", self.m.pos(1)[0], s, t, "m"),
            cmp("Esfera maciça: 5/7", self.m.pos(2)[0], s * 5. / 7., t, "m"),
            cmp("Esfera oca: 3/5", self.m.pos(3)[0], s * 0.6, t, "m"),
        ]
    }
}

// ---------- 7: ressalto ----------
struct Bolas {
    m: Mundo3,
    alto: [f64; 4],
    bateu: [bool; 4],
    caiu: [bool; 4],
}
const REST: [f64; 4] = [1., 0.8, 0.6, 0.3];
impl Bolas {
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(c, v3(20., 0.5, 20.)).atrito(0.3));
        for (i, e) in REST.iter().enumerate() {
            m.solido(Forma3::esfera(0, 0.1).atrito(0.3).ressalto(*e), 800., v3(-0.75 + 0.5 * i as f64, 1.6, 0.), Quat::ID, V3::ZERO, V3::ZERO);
        }
        Bolas { m, alto: [0.; 4], bateu: [false; 4], caiu: [false; 4] }
    }
}
impl Cena for Bolas {
    fn descricao(&self) -> String {
        let o = [LARANJA, OCRE, AZUL, ACO].iter().map(|c| geo(&Geo3::Esfera { c: V3::ZERO, r: 0.1 }, c, 0.6)).collect();
        desc(v3(0.6, 1.3, 3.6), v3(0., 0.75, 0.), Some(0.), o, vec![], "")
    }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..4 {
            let _ = self.m.avancar(dt / 4.);
            for i in 0..4 {
                let (y, v) = (self.m.pos(i + 1)[1] - 0.1, self.m.v[i + 1][1]);
                if v > 0. && !self.caiu[i] {
                    self.bateu[i] = true;
                    // altura a que vai chegar, pela energia que tem
                    self.alto[i] = y + v * v / (2. * 9.81);
                }
                if self.bateu[i] && v < 0. {
                    self.caiu[i] = true;
                }
            }
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        corpos3(&self.m, 1..5, q);
        for (i, e) in REST.iter().enumerate() {
            let (x, y) = (-0.75 + 0.5 * i as f64, 0.1 + 1.5 * e * e);
            q.linha(v3(x - 0.17, y, 0.), v3(x + 0.17, y, 0.), v3(1., 0.75, 0.2));
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let nomes = ["Ressalto 1,0: 1.ª subida", "Ressalto 0,8: 1.ª subida", "Ressalto 0,6: 1.ª subida", "Ressalto 0,3: 1.ª subida"];
        let mut r: Vec<Medida> = (0..4).filter(|&i| self.bateu[i]).map(|i| cmp(nomes[i], self.alto[i], 1.5 * REST[i] * REST[i], 0.01, "m")).collect();
        let e = self.m.v[1].n2() / 2. / 9.81 + self.m.pos(1)[1] - 0.1;
        r.push(cmp("Bola elástica: altura que ainda tem", e, 1.5, 1e-3, "m"));
        r
    }
}

// ---------- 8: monte de formas ----------
struct Monte {
    m: Mundo3,
    e0: f64,
    max: f64,
}
impl Monte {
    fn novo() -> Self {
        let mut m = Mundo3::novo(Modo::Jogo);
        let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
        m.formas.push(Forma3::caixa(c, v3(500., 0.5, 500.)).atrito(0.5));
        for (x, z, hx, hz) in [(-1.3, 0., 0.05, 1.3), (1.3, 0., 0.05, 1.3), (0., -1.3, 1.3, 0.05), (0., 1.3, 1.3, 0.05)] {
            let b = m.fixo(v3(x, 0.2, z), Quat::ID);
            m.formas.push(Forma3::caixa(b, v3(hx, 0.2, hz)).atrito(0.5));
        }
        for i in 0..60 {
            let k = i as f64;
            let x = v3(((i % 4) as f64 - 1.5) * 0.5, 0.6 + 0.16 * k, ((i / 4 % 3) as f64 - 1.) * 0.5);
            let f = match i % 4 {
                0 => Forma3::esfera(0, 0.15).rolamento(0.004),
                1 => Forma3::caixa(0, v3(0.15, 0.1, 0.2)),
                2 => Forma3::capsula(0, v3(-0.12, 0., 0.), v3(0.12, 0., 0.), 0.1).rolamento(0.004),
                _ => Forma3::convexo(0, Convexo::cilindro(0.15, 0.1, 10)),
            };
            m.solido(f, 300., x, Quat::eixo(v3(1., k, 2.).unit(), k), V3::ZERO, V3::ZERO);
        }
        m.preparar();
        let e0 = m.energia();
        Monte { m, e0, max: e0 }
    }
}
impl Cena for Monte {
    fn descricao(&self) -> String {
        let o = self.m.formas[1..].iter().enumerate().map(|(i, f)| geo(&f.g, if i < 4 { "#4b545e" } else { [LARANJA, AZUL, OCRE, ACO][i % 4] }, 0.3)).collect();
        desc(v3(2.6, 3., 4.2), v3(0., 0.5, 0.), Some(0.), o, vec![botao("Dar um abanão")], "")
    }
    fn mudar(&mut self, _: usize, _: f64) {
        for b in 5..self.m.n() {
            self.m.v[b] += v3(0.6 * sen(b as f64), 4.5, 0.6 * cos(b as f64));
        }
        self.e0 = self.m.energia();
        self.max = self.e0;
    }
    fn avancar(&mut self, dt: f64) {
        let _ = self.m.avancar(dt);
        self.max = self.max.max(self.m.energia());
    }
    fn quadro(&self, q: &mut Quadro) { corpos3(&self.m, 1..self.m.n(), q); }
    fn medidas(&self) -> Vec<Medida> {
        let caidos = (5..self.m.n()).filter(|&b| self.m.pos(b)[1] < 0.07).count() as f64;
        vec![
            med("Corpos", (self.m.n() - 5) as f64, ""),
            med("Contactos", self.m.contactos.len() as f64, ""),
            cmp("Energia criada do nada", (self.max / self.e0 - 1.).max(0.) * 100., 0., 0.05, "%"),
            cmp("Corpos que atravessaram o chão", caidos, 0., 0., ""),
        ]
    }
}

// ---------- 9: vidro ----------
struct Vidro {
    m: Mundo3,
    p: Vec<Quebravel>,
    bola: usize,
    v: f64,
    lento: f64,
    p0: f64,
    onde: [f64; 2],
}
impl Vidro {
    fn novo(v: f64, onde: [f64; 2]) -> Self {
        let mut m = Mundo3::novo(Modo::Jogo);
        m.gravidade = V3::ZERO;
        let q = Quebravel::novo(&mut m, &Convexo::caixa(v3(0.5, 0.5, 0.004)), Material::VIDRO, 70, Some(v3(0., 0., 0.)), &mut Sorte(42), v3(0., 0.6, 0.), Quat::ID);
        let b = m.solido(Forma3::esfera(0, 0.04), 7850., v3(onde[0], 0.6 + onde[1], 0.5), Quat::ID, v3(0., 0., -v), V3::ZERO);
        let p0 = -v * m.massa[b];
        Vidro { m, p: vec![q], bola: b, v, lento: 6., p0, onde }
    }
}
impl Cena for Vidro {
    fn versao(&self) -> u32 { (self.p[0].cel[0].cm[0] * 1e6) as i32 as u32 }
    fn descricao(&self) -> String {
        let mut o: Vec<String> = self.p[0].cel.iter().map(|c| geo(&Geo3::Convexo(c.g.clone()), "#9fd4cf", 0.95).replace("\"brilho\"", "\"vidro\":true,\"brilho\"")).collect();
        o.push(geo(&Geo3::Esfera { c: V3::ZERO, r: 0.04 }, LARANJA, 0.6));
        desc(v3(1.2, 0.9, 1.5), v3(0., 0.6, -0.1), Some(0.), o, vec![comando("Velocidade da bola", 0.1, 30., 0.1, self.v, "m/s"), comando("Câmara lenta", 1., 30., 1., self.lento, "×"), comando("Onde bate: para o lado", -0.4, 0.4, 0.05, self.onde[0], "m"), comando("Onde bate: para cima", -0.4, 0.4, 0.05, self.onde[1], "m")], "")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        if i == 1 {
            self.lento = v;
            return;
        }
        let (l, mut o) = (self.lento, self.onde);
        if i > 1 { o[i - 2] = v; }
        *self = Vidro::novo(if i == 0 { v } else { self.v }, o);
        self.lento = l;
    }
    fn avancar(&mut self, dt: f64) {
        let h = dt / self.lento;
        let n = (h * 480.).ceil().max(1.);
        for _ in 0..n as usize {
            let _ = passo_com_fratura(&mut self.m, &mut self.p, h / n, 0.04);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        for c in 0..self.p[0].cel.len() {
            let (x, r) = self.p[0].pose(&self.m, c);
            q.corpo(x, r, true);
        }
        q.corpo(self.m.pos(self.bola), self.m.quat(self.bola), true);
    }
    fn medidas(&self) -> Vec<Medida> {
        let p = &self.p[0];
        let massa: f64 = p.corpos().iter().map(|&c| self.m.massa[c]).sum();
        vec![
            med("Pedaços soltos", p.corpos().len() as f64, ""),
            med("Energia gasta a abrir fendas", p.energia, "J"),
            med("Velocidade da bola agora", -self.m.v[self.bola][2], "m/s"),
            cmp("Quantidade de movimento total", self.m.momento()[2], self.p0, 1e-6 * self.p0.abs(), "kg·m/s"),
            cmp("Massa do vidro", massa, 20., 1e-6, "kg"),
        ]
    }
}

// ---------- 10: barra de borracha ----------
struct Barra {
    s: Solido,
    f: f64,
}
impl Barra {
    fn novo() -> Self {
        let mut s = Solido::bloco(v3(-0.05, -1., -0.05), v3(0.1, 1., 0.1), [3, 20, 3], 1000., 1e6, 0.3);
        for i in 0..s.x.len() {
            s.preso[i] = s.x[i][1] > -1e-9;
        }
        s.resistencia = 1.5e5;
        s.amortece = 3.;
        s.chao = Some((-1.95, 0.5));
        Barra { s, f: 40. }
    }
}
impl Cena for Barra {
    fn descricao(&self) -> String {
        let e = ",\"tri\":true";
        desc(v3(1.3, 0.75, 3.), v3(0., 0.25, 0.), Some(-0.95), vec![caixa(v3(0.2, 0.04, 0.2), "#4b545e")], vec![comando("Puxar para baixo", 0., 200., 5., 40., "m/s²"), botao("Barra nova")], e)
    }
    fn mudar(&mut self, i: usize, v: f64) {
        let f = self.f;
        if i == 1 {
            *self = Barra::novo();
            self.f = f;
        } else {
            self.f = v;
        }
    }
    fn avancar(&mut self, dt: f64) {
        // depois de rasgar, câmara lenta: a queda dura poucas centésimas de segundo
        let dt = if self.s.rasgados() > 0 { dt / 12. } else { dt };
        // a carga entra devagar para não fazer ondas de choque
        let g = self.s.gravidade[1];
        self.s.gravidade = v3(0., g + (-self.f - g).clamp(-60. * dt, 60. * dt), 0.);
        self.s.passo(dt);
    }
    fn quadro(&self, q: &mut Quadro) {
        q.corpo(v3(0., 1.04, 0.), Quat::ID, true);
        for (k, t) in self.s.tet.iter().enumerate() {
            let p: [V3; 4] = std::array::from_fn(|i| self.s.x[t[i]] + v3(0., 1., 0.));
            if p.iter().any(|x| x[1] < -3. || !x[1].is_finite()) {
                continue;
            }
            let s = if self.s.vivo[k] { (self.s.tensao(k) / self.s.resistencia).clamp(0., 1.) } else { continue };
            let c = [0.12 + 0.85 * s, 0.35 * (1. - s) + 0.1, 0.55 * (1. - s) + 0.03];
            for f in [[1, 2, 3], [0, 3, 2], [0, 1, 3], [0, 2, 1]] {
                for i in f {
                    q.tri.extend([p[i][0], p[i][1], p[i][2], c[0], c[1], c[2]].map(|x| x as f32));
                }
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let g = -self.s.gravidade[1];
        let base = self.s.x.iter().map(|x| x[1]).fold(9e9, f64::min);
        let mut r = vec![med("Carga aplicada", g, "m/s²"), med("Tensão prevista em cima ρ·g·L", 1000. * g / 1000., "kPa"), med("Elementos rasgados", self.s.rasgados() as f64, "")];
        if self.s.rasgados() == 0 && self.s.cinetica() < 1e-3 {
            // Hooke com o peso próprio: ΔL = ρgL²/2E, válido enquanto o alongamento for pequeno
            let e = 1000. * g / 2e6;
            r.push(cmp("Alongamento (Hooke: ρgL²/2E)", -base - 1., e, 0.06 * e + e * e * 1.5 + 1e-4, "m"));
        }
        r
    }
}

// ---------- 11: órbita ----------
struct Orbita {
    m: Mundo3,
    e: f64,
    e0: f64,
    rasto: Vec<V3>,
    ant: V3,
    voltas: Vec<f64>,
}
impl Orbita {
    /// Dois corpos com GM = 1, a = 1: um ano são 2π segundos.
    fn novo(e: f64) -> Self {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        let (r, v) = (1. - e, ((1. + e) / (1. - e)).sqrt());
        let (m1, m2) = (0.8, 0.2);
        let (dp, dv) = (v3(r, 0., 0.), v3(0., 0.3 * v, -v * (1f64 - 0.09).sqrt()));
        m.corpo(m1, M3::ID, dp * -m2, Quat::ID, dv * -m2, V3::ZERO);
        m.corpo(m2, M3::ID, dp * m1, Quat::ID, dv * m1, V3::ZERO);
        m.dominios.push(Box::new(Gravitacao { g: 1., epsilon: 0. }));
        m.preparar();
        Orbita { e, e0: m.energia(), m, rasto: vec![], ant: dp, voltas: vec![] }
    }
}
impl Cena for Orbita {
    fn descricao(&self) -> String {
        let o = vec![geo(&Geo3::Esfera { c: V3::ZERO, r: 0.13 }, OCRE, 0.2), geo(&Geo3::Esfera { c: V3::ZERO, r: 0.07 }, AZUL, 0.4)];
        desc(v3(0.4, 1.9, 2.4), v3(-0.3, 0., 0.), None, o, vec![comando("Excentricidade", 0., 0.85, 0.05, self.e, "")], "")
    }
    fn mudar(&mut self, _: usize, v: f64) { *self = Orbita::novo(v); }
    fn avancar(&mut self, dt: f64) {
        for _ in 0..24 {
            let _ = self.m.passo4(dt / 24.);
            let d = self.m.pos(1) - self.m.pos(0);
            if self.ant[2] > 0. && d[2] <= 0. && d[0] > 0. {
                // instante exato da passagem, por interpolação
                self.voltas.push(self.m.t - dt / 24. * d[2] / (d[2] - self.ant[2]));
            }
            self.ant = d;
        }
        self.rasto.push(self.m.pos(1));
        self.rasto.push(self.m.pos(0));
        if self.rasto.len() > 760 {
            self.rasto.drain(0..2);
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        corpos3(&self.m, 0..2, q);
        for i in 2..self.rasto.len() {
            q.linha(self.rasto[i - 2], self.rasto[i], if i % 2 == 0 { v3(0.2, 0.5, 0.9) } else { v3(0.8, 0.55, 0.15) });
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let mut r = vec![
            cmp("Energia: desvio relativo", self.m.energia() / self.e0 - 1., 0., 1e-5, ""),
            cmp("Quantidade de movimento", self.m.momento().norma(), 0., 1e-12, "kg·m/s"),
        ];
        // a primeira passagem é o arranque: conta-se a partir de t = 0
        if let Some(t) = self.voltas.last() {
            r.push(cmp("Período (3.ª lei de Kepler: 2π)", t / self.voltas.len() as f64, 2. * PI, 1e-3, "s"));
        }
        r
    }
}
