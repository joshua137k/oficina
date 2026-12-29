# Áudio 3D (opcional)

Som que reage à sala: eco e reverberação, som abafado atrás de paredes, som 3D em auscultadores.
Como usar: secção 20 de `docs/GUIA.md` (`motor_guia`, secção «Áudio 3D»). Exemplo: `exemplos/caverna-audio`.

| Ficheiro | O que é |
|---|---|
| `index.js` | `criarAcustica(jogo.som)`: liga o cálculo aos nós do Web Audio (convolução, filtros, Doppler) |
| `nucleo.js` | carrega o WebAssembly (sem DOM e sem áudio, por isso corre também no Node) |
| `acustica.wasm` | o Acoustic Engine compilado (~100 KB) |
| `hrtf.bin` | 368 respostas da cabeça (MIT KEMAR, formato «HRT1», ~190 KB) |

## Refazer o WebAssembly

O código-fonte é o do projeto `Projetos/acoustic-engine` (C++17). O módulo de jogo é `src/wasm/AcousticGame.cpp`.
Precisas do wasi-sdk (compilador clang para WebAssembly) no WSL. O script faz tudo:

```
wsl -d Ubuntu -- bash -c 'cd <pasta do acoustic-engine>/src/wasm && ./build_game_wasm.sh'
copy Projetos\acoustic-engine\game\acustica.wasm GameEngine\motor\audio3d\
node ferramentas/testar-audio3d.mjs
```

Para refazer o `hrtf.bin` a partir dos 368 ficheiros WAV: `node Projetos/acoustic-engine/tools/pack_hrtf.mjs`.
Os jogos usam este módulo daqui: não há nada a copiar. Para o ouvires, abre `exemplos/caverna-audio` na Oficina, ou corre `node ferramentas/motor.mjs servir exemplos/caverna-audio`.
