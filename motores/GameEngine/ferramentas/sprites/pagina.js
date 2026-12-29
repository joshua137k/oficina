// Corre no browser sem janela: desenha o modelo com o próprio motor e devolve os píxeis ao Node.
import { carregarGltf } from "../motor/r3d/gltf.js";
import { Desenho3D } from "../motor/r3d/desenho3d.js";
import { GRAUS } from "../motor/core/mat.js";

const MAX_FOLHA = 4096;

async function correr() {
  const pedido = await (await fetch("../pedido")).json();
  const gltf = await carregarGltf("../modelo/" + encodeURIComponent(pedido.ficheiro));
  const disponiveis = Object.keys(gltf.animacoes);

  if (pedido.apenasInfo) {
    let vertices = 0;
    let triangulos = 0;
    for (const m of gltf.malhas)
      for (const p of m) {
        vertices += p.geo.posicao.length / 3;
        triangulos += p.geo.indices.length / 3;
      }
    return responder({
      animacoes: disponiveis.map((n) => ({
        nome: n,
        duracao: +gltf.animacoes[n].duracao.toFixed(3),
      })),
      limites: gltf.limites,
      vertices,
      triangulos,
      ossos: gltf.peles[0]?.juntas.length ?? 0,
      materiais: gltf.materiais.map((m) => m.nome),
    });
  }

  // animações pedidas
  const lista = (
    pedido.animacoes ??
    (disponiveis.length ? disponiveis.map((nome) => ({ nome })) : [{ nome: null }])
  ).map((a) => {
    if (a.nome !== null && !gltf.animacoes[a.nome])
      throw new Error(
        `o modelo não tem a animação "${a.nome}". Há: ${disponiveis.join(", ") || "nenhuma"}`,
      );
    const duracao = a.nome === null ? 0 : gltf.animacoes[a.nome].duracao;
    const ciclo = a.ciclo ?? true;
    const quadros =
      a.nome === null ? 1 : Math.max(1, Math.round(a.quadros ?? duracao * (a.fps ?? pedido.fps)));
    const instantes = Array.from({ length: quadros }, (_, i) =>
      quadros === 1 ? 0 : (i * duracao) / (ciclo ? quadros : quadros - 1),
    );
    return {
      nome: a.nome ?? "parado",
      fonte: a.nome,
      quadros,
      ciclo,
      instantes,
      fps: duracao > 0 ? +(quadros / duracao).toFixed(3) : 1,
    };
  });

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const render = new Desenho3D(canvas, { suave: false, transparente: true });
  const modelo = render.modelo(gltf, { sombra: pedido.sombra });
  const gl = render.gl;

  if (pedido.luz === "plana") {
    // só a cor do material: a luz fica para o jogo (com o mapa de normais)
    render.ambiente = { ceu: "#ffffff", chao: "#ffffff" };
    render.sol.intensidade = 0;
  } else {
    // luz "cozida" no sprite, vinda de cima, da esquerda e da frente
    render.ambiente = { ceu: "#aab4c8", chao: "#6a625a" };
    render.sol = {
      direcao: [0.45, -0.75, -0.5],
      cor: "#fff4e4",
      intensidade: 0.85,
      sombra: !!pedido.sombra,
      area: 1,
      centro: [0, 0, 0],
    };
  }

  const e = pedido.elevacao * GRAUS;
  const cima = [0, Math.cos(e), -Math.sin(e)];
  const atras = [0, Math.sin(e), Math.cos(e)];
  const { min, max } = gltf.limites;
  let raio = 0;
  for (let i = 0; i < 8; i++)
    raio = Math.max(
      raio,
      Math.hypot(i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]),
    );
  raio = (raio || 1) * 1.4;
  render.sol.area = raio * 2;
  render.sol.centro = [0, (min[1] + max[1]) / 2, 0];

  function enquadrar(centroY, alturaMundo) {
    const d = alturaMundo * 2 + raio * 4;
    const alvo = [0, cima[1] * centroY, cima[2] * centroY];
    render.camara = {
      alvo,
      pos: [alvo[0], alvo[1] + atras[1] * d, alvo[2] + atras[2] * d],
      fov: 40,
      perto: 0.01,
      longe: d * 3,
      ortografica: alturaMundo,
    };
  }

  function pose(anim, i, direcao) {
    if (anim.fonte === null) modelo.parar();
    else modelo.instante(anim.fonte, anim.instantes[i]);
    // direção 270 = de frente para a câmara; 0 = para a direita
    modelo.rodar(0, (direcao - 270 + pedido.rodarModelo) * GRAUS, 0);
  }

  const todos = [];
  for (const anim of lista)
    for (const d of pedido.direcoes)
      for (let i = 0; i < anim.quadros; i++) todos.push([anim, i, d]);

  // 1.ª passagem: medir até onde o modelo chega em todos os quadros, para o enquadramento ser fixo
  let meiaL, alto, baixo;
  const px = new Uint8Array(512 * 512 * 4);
  for (let tentativa = 0; ; tentativa++) {
    enquadrar(0, raio * 2);
    let x0 = 512;
    let x1 = -1;
    let y0 = 512;
    let y1 = -1;
    for (const [anim, i, d] of todos) {
      pose(anim, i, d);
      render.apresentar(0);
      gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, px);
      for (let y = 0; y < 512; y++)
        for (let x = 0; x < 512; x++)
          if (px[(y * 512 + x) * 4 + 3] > 0) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
    }
    if (x1 < 0) throw new Error("o modelo não aparece: verifica se tem malhas com triângulos");
    if (x0 > 0 && y0 > 0 && x1 < 511 && y1 < 511) {
      const u = (raio * 2) / 512;
      meiaL = Math.max(Math.abs(x0 - 256), Math.abs(x1 + 1 - 256)) * u;
      baixo = (y0 - 256) * u; // em relação à origem do modelo (pode ser negativo)
      alto = (y1 + 1 - 256) * u;
      break;
    }
    if (tentativa > 4) throw new Error("não consegui enquadrar o modelo");
    raio *= 2;
  }

  // tamanho dos quadros
  const margem = 2;
  const unidadePorPx = (alto - baixo) / (pedido.tamanho - margem * 2);
  const altura = pedido.tamanho;
  const largura = Math.max(8, Math.ceil((meiaL * 2) / unidadePorPx / 2) * 2 + margem * 2);
  const colunas = Math.max(...lista.map((a) => a.quadros));
  const filas = lista.length * pedido.direcoes.length;
  if (colunas * largura > MAX_FOLHA || filas * altura > MAX_FOLHA) {
    throw new Error(
      `a folha ficaria com ${colunas * largura}x${filas * altura} píxeis (máximo ${MAX_FOLHA}). Reduz "tamanho", os quadros ou as direções.`,
    );
  }

  const ss = pedido.pixelArt ? 1 : 3;
  const gl_l = largura * ss;
  const gl_a = altura * ss;
  canvas.width = gl_l;
  canvas.height = gl_a;
  const centro = (alto + baixo) / 2;
  enquadrar(centro, altura * unidadePorPx);

  const W = colunas * largura;
  const H = filas * altura;
  const cor = new Uint8Array(W * H * 4);
  const normais = pedido.normais ? new Uint8Array(W * H * 4) : null;
  if (normais)
    for (let i = 0; i < normais.length; i += 4) {
      normais[i] = 128;
      normais[i + 1] = 128;
      normais[i + 2] = 255;
      normais[i + 3] = 255;
    }
  const bruto = new Uint8Array(gl_l * gl_a * 4);

  const animacoes = {};
  let fila = 0;
  for (const anim of lista) {
    const linhas = [];
    for (const d of pedido.direcoes) {
      linhas.push(fila);
      for (let i = 0; i < anim.quadros; i++) {
        pose(anim, i, d);
        for (const passe of normais ? ["cor", "normais"] : ["cor"]) {
          render.mostrar = passe === "normais" ? "normais" : null;
          render.apresentar(0);
          gl.readPixels(0, 0, gl_l, gl_a, gl.RGBA, gl.UNSIGNED_BYTE, bruto);
          reduzir(
            bruto,
            gl_l,
            gl_a,
            ss,
            passe === "cor" ? cor : normais,
            W,
            i * largura,
            fila * altura,
            passe === "normais",
            pedido.pixelArt,
          );
        }
      }
      fila++;
    }
    animacoes[anim.nome] = { quadros: anim.quadros, fps: anim.fps, ciclo: anim.ciclo, linhas };
  }
  render.mostrar = null;
  const erro = gl.getError();
  if (erro) throw new Error("erro de WebGL ao desenhar: " + erro);

  const dados = {
    largura,
    altura,
    // onde cai a origem do modelo (os pés), de 0 a 1 a partir de cima à esquerda
    apoio: [0.5, +((centro + (altura * unidadePorPx) / 2) / (altura * unidadePorPx)).toFixed(5)],
    pixelsPorUnidade: +(1 / unidadePorPx).toFixed(4),
    direcoes: pedido.direcoes,
    animacoes,
  };
  return responder({ dados, W, H }, normais ? [cor, normais] : [cor]);
}

// média de ss x ss píxeis (com alfa premultiplicado) e virar de cima para baixo
function reduzir(origem, ol, oa, ss, destino, dl, dx, dy, eNormal, duro) {
  const l = ol / ss;
  const a = oa / ss;
  for (let y = 0; y < a; y++)
    for (let x = 0; x < l; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let soma = 0;
      for (let j = 0; j < ss; j++)
        for (let i = 0; i < ss; i++) {
          const o = ((oa - 1 - (y * ss + j)) * ol + x * ss + i) * 4;
          const al = origem[o + 3] / 255;
          r += origem[o] * al;
          g += origem[o + 1] * al;
          b += origem[o + 2] * al;
          soma += al;
        }
      const d = ((dy + y) * dl + dx + x) * 4;
      let alfa = soma / (ss * ss);
      if (duro) alfa = alfa >= 0.5 ? 1 : 0;
      if (soma > 0 && alfa > 0) {
        r /= soma;
        g /= soma;
        b /= soma;
        if (eNormal) {
          let nx = r / 127.5 - 1;
          let ny = g / 127.5 - 1;
          let nz = b / 127.5 - 1;
          const n = Math.hypot(nx, ny, nz) || 1;
          r = (nx / n + 1) * 127.5;
          g = (ny / n + 1) * 127.5;
          b = (nz / n + 1) * 127.5;
        }
        destino[d] = Math.round(r);
        destino[d + 1] = Math.round(g);
        destino[d + 2] = Math.round(b);
        destino[d + 3] = eNormal ? 255 : Math.round(alfa * 255);
      }
    }
}

async function responder(info, imagens = []) {
  const cabeca = new TextEncoder().encode(JSON.stringify(info));
  const tamanho = new Uint8Array(4);
  new DataView(tamanho.buffer).setUint32(0, cabeca.length, true);
  await fetch("../resultado", { method: "POST", body: new Blob([tamanho, cabeca, ...imagens]) });
}

correr().catch((e) => fetch("../erro", { method: "POST", body: String(e?.message || e) }));
