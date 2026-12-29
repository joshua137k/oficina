//! Pneu (Magic Formula com deformação transitória), suspensão e um carro de quatro rodas.
//! Convenção: o carro anda para +x, y é para cima, a direita é +z. As rodas giram em torno de z.
use crate::colisao3::*;
use crate::d3::*;
use crate::dominio::*;
use crate::mat::*;
use crate::{como_any, Modo, Real};

/// Pneu 245/40 R18: coeficientes PAC2002 do ficheiro `Sedan_Pac02Tire.tir` do Project Chrono
/// (Copyright (c) 2016, Project Chrono Development Team, licença BSD de 3 cláusulas).
/// Ficaram de fora os desvios de assimetria (PH*, PV*), a curvatura de sinal (PEX4) e os termos de sopé.
#[derive(Clone, Copy, Debug)]
pub struct Pneu {
    pub r0: Real,
    /// Carga nominal, já com o fator de escala do ficheiro.
    pub fz0: Real,
    pub k: Real,
    pub c: Real,
    /// Fração da carga gasta a rolar (valor típico; o ficheiro não a traz).
    pub rolamento: Real,
}
pub const PNEU: Pneu = Pneu { r0: 0.344, fz0: 4850. * 0.81, k: 280835.2941, c: 2000., rolamento: 0.01 };

/// Curva de Pacejka: D·sin(C·atan(Bx − E(Bx − atan Bx))).
fn curva(x: Real, b: Real, c: Real, d: Real, e: Real) -> Real { d * sen(c * atan(b * x - e * (b * x - atan(b * x)))) }

impl Pneu {
    fn df(&self, fz: Real) -> Real { fz / self.fz0 - 1. }
    /// (C, D, E, rigidez) ao comprido.
    fn longo(&self, fz: Real, mu: Real) -> [Real; 4] {
        let d = self.df(fz);
        [1.6411, (1.1739 - 0.16395 * d) * fz * mu, 0.46403 + 0.25022 * d + 0.067842 * d * d, fz * (22.303 + 0.48896 * d) * exp(0.21253 * d)]
    }
    /// (C, D, E, rigidez) para o lado.
    fn lado(&self, fz: Real, mu: Real) -> [Real; 4] {
        let d = self.df(fz);
        [1.3507, (1.0489 - 0.18033 * d) * fz * mu, -0.0074722 - 0.0063208 * d, 21.92 * self.fz0 * sen(2. * atan(fz / (2.0012 * self.fz0)))]
    }
    /// Rigidez de deriva, N/rad.
    pub fn rigidez_lado(&self, fz: Real) -> Real { self.lado(fz, 1.)[3] }
    /// Comprimentos de relaxação (ao comprido, para o lado), em metros.
    pub fn relaxacao(&self, fz: Real) -> (Real, Real) {
        let d = self.df(fz);
        ((fz * (2.3657 + 1.4112 * d) * exp(-0.56626 * d) * self.r0 / self.fz0).max(0.1), (2.1439 * self.r0 * sen(2. * atan(fz / (1.9829 * self.fz0)))).max(0.1))
    }
    /// Força no chão (frente, lado) para o escorregamento `k` e o ângulo de deriva em tangente `ta`.
    /// Os dois ao mesmo tempo partilham o atrito pelo método da semelhança: nunca saem da elipse.
    pub fn forca(&self, k: Real, ta: Real, fz: Real, mu: Real) -> (Real, Real) {
        if fz <= 0. || mu <= 0. {
            return (0., 0.);
        }
        let ([cx, dx, ex, kx], [cy, dy, ey, ky]) = (self.longo(fz, mu), self.lado(fz, mu));
        let (sx, sy) = (k * kx / dx, ta * ky / dy);
        let s = (sx * sx + sy * sy).sqrt();
        if s < 1e-12 {
            return (0., 0.);
        }
        (sx / s * curva(s * dx / kx, kx / (cx * dx), cx, dx, ex), -sy / s * curva(atan(s * dy / ky), ky / (cy * dy), cy, dy, ey))
    }
    /// Avanço pneumático: a força de lado atua atrás do centro do apoio e endireita a direção.
    pub fn avanco(&self, ta: Real, fz: Real) -> Real {
        let d = self.df(fz);
        let (b, e) = (10.904 - 1.8412 * d - 0.52041 * d * d, (-1.5697 + 0.33394 * d).min(1.));
        let x = b * ta;
        fz / self.fz0 * self.r0 * (0.093509 - 0.0092183 * d) * cos(1.2136 * atan(x - e * (x - atan(x)))) / (1. + ta * ta).sqrt()
    }
}

/// Altura, normal e aderência do chão no ponto (x, z).
pub type Solo = Box<dyn Fn(Real, Real) -> (Real, V3, Real)>;

/// O que o chão faz a uma roda.
#[derive(Clone, Copy, Debug, Default)]
pub struct Apoio {
    pub ponto: V3,
    pub frente: V3,
    pub lado: V3,
    pub normal: V3,
    pub fz: Real,
    pub fx: Real,
    pub fy: Real,
    pub mz: Real,
    /// Escorregamentos com o atraso da borracha.
    pub k: Real,
    pub ta: Real,
    /// Velocidade do cubo para a frente e do apoio a escorregar (frente, lado).
    pub vx: Real,
    pub vs: (Real, Real),
    /// Raio de rolamento menos a altura do eixo.
    pub raio: Real,
}
pub struct Roda {
    pub corpo: usize,
    pub manga: usize,
    pub pneu: Pneu,
    /// Deformação da borracha dividida pelo comprimento de relaxação.
    estado: (Real, Real),
    pub apoio: Apoio,
}

/// As forças do carro que não são juntas: pneus, molas, motor e ar.
pub struct Chassis {
    pub corpo: usize,
    /// Frente esquerda, frente direita, trás esquerda, trás direita.
    pub rodas: Vec<Roda>,
    pub solo: Solo,
    /// Posição das mangas no chassis, em repouso.
    pub apoios: [V3; 4],
    pub carga: [Real; 4],
    pub mola: Real,
    pub amortecedor: Real,
    /// Barras estabilizadoras (frente, trás), N/m.
    pub barra: [Real; 2],
    /// Binário do motor em cada roda.
    pub binario: [Real; 4],
    /// ½·ρ·Cd·A
    pub ar: Real,
}
impl Chassis {
    fn apoio(&self, v: &Vista, r: &Roda) -> Apoio {
        let (c, w) = (v.pos(r.corpo), v.omega(r.corpo));
        let a = v.rodar(r.corpo, V3::Z);
        let (h, n, mu) = (self.solo)(c[0], c[2]);
        let frente = n.cruz(a).unit();
        let lado = frente.cruz(n);
        // ponto mais baixo do disco, na direção do chão
        let baixo = (n - a * a.dot(n)).unit();
        let d = (c - v3(c[0], h, c[2])).dot(n) / baixo.dot(n);
        let ponto = c - baixo * d;
        let vc = v.vel(r.corpo);
        let gira = -w.dot(a);
        let amassa = r.pneu.r0 - d;
        let mut o = Apoio { ponto, frente, lado, normal: n, vx: vc.dot(frente), ..Default::default() };
        let sem_giro = vc + (w - a * w.dot(a)).cruz(ponto - c);
        o.raio = 2. / 3. * amassa.max(0.);
        o.vs = (o.vx - gira * (d + o.raio), sem_giro.dot(lado));
        if amassa <= 0. {
            return o;
        }
        o.fz = (r.pneu.k * amassa - r.pneu.c * vc.dot(n)).max(0.);
        (o.k, o.ta) = r.estado;
        // quase parado a borracha é uma mola: precisa do seu próprio amortecimento
        let lento = (o.vx / 2.5).abs().min(1.);
        let kv = 960. * (1. + cos(PI * lento)) / (22.3 * o.fz.max(500.));
        let (fx, fy) = r.pneu.forca(o.k - kv * o.vs.0, o.ta + kv * o.vs.1, o.fz, mu);
        (o.fx, o.fy) = (fx, fy);
        o.mz = r.pneu.avanco(o.ta, o.fz) * fy * (o.vx / (o.vx.abs() + 0.1));
        o
    }
    fn curso(&self, v: &Vista, i: usize) -> (Real, Real, V3, V3) {
        let cima = v.rodar(self.corpo, V3::Y);
        let b = v.pos(self.rodas[i].manga) - v.pos(self.corpo);
        let vel = (v.vel(self.rodas[i].manga) - v.vel(self.corpo) - v.omega(self.corpo).cruz(b)).dot(cima);
        (b.dot(cima) - self.apoios[i][1], vel, cima, b)
    }
}
impl Dominio for Chassis {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        let x: Vec<_> = (0..4).map(|i| self.curso(v, i)).collect();
        for (i, r) in self.rodas.iter().enumerate() {
            let a = self.apoio(v, r);
            f.em(r.corpo, a.normal * a.fz + a.frente * a.fx + a.lado * a.fy, a.ponto - v.pos(r.corpo));
            let eixo = v.rodar(r.corpo, V3::Z);
            let gira = -v.omega(r.corpo).dot(eixo);
            // o binário é força × raio de rolamento: com a altura do eixo, a roda criava energia
            f.binario(r.corpo, eixo * (a.fx * a.raio));
            f.binario(r.corpo, a.normal * a.mz + eixo * (r.pneu.rolamento * a.fz * r.pneu.r0 * gira / (gira.abs() + 0.2)));
            let (d, dv, cima, b) = x[i];
            let s = cima * (-self.carga[i] - self.mola * d - self.amortecedor * dv - self.barra[i / 2] * (d - x[i ^ 1].0));
            f.em(r.manga, s, V3::ZERO);
            f.em(self.corpo, -s, b);
            f.binario(r.corpo, eixo * -self.binario[i]);
            f.binario(self.corpo, eixo * self.binario[i]);
        }
        let u = v.vel(self.corpo);
        f.centro(self.corpo, u * (-self.ar * u.norma()));
    }
    fn depende_da_velocidade(&self) -> bool { true }
    /// du/dt = −(escorregamento + |v|·u)/σ, integrado com a exponencial exata.
    fn avancar(&mut self, antes: &Vista, depois: &Vista, h: Real) {
        // a velocidade do meio do passo, vista nas duas posições: a média é exata em curva constante
        let antes = &Vista { u: depois.u, ..*antes };
        for i in 0..self.rodas.len() {
            let (a, b) = (self.apoio(antes, &self.rodas[i]), self.apoio(depois, &self.rodas[i]));
            let (sx, sy) = self.rodas[i].pneu.relaxacao(b.fz);
            let v = 0.5 * (a.vx + b.vx).abs();
            let passo = |u: Real, vs: Real, s: Real| {
                let z = v * h / s;
                let g = if z < 1e-6 { h / s } else { (1. - exp(-z)) / v };
                (u * exp(-z) + vs * g).clamp(-1.5, 1.5)
            };
            let e = self.rodas[i].estado;
            self.rodas[i].estado = if b.fz == 0. {
                (0., 0.)
            } else {
                (passo(e.0, -0.5 * (a.vs.0 + b.vs.0), sx), passo(e.1, 0.5 * (a.vs.1 + b.vs.1), sy))
            };
            self.rodas[i].apoio = self.apoio(depois, &self.rodas[i]);
        }
    }
    fn gravar(&self) -> Vec<Real> { self.rodas.iter().flat_map(|r| [r.estado.0, r.estado.1]).collect() }
    fn repor(&mut self, b: &[Real]) {
        for (r, e) in self.rodas.iter_mut().zip(b.chunks(2)) {
            r.estado = (e[0], e[1]);
        }
    }
    como_any!();
}

#[derive(Clone, Copy, Debug)]
pub struct ConfigCarro {
    /// Chassis sem rodas nem mangas, kg.
    pub massa: Real,
    pub inercia: V3,
    /// Do centro de massa ao eixo da frente, ao de trás, meia via e altura.
    pub a: Real,
    pub b: Real,
    pub meia_via: Real,
    pub altura: Real,
    pub roda: Real,
    pub manga: Real,
    pub mola: Real,
    pub amortecedor: Real,
    pub barra: [Real; 2],
    pub ar: Real,
    /// Motor elétrico atrás: binário máximo nas duas rodas somadas e potência.
    pub binario: Real,
    pub potencia: Real,
    /// Travões por roda (frente, trás), N·m.
    pub travao: [Real; 2],
    pub viragem: Real,
}
impl Default for ConfigCarro {
    fn default() -> Self {
        ConfigCarro {
            massa: 1360., inercia: v3(450., 2100., 1900.), a: 1.25, b: 1.45, meia_via: 0.78, altura: 0.55, roda: 21., manga: 14., mola: 27000., amortecedor: 2300.,
            barra: [12000., 5000.], ar: 0.5 * 1.2 * 0.3 * 2.2, binario: 3600., potencia: 160e3, travao: [2600., 1300.], viragem: 0.55,
        }
    }
}
/// Discos de ferro fundido: massa à frente e atrás (kg), superfície (m²) e temperatura do ar (K).
pub const MASSA_DISCO: [Real; 2] = [8., 5.];
const AREA_DISCO: Real = 0.14;
pub const T_AR: Real = 293.;
/// Quanto do atrito sobra na pastilha à temperatura `t`: acima de ~400 °C os travões falham. Curva típica de estrada.
pub fn pastilha(t: Real) -> Real { 1. - 0.55 * ((t - 673.) / 350.).clamp(0., 1.) }

/// Um carro completo: 9 corpos (chassis, 4 mangas, 4 rodas) ligados por juntas exatas.
pub struct Carro {
    pub m: Mundo3,
    pub cfg: ConfigCarro,
    pub chassis: usize,
    /// −1 a 1 (positivo = esquerda), 0 a 1, 0 a 1 e 0 a 1.
    pub volante: Real,
    pub acelerador: Real,
    pub travao: Real,
    pub mao: Real,
    pub marcha_atras: bool,
    pub abs: bool,
    /// Ângulo pedido às rodas da frente, se for para mandar nele diretamente.
    pub angulo: Option<Real>,
    direcao: [usize; 2],
    travoes: [usize; 4],
    /// Temperatura de cada disco (K) e calor total dado aos discos (J).
    pub discos: [Real; 4],
    pub calor: Real,
    alivio: [Real; 4],
}
impl Carro {
    /// Põe o carro com o centro de massa por cima de (x, z), já à velocidade `v` para a frente.
    pub fn novo(cfg: ConfigCarro, pneu: Pneu, solo: Solo, v: Real) -> Carro {
        let mut m = Mundo3::novo(Modo::Jogo);
        m.iteracoes = 8;
        let g = 9.81;
        let base = cfg.a + cfg.b;
        // cargas em repouso: por roda no chão, e a parte que a mola segura
        let mola = [cfg.b, cfg.b, cfg.a, cfg.a].map(|d| cfg.massa * g * d / base / 2.);
        let chao = mola.map(|s| s + (cfg.roda + cfg.manga) * g);
        let y0 = solo(0., 0.).0;
        let chassis = m.corpo(cfg.massa, M3::diag(cfg.inercia[0], cfg.inercia[1], cfg.inercia[2]), v3(0., y0 + cfg.altura, 0.), Quat::ID, v3(v, 0., 0.), V3::ZERO);
        let (mut rodas, mut travoes, mut direcao, mut apoios) = (vec![], [0; 4], [0; 2], [V3::ZERO; 4]);
        for i in 0..4 {
            let r = pneu.r0 - chao[i] / pneu.k;
            let p = v3(if i < 2 { cfg.a } else { -cfg.b }, y0 + r, if i % 2 == 0 { -cfg.meia_via } else { cfg.meia_via });
            apoios[i] = p - v3(0., y0 + cfg.altura, 0.);
            let manga = m.corpo(cfg.manga, M3::diag(0.3, 0.3, 0.3), p, Quat::ID, v3(v, 0., 0.), V3::ZERO);
            let corpo = m.corpo(cfg.roda, M3::diag(0.75, 0.75, 1.3), p, Quat::ID, v3(v, 0., 0.), v3(0., 0., -v / (pneu.r0 - chao[i] / pneu.k / 3.)));
            if i < 2 {
                m.cilindrica(manga, chassis, p, V3::Y);
                let e = m.eixo(manga, chassis, V3::Y);
                direcao[i] = m.atuador(Atuador3::Rotacao { e, vel: 0., min: -4000., max: 4000. });
            } else {
                m.prismatica(manga, chassis, p, V3::Y);
            }
            m.atuador(Atuador3::LimiteLinear { a: manga, b: chassis, e: V3::Y, min: apoios[i][1] - 0.1, max: apoios[i][1] + 0.09 });
            let e = m.revoluta(corpo, manga, p, V3::Z);
            travoes[i] = m.atuador(Atuador3::Rotacao { e, vel: 0., min: 0., max: 0. });
            rodas.push(Roda { corpo, manga, pneu, estado: (0., 0.), apoio: Apoio::default() });
        }
        m.dominios.push(Box::new(Chassis {
            corpo: chassis, rodas, solo, apoios, carga: mola, mola: cfg.mola, amortecedor: cfg.amortecedor, barra: cfg.barra, binario: [0.; 4], ar: cfg.ar,
        }));
        Carro { m, cfg, chassis, volante: 0., acelerador: 0., travao: 0., mao: 0., marcha_atras: false, abs: true, angulo: None, direcao, travoes, alivio: [1.; 4], discos: [T_AR; 4], calor: 0. }
    }
    pub fn forcas(&self) -> &Chassis { self.m.dominios.iter().find_map(|d| d.any_ref().downcast_ref()).unwrap() }
    pub fn forcas_mut(&mut self) -> &mut Chassis { self.m.dominio().unwrap() }
    pub fn apoio(&self, i: usize) -> Apoio { self.forcas().rodas[i].apoio }
    pub fn roda(&self, i: usize) -> usize { self.forcas().rodas[i].corpo }
    /// Velocidade para a frente, m/s.
    pub fn velocidade(&self) -> Real { self.m.v[self.chassis].dot(self.m.quat(self.chassis).mat().col(0)) }
    /// Velocidade de guinada, rad/s (positiva para a esquerda).
    pub fn guinada(&self) -> Real { self.m.quat(self.chassis).mat().v(self.m.omega(self.chassis))[1] }

    fn comandar(&mut self, h: Real) {
        let c = self.cfg;
        let base = c.a + c.b;
        let pedido = self.angulo.unwrap_or(self.volante.clamp(-1., 1.) * c.viragem);
        for i in 0..2 {
            // Ackermann: a roda de dentro vira mais, para as duas rolarem em volta do mesmo ponto
            let t = libm::tan(pedido);
            let alvo = atan(t * base / (base + t * if i == 0 { -c.meia_via } else { c.meia_via }));
            let k = self.direcao[i];
            let atual = self.m.ang_a[k];
            if let Atuador3::Rotacao { vel, .. } = &mut self.m.atuadores[k] {
                *vel = ((alvo - atual) * 80.).clamp(-3., 3.);
            }
        }
        let giro: Vec<Real> = (0..4).map(|i| { let r = self.roda(i); -self.m.quat(r).mat().v(self.m.omega(r)).dot(self.m.quat(r).mat().col(2)) }).collect();
        let motor = 0.5 * (giro[2] + giro[3]).abs();
        let sinal = if self.marcha_atras { -0.4 } else { 1. };
        let t = self.acelerador.clamp(0., 1.) * c.binario.min(c.potencia / motor.max(1.)) * sinal;
        // diferencial aberto: metade para cada roda
        self.forcas_mut().binario = [0., 0., t / 2., t / 2.];
        for i in 0..4 {
            let a = self.apoio(i);
            // ABS: segura o escorregamento perto do pico da curva do pneu
            let (mut folga, v) = (1., a.vx.abs());
            if self.abs && v > 1.5 {
                let e = 0.13 - a.vs.0 * a.vx.signum() / v;
                self.alivio[i] = (self.alivio[i] + h * 12. * e).clamp(0., 1.);
                folga = (self.alivio[i] * (1. + 5. * e)).clamp(0., 1.);
            }
            let t = self.travao.clamp(0., 1.) * c.travao[i / 2] * pastilha(self.discos[i]) * folga + if i > 1 { self.mao.clamp(0., 1.) * 2500. } else { 0. };
            if let Atuador3::Rotacao { min, max, .. } = &mut self.m.atuadores[self.travoes[i]] {
                (*min, *max) = (-t, t);
            }
        }
    }
    pub fn avancar(&mut self, dt: Real) -> Result<(), String> {
        let n = (dt / self.m.passo_maximo().min(1. / 240.) - 1e-6).ceil().max(1.);
        for _ in 0..n as usize {
            self.comandar(dt / n);
            let g0 = self.giros();
            self.m.passo_seguro(dt / n, 0)?;
            self.aquecer(g0, dt / n);
        }
        Ok(())
    }
    /// Junta uma carroçaria e rodas que chocam com os corpos soltos (grupo 2) e, a carroçaria, com o chão (grupo 1).
    /// Rotação de cada roda em relação à carroçaria.
    fn giros(&self) -> [Real; 4] {
        let w = |b: usize| self.m.quat(b).mat().v(self.m.omega(b));
        let (e, wc) = (self.m.quat(self.chassis).mat().col(2), w(self.chassis));
        std::array::from_fn(|i| (w(self.roda(i)) - wc).dot(e))
    }
    /// O que o travão tira à roda fica no disco, que o larga para o ar e por radiação.
    fn aquecer(&mut self, g0: [Real; 4], h: Real) {
        let (g1, v) = (self.giros(), self.velocidade().abs());
        for i in 0..4 {
            let [a, b] = self.m.impulso_atuadores[self.travoes[i]];
            let q = ((a + b) * 0.5 * (g0[i] + g1[i])).abs();
            self.calor += q;
            let t = self.discos[i];
            let perde = AREA_DISCO * ((12. + 6. * pot(v, 0.8)) * (t - T_AR) + 0.6 * crate::calor::SIGMA * (t.powi(4) - T_AR.powi(4)));
            self.discos[i] += (q - perde * h) / (MASSA_DISCO[i / 2] * 480.);
        }
    }
    pub fn com_formas(&mut self, casca: Vec<Convexo>) {
        for k in casca {
            self.m.formas.push(Forma3 { grupo: 4, mascara: 3, ..Forma3::convexo(self.chassis, k).atrito(0.3) });
        }
        for i in 0..4 {
            let c = self.roda(i);
            self.m.formas.push(Forma3 { grupo: 4, mascara: 2, ..Forma3::esfera(c, 0.3).atrito(0.6) });
        }
    }
}
/// Chão liso com a mesma aderência em todo o lado (1 = o piso onde o pneu foi medido).
pub fn plano(mu: Real) -> Solo { Box::new(move |_, _| (0., V3::Y, mu)) }
