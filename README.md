# Oficina

A program for making 3D games and apps. It has an editor, a graphics engine and physics, and it opens in your browser.

The editor works with scenes, nodes, an Inspector, JavaScript scripts and signals. If you have used Godot, you will recognise it.

**This is a test version.** Keep copies of your work.

**The editor, the guide and the code are in Portuguese.** Em português: [LEIA-ME.md](LEIA-ME.md).

## Get started

1. Install [Node.js](https://nodejs.org) 22 or newer. It is the only thing you need.
2. Unzip Oficina into a folder of your own.
3. On Windows, double-click `start.cmd`. On other systems, run `node programa/nucleo/nucleo.mjs`.
4. Click «Projeto novo» (new project), choose «Jogo com cenas» (game with scenes) and press F5 to play.

Projects are saved in `OficinaProjetos`, on your Desktop. Each project only holds what is yours.

## Export

| For | What you need | What you get |
|---|---|---|
| **Web** | nothing | a folder with HTML, and the same folder as a `.zip` |
| **Windows** | install some tools, once (about 90 MB) | an `.exe` |
| **Android** | install some tools, once (about 600 MB) | a signed `.apk` |

### Web

Click «Exportar», then «Web». Upload the folder to any web host. It also works inside a subfolder.
To try it on your PC, use «Abrir no browser» (open in the browser): if you double-click the file, the browser blocks the game.

### Windows and Android

1. On a Windows PC, double-click `install-compiler.cmd`.
2. Choose Windows, Android or both. The program shows what it will download, from where and how much space it takes, and only then asks.
3. For Android, Google shows the SDK licence. Read it and accept it yourself.
4. In Oficina, click «Exportar» and choose the target.

Everything happens on your PC: nothing is sent to a server. The tools come from the sites of the people who make them (go.dev, python.org, Adoptium, Gradle and Google) and are kept in `.oficina/compilador`, in your user folder. To remove them, delete that folder.

**Before you delete it, keep a copy of the `certs` folder.** It holds the key that signs your `.apk` files. Without it, Android refuses updates to the apps you have already given to other people.

Windows may warn that the `.exe` comes from an unknown publisher, because it is not signed.

## With an AI

Oficina has an MCP server. An AI sees and changes the same scenes as you, and the open editor shows the change at once.
In Claude Code:

```
claude mcp add --scope user oficina -- node "<Oficina folder>/programa/nucleo/mcp.mjs"
```

## What is where

| Folder | What it is |
|---|---|
| `programa/editor/` | the interface. Visual rules in `DESIGN.md` |
| `programa/nucleo/` | the local server, projects, scenes, exports and the MCP server |
| `programa/compilador/` | makes the `.exe` and the `.apk`. The `app.json` guide is in its `README.md` |
| `motores/GameEngine/` | the engine, the examples and the guide (`docs/GUIA.md`) |
| `motores/Fisica/` | the «real» physics, in Rust |
| `motores/Simulacao/` | parameters, charts and CSV for simulations |
| `motores/Luz/` | the program that computes the indirect light of a scene (Windows only) |
| `testes/` | the tests |

What the engine does, and its limits: `O-QUE-A-ENGINE-FAZ.md` (in Portuguese).

## Limits

- There is no 2D scene editor: 2D games are made in code.
- It does not build for iPhone or Mac.
- Some tests need parts that are not included here, and they fail.

## Help out

Read `CONTRIBUTING.md`. What belongs to other people, and under which licence, is in `THIRD-PARTY-LICENSES.md`.
