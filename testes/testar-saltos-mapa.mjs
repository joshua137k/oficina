// O mapa de navegação sozinho, sem página: onde se salta, onde se cai e o que fica fora.
// node testes/testar-saltos-mapa.mjs
import { readFileSync } from "node:fs";
import { criarNavegacao } from "../motores/GameEngine/motor/extras/navegacao.js";
import { problemas } from "../programa/nucleo/legivel.mjs";

let certos = 0;
let falhados = 0;

/**
 * @param {string} nome
 * @param {boolean} passou
 * @param {unknown} [extra] O que se viu, para quando falha.
 */
function verifica(nome, passou, extra) {
  if (passou) certos++;
  else falhados++;
  console.log(
    passou ? `  certo  ${nome}` : `FALHOU   ${nome}  ${JSON.stringify(extra)?.slice(0, 600)}`,
  );
}

// ---------- o mapa sozinho, sem página ----------

/**
 * Um raio contra caixas paradas.
 * @param {{ min: number[], max: number[] }[]} caixas
 */
function raioContra(caixas) {
  return (origem, direcao, max) => {
    const comprimento = Math.hypot(...direcao) || 1;
    let melhor = null;
    for (const { min, max: fim } of caixas) {
      let entra = 0;
      let sai = max;
      let eixoDaFace = 1;
      for (let eixo = 0; eixo < 3; eixo++) {
        const inverso = comprimento / direcao[eixo];
        const perto = [(min[eixo] - origem[eixo]) * inverso, (fim[eixo] - origem[eixo]) * inverso];
        if (direcao[eixo] === 0) {
          if (origem[eixo] < min[eixo] || origem[eixo] > fim[eixo]) sai = -1;
          continue;
        }
        if (Math.min(...perto) > entra) [entra, eixoDaFace] = [Math.min(...perto), eixo];
        sai = Math.min(sai, Math.max(...perto));
      }
      if (entra > sai || (melhor && melhor.distancia <= entra)) continue;
      const normal = [0, 0, 0];
      normal[eixoDaFace] = -Math.sign(direcao[eixoDaFace]);
      melhor = { distancia: entra, normal, corpo: null };
    }
    return melhor;
  };
}

/** Uma caixa pelo centro do topo: é mais fácil pensar em chãos. */
const chao = (x, y, z, largura, fundo) => ({
  min: [x - largura / 2, y - 1, z - fundo / 2],
  max: [x + largura / 2, y, z + fundo / 2],
});

/** @param {object[]} caixas @param {object} [saltos] */
function lerMapa(caixas, saltos) {
  const nav = criarNavegacao({
    min: [-8, -6, -4],
    max: [8, 8, 4],
    raio: raioContra(caixas),
    saltos,
  });
  nav.ler();
  return nav;
}

const buraco = [chao(-4, 0, 0, 6, 6), chao(4, 0, 0, 6, 6)]; // 2 metros sem chão, de x = -1 a 1
const [aqui, ali] = [
  [-4, 0, 0],
  [4, 0, 0],
];
const sem = lerMapa(buraco);
verifica("sem pedir, não há saltos", !sem.passagens.length && !sem.caminho(aqui, ali).completo);

const nav = lerMapa(buraco, { saltar: 2.5 });
const caminho = nav.caminho(aqui, ali);
const saltos = caminho.trechos.filter(Boolean);
verifica("salta um buraco de 2 m", caminho.completo && saltos.length === 1, caminho);
verifica(
  "o caminho passa pelo princípio e pelo fim do salto",
  saltos.every((salto) => {
    const qual = caminho.trechos.indexOf(salto);
    const antes = caminho.pontos[qual - 1];
    return Math.hypot(antes[0] - salto.a[0], antes[2] - salto.a[2]) < 0.01;
  }),
  caminho,
);
verifica(
  "um buraco maior do que «saltar» não se salta",
  !lerMapa(buraco, { saltar: 1 }).caminho(aqui, ali).completo,
);
const naoPode = nav.caminho(aqui, ali, { pode: () => false });
verifica(
  "quem não pode saltar não usa saltos",
  !naoPode.completo && !naoPode.trechos.some(Boolean),
);

const ponte = lerMapa([...buraco, chao(0, 0, 0, 2.2, 1.5)], { saltar: 2.5 });
verifica("com uma ponte à frente, vai a pé", !ponte.caminho(aqui, ali).trechos.some(Boolean));

const comTeto = lerMapa([...buraco, chao(0, 2.95, 0, 6, 8)], { saltar: 2.5 });
verifica("com o teto baixo não há salto", !comTeto.caminho(aqui, ali).completo);

const beira = [chao(-4, 3, 0, 6, 6), chao(4, 0, 0, 10, 6)];
const cima = [-4, 3, 0];
const queda = lerMapa(beira, { cair: 4 });
verifica("cai de 3 m para baixo", queda.caminho(cima, ali).completo, queda.passagens.length);
verifica("e não volta para cima", !queda.caminho(ali, cima).completo);
verifica("com «cair» a 2 não se atira", !lerMapa(beira, { cair: 2 }).caminho(cima, ali).completo);
const muro = lerMapa([chao(-4, 1.2, 0, 6, 6), chao(4, 0, 0, 10, 6)], { trepar: 1.5 });
verifica("sobe de um salto a uma beira de 1,2 m", muro.caminho(ali, [-4, 1.2, 0]).completo);

const aMao = lerMapa(buraco);
const versao = aMao.versao;
const sobram = aMao.porPassagens([
  { tipo: "salto", a: [-2, 0, 0], b: [2, 0, 0] },
  { tipo: "salto", a: [-2, 0, 0], b: [2, 5, 0] },
]);
verifica("uma passagem posta à mão entra no mapa", aMao.caminho(aqui, ali).completo);
verifica("a que não tem chão numa ponta é devolvida", sobram.length === 1 && sobram[0].b[1] === 5);
verifica("e o mapa diz que mudou", aMao.versao > versao);

// ---------- um mapa grande, lido aos bocados ----------

const grande = Array.from({ length: 60 }, (_, i) =>
  chao(-28 + (i % 10) * 6, 0, -14 + Math.floor(i / 10) * 6, 4, 4),
);
const antes = performance.now();
const cheio = criarNavegacao({
  min: [-32, -4, -18],
  max: [32, 6, 20],
  raio: raioContra(grande),
  saltos: { saltar: 3 },
});
let maior = 0;
for (let pronto = false; !pronto;) {
  const inicio = performance.now();
  pronto = cheio.ler(5);
  maior = Math.max(maior, performance.now() - inicio);
}
const demorou = performance.now() - antes;
console.log(
  `  60 plataformas: ${cheio.passagens.length} saltos em ${demorou.toFixed(0)} ms,`,
  `no máximo ${maior.toFixed(0)} ms de cada vez`,
);
verifica(
  "atravessa 9 buracos seguidos",
  cheio.caminho([-28, 0, -14], [26, 0, -14]).trechos.filter(Boolean).length === 9,
);

// ---------- o código ----------

for (const nome of ["cena/travessias", "cena/ligacoes", "extras/navegacao-saltos"]) {
  const ficheiro = new URL(`../motores/GameEngine/motor/${nome}.js`, import.meta.url);
  const achados = problemas(readFileSync(ficheiro, "utf8"));
  verifica(`${nome}.js cumpre as regras do código que se lê`, !achados.length, achados);
}

console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
