// A skill «oficina»: as páginas dos nós estão em dia, as ligações abrem, o que ela manda usar existe e os
// exemplos cumprem as regras que ela ensina.
//   node testes/testar-skill.mjs
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { velhas } from "../skill/gerar-nos.mjs";
import { DO_MOTOR } from "../programa/nucleo/cenas.mjs";
import { problemas } from "../programa/nucleo/legivel.mjs";

const SKILL = fileURLToPath(new URL("../skill/oficina", import.meta.url));
let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} ok
 * @param {unknown} [extra] O que se viu, para quando falha.
 */
function verifica(nome, ok, extra) {
  if (ok) certos++;
  else falhados++;
  console.log(ok ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(extra)?.slice(0, 600)}`);
}

/** As páginas escritas à mão e as geradas. Os guias de arte vieram de fora e têm ligações próprias. */
const paginas = readdirSync(SKILL, { recursive: true })
  .map((nome) => nome.replaceAll("\\", "/"))
  .filter((nome) => nome.endsWith(".md") && !nome.startsWith("guias/"));

/** @param {string} caminho */
const ler = (caminho) => readFileSync(join(SKILL, caminho), "utf8").replaceAll("\r", "");

/** O nome que um título ganha quando se liga a ele. */
const ancoraDe = (titulo) =>
  titulo
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replaceAll(" ", "-");

/** As ligações de uma página que não vão dar a lado nenhum. */
function partidas(pagina) {
  const semCodigo = ler(pagina).replace(/```[\s\S]*?```/g, "");
  return [...semCodigo.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((achado) => achado[1])
    .filter((destino) => !/^https?:/.test(destino))
    .filter((destino) => {
      const [ficheiro, ancora] = destino.split("#");
      const alvo = ficheiro ? join(SKILL, dirname(pagina), ficheiro) : join(SKILL, pagina);
      if (!existsSync(alvo)) return true;
      if (!ancora) return false;
      const titulos = [...ler(relative(SKILL, alvo)).matchAll(/^#+ (.+)$/gm)];
      return !titulos.some((titulo) => ancoraDe(titulo[1]) === ancora);
    })
    .map((destino) => `${pagina} -> ${destino}`);
}

console.log("\nPáginas");
verifica("os nós estão como no código", !velhas().length, velhas());
const mas = paginas.flatMap(partidas);
verifica(`as ligações das ${paginas.length} páginas abrem`, !mas.length, mas);
const comGuias = [...ler("SKILL.md").matchAll(/\]\((guias\/[^)]+)\)/g)].map((achado) => achado[1]);
const guiasNoDisco = readdirSync(join(SKILL, "guias"))
  .filter((nome) => nome.endsWith(".md"))
  .map((nome) => `guias/${nome}`);
verifica(
  "e os guias de arte estão onde o índice diz",
  comGuias.length >= 6 &&
    comGuias.every((guia) => existsSync(join(SKILL, guia))) &&
    guiasNoDisco.every((guia) => comGuias.includes(guia)),
  { comGuias, guiasNoDisco },
);
const soltas = paginas.filter(
  (pagina) => pagina !== "SKILL.md" && !paginas.some((outra) => ler(outra).includes(pagina.split("/").pop())),
);
verifica("não há página a que nada ligue", !soltas.length, soltas);

console.log("\nO que manda usar existe");
const citados = ["programar/reutilizar.md", "programar/jogo-3d.md", "programar/jogo-2d.md"].flatMap((pagina) =>
  [...ler(pagina).matchAll(/`([A-Z][A-Za-z0-9]+)`/g)].map((achado) => achado[1]),
);
const inventados = [...new Set(citados)].filter((nome) => !DO_MOTOR.tipos.has(nome));
verifica(`os ${new Set(citados).size} nós citados existem`, !inventados.length, inventados);
const usados = {
  Camara: ["seguir"],
  Camara2D: ["seguir", "tremer()"],
  Personagem2D: ["vistaDeCima"],
  Inimigo2D: ["vistaDeCima"],
  SpriteAnimado2D: ["espelhar"],
  Sprite2D: ["ancora"],
  Mapa2D: ["tileset", "mosaicos"],
};
const emFalta = Object.entries(usados).flatMap(([no, nomes]) => {
  const tipo = DO_MOTOR.tipos.get(no);
  return nomes
    .filter((nome) =>
      nome.endsWith("()") ? !tipo.metodos.includes(nome.slice(0, -2)) : !(nome in tipo.props),
    )
    .map((nome) => `${no}.${nome}`);
});
verifica("e as propriedades e os métodos também", !emFalta.length, emFalta);

console.log("\nExemplos");
const exemplos = paginas
  .filter((pagina) => pagina.startsWith("programar/"))
  .flatMap((pagina) => [...ler(pagina).matchAll(/```js\n(\/\/[\s\S]*?)```/g)].map((a) => [pagina, a[1]]));
verifica("há exemplos completos", exemplos.length >= 2, exemplos.length);
for (const [pagina, codigo] of exemplos) {
  verifica(`o exemplo de ${pagina} cumpre as regras`, !problemas(codigo).length, problemas(codigo));
}

console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
