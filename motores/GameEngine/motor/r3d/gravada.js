// Multidões com ossos: as animações ficam gravadas numa textura (uma linha por instante) e cada cópia só diz em que linha vai.
// O processador deixa de calcular ossos: 5000 bonecos custam tanto como 5000 caixas a quem prepara o desenho.
import { textura } from "../gl/gl.js";
import { Modelo } from "./objetos.js";

const POR_SEGUNDO = 30;

/** As animações de um modelo gravadas na placa. animacoes: nomes a gravar (todas se faltar). */
export class Gravacao {
  constructor(desenho, gltf, animacoes = Object.keys(gltf.animacoes)) {
    this.desenho = desenho;
    this.gltf = gltf;
    const partes = [];
    const sitio = new Map();
    let juntas = 0;
    for (const i of gltf.ordem) {
      const no = gltf.nos[i];
      if (no.malha < 0) continue;
      for (const prim of gltf.malhas[no.malha]) {
        const pele = no.pele >= 0 && prim.geo.ossos ? no.pele : -1;
        const chave = pele >= 0 ? "p" + pele : "n" + i;
        if (!sitio.has(chave)) {
          sitio.set(chave, juntas);
          juntas += pele >= 0 ? gltf.peles[pele].juntas.length : 1;
        }
        const de = sitio.get(chave);
        const v = prim.geo.posicao.length / 3;
        // uma parte sem pele (a espada na mão) passa a ter um osso só dela
        const ossos = new Uint16Array(v * 4);
        let pesos = prim.geo.pesos;
        if (pele >= 0) for (let k = 0; k < ossos.length; k++) ossos[k] = prim.geo.ossos[k] + de;
        else {
          ossos.fill(de);
          pesos = new Float32Array(v * 4);
          for (let k = 0; k < v; k++) pesos[k * 4] = 1;
        }
        partes.push({
          geo: { ...prim.geo, ossos, pesos, formas: null }, // numa multidão, as caras não mexem
          material: prim.material,
          no: i,
          pele,
          de,
        });
      }
    }
    this.partes = partes;
    this.juntas = juntas;
    /** nome -> { de: a primeira linha, n: quantas, duracao } */
    this.clips = {};
    let linhas = 1; // a linha 0 é a pose de repouso
    for (const nome of new Set(animacoes)) {
      const a = gltf.animacoes[nome];
      if (!a)
        throw new Error(
          `o modelo não tem a animação «${nome}». Há: ${Object.keys(gltf.animacoes).join(", ") || "nenhuma"}`,
        );
      const n = Math.max(1, Math.ceil(a.duracao * POR_SEGUNDO));
      this.clips[nome] = { de: linhas, n, duracao: a.duracao };
      linhas += n + 1; // mais uma: o fim, para misturar com a última
    }
    const gl = desenho.gl;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (linhas > max || juntas * 3 > max)
      throw new Error(
        `multidão: ${linhas} instantes de animação e ${juntas} ossos não cabem (o limite deste aparelho é ${max}). Grava menos animações.`,
      );
    const dados = new Float32Array(juntas * 12 * linhas);
    const falsas = partes.map((p) => ({
      obj: { t: new Float32Array(8), e: new Float32Array(8), _escrever() {} },
      no: p.no,
      pele: p.pele,
      geo: p.geo,
    }));
    const m = new Modelo(desenho, gltf, falsas);
    const gravar = (linha) => {
      const base = linha * juntas * 12;
      const feito = new Set();
      partes.forEach((p, i) => {
        if (feito.has(p.de)) return;
        feito.add(p.de);
        if (p.pele >= 0) return dados.set(falsas[i].obj._ossos, base + p.de * 12);
        const w = m._mundo;
        const o = p.no * 16;
        const d = base + p.de * 12;
        for (let l = 0; l < 3; l++)
          for (let c = 0; c < 4; c++) dados[d + l * 4 + c] = w[o + c * 4 + l];
      });
    };
    gravar(0);
    for (const [nome, c] of Object.entries(this.clips))
      for (let k = 0; k <= c.n; k++) {
        m.instante(nome, (c.duracao * k) / c.n);
        gravar(c.de + k);
      }
    this.linhas = linhas;
    gl.activeTexture(gl.TEXTURE4);
    this.tex = textura(gl, null, {
      largura: juntas * 3,
      altura: linhas,
      formato: gl.RGBA32F,
      filtro: "nearest",
    });
    gl.bindTexture(gl.TEXTURE_2D, this.tex.t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, juntas * 3, linhas, gl.RGBA, gl.FLOAT, dados);
  }
  /** O número a pôr em cada cópia: a animação e o tempo dela em segundos. ciclo: false fica parada no fim. */
  linha(clip, tempo, ciclo = true) {
    if (!clip) return 2;
    const d = clip.duracao || 1;
    const k = ciclo ? (((tempo % d) + d) % d) / d : Math.max(0, Math.min(1, tempo / d));
    return 2 + clip.de + Math.min(k * clip.n, clip.n - 0.001);
  }
  remover() {
    this.desenho.gl.deleteTexture(this.tex.t);
    for (const p of this.partes) this.desenho.libertarMalha(p.geo);
  }
}

/**
 * Muitas cópias de uma Gravacao. Escreve t e e (8 números por cópia, como num Objeto) com por(), e no fim chama pronto().
 *   t = x, y, z, linha, linha anterior, seno, quanto dela ainda se vê (0 a 1), cosseno   (seno e cosseno de meia volta em Y)
 *     e = sx, sy, sz, luz própria, r, g, b, opacidade
 */
/** materiais: (nome no .glb) => material, ou null para ficar o do ficheiro. */
export class Copias {
  constructor(desenho, gravacao, max, { sombra = true, material = null, materiais = null } = {}) {
    this.desenho = desenho;
    this.gravacao = gravacao;
    this.max = max;
    this.n = 0;
    this.t = new Float32Array(max * 8);
    this.e = new Float32Array(max * 8);
    this.lotes = gravacao.partes.map((p) =>
      desenho._loteGravado(
        p.geo,
        material ?? materiais?.(p.material.nome) ?? desenho._materialGltf(p.material),
        sombra,
        gravacao,
        max,
      ),
    );
  }
  limpar() {
    this.n = 0;
  }
  por(x, y, z, linha, seno, cosseno, escala, cor, luz = 0, antes = 0, peso = 0) {
    if (this.n >= this.max) return;
    const o = this.n++ * 8;
    const { t, e } = this;
    t[o] = x;
    t[o + 1] = y;
    t[o + 2] = z;
    t[o + 3] = linha;
    t[o + 4] = antes;
    t[o + 5] = seno;
    t[o + 6] = peso;
    t[o + 7] = cosseno;
    e[o] = e[o + 1] = e[o + 2] = escala;
    e[o + 3] = luz;
    e[o + 4] = cor[0];
    e[o + 5] = cor[1];
    e[o + 6] = cor[2];
    e[o + 7] = 1;
  }
  pronto() {
    for (const l of this.lotes) l.deFora(this.t, this.e, this.n);
  }
  /** Os lotes apagam-se com a malha, quando a Gravacao sai. */
  remover() {
    for (const l of this.lotes)
      if (!l.morto) {
        l.deFora(this.t, this.e, 0);
        l.usos = 0;
      }
    this.lotes = [];
  }
}
