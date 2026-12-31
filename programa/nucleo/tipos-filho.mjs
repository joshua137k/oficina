// Corre à parte, só com licença para ler: importa os «modulos» de um projeto e manda para fora os tipos de nó que eles registam.
// Quem o chama é tipos.mjs, que lhe dá um limite de tempo. Um módulo de cada vez, para um que falhe não esconder os outros.
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import "../../motores/GameEngine/ferramentas/ligar-ao-motor.mjs"; // um projeto sem motor/ usa o da Oficina

const [pasta, lista, guioes = "[]"] = process.argv.slice(2);
const de = (c) => pathToFileURL(join(pasta, c)).href;
const mandar = (m) => new Promise((ok) => process.send(m, ok));
const curto = (e) =>
  String(e?.message ?? e)
    .split("\n")[0]
    .replaceAll(de("") + "/", "")
    .replaceAll(de(""), "")
    .slice(0, 400);
console.log = console.info = console.debug = () => {};

// um browser de faz-de-conta: há módulos que, ao abrir, perguntam pelo ecrã ou criam uma tela. Aqui só interessa que tipos registam.
const nada = new Proxy(function () {}, {
  get: (_, k) =>
    k === "then"
      ? undefined
      : k === Symbol.toPrimitive
        ? () => 0
        : k === Symbol.iterator
          ? () => [][Symbol.iterator]()
          : k === "length"
            ? 0
            : nada,
  set: () => true,
  has: () => true,
  apply: () => nada,
  construct: () => nada,
  deleteProperty: () => true,
});
const FINGE = {
  window: globalThis,
  self: globalThis,
  parent: globalThis,
  document: nada,
  navigator: nada,
  screen: nada,
  location: new URL("http://127.0.0.1/"),
  history: nada,
  localStorage: nada,
  sessionStorage: nada,
  customElements: nada,
  visualViewport: nada,
  innerWidth: 1280,
  innerHeight: 720,
  devicePixelRatio: 1,
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame() {},
  addEventListener() {},
  removeEventListener() {},
  getComputedStyle: () => nada,
};
for (const [k, v] of Object.entries(FINGE))
  if (!(k in globalThis))
    Object.defineProperty(globalThis, k, { value: v, writable: true, configurable: true });
for (const k of [
  "HTMLElement",
  "HTMLCanvasElement",
  "HTMLImageElement",
  "Image",
  "Audio",
  "AudioContext",
  "OffscreenCanvas",
  "ResizeObserver",
  "Worker",
])
  globalThis[k] ??= class {
    constructor() {
      return nada;
    }
  };

let C;
try {
  C = await import(de("motor/cena/index.js"));
} catch (e) {
  await mandar({ motor: curto(e) });
  process.exit(0);
}
const vistos = new Map(C.TIPOS);
// os métodos que uma ligação de sinal pode chamar
const metodosDe = (K) => {
  const l = new Set();
  for (let q = K.prototype; q && q !== Object.prototype; q = Object.getPrototypeOf(q))
    for (const n of Object.getOwnPropertyNames(q))
      if (n !== "constructor" && typeof Object.getOwnPropertyDescriptor(q, n).value === "function")
        l.add(n);
  return [...l];
};
for (const modulo of JSON.parse(lista)) {
  await mandar({ comeca: modulo });
  let erro = null;
  try {
    await import(de(modulo));
  } catch (e) {
    erro = curto(e);
  }
  const tipos = [];
  // o que o módulo registou antes de falhar também conta: o editor também o conhece
  for (const [nome, K] of C.TIPOS)
    if (vistos.get(nome) !== K) {
      vistos.set(nome, K);
      try {
        tipos.push(
          JSON.parse(
            JSON.stringify({
              nome,
              props: C.esquemaDe(K),
              sinais: C.sinaisDe(K),
              metodos: metodosDe(K),
              descricao: String(K.descricao ?? ""),
              grupo:
                Object.keys(C.GRUPOS_DE_TIPOS).find((g) => C.GRUPOS_DE_TIPOS[g].includes(nome)) ??
                "Outros",
            }),
          ),
        );
      } catch (e) {
        erro ??= `${nome}: ${curto(e)}`;
      }
    }
  await mandar({ modulo, tipos, erro });
}
for (const guiao of JSON.parse(guioes)) {
  await mandar({ comeca: guiao });
  let r;
  try {
    const K = (await import(de(guiao))).default;
    if (typeof K !== "function") throw new Error("falta «export default class extends Guiao»");
    r = JSON.parse(
      JSON.stringify({
        guiao,
        props: C.esquemaDoGuiao(K),
        sinais: K.sinais ?? [],
        metodos: metodosDe(K),
        precarregar: Array.isArray(K.precarregar) ? K.precarregar : [],
      }),
    );
  } catch (e) {
    r = {
      guiao,
      erro: curto(e),
      grave: e?.name === "SyntaxError" || /falta «export default/.test(e?.message),
    };
  }
  await mandar(r);
}
await mandar({ fim: true });
process.exit(0);
