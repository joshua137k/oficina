#!/usr/bin/env node
// Verificador geral de cenas de um projeto: tipos, propriedades, limites, nomes repetidos, ligações, caminhos e ficheiros em falta.
// Também corre pela linha de comandos: node programa/nucleo/verificar.mjs <nome ou pasta do projeto>
import { estadoDosTextos, validaLingua } from "./textos.mjs";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { erroNasAnimacoes } from "../../motores/GameEngine/motor/cena/animador.js";
import { erroNosEventosDaAnimacao } from "../../motores/GameEngine/motor/cena/modelo.js";
import { lerGrupos } from "../../motores/GameEngine/motor/cena/camara.js";
import { filhosMontados, seguirMontado } from "../../motores/GameEngine/motor/cena/mudancas.js";
import { MATERIAL } from "../../motores/GameEngine/motor/cena/visuais.js";
import { erroDaEscultura } from "../../motores/GameEngine/motor/extras/terreno.js";
import * as C from "./cenas.mjs";
import { erroNosMateriais, lerCabecalho, materiaisDoGlb, nomesAMais } from "./materiais.mjs";
import { erroNasFormas, formasDoGlb } from "./formas.mjs";
import { TIPOS_ANIMADOS, alvoDaArvore, faltasNoAlvo, faltasNoModelo } from "./estados.mjs";
import { erroNoGrafo } from "../../motores/GameEngine/motor/cena/estados-validar.js";
import { erroNasAnimacoesDoSprite } from "../../motores/GameEngine/motor/cena/sprite-animacoes.js";
import { verTileset } from "../../motores/GameEngine/motor/r2d/mosaicos.js";
import * as P from "./projetos.mjs";
import { emTexto, relatorio } from "./legivel.mjs";
import { dicasDeOtimizacao3d } from "./otimizar-diagnostico.mjs";

const SEMPRE = new Set([
  "pos",
  "rot",
  "escala",
  "visivel",
  "grupoVisual",
  "juntarNoJogo",
  "tamanhoZona",
  "nota",
]);

/**
 * Os nomes que uma Camara diz não ver e que nenhum nó usa: quase sempre estão mal escritos.
 * @param {Map<string, { raiz: object }>} cenas
 * @param {(texto: string) => boolean} escritoNumGuiao
 * @returns {{ ficheiro: string, no: string, nome: string }[]}
 */
function gruposQueNinguemUsa(cenas, escritoNumGuiao) {
  const usados = new Set();
  const pedidos = [];
  const ver = (no, ficheiro) => {
    const { grupoVisual, naoVe } = no?.props ?? {};
    if (typeof grupoVisual === "string") usados.add(grupoVisual);
    if (typeof naoVe === "string")
      for (const nome of lerGrupos(naoVe)) pedidos.push({ ficheiro, no: no.nome ?? "", nome });
    for (const mudanca of Object.values(no?.mudancas ?? {})) ver(mudanca, ficheiro);
    if (Array.isArray(no?.filhos)) for (const filho of no.filhos) ver(filho, ficheiro);
  };
  for (const [ficheiro, { raiz }] of cenas) ver(raiz, ficheiro);
  return pedidos.filter(({ nome }) => !usados.has(nome) && !escritoNumGuiao(nome));
}

function existeNoProjeto(p, caminho) {
  try {
    return existsSync(P.resolver(p, caminho));
  } catch {
    return false;
  }
}

/**
 * Segue um caminho relativo ou absoluto numa árvore JSON, também para dentro das cópias de outras cenas.
 * Devolve "ok", "dentro" (entra numa cena que não se leu) ou o segmento em falta.
 */
function seguirNo(raiz, pilha, caminho, lerRaiz) {
  if (!caminho || caminho === ".") return { estado: "ok", no: pilha.at(-1) };
  const cur = caminho.startsWith("/") ? [raiz] : [...pilha];
  for (const s of String(caminho)
    .split("/")
    .filter((x) => x && x !== ".")) {
    if (s === "..") {
      cur.pop();
      if (!cur.length) return { estado: "falta", parte: ".." };
      continue;
    }
    const topo = cur.at(-1);
    const filhos = filhosMontados(topo, lerRaiz);
    const f = (filhos ?? topo.filhos ?? []).find((x) => x.nome === s);
    if (!f) return filhos ? { estado: "falta", parte: s } : { estado: "dentro" };
    cur.push(f);
  }
  return { estado: "ok", no: cur.at(-1) };
}

/**
 * Conta os triângulos de um ficheiro .glb/.gltf pelo cabeçalho JSON (sem descodificar o binário).
 * @param {string} caminho
 * @returns {number}
 */
function triangulosDoGlb(caminho) {
  const j = lerCabecalho(caminho);
  const acessores = j.accessors ?? [];
  let total = 0;
  for (const malha of j.meshes ?? []) {
    for (const prim of malha.primitives ?? []) {
      if (prim.mode !== undefined && prim.mode !== 4) continue;
      const ind = prim.indices !== undefined ? acessores[prim.indices] : null;
      const pos = prim.attributes?.POSITION !== undefined ? acessores[prim.attributes.POSITION] : null;
      const n = ind?.count ?? pos?.count ?? 0;
      total += Math.floor(n / 3);
    }
  }
  return total;
}

/** Verifica todo um projeto (projeto.json, módulos, todas as .cena.json). */
export async function verificarProjeto(p) {
  const erros = [];
  const avisos = [];
  const cenasResumo = [];
  const err = (cena, no, mensagem) => erros.push({ cena, no, mensagem, severidade: "erro" });
  const av = (cena, no, mensagem) => avisos.push({ cena, no, mensagem, severidade: "aviso" });

  /**
   * O grafo de uma ArvoreDeAnimacao: a forma dele, e o que pede que o alvo não tem.
   * @param {string} cena
   * @param {string} no O caminho do nó.
   * @param {string} prop Como se diz a propriedade na mensagem.
   * @param {object} grafo
   * @param {object | null} alvo O Modelo, o SpriteAnimado2D ou o Animador, se se souber qual é.
   */
  const verGrafo = (cena, no, prop, grafo, alvo) => {
    const erro = erroNoGrafo(grafo);
    if (erro) return err(cena, no, `${prop}: ${erro}`);
    if (!alvo || alvo.cena) return;
    if (alvo.tipo !== "Modelo") {
      for (const falta of faltasNoAlvo(grafo, alvo)) err(cena, no, `${prop}: ${falta}`);
      return;
    }
    const ficheiro = alvo.props?.ficheiro;
    if (!ficheiro || !existeNoProjeto(p, ficheiro)) return;
    try {
      for (const falta of faltasNoModelo(grafo, P.dentro(p, ficheiro)))
        err(cena, no, `${prop}: ${ficheiro} ${falta}`);
    } catch (falha) {
      err(cena, no, `não consegui ler ${ficheiro}: ${falha.message}`);
    }
  };

  /**
   * As caras de um Modelo: a forma da tabela, e os nomes que o .glb não tem.
   * @param {string} cena
   * @param {string} no O caminho do nó.
   * @param {string} prop Como se diz a propriedade na mensagem.
   * @param {unknown} pesos
   * @param {string | undefined} modelo
   */
  const verFormas = (cena, no, prop, pesos, modelo) => {
    const erro = erroNasFormas(pesos);
    if (erro) return err(cena, no, `${prop}: ${erro}`);
    if (!modelo || !Object.keys(pesos).length || !existeNoProjeto(p, modelo)) return;
    let ha;
    try {
      ha = formasDoGlb(P.dentro(p, modelo));
    } catch (falha) {
      return err(cena, no, `não consegui ler ${modelo}: ${falha.message}`);
    }
    const nomes = ha.join(", ") || "nenhuma";
    for (const nome of Object.keys(pesos).filter((um) => !ha.includes(um)))
      av(cena, no, `${prop}: ${modelo} não tem a forma «${nome}» (tem: ${nomes})`);
  };

  let pj = null;
  if (existeNoProjeto(p, "projeto.json")) {
    try {
      pj = JSON.parse(P.ler(p, "projeto.json").texto);
    } catch (e) {
      err("projeto.json", "", `JSON inválido: ${e.message}`);
    }
  } else if (p.tipo === "jogo") {
    err("projeto.json", "", "falta projeto.json");
  }

  if (pj) {
    if (pj.cenaPrincipal && !existeNoProjeto(p, pj.cenaPrincipal))
      err("projeto.json", "", `a cena principal não existe: ${pj.cenaPrincipal}`);
    for (const m of pj.modulos ?? [])
      if (!existeNoProjeto(p, m)) err("projeto.json", "", `falta o módulo: ${m}`);
    const sv = typeof pj.servidor === "string" ? pj.servidor : pj.servidor?.ficheiro;
    if (sv && !existeNoProjeto(p, sv))
      err("projeto.json", "", `falta o servidor do projeto: ${sv}`);
    if (pj.orcamento && typeof pj.orcamento === "object") {
      for (const k of ["triangulos", "chamadas", "memoriaMb", "msCpu"]) {
        if (
          pj.orcamento[k] !== undefined &&
          !(Number.isFinite(pj.orcamento[k]) && pj.orcamento[k] > 0)
        )
          err("projeto.json", "", `orçamento inválido em «${k}»: ${pj.orcamento[k]}`);
      }
    }
  }

  if (pj?.linguas !== undefined) {
    if (!Array.isArray(pj.linguas) || pj.linguas.some((l) => !validaLingua(l)))
      err("projeto.json", "", '«linguas» é uma lista de códigos de duas letras: ["pt", "en"]');
    else
      try {
        for (const e of await estadoDosTextos(p))
          if (!e.ficheiro) err("projeto.json", "", `falta o ficheiro textos/${e.lingua}.json`);
          else if (e.faltam.length)
            av(
              `textos/${e.lingua}.json`,
              "",
              `${e.faltam.length} de ${e.total} textos por traduzir: ${e.faltam
                .slice(0, 5)
                .map((s) => `«${s.split("\n")[0].slice(0, 40)}»`)
                .join(", ")}${e.faltam.length > 5 ? "…" : ""}`,
            );
      } catch (e) {
        err("projeto.json", "", e.message);
      }
  }

  const listaCenas = P.ficheiros(p)
    .filter((f) => !f.pasta && f.caminho.endsWith(".cena.json"))
    .map((f) => f.caminho);
  const cenasCarregadas = new Map();
  for (const f of listaCenas) {
    try {
      const j = JSON.parse(P.ler(p, f).texto);
      if (!j?.raiz) err(f, "", "falta «raiz»");
      else cenasCarregadas.set(f, j);
    } catch (e) {
      err(f, "", `JSON inválido: ${e.message}`);
    }
  }

  const lerRaiz = (ficheiro) => cenasCarregadas.get(ficheiro)?.raiz;

  // os guiões das cenas correm à parte, com os módulos: daí vêm as propriedades, os sinais e os métodos deles
  const usados = new Set();
  for (const { raiz } of cenasCarregadas.values())
    (function ver(n) {
      const g = n?.guiao?.ficheiro;
      if (typeof g === "string" && existeNoProjeto(p, g)) usados.add(g);
      Object.values(n?.mudancas ?? {}).forEach(ver);
      if (Array.isArray(n?.filhos)) n.filhos.forEach(ver);
    })(raiz);
  const T = await C.tiposDe(p, [...usados]);
  for (const a of T.avisos) av("projeto.json", "", a);
  const textos = new Map();
  for (const f of usados) {
    const g = T.guioes?.get(f);
    if (g?.erro)
      (g.grave ? err : av)(
        f,
        "",
        g.grave
          ? `o guião tem um erro: ${g.erro}`
          : `não consegui ler as propriedades deste guião fora do browser: ${g.erro}`,
      );
    for (const pedido of g?.precarregar ?? [])
      if (typeof pedido !== "string" || !existeNoProjeto(p, pedido))
        err(f, "", `falta o ficheiro de «static precarregar»: ${pedido}`);
    try {
      textos.set(f, P.ler(p, f).texto);
    } catch {
      /* já foi dito */
    }
  }
  /** O que um nó é: { tipo, info, guiao }. Um nó que usa outra cena é o que for a raiz dela. info null: não se sabe. */
  const oQueE = (no) => {
    let n = no;
    let guiao = no.guiao?.ficheiro;
    let prof = 0;
    while (n?.cena && prof++ < 8) {
      n = cenasCarregadas.get(n.cena)?.raiz;
      guiao ??= n?.guiao?.ficheiro;
    }
    const tipo = n && !n.cena ? (n.tipo ?? "No3D") : null;
    return { tipo, info: tipo ? (T.tipos.get(tipo) ?? null) : null, guiao };
  };
  /** true, false, ou null quando não se consegue saber. */
  const temMetodo = (no, metodo) => {
    const { info, guiao } = oQueE(no);
    const g = guiao ? T.guioes?.get(guiao) : null;
    if (!info?.metodos || (guiao && (!g || g.erro))) return null;
    if (info.metodos.includes(metodo) || g?.metodos.includes(metodo)) return true;
    return guiao && (textos.get(guiao) ?? "").split(/[^\p{L}\p{N}_$]+/u).includes(metodo)
      ? null
      : false; // pode ser um campo da classe
  };
  const temSinal = (no, sinal) => {
    const { info, guiao } = oQueE(no);
    const g = guiao ? T.guioes?.get(guiao) : null;
    if (!info || (guiao && (!g || g.erro))) return null;
    return info.sinais.includes(sinal) || !!g?.sinais.includes(sinal);
  };

  const cicloDe = (ficheiro, pilha = []) => {
    if (pilha.includes(ficheiro)) return [...pilha, ficheiro].join(" → ");
    const c = cenasCarregadas.get(ficheiro);
    if (!c) return null;
    const prox = [...pilha, ficheiro];
    const ver = (n) => {
      if (n.cena) {
        const r = cicloDe(n.cena, prox);
        if (r) return r;
      }
      for (const q of n.filhos ?? []) {
        const r = ver(q);
        if (r) return r;
      }
      return null;
    };
    return ver(c.raiz);
  };

  for (const [ficheiro, j] of cenasCarregadas) {
    const errosAntes = erros.length;
    const avisosAntes = avisos.length;
    let totalNos = 0;

    const ciclo = cicloDe(ficheiro);
    if (ciclo) err(ficheiro, j.raiz.nome ?? "", `ciclo de cenas: ${ciclo}`);

    const ver = (no, pilha, onde) => {
      totalNos++;
      if (!no || typeof no !== "object") {
        err(ficheiro, onde, "nó inválido");
        return;
      }
      const nome = no.nome ?? "(sem nome)";
      const aqui = onde ? `${onde}/${nome}` : nome;
      if (!no.nome || /[\\/]/.test(no.nome))
        err(ficheiro, aqui, "nome inválido ou em falta (não pode ter barras)");

      const novaPilha = [...pilha, no];
      let tipoNome = no.tipo ?? "No3D";
      let esquema = null;

      if (no.cena) {
        if (!existeNoProjeto(p, no.cena))
          err(ficheiro, aqui, `falta a cena referenciada: ${no.cena}`);
        else {
          let alvo = cenasCarregadas.get(no.cena)?.raiz;
          let prof = 0;
          while (alvo?.cena && prof++ < 8) alvo = cenasCarregadas.get(alvo.cena)?.raiz;
          tipoNome = alvo?.tipo ?? "No3D";
          esquema = T.tipos.get(tipoNome)?.props ?? null;
        }
      } else {
        const info = T.tipos.get(tipoNome);
        if (!info) err(ficheiro, aqui, `tipo desconhecido: «${tipoNome}»`);
        else esquema = info.props;
      }

      const verValor = (k, v, d, de = "") => {
        if (d.tipo === "numero" || d.tipo === "inteiro") {
          if (!Number.isFinite(v))
            err(ficheiro, aqui, `${de}«${k}» tem de ser um número (tem ${JSON.stringify(v)})`);
          else {
            if (d.min !== undefined && v < d.min)
              av(ficheiro, aqui, `${de}«${k}» = ${v} abaixo do mínimo (${d.min})`);
            if (d.max !== undefined && v > d.max)
              av(ficheiro, aqui, `${de}«${k}» = ${v} acima do máximo (${d.max})`);
          }
        } else if (d.tipo === "sim" && typeof v !== "boolean") {
          err(ficheiro, aqui, `${de}«${k}» tem de ser true ou false`);
        } else if (d.tipo === "cor" && (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v))) {
          err(ficheiro, aqui, `${de}«${k}» tem de ser uma cor #rrggbb (tem ${JSON.stringify(v)})`);
        } else if (d.tipo === "opcao") {
          const ops = d.opcoes.map((o) => (Array.isArray(o) ? o[0] : o));
          if (!ops.includes(v))
            err(
              ficheiro,
              aqui,
              `${de}«${k}» = ${JSON.stringify(v)} não é válido (há: ${ops.join(", ")})`,
            );
        } else if (d.tipo === "vetor") {
          if (!Array.isArray(v) || v.length !== d.valor.length || !v.every(Number.isFinite))
            err(ficheiro, aqui, `${de}«${k}» tem de ser um vetor de ${d.valor.length} números`);
        } else if (d.tipo === "recurso") {
          if (typeof v !== "string")
            err(ficheiro, aqui, `${de}«${k}» tem de ser um caminho de ficheiro`);
          else if (v && !existeNoProjeto(p, v))
            err(ficheiro, aqui, `falta o ficheiro de ${de}«${k}»: ${v}`);
        } else if (d.tipo === "materiais") {
          const e = erroNosMateriais(v);
          if (e) {
            err(ficheiro, aqui, `${de}«${k}»: ${e}`);
            return;
          }
          for (const f of new Set(Object.values(v)))
            if (f && !existeNoProjeto(p, f))
              err(ficheiro, aqui, `falta o ficheiro de ${de}«${k}»: ${f}`);
          const modelo = no.props?.[d.de];
          if (!modelo || !Object.keys(v).length || !existeNoProjeto(p, modelo)) return;
          let nomes;
          try {
            nomes = materiaisDoGlb(P.dentro(p, modelo));
          } catch (x) {
            err(ficheiro, aqui, `não consegui ler ${modelo}: ${x.message}`);
            return;
          }
          for (const nome of nomesAMais(v, nomes))
            av(
              ficheiro,
              aqui,
              `${de}«${k}»: ${modelo} não tem o material «${nome}» (tem: ${nomes.map((q) => q || "(sem nome)").join(", ") || "nenhum"})`,
            );
        } else if (d.tipo === "formas") {
          verFormas(ficheiro, aqui, `${de}«${k}»`, v, no.props?.[d.de]);
        } else if (d.tipo === "grafo") {
          const pedido = no.props?.modelo;
          const seguido = pedido ? seguirNo(j.raiz, novaPilha, pedido, lerRaiz).no : null;
          const achado = pedido ? { alvo: seguido, certo: true } : alvoDaArvore(pilha.at(-1));
          const tipoDele = seguido && oQueE(seguido).tipo;
          const temEstados = !!v?.camadas?.length;
          if (tipoDele && !TIPOS_ANIMADOS.includes(tipoDele)) {
            const serve = "um Modelo, um SpriteAnimado2D ou um Animador";
            err(ficheiro, aqui, `«modelo» aponta para «${pedido}», que é um ${tipoDele}. Tem de ser ${serve}`);
          } else if (temEstados && !achado.alvo && achado.certo && !pedido) {
            av(ficheiro, aqui, "não há nada para animar: põe-na junto de um Modelo, SpriteAnimado2D ou Animador");
          }
          verGrafo(ficheiro, aqui, `${de}«${k}»`, v, achado.certo ? achado.alvo : null);
        } else if (d.tipo === "no" && typeof v === "string" && v) {
          const r = seguirNo(j.raiz, novaPilha, v, lerRaiz);
          if (r.estado === "falta")
            av(
              ficheiro,
              aqui,
              `${de}«${k}» aponta para «${v}», que não existe (falta «${r.parte}»)`,
            );
        } else if (d.tipo === "quadros") {
          const erro = erroNasAnimacoesDoSprite(v);
          if (erro) err(ficheiro, aqui, `${de}«${k}»: ${erro}`);
        } else if (d.tipo === "eventosAnimacao") {
          const e = erroNosEventosDaAnimacao(v);
          if (e) err(ficheiro, aqui, `eventos da animação inválidos: ${e}`);
          else
            for (const [anNome, lista] of Object.entries(v ?? {}))
              for (const ev of lista ?? [])
                if (ev.metodo) {
                  const r = seguirNo(j.raiz, novaPilha, ev.no || ".", lerRaiz);
                  if (r.estado === "falta")
                    av(
                      ficheiro,
                      aqui,
                      `evento em «${anNome}» (${ev.t} s): falta o nó «${ev.no}»`,
                    );
                  else if (r.no && temMetodo(r.no, ev.metodo) === false)
                    err(
                      ficheiro,
                      aqui,
                      `evento em «${anNome}» (${ev.t} s): «${r.no.nome}» não tem o método ${ev.metodo}()`,
                    );
                }
        } else if (d.tipo === "animacoes") {
          const e = erroNasAnimacoes(v);
          if (e) err(ficheiro, aqui, `animações inválidas: ${e}`);
          else
            for (const [anNome, an] of Object.entries(v ?? {})) {
              for (const [idx, pista] of (an.pistas ?? []).entries()) {
                const r = seguirNo(j.raiz, novaPilha, pista.no, lerRaiz);
                if (r.estado === "falta")
                  av(
                    ficheiro,
                    aqui,
                    `animação «${anNome}», pista ${idx + 1}: falta o nó «${pista.no}»`,
                  );
                if (pista.tipo === "chamar" && r.no)
                  for (const ch of pista.chaves ?? [])
                    if (temMetodo(r.no, ch.metodo) === false)
                      err(
                        ficheiro,
                        aqui,
                        `animação «${anNome}»: «${r.no.nome}» não tem o método ${ch.metodo}()`,
                      );
                if (pista.tipo === "clip" && r.no?.tipo === "SpriteAnimado2D")
                  for (const { v: nome } of pista.chaves ?? [])
                    if (!Object.hasOwn(r.no.props?.animacoes ?? {}, nome))
                      err(
                        ficheiro,
                        aqui,
                        `animação «${anNome}»: o sprite «${r.no.nome}» não tem a animação «${nome}»`,
                      );
                if (pista.tipo === "clip")
                  for (const ch of pista.chaves ?? [])
                    if (ch.ficheiro && !existeNoProjeto(p, ch.ficheiro))
                      err(ficheiro, aqui, `animação «${anNome}»: falta o ficheiro ${ch.ficheiro}`);
              }
            }
        }
      };
      for (const [k, v] of Object.entries((typeof no.props === "object" && no.props) || {})) {
        if (SEMPRE.has(k)) {
          if (
            ["pos", "rot", "escala"].includes(k) &&
            !(Number.isFinite(v) && k === "escala") &&
            !(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) &&
            !esquema?.[k]
          )
            err(
              ficheiro,
              aqui,
              `«${k}» tem de ser uma lista de 3 números (tem ${JSON.stringify(v)})`,
            );
        }
        if (!esquema) continue;
        if (esquema[k]) verValor(k, v, esquema[k]);
        else if (!SEMPRE.has(k)) err(ficheiro, aqui, `${tipoNome} não tem a propriedade «${k}»`);
      }
      const eu = oQueE(no);
      const meu = eu.guiao ? T.guioes?.get(eu.guiao) : null;
      if (meu && !meu.erro)
        for (const [k, v] of Object.entries(
          (typeof no.guiao?.props === "object" && no.guiao.props) || {},
        )) {
          if (meu.props[k]) verValor(k, v, meu.props[k], "guião, ");
          else
            av(
              ficheiro,
              aqui,
              `o guião ${eu.guiao} já não tem a propriedade «${k}», e o valor dela não serve para nada`,
            );
        }

      if (no.guiao?.ficheiro && !existeNoProjeto(p, no.guiao.ficheiro))
        err(ficheiro, aqui, `falta o guião: ${no.guiao.ficheiro}`);

      if (tipoNome === "Mapa2D" && esquema?.tileset && !no.cena) {
        const omissao = Object.entries(esquema).map(([nome, { valor }]) => [nome, valor]);
        const { erros: maus, avisos: fracos } = verTileset({
          ...Object.fromEntries(omissao),
          ...no.props,
        });
        for (const mau of maus) err(ficheiro, aqui, mau);
        for (const fraco of fracos) av(ficheiro, aqui, fraco);
      }

      if (
        tipoNome === "Modelo" &&
        no.props?.ficheiro &&
        !no.props.ficheiroLonge &&
        !no.props.lodAuto &&
        existeNoProjeto(p, no.props.ficheiro)
      ) {
        try {
          const tri = triangulosDoGlb(P.dentro(p, no.props.ficheiro));
          if (tri > 10000) {
            av(
              ficheiro,
              aqui,
              `o modelo ${no.props.ficheiro} tem ${tri.toLocaleString("pt-PT")} triângulos sem níveis de detalhe: liga «Níveis automáticos» ou indica um «Modelo simples»`,
            );
          }
        } catch {
          /* já assinalado se o ficheiro estiver estragado */
        }
      }

      for (const l of no.ligacoes ?? []) {
        if (!l.sinal || !l.metodo) {
          err(ficheiro, aqui, "ligação de sinal incompleta (falta sinal ou método)");
          continue;
        }
        const r = seguirNo(j.raiz, novaPilha, l.para || ".", lerRaiz);
        if (r.estado === "falta")
          err(
            ficheiro,
            aqui,
            `ligação de «${l.sinal}»: não existe o nó «${l.para}» (falta «${r.parte}»)`,
          );
        else if (r.no && temMetodo(r.no, l.metodo) === false)
          err(
            ficheiro,
            aqui,
            `ligação de «${l.sinal}»: «${r.no.nome}» não tem o método ${l.metodo}()`,
          );
        if (temSinal(no, l.sinal) === false)
          av(
            ficheiro,
            aqui,
            `ligação de «${l.sinal}»: este nó não declara esse sinal, e a ligação pode nunca disparar`,
          );
      }

      for (const [caminho, mudanca] of Object.entries(no.mudancas ?? {}))
        verMudanca(no, caminho, mudanca, novaPilha, aqui);

      const vistos = new Set();
      for (const f of no.filhos ?? []) {
        if (f?.nome) {
          if (vistos.has(f.nome)) err(ficheiro, aqui, `nomes repetidos nos filhos: «${f.nome}»`);
          vistos.add(f.nome);
        }
        ver(f, novaPilha, aqui);
      }
    };

    /** O que uma cópia muda num nó lá de dentro: vê-se como se fosse um nó, com o tipo do original. */
    const verMudanca = (copia, caminho, mudanca, pilha, aqui) => {
      if (!copia.cena) {
        err(ficheiro, aqui, "tem «mudancas», mas não é uma cópia de outra cena");
        return;
      }
      const { no: original, falta } = seguirMontado(copia, caminho, lerRaiz);
      if (falta)
        av(
          ficheiro,
          aqui,
          `muda «${caminho}», que já não existe em ${copia.cena} (falta «${falta}»): não serve para nada`,
        );
      if (!original) return;
      const partes = caminho.split("/");
      const pais = partes
        .slice(0, -1)
        .map((_, i) => seguirMontado(copia, partes.slice(0, i + 1).join("/"), lerRaiz).no);
      const { nome, tipo, cena, guiao } = original;
      const visto = { nome, tipo, cena, ...mudanca };
      if (mudanca.guiao) visto.guiao = { ...mudanca.guiao, ficheiro: guiao?.ficheiro };
      ver(visto, [...pilha, ...pais], [aqui, ...partes.slice(0, -1)].join("/"));
      totalNos--; // o nó é o da outra cena: já lá foi contado
    };

    ver(j.raiz, [], "");
    cenasResumo.push({
      ficheiro,
      nos: totalNos,
      erros: erros.length - errosAntes,
      avisos: avisos.length - avisosAntes,
    });
  }

  const guioes = P.ficheiros(p)
    .filter(({ pasta, caminho }) => !pasta && /^guioes\/.*\.js$/.test(caminho))
    .map(({ caminho }) => P.ler(p, caminho).texto);
  const escritoNumGuiao = (nome) => guioes.some((texto) => texto.includes(nome));
  for (const { ficheiro, no, nome } of gruposQueNinguemUsa(cenasCarregadas, escritoNumGuiao))
    av(ficheiro, no, `«naoVe»: nenhum nó tem o grupo visual «${nome}»`);

  // esculturas de terreno
  for (const { caminho } of P.ficheiros(p).filter(
    (f) => !f.pasta && f.caminho.endsWith(".terreno.json"),
  )) {
    let mal;
    try {
      mal = erroDaEscultura(JSON.parse(P.ler(p, caminho).texto));
    } catch (e) {
      mal = `JSON inválido: ${e.message}`;
    }
    if (mal) err(caminho, "", mal);
  }

  // materiais partilhados
  for (const { caminho } of P.ficheiros(p).filter(
    (f) => !f.pasta && f.caminho.endsWith(".material.json"),
  )) {
    let m;
    try {
      m = JSON.parse(P.ler(p, caminho).texto);
    } catch (e) {
      err(caminho, "", `JSON inválido: ${e.message}`);
      continue;
    }
    for (const [k, v] of Object.entries(m ?? {})) {
      const d = MATERIAL[k];
      if (!d) av(caminho, "", `um material não tem a propriedade «${k}»`);
      else if (d.tipo === "recurso") {
        if (v && !existeNoProjeto(p, v)) err(caminho, "", `falta o ficheiro de «${k}»: ${v}`);
      } else if (
        d.tipo === "opcao"
          ? !d.opcoes.includes(v)
          : d.tipo === "cor"
            ? !/^#[0-9a-f]{6}$/i.test(v)
            : d.tipo === "sim"
              ? typeof v !== "boolean"
              : d.tipo === "vetor"
                ? !Array.isArray(v) || v.length !== d.valor.length || !v.every(Number.isFinite)
                : !Number.isFinite(v)
      )
        err(caminho, "", `«${k}» não serve: ${JSON.stringify(v)}`);
    }
  }

  const otimizacao = dicasDeOtimizacao3d(p, cenasCarregadas);
  const ok = erros.length === 0;
  const resumo = `${cenasResumo.length} ${cenasResumo.length === 1 ? "cena verificada" : "cenas verificadas"}: ${erros.length} ${erros.length === 1 ? "erro" : "erros"}, ${avisos.length} ${avisos.length === 1 ? "aviso" : "avisos"}.`;
  // não é um erro: o jogo corre na mesma, mas quem o ler não o percebe
  const codigo = relatorio(p).map((r) => ({
    ficheiro: r.ficheiro,
    linha: r.problemas[0].linhas[0],
    mensagem: emTexto(r).slice(r.ficheiro.length + 2),
  }));
  return { ok, projeto: p.nome, cenas: cenasResumo, erros, avisos, otimizacao, codigo, resumo };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const alvo = process.argv[2];
  if (!alvo) {
    console.error("Uso: node programa/nucleo/verificar.mjs <projeto ou pasta>");
    process.exit(2);
  }
  const r = await verificarProjeto(P.achar(alvo));
  console.log(`${r.projeto}: ${r.resumo}`);
  for (const c of r.cenas)
    console.log(
      `  ${c.erros ? "FALHA" : "ok   "} ${c.ficheiro} (${c.nos} nós${c.erros ? `, ${c.erros} erros` : ""}${c.avisos ? `, ${c.avisos} avisos` : ""})`,
    );
  for (const e of r.erros)
    console.log(`  [ERRO]  ${e.cena}${e.no ? " · " + e.no : ""}: ${e.mensagem}`);
  for (const a of r.avisos)
    console.log(`  [AVISO] ${a.cena}${a.no ? " · " + a.no : ""}: ${a.mensagem}`);
  for (const o of r.otimizacao ?? [])
    console.log(`  [OTIMIZAR] ${o.cena}${o.no ? " · " + o.no : ""}: ${o.mensagem}`);
  for (const c of r.codigo) console.log(`  [LER]   ${c.ficheiro}: ${c.mensagem}`);
  process.exit(r.ok ? 0 : 1);
}
