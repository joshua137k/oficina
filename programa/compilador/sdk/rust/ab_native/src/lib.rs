//! SDK em Rust para módulos nativos do AppBuilder.
//!
//! Um módulo nativo é um programa que a app arranca escondido e com quem fala por stdin/stdout, um objeto JSON por
//! linha. Esta crate trata do protocolo: tu só escreves os métodos.
//!
//! ```no_run
//! use ab_native::{Call, Error, Server};
//! use serde::Deserialize;
//!
//! #[derive(Deserialize)]
//! struct Soma { a: f64, b: f64 }
//!
//! fn main() {
//!     let mut s = Server::new();
//!     s.handle("somar", |p: Soma, _c: &Call| Ok::<_, Error>(p.a + p.b));
//!     s.run();
//! }
//! ```
//!
//! Regras: o stdout é só do protocolo (não uses `println!`); para registo usa `eprintln!`, que a app grava num
//! ficheiro. Dados binários vão em base64. Cada linha tem no máximo 16 MB. Quando o stdin fecha, `run` termina.

use serde::{de::DeserializeOwned, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const PROTOCOL: u32 = 1;
pub const MAX_LINE: usize = 16 << 20;

static OUT: Mutex<()> = Mutex::new(());

fn write_line(v: &Value) -> bool {
    let s = match serde_json::to_string(v) {
        Ok(s) => s,
        Err(_) => return false,
    };
    if s.len() > MAX_LINE {
        return false;
    }
    let _g = OUT.lock().unwrap_or_else(|e| e.into_inner());
    let out = std::io::stdout();
    let mut o = out.lock();
    o.write_all(s.as_bytes()).is_ok() && o.write_all(b"\n").is_ok() && o.flush().is_ok()
}

/// Envia um evento à app (`m.on("nome", fn)`). Eventos muito frequentes são agrupados pela app por frame.
pub fn emit<T: Serialize>(event: &str, data: T) {
    if let Ok(d) = serde_json::to_value(data) {
        write_line(&json!({ "event": event, "data": d }));
    }
}

/// Erro de um método: chega ao JavaScript como `Error` com `.code` e `.data`.
/// Qualquer erro que se possa mostrar (`Display`) converte-se com `?`.
pub struct Error {
    pub message: String,
    pub code: Option<String>,
    pub data: Option<Value>,
}

impl Error {
    pub fn new(message: impl Into<String>) -> Self {
        Error { message: message.into(), code: None, data: None }
    }
    pub fn with_code(code: impl Into<String>, message: impl Into<String>) -> Self {
        Error { message: message.into(), code: Some(code.into()), data: None }
    }
    fn to_json(&self) -> Value {
        let mut o = json!({ "message": self.message });
        if let Some(c) = &self.code {
            o["code"] = json!(c);
        }
        if let Some(d) = &self.data {
            o["data"] = d.clone();
        }
        o
    }
}

impl<E: std::fmt::Display> From<E> for Error {
    fn from(e: E) -> Self {
        Error::new(e.to_string())
    }
}

/// Um pedido da app.
pub struct Call {
    pub id: u64,
    pub method: String,
    params: Value,
    cancelled: Arc<AtomicBool>,
}

impl Call {
    /// Os parâmetros como `Value`.
    pub fn raw(&self) -> &Value {
        &self.params
    }
    /// A app cancelou a chamada (AbortSignal ou timeout) ou o módulo vai fechar: pára o trabalho.
    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }
}

type Handler = Arc<dyn Fn(&Call) -> Result<Value, Error> + Send + Sync>;

pub struct Server {
    handlers: HashMap<String, Handler>,
}

impl Default for Server {
    fn default() -> Self {
        Self::new()
    }
}

impl Server {
    pub fn new() -> Self {
        Server { handlers: HashMap::new() }
    }

    /// Regista um método. Cada pedido corre na sua thread: pode demorar sem bloquear os outros.
    pub fn handle<P, R, E, F>(&mut self, method: &str, f: F)
    where
        P: DeserializeOwned,
        R: Serialize,
        E: Into<Error>,
        F: Fn(P, &Call) -> Result<R, E> + Send + Sync + 'static,
    {
        let h: Handler = Arc::new(move |c: &Call| {
            let p: P = serde_json::from_value(c.params.clone())
                .map_err(|e| Error::with_code("params", format!("parâmetros inválidos: {e}")))?;
            let r = f(p, c).map_err(Into::into)?;
            serde_json::to_value(r).map_err(|e| Error::new(e.to_string()))
        });
        self.handlers.insert(method.to_string(), h);
    }

    /// Envia "ready", atende pedidos até o stdin fechar e espera (até 2 s) pelos pedidos em curso.
    pub fn run(self) {
        write_line(&json!({ "event": "ready", "data": { "protocol": PROTOCOL } }));
        let handlers = Arc::new(self.handlers);
        let cancels: Arc<Mutex<HashMap<u64, Arc<AtomicBool>>>> = Arc::new(Mutex::new(HashMap::new()));
        let busy = Arc::new(AtomicUsize::new(0));
        let stdin = std::io::stdin();
        let mut rd = stdin.lock();
        let mut line = String::new();
        loop {
            line.clear();
            match rd.read_line(&mut line) {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }
            if line.len() > MAX_LINE {
                break;
            }
            let msg: Value = match serde_json::from_str(line.trim()) {
                Ok(v) => v,
                Err(_) => continue,
            };
            if let Some(id) = msg.get("cancel").and_then(Value::as_u64) {
                if let Some(f) = cancels.lock().unwrap_or_else(|e| e.into_inner()).get(&id) {
                    f.store(true, Ordering::Relaxed);
                }
                continue;
            }
            let id = match msg.get("id").and_then(Value::as_u64) {
                Some(i) => i,
                None => continue,
            };
            let method = msg.get("method").and_then(Value::as_str).unwrap_or("").to_string();
            let params = match msg.get("params") {
                Some(Value::Null) | None => json!({}),
                Some(p) => p.clone(),
            };
            let flag = Arc::new(AtomicBool::new(false));
            cancels.lock().unwrap_or_else(|e| e.into_inner()).insert(id, flag.clone());
            let (handlers, cancels2, busy2) = (handlers.clone(), cancels.clone(), busy.clone());
            busy.fetch_add(1, Ordering::SeqCst);
            std::thread::spawn(move || {
                let call = Call { id, method: method.clone(), params, cancelled: flag };
                let out = match handlers.get(&method) {
                    None => Err(Error::with_code("method_not_found", format!("método desconhecido: {method}"))),
                    Some(h) => std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| h(&call)))
                        .unwrap_or_else(|_| Err(Error::with_code("panic", "falha interna"))),
                };
                let resp = match out {
                    Ok(v) => json!({ "id": id, "result": v }),
                    Err(e) => json!({ "id": id, "error": e.to_json() }),
                };
                if !write_line(&resp) {
                    write_line(&json!({ "id": id, "error": { "message": "resposta inválida ou acima de 16 MB" } }));
                }
                cancels2.lock().unwrap_or_else(|e| e.into_inner()).remove(&id);
                busy2.fetch_sub(1, Ordering::SeqCst);
            });
        }
        // stdin fechado: cancela o que está em curso e dá 2 s para limpar
        for f in cancels.lock().unwrap_or_else(|e| e.into_inner()).values() {
            f.store(true, Ordering::Relaxed);
        }
        let t0 = Instant::now();
        while busy.load(Ordering::SeqCst) > 0 && t0.elapsed() < Duration::from_secs(2) {
            std::thread::sleep(Duration::from_millis(10));
        }
    }
}
