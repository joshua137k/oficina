// Carregamento de ficheiros do jogo. O tipo é escolhido pela extensão.
import { carregarGltf, lerImagem } from "../r3d/gltf.js";
import { lerKtx2 } from "../r3d/descomprimir.js";
import { lerHdr } from "../r3d/hdr.js";
import { lerFios } from "../r3d/fios-ficheiro.js";

export class Recursos {
  constructor({ premultiplicar }) {
    this.premultiplicar = premultiplicar;
    this.itens = new Map();
    /** Lado máximo de uma imagem, em pixels (0 é sem limite). Num telemóvel, 1024 gasta 4 vezes menos memória do que 2048. */
    this.maxImagem = 0;
  }

  /**
   * await recursos.carregar({ heroi: "recursos/heroi.png", dados: "recursos/nivel.json" }, p => barra(p));
   * Depois: recursos.get("heroi")
   */
  async carregar(lista, progresso) {
    const entradas = Object.entries(lista);
    let feitos = 0;
    await Promise.all(
      entradas.map(async ([nome, url]) => {
        this.itens.set(nome, await this.ler(url));
        progresso?.(++feitos / entradas.length);
      }),
    );
    return this;
  }

  get(nome) {
    if (!this.itens.has(nome)) throw new Error(`recurso "${nome}" não foi carregado`);
    return this.itens.get(nome);
  }

  /**
   * Vai buscar um ficheiro. Sem janela lê-o do disco: ver sem-janela/ficheiros.js.
   * @param {string | URL} url
   * @returns {Promise<Response>}
   */
  pedir(url) {
    return fetch(url);
  }

  async ler(url) {
    const ext = url.split("?")[0].split(".").pop().toLowerCase();
    if (ext === "glb" || ext === "gltf")
      return carregarGltf(url, { maxImagem: this.maxImagem, pedir: (outro) => this.pedir(outro) });
    const r = await this.pedir(url);
    if (!r.ok) throw new Error(`não consegui ler ${url} (${r.status})`);
    if (ext === "json") return r.json();
    if (ext === "hdr") return lerHdr(await r.arrayBuffer());
    if (ext === "fios") return lerFios(await r.arrayBuffer());
    if (ext === "ktx2") return lerKtx2(await r.arrayBuffer(), (outro) => this.pedir(outro));
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) return this.imagem(await r.blob(), url);
    if (["ogg", "mp3", "wav", "m4a"].includes(ext)) return r.arrayBuffer();
    return r.text();
  }

  /** Os ficheiros que acabam em "_normais" nunca são premultiplicados (são direções, não cores). */
  imagem(blob, url = "") {
    const normais = /_normais\.\w+$/.test(url);
    return lerImagem(
      blob,
      {
        premultiplyAlpha: this.premultiplicar && !normais ? "premultiply" : "none",
        colorSpaceConversion: "none",
      },
      this.maxImagem,
    );
  }
}
