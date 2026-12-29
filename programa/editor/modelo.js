// O visualizador de modelos 3D: malhas, materiais, esqueleto, animações e triângulos de um .glb ou .gltf.
// Corre num iframe, na origem isolada do projeto, com o motor da Oficina. Assim abre modelos mesmo em projetos sem motor.
import { criarJogo } from "./oficina-motor/index.js";
import { carregarGltf, interpretarGltf } from "./oficina-motor/r3d/gltf.js";
import { ossosDe, porNoEsqueleto } from "./esqueleto.js";
const ENSAIO = "(a ver)";
const dizer = (m) => parent !== window && parent.postMessage(m, "*");
const ficheiro = new URLSearchParams(location.search).get("f") ?? "";
const el = (t, a = {}, ...f) => {
  const [n, ...c] = t.split(".");
  const e = document.createElement(n || "div");
  if (c.length) e.className = c.join(" ");
  for (const [k, v] of Object.entries(a))
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  e.append(...f.filter(Boolean));
  return e;
};
const n0 = (v) => Math.round(v).toLocaleString("pt-PT");
const n2 = (v) =>
  (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toPrecision(2)).replace(
    ".",
    ",",
  );
const palco = el("div.palco");
const painel = el("aside.painel", { "aria-label": "Sobre o modelo" });
const estado = el("p.estado", { role: "status" }, "A abrir o modelo…");
document.body.append(palco, painel);
painel.append(estado);

const canvas = el("canvas.tela");
palco.append(canvas);
const jogo = await criarJogo({ modo: "3d", fisica: false, maxDpr: 2, canvas });
const { render } = jogo;
const cam = render.camara;
render.ambiente = { ceu: "#aab6c8", chao: "#565250" };
Object.assign(render.sol, {
  direcao: [-0.5, -1, -0.6],
  cor: "#ffffff",
  intensidade: 1.1,
  sombra: false,
});

let g;
try {
  g = await carregarGltf(
    new URL(ficheiro.split("/").map(encodeURIComponent).join("/"), document.baseURI).href,
  );
} catch (e) {
  estado.textContent = "Não consegui abrir este modelo: " + e.message;
  estado.classList.add("erro");
  throw e;
}

// ---------- contas ----------
const usos = g.ordem.filter((i) => g.nos[i].malha >= 0);
const partesDe = usos.flatMap((i) =>
  g.malhas[g.nos[i].malha].map((prim, k, l) => ({
    no: i,
    prim,
    nome: g.nos[i].nome || `malha ${g.nos[i].malha + 1}`,
    parte: l.length > 1 ? k + 1 : 0,
    tri: prim.geo.indices.length / 3,
    ver: prim.geo.posicao.length / 3,
  })),
);
const tri = partesDe.reduce((s, p) => s + p.tri, 0);
const ver = partesDe.reduce((s, p) => s + p.ver, 0);
const juntas = [...new Set(g.peles.flatMap((p) => p.juntas))];
const nomesAnim = Object.keys(g.animacoes);
const mats = [...new Set(partesDe.map((p) => p.prim.material))];
const imagens = [
  ...new Set(mats.flatMap((m) => [m.imagem, m.imagemNormais, m.imagemRugosidade]).filter(Boolean)),
];
const memoria = imagens.reduce((s, i) => s + i.width * i.height * 4 * (4 / 3), 0) / 1048576;

// ---------- desenho: a mesma malha, vista de quatro maneiras ----------
const LIMITE_ARAME = 600000;
const doModo = {
  normal: () =>
    render.modelo(g, { mapas: mats.some((m) => m.imagemNormais || m.imagemRugosidade) }),
  forma: () =>
    render.modelo(g, {
      material: render.material({ cor: "#c4c9d1", brilho: 0.25, duplaFace: true, nome: "forma" }),
    }),
  normais: () =>
    render.modelo(g, {
      material: render.material({
        duplaFace: true,
        nome: "normais",
        superficie:
          "void superficie(inout Superficie s){ s.emissivo = normalize(vNormal) * 0.5 + 0.5; s.cor = vec3(0.0); s.brilho = 0.0; }",
      }),
    }),
  arame: () => {
    // cada triângulo com vértices só seus: a cor leva a distância às arestas
    const abrir = (o) => {
      const n = o.indices.length;
      const tira = (a, k, T) => {
        if (!a) return a;
        const r = new T(n * k);
        for (let i = 0; i < n; i++)
          for (let j = 0; j < k; j++) r[i * k + j] = a[o.indices[i] * k + j];
        return r;
      };
      const cor = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        cor[i * 4 + (i % 3)] = 1;
        cor[i * 4 + 3] = 1;
      }
      return {
        posicao: tira(o.posicao, 3, Float32Array),
        normal: tira(o.normal, 3, Float32Array),
        uv: tira(o.uv, 2, Float32Array),
        ossos: tira(o.ossos, 4, Uint16Array),
        pesos: tira(o.pesos, 4, Float32Array),
        cor,
        indices: Uint32Array.from({ length: n }, (_, i) => i),
      };
    };
    const malhas = g.malhas.map((m) =>
      m.map((p) => ({ ...p, rigida: undefined, geo: abrir(p.geo) })),
    );
    return render.modelo(
      { ...g, malhas },
      {
        material: render.material({
          duplaFace: true,
          nome: "arame",
          superficie:
            "void superficie(inout Superficie s){ vec3 d = vCor.rgb / max(fwidth(vCor.rgb), vec3(1e-6)); vec3 w = fwidth(vCor.rgb); float cheio = 1.0 - smoothstep(0.12, 0.45, max(w.x, max(w.y, w.z))); float l = (1.0 - smoothstep(0.25, 1.1, min(d.x, min(d.y, d.z)))) * mix(0.3, 1.0, cheio); s.alfa = 1.0; s.cor = vec3(0.16, 0.18, 0.22) * (1.0 - l); s.emissivo = vec3(0.42, 0.5, 0.6) * l; s.brilho = 0.0; }",
        }),
      },
    );
  },
};
const feitos = {};
const escondidas = new Set();
let modelo = null;
let modo = null;
function porModo(m) {
  const antes = modelo;
  modelo = feitos[m] ??= doModo[m]();
  for (const o of Object.values(feitos))
    o._partes.forEach((p, i) => {
      p.obj.visivel = o === modelo && !escondidas.has(i);
    });
  modo = m;
  if (antes && antes !== modelo) {
    if (antes.animacao) {
      modelo.tocar(antes.animacao, { ciclo: anim.ciclo, velocidade: 0, fade: 0 });
      modelo.tempo = antes.tempo;
    } else modelo.parar();
  }
  modelo._atualizar();
  for (const b of document.querySelectorAll("[data-modo]"))
    b.setAttribute("aria-pressed", String(b.dataset.modo === m));
}

// ---------- animação: o tempo é daqui, para se poder parar e arrastar ----------
const anim = { nome: null, toca: false, ciclo: true, velocidade: 1 };
porModo("normal");
const caixa = modelo.limitesAtuais();
const tam = caixa.max.map((v, k) => v - caixa.min[k]);
const maior = Math.max(...tam, 1e-4);
const meio = caixa.max.map((v, k) => (v + caixa.min[k]) / 2);
function porTempo(t) {
  modelo.tempo = t;
  modelo._sujo = true;
  modelo._atualizar();
  tempo.value = t;
  leTempo.textContent = `${n2(t)} de ${n2(g.animacoes[anim.nome]?.duracao ?? 0)} s`;
}
function escolher(nome) {
  anim.nome = nome;
  anim.toca = !!nome;
  if (nome) {
    modelo.tocar(nome, { ciclo: true, velocidade: 0, fade: 0, reiniciar: true });
    tempo.max = g.animacoes[nome].duracao;
  } else modelo.parar();
  controlos.hidden = !nome;
  porTempo(0);
  if (!nome) modelo.parar();
  for (const b of lista.children)
    b.setAttribute("aria-pressed", String((b.dataset.nome ?? null) === nome));
  verToca();
}
const verToca = () => {
  btToca.textContent = anim.toca ? "Parar" : "Tocar";
};
const btToca = el(
  "button",
  {
    type: "button",
    onclick: () => {
      if (!anim.toca && modelo.tempo >= g.animacoes[anim.nome].duracao) porTempo(0);
      anim.toca = !anim.toca;
      verToca();
    },
  },
  "Parar",
);
const tempo = el("input", {
  type: "range",
  min: 0,
  max: 1,
  step: "any",
  value: 0,
  "aria-label": "Tempo da animação",
  oninput: () => {
    anim.toca = false;
    verToca();
    porTempo(+tempo.value);
  },
});
const leTempo = el("span.fraco");
const veloz = el(
  "select",
  { "aria-label": "Velocidade", onchange: () => (anim.velocidade = +veloz.value) },
  ...[0.1, 0.25, 0.5, 1, 2].map((v) =>
    el("option", { value: v, selected: v === 1 }, String(v).replace(".", ",") + "×"),
  ),
);
const repetir = el("input", {
  type: "checkbox",
  checked: true,
  onchange: () => (anim.ciclo = repetir.checked),
});
const lista = el(
  "div.lista",
  {},
  el(
    "button",
    { type: "button", "aria-pressed": "true", onclick: () => escolher(null) },
    "Pose de repouso",
  ),
  ...nomesAnim.map((n) =>
    el(
      "button",
      { type: "button", "data-nome": n, "aria-pressed": "false", onclick: () => escolher(n) },
      el("span", {}, n),
      el("small", {}, n2(g.animacoes[n].duracao) + " s"),
    ),
  ),
);
const controlos = el(
  "div.controlos",
  { hidden: true },
  tempo,
  el("div.linha", {}, btToca, veloz, el("label", {}, repetir, "Repetir"), leTempo),
);

/** Um cursor para ver uma forma do modelo. Não muda o ficheiro. @param {string} nome */
function linhaDaForma(nome) {
  const cursor = el("input", {
    type: "range",
    min: 0,
    max: 1,
    step: 0.01,
    value: modelo.pesoDaForma(nome),
    oninput: () => modelo.forma(nome, +cursor.value),
  });
  return el("li", {}, el("label", {}, el("span", {}, nome), cursor));
}

// ---------- câmara ----------
const orb = { volta: 0.6, subida: 0.28, dist: 1, alvo: [...meio] };
function enquadrar() {
  orb.volta = 0.6;
  orb.subida = 0.28;
  orb.alvo = [...meio];
  const a = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  const r = Math.hypot(...tam) / 2;
  orb.dist = Math.max(r * 1.15, 1e-3) / Math.sin(Math.atan(Math.tan(0.35) * Math.min(1, a)));
}
function porCam() {
  const c = Math.cos(orb.subida);
  cam.fov = 40;
  cam.ortografica = null;
  cam.perto = orb.dist * 0.01;
  cam.longe = orb.dist * 40 + maior * 4;
  cam.alvo = [...orb.alvo];
  cam.pos = [
    orb.alvo[0] + Math.sin(orb.volta) * c * orb.dist,
    orb.alvo[1] + Math.sin(orb.subida) * orb.dist,
    orb.alvo[2] + Math.cos(orb.volta) * c * orb.dist,
  ];
}
const dedos = new Map();
let abertura = 0;
canvas.style.touchAction = "none";
canvas.tabIndex = 0;
canvas.setAttribute("aria-label", "Modelo 3D. Setas rodam, mais e menos aproximam, F enquadra.");
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  dedos.set(e.pointerId, [e.clientX, e.clientY]);
  abertura = 0;
});
canvas.addEventListener("pointermove", (e) => {
  const d = dedos.get(e.pointerId);
  if (!d) return;
  const dx = e.clientX - d[0];
  const dy = e.clientY - d[1];
  dedos.set(e.pointerId, [e.clientX, e.clientY]);
  if (dedos.size === 2) {
    const [a, b] = [...dedos.values()];
    const q = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (abertura) orb.dist *= abertura / q;
    abertura = q;
    return;
  }
  if (e.buttons & 6 || e.shiftKey) {
    const k = (orb.dist * 0.73) / canvas.clientHeight;
    const s = Math.sin(orb.volta);
    const c = Math.cos(orb.volta);
    const v = Math.sin(orb.subida);
    orb.alvo[0] -= dx * k * c + dy * k * s * v;
    orb.alvo[2] += dx * k * s - dy * k * c * v;
    orb.alvo[1] += dy * k * Math.cos(orb.subida);
  } else {
    orb.volta -= dx * 0.008;
    orb.subida = Math.max(-1.5, Math.min(1.5, orb.subida + dy * 0.008));
  }
});
for (const t of ["pointerup", "pointercancel"])
  canvas.addEventListener(t, (e) => {
    dedos.delete(e.pointerId);
    abertura = 0;
  });
canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    orb.dist = Math.max(maior * 0.02, Math.min(maior * 60, orb.dist * Math.exp(e.deltaY * 0.0012)));
  },
  { passive: false },
);
addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("keydown", (e) => {
  const f = {
    ArrowLeft: () => (orb.volta -= 0.12),
    ArrowRight: () => (orb.volta += 0.12),
    ArrowUp: () => (orb.subida = Math.min(1.5, orb.subida + 0.1)),
    ArrowDown: () => (orb.subida = Math.max(-1.5, orb.subida - 0.1)),
    "+": () => (orb.dist *= 0.9),
    "-": () => (orb.dist *= 1.1),
    f: enquadrar,
    " ": () => anim.nome && btToca.click(),
  }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (f) {
    e.preventDefault();
    f();
  }
});

// ---------- chão: um quadrado do tamanho certo, com a medida escrita ----------
const passo = 10 ** Math.round(Math.log10(maior / 4));
const chao = render.criar(
  render.malha.plano(1, 1),
  render.material({
    transparente: true,
    duplaFace: true,
    brilho: 0,
    nome: "chao",
    uniforms: { uPasso: passo, uRaio: maior * 2.5, uMeio: [meio[0], meio[2]] },
    superficie:
      "uniform float uPasso, uRaio; uniform vec2 uMeio; void superficie(inout Superficie s){ vec2 p = vMundo.xz / uPasso, w = fwidth(p), d = abs(fract(p - 0.5) - 0.5) / max(w, vec2(1e-6)); float l = 1.0 - min(min(d.x, d.y), 1.0); s.cor = vec3(0.0); s.emissivo = vec3(0.6, 0.65, 0.72); s.brilho = 0.0; s.alfa = l * 0.35 * (1.0 - smoothstep(0.3, 1.0, distance(vMundo.xz, uMeio) / uRaio)); }",
  }),
  {
    sombra: false,
    pos: [meio[0], Math.min(0, caixa.min[1]), meio[2]],
    escala: [maior * 6, 1, maior * 6],
  },
);

// ---------- esqueleto por cima ----------
const tela = el("canvas.sobre");
const tinta = tela.getContext("2d");
palco.append(tela);
let comOssos = false;
let marcado = -1;
const ehOsso = new Set(juntas);
const onde = (i) => {
  const m = modelo._mundo;
  const o = i * 16;
  return render.projetar([m[o + 12], m[o + 13], m[o + 14]]);
};
function desenharOssos() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const d = Math.min(2, devicePixelRatio || 1);
  if (tela.width !== Math.round(w * d) || tela.height !== Math.round(h * d)) {
    tela.width = Math.round(w * d);
    tela.height = Math.round(h * d);
  }
  tinta.setTransform(d, 0, 0, d, 0, 0);
  tinta.clearRect(0, 0, w, h);
  if (comOssos) {
    tinta.lineCap = "round";
    tinta.beginPath();
    for (const i of juntas) {
      const p = g.nos[i].pai;
      if (!ehOsso.has(p)) continue;
      const a = { ...onde(p) };
      const b = onde(i);
      if (a.visivel && b.visivel) {
        tinta.moveTo(a.x, a.y);
        tinta.lineTo(b.x, b.y);
      }
    }
    for (const [w, c] of [
      [5, "#171a20"],
      [2.5, "#ffa64d"],
    ]) {
      tinta.lineWidth = w;
      tinta.strokeStyle = c;
      tinta.stroke();
    }
    tinta.fillStyle = "#fff";
    for (const i of juntas) {
      const p = onde(i);
      if (p.visivel) {
        tinta.beginPath();
        tinta.arc(p.x, p.y, 2.5, 0, 7);
        tinta.fill();
      }
    }
  }
  if (marcado >= 0) {
    const p = onde(marcado);
    if (p.visivel) {
      tinta.beginPath();
      tinta.arc(p.x, p.y, 7, 0, 7);
      tinta.strokeStyle = "#ffa64d";
      tinta.lineWidth = 3;
      tinta.stroke();
      const t = g.nos[marcado].nome || `nó ${marcado}`;
      tinta.font = "13px Segoe UI, sans-serif";
      tinta.lineWidth = 4;
      tinta.strokeStyle = "#171a20";
      tinta.strokeText(t, p.x + 12, p.y + 4);
      tinta.fillStyle = "#fff";
      tinta.fillText(t, p.x + 12, p.y + 4);
    }
  }
}

// ---------- painel ----------
const seccao = (t, aberta, ...f) => el("details", { open: aberta }, el("summary", {}, t), ...f);
const avisos = [];
if (tri > 100000)
  avisos.push(
    `${n0(tri)} triângulos é muito para um só modelo num telemóvel. Faz uma versão mais leve para ver ao longe.`,
  );
if (memoria > 32) avisos.push(`As texturas ocupam cerca de ${n0(memoria)} MB na placa gráfica.`);
if (maior > 100)
  avisos.push(`O modelo mede ${n2(maior)} m. Confirma a unidade: pode ter vindo em centímetros.`);
if (maior < 0.02) avisos.push(`O modelo mede ${n2(maior * 1000)} mm. Confirma a unidade.`);
if (partesDe.length > 20)
  avisos.push(
    `${partesDe.length} partes dão ${partesDe.length} chamadas de desenho. Junta as que usam o mesmo material.`,
  );
if (!partesDe.length) avisos.push("O ficheiro não tem malhas.");
const amostra = (m) => {
  const c = el("canvas.amostra", { width: 40, height: 40, "aria-hidden": "true" });
  const t = c.getContext("2d");
  if (m.imagem) t.drawImage(m.imagem, 0, 0, 40, 40);
  else {
    const s = (v) =>
      Math.round(255 * Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
    t.fillStyle = `rgb(${m.corLinear.slice(0, 3).map(s)})`;
    t.fillRect(0, 0, 40, 40);
  }
  return c;
};
function ramo(i) {
  const n = g.nos[i];
  const b = el(
    "button",
    {
      type: "button",
      onclick: () => {
        marcado = marcado === i ? -1 : i;
        for (const q of arvoreEl.querySelectorAll("button"))
          q.setAttribute("aria-pressed", String(q === b && marcado === i));
      },
      "aria-pressed": "false",
    },
    n.nome || `nó ${i}`,
    n.malha >= 0 && el("small", {}, "malha"),
    ehOsso.has(i) && el("small", {}, "osso"),
  );
  const f = n.filhos.map(ramo);
  return el("li", {}, b, f.length && el("ul", {}, ...f));
}
const arvoreEl = el("ul.arvore", {}, ...g.raizes.map(ramo));
const btModo = (m, t) =>
  el(
    "button",
    {
      type: "button",
      "data-modo": m,
      "aria-pressed": String(m === "normal"),
      onclick: () => porModo(m),
    },
    t,
  );
const arame = btModo("arame", "Arame");
if (tri > LIMITE_ARAME) {
  arame.disabled = true;
  arame.title = `Só até ${n0(LIMITE_ARAME)} triângulos`;
}
painel.replaceChildren(
  ...[
    el(
      "dl.numeros",
      {},
      ...[
        ["Triângulos", n0(tri)],
        ["Vértices", n0(ver)],
        ["Partes", n0(partesDe.length)],
        ["Ossos", n0(juntas.length)],
        ["Animações", n0(nomesAnim.length)],
        ["Caras e formas", n0(g.formas?.length ?? 0)],
        ["Tamanho", `${tam.map(n2).join(" × ")} m`],
      ].flatMap(([a, b]) => [el("dt", {}, a), el("dd", {}, b)]),
    ),
    avisos.length && el("ul.avisos", {}, ...avisos.map((t) => el("li", {}, t))),
    el("h2", {}, "Ver"),
    el(
      "div.botoes",
      { role: "group", "aria-label": "Maneira de ver" },
      btModo("normal", "Final"),
      btModo("forma", "Forma"),
      arame,
      btModo("normais", "Normais"),
    ),
    el(
      "div.linha",
      {},
      juntas.length &&
        el(
          "label",
          {},
          el("input", { type: "checkbox", onchange: (e) => (comOssos = e.target.checked) }),
          "Esqueleto",
        ),
      el(
        "label",
        {},
        el("input", {
          type: "checkbox",
          checked: true,
          onchange: (e) => (chao.visivel = e.target.checked),
        }),
        `Chão (${n2(passo)} m)`,
      ),
      el("button", { type: "button", onclick: enquadrar }, "Enquadrar"),
    ),
    nomesAnim.length && seccao(`Animações (${nomesAnim.length})`, true, controlos, lista),
    partesDe.length &&
      seccao(
        `Partes (${partesDe.length})`,
        partesDe.length < 12,
        el(
          "ul.partes",
          {},
          ...partesDe.map((p, i) =>
            el(
              "li",
              {},
              el(
                "label",
                {},
                el("input", {
                  type: "checkbox",
                  checked: true,
                  onchange: (e) => {
                    e.target.checked ? escondidas.delete(i) : escondidas.add(i);
                    modelo._partes[i].obj.visivel = e.target.checked;
                  },
                }),
                p.nome + (p.parte ? ` (${p.parte})` : ""),
              ),
              el("small", {}, n0(p.tri) + " tri."),
            ),
          ),
        ),
      ),
    g.formas?.length > 0 &&
      seccao(
        `Caras e formas (${g.formas.length})`,
        g.formas.length < 20,
        el("ul.formas", {}, ...g.formas.map(linhaDaForma)),
      ),
    mats.length &&
      seccao(
        `Materiais (${mats.length})`,
        mats.length < 8,
        el(
          "ul.materiais",
          {},
          ...mats.map((m) =>
            el(
              "li",
              {},
              amostra(m),
              el(
                "div",
                {},
                m.nome || "sem nome",
                el(
                  "small",
                  {},
                  [
                    m.imagem ? `textura ${m.imagem.width} × ${m.imagem.height}` : "cor lisa",
                    m.imagemNormais && "mapa de normais",
                    m.imagemRugosidade && "mapa de rugosidade",
                    m.metal > 0 && "metal",
                    m.imagemEmissiva && "partes que acendem",
                    m.transparente && "transparente",
                    m.corte && "recortado",
                    m.duplaFace && "duas faces",
                  ]
                    .filter(Boolean)
                    .join(", "),
                ),
              ),
            ),
          ),
        ),
        imagens.length &&
          el("p.fraco", {}, `${imagens.length} imagens, cerca de ${n2(memoria)} MB na placa.`),
      ),
    seccao(
      "Estrutura",
      false,
      el("p.fraco", {}, "Carrega num nome para o ver no modelo."),
      arvoreEl,
    ),
  ].filter(Boolean),
);
enquadrar();
porCam();
new ResizeObserver(() => porCam()).observe(palco);
jogo.desenhar = (dt) => {
  if (anim.toca && anim.nome) {
    const d = g.animacoes[anim.nome].duracao;
    let t = modelo.tempo + dt * anim.velocidade;
    if (t >= d) {
      if (anim.ciclo) t = d > 0 ? t % d : 0;
      else {
        t = d;
        anim.toca = false;
        verToca();
      }
    }
    porTempo(t);
    if (anim.nome === ENSAIO) dizer({ oficina: "ao", nome: "ensaio", a: [t, anim.toca] });
  }
  porCam();
};
jogo.iniciar();
(function marcas() {
  requestAnimationFrame(marcas);
  desenharOssos();
})();

// ---------- o painel Movimentos do editor fala daqui para fora (ponte.js): os mesmos pedidos que faz à vista da cena ----------
const PEDIDOS = {
  ossos: () => ossosDe(g),
  async ensaiar(id, dados, { velocidade = 1 } = {}) {
    if (!dados) {
      if (anim.nome === ENSAIO) escolher(null);
      delete g.animacoes[ENSAIO];
      anim.velocidade = +veloz.value;
      return;
    }
    const { clip, ossos } = porNoEsqueleto(g, await interpretarGltf(dados));
    g.animacoes[ENSAIO] = clip;
    escolher(ENSAIO);
    controlos.hidden = true;
    anim.velocidade = velocidade;
    return { duracao: clip.duracao, ossos };
  },
  ensaioEm(t, toca, velocidade = 1) {
    if (anim.nome !== ENSAIO) return;
    anim.velocidade = velocidade;
    anim.toca = toca;
    if (t !== null) porTempo(t);
  },
};
if (parent !== window) {
  addEventListener("message", async (e) => {
    if (e.source !== parent || !Object.hasOwn(PEDIDOS, e.data?.nome)) return;
    const { pedido, nome, a } = e.data;
    try {
      dizer({ oficina: "resposta", resposta: pedido, valor: await PEDIDOS[nome](...a) });
    } catch (x) {
      dizer({ oficina: "resposta", resposta: pedido, erro: String(x?.message ?? x) });
    }
  });
  dizer({ oficina: "pronta" });
}
window.modeloVisto = {
  g,
  jogo,
  anim,
  escolher,
  porModo,
  porTempo,
  tri,
  ver,
  get modelo() {
    return modelo;
  },
};
