//! Molas, limites de força, juntas que copiam outras e leitura de reações, contra contas feitas à mão.
use fisica::{d3::*, mat::*, Modo, FIXO};

const G: f64 = 9.81;
fn corpo(m: &mut Mundo3, massa: f64, x: V3) -> usize { m.corpo(massa, M3::ID * (massa * 0.1), x, Quat::ID, V3::ZERO, V3::ZERO) }
fn andar(m: &mut Mundo3, s: f64) {
    for _ in 0..(s * 60.).round() as usize {
        m.avancar(1. / 60.).unwrap();
    }
}
/// Reação média durante um segundo, das juntas dadas.
fn reacao(m: &mut Mundo3, js: std::ops::Range<usize>) -> (V3, V3) {
    m.medir = true;
    m.zerar_reacoes();
    andar(m, 1.);
    let k = 1. / m.reac_tempo;
    js.fold((V3::ZERO, V3::ZERO), |s, j| (s.0 + m.reacoes[j][0] * k, s.1 + m.reacoes[j][1] * k))
}
fn perto(a: f64, b: f64, tol: f64, que: &str) { assert!((a - b).abs() <= tol, "{que}: deu {a}, devia dar {b}"); }

#[test]
fn a_dobradica_segura_o_peso_e_o_motor_o_binario() {
    for modo in [Modo::Jogo, Modo::Preciso] {
        let mut m = Mundo3::novo(modo);
        // barra de 3 kg com o centro a 2 m do eixo, na horizontal, segura por um travão
        let b = corpo(&mut m, 3., v3(2., 0., 0.));
        let e = m.revoluta(b, FIXO, V3::ZERO, V3::Z);
        let n = m.juntas.len();
        let t = m.atuador(Atuador3::Motor { c: Coord3::Roda(e), vel: 0., max: 1000. });
        andar(&mut m, 1.);
        let (f, bin) = reacao(&mut m, 0..n);
        perto(f[1], 3. * G, 1e-3, "força vertical");
        perto(f[0], 0., 1e-3, "força horizontal");
        // em torno do centro da barra, a força no eixo faz -r×F; o travão faz +m·g·r
        perto(bin[2], -2. * 3. * G, 1e-3, "binário das juntas no centro");
        perto(m.reac_atuadores[t] / m.reac_tempo, 2. * 3. * G, 1e-3, "binário do travão");
        assert!(m.pos(b)[1].abs() < 1e-3, "a barra descaiu {}", m.pos(b)[1]);
    }
}

#[test]
fn a_reacao_conta_com_os_contactos_e_atuadores_do_resto() {
    // pêndulo duplo parado: a de cima segura as duas massas
    let mut m = Mundo3::novo(Modo::Jogo);
    let a = corpo(&mut m, 2., v3(0., -1., 0.));
    let b = corpo(&mut m, 5., v3(0., -2., 0.));
    m.rotula(a, FIXO, V3::ZERO);
    m.rotula(b, a, v3(0., -1., 0.));
    let r = reacao(&mut m, 0..1).0[1];
    perto(r, 7. * G, 1e-3, "rótula de cima");
    perto(m.reacoes[1][0][1] / m.reac_tempo, 5. * G, 1e-3, "rótula de baixo");
}

#[test]
fn a_mola_para_no_equilibrio_e_respeita_a_forca_maxima() {
    for (max, desce) in [(1e9, 2. * G / 500.), (10., f64::NAN)] {
        let mut m = Mundo3::novo(Modo::Jogo);
        let b = corpo(&mut m, 2., V3::ZERO);
        m.prismatica(b, FIXO, V3::ZERO, V3::Y);
        let c = Coord3::desliza(&m.poses(), b, FIXO, V3::ZERO, V3::Y);
        m.atuador(Atuador3::Mola { c, alvo: 0., k: 500., am: 40., max });
        andar(&mut m, 2.);
        let v = m.v[b][1];
        andar(&mut m, 2.);
        if desce.is_nan() {
            // 10 N não aguentam 19,6 N: cai com a diferença
            perto((m.v[b][1] - v) / 2., -(G - 10. / 2.), 1e-6, "aceleração com a mola no limite");
        } else {
            perto(m.pos(b)[1], -desce, 1e-5, "equilíbrio da mola");
        }
    }
}

#[test]
fn a_mola_muito_rija_nao_rebenta() {
    let mut m = Mundo3::novo(Modo::Jogo);
    let b = corpo(&mut m, 0.01, v3(1., 0., 0.));
    let e = m.revoluta(b, FIXO, V3::ZERO, V3::Z);
    m.atuador(Atuador3::Mola { c: Coord3::Roda(e), alvo: 1., k: 1e7, am: 0., max: 1e12 });
    andar(&mut m, 3.);
    let p = m.poses();
    let a = e.angulo(&p, 1.);
    perto(a, 1., 0.02, "ângulo pedido");
}

#[test]
fn a_mimica_liga_rodas_calhas_e_as_duas_misturadas() {
    let mut m = Mundo3::novo(Modo::Jogo);
    m.gravidade = V3::ZERO;
    let mao = m.fixo(V3::ZERO, Quat::ID);
    let braco = corpo(&mut m, 1., v3(0., 1., 0.));
    let d1 = corpo(&mut m, 0.1, v3(0.5, 2., 0.));
    let d2 = corpo(&mut m, 0.1, v3(-0.5, 2., 0.));
    let roda = m.revoluta(braco, mao, V3::ZERO, V3::Z);
    m.prismatica(d1, braco, v3(0.5, 2., 0.), V3::X);
    m.prismatica(d2, braco, v3(-0.5, 2., 0.), V3::X);
    let p = m.poses();
    let (c1, c2) = (Coord3::desliza(&p, d1, braco, v3(0.5, 2., 0.), V3::X), Coord3::desliza(&p, d2, braco, v3(-0.5, 2., 0.), V3::X));
    m.junta(Junta3::Mimica { c1: c2, c2: c1, razao: -1., desvio: 0. });
    // cremalheira: um dedo anda 0,1 m por radiano do braço (quatro corpos diferentes não, mas três sim)
    m.junta(Junta3::Mimica { c1, c2: Coord3::Roda(roda), razao: 0.1, desvio: 0. });
    m.atuador(Atuador3::Motor { c: Coord3::Roda(roda), vel: 2., max: 1e6 });
    andar(&mut m, 2.);
    let p = m.poses();
    let v = |c: Coord3| c.linha(&p, &mut 4., 1., &mut Linha3::default());
    perto(v(Coord3::Roda(roda)), 4., 0.02, "ângulo do braço");
    perto(v(c1), 0.1 * v(Coord3::Roda(roda)), 1e-9, "dedo 1");
    perto(v(c2), -v(c1), 1e-9, "dedo 2");
    assert!(m.erro_juntas() < 1e-9);
}

#[test]
fn a_mimica_passa_a_forca_nos_dois_sentidos() {
    // dois pesos em roldanas ligadas 1:2 equilibram-se quando os binários batem certo
    let mut m = Mundo3::novo(Modo::Jogo);
    let a = corpo(&mut m, 4., v3(1., 0., 0.));
    let b = corpo(&mut m, 2., v3(10. - 1., 0., 0.));
    let ea = m.revoluta(a, FIXO, V3::ZERO, V3::Z);
    let eb = m.revoluta(b, FIXO, v3(10., 0., 0.), V3::Z);
    m.junta(Junta3::Mimica { c1: Coord3::Roda(ea), c2: Coord3::Roda(eb), razao: 0.5, desvio: 0. });
    andar(&mut m, 0.5);
    perto(m.pos(a)[1], 0., 1e-6, "equilíbrio 1:2");
}

#[test]
fn massas_de_75_para_1_e_de_1000_para_1_nao_esticam_a_corrente() {
    for razao in [75., 1000.] {
        let mut m = Mundo3::novo(Modo::Jogo);
        let mut antes = FIXO;
        for i in 0..8 {
            let b = corpo(&mut m, 1., v3(0.5 + i as f64, 0., 0.));
            m.rotula(b, antes, v3(i as f64, 0., 0.));
            antes = b;
        }
        let peso = corpo(&mut m, razao, v3(8.5, 0., 0.));
        m.rotula(peso, antes, v3(8., 0., 0.));
        let mut pior: f64 = 0.;
        for _ in 0..300 {
            m.avancar(1. / 60.).unwrap();
            pior = pior.max(m.erro_juntas());
        }
        assert!(pior < 1e-6, "razão {razao}: as juntas abriram {pior} m");
        assert!(m.pos(peso).norma() < 8.6 && m.pos(peso).n2().is_finite());
    }
}

#[test]
fn a_carga_pesada_em_contacto_com_a_garra_leve() {
    use fisica::colisao3::*;
    // 75 kg pousados numa base de 1 kg que está presa por uma mola
    let mut m = Mundo3::novo(Modo::Jogo);
    let cx = |t: V3, r: f64| Forma3::nova(0, Geo3::Convexo(Convexo::caixa(t))).atrito(r);
    let base = m.solido(cx(v3(1., 0.1, 1.), 0.8), 1. / 0.8, V3::ZERO, Quat::ID, V3::ZERO, V3::ZERO);
    m.prismatica(base, FIXO, V3::ZERO, V3::Y);
    let c = Coord3::desliza(&m.poses(), base, FIXO, V3::ZERO, V3::Y);
    let t = m.atuador(Atuador3::Mola { c, alvo: 0., k: 20000., am: 2000., max: 1e9 });
    let peso = m.solido(cx(v3(0.5, 0.5, 0.5), 0.8), 75., v3(0., 0.61, 0.), Quat::ID, V3::ZERO, V3::ZERO);
    andar(&mut m, 4.);
    perto(m.pos(peso)[1] - m.pos(base)[1], 0.6, 0.02, "o peso assenta na base");
    m.zerar_reacoes();
    andar(&mut m, 1.);
    perto(m.reac_atuadores[t] / m.reac_tempo, 76. * G, 1., "força na mola");
}

#[test]
fn uma_corrente_leve_com_carga_pesada_nao_ganha_energia() {
    // elos finos de 1 kg e carga de 500 kg: a corrente esticada vibra muito mais depressa do que a carga baloiça
    for modo in [Modo::Jogo, Modo::Preciso] {
        let mut m = Mundo3::novo(modo);
        let mut antes = FIXO;
        for i in 0..10 {
            let b = m.corpo(1., M3::diag(0.0211, 0.0006, 0.0211), v3(0., -0.5 * (i as f64 + 0.5), 0.), Quat::ID, V3::ZERO, V3::ZERO);
            m.rotula(b, antes, v3(0., -0.5 * i as f64, 0.));
            antes = b;
        }
        let c = m.corpo(500., M3::ID * 83., v3(0., -5.5, 0.), Quat::ID, v3(1., 0., 0.2), V3::ZERO);
        m.rotula(c, antes, v3(0., -5., 0.));
        let e0 = m.energia();
        for k in 0..15 * 60 {
            m.avancar(1. / 60.).unwrap();
            let ganho = m.energia() - e0;
            assert!(ganho < 1., "{modo:?}: ganhou {ganho} J aos {} s", k / 60);
        }
        assert!(m.erro_juntas() < 1e-6);
        assert!(m.pos(c).norma() > 5.3, "a carga saltou para {:?}", m.pos(c));
    }
}
