// Laboratório: a física corre em Rust (fisica.wasm) e o desenho 3D é o da engine.
import { criarJogo } from "./motor/index.js";
import { GRUPOS, PAGINAS } from "./paginas.js";

const $ = (s) => document.querySelector(s);
const jogo = await criarJogo({ modo: "3d", canvas: "#cena3d", fisica: false });
const { render } = jogo;
render.qualidade = "alta";
const f = (await WebAssembly.instantiate(await (await fetch("fisica.wasm")).arrayBuffer(), {})).instance.exports;

// ---------- memória do Rust ----------
const letras = new TextDecoder();
const texto = () => letras.decode(new Uint8Array(f.memory.buffer, f.texto_p(), f.texto_n()));
const reais = (n) => new Float32Array(f.memory.buffer, f[n + "_p"](), f[n + "_n"]());

// ---------- geometria ----------
/** Malha com faces planas a partir de vértices e polígonos. */
function facetada(v, faces) {
  const p = [], n = [], u = [], idx = [];
  for (const g of faces) {
    const [a, b, c] = [v[g[0]], v[g[1]], v[g[2]]];
    const e = b.map((x, k) => x - a[k]), h = c.map((x, k) => x - a[k]);
    const m = [e[1] * h[2] - e[2] * h[1], e[2] * h[0] - e[0] * h[2], e[0] * h[1] - e[1] * h[0]], l = Math.hypot(...m) || 1;
    const o = p.length / 3;
    for (const i of g) { p.push(...v[i]); n.push(m[0] / l, m[1] / l, m[2] / l); u.push(0, 0); }
    for (let k = 1; k < g.length - 1; k++) idx.push(o, o + k, o + k + 1);
  }
  return { posicao: new Float32Array(p), normal: new Float32Array(n), uv: new Float32Array(u), indices: new Uint32Array(idx) };
}
/** Vira uma malha feita ao longo de y para o eixo dado. */
function virar(geo, dir) {
  const l = Math.hypot(...dir), [x, y, z] = dir.map((k) => k / l), h = Math.hypot(x, z);
  const a = h < 0.01 ? [1, 0, 0] : [z / h, 0, -x / h];
  const b = [a[1] * z - a[2] * y, a[2] * x - a[0] * z, a[0] * y - a[1] * x];
  for (const t of [geo.posicao, geo.normal]) for (let i = 0; i < t.length; i += 3) {
    const [p, q, r] = [t[i], t[i + 1], t[i + 2]];
    for (let k = 0; k < 3; k++) t[i + k] = a[k] * p + [x, y, z][k] * q + b[k] * r;
  }
  return geo;
}
function malhaDe(o) {
  const m = render.malha;
  if (o.f === "caixa") return m.caixa(o.h[0] * 2, o.h[1] * 2, o.h[2] * 2);
  if (o.f === "esfera") return m.esfera(o.r, 36);
  if (o.f === "cily") return m.cilindro(o.r, o.m * 2, 40);
  if (o.f === "cilz") return virar(m.cilindro(o.r, o.m * 2, 40), [0, 0, 1]);
  if (o.f === "capsula") {
    const d = o.b.map((x, k) => x - o.a[k]);
    return virar(m.capsula(o.r, Math.hypot(...d) + 2 * o.r, 20), d);
  }
  return facetada(o.v, o.i);
}
const malhas = new Map(), materiais = new Map();
const guardar = (mapa, chave, criar) => {
  if (!mapa.has(chave)) mapa.set(chave, criar());
  return mapa.get(chave);
};
const materialDe = (o) => guardar(materiais, [o.cor, o.brilho, o.brilha, o.vidro].join(), () => o.brilha
  // a cor da cópia é luz emitida (corpo quente, gás a arder), já calculada pela física
  ? render.material({ cor: "#ffffff", brilho: 0.2, superficie: "void superficie(inout Superficie s){ s.emissivo = vCor.rgb; s.cor = vec3(0.05); }" })
  : render.material({ cor: o.cor, brilho: o.brilho, transparente: !!o.vidro }));
const matLinha = render.material({ cor: "#ffffff", brilho: 0, superficie: "void superficie(inout Superficie s){ s.emissivo = vCor.rgb; s.cor = vec3(0.0); s.brilho = -1.0; }" });
const matPonto = render.material({ cor: "#ffffff", brilho: 0.4 });
const matSolto = render.material({ cor: "#ffffff", brilho: 0.3, duplaFace: true });
const cubo = render.malha.caixa(1, 1, 1), bolinha = render.malha.esfera(1, 10);
const SOLTOS = 14000;
const soltos = render.malhaViva({ vertices: SOLTOS, indices: SOLTOS });
soltos.indices.forEach((_, i) => { soltos.indices[i] = i; });

// ---------- página aberta ----------
let chao = null, rumo = 0, pag = null, d = null, objs = [], linhas = [], pontos = [], lampadas = [], camposCtx = null, dados = null, tabela = null, parado = false, sujo = true;
const cam = { a: 0, b: 0, r: 1, alvo: [0, 0, 0] };
const campo = $("#campo"), cena = $("#cena3d"), imagem = $("#imagem");
const votos = JSON.parse(localStorage.getItem("votos") || "{}");

function abrir(p) {
  pag = p;
  voz?.stop();
  f.abrir(p.id);
  d = JSON.parse(texto());
  render.limpar();
  for (const m of malhas.values()) render.libertarMalha(m);
  malhas.clear();
  objs = [];
  linhas = [];
  pontos = [];
  lampadas = [];
  tabela = null;
  chao = null;
  rumo = 0;
  antes = agora = null;
  cena.hidden = plana();
  campo.hidden = !d.campo;
  imagem.hidden = !d.imagem;
  if (d.imagem) {
    imagem.src = d.imagem;
    imagem.alt = p.ver;
  }
  if (d.campo) {
    [campo.width, campo.height] = d.campo;
    camposCtx = campo.getContext("2d");
    dados = camposCtx.createImageData(campo.width, campo.height);
  }
  const escuro = d.escuro || d.luz || (d.pontos && d.chao === null) || d.bolha || p.id === 1 || p.id === 11;
  render.fundo = escuro ? "#0b0e11" : "#aab5bf";
  render.ambiente = d.luz ? { ceu: "#1a1f25", chao: "#0c0d0f" } : escuro ? { ceu: "#6a7682", chao: "#22262b" } : { ceu: "#b9c6d3", chao: "#6b6660" };
  const v = d.cam.map((x, k) => x - d.alvo[k]), dist = Math.hypot(...v);
  render.sol = { direcao: [-0.45, -1, -0.5], cor: "#fff3e0", intensidade: d.lampadas ? 0.03 : d.luz ? 0.1 : 1.1, sombra: true, area: dist * 2.4, centro: [...d.alvo] };
  versao = f.versao();
  vezSom = f.som_vez();
  porObjetos();
  if (d.chao !== null) {
    const m = guardar(materiais, "chao" + !!d.luz, () => render.material({ cor: d.luz ? "#6d6a66" : "#8f9aa4", brilho: d.luz ? 0.35 : 0.1 }));
    chao = render.criar(guardar(malhas, "chao" + d.seguir, () => render.malha.plano(d.seguir === undefined ? 80 : 400, d.seguir === undefined ? 80 : 400)), m, { pos: [0, d.chao, 0], sombra: false });
  }
  if (d.tri) render.criar(soltos, matSolto);
  if (d.lampadas) for (const _ of d.objetos) lampadas.push(render.luz({ pos: [0, 0, 0], cor: "#ff7a30", intensidade: 0, alcance: 3 }));
  if (d.bolha) montarBolha();
  Object.assign(cam, { r: dist, a: Math.atan2(v[0], v[2]), b: Math.asin(v[1] / dist), alvo: [...d.alvo] });
  $("#dica").textContent = plana() ? "" : d.seguir !== undefined ? "Setas ou W A S D para conduzir, X para o travão de mão, arrasta para rodar a câmara" : "Arrasta para rodar, roda do rato para aproximar, W A S D para andar, Q e E para descer e subir";
  parado = false;
  sujo = true;
  $("#pausa").textContent = "Pausa";
  ficha();
  menu();
}

function porObjetos() {
  for (const o of d.objetos) {
    const malha = guardar(malhas, JSON.stringify([o.f, o.h, o.r, o.m, o.a, o.b, o.v]), () => malhaDe(o));
    objs.push(render.criar(malha, materialDe(o), { sombra: !o.brilha && !o.vidro }));
  }
}
/** A cena mudou a forma dos objetos (vidro com fendas noutro sítio, outra barra): troca só esses. */
function trocarObjetos() {
  versao = f.versao();
  f.descrever();
  d.objetos = JSON.parse(texto()).objetos;
  for (const o of objs) o.remover();
  objs = [];
  for (const [chave, m] of malhas) if (chave.startsWith("[")) { render.libertarMalha(m); malhas.delete(chave); }
  porObjetos();
  antes = agora = null;
}
// ---------- som ----------
let versao = 0, vezSom = 0, audio = null, voz = null, calado = false;
function tocar() {
  const v = f.som_vez();
  if (v === vezSom) return;
  vezSom = v;
  const n = f.som_n();
  if (!n || calado) return;
  audio ||= new AudioContext();
  audio.resume();
  const b = audio.createBuffer(1, n, 48000), s = b.getChannelData(0);
  s.set(new Float32Array(f.memory.buffer, f.som_p(), n));
  // volume de ouvir: a pancada mais forte fica abaixo do máximo, e as fracas continuam mais fracas
  let pico = 0;
  for (const x of s) pico = Math.max(pico, Math.abs(x));
  const g = audio.createGain();
  g.gain.value = Math.min(0.8 / pico, 1.6);
  voz?.stop();
  voz = audio.createBufferSource();
  voz.buffer = b;
  voz.connect(g).connect(audio.destination);
  voz.start();
}

function montarBolha() {
  tabela = document.createElement("canvas");
  [tabela.width, tabela.height] = d.bolha;
  tabela.mat = render.material({
    cor: "#ffffff", brilho: 0,
    uniforms: { uTabela: null },
    // reflexo da sala (três janelas) na frente e no fundo da bolha, pintado pela refletância da película
    superficie: `uniform sampler2D uTabela;
      float janela(vec3 r, vec3 c, vec2 t){
        vec3 u = normalize(cross(vec3(0.0, 1.0, 0.0), c)), v = cross(c, u);
        float f = dot(r, c);
        if (f <= 0.0) return 0.0;
        vec2 p = abs(vec2(dot(r, u), dot(r, v)) / f) / t, b = smoothstep(vec2(1.06), vec2(0.94), p);
        return b.x * b.y;
      }
      vec3 sala(vec3 r){
        return vec3(0.35 + 0.5 * smoothstep(-0.3, 1.0, r.y)) + 9.0 * janela(r, normalize(vec3(-0.7, 0.5, 0.6)), vec2(0.28, 0.42))
          + 6.0 * janela(r, normalize(vec3(0.8, 0.35, 0.3)), vec2(0.2, 0.4)) + 5.0 * janela(r, normalize(vec3(0.1, 0.9, -0.5)), vec2(0.5, 0.2));
      }
      void superficie(inout Superficie s){
        vec3 V = normalize(uCamara.xyz - vMundo), N = normalize(s.normal);
        float c = max(dot(N, V), 0.01);
        vec3 fundo = normalize(N - 2.0 * dot(N, V) * V);
        vec3 a = texture(uTabela, vec2(c, N.y * 0.5 + 0.5)).rgb, b = texture(uTabela, vec2(c, fundo.y * 0.5 + 0.5)).rgb;
        s.emissivo = vec3(0.004) + a * sala(reflect(-V, N)) + b * sala(reflect(-V, fundo)) * (1.0 - a);
        s.cor = vec3(0.0);
        s.brilho = -1.0;
      }`,
  });
  render.criar(guardar(malhas, "bolha", () => render.malha.esfera(0.75, 96)), tabela.mat, { sombra: false });
}

// ---------- texto ao lado ----------
function el(tag, props = {}, ...filhos) {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...filhos);
  return e;
}
const numero = (x, un) => {
  if (x === null) return "não disponível";
  const a = Math.abs(x);
  const s = a !== 0 && a < 1e-4 ? "menos de 0,0001" : x.toLocaleString("pt-PT", { maximumFractionDigits: a >= 1000 ? 0 : a >= 100 ? 1 : a >= 1 ? 3 : 4 });
  return un ? `${s} ${un}` : s;
};
const mudar = (i, v) => { f.mudar(i, v); sujo = true; };
/** Teclas que comandam a cena aberta (código → função que recebe 1 ou 0). */
const conduzir = new Map();
function ficha() {
  conduzir.clear();
  const a = $("#ficha");
  a.replaceChildren(el("h2", { textContent: pag.nome }), el("p", { textContent: pag.oque }), el("h3", { textContent: "O que ver" }), el("p", { textContent: pag.ver }),
    el("h3", { textContent: "O que saiu e o que devia sair" }), el("table", { id: "medidas" }));
  if (d.comandos.length) a.append(el("h3", { textContent: "Mexer" }));
  d.comandos.forEach((c, i) => {
    if (c.segura) {
      const b = el("button", { textContent: c.nome, className: "segura" });
      const poe = (v) => { b.classList.toggle("carregado", !!v); mudar(i, v); };
      b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); poe(1); };
      b.onpointerup = b.onpointercancel = () => poe(0);
      for (const t of c.segura) conduzir.set(t, poe);
      return a.append(b);
    }
    if (c.botao) return a.append(el("button", { textContent: c.nome, onclick: () => mudar(i, 1) }));
    if ("liga" in c) return a.append(el("label", { className: "liga" }, el("input", { type: "checkbox", checked: c.liga, onchange: (e) => mudar(i, e.target.checked ? 1 : 0) }), c.nome));
    const casas = (String(c.passo).split(".")[1] || "").length;
    const mostra = (v) => `${Number(v).toLocaleString("pt-PT", { minimumFractionDigits: casas, maximumFractionDigits: casas })} ${c.un}`;
    const o = el("output", { textContent: mostra(c.valor) });
    const barra = el("input", { type: "range", min: c.min, max: c.max, step: c.passo, value: c.valor, oninput: (e) => {
      o.textContent = mostra(e.target.value);
      mudar(i, Number(e.target.value));
    } });
    a.append(el("label", {}, el("span", {}, c.nome, o), barra));
  });
  const v = (votos[pag.u] ||= {});
  const gravar = () => { localStorage.setItem("votos", JSON.stringify(votos)); menu(); };
  const bot = (tipo, t) => el("button", { className: tipo, textContent: t, ariaPressed: String(v.voto === tipo), onclick: () => {
    v.voto = v.voto === tipo ? null : tipo;
    gravar();
    for (const b of a.querySelectorAll(".voto button")) b.ariaPressed = String(v.voto === b.className);
  } });
  a.append(el("h3", { textContent: "A tua opinião" }), el("div", { className: "voto" }, bot("bom", "Está bom"), bot("mau", "Não está bom")),
    el("textarea", { placeholder: "O que está mal ou o que falta", ariaLabel: "Notas", value: v.nota || "", oninput: (e) => { v.nota = e.target.value; gravar(); } }));
  medir();
}
function medir() {
  const t = $("#medidas");
  if (!t) return;
  f.medir();
  t.replaceChildren(...JSON.parse(texto()).map((m) => {
    const c = el("td", {}, numero(m.v, m.un));
    if (m.e !== null) {
      const ok = m.v !== null && Math.abs(m.v - m.e) <= m.tol;
      c.append(el("small", { className: ok ? "ok" : "nao", textContent: `${ok ? "✓" : "✗"} devia ser ${numero(m.e, m.un)}` }));
    }
    return el("tr", {}, el("td", { textContent: m.nome }), c);
  }));
}
function menu() {
  const n = $("#lista"), y = n.scrollTop;
  n.replaceChildren(el("h1", { textContent: "Laboratório de Física" }));
  for (const [g, ps] of GRUPOS) {
    n.append(el("h2", { textContent: g }));
    for (const p of ps) {
      const l = el("a", { href: "#" + p.u }, p.nome, el("i", { className: votos[p.u]?.voto || "" }));
      if (p === pag) l.setAttribute("aria-current", "page");
      n.append(l);
    }
  }
  n.append(el("button", { id: "copiar", textContent: "Copiar as minhas notas", onclick: copiar }));
  n.scrollTop = y;
}
async function copiar(e) {
  const b = e.target, nomes = { bom: "está bom", mau: "não está bom" };
  const t = PAGINAS.filter((p) => votos[p.u]?.voto || votos[p.u]?.nota)
    .map((p) => `${p.nome}: ${nomes[votos[p.u].voto] || "sem voto"}${votos[p.u].nota ? ". " + votos[p.u].nota : ""}`).join("\n");
  if (t) await (window.AppBridge?.clipboard || navigator.clipboard).writeText(t);
  b.textContent = t ? "Copiado" : "Ainda não há notas";
}

// ---------- navegação ----------
const rota = () => abrir(PAGINAS.find((p) => "#" + p.u === location.hash) || PAGINAS[0]);
const saltar = (k) => { location.hash = PAGINAS[(PAGINAS.indexOf(pag) + k + PAGINAS.length) % PAGINAS.length].u; };
const pausa = () => {
  parado = !parado;
  $("#pausa").textContent = parado ? "Continuar" : "Pausa";
};
addEventListener("hashchange", rota);
$("#ant").onclick = () => saltar(-1);
$("#seg").onclick = () => saltar(1);
$("#pausa").onclick = pausa;
$("#reiniciar").onclick = () => abrir(pag);
const teclas = new Set();
addEventListener("keydown", (e) => {
  if (e.target.tagName === "TEXTAREA") return;
  if (e.key === "PageDown" || e.key === "PageUp") {
    e.preventDefault();
    saltar(e.key === "PageDown" ? 1 : -1);
  }
  if (e.code === "Space" && !/BUTTON|INPUT/.test(e.target.tagName)) {
    e.preventDefault();
    pausa();
  }
  if (e.code === "KeyR" && !e.ctrlKey) abrir(pag);
  const manda = !e.ctrlKey && conduzir.get(e.code);
  if (manda) {
    e.preventDefault();
    if (!e.repeat) manda(1);
    return;
  }
  teclas.add(e.code);
});
addEventListener("keyup", (e) => { teclas.delete(e.code); conduzir.get(e.code)?.(0); });
addEventListener("blur", () => { teclas.clear(); for (const poe of conduzir.values()) poe(0); });
const dedos = new Map();
const afastar = () => { const [a, b] = [...dedos.values()]; return Math.hypot(a[0] - b[0], a[1] - b[1]); };
cena.addEventListener("pointerdown", (e) => { dedos.set(e.pointerId, [e.clientX, e.clientY]); cena.setPointerCapture(e.pointerId); });
cena.addEventListener("pointermove", (e) => {
  const p = dedos.get(e.pointerId);
  if (!p) return;
  const antes = dedos.size === 2 ? afastar() : 0;
  if (dedos.size === 1) {
    cam.a -= (e.clientX - p[0]) * 0.006;
    cam.b = Math.max(-1.5, Math.min(1.5, cam.b + (e.clientY - p[1]) * 0.006));
  }
  dedos.set(e.pointerId, [e.clientX, e.clientY]);
  if (antes) cam.r *= antes / afastar();
});
for (const t of ["pointerup", "pointercancel"]) cena.addEventListener(t, (e) => dedos.delete(e.pointerId));
cena.addEventListener("wheel", (e) => { e.preventDefault(); cam.r *= Math.exp(e.deltaY * 0.001); }, { passive: false });

// ---------- ciclo ----------
const hex = (...c) => "#" + c.map((x) => Math.round(255 * Math.min(1, Math.max(0, x)) ** (1 / 2.2)).toString(16).padStart(2, "0")).join("");
function reserva(lista, n, criar) {
  while (lista.length < n) lista.push(criar());
  lista.forEach((o, i) => { o.visivel = i < n; });
}
/** Quaternião que leva o eixo x para a direção (dx, dy, dz), já normalizada. */
function apontar(dx, dy, dz) {
  const w = 1 + dx;
  if (w < 1e-6) return [0, 0, 1, 0];
  const m = Math.hypot(w, dz, dy);
  return [0, -dz / m, dy / m, w / m];
}
// A física dá 60 posições por segundo e o ecrã pode mostrar 180: desenha-se a posição entre as duas últimas.
let antes = null, agora = null, vista = new Float32Array(0);
function fotografar() {
  f.quadro();
  antes = agora;
  agora = reais("corpos").slice();
  if (antes?.length !== agora.length) antes = agora;
}
function misturar(alfa) {
  const n = agora.length, salto = (cam.r * 0.4) ** 2;
  if (vista.length !== n) vista = new Float32Array(n);
  vista.set(agora);
  if (antes === agora) return;
  for (let k = 0; k < n; k += 8) {
    const [x, y, z] = [agora[k] - antes[k], agora[k + 1] - antes[k + 1], agora[k + 2] - antes[k + 2]];
    if (x * x + y * y + z * z > salto) continue; // mudou de sítio de repente: não desliza até lá
    for (let i = 0; i < 3; i++) vista[k + i] = antes[k + i] + (agora[k + i] - antes[k + i]) * alfa;
    let dot = 0, l = 0;
    for (let i = 4; i < 8; i++) dot += antes[k + i] * agora[k + i];
    for (let i = 4; i < 8; i++) {
      const a = dot < 0 ? -antes[k + i] : antes[k + i];
      vista[k + i] = a + (agora[k + i] - a) * alfa;
      l += vista[k + i] ** 2;
    }
    l = Math.sqrt(l) || 1;
    for (let i = 4; i < 8; i++) vista[k + i] /= l;
  }
}
function desenharObjetos() {
  const c = vista, cores = reais("cores");
  objs.forEach((o, i) => {
    const k = i * 8, v = c[k + 3], de = d.objetos[i];
    o.visivel = v !== 0;
    if (!v) return;
    if (de.brilha && v !== 1) o.escala(1, v, 1); // disco de gás esticado até à altura certa
    o.rotacao([c[k + 4], c[k + 5], c[k + 6], c[k + 7]]).pos(c[k], c[k + 1], c[k + 2]);
    if (de.vidro) o.corLinear(1, 1, 1, d.luz ? 0.3 : 0.55);
    if (!cores.length) return;
    const [r, g, b] = cores.subarray(i * 4, i * 4 + 3);
    o.corLinear(r, g, b, 1);
    if (!lampadas[i]) return;
    // uma esfera quente ilumina à volta: a luz fica um pouco à frente e acima do centro
    const m = Math.max(r, g, b, 1e-6), l = lampadas[i];
    l.pos = [c[k], c[k + 1] + de.r * 0.6, c[k + 2] + de.r * 1.4];
    l.cor = hex(r / m, g / m, b / m);
    l.intensidade = m * de.r * 1.5;
  });
}
function desenharLinhas() {
  const s = reais("linhas"), n = s.length / 9, g = 0.0016 * cam.r;
  reserva(linhas, n, () => render.criar(cubo, matLinha, { sombra: false }));
  for (let i = 0; i < n; i++) {
    const [x, y, z, a, b, e, r, v, u] = s.subarray(i * 9, i * 9 + 9), l = Math.hypot(a - x, b - y, e - z) || 1e-9;
    linhas[i].escala(l + (d.linha || g), d.linha ? 0.004 : g, d.linha || g).rotacao(apontar((a - x) / l, (b - y) / l, (e - z) / l)).pos((x + a) / 2, (y + b) / 2, (z + e) / 2).corLinear(r, v, u, 1);
  }
}
function desenharSoltos() {
  const t = reais("tri"), n = Math.min(t.length / 6, SOLTOS), q = soltos.posicao;
  for (let i = 0; i < n; i++) {
    q.set(t.subarray(i * 6, i * 6 + 3), i * 3);
    soltos.cor.set(t.subarray(i * 6 + 3, i * 6 + 6), i * 4);
  }
  for (let o = 0; o < n * 3; o += 9) {
    const [ax, ay, az, bx, by, bz] = [q[o + 3] - q[o], q[o + 4] - q[o + 1], q[o + 5] - q[o + 2], q[o + 6] - q[o], q[o + 7] - q[o + 1], q[o + 8] - q[o + 2]];
    const m = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx], l = Math.hypot(...m) || 1;
    for (let k = 0; k < 9; k++) soltos.normal[o + k] = m[k % 3] / l;
  }
  render.atualizarMalha(soltos, { vertices: n, indices: n });
}
/** A câmara vai atrás do objeto e roda devagar com ele. */
function seguir(dt) {
  const c = vista, k = d.seguir * 8;
  if (c.length <= k) return;
  const [x, y, z, , a, b, g, w] = c.subarray(k, k + 8);
  const novo = Math.atan2(2 * (a * g - w * b), 1 - 2 * (b * b + g * g));
  let falta = -novo - rumo;
  falta -= Math.round(falta / (2 * Math.PI)) * 2 * Math.PI;
  const gira = falta * (1 - Math.exp(-dt * 4));
  rumo += gira;
  cam.a += gira;
  cam.b = Math.max(0.03, cam.b);
  cam.alvo = [x, y + 0.2, z];
  chao.pos(x, d.chao, z);
  render.sol.centro = [x, 0, z];
}
const plana = () => !!(d.campo || d.imagem);
function desenharQuadro(dt, alfa) {
  if (d.imagem) return;
  if (!plana()) {
    if (!agora || (sujo && (parado || d.bolha))) fotografar();
    if (parado) antes = agora;
    misturar(alfa);
    if (d.seguir !== undefined) seguir(dt);
    desenharObjetos();
  }
  if (!sujo) return;
  sujo = false;
  if (d.campo) {
    f.quadro();
    dados.data.set(new Uint8Array(f.memory.buffer, f.campo_p(), f.campo_n()));
    camposCtx.putImageData(dados, 0, 0);
    return;
  }
  desenharLinhas();
  const p = reais("pontos"), n = p.length / 6;
  reserva(pontos, n, () => render.criar(bolinha, matPonto, { escala: d.pontos }));
  for (let i = 0; i < n; i++) pontos[i].pos(p[i * 6], p[i * 6 + 1], p[i * 6 + 2]).corLinear(p[i * 6 + 3], p[i * 6 + 4], p[i * 6 + 5], 1);
  if (d.tri) desenharSoltos();
  if (tabela) {
    const im = new ImageData(new Uint8ClampedArray(f.memory.buffer, f.campo_p(), f.campo_n()).slice(), tabela.width, tabela.height);
    tabela.getContext("2d").putImageData(im, 0, 0);
    // textura própria: a engine só atualiza sozinha as dos mapas
    const u = tabela.mat.uniforms;
    if (u.uTabela) render.gl.deleteTexture(u.uTabela.t);
    u.uTabela = render.textura(tabela, { repetir: false });
  }
}
const tecla = (mais, menos) => (teclas.has(mais) ? 1 : 0) - (teclas.has(menos) ? 1 : 0);
let relogio = 0;
// num computador lento a física abranda em vez de encravar o ecrã
const ORCAMENTO = 12;
let gasto = 0;
jogo.atualizar = (dt) => {
  if (parado || gasto > ORCAMENTO) {
    antes = agora;
    return;
  }
  const t = performance.now();
  f.avancar(dt);
  gasto += performance.now() - t;
  sujo ||= !d.bolha;
  tocar();
  if (!plana() && !d.bolha) fotografar();
};
jogo.desenhar = (dt, alfa) => {
  gasto = 0;
  if (f.versao() !== versao) trocarObjetos();
  const v = dt * cam.r * 0.8, frente = tecla("KeyW", "KeyS"), lado = tecla("KeyD", "KeyA");
  const s = Math.sin(cam.a), c = Math.cos(cam.a);
  cam.alvo[0] += (c * lado - s * frente) * v;
  cam.alvo[2] += (-s * lado - c * frente) * v;
  cam.alvo[1] += tecla("KeyE", "KeyQ") * v;
  desenharQuadro(dt, alfa);
  // quanto mais perto começa a vista, menos rigor sobra ao longe, e o que está colado ao chão pisca
  render.camara.perto = cam.r * 0.04;
  render.camara.longe = Math.max(200, cam.r * 40);
  render.camara.fov = 42;
  render.camara.alvo = cam.alvo;
  render.camara.pos = [cam.alvo[0] + cam.r * Math.cos(cam.b) * Math.sin(cam.a), cam.alvo[1] + cam.r * Math.sin(cam.b), cam.alvo[2] + cam.r * Math.cos(cam.b) * Math.cos(cam.a)];
  if ((relogio += dt) > 0.25) {
    relogio = 0;
    medir();
  }
};
rota();
// para os testes automáticos
window.__lab = { f, cam, vista: () => vista, PAGINAS, estado: () => (f.medir(), { pagina: pag.u, medidas: JSON.parse(texto()), fps: jogo.estatisticas.fps, ms: jogo.estatisticas.msCpu }) };
jogo.iniciar();
