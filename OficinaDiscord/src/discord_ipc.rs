// Protocolo IPC local do Discord Desktop (Windows Named Pipe \\.\pipe\discord-ipc-0..9) em Rust puro.
use crate::escapar_json;
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;

#[derive(Clone, Debug)]
pub struct Atividade {
    pub jogo: String,
    pub detalhe: String,
    pub estado: String,
    pub imagem: String,
    pub texto_imagem: String,
    pub app_id: String,
    pub inicio: u64,
}

pub struct ClienteDiscord {
    pipe: Option<File>,
    contador: u64,
}

impl ClienteDiscord {
    pub fn novo() -> Self {
        Self { pipe: None, contador: 0 }
    }

    pub fn ligado(&self) -> bool {
        self.pipe.is_some()
    }

    pub fn fechar(&mut self) {
        self.pipe = None;
    }

    /// Abre o primeiro pipe disponível do Discord Desktop e faz o handshake com o client_id.
    pub fn ligar(&mut self, client_id: &str) -> Result<(), String> {
        self.fechar();
        let mut ultimo_erro = String::from("Discord Desktop não encontrado (abre o Discord no PC).");
        for i in 0..10 {
            let caminho = format!(r"\\.\pipe\discord-ipc-{i}");
            match OpenOptions::new().read(true).write(true).open(&caminho) {
                Ok(mut f) => {
                    let payload = format!("{{\"v\":1,\"client_id\":\"{}\"}}", escapar_json(client_id));
                    if let Err(e) = enviar_pacote(&mut f, OP_HANDSHAKE, &payload) {
                        ultimo_erro = format!("Falha no handshake IPC: {e}");
                        continue;
                    }
                    if let Err(e) = ler_pacote(&mut f) {
                        ultimo_erro = format!("Resposta inválida do Discord: {e}");
                        continue;
                    }
                    self.pipe = Some(f);
                    return Ok(());
                }
                Err(_) => continue,
            }
        }
        Err(ultimo_erro)
    }

    /// Atualiza o estado «A jogar ...» no perfil do utilizador.
    pub fn definir_atividade(&mut self, a: &Atividade) -> Result<(), String> {
        self.contador += 1;
        let pid = std::process::id();
        let mut partes = Vec::new();
        if !a.detalhe.trim().is_empty() {
            partes.push(format!("\"details\":\"{}\"", escapar_json(a.detalhe.trim())));
        }
        if !a.estado.trim().is_empty() {
            partes.push(format!("\"state\":\"{}\"", escapar_json(a.estado.trim())));
        }
        if a.inicio > 0 {
            partes.push(format!("\"timestamps\":{{\"start\":{}}}", a.inicio));
        }
        if !a.imagem.trim().is_empty() {
            let texto = if a.texto_imagem.trim().is_empty() {
                a.jogo.trim()
            } else {
                a.texto_imagem.trim()
            };
            partes.push(format!(
                "\"assets\":{{\"large_image\":\"{}\",\"large_text\":\"{}\"}}",
                escapar_json(a.imagem.trim()),
                escapar_json(texto)
            ));
        }
        let payload = format!(
            "{{\"cmd\":\"SET_ACTIVITY\",\"args\":{{\"pid\":{pid},\"activity\":{{{}}}}},\"nonce\":\"oficina-{}\"}}",
            partes.join(","),
            self.contador
        );
        self.enviar_frame(&payload)
    }

    /// Limpa o estado «A jogar» no Discord.
    pub fn limpar_atividade(&mut self) -> Result<(), String> {
        self.contador += 1;
        let pid = std::process::id();
        let payload = format!(
            "{{\"cmd\":\"SET_ACTIVITY\",\"args\":{{\"pid\":{pid},\"activity\":null}},\"nonce\":\"oficina-clear-{}\"}}",
            self.contador
        );
        self.enviar_frame(&payload)
    }

    fn enviar_frame(&mut self, payload: &str) -> Result<(), String> {
        let f = self
            .pipe
            .as_mut()
            .ok_or_else(|| "Discord não ligado".to_string())?;
        enviar_pacote(f, OP_FRAME, payload).map_err(|e| format!("Erro a enviar ao Discord: {e}"))?;
        let _ = ler_pacote(f).map_err(|e| format!("Erro a ler resposta do Discord: {e}"))?;
        Ok(())
    }
}

fn enviar_pacote(f: &mut File, op: u32, payload: &str) -> std::io::Result<()> {
    let bytes = payload.as_bytes();
    let mut cab = [0u8; 8];
    cab[0..4].copy_from_slice(&op.to_le_bytes());
    cab[4..8].copy_from_slice(&(bytes.len() as u32).to_le_bytes());
    f.write_all(&cab)?;
    f.write_all(bytes)?;
    f.flush()
}

fn ler_pacote(f: &mut File) -> std::io::Result<(u32, String)> {
    let mut cab = [0u8; 8];
    f.read_exact(&mut cab)?;
    let op = u32::from_le_bytes([cab[0], cab[1], cab[2], cab[3]]);
    let len = u32::from_le_bytes([cab[4], cab[5], cab[6], cab[7]]).min(65536) as usize;
    let mut dados = vec![0u8; len];
    if len > 0 {
        f.read_exact(&mut dados)?;
    }
    Ok((op, String::from_utf8_lossy(&dados).to_string()))
}
