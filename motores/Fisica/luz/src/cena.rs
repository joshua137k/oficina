// Lê cenas: as exportadas pelo motor de jogos, as antigas do Light Render (FASE2), .glb/.gltf e .obj,
// e prepara os dados de cada fotograma para a placa gráfica.
use crate::bvh;
use crate::mat::*;
use serde_json::Value;
use std::path::Path;

#[derive(Clone, Copy)]
pub struct Camara {
    pub pos: V3,
    pub alvo: V3,
    pub fov: f32,
    pub abertura: f32,
    pub foco: f32,
}

#[derive(Clone)]
pub struct Material {
    pub cor: V3,
    pub emissivo: V3,
    pub rugosidade: f32,
    pub metal: f32,
    pub vidro: f32,
    pub ior: f32,
    pub textura: i32,
    pub corte: f32,
    /// Dispersão (µm²), índice da película, espessura em cima e em baixo (nm).
    pub otica: [f32; 4],
}
impl Default for Material {
    fn default() -> Self {
        Material { cor: [0.8; 3], emissivo: [0.0; 3], rugosidade: 0.85, metal: 0.0, vidro: 0.0, ior: 1.45, textura: -1, corte: 0.0, otica: [0.0; 4] }
    }
}

pub struct Textura { pub l: u32, pub a: u32, pub rgba: Vec<u8> }

#[derive(Default)]
pub struct Malha {
    pub pos: Vec<V3>,
    pub normal: Vec<V3>,
    pub uv: Vec<[f32; 2]>,
    pub cor: Vec<V3>,
    pub indices: Vec<u32>,
}

#[derive(Clone)]
pub struct Instancia { pub malha: usize, pub material: usize, pub m: M34, pub cor: V3, pub emite: f32 }

#[derive(Clone, Copy)]
pub struct Luz { pub tipo: u32, pub pos: V3, pub alcance: f32, pub cor: V3, pub dir: V3, pub cos_fora: f32, pub cos_dentro: f32, pub raio: f32 }

pub struct Fotograma { pub camara: Camara, pub instancias: Vec<Instancia>, pub luzes: Vec<Luz> }

pub struct Cena {
    pub materiais: Vec<Material>,
    pub texturas: Vec<Textura>,
    pub malhas: Vec<Malha>,
    pub fotogramas: Vec<Fotograma>,
    pub ceu: V3,
    pub chao: V3,
    pub fundo: Option<V3>,
    pub nevoa: f32,
    pub nevoa_cor: V3,
    pub largura: u32,
    pub altura: u32,
    pub fps: f32,
    pub fisico: bool,
}

impl Cena {
    fn vazia() -> Cena {
        Cena {
            materiais: vec![], texturas: vec![], malhas: vec![], fotogramas: vec![],
            ceu: [0.5, 0.62, 0.85], chao: [0.2, 0.18, 0.16], fundo: None, nevoa: 0.0, nevoa_cor: [0.8; 3],
            largura: 1280, altura: 720, fps: 30.0, fisico: false,
        }
    }
}

// ---------- leitura de JSON ----------

fn num(v: &Value, padrao: f32) -> f32 { v.as_f64().map_or(padrao, |x| x as f32) }
fn v3(v: &Value, padrao: V3) -> V3 {
    match v.as_array() {
        Some(a) if a.len() >= 3 => [num(&a[0], 0.0), num(&a[1], 0.0), num(&a[2], 0.0)],
        _ => padrao,
    }
}
fn lista(v: &Value) -> Vec<f32> { v.as_array().map_or(vec![], |a| a.iter().map(|x| num(x, 0.0)).collect()) }
fn grupos<const N: usize>(v: &Value) -> Vec<[f32; N]> {
    lista(v).chunks_exact(N).map(|c| std::array::from_fn(|i| c[i])).collect()
}

fn base64(s: &str) -> Vec<u8> {
    let mut saida = Vec::with_capacity(s.len() * 3 / 4);
    let (mut ac, mut bits) = (0u32, 0);
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue,
        };
        ac = (ac << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            saida.push((ac >> bits) as u8);
        }
    }
    saida
}

fn textura_png(bytes: &[u8]) -> Result<Textura, String> {
    let mut d = png::Decoder::new(bytes);
    d.set_transformations(png::Transformations::normalize_to_color8() | png::Transformations::ALPHA);
    let mut r = d.read_info().map_err(|e| e.to_string())?;
    let mut buf = vec![0; r.output_buffer_size()];
    let info = r.next_frame(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(info.buffer_size());
    let rgba = match info.color_type {
        png::ColorType::Rgba => buf,
        png::ColorType::GrayscaleAlpha => buf.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        _ => return Err("formato de textura não suportado".into()),
    };
    Ok(Textura { l: info.width, a: info.height, rgba })
}

pub fn carregar(caminho: &Path) -> Result<Cena, String> {
    let ext = caminho.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if ext == "glb" || ext == "gltf" || ext == "obj" {
        return modelo_solto(caminho, &ext);
    }
    let texto = std::fs::read_to_string(caminho).map_err(|e| format!("{}: {e}", caminho.display()))?;
    let j: Value = serde_json::from_str(&texto).map_err(|e| format!("JSON inválido: {e}"))?;
    if j["tipo"] == "cena-motor" {
        do_motor(&j)
    } else if j["objects"].is_array() {
        Ok(antiga(&j))
    } else {
        Err("não reconheço esta cena".into())
    }
}

// ---------- cena exportada pelo motor (motor/extras/exportar.js) ----------

fn luz_de(l: &Value) -> Luz {
    let tipo = match l["tipo"].as_str() { Some("foco") => 1, Some("sol") => 2, _ => 0 };
    let meio = (num(&l["angulo"], 50.0) / 2.0).to_radians();
    let k = num(&l["intensidade"], 1.0);
    Luz {
        tipo,
        pos: v3(&l["pos"], [0.0; 3]),
        alcance: num(&l["alcance"], 10.0),
        cor: por(v3(&l["cor"], [1.0; 3]), k),
        dir: if tipo == 2 { normalizar(por(v3(&l["direcao"], [0.0, -1.0, 0.0]), -1.0)) } else { normalizar(v3(&l["direcao"], [0.0, -1.0, 0.0])) },
        cos_fora: meio.cos(),
        cos_dentro: (meio * 0.7).cos(),
        raio: num(&l["raio"], if tipo == 2 { 0.012 } else { 0.15 }),
    }
}

/// Emissão: cor dada, ou `temperatura` em kelvin (corpo negro). `brilho` é a luminância à temperatura `referencia`.
fn brilho_de(m: &Value) -> V3 {
    let Some(t) = m["temperatura"].as_f64() else { return v3(&m["emissivo"], [0.0; 3]) };
    let c = fisica::otica::incandescencia(t, m["referencia"].as_f64().unwrap_or(t));
    std::array::from_fn(|k| (c[k] * m["brilho"].as_f64().unwrap_or(1.0)) as f32)
}
/// `abbe`: número de Abbe do vidro (menor = mais arco-íris). `pelicula`: { n, cima, baixo } em nm.
fn otica_de(m: &Value, ior: f32) -> [f32; 4] {
    let abbe = num(&m["abbe"], 0.0);
    let p = &m["pelicula"];
    // Cauchy: n(λ) = n_d + B·(1/λ² − 1/λd²), com B tirado da definição do número de Abbe (riscas F e C)
    [if abbe > 0.0 { (ior - 1.0) / abbe / 1.9091 } else { 0.0 }, if p.is_object() { num(&p["n"], 1.33) } else { 0.0 }, num(&p["cima"], 100.0), num(&p["baixo"], 600.0)]
}

fn do_motor(j: &Value) -> Result<Cena, String> {
    let mut c = Cena::vazia();
    c.largura = num(&j["largura"], 1280.0) as u32;
    c.altura = num(&j["altura"], 720.0) as u32;
    c.fps = num(&j["fps"], 30.0);
    c.fisico = j["fisico"] == true;
    c.ceu = v3(&j["ceu"], c.ceu);
    c.chao = v3(&j["chao"], c.chao);
    c.fundo = j["fundo"].as_array().map(|_| v3(&j["fundo"], [0.0; 3]));
    c.nevoa = num(&j["nevoa"]["densidade"], 0.0);
    c.nevoa_cor = v3(&j["nevoa"]["cor"], c.nevoa_cor);
    for t in j["texturas"].as_array().into_iter().flatten() {
        let s = t.as_str().unwrap_or("");
        c.texturas.push(textura_png(&base64(s.split(',').next_back().unwrap_or("")))?);
    }
    for m in j["materiais"].as_array().into_iter().flatten() {
        let ior = num(&m["ior"], 1.45);
        c.materiais.push(Material {
            cor: v3(&m["cor"], [0.8; 3]),
            emissivo: brilho_de(m),
            otica: otica_de(m, ior),
            rugosidade: num(&m["rugosidade"], 0.85),
            metal: num(&m["metal"], 0.0),
            vidro: num(&m["transmissao"], 0.0),
            ior,
            textura: m["textura"].as_i64().map_or(-1, |x| x as i32),
            corte: num(&m["corte"], 0.0),
        });
    }
    if c.materiais.is_empty() {
        c.materiais.push(Material::default());
    }
    for m in j["malhas"].as_array().into_iter().flatten() {
        c.malhas.push(Malha {
            pos: grupos::<3>(&m["posicao"]),
            normal: grupos::<3>(&m["normal"]),
            uv: grupos::<2>(&m["uv"]),
            cor: grupos::<4>(&m["cor"]).iter().map(|x| [x[0], x[1], x[2]]).collect(),
            indices: lista(&m["indices"]).iter().map(|&x| x as u32).collect(),
        });
    }
    for f in j["fotogramas"].as_array().into_iter().flatten() {
        let k = &f["camara"];
        let camara = Camara {
            pos: v3(&k["pos"], [0.0, 5.0, 10.0]),
            alvo: v3(&k["alvo"], [0.0; 3]),
            fov: num(&k["fov"], 55.0),
            abertura: num(&k["abertura"], 0.0),
            foco: num(&k["foco"], 0.0),
        };
        let instancias = f["objetos"].as_array().into_iter().flatten().map(|o| {
            let m = lista(&o["m"]);
            Instancia {
                malha: num(&o["malha"], 0.0) as usize,
                material: num(&o["material"], 0.0) as usize,
                m: if m.len() == 12 { std::array::from_fn(|i| m[i]) } else { IDENTIDADE },
                cor: v3(&o["cor"], [1.0; 3]),
                emite: num(&o["emite"], 0.0),
            }
        }).filter(|i| i.malha < c.malhas.len() && i.material < c.materiais.len()).collect();
        let luzes = f["luzes"].as_array().or(j["luzes"].as_array()).into_iter().flatten().map(luz_de).collect();
        c.fotogramas.push(Fotograma { camara, instancias, luzes });
    }
    if c.fotogramas.is_empty() {
        return Err("a cena não tem fotogramas".into());
    }
    Ok(c)
}

// ---------- formas básicas ----------

fn quadrado(c: &mut Malha, o: V3, u: V3, v: V3) {
    let n = normalizar(cruz(u, v));
    let b = c.pos.len() as u32;
    for (a, d) in [(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)] {
        c.pos.push(mais(o, mais(por(u, a), por(v, d))));
        c.normal.push(n);
        c.uv.push([a + 0.5, d + 0.5]);
    }
    c.indices.extend([b, b + 1, b + 2, b, b + 2, b + 3]);
}

fn cubo(l: V3) -> Malha {
    let mut m = Malha::default();
    let [x, y, z] = [[l[0], 0.0, 0.0], [0.0, l[1], 0.0], [0.0, 0.0, l[2]]];
    for (o, u, v) in [(z, x, y), (por(z, -1.0), por(x, -1.0), y), (x, por(z, -1.0), y), (por(x, -1.0), z, y), (y, x, por(z, -1.0)), (por(y, -1.0), x, z)] {
        quadrado(&mut m, por(o, 0.5), u, v);
    }
    m
}

fn esfera(r: f32) -> Malha {
    let (aneis, fatias) = (48u32, 96u32);
    let mut m = Malha::default();
    for i in 0..=aneis {
        let t = std::f32::consts::PI * i as f32 / aneis as f32;
        for k in 0..=fatias {
            let f = std::f32::consts::TAU * k as f32 / fatias as f32;
            let n = [t.sin() * f.cos(), t.cos(), t.sin() * f.sin()];
            m.pos.push(por(n, r));
            m.normal.push(n);
            m.uv.push([k as f32 / fatias as f32, i as f32 / aneis as f32]);
        }
    }
    for i in 0..aneis {
        for k in 0..fatias {
            let a = i * (fatias + 1) + k;
            let b = a + fatias + 1;
            m.indices.extend([a, a + 1, b, a + 1, b + 1, b]);
        }
    }
    m
}

fn matriz_trs(t: V3, rot_graus: V3, e: V3) -> M34 {
    let [a, b, c] = [rot_graus[0].to_radians(), rot_graus[1].to_radians(), rot_graus[2].to_radians()];
    let (sx, cx, sy, cy, sz, cz) = (a.sin(), a.cos(), b.sin(), b.cos(), c.sin(), c.cos());
    // R = Rz * Ry * Rx
    let r = [
        cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx,
        sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx,
        -sy, cy * sx, cy * cx,
    ];
    [r[0] * e[0], r[1] * e[1], r[2] * e[2], t[0], r[3] * e[0], r[4] * e[1], r[5] * e[2], t[1], r[6] * e[0], r[7] * e[1], r[8] * e[2], t[2]]
}

// ---------- cena antiga (FASE2) ----------

fn antiga(j: &Value) -> Cena {
    let mut c = Cena::vazia();
    let rs = &j["render_settings"];
    c.largura = num(&rs["width"], 1280.0) as u32;
    c.altura = num(&rs["height"], 720.0) as u32;
    let k = num(&j["environment"]["env_intensity"], 1.0);
    c.ceu = por([0.5, 0.7, 1.0], k);
    c.chao = por([1.0, 1.0, 1.0], k);
    for m in j["materials"].as_array().into_iter().flatten() {
        c.materiais.push(Material {
            cor: v3(&m["base_color"], [0.8; 3]),
            emissivo: v3(&m["emission"], [0.0; 3]),
            rugosidade: num(&m["roughness"], 0.5),
            metal: num(&m["metallic"], 0.0),
            vidro: num(&m["transmission"], 0.0),
            ior: num(&m["ior"], 1.45),
            textura: -1,
            corte: 0.0, ..Material::default() });
    }
    if c.materiais.is_empty() {
        c.materiais.push(Material::default());
    }
    let mut instancias = vec![];
    for o in j["objects"].as_array().into_iter().flatten() {
        let t = &o["transform"];
        let (malha, extra) = match o["type"].as_str().unwrap_or("") {
            "sphere" => (esfera(num(&o["radius"], 1.0)), [0.0; 3]),
            "cube" => (cubo(v3(&o["size"], [1.0; 3])), [0.0; 3]),
            "quad" | "plane" => {
                let s = lista(&o["size"]);
                let (l, a) = if s.len() == 2 { (s[0], s[1]) } else { (400.0, 400.0) };
                let mut m = Malha::default();
                quadrado(&mut m, [0.0; 3], [l, 0.0, 0.0], [0.0, 0.0, -a]);
                (m, [0.0; 3])
            }
            outro => {
                eprintln!("aviso: objeto «{outro}» da cena antiga ignorado");
                continue;
            }
        };
        let material = (num(&o["material_id"], 0.0) as usize).min(c.materiais.len() - 1);
        instancias.push(Instancia {
            malha: c.malhas.len(),
            material,
            m: matriz_trs(mais(v3(&t["position"], [0.0; 3]), extra), v3(&t["rotation_euler_deg"], [0.0; 3]), v3(&t["scale"], [1.0; 3])),
            cor: [1.0; 3],
            emite: 0.0,
        });
        c.malhas.push(malha);
    }
    let k = &j["camera"];
    let pos = v3(&k["position"], [0.0, 1.0, 5.0]);
    let (yaw, pit) = (num(&k["yaw_deg"], -90.0).to_radians(), num(&k["pitch_deg"], 0.0).to_radians());
    let foco = num(&k["focus_distance"], 10.0);
    let frente = [yaw.cos() * pit.cos(), pit.sin(), yaw.sin() * pit.cos()];
    let camara = Camara { pos, alvo: mais(pos, por(frente, foco)), fov: num(&k["fov_deg"], 45.0), abertura: num(&k["depth_of_field"], 0.0), foco };
    c.fotogramas.push(Fotograma { camara, instancias, luzes: vec![] });
    c
}

// ---------- um modelo solto (.glb, .gltf, .obj): chão, sol e câmara automáticos ----------

fn modelo_solto(caminho: &Path, ext: &str) -> Result<Cena, String> {
    let mut c = Cena::vazia();
    c.materiais.push(Material::default());
    let mut instancias = vec![];
    if ext == "obj" {
        let texto = std::fs::read_to_string(caminho).map_err(|e| e.to_string())?;
        let mut v: Vec<V3> = vec![];
        let mut m = Malha::default();
        for linha in texto.lines() {
            let mut p = linha.split_whitespace();
            match p.next() {
                Some("v") => {
                    let n: Vec<f32> = p.filter_map(|x| x.parse().ok()).collect();
                    if n.len() >= 3 {
                        v.push([n[0], n[1], n[2]]);
                    }
                }
                Some("f") => {
                    let ids: Vec<usize> = p
                        .filter_map(|x| x.split('/').next()?.parse::<i64>().ok())
                        .map(|i| if i < 0 { (v.len() as i64 + i) as usize } else { i as usize - 1 })
                        .filter(|&i| i < v.len())
                        .collect();
                    for k in 1..ids.len().saturating_sub(1) {
                        for i in [ids[0], ids[k], ids[k + 1]] {
                            m.indices.push(m.pos.len() as u32);
                            m.pos.push(v[i]);
                        }
                    }
                }
                _ => {}
            }
        }
        c.malhas.push(m);
        instancias.push(Instancia { malha: 0, material: 0, m: IDENTIDADE, cor: [1.0; 3], emite: 0.0 });
    } else {
        let (doc, buffers, imagens) = gltf::import(caminho).map_err(|e| e.to_string())?;
        for im in &imagens {
            use gltf::image::Format::*;
            let canais = match im.format { R8 => 1, R8G8 => 2, R8G8B8 => 3, R8G8B8A8 => 4, _ => 0 };
            let rgba = if canais == 0 {
                vec![255; (im.width * im.height * 4) as usize]
            } else {
                im.pixels.chunks_exact(canais).flat_map(|p| match canais {
                    1 => [p[0], p[0], p[0], 255],
                    2 => [p[0], p[0], p[0], p[1]],
                    3 => [p[0], p[1], p[2], 255],
                    _ => [p[0], p[1], p[2], p[3]],
                }).collect()
            };
            c.texturas.push(Textura { l: im.width, a: im.height, rgba });
        }
        let cena = doc.default_scene().or_else(|| doc.scenes().next()).ok_or("o glTF não tem cena")?;
        let mut pilha: Vec<(gltf::Node, [[f32; 4]; 4])> = cena.nodes().map(|n| (n, [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]])).collect();
        while let Some((no, pai)) = pilha.pop() {
            let l = no.transform().matrix();
            let m: [[f32; 4]; 4] = std::array::from_fn(|col| std::array::from_fn(|lin| (0..4).map(|k| pai[k][lin] * l[col][k]).sum()));
            for f in no.children() {
                pilha.push((f, m));
            }
            let Some(malha) = no.mesh() else { continue };
            for prim in malha.primitives() {
                if prim.mode() != gltf::mesh::Mode::Triangles {
                    continue;
                }
                let r = prim.reader(|b| Some(&buffers[b.index()]));
                let Some(pos) = r.read_positions() else { continue };
                let pos: Vec<V3> = pos.collect();
                let mat = prim.material();
                let pbr = mat.pbr_metallic_roughness();
                let cor = pbr.base_color_factor();
                c.materiais.push(Material {
                    cor: [cor[0], cor[1], cor[2]],
                    emissivo: mat.emissive_factor(),
                    rugosidade: pbr.roughness_factor(),
                    metal: pbr.metallic_factor(),
                    textura: pbr.base_color_texture().map_or(-1, |t| t.texture().source().index() as i32),
                    corte: if mat.alpha_mode() == gltf::material::AlphaMode::Mask { mat.alpha_cutoff().unwrap_or(0.5) } else { 0.0 },
                    ..Material::default()
                });
                c.malhas.push(Malha {
                    indices: r.read_indices().map_or_else(|| (0..pos.len() as u32).collect(), |i| i.into_u32().collect()),
                    normal: r.read_normals().map_or(vec![], |n| n.collect()),
                    uv: r.read_tex_coords(0).map_or(vec![], |u| u.into_f32().collect()),
                    cor: vec![],
                    pos,
                });
                instancias.push(Instancia {
                    malha: c.malhas.len() - 1,
                    material: c.materiais.len() - 1,
                    m: [m[0][0], m[1][0], m[2][0], m[3][0], m[0][1], m[1][1], m[2][1], m[3][1], m[0][2], m[1][2], m[2][2], m[3][2]],
                    cor: [1.0; 3],
                    emite: 0.0,
                });
            }
        }
    }
    let (mut mn, mut mx) = ([f32::MAX; 3], [f32::MIN; 3]);
    for i in &instancias {
        for &p in &c.malhas[i.malha].pos {
            let q = transformar(&i.m, p);
            mn = minimo(mn, q);
            mx = maximo(mx, q);
        }
    }
    if mn[0] > mx[0] {
        return Err("o modelo não tem triângulos".into());
    }
    let centro = por(mais(mn, mx), 0.5);
    let raio = (comprimento(menos(mx, mn)) / 2.0).max(0.01);
    let mut chao = Malha::default();
    quadrado(&mut chao, [centro[0], mn[1] - raio * 0.001, centro[2]], [raio * 40.0, 0.0, 0.0], [0.0, 0.0, -raio * 40.0]);
    c.materiais.push(Material { cor: [0.35; 3], rugosidade: 0.6, ..Material::default() });
    instancias.push(Instancia { malha: c.malhas.len(), material: c.materiais.len() - 1, m: IDENTIDADE, cor: [1.0; 3], emite: 0.0 });
    c.malhas.push(chao);
    let camara = Camara {
        pos: mais(centro, por(normalizar([0.8, 0.45, 1.0]), raio * 3.0)),
        alvo: centro,
        fov: 40.0,
        abertura: 0.0,
        foco: 0.0,
    };
    let sol = Luz { tipo: 2, pos: [0.0; 3], alcance: 0.0, cor: [2.4, 2.25, 2.0], dir: normalizar([0.45, 0.8, 0.35]), cos_fora: 0.0, cos_dentro: 0.0, raio: 0.02 };
    c.fotogramas.push(Fotograma { camara, instancias, luzes: vec![sol] });
    Ok(c)
}

// ---------- dados para a placa gráfica ----------

pub struct Preparada {
    pub tris: Vec<[f32; 4]>,
    pub nos: Vec<[f32; 4]>,
    pub mats: Vec<[f32; 4]>,
    pub tex: Vec<u32>,
    pub emis: Vec<[f32; 4]>,
    pub luzes: Vec<[f32; 4]>,
    pub n_tris: u32,
    pub n_luzes: u32,
    pub n_emis: u32,
    pub potencia: f32,
    pub ceu: V3,
    pub chao: V3,
    pub fundo: Option<V3>,
    pub nevoa: f32,
    pub nevoa_cor: V3,
    pub fisico: bool,
    pub minimo: V3,
    pub maximo: V3,
}

pub fn preparar(c: &Cena, f: &Fotograma) -> Preparada {
    let mut tris: Vec<[[f32; 4]; 7]> = vec![];
    let (mut mins, mut maxs) = (vec![], vec![]);
    let mut materiais = c.materiais.clone();
    let mut variantes = std::collections::HashMap::new();
    for i in &f.instancias {
        let m = &c.malhas[i.malha];
        // o brilho próprio de uma cópia cria uma variante do material
        let material = if i.emite > 0.0 {
            *variantes.entry((i.material, i.emite.to_bits(), i.cor.map(f32::to_bits))).or_insert_with(|| {
                let mut x = materiais[i.material].clone();
                for k in 0..3 {
                    x.emissivo[k] += x.cor[k] * i.cor[k] * i.emite;
                }
                materiais.push(x);
                materiais.len() - 1
            })
        } else {
            i.material
        };
        let mundo: Vec<V3> = m.pos.iter().map(|&p| transformar(&i.m, p)).collect();
        let normais: Vec<V3> = m.normal.iter().map(|&n| transformar_normal(&i.m, n)).collect();
        for t in m.indices.chunks_exact(3) {
            let ids = [t[0] as usize, t[1] as usize, t[2] as usize];
            if ids.iter().any(|&k| k >= mundo.len()) {
                continue;
            }
            let [a, b, d] = ids.map(|k| mundo[k]);
            let e1 = menos(b, a);
            let e2 = menos(d, a);
            let ng = cruz(e1, e2);
            if comprimento(ng) < 1e-12 {
                continue;
            }
            let ng = normalizar(ng);
            let n = ids.map(|k| normais.get(k).copied().unwrap_or(ng));
            let uv = ids.map(|k| m.uv.get(k).copied().unwrap_or([0.0, 0.0]));
            let mut tinta = i.cor;
            if !m.cor.is_empty() {
                for k in 0..3 {
                    tinta[k] *= ids.iter().map(|&v| m.cor.get(v).map_or(1.0, |c| c[k])).sum::<f32>() / 3.0;
                }
            }
            let v4 = |p: V3, w: f32| [p[0], p[1], p[2], w];
            tris.push([
                v4(a, f32::from_bits(material as u32)),
                v4(e1, uv[0][0]),
                v4(e2, uv[0][1]),
                v4(n[0], uv[1][0]),
                v4(n[1], uv[1][1]),
                v4(n[2], uv[2][0]),
                [uv[2][1], tinta[0], tinta[1], tinta[2]],
            ]);
            mins.push(minimo(a, minimo(b, d)));
            maxs.push(maximo(a, maximo(b, d)));
        }
    }
    let (nos, ordem) = bvh::construir(&mins, &maxs);
    let ordenados: Vec<[[f32; 4]; 7]> = ordem.iter().map(|&i| tris[i]).collect();

    // o shader lê o índice do material como número, não como bits
    let mut saida = Vec::with_capacity(ordenados.len() * 7);
    let mut emis: Vec<[f32; 4]> = vec![];
    let mut potencia = 0.0f32;
    for (i, t) in ordenados.iter().enumerate() {
        let mi = t[0][3].to_bits() as usize;
        let mut t = *t;
        t[0][3] = mi as f32;
        saida.extend_from_slice(&t);
        let p = lum(materiais[mi].emissivo);
        if p > 0.0 {
            let area = comprimento(cruz([t[1][0], t[1][1], t[1][2]], [t[2][0], t[2][1], t[2][2]])) / 2.0;
            potencia += p * area;
            emis.push([f32::from_bits(i as u32), potencia, area, 0.0]);
        }
    }
    for e in &mut emis {
        e[1] /= potencia;
    }

    let mats = materiais
        .iter()
        .flat_map(|m| {
            [
                [m.cor[0], m.cor[1], m.cor[2], m.rugosidade],
                [m.emissivo[0], m.emissivo[1], m.emissivo[2], m.metal],
                [m.vidro, m.ior, if (m.textura as usize) < c.texturas.len() && m.textura >= 0 { m.textura as f32 } else { -1.0 }, m.corte],
                m.otica,
            ]
        })
        .collect();
    let mut tex = vec![0u32; c.texturas.len() * 4];
    for (k, t) in c.texturas.iter().enumerate() {
        tex[k * 4] = tex.len() as u32;
        tex[k * 4 + 1] = t.l;
        tex[k * 4 + 2] = t.a;
        tex.extend(t.rgba.chunks_exact(4).map(|p| u32::from_le_bytes([p[0], p[1], p[2], p[3]])));
    }
    let luzes = f
        .luzes
        .iter()
        .flat_map(|l| {
            [
                [l.pos[0], l.pos[1], l.pos[2], l.alcance],
                [l.cor[0], l.cor[1], l.cor[2], l.tipo as f32],
                [l.dir[0], l.dir[1], l.dir[2], l.cos_fora],
                [l.raio, l.cos_dentro, 0.0, 0.0],
            ]
        })
        .collect();
    let (mn, mx) = match nos.first() {
        Some(a) => ([a[0], a[1], a[2]], [nos[1][0], nos[1][1], nos[1][2]]),
        None => ([0.0; 3], [0.0; 3]),
    };
    Preparada {
        n_tris: (saida.len() / 7) as u32,
        n_luzes: f.luzes.len() as u32,
        n_emis: emis.len() as u32,
        potencia: potencia.max(1e-6),
        tris: saida,
        nos,
        mats,
        tex,
        emis,
        luzes,
        ceu: c.ceu,
        chao: c.chao,
        fundo: c.fundo,
        nevoa: c.nevoa,
        nevoa_cor: c.nevoa_cor,
        fisico: c.fisico,
        minimo: mn,
        maximo: mx,
    }
}
