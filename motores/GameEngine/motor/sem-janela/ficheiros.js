// Os ficheiros do projeto, lidos do disco em vez de pedidos a um servidor. As imagens e os sons não se leem.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Recursos } from "../core/recursos.js";

const IMAGENS = ["png", "jpg", "jpeg", "webp"];
const SONS = ["ogg", "mp3", "wav", "m4a"];
/** O que só serve para desenhar: mapas de luz e fios de cabelo. */
const SO_SE_VEEM = ["hdr", "fios"];
const MODELOS = ["glb", "gltf"];

/** @type {Map<string, Promise<object>>} Os modelos já lidos. São iguais para todas as salas. */
const modelosLidos = new Map();

/**
 * Responde como o fetch(), mas lê do disco os endereços «file:».
 * @param {string | URL} endereco
 * @returns {Promise<Response>}
 */
async function pedirAoDisco(endereco) {
  const url = new URL(endereco);
  if (url.protocol !== "file:") return fetch(url);
  url.search = "";
  try {
    return new Response(await readFile(fileURLToPath(url)));
  } catch (erro) {
    if (erro.code === "ENOENT") return new Response(null, { status: 404 });
    throw erro;
  }
}

export class RecursosDoDisco extends Recursos {
  constructor() {
    super({ premultiplicar: false });
  }

  /**
   * @param {string | URL} endereco
   * @returns {Promise<Response>}
   */
  pedir(endereco) {
    return pedirAoDisco(endereco);
  }

  /**
   * @param {string} endereco
   * @returns {Promise<any>}
   */
  async ler(endereco) {
    const extensao = new URL(endereco).pathname.split(".").pop().toLowerCase();
    if (IMAGENS.includes(extensao)) return { width: 1, height: 1, close() {} };
    if (SONS.includes(extensao)) return new ArrayBuffer(0);
    if (SO_SE_VEEM.includes(extensao)) return null;
    return MODELOS.includes(extensao) ? this.modelo(endereco) : super.ler(endereco);
  }

  /**
   * @param {string} endereco
   * @returns {Promise<object>}
   */
  modelo(endereco) {
    if (!modelosLidos.has(endereco)) {
      const aLer = super.ler(endereco);
      modelosLidos.set(endereco, aLer);
      aLer.catch(() => modelosLidos.delete(endereco));
    }
    return modelosLidos.get(endereco);
  }
}
