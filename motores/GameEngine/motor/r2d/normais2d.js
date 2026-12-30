// Geração automática e ajuste de mapas de normais 2D (tangent-space) para sprites, formas e mosaicos.
// Convenção do Desenho2D: +X aponta para a direita, +Y aponta para cima no mundo, +Z aponta para a câmara.

const TAMANHO_MAXIMO = 512;

/** Lê os píxeis RGBA de uma imagem/canvas para um canvas temporário, limitado a 512 px por lado. */
function lerPixels(imagem) {
  if (!imagem || typeof document === "undefined") return null;
  const origL = imagem.naturalWidth || imagem.videoWidth || imagem.width || 0;
  const origA = imagem.naturalHeight || imagem.videoHeight || imagem.height || 0;
  if (origL < 1 || origA < 1) return null;
  const escala = Math.min(1, TAMANHO_MAXIMO / Math.max(origL, origA));
  const largura = Math.max(1, Math.round(origL * escala));
  const altura = Math.max(1, Math.round(origA * escala));
  const tela = document.createElement("canvas");
  tela.width = largura;
  tela.height = altura;
  const ctx = tela.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = escala < 1;
  ctx.drawImage(imagem, 0, 0, largura, altura);
  const dados = ctx.getImageData(0, 0, largura, altura).data;
  return { tela, ctx, largura, altura, dados };
}

/** Calcula uma distância aproximada (2 passagens Chamfer) até às bordas transparentes ou limite da imagem. */
function campoDistanciaBorda(dados, largura, altura, raioMax) {
  const total = largura * altura;
  const dist = new Float32Array(total);
  const inf = raioMax + 2;
  let temTransparencia = false;
  for (let i = 0; i < total; i++) {
    if (dados[i * 4 + 3] < 24) {
      dist[i] = 0;
      temTransparencia = true;
    } else {
      dist[i] = inf;
    }
  }
  // Para imagens totalmente opacas, usa a própria margem do retângulo como borda
  if (!temTransparencia) {
    for (let y = 0; y < altura; y++) {
      for (let x = 0; x < largura; x++) {
        const d = Math.min(x + 1, largura - x, y + 1, altura - y);
        dist[y * largura + x] = Math.min(raioMax, d);
      }
    }
    return dist;
  }
  // Passagem frente
  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const idx = y * largura + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x === 0 || y === 0) d = Math.min(d, 1);
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) d = Math.min(d, dist[idx - largura] + 1);
      if (x > 0 && y > 0) d = Math.min(d, dist[idx - largura - 1] + 1.414);
      if (x < largura - 1 && y > 0) d = Math.min(d, dist[idx - largura + 1] + 1.414);
      dist[idx] = d;
    }
  }
  // Passagem trás
  for (let y = altura - 1; y >= 0; y--) {
    for (let x = largura - 1; x >= 0; x--) {
      const idx = y * largura + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x === largura - 1 || y === altura - 1) d = Math.min(d, 1);
      if (x < largura - 1) d = Math.min(d, dist[idx + 1] + 1);
      if (y < altura - 1) d = Math.min(d, dist[idx + largura] + 1);
      if (x < largura - 1 && y < altura - 1) d = Math.min(d, dist[idx + largura + 1] + 1.414);
      if (x > 0 && y < altura - 1) d = Math.min(d, dist[idx + largura - 1] + 1.414);
      dist[idx] = Math.min(raioMax, d);
    }
  }
  return dist;
}

/**
 * Gera um mapa de normais 2D a partir de uma imagem de sprite.
 * modo:
 * - "relevo": extrai altura pela luminância (Sobel) + chanfro suave nas bordas (ótimo para pixel art, pedras, personagens).
 * - "arredondado": cria um volume almofadado/esférico pela silhueta + relevo subtil (ótimo para moedas, esferas, mosaicos).
 * forca: intensidade do relevo (1 = normal, >1 = mais pronunciado, 0 = plano).
 */
export function gerarNormaisDeImagem(imagem, { modo = "relevo", forca = 1 } = {}) {
  const lido = lerPixels(imagem);
  if (!lido) return null;
  const { tela, ctx, largura, altura, dados } = lido;
  const total = largura * altura;
  const raioChanfro = Math.max(
    2,
    Math.min(modo === "arredondado" ? 28 : 10, Math.floor(Math.min(largura, altura) * (modo === "arredondado" ? 0.45 : 0.16))),
  );
  const dist = campoDistanciaBorda(dados, largura, altura, raioChanfro);
  const alturas = new Float32Array(total);
  const pesoLum = modo === "arredondado" ? 0.25 : 0.72;
  const pesoBorda = modo === "arredondado" ? 0.75 : 0.28;

  for (let i = 0; i < total; i++) {
    const off = i * 4;
    const alfa = dados[off + 3] / 255;
    if (alfa < 0.02) {
      alturas[i] = 0;
      continue;
    }
    const lum = (0.299 * dados[off] + 0.587 * dados[off + 1] + 0.114 * dados[off + 2]) / 255;
    const t = Math.min(1, dist[i] / raioChanfro);
    const curva = Math.sin(t * Math.PI * 0.5);
    alturas[i] = (lum * pesoLum + curva * pesoBorda) * alfa;
  }

  const saida = ctx.createImageData(largura, altura);
  const out = saida.data;
  const k = Math.max(0, Number(forca) || 0) * (modo === "arredondado" ? 2.6 : 2.2);
  const am = (x, y) => {
    const cx = x < 0 ? 0 : x >= largura ? largura - 1 : x;
    const cy = y < 0 ? 0 : y >= altura ? altura - 1 : y;
    return alturas[cy * largura + cx];
  };

  for (let y = 0; y < altura; y++) {
    for (let x = 0; x < largura; x++) {
      const idx = (y * largura + x) * 4;
      // Filtro Sobel 3x3: dh/dx cresce para a direita; dh/dyCanvas cresce para baixo (oposto ao +Y do mundo).
      const tl = am(x - 1, y - 1);
      const tc = am(x, y - 1);
      const tr = am(x + 1, y - 1);
      const ml = am(x - 1, y);
      const mr = am(x + 1, y);
      const bl = am(x - 1, y + 1);
      const bc = am(x, y + 1);
      const br = am(x + 1, y + 1);
      const gx = (tr + 2 * mr + br) - (tl + 2 * ml + bl);
      const gyCanvas = (bl + 2 * bc + br) - (tl + 2 * tc + tr);
      let nx = -gx * k;
      let ny = gyCanvas * k;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      out[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }
  ctx.putImageData(saida, 0, 0);
  return tela;
}

/** Ajusta a intensidade (forcaNormais) de um mapa de normais já existente. */
export function ajustarForcaNormais(imagemNormais, forca = 1) {
  if (!imagemNormais) return null;
  const f = Math.max(0, Number(forca ?? 1));
  if (Math.abs(f - 1) < 0.001) return imagemNormais;
  const lido = lerPixels(imagemNormais);
  if (!lido) return imagemNormais;
  const { tela, ctx, largura, altura, dados } = lido;
  const saida = ctx.createImageData(largura, altura);
  const out = saida.data;
  for (let i = 0; i < dados.length; i += 4) {
    let nx = ((dados[i] / 255) * 2 - 1) * f;
    let ny = ((dados[i + 1] / 255) * 2 - 1) * f;
    let nz = Math.max(0.05, (dados[i + 2] / 255) * 2 - 1);
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    out[i] = Math.round((nx * 0.5 + 0.5) * 255);
    out[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    out[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
    out[i + 3] = 255;
  }
  ctx.putImageData(saida, 0, 0);
  return tela;
}

/**
 * Gera um mapa de normais procedural para formas geométricas 2D sem imagem ("circulo" ou "retangulo").
 */
export function gerarNormaisForma2D(forma = "retangulo", forca = 1) {
  if (typeof document === "undefined") return null;
  const n = 64;
  const tela = document.createElement("canvas");
  tela.width = n;
  tela.height = n;
  const ctx = tela.getContext("2d");
  const img = ctx.createImageData(n, n);
  const d = img.data;
  const f = Math.max(0, Number(forca ?? 1));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = ((x + 0.5) / n) * 2 - 1; // -1 esquerda .. +1 direita
      const v = 1 - ((y + 0.5) / n) * 2; // +1 cima .. -1 baixo (mundo +Y)
      let nx = 0;
      let ny = 0;
      let nz = 1;
      if (forma === "circulo") {
        const r2 = u * u + v * v;
        if (r2 < 1) {
          nx = u * f;
          ny = v * f;
          nz = Math.sqrt(Math.max(0.04, 1 - r2));
        }
      } else {
        // retângulo chanfrado: bordas inclinadas suavemente para fora, centro plano
        const borda = 0.28;
        const dx = Math.abs(u) > 1 - borda ? ((Math.abs(u) - (1 - borda)) / borda) * Math.sign(u) : 0;
        const dy = Math.abs(v) > 1 - borda ? ((Math.abs(v) - (1 - borda)) / borda) * Math.sign(v) : 0;
        nx = dx * 0.85 * f;
        ny = dy * 0.85 * f;
        nz = Math.max(0.2, Math.sqrt(Math.max(0.04, 1 - Math.min(0.95, dx * dx + dy * dy))));
      }
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * n + x) * 4;
      d[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      d[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      d[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return tela;
}
