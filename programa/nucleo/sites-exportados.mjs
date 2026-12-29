// Mostrar no browser o que se exportou para a Web, tal como ficará num site: com dois cliques o browser bloqueia-o.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { servir } from "../../motores/GameEngine/ferramentas/servir.mjs";
import { destinoDoHtml } from "./exportar-html.mjs";
import { Erro } from "./projetos.mjs";

/** @param {(endereco: string) => void} abrirBrowser */
export function sitesExportados(abrirBrowser) {
  /** @type {Map<string, { endereco: string, parar: () => void }>} */
  const abertos = new Map();
  return {
    /** @param {{ id: string, pasta: string }} projeto @returns {Promise<string>} O endereço */
    async abrir({ id, pasta }) {
      const site = destinoDoHtml(pasta);
      if (!existsSync(join(site, "index.html"))) throw new Erro("exporta primeiro o projeto para a Web");
      if (!abertos.has(id)) abertos.set(id, await servir({ pasta: site, porta: 0 }));
      const { endereco } = abertos.get(id);
      abrirBrowser(endereco);
      return endereco;
    },
    pararTodos() {
      for (const { parar } of abertos.values()) parar();
      abertos.clear();
    },
  };
}
