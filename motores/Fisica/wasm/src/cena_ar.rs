//! Ar com calor: aparelhos numa estrutura, com uma ventoinha que muda de sítio.
use crate::*;
use fisica::ar::*;
use fisica::fratura::Sorte;

const DX: f64 = 0.02;
/// Folga de ar à volta da estrutura (m): à esquerda, à frente e em baixo.
const FOLGA: [f64; 3] = [0.06, 0.08, 0.];
const CURVA: [(f64, f64); 6] = [(0., 75.), (40., 58.), (80., 42.), (110., 36.), (150., 18.), (180., 0.)];
/// (nome, watts, canto, canto oposto), em mm: x para a direita, y para trás, z para cima.
type Peca = (&'static str, f64, [f64; 3], [f64; 3]);
const PECAS: [Peca; 10] = [
    ("placa de baixo", 0., [0., 0., 0.], [360., 220., 20.]),
    ("placa de cima", 0., [0., 0., 220.], [360., 220., 240.]),
    ("computador", 60., [40., 20., 40.], [80., 200., 200.]),
    ("disco 1", 2., [100., 60., 40.], [120., 180., 100.]),
    ("disco 2", 2., [140., 60., 40.], [160., 180., 100.]),
    ("disco 3", 2., [180., 60., 40.], [200., 180., 100.]),
    ("dock", 0., [220., 20., 20.], [340., 140., 60.]),
    ("HD da frente", 7., [220., 40., 60.], [320., 60., 200.]),
    ("HD de trás", 7., [220., 100., 60.], [320., 120., 200.]),
    ("switch", 10., [80., 20., 240.], [360., 200., 280.]),
];
pub struct ArQuente {
    a: Ar,
    onde: usize,
    rpm: f64,
    watts: f64,
    fumo: Vec<(V3, f64)>,
    sorte: Sorte,
    t: f64,
}
impl ArQuente {
    pub fn novo(onde: usize, rpm: f64, watts: f64) -> Self {
        let mut a = Ar::novo([0.48, 0.4, 0.36], DX, AR_25, 1.2 + 10. * rpm / 2600.);
        a.lados = [Lado::Aberto, Lado::Aberto, Lado::Aberto, Lado::Aberto, PAREDE, Lado::Aberto];
        a.remoinhos = 0.5;
        a.pressa = 20000.;
        for (nome, w, min, max) in PECAS {
            let m = |p: [f64; 3]| std::array::from_fn(|q| p[q] * 1e-3 + FOLGA[q]);
            let mat = if w > 0. { Material { k: 10., rho: 1000., cp: 900. } } else { Material { k: 0.12, rho: 700., cp: 1700. } };
            a.por_caixa(nome, mat, if nome == "computador" { watts } else { w }, m(min), m(max));
        }
        if let Some((c, d)) = Self::sitio(onde) {
            let mut v = Ventoinha::nova(std::array::from_fn(|q| c[q] + FOLGA[q]), d, 0.12, 0.02, &CURVA, 2600.);
            v.rpm = rpm;
            a.por_ventoinha(v, Some(Material { k: 0.13, rho: 1240., cp: 1800. }));
        }
        a.ligar_radiacao(&vec![0.9; a.solidos.len()], 3, 400);
        a.temperatura_inicial(|_| 25.);
        ArQuente { a, onde, rpm, watts, fumo: vec![(V3::ZERO, 0.); 900], sorte: Sorte(7), t: 0. }
    }
    fn sitio(onde: usize) -> Option<([f64; 3], [f64; 3])> {
        match onde {
            1 => Some(([0.26, 0.23, 0.12], [0., 1., 0.])),
            2 => Some(([0.37, 0.12, 0.12], [1., 0., 0.])),
            _ => None,
        }
    }
    /// Do sítio na estrutura (x direita, y trás, z cima) para o ecrã (y para cima, z para a câmara).
    fn ecra(p: [f64; 3]) -> V3 { v3(p[0] - 0.18, p[2], 0.11 - p[1]) * 4. }
    fn celula(&self, p: V3) -> Option<usize> {
        let i: [i64; 3] = std::array::from_fn(|q| ((p[q] + FOLGA[q]) / DX).floor() as i64);
        (0..3).all(|q| i[q] >= 0 && i[q] < self.a.n[q] as i64).then(|| self.a.indice(i[0] as usize, i[1] as usize, i[2] as usize))
    }
}
/// Azul a 25 °C, amarelo a meio, vermelho a 65 °C.
fn cor(t: f64) -> [f64; 3] {
    let q = ((t - 25.) / 40.).clamp(0., 1.);
    let (a, b, k) = if q < 0.5 { ([0.05, 0.25, 0.7], [0.85, 0.6, 0.08], q * 2.) } else { ([0.85, 0.6, 0.08], [0.8, 0.05, 0.02], q * 2. - 1.) };
    std::array::from_fn(|i| a[i] + (b[i] - a[i]) * k)
}
impl Cena for ArQuente {
    fn descricao(&self) -> String {
        let mut o: Vec<String> = PECAS.iter().map(|(_, _, a, b)| caixa(v3(b[0] - a[0], b[2] - a[2], b[1] - a[1]) * 0.002, "#ffffff")).collect();
        o.push(cil_z(0.24, 0.04, "#30363d", 0.3));
        let cm = vec![
            comando("Ventoinha: 1 atrás, 2 à direita, 3 sem", 1., 3., 1., self.onde as f64, ""),
            comando("Rotação", 600., 2600., 200., self.rpm, "rpm"),
            comando("Calor do computador", 0., 90., 5., self.watts, "W"),
        ];
        desc(v3(1.3, 1.5, 2.1), v3(0., 0.5, 0.), Some(-0.02), o, cm, ",\"pontos\":0.012")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0 => self.onde = v as usize,
            1 => self.rpm = v,
            _ => self.watts = v,
        }
        *self = ArQuente::novo(self.onde, self.rpm, self.watts);
    }
    fn avancar(&mut self, dt: f64) {
        self.a.correr(3);
        self.t += 3. * self.a.dt;
        // o fumo anda quatro vezes mais devagar do que o ar, para se ver
        for i in 0..self.fumo.len() {
            let (p, vida) = self.fumo[i];
            let c = self.celula(p).filter(|&c| self.a.mat[c] == 0 && vida > 0.);
            self.fumo[i] = match c {
                Some(c) => {
                    let v = self.a.vel(c);
                    (p + v3(v[0], v[1], v[2]) * (dt * 0.25), vida - dt)
                }
                None => {
                    let mut r = |a: f64, b: f64| a + (b - a) * self.sorte.u();
                    (v3(r(-0.05, 0.4), r(-0.07, 0.3), r(0.02, 0.33)), r(1., 6.))
                }
            };
        }
    }
    fn quadro(&self, q: &mut Quadro) {
        for (i, (_, _, a, b)) in PECAS.iter().enumerate() {
            q.corpo(Self::ecra(std::array::from_fn(|k| (a[k] + b[k]) * 0.0005)), Quat::ID, true);
            let c = cor(self.a.temperatura(i).0);
            q.cor(v3(c[0], c[1], c[2]), 0.15);
        }
        let (c, d) = Self::sitio(self.onde).unwrap_or(([0.; 3], [0., 1., 0.]));
        q.corpo(Self::ecra(c), if d[0] > 0. { Quat::eixo(V3::Y, std::f64::consts::FRAC_PI_2) } else { Quat::ID }, self.onde < 3);
        q.cor(v3(0.1, 0.12, 0.14), 0.);
        for (p, _) in &self.fumo {
            if let Some(c) = self.celula(*p).filter(|&c| self.a.mat[c] == 0) {
                q.ponto(Self::ecra(p.0), cor(self.a.temp(c)));
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let t = |i: usize| self.a.temperatura(i).0;
        let mut r = vec![
            med("Computador", t(2), "°C"), med("Disco do meio", t(4), "°C"), med("HD da frente", t(7), "°C"), med("HD de trás", t(8), "°C"), med("Switch", t(9), "°C"),
            med("Tempo de ar simulado", self.t, "s"),
        ];
        if let Some(v) = self.a.ventoinhas.first() {
            r.push(med("Caudal da ventoinha", v.caudal, "m³/h"));
        }
        r
    }
}
