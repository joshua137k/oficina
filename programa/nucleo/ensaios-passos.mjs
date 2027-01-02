// Execução de passos, asserções e métricas de jogo sem janela para ensaios-jogo.mjs.
import { pausa } from "./ver.mjs";
import { clicar, escrever } from "./ver-pagina.mjs";
import { depurar, eDoDepurador } from "./mcp-depurador.mjs";

/**
 * Espera pelo arranque do jogo ou da página web sem janela.
 * @param {object} pagina
 * @param {boolean} usaMotor
 * @param {number} maximo
 * @returns {Promise<boolean>}
 */
export async function esperarArranque(pagina, usaMotor, maximo) {
  const fim = Date.now() + maximo;
  let errosSeguidos = 0;
  while (Date.now() < fim) {
    const cond = usaMotor ? "window.__motor?.tempo > 0.4" : "document.readyState === 'complete'";
    if (await pagina.ate(cond, 400)) return true;
    const temErro = pagina.consola.some((linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto));
    if (temErro && ++errosSeguidos > 5) return false;
  }
  return false;
}

/**
 * Recolhe métricas vivas de desempenho e orçamento do motor dentro da página.
 * @param {object} pagina
 * @returns {Promise<object | null>}
 */
export async function lerMetricas(pagina) {
  await pagina.avaliar("window.__motor?.render?.resumoMateriais?.(1)?.length").catch(() => null);
  await pausa(120);
  return pagina
    .avaliar(
      `window.__motor ? (() => {
        const e = __motor.estatisticas;
        const r = __motor.render;
        const re = r?.estatisticas;
        const t = re?.tempos ?? {};
        return {
          fps: Math.round(e.fps),
          msCpu: +e.msCpu.toFixed(2),
          piores5: +(e.msCpuPiores5 ?? 0).toFixed(2),
          maximo: +(e.msCpuMaximo ?? 0).toFixed(2),
          partes: {
            logica: +(e.msLogica ?? 0).toFixed(2),
            fisica: +(e.msFisica ?? 0).toFixed(2),
            niveis: +(t.niveis ?? 0).toFixed(2),
            tapados: +(t.tapados ?? 0).toFixed(2),
            sombras: +(t.sombras ?? 0).toFixed(2),
            lotes: +(t.lotes ?? 0).toFixed(2),
            acabamento: +(t.acabamento ?? 0).toFixed(2),
          },
          triangulos: re?.triangulos,
          sprites: re?.sprites,
          chamadas: re?.chamadas,
          erros: e.erros,
          materiais: r?.resumoMateriais?.(3) ?? [],
          avisoTapados: r?._avisoTapados ?? null,
        };
      })() : null`,
    )
    .catch(() => null);
}

/**
 * Executa uma espera condicional (esperarAte) até a expressão JS ser verdadeira ou expirar o limite.
 * @param {object} pagina
 * @param {object} passo
 * @param {object[]} afirmacoes
 */
async function correrEsperaCondicional(pagina, passo, afirmacoes) {
  const limite = Math.max(200, Math.min(30000, Number(passo.limiteMs ?? 5000)));
  const inicio = Date.now();
  let pronto = false;
  let ultimoErro = "";
  while (Date.now() - inicio < limite) {
    try {
      if (await pagina.avaliar(passo.esperarAte)) {
        pronto = true;
        break;
      }
    } catch (erro) {
      ultimoErro = erro.message.split("\n")[0];
    }
    await pausa(100);
  }
  afirmacoes.push({
    nome: passo.nome || `esperarAte(${passo.esperarAte})`,
    passou: pronto,
    detalhe: pronto ? `${Date.now() - inicio} ms` : ultimoErro || `expirou após ${limite} ms`,
  });
}

/**
 * Valida afirmações de FPS e orçamento de renderização.
 * @param {object} pagina
 * @param {object} passo
 * @param {object[]} afirmacoes
 */
async function correrAfirmacaoDesempenho(pagina, passo, afirmacoes) {
  const metricas = await lerMetricas(pagina);
  if (passo.afirmarFps !== undefined) {
    const minFps = Number(passo.afirmarFps) || 1;
    const fps = metricas?.fps ?? 0;
    afirmacoes.push({ nome: passo.nome || `FPS >= ${minFps}`, passou: fps >= minFps, detalhe: `${fps} fps` });
  }
  if (passo.afirmarOrcamento && metricas) {
    const lim = passo.afirmarOrcamento;
    const falhas = [];
    if (lim.triangulos && metricas.triangulos > lim.triangulos) {
      falhas.push(`triângulos ${metricas.triangulos} > ${lim.triangulos}`);
    }
    if (lim.chamadas && metricas.chamadas > lim.chamadas) {
      falhas.push(`chamadas ${metricas.chamadas} > ${lim.chamadas}`);
    }
    if (lim.msCpu && metricas.msCpu > lim.msCpu) falhas.push(`CPU ${metricas.msCpu} > ${lim.msCpu} ms`);
    const resumo = `${metricas.triangulos ?? metricas.sprites} / ${metricas.chamadas} ch / ${metricas.msCpu} ms`;
    afirmacoes.push({
      nome: passo.nome || "Dentro do orçamento",
      passou: falhas.length === 0,
      detalhe: falhas.length ? falhas.join(", ") : resumo,
    });
  }
}

/**
 * Avalia passos de asserção (afirmar, afirmarIgual, afirmarExiste, afirmarSemErros, afirmarFps, afirmarOrcamento).
 * @param {object} pagina
 * @param {object} passo
 * @param {object[]} afirmacoes
 * @returns {Promise<boolean>}
 */
async function correrAfirmacao(pagina, passo, afirmacoes) {
  if (passo.afirmar !== undefined) {
    try {
      const val = await pagina.avaliar(passo.afirmar);
      afirmacoes.push({ nome: passo.nome || passo.afirmar, passou: !!val, detalhe: JSON.stringify(val) });
    } catch (erro) {
      afirmacoes.push({ nome: passo.nome || passo.afirmar, passou: false, detalhe: erro.message.split("\n")[0] });
    }
    return true;
  }
  if (passo.afirmarIgual !== undefined) {
    try {
      const val = await pagina.avaliar(passo.afirmarIgual);
      const tol = Number(passo.tolerancia ?? 0);
      const igual =
        tol > 0 && typeof val === "number" && typeof passo.esperado === "number"
          ? Math.abs(val - passo.esperado) <= tol
          : JSON.stringify(val) === JSON.stringify(passo.esperado);
      const detalhe = `obtido=${JSON.stringify(val)} esperado=${JSON.stringify(passo.esperado)}`;
      const nomeAf = passo.nome || `${passo.afirmarIgual} == ${JSON.stringify(passo.esperado)}`;
      afirmacoes.push({ nome: nomeAf, passou: igual, detalhe });
    } catch (erro) {
      const falhaMsg = erro.message.split("\n")[0];
      afirmacoes.push({ nome: passo.nome || passo.afirmarIgual, passou: false, detalhe: falhaMsg });
    }
    return true;
  }
  if (passo.afirmarExiste !== undefined) {
    const alvo = String(passo.afirmarExiste);
    const expr = `!!window.__arvore?.cena?.obter(${JSON.stringify(alvo)})`;
    const existe = await pagina.avaliar(expr).catch(() => false);
    const nomeAf = passo.nome || `nó existe: ${alvo}`;
    afirmacoes.push({ nome: nomeAf, passou: !!existe, detalhe: existe ? "existe" : "falta" });
    return true;
  }
  if (passo.afirmarSemErros) {
    const erros = pagina.consola.filter((linha) => linha.tipo === "erro" && !/favicon/.test(linha.texto));
    afirmacoes.push({
      nome: passo.nome || "0 erros na consola",
      passou: erros.length === 0,
      detalhe: erros.length ? erros[0].texto.slice(0, 160) : "0 erros",
    });
    return true;
  }
  if (passo.afirmarFps !== undefined || passo.afirmarOrcamento) {
    await correrAfirmacaoDesempenho(pagina, passo, afirmacoes);
    return true;
  }
  return false;
}

/**
 * Simula um arrasto suave do rato entre dois pontos do ecrã.
 * @param {object} pagina
 * @param {{ de: number[], para: number[], ms?: number }} arrasto
 */
async function correrArrasto(pagina, arrasto) {
  const [iniX, iniY] = arrasto.de;
  const [fimX, fimY] = arrasto.para;
  const duracao = arrasto.ms ?? 250;
  const etapas = Math.max(3, Math.min(30, Math.round(duracao / 25)));
  await pagina.rato("mover", iniX, iniY);
  await pagina.rato("descer", iniX, iniY);
  for (let k = 1; k <= etapas; k++) {
    const frac = k / etapas;
    await pagina.rato("mover", iniX + (fimX - iniX) * frac, iniY + (fimY - iniY) * frac);
    await pausa(Math.round(duracao / etapas));
  }
  await pagina.rato("subir", fimX, fimY);
}

/**
 * Executa um único passo de interação (tecla, segurar, rato, toque, esperar, clicar, escrever, js, foto).
 * @param {object} pagina
 * @param {object} passo
 * @param {number} indice
 * @param {object} estado
 * @returns {Promise<boolean>}
 */
export async function correrPassoInteracao(pagina, passo, indice, estado) {
  if (passo.esperarAte) {
    await correrEsperaCondicional(pagina, passo, estado.afirmacoes);
    return true;
  }
  if (await correrAfirmacao(pagina, passo, estado.afirmacoes)) return true;
  if (passo.tecla) await pagina.tecla(passo.tecla, Math.min(8000, passo.ms ?? 80));
  if (Array.isArray(passo.segurar) && passo.segurar.length) {
    const duracao = Math.min(8000, Number(passo.ms ?? 300));
    await Promise.all(passo.segurar.map((codigo) => pagina.tecla(codigo, duracao)));
  }
  if (passo.esperar) {
    const limite = 120000;
    const total = Math.max(0, Math.min(limite, Number(passo.esperar) || 0));
    if (passo.esperar > limite) estado.notas.push(`esperar limitado a ${limite} ms (pediste ${passo.esperar} ms).`);
    for (let falta = total; falta > 0; ) {
      const fatia = Math.min(5000, falta);
      await pausa(fatia);
      falta -= fatia;
      if (falta > 0) await pagina.avaliar("1").catch(() => {});
    }
  }
  if (passo.toque) {
    const [posX, posY] = passo.toque;
    await pagina.rato("mover", posX, posY);
    await pagina.rato("descer", posX, posY);
    await pausa(passo.ms ?? 60);
    await pagina.rato("subir", posX, posY);
  }
  if (passo.rato?.de && passo.rato?.para) await correrArrasto(pagina, passo.rato);
  if (passo.clicar !== undefined || passo.escrever) {
    try {
      if (passo.escrever) await escrever(pagina, passo.escrever);
      else await clicar(pagina, passo.clicar);
    } catch (erro) {
      estado.notas.push(`Parei no passo ${indice + 1} (${JSON.stringify(passo)}): ${erro.message}`);
      estado.afirmacoes.push({ nome: `passo ${indice + 1}`, passou: false, detalhe: erro.message });
      return false;
    }
    await pausa(passo.ms ?? 250);
  }
  if (passo.js) {
    try {
      estado.notas.push(`${passo.js} = ${JSON.stringify(await pagina.avaliar(passo.js))}`);
    } catch (erro) {
      estado.notas.push(`${passo.js} deu erro: ${erro.message.split("\n")[0]}`);
    }
  }
  if (eDoDepurador(passo)) estado.notas.push(await depurar(pagina, passo));
  if (passo.foto) {
    const rotulo = typeof passo.foto === "string" ? passo.foto : `passo-${indice + 1}`;
    estado.fotos.push({ rotulo, buffer: await pagina.imagem() });
  }
  return true;
}
