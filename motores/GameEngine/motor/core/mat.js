// Matemática mínima. Matrizes 4x4 em Float32Array, por colunas (como o WebGL). Nada aloca em ciclos
// quando se passa o destino.

export const GRAUS = Math.PI / 180;
export const limitar = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export function identidade(o = new Float32Array(16)) {
  o.fill(0);
  o[0] = o[5] = o[10] = o[15] = 1;
  return o;
}

export function multiplicar(o, a, b, ao = 0, bo = 0, oo = 0) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[bo + c * 4];
    const b1 = b[bo + c * 4 + 1];
    const b2 = b[bo + c * 4 + 2];
    const b3 = b[bo + c * 4 + 3];
    for (let r = 0; r < 4; r++)
      o[oo + c * 4 + r] =
        a[ao + r] * b0 + a[ao + 4 + r] * b1 + a[ao + 8 + r] * b2 + a[ao + 12 + r] * b3;
  }
  return o;
}

export function perspetiva(o, fovy, aspeto, perto, longe) {
  const f = 1 / Math.tan(fovy / 2);
  o.fill(0);
  o[0] = f / aspeto;
  o[5] = f;
  o[10] = (longe + perto) / (perto - longe);
  o[11] = -1;
  o[14] = (2 * longe * perto) / (perto - longe);
  return o;
}

export function ortografica(o, esq, dir, baixo, cima, perto, longe) {
  o.fill(0);
  o[0] = 2 / (dir - esq);
  o[5] = 2 / (cima - baixo);
  o[10] = -2 / (longe - perto);
  o[12] = -(dir + esq) / (dir - esq);
  o[13] = -(cima + baixo) / (cima - baixo);
  o[14] = -(longe + perto) / (longe - perto);
  o[15] = 1;
  return o;
}

/** Matriz de vista: o olho em `olho` a olhar para `alvo`. */
export function olharPara(o, olho, alvo, cima = [0, 1, 0]) {
  let zx = olho[0] - alvo[0];
  let zy = olho[1] - alvo[1];
  let zz = olho[2] - alvo[2];
  let l = Math.hypot(zx, zy, zz) || 1;
  zx /= l;
  zy /= l;
  zz /= l;
  let xx = cima[1] * zz - cima[2] * zy;
  let xy = cima[2] * zx - cima[0] * zz;
  let xz = cima[0] * zy - cima[1] * zx;
  l = Math.hypot(xx, xy, xz);
  if (l < 1e-6) {
    xx = 1;
    xy = 0;
    xz = 0;
    l = 1;
  }
  xx /= l;
  xy /= l;
  xz /= l;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  o[0] = xx;
  o[1] = yx;
  o[2] = zx;
  o[3] = 0;
  o[4] = xy;
  o[5] = yy;
  o[6] = zy;
  o[7] = 0;
  o[8] = xz;
  o[9] = yz;
  o[10] = zz;
  o[11] = 0;
  o[12] = -(xx * olho[0] + xy * olho[1] + xz * olho[2]);
  o[13] = -(yx * olho[0] + yy * olho[1] + yz * olho[2]);
  o[14] = -(zx * olho[0] + zy * olho[1] + zz * olho[2]);
  o[15] = 1;
  return o;
}

/** Matriz a partir de posição, quaternião e escala (com deslocamentos nos arrays). */
export function compor(o, p, q, s, po = 0, qo = 0, so = 0, oo = 0) {
  const x = q[qo];
  const y = q[qo + 1];
  const z = q[qo + 2];
  const w = q[qo + 3];
  const x2 = x + x;
  const y2 = y + y;
  const z2 = z + z;
  const xx = x * x2;
  const xy = x * y2;
  const xz = x * z2;
  const yy = y * y2;
  const yz = y * z2;
  const zz = z * z2;
  const wx = w * x2;
  const wy = w * y2;
  const wz = w * z2;
  const sx = s[so];
  const sy = s[so + 1];
  const sz = s[so + 2];
  o[oo] = (1 - (yy + zz)) * sx;
  o[oo + 1] = (xy + wz) * sx;
  o[oo + 2] = (xz - wy) * sx;
  o[oo + 3] = 0;
  o[oo + 4] = (xy - wz) * sy;
  o[oo + 5] = (1 - (xx + zz)) * sy;
  o[oo + 6] = (yz + wx) * sy;
  o[oo + 7] = 0;
  o[oo + 8] = (xz + wy) * sz;
  o[oo + 9] = (yz - wx) * sz;
  o[oo + 10] = (1 - (xx + yy)) * sz;
  o[oo + 11] = 0;
  o[oo + 12] = p[po];
  o[oo + 13] = p[po + 1];
  o[oo + 14] = p[po + 2];
  o[oo + 15] = 1;
  return o;
}

/** Separa uma matriz em posição, quaternião e escala (ignora cisalhamento). */
export function decompor(m, p, q, s, mo = 0, po = 0, qo = 0, so = 0) {
  let sx = Math.hypot(m[mo], m[mo + 1], m[mo + 2]);
  const sy = Math.hypot(m[mo + 4], m[mo + 5], m[mo + 6]);
  const sz = Math.hypot(m[mo + 8], m[mo + 9], m[mo + 10]);
  const det =
    m[mo] * (m[mo + 5] * m[mo + 10] - m[mo + 9] * m[mo + 6]) -
    m[mo + 4] * (m[mo + 1] * m[mo + 10] - m[mo + 9] * m[mo + 2]) +
    m[mo + 8] * (m[mo + 1] * m[mo + 6] - m[mo + 5] * m[mo + 2]);
  if (det < 0) sx = -sx;
  p[po] = m[mo + 12];
  p[po + 1] = m[mo + 13];
  p[po + 2] = m[mo + 14];
  s[so] = sx;
  s[so + 1] = sy;
  s[so + 2] = sz;
  const m00 = m[mo] / sx;
  const m10 = m[mo + 1] / sx;
  const m20 = m[mo + 2] / sx;
  const m01 = m[mo + 4] / sy;
  const m11 = m[mo + 5] / sy;
  const m21 = m[mo + 6] / sy;
  const m02 = m[mo + 8] / sz;
  const m12 = m[mo + 9] / sz;
  const m22 = m[mo + 10] / sz;
  const t = m00 + m11 + m22;
  let x, y, z, w;
  if (t > 0) {
    const k = 0.5 / Math.sqrt(t + 1);
    w = 0.25 / k;
    x = (m21 - m12) * k;
    y = (m02 - m20) * k;
    z = (m10 - m01) * k;
  } else if (m00 > m11 && m00 > m22) {
    const k = 2 * Math.sqrt(1 + m00 - m11 - m22);
    w = (m21 - m12) / k;
    x = 0.25 * k;
    y = (m01 + m10) / k;
    z = (m02 + m20) / k;
  } else if (m11 > m22) {
    const k = 2 * Math.sqrt(1 + m11 - m00 - m22);
    w = (m02 - m20) / k;
    x = (m01 + m10) / k;
    y = 0.25 * k;
    z = (m12 + m21) / k;
  } else {
    const k = 2 * Math.sqrt(1 + m22 - m00 - m11);
    w = (m10 - m01) / k;
    x = (m02 + m20) / k;
    y = (m12 + m21) / k;
    z = 0.25 * k;
  }
  q[qo] = x;
  q[qo + 1] = y;
  q[qo + 2] = z;
  q[qo + 3] = w;
}

/** Quaternião a partir de ângulos em radianos (rotação X, depois Y, depois Z). */
export function quatEuler(x, y, z, o = [0, 0, 0, 1]) {
  const c1 = Math.cos(x / 2);
  const s1 = Math.sin(x / 2);
  const c2 = Math.cos(y / 2);
  const s2 = Math.sin(y / 2);
  const c3 = Math.cos(z / 2);
  const s3 = Math.sin(z / 2);
  o[0] = s1 * c2 * c3 - c1 * s2 * s3;
  o[1] = c1 * s2 * c3 + s1 * c2 * s3;
  o[2] = c1 * c2 * s3 - s1 * s2 * c3;
  o[3] = c1 * c2 * c3 + s1 * s2 * s3;
  return o;
}

/** Quaternião a partir de um eixo [x, y, z] e de um ângulo em radianos. */
export function quatEixo(eixo, angulo, o = [0, 0, 0, 1]) {
  const l = Math.hypot(eixo[0], eixo[1], eixo[2]);
  if (l < 1e-12) {
    o[0] = 0;
    o[1] = 0;
    o[2] = 0;
    o[3] = 1;
    return o;
  }
  const s = Math.sin(angulo / 2) / l;
  o[0] = eixo[0] * s;
  o[1] = eixo[1] * s;
  o[2] = eixo[2] * s;
  o[3] = Math.cos(angulo / 2);
  return o;
}

/** Multiplica dois quaterniões: o = a * b (aplica b e depois a). */
export function quatMultiplicar(o, a, b) {
  const ax = a[0];
  const ay = a[1];
  const az = a[2];
  const aw = a[3];
  const bx = b[0];
  const by = b[1];
  const bz = b[2];
  const bw = b[3];
  o[0] = aw * bx + ax * bw + ay * bz - az * by;
  o[1] = aw * by - ax * bz + ay * bw + az * bx;
  o[2] = aw * bz + ax * by - ay * bx + az * bw;
  o[3] = aw * bw - ax * bx - ay * by - az * bz;
  return o;
}

/** Interpolação esférica entre dois quaterniões guardados em arrays. */
export function slerp(o, oo, a, ao, b, bo, t) {
  let bx = b[bo];
  let by = b[bo + 1];
  let bz = b[bo + 2];
  let bw = b[bo + 3];
  const ax = a[ao];
  const ay = a[ao + 1];
  const az = a[ao + 2];
  const aw = a[ao + 3];
  let c = ax * bx + ay * by + az * bz + aw * bw;
  if (c < 0) {
    c = -c;
    bx = -bx;
    by = -by;
    bz = -bz;
    bw = -bw;
  }
  let ka = 1 - t;
  let kb = t;
  if (c < 0.9995) {
    const th = Math.acos(c);
    const s = Math.sin(th);
    ka = Math.sin((1 - t) * th) / s;
    kb = Math.sin(t * th) / s;
  }
  const x = ax * ka + bx * kb;
  const y = ay * ka + by * kb;
  const z = az * ka + bz * kb;
  const w = aw * ka + bw * kb;
  const l = Math.hypot(x, y, z, w) || 1;
  o[oo] = x / l;
  o[oo + 1] = y / l;
  o[oo + 2] = z / l;
  o[oo + 3] = w / l;
}

/** Cor "#rrggbb", número 0xrrggbb ou [r,g,b] em 0..1 (sRGB) -> [r,g,b] em sRGB. */
export function cor(c, destino = [0, 0, 0]) {
  if (typeof c === "string")
    c = parseInt(c.length === 4 ? c.replace(/[0-9a-f]/gi, "$&$&").slice(1) : c.slice(1), 16);
  if (typeof c === "number") {
    destino[0] = ((c >> 16) & 255) / 255;
    destino[1] = ((c >> 8) & 255) / 255;
    destino[2] = (c & 255) / 255;
  } else {
    destino[0] = c[0];
    destino[1] = c[1];
    destino[2] = c[2];
  }
  return destino;
}

/** Cor sRGB -> linear (o 3D calcula a luz em linear). */
export function corLinear(c, destino = [0, 0, 0]) {
  cor(c, destino);
  for (let i = 0; i < 3; i++)
    destino[i] =
      destino[i] <= 0.04045 ? destino[i] / 12.92 : Math.pow((destino[i] + 0.055) / 1.055, 2.4);
  return destino;
}

/** Inverte uma matriz 4x4 (column-major). Devolve false se for singular. */
export function inverter(o, m) {
  const m00 = m[0], m01 = m[1], m02 = m[2], m03 = m[3];
  const m10 = m[4], m11 = m[5], m12 = m[6], m13 = m[7];
  const m20 = m[8], m21 = m[9], m22 = m[10], m23 = m[11];
  const m30 = m[12], m31 = m[13], m32 = m[14], m33 = m[15];

  const b00 = m00 * m11 - m01 * m10;
  const b01 = m00 * m12 - m02 * m10;
  const b02 = m00 * m13 - m03 * m10;
  const b03 = m01 * m12 - m02 * m11;
  const b04 = m01 * m13 - m03 * m11;
  const b05 = m02 * m13 - m03 * m12;
  const b06 = m20 * m31 - m21 * m30;
  const b07 = m20 * m32 - m22 * m30;
  const b08 = m20 * m33 - m23 * m30;
  const b09 = m21 * m32 - m22 * m31;
  const b10 = m21 * m33 - m23 * m31;
  const b11 = m22 * m33 - m23 * m32;

  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (Math.abs(det) < 1e-12) return false;
  det = 1 / det;

  o[0] = (m11 * b11 - m12 * b10 + m13 * b09) * det;
  o[1] = (m02 * b10 - m01 * b11 - m03 * b09) * det;
  o[2] = (m31 * b05 - m32 * b04 + m33 * b03) * det;
  o[3] = (m22 * b04 - m21 * b05 - m23 * b03) * det;
  o[4] = (m12 * b08 - m10 * b11 - m13 * b07) * det;
  o[5] = (m00 * b11 - m02 * b08 + m03 * b07) * det;
  o[6] = (m32 * b02 - m30 * b05 - m33 * b01) * det;
  o[7] = (m20 * b05 - m22 * b02 + m23 * b01) * det;
  o[8] = (m10 * b10 - m11 * b08 + m13 * b06) * det;
  o[9] = (m01 * b08 - m00 * b10 - m03 * b06) * det;
  o[10] = (m30 * b04 - m31 * b02 + m33 * b00) * det;
  o[11] = (m21 * b02 - m20 * b04 - m23 * b00) * det;
  o[12] = (m11 * b07 - m10 * b09 - m12 * b06) * det;
  o[13] = (m00 * b09 - m01 * b07 + m02 * b06) * det;
  o[14] = (m31 * b01 - m30 * b03 - m32 * b00) * det;
  o[15] = (m20 * b03 - m21 * b01 + m22 * b00) * det;
  return true;
}
