# Aspeto do editor

Ferramenta de trabalho, não montra. A cena ocupa o centro e a interface cala-se à volta. A disposição é a do Godot.

## Disposição

- Em cima: menus à esquerda, jogar e compilar à direita.
- À esquerda: árvore da cena e, por baixo, os ficheiros.
- Ao centro: separadores, vista 3D ou código, e a Saída no fundo. Entre os dois abre a linha do tempo (ao escolher um Animador), o quadro dos estados (numa ArvoreDeAnimacao) os Movimentos ou as Poses (num Modelo), nunca dois.
- Quando a vista mostra uma animação e não a cena, a barra da vista di-lo, e «Parar» ou Esc volta à cena.
- Modos de vista: quatro botões juntos na barra da vista. «Mostrar» ganha um ponto quando há partes desligadas, e a dica diz quais. A escolha fica guardada por projeto.
- O que fica aberto para fora (a rede, o servidor do projeto) tem um botão amarelo em cima, com nome, enquanto durar. Carregar nele leva a fechar.
- Cenas de interface: a mesma vista passa a 2D e a barra troca as ferramentas do 3D pelo aparelho, «ver os quatro tamanhos», zoom e «Ajustar». Laranja: escolhido. Amarelo: guias. Azul: distância à borda a que está preso. Tracejado: zona segura e controlos de toque.
- À direita: Inspetor.
- Com o jogo a correr: na barra dele, parar, avançar um passo e a velocidade. «Nós e valores» abre um painel à direita do jogo, com a árvore em cima e os valores em baixo. Um erro abre-o sozinho.

## Cores (`estilo.css`, `:root`)

| Variável | Valor | Uso |
|---|---|---|
| `--fundo` | `#171a20` | atrás de tudo |
| `--painel`, `--painel-2` | `#22262e`, `#2c313b` | painéis e barras |
| `--campo` | `#191c22` | onde se escreve |
| `--linha`, `--linha-forte` | `#3b424f`, `#59616f` | separações e contornos |
| `--texto`, `--fraco` | `#e6e9ef`, `#a9b1bf` | texto |
| `--acao` | `#ffa64d` | o que está escolhido e a ação principal |
| `--certo`, `--aviso`, `--erro` | `#7ed957`, `#ffd166`, `#ff8a8f` | estados |
| `--x`, `--y`, `--z` | `#ff7b82`, `#93df72`, `#7fabff` | eixos, sempre estas três |

O laranja só marca escolha e ação. Não o uses para enfeitar.

## Regras

- Letra: Segoe UI. No código: Cascadia Code.
- Todas as cores vêm das variáveis. Não escrevas cores soltas.
- Cada botão só com ícone tem dica e nome para leitores de ecrã.
- Tudo o que se faz com o rato tem de se poder fazer com o teclado.
- Os textos dizem a ação («Assar luz indireta») e os erros dizem o que fazer a seguir.
- Uma cor nunca é o único sinal: junta ícone ou texto.
- Sem sombras grandes, sem vidro fosco e sem animações de entrada.
