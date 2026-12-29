// O quadro de uma camada: uma caixa por estado e uma seta por passagem. Arrasta-se para arrumar e para ligar.
import { el } from "./base.js";
import {
  CAIXA,
  QUALQUER,
  linhaDaSeta,
  resumoDaPassagem,
  resumoDoEstado,
  sitiosDe,
} from "./estados-grafo.js";

const SVG = "http://www.w3.org/2000/svg";
const FOLGA = 60;
const ARRASTOU = 4;
/** Entre duas passagens com as mesmas pontas. */
const ENTRE_SETAS = 26;

/** @param {string} nome @param {Record<string, string | number>} atributos @returns {SVGElement} */
function svg(nome, atributos) {
  const peca = document.createElementNS(SVG, nome);
  for (const [qual, valor] of Object.entries(atributos)) peca.setAttribute(qual, String(valor));
  return peca;
}

/** A ponta das setas, uma por cor. @param {string} id */
function ponta(id) {
  const marca = svg("marker", {
    id,
    viewBox: "0 0 8 8",
    refX: 7,
    refY: 4,
    markerWidth: 8,
    markerHeight: 8,
    orient: "auto",
    markerUnits: "userSpaceOnUse",
  });
  marca.append(svg("path", { d: "M0 0 8 4 0 8z" }));
  return marca;
}

/**
 * @typedef {{ tipo: "estado" | "passagem", nome?: string, qual?: number } | null} Escolha
 */

/**
 * @param {object} mandar
 * @param {(escolha: Escolha) => void} mandar.escolher
 * @param {(nome: string, sitio: [number, number]) => void} mandar.arrumar
 * @param {(de: string, para: string) => void} mandar.ligar
 */
export function quadroDosEstados({ escolher, arrumar, ligar }) {
  const setas = svg("svg", { class: "setas", "aria-hidden": "true" });
  const folha = el("div.folha");
  const quadro = el("div.quadro-estados", { role: "group", "aria-label": "Estados" }, folha);
  /** @type {Map<string, HTMLElement>} */
  let caixas = new Map();
  /** @type {Map<string, [number, number]>} */
  let sitios = new Map();
  /** @type {object} */
  let camada = { estados: {}, passagens: [] };
  /** @type {Escolha} */
  let escolhida = null;
  let agora = null;

  /** Quanto cada passagem se afasta do meio, para as que têm as mesmas pontas não se taparem. @param {number} qual */
  function desvioDe(qual) {
    const { de, para } = camada.passagens[qual];
    const iguais = camada.passagens.filter((outra) => outra.de === de && outra.para === para);
    const haVolta = camada.passagens.some((outra) => outra.de === para && outra.para === de);
    const vez = iguais.indexOf(camada.passagens[qual]);
    return (haVolta ? ENTRE_SETAS / 2 : 0) + vez * ENTRE_SETAS;
  }

  function desenharSetas() {
    const defs = svg("defs", {});
    defs.append(ponta("ponta"), ponta("ponta-sel"));
    const linhas = camada.passagens.map(({ de, para }, qual) => {
      const { inicio, fim, meio } = linhaDaSeta(sitios.get(de), sitios.get(para), desvioDe(qual));
      const sel = escolhida?.tipo === "passagem" && escolhida.qual === qual;
      const rotulo = folha.querySelector(`[data-passagem="${qual}"]`);
      rotulo.style.left = `${meio[0]}px`;
      rotulo.style.top = `${meio[1]}px`;
      return svg("path", {
        d: `M${inicio.join(" ")} L${fim.join(" ")}`,
        class: sel ? "sel" : "",
        "marker-end": `url(#${sel ? "ponta-sel" : "ponta"})`,
      });
    });
    setas.replaceChildren(defs, ...linhas);
  }

  function medir() {
    const lugares = [...sitios.values()];
    const largura = Math.max(...lugares.map(([x]) => x)) + CAIXA.largura + FOLGA;
    const altura = Math.max(...lugares.map(([, y]) => y)) + CAIXA.altura + FOLGA;
    folha.style.width = `${largura}px`;
    folha.style.height = `${altura}px`;
  }

  /** O estado que está debaixo do rato. @param {PointerEvent} evento */
  function debaixo(evento) {
    const alvo = document.elementFromPoint(evento.clientX, evento.clientY);
    return alvo?.closest?.(".caixa-estado")?.dataset.estado ?? null;
  }

  /**
   * @param {HTMLElement} pega
   * @param {PointerEvent} evento
   * @param {(dx: number, dy: number, evento: PointerEvent) => void} mexer
   * @param {(evento: PointerEvent) => void} largar
   */
  function seguirRato(pega, evento, mexer, largar) {
    const [x, y] = [evento.clientX, evento.clientY];
    pega.setPointerCapture(evento.pointerId);
    const aoMexer = (outro) => mexer(outro.clientX - x, outro.clientY - y, outro);
    const aoLargar = (outro) => {
      pega.removeEventListener("pointermove", aoMexer);
      pega.removeEventListener("pointerup", aoLargar);
      pega.removeEventListener("pointercancel", aoLargar);
      largar(outro);
    };
    pega.addEventListener("pointermove", aoMexer);
    pega.addEventListener("pointerup", aoLargar);
    pega.addEventListener("pointercancel", aoLargar);
  }

  /** Arrastar uma caixa muda-a de sítio. @param {string} nome @param {PointerEvent} evento */
  function arrastarCaixa(nome, evento) {
    if (evento.button || evento.target.closest(".puxa-seta")) return;
    const caixa = caixas.get(nome);
    const [x, y] = sitios.get(nome);
    let mexeu = false;
    const mexer = (dx, dy) => {
      mexeu ||= Math.hypot(dx, dy) > ARRASTOU;
      if (!mexeu) return;
      const sitio = [Math.max(0, Math.round(x + dx)), Math.max(0, Math.round(y + dy))];
      sitios.set(nome, sitio);
      caixa.style.left = `${sitio[0]}px`;
      caixa.style.top = `${sitio[1]}px`;
      medir();
      desenharSetas();
    };
    seguirRato(caixa, evento, mexer, () => {
      if (mexeu) arrumar(nome, sitios.get(nome));
    });
  }

  /**
   * Puxar a bola de uma caixa até outra faz uma passagem.
   * @param {string} nome
   * @param {PointerEvent} evento
   */
  function puxarSeta(nome, evento) {
    if (evento.button) return;
    evento.preventDefault();
    evento.stopPropagation();
    const [x, y] = sitios.get(nome);
    const inicio = [x + CAIXA.largura, y + CAIXA.altura / 2];
    const linha = svg("path", { class: "sel", "marker-end": "url(#ponta-sel)" });
    setas.append(linha);
    let alvo = null;
    const mexer = (dx, dy, outro) => {
      linha.setAttribute("d", `M${inicio.join(" ")} l${dx} ${dy}`);
      caixas.get(alvo)?.classList.remove("alvo");
      const visto = debaixo(outro);
      alvo = visto === nome || visto === QUALQUER ? null : visto;
      caixas.get(alvo)?.classList.add("alvo");
    };
    seguirRato(evento.currentTarget, evento, mexer, () => {
      linha.remove();
      caixas.get(alvo)?.classList.remove("alvo");
      if (alvo) ligar(nome, alvo);
    });
  }

  /** @param {string} nome */
  function caixaDe(nome) {
    const qualquer = nome === QUALQUER;
    const [x, y] = sitios.get(nome);
    const sel = escolhida?.tipo === "estado" && escolhida.nome === nome;
    const nota = qualquer ? "vale sempre" : resumoDoEstado(camada.estados[nome]);
    const caixa = el(
      "div.caixa-estado",
      {
        class: `${qualquer ? "qualquer" : ""} ${sel ? "sel" : ""} ${nome === agora ? "agora" : ""}`,
        style: { left: `${x}px`, top: `${y}px` },
        onpointerdown: (evento) => arrastarCaixa(nome, evento),
      },
      el(
        "button.quem-e",
        {
          type: "button",
          "aria-pressed": String(sel),
          onclick: () => escolher(qualquer ? null : { tipo: "estado", nome }),
        },
        el(
          "strong",
          nome === camada.inicial && el("span.comeca", { title: "Começa aqui" }, "▸ "),
          qualquer ? "Qualquer estado" : nome,
        ),
        el("small", nota),
      ),
      el("span.puxa-seta", {
        title: "Puxa até outro estado para fazer uma passagem",
        onpointerdown: (evento) => puxarSeta(nome, evento),
      }),
    );
    caixa.dataset.estado = nome;
    return caixa;
  }

  /** @param {object} passagem @param {number} qual */
  function rotuloDe(passagem, qual) {
    const sel = escolhida?.tipo === "passagem" && escolhida.qual === qual;
    const de = passagem.de === QUALQUER ? "Qualquer estado" : passagem.de;
    const texto = resumoDaPassagem(passagem);
    const rotulo = el(
      "button.rotulo-seta",
      {
        type: "button",
        class: sel ? "sel" : "",
        title: `${de} → ${passagem.para}: ${texto}`,
        "aria-label": `Passagem de ${de} para ${passagem.para}: ${texto}`,
        "aria-pressed": String(sel),
        onclick: () => escolher({ tipo: "passagem", qual }),
      },
      texto,
    );
    rotulo.dataset.passagem = String(qual);
    return rotulo;
  }

  return {
    el: quadro,
    /**
     * @param {object} nova A camada.
     * @param {Escolha} escolha
     * @param {string | null} emQual O estado de agora, a experimentar.
     */
    mostrar(nova, escolha, emQual) {
      camada = { ...nova, passagens: nova.passagens ?? [] };
      escolhida = escolha;
      agora = emQual;
      sitios = sitiosDe(camada);
      caixas = new Map([...sitios.keys()].map((nome) => [nome, caixaDe(nome)]));
      folha.replaceChildren(setas, ...caixas.values(), ...camada.passagens.map(rotuloDe));
      medir();
      desenharSetas();
    },
    /** Acende o estado onde a árvore vai. @param {string | null} nome */
    acender(nome) {
      agora = nome;
      caixas.forEach((caixa, qual) => caixa.classList.toggle("agora", qual === nome));
    },
  };
}
