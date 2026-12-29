mod bvh;
mod cena;
mod gpu;
mod imagem;
mod mat;

use cena::{Camara, Cena};
use mat::*;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Instant;

const AJUDA: &str = "Light Render 3 (Rust, placa gráfica)

  lightrender render <cena> [-o saida.png|saida.mp4]
  lightrender sondas <cena> [-o luz.sondas.json]      (luz indireta para o motor de jogos)

<cena>: cena exportada pelo motor (.json), cena antiga do Light Render (.json), .glb, .gltf ou .obj

  --largura N  --altura N     tamanho da imagem
  --amostras N                raios por píxel (imagem: 256; vídeo: 64; sondas: 512)
  --ressaltos N               ressaltos da luz (6)
  --exposicao X               (1.0)
  --brilho X                  halo das luzes, 0 desliga (0.15)
  --tom aces|nenhum           (aces)
  --abertura X  --foco X      desfoque de profundidade, em metros
  --desfoque-movimento X      0 a 1, só o movimento da câmara (0.5 em vídeo)
  --nevoa X                   densidade da névoa com feixes de luz
  --fotograma N               só este fotograma
  --sem-limpeza               não tirar o ruído
  --limite X                  corta píxeis soltos muito brilhantes (20)
  --fisico                    vidro só pelo caminho refratado e Fresnel exato
  --passo X                   sondas: distância entre sondas, em metros (2)";

struct Opcoes(Vec<String>);
impl Opcoes {
    fn texto(&self, nome: &str) -> Option<&str> {
        self.0.iter().position(|a| a == nome).and_then(|i| self.0.get(i + 1)).map(String::as_str)
    }
    fn num(&self, nome: &str, padrao: f32) -> Result<f32, String> {
        match self.texto(nome) {
            None => Ok(padrao),
            Some(t) => t.parse().map_err(|_| format!("{nome}: «{t}» não é um número")),
        }
    }
    fn tem(&self, nome: &str) -> bool {
        self.0.iter().any(|a| a == nome)
    }
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.len() < 2 {
        println!("{AJUDA}");
        return;
    }
    let o = Opcoes(args[2..].to_vec());
    let entrada = PathBuf::from(&args[1]);
    let r = match args[0].as_str() {
        "render" => render(&entrada, &o),
        "sondas" => sondas(&entrada, &o),
        _ => Err(format!("não conheço o comando «{}»\n\n{AJUDA}", args[0])),
    };
    if let Err(e) = r {
        eprintln!("erro: {e}");
        std::process::exit(1);
    }
}

fn abrir(entrada: &Path, o: &Opcoes) -> Result<Cena, String> {
    let mut c = cena::carregar(entrada)?;
    c.nevoa = o.num("--nevoa", c.nevoa)?;
    c.fisico |= o.tem("--fisico");
    Ok(c)
}

fn misturar(a: &Camara, b: &Camara, t: f32) -> Camara {
    let l = |x: f32, y: f32| x + (y - x) * t;
    Camara {
        pos: std::array::from_fn(|i| l(a.pos[i], b.pos[i])),
        alvo: std::array::from_fn(|i| l(a.alvo[i], b.alvo[i])),
        fov: l(a.fov, b.fov),
        abertura: l(a.abertura, b.abertura),
        foco: l(a.foco, b.foco),
    }
}

fn render(entrada: &Path, o: &Opcoes) -> Result<(), String> {
    let c = abrir(entrada, o)?;
    let saida = PathBuf::from(o.texto("-o").unwrap_or("render.png"));
    let video = saida.extension().is_some_and(|e| e.eq_ignore_ascii_case("mp4"));
    let mut largura = o.num("--largura", c.largura as f32)? as u32;
    let mut altura = o.num("--altura", c.altura as f32)? as u32;
    if video {
        largura &= !1;
        altura &= !1;
    }
    if largura < 8 || altura < 8 || largura > 7680 || altura > 4320 {
        return Err("tamanho de imagem fora dos limites".into());
    }
    let amostras = (o.num("--amostras", if video { 64.0 } else { 256.0 })? as u32).max(1);
    let ressaltos = o.num("--ressaltos", 6.0)? as u32;
    let exposicao = o.num("--exposicao", 1.0)?;
    let halo = o.num("--brilho", 0.15)?;
    let limite = o.num("--limite", 20.0)?;
    let aces = o.texto("--tom") != Some("nenhum");
    let arrasto = o.num("--desfoque-movimento", if video { 0.5 } else { 0.0 })?.clamp(0.0, 1.0);
    let todos: Vec<usize> = match o.texto("--fotograma") {
        Some(_) => vec![(o.num("--fotograma", 0.0)? as usize).min(c.fotogramas.len() - 1)],
        None if video => (0..c.fotogramas.len()).collect(),
        None => vec![0],
    };

    let placa = gpu::Gpu::nova()?;
    println!("{} · {largura}x{altura} · {amostras} amostras · {} fotograma(s)", placa.nome, todos.len());
    let mut ffmpeg = if video {
        Some(
            Command::new("ffmpeg")
                .args(["-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", &format!("{largura}x{altura}"), "-r", &c.fps.to_string(), "-i", "-", "-c:v", "libx264", "-crf", "17", "-pix_fmt", "yuv420p"])
                .arg(&saida)
                .stdin(Stdio::piped())
                .spawn()
                .map_err(|e| format!("não consegui arrancar o ffmpeg ({e}); instala-o ou grava em .png"))?,
        )
    } else {
        None
    };
    let inicio = Instant::now();
    for (k, &i) in todos.iter().enumerate() {
        let f = &c.fotogramas[i];
        let prep = cena::preparar(&c, f);
        let alvo = placa.preparar(&prep, largura, altura);
        let mut cam = f.camara;
        cam.abertura = o.num("--abertura", cam.abertura)?;
        cam.foco = o.num("--foco", cam.foco)?;
        let seguinte = c.fotogramas.get(i + 1).map(|x| x.camara);
        // o arrasto da câmara é feito em 8 posições entre este fotograma e o seguinte
        let partes = if arrasto > 0.0 && seguinte.is_some() { 8.min(amostras) } else { 1 };
        let mut feitas = 0;
        for p in 0..partes {
            let quantas = (amostras - feitas) / (partes - p);
            let posicao = match seguinte {
                Some(s) if partes > 1 => {
                    let mut x = misturar(&cam, &s, arrasto * p as f32 / partes as f32);
                    x.abertura = cam.abertura;
                    x.foco = cam.foco;
                    x
                }
                _ => cam,
            };
            placa.acumular(&alvo, gpu::uniforme(&prep, &posicao, largura, altura, ressaltos, limite), feitas, quantas);
            feitas += quantas;
        }
        let r = placa.ler(&alvo);
        let mut img = if o.tem("--sem-limpeza") { r.cor.clone() } else { imagem::limpar(&r, largura as usize, amostras) };
        imagem::brilho(&mut img, largura as usize, halo);
        let rgb = imagem::para_ecra(&img, largura as usize, exposicao, aces);
        match &mut ffmpeg {
            Some(p) => p.stdin.as_mut().unwrap().write_all(&rgb).map_err(|e| format!("o ffmpeg parou: {e}"))?,
            None => imagem::gravar_png(&saida, &rgb, largura, altura)?,
        }
        println!("  {}/{} · {} triângulos · {:.1} s", k + 1, todos.len(), prep.n_tris, inicio.elapsed().as_secs_f32());
    }
    if let Some(mut p) = ffmpeg {
        drop(p.stdin.take());
        if !p.wait().map_err(|e| e.to_string())?.success() {
            return Err("o ffmpeg falhou".into());
        }
    }
    println!("gravado: {}", saida.display());
    Ok(())
}

fn sondas(entrada: &Path, o: &Opcoes) -> Result<(), String> {
    let c = abrir(entrada, o)?;
    let saida = PathBuf::from(o.texto("-o").unwrap_or("luz.sondas.json"));
    let passo_pedido = o.num("--passo", 2.0)?.max(0.1);
    let amostras = (o.num("--amostras", 512.0)? as u32).max(1);
    let ressaltos = o.num("--ressaltos", 5.0)? as u32;
    let prep = cena::preparar(&c, &c.fotogramas[0]);
    if prep.n_tris == 0 {
        return Err("a cena não tem geometria".into());
    }
    // a grelha cobre a cena; sobe um pouco acima do topo para quem salta
    let mn = prep.minimo;
    let mx = mais(prep.maximo, [0.0, 1.0, 0.0]);
    let mut passo = passo_pedido;
    let n = loop {
        let n: [u32; 3] = std::array::from_fn(|k| (((mx[k] - mn[k]) / passo).ceil() as u32 + 1).clamp(2, 256));
        if (n[0] as u64) * (n[1] as u64) * (n[2] as u64) <= 20_000 {
            break n;
        }
        passo *= 1.2;
    };
    let passos: V3 = std::array::from_fn(|k| (mx[k] - mn[k]).max(0.1) / (n[k] - 1) as f32);
    let total = n[0] * n[1] * n[2];
    let largura = 384u32;
    let altura = (total * 6).div_ceil(largura);

    let placa = gpu::Gpu::nova()?;
    println!("{} · {}x{}x{} = {total} sondas · {amostras} amostras", placa.nome, n[0], n[1], n[2]);
    let alvo = placa.preparar(&prep, largura, altura);
    let cam = c.fotogramas[0].camara;
    let mut u = gpu::uniforme(&prep, &cam, largura, altura, ressaltos, o.num("--limite", 20.0)?);
    u.ceu[3] = 1.0;
    u.sonda_o = [mn[0], mn[1] + 0.05, mn[2], u.sonda_o[3]];
    u.sonda_p = [passos[0], passos[1], passos[2], 0.0];
    u.sonda_n = [n[0], n[1], n[2], 0];
    let inicio = Instant::now();
    placa.acumular(&alvo, u, 0, amostras);
    let r = placa.ler(&alvo);

    let mut valor: Vec<[V3; 6]> = (0..total as usize).map(|s| std::array::from_fn(|f| r.cor[s * 6 + f])).collect();
    // sondas dentro de objetos (veem as costas das faces) herdam das vizinhas
    let mut boa: Vec<bool> = (0..total as usize).map(|s| (0..6).map(|f| r.costas[s * 6 + f]).sum::<f32>() / 6.0 < 0.25).collect();
    let passos_i = [1isize, n[0] as isize, (n[0] * n[1]) as isize];
    for _ in 0..n.iter().max().copied().unwrap_or(1) {
        let antes = boa.clone();
        for s in 0..total as usize {
            if antes[s] {
                continue;
            }
            let (mut soma, mut quantas) = ([[0.0f32; 3]; 6], 0.0);
            let g = [s % n[0] as usize, s / n[0] as usize % n[1] as usize, s / (n[0] * n[1]) as usize];
            for eixo in 0..3 {
                for d in [-1isize, 1] {
                    let v = g[eixo] as isize + d;
                    let t = (s as isize + d * passos_i[eixo]) as usize;
                    if v < 0 || v >= n[eixo] as isize || !antes[t] {
                        continue;
                    }
                    for f in 0..6 {
                        soma[f] = mais(soma[f], valor[t][f]);
                    }
                    quantas += 1.0;
                }
            }
            if quantas > 0.0 {
                valor[s] = soma.map(|x| por(x, 1.0 / quantas));
                boa[s] = true;
            }
        }
    }
    let dados: Vec<String> = valor.iter().flatten().flatten().map(|x| format!("{:.4}", x)).collect();
    let json = format!(
        "{{\"tipo\":\"sondas\",\"origem\":[{},{},{}],\"passo\":[{},{},{}],\"n\":[{},{},{}],\"dados\":[{}]}}",
        mn[0], mn[1] + 0.05, mn[2], passos[0], passos[1], passos[2], n[0], n[1], n[2], dados.join(",")
    );
    std::fs::write(&saida, json).map_err(|e| format!("{}: {e}", saida.display()))?;
    println!("gravado: {} ({:.1} s)", saida.display(), inicio.elapsed().as_secs_f32());
    Ok(())
}
