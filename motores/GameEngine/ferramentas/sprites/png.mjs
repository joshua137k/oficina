// Escrita de PNG (RGBA, 8 bits) sem dependências. O mesmo input dá sempre os mesmos bytes.
import { deflateSync } from "node:zlib";

const TABELA = Int32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc(buf) {
  let c = -1;
  for (const b of buf) c = TABELA[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function bloco(tipo, dados) {
  const cabeca = Buffer.alloc(4);
  cabeca.writeUInt32BE(dados.length);
  const corpo = Buffer.concat([Buffer.from(tipo), dados]);
  const fim = Buffer.alloc(4);
  fim.writeUInt32BE(crc(corpo));
  return Buffer.concat([cabeca, corpo, fim]);
}

/** rgba: Uint8Array com largura*altura*4 bytes, primeira linha = topo. */
export function png(largura, altura, rgba) {
  const linha = largura * 4;
  const bruto = Buffer.alloc((linha + 1) * altura);
  for (let y = 0; y < altura; y++) {
    // filtro "sub": comprime bem sprites com zonas lisas
    const o = y * (linha + 1);
    bruto[o] = 1;
    for (let x = 0; x < linha; x++)
      bruto[o + 1 + x] = (rgba[y * linha + x] - (x >= 4 ? rgba[y * linha + x - 4] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(largura, 0);
  ihdr.writeUInt32BE(altura, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    bloco("IHDR", ihdr),
    bloco("IDAT", deflateSync(bruto, { level: 9 })),
    bloco("IEND", Buffer.alloc(0)),
  ]);
}
