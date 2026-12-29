// O que é só destas páginas: abrir a cena, andar a pé e clicar. As peças 3D vêm do motor (motor/vida/desenho.js).
import { criarJogo } from "./motor/index.js";

export * from "./motor/vida/desenho.js";

export async function criarCena({ ceu = "#a9c9e2", nevoa = [120, 420] } = {}) {
  const jogo = await criarJogo({ modo: "3d", fisica: false });
  document.body.style.background = "";
  const { render } = jogo;
  render.fundo = ceu;
  render.nevoa = nevoa ? { perto: nevoa[0], longe: nevoa[1] } : null;
  render.ambiente = { ceu: "#a9bfd6", chao: "#5d5745" };
  render.sol = { direcao: [-0.5, -1, -0.35], cor: "#fff1d8", intensidade: 0.95, sombra: true, area: 70, centro: null };
  render.camara.longe = 1500;
  const mate = render.material({ brilho: 0 });
  return { jogo, render, mate, input: jogo.input };
}


// ---------- a pessoa ----------
/** Anda com WASD ou setas, olha arrastando. Shift corre, F voa, Q e E descem e sobem a voar. */
export function criarCaminhante(cena, { altura, x, z, limite, olhar = 0, voar = false, cima = 1.65, correr = 7, y = null }) {
  const { input, render } = cena;
  input.acao("correr", ["ShiftLeft", "ShiftRight", "pad5"]).acao("voar", ["KeyF"]).acao("subir", ["KeyE", "Space"]).acao("descer", ["KeyQ"]);
  if (matchMedia("(pointer: coarse)").matches) input.controlosTacteis({ alavanca: true, botoes: [{ nome: "correr", icone: "saltar" }] });
  const p = { x, z, y: y ?? altura(x, z) + cima, olhar, inclinar: -0.05, voar, v: 0 };
  let antes = null;
  p.atualizar = (dt) => {
    const r = input.rato;
    if (r.premido) { if (antes) { p.olhar += (r.x - antes[0]) * 0.0045; p.inclinar = Math.max(-1.5, Math.min(1.5, p.inclinar - (r.y - antes[1]) * 0.0045)); } antes = [r.x, r.y]; } else antes = null;
    if (input.premido("voar")) p.voar = !p.voar;
    const f = input.eixo("y"), l = input.eixo("x"), c = Math.cos(p.olhar), s = Math.sin(p.olhar), v = (input.botao("correr") ? correr : 1.5) * (p.voar ? p.rapidez ?? 4 : 1), n = Math.max(1, Math.hypot(f, l));
    const ax = p.x, az = p.z;
    p.x = Math.max(1, Math.min(limite - 1, p.x + ((c * f - s * l) / n) * v * dt)); p.z = Math.max(1, Math.min(limite - 1, p.z + ((s * f + c * l) / n) * v * dt));
    p.v = Math.hypot(p.x - ax, p.z - az) / dt;
    const chao = altura(p.x, p.z) + cima;
    if (p.voar) p.y = Math.max(chao, p.y + ((input.botao("subir") - input.botao("descer")) + f * Math.sin(p.inclinar)) * v * dt); else p.y += (chao - p.y) * Math.min(1, dt * 12);
  };
  p.camara = () => { const c = Math.cos(p.inclinar); render.camara.pos = [p.x, p.y, p.z]; render.camara.alvo = [p.x + Math.cos(p.olhar) * c, p.y + Math.sin(p.inclinar), p.z + Math.sin(p.olhar) * c]; };
  return p;
}
/** ao(x, y) num clique sem arrastar, em píxeis do canvas. */
export function aoClicar(canvas, ao) {
  let d = null;
  canvas.addEventListener("pointerdown", (e) => { d = [e.clientX, e.clientY]; });
  canvas.addEventListener("pointerup", (e) => { if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 6) { const r = canvas.getBoundingClientRect(); ao(e.clientX - r.left, e.clientY - r.top); } d = null; });
}
/** Ponto do chão por baixo do rato, ou null. */
export function chaoEm(render, x, y, altura, dentro = () => true, passo = 0.01) {
  const c = render.camara, f = c.alvo.map((v, i) => v - c.pos[i]), l = Math.hypot(...f); for (let i = 0; i < 3; i++) f[i] /= l;
  const d = [-f[2], 0, f[0]], dl = Math.hypot(d[0], d[2]) || 1; d[0] /= dl; d[2] /= dl;
  const u = [d[1] * f[2] - d[2] * f[1], d[2] * f[0] - d[0] * f[2], d[0] * f[1] - d[1] * f[0]], W = render.canvas.clientWidth, H = render.canvas.clientHeight, t = Math.tan((c.fov * Math.PI) / 360);
  const a = ((x / W) * 2 - 1) * t * (W / H), b = (1 - (y / H) * 2) * t, r = f.map((v, i) => v + d[i] * a + u[i] * b);
  for (let k = 0.5; k < 5000; k *= 1 + passo) { const p = c.pos.map((v, i) => v + r[i] * k); if (dentro(p[0], p[2]) && p[1] <= altura(p[0], p[2])) return p; }
  return null;
}
