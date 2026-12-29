// Núcleo do áudio 3D: carrega o Acoustic Engine (C++ compilado para WebAssembly) e expõe só CÁLCULO.
// Não toca em áudio nem no DOM, por isso corre também no Node (testes). O som sai por ./index.js.
//
//   const n = await criarNucleo({ wasm: bytesDoWasm, hrtf: bytesDoHrtfBin });
//   n.caixa([0, 1, 0], [10, 2, 10], "rocha"); n.fecharCena();
//   const sala = n.calcularSalaAgora([0, 1.6, 0]);      // ou salaIniciar/salaPasso/salaTerminar em fatias
//
// Convenções do Acoustic Engine: metros, +Y para cima, o ouvinte olha para -Z com yaw 0, +X é a direita.

/** Absorção (0 a 1) nas 7 bandas de oitava 125 Hz ... 8 kHz. Os ids 0 a 7 já existem no WASM. */
export const MATERIAIS = {
  betao: 0,
  madeira: 1,
  vidro: 2,
  alcatifa: 3,
  pladur: 4,
  rocha: 5,
  cortina: 6,
  terra: 7,
};

const FACES = [
  // 12 triângulos de uma caixa (índices dos 8 cantos)
  [0, 2, 1],
  [0, 3, 2],
  [4, 5, 6],
  [4, 6, 7],
  [0, 1, 5],
  [0, 5, 4],
  [3, 7, 6],
  [3, 6, 2],
  [0, 4, 7],
  [0, 7, 3],
  [1, 2, 6],
  [1, 6, 5],
];

export async function criarNucleo({ wasm, hrtf }) {
  const modulo = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
  // o módulo só pede 4 funções de «sistema» (escrever, fechar, procurar, aleatório): não fazem nada aqui
  const stubs = {};
  for (const i of WebAssembly.Module.imports(modulo)) (stubs[i.module] ??= {})[i.name] = () => 0;
  const { exports: e } = await WebAssembly.instantiate(modulo, stubs);
  e._initialize?.();

  const bytes = (ptr, n) => new Uint8Array(e.memory.buffer, ptr, n);
  const floats = (ptr, n) => new Float32Array(e.memory.buffer, ptr, n);
  const colocar = (dados) => {
    // copia para a memória do WASM; devolve o ponteiro (libertar depois)
    const p = e.ac_alocar(dados.byteLength);
    bytes(p, dados.byteLength).set(
      new Uint8Array(dados.buffer, dados.byteOffset, dados.byteLength),
    );
    return p;
  };

  const lido = e.ac_hrtf_carregar(
    ...(() => {
      const b = hrtf instanceof Uint8Array ? hrtf : new Uint8Array(hrtf);
      return [colocar(b), b.length];
    })(),
  );
  if (lido <= 0) throw new Error("hrtf.bin inválido");
  const taps = e.ac_hrir_amostras();
  const pHrir = e.ac_alocar(2 * taps * 4);
  const pOut = e.ac_alocar(16);
  const triangulos = []; // acumula até fecharCena()
  const materiais = [];
  let proximoId = 8;

  const idMaterial = (m) =>
    typeof m === "number"
      ? m
      : (MATERIAIS[m] ??
        (() => {
          throw new Error("material desconhecido: " + m);
        })());

  const n = {
    taps,
    medicoes: lido,
    triangulos: 0,

    /** Define um material novo: absorção nas 7 bandas (125 Hz ... 8 kHz). Devolve o id (8 a 31). */
    material(nome, absorcao, id = proximoId++) {
      const p = colocar(new Float32Array(absorcao));
      e.ac_material_definir(id, p);
      e.ac_libertar(p);
      MATERIAIS[nome] = id;
      return id;
    },

    /** Acrescenta triângulos soltos: pos = 9 números por triângulo. */
    triangulosBrutos(pos, material = "betao") {
      const m = idMaterial(material);
      const k = pos.length / 9;
      for (let i = 0; i < pos.length; i++) triangulos.push(pos[i]);
      for (let i = 0; i < k; i++) materiais.push(m);
    },

    /** Caixa (12 triângulos). Serve para uma parede, um bloco ou, vista por dentro, uma sala inteira. */
    caixa(centro, tamanho, material = "betao") {
      const [cx, cy, cz] = centro;
      const [hx, hy, hz] = [tamanho[0] / 2, tamanho[1] / 2, tamanho[2] / 2];
      const c = [];
      for (const [x, y, z] of [
        [-1, -1, -1],
        [1, -1, -1],
        [1, 1, -1],
        [-1, 1, -1],
        [-1, -1, 1],
        [1, -1, 1],
        [1, 1, 1],
        [-1, 1, 1],
      ]) {
        c.push([cx + x * hx, cy + y * hy, cz + z * hz]);
      }
      const pos = [];
      for (const f of FACES) for (const i of f) pos.push(...c[i]);
      n.triangulosBrutos(pos, material);
    },

    /** Malha qualquer: posicoes (x,y,z seguidos), indices (3 por triângulo), matriz opcional 4x4 (16 números, por colunas). */
    malha(posicoes, indices, material = "betao", matriz = null) {
      const pos = [];
      const t = (i) => {
        const x = posicoes[i * 3];
        const y = posicoes[i * 3 + 1];
        const z = posicoes[i * 3 + 2];
        if (!matriz) return [x, y, z];
        return [
          matriz[0] * x + matriz[4] * y + matriz[8] * z + matriz[12],
          matriz[1] * x + matriz[5] * y + matriz[9] * z + matriz[13],
          matriz[2] * x + matriz[6] * y + matriz[10] * z + matriz[14],
        ];
      };
      for (const i of indices) pos.push(...t(i));
      n.triangulosBrutos(pos, material);
    },

    /** Entrega a geometria ao WASM. Chama depois de todas as caixas/malhas (e de cada alteração). */
    fecharCena() {
      e.ac_cena_limpar();
      if (materiais.length) {
        const pv = colocar(new Float32Array(triangulos));
        const pm = colocar(new Uint8Array(materiais));
        e.ac_cena_triangulos(pv, pm, materiais.length);
        e.ac_libertar(pv);
        e.ac_libertar(pm);
      }
      n.triangulos = e.ac_cena_fechar();
      return n.triangulos;
    },
    limparCena() {
      triangulos.length = 0;
      materiais.length = 0;
      e.ac_cena_limpar();
      n.triangulos = 0;
    },

    /** Respostas da cabeça (esquerda e direita, `taps` valores cada) para a direção do mundo [dx,dy,dz]. */
    hrir(dx, dy, dz, yaw = 0, pitch = 0, destino = new Float32Array(2 * taps)) {
      e.ac_hrir(dx, dy, dz, yaw, pitch, pHrir);
      destino.set(floats(pHrir, 2 * taps));
      return destino;
    },

    /** Quanto a fonte está tapada: { fracao: 0 a 1 (raios bloqueados), paredes: nº médio de superfícies atravessadas }. */
    oclusao(ouvinte, fonte, raio = 0.4) {
      e.ac_oclusao(ouvinte[0], ouvinte[1], ouvinte[2], fonte[0], fonte[1], fonte[2], raio, pOut);
      const o = floats(pOut, 2);
      return { fracao: o[0], paredes: o[1] };
    },

    // ----- sala: eco e reverberação do sítio do ouvinte, em fatias -----
    /** Começa o cálculo. Devolve o nº de raios (0 = sem cena). */
    salaIniciar(ouvinte, raios = 6000, ressaltos = 40, raioRecetor = 1.0) {
      return e.ac_sala_iniciar(ouvinte[0], ouvinte[1], ouvinte[2], raios, ressaltos, raioRecetor);
    },
    /** Traça mais `raios` raios. Devolve quantos faltam (0 = acabou). */
    salaPasso(raios) {
      return e.ac_sala_passo(raios);
    },
    /** Fecha o cálculo. { amostras, taxa, esq, dir, info } ; amostras = 0 quando não há sala (espaço aberto). */
    salaTerminar(maxSegundos = 3) {
      const amostras = e.ac_sala_terminar(maxSegundos);
      const info = {
        rt60: e.ac_sala_info(0),
        volume: e.ac_sala_info(1),
        distanciaCritica: e.ac_sala_info(2),
        abertura: e.ac_sala_info(3),
        ecos: e.ac_sala_info(4),
        transicao: e.ac_sala_info(5),
        nivel: e.ac_sala_info(6),
        area: e.ac_sala_info(7),
        rt60Graves: e.ac_sala_info(8),
        rt60Agudos: e.ac_sala_info(9),
        nivelFinal: e.ac_sala_info(10),
        rt60Real: e.ac_sala_info(11),
      };
      if (!amostras) return { amostras: 0, taxa: 44100, esq: null, dir: null, info };
      return {
        amostras,
        taxa: 44100,
        esq: floats(e.ac_sala_ir(0), amostras).slice(),
        dir: floats(e.ac_sala_ir(1), amostras).slice(),
        info,
      };
    },
    /** Tudo de uma vez (bloqueia até acabar: para testes ou para o carregamento do nível). */
    calcularSalaAgora(
      ouvinte,
      { raios = 6000, ressaltos = 40, raioRecetor = 1.0, maxSegundos = 3 } = {},
    ) {
      if (!n.salaIniciar(ouvinte, raios, ressaltos, raioRecetor))
        return { amostras: 0, taxa: 44100, esq: null, dir: null, info: {} };
      while (n.salaPasso(2000) > 0);
      return n.salaTerminar(maxSegundos);
    },
  };
  return n;
}
