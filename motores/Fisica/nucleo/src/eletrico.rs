//! Eletricidade e magnetismo: circuitos, motores de corrente contínua, ímanes e indução.
use crate::dominio::*;
use crate::linear::Lu;
use crate::mat::*;
use crate::{como_any, Real};

/// Permeabilidade do vazio, N/A².
pub const MU0: Real = 1.25663706212e-6;

#[derive(Clone, Copy, Debug)]
pub enum Peca {
    Resistencia(Real),
    Condensador(Real),
    /// Indutância e resistência do fio.
    Bobina { l: Real, r: Real },
    /// Tensão contínua mais uma alternada: v = dc + amp·sen(2πft).
    Fonte { dc: Real, amp: Real, f: Real },
    /// Enrolamento de motor ou gerador: tensão própria `fem` (V), que o utilizador atualiza com K·ω.
    Motor { l: Real, r: Real, fem: Real },
    Interruptor(bool),
}
/// Peça ligada entre dois nós. A corrente positiva entra em `a` e sai em `b`.
#[derive(Clone, Copy, Debug)]
pub struct Ramo {
    pub p: Peca,
    pub a: usize,
    pub b: usize,
    pub v: Real,
    pub i: Real,
    fem0: Real,
    /// Energia que entrou na peça desde o início (J); negativa numa fonte que alimenta.
    pub energia: Real,
}
/// Circuito resolvido pelas leis de Kirchhoff (análise nodal), com integração trapezoidal. O nó 0 é a massa.
#[derive(Clone, Default)]
pub struct Circuito {
    pub nos: usize,
    pub r: Vec<Ramo>,
    pub v: Vec<Real>,
    pub t: Real,
}
impl Circuito {
    pub fn novo(nos: usize) -> Circuito { Circuito { nos, r: vec![], v: vec![0.; nos], t: 0. } }
    pub fn por(&mut self, p: Peca, a: usize, b: usize) -> usize {
        let fem0 = if let Peca::Motor { fem, .. } = p { fem } else { 0. };
        self.r.push(Ramo { p, a, b, v: 0., i: 0., fem0, energia: 0. });
        self.r.len() - 1
    }
    /// Cada ramo reduz-se a i = g·v + j; as fontes juntam uma incógnita.
    fn reduzir(r: &Ramo, h: Real) -> (Real, Real) {
        let bobina = |l: Real, res: Real, e0: Real, e1: Real| {
            if l == 0. {
                return (1. / res, -e1 / res);
            }
            let k = h / (2. * l);
            let d = 1. / (1. + k * res);
            (k * d, d * (r.i + k * (r.v - res * r.i - e0 - e1)))
        };
        match r.p {
            Peca::Resistencia(x) => (1. / x, 0.),
            Peca::Condensador(c) => (2. * c / h, -2. * c / h * r.v - r.i),
            Peca::Bobina { l, r } => bobina(l, r, 0., 0.),
            Peca::Motor { l, r: res, fem } => bobina(l, res, r.fem0, fem),
            Peca::Interruptor(s) => (if s { 1e4 } else { 1e-9 }, 0.),
            Peca::Fonte { .. } => (0., 0.),
        }
    }
    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        let n = self.nos - 1;
        let fontes: Vec<usize> = (0..self.r.len()).filter(|&k| matches!(self.r[k].p, Peca::Fonte { .. })).collect();
        let m = n + fontes.len();
        let (mut a, mut b) = (vec![0.; m * m], vec![0.; m]);
        let t = self.t + h;
        for r in &self.r {
            let (g, j) = Self::reduzir(r, h);
            for (x, s) in [(r.a, 1.), (r.b, -1.)] {
                if x == 0 {
                    continue;
                }
                b[x - 1] -= s * j;
                for (y, z) in [(r.a, 1.), (r.b, -1.)] {
                    if y > 0 {
                        a[(x - 1) * m + y - 1] += s * z * g;
                    }
                }
            }
        }
        for (k, &f) in fontes.iter().enumerate() {
            let r = &self.r[f];
            let Peca::Fonte { dc, amp, f } = r.p else { unreachable!() };
            for (x, s) in [(r.a, 1.), (r.b, -1.)] {
                if x > 0 {
                    a[(x - 1) * m + n + k] += s;
                    a[(n + k) * m + x - 1] += s;
                }
            }
            b[n + k] = dc + amp * sen(2. * PI * f * t);
        }
        let x = Lu::nova(a, m, 0.).ok_or("circuito impossível: há fontes em curto ou nós soltos")?.resolver(&b);
        self.v[1..].copy_from_slice(&x[..n]);
        for (k, r) in self.r.iter_mut().enumerate() {
            let v = self.v[r.a] - self.v[r.b];
            let i = match fontes.iter().position(|&f| f == k) {
                Some(f) => x[n + f],
                None => {
                    let (g, j) = Self::reduzir(r, h);
                    g * v + j
                }
            };
            r.energia += 0.5 * h * (v * i + r.v * r.i);
            if let Peca::Motor { fem, .. } = r.p {
                r.fem0 = fem;
            }
            (r.v, r.i) = (v, i);
        }
        self.t = t;
        Ok(())
    }
    /// Energia guardada em condensadores e bobinas.
    pub fn guardada(&self) -> Real {
        self.r.iter().map(|r| match r.p {
            Peca::Condensador(c) => 0.5 * c * r.v * r.v,
            Peca::Bobina { l, .. } | Peca::Motor { l, .. } => 0.5 * l * r.i * r.i,
            _ => 0.,
        }).sum()
    }
}

/// Motor de corrente contínua ligado a uma pilha, com uma carga no veio.
#[derive(Clone)]
pub struct MotorEletrico {
    pub c: Circuito,
    /// Constante do motor: N·m/A e V·s/rad são o mesmo número.
    pub k: Real,
    pub inercia: Real,
    pub atrito: Real,
    pub carga: Real,
    pub w: Real,
    pub th: Real,
    /// Trabalho entregue à carga e calor do atrito, em J.
    pub trabalho: Real,
    pub calor_atrito: Real,
}
impl MotorEletrico {
    pub fn novo(tensao: Real) -> MotorEletrico {
        let mut c = Circuito::novo(2);
        c.por(Peca::Fonte { dc: tensao, amp: 0., f: 0. }, 1, 0);
        c.por(Peca::Motor { l: 1.5e-3, r: 0.8, fem: 0. }, 1, 0);
        MotorEletrico { c, k: 0.05, inercia: 4e-5, atrito: 2e-5, carga: 0.05, w: 0., th: 0., trabalho: 0., calor_atrito: 0. }
    }
    pub fn corrente(&self) -> Real { self.c.r[1].i }
    pub fn passo(&mut self, h: Real) -> Result<(), String> {
        // meio passo mecânico, passo elétrico, meio passo mecânico
        self.meio(h / 2.);
        if let Peca::Motor { fem, .. } = &mut self.c.r[1].p {
            *fem = self.k * self.w;
        }
        self.c.passo(h)?;
        self.meio(h / 2.);
        Ok(())
    }
    fn meio(&mut self, h: Real) {
        let w0 = self.w;
        let livre = self.w + h * (self.k * self.corrente() - self.atrito * self.w) / self.inercia;
        // a carga é um travão: para o veio mas não o empurra
        let t = self.carga * h / self.inercia;
        self.w = if livre.abs() <= t { 0. } else { livre - t * livre.signum() };
        let m = 0.5 * (w0 + self.w);
        self.calor_atrito += self.atrito * m * m * h;
        self.trabalho += (livre - self.w) * self.inercia * m;
        self.th += m * h;
    }
}

/// Íman visto como dipolo: momento magnético (A·m²) no referencial do corpo.
#[derive(Clone, Copy, Debug)]
pub struct Iman {
    pub corpo: usize,
    pub m: V3,
}
/// Forças e binários entre ímanes, e com um campo uniforme (a Terra tem ~5e-5 T).
pub struct Imanes {
    pub l: Vec<Iman>,
    pub campo: V3,
}
/// Campo de um dipolo `m` à distância `r`.
pub fn campo_dipolo(m: V3, r: V3) -> V3 {
    let d = r.norma();
    let n = r * (1. / d);
    (n * (3. * m.dot(n)) - m) * (MU0 / (4. * PI) / (d * d * d))
}
impl Dominio for Imanes {
    fn forcas(&self, v: &Vista, f: &mut Forcas) {
        for (k, a) in self.l.iter().enumerate() {
            let ma = v.rodar(a.corpo, a.m);
            f.binario(a.corpo, ma.cruz(self.campo));
            for b in &self.l[k + 1..] {
                let mb = v.rodar(b.corpo, b.m);
                let r = v.pos(b.corpo) - v.pos(a.corpo);
                let d = r.norma();
                let n = r * (1. / d);
                let (x, y) = (ma.dot(n), mb.dot(n));
                let g = (mb * x + ma * y + n * (ma.dot(mb) - 5. * x * y)) * (3. * MU0 / (4. * PI) / d.powi(4));
                f.centro(b.corpo, g);
                f.centro(a.corpo, -g);
                f.binario(b.corpo, mb.cruz(campo_dipolo(ma, r)));
                f.binario(a.corpo, ma.cruz(campo_dipolo(mb, -r)));
            }
        }
    }
    fn potencial(&self, v: &Vista) -> Option<Real> {
        let mut e = 0.;
        for (k, a) in self.l.iter().enumerate() {
            let ma = v.rodar(a.corpo, a.m);
            e -= ma.dot(self.campo);
            for b in &self.l[k + 1..] {
                e -= v.rodar(b.corpo, b.m).dot(campo_dipolo(ma, v.pos(b.corpo) - v.pos(a.corpo)));
            }
        }
        Some(e)
    }
    como_any!();
}

/// Íman a passar pelo eixo de uma bobina ligada a uma resistência: faz corrente e trava (lei de Lenz).
#[derive(Clone)]
pub struct Inducao {
    pub m: Real,
    pub massa: Real,
    pub espiras: Real,
    pub raio: Real,
    pub resistencia: Real,
    pub indutancia: Real,
    /// Mola que o faz oscilar.
    pub mola: Real,
    /// Posição do íman em relação ao centro da bobina.
    pub z: Real,
    pub v: Real,
    pub i: Real,
    pub calor: Real,
}
impl Inducao {
    /// Derivada do fluxo na bobina em relação à posição do íman.
    pub fn acoplamento(&self, z: Real) -> Real {
        let a2 = self.raio * self.raio;
        -1.5 * MU0 * self.m * self.espiras * a2 * z / pot(a2 + z * z, 2.5)
    }
    pub fn energia(&self) -> Real { 0.5 * self.massa * self.v * self.v + 0.5 * self.mola * self.z * self.z + 0.5 * self.indutancia * self.i * self.i }
    fn der(&self, [z, v, i, _]: [Real; 4]) -> [Real; 4] {
        let g = self.acoplamento(z);
        // fem = −dΦ/dt; a força é a corrente vezes o mesmo acoplamento: a energia fecha
        [v, (-self.mola * z + g * i) / self.massa, (-g * v - self.resistencia * i) / self.indutancia, self.resistencia * i * i]
    }
    pub fn passo(&mut self, h: Real) {
        let y = [self.z, self.v, self.i, self.calor];
        let m = |k: &[Real; 4], x: Real| -> [Real; 4] { std::array::from_fn(|j| y[j] + x * k[j]) };
        let a = self.der(y);
        let b = self.der(m(&a, h / 2.));
        let c = self.der(m(&b, h / 2.));
        let d = self.der(m(&c, h));
        [self.z, self.v, self.i, self.calor] = std::array::from_fn(|j| y[j] + h / 6. * (a[j] + 2. * b[j] + 2. * c[j] + d[j]));
    }
}
