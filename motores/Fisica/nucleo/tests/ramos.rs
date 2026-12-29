//! Eletricidade, ímanes, canos, som e átomos contra soluções conhecidas.
use fisica::atomo::*;
use fisica::central::*;
use fisica::colisao3::Forma3;
use fisica::d3::*;
use fisica::eletrico::*;
use fisica::fratura::Sorte;
use fisica::mat::*;
use fisica::som::*;
use fisica::Modo;

fn perto(a: f64, b: f64, rel: f64, nome: &str) {
    println!("  {nome}: {a:.6} (esperado {b:.6}, desvio {:.4} %)", (a / b - 1.) * 100.);
    assert!((a / b - 1.).abs() <= rel, "{nome}: obtido {a}, esperado {b}");
}

#[test]
fn circuitos() {
    // RC: carga até 1 − 1/e ao fim de RC
    let mut c = Circuito::novo(3);
    c.por(Peca::Fonte { dc: 10., amp: 0., f: 0. }, 1, 0);
    c.por(Peca::Resistencia(1000.), 1, 2);
    let k = c.por(Peca::Condensador(1e-4), 2, 0);
    for _ in 0..1000 {
        c.passo(1e-4).unwrap();
    }
    perto(c.r[k].v, 10. * (1. - (-1f64).exp()), 1e-3, "condensador ao fim de RC");
    // RLC: a corrente é V/|Z|
    let (l, cap, r) = (0.01, 1e-5, 5.);
    let f = 1. / (2. * PI * (l * cap as f64).sqrt());
    for (x, nome) in [(1., "corrente na ressonância"), (1.5, "corrente a 1,5 vezes a ressonância")] {
        let mut c = Circuito::novo(4);
        c.por(Peca::Fonte { dc: 0., amp: 10., f: f * x }, 1, 0);
        c.por(Peca::Resistencia(r), 1, 2);
        c.por(Peca::Bobina { l, r: 0. }, 2, 3);
        c.por(Peca::Condensador(cap), 3, 0);
        let mut mx = 0f64;
        for i in 0..40000 {
            c.passo(2e-6).unwrap();
            if i > 30000 {
                mx = mx.max(c.r[1].i.abs());
            }
        }
        let w = 2. * PI * f * x;
        perto(mx, 10. / r.hypot(w * l - 1. / (w * cap)), 2e-3, nome);
        let soma: f64 = c.r.iter().map(|r| r.energia).sum();
        assert!(soma.abs() < 1e-9 * c.r[1].energia, "a energia dos ramos soma zero (Tellegen): {soma}");
    }
}

#[test]
fn motor_eletrico() {
    let mut m = MotorEletrico::novo(12.);
    let mut calor = 0.;
    for _ in 0..200000 {
        let i0 = m.corrente();
        m.passo(1e-5).unwrap();
        calor += 0.8 * 0.5 * (i0 * i0 + m.corrente().powi(2)) * 1e-5;
    }
    // V = R·i + K·ω  e  K·i = carga + b·ω
    let w = (12. * m.k / 0.8 - m.carga) / (m.k * m.k / 0.8 + m.atrito);
    perto(m.w, w, 1e-6, "rotação com carga (rad/s)");
    let saiu = calor + m.trabalho + m.calor_atrito + 0.5 * m.inercia * m.w * m.w + m.c.guardada();
    perto(saiu, -m.c.r[0].energia, 1e-3, "energia da pilha (J)");
    m.carga = 1.;
    for _ in 0..100000 {
        m.passo(1e-5).unwrap();
    }
    perto(m.corrente(), 12. / 0.8, 1e-6, "corrente com o veio preso (A)");
}

#[test]
fn imanes() {
    let f = |d: f64| {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        let a = m.solido(Forma3::esfera(0, 0.005), 7500., V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO);
        let b = m.solido(Forma3::esfera(0, 0.005), 7500., v3(d, 0., 0.), Quat::ID, V3::ZERO, V3::ZERO);
        m.formas.clear();
        m.dominios.push(Box::new(Imanes { l: vec![Iman { corpo: a, m: V3::X * 0.5 }, Iman { corpo: b, m: V3::X * 0.5 }], campo: V3::ZERO }));
        (m, b)
    };
    // dois ímanes alinhados: F = 3µ₀m²/(2πd⁴)
    let (mut m, b) = f(0.05);
    m.passo(1e-6).unwrap();
    perto(-m.v[b][0] * m.massa[b] / 1e-6, 3. * MU0 * 0.25 / (2. * PI * 0.05f64.powi(4)), 1e-5, "força entre dois ímanes (N)");
    // tortos e a rodar: energia, momento e momento angular ficam
    let (mut m, b) = f(0.06);
    m.q[7 * b + 3..7 * b + 7].copy_from_slice(&Quat::eixo(v3(1., 1., 1.), 0.6).0);
    m.v[b] = v3(0., 0.35, 0.1);
    m.preparar();
    let (e0, l0, w0) = (m.energia(), m.momento_angular(), m.potencial());
    for _ in 0..4000 {
        m.passo(5e-6).unwrap();
    }
    println!("  energia {:.2e} (potencial {w0:.2e}), dL {:.1e}", (m.energia() - e0) / w0.abs(), (m.momento_angular() - l0).norma() / l0.norma());
    assert!(((m.energia() - e0) / w0).abs() < 1e-4 && (m.momento_angular() - l0).norma() < 1e-6 * l0.norma());
}

#[test]
fn inducao_trava_e_aquece() {
    let mut s = Inducao { m: 1.2, massa: 0.05, espiras: 400., raio: 0.02, resistencia: 5., indutancia: 5e-3, mola: 12., z: 0.05, v: 0., i: 0., calor: 0. };
    let e0 = s.energia();
    for _ in 0..200000 {
        s.passo(1e-5);
    }
    perto(s.energia() + s.calor, e0, 1e-9, "movimento + corrente + calor (J)");
    println!("  calor {:.1} % da energia", s.calor / e0 * 100.);
    assert!(s.calor > 0.3 * e0);
}

#[test]
fn canos() {
    // valores do diagrama de Moody
    perto(atrito_darcy(1000., 1e-4), 0.064, 1e-12, "laminar");
    perto(atrito_darcy(1e5, 0.), 0.01799, 2e-3, "liso, Re 1e5");
    perto(atrito_darcy(1e8, 1e-3), 0.0196, 5e-3, "rugoso, Re 1e8");
    // Hagen-Poiseuille: Δp = 32µLv/d²
    let (mu, l, d, v) = (0.1, 2., 0.01, 0.2);
    perto(perda_no_cano(900., mu, v, l, d, 0.), 32. * mu * l * v / (d * d), 1e-12, "óleo num cano fino (Pa)");
}

#[test]
fn central_fecha_a_conta() {
    let mut c = Central::nova();
    for _ in 0..60 * 60 {
        c.passo(1. / 60.);
    }
    let (entra, sai) = c.contas();
    println!("  jato {:.2} m/s, {:.0} rpm, {:.2} A, filamento {:.0} K, turbina {:.0} W, lâmpada {:.0} W", c.jato(), c.w * 30. / PI, c.i, c.t, c.turbina(), c.i * c.i * c.resistencia());
    for (n, x) in DESTINOS.iter().zip(sai) {
        println!("    {n}: {:.2} %", x / entra * 100.);
    }
    perto(sai.iter().sum(), entra, 1e-9, "soma dos destinos (J)");
    // regime: altura = atrito + jato
    let v = c.q / c.area();
    perto(0.5 * 1000. * c.jato().powi(2) + perda_no_cano(1000., 1e-3, v, c.comprimento, c.diametro, c.rugosidade), 1000. * 9.81 * c.altura, 1e-3, "Bernoulli com atrito (Pa)");
    assert!((2000. ..3300.).contains(&c.t), "a lâmpada tem de brilhar: {} K", c.t);
    // a melhor velocidade das pás é metade da do jato
    let mut melhor = (0., 0.);
    let vj = c.jato();
    for i in 1..100 {
        c.w = i as f64 / 100. * vj / c.raio;
        if c.turbina() > melhor.0 {
            melhor = (c.turbina(), i as f64 / 100.);
        }
    }
    perto(melhor.1, 0.5, 1e-9, "velocidade das pás / jato no máximo");
}

/// Simula a barra por diferenças finitas, sem saber nada de modos, e conta a frequência.
#[test]
fn som_da_barra() {
    let b = Barra { mat: SONOROS[0], l: 0.2, esp: 0.005, larg: 0.03 };
    let n = 101;
    let dx = b.l / (n - 1) as f64;
    let k2 = b.mat.e * b.esp * b.esp / 12. / b.mat.densidade;
    let dt = 0.2 * dx * dx / k2.sqrt();
    let m = b.modos();
    // começa na forma do 1.º modo
    let mut u: Vec<f64> = (0..n).map(|i| Barra::forma(&m[0], i as f64 / (n - 1) as f64)).collect();
    let mut v = vec![0.; n];
    let (mut ant, mut z, mut t) = (u[0], vec![], 0.);
    while z.len() < 21 {
        // momento fletor zero nas pontas; força por diferença do momento (conserva a energia)
        let mut mo = vec![0.; n];
        for i in 1..n - 1 {
            mo[i] = (u[i - 1] - 2. * u[i] + u[i + 1]) / (dx * dx);
        }
        for i in 0..n {
            let a = if i > 0 { mo[i - 1] } else { 0. };
            let c = if i + 1 < n { mo[i + 1] } else { 0. };
            let meia = if i == 0 || i == n - 1 { 0.5 } else { 1. };
            v[i] -= dt * k2 * (a - 2. * mo[i] + c) / (dx * dx) / meia;
        }
        for i in 0..n {
            u[i] += dt * v[i];
        }
        t += dt;
        if ant * u[0] < 0. {
            z.push(t + dt * u[0] / (ant - u[0]));
        }
        ant = u[0];
    }
    perto(10. / (z[20] - z[0]), m[0].f, 2e-3, "1.º modo do aço (Hz)");
    perto(m[1].f / m[0].f, 2.7565, 1e-4, "2.º modo / 1.º (inarmónico)");
    let s = b.tocar(0.01, 0.5, 1e-4, 48000., 0.5);
    let pico = |s: &[f32]| s.iter().fold(0f32, |a, x| a.max(x.abs()));
    assert!(s.iter().all(|x| x.is_finite()) && pico(&s[..2000]) > 1e-4 && pico(&s[22000..]) < pico(&s[..2000]));
}

#[test]
fn hidrogenio() {
    for n in 1..5 {
        for l in 0..n {
            let o = Orbital::novo(n, l, 0);
            let e = -13.605693 * REDUZIDA / (n * n) as f64;
            let r = (3 * n * n - l * (l + 1)) as f64 / 2.;
            println!("  n={n} l={l}: {:.5} eV (exato {e:.5}), raio médio {:.4} (exato {r})", o.energia, o.raio_medio());
            assert!((o.energia / e - 1.).abs() < 1e-4 && (o.raio_medio() / r - 1.).abs() < 1e-3);
        }
    }
    // riscas de Balmer medidas no laboratório (convertidas para o vazio)
    for (de, nm) in [(3, 656.47), (4, 486.27), (5, 434.17)] {
        perto(risca(de, 2), nm, 2e-4, "risca de Balmer (nm)");
    }
    let (o, mut s) = (Orbital::novo(2, 1, 0), Sorte(5));
    let p: Vec<V3> = (0..20000).map(|_| o.medir(&mut s).0).collect();
    perto(p.iter().map(|x| x.norma()).sum::<f64>() / 2e4, 5., 0.02, "raio médio de 20 000 medições em 2p");
    perto(p.iter().map(|x| (x[1] / x.norma()).powi(2)).sum::<f64>() / 2e4, 0.6, 0.02, "forma da orbital 2p: média de cos²");
}

#[test]
fn radioatividade() {
    let mut r = Radioativo::novo(40000, vec![1., 3., f64::INFINITY], 9);
    for _ in 0..400 {
        r.passo(0.005);
    }
    let (a, b) = r.exato();
    perto(r.quantos(0) as f64 / 4e4, a, 0.02, "ao fim de 2 meias-vidas");
    perto(r.quantos(1) as f64 / 4e4, b, 0.02, "filho (Bateman)");
}
