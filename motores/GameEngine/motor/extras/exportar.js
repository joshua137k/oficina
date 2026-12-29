// Passa a cena 3D do motor para o Light Render (ray trace verdadeiro, fora do jogo).
//
//   const g = criarGravador(render, { fps: 30 });
//   em desenhar: g.capturar()          (uma vez por fotograma do vídeo)
//   g.descarregar("cena.json");        -> lightrender render cena.json -o video.mp4
//
// Para assar a luz indireta (sondas), grava UM fotograma só com o que não se mexe:
//   const g = criarGravador(render, { soParado: true }); g.capturar(); g.descarregar("parado.json");
//   lightrender sondas parado.json -o luz.sondas.json
// Os materiais com shaders teus vão só com a cor, a textura e o brilho.
import { corLinear } from "../core/mat.js";
import { comFormas } from "../r3d/formas.js";

const arredondar = (v) => Math.round(v * 1e5) / 1e5;
const lista = (a) => Array.from(a, arredondar);

export function criarGravador(
  render,
  { fps = 30, largura = 1280, altura = 720, soParado = false } = {},
) {
  const texturas = [];
  const idTextura = new Map();
  const materiais = [];
  const idMaterial = new Map();
  const malhas = [];
  const idMalha = new Map();
  const fotogramas = [];

  function textura(t) {
    if (!t?.imagem) return null;
    if (idTextura.has(t)) return idTextura.get(t);
    const tela = document.createElement("canvas");
    tela.width = Math.min(1024, t.largura);
    tela.height = Math.min(1024, t.altura);
    const c = tela.getContext("2d");
    const im = t.imagem;
    if (ArrayBuffer.isView(im.data)) {
      const origem = document.createElement("canvas");
      origem.width = im.width;
      origem.height = im.height;
      origem
        .getContext("2d")
        .putImageData(new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), 0, 0);
      c.drawImage(origem, 0, 0, tela.width, tela.height);
    } else c.drawImage(im, 0, 0, tela.width, tela.height);
    idTextura.set(t, texturas.length);
    texturas.push(tela.toDataURL("image/png"));
    return texturas.length - 1;
  }

  function material(m) {
    if (idMaterial.has(m)) return idMaterial.get(m);
    const alfa = m.cor[3];
    materiais.push({
      cor: [m.cor[0], m.cor[1], m.cor[2]],
      emissivo: [0, 1, 2].map((k) => m.emissivoLinear[k] + m.cor[k] * m.emissivo),
      rugosidade: Math.max(0.05, 1 - m.brilho),
      transmissao: m.transparente ? Math.min(0.95, 1 - alfa * 0.5) : 0,
      ior: m.transparente ? 1.05 : 1.45,
      corte: m.corte,
      textura: textura(m.textura),
    });
    idMaterial.set(m, materiais.length - 1);
    return materiais.length - 1;
  }

  function dadosDe(geo, repetir, posicao = geo.posicao, normal = geo.normal) {
    const uv = geo.uv ? lista(geo.uv).map((v, i) => v * repetir[i & 1]) : [];
    return {
      posicao: lista(posicao),
      normal: normal ? lista(normal) : [],
      uv,
      cor: geo.cor ? lista(geo.cor) : [],
      indices: Array.from(geo.indices),
    };
  }

  // personagens com ossos: os vértices vão já na pose deste fotograma
  function posar(geo, ossos) {
    const n = geo.posicao.length / 3;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    for (let v = 0; v < n; v++) {
      const x = geo.posicao[v * 3];
      const y = geo.posicao[v * 3 + 1];
      const z = geo.posicao[v * 3 + 2];
      const a = geo.normal?.[v * 3] ?? 0;
      const b = geo.normal?.[v * 3 + 1] ?? 1;
      const c = geo.normal?.[v * 3 + 2] ?? 0;
      for (let k = 0; k < 4; k++) {
        const w = geo.pesos[v * 4 + k];
        if (!w) continue;
        const o = geo.ossos[v * 4 + k] * 12;
        for (let l = 0; l < 3; l++) {
          const r = o + l * 4;
          pos[v * 3 + l] += w * (ossos[r] * x + ossos[r + 1] * y + ossos[r + 2] * z + ossos[r + 3]);
          nor[v * 3 + l] += w * (ossos[r] * a + ossos[r + 1] * b + ossos[r + 2] * c);
        }
      }
    }
    return [pos, nor];
  }

  function matriz(obj) {
    const t = obj.t;
    const e = obj.e;
    const x = t[4];
    const y = t[5];
    const z = t[6];
    const w = t[7];
    const r = [
      1 - 2 * (y * y + z * z),
      2 * (x * y - z * w),
      2 * (x * z + y * w),
      2 * (x * y + z * w),
      1 - 2 * (x * x + z * z),
      2 * (y * z - x * w),
      2 * (x * z - y * w),
      2 * (y * z + x * w),
      1 - 2 * (x * x + y * y),
    ];
    return [
      r[0] * e[0],
      r[1] * e[1],
      r[2] * e[2],
      t[0],
      r[3] * e[0],
      r[4] * e[1],
      r[5] * e[2],
      t[1],
      r[6] * e[0],
      r[7] * e[1],
      r[8] * e[2],
      t[2],
    ].map(arredondar);
  }

  function luzes() {
    const saida = [];
    const s = render.sol;
    if (s && s.intensidade > 0)
      saida.push({
        tipo: "sol",
        direcao: [...s.direcao],
        cor: corLinear(s.cor),
        intensidade: s.intensidade,
      });
    for (const l of render.luzes) {
      if (!l.visivel || l.intensidade <= 0) continue;
      saida.push({
        tipo: l.tipo,
        pos: [...l.pos],
        cor: corLinear(l.cor),
        intensidade: l.intensidade,
        alcance: l.alcance,
        direcao: [...l.direcao],
        angulo: l.angulo,
      });
    }
    return saida;
  }

  return {
    get fotogramas() {
      return fotogramas.length;
    },

    capturar() {
      const objetos = [];
      for (const o of render._lods) o._tudo?.();
      for (const lote of render._ordem) {
        if (lote.soSombra) continue;
        const geo = lote.malha.geo;
        const mat = lote.material;
        const id = material(mat);
        if (soParado && lote.juntas) continue;
        for (let i = 0; i < lote.n; i++) {
          const o = lote.objetos[i];
          if (soParado && o._segue) continue;
          let malha;
          if (lote.juntas && o._ossos) {
            const [p, n] = posar(o._formas ? comFormas(geo, o._formas) : geo, o._ossos);
            malha = malhas.push(dadosDe(geo, mat.repetir, p, n)) - 1;
          } else {
            const chave = `${lote.malha.id}|${mat.repetir}`;
            if (!idMalha.has(chave)) idMalha.set(chave, malhas.push(dadosDe(geo, mat.repetir)) - 1);
            malha = idMalha.get(chave);
          }
          objetos.push({
            malha,
            material: id,
            m: matriz(o),
            cor: [o.e[4], o.e[5], o.e[6]],
            emite: o.e[3],
          });
        }
      }
      const c = render.camara;
      fotogramas.push({
        camara: { pos: [...c.pos], alvo: [...c.alvo], fov: c.fov },
        objetos,
        luzes: luzes(),
      });
    },

    cena() {
      return {
        tipo: "cena-motor",
        largura,
        altura,
        fps,
        ...render._coresDoAmbiente(),
        fundo: corLinear(render.fundo),
        texturas,
        materiais,
        malhas,
        fotogramas,
      };
    },

    descarregar(nome = "cena.json") {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(
        new Blob([JSON.stringify(this.cena())], { type: "application/json" }),
      );
      a.download = nome;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    },
  };
}
