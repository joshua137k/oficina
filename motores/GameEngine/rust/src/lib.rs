//! Parte pesada do motor, em Rust. Os ficheiros fisica*.rs e voxel.rs são do motor: `motor atualizar`
//! substitui-os.
//! O teu código vai em jogo.rs (nunca é substituído).
use wasm_bindgen::prelude::*;

#[cfg(feature = "fisica2d")]
mod fisica2d;
#[cfg(feature = "fisica3d")]
mod fisica3d;
#[cfg(feature = "fisicareal")]
mod fisicareal;
mod jogo;
#[cfg(feature = "fisica3d")]
mod varredura;
mod voxel;

/// Memória do WebAssembly, para o JavaScript ler as posições sem cópias.
#[wasm_bindgen]
pub fn memoria() -> JsValue {
    wasm_bindgen::memory()
}
