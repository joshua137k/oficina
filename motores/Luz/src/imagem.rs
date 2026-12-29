// Limpeza do ruído (à-trous guiado por cor da superfície, normal e distância), brilho, tom de cinema e PNG.
use crate::gpu::Resultado;
use crate::mat::*;

fn em_faixas(saida: &mut [V3], largura: usize, f: impl Fn(usize, usize) -> V3 + Sync) {
    let n = std::thread::available_parallelism().map_or(4, |n| n.get());
    let linhas = saida.len().div_ceil(largura).div_ceil(n).max(1);
    std::thread::scope(|s| {
        for (k, faixa) in saida.chunks_mut(linhas * largura).enumerate() {
            let f = &f;
            s.spawn(move || {
                for (i, p) in faixa.iter_mut().enumerate() {
                    let j = k * linhas * largura + i;
                    *p = f(j % largura, j / largura);
                }
            });
        }
    });
}

pub fn limpar(r: &Resultado, largura: usize, amostras: u32) -> Vec<V3> {
    let altura = r.cor.len() / largura;
    // divide pela cor da superfície para não borrar texturas
    let mut a: Vec<V3> = (0..r.cor.len()).map(|i| std::array::from_fn(|k| r.cor[i][k] / (r.albedo[i][k] + 0.02))).collect();
    let mut b = a.clone();
    let tolerancia = (4.0 / (amostras as f32).sqrt()).clamp(0.08, 1.5);
    const N: [f32; 3] = [0.375, 0.25, 0.0625];
    for passe in 0..5 {
        let passo = 1isize << passe;
        let entrada = &a;
        em_faixas(&mut b, largura, |x, y| {
            let i = y * largura + x;
            let (c, n, z) = (entrada[i], r.normal[i], r.dist[i]);
            let l = lum(c);
            let (mut soma, mut peso) = ([0.0f32; 3], 0.0f32);
            for dy in -2isize..=2 {
                for dx in -2isize..=2 {
                    let (xx, yy) = (x as isize + dx * passo, y as isize + dy * passo);
                    if xx < 0 || yy < 0 || xx >= largura as isize || yy >= altura as isize {
                        continue;
                    }
                    let j = yy as usize * largura + xx as usize;
                    let m = r.normal[j];
                    let ceu = ponto(n, n) < 0.01;
                    if ceu != (ponto(m, m) < 0.01) {
                        continue;
                    }
                    let wn = if ceu { 1.0 } else { ponto(normalizar(n), normalizar(m)).max(0.0).powi(64) };
                    let wz = (-(r.dist[j] - z).abs() / (0.02 * z * passo as f32 + 1e-3)).exp();
                    let wl = (-(lum(entrada[j]) - l).abs() / (tolerancia * (l + 0.1))).exp();
                    let w = N[dx.unsigned_abs()] * N[dy.unsigned_abs()] * wn * wz * wl;
                    soma = mais(soma, por(entrada[j], w));
                    peso += w;
                }
            }
            if peso > 1e-8 { por(soma, 1.0 / peso) } else { c }
        });
        std::mem::swap(&mut a, &mut b);
    }
    (0..a.len()).map(|i| std::array::from_fn(|k| a[i][k] * (r.albedo[i][k] + 0.02))).collect()
}

/// Halo à volta das zonas muito claras.
pub fn brilho(img: &mut [V3], largura: usize, forca: f32) {
    if forca <= 0.0 {
        return;
    }
    let altura = img.len() / largura;
    let (l, a) = ((largura / 4).max(1), (altura / 4).max(1));
    let mut pequeno = vec![[0.0f32; 3]; l * a];
    for y in 0..a {
        for x in 0..l {
            let mut s = [0.0; 3];
            for dy in 0..4 {
                for dx in 0..4 {
                    let c = img[(y * 4 + dy).min(altura - 1) * largura + (x * 4 + dx).min(largura - 1)];
                    let v = lum(c);
                    s = mais(s, por(c, ((v - 1.0).max(0.0) / v.max(1e-4)) / 16.0));
                }
            }
            pequeno[y * l + x] = s;
        }
    }
    let mut halo = vec![[0.0f32; 3]; l * a];
    for sigma in [2.0f32, 6.0, 16.0] {
        let raio = (sigma * 2.0) as isize;
        let pesos: Vec<f32> = (-raio..=raio).map(|i| (-(i * i) as f32 / (2.0 * sigma * sigma)).exp()).collect();
        let total: f32 = pesos.iter().sum();
        let desfocar = |orig: &[V3], horizontal: bool| {
            let mut s = vec![[0.0f32; 3]; l * a];
            em_faixas(&mut s, l, |x, y| {
                let mut ac = [0.0; 3];
                for (k, w) in pesos.iter().enumerate() {
                    let d = k as isize - raio;
                    let xx = if horizontal { (x as isize + d).clamp(0, l as isize - 1) as usize } else { x };
                    let yy = if horizontal { y } else { (y as isize + d).clamp(0, a as isize - 1) as usize };
                    ac = mais(ac, por(orig[yy * l + xx], w / total));
                }
                ac
            });
            s
        };
        let b = desfocar(&desfocar(&pequeno, true), false);
        for (h, v) in halo.iter_mut().zip(b) {
            *h = mais(*h, por(v, 1.0 / 3.0));
        }
    }
    for y in 0..altura {
        for x in 0..largura {
            let fx = ((x as f32 + 0.5) / 4.0 - 0.5).clamp(0.0, (l - 1) as f32);
            let fy = ((y as f32 + 0.5) / 4.0 - 0.5).clamp(0.0, (a - 1) as f32);
            let (x0, y0) = (fx as usize, fy as usize);
            let (x1, y1) = ((x0 + 1).min(l - 1), (y0 + 1).min(a - 1));
            let (tx, ty) = (fx - x0 as f32, fy - y0 as f32);
            let c = mais(
                por(mais(por(halo[y0 * l + x0], 1.0 - tx), por(halo[y0 * l + x1], tx)), 1.0 - ty),
                por(mais(por(halo[y1 * l + x0], 1.0 - tx), por(halo[y1 * l + x1], tx)), ty),
            );
            img[y * largura + x] = mais(img[y * largura + x], por(c, forca));
        }
    }
}

/// Tom ACES (aproximação de Narkowicz), igual à do motor de jogos. Devolve RGB de 8 bits.
pub fn para_ecra(img: &[V3], largura: usize, exposicao: f32, aces: bool) -> Vec<u8> {
    let altura = img.len() / largura;
    let mut s = Vec::with_capacity(img.len() * 3);
    for (i, c) in img.iter().enumerate() {
        // pontos de ruído mínimos para não haver bandas no céu
        let (x, y) = (i % largura, i / largura);
        let r = (((x * 1973 + y * 9277 + altura) * 26699) % 1024) as f32 / 1024.0;
        for k in 0..3 {
            let mut v = c[k] * exposicao;
            if aces {
                v *= 0.8;
                v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14);
            }
            s.push((v.clamp(0.0, 1.0).powf(1.0 / 2.2) * 255.0 + r).min(255.0) as u8);
        }
    }
    s
}

pub fn gravar_png(caminho: &std::path::Path, rgb: &[u8], largura: u32, altura: u32) -> Result<(), String> {
    let f = std::fs::File::create(caminho).map_err(|e| format!("{}: {e}", caminho.display()))?;
    let mut e = png::Encoder::new(std::io::BufWriter::new(f), largura, altura);
    e.set_color(png::ColorType::Rgb);
    e.set_depth(png::BitDepth::Eight);
    e.write_header().and_then(|mut w| w.write_image_data(rgb)).map_err(|e| e.to_string())
}
