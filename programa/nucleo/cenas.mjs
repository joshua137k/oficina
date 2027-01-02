// Mudar cenas em ficheiro: é o que as IA usam. As mesmas regras do editor (tipos e propriedades vêm do motor).
import { esquemaDe, sinaisDe } from "../../motores/GameEngine/motor/cena/no3d.js";
import { erroNosMateriais } from "./materiais.mjs";
import { erroNasFormas } from "./formas.mjs";
import { erroNoGrafo } from "../../motores/GameEngine/motor/cena/estados-validar.js";
import { erroNasAnimacoesDoSprite } from "../../motores/GameEngine/motor/cena/sprite-animacoes.js";
import { lerMosaicos } from "../../motores/GameEngine/motor/r2d/mosaicos.js";
import { erroNasAnimacoes } from "../../motores/GameEngine/motor/cena/animador.js";
import { erroNosEventosDaAnimacao } from "../../motores/GameEngine/motor/cena/modelo.js";
import { GRUPOS_DE_TIPOS, TIPOS } from "../../motores/GameEngine/motor/cena/cenas.js";
import "../../motores/GameEngine/motor/vida/no.js"; // regista o Habitat
import { Erro, gravar, juntarVida, ler } from "./projetos.mjs";
import { acertarNos, aplicar, mudouArvore, nomesMudados } from "../editor/ligacoes.js";
import { dentroDaCopia, mudarDentro, reporCopia, validarMudancas } from "./dentro.mjs";
import { ficheiros } from "./projetos.mjs";
import { guioesComNos } from "./referencias.mjs";
import { raizCompleta } from "../../motores/GameEngine/motor/cena/mudancas.js";
import { tiposDoProjeto } from "./tipos.mjs";

const metodosDe = (K) => {
  const l = new Set();
  for (let q = K.prototype; q && q !== Object.prototype; q = Object.getPrototypeOf(q))
    for (const n of Object.getOwnPropertyNames(q))
      if (n !== "constructor" && typeof Object.getOwnPropertyDescriptor(q, n).value === "function")
        l.add(n);
  return [...l];
};
/** Os tipos do motor. avisos: porque é que faltam os do projeto, quando faltam. */
export const DO_MOTOR = {
  tipos: new Map(
    [...TIPOS].map(([n, K]) => [
      n,
      {
        props: esquemaDe(K),
        sinais: sinaisDe(K),
        metodos: metodosDe(K),
        descricao: K.descricao ?? "",
        prontos: K.prontos,
      },
    ]),
  ),
  grupos: GRUPOS_DE_TIPOS,
  avisos: [],
};
/** Os tipos do motor mais os que o projeto regista nos seus «modulos». É código do projeto: corre à parte (tipos.mjs). */
/** guioes: lê também estes guiões (ver tiposDoProjeto). */
export async function tiposDe(p, lidos = []) {
  const { tipos, avisos, preso, guioes } = await tiposDoProjeto(p, undefined, lidos);
  if (!tipos.length && !avisos.length) return { ...DO_MOTOR, guioes };
  const T = {
    tipos: new Map(DO_MOTOR.tipos),
    grupos: Object.fromEntries(Object.entries(DO_MOTOR.grupos).map(([g, l]) => [g, [...l]])),
    avisos,
    preso,
    guioes,
  };
  for (const { nome, props, sinais, metodos, descricao, grupo } of tipos) {
    T.tipos.set(nome, { props, sinais, metodos, descricao });
    if (!Object.values(T.grupos).some((l) => l.includes(nome))) (T.grupos[grupo] ??= []).push(nome);
  }
  return T;
}
export const avisoDe = (T) =>
  T.avisos.length
    ? `\nATENÇÃO, faltam tipos deste projeto (os do motor continuam a funcionar): ${T.avisos.join("; ")}.`
    : "";
const naoHa = (tipo, T) =>
  new Erro(`não há o tipo «${tipo}». Há: ${[...T.tipos.keys()].join(", ")}${avisoDe(T)}`);

const mostra = (v) => JSON.stringify(v);
export function guiaDosTipos(so = null, T = DO_MOTOR) {
  const L = [];
  for (const [grupo, nomes] of Object.entries(T.grupos))
    for (const n of nomes) {
      if (so && n.toLowerCase() !== so.toLowerCase()) continue;
      const C = T.tipos.get(n);
      L.push(`## ${n} (${grupo})\n${C.descricao}`);
      for (const [p, e] of Object.entries(C.props)) {
        if (!so && (e.grupo === "Lugar" || (n !== "No3D" && e.grupo === "Desempenho") || (e.grupo === "Nota" && !["No", "No3D", "No2D"].includes(n))))
          continue;
        L.push(
          `- ${p}: ${e.tipo}${e.opcoes ? " (" + e.opcoes.join(" | ") + ")" : ""}${e.unidade ? " em " + e.unidade : ""}, por omissão ${mostra(e.valor)}${e.min !== undefined ? `, de ${e.min}` : ""}${e.max !== undefined ? ` a ${e.max}` : ""}${e.dica ? ". " + e.dica : ""}`,
        );
      }
      if (C.prontos)
        L.push(
          `- efeitos prontos (num guião: no.usar("nome")): ${Object.keys(C.prontos).join(", ")}${
            so
              ? "\n" +
                Object.entries(C.prontos)
                  .map(([n, p]) => `  - ${n}: ${JSON.stringify(p)}`)
                  .join("\n")
              : ""
          }`,
        );
      if (C.sinais.length) L.push(`- sinais: ${C.sinais.join(", ")}`);
    }
  if (so && !L.length) throw naoHa(so, T);
  return L.join("\n");
}

export function lerCena(p, ficheiro) {
  const { texto, marca } = ler(p, ficheiro);
  let j;
  try {
    j = JSON.parse(texto);
  } catch (e) {
    throw new Erro(`${ficheiro} não é JSON válido: ${e.message}`);
  }
  if (!j.raiz) throw new Erro(`${ficheiro} não é uma cena (falta «raiz»)`);
  return { cena: j, marca };
}
const usaVida = (n) => n.tipo === "Habitat" || (n.filhos ?? []).some(usaVida);
export function gravarCena(p, ficheiro, cena, marca) {
  // o Habitat precisa da biblioteca VIDA dentro do projeto
  if (
    usaVida(cena.raiz) &&
    !(JSON.parse(ler(p, "projeto.json").texto).modulos ?? []).includes("motor/vida/no.js")
  )
    juntarVida(p);
  return gravarTexto(p, ficheiro, cena, marca);
}
const gravarTexto = (p, ficheiro, cena, marca) =>
  gravar(p, ficheiro, JSON.stringify(cena, null, 2) + "\n", marca);

/**
 * O nó num caminho a partir da raiz: "" é a raiz; "Moedas/Moeda1".
 * Com lerRaiz também chega aos nós de dentro de uma cópia: devolve { copia, caminho, original } em vez de { no, pai }.
 */
export function achar(cena, caminho = "", lerRaiz = null) {
  let n = cena.raiz;
  let pai = null;
  const partes = String(caminho)
    .split("/")
    .filter((x) => x && x !== ".");
  for (const [i, parte] of partes.entries()) {
    if (
      parte === cena.raiz.nome &&
      n === cena.raiz &&
      !(n.filhos ?? []).some((f) => f.nome === parte)
    )
      continue;
    const f = (n.filhos ?? []).find((x) => x.nome === parte);
    if (!f && n.cena && lerRaiz) return dentroDaCopia(n, partes.slice(i).join("/"), lerRaiz);
    if (!f)
      throw new Erro(
        `não há o nó «${caminho}» (em «${n.nome}» há: ${(n.filhos ?? []).map((x) => x.nome).join(", ") || "nada"})`,
        404,
      );
    pai = n;
    n = f;
  }
  return { no: n, pai };
}
/**
 * A câmara por onde o jogo começa: a última ligada, que é a que manda. Sem nenhuma ligada, a primeira que houver.
 * As de um canto só contam se não houver outra. Não entra nas cenas que estão dentro desta.
 * @param {object} raiz
 * @returns {object | null}
 */
export function camaraDoJogo(raiz) {
  const camaras = [];
  const procurar = (no) => {
    if (no.tipo === "Camara" || no.tipo === "Camara2D") camaras.push(no);
    (no.filhos ?? []).forEach(procurar);
  };
  procurar(raiz);
  const inteiras = camaras.filter(({ props }) => (props?.canto ?? "nenhum") === "nenhum");
  return inteiras.findLast(({ props }) => props?.ativa !== false) ?? inteiras[0] ?? camaras[0] ?? null;
}
export function nomeLivre(pai, nome) {
  const usados = new Set((pai.filhos ?? []).map((f) => f.nome));
  if (!usados.has(nome)) return nome;
  const base = nome.replace(/\d+$/, "");
  for (let i = 2; ; i++) if (!usados.has(base + i)) return base + i;
}

export function validarProps(tipo, props, T = DO_MOTOR) {
  const e = T.tipos.get(tipo)?.props;
  if (!e) throw naoHa(tipo, T);
  for (const [n, v] of Object.entries(props ?? {})) {
    const d = e[n];
    if (!d)
      throw new Erro(`${tipo} não tem a propriedade «${n}». Há: ${Object.keys(e).join(", ")}`);
    const mau = (q) => {
      throw new Erro(`${tipo}.${n}: ${q} (recebi ${JSON.stringify(v)})`);
    };
    if ((d.tipo === "numero" || d.tipo === "inteiro") && !Number.isFinite(v))
      mau("tem de ser um número");
    if (d.tipo === "sim" && typeof v !== "boolean") mau("tem de ser true ou false");
    if (d.tipo === "cor" && !/^#[0-9a-f]{6}$/i.test(v)) mau("tem de ser uma cor «#rrggbb»");
    if (d.tipo === "opcao" && !d.opcoes.includes(v)) mau("tem de ser " + d.opcoes.join(", "));
    if (
      d.tipo === "vetor" &&
      !(Array.isArray(v) && v.length === d.valor.length && v.every(Number.isFinite))
    )
      mau(`tem de ser uma lista de ${d.valor.length} números`);
    if (d.tipo === "materiais") {
      const e = erroNosMateriais(v);
      if (e) throw new Erro(`${tipo}.${n}: ${e}`);
    }
    if (d.tipo === "formas") {
      const erro = erroNasFormas(v);
      if (erro) throw new Erro(`${tipo}.${n}: ${erro}`);
    }
    if (d.tipo === "grafo") {
      const erro = erroNoGrafo(v);
      if (erro) throw new Erro(`${tipo}.${n}: ${erro}`);
    }
    if (d.tipo === "quadros") {
      const erro = erroNasAnimacoesDoSprite(v);
      if (erro) throw new Erro(`${tipo}.${n}: ${erro}`);
    }
    if (d.tipo === "animacoes") {
      const e = erroNasAnimacoes(v);
      if (e) throw new Erro(`${tipo}.${n}: ${e}`);
    }
    if (d.tipo === "eventosAnimacao") {
      const e = erroNosEventosDaAnimacao(v);
      if (e) throw new Erro(`${tipo}.${n}: ${e}`);
    }
    if (["texto", "recurso", "no", "animacao"].includes(d.tipo) && typeof v !== "string")
      mau("tem de ser texto");
    if (d.formato === "mosaicos") {
      const [erro] = lerMosaicos(v).erros;
      if (erro) throw new Erro(`${tipo}.${n}: ${erro}`);
    }
  }
}
export function validarNo(n, onde = "", T = DO_MOTOR) {
  if (!n || typeof n !== "object") throw new Erro("nó inválido em " + (onde || "raiz"));
  if (!n.nome || /[\\/]/.test(n.nome))
    throw new Erro(`falta um nome válido (sem barras) num nó em «${onde || "raiz"}»`);
  if (!n.cena) validarProps(n.tipo ?? "No3D", n.props, T);
  const vistos = new Set();
  for (const f of n.filhos ?? []) {
    validarNo(f, (onde ? onde + "/" : "") + n.nome, T);
    if (vistos.has(f.nome)) throw new Erro(`dois filhos com o nome «${f.nome}» em «${n.nome}»`);
    vistos.add(f.nome);
  }
}

/**
 * Várias mudanças de uma vez (ou todas, ou nenhuma). Mudar o nome ou o sítio de um nó acerta os caminhos desta cena que
 * apontam para ele; as outras cenas e os guiões são com acertarOutras(). Cada mudança é:
 *  { op: "juntar", pai, no: { tipo|cena, nome, props, filhos... }, indice }   { op: "definir", no, props, nome, grupos, guiao }
 *  { op: "animar", no, animacao: "abrir", dados: { duracao, ciclo, pistas } | null }   (um Animador: põe, troca ou tira uma animação)
 *  { op: "repor", no }   (uma cópia, ou um nó de dentro dela: volta a ser como na cena original)
 *  { op: "apagar", no }   { op: "mover", no, pai, indice }   { op: "duplicar", no, nome, props }   { op: "ligar", no, sinal, para, metodo }   { op: "desligar", no, sinal, para, metodo }
 */
export function mudar(cena, ops, T = DO_MOTOR, { ficheiro = "", ...saber } = {}) {
  const c = structuredClone(cena);
  const feitos = [];
  const avisos = [];
  let id = 1;
  const animados = new Set();
  const lerRaiz = (outra) => saber.cenas?.get(outra);
  const tipoDe = (no) => tipoMontado(no, lerRaiz);
  const numerar = (n) => {
    n._id = id++;
    n.filhos?.forEach(numerar);
    return n;
  };
  const antes = structuredClone(numerar(c.raiz));
  let anterior = null;
  const acertar = () => {
    if (!anterior) return;
    const r = acertarNos({ ficheiro, antes: anterior, depois: c.raiz, ...saberDosNos(T, saber) });
    anterior = null;
    r.mudancas.forEach(aplicar);
    avisos.push(...r.avisos);
    if (r.mudancas.length)
      feitos.push(
        `acertei ${r.mudancas.length} ${r.mudancas.length === 1 ? "caminho" : "caminhos"} desta cena`,
      );
  };
  for (const o of ops) {
    acertar();
    if (o.op === "mover" || (o.op === "definir" && o.nome)) anterior = structuredClone(c.raiz);
    if (o.op === "juntar") {
      const { no: pai } = achar(c, o.pai);
      const novo = structuredClone(o.no);
      novo.nome = nomeLivre(pai, novo.nome || novo.tipo || "No");
      validarNo(novo, "", T);
      validarMudancas(novo, { lerRaiz, tipoDe, validar: (t, props) => validarProps(t, props, T) });
      numerar(novo);
      (pai.filhos ??= []).splice(o.indice ?? pai.filhos.length, 0, novo);
      feitos.push("juntei " + novo.nome);
      continue;
    }
    const achado = achar(c, o.no, lerRaiz);
    if (achado.copia) {
      const validar = (props) => validarProps(tipoDe(achado.original), props, T);
      feitos.push(mudarDentro(achado, o, validar));
      continue;
    }
    const { no, pai } = achado;
    if (o.op === "repor") feitos.push(reporCopia(no));
    else if (o.op === "definir") {
      if (o.props) {
        if (!no.cena) validarProps(no.tipo ?? "No3D", o.props, T);
        no.props = { ...no.props, ...o.props };
      }
      if (o.nome && o.nome !== no.nome) {
        if (pai?.filhos.some((f) => f.nome === o.nome))
          throw new Erro(`já há um «${o.nome}» nesse sítio`);
        no.nome = o.nome;
      }
      if (o.grupos) no.grupos = [...o.grupos];
      if (o.guiao !== undefined) {
        if (o.guiao === null) delete no.guiao;
        else
          no.guiao =
            typeof o.guiao === "string" ? { ficheiro: o.guiao } : { ...no.guiao, ...o.guiao };
      }
      feitos.push("mudei " + no.nome);
    } else if (o.op === "animar") {
      if (!T.tipos.get(no.tipo)?.props.animacoes)
        throw new Erro(
          `animar: «${no.nome}» não é um Animador. Junta um com {op:"juntar",pai:"",no:{tipo:"Animador",nome:"Animador"}}`,
        );
      if (typeof o.animacao !== "string" || !o.animacao)
        throw new Erro("animar: falta «animacao», o nome");
      const todas = { ...no.props?.animacoes };
      if (o.dados === null) {
        if (!todas[o.animacao])
          throw new Erro(
            `animar: não há a animação «${o.animacao}». Há: ${Object.keys(todas).join(", ") || "nenhuma"}`,
          );
        delete todas[o.animacao];
      } else todas[o.animacao] = structuredClone(o.dados);
      validarProps(no.tipo, { animacoes: todas }, T);
      no.props = { ...no.props, animacoes: todas };
      animados.add(no);
      feitos.push(`${o.dados === null ? "tirei" : "pus"} a animação ${o.animacao} em ${no.nome}`);
    } else if (o.op === "apagar") {
      if (!pai) throw new Erro("a raiz não se apaga");
      pai.filhos.splice(pai.filhos.indexOf(no), 1);
      feitos.push("tirei " + no.nome);
    } else if (o.op === "mover") {
      if (!pai) throw new Erro("a raiz não se move");
      const { no: destino } = achar(c, o.pai);
      const contem = (n) => n === destino || (n.filhos ?? []).some(contem);
      if (contem(no)) throw new Erro("um nó não pode ir para dentro de si próprio");
      pai.filhos.splice(pai.filhos.indexOf(no), 1);
      no.nome = nomeLivre(destino, no.nome);
      (destino.filhos ??= []).splice(o.indice ?? destino.filhos.length, 0, no);
      feitos.push("movi " + no.nome);
    } else if (o.op === "duplicar") {
      if (!pai) throw new Erro("a raiz não se duplica");
      const novo = structuredClone(no);
      novo.nome = nomeLivre(pai, o.nome || no.nome);
      if (o.props) novo.props = { ...novo.props, ...o.props };
      validarNo(novo, "", T);
      numerar(novo);
      pai.filhos.splice(pai.filhos.indexOf(no) + 1, 0, novo);
      feitos.push("dupliquei para " + novo.nome);
    } else if (o.op === "ligar" || o.op === "desligar") {
      const l = { sinal: o.sinal, para: o.para ?? ".", metodo: o.metodo };
      if (!l.sinal || !l.metodo) throw new Erro("ligar: faltam «sinal» e «metodo»");
      const igual = (x) => x.sinal === l.sinal && x.para === l.para && x.metodo === l.metodo;
      no.ligacoes = (no.ligacoes ?? []).filter((x) => !igual(x));
      if (o.op === "ligar") no.ligacoes.push(l);
      feitos.push(`${o.op === "ligar" ? "liguei" : "desliguei"} ${l.sinal} de ${no.nome}`);
    } else throw new Erro("operação desconhecida: " + o.op);
  }
  acertar();
  for (const n of animados)
    for (const q of pistasSoltas(c.raiz, n, T)) feitos.push("ATENÇÃO: " + q);
  const depois = structuredClone(c.raiz);
  (function limpar(n) {
    delete n._id;
    n.filhos?.forEach(limpar);
  })(c.raiz);
  return { cena: c, feitos, avisos, antes, depois };
}

/** As pistas de um Animador que não encontram o nó ou a propriedade. O que está dentro de outra cena não se vê daqui. */
function pistasSoltas(raiz, animador, T) {
  const fila = (n, l = []) => {
    if (n === animador) return [...l, n];
    for (const f of n.filhos ?? []) {
      const r = fila(f, [...l, n]);
      if (r) return r;
    }
    return null;
  };
  const L = [];
  for (const [nome, a] of Object.entries(animador.props?.animacoes ?? {}))
    for (const [i, p] of a.pistas.entries()) {
      const pilha = p.no.startsWith("/") ? [raiz] : [...fila(raiz)];
      const onde = `animação ${nome}, pista ${i + 1}`;
      let falta = null;
      let dentro = false;
      for (const s of p.no.split("/").filter((x) => x && x !== ".")) {
        if (s === "..") {
          pilha.pop();
          if (!pilha.length) {
            falta = s;
            break;
          }
          continue;
        }
        const f = (pilha.at(-1).filhos ?? []).find((x) => x.nome === s);
        if (!f) {
          if (pilha.at(-1).cena) dentro = true;
          else falta = s;
          break;
        }
        pilha.push(f);
      }
      if (dentro) continue;
      if (falta) {
        L.push(`${onde}: não encontro o nó «${p.no}» (falta «${falta}»)`);
        continue;
      }
      const n = pilha.at(-1);
      const tipo = T.tipos.get(n.tipo ?? "No3D");
      if (n.cena || (p.tipo ?? "prop") !== "prop" || p.prop.startsWith("guiao:")) continue;
      if (tipo && !tipo.props[p.prop])
        L.push(`${onde}: ${n.tipo ?? "No3D"} não tem a propriedade «${p.prop}»`);
      else if (tipo)
        try {
          for (const k of p.chaves) validarProps(n.tipo ?? "No3D", { [p.prop]: k.v }, T);
        } catch (e) {
          L.push(`${onde}: ${e.message}`);
        }
    }
  return L;
}
/** O tipo de um nó. O de uma cópia é o da raiz da cena dela; null se não se conseguir ler. */
function tipoMontado(no, lerRaiz) {
  if (!no) return null;
  const montado = no.cena ? raizCompleta(no.cena, lerRaiz) : no;
  return montado && (montado.tipo ?? "No3D");
}
/** O que acertarNos precisa de saber: que propriedades são caminhos de nós. */
function saberDosNos(T, { cenas = new Map(), guiao = () => "" } = {}) {
  const lerRaiz = (ficheiro) => cenas.get(ficheiro);
  const tipoDe = (no) => tipoMontado(no, lerRaiz);
  return {
    lerRaiz,
    ehNo: (tipo, k, no) => T.tipos.get(tipo ?? tipoDe(no))?.props[k]?.tipo === "no",
    ehNoDoGuiao: (f, k) =>
      new RegExp(
        `\\b${k.replace(/[^\w$]/g, "\\$&")}\\s*:\\s*(P\\.no\\(|\\{[^}]*tipo\\s*:\\s*["']no["'])`,
      ).test(guiao(f)) || undefined,
  };
}
/** Todas as cenas do projeto, menos uma: Map ficheiro → raiz. E o texto dos guiões, lido quando é preciso. */
export function saberDoProjeto(p, menos) {
  const cenas = new Map();
  const textos = new Map();
  for (const { caminho: f } of ficheiros(p))
    if (f.endsWith(".cena.json") && f !== menos)
      try {
        cenas.set(f, lerCena(p, f).cena.raiz);
      } catch {
        /* estragada: já não abria */
      }
  return {
    ficheiro: menos,
    cenas,
    guiao: (f) => {
      if (!textos.has(f)) {
        let t = "";
        try {
          t = ler(p, f).texto;
        } catch {
          /* falta */
        }
        textos.set(f, t);
      }
      return textos.get(f);
    },
  };
}
/** Depois de gravar uma cena: acerta as outras cenas do projeto e diz que guiões falam dos nós que mudaram. */
export function acertarOutras(
  p,
  ficheiro,
  antes,
  depois,
  T = DO_MOTOR,
  saber = saberDoProjeto(p, ficheiro),
) {
  if (!mudouArvore(antes, depois)) return { mudadas: [], avisos: [], guioes: [] };
  const lidas = new Map([...saber.cenas.keys()].map((f) => [f, lerCena(p, f)]));
  const cenas = new Map([...lidas].map(([f, r]) => [f, r.cena.raiz]));
  const { mudancas, avisos } = acertarNos({
    ficheiro,
    antes,
    depois,
    cenas,
    ...saberDosNos(T, { ...saber, cenas: new Map([...cenas, [ficheiro, depois]]) }),
  });
  mudancas.forEach(aplicar);
  const mudadas = [...new Set(mudancas.map((m) => m.ficheiro))];
  for (const f of mudadas) gravarTexto(p, f, lidas.get(f).cena, lidas.get(f).marca);
  return { mudadas, avisos, guioes: guioesComNos(p, nomesMudados(antes, depois)) };
}

const encurtar = (v) =>
  `{${Object.entries(v)
    .map(
      ([n, a]) =>
        `${n}: ${a.duracao} s${a.ciclo && a.ciclo !== "nao" ? " " + a.ciclo : ""}, ${(a.pistas ?? []).map((p) => `${p.no}${p.prop ? "." + p.prop : " " + p.tipo}×${p.chaves?.length ?? 0}`).join(" ")}`,
    )
    .join("; ")}}`;
/** tudo: mostra as chaves das animações. Sem isso só diz que pistas há e quantas chaves têm. */
export function desenhar(n, prefixo = "", tudo = false) {
  const L = [];
  const linha = (x, p) => {
    const pr = Object.entries(x.props ?? {})
      .map(
        ([k, v]) =>
          `${k}=${typeof v === "string" ? v : k === "animacoes" && !tudo ? encurtar(v) : JSON.stringify(v)}`,
      )
      .join(" ");
    L.push(
      `${p}${x.nome} [${x.cena ? "cena " + x.cena : (x.tipo ?? "No3D")}]${pr ? " " + pr : ""}${x.grupos?.length ? " grupos:" + x.grupos.join(",") : ""}${x.guiao?.ficheiro ? " guião:" + x.guiao.ficheiro : ""}${(x.ligacoes ?? []).map((l) => ` ${l.sinal}→${l.para}.${l.metodo}()`).join("")}`,
    );
    for (const [caminho, mudanca] of Object.entries(x.mudancas ?? {}))
      L.push(`${p}  (lá dentro) ${caminho}: ${JSON.stringify(mudanca)}`);
    for (const f of x.filhos ?? []) linha(f, p + "  ");
  };
  linha(n, prefixo);
  return L.join("\n");
}
