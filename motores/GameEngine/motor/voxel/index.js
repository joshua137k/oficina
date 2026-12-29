// Mundo de blocos infinito: a geração, as malhas e a colisão são em Rust (backoffice/src/voxel.rs);
// aqui decide-se o que carregar, e as malhas vão para o desenho 3D.
import { Sinal } from "../nos/sinal.js";

export const BLOCOS = [
  "ar",
  "relva",
  "terra",
  "pedra",
  "areia",
  "agua",
  "tronco",
  "folhas",
  "neve",
  "tabuas",
  "tijolo",
  "vidro",
  "carvao",
  "ouro",
  "luz",
  "cacto",
];
/** BLOCO.pedra === 3 */
export const BLOCO = Object.freeze(Object.fromEntries(BLOCOS.map((nome, i) => [nome, i])));
/** Cor de cada tipo, para ícones e partículas. */
export const CORES_BLOCO = [
  "#000000",
  "#68aa42",
  "#86603e",
  "#808086",
  "#dccc90",
  "#3476c8",
  "#684a2e",
  "#3e8034",
  "#ecf2fa",
  "#bc925c",
  "#aa5242",
  "#bee8f0",
  "#3e3e44",
  "#d6b046",
  "#ffe096",
  "#488c46",
];
const MODOS = { natural: 0, ilhas: 1, plano: 2 };
export const ALTURA_VOXEL = 80;
export const NIVEL_DO_MAR = 28;

const AGUA = `void superficie(inout Superficie s){
  if (s.normal.y > 0.5) {
    s.normal = normalize(vec3(sin(vMundo.x * 1.7 + uTempo * 1.6) * 0.06 + sin(vMundo.z * 0.9 - uTempo) * 0.05, 1.0,
                              cos(vMundo.z * 1.5 + uTempo * 1.3) * 0.06));
  }
}`;
// o Rust marca os blocos que brilham com alfa 0
const OPACO = `void superficie(inout Superficie s){ if (vCor.a < 0.5) { s.emissivo += s.cor * 1.4; s.alfa = 1.0; } }`;

/**
 * const mundo = await criarMundoVoxel(jogo.render, { semente: 42, modo: "natural", alcance: 5 });
 * em jogo.desenhar:   mundo.atualizar(x, z);          // carrega à volta, um pouco de cada vez
 * mundo.raio(olho, direcao, 6)   -> { x, y, z, normal, distancia, tipo } ou null
 * mundo.definir(x, y, z, BLOCO.ar);                   // mundo.blocoMudou.ligar((x, y, z, tipo, antes) => ...)
 * mundo.mover({ x, y, z }, 0.3, 1.8, dx, dy, dz)      // y = pés; devolve a posição nova, noChao, parede, teto
 * mundo.exportar() / mundo.importar(lista)            // só o que mudou: a semente refaz o resto
 * modo: "natural", "ilhas" (flutuantes) ou "plano". alcance: em pedaços de 16 m.
 * Precisa do AppBuilder (backoffice em Rust); não usa a física do motor.
 */
export async function criarMundoVoxel(render, opcoes = {}) {
  if (!window.AppBridge)
    throw new Error("o mundo voxel precisa do AppBuilder (appbuilder serve ou uma app compilada)");
  const rust = await AppBridge.module("backoffice");
  if (!rust.Voxel)
    throw new Error("o backoffice é antigo: corre «node ferramentas/motor.mjs atualizar»");
  return new MundoVoxel(render, rust, opcoes);
}

export class MundoVoxel {
  constructor(render, rust, { semente = 1, modo = "natural", alcance = 5 } = {}) {
    if (!(modo in MODOS)) throw new Error("modo de mundo desconhecido: " + modo);
    this.render = render;
    this.semente = semente >>> 0;
    this.modo = modo;
    this.alcance = alcance;
    this.v = new rust.Voxel(this.semente, MODOS[modo]);
    this.blocoMudou = new Sinal("blocoMudou");
    this.pedacoCarregado = new Sinal("pedacoCarregado");
    this._opaco = render.material({ brilho: 0, superficie: OPACO });
    this._agua = render.material({
      brilho: 0.75,
      transparente: true,
      superficie: AGUA,
      duplaFace: true,
    });
    this._pedacos = new Map(); // "cx,cz" -> { cx, cz, geos: [], triangulos }
    this._fila = [];
    this._centro = "";
    this.msPorPedaco = 0;
  }

  get carregados() {
    return this._pedacos.size;
  }
  get porCarregar() {
    return this._fila.length;
  }
  /** Pedaços com blocos em memória (os que têm malha e os vizinhos). */
  get emMemoria() {
    return this.v.pedacos_em_memoria();
  }
  get triangulos() {
    let n = 0;
    for (const p of this._pedacos.values()) n += p.triangulos;
    return n;
  }

  /** Carrega o que falta à volta de (x, z), gastando no máximo «ms» (faz sempre pelo menos um). */
  atualizar(x, z, ms = 4) {
    const cx = Math.floor(x / 16);
    const cz = Math.floor(z / 16);
    const centro = `${cx},${cz},${this.alcance}`;
    if (centro !== this._centro) {
      this._centro = centro;
      const a = this.alcance;
      this._fila = [];
      for (let dz = -a; dz <= a; dz++)
        for (let dx = -a; dx <= a; dx++) {
          if (dx * dx + dz * dz > a * a + a) continue;
          if (!this._pedacos.has(`${cx + dx},${cz + dz}`))
            this._fila.push([cx + dx, cz + dz, dx * dx + dz * dz]);
        }
      this._fila.sort((p, q) => q[2] - p[2]); // o mais perto fica no fim, para sair com pop()
      for (const [chave, p] of this._pedacos) {
        const d = Math.max(Math.abs(p.cx - cx), Math.abs(p.cz - cz));
        if (d <= a + 1) continue;
        this._libertar(p);
        this._pedacos.delete(chave);
      }
      // inclui os vizinhos gerados só para fazer as malhas das bordas
      this.v.descartar_longe(cx, cz, a + 2);
    }
    const inicio = performance.now();
    while (this._fila.length) {
      const [px, pz] = this._fila.pop();
      const t0 = performance.now();
      this._construir(px, pz);
      this.msPorPedaco += (performance.now() - t0 - this.msPorPedaco) * 0.15;
      this.pedacoCarregado.emitir(px, pz);
      if (performance.now() - inicio >= ms) break;
    }
  }

  /** Constrói já os pedaços à volta (antes de começar a jogar). */
  preparar(x, z, raio = 1) {
    const cx = Math.floor(x / 16);
    const cz = Math.floor(z / 16);
    for (let dz = -raio; dz <= raio; dz++)
      for (let dx = -raio; dx <= raio; dx++)
        if (!this._pedacos.has(`${cx + dx},${cz + dz}`)) this._construir(cx + dx, cz + dz);
    this._centro = "";
  }

  _libertar(p) {
    for (const geo of p.geos) this.render.libertarMalha(geo);
    p.geos.length = 0;
  }

  _construir(cx, cz) {
    const chave = `${cx},${cz}`;
    let p = this._pedacos.get(chave);
    if (p) this._libertar(p);
    else this._pedacos.set(chave, (p = { cx, cz, geos: [], triangulos: 0 }));
    const v = this.v;
    p.triangulos = v.malha(cx, cz);
    for (const transparente of [false, true]) {
      const indices = v.malha_indices(transparente);
      if (!indices.length) continue;
      const [min, max] = v.malha_limites(transparente);
      const geo = {
        posicao: v.malha_posicao(transparente),
        normal: v.malha_normal(transparente),
        cor: v.malha_cor(transparente),
        indices,
        limites: { min: [cx * 16, min, cz * 16], max: [cx * 16 + 16, max, cz * 16 + 16] },
      };
      this.render.criar(geo, transparente ? this._agua : this._opaco, { sombra: !transparente });
      p.geos.push(geo);
    }
  }

  obter(x, y, z) {
    return this.v.obter(Math.floor(x), Math.floor(y), Math.floor(z));
  }
  solido(x, y, z) {
    const t = this.obter(x, y, z);
    return t !== BLOCO.ar && t !== BLOCO.agua;
  }
  /** y logo acima do chão mais alto em (x, z). */
  alturaEm(x, z) {
    return this.v.altura(Math.floor(x), Math.floor(z));
  }

  // pedaços cuja malha depende do bloco (o próprio e, junto às bordas, os vizinhos)
  _afetados(x, z, fora) {
    for (const dx of [-1, 0, 1])
      for (const dz of [-1, 0, 1]) {
        const chave = `${Math.floor((x + dx) / 16)},${Math.floor((z + dz) / 16)}`;
        if (this._pedacos.has(chave)) fora.add(chave);
      }
    return fora;
  }

  _refazer(chaves) {
    for (const chave of chaves) {
      const p = this._pedacos.get(chave);
      this._construir(p.cx, p.cz);
    }
  }

  /** Muda um bloco e refaz as malhas. Devolve false se não mudou nada. */
  definir(x, y, z, tipo, { avisar = true } = {}) {
    x = Math.floor(x);
    y = Math.floor(y);
    z = Math.floor(z);
    if (y < 0 || y >= ALTURA_VOXEL) return false;
    const antes = this.v.obter(x, y, z);
    if (antes === tipo || !this.v.definir(x, y, z, tipo)) return false;
    this._refazer(this._afetados(x, z, new Set()));
    if (avisar) this.blocoMudou.emitir(x, y, z, tipo, antes);
    return true;
  }

  /** Só o que o jogador mudou: [x, y, z, tipo, x, y, z, tipo, ...] */
  exportar() {
    return Array.from(this.v.alteracoes());
  }

  importar(lista) {
    const refazer = new Set();
    for (let i = 0; i + 3 < lista.length; i += 4) {
      if (this.v.definir(lista[i], lista[i + 1], lista[i + 2], lista[i + 3]))
        this._afetados(lista[i], lista[i + 2], refazer);
    }
    this._refazer(refazer);
  }

  /** Primeiro bloco no caminho do raio (a água não conta). */
  raio(origem, direcao, max = 8) {
    const r = this.v.raio(origem[0], origem[1], origem[2], direcao[0], direcao[1], direcao[2], max);
    return r.length
      ? { x: r[0], y: r[1], z: r[2], normal: [r[3], r[4], r[5]], distancia: r[6], tipo: r[7] }
      : null;
  }

  /** Move uma caixa de largura 2*meia e altura «alto», com os pés em pos. */
  mover(pos, meia, alto, dx, dy, dz) {
    const r = this.v.mover(pos.x, pos.y, pos.z, meia, alto, dx, dy, dz);
    return {
      x: r[0],
      y: r[1],
      z: r[2],
      noChao: (r[3] & 1) !== 0,
      teto: (r[3] & 2) !== 0,
      parede: (r[3] & 4) !== 0,
    };
  }

  limpar() {
    for (const p of this._pedacos.values()) this._libertar(p);
    this._pedacos.clear();
    this._fila = [];
    this._centro = "";
    this.v.free();
    this.v = null;
    this.blocoMudou.limpar();
    this.pedacoCarregado.limpar();
  }
}
