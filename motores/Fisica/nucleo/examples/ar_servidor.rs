//! Um servidor dentro do vão do móvel: onde pôr a ventoinha?
//! `ar_servidor <caso 1|2|3> <rpm> <malha em mm> <caudal do Tiny em m³/h> <fios> [pasta para a imagem] [janelas] [ficheiro do campo]`
//! O ficheiro guarda as temperaturas no fim de cada janela. Se já existir, o cálculo começa nelas: o fim é o mesmo e chega mais cedo.
//! Caso 1: ventoinha atrás. Caso 2: do lado direito. Caso 3: sem ventoinha.
//! Medidas em mm do pedido. Estimado: watts, materiais, curva da ventoinha e posição da estrutura no vão (centrada, encostada atrás).
use fisica::ar::*;

/// Curva típica de uma ventoinha axial de 120 × 120 × 38 mm a 2600 rpm (não é a de um modelo concreto).
const CURVA: [(f64, f64); 6] = [(0., 75.), (40., 58.), (80., 42.), (110., 36.), (150., 18.), (180., 0.)];
/// Canto do domínio em mm: 120 mm de ar livre à frente e atrás do vão, 41,5 mm de móvel de cada lado.
const CANTO: [f64; 3] = [-60., -257., 0.];
const FIM: [f64; 3] = [430., 353., 330.];
const MDF: Material = Material { k: 0.12, rho: 700., cp: 1700. };
const PLA: Material = Material { k: 0.13, rho: 1240., cp: 1800. };

fn m(p: [f64; 3]) -> [f64; 3] { std::array::from_fn(|q| (p[q] - CANTO[q]) * 1e-3) }

fn main() {
    let arg: Vec<String> = std::env::args().skip(1).collect();
    let n = |i: usize, d: f64| arg.get(i).and_then(|s| s.parse().ok()).unwrap_or(d);
    let (caso, rpm, malha, tiny_q, fios) = (n(0, 1.) as usize, n(1, 1600.), n(2, 7.5), n(3, 0.), n(4, 8.) as usize);
    let comeco = std::time::Instant::now();
    let previsto = if caso == 3 { 1.2 } else { 1.2 + 6.5 * rpm / 2600. }.max(if tiny_q > 0. { 5. } else { 0. });
    let mut a = Ar::novo(std::array::from_fn(|q| (FIM[q] - CANTO[q]) * 1e-3), malha * 1e-3, AR_25, previsto);
    a.lados = [Lado::Aberto, Lado::Aberto, Lado::Aberto, Lado::Aberto, PAREDE, Lado::Aberto];
    a.remoinhos = 0.5;
    a.esponja = 4;
    a.pressa = 20000.;
    a.fios = fios;
    let v = 410.; // largura do vão; a estrutura (0 a 373) fica ao centro
    let (e, d) = (186.5 - v / 2., 186.5 + v / 2.);
    for (x0, x1, z0) in [(CANTO[0], e, 0.), (d, FIM[0], 0.), (CANTO[0], FIM[0], 290.)] {
        a.por_caixa("móvel", MDF, 0., m([x0, -137., z0]), m([x1, 233., FIM[2]]));
    }
    a.por_caixa("MDF de baixo", MDF, 0., m([6.5, 6.5, 8.]), m([366.5, 226.5, 18.]));
    a.por_caixa("MDF de cima", MDF, 0., m([6.5, 6.5, 218.]), m([366.5, 226.5, 228.]));
    // painel de trás, só na metade direita: 142 × 159,5 mm, com uma grelha redonda
    let grelha = |p: [f64; 3]| (p[0] - 0.324).powi(2) + (p[2] - 0.098).powi(2) < 0.06f64.powi(2);
    let (a0, a1) = a.encaixar(m([193., 223., 19.]), m([335., 233., 178.]));
    a.por("painel de trás", PLA, 0., |p| (0..3).all(|q| p[q] > a0[q] && p[q] < a1[q]) && !grelha(p));
    // fração aberta medida na malha estrutura_site.glb: 0,349 nos painéis dos lados; 0,53 dentro do círculo da grelha
    a.por_painel(1, m([0., 228., 0.])[1], m([204., 0., 38.]), m([324., 0., 158.]), 0.53);
    for x in [12., 361.] {
        a.por_painel(0, m([x, 0., 0.])[0], m([0., 30., 38.]), m([0., 203., 178.]), 0.349);
    }
    let mut vento = |centro: [f64; 3], dir: [f64; 3], esp: f64| {
        let mut w = Ventoinha::nova(m(centro), dir, 0.114, esp * 1e-3, &CURVA, 2600.);
        w.rpm = rpm;
        a.por_ventoinha(w, Some(PLA))
    };
    match caso {
        1 => { vento([264., 203., 98.], [0., 1., 0.], 38.); }
        // o centro pedido é 361, mas a ventoinha entrava 11,5 mm na dock: ocupa 354 a 380
        2 => { vento([367., 116.5, 98.], [1., 0., 0.], 26.); a.por_painel(0, m([384., 0., 0.])[0], m([0., 56.5, 38.]), m([0., 176.5, 158.]), 0.53); }
        _ => {}
    }
    let corpo = Material { k: 10., rho: 1000., cp: 900. };
    let mut aparelhos = Vec::new();
    let mut por = |a: &mut Ar, nome: &str, w: f64, min: [f64; 3], max: [f64; 3]| aparelhos.push(a.por_caixa(nome, corpo, w, m(min), m(max)));
    if tiny_q > 0. {
        // três canais de 5 mm da frente para trás, com o ar puxado por uma ventoinha que dá sempre perto do caudal pedido
        let id = a.solidos.len();
        let (b0, b1) = a.encaixar(m([53., 26.5, 24.]), m([88., 206.5, 204.]));
        let canal = |p: [f64; 3]| { let i = ((p[0] - b0[0]) / a.dx) as i64; i % 2 == 1 && p[2] > b0[2] + 0.04 && p[2] < b1[2] - 0.04 };
        let dentro: Vec<bool> = (0..a.mat.len()).map(|c| { let p = a.centro(c); (0..3).all(|q| p[q] > b0[q] && p[q] < b1[q]) && !canal(p) }).collect();
        let i = std::cell::Cell::new(0);
        a.por("Tiny", corpo, 60., |_| { let k: usize = i.get(); i.set(k + 1); dentro[k] });
        let mut w = Ventoinha::nova(m([70.5, 186., 114.]), [0., 1., 0.], 0.15, 10., &[(0., 200.), (2. * tiny_q, -200.)], 1000.);
        w.espessura = 0.01;
        a.por_ventoinha(w, None);
        aparelhos.push(id);
    } else {
        por(&mut a, "Tiny", 60., [53., 26.5, 24.], [88., 206.5, 204.]);
    }
    let mut por = |a: &mut Ar, nome: &str, w: f64, min: [f64; 3], max: [f64; 3]| aparelhos.push(a.por_caixa(nome, corpo, w, m(min), m(max)));
    por(&mut a, "Disco externo 1", 2., [106., 56.5, 24.], [126., 176.5, 104.]);
    por(&mut a, "Disco externo 2", 2., [135., 56.5, 24.], [155., 176.5, 104.]);
    por(&mut a, "Disco externo 3", 2., [164., 56.5, 24.], [184., 176.5, 104.]);
    a.por_caixa("Base da dock", Material { k: 0.2, rho: 1100., cp: 1400. }, 0., m([204.5, 16., 18.]), m([353.5, 133., 79.]));
    por(&mut a, "HD da frente", 7., [228., 34.5, 59.], [330., 60.5, 206.]);
    por(&mut a, "HD de trás", 7., [228., 88.5, 59.], [330., 114.5, 206.]);
    por(&mut a, "Switch", 10., [83., 14.5, 228.], [358., 204.5, 273.]);
    let em = vec![0.9; a.solidos.len()];
    a.ligar_radiacao(&em, (30. / malha).round() as usize, 1500);
    let campo: Vec<f32> = arg.get(7).and_then(|f| std::fs::read(f).ok()).map_or(vec![], |b| b.chunks_exact(4).map(|q| f32::from_le_bytes([q[0], q[1], q[2], q[3]])).collect());
    let i = std::cell::Cell::new(0);
    let usar = campo.len() == a.mat.len();
    a.temperatura_inicial(|_| { let k: usize = i.get(); i.set(k + 1); if usar { campo[k] as f64 } else { 25. } });
    eprintln!("começa {}", if usar { "nas temperaturas do ficheiro" } else { "a 25 °C" });
    // janelas de ar, com contas ao fim de cada uma; acaba quando nenhum aparelho muda 0,5 °C e o calor guardado fica abaixo de 1 %
    let janela = if caso == 3 { 6. } else { 1.5 * 1600. / rpm };
    let mut antes = vec![f64::INFINITY; aparelhos.len()];
    let mut assentou = false;
    for volta in 1..=n(6, 8.) as usize {
        a.regime(janela, 0., janela);
        let agora: Vec<f64> = aparelhos.iter().map(|&i| a.temperatura(i).0).collect();
        let muda = agora.iter().zip(&antes).map(|(x, y)| (x - y).abs()).fold(0., f64::max);
        antes = agora;
        if let Some(f) = arg.get(7) {
            let q = a.amostras() as f64;
            let _ = std::fs::write(f, a.media_t.iter().flat_map(|t| ((t / q + a.sala) as f32).to_le_bytes()).collect::<Vec<u8>>());
        }
        let b = a.balanco();
        eprintln!("{volta}: {:.1} s de ar, {:.1} min | {:?} | muda {muda:.2} °C, guardado {:.2} W, grelha {:.3} | {}", a.passos as f64 * a.dt,
            comeco.elapsed().as_secs_f64() / 60., antes.iter().map(|t| (t * 10.).round() / 10.).collect::<Vec<_>>(), b.guardado, a.velocidade_de_grelha(),
            a.ventoinhas.first().map_or(String::new(), |v| format!("{:.1} m³/h", v.caudal)));
        assentou = muda < 0.5 && b.guardado.abs() < 0.01 * b.fontes;
        if assentou || !muda.is_finite() && volta > 1 {
            break;
        }
    }
    println!("CASO {caso} rpm {rpm} malha {malha} mm Tiny {tiny_q} m³/h | {} células, {} passos, {:.1} s de ar, {:.0} min de cálculo, assentou: {assentou}",
        a.mat.len(), a.passos, a.passos as f64 * a.dt, comeco.elapsed().as_secs_f64() / 60.);
    for &i in &aparelhos {
        let (media, max) = a.temperatura(i);
        println!("  {:16} {media:6.1} °C média {max:6.1} °C máxima", a.solidos[i].nome);
    }
    for w in &a.ventoinhas {
        println!("  ventoinha {:.0} rpm: {:.1} m³/h a {:.1} Pa", w.rpm, w.caudal, w.pressao);
    }
    let media = |c: usize| a.media_t[c] / a.amostras() as f64 + a.sala;
    // ar encostado às peças impressas: painéis dos lados, painel de trás e berço do Tiny (por baixo dele)
    for (nome, min, max) in [("painel esquerdo", [0., 30., 38.], [18., 203., 178.]), ("painel direito", [354., 30., 38.], [374., 203., 178.]),
        ("painel de trás", [193., 210., 19.], [335., 240., 178.]), ("berço do Tiny", [45., 20., 18.], [96., 210., 30.])] {
        let (a0, a1) = (m(min), m(max));
        let t: Vec<f64> = (0..a.mat.len()).filter(|&c| a.mat[c] == 0 && { let p = a.centro(c); (0..3).all(|q| p[q] > a0[q] && p[q] < a1[q]) }).map(media).collect();
        println!("  ar junto ao {nome}: {:.1} °C média, {:.1} °C máxima", t.iter().sum::<f64>() / t.len() as f64, t.iter().cloned().fold(f64::MIN, f64::max));
    }
    let b = a.balanco();
    println!("  balanço: {:.2} W produzidos = {:.2} W no ar + {:.2} W por radiação + {:.2} W guardados; por fechar {:.2} %",
        b.fontes, b.sai_ar, b.radiacao, b.guardado, 100. * (b.fontes - b.sai_ar - b.radiacao) / b.fontes);
    println!("  avisos: {:?}", a.avisos);
    if let Some(pasta) = arg.get(5) {
        // dois cortes, temperatura média do ar de 25 °C (azul) a 55 °C (vermelho), sólidos mais claros
        for (nome, eixo, onde) in [("cima", 2, 98.), ("frente", 1, 116.)] {
            let k = (m([onde; 3])[eixo] / a.dx) as usize;
            let (u, w) = if eixo == 2 { (0, 1) } else { (0, 2) };
            let mut img = format!("P6 {} {} 255\n", a.n[u] * 6, a.n[w] * 6).into_bytes();
            for y in (0..a.n[w] * 6).rev() {
                for x in 0..a.n[u] * 6 {
                    let mut p = [0; 3];
                    (p[u], p[w], p[eixo]) = (x / 6, y / 6, k);
                    let c = a.indice(p[0], p[1], p[2]);
                    let q = ((media(c) - 25.) / 30.).clamp(0., 1.);
                    let mut cor = [(q * 3.).min(1.), (1.5 - (q * 3. - 1.5).abs()).clamp(0., 1.), (1.5 - q * 3.).clamp(0., 1.)];
                    if a.mat[c] != 0 { cor = cor.map(|v| 0.45 + 0.55 * v) }
                    img.extend(cor.map(|v| (v * 255.) as u8));
                }
            }
            let _ = std::fs::write(format!("{pasta}/caso{caso}-{rpm}-{malha}-{nome}.ppm"), img);
        }
    }
}
