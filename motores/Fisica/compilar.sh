#!/bin/sh
# Compila a física para o browser e põe-a no laboratório.
cd "$(dirname "$0")" && cargo build --release -p fisica-wasm --target wasm32-unknown-unknown && cp target/wasm32-unknown-unknown/release/fisica_wasm.wasm laboratorio/fisica.wasm && ls -l laboratorio/fisica.wasm
