//! Corpos adormecidos: não custam contas, e acordam sempre que o mundo muda à volta deles.
use fisica::{colisao3::*, d3::Mundo3, mat::*, Modo};

fn caixa(m: &mut Mundo3, x: V3) -> usize {
    m.solido(Forma3::nova(0, Geo3::Convexo(Convexo::caixa(v3(0.5, 0.5, 0.5)))).atrito(0.6), 1., x, Quat::ID, V3::ZERO, V3::ZERO)
}
fn mundo() -> (Mundo3, usize) {
    let mut m = Mundo3::novo(Modo::Jogo);
    let c = m.fixo(v3(0., -0.5, 0.), Quat::ID);
    m.formas.push(Forma3::nova(c, Geo3::Convexo(Convexo::caixa(v3(20., 0.5, 20.)))).atrito(0.6));
    (m, c)
}
fn andar(m: &mut Mundo3, s: f64) {
    for _ in 0..(s * 60.) as usize {
        m.avancar(1. / 60.).unwrap();
        m.descansar(1. / 60.);
    }
}

#[test]
fn a_pilha_adormece_e_nao_se_mexe() {
    let (mut m, _) = mundo();
    let p: Vec<usize> = (0..4).map(|i| caixa(&mut m, v3(0., 0.5 + i as f64, 0.))).collect();
    andar(&mut m, 2.);
    assert!(p.iter().all(|&b| m.dorme(b)), "a pilha não adormeceu");
    let antes = m.q.clone();
    andar(&mut m, 2.);
    assert_eq!(antes, m.q);
}

#[test]
fn acorda_com_um_choque_e_cai() {
    let (mut m, _) = mundo();
    let p: Vec<usize> = (0..4).map(|i| caixa(&mut m, v3(0., 0.5 + i as f64, 0.))).collect();
    andar(&mut m, 2.);
    let b = m.solido(Forma3::esfera(0, 0.4), 5., v3(-4., 3.4, 0.), Quat::ID, v3(12., 0., 0.), V3::ZERO);
    andar(&mut m, 0.5);
    assert!(!m.dorme(p[3]) && m.pos(p[3])[0] > 0.3, "x = {}", m.pos(p[3])[0]);
    andar(&mut m, 8.);
    assert!(p.iter().all(|&c| m.dorme(c) && m.pos(c)[1] > 0.45), "devia ter voltado a parar no chão");
    assert!(m.pos(b)[1] > 0.3);
}

#[test]
fn tirar_o_apoio_acorda_tudo_o_que_esta_em_cima() {
    let (mut m, _) = mundo();
    let mesa = m.fixo(v3(0., 2., 0.), Quat::ID);
    m.formas.push(Forma3::nova(mesa, Geo3::Convexo(Convexo::caixa(v3(1., 0.1, 1.)))));
    let a = caixa(&mut m, v3(0., 2.61, 0.));
    andar(&mut m, 1.5);
    assert!(m.dorme(a));
    // esta adormece depois, numa ilha à parte, apoiada na primeira
    let b = caixa(&mut m, v3(0., 3.62, 0.));
    andar(&mut m, 2.);
    assert!(m.dorme(a) && m.dorme(b));
    m.congelar(mesa, v3(0., -1e3, 0.), Quat::ID);
    andar(&mut m, 1.5);
    assert!(m.pos(a)[1] < 0.6 && m.pos(b)[1] < 1.6, "ficaram no ar: {} {}", m.pos(a)[1], m.pos(b)[1]);
}

#[test]
fn a_plataforma_que_arranca_leva_o_que_dorme_em_cima() {
    let (mut m, _) = mundo();
    let mesa = m.fixo(v3(0., 2., 0.), Quat::ID);
    m.formas.push(Forma3::nova(mesa, Geo3::Convexo(Convexo::caixa(v3(1., 0.1, 1.)))).atrito(0.8));
    let a = caixa(&mut m, v3(0., 2.61, 0.));
    andar(&mut m, 2.);
    assert!(m.dorme(a));
    for _ in 0..120 {
        m.v[mesa] = v3(1., 0., 0.);
        m.avancar(1. / 60.).unwrap();
        m.q[7 * mesa] += 1. / 60.;
        m.descansar(1. / 60.);
    }
    assert!(m.pos(a)[0] > 1.7, "a caixa ficou para trás: {}", m.pos(a)[0]);
}

#[test]
fn numa_rampa_que_escorrega_nao_adormece() {
    let mut m = Mundo3::novo(Modo::Jogo);
    let q = Quat::eixo(V3::Z, 0.5);
    let c = m.fixo(V3::ZERO, q);
    m.formas.push(Forma3::nova(c, Geo3::Convexo(Convexo::caixa(v3(30., 0.5, 5.)))).atrito(0.2));
    let a = m.solido(Forma3::nova(0, Geo3::Convexo(Convexo::caixa(v3(0.5, 0.5, 0.5)))).atrito(0.2), 1., q.mat().v(v3(0., 1., 0.)), q, V3::ZERO, V3::ZERO);
    andar(&mut m, 1.);
    assert!(!m.dorme(a) && m.v[a].norma() > 1.);
}
