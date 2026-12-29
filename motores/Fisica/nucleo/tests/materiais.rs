//! Metal que amolga, cordas, tecidos, asas, água em 3D e travões quentes.
use fisica::asa::*;
use fisica::colisao3::Forma3;
use fisica::d3::*;
use fisica::deformavel::*;
use fisica::fios::*;
use fisica::mat::*;
use fisica::particulas::Liquido;
use fisica::{Modo, FIXO};

fn perto(a: f64, b: f64, rel: f64, nome: &str) {
    println!("  {nome}: {a:.6} (esperado {b:.6}, desvio {:.3} %)", (a / b - 1.) * 100.);
    assert!((a / b - 1.).abs() <= rel, "{nome}: obtido {a}, esperado {b}");
}

/// Barra de cobre lançada contra uma parede (ensaio de Taylor). Os códigos de referência dão ~21,4 mm de comprimento final.
#[test]
fn barra_de_taylor() {
    let mut s = Solido::cilindro(3.2e-3, 32.4e-3, 6, 24, 8930., 117e9, 0.35);
    s.plastico = Some(Plastico { dilata: 0., funde: 1e9, ..Plastico::COBRE });
    s.chao = Some((0., 0.));
    s.v.iter_mut().for_each(|v| *v = v3(0., -227., 0.));
    let e0 = s.cinetica();
    let t = std::time::Instant::now();
    for _ in 0..80 {
        s.passo(1e-6);
    }
    let l = s.x.iter().map(|x| x[1]).fold(0., f64::max) * 1e3;
    let r = s.x.iter().map(|x| x[0].hypot(x[2])).fold(0., f64::max) * 1e3;
    println!("  {} elementos, {:?}; pé com raio {r:.2} mm (referência ~7,1); aqueceu {:.0} K", s.tet.len(), t.elapsed(), s.temp.iter().fold(0f64, |a, b| a.max(*b)) - T0);
    perto(l, 21.4, 0.03, "comprimento final (mm)");
    perto(s.energia(), e0, 0.04, "energia (J)");
    assert!((r / 7.1 - 1.).abs() < 0.12);
}

/// Puxar devagar uma barra de aço: cede a σy e, ao largar, fica com a deformação plástica.
#[test]
fn aco_cede_e_fica_comprido() {
    let puxa = |temp: f64, alonga: f64| {
        // densidade aumentada: é um ensaio lento e a inércia não conta
        let mut s = Solido::bloco(v3(0., 0., 0.), v3(0.01, 0.04, 0.01), [2, 8, 2], 7.85e6, 210e9, 0.3);
        s.plastico = Some(Plastico { dilata: 0., ..Plastico::ACO });
        s.temp.fill(temp);
        s.amortece = 4000.;
        let pontas: Vec<(usize, f64)> = (0..s.x.len()).filter(|&i| s.x[i][1] < 1e-9 || s.x[i][1] > 0.04 - 1e-9).map(|i| (i, s.x[i][1])).collect();
        let n = 1500;
        for k in 0..n {
            let e = alonga * (k + 1) as f64 / n as f64;
            for &(i, y) in &pontas {
                s.x[i][1] = y * (1. + e);
                s.v[i][1] = 0.;
            }
            s.passo(4e-6);
        }
        // tensão a meio: energia de forma tirada da deformação elástica; mais simples, o critério de cedência
        (s.amolgado.iter().sum::<f64>() / s.amolgado.len() as f64, s)
    };
    let (ep, s) = puxa(T0, 0.02);
    let sig = 250e6 + 800e6 * ep;
    perto(ep, ln(1.02) - sig / 210e9, 0.03, "deformação plástica média");
    perto(s.trabalho, 4e-6 * (250e6 * ep + 400e6 * ep * ep), 0.03, "trabalho plástico (J)");
    let (ep, _) = puxa(T0, 0.0008);
    assert!(ep < 1e-9, "abaixo da cedência volta tudo ao sítio: {ep}");
    let (_, q) = puxa(1040., 0.02);
    println!("  a 767 °C gasta {:.0} % do trabalho", q.trabalho / s.trabalho * 100.);
    assert!(q.trabalho < 0.62 * s.trabalho && q.trabalho > 0.35 * s.trabalho);
}

/// Aquecida por igual, cresce α·ΔT; o calor atravessa a barra como a teoria manda.
#[test]
fn metal_dilata_e_conduz() {
    let mut s = Solido::bloco(v3(0., 0., 0.), v3(0.01, 0.1, 0.01), [1, 10, 1], 7.85e6, 210e9, 0.3);
    s.plastico = Some(Plastico::ACO);
    s.amortece = 3000.;
    // devagar: um aquecimento instantâneo faz uma onda de choque que passa a cedência
    for k in 1..=40 {
        s.temp.fill(T0 + 10. * k as f64);
        s.passo(1e-3);
    }
    let y = s.x.iter().map(|x| x[1]);
    perto(y.clone().fold(-1., f64::max) - y.fold(1., f64::min) - 0.1, 0.1 * 12e-6 * 400., 0.02, "cresceu (m)");
    // topo a quente e base a frio: em regime, perfil direito
    s.massa.iter_mut().for_each(|m| *m /= 1000.);
    for _ in 0..4000 {
        s.conduzir(0.3, &[]);
        for i in 0..s.temp.len() {
            let k = i / 4 * 0 + (s.x[i][1] * 100. + 0.5) as usize;
            if k == 0 { s.temp[i] = 300. }
            if k >= 10 { s.temp[i] = 700. }
        }
    }
    let meio: Vec<f64> = (0..s.temp.len()).filter(|&i| (s.x[i][1] - 0.05).abs() < 0.003).map(|i| s.temp[i]).collect();
    perto(meio.iter().sum::<f64>() / meio.len() as f64, 500., 1e-3, "a meio (K)");
}

#[test]
fn cordas() {
    // catenária: corda de 1,2 m presa em pontos a 1 m
    let mut m = Malha::nova(9.81);
    m.amortece = 1.5;
    let n = m.corda(V3::ZERO, V3::X, 1.2, 60, 2e4, 0.1);
    m.agarrar(n[0], FIXO, V3::ZERO);
    m.agarrar(n[60], FIXO, V3::X);
    for _ in 0..600 {
        m.passo(1. / 60.);
    }
    // 2a·senh(1/2a) = 1,2
    let (mut lo, mut hi) = (0.1, 5.);
    for _ in 0..100 {
        let a = 0.5 * (lo + hi);
        if 2. * a * (0.5f64 / a).sinh() > 1.2 { lo = a } else { hi = a }
    }
    let a = lo;
    perto(-m.x[n[30]][1], a * ((0.5 / a).cosh() - 1.), 3e-3, "flecha da catenária (m)");
    perto(m.puxao[0][0], 0.1 * 9.81 * a, 5e-3, "puxão horizontal (N)");
    perto(m.puxao.iter().map(|p| -p[1]).sum(), 0.12 * 9.81, 1e-2, "as duas pontas seguram o peso (N)");
    // corda de guitarra: f = √(T/µ)/2L
    let mut m = Malha::default();
    let n = m.corda(V3::ZERO, V3::X, 0.99, 60, 1e4, 0.01);
    m.agarrar(n[0], FIXO, V3::ZERO);
    m.agarrar(n[60], FIXO, V3::X);
    for (k, &i) in n.iter().enumerate() {
        m.x[i][1] = 1e-3 * sen(PI * k as f64 / 60.);
    }
    let t = m.tensao(30);
    let (mut z, mut ant) = (vec![], 1.);
    for k in 0..200000 {
        m.passo(5e-6);
        let y = m.x[n[30]][1];
        if ant * y < 0. { z.push(k as f64 * 5e-6); }
        ant = y;
    }
    let mu = 0.0099;
    perto((z.len() - 1) as f64 / 2. / (z[z.len() - 1] - z[0]), (t / mu).sqrt() / 2., 5e-3, "nota da corda (Hz)");
    // parte quando o peso passa a resistência
    let mut m = Malha::nova(9.81);
    let n = m.corda(V3::ZERO, v3(0., -1., 0.), 1., 20, 2e4, 0.05);
    m.agarrar(n[0], FIXO, V3::ZERO);
    m.massa[n[20]] = 10.;
    m.fios.iter_mut().for_each(|f| f.parte = 60.);
    (0..60).for_each(|_| m.passo(1. / 60.));
    assert!(m.fios.iter().any(|f| !f.inteiro) && m.x[n[20]][1] < -2.);
}

/// Uma caixa pendurada num cabo dentro do mundo: o cabo segura o peso e a caixa oscila como um pêndulo.
#[test]
fn cabo_com_carga() {
    let mut m = Mundo3::novo(Modo::Preciso);
    let c = m.solido(Forma3::caixa(0, v3(0.1, 0.1, 0.1)), 1000., v3(0., -1.1, 0.), Quat::ID, V3::ZERO, V3::ZERO);
    m.formas.clear();
    let mut k = Malha::nova(9.81);
    let n = k.corda(V3::ZERO, v3(0., -1., 0.), 1., 12, 1e5, 0.05);
    k.agarrar(n[0], FIXO, V3::ZERO);
    k.agarrar(n[12], c, v3(0., 0.1, 0.));
    m.dominios.push(Box::new(k));
    m.v[c] = v3(0.05, 0., 0.);
    let (mut z, mut ant, mut f, mut nf) = (vec![], 0., 0., 0.);
    for i in 0..16000 {
        m.passo(1e-3).unwrap();
        let x = m.pos(c)[0];
        if ant < 0. && x >= 0. { z.push(i as f64 * 1e-3); }
        ant = x;
        f += m.dominio::<Malha>().unwrap().puxao[1][1];
        nf += 1.;
    }
    perto(f / nf, m.massa[c] * 9.81, 0.01, "força média do cabo (N)");
    // pêndulo físico: caixa de lado 0,2 a 1,1 m; L = d + I/(m·d)
    let l = 1.1 + 0.2 * 0.2 / 6. / 1.1;
    perto((z[z.len() - 1] - z[0]) / (z.len() - 1) as f64, 2. * PI * (l / 9.81f64).sqrt(), 0.01, "período (s)");
}

#[test]
fn pano_ao_vento() {
    let mut m = Malha::nova(9.81);
    m.ar = 1.2;
    let g = m.pano(V3::ZERO, v3(0., -1., 0.), v3(0., 0., 1.), 16, 16, 800., 0.2);
    for l in &g {
        m.agarrar(l[0], FIXO, m.x[l[0]]);
    }
    let t = std::time::Instant::now();
    (0..600).for_each(|_| m.passo(1. / 60.));
    println!("  {:.2} ms por fotograma", t.elapsed().as_secs_f64() / 0.6);
    perto(-m.puxao.iter().map(|p| p[1]).sum::<f64>(), 0.2 * 9.81, 0.01, "o varão segura o peso do pano (N)");
    // com vento constante fica inclinado: tan = força do vento / peso (placa a ângulo a: a força cai com cos²)
    m.vento = v3(2., 0., 0.);
    m.amortece = 0.5;
    (0..1800).for_each(|_| m.passo(1. / 60.));
    let meio = m.x[g[8][16]];
    let a = atan2(meio[0], -meio[1]);
    println!("  inclinação da ponta {:.1}°", a.to_degrees());
    assert!((8. ..50.).contains(&a.to_degrees()) && m.x.iter().all(|x| x.norma() < 2.));
}

/// Carro contra uma parede rígida a 56 km/h.
#[test]
fn carro_amolga() {
    let mut s = Malha::carro(56. / 3.6);
    s.parede = Some(2.2);
    let (e0, x0) = (s.cinetica(), s.x.clone());
    let massa: f64 = s.massa.iter().sum();
    let hab = |s: &Malha| (0..s.x.len()).filter(|&i| x0[i][0].abs() < 0.3).map(|i| s.x[i][0] * s.massa[i]).sum::<f64>() / (0..s.x.len()).filter(|&i| x0[i][0].abs() < 0.3).map(|i| s.massa[i]).sum::<f64>();
    let h0 = hab(&s);
    let (mut esmaga, mut p) = (0f64, 0.);
    let t = std::time::Instant::now();
    for _ in 0..300 {
        s.passo(1e-3);
        esmaga = esmaga.max(hab(&s) - h0);
        p = s.x.iter().map(|x| x[0]).fold(-9., f64::max) - s.x.iter().map(|x| x[0]).fold(9., f64::min);
    }
    let fica = s.fios.iter().filter(|f| f.cede < 1e9).count();
    println!("  esmagou {esmaga:.2} m, ficou com {p:.2} m de 4,40; {:.0} % da energia a amolgar; {fica} barras; {:?} para 0,3 s", s.amolgar / e0 * 100., t.elapsed());
    let cab: Vec<usize> = (0..x0.len()).filter(|&i| (-1.2..0.8).contains(&x0[i][0])).collect();
    let f = |x: &[V3]| cab.iter().map(|&i| x[i][0]).fold(-9., f64::max) - cab.iter().map(|&i| x[i][0]).fold(9., f64::min);
    println!("  habitáculo: {:.2} m antes, {:.2} m depois", f(&x0), f(&s.x));
    let px: f64 = s.v.iter().zip(&s.massa).map(|(v, m)| v[0] * m).sum();
    println!("  impulso da parede {:.0} N·s, mudança do carro {:.0} (o resto é o atrito do chão)", s.impulso_parede, massa * 56. / 3.6 - px);
    assert!((0.45..0.8).contains(&esmaga) && s.amolgar > 0.75 * e0 && f(&s.x) > 0.9 * f(&x0));
}

#[test]
fn asas() {
    // perfil de Kármán-Trefftz (bordo de fuga a 10°): solução exata por transformação conforme
    let (e, b) = (-0.1, 0.1f64);
    let r = ((1. - e) * (1. - e) + b * b).sqrt();
    let beta = (b / r).asin();
    let n = 240;
    let p: Vec<[f64; 2]> = (0..=n).map(|i| {
        let t = -beta - 2. * PI * i as f64 / n as f64;
        let (x, y) = (e + r * t.cos(), b + r * t.sin());
        // z = k·(1 + wᵏ)/(1 − wᵏ), com w = (ζ − 1)/(ζ + 1)
        let k = 2. - 10. / 180.;
        let m = (((x - 1.).powi(2) + y * y) / ((x + 1.).powi(2) + y * y)).sqrt().powf(k);
        let a = k * (y.atan2(x - 1.) - y.atan2(x + 1.));
        let (u, v) = (m * a.cos(), m * a.sin());
        let d = (1. - u) * (1. - u) + v * v;
        [k * (1. - u * u - v * v) / d, k * 2. * v / d]
    }).collect();
    let corda = p.iter().map(|q| q[0]).fold(-9., f64::max) - p.iter().map(|q| q[0]).fold(9., f64::min);
    for g in [0f64, 5., 10.] {
        let s = Perfil::novo(p.clone(), g.to_radians());
        perto(s.cl, 8. * PI * r / corda * (g.to_radians() + beta).sin(), 0.025, "sustentação exata");
        perto(s.cl_circulacao, s.cl, 0.02, "  pela circulação");
    }
    let inc = |t: f64| (Perfil::novo(naca(0., 0., t, 120), 0.05).cl - Perfil::novo(naca(0., 0., t, 120), -0.05).cl) / 0.1;
    perto(inc(0.02), 2. * PI, 0.03, "placa fina: 2π por radiano");
    perto(inc(0.12), 6.89, 0.02, "NACA 0012 (cálculo publicado ~6,9)");
    // asa elíptica: solução exata de Prandtl
    let (cl, cd, ar) = asa_finita(8., |y| (1. - y * y).max(0.).sqrt(), 2. * PI, 0.1);
    perto(cl, 2. * PI * 0.1 / (1. + 2. / ar), 1e-3, "asa elíptica");
    perto(cd, cl * cl / (PI * ar), 1e-3, "resistência induzida");
    let (cl, cd, ar) = asa_finita(8., |_| 1., 2. * PI, 0.1);
    println!("  asa retangular: eficiência {:.3}", cl * cl / (PI * ar * cd));
    assert!((0.85..1.).contains(&(cl * cl / (PI * ar * cd))));
}

/// Água em 3D: pressão no fundo de um tanque parado e frente de uma barragem a rebentar.
#[test]
fn agua_3d() {
    let e = 0.04;
    let mut l = Liquido::novo(3, e, 1000., 2.);
    l.viscosidade = 0.2;
    l.caixa(V3::ZERO, v3(0.4, 0.5, 0.4));
    l.encher(V3::ZERO, v3(0.4, 0.32, 0.4));
    (0..180).for_each(|_| l.passo(1. / 60.));
    // densidade em função da altura: a pressão tem de ser ρ·g·profundidade
    let (mut s, mut n) = ([0.; 5], 0.);
    let topo = l.x.iter().map(|x| x[1]).fold(0., f64::max) + e / 2.;
    for _ in 0..120 { l.passo(1. / 60.);
    for (x, r) in l.x.iter().zip(&l.rho) {
        if (0.08..0.32).contains(&x[0]) && (0.08..0.32).contains(&x[2]) && x[1] > 0.05 && x[1] < topo - 0.08 {
            let p = l.pressao(*r);
            for (a, b) in s.iter_mut().zip([x[1], p, x[1] * p, x[1] * x[1], 0.]) { *a += b; }
            n += 1.;
        }
    } }
    let inc = (n * s[2] - s[0] * s[1]) / (n * s[3] - s[0] * s[0]);
    perto(-inc, 9810., 0.12, "a pressão sobe por metro de profundidade (Pa/m)");
    let mut l = Liquido::novo(3, e, 1000., 3.);
    l.caixa(V3::ZERO, v3(1.6, 0.6, 0.32));
    l.encher(V3::ZERO, v3(0.4, 0.4, 0.32));
    let t = std::time::Instant::now();
    let (mut f, mut q) = (vec![], 0);
    while f.last().map_or(true, |x: &f64| *x < 1.2) {
        l.passo(1. / 240.);
        q += 1;
        f.push(l.x.iter().map(|x| x[0]).fold(0., f64::max));
    }
    println!("  {} partículas, {:.1} ms por 1/60 s", l.x.len(), t.elapsed().as_secs_f64() * 1e3 / q as f64 * 4.);
    // Martin e Moyce (1952), coluna quadrada: a frente chega a 3 larguras em t·√(2g/a) ≈ 3,1
    let quando = f.iter().position(|x| *x > 1.2).unwrap() as f64 / 240. * (2. * 9.81 / 0.4f64).sqrt();
    perto(quando, 3.1, 0.2, "chegada da frente a 3 larguras");
}
