//! Cena 23: um carro para conduzir, com lombas, uma pilha de caixas e marcas de pneu.
use crate::*;
use fisica::colisao3::*;
use fisica::veiculo::*;
use std::cell::Cell;
use std::rc::Rc;

/// Lombas: posição, meia largura e altura (perfil de parábola).
const LOMBAS: [(f64, f64, f64); 3] = [(40., 0.9, 0.07), (46., 0.9, 0.07), (52., 0.9, 0.07)];
const MEIA_LOMBA: f64 = 4.;
const CAIXAS: usize = 21;
const MARCAS: usize = 1500;

pub struct Conducao {
    c: Carro,
    mu: Rc<Cell<f64>>,
    pedal: [f64; 5],
    marcas: Vec<[V3; 4]>,
    rasto: [Option<[V3; 2]>; 4],
    v0: f64,
    ensaio: Option<V3>,
    distancia: f64,
    acel: V3,
}
fn prisma(perfil: &[(f64, f64)], z: f64) -> Convexo {
    let n = perfil.len();
    let v = [-z, z].iter().flat_map(|&z| perfil.iter().map(move |&(x, y)| v3(x, y, z))).collect();
    let mut f: Vec<Vec<usize>> = (0..n).map(|i| vec![i, (i + 1) % n, (i + 1) % n + n, i + n]).collect();
    f.push((0..n).rev().collect());
    f.push((n..2 * n).collect());
    Convexo::novo(v, f)
}
fn casca() -> Vec<Convexo> {
    // perfis no sentido contrário ao relógio, visto de +z
    vec![
        prisma(&[(-2.05, -0.12), (-1.9, -0.33), (1.95, -0.33), (2.15, -0.2), (2.15, 0.2), (-2.05, 0.2)], 0.62),
        prisma(&[(-2.1, 0.2), (2.2, 0.2), (2.1, 0.34), (0.95, 0.44), (-1.6, 0.46), (-2.1, 0.42)], 0.9),
        prisma(&[(-1.65, 0.46), (1., 0.44), (0.25, 0.86), (-0.85, 0.88)], 0.72),
    ]
}
impl Conducao {
    pub fn novo() -> Conducao {
        let mu = Rc::new(Cell::new(1.));
        let m2 = mu.clone();
        let solo: Solo = Box::new(move |x, z| {
            let l = LOMBAS.iter().find(|l| (x - l.0).abs() < l.1 && z.abs() < MEIA_LOMBA);
            let (h, d) = l.map_or((0., 0.), |l| { let u = (x - l.0) / l.1; (l.2 * (1. - u * u), -2. * l.2 * u / l.1) });
            (h, v3(-d, 1., 0.).unit(), m2.get())
        });
        let mut c = Carro::novo(Default::default(), PNEU, solo, 0.);
        c.com_formas(casca());
        let chao = c.m.fixo(v3(0., -0.5, 0.), Quat::ID);
        c.m.formas.push(Forma3::caixa(chao, v3(5000., 0.5, 5000.)).atrito(0.6));
        let mut resta = CAIXAS;
        for nivel in 0.. {
            for i in 0..6 - nivel {
                if resta == 0 { break; }
                let f = Forma3 { grupo: 2, ..Forma3::caixa(0, v3(0.3, 0.3, 0.3)).atrito(0.5) };
                c.m.solido(f, 55., v3(85., 0.3 + 0.6 * nivel as f64, (i as f64 - (5 - nivel) as f64 / 2.) * 0.64), Quat::ID, V3::ZERO, V3::ZERO);
                resta -= 1;
            }
            if resta == 0 { break; }
        }
        Conducao { c, mu, pedal: [0.; 5], marcas: vec![], rasto: [None; 4], v0: 0., ensaio: None, distancia: 0., acel: V3::ZERO }
    }
    fn caixas(&self) -> impl Iterator<Item = usize> + '_ { 10..self.c.m.n() }
    fn marcar(&mut self) {
        for i in 0..4 {
            let a = self.c.apoio(i);
            let desliza = a.fz > 0. && a.vs.0.hypot(a.vs.1) > 1.2 && a.k.hypot(a.ta) > 0.12;
            if !desliza {
                self.rasto[i] = None;
                continue;
            }
            let p = a.ponto + a.normal * 0.016;
            let novo = [p - a.lado * 0.1, p + a.lado * 0.1];
            match self.rasto[i] {
                Some(v) if (v[0] - novo[0]).norma() < 0.25 => {}
                Some(v) => {
                    if self.marcas.len() >= MARCAS { self.marcas.remove(0); }
                    self.marcas.push([v[0], v[1], novo[1], novo[0]]);
                    self.rasto[i] = Some(novo);
                }
                None => self.rasto[i] = Some(novo),
            }
        }
    }
}
impl Cena for Conducao {
    fn descricao(&self) -> String {
        let k = casca();
        let mut o = vec![
            geo(&Geo3::Convexo(k[0].clone()), "#2b3036", 0.3), geo(&Geo3::Convexo(k[1].clone()), "#e8622c", 0.7), geo(&Geo3::Convexo(k[2].clone()), "#1f2a33", 0.85),
        ];
        for _ in 0..4 {
            o.push(cil_z(0.344, 0.12, "#1b1d20", 0.15));
            o.push(cil_z(0.22, 0.125, "#aeb6bd", 0.7));
            o.push(caixa(v3(0.2, 0.035, 0.128), "#3b4148"));
        }
        for l in LOMBAS {
            let p: Vec<(f64, f64)> = (0..=12).map(|i| { let u = 1. - i as f64 / 6.; (u * l.1, l.2 * (1. - u * u)) }).collect();
            o.push(geo(&Geo3::Convexo(prisma(&p, MEIA_LOMBA)), "#d2a24c", 0.1));
        }
        for i in 0..CAIXAS {
            o.push(caixa(v3(0.3, 0.3, 0.3), ["#3f7fb5", "#d2a24c", "#9aa3ad"][i % 3]));
        }
        let segura = |nome: &str, teclas: &str| format!("{{\"nome\":\"{nome}\",\"segura\":[{teclas}]}}");
        let cm = vec![
            segura("Acelerar (↑ ou W)", "\"ArrowUp\",\"KeyW\""), segura("Travar, depois marcha atrás (↓ ou S)", "\"ArrowDown\",\"KeyS\""),
            segura("Esquerda (← ou A)", "\"ArrowLeft\",\"KeyA\""), segura("Direita (→ ou D)", "\"ArrowRight\",\"KeyD\""), segura("Travão de mão (X)", "\"KeyX\""),
            interruptor("ABS", true), comando("Aderência do piso", 0.1, 1., 0.05, 1., ""), botao("Ensaio: travar a fundo a 100 km/h"),
        ];
        desc(v3(-7.5, 2.9, 0.), v3(0., 0.7, 0.), Some(0.), o, cm, ",\"seguir\":0,\"linha\":0.07,\"tri\":true")
    }
    fn mudar(&mut self, i: usize, v: f64) {
        match i {
            0..=4 => {
                self.pedal[i] = v;
                if i < 2 && v > 0. { self.ensaio = None; }
            }
            5 => self.c.abs = v > 0.,
            6 => self.mu.set(v),
            _ => {
                // recomeça numa pista ao lado, livre de lombas e caixas, já lançado
                let abs = self.c.abs;
                let mu = self.mu.get();
                *self = Conducao::novo();
                self.c.abs = abs;
                self.mu.set(mu);
                let (vel, z) = (100. / 3.6, 12.);
                for b in 0..9 {
                    self.c.m.q[7 * b + 2] += z;
                    self.c.m.v[b] = v3(vel, 0., 0.);
                }
                for k in 0..4 {
                    let b = self.c.roda(k);
                    let r = PNEU.r0 - 0.005;
                    self.c.m.pi[b] = self.c.m.inercia[b].v(v3(0., 0., -vel / r));
                }
                self.ensaio = Some(self.c.m.pos(0));
            }
        }
    }
    fn avancar(&mut self, dt: f64) {
        let [frente, tras, esq, dir, mao] = self.pedal;
        let c = &mut self.c;
        let v = c.velocidade();
        // o volante mexe-se à velocidade de uma mão e vira menos quando se anda depressa
        let alvo = (esq - dir) / (1. + (v / 14.).powi(2));
        let passo = 2.2 * dt;
        c.volante += (alvo - c.volante).clamp(-passo, passo);
        c.marcha_atras = tras > 0. && v < 0.5 && self.ensaio.is_none();
        (c.acelerador, c.travao) = if c.marcha_atras { (tras, frente) } else { (frente, tras) };
        if self.ensaio.is_some() { (c.acelerador, c.travao) = (0., 1.); }
        // parado sem pedais: fica travado
        if frente + tras == 0. && v.abs() < 0.3 { c.travao = 1.; }
        c.mao = mao;
        let antes = c.m.v[0];
        if c.avancar(dt).is_err() { return; }
        self.acel = self.acel * 0.9 + (c.m.v[0] - antes) * (0.1 / dt);
        if let Some(p) = self.ensaio {
            self.distancia = (c.m.pos(0) - p).norma();
        }
        self.v0 = v;
        self.marcar();
    }
    fn quadro(&self, q: &mut Quadro) {
        let m = &self.c.m;
        for _ in 0..3 { q.corpo(m.pos(0), m.quat(0), true); }
        for i in 0..4 {
            let r = self.c.roda(i);
            for _ in 0..3 { q.corpo(m.pos(r), m.quat(r), true); }
        }
        for l in LOMBAS { q.corpo(v3(l.0, 0., 0.), Quat::ID, true); }
        for b in self.caixas() { q.corpo(m.pos(b), m.quat(b), true); }
        // quadrícula de 10 m à volta do carro, para se sentir a velocidade
        let p = m.pos(0);
        let (cx, cz) = ((p[0] / 10.).round() * 10., (p[2] / 10.).round() * 10.);
        let cor = v3(0.16, 0.19, 0.22);
        for i in -7..=7 {
            let k = i as f64 * 10.;
            q.linha(v3(cx + k, 0.008, cz - 70.), v3(cx + k, 0.008, cz + 70.), cor);
            q.linha(v3(cx - 70., 0.008, cz + k), v3(cx + 70., 0.008, cz + k), cor);
        }
        for t in &self.marcas {
            for k in [0, 2, 1, 0, 3, 2] {
                q.tri.extend([t[k][0], t[k][1], t[k][2], 0.02, 0.02, 0.022].map(|x| x as f32));
            }
        }
    }
    fn medidas(&self) -> Vec<Medida> {
        let r = self.c.m.quat(0).mat();
        let mut v = vec![
            med("Velocidade", self.c.velocidade() * 3.6, "km/h"),
            med("Aceleração para a frente", self.acel.dot(r.col(0)) / 9.81, "g"),
            med("Aceleração para o lado", self.acel.dot(r.col(2)).abs() / 9.81, "g"),
        ];
        for (i, n) in ["Peso na roda da frente, esquerda", "Peso na roda da frente, direita", "Peso na roda de trás, esquerda", "Peso na roda de trás, direita"].into_iter().enumerate() {
            v.push(med(n, self.c.apoio(i).fz / 9.81, "kg"));
        }
        v.push(med("Discos dos travões da frente", self.c.discos[0].max(self.c.discos[1]) - 273., "°C"));
        v.push(med("Força que sobra nas pastilhas", pastilha(self.c.discos[0].max(self.c.discos[1])) * 100., "%"));
        if self.distancia > 0. { v.push(med("Distância de travagem no ensaio", self.distancia, "m")); }
        v.push(cmp("Folga nas juntas", self.c.m.erro_juntas() * 1e3, 0., 1e-3, "mm"));
        v
    }
}
#[cfg(test)]
mod testes {
    use super::*;
    /// Todas as faces da carroçaria e das lombas viradas para fora.
    #[test]
    fn faces_para_fora() {
        for k in casca().into_iter().chain([prisma(&[(1., 0.), (0., 0.1), (-1., 0.)], 1.)]) {
            let c = k.v.iter().fold(V3::ZERO, |s, p| s + *p) * (1. / k.v.len() as f64);
            for f in &k.faces {
                let [a, b, d] = [k.v[f[0]], k.v[f[1]], k.v[f[2]]];
                assert!((b - a).cruz(d - a).dot(a - c) > 0.);
            }
        }
    }
    /// Conduz como uma pessoa: acelera, passa as lombas, bate nas caixas, trava, faz marcha atrás e derrapa.
    #[test]
    fn conduzir() {
        let mut s = Conducao::novo();
        let t0 = std::time::Instant::now();
        let (mut vmax, mut pior, mut n) = (0f64, 0f64, 0);
        let mut faz = |s: &mut Conducao, i: usize, v: f64, t: f64| {
            s.mudar(i, v);
            for _ in 0..(t * 60.) as usize {
                let a = std::time::Instant::now();
                s.avancar(1. / 60.);
                pior = pior.max(a.elapsed().as_secs_f64() * 1e3);
                n += 1;
                vmax = vmax.max(s.c.velocidade());
                assert!(s.c.m.q.iter().all(|x| x.is_finite()) && s.c.m.erro_juntas() < 1e-9);
            }
            println!("{i}={v}: x {:.1}, z {:.1}, y {:.2}, {:.1} km/h, falhas {}, marcas {}", s.c.m.pos(0)[0], s.c.m.pos(0)[2], s.c.m.pos(0)[1], s.c.velocidade() * 3.6, s.c.m.est.falhas, s.marcas.len());
        };
        faz(&mut s, 0, 1., 8.);
        let mexidas = s.caixas().filter(|&b| s.c.m.v[b].norma() > 0.1 || s.c.m.pos(b)[0] > 86.).count();
        println!("caixas mexidas: {mexidas}");
        assert!(mexidas > 5);
        faz(&mut s, 0, 0., 0.1);
        faz(&mut s, 1, 1., 6.);
        assert!(s.c.velocidade() < -1.);
        faz(&mut s, 1, 0., 0.1);
        faz(&mut s, 0, 1., 4.);
        faz(&mut s, 2, 1., 1.);
        faz(&mut s, 4, 1., 3.);
        assert!(!s.marcas.is_empty());
        println!("ms por fotograma: média {:.2}, pior {pior:.2}; máximo {:.0} km/h", t0.elapsed().as_secs_f64() * 1e3 / n as f64, vmax * 3.6);
        assert!((0.3..1.5).contains(&s.c.m.pos(0)[1]));
        for abs in [1., 0.] {
            let mut s = Conducao::novo();
            s.mudar(5, abs);
            s.mudar(7, 1.);
            for _ in 0..600 { s.avancar(1. / 60.); }
            println!("ensaio, ABS {abs}: {:.2} m, {:.2} km/h", s.distancia, s.c.velocidade() * 3.6);
            assert!(s.c.velocidade().abs() < 0.01 && (33. ..50.).contains(&s.distancia));
        }
    }
}
