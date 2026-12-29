# O que a engine faz

Escrito a 27/12/2026. Substitui as listas e auditorias antigas.

Este ficheiro diz o que há para começar um jogo. Não é uma lista de coisas por fazer: o que faltar descobre-se a fazer o jogo,
e anota-se no `FALTAS-DO-JOGO.md`.

Como se usa cada peça: `motores/GameEngine/docs/GUIA.md`. Como se abre e compila: `README.md`.

## A regra

A engine dá o que é genérico. O que é próprio de um jogo programa-se nesse jogo (um veículo, um chefe, uma barra de vida).

## O que há, por área

### Editor
Árvore de nós, Inspetor, vista 3D com formas de colisão, encaixe em passos ao mover (tecla Y), escolher vários nós, copiar,
colar, duplicar, desfazer e refazer, cenas dentro de cenas com mudanças nos filhos, sinais, grupos, procurar e substituir,
quatro modos de vista, régua, esconder um nó só no editor, mapa de teclas, traduções, renomear um símbolo, ajuda dos nós,
ouvir um som, medir desempenho e fugas, verificar cenas, jogar no browser, no telemóvel por QR e com duas janelas.
Nós que ficam entre cenas declaram-se em `globais`, no `projeto.json`.

### Código e depuração
Guiões em JavaScript com completar e arrumar código, consola, erros com o nome do nó e do ficheiro, avisos para erros calados,
Rust compilado para o que é pesado, contas na placa gráfica. Depurador no editor e pelo `oficina_jogar`: parar o jogo, avançar
um fotograma, mudar a velocidade do tempo, ver e mudar os nós e os guiões a correr. Recarregar um guião sem perder o estado.

### Mundo 3D
Formas simples (também toroide, prisma, tubo e fita), modelos `.glb` e `.obj`, terreno esculpido e pintado, espalhar milhares
de objetos, mundo aos bocados, geradores com semente, juntar malhas, LOD, não desenhar o que está tapado, decalques,
caminhos (`Caminho3D`, `SeguirCaminho`) e peças por grelha (`MapaDeGrelha`).

### Luz e imagem
Sol com sombra perto e longe; até 32 luzes; até 4 focos e 1 luz de ponto com sombra ao mesmo tempo; céu em gradiente ou foto
`.hdr`; névoa, névoa rasteira, raios de sol e das lâmpadas; oclusão ambiente; reflexos de ecrã; sondas de reflexo; luz assada
em sondas; luz rebatida em tempo real (`luzRebatida`); sombra de contacto; halo; tons ACES e AgX; vinheta; correção de cor;
desfoque de foco e de movimento; suavização MSAA e FXAA; nitidez; vidro, verniz e veludo; efeito de ecrã próprio; materiais
com shader GLSL; ecrã dividido.

O motor desenha em WebGL2.

### Física e movimento
Corpos fixos, móveis e animados, personagem, áreas, juntas com motores, camadas, raios (nó `Raio`), malhas de colisão,
formas convexas a partir de um modelo (`convexoDe`), três níveis de precisão, simulações à parte, ragdoll.

### Animação
Animações dos modelos, linha do tempo, estados com painel, mistura por pesos e em plano, edição de poses, caras,
IK (pés no chão, mão que agarra, cabeça que olha), andar pela animação, ossos com mola (`OssoComMola`),
rosto que pestaneja e mexe a boca (`RostoVivo`), movimentos do Mixamo, cabelo em fios.

### Interface
Ecrãs, painéis, janelas, texto e texto com cores e negritos, imagem, botões, barras, linhas, colunas, grelhas, margens,
separadores, lista que rola, tabela, carta, cena-modelo repetida a partir de dados, interface presa a um ponto 3D, arrastar e
largar, deslizar, caixa de texto, interruptor, seletor, cor, temas, legendas, menus prontos, letreiros.

### Navegação e inimigos
Mapa de por onde se anda lido da colisão, com saltos, quedas e escadas; `irAte`; obstáculos que se mexem (`ObstaculoNav`);
inimigos com visão e audição; multidões de milhares que não se atravessam.

### Som
Canais de música, efeitos e voz, mesa de mistura com eco, filtro e compressor, variações ao acaso, som 3D com distância,
acústica da sala, Doppler, som atrás de paredes, legendas.

### Comandos
Teclado, rato, comando com zona morta, toque com alavanca no ecrã, vibração, quatro jogadores, mudar teclas no jogo.

### Rede
HTTP, WebSocket, salas (`Multijogador` e o nó `SincronizadorRede`), servidor com autoridade e previsão, cena a correr sem janela
num servidor.

### Textos e línguas
Traduções, escolha de língua, plurais, contexto da frase, línguas da direita para a esquerda.

### Exportar
Web (uma pasta com HTML e a mesma num `.zip`, para qualquer site, também numa subpasta), `.exe` de Windows, `.apk` de Android, binário de Linux e o projeto completo com o motor.

### Água, fogo e vida
Água, líquido, fogo, fumo, vento e pegadas como nós. Terreno gerado. Clima, plantas, animais e ecossistemas (VIDA).

## Limites conhecidos

### Modelos
- Recusa texturas KTX2 e `.glb` com Draco ou meshopt. `.fbx` e `.blend` passam pelo Blender.
- Sem transição suave de LOD nem impostores; sem LOD em modelos com ossos.

### Editor e plataformas
- As cenas com editor são só em 3D. Um jogo 2D faz-se por código.
- Compilar para Windows e Android só se faz num PC com Windows.
- A exportação Web não abre com dois cliques no ficheiro: o browser bloqueia-a. Precisa de um site, ou do botão «Abrir no browser».
- Ficaram fora do plano: iOS, macOS, consolas, Google Play e assinatura no Windows.

### Física (`motores/Fisica/README.md`)
- O FEM dobra mal: a viga sai cerca de 25 % rija de mais.
- O teste do ar a Ra 1e6 falha: 3,21 % para um limite de 3 %.
- A asa não entra em perda.
- A água por partículas erra a pressão em 4 a 8 % e não corre em tempo real com muitas.
- Com 200 corpos soltos, é cerca de 8 vezes mais lenta do que o Rapier.
- O pneu toca num só ponto; o carro de conduzir não amolga.
- A ventoinha é um disco que empurra; os sólidos ficam em degraus do tamanho da célula.
- O som é só o de uma barra solta.

### Simulações (`motores/Simulacao/README.md`)
- Só há um método pronto: a difusão. A física em Rust não está ligada ao painel.
- Um só núcleo do processador; escalas lineares; até 8 séries; sem mapas 2D.
- Um projeto antigo não recebe as mudanças de `sim/`.
