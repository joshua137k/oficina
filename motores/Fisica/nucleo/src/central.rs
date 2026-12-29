//! Escoamento em canos e uma central hidroelétrica completa, com a conta da energia fechada.
use crate::calor::SIGMA;
use crate::mat::*;
use crate::Real;

/// Fator de atrito de Darcy: 64/Re em regime laminar, Colebrook-White em turbulento.
pub fn atrito_darcy(re: Real, rugosidade: Real) -> Real {
    if re < 1e-9 {
        return 0.;
    }
    let lam = 64. / re;
    if re < 2300. {
        return lam;
    }
    let mut x = 7.; // 1/√f
    for _ in 0..30 {
        x = -2. * ln(rugosidade / 3.7 + 2.51 * x / re) / ln(10.);
    }
    let turb = 1. / (x * x);
    // zona crítica (2300 a 4000): o regime salta entre os dois; usa-se uma transição
    let k = ((re - 2300.) / 1700.).min(1.);
    lam + (turb - lam) * k * k * (3. - 2. * k)
}
/// Perda de pressão (Pa) num cano reto: Darcy-Weisbach. `v`: velocidade média; `mu`: viscosidade (Pa·s).
pub fn perda_no_cano(rho: Real, mu: Real, v: Real, l: Real, d: Real, eps: Real) -> Real {
    atrito_darcy(rho * v.abs() * d / mu, eps / d) * l / d * 0.5 * rho * v * v.abs()
}

/// Resistividade do tungsténio, em relação à da temperatura ambiente (~T^1,2).
fn tungstenio(t: Real) -> Real { pot(t / 293., 1.2) }

const RHO: Real = 1000.;
const G: Real = 9.81;
/// Para onde foi cada joule.
pub const DESTINOS: [&str; 7] = [
    "Atrito da água no cano", "Água que sai ainda com velocidade", "Choque nas pás", "Atrito nos rolamentos", "Calor no gerador", "Luz e calor da lâmpada",
    "Guardada (água, roda, corrente, filamento)",
];

#[derive(Clone)]
pub struct Central {
    /// Área do lago (m²) e altura da água sobre o bocal (m).
    pub lago: Real,
    pub altura: Real,
    pub comprimento: Real,
    pub diametro: Real,
    pub rugosidade: Real,
    /// Abertura do bocal (0 a 1) e a sua área máxima.
    pub abertura: Real,
    pub bocal: Real,
    pub raio: Real,
    pub inercia: Real,
    /// Constante do gerador, resistência e indutância do enrolamento, resistência da lâmpada a frio.
    pub k: Real,
    pub ri: Real,
    pub l: Real,
    pub lampada: Real,
    pub ligada: bool,
    /// Caudal, rotação, ângulo, corrente, temperatura do filamento.
    pub q: Real,
    pub w: Real,
    pub th: Real,
    pub i: Real,
    pub t: Real,
    /// Energia que a água do lago perdeu e os seis primeiros destinos (J).
    pub conta: [Real; 7],
    e0: Real,
}
/// Superfície do filamento × emissividade (m²) e capacidade térmica (J/K).
const AF: Real = 3.2e-5;
const CF: Real = 0.012;
/// Atrito viscoso nos rolamentos, N·m·s.
const RODA: Real = 2e-3;
/// Perda de velocidade nas pás e cosseno e seno do ângulo com que a água sai (165°).
const PAS: Real = 0.92;
const COSP: Real = 0.965_925_826_289_068_3;
const SENP: Real = 0.258_819_045_102_520_74;
type Est = [Real; 13];
impl Central {
    pub fn nova() -> Central {
        let mut c = Central {
            lago: 60., altura: 20., comprimento: 45., diametro: 0.08, rugosidade: 4.5e-5, abertura: 0.6, bocal: 1.3e-4, raio: 0.15, inercia: 0.12, k: 2.2, ri: 3.2, l: 0.02,
            lampada: 13., ligada: true, q: 0., w: 0., th: 0., i: 0., t: 293., conta: [0.; 7], e0: 0.,
        };
        c.e0 = c.guardada();
        c
    }
    pub fn area(&self) -> Real { PI * self.diametro * self.diametro / 4. }
    fn area_bocal(&self) -> Real { (self.bocal * self.abertura).max(1e-9) }
    pub fn jato(&self) -> Real { self.q / self.area_bocal() }
    pub fn resistencia(&self) -> Real { self.lampada * tungstenio(self.t) }
    /// Potência da turbina (W).
    pub fn turbina(&self) -> Real {
        let u = self.w * self.raio;
        RHO * self.q * (self.jato() - u) * (1. + PAS * COSP) * u
    }
    pub fn guardada(&self) -> Real {
        0.5 * RHO * self.comprimento / self.area() * self.q * self.q + 0.5 * self.inercia * self.w * self.w + 0.5 * self.l * self.i * self.i + CF * self.t
    }
    fn der(&self, y: &Est) -> Est {
        let [h, q, w, _, i, t, ..] = *y;
        let (a, b) = (self.area(), self.area_bocal());
        let (v, vj, u) = (q / a, q / b, w * self.raio);
        let dp = perda_no_cano(RHO, 1e-3, v, self.comprimento, self.diametro, self.rugosidade);
        let dq = (RHO * G * h - dp - 0.5 * RHO * vj * vj) * a / (RHO * self.comprimento);
        // roda Pelton: o jato bate nas pás e sai quase para trás
        let m = RHO * q;
        let r = vj - u;
        let binario = m * r * (1. + PAS * COSP) * self.raio;
        // água que sai: velocidade vista do chão, para trás e para o lado
        let (tras, lado) = (u - r * PAS * COSP, r * PAS * SENP);
        let sai = 0.5 * m * (tras * tras + lado * lado);
        let choque = 0.5 * m * r * r * (1. - PAS * PAS);
        let rl = self.lampada * tungstenio(t);
        let di = if self.ligada { (self.k * w - (self.ri + rl) * i) / self.l } else { 0. };
        let dw = (binario - RODA * w - self.k * i) / self.inercia;
        let brilho = SIGMA * AF * (t.powi(4) - 293f64.powi(4));
        [-q / self.lago, dq, dw, w, di, (i * i * rl - brilho) / CF, RHO * G * h * q, dp * q, sai, choque, RODA * w * w, self.ri * i * i, brilho]
    }
    pub fn passo(&mut self, dt: Real) {
        if !self.ligada && self.i != 0. {
            // abrir o interruptor: a energia da bobina gasta-se na faísca
            self.conta[5] += 0.5 * self.l * self.i * self.i;
            self.i = 0.;
        }
        // o enrolamento é o mais rápido: L/R de poucos milissegundos
        let mut falta = dt;
        while falta > 1e-12 {
            // a resistência do filamento sobe quase 20 vezes ao aquecer: o passo acompanha-a
            let taxa = (self.ri + self.resistencia().max(self.lampada)) / self.l + 200.;
            let h = falta / (falta * taxa / 0.4).ceil().max(1.);
            falta -= h;
            let c = self.conta;
            let y: Est = [self.altura, self.q, self.w, self.th, self.i, self.t, c[0], c[1], c[2], c[3], c[4], c[5], c[6]];
            let m = |k: &Est, x: Real| -> Est { std::array::from_fn(|j| y[j] + x * k[j]) };
            let k1 = self.der(&y);
            let k2 = self.der(&m(&k1, h / 2.));
            let k3 = self.der(&m(&k2, h / 2.));
            let k4 = self.der(&m(&k3, h));
            let z: Est = std::array::from_fn(|j| y[j] + h / 6. * (k1[j] + 2. * k2[j] + 2. * k3[j] + k4[j]));
            (self.altura, self.q, self.w, self.th, self.i, self.t) = (z[0], z[1].max(0.), z[2], z[3], z[4], z[5]);
            self.conta.copy_from_slice(&z[6..]);
        }
    }
    /// (energia que entrou, os 7 destinos). A soma dos destinos tem de dar a entrada.
    pub fn contas(&self) -> (Real, [Real; 7]) {
        let c = &self.conta;
        (c[0], [c[1], c[2], c[3], c[4], c[5], c[6], self.guardada() - self.e0])
    }
}
