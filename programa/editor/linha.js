// A linha do tempo do nó Animador, por baixo da vista 3D. As animações ficam na cena, na propriedade «animacoes».
// Ver um instante não muda a cena: a vista guarda o que lá estava e repõe-no quando se carrega em Parar.
import {
  ICONE_DE_TIPO,
  avisar,
  botao,
  dialogo,
  el,
  icone,
  lembrar,
  menuDe,
  nomeDe,
  perguntar,
  puxador,
  tenta,
} from "./base.js";
import { E, dizer, doc, infoDe, quando, valorDe } from "./estado.js";
import { repeticoesDe } from "./estados-modelo.js";
import { campoDe, escolherNo, legivel } from "./inspetor.js";

const clone = (v) => structuredClone(v);
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const PERTO = 0.0005;
const arred = (v) => +Math.max(0, v).toFixed(3);
const CURVAS = [
  ["linear", "Linear"],
  ["suave", "Suave"],
  ["entrar", "Começa devagar"],
  ["sair", "Acaba devagar"],
  ["continua", "Contínua, sem parar"],
  ["mola", "Mola"],
  ["ressalto", "Ressalto"],
  ["salto", "Salto, muda de repente"],
  ["bezier", "À medida"],
];
const CICLOS = [
  ["nao", "Uma vez"],
  ["repete", "Repete"],
  ["vaivem", "Vai e vem"],
];
const ANIMAVEL = new Set([
  "numero",
  "inteiro",
  "vetor",
  "cor",
  "sim",
  "opcao",
  "texto",
  "recurso",
  "formas",
]);
/** Os nós que têm animações com nome para uma pista tocar. */
const COM_CLIPS = new Set(["Modelo", "SpriteAnimado2D"]);
const tipoDe = (p) => p.tipo ?? "prop";
const deDuracao = (a) => Math.max(a.duracao, ...a.pistas.flatMap((p) => p.chaves.map((k) => k.t)));

export function painelLinha(acoes) {
  // id: o Animador. t: o instante. ve: a cena está a mostrar esse instante. valores e falta: por pista, ditos pela vista
  const L = {
    id: null,
    nome: null,
    t: 0,
    ve: false,
    toca: false,
    grava: false,
    valores: [],
    falta: [],
    sel: [],
    px: null,
    passo: lembrar.ler("linhaPasso", 0.05),
    copia: null,
    mexidos: new Map(),
  };
  const curvas = new Map(); // curva → pontos
  let area;
  let regua;
  let agulha;
  let faixas;
  let lista;
  let lado;
  let campoT;
  let bTocar;
  let bGravar;
  let aArrastar = null;
  const nota = el("span.isolado", { hidden: true, role: "status" }); // na barra da vista, que é para onde se está a olhar

  // ---------- os dados ----------
  const noDe = () => (L.id === null ? null : (doc()?.no(L.id) ?? null));
  const todas = (n = noDe()) => (n ? (n.props?.animacoes ?? infoDe(n).props.animacoes ?? {}) : {});
  const anim = () => todas()[L.nome] ?? null;
  /** fn(animação, todas): muda uma cópia, num passo que se pode desfazer. */
  function mudar(titulo, fn, junta = null) {
    const d = doc();
    const n = noDe();
    if (!n) return;
    const t = clone(todas(n));
    if (fn(t[L.nome], t) === false) return;
    d.mudar(
      titulo,
      () => {
        const m = d.no(L.id);
        m.props = { ...m.props, animacoes: t };
        if (!Object.keys(t).length && !m.cena) delete m.props.animacoes;
      },
      junta && `linha${L.id}${junta}`,
    );
  }
  const alvoDe = (p) => doc()?.seguir(L.id, p.no) ?? null;
  /** O que se sabe da propriedade de uma pista. Dentro de outra cena só se sabe pelo valor. */
  function esquemaDa(p) {
    const n = alvoDe(p);
    const i = n && infoDe(n);
    const e = p.prop?.startsWith("guiao:") ? i?.G?.props?.[p.prop.slice(6)] : i?.T?.props[p.prop];
    if (e) return e;
    const v = p.chaves[0]?.v ?? 0;
    return Array.isArray(v)
      ? { tipo: "vetor", valor: v }
      : typeof v === "number"
        ? { tipo: "numero", valor: 0 }
        : typeof v === "boolean"
          ? { tipo: "sim", valor: v }
          : /^#[0-9a-f]{6}$/i.test(v)
            ? { tipo: "cor", valor: v }
            : { tipo: "texto", valor: "" };
  }
  const daCena = (n, prop) => {
    const i = infoDe(n);
    return prop.startsWith("guiao:")
      ? (n.guiao?.props?.[prop.slice(6)] ?? i.guiaoProps[prop.slice(6)])
      : valorDe(n, prop);
  };
  const pistaDe = (a, id, prop) =>
    a.pistas.findIndex((p) => tipoDe(p) === "prop" && p.prop === prop && alvoDe(p)?._id === id);
  const nomeDaPista = (p) => {
    const q = p.prop?.replace("guiao:", "");
    const e = tipoDe(p) === "prop" ? esquemaDa(p) : null;
    return {
      no: p.no === "." ? noDe()?.nome : (alvoDe(p)?.nome ?? nomeDe(p.no)),
      que:
        tipoDe(p) === "clip"
          ? "animação"
          : tipoDe(p) === "chamar"
            ? "métodos"
            : (e.rotulo ?? legivel(q)).toLowerCase(),
    };
  };
  const porEm = (p, t, dados) => {
    const i = p.chaves.findIndex((k) => Math.abs(k.t - t) < PERTO);
    if (i >= 0) p.chaves[i] = { ...p.chaves[i], ...dados };
    else p.chaves.push({ t, ...dados });
    p.chaves.sort((x, y) => x.t - y.t);
  };
  const temSel = (i, t) => L.sel.some((s) => s.i === i && Math.abs(s.t - t) < PERTO);
  const escolhidas = (a = anim()) =>
    a
      ? L.sel
          .map((s) => ({
            ...s,
            p: a.pistas[s.i],
            k: a.pistas[s.i]?.chaves.find((k) => Math.abs(k.t - s.t) < PERTO),
          }))
          .filter((s) => s.k)
      : [];

  // ---------- ver ----------
  const receber = (r) => {
    L.valores = r?.valores ?? [];
    L.falta = r?.falta ?? [];
  };
  let aPedir = false;
  let pedido = null;
  /** Mostra a cena no instante t. Com muitos pedidos seguidos só conta o último. */
  async function ver(t = L.t) {
    if (!anim() || !E.vista) return;
    L.t = arred(t);
    L.ve = true;
    L.toca = false;
    L.mexidos.clear();
    pedido = L.t;
    mover();
    if (aPedir) return;
    aPedir = true;
    try {
      while (pedido !== null) {
        await acoes.fila();
        if (pedido === null || !L.ve || !E.vista) break;
        const q = pedido;
        pedido = null;
        receber(await E.vista.instante(L.id, L.nome, q));
      }
    } catch (e) {
      if (!e.desistiu) throw e;
    } finally {
      aPedir = false;
    }
    mover();
    dizer("aovivo");
  }
  /** A cena volta ao que é. */
  function parar(aoPrincipio = true) {
    pedido = null;
    if (L.ve) E.vista?.instante();
    Object.assign(L, { ve: false, toca: false, grava: false });
    L.mexidos.clear();
    receber(null);
    if (aoPrincipio) L.t = 0;
    mover();
    dizer("aovivo");
  }
  function tocar() {
    if (!anim() || !E.vista) return;
    if (L.toca) return void ver(L.t);
    L.toca = L.ve = true;
    L.grava = false;
    mover();
    acoes.fila().then(() => {
      if (L.toca) E.vista?.tocarLinha(L.id, L.nome, L.t);
    });
  }
  /** A vista a dizer onde vai. */
  function instante(r, aTocar) {
    if (!L.toca) return;
    if (!r) return parar();
    L.t = arred(r.t);
    receber(r);
    L.toca = aTocar;
    mover();
    if (!aTocar) dizer("aovivo");
  }

  // ---------- pôr chaves ----------
  /** Põe chaves no instante atual: [{ id, prop, v }]. A gravar, uma pista nova que começa a meio leva também o valor da cena no princípio. */
  function chave(l) {
    const d = doc();
    const a = anim();
    if (!a) return avisar("Cria primeiro uma animação na linha do tempo");
    const t = arred(L.t);
    const novas = [];
    mudar(
      "Pôr chave",
      (b) => {
        for (const { id, prop, v: dado } of l) {
          const n = d.no(id);
          const v = clone(dado ?? valorAgora(id, prop) ?? daCena(n, prop));
          let i = pistaDe(b, id, prop);
          if (i < 0) {
            i = b.pistas.push({ no: d.caminho(L.id, id), prop, chaves: [] }) - 1;
            const era = daCena(n, prop);
            if (t > PERTO && L.grava && !igual(era, v))
              b.pistas[i].chaves.push({ t: 0, v: clone(era) });
          }
          porEm(b.pistas[i], t, { v });
          novas.push({ i, t });
        }
        if (t > b.duracao) b.duracao = t;
        L.sel = novas;
      },
      `chave${l.map((x) => x.id + x.prop)}${t}`,
    );
    ver(L.t);
    desenhar();
  }
  const valorAgora = (id, prop) => {
    const k = id + "|" + prop;
    if (L.mexidos.has(k)) return L.mexidos.get(k);
    const a = L.ve && anim();
    const i = a ? pistaDe(a, id, prop) : -1;
    return i < 0 ? undefined : L.valores[i];
  };
  async function chaveNaPista(i, t) {
    const a = anim();
    const p = a.pistas[i];
    t = arred(t);
    if (p.chaves.some((k) => Math.abs(k.t - t) < PERTO)) {
      L.sel = [{ i, t }];
      ver(t);
      return desenhar();
    }
    let dados;
    if (tipoDe(p) === "clip") {
      const l = await clipsDe(p);
      if (!l.length)
        return avisar(
          eSprite(p)
            ? "Este sprite não tem animações. Junta-lhe algumas no Inspetor."
            : "Este modelo não tem animações." +
                (E.p.temMovimentos ? " Junta-lhe algumas em Movimentos." : ""),
          "erro",
        );
      dados = { v: p.chaves.findLast((k) => k.t < t)?.v ?? l[0] };
    } else if (tipoDe(p) === "chamar") {
      const m = await escolherMetodo(p);
      if (!m) return;
      dados = m;
    } else {
      const era = L.t;
      await ver(t);
      L.t = era === t ? t : L.t;
      const n = alvoDe(p);
      const v =
        (n && L.mexidos.get(n._id + "|" + p.prop)) ??
        L.valores[i] ??
        (n && daCena(n, p.prop)) ??
        esquemaDa(p).valor;
      dados = { v: clone(v) };
    }
    L.sel = [{ i, t }];
    mudar("Pôr chave", (b) => {
      porEm(b.pistas[i], t, dados);
    });
    ver(t);
    desenhar();
  }
  /** Uma pista de um SpriteAnimado2D, e não de um Modelo? */
  const eSprite = (p) => {
    const n = alvoDe(p);
    return !!n && infoDe(n).tipo === "SpriteAnimado2D";
  };
  const clipsDe = async (p) => {
    const n = alvoDe(p);
    if (eSprite(p)) return Object.keys(valorDe(n, "animacoes") ?? {});
    const f = n && valorDe(n, "ficheiro");
    return f && E.vista ? E.vista.animacoes(f) : [];
  };
  async function escolherMetodo(p, k = {}) {
    const n = alvoDe(p);
    const i = n && infoDe(n);
    const ms = i?.G?.metodos ?? [];
    const r = await perguntar(
      "Chamar um método",
      [
        {
          nome: "metodo",
          rotulo: "Método",
          valor: k.metodo ?? ms[0] ?? "",
          obrigatorio: true,
          ajuda: ms.length
            ? "Do guião: " + ms.join(", ")
            : "Do guião, ou do próprio nó: tocar num Som, comecar num Temporizador, rebentar em Particulas.",
        },
        {
          nome: "dados",
          rotulo: "Valores que recebe",
          valor: k.dados?.length ? k.dados.map((x) => JSON.stringify(x)).join(", ") : "",
          ajuda: 'Separados por vírgulas. O texto leva aspas: "porta", 3, true',
        },
      ],
      { botao: "Está bem" },
    );
    if (!r) return null;
    if (!/^[\w$]+$/.test(r.metodo.trim()))
      throw new Error("o nome do método só pode ter letras, números e _");
    let dados;
    try {
      dados = JSON.parse(`[${r.dados}]`);
    } catch {
      throw new Error('não percebi os valores. O texto leva aspas: "porta", 3, true');
    }
    return { metodo: r.metodo.trim(), dados: dados.length ? dados : undefined };
  }
  function apagarChaves() {
    const s = escolhidas();
    if (!s.length) return;
    mudar(s.length > 1 ? "Apagar chaves" : "Apagar chave", (b) => {
      for (const x of s)
        b.pistas[x.i].chaves = b.pistas[x.i].chaves.filter((k) => Math.abs(k.t - x.t) >= PERTO);
    });
    L.sel = [];
    depois();
  }
  function andarChaves(dt) {
    const s = escolhidas();
    if (!s.length || !dt) return;
    dt = Math.max(dt, -Math.min(...s.map((x) => x.t)));
    L.sel = s.map((x) => ({ i: x.i, t: arred(x.t + dt) })); // antes de mudar: o desenho procura por elas
    mudar(
      s.length > 1 ? "Mover chaves" : "Mover chave",
      (b) => {
        for (const i of new Set(s.map((x) => x.i))) {
          const p = b.pistas[i];
          const vao = s.filter((x) => x.i === i);
          const ficam = p.chaves.filter((k) => !vao.some((x) => Math.abs(x.t - k.t) < PERTO));
          p.chaves = ficam;
          for (const x of vao) {
            const { t, ...r } = x.k;
            porEm(p, arred(x.t + dt), r);
          }
        }
      },
      "mover",
    );
    depois();
  }
  function copiar() {
    const s = escolhidas();
    if (!s.length) return;
    const t0 = Math.min(...s.map((x) => x.t));
    L.copia = s.map((x) => ({ i: x.i, dt: x.t - t0, k: clone(x.k) }));
    avisar(s.length > 1 ? `${s.length} chaves copiadas` : "Chave copiada");
  }
  function colar() {
    const a = anim();
    if (!L.copia || !a) return;
    const l = L.copia.filter(
      (c) =>
        a.pistas[c.i] &&
        tipoDe(a.pistas[c.i]) ===
          (c.k.metodo
            ? "chamar"
            : tipoDe(a.pistas[c.i]) === "chamar"
              ? ""
              : tipoDe(a.pistas[c.i])) &&
        (!a.pistas[c.i].chaves[0] ||
          c.k.metodo ||
          typeof a.pistas[c.i].chaves[0].v === typeof c.k.v),
    );
    L.sel = l.map((c) => ({ i: c.i, t: arred(L.t + c.dt) }));
    mudar("Colar chaves", (b) => {
      for (const c of l) {
        const { t, ...r } = clone(c.k);
        porEm(b.pistas[c.i], arred(L.t + c.dt), r);
      }
    });
    depois();
  }
  const depois = () => {
    if (L.ve) ver(L.t);
    desenhar();
  };

  // ---------- animações e pistas ----------
  const nomeLivre = (b) => {
    const t = todas();
    if (!t[b]) return b;
    for (let i = 2; ; i++) if (!t[b + i]) return b + i;
  };
  const pedirNome = async (titulo, valor) => {
    const r = await perguntar(titulo, [
      {
        nome: "nome",
        rotulo: "Nome",
        valor,
        obrigatorio: true,
        ajuda: 'É o que o guião escreve em tocar("nome").',
      },
    ]);
    return r?.nome.trim() || null;
  };
  const irParaAnim = (nome) => {
    parar();
    L.nome = nome;
    L.sel = [];
    L.px = null;
    desenhar();
  };
  const nova = tenta(async () => {
    const n = await pedirNome("Animação nova", nomeLivre("animacao"));
    if (!n) return;
    if (todas()[n]) throw new Error(`já há uma animação «${n}»`);
    mudar("Animação nova", (_, t) => {
      t[n] = { duracao: 1, ciclo: "nao", pistas: [] };
    });
    irParaAnim(n);
  });
  const menuDaAnim = (b) =>
    menuDe(b, [
      { texto: "Animação nova", icone: "mais", fn: nova },
      L.nome && "-",
      L.nome && {
        texto: "Mudar o nome",
        icone: "letreiro",
        fn: tenta(async () => {
          const era = L.nome;
          const n = await pedirNome("Mudar o nome", era);
          if (!n || n === era) return;
          if (todas()[n]) throw new Error(`já há uma animação «${n}»`);
          const d = doc();
          const id = L.id;
          const t = Object.fromEntries(
            Object.entries(clone(todas())).map(([k, v]) => [k === era ? n : k, v]),
          );
          d.mudar("Mudar o nome", () => {
            const m = d.no(id);
            m.props = { ...m.props, animacoes: t };
            if (m.props.inicial === era) m.props.inicial = n;
          });
          irParaAnim(n);
        }),
      },
      L.nome && {
        texto: "Duplicar",
        icone: "ficheiro",
        fn: () => {
          const n = nomeLivre(L.nome);
          mudar("Duplicar animação", (a, t) => {
            t[n] = clone(a);
          });
          irParaAnim(n);
        },
      },
      L.nome && {
        texto:
          noDe()?.props?.inicial === L.nome ? "Não a tocar ao começar" : "Tocar esta ao começar",
        icone: "jogar",
        fn: () =>
          doc().definir(
            [L.id],
            "inicial",
            noDe()?.props?.inicial === L.nome ? "" : L.nome,
            "",
            false,
          ),
      },
      L.nome && "-",
      L.nome && {
        texto: "Apagar a animação",
        icone: "fechar",
        perigo: true,
        fn: () => {
          const era = L.nome;
          parar();
          mudar("Apagar animação", (_, t) => {
            delete t[era];
          });
          L.nome = null;
          L.sel = [];
          desenhar();
        },
      },
    ]);
  const pistaNova = (b) =>
    menuDe(b, [
      {
        texto: "Propriedade de um nó",
        icone: "definicoes",
        fn: tenta(async () => {
          const id = await escolherNo("Que nó vai mudar?", noDe(), undefined, false);
          if (!id) return;
          const n = doc().no(id);
          const i = infoDe(n);
          const l = [
            ...Object.entries(i.T?.props ?? {}).map(([k, e]) => [k, e]),
            ...Object.entries(i.G?.props ?? {}).map(([k, e]) => ["guiao:" + k, e]),
          ].filter(([, e]) => ANIMAVEL.has(e.tipo));
          const k = await dialogo("Que propriedade de " + n.nome + "?", (fechar) =>
            el(
              "div.escolhas",
              l.map(([k, e]) =>
                el(
                  "button.escolha",
                  { type: "button", onclick: () => fechar(k) },
                  el("span", e.rotulo ?? legivel(k.replace("guiao:", ""))),
                  el("small", k.startsWith("guiao:") ? "do guião" : (e.grupo ?? "")),
                ),
              ),
            ),
          );
          if (k) {
            L.grava = false;
            chave([{ id, prop: k }]);
          }
        }),
      },
      {
        texto: "Animação de um modelo ou sprite",
        icone: "modelo",
        dica: "Andar, acenar: as animações do ficheiro .glb, ou as da folha de um SpriteAnimado2D",
        fn: tenta(() => pistaDe_("clip", "De que modelo ou sprite?", (n) => COM_CLIPS.has(infoDe(n).tipo))),
      },
      {
        texto: "Chamar um método",
        icone: "guiao",
        dica: "Corre uma função de um guião ou de um nó num instante",
        fn: tenta(() => pistaDe_("chamar", "Um método de que nó?", () => true)),
      },
    ]);
  async function pistaDe_(tipo, pergunta, serve) {
    const id = await escolherNo(pergunta, null, serve, false);
    if (!id) return;
    const a = anim();
    const no = doc().caminho(L.id, id);
    let i = a.pistas.findIndex((p) => tipoDe(p) === tipo && p.no === no);
    const era = i;
    if (i < 0) {
      i = a.pistas.length;
      mudar("Pista nova", (b) => {
        b.pistas.push({ no, tipo, chaves: [] });
      });
    }
    await chaveNaPista(i, L.t);
    if (era < 0 && !anim()?.pistas[i]?.chaves.length)
      mudar("Tirar pista", (b) => {
        b.pistas.splice(i, 1);
      });
  }

  // ---------- desenho ----------
  const larguraUtil = () => Math.max(120, (area?.clientWidth || 600) - 28);
  const px = () => L.px ?? larguraUtil() / Math.max(0.1, anim() ? deDuracao(anim()) : 1);
  const MARGEM = 10;
  const noX = (t) => MARGEM + t * px();
  const noT = (x) => (x - MARGEM) / px();
  const encaixar = (t, livre) => (livre || !L.passo ? t : Math.round(t / L.passo) * L.passo);
  const tDoRato = (e) => {
    const r = regua.getBoundingClientRect();
    return arred(encaixar(noT(e.clientX - r.left), e.ctrlKey));
  };
  const zoom = (f, meio = null) => {
    const antes = px();
    const x = meio ?? area.clientWidth / 2;
    const t = noT(area.scrollLeft + x);
    L.px = Math.max(8, Math.min(4000, antes * f));
    if (f < 1 && L.px * deDuracao(anim()) < larguraUtil()) L.px = null;
    desenharFaixas();
    area.scrollLeft = noX(t) - x;
  };

  /** Só a agulha, o tempo e os botões: corre a cada fotograma. */
  function mover() {
    nota.hidden = !L.ve;
    nota.textContent = L.grava
      ? "A gravar: o que mudares fica na animação"
      : "Estás a ver a animação, não a cena";
    if (!agulha) return;
    agulha.style.transform = `translateX(${noX(L.t)}px)`;
    agulha.classList.toggle("ve", L.ve);
    campoT.por(L.t);
    bTocar.replaceChildren(icone(L.toca ? "pausa" : "jogar"));
    bTocar.title = L.toca ? "Pausa (Espaço)" : "Tocar (Espaço)";
    bTocar.setAttribute("aria-label", bTocar.title);
    bGravar.setAttribute("aria-pressed", String(L.grava));
    regua.setAttribute("aria-valuenow", L.t);
    regua.setAttribute("aria-valuetext", L.t.toFixed(2) + " segundos");
    if (L.toca) {
      const x = noX(L.t);
      const s = area.scrollLeft;
      if (x < s || x > s + area.clientWidth - 20) area.scrollLeft = x - 40;
    }
  }
  function desenharFaixas() {
    const a = anim();
    const focado = document.activeElement?.classList.contains("chave");
    const D = deDuracao(a);
    const larg = Math.max(noX(D) + 18, area.clientWidth);
    // um traço a cada 0,1, 0,2, 0,5, 1, 2, 5… segundos: o que deixar pelo menos 56 px entre números
    const passo =
      [0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300].find((p) => p * px() >= 56) ?? 600;
    const marcas = [];
    for (let t = 0; noX(t) < larg; t += passo)
      marcas.push(el("span", { style: { left: noX(t) + "px" } }, String(+t.toFixed(2))));
    regua.replaceChildren(...marcas);
    regua.setAttribute("aria-valuemax", a.duracao);
    for (const x of [regua, faixas]) x.style.width = larg + "px";
    faixas.style.setProperty("--fim", noX(a.duracao) + "px");
    faixas.replaceChildren(
      ...a.pistas.map((p, i) =>
        el(
          "div.faixa-pista",
          {
            "data-i": i,
            class: tipoDe(p),
            ondblclick: (e) => {
              if (!e.target.closest(".chave")) tenta(chaveNaPista)(i, tDoRato(e));
            },
          },
          p.chaves.map((k, j) => {
            const s = p.chaves[j + 1];
            const parado = tipoDe(p) === "prop" && s && igual(k.v, s.v);
            const que =
              tipoDe(p) === "chamar"
                ? k.metodo + "()"
                : Array.isArray(k.v)
                  ? k.v.join(", ")
                  : String(k.v);
            return [
              tipoDe(p) === "prop" &&
                s &&
                !parado &&
                k.c !== "salto" &&
                el("i.ligacao", {
                  style: { left: noX(k.t) + "px", width: (s.t - k.t) * px() + "px" },
                }),
              tipoDe(p) !== "prop" &&
                el(
                  "i.nome-clip",
                  {
                    style: {
                      left: noX(k.t) + 9 + "px",
                      "max-width": Math.max(0, ((s?.t ?? D) - k.t) * px() - 14) + "px",
                    },
                  },
                  que,
                ),
              el("button.chave", {
                type: "button",
                "data-t": k.t,
                class: temSel(i, k.t) ? "sel" : "",
                style: {
                  left: noX(k.t) + "px",
                  ...(tipoDe(p) === "prop" && /^#[0-9a-f]{6}$/i.test(k.v) ? { "--cor": k.v } : {}),
                },
                title: `${k.t} s: ${que}`,
                "aria-label": `Chave aos ${k.t} segundos: ${que}`,
                "aria-pressed": String(temSel(i, k.t)),
                onpointerdown: (e) => agarrar(e, i, k.t),
                onfocus: () => {
                  if (!aArrastar && !temSel(i, k.t)) {
                    L.sel = [{ i, t: k.t }];
                    marcarSel();
                    desenharLado();
                  }
                },
              }),
            ];
          }),
        ),
      ),
    );
    if (focado) [...faixas.querySelectorAll(".chave.sel")].at(-1)?.focus({ preventScroll: true });
    mover();
  }
  const marcarSel = () => {
    for (const f of faixas.children)
      for (const b of f.querySelectorAll(".chave")) {
        const s = temSel(+f.dataset.i, +b.dataset.t);
        b.classList.toggle("sel", s);
        b.setAttribute("aria-pressed", String(s));
      }
  };
  /** Carregar numa chave escolhe-a; arrastar leva todas as escolhidas. */
  function agarrar(e, i, t) {
    if (e.button) return;
    const junta = e.shiftKey;
    const ja = temSel(i, t);
    aArrastar = true;
    if (junta)
      L.sel = ja
        ? L.sel.filter((s) => !(s.i === i && Math.abs(s.t - t) < PERTO))
        : [...L.sel, { i, t }];
    else if (!ja) L.sel = [{ i, t }];
    marcarSel();
    desenharLado();
    const x0 = e.clientX;
    const b = e.currentTarget;
    const movem = [...faixas.querySelectorAll(".chave.sel")];
    const menor = Math.min(...L.sel.map((s) => s.t));
    let dt = 0;
    b.setPointerCapture(e.pointerId);
    const m = (k) => {
      if (Math.abs(k.clientX - x0) < 3 && !dt) return;
      dt = Math.max(-menor, encaixar(t + (k.clientX - x0) / px(), k.ctrlKey) - t);
      for (const c of movem) c.style.left = noX(+c.dataset.t + dt) + "px";
    };
    const esc = (k) => {
      if (k.key === "Escape") {
        k.stopPropagation();
        dt = 0;
        fim();
      }
    };
    const fim = () => {
      b.removeEventListener("pointermove", m);
      removeEventListener("keydown", esc, true);
      aArrastar = null;
      if (dt) andarChaves(dt);
      else {
        desenharFaixas();
        if (!junta && !ja) ver(t);
      }
    };
    b.addEventListener("pointermove", m);
    addEventListener("keydown", esc, true);
    b.addEventListener("lostpointercapture", fim, { once: true });
  }
  function desenharPistas() {
    const a = anim();
    lista.replaceChildren(
      ...a.pistas.map((p, i) => {
        const n = alvoDe(p);
        const q = nomeDaPista(p);
        const falta =
          (L.ve && L.falta[i]) ||
          (!n &&
            !p.no
              .split("/")
              .some((_, k, l) => doc().seguir(L.id, l.slice(0, k + 1).join("/"))?.cena));
        return el(
          "div.pista",
          {
            class: falta ? "falta" : "",
            title: `${p.no}${p.prop ? "  " + p.prop : ""}${falta ? "\nEste nó ou esta propriedade não existe" : ""}`,
          },
          icone(
            falta
              ? "aviso"
              : tipoDe(p) === "chamar"
                ? "guiao"
                : (ICONE_DE_TIPO[n ? infoDe(n).tipo : ""] ?? "no3d"),
          ),
          el(
            "button.quem-e",
            {
              type: "button",
              onclick: () => n && acoes.escolher([n._id]),
              title: n ? "Escolher " + q.no : p.no,
            },
            el("strong", q.no),
            el("span", falta ? "não existe" : q.que),
          ),
          botao(
            "",
            tenta(() => chaveNaPista(i, L.t)),
            { icone: "chave", dica: "Pôr uma chave aqui, neste instante" },
          ),
          botao(
            "",
            () => {
              mudar("Tirar pista", (b) => {
                b.pistas.splice(i, 1);
              });
              L.sel = [];
              depois();
            },
            { icone: "fechar", dica: "Tirar esta pista" },
          ),
        );
      }),
    );
  }
  /** O que está à direita: os valores da chave escolhida. */
  let chaveDoLado = "";
  function desenharLado() {
    const s = escolhidas();
    const a = anim();
    if (!s.length) {
      chaveDoLado = "";
      return lado.replaceChildren(
        el(
          "p.fraco",
          a.pistas.length
            ? "Carrega duas vezes numa pista para pôr uma chave. Arrasta-as para mudar o tempo."
            : "Junta uma pista, ou carrega em Gravar e muda um nó na vista ou no Inspetor.",
        ),
      );
    }
    const u = s.at(-1);
    const chaveNova = JSON.stringify([
      L.id,
      L.nome,
      L.sel,
      u.p.no,
      u.p.prop,
      s.length > 1 ? s.map((x) => x.k.c) : u.k,
    ]);
    if (chaveNova === chaveDoLado) return;
    // a escrever num campo daqui: os valores já são os dele
    if (
      lado.contains(document.activeElement) &&
      document.activeElement.matches("input, textarea") &&
      chaveDoLado.startsWith(JSON.stringify([L.id, L.nome, L.sel]).slice(0, -1))
    ) {
      chaveDoLado = chaveNova;
      return;
    }
    chaveDoLado = chaveNova;
    const focaveis = () => [...lado.querySelectorAll("input, select, button")];
    const eraFoco = focaveis().indexOf(document.activeElement);
    const L_ = [];
    const linha = (rot, c) =>
      L_.push(el("div.prop", { class: c.alta ? "alta" : "" }, el("div.rotulo", rot), c.el ?? c));
    const poe = (dados, junta = "valor") => {
      mudar(
        "Mudar chave",
        (b) => {
          for (const x of s) {
            const k = b.pistas[x.i].chaves.find((q) => Math.abs(q.t - x.t) < PERTO);
            for (const [n, v] of Object.entries(dados))
              if (v === undefined) delete k[n];
              else k[n] = v;
          }
        },
        junta + JSON.stringify(L.sel),
      );
      if (L.ve) ver(L.t);
      desenharFaixas();
    };
    if (s.length > 1) L_.push(el("p.fraco", `${s.length} chaves escolhidas`));
    else {
      const t = campoDe({ tipo: "numero", valor: 0, min: 0, passo: 0.05, unidade: "s" }, (v) =>
        andarChaves(v - escolhidas()[0].t),
      );
      t.por(u.t);
      linha("Tempo", t);
      if (tipoDe(u.p) === "prop") {
        const c = campoDe(esquemaDa(u.p), (v) => poe({ v }), {
          no: () => alvoDe(u.p),
          abrir: acoes.abrir,
        });
        c.por(u.k.v);
        linha("Valor", c);
      }
      if (tipoDe(u.p) === "clip") {
        const c = el(
          "select.campo",
          {
            "aria-label": "Animação",
            onchange: () => {
              poe({ v: c.value });
            },
          },
          el("option", { value: u.k.v }, u.k.v),
        );
        clipsDe(u.p).then((l) =>
          c.replaceChildren(
            ...[...new Set([...l, u.k.v])].map((x) =>
              el("option", { value: x, selected: x === u.k.v }, x),
            ),
          ),
        );
        linha("Animação", c);
        for (const [n, rot, om, e] of [
          ["fade", "Mistura com a anterior", 0.2, { min: 0, passo: 0.05, unidade: "s" }],
          ["velocidade", "Velocidade", 1, { min: 0, passo: 0.05 }],
        ]) {
          if (n === "fade" && eSprite(u.p)) continue; // as imagens de uma folha não se misturam
          const f = campoDe({ tipo: "numero", valor: om, ...e }, (v) =>
            poe({ [n]: v === om ? undefined : v }, n),
          );
          f.por(u.k[n] ?? om);
          linha(rot, f);
        }
        // sem nada dito, um modelo repete e um sprite faz o que diz a animação dele
        const dela = eSprite(u.p) ? repeticoesDe(alvoDe(u.p))[u.k.v] : true;
        const r = campoDe({ tipo: "sim", valor: dela ?? true }, (v) =>
          poe({ ciclo: v === (dela ?? true) ? undefined : v }, "ciclo"),
        );
        r.por(u.k.ciclo ?? dela ?? true);
        linha("Repete", r);
      }
      if (tipoDe(u.p) === "chamar") {
        linha(
          "Chama",
          el(
            "div.valor",
            el(
              "code.cresce",
              `${u.k.metodo}(${(u.k.dados ?? []).map((x) => JSON.stringify(x)).join(", ")})`,
            ),
            botao(
              "Mudar",
              tenta(async () => {
                const m = await escolherMetodo(u.p, u.k);
                if (m) {
                  poe(m);
                  desenharLado();
                }
              }),
              { classe: "cheio" },
            ),
          ),
        );
      }
    }
    const comCurva = s.filter(
      (x) =>
        tipoDe(x.p) === "prop" &&
        (typeof x.k.v === "number" || Array.isArray(x.k.v) || /^#[0-9a-f]{6}$/i.test(x.k.v)),
    );
    if (comCurva.length) {
      const c = comCurva.at(-1).k.c ?? "linear";
      const feita = Array.isArray(c);
      const sel = el(
        "select.campo",
        {
          "aria-label": "Curva até à chave seguinte",
          onchange: () => {
            poe(
              {
                c:
                  sel.value === "linear"
                    ? undefined
                    : sel.value === "bezier"
                      ? [0.4, 0, 0.6, 1]
                      : sel.value,
              },
              "curva",
            );
            desenharLado();
          },
        },
        CURVAS.map(([v, t]) =>
          el("option", { value: v, selected: v === (feita ? "bezier" : c) }, t),
        ),
      );
      linha("Até à seguinte", sel);
      if (feita)
        L_.push(
          el(
            "div.valor",
            ["x1", "y1", "x2", "y2"].map((n, i) => {
              const f = campoDe({ tipo: "numero", valor: 0, passo: 0.05 }, (v) => {
                const x = [...(escolhidas().at(-1)?.k.c ?? c)];
                x[i] = i % 2 ? v : Math.max(0, Math.min(1, v));
                poe({ c: x }, "curva");
                desenho(x);
              });
              f.por(c[i]);
              f.entrada.setAttribute("aria-label", n);
              f.entrada.title = n;
              return f.el;
            }),
          ),
        );
      const caixa = el("div.curva", { "aria-hidden": "true" });
      const desenho = async (q) => {
        const k = JSON.stringify(q);
        if (q === "salto" || q === "continua" || !E.vista) return caixa.replaceChildren();
        if (!curvas.has(k)) curvas.set(k, await E.vista.curva(q));
        const l = curvas.get(k);
        const min = Math.min(0, ...l);
        const max = Math.max(1, ...l);
        const y = (v) => 4 + (1 - (v - min) / (max - min)) * 52;
        const t = document.createElement("template");
        t.innerHTML = `<svg viewBox="0 0 120 60" preserveAspectRatio="none"><path class="eixo" d="M0 ${y(0)}H120M0 ${y(1)}H120"/><path class="traco" d="M${l.map((v, i) => `${((i / (l.length - 1)) * 120).toFixed(1)} ${y(v).toFixed(1)}`).join("L")}"/></svg>`;
        caixa.replaceChildren(t.content.firstChild);
      };
      desenho(c);
      L_.push(caixa);
    }
    L_.push(
      el(
        "div.valor",
        botao(s.length > 1 ? "Apagar chaves" : "Apagar chave", apagarChaves, {
          icone: "fechar",
          classe: "cheio",
        }),
      ),
    );
    lado.replaceChildren(...L_);
    if (eraFoco >= 0) focaveis()[eraFoco]?.focus();
  }

  const caixa = el("section.fundo.linha-tempo", { "aria-label": "Linha do tempo", hidden: true });
  const barra = el("div.cabeca");
  const corpo = el("div.corpo-linha");
  let montado = "";
  function montar(a) {
    const abas = acoes.abasAnimacao?.("linha", L.id);
    barra.replaceChildren(
      ...(abas ? [abas, el("span.risca")] : []),
      icone("animador"),
      el("strong.quem-anima", { title: "O Animador que esta linha do tempo mostra" }, noDe().nome),
    );
    const nomes = Object.keys(todas());
    const sel = el(
      "select.campo.qual",
      { "aria-label": "Animação", disabled: !nomes.length, onchange: () => irParaAnim(sel.value) },
      nomes.length
        ? nomes.map((n) => el("option", { value: n, selected: n === L.nome }, n))
        : el("option", "Sem animações"),
    );
    const bMenu = botao("", () => menuDaAnim(bMenu), {
      icone: "mais-opcoes",
      dica: "Animação nova, mudar o nome, duplicar, apagar",
    });
    barra.append(sel, bMenu);
    const fechar = botao(
      "",
      () => {
        fecharPainel();
      },
      { icone: "fechar", dica: "Fechar a linha do tempo" },
    );
    if (!a) {
      agulha = null;
      barra.append(el("span.cresce"), fechar);
      corpo.className = "vazio";
      corpo.replaceChildren(
        el(
          "p",
          "Uma animação muda propriedades dos nós ao longo do tempo: uma porta que abre, uma luz que pisca, uma câmara que anda.",
        ),
        botao("Criar animação", nova, { icone: "mais", classe: "forte" }),
      );
      return;
    }
    corpo.className = "corpo-linha";
    bTocar = botao("", tocar, { icone: "jogar", dica: "Tocar (Espaço)" });
    bGravar = botao(
      "Gravar",
      () => {
        const v = !L.grava;
        if (v && !L.ve) ver(L.t);
        L.toca = false;
        L.grava = v;
        mover();
      },
      {
        icone: "gravar",
        premido: false,
        dica: "Com isto ligado, mudar um nó na vista ou no Inspetor põe uma chave neste instante",
      },
    );
    campoT = campoDe({ tipo: "numero", valor: 0, min: 0, passo: 0.05, unidade: "s" }, (v) =>
      ver(v),
    );
    campoT.entrada.setAttribute("aria-label", "Instante, em segundos");
    const dur = campoDe({ tipo: "numero", valor: 1, min: 0.01, passo: 0.05, unidade: "s" }, (v) => {
      mudar(
        "Mudar duração",
        (b) => {
          b.duracao = Math.max(0.01, v);
        },
        "duracao",
      );
    });
    dur.por(a.duracao);
    dur.entrada.setAttribute("aria-label", "Duração, em segundos");
    const ciclo = el(
      "select.campo.ciclo",
      {
        "aria-label": "Quando chega ao fim",
        onchange: () =>
          mudar("Mudar ciclo", (b) => {
            b.ciclo = ciclo.value;
          }),
      },
      CICLOS.map(([v, t]) => el("option", { value: v, selected: v === (a.ciclo ?? "nao") }, t)),
    );
    const passo = el(
      "select.campo.passo",
      {
        "aria-label": "Encaixe das chaves",
        title: "Encaixe das chaves. Ctrl solta-as enquanto arrastas",
        onchange: () => {
          L.passo = +passo.value;
          lembrar.por("linhaPasso", L.passo);
        },
      },
      [
        [0, "Sem encaixe"],
        [0.01, "0,01 s"],
        [1 / 60, "1/60 s"],
        [1 / 24, "1/24 s"],
        [0.05, "0,05 s"],
        [0.1, "0,1 s"],
        [0.25, "0,25 s"],
        [0.5, "0,5 s"],
      ].map(([v, t]) => el("option", { value: v, selected: Math.abs(v - L.passo) < 1e-6 }, t)),
    );
    const bPista = botao("Pista", () => pistaNova(bPista), { icone: "mais", classe: "cheio" });
    barra.append(
      el("span.risca"),
      botao("", () => ver(0), { icone: "principio", dica: "Ir para o princípio (Home)" }),
      bTocar,
      botao("", () => parar(), { icone: "parar", dica: "Parar: a cena volta ao que é (Esc)" }),
      bGravar,
      el("span.tempo", campoT.el, el("span.fraco", "de"), dur.el),
      ciclo,
      passo,
      el("span.cresce"),
      fechar,
    );
    regua = el("div.regua", {
      tabindex: 0,
      role: "slider",
      "aria-label": "Instante da animação",
      "aria-valuemin": 0,
      onpointerdown: (e) => {
        if (e.button) return;
        regua.setPointerCapture(e.pointerId);
        const m = (k) => ver(tDoRato(k));
        m(e);
        regua.addEventListener("pointermove", m);
        regua.addEventListener(
          "lostpointercapture",
          () => regua.removeEventListener("pointermove", m),
          { once: true },
        );
      },
    });
    agulha = el("div.agulha", { "aria-hidden": "true" });
    faixas = el("div.faixas");
    lista = el("div.pistas");
    lado = el("div.lado-chave");
    area = el(
      "div.area",
      {
        onwheel: (e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX - area.getBoundingClientRect().left);
          }
        },
        onscroll: () => {
          lista.parentNode.scrollTop = area.scrollTop;
        },
      },
      regua,
      faixas,
      agulha,
    );
    corpo.replaceChildren(
      el(
        "div.coluna-pistas",
        {
          onscroll: (e) => {
            area.scrollTop = e.target.scrollTop;
          },
        },
        el(
          "div.topo-pistas",
          bPista,
          el("span.cresce"),
          botao("", () => zoom(1 / 1.4), {
            icone: "menos",
            dica: "Afastar o tempo (Ctrl e roda do rato)",
          }),
          botao("", () => zoom(1.4), {
            icone: "mais",
            dica: "Aproximar o tempo (Ctrl e roda do rato)",
          }),
          botao(
            "",
            () => {
              L.px = null;
              desenharFaixas();
              area.scrollLeft = 0;
            },
            { icone: "ajustar", dica: "Ver a animação toda" },
          ),
        ),
        lista,
      ),
      area,
      lado,
    );
    chaveDoLado = "";
  }
  /** Tudo, quando a cena, a escolha ou o separador mudam. */
  function desenhar() {
    const d = doc();
    const n = noDe();
    if (!n || infoDe(n).tipo !== "Animador") {
      if (L.id !== null) {
        L.ve = false;
        Object.assign(L, { id: null, nome: null, sel: [], toca: false, grava: false });
        L.mexidos.clear();
      }
      montado = "";
      return mostrarCaixa(false);
    }
    if (aArrastar) return;
    const nomes = Object.keys(todas(n));
    if (!nomes.includes(L.nome)) {
      if (L.ve) parar();
      L.nome = nomes.includes(n.props?.inicial) ? n.props.inicial : (nomes[0] ?? null);
      L.sel = [];
    }
    const a = anim();
    const k = JSON.stringify([L.id, n.nome, L.nome, nomes, a?.duracao, a?.ciclo]);
    mostrarCaixa(true);
    if (k !== montado) {
      const dentro = barra.contains(document.activeElement)
        ? document.activeElement.getAttribute("aria-label")
        : null;
      montado = k;
      montar(a);
      if (dentro) barra.querySelector(`[aria-label="${CSS.escape(dentro)}"]`)?.focus();
    }
    if (!a) return;
    L.sel = escolhidas(a).map(({ i, t }) => ({ i, t }));
    desenharPistas();
    desenharFaixas();
    desenharLado();
    if (d.escolhidos.length === 1 && d.escolhidos[0] !== L.id)
      for (const [i, p] of a.pistas.entries())
        lista.children[i].classList.toggle("do-escolhido", alvoDe(p)?._id === d.escolhidos[0]);
  }
  const altura = () => lembrar.ler("linha", 230);
  const mostrarCaixa = (v) => {
    if (caixa.hidden === !v) return;
    caixa.hidden = puxa.hidden = !v;
    caixa.style.height = altura() + "px";
  };
  const puxa = puxador(
    "h",
    () => caixa.offsetHeight,
    (h, dy) => {
      lembrar.por("linha", Math.max(130, Math.min(innerHeight - 320, h - dy)));
      caixa.style.height = altura() + "px";
    },
  );
  puxa.hidden = true;
  caixa.append(barra, corpo);
  new ResizeObserver(() => {
    if (agulha && !caixa.hidden && !aArrastar && anim()) desenharFaixas();
  }).observe(caixa);

  caixa.addEventListener("keydown", (e) => {
    if (caixa.hidden || !anim() || e.target.matches("input, select, textarea")) return;
    const naChave = e.target.classList.contains("chave");
    const noRegua = e.target === regua;
    const c = e.ctrlKey || e.metaKey;
    const k = e.key;
    const p = (L.passo || 0.05) * (e.shiftKey ? 10 : 1);
    const m =
      k === " " && !e.target.matches("button:not(.chave)")
        ? tocar
        : k === "Home"
          ? () => ver(0)
          : k === "End"
            ? () => ver(anim().duracao)
            : k === "Escape" && (L.ve || L.sel.length)
              ? () => {
                  L.sel = [];
                  parar();
                  desenhar();
                }
              : naChave && k === "Delete"
                ? apagarChaves
                : naChave && k === "ArrowLeft"
                  ? () => andarChaves(-p)
                  : naChave && k === "ArrowRight"
                    ? () => andarChaves(p)
                    : naChave && k === "Enter"
                      ? () =>
                          (
                            lado.querySelectorAll("input, select")[1] ??
                            lado.querySelector("input, select")
                          )?.focus()
                      : noRegua && k === "ArrowLeft"
                        ? () => ver(L.t - p)
                        : noRegua && k === "ArrowRight"
                          ? () => ver(L.t + p)
                          : c && k.toLowerCase() === "a"
                            ? () => {
                                L.sel = anim().pistas.flatMap((q, i) =>
                                  q.chaves.map((x) => ({ i, t: x.t })),
                                );
                                marcarSel();
                                desenharLado();
                              }
                            : c && k.toLowerCase() === "c" && L.sel.length
                              ? copiar
                              : c && k.toLowerCase() === "v" && L.copia
                                ? colar
                                : null;
    if (m) {
      e.preventDefault();
      e.stopPropagation();
      tenta(m)();
    }
  });

  function abrirPainel(id) {
    E.movimentos?.fechar();
    E.estados?.fechar();
    E.poses?.fechar();
    if (L.id !== id) {
      if (L.id !== null) parar();
      Object.assign(L, { id, nome: null, sel: [], px: null, t: 0 });
    }
    desenhar();
  }
  function fecharPainel() {
    parar();
    L.id = null;
    montado = "";
    mostrarCaixa(false);
    dizer("aovivo");
  }
  // abre sozinho quando se escolhe um Animador; depois fica, para se poder escolher e mexer os outros nós
  let ultimo = null;
  quando("escolha", () => {
    const n = doc()?.escolhido;
    const id = n?._id ?? null;
    if (id !== ultimo && n && doc().escolhidos.length === 1 && infoDe(n).tipo === "Animador")
      abrirPainel(id);
    else if (!caixa.hidden) desenhar();
    ultimo = id;
  });
  for (const s of ["doc", "info", "tipos"])
    quando(s, () => {
      if (!caixa.hidden) desenhar();
    });
  quando("aba", () => {
    const n = doc()?.escolhido;
    if (L.id !== null && !noDe()) {
      if (L.ve) E.vista?.instante();
      desenhar();
    }
    ultimo = n?._id ?? null;
    if (n && L.id === null && infoDe(n).tipo === "Animador") abrirPainel(n._id);
  });

  const api = {
    el: caixa,
    puxa,
    nota,
    instante,
    abrir: abrirPainel,
    fechar: fecharPainel,
    parar,
    ver,
    tocar,
    desenhar,
    estado: L,
    get aberta() {
      return !caixa.hidden && !!anim();
    },
    get grava() {
      return this.aberta && L.grava;
    },
    /** O que o Inspetor mostra: o valor que a animação dá a esta propriedade no instante atual, ou undefined. */
    valor: (id, prop) => (L.ve ? valorAgora(id, prop) : undefined),
    tipoDa: (id, prop) => esquemaDa({ no: doc().caminho(L.id, id), prop, chaves: [] }),
    serve: (id, e) => id !== L.id && ANIMAVEL.has(e.tipo),
    temChave: (id, prop) => {
      const a = anim();
      const i = a ? pistaDe(a, id, prop) : -1;
      return i < 0 ? null : a.pistas[i].chaves.some((k) => Math.abs(k.t - L.t) < PERTO);
    },
    chave,
    /** A cena mudou numa propriedade que a animação também muda: até se mudar de instante, vale o que se vê. */
    mexeu(id, prop, valor) {
      const a = L.ve && anim();
      if (a && pistaDe(a, id, prop) >= 0) L.mexidos.set(id + "|" + prop, valor);
    },
  };
  return api;
}
