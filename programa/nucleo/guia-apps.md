# Fazer uma app (não um jogo)

Uma app é uma página: `index.html`, `estilo.css` e módulos `.js`. Não há passo de construção, nem npm, nem CDN: funciona sem internet.

## Por onde começar

- `oficina_criar` com `tipo: "app-gestao"` quando a app guarda registos (clientes, stock, manutenções, turnos). Traz menu, lista, ficha, formulário validado, definições e SQLite. O exemplo é o stock de uma loja: troca-o, não o deixes lá.
- `tipo: "app"` quando é outra coisa. Vem quase vazia.
- `tipo: "app-rust"` quando há contas pesadas.

## O modelo «app-gestao»

| Ficheiro | O que tem |
|---|---|
| `app.js` | A lista dos ecrãs e o arranque |
| `dados.js` | As tabelas (`VERSOES`) e todas as consultas |
| `ecras/*.js` | Um ficheiro por ecrã. Cada um devolve `{ titulo, elementos, porGuardar }` |
| `pecas/` | Peças que servem para qualquer app. Normalmente não se mudam |
| `estilo.css` | As cores estão todas em cima, claro e escuro com `light-dark()` |

Juntar um ecrã: cria `ecras/clientes.js` e junta-o à lista `ecras` em `app.js`. Com `menu: "Clientes"` aparece no menu.

Uma lista:

```js
const tabela = new Tabela({
  titulo: "Clientes",
  colunas: [
    { campo: "nome", titulo: "Nome" },
    { campo: "divida", titulo: "Dívida", mostrar: escreverEuros },
  ],
  ordem: "nome",
  aoAbrir: (cliente) => navegacao.ir("clientes/" + cliente.id),
});
tabela.porLinhas(await lerClientes());
```

Um formulário. `aceita` pode ser `texto`, `numero`, `inteiro`, `euros` (guarda cêntimos), `email` ou `data` (guarda `2026-12-25`). Também há `obrigatorio`, `menor`, `maior`, `maxLetras`, `opcoes`, `sugestoes`, `linhas` e `regra: (valor) => "o que está mal"`.

```js
const formulario = new Formulario({
  campos: [
    { nome: "nome", rotulo: "Nome", obrigatorio: true },
    { nome: "email", rotulo: "Email", aceita: "email" },
  ],
  valores: cliente,
  botao: "Guardar",
  aoGuardar: async (valores) => guardarCliente(valores, cliente.id),
});
```

Um erro que só a base de dados descobre: `throw new ErroDeCampo("email", "Já há um cliente com este email.")` dentro de `aoGuardar`. Aparece ao lado do campo.

## Guardar dados

- `"permissions": ["sqlite"]` no `app.json`. Sem isso, a app compilada não tem base de dados.
- `const base = AppBridge.db("dados")`; `await base.query("SELECT … WHERE id = ?", [id])` dá as linhas; `await base.exec("INSERT …", [valor])` dá `{ changes, lastId }`.
- Os valores vão sempre em `?`. Nunca juntes texto do utilizador à instrução.
- Uma instrução por chamada. Não uses `BEGIN`/`COMMIT` espalhados por várias chamadas: junta a conta e a escrita numa instrução (`INSERT … SELECT … WHERE …`).
- Dinheiro em cêntimos (inteiro). Datas em texto ISO. Booleanos em 0 e 1.
- Mudar as tabelas de uma app já entregue: junta uma versão no fim de `VERSOES`. Nunca mudes as antigas.
- `localStorage` serve só para coisas que se podem perder.

## O resto do aparelho (AppBridge)

`notify`, `schedule`, `share`, `saveFileAs(nome, conteúdo)`, `pickFile({ accept })`, `openFile`, `openExternal`, `fetch` (sem CORS), `fs`, `secureStore` (senhas e chaves), `clipboard`, `device`, `net`. A lista completa e as permissões estão no README do AppBuilder. Em «Correr», o que só existe na app compilada devolve um erro: trata-o e diz ao utilizador o que aconteceu.

`app.json`: `name`, `id`, `version`, `permissions` (`sqlite sync notifications schedule camera microphone location bluetooth sensors vibrate native`), `orientation` (`auto portrait landscape`), `background_color`, `window: { width, height }`, `fullscreen`. O ícone é `icon.png`, quadrado, 512×512.

## Testar como uma pessoa

`oficina_jogar` clica pelo texto que se lê e escreve nos campos pelo rótulo. A base de dados começa vazia e não toca nos dados do utilizador.

```json
{ "projeto": "Loja", "aparelho": "telemovel", "passos": [
  { "clicar": "Novo artigo" },
  { "escrever": { "campo": "Nome", "texto": "Café" } },
  { "escrever": { "campo": "Preço", "texto": "abc" } },
  { "clicar": "Criar artigo" },
  { "foto": true },
  { "js": "document.querySelector('.erro:not([hidden])').innerText" }
] }
```

Antes de dizeres que está pronta, experimenta: guardar vazio, um valor errado, um repetido, fechar e abrir (`{ "js": "location.reload()" }`), PC e telemóvel, claro e escuro, só com o teclado, e 0 erros na consola. Depois compila e testa o `.exe` ou o `.apk` com o MCP `appbuilder`. Diz o que não testaste.
