use fisica::colisao3::*;
use fisica::d3::*;
use fisica::fratura::*;
use fisica::mat::*;
use fisica::Modo;

#[test]
fn voronoi_conserva_massa_e_geometria() {
    let g = Convexo::caixa(v3(0.5, 0.3, 0.05));
    let (c, l) = voronoi(&g, 30, None, &mut Sorte(7));
    let v: f64 = c.iter().map(|x| x.massa().0).sum();
    assert!((v - 0.06).abs() < 1e-12, "volume {v}");
    let cm = c.iter().fold(V3::ZERO, |s, x| { let (v, c, _) = x.massa(); s + c * v });
    assert!(cm.norma() < 1e-12);
    assert!(l.len() > 30);
}

/// Viga puxada pelas pontas: a tensão em todas as interfaces tem de ser F/A.
#[test]
fn tensao_uniaxial_e_flexao() {
    let mut m = Mundo3::novo(Modo::Jogo);
    // fatias perpendiculares à viga: sementes em linha
    let g = Convexo::caixa(v3(0.5, 0.05, 0.05));
    let mut p = Quebravel::novo(&mut m, &g, Material::BETAO, 1, None, &mut Sorte(1), V3::ZERO, Quat::ID);
    let n = 10;
    let l = 1. / n as f64;
    p.cel = (0..n).map(|i| {
        let mut c = p.cel[0].clone();
        c.cm = v3(-0.5 + l * (i as f64 + 0.5), 0., 0.);
        c.massa = 24. * l;
        c.inercia = M3::diag(1e-3, 1e-3, 1e-3);
        c
    }).collect();
    let (area, i) = (0.01, 0.1f64.powi(4) / 12.);
    p.lig = (0..n - 1).map(|k| Ligacao { a: k, b: k + 1, p: v3(-0.5 + l * (k + 1) as f64, 0., 0.), n: V3::X, area, i, c: 0.05, partida: false }).collect();
    let todas: Vec<usize> = (0..n).collect();
    let f = 1e4;
    let t = p.tensoes(&todas, &[(0, v3(-f, 0., 0.), v3(-0.5, 0., 0.)), (n - 1, v3(f, 0., 0.), v3(0.5, 0., 0.))]);
    for (_, x) in &t {
        assert!((x * 3e6 - f / area).abs() < 1e-2 * f / area, "tração {}", x * 3e6);
    }
    // três pontos de carga: momento máximo F·L/4 ao meio (apoios nas pontas, F/2 cada)
    let c = [(0, v3(0., f / 2., 0.), v3(-0.5, 0., 0.)), (n - 1, v3(0., f / 2., 0.), v3(0.5, 0., 0.)), (4, v3(0., -f / 2., 0.), v3(0., 0., 0.)), (5, v3(0., -f / 2., 0.), v3(0., 0., 0.))];
    let t = p.tensoes(&todas, &c);
    let meio = t.iter().find(|x| x.0 == 4).unwrap().1 * 3e6;
    let exato = f * 1. / 4. * 0.05 / i;
    println!("flexão ao meio: {meio:.4e} Pa, viga de Euler {exato:.4e} Pa");
    assert!((meio / exato - 1.).abs() < 0.02);
    assert!(t.iter().all(|x| x.1 * 3e6 <= meio * 1.0001));
}

fn vidro(v: f64) -> (Mundo3, Vec<Quebravel>, usize) {
    let mut m = Mundo3::novo(Modo::Jogo);
    let mut s = Sorte(42);
    let q = Quebravel::novo(&mut m, &Convexo::caixa(v3(0.5, 0.5, 0.003)), Material::VIDRO, 40, Some(V3::ZERO), &mut s, V3::ZERO, Quat::ID);
    m.gravidade = V3::ZERO;
    let b = m.solido(Forma3::esfera(0, 0.03), 7850., v3(0.02, 0.01, 0.1), Quat::ID, v3(0., 0., -v), V3::ZERO);
    let mut p = vec![q];
    for _ in 0..60 {
        passo_com_fratura(&mut m, &mut p, 1. / 480., 0.03).unwrap();
    }
    (m, p, b)
}

/// Bola de aço contra um vidro: devagar ressalta/empurra sem partir, depressa parte e atravessa.
#[test]
fn vidro_parte_so_quando_deve() {
    let (_, p, _) = vidro(0.02);
    assert_eq!(p[0].corpos().len(), 1, "um toque leve não pode partir o vidro");
    let (m, p, b) = vidro(15.);
    let n = p[0].corpos().len();
    println!("a 15 m/s: {n} pedaços, {:.3} J em fendas, bola segue a {:.2} m/s, momento {:?}", p[0].energia, -m.v[b][2], m.momento());
    assert!(n > 5);
    assert!(-m.v[b][2] > 7., "a bola tem de atravessar");
    let p0 = 7850. * 4. / 3. * PI * 0.03f64.powi(3) * -15.;
    assert!((m.momento()[2] / p0 - 1.).abs() < 1e-9, "momento conservado mesmo ao partir");
    let massa: f64 = p[0].corpos().iter().map(|&c| m.massa[c]).sum();
    assert!((massa - 0.006 * 2500.).abs() < 1e-9);
}

/// Bloco de aço nas mesmas condições não parte.
#[test]
fn aco_nao_parte() {
    let mut m = Mundo3::novo(Modo::Jogo);
    let q = Quebravel::novo(&mut m, &Convexo::caixa(v3(0.2, 0.2, 0.05)), Material::ACO, 20, None, &mut Sorte(3), V3::ZERO, Quat::ID);
    m.gravidade = V3::ZERO;
    m.solido(Forma3::esfera(0, 0.03), 7850., v3(0., 0., 0.2), Quat::ID, v3(0., 0., -5.), V3::ZERO);
    let mut p = vec![q];
    for _ in 0..60 {
        passo_com_fratura(&mut m, &mut p, 1. / 480., 0.03).unwrap();
    }
    assert_eq!(p[0].corpos().len(), 1);
}

/// As fendas nascem onde a bola bate: os pedaços mais pequenos ficam à volta desse ponto.
#[test]
fn fendas_a_partir_do_choque() {
    let tenta = |x: f64, y: f64| {
        let mut m = Mundo3::novo(Modo::Jogo);
        m.gravidade = V3::ZERO;
        let q = Quebravel::novo(&mut m, &Convexo::caixa(v3(0.5, 0.5, 0.003)), Material::VIDRO, 60, Some(V3::ZERO), &mut Sorte(42), V3::ZERO, Quat::ID);
        m.solido(Forma3::esfera(0, 0.03), 7850., v3(x, y, 0.1), Quat::ID, v3(0., 0., -15.), V3::ZERO);
        let mut p = vec![q];
        for _ in 0..30 {
            passo_com_fratura(&mut m, &mut p, 1. / 480., 0.03).unwrap();
        }
        let mut c: Vec<(f64, V3)> = p[0].cel.iter().map(|c| (c.massa, c.cm)).collect();
        c.sort_by(|a, b| a.0.total_cmp(&b.0));
        let perto = c[..8].iter().map(|c| (c.1 - v3(x, y, 0.)).norma()).sum::<f64>() / 8.;
        let massa: f64 = p[0].corpos().iter().map(|&c| m.massa[c]).sum();
        println!("choque em ({x}, {y}): {} pedaços, os 8 mais pequenos a {:.0} mm do choque", p[0].corpos().len(), perto * 1e3);
        assert!(p[0].corpos().len() > 5 && perto < 0.12 && (massa - 15.).abs() < 1e-9);
    };
    tenta(0.3, -0.25);
    tenta(-0.2, 0.3);
}
