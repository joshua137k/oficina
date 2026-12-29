//! Ar com calor em 3D contra soluções publicadas e contas exatas.
//! Os testes marcados `#[ignore]` correm três malhas: `cargo test --release -p fisica --test ar -- --ignored --nocapture --test-threads=1`.
use fisica::ar::*;

/// Poucos fios por teste: correm vários testes ao mesmo tempo. `AR_FIOS` muda isto.
fn fios() -> usize { std::env::var("AR_FIOS").ok().and_then(|s| s.parse().ok()).unwrap_or(2) }

// ---------- cavidade com tampa (Ghia, Ghia e Shin, 1982, tabela I: velocidade u na vertical do meio) ----------
const GHIA_Z: [f64; 17] = [1.0, 0.9766, 0.9688, 0.9609, 0.9531, 0.8516, 0.7344, 0.6172, 0.5, 0.4531, 0.2813, 0.1719, 0.1016, 0.0703, 0.0625, 0.0547, 0.0];
const GHIA_100: [f64; 17] =
    [1.0, 0.84123, 0.78871, 0.73722, 0.68717, 0.23151, 0.00332, -0.13641, -0.20581, -0.21090, -0.15662, -0.10150, -0.06434, -0.04775, -0.04192, -0.03717, 0.0];
const GHIA_1000: [f64; 17] =
    [1.0, 0.65928, 0.57492, 0.51117, 0.46604, 0.33304, 0.18719, 0.05702, -0.06080, -0.10648, -0.27805, -0.38289, -0.29730, -0.22220, -0.20196, -0.18109, 0.0];

/// Interpolação de Lagrange com os quatro pontos mais próximos.
fn interpola(xs: &[f64], ys: &[f64], x: f64) -> f64 {
    let i = xs.partition_point(|&a| a < x).clamp(2, xs.len() - 2) - 2;
    (i..i + 4).map(|a| ys[a] * (i..i + 4).filter(|&b| b != a).map(|b| (x - xs[b]) / (xs[a] - xs[b])).product::<f64>()).sum()
}
fn tampa(n: usize, camadas: usize, re: f64) -> Ar {
    let dx = 1. / n as f64;
    // viscosidade de grelha até 0,1: com mais, a parede deixa de estar no sítio
    let u = (0.1 * re / n as f64).min(0.08);
    let mut a = Ar::com_celulas([n, camadas, n], dx, Fluido { rho: 1., nu: 1. / re, cp: 1., k: 1., beta: 0. }, u * dx);
    a.lados = [PAREDE, PAREDE, Lado::Periodico, Lado::Periodico, PAREDE, Lado::Parede { vel: [1., 0., 0.], calor: Calor::Isolada }];
    a.gravidade = [0.; 3];
    a.com_calor = false;
    a
}
/// Maior diferença para a tabela, em fração da velocidade da tampa.
fn erro_da_tampa(n: usize, re: f64, tabela: &[f64; 17]) -> f64 {
    let mut a = tampa(n, 1, re);
    a.fios = fios();
    let meio = |a: &Ar, k: usize| 0.5 * (a.vel(a.indice(n / 2 - 1, 0, k))[0] + a.vel(a.indice(n / 2, 0, k))[0]);
    let mut antes = vec![0.; n];
    for _ in 0..200 {
        a.avancar(2.);
        let agora: Vec<f64> = (0..n).map(|k| meio(&a, k)).collect();
        let muda = agora.iter().zip(&antes).map(|(x, y)| (x - y).abs()).fold(0., f64::max);
        antes = agora;
        if muda < 2e-5 {
            break;
        }
    }
    let (mut xs, mut ys) = (vec![0.], vec![0.]);
    for k in 0..n {
        xs.push((k as f64 + 0.5) / n as f64);
        ys.push(antes[k]);
    }
    xs.push(1.);
    ys.push(1.);
    let e = GHIA_Z.iter().zip(tabela).map(|(&z, &u)| (interpola(&xs, &ys, z) - u).abs()).fold(0., f64::max);
    println!("tampa Re={re} malha {n}: erro máximo {:.2} % da velocidade da tampa, massa a mais {:.1e}, t = {:.0}", 100. * e, a.massa_a_mais(), a.passos as f64 * a.dt);
    assert!(a.massa_a_mais().abs() < 1e-6 && a.avisos.is_empty(), "{:?}", a.avisos);
    e
}
#[test]
fn tampa_re_100() {
    assert!(erro_da_tampa(64, 100., &GHIA_100) < 0.02);
}
fn tampa_tres(re: f64, tabela: &[f64; 17], ns: [usize; 3]) {
    let e = ns.map(|n| erro_da_tampa(n, re, tabela));
    assert!(e[0] < 0.1 && e[0] > e[1] && e[1] > e[2] && e[2] < 0.02, "Re={re}: {e:?}");
}
#[test]
#[ignore = "três malhas"]
fn tres_malhas_tampa_re_100() { tampa_tres(100., &GHIA_100, [16, 32, 64]) }
#[test]
#[ignore = "três malhas"]
fn tres_malhas_tampa_re_1000() { tampa_tres(1000., &GHIA_1000, [48, 96, 192]) }
/// Uma camada periódica dá o caso 2D: com três camadas tem de sair o mesmo.
#[test]
fn uma_camada_da_o_caso_2d_e_os_fios_nao_mudam_nada() {
    let (mut a, mut b) = (tampa(24, 1, 400.), tampa(24, 3, 400.));
    b.fios = 5;
    a.correr(600);
    b.correr(600);
    let mut e: f64 = 0.;
    for k in 0..24 {
        for i in 0..24 {
            for q in 0..3 {
                e = e.max((a.vel(a.indice(i, 0, k))[q] - b.vel(b.indice(i, 1, k))[q]).abs());
            }
        }
    }
    println!("diferença entre 1 e 3 camadas: {e:.1e}");
    assert!(e < 1e-5);
    let mut c = tampa(24, 3, 400.);
    c.correr(600);
    assert!((0..c.mat.len()).all(|i| c.vel(i) == b.vel(i)), "com 5 fios tem de dar bit a bit o mesmo que com 1");
}

// ---------- cavidade aquecida de lado ----------
/// Ar (Pr = 0,71) entre uma parede quente e uma fria. Devolve o Nusselt médio na parede quente.
fn aquecida(n: usize, cubo: bool, ra: f64) -> f64 {
    let dx = 1. / n as f64;
    let nu = (0.71f64 / ra).sqrt();
    // velocidade de referência √(g·β·ΔT·L) = 1; o ar anda a cerca de um terço dela
    let u = (0.1 / (nu * n as f64)).min(if ra > 5e5 { 0.12 } else { 0.2 });
    let mut a = Ar::com_celulas([n, if cubo { n } else { 1 }, n], dx, Fluido { rho: 1., nu, cp: 1., k: nu / 0.71, beta: 0.1 }, u * dx);
    a.gravidade = [0., 0., -10.];
    let lado = if cubo { PAREDE } else { Lado::Periodico };
    let quente = |t| Lado::Parede { vel: [0.; 3], calor: Calor::Temp(t) };
    a.lados = [quente(25.5), quente(24.5), lado, lado, PAREDE, PAREDE];
    a.fios = fios();
    a.temperatura_inicial(|p| 25.5 - p[0]);
    let (k, area) = (a.fluido.k, if cubo { 1. } else { dx });
    let (mut ne, mut nd) = (0., 0.);
    for _ in 0..100 {
        a.avancar(10.);
        let e = a.calor_do_lado(0) / (k * area);
        nd = -a.calor_do_lado(1) / (k * area);
        let muda = (e - ne).abs();
        ne = e;
        if muda < 3e-4 * e && (ne / nd - 1.).abs() < 1e-3 {
            break;
        }
    }
    println!("aquecida {} Ra={ra:.0e} malha {n}: Nu = {ne:.4} (quente) {nd:.4} (fria), massa a mais {:.1e}, t = {:.0}", if cubo { "3D" } else { "2D" }, a.massa_a_mais(), a.passos as f64 * a.dt);
    assert!(a.massa_a_mais().abs() < 1e-6 && a.avisos.is_empty(), "{:?}", a.avisos);
    ne
}
fn tres(nome: &str, ns: [usize; 3], certo: f64, max: f64, f: impl Fn(usize) -> f64) {
    let e = ns.map(|n| (f(n) / certo - 1.).abs());
    println!("{nome}: erros {:.2} {:.2} {:.2} %", 100. * e[0], 100. * e[1], 100. * e[2]);
    assert!(e[2] < max, "{nome}: erro {:.2} %", 100. * e[2]);
    // abaixo de 0,3 % já é a própria referência que não chega
    assert!((e[0] > e[1] || e[1] < 0.003) && (e[1] > e[2] || e[2] < 0.003), "{nome}: o erro não desce {e:?}");
}
#[test]
fn aquecida_2d_ra_1e4() {
    let nu = aquecida(48, false, 1e4);
    assert!((nu / 2.243 - 1.).abs() < 0.02, "{nu}");
}
macro_rules! tres_malhas {
    ($($nome:ident: $cubo:expr, $ra:expr, $nu:expr, $max:expr, $ns:expr;)*) => { $(
        #[test]
        #[ignore = "três malhas"]
        fn $nome() { tres(stringify!($nome), $ns, $nu, $max, |n| aquecida(n, $cubo, $ra)) }
    )* };
}
// 2D: G. de Vahl Davis, Int. J. Numer. Methods Fluids 3 (1983) 249-264.
// Cubo: Tric, Labrosse e Betrouni, Int. J. Heat Mass Transfer 43 (2000) 4043-4056; valores lidos na tabela
// comparativa de arXiv:1809.02502 (o original é pago).
tres_malhas! {
    tres_malhas_2d_ra_1e3: false, 1e3, 1.118, 0.02, [16, 32, 64];
    tres_malhas_2d_ra_1e4: false, 1e4, 2.243, 0.02, [16, 32, 64];
    tres_malhas_2d_ra_1e5: false, 1e5, 4.519, 0.02, [32, 64, 128];
    tres_malhas_2d_ra_1e6: false, 1e6, 8.800, 0.02, [48, 96, 192];
    tres_malhas_3d_ra_1e4: true, 1e4, 2.0542, 0.03, [16, 24, 40];
    tres_malhas_3d_ra_1e5: true, 1e5, 4.3371, 0.03, [24, 36, 56];
    tres_malhas_3d_ra_1e6: true, 1e6, 8.6407, 0.03, [32, 48, 72];
}

// ---------- canal ----------
/// Entre duas placas com calor constante o Nusselt acaba em 140/17 = 8,235 (com o diâmetro hidráulico).
fn canal(n: usize) -> f64 {
    let (h, comp, re) = (1., 8, 40.);
    let dx = h / n as f64;
    let nu = 2. * h / re;
    let u = (0.1 / (nu * n as f64)).min(0.05);
    let q = 1.;
    let mut a = Ar::com_celulas([comp * n, 1, n], dx, Fluido { rho: 1., nu, cp: 1., k: nu / 0.71, beta: 0. }, u * dx);
    a.gravidade = [0.; 3];
    let placa = Lado::Parede { vel: [0.; 3], calor: Calor::Fluxo(q) };
    a.lados = [Lado::Entrada { vel: [1., 0., 0.], temp: 25. }, Lado::Aberto, Lado::Periodico, Lado::Periodico, placa, placa];
    a.temperatura_inicial(|_| 25.);
    a.fios = fios();
    a.avancar(60.);
    let i = 6 * n;
    let (mut ut, mut us) = (0., 0.);
    for k in 0..n {
        let c = a.indice(i, 0, k);
        ut += a.vel(c)[0] * a.temp(c);
        us += a.vel(c)[0];
    }
    let parede = a.temp(a.indice(i, 0, 0)) + q * 0.5 * dx / a.fluido.k;
    let nu = q * 2. * h / (a.fluido.k * (parede - ut / us));
    a.zerar_balanco();
    a.avancar(1.);
    let b = a.balanco();
    println!("canal malha {n}: Nu = {nu:.4}, velocidade média {:.4}, balanço {:.4} W entram e {:.4} W saem", us / n as f64, b.paredes, b.sai_ar);
    assert!((b.sai_ar / b.paredes - 1.).abs() < 0.01);
    nu
}
#[test]
fn canal_com_calor_constante() {
    tres("canal", [8, 16, 32], 140. / 17., 0.02, canal);
}

// ---------- sólidos ----------
#[test]
fn parede_de_dois_materiais() {
    let dx = 0.005;
    let mut a = Ar::com_celulas([40, 1, 1], dx, AR_25, 0.002);
    a.gravidade = [0.; 3];
    a.lados = [Lado::Parede { vel: [0.; 3], calor: Calor::Temp(45.) }, Lado::Parede { vel: [0.; 3], calor: Calor::Temp(25.) }, Lado::Periodico, Lado::Periodico, Lado::Periodico, Lado::Periodico];
    let (pla, mdf) = (Material { k: 0.13, rho: 1240., cp: 1800. }, Material { k: 0.05, rho: 700., cp: 1700. });
    let p = a.por_caixa("pla", pla, 0., [0.05, 0., 0.], [0.1, 1., 1.]);
    let m = a.por_caixa("mdf", mdf, 0., [0.1, 0., 0.], [0.13, 1., 1.]);
    a.pressa = 1e4;
    a.temperatura_inicial(|_| 25.);
    a.avancar(20000.);
    let r = [0.05 / AR_25.k, 0.05 / 0.13, 0.03 / 0.05, 0.07 / AR_25.k];
    let fluxo = 20. / r.iter().sum::<f64>();
    let tp = 45. - fluxo * (r[0] + 0.5 * r[1]);
    let tm = 45. - fluxo * (r[0] + r[1] + 0.5 * r[2]);
    let medido = a.calor_do_lado(0) / (dx * dx);
    println!("fluxo {medido:.5} W/m² (certo {fluxo:.5}); PLA {:.4} °C (certo {tp:.4}); MDF {:.4} °C (certo {tm:.4})", a.temperatura(p).0, a.temperatura(m).0);
    assert!((medido / fluxo - 1.).abs() < 0.01 && (a.temperatura(p).0 - tp).abs() < 0.05 && (a.temperatura(m).0 - tm).abs() < 0.05);
}

// ---------- ventoinha ----------
const CURVA: [(f64, f64); 5] = [(0., 60.), (50., 45.), (90., 32.), (130., 16.), (160., 0.)];
/// Túnel fechado sobre si próprio, com uma ventoinha que o enche e um painel que trava.
#[test]
fn ventoinha_num_canal_com_perda_conhecida() {
    for (aberto, rpm) in [(0.6, 2000.), (0.35, 2000.), (0.6, 1000.)] {
        let dx = 0.01;
        let mut a = Ar::novo([0.4, 0.1, 0.1], dx, AR_25, 6.);
        a.lados = [Lado::Periodico, Lado::Periodico, Lado::Livre, Lado::Livre, Lado::Livre, Lado::Livre];
        a.com_calor = false;
        a.gravidade = [0.; 3];
        let mut v = Ventoinha::nova([0.1, 0.05, 0.05], [1., 0., 0.], 0.2, 0.03, &CURVA, 2000.);
        v.rpm = rpm;
        a.por_ventoinha(v, None);
        a.por_painel(0, 0.3, [0.; 3], [1.; 3], aberto);
        a.fios = fios();
        a.avancar(12.);
        // cruzamento: curva + ½ρv² (a pressão dinâmica) = ½ρKv²
        let v = &a.ventoinhas[0];
        let falta = |q: f64| v.pressao_a(q) - 0.5 * AR_25.rho * (perda_painel(aberto) - 1.) * (q / 3600. / 0.01f64).powi(2);
        let (mut x, mut y) = (0., 400.);
        for _ in 0..60 {
            let m = 0.5 * (x + y);
            if falta(m) > 0. { x = m } else { y = m }
        }
        println!("ventoinha {rpm} rpm, painel {aberto}: {:.2} m³/h (cruzamento {x:.2}, {:+.2} %)", v.caudal, 100. * (v.caudal / x - 1.));
        assert!((v.caudal / x - 1.).abs() < 0.03 && a.avisos.is_empty(), "{:?}", a.avisos);
    }
}

// ---------- caixa ventilada ----------
/// Caixa com um bloco quente e uma ventoinha a tirar o ar, com sala à volta.
fn caixa(pressa: f64, k: f64) -> (Ar, usize) {
    let mut a = Ar::novo([0.32, 0.2, 0.2], 0.01, AR_25, 5.);
    a.lados = [Lado::Aberto; 6];
    a.lados[4] = PAREDE;
    a.remoinhos = 0.5;
    a.esponja = 3;
    let mdf = Material { k: 0.12, rho: 700., cp: 1700. };
    for (min, max) in [([0.06, 0.04, 0.], [0.26, 0.05, 0.16]), ([0.06, 0.15, 0.], [0.26, 0.16, 0.16]), ([0.06, 0.04, 0.16], [0.26, 0.16, 0.17])] {
        a.por_caixa("caixa", mdf, 0., min, max);
    }
    let b = a.por_caixa("bloco", Material { k, rho: 200., cp: 500. }, 10., [0.12, 0.08, 0.03], [0.18, 0.12, 0.09]);
    a.por_ventoinha(Ventoinha::nova([0.235, 0.1, 0.08], [1., 0., 0.], 0.08, 0.02, &[(0., 20.), (30., 10.), (50., 0.)], 2000.), Some(mdf));
    a.temperatura_inicial(|_| 25.);
    a.pressa = pressa;
    a.fios = fios();
    (a, b)
}
#[test]
fn caixa_ventilada_fecha_as_contas() {
    let (mut a, b) = caixa(300., 2.);
    let t = a.regime(3., 0.1, 60.);
    let c = a.balanco();
    println!("em {t:?} s: fontes {:.3} W, saem no ar {:.3} W, guardado {:.3} W; bloco {:.2} °C; ventoinha {:.1} m³/h", c.fontes, c.sai_ar, c.guardado, a.temperatura(b).0, a.ventoinhas[0].caudal);
    assert!(t.is_some() && (c.sai_ar / c.fontes - 1.).abs() < 0.01);
    assert!((c.fontes - c.sai_ar - c.guardado).abs() < 1e-3 * c.fontes, "falta calor: {c:?}");
    assert!(a.avisos.is_empty(), "{:?}", a.avisos);
}

/// Bloco quente no ar parado. Com `pressa` tem de acabar na mesma temperatura do que sem ela.
#[test]
fn regime_estavel_da_o_mesmo_que_o_caminho_lento() {
    let bloco = |pressa: f64| {
        let mut a = Ar::novo([0.12, 0.12, 0.2], 0.01, AR_25, 0.4);
        a.lados = [Lado::Aberto; 6];
        a.remoinhos = 0.5;
        a.esponja = 2;
        let b = a.por_caixa("bloco", Material { k: 5., rho: 60., cp: 500. }, 1., [0.04, 0.04, 0.05], [0.08, 0.08, 0.09]);
        a.temperatura_inicial(|_| 25.);
        a.pressa = pressa;
        a.fios = fios();
        let t = a.regime(if pressa > 1. { 4. } else { 40. }, 0.02, 600.).expect("não assentou");
        println!("pressa {pressa}: {t:.0} s de ar, bloco a {:.3} °C, avisos {:?}", a.temperatura(b).0, a.avisos);
        a.temperatura(b).0
    };
    let (rapido, lento) = (bloco(20.), bloco(1.));
    assert!(((rapido - 25.) / (lento - 25.) - 1.).abs() < 0.01, "{rapido} contra {lento}");
}

/// Ar a entrar e a sair pela mesma abertura, com remoinhos a bater nela: não pode rebentar nem ganhar calor do nada.
#[test]
fn saida_com_refluxo_aguenta() {
    let mut a = Ar::novo([0.4, 0.1, 0.2], 0.01, AR_25, 8.);
    a.remoinhos = 0.5;
    a.lados = [Lado::Entrada { vel: [2., 0., 0.], temp: 45. }, Lado::Aberto, Lado::Periodico, Lado::Periodico, PAREDE, PAREDE];
    // um degrau perto da saída: o ar enrola atrás dele e volta a entrar pela abertura
    a.por_caixa("degrau", Material { k: 0.1, rho: 100., cp: 1000. }, 0., [0.3, 0., 0.], [0.36, 0.1, 0.1]);
    a.temperatura_inicial(|_| 25.);
    a.fios = fios();
    a.avancar(2.);
    let (mut refluxo, mut quente, mut fria) = (0, f64::MIN, f64::MAX);
    for k in 0..a.n[2] {
        for j in 0..a.n[1] {
            refluxo += (a.vel(a.indice(a.n[0] - 1, j, k))[0] < 0.) as usize;
        }
    }
    for c in 0..a.mat.len() {
        quente = quente.max(a.temp(c));
        fria = fria.min(a.temp(c));
    }
    println!("{refluxo} células de {} com o ar a voltar; temperaturas de {fria:.2} a {quente:.2} °C; avisos {:?}", a.n[1] * a.n[2], a.avisos);
    assert!(refluxo > 0 && quente < 45.5 && fria > 24.5 && a.avisos.is_empty());
}

/// Placa plana com ar soprado a 1 m/s: a troca de calor sai do escoamento. Devolve o desvio para a camada limite de Blasius (0,664·√Re·Pr^⅓).
fn placa(dx: f64) -> f64 {
    let mut a = Ar::novo([0.25, dx, 0.08], dx, AR_25, 1.5);
    a.lados = [Lado::Entrada { vel: [1., 0., 0.], temp: 25. }, Lado::Aberto, Lado::Periodico, Lado::Periodico, Lado::Livre, Lado::Livre];
    a.remoinhos = 0.5;
    a.gravidade = [0.; 3];
    a.fios = fios();
    let b = a.por_caixa("placa", Material { k: 5., rho: 50., cp: 200. }, 10. * dx, [0.05, 0., 0.], [0.15, 1., dx]);
    a.temperatura_inicial(|_| 25.);
    a.pressa = 50.;
    a.regime(0.4, 0.05, 6.).expect("não assentou");
    let h = 100. / (a.temperatura(b).0 - 25.);
    let certo = 0.664 * (0.1 / AR_25.nu).sqrt() * (AR_25.nu * AR_25.rho * AR_25.cp / AR_25.k).powf(1. / 3.) * AR_25.k / 0.1;
    println!("placa a {:.2} mm: {h:.2} W/m²K (Blasius {certo:.2}, {:+.1} %)", dx * 1e3, 100. * (h / certo - 1.));
    h / certo - 1.
}
#[test]
fn placa_com_ar_soprado() {
    // a camada de ar junto à placa tem 2 a 6 mm: com células de 2,5 mm mal se vê
    assert!(placa(0.0025).abs() < 0.06);
}
#[test]
#[ignore = "três malhas"]
fn tres_malhas_placa() {
    let e = [0.005, 0.0025, 0.00125].map(|dx| placa(dx).abs());
    assert!(e[0] > e[1] && e[1] > e[2] && e[2] < 0.03, "{e:?}");
}

// ---------- radiação ----------
/// Duas placas paralelas sem fim, sem ar a ajudar: q = σ(T1⁴ − T2⁴)/(1/ε1 + 1/ε2 − 1).
#[test]
fn radiacao_entre_duas_placas() {
    let dx = 0.01;
    // ar que quase não conduz, para só contar a radiação
    let vazio = Fluido { k: 1e-6, ..AR_25 };
    for (e1, e2) in [(0.9, 0.5), (0.3, 0.3)] {
        let mut a = Ar::com_celulas([12, 12, 9], dx, vazio, 0.002);
        a.lados = [Lado::Periodico, Lado::Periodico, Lado::Periodico, Lado::Periodico, Lado::Parede { vel: [0.; 3], calor: Calor::Temp(80.) }, Lado::Parede { vel: [0.; 3], calor: Calor::Temp(20.) }];
        a.gravidade = [0.; 3];
        let m = Material { k: 5., rho: 60., cp: 500. };
        let q = a.por_caixa("quente", m, 0., [0.; 3], [1., 1., 0.02]);
        let f = a.por_caixa("fria", m, 0., [0., 0., 0.07], [1., 1., 0.09]);
        a.ligar_radiacao(&[e1, e2], 4, 4000);
        a.temperatura_inicial(|p| if p[2] < 0.045 { 80. } else { 20. });
        a.avancar(60.);
        let (t1, t2) = (a.temp(a.indice(5, 5, 1)), a.temp(a.indice(5, 5, 7)));
        let k = |t: f64| (t + 273.15).powi(4);
        let certo = fisica::calor::SIGMA * (k(t1) - k(t2)) / (1. / e1 + 1. / e2 - 1.);
        let passa = a.calor_do_lado(4) / (12. * 12. * dx * dx);
        println!("placas ε {e1} e {e2}: {passa:.3} W/m² (certo {certo:.3}, {:+.2} %); {:.2} e {:.2} °C", 100. * (passa / certo - 1.), a.temperatura(q).0, a.temperatura(f).0);
        assert!((passa / certo - 1.).abs() < 0.01);
    }
}
/// Um cubo sozinho, à vista da sala: q = ε·σ·(T⁴ − Tsala⁴)·A.
#[test]
fn radiacao_para_a_sala() {
    let dx = 0.01;
    let mut a = Ar::com_celulas([12, 12, 12], dx, Fluido { k: 1e-6, ..AR_25 }, 0.002);
    a.lados = [Lado::Aberto; 6];
    a.gravidade = [0.; 3];
    let b = a.por_caixa("cubo", Material { k: 5., rho: 60., cp: 500. }, 0.5, [0.04; 3], [0.08; 3]);
    a.ligar_radiacao(&[0.8], 2, 500);
    a.temperatura_inicial(|_| 25.);
    a.avancar(300.);
    let c = a.balanco();
    let t = a.temperatura(b).0;
    let certo = (0.5 / (0.8 * fisica::calor::SIGMA * 6. * 0.0016) + 298.15f64.powi(4)).powf(0.25) - 273.15;
    println!("cubo a {t:.2} °C (certo {certo:.2}); balanço médio {c:?}");
    assert!((t - certo).abs() < 0.01 * (certo - 25.) && (c.fontes - c.sai_ar - c.radiacao - c.guardado).abs() < 1e-3 * c.fontes);
}

// ---------- geometria ----------
#[test]
fn malha_stl_para_celulas() {
    // esfera de raio 40 mm em triângulos, escrita como STL binário em milímetros
    let (n, m) = (48, 24);
    let p = |i: usize, j: usize| {
        let (a, b) = (i as f64 / n as f64 * std::f64::consts::TAU, j as f64 / m as f64 * std::f64::consts::PI);
        [50. + 40. * b.sin() * a.cos(), 50. + 40. * b.sin() * a.sin(), 50. + 40. * b.cos()]
    };
    let mut tri = Vec::new();
    for i in 0..n {
        for j in 0..m {
            if j > 0 { tri.push([p(i, j), p(i, j + 1), p((i + 1) % n, j)]) }
            if j + 1 < m { tri.push([p((i + 1) % n, j), p(i, j + 1), p((i + 1) % n, j + 1)]) }
        }
    }
    let mut bin = vec![0u8; 80];
    bin.extend((tri.len() as u32).to_le_bytes());
    let mut texto = String::from("solid esfera\n");
    for t in &tri {
        bin.extend([0u8; 12]);
        texto += "facet normal 0 0 0\nouter loop\n";
        for v in t {
            v.iter().for_each(|x| bin.extend((*x as f32).to_le_bytes()));
            texto += &format!("vertex {} {} {}\n", v[0], v[1], v[2]);
        }
        bin.extend([0u8; 2]);
        texto += "endloop\nendfacet\n";
    }
    let mut a = Ar::com_celulas([50, 50, 50], 0.002, AR_25, 1e-4);
    let mdf = Material { k: 0.12, rho: 700., cp: 1700. };
    a.por_malha("esfera", mdf, 0., &ler_stl(&bin, 1e-3).unwrap());
    let cheias = a.mat.iter().filter(|&&x| x == 1).count();
    let volume = cheias as f64 * 0.002f64.powi(3);
    let certo = 4. / 3. * std::f64::consts::PI * 0.04f64.powi(3);
    println!("esfera: {volume:.3e} m³ (certo {certo:.3e}, {:+.1} %), avisos {:?}", 100. * (volume / certo - 1.), a.avisos);
    assert!((volume / certo - 1.).abs() < 0.02 && a.avisos.is_empty());
    let mut b = Ar::com_celulas([50, 50, 50], 0.002, AR_25, 1e-4);
    b.por_malha("esfera", mdf, 0., &ler_stl(texto.as_bytes(), 1e-3).unwrap());
    assert!(a.mat == b.mat, "o STL de texto tem de dar o mesmo que o binário");
    assert!(ler_stl(b"nada", 1.).is_err());
}
