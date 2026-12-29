//! Mecânica 2D contra soluções exatas e referências independentes.
use fisica::campos::*;
use fisica::colisao2::*;
use fisica::d2::*;
use fisica::mat::*;
use fisica::ode::dp5;
use fisica::{Modo, FIXO};

fn perto(a: f64, b: f64, tol: f64, nome: &str) {
    assert!((a - b).abs() <= tol, "{nome}: obtido {a}, esperado {b}, diferença {:.2e} > {tol:.1e}", (a - b).abs());
}
fn ordem(e: &[f64]) -> Vec<f64> { e.windows(2).map(|p| (p[0] / p[1]).log2()).collect() }

#[test]
fn queda_livre_e_projetil() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.corpo(2., 1., [0., 100., 0.], [3., 4., 1.]);
    for _ in 0..240 {
        m.passo(1. / 120.).unwrap();
    }
    perto(m.q[0], 6., 1e-12, "x");
    perto(m.q[1], 100. + 8. - 9.81 * 2., 1e-11, "y");
    perto(m.contas.residuo, 0., 1e-10, "resíduo de energia");
}

/// Pêndulo largado a 90°: o período é 1,180340599 vezes o das pequenas oscilações.
#[test]
fn pendulo_de_grande_amplitude() {
    let periodo = |hz: f64| {
        let mut m = Mundo2::novo(Modo::Preciso);
        let b = m.corpo(1., 1e-9, [1., 0., 0.], [0.; 3]);
        m.junta(Junta2::Pino { a: b, ra: [-1., 0.], b: FIXO, rb: [0., 0.] });
        // passa na vertical (x = 0) a um quarto de período
        loop {
            let (x0, t0) = (m.q[0], m.t);
            m.passo(1. / hz).unwrap();
            if m.q[0] < 0. {
                return 4. * (t0 + (m.t - t0) * x0 / (x0 - m.q[0]));
            }
        }
    };
    let exato = 1.180340599 * 2. * PI * (1. / 9.81f64).sqrt();
    let e: Vec<f64> = [500., 1000., 2000.].iter().map(|&h| (periodo(h) - exato).abs()).collect();
    assert!(e[2] < 1e-5, "erros {e:?}");
}

/// Órbita com excentricidade 0,6: volta ao ponto de partida ao fim de um período. Ordem 2 e ordem 4.
#[test]
fn kepler() {
    let orbita = |n: usize, quarta: bool| {
        let mut m = Mundo2::novo(Modo::Preciso);
        m.gravidade = [0., 0.];
        // problema de dois corpos: a posição relativa segue Kepler com G·(M + m) = 1
        m.corpo(3., 1., [0., 0., 0.], [0.; 3]);
        m.corpo(1., 1., [0.4, 0., 0.], [0., 2., 0.]);
        m.dominios.push(Box::new(Gravitacao { g: 0.25, epsilon: 0. }));
        let h = 2. * PI / n as f64;
        for _ in 0..n {
            if quarta { m.passo4(h).unwrap() } else { m.passo(h).unwrap() }
        }
        ((m.q[3] - m.q[0] - 0.4).powi(2) + (m.q[4] - m.q[1]).powi(2)).sqrt()
    };
    let e2: Vec<f64> = [2000, 4000, 8000].iter().map(|&n| orbita(n, false)).collect();
    let e4: Vec<f64> = [2000, 4000, 8000].iter().map(|&n| orbita(n, true)).collect();
    println!("Kepler ordem 2: {e2:?} {:?}; ordem 4: {e4:?} {:?}", ordem(&e2), ordem(&e4));
    assert!(ordem(&e2).iter().all(|o| (o - 2.).abs() < 0.1));
    assert!(ordem(&e4).iter().all(|o| (o - 4.).abs() < 0.3));
}

/// Três corpos em figura de 8 (Chenciner e Montgomery): sem fórmula, mas volta ao início.
#[test]
fn tres_corpos_em_oito() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    let (x, y, vx, vy) = (0.97000436, -0.24308753, 0.46620368, 0.43236573);
    m.corpo(1., 1., [x, y, 0.], [vx, vy, 0.]);
    m.corpo(1., 1., [-x, -y, 0.], [vx, vy, 0.]);
    m.corpo(1., 1., [0., 0., 0.], [-2. * vx, -2. * vy, 0.]);
    m.dominios.push(Box::new(Gravitacao { g: 1., epsilon: 0. }));
    let ini = m.q.clone();
    let l0 = m.momento_angular();
    let n = 4000;
    for _ in 0..n {
        m.passo4(6.32591398 / n as f64).unwrap();
    }
    let e = m.q.iter().zip(&ini).map(|(a, b)| (a - b).abs()).fold(0., f64::max);
    perto(e, 0., 1e-6, "retorno");
    perto(m.momento_angular(), l0, 1e-13, "momento angular");
}

/// Carga num campo magnético: círculo de raio m·v/(q·B), sem ganhar energia.
#[test]
fn carga_em_campo_magnetico() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    m.corpo(2., 1., [0., 0., 0.], [3., 0., 0.]);
    m.dominios.push(Box::new(Eletromagnetismo { carga: vec![4.], k: 0., campo_e: V3::ZERO, campo_b: v3(0., 0., 1.5) }));
    let raio = 2. * 3. / (4. * 1.5);
    let e0 = m.cinetica();
    let mut dist: f64 = 0.;
    for _ in 0..20000 {
        m.passo(1e-3).unwrap();
        dist = dist.max((m.q[0].powi(2) + m.q[1].powi(2)).sqrt());
    }
    perto(dist, 2. * raio, 1e-4, "diâmetro");
    perto(m.cinetica() / e0, 1., 1e-6, "energia");
}

/// Oscilador amortecido contra a solução exata, com ordem 2.
#[test]
fn oscilador_amortecido() {
    let e: Vec<f64> = [100., 200., 400.].iter().map(|&hz: &f64| {
        let mut m = Mundo2::novo(Modo::Preciso);
        m.gravidade = [0., 0.];
        m.corpo(1., 1., [1.5, 0., 0.], [0.; 3]);
        m.dominios.push(Box::new(Molas(vec![Mola { a: FIXO, ra: V3::ZERO, b: 0, rb: V3::ZERO, repouso: 1., k: 40., c: 0.8 }])));
        for _ in 0..(3. * hz) as usize {
            m.passo(1. / hz).unwrap();
        }
        let (g, w) = (0.4, (40f64 - 0.16).sqrt());
        let x = 1. + 0.5 * (-g * 3f64).exp() * ((w * 3.).cos() + g / w * (w * 3.).sin());
        (m.q[0] - x).abs()
    }).collect();
    println!("oscilador: {e:?} {:?}", ordem(&e));
    assert!(ordem(&e).iter().all(|o| (o - 2.).abs() < 0.15) && e[2] < 1e-4);
}

// ---------- biela-manivela ----------
const R: f64 = 0.043;
const L: f64 = 0.143;
const LB: f64 = 0.045;
/// (ângulo da biela, dφ/dθ, y do pistão, dy, xg, yg, dxg, dyg)
fn geo(t: f64) -> [f64; 8] {
    let (s, c) = t.sin_cos();
    let b = (R * s / L).asin();
    let cb = b.cos();
    let db = R * c / (L * cb);
    [b, db, R * c + L * cb, -R * s - L * b.sin() * db, -R * s + LB * b.sin(), R * c + LB * cb, -R * c + LB * cb * db, -R * s - LB * b.sin() * db]
}
fn biela(rpm: f64, th: f64) -> (Mundo2, f64) {
    let w = rpm * PI / 30.;
    let g = geo(th);
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    let c = m.corpo(8., 0.02, [0., 0., th], [0., 0., w]);
    let b = m.corpo(0.55, 0.0022, [g[4], g[5], -g[0]], [g[6] * w, g[7] * w, -g[1] * w]);
    let p = m.corpo(0.4, 4e-4, [0., g[2], 0.], [0., g[3] * w, 0.]);
    m.junta(Junta2::Pino { a: c, ra: [0., 0.], b: FIXO, rb: [0., 0.] });
    m.junta(Junta2::Pino { a: c, ra: [0., R], b, rb: [0., -LB] });
    m.junta(Junta2::Pino { a: b, ra: [0., L - LB], b: p, rb: [0., 0.] });
    m.prismatica(p, FIXO, [0., g[2]], [0., 1.]);
    let (ep, ev) = m.preparar();
    assert!(ep < 1e-12 && ev < 1e-9, "montagem: {ep:.1e} {ev:.1e}");
    (m, w)
}

/// O teste que os motores de jogo falham: 6000 rpm sem atrito durante 1 s. Energia e fase.
#[test]
fn biela_manivela_6000_rpm() {
    let (_, w) = biela(6000., 0.3);
    let ief = |t: f64| { let g = geo(t); 0.02 + 0.55 * (g[6] * g[6] + g[7] * g[7]) + 0.0022 * g[1] * g[1] + 0.4 * g[3] * g[3] };
    let mut y = [0.3, w];
    dp5(|_, y, d| {
        let e = 1e-5;
        d[0] = y[1];
        d[1] = -0.5 * (ief(y[0] + e) - ief(y[0] - e)) / (2. * e) * y[1] * y[1] / ief(y[0]);
    }, 0., 1., &mut y, 1e-12, 1e-12).unwrap();
    for (hz, tol_e, tol_fase) in [(960, 1e-2, 200.), (4000, 5e-4, 11.), (16000, 5e-5, 0.7)] {
        let (mut m, _) = biela(6000., 0.3);
        let e0 = m.energia();
        let mut mx: f64 = 0.;
        for _ in 0..hz {
            m.passo(1. / hz as f64).unwrap();
            mx = mx.max((m.energia() / e0 - 1.).abs());
        }
        let fase = (m.q[2] - y[0]).to_degrees().abs();
        println!("{hz} Hz: erro máximo de energia {:.4} %, fase {fase:.2}°, Newton/passo {:.1}", mx * 100., m.est.newton as f64 / m.est.passos as f64);
        assert!(mx < tol_e && fase < tol_fase && m.erro_juntas() < 1e-11);
    }
}

/// Duplo quadrilátero (comparação IFToMM), 5 barras de 1 m e 1 kg. Erros publicados pelo Exudyn.
#[test]
fn duplo_quadrilatero() {
    let mut anterior = 0.;
    for (h, publicado) in [(1e-3, 1.143e-3), (5e-4, 2.858e-4), (2.5e-4, 7.147e-5)] {
        let mut m = Mundo2::novo(Modo::Preciso);
        let i = 1. / 12.;
        // três manivelas verticais e duas barras de ligação; a barra de cima arranca a 1 m/s
        for x in [0., 1., 2.] {
            let b = m.corpo(1., i, [x, 0.5, 0.], [0.5, 0., -1.]);
            m.junta(Junta2::Pino { a: b, ra: [0., -0.5], b: FIXO, rb: [x, 0.] });
        }
        for k in 0..2 {
            let b = m.corpo(1., i, [k as f64 + 0.5, 1., 0.], [1., 0., 0.]);
            m.junta(Junta2::Pino { a: b, ra: [-0.5, 0.], b: k, rb: [0., 0.5] });
            m.junta(Junta2::Pino { a: b, ra: [0.5, 0.], b: k + 1, rb: [0., 0.5] });
        }
        m.preparar();
        let e0 = m.energia();
        let mut mx: f64 = 0.;
        for _ in 0..(10. / h) as usize {
            m.passo(h).unwrap();
            mx = mx.max((m.energia() - e0).abs());
        }
        println!("h={h}: erro {mx:.3e} J, Exudyn {publicado:.3e} J");
        assert!(mx < 3. * publicado, "h={h}: {mx:.3e} contra {publicado:.3e}");
        if anterior > 0. {
            let o = f64::log2(anterior / mx);
            assert!((o - 2.).abs() < 0.1, "ordem {o}");
        }
        anterior = mx;
    }
}

// ---------- engrenagens ----------
/// Planetária: sol 20, planeta 15, coroa 50 fixa. Willis: braço = sol·20/(20+50).
#[test]
fn planetaria_e_willis() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    let sol = m.corpo(1., 0.1, [0., 0., 0.], [0., 0., 7.]);
    let braco = m.corpo(1., 0.1, [0., 0., 0.], [0.; 3]);
    let planeta = m.corpo(0.5, 0.05, [0.035, 0., 0.], [0.; 3]);
    m.pino(sol, FIXO, [0., 0.]);
    m.pino(braco, FIXO, [0., 0.]);
    m.pino(planeta, braco, [0.035, 0.]);
    m.engrenar(sol, 0.02, planeta, 0.015, braco, false);
    m.engrenar(planeta, 0.015, FIXO, 0.05, braco, true);
    m.preparar();
    let e0 = m.energia();
    for _ in 0..5000 {
        m.passo(1e-3).unwrap();
    }
    perto(m.q[5] / m.q[2], 20. / 70., 1e-10, "Willis");
    perto(m.energia() / e0, 1., 1e-10, "energia");
}

/// Caixa livre no espaço com um motor lá dentro: o momento angular total tem de ficar em zero.
#[test]
fn reacao_no_chassis() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    let caixa = m.corpo(10., 1., [0.; 3], [0.; 3]);
    let a = m.corpo(1., 0.01, [-0.05, 0., 0.], [0.; 3]);
    let b = m.corpo(4., 0.2, [0.1, 0., 0.], [0.; 3]);
    m.pino(a, caixa, [-0.05, 0.]);
    m.pino(b, caixa, [0.1, 0.]);
    m.engrenar(a, 0.05, b, 0.1, caixa, false);
    m.atuador(Atuador2::Rotacao { a, b: caixa, vel: 100., max: 2. });
    for _ in 0..5000 {
        m.passo(1e-3).unwrap();
    }
    let (wa, wb, wc) = (m.u[5], m.u[8], m.u[2]);
    perto(wa - wc, 100., 1e-9, "o motor chega à velocidade pedida");
    perto((wb - wc) / (wa - wc), -0.5, 1e-10, "razão");
    assert!(wc.abs() > 0.1, "a caixa tem de rodar ao contrário: {wc}");
    perto(m.momento_angular(), 0., 1e-11, "momento angular total");
    perto(m.contas.residuo / m.contas.externo, 0., 1e-7, "o trabalho do motor é toda a energia que aparece");
}

/// Cremalheira com suporte livre: a barra anda r·θ e o momento conserva-se.
#[test]
fn cremalheira() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    let s = m.corpo(5., 0.5, [0.; 3], [0.; 3]);
    let roda = m.corpo(1., 0.01, [0.; 3], [0.; 3]);
    let barra = m.corpo(2., 0.1, [0., -0.1, 0.], [0.; 3]);
    m.pino(roda, s, [0., 0.]);
    m.prismatica(barra, s, [0., -0.1], [1., 0.]);
    m.junta(Junta2::Cremalheira { a: roda, b: barra, s, e: [1., 0.], r: 0.1, c: 0. });
    m.atuador(Atuador2::Rotacao { a: roda, b: s, vel: 1e9, max: 0.5 });
    for _ in 0..1000 {
        m.passo(1e-3).unwrap();
    }
    let l = m.local(s, [m.q[6], m.q[7]]);
    perto(l[0], 0.1 * (m.q[5] - m.q[2]), 1e-11, "avanço");
    assert!(l[0] > 0.01);
    perto(m.momento_angular(), 0., 1e-11, "momento angular");
    perto(m.momento()[0].abs() + m.momento()[1].abs(), 0., 1e-11, "momento linear");
}

// ---------- contacto ----------
fn plano(modo: Modo, ang: f64, mu: f64) -> Mundo2 {
    let mut m = Mundo2::novo(modo);
    m.gravidade = [9.81 * ang.sin(), -9.81 * ang.cos()];
    let c = m.fixo([0., -0.5, 0.]);
    m.formas.push(Forma2::caixa(c, 50., 0.5).atrito(mu));
    m
}

#[test]
fn bloco_no_plano_inclinado() {
    for (modo, tol) in [(Modo::Preciso, 1e-9), (Modo::Jogo, 2e-2)] {
        for ang in [0.5f64, 0.2] {
            let mut m = plano(modo, ang, 0.3);
            m.solido(Forma2::caixa(0, 0.2, 0.1).atrito(0.3), 12.5, [0., 0.1, 0.], [0.; 3]);
            for _ in 0..480 {
                m.passo(1. / 240.).unwrap();
            }
            let a = (9.81 * (ang.sin() - 0.3 * ang.cos())).max(0.);
            println!("{modo:?} {ang}: x={} exato={} y={}", m.q[3], 2. * a, m.q[4]);
            perto(m.q[3], 2. * a, tol, "deslize");
            perto(m.q[4], 0.1, if modo == Modo::Preciso { 1e-9 } else { 5e-3 }, "altura");
        }
    }
}

/// Rolar sem escorregar: a = g·sin(α)/(1 + k), com k = 1/2 para o disco.
#[test]
fn disco_a_rolar() {
    let mut m = plano(Modo::Preciso, 0.2, 0.6);
    m.solido(Forma2::circulo(0, 0.1).atrito(0.6), 10., [0., 0.1, 0.], [0.; 3]);
    for _ in 0..480 {
        m.passo(1. / 240.).unwrap();
    }
    perto(m.q[3], 0.5 * 9.81 * 0.2f64.sin() / 1.5 * 4., 1e-9, "posição");
    perto(m.u[5], -m.u[3] / 0.1, 1e-9, "sem escorregar");
    perto(m.contas.contacto, 0., 1e-9, "o atrito estático não gasta energia");
}

/// Bola perfeita a saltar 10 s: tem de continuar a chegar à mesma altura.
#[test]
fn bola_elastica() {
    let mut m = plano(Modo::Preciso, 0., 0.);
    m.solido(Forma2::circulo(0, 0.1).atrito(0.).ressalto(1.), 30., [0., 1.1, 0.], [0.; 3]);
    m.preparar();
    let e0 = m.cinetica() + m.massa[1] * 9.81 * (m.q[4] - 0.1);
    for _ in 0..2400 {
        m.avancar(1. / 240.).unwrap();
    }
    let e = m.cinetica() + m.massa[1] * 9.81 * (m.q[4] - 0.1);
    perto(e / e0, 1., 1e-6, "energia ao fim de 10 s");
}

#[test]
fn choque_conserva_momento() {
    let mut m = Mundo2::novo(Modo::Preciso);
    m.gravidade = [0., 0.];
    m.solido(Forma2::circulo(0, 0.1).atrito(0.).ressalto(1.), 100., [0., 0., 0.], [3., 0., 0.]);
    m.solido(Forma2::circulo(0, 0.2).atrito(0.).ressalto(1.), 100., [1., 0., 0.], [-1., 0., 0.]);
    for _ in 0..200 {
        m.avancar(0.005).unwrap();
    }
    let (a, b) = (m.massa[0], m.massa[1]);
    perto(m.u[0], ((a - b) * 3. - 2. * b) / (a + b), 1e-8, "v1");
    perto(m.u[3], (2. * a * 3. - (b - a)) / (a + b), 1e-8, "v2");
}

#[test]
fn pilha_de_dez_caixas() {
    for (modo, tol) in [(Modo::Jogo, 0.03), (Modo::Preciso, 1e-6)] {
        let mut m = plano(modo, 0., 0.6);
        for i in 0..10 {
            m.solido(Forma2::caixa(0, 0.25, 0.25).atrito(0.6), 4., [if i % 2 == 0 { 0.01 } else { -0.01 }, 0.25 + 0.5 * i as f64, 0.], [0.; 3]);
        }
        let n = if modo == Modo::Jogo { 2400 } else { 240 };
        let t = std::time::Instant::now();
        for _ in 0..n {
            m.passo(1. / 240.).unwrap();
        }
        let topo = m.q[3 * 10 + 1];
        println!("{modo:?}: topo {topo:.6} (ideal 4.75), varrimentos/passo {}, falhas {}, {:?}/passo", m.est.varrimentos / m.est.passos, m.est.falhas, t.elapsed() / n);
        perto(topo, 4.75, tol, "topo da pilha");
        assert!(m.u.iter().all(|v| v.abs() < 1e-2));
        // no modo jogo a pilha inclina ~1 cm e assenta; medido em examples/pilha.rs
        assert!((m.q[30] + 0.01).abs() < if modo == Modo::Jogo { 0.02 } else { 1e-3 }, "desvio lateral {}", m.q[30]);
    }
}

/// Newton: gravar, repor e repetir tem de dar exatamente os mesmos bits.
#[test]
fn repor_da_os_mesmos_bits() {
    let mut m = plano(Modo::Jogo, 0.1, 0.4);
    for i in 0..5 {
        m.solido(Forma2::caixa(0, 0.2, 0.2), 10., [i as f64 * 0.1, 0.3 + 0.6 * i as f64, 0.2], [0.; 3]);
    }
    for _ in 0..100 {
        m.avancar(1. / 60.).unwrap();
    }
    let s = m.gravar();
    let mut corre = || {
        m.repor(&s);
        for _ in 0..100 {
            m.avancar(1. / 60.).unwrap();
        }
        m.q.iter().map(|x| x.to_bits()).collect::<Vec<_>>()
    };
    assert_eq!(corre(), corre());
}

#[test]
fn bala_nao_atravessa_parede_fina() {
    for modo in [Modo::Jogo, Modo::Preciso] {
        let mut m = Mundo2::novo(modo);
        m.gravidade = [0., 0.];
        let p = m.fixo([5., 0., 0.]);
        m.formas.push(Forma2::caixa(p, 0.005, 1.));
        m.solido(Forma2::circulo(0, 0.01), 1000., [0., 0., 0.], [900., 0., 0.]);
        for _ in 0..60 {
            m.avancar(1. / 60.).unwrap();
        }
        assert!(m.q[3] < 5., "{modo:?}: atravessou, x={}", m.q[3]);
    }
}
