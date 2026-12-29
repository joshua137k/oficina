// Instala as ferramentas para compilar neste PC. Diz o que vai descarregar, de onde e quanto ocupa, e pergunta antes.
//   node instalar.mjs            pergunta o que queres
//   node instalar.mjs windows    só o que faz o .exe
//   node instalar.mjs android    só o que faz o .apk
// Com --janela espera por Enter no fim, para se ler o que aconteceu antes de a janela fechar.
import { createInterface } from "node:readline/promises";
import { COMPILADOR_DAQUI, emFalta, estaPronto, instalar, instalarSdk, sdkDoAndroid } from "./ferramentas.mjs";

const NOMES = { windows: "Windows (.exe)", android: "Android (.apk)" };
/** O que o sdkmanager da Google descarrega: a plataforma 34 e as build-tools. */
const MEGAS_DO_SDK = 122;

const teclado = createInterface({ input: process.stdin, output: process.stdout });

/** @returns {Promise<string[]>} Os alvos escolhidos */
async function escolher() {
  const pedido = process.argv[2];
  if (NOMES[pedido]) return [pedido];
  console.log("Para que queres compilar?\n  1. Windows (.exe)\n  2. Android (.apk)\n  3. Os dois");
  const resposta = (await teclado.question("Escreve 1, 2 ou 3: ")).trim();
  return { 1: ["windows"], 2: ["android"], 3: ["windows", "android"] }[resposta] ?? [];
}

/**
 * Mostra a lista e pergunta.
 * @param {import("./ferramentas.mjs").Ferramenta[]} lista
 * @param {boolean} faltaSdk
 */
async function confirmar(lista, faltaSdk) {
  console.log(`\nVou descarregar, para ${COMPILADOR_DAQUI}:`);
  for (const { nome, para, megas, endereco } of lista)
    console.log(`  ${nome}, ${megas} MB: ${para}\n    ${endereco}`);
  if (faltaSdk)
    console.log(
      `  SDK do Android, cerca de ${MEGAS_DO_SDK} MB, da Google.\n` +
        "    A Google mostra-te a licença dela. Lê-a e, se concordas, responde «y».",
    );
  console.log("Na primeira compilação, o Go e o Gradle ainda descarregam as bibliotecas que usam.");
  return /^s/i.test(await teclado.question("\nContinuo? (s/n): "));
}

/** @param {import("./ferramentas.mjs").Ferramenta} ferramenta */
async function instalarUma(ferramenta) {
  let ultima = -1;
  await instalar(ferramenta, (percentagem) => {
    if (percentagem === ultima) return;
    ultima = percentagem;
    process.stdout.write(`\r  ${ferramenta.nome}: ${percentagem}%`);
  });
  console.log(`\r  ${ferramenta.nome}: pronto`);
}

async function principal() {
  if (process.platform !== "win32") throw new Error("este instalador é só para Windows");
  const alvos = await escolher();
  if (!alvos.length) return console.log("Não instalei nada.");
  const lista = [...new Set(alvos.flatMap(emFalta))];
  const faltaSdk = alvos.includes("android") && sdkDoAndroid() === null;
  if (!lista.length && !faltaSdk) return console.log("Já está tudo instalado.");
  if (!(await confirmar(lista, faltaSdk))) return console.log("Não instalei nada.");
  for (const ferramenta of lista) await instalarUma(ferramenta);
  if (faltaSdk) {
    // o teclado passa para o programa da Google, que é quem pergunta pela licença
    teclado.close();
    instalarSdk();
  }
  for (const alvo of alvos) {
    const estado = estaPronto(alvo) ? "pronto a compilar" : "falta alguma coisa";
    console.log(`${NOMES[alvo]}: ${estado}`);
  }
  console.log("Volta à Oficina e carrega em «Exportar».");
}

try {
  await principal();
} catch (erro) {
  console.error("\n" + erro.message);
  process.exitCode = 1;
} finally {
  teclado.close();
  if (process.argv.includes("--janela")) {
    const ultimo = createInterface({ input: process.stdin, output: process.stdout });
    await ultimo.question("\nCarrega em Enter para fechar.");
    ultimo.close();
  }
}
