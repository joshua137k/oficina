# Aspeto do editor — Dark Studio Pro

Ferramenta de trabalho, não montra. A cena ocupa o centro e a interface cala-se à volta. A disposição é inspirada no Godot 4 e Blender.

## Disposição

- Em cima: ícone e nome do projeto + menus à esquerda; controlos de jogo e compilação à direita.
- À esquerda: árvore da cena (com marcação roxa para nós herdados de sub-cenas) e, por baixo, os ficheiros.
- Ao centro: separadores com indicador ativo, vista 3D/2D ou código, e a Saída/Medir no fundo. Entre os dois abre a linha do tempo (`Animador`), o quadro dos estados (`ArvoreDeAnimacao`), os `Movimentos` ou as `Poses` com pista de eventos (num `Modelo`), nunca dois.
- Quando a vista mostra uma animação e não a cena, a barra da vista di-lo num destaque âmbar, e «Parar» ou `Esc` volta à cena.
- Modos de vista: quatro botões juntos na barra da vista. «Mostrar» ganha um ponto quando há partes desligadas, e a dica diz quais. A escolha fica guardada por projeto.
- O que fica aberto para fora (a rede, o servidor do projeto) tem um botão amarelo em cima, com nome, enquanto durar. Carregar nele leva a fechar.
- Cenas de interface: a mesma vista passa a 2D e a barra troca as ferramentas do 3D pelo aparelho, «ver os quatro tamanhos», zoom e «Ajustar». No Inspetor, «Preso a» inclui grelha visual 3×3. Laranja: escolhido. Amarelo: guias. Azul: distância à borda. Tracejado: zona segura e controlos de toque.
- À direita: Inspetor.
- Com o jogo a correr: na barra dele, parar, avançar um passo e a velocidade. «Nós e valores» abre o Depurador à direita do jogo, com a árvore em cima e os valores em baixo. Um erro abre-o sozinho.

## Cores (`estilo.css`, `:root`)

| Variável | Valor | Uso |
|---|---|---|
| `--fundo-baixo` | `#13161b` | base profunda atrás dos painéis e barra de topo |
| `--fundo` | `#171a20` | fundo do palco/viewport |
| `--campo` | `#191c22` | campos rebaixados onde se escreve |
| `--painel` | `#22262e` | painéis acoplados |
| `--painel-2` | `#2c313b` | cabeçalhos, barras e botões secundários |
| `--painel-3` | `#353b47` | hover e superfícies elevadas |
| `--linha-suave`, `--linha`, `--linha-forte` | `#2b303a`, `#3b424f`, `#59616f` | bordas técnicas de 1 px e contornos |
| `--texto`, `--fraco` | `#e6e9ef`, `#a9b1bf` | texto principal e secundário |
| `--acao`, `--acao-fundo` | `#ffa64d`, `#3a2a1a` | seleção ativa e ação principal (âmbar cirúrgico) |
| `--de-dentro`, `--de-dentro-fundo` | `#b388ff`, `#281e3d` | nós herdados de sub-cenas |
| `--certo`, `--aviso`, `--erro` | `#7ed957`, `#ffd166`, `#ff8a8f` | estados |
| `--x`, `--y`, `--z` | `#ff7b82`, `#93df72`, `#7fabff` | eixos 3D, sempre estas três |

O laranja só marca seleção ativa e ação principal. Não o uses para enfeitar.

## Regras

- Letra: Inter / Segoe UI. No código e números tabulares: JetBrains Mono / Cascadia Code.
- Todas as cores vêm das variáveis. Não escrevas cores soltas.
- Cantos técnicos: 4 px em controlos compactos, 6 px em botões/campos/painéis, 8 px em cartões, 10 px em diálogos.
- Transições mecânicas rápidas (100 ms ease-out), sem vidro fosco nem sombras pesadas.
- Cada botão só com ícone tem dica e nome para leitores de ecrã.
- Tudo o que se faz com o rato tem de se poder fazer com o teclado.
- Os textos dizem a ação («Assar luz indireta») e os erros dizem o que fazer a seguir.
- Uma cor nunca é o único sinal: junta ícone ou texto.
