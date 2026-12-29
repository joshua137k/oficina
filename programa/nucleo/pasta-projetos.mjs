// Onde ficam os jogos e as apps: numa pasta própria, fora do Git da Oficina.
// Este ficheiro não faz mais nada ao ser importado, para os testes o poderem usar
// antes de escolherem a OFICINA_CASA.
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const PROJETOS =
  process.env.OFICINA_PROJETOS || join(homedir(), "Desktop", "OficinaProjetos");

/**
 * Endereço file:// de um ficheiro dentro de um projeto.
 *
 * @param {string} caminho - Relativo à pasta dos projetos, por exemplo "Ilha3D/app.json".
 * @returns {URL} O endereço do ficheiro.
 */
export const noProjetos = (caminho) => pathToFileURL(join(PROJETOS, caminho));
