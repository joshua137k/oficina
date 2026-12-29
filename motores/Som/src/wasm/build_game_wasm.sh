#!/usr/bin/env bash
# Compila o modulo de jogo (AcousticGame.cpp) para WebAssembly "puro" (sem Emscripten) com o wasi-sdk.
#   ./build_game_wasm.sh [pasta_de_saida]       (por omissao: ../../game)
# Precisa do wasi-sdk (https://github.com/WebAssembly/wasi-sdk). Variavel WASI_SDK = pasta onde esta.
set -euo pipefail
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="$AQUI/.."
SAIDA="${1:-$AQUI/../../game}"
WASI_SDK="${WASI_SDK:-$HOME/wasi-sdk-35.0-x86_64-linux}"
mkdir -p "$SAIDA"
"$WASI_SDK/bin/clang++" --target=wasm32-wasip1 --sysroot="$WASI_SDK/share/wasi-sysroot" \
  -std=c++17 -O2 -flto -fno-exceptions -DNDEBUG -DACOUSTIC_NO_FILESYSTEM \
  -mexec-model=reactor -Wl,--no-entry -Wl,--strip-all \
  -Wl,--initial-memory=33554432 -Wl,--max-memory=268435456 -Wl,--stack-first -Wl,-z,stack-size=1048576 \
  "$SRC/wasm/AcousticGame.cpp" \
  "$SRC/raytracer/AcousticRayTracer.cpp" \
  "$SRC/reverb/ReverbTailSynthesizer.cpp" "$SRC/reverb/DecayAnalysis.cpp" \
  "$SRC/hrtf/HRTFDatabase.cpp" "$SRC/hrtf/HeadOrientation.cpp" "$SRC/hrtf/Binauralizer.cpp" \
  -o "$SAIDA/acustica.wasm"
ls -l "$SAIDA/acustica.wasm"
