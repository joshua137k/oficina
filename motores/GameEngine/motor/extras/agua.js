// Cascata e água sem simular fluidos: uma malha parada e shaders por camadas, que entram aos poucos.
//   camada 0: cor a escorrer   1: fios de água   2: espuma   3: relevo e cintilação
//
//   const cascata = criarCascata(render, { pos: [0, 0, -5], largura: 3, altura: 6 });
//   em desenhar: cascata.atualizar(dt);   (e po.atualizar / po.desenhar se deres partículas)
const RUIDO = `
float aguaAcaso(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float aguaRuido(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(aguaAcaso(i), aguaAcaso(i + vec2(1.0, 0.0)), f.x), mix(aguaAcaso(i + vec2(0.0, 1.0)), aguaAcaso(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/** Lençol curvo: sai da borda em cima e cai em parábola. v = 0 no topo. */
export function malhaCascata(largura = 3, altura = 6, avanco = 1.2, colunas = 24, linhas = 48) {
  const posicao = [];
  const normal = [];
  const uv = [];
  const indices = [];
  for (let j = 0; j <= linhas; j++) {
    const v = j / linhas;
    const queda = v * v;
    for (let i = 0; i <= colunas; i++) {
      const u = i / colunas;
      posicao.push((u - 0.5) * largura * (1 + 0.15 * queda), altura * (1 - queda), avanco * v);
      const ny = avanco;
      const nz = 2 * altura * v;
      const l = Math.hypot(ny, nz) || 1;
      normal.push(0, ny / l, nz / l);
      uv.push(u, v);
    }
  }
  for (let j = 0; j < linhas; j++)
    for (let i = 0; i < colunas; i++) {
      const a = j * (colunas + 1) + i;
      const b = a + colunas + 1;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  return {
    posicao: new Float32Array(posicao),
    normal: new Float32Array(normal),
    uv: new Float32Array(uv),
    indices: new Uint32Array(indices),
    limites: { min: [-largura * 0.6, 0, 0], max: [largura * 0.6, altura, avanco] },
  };
}

export function materialCascata(render, { cor = "#4aa3d6", velocidade = 0.9 } = {}) {
  return render.material({
    cor,
    brilho: 0.6,
    transparente: true,
    duplaFace: true,
    uniforms: { uCamada: 0, uVelocidade: velocidade },
    vertice: `
uniform float uCamada, uVelocidade;
${RUIDO}
void vertice(inout vec3 pos, inout vec3 normal){
  float k = smoothstep(2.0, 3.0, uCamada);
  float o = aguaRuido(vec2(aTex.x * 9.0, aTex.y * 7.0 - uTempo * uVelocidade * 7.0)) - 0.5;
  pos += normal * o * 0.28 * k * smoothstep(0.05, 0.4, aTex.y);
}`,
    superficie: `
uniform float uCamada, uVelocidade;
${RUIDO}
void superficie(inout Superficie s){
  float t = uTempo * uVelocidade;
  // acelera a cair: as riscas esticam-se em baixo
  float y = sqrt(max(vUv.y, 0.0)) * 3.0 - t;
  float fios = aguaRuido(vec2(vUv.x * 26.0, y * 3.0)) * 0.65 + aguaRuido(vec2(vUv.x * 61.0, y * 7.0)) * 0.35;
  float borda = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
  float claro = smoothstep(0.45, 0.8, fios) * clamp(uCamada, 0.0, 1.0);
  float espuma = clamp(smoothstep(0.72, 1.0, vUv.y) + smoothstep(0.08, 0.0, vUv.y), 0.0, 1.0)
               * smoothstep(0.3, 0.75, aguaRuido(vec2(vUv.x * 18.0, y * 9.0))) * clamp(uCamada - 1.0, 0.0, 1.0);
  s.cor = mix(s.cor, vec3(0.85, 0.93, 1.0), clamp(claro * 0.8 + espuma, 0.0, 1.0));
  s.emissivo += s.cor * 0.12;
  s.emissivo += vec3(1.6) * step(0.985, aguaRuido(vec2(vUv.x * 90.0, y * 30.0))) * clamp(uCamada - 2.0, 0.0, 1.0);
  s.alfa = clamp(0.55 + claro * 0.35 + espuma * 0.4, 0.0, 1.0) * borda;
}`,
  });
}

/** Superfície de lago ou rio. correnteza: [x, z] em metros por segundo. */
export function materialAgua(
  render,
  { cor = "#1f6f8b", correnteza = [0.3, 0.1], ondas = 0.06 } = {},
) {
  return render.material({
    cor,
    brilho: 0.95,
    uniforms: { uCorrenteza: correnteza, uOndas: ondas },
    superficie: `
uniform vec2 uCorrenteza;
uniform float uOndas;
${RUIDO}
float aguaAltura(vec2 p){
  return aguaRuido(p * 0.9 - uCorrenteza * uTempo) + 0.5 * aguaRuido(p * 2.3 + uCorrenteza.yx * uTempo * 1.7) + 0.25 * aguaRuido(p * 5.1 - uCorrenteza * uTempo * 2.5);
}
void superficie(inout Superficie s){
  const float e = 0.06;
  float h = aguaAltura(vMundo.xz);
  vec2 g = vec2(aguaAltura(vMundo.xz + vec2(e, 0.0)) - h, aguaAltura(vMundo.xz + vec2(0.0, e)) - h) / e;
  s.normal = normalize(vec3(-g.x * uOndas * 4.0, 1.0, -g.y * uOndas * 4.0));
}`,
  });
}

/** Junta a malha, o material e a entrada das camadas. po: um Particulas3D teu para os salpicos (opcional). */
export function criarCascata(
  render,
  {
    pos = [0, 0, 0],
    rot = 0,
    largura = 3,
    altura = 6,
    avanco = 1.2,
    cor,
    segundos = 2.5,
    po = null,
  } = {},
) {
  const material = materialCascata(render, { cor });
  const obj = render.criar(malhaCascata(largura, altura, avanco), material, {
    pos,
    rot: [0, rot, 0],
    sombra: false,
  });
  const pe = [pos[0] + Math.sin(rot) * avanco, pos[1], pos[2] + Math.cos(rot) * avanco];
  let resto = 0;
  return {
    obj,
    material,
    atualizar(dt) {
      // em qualidade baixa fica nos fios e na espuma, sem relevo
      const teto = render.qualidade === "baixa" ? 2 : 3;
      const u = material.uniforms;
      u.uCamada = Math.min(teto, u.uCamada + (dt * 3) / segundos);
      if (!po || u.uCamada < 2) return;
      resto += dt * (render.qualidade === "baixa" ? 12 : 40);
      const n = Math.floor(resto);
      resto -= n;
      for (let i = 0; i < n; i++)
        po.emitir([pe[0] + (Math.random() - 0.5) * largura, pe[1], pe[2]], 1, {
          cor: "#dff2ff",
          direcao: [0, 1, 0],
          abertura: 1.6,
          velocidade: [1, 3],
          gravidade: -8,
          vida: [0.25, 0.7],
          tamanho: [0.04, 0.1],
        });
    },
  };
}
