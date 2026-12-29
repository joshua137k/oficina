// O que fazer quando um guião, um nó ou o próprio motor falha.
// Em desenvolvimento: o jogo pára e mostra tudo. No aparelho do jogador: desliga só a peça que falhou, regista e continua.

/**
 * Em que modo se está. Por esta ordem, vale o primeiro que se aplicar:
 *  1. o que o jogo pediu: criarJogo({ desenvolvimento: true | false }), ou "desenvolvimento" no projeto.json;
 *  2. «?jogador» no endereço: para experimentares, na Oficina, o que o jogador vai ver;
 *  3. uma app compilada pelo AppBuilder: modo do jogador;
 *  4. uma página servida por este PC (Oficina, appbuilder serve): desenvolvimento;
 *  5. o resto, por exemplo um site: modo do jogador.
 */
export function emDesenvolvimento(pedido = null) {
  if (typeof pedido === "boolean") return pedido;
  const l = globalThis.location;
  if (l && new URLSearchParams(l.search).has("jogador")) return false;
  if (compilado()) return false;
  return (
    !l || l.protocol === "file:" || /^(127(\.\d+){3}|\[::1\]|(.+\.)?localhost)$/.test(l.hostname)
  );
}
/** true numa app compilada (Windows, Linux ou Android). */
export function compilado() {
  const g = globalThis;
  return g.AppBridge?.isNative
    ? !!g.AppBridge.isNative()
    : !!(g.__NATIVE_PLATFORM__ || g.NativeAndroid || g.NativeDesktop);
}

const FICHEIRO = "registos/erros.json";
const CHAVE = "motor-erros";
const MAXIMO = 50;
export const comoErro = (e) =>
  e instanceof Error
    ? e
    : new Error(typeof e === "string" ? e : "erro sem descrição: " + String(e));

/**
 * Os erros que o jogo aguentou. O autor lê-os em:
 *  - jogo.registo.erros, e jogo.registo.texto() para copiar;
 *  - numa app compilada, no ficheiro registos/erros.json da pasta privada (AppBridge.fs);
 *  - num site, em localStorage["motor-erros"].
 * Guarda os 50 últimos, também os das vezes anteriores. Um erro igual conta-se em «vezes».
 */
export class Registo {
  constructor() {
    this.erros = [];
    this._antigos = null;
    this._aGravar = null;
  }

  juntar(erro, onde = "") {
    const e = comoErro(erro);
    const mensagem = e.message;
    const igual = this.erros.find((x) => x.mensagem === mensagem && x.onde === onde);
    if (igual) {
      igual.vezes++;
      igual.ultima = new Date().toISOString();
    } else {
      const quando = new Date().toISOString();
      this.erros.push({
        quando,
        ultima: quando,
        onde,
        mensagem,
        pilha: String(e.stack ?? "").slice(0, 4000),
        vezes: 1,
      });
      if (this.erros.length > MAXIMO) this.erros.shift();
    }
    // vários erros no mesmo fotograma são uma só gravação
    this._aGravar ??= setTimeout(() => {
      this._aGravar = null;
      this._gravar().catch((x) => console.warn("não gravei o registo de erros: " + x.message));
    }, 200);
  }
  async _gravar() {
    this._antigos ??= await this.anteriores();
    const t = JSON.stringify([...this._antigos, ...this.erros].slice(-MAXIMO), null, 1);
    if (compilado() && globalThis.AppBridge?.fs) await AppBridge.fs.write(FICHEIRO, t);
    else globalThis.localStorage?.setItem(CHAVE, t);
  }
  /** O que ficou das vezes anteriores em que o jogo correu. */
  async anteriores() {
    try {
      const t =
        compilado() && globalThis.AppBridge?.fs
          ? await AppBridge.fs.read(FICHEIRO)
          : globalThis.localStorage?.getItem(CHAVE);
      const l = t ? JSON.parse(t) : [];
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  }
  /** Um relatório para o autor. */
  texto() {
    return [
      document.title,
      new Date().toISOString(),
      navigator.userAgent,
      "",
      ...this.erros.map(
        (x) =>
          `${x.quando}  ${x.vezes > 1 ? `(${x.vezes} vezes) ` : ""}${x.onde}\n${x.mensagem}\n${x.pilha}\n`,
      ),
    ].join("\n");
  }
}

/** O ecrã do autor: a mensagem e o sítio no código. */
export function ecraDoAutor(e) {
  const d = document.createElement("pre");
  d.className = "motor-erro";
  d.style.cssText =
    "position:fixed;inset:0;margin:0;padding:16px;background:#200;color:#fbb;font:13px monospace;white-space:pre-wrap;z-index:99;overflow:auto";
  d.textContent = "Erro no jogo:\n\n" + (e?.stack || e);
  document.body.appendChild(d);
}

/** O depurador mostra o erro ao lado do jogo, e o jogo pode continuar depois dele. */
export function tirarEcraDoAutor() {
  document.querySelector(".motor-erro")?.remove();
}

export const TEXTOS = {
  titulo: "O jogo parou",
  texto: "Houve um problema e o jogo não consegue continuar.",
  recomecar: "Recomeçar o jogo",
  relatorio: "Copiar relatório",
  copiado: "Relatório copiado",
};
/** O ecrã do jogador: sem código. O relatório vai para a área de transferência, para o enviar ao autor. */
export function ecraDoJogador(registo, textos = null) {
  if (document.querySelector(".motor-parou")) return;
  const t = { ...TEXTOS, ...textos };
  const d = document.createElement("div");
  const novo = (tag, texto, css) => {
    const x = document.createElement(tag);
    x.textContent = texto;
    x.style.cssText = css;
    d.append(x);
    return x;
  };
  d.className = "motor-parou";
  d.setAttribute("role", "alertdialog");
  d.setAttribute("aria-label", t.titulo);
  d.style.cssText =
    "position:fixed;inset:0;z-index:99;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:24px;text-align:center;background:#0b0e18;color:#e8ecf6;font:16px/1.5 system-ui,sans-serif";
  novo("h1", t.titulo, "margin:0;font-size:26px");
  novo("p", t.texto, "margin:0 0 8px;max-width:34em;color:#b4bdd4");
  const bt =
    "min-height:48px;padding:0 24px;border-radius:10px;font:600 16px system-ui,sans-serif;cursor:pointer;";
  const b = novo("button", t.recomecar, bt + "border:0;background:#e8ecf6;color:#0b0e18");
  const r = novo(
    "button",
    t.relatorio,
    bt + "border:1px solid #4a5470;background:none;color:#b4bdd4",
  );
  b.onclick = () => location.reload();
  r.onclick = async () => {
    const x = registo.texto();
    try {
      await (globalThis.AppBridge?.clipboard
        ? AppBridge.clipboard.writeText(x)
        : navigator.clipboard.writeText(x));
      r.textContent = t.copiado;
    } catch {
      r.remove();
    }
  };
  document.body.append(d);
  b.focus();
}
