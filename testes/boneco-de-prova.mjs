// O boneco com ossos dos testes de animação: a cena em que entra, e as medidas do esqueleto dele no mundo.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { criarNo, pasta, projeto, servidor } from "./jogo-de-prova.mjs";
import { ponto } from "../motores/GameEngine/motor/cena/contas.js";
import { lugarDoModelo } from "../motores/GameEngine/motor/cena/ajuste-do-modelo.js";
import { corpoHumano } from "../motores/GameEngine/motor/r3d/corpo-humano.js";
import { lugarDe, ossosDe } from "../motores/GameEngine/motor/r3d/ossos.js";
import { abrirJogo } from "../motores/GameEngine/motor/sem-janela/index.js";

const JAY = join(import.meta.dirname, "../tools/animacoes-mcp/saida/jay_animado.glb");
export const PARADO = "Quaternius_Idle_Loop";
export const ANDAR = "Quaternius_Walk_Loop";

mkdirSync(join(pasta, "modelos"), { recursive: true });
copyFileSync(JAY, join(pasta, "modelos/jay.glb"));

/**
 * Um bloco que se vê e em que se bate.
 * @param {string} nome
 * @param {number[]} pos
 * @param {number[]} tamanho
 * @param {number[]} [rot]
 */
export const bloco = (nome, pos, tamanho, rot = [0, 0, 0]) =>
  criarNo("CorpoFixo", nome, { pos, rot, tamanho }, [
    criarNo("Malha", "Vista", { escala: tamanho, cor: "#a88f6a" }),
  ]);

/** Luz, câmara e chão. O chão não está centrado, para nenhuma personagem cair no meio exato dele. */
export const CENARIO = [
  criarNo("Ambiente", "Ar"),
  criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
  criarNo("Camara", "Camara", { pos: [0, 1.5, 6.5], fov: 42 }),
  bloco("Chao", [0.7, -0.5, 0.9], [80, 1, 80]),
];

/**
 * Uma personagem com o boneco dentro. Os nós dos ossos ficam dentro do Modelo.
 * @param {string} nome
 * @param {{ pos: number[], rot?: number[], modelo?: object, props?: object }} como
 * @param {object[]} [nosDosOssos]
 */
export function boneco(nome, { pos, rot = [0, 0, 0], modelo = {}, props = {} }, nosDosOssos = []) {
  const doModelo = { ficheiro: "modelos/jay.glb", animacao: PARADO, ...modelo };
  const doCorpo = { pos, rot, controlado: false, animParado: PARADO, animAndar: ANDAR, ...props };
  return criarNo("Personagem", nome, doCorpo, [criarNo("Modelo", "Jay", doModelo, nosDosOssos)]);
}

/** @param {"jogo" | "real"} qual */
export async function porFisica(qual) {
  const pedido = JSON.stringify({ id: projeto.id, qual });
  await fetch(servidor.url + "api/fisica", { method: "POST", body: pedido });
}

/**
 * Uma cena sem janela, nesta física.
 * @param {string} nome
 * @param {"jogo" | "real"} qual
 */
export async function abrirSemJanela(nome, qual) {
  await porFisica(qual);
  return abrirJogo({ pasta, cena: `cenas/${nome}.cena.json`, pararNoErro: true });
}

/** O esqueleto de um nó Modelo, medido no mundo. */
export class Esqueleto {
  /** @param {object} no */
  constructor(no) {
    /** @type {object} */
    this.no = no;
    /** @type {import("../motores/GameEngine/motor/r3d/ossos.js").Ossos} */
    this.ossos = ossosDe(no.modelo.gltf);
    /** @type {import("../motores/GameEngine/motor/r3d/corpo-humano.js").CorpoHumano} */
    this.corpo = corpoHumano(this.ossos);
  }
  /** Onde está um osso agora, no mundo. @param {number} osso @returns {number[]} */
  lugar(osso) {
    const { modelo } = this.no;
    return ponto(lugarDoModelo(modelo).noMundo, lugarDe(modelo._mundo, osso));
  }
  /** A maior diferença no comprimento de um braço ou de uma perna, em metros. */
  esticou() {
    const { modelo } = this.no;
    const { repouso } = this.ossos;
    let pior = 0;
    for (const lado of [this.corpo.esquerda, this.corpo.direita]) {
      const pares = [
        [lado.coxa, lado.canela],
        [lado.canela, lado.pe],
        [lado.braco, lado.antebraco],
        [lado.antebraco, lado.mao],
      ];
      for (const [de, ate] of pares) {
        const agora = distancia(lugarDe(modelo._mundo, de), lugarDe(modelo._mundo, ate));
        const antes = distancia(lugarDe(repouso, de), lugarDe(repouso, ate));
        pior = Math.max(pior, Math.abs(agora - antes));
      }
    }
    return pior;
  }
}

/** @param {number[]} primeiro @param {number[]} segundo */
export const distancia = (primeiro, segundo) =>
  Math.hypot(primeiro[0] - segundo[0], primeiro[1] - segundo[1], primeiro[2] - segundo[2]);

/** @param {number[]} primeiro @param {number[]} segundo @returns {number} Em graus. */
export function angulo(primeiro, segundo) {
  const conta = primeiro[0] * segundo[0] + primeiro[1] * segundo[1] + primeiro[2] * segundo[2];
  const cosseno = conta / (Math.hypot(...primeiro) * Math.hypot(...segundo));
  return (Math.acos(Math.max(-1, Math.min(1, cosseno))) * 180) / Math.PI;
}

/** Corre a mesma prova nas duas físicas. @param {(qual: "jogo" | "real") => Promise<void>} provar */
export const nasDuas = (provar) => async () => {
  for (const qual of ["jogo", "real"]) await provar(qual);
};
