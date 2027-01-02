// O editor: junta os painéis, os separadores, a vista 3D, o «Jogar» e os atalhos.
import {
  BASE,
  ICONE_DE_TIPO,
  api,
  avisar,
  botao,
  confirmar,
  el,
  extDe,
  icone,
  lembrar,
  menu,
  menuDe,
  nomeDe,
  perguntar,
  puxador,
  tenta,
} from "./base.js";
import { Documento, diferenca, limpar } from "./documento.js";
import * as FG from "./ferramentas-godot.js";
import {
  E,
  dizer,
  doc,
  enderecoDe,
  existe,
  guiaoDe,
  infoDe,
  lerFicheiros,
  nomeNovo,
  quando,
  raizDe,
  saida,
  url,
} from "./estado.js";
import { painelCena } from "./arvore.js";
import { definicoesDaApp } from "./definicoes-da-app.js";
import { largarQuadro, ligarQuadro, vistaDe } from "./ponte.js";
import { Depurador } from "./depurador.js";
import { SESSAO, copiar, copiarDepois, oferecerCopias } from "./recuperar.js";
import { acertarNos, aplicar, mudouArvore, nomesMudados, textoDoAviso } from "./ligacoes.js";
import { iconeDoFicheiro, painelInspetor } from "./inspetor.js";
import { painelFicheiros, textoDoGuiao, trazer } from "./ficheiros.js";
import { editorDeCodigo } from "./codigo.js";
import { painelLinha } from "./linha.js";
import { painelEstados } from "./estados.js";
import { painelMovimentos } from "./movimentos.js";
import { painelPoses } from "./poses.js";
import { painelMedir } from "./medir.js";
import { painelIa } from "./ia-painel.js";
import { ecraProjetos } from "./projetos.js";
import { esquecerTema, gravarTema } from "./tema.js";
import {
  aoFicheiro,
  esculpiu,
  esquecerEscultura,
  gravarEsculturas,
  minhaGravacao,
  pincelMudou,
} from "./esculpir.js";
import { pincelDoMapaMudou, pintouMapa, teclaDePintar } from "./pintar-mapa.js";
import { foraDoEditor } from "./fora.js";
import { procurarEmTudo } from "./procurar.js";
import { desfazerSubstituicao, haParaDesfazer, substituirEmTudo } from "./substituir.js";
import * as D from "./dialogos.js";
import { exportar } from "./exportar.js";
import { avisoAoAbrir, menuDoMotor } from "./motor.js";

// os triângulos de um fotograma, separados: o que se vê, as sombras (a cena desenhada outra vez, do lado do sol) e o reflexo na água
const quantos = (n) =>
  n >= 1e6
    ? (n / 1e6).toLocaleString("pt-PT", { maximumFractionDigits: 2 }) + " M"
    : n >= 1e4
      ? Math.round(n / 1e3).toLocaleString("pt-PT") + " mil"
      : Math.round(n).toLocaleString("pt-PT");
const contas = (s) => {
  if (s.sprites !== undefined) return `${quantos(s.sprites)} sprites, ${s.chamadas} chamadas`;
  const p = [
    ["imagem", s.trianguloImagem],
    ["sombras", s.trianguloSombra],
    ["reflexo", s.trianguloReflexo],
  ].filter(([, n]) => n > 0);
  return `${quantos(s.triangulos)} triângulos${p.length > 1 ? ` (${p.map(([q, n]) => `${q} ${quantos(n)}`).join(", ")})` : ""}, ${s.chamadas} chamadas`;
};

const app = document.querySelector("#app");
const clone = (v) => structuredClone(v);
const TEXTO = /^(js|mjs|json|css|html|md|txt|glsl|rs|toml|svg|csv|xml|webmanifest|cena)$/;
let ui = null;

// ---------- eventos do núcleo ----------
const eventos = new EventSource(BASE + "api/eventos?sessao=" + SESSAO);
let caiu = false;
eventos.onerror = () => {
  if (!caiu && E.p) {
    caiu = true;
    avisar("A ligação ao núcleo caiu. A tentar de novo.", "erro");
  }
};
eventos.onopen = () => {
  if (caiu) {
    caiu = false;
    avisar("Ligação de volta");
  }
};
eventos.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (!E.p || d.projeto !== E.p.id) return;
  if (d.t === "trabalho") {
    if (d.linha) saida("sistema", d.linha);
    if (d.estado) saida(d.estado === "falhou" ? "erro" : "sistema", `${d.nome}: ${d.estado}`);
    dizer("trabalho", d);
  }
  if (d.t === "rede" || d.t === "trabalho") ui?.fora?.ouvir(d);
  if (d.t === "rust") saida(d.erro ? "erro" : "sistema", d.linha);
  if (d.t === "ficheiro") mudouNoDisco(d.caminho, d.marca);
};
let relerLista = 0;
const mudouNoDisco = tenta(async (caminho, marca) => {
  if (await minhaGravacao(caminho, marca)) return; // foi o pincel: a vista já o mostra
  clearTimeout(relerLista);
  relerLista = setTimeout(tenta(lerFicheiros), 250);
  E.raizes.delete(caminho);
  esquecerTema(caminho, marca);
  if (caminho.endsWith(".terreno.json")) await esquecerEscultura(caminho);
  const x = extDe(caminho);
  const a = E.abas.find((b) => b.caminho === caminho);
  if (E.guioes.has(caminho) || (/^(js|mjs)$/.test(x) && !caminho.startsWith("backoffice"))) {
    E.guioes.clear();
    dizer("info");
  }
  if (a && marca && marca !== a.marca) {
    if (!a.sujo) await recarregarAba(a);
    else {
      a.mudouFora = true;
      dizer("abas");
    }
  } else if (E.vista && marca) {
    E.vista.esquecer(caminho);
    const d = doc();
    // um ficheiro que a cena mostrada usa (modelo, textura, cena de dentro): volta a mostrar
    if (d && caminho !== d.ficheiro && JSON.stringify(d.raiz).includes(JSON.stringify(caminho)))
      montar();
  }
});
/** O que está no disco passa para o separador, como um passo que se pode desfazer. */
async function recarregarAba(a) {
  const r = await api("ler", { id: E.p.id, caminho: a.caminho });
  if (a.tipo === "cena") {
    let j;
    try {
      j = JSON.parse(r.texto);
      if (!j.raiz) throw new Error("falta a raiz");
    } catch (e) {
      saida(
        "erro",
        `${a.caminho} mudou no disco, mas tem um erro: ${e.message}. O editor fica com a cena que tinha.`,
      );
      a.mudouFora = true;
      return dizer("abas");
    }
    a.mudouFora = false;
    if (a.doc.mudouDeFora(j, r.marca))
      saida("sistema", `${a.caminho} mudou fora do editor. Ctrl+Z desfaz.`);
    a.sujo = a.doc.sujo;
    if (a === E.aba) dizer("doc");
  } else {
    a.texto = r.texto;
    a.mudouFora = false;
    a.sujo = false;
    a.ed?.por(r.texto);
  }
  a.marca = r.marca;
  dizer("abas");
}
/** Mete num separador o texto de uma cópia de recuperação, por guardar. */
async function reporCopia(c) {
  if (!existe(c.caminho)) {
    await api("gravar", { id: E.p.id, caminho: c.caminho, texto: c.texto });
    await lerFicheiros();
    return abrir(c.caminho);
  }
  await abrir(c.caminho);
  const a = E.abas.find((b) => b.caminho === c.caminho);
  if (a?.tipo === "cena") {
    a.doc.mudouDeFora(JSON.parse(c.texto), a.marca, { nome: "Recuperar", guardada: false });
    a.sujo = a.doc.sujo;
    if (a === E.aba) dizer("doc");
  } else if (a?.tipo === "codigo") {
    a.texto = c.texto;
    a.sujo = true;
    a.ed.por(c.texto);
  } else throw new Error("não abre no editor");
  dizer("abas");
  await copiar(a);
}

// ---------- a vista 3D ----------
let fila = Promise.resolve();
let perdidas = false; // houve mudanças enquanto a vista estava presa
const naVista = (fn) =>
  (fila = fila
    .then(() => (E.vista ? fn(E.vista) : void (perdidas = true)))
    .catch((e) => {
      if (e.desistiu) return void (perdidas = true);
      console.error(e);
      saida("erro", "Vista: " + e.message);
    }));
const mostrarFalhas = (l) => {
  for (const f of l ?? []) saida("aviso", `${doc()?.no(f.id)?.nome ?? "Nó"}: ${f.erro}`);
};
function montar(focar = false) {
  const d = doc();
  if (!d) return;
  E.gerados.clear();
  E.geradoSel = null;
  if (ui?.aGerar) ui.aGerar.hidden = true;
  naVista(async (v) => {
    if (doc() !== d) return;
    mostrarFalhas(await v.montar(clone(d.raiz), E.isolados));
    v.esconderEditor([...E.escondidosEditor]);
    v.escolher(d.escolhidos);
    if (focar) v.focar(null);
  });
  dizerCopiasAbertas(d);
}
// ---------- caminhos entre nós ----------
const saberDosNos = {
  lerRaiz: raizDe,
  ehNo: (tipo, k, no) => E.tipos?.tipos[tipo ?? infoDe(no).tipo]?.props[k]?.tipo === "no",
  ehNoDoGuiao: (f, k) => {
    const e = guiaoDe(f)?.props?.[k];
    return e ? e.tipo === "no" : undefined;
  },
};
const dizerAvisos = (l) => {
  for (const a of l) saida("aviso", textoDoAviso(a));
};
/** Depois de guardar uma cena em que um nó mudou de nome ou de sítio: acerta as outras cenas e avisa sobre os guiões. */
async function acertarOutras(ficheiro, antes, depois) {
  if (!mudouArvore(antes, depois)) return;
  const id = E.p.id;
  const cenas = new Map();
  const lidas = new Map();
  for (const { caminho: c } of E.ficheiros) {
    if (!c.endsWith(".cena.json") || c === ficheiro) continue;
    const a = E.abas.find((b) => b.caminho === c && b.doc);
    if (a) {
      cenas.set(c, a.doc.raiz);
      continue;
    }
    try {
      const r = await api("ler", { id, caminho: c });
      const j = JSON.parse(r.texto);
      if (j.raiz) {
        lidas.set(c, { j, marca: r.marca });
        cenas.set(c, j.raiz);
      }
    } catch {
      /* estragada: já não abria */
    }
  }
  // é preciso saber que propriedades dos guiões são nós
  const guioes = new Set();
  for (const r of [depois, ...cenas.values()])
    (function ver(n) {
      if (n.guiao?.ficheiro) guioes.add(n.guiao.ficheiro);
      Object.values(n.mudancas ?? {}).forEach(ver);
      n.filhos?.forEach(ver);
    })(r);
  if (E.vista)
    for (const f of guioes)
      if (!E.guioes.has(f))
        try {
          E.guioes.set(f, await E.vista.guiao(f));
        } catch {
          /* tem um erro: já foi dito */
        }
  const { mudancas, avisos } = acertarNos({ ficheiro, antes, depois, cenas, ...saberDosNos });
  const tocadas = [...new Set(mudancas.map((m) => m.ficheiro))];
  for (const c of tocadas) {
    const estas = mudancas.filter((m) => m.ficheiro === c);
    const a = E.abas.find((b) => b.caminho === c && b.doc);
    if (a) {
      const limpa = !a.sujo;
      a.doc.mudar("Acertar caminhos", () => estas.forEach(aplicar));
      if (limpa) await guardar(a);
    } else {
      const { j, marca } = lidas.get(c);
      estas.forEach(aplicar);
      await api("gravar", { id, caminho: c, texto: JSON.stringify(j, null, 2) + "\n", marca });
    }
  }
  if (tocadas.length) saida("sistema", "Caminhos acertados em " + tocadas.join(", "));
  dizerAvisos(avisos);
  const nomes = nomesMudados(antes, depois);
  if (nomes.length)
    for (const g of await api("guioesCom", { id, nomes }))
      saida(
        "aviso",
        `Este guião ainda fala do nome antigo: «${g.de}» devia passar a «${g.para}».  ${g.trecho}`,
        { caminho: g.ficheiro, linha: g.linha },
      );
}
function ligarDoc(aba, d) {
  aba.doc = d;
  d.lerRaiz = raizDe;
  d.aoFicheiro = (f, texto) => aoFicheiro(f, texto);
  d.acertar = (antes, depois) => {
    if (!E.tipos) return;
    const r = acertarNos({ ficheiro: d.ficheiro, antes, depois, ...saberDosNos });
    r.mudancas.forEach(aplicar);
    dizerAvisos(r.avisos);
  };
  d.aoMudar = (antes, depois) => {
    aba.sujo = d.sujo;
    copiarDepois(aba);
    if (aba === E.aba)
      for (const o of diferenca(antes, depois)) {
        if (o.t === "montar") {
          montar();
          break;
        }
        if (o.t === "juntar") {
          const dados = clone(d.no(o.id));
          naVista(async (v) => mostrarFalhas(await v.juntar(o.pai, dados)));
        } else if (o.t === "tirar") naVista((v) => v.tirar(o.id));
        else if (o.t === "ordem") naVista((v) => v.ordem(o.pai, o.ids));
        else if (o.t === "nome") naVista((v) => v.nome(o.id, o.nome));
        else if (o.t === "guiao") {
          const n = d.no(o.id);
          const guiao = n?.deDentro ? n.montado.guiao : o.guiao;
          naVista((v) => v.guiaoMudou(o.id, clone(guiao ?? null)));
        } else {
          const n = d.no(o.id);
          const daCena = n?.cena || n?.deDentro ? infoDe(n).props[o.nome] : undefined;
          const valor = o.valor ?? daCena;
          naVista((v) => v.definir(o.id, o.nome, clone(valor)));
        }
      }
    dizerCopiasAbertas(d);
    naVista((v) => v.escolher(d.escolhidos));
    dizer("doc");
    dizer("abas");
  };
}
/** A vista tem de saber em que cópias o rato escolhe os nós de dentro, e não a cópia inteira. */
function dizerCopiasAbertas(d) {
  if (d !== doc()) return;
  const ids = d.copiasAbertas();
  naVista((v) => v.abrirCopias?.(ids));
}
/** A vista corre código do projeto (o motor, os módulos, os guiões): está noutra origem, e fala-se com ela por mensagens. */
function abrirVista() {
  const f = el("iframe", {
    title: "Vista 3D da cena",
    sandbox: "allow-scripts allow-same-origin",
    style: { visibility: E.aba?.tipo === "cena" ? "" : "hidden" },
  });
  const u = E.p.enderecos.vista;
  const v = vistaDe(f, u);
  ui.vistaEl = f;
  ui.semVista.hidden = true;
  ui.larga = (porque) => v.desistir(porque);
  ui.palco.prepend(f);
  ligarQuadro(f, u, ["autoplay", "fullscreen"], (m) => {
    if (ui?.vistaEl !== f) return;
    if (m.oficina === "resposta") v.responder(m);
    else if (m.oficina === "ao") daVista[m.nome]?.(...m.a);
    else if (m.oficina === "consola") saida(m.tipo, m.texto);
    else if (m.oficina === "pronta") vistaPronta(v, m.tipos);
    else if (m.oficina === "falhou") {
      saida("erro", "A vista 3D não abriu: " + m.erro);
      ui.semVista.replaceChildren(
        el("p", "Este projeto tem um motor antigo, sem cenas. Menu Projeto, Atualizar o motor."),
      );
      ui.semVista.hidden = false;
    } else if (m.oficina === "acordou") {
      if (E.tipos) {
        E.vista = v;
        ui.semVista.hidden = true;
        if (perdidas) montar();
        perdidas = false;
      }
    } else if (m.oficina === "preso") {
      v.desistir("a vista 3D não responde", ["montar", "juntar"]);
      E.vista = null; // guardar e mudar a cena não podem ficar à espera dela
      saida(
        "erro",
        "A vista 3D não responde. Um guião ou um módulo do projeto pode ter um ciclo sem fim. O editor continua: corrige-o e recarrega a vista.",
      );
      ui.semVista.replaceChildren(
        el("p", "A vista 3D não responde. Pode haver um ciclo sem fim num guião."),
        botao("Recarregar a vista", recarregarVista, { icone: "recarregar", classe: "forte" }),
      );
      ui.semVista.hidden = false;
    }
  });
}
function recarregarVista() {
  const f = ui.vistaEl;
  ui.larga?.("a vista foi recarregada");
  E.vista = null;
  E.guioes.clear();
  f.style.visibility = "hidden";
  ui.vistaEl = null;
  return largarQuadro(f).then(() => {
    if (E.p && !ui.vistaEl) abrirVista();
  });
}
const aoVivo = new Map();
let vaiPintar = 0;
/** O que a vista avisa. */
const daVista = {
  escolher(id, junta) {
    const d = doc();
    if (!d) return;
    if (id === null) return acoes.escolher(junta ? d.escolhidos : []);
    acoes.escolher(
      junta
        ? d.escolhidos.includes(id)
          ? d.escolhidos.filter((i) => i !== id)
          : [...d.escolhidos, id]
        : [id],
    );
  },
  transformar(id, lugar) {
    aoVivo.set(id, lugar);
    vaiPintar ||= requestAnimationFrame(() => {
      vaiPintar = 0;
      const d = doc();
      for (const [i, l] of aoVivo) {
        const n = d?.no(i);
        if (n) n._aoVivo = l;
      }
      aoVivo.clear();
      if (d) dizer("aovivo");
    });
  },
  transformou(l, cancelado) {
    aoVivo.clear();
    const d = doc();
    if (!d) return;
    for (const { id } of l) delete d.no(id)?._aoVivo;
    if (cancelado) return dizer("aovivo");
    const mudados = l.flatMap(({ id, antes, depois }) =>
      ["pos", "rot", "escala"]
        .filter((k) => JSON.stringify(antes[k]) !== JSON.stringify(depois[k]))
        .map((k) => ({ id, prop: k, v: depois[k] })),
    );
    if (E.linha.grava) return mudados.length ? E.linha.chave(mudados) : null;
    for (const m of mudados) E.linha.mexeu(m.id, m.prop, m.v);
    d.mudar(l.length > 1 ? `Mudar ${l.length} nós` : "Mudar " + d.no(l[0].id)?.nome, () => {
      for (const { id, antes, depois } of l) {
        const n = d.no(id);
        if (!n) continue;
        for (const k of ["pos", "rot", "escala"])
          if (JSON.stringify(antes[k]) !== JSON.stringify(depois[k]))
            n.props = { ...n.props, [k]: depois[k] };
      }
    });
  },
  formaMudou(id, { antes, depois }) {
    const d = doc();
    const n = d?.no(id);
    if (!n) return;
    d.mudar("Ajustar forma de " + n.nome, () => {
      const m = d.no(id);
      if (!m) return;
      const p = { ...m.props };
      if (JSON.stringify(antes.tamanho) !== JSON.stringify(depois.tamanho)) p.tamanho = depois.tamanho;
      if (JSON.stringify(antes.centro) !== JSON.stringify(depois.centro)) p.centro = depois.centro;
      m.props = p;
    });
  },
  menu(id, x, y, ponto) {
    const r = ui.vistaEl.getBoundingClientRect();
    const d = doc();
    if (!d) return;
    if (id !== null && !d.escolhidos.includes(id)) acoes.escolher([id]);
    if (id === null) acoes.escolher([]);
    acoes.menuDoNo(r.left + x, r.top + y, ponto);
  },
  tecla: (e) => atalho({ ...e, target: document.body, preventDefault() {} }, true),
  importar: tenta(async (fs, ponto) => {
    const em2d = !!infoDe(doc()?.raiz)?.T?.doisD;
    for (const f of await trazer(fs))
      if (/^(glb|gltf|cena)$/.test(extDe(f)) || (em2d && /^(png|jpe?g|webp)$/.test(extDe(f))))
        await acoes.largar(f, ponto, null);
  }),
  estatisticas(s) {
    const o = E.orcamento;
    const muito = s.triangulos > o.triangulos || s.chamadas > o.chamadas;
    ui.numeros.textContent = `${contas(s)}${muito ? ": acima do orçamento" : ""}`;
    ui.numeros.className = "numeros-bt" + (muito ? " mal" : "");
  },
  gerador(id, info) {
    E.gerados.set(id, info);
    if (E.geradoSel?.paiId === id) E.geradoSel = null;
    if (ui?.aGerar) ui.aGerar.hidden = ![...E.gerados.values()].some((g) => g.estado === "aGerar");
    dizer("gerados");
  },
  instante: (r, aTocar) => E.linha.instante(r, aTocar),
  ensaio: (t, aTocar) => E.movimentos.instante(t, aTocar),
  estados: (onde) => E.estados.mudouDeEstado(onde),
  poses: (estado) => E.poses.mudou(estado),
  camara: (id) => {
    ui.bCamara?.setAttribute("aria-pressed", String(!!id));
  },
  /** Na vista 2D: mudou o lugar ou o tamanho de nós de interface. É um só passo para desfazer. */
  mudouProps(l, nome) {
    aoVivo.clear();
    const d = doc();
    if (!d) return;
    d.esquecerAoVivo();
    if (!l.length) return dizer("aovivo");
    if (E.linha.grava)
      return E.linha.chave(
        l.flatMap(({ id, props }) => Object.entries(props).map(([prop, v]) => ({ id, prop, v }))),
      );
    for (const { id, props } of l)
      for (const [p, v] of Object.entries(props)) E.linha.mexeu(id, p, v);
    d.mudar(nome, () => {
      for (const { id, props } of l) {
        const n = d.no(id);
        if (n) n.props = { ...n.props, ...props };
      }
    });
  },
  ordenou(id, pai, indice) {
    const d = doc();
    if (d?.no(id)) d.mover([id], pai, indice);
  },
  modo2d(e) {
    ui.barra3d.classList.toggle("em2d", !!e);
    if (!e) return;
    ui.aparelho.value = e.qual;
    ui.bTodos.setAttribute("aria-pressed", String(e.todos));
    ui.zoom.textContent = e.zoom + "%";
    ui.numeros.textContent = `${e.nos} nós de interface`;
    ui.numeros.className = "numeros-bt";
    lembrar.por("vista2d." + E.p.id, { qual: e.qual, todos: e.todos });
  },
  esculpiu,
  pincel: pincelMudou,
  pintouMapa,
  pincelDoMapa: pincelDoMapaMudou,
  isolou(ids) {
    E.isolados = ids;
    const d = doc();
    ui.bIsolar.setAttribute("aria-pressed", String(!!ids));
    ui.isolado.hidden = !ids;
    ui.isolado.textContent = ids
      ? "Só se vê " + (ids.length === 1 ? `«${d?.no(ids[0])?.nome ?? "?"}»` : ids.length + " nós")
      : "";
  },
};
// ---------- modos de vista ----------
const MODOS = [
  ["arame", "Arame", "só as linhas"],
  ["solido", "Sólido", "cor lisa, sem texturas nem efeitos: o mais leve"],
  ["textura", "Textura", "texturas com uma luz de trabalho"],
  ["completo", "Completo", "igual ao jogo"],
];
const PARTES_DA_VISTA = [
  ["sombras", "Sombras"],
  ["nevoa", "Névoa"],
  ["particulas", "Partículas"],
  ["acabamento", "Pós-processamento"],
  ["luzes", "Luzes da cena"],
  ["interface", "Interface"],
];
const EM_TODOS_OS_MODOS = ["particulas", "interface"];
/** Muda como a vista se desenha, e lembra-o neste projeto. Sem nada: põe o que estava escolhido. */
async function verComo(muda) {
  const chave = "vista." + E.p.id;
  const antes = lembrar.ler(chave, { modo: "completo", sem: [] });
  const novo = { ...antes, ...muda };
  const mostra = (x) => {
    for (const [k, b] of Object.entries(ui.modos))
      b.setAttribute("aria-pressed", String(k === x.modo));
    ui.bPartes.classList.toggle("ha", x.sem.length > 0);
    ui.bPartes.title = x.sem.length
      ? "Desligado na vista: " +
        PARTES_DA_VISTA.filter(([k]) => x.sem.includes(k))
          .map(([, t]) => t.toLowerCase())
          .join(", ")
      : "Ligar e desligar sombras, névoa e efeitos na vista";
  };
  mostra(novo);
  try {
    await E.vista?.verComo(novo);
    lembrar.por(chave, novo);
  } catch (e) {
    mostra({ modo: "completo", sem: [] });
    if (muda) throw e;
  }
}
function vistaPronta(v, tipos) {
  E.vista = v;
  E.tipos = tipos;
  for (const [n, t] of Object.entries(E.tipos.tipos)) if (t.marca) ICONE_DE_TIPO[n] ??= t.marca;
  E.guioes.clear();
  ferramenta(E.ferramenta ?? "mover");
  v.encaixar(E.encaixe ?? false, {});
  verComo();
  v.aparelho(lembrar.ler("vista2d." + E.p.id, {})).catch(() => {}); // um motor sem cenas de interface não o tem
  dizer("tipos");
  montar(true);
}
function ferramenta(f) {
  E.ferramenta = f;
  for (const [k, b] of Object.entries(ui.ferramentas))
    b.setAttribute("aria-pressed", String(k === f));
  E.vista?.ferramenta(f);
}

// ---------- separadores ----------
const abrir = tenta(async (caminho, linha = null, coluna = 1) => {
  let a = E.abas.find((b) => b.caminho === caminho);
  if (!a) {
    const x = extDe(caminho);
    const f = E.ficheiros.find((q) => q.caminho === caminho);
    if (!f) throw new Error("não existe: " + caminho);
    if (x === "cena" && E.p.tipo === "jogo") {
      const r = await api("ler", { id: E.p.id, caminho });
      let j;
      try {
        j = JSON.parse(r.texto);
        if (!j.raiz) throw new Error("falta a raiz");
      } catch (e) {
        saida("erro", `${caminho}: ${e.message}`);
        a = { tipo: "codigo", caminho, ...r };
      }
      if (!a) {
        a = { tipo: "cena", caminho, marca: r.marca };
        ligarDoc(a, new Documento(caminho, j, r.marca));
      }
    } else if (TEXTO.test(x) && f.tamanho < 3e6)
      a = { tipo: "codigo", caminho, ...(await api("ler", { id: E.p.id, caminho })) };
    else a = { tipo: "ver", caminho };
    E.abas.push(a);
  }
  irPara(a);
  if (linha) a.ed?.irPara(linha, coluna);
  guardarSessao();
});
// ---------- procurar e completar ----------
/** Abre a cena e escolhe o nó. indices: o caminho dele por números, desde a raiz. */
const verNo = tenta(async (ficheiro, indices, nome) => {
  await abrir(ficheiro);
  const d = doc();
  if (d?.ficheiro !== ficheiro) return;
  let n = d.raiz;
  for (const i of indices) n = n?.filhos?.[i];
  if (!n || n.nome !== nome)
    throw new Error(`o nó «${nome}» já não está nesse sítio: procura outra vez`);
  acoes.escolher([n._id]);
  E.vista?.focar(n._id);
});
const procurarTudo = () => {
  const a = document.activeElement;
  const s = a?.matches?.(".codigo textarea") ? a.value.slice(a.selectionStart, a.selectionEnd) : "";
  procurarEmTudo({
    abrir,
    verNo,
    substituir: (texto, por, opcoes) => substituirEmTudo(texto, por, opcoes, guardarTudo),
    inicio: s.includes("\n") ? "" : s.trim(),
  });
};
let apiLida = null; // { vista, pedido }: o que o motor deste projeto tem. Lê-se uma vez por vista
/** O que o editor de código precisa para completar um guião. */
async function contextoDe(caminho) {
  const v = E.vista;
  if (v && apiLida?.vista !== v) apiLida = { vista: v, pedido: v.api().catch(() => null) }; // um motor antigo não a tem toda: completa-se com o resto
  const api_ = v ? await apiLida.pedido : null;
  const nos = [];
  const grupos = new Set();
  const docs = E.abas.filter((a) => a.doc).map((a) => a.doc);
  let meu = null;
  let dele = null;
  for (const d of docs) {
    (function ver(n) {
      if (meu) return;
      if (n.guiao?.ficheiro === caminho) {
        meu = n;
        dele = d;
      }
      n.filhos?.forEach(ver);
    })(d.raiz);
    if (meu) break;
  }
  const lista = dele ? [dele] : docs;
  const sitios = new Map();
  for (const d of lista)
    (function ver(n, fila) {
      sitios.set(n, fila);
      for (const g of n.grupos ?? []) grupos.add(g);
      n.filhos?.forEach((f) => ver(f, [...fila, f.nome]));
    })(d.raiz, []);
  const de = meu ? sitios.get(meu) : [];
  for (const [n, a] of sitios) {
    let i = 0;
    while (i < a.length && i < de.length && a[i] === de[i]) i++;
    nos.push({
      nome: n.nome,
      tipo: infoDe(n).tipo,
      raiz: a.join("/"),
      caminho: [...de.slice(i).map(() => ".."), ...a.slice(i)].join("/"),
    });
  }
  return {
    api: api_,
    sabe: {
      tipos: E.tipos?.tipos,
      nos,
      tipoDoNo: meu ? infoDe(meu).tipo : null,
      ficheiros: E.ficheiros.filter((f) => !f.pasta).map((f) => f.caminho),
      grupos: [...grupos],
      acoes: api_?.acoes ?? [],
    },
  };
}
function irPara(a) {
  if (E.aba !== a) {
    E.escondidosEditor.clear();
    E.vista?.esconderEditor([]);
  }
  E.aba = a;
  if (a?.tipo === "codigo" && !a.ed)
    a.ed = editorDeCodigo({
      caminho: a.caminho,
      texto: a.texto,
      mudar: (t) => {
        a.texto = t;
        copiarDepois(a);
        if (!a.sujo) {
          a.sujo = true;
          dizer("abas");
        }
      },
      guardar: () => guardar(a),
      contexto: E.p.tipo === "jogo" ? () => contextoDe(a.caminho) : null,
      arrumar: (t) =>
        api("arrumar", { texto: t }).then(
          (r) => r.texto,
          (e) => (avisar(e.message, "erro"), null),
        ),
    });
  const cena = a?.tipo === "cena";
  ui.vistaEl.style.visibility = cena ? "" : "hidden";
  ui.barra3d.hidden = !cena;
  ui.corpo.classList.toggle("sem-direita", E.p.tipo !== "jogo");
  ui.outro.hidden = cena;
  if (!cena)
    ui.outro.replaceChildren(!a ? vazio() : a.tipo === "codigo" ? a.ed.el : verFicheiro(a.caminho));
  dizer("aba");
  dizer("abas");
  if (cena) montar(true);
  if (a?.tipo === "codigo") {
    a.ed.focar();
    a.ed.porEspera();
  }
}
const vazio = () =>
  el(
    "div.vazio",
    {
      style: { display: "grid", "place-content": "center", height: "100%", "text-align": "center" },
    },
    el(
      "p",
      E.p.tipo === "jogo"
        ? "Abre uma cena no painel Ficheiros."
        : "Abre um ficheiro à esquerda, ou carrega em Jogar para ver a app a correr.",
    ),
    el(
      "div",
      botao(E.p.tipo === "app" ? "Correr" : "Jogar", () => jogar(null), {
        icone: "jogar",
        classe: "forte",
      }),
    ),
  );
/** Um .glb ou .gltf: o visualizador corre na origem da vista, com o motor da Oficina. */
let verMovimentosDe = null; // o ficheiro cujo painel Movimentos se abre assim que o visualizador estiver pronto
function verModelo(c) {
  const f = el("iframe", {
    title: "Modelo " + nomeDe(c),
    sandbox: "allow-scripts allow-same-origin",
  });
  const b = botao("Movimentos", () => E.movimentos.abrirFicheiro(c, v), {
    icone: "personagem",
    classe: "cheio",
    desligado: true,
    dica: "Procurar movimentos prontos e vê-los neste modelo",
  });
  const u = new URL(E.p.enderecos.vista.replace("/vista/", "/modelo/"));
  u.searchParams.set("f", c);
  // só se pode falar com o quadro depois de ele estar na página
  const v = vistaDe(f, u.href);
  queueMicrotask(
    () =>
      f.isConnected &&
      ligarQuadro(f, u.href, ["fullscreen"], (m) => {
        if (m.oficina === "resposta") v.responder(m);
        else if (m.oficina === "ao" && m.nome === "ensaio") E.movimentos.instante(...m.a);
        else if (m.oficina === "pronta") {
          b.disabled = false;
          if (verMovimentosDe === c) b.click();
          verMovimentosDe = null;
        } else if (m.oficina === "consola" && m.tipo === "erro")
          saida("erro", `${c}: ${m.texto ?? ""}`);
        else if (m.oficina === "preso" && !f.isConnected) largarQuadro(f);
      }),
  );
  return el(
    "div.ver-modelo",
    el("div.barra-modelo", el("strong", nomeDe(c)), el("span.fraco.cresce", c), E.p.temMovimentos && b),
    f,
  );
}
const converter = tenta(async (c, bt) => {
  const novo = c.replace(/\.\w+$/, ".glb");
  const ha = E.ficheiros.some((q) => q.caminho === novo);
  if (
    ha &&
    !(await confirmar(
      "Substituir " + nomeDe(novo) + "?",
      "Já existe um ficheiro com esse nome. O modelo convertido fica no lugar dele.",
      [{ texto: "Substituir", valor: "sim", forte: true }],
    ))
  )
    return;
  bt.disabled = true;
  bt.textContent = "A converter no Blender…";
  try {
    const r = await api("converter", { id: E.p.id, caminho: c, substituir: ha });
    saida(
      "sistema",
      `${r.caminho}: ${r.triangulos} triângulos, ${r.ossos} ossos, ${r.animacoes.length} animações.`,
    );
    for (const a of r.avisos) saida("aviso", `${r.caminho}: ${a}`);
    await lerFicheiros();
    await abrir(r.caminho);
  } finally {
    bt.disabled = false;
    bt.textContent = "Converter para .glb";
  }
});
function verFicheiro(c) {
  const x = extDe(c);
  if (/^(glb|gltf)$/.test(x)) return verModelo(c);
  const u = enderecoDe(c) + "?" + Date.now();
  const f = E.ficheiros.find((q) => q.caminho === c);
  const meio = /^(png|jpe?g|webp|gif|svg|ico)$/.test(x)
    ? el("img", { src: u, alt: nomeDe(c) })
    : /^(mp3|ogg|wav|m4a)$/.test(x)
      ? el("audio", { controls: true, src: u })
      : x === "mp4"
        ? el("video", {
            controls: true,
            src: u,
            style: { "max-width": "100%", "max-height": "70vh" },
          })
        : icone(iconeDoFicheiro(c));
  if (meio.tagName === "svg") meio.style.cssText = "width:64px;height:64px;color:var(--fraco)";
  return el(
    "div.ver-ficheiro",
    el(
      "div",
      { style: { display: "grid", gap: "12px", "justify-items": "center" } },
      meio,
      el("p", c),
      el("p.fraco", f ? `${(f.tamanho / 1024).toFixed(0)} KB` : ""),
      /^(fbx|obj|stl|ply|dae|usd|usdc|usda)$/.test(x) &&
        el("p", "Para o ver e usar, converte-o para .glb. O original fica como está."),
      /^(fbx|obj|stl|ply|dae|usd|usdc|usda)$/.test(x) &&
        el(
          "div.valor",
          { style: { "justify-content": "center" } },
          botao("Converter para .glb", (e) => converter(c, e.currentTarget), {
            icone: "malha",
            classe: "forte",
          }),
        ),
    ),
  );
}
async function fecharAba(a) {
  if (a.sujo) {
    const r = await confirmar("Guardar " + nomeDe(a.caminho) + "?", "Tem mudanças por guardar.", [
      { texto: "Não guardar", valor: "nao", perigo: true },
      { texto: "Guardar", valor: "sim", forte: true },
    ]);
    if (!r) return false;
    if (r === "sim" && !(await guardar(a))) return false;
  }
  tirarAba(a);
  return true;
}
function tirarAba(a) {
  const i = E.abas.indexOf(a);
  if (i < 0) return;
  E.abas.splice(i, 1);
  copiar(a);
  if (E.aba === a) irPara(E.abas[Math.min(i, E.abas.length - 1)] ?? null);
  dizer("abas");
  guardarSessao();
}
const guardarSessao = () =>
  lembrar.por("sessao." + E.p.id, { abas: E.abas.map((a) => a.caminho), aba: E.aba?.caminho });

const guardar = tenta(async (a = E.aba, forcar = false) => {
  if (!a || a.tipo === "ver") return true;
  const texto = a.tipo === "cena" ? a.doc.texto() : a.texto;
  const passo = a.doc?.passo;
  const antes = a.doc?.raizGuardada;
  const depois = a.doc && clone(a.doc.raiz);
  if (a.tipo === "codigo" && /\.json$/.test(a.caminho))
    try {
      JSON.parse(texto);
    } catch (e) {
      saida("aviso", `${a.caminho} tem um erro de JSON: ${e.message}`);
    }
  try {
    a.marca = (
      await api("gravar", {
        id: E.p.id,
        caminho: a.caminho,
        texto,
        marca: forcar ? undefined : a.marca,
      })
    ).marca;
  } catch (e) {
    if (e.codigo !== 409) throw e;
    a.mudouFora = true;
    dizer("abas");
    irPara(a);
    return false;
  }
  a.mudouFora = false;
  if (a.doc) {
    a.doc.guardado = passo;
    a.sujo = a.doc.sujo;
    E.raizes.delete(a.caminho);
  } else a.sujo = a.texto !== texto;
  copiar(a);
  E.vista?.esquecer(a.caminho);
  if (/\.js$/.test(a.caminho)) {
    E.guioes.delete(a.caminho);
    dizer("info");
  }
  dizer("abas");
  if (a.doc) {
    a.doc.raizGuardada = depois;
    await acertarOutras(a.caminho, antes, depois);
  }
  return true;
});
async function guardarTudo() {
  await gravarTema();
  await gravarEsculturas();
  for (const a of E.abas)
    if (a.sujo && !(await guardar(a))) throw new Error(`${nomeDe(a.caminho)} não ficou guardado`);
}

// ---------- jogar ----------
const APARELHOS = { janela: null, deitado: [844, 390], alto: [390, 844], tablet: [1180, 820] };
// o que uma app pode querer usar. Noutra origem, o browser só deixa com licença de quem a mostra
const LICENCAS = [
  "autoplay",
  "fullscreen",
  "gamepad",
  "clipboard-read",
  "clipboard-write",
  "camera",
  "microphone",
  "geolocation",
  "accelerometer",
  "gyroscope",
  "magnetometer",
  "screen-wake-lock",
  "midi",
  "web-share",
];
// tudo menos mandar na janela do editor (allow-top-navigation)
const CAIXA =
  "allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-pointer-lock allow-orientation-lock allow-presentation allow-downloads";
let aFechar = Promise.resolve();
/** dois: duas janelas lado a lado, cada uma com o seu save, para experimentar o jogo a dois. */
const jogar = tenta(async (cena, { dois = false } = {}) => {
  await guardarTudo();
  if (E.p.tipo === "jogo" && !cena && !existe(E.principal ?? ""))
    throw new Error("escolhe a cena principal em Projeto, Definições");
  parar();
  await aFechar;
  if (E.corre) return; // carregaram duas vezes
  const endereco = `${E.p.enderecos.jogo}index.html${cena ? "?cena=" + encodeURIComponent(cena) : ""}`;
  const f = el("iframe", { title: dois ? "Jogador 1" : "O jogo a correr", sandbox: CAIXA });
  const f2 = dois && el("iframe", { title: "Jogador 2", sandbox: CAIXA });
  const ecra = el("div.ecra" + (dois ? ".dois" : ""), f, f2);
  const n = el("span.fraco", { role: "status" });
  const sel = el(
    "select.campo",
    {
      style: { width: "170px" },
      "aria-label": "Tamanho do ecrã",
      onchange: () => {
        lembrar.por("aparelho", sel.value);
        tamanho();
      },
    },
    [
      ["janela", "Todo o espaço"],
      ["deitado", "Telemóvel deitado"],
      ["alto", "Telemóvel ao alto"],
      ["tablet", "Tablet"],
    ].map(([v, t]) =>
      el("option", { value: v, selected: lembrar.ler("aparelho", "janela") === v }, t),
    ),
  );
  const tamanho = () => {
    const t = dois ? null : APARELHOS[sel.value];
    ecra.classList.toggle("aparelho", !!t);
    f.style.cssText = t
      ? `width:${t[0]}px;height:${t[1]}px;transform:scale(${Math.min(1, (ecra.clientWidth - 30) / t[0], (ecra.clientHeight - 30) / t[1])})`
      : "";
  };
  const abrirSitio = (caminho, linha) => {
    parar();
    abrir(caminho, linha);
  };
  // a dois não há: parar só um dos jogadores separava os dois jogos
  const depurador = !dois && E.p.tipo !== "app" ? new Depurador(f, endereco, abrirSitio) : null;
  const ouvir = (m) => {
    if (E.corre?.f !== f) return;
    if (Number.isFinite(m.fps)) depurador?.acordar();
    if (m.oficina === "consola") saida(m.tipo, m.texto);
    else if (m.oficina === "medida") E.corre.medida?.(m);
    else if (m.oficina === "resposta") depurador?.responder(m);
    else if (m.oficina === "tecla") m.code === "F8" ? parar() : recomecar();
    else if (m.oficina === "vivo")
      n.textContent = Number.isFinite(m.fps)
        ? `${Math.round(m.fps)} fps${m.contas?.triangulos ? `, ${contas(m.contas)}` : ""}`
        : "";
    else if (m.oficina === "preso") {
      n.textContent = "Não responde. Carrega em Parar.";
      saida(
        "erro",
        "O jogo não responde há alguns segundos: pode ter um ciclo sem fim. O editor continua. Carrega em Parar, corrige o código e joga outra vez.",
      );
    }
  };
  const ouvir2 = (m) => {
    if (m.oficina === "consola") ouvir({ ...m, texto: "Jogador 2: " + m.texto });
    else if (m.oficina !== "vivo") ouvir(m);
  };
  const ligar = () => {
    depurador?.esquecer();
    ligarQuadro(f, endereco, LICENCAS, ouvir);
    if (f2)
      ligarQuadro(
        f2,
        endereco.replace(E.p.enderecos.jogo, E.p.enderecos.segundo),
        LICENCAS,
        ouvir2,
      );
  };
  // o segundo jogador não tem o save em comum: não há nada por que esperar
  const largar = () =>
    Promise.all([largarQuadro(f, () => {}, { guardar: true }), f2 && largarQuadro(f2, () => {})]);
  const recomecar = async () => {
    await largar();
    if (E.corre?.f === f) ligar();
  };
  const caixa = el(
    "div.jogar",
    el(
      "div.barra",
      botao("Parar", parar, { icone: "parar", classe: "forte", dica: "Parar (F8)" }),
      botao("Recomeçar", recomecar, { icone: "recarregar", dica: "Recomeçar (F5)" }),
      depurador?.botoes,
      !dois &&
        botao("Noutra janela", () => window.open(endereco, "_blank", "noopener"), {
          dica: "Abrir numa janela do browser, sem o editor à volta, com o mesmo save",
        }),
      !dois && sel,
      dois && el("span.fraco", "Carrega numa janela para jogar nela."),
      el("span.cresce"),
      n,
    ),
    el("div.com-depurador", ecra, depurador && [depurador.puxador, depurador.painel]),
  );
  ui.palco.append(caixa);
  const ob = new ResizeObserver(tamanho);
  ob.observe(ecra);
  f.addEventListener("load", () => {
    if (E.corre?.f === f) f.contentWindow.focus();
  });
  const medir = () =>
    new Promise((ok, mal) => {
      const t = setTimeout(() => mal(new Error("o jogo não respondeu")), 3000);
      E.corre.medida = (m) => {
        clearTimeout(t);
        m.x ? mal(new Error(m.x)) : ok(m.r);
      };
      f.contentWindow.postMessage({ oficina: "medir" }, new URL(endereco).origin);
    });
  E.corre = {
    caixa,
    f,
    medir,
    fim: () => {
      ob.disconnect();
      depurador?.fechar();
      caixa.style.display = "none";
      return largar().then(() => caixa.remove());
    },
  };
  ligar();
  ui.bParar.disabled = false;
  saida("sistema", "A correr " + (cena ?? E.p.nome) + (dois ? ", com 2 janelas" : ""));
});
function parar() {
  if (!E.corre) return;
  const c = E.corre;
  E.corre = null;
  aFechar = c.fim();
  if (ui) {
    ui.bParar.disabled = true;
    E.aba?.ed?.porEspera();
  }
}

// ---------- o que os painéis pedem ----------
const acoes = {
  abrir,
  definicoes: D.definicoes,
  escolher(ids) {
    const d = doc();
    if (!d) return;
    E.geradoSel = null;
    d.escolhidos = ids;
    E.vista?.escolher(ids);
    dizer("escolha");
  },
  escolherGerado(paiId, caminho, no) {
    const d = doc();
    if (!d) return;
    d.escolhidos = [];
    E.geradoSel = { paiId, caminho, no };
    E.vista?.escolher([]);
    dizer("escolha");
  },
  outraSemente(id) {
    const d = doc();
    const n = d?.no(id);
    if (!n) return;
    const alfa = "abcdefghjkmnpqrstuvwxyz23456789";
    let s = "";
    for (let i = 0; i < 6; i++) s += alfa[(Math.random() * alfa.length) | 0];
    d.definir([id], "semente", s, infoDe(n).props.semente, false);
  },
  regerar(id) {
    E.vista?.regerar(id);
  },
  nome(id, nome) {
    const d = doc();
    const r = d.achar(id);
    if (!nome || !r || nome === r.no.nome) return dizer("doc");
    if (r.no.deDentro) {
      dizer("doc");
      throw new Error(`«${r.no.nome}» vem de ${r.no.copia.cena}: o nome muda-se nessa cena`);
    }
    d.mudar("Mudar o nome", () => {
      const { no, pai } = d.achar(id);
      no.nome = pai ? d.nomeLivre(pai, nome, no) : nome;
    });
  },
  juntarNo: tenta(async (ponto = null) => {
    const d = doc();
    if (!d || !E.tipos) return;
    const t = await D.juntarNo();
    if (t === "__personagem_completo__") {
      return porNo(
        {
          tipo: "Personagem",
          nome: "Personagem",
          props: { animacoes: false },
          filhos: [
            { tipo: "Modelo", nome: "Modelo" },
            { tipo: "Animador", nome: "Animador" },
            {
              tipo: "ArvoreDeAnimacao",
              nome: "ArvoreDeAnimacao",
              props: { modelo: "../Modelo" },
            },
          ],
        },
        ponto,
      );
    }
    if (t) porNo({ tipo: t, nome: t }, ponto);
  }),
  instanciar(alvo) {
    const l = E.ficheiros.filter(
      (f) => f.caminho.endsWith(".cena.json") && f.caminho !== doc().ficheiro,
    );
    menuDe(
      alvo,
      l.length
        ? l.map((f) => ({
            texto: nomeDe(f.caminho).replace(".cena.json", ""),
            icone: "cena",
            fn: () => acoes.largar(f.caminho, null, null),
          }))
        : [{ texto: "Não há outras cenas", desligado: true }],
    );
  },
  async largar(f, ponto, paiId) {
    const x = extDe(f);
    const d = doc();
    if (!d) return abrir(f);
    const nome = nomeDe(f).replace(/(\.cena)?\.[^.]+$/, "");
    const N = nome[0].toUpperCase() + nome.slice(1);
    if (x === "cena") {
      if (f === d.ficheiro) throw new Error("uma cena não pode ficar dentro de si própria");
      return porNo({ cena: f, nome: N }, ponto, paiId);
    }
    if (/^(glb|gltf)$/.test(x))
      return porNo({ tipo: "Modelo", nome: N, props: { ficheiro: f } }, ponto, paiId);
    if (/^(mp3|ogg|wav|m4a)$/.test(x))
      return porNo({ tipo: "Som", nome: N, props: { ficheiro: f } }, ponto, paiId);
    if (/^(png|jpe?g|webp|svg)$/.test(x) && infoDe(d.raiz).T?.interface)
      return porNo({ tipo: "Imagem", nome: N, props: { ficheiro: f } }, ponto, paiId);
    const eMapaNormais = /(?:^|[_\-\s])(norma[il]s?|nrm)\.[^.]+$/i.test(f);
    if (/^(png|jpe?g|webp)$/.test(x)) {
      const alvo = (paiId && d.no(paiId)) || d.escolhido;
      const propsAlvo = alvo ? infoDe(alvo).props : null;
      if (eMapaNormais && alvo && propsAlvo && "normais" in propsAlvo) {
        return d.definir([alvo._id], "normais", f, "", false);
      }
      if (infoDe(d.raiz).T?.doisD && !paiId) {
        const propsSprite = { textura: f };
        if (!eMapaNormais) {
          const base = f.replace(/\.[^.]+$/, "");
          const parNormais = E.ficheiros.find(
            (arq) =>
              !arq.pasta &&
              (arq.caminho.toLowerCase() === `${base}_normais.${x}` ||
                arq.caminho.toLowerCase() === `${base}_normal.${x}` ||
                arq.caminho.toLowerCase() === `${base}-normais.${x}` ||
                arq.caminho.toLowerCase() === `${base}-normal.${x}`),
          );
          if (parNormais) propsSprite.normais = parNormais.caminho;
        }
        return porNo({ tipo: "Sprite2D", nome: N, props: propsSprite }, ponto, paiId);
      }
      if (alvo && propsAlvo && "textura" in propsAlvo) {
        return d.definir([alvo._id], "textura", f, "", false);
      }
      throw new Error("escolhe primeiro o nó que vai levar esta textura");
    }
    if (x === "fios") {
      const n = d.escolhido;
      if (n && "outraCor" in infoDe(n).props) return d.definir([n._id], "ficheiro", f, "", false);
      if (n?.tipo === "Modelo")
        return porNo({ tipo: "Cabelo", nome: "Cabelo", props: { ficheiro: f } }, null, n._id);
      throw new Error("escolhe primeiro o Modelo da pessoa: é ele que leva o cabelo");
    }
    if (x === "hdr") {
      const n = d.escolhido;
      if (n && "mapaDeLuz" in infoDe(n).props)
        return d.definir([n._id], "mapaDeLuz", f, "", false);
      throw new Error("escolhe primeiro o nó Ambiente: é ele que leva o mapa de luz");
    }
    if (x === "js" && d.escolhido) return acoes.porGuiao(d.escolhido._id, f);
    throw new Error("não sei meter este ficheiro na cena");
  },
  largarNoNo: (f, id) => {
    if (extDe(f) === "js") return acoes.porGuiao(id, f);
    if (/^(png|jpe?g|webp|hdr|fios)$/.test(extDe(f))) acoes.escolher([id]);
    return acoes.largar(f, null, id);
  },
  /** O que se muda no Inspetor. A gravar na linha do tempo, passa a ser uma chave em vez de mudar a cena. */
  mudarProp(ids, prop, v, muda) {
    const L = E.linha;
    if (L.grava && ids.every((id) => L.serve(id, E.linha.tipoDa(id, prop))))
      return L.chave(ids.map((id) => ({ id, prop, v })));
    for (const id of ids) L.mexeu(id, prop, v);
    muda();
  },
  /** Um efeito pronto: muitas propriedades num só passo. */
  porPronto(ids, nome, valores) {
    const d = doc();
    d.mudar("Efeito " + nome, () => {
      for (const id of ids) {
        const n = d.no(id);
        const om = infoDe(n).props;
        const p = { ...n.props };
        for (const [k, v] of Object.entries(valores))
          if (JSON.stringify(v) === JSON.stringify(om[k]) && !n.cena) delete p[k];
          else p[k] = clone(v);
        n.props = p;
      }
    });
  },
  /** Resolve quando a vista já recebeu todas as mudanças da cena. */
  fila: () => fila,
  /** O painel Movimentos: num nó Modelo da cena, ou num ficheiro (abre o visualizador). */
  movimentos: (id) => E.movimentos.abrirNo(id),
  poses: (id) => E.poses.abrirNo(id),
  ferramenta,
  async movimentosDe(c) {
    verMovimentosDe = c;
    await abrir(c);
  },
  async moverNos(ids, pai, indice) {
    E.linha.parar(false);
    const d = doc();
    const l = {};
    for (const i of ids) {
      const p = await E.vista?.lugarEm(i, pai).catch(() => null);
      if (p) l[i] = p;
    }
    if (doc() !== d) return;
    if (d.mover(ids, pai, indice, l) === false) return;
    acoes.escolher(ids);
  },
  porGuiao(id, f) {
    const d = doc();
    d.mudar(f ? "Pôr guião" : "Tirar guião", () => {
      const n = d.no(id);
      if (f) n.guiao = { ficheiro: f };
      else delete n.guiao;
    });
  },
  async _criarGuiao(id) {
    const n = doc().no(id);
    const r = await perguntar(
      "Guião novo",
      [
        {
          nome: "nome",
          rotulo: "Nome",
          valor:
            n.nome
              .toLowerCase()
              .normalize("NFD")
              .replace(/[^a-z0-9]/g, "") || "guiao",
          obrigatorio: true,
        },
      ],
      { botao: "Criar" },
    );
    if (!r) return;
    const f = nomeNovo("guioes/" + r.nome.trim().replace(/\.js$/, ""), ".js");
    await api("gravar", { id: E.p.id, caminho: f, texto: textoDoGuiao(r.nome.trim()) });
    await lerFicheiros();
    acoes.porGuiao(id, f);
    abrir(f);
  },
  ligar: tenta((id, s) => D.ligarSinal(id, s)),
  principal: tenta(async (c) => {
    const { j, marca } = await D.lerJson("projeto.json");
    j.cenaPrincipal = c;
    await D.gravarJson("projeto.json", j, marca);
    E.principal = c;
    dizer("ficheiros");
    avisar("Cena principal: " + c);
  }),
  /** Muda o nome ou o sítio de um ficheiro ou pasta. O núcleo acerta o que está no disco; aqui acertam-se os separadores abertos. */
  async mudarFicheiro(de, para) {
    const r = await api("renomear", { id: E.p.id, de, para });
    const mapa = new Map(r.mapa);
    const marcas = new Map(r.mudados.map((m) => [m.caminho, m.marca]));
    if (mapa.has(E.principal)) E.principal = mapa.get(E.principal);
    E.guioes.clear();
    E.raizes.clear();
    for (const [c] of mapa) E.vista?.esquecer(c);
    for (const a of E.abas) {
      if (mapa.has(a.caminho)) {
        a.caminho = mapa.get(a.caminho);
        if (a.doc) a.doc.ficheiro = a.caminho;
        else a.ed = null;
      }
      const marca = marcas.get(a.caminho);
      if (a.doc) a.doc.trocarFicheiros(mapa);
      else if (marca && a.sujo) {
        a.texto = a.texto.replace(/"(?:[^"\\]|\\.)*"(\s*:)?/g, (s, chave) => {
          const v = !chave && mapa.get(s.slice(1, -1));
          return v ? JSON.stringify(v) : s;
        });
        a.ed = null;
      } else if (marca) {
        a.texto = (await api("ler", { id: E.p.id, caminho: a.caminho })).texto;
        a.ed = null;
      }
      if (marca) {
        a.marca = marca;
        a.mudouFora = false;
        E.vista?.esquecer(a.caminho);
      }
      copiarDepois(a);
    }
    await lerFicheiros();
    if (E.aba) irPara(E.aba);
    guardarSessao();
    saida(
      "sistema",
      `${de} passou a ${para}.${r.mudados.length ? " Acertado em " + r.mudados.map((m) => m.caminho).join(", ") : ""}`,
    );
    for (const x of r.avisos)
      saida(
        "aviso",
        `O código ainda tem o nome antigo: «${x.de}»${x.para ? ` devia passar a «${x.para}»` : " pode deixar de encontrar o ficheiro"}.  ${x.trecho}`,
        { caminho: x.ficheiro, linha: x.linha },
      );
    avisar(
      r.avisos.length
        ? `Nome mudado. Há ${r.avisos.length} ${r.avisos.length === 1 ? "sítio" : "sítios"} no código para mudares: vê a Saída.`
        : "Nome mudado",
      r.avisos.length ? "erro" : undefined,
    );
  },
  fecharDe(c) {
    for (const a of E.abas.filter((b) => b.caminho === c || b.caminho.startsWith(c + "/")))
      tirarAba(a);
  },
  copiar() {
    const d = doc();
    const t = d?.topo();
    if (t?.length) {
      E.area = t.map(({ no }) => limpar(no));
      avisar(t.length > 1 ? `Copiados ${t.length} nós` : "Copiado: " + t[0].no.nome);
    }
  },
  colar() {
    const d = doc();
    if (!E.area || !d) return;
    const pai = d.escolhido ? (d.achar(d.escolhido._id).pai ?? d.raiz) : d.raiz;
    const ids = E.area.map((n) => d.juntar(pai._id, n));
    acoes.escolher(ids);
  },
  /** Ver só os nós escolhidos, com os filhos e a luz da cena. Outra vez: volta a ver-se tudo. */
  isolar() {
    const d = doc();
    if (!d || !E.vista) return;
    if (E.isolados) return E.vista.isolar(null);
    const ids = d.topo().map((t) => t.no._id);
    if (!ids.length)
      throw new Error("escolhe primeiro o nó que queres ver sozinho (a raiz é a cena toda)");
    E.vista.isolar(ids);
    E.vista?.focar(null);
  },
  async pousar() {
    E.linha.parar(false);
    const d = doc();
    const l = await E.vista?.pousar(d.topo().map((t) => t.no._id));
    if (l?.length && doc() === d)
      d.mudar("Pousar no chão", () => {
        for (const { id, depois } of l) {
          const n = d.no(id);
          if (n) n.props = { ...n.props, pos: depois };
        }
      });
  },
  /** Abas rápidas para alternar entre Poses, Linha do Tempo, Estados e Movimentos do mesmo ramo/personagem. */
  abasAnimacao(ativa, idAtual) {
    const d = doc();
    if (!d || idAtual == null) return null;
    const no = d.no(idAtual);
    if (!no) return null;
    const pai = d.paiDe(idAtual);
    const raizRamo =
      pai && ["Personagem", "Personagem2D", "Modelo", "No3D"].includes(infoDe(pai).tipo) && pai !== d.raiz
        ? pai
        : no;
    const achar = (tipo) => {
      let achado = null;
      const ver = (n) => {
        if (achado) return;
        if (infoDe(n).tipo === tipo) {
          achado = n;
          return;
        }
        for (const f of n.filhos ?? []) ver(f);
      };
      ver(raizRamo);
      return achado;
    };
    const mod = achar("Modelo");
    const anim = achar("Animador");
    const est = achar("ArvoreDeAnimacao");
    const temGlb = !!(mod && (mod.props?.ficheiro ?? infoDe(mod).props?.ficheiro));
    const itens = [
      ["poses", "Poses", temGlb ? () => acoes.poses(mod._id) : null],
      ["linha", "Linha", anim ? () => E.linha.abrir(anim._id) : null],
      ["estados", "Estados", est ? () => E.estados.abrir(est._id) : null],
      E.p.temMovimentos && ["movimentos", "Movimentos", temGlb ? () => acoes.movimentos(mod._id) : null],
    ].filter(Boolean);
    if (itens.filter(([, , fn]) => fn).length <= 1) return null;
    return el(
      "div.abas-anim",
      { role: "tablist", "aria-label": "Modos de animação" },
      ...itens.map(([chave, rotulo, fn]) =>
        el(
          "button.bt",
          {
            type: "button",
            role: "tab",
            "aria-selected": String(chave === ativa),
            disabled: !fn && chave !== ativa,
            title: fn
              ? `Mudar para ${rotulo}`
              : `Junta um nó de ${rotulo} a este personagem para ativar`,
            onclick: () => chave !== ativa && fn?.(),
          },
          rotulo,
        ),
      ),
    );
  },
  async guardarComoCena(pastaDestino = "cenas") {
    const d = doc();
    const r = d.achar(d.escolhido?._id);
    if (!r?.pai) throw new Error("escolhe um nó que não seja a raiz");
    const pasta =
      typeof pastaDestino === "string" && pastaDestino.trim()
        ? pastaDestino.trim().replace(/\/+$/, "")
        : "cenas";
    const q = await perguntar(
      "Guardar como cena",
      [{ nome: "nome", rotulo: "Nome", valor: r.no.nome.toLowerCase(), obrigatorio: true }],
      {
        botao: "Guardar",
        texto:
          "O nó passa a ser uma cena própria, que podes repetir em vários sítios. Se a mudares, mudam todas.",
      },
    );
    if (!q) return;
    const f = nomeNovo(pasta + "/" + q.nome.trim(), ".cena.json");
    const raiz = limpar(r.no);
    const lugar = {};
    for (const k of ["pos", "rot"])
      if (raiz.props?.[k]) {
        lugar[k] = raiz.props[k];
        delete raiz.props[k];
      }
    const lig = raiz.ligacoes;
    delete raiz.ligacoes;
    await api("gravar", {
      id: E.p.id,
      caminho: f,
      texto: JSON.stringify({ formato: 1, raiz }, null, 2) + "\n",
    });
    await lerFicheiros();
    d.mudar("Guardar como cena", () => {
      const n = d.no(r.no._id);
      for (const k of Object.keys(n)) if (!["_id", "nome"].includes(k)) delete n[k];
      n.cena = f;
      if (Object.keys(lugar).length) n.props = lugar;
      if (lig) n.ligacoes = lig;
    });
  },
  /** Mostra ou esconde os nós que uma cópia traz da cena dela. */
  abrirCopia(id, aberta) {
    const d = doc();
    d.abertas.set(id, aberta);
    if (!aberta) acoes.escolher([id]);
    d.fechados.delete(id);
    dizerCopiasAbertas(d);
    dizer("doc");
  },
  /** Um nó de dentro de uma cópia volta a ser como na cena dele. */
  reporDentro(id) {
    const d = doc();
    d.mudar("Repor " + d.no(id).nome, () => {
      const no = d.no(id);
      for (const parte of ["props", "guiao", "grupos", "ligacoes"]) delete no[parte];
    });
  },
  menuDoNo(x, y, ponto = null) {
    const d = doc();
    const n = d.escolhido;
    const raiz = n === d.raiz || !!n?.deDentro; // o que vem de outra cena não se move nem se apaga aqui
    const i = n && infoDe(n);
    menu(
      [
        {
          texto: ponto && !n ? "Juntar nó aqui" : "Juntar nó",
          icone: "mais",
          tecla: "Ctrl+A",
          fn: () => acoes.juntarNo(ponto && !n ? ponto : null),
        },
        E.area && { texto: "Colar", icone: "ficheiro", tecla: "Ctrl+V", fn: acoes.colar },
        n && "-",
        n &&
          !n.deDentro && {
            texto: "Mudar o nome",
            icone: "letreiro",
            tecla: "F2",
            fn: () => ui.cena.mudarNome(n._id),
          },
        n && !raiz && { texto: "Duplicar", icone: "ficheiro", tecla: "Ctrl+D", fn: duplicar },
        n && !raiz && { texto: "Copiar", icone: "ficheiro", tecla: "Ctrl+C", fn: acoes.copiar },
        n && { texto: "Focar", icone: "procurar", tecla: "F", fn: () => E.vista?.focar(n._id) },
        n &&
          (E.isolados || !raiz) && {
            texto: E.isolados ? "Mostrar tudo" : "Isolar (ver só este)",
            icone: "isolar",
            tecla: "I",
            fn: tenta(() => acoes.isolar()),
          },
        n &&
          !raiz &&
          i.T?.espaco && {
            texto: "Pousar no que está em baixo",
            icone: "pousar",
            tecla: "End",
            fn: acoes.pousar,
          },
        n && "-",
        n &&
          !i.guiao && { texto: "Criar guião", icone: "guiao", fn: () => acoes.criarGuiao(n._id) },
        n && i.guiao && { texto: "Abrir guião", icone: "guiao", fn: () => abrir(i.guiao) },
        n?.cena && {
          texto: "Abrir a cena " + nomeDe(n.cena),
          icone: "cena",
          fn: () => abrir(n.cena),
        },
        n?.deDentro && {
          texto: "Abrir a cena " + nomeDe(n.copia.cena),
          icone: "cena",
          fn: () => abrir(n.copia.cena),
        },
        n?.mudado && {
          texto: "Repor como na cena dele",
          icone: "recarregar",
          fn: () => acoes.reporDentro(n._id),
        },
        ...menuDaCopia(d, n),
        n &&
          !raiz &&
          !n.cena && { texto: "Guardar como cena", icone: "cena", fn: acoes.guardarComoCena },
        E.p.temMovimentos &&
          i?.tipo === "Modelo" && {
          texto: "Movimentos",
          icone: "personagem",
          fn: () => acoes.movimentos(n._id),
        },
        i?.tipo === "Modelo" && {
          texto: "Editar poses",
          icone: "osso",
          fn: () => acoes.poses(n._id),
        },
        (i?.tipo === "Camara" || i?.tipo === "Camara2D") && {
          texto: "Pôr a câmara onde estou a ver",
          icone: "camara",
          fn: camaraAqui,
        },
        n && !raiz && "-",
        n &&
          !raiz && {
            texto: "Apagar",
            icone: "fechar",
            tecla: "Del",
            perigo: true,
            fn: () => {
              d.apagar();
              dizer("escolha");
            },
          },
      ],
      x,
      y,
    );
  },
};
/** O que o menu tem a mais num nó que usa outra cena. */
function menuDaCopia(d, no) {
  if (!no?.cena || no.deDentro || !E.tipos?.mudaDentro) return [];
  const aberta = d.estaAberta(no);
  return [
    {
      texto: aberta ? "Esconder o que está dentro" : "Editar o que está dentro",
      icone: aberta ? "olhofechado" : "olho",
      fn: () => acoes.abrirCopia(no._id, !aberta),
    },
    no.mudancas && {
      texto: "Repor tudo o que está dentro",
      icone: "recarregar",
      fn: () => d.reporCopia(no._id),
    },
  ];
}
acoes.criarGuiao = tenta(acoes._criarGuiao);
E.linha = painelLinha(acoes);
E.movimentos = painelMovimentos(acoes);
E.estados = painelEstados(acoes);
E.poses = painelPoses(acoes);
E.medir = painelMedir(acoes, { jogar: () => jogar(doc()?.ficheiro), guardarTudo });
E.ia = painelIa(acoes, { guardarTudo });
async function porNo(dados, ponto = null, paiId = null) {
  const d = doc();
  const i = infoDe(dados);
  const v = E.vista;
  let pai =
    d.no(paiId) ?? (ponto ? d.raiz : d.escolhido && !d.escolhido.cena ? d.escolhido : d.raiz);
  if (i.T?.interface) {
    // um texto ou uma barra não levam nada dentro: fica ao lado
    while (pai !== d.raiz && infoDe(pai).T?.folha) pai = d.achar(pai._id).pai;
    const Tp = infoDe(pai).T;
    if (ponto)
      dados = {
        ...dados,
        props: { ...dados.props, canto: "cima-esquerda", desvio: ponto.slice(0, 2) },
      };
    else if (Tp?.interface && !Tp.fluem && !dados.cena && i.props.canto === "cima-esquerda")
      dados = { ...dados, props: { desvio: [20, 20], ...dados.props } };
    return acoes.escolher([d.juntar(pai._id, dados)]);
  }
  if (i.T?.doisD) {
    if (ponto) dados = { ...dados, props: { ...dados.props, pos: ponto.slice(0, 2) } };
    else if (pai === d.raiz && v) {
      const c = await v.centro();
      if (doc() !== d || !d.no(pai._id)) return;
      dados = { ...dados, props: { ...dados.props, pos: [c[0] ?? 0, c[1] ?? 0] } };
    }
    return acoes.escolher([d.juntar(pai._id, dados)]);
  }
  if (ponto && i.T?.espaco !== false) dados = { ...dados, props: { ...dados.props, pos: ponto } };
  else if (
    pai === d.raiz &&
    v &&
    i.T?.espaco &&
    !["Ambiente", "Terreno", "Agua", "Dispersao", "MultiMalha", "Relva"].includes(i.tipo)
  ) {
    const c = await v.centro();
    if (doc() !== d || !d.no(pai._id)) return;
    dados = {
      ...dados,
      props: {
        ...dados.props,
        pos: i.tipo === "Sol" ? [0, 10, 0] : [c[0], Math.max(0, c[1]), c[2]],
        ...(i.tipo === "Sol" ? { rot: [-50, 30, 0] } : {}),
      },
    };
  }
  acoes.escolher([d.juntar(pai._id, dados)]);
  if (ponto && dados.cena === undefined && i.tipo === "Malha") naVista(() => acoes.pousar());
}
const duplicar = () => {
  doc()?.duplicar();
  dizer("escolha");
};
const camaraAqui = tenta(async () => {
  const d = doc();
  const id = d.escolhido._id;
  const l = await E.vista?.olhar();
  if (!l) throw new Error("a vista 3D não está aberta");
  d.mudar("Pôr a câmara aqui", () => {
    const n = d.no(id);
    if (!n) return false;
    n.props = { ...n.props, ...l };
  });
});
const historia = async (que) => {
  await gravarEsculturas();
  const d = doc();
  const n = d?.[que]();
  if (!d) return;
  if (n) avisar((que === "desfazer" ? "Desfeito: " : "Refeito: ") + n);
  dizer("escolha");
};

// ---------- atalhos ----------
function atalho(e, daVista = false) {
  if (!E.p || document.querySelector("dialog[open]")) return;
  const alvo = e.target;
  const aEscrever =
    !daVista && alvo.matches?.("input:not([type=checkbox]):not([type=range]), textarea, select");
  const c = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const d = doc();
  const faz = (fn) => {
    e.preventDefault();
    tenta(fn)();
  };
  if (e.key === "F5") return faz(() => (e.ctrlKey ? null : jogar(null)));
  if (e.key === "F6") return faz(() => d && jogar(d.ficheiro));
  if (e.key === "F8") return faz(parar);
  if (c && k === "s")
    return faz(async () => {
      if (e.shiftKey) {
        await guardarTudo();
        avisar("Tudo guardado");
      } else if (await guardar()) avisar("Guardado");
    });
  if (c && (k === "p" || (e.shiftKey && k === "f")) && !E.corre) return faz(procurarTudo);
  if (c && k === "w") return faz(() => E.aba && fecharAba(E.aba));
  if (aEscrever || E.corre) return;
  // enquanto se editam poses, desfazer, Espaço e Esc atuam sobre as poses
  if (E.poses.aberto) {
    if (c && (k === "z" || k === "y"))
      return faz(() => E.poses.andarNosPassos(k === "y" || e.shiftKey ? 1 : -1));
    if (!c && !e.altKey && k === "escape") return faz(() => E.poses.pararOuFechar());
    if (!c && !e.altKey && k === " " && !e.target.closest("button"))
      return faz(() => E.poses.tocarOuPausar());
  }
  if (c && k === "z") return faz(() => historia(e.shiftKey ? "refazer" : "desfazer"));
  if (c && k === "y") return faz(() => historia("refazer"));
  if (!d) return;
  if (c) {
    const m = {
      d: duplicar,
      c: acoes.copiar,
      v: acoes.colar,
      a: () => acoes.juntarNo(),
      x: () => {
        acoes.copiar();
        d.apagar();
        dizer("escolha");
      },
    }[k];
    if (m) faz(m);
    return;
  }
  if (e.altKey && /^Digit[1-4]$/.test(e.code) && d)
    return faz(() => verComo({ modo: MODOS[e.code.at(-1) - 1][0] }));
  if (e.altKey) return;
  if (teclaDePintar(k)) return e.preventDefault();
  if (ui.barra3d.classList.contains("em2d") && /^([qwertgi137]|end)$/.test(k)) return; // teclas do 3D
  const m = {
    q: () => ferramenta("escolher"),
    w: () => ferramenta("mover"),
    e: () => ferramenta("rodar"),
    r: () => ferramenta("escalar"),
    f: () =>
      E.geradoSel && !d.escolhidos.length
        ? E.vista?.focarGerado(E.geradoSel.paiId, E.geradoSel.caminho)
        : E.vista?.focar(d.escolhidos.at(-1) ?? null),
    t: () => ui.bLocal.click(),
    y: () => ui.bIman.click(),
    g: () => ui.bGrelha.click(),
    i: () => acoes.isolar(),
    delete: () => {
      d.apagar();
      dizer("escolha");
    },
    end: acoes.pousar,
    escape: () => acoes.escolher([]),
    f2: () => d.escolhido && ui.cena.mudarNome(d.escolhido._id),
    1: () => E.vista?.lado("z"),
    3: () => E.vista?.lado("x"),
    7: () => E.vista?.lado("y"),
  }[k];
  if (m) faz(m);
}
addEventListener("keydown", (e) => atalho(e));
addEventListener("beforeunload", (e) => {
  if (E.abas.some((a) => a.sujo)) e.preventDefault();
});

// ---------- a janela ----------
function menusDeTopo() {
  const jogo = E.p.tipo === "jogo";
  const cena = () => !doc();
  const M = {
    Projeto: () => [
      { texto: "Outros projetos", icone: "pasta", fn: sair },
      { texto: "Definições", icone: "definicoes", fn: D.definicoes },
      { texto: "Ícone, janela e permissões", icone: "app", fn: definicoesDaApp },
      { texto: "Mostrar no Explorador", icone: "pasta", fn: () => api("mostrar", { id: E.p.id }) },
      jogo && "-",
      jogo && {
        texto: "Medir e diagnosticar",
        icone: "medir",
        fn: () => E.medir.abrir("desempenho"),
      },
      jogo && { texto: "Mapa de teclas", icone: "tecla", fn: FG.mapaDeTeclas },
      jogo && { texto: "Traduções", icone: "texto", fn: FG.traducoes },
      jogo && { texto: "Renomear símbolo", icone: "procurar", fn: FG.renomearSimbolo },
      jogo && { texto: "Ajuda dos nós", icone: "ajuda", fn: FG.ajudaNos },
      jogo && { texto: "Verificar cenas", icone: "visto", fn: () => E.medir.abrir("verificar") },
      { texto: "Resumo / Ensaios da IA", icone: "visto", fn: () => E.ia.abrir("ensaios") },
      E.p.tipo !== "app" && "-",
      ...menuDoMotor(mudarOMotor),
      jogo &&
        !E.tipos?.tipos.Habitat && {
          texto: "Juntar animais e plantas (VIDA)",
          icone: "dispersao",
          dica: "Junta o nó Habitat ao projeto",
          fn: async () => {
            await guardarTudo();
            avisar(await api("vida", { id: E.p.id }));
            await abrirProjeto(E.p.id);
          },
        },
      "-",
      { texto: "Exportar", icone: "exportar", fn: () => exportar(guardarTudo) },
    ],
    ...(jogo
      ? {
          Cena: () => [
            {
              texto: "Nova cena de Personagem…",
              icone: "personagem",
              dica: "Cria uma cena reutilizável com Personagem, Modelo, Animador e Árvore de Animação",
              fn: novaCenaDePersonagem,
            },
            {
              texto: "Nova cena herdada…",
              icone: "cena",
              dica: "Cria uma cena filha que herda de outra cena (estilo Godot)",
              fn: novaCenaHerdada,
            },
            "-",
            {
              texto: "Guardar cena",
              icone: "guardar",
              tecla: "Ctrl+S",
              desligado: cena(),
              fn: () => guardar(),
            },
          ],
        }
      : {}),
    Editar: () => [
      {
        texto: "Desfazer",
        icone: "repor",
        tecla: "Ctrl+Z",
        desligado: !doc()?.passo,
        fn: () => historia("desfazer"),
      },
      {
        texto: "Refazer",
        icone: "refazer",
        tecla: "Ctrl+Y",
        desligado: !doc() || doc().passo >= doc().historia.length,
        fn: () => historia("refazer"),
      },
      "-",
      {
        texto: "Guardar",
        icone: "guardar",
        tecla: "Ctrl+S",
        desligado: !E.aba,
        fn: () => guardar(),
      },
      {
        texto: "Procurar em tudo",
        icone: "procurar",
        tecla: "Ctrl+Shift+F",
        dica: "Nós, ficheiros e texto",
        fn: procurarTudo,
      },
      {
        texto: "Substituir em tudo",
        icone: "procurar",
        dica: "Na mesma janela da procura",
        fn: procurarTudo,
      },
      {
        texto: "Desfazer a substituição",
        icone: "repor",
        desligado: !haParaDesfazer(),
        fn: desfazerSubstituicao,
      },
      { texto: "Guardar tudo", icone: "guardar", tecla: "Ctrl+Shift+S", fn: guardarTudo },
    ],
    ...(jogo
      ? {
          Luz: () => [
            {
              texto: "Assar luz indireta",
              icone: "sol",
              dica: "Calcula a luz que ressalta, para o jogo a usar sem custo",
              desligado: cena(),
              fn: D.assarLuz,
            },
            {
              texto: "Imagem com ray tracing",
              icone: "imagem",
              desligado: cena(),
              fn: async () => {
                const f = await D.imagemFinal();
                if (f) abrir(f);
              },
            },
          ],
        }
      : {}),
    Ajuda: () => [
      {
        texto: "Como usar a Oficina",
        icone: "guiao",
        fn: () => D.documento("oficina", "Como usar a Oficina"),
      },
      E.p.tipo !== "app" && {
        texto: "Guia do motor",
        icone: "guiao",
        fn: () => D.documento("guia", "Guia do motor"),
      },
      {
        texto: "Guia do AppBuilder",
        icone: "guiao",
        fn: () => D.documento("appbuilder", "Guia do AppBuilder"),
      },
    ],
  };
  return Object.entries(M).map(([n, f]) => botao(n, (e) => menuDe(e.currentTarget, f())));
}
/** Cria uma cena de Personagem reutilizável (Personagem + Modelo + Animador + ArvoreDeAnimacao). */
const novaCenaDePersonagem = tenta(async () => {
  const modelos = E.ficheiros
    .filter((f) => !f.pasta && /\.(glb|gltf)$/i.test(f.caminho))
    .map((f) => f.caminho);
  const r = await perguntar(
    "Nova cena de Personagem",
    [
      { nome: "nome", rotulo: "Nome", valor: "Jogador", obrigatorio: true },
      ...(modelos.length
        ? [
            {
              nome: "ficheiro",
              rotulo: "Modelo 3D (.glb)",
              tipo: "lista",
              valor: "",
              opcoes: [{ valor: "", texto: "(escolher depois)" }, ...modelos],
            },
          ]
        : []),
    ],
    { botao: "Criar cena" },
  );
  if (!r) return;
  const limpo =
    r.nome
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[^a-z0-9_-]/g, "") || "personagem";
  const caminho = nomeNovo("cenas/" + limpo, ".cena.json");
  const modeloProps = r.ficheiro ? { ficheiro: r.ficheiro } : undefined;
  const cena = {
    versao: 1,
    raiz: {
      tipo: "Personagem",
      nome: r.nome.trim(),
      props: { animacoes: false },
      filhos: [
        { tipo: "Modelo", nome: "Modelo", ...(modeloProps ? { props: modeloProps } : {}) },
        { tipo: "Animador", nome: "Animador" },
        { tipo: "ArvoreDeAnimacao", nome: "ArvoreDeAnimacao", props: { modelo: "../Modelo" } },
      ],
    },
  };
  await api("gravar", { id: E.p.id, caminho, texto: JSON.stringify(cena, null, 2) + "\n" });
  await lerFicheiros();
  await abrir(caminho);
  avisar(`Cena de personagem criada: ${caminho}`);
});

/** Cria uma cena herdada de outra cena (herança estilo Godot). */
const novaCenaHerdada = tenta(async () => {
  const cenas = E.ficheiros.filter((f) => f.caminho.endsWith(".cena.json")).map((f) => f.caminho);
  if (!cenas.length) throw new Error("ainda não há nenhuma cena para herdar");
  const basePadrao = doc()?.ficheiro && cenas.includes(doc().ficheiro) ? doc().ficheiro : cenas[0];
  const r = await perguntar(
    "Nova cena herdada",
    [
      {
        nome: "base",
        rotulo: "Herdar de",
        tipo: "lista",
        valor: basePadrao,
        opcoes: cenas,
      },
      {
        nome: "nome",
        rotulo: "Nome da nova cena",
        valor: nomeDe(basePadrao).replace(".cena.json", "") + "_variante",
        obrigatorio: true,
      },
    ],
    { botao: "Criar herdada" },
  );
  if (!r) return;
  const limpo =
    r.nome
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[^a-z0-9_-]/g, "") || "herdada";
  const caminho = nomeNovo("cenas/" + limpo, ".cena.json");
  const nomeNo = r.nome.trim();
  const cena = {
    versao: 1,
    raiz: {
      cena: r.base,
      nome: nomeNo[0].toUpperCase() + nomeNo.slice(1),
    },
  };
  await api("gravar", { id: E.p.id, caminho, texto: JSON.stringify(cena, null, 2) + "\n" });
  await lerFicheiros();
  await abrir(caminho);
  avisar(`Cena herdada de ${nomeDe(r.base)} criada: ${caminho}`);
});

/** Guarda tudo, muda o motor e volta a abrir o projeto. @param {() => Promise<any>} mudar */
async function mudarOMotor(mudar) {
  await guardarTudo();
  const feito = await mudar();
  await abrirProjeto(E.p.id);
  return feito;
}
async function sair() {
  for (const a of [...E.abas]) if (a.sujo && !(await fecharAba(a))) return;
  parar();
  ui.larga?.("o projeto fechou");
  await ui.fora?.largar();
  if (ui.vistaEl.tagName === "IFRAME") {
    const f = ui.vistaEl;
    ui.vistaEl = el("div");
    await largarQuadro(f);
  }
  await aFechar;
  E.p = null;
  E.vista = null;
  E.abas = [];
  E.aba = null;
  ui = null;
  location.hash = "";
  await ecraProjetos(app, abrirProjeto);
}

function painelSaida() {
  const linhas = el("div.rolar", { tabindex: 0, role: "log", "aria-label": "Saída" });
  const conta = el("span.conta", { hidden: true });
  const caixa = el("section.fundo", {
    "aria-label": "Saída",
    style: { height: lembrar.ler("saida", 130) + "px" },
  });
  let erros = 0;
  let ultima = null;
  let fechado = lembrar.ler("saidaFechada", false);
  const por = () => {
    linhas.hidden = fechado;
    caixa.style.height = fechado ? "38px" : lembrar.ler("saida", 130) + "px";
    b.setAttribute("aria-expanded", String(!fechado));
  };
  const b = botao(
    "Saída",
    () => {
      fechado = !fechado;
      lembrar.por("saidaFechada", fechado);
      por();
    },
    { icone: "seta" },
  );
  caixa.append(
    el(
      "div.cabeca",
      b,
      conta,
      el("span.cresce"),
      botao("Limpar", () => {
        linhas.replaceChildren();
        erros = 0;
        ultima = null;
        conta.hidden = true;
      }),
    ),
    linhas,
  );
  por();
  E._saida = (tipo, texto, sitio = null) => {
    if (ultima?.t === texto && ultima.tipo === tipo) {
      ultima.n++;
      ultima.e.textContent = `${texto}  (${ultima.n} vezes)`;
    } else {
      const fim = linhas.scrollTop + linhas.clientHeight > linhas.scrollHeight - 30;
      const e = el("div.linha-saida", { class: tipo }, texto);
      const onde = String(texto).match(/\/p\/[0-9a-f]{10}\/([^?:\s)]+)[^:\s)]*:(\d+)/);
      if (sitio)
        e.append(
          " ",
          botao(`${sitio.caminho}:${sitio.linha}`, () => {
            parar();
            abrir(sitio.caminho, sitio.linha);
          }),
        );
      else if (onde && !onde[1].startsWith("motor/"))
        e.append(
          " ",
          botao(`${decodeURIComponent(onde[1])}:${onde[2]}`, () => {
            parar();
            abrir(decodeURIComponent(onde[1]), +onde[2]);
          }),
        );
      linhas.append(e);
      if (linhas.children.length > 800) linhas.firstChild.remove();
      ultima = { t: texto, tipo, n: 1, e };
      if (fim) linhas.scrollTop = linhas.scrollHeight;
    }
    if (tipo === "erro") {
      conta.textContent = ++erros;
      conta.hidden = false;
      conta.title = erros + " erros";
      if (fechado && erros === 1) b.click();
    }
  };
  return {
    el: caixa,
    puxa: puxador(
      "h",
      () => caixa.offsetHeight,
      (h, d) => {
        const n = Math.max(70, Math.min(innerHeight - 300, h - d));
        lembrar.por("saida", n);
        fechado = false;
        por();
      },
    ),
  };
}
quando("saida", (t, x, o) => E._saida?.(t, x, o));

/** Uma folha por cima da vista enquanto se arrasta do painel Ficheiros: o browser não deixa largar noutra origem. */
function camadaDeLargar() {
  const c = el("div.camada", { hidden: true });
  c.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  });
  c.addEventListener(
    "drop",
    tenta(async (e) => {
      e.preventDefault();
      const f = e.dataTransfer.getData("application/x-oficina");
      const r = c.getBoundingClientRect();
      const ponto = await E.vista?.sitioEm(e.clientX - r.left, e.clientY - r.top);
      if (f) await acoes.largar(f, ponto ?? null, null);
    }),
  );
  return c;
}
addEventListener("dragstart", (e) => {
  if (ui && e.dataTransfer?.types.includes("application/x-oficina"))
    setTimeout(() => {
      ui.camada.hidden = E.aba?.tipo !== "cena";
    });
});
for (const t of ["dragend", "drop"])
  addEventListener(t, () => {
    if (ui)
      setTimeout(() => {
        ui.camada.hidden = true;
      });
  });

const abrirProjeto = tenta(async (id) => {
  const p = await api("projeto", { id });
  // o projeto de antes: a vista e o jogo dele param já
  if (ui) {
    parar();
    ui.larga?.("o projeto fechou");
    if (ui.vistaEl.tagName === "IFRAME") {
      const f = ui.vistaEl;
      ui.vistaEl = el("div");
      await largarQuadro(f);
    }
    await aFechar;
  }
  perdidas = false;
  Object.assign(E, {
    p,
    ficheiros: p.ficheiros,
    abas: [],
    aba: null,
    vista: null,
    tipos: null,
    principal: null,
    fisicaReal: false,
    isolados: null,
    geradoSel: null,
    orcamento: { triangulos: 300000, chamadas: 150, memoriaMb: 256, msCpu: 16.6 },
  });
  E.gerados.clear();
  E.medir.limpar();
  E.guioes.clear();
  E.raizes.clear();
  fila = Promise.resolve();
  location.hash = id;
  document.title = p.nome + ", Oficina";
  const jogo = p.tipo === "jogo";
  if (jogo) {
    const { j } = await D.lerJson("projeto.json");
    E.principal = j.cenaPrincipal;
    E.fisicaReal = (j.fisica ?? "jogo") !== "jogo";
    if (j.orcamento) E.orcamento = { ...E.orcamento, ...j.orcamento };
  }
  ui = { ferramentas: {} };
  const alterna = (ic, dica, fn, ini = false) => {
    const b = botao(
      "",
      () => {
        const v = b.getAttribute("aria-pressed") !== "true";
        b.setAttribute("aria-pressed", String(v));
        tenta(fn)(v);
      },
      { icone: ic, dica, premido: ini },
    );
    return b;
  };
  for (const [f, ic, d] of [
    ["escolher", "escolher", "Escolher (Q)"],
    ["mover", "mover", "Mover (W)"],
    ["rodar", "rodar", "Rodar (E)"],
    ["escalar", "escalar", "Escalar (R)"],
  ])
    ui.ferramentas[f] = botao("", () => ferramenta(f), {
      icone: ic,
      dica: d,
      premido: f === "mover",
    });
  ui.bLocal = alterna("mundo", "Usar os eixos do próprio nó (T)", (v) => E.vista?.espaco(v));
  ui.bIman = alterna(
    "iman",
    "Encaixar em passos (Y). Ctrl troca enquanto arrastas",
    (v) => {
      E.encaixe = v;
      E.vista?.encaixar(v, {});
    },
    !!E.encaixe,
  );
  ui.bGrelha = alterna("grelha", "Grelha (G)", (v) => E.vista?.mostrar({ grelha: v }), true);
  ui.bCamara = alterna("camara", "Ver pela câmara da cena", (v) => {
    const d = doc();
    const eCamara = (k) => {
      const t = infoDe(k ?? {}).tipo;
      return t === "Camara" || t === "Camara2D";
    };
    const n =
      d &&
      (eCamara(d.escolhido)
        ? d.escolhido
        : (function ver(k) {
            if (eCamara(k)) return k;
            for (const f of k.filhos ?? []) {
              const r = ver(f);
              if (r) return r;
            }
            return null;
          })(d.raiz));
    if (v && !n) {
      ui.bCamara.setAttribute("aria-pressed", "false");
      throw new Error("esta cena não tem nenhuma câmara");
    }
    E.vista?.pelaCamara(v ? n._id : null);
  });
  const vistaMenu = botao("Vista", (e) =>
    menuDe(
      e.currentTarget,
      [
        ["Frente", "z", "1"],
        ["Direita", "x", "3"],
        ["Cima", "y", "7"],
        ["Trás", "-z"],
        ["Esquerda", "-x"],
        ["Baixo", "-y"],
      ]
        .map(([t, k, tecla]) => ({ texto: t, tecla, fn: () => E.vista?.lado(k) }))
        .concat([
          "-",
          { texto: "Perspetiva", fn: () => E.vista?.perspetiva() },
          { texto: "Focar tudo", tecla: "F", fn: () => E.vista?.focar(null) },
          {
            texto: E.isolados ? "Mostrar tudo" : "Isolar o que está escolhido",
            icone: "isolar",
            tecla: "I",
            fn: tenta(() => acoes.isolar()),
          },
          {
            texto: "Passos do encaixe",
            icone: "iman",
            fn: async () => {
              const r = await perguntar("Passos do encaixe", [
                { nome: "mover", rotulo: "Mover (m)", tipo: "numero", valor: 0.5 },
                { nome: "rodar", rotulo: "Rodar (°)", tipo: "numero", valor: 15 },
                { nome: "escalar", rotulo: "Escalar", tipo: "numero", valor: 0.1 },
              ]);
              if (r) {
                E.encaixe = true;
                ui.bIman.setAttribute("aria-pressed", "true");
                E.vista?.encaixar(true, r);
              }
            },
          },
          {
            texto: "Esconder os ícones das luzes e câmaras",
            fn: () => E.vista?.mostrar({ marcas: false }),
          },
          { texto: "Mostrar os ícones", fn: () => E.vista?.mostrar({ marcas: true }) },
        ]),
    ),
  );
  ui.modos = Object.fromEntries(
    MODOS.map(([k, t, d], i) => [
      k,
      botao(
        "",
        tenta(() => verComo({ modo: k })),
        { icone: k, dica: `${t}: ${d} (Alt+${i + 1})`, premido: k === "completo" },
      ),
    ]),
  );
  ui.bPartes = botao("Mostrar", (e) => {
    const { modo, sem } = lembrar.ler("vista." + E.p.id, { modo: "completo", sem: [] });
    menuDe(
      e.currentTarget,
      PARTES_DA_VISTA.map(([k, texto]) => ({
        texto,
        marcado: !sem.includes(k) && (modo === "completo" || EM_TODOS_OS_MODOS.includes(k)),
        desligado: modo !== "completo" && !EM_TODOS_OS_MODOS.includes(k),
        dica: modo !== "completo" && !EM_TODOS_OS_MODOS.includes(k) ? "Só no modo Completo" : "",
        fn: () => verComo({ sem: sem.includes(k) ? sem.filter((x) => x !== k) : [...sem, k] }),
      })),
    );
  });
  ui.bIsolar = botao(
    "",
    tenta(() => acoes.isolar()),
    { icone: "isolar", dica: "Isolar: ver só o que está escolhido (I)", premido: false },
  );
  ui.isolado = el("span.isolado", { hidden: true, role: "status" });
  ui.aGerar = el("span.gerar-aviso", { hidden: true, role: "status" }, "A gerar…");
  ui.aparelho = el(
    "select.campo",
    {
      "aria-label": "Aparelho",
      style: { width: "180px" },
      onchange: tenta(() => E.vista?.aparelho({ qual: ui.aparelho.value })),
    },
    [
      ["pc", "PC"],
      ["deitado", "Telemóvel deitado"],
      ["alto", "Telemóvel ao alto"],
      ["tablet", "Tablet"],
    ].map(([value, t]) => el("option", { value }, t)),
  );
  ui.bTodos = alterna(
    "aparelhos",
    "Ver os quatro tamanhos ao mesmo tempo. Carrega num para o editar",
    (v) => E.vista?.aparelho({ todos: v }),
  );
  ui.zoom = el("span.fraco.zoom");
  ui.barra3d = el(
    "div.barra",
    { hidden: true },
    el("span.so3d", Object.values(ui.ferramentas), el("span.risca"), ui.bLocal),
    el(
      "span.so2d",
      ui.aparelho,
      ui.bTodos,
      ui.zoom,
      botao("Ajustar", () => E.vista?.focar(null), {
        icone: "ajustar",
        dica: "Ver a moldura toda (F, sem nada escolhido)",
      }),
      el("span.risca"),
    ),
    ui.bIman,
    el(
      "span.so3d",
      ui.bGrelha,
      botao("", () => acoes.pousar(), {
        icone: "pousar",
        dica: "Pousar no que está em baixo (End)",
      }),
      el("span.risca"),
      vistaMenu,
      ui.bCamara,
      ui.bIsolar,
      el("span.risca"),
      el("span.modos", { role: "group", "aria-label": "Modo de vista" }, Object.values(ui.modos)),
      ui.bPartes,
      ui.isolado,
      ui.aGerar,
    ),
    E.linha.nota,
    E.movimentos.nota,
    E.estados.nota,
    E.poses.nota,
  );
  ui.vistaEl = el("div");
  ui.semVista = el("div.vazio.sem-vista", { hidden: true, role: "status" });
  ui.outro = el("div", { style: { position: "absolute", inset: "0", background: "var(--fundo)" } });
  ui.camada = camadaDeLargar();
  ui.palco = el("div.palco", ui.vistaEl, ui.semVista, ui.camada, ui.outro);
  ui.abas = el("div.abas", { role: "tablist", "aria-label": "Abertos" });
  ui.faixa = el("div");
  ui.numeros = el("button.numeros-bt", {
    type: "button",
    title: "Abrir Medir e diagnosticar",
    onclick: () => E.medir.alternar(),
  });
  ui.guardado = el("span");
  const s = painelSaida();
  const fich = painelFicheiros(acoes);
  const centro = el(
    "div.coluna",
    ui.abas,
    ui.barra3d,
    ui.faixa,
    ui.palco,
    E.linha.puxa,
    E.linha.el,
    E.movimentos.puxa,
    E.movimentos.el,
    E.estados.puxa,
    E.estados.el,
    E.poses.puxa,
    E.poses.el,
    E.medir.puxa,
    E.medir.el,
    E.ia.puxa,
    E.ia.el,
    s.puxa,
    s.el,
  );
  const esq = el("div.coluna");
  if (jogo) {
    ui.cena = painelCena(acoes);
    ui.cena.el.style.flex = lembrar.ler("cena", 55) + " 1 0";
    fich.el.style.flex = 100 - lembrar.ler("cena", 55) + " 1 0";
    esq.append(
      ui.cena.el,
      puxador(
        "h",
        () => ui.cena.el.offsetHeight,
        (h, d) => {
          const t = esq.offsetHeight;
          const c = Math.max(15, Math.min(85, ((h + d) / t) * 100));
          lembrar.por("cena", c);
          ui.cena.el.style.flex = c + " 1 0";
          fich.el.style.flex = 100 - c + " 1 0";
        },
      ),
    );
  }
  esq.append(fich.el);
  const lado = (nome, ini, sinal) =>
    puxador(
      "v",
      () => lembrar.ler(nome, ini),
      (w, d) => {
        const n = Math.max(200, Math.min(560, w + d * sinal));
        lembrar.por(nome, n);
        ui.corpo.style.setProperty("--" + nome, n + "px");
      },
    );
  ui.corpo = el(
    "div.corpo",
    { style: { "--esq": lembrar.ler("esq", 270) + "px", "--dir": lembrar.ler("dir", 320) + "px" } },
    esq,
    lado("esq", 270, 1),
    centro,
    ...(jogo ? [lado("dir", 320, -1), el("div.coluna", painelInspetor(acoes).el)] : []),
  );
  ui.bParar = botao("", parar, { icone: "parar", dica: "Parar (F8)", desligado: true });
  ui.fora = foraDoEditor({
    guardarTudo,
    jogar,
    parar: async () => {
      const c = E.corre;
      parar();
      await aFechar;
      return !!c;
    },
  });
  app.replaceChildren(
    el(
      "div.oficina",
      el(
        "header.topo",
        el("span.nome", { title: p.pasta }, p.nome),
        menusDeTopo(),
        el("div.meio"),
        botao(p.tipo === "app" ? "Correr" : "Jogar", () => jogar(null), {
          icone: "jogar",
          classe: "forte",
          dica: "F5",
        }),
        jogo &&
          botao(
            "Esta cena",
            () => (doc() ? jogar(doc().ficheiro) : avisar("Abre primeiro uma cena")),
            { icone: "jogarcena", dica: "Jogar só a cena aberta (F6)" },
          ),
        ui.bParar,
        botao("Ensaios IA", () => E.ia.alternar("ensaios"), {
          icone: "visto",
          dica: "Resumo das notas da IA, checkpoints e ensaios/*.json num clique",
        }),
        ui.fora.els,
        botao(
          "Exportar",
          tenta(() => exportar(guardarTudo)),
          { icone: "exportar", classe: "cheio" },
        ),
      ),
      ui.corpo,
      el("footer.estado", ui.guardado, el("span.cresce"), ui.numeros),
    ),
  );
  if (jogo) {
    ui.vistaEl.remove();
    abrirVista();
  }
  for (const n of ["doc", "aba"]) dizer(n);
  irPara(null);
  const sessao = lembrar.ler("sessao." + id, null);
  const abas = (sessao?.abas ?? []).filter(existe);
  if (abas.length) {
    for (const a of abas) await abrir(a);
    const a = E.abas.find((b) => b.caminho === sessao.aba);
    if (a) irPara(a);
  } else await abrir(jogo ? E.principal : existe("jogo.js") ? "jogo.js" : "index.html");
  const sobreOMotor = avisoAoAbrir();
  if (sobreOMotor) saida("aviso", sobreOMotor);
  if (p.portaMudou) saida("aviso", p.portaMudou);
  await oferecerCopias(reporCopia);
});

quando("abas", () => {
  if (!ui) return;
  ui.abas.replaceChildren(
    ...E.abas.map((a) => {
      const b = el(
        "div.aba",
        {
          role: "tab",
          tabindex: 0,
          "aria-selected": String(a === E.aba),
          title: a.caminho,
          onclick: () => a !== E.aba && irPara(a),
          onauxclick: (e) => {
            if (e.button === 1) tenta(fecharAba)(a);
          },
          onkeydown: (e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              irPara(a);
            }
          },
        },
        icone(iconeDoFicheiro(a.caminho)),
        nomeDe(a.caminho).replace(".cena.json", ""),
        a.sujo && el("span.suja", { title: "Por guardar" }),
        el(
          "button.bt.so.fechar",
          {
            type: "button",
            style: { "min-width": 0, "min-height": 0, padding: 0 },
            "aria-label": "Fechar " + nomeDe(a.caminho),
            onclick: (e) => {
              e.stopPropagation();
              tenta(fecharAba)(a);
            },
          },
          icone("fechar"),
        ),
      );
      return b;
    }),
  );
  const s = E.abas.filter((a) => a.sujo).length;
  const a = E.aba;
  ui.guardado.textContent = s
    ? s === 1
      ? "1 ficheiro por guardar"
      : `${s} ficheiros por guardar`
    : "Tudo guardado";
  ui.faixa.replaceChildren(
    ...(a?.mudouFora
      ? [
          el(
            "div.faixa",
            el("span.cresce", "Este ficheiro mudou no disco enquanto o editavas."),
            botao(
              "Usar o do disco",
              tenta(() => recarregarAba(a)),
              { classe: "cheio" },
            ),
            botao(
              "Ficar com o meu",
              tenta(async () => {
                await guardar(a, true);
              }),
              { classe: "cheio" },
            ),
          ),
        ]
      : []),
  );
});

window.__oficina = {
  E,
  acoes,
  contextoDe,
  jogar,
  parar,
  guardar,
  guardarTudo,
  montar,
  abrirProjeto,
  procurarTudo,
  desfazerSubstituicao,
  espera: async () => {
    await gravarEsculturas();
    await fila;
  },
};
const id = location.hash.slice(1);
if (/^[0-9a-f]{10}$/.test(id)) await abrirProjeto(id);
if (!E.p) await ecraProjetos(app, abrirProjeto);
