// Ler ficheiros .hdr (Radiance RGBE): imagens em que a luz não acaba no branco. Cada ponto tem três cores de um
// byte e um expoente que serve às três.

/**
 * @typedef {object} ImagemDeLuz
 * @property {number} largura
 * @property {number} altura
 * @property {Float32Array} dados Vermelho, verde e azul de cada ponto, lineares, da linha de cima para a de baixo.
 */

/**
 * O cabeçalho é texto e acaba numa linha vazia; a seguir vem o tamanho.
 * @param {Uint8Array} bytes
 * @returns {{ largura: number, altura: number, onde: number }} onde: o primeiro byte dos pontos.
 */
function lerCabecalho(bytes) {
  let onde = 0;
  const lerLinha = () => {
    const fim = bytes.indexOf(10, onde);
    if (fim < 0 || fim - onde > 4096) throw new Error("o ficheiro .hdr está cortado no cabeçalho");
    const linha = String.fromCharCode(...bytes.subarray(onde, fim)).trim();
    onde = fim + 1;
    return linha;
  };
  if (!lerLinha().startsWith("#?")) throw new Error("isto não é um ficheiro .hdr (Radiance)");
  for (let linha = lerLinha(); linha; linha = lerLinha()) {
    const [, formato] = /^FORMAT=(.*)$/.exec(linha) ?? [];
    if (formato && formato !== "32-bit_rle_rgbe") {
      throw new Error(`não sei ler um .hdr no formato ${formato}: grava-o em RGBE`);
    }
  }
  const tamanho = lerLinha();
  const [, altura, largura] = /^-Y (\d+) \+X (\d+)$/.exec(tamanho) ?? [];
  if (!largura) throw new Error(`não sei ler um .hdr deitado ou virado (${tamanho})`);
  return { largura: Number(largura), altura: Number(altura), onde };
}

/**
 * Uma linha comprimida: as quatro partes de cada ponto vêm separadas, cada uma com repetições.
 * @param {Uint8Array} bytes
 * @param {number} onde
 * @param {Uint8Array} linha Onde fica: vermelho, verde, azul e expoente de cada ponto.
 * @returns {number} O byte a seguir à linha.
 */
function lerLinhaComprimida(bytes, onde, linha) {
  const largura = linha.length / 4;
  for (let parte = 0; parte < 4; parte++) {
    let x = 0;
    while (x < largura) {
      let quantos = bytes[onde++];
      const repete = quantos > 128;
      if (repete) quantos -= 128;
      if (!quantos || x + quantos > largura) throw new Error("o ficheiro .hdr está estragado");
      for (let i = 0; i < quantos; i++) {
        linha[(x + i) * 4 + parte] = bytes[repete ? onde : onde + i];
      }
      onde += repete ? 1 : quantos;
      x += quantos;
    }
  }
  return onde;
}

/**
 * Uma linha à moda antiga: ponto a ponto. Um ponto 1, 1, 1, n repete o anterior n vezes.
 * @param {Uint8Array} bytes
 * @param {number} onde
 * @param {Uint8Array} linha
 * @returns {number} O byte a seguir à linha.
 */
function lerLinhaSimples(bytes, onde, linha) {
  let casa = 0;
  for (let x = 0; x < linha.length; onde += 4) {
    const eRepeticao = bytes[onde] === 1 && bytes[onde + 1] === 1 && bytes[onde + 2] === 1;
    if (!eRepeticao || !x) {
      linha.set(bytes.subarray(onde, onde + 4), x);
      x += 4;
      casa = 0;
      continue;
    }
    // várias repetições seguidas: cada uma vale 256 vezes mais do que a anterior
    const fim = Math.min(linha.length, x + bytes[onde + 3] * 256 ** casa++ * 4);
    for (; x < fim; x += 4) linha.copyWithin(x, x - 4, x);
  }
  return onde;
}

/**
 * Abre um .hdr.
 * @param {ArrayBuffer} ficheiro
 * @returns {ImagemDeLuz}
 */
export function lerHdr(ficheiro) {
  const bytes = new Uint8Array(ficheiro);
  const { largura, altura, onde: inicio } = lerCabecalho(bytes);
  const dados = new Float32Array(largura * altura * 3);
  const linha = new Uint8Array(largura * 4);
  let onde = inicio;
  for (let y = 0; y < altura; y++) {
    if (onde + 4 > bytes.length) throw new Error("o ficheiro .hdr está cortado");
    const daLinha = bytes[onde + 2] * 256 + bytes[onde + 3];
    const comprimida = bytes[onde] === 2 && bytes[onde + 1] === 2 && daLinha === largura;
    onde = comprimida
      ? lerLinhaComprimida(bytes, onde + 4, linha)
      : lerLinhaSimples(bytes, onde, linha);
    if (onde > bytes.length) throw new Error("o ficheiro .hdr está cortado");
    for (let x = 0; x < largura; x++) {
      const expoente = linha[x * 4 + 3];
      const vezes = expoente ? 2 ** (expoente - 136) : 0;
      const ponto = (y * largura + x) * 3;
      for (let canal = 0; canal < 3; canal++) dados[ponto + canal] = linha[x * 4 + canal] * vezes;
    }
  }
  return { largura, altura, dados };
}
