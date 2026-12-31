// Debug Draw 3D ao vivo no modo Jogar: desenha colisões, áreas, FormaColisao e consultas sobrepoem/varrer
// numa camada 2D projetada por cima do canvas do jogo (sem mexer nos sombreadores nem no desempenho do 3D).
import { direcao, ponto } from "./contas.js";
import { Area, CorpoDinamico } from "./corpos-fisicos.js";
import { Personagem } from "./personagem.js";

const ARESTAS = [
  [0, 1],
  [2, 3],
  [4, 5],
  [6, 7],
  [0, 2],
  [1, 3],
  [4, 6],
  [5, 7],
  [0, 4],
  [1, 5],
  [2, 6],
  [3, 7],
];

const menos = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const soma = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const esc = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norma = (v) => Math.hypot(v[0], v[1], v[2]) || 1;
const unit = (v) => {
  const n = norma(v);
  return [v[0] / n, v[1] / n, v[2] / n];
};

function cantosDaForma(n) {
  const m = n.matriz;
  const [lx, ly, lz] = n.tamanho;
  const [cx, cy, cz] = n.centro ?? [0, 0, 0];
  const hx = lx / 2;
  const hy = ly / 2;
  const hz = lz / 2;
  const out = [];
  for (let i = 0; i < 8; i++) {
    out.push(
      ponto(m, [
        cx + (i & 1 ? hx : -hx),
        cy + (i & 2 ? hy : -hy),
        cz + (i & 4 ? hz : -hz),
      ]),
    );
  }
  return out;
}

function cantosAABB(centro, tamanho) {
  const [hx, hy, hz] = [tamanho[0] / 2, tamanho[1] / 2, (tamanho[2] ?? tamanho[0]) / 2];
  return Array.from({ length: 8 }, (_, i) => [
    centro[0] + (i & 1 ? hx : -hx),
    centro[1] + (i & 2 ? hy : -hy),
    centro[2] + (i & 4 ? hz : -hz),
  ]);
}

let ativo = null;

/**
 * Liga ou desliga o desenho ao vivo de colisões, áreas e hitboxes sobre o jogo.
 * @param {{ jogo: any, arvore: any }} depurador
 * @param {boolean} ligar
 */
export function mostrarColisoes(depurador, ligar) {
  if (!ligar) {
    if (ativo) {
      cancelAnimationFrame(ativo.raf);
      ativo.tela.remove();
      if (ativo.fisica) ativo.fisica._gravarDebug = false;
      ativo = null;
    }
    return false;
  }
  if (ativo) return true;
  const { jogo } = depurador;
  const base = jogo?.canvas;
  if (!base || typeof document === "undefined") return false;
  const tela = document.createElement("canvas");
  tela.className = "oficina-debug-colisoes";
  Object.assign(tela.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "900",
    inset: "0",
  });
  document.body.append(tela);
  const g = tela.getContext("2d");
  if (jogo.fisica) jogo.fisica._gravarDebug = true;

  const desenhar = () => {
    if (!ativo) return;
    ativo.raf = requestAnimationFrame(desenhar);
    const rect = base.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    tela.style.left = rect.left + "px";
    tela.style.top = rect.top + "px";
    tela.style.width = w + "px";
    tela.style.height = h + "px";
    if (tela.width !== Math.round(w * dpr) || tela.height !== Math.round(h * dpr)) {
      tela.width = Math.round(w * dpr);
      tela.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const render = jogo.render;
    const cam = render?.camara;
    const raiz = depurador.arvore?.cena;
    if (!render?.projetar || !cam || !raiz) return;
    const frente = unit(menos(cam.alvo, cam.pos));
    const perto = (cam.perto || 0.1) * 1.02;

    const linha = (a, b, cor, larg = 1.5, tracejado = false) => {
      const da = esc(menos(a, cam.pos), frente);
      const db = esc(menos(b, cam.pos), frente);
      if (!cam.ortografica) {
        if (da < perto && db < perto) return;
        if (da < perto) a = soma(a, menos(b, a), (perto - da) / (db - da));
        else if (db < perto) b = soma(b, menos(a, b), (perto - db) / (da - db));
      }
      const p = render.projetar(a, {});
      const q = render.projetar(b, {});
      if (!Number.isFinite(p.x) || !Number.isFinite(q.x)) return;
      g.strokeStyle = cor;
      g.lineWidth = larg;
      g.setLineDash(tracejado ? [5, 4] : []);
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
      g.stroke();
    };

    const caixa = (c, cor, larg = 1.5, tracejado = false) => {
      for (const [i, j] of ARESTAS) linha(c[i], c[j], cor, larg, tracejado);
    };

    const circulo = (centro, u, v, r, cor, larg = 1.5, tracejado = false, segs = 28) => {
      let a = soma(centro, u, r);
      for (let i = 1; i <= segs; i++) {
        const ang = (i / segs) * Math.PI * 2;
        const b = soma(soma(centro, u, Math.cos(ang) * r), v, Math.sin(ang) * r);
        linha(a, b, cor, larg, tracejado);
        a = b;
      }
    };

    const desenharForma = (n, cor, tracejado = false) => {
      const m = n.matriz;
      const t = n.tamanho;
      if (!m || !t) return;
      if (n.forma === "caixa") return caixa(cantosDaForma(n), cor, 1.5, tracejado);
      const c = ponto(m, n.centro ?? [0, 0, 0]);
      const X = direcao(m, [1, 0, 0]);
      const Y = direcao(m, [0, 1, 0]);
      const Z = direcao(m, [0, 0, 1]);
      const ux = unit(X);
      const uy = unit(Y);
      const uz = unit(Z);
      const r = (t[0] / 2) * norma(X);
      if (n.forma === "bola") {
        circulo(c, ux, uy, r, cor, 1.5, tracejado);
        circulo(c, uy, uz, r, cor, 1.5, tracejado);
        return circulo(c, uz, ux, r, cor, 1.5, tracejado);
      }
      const meia = Math.max(0, (t[1] * norma(Y)) / 2 - (n.forma === "capsula" ? r : 0));
      const a = soma(c, uy, meia);
      const b = soma(c, uy, -meia);
      circulo(a, ux, uz, r, cor, 1.5, tracejado);
      circulo(b, ux, uz, r, cor, 1.5, tracejado);
      for (const [d, k] of [
        [ux, 1],
        [ux, -1],
        [uz, 1],
        [uz, -1],
      ])
        linha(soma(a, d, r * k), soma(b, d, r * k), cor, 1.5, tracejado);
      if (n.forma === "capsula") {
        for (const d of [ux, uz]) {
          for (const [p0, s] of [
            [a, 1],
            [b, -1],
          ]) {
            let q = soma(p0, d, r);
            for (let i = 1; i <= 10; i++) {
              const ang = (i / 10) * Math.PI;
              const e = soma(soma(p0, d, Math.cos(ang) * r), uy, Math.sin(ang) * r * s);
              linha(q, e, cor, 1.5, tracejado);
              q = e;
            }
          }
        }
      }
    };

    const visitar = (n) => {
      if (n.constructor?.fisico && n.matriz) {
        const ehForma = !!n.constructor.formaColisao;
        const temFilhas = !ehForma && n._temFormasFilhas?.();
        if (!temFilhas) {
          const desligada = !!n.desligada || (n instanceof Area && !n.ativa);
          const cor = desligada
            ? "#ff6b72aa"
            : n instanceof Area || n.sensor || n.pai instanceof Area
              ? "#66e0c2"
              : n instanceof Personagem || n instanceof CorpoDinamico
                ? "#ffa64d"
                : n.corDebug || "#4fd1ff";
          desenharForma(n, cor, desligada);
          if (ehForma || n instanceof Area) {
            const c = ponto(n.matriz, n.centro ?? [0, 0, 0]);
            if (esc(menos(c, cam.pos), frente) > perto) {
              const pr = render.projetar(c, {});
              g.setLineDash([]);
              g.font = '600 11px "Inter", "Segoe UI", sans-serif';
              g.fillStyle = cor;
              g.fillText(n.nome, pr.x + 6, pr.y - 4);
            }
          }
        }
      }
      for (const f of n.filhos ?? []) visitar(f);
    };
    visitar(raiz);

    // Consultas recentes de fisica.sobrepoem* e fisica.varrer* (flash magenta 0,35 s)
    const consultas = jogo.fisica?._consultasDebug;
    if (consultas?.length) {
      const agora = performance.now();
      for (let i = consultas.length - 1; i >= 0; i--) {
        if (consultas[i].ateMs < agora) consultas.splice(i, 1);
      }
      for (const q of consultas) {
        const cor = "#ff79c6";
        if (q.tipo === "esfera" && q.pos.length === 3) {
          circulo(q.pos, [1, 0, 0], [0, 1, 0], q.raio, cor, 2);
          circulo(q.pos, [0, 1, 0], [0, 0, 1], q.raio, cor, 2);
          circulo(q.pos, [0, 0, 1], [1, 0, 0], q.raio, cor, 2);
        } else if (q.tipo === "caixa" && q.pos.length === 3) {
          caixa(cantosAABB(q.pos, q.tamanho), cor, 2);
        } else if (q.tipo === "capsula" && q.pos.length === 3) {
          const meia = Math.max(0, q.altura / 2 - q.raio);
          circulo(soma(q.pos, [0, 1, 0], meia), [1, 0, 0], [0, 0, 1], q.raio, cor, 2);
          circulo(soma(q.pos, [0, 1, 0], -meia), [1, 0, 0], [0, 0, 1], q.raio, cor, 2);
        } else if (q.tipo === "varrer" && q.de.length === 3) {
          linha(q.de, q.ate, cor, 2.2);
          if (q.raio) {
            circulo(q.de, [1, 0, 0], [0, 0, 1], q.raio, cor, 1.5, true);
            circulo(q.ate, [1, 0, 0], [0, 0, 1], q.raio, cor, 2);
          } else if (q.tamanho) {
            caixa(cantosAABB(q.ate, q.tamanho), cor, 2);
          }
        }
      }
    }
    g.setLineDash([]);
  };

  ativo = { tela, fisica: jogo.fisica, raf: requestAnimationFrame(desenhar) };
  return true;
}
