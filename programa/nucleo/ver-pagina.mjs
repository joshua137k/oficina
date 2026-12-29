// Usar uma página como uma pessoa: carregar no que se vê escrito, escrever num campo pelo nome dele, escolher numa lista.
// O rato e as teclas são os verdadeiros do browser: um botão tapado, desligado ou fora do ecrã não se consegue carregar.

/**
 * Corre dentro da página. Encontra um elemento pelo que se lê nele, ou por um seletor de CSS, e põe-no à vista.
 * @param {string} alvo @param {"botao" | "campo"} qual
 * @returns {{ erro: string } | { x: number, y: number, etiqueta: string, tipo: string }}
 */
function procurarNaPagina(alvo, qual) {
  const CARREGAVEIS =
    "button, a, summary, label, option, input, select, textarea, [role=button], [role=tab], [role=menuitem], [role=option], [onclick], td, th, li";
  const CAMPOS = "input, textarea, select, [contenteditable=''], [contenteditable=true]";
  const limpar = (texto) => String(texto || "").replace(/\s+/g, " ").trim().toLowerCase();
  const visivel = (elemento) =>
    elemento.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    elemento.getClientRects().length > 0;
  // com uma janela modal aberta, o resto da página não se pode usar
  const raiz = [...document.querySelectorAll("dialog:modal")].at(-1) ?? document;
  const nomesDe = (elemento) => {
    const descrito = (elemento.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) => id && document.getElementById(id)?.textContent);
    const rotulos = [...(elemento.labels ?? [])].map((rotulo) => rotulo.textContent);
    const nomes = [elemento.getAttribute("aria-label"), ...descrito, ...rotulos];
    if (qual === "campo") nomes.push(elemento.placeholder, elemento.name, elemento.id);
    else nomes.push(elemento.innerText, elemento.title, elemento.type === "submit" && elemento.value);
    return nomes.map(limpar).filter(Boolean);
  };
  const procurado = limpar(alvo);
  const todos = [...raiz.querySelectorAll(qual === "campo" ? CAMPOS : CARREGAVEIS)].filter(visivel);
  const que = (serve) => todos.filter((elemento) => nomesDe(elemento).some(serve));
  let achados = que((nome) => nome === procurado);
  if (!achados.length) achados = que((nome) => nome.startsWith(procurado));
  // num botão não: «Guardar» não pode acertar em «Sair sem guardar»
  if (!achados.length && qual === "campo") achados = que((nome) => nome.includes(procurado));
  if (!achados.length) {
    try {
      achados = [...raiz.querySelectorAll(alvo)].filter(visivel);
    } catch {
      /* não era um seletor */
    }
  }
  // «td > a»: dos que têm o mesmo texto, o de dentro
  const elemento = achados.find((um) => !achados.some((outro) => outro !== um && um.contains(outro)));
  if (!elemento) {
    const ha = [...new Set(todos.map((um) => nomesDe(um)[0]).filter(Boolean))].slice(0, 25);
    return { erro: `não encontrei «${alvo}». Há: ${ha.map((nome) => nome.slice(0, 40)).join(" | ")}` };
  }
  if (elemento.disabled) return { erro: `«${alvo}» está desligado` };
  elemento.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const caixa = elemento.getClientRects()[0];
  const x = caixa.x + caixa.width / 2;
  const y = caixa.y + caixa.height / 2;
  const porCima = document.elementFromPoint(x, y);
  const mesmo = porCima && (elemento.contains(porCima) || porCima.contains(elemento));
  const doRotulo = [...(elemento.labels ?? [])].some((rotulo) => rotulo.contains(porCima));
  if (!mesmo && !doRotulo) {
    const quem = porCima ? `<${porCima.localName} class="${porCima.className}">` : "nada: está fora do ecrã";
    return { erro: `«${alvo}» está tapado por ${quem}` };
  }
  window.__alvoDaOficina = elemento;
  return { x, y, etiqueta: elemento.localName, tipo: elemento.type ?? "" };
}

/** Corre dentro da página: escolhe numa lista pelo texto ou pelo valor. @param {string} texto */
function escolherNaLista(texto) {
  const lista = window.__alvoDaOficina;
  const opcoes = [...lista.options];
  const opcao = opcoes.find((uma) => uma.text.trim() === texto || uma.value === texto);
  if (!opcao) return `não há essa opção. Há: ${opcoes.map((uma) => uma.text.trim()).join(" | ")}`;
  lista.value = opcao.value;
  lista.dispatchEvent(new Event("input", { bubbles: true }));
  lista.dispatchEvent(new Event("change", { bubbles: true }));
  return "";
}

/** Os que não se escrevem letra a letra: o browser abre uma janela dele. */
const COM_JANELA_PROPRIA = new Set(["date", "time", "datetime-local", "month", "week", "color", "range"]);

/** Corre dentro da página. @param {string} valor */
function porValor(valor) {
  const campo = window.__alvoDaOficina;
  const dono = Object.getPrototypeOf(campo);
  Object.getOwnPropertyDescriptor(dono, "value").set.call(campo, valor); // por baixo do React e do Vue
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  campo.dispatchEvent(new Event("change", { bubbles: true }));
  return campo.value === valor ? "" : `o campo não aceitou «${valor}»: ficou «${campo.value}»`;
}

/** @param {Awaited<ReturnType<typeof import("./ver.mjs").abrir>>} pagina @param {Function} funcao @param {...any} dados */
const correrLa = (pagina, funcao, ...dados) =>
  pagina.avaliar(`(${funcao})(${dados.map((dado) => JSON.stringify(dado)).join(",")})`);

async function carregarEm(pagina, alvo, qual) {
  const achado = await correrLa(pagina, procurarNaPagina, String(alvo), qual);
  if (achado.erro) throw new Error(achado.erro);
  await pagina.rato("mover", achado.x, achado.y);
  await pagina.rato("descer", achado.x, achado.y);
  await pagina.rato("subir", achado.x, achado.y);
  return achado;
}

/** Carrega num botão, ligação, linha ou caixa pelo texto que se lê. @param {any} pagina @param {string} alvo */
export const clicar = (pagina, alvo) => carregarEm(pagina, alvo, "botao");

/**
 * Troca o que está num campo. O campo diz-se pelo rótulo («Nome»), pelo texto de ajuda dentro dele, ou por um seletor.
 * @param {any} pagina @param {{ campo: string, texto: string }} o_que
 */
export async function escrever(pagina, { campo, texto }) {
  const procurado = await correrLa(pagina, procurarNaPagina, String(campo), "campo");
  if (procurado.erro) throw new Error(procurado.erro);
  const { etiqueta, tipo } = procurado;
  const direto = etiqueta === "select" ? escolherNaLista : COM_JANELA_PROPRIA.has(tipo) && porValor;
  if (direto) {
    const erro = await correrLa(pagina, direto, String(texto));
    if (erro) throw new Error(`«${campo}»: ${erro}`);
    return;
  }
  if (tipo === "checkbox" || tipo === "radio")
    throw new Error(`«${campo}» é uma caixa para marcar: usa clicar`);
  if (tipo === "file") throw new Error(`«${campo}» pede um ficheiro: isso não se escreve`);
  await carregarEm(pagina, campo, "campo");
  await pagina.avaliar(
    "(() => { const c = window.__alvoDaOficina; c.select ? c.select() : getSelection().selectAllChildren(c); })()",
  );
  if (texto === "") await pagina.tecla("Delete");
  else await pagina.pedir("Input.insertText", { text: String(texto) });
}
