# Guia do motor (para uma IA criar um jogo)

Motor 2D e 3D em JavaScript (WebGL2) com física Rapier em Rust (WebAssembly).
Compila para Windows, Android e Linux com o AppBuilder.
Não há npm nem *bundler*. Os nomes da API são em português, sem acentos.

Lê também os exemplos: `exemplos/plataformas-2d/jogo.js` e `exemplos/arena-3d/jogo.js`.
Antes de escreveres geração de mapas, partículas, sons ou IA de inimigos, vê as peças prontas (secção 12).
Para nós e sinais ao estilo do Godot, rede e mundos de blocos, vê as secções 14 a 16.
Para um jogo 3D novo com cenas, nós e editor (Oficina), começa pela secção 23.

## 0. Antes de criar um jogo novo

Pergunta tudo numa só mensagem, antes de escrever código. Não perguntes o que o utilizador já disse.
Não perguntes nada para corrigir ou mudar pouco num jogo que já existe.

1. **Onde se joga:** telemóvel, PC ou os dois? Ao alto ou deitado? Toque, teclado ou comando?
2. **Estilo:** 2D ou 3D, aspeto do mundo (low-poly, pixel art, desenho animado, realista...) e estilo dos menus (secção 17).
3. **Referência:** pede uma imagem ou um vídeo do aspeto que quer seguir. É opcional.
4. **Só no Antigravity** (ou noutra IA que gere imagens): pergunta se quer usar o **Nano Banana** para desenhar
   primeiro o conceito (um ecrã do jogo), texturas e sprites.

Se o utilizador disser «decide tu», decide e diz o que escolheste.

Com referência: olha para ela e escreve em 3 a 5 linhas o que vais seguir (cores, formas, luz, letra, disposição).
Se não consegues ver vídeo, tira alguns fotogramas (`ffmpeg -i video.mp4 -vf fps=1/3 f_%02d.png`) ou pede capturas.
Segue o estilo. Não copies personagens, logótipos, nomes nem arte de outros.

Com o Nano Banana: mostra o conceito e espera o OK antes de programar. As imagens não vêm com fundo transparente:
pede fundo de uma só cor lisa e tira-o antes de usar como sprite.

Depois do estilo, pensa no desempenho: num jogo 3D com muitas cópias a várias distâncias usa LOD (secção 7).
No telemóvel, poucas luzes, poucos materiais e malhas simples.

## 1. Criar e compilar

```
node ferramentas/motor.mjs novo <pasta> [--3d] [--estilo consola] [--nome "Nome"] [--id pt.exemplo.jogo]
```

A pasta do jogo fica assim:

```
app.json  index.html  jogo.js
motor.json               a física que o jogo usa e a versão do motor com que foi visto
backoffice/src/jogo.rs   o teu Rust (secção 10)
recursos/                imagens, modelos, sons (cria tu)
```

O motor não está na pasta, e não o copies (secção 25).

Compilar: `appbuilder windows` (ou `android`, `linux`, `all`) dentro da pasta.
Com o MCP `oficina`: `motor_novo` e `oficina_compilar`.
Com o MCP `appbuilder`: `appbuilder_compilar`, depois `appbuilder_testar`.

Avisos:
- Não abras o `index.html` com `file://`. Usa `oficina_jogar` ou `appbuilder serve`.
- Não uses ficheiros nem pastas que comecem por `_` (o Android ignora-os).

## 2. Ciclo do jogo

```js
import { criarJogo } from "./motor/index.js";

const jogo = await criarJogo({ modo: "2d" });   // ou "3d"
const { render, input, fisica, recursos, som } = jogo;
await recursos.carregar({ heroi: "recursos/heroi.png" }, (p) => {});

jogo.atualizar = (dt) => {};       // 60 vezes por segundo: input, lógica, movimento
jogo.desenhar = (dt, alfa) => {};  // a cada fotograma: câmara e desenho
jogo.iniciar();
```

Opções de `criarJogo`:

| Opção | Padrão | Para quê |
|---|---|---|
| `canvas` | cria um em ecrã cheio | elemento ou seletor |
| `fisica` | `{}` | `{ gravidade: [x, y] }`, ou `false` sem física |
| `maxDpr` | `1.5` | resolução máxima. Baixa para `1` num telemóvel lento |
| `suave` | `true` | anti-serrilhado no 3D |
| `limiteFps` | `60` | imagens por segundo, no máximo. `0` tira o limite. Muda-se a meio com `jogo.limiteFps` |
| `desenvolvimento` | o motor descobre | `true`: um erro pára e mostra o código. `false`: como na app do jogador |
| `ecraDeErro` | textos do motor | `{ titulo, texto, recomecar, relatorio, copiado }`: as palavras do ecrã que o jogador vê se o jogo tiver de parar |

Também há: `jogo.tempo`, `jogo.pausado`, `jogo.parar()`, `jogo.estatisticas`
(`fps`, `msCpu`, `msFisica`, `erros`, `msArranque` = ms até ao primeiro fotograma).
O motor mostra «A carregar…» até ao primeiro fotograma.

Um erro pára o jogo em desenvolvimento e desliga só essa peça no aparelho do jogador: secção 24.

**O limite é 60 em todos os jogos**, também num ecrã de 120 ou de 180. Poupa placa e bateria. O jogador muda-o nas definições (`ui.definicoes()`), e um projeto com cenas no `projeto.json` (`"limiteFps": 0`). A lógica corre sempre a 60 passos por segundo, seja qual for o limite.

Regras:
- Põe movimento e regras em `atualizar`. Põe só desenho em `desenhar`.
- Lê `input.premido` só em `atualizar`.
- Interface (pontos, menus): usa HTML e CSS por cima do canvas.
- Não cries objetos novos a cada fotograma, se puderes evitar.

## 3. Input

```js
input.eixo("x")            // -1..1 (setas, WASD, alavanca no ecrã, comando)
input.eixo("y")            // cima é positivo
input.botao("saltar")      // em baixo agora
input.premido("acao")      // só no passo em que foi carregado
input.mapa.correr = ["ShiftLeft", "pad1"];     // botão novo
input.rato                 // { x, y, premido, clique, roda, botao, dx, dy, preso } em píxeis CSS
input.acao("disparar", ["KeyF", "rato0", "pad7"]);   // "rato0" esquerdo, "rato2" direito (não conta dedos)
input.capturarRato();      // primeira pessoa: chamar dentro de um clique
input.ponteiros            // Map de dedos: id -> {x, y}
input.controlosTacteis({ alavanca: true, botoes: [{ nome: "saltar", icone: "saltar" }] });
```

Botões de origem: `esquerda direita cima baixo saltar acao`.
Os controlos no ecrã só aparecem em ecrãs de toque (`sempre: true` força).
No Linux não há comando (o WebKitGTK não tem Gamepad API).

**Mudar teclas.** O menu já existe: `ui.teclas()`, ou o botão «Mudar teclas» das definições, ou um `Botao` com `abre: "teclas"`. As trocas ficam guardadas.

- Para as tuas ações lá aparecerem, cria-as com `input.acao(...)` ou em `entradas` no `projeto.json`. Lê sempre `input.botao("disparar")`, nunca a tecla: uma tecla lida à mão não se pode trocar.
- `input.nomes.disparar = "Disparar"` dá-lhe o nome. `input.nomes.depurar = null` esconde-a.
- Uma tecla já usada troca de lugar com a antiga. `Esc` não se pode usar: abre a pausa.
- No ecrã, escreve `{tecla:saltar}` num nó `Texto`: mostra «Espaço», ou «A» quando o jogador pega no comando. No código: `input.nomeDe("saltar")`.
- Para um menu teu: `await input.esperarEntrada("teclado")` (ou `"comando"`) e `input.mudarTecla("saltar", "Space", "KeyJ")`.
- As alavancas do comando não se trocam: mexem sempre o boneco e a câmara.

**Vibração.** `input.vibrar(200)` ou `input.vibrar({ ms: 200, forte: 1, fraco: 0.4 })`.
Vibra o comando, se o jogador o estiver a usar, ou o telemóvel. O jogador desliga-a nas definições.
Um `Personagem` controlado vibra sozinho quando leva dano (`vibrar`). No Android, junta `"vibrate"` às `permissions` do `app.json`.

**Dois a quatro jogadores no mesmo aparelho.**

- Num segundo `Personagem`, escolhe `jogador: 2`. A cena liga-o sozinha.
- O primeiro fica com WASD, Espaço e E. O segundo com as setas, Shift direito e Enter. O terceiro e o quarto precisam de comando.
- Com um comando para dois, o comando é do segundo. Com dois, um para cada.
- Na `Camara`, `seguirTambem` põe-na no meio dos dois, num ecrã só. Para dividir o ecrã, vê a secção 3.1.
- Num guião: `const j = input.jogador(2); j.eixo("x"); j.premido("saltar"); j.vibrar(100)`. No guião de um `Personagem`: `this.no.comandos`.

### 3.1. Ecrã dividido

Cada jogador fica com a sua parte do ecrã, de 2 a 4.

1. Põe um `Personagem` para cada um, com `jogador` 1, 2...
2. Põe uma `Camara` para cada um, com o mesmo número em `jogador` e a seguir o boneco dele.
3. Para os letreiros de cada um, põe `jogador` no `Ecra`. Fica por cima da parte dele. Com 0 fica por cima de tudo.

- Dois jogadores ficam lado a lado num ecrã deitado, e um por cima do outro num ecrã ao alto. Muda-se em `arrumar`, na câmara do primeiro.
- Três ou quatro ficam em quatro cantos. Com três, o último canto fica preto.
- Cada boneco anda em relação à câmara dele. O rato ou o dedo roda só a câmara da parte onde está.
- Alguém entra ou sai a meio: `camara.ativa = true` ou `false`. Com um só jogador, o ecrã volta a ser inteiro.
- Uma cena de vídeo para todos: uma `Camara` com `jogador` 0 e `camara.usar()`. Para voltar, `usar()` na câmara de um jogador.
- Os sons ouvem-se a partir da câmara que estiver mais perto deles.

Num guião:

| O quê | Como |
|---|---|
| Quem está no ecrã | `arvore.dividido.camaras` (vazio com um ecrã só) |
| Por onde vê o jogador 2 | `arvore.dividido.olhoDoJogador(2)`: `{ pos, alvo, fov... }` |
| Um ponto do mundo no ecrã do segundo | `render.projetar(ponto, {}, 1)` |
| De que parte é um ponto do ecrã | `render.vistaEm(x, y)`; `render.raioDoEcra(x, y)` já usa a câmara certa |
| O que se clicou, visto de uma câmara | `camara.ecraParaRaio(x, y)` e `camara.ecraParaPlanoY(x, y, altura)` |
| Onde fica uma parte | `render.lugarDaVista(1)`: `{ x, y, largura, altura }` em píxeis CSS |

Num jogo em código, sem cenas: `render.vistas = [{ camara: render.camara }, { camara: outra }]`. `null` volta ao ecrã inteiro.

Quanto custa, medido neste PC (RTX 5060, 1920 × 1080):

| Jogadores | Floresta Encantada, «ultra» | Ilha3D, «normal» |
|---|---|---|
| 1 | 7 ms de placa, 5 ms de processador | 3,1 ms e 0,6 ms |
| 2 | 7,5 ms e 6 ms (132 fps) | 3,2 ms e 0,7 ms (180 fps) |
| 4 | 16 ms e 11 ms (61 fps) | 3,3 ms e 1,1 ms (180 fps) |

O que pesa são os triângulos: cada câmara desenha a cena outra vez, com as suas sombras. Numa cena pesada com quatro jogadores, baixa a qualidade.

Provas: `testes/testar-dividido.mjs` e `testes/testar-dividido-imagem.mjs`. A segunda compara cada parte com o mesmo jogo num ecrã inteiro desse tamanho.

### 3.2. Um mapa num canto

Uma `Camara` pequena por cima do jogo: um mapa visto de cima, um retrovisor, a câmara de uma porta.

1. Junta outra `Camara`. Em `canto`, escolhe onde fica.
2. Para um mapa, põe `seguir` no jogador, `inclinacao` 89, `distancia` 40 e `ortografica` 30 (os metros que se veem de cima a baixo).
3. Acerta `tamanhoNoCanto` (altura, em % do ecrã), `formato` (largura a dividir pela altura) e `margem`.

- A câmara do jogo continua a ser a outra. `ativa` mostra e esconde o canto.
- Se um guião mover `render.camara` à mão, não precisas de outra `Camara`: o canto fica por cima dessa vista.
- Com `jogador`, fica no canto da parte dele, e só enquanto ele joga.
- Desenha a cena outra vez. `aCada` 2 desenha-o um fotograma sim, um não. Num mapa, 4 ou mais quase não se nota.
- Vê o mesmo que as outras câmaras, menos o que lhe disseres para não ver: está já a seguir.
- Em código: `render.vistas = [{ camara: render.camara }, { camara: outra, lugar: { x: 0.7, y: 0.02, largura: 0.28, altura: 0.3 }, aCada: 2 }]`. O `lugar` vai de 0 a 1.

Prova: `testes/testar-camara-no-canto.mjs`.

### 3.3. O que cada câmara não vê

Para um mapa sem telhados, uma marca que só aparece no mapa, ou o corpo do jogador numa câmara em primeira pessoa.

1. No nó, escreve um nome em `grupoVisual`: `telhados`. Vale para os filhos que não tenham outro.
2. Na `Camara`, escreve esse nome em `naoVe`. Podem ser vários: `telhados, copas`.

```json
{ "tipo": "No3D", "nome": "Casa", "props": { "grupoVisual": "telhados" }, "filhos": [] }
{ "tipo": "Camara", "nome": "Mapa", "props": { "canto": "em cima à direita", "naoVe": "telhados" } }
```

- Uma marca só do mapa: `grupoVisual: "marcas"` na marca e `naoVe: "marcas"` na câmara do jogo.
- A sombra do que não se vê fica. Numa marca do mapa, desliga `sombra`.
- Vale para malhas, modelos, terreno, água, partículas, fumo, fogo e gotas. As luzes e os letreiros não contam.
- Não custa nada por peça: cada grupo é desenhado à parte, e a câmara salta-o inteiro. Poucos grupos, com nomes que se percebam.
- A meio do jogo: `no.definir("grupoVisual", "")` refaz o nó e os filhos. Para mudar muitas vezes, muda antes `camara.naoVe = "telhados"`, que não refaz nada.
- `oficina_verificar` avisa de um nome que nenhum nó usa.
- Em código: `render.comGrupoVisual("telhados", () => render.criar(malha, material))` e `render.camara.naoVe = ["telhados"]`.

## 4. Recursos e som

`recursos.carregar({ nome: url })` escolhe pelo fim do nome:
`.png .jpg .webp` → imagem · `.glb .gltf` → modelo · `.json` → objeto ·
`.ogg .mp3 .wav` → som · `.hdr` → mapa de luz (secção 21.2.3) · outro → texto.
Um ficheiro `qualquer_normais.png` é tratado como mapa de normais.

```js
som.tom(440, 0.1, { tipo: "square", ate: 880, volume: 0.15 });  // bip sintetizado
const parar = await som.tocar(recursos.get("musica"), { ciclo: true, volume: 0.5 });
```

O som só começa depois do primeiro toque ou tecla.

**Canais.** Cada som sai por um canal: `musica`, `efeitos` (o que se usa sem dizer nada) ou `voz`. O jogador tem um volume para cada um nas definições.

```js
som.tocar(dados, { canal: "voz", volume: 0.8, fundir: 0.5, aoAcabar: () => {} });   // parar(2) some em 2 s
som.musica(recursos.get("aldeia"), { fundir: 2, volume: 0.6 });   // há só uma música: a nova funde-se na antiga
som.musica(null);                                                 // cala. Pedir a que já toca não a recomeça
som.mudarVolume("musica", 0.5);  som.volumeDe("musica");          // geral, musica, efeitos, voz
som.entrada("musica");                                            // o nó de Web Audio do canal, para sons teus
som.musicaComVoz = 0.4;                                           // quanto fica da música enquanto alguém fala (1: não baixa)
```

No nó `Som`: `canal`, `fundir` e `continua` (a música não recomeça na cena seguinte).
Põe sempre `canal: "musica"` na música: sem isso, ela obedece ao volume dos efeitos.

Em pausa (`jogo.pausado` ou `arvore.pausada`) o som do jogo cala-se. Depois volta no mesmo ponto.

- O que mandas tocar durante a pausa ouve-se: vai sozinho para o canal dos menus.
- Música de um menu: `som.menu.tocar(dados, { ciclo: true })`. O canal `som.menu` tem as mesmas funções e nunca se cala.
- Música do menu de pausa: `ui.ligarPausa({ musica: recursos.get("pausa"), volumeMusica: 0.4 })`.
- Num nó `Som`, liga «Ouve-se na pausa» (`naPausa`).
- Para o som do jogo continuar em pausa: `jogo.somNaPausa = true`, ou `comSom: true` num ecrã com `pausar: true`.

Som 3D (eco de sala, abafar atrás de paredes, auscultadores): módulo opcional, secção 20.

### Memória ao trocar de cena

Com `"largarRecursos": true` no `projeto.json`, cada troca de cena tira da memória o que a nova já não usa: ficheiros, cenas, guiões, materiais e texturas 2D.
Os projetos novos já o trazem. Os antigos não mudam.

- Fica sempre o que o código pediu com `this.carregar()` ou `cenas.ler()`, e o `static precarregar` de um guião vivo.
- Um guião que use `jogo.recursos.get()` de um ficheiro que só uma cena anterior carregava passa a falhar.
  Junta-o a `static precarregar`. O mesmo para nós tirados da árvore e guardados para voltar a meter.
- À mão, a meio de uma cena: `this.arvore.largarSemUso()`.
- Prova: `node testes/testar-largar.mjs`.

## 5. Física (2D e 3D)

```js
const chao = fisica.criar({ tipo: "fixo", pos: [0, -0.5], tamanho: [20, 1] });
const caixa = fisica.criar({ pos: [0, 4], tamanho: [1, 1] });          // dinâmico
const moeda = fisica.criar({ tipo: "fixo", forma: "bola", pos: [2, 1], raio: 0.3, sensor: true });
```

| Campo | Valores |
|---|---|
| `tipo` | `dinamico` (padrão), `fixo`, `cinematico` |
| `forma` | `caixa` (padrão), `bola`, `capsula`, `cilindro` (3D) |
| `tamanho` | caixa: tamanho **total** `[l, a]` ou `[l, a, c]` |
| `raio`, `altura` | bola, cápsula, cilindro. `altura` é a total |
| `angulo` / `rotacao` | 2D: radianos / 3D: `[eixo × ângulo]` |
| outros | `densidade atrito ressalto sensor travarRotacao ccd dados` |

Corpo:
```js
c.x, c.y, c.z, c.angulo        // posição interpolada, para desenhar
c.estado()                     // posição e velocidade exatas
c.velocidade(vx, vy, vz)  c.impulso(x, y, z)
c.impulsoEm([x, y, z], ponto)  // 3D: empurrão num ponto do mundo, também faz rodar
c.forca([x, y, z], ponto)      // 3D: newtons, só no próximo passo: chama-a em cada atualizar(). Sem ponto, é no centro
c.binario([x, y, z])           // 3D: N·m, só no próximo passo
c.amortecer(linear, angular)   // 3D: travão do ar, por segundo (1 perde 63% num segundo)
c.equipa(n)                    // 3D: corpos da mesma equipa (1 a 31) não chocam entre si
c.camadas("inimigos", ["moedas"]) // 3D: a camada dele, e as que atravessa. Usa isto ou equipa, não os dois
fisica.raio(o, d, max, ignorar, { atravessa: ["inimigos"], fixos: true }) // 3D: passa por essas camadas e pelo que se mexe
c.massa                        // 3D: kg (0 se não for dinâmico)
c.teleportar(x, y, a)          // 2D: x, y, ângulo · 3D: x, y, z
c.moverPara(x, y, z)           // cinemático (plataforma móvel)
c.mover(dx, dy, dz)            // personagem: não atravessa; atualiza c.noChao
c.aoTocar = (outro, comecou, sensor) => {};
c.remover()
fisica.raio([x, y], [dx, dy], distanciaMax, ignorar)  // { corpo, distancia, normal } ou null
```

Personagem (usa um corpo `cinematico` com forma `capsula`):
```js
vy -= 30 * dt;
if (heroi.noChao && vy < 0) vy = -2;           // mantém-no colado ao chão
if (heroi.noChao && input.premido("saltar")) vy = 12;
heroi.mover(input.eixo("x") * 6 * dt, vy * dt); // uma vez por passo
```

Juntas (3D). Ligam dois corpos no sítio onde estão. `a: null` é o mundo. Ângulos em radianos:
```js
const j = fisica.junta({ tipo: "dobradica", a: base, b: porta, ponto: [1, 0, 0], eixo: [0, 1, 0],
  limites: [0, 1.5], motor: { posicao: 1, forca: 80 } });   // motor: { velocidade: 2, forca: 50 } roda sem parar
j.motor({ posicao: 0, forca: 80 })  j.soltar()  j.limites(-1, 1)  j.remover()
j.copiar(outra, -1)            // anda a par da outra junta: garras, engrenagens, cremalheiras
j.estado()                     // { posicao, velocidade, motor, batente, forca, binario }: N e N·m
const mao = fisica.agarrar(corpo, ponto, { forca: 500 });  mao.puxar(x, y, z);  mao.remover();
```
Tipos: `dobradica`, `calha`, `rotula`, `cilindrica`, `soldada`, `corda`. Com cenas, usa os nós `Junta` e `MaoDoRato` (secção 23).

Numa plataforma móvel, soma o movimento da plataforma ao `dx`
(vê `plataformas-2d`: um raio para baixo diz em que corpo está).

## 6. Desenho 2D (`modo: "2d"`)

Unidades em metros. Y para cima. Desenhas tudo de novo em cada fotograma.

```js
render.camara.x, .y, .altura (metros visíveis), .rotacao
render.ambiente = [0.4, 0.4, 0.5];   // 1 = sem escuridão
render.fundo = "#101828";

const tex = render.textura(imagem, { normais, filtro: "linear", repetir: false });
render.sprite(tex, x, y, largura, altura, {
  quadro: [px, py, pl, pa], rot, cor, alfa, espelhar, ancora: [0.5, 0], camada, semLuz, material,
});
render.retangulo(x, y, l, a, "#c33");   render.circulo(x, y, raio, "#fff");

const luz = render.luz({ x, y, cor: "#ffcc88", intensidade: 1.5, raio: 8, altura: 2.5, sombra: true });
luz.x = 3;                             // as luzes ficam; mexe nas propriedades
render.removerLuz(luz);
render.oclusor(x, y, l, a, rot);       // faz sombra; chama em CADA fotograma
render.paraMundo(input.rato.x, input.rato.y);
render.meiaVista();                    // [meia largura, meia altura] visíveis
```

- `camada` maior fica à frente. Os sprites `semLuz` ficam por cima de todos os iluminados.
- `altura` da luz é a distância "para fora do ecrã" (padrão 1.5). Usa 2 a 3 para iluminar bem o fundo.
- Uma textura 2D gerada por código com transparência tem de vir premultiplicada (cor × alfa).
- Uma sombra custa um passo extra por luz. Põe `sombra: false` nas luzes decorativas.

Mapa de mosaicos (a primeira linha é o topo; (0,0) é o canto de baixo à esquerda):
```js
import { Mapa } from "./motor/index.js";
const mapa = new Mapa({
  linhas: ["#....#", "#..P.#", "######"], tamanho: 1,
  mosaicos: { "#": { textura: tex, solido: true, sombra: true } },
});
mapa.criarFisica(fisica);
const [inicio] = mapa.marcas("P");
mapa.desenhar(render, 0);              // em desenhar: só o que se vê, com sombras
```

Folha de sprites (gerada pela ferramenta da secção 9):
```js
import { Folha } from "./motor/index.js";
const folha = new Folha(render, recursos.get("img"), recursos.get("dados"), recursos.get("imgNormais"));
folha.desenhar("andar", tempo, x, yDosPes, { direcao: 0, altura: 1.8 });
// direcao: 0 direita, 90 cima/costas, 180 esquerda, 270 de frente; ou [dx, dy]
```

## 7. Desenho 3D (`modo: "3d"`)

A cena fica guardada. Crias objetos uma vez e depois mexes neles.

```js
render.camara.pos = [0, 6, 10];  render.camara.alvo = [0, 1, 0];  render.camara.fov = 55;
render.fundo = "#26304a";
render.nevoa = { perto: 20, longe: 60 };          // ou null
render.ambiente = { ceu: "#8899bb", chao: "#443322" };   // ou um mapa .hdr (secção 21.2.3)
render.sol = { direcao: [-0.4, -1, -0.3], cor: "#fff2dd", intensidade: 0.9, sombra: true, area: 30, centro: null };

const cubo = render.malha.caixa(1, 1, 1);   // esfera(r) capsula(r, a) cilindro(r, a) plano(l, c, divisoes)
const madeira = render.material({ cor: "#c98a4b", textura: imagem, repetir: [2, 2], brilho: 0.2,
  emissivo: 0, semLuz: false, transparente: false, ordem: 0, corte: 0, duplaFace: false });
const obj = render.criar(cubo, madeira, { pos, rot: [x, y, z], escala: 1, cor, emissivo: 0, sombra: true });
obj.pos(x, y, z); obj.rodar(x, y, z); obj.escala(2); obj.cor("#f00"); obj.visivel = false; obj.remover();
obj.seguir(corpo);                              // a física move o objeto

render.luz({ tipo: "ponto", pos, cor, intensidade: 1.5, alcance: 10 });
render.luz({ tipo: "foco", pos, direcao: [0, -1, 0], angulo: 50, alcance: 12, sombra: true });
render.limpar();                                // remove tudo (mudar de nível)
render.libertarSemUso();                        // devolve à placa o que ficou sem objetos (ver mais abaixo)
```

**Desempenho:** guarda cada malha e cada material numa variável e reutiliza-os.
Todas as cópias com a mesma malha e o mesmo material são uma só chamada de desenho.
Um material novo por objeto estraga isto. Para mudar a cor de uma cópia usa `obj.cor`.

### Mapas de normais, de rugosidade, de metal e de luz própria (opcional)

Dão relevo e zonas mais ou menos polidas sem gastar triângulos. Sem estas opções, os materiais ficam iguais ao que sempre foram.

```js
const cor = render.textura(recursos.get("rocha"), { anisotropia: 8 });                  // 2 a 16: nítida de raspão (chão, paredes compridas)
const rel = render.textura(recursos.get("rocha_n"), { dados: true, anisotropia: 8 });   // dados: true = não é uma cor (sem sRGB)
const rocha = render.material({ textura: cor, normais: rel, forcaNormais: 1.2, rugosidade: "azul", brilho: 0.5 });
```

- `normais`: mapa em formato OpenGL (o verde aponta para cima). `forcaNormais`: 1 é o normal, 0 desliga, 2 exagera.
- `rugosidade`: outra textura (lê o canal verde, como no glTF), ou `"azul"` para a ler no canal azul do mapa de normais. Assim poupas uma textura.
- Podes passar a imagem diretamente em `normais` e `rugosidade`: o motor cria a textura de dados.
- Não precisa de tangentes: o motor calcula-as no ecrã, pelas UV. A malha tem de ter UV.
- Modelos do Blender: `render.modelo(gltf, { mapas: true })` usa os mapas de normais, de rugosidade e de metal do ficheiro. Sem a opção, só a cor. O mapa de luz própria vem sempre.
- Modelos que se veem de lado (uma cara de perfil, um chão): `render.modelo(gltf, { mapas: true, anisotropia: 8 })`. Mantém a textura nítida em vez de a borrar. Vai de 1 (desligado, por omissão) a 16. No nó `Modelo` é «Nitidez de lado». Não vale para as imagens dos `.material.json`. Se dois modelos com a mesma imagem pedirem valores diferentes, a imagem fica duas vezes na placa. Prova: `node testes/testar-anisotropia.mjs`.
- Numa textura de dados tua (ruído, ondas, máscaras) usa também `dados: true`.
- O relevo só se nota com luz de lado e com `brilho`. No nível `alta` vê-se muito melhor.

```js
const ouro = render.material({ cor: "#ffcf5a", metal: 1, brilho: 0.8 });
const chapa = render.material({ textura: cor, rugosidade: orm, metal: 1, mapaMetal: "rugosidade", brilho: 0.7 });
const painel = render.material({ textura: cor, mapaEmissivo: luzes, emissivo: 2 });
```

- `metal` (0 a 1): 1 é metal. Um metal não tem cor lisa: reflete o que está à volta, tingido pela cor.
  - Reflete o céu e o horizonte do nó `Ambiente` (sem ele, a cor de fundo), o sol e as lâmpadas. Não reflete os objetos à volta: para isso há a qualidade `ultra`.
  - Com pouco `brilho`, o reflexo fica baço. Numa sala fechada, um metal continua a refletir o céu: baixa o `brilho`.
- `mapaMetal`: branco é metal, preto não é. Lê o canal azul, como no glTF. Multiplica `metal`: com `metal: 0` não se vê. Com `"rugosidade"` usa a mesma imagem da rugosidade.
- `mapaEmissivo`: as partes que acendem, com a cor delas (janelas, ecrãs, lava). Multiplica `emissivo`.
- Numa cena, a `Malha` e os `.material.json` têm `metal` e `mapaMetal`.

### Caras e formas de um modelo («shape keys»)

Um sorriso, um olho a fechar, uma barriga maior. No Blender chamam-se «shape keys», na Unreal «morph targets». Saem no `.glb` sem fazer nada de especial.

```js
const cara = this.no;                      // um nó Modelo
cara.nomesDasFormas;                       // ["sorriso", "piscar", ...]
cara.forma("sorriso", 0.8);                // 0 não se vê, 1 vê-se toda; fica até mudar
cara.forma("sorriso", null);               // volta a mandar a animação do ficheiro
```

- **No editor:** o Inspetor do `Modelo` tem «Caras e formas», com um cursor por forma. O visualizador de modelos também.
- **Na cena:** `"formas": { "sorriso": 0.8 }`. O que não disseres fica como o ficheiro o traz.
- **Animar sem código:** no `Animador`, uma pista da propriedade `formas`. Entre duas chaves, cada forma faz o seu caminho; uma que falte numa chave vale 0. A pista manda em todas as formas do modelo.
- **As animações do ficheiro** também mexem as formas, e misturam-se nas transições como os ossos. O que o jogo manda vale por cima.
- Funciona com e sem esqueleto, com shader próprio e nas sombras. Várias cópias do mesmo modelo, cada uma com a sua cara, continuam a ser uma só chamada de desenho.
- Cada peça mostra até 16 formas ao mesmo tempo. Com mais, ficam as de maior peso. O modelo pode ter quantas quiser.
- A `Multidao` e a `Dispersao` não têm formas: usam a cara parada.
- **Cuidado no Blender 5.3:** uma «shape key» nova começa a 1, e o `.glb` leva esse valor. Põe os valores a 0 antes de exportar.
- Em código: `modelo.forma(nome, peso)`, `modelo.pesoDaForma(nome)` e `modelo.formas`, em qualquer `render.modelo(gltf)`.

### Arranque rápido em cenas com muitos materiais (opcional)

Sem isto, a placa compila um shader de cada vez, quase todos no primeiro fotograma. Com 25 materiais isso custou vários segundos.

```js
render.compilarEmParalelo = true;                    // logo a seguir a criarJogo, antes de criar materiais
// ... cria materiais, objetos e modelos ...
await render.pronto((p) => barra(p));                // p de 0 a 1; só depois jogo.iniciar()
jogo.iniciar();
```

- `await render.pronto(null, (m) => !m.maisTarde)`: não espera pelos materiais de outra zona do jogo. Põe `render.adiarShaders = true` enquanto crias essa zona e `false` no fim. Depois do primeiro fotograma chama `render.pronto()` outra vez, sem `await`: `requestAnimationFrame(() => requestAnimationFrame(() => render.pronto()))`.
- Um erro de GLSL passa a aparecer em `render.pronto()` e não na linha do material. Se estás a escrever um shader, desliga a opção.
- Onde a placa não tem `KHR_parallel_shader_compile`, `pronto()` compila tudo antes de voltar.
- Exemplo destas peças todas, sem ficheiros de imagem: `exemplos/relevo-3d`.

### LOD: menos detalhe ao longe

Num jogo 3D com cópias a várias distâncias (árvores, pedras, casas, inimigos parados), usa níveis de detalhe.

```js
const arvore = render.lod([                          // cria uma vez e reutiliza
  { malha: render.malha.esfera(1, 24), ate: 20 },    // até 20 m da câmara
  { malha: render.malha.esfera(1, 10), ate: 60, sombra: false },
  { malha: render.malha.esfera(1, 6), ate: 150 },    // para lá disto não é desenhada (ou ate: Infinity)
]);
const o = render.criar(arvore, folhas, { pos });     // pos, rodar, seguir, cor e visivel como sempre
o.nivel;                                             // 0, 1, 2 ou -1 (longe de mais)
```

- Cada nível aceita `material` e `sombra: false`. Sem `material`, usa o de `criar`.
- A distância é medida em metros, da câmara à posição do objeto. A escala do objeto não conta.
- **Cópias de tamanhos muito diferentes** (pedras, arbustos): `render.lod(niveis, { peloTamanho: true })`. Os `ate` passam a valer para escala 1 e crescem com a escala de cada cópia. Uma pedra de 20 cm troca cinco vezes mais cedo do que uma de 1 m.
- **Uma escala negativa espelha a peça**, também num objeto com níveis de detalhe. As espelhadas ficam num grupo à parte: contam como mais uma chamada.
- **Objetos altos ou compridos** (árvores, trepadeiras, edifícios): liga `render.lodPelaCaixa = true`. A distância passa a ser até à caixa do objeto (conta a escala e a rotação). Sem isto, quem voa ao lado da copa está «longe», porque a origem fica na raiz, e vê a malha simples.
- `render.distanciaLod = 2` multiplica todos os `ate`. Usa-o para ligar o alcance do detalhe à qualidade escolhida. Por omissão é 1.
- **Trocas que não se notam:** `render.lodSuave = 0.5` (segundos), **antes** de criares os objetos. O nível novo entra em pontos finos enquanto o antigo sai, em vez de saltar. Por omissão é 0 (troca de uma vez).
  - Com `lodSuave` ligado, a câmara só desenha as cópias que vê. O que está atrás dela não gasta triângulos.
  - As sombras escolhem o nível só pela distância ao foco da sombra. Uma árvore não muda de sombra quando a câmara sobe ou roda.
  - `render.lodSombra = 1` obriga as sombras a usar pelo menos o nível 1. Poupa triângulos onde o detalhe não se vê. Por omissão é 0.
  - `render.alcanceSombra = 0.3` faz as sombras trocar para malhas simples a 30% da distância da imagem. Uma sombra de folhas no chão não mostra o detalhe. Na Floresta Encantada tirou 2,8 milhões de triângulos sem se notar. Por omissão é 1.
  - Cada cópia sabe quantos metros a câmara tem de andar até poder mudar de nível, e só pergunta outra vez aí. 15 mil plantas custam cerca de 2 ms num PC.
  - Funciona com `superficie` e `vertice` próprios. Um material com `fragmento` próprio (shader completo) troca de uma vez.
- Para quem chega muito perto, junta um nível antes do primeiro e faz a malha no arranque, a partir da mais simples. Não aumenta o que se descarrega.
- Há 10% de folga antes de voltar ao nível mais detalhado, para não piscar na fronteira.
- Não pede esforço extra: começa com 3 níveis e cerca de 100%, 40% e 15% dos triângulos.
- Com o Blender: exporta um `.glb` por nível. Antes de exportar, junta `obj.modifiers.new("lod", "DECIMATE").ratio = 0.3`.
  No jogo usa a malha do ficheiro: `recursos.get("arvore_baixa").malhas[0][0].geo`.
- **Sem fazer malhas à mão:** `render.criar(malha, material, { lod: "auto" })` e `render.modelo(gltf, { lod: "auto" })` fazem dois níveis mais simples, com 50% e 16% dos triângulos. No nó `Modelo` é «Níveis automáticos» (`lodAuto`). Só mexe em malhas com 200 triângulos ou mais e sem ossos.
  - Escolher as distâncias e as partes: `lod: { distancias: [20, 50], fracoes: [0.5, 0.16] }`. Por omissão, as distâncias saem do tamanho da malha.
  - Só a malha: `render.malha.simplificar(malha, 0.25)`. Não faz buracos. As costuras da textura e as bordas ficam no sítio, por isso pode parar antes do que pediste.
  - A conta faz-se no arranque: 37 ms para 5700 triângulos neste PC. Para um modelo muito grande, prefere o Blender.
- **Só numa malha:** `render.lod(niveis, { suave: 0.5 })` dá troca suave a esses níveis, sem mexer no `render.lodSuave`.
- **As peças da mesma coisa** (tronco e copa): `render.criar(malha, material, { ancora: [x, y, z] })`. Com troca suave medem todas a distância daí e trocam juntas.
- O `mundo de blocos` e o 2D não têm LOD.
- Nas cenas, afina-se no grupo «Ao longe» da `Dispersao` e do `Modelo`:

| Nó | Propriedade | O que faz |
|---|---|---|
| `Dispersao` | `imagemDesde` | A partir destes metros, cada cópia é uma imagem dela com 2 triângulos, tirada de 60 lados e com a mesma luz e sombra. Bom começo: 40 m. 0 está desligado. |
| `Dispersao` | `trocaSuave` | Segundos da passagem, também para o `verAte`. 0,5 não se nota. |
| `Modelo` | `ficheiroLonge`, `longeDesde`, `trocaSuave` | Outro `.glb`, mais simples e **com os mesmos ossos**, a partir desses metros. Segue a animação do de perto. |
| `MultiMalha` | `tamanhoBloco`, `verAte`, `densidadeLonge` | Instâncias em GPU por blocos espaciais (como o `MultiMesh` da Godot), sem objetos JS por cópia, com frustum culling e redução de densidade à distância. |
| `Relva` | `quantas`, `estilo`, `verAte`, `tamanhoBloco`, `dobrar` | Campo de relva GPU por blocos (lâminas leves, vento em ondas, reação ao jogador, luz solar nas pontas e redução automática de densidade em telemóvel). |
| `Ambiente` | `estilo`, `ceu: "fisico"`, `tom: "agx"`, `sombraContacto` | Presets visuais de 1 clique (`cinematico`, `dia_sol`, `por_do_sol`, `nevoeiro`, `noite_neon`, `estilizado`, `ghibli`), céu físico Rayleigh/Mie, GTAO e Bloom de 13 amostras com média de Karis. |

- As imagens não mostram o vento, o `vertice` ou o `superficie` de um material próprio, nem a luz própria. As pedras prontas não as usam.
- O modelo simples faz-se no Blender com o modificador «Decimate» em primeiro lugar, antes do esqueleto. Se faltar um osso, o motor diz qual. As formas da cara não passam para ele.
- Em código: `render.modelo(gltf, { longe: { gltf: simples, desde: 20, suave: 0.4 } })`.
- Confirma o ganho em `window.__motor.render.estatisticas`: `triangulos` é a soma de `trianguloImagem`, `trianguloSombra` e `trianguloReflexo`. As sombras desenham a cena outra vez, do lado do sol: muitas vezes são metade da conta.

### O que não se vê não se desenha

O motor corta sozinho o que está fora do ecrã e o que está **tapado**. Não tens de fazer nada.

- **As paredes escolhem-se sozinhas.** Tapa tudo o que é opaco, simples (até 2000 triângulos) e grande no ecrã. Não tapam: transparentes, materiais com `corte`, `vertice`, `fragmento` ou `discard`, modelos com ossos e objetos de `render.lod`.
- **Malhas complicadas** (casa, castelo, rochedo) precisam de uma malha simples que tape por elas: `geo.ocultador = { posicao, indices }`. Tem de caber **toda dentro** da malha verdadeira. Se sair para fora, corta o que devia ver-se. `duasFaces: true` faz com que tape dos dois lados.
- **Terrenos:** `criarTerreno` e o nó `Terreno` já trazem a sua. Para uma grelha de alturas tua, usa `chaoGrosso(alturas, n, tamanho)`, de `motor/extras/terreno.js`.
- **Não há atraso.** A pergunta é feita no próprio fotograma, num mapa de 320 × 180 com 8 × 4 pontos por célula. Nada pisca nem aparece tarde. Na dúvida, desenha.
- `render.tapado(x, y, z, raio)` diz se uma bola está toda atrás de paredes, vista da câmara. Serve para não animar o que ninguém vê.
- `render.estatisticas.tapados` conta as cópias cortadas. `render.cortarTapados = false` desliga, para comparar.
- Custa 0,2 a 1,5 ms de processador num PC, conforme as paredes. Se quase nada estiver tapado, o motor descansa 20 fotogramas antes de voltar a tentar.
- Não corta sombras: o que está atrás de uma parede pode deitar sombra para onde se vê. Com câmara ortográfica está desligado.
- Prova: `node testes/testar-tapados.mjs` compara 300 imagens, píxel a píxel, com e sem o corte.

**Sombras do sol ao longe.** O mapa de sombras do sol cobre só `render.sol.area` metros à volta do foco. Num vale visto do alto, as árvores fora desse quadrado ficam sem sombra. Liga um segundo mapa:

```js
render.sol.area = 66;               // perto: sombras nítidas, refeitas em cada fotograma
render.sol.longe = 240;             // longe: metros cobertos pelo segundo mapa (0 = desligado, por omissão)
render.sol.centroLonge = [0, 10, 0]; // opcional: centro fixo. Sem isto, segue o foco
render.refazerSombras();            // só se mexeres em vértices ou materiais que o motor não vê mudar
```

- O mapa de longe só é refeito quando o sol roda, quando o centro anda ou quando a cena muda. Quase não custa.
- A passagem de um mapa para o outro é gradual.
- Nos teus shaders usa `solEm(p)` (uma leitura, junta os dois mapas; devolve 0 à sombra e 1 ao sol).

**Rocha e outros materiais mates:** `s.brilho = -1.0` em `superficie()` desliga todo o reflexo. Usa-o em tetos e paredes de gruta: numa superfície irregular, um reflexo fraco desliza com a câmara e enjoa.

Modelos glTF/GLB:
```js
const heroi = render.modelo(recursos.get("robot"), { pos, escala: 1, sombra: true });
heroi.seguir(corpo, { deslocamento: [0, -0.9, 0], rodar: false });
heroi.rodar(0, angulo, 0);          // o modelo deve olhar para +Z
heroi.tocar("andar", { ciclo: true, velocidade: 1, fade: 0.15 });  // podes chamar sempre; faz a transição em `fade` segundos
heroi.misturar({ andar: 1 - t, correr: t });                       // por pesos, a cada fotograma (BlendSpace1D do Godot); fases sincronizadas
heroi.camada("atirar", { ossos: ["tronco"], peso: 1 });            // só nesses ossos e nos filhos (filtro do AnimationTree); camada(null) tira
heroi.camada("acenar", { ossos: ["braco_e"], qual: "gesto", fade: 0.2 }); // com «qual», há várias camadas ao mesmo tempo; camada(null, { qual: "gesto", fade: 0.2 }) tira só essa, devagar
heroi.duracao("atirar");                                            // segundos; 0 se o modelo não a tem
heroi.juntarAnimacao("minha", { duracao: 1, canais });              // uma animação feita em código, para este modelo
heroi.dobrar("tronco", [0.3, 0, 0]);                                // roda um osso por cima da animação (inclinar, virar, tombar), nos eixos do modelo; null tira
heroi.ponto("mao_d", [0, 0.9, 0]);                                 // onde está agora, no mundo, um ponto preso a um osso (a ponta da espada)
heroi.ponto("mao_d", [-0.86, 1.4, 0.9], { repouso: true });        // o mesmo, com o ponto dado no espaço do modelo em repouso
heroi.animacoes; heroi.acabou; heroi.remover();
```

- Uma animação com `ciclo: false` fica parada no último fotograma, também durante a passagem para a seguinte.
- Uma passagem que começa a meio de outra parte da pose que se está a ver: não há saltos.
- Nas cenas, quem escolhe a animação por regras é o nó `ArvoreDeAnimacao` (secção das cenas).

### Malhas vivas e rastos

Uma malha viva muda de forma a cada fotograma. Os arrays têm tamanho fixo: dá o máximo que vais usar.

```js
const m = render.malhaViva({ vertices: 64, indices: 180 });
const o = render.criar(m, material, { sombra: false });
m.posicao.set(pontos); m.indices.set(triangulos);          // também há m.normal, m.uv e m.cor
render.atualizarMalha(m, { vertices: 40, indices: 114 });  // envia e desenha só os que estão em uso
```

Rasto de luz atrás de uma arma, já feito com uma malha viva:

```js
import { criarRasto } from "./motor/extras/index.js";
const rasto = criarRasto(render, { cor: "#ffb14a", ponta: "#fff3c4", dura: 0.18 });
// em desenhar(dt), enquanto o golpe corta:
rasto.ponto(heroi.ponto("mao_d", [0, 0.2, 0]), heroi.ponto("mao_d", [0, 0.9, 0]));
rasto.atualizar(dt);      // sempre
rasto.cortar();           // no fim do golpe: o próximo ponto começa outra fita
```

Com imagem, em vez da cor lisa: `criarRasto(render, { textura: "chama", modo: "repetida", repeteACada: 2 })`.
- `textura`: `"chama"`, `"energia"`, `"fumo"`, ou uma imagem tua. As cores tingem-na.
- `modo`: `"repetida"` prende a imagem ao caminho. `"esticada"` põe-na uma vez do princípio ao fim do rasto.
- A tua imagem: o lado direito fica junto à arma, e o de cima na ponta. Se não tem transparência, usa `fundoPreto: true`.

Nas cenas, usa o nó `Rasto` dentro da arma ou da nave: afina `base` e `ponta`, e ele segue o nó sozinho.
Num guião: `rasto.ligado = false` fora do golpe, `rasto.cortar()` depois de mudar o nó de sítio de repente.

- Para mudar uma imagem já usada (roupa pintada de outra cor), pinta o mesmo canvas e chama `render.atualizarTextura(canvas)`.
- `render.libertarTextura(canvas)` apaga-a da placa gráfica. `render.libertarMalha(m)` apaga a malha.

**Devolver à placa gráfica o que já não serve.** O que o jogo cria fica na placa até alguém o devolver.
- Nas cenas (`arvore.mudarCena`, `arvore.irPara`) não faças nada: dois fotogramas depois da troca, o motor varre o que só a cena antiga usava. O que as duas têm em comum fica.
- Se trocas de lugar à mão, monta o lugar novo, remove o antigo e chama `render.libertarSemUso()`. Devolve quantas texturas, malhas, buffers e programas tirou. O mesmo depois de `render.limpar()`.
- `render.libertarMaterial(m)` devolve um só material: os programas, as sombras e as texturas feitas das imagens dele. Os objetos com esse material deixam de existir. Se outro material usa o mesmo programa ou a mesma imagem, esses ficam.
- As texturas que fizeste com `render.textura()` são tuas: `render.libertarTextura(t)`.
- Se voltares a usar uma malha, um material ou uma imagem que já saiu, o motor volta a enviá-la sozinho. Custa um pequeno soluço. Para isso precisa da imagem: não a feches com `close()` se a quiseres de volta.
- Dois materiais com o mesmo GLSL e as mesmas opções usam o mesmo programa. Muda valores nos `uniforms`, e não no texto do shader: um texto novo é um programa novo.
- As `Particulas3D` que criaste à mão tiram-se com `p3.remover()`.

Vê o que está vivo em `window.__motor.render.estatisticas`: `texturas`, `malhas`, `buffers` e `programas`. Vai e volta entre dois lugares algumas vezes: os números têm de ser os mesmos em cada volta. Se sobem, falta devolver alguma coisa.
Prova: `node testes/testar-placa.mjs`, na pasta da Oficina, muda o tamanho da janela 80 vezes e troca de cena 20 vezes.

Limites do 3D:
- 8 luzes pontuais e focos de cada vez (o motor escolhe as mais próximas). Mais o sol.
- Sombra: o sol e 2 focos. As luzes pontuais não fazem sombra.
- Os transparentes ordenam-se de trás para a frente por `ordem` e distância (incluindo instâncias intercaladas do mesmo lote).
- Fora do ecrã ou atrás de uma parede não são cortados: os modelos com ossos, os materiais com `vertice` sem `desloca`, e os grupos pequenos de cópias em movimento (menos de 3000 triângulos ao todo).
- glTF: suporta `KHR_materials_unlit` (`semLuz`), `KHR_draco_mesh_compression`, `EXT_meshopt_compression`, `KHR_mesh_quantization`, `KHR_texture_basisu` (`.ktx2`) e `EXT_texture_webp`, com descodificadores carregados sob demanda.

## 8. Shaders (GLSL ES 3.00)

2D — função de superfície de um sprite (a cor é **premultiplicada** pelo alfa):
```js
const mat = render.material(`
uniform float uForca;
void superficie(inout vec4 cor, inout vec3 normal, vec2 uv){ cor.rgb *= 0.5 + 0.5 * sin(uTempo + uv.x * uForca); }
`, { uForca: 6 });
render.sprite(tex, x, y, 1, 1, { material: mat });
mat.uniforms.uForca = 3;
```

3D — superfície e vértices. O motor junta a luz e as sombras:
```js
render.material({
  cor: "#35d6ff",
  superficie: `void superficie(inout Superficie s){ s.emissivo = s.cor * (0.5 + 0.5 * sin(uTempo)); }`,
  vertice: `void vertice(inout vec3 pos, inout vec3 normal){ pos.y += sin(pos.x * 5.0 + uTempo) * 0.1; }`,
  uniforms: { uForca: 1, uRuido: render.textura(imagem) },
});
// Superficie { vec3 cor; float alfa; vec3 normal; vec3 emissivo; float brilho; }  + vUv, vMundo, uTempo
```
Shader completo no 3D: `material({ vertice, fragmento })`, os dois com `#include <motor>`.

**Nomes.** Dá aos teus uniforms, funções, constantes, macros e passagens os nomes que quiseres. Se um deles já existir por dentro do motor (`uAr`, `uGrao`, `solEm`...), o motor muda o teu sozinho e continuas a usar o nome que escreveste, também em `uniforms`.
- Não declares outra vez o que lês do motor: `uTempo`, `uCamara`, `vUv`, `vMundo`, `vNormal`, `vCor` e `Superficie`. No efeito de ecrã: `uCena`, `uTempo`, `uResolucao` e `vUv`. Dá um erro com o nome repetido e o material.
- `material({ nome: "cristal", ... })` põe o nome nos erros desse material. Nas cenas, o nome é o do ficheiro `.glsl`.
- O começo `jogo_` é do motor: não o uses nos teus nomes.
- Se declarares a mais um nome interno para ler o valor do motor, recebes o teu, que está a zero. Para ler o do motor, usa-o sem o declarar.

Efeito de ecrã inteiro (2D e 3D):
```js
render.efeito = `vec4 efeito(vec2 uv){ vec4 c = texture(uCena, uv); c.rgb *= 1.0 - dot(uv-0.5, uv-0.5); return c; }`;
// há uCena, uTempo, uResolucao
render.efeitoUniforms = { uForca: 0.5 };  // valores teus; declara `uniform float uForca;` no efeito. Muda-os quando quiseres
```

Mostrar ou esconder tudo o que usa um material (por exemplo, trocar de um mundo para outro): `material.visivel = false`. Não se desenha nem faz sombra, e não custa nada.

## 9. Ferramenta de sprites: modelo 3D → sprites 2D

Precisa de Node e de Chrome ou Edge no PC.

```
node ferramentas/sprites/cli.mjs info modelo.glb
node ferramentas/sprites/cli.mjs gerar modelo.glb --saida recursos/heroi \
     --tamanho 128 --direcoes 0,180 --animacoes "parado:8,andar:10,saltar:5:uma" --elevacao 8 --normais
```

Saída: `heroi.png`, `heroi.json` e, com `--normais`, `heroi_normais.png`.
Com normais, a cor sai sem luz pintada: as luzes do jogo iluminam o sprite.

Valores úteis:
- Plataformas: `--direcoes 330,210 --elevacao 8` (três quartos, direita e esquerda).
- Vista de cima: `--direcoes 8 --elevacao 50`.
- Se o modelo olhar para o lado errado: `--rodar-modelo 90` (ou 180, -90).

MCP (as ferramentas `sprites_info` e `sprites_gerar` devolvem a imagem para conferir):
```
claude mcp add motor-sprites -- node <caminho>/GameEngine/ferramentas/sprites/mcp.mjs
```

Depois de gerar, **olha para a imagem**. Confirma a direção e as animações.

Modelo de exemplo: `node ferramentas/sprites/exemplo-robot.mjs` gera `exemplos/modelos/robot.glb`.

## 10. Rust do jogo

Escreve em `backoffice/src/jogo.rs`:
```rust
use wasm_bindgen::prelude::*;
#[wasm_bindgen]
pub fn soma(valores: &[f32]) -> f32 { valores.iter().sum() }
```
Chama: `jogo.rust.soma(new Float32Array([1, 2]))`.
Usa Rust para trabalho pesado (procura de caminhos, geração de mapas, muitas partículas).
O `jogo.rust` é `null` com `fisica: false`: nesse caso usa `await AppBridge.module("backoffice")`.

**Mais módulos Rust.** Cada pasta `modulos/<nome>/` com o seu `Cargo.toml` (crate `cdylib` com `wasm-bindgen`) vira um módulo à parte:
`const ia = await AppBridge.module("<nome>")`. O nome usa minúsculas, dígitos e `_`. A pasta `modulos/` não entra na app.

**WebAssembly de outra linguagem** (C, C++, Zig, Go, AssemblyScript...): o AppBuilder não o compila, mas empacota-o.
Compila-o tu e põe o `.wasm` em `recursos/` (ou noutra pasta da app). Carrega-o com
`const { exports } = await AppBridge.wasm("recursos/ia.wasm", { env: {} })`. Se a ferramenta gerar também um `.js` de ligação
(Emscripten), importa-o normalmente com `import`.

## 11. Validar um jogo

1. **Teste de fumo automático:** `appbuilder_verificar { pasta, alvo: "windows" | "android", jogo: true }`. Compila, abre, espera,
   e responde PASSOU ou FALHOU com a prova: página a responder, consola sem erros, `estatisticas.erros` = 0, fps, tempo do
   jogo a avançar, arranque rápido e ecrã com conteúdo. Podes juntar `teclas: [{ codigo: "KeyD", ms: 500 }]` e
   `verificacoes: [{ nome: "o herói andou", js: "window.__motor.estatisticas.fps > 30" }]` (expressões JavaScript que têm de dar verdadeiro).
2. Para ver e tocar à mão: `appbuilder_testar` (windows, android, linux), `appbuilder_ecra`, `appbuilder_tocar`.
3. Estado à mão com `appbuilder_js`: `window.__motor.estatisticas`, `window.__motor.render.estatisticas`.
   Não aceita `await` solto: devolve uma `new Promise(...)`.
4. Simula teclas: `dispatchEvent(new KeyboardEvent("keydown", { code: "KeyD" }))` na `window`.
5. O teste já não recarrega a página: o aviso «WebAssembly compilation aborted» deixou de aparecer. Se vires um erro, é real.
6. Diz o que testaste e o que não testaste (o verificador diz o que não cobre: aspeto, jogabilidade, som e toque).

## 12. Peças prontas (`motor/extras/`)

Importa só o que precisas:

```js
import { criarAcaso, masmorra, caminho, criarEfeitos } from "./motor/extras/index.js";
```

Vê usadas em `exemplos/masmorra-2d` (2D), `exemplos/ilha-3d` (3D) e `exemplos/raytracing`.

### Sorte e ruído (com semente: a mesma semente repete o mesmo mundo)

```js
const sorte = criarAcaso("nivel-3");
sorte.n();  sorte.entre(2, 5);  sorte.inteiro(1, 6);  sorte.chance(0.2);
sorte.escolher(lista);  sorte.baralhar(lista);  sorte.pesado({ moeda: 8, bau: 1 });
const ruido = criarRuido(7);
ruido.d2(x, y);  ruido.d3(x, y, z);                 // cerca de -1..1
ruido.fbm(x, y, { oitavas: 4 });  ruido.cristas(x, y);
```

### Mapas 2D gerados

```js
const d = masmorra({ colunas: 48, filas: 36, semente: 1, salas: 12, itens: 20, inimigos: 6 });
//        caverna({ enchimento: 0.45 })   labirinto({ colunas: 15, filas: 11, atalhos: 0.05 })
//        plataformas({ colunas: 120, salto: { altura: 3, distancia: 4 } })
const mapa = new Mapa({ linhas: d.linhas, mosaicos: { "#": bloco, ".": chao, P: chao, S: chao, o: chao, E: chao } });
d.inicio; d.fim;               // [coluna, fila], com a fila 0 em baixo
d.livre(c, f);                 // não é parede
mapa.centro(...d.inicio);      // posição no mundo
mapa.marcas("o");              // itens; "E" são inimigos
```

Todos garantem um caminho do início à saída. `plataformas` respeita o salto que indicares
(testa com o teu personagem se o salto dele chega mesmo a essas casas).

### Procura de caminhos (A*)

```js
const rota = caminho(d.livre, d.colunas, d.filas, [c0, f0], [c1, f1], { diagonal: true, limite: 20000 });
const curta = simplificar(d.livre, rota);    // menos pontos, em linha reta
visivel(d.livre, [c0, f0], [c1, f1]);        // o inimigo vê o herói?
```

Não procures um caminho em cada passo. Recalcula 2 a 3 vezes por segundo.

**Em 3D** (grelha de navegação, como o NavigationServer3D do Godot):

```js
const nav = criarGrelha3D({ min: [-20, 0, -20], tamanho: [40, 12, 40], celula: 1,
  solido: (x, y, z) => terreno.altura(x, z) > y,     // há matéria neste ponto? (mapa de alturas, blocos, raio da física)
  altura: 2, salto: 1 });                              // casas de espaço que o agente precisa; maior degrau
const rota = nav.caminho([0, 2, 0], [12, 4, 8]);     // pontos [x, y, z] no mundo, ou null. Procura o chão mais perto do ponto.
nav.atualizar([5, 0, 10], [5, 7, 11]);                // depois de mudar o mundo (ex.: uma porta): só esta zona
```

A grelha lê o mundo uma vez ao ser criada. Não corta cantos, respeita o espaço por cima e os degraus.

### Terreno 3D

```js
const t = criarTerreno({ tamanho: 90, divisoes: 90, semente: 7, altura: 9, escala: 26, ilha: true });
render.criar(t.malha, render.material({ brilho: 0 }));    // cores por altura já incluídas
fisica.criarMalha(t.colisao);                             // colisão (só 3D)
t.alturaEm(x, z);  t.inclinacaoEm(x, z);
t.pontos(200, { minAltura: 0.8, maxInclinacao: 0.25, distancia: 2 });  // [[x, y, z], ...] para semear
```

O mar fica em `y = 0`. `fisica.criarMalha({ vertices, indices, pos })` serve também para cenários teus.

**Esculpir e pintar à mão.** A semente é a base; o que esculpes soma-se por cima dela. Com `altura: 0` e `ilha: false`, começas num plano.

```js
// no nó Terreno, em coordenadas do mundo, também durante o jogo
terreno.esculpir(x, z, { modo: "subir", raio: 6, forca: 2, suave: 0.7 });
terreno.esculpir(x, z, { modo: "aplanar", raio: 8, forca: 1, alvo: 3 });          // alvo: altura no mundo
terreno.esculpir(x, z, { modo: "pintar", raio: 2, tinta: "areia" });              // ou "#8a5a30"; null volta à cor da altura
terreno.esculpir(x, z, { modo: "descer", raio: 4, forca: 3, ate: [x2, z2] });    // um traço: rio, estrada, muralha
terreno.esculpir(x, z, { modo: "aplanar", forca: 1, alvo: 0, alvoAte: 6, ate: [x2, z2] });  // uma rampa de 0 a 6 m
terreno.raio(origem, direcao);     // { ponto, distancia } onde o raio toca no terreno, ou null
terreno.chaoEm(x, z);              // "areia", "relva", "mata", "rocha", "neve", "fundo" ou a cor pintada (som dos passos, por exemplo)
const e = terreno.lerEscultura();  // JSON pequeno, para um ficheiro .terreno.json ou para o save
terreno.porEscultura(e);           // {} volta ao terreno da semente
```

| Modo | O que faz | `forca` |
| :-- | :-- | :-- |
| `subir`, `descer` | Soma ou tira altura | metros |
| `rugoso` | Junta altos e baixos | metros |
| `alisar` | Aproxima cada ponto dos vizinhos | 0 a 1 |
| `aplanar` | Leva à altura `alvo` (sem `alvo`, a do centro) | 0 a 1 |
| `repor` | Volta ao terreno da semente e tira a tinta | 0 a 1 |
| `pintar` | Muda a cor do chão | não conta |

**No editor:** escolhe o `Terreno` e abre «Esculpir», no Inspetor. Escolhe um pincel e arrasta na vista.

| Tecla | O que faz com o pincel ligado |
| :-- | :-- |
| Shift | Troca subir por descer |
| Ctrl | Alisa |
| Ctrl + roda, Shift + roda | Muda o tamanho, muda a força |
| Alt + arrastar, botão do meio, botão direito | Continuam a mexer na câmara |
| Esc | Cancela o traço, ou larga o pincel |

Cada traço grava-se sozinho no ficheiro `.terreno.json` e desfaz-se com Ctrl+Z.

**Para uma IA:** a ferramenta `oficina_terreno` do MCP recebe uma lista de pinceladas e devolve uma tabela com as alturas e o tipo de chão. Sem pinceladas, só mostra o relevo.

- `suave`: com 0 a borda é a direito; com 1 desce desde o centro.
- A propriedade `escultura` do `Terreno` é o ficheiro `.terreno.json`. Se mudares as divisões, a escultura estica-se para a grelha nova.
- A colisão e as árvores da `Dispersao` acertam-se sozinhas no fim da imagem. Uma `Navegacao` precisa de `refazer()`.
- `Dispersao.chao` («Só neste chão») espalha só onde o chão é esse: um caminho pintado de areia fica sem árvores.
- Um ficheiro de escultura também se faz fora do jogo, em Node: `criarTerreno({...})`, `t.esculpir(...)` (em metros a partir do centro) e grava-se `JSON.stringify(t.lerEscultura())`. Usa o mesmo `tamanho`, `divisoes`, `semente`, `altura`, `escala` (é o `relevo` do nó) e `ilha`.
- Com `criarTerreno` sem nós: `const r = t.esculpir(...)`, depois `if (r) render.atualizarParte(t.malha, r.partes)`, e a colisão faz-se outra vez.

### Partículas

```js
const p2 = new Particulas2D(render, { max: 500 });
p2.emitir(x, y, 20, { cor: ["#ffd36b", "#ff7a3d"], velocidade: [2, 6], gravidade: -9, vida: [0.2, 0.6] });
// atualizar: p2.atualizar(dt)      desenhar: p2.desenhar(camada)
const p3 = new Particulas3D(render, { max: 300 });
p3.emitir([x, y, z], 30, { cor: "#ff5fd2", velocidade: [2, 6], gravidade: -9 });
// atualizar: p3.atualizar(dt)      desenhar: p3.desenhar()      no fim: p3.remover()
```

Depois de `render.limpar()`, cria um `Particulas3D` novo.

Com imagens (fumo, chamas, neve, folhas), sempre viradas para a câmara e numa só chamada de desenho:

```js
const fumo = new ParticulasImagem(render, { max: 300, imagem: "fumo", luz: 1, suave: 0.6 });
fumo.emitir([x, y, z], 3, { vida: [2, 4], velocidade: [0.5, 1], tamanho: [0.5, 0.9], fim: 3, cor: "#8d8f96", opacidade: 0.5, roda: [-25, 25] });
fumo.atualizar(dt);  fumo.desenhar();  fumo.remover();
```

- As imagens do motor estão em `IMAGENS_DE_PARTICULAS`. Para uma tua: `{ imagem, colunas: 4, linhas: 4 }`.
- `soma: 0` tapa o que está atrás. `soma: 1` só junta luz.
- Numa cena com editor usa o nó `Particulas` (secção 23): faz isto tudo.

### Tempo, animações e estados

```js
const agenda = criarAgenda();                 // atualizar: agenda.atualizar(dt)
agenda.depois(2, fn);  const parar = agenda.cada(0.5, fn);
agenda.animar(porta, { y: 4 }, 1.2, { curva: "ressalto", fim: fn });  // linear suave entrar sair mola ressalto
agenda.limpar();                              // ao mudar de nível
const tremor = criarTremor();  tremor.bater(0.3);   // desenhar: const [dx, dy] = tremor.atualizar(dt)
const ia = criarMaquina({ passear: { atualizar(dt) {} }, perseguir: { entrar() {} } }, "passear");
ia.ir("perseguir");  ia.atualizar(dt);  ia.estado;  ia.tempo;
lerpCor("#ff0000", "#0000ff", 0.5);           // [r, g, b], aceite como cor
```

### Sons, progresso e texturas

```js
const sfx = criarEfeitos(som);   // moeda salto laser dano explosao apanhar passo vitoria derrota
sfx.moeda({ volume: 0.5, tom: 1.2 });
const dados = criarGuardados("o-meu-jogo");
dados.escrever("recorde", 12);  dados.ler("recorde", 0);  dados.apagar("recorde");   // detalhe: «Guardar o progresso»
const t = texturas.pedra({ cor: [124, 116, 138], relevo: 2 });  // tijolo madeira metal relva terra caixote
render.textura(t.imagem, { normais: t.normais });               // 3D: render.material({ textura: t.imagem })
const minha = texturas.gerarTextura((x, y, n, ruido) => [120 * ruido(8), 90, 60, ruido(16)]);
```

### Guardar o progresso

`ler` e `escrever` respondem logo. Onde fica escrito depende de onde o jogo corre:

| Onde | Onde fica o progresso |
| --- | --- |
| App compilada | Em ficheiros da app (`guardados/`, pelo `AppBridge.fs`). |
| Oficina, no editor ou em «Noutra janela» | Num ficheiro por projeto, em `.oficina/saves` na pasta do utilizador. Ver: «Abrir», «Save do jogo…». |
| Site | No `localStorage` do browser. |

Numa app compilada, se os ficheiros demorarem ou falharem, o jogo corre à mesma e o motor continua a tentar até o progresso
ficar no ficheiro. Se lá estava uma gravação que o jogo não chegou a ver, fica inteira em `guardados/nao-visto-….json`.
O que os jogos já tinham gravado continua a ser lido.

```js
const dados = criarGuardados("o-meu-jogo", {
  versao: 2,                                                   // sobe quando muda a forma do que gravas
  migrar: { 2: (valor, chave) => ({ ...valor, vidas: 3 }) },   // como se passa da 1 para a 2
});
const jogo = dados.espaco("1");                 // um espaço de gravação: tem as mesmas funções
jogo.escrever("mundo", { nivel: 3 });  jogo.descrever({ nivel: 3, horas: 2 });
dados.espacos();                                // [{ nome: "1", quando, resumo: { nivel: 3, horas: 2 } }]
dados.apagarEspaco("1");
dados.anterior("mundo");                        // a gravação antes da atual, ou null
await dados.gravado();                          // espera pelo disco: true se ficou lá tudo
```

- O que foi gravado sem `versao` é a versão 1. Com `versao: 3` corre primeiro o passo 2 e depois o 3.
- Se a gravação atual estiver estragada, `ler` dá a anterior e avisa.
- Uma gravação de uma versão mais nova do jogo não se lê nem se perde: fica guardada à parte.
- Se gravar falhar, `escrever` devolve `false`, o valor fica em memória e o jogador vê um aviso.
  Para mostrares o teu: `aoFalhar: ({ chave, motivo, texto }) => ui.aviso(texto)`. Motivos: `cheio recusado estragado perdido versao`.
- `dados.falha` tem a última falha, ou `null`.
- Numa app compilada, uma falha do disco só se sabe depois: `escrever` devolve `true` e chega o `aoFalhar`.
- Uma app do Windows já instalada, que abriu noutra porta, tem as gravações antigas dessa porta. O motor não as consegue ler.

## 13. Raytracing (para cenas, menus e capturas, não para o jogo)

`Raytracer` usa o seu próprio canvas. Não precisa de física nem de Rust.

```js
import { Raytracer } from "./motor/extras/index.js";
const rt = new Raytracer(canvas, { escala: 0.6, maxAmostras: 500 });
rt.cena({
  esferas: [{ pos: [0, 1, 0], raio: 1, cor: "#fff", tipo: "vidro", indice: 1.5 }],  // fosco metal vidro luz
  caixas: [{ pos: [2, 0.5, 0], tamanho: [1, 1, 1], rodar: 0.4, tipo: "metal", rugosidade: 0.1 }],
  chao: { cor: "#ddd", cor2: "#333", casa: 1 },                  // ou null
  ceu: { cima: "#5b8dd9", baixo: "#dfe6ee", forca: 1 },
  sol: { direcao: [0.5, 0.8, 0.3], intensidade: 2 },             // ou null
  camara: { alvo: [0, 1, 0], distancia: 6, azimute: 0.4, elevacao: 0.25, fov: 45, abertura: 0.05 },
});
rt.controlos();   // arrastar, roda, dois dedos
rt.iniciar();     // rt.mudou() depois de mexeres na câmara por código
```

Cenas por função de distância (fractais, formas fundidas): passa `sdf` com três funções GLSL,
`float mapa(vec3 p)`, `vec3 corDe(vec3 p)` e `float reflexo(vec3 p)`.

- Máximo: 32 esferas e 16 caixas.
- A imagem começa com grão e limpa com a câmara parada.
- `escala` é o botão de desempenho. Com `automatico` (padrão) baixa sozinha num aparelho lento.

## 14. Nós, sinais e cenas (`motor/nos/`)

Ao estilo do Godot. É opcional: o resto do motor funciona sem isto.

```js
import { Arvore, No, Sinal, Area, Temporizador } from "./motor/nos/index.js";

class Moeda extends No {
  static exportar = ["x", "y", "valor"];        // o que fica guardado nas cenas
  apanhada = new Sinal("apanhada");
  entrar() {                                    // ao entrar na árvore
    const zona = this.juntar(new Area("zona", { raio: 0.5, camada: 2, mascara: 1 }));
    this.ligar(zona.areaEntrou, () => { this.apanhada.emitir(this); this.libertar(); });
  }
  atualizar(dt) {}                              // 60 vezes por segundo
  desenhar(dt, alfa) {}                         // a cada fotograma
  sair() {}                                     // apagar aqui o que se desenhava
}

const arvore = new Arvore().ligarAo(jogo);
const nivel = arvore.mudarCena(new No("nivel"));
```

| Godot | Aqui |
|---|---|
| `signal`, `connect`, `emit`, `await` | `new Sinal()`, `ligar`, `emitir`, `esperar()` |
| `_enter_tree`, `_ready`, `_process`, `_exit_tree` | `entrar`, `pronto`, `atualizar`/`desenhar`, `sair` |
| `add_child`, `queue_free`, `get_node` | `juntar`, `libertar`, `obter("a/b")` |
| grupos, `call_group` | `no.grupo("g")`, `arvore.grupo("g")`, `arvore.chamarGrupo` |
| `get_tree().paused`, `process_mode` | `arvore.pausada`, `no.processo` |
| autoload | `arvore.autoload("nome", no)` |
| `Timer`, `create_timer` | `Temporizador`, `arvore.temporizador(s)` |
| `create_tween` | `no.tween().para(alvo, {x: 5}, 0.4, "mola").chamar(fn)` |
| `Area2D` / `Area3D` | `Area` (bola ou caixa; não usa a física) |
| `duplicate` | `no.clonar({ pos, em, nome, props })` (nós das cenas) |
| `PackedScene` | `registarNo`, `instanciar(json)`, `serializar(no)` |
| `InputMap` | `input.acao(nome, entradas)` |

- Liga sinais com `this.ligar(sinal, fn)`: a ligação desaparece quando o nó é libertado.
- `libertar()` só destrói no fim do passo.
- `Area` compara todas com todas. Serve para algumas centenas, não para milhares.
- A posição de uma `Area` soma só a do pai direto.

## 15. Rede (`motor/net/`)

```js
import { Ligacao, Multijogador, criarSuavizador, pedir } from "./motor/net/index.js";

const ws = new Ligacao("wss://exemplo.pt/jogo");          // religa sozinho
ws.mensagem.ligar((dados) => {});
ws.enviar({ ola: 1 });

const r = await pedir("https://exemplo.pt/recordes", { json: { pontos: 10 } });   // r.ok, r.dados

const rede = new Multijogador("ws://127.0.0.1:8123");
await rede.entrar("sala1", { nome: "Ana" });
rede.jogadorEntrou.ligar((j) => {});                     // e jogadorSaiu, desligado, religado
rede.quando("tiro", (dados, de) => {});
rede.rpc("tiro", { x: 1 });                              // para os outros; 3.º argumento: só um
rede.partilhar("porta", "aberta");                       // fica na sala para quem entrar depois
rede.partilhadoMudou.ligar((chave, valor, de) => {});
rede.souAnfitriao;                                       // quem decide inimigos, pontuação, etc.
```

Servidor de salas (Node, sem dependências):

```
node ferramentas/servidor.mjs            # só este PC
node ferramentas/servidor.mjs --rede     # também a rede local
```

Com `criarServidor({ http })` as salas usam um servidor de `node:http` que já exista: a página e a rede ficam na mesma porta.

- **Aviso:** o servidor não tem contas nem palavra-passe e não valida jogadas. Usa-o entre pessoas de confiança.
- No Android só funciona `wss://`. Mete o servidor atrás de um proxy com TLS.
- O estado partilhado perde-se quando a sala fica vazia.
- Limites: 64 KB por mensagem, 32 jogadores por sala, 300 mensagens por segundo.
- Posições: envia 10 a 20 vezes por segundo com `rpc` e mostra-as com `criarSuavizador`.

### Servidor com autoridade (contra batota)

Com `rpc` o servidor só reencaminha: um jogador pode mentir sobre a sua posição. Num servidor com autoridade a
simulação corre **no servidor**. Os clientes só pedem ações (as entradas) e recebem o estado.
Num jogo com cenas, o servidor pode correr a própria cena, com os monstros, a navegação e a física: ver a secção 26.

```js
// meu-servidor.mjs, na pasta do projeto (corre-se com «motor.mjs correr»)
import { criarServidor } from "./motor/sem-janela/salas.js";
await criarServidor({ porta: 8123, taxa: 20, rpc: false, mundo: (sala) => {
  const jogadores = new Map();
  return {
    entrou: (j) => jogadores.set(j.id, { x: 0, dx: 0 }),
    saiu: (j) => jogadores.delete(j.id),
    entrada: (j, d) => { jogadores.get(j.id).dx = Math.max(-1, Math.min(1, Number(d?.dx) || 0)); },   // VALIDA sempre
    passo: (dt) => { for (const p of jogadores.values()) p.x += p.dx * 5 * dt; },
    estado: () => ({ jogadores: Object.fromEntries(jogadores) }),
  };
} });
```

```js
// no jogo
const n = rede.enviarEntrada({ dx: 1 });                    // número da entrada
rede.estado.ligar((estado, tick, ultimaMinha) => {});       // o que o servidor decidiu, a `taxa` vezes por segundo
```

**Previsão no cliente** (o jogador não espera pela rede): `criarPrevisao({ inicial, simular })` aplica a entrada logo e, quando
o servidor responde, corrige: `p.entrada(entrada, dt, n)` a cada passo e `p.servidor(meuEstado, ultimaMinha)` ao receber.
`simular(estado, entrada, dt)` tem de ser a mesma regra que o servidor usa. Mostra os outros com `criarSuavizador`.

Regras: o servidor nunca confia no que chega (limita velocidades, valida alcances). Entradas com mais de 1 KB são recusadas.
`rpc: false` desliga `rpc` e `partilhar`. Exemplo de teste: `node ferramentas/testar-autoridade.mjs`.

## 16. Mundo de blocos (`motor/voxel/`)

Geração, malhas, raio e colisão em Rust. Não usa a física do motor.

```js
import { criarMundoVoxel, BLOCO } from "./motor/voxel/index.js";

const jogo = await criarJogo({ modo: "3d", fisica: false });
const mundo = await criarMundoVoxel(jogo.render, { semente: 42, modo: "natural", alcance: 5 });
mundo.preparar(0, 0, 2);                                  // o chão antes de começar
jogo.desenhar = () => mundo.atualizar(x, z);              // carrega à volta aos poucos
const r = mundo.raio(olho, direcao, 6);                   // { x, y, z, normal, tipo }
if (r) mundo.definir(r.x, r.y, r.z, BLOCO.ar);
const p = mundo.mover(pes, 0.3, 1.8, dx, dy, dz);         // { x, y, z, noChao, parede, teto }
mundo.blocoMudou.ligar((x, y, z, tipo, antes) => {});
const gravado = mundo.exportar();  mundo.importar(gravado);   // só as mudanças
```

- Modos: `natural` (biomas, mar, grutas, minérios, árvores), `ilhas` (flutuantes) e `plano`.
- A mesma semente dá sempre o mesmo mundo.
- O mundo tem 80 blocos de altura e não tem limite para os lados.
- Pedaços fora do campo de visão não são desenhados. Para malhas tuas, define `geo.limites = { min, max }`.
- Ao refazer malhas tuas, apaga as antigas com `render.libertarMalha(geo)`.
- Para um jogo sem física, põe `"rust": []` no `motor.json` (fica mais pequeno).
- A água não escorre. Não há luz por bloco: só o sol, oclusão nos cantos e até 8 luzes.
- Exemplo completo: `exemplos/mundo-voxel`.

## 17. Interface (`motor/ui/`): menus, modais, HUD e avisos

É HTML por cima do canvas. O texto fica nítido e o desenho do jogo não perde fotogramas.
Os menus funcionam com rato, toque, teclado (setas, Enter, Esc) e comando (direções, A, B, Start).

```js
import { criarInterface } from "./motor/index.js";
const ui = await criarInterface({ jogo, nome: "arena", destaque: "#ffcf4a", tinta: "#2a1c00", estilo: "consola" });
```

`nome` guarda as definições. `destaque` é a cor principal e `tinta` a cor do texto por cima dela.
Num guião, junta `dono: this`: quando a cena sai, a interface desmonta-se sozinha. Sem isso, cada troca de cena deixa mais uma na página. Em código sem cenas, `ui.desligar()` faz o mesmo à mão.

### Ecrãs

```js
ui.titulo({ titulo: "Arena", realce: "do Robô", subtitulo: "...", rodape: "Melhor: 31 s",
  botoes: [{ texto: "Jogar", icone: "jogar", principal: true, ao: () => ui.fechar() },
           { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() }] });

ui.ligarPausa({ pode: () => emJogo, comandos: [["Espaço", "saltar"]],
  botoes: () => [{ texto: "Recomeçar", icone: "repetir", ao: recomecar }] });   // Esc, P ou Start

ui.resultado({ titulo: "Ganhaste!", dados: [["Tempo", "31 s"]], botoes: [...] });

ui.abrir({ nome: "opcoes", titulo: "Opções",
  conteudo: [ui.campo("Nome", { valor: "eu" }), ui.escolha("Modo", [["a", "A"], ["b", "B"]], { valor: "a" }),
             ui.deslizador("Zoom", { min: 1, max: 3, valor: 1 }), ui.interruptor("Sombras", { valor: true })],
  botoes: [{ texto: "Voltar", icone: "voltar", ao: () => ui.voltar() }] });
```

- `ui.mostrar` troca de ecrã, `ui.abrir` põe um por cima, `ui.voltar` e `ui.fechar` saem.
- Com um menu aberto o jogo não recebe teclas nem toques (`jogo.input.bloqueado`).
- Um ecrã com `pausar: true` também para o jogo e o som dele. Sem isso o jogo continua atrás do menu. Com `comSom: true` o som continua.
- `ui.fechou` é um sinal: já não há menus.
- `ui.transicao(fn)` escurece, chama `fn` e volta a mostrar.

`ui.definicoes()` traz os volumes (geral, música, efeitos e voz), a língua, as legendas, a resolução (50, 75, 100 ou 150 %), os gráficos, FPS e ecrã inteiro. A voz, as legendas e a língua só aparecem nos jogos que as têm. Numa cena, um `Botao` com `abre: "definicoes"` abre este menu sem guião. Um menu teu lê e muda as mesmas definições com «Vem de»: `definicoes.musica` (0 a 100; também `volume`, `efeitos`, `voz`), `definicoes.legendas`, `definicoes.vibracao`, `definicoes.fps`. A resolução é o
principal botão de desempenho num aparelho fraco.

### Legendas e voz

- Num nó `Som`, escreve `legenda` e `quem`. Uma frase por linha. Pode começar pelo segundo em que entra: `2.5 Pára!`. Sem tempos, as frases repartem a duração do som.
- Sem ficheiro de som, a legenda aparece na mesma.
- No código: `await ui.falar(recursos.get("fala1"), "0 Olá\n2.5 Adeus", { quem: "Guarda" })`, ou só o texto: `ui.legenda("Pára!", { quem: "Guarda", segundos: 3 })`.
- O jogador liga, desliga e escolhe o tamanho. Com voz, a música baixa sozinha. Em pausa, a voz e a legenda esperam.

### Traduções

Escreve o jogo todo na tua língua. A chave de cada tradução é o próprio texto.

1. Em Projeto, Definições, escreve as línguas: `pt, en`. Fica `"linguas": ["pt", "en"]` no `projeto.json`.
2. A Oficina cria `textos/en.json` com todos os textos das cenas e dos guiões, por traduzir. A ferramenta `oficina_textos` do MCP faz o mesmo.
3. Preenche o ficheiro: `"Vida: {}": "Health: {}"`. Um texto vazio mostra o original.

- Os nós de interface, os menus e as peças `ui.*` traduzem-se sozinhos. Os menus do motor já vêm em inglês, espanhol e francês.
- Um texto montado no código passa por `t`: `t("Apanhaste {n} moedas", { n })`. Importa-o de `motor/index.js` ou `motor/cena/index.js`.
- O jogo começa na língua do aparelho. O jogador muda-a nas definições e o ecrã muda logo. `lingua.mudou` é um sinal, para o que desenhares à mão.
- O verificador diz quantos textos faltam. `lingua.emFalta` guarda os que apareceram no ecrã sem tradução.
- Um jogo sem cenas chama `lingua.configurar({ original: "pt", disponiveis: ["pt", "en"], ler: async (l) => textos })` e depois `lingua.mudar(l)`.
- Não há línguas da direita para a esquerda: os menus não se viram ao contrário.

### Modais prontos

Usa-os em vez de escreveres os teus. Abrem por cima do jogo, funcionam em todos os estilos e param o jogo
(`pausar: false` para não parar).

```js
if (await ui.confirmar({ titulo: "Apagar o mundo?", texto: "Não há volta.", sim: "Apagar", nao: "Cancelar", perigo: true })) apagar();

const r = await ui.dialogo([                                    // conversa letra a letra
  { quem: "Guarda", texto: "Quem vem lá?" },
  { quem: "Guarda", texto: "Queres passar?", opcoes: [{ texto: "Quero", valor: "sim" }, { texto: "Não", valor: "nao" }] },
]);                                                              // valor da escolha, ou null

const mochila = ui.inventario({ itens: [{ nome: "Poção", icone: "coracao", quantidade: 3, descricao: "Cura." }],
  ao: (item, i) => usar(item) });                                // mochila.definir(itens)

ui.loja({ saldo: () => moedas, comprar: (artigo) => { moedas -= artigo.preco; },     // false recusa
  artigos: [{ nome: "Botas", preco: 80, icone: "saltar", descricao: "Salto duplo", unico: true }] });

ui.niveis({ total: 12, abertos: 4, estrelas: [3, 2, 1], ao: (n) => comecar(n) });
```

`icone` é um nome de `motor/ui/icones.js`. Em vez dele podes dar `html` (por exemplo `cubo(cor)`).

### HUD e avisos

```js
const pontos = ui.hud.contador({ icone: "moeda", valor: 0 });   pontos.definir(10);
const vidas = ui.hud.vidas({ max: 3 });                          vidas.definir(2);
const energia = ui.hud.barra({ cor: "#7fe3a0" });                energia.definir(0.4);
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
const blocos = ui.hud.itens([{ html: cubo("#68aa42"), titulo: "relva" }], { ao: (i) => ... });
ui.hud.dica([[["W", "A", "S", "D"], "andar"]]);                  // some sozinha; não aparece no toque
ui.hud.juntar(oMeuElemento, "cima-dir");                         // um minimapa, por exemplo
const obj = ui.hud.objetivos(["Encontra a chave"]);              obj.definir(0, true);
const chefe = ui.hud.chefe("Dragão");                            chefe.definir(0.5);
const total = ui.hud.pontos();                                   total.definir(4200);

ui.aviso("Gema!", { icone: "cristal" });
ui.anuncio("Nível 2", "Gruta");
```

Cantos: `cima-esq`, `cima`, `cima-dir`, `baixo-esq`, `baixo`, `baixo-dir`.

### Estilos

Escolhe um estilo para cada jogo. Não uses sempre o mesmo.

| `estilo` | Aspeto | Bom para |
|---|---|---|
| `limpo` (padrão) | só texto e uma barra de cor | quase tudo |
| `consola` | faixas em viés, letra estreita, menu em baixo | ação, corridas |
| `arcada` | painel lateral, cantos retos, letra de máquina | retro, blocos |
| `bolha` | desenho animado ao centro, contornos grossos | casual, telemóvel |
| `papel` | pergaminho ao centro, serifas | aventura, RPG, puzzles |
| `classico` | botões com relevo, painéis escuros | |

`ui.estilo = "papel"` muda o estilo com o jogo a correr. Para os veres todos: `exemplos/estilos`.
As letras dependem do sistema: no Android e no Linux o aspeto varia um pouco.

### Interface à medida

Os seis estilos servem quase tudo, mas podes fazer a tua interface de raiz. Tudo isto está em `motor/ui/personalizar.js`.

```js
// 1. Um estilo teu (aparece como os outros). «&» no início do seletor vira html[data-ui="neon"].
ui.registarEstilo("neon", {
  descricao: "néon sobre preto",
  variaveis: { destaque: "#ff2ea6", tinta: "#fff", fundo: "6, 4, 14", letra: "Orbitron, system-ui, sans-serif", raio: "2px" },
  css: `& .ui-botao { text-transform: uppercase; box-shadow: 0 0 14px var(--ui-destaque); }
        & .ui-ecra.titulo > .ui-caixa { margin: auto; text-align: center; }`,
});
ui.estilo = "neon";

// 2. Só cores, letra e raios (como o Theme do Godot): vale para qualquer estilo, já.
ui.tema({ destaque: "#ffcf4a", tinta: "#2a1c00", letra: "Georgia, serif", raio: "6px" });

// 3. Um ecrã teu, sem a caixa do motor. Mantém Esc a voltar, o jogo bloqueado e a pausa.
const mapa = document.createElement("canvas");
ui.livre({ nome: "mapa", elemento: mapa, pausar: true, aoSair: () => {} });

// 4. Peças de layout (Control do Godot): caixaH/caixaV (Box), grelha (Grid), painel (Panel), margem, espacador, rotulo, barra.
const vida = ui.barra(0.7, { cor: "#ff5c5c" });
ui.hud.juntar(ui.painel([ui.rotulo("Herói", { grande: true }), ui.caixaH([ui.rotulo("Vida", { fraco: true }), vida], { espaco: 8 })]), "cima-esq");
vida.definir(0.4);
```

As variáveis que um estilo ou tema mexe estão no topo de `motor/ui/css/base.css`. Para ver as classes que podes tocar,
lê `motor/ui/estilos/papel.css` como exemplo (com `motor_ler`, ou na pasta do motor). `ui.rotulo` mostra texto, nunca HTML. Usa `ui.botao`, `ui.deslizador` e `ui.campo`
dentro dos teus elementos para ter teclado e comando a funcionar.

### Módulos

| Ficheiro | O que é |
|---|---|
| `ui/index.js` | pilha de ecrãs e API |
| `ui/pecas.js`, `ui/hud.js`, `ui/avisos.js`, `ui/navegacao.js` | peças, HUD, avisos, teclado e comando |
| `ui/modais/` | um ficheiro por modal, com o seu CSS |
| `ui/css/` | base, igual para todos os estilos |
| `ui/estilos/` | um ficheiro por estilo; cada regra só vale para esse estilo |

Um modal teu: escreve uma função no teu jogo que chame `ui.abrir(...)`. Não precisas de mudar `motor/`.
Para os estilos o vestirem, usa as peças `ui.*` e as variáveis `--ui-cartao*` e `--ui-painel*` no teu CSS.
Depois de mudares `motor/ui/`, corre `node ferramentas/testar-ui.mjs` e `__exemplo.verificar()` em `exemplos/estilos`.

### Aspeto

As cores, o raio e a letra são variáveis CSS no topo de `motor/ui/css/base.css` (`--ui-destaque`,
`--ui-fundo`, ...). Muda-as no `<style>` do teu jogo, e não no motor, que é
o de todos os jogos. Os ícones estão em `motor/ui/icones.js` (`icone("jogar")`, `cubo(cor)`).

Os botões de toque aceitam os mesmos ícones:
`input.controlosTacteis({ botoes: [{ nome: "saltar", icone: "saltar" }] })`.

## 18. O que o motor não tem

Desenho em WebGPU (só as contas: `jogo.calculo()`), threads, PBR completo, raytracing verdadeiro dentro do jogo (o nível `raytrace` usa reflexos de ecrã e luz assada; ver a secção 21),
leitura direta de FBX/OBJ (converte com `blender_converter`), iOS.
A navegação 3D é em casas (`criarNavegacao`, nó `Navegacao`), não em malha. Uma `Multidao` salta, mas não sobe escadas (os `Inimigo` e quem usa `irAte()` sobem). O servidor com autoridade não tem contas nem salas persistentes.
No Android as barras de sistema escondem-se com `"fullscreen": true` no `app.json` (os jogos novos já o têm).

## 19. Modelos 3D com o Blender

O Blender (instalado neste PC) cria os modelos em modo de fundo, sem janela. O motor lê `.glb` e o MCP faz o resto:

| Ferramenta (MCP `oficina`) | Para quê |
|---|---|
| `blender_modelo { script, saida }` | corre um script Python, exporta o `.glb`, valida e desenha a pré-visualização |
| `blender_validar { ficheiro }` | abre um `.glb` ou `.gltf` que já tens e diz se o motor o lê bem |
| `blender_converter { ficheiro, saida }` | FBX, OBJ, STL, PLY, DAE ou USD → `.glb` |

Na linha de comandos: `node ferramentas/blender/blender.mjs modelo robo.py --saida recursos/robo.glb --previa robo.png`
(também `validar` e `converter`). Se o Blender não for achado, define a variável `BLENDER` com o caminho do `blender.exe`.

### O script

```python
from motor_blender import *            # já está no caminho; não precisas de exportar
azul = material("azul", (0.15, 0.45, 0.9), metal=0.2, rugosidade=0.5)        # cores 0..1, brilho com emissao=(r,g,b)
corpo = caixa("corpo", (0.5, 0.3, 0.6), pos=(0, 0, 0.8), mat=azul)           # medidas em metros, Z para cima
cabeca = esfera("cabeca", 0.17, pos=(0, 0, 1.3), mat=azul)
arm = esqueleto("esq", [("raiz", None, (0, 0, 0.5), (0, 0, 0.9)), ("cabeca", "raiz", (0, 0, 1.1), (0, 0, 1.4))])
rigido(arm, {"raiz": [corpo], "cabeca": [cabeca]}, "heroi")                  # cada peça segue o seu osso
animar(arm, "andar", 24, rotacoes={"cabeca": {0: (0, 0, 5), 12: (0, 0, -5), 24: (0, 0, 5)}})   # graus; um clip por nome
```

Peças: `caixa`, `cilindro`, `cone`, `esfera`, `malha` (vértices e faces à mão), `juntar`, `suavizar`, `material` (também `textura="x.png"`).
Esqueleto: `esqueleto`, `rigido`, `animar`. Exemplo completo: `exemplos/blender/robo.py` (robô com duas animações, já exportado em `robo.glb`).
No jogo (secção 7): `await recursos.carregar({ robo: "recursos/robo.glb" }); const robo = render.modelo(recursos.get("robo"), { sombra: true }); robo.tocar("andar");`.

### O que o motor lê bem (e o relatório avisa)

- Materiais: cor, brilho, emissão, transparência e uma textura de cor (PNG ou JPEG). Mapas de normais, de rugosidade e de metal: só com `render.modelo(gltf, { mapas: true })` (secção 7). O mapa de luz própria e as «shape keys» vêm sempre.
- Esqueleto com pele (até 4 ossos por vértice) e animações com o nome do clip. As «shape keys» também (secção 7, «Caras e formas de um modelo»).
- **Compressão suportada:** Draco (`KHR_draco_mesh_compression`), meshopt (`EXT_meshopt_compression`), quantização (`KHR_mesh_quantization`) e texturas KTX2/BasisU (`KHR_texture_basisu`) e WebP (`EXT_texture_webp`). Na exportação HTML, os `.glb` são comprimidos automaticamente com `EXT_meshopt_compression`.
- Peso: até cerca de 20 mil triângulos por malha e 64 ossos para telemóveis; texturas até 2048 px. O relatório avisa quando passas.
- Escala: 1 unidade = 1 metro. Aplica a escala (sem valores negativos). Dá um nome claro a cada material e a cada animação.
- Faz o modelo olhar para **-Y** no Blender (é a frente na pré-visualização «frente»): no motor passa a olhar para +Z, como o motor espera.

### Fluxo

1. Pergunta o aspeto e as medidas se o utilizador não os disse. 2. `blender_modelo` e **olha a pré-visualização** (vistas
`frente`, `lado`, `cima`, `3/4`, `tras`; `quadro` mostra uma pose da animação). 3. Corrige o script até o relatório não ter avisos.
4. Guarda o `.glb` em `recursos/` do jogo e carrega-o. 5. Compila e testa com `appbuilder_verificar`.
Para um modelo 2D a partir do 3D (sprites) usa a secção 9.

### Cabelo em fios (`.fios`)

Põe cabelo em fios verdadeiros numa pessoa `.glb`, com os nós de cabelo do Blender 5.3, e grava-o num ficheiro `.fios`.
A pessoa tem de ter o material da pele com o nome `pele__…`, e os ossos `head`, `neck_01`, `clavicle_l`… (as pessoas do
criador de personagens já vêm assim). O cabelo antigo do `.glb` não se apaga: o ficheiro diz quais os materiais a esconder.

```
node ferramentas/blender/penteado.mjs --lista
node ferramentas/blender/penteado.mjs Bea.glb --penteado cacheado -o Bea-cacheado.fios --fotos fotos
node ferramentas/blender/penteado.mjs Bea.glb --desenhar Bea-cacheado.fios --fotos fotos --vistas frente,cima
```

| Penteado | Como é | Fios × pontos | Tamanho |
|---|---|---|---|
| `liso` | comprido, com risca ao lado, a emoldurar a cara | 40 000 × 24 | 8 MB |
| `ondulado` | ondas largas até ao peito | 40 000 × 32 | 11 MB |
| `cacheado` | caracóis definidos, pelos ombros | 40 000 × 48 | 16 MB |
| `crespo` | caracol muito apertado, aparado em bola | 40 000 × 48 | 16 MB |
| `curto` | mais comprido em cima, deitado para o lado, a esbater nas orelhas | 70 000 × 12 | 8 MB |
| `rabo-de-cavalo` | puxado para trás e preso alto | 40 000 × 32 | 11 MB |
| `tranca` | puxado para trás, com uma trança de três pernas pelas costas | 40 000 × 88 | 29 MB |

| Opção | Para quê |
|---|---|
| `--cor` | um nome da lista ou `#rrggbb`. Sem ela, é a cor do cabelo que a pessoa já traz no `.glb` |
| `--comprimento` | em metros |
| `--testa` | a altura da testa (das sobrancelhas ao cabelo) em partes do nariz (das sobrancelhas à base dele). Sem ela: 0,72 numa mulher e 0,78 num homem. A partir de 1 parece uma testa grande |
| `--cantos` | 0 é uma linha redonda, 1 são entradas. Sem ela: 0 numa mulher e 0,35 num homem |
| `--franja` | `direita` ou `lado`. Só no `liso`, no `ondulado` e no `cacheado` |
| `--fios`, `--guias` | quantos fios se desenham, e quantas guias os mexem |
| `--semente` | a mesma semente dá o mesmo ficheiro, byte a byte |

Se a pessoa é homem ou mulher, a ferramenta lê-o no nome das texturas (`…_male_…`). Se não o achar, conta como mulher.

Um penteado novo é uma entrada em `ferramentas/blender/penteados/estilos.py`. Cada valor está explicado lá e em `montar.py`.
Cada penteado demora 15 a 45 segundos, e cada fotografia 10 a 25. As fotografias são do Blender (Cycles): provam a forma
do cabelo, mas não mostram como ele fica no jogo.

**O ficheiro (versão 1), em little-endian:** `FIOS` em ASCII; uint32 versão; uint32 tamanho do JSON, múltiplo de 4; o JSON;
as listas, cada uma a começar num múltiplo de 4. Em Node lê-se com `lerFios(caminho)`, de `ferramentas/blender/ler-fios.mjs`.

| Lista | Tipo | Tamanho | O quê |
|---|---|---|---|
| `posicoes` | uint16 | fios × pontos × 4 | x, y, z dentro da `caixa` do JSON (0 a 65535); o 4.º é livre |
| `guias` | float32 | guias × pontosDaGuia × 3 | fios lisos, em repouso: é neles que se faz a física |
| `quais` | uint16 | fios × 4 | as 3 guias mais próximas da raiz, e 0 |
| `pesos` | uint8 | fios × 4 | o peso de cada uma (soma 255), e um número ao acaso para variar o tom |

- O JSON traz `modelo`, `osso`, `fios`, `pontos`, `guias`, `pontosDaGuia`, `caixa`, `grossura`, `cor` (linear), `fisica`
  (`rigidez`, `caracol`, `peso`, `aberto`), `choque` (cápsulas presas aos ossos), `esconder` e `listas` (`onde` e `bytes`).
- Metros, +Y para cima, na pose de repouso da malha. O ponto 0 é a raiz. Os pontos estão a distâncias iguais.
- Os fios estão baralhados: os primeiros N são uma amostra igual da cabeça toda. É assim que se desenham menos ao longe.

**Limites:** o elástico da trança e do rabo de cavalo não se vê (só o cabelo apertado). A trança tem de ter muitos pontos, e é
o ficheiro maior. Os braços abertos da pose de repouso seguram algum cabelo comprido em cima dos ombros.

**Prova:** `node testes/testar-penteados.mjs <pasta com .fios>`: raízes na pele, nada dentro da cabeça nem à frente dos olhos,
testa mais pequena do que o nariz, distâncias iguais, pernas da trança cruzadas, guias, ossos e a mesma semente.

## 20. Áudio 3D e acústica da sala (`motor/audio3d/`, opcional)

O som do jogo muda com o sítio: eco e reverberação numa caverna, som abafado atrás de uma parede, e som 3D em
auscultadores (a fonte soa à esquerda, à direita, à frente ou atrás). Vem do **Acoustic Engine** (C++ compilado
para WebAssembly, ~100 KB). O WebAssembly só **calcula** (direção, parede no caminho, resposta da sala). O som passa
pelos nós normais do Web Audio, por isso não há AudioWorklet nem threads e o jogo não trava.

**É opcional.** Um jogo só leva o módulo (~290 KB) se o pedires: `motor_novo` com `audio3d: true`, ou
`motor_atualizar` com `audio3d: true` num jogo que já existe. Se o teu código importa `./motor/audio3d/…`, vai sozinho.
Na linha de comandos: `node ferramentas/motor.mjs novo <pasta> --3d --audio3d` ou `... atualizar <pasta> --audio3d`.
Exemplo completo: `exemplos/caverna-audio`.

```js
import { criarAcustica } from "./motor/audio3d/index.js";
const ac = await criarAcustica(jogo.som);                  // opções: ver abaixo
ac.material("caverna", [0.07, 0.08, 0.1, 0.12, 0.14, 0.16, 0.18]);   // opcional: material teu (absorção em 7 bandas, 0..1)
ac.caixa([0, 4, -34.5], [26, 8, 1], "rocha");               // centro, tamanho (largura, altura, profundidade), material
ac.caixa([0, 1.75, 5], [10, 3.5, 0.5], "betao");            // um muro
ac.fecharCena();                                            // depois de pôr toda a geometria
const sino = await ac.fonte({ buffer: som1, posicao: [0, 1.6, 10], ciclo: true });
await ac.preparar();                                        // calcula já a sala de onde começas
jogo.atualizar = (dt) => {
  ac.ouvinte(render.camara.pos, [fx, fy, fz]);              // todos os fotogramas: posição e para onde olhas
  sino.posicao[0] += dt;                                    // mexe as fontes à vontade
  ac.atualizar(dt);                                         // fontes, parede e, se preciso, mais uma fatia da sala
};
```

- **Unidades e eixos:** metros, +Y para cima. `frente` é o vetor para onde o ouvinte olha (qualquer tamanho). Com a frente em −Z, +X fica à direita.
- **Materiais já feitos:** `betao`, `madeira`, `vidro`, `alcatifa`, `pladur`, `rocha`, `cortina`, `terra`. Absorve mais = reverberação mais curta.
- **Geometria:** `caixa(centro, tamanho, material)` e `malha(posicoes, indices, material, matriz)`. Põe só o que se ouve: paredes, chão, tetos e
  grandes obstáculos (dezenas a poucas centenas de triângulos chegam). Não precisa de ser a malha de desenho.
- **Fonte:** `ac.fonte({ buffer | dados | no, posicao, volume, ciclo, velocidade, alcance, distanciaRef, doppler, abafar })`.
  `buffer` é um AudioBuffer (ou `dados`: os bytes de um ficheiro de som). `no` aceita qualquer AudioNode. Devolve um objeto com `posicao`,
  `parar()`, `ocluida` (0 livre a 1 tapada) e `distancia`. Som mono soa melhor; estéreo é misturado em mono. `doppler: 0` desliga o efeito Doppler, `abafar: false` a parede.
- **Opções de `criarAcustica`:** `raios` (6000: mais raios, eco mais fiel e cálculo mais lento), `ressaltos` (40), `distanciaSala` (4 m: a sala recalcula-se quando o ouvinte anda isto),
  `duracaoMax` (3 s), `reverb` (1), `orcamentoMs` (2: tempo máximo por fotograma gasto a calcular a sala), `abafamento` (`{ corte: 600, ganho: 0.35 }`).
- `ac.reverb = 0` desliga a reverberação (`1` volta a ligá-la). `ac.recalcular()` pede nova sala (por exemplo depois de abrir uma porta; muda a geometria com `limparCena`/`caixa`/`fecharCena`).
- `ac.estatisticas`: `rt60`, `ecos`, `salaAberta`, `msPorFotograma`, `msUltimaSala`, `calculandoSala`, para o HUD e para testes.

### O que ouves, e como funciona

| Efeito | Como é feito |
|---|---|
| **Som 3D** (auscultadores) | A direção da fonte escolhe uma resposta da cabeça (base MIT KEMAR, 368 direções). O ouvido mais perto ouve mais alto e mais cedo. |
| **Eco e reverberação** | Lançam-se raios a partir do ouvinte. O volume da sala, o tempo de reverberação (RT60, fórmula de Eyring) e os primeiros ecos saem daí. Fica uma resposta que o `ConvolverNode` aplica a todas as fontes. |
| **Espaço aberto** | Se a maior parte dos raios foge (campo aberto, ao lado da entrada de uma gruta), não há reverberação. |
| **Parede no caminho** | 5 raios entre a fonte e o ouvinte. Quanto mais tapada, mais baixa e mais abafada (passa-baixo). |
| **Doppler** | A velocidade com que a fonte se aproxima muda a velocidade de reprodução. |

A reverberação é **do sítio do ouvinte** (como no Steam Audio): é igual para todas as fontes e recalcula-se quando o ouvinte anda `distanciaSala`
metros ou a geometria muda. O cálculo é feito em fatias de ~2 ms por fotograma; o resultado entra com uma mistura de ~0,5 s. Medido no PC, com 6000 a 7000 raios:
0,01 a 0,1 ms por fotograma em regime normal; ~50 ms de cálculo numa sala aberta e ~400 ms numa gruta, repartidos por vários fotogramas (nesse tempo o jogo gasta até ~6 ms por fotograma).

### Limites (diz isto ao utilizador)

- O abafar atrás de paredes é uma **aproximação** (raios retos, sem difração): não há som a contornar uma esquina, só uma transição suave quando a linha deixa de bater na parede.
- A reverberação não é por fonte: uma fonte longe, do outro lado de uma parede, também leva a reverberação do ouvinte.
- A reverberação vem de estatísticas dos raios (volume, RT60), não de uma medição do eco da sala. Salas muito estranhas podem dar valores aproximados.
- O som 3D só tem o efeito completo em **auscultadores**. Em colunas, o efeito de esquerda e direita fica muito reduzido.
- Em aparelhos fracos há um soluço de uma vez, quando uma sala nova entra. No emulador Android (lento) o cálculo de uma gruta levou ~750 ms e houve fotogramas de ~20 ms;
  o arranque do exemplo levou ~6 s. Para telemóveis fracos usa menos raios e reverberação mais curta: `criarAcustica(som, { raios: 3000, duracaoMax: 2 })`.
- Precisa de Web Audio e WebAssembly. Foi testado no Windows e no emulador Android (AppBuilder, sem erros); no Linux e em telemóveis reais ainda não. O som só começa depois do primeiro toque ou tecla (como todo o som).
- Para refazer o WebAssembly: ver `motor/audio3d/LEIA-ME.md`.

## 21. Qualidade gráfica, carregar aos poucos, água e Light Render (só 3D)

O método por detrás destas peças (o que simular, o que fingir, orçamentos, como medir) está em
[METODOLOGIA.md](METODOLOGIA.md). Lê-o antes de desenhar um jogo com muitos efeitos.
Exemplo completo: `exemplos/qualidade`.

### 21.1 Níveis de qualidade

```js
render.qualidade = "normal";   // "baixa" | "normal" | "alta" | "raytrace" (= "ultra") | "auto"
```

| Nível | O que muda |
|---|---|
| `baixa` | 1 leitura de sombra (bordas duras), focos com mapa de 512. Sem pós-processamento. |
| `normal` | O aspeto de sempre do motor (é o padrão). |
| `alta` | HDR, curva de cor ACES, reflexos de luz GGX, sombras suaves, oclusão ambiente, brilho à volta das luzes, vinheta. |
| `raytrace` | Tudo de `alta`, mais reflexos traçados no ecrã nos materiais lisos (`brilho` alto) e sombras de maior resolução. |
| `auto` | Começa em «normal» e desce ou sobe conforme os fotogramas por segundo. Vai até «alta»; num ecrã de toque não passa de «normal». |

- O menu `ui.definicoes()` de um jogo 3D já mostra a escolha «Gráficos» ao jogador e guarda-a.
- A escolha do jogador ganha sempre à do nó `Ambiente` de cada cena. Num menu teu: `render.qualidadeDoJogador = "baixa"` (`null` volta à da cena).
- «Gráficos ao pormenor» (dentro das definições, ou `ui.graficos()`): o jogador muda sombras, detalhe ao longe, reflexos, sombras nos cantos, brilho e vinheta. Fica guardado.
- O teu jogo junta opções a esse ecrã: `ui.graficosExtra = () => [ui.interruptor("Chuva", { valor, ao })]`. `ui.aoReporGraficos = () => {}` corre quando o jogador carrega em «Repor».
- Para ferramentas (não para jogos): `render.modo = "textura" | "solido" | "arame"` desenha sem sombras, névoa, luzes da cena nem acabamento; `null` volta ao normal. `solido` e `arame` não correm o `superficie` nem o `fragmento` dos materiais, mas correm o `vertice`. Um material com `ferramenta: true` fica sempre igual. Se fizeres partículas com um material teu, dá-lhe `particulas: true`: assim o interruptor «Partículas» do editor também as tira. `render.acabamento = false` tira o HDR e o efeito de ecrã.
- No código: `render.ajustes = { sombras: 4096, reflexos: false, detalhe: 1.5 }` fica por cima do nível. Chaves: `sombras` (1024 a 8192), `oclusao`, `halo`, `reflexos`, `vinheta`, `detalhe`. `{}` volta ao nível puro.
- **`baixa` e `normal` também desenham menos.** Cada valor afina-se em `render.ajustes`, com o nome da coluna:

| Nível | `detalhe` (distância dos níveis de detalhe) | `minPixeis` | `ervaDistancia` | `ervaDensidade` | `alcanceSombra` | `areaSombra` |
|---|---|---|---|---|---|---|
| `baixa` | 0,35 | 6 | 0,45 | 0,35 | 0,35 | 0,35 |
| `normal` | 0,75 | 3 | 0,75 | 0,7 | 0,75 | 1 |
| `alta` | 1 | 0 | 1 | 1 | 1 | 1 |

  - `minPixeis`: uma peça com menos píxeis de largura do que isto não se desenha. A 720 de altura, uma bola de 1 m de largura some-se a cerca de 100 m em `baixa` e de 200 m em `normal`. `0` nunca corta.
  - `areaSombra`: a parte de `render.sol.area` que tem sombra.
- `auto` compara com o limite de imagens, até 60. Acima de 60 nunca baixa a qualidade. Se o atraso é do processador, encurta primeiro as distâncias do detalhe.
- Ajustes finos (nos níveis `alta` e `raytrace`): `render.cinema = { exposicao: 1, halo: 0.5, oclusao: 1, reflexos: 1, vinheta: 0.25 }`. A saturação, o contraste e a temperatura também vão aqui e contam em todos os níveis (secção 21.6.4).
- `raytrace` no jogo **não** é ray tracing completo. Os reflexos só mostram o que já está no ecrã. O que está fora do ecrã ou tapado não aparece refletido.
- Um material reflete quando o `brilho` é alto (perto de 1). Com `brilho` baixo não reflete.
- Para o efeito se ver, usa `emissivo` alto nas lâmpadas e um chão com `brilho` 0.6 a 0.8.

### 21.2 Luz assada (sondas)

Uma grelha de pontos guarda a luz indireta (a que ressalta nas paredes), calculada antes pelo Light Render.
No jogo custa quase nada e funciona em qualquer nível.

```js
await render.carregarSondas("recursos/luz.sondas.json");
render.tirarSondas();
```

1. Grava a cena só com o que não se mexe: `criarGravador(render, { soParado: true })`, `capturar()`, `descarregar("parado.json")`.
2. Assa: `lightrender sondas parado.json -o recursos/luz.sondas.json --passo 2 --amostras 512`.
3. Volta a assar quando mudares paredes, luzes ou o sol.

`--passo` é a distância em metros entre pontos. Menor dá mais detalhe e um ficheiro maior.

### 21.2.1 Sondas de reflexo: o que brilha mostra a sala onde está

Sem isto, um metal reflete só o céu e o chão, mesmo dentro de uma casa. O nó `SondaDeReflexo` tira uma imagem do que está à volta e mostra-a no que brilha dentro da caixa dele.

1. Junta uma `SondaDeReflexo` no meio da sala.
2. Põe `tamanho` igual ao da sala. As paredes da caixa têm de ficar em cima das paredes.
3. Põe `brilho` alto no chão, ou `metal` nas peças. Quanto menor o `brilho`, mais desfocado o reflexo.

| Propriedade | Para que serve |
|---|---|
| `tamanho`, `margem` | A caixa, e os metros para fora dela em que o reflexo se desvanece. |
| `ponto` | De onde se tira a imagem, a contar do nó. |
| `paredes` | O reflexo bate nas paredes da caixa e fica no sítio certo. Desliga-o ao ar livre. |
| `forca`, `longe` | Quanto reflete, e até onde a imagem vê. |
| `nitidez` | O lado da imagem: 128 a 1024. Vale o maior de todas as sondas da cena. |
| `viva` | Mostra o que se mexe. Desenha a cena mais uma vez em cada fotograma. |

- Até 8 por cena. Onde duas se cruzam, ganha a mais pequena.
- Parada, só gasta ao abrir a cena: tira a imagem uma vez, e outra 45 fotogramas depois, quando já chegou tudo.
- Se abrires uma porta ou acenderes uma luz, chama `no.refazer()`. A imagem nova chega em 6 fotogramas.
- Funciona em todos os níveis de qualidade. Em «ultra», os reflexos de ecrã ficam por cima.
- Não mostra personagens transparentes, partículas, fumo nem líquidos. Os objetos com níveis de detalhe aparecem com o nível que têm para a câmara do jogo.
- No código: `render.arredores.juntar({ ... })` (`motor/r3d/arredores.js`).
- Prova: `node testes/testar-sondas-reflexo.mjs`.

### 21.2.2 Decalques: imagens coladas ao chão e às paredes

O nó `Decalque` cola uma imagem às superfícies que apanha dentro da caixa dele: buracos de bala, sangue, cartazes, setas, manchas. Segue a forma do que está por baixo.

- O lado de cima do nó (+Y) aponta para fora da superfície. Para uma parede, roda-o 90° em X.
- `tamanho` é largura, grossura e altura. `inclinacao` diz até onde se dobra nas arestas.
- `soNoPai`: cola-se só ao nó de cima e vai com ele. Usa-o em portas e caixas que se mexem.
- `dura`: segundos até desaparecer. 0 fica para sempre.
- Aceita `textura`, `normais`, `rugosidade`, `metal`, `brilho`, `emissivo` e `alfa`, como um material.

Um buraco de bala onde o raio bateu:

```js
// static precarregar = ["recursos/buraco.png"];   no guião, para a imagem já lá estar
const tiro = this.jogo.fisica.raio(olho, frente, 100); // frente com comprimento 1
const ponto = olho.map((metros, eixo) => metros + frente[eixo] * tiro.distancia);
const buraco = new Decalque("Buraco", { textura: "recursos/buraco.png", tamanho: [0.2, 0.2, 0.2], dura: 20 });
buraco.encostar(ponto, tiro.normal, Math.random() * 360);
this.no.arvore.cena.juntar(buraco);
```

- A imagem tem de estar já carregada: usa-a nalgum nó da cena, ou põe-na em `static precarregar` do guião.
- Colar custa uma vez. Um decalque que se mexe todos os fotogramas volta a cortar os triângulos: serve para um ou dois, não para cem.
- Não se cola a personagens com ossos, a transparentes nem a materiais com `vertice()`.
- Se o que está por baixo mudou, chama `no.colar()`.
- Prova: `node testes/testar-decalques.mjs`.

### 21.2.3 Sprites: imagens 2D dentro da cena 3D

O nó `Sprite` é um retângulo com uma imagem, iluminado pelas luzes da cena. Com um mapa de normais, a luz dá-lhe volume.

- `textura` e `normais` (verde para cima, como no glTF). `forcaNormais`: 1 é como está no mapa.
- `tamanho` é largura e altura em metros. Um 0 tira-se do outro. `pixeisPorMetro` maior que 0 manda no tamanho.
- `apoio`: o ponto da imagem que fica na posição do nó. `[0.5, 0.5]` é o meio, `[0.5, 1]` são os pés.
- `orientacao`: `fixo` usa a rotação do nó, `camara` fica sempre de frente, `emPe` só roda à volta de Y.
- `espelharH` e `espelharV`: o mapa de normais fica certo sozinho. A luz da esquerda ilumina o lado que se vê à esquerda.
- `colunas`, `linhas`, `quadro`: uma folha de quadros, contada da esquerda para a direita e de cima para baixo.
- `animacoes`: `{ "andar": { "primeiro": 0, "quadros": 8, "fps": 10, "repetir": true } }`. `animacao` é a que toca ao começar.
- `pixelArt`, `comLuz`, `cor`, `alfa`, `emissivo`, `corte` (recorte de alfa), `duplaFace`, `sombra`.

```js
const boneco = this.no.obter("Boneco");
boneco.tocar("andar"); // parar() fica no quadro onde está
boneco.sinal("acabou").ligar((nome) => boneco.tocar("parado")); // só as que não repetem acabam
boneco.espelharH = velocidade < 0;
```

Mapa de normais a partir da imagem (altura pelo contorno e pela luminosidade):

```
node motores/GameEngine/ferramentas/sprites/normais.mjs recursos/heroi.png --raio 12 --forca 4 --colunas 8 --linhas 2
```

Grava `heroi_normais.png`. `--contorno` vai de 0 (só o claro sobe) a 1 (só o contorno). Olha para o resultado no jogo.

Limites:

- Sprites com a mesma imagem, o mesmo aspeto e o mesmo quadro saem numa só chamada. Cada quadro diferente à vista é mais uma.
- Com o ecrã dividido, `camara` e `emPe` viram-se para a primeira câmara.
- A sombra é a do retângulo como está: um sprite virado à câmara pode ficar de lado para o sol.
- `alfa` menor que 1, ou `corte` a 0, mistura com o fundo: não faz sombra, e ordena-se pela distância à câmara (usa `ordem` para desempatar).
- Numa folha vista de longe, um quadro pode apanhar um pouco de cor do vizinho. Deixa margem vazia em cada quadro.
- Depois de um salto brusco da câmara, um sprite que estava muito fora de vista pode acertar um fotograma atrasado.
- Não serve para interface: para isso usa o nó `Imagem`.
- Prova: `node testes/testar-sprites.mjs`.

### 21.2.4 Mapa de luz: iluminar a cena com uma fotografia (`.hdr`)

Uma fotografia a 360 graus, em `.hdr`, dá a luz geral da cena e aparece refletida no que brilha: olhos, cabelo, couro, metal. Sem ela, o que não apanha sol fica de uma cor só. É por opção: um jogo que não a use não gasta nada.

Numa cena, no nó `Ambiente`, grupo «Luz ambiente»:

| Propriedade | Para que serve |
|---|---|
| `mapaDeLuz` | O ficheiro `.hdr`, em `recursos/`. Fica no lugar das cores `luzCeu` e `luzChao`. |
| `forcaDoMapa` | Quanta luz dá. Cada mapa tem a sua: um estúdio pede 0,25; uma rua, 1. |
| `rodarMapa` | Graus à volta do eixo de cima. Muda o lado de onde vem a luz. |
| `mapaNoCeu` | Mostra-o também atrás da cena, no lugar do céu. |

No código:

```js
const mapa = await render.carregarAmbiente("recursos/estudio.hdr");
render.ambiente = { mapa, intensidade: 0.25, rodar: 90 };
render.ambiente = { ceu: "#8899bb", chao: "#443322" };   // volta às duas cores
// se já o leste com os outros recursos: render.prepararAmbiente(recursos.get("estudio"))
```

- Há três mapas grátis em `exemplos/ambientes/` (estúdio, rua, interior). Há mais em polyhaven.com: escolhe HDR, 1K. O formato `.exr` não serve.
- Com `rodar: 0`, o meio da fotografia fica em frente (`-Z`) e a direita dela em `+X`.
- O mapa não faz sombras. Para dar volume a uma cara, junta-lhe um `Sol` ou um foco com sombra.
- Se o mapa já tiver o sol, baixa a intensidade do nó `Sol`, ou a luz dele conta duas vezes.
- Dentro da caixa de uma `SondaDeReflexo` manda a sonda; fora dela, o mapa. Com luz assada, a luz baça vem dela e o reflexo vem do mapa.
- Na qualidade `baixa` fica só a luz, sem o reflexo nítido.
- A água, o fumo e as partículas recebem a luz do mapa, mas não o mostram refletido.
- Para o mostrar como céu usa um mapa de 2K ou mais: um de 1K fica desfocado.
- `mapa.libertar()` devolve a textura à placa (cerca de 3 MB num mapa de 1K). No nó `Ambiente` isso é sozinho.
- Prova: `node testes/testar-ambiente-hdr.mjs`.

### 21.3 Carregar aos poucos

O jogo abre cedo com o essencial. O resto entra em fatias de poucos milissegundos por fotograma.

```js
import { criarProgressivo } from "./motor/extras/index.js";
const fila = criarProgressivo({ orcamentoMs: 6, aoAvancar: (p, nome) => mostrarBarra(p) });
fila.juntar("chão", () => construirChao(), { prioridade: 10 });            // maior = primeiro
fila.juntar("floresta", function* () { for (const a of lista) { plantar(a); yield; } }, { prioridade: 2 });
fila.juntar("robô", async () => { await jogo.recursos.carregar({ r: "recursos/robot.glb" }); }, { prioridade: 2 });
await fila.essencial(5);   // resolve quando acaba tudo o que tem prioridade 5 ou mais
jogo.iniciar();
await fila.tudo();         // opcional
fila.progresso;            // 0 a 1
```

- Uma tarefa longa tem de ser uma `function*` com `yield` entre passos. Uma função normal corre de uma só vez.
- O código depois de `essencial` não pode assumir que o resto já existe: testa antes de usar (`cascata?.atualizar(dt)`).
- Uma tarefa que falha para a fila e rejeita a espera.

### 21.3.1 Mundo grande em bocados (nó `Bocados`)

Só existe o que está perto. O motor carrega e larga quadrados à volta da câmara; o que está em cada um é do jogo.

O bocado `(x, z)` vai de `x × lado` até `(x + 1) × lado`, e o mesmo em Z, a partir do nó. Enche-se de duas maneiras,
juntas ou não:

1. **Cenas feitas à mão.** Em «Nome das cenas» põe `cenas/mundo/{x}_{z}.cena.json`. A origem de cada cena é o canto do
   bocado: o conteúdo fica entre 0 e `lado`. «Cena por omissão» serve os que não têm ficheiro.
2. **Por código.** O guião do próprio nó tem `encherBocado(x, z, no, guardado)`. O que juntar a `no` vai-se com ele.

```js
// guioes/mundo.js, no nó Bocados
import { Guiao, Malha } from "../motor/cena/index.js";
export default class extends Guiao {
  encherBocado(x, z, no, guardado) {
    no.juntar(new Malha("Chao", { pos: [16, -0.5, 16], tamanho: [32, 1, 32], colisao: "fixa" }));
    no.abertos = guardado?.abertos ?? [];
  }
  guardarBocado(x, z, no) {
    return { abertos: no.abertos }; // chamado antes de o bocado ser largado
  }
}
```

- `perto`: carrega até esta distância (no chão, à borda do bocado). `folga`: só larga a `perto + folga`.
- `seguir`: um nó (o jogador). Vazio: a câmara. Com o ecrã dividido, escolhe um nó.
- `aoMesmoTempo`: quantos se leem de uma vez. Monta-se um por fotograma, o mais próximo primeiro.
- `encherBocado` pode ser `async`. Depois de cada `await`, vê `if (no.libertado) return;`.
- No jogo: `bocadoPronto(x, z, no)`, `bocadoLargado(x, z)`, `estaCarregado(ponto)`, `obterBocado(x, z)`,
  `bocadoEm(ponto)`, `contagem`, `maiorMs` (o bocado que mais demorou a montar).
- Começo do jogo: o jogo só arranca com o que está à volta. Teletransporte:
  `await mundo.carregarAVolta(ponto); jogador.porEm(...ponto);`.
- Fronteira escondida: no `Ambiente`, liga a névoa com «longe» um pouco menor que `perto`.
- **Cenas que não existem.** O navegador escreve um erro 404 na consola por cada uma, mesmo com cena por omissão.
  Para não haver nenhum, escreve em «Têm cena própria» os que têm ficheiro: `0_0 1_0 -1_2`.

**Gravar o jogo.** O motor não grava os nós de um bocado. Largado o bocado, o que lá mudou perde-se, a não ser que
`guardarBocado` o devolva. O devolvido fica em `mundo.guardados` e volta em `encherBocado` (com `guardado`; numa cena
feita à mão, `encherBocado` corre depois de ela entrar). Para o disco:

```js
dados.escrever("mundo", this.no.recolher());        // no guião do nó; pergunta também aos carregados
this.no.guardados = dados.ler("mundo", {});          // no pronto() do guião do nó, antes de carregar
```

**Limites.**

- Um corpo que sai do seu bocado continua a ser dele: desaparece quando esse bocado for largado. O jogador, os
  inimigos que passam de um lado para o outro e o que se leva na mão ficam fora do nó `Bocados`.
- Se a câmara for mais depressa do que o carregamento, há buracos por um instante. Antes de pôr lá um corpo,
  vê `estaCarregado(ponto)`.
- **Navegação.** O nó `Navegacao` lê o mundo uma vez. Ou pões uma `Navegacao` dentro de cada cena de bocado (os
  caminhos não passam de um bocado para o outro), ou uma grande fora e chamas `refazer()` em `bocadoPronto`
  (lê tudo outra vez, e enquanto lê não há mapa).
- O bocado monta-se de uma vez. Um bocado com 400 malhas com colisão levou 11 ms num PC: faz bocados mais pequenos
  se isso for muito.
- Os ficheiros lidos (imagens, modelos, cenas) ficam na memória do processador. Da placa saem.
- Os bocados são sempre quadrados alinhados com o mundo: a rotação e a escala do nó não contam.
- No editor não carrega sozinho. Com o nó escolhido vês a grelha; «Ver no editor» mostra os bocados à volta do nó.

Prova: `node testes/testar-bocados.mjs <pasta das fotos, ou ->`.

### 21.4 Cascata e água sem simular fluidos

```js
import { criarCascata, materialAgua, Particulas3D } from "./motor/extras/index.js";
const salpicos = new Particulas3D(render, { max: 220, emissivo: 0.35 });
const cascata = criarCascata(render, { pos: [0, 0, -5], rot: 0, largura: 3, altura: 6, avanco: 1.2, po: salpicos });
render.criar(render.malha.plano(6, 4), materialAgua(render, { correnteza: [0.3, 0.1] }), { pos: [0, 0.05, -2], sombra: false });
// em atualizar: salpicos.atualizar(dt);   em desenhar: cascata.atualizar(dt); salpicos.desenhar();
```

A cascata é uma malha parada. As camadas entram uma a uma (cor a escorrer, fios de água, espuma, relevo e cintilação).
Em qualidade `baixa` não há relevo e há menos salpicos. Não há física nem colisão com a água.

### 21.5 Light Render: ray tracing verdadeiro (imagens, vídeos e luz assada)

Programa à parte, em Rust, que usa a placa gráfica (Vulkan ou DirectX 12). Não corre dentro do jogo.
Código em `lightrender/`. Para compilar: `cargo build --release` nessa pasta (o executável fica em `target/release/`).

```js
import { criarGravador } from "./motor/extras/index.js";
const g = criarGravador(render, { fps: 30, largura: 1920, altura: 1080 });
// em jogo.desenhar, um por fotograma do vídeo:  g.capturar();
g.descarregar("cena.json");
```

```
lightrender render cena.json -o imagem.png --amostras 256
lightrender render cena.json -o video.mp4 --amostras 64        (precisa do ffmpeg)
lightrender sondas parado.json -o luz.sondas.json --passo 2
lightrender render modelo.glb -o foto.png                      (também abre .glb, .gltf e .obj)
```

Opções: `--largura --altura --amostras --ressaltos --exposicao --brilho --tom --abertura --foco
--desfoque-movimento --nevoa --fotograma --sem-limpeza --limite`.

- Os materiais com shaders teus (a cascata, por exemplo) vão só com a cor, a textura e o brilho. No vídeo ficam lisos.
- As partículas vão como objetos que brilham.
- Cada fotograma de um personagem animado leva a sua própria malha. Vídeos longos geram ficheiros grandes: grava por partes.

### 21.6 Efeitos de material e de ar

Só pesam em quem os usa: cada técnica entra apenas no shader do material que a pede.

| Onde | O que faz |
|---|---|
| `material({ ruido: 0.4, escalaRuido: 1 })` | Grão procedural na cor e na luz. Não precisa de textura nem de UV. |
| `material({ translucido: 0.6 })` | A luz do sol atravessa folhas, pétalas e panos finos. |
| `material({ contorno: 0.6, corContorno })` | Luz na borda do objeto. Destaca o que se pode apanhar. |
| `material({ espelho: true })` com `render.agua = { nivel: 0, espelho: true }` | Reflexo verdadeiro na água, a meia resolução. Só em `alta` e `ultra`. |
| `render.agua = { nivel: 0, causticas: 1 }` | Rede de luz no fundo da água. |
| `render.ar = { cor, densidade: 0.03, base: 0, altura: 4 }` | Névoa rasteira: enche os vales. |
| `render.ar = { cor, raios: 1 }` | Raios de sol. Só em `alta` e `ultra`. |

- Raios de sol: ao ar livre usa 0,5 a 1. Numa sala com frestas usa 3 a 8. Veem-se quando a câmara olha para o lado do sol.
- Ao ar livre com força alta o céu fica branco. Isso é a poeira ao sol, não é um erro.
- Nos nós, estas opções estão em `Malha`, `Terreno`, `Dispersao`, `Agua` e `Ambiente`.

### 21.6.0 Pessoas realistas: a pele

Para grandes planos e vídeos com pessoas. Vem desligado: só gasta quem o pede. Na qualidade `baixa` não conta.

```js
render.modelo(gltf, { realista: true });                          // pele: os materiais «pele__…»
render.modelo(gltf, { realista: { Cara: "pele", pele__Luva: "nenhum" } }); // ou diz-se à mão
render.material({ tipo: "pele", textura, espessura: 3 });                      // num material solto
```

- `realista` liga também `mapas` (o relevo, a rugosidade e o metal do ficheiro). Na `baixa` fica só isso.
- Num nó `Modelo`: liga «Realista» (`realista`). Outros nomes de pele vão em `materiaisDePele`, separados por vírgulas.
- Numa `Malha` ou num `.material.json`: `"pessoa": "pele"`.
- A passagem da luz para a sombra fica mais larga e vermelha, com o sol, os pontos e os focos. A luz total é a mesma.
- Contra a luz, orelhas e narinas acendem. O motor vê no mapa de sombra quanto corpo há até à luz.
  - Precisa de sombra fina: `area` do sol pequena (3 a 10 m à volta da pessoa). Com pontos de mais de 1,5 cm no mapa, apaga-se.
  - Uma lâmpada sem sombra só atravessa a pele se deres a `espessura`.
- Opções do material: `passagem` (0,2), `atravessa` (1; 0 desliga), `corPorBaixo`, `espessura` em milímetros e
  `mapaEspessura` (lê o verde: branco é a `espessura` toda, preto é muito fino).
- Falta: o desfoque da luz da pele no ecrã. Os poros e o relevo vêm dos mapas do modelo.
- Prova: `node testes/testar-pessoas.mjs` e `node testes/ensaio-pessoas.mjs <pasta> <nome> '{"modelo":{"realista":true}}'`.

### 21.6.0.1 Recorte suave: cabelo, folhas e redes

Uma imagem recortada (`corte`) tem bordas aos degraus, e ao longe os fios finos desaparecem. O recorte suave resolve
os dois. Vem desligado. Na qualidade `baixa` a borda é a de sempre.

```js
render.modelo(gltf, { realista: true });                     // nos materiais recortados (alphaMode MASK) do ficheiro
render.material({ textura, corte: 0.5, recorteSuave: true }); // num material solto
```

- Num nó `Malha` ou num `.material.json`: «Recorte suave» (`recorteSuave`), junto de «Recortar pela imagem».
- Com anti-serrilhado, a borda reparte-se pelas amostras do píxel. Sem ele, por um grão fino preso à imagem.
- Os níveis pequenos da textura ficam com a mesma área coberta. A imagem ocupa memória à parte da que não tem isto.
- Limites: não funciona com `transparente`; carregar a textura leva mais uns milésimos de segundo (uns 20 em 2048×2048).
- Prova: `node testes/testar-pessoas.mjs - fios` (e `folha`, `sombra`).

### 21.6.0.2 A luz no cabelo

`realista: true` também trata os materiais «hair__…» como cabelo: dois brilhos em faixa, atravessados ao fio (um
branco, perto da raiz, e um com a cor do cabelo, mais perto da ponta), luz que passa por entre os fios contra o sol e
camadas de dentro mais escuras. Na qualidade `baixa` não conta.

```js
render.modelo(gltf, { realista: { Franja: "cabelo" } });    // outro nome, dito à mão
render.material({ tipo: "cabelo", textura, corte: 0.5, recorteSuave: true, larguraDoBrilho: 0.35 });
```

- Num nó `Modelo`: «Realista», e outros nomes em `materiaisDeCabelo`. Numa `Malha` ou num `.material.json`:
  `"pessoa": "cabelo"`.
- Opções do material: `larguraDoBrilho` (0,35; 0,1 é molhado, 0,6 é baço), `forcaDoBrilho` (0,5), `contraLuz` (0,2) e
  `fio`. O `brilho` do material e a rugosidade do ficheiro não contam.
- A direção do fio descobre-se nos fios pintados na imagem, uma vez, ao carregar. Onde a imagem é lisa vale o eixo V,
  com a raiz em cima (V = 0). `fio: "v"` ou `"u"` obriga a um eixo.
- Com um mapa de luz (`ambiente.mapa`), o cabelo reflete-o também em faixa. Sem mapa, a luz do ar só lhe dá cor.
- Limites: uma lâmpada sem sombra só atravessa as margens; com triângulos grandes e a imagem torcida, vê-se de perto um degrau na faixa.
- Dentro da caixa de uma `SondaDeReflexo`, com um mapa de luz, o cabelo reflete a sonda e não o mapa.
- **Reflexo do ficheiro** (`KHR_materials_specular`): com `realista`, a força e a cor do reflexo do .glb contam em
  todos os materiais que não são metal. Sem `realista` não contam, mesmo com `mapas: true`. Num material solto: `forcaReflexo` e `corReflexo` (três números lineares).
- Prova: `node testes/testar-pessoas.mjs - cabelo` (e `fio`, `reflexo`, `mapa`, `dentro`).

### 21.6.0.3 Cabelo em fios (nó `Cabelo`)

Dezenas de milhares de fios a sério no lugar das tiras do .glb. Mexem-se com a cabeça e com o vento, batem nos ombros,
fazem sombra, deixam passar a luz, molham-se e ardem. Está desligado: só há fios onde puseres o nó. Na qualidade
`baixa` ficam as tiras do modelo.

Põe um nó `Cabelo` dentro do `Modelo` da pessoa e escolhe o «Penteado», um ficheiro `.fios` do criador de personagens.
No editor também podes largar o `.fios` em cima do `Modelo`. Cada penteado é feito para uma cabeça: os ossos têm de ter
os mesmos nomes. Se não tiverem, a consola diz qual falta e a pessoa fica com as tiras.

```js
const cabelo = this.no.obter("Pessoa/Cabelo");
cabelo.definir("molhado", 1);      // 0 a 1: cai, escurece e brilha mais
cabelo.definir("queima", true);    // arde perto de um nó Fogo
cabelo.refazer();                  // o que ardeu volta a estar inteiro

// sem cenas: o ficheiro carrega-se como os outros
const penteado = jogo.recursos.get("cabelo");                  // { cabelo: "recursos/Bea-liso.fios" }
const fios = jogo.render.cabelos.juntar(modelo, penteado, { ar: arvore.ar });
fios.mudar({ vento: 0.5 });        // e fios.remover()
```

- **Vento e calor:** segue os nós `Vento` e o ar quente dos nós `Fogo` (`arvore.ar`), sem mais nada. O cabelo da frente
  abriga o de trás. «Liga ao vento» a 0 desliga-o.
- **`rigidez` e `peso`** multiplicam os do penteado. No código, `mudar()` recebe os valores finais.
- **Cor:** a do penteado. Com «Escolher a cor», a da raiz e a da ponta.
- **Longe:** há menos fios, mais grossos. Com a cabeça abaixo de 45 píxeis de altura a física pára, e abaixo de 24
  voltam as tiras. «Tudo no máximo» (`video`) desliga isto: é para gravar.
- **Custo** (RTX 5060, 1920 × 1080, 40 000 fios, com vento, e com outros programas a usar a placa): a cabeça a encher o
  ecrã, 7 a 10 ms por fotograma. A 3 m, 4 a 5 ms. A partir de 6 m, menos de 0,5 ms na qualidade «normal» (até 1,3 ms em «alta» e «ultra»). Quase tudo é a física, que corre
  no processador: «Sem física» (`parado`) desce para 1 a 7 ms de perto. Usa a física em uma ou duas pessoas de cada vez.

Limites:

- Os fios não chocam uns com os outros, um a um: abrigam-se e travam-se por zonas.
- Só bate nas cápsulas do penteado (cabeça, pescoço, ombros). Atravessa a roupa larga, as mãos e o cenário.
- Entre as raízes vê-se a pele: se o couro cabeludo do modelo for claro, a risca e as têmporas parecem ralas.
- A chama não pega de uma madeixa para outra. O cabelo não faz luz nem fumo.
- A água da cena não o molha sozinha: muda `molhado` num guião.
- Sem suavização (MSAA), as pontas ficam com pontos.

Prova: `node testes/testar-cabelo.mjs`. Com as pessoas a sério: `node testes/ensaio-cabelo.mjs` e
`node testes/ensaio-cabelo-cena.mjs` (vento, fogo, contraluz, cabeça a rodar e medidas).

### 21.6.1 Fumo, fogo, água e chão que reagem a quem passa

Tudo se escolhe no Inspetor. Não precisa de guião.

| O que queres | O que fazes |
|---|---|
| Névoa baixa que se abre à passagem | Nó `NevoaRasteira`. `area`, `altura`, `densidade`, `farrapos`, `vento` |
| Fogueira, tocha, incêndio | Nó `Fogo`. Traz a luz, as fagulhas e o fumo. No guião: `no.apagar()`, `no.acender()`; sinais `apagou` e `acendeu` |
| Chaminé, vapor | Nó `Fumo` |
| Ondas e espuma à volta de quem entra | Nó `Agua`, com `reage`. Também faz espuma nas rochas e na margem |
| Caixotes e barris que boiam | Nó `Agua`, com `boiar` entre 1,5 e 3 |
| Água normal: mar, lago, rio, piscina, poça | Nó `Agua`. É a água por omissão |
| Um pormenor de água que cai, escorre e salpica | Nó `Liquido`: água feita de gotas, muito mais pesada. Ver 21.6.2 |
| Pegadas e rastos | `Malha` ou `Terreno`, com `marcas`: `areia`, `neve` ou `lama` |

- Quem mexe: `Personagem`, `CorpoDinamico` e `CorpoAnimado`, sozinhos. Para outra coisa (um animal, uma roda, uma espada), mete dentro dela um nó `Agitador`.
- `Personagem` deixa pegadas de um pé de cada vez. `CorpoDinamico` deixa rasto. Desligam-se em `pegadas` e `rasto`.
- A conta faz-se num quadrado de 48 m à volta do jogador (`Ambiente`, `alcance`). Fora dele nada reage. As pegadas que saem do quadrado perdem-se.
- `Ambiente`, `marcasDuram`: segundos até uma pegada desaparecer. 0 deixa-as ficar.
- Quem não usa estes nós não paga nada.
- Vê-se em todas as qualidades. Em `baixa` o fumo desenha-se com menos pontos.
- Limites: uma só altura de água reage de cada vez. Uma pegada aparece em todos os andares que estejam por cima uns dos outros. Uma `Malha` com shader próprio não guarda pegadas. O fogo não queima nem se espalha: isso é do teu guião.

Só com código: `render.campo` (`usar("fumo" | "agua" | "marcas")`, `avancar`, `marcar`) e `render.volumes` (`juntar`, `tirar`). Os comentários de `r3d/campo.js` e `r3d/volumes.js` dizem o que cada um recebe.

### 21.6.2 Água feita de gotas (nó `Liquido`)

Cada gota é uma partícula, e as gotas empurram-se. A água cai, escorre, enche o que encontrar e salpica. As contas correm na placa gráfica (WebGPU).

| O que queres | Usa |
|---|---|
| Qualquer água de um jogo: mar, lago, rio, piscina, poça, aquário | `Agua`. É a água por omissão, e é muito mais barata |
| Um pormenor pequeno em que a água cai e salpica: uma torneira, um balde que entorna, uma poção | `Liquido` |
| Uma simulação em que a água é o assunto: uma barragem, uma sala a inundar | `Liquido` |

Não faças toda a água de um jogo com gotas: cada gota custa contas em todos os passos.

**No editor**

1. Junta um nó `Liquido`. Ele fica no meio do chão da sua caixa.
2. Em `tamanho`, põe a caixa até onde a água pode ir. A caixa não roda.
3. Em `encheAte`, põe a altura da água. 0 começa vazia.
4. Para uma torneira, liga `nasce` e escolhe `nasceEm`, `jato` e `larguraDoJato`.
5. Corre o jogo. No editor a água aparece parada.

| Propriedade | O que faz |
|---|---|
| `gota` | O tamanho de uma gota, em metros. Metade do tamanho são 8 vezes mais gotas |
| `maximo` | Quantas gotas pode haver. Quando se acabam, as mais antigas dão lugar às novas |
| `bordas` | `paredes`: a água não sai da caixa. `abertas`: a que sai desaparece, e o chão tem de ser da cena |
| `viscosidade` | 0 é água, 0,5 é óleo, 1 é mel |
| `gravidade` | Em m/s² |
| `boiar` | 0: os `CorpoDinamico` vão ao fundo. 1,5 a 3: boiam |
| `cor`, `fundura` | A cor, e até quantos metros se vê através. Pequeno: leite ou lava. Grande: água limpa |
| `entorta`, `brilho`, `espuma` | Quanto entorta o fundo, quanto reflete, quanta espuma faz |
| `placa` | `auto`: na placa gráfica quando há WebGPU. `nunca`: no processador |

**No guião**

```js
import { Guiao } from "../motor/cena/index.js";

/** Uma mangueira: deita água enquanto se carrega na tecla. */
export default class Mangueira extends Guiao {
  /** @type {import("../motor/cena/index.js").Liquido} */
  agua;

  pronto() {
    this.agua = this.obter("../Agua");
  }

  atualizar() {
    if (this.input.botao("acao")) {
      this.agua.deitar(this.no.mundo, [0, 2, -6], 0.15);
    }
  }
}
```

| Método | O que faz |
|---|---|
| `deitar(ponto, velocidade, largura)` | Deita água durante este passo. Chama-o em cada `atualizar()` |
| `empurrar(ponto, raio, velocidade)` | Leva a água dessa bola à velocidade dada: explosão, remo, feitiço |
| `alturaEm(x, z)` | A altura da água nesse ponto, ou `null` se não houver |
| `encher()`, `limpar()` | Enche até `encheAte`; tira a água toda |
| `refazer()` | Lê as paredes outra vez. Chama-o quando o cenário fixo mudar. Portas e caixotes não precisam |
| `naPlaca`, `quantas` | As contas correm na placa? Quantas gotas há |

O sinal `pronta` chega quando as paredes estão lidas e a água já corre.

**Medido** neste PC (RTX 5060), com 200 mil gotas: 180 imagens por segundo. O processador gasta 2,2 ms por passo e 1,4 ms por imagem.

**Limites**

- Sem WebGPU usa no máximo 2500 gotas, maiores. Vê-se, mas com menos detalhe.
- Água com menos de oito gotas de fundo fica mais baixa do que `encheAte`, até perto de uma gota. Com mais fundo o erro é de 2 a 4 %. Medido até 1,8 m.
- Uma parede mais fina do que uma casa e meia (2,5 gotas) conta como se tivesse essa grossura. A água não a atravessa, mas fica um espaço entre as duas.
- As respostas da placa chegam 1 a 3 passos depois. `alturaEm()` e os corpos que boiam andam com esse atraso.
- A água não faz sombra e não aparece no reflexo de `Agua`. Partículas e fumo que estejam atrás dela desenham-se à frente.
- Bate no cenário fixo e em até 24 corpos ao mesmo tempo (cada um conta como caixa, bola, cápsula ou cilindro).

Prova: `testes/testar-liquido.mjs`.

### 21.6.3 O ar da cena: vento e calor (`arvore.ar`)

Serve para tudo o que mexe com o vento ou sente o calor: cabelo, um guião, partículas, fumo.

`arvore.ar.em(ponto, saida)` escreve em `saida` (um `Float32Array(4)` teu) o vento em m/s (x, y, z) e a temperatura em °C.
Sem nada na cena dá `[0, 0, 0, 20]`. `arvore.ar.ha` é `false` quando não há vento nem calor: escusas de perguntar.

```js
export default class extends Guiao {
  /** @type {Float32Array} A leitura: cria-se uma vez. */
  ar = new Float32Array(4);

  /** @param {number} dt */
  atualizar(dt) {
    const arvore = this.no.arvore;
    if (!arvore.ar.ha) return;
    const [ventoX, ventoY, ventoZ, graus] = arvore.ar.em(this.no.mundo, this.ar);
    this.no.pos[0] += ventoX * 0.2 * dt; // uma folha leva um quinto do vento
    this.no.pos[1] += ventoY * 0.2 * dt;
    this.no.pos[2] += ventoZ * 0.2 * dt;
    if (graus > 200) this.no.libertar(); // queimou-se
  }
}
```

Quem mexe e aquece o ar:

- **Nó `Vento`.** Sopra para a frente do nó (-Z), com `forca` em m/s. `rajada` junta essa força, em média, no pico,
  de `intervalo` em `intervalo` segundos. `turbulencia` (m/s) e `tamanhoTurbulencia` (m) fazem redemoinhos que não mudam
  a força média. `forma`: `tudo`, `caixa`, `esfera` ou `cone` (jato de uma ventoinha, que abranda ao abrir). `borda`
  suaviza o fim da zona.
- **Nó `Fogo`.** Faz uma coluna quente por cima. Um fogo apagado deixa de aquecer.
- **Nó `Agitador`.** A andar, leva o ar até duas vezes o raio. `fumo` é a força.
- **Pelo código:** `arvore.ar.juntarCalor(new Pluma({ pos, potencia, diametro }))` (kW e metros). Devolve a função que
  a tira.

**Calor do fogo.** A potência sai do tamanho da chama, pela altura de chama de Heskestad:
`altura = 0,235 · kW^0,4 − 1,02 · diâmetro`, e multiplica-se por `forca`. A temperatura e a velocidade no eixo são as de
McCaffrey (1979), nas três zonas (chama, chama intermitente, pluma). A largura é a de Heskestad:
`0,12 · √(T0/Tar) · (altura − origem virtual)`, em forma de sino. O vento inclina a coluna.

O fogo por omissão (raio 0,45 m, chama 1,6 m) dá 376 kW:

| Acima da base | Temperatura | A subir |
|---|---|---|
| 0,2 m (na chama) | 873 °C | 3,0 m/s |
| 1 m | 733 °C | 6,2 m/s |
| 3 m | 206 °C | 5,5 m/s |

**O que já existia segue o vento só com o visto «Segue o vento da cena»** (`segueVento`, desligado por omissão):
`Fogo`, `Fumo`, `NevoaRasteira` e `Particulas` com imagem. Soma-se ao `vento` do próprio nó.

Limites:

- São fórmulas. O ar não bate em paredes nem contorna nada, e não há calor de sala fechada.
- O fumo, o fogo, a névoa e as partículas leem o vento num só ponto cada um, e não a cada pedaço.
- As partículas precisam de `atrito` (travagem do ar) para irem com o vento. Os cubos não vão.
- A erva, as plantas e o `Dispersao` ainda não seguem o vento da cena.
- Vários fogos juntos somam-se como um maior, e nunca passam de 920 °C.
- Usa o tempo do jogo: a mesma cena dá o mesmo vento em cada corrida. Em pausa, o vento pára.

Prova: `node testes/testar-ar.mjs`.

### 21.6.4 Lente e cor: desfoque de foco, saturação, contraste e temperatura

Funcionam em todos os níveis de qualidade e com o ecrã dividido. Desligados, não custam nada.

**Desfoque de foco** (grupo «Foco» da `Camara`): o que está longe do ponto de foco fica desfocado.

| Propriedade | O que faz |
|---|---|
| `desfoque` | 0 a 1. 0 está desligado. 0,3 é discreto, num jogo. 0,6 a 1 é para menus, diálogos e cenas de vídeo. |
| `focarNo` | O nó que fica nítido. O foco vai com ele. |
| `distanciaDeFoco` | Metros até ao que fica nítido, quando não há nó. |
| `zonaNitida` | Quantos metros ficam nítidos à volta disso. |
| `rapidezDoFoco` | Ao mudar de nó, o foco passa de um para o outro. 2 é uma passagem de cinema. 0 muda logo. |

```js
camara.desfoque = 0.6;
camara.focarNo = "../Vilao";   // o foco passa do herói para ele
```

- Sem cenas: `render.camara.foco = { desfoque: 0.6, distancia: 8, zona: 2 }`. `null` desliga.
- O que é transparente (vidro, água, partículas) desfoca-se pela distância do que está atrás.
- Num jogo de ação usa pouco ou nada: o jogador quer ver tudo. `render.ajustes = { foco: false }` tira-o a quem não gosta.

**Cor** (grupo «Correção de cor» do `Ambiente`):
- `saturacao`: 0 é preto e branco, 1 é a cor da cena, 1,2 a 1,4 é mais viva.
- `contraste`: 1 é o da cena. 1,1 a 1,2 chega.
- `temperatura`: de -1 (fria, azul) a 1 (quente, laranja). 0,2 já se nota.
- Num guião: `ambiente.definir("saturacao", 0.2)` quando o herói está quase a morrer. A interface não muda de cor.
- Sem cenas: `render.cinema = { saturacao: 1.2, contraste: 1.1, temperatura: 0.2 }`.

### 21.7 O que o motor corta sozinho

- O motor divide as cópias paradas em zonas e só desenha as que a câmara vê. Isto vale também para as sombras.
- Um material com `vertice` próprio não entra nas zonas, porque o motor não sabe quanto ele mexe.
  Declara `desloca`: a distância máxima, em metros, que o shader afasta um ponto. Exemplo: `material({ vertice: VENTO, desloca: 0.3 })`.
  Um valor pequeno de mais faz desaparecer objetos na borda do ecrã.
- `render.aVista(x, y, z, raio)` diz se uma esfera está no ecrã. Usa-o para não animar o que não se vê.
- Com `qualidade = "auto"`, num aparelho lento o motor baixa também a resolução. O valor atual está em `render.escalaAuto` (1 é a resolução cheia).
- `Dispersao` tem «Ver até» e «Imagem a partir de» (secção 7, LOD). É o que mais poupa num telemóvel.
- **Peças paradas do mesmo material desenham-se juntas**, com uma só chamada (`WEBGL_multi_draw`). Não tens de fazer nada.
  - Uma peça entra depois de meio segundo quieta. Se se mexer, mudar de cor, se esconder ou for removida, volta logo a desenhar-se à parte.
  - Ficam de fora: cópias repetidas (já são uma chamada), modelos com ossos, transparentes, e materiais com `vertice`, `fragmento` ou `ruido`.
  - `render.usarMultiDraw = false` desliga, para comparar.
- **Um modelo animado que não se vê não gasta ossos.** Conta a imagem, a sombra do sol e das luzes, e o reflexo da água. `modelo.ponto()` dá sempre o sítio certo.
- `render.resumoMateriais(5)` diz que materiais gastaram mais na última imagem. Começa a contar na primeira vez que perguntas, e essa resposta vem vazia. O painel «Medir» já o mostra.

Mede antes e depois de cada mudança. Na pasta da Oficina:

```sh
node testes/medir.mjs ilha,floresta normal,alta --guardar antes     # antes da mudança
node testes/medir.mjs ilha,floresta normal,alta --contra antes      # depois
node testes/medir.mjs ilha baixa --fraco                            # sem placa gráfica: mostra o que pesa
```

Corre uma medição de cada vez, sem outros programas pesados. Os números servem para comparar, não para prever um telemóvel.

## 22. Vida: geologia, clima, plantas, animais e ecossistemas (`motor/vida/`, opcional)

Uma biblioteca de conhecimento com modelos prontos. Calcula; não desenha nada. O núcleo é Rust compilado (`vida.wasm`, 830 KB).
Só vai para os jogos que o pedem: `motor_novo` com `vida: true`, ou `motor.mjs novo|atualizar <pasta> --vida`.
Para ver cada parte a funcionar: `node ferramentas/ver-vida.mjs`. O código das páginas está em `exemplos/vida`.

```js
import { criarVida } from "./motor/vida/index.js";
const vida = await criarVida();
```

Unidades: metros, graus Celsius, kg, dias, km/h só em `vmax`. `rumo` 0 aponta para +X e π/2 para +Z.
Um erro teu dá `ErroVida` com a explicação. Tudo o que entra e sai é JSON, menos os mapas (`Float32Array`).

### 22.1 Conhecimento

```js
vida.leis("velocidade");                              // fichas: fórmula, unidades, validade, fonte, confiança, argumentos
vida.lei("velocidadeMaxima", { M: 120 }).valor;       // km/h
vida.especie("lobo");                                 // ficha, mais come, comidaPor, gastoKJdia, aguaLitrosDia
vida.especie({ id: "bisonte", massa: 700, dieta: { erva: 1 } });   // o que falta é calculado pela massa («derivados»)
vida.especies({ bioma: "savana", fantasticos: false });
vida.estudos("dragao"); vida.arvores(); vida.rochas(); vida.climas(); vida.biomas(); vida.comidas();
vida.modelo("lotkaVolterra", { N: 40, P: 9, r: 0.6, a: 0.05, e: 0.2, m: 0.3, tempo: 80 }).serie;
vida.teia(["veado", "lobo"]);
```

- `confianca` diz quanto vale cada número: `confirmado` (lido na fonte), `secundario`, `literatura` (não confirmado no original), `heuristica`, `ficcao`.
- Em todos os sítios onde se dá uma espécie, serve um nome, uma ficha tua, ou `{ id: "lobo", quantos: 6 }`.
- Comidas: `erva folhas frutos insetos algas carne mana`.

### 22.2 Mundo: anos em segundos

```js
const m = vida.mundo({
  semente: "norte", clima: "boreal",
  geologia: { casas: 64, celula: 250, tipo: "ilha", historia: "sedimentar", relevo: 900 },   // tipo: ilha|costa|continente; historia: sedimentar|antiga|vulcanica
  especies: "auto",                                   // ou uma lista; sem isto não há animais
});
m.passo(365);                                         // dias
m.estado(); m.historico(); m.avaliar(); m.eventos(true);
m.camada("altura").valores;                           // casas × casas, linha a linha; vida.chamar("camadas") diz quais há
m.casa(x, z); m.arvoresDaCasa(indice); m.altura(x, z); m.libertar();
```

- `"auto"` escolhe os animais próprios do clima e da mesma parte do mundo (sem elefantes ao pé de capivaras). `reino` fixa a escolha: `paleartico neartico neotropical afrotropical saaroArabico`.
- As rochas têm camadas e durezas; os rios gastam-nas, e a rocha faz o solo (textura, acidez, água).
- As plantas dependem da luz, da água, da temperatura e do azoto. O azoto passa pelos animais e volta ao solo.
- Os animais são agentes que valem vários indivíduos (`n`), com idade, sexo, gordura e genes herdados.
- `avaliar()` diz quem persiste e avisa de extinções. Corre-o antes de fechar a lista de espécies do jogo.
- Custa cerca de 1 s por ano com 36 × 36 casas. Corre-o aos bocados (`passo(30)`) para não prender o ecrã.
- Predadores grandes precisam de muita terra. Em 300 km² um grupo de leões ou de chitas pode desaparecer por acaso, como na realidade. Usa mais terra ou `imigracao`.

### 22.3 Habitat: animais vivos em tempo real

```js
const h = vida.habitat({ semente: "vale", clima: "savana", especies: [{ id: "gazela", quantos: 20 }, { id: "leao", quantos: 3 }] });
jogo.atualizar = (dt) => {
  h.ameacas([{ x: jogador.x, z: jogador.z, v: velocidade, raio: 25, massa: 70 }]);   // uns fogem, outros enfrentam
  h.passo(dt);
  for (const a of h.animais()) desenhar(a);           // x y z rumo velocidade acao andamento patas massa macho idadeAnos...
};
h.agente(id).porque;                                  // as vontades, da mais forte para a mais fraca
h.por("lobo", 2, x, z); h.matar(id); h.ambiente(); h.eventos(true);
```

- O mapa tem 576 m de lado por omissão (`geologia: { casas, celula }`). `escala` 240 faz um dia durar 6 minutos. `dia` (1 a 365) e `hora` dizem quando começa: na tundra, em janeiro, é sempre noite. `escalaVida` acelera só nascer, crescer e envelhecer.
- Com muitos animais usa `h.vista()`: um `Float32Array` com `h.largura` números por animal (`h.campos`). Não a guardes: vale até ao passo seguinte.
- `patas` são quatro pares `[para a frente, altura]` em metros, a contar da articulação: trás-esquerda, frente-esquerda, trás-direita, frente-direita. Com duas pernas, usa a primeira e a terceira.
- `acao`: parado vaguear pastar beber dormir fugir espreitar perseguir comerCarne seguirGrupo seguirMae acasalar alerta ameacar atacar.
- **Quem foge e quem enfrenta.** Cada espécie tem `coragem` (0 a 1). Abaixo de 0,35 foge de uma pessoa. Acima, olha, avisa (`ameacar`) e carrega (`atacar`) se te encostares, se correres ao pé de um caçador ou se tiver fome. Crias por perto dão mais coragem. Um carro (`massa: 1500`) ou um tiro (`massa: 1e5`) assusta quase todos.
- Uma carga pode ser só aviso (evento `cargaAviso`) ou a sério (evento `ataque`, com `massa` do animal). O motor não tira vida ao jogador: isso é do teu jogo.
- Os valores de `coragem` e as distâncias são estimativas deste motor. Na realidade, muitos leões afastam-se de pessoas a pé, sobretudo de dia. Para isso baixa a coragem: `{ id: "leao", base: "leao", coragem: 0.2 }`.
- Os peixes ficam na água e quem voa muda de altura (`y`). O jogo só tem de os desenhar.

**Num cenário feito à mão.** Se o jogo já tem chão, dá-o ao habitat. Assim os animais andam no teu cenário e não num relevo sorteado:

```js
const h = vida.habitat({ clima: "temperadoOceanico", especies: [{ id: "coelho", quantos: 8 }],
  geologia: { casas: 34, celula: 2, alturas, agua, vedadas } });   // três listas de casas × casas, linha a linha
```

- `alturas` são metros, no centro de cada casa. `agua` são metros de água (0 é seco). `vedadas` são casas onde ninguém entra: paredes, rochas, troncos.
- `agua` e `vedadas` são opcionais. Sem `agua`, a água fica nas covas do relevo.
- Entre casas a altura é uma média. Num chão com muito pormenor, usa a tua função de altura para pousar o animal.

### 22.4 Movimento e árvores

```js
vida.passada({ especie: "zebra", velocidade: 4 });    // andamento, comprimento, porSegundo e 24 posições das patas num ciclo
vida.esqueleto("carvalho", { diametro: 60, semente: "a", niveis: 4 }).ramos;   // [{ de, ate, raioDe, raioAte, nivel }]
```

### 22.5 Criaturas fantásticas e mana

Há 27 (dragao, slime, golem, grifo, vampiro, kraken...). Cada ficha tem `explicacao` (a ciência), `inventado` (o que não existe), `poderes` e `estudos`.
A mana é tratada como um recurso físico com um limite: nasce do chão a 0,07 W/m² (o calor que a Terra larga), conforme a rocha, e 1 g vale 20 kJ.
Assim um feitiço ou um dragão têm um custo que se pode calcular (`feitico`, `soproFogo`, `vooGigante`, `reservaMana`).

- `mana: 0` é o padrão: nos mundos reais não há mana nem criaturas de ficção. Sobe para 1 sozinha se a lista pedir quem coma mana.
- Os resultados da área `ficcao` não são ciência confirmada. São física real aplicada a uma regra inventada.

### 22.6 Limites

- As fichas das espécies vêm de valores médios da literatura e de leis de escala; não servem para gestão de fauna real.
- Não há doenças com agente próprio, fogo, neve com avalanches, placas tectónicas nem mar com correntes.
- As manadas podem cair muito de um ano para o outro, e isso é do modelo: num verão seco com muitos coelhos a erva acaba e o inverno mata de fome (na Mongólia chama-se «dzud»). Não há migração para fora do mapa.
- No habitat os animais contornam a água e as margens do mapa, mas não os troncos.
- Para mudar leis ou espécies: edita `vida-rust/dados/*.json`, corre `compilar-vida.mjs` e `testar-vida.mjs`.

## 23. Cenas com editor (`motor/cena/`): o caminho normal para um jogo 3D novo

Funciona como no Godot. O jogo é feito de cenas. Uma cena é uma árvore de nós guardada em JSON.
O editor da Oficina e o MCP `oficina` escrevem os mesmos ficheiros. Só há cenas em 3D.
Um jogo feito só com código (secções 1 a 22) continua a funcionar e não precisa disto.

```
projeto.json             cena principal, gravidade, física, teclas, controlos de toque
jogo.js                  chama correrProjeto() e mais nada
cenas/*.cena.json        as cenas
guioes/*.js              o comportamento (os «scripts» do Godot)
recursos/                modelos, sons, imagens
motor.json               a versão do motor e a física (o motor não está na pasta: secção 25)
```

### projeto.json

```json
{
  "cenaPrincipal": "cenas/principal.cena.json",
  "gravidade": [0, -20, 0],
  "fisica": "jogo",
  "resolucao": 1.5,
  "toque": { "alavanca": true, "botoes": [{ "nome": "saltar", "icone": "saltar" }] },
  "entradas": { "correr": ["ShiftLeft", "pad10"] },
  "modulos": []
}
```

`fisica` pode ser `jogo`, `real`, `preciso` ou `nenhuma` (o jogo arranca sem física e não a carrega).
`resolucao` é o limite de pixels por ponto do ecrã. `texturasNoTelemovel` (1024) é o lado máximo de cada imagem num ecrã de toque. Uma de 2048 gasta 4 vezes mais memória; 0 tira o limite. `entradas` dá nomes às teclas e aos botões do comando.
`modulos` são ficheiros lidos antes da cena, para tipos de nó teus.
`desenvolvimento`, `limiteFps` e `ecraDeErro` são os das secções 2 e 24.
`naoExportar` é uma lista de ficheiros e pastas do projeto que não vão no jogo exportado para a Web: `["ferramentas", "teste.html"]`. São nomes certos, sem `*`. Um projeto novo já traz `["capturas", "ferramentas"]`. Num projeto antigo, junta-os à mão.
`toque` com `false` tira a alavanca e os botões dos ecrãs de toque: para jogos de tabuleiro, de estratégia ou de clicar. O toque continua a chegar a `input.rato`. Ao criar pelo MCP: `oficina_criar` com `toque: false`.

**Um `.glb` que ninguém carregou.** Um `Modelo` criado a meio do jogo com um ficheiro que não está na cena nem em `static precarregar` não dá erro. O motor lê o ficheiro na altura, avisa uma vez na consola e o modelo aparece quando ele chegar. Até lá, `no.modelo` é `null`, e um `no.tocar("andar")` fica guardado e começa depois. Para aparecer logo, junta-o a `static precarregar`. Isto é só do `Modelo`: os outros nós (texturas, `Dispersao`, `Multidao`) continuam a dar erro. No editor a falta vê-se sempre.

**Clicar num tabuleiro ou num mapa.** Não faças a conta à mão:

```js
const { rato } = this.input;
const ponto = rato.clique ? this.arvore.camara.ecraParaPlanoY(rato.x, rato.y, 0.06) : null;
if (ponto) this.porPeca(Math.round(ponto[0]), Math.round(ponto[2]));
```

`ecraParaPlanoY` devolve `[x, y, z]`, ou `null` se esse ponto do ecrã não aponta para o plano. Para acertar em corpos da física: `const { origem, direcao } = camara.ecraParaRaio(x, y)` e `fisica.raio(origem, direcao, 100)`. As duas funcionam com e sem perspetiva.

**Câmara sem perspetiva (`ortografica`).** O céu desenha-se como uma lente de 55° o via, virada para o mesmo lado. O sol só aparece se estiver à frente da câmara.

**`servidor`**: o servidor do projeto, para jogos a vários. É um ficheiro `.mjs` do projeto, que corre em Node:

```json
"servidor": { "ficheiro": "servidor/jogo.mjs", "argumentos": ["--porta", "{porta}"] }
```

- `{porta}` é uma porta livre, escolhida na altura; também vai em `PORT`. Com `"porta": 8770` é sempre essa. Só o nome do ficheiro também serve: `"servidor": "servidor/jogo.mjs"`.
- No editor: botão «Abrir», «Correr o servidor do projeto». Pergunta da primeira vez, e quando o comando muda. Os registos vão para a Saída.
- No jogo não escrevas portas. Usa `fetch("salas.json")` e `new WebSocket("ws://" + location.host + "/")`: o que não existe nos ficheiros do projeto, e os WebSocket, vão para o servidor. Publicado com a página e as salas na mesma porta, o código é o mesmo.
- «Jogar com 2 janelas»: dois jogadores lado a lado, cada um com o seu `localStorage`.
- `oficina_jogar` com `servidor: true` corre-o também, mas só depois de o utilizador o ter confirmado no editor.

### O ficheiro da cena

```json
{ "formato": 1, "raiz": { "tipo": "No3D", "nome": "Principal", "filhos": [
  { "tipo": "Personagem", "nome": "Jogador", "props": { "pos": [0, 1, 0] }, "grupos": ["jogador"],
    "filhos": [{ "tipo": "Modelo", "nome": "Boneco", "props": { "ficheiro": "recursos/robot.glb" } }] },
  { "cena": "cenas/cristal.cena.json", "nome": "Cristal1", "props": { "pos": [4, 1, 0] },
    "guiao": { "ficheiro": "guioes/cristal.js", "props": { "voltas": 200 } },
    "ligacoes": [{ "sinal": "apanhado", "para": "..", "metodo": "maisUm" }] }
] } }
```

- Um nó tem `tipo` **ou** `cena`. Com `cena` é uma cópia (instância) dessa cena. As `props` mudam só a raiz da cópia.
  Para mudar os nós lá de dentro: `mudancas` (ver «Cópias diferentes umas das outras»).
- Só se escrevem as propriedades diferentes do valor normal. `rot` está em graus e as cores são `#rrggbb`.
- Uma ligação chama o `metodo` do guião do nó `para` (ou do próprio nó) quando o sinal é emitido.
  `para` é um caminho a partir do nó que emite: `..` é o pai, `../Jogador` é um irmão, vazio é o próprio.
- Não escrevas o JSON à mão se tiveres o MCP: `oficina_cena_mudar` valida os tipos e as propriedades.

Se um nó mudar de nome ou de sítio no editor (ou com `oficina_cena_mudar`), os caminhos nas cenas acertam-se. Nos guiões não: `this.obter("../Jogador")` tens de o mudar tu, e és avisado da linha.
Para não dependeres do nome, usa uma propriedade do tipo nó (`alvo: P.no()`), que se escolhe no Inspetor, ou um grupo (`this.arvore.primeiro("jogador")`).
Para mudar o nome ou o sítio de um ficheiro: painel Ficheiros, F2, ou `oficina_ficheiro_mudar`.

### Cópias diferentes umas das outras

Uma rua com vinte casas é uma cena `casa` usada vinte vezes. Uma delas pode ter a porta azul sem deixar de ser uma cópia:

```json
{ "cena": "cenas/casa.cena.json", "nome": "Casa2", "props": { "pos": [4, 0, 0] },
  "mudancas": {
    "Paredes": { "props": { "cor": "#22aa44" }, "grupos": ["verdes"] },
    "Entrada/Folha": { "guiao": { "props": { "voltas": 9 } } },
    "Relogio": { "ligacoes": [{ "sinal": "fim", "para": "../../Conta", "metodo": "contar" }] }
  } }
```

- Cada chave é o caminho de um nó a partir da cópia. Também entra nas cenas que estão dentro dessa cena.
- Só se escreve o que é diferente. O resto continua a vir da cena original: se ela mudar, esta cópia muda também.
- Mudam-se `props`, as propriedades do `guiao` (ou o ficheiro dele), `grupos` e `ligacoes` (estes dois juntam-se aos que lá estão).
- Não se apaga, não se move e não se muda o nome a um nó de dentro. Para isso muda a cena original, ou põe `visivel: false`.
- Um nó novo junta-se à cópia, em `filhos`, e não a um nó de dentro.
- No editor: botão direito na cópia, «Editar o que está dentro». Os nós que vêm da cena aparecem a lilás, e os diferentes dizem «mudado».
  «Repor como na cena dele» desfaz num nó; «Repor tudo o que está dentro» desfaz na cópia toda.
- Com o MCP: `oficina_cena_mudar` com `{op:'definir',no:'Casa2/Entrada/Folha',props:{cor:'#2255dd'}}`. Também há `ligar`, `desligar` e `repor`.
- Se um nó mudar de nome na cena original, as mudanças das cópias vão atrás. Se for apagado, `oficina_verificar` avisa.

Uma cena também pode herdar de outra: a raiz dela é `{ "cena": "cenas/casa.cena.json", "nome": "Torre", "mudancas": {…}, "filhos": […] }`.

### Tipos de nó

`oficina_tipos` dá a lista de propriedades de cada um, sempre certa com o código. Com `projeto`, mostra também os nós próprios desse projeto.

| Grupo | Tipos |
|---|---|
| Base | `No3D`, `No`, `Gerador`, `Bocados` |
| O que se vê | `Malha`, `Modelo`, `Cabelo`, `Terreno`, `Dispersao`, `Decalque`, `Sprite`, `Agua`, `Particulas`, `Rasto` |
| Fumo, fogo e o que reage | `NevoaRasteira`, `Fumo`, `Fogo`, `Liquido`, `Agitador`, `Vento` |
| Luz e câmara | `Sol`, `LuzPonto`, `LuzFoco`, `Ambiente`, `SondaDeReflexo`, `Camara` |
| Física | `CorpoFixo`, `CorpoDinamico`, `CorpoAnimado`, `Personagem`, `Area`, `Junta`, `MaoDoRato` |
| Inimigos | `Inimigo`, `Multidao`, `Navegacao`, `Escada`, `Ligacao`, `Projetil` |
| Som e tempo | `Animador`, `ArvoreDeAnimacao`, `Som`, `Temporizador` |
| Ossos do modelo | `PesNoChao`, `MaoAgarra`, `OlharPara`, `Ragdoll` |
| Interface | `Ecra`, `Painel`, `Texto`, `Imagem`, `Botao`, `Barra`, `Janela`, `Letreiro` |
| Arrumar a interface | `Linha`, `Coluna`, `Grelha`, `Margens`, `Centro` |
| Campos da interface | `Lista`, `Separadores`, `Deslizar`, `CampoDeTexto`, `Interruptor`, `Seletor` |
| Vida | `Habitat` (precisa de `"modulos": ["motor/vida/no.js"]`; a Oficina junta isto sozinha) |
| Cenas 2D | `No2D` e 31 tipos acabados em `2D` (ver «Cenas 2D: os nós») |

- A frente de um nó é `-Z`, como no Godot.
- `Personagem` já anda, corre, salta e troca as animações. Mete o `Modelo` como filho.
- `Personagem` tem a origem nos pés. Um corpo com a origem no centro não precisa de `centro`.
- Bola, cápsula e cilindro não se achatam. Com a escala desigual, o raio cobre o eixo maior e a consola avisa. Para achatar usa `caixa`.
- Um só `Sol` e um só `Ambiente` por cena. O `Ambiente` aceita um mapa de luz `.hdr` (secção 21.2.3).
- `Habitat` cria relevo, clima, plantas e animais (secção 22).
- `Camara` com `seguir`: liga «Chegar-se nas paredes» para a câmara não ficar atrás de uma parede. Só conta com o que tem colisão.
- `Dispersao.sitios` tem o lugar de cada cópia, `[x, y, z, escala]`. Serve para escolher uma clareira.

### Cenas 2D: os nós

Um jogo 2D faz-se como um 3D, com cenas e nós. Cria-se com o modelo `jogo2d` (`"modo": "2d"` no `projeto.json`). A raiz é um `No2D`.
Unidades em metros, Y para cima, `rot` em graus, `camada` maior fica à frente. O editor abre estas cenas numa vista 2D.

| Grupo | Tipos |
|---|---|
| Base | `No2D`, `Marcador2D` |
| O que se vê | `Sprite2D`, `SpriteAnimado2D`, `Forma2D`, `Poligono2D`, `Linha2D`, `Rasto2D`, `Particulas2D`, `Texto2D`, `Paralaxe2D`, `Mapa2D` |
| Luz, câmara e ecrã | `Camara2D`, `Luz2D`, `LuzDirecional2D`, `OclusorLuz2D`, `Ambiente2D` |
| Física | `CorpoFixo2D`, `CorpoDinamico2D`, `CorpoAnimado2D`, `Personagem2D`, `Area2D`, `Junta2D`, `MaoDoRato2D`, `Raio2D` |
| Jogo | `Inimigo2D`, `Navegacao2D`, `Projetil2D`, `Caminho2D`, `SeguirCaminho2D`, `Som2D`, `Dialogo2D` |

- `oficina_tipos` dá as propriedades de cada um.
- `Animador`, `ArvoreDeAnimacao` e `Temporizador` servem também em 2D.
- `Sprite2D.ancora` é o ponto à volta do qual roda: `[0.5, 1]` é a ponta de cima. Num boneco por peças, cada membro é filho do anterior.
- `Personagem2D` não vira a imagem sozinho. No guião: `this.obter("Folha").espelhar = personagem.direcao < 0`.

### Mapa2D: tileset, bordas automáticas e pintura

O mapa é texto em `linhas` (a primeira é o topo). Sem `tileset`, cada letra é uma cor (`cores`). Com `tileset`, cada letra é um mosaico.

| Propriedade | Omissão | O que é |
|---|---|---|
| `tileset` | `""` | Imagem com os mosaicos em grelha, todos do mesmo tamanho e sem espaços entre eles |
| `grelha` | `[4, 4]` | `[colunas, linhas]` da imagem |
| `mosaicos` | `""` | Que mosaico é cada letra |
| `pixelado` | `false` | Pixel art |
| `normais` | `""` | Com tileset, é o mapa de normais dele: a mesma grelha |

Em `mosaicos` escreve uma letra por linha (ou separadas por `;`), com `coluna,linha` a contar de 0 do canto de cima à esquerda:

```
#: auto 0,0
=: 4,0
```

- `=: 4,0` é um mosaico simples.
- `#: auto 0,0` é um bloco de 4 × 4 peças que começa em 0,0. A borda escolhe-se pelos quatro vizinhos.

Ordem das 16 peças do bloco:

| | col 0: borda esquerda | col 1: meio | col 2: borda direita | col 3: sem vizinhos dos lados |
|---|---|---|---|---|
| lin 0: borda de cima | canto cima-esquerda | cima | canto cima-direita | topo de pilar |
| lin 1: meio | esquerda | miolo | direita | meio de pilar |
| lin 2: borda de baixo | canto baixo-esquerda | baixo | canto baixo-direita | base de pilar |
| lin 3: sem vizinho em cima nem em baixo | ponta esquerda de barra | meio de barra | ponta direita de barra | bloco sozinho |

- Letras com o mesmo bloco ligam-se umas às outras. Fora do mapa conta como vazio.
- Uma letra com mosaico vê-se sempre, mesmo sem estar em `solido` ou `decoracao`.
- A `cor` geral não tinge mosaicos; só `cores`, por letra.
- O `Mapa2D` ignora rotação e escala.

**Pintar no editor:** escolhe o `Mapa2D` e abre o grupo «Pintar mosaicos» do Inspetor.

- Carrega numa letra da paleta ou num mosaico da imagem. Um mosaico sem letra ganha uma.
- Ferramentas: Lápis (B), Borracha (E), Retângulo (R), Balde (G), Conta-gotas (I). Shift apaga, Ctrl apanha a letra, Esc larga.
- Teclado na vista: setas movem a casa, Enter pinta (dois Enter fazem um retângulo), Delete apaga.
- Cada traço é um Ctrl+Z. Pintar fora faz o mapa crescer, sem nada se mexer no mundo. Limite: 250 000 casas.
- Não há cantos interiores (pediam um conjunto de 47 peças), margens entre mosaicos, mosaicos animados nem várias camadas num nó.

### Navegacao2D: inimigos que contornam paredes

Junta um nó `Navegacao2D` à cena e liga `vistaDeCima` no `Inimigo2D`. Os sólidos do `Mapa2D` e os `CorpoFixo2D` são as paredes.

- Nó: `casa` (0,25 m), `raio` (0,4), `area` (`[0, 0]`: automática), `mostrarNoEditor`, `pintar` (mostra por onde se anda).
- `Inimigo2D`: `precisaVer` (ligado: só persegue o que vê) e `memoria` (4 s a procurar onde viu o alvo pela última vez).
- Num guião: `nav.caminho(de, para, corpo)` (pontos, ou `null`), `nav.livre(...)`, `nav.aDireito(...)`, `nav.refazer()`.
- Uma parede que muda é vista em meio segundo.
- Só em vista de cima: não há caminhos com saltos em plataformas. `CorpoAnimado2D` e `CorpoDinamico2D` não contam como paredes.
  Os inimigos não se desviam uns dos outros. A caixa por omissão (0,8 × 1,1) não passa num corredor de 1 m.
- Prova: `node testes/testar-navegacao-2d.mjs`.

### Máquinas: juntas, motores e forças

O nó `Junta` liga dois corpos. O sítio do nó é o sítio da junta. O corpo de `suporte` segura e o de `peca` mexe-se.

1. Põe os corpos no lugar inicial. Esse lugar é a posição 0 da junta.
2. Junta um nó `Junta` no ponto da ligação. Escolhe o `tipo`, o `suporte` e a `peca`.
3. Numa dobradiça, calha ou cilíndrica, escolhe o `eixo`. O editor desenha-o a amarelo.
4. Escolhe o `motor`: `posicao` vai para o alvo, `velocidade` anda sem parar, `travao` segura.
5. No guião, muda `junta.alvo`. Está em graus ou metros (posição), e em graus/s ou m/s (velocidade).

```js
this.ombro = this.obter("Ombro");
this.ombro.alvo = 45;                       // manda
this.ombro.posicao; this.ombro.esforco;     // onde está e a força ou binário que o motor faz
this.ombro.reacao.forca;                    // o que a junta faz na peça, em N
this.ombro.partir();                        // solta e emite «partiu»
```

- `copia` e `razao` ligam uma junta a outra: os dois dedos de uma garra usam razão −1.
- `parteCom` parte a junta acima dessa força.
- Dá a mesma `equipa` às peças de uma máquina. Assim não chocam umas com as outras.
- Usa pesos a sério na `densidade` (água 1000, aço 7850). Com forças em newtons, tudo o resto bate certo.
- Num pistão usa `velocidade`, como o óleo num cilindro verdadeiro. Com `posicao`, uma peça encravada acumula força até ao máximo.
- Dá `travaoAngular` (1 a 3) aos elos de uma corrente. Sem isso, uma corrente solta abana durante muito tempo.
- `MaoDoRato` deixa agarrar e puxar qualquer corpo dinâmico com o rato ou o dedo.

Exemplo: `../OficinaProjetos/Maquinas`, com uma escavadora de pistões, um robô de cinco eixos com garra e um helicóptero com 500 kg numa corrente.

### Partículas com imagem

O nó `Particulas` começa com cubos. Em `imagem` escolhe uma do motor, ou `ficheiro` para uma tua.

- **Começa por um efeito pronto:** botão «Efeitos prontos» do Inspetor, ou `no.usar("Fogueira")` num guião. Há: Fogueira, Fumo, Faíscas, Explosão, Neve, Chuva, Folhas a cair, Pétalas, Pó, Magia, Brilhos, Bolhas e Onda no chão. `oficina_tipos` com `tipo: "Particulas"` mostra os valores de cada um.
- **Uma vez só** (explosões, pancadas): `ligado: false`, e num guião `no.rebentar(30)` ou `no.rebentar(30, [x, y, z])`. `rebenta` solta-as ao abrir a cena.
- **Folha de imagens:** um `.png` com fundo transparente e várias imagens em quadrícula. Põe em `folha` as colunas e as linhas. `animacao: "vida"` passa a folha toda do nascer ao morrer; `"repete"` anda em ciclo; `"acaso"` dá uma a cada partícula.
- **`soma`:** 0 tapa (fumo, folhas), 1 só junta luz (chamas, magia). Com `soma: 1` o motor não as ordena, e gasta menos.
- **`luz`:** com 1 o fumo fica claro ao sol e escuro à sombra.
- **`suave`:** a partícula desfaz-se perto do que toca, em vez de se ver o corte. Não conta com a qualidade «baixa».
- **`vento`** precisa de `atrito` acima de 0. **`segue`** leva com o nó as que já nasceram.
- **Custo:** cada nó é uma chamada de desenho. 4800 partículas gastam cerca de 1 ms de processador neste PC. O que pesa num telemóvel são as grandes e transparentes, umas por cima das outras.
- **Limites:** não batem nas coisas. Desenham-se depois da água e dos vidros, e por isso aparecem à frente deles.
- Veem-se no reflexo da água, se a `Agua` tiver `espelho` (qualidade `alta` ou `ultra`). O fumo e o fogo em volume (`Fumo`, `Fogo`, `NevoaRasteira`) também: medido neste PC a 1080p, com os três à vista, custam mais 0,1 a 0,3 ms de placa.
- Para fogo ou fumo grandes, em que o jogador entra, usa antes os nós `Fogo` e `Fumo` (com volume).

### Centenas de milhares de partículas (`naPlaca`)
Liga «Feitas na placa gráfica» num nó `Particulas` com imagem. As partículas passam a nascer, andar e morrer na placa.
Funciona em WebGL2: não precisa de WebGPU.

| Propriedade | O que faz |
| :-- | :-- |
| `quantas` | Quantas estão vivas ao mesmo tempo (até 1 000 000). Toma o lugar de `maximo` e `porSegundo`. |
| `bate` | Ao tocar nas coisas: `nao`, `salta`, `para` ou `morre` (chuva). |
| `salta` | Com `bate: "salta"`, quanta velocidade fica (0 a 1). |

- **Custo medido neste PC:** um milhão, pequenas, a 960×600: 180 fps e 0,1 ms de processador. Ocupam 64 MB na placa.
- **Limites:** não se ordenam por distância. Usa-as pequenas, ou com `soma` perto de 1. Só batem no que a câmara vê: atrás de uma mesa, atravessam o chão. Com a qualidade «baixa» não batem.
- **Em código:** `new ParticulasPlaca(render, { max, imagem, bate })`, com `jeito({...})`, `emitir(onde, quantas)`, `atualizar(dt)` e `remover()`.

### Materiais partilhados

Um ficheiro `.material.json` com o aspeto, usado por quantas `Malha` quiseres. Mudas num sítio e mudam todas.

- No editor: escolhe as peças e carrega em «Partilhar este material». Depois os campos do ficheiro aparecem no Inspetor e gravam-se sozinhos.
- Por ficheiro: `{ "cor": "#8a5a3c", "textura": "recursos/madeira.jpg", "brilho": 0.3 }`, e `material: "recursos/madeira.material.json"` nos nós. As propriedades são as de material da `Malha`; o que faltar fica com o valor de origem.
- O ficheiro manda em tudo. Com `"corDaPeca": true`, a cor fica a de cada nó.
- No jogo: `await this.arvore.mudarMaterial("recursos/lava.material.json", { emissivo: 4 })`. Vale só para essa partida.
- Num `Modelo`, a propriedade `materiais` troca os materiais do `.glb`, um a um, pelo nome que têm no Blender:

```json
{ "tipo": "Modelo", "nome": "Robo", "props": {
  "ficheiro": "recursos/robot.glb",
  "materiais": { "chapa": "recursos/ouro.material.json", "*": "recursos/ferro.material.json" } } }
```

  - A linha `"*"` serve a todos os que não têm uma linha sua. Sem ela, esses ficam como estão no `.glb`.
  - No editor há uma linha por material. O botão «mais» faz um material com o aspeto que essa parte já tem: cor, brilho, opacidade, recorte e imagens.
    - As imagens saem do `.glb` para `recursos/` (`robot-chapa-cor.png`, `-normais`, `-rugosidade`), iguais byte a byte. O modelo não muda.
    - Os mapas de normais, de rugosidade e de metal só vêm se o nó tiver `mapas: true`, para o aspeto ficar igual.
    - A luz própria não vem: no modelo é uma cor, e no material é só uma força (`emissivo`).
    - Uma IA faz o mesmo com `oficina_material`.
  - `corte` (de 0 a 1) recorta pela imagem: não desenha os pontos da `textura` com menos opacidade do que isso. Usa 0,5 em folhas, redes e grades.
  - Numa parte trocada manda o ficheiro: a «Tinta», a «Luz própria» e o contorno do nó não lhe tocam. Com `"corDaPeca": true`, a cor é a «Tinta» do nó.
  - Funciona com esqueleto e com shader próprio. Uma textura precisa de que o modelo tenha coordenadas de textura (UV).
  - No jogo: `no.definir("materiais", { chapa: "recursos/ouro.material.json" })`. O modelo não se refaz e a animação continua. O ficheiro tem de estar em `static precarregar` ou já ser usado na cena.
  - `oficina_verificar` avisa de um nome que o modelo não tem, e diz os que há.
  - A `Dispersao` (com `oque: "modelo"`) e a `Multidao` têm a mesma propriedade.
    - Na `Multidao`, a tinta de cada boneco (`cor1`, `cor2`) pinta por cima do material. Trocar a meio do jogo não mexe nos bonecos.
    - Na `Dispersao`, com `"corDaPeca": true`, cada cópia fica com um verde diferente (`cores`) ou com a `cor` do nó.
- Em código: `render.modelo(gltf, { materiais: (nome) => material })` ou `modelo.porMateriais((nome) => material)`. Com `null` fica o do ficheiro.

### Inimigos, caminhos e camadas

Um inimigo completo não precisa de guião:

1. Junta um nó `Navegacao` à cena. A caixa dele (`tamanho`) tem de apanhar o chão todo.
2. Junta um `Inimigo` com o modelo como filho. Escolhe no Inspetor o que vê, o que ouve e como ataca.
3. Mete o jogador no grupo `jogador`. Sem esse grupo, o alvo é o `Personagem` controlado.

| Quero | Propriedade do `Inimigo` |
|---|---|
| Ficar de guarda, vaguear ou seguir pontos | `ronda`; em «pontos», `pontos` é um nó cujos filhos são os pontos |
| Ver e ouvir mais ou menos | `ve`, `angulo`, `ouve`, `reacao`, `memoria` |
| Chamar os colegas | `avisa` |
| Atacar de perto ou de longe | `ataque`, `alcance`, `dano`, `preparar` (o tempo para o jogador se desviar), `intervalo` |
| Não atacarem todos juntos | `aoMesmoTempo`. Os outros andam à volta, à espera de vez |
| Atirar uma seta ou uma bola de fogo tua | `projetil`: uma cena com a raiz `Projetil`. `pontaria` diz se adivinha o movimento |
| Fugir ferido | `foge` |

- Ele pára em portas fechadas e passa quando abrem: `CorpoAnimado` e `CorpoDinamico` parados tapam o caminho.
- Estados, em `no.estado`: `ronda`, `desconfiado`, `persegue`, `prepara`, `recupera`, `procura`, `volta`, `foge`, `atordoado`, `morto`.
- Sinais: `viu`, `perdeu`, `desconfiou`, `preparou`, `atacou`, `levou`, `morreu`, `fugiu`, `mudou`. Usa-os para sons e efeitos.
- No guião: `no.perseguir(alvo)`, `no.esquecer()`, `no.ouvir([x, y, z])` para um barulho. Para um ataque teu, estende `Inimigo` e redefine `golpe(alvo)`.

**Vida.** Todos os `Personagem` têm `vida`, `levar(dano, { de, empurrao })`, `curar(n)` e `reviver()`. Emitem `levou` e `morreu`.
O golpe do jogador é uma linha: `for (const i of this.arvore.grupo("inimigos")) if (i.distancia(this.no) < 2) i.levar(10, { de: this.no, empurrao: 5 });`
Se o guião do nó atingido tiver `levar(dano, opcoes)`, é esse que é chamado.

**Ir até um sítio.** Qualquer `Personagem` que não seja controlado pelo jogador: `no.irAte([x, y, z])` ou `no.irAte(outroNo, { chegar: 2, correr: true })`. Sinais `chegou`, `semCaminho` e `preso`.
Serve para aldeões, companheiros e para jogos de «clicar para andar». Desviam-se uns dos outros.

**Navegacao.** Lê sozinha a colisão fixa: rampas, andares, paredes finas. Lê aos poucos, sem parar o jogo. `pintar` mostra a verde por onde se anda.
Se mudares o cenário fixo, chama `nav.refazer()`. Um chão onde não se deve andar (telhado, lava) vai para o grupo `sem_navegacao`.
Só com código: `criarNavegacao` em `motor/extras/`.

**Saltos.** A `Navegacao` descobre sozinha onde se pode saltar. Vem desligado.

| Propriedade da `Navegacao` | O que faz |
|---|---|
| `saltar` | A largura do maior buraco que se salta, em metros |
| `cair` | De que altura se deixam cair para cortar caminho |
| `trepar` | A altura de um muro ou de um caixote fixo para onde sobem de um salto |

- Cada boneco só usa os saltos que consegue. Contam a `velocidade`, a `corrida`, o `salto` e a `gravidade` dele. Com `salto` a 0 não salta.
- Se houver um caminho a pé quase tão curto, vão a pé.
- Liga `pintar` para ver os saltos a azul no jogo.
- No guião: `no.saltarPara([x, y, z])` salta e cai nesse ponto. Devolve `false` se ele não conseguir.

**Mover já (`Personagem.mover`).** Para um passo que o guião decide sozinho: um esquivar, um puxão, uma investida.
- `const [x, y, z] = this.no.mover([dx, dy, dz]);` anda já, sem atravessar paredes, e devolve onde ficou, no mundo.
- É um deslocamento em metros, não uma velocidade. Não conta a gravidade.
- Um movimento grande vai em bocados de 1 m. Para mudar de sítio passando pelas paredes usa `porEm` ou `teleportar`.
- Não confundas com `no.corpo.mover(dx, dy, dz)`: esse só se aplica no passo seguinte da física.

**Escadas de mão (nó `Escada`).** Servem ao jogador e aos inimigos.

1. Põe o nó no chão, encostado à parede. O lado azul fica para fora.
2. Em `altura`, põe a altura do chão de cima.
3. O jogador agarra a escada a andar contra ela. A mesma tecla sobe, a contrária desce, e saltar larga-a.
4. Os inimigos usam-na se houver uma `Navegacao` que apanhe as duas pontas. Dois em sentidos contrários esperam um pelo outro.

- `usam`: `todos`, `jogador` ou `ninguém`. Num `Personagem`, `trepa` desligado não o deixa subir.
- Sinais da `Escada`: `agarrou(quem)` e `largou(quem)`. No guião: `no.subirPor(escada, 1)` sobe e `-1` desce.
- A animação é `animTrepar`. Vazia, procura no modelo um nome com `trepar` ou `climb`.
- Com um modelo teu, desliga `degraus`.

**Passagens à mão (nó `Ligacao`).** É o `NavigationLink3D` do Godot. Liga o sítio do nó a `fim`.

- `modo`: `salto` ou `andar`. `duasMaos`: nos dois sentidos. `custo`: metros a mais, para a evitarem.
- `ativa` pode mudar durante o jogo: uma ponte que se levanta, por exemplo. Os caminhos acertam-se em menos de meio segundo.
- Sinal `usada(quem)`: serve para um portal ou um elevador teu.
- As duas pontas precisam de chão. Se faltar, a consola avisa com o nome do nó.

`no.travessia` diz se um boneco vai a meio de um salto destes ou de uma escada (`null` se não). Um `Inimigo` não ataca nem muda de ideias a meio.
Quem vagueia (`ronda`) não sai da sua zona a saltar: só salta para ir a um sítio certo ou atrás de alguém.

Provas: `testes/testar-saltos.mjs` e `testes/testar-saltos-mapa.mjs`.

**Camadas de colisão.** Nos corpos, `camada` é um nome à tua escolha e `atravessa` é a lista das que esse corpo ignora. Exemplo: uma bala com `atravessa: "balas, moedas"`. Até 15 nomes. Um corpo com `equipa` não usa camadas. Um modelo com colisão «fixa» choca com todas.

### Multidões: hordas, exércitos, público (`Multidao`)
Um só nó com centenas ou milhares de bonecos animados. Eles não são nós: cada um é um número.

| Escolhe | Quando |
| :-- | :-- |
| `Inimigo` | Até umas dezenas. Veem, ouvem, fazem ronda, cercam e fogem. |
| `Multidao` | De 50 a 15 000. Perseguem o alvo, não se atravessam, atacam e levam dano. |

1. Junta um `Multidao` e escolhe o `ficheiro` (.glb). As animações encontram-se pelo nome (parado, andar, correr, atacar, levar, morrer, saltar).
2. Se houver paredes, junta uma `Navegacao` que cubra a zona. Sem ela vão a direito.
3. Põe o jogador no grupo `jogador`. Sem ninguém no grupo, perseguem o `Personagem` controlado.
4. Para saltarem buracos e caírem de beiras, liga `saltar`, `cair` e `trepar` na `Navegacao`. Também usam os nós `Ligacao`.

```js
const h = this.arvore.cena.obter("Horda");
h.juntar(x, y, z, { vida: 40, cor: "#ff5040" });      // o número dele, ou -1 se não couber
h.levar(i, 10, { de: this.no, empurrao: 6 });
h.explodir([x, y, z], 5, 80, { empurrao: 12 });       // devolve quantos levaram
h.raioEm(origem, direcao, 100);                       // { i, distancia, ponto } do primeiro que o tiro apanha, ou null
h.maisPerto(ponto, 20);  h.aVolta(ponto, 3);  h.ondeEsta(i);  h.vivos;  h.limpar();
h.sinal("morreu").ligar((i, de) => {});               // e nasceu, levou, atacou, saltou, acabaram
```

- Saltam o que a força do `salto` e a velocidade deixam. Com os valores de origem, um buraco de cerca de 3 m. `salto: 0` desliga.
  - Não sobem escadas. No ar não atacam nem se desviam. Quem morre no ar acaba de cair.
  - Se o modelo tiver uma animação de saltar, ela estica-se para durar o salto.
- Um `Projetil` acerta neles sozinho. Num tiro teu, compara `raioEm` com `jogo.fisica.raio`: ela diz se há uma parede antes.
- Os bonecos **não têm corpo na física**: não empurram caixotes nem ativam uma `Area`.
- Ao mudar de animação passam de uma pose para a outra em `mistura` segundos (0,2 por omissão; 0 muda de repente). De andar para correr, o pé continua onde ia.
- As contas vão para a placa gráfica quando há WebGPU (`h.naPlaca`). Sem ele fazem-se no processador, com o mesmo resultado.

| Medido neste PC (RTX 5060, 1280×720, robô da Ilha3D) | Processador | Com WebGPU |
| :-- | --: | --: |
| 5000 bonecos | 180 fps | 180 fps |
| 15 000 bonecos | 132 fps | 168 fps |

O modelo conta muito: usa menos de 2000 triângulos. Põe `sombraAte` baixo, porque cada boneco com sombra se desenha duas vezes.

### Contas na placa gráfica (`jogo.calculo()`)
Para o que é pesado de mais em JavaScript: milhares de coisas a olharem umas para as outras, grelhas, ondas, campos.
Usa WebGPU. O desenho continua em WebGL2.

```js
const g = await jogo.calculo();                        // null se o aparelho não tem WebGPU
if (g) {
  const pos = g.lista("vec4f", 8192, dados), vel = g.lista("vec4f", 8192);
  const andar = await g.conta({
    nome: "andar", listas: { pos, vel }, so: ["vel"],  // so: as que só se leem
    valores: { dt: "f32", vento: "vec3f" },            // no código: v.dt, v.vento
    codigo: `fn cada(i: u32) { pos[i] += vec4f(vel[i].xyz + v.vento, 0.0) * v.dt; }`,
  });
  andar.correr(8192, { dt, vento: [1, 0, 0] });        // cada(i), com i de 0 a 8191
  const p = await pos.ler();                           // chega 1 a 3 passos depois
}
```

- O código é WGSL. Um erro diz a linha do teu código.
- Tipos das listas: `f32`, `i32`, `u32`, `vec2f`, `vec4f`, `vec4u`, `vec4i`. Para muitos somarem no mesmo sítio: `g.contador(n)` e `atomicAdd(&lista[k], 1u)`.
- **Não leias uma lista onde outro `i` está a escrever.** Usa duas listas e troca-as: `conta.correr(n, valores, { pos: b, novo: a })`.
- **Não uses `await pos.ler()` a cada passo à espera do resultado.** Pede, continua o jogo, e usa-o quando chegar.
- **Tem sempre um caminho sem placa.** No emulador Android não havia WebGPU, e no Linux do AppBuilder também não. `g` é `null` nesses casos.
- Para poucas coisas não compensa: abaixo de uns milhares, o processador chega.

### Código que se lê (obrigatório)

Quem faz o jogo lê e muda o código dos jogos. Escreve-o para uma pessoa, como um guião bem feito do Godot. Código que só a IA percebe é um defeito, mesmo que funcione.

1. **Uma instrução por linha,** com 2 espaços de indentação e no máximo 120 letras por linha. Uma linha em branco entre métodos.
2. **Diz os tipos.** Campos da classe: `/** @type {number} */`. Parâmetros: `@param {number} dano`. O que se devolve: `@returns {boolean}`.
3. **O que se afina vai em `static propriedades`,** com `tipo`, `valor` e `rotulo`. Aparece no Inspetor. Não deixes números sem nome no meio das contas.
4. **Nomes inteiros,** em português, que digam o que é: `velocidadeDeCorrida`, e não `vc`. Só `x`, `y`, `z`, `i`, `dt` e parecidos podem ser curtos.
5. **Declara os campos no cimo da classe,** e não a meio de um método.
6. **Funções curtas,** até 60 linhas, com um assunto cada. Ficheiros até 500 linhas. Um guião por comportamento.
7. **A primeira linha diz para que serve o ficheiro.**
8. **Cada função tem por cima um bloco `/** */`** que diz o que ela faz, em frases. Só com `@param` não chega.
9. **Dentro das funções não há comentários.** O que importa vai no bloco por cima. Um bocado que pede explicação passa a ser uma função
   com bom nome, ou uma variável com bom nome. A exceção é um tipo: `/** @type {number} */`.
10. **Sem truques:** nada de `a && b()` em vez de `if`, de vários `? :` seguidos, nem de contas dentro dos argumentos.
11. **O que se vê fica na cena, não no código.** Nós, posições, cores e luzes vão em `.cena.json`. Assim quem faz o jogo muda-os no editor.

As regras valem para o código que se cria e para o que se edita: quem mexe num ficheiro antigo deixa-o a cumpri-las.

Antes de dizeres que acabaste, corre `oficina_codigo` no projeto. Só está pronto quando responder «Nada a dizer» nos ficheiros que escreveste. `oficina_codigo` com `arrumar: true` trata da indentação e das linhas: `const a = 1, b = 2;` e `abrir(), fechar();` ficam uma por linha. Compara o programa antes e depois, e não grava se deixasse de fazer o mesmo. Os nomes, os tipos e a divisão em funções são contigo.

```js
// Mau: funciona, mas ninguém o consegue mudar.
export default class extends Guiao { pronto() { this.v = 3; this.h = 100; } atualizar(dt) { const a = this.obter("../Jogador"), d = this.no.distancia(a); if (d < 8 && d > 1.5) { this.no.olharPara(...a.mundo); this.no.pos[2] -= this.v * dt; } } }
```

```js
// Um guarda que persegue o jogador quando ele chega perto.
import { Guiao } from "../motor/cena/index.js";

export default class Guarda extends Guiao {
  static propriedades = {
    velocidade: { tipo: "numero", valor: 3, min: 0, max: 20, rotulo: "Velocidade (m/s)" },
    distanciaDeVisao: { tipo: "numero", valor: 8, min: 0, max: 100, rotulo: "Vê até (m)" },
    distanciaDeParagem: { tipo: "numero", valor: 1.5, min: 0, max: 10, rotulo: "Para a (m)" },
  };

  /** @type {import("../motor/cena/index.js").No3D | null} */
  jogador = null;

  /** Guarda o nó do jogador, para não o procurar a cada passo. */
  pronto() {
    this.jogador = this.obter("../Jogador");
  }

  /** Persegue o jogador enquanto o vê. */
  atualizar(dt) {
    if (this.veOJogador()) this.perseguir(dt);
  }

  /**
   * Diz se o jogador está perto o bastante para o ver, e ainda longe para não lhe tocar.
   *
   * @returns {boolean}
   */
  veOJogador() {
    const distancia = this.no.distancia(this.jogador);
    return distancia < this.distanciaDeVisao && distancia > this.distanciaDeParagem;
  }

  /**
   * Vira-se para o jogador, sem inclinar a cabeça, e anda em frente.
   *
   * @param {number} dt Segundos deste passo.
   */
  perseguir(dt) {
    const [x, , z] = this.jogador.mundo;
    this.no.olharPara(x, this.no.mundo[1], z);

    const [frenteX, , frenteZ] = this.no.frente;
    this.no.pos[0] += frenteX * this.velocidade * dt;
    this.no.pos[2] += frenteZ * this.velocidade * dt;
  }
}
```

| GDScript | Aqui |
|---|---|
| `extends CharacterBody3D` | o nó é um `Personagem`; o guião faz `extends Guiao` e usa `this.no` |
| `@export var speed: float = 3.0` | `static propriedades = { velocidade: { tipo: "numero", valor: 3 } }` |
| `var health: int = 100` | `/** @type {number} */ vida = 100;` |
| `signal died` | `static sinais = ["morreu"]` |
| `func take_damage(amount: int) -> void:` | `/** @param {number} dano */ levarDano(dano) { }` |
| `_ready()`, `_process(delta)` | `pronto()`, `atualizar(dt)` |
| `$Player`, `get_node("../Player")` | `this.obter("../Jogador")` |
| `preload("res://x.tscn")` | `static precarregar = ["cenas/x.cena.json"]` |
| `await load(...)` a meio do jogo | `await this.carregar("cenas/x.cena.json")` |
| `cena.instantiate()` e `add_child()` | `this.instanciar("cenas/x.cena.json", { pos: [0, 0, 5] })` |
| `no.duplicate()` e `add_child()` | `no.clonar({ pos: [2, 0, 5] })` |
| `MeshInstance3D.new()` e `add_child()` | `this.no.juntar(new Malha("Caixa", { cor: "#cc3322" }))` |
| `queue_free()` | `no.libertar()` |
| `MultiMeshInstance3D` | nada a fazer: cópias iguais já se desenham todas numa só chamada |

### Criar coisas por código

```js
const faisca = this.instanciar("cenas/faisca.cena.json", { pos: this.no.mundo });   // de um ficheiro
const outro = this.obter("../Barril").clonar({ pos: [4, 0, 0] });                    // de um nó que já existe
const escondido = molde.clonar({ em: this.no, nome: "Tiro", props: { visivel: true } });
this.no.juntar(new Malha("Marca", { forma: "esfera", cor: "#ffcc00" }));             // do nada (importa Malha)
outro.libertar();                                                                    // e apagar
```

- `clonar()` leva os filhos, os grupos, as ligações da cena, o guião e as propriedades como estão agora. Fica junto do original, com outro nome (`Barril2`).
- O que o guião guardou em `this` não se copia: a cópia começa pelo seu `pronto()`. Um filho que o `pronto()` junta aparece duas vezes, uma da cópia e outra do `pronto()`: junta-o só se ainda não existir.
- Medido neste PC: clonar 3000 peças iguais leva 0,16 s e não acrescenta nenhuma chamada de desenho.
- Milhares de inimigos: nó `Multidao`. Milhares de faíscas, gotas ou folhas: nó `Particulas` com `naPlaca`.

### Guiões

```js
// guioes/cristal.js
import { Guiao } from "../motor/cena/index.js";

export default class extends Guiao {
  static propriedades = { voltas: { tipo: "numero", valor: 100, min: 0, max: 720, rotulo: "Graus por segundo" } };
  static sinais = ["apanhado"];
  static precarregar = ["cenas/faisca.cena.json"]; // só o que vais instanciar em jogo

  pronto() { this.ligar("entrou", (quem) => { if (quem.emGrupo("jogador")) this.apanhar(); }); }
  atualizar(dt) { this.no.rot[1] += this.voltas * dt; }
  apanhar() { this.emitir("apanhado"); this.no.libertar(); }
}
```

- Métodos que o motor chama: `pronto()`, `atualizar(dt)` a 60 por segundo, `desenhar(dt, alfa)` e `sair()`.
- `propriedades` aparecem no Inspetor e cada nó guarda os seus valores. Tipos: `numero`, `inteiro`, `sim`, `texto`, `cor`, `vetor`.
- Tens `this.no`, `this.jogo`, `this.input`, `this.arvore`, `this.obter("../Outro")`, `this.obter("/Do/Topo")`,
  `this.grupo("moedas")`, `this.ligar(...)`, `this.ouvir(window, "blur", fn)`, `this.emitir(...)`, `await this.esperar(2)`, `this.instanciar("cenas/x.cena.json", { pos })`, `await this.carregar("cenas/x.cena.json")`
  e `this.irPara("cenas/nivel2.cena.json")`.
- Para mexer um nó muda `no.pos`, `no.rot` e `no.escala` diretamente. Num corpo dinâmico ou personagem isso é um teletransporte.
- Para mudar outra propriedade usa `no.definir("cor", "#ff0000")`: refaz o que depende dela.
- Mudar a cor, a luz própria, a intensidade ou a opacidade é barato: pode ser a cada fotograma. Mudar o tamanho, a forma ou a textura refaz o nó.
- Um erro num guião diz o ficheiro, o nó e o método.
- `this.arvore.esperarPor(promessa)`, chamado em `pronto()` na primeira cena, atrasa o começo do jogo até a promessa acabar.

### Animador: a linha do tempo

O nó `Animador` muda propriedades de outros nós ao longo do tempo. Serve para portas, elevadores, luzes, câmaras, menus e cenas de história.
No editor, escolhe o Animador: a linha do tempo abre por baixo da vista. As animações ficam na cena, na propriedade `animacoes`:

```json
{ "abrir": { "duracao": 1.2, "ciclo": "nao", "pistas": [
  { "no": "../Porta", "prop": "pos", "chaves": [{ "t": 0, "v": [0, 0, 0], "c": "suave" }, { "t": 1.2, "v": [0, 3, 0] }] },
  { "no": "../Boneco", "tipo": "clip", "chaves": [{ "t": 0.4, "v": "acenar", "fade": 0.2 }] },
  { "no": "../Som", "tipo": "chamar", "chaves": [{ "t": 0.1, "metodo": "tocar", "dados": [] }] } ] } }
```

- `no` é o caminho a partir do Animador. Quando um nó muda de nome ou de sítio, os caminhos acertam-se sozinhos.
- `prop` é qualquer propriedade do nó. `"guiao:vida"` é a propriedade `vida` do guião desse nó.
- `ciclo`: `nao`, `repete` ou `vaivem`.
- `c` é a curva dessa chave até à seguinte: `linear` (por omissão), `suave`, `entrar`, `sair`, `mola`, `ressalto`, `continua` (passa pelas chaves sem parar),
  `salto` (muda de repente na chave seguinte) ou `[x1, y1, x2, y2]`, como no CSS. Texto, sim/não e opções mudam sempre de repente.
- Pista `clip`: começa uma animação de um `Modelo` ou de um `SpriteAnimado2D`. Aceita `velocidade` e `ciclo`; o `fade` só vale no `Modelo`.
- Pista `chamar`: chama um método do guião ou do nó, com os `dados`. Cada chamada acontece uma vez por volta, mesmo com poucos fotogramas por segundo.

```js
const a = this.obter("../Animador");
a.tocar("abrir");                              // { fade: 0.3, velocidade: -1, desde: 0.5, reiniciar: true }
a.tocar("abrir").depois("aberta");             // uma a seguir à outra
await a.sinal("acabou").esperar();             // sinais: «comecou» e «acabou», com o nome
a.misturar({ devagar: 0.3, depressa: 0.7 });   // duas ou mais ao mesmo tempo, por pesos
a.pausado = true; a.irPara(0.5); a.parar();    // a.atual, a.tempo, a.aTocar
```

- `mistura` é o tempo, em segundos, para passar de uma animação para a outra. Também parte do sítio onde o nó estava.
- `passo`: com `auto`, uma plataforma que empurra corpos avança com a física e o resto avança com a imagem.
- Num `CorpoDinamico` ou `Personagem`, mudar a posição é um teletransporte. Para uma plataforma ou uma porta usa `CorpoAnimado`.
- O Animador só muda as propriedades que têm chaves. Não anima a mesma propriedade com dois Animadores: manda o último.
- MCP: `oficina_cena_mudar` com `{op:"animar", no, animacao, dados}` põe, troca ou tira uma animação e avisa se um nó ou uma propriedade não existir.

### ArvoreDeAnimacao: as animações por estados

O nó `ArvoreDeAnimacao` escolhe uma animação por estados e regras, como o `AnimationTree` do Godot. Conduz um `Modelo`, um `SpriteAnimado2D` ou um `Animador`.
O alvo é a propriedade `modelo` («Alvo»). Vazia, procura no pai e dentro dele, por esta ordem: `Modelo`, `SpriteAnimado2D`, `Animador`.
Com um sprite e um `Animador` no mesmo pai, diz qual: `"modelo": "../Anim"`.
No editor, escolhe o nó: o quadro abre por baixo da vista. **Fazer a partir do modelo** liga parado, andar, correr, saltar e trepar pelos nomes das animações. Puxa a bola de uma caixa até outra para fazer uma passagem. **Experimentar** dá um cursor a cada valor e o boneco responde, sem correr o jogo.
Fica tudo na propriedade `grafo`:

```json
{ "valores": { "atacar": "gatilho", "armado": false },
  "camadas": [
    { "nome": "Corpo", "inicial": "chao",
      "estados": {
        "chao": { "mistura": "velocidade", "pontos": [{ "em": 0, "anim": "parado" }, { "em": 3, "anim": "andar" }, { "em": 6, "anim": "correr" }] },
        "ar": { "anim": "saltar", "ciclo": false } },
      "passagens": [
        { "de": "chao", "para": "ar", "quando": "nao noChao", "fade": 0.1 },
        { "de": "ar", "para": "chao", "quando": "noChao" } ] },
    { "nome": "Bracos", "ossos": ["spine_02"], "inicial": "nada",
      "estados": { "nada": {}, "golpe": { "anim": "golpe", "ciclo": false } },
      "passagens": [
        { "de": "nada", "para": "golpe", "quando": "atacar e armado", "fade": 0.1 },
        { "de": "golpe", "para": "nada", "noFim": true } ] } ] }
```

- **Estado:** `anim` toca uma animação (`ciclo`: por omissão repete). `mistura` com `pontos` junta várias conforme um valor. Com dois valores, `"mistura": ["lado", "frente"]` e `"em": [0, 3]`, serve para andar de lado e de costas. `velocidade` é um número ou o nome de um valor.
- **Passagem:** faz-se a primeira da lista que servir. `de: "*"` vale em qualquer estado. `noFim` espera que a animação acabe: só serve com `ciclo: false`. `fade` são segundos (0,2 por omissão).
- **Condição (`quando`):** `>`, `<`, `>=`, `<=`, `=`, `!=`, `e`, `ou`, `nao` e parêntesis. Compara valores com números, `sim` ou `nao`.
- **Valores:** um número, `true`, `false` ou `"gatilho"`. Um gatilho liga-se uma vez e apaga-se quando uma passagem o usa, ou ao fim de 0,3 s.
- **Dentro de um `Personagem`** já há `velocidade`, `frente`, `lado`, `sobe` (metros por segundo), `noChao` e `trepa`. O Personagem deixa de escolher as animações: manda a árvore.
- **Num `Inimigo`**, os gestos ligam o valor com o mesmo nome, se ele existir: `atacar`, `levar` e `morrer`.
- **Dentro de um `Personagem2D` ou `Inimigo2D`** há os mesmos valores (a árvore é irmã do sprite). Visto de cima, `frente` é para cima (+) ou para baixo (−).
  No `Inimigo2D` os gestos ligam-se no guião: `inimigo.sinal("atacou").ligar(() => estados.ligar("atacar"))`.
- **Camadas:** a primeira é o corpo todo. As outras só mexem os `ossos` que disseres e os filhos deles. Um estado vazio (`{}`) deixa ver o que está por baixo. `peso` vai de 0 a 1.

```js
const estados = this.obter("Corpo/Estados");
estados.por("armado", true);                   // muda um valor
estados.ligar("atacar");                       // liga um gatilho
estados.estado(); estados.estado("Bracos");    // onde está cada camada
estados.ir("ar", { fade: 0 });                 // vai já, sem esperar pelas regras
estados.sinal("mudou").ligar((estado, antes, camada) => {});
estados.sinal("acabou").ligar((estado, camada) => {});   // uma animação sem ciclo chegou ao fim
estados.definir("ligada", false);              // o modelo fica para o guião
```

O que muda conforme o alvo:

| | `Modelo` | `SpriteAnimado2D` | `Animador` |
|---|---|---|---|
| Mistura por pesos | mistura poses | mostra a de maior peso | mistura os valores |
| `fade` | sim | não se aplica | sim |
| Estado sem `ciclo` | repete | vale o `repetir` da animação | vale o `ciclo` da animação |
| Camadas | todas | só a primeira | só a primeira |

- `ciclo` no estado manda sempre. `noFim` pede `ciclo: false` no estado.
- Camadas a mais num sprite ou num `Animador` dão erro na consola. Usa outra árvore com outro `Animador`.
- Com um `Animador`, o que o estado não mexe volta ao repouso. Deixa `inicial` do `Animador` vazio quando há árvore.

- MCP: `oficina_cena_mudar` com `{op:"definir", no, props:{grafo}}`. Um grafo mal feito é recusado, com o sítio do erro. `oficina_verificar` diz as animações e os ossos que o modelo não tem.
- Provas: `node testes/testar-estados.mjs`, `testar-estados-quadro.mjs` e `testar-estados-2d.mjs`.

### Os ossos por cima da animação: pés, mão, cabeça e queda

São quatro nós que se põem **dentro do `Modelo`**. Mexem nos ossos depois da animação, nas duas físicas e também sem janela. Com `ligado` a falso não gastam nada. `peso` vai de 0 (só a animação) a 1.
Conhecem os esqueletos humanoides comuns (Mixamo, Mesh2Motion, Unreal, Blender). Noutro esqueleto, escreve os nomes dos ossos. Se faltar um osso, a consola diz qual.

| Nó | O que faz | O que se afina |
|---|---|---|
| `PesNoChao` | Assenta os pés em rampas, degraus e pedras, e baixa a anca se for preciso | `pernas`, `sobe`, `desce`, `inclina`, `naoPisa`, `ateLonge` |
| `MaoAgarra` | Leva uma mão a um nó ou a um ponto. Um nó por mão | `mao`, `alvo`, `desvio`, `larga`, `ossos` |
| `OlharPara` | A cabeça segue um alvo, sem passar do que um pescoço dá | `alvo`, `virar`, `levantar`, `baixar`, `rapidez`, `ossos` |
| `Ragdoll` | O modelo cai com a física, com juntas que têm limites | `aoMorrer`, `massa`, `atrito`, `travao`, `congela`, `ossos` |

```js
const mao = this.obter("Corpo/MaoAgarra");
mao.agarrar(this.obter("../Corrimao"), { desvio: [0, 0.9, 0] });   // ou um ponto: [x, y, z]
mao.largar();
const olhar = this.obter("Corpo/OlharPara");
olhar.olhar(inimigo);
olhar.desviar();
const ragdoll = this.obter("Corpo/Ragdoll");
ragdoll.cair({ empurrao: [0, 2, 5], osso: "cabeca" });             // em m/s, no mundo
ragdoll.sinal("assentou").ligar(() => ragdoll.levantar({ segundos: 0.8 }));
```

- **Pernas de um animal:** em `pernas`, «coxa, canela, pé, dedos; coxa, canela, pé, dedos», uma perna de cada vez.
- **Escadas:** o corpo do `Personagem` não sobe degraus. Põe uma rampa sem `Malha` na camada «rampas» e os degraus na camada «degraus». No `Personagem`, `atravessa: "degraus"`. No `PesNoChao`, `naoPisa: "rampas"`.
- **A mão** não fecha os dedos: isso é da animação. O que está longe de mais larga-se (`larga`).
- **O ragdoll ao morrer:** com `aoMorrer`, cai quando o `Personagem` ou o `Inimigo` emite `morreu`, e leva o empurrão do golpe. Se o `Personagem` reviver, volta à animação. Num `Inimigo`, `desaparece` diz quando o corpo sai.
- O `Personagem` vai com o corpo caído, e a câmara que o segue também. Enquanto está caído não anda nem choca.
- `ragdoll.pecas` dá os corpos e os nomes deles. `congela` tira-os da física depois de assentarem. Na física «real», cada ragdoll a cair custa uns 3 ms por passo: não faças cair dezenas ao mesmo tempo.

### Andar pela animação (root motion)

Sem isto, o `Personagem` anda à `velocidade` e os pés deslizam se ela não for a dos passos. No `Modelo`, a propriedade `andaPelaAnimacao` põe a animação a mandar:

- `nao`: como sempre.
- `pes`: para animações **no sítio** (Mixamo «in place», Quaternius). Mede quanto o pé assente empurra o chão.
- `osso`: para animações que **já vão para a frente** no ficheiro. O caminho sai da pose e passa para a personagem. `ossoDaRaiz` diz qual é o osso; vazio, procura-o. `raizRoda` faz o mesmo com as voltas.

No chão, a `velocidade` do `Personagem` deixa de contar: para andar mais depressa, usa outra animação ou muda a velocidade dela. No ar, manda o guião. As paredes param-no na mesma. Um `Modelo` sem `Personagem` anda sozinho. Com uma `ArvoreDeAnimacao`, o valor `velocidade` passa a ser a que se pede. Funciona sem janela, por isso o servidor e o jogador andam o mesmo.

- Uma animação parada, com `osso`, não anda: a consola avisa e sugere `pes`.
- Provas: `node testes/testar-ik-ragdoll.mjs` e `node testes/testar-andar-pela-animacao.mjs`.

### Mudar uma animação à mão: as poses

No editor, clica com o botão direito num `Modelo` e escolhe **Editar poses** (também está no Inspetor). O painel abre por baixo da vista.

1. Escolhe a animação, ou faz uma nova com o botão «+».
2. Leva a agulha ao instante que queres mudar.
3. Carrega num osso, na vista ou na lista, e roda-o com os anéis. Também podes escrever os graus.
4. Em **Muda**, diz até onde a mudança chega: só este instante, um bocado à volta, ou a animação toda.
5. Carrega em **Gravar**. O modelo original não muda: nasce um `-animado.glb` ao lado, e o nó passa a usá-lo.

- Uma animação gravada (mocap) tem 24 a 30 chaves por segundo. Mudar só uma dava um salto: por isso o painel começa com 0,25 s à volta.
- Num ciclo em que o fim é igual ao princípio, mudar o princípio muda também o fim.
- **Copiar pose** e **Colar pose** levam o corpo todo de um instante para outro.
- Teclas no painel: Espaço toca, as setas andam um fotograma, Shift com as setas salta de chave em chave, Delete tira a chave, Ctrl+Z desfaz.
- O que ficar por gravar volta a aparecer quando abrires outra vez essa animação, enquanto o editor estiver aberto.
- MCP: `oficina_animacao` faz o mesmo sem o editor. Diz os ossos e as chaves, e muda poses em graus nos eixos do modelo.
- Provas: `node testes/testar-poses.mjs` e `node testes/testar-poses-editor.mjs`.

### Cenas de interface: HUD, menus e inventário

Uma cena com a raiz `Ecra` é só interface. No editor abre numa vista 2D própria, sem 3D por trás. Por baixo está o `motor/ui/` (secção 17): os avisos, os modais e as janelas das cenas são o mesmo sistema.
Para a pôr no jogo, junta-a como cena dentro da cena principal: `{ "nome": "Hud", "cena": "cenas/hud.cena.json" }`. Uma peça que se repete (um botão de poção) também pode ser uma cena.

```json
{ "formato": 1, "raiz": { "tipo": "Ecra", "nome": "Hud", "props": { "tema": "recursos/principal.tema.json" }, "filhos": [
  { "tipo": "Coluna", "nome": "Vitais", "props": { "desvio": [20, 20], "fundo": "tema", "margem": 12 }, "filhos": [
    { "tipo": "Barra", "nome": "Vida", "props": { "vemDe": "vida", "texto": "{valor} / {maximo}" } } ] },
  { "tipo": "Botao", "nome": "Fogo", "props": { "canto": "baixo", "icone": "fogo", "texto": "", "dica": "Fogo", "medida": [56, 56], "tecla": "Digit1" } } ] } }
```

**Lugar.** `canto` diz a que canto, lado ou centro o nó se prende. `desvio` é a distância a essa borda, sempre para dentro. `medida` com 0 fica do tamanho do que tem dentro. Há `minimo`, `maximo` e `percento`.
Dentro de `Linha`, `Coluna` ou `Grelha`, quem dá o lugar é o contentor: ali contam a ordem na árvore, `crescer` e `alinhar`.

**Escala.** O `Ecra` é desenhado para `desenhado` (1280 × 720) e diminui em ecrãs mais pequenos, até `escalaMinima`. `zonaSegura` afasta-o do recorte da câmara e dos cantos redondos.

**Valores do jogo.** `vemDe` liga uma barra, um texto ou um campo a um valor:

```js
this.arvore.valores.vida = 45;                 // a Barra com vemDe "vida" mostra-o; não é preciso avisar
this.arvore.valores.volume;                    // um Deslizar com vemDe "volume" escreve aqui o que o jogador escolher
```

Também pode ser uma propriedade de um nó ou do guião dele: `"vemDe": "../Jogador.vida"`.

**Sinais.** `Botao`: `carregado`. `Barra`: `vazia`, `cheia`. `Lista`: `escolheu`. `Separadores` e campos: `mudou`. `CampoDeTexto`: também `confirmou`. `Janela`: `abriu`, `fechou`. Ligam-se no separador «Sinais e grupos» ou em `ligacoes`.
Para um botão abrir uma janela sem guião: `"ligacoes": [{ "sinal": "carregado", "para": "../Mochila", "metodo": "abrir" }]`.

**Entrar e sair.** `animacao`, `duracao` e `atraso` valem ao entrar e ao sair: `no.mostrar()` e `no.esconder()`. Uma `Janela` usa `abrir()`, `fechar()`, `alternar()` e `estaAberta`; com `pausar` o jogo para. Esc fecha-a, e as setas, o Tab e o comando andam pelos botões dela.

**Tema.** Um ficheiro `.tema.json` com cores, letra, molduras e os estados dos botões (normal, por cima, premido, desligado). Vários ecrãs usam o mesmo. Cria-se e muda-se no Inspetor do `Ecra`. Não é preciso CSS.

- Num telemóvel, a alavanca e os botões de toque (`toque` no `projeto.json`) ficam por cima da interface. A vista 2D mostra-os a tracejado: não ponhas botões debaixo deles.
- No editor, dentro de uma cena 3D, as janelas aparecem fechadas. Para as ver, abre a cena delas.
- `oficina_ver` com `aparelho`: `pc`, `deitado`, `alto`, `tablet` ou `todos` (os quatro lado a lado).

### Um tipo de nó teu

```js
import { No3D, P, registarTipo } from "./motor/cena/index.js";
class Porta extends No3D {
  static descricao = "Porta que abre.";
  static props = { abertura: P.numero(90, { min: 0, max: 180, unidade: "°" }) };
  construir() { /* cria o que o nó precisa; chamado outra vez quando uma propriedade muda */ }
  desconstruir() { /* desfaz */ }
}
registarTipo("Porta", Porta, "Física");
```

Põe o ficheiro em `modulos` do `projeto.json`. O editor passa a mostrá-lo em «Juntar nó».
O MCP também: `oficina_tipos` com `projeto` mostra-o, e `oficina_cena_mudar` aceita-o e valida as propriedades dele.

Para saber os tipos, o MCP importa os `modulos` num processo Node à parte. Esse processo só pode ler a pasta do projeto e tem 8 segundos.
Se um módulo falhar ou demorar, a resposta diz qual e porquê, e os outros tipos continuam a funcionar.
Lá não há ecrã: `document`, `matchMedia` e outros são de faz-de-conta. Regista os tipos ao abrir o módulo e deixa o desenho para `construir()`.

Para o editor, uma classe de nó pode ter ainda:

- `static marca = "luz"`: o símbolo na vista e na árvore.
- `riscos()`: devolve linhas de ajuda, `[[de, ate, "#cor"], ...]`. Só aparecem com o nó escolhido.
- `_mudarLeve(nome, antes)`: devolve `true` se mudaste só o que essa propriedade toca. O nó não é refeito, e pode ser animado a cada fotograma.
- Numa propriedade, `so: { modo: ["b"] }` mostra-a no Inspetor só quando `modo` é `"b"`; `menos: { modo: ["a"] }` esconde-a quando é `"a"`.
- `static prontos = { Nome: { prop: valor } }`: conjuntos de valores, no botão «Efeitos prontos».
- `static temLuz = true`: a cena já tem luz própria, e o editor não junta a dele.

Exemplo com onze tipos próprios: `../OficinaProjetos/FlorestaEncantada/nos/floresta.js`.

### Escolher a física: `"fisica"`

O jogo não muda: as funções são as mesmas nos três. Troca em Projeto, Definições, ou com `oficina_fisica`.

| Valor | Motor | Para quê | 200 corpos, por passo* |
|---|---|---|---|
| `jogo` | Rapier | jogos, sobretudo no telemóvel | 0,3 ms |
| `real` | a física da Oficina, em tempo real | simulação, máquinas, contas de energia | 2,6 ms |
| `preciso` | a mesma, com erro controlado | poucos corpos, resultado rigoroso | só 20 corpos: 0,5 ms |

\* Medido num PC de secretária (Ryzen 7 5700X), não no telemóvel. Um fotograma a 60 fps tem 16,7 ms ao todo.

Diferenças do `real` e do `preciso`: o cilindro é um prisma de 16 lados e o atrito entre dois corpos é a raiz do produto dos dois.
No `real` os corpos parados adormecem e quase deixam de custar. Pilhas altas são lentas no `preciso`.

Com juntas, a diferença é maior:

| | `jogo` | `real` |
|---|---|---|
| 75 kg numa corrente de peças de 1 kg | estica 6 cm em 6,5 m | 0,00 cm |
| Custo | baixo, quase não muda | cresce com o número de contactos nas peças da máquina |

No `real`, o motor de física divide o passo sozinho quando uma peça leve segura muito peso. Elos mais compridos e mais pesados custam menos.
Testes: `node testes/testar-fisica.mjs [jogo|real|preciso]` e `node testes/testar-juntas.mjs [jogo|real]`, na pasta da Oficina.

### Luz

- `Ambiente` tem a qualidade gráfica e os efeitos (secção 21).
- Luz indireta assada: menu Luz, «Assar luz indireta». É calculada uma vez e quase não custa nada em jogo. Assa outra vez se mudares a cena.
- Imagem com ray tracing: menu Luz. Usa o Light Render e dá uma imagem parada, não o jogo.

### Juntar malhas no jogo (`juntarNoJogo`)

Para editar peças à parte no editor (casas, muros, móveis) e desenhá-las em poucas chamadas no jogo, liga `juntarNoJogo: true` no nó pai (`No3D` ou subclasse) e escolhe `tamanhoZona` em metros (28 por omissão; 0 junta tudo numa só malha por material).
No editor as peças continuam separadas. No jogo, as malhas paradas lá dentro passam a poucas malhas, por material, sombra, emissivo e zona. As colisões fixas mantêm-se.

- **As peças continuam vivas.** Se um guião ou um `Animador` mexer, pintar, esconder ou apagar uma peça, ela sai da malha grande e desenha-se sozinha. Esconder e mostrar o nó inteiro não desfaz nada.
- **Só junta quando poupa chamadas.** Cópias iguais já são uma só chamada: ficam como estão.
- Materiais sem textura que só diferem na cor (os de um `.glb` do Blender) também se juntam.
- Ficam de fora: transparentes, corpos que se mexem, modelos com animação ou ossos, partículas, níveis de detalhe e materiais com `vertice()` ou `fragmento`. Uma classe tua que se mexe diz `static juntavel = false`.
- Peças criadas depois de a cena abrir só se juntam se chamares `no.juntarMalhas()`. `no.separarMalhas()` desfaz.
- `no._juntasResumo` diz quantas peças, malhas, zonas e chamadas (antes e depois, sem contar as sombras).
- Custo: a malha junta ocupa memória própria. Com um grão (`ruido`) no material, as manchas mudam de sítio.

### Nós geradores (`Gerador`)

Para conteúdo sorteado por semente (dungeons, cidades, salas), estende `Gerador` (em `motor/cena/index.js`) ou junta um nó `Gerador` com um guião que tenha `gerar(semente, rng)`.
`gerar(semente, rng)` pode ser `async` e junta filhos com `this.juntar(...)` ou devolve-os. `rng()` dá 0 a 1 e tem `entre`, `inteiro`, `escolher`, `chance`, `baralhar` e `pesado`.
Para criar nós com ficheiros (modelos, texturas, cenas), usa `await this.criar({ tipo: "Modelo", props: { ficheiro }, filhos: [] })` ou `await this.criar({ cena: "cenas/sala.cena.json" })`: lê o que faltar e devolve o nó. Num guião é `this.no.criar(...)`.
Só corre uma geração de cada vez. Se a semente mudar a meio, a que corria deita-se fora e começa outra. Num `gerar()` demorado, sai mais cedo com `if (this.velha) return;`.
Se `gerar()` falhar, não fica nada a meio: no editor vê-se o erro na árvore, no aparelho do jogador o jogo continua sem essa parte.
A cena guarda só os parâmetros (como `tema`, `nivel` e `semente`). No editor aparece o botão «Outra semente», o aviso «A gerar…» enquanto corre e os nós gerados na árvore só para leitura.

### Medir, orçamento, fugas e verificar cenas

- **Orçamento por projeto:** em `projeto.json`, `"orcamento": { "triangulos": 300000, "chamadas": 150, "memoriaMb": 256, "msCpu": 16.6 }`, ou em Projeto, Definições.
- **Painel Medir e diagnosticar:** carrega nos números da barra em baixo (ou Projeto, Medir e diagnosticar). Com o jogo a correr, mede o jogo, com guiões e física. Parado, mede a vista do editor.
  - Mostra ms de CPU e GPU, chamadas, triângulos e memória, e quanto gasta cada nó: ms de CPU (com os filhos e só dele), triângulos, objetos e chamadas. Carrega no título de uma coluna para ordenar.
  - Os ms são para 60 fotogramas por segundo: um passo (guiões e física) mais um desenho. Um ecrã de 180 não esconde o custo dos guiões.
  - Uma chamada dividida por vários nós conta a cada um a sua parte. As chamadas e os triângulos de cada nó são sem sombras.
  - A memória na placa conta malhas, texturas, sombras, imagens de trabalho e o ecrã.
- **Em código:** `__arvore.diagnostico()` devolve os mesmos números desde a última pergunta. A primeira resposta liga o medidor e ainda não tem tempos. Ao fim de 4 s sem perguntas desliga-se sozinho. Desligado não custa nada: `render.medirGpu` é `false` por omissão, e por isso `estatisticas.msGpu` é `null`.
- **Fugas:** o separador Fugas corre o jogo à parte, sem janela, com os guiões. Entra e sai da cena N vezes (3 a 30) e limpa a memória em cada volta. Conta o que fica vivo: texturas, malhas, buffers, shaders, memória na placa, nós, grupos, animações, luzes, modelos, corpos da física, elementos da página, ouvintes de eventos e memória do JavaScript. É fuga o que sobe em quase todas as voltas; a primeira volta não conta. Num jogo já aberto, `await __arvore.testarFugas(5)` faz o mesmo sem os ouvintes e sem a memória do JavaScript.
  - Um guião tem de desfazer o que fez fora do nó. Para eventos usa `this.ouvir(window, "blur", fn)`, que se desliga sozinho. Para a interface usa `criarInterface({ dono: this, ... })`. O resto desfaz-se em `sair()`: `setInterval`, elementos da página e texturas próprias.
- **Verificar cenas:** `oficina_verificar` no MCP (também com `medir: true` e `fugas: 5`), ou `node programa/nucleo/verificar.mjs <projeto>`. Valida tipos, propriedades, limites, nomes repetidos, ciclos de cenas e ficheiros em falta. Nos guiões, valida a sintaxe e as propriedades. Nas ligações e nas pistas «chamar» das animações, valida o nó, o método e o sinal.

### Depurar: parar o jogo e ver os valores

No editor, com o jogo a correr:
- **Pausar**, **Continuar** e **Avançar um passo** (1/60 s) mandam no tempo do jogo: guiões, física, animações e som. Não mexem em `jogo.pausado`. A lista ao lado muda a velocidade, de 10 % a 4 vezes.
- **Nós e valores** abre a árvore do jogo que está a correr, com os nós criados por código. Escolhe um nó para veres e mudares as propriedades dele e as variáveis do guião.
- O que mudas vale só nesta partida. A cena e o guião, em ficheiro, ficam como estão.
- **Um erro num guião** pára o jogo e abre o painel no nó que falhou, com os valores desse instante. Podes corrigir um valor e continuar. Também vale para um método `async` do guião que o motor chama (`pronto`, `atualizar`, o método de uma ligação). Um erro num `setTimeout`, ou num `async` que o teu código chama sem `await`, só aparece na Saída.

A IA faz o mesmo com passos do `oficina_jogar`:

```json
[
  { "pausar": true },
  { "avancar": 30 },
  { "ler": "Jogador" },
  { "ler": "Jogador", "campos": ["pos", "guiao.vida"] },
  { "mudar": { "no": "Jogador", "valores": { "pos": [0, 2, 0], "guiao.vida": 3 } } },
  { "pausar": false }
]
```

- Um nó diz-se pelo nome ou pelo caminho (`Salas/Porta`). `""` é a raiz da cena. As variáveis do guião levam `guiao.` antes, e as de um objeto separam-se com pontos: `guiao.estado.forca`.
- `ler` sem `campos` mostra só as propriedades diferentes do costume, e todas as variáveis do guião.
- Mudam-se números, textos, sim/não e vetores. Listas maiores, nós e outros objetos só se leem. Um campo privado (`#vida`) não se vê.
- Se um guião der erro, a resposta traz a mensagem e os valores do nó dele.
- Com o jogo parado, `esperar` e `tecla` não fazem o tempo andar.
- Não há pontos de paragem no código. Também não há depurador com duas janelas («Jogar a dois»).

### Testar

`oficina_ver` mostra a cena sem a correr. Com `de` escolhes o lado: `frente`, `tras`, `direita`, `esquerda`, `cima`, `perspetiva` ou `camara`. Com `no` foca um nó.
De frente, de trás, dos lados e de cima não há perspetiva nem névoa: servem para medir e alinhar. Para veres a névoa do jogo, usa `camara`.
Com `isolar: true` e `no`, vê-se só esse nó, com os filhos e as luzes da cena. Usa-o quando há outras peças à frente. No editor é a tecla I.
`modo` escolhe como se desenha: `completo` (igual ao jogo), `textura` (texturas com uma luz de trabalho), `solido` (cor lisa) ou `arame` (só as arestas, para ver a malha).
`sem: ["sombras", "nevoa", "particulas", "acabamento", "luzes"]` desliga partes no modo completo: serve para saber qual delas estraga ou pesa. No editor são os botões ao lado de «Isolar» e as teclas Alt+1 a Alt+4.
Um nó teu isola-se bem se guardar o que desenha em `this.objetos` ou noutra propriedade. Se não guardar, aparece também o que não é de nenhum nó.
`oficina_jogar` corre o jogo, carrega em teclas e devolve imagem, consola e números.
`window.__motor.estatisticas.fases` diz a que milissegundo acabou cada parte do arranque: `motor`, `ficheiros`, `nos`, `shaders` e `esperas`.
Nos testes, `window.__arvore.cena.obter("Jogador").pos` dá a posição de um nó.
Exemplos: `../OficinaProjetos/Ilha3D` (jogo pequeno), `../OficinaProjetos/Maquinas` (juntas e forças) e `../OficinaProjetos/FlorestaEncantada` (jogo grande, com nós próprios).
Em `../OficinaProjetos/Maquinas`, o robô trabalha sozinho e as outras duas máquinas são tuas.

## 24. Quando há um erro

| | Em desenvolvimento | No aparelho do jogador |
|---|---|---|
| Quando é | Oficina, `appbuilder serve`, `localhost` | app compilada, ou um site |
| Erro num guião ou num nó | o jogo pára e mostra o código. No editor, mostra os valores do nó (secção 23, Depurar) | essa peça desliga-se (`_desligado`). Os filhos dela e o resto do jogo continuam |
| Erro numa animação (`tween`) | o jogo pára | só essa animação acaba |
| Ficheiro, guião ou tipo em falta na cena | o jogo pára | a cena abre sem essa peça |
| Erro no ciclo (`jogo.atualizar`, física, desenho) | o jogo pára | perde-se esse fotograma. Se o erro se repetir cerca de meio segundo, aparece um ecrã simples, sem código, com «Recomeçar» |

- Para veres o que o jogador vê, junta `?jogador` ao endereço do jogo (ou `&jogador`).
- `jogo.desenvolvimento` diz em que modo estás. No `projeto.json`, `"desenvolvimento": true` ou `false` obriga.
- Lê os erros que o jogo aguentou em `jogo.registo.erros` e `jogo.registo.texto()`. Têm o ficheiro, o nó, o método e a pilha.
- Ficam os 50 últimos: numa app compilada em `registos/erros.json` (`AppBridge.fs`), num site em `localStorage["motor-erros"]`.
- `jogo.estatisticas.erros` conta-os sempre. O teste `appbuilder_verificar` continua a falhar se houver algum.
- Um guião desligado não volta sozinho: volta quando a cena abre outra vez.

**Avisos na consola.** O jogo continua, mas o que pediste não se fez:
- Uma medida, posição ou ângulo que não é um número (`NaN`, `undefined`, infinito): o nó fica sem corpo na física, e a mensagem diz o nó e o valor. O mesmo em `teleportar`, `mover`, `velocidade` e `impulso`: o pedido é ignorado.
- Um método teu chamado `pronto`, `atualizar`, `desenhar` ou `sair` com outros argumentos: o motor chama-o sozinho. Muda-lhe o nome.
- Numa propriedade, `{ valor: 4, min: 0 }` sem `tipo` vale: o tipo vem do valor.

## 25. O motor não se copia

O jogo não tem a pasta `motor/`, e não a deves criar. O código importa `./motor/index.js` na mesma: quem corre o jogo responde com o motor da Oficina, sempre o atual.

| Onde o jogo corre | Quem lhe dá o motor |
|---|---|
| no editor, em «Jogar», no telemóvel por QR, com `oficina_jogar` | o servidor da Oficina |
| compilado (`.exe`, `.apk`, Linux) | vai lá dentro: junta-se ao compilar |
| exportado para a Web («Exportar», «Web») | vai na pasta exportada, já sem Rust por compilar: põe-se num site tal como está |
| exportado («Projeto completo», `oficina_exportar`) | está na pasta exportada |
| no Node: um servidor, um teste ou um ensaio teu (secção 26) | `node ferramentas/motor.mjs correr <ficheiro.mjs>` |
| num browser, sem a Oficina aberta | `node ferramentas/motor.mjs servir <pasta>` (sem o Rust: só para jogos com `fisica: false`) |

O `motor.json`:

```json
{ "versao": "801ac224a8fb", "desde": "2026-12-27", "rust": ["fisica3d"], "modulos": [] }
```

- `versao` e `desde`: a versão do motor com que o jogo foi visto pela última vez, e o dia. A versão é uma conta feita ao conteúdo do motor. Se o motor mudou, o editor e `oficina_verificar` avisam. Joga o jogo; se está bem, anota: no editor, menu Projeto; no MCP, `oficina_motor` com `anotar: true`; na linha de comandos, `motor.mjs atualizar <pasta>`.
- `rust`: o que se compila. `["fisica2d"]`, `["fisica3d"]` ou `["fisicareal"]`; `[]` só com os voxels e o teu `jogo.rs`; `null` se o jogo não tem Rust nenhum. A física de um jogo com cenas muda-se nas Definições, que acertam isto.
- `modulos`: os módulos grandes que vão sempre na app, `"audio3d"` e `"vida"`. Os que o teu código importa descobrem-se sozinhos; só é preciso escrevê-los aqui se o endereço for montado no código.

Outros comandos:

```
node ferramentas/motor.mjs exportar <pasta> [destino]   # um projeto completo, que corre com «node correr.mjs» e compila sem a Oficina
node ferramentas/motor.mjs montar <pasta> <destino>     # só junta o motor e o Rust, sem compilar nada (é o que o appbuilder usa)
node ferramentas/motor.mjs passar <pasta> --ver         # um jogo antigo, com a sua cópia: o que é diferente do motor
node ferramentas/motor.mjs passar <pasta>               # tira a cópia, se ninguém mexeu nela. --aceitar: tira mesmo com ficheiros por explicar
node ferramentas/motor.mjs versao                       # a versão de agora do motor
node ferramentas/motor.mjs atualizar <pasta>            # anota no jogo a versão de agora. Num jogo com cópia, troca-a pela de agora
```

Um jogo com a sua própria pasta `motor/` usa essa, e não a da Oficina. É assim que um projeto exportado, ou um jogo antigo, continua a funcionar.
Se quiseres mesmo mudar o motor só para um jogo, exporta-o e trabalha na pasta exportada: deixa de receber as correções.

Um **servidor teu** que também serve a página do jogo não encontra `motor/` na pasta. Quando é a Oficina a arrancá-lo, a variável `OFICINA_MOTOR` diz onde está o motor, e os `import "./motor/…"` dele já funcionam.
Arrancado à mão, lê a pasta da Oficina em `~/.oficina/config.json` (campo `oficina`) e junta-lhe `motores/GameEngine/motor`. Dá sempre primeiro a pasta `motor/` do jogo, se existir: é o caso de um projeto exportado.

**Compilar** com `appbuilder` dentro da pasta do jogo também funciona: o comando junta o motor antes de enviar. Precisa de a Oficina ter sido aberta uma vez neste PC.
Com o MCP `oficina`: `oficina_motor` (como está, anotar, passar), `motor_atualizar` (juntar módulos), `oficina_exportar` e `oficina_compilar`, em vez dos comandos `node`.

## 26. Correr um jogo sem janela (`motor/sem-janela/`): um servidor que manda

Uma cena corre em Node, sem browser: os guiões, os sinais e a mesma física. Serve para um servidor decidir o que os monstros fazem num multijogador, e para ensaiar as regras de um jogo sem o abrir.

```js
// ensaio.mjs, na pasta do projeto
import { abrirJogo } from "./motor/sem-janela/index.js";

const jogo = await abrirJogo({ pasta: import.meta.dirname, cena: "cenas/arena.cena.json" });
jogo.ligar("Mau", "atacou", () => console.log("atacou aos", jogo.tempo, "segundos"));
jogo.obter("Jogador").comandar({ x: 0, y: 1, rumo: 0, botoes: ["correr"] });
jogo.avancar(60);                              // um segundo: 60 passos
console.log(jogo.obter("Jogador").mundo);      // [x, y, z]
jogo.fechar();
```

Corre-se com `node <Oficina>/motores/GameEngine/ferramentas/motor.mjs correr ensaio.mjs`. Num projeto exportado, só com `node ensaio.mjs`.
Precisa de um Node recente (experimentado no 26). O Rust vem da Oficina, já compilado, ou de `build/` num projeto exportado.

| | |
|---|---|
| `abrirJogo({ pasta, cena, aoErro, pararNoErro })` | sem `cena`, abre a principal do projeto |
| `jogo.avancar(n)` | `n` passos de 1/60 s, já. Os `await` dos guiões só continuam depois |
| `await jogo.deixarPassar(n)` | o mesmo, mas os `await` continuam entre os passos, como no browser |
| `jogo.passar(segundos)` | os passos que couberem nesse tempo; o resto fica para a próxima vez |
| `jogo.correr()`, `jogo.parar()` | sozinho, ao ritmo do relógio |
| `jogo.obter(nome)`, `jogo.grupo(nome)` | um nó, pelo caminho ou só pelo nome; os nós de um grupo |
| `jogo.ligar(no, sinal, fn)` | ouve um sinal. Devolve a função que o desliga. `jogo.passou` é o sinal do fim de cada passo |
| `await jogo.juntar(cena, { pos, nome, em })` | mete uma cena dentro da que está aberta. Para tirar: `no.libertar()` |
| `await jogo.irPara(cena)` | troca de cena |
| `jogo.jogo`, `jogo.arvore`, `jogo.cena` | o que os guiões têm em `this.jogo` e `this.arvore`, e a raiz |
| `jogo.fechar()` | acaba e devolve a memória |

### Mandar numa personagem

`personagem.comandar({ x, y, rumo, botoes })` faz o que faria um jogador com esses comandos, até à próxima chamada. Também funciona no browser. `comandar(null)` devolve-a ao teclado ou ao guião.

- `x` e `y` vão de -1 a 1: para o lado e para a frente. `rumo` é para onde olha a câmara do jogador, em graus.
- `botoes` são as ações com o botão em baixo: `["correr", "saltar"]`, e as tuas.
- No aparelho do jogador, `lerComandos(personagem)` devolve isto mesmo, pronto a enviar.
- O que vier mal feito conta como nada, e os eixos nunca passam de 1. O resto valida-o tu.
- Num guião da personagem, pergunta a `this.no.comandos.premido("atacar")`, e não a `this.input`: assim serve nos dois lados. `this.input` é o teclado, e num servidor ninguém carrega nele.

### Exemplo: uma arena por sala

O jogador é uma cena, `cenas/jogador.cena.json`, com um `Personagem` na raiz e no grupo `jogador`. A arena tem o chão, as paredes, a `Navegacao` e os `Inimigo` no grupo `monstros`.

```js
// servidor.mjs, na pasta do projeto
import { abrirJogo } from "./motor/sem-janela/index.js";
import { criarServidor } from "./motor/sem-janela/salas.js";

const PORTA = Number(process.env.PORT ?? 8123);

/** Uma sala: um jogo aberto, e a personagem de cada jogador. */
class Arena {
  constructor() {
    /** @type {Map<number, object | null>} A personagem de cada jogador. null enquanto se lê a cena dela. */
    this.jogadores = new Map();
    /** @type {import("./motor/sem-janela/index.js").JogoSemJanela | null} */
    this.jogo = null;
    /** @type {Promise<void>} */
    this.aberta = this.abrir();
    this.aberta.catch((erro) => console.error("a arena não abriu:", erro.message));
  }

  async abrir() {
    this.jogo = await abrirJogo({
      pasta: import.meta.dirname,
      cena: "cenas/arena.cena.json",
      aoErro: (erro, onde) => console.error(onde, erro.message),
    });
  }

  /** @param {{ id: number, nome: string }} jogador */
  entrou({ id }) {
    this.jogadores.set(id, null);
    this.criarPersonagem(id).catch((erro) => console.error("jogador", id, erro.message));
  }

  /** @param {number} id */
  async criarPersonagem(id) {
    await this.aberta;
    const personagem = await this.jogo.juntar("cenas/jogador.cena.json", { nome: `Jogador${id}` });
    if (this.jogadores.has(id)) this.jogadores.set(id, personagem);
    else personagem.libertar(); // saiu enquanto a cena se lia
  }

  /** @param {{ id: number }} jogador */
  saiu({ id }) {
    this.jogadores.get(id)?.libertar();
    this.jogadores.delete(id);
  }

  /**
   * O que um jogador pede.
   * @param {{ id: number }} jogador
   * @param {object} comandos
   */
  entrada({ id }, comandos) {
    this.jogadores.get(id)?.comandar(comandos);
  }

  /** @param {number} segundos */
  passo(segundos) {
    this.jogo?.passar(segundos);
  }

  /** @returns {object} O que todos recebem. */
  estado() {
    const jogadores = {};
    for (const [id, personagem] of this.jogadores) {
      if (personagem) jogadores[id] = verNo(personagem);
    }
    const monstros = {};
    for (const monstro of this.jogo?.grupo("monstros") ?? []) monstros[monstro.nome] = verNo(monstro);
    return { jogadores, monstros };
  }

  /** O último saiu. */
  fim() {
    this.aberta.then(() => this.jogo.fechar()).catch(() => {});
  }
}

/**
 * @param {object} no Um Personagem ou um Inimigo
 * @returns {{ pos: number[], rumo: number, vida: number }}
 */
function verNo(no) {
  const pos = no.mundo.map((valor) => Math.round(valor * 1000) / 1000);
  return { pos, rumo: Math.round(no.rot[1]), vida: no.vida };
}

const servidor = await criarServidor({ porta: PORTA, taxa: 20, rpc: false, mundo: () => new Arena() });
console.log(`servidor em ws://127.0.0.1:${servidor.porta}`);
```

No jogo, a cena que o jogador abre é o mesmo mapa **sem os monstros**, com este guião na raiz. `cenas/visto.cena.json` é só o aspeto de um boneco: o servidor é que sabe onde ele está.

```js
// guioes/na-rede.js
import { Guiao, lerComandos } from "../motor/cena/index.js";
import { Multijogador, criarSuavizador } from "../motor/net/index.js";

/** Em metros: a partir daqui, o lugar que o servidor diz ganha ao daqui. */
const LONGE_DEMAIS = 1.5;
/** De quantos em quantos passos se enviam os comandos: 20 vezes por segundo. */
const ENVIAR_DE = 3;

export default class NaRede extends Guiao {
  static precarregar = ["cenas/jogador.cena.json", "cenas/visto.cena.json"];
  static propriedades = {
    endereco: { tipo: "texto", valor: "ws://127.0.0.1:8123" },
    sala: { tipo: "texto", valor: "arena1" },
  };

  /** @type {object | null} A personagem deste aparelho. */
  eu = null;
  /** @type {Multijogador | null} */
  rede = null;
  /** @type {Map<string, { no: object, lugar: object }>} Os outros jogadores e os monstros. */
  vistos = new Map();
  /** @type {number} */
  passos = 0;

  async pronto() {
    this.eu = this.instanciar("cenas/jogador.cena.json");
    this.eu.controlado = true;
    this.rede = new Multijogador(this.endereco);
    this.rede.estado.ligar((estado) => this.receber(estado));
    await this.rede.entrar(this.sala, { nome: "Ana" });
  }

  atualizar() {
    this.passos++;
    if (this.passos % ENVIAR_DE === 0) this.rede.enviarEntrada(lerComandos(this.eu));
  }

  desenhar() {
    for (const { no, lugar } of this.vistos.values()) {
      const valores = lugar.ler();
      if (!valores) continue;
      no.pos = valores.slice(0, 3);
      no.rot = [0, (valores[3] * 180) / Math.PI, 0];
    }
  }

  /** @param {{ jogadores: object, monstros: object }} estado */
  receber({ jogadores, monstros }) {
    const { [this.rede.id]: meu, ...outros } = jogadores;
    if (meu) this.acertar(meu);
    const todos = { ...outros, ...monstros };
    for (const [quem, dados] of Object.entries(todos)) this.verOutro(quem, dados);
    for (const [quem, { no }] of this.vistos) {
      if (quem in todos) continue;
      no.libertar();
      this.vistos.delete(quem);
    }
  }

  /** @param {{ pos: number[], vida: number }} meu */
  acertar({ pos, vida }) {
    this.eu.vida = vida;
    const desvio = Math.hypot(...pos.map((valor, eixo) => valor - this.eu.mundo[eixo]));
    if (desvio > LONGE_DEMAIS) this.eu.teleportar(...pos);
  }

  /**
   * @param {string} quem
   * @param {{ pos: number[], rumo: number }} dados
   */
  verOutro(quem, { pos, rumo }) {
    if (!this.vistos.has(quem)) {
      const no = this.instanciar("cenas/visto.cena.json", { pos });
      this.vistos.set(quem, { no, lugar: criarSuavizador(0.12, [3]) });
    }
    this.vistos.get(quem).lugar.juntar([...pos, (rumo * Math.PI) / 180]);
  }

  sair() {
    this.rede?.sair();
  }
}
```

Para o editor arrancar o servidor, põe `"servidor": "servidor.mjs"` no `projeto.json`. A porta vem em `PORT`.

### O que funciona e o que fica parado

| Funciona | Fica parado, sem dar erro |
|---|---|
| guiões, sinais, grupos, `esperar`, `Temporizador`, `Area` | o desenho, as luzes, o `Ambiente` |
| corpos, juntas, `Personagem`, `mover()`, `Escada` | sons e música. O sinal «acabou» de um `Som` não chega |
| `Inimigo`, `Navegacao`, `Multidao`, `Projetil`, `Bocados` | `Particulas`, `Fumo`, `Cabelo`, `NevoaRasteira` |
| cenas dentro de cenas, `instanciar`, troca de cena | o `Liquido`: não corre e não faz boiar. A `Agua` faz |
| as animações dos modelos, e os golpes que dependem delas | a interface: escreve-se nela, mas ninguém carrega nos botões |

- Um guião pode mexer no que está parado e na página (`document`, `localStorage`). Não acontece nada.
- Um guião sabe que está num servidor por `this.jogo.semJanela`.
- **Um erro num guião** desliga esse guião e o jogo continua, como no aparelho do jogador. O erro vai para a consola e para `aoErro`. Para um ensaio, `pararNoErro: true` faz `avancar()` atirar o erro.
- Um erro dentro de um `setTimeout` de um guião não se apanha, e o Node acaba o programa. Usa `await this.esperar(…)`.
- Um ficheiro do projeto lê-se com `this.carregar("recursos/dados.json")`. O `fetch` de um caminho do projeto não funciona aqui.
- As definições e os jogos gravados ficam só na memória.
- `jogo.pausado = true` para o mundo todo. Num servidor não o uses.

### O mesmo resultado que no browser

O passo, os guiões e o `.wasm` da física são os mesmos. Com os mesmos comandos nos mesmos passos, as posições saem iguais (`testes/testar-sem-janela.mjs` compara-as, nas duas físicas). O que as pode separar:

- `Math.random()`: cada lado tem o seu.
- O mapa da `Navegacao` faz-se aos poucos, por tempo de relógio: pode ficar pronto uns passos antes ou depois.
- Os nós terem sido criados por outra ordem.

Por isso o servidor envia onde estão as coisas. Não contes com os dois lados a chegarem sozinhos ao mesmo sítio.

### Várias salas no mesmo programa

Cada `abrirJogo` tem a sua cena, a sua física e os seus nós. O que um guião guarda fora da classe, no cimo do ficheiro, é de todas as salas: guarda-o na classe ou em `this.arvore.valores`.
Todas correm no mesmo fio do Node. Se uma demorar, as outras esperam.

## 26. Adições recentes (27/12/2026)

### Nós novos
- **Física / Mundo:** `Raio` (`RayCast3D`: `direcao`, `comprimento`, `ligado`, `ignorarPai`, getters `colide`, `distancia`, `ponto`, `normal`, `corpo`, `no`, `atualizarAgora()`, sinais `entrou`/`saiu`).
- **Caminhos 3D e grelha:** `Caminho3D` (`pontos`, `fechado`, `suave`, `amostrar(t)`, `tangente(t)`, `comprimento()`, `pontoMaisProximo()`, `riscos()`), `SeguirCaminho` (`progresso`, `velocidade`, `ciclo`, `vaiEVolta`, `orientar`, `ligado`, sinal `chegou`) e `MapaDeGrelha` (`GridMap`: `tamanho`, `paleta`, `celulas`, `porCelula()`, `tirarCelula()`, `lerCelula()`, `limpar()`).
- **Ossos e rosto:** `OssoComMola` (mola amortecida com gravidade, `seguirVento` e `anguloMaximo` para rabo de cavalo, saia, capa e cauda) e `RostoVivo` (pestanejar automático + boca guiada por `fala` ou `ligarAnalisador()`).
- **Interface:** `Seguidor3D`, `Repetidor`, `Cor`, `Carta`, `Tabela` e `TextoRico` (`[b]`, `[i]`, `[u]`, `[s]`, `[cor=#rrggbb]`, `[tamanho=px]`, `[br]`, seguro contra XSS).

### Propriedades e APIs novas
- **Formas 3D (`Malha` e `render.malha`):** `toroide`, `prisma`, `tubo` e `fita`.
- **Interface existente:** `Ecra.escalaMaxima`, opção `escalaUi` («Tamanho da interface») nas Definições, `Painel.deslizar`, `Painel.molduraLargura`/`molduraCor`/`degrade`/`corFim`/`degradeAngulo`, `Botao.mostrarTecla`, `Barra` circular (`espessura`, `contorno`, `corContorno`), `Imagem` com `ficheiro.svg#simbolo`, `Deslizar` (`textoMin`, `textoMax`, `mostrarValor`), arrastar/largar e roda (`arrastavel`, `aceitaLargar`, sinais `arrastou`/`largou`/`rodou`), margem aplicada a filhos presos a cantos, geometria por variáveis CSS (`--uc-*`) e menu «Mudar teclas» opaco.
- **Entrada e cena:** `input.teclasMudaram`, `input.nomeDe()` prefere letras às setas, `cenaDeAbertura`/`tempoDeAbertura` e `globais` (*autoload*) no `projeto.json`, fallback `.wasm` de física no browser fora do `AppBuilder`, olho só no editor (`E.escondidosEditor`), régua ao selecionar 2 nós e botão «Ouvir som» no Inspetor.
- **Som:** `variacaoVolume`, `variacaoTom` e `variacoes` no nó `Som`; mesa de mistura em `motor/core/som.js` (`contexto()`, `criarBarramento()`, `porEfeito()` com `filtro`, `eco` e `compressor`, `limparEfeitos()`).
- **Animação e modelos:** `modelo.ciclo`, `modelo.velocidade`, `modelo.camadaAtual()`, `modelo.atualizar()`, `modelo.limites()`, `render.lote()`, `render.usar()`, `obj.juntarAoLote()`, e tabela Mixamo em `motor/r3d/mixamo.js`.
- **Línguas:** direção RTL automática (`lingua.direcao`, `document.documentElement.dir`), `tPlural(singular, plural, n, vars)` e `tContexto(contexto, texto, vars)`.
- **Dispersão, materiais e cinema:** `anisotropia` em `.material.json` / `Dispersao`, `seguirVento` em `Dispersao`, `render.cinema.grao`, `render.cinema.tom` (`"aces"` ou `"agx"`), `render.cinema.suavizar` (`""` ou `"fxaa"`), e leitura de `occlusionTexture` e extensões PBR (`clearcoat`, `sheen`, `ior`, `transmission`) em `gltf.js`.
- **Personagens realistas (shaders e malhas):**
  - `tipo: "olho"` em `pessoas.js` / `olho-glsl.js` (córnea nítida + escurecimento suave nas bordas/pálpebras; deteção automática para `eye__*`, `olho__*` e `eyeball*` e prop `materiaisDeOlho` no nó `Modelo`; zero texturas extras).
  - Verniz (`KHR_materials_clearcoat`, `VERNIZ`: `verniz`, `vernizRugosidade`) e veludo/penugem (`KHR_materials_sheen`, `VELUDO`: `veludoCor`, `veludoRugosidade`) no shader de pessoas (`pessoas-glsl.js` agora concatena blocos aditivos em vez de sobrescrever).
  - Pele (`pele-glsl.js`): `uPeleMais` expandido para `vec4` com micro-poros procedurais opcionais (`poros`, zero texturas extras) e brilho quente de penugem nas margens (`penugem`).
  - Oclusão de ambiente glTF (`occlusionTexture` → `OCLUSAO` em `shaders.js` / `desenho-programas.js`), multiplicando apenas a luz e reflexos de ambiente quando o material traz mapa de oclusão.
  - Quaterniões duais opcionais (`peleDupla: true` em `render.modelo()` e no nó `Modelo`) para preservar volume em pulsos/cotovelos torcidos (`PELE_DUPLA` em `shaders.js`, sem texturas extras).
  - Formas corretivas ligadas ao ângulo relativo de um osso: `modelo.formaPorOsso(forma, osso, deGraus, ateGraus, { eixo, pesoMax })` (e encaminhado no nó `Modelo`; override manual `forma()` tem prioridade e `null` devolve à corretiva).
- **Adições médias da lista Godot (`lerObj`, `convexoDe`, `ObstaculoNav`, cinema e editor):**
  - `lerObj(texto)` / `carregarObj(url)` em `motor/r3d/obj.js` (exportados por `motor/index.js`): leitura direta de `.obj` (vértices, UVs, normais, índices negativos, triangulação de n-gons e grupos).
  - `convexoDe(geo)` em `motor/cena/convexo.js`: envoltória convexa 3D (Quickhull incremental com fallback de caixa envolvente para malhas degeneradas).
  - `ObstaculoNav`: nó de obstáculo cilíndrico móvel evitado em tempo real por `Andador._desviar()`.
  - `render.cinema.sombraContacto` (sombras curtas de contacto em espaço de ecrã) e `render.cinema.movimento` (*motion blur* pela velocidade da câmara via reprojeção `uReproj`), ambos `0` por omissão e desligados em `"baixa"` / ortográfica.
  - `arvore.recarregarGuiao(ficheiro)`: *hot-reload* de um guião preservando o estado serializável dos nós que o usam.
  - Menu **Projeto** no editor (`programa/editor/ferramentas-godot.js`): **Mapa de teclas** (`entradas` com captura), **Traduções** (`textos/*.json`), **Renomear símbolo** (palavra inteira em `guioes/*.js`) e **Ajuda dos nós** (pesquisável a partir de `E.tipos`).
- **Rede:**
  - `SincronizadorRede`: nó de multijogador por salas (servidor `motor/sem-janela/salas.js`), com `endereco`, `sala`, `taxaHz`, `ligar()`, `sincronizar(no, props, chave)`, `enviar(tipo, dados)` e sinais `ligou`/`desligou`/`entrou`/`saiu`/`mensagem`/`erro`.
- **Iluminação avançada em tempo real (32 luzes, 4 focos com sombra, SSGI):**
  - `MAX_LUZES` subiu de `8` para **`32`** luzes simultâneas (o ciclo no fragment shader só itera até `uContagem.x`).
  - `MAX_FOCOS_SOMBRA` subiu de `2` para **`4`** focos com sombra em simultâneo, desenhados num atlas **`2×2`** único (`uMapaFoco0`, libertando a unidade de textura 3). Em `alta`/`ultra` o atlas tem `2048×2048` (`1024×1024` por foco); em `normal`/`baixa`, `1024×1024` (`512×512` por foco).
  - **Luz rebatida em tempo real (SSGI):** `Ambiente.luzRebatida` (`0..2`, omissão `0`) ou `render.cinema.luzRebatida` calcula luz indireta colorida a 24 amostras estratificadas em espaço de ecrã (HDR `alta`/`ultra`, desligada em `"baixa"` / ortográfica).
  - **Sombra 360° de luz de ponto:** `LuzPonto.sombra = true` (ou `render.luz({ tipo: "ponto", sombra: true })`) usa um atlas `3×2` em `uMapaPonto` (unidade 3, alocação sob demanda: `1536×1024` em `alta`/`ultra`, `768×512` em `normal`/`baixa`).
  - **Nitidez:** `render.cinema.nitidez` (0 a 1) realça as bordas sem mudar as cores das superfícies lisas.
  - **Névoa volumétrica iluminada pelas luzes:** com `ar.raios > 0`, `fsRaios` agora acumula também espalhamento das até 8 luzes de ponto/foco mais próximas (funciona mesmo sem sol).
- **Vidro e anti-cintilação GGX:**
  - `TRANSMISSAO` (`KHR_materials_transmission` + `KHR_materials_ior`) em `pessoas-glsl.js` / `pessoas.js`: Fresnel Schlick pelo índice de refração (`ior`), transparência e brilho físico (0 texturas extras).
  - Anti-cintilação especular em `shaders.js` (`Q_GGX`): alarga a rugosidade pela variância geométrica das normais (`dFdx`/`dFdy`) em arestas finas/longínquas.
