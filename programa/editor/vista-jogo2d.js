// A vista 2D para jogos com cenas (raiz No2D): usa o Desenho2D real do motor + grelha, gizmos e manipulação com o rato.
import { CANTOS, anguloAndado, caixaDe, cantosDa, dentroDa, pontoDaCaixa } from "./vista-2d-caixas.js";
import { PincelMapa2D } from "./pincel-mapa2d.js";

/** A quantos píxeis da caixa fica a pega de rodar. */
const LONGE_DA_CAIXA = 22;

/** ctx: { C, Desenho2D, arvore, nos, vista, cores, donoDe, encaixe(): boolean, antesDoArrasto(no, valores) } */
export function criarVistaJogo2D({
  C,
  Desenho2D,
  arvore,
  nos,
  vista,
  cores,
  donoDe,
  encaixe,
  antesDoArrasto,
}) {
  const palco = document.createElement("div");
  palco.style.cssText =
    "position:fixed;inset:0;overflow:hidden;background:#101828;z-index:5;display:none";
  const telaGl = document.createElement("canvas");
  telaGl.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
  const tela = document.createElement("canvas");
  tela.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;outline:none;touch-action:none";
  tela.tabIndex = 0;
  tela.setAttribute("aria-label", "Vista 2D do jogo: arrasta para mover, roda para aproximar");
  palco.append(telaGl, tela);
  document.body.append(palco);

  const g = tela.getContext("2d");
  let render2d = null;
  let raiz = null;
  let ativo = false;
  let sel = [];
  let isolados = null;
  let camaraSeguida = null;
  let gesto = null;
  let espaco = false;
  let ferramenta = "mover";
  let tempo = 0;

  const garantirRender = () => {
    if (!render2d) {
      render2d = new Desenho2D(telaGl);
      render2d.camara.altura = 14;
      render2d.fundo = "#131926";
      render2d.ambiente = [0.65, 0.68, 0.76];
    }
    return render2d;
  };

  const ajustarTamanho = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(palco.clientWidth * dpr));
    const h = Math.max(1, Math.round(palco.clientHeight * dpr));
    if (telaGl.width !== w || telaGl.height !== h) {
      telaGl.width = w;
      telaGl.height = h;
    }
    if (tela.width !== w || tela.height !== h) {
      tela.width = w;
      tela.height = h;
    }
  };
  new ResizeObserver(() => {
    if (ativo) ajustarTamanho();
  }).observe(palco);

  const mundoParaEcra = (wx, wy) => {
    const r = garantirRender();
    const w = palco.clientWidth || 1;
    const h = palco.clientHeight || 1;
    const meiaH = r.camara.altura / 2;
    const meiaL = meiaH * (w / h);
    return [
      ((wx - r.camara.x) / meiaL + 1) * 0.5 * w,
      (1 - (wy - r.camara.y) / meiaH) * 0.5 * h,
    ];
  };

  const ecraParaMundo = (ex, ey) => {
    const r = garantirRender();
    const w = palco.clientWidth || 1;
    const h = palco.clientHeight || 1;
    const meiaH = r.camara.altura / 2;
    const meiaL = meiaH * (w / h);
    return [
      r.camara.x + ((ex / w) * 2 - 1) * meiaL,
      r.camara.y + (1 - (ey / h) * 2) * meiaH,
    ];
  };

  /** Anda com a câmara se este ponto do mundo não se vir. */
  const mostrar = (wx, wy) => {
    const [ex, ey] = mundoParaEcra(wx, wy);
    const dentro = ex > 0 && ey > 0 && ex < palco.clientWidth && ey < palco.clientHeight;
    if (!dentro) Object.assign(garantirRender().camara, { x: wx, y: wy });
  };
  const pincel = new PincelMapa2D({
    C,
    nos,
    vista,
    cores,
    camara: { ecraParaMundo, mundoParaEcra, mostrar },
  });

  /** Onde se agarra uma caixa para a rodar, no ecrã, e o meio do lado de cima. */
  const pegaDeRodar = (caixa) => {
    const [bx, by] = mundoParaEcra(...pontoDaCaixa(caixa, 0, 1));
    return [bx - caixa.seno * LONGE_DA_CAIXA, by - caixa.cosseno * LONGE_DA_CAIXA, bx, by];
  };
  /** Um filho de um pai espelhado roda ao contrário. */
  const sentidoDe = (n) => ((n._pai2 && C.sentidoDaRotacao?.(n._pai2.mundo2d)) || 1);

  const limitesDe = (no) => {
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const juntar = (n) => {
      for (const [x, y] of cantosDa(caixaDe(n))) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    };
    const ver = (n) => {
      if (n instanceof C.No2D && n !== raiz) {
        juntar(n);
      }
      for (const f of n.filhos ?? []) ver(f);
    };
    if (no === raiz) {
      for (const f of no.filhos ?? []) ver(f);
    } else if (no instanceof C.No2D) {
      juntar(no);
    }
    if (!Number.isFinite(x0)) return null;
    return [x0, y0, x1, y1];
  };

  const emCima = (ex, ey) => {
    const [wx, wy] = ecraParaMundo(ex, ey);
    let achado = null;
    let melhorCamada = -Infinity;
    const ver = (n) => {
      if (n instanceof C.No2D && n !== raiz && n.visivelNoMundo) {
        if (dentroDa(caixaDe(n), wx, wy) && (n.temMosaicoEm?.(wx, wy) ?? true)) {
          const cam = n.mundo2d.camada;
          if (cam >= melhorCamada) {
            melhorCamada = cam;
            achado = n;
          }
        }
      }
      for (const f of n.filhos ?? []) ver(f);
    };
    if (raiz) ver(raiz);
    return donoDe(achado);
  };

  /** Verifica se o rato está numa pega de redimensionar ou rodar do único nó selecionado. */
  const pegaEm = (ex, ey) => {
    if (sel.length !== 1 || !render2d) return null;
    const n = nos.get(sel[0]);
    if (!n || !(n instanceof C.No2D) || n === raiz) return null;
    const caixa = caixaDe(n);
    const [rx, ry] = pegaDeRodar(caixa);
    if (Math.hypot(ex - rx, ey - ry) <= 9) return { tipo: "rodar", n };
    // pegas de canto para escalar/redimensionar
    for (const [sx, sy] of CANTOS) {
      const [px, py] = mundoParaEcra(...pontoDaCaixa(caixa, sx, sy));
      if (Math.hypot(ex - px, ey - py) <= 9) return { tipo: "escalar", n, sx, sy };
    }
    return null;
  };

  const aplicarCamaraDaCena = () => {
    if (!raiz || !render2d) return;
    let cam = null;
    const ver = (n) => {
      if (!cam && n instanceof C.Camara2D && n.ativa) cam = n;
      for (const f of n.filhos ?? []) ver(f);
    };
    ver(raiz);
    if (cam) {
      render2d.fundo = cam.fundo;
      const c = cam.ambiente;
      if (typeof c === "string" && c.startsWith("#") && c.length === 7) {
        render2d.ambiente = [
          parseInt(c.slice(1, 3), 16) / 255,
          parseInt(c.slice(3, 5), 16) / 255,
          parseInt(c.slice(5, 7), 16) / 255,
        ];
      }
    }
  };

  const desenharSobreposicao = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = palco.clientWidth || 1;
    const h = palco.clientHeight || 1;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    if (!render2d || !raiz) return;

    const r = render2d;
    const meiaH = r.camara.altura / 2;
    const meiaL = meiaH * (w / h);
    const pxPorMetro = h / r.camara.altura;

    // 1. grelha e eixos X/Y
    const passo = pxPorMetro < 14 ? 5 : pxPorMetro < 28 ? 2 : 1;
    const xIni = Math.floor((r.camara.x - meiaL) / passo) * passo;
    const xFim = Math.ceil((r.camara.x + meiaL) / passo) * passo;
    const yIni = Math.floor((r.camara.y - meiaH) / passo) * passo;
    const yFim = Math.ceil((r.camara.y + meiaH) / passo) * passo;

    g.lineWidth = 1;
    for (let x = xIni; x <= xFim; x += passo) {
      const [ex] = mundoParaEcra(x, 0);
      g.strokeStyle = x === 0 ? "rgba(90, 210, 120, 0.55)" : "rgba(255, 255, 255, 0.08)";
      g.beginPath();
      g.moveTo(ex, 0);
      g.lineTo(ex, h);
      g.stroke();
    }
    for (let y = yIni; y <= yFim; y += passo) {
      const [, ey] = mundoParaEcra(0, y);
      g.strokeStyle = y === 0 ? "rgba(235, 95, 95, 0.55)" : "rgba(255, 255, 255, 0.08)";
      g.beginPath();
      g.moveTo(0, ey);
      g.lineTo(w, ey);
      g.stroke();
    }

    // 2. gizmos dos nós 2D (câmara, luzes, colisores, seleção e pegas)
    const ver = (n) => {
      if (n instanceof C.No2D && n !== raiz) {
        const c = caixaDe(n);
        const [cx, cy] = mundoParaEcra(c.x, c.y);
        const bw = c.l * pxPorMetro;
        const bh = c.a * pxPorMetro;
        const escolhido = sel.includes(n._id) && n !== pincel.no;

        if (n instanceof C.Camara2D) {
          g.strokeStyle = escolhido ? cores.ativo : "rgba(255, 220, 110, 0.65)";
          g.setLineDash([6, 4]);
          g.lineWidth = escolhido ? 2 : 1.25;
          g.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
          const zmX = Math.max(0, n.zonaMorta?.[0] ?? 0);
          const zmY = Math.max(0, n.zonaMorta?.[1] ?? 0);
          if (zmX > 0 || zmY > 0) {
            g.strokeStyle = "rgba(56, 189, 248, 0.65)";
            g.setLineDash([3, 3]);
            g.strokeRect(
              cx - zmX * pxPorMetro,
              cy - zmY * pxPorMetro,
              zmX * 2 * pxPorMetro,
              zmY * 2 * pxPorMetro,
            );
          }
          if (n.limitar) {
            const [x0, y0] = mundoParaEcra(n.limitesX[0], n.limitesY[1]);
            const [x1, y1] = mundoParaEcra(n.limitesX[1], n.limitesY[0]);
            g.strokeStyle = "rgba(255, 150, 60, 0.45)";
            g.setLineDash([6, 4]);
            g.strokeRect(x0, y0, x1 - x0, y1 - y0);
          }
          g.setLineDash([]);
        } else if (n instanceof C.Luz2D) {
          const rr = n.raio * pxPorMetro;
          g.strokeStyle = escolhido ? cores.ativo : "rgba(255, 207, 134, 0.45)";
          g.setLineDash([4, 4]);
          g.lineWidth = escolhido ? 1.8 : 1;
          g.beginPath();
          if ((n.abertura ?? 360) < 359.5) {
            const dirTela = -n.mundo2d.rot;
            const meia = ((n.abertura ?? 60) * Math.PI) / 360;
            g.moveTo(cx, cy);
            g.arc(cx, cy, rr, dirTela - meia, dirTela + meia);
            g.closePath();
          } else {
            g.arc(cx, cy, rr, 0, Math.PI * 2);
          }
          g.stroke();
          g.setLineDash([]);
          g.fillStyle = n.cor;
          g.beginPath();
          g.arc(cx, cy, 5, 0, Math.PI * 2);
          g.fill();
        } else if (n instanceof C.LuzDirecional2D) {
          const angMundo = ((n.angulo + (n.mundo2d.rot * 180) / Math.PI) * Math.PI) / 180;
          // a luz vem de angMundo e aponta para o sentido oposto
          const dx = -Math.cos(angMundo);
          const dy = Math.sin(angMundo); // Y invertido no ecrã
          g.strokeStyle = escolhido ? cores.ativo : n.cor || "#fff2d6";
          g.lineWidth = escolhido ? 2 : 1.5;
          g.beginPath();
          g.arc(cx, cy, 8, 0, Math.PI * 2);
          g.stroke();
          for (const off of [-10, 0, 10]) {
            const px = cx - dy * off;
            const py = cy + dx * off;
            g.beginPath();
            g.moveTo(px + dx * 12, py + dy * 12);
            g.lineTo(px + dx * 34, py + dy * 34);
            g.stroke();
          }
        } else if (n instanceof C.Ambiente2D) {
          g.strokeStyle = escolhido ? cores.ativo : "rgba(129, 140, 248, 0.7)";
          g.lineWidth = escolhido ? 2 : 1.3;
          g.beginPath();
          g.arc(cx, cy, 10, 0, Math.PI * 2);
          g.stroke();
        } else if (n instanceof C.Junta2D) {
          const [sup, pec] = n.corpos();
          g.strokeStyle = escolhido ? cores.ativo : "#38bdf8";
          g.lineWidth = escolhido ? 2.2 : 1.5;
          g.setLineDash([4, 3]);
          for (const ligado of [sup, pec]) {
            if (!ligado) continue;
            const [lx, ly] = mundoParaEcra(ligado.mundo2d.x, ligado.mundo2d.y);
            g.beginPath();
            g.moveTo(cx, cy);
            g.lineTo(lx, ly);
            g.stroke();
          }
          g.setLineDash([]);
          g.fillStyle = "#fbbf24";
          g.beginPath();
          g.arc(cx, cy, 5.5, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = "#0f172a";
          g.lineWidth = 1.5;
          g.stroke();
        } else if (n instanceof C.MaoDoRato2D || n instanceof C.Dialogo2D) {
          g.strokeStyle = escolhido ? cores.ativo : n instanceof C.Dialogo2D ? "#38bdf8" : "#fbbf24";
          g.lineWidth = escolhido ? 2 : 1.4;
          g.strokeRect(cx - 10, cy - 8, 20, 16);
        } else if (n instanceof C.Navegacao2D) {
          // o mapa em si desenha-o o nó; aqui fica a marca dele e a área, se foi marcada à mão
          g.strokeStyle = escolhido ? cores.ativo : "#22c55e";
          g.lineWidth = escolhido ? 2 : 1.4;
          g.strokeRect(cx - 9, cy - 9, 18, 18);
          const [larguraArea, alturaArea] = n.area;
          if (larguraArea > 0 && alturaArea > 0) {
            const lado = larguraArea * pxPorMetro;
            const alto = alturaArea * pxPorMetro;
            g.setLineDash([8, 5]);
            g.strokeRect(cx - lado / 2, cy - alto / 2, lado, alto);
            g.setLineDash([]);
          }
        } else if (n instanceof C.Raio2D) {
          const m = n.mundo2d;
          const cos = Math.cos(m.rot);
          const sin = Math.sin(m.rot);
          const tx = m.x + cos * (n.alvo[0] * m.sx) - sin * (n.alvo[1] * m.sy);
          const ty = m.y + sin * (n.alvo[0] * m.sx) + cos * (n.alvo[1] * m.sy);
          const [ex, ey] = mundoParaEcra(tx, ty);
          g.strokeStyle = escolhido ? cores.ativo : "#f87171";
          g.lineWidth = escolhido ? 2.2 : 1.5;
          g.beginPath();
          g.moveTo(cx, cy);
          g.lineTo(ex, ey);
          g.stroke();
          const ang = Math.atan2(ey - cy, ex - cx);
          g.fillStyle = g.strokeStyle;
          g.beginPath();
          g.moveTo(ex, ey);
          g.lineTo(ex - 9 * Math.cos(ang - 0.45), ey - 9 * Math.sin(ang - 0.45));
          g.lineTo(ex - 9 * Math.cos(ang + 0.45), ey - 9 * Math.sin(ang + 0.45));
          g.closePath();
          g.fill();
        } else if (n instanceof C.Caminho2D) {
          const m = n.mundo2d;
          const cos = Math.cos(m.rot);
          const sin = Math.sin(m.rot);
          const { pts, controle } = n._amostrar();
          if (pts.length >= 2) {
            g.strokeStyle = escolhido ? cores.ativo : n.corEditor || "#38bdf8";
            g.lineWidth = escolhido ? 2.2 : 1.5;
            g.setLineDash([6, 4]);
            g.beginPath();
            pts.forEach(([lx, ly], idx) => {
              const wx = m.x + cos * (lx * m.sx) - sin * (ly * m.sy);
              const wy = m.y + sin * (lx * m.sx) + cos * (ly * m.sy);
              const [px, py] = mundoParaEcra(wx, wy);
              idx === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
            });
            g.stroke();
            g.setLineDash([]);
          }
          for (const [lx, ly] of controle ?? []) {
            const wx = m.x + cos * (lx * m.sx) - sin * (ly * m.sy);
            const wy = m.y + sin * (lx * m.sx) + cos * (ly * m.sy);
            const [px, py] = mundoParaEcra(wx, wy);
            g.fillStyle = escolhido ? cores.ativo : n.corEditor || "#38bdf8";
            g.beginPath();
            g.arc(px, py, 4, 0, Math.PI * 2);
            g.fill();
          }
        } else if (n instanceof C.Marcador2D) {
          const rr = Math.max(8, n.raio * pxPorMetro);
          g.strokeStyle = escolhido ? cores.ativo : n.cor || "#fbbf24";
          g.lineWidth = escolhido ? 2.2 : 1.5;
          g.beginPath();
          g.moveTo(cx - rr, cy);
          g.lineTo(cx + rr, cy);
          g.moveTo(cx, cy - rr);
          g.lineTo(cx, cy + rr);
          g.stroke();
        } else if (n instanceof C.OclusorLuz2D) {
          g.strokeStyle = escolhido ? cores.ativo : "rgba(192, 132, 252, 0.85)";
          g.setLineDash([5, 3]);
          g.lineWidth = escolhido ? 2 : 1.4;
          if (n.forma === "retangulo") {
            g.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
          } else {
            const m = n.mundo2d;
            const cos = Math.cos(m.rot);
            const sin = Math.sin(m.rot);
            const pts = n.verticesLocais();
            if (pts.length >= 3) {
              g.beginPath();
              pts.forEach(([lx, ly], idx) => {
                const wx = m.x + cos * (lx * m.sx) - sin * (ly * m.sy);
                const wy = m.y + sin * (lx * m.sx) + cos * (ly * m.sy);
                const [px, py] = mundoParaEcra(wx, wy);
                idx === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
              });
              g.closePath();
              g.stroke();
            }
          }
          g.setLineDash([]);
        } else if (n instanceof C.Som2D) {
          const rr = n.alcance * pxPorMetro;
          g.strokeStyle = escolhido ? cores.ativo : "rgba(45, 212, 191, 0.35)";
          g.setLineDash([5, 5]);
          g.lineWidth = escolhido ? 1.8 : 1;
          g.beginPath();
          g.arc(cx, cy, rr, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
        } else if (n instanceof C.Particulas2D) {
          const rr = Math.max(6, n.raioEmissao * pxPorMetro);
          g.strokeStyle = escolhido ? cores.ativo : "rgba(251, 146, 60, 0.55)";
          g.setLineDash([3, 3]);
          g.lineWidth = 1.2;
          g.beginPath();
          g.arc(cx, cy, rr, 0, Math.PI * 2);
          g.stroke();
          g.setLineDash([]);
        } else if (
          n instanceof C.CorpoFixo2D ||
          n instanceof C.CorpoDinamico2D ||
          n instanceof C.CorpoAnimado2D ||
          n instanceof C.Personagem2D ||
          n instanceof C.Inimigo2D ||
          n instanceof C.Area2D
        ) {
          g.strokeStyle = escolhido
            ? cores.ativo
            : n instanceof C.Area2D
              ? "rgba(255, 196, 80, 0.7)"
              : n instanceof C.Inimigo2D
                ? "rgba(248, 113, 113, 0.85)"
                : cores.fisica;
          g.lineWidth = escolhido ? 2 : 1.25;
          if (n.forma === "bola") {
            g.beginPath();
            g.arc(cx, cy, bw / 2, 0, Math.PI * 2);
            g.stroke();
          } else {
            g.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
          }
          if (n instanceof C.Inimigo2D && escolhido) {
            if (n.visao > 0) {
              g.strokeStyle = "rgba(248, 113, 113, 0.35)";
              g.setLineDash([5, 4]);
              g.beginPath();
              g.arc(cx, cy, n.visao * pxPorMetro, 0, Math.PI * 2);
              g.stroke();
            }
            if (n.patrulha > 0) {
              const pPx = n.patrulha * pxPorMetro;
              g.strokeStyle = "rgba(251, 191, 36, 0.7)";
              g.setLineDash([4, 3]);
              g.beginPath();
              g.moveTo(cx - pPx, cy + bh / 2 + 6);
              g.lineTo(cx + pPx, cy + bh / 2 + 6);
              g.stroke();
            }
            g.setLineDash([]);
          }
        }

        if (escolhido) {
          g.strokeStyle = cores.sel;
          g.lineWidth = 2;
          const cantos = cantosDa(c).map((canto) => mundoParaEcra(...canto));
          g.beginPath();
          cantos.forEach(([px, py], i) => (i === 0 ? g.moveTo(px, py) : g.lineTo(px, py)));
          g.closePath();
          g.stroke();
          // o ponto à volta do qual roda
          g.fillStyle = cores.sel;
          g.beginPath();
          g.arc(cx, cy, 4, 0, Math.PI * 2);
          g.fill();
          if (sel.length === 1) {
            // pegas de canto
            for (const [px, py] of cantos) {
              g.fillStyle = "#ffffff";
              g.fillRect(px - 4, py - 4, 8, 8);
              g.strokeStyle = cores.sel;
              g.lineWidth = 1.5;
              g.strokeRect(px - 4, py - 4, 8, 8);
            }
            // pega de rotação
            const [rx, ry, bx, by] = pegaDeRodar(c);
            g.strokeStyle = cores.sel;
            g.lineWidth = 1.5;
            g.beginPath();
            g.moveTo(bx, by);
            g.lineTo(rx, ry);
            g.stroke();
            g.fillStyle = cores.ativo;
            g.beginPath();
            g.arc(rx, ry, 5, 0, Math.PI * 2);
            g.fill();
            g.stroke();
          }
        }
      }
      for (const f of n.filhos ?? []) ver(f);
    };
    ver(raiz);
    pincel.desenharMarcas(g);
  };

  // ---------- rato e teclado ----------
  tela.addEventListener("pointerdown", (e) => {
    if (!ativo) return;
    tela.focus();
    const r = tela.getBoundingClientRect();
    const ex = e.clientX - r.left;
    const ey = e.clientY - r.top;
    if (e.button === 1 || espaco) {
      gesto = { tipo: "pan", ex, ey, cx: render2d.camara.x, cy: render2d.camara.y };
      tela.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button === 2) {
      gesto = { tipo: "pan-ou-menu", ex, ey, cx: render2d.camara.x, cy: render2d.camara.y, moveu: false };
      tela.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    if (pincel.no) {
      gesto = { tipo: "pintar" };
      tela.setPointerCapture(e.pointerId);
      pincel.descer(ex, ey, e);
      return;
    }

    const pega = pegaEm(ex, ey);
    if (pega) {
      const [wx, wy] = ecraParaMundo(ex, ey);
      const m = pega.n.mundo2d;
      if (pega.tipo === "rodar") {
        gesto = {
          tipo: "rodar",
          n: pega.n,
          cx: m.x,
          cy: m.y,
          angulo: Math.atan2(wy - m.y, wx - m.x),
          andou: 0,
          sentido: sentidoDe(pega.n),
          antes: pega.n.rot,
        };
      } else {
        const temTamanho = Array.isArray(pega.n.tamanho) && pega.n.tamanho.length === 2;
        gesto = {
          tipo: "escalar",
          n: pega.n,
          cx: m.x,
          cy: m.y,
          wx,
          wy,
          temTamanho,
          antes: temTamanho ? [...pega.n.tamanho] : [...pega.n.escala],
        };
      }
      tela.setPointerCapture(e.pointerId);
      return;
    }

    const alvo = emCima(ex, ey);
    if (!alvo) {
      if (e.shiftKey) return;
      sel = [];
      vista.ao.escolher?.(null, false);
      return;
    }
    if (!sel.includes(alvo._id)) {
      sel = e.shiftKey ? [...sel, alvo._id] : [alvo._id];
      vista.ao.escolher?.(alvo._id, e.shiftKey);
    }
    const lista = sel
      .map((id) => nos.get(id))
      .filter((n) => n instanceof C.No2D && n !== raiz)
      .map((n) => ({ n, antes: [...n.pos], antesMundo: [...n.mundo], antesRot: n.rot }));
    if (lista.length) {
      const [wx, wy] = ecraParaMundo(ex, ey);
      if (ferramenta === "rodar" && lista.length === 1) {
        const item = lista[0];
        gesto = {
          tipo: "rodar",
          n: item.n,
          cx: item.antesMundo[0],
          cy: item.antesMundo[1],
          angulo: Math.atan2(wy - item.antesMundo[1], wx - item.antesMundo[0]),
          andou: 0,
          sentido: sentidoDe(item.n),
          antes: item.antesRot,
        };
      } else {
        gesto = { tipo: "mover", wx, wy, lista };
      }
      tela.setPointerCapture(e.pointerId);
    }
  });

  tela.addEventListener("pointermove", (e) => {
    tela.style.cursor = ativo && pincel.no ? "crosshair" : "";
    if (!ativo || !(gesto || pincel.no)) return;
    const r = tela.getBoundingClientRect();
    const ex = e.clientX - r.left;
    const ey = e.clientY - r.top;
    if (!gesto || gesto.tipo === "pintar") {
      pincel.mover(ex, ey, e);
      return;
    }
    if (gesto.tipo === "pan" || gesto.tipo === "pan-ou-menu") {
      if (Math.hypot(ex - gesto.ex, ey - gesto.ey) > 4) {
        gesto.moveu = true;
        if (camaraSeguida) {
          camaraSeguida = null;
          render2d.camara.rotacao = 0;
          vista.ao.camara?.(null);
        }
      }
      const pxPorMetro = (palco.clientHeight || 1) / render2d.camara.altura;
      render2d.camara.x = gesto.cx - (ex - gesto.ex) / pxPorMetro;
      render2d.camara.y = gesto.cy + (ey - gesto.ey) / pxPorMetro;
      return;
    }
    if (gesto.tipo === "mover") {
      const [wx, wy] = ecraParaMundo(ex, ey);
      const dx = wx - gesto.wx;
      const dy = wy - gesto.wy;
      const snap = encaixe() ? 0.5 : 0;
      for (const item of gesto.lista) {
        let tx = item.antesMundo[0] + dx;
        let ty = item.antesMundo[1] + dy;
        if (snap) {
          tx = Math.round(tx / snap) * snap;
          ty = Math.round(ty / snap) * snap;
        }
        item.n.porEm(tx, ty);
        item.n.pos[0] = +item.n.pos[0].toFixed(3);
        item.n.pos[1] = +item.n.pos[1].toFixed(3);
        vista.ao.transformar?.(item.n._id, { pos: [...item.n.pos] }, false);
      }
      return;
    }
    if (gesto.tipo === "rodar") {
      const [wx, wy] = ecraParaMundo(ex, ey);
      const angulo = Math.atan2(wy - gesto.cy, wx - gesto.cx);
      gesto.andou += anguloAndado(gesto.angulo, angulo) * gesto.sentido;
      gesto.angulo = angulo;
      let rot = gesto.antes + (gesto.andou * 180) / Math.PI;
      if (encaixe()) rot = Math.round(rot / 15) * 15;
      else rot = +rot.toFixed(1);
      gesto.n.rot = rot;
      vista.ao.transformar?.(gesto.n._id, { rot }, false);
      return;
    }
    if (gesto.tipo === "escalar") {
      const [wx, wy] = ecraParaMundo(ex, ey);
      const dIni = Math.max(0.1, Math.hypot(gesto.wx - gesto.cx, gesto.wy - gesto.cy));
      const dAgo = Math.max(0.1, Math.hypot(wx - gesto.cx, wy - gesto.cy));
      const fator = dAgo / dIni;
      const novo = [
        Math.max(0.05, +(gesto.antes[0] * fator).toFixed(3)),
        Math.max(0.05, +(gesto.antes[1] * fator).toFixed(3)),
      ];
      const prop = gesto.temTamanho ? "tamanho" : "escala";
      gesto.n[prop] = novo;
      vista.ao.transformar?.(gesto.n._id, { [prop]: [...novo] }, false);
    }
  });

  const terminarGesto = (e) => {
    if (!gesto) return;
    if (gesto.tipo === "pintar") {
      pincel.acabar();
    } else if (gesto.tipo === "pan-ou-menu" && !gesto.moveu) {
      const r = tela.getBoundingClientRect();
      const ex = e.clientX - r.left;
      const ey = e.clientY - r.top;
      const alvo = emCima(ex, ey);
      const [wx, wy] = ecraParaMundo(ex, ey);
      vista.ao.menu?.(alvo ? alvo._id : null, ex, ey, [+wx.toFixed(3), +wy.toFixed(3)]);
    } else if (gesto.tipo === "mover") {
      const mexidos = gesto.lista.filter(
        (i) => i.n.pos[0] !== i.antes[0] || i.n.pos[1] !== i.antes[1],
      );
      for (const { n, antes } of mexidos) antesDoArrasto?.(n, { pos: antes });
      const mudancas = mexidos.map(({ n }) => ({ id: n._id, props: { pos: [...n.pos] } }));
      if (mudancas.length) vista.ao.mudouProps?.(mudancas, "Mover");
    } else if (gesto.tipo === "rodar") {
      antesDoArrasto?.(gesto.n, { rot: gesto.antes });
      if (gesto.n.rot !== gesto.antes)
        vista.ao.mudouProps?.([{ id: gesto.n._id, props: { rot: gesto.n.rot } }], "Rodar");
    } else if (gesto.tipo === "escalar") {
      const prop = gesto.temTamanho ? "tamanho" : "escala";
      antesDoArrasto?.(gesto.n, { [prop]: gesto.antes });
      if (JSON.stringify(gesto.n[prop]) !== JSON.stringify(gesto.antes))
        vista.ao.mudouProps?.([{ id: gesto.n._id, props: { [prop]: [...gesto.n[prop]] } }], "Tamanho");
    }
    gesto = null;
    try {
      tela.releasePointerCapture(e.pointerId);
    } catch {
      /* não estava preso */
    }
  };
  tela.addEventListener("pointerup", terminarGesto);
  tela.addEventListener("pointercancel", terminarGesto);
  tela.addEventListener("pointerleave", () => pincel.sair());
  tela.addEventListener("contextmenu", (e) => e.preventDefault());

  tela.addEventListener(
    "wheel",
    (e) => {
      if (!ativo || !render2d) return;
      e.preventDefault();
      if (camaraSeguida) {
        camaraSeguida = null;
        render2d.camara.rotacao = 0;
        vista.ao.camara?.(null);
      }
      const fator = e.deltaY > 0 ? 1.12 : 1 / 1.12;
      render2d.camara.altura = Math.max(2, Math.min(200, render2d.camara.altura * fator));
    },
    { passive: false },
  );

  const desenharArvore2d = (no, dt) => {
    if (isolados && no !== raiz && !isolados.includes(no._id)) {
      const algumFilho = (n) => isolados.includes(n._id) || (n.filhos ?? []).some(algumFilho);
      if (!algumFilho(no)) return;
    }
    if (no instanceof C.No2D) {
      // os que têm vida no editor (sprites, partículas) já andaram no passo da árvore
      if (typeof no.desenhar === "function") no.desenhar(dt, 1);
    }
    for (const f of no.filhos ?? []) desenharArvore2d(f, dt);
  };

  return {
    get ativo() {
      return ativo;
    },
    entrar(novaRaiz) {
      raiz = novaRaiz;
      camaraSeguida = null;
      ativo = !!(raiz && raiz instanceof C.No2D);
      palco.style.display = ativo ? "block" : "none";
      document.body.classList.toggle("vista-jogo-2d", ativo);
      if (!ativo) {
        arvore.render2d = null;
        return;
      }
      const r = garantirRender();
      arvore.render2d = r;
      const reconstruir = (n) => {
        if (n instanceof C.No2D) n._reconstruir();
        for (const f of n.filhos ?? []) reconstruir(f);
      };
      reconstruir(raiz);
      ajustarTamanho();
      aplicarCamaraDaCena();
      this.enquadrar(null);
    },
    escolher(ids) {
      sel = [...ids];
      if (pincel.no && !sel.includes(pincel.no._id)) pincel.largar();
    },
    /** @param {{ id: any, ferramenta: string, letra: string } | null} escolha Pintar um Mapa2D. null larga o pincel. */
    pincelDoMapa(escolha) {
      pincel.ligar(escolha);
      if (!escolha) tela.style.cursor = "";
    },
    ferramenta(f) {
      pincel.largar();
      ferramenta = f;
    },
    isolar(ids) {
      isolados = ids && ids.length ? [...ids] : null;
    },
    centro() {
      const r = garantirRender();
      return [+r.camara.x.toFixed(2), +r.camara.y.toFixed(2)];
    },
    enquadrar(no = null) {
      if (!ativo || !render2d) return;
      const lim = limitesDe(no ?? raiz);
      if (!lim) {
        render2d.camara.x = 0;
        render2d.camara.y = 0;
        render2d.camara.altura = 14;
        return;
      }
      const [x0, y0, x1, y1] = lim;
      const w = palco.clientWidth || 1100;
      const h = palco.clientHeight || 700;
      const aspeto = w / h;
      render2d.camara.x = (x0 + x1) / 2;
      render2d.camara.y = (y0 + y1) / 2;
      const alt = Math.max(y1 - y0, (x1 - x0) / aspeto) * 1.35;
      render2d.camara.altura = Math.max(4, Math.min(180, alt));
    },
    olhar() {
      const r = garantirRender();
      return {
        pos: [+r.camara.x.toFixed(3), +r.camara.y.toFixed(3)],
        altura: +r.camara.altura.toFixed(2),
      };
    },
    pelaCamara(id) {
      if (!render2d) return;
      camaraSeguida = id ?? null;
      if (!id) {
        render2d.camara.rotacao = 0;
        return;
      }
      const cam = nos.get(id);
      if (!cam || !(cam instanceof C.Camara2D)) {
        camaraSeguida = null;
        return;
      }
      const m = cam.mundo2d;
      render2d.camara.x = m.x + (cam.desvio?.[0] ?? 0);
      render2d.camara.y = m.y + (cam.desvio?.[1] ?? 0);
      render2d.camara.altura = cam.alturaReal;
      render2d.camara.rotacao = m.rot;
      render2d.fundo = cam.fundo;
      const c = cam.ambiente;
      if (typeof c === "string" && c.startsWith("#") && c.length === 7) {
        render2d.ambiente = [
          parseInt(c.slice(1, 3), 16) / 255,
          parseInt(c.slice(3, 5), 16) / 255,
          parseInt(c.slice(5, 7), 16) / 255,
        ];
      }
    },
    sitioEm(ex, ey) {
      const [wx, wy] = ecraParaMundo(ex, ey);
      return [+wx.toFixed(3), +wy.toFixed(3)];
    },
    tecla(e) {
      if (!ativo) return false;
      if (e.code === "Space") {
        espaco = e.type === "keydown";
        return true;
      }
      if (pincel.tecla(e)) return true;
      if (e.type === "keydown" && /^Arrow/.test(e.code) && sel.length) {
        const passo = e.shiftKey ? 1 : 0.1;
        const dx = e.code === "ArrowRight" ? passo : e.code === "ArrowLeft" ? -passo : 0;
        const dy = e.code === "ArrowUp" ? passo : e.code === "ArrowDown" ? -passo : 0;
        const mudancas = [];
        for (const id of sel) {
          const n = nos.get(id);
          if (!(n instanceof C.No2D) || n === raiz) continue;
          antesDoArrasto?.(n, { pos: [...n.pos] });
          n.pos[0] = +(n.pos[0] + dx).toFixed(3);
          n.pos[1] = +(n.pos[1] + dy).toFixed(3);
          mudancas.push({ id: n._id, props: { pos: [...n.pos] } });
        }
        if (mudancas.length) {
          e.preventDefault();
          vista.ao.mudouProps?.(mudancas, "Mover");
          return true;
        }
      }
      return false;
    },
    estatisticas() {
      const e = render2d?.estatisticas ?? { sprites: 0, chamadas: 0, luzes: 0 };
      return {
        nos: nos.size,
        sprites: e.sprites,
        triangulos: e.sprites * 2,
        chamadas: e.chamadas,
        luzes: e.luzes,
      };
    },
    desenhar(dt = 1 / 60) {
      if (!ativo || !render2d || !raiz) return;
      ajustarTamanho();
      tempo += dt;
      if (camaraSeguida) {
        const cam = nos.get(camaraSeguida);
        if (cam && cam instanceof C.Camara2D) {
          const m = cam.mundo2d;
          render2d.camara.x = m.x + (cam.desvio?.[0] ?? 0);
          render2d.camara.y = m.y + (cam.desvio?.[1] ?? 0);
          render2d.camara.altura = cam.alturaReal;
          render2d.camara.rotacao = m.rot;
        } else {
          camaraSeguida = null;
        }
      }
      aplicarCamaraDaCena();
      render2d.efeito = null;
      pincel.acertar();
      render2d.comecar(tempo);
      desenharArvore2d(raiz, dt);
      pincel.desenharPrevia(render2d);
      render2d.apresentar();
      desenharSobreposicao();
    },
  };
}
