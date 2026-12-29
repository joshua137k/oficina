// O que um teste com cenas precisa: um projeto numa pasta temporária, as páginas dele e a conta dos casos.
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lerPng } from "./imagens.mjs";

const obra = mkdtempSync(join(tmpdir(), "oficina-prova-"));
export const pasta = join(obra, "jogo");
const fotos = process.argv[2] === "-" ? null : process.argv[2];
const soEsta = process.argv[3];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
export { abrir, pausa };

let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [extra] O que se viu, para quando falha.
 */
export function verifica(nome, passou, extra) {
  if (passou) certos++;
  else falhados++;
  console.log(
    passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(extra)?.slice(0, 600)}`,
  );
}

export const criarNo = (tipo, nome, props = {}, filhos = []) => ({ tipo, nome, props, filhos });

export const servidor = await criarServidor({});
const pedido = JSON.stringify({ tipo: "jogo", nome: "Prova", pasta });
export const projeto = await (
  await fetch(servidor.url + "api/criar", { method: "POST", body: pedido })
).json();

/** @param {Record<string, object[]>} cenas O nome de cada cena e os nós dela. */
export function escreverCenas(cenas) {
  for (const [nome, filhos] of Object.entries(cenas)) {
    const cena = { formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } };
    writeFileSync(join(pasta, `cenas/${nome}.cena.json`), JSON.stringify(cena));
  }
}

const PREPARAR = `
  globalThis.no = (nome) => __arvore.cena.obter(nome);
  globalThis.render = __arvore.jogo.render;
  globalThis.quadros = (n) => new Promise((pronto) => {
    const conta = () => (n-- > 0 ? requestAnimationFrame(conta) : pronto(0));
    conta();
  });
`;

const eErro = (linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto);

/**
 * Abre uma cena. Na página ficam no("Nome"), render e quadros(n).
 * @param {string} nome
 * @param {number} [largura]
 * @param {number} [altura]
 */
export async function abrirCena(nome, largura = 1002, altura = 500) {
  const endereco = `${servidor.enderecoDoJogo(projeto)}index.html?cena=cenas/${nome}.cena.json`;
  const pagina = await abrir(endereco, { largura, altura });
  // uma cena com um erro não abre nunca: não vale a pena esperar
  const aberta = "window.__motor?.tempo > 0.6 && !!window.__arvore?.cena";
  let abriu = false;
  for (let vez = 0; vez < 150 && !abriu && !pagina.consola.some(eErro); vez++) {
    await pausa(200);
    abriu = await pagina.avaliar(aberta);
  }
  if (!abriu) throw new Error(`a cena ${nome} não abriu: ${pagina.consola.find(eErro)?.texto}`);
  await pagina.avaliar(`void (() => { ${PREPARAR} })()`);
  return pagina;
}

/**
 * @param {object} pagina
 * @param {string} nome
 */
export function semErros(pagina, nome) {
  const erros = pagina.consola.filter(
    (linha) => !["info", "log"].includes(linha.tipo) && !/favicon/.test(linha.texto),
  );
  verifica(`sem erros nem avisos na consola (${nome})`, !erros.length, erros.slice(0, 3));
}

/**
 * @param {object} pagina
 * @param {string} nome O nome do ficheiro, se a pasta das fotos foi pedida.
 */
export async function fotografar(pagina, nome) {
  const imagem = await pagina.imagem();
  if (fotos) writeFileSync(join(fotos, `${nome}.png`), imagem);
  return lerPng(imagem);
}

/**
 * Corre as partes do teste (ou só a que foi pedida), arruma tudo e acaba o programa.
 * @param {Record<string, () => void | Promise<void>>} partes
 */
export async function correrPartes(partes) {
  for (const [nome, provar] of Object.entries(partes)) {
    if (soEsta && nome !== soEsta) continue;
    console.log(`\n${nome}`);
    try {
      await provar();
    } catch (erro) {
      falhados++;
      console.error(erro);
    }
  }
  await fechar();
  servidor.parar();
  await pausa(500);
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    // o Windows ainda tem a pasta aberta
  }
  console.log(`\n${certos} certos, ${falhados} falhados`);
  process.exit(falhados ? 1 : 0);
}
