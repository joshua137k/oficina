//! Motor de combustão de 4 cilindros em linha, 4 tempos, ordem 1-3-4-2.
//! A mecânica são 10 corpos rígidos; o gás de cada cilindro é uma zona única (massa, temperatura, carga fresca).
//! O binário e as rotações saem da pressão do gás a empurrar os pistões.
use crate::campos::{Mola, Molas};
use crate::d2::*;
use crate::dominio::*;
use crate::mat::*;
use crate::{como_any, Modo, Real, FIXO};

/// Constante do gás (ar), J/(kg·K).
const R: Real = 287.;
/// γ(T) = GA − GB·T (Gatowski, SAE 841359).
const GA: Real = 1.375;
const GB: Real = 6.99e-5;
fn gama(t: Real) -> Real { GA - GB * t }
fn cv(t: Real) -> Real { R / (gama(t) - 1.) }
/// Energia interna por kg: integral exata de cv(T). Usar cv·T aqui fazia desaparecer 4 % da energia.
pub fn energia_interna(t: Real) -> Real { -(R / GB) * ln((GA - 1. - GB * t) / (GA - 1.)) }
fn entalpia(t: Real) -> Real { energia_interna(t) + R * t }

/// Caudal por um orifício (kg/s), com estrangulamento sónico. `ca` = coeficiente × área.
pub fn orificio(ca: Real, p1: Real, t1: Real, p2: Real, g: Real) -> Real {
    let r = p2 / p1;
    let critico = pot(2. / (g + 1.), g / (g - 1.));
    let k = ca * p1 / (R * t1).sqrt();
    if r <= critico {
        k * g.sqrt() * pot(2. / (g + 1.), (g + 1.) / (2. * (g - 1.)))
    } else {
        k * (2. * g / (g - 1.) * (pot(r, 2. / g) - pot(r, (g + 1.) / g))).max(0.).sqrt()
    }
}

#[derive(Clone, Debug)]
pub struct Config {
    /// Diâmetro, meio curso, comprimento da biela, distância do moente ao centro de massa da biela.
    pub d: Real,
    pub r: Real,
    pub l: Real,
    pub lb: Real,
    pub taxa: Real,
    pub t_parede: Real,
    pub p_atm: Real,
    pub p_escape: Real,
    pub t_adm: Real,
    pub t_esc: Real,
    /// Volume do coletor de admissão.
    pub v_coletor: Real,
    /// Diâmetro e elevação das válvulas de admissão e escape; coeficiente de descarga.
    pub va: [Real; 2],
    pub ve: [Real; 2],
    pub cd: Real,
    /// Abertura e fecho em graus depois do PMS de combustão.
    pub adm: [Real; 2],
    pub esc: [Real; 2],
    pub duracao: Real,
    pub afr: Real,
    pub pci: Real,
    pub eta: Real,
}
impl Default for Config {
    fn default() -> Self {
        Config {
            d: 0.086, r: 0.043, l: 0.143, lb: 0.045, taxa: 10.5, t_parede: 450., p_atm: 1e5, p_escape: 1.05e5, t_adm: 310., t_esc: 900.,
            v_coletor: 3e-3, va: [0.033, 0.0095], ve: [0.028, 0.0085], cd: 0.65, adm: [350., 590.], esc: [130., 370.],
            duracao: 55., afr: 14.7, pci: 44e6, eta: 0.95,
        }
    }
}
impl Config {
    pub fn area(&self) -> Real { PI * self.d * self.d / 4. }
    /// Cilindrada de UM cilindro.
    pub fn cilindrada(&self) -> Real { self.area() * 2. * self.r }
    fn v_morto(&self) -> Real { self.cilindrada() / (self.taxa - 1.) }
    /// Volume com o pistão à altura `y` do eixo da cambota.
    pub fn volume(&self, y: Real) -> Real { self.v_morto() + self.area() * (self.l + self.r - y) }
}

/// Atraso de cada cilindro (graus) e lado do moente: 1-3-4-2, moentes a 0-180-180-0.
pub const ATRASO: [Real; 4] = [0., 540., 180., 360.];
pub const LADO: [Real; 4] = [1., -1., -1., 1.];
/// Ângulo do ciclo de um cilindro em [−180, 540), com 0 no ponto morto superior de combustão.
pub fn ciclo(th: Real, i: usize) -> Real { (th.to_degrees() - ATRASO[i] + 180.).rem_euclid(720.) - 180. }
/// Elevação de uma válvula ao ângulo `d`.
pub fn elevacao(d: Real, j: [Real; 2], max: Real) -> Real {
    let d = if d < -130. { d + 720. } else { d };
    if d > j[0] && d < j[1] {
        let s = sen(PI * (d - j[0]) / (j[1] - j[0]));
        max * s * s
    } else {
        0.
    }
}

/// Estado do gás: 4 × [massa, temperatura, massa fresca] + massa no coletor + 4 contadores de energia.
pub const NG: usize = 17;
pub type Y = [Real; NG];
const COL: usize = 12;
/// Contadores (J): calor libertado, calor perdido, trabalho no pistão, entalpia que entrou menos a que saiu.
pub const CONT: usize = 13;

/// Memória de cada cilindro entre acontecimentos do ciclo.
#[derive(Clone, Copy, Debug, Default)]
pub struct Memoria {
    /// T, p, V no fecho da admissão.
    refer: [Real; 3],
    /// Mistura fresca presente na faísca (0 se falhou) e ângulo da faísca.
    queima: Real,
    faisca: Real,
    p_ciclo: Real,
    pub p_max: Real,
}

pub struct Gas {
    pub cfg: Config,
    pub cambota: usize,
    pub bloco: usize,
    pub pistao: [usize; 4],
    pub y: Y,
    pub mem: [Memoria; 4],
    pub p: [Real; 4],
    /// 0 fechada, 1 aberta.
    pub borboleta: Real,
    pub ignicao: bool,
    /// Ângulo acumulado da cambota (em 3D o quaternião não conta voltas).
    th: Real,
}

impl Gas {
    pub fn novo(cfg: Config, cambota: usize, bloco: usize, pistao: [usize; 4], th: Real) -> Gas {
        let mut y = [0.; NG];
        let mut p = [0.; 4];
        for i in 0..4 {
            let d = ciclo(th, i);
            // cilindros já cheios de mistura, à pressão que dá a esse volume
            let v = cfg.volume(altura(&cfg, th, i));
            let (pi, t) = if (0. ..130.).contains(&d) || (130. ..350.).contains(&d) { (cfg.p_escape, 700.) } else { (cfg.p_atm, 340.) };
            y[3 * i] = pi * v / (R * t);
            y[3 * i + 1] = t;
            y[3 * i + 2] = if t < 400. { y[3 * i] } else { 0. };
            p[i] = pi;
        }
        y[COL] = cfg.p_atm * cfg.v_coletor / (R * cfg.t_adm);
        let mem = [Memoria { refer: [340., cfg.p_atm, cfg.cilindrada()], p_max: cfg.p_atm, ..Default::default() }; 4];
        Gas { cfg, cambota, bloco, pistao, y, mem, p, borboleta: 1., ignicao: true, th }
    }
    pub fn angulo_acumulado(&self) -> Real { self.th }
    pub fn p_coletor(&self) -> Real { self.y[COL] * R * self.cfg.t_adm / self.cfg.v_coletor }
    pub fn energia_do_gas(&self) -> Real { (0..4).map(|i| self.y[3 * i] * energia_interna(self.y[3 * i + 1])).sum() }
    /// Pressão média efetiva de atrito (Chen-Flynn), em pascal.
    pub fn fmep(&self, w: Real) -> Real {
        let sf = w.abs() * self.cfg.r;
        let pm = self.mem.iter().map(|m| m.p_max).sum::<Real>() / 4e5;
        (0.3 + 0.006 * pm + 0.05 * sf + 8.5e-4 * sf * sf) * 1e5
    }
    pub fn binario_atrito(&self, w: Real) -> Real { self.fmep(w) * self.cfg.cilindrada() / PI }

    /// Derivada do estado do gás. `v`, `dv`: volume de cada cilindro e a sua variação (m³/s).
    pub fn rhs(&self, th: Real, w: Real, v: &[Real; 4], dv: &[Real; 4], y: &Y) -> Y {
        let c = &self.cfg;
        let mut dy = [0.; NG];
        let (area, vd, up) = (c.area(), c.cilindrada(), 2. * c.r * w.abs() / PI);
        let p_col = (y[COL] * R * c.t_adm / c.v_coletor).max(1.);
        // borboleta de 48 mm; a folga deixa passar pouco ar quando está fechada
        let ca = 1.45e-3 * pot(self.borboleta.clamp(0., 1.), 1.6) + 1e-6;
        dy[COL] = if c.p_atm > p_col { orificio(ca, c.p_atm, 300., p_col, 1.4) } else { -orificio(ca, p_col, c.t_adm, c.p_atm, 1.4) };
        for i in 0..4 {
            let (m, t, fresca) = (y[3 * i].max(1e-9), y[3 * i + 1], y[3 * i + 2]);
            let (d, p, u) = (ciclo(th, i), m * R * t / v[i], energia_interna(t));
            let (mut dm, mut dh, mut df) = (0., 0., 0.);
            for (dim, j, pe, te, g, admissao) in [(c.va, c.adm, p_col, c.t_adm, 1.4, true), (c.ve, c.esc, c.p_escape, c.t_esc, 1.33, false)] {
                let e = elevacao(d, j, dim[1]);
                if e <= 0. {
                    continue;
                }
                // duas válvulas por lado; a cortina não passa de 85 % da garganta
                let ca = c.cd * 2. * PI * dim[0] * e.min(dim[0] / 4. * 0.85);
                let x = if pe > p { orificio(ca, pe, te, p, g) } else { -orificio(ca, p, t, pe, gama(t)) };
                dm += x;
                dh += x * if x > 0. { entalpia(te) } else { entalpia(t) };
                df += if x < 0. { x * fresca / m } else if admissao { x } else { 0. };
                if admissao {
                    dy[COL] -= x;
                }
            }
            // combustão: função de Wiebe (a = 5, n = 3) normalizada
            let me = &self.mem[i];
            let z = (d - me.faisca) / c.duracao;
            let mut q = 0.;
            if me.queima > 0. && z > 0. && z < 1. && w > 0. {
                let taxa = 15. / c.duracao.to_radians() * z * z * exp(-5. * z * z * z) / (1. - exp(-5.)) * w;
                q = me.queima * taxa * c.eta * c.pci / (1. + c.afr);
                df -= me.queima * taxa;
            }
            // perda para as paredes (Woschni, pressão em kPa)
            let fechado = (-130. ..130.).contains(&d);
            let mut vel = if fechado { 2.28 * up } else { 6.18 * up };
            if fechado && me.queima > 0. && d >= me.faisca {
                let [tr, pr, vr] = me.refer;
                vel += 3.24e-3 * vd * tr / (pr * vr) * (p - pr * pot(vr / v[i], 1.32)).max(0.);
            }
            let h = 3.26 * pot(c.d, -0.2) * pot(p / 1e3, 0.8) * pot(t, -0.55) * pot(vel.max(0.1), 0.8);
            let perda = h * (2.2 * area + PI * c.d * (v[i] - c.v_morto()) / area) * (t - c.t_parede);
            dy[3 * i] = dm;
            dy[3 * i + 1] = (q - perda - p * dv[i] + dh - u * dm) / (m * cv(t));
            dy[3 * i + 2] = df;
            dy[CONT] += q;
            dy[CONT + 1] += perda;
            dy[CONT + 2] += p * dv[i];
            dy[CONT + 3] += dh;
        }
        dy
    }

    /// Fecho da admissão, faísca e pico de pressão, quando a cambota anda de `th0` para `th1`.
    pub fn acontecimentos(&mut self, th0: Real, th1: Real, v: &[Real; 4]) {
        for i in 0..4 {
            let (d0, d1) = (ciclo(th0, i), ciclo(th1, i));
            let (m, t, fresca) = (self.y[3 * i], self.y[3 * i + 1], self.y[3 * i + 2]);
            let p = m * R * t / v[i];
            let me = &mut self.mem[i];
            me.p_ciclo = me.p_ciclo.max(p);
            if d0 < -130. && d1 >= -130. {
                me.refer = [t, p, v[i]];
                me.queima = 0.;
                me.p_max = me.p_ciclo;
                me.p_ciclo = 0.;
            }
            if d0 < me.faisca && d1 >= me.faisca && d1 < 90. {
                me.queima = if self.ignicao { fresca.max(0.) } else { 0. };
            }
        }
    }
    /// Regula o avanço para as rotações atuais, nos cilindros que ainda não arderam.
    pub fn regular_faisca(&mut self, th: Real, w: Real) {
        let rpm = w * 30. / PI;
        let alvo = -(8. + 0.0062 * rpm.min(2000.) + 0.0027 * (rpm - 2000.).clamp(0., 5000.));
        for i in 0..4 {
            if !(-60. ..60.).contains(&ciclo(th, i)) {
                self.mem[i].faisca = alvo;
            }
        }
    }
    /// Altura do pistão sobre o eixo da cambota, no referencial do bloco.
    fn curso(&self, v: &Vista, i: usize) -> Real {
        let (eixo, xb) = if self.bloco == FIXO { (V3::Y, V3::ZERO) } else { (v.rodar(self.bloco, V3::Y), v.pos(self.bloco)) };
        eixo.dot(v.pos(self.pistao[i]) - xb)
    }
    fn angulo(&self, v: &Vista) -> Real {
        if v.dim == 2 {
            return ang(v.q, self.cambota) - ang(v.q, self.bloco);
        }
        let r = v.rodar(self.cambota, V3::Y);
        let t = atan2(-r.dot(v.rodar(self.bloco, V3::X)), r.dot(v.rodar(self.bloco, V3::Y)));
        t + ((self.th - t) / (2. * PI)).round() * 2. * PI
    }
}

/// Altura do pistão `i` com a cambota em `th`.
pub fn altura(c: &Config, th: Real, i: usize) -> Real {
    let (s, k) = (LADO[i] * sen(th), LADO[i] * cos(th));
    c.r * k + (c.l * c.l - c.r * c.r * s * s).sqrt()
}

impl Dominio for Gas {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        let eixo = v.rodar(self.bloco, V3::Y);
        for i in 0..4 {
            let forca = eixo * (-(self.p[i] - self.cfg.p_atm) * self.cfg.area());
            f.centro(self.pistao[i], forca);
            // a mesma pressão empurra a cabeça do motor para o outro lado
            if self.bloco != FIXO {
                f.em(self.bloco, -forca, v.pos(self.pistao[i]) - v.pos(self.bloco));
            }
        }
    }
    fn avancar(&mut self, a: &Vista, b: &Vista, h: Real) {
        let t0 = self.angulo(a);
        self.th = t0;
        let t1 = self.angulo(b);
        self.th = t1;
        let w = (t1 - t0) / h;
        self.regular_faisca(t0, w);
        let mut va = [0.; 4];
        let mut vb = [0.; 4];
        for i in 0..4 {
            va[i] = self.cfg.volume(self.curso(a, i));
            vb[i] = self.cfg.volume(self.curso(b, i));
        }
        // subpassos: até meio grau de cambota e 50 µs (as válvulas são rápidas a baixa rotação)
        let n = ((t1 - t0).abs().to_degrees() / 0.5).max(h / 5e-5).ceil().max(1.) as usize;
        let dt = h / n as Real;
        let dv: [Real; 4] = std::array::from_fn(|i| (vb[i] - va[i]) / h);
        let em = |x: Real| -> [Real; 4] { std::array::from_fn(|i| va[i] + (vb[i] - va[i]) * x) };
        for k in 0..n {
            let x = k as Real / n as Real;
            let (ta, xm, xb) = (t0 + (t1 - t0) * x, x + 0.5 / n as Real, (k + 1) as Real / n as Real);
            let k1 = self.rhs(ta, w, &em(x), &dv, &self.y);
            let ym: Y = std::array::from_fn(|j| self.y[j] + 0.5 * dt * k1[j]);
            let k2 = self.rhs(t0 + (t1 - t0) * xm, w, &em(xm), &dv, &ym);
            for j in 0..NG {
                self.y[j] += dt * k2[j];
            }
            self.acontecimentos(ta, t0 + (t1 - t0) * xb, &em(xb));
        }
        for i in 0..4 {
            self.p[i] = self.y[3 * i] * R * self.y[3 * i + 1] / vb[i];
        }
    }
    fn gravar(&self) -> Vec<Real> {
        let mut s = self.y.to_vec();
        s.extend(self.p);
        s.push(self.th);
        for m in &self.mem {
            s.extend(m.refer);
            s.extend([m.queima, m.faisca, m.p_ciclo, m.p_max]);
        }
        s
    }
    fn repor(&mut self, b: &[Real]) {
        self.y.copy_from_slice(&b[..NG]);
        self.p.copy_from_slice(&b[NG..NG + 4]);
        self.th = b[NG + 4];
        for (m, s) in self.mem.iter_mut().zip(b[NG + 5..].chunks(7)) {
            *m = Memoria { refer: [s[0], s[1], s[2]], queima: s[3], faisca: s[4], p_ciclo: s[5], p_max: s[6] };
        }
    }
    como_any!();
}

/// Motor pronto a usar: mundo 2D com cambota, 4 bielas, 4 pistões, bloco, arranque e carga.
pub struct Motor4 {
    pub m: Mundo2,
    pub cfg: Config,
    pub cambota: usize,
    pub biela: [usize; 4],
    pub pistao: [usize; 4],
    pub bloco: usize,
    a_atrito: usize,
    a_arranque: usize,
    a_carga: usize,
    pub arranque: bool,
    pub sem_atrito: bool,
    /// Binário resistente (N·m) no veio de saída.
    pub carga: Real,
    /// Banco de ensaio: mantém esta velocidade (rad/s) e mede o binário.
    pub banco: Option<Real>,
    /// Médias por ciclo (720°).
    pub binario: Real,
    /// Binário do gás no pistão, antes do atrito.
    pub binario_indicado: Real,
    acum: [Real; 3],
}

/// Inércia da cambota com volante, kg·m².
pub const I_CAMBOTA: Real = 0.17;

impl Motor4 {
    /// `apoios`: bloco solto sobre 4 apoios de borracha (treme e reage). Sem isso, o bloco é fixo.
    pub fn novo(modo: Modo, rpm: Real, apoios: bool) -> Motor4 {
        let cfg = Config::default();
        let w = rpm * PI / 30.;
        let mut m = Mundo2::novo(modo);
        m.gravidade = [0., 0.];
        let cambota = m.corpo(16., I_CAMBOTA, [0.; 3], [0., 0., w]);
        let biela: [usize; 4] = std::array::from_fn(|i| {
            // com o pistão no ponto morto, a biela roda em torno da cavilha do pistão
            let wb = -LADO[i] * cfg.r * w / cfg.l;
            m.corpo(0.55, 0.0022, [0., LADO[i] * cfg.r + cfg.lb, 0.], [wb * (cfg.l - cfg.lb), 0., wb])
        });
        let pistao: [usize; 4] = std::array::from_fn(|i| m.corpo(0.4, 4e-4, [0., altura(&cfg, 0., i), 0.], [0.; 3]));
        let bloco = if apoios { m.corpo(120., 4., [0.; 3], [0.; 3]) } else { FIXO };
        m.pino(cambota, bloco, [0., 0.]);
        for i in 0..4 {
            m.junta(Junta2::Pino { a: cambota, ra: [0., LADO[i] * cfg.r], b: biela[i], rb: [0., -cfg.lb] });
            m.junta(Junta2::Pino { a: biela[i], ra: [0., cfg.l - cfg.lb], b: pistao[i], rb: [0., 0.] });
            m.prismatica(pistao[i], bloco, [0., altura(&cfg, 0., i)], [0., 1.]);
        }
        let a_atrito = m.atuador(Atuador2::Rotacao { a: cambota, b: bloco, vel: 0., max: 0. });
        let a_arranque = m.atuador(Atuador2::RodaLivre { a: cambota, b: bloco, vel: 26., max: 0. });
        let a_carga = m.atuador(Atuador2::Rotacao { a: cambota, b: FIXO, vel: 0., max: 0. });
        if apoios {
            // 10 Hz na vertical, borracha com amortecimento de ~15 %
            let k = 140. * (2. * PI * 10.) * (2. * PI * 10.) / 2.;
            let mola = |ra: V3, d: V3| Mola { a: bloco, ra, b: FIXO, rb: ra + d, repouso: 0.1, k, c: 0.3 * k / (2. * PI * 10.) };
            m.dominios.push(Box::new(Molas(vec![
                mola(v3(-0.25, 0., 0.), v3(0., -0.1, 0.)),
                mola(v3(0.25, 0., 0.), v3(0., -0.1, 0.)),
                mola(v3(-0.25, 0., 0.), v3(-0.1, 0., 0.)),
                mola(v3(0.25, 0., 0.), v3(0.1, 0., 0.)),
            ])));
        }
        m.dominios.push(Box::new(Gas::novo(cfg.clone(), cambota, bloco, pistao, 0.)));
        let (ep, ev) = m.preparar();
        debug_assert!(ep < 1e-9 && ev < 1e-6, "montagem do motor incoerente: {ep:.1e} m, {ev:.1e} m/s");
        Motor4 {
            m, cfg, cambota, biela, pistao, bloco, a_atrito, a_arranque, a_carga, arranque: false, sem_atrito: false, carga: 0., banco: None,
            binario: 0., binario_indicado: 0., acum: [0.; 3],
        }
    }
    pub fn gas(&mut self) -> &mut Gas { self.m.dominio::<Gas>().unwrap() }
    pub fn gas_ref(&self) -> &Gas { self.m.dominio_ref::<Gas>().unwrap() }
    /// Velocidade da cambota em relação ao bloco, rad/s.
    pub fn omega(&self) -> Real { self.m.u[3 * self.cambota + 2] - if self.bloco == FIXO { 0. } else { self.m.u[3 * self.bloco + 2] } }
    pub fn rpm(&self) -> Real { self.omega() * 30. / PI }
    pub fn angulo(&self) -> Real { ang(&self.m.q, self.cambota) - ang(&self.m.q, self.bloco) }

    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        let atrito = if self.sem_atrito { 0. } else { self.gas_ref().binario_atrito(self.omega()) };
        let (th0, w0) = (self.angulo(), self.gas_ref().y[CONT + 2]);
        let forca = |m: &mut Mundo2, i: usize, x: Real, v: Option<Real>| match &mut m.atuadores[i] {
            Atuador2::Rotacao { max, vel, .. } | Atuador2::RodaLivre { max, vel, .. } => {
                *max = x;
                if let Some(v) = v {
                    *vel = v;
                }
            }
            _ => unreachable!(),
        };
        forca(&mut self.m, self.a_atrito, atrito, None);
        forca(&mut self.m, self.a_arranque, if self.arranque { 160. } else { 0. }, None);
        match self.banco {
            Some(w) => forca(&mut self.m, self.a_carga, 1e5, Some(w)),
            None => forca(&mut self.m, self.a_carga, self.carga, Some(0.)),
        }
        self.m.passo(h)?;
        // médias num ciclo completo
        let [a, b] = self.m.impulso_atuadores[self.a_carga];
        let dth = self.angulo() - th0;
        self.acum[0] += dth;
        self.acum[1] -= (a + b) / h * dth;
        self.acum[2] += self.gas_ref().y[CONT + 2] - w0;
        if self.acum[0] >= 4. * PI {
            self.binario = self.acum[1] / self.acum[0];
            self.binario_indicado = self.acum[2] / self.acum[0];
            self.acum = [0.; 3];
        }
        Ok(())
    }
    /// Avança `dt` com passos até `passo` radianos de cambota.
    pub fn avancar(&mut self, dt: Real, passo: Real) -> Result<(), String> {
        let n = (dt * self.omega().abs().max(60.) * 1.1 / passo).ceil().max(1.) as usize;
        for _ in 0..n {
            self.passo(dt / n as Real)?;
        }
        Ok(())
    }
}
