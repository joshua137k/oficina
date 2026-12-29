//! O trabalho pesado da app. No JavaScript: const rust = await AppBridge.module("backoffice"); rust.contar_primos(100000);
use wasm_bindgen::prelude::*;

/// Quantos números primos há até `ate`.
#[wasm_bindgen]
pub fn contar_primos(ate: u32) -> u32 {
    let n = ate as usize + 1;
    let mut composto = vec![false; n];
    let mut quantos = 0;
    for i in 2..n {
        if composto[i] {
            continue;
        }
        quantos += 1;
        let mut k = i * i;
        while k < n {
            composto[k] = true;
            k += i;
        }
    }
    quantos
}
