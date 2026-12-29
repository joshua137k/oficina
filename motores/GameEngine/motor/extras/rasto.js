// Rasto de luz atrás de uma arma, de uma nave ou de um projétil: uma fita que segue dois pontos que se movem.
import { imagemDeRasto } from "./imagens-de-rasto.js";

// Sem imagem, uv.x é a vida de cada pedaço (1 a 0). Com imagem, uv.x anda na imagem e a vida vai no alfa da cor.
const LISO = `uniform float uForca;
void superficie(inout Superficie s){
  float vida = clamp(vUv.x, 0.0, 1.0), idade = 1.0 - vida, fio = smoothstep(0.80, 0.97, vUv.y);
  s.emissivo = s.cor * uForca * (0.55 + 1.6 * fio + 0.9 * smoothstep(0.35, 0.0, idade));
  s.alfa *= smoothstep(0.0, 0.55, vUv.y) * pow(vida, 1.6) * (0.62 + 0.38 * fio);
  s.cor = vec3(0.0); s.brilho = 0.0;
}`;
const COM_IMAGEM = `uniform float uForca, uFundoPreto;
void superficie(inout Superficie s){
  vec4 imagem = texture(uTextura, vUv);
  float vida = clamp(vCor.a, 0.0, 1.0), gasto = (1.0 - vida) * 0.7;
  float claro = max(imagem.r, max(imagem.g, imagem.b));
  float alfa = mix(imagem.a, claro, uFundoPreto);
  // a cor já vem escurecida pelo preto do fundo: com o alfa, escurecia duas vezes
  vec3 cor = mix(imagem.rgb, imagem.rgb / max(claro, 0.02), uFundoPreto);
  // ao apagar-se, desfaz-se primeiro onde a imagem é mais ténue
  s.alfa = clamp((alfa - gasto) / (1.0 - gasto), 0.0, 1.0) * smoothstep(0.0, 0.35, vida);
  s.emissivo = cor * vCor.rgb * uForca;
  s.cor = vec3(0.0); s.brilho = 0.0;
}`;
/** Com imagem há mais tiras de lado a lado: num golpe a base anda pouco e a ponta muito, e com uma só torcia. */
const TIRAS_COM_IMAGEM = 6;

/**
 * const rasto = criarRasto(render, { cor: "#ffd9a0", ponta: "#ffffff", dura: 0.18 });
 * // a cada fotograma, enquanto o golpe corta:
 * rasto.ponto(base, ponta);     // dois pontos [x, y, z] no mundo: a mão e a ponta da espada
 * rasto.atualizar(dt);          // sempre, para o rasto se apagar
 * rasto.cortar();               // o próximo ponto começa outra fita
 * As posições entre fotogramas são arredondadas em curva: o arco fica liso mesmo com poucos fps.
 * dura: segundos que cada pedaço fica à vista | brilho: força da luz | suave: pedaços entre dois fotogramas.
 * textura: uma imagem em vez da cor lisa (as cores tingem-na): "chama", "energia", "fumo", ou uma imagem ou textura
 *   tua. A direita da imagem fica junto à arma e o lado de cima na ponta.
 * modo: "repetida", a imagem repete-se a cada repeteACada metros; "esticada", vai uma vez do princípio ao fim do rasto.
 * fundoPreto: a imagem não tem transparência, e o preto dela não se vê.
 */
export function criarRasto(
  render,
  {
    cor = "#ffffff",
    ponta = null,
    dura = 0.18,
    brilho = 2.4,
    suave = 5,
    maximo = 28,
    textura = null,
    modo = "repetida",
    repeteACada = 2,
    fundoPreto = false,
  } = {},
) {
  const fatias = maximo * suave + 1;
  const tiras = textura ? TIRAS_COM_IMAGEM : 1;
  const porFatia = tiras + 1;
  const malha = render.malhaViva({
    vertices: fatias * porFatia,
    indices: (fatias - 1) * tiras * 6,
  });
  for (let k = 0; k < fatias * porFatia; k++) malha.normal.set([0, 1, 0], k * 3);
  const material = render.material({
    cor: "#ffffff",
    transparente: true,
    duplaFace: true,
    ...(textura
      ? {
          textura: typeof textura === "string" ? imagemDeRasto(textura) : textura,
          uniforms: { uForca: brilho, uFundoPreto: fundoPreto ? 1 : 0 },
          superficie: COM_IMAGEM,
        }
      : { uniforms: { uForca: brilho }, superficie: LISO }),
  });
  const objeto = render.criar(malha, material, { sombra: false });
  objeto.visivel = false;
  const cores = [linear(cor), linear(ponta ?? cor)];
  let pontos = []; // { b, p, t, novo, metros }
  let cauda = null; // o último ponto que saiu, para a imagem não dar um salto quando sai um

  const curva = (a, b, c, d, k, e) =>
    0.5 *
    (2 * b[e] +
      (c[e] - a[e]) * k +
      (2 * a[e] - 5 * b[e] + 4 * c[e] - d[e]) * k * k +
      (3 * b[e] - a[e] - 3 * c[e] + d[e]) * k * k * k);

  // os metros da fita onde ela já se apagou de todo
  const metrosDaCauda = (primeiro) => {
    if (!cauda || cauda.t <= primeiro.t) return primeiro.metros;
    const parte = Math.min(1, (dura - primeiro.t) / (cauda.t - primeiro.t));
    return primeiro.metros + (cauda.metros - primeiro.metros) * parte;
  };

  return {
    objeto,
    material,
    /** Muda as cores (para outra arma ou outro feitiço). */
    cores(base, fio = base) {
      cores[0] = linear(base);
      cores[1] = linear(fio);
      return this;
    },
    set dura(v) {
      dura = v;
    },
    get dura() {
      return dura;
    },
    get ativo() {
      return pontos.length > 1;
    },
    ponto(b, p) {
      const antes = pontos.at(-1);
      const novo = !antes || antes.fim;
      // quanto andou o meio da fita
      const andou = novo ? 0 : meia(antes, b, p);
      const metros = (novo ? 0 : antes.metros) + andou;
      pontos.push({ b: [b[0], b[1], b[2]], p: [p[0], p[1], p[2]], t: 0, novo, fim: false, metros });
      if (novo) cauda = null;
      if (pontos.length > maximo) {
        cauda = pontos.shift();
        pontos[0].novo = true;
      }
    },
    cortar() {
      if (pontos.length) pontos.at(-1).fim = true;
    },
    limpar() {
      pontos = [];
      objeto.visivel = false;
    },
    atualizar(dt) {
      for (const q of pontos) q.t += dt;
      if (cauda) cauda.t += dt;
      while (pontos.length && pontos[0].t > dura) {
        cauda = pontos.shift();
        if (pontos[0]?.novo) cauda = null;
        if (pontos.length) pontos[0].novo = true;
      }
      if (pontos.length < 2) {
        objeto.visivel = false;
        return;
      }
      let v = 0;
      let n = 0;
      // onde começa e quanto mede a fita que se está a escrever (para a imagem esticada)
      let comeca = 0;
      let mede = 1;
      const aoLongo = (metros) =>
        modo === "esticada" ? (metros - comeca) / mede : metros / Math.max(0.01, repeteACada);
      const fatia = (a, b, c, d, k, liga) => {
        const idade = Math.max(0, 1 - (b.t + (c.t - b.t) * k) / dura);
        const u = textura ? aoLongo(b.metros + (c.metros - b.metros) * k) : idade;
        for (let tira = 0; tira <= tiras; tira++) {
          const lado = tira / tiras;
          const o = v * 3;
          for (let e = 0; e < 3; e++) {
            const base = curva(a.b, b.b, c.b, d.b, k, e);
            malha.posicao[o + e] = base + (curva(a.p, b.p, c.p, d.p, k, e) - base) * lado;
            malha.cor[v * 4 + e] = cores[0][e] + (cores[1][e] - cores[0][e]) * lado;
          }
          malha.uv[v * 2] = u;
          // um nada para dentro: na borda, o filtro ia buscar cor ao lado oposto da imagem
          malha.uv[v * 2 + 1] = textura ? 0.5 - (lado - 0.5) * 0.98 : lado;
          malha.cor[v * 4 + 3] = textura ? idade : 1;
          v++;
        }
        if (!liga) return;
        for (let tira = 0; tira < tiras; tira++) {
          const nova = v - porFatia + tira;
          const velha = nova - porFatia;
          malha.indices.set([velha, velha + 1, nova + 1, velha, nova + 1, nova], n);
          n += 6;
        }
      };
      for (let i = 0; i < pontos.length - 1; i++) {
        const b = pontos[i];
        const c = pontos[i + 1];
        if (c.novo) continue;
        const a = b.novo || !i ? b : pontos[i - 1];
        const d = pontos[i + 2] && !pontos[i + 2].novo ? pontos[i + 2] : c;
        if (b.novo) {
          let ultimo = i + 1;
          while (pontos[ultimo + 1] && !pontos[ultimo + 1].novo) ultimo++;
          comeca = i ? b.metros : metrosDaCauda(b);
          mede = Math.max(1e-3, pontos[ultimo].metros - comeca);
          fatia(a, b, c, d, 0, false);
        }
        for (let k = 1; k <= suave; k++) fatia(a, b, c, d, k / suave, true);
      }
      objeto.visivel = n > 0;
      render.atualizarMalha(malha, { vertices: v, indices: n });
    },
    remover() {
      objeto.remover();
      render.libertarMalha(malha);
      if (textura) render.libertarMaterial(material);
    },
  };
}

/**
 * Quanto andou o meio de uma fita entre um ponto e o seguinte.
 * @param {{ b: number[], p: number[] }} antes
 * @param {number[]} b
 * @param {number[]} p
 */
function meia(antes, b, p) {
  const eixos = [0, 1, 2].map((e) => (b[e] + p[e] - antes.b[e] - antes.p[e]) / 2);
  return Math.hypot(...eixos);
}

function linear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [16, 8, 0].map((d) => {
    const c = ((n >> d) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}
