# AppBuilder

HTML + CSS + JS puro → `.exe` (Windows), binário (Linux), `.apk` (Android).
Na Oficina usa-se pela janela «Exportar». Num terminal, na pasta da Oficina:

```
node programa/compilador/aqui/compilar.mjs <pasta do projeto> windows   (ou android)
```

## app.json

| campo | exemplo | nota |
|---|---|---|
| name, id, version | `"MonitorLab"`, `"pt.exemplo.monitorlab"`, `"1.0.0"` | obrigatórios |
| orientation | `portrait` / `landscape` / `auto` | só Android |
| background_color | `"#0f172a"` | fundo/splash Android |
| permissions | `notifications camera microphone location sensors vibrate` | |
| background_service + server_ws | `true`, `"wss://…/ws"` | Android: serviço que recebe notificações com a app fechada (aceita `{title,body}` ou ntfy) |
| window | `{ "width": 420, "height": 720 }` | só desktop |
| fullscreen | `true` | Android: esconde barra de estado e de navegação (voltam ao deslizar da borda). Windows/Linux: janela sem moldura sobre o monitor |
| titlebar | `"custom"` | Windows/Linux: a janela fica sem a barra do sistema e a app desenha a sua (ver «Barra de título própria»). Android e browser ignoram |
| single_instance | `false` | Windows/Linux: vem ligado. Abrir outra vez traz a janela que já existe para a frente; `false` deixa abrir várias cópias |
| remember_window | `false` | Windows/Linux: vem ligado. A janela abre com o tamanho, a posição e o maximizado da última vez (sem efeito com `fullscreen`). Mudar `window` no app.json repõe o tamanho novo |
| previous_names | `["Nome Antigo"]` | Windows/Linux: nomes que a app já teve. Só é preciso se mudares o `name` de uma app compilada antes de 25/12/2026 (ver «Pasta de dados») |
| native | `["motor"]` | Windows/Linux: módulos nativos de `nativo/<nome>/`; exige `"native"` em `permissions` (ver «Módulos nativos»). |
| wasm_opt | `"O3"` (padrão) / `"Oz"` / `false` | otimiza os `.wasm` do Rust com o `wasm-opt`, se estiver instalado em `~/.appbuilder/tools/binaryen/bin` ou no PATH |

## Funções nativas (AppBridge)

`notify` (com `actions`, `id`, `data`), `schedule`/`cancelSchedule`, `vibrate`, `saveFile`, `openExternal`,
`share`, `db(nome)` (SQLite), e eventos `onShare`, `onLink`, `onNotification`.
`fetch(url, init)` (sem CORS, via código nativo; sem cookies; resposta até 20 MB; `init.timeout`, `init.signal`),
`pickFile({accept, multiple})` (seletor de ficheiros do sistema, devolve `File`), `fs.write/read/list/stat/exists/remove`
(ficheiros privados da app, máx. 20 MB lidos de cada vez) e `secureStore.set/get/remove/keys` (cofre: Android Keystore AES-GCM,
DPAPI no Windows, libsecret ou ficheiro 0600 no Linux). Não precisam de permissões no `app.json`.
Também: `clipboard.readText/writeText` (área de transferência; no Linux precisa de wl-clipboard, xclip ou xsel), `wakeLock.request/release`
(ecrã ligado), `device.info()`, `device.online` e `device.onOnlineChange(cb)` (sistema, modelo, língua, rede e bateria) e
`download(url, caminho, { onProgress, headers, timeout, signal, toDownloads })` (ficheiros grandes direto para o disco, sem passar pela memória).
`saveFileAs(nome, conteúdo)` («Guardar como»), `openFile(caminho, { downloads })` (abre na app do sistema; recusa programas),
`share({ files })` (partilha ficheiros; Android) e `new AppBridge.WebSocket(url, protocolos, { headers })` (WebSocket nativo com cabeçalhos).
`AppBridge.net` (rede nativa): `tcp.connect/listen` (cliente e servidor TCP, TLS opcional), `udp.open` (socket UDP, difusão) e
`http.listen(porta, handler, { lan })` (servidor HTTP na app, corpo até 16 MB, resposta em 30 s), mais `net.info()` com os IP do aparelho.
Servidores só aceitam o próprio aparelho, salvo `{ lan: true }`. Android: OkHttp/`java.net` com servidor HTTP próprio; Windows/Linux: pacote `net` do Go.
Numa app já instalada com uma shell antiga estas funções dão «compilada com uma versão antiga»: compila de novo.
No `app.json`: `permissions` (`sqlite`, `schedule`, ...), `share_target: true`, `scheme`, `links`.
Eventos precisam do Android. SQLite corre em Android, Windows e Linux (permissão `sqlite`), e também em «Correr», na Oficina.

## Páginas de fora e ligações externas

A ponte nativa só responde às páginas da própria app, incluindo as de uma atualização OTA. Uma iframe de outra origem não a tem.
Uma ligação `http(s)` para fora, na janela principal ou com `target="_blank"`, abre no browser do sistema (Windows, Linux e Android).
A app fica onde estava. As iframes de fora continuam a abrir dentro da app.
Isto não protege de código de terceiros dentro da tua página: um `<script src="https://...">` corre com todos os direitos da app.

## Pasta de dados (Windows e Linux)

A pasta usa o `id`: `%LOCALAPPDATA%\<id>` no Windows e `~/.local/share/<id>` no Linux. Mudar o `name` não perde dados. Mudar o `id` cria uma app nova.
Até 25/12/2026 a pasta usava o nome. Na primeira abertura, a app copia os dados antigos para a pasta nova e deixa a antiga intacta.
Se a cópia falhar, a app usa a pasta antiga e tenta outra vez na abertura seguinte. Se outra app com o mesmo nome for a dona da pasta, não copia.
Se a primeira versão nova também muda o `name`, põe o nome antigo em `previous_names`: sem isso a app não sabe onde procurar.
Testes: `py _test/testar-desktop.py`.

## Ícone

O `icon.png` da pasta do projeto (quadrado, de preferência 512×512) é o ícone no Android e no `.exe` do Windows
(ficheiro, janela e barra de tarefas). Sem `icon.png`, ou se não for um PNG válido, o `.exe` fica sem ícone próprio.
O binário do Linux não leva ícone.

## Notificações

```js
AppBridge.notify("Encomenda", "Chegou a tua encomenda", {
  id: "encomenda-12",            // o mesmo id substitui a notificação anterior (não no Windows)
  data: { numero: 12 },          // volta no toque
  actions: [{ id: "ver", title: "Ver" }],
  icon: "img/loja.png",          // imagem pequena
  image: "img/foto.jpg",         // imagem grande
  color: "#e11d48",              // só Android
  priority: "high",              // "high", "default" ou "low"
});
AppBridge.onNotification(e => console.log(e.id, e.action, e.data));   // action "" = tocou na notificação
```

`icon` e `image` aceitam um ficheiro da app (`"img/a.png"`, a contar da raiz da app), um ficheiro guardado
(`"fs:fotos/a.png"`, ver `AppBridge.fs`) ou `"data:image/png;base64,…"`. Máximo 5 MB. Endereços `http` não.
As mesmas opções servem em `schedule(id, título, texto, quando, { options })`.

| Opção | Android | Windows | Linux |
|---|---|---|---|
| `icon`, `image` | sim | sim | o sistema pode mostrar só uma |
| `subtitle` | sim | sim | na 1.ª linha do texto |
| `actions` (máx. 3), `data` | sim | sim | depende do sistema |
| `id` substitui a anterior | sim | não | sim |
| `progress` (0 a 1, `{value,max}` ou `"indeterminate"`) | sim | sim | percentagem no texto |
| `ongoing: true` (não sai sozinha) | sim | sim | depende do sistema |
| `priority`, `silent` | sim | só o som | depende do sistema |
| `color`, `smallIcon`, `channel` | sim | não | não |

- **Android:** `smallIcon` é o ícone da barra de cima. Só conta a transparência: usa um PNG branco com fundo
  transparente. `channel: "Encomendas"` cria uma categoria nas definições, onde o utilizador muda o som.
  Cada `channel` e `priority` é uma categoria à parte.
- **Windows:** sem `priority: "high"` ou `silent: false` não há som. Os toques só chegam com a app aberta.
- **Linux:** os toques só chegam com a app aberta.

## Sincronizar entre aparelhos

Junta a base de dados de dois aparelhos (telemóvel e PC, ou dois telemóveis) pelo Wi-Fi, com um código QR.
Não usa servidor. No `app.json`: `"permissions": ["sync"]` (inclui `sqlite`).

```js
const db = AppBridge.db("app");
await db.exec("CREATE TABLE IF NOT EXISTS notas(id TEXT PRIMARY KEY, texto TEXT)");
await AppBridge.sync.track({ db: "app", tables: ["notas"] });   // no arranque, antes de a app escrever
await db.exec("INSERT INTO notas VALUES (?, ?)", [crypto.randomUUID(), "olá"]);

botao.onclick = () => AppBridge.sync.open({ db: "app", tables: ["notas"] });   // janela pronta
AppBridge.on("sync", (e) => atualizarEcra());                                  // { sent, received, skipped }
```

Num aparelho toca em «Mostrar código», no outro em «Ler código». Sem a janela: `sync.host()`, `sync.join(código)`,
`sync.scan()` e `sync.qrSvg(texto)`. `sync.undo("app")` volta ao que estava antes da última junção.

- **Tabelas:** precisam de `id TEXT PRIMARY KEY`. Um número automático repete-se entre aparelhos. Sem colunas BLOB.
- **Quem ganha:** em cada linha, a alteração mais recente, também quando é um apagar. Linhas que já existiam
  antes do primeiro `track` e têm o mesmo `id` nos dois ficam como estão em cada um.
- **Cópia:** antes de juntar, o que havia fica em `AppBridge.fs` (`sync-backup/<db>.json`).
- **Segurança:** os dados vão cifrados com a chave que está no código. O código vale 5 minutos e um só uso, e só
  liga a redes privadas. Quem lê o código recebe a base de dados: não o mostres a estranhos.
- **Rede:** os dois no mesmo Wi-Fi. No Windows, aceita o aviso da firewall («redes privadas»).
- **Leitor:** no Android usa o do Google Play Services. No PC cola-se o código.
- Tudo vai de cada vez (máximo 32 MB).

## Barra de título própria

Com `"titlebar": "custom"` no `app.json`, a janela do Windows/Linux não tem a barra do sistema. A barra é HTML da app:

```html
<header data-app-drag>
  <span>Minha app</span>
  <button id="bMin">—</button> <button id="bMax">▢</button> <button id="bClose">×</button>
</header>
<script>
  const w = AppBridge.window;
  bMin.onclick = () => w.minimize();   // não uses id="close": "close" já é window.close
  bMax.onclick = () => w.maximize();      // maximiza; chamado outra vez, restaura
  bClose.onclick = () => w.close();
  if (!w.custom) for (const b of [bMin, bMax, bClose]) b.hidden = true;   // Android, browser, apps antigas
</script>
```

- `data-app-drag`: arrasta a janela; dois cliques maximizam. Cliques em `button`, `input`, `textarea`, `select` e `a` ficam para a app.
- `AppBridge.window.custom`, `drag()`, `minimize()`, `maximize()`, `close()`. Sem barra própria devolvem `false`, sem erro.
- Windows: as margens continuam a redimensionar. A faixa de redimensionar no topo toma a cor de `background_color` (Windows 11).
- Linux: a janela sem decoração normalmente não tem margens para redimensionar (usa maximizar, ou o atalho do gestor de janelas).
- Com `"fullscreen": true` a janela já não tem moldura: `drag` e `maximize` não fazem nada.

## Backoffice em Rust (WebAssembly)

Pasta `backoffice/` com uma crate Rust (`crate-type = ["cdylib"]`, dependência `wasm-bindgen`).
`appbuilder` compila-a (cargo → WASM → wasm-bindgen) e a app usa `await AppBridge.module("backoffice")`.
Exemplo: `appbuilder new MinhaApp --rust`. Rust em `~/.appbuilder/tools/rust`; o `wasm-bindgen-cli` da versão certa
instala-se sozinho à primeira vez; as compilações ficam em cache em `~/.appbuilder/cargo-target/<id>`.
Funciona em browser (serve), Windows, Linux e Android. Só em `serve`, o Rust não recarrega sozinho (reinicie).

### Vários módulos Rust

Além de `backoffice/`, cada pasta `modulos/<nome>/` com um `Cargo.toml` vira um módulo: `await AppBridge.module("<nome>")`.
O nome usa minúsculas, dígitos e `_`. Cada módulo tem o seu `Cargo.lock` e a sua pasta de compilação em cache.
As pastas `backoffice/` e `modulos/` nunca entram na app, só o resultado.

### Jogos da Oficina

Um jogo da Oficina não tem o motor na pasta dele: tem um `motor.json`. O comando `appbuilder` do PC vê isso, junta o motor numa pasta temporária e envia essa.
Para achar o motor lê `~/.oficina/config.json`, que a Oficina escreve quando abre. Sem ela neste PC, usa um projeto exportado («Projeto completo»), que já traz o motor.

### WebAssembly já compilado (C, C++, Zig, Go, AssemblyScript...)

O AppBuilder não compila essas linguagens, mas empacota o resultado. Põe o `.wasm` (e o `.js` de ligação, se o
Emscripten ou outra ferramenta o gerar) em qualquer pasta da app, por exemplo `wasm/calc.wasm`, e carrega-o:

```js
const { exports } = await AppBridge.wasm("wasm/calc.wasm", { env: { log: console.log } });
exports.somar(2, 3);
```

`AppBridge.wasm` usa `instantiateStreaming` e volta ao `ArrayBuffer` se o tipo MIME vier errado. O Android serve `.wasm`
como `application/wasm`. Funciona em browser (`serve`), Windows, Linux e Android.

## Módulos nativos

Um **módulo nativo** é um executável que vai dentro da app (um só ficheiro final). Serve para tudo o que a ponte não
tem: USB, série, drivers, processos, ficheiros do sistema, bibliotecas em C, Rust ou Go. Não abre portas, não usa HTTP
e não precisa de ser arrancado à mão. Só em **Windows e Linux**. No browser e no Android, `AppBridge.native` rejeita.

O módulo é um **processo filho**, não uma DLL: se falhar, a app continua. A app arranca-o quando chama
`AppBridge.native`, fala com ele por stdin/stdout e termina-o ao fechar.

```
MinhaApp/
  app.json
  index.html
  nativo/
    motor/
      go.mod  ou  Cargo.toml          o AppBuilder compila (Go ou Rust)
      windows-x64/motor.exe           ou já compilado, de qualquer linguagem
      linux-x64/motor
```

`app.json`: `{ "permissions": ["native"], "native": ["motor"] }`. O nome usa minúsculas, dígitos, `-` e `_`.
Exemplo pronto: `appbuilder new MinhaApp --native` (módulo em Go; com `--rust`, em Rust).

### API

```js
const m = await AppBridge.native("motor");                  // arranca (uma vez) e espera o "ready"
const r = await m.call("somar", { a: 1, b: 2 }, { timeout: 5000, signal });
const parar = m.on("progresso", (dados) => {});            // devolve a função que deixa de ouvir
m.onExit(({ code, message }) => {});                       // o módulo terminou; a app decide se o religa
await m.stop();                                            // fecha o stdin, espera 3 s, termina
```

- `call` rejeita com `Error` (`.code` e `.data` vêm do módulo). `timeout` dá `code: "timeout"`; `signal` dá `AbortError`.
  Cancelar não pára o módulo: ele recebe `{"cancel":<id>}` e pode ignorá-lo (os SDK expõem-no como `ctx`/`is_cancelled`).
- Eventos sem ouvinte ficam guardados (máx. 256 por nome) até haver o primeiro `m.on` desse nome.
- Eventos muito frequentes saem agrupados: a app entrega-os ao JS em lotes de 16 ms, sem perder a ordem nem os resultados.
- `AppBridge.native` repetido com o mesmo nome devolve o mesmo objeto enquanto o módulo corre. Depois de sair, chama de novo para o relançar. Não há reinício automático.

### Protocolo (o que o módulo implementa)

UTF-8, **um objeto JSON por linha**, máximo 16 MB por linha. Dados binários em base64.

| sentido | mensagem |
|---|---|
| módulo → app, ao arrancar | `{"event":"ready","data":{"protocol":1}}` (tem 30 s para chegar; senão o arranque falha) |
| app → módulo | `{"id":1,"method":"somar","params":{"a":1,"b":2}}` |
| módulo → app | `{"id":1,"result":3}` ou `{"id":1,"error":{"message":"...","code":"x"}}` |
| módulo → app | `{"event":"progresso","data":{}}` |
| app → módulo (opcional) | `{"cancel":1}`: a chamada 1 já não interessa |

- `stdout` é só do protocolo (texto solto é ignorado e vai para o registo). `stderr` é registo: a app grava em
  `<dados da app>/native-logs/<nome>.log` (rodado a 2 MB).
- `stdin` fechado = limpar e sair. Os SDK fazem isto sozinhos.
- Variáveis de ambiente do módulo: `AB_NATIVE_PROTOCOL`, `AB_APP_ID`, `AB_APP_DATA`, `AB_MODULE_DIR`. Pasta de trabalho: `<dados da app>/native-data/<nome>/`.

SDK (copiados para o projeto por `appbuilder new --native`): Go em `sdk/go/abnative`, Rust em `sdk/rust/ab_native`.
Os dois tratam do protocolo, correm cada pedido em paralelo, convertem falhas em erros e fecham limpo com o stdin.

### Ciclo de vida

- Arranca só quando a app chama `AppBridge.native`. O módulo é extraído para `<dados da app>/native/<hash>/` e o hash de
  **cada ficheiro** é confirmado antes de executar (o hash vem do build; um ficheiro alterado é reposto).
- **Windows:** sem janela de consola; um Job Object por módulo com `KILL_ON_JOB_CLOSE`. Se a app morrer de qualquer maneira
  (também no Gestor de Tarefas), o Windows mata o módulo e o que ele arrancou.
- **Linux:** `Pdeathsig` (SIGKILL ao módulo se a app morrer). Só o módulo, não os netos.
- Ao fechar a app: fecha-se o stdin, espera-se 3 s e termina-se.
- Uma falha ou saída do módulo não fecha a app: as chamadas pendentes rejeitam e `onExit` dispara.

### Compilação

- `nativo/<nome>/windows-x64/<nome>.exe` e `linux-x64/<nome>`: copiados tal como estão (podem levar DLL ao lado).
- `go.mod`: `go build` (CGO desligado, `GOOS` do alvo). Não precisa de mais nada.
- `Cargo.toml`: `cargo build --release`. Para Windows precisa do alvo `x86_64-pc-windows-gnu` (o `appbuilder` instala-o) e do
  MinGW: `sudo apt install -y gcc-mingw-w64-x86-64`. Sem MinGW, o build diz-o e propõe Go ou o `.exe` já compilado (`appbuilder doctor` mostra o estado).
- As pastas `nativo/` não entram em `www`. O Android ignora os módulos (avisa) e a OTA nunca os substitui (só leva `www`).

### Segurança

- A ponte só responde à página da própria app: cada execução gera uma chave que só chega às páginas da origem
  `http://127.0.0.1:<porta>`. Uma página externa aberta na janela não a tem.
- **O módulo corre com os direitos do utilizador**, sem sandbox. Põe nos módulos só código em que confias.

### Dependências do sistema

Drivers e runtimes (WinUSB, ViGEmBus, libusb...) **não** são instalados em silêncio nem com elevação. O módulo devolve um erro
claro (`Errorf("driver", "instale o WinUSB...")`) e a app explica ao utilizador o que instalar.

## OTA (atualizar sem recompilar)

No `app.json` da app:

```json
"ota": true,
"update_url": "https://o-seu-dominio.pt/ota/pt.exemplo.minhaapp/",
"publish_to": "/var/www/ota/pt.exemplo.minhaapp"
```

- `update_url`: URL público (https) de onde a app lê `manifest.json`.
- `publish_to`: onde `appbuilder publish` escreve os ficheiros. Pasta local ou `utilizador@servidor:/pasta` (copia por SSH/scp).
- Compila a app uma vez com `ota` ligado; depois, `appbuilder publish` atualiza as apps já instaladas.
- Os manifests são assinados com `~/.appbuilder/certs/ota.key` (**backup!**); a app só aceita atualizações assinadas e mais recentes.

## Linux

Precisa de uma vez: `sudo apt install -y libwebkit2gtk-4.1-dev libgtk-3-dev`.
