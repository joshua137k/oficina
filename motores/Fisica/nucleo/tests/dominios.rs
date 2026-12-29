//! Luz, quântica, calor, moléculas, fluidos e deformáveis contra leis conhecidas.
use fisica::calor::*;
use fisica::colisao2::*;
use fisica::d2::*;
use fisica::deformavel::*;
use fisica::fratura::Sorte;
use fisica::mat::*;
use fisica::ondas::*;
use fisica::particulas::*;
use fisica::{Modo, FIXO};

fn perto(a: f64, b: f64, rel: f64, nome: &str) {
    println!("{nome}: {a:.6e} (esperado {b:.6e}, {:+.3} %)", 100. * (a / b - 1.));
    assert!((a / b - 1.).abs() < rel, "{nome}: obtido {a}, esperado {b}");
}

// ---------- luz ----------
/// Impulso de luz a bater em vidro (n = 1,5): Fresnel diz que reflete 4 % da energia.
#[test]
fn reflexao_de_fresnel() {
    let mut l = Luz::nova(1200, 5, 1., 0);
    let nx = l.nx;
    for j in 0..5 {
        for i in 0..nx {
            let c = j * nx + i;
            if i >= 700 {
                l.eps[c] = 2.25;
            }
            // onda plana para a direita: Hy = −Ez, desfasada meia célula e meio passo
            let g = |x: f64| (-((x - 350.) / 40.).powi(2)).exp();
            l.ez[c] = g(i as f64);
            l.hy[c] = -g(i as f64 + 0.5 - 0.25);
        }
    }
    let borda = |l: &mut Luz| for i in 0..nx {
        l.ez[i] = l.ez[2 * nx + i];
        l.ez[4 * nx + i] = l.ez[2 * nx + i];
    };
    let pico = |l: &Luz, a: usize, b: usize| (a..b).map(|i| l.ez[2 * nx + i]).fold(0f64, |m, x| if x.abs() > m.abs() { x } else { m });
    for _ in 0..1300 {
        l.passo();
        borda(&mut l);
    }
    perto(pico(&l, 0, 690), -0.2, 0.01, "amplitude refletida");
    perto(pico(&l, 710, 1190), 0.8, 0.01, "amplitude transmitida");
}

/// Dupla fenda com luz: o primeiro máximo tem de estar a sin θ = λ/d.
#[test]
fn dupla_fenda_com_luz() {
    let (nx, ny) = (520, 700);
    let mut l = Luz::nova(nx, ny, 1., 30);
    let (lambda, d, larg, parede) = (16., 64., 12., 90);
    for j in 0..ny {
        let y = j as f64 - ny as f64 / 2.;
        if (y.abs() - d / 2.).abs() > larg / 2. {
            for k in 0..3 {
                l.metal[j * nx + parede + k] = true;
            }
        }
    }
    let raio = 370.;
    let mut soma = vec![0.; 121];
    for p in 0..2600 {
        l.passo();
        for j in 1..ny - 1 {
            l.ez[j * nx + 45] += 0.5 * (2. * PI * l.t / lambda).sin() * (l.t / 60.).min(1.);
        }
        if p > 1800 {
            for (k, s) in soma.iter_mut().enumerate() {
                let a = (k as f64 * 0.25).to_radians();
                let (x, y) = (parede as f64 + raio * a.cos(), ny as f64 / 2. + raio * a.sin());
                let e = l.ez[y.round() as usize * nx + x.round() as usize];
                *s += e * e;
            }
        }
    }
    // mínimo entre 5° e 11°, máximo entre 10° e 20°
    let ang = |k: usize| k as f64 * 0.25;
    let mx = (44..76).max_by(|&a, &b| soma[a].total_cmp(&soma[b])).unwrap();
    let mn = (16..46).min_by(|&a, &b| soma[a].total_cmp(&soma[b])).unwrap();
    println!("máximo a {:.2}° (teoria {:.2}°), mínimo a {:.2}° (teoria {:.2}°), contraste {:.3}", ang(mx), (lambda / d).asin().to_degrees(), ang(mn), (lambda / d / 2.).asin().to_degrees(), soma[mn] / soma[0]);
    assert!((ang(mx) - (lambda / d).asin().to_degrees()).abs() < 1.);
    assert!((ang(mn) - (lambda / d / 2.).asin().to_degrees()).abs() < 1.);
    assert!(soma[mn] < 0.1 * soma[0]);
}

#[test]
fn fotoes() {
    // sódio: função de trabalho 2,28 eV. Violeta (400 nm) arranca eletrões, vermelho (700 nm) não.
    let w = 2.28 * CARGA_E;
    perto(fotoeletrico(400e-9, w).unwrap() / CARGA_E, 0.8196, 1e-3, "eletrão arrancado (eV)");
    assert!(fotoeletrico(700e-9, w).is_none());
    perto(compton(0., PI) / 2., 2.42631e-12, 1e-5, "comprimento de onda de Compton");
}

// ---------- quântica ----------
/// Pacote livre: alarga segundo σ(t) = σ√(1 + (ħt/2mσ²)²) e a probabilidade total fica em 1.
#[test]
fn pacote_livre_alarga() {
    let mut o = Onda::nova(1024, 1, 0.1, 1., 1.);
    o.pacote(-10., 0., 1., f64::INFINITY, 3., 0.);
    for _ in 0..500 {
        o.passo(0.01);
    }
    let m = |o: &Onda, p: i32, c: f64| (0..1024).map(|i| (o.x(i) - c).powi(p) * o.densidade(i)).sum::<f64>() * o.dx;
    let x = m(&o, 1, 0.);
    perto(x, 5., 1e-9, "posição média = v·t");
    perto(m(&o, 2, x).sqrt(), (1f64 + 2.5 * 2.5).sqrt(), 1e-9, "largura");
    assert!((o.norma() - 1.).abs() < 1e-12);
}

/// Efeito de túnel: atravessa uma barreira mais alta do que a sua energia, com a probabilidade da fórmula exata.
#[test]
fn efeito_de_tunel() {
    let (e, v0, a) = (0.5f64, 0.6f64, 2.);
    let mut o = Onda::nova(8192, 1, 0.1, 1., 1.);
    for i in 0..8192 {
        if o.x(i) >= -0.001 && o.x(i) < a - 0.001 {
            o.v[i] = v0;
        }
    }
    o.pacote(-150., 0., 30., f64::INFINITY, 1., 0.);
    for _ in 0..6000 {
        o.passo(0.05);
    }
    let t: f64 = (0..8192).filter(|&i| o.x(i) > a).map(|i| o.densidade(i)).sum::<f64>() * o.dx;
    // média da fórmula exata sobre a distribuição de energias do pacote
    let formula = |k: f64| {
        let e = k * k / 2.;
        let q = 2. * (v0 - e);
        let s = if q > 0. { (q.sqrt() * a).sinh().powi(2) } else { -((-q).sqrt() * a).sin().powi(2) };
        1. / (1. + v0 * v0 * s / (4. * e * (v0 - e)))
    };
    let (mut n, mut s) = (0., 0.);
    for i in -400..=400 {
        let dk = i as f64 / 400. * 6. / 60.;
        let p = (-(dk * 60.).powi(2) / 2.).exp();
        n += p;
        s += p * formula(1. + dk);
    }
    println!("energia {e}, barreira {v0}: a física clássica daria 0 %");
    perto(t, s / n, 0.02, "probabilidade de atravessar");
}

/// Eletrões um a um na dupla fenda. Sem ver por onde passam há riscas; se se souber a fenda, desaparecem.
#[test]
fn dualidade_onda_particula() {
    let (nx, ny) = (256, 256);
    let corre = |abertas: [bool; 2]| {
        let mut o = Onda::nova(nx, ny, 0.25, 1., 1.);
        for j in 0..ny {
            let y = o.y(j);
            let fenda = (abertas[0] && (y - 3.).abs() < 0.8) || (abertas[1] && (y + 3.).abs() < 0.8);
            if !fenda {
                for i in 88..92 {
                    o.v[j * nx + i] = 100.;
                }
            }
        }
        o.margens(24, 6.);
        o.pacote(-18., 0., 2.5, 4., 5., 0.);
        let mut ecra = vec![0.; ny];
        for _ in 0..1000 {
            o.passo(0.015);
            for (e, c) in ecra.iter_mut().zip(o.corrente(215)) {
                *e += c * 0.015 * o.dx;
            }
        }
        ecra
    };
    let duas = corre([true, true]);
    let (a, b) = (corre([true, false]), corre([false, true]));
    let soma: Vec<f64> = a.iter().zip(&b).map(|(x, y)| x + y).collect();
    // riscas: λ = 2π/5, distância 6, ecrã a ~31 → espaçamento λL/d
    let contraste = |p: &[f64]| {
        let c = &p[ny / 2 - 24..ny / 2 + 25];
        let (mx, mn) = (c.iter().cloned().fold(0., f64::max), c.iter().cloned().fold(f64::INFINITY, f64::min));
        (mx - mn) / (mx + mn)
    };
    let mut s = Sorte(5);
    let mut hist = vec![0.; ny];
    for _ in 0..20000 {
        hist[sortear(duas.iter().copied(), &mut s)] += 1.;
    }
    let meio = |p: &[f64]| p[ny / 2 - 2..ny / 2 + 3].iter().sum::<f64>();
    let total: f64 = duas.iter().sum();
    println!("contraste: duas fendas {:.3}, sabendo a fenda {:.3}; centro: onda {:.4}, 20000 eletrões {:.4}", contraste(&duas), contraste(&soma), meio(&duas) / total, meio(&hist) / 20000.);
    assert!(contraste(&duas) > 0.8 && contraste(&soma) < 0.5);
    assert!((meio(&duas) / total - meio(&hist) / 20000.).abs() < 0.01);
    // no centro as duas ondas somam em fase: 4 vezes uma fenda, e não 2 vezes
    perto(meio(&duas) / meio(&soma), 2., 0.1, "interferência construtiva no centro");
}

// ---------- calor ----------
/// NAFEMS T3: barra de 0,1 m com uma ponta a 0 °C e a outra a 100·sin(πt/40). Aos 32 s, a x = 0,08 m: 36,60 °C.
#[test]
fn nafems_t3() {
    let n = 101;
    let mut c = Chapa::nova(n, 1, 0.001, 0., 35., 7200. * 440.5);
    c.fixa[0] = true;
    c.fixa[n - 1] = true;
    let dt = 0.05;
    for p in 1..=640 {
        c.t[n - 1] = 100. * (PI * p as f64 * dt / 40.).sin();
        c.passo(dt);
    }
    perto(c.t[80], 36.60, 0.003, "temperatura (°C)");
}

#[test]
fn chapa_isolada_conserva_calor() {
    let mut c = Chapa::nova(40, 30, 0.01, 300., 50., 3.6e6);
    c.t[15 * 40 + 20] = 2000.;
    for j in 0..30 {
        c.k[j * 40 + 10] = 0.1;
    }
    let e = c.energia();
    for _ in 0..200 {
        c.passo(5.);
    }
    assert!((c.energia() / e - 1.).abs() < 1e-10, "{}", c.energia() / e - 1.);
}

/// Placa ao sol no espaço: a radiação equilibra a 1361·α = 2·ε·σ·T⁴.
#[test]
fn equilibrio_por_radiacao() {
    let mut r = Rede::default();
    let espaco = r.corpo(2.7, f64::INFINITY);
    let p = r.corpo(100., 900.);
    r.trocas.push(Troca::Radiacao { a: p, b: espaco, ea: 2. });
    for _ in 0..20000 {
        r.aquecer(p, 1361. * 1.);
        r.passo(1.);
    }
    perto(r.t[p], (1361. / (2. * SIGMA)).powf(0.25), 5e-3, "temperatura de equilíbrio (K)");
}

// ---------- moléculas ----------
#[test]
fn gas_de_moleculas() {
    let mut s = Sorte(11);
    let l = 40.;
    let mut m = Moleculas::novas(3, 512, v3(l, l, l), 2., &mut s);
    for _ in 0..4000 {
        m.passo(0.004);
    }
    let e0 = m.energia();
    m.impulso_paredes = 0.;
    let (t0, mut temp, mut n) = (m.t, 0., 0.);
    for _ in 0..30000 {
        m.passo(0.004);
        temp += m.temperatura();
        n += 1.;
    }
    println!("deriva de energia {:.2e}", m.energia() / e0 - 1.);
    assert!((m.energia() / e0 - 1.).abs() < 1e-3);
    let p = m.impulso_paredes / (6. * l * l * (m.t - t0));
    // gás pouco denso: a correção das forças entre moléculas é de poucos por cento
    perto(p, 512. * temp / n / (l * l * l), 0.05, "pressão contra N·k·T/V");
}

// ---------- fluidos ----------
/// Canal entre duas placas: perfil parabólico de Poiseuille.
#[test]
fn poiseuille() {
    let (nx, ny) = (4, 34);
    let mut v = Vento::novo(nx, ny, 0.1, 0.);
    for i in 0..nx {
        v.solido[i] = true;
        v.solido[(ny - 1) * nx + i] = true;
    }
    v.forca = [1e-5, 0.];
    for _ in 0..30000 {
        v.passo();
    }
    let h = 32.;
    perto(v.ux[17 * nx], 1e-5 / (2. * 0.1) * (0.5 * h + 0.5) * (h - 0.5 * h - 0.5), 1e-3, "velocidade ao meio do canal");
}

/// Cilindro a Re = 100: larga vórtices alternados com número de Strouhal ~0,165 (Williamson, 1989).
#[test]
#[ignore = "demora cerca de 15 minutos: cargo test --test dominios -- --ignored"]
fn vortices_de_karman() {
    let (nx, ny, d, u) = (720, 720, 16., 0.06);
    let mut v = Vento::novo(nx, ny, u * d / 100., u);
    v.entrada = Some(u);
    v.por_solido(|x, y| (x - 280.).powi(2) + (y - 360.3).powi(2) < d * d / 4.);
    // uma pequena perturbação para não esperar pela instabilidade
    for j in 370..382 { for i in 310..322 { v.uy[j * nx + i] = 0.02; } }
    let (mut sobe, mut ant, mut arr, mut n) = (vec![], 0., 0., 0.);
    for t in 0..46000 {
        v.passo();
        let l = v.arrasto[1];
        if t > 26000 {
            if ant < 0. && l >= 0. {
                sobe.push(t as f64 + ant / (ant - l));
            }
            arr += v.arrasto[0];
            n += 1.;
        }
        ant = l;
    }
    let periodo = (sobe[sobe.len() - 1] - sobe[0]) / (sobe.len() - 1) as f64;
    println!("coeficiente de arrasto {:.3} (publicado ~1,35)", arr / n / (0.5 * u * u * d));
    perto(d / (u * periodo), 0.165, 0.08, "número de Strouhal");
    assert!((arr / n / (0.5 * u * u * d) - 1.35).abs() < 0.2);
}

/// Bloco de madeira (metade da densidade da água) a boiar: fica meio mergulhado (Arquimedes).
#[test]
fn madeira_a_boiar() {
    let mut m = Mundo2::novo(Modo::Jogo);
    let e = 0.02;
    let mut l = Liquido::novo(2, e, 1000., 1.5);
    l.viscosidade = 0.1;
    l.caixa(v3(0., 0., 0.), v3(1., 0.8, 0.));
    l.encher(V3::ZERO, v3(1., 0.4, 0.));
    let b = m.solido(Forma2::caixa(0, 0.12, 0.08), 500., [0.5, 0.5, 0.], [0.; 3]);
    let mut p = vec![];
    for i in 0..=12 {
        for j in 0..=8 {
            if i == 0 || j == 0 || i == 12 || j == 8 {
                p.push(v3(-0.11 + 0.22 * i as f64 / 12., -0.07 + 0.14 * j as f64 / 8., 0.));
            }
        }
    }
    l.por_parede(b, &p);
    m.dominios.push(Box::new(l));
    let (mut y, mut n) = (0., 0.);
    for k in 0..1200 {
        m.passo(1. / 240.).unwrap();
        if k > 900 {
            y += m.q[1];
            n += 1.;
        }
    }
    let l = m.dominio_ref::<Liquido>().unwrap();
    // superfície longe do bloco
    let topo = (0..l.x.len()).filter(|&i| (l.x[i][0] - 0.5).abs() > 0.25).map(|i| l.x[i][1]).fold(0., f64::max) + e / 2.;
    let fundo = y / n - 0.08;
    let mergulhado = (topo - fundo) / 0.16;
    println!("superfície {topo:.3}, centro do bloco {:.3}, ângulo {:.3}, fração mergulhada {mergulhado:.3}", y / n, m.q[2]);
    assert!((mergulhado - 0.5).abs() < 0.12);
    assert!((0. ..1.).contains(&m.q[0]) && FIXO != b);
}

// ---------- deformáveis ----------
/// Barra presa numa ponta: a vibração ao comprido tem período 4L/c. E a energia conserva-se.
#[test]
fn barra_a_vibrar() {
    let (l, e, rho) = (1., 1e6, 1000.);
    let mut s = Solido::bloco(V3::ZERO, v3(l, 0.1, 0.1), [30, 2, 2], rho, e, 0.);
    for i in 0..s.x.len() {
        let x = s.x[i][0];
        s.preso[i] = x < 1e-9;
        s.v[i] = v3(0.05 * (PI * x / (2. * l)).sin(), 0., 0.);
    }
    let ponta = (0..s.x.len()).max_by(|&a, &b| s.x[a][0].total_cmp(&s.x[b][0])).unwrap();
    let e0 = s.energia();
    let (mut t, mut z, mut ant) = (0., vec![], s.x[ponta][0] - l);
    while z.len() < 5 {
        s.passo(1e-4);
        t += 1e-4;
        let d = s.x[ponta][0] - l;
        if ant * d < 0. {
            z.push(t - 1e-4 * d / (d - ant));
        }
        ant = d;
    }
    perto((z[4] - z[0]) / 2., 4. * l / (e / rho as f64).sqrt(), 5e-3, "período");
    println!("energia {:+.2e}", s.energia() / e0 - 1.);
    assert!((s.energia() / e0 - 1.).abs() < 1e-3);
}

#[test]
fn barra_rasga_quando_puxada_demais() {
    for (forca, rasga) in [(0.5, false), (1.5, true)] {
        let mut s = Solido::bloco(V3::ZERO, v3(1., 0.1, 0.1), [10, 1, 1], 1000., 1e6, 0.3);
        s.resistencia = 5e4;
        s.amortece = 20.;
        // gravidade ao comprido: tração máxima ρ·g·L na ponta presa
        s.gravidade = v3(5e4 * forca / 1000., 0., 0.);
        for i in 0..s.x.len() {
            s.preso[i] = s.x[i][0] < 1e-9;
        }
        s.passo(1.);
        println!("tração {forca} × resistência: {} elementos rasgados", s.rasgados());
        assert_eq!(s.rasgados() > 0, rasga);
    }
}
