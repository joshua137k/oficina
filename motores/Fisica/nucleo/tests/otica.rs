use fisica::mat::*;
use fisica::ondas::*;
use fisica::otica::*;

#[test]
fn indices_publicados() {
    assert!((Meio::Vidro.n(587.6) - 1.5168).abs() < 1e-4);
    assert!((Meio::Agua.n(589.3) - 1.3330).abs() < 1e-4);
    assert!((Meio::Diamante.n(589.3) - 2.417).abs() < 2e-3);
}

/// Integral de Planck em todos os comprimentos de onda = σT⁴/π, e pico na lei de Wien.
#[test]
fn corpo_negro() {
    let t = 3000.;
    let s: f64 = (100..200000).map(|l| planck(l as f64, t)).sum::<f64>() * 1e-9;
    let exato = fisica::calor::SIGMA * t.powi(4) / PI;
    assert!((s / exato - 1.).abs() < 1e-3, "{s} {exato}");
    let pico = (400..3000).max_by(|a, b| planck(*a as f64, t).total_cmp(&planck(*b as f64, t))).unwrap();
    assert!((pico as f64 - 2.897771955e6 / t).abs() < 1.5);
    // 1000 K é vermelho, 6500 K é quase branco, 15000 K é azulado
    let (a, b, c) = (incandescencia(1000., 1000.), incandescencia(6500., 6500.), incandescencia(15000., 15000.));
    println!("1000 K {a:?}\n6500 K {b:?}\n15000 K {c:?}");
    assert!(a[0] > 5. * a[1] && a[1] >= a[2]);
    assert!((0..3).all(|k| (b[k] - 1.).abs() < 0.08));
    assert!(c[2] > 1.3 * c[0]);
}

/// Arco-íris: um raio dentro da gota com uma reflexão. Ângulos publicados: vermelho ~42,4°, violeta ~40,5°.
#[test]
fn arco_iris() {
    let ang = |l: f64| {
        let n = Meio::Agua.n(l);
        (0..90000).map(|i| { let a = (i as f64 / 1000.).to_radians(); (4. * (a.sin() / n).asin() - 2. * a).to_degrees() }).fold(0., f64::max)
    };
    println!("vermelho {:.2}°, violeta {:.2}°", ang(700.), ang(400.));
    assert!((ang(700.) - 42.4).abs() < 0.15 && (ang(400.) - 40.5).abs() < 0.2);
}

#[test]
fn pelicula_de_sabao() {
    let r = |d: f64, c: f64| pelicula(550., c, d, 1., 1.33, 1.);
    assert!(r(0., 1.) < 1e-12, "película muito fina é preta");
    // máximo em d = λ/4n: R = ((n²−1)/(n²+1))²
    let n2 = 1.33f64 * 1.33;
    assert!((r(550. / (4. * 1.33), 1.) - ((n2 - 1.) / (n2 + 1.)).powi(2)).abs() < 1e-12);
    // sem película: Fresnel de vidro a direito = 4 %
    assert!((pelicula(550., 1., 0., 1., 1.5, 1.5) - 0.04).abs() < 1e-12);
    // a cor muda com a espessura
    let (a, b) = (cor_pelicula(1., 250., 1., 1.33, 1.), cor_pelicula(1., 330., 1., 1.33, 1.));
    assert!((a - b).norma() > 0.02);
}

#[test]
fn faixas_somam_branco() {
    let f = faixas(Meio::Vidro, 9);
    let s = f.iter().fold(V3::ZERO, |s, x| s + x.peso);
    assert!((s - v3(1., 1., 1.)).norma() < 1e-12);
    assert!(f.windows(2).all(|w| w[0].ior > w[1].ior), "o azul desvia mais do que o vermelho");
    let m = compton(0., 0.);
    assert_eq!(m, 0.);
}

/// A fórmula das fendas que vai para o render tem de bater com a onda simulada a partir da equação.
#[test]
fn fendas_primeiro_maximo() {
    let (l, d) = (550., 5000.);
    assert!((fendas(l, l / d, 2, 1., d) - 1.).abs() < 1e-6);
    assert!(fendas(l, l / d / 2., 2, 1., d) < 1e-6);
}
