# GameEngine

Motor de jogos 2D e 3D (JavaScript + WebGL2, física Rapier em Rust/WASM). Compila com o AppBuilder.
É um projeto separado do AppBuilder e não o altera.

- **Como fazer um jogo:** [docs/GUIA.md](docs/GUIA.md)
- **Porquê assim, com medições:** [ARQUITETURA.md](ARQUITETURA.md)

```
motor/                      o motor (os jogos usam-no daqui; só se copia ao compilar e ao exportar)
motor/extras/               peças prontas: geração procedural, A*, terreno, partículas, sons, raytracing
motor/nos/                  nós, sinais, grupos, tweens, áreas e cenas (ao estilo do Godot)
motor/net/                  WebSocket, multijogador por salas e HTTP
motor/voxel/                mundo de blocos infinito (geração e malhas em Rust)
motor/ui/                   menus, modais, HUD e avisos, em módulos e em seis estilos
motor/audio3d/              OPCIONAL: som 3D, eco de sala e abafar atrás de paredes (Acoustic Engine em WebAssembly)
rust/                       o Rust do motor (física e voxels). Junta-se ao jogo.rs de cada jogo ao compilar
ferramentas/motor.mjs       criar, passar, exportar e servir jogos (sem argumentos, mostra os comandos)
ferramentas/partilhado.mjs  o que o motor dá a um jogo que não o tem: ficheiros, Rust, versão e cópia completa
ferramentas/ligar-ao-motor.mjs  o mesmo para código que corre no Node
ferramentas/passar.mjs      tirar a cópia do motor de um jogo antigo, sem perder o que alguém lá mudou
ferramentas/servir.mjs      mostra um jogo no browser. É também o correr.mjs de um projeto exportado
ferramentas/mcp.mjs         MCP do motor, para uma IA fazer jogos
ferramentas/testar-mcp.mjs  testes do MCP (node)
ferramentas/testar-ui.mjs   guardas da interface modular (node)
ferramentas/sprites/        modelo 3D -> folha de sprites (CLI e MCP)
modelos/2d, modelos/3d      ponto de partida de um jogo novo
exemplos/plataformas-2d     exemplo 2D
exemplos/arena-3d           exemplo 3D
exemplos/masmorra-2d        mapas gerados, inimigos, partículas, sons
exemplos/ilha-3d            ilha gerada, colisão de terreno, ciclo do dia
exemplos/raytracing         quatro cenas de raytracing
exemplos/caverna-audio      áudio 3D: caverna com eco, muro que abafa e orbe que muda de lado (usa auscultadores)
exemplos/mundo-voxel        blocos, construção, gravação e multijogador
exemplos/relevo-3d          mapas de normais e de rugosidade, texturas de dados e shaders em paralelo
exemplos/estilos            galeria dos estilos de interface (para escolher)
ferramentas/servidor.mjs    servidor de salas para o multijogador (node)
ferramentas/testar-nos.mjs  testes de nós, sinais e rede (node)
ferramentas/testar-extras.mjs  testes da geração procedural (node)
motor/vida/                 OPCIONAL: geologia, clima, plantas, animais, ecossistemas e criaturas fantásticas (Rust em WebAssembly)
vida-rust/                  código Rust e dados (leis, espécies, árvores, rochas, estudos) da biblioteca VIDA
exemplos/vida               oito páginas para ver e julgar a VIDA (node ferramentas/ver-vida.mjs)
ferramentas/testar-vida.mjs testes da VIDA contra valores publicados (node)
ferramentas/testar-audio3d.mjs testes do áudio 3D: cabeça, sala e paredes (node)
../../testes/testar-placa.mjs  memória da placa, tamanho da janela e nomes do GLSL (node, com Chrome)
sonda/ medidas/ benchmark/  medições feitas antes de construir
```

## Usar com uma IA (MCP)

Regista o servidor uma vez. No Claude Code (PowerShell):

```
claude mcp add --scope user gameengine '--' node "C:\Oficina\motores\GameEngine\ferramentas\mcp.mjs"
```

Noutros clientes MCP, usa este bloco na configuração:

```json
{ "mcpServers": { "gameengine": { "command": "node", "args": ["C:/Oficina/motores/GameEngine/ferramentas/mcp.mjs"] } } }
```

Depois pede, numa pasta qualquer: «Faz um jogo 2D de ... com o gameengine».

| Ferramenta | O que faz |
|---|---|
| `motor_guia` | fluxo de trabalho, índice e secções do guia |
| `motor_exemplos` | lista os exemplos |
| `motor_pesquisar`, `motor_ler` | procura e lê o código do motor |
| `motor_novo` | cria um jogo 2D ou 3D numa pasta vazia (`audio3d: true` junta o áudio 3D) |
| `motor_atualizar` | anota num jogo a versão de agora do motor (`audio3d: true` junta o áudio 3D). Num jogo antigo com cópia, troca-a pela de agora |
| `vida_conhecimento` | 58 leis com fórmula e fonte, árvores, rochas, climas, estudos; calcula valores |
| `vida_especie` | ficha de uma espécie real ou fantástica, ou completa uma tua |
| `vida_mundo`, `vida_simular` | cria e resume um mundo; corre um ecossistema durante anos |

A IA compila e testa o jogo com o MCP `appbuilder`.

## Manter o motor

Depois de mudar `motor/` ou `rust/` não há nada a copiar: os jogos e os exemplos usam o motor desta pasta.
Se mudaste `rust/`, corre `node ../../programa/nucleo/semear.mjs`, que deixa a física já compilada.

Para ver um exemplo, abre a pasta dele na Oficina. Os que não têm física também se veem assim:

```
node ferramentas/motor.mjs servir exemplos/raytracing
```

Cada jogo anota no `motor.json` a versão do motor com que foi visto. A versão é uma conta feita ao conteúdo de `motor/`, `rust/`
e `../Fisica/nucleo`: muda sozinha quando algum deles muda. Depois de veres os exemplos com o motor novo, anota-o:

```
node ferramentas/motor.mjs versao
node ferramentas/motor.mjs atualizar exemplos/plataformas-2d
node ferramentas/motor.mjs atualizar exemplos/arena-3d
```

Os outros exemplos anotam-se da mesma forma. Para testar a geração procedural:

```
node ferramentas/testar-extras.mjs
node ferramentas/testar-nos.mjs
```

## Vida (opcional)

`motor/vida/` dá aos jogos geologia, clima, plantas, animais que decidem sozinhos e ecossistemas, com as fontes de cada número.
Só vai para os jogos que o pedem (`--vida`, ou `vida: true` no MCP). Guia: secção 22 de [docs/GUIA.md](docs/GUIA.md).

```
node ferramentas/ver-vida.mjs        # abre as páginas para andar por cada parte
node ferramentas/testar-vida.mjs
node ferramentas/compilar-vida.mjs   # só depois de mudar vida-rust/ (precisa de Rust)
```

## Áudio 3D (opcional)

`motor/audio3d/` põe o som a reagir ao sítio: eco numa caverna, som abafado atrás de uma parede, som 3D em auscultadores.
Só vai para os jogos que o pedem (`node ferramentas/motor.mjs novo <pasta> --3d --audio3d`, ou `atualizar <pasta> --audio3d`);
os outros não crescem nem um byte. Guia: secção 20 de [docs/GUIA.md](docs/GUIA.md). Exemplo: `exemplos/caverna-audio`.

```
node ferramentas/testar-audio3d.mjs
```

O código C++ está em `Projetos/acoustic-engine` (fonte original, não se mexe aqui). Para refazer o WebAssembly, ver `motor/audio3d/LEIA-ME.md`.

Para jogar o mundo de blocos com outras pessoas, liga o servidor antes:

```
node ferramentas/servidor.mjs
```

## Qualidade gráfica e Light Render

Níveis de qualidade (incluindo `raytrace`), carregamento progressivo, água e o Light Render (ray tracing em Rust para imagens, vídeos e luz assada): ver a secção 21 de `docs/GUIA.md`. Metodologia de otimização: `docs/METODOLOGIA.md`. Exemplo: `exemplos/qualidade`.
