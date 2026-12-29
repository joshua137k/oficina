//! Mecânica 3D contra soluções exatas e casos publicados.
use fisica::campos::*;
use fisica::colisao3::*;
use fisica::d3::*;
use fisica::mat::*;
use fisica::ode::dp5;
use fisica::{Modo, FIXO};

fn perto(a: f64, b: f64, tol: f64, nome: &str) {
    assert!((a - b).abs() <= tol, "{nome}: obtido {a}, esperado {b}, diferença {:.2e} > {tol:.1e}", (a - b).abs());
}
fn ordem(e: &[f64]) -> Vec<f64> { e.windows(2).map(|p| (p[0] / p[1]).log2()).collect() }

/// Efeito Dzhanibekov: rotação instável do eixo do meio. Meio período exato 2,753084 s; E e L não podem mudar.
#[test]
fn dzhanibekov() {
    let corre = |hz: f64, dur: f64| {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = V3::ZERO;
        m.corpo(1., M3::diag(1., 2., 3.), V3::ZERO, Quat::ID, V3::ZERO, v3(0.01, 10., 0.01));
        let (e0, l0) = (m.energia(), m.momento_angular());
        for _ in 0..(dur * hz).round() as usize {
            m.passo(1. / hz).unwrap();
        }
        (m.omega(0), m.energia() / e0 - 1., (m.momento_angular() - l0).norma() / l0.norma())
    };
    let mut y = [0.01, 10., 0.01];
    dp5(|_, w, d| {
        d[0] = (2. - 3.) * w[1] * w[2];
        d[1] = (3. - 1.) * w[2] * w[0] / 2.;
        d[2] = (1. - 2.) * w[0] * w[1] / 3.;
    }, 0., 2., &mut y, 1e-13, 1e-14).unwrap();
    let e: Vec<f64> = [1000., 2000., 4000.].iter().map(|&h| (corre(h, 2.).0 - v3(y[0], y[1], y[2])).norma()).collect();
    println!("Dzhanibekov: erro {e:?}, ordem {:?}", ordem(&e));
    assert!(ordem(&e).iter().all(|o| (o - 2.).abs() < 0.1));
    let (_, de, dl) = corre(60., 10.);
    println!("60 Hz, 10 s: dE/E {de:.1e}, dL/L {dl:.1e}");
    assert!(de.abs() < 1e-12 && dl < 1e-12);
}

/// Pião pesado (Brüls, Cardona e Arnold, 2012), com a referência em coordenadas do pivô.
#[test]
fn piao_pesado() {
    let i = M3::diag(0.234375, 0.46875, 0.234375);
    let (x, w0, g) = (V3::Y, v3(0., 150., -4.61538), v3(0., 0., -9.81));
    let ip = i + (M3::ID - M3::externo(x, x)) * 15.;
    let mut y = [1., 0., 0., 0., w0[0], w0[1], w0[2]];
    dp5(|_, y, d| {
        let (q, w) = (Quat::de(y), V3::de(&y[4..]));
        let dq = q.vezes(Quat([0., w[0], w[1], w[2]]));
        let t = ip.v(w).cruz(w) + x.cruz(q.unit().mat().tv(g) * 15.);
        let a = ip.inv().v(t);
        for k in 0..4 {
            d[k] = 0.5 * dq.0[k];
        }
        d[4..].copy_from_slice(&a.0);
    }, 0., 1., &mut y, 1e-13, 1e-13).unwrap();
    let xr = Quat::de(&y).unit().mat().v(x);
    let e: Vec<f64> = [500., 1000., 2000.].iter().map(|&hz: &f64| {
        let mut m = Mundo3::novo(Modo::Preciso);
        m.gravidade = g;
        let b = m.corpo(15., i, x, Quat::ID, w0.cruz(x), w0);
        m.junta(Junta3::Rotula { a: b, ra: -x, b: FIXO, rb: V3::ZERO });
        for _ in 0..hz as usize {
            m.passo(1. / hz).unwrap();
        }
        assert!(m.erro_juntas() < 1e-11);
        (m.pos(b) - xr).norma()
    }).collect();
    println!("pião: erro {e:?}, ordem {:?}", ordem(&e));
    assert!(ordem(&e).iter().all(|o| (o - 2.).abs() < 0.1));
}

/// Biela-manivela espacial (comparação IFToMM): manivela, biela com rótula e cardan, cursor.
#[test]
fn biela_espacial() {
    let corre = |hz: usize| {
        let (pa, pb, pc) = (v3(0., 0.1, 0.12), v3(0., 0.1, 0.2), v3(0.2, 0., 0.));
        let ex = (pc - pb).unit();
        let ez = (pb - ex * pb.dot(ex)).unit();
        let ey = ez.cruz(ex);
        let r = M3::colunas(ex, ey, ez);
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
        let e0 = m.energia();
        let mut mx: f64 = 0.;
        for _ in 0..5 * hz {
            m.passo(1. / hz as f64).unwrap();
            mx = mx.max((m.energia() - e0).abs());
        }
        (m.pos(cur)[0], mx)
    };
    let r: Vec<(f64, f64)> = [250, 500, 1000, 2000].iter().map(|&h| corre(h)).collect();
    let d: Vec<f64> = r.windows(2).map(|w| (w[0].0 - w[1].0).abs()).collect();
    let e: Vec<f64> = r.iter().map(|x| x.1).collect();
    println!("biela espacial: x(5 s) = {:.6}, ordem x {:?}, erro de energia {e:?}, ordem {:?}", r[3].0, ordem(&d), ordem(&e));
    assert!((ordem(&d)[1] - 2.).abs() < 0.25 && (ordem(&e)[2] - 2.).abs() < 0.2);
}

/// Engrenagem cónica (eixos a 90°) numa caixa livre: razão certa e momento angular total zero.
#[test]
fn engrenagem_conica_em_caixa_livre() {
    let mut m = Mundo3::novo(Modo::Preciso);
    m.gravidade = V3::ZERO;
    let c = m.corpo(10., M3::diag(1., 1.2, 1.4), V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO);
    let a = m.corpo(1., M3::diag(0.02, 0.01, 0.01), v3(-0.2, 0., 0.), Quat::ID, V3::ZERO, V3::ZERO);
    let b = m.corpo(1., M3::diag(0.02, 0.04, 0.02), v3(0., 0.2, 0.), Quat::ID, V3::ZERO, V3::ZERO);
    let e1 = m.revoluta(a, c, v3(-0.2, 0., 0.), V3::X);
    let e2 = m.revoluta(b, c, v3(0., 0.2, 0.), V3::Y);
    m.engrenar(e1, 0.05, e2, 0.1);
    m.atuador(Atuador3::Rotacao { e: e1, vel: 60., min: -1., max: 1. });
    for _ in 0..4000 {
        m.passo(1e-3).unwrap();
    }
    let p = Poses::de(&m.q);
    let rel = |b: usize, e: V3| { let w = p.rot(b, m.omega(b)) - p.rot(c, m.omega(c)); w.dot(p.rot(c, e)) };
    println!("ω entrada {:.6}, saída {:.6}, caixa {:?}, L {:?}", rel(a, V3::X), rel(b, V3::Y), m.omega(c), m.momento_angular());
    perto(rel(a, V3::X), 60., 1e-8, "entrada");
    perto(rel(b, V3::Y), -30., 1e-8, "saída");
    assert!(m.omega(c).norma() > 0.1);
    perto(m.momento_angular().norma(), 0., 1e-10, "momento angular");
}

#[test]
fn orbita_inclinada_3d() {
    let mut m = Mundo3::novo(Modo::Preciso);
    m.gravidade = V3::ZERO;
    let (dp, dv) = (v3(1., 0., 0.), v3(0., 0.6, 0.8));
    m.corpo(1., M3::ID, dp * 0.5, Quat::ID, dv * 0.5, V3::ZERO);
    m.corpo(1., M3::ID, dp * -0.5, Quat::ID, dv * -0.5, V3::ZERO);
    m.dominios.push(Box::new(Gravitacao { g: 0.5, epsilon: 0. }));
    for _ in 0..4000 {
        m.passo4(2. * PI / 4000.).unwrap();
    }
    perto((m.pos(0) - m.pos(1) - dp).norma(), 0., 1e-9, "a órbita circular fecha");
}

// ---------- contacto ----------
fn chao(modo: Modo, g: V3, mu: f64) -> Mundo3 {
    let mut m = Mundo3::novo(modo);
    m.gravidade = g;
    let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
    m.formas.push(Forma3::caixa(c, v3(40., 0.5, 40.)).atrito(mu));
    m
}

/// Deslizar em várias direções: a distância não pode depender da direção (cone, não pirâmide).
#[test]
fn cone_de_atrito_sem_direcao_preferida() {
    let exato = 0.5 * 9.81 * (0.5f64.sin() - 0.3 * 0.5f64.cos()) * 1.;
    for modo in [Modo::Preciso, Modo::Jogo] {
        for a in [0., 0.4, 0.785, 1.3] {
            let dir = v3(f64::cos(a), 0., f64::sin(a));
            let mut m = chao(modo, dir * (9.81 * 0.5f64.sin()) + v3(0., -9.81 * 0.5f64.cos(), 0.), 0.3);
            let b = m.solido(Forma3::caixa(0, v3(0.2, 0.05, 0.2)).atrito(0.3), 100., v3(0., 0.05, 0.), Quat::ID, V3::ZERO, V3::ZERO);
            for _ in 0..240 {
                m.passo(1. / 240.).unwrap();
            }
            let p = m.pos(b);
            let d = v3(p[0], 0., p[2]);
            println!("{modo:?} {a}: distância {:.9} (exato {exato:.9}), desvio {:.1e}, falhas {}", d.norma(), (d - dir * d.dot(dir)).norma(), m.est.falhas);
            perto(d.norma(), exato, if modo == Modo::Preciso { 1e-6 } else { 0.03 }, "distância");
            perto((d - dir * d.dot(dir)).norma(), 0., if modo == Modo::Preciso { 1e-6 } else { 0.01 }, "desvio");
        }
    }
}

#[test]
fn esfera_a_rolar_e_bola_elastica() {
    let mut m = chao(Modo::Preciso, v3(9.81 * 0.2f64.sin(), -9.81 * 0.2f64.cos(), 0.), 0.6);
    let b = m.solido(Forma3::esfera(0, 0.1).atrito(0.6), 100., v3(0., 0.1, 0.), Quat::ID, V3::ZERO, V3::ZERO);
    for _ in 0..480 {
        m.passo(1. / 240.).unwrap();
    }
    perto(m.pos(b)[0], 0.5 * 9.81 * 0.2f64.sin() / 1.4 * 4., 1e-6, "rolar: a = 5/7 g sin α");
    let mut m = chao(Modo::Preciso, v3(0., -9.81, 0.), 0.);
    let b = m.solido(Forma3::esfera(0, 0.1).atrito(0.).ressalto(1.), 100., v3(0., 1.1, 0.), Quat::ID, V3::ZERO, V3::ZERO);
    m.preparar();
    let e0 = m.massa[b] * 9.81;
    for _ in 0..1200 {
        m.avancar(1. / 240.).unwrap();
    }
    perto((m.cinetica() + m.massa[b] * 9.81 * (m.pos(b)[1] - 0.1)) / e0, 1., 1e-6, "energia da bola ao fim de 5 s");
}

/// Resistência ao rolamento: a = (5/7)·g·b/r, para e fica parada; numa rampa só arranca acima de tan α = b/r.
#[test]
fn bola_que_para_sozinha() {
    let (r, b, v0) = (0.1, 0.004, 1.);
    for (modo, tol) in [(Modo::Preciso, 1e-3), (Modo::Jogo, 0.01)] {
        let mut m = chao(modo, v3(0., -9.81, 0.), 0.6);
        let c = m.solido(Forma3::esfera(0, r).atrito(0.6).rolamento(b), 100., v3(0., r, 0.), Quat::ID, v3(v0 * 0.6, 0., v0 * 0.8), v3(v0 * 0.8 / r, 0., -v0 * 0.6 / r));
        for _ in 0..240 * 5 {
            m.passo(1. / 240.).unwrap();
        }
        let p = m.pos(c);
        let exato = v0 * v0 / (2. * 5. / 7. * 9.81 * b / r);
        println!("{modo:?}: parou a {:.5} m (exato {exato:.5}), velocidade {:.1e}, resíduo de energia {:.1e}", p[0].hypot(p[2]), m.v[c].norma(), m.contas.residuo);
        perto(p[0].hypot(p[2]), exato, tol * exato, "distância até parar");
        assert!(m.v[c].norma() < 1e-6);
        for (racio, anda) in [(0.95, false), (1.05, true)] {
            let a = (racio * b / r).atan();
            let mut m = chao(modo, v3(9.81 * a.sin(), -9.81 * a.cos(), 0.), 0.6);
            let c = m.solido(Forma3::esfera(0, r).atrito(0.6).rolamento(b), 100., v3(0., r, 0.), Quat::ID, V3::ZERO, V3::ZERO);
            for _ in 0..480 {
                m.passo(1. / 240.).unwrap();
            }
            println!("  rampa a {racio} do limite: andou {:.2e} m", m.pos(c)[0]);
            assert_eq!(m.pos(c)[0] > 1e-3, anda);
        }
    }
}

#[test]
fn pilha_3d() {
    for (modo, tol, passos) in [(Modo::Jogo, 0.02, 1200), (Modo::Preciso, 1e-5, 120)] {
        let mut m = chao(modo, v3(0., -9.81, 0.), 0.6);
        for i in 0..6 {
            m.solido(Forma3::caixa(0, v3(0.25, 0.25, 0.25)).atrito(0.6), 500., v3(0.01 * (i % 2) as f64, 0.25 + 0.5 * i as f64, 0.), Quat::ID, V3::ZERO, V3::ZERO);
        }
        let t = std::time::Instant::now();
        for _ in 0..passos {
            m.passo(1. / 240.).unwrap();
        }
        println!("{modo:?}: topo {:.6} (ideal 2.75), varrimentos/passo {}, falhas {}, {:?}/passo", m.pos(6)[1], m.est.varrimentos / m.est.passos, m.est.falhas, t.elapsed() / passos);
        perto(m.pos(6)[1], 2.75, tol, "topo");
        assert!(m.v.iter().all(|v| v.norma() < 0.02));
    }
}

/// Um monte de formas diferentes a cair: nada atravessa o chão, nada explode, a energia só desce.
#[test]
fn monte_de_formas() {
    let mut m = chao(Modo::Jogo, v3(0., -9.81, 0.), 0.5);
    for i in 0..40 {
        let k = i as f64;
        let x = v3(((i % 4) as f64 - 1.5) * 0.45, 0.6 + 0.35 * k / 2., ((i / 4 % 3) as f64 - 1.) * 0.45);
        let f = match i % 4 {
            0 => Forma3::esfera(0, 0.15),
            1 => Forma3::caixa(0, v3(0.15, 0.1, 0.2)),
            2 => Forma3::capsula(0, v3(-0.12, 0., 0.), v3(0.12, 0., 0.), 0.1),
            _ => Forma3::convexo(0, Convexo::cilindro(0.15, 0.1, 10)),
        };
        m.solido(f, 300., x, Quat::eixo(v3(1., k, 2.), k), V3::ZERO, V3::ZERO);
    }
    m.preparar();
    let e0 = m.energia();
    let mut mx = e0;
    for _ in 0..360 {
        m.avancar(1. / 60.).unwrap();
        mx = mx.max(m.energia());
    }
    let baixo = (1..m.n()).map(|i| m.pos(i)[1]).fold(9., f64::min);
    let vmax = m.v.iter().map(|v| v.norma()).fold(0., f64::max);
    println!("mais baixo {baixo:.4}, velocidade máxima no fim {vmax:.3}, energia {e0:.1} -> {:.1} (máx {mx:.1}), penetração máxima {:.4}", m.energia(), m.est.penetracao_max);
    // as esferas e cápsulas que saem do monte continuam a rolar: não há resistência ao rolamento
    assert!(baixo > 0.08 && mx <= e0 * 1.0001 && vmax < 3.);
}
