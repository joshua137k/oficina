# Oficina Discord Bridge (`OficinaDiscord.exe`)

Pequeno programa em segundo plano para Windows (~376 KB, sem dependências) que mostra no teu perfil do Discord o jogo feito na **Oficina** que estás a jogar no navegador (Chrome, Edge, Firefox).

## Como usar

1. Abre o **Discord Desktop** no Windows.
2. Faz duplo clique em **`OficinaDiscord.exe`** (corre em segundo plano na bandeja junto ao relógio, sem abrir janela de consola).
3. Abre-se o painel em `http://127.0.0.1:6490/`:
   - Ativa **«Iniciar automaticamente com o Windows»** (no painel ou clicando com o botão direito no ícone da bandeja) para nunca mais precisares de o abrir manualmente.
   - Cola o **Discord Application ID** padrão (se quiseres usar o teu próprio app) e clica em **Guardar ID**.
   - Se o jogo já definir `discord.appId` no `projeto.json`, o programa usa automaticamente o ID desse jogo.
4. Abre qualquer jogo feito na Oficina no navegador (ex.: **Dobre**). O estado no Discord atualiza sozinho ao mudar de cena e limpa-se quando fechas o separador.
5. Para encerrar, clica com o botão direito no ícone laranja junto ao relógio → **Sair do OficinaDiscord** (ou usa o botão **Encerrar** no painel).

## Personalizar num jogo da Oficina

No `projeto.json` do jogo (opcional):

```json
"discord": {
  "appId": "1234567890123456789",
  "imagem": "capa",
  "estado": "A explorar o mundo"
}
```

Ou num guião durante o jogo:

```js
this.arvore.discord?.atualizar({ detalhe: "Masmorra de Gelo", estado: "Nível 3" });
```

## Compilar a partir do código-fonte

```powershell
cargo build --release
```
