//! Laboratório: cada teste do motor de física como uma cena que o browser pode desenhar.
//! Interface C simples: `abrir`, `avancar`, `mudar`, `quadro` e ponteiros para os resultados.
mod cena_ar;
mod cena_carro;
mod cenas;
mod cenas_campo;
mod cenas_eletro;
mod cenas_mat;

use fisica::colisao3::Geo3;
use fisica::mat::*;

/// Valor medido, ao lado do que a teoria manda.
pub struct Medida {
    pub nome: &'static str,
    pub valor: f64,
    pub esperado: Option<f64>,
    /// Desvio aceite, em valor absoluto.
    pub tol: f64,
    pub unidade: &'static str,
}
pub fn med(nome: &'static str, valor: f64, unidade: &'static str) -> Medida { Medida { nome, valor, esperado: None, tol: 0., unidade } }
pub fn cmp(nome: &'static str, valor: f64, esperado: f64, tol: f64, unidade: &'static str) -> Medida {
    Medida { nome, valor, esperado: Some(esperado), tol, unidade }
}

/// O que se desenha num fotograma. Tudo em números simples, lidos diretamente da memória.
#[derive(Default)]
pub struct Quadro {
    /// Por objeto: x, y, z, visível, qx, qy, qz, qw.
    pub corpos: Vec<f32>,
    /// Por objeto: r, g, b (linear), emissão. Vazio = cores da descrição.
    pub cores: Vec<f32>,
    /// Por ponto: x, y, z, r, g, b.
    pub pontos: Vec<f32>,
    /// Por segmento: a, b, cor (9 números).
    pub linhas: Vec<f32>,
    /// Triângulos soltos: posição e cor (6 números por vértice).
    pub tri: Vec<f32>,
    /// Imagem RGBA.
    pub campo: Vec<u8>,
    gama: Vec<u8>,
}
impl Quadro {
    pub fn corpo(&mut self, x: V3, q: Quat, visivel: bool) {
        let [w, a, b, c] = q.0;
        self.corpos.extend([x[0], x[1], x[2], visivel as u8 as f64, a, b, c, w].map(|v| v as f32));
    }
    pub fn cor(&mut self, c: V3, emite: f64) { self.cores.extend([c[0], c[1], c[2], emite].map(|v| v as f32)); }
    pub fn ponto(&mut self, x: V3, c: [f64; 3]) { self.pontos.extend([x[0], x[1], x[2], c[0], c[1], c[2]].map(|v| v as f32)); }
    pub fn linha(&mut self, a: V3, b: V3, c: V3) { self.linhas.extend([a, b, c].iter().flat_map(|v| v.0.map(|x| x as f32))); }
    pub fn pixel(&mut self, c: [f64; 3]) {
        // de linear para o ecrã, por tabela: uma potência por pixel era o que mais tempo gastava
        if self.gama.is_empty() {
            self.gama = (0..4096).map(|i| ((i as f64 / 4095.).powf(2. / 2.2) * 255.) as u8).collect();
        }
        let [r, g, b] = c.map(|x| self.gama[(x.clamp(0., 1.).sqrt() * 4095.) as usize]);
        self.campo.extend([r, g, b, 255]);
    }
    fn limpar(&mut self) {
        self.corpos.clear();
        self.cores.clear();
        self.pontos.clear();
        self.linhas.clear();
        self.tri.clear();
        self.campo.clear();
    }
}

pub trait Cena {
    /// Objetos, câmara, comandos e tamanho da imagem, em JSON.
    fn descricao(&self) -> String;
    /// Avança `dt` segundos de ecrã.
    fn avancar(&mut self, dt: f64);
    fn mudar(&mut self, _comando: usize, _valor: f64) {}
    fn quadro(&self, q: &mut Quadro);
    /// Muda quando os objetos da descrição passam a ter outra forma.
    fn versao(&self) -> u32 { 0 }
    /// Número da última pancada e o som dela (48 kHz).
    fn som(&self) -> (u32, &[f32]) { (0, &[]) }
    fn medidas(&self) -> Vec<Medida>;
}

// ---------- ajudas para a descrição ----------
pub fn v3j(v: V3) -> String { format!("[{:.5},{:.5},{:.5}]", v[0], v[1], v[2]) }
pub fn geo(g: &Geo3, cor: &str, brilho: f64) -> String {
    let f = match g {
        Geo3::Esfera { r, .. } => format!("\"f\":\"esfera\",\"r\":{r:.5}"),
        Geo3::Capsula { a, b, r } => format!("\"f\":\"capsula\",\"a\":{},\"b\":{},\"r\":{r:.5}", v3j(*a), v3j(*b)),
        Geo3::Convexo(c) => {
            let v: Vec<String> = c.v.iter().map(|p| v3j(*p)).collect();
            let f: Vec<String> = c.faces.iter().map(|f| format!("{f:?}")).collect();
            format!("\"f\":\"malha\",\"v\":[{}],\"i\":[{}]", v.join(","), f.join(","))
        }
    };
    format!("{{{f},\"cor\":\"{cor}\",\"brilho\":{brilho}}}")
}
pub fn caixa(h: V3, cor: &str) -> String { format!("{{\"f\":\"caixa\",\"h\":{},\"cor\":\"{cor}\",\"brilho\":0.3}}", v3j(h)) }
/// Cilindro deitado ao longo de z.
pub fn cil_z(r: f64, meia: f64, cor: &str, brilho: f64) -> String { format!("{{\"f\":\"cilz\",\"r\":{r:.5},\"m\":{meia:.5},\"cor\":\"{cor}\",\"brilho\":{brilho}}}") }
pub fn comando(nome: &str, min: f64, max: f64, passo: f64, valor: f64, unidade: &str) -> String {
    format!("{{\"nome\":\"{nome}\",\"min\":{min},\"max\":{max},\"passo\":{passo},\"valor\":{valor},\"un\":\"{unidade}\"}}")
}
pub fn botao(nome: &str) -> String { format!("{{\"nome\":\"{nome}\",\"botao\":true}}") }
pub fn interruptor(nome: &str, v: bool) -> String { format!("{{\"nome\":\"{nome}\",\"liga\":{v}}}") }
pub fn desc(cam: V3, alvo: V3, chao: Option<f64>, objetos: Vec<String>, comandos: Vec<String>, extra: &str) -> String {
    format!(
        "{{\"cam\":{},\"alvo\":{},\"chao\":{},\"objetos\":[{}],\"comandos\":[{}]{extra}}}",
        v3j(cam), v3j(alvo), chao.map_or("null".into(), |c| c.to_string()), objetos.join(","), comandos.join(",")
    )
}

/// Quantas páginas há.
pub const CENAS: u32 = 42;
fn criar(id: u32) -> Option<Box<dyn Cena>> {
    if id == 23 {
        return Some(Box::new(cena_carro::Conducao::novo()));
    }
    if id == 41 {
        return Some(Box::new(cena_ar::ArQuente::novo(1, 1600., 60.)));
    }
    cenas::criar(id).or_else(|| cenas_campo::criar(id)).or_else(|| cenas_eletro::criar(id)).or_else(|| cenas_mat::criar(id))
}

struct Lab {
    cena: Option<Box<dyn Cena>>,
    q: Quadro,
    texto: String,
}
// O browser corre isto num só fio; o estado vive aqui para a interface ser só números.
static mut LAB: Lab = Lab { cena: None, q: Quadro { corpos: vec![], cores: vec![], pontos: vec![], linhas: vec![], tri: vec![], campo: vec![], gama: vec![] }, texto: String::new() };
fn lab() -> &'static mut Lab { unsafe { &mut *std::ptr::addr_of_mut!(LAB) } }

#[no_mangle]
pub extern "C" fn abrir(id: u32) -> u32 {
    let l = lab();
    l.cena = None;
    l.cena = criar(id);
    l.texto = l.cena.as_ref().map_or(String::new(), |c| c.descricao());
    l.cena.is_some() as u32
}
#[no_mangle]
pub extern "C" fn avancar(dt: f64) {
    if let Some(c) = &mut lab().cena {
        c.avancar(dt);
    }
}
#[no_mangle]
pub extern "C" fn mudar(i: u32, v: f64) {
    if let Some(c) = &mut lab().cena {
        c.mudar(i as usize, v);
    }
}
#[no_mangle]
pub extern "C" fn quadro() {
    let l = lab();
    l.q.limpar();
    if let Some(c) = &l.cena {
        c.quadro(&mut l.q);
    }
}
#[no_mangle]
pub extern "C" fn medir() {
    let l = lab();
    let n = |x: f64| if x.is_finite() { format!("{x:e}") } else { "null".into() };
    let m: Vec<String> = l.cena.as_ref().map_or(vec![], |c| c.medidas()).iter().map(|m| {
        format!("{{\"nome\":\"{}\",\"v\":{},\"e\":{},\"tol\":{},\"un\":\"{}\"}}", m.nome, n(m.valor), m.esperado.map_or("null".into(), n), n(m.tol), m.unidade)
    }).collect();
    l.texto = format!("[{}]", m.join(","));
}
macro_rules! saida {
    ($p:ident, $n:ident, $c:ident) => {
        #[no_mangle]
        pub extern "C" fn $p() -> *const u8 { lab().q.$c.as_ptr() as *const u8 }
        #[no_mangle]
        pub extern "C" fn $n() -> usize { lab().q.$c.len() }
    };
}
saida!(corpos_p, corpos_n, corpos);
saida!(cores_p, cores_n, cores);
saida!(pontos_p, pontos_n, pontos);
saida!(linhas_p, linhas_n, linhas);
saida!(tri_p, tri_n, tri);
saida!(campo_p, campo_n, campo);
#[no_mangle]
pub extern "C" fn texto_p() -> *const u8 { lab().texto.as_ptr() }
#[no_mangle]
pub extern "C" fn texto_n() -> usize { lab().texto.len() }

#[no_mangle]
pub extern "C" fn cenas() -> u32 { CENAS }
#[no_mangle]
pub extern "C" fn versao() -> u32 { lab().cena.as_ref().map_or(0, |c| c.versao()) }
/// Volta a escrever a descrição da cena aberta.
#[no_mangle]
pub extern "C" fn descrever() {
    let l = lab();
    l.texto = l.cena.as_ref().map_or(String::new(), |c| c.descricao());
}
#[no_mangle]
pub extern "C" fn som_vez() -> u32 { lab().cena.as_ref().map_or(0, |c| c.som().0) }
#[no_mangle]
pub extern "C" fn som_p() -> *const u8 { lab().cena.as_ref().map_or(std::ptr::null(), |c| c.som().1.as_ptr() as *const u8) }
#[no_mangle]
pub extern "C" fn som_n() -> usize { lab().cena.as_ref().map_or(0, |c| c.som().1.len()) }

/// Impressão digital do estado de uma cena ao fim de `n` passos: tem de ser igual no PC e no browser.
#[no_mangle]
pub extern "C" fn impressao(id: u32, n: u32) -> u32 {
    let Some(mut c) = criar(id) else { return 0 };
    for _ in 0..n {
        c.avancar(1. / 60.);
    }
    let mut q = Quadro::default();
    c.quadro(&mut q);
    let mut h = 0x811c9dc5u32;
    let mut junta = |b: u8| h = (h ^ b as u32).wrapping_mul(16777619);
    [&q.corpos, &q.pontos, &q.tri, &q.linhas].iter().for_each(|v| v.iter().for_each(|x| x.to_bits().to_le_bytes().into_iter().for_each(&mut junta)));
    q.campo.iter().for_each(|b| junta(*b));
    h
}

#[cfg(test)]
mod testes {
    use super::*;
    /// Todas as cenas correm 10 s sem falhar e as medidas ficam dentro do que a teoria manda.
    #[test]
    fn todas_as_cenas() {
        let mut maus = vec![];
        for id in 0..CENAS {
            let Some(mut c) = criar(id) else { panic!("falta a cena {id}") };
            let t = std::time::Instant::now();
            for _ in 0..900 {
                c.avancar(1. / 60.);
            }
            let ms = t.elapsed().as_secs_f64() / 0.9;
            println!("--- {id}: {ms:.2} ms por fotograma, impressão {:08x}", impressao(id, 60));
            let mut q = Quadro::default();
            c.quadro(&mut q);
            assert!(q.corpos.iter().chain(&q.pontos).chain(&q.tri).all(|x| x.is_finite()), "cena {id}");
            for m in c.medidas() {
                let ok = m.esperado.map_or(true, |e| (m.valor - e).abs() <= m.tol);
                println!("  {} {}: {:.6} {} {}", if ok { " " } else { "X" }, m.nome, m.valor, m.unidade, m.esperado.map_or(String::new(), |e| format!("(esperado {e:.6} ± {:.1e})", m.tol)));
                if !ok {
                    maus.push((id, m.nome));
                }
            }
        }
        assert!(maus.is_empty(), "{maus:?}");
    }
}
