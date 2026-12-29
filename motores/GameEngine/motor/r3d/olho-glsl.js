// Luz realista para olhos: córnea com verniz nítido, reflexo do ambiente e esclera escurecida nas margens.
// Zero texturas extras: funciona com qualquer textura de olho já existente no .glb.

const VALORES = `uniform vec4 uOlho; // brilho da córnea, força do reflexo, escurecimento das margens, profundidade da íris
`;

const PREPARAR = `
  // Córnea lisa com escurecimento suave perto das pálpebras/bordas (tira o aspeto de bola de plástico branca)
  {
    vec3 viewDirOlho_ = normalize(uCamara.xyz - vMundo);
    float bordaOlho_ = clamp(dot(normalize(vNormal), viewDirOlho_), 0.0, 1.0);
    float oclusaoBorda_ = mix(1.0 - clamp(uOlho.z, 0.0, 0.7), 1.0, smoothstep(0.12, 0.68, bordaOlho_));
    s.cor *= oclusaoBorda_;
    s.brilho = max(s.brilho, mix(0.7, 0.97, clamp(uOlho.x, 0.0, 1.0)));
  }
`;

// Injetado dentro de contribuicao(s, L, V, cor): cor e d já são multiplicados na linha seguinte.
const REFLEXO = `{
  vec3 hO_ = normalize(L + V);
  float nhO_ = max(dot(s.normal, hO_), 0.0);
  float nvO_ = max(dot(s.normal, V), 0.0);
  float fO_ = 0.04 + 0.96 * pow(1.0 - nvO_, 5.0);
  float eO_ = mix(96.0, 520.0, clamp(uOlho.x, 0.0, 1.0));
  spec += vec3(pow(nhO_, eO_) * (eO_ + 8.0) / 25.1327 * fO_ * uOlho.y * 0.12);
}
`;

/** O olho realista. @type {Partial<import("./pessoas-glsl.js").PartesDePessoa>} */
export const OLHO = Object.freeze({
  valores: VALORES,
  preparar: PREPARAR,
  reflexo: REFLEXO,
});
