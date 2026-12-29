//! backoffice: código Rust compilado para WebAssembly pelo AppBuilder.
//! Cada função marcada com #[wasm_bindgen] fica disponível no JavaScript:
//!
//!     const m = await AppBridge.module("backoffice");
//!     m.fft_magnitude(new Float64Array(4096));
//!
//! Tipos suportados nas assinaturas: números, bool, String, &[f64] / Vec<f64> (Float64Array),
//! &[u8] / Vec<u8> (Uint8Array), Result<_, JsError> (lança exceção no JS), etc.
//! Podes acrescentar qualquer crate ao Cargo.toml (matemática, imagem, compressão...).

use nalgebra::DMatrix;
use rustfft::{num_complex::Complex, FftPlanner};
use wasm_bindgen::prelude::*;

/// Versão deste módulo.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Magnitude da FFT de um sinal real. Devolve N/2 valores (frequências 0 .. fs/2).
#[wasm_bindgen]
pub fn fft_magnitude(samples: &[f64]) -> Vec<f64> {
    let n = samples.len();
    if n == 0 {
        return Vec::new();
    }
    let mut buf: Vec<Complex<f64>> = samples.iter().map(|&x| Complex::new(x, 0.0)).collect();
    FftPlanner::new().plan_fft_forward(n).process(&mut buf);
    buf.iter().take(n / 2).map(|c| c.norm()).collect()
}

/// Multiplica duas matrizes n×n (linha a linha) e devolve o produto (também linha a linha).
#[wasm_bindgen]
pub fn matmul(a: &[f64], b: &[f64], n: usize) -> Result<Vec<f64>, JsError> {
    if a.len() != n * n || b.len() != n * n {
        return Err(JsError::new("as matrizes têm de ter n*n elementos"));
    }
    let a = DMatrix::from_row_slice(n, n, a);
    let b = DMatrix::from_row_slice(n, n, b);
    Ok((a * b).transpose().as_slice().to_vec())
}

/// Resolve o sistema linear A·x = b (A n×n, linha a linha) por decomposição LU.
#[wasm_bindgen]
pub fn solve(a: &[f64], b: &[f64], n: usize) -> Result<Vec<f64>, JsError> {
    if a.len() != n * n || b.len() != n {
        return Err(JsError::new("A tem de ser n×n e b de tamanho n"));
    }
    let a = DMatrix::from_row_slice(n, n, a);
    let b = DMatrix::from_column_slice(n, 1, b);
    match a.lu().solve(&b) {
        Some(x) => Ok(x.as_slice().to_vec()),
        None => Err(JsError::new("sistema sem solução única (matriz singular)")),
    }
}
