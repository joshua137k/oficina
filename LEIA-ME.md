# Oficina

Um programa para fazer jogos 3D e apps. Tem editor, motor gráfico e física, e abre no browser.

O editor trabalha com cenas, nós, um Inspetor, guiões em JavaScript e sinais. Quem já usou o Godot reconhece-o.

**Esta é uma versão de teste.** Guarda cópias do que fizeres.

## Começar

1. Instala o [Node.js](https://nodejs.org) 22 ou mais recente. É a única coisa de que precisas.
2. Descompacta a Oficina numa pasta tua.
3. No Windows, faz duplo clique em `start.cmd`. Noutro sistema, corre `node programa/nucleo/nucleo.mjs`.
4. Carrega em «Projeto novo», escolhe «Jogo com cenas» e carrega em F5 para jogar.

Os projetos ficam em `OficinaProjetos`, no Ambiente de Trabalho. Cada projeto só tem o que é teu.

## Exportar

| Para | O que precisas | O que sai |
|---|---|---|
| **Web** | nada | uma pasta com HTML e a mesma pasta num `.zip` |
| **Windows** | instalar ferramentas, uma vez (cerca de 90 MB) | um `.exe` |
| **Android** | instalar ferramentas, uma vez (cerca de 600 MB) | um `.apk` assinado |

### Web

Carrega em «Exportar» e em «Web». Envia a pasta para qualquer alojamento de sites. Também funciona dentro de uma subpasta.
Para experimentar no teu PC, usa «Abrir no browser»: com dois cliques no ficheiro, o browser bloqueia o jogo.

### Windows e Android

1. Num PC com Windows, faz duplo clique em `install-compiler.cmd`.
2. Escolhe Windows, Android ou os dois. O programa mostra o que vai descarregar, de onde e quanto ocupa, e só depois pergunta.
3. Para o Android, a Google mostra a licença do SDK. Lê-a e aceita-a tu.
4. Na Oficina, carrega em «Exportar» e escolhe o alvo.

Tudo se passa no teu PC: nada é enviado para um servidor. As ferramentas vêm dos sites de quem as faz (go.dev, python.org, Adoptium, Gradle e Google) e ficam em `.oficina/compilador`, na tua pasta de utilizador. Para as tirar, apaga essa pasta.

**Antes de a apagares, guarda uma cópia da pasta `certs`.** Tem a chave que assina os teus `.apk`. Sem ela, o Android não aceita atualizações das apps que já deste a outras pessoas.

O Windows pode avisar que o `.exe` é de um editor desconhecido, porque não está assinado.

## Com uma IA

A Oficina tem um servidor MCP. Uma IA vê e muda as mesmas cenas que tu, e o editor aberto mostra logo a mudança.
No Claude Code:

```
claude mcp add --scope user oficina -- node "<pasta da Oficina>/programa/nucleo/mcp.mjs"
```

## Onde está o quê

| Pasta | O que é |
|---|---|
| `programa/editor/` | a interface. Regras visuais em `DESIGN.md` |
| `programa/nucleo/` | o servidor local, os projetos, as cenas, as exportações e o MCP |
| `programa/compilador/` | faz o `.exe` e o `.apk`. Guia do `app.json` no `README.md` dele |
| `motores/GameEngine/` | o motor, os exemplos e o guia (`docs/GUIA.md`) |
| `motores/Fisica/` | a física «real», em Rust |
| `motores/Simulacao/` | parâmetros, gráficos e CSV para simulações |
| `motores/Luz/` | o programa que calcula a luz indireta de uma cena (só Windows) |
| `testes/` | os testes |

O que a engine faz e os limites dela: `O-QUE-A-ENGINE-FAZ.md`.

## Limites

- Não há editor de cenas em 2D: um jogo 2D faz-se por código.
- Não compila para iPhone nem Mac.
- Alguns testes precisam de peças que não vêm aqui, e falham.

## Ajudar

Lê o `CONTRIBUTING.md`. O que é de outras pessoas, e com que licença, está em `THIRD-PARTY-LICENSES.md`.
