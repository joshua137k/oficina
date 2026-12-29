// Os erros que passavam calados e o Personagem.mover(), num jogo a correr, nas duas físicas.
// node testes/testar-avisos.mjs [pasta para as fotos ou -] [jogo|real]
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  pasta,
  projeto,
  servidor,
  verifica,
} from "./jogo-de-prova.mjs";

/** Um guião com uma propriedade sem «tipo», um método que colide, e um mover() pedido a meio do passo. */
const GUIAO = `
import { Guiao } from "../motor/cena/index.js";
export default class extends Guiao {
  static propriedades = { vida: { valor: 4, min: 0 }, nome: "Rui" };
  atualizar(dt) {
    if (!window.pedido) return;
    window.fim = this.no.mover(window.pedido);
    window.pedido = null;
  }
  desenhar(listaDeInimigos) {}
}
`;

const malha = (nome, pos, tamanho, colisao = "fixa") =>
  criarNo("Malha", nome, { forma: "caixa", pos, tamanho, cor: "#7b8088", colisao });

const jogador = {
  ...criarNo("Personagem", "Jogador", { pos: [0, 0, 0], controlado: false }, [
    criarNo("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0] }),
  ]),
  guiao: { ficheiro: "guioes/prova.js" },
};

mkdirSync(join(pasta, "guioes"), { recursive: true });
writeFileSync(join(pasta, "guioes/prova.js"), GUIAO);
escreverCenas({
  prova: [
    criarNo("Ambiente", "Ar"),
    criarNo("Sol", "Sol", { rot: [-50, 35, 0] }),
    criarNo("Camara", "Camara", { pos: [0, 6, 10], rot: [-28, 0, 0] }),
    malha("Chao", [0, -0.5, 0], [30, 1, 30]),
    malha("Parede", [4, 1, 0], [0.5, 2, 6]),
    criarNo("CorpoFixo", "Estragada", { pos: [-6, 1, 0], tamanho: [1, 2, 1] }),
    criarNo("CorpoDinamico", "Caixote", { pos: [-3, 0.4, 8], tamanho: [0.8, 0.8, 0.8] }),
    jogador,
  ],
});

/** @param {number[]} a @param {number[]} b */
const perto = (a, b, folga = 0.08) => a.every((v, i) => Math.abs(v - b[i]) <= folga);

/** @param {"jogo" | "real"} qual */
async function provar(qual) {
  const pedido = JSON.stringify({ id: projeto.id, qual });
  await fetch(servidor.url + "api/fisica", { method: "POST", body: pedido });
  const pagina = await abrirCena("prova");
  const js = (codigo) => pagina.avaliar(`(async () => { ${codigo} })()`);
  const consola = (texto) => pagina.consola.filter((linha) => linha.texto.includes(texto));
  await js("await quadros(40)");

  verifica(
    "a propriedade sem «tipo» fica com o valor, não com o objeto",
    (await js(`return no("Jogador").guiao.vida`)) === 4,
    await js(`return no("Jogador").guiao.vida`),
  );
  verifica(
    "avisa do método «desenhar» que colide, com o ficheiro, e uma só vez",
    consola("desenhar(listaDeInimigos)").length === 1 &&
      consola("guioes/prova.js: o motor chama desenhar()").length === 1,
    pagina.consola.slice(-4),
  );
  verifica("não avisa do «atualizar(dt)»", !consola("o motor chama atualizar").length);

  // ---------- mover() ----------
  const antes = await js(`return [...no("Jogador").mundo]`);
  const um = await js(`
    const boneco = no("Jogador");
    const fim = boneco.mover([1, 0, 0]);
    return { fim, logo: [...boneco.mundo] };
  `);
  verifica(
    "mover() diz logo onde ficou",
    perto(um.fim, [antes[0] + 1, antes[1], antes[2]]),
    { antes, um },
  );
  const depois = await js(`await quadros(6); return [...no("Jogador").mundo]`);
  verifica("e o passo seguinte não o desfaz", perto(depois, um.fim), { um, depois });
  const dois = await js(`
    const boneco = no("Jogador");
    boneco.mover([-0.5, 0, 0]);
    const fim = boneco.mover([-0.5, 0, 0]);
    await quadros(6);
    return { fim, depois: [...boneco.mundo] };
  `);
  verifica(
    "duas vezes no mesmo instante somam-se",
    Math.abs(dois.fim[0] - (depois[0] - 1)) < 0.08 && perto(dois.depois, dois.fim),
    { depois, dois },
  );
  const doGuiao = await js(`
    window.fim = null;
    window.pedido = [0, 0, 2];
    await quadros(8);
    return { fim: window.fim, depois: [...no("Jogador").mundo] };
  `);
  verifica(
    "pedido dentro de um atualizar(), o passo do Personagem não o apaga",
    Math.abs(doGuiao.depois[2] - (dois.fim[2] + 2)) < 0.08,
    { dois, doGuiao },
  );
  const parede = await js(`
    const fim = no("Jogador").mover([20, 0, 0]);
    await quadros(6);
    return { fim, depois: [...no("Jogador").mundo] };
  `);
  verifica(
    "não atravessa a parede",
    parede.fim[0] > 2.5 && parede.fim[0] < 3.6 && parede.depois[0] < 3.6,
    parede,
  );

  const empurrao = await js(`
    const boneco = no("Jogador");
    boneco.teleportar(0, 0, 8);
    await quadros(6);
    boneco.mover([-4, 0, 0]);
    let maior = 0;
    for (let i = 0; i < 10; i++) {
      await quadros(1);
      const e = no("Caixote").corpo.estado();
      maior = Math.max(maior, Math.hypot(e.vx, e.vy, e.vz));
    }
    return { maior, caixote: [...no("Caixote").mundo], boneco: [...boneco.mundo] };
  `);
  verifica(
    "um mover() grande não atira o que apanha pelo caminho",
    empurrao.maior < 15 && empurrao.caixote[1] < 3,
    empurrao,
  );

  // ---------- o que não é número ----------
  const recusa = await js(`
    const parede = no("Estragada");
    parede.desconstruir();
    parede.tamanho = [1, NaN, 1];
    parede.construir();
    let atirado = "";
    try {
      __arvore.jogo.fisica.criar({ pos: [0, NaN, 0] });
    } catch (erro) {
      atirado = erro.name + ": " + erro.message;
    }
    const boneco = no("Jogador");
    boneco.corpo.teleportar(NaN, 0, 0);
    boneco.corpo.teleportar(NaN, 0, 0);
    await quadros(6);
    const raio = __arvore.jogo.fisica.raio([0, 1, 2], [1, 0, 0], 20, boneco.corpo);
    return { corpo: parede.corpo, atirado, onde: [...boneco.mundo], raio: raio?.distancia };
  `);
  verifica(
    "um nó com uma medida inválida fica sem corpo, e a consola diz qual",
    recusa.corpo === null && consola("Estragada»: «tamanho»").length === 1,
    { recusa, consola: pagina.consola.slice(-3) },
  );
  verifica(
    "criar() à mão atira um erro que diz o que está mal",
    recusa.atirado.startsWith("MedidaInvalida:") && recusa.atirado.includes("«pos»"),
    recusa.atirado,
  );
  verifica(
    "teleportar(NaN) não faz nada e avisa uma vez",
    recusa.onde.every(Number.isFinite) && consola("recusou teleportar()").length === 1,
    { recusa, consola: pagina.consola.slice(-3) },
  );
  verifica("os raios contra o resto continuam a bater", recusa.raio > 3 && recusa.raio < 4, recusa);

  const inesperados = pagina.consola.filter(
    (linha) =>
      linha.tipo === "erro" && !/favicon|A física recusou/.test(linha.texto),
  );
  verifica("sem outros erros na consola", !inesperados.length, inesperados.slice(0, 3));
  await pagina.fechar?.();
}

await correrPartes({ jogo: () => provar("jogo"), real: () => provar("real") });
