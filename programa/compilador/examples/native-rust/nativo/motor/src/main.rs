// Módulo nativo de exemplo (Rust). A app chama estes métodos com AppBridge.native("motor").
use ab_native::{emit, Call, Error, Server};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Deserialize)]
struct Soma {
    a: f64,
    b: f64,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Contar {
    ate: u32,
    #[serde(rename = "passoMs")]
    passo_ms: u64,
}

fn main() {
    let mut s = Server::new();

    s.handle("somar", |p: Soma, _c: &Call| Ok::<_, Error>(p.a + p.b));

    s.handle("sistema", |_p: Value, _c: &Call| {
        Ok::<_, Error>(json!({
            "os": std::env::consts::OS,
            "arch": std::env::consts::ARCH,
            "pid": std::process::id(),
            "exe": std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default(),
        }))
    });

    // contar: demora e manda eventos de progresso; para se a app cancelar (AbortSignal ou timeout)
    s.handle("contar", |p: Contar, c: &Call| {
        let ate = if p.ate == 0 { 10 } else { p.ate };
        let passo = if p.passo_ms == 0 { 100 } else { p.passo_ms };
        for i in 1..=ate {
            std::thread::sleep(Duration::from_millis(passo));
            if c.is_cancelled() {
                return Err(Error::with_code("cancelado", format!("cancelado em {i}")));
            }
            emit("progresso", json!({ "feito": i, "total": ate }));
        }
        Ok(json!({ "contou": ate }))
    });

    s.handle("falhar", |_p: Value, _c: &Call| Err::<Value, _>(Error::with_code("exemplo", "falha de propósito")));

    s.handle("rajada", |_p: Value, _c: &Call| {
        for i in 0..5000 {
            emit("tick", i);
        }
        Ok::<_, Error>(5000)
    });

    s.handle("abortar", |_p: Value, _c: &Call| {
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_millis(50));
            std::process::exit(3);
        });
        Ok::<_, Error>("a sair")
    });

    eprintln!("motor pronto");
    s.run();
}
