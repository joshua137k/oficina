// Leitor direto de modelos Wavefront .obj (sem passar pelo Blender).
// Suporta vértices (v), normais (vn), coordenadas de textura (vt), faces com índices negativos e polígonos > 3 lados.

/**
 * Converte o texto de um ficheiro .obj em malhas prontas para render.criar().
 * @param {string} texto Conteúdo do ficheiro .obj.
 * @returns {{ posicao: Float32Array, normal: Float32Array, uv: Float32Array, indices: Uint32Array, grupos: Array<{ nome: string, material: string, geo: object }> }}
 */
export function lerObj(texto) {
  const vs = [];
  const vts = [];
  const vns = [];
  const grupos = [];
  let grupoAtual = { nome: "Malha", material: "", faces: [] };
  grupos.push(grupoAtual);

  for (const crua of texto.split(/\r?\n/)) {
    const linha = crua.trim();
    if (!linha || linha[0] === "#") continue;
    const p = linha.split(/\s+/);
    const cmd = p[0];
    if (cmd === "v" && p.length >= 4) {
      vs.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if (cmd === "vt" && p.length >= 3) {
      vts.push(Number(p[1]), Number(p[2]));
    } else if (cmd === "vn" && p.length >= 4) {
      vns.push(Number(p[1]), Number(p[2]), Number(p[3]));
    } else if ((cmd === "o" || cmd === "g") && p.length >= 2) {
      const nome = p.slice(1).join(" ");
      if (grupoAtual.faces.length) {
        grupoAtual = { nome, material: grupoAtual.material, faces: [] };
        grupos.push(grupoAtual);
      } else {
        grupoAtual.nome = nome;
      }
    } else if (cmd === "usemtl" && p.length >= 2) {
      const mat = p.slice(1).join(" ");
      if (grupoAtual.faces.length) {
        grupoAtual = { nome: grupoAtual.nome, material: mat, faces: [] };
        grupos.push(grupoAtual);
      } else {
        grupoAtual.material = mat;
      }
    } else if (cmd === "f" && p.length >= 4) {
      const cantos = [];
      for (let i = 1; i < p.length; i++) {
        const [sv, st, sn] = p[i].split("/");
        const iv = resolver(sv, vs.length / 3);
        const it = st ? resolver(st, vts.length / 2) : -1;
        const inn = sn ? resolver(sn, vns.length / 3) : -1;
        if (iv >= 0) cantos.push([iv, it, inn]);
      }
      // Triangulação em leque para quads e n-gons
      for (let i = 1; i + 1 < cantos.length; i++) {
        grupoAtual.faces.push([cantos[0], cantos[i], cantos[i + 1]]);
      }
    }
  }

  const validos = grupos.filter((g) => g.faces.length > 0);
  const construir = (faces) => {
    const pos = [];
    const norm = [];
    const uv = [];
    const idx = [];
    const mapa = new Map();
    let semNormal = false;

    for (const tri of faces) {
      for (const [iv, it, inn] of tri) {
        const chave = `${iv}/${it}/${inn}`;
        let k = mapa.get(chave);
        if (k === undefined) {
          k = pos.length / 3;
          mapa.set(chave, k);
          pos.push(vs[iv * 3], vs[iv * 3 + 1], vs[iv * 3 + 2]);
          if (it >= 0) uv.push(vts[it * 2], 1 - vts[it * 2 + 1]);
          else uv.push(0, 0);
          if (inn >= 0) norm.push(vns[inn * 3], vns[inn * 3 + 1], vns[inn * 3 + 2]);
          else {
            semNormal = true;
            norm.push(0, 0, 0);
          }
        }
        idx.push(k);
      }
    }

    const posA = new Float32Array(pos);
    const normA = new Float32Array(norm);
    const uvA = new Float32Array(uv);
    const idxA = new Uint32Array(idx);
    if (semNormal) calcularNormais(posA, normA, idxA);
    return { posicao: posA, normal: normA, uv: uvA, indices: idxA };
  };

  const partes = validos.map((g) => ({ nome: g.nome, material: g.material, geo: construir(g.faces) }));
  const todas = validos.flatMap((g) => g.faces);
  const geral = construir(todas);
  return { ...geral, grupos: partes };
}

/**
 * Carrega e lê um ficheiro .obj a partir de um URL.
 * @param {string} url
 */
export async function carregarObj(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`não consegui ler ${url} (${r.status})`);
  return lerObj(await r.text());
}

function resolver(s, total) {
  if (!s) return -1;
  const n = Number(s);
  if (!Number.isFinite(n) || n === 0) return -1;
  return n > 0 ? n - 1 : total + n;
}

function calcularNormais(pos, norm, idx) {
  norm.fill(0);
  for (let i = 0; i < idx.length; i += 3) {
    const i0 = idx[i] * 3;
    const i1 = idx[i + 1] * 3;
    const i2 = idx[i + 2] * 3;
    const ax = pos[i1] - pos[i0];
    const ay = pos[i1 + 1] - pos[i0 + 1];
    const az = pos[i1 + 2] - pos[i0 + 2];
    const bx = pos[i2] - pos[i0];
    const by = pos[i2 + 1] - pos[i0 + 1];
    const bz = pos[i2 + 2] - pos[i0 + 2];
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    norm[i0] += nx; norm[i0 + 1] += ny; norm[i0 + 2] += nz;
    norm[i1] += nx; norm[i1 + 1] += ny; norm[i1 + 2] += nz;
    norm[i2] += nx; norm[i2 + 1] += ny; norm[i2 + 2] += nz;
  }
  for (let i = 0; i < norm.length; i += 3) {
    const l = Math.hypot(norm[i], norm[i + 1], norm[i + 2]) || 1;
    norm[i] /= l;
    norm[i + 1] /= l;
    norm[i + 2] /= l;
  }
}
