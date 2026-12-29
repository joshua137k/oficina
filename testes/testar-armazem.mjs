// O progresso de uma app compilada fica sempre em ficheiros.   node testes/testar-armazem.mjs
// Corre sem browser: a ponte da app e o localStorage são de imitação.
import { EmFicheiros } from "../motores/GameEngine/motor/extras/armazem.js";

let certos = 0;
let falhados = 0;
const verifica = (nome, bom, extra = "") => {
  if (bom) certos++;
  else falhados++;
  console.log(`${bom ? "  certo" : "FALHOU "}  ${nome}${bom ? "" : "  " + JSON.stringify(extra)}`);
};
const pausa = (ms) => new Promise((feito) => setTimeout(feito, ms));
const CHAVE = "motor:jogo:nivel";
const LIMITE = 60;

/** Um localStorage só em memória. @param {Record<string, string>} [dados] */
function limparLocal(dados = {}) {
  const mapa = new Map(Object.entries(dados));
  globalThis.localStorage = {
    get length() {
      return mapa.size;
    },
    key: (i) => [...mapa.keys()][i],
    getItem: (chave) => mapa.get(chave) ?? null,
    setItem: (chave, texto) => void mapa.set(chave, String(texto)),
    removeItem: (chave) => void mapa.delete(chave),
  };
}

/**
 * Os ficheiros de uma app. modo: "bem", "calado" (nunca responde) ou "recusa".
 * @param {Record<string, string>} [ficheiros]
 */
function discoFalso(ficheiros = {}) {
  const disco = { modo: "bem", ficheiros: { ...ficheiros } };
  const responder = async (faz) => {
    if (disco.modo === "calado") return new Promise(() => {});
    if (disco.modo === "recusa") throw new Error("recusado");
    return faz();
  };
  disco.fs = {
    read: (nome) => responder(() => disco.ficheiros[nome] ?? null),
    write: (nome, texto) => responder(() => void (disco.ficheiros[nome] = texto)),
  };
  return disco;
}

const noDisco = (disco) =>
  ["a", "b"]
    .map((letra) => JSON.parse(disco.ficheiros[`guardados/progresso-${letra}.json`] ?? "null"))
    .filter(Boolean)
    .sort((um, outro) => outro.vez - um.vez)[0]?.dados ?? null;
const gravacao = (vez, dados) => JSON.stringify({ vez, dados });

/** Um armazém que volta a tentar depressa, para o teste não ter de esperar. @param {object} disco */
function armazemDe(disco) {
  const armazem = new EmFicheiros(disco.fs);
  armazem._espera = 80;
  return armazem;
}

const avisos = [];
console.warn = (texto) => avisos.push(texto);

console.log("Com os ficheiros a responder");
limparLocal();
let disco = discoFalso();
let armazem = await armazemDe(disco).abrir(LIMITE);
armazem.escrever(CHAVE, "1");
verifica(
  "o que se escreve chega ao ficheiro",
  (await armazem.gravado()) && noDisco(disco)[CHAVE] === "1",
);
limparLocal();
armazem = await armazemDe(disco).abrir(LIMITE);
verifica("e lê-se de lá, sem localStorage", armazem.ler(CHAVE) === "1");
verifica("sem avisos", avisos.length === 0, avisos);

console.log("\nOs ficheiros demoram a responder");
limparLocal();
disco = discoFalso();
disco.modo = "calado";
armazem = await armazemDe(disco).abrir(LIMITE);
armazem.escrever(CHAVE, "2");
verifica("o jogo corre à mesma", armazem.ler(CHAVE) === "2");
verifica("e não diz que está gravado", (await armazem.gravado()) === false);
verifica("avisa uma vez", avisos.length === 1 && !/localStorage/.test(avisos[0]), avisos);
disco.modo = "bem";
await pausa(300);
verifica(
  "quando respondem, o progresso passa para o ficheiro",
  noDisco(disco)?.[CHAVE] === "2",
  disco.ficheiros,
);
verifica("e então diz que sim", await armazem.gravado());

console.log("\nO ficheiro tinha uma gravação que o jogo não viu");
limparLocal();
const antiga = gravacao(9, { [CHAVE]: "50", "motor:jogo:nome": "Ana", "motor:jogo:fora": "x" });
disco = discoFalso({ "guardados/progresso-a.json": antiga });
disco.modo = "recusa";
armazem = await armazemDe(disco).abrir(LIMITE);
armazem.escrever(CHAVE, "1");
armazem.escrever("motor:jogo:fora", "y");
armazem.apagar("motor:jogo:fora");
disco.modo = "bem";
await pausa(300);
const juntos = noDisco(disco);
verifica("vale o que o jogo escreveu agora", juntos[CHAVE] === "1", juntos);
verifica("o que ele não tocou fica", juntos["motor:jogo:nome"] === "Ana", juntos);
verifica("o que ele apagou sai", !("motor:jogo:fora" in juntos), juntos);
verifica(
  "a antiga fica inteira ao lado",
  disco.ficheiros["guardados/nao-visto-9.json"] === antiga,
  disco.ficheiros,
);

console.log("\nO disco falha a meio do jogo");
limparLocal();
disco = discoFalso();
armazem = await armazemDe(disco).abrir(LIMITE);
const falhas = [];
armazem.aoFalhar.add((erro) => falhas.push(erro.message));
disco.modo = "recusa";
armazem.escrever(CHAVE, "7");
verifica("diz que não gravou", (await armazem.gravado()) === false && falhas.length === 1, falhas);
disco.modo = "bem";
await pausa(300);
verifica("e grava sozinho quando o disco volta", noDisco(disco)?.[CHAVE] === "7", disco.ficheiros);

console.log("\nA app fechou antes de acabar de escrever");
limparLocal({ [CHAVE]: "8", "motor#vez": "12" });
disco = discoFalso({ "guardados/progresso-b.json": gravacao(11, { [CHAVE]: "7" }) });
armazem = await armazemDe(disco).abrir(LIMITE);
verifica("vale a cópia mais nova", armazem.ler(CHAVE) === "8");
verifica("e vai para o ficheiro", (await armazem.gravado()) && noDisco(disco)[CHAVE] === "8");
limparLocal();
disco = discoFalso({
  "guardados/progresso-a.json": "{estragado",
  "guardados/progresso-b.json": gravacao(4, { [CHAVE]: "4" }),
});
armazem = await armazemDe(disco).abrir(LIMITE);
verifica("com um ficheiro estragado vale o outro", armazem.ler(CHAVE) === "4");

console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
