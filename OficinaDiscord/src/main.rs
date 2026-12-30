// OficinaDiscord: ponte externa em Rust puro (zero dependências) que liga jogos da Oficina
// a correr no navegador (Chrome/Edge/Firefox) ao Discord Desktop via Named Pipe IPC.
// Corre discretamente na bandeja do Windows sem abrir janela de consola.

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

#[cfg(target_os = "windows")]
mod bandeja;
mod discord_ipc;
mod painel_html;

use discord_ipc::{Atividade, ClienteDiscord};
use std::fs;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const PORTA: u16 = 6490;
const EXPIRACAO_SEGUNDOS: u64 = 35;

/// Estado partilhado entre o servidor HTTP local e a thread do IPC Discord.
struct EstadoPonte {
    app_id_padrao: String,
    app_id_ativo: String,
    atividade: Option<Atividade>,
    ultima_batida: Option<Instant>,
    discord_ligado: bool,
    ultimo_erro: String,
    sujo: bool,
}

impl EstadoPonte {
    /// Cria o estado inicial com o Application ID lido do ficheiro de configuração.
    fn novo(app_id_padrao: String) -> Self {
        Self {
            app_id_padrao,
            app_id_ativo: String::new(),
            atividade: None,
            ultima_batida: None,
            discord_ligado: false,
            ultimo_erro: String::new(),
            sujo: false,
        }
    }
}

/// Caminho do ficheiro de configuração ao lado do executável.
fn caminho_config() -> PathBuf {
    let base = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join("oficina-discord.json")
}

/// Lê o Application ID padrão guardado no disco, ou devolve vazio se ainda não houver.
fn ler_app_id_config() -> String {
    let caminho = caminho_config();
    let Ok(texto) = fs::read_to_string(caminho) else {
        return String::new();
    };
    extrair_campo_json(&texto, "appId").unwrap_or_default()
}

/// Grava o Application ID padrão no ficheiro JSON ao lado do executável.
fn gravar_app_id_config(app_id: &str) {
    let conteudo = format!("{{\n  \"appId\": \"{}\"\n}}\n", escapar_json(app_id));
    let _ = fs::write(caminho_config(), conteudo);
}

/// Escapa caracteres especiais para uma string JSON válida.
pub fn escapar_json(texto: &str) -> String {
    let mut saida = String::with_capacity(texto.len());
    for c in texto.chars() {
        match c {
            '"' => saida.push_str("\\\""),
            '\\' => saida.push_str("\\\\"),
            '\n' => saida.push_str("\\n"),
            '\r' => saida.push_str("\\r"),
            '\t' => saida.push_str("\\t"),
            c if (c as u32) < 0x20 => {}
            c => saida.push(c),
        }
    }
    saida
}

/// Extrai uma string simples de um JSON plano ("chave": "valor").
fn extrair_campo_json(json: &str, chave: &str) -> Option<String> {
    let padrao = format!("\"{}\"", chave);
    let pos = json.find(&padrao)?;
    let resto = &json[pos + padrao.len()..];
    let dois_pontos = resto.find(':')?;
    let valor = resto[dois_pontos + 1..].trim_start();
    if !valor.starts_with('"') {
        return None;
    }
    let mut saida = String::new();
    let mut chars = valor[1..].chars();
    while let Some(c) = chars.next() {
        if c == '\\' {
            if let Some(prox) = chars.next() {
                match prox {
                    'n' => saida.push('\n'),
                    'r' => saida.push('\r'),
                    't' => saida.push('\t'),
                    '"' => saida.push('"'),
                    '\\' => saida.push('\\'),
                    outro => saida.push(outro),
                }
            }
        } else if c == '"' {
            return Some(saida);
        } else {
            saida.push(c);
        }
    }
    None
}

/// Extrai um inteiro positivo opcional de um JSON plano ("chave": 123456).
fn extrair_u64_json(json: &str, chave: &str) -> Option<u64> {
    let padrao = format!("\"{}\"", chave);
    let pos = json.find(&padrao)?;
    let resto = &json[pos + padrao.len()..];
    let dois_pontos = resto.find(':')?;
    let valor = resto[dois_pontos + 1..].trim_start();
    let digitos: String = valor.chars().take_while(|c| c.is_ascii_digit()).collect();
    digitos.parse::<u64>().ok()
}

/// Extrai um booleano simples de um JSON plano ("chave": true/false).
fn extrair_bool_json(json: &str, chave: &str) -> Option<bool> {
    let padrao = format!("\"{}\"", chave);
    let pos = json.find(&padrao)?;
    let resto = &json[pos + padrao.len()..];
    let dois_pontos = resto.find(':')?;
    let valor = resto[dois_pontos + 1..].trim_start();
    if valor.starts_with("true") {
        Some(true)
    } else if valor.starts_with("false") {
        Some(false)
    } else {
        None
    }
}

/// Devolve o timestamp Unix atual em segundos.
fn agora_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Envia uma resposta HTTP completa com cabeçalhos CORS e Private Network Access.
fn responder(mut stream: TcpStream, status: &str, tipo: &str, corpo: &str) {
    let resp = format!(
        "HTTP/1.1 {status}\r\n\
         Content-Type: {tipo}\r\n\
         Content-Length: {}\r\n\
         Access-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n\
         Access-Control-Allow-Headers: Content-Type\r\n\
         Access-Control-Allow-Private-Network: true\r\n\
         Connection: close\r\n\r\n{corpo}",
        corpo.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

/// Lê um pedido HTTP simples (cabeçalhos + corpo até 16 KB) da ligação TCP.
fn ler_pedido(stream: &mut TcpStream) -> Option<(String, String, String)> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let mut buf = Vec::with_capacity(2048);
    let mut temp = [0u8; 2048];
    let mut fim_cabecalho = None;
    let mut tamanho_corpo = 0usize;

    loop {
        let n = stream.read(&mut temp).ok()?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&temp[..n]);
        if fim_cabecalho.is_none() {
            if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                fim_cabecalho = Some(pos + 4);
                let cab = String::from_utf8_lossy(&buf[..pos]);
                for linha in cab.lines() {
                    if let Some((k, v)) = linha.split_once(':') {
                        if k.eq_ignore_ascii_case("Content-Length") {
                            tamanho_corpo = v.trim().parse::<usize>().unwrap_or(0).min(16384);
                        }
                    }
                }
            }
        }
        if let Some(inicio_corpo) = fim_cabecalho {
            if buf.len() >= inicio_corpo + tamanho_corpo {
                break;
            }
        }
        if buf.len() > 24576 {
            break;
        }
    }

    let inicio_corpo = fim_cabecalho?;
    let cab = String::from_utf8_lossy(&buf[..inicio_corpo - 4]);
    let primeira = cab.lines().next()?;
    let mut partes = primeira.split_whitespace();
    let metodo = partes.next()?.to_string();
    let caminho = partes.next()?.split('?').next().unwrap_or("/").to_string();
    let fim_real = (inicio_corpo + tamanho_corpo).min(buf.len());
    let corpo = String::from_utf8_lossy(&buf[inicio_corpo..fim_real]).to_string();
    Some((metodo, caminho, corpo))
}

/// Processa cada ligação HTTP recebida na porta local.
fn tratar_cliente(mut stream: TcpStream, estado: Arc<Mutex<EstadoPonte>>, porta: u16) {
    let Some((metodo, caminho, corpo)) = ler_pedido(&mut stream) else {
        return;
    };
    if metodo == "OPTIONS" {
        responder(stream, "204 No Content", "text/plain; charset=utf-8", "");
        return;
    }

    match (metodo.as_str(), caminho.as_str()) {
        ("GET", "/") => {
            responder(stream, "200 OK", "text/html; charset=utf-8", painel_html::PAGINA);
        }
        ("GET", "/estado") => {
            let e = estado.lock().unwrap();
            let (jogo, detalhe, estado_txt) = match &e.atividade {
                Some(a) => (a.jogo.as_str(), a.detalhe.as_str(), a.estado.as_str()),
                None => ("", "", ""),
            };
            #[cfg(target_os = "windows")]
            let arranque = bandeja::arranque_ativo();
            #[cfg(not(target_os = "windows"))]
            let arranque = false;
            let json = format!(
                "{{\"ok\":true,\"porta\":{},\"discordLigado\":{},\"iniciarComWindows\":{},\"appIdPadrao\":\"{}\",\"appIdAtivo\":\"{}\",\"jogo\":\"{}\",\"detalhe\":\"{}\",\"estado\":\"{}\",\"erro\":\"{}\"}}",
                porta,
                e.discord_ligado,
                arranque,
                escapar_json(&e.app_id_padrao),
                escapar_json(&e.app_id_ativo),
                escapar_json(jogo),
                escapar_json(detalhe),
                escapar_json(estado_txt),
                escapar_json(&e.ultimo_erro),
            );
            responder(stream, "200 OK", "application/json; charset=utf-8", &json);
        }
        ("POST", "/presenca") => {
            let jogo = extrair_campo_json(&corpo, "jogo").unwrap_or_else(|| "Jogo da Oficina".to_string());
            let detalhe = extrair_campo_json(&corpo, "detalhe").unwrap_or_else(|| format!("A jogar {jogo}"));
            let sub = extrair_campo_json(&corpo, "estado").unwrap_or_default();
            let imagem = extrair_campo_json(&corpo, "imagem").unwrap_or_default();
            let texto_imagem = extrair_campo_json(&corpo, "textoImagem").unwrap_or_else(|| jogo.clone());
            let app_id = extrair_campo_json(&corpo, "appId").unwrap_or_default();
            let inicio = extrair_u64_json(&corpo, "inicio").unwrap_or_else(agora_unix);

            let mut e = estado.lock().unwrap();
            e.atividade = Some(Atividade {
                jogo,
                detalhe,
                estado: sub,
                imagem,
                texto_imagem,
                app_id,
                inicio,
            });
            e.ultima_batida = Some(Instant::now());
            e.sujo = true;
            responder(stream, "200 OK", "application/json; charset=utf-8", "{\"ok\":true}");
        }
        ("POST", "/limpar") => {
            let mut e = estado.lock().unwrap();
            e.atividade = None;
            e.ultima_batida = None;
            e.sujo = true;
            responder(stream, "200 OK", "application/json; charset=utf-8", "{\"ok\":true}");
        }
        ("POST", "/config") => {
            let novo_id = extrair_campo_json(&corpo, "appId").unwrap_or_default().trim().to_string();
            gravar_app_id_config(&novo_id);
            let mut e = estado.lock().unwrap();
            e.app_id_padrao = novo_id;
            e.sujo = true;
            responder(stream, "200 OK", "application/json; charset=utf-8", "{\"ok\":true}");
        }
        ("POST", "/arranque") => {
            let ativo = extrair_bool_json(&corpo, "ativo").unwrap_or(false);
            #[cfg(target_os = "windows")]
            let res = bandeja::definir_arranque(ativo);
            #[cfg(not(target_os = "windows"))]
            let res: Result<(), String> = Err("Só disponível no Windows.".to_string());
            match res {
                Ok(()) => responder(
                    stream,
                    "200 OK",
                    "application/json; charset=utf-8",
                    &format!("{{\"ok\":true,\"iniciarComWindows\":{ativo}}}"),
                ),
                Err(err) => responder(
                    stream,
                    "500 Internal Server Error",
                    "application/json; charset=utf-8",
                    &format!("{{\"ok\":false,\"erro\":\"{}\"}}", escapar_json(&err)),
                ),
            }
        }
        ("POST", "/sair") => {
            responder(stream, "200 OK", "application/json; charset=utf-8", "{\"ok\":true}");
            thread::spawn(|| {
                thread::sleep(Duration::from_millis(120));
                #[cfg(target_os = "windows")]
                bandeja::pedir_saida();
                #[cfg(not(target_os = "windows"))]
                std::process::exit(0);
            });
        }
        _ => {
            responder(stream, "404 Not Found", "application/json; charset=utf-8", "{\"erro\":\"rota desconhecida\"}");
        }
    }
}

/// Thread de fundo que mantém o IPC com o Discord Desktop sincronizado e limpa presenças expiradas.
fn ciclo_discord(estado: Arc<Mutex<EstadoPonte>>) {
    let mut cliente = ClienteDiscord::novo();
    let mut ultimo_id = String::new();
    let mut tinha_atividade = false;

    loop {
        thread::sleep(Duration::from_millis(350));

        let (ativ_copia, id_alvo, precisa_enviar) = {
            let mut e = estado.lock().unwrap();
            if let Some(t) = e.ultima_batida {
                if t.elapsed() > Duration::from_secs(EXPIRACAO_SEGUNDOS) {
                    e.atividade = None;
                    e.ultima_batida = None;
                    e.sujo = true;
                }
            }
            let id_escolhido = e
                .atividade
                .as_ref()
                .filter(|a| !a.app_id.trim().is_empty())
                .map(|a| a.app_id.trim().to_string())
                .unwrap_or_else(|| e.app_id_padrao.trim().to_string());
            let mudou = e.sujo || (id_escolhido != ultimo_id && !id_escolhido.is_empty());
            e.sujo = false;
            (e.atividade.clone(), id_escolhido, mudou)
        };

        if id_alvo.is_empty() {
            if cliente.ligado() {
                cliente.fechar();
            }
            let mut e = estado.lock().unwrap();
            e.discord_ligado = false;
            e.app_id_ativo.clear();
            e.ultimo_erro = "Define o Application ID da tua app do Discord no painel.".to_string();
            continue;
        }

        // Troca de Application ID (ex.: entrou num jogo com appId próprio)
        if id_alvo != ultimo_id && cliente.ligado() {
            cliente.fechar();
        }

        if !cliente.ligado() {
            match cliente.ligar(&id_alvo) {
                Ok(()) => {
                    ultimo_id = id_alvo.clone();
                    let mut e = estado.lock().unwrap();
                    e.discord_ligado = true;
                    e.app_id_ativo = id_alvo.clone();
                    e.ultimo_erro.clear();
                    if let Some(ref ativ) = ativ_copia {
                        if let Err(err) = cliente.definir_atividade(ativ) {
                            e.ultimo_erro = err;
                            e.discord_ligado = false;
                            cliente.fechar();
                        } else {
                            tinha_atividade = true;
                        }
                    }
                }
                Err(err) => {
                    let mut e = estado.lock().unwrap();
                    e.discord_ligado = false;
                    e.ultimo_erro = err;
                }
            }
            continue;
        }

        if precisa_enviar {
            let res = match &ativ_copia {
                Some(ativ) => {
                    tinha_atividade = true;
                    cliente.definir_atividade(ativ)
                }
                None if tinha_atividade => {
                    tinha_atividade = false;
                    cliente.limpar_atividade()
                }
                None => Ok(()),
            };
            if let Err(err) = res {
                cliente.fechar();
                let mut e = estado.lock().unwrap();
                e.discord_ligado = false;
                e.ultimo_erro = err;
                e.sujo = true;
            }
        }
    }
}

/// Abre o painel de estado no navegador padrão do Windows (sem piscar janela de consola).
fn abrir_painel_no_browser(porta: u16) {
    let url = format!("http://127.0.0.1:{porta}/");
    #[cfg(target_os = "windows")]
    bandeja::abrir_url(&url);
}

/// Lê a porta opcional passada via `--porta <num>`, mantendo 6490 como padrão.
fn ler_porta_args() -> u16 {
    let args: Vec<String> = std::env::args().collect();
    for par in args.windows(2) {
        if par[0] == "--porta" || par[0] == "--port" {
            if let Ok(p) = par[1].parse::<u16>() {
                if p > 0 {
                    return p;
                }
            }
        }
    }
    PORTA
}

fn main() {
    let silencioso = std::env::args().any(|a| a == "--silencioso" || a == "--quiet");
    let porta = ler_porta_args();
    let app_id = ler_app_id_config();
    let estado = Arc::new(Mutex::new(EstadoPonte::novo(app_id)));

    let listener = match TcpListener::bind(("127.0.0.1", porta)) {
        Ok(l) => l,
        Err(_) => {
            // Já existe uma instância a correr em segundo plano: abre só o painel e sai.
            if !silencioso {
                abrir_painel_no_browser(porta);
            }
            return;
        }
    };

    let estado_ipc = Arc::clone(&estado);
    thread::spawn(move || ciclo_discord(estado_ipc));

    let estado_http = Arc::clone(&estado);
    thread::spawn(move || {
        for ligacao in listener.incoming() {
            if let Ok(stream) = ligacao {
                let e = Arc::clone(&estado_http);
                thread::spawn(move || tratar_cliente(stream, e, porta));
            }
        }
    });

    if !silencioso {
        abrir_painel_no_browser(porta);
    }

    #[cfg(target_os = "windows")]
    bandeja::correr_bandeja(porta);

    #[cfg(not(target_os = "windows"))]
    loop {
        thread::sleep(Duration::from_secs(60));
    }
}
