// Os bocados do shader de um recorte de bordas suaves (ver recorte.js).

/** Com várias amostras por píxel: o alfa passa de 0 a 1 em cerca de um píxel à volta do corte. */
const DEVAGAR = `  float recorte_ = clamp((s.alfa - uCorte) / max(fwidth(s.alfa), 1e-4) + 0.5, 0.0, 1.0);
`;

export const COBERTURA = Object.freeze({
  corte: `${DEVAGAR}  if (recorte_ <= 0.0) discard;
`,
  fim: `  saida_.a = recorte_; // quantas amostras ficam pintadas: o brilho escreve-o a mistura
`,
});

/** Com uma amostra só: o mesmo degrau, repartido por um grão preso aos pontos da imagem, para não tremer. */
export const GRAO = Object.freeze({
  corte: `${DEVAGAR}  vec2 ponto_ = vUv * vec2(textureSize(uTextura, 0));
  // o grão tem o tamanho de 1 a 2 píxeis, e só muda quando a distância dobra
  float lado_ = exp2(ceil(log2(max(max(length(dFdx(ponto_)), length(dFdy(ponto_))), 1e-4))));
  float grao_ = fract(52.9829189 * fract(dot(floor(ponto_ / lado_), vec2(0.06711056, 0.00583715))));
  if (recorte_ <= grao_) discard;
`,
  fim: "",
});
