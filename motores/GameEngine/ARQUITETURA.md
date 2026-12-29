# Motor de jogos 2D/3D: medições e arquitetura (aprovada)

Data: 2026-12-04. Medições feitas antes de construir: `sonda/`, `medidas/` e `benchmark/`.
O motor próprio foi aprovado e construído. Para o usar, lê `docs/GUIA.md`.

## 1. O que cada plataforma faz de facto

Medido com `sonda/` através do AppBuilder.

| | Windows (este PC, GTX 1070 Ti) | Android (emulador, Android 16, WebView 158) | Linux (container XFCE, WebKitGTK) |
|---|---|---|---|
| WebGL2 (triângulo confirmado) | sim | sim | sim |
| Mapa de sombras (`sampler2DShadow`) | sim | sim | sim |
| Alvo `RGBA16F` | sim | sim | sim |
| WebGPU | **sim** | **não** (existe `navigator.gpu`, sem adaptador) | **não** (não existe) |
| WASM + SIMD | sim | sim | sim |
| Threads (`SharedArrayBuffer`) | não | não | não |
| Gamepad API | existe | existe | **não existe** |
| Ecrã inteiro (`fullscreenEnabled`) | sim | **não** | sim |
| WebGL2 dentro de um Worker | sim | sim | **não** |
| 60 passagens 512×512 (ms) | 3,1 | 10,1 | **443** |
| 20 mil partículas × 120 passos: JS / Rust (ms) | 27 / 16 | 207 / 35 | 35 / 13 |

### Contas em WebGPU, medidas a 26/12/2026 (Chrome sem janela, RTX 5060)

| Conta | JavaScript | WebGL2 | WebGPU |
|---|---|---|---|
| Mover 1 048 576 partículas (ms) | 72 | 0,8 | 0,3 |
| 8192 a olharem para todos os 8192 (ms) | 239 | não medido | 0,6 |
| Trazer 64 KB / 4 MB / 16 MB da placa (ms de espera, sem parar o jogo) | | | 3,4 / 3,6 / 4,3 |

Decisão: o desenho fica em WebGL2, que corre em todo o lado. O WebGPU entra só para contas, por cima. As contas são WGSL, que o `wgpu` do Rust também lê: servem num programa nativo se um dia fizer falta.

Notas:
- **O Linux de teste não tem aceleração gráfica**. Os 443 ms não dizem nada sobre um PC Linux real. Qualquer biblioteca 3D web, three.js incluído, usa o mesmo WebGL2.
- No Linux, o WebKitGTK esconde o nome da GPU e cria o WebGL2 mesmo por software ([documentação do Tauri](https://v2.tauri.app/develop/debug/linux-graphics/)). Há relatos de lentidão em alguns PCs, sobretudo com NVIDIA ([tauri#3988](https://github.com/tauri-apps/tauri/issues/3988)). Só um teste num PC real responde. Se for lento, a correção é mudar a janela do AppBuilder no Linux (por exemplo para Chromium), não a biblioteca.
- O emulador usa a GPU do PC. **Não testei nenhum telemóvel real.**
- Não testei se um comando físico funciona. Só vi se a API existe.

## 2. Alternativas ao three.js

Tamanhos publicados (bundlephobia, pacote inteiro; com *tree shaking* podem baixar):

| Biblioteca | Minificado | Gzip | Nota |
|---|---|---|---|
| three 0.187 | 724 KB | 181 KB | medido em `benchmark/` |
| Babylon (core) 9.38 | 8158 KB | 1819 KB | muito maior |
| PlayCanvas 2.24 | 2766 KB | 713 KB | maior |
| PixiJS 8.23 | 971 KB | 275 KB | só 2D |
| OGL 1.0.11 | 128 KB | 33 KB | pequeno; a melhor alternativa pronta |

Medido aqui (Rust → WASM, `opt-level=3`, LTO, SIMD, sem `wasm-opt`):

| Módulo | `.wasm` | Gzip | Teste |
|---|---|---|---|
| `rapier2d` 0.36.1 | 1309 KB | 491 KB | 300 corpos, 180 passos: 24 ms no Windows |
| `rapier3d` 0.36.1 | 1838 KB | 641 KB | 300 corpos, 180 passos: 159 ms no Windows |
| `wgpu` 24, só um triângulo | 2243 KB + 86 KB de JS | 707 KB | desenhou por WebGL2 no Windows |

## 3. Arquitetura

### Desenho: renderizador próprio em WebGL2 (aprovado)
Puseste o desempenho acima de tudo. A medição está em `benchmark/RESULTADOS.md`:
- Com objetos agrupados, o protótipo e o three.js afinado quase empatam (0,2 a 0,8 ms).
- Com um desenho por objeto, o protótipo foi 1,4 a 1,9 vezes mais rápido no Windows e 2 a 5 vezes no emulador. O protótipo faz menos trabalho do que um motor completo.
- Custo: o carregamento de glTF, a animação por ossos e os materiais passam a ser código nosso.

Regras do desenho: agrupar por defeito; o estado da física vai direto para a GPU; sem objetos JavaScript novos em cada fotograma. Sem npm nem *bundler*. Shaders em GLSL ES 3.00.

Alternativa: three.js 0.187.0 com agrupamento (menos trabalho e menos erros). Babylon Lite é só WebGPU. `wgpu` pesa 2,2 MB para um triângulo.

### Física: Rapier em Rust (WASM)
- Corpos, colisões, gravidade, sensores, raios e controlador de personagem.
- Cada jogo escolhe `fisica2d` ou `fisica3d` (uma *feature* do Cargo). Não leva as duas.
- Passo fixo de 60 Hz com interpolação. As posições passam num só `Float32Array` por fotograma.
- O AppBuilder só aceita um módulo (`backoffice`). Por isso o código Rust do motor junta-se ao do jogo num só `backoffice/` quando se compila. O teu Rust vai num ficheiro à parte (`jogo.rs`), o único que está no jogo.

### Organização
```
GameEngine/
  motor/         JS: ciclo, input, recursos, som, 2D, 3D, luzes, sombras, glTF
  rust/          o Rust do motor (física, voxels), que se junta ao jogo.rs de cada jogo
  ferramentas/   motor.mjs (criar, passar, exportar e servir jogos), sprites (CLI + MCP)
  exemplos/      plataformas-2d/  arena-3d/
  docs/          guia curto para uma IA criar um jogo
```
Um jogo não tem o motor lá dentro: usa sempre o desta pasta, como no Godot. O código dele importa `./motor/…`, e quem o corre resolve esse endereço:

- **No browser**, o servidor da Oficina dá os ficheiros desta pasta em `p/<projeto>/motor/…`.
- **No Node** (testes do jogo, tipos de nó, servidor do jogo), `ferramentas/ligar-ao-motor.mjs` faz o mesmo aos `import`.
- **No Rust**, `ferramentas/partilhado.mjs` junta em memória o `jogo.rs` do jogo ao Rust do motor. O que se compila guarda-se pelo conteúdo: dois jogos com o mesmo Rust usam o mesmo WebAssembly.
- **Ao compilar e ao exportar**, faz-se uma pasta completa à parte, porque o AppBuilder só vê a pasta que recebe.

O jogo anota no `motor.json` a física que usa e a versão do motor com que foi visto. A versão vem do conteúdo do motor e não de um número à mão, que ninguém se lembraria de mudar.
Não se usou uma ligação do sistema (junção) de `motor/` para aqui: apagar a pasta de um jogo, ou o Git, podiam entrar por ela e estragar o motor de todos.
Um jogo antigo que ainda tenha a sua cópia usa-a. `motor.mjs passar` tira-a, depois de confirmar que ninguém mexeu nela.

### O que entra na versão 1
- **Base:** ciclo de jogo, cenas, carregamento de recursos, som simples (tocar, repetir, volume).
- **Input:** teclado, rato, toque com vários dedos e botões virtuais, comando (não no Linux).
- **2D:** sprites em lote, folhas de sprites animadas, mapa de mosaicos, câmara, luzes pontuais com mapas de normais, sombras 2D.
- **3D:** glTF/GLB (malhas, texturas, animação por ossos), uma luz direcional (sol) com sombra, luzes pontuais e focos, sombra em até 2 focos (não nas pontuais), material simples, com mapas de normais e de rugosidade opcionais.
- **Shaders:** escreves só a função da superfície e o motor junta luz e sombra; ou um shader completo; e um efeito de ecrã inteiro.
- **Interface do jogo:** HTML e CSS por cima do canvas.

### Ferramenta de sprites (para IAs)
- Entrada: `.glb` ou `.gltf`. Saída: folha PNG, folha de **normais** PNG e JSON (fotogramas, direções, durações, ponto de apoio).
- Opções: número de direções, animações e fotogramas, tamanho, ângulo da câmara.
- Corre num Chrome sem janela, com render por software (SwiftShader). Usa o mesmo carregador e desenho do motor.
- Repetível: um teste curto deu a mesma imagem em duas execuções. Com a GPU deu diferente. Não garanto igualdade entre versões diferentes do Chrome.
- Duas formas de usar: CLI e MCP (`sprites_info`, `sprites_gerar`, que devolve a imagem para a IA ver).
- Modelo de exemplo: um boneco animado que eu gero por código, sem problemas de licença.

### Fora da versão 1
WebGPU, editor visual, multijogador, threads, PBR com reflexos do ambiente, partículas avançadas, mistura complexa de animações, procura de caminhos, FBX/OBJ, glTF comprimido (Draco, KTX2, meshopt), iOS.

### Ordem de construção
1. Base, input e 2D com física → exemplo 2D nos três alvos.
2. 3D, sombras e física 3D → exemplo 3D nos três alvos.
3. Shaders do utilizador, ferramenta de sprites e MCP.
4. Documentação, revisão final e medições de tamanho.

## 4. Decisão sobre o AppBuilder
A versão 1 funciona sem mexer no AppBuilder. Há um senão: no Android o jogo fica com a barra de estado e a barra de navegação visíveis.

Proposta opcional: um campo novo `"fullscreen": true` no `app.json`, que esconde as barras no Android. Sem o campo, tudo fica como está, e as apps atuais não mudam. **Não mexo no AppBuilder sem o teu OK.** Ficou por decidir.
