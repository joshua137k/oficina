//! Motor de 4 cilindros: gás contra termodinâmica exata, corpos contra o modelo de 1 grau de liberdade.
use fisica::mat::*;
use fisica::motor::*;
use fisica::Modo;

#[test]
fn orificio_sonico_e_continuo() {
    // valor de tabela: ar a 1 bar e 300 K, 1 cm², escoamento sónico
    let m = orificio(1e-4, 1e5, 300., 1e4, 1.4);
    assert!((m - 0.02334).abs() < 1e-5, "{m}");
    let c = (2f64 / 2.4).powf(3.5) * 1e5;
    assert!((orificio(1e-4, 1e5, 300., c * 0.999999, 1.4) / orificio(1e-4, 1e5, 300., c * 1.000001, 1.4) - 1.).abs() < 1e-6);
}

/// Derivada de y do pistão e inércia equivalente do mecanismo (referência de 1 grau de liberdade).
fn geo(c: &Config, th: f64, i: usize) -> (f64, f64, f64) {
    let (s, k) = (LADO[i] * th.sin(), LADO[i] * th.cos());
    let b = (c.r * s / c.l).asin();
    let db = c.r * k / (c.l * b.cos());
    let dy = -c.r * s - c.l * b.sin() * db;
    let (gx, gy) = (-c.r * k + c.lb * b.cos() * db, -c.r * s - c.lb * b.sin() * db);
    (c.r * k + c.l * b.cos(), dy, 0.55 * (gx * gx + gy * gy) + 0.0022 * db * db + 0.4 * dy * dy)
}

/// RK4 conjunto de [θ, ω] e do gás.
fn um_gdl(w0: f64, carga: f64, dur: f64, n: usize) -> (f64, f64) {
    let c = Config::default();
    let mut g = Gas::novo(c.clone(), 0, fisica::FIXO, [5, 6, 7, 8], 0.);
    let ief = |t: f64| I_CAMBOTA + (0..4).map(|i| geo(&c, t, i).2).sum::<f64>();
    let (mut th, mut w) = (0f64, w0);
    let h = dur / n as f64;
    for _ in 0..n {
        let f = |g: &Gas, th: f64, w: f64, y: &Y| {
            let k: [(f64, f64, f64); 4] = std::array::from_fn(|i| geo(&c, th, i));
            let v = std::array::from_fn(|i| c.volume(k[i].0));
            let dv = std::array::from_fn(|i| -c.area() * k[i].1 * w);
            let t: f64 = (0..4).map(|i| -(y[3 * i] * 287. * y[3 * i + 1] / v[i] - c.p_atm) * c.area() * k[i].1).sum();
            let e = 1e-5;
            let dw = (t - carga - 0.5 * (ief(th + e) - ief(th - e)) / (2. * e) * w * w) / ief(th);
            (w, dw, g.rhs(th, w, &v, &dv, y))
        };
        g.regular_faisca(th, w);
        let y0 = g.y;
        let mais = |k: &Y, x: f64| -> Y { std::array::from_fn(|j| y0[j] + x * k[j]) };
        let a = f(&g, th, w, &y0);
        let b = f(&g, th + h / 2. * a.0, w + h / 2. * a.1, &mais(&a.2, h / 2.));
        let d = f(&g, th + h / 2. * b.0, w + h / 2. * b.1, &mais(&b.2, h / 2.));
        let e = f(&g, th + h * d.0, w + h * d.1, &mais(&d.2, h));
        let t0 = th;
        th += h / 6. * (a.0 + 2. * b.0 + 2. * d.0 + e.0);
        w += h / 6. * (a.1 + 2. * b.1 + 2. * d.1 + e.1);
        for j in 0..NG {
            g.y[j] = y0[j] + h / 6. * (a.2[j] + 2. * b.2[j] + 2. * d.2[j] + e.2[j]);
        }
        let v = std::array::from_fn(|i| c.volume(geo(&c, th, i).0));
        g.acontecimentos(t0, th, &v);
    }
    (th, w)
}

#[test]
fn nove_corpos_contra_um_grau_de_liberdade() {
    let w0 = 3000. * PI / 30.;
    let (a, r) = (um_gdl(w0, 100., 0.12, 16000), um_gdl(w0, 100., 0.12, 32000));
    println!("referência θ={:.6} (convergida a {:.1e} rad) ω={:.4}", r.0, (a.0 - r.0).abs(), r.1);
    let mut e = vec![];
    for hz in [1000, 2000, 4000, 8000] {
        let mut c = Motor4::novo(Modo::Preciso, 3000., false);
        c.sem_atrito = true;
        c.carga = 100.;
        for _ in 0..(0.12 * hz as f64) as usize {
            c.passo(1. / hz as f64).unwrap();
        }
        let g = c.gas_ref();
        let pistoes = c.m.contas.externo + 100. * c.angulo();
        // trabalho do gás relativo à atmosfera
        let atm: f64 = (0..4).map(|i| c.cfg.p_atm * (c.cfg.volume(altura(&c.cfg, c.angulo(), i)) - c.cfg.volume(altura(&c.cfg, 0., i)))).sum();
        let gas = g.y[CONT + 2] - atm;
        e.push((c.angulo() - r.0).to_degrees().abs());
        println!("{hz} Hz: erro do ângulo {:.4}°, trabalho gás {gas:.3} J, pistões {pistoes:.3} J ({:+.3} %)", e.last().unwrap(), 100. * (pistoes / gas - 1.));
        if hz == 4000 {
            // medido: 0,103 %, a descer com ordem 2
            assert!((pistoes / gas - 1.).abs() < 1.5e-3);
            assert!(*e.last().unwrap() < 0.5);
        }
    }
    let o = (e[1] / e[2]).log2();
    assert!((o - 2.).abs() < 0.3, "ordem {o}");
}

/// Nada de energia a aparecer ou a desaparecer dentro do gás em 20 ciclos.
#[test]
fn saldo_de_energia_do_gas() {
    let mut m = Motor4::novo(Modo::Preciso, 3000., false);
    m.banco = Some(3000. * PI / 30.);
    let u0 = m.gas_ref().energia_do_gas();
    for _ in 0..4000 * 8 / 10 {
        m.passo(1. / 4000.).unwrap();
    }
    let g = m.gas_ref();
    let c = &g.y[CONT..];
    let falta = g.energia_do_gas() - u0 - (c[0] - c[1] - c[2] + c[3]);
    println!("calor {:.0} J, paredes {:.0} J, trabalho {:.0} J, entalpia {:.0} J, por explicar {falta:.2} J ({:.4} %)", c[0], c[1], c[2], c[3], 100. * falta / c[0]);
    assert!((falta / c[0]).abs() < 1e-3);
}

/// Banco de ensaio: binário e pressão máxima de um 2.0 atmosférico.
#[test]
fn curva_de_binario() {
    for rpm in [1500., 3000., 4500., 6000.] {
        let mut m = Motor4::novo(Modo::Preciso, rpm, false);
        let w = rpm * PI / 30.;
        m.banco = Some(w);
        let h = 0.05 / w;
        for _ in 0..(12. * 4. * PI / 0.05) as usize {
            m.passo(h).unwrap();
        }
        let p = m.gas_ref().mem.iter().map(|x| x.p_max).fold(0., f64::max) / 1e5;
        println!("{rpm} rpm: {:.0} N·m, {:.0} kW, p_max {p:.0} bar", m.binario, m.binario * w / 1e3);
        assert!((115. ..210.).contains(&m.binario), "{}", m.binario);
        assert!((40. ..90.).contains(&p));
    }
}

/// Bloco solto: com o motor a acelerar, o bloco roda ao contrário e o momento angular total não muda.
#[test]
fn bloco_livre_reage() {
    let mut m = Motor4::novo(Modo::Preciso, 3000., true);
    m.m.dominio::<fisica::campos::Molas>().unwrap().0.clear();
    let l0 = m.m.momento_angular();
    for _ in 0..400 {
        m.passo(1. / 4000.).unwrap();
    }
    let l = m.m.momento_angular();
    println!("L: {l0:.6} -> {l:.6}, bloco a {:.3} rad/s, {:.0} rpm", m.m.u[3 * m.bloco + 2], m.rpm());
    assert!((l / l0 - 1.).abs() < 1e-10);
    assert!(m.m.u[3 * m.bloco + 2] < -0.05);
}

/// Parado, arranca com o motor de arranque, pega sozinho, e sem faísca acaba por parar.
#[test]
fn arranca_e_para() {
    let mut m = Motor4::novo(Modo::Jogo, 0., true);
    m.gas().borboleta = 0.12;
    m.arranque = true;
    for _ in 0..60 {
        m.avancar(1. / 60., 0.08).unwrap();
    }
    m.arranque = false;
    for _ in 0..120 {
        m.avancar(1. / 60., 0.08).unwrap();
    }
    let vivo = m.rpm();
    m.gas().ignicao = false;
    m.gas().borboleta = 0.;
    for _ in 0..600 {
        m.avancar(1. / 60., 0.08).unwrap();
    }
    println!("a trabalhar: {vivo:.0} rpm; sem faísca: {:.2} rpm; bloco x={:.4} θ={:.4}", m.rpm(), m.m.q[3 * m.bloco], m.m.q[3 * m.bloco + 2]);
    assert!(vivo > 500., "não pegou: {vivo}");
    assert!(m.rpm().abs() < 5., "não parou: {}", m.rpm());
}

/// Os corpos em 3D têm de dar o mesmo que no plano, porque o motor é simétrico. E o bloco solto treme.
#[test]
fn motor_em_3d_igual_ao_plano() {
    use fisica::motor3::*;
    // o integrador de rotações em 3D é de 2.ª ordem: com metade do passo a diferença tem de cair para ~1/4
    let dif = |hz: f64| {
        let mut a = Motor4::novo(Modo::Preciso, 3000., false);
        let mut b = Motor43::novo(Modo::Preciso, 3000., false);
        (a.carga, b.carga) = (80., 80.);
        for _ in 0..(0.12 * hz) as usize {
            a.passo(1. / hz).unwrap();
            b.passo(1. / hz).unwrap();
        }
        println!("{hz} Hz: ângulo plano {:.5}, 3D {:.5} rad; rpm {:.3} e {:.3}; juntas {:.1e} m", a.angulo(), b.angulo(), a.rpm(), b.rpm(), b.m.erro_juntas());
        assert!(b.m.erro_juntas() < 1e-10);
        (a.angulo() - b.angulo()).abs()
    };
    let d = [dif(4000.), dif(8000.), dif(16000.)];
    println!("diferença {d:.5?}: cai {:.2} e {:.2} vezes", d[0] / d[1], d[1] / d[2]);
    assert!(d[0] / d[1] > 3. && d[1] / d[2] > 3. && d[2] < 4e-3);
    let mut c = Motor43::novo(Modo::Preciso, 3000., true);
    let mut mx = [0f64; 3];
    for _ in 0..1200 {
        c.passo(1. / 4000.).unwrap();
        let w = c.m.omega(c.bloco);
        (0..3).for_each(|k| mx[k] = mx[k].max(w[k].abs()));
    }
    println!("bloco nos apoios: roda no máximo {mx:.4?} rad/s, vibra {:.2} mm", c.m.pos(c.bloco).norma() * 1e3);
    assert!(mx[2] > 0.01 && mx[2] < 5. && c.m.pos(c.bloco).norma() < 0.02);
}
