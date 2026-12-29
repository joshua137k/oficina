// A vista 2D das cenas de interface: corre dentro da vista (vista.js), com o motor do projeto, e não tem 3D por trás.
// O que se arrasta é o próprio HTML que o jogo mostra, dentro de uma moldura com o tamanho de um aparelho. As outras molduras são cópias.
export const APARELHOS = {
  // zona: o que o recorte da câmara e os cantos tapam, em px (cima, direita, baixo, esquerda)
  pc: { nome: "PC", tamanho: [1280, 720], zona: [0, 0, 0, 0], sitio: [0, 0] },
  deitado: {
    nome: "Telemóvel deitado",
    tamanho: [844, 390],
    zona: [0, 47, 21, 47],
    sitio: [1360, 0],
  },
  alto: {
    nome: "Telemóvel ao alto",
    tamanho: [390, 844],
    zona: [47, 0, 34, 0],
    sitio: [1360, 480],
  },
  tablet: { nome: "Tablet", tamanho: [1180, 820], zona: [24, 0, 20, 0], sitio: [0, 810] },
};
const PEGAS = [
  [0, 0],
  [1, 0],
  [2, 0],
  [2, 1],
  [2, 2],
  [1, 2],
  [0, 2],
  [0, 1],
];
const CURSOR = ["nwse-resize", "ns-resize", "nesw-resize", "ew-resize"];
const PASSO = 8;
const IMAN = 6; // passo de encaixe (px da interface) e distância a que uma guia puxa (px do ecrã)

/** ctx: { C, arvore, nos, vista, cores, donoDe, encaixe(): boolean } */
export function criarVista2D({ C, arvore, nos, vista, cores, donoDe, encaixe }) {
  const div = (css) => {
    const e = document.createElement("div");
    e.style.cssText = css;
    return e;
  };
  const palco = div(
    "position:fixed;inset:0;overflow:hidden;background:#1b1f26;z-index:5;display:none",
  );
  const mesa = div("position:absolute;left:0;top:0;transform-origin:0 0");
  const tela = document.createElement("canvas");
  const g = tela.getContext("2d");
  tela.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;outline:none;touch-action:none";
  tela.tabIndex = 0;
  tela.setAttribute("aria-label", "Interface: as setas movem o que está escolhido");
  palco.append(mesa, tela);
  document.body.append(palco);
  // no editor a interface não recebe o rato: quem o recebe é o editor. No 3D, as janelas ficam fechadas, como no jogo
  const regra = document.createElement("style");
  regra.textContent =
    ".motor-letreiros *{pointer-events:none!important}.uc-no{transition:none!important}body:not(.vista-2d) .uc-janela{display:none!important}body.sem-interface:not(.vista-2d) .motor-letreiros{display:none!important}";
  document.head.append(regra);

  // os controlos de toque do jogo: desenham-se nos aparelhos de toque, para se ver o que tapam
  let toque = null;
  Promise.all([
    fetch(new URL("projeto.json", document.baseURI)).then((r) => r.json()),
    import(new URL("motor/core/input.js", document.baseURI).href),
  ])
    .then(([p, I]) => {
      const t = "toque" in p ? p.toque : C.PROJETO?.toque;
      if (!t || !I.lugarDoBotao) return;
      toque = [
        ...(t.alavanca === false ? [] : [{ nome: "alavanca", lado: "e", l: I.LUGAR_DA_ALAVANCA }]),
        ...(t.botoes ?? []).map((b, i) => ({ nome: b.nome, lado: "d", l: I.lugarDoBotao(i) })),
      ];
      sujo = true;
    })
    .catch(() => {}); // sem projeto.json não há controlos para mostrar

  const molduras = Object.fromEntries(
    Object.entries(APARELHOS).map(([k, a]) => {
      const m = div(
        `position:absolute;left:${a.sitio[0]}px;top:${a.sitio[1]}px;width:${a.tamanho[0]}px;height:${a.tamanho[1]}px;overflow:hidden;background:#3b4656`,
      );
      ["cima", "direita", "baixo", "esquerda"].forEach((l, i) =>
        m.style.setProperty("--uc-" + l, a.zona[i] + "px"),
      );
      mesa.append(m);
      return [k, m];
    }),
  );
  let raiz = null;
  let ativo = false;
  let qual = "pc";
  let todos = false;
  let k = 1;
  let px = 0;
  let py = 0;
  let mexida = false;
  let sel = [];
  let sobre = null;
  let gesto = null;
  let guias = [];
  let sujo = true;
  let espaco = false;

  // ---------- onde está cada coisa (px do ecrã) ----------
  const ret = (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top, l: r.width, a: r.height };
  };
  const caixaDe = (n) => (n?.el?.isConnected ? ret(n.el) : { x: 0, y: 0, l: 0, a: 0 });
  /** Quantos px do ecrã são um px da interface. */
  const escala = () => k * (parseFloat(raiz?._dentro?.style.zoom) || 1);
  /** A zona do pai em que um nó se prende. */
  function casaDe(n) {
    const p = n.el.offsetParent;
    if (!p) return caixaDe(raiz);
    const r = ret(p);
    const u = escala();
    const [e, c] = [p.clientLeft * u, p.clientTop * u];
    return {
      x: r.x + e,
      y: r.y + c,
      l: p.clientWidth * (r.l / (p.offsetWidth || 1)),
      a: p.clientHeight * (r.a / (p.offsetHeight || 1)),
    };
  }
  const daCena = () => sel.map((i) => nos.get(i)).filter((n) => n?.el && n !== raiz);
  const emFila = (n) => !!n._paiUi?.fluem;
  function emCima(x, y) {
    let quem = null;
    (function ver(n) {
      const r = caixaDe(n);
      if (n.el && !r.l && !r.a) return;
      if (n !== raiz && r.l && x >= r.x && x <= r.x + r.l && y >= r.y && y <= r.y + r.a) quem = n;
      n.filhos.forEach(ver);
    })(raiz);
    return donoDe(quem);
  }
  const contem = (n, x, y) => {
    const r = caixaDe(n);
    return x >= r.x && x <= r.x + r.l && y >= r.y && y <= r.y + r.a;
  };

  // ---------- molduras ----------
  const zonaVista = () =>
    Object.keys(APARELHOS)
      .filter((a) => todos || a === qual)
      .map((a) => {
        const { sitio, tamanho } = APARELHOS[a];
        const [x, y] = todos ? sitio : [0, 0];
        return [x, y, x + tamanho[0], y + tamanho[1]];
      })
      .reduce((s, q) => [
        Math.min(s[0], q[0]),
        Math.min(s[1], q[1]),
        Math.max(s[2], q[2]),
        Math.max(s[3], q[3]),
      ]);
  function porMesa() {
    mesa.style.transform = `translate(${px}px, ${py}px) scale(${k})`;
    sujo = true;
  }
  function enquadrar(n = null) {
    const L = palco.clientWidth;
    const A = palco.clientHeight;
    if (!L || !A) return;
    if (n) {
      const r = caixaDe(n);
      const [x, y, l, a] = [(r.x - px) / k, (r.y - py) / k, r.l / k, r.a / k];
      k = Math.min(4, (L - 160) / (l || 1), (A - 160) / (a || 1));
      px = L / 2 - (x + l / 2) * k;
      py = A / 2 - (y + a / 2) * k;
      mexida = true;
      return porMesa();
    }
    const [x0, y0, x1, y1] = zonaVista();
    k = Math.min((L - 48) / (x1 - x0), (A - 68) / (y1 - y0), 2);
    px = (L - (x1 - x0) * k) / 2 - x0 * k;
    py = (A + 20 - (y1 - y0) * k) / 2 - y0 * k;
    mexida = false;
    porMesa();
  }
  function porMolduras() {
    for (const [a, m] of Object.entries(molduras)) {
      m.style.display = todos || a === qual ? "" : "none";
      if (a !== qual) m.replaceChildren();
      [m.style.left, m.style.top] = (todos ? APARELHOS[a].sitio : [0, 0]).map((v) => v + "px");
    }
    const u = arvore.camadaUi();
    molduras[qual].replaceChildren(u); // sem a cópia que lá estivesse
    u.style.position = "absolute";
    raiz?._escala?.();
    aCopiar = true;
  }
  let aCopiar = false;
  function copiarParaAsOutras() {
    aCopiar = false;
    if (!todos || !raiz) return;
    for (const [a, m] of Object.entries(molduras))
      if (a !== qual) {
        const c = arvore.camadaUi().cloneNode(true);
        const e = c.querySelector(".uc-ecra.ui-raiz > .uc-dentro");
        const [l, h] = APARELHOS[a].tamanho;
        if (e && C.escalaDoEcra) e.style.zoom = C.escalaDoEcra(raiz, l, h);
        m.replaceChildren(c);
      }
  }
  new MutationObserver(() => {
    aCopiar = sujo = true;
  }).observe(arvore.camadaUi(), {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  new ResizeObserver(() => {
    if (!ativo) return;
    const d = Math.min(devicePixelRatio || 1, 2);
    tela.width = palco.clientWidth * d;
    tela.height = palco.clientHeight * d;
    mexida ? (sujo = true) : enquadrar();
  }).observe(palco);

  // ---------- mudar ----------
  const inteiro = (v) => Math.round(v);
  const PROPS = ["desvio", "medida"];
  const copia = (n) => Object.fromEntries(PROPS.map((p) => [p, [...n[p]]]));
  function por(n, o) {
    for (const [p, v] of Object.entries(o))
      if (JSON.stringify(n[p]) !== JSON.stringify(v)) n.definir(p, v);
    vista.ao.transformar?.(n._id, copia(n), false);
    sujo = true;
  }
  function acabou(l, nome) {
    const m = l
      .map(({ n, antes }) => ({
        id: n._id,
        props: Object.fromEntries(
          PROPS.filter((p) => JSON.stringify(n[p]) !== JSON.stringify(antes[p])).map((p) => [
            p,
            [...n[p]],
          ]),
        ),
      }))
      .filter((x) => Object.keys(x.props).length);
    vista.ao.mudouProps?.(m, nome);
  }
  /** Muda o desvio de um nó para ele andar (dx, dy) px da interface. */
  function andar(n, antes, dx, dy) {
    const { x, y, larga, alta } = C.lugarDe(n.canto);
    return {
      desvio: [
        larga ? antes.desvio[0] : inteiro(antes.desvio[0] + (x === 2 ? -dx : dx)),
        alta ? antes.desvio[1] : inteiro(antes.desvio[1] + (y === 2 ? -dy : dy)),
      ],
    };
  }
  /** Estica um nó pela pega (h, v), 0 início, 1 nada, 2 fim: o lado oposto não se mexe. */
  function esticar(n, ini, [h, v], dx, dy) {
    const s = C.lugarDe(n.canto);
    const o = { desvio: [...ini.antes.desvio], medida: [...ini.antes.medida] };
    const casa = ini.casa;
    const fila = emFila(n);
    [
      [h, dx, s.x, s.larga, 0],
      [v, dy, s.y, s.alta, 1],
    ].forEach(([lado, d, preso, estica, i]) => {
      if (lado === 1) return;
      if (estica && !fila) {
        o.desvio[i] = inteiro(ini.antes.desvio[i] + (lado === 0 ? d : -d));
        return;
      }
      const min = Math.max(4, n.minimo[i]);
      const max = n.maximo[i] || Infinity;
      const era = ini.tamanho[i];
      const novo = Math.max(min, Math.min(max, inteiro(era + (lado === 0 ? -d : d))));
      const dif = novo - era;
      o.medida[i] = n.percento ? +((novo / casa[i]) * 100).toFixed(1) : novo;
      if (fila) return;
      if (preso === 0 && lado === 0) o.desvio[i] = inteiro(ini.antes.desvio[i] - dif);
      if (preso === 2 && lado === 2) o.desvio[i] = inteiro(ini.antes.desvio[i] - dif);
      if (preso === 1)
        o.desvio[i] = inteiro(ini.antes.desvio[i] + (lado === 2 ? dif / 2 : -dif / 2));
    });
    return o;
  }

  // ---------- guias de alinhamento ----------
  function linhasPara(n, menos) {
    const casa = casaDe(n);
    const X = [casa.x, casa.x + casa.l / 2, casa.x + casa.l];
    const Y = [casa.y, casa.y + casa.a / 2, casa.y + casa.a];
    for (const f of n._paiUi?.filhos ?? []) {
      if (menos.has(f)) continue;
      const r = caixaDe(f);
      if (r.l) {
        X.push(r.x, r.x + r.l / 2, r.x + r.l);
        Y.push(r.y, r.y + r.a / 2, r.y + r.a);
      }
    }
    return { X, Y };
  }
  function puxar(pontos, linhas) {
    let d = IMAN;
    let onde = null;
    for (const p of pontos)
      for (const l of linhas)
        if (Math.abs(l - p) < Math.abs(d)) {
          d = l - p;
          onde = l;
        }
    return onde === null ? null : { d, onde };
  }

  // ---------- arrastar ----------
  function comecarMover(x, y) {
    const l = daCena().filter(
      (n) =>
        !sel.some((i) => {
          for (let p = n.pai; p; p = p.pai) if (p._id === i) return true;
          return false;
        }),
    );
    if (!l.length) return null;
    if (emFila(l.at(-1))) return { tipo: "ordem", n: l.at(-1), x, y, indice: null };
    const livres = l.filter((n) => !emFila(n)).map((n) => ({ n, antes: copia(n) }));
    const p = livres.at(-1).n;
    return {
      tipo: "mover",
      l: livres,
      p,
      r: caixaDe(p),
      linhas: linhasPara(p, new Set(livres.map((q) => q.n))),
      x,
      y,
    };
  }
  function mover(q, x, y, solto) {
    let dx = x - q.x;
    let dy = y - q.y;
    const u = escala();
    guias = [];
    if (!solto) {
      const r = q.r;
      const h = puxar([r.x + dx, r.x + dx + r.l / 2, r.x + dx + r.l], q.linhas.X);
      const v = puxar([r.y + dy, r.y + dy + r.a / 2, r.y + dy + r.a], q.linhas.Y);
      if (h) {
        dx += h.d;
        guias.push(["x", h.onde]);
      } else if (encaixe()) dx = Math.round(dx / u / PASSO) * PASSO * u;
      if (v) {
        dy += v.d;
        guias.push(["y", v.onde]);
      } else if (encaixe()) dy = Math.round(dy / u / PASSO) * PASSO * u;
    }
    for (const { n, antes } of q.l) por(n, andar(n, antes, dx / u, dy / u));
  }
  function medir(q, x, y, solto) {
    const u = escala();
    const [h, v] = q.pega;
    let dx = x - q.x;
    let dy = y - q.y;
    guias = [];
    if (!solto) {
      const r = q.r;
      const a =
        h === 1 || emFila(q.n) ? null : puxar([(h === 0 ? r.x : r.x + r.l) + dx], q.linhas.X);
      const b =
        v === 1 || emFila(q.n) ? null : puxar([(v === 0 ? r.y : r.y + r.a) + dy], q.linhas.Y);
      if (a) {
        dx += a.d;
        guias.push(["x", a.onde]);
      } else if (encaixe()) dx = Math.round(dx / u / PASSO) * PASSO * u;
      if (b) {
        dy += b.d;
        guias.push(["y", b.onde]);
      } else if (encaixe()) dy = Math.round(dy / u / PASSO) * PASSO * u;
    }
    por(q.n, esticar(q.n, q, q.pega, dx / u, dy / u));
  }
  // dentro de um contentor não se escolhe o sítio, escolhe-se a ordem
  function ordenar(q, x, y) {
    const irmaos = q.n._paiUi.filhos.filter((f) => f !== q.n && f.el && caixaDe(f).l);
    const deitado = q.n._paiUi instanceof C.Linha;
    const grelha = q.n._paiUi instanceof C.Grelha;
    let i = irmaos.findIndex((f) => {
      const r = caixaDe(f);
      return grelha
        ? y < r.y + r.a && x < r.x + r.l / 2
        : deitado
          ? x < r.x + r.l / 2
          : y < r.y + r.a / 2;
    });
    if (i < 0) i = irmaos.length;
    const f = irmaos[i];
    const ult = irmaos.at(-1);
    const r = f ? caixaDe(f) : ult && caixaDe(ult);
    q.indice = f ? q.n._paiUi.filhos.indexOf(f) : q.n._paiUi.filhos.length;
    q.risco =
      r &&
      (deitado || grelha
        ? [f ? r.x - 3 : r.x + r.l + 3, r.y, 0, r.a]
        : [r.x, f ? r.y - 3 : r.y + r.a + 3, r.l, 0]);
    sujo = true;
  }
  const pegaEm = (x, y) => {
    const n = sel.length === 1 ? daCena()[0] : null;
    if (!n) return null;
    const r = caixaDe(n);
    if (!r.l) return null;
    const p = PEGAS.find(
      ([h, v]) =>
        pegaServe(n, h, v) && Math.hypot(r.x + (r.l * h) / 2 - x, r.y + (r.a * v) / 2 - y) < 8,
    );
    return p ? { n, p } : null;
  };
  const pegaServe = (n, h, v) => !emFila(n) || (h > 0 && v > 0);

  tela.addEventListener("pointerdown", (e) => {
    focus();
    tela.focus({ preventScroll: true });
    const x = e.offsetX;
    const y = e.offsetY;
    tela.setPointerCapture(e.pointerId);
    e.preventDefault();
    if (e.button === 1 || (e.button === 0 && (espaco || e.altKey))) {
      gesto = { tipo: "pan", x, y, px, py };
      return;
    }
    const nome = Object.keys(APARELHOS).find((a) => {
      const q = etiquetas[a];
      return q && x >= q[0] && x <= q[0] + q[2] && y >= q[1] && y <= q[1] + q[3];
    });
    const outra =
      todos && Object.keys(molduras).find((a) => a !== qual && contem({ el: molduras[a] }, x, y));
    if (e.button === 0 && (nome || outra)) return void vista.aparelho({ qual: nome ?? outra });
    const alvo = emCima(x, y);
    if (e.button === 2) {
      gesto = { tipo: "menu", id: alvo?._id ?? null };
      return;
    }
    if (e.button) return;
    const p = pegaEm(x, y);
    if (p) {
      const r = caixaDe(p.n);
      const u = escala();
      const casa = casaDe(p.n);
      gesto = {
        tipo: "medir",
        n: p.n,
        pega: p.p,
        l: [{ n: p.n, antes: copia(p.n) }],
        antes: copia(p.n),
        tamanho: [r.l / u, r.a / u],
        casa: [casa.l / u, casa.a / u],
        r,
        linhas: linhasPara(p.n, new Set([p.n])),
        x,
        y,
      };
      return;
    }
    if (e.shiftKey || e.ctrlKey) {
      vista.ao.escolher?.(alvo?._id ?? null, true);
      return;
    }
    const jaEsta = daCena().some((n) => contem(n, x, y));
    if (!jaEsta) {
      escolher(alvo ? [alvo._id] : []);
      vista.ao.escolher?.(alvo?._id ?? null, false);
    }
    gesto = { tipo: "clique", x, y, alvo: jaEsta ? alvo : null };
  });
  tela.addEventListener("pointermove", (e) => {
    const x = e.offsetX;
    const y = e.offsetY;
    const q = gesto;
    if (!q) {
      const p = pegaEm(x, y);
      const n = p ? null : emCima(x, y);
      if (n !== sobre) {
        sobre = n;
        sujo = true;
      }
      tela.style.cursor = espaco ? "grab" : p ? CURSOR[PEGAS.indexOf(p.p) % 4] : "";
      return;
    }
    if (q.tipo === "pan") {
      px = q.px + x - q.x;
      py = q.py + y - q.y;
      mexida = true;
      return porMesa();
    }
    if (q.tipo === "clique" && Math.hypot(x - q.x, y - q.y) > 3) {
      const m = comecarMover(q.x, q.y);
      if (!m) return;
      gesto = m;
    }
    if (gesto.tipo === "mover") mover(gesto, x, y, e.ctrlKey);
    else if (gesto.tipo === "medir") medir(gesto, x, y, e.ctrlKey);
    else if (gesto.tipo === "ordem") ordenar(gesto, x, y);
  });
  tela.addEventListener("pointerup", (e) => {
    const q = gesto;
    gesto = null;
    guias = [];
    sujo = true;
    if (!q) return;
    if (q.tipo === "menu")
      vista.ao.menu?.(q.id, e.clientX, e.clientY, vista.sitioEm(e.clientX, e.clientY));
    if (q.tipo === "clique" && q.alvo && !(sel.length === 1 && sel[0] === q.alvo._id)) {
      escolher([q.alvo._id]);
      vista.ao.escolher?.(q.alvo._id, false);
    }
    if (q.tipo === "mover")
      acabou(q.l, q.l.length > 1 ? `Mover ${q.l.length} nós` : "Mover " + q.p.nome);
    if (q.tipo === "medir") acabou(q.l, "Mudar o tamanho de " + q.n.nome);
    if (q.tipo === "ordem" && q.indice !== null) porOrdem(q.n, q.indice);
  });
  const porOrdem = (n, i) => {
    const dono = donoDe(n._paiUi);
    if (dono === n._paiUi) vista.ao.ordenou?.(n._id, dono._id, i);
  };
  const cancelar = () => {
    const q = gesto;
    gesto = null;
    guias = [];
    sujo = true;
    for (const { n, antes } of q?.l ?? []) por(n, antes);
    if (q?.l) vista.ao.mudouProps?.([], "");
  };
  tela.addEventListener("pointercancel", cancelar);
  tela.addEventListener("dblclick", () => {
    if (sel.length) enquadrar(nos.get(sel.at(-1)));
  });
  tela.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const n = Math.max(0.05, Math.min(8, k * Math.exp(-e.deltaY * 0.0014)));
      px = e.offsetX - ((e.offsetX - px) * n) / k;
      py = e.offsetY - ((e.offsetY - py) * n) / k;
      k = n;
      mexida = true;
      porMesa();
      vista.ao.modo2d?.(estado());
    },
    { passive: false },
  );
  let espera = 0;
  let seguidas = null;
  const largarSetas = () => {
    clearTimeout(espera);
    const l = seguidas;
    seguidas = null;
    if (l) acabou(l, l.length > 1 ? `Mover ${l.length} nós` : "Mover " + l[0].n.nome);
  };
  /** true: a tecla era para aqui. */
  function tecla(e) {
    if (!ativo) return false;
    if (e.code === "Space") {
      espaco = true;
      tela.style.cursor = "grab";
      e.preventDefault();
      return true;
    }
    if (e.code === "Escape" && gesto) {
      cancelar();
      return true;
    }
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      e.code
    ];
    if (!d || e.ctrlKey || e.altKey) return false;
    e.preventDefault();
    const l = daCena();
    const n = l.at(-1);
    if (!n) return true;
    if (emFila(n)) {
      const irmaos = n._paiUi.filhos;
      const i = irmaos.indexOf(n);
      const s = d[0] + d[1];
      if (!e.repeat && irmaos[i + s]) porOrdem(n, s > 0 ? i + 2 : i - 1);
      return true;
    }
    seguidas ??= l.filter((q) => !emFila(q)).map((q) => ({ n: q, antes: copia(q) }));
    const f = e.shiftKey ? 10 : 1;
    for (const { n: q } of seguidas) por(q, andar(q, copia(q), d[0] * f, d[1] * f));
    clearTimeout(espera);
    espera = setTimeout(largarSetas, 500);
    return true;
  }
  addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      espaco = false;
      tela.style.cursor = "";
    }
  });

  // ---------- desenhar por cima ----------
  const etiquetas = {};
  let quantos = 0;
  const caixa = (r, cor, larg = 1, traco = []) => {
    g.strokeStyle = cor;
    g.lineWidth = larg;
    g.setLineDash(traco);
    g.strokeRect(
      Math.round(r.x) + 0.5,
      Math.round(r.y) + 0.5,
      Math.round(r.l) - 1,
      Math.round(r.a) - 1,
    );
    g.setLineDash([]);
  };
  function risco(x0, y0, x1, y1, cor, larg = 1, traco = []) {
    g.strokeStyle = cor;
    g.lineWidth = larg;
    g.setLineDash(traco);
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
    g.setLineDash([]);
  }
  function legenda(t, x, y, cor = "#fff", fundo = "#14181fe8") {
    g.font = "600 11px 'Segoe UI', system-ui, sans-serif";
    const l = g.measureText(t).width;
    x = Math.max(2, Math.min(x, palco.clientWidth - l - 12));
    g.fillStyle = fundo;
    g.fillRect(x, y, l + 10, 17);
    g.fillStyle = cor;
    g.textBaseline = "middle";
    g.fillText(t, x + 5, y + 9);
    return [x, y, l + 10, 17];
  }
  function desenhar() {
    if (!ativo) return;
    if (aCopiar) copiarParaAsOutras();
    if (!sujo) return;
    sujo = false;
    if (quantos !== nos.size) {
      quantos = nos.size;
      vista.ao.modo2d?.(estado());
    }
    const d = Math.min(devicePixelRatio || 1, 2);
    const L = palco.clientWidth;
    const A = palco.clientHeight;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, L, A);
    for (const [a, m] of Object.entries(molduras)) {
      delete etiquetas[a];
      if (m.style.display === "none") continue;
      const r = ret(m);
      const i = APARELHOS[a];
      const [c, di, b, e] = i.zona.map((v) => v * k);
      const este = a === qual;
      caixa({ x: r.x - 1, y: r.y - 1, l: r.l + 2, a: r.a + 2 }, este ? "#a9b1bf" : "#59616f");
      if (c + di + b + e)
        caixa({ x: r.x + e, y: r.y + c, l: r.l - e - di, a: r.a - c - b }, "#ffffff40", 1, [3, 4]);
      if (a !== "pc")
        for (const {
          nome,
          lado,
          l: [h, v, t],
        } of toque ?? []) {
          const s = t * k;
          const x =
            lado === "e" ? r.x + Math.max(h, i.zona[3]) * k : r.x + r.l - (h + i.zona[1] + t) * k;
          const y = r.y + r.a - (v + t) * k;
          g.beginPath();
          g.arc(x + s / 2, y + s / 2, s / 2, 0, 7);
          g.fillStyle = "#0e122261";
          g.fill();
          g.strokeStyle = "#ffffff80";
          g.lineWidth = 1;
          g.setLineDash([4, 4]);
          g.stroke();
          g.setLineDash([]);
          if (s > 34) {
            g.font = "600 10px 'Segoe UI', system-ui, sans-serif";
            g.fillStyle = "#ffffffc0";
            g.textAlign = "center";
            g.textBaseline = "middle";
            g.fillText(nome, x + s / 2, y + s / 2, s - 6);
            g.textAlign = "start";
          }
        }
      etiquetas[a] = legenda(
        `${i.nome}  ${i.tamanho.join(" × ")}${este && todos ? "  (a editar)" : ""}`,
        r.x,
        r.y - 21,
        este ? "#e6e9ef" : "#a9b1bf",
        "#22262e",
      );
    }
    if (!raiz) return;
    if (sobre?.el && !gesto && !sel.includes(sobre._id)) caixa(caixaDe(sobre), cores.livre);
    const l = daCena();
    for (const n of l) {
      const r = caixaDe(n);
      if (!r.l) continue;
      const p = n._paiUi;
      if (p && p !== raiz && l.length === 1) caixa(caixaDe(p), cores.sel, 1, [4, 4]);
      caixa(r, cores.sel, 2);
      if (l.length > 1) continue;
      const u = escala();
      if (!emFila(n)) {
        // a que lados está preso, e a que distância
        const casa = casaDe(n);
        const s = C.lugarDe(n.canto);
        const my = r.y + r.a / 2;
        const mx = r.x + r.l / 2;
        const tr = [2, 3];
        const h = (x0, x1, v) => {
          if (Math.abs(x1 - x0) < 2) return;
          risco(x0, my, x1, my, cores.fisica, 1, tr);
          if (Math.abs(x1 - x0) > 34) legenda(String(v), (x0 + x1) / 2 - 10, my - 9, cores.fisica);
        };
        const v = (y0, y1, t) => {
          if (Math.abs(y1 - y0) < 2) return;
          risco(mx, y0, mx, y1, cores.fisica, 1, tr);
          if (Math.abs(y1 - y0) > 26) legenda(String(t), mx - 10, (y0 + y1) / 2 - 9, cores.fisica);
        };
        if (s.larga || s.x === 0) h(casa.x, r.x, n.desvio[0]);
        if (s.larga || s.x === 2) h(r.x + r.l, casa.x + casa.l, n.desvio[0]);
        if (s.alta || s.y === 0) v(casa.y, r.y, n.desvio[1]);
        if (s.alta || s.y === 2) v(r.y + r.a, casa.y + casa.a, n.desvio[1]);
      }
      for (const [h, v] of PEGAS)
        if (pegaServe(n, h, v)) {
          const x = r.x + (r.l * h) / 2;
          const y = r.y + (r.a * v) / 2;
          g.fillStyle = "#14181f";
          g.fillRect(x - 4.5, y - 4.5, 9, 9);
          g.strokeStyle = cores.sel;
          g.lineWidth = 1.5;
          g.strokeRect(x - 4.5, y - 4.5, 9, 9);
        }
      legenda(
        `${n.nome}  ${inteiro(r.l / u)} × ${inteiro(r.a / u)}`,
        r.x,
        r.y + r.a + 8 > A - 18 ? r.y - 24 : r.y + r.a + 8,
      );
    }
    for (const [e, o] of guias)
      e === "x"
        ? risco(Math.round(o) + 0.5, 0, Math.round(o) + 0.5, A, cores.ativo)
        : risco(0, Math.round(o) + 0.5, L, Math.round(o) + 0.5, cores.ativo);
    if (gesto?.tipo === "ordem" && gesto.risco) {
      const [x, y, l2, a] = gesto.risco;
      risco(x, y, x + l2, y + a, cores.ativo, 3);
    }
  }

  const estado = () => (ativo ? { qual, todos, zoom: Math.round(k * 100), nos: nos.size } : null);
  function escolher(ids) {
    largarSetas();
    sel = ids;
    sujo = true;
  }
  return {
    get ativo() {
      return ativo;
    },
    estado,
    escolher,
    desenhar,
    tecla,
    enquadrar,
    /** Uma cena acabou de ser montada: é de interface? */
    entrar(r) {
      const era = ativo;
      gesto = null;
      guias = [];
      sobre = null;
      seguidas = null;
      raiz = r;
      ativo = !!(C.NoDeInterface && C.lugarDe && r instanceof C.NoDeInterface);
      palco.style.display = ativo ? "" : "none";
      document.body.classList.toggle("vista-2d", ativo);
      const u = arvore.camadaUi();
      if (ativo) {
        porMolduras();
        if (!era) {
          tela.width = 0;
        }
        if (!era || !mexida) enquadrar();
        sujo = true;
      } else if (u.parentNode !== document.body) {
        document.body.append(u);
        u.style.position = "fixed";
      }
      if (ativo || era) vista.ao.modo2d?.(estado());
      return ativo;
    },
    /** Qual o aparelho em que se edita, e se se veem todos ao mesmo tempo. */
    aparelho({ qual: q = qual, todos: t = todos } = {}) {
      if (!APARELHOS[q])
        throw new Error(`aparelho desconhecido: «${q}». Há: ${Object.keys(APARELHOS).join(", ")}`);
      const mudou = q !== qual || t !== todos;
      qual = q;
      todos = !!t;
      if (ativo) {
        porMolduras();
        if (mudou) enquadrar();
        vista.ao.modo2d?.(estado());
      }
      return estado();
    },
    /** Este sítio do ecrã em px da interface, a contar do canto da cena. */
    sitioEm(x, y) {
      const r = raiz?._dentro ? ret(raiz._dentro) : caixaDe(raiz);
      const u = escala();
      return [inteiro((x - r.x) / u), inteiro((y - r.y) / u)];
    },
    sujar() {
      sujo = true;
    },
  };
}
