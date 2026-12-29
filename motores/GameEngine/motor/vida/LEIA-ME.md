# Vida (opcional)

Geologia, clima, plantas, animais, ecossistemas e criaturas fantásticas. Como usar: secção 22 de `docs/GUIA.md` (`motor_guia`, secção «Vida»).

| Ficheiro | O que é |
|---|---|
| `index.js` | `criarVida()`: a porta em JavaScript, para o browser e para o Node |
| `vida.wasm` | o núcleo, compilado de `vida-rust/` |

Para refazer o `vida.wasm`: `node ferramentas/compilar-vida.mjs`. Depois: `node ferramentas/testar-vida.mjs`.
Outra linguagem também serve: as funções do WebAssembly são `vida_alocar`, `vida_libertar`, `vida_chamar`, `vida_saida` (JSON `{ op, ... }`; `op: "ajuda"` lista tudo) e as `vida_habitat_*`.
