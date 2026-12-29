// Cenas de raytracing, só pelo gosto: esferas (com geração aleatória), caixa de Cornell, um fractal
// e formas fundidas. Arrasta para rodar, roda do rato ou dois dedos para aproximar.
import { criarInterface } from "./motor/ui/index.js";
import { Raytracer, criarAcaso } from "./motor/extras/index.js";

// ---------- cenas ----------
function esferas(semente) {
  const sorte = criarAcaso(semente);
  const lista = [
    { pos: [0, 1, 0], raio: 1, cor: "#f4fbff", tipo: "vidro", indice: 1.5 },
    { pos: [-2.2, 1, -0.6], raio: 1, cor: "#d9a441", tipo: "metal", rugosidade: 0.02 },
    { pos: [2.2, 1, -0.4], raio: 1, cor: "#c8402f", tipo: "fosco" },
  ];
  // pequenas à volta, sem se tocarem
  for (let t = 0; t < 500 && lista.length < 30; t++) {
    const r = sorte.entre(0.18, 0.36), a = sorte.entre(0, Math.PI * 2), d = sorte.entre(1.4, 5.2);
    const pos = [Math.cos(a) * d, r, Math.sin(a) * d];
    if (lista.some((o) => Math.hypot(o.pos[0] - pos[0], o.pos[2] - pos[2]) < o.raio + r + 0.12)) continue;
    const tipo = sorte.pesado({ fosco: 5, metal: 3, vidro: 1.5, luz: 1 });
    const cor = `#${[0, 1, 2].map(() => Math.floor(sorte.entre(60, 250)).toString(16).padStart(2, "0")).join("")}`;
    lista.push({ pos, raio: r, cor, tipo, rugosidade: tipo === "metal" ? sorte.entre(0, 0.35) : 0, intensidade: 4 });
  }
  return {
    esferas: lista,
    chao: { cor: "#bfc4cc", cor2: "#4a5260", casa: 1.2 },
    ceu: { cima: "#3f6fc4", baixo: "#d8e2ee", forca: 0.9 },
    sol: { direcao: [0.55, 0.7, 0.35], cor: "#ffe9c4", intensidade: 2.2 },
    camara: { alvo: [0, 0.8, 0], distancia: 8, azimute: 0.35, elevacao: 0.28, fov: 42, abertura: 0.07 },
  };
}

function cornell() {
  const parede = (pos, tamanho, cor) => ({ pos, tamanho, cor, tipo: "fosco" });
  return {
    caixas: [
      parede([0, -0.1, 0], [4.2, 0.2, 4], "#d8d8d8"),
      parede([0, 4.1, 0], [4.2, 0.2, 4], "#d8d8d8"),
      parede([0, 2, -2.1], [4.2, 4.4, 0.2], "#d8d8d8"),
      parede([-2.1, 2, 0], [0.2, 4, 4], "#c0282a"),
      parede([2.1, 2, 0], [0.2, 4, 4], "#2f9e3c"),
      { pos: [0, 3.98, -0.2], tamanho: [1.5, 0.05, 1.5], cor: "#ffe9c8", tipo: "luz", intensidade: 11 },
      { pos: [-0.8, 1.2, -0.7], tamanho: [1.15, 2.4, 1.15], rodar: 0.35, cor: "#cfd6de", tipo: "metal", rugosidade: 0.03 },
      { pos: [0.95, 0.55, 0.5], tamanho: [1.1, 1.1, 1.1], rodar: -0.3, cor: "#e8e8e8", tipo: "fosco" },
    ],
    esferas: [{ pos: [0.95, 1.65, 0.5], raio: 0.55, cor: "#ffffff", tipo: "vidro" }],
    chao: null,
    sol: null,
    ceu: { cima: "#000000", baixo: "#000000" },
    camara: { alvo: [0, 2, 0], distancia: 8.2, azimute: 0, elevacao: 0, fov: 38 },
  };
}

const fractal = {
  sdf: `
float bolbo(vec3 p, out float cor){
  vec3 z = p;
  float dr = 1.0, r = 0.0;
  cor = 1e9;
  for (int i = 0; i < 7; i++) {
    r = length(z);
    if (r > 2.0) break;
    cor = min(cor, r);
    float th = acos(clamp(z.y / r, -1.0, 1.0)) * 8.0, fi = atan(z.x, z.z) * 8.0;
    dr = pow(r, 7.0) * 8.0 * dr + 1.0;
    z = pow(r, 8.0) * vec3(sin(th) * sin(fi), cos(th), sin(th) * cos(fi)) + p;
  }
  return 0.5 * log(max(r, 1e-4)) * r / dr;
}
float mapa(vec3 p){
  float c;
  float chao = p.y + 1.25;
  return min(bolbo(p / 1.1, c) * 1.1, chao);
}
vec3 corDe(vec3 p){
  if (p.y < -1.24) return vec3(0.16, 0.17, 0.2);
  float c;
  bolbo(p / 1.1, c);
  return 0.5 * (0.55 + 0.45 * cos(6.2831 * (c * 0.9 + vec3(0.0, 0.18, 0.35))));
}
float reflexo(vec3 p){ return p.y < -1.24 ? 0.25 : 0.0; }`,
  ceu: { cima: "#1a2650", baixo: "#8a6a8f" },
  sol: { direcao: [0.6, 0.65, 0.45], cor: "#ffdcae", intensidade: 3.4 },
  camara: { alvo: [0, 0, 0], distancia: 3.4, azimute: 0.6, elevacao: 0.3, fov: 45 },
};

const formas = {
  sdf: `
float unir(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
float bolas(vec3 p){
  float d = 1e9;
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.047;
    vec3 c = vec3(cos(a) * 1.1, 0.9 + 0.45 * sin(a * 2.0), sin(a) * 1.1);
    d = unir(d, length(p - c) - 0.45, 0.6);
  }
  return d;
}
float colunas(vec3 p){
  // uma coluna repetida em anel: o mesmo código desenha todas
  float a = atan(p.z, p.x), passo = 0.5236;
  a = mod(a + passo * 0.5, passo) - passo * 0.5;
  vec3 q = vec3(cos(a) * length(p.xz) - 4.2, p.y - 1.3, sin(a) * length(p.xz));
  vec2 d = vec2(length(q.xz) - 0.22, abs(q.y) - 1.3);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - 0.03;
}
float mapa(vec3 p){ return min(min(bolas(p), colunas(p)), p.y); }
vec3 corDe(vec3 p){
  if (p.y < 0.01) return mix(vec3(0.05), vec3(0.4), mod(floor(p.x) + floor(p.z), 2.0));
  if (length(p.xz) > 3.0) return vec3(0.55, 0.5, 0.42);
  return vec3(0.75, 0.32, 0.08);
}
float reflexo(vec3 p){ return p.y < 0.01 ? 0.45 : length(p.xz) > 3.0 ? 0.0 : 0.6; }`,
  ceu: { cima: "#2b5aa8", baixo: "#e7d3bd" },
  sol: { direcao: [-0.5, 0.65, 0.5], cor: "#fff0d8", intensidade: 2.4 },
  camara: { alvo: [0, 0.9, 0], distancia: 7, azimute: 0.5, elevacao: 0.35, fov: 45 },
};

// ---------- aplicação ----------
const erro = document.getElementById("erro");
const mostrarErro = (e) => { erro.style.display = "block"; erro.textContent = String(e?.stack || e); console.error(e); };

try {
  let semente = 1;
  const CENAS = [["Esferas", () => esferas(semente)], ["Cornell", cornell], ["Fractal", () => fractal], ["Formas", () => formas]];
  const rt = new Raytracer(document.getElementById("ecra"), { escala: 0.7 });
  rt.controlos();
  const ui = await criarInterface({ nome: "raytracing", sons: false, estilo: "consola" });
  let atual = 0;

  function escolher(i) {
    atual = i;
    rt.escala = 0.7; // cada cena começa na mesma resolução e baixa se for preciso
    rt.cena(CENAS[i][1]());
    barra.definir(i);
    outras.hidden = i !== 0;
  }
  const barra = ui.hud.escolha(CENAS.map(([nome], i) => [i, nome]), { valor: 0, ao: (i) => escolher(i) });
  const outras = ui.hud.botao({ icone: "dado", texto: "Outras esferas", ao: () => { semente++; escolher(0); } });
  const info = ui.hud.miudo({ canto: "baixo-esq" });
  ui.hud.dica([[["1", "2", "3", "4"], "cena"], ["Arrastar", "rodar"], ["Espaço", "outras esferas"]]);

  addEventListener("keydown", (e) => {
    const i = ["Digit1", "Digit2", "Digit3", "Digit4"].indexOf(e.code);
    if (i >= 0) escolher(i);
    if (e.code === "Space") { e.preventDefault(); semente++; escolher(0); }
    if (e.code === "ArrowLeft" || e.code === "ArrowRight") { rt.camara.azimute += e.code === "ArrowLeft" ? 0.2 : -0.2; rt.mudou(); }
  });

  escolher(0);
  let relogio = 0;
  rt.iniciar((dt) => {
    relogio += dt;
    if (relogio < 0.25) return;
    relogio = 0;
    const e = rt.estatisticas;
    info.definir(`${CENAS[atual][0]} · ${rt.amostras} amostras · ${e.largura}×${e.altura} · ${e.fps} fps`);
  });
  window.__rt = rt; // para os testes automáticos
  window.__exemplo = { escolher, cena: () => CENAS[atual][0] };
} catch (e) {
  mostrarErro(e);
}
