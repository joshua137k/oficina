// Falar com os quadros que correm código do projeto (o jogo e a vista 3D). Estão noutra origem e noutro processo:
// não veem o editor, não chegam à API e, se ficarem presos num ciclo sem fim, o editor continua a trabalhar.
// Só se fala por mensagens, e só se ouve o quadro que se abriu.
import { BASE } from "./base.js";

const ligados = new Map(); // iframe -> { origem, ao, visto }
addEventListener("message", (e) => {
  for (const [f, q] of ligados)
    if (
      f.contentWindow === e.source &&
      e.origin === q.origem &&
      e.data &&
      typeof e.data === "object" &&
      "oficina" in e.data
    ) {
      q.visto = performance.now();
      q.jaViveu = true;
      if (q.parado) {
        q.parado = false;
        q.ao({ oficina: "acordou" });
      }
      q.ao(e.data);
      return;
    }
});
// Preso: não dá sinal há 6 s. Com a janela escondida o browser abranda tudo: aí não se conta.
const SILENCIO = 6000;
let ultima = performance.now();
setInterval(() => {
  const agora = performance.now();
  const dormi = agora - ultima > 3000 || document.hidden;
  ultima = agora;
  for (const q of ligados.values()) {
    if (dormi) q.visto = agora;
    else if (!q.parado && agora - q.visto > (q.jaViveu ? SILENCIO : 25000)) {
      q.parado = true;
      q.ao({ oficina: "preso" });
    }
  }
}, 1000);

const irPara = (f, u) => f.contentWindow.location.replace(new URL(u, location.href).href); // sem deixar passos no «voltar» da janela
/**
 * Abre um endereço num quadro que já está na página e passa a ouvi-lo. licencas: o que ele pode usar (câmara, comandos de jogo).
 * ao(m): m.oficina é "consola", "vivo", "tecla", "preso", "acordou", ou da vista.
 */
export function ligarQuadro(f, endereco, licencas, ao) {
  const origem = new URL(endereco).origin;
  ligados.set(f, { origem, ao, visto: performance.now(), parado: false, jaViveu: false });
  f.allow = licencas.map((l) => `${l} ${origem}`).join("; ");
  irPara(f, endereco);
}

const ESPERA_PELO_SAVE = 500;

/**
 * Pede ao jogo que mande já o que falta do save, e espera que ele diga que sim. A despedida que a
 * página faz ao sair não chega: às vezes o browser larga o processo antes de ela partir.
 * @param {HTMLIFrameElement} f
 * @returns {Promise<void>} Também acaba se o jogo não responder.
 */
function pedirQueGuarde(f) {
  const quadro = ligados.get(f);
  if (!quadro?.jaViveu || quadro.parado) return Promise.resolve();
  return new Promise((ok) => {
    const relogio = setTimeout(ok, ESPERA_PELO_SAVE);
    const { ao } = quadro;
    quadro.ao = (m) => {
      if (m.oficina !== "guardado") return ao(m);
      clearTimeout(relogio);
      ok();
    };
    f.contentWindow.postMessage({ oficina: "guardar" }, quadro.origem);
  });
}

/**
 * Tira um quadro. Se só se apagasse o elemento, o browser guardava o processo dele para a vez seguinte; e, se estivesse preso,
 * o projeto nunca mais abria. Mandá-lo primeiro para outra página faz o browser largar o processo.
 * guardar: é o jogo, e o save dele tem de chegar antes.
 */
export async function largarQuadro(f, depois = () => f.remove(), { guardar = false } = {}) {
  if (guardar && f.isConnected) await pedirQueGuarde(f);
  ligados.delete(f);
  if (!f.isConnected) return;
  await new Promise((ok) => {
    const fim = () => {
      clearTimeout(t);
      depois();
      ok();
    };
    const t = setTimeout(fim, 4000);
    f.addEventListener("load", fim, { once: true });
    irPara(f, BASE + "vazio");
  });
}

/** A vista 3D, vista daqui: vista.focar(id) manda o pedido e devolve uma promessa com a resposta. */
export function vistaDe(f, endereco) {
  const espera = new Map();
  const origem = new URL(endereco).origin;
  let n = 0;
  const pedir = (nome, a) => {
    const p = new Promise((ok, mal) => {
      espera.set(++n, { nome, ok, mal });
      f.contentWindow?.postMessage({ pedido: n, nome, a }, origem);
    });
    p.catch(() => {}); // quem não espera pela resposta não tem de tratar do erro
    return p;
  };
  const eu = {
    responder({ resposta, valor, erro }) {
      const e = espera.get(resposta);
      espera.delete(resposta);
      erro === undefined ? e?.ok(valor) : e?.mal(new Error(erro));
    },
    /** Quem espera deixa de esperar. menos: os pedidos que ainda podem acabar, se a vista só estiver lenta. */
    desistir(porque, menos = []) {
      for (const [i, e] of espera)
        if (!menos.includes(e.nome)) {
          espera.delete(i);
          e.mal(Object.assign(new Error(porque), { desistiu: true }));
        }
    },
  };
  return new Proxy(eu, {
    get: (o, k) =>
      k in o ? o[k] : typeof k === "symbol" || k === "then" ? undefined : (...a) => pedir(k, a),
  });
}
