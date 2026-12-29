//! Pneu e carro contra a teoria da dinâmica de veículos.
use fisica::mat::*;
use fisica::veiculo::*;

const G: f64 = 9.81;
fn perto(a: f64, b: f64, tol: f64, nome: &str) {
    println!("  {nome}: {a:.5} (esperado {b:.5}, desvio {:.2} %)", (a / b - 1.) * 100.);
    assert!((a - b).abs() <= tol, "{nome}: obtido {a}, esperado {b}, diferença {:.2e} > {tol:.1e}", (a - b).abs());
}
fn total(c: &Carro) -> f64 { (0..c.m.n()).map(|i| c.m.massa[i]).sum() }
fn corre(c: &mut Carro, t: f64) {
    for _ in 0..(t * 60.).round() as usize {
        c.avancar(1. / 60.).unwrap();
    }
}

#[test]
fn curva_do_pneu() {
    let p = PNEU;
    let fz = 4000.;
    // rigidez na origem, por diferenças
    let e = 1e-5;
    perto(-p.forca(0., e, fz, 1.).1 / e, p.rigidez_lado(fz), 1., "rigidez de deriva");
    let pico = (1..1000).map(|i| p.forca(i as f64 * 1e-3, 0., fz, 1.).0).fold(0., f64::max);
    perto(pico, (1.1739 - 0.16395 * (fz / p.fz0 - 1.)) * fz, 1., "pico de tração");
    // travar e virar ao mesmo tempo: dentro da elipse de atrito
    let py = (1.0489 - 0.18033 * (fz / p.fz0 - 1.)) * fz;
    for i in 0..60 {
        for j in 0..60 {
            let (x, y) = p.forca(-1. + i as f64 / 30., -1. + j as f64 / 30., fz, 1.);
            assert!((x / pico).hypot(y / py) < 1.0001);
        }
    }
    // travar a fundo rouba força de lado
    assert!(p.forca(-0.5, 0.05, fz, 1.).1.abs() < 0.2 * p.forca(0., 0.05, fz, 1.).1.abs());
}

#[test]
fn em_repouso() {
    let mut c = Carro::novo(Default::default(), PNEU, plano(1.), 0.);
    let (x, y) = (c.m.pos(0)[0], c.m.pos(0)[1]);
    c.travao = 1.;
    corre(&mut c, 5.);
    perto((0..4).map(|i| c.apoio(i).fz).sum(), total(&c) * G, 1e-3, "peso nas quatro rodas");
    println!("  mexeu {:.1e} m, juntas {:.1e}", (c.m.pos(0)[0] - x).abs().max((c.m.pos(0)[1] - y).abs()), c.m.erro_juntas());
    assert!((c.m.pos(0)[0] - x).abs() < 1e-6 && (c.m.pos(0)[1] - y).abs() < 1e-6 && c.m.erro_juntas() < 1e-10);
}

#[test]
fn travado_numa_rampa() {
    let a = 0.2f64;
    let solo: Solo = Box::new(move |x, _| (a.tan() * x, v3(-a.sin(), a.cos(), 0.), 1.));
    let mut c = Carro::novo(Default::default(), PNEU, solo, 0.);
    c.travao = 1.;
    corre(&mut c, 5.);
    let x = c.m.pos(0);
    corre(&mut c, 20.);
    println!("  escorregou {:.2e} m em 20 s", (c.m.pos(0) - x).norma());
    perto((0..4).map(|i| c.apoio(i).fx).sum(), total(&c) * G * a.sin(), 0.5, "força dos pneus para não descer");
    assert!((c.m.pos(0) - x).norma() < 1e-4);
}

/// Curva constante e suave: r = V·δ/(L + K·V²), com K das rigidezes dos pneus.
#[test]
fn curva_em_regime() {
    for v in [10., 20., 30.] {
        let mut c = Carro::novo(ConfigCarro { ar: 0., ..Default::default() }, Pneu { rolamento: 0., ..PNEU }, plano(1.), v);
        let d = 0.004;
        c.angulo = Some(d);
        corre(&mut c, 8.);
        let cfg = c.cfg;
        let (l, m) = (cfg.a + cfg.b, total(&c));
        // centro de massa do carro inteiro (as rodas também pesam)
        let xg = (0..c.m.n()).map(|i| c.m.massa[i] * (c.m.quat(0).mat().tv(c.m.pos(i) - c.m.pos(0)))[0]).sum::<f64>() / m;
        let (a, b) = (cfg.a - xg, cfg.b + xg);
        // o avanço pneumático desloca o ponto onde cada eixo empurra
        let (fzf, fzr) = (m * G * b / l / 2., m * G * a / l / 2.);
        let (tf, tr) = (PNEU.avanco(0., fzf), PNEU.avanco(0., fzr));
        let (cf, cr) = (2. * PNEU.rigidez_lado(fzf), 2. * PNEU.rigidez_lado(fzr));
        let (le, ae, be) = (l - tf + tr, a - tf, b + tr);
        let v1 = c.velocidade();
        let k = m / le * (be / cf - ae / cr);
        println!("v {v1:.3} m/s, aceleração de lado {:.3} g, K {k:.6}", v1 * c.guinada() / G);
        let teoria = v1 * d / (l + k * v1 * v1);
        perto(c.guinada(), teoria, 0.02 * teoria, "velocidade de guinada");
    }
}

/// Travar a fundo com rodas bloqueadas: a força vem da curva do pneu com escorregamento −1.
#[test]
fn travagem_e_transferencia_de_carga() {
    let mut dist = vec![];
    for abs in [false, true] {
        let v0 = 27.78;
        let mut c = Carro::novo(ConfigCarro { ar: 0., ..Default::default() }, PNEU, plano(1.), v0);
        c.abs = abs;
        c.travao = 1.;
        c.cfg.travao = [6000., 6000.];
        corre(&mut c, 1.2);
        if !abs {
            // o balanço da suspensão já passou: média de 0,3 s
            let (mut s, mut frente, va) = (0., 0., c.velocidade());
            for _ in 0..18 {
                c.avancar(1. / 60.).unwrap();
                s += (0..4).map(|i| c.apoio(i).fx).sum::<f64>() / 18.;
                frente += (c.apoio(0).fz + c.apoio(1).fz) / 18.;
            }
            let a = (va - c.velocidade()) / 0.3;
            perto(a, -s / total(&c), 0.05, "desaceleração = força dos pneus / massa");
            // momento em torno do chão com todas as massas à sua altura
            let mh: f64 = (0..c.m.n()).map(|i| c.m.massa[i] * c.m.pos(i)[1]).sum();
            let mx: f64 = (0..c.m.n()).map(|i| c.m.massa[i] * (c.m.pos(i)[0] - c.m.pos(c.roda(2))[0])).sum();
            let l = c.cfg.a + c.cfg.b;
            perto(frente, (mx * G + mh * a) / l, 0.01 * frente, "carga à frente ao travar");
        }
        while c.velocidade() > 0.05 {
            c.avancar(1. / 60.).unwrap();
        }
        println!("  100-0 km/h {}: {:.2} m, desaceleração média {:.2} g", if abs { "com ABS" } else { "bloqueado" }, c.m.pos(0)[0], v0 * v0 / 2. / c.m.pos(0)[0] / G);
        dist.push(c.m.pos(0)[0]);
    }
    assert!(dist[1] < dist[0] && dist[1] > 27.78f64.powi(2) / 2. / G / 1.2);
}

/// Velocidade máxima: potência = arrasto + rolamento.
#[test]
fn velocidade_maxima() {
    let mut c = Carro::novo(Default::default(), PNEU, plano(1.), 55.);
    c.acelerador = 1.;
    corre(&mut c, 120.);
    let v = c.velocidade();
    let (k, r, p) = (c.cfg.ar, 0.01 * total(&c) * G, c.cfg.potencia);
    // o pneu escorrega um pouco para fazer força: perde-se essa fração da potência
    let s = c.apoio(2).k;
    let mut x = 60.;
    for _ in 0..50 {
        x -= (k * x * x * x + r * x - p * (1. - s)) / (3. * k * x * x + r);
    }
    println!("  {:.1} km/h, desvio de lado {:.1e} m", v * 3.6, c.m.pos(0)[2]);
    perto(v, x, 0.003 * x, "velocidade máxima");
    let t = std::time::Instant::now();
    corre(&mut c, 1.);
    println!("  {:.2} ms de cálculo por fotograma", t.elapsed().as_secs_f64() * 1e3 / 60.);
}

/// Travar a fundo a 100 km/h: a energia do carro vai quase toda para os discos.
#[test]
fn travar_aquece_os_discos() {
    let mut c = Carro::novo(Default::default(), PNEU, plano(1.), 100. / 3.6);
    let e0 = 0.5 * c.m.massa.iter().filter(|m| m.is_finite()).sum::<f64>() * (100f64 / 3.6).powi(2);
    c.travao = 1.;
    let t0 = c.discos;
    while c.velocidade() > 0.1 {
        c.avancar(1. / 60.).unwrap();
    }
    println!("carro: {:.0} kJ; discos: {:.0} kJ ({:.0} %); frente {:.0} °C, trás {:.0} °C", e0 / 1e3, c.calor / 1e3, c.calor / e0 * 100., c.discos[0] - 273., c.discos[2] - 273.);
    assert!((0.7..1.02).contains(&(c.calor / e0)) && c.discos[0] - t0[0] > 30.);
    // uma descida a travar sem parar: as pastilhas perdem força
    c.discos = [950.; 4];
    assert!(pastilha(950.) < 0.6 && pastilha(500.) == 1.);
}
