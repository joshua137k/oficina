// Corre as contas fora da janela, para ela nunca ficar presa. Parar uma corrida é fechar este trabalhador.
import { correr, sortear, tresMalhas, varrer } from "./estudo.js";
import { lerCsv } from "./csv.js";
onmessage = async ({ data: { acao, modulo, pedidos, semente, ...d } }) => {
  try {
    const estudo = (await import(modulo)).default, aoVivo = [];
    let feitas = 0, quantas = 1, ultimo = 0;
    const opcoes = { semente, progresso(f) { const t = performance.now(); if (t - ultimo < 100) return; ultimo = t; postMessage({ tipo: "avanco", parte: (feitas + f) / quantas, series: acao === "correr" ? aoVivo.map(({ junta, ...s }) => s) : null }); }, acabou() { feitas++; } };
    let r;
    if (acao === "correr") r = correr(estudo, pedidos, { ...opcoes, aoVivo });
    else if (acao === "variar") { quantas = d.lista.length; r = varrer(estudo, d.parametro, d.lista, pedidos, opcoes); }
    else if (acao === "malhas") { quantas = 3; r = tresMalhas(estudo, pedidos, { opcoes }); }
    else if (acao === "sortear") { quantas = d.quantas; r = sortear(estudo, d.entradas, d.quantas, pedidos, opcoes); }
    else if (acao === "medidas") {
      const m = estudo.medidas, f = await fetch(new URL(m.ficheiro, modulo));
      if (!f.ok) throw new Error(`não consegui abrir ${m.ficheiro}`);
      const pares = lerCsv(await f.text()).linhas.map(m.ler), casos = [...new Set(pares.map((p) => JSON.stringify(p.parametros)))];
      quantas = casos.length;
      const corridas = Object.fromEntries(casos.map((c) => [c, correr(estudo, { ...pedidos, ...JSON.parse(c) }, opcoes)]));
      r = { fonte: m.fonte, unidade: m.unidade ?? "", corridas: Object.values(corridas), pares: pares.map((p) => ({ ...p, calculado: corridas[JSON.stringify(p.parametros)].resultados[p.resultado] })) };
    }
    postMessage({ tipo: "fim", r });
  } catch (e) { postMessage({ tipo: "erro", mensagem: e.message }); }
};
