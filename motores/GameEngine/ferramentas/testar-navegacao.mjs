#!/usr/bin/env node
// A navegação a pé (motor/extras/navegacao.js) contra um mundo de caixas e rampas.   node ferramentas/testar-navegacao.mjs
import { criarNavegacao } from "../motor/extras/navegacao.js";
let bem = 0;
let mal = 0;
const ver = (nome, c, x = "") => {
  if (c) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome, x);
  }
};
// um raio contra caixas [x0,y0,z0,x1,y1,z1]; as rampas são {rampa: [x0,z0,x1,z1], y0, y1} e sobem em x
const mundo = (caixas) => (o, d, max) => {
  let m = null;
  for (const c of caixas) {
    if (c.rampa) {
      const [x0, z0, x1, z1] = c.rampa;
      const k = (c.y1 - c.y0) / (x1 - x0);
      const f = d[1] - k * d[0];
      const t = (c.y0 + k * (o[0] - x0) - o[1]) / f;
      const x = o[0] + d[0] * t;
      const z = o[2] + d[2] * t;
      const l = Math.hypot(k, 1);
      if (f && t >= 0 && t < (m?.distancia ?? max) && x >= x0 && x <= x1 && z >= z0 && z <= z1)
        m = { distancia: t, normal: [-k / l, 1 / l, 0], corpo: c };
      continue;
    }
    let a = 0;
    let b = max;
    let e = -1;
    let s = 0;
    let falha = false;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-12) {
        if (o[k] < c[k] || o[k] > c[k + 3]) falha = true;
        continue;
      }
      let t0 = (c[k] - o[k]) / d[k];
      let t1 = (c[k + 3] - o[k]) / d[k];
      let q = -1;
      if (t0 > t1) {
        [t0, t1] = [t1, t0];
        q = 1;
      }
      if (t0 > a) {
        a = t0;
        e = k;
        s = q;
      }
      b = Math.min(b, t1);
    }
    if (falha || a > b || a >= (m?.distancia ?? max)) continue;
    const n = [0, 0, 0];
    if (e >= 0) n[e] = s;
    m = { distancia: a, normal: n, corpo: c };
  }
  return m;
};
const chao = [-10, -1, -10, 10, 0, 10];
const area = { min: [-10, -1.5, -10], max: [10, 9, 10] };
const faz = (caixas, o = {}) => {
  const n = criarNavegacao({ ...area, raio: mundo([chao, ...caixas]), ...o });
  n.ler();
  return n;
};
const toca = (pts, c, folga = 0) => {
  for (let i = 1; i < pts.length; i++)
    for (let t = 0; t <= 1; t += 0.01) {
      const x = pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t;
      const z = pts[i - 1][2] + (pts[i][2] - pts[i - 1][2]) * t;
      if (x > c[0] - folga && x < c[3] + folga && z > c[2] - folga && z < c[5] + folga) return true;
    }
  return false;
};

let n = faz([]);
let r = n.caminho([-8, 0, -8], [8, 0, 8]);
ver(
  "num plano vai a direito",
  r.completo && r.pontos.length === 2 && Math.abs(r.comprimento - Math.hypot(16, 16)) < 0.6,
  r,
);
ver("e aDireito concorda", n.aDireito([-8, 0, -8], [8, 0, 8]));
const parede = [-0.05, 0, -10, 0.05, 3, 6]; // 10 cm: mais fina do que uma casa
n = faz([parede]);
r = n.caminho([-6, 0, -6], [6, 0, -6]);
ver(
  "contorna uma parede mais fina do que a casa",
  r.completo && r.pontos.some((p) => p[2] > 6) && !toca(r.pontos, parede),
  r.pontos,
);
ver("e não lhe roça: fica a mais de 25 cm", !toca(r.pontos, parede, 0.25), r.pontos);
ver("não se vai a direito", !n.aDireito([-6, 0, -6], [6, 0, -6]));
n = faz([[-0.1, 0, -10, 0.1, 3, 10]]);
r = n.caminho([-6, 0, 2], [6, 0, 2]);
ver(
  "sem passagem vai até ao mais perto, e diz que não chega",
  !r.completo && Math.abs(r.pontos.at(-1)[0]) < 1.2 && r.pontos.at(-1)[0] < 0,
  r.pontos,
);
const porta = (l) => [
  [-0.1, 0, -10, 0.1, 3, -l / 2],
  [-0.1, 0, l / 2, 0.1, 3, 10],
];
n = faz(porta(1.4));
r = n.caminho([-6, 0, 4], [6, 0, 4]);
ver("passa numa porta de 1,4 m", r.completo);
r = n.caminho([-6, 0, 4], [6, 0, 4], { raio: 0.9 });
ver("quem é largo não cabe", !r.completo);
n.tapar([-0.2, 0, -0.7], [0.2, 2, 0.7]);
ver("porta fechada: não passa", !n.caminho([-6, 0, 4], [6, 0, 4]).completo);
n.tapar([-0.2, 0, -0.7], [0.2, 2, 0.7], false);
ver("porta aberta: passa outra vez", n.caminho([-6, 0, 4], [6, 0, 4]).completo);
n.tapar([-1, 2.5, -1], [1, 3.5, 1]);
ver("o que está por cima da cabeça não tapa", n.caminho([-6, 0, 4], [6, 0, 4]).completo);
n = faz([[2, 0, -10, 10, 0.3, 10]]);
ver("sobe um degrau de 30 cm", n.caminho([-5, 0, 0], [6, 0.3, 0]).completo);
n = faz([[2, 0, -10, 10, 1, 10]]);
r = n.caminho([-5, 0, 0], [6, 1, 0]);
ver("não sobe um de 1 m", !r.completo && r.pontos.at(-1)[1] < 0.1, r.pontos.at(-1));
const andar = [[4, 2.7, -10, 10, 3, 10]];
const rampa = { rampa: [-4, -2, 4, 2], y0: 0, y1: 3 };
n = faz([...andar, rampa]);
ver("vê os dois andares", n.andares >= 2, n.andares);
r = n.caminho([-8, 0, 0], [8, 3, 6]);
ver("sobe a rampa para o andar de cima", r.completo && r.pontos.at(-1)[1] > 2.9, r.pontos);
r = n.caminho([-8, 0, 5], [8, 0, 6]);
ver(
  "e o de baixo é outro sítio",
  r.completo && r.pontos.at(-1)[1] < 0.1 && r.pontos.every((p) => p[1] < 0.3),
  r.pontos,
);
n = faz([{ rampa: [-4, -10, 4, 10], y0: 0, y1: 12 }]);
ver("uma rampa de 56° não é chão", !n.caminho([-6, 0, 0], [3, 10, 0])?.completo);
n = faz([[-3, 1.2, -10, 3, 1.5, 10]]);
ver("não passa debaixo de um teto a 1,2 m", !n.caminho([-6, 0, 0], [6, 0, 0]).completo);
n = faz([[-3, 2.2, -10, 3, 2.5, 10]]);
ver("passa debaixo de um a 2,2 m", n.caminho([-6, 0, 0], [6, 0, 0]).completo);
n = faz([[-3, 0, -3, 3, 2, 3]], { aceita: (c) => c[4] !== 2 });
{
  let em = 0;
  n.percorrer((x, y) => {
    if (y > 1) em++;
  });
  ver("«aceita» tira um chão", em === 0, em);
}
n = faz([parede]);
let semente = 7;
const rnd = () => (semente = (semente * 16807) % 2147483647) / 2147483647;
let dentro = 0;
for (let i = 0; i < 40; i++) {
  const p = n.acaso([-6, 0, 0], 4, { rnd });
  if (p && Math.hypot(p[0] + 6, p[2]) < 5) dentro++;
}
ver("acaso dá pontos perto e com chão", dentro === 40, dentro);
r = n.caminho([-6, 0, 0], [-1, 0, 0], { evitar: [[-3.5, 0, 1]] });
ver(
  "contorna o que lhe pedirem para evitar",
  r.pontos.every((p, i) => !i || Math.hypot(p[0] + 3.5, p[2]) > 0.9),
  r.pontos,
);
ver("fora do mapa devolve null", n.caminho([-60, 0, 0], [0, 0, 0]) === null);
{
  const m = [chao];
  for (let i = 0; i < 60; i++) {
    const x = rnd() * 18 - 9;
    const z = rnd() * 18 - 9;
    if (Math.hypot(x + 9, z + 9) < 2 || Math.hypot(x - 9, z - 9) < 2) continue;
    m.push([x, 0, z, x + 0.3 + rnd(), 2, z + 0.3 + rnd()]);
  }
  const t0 = performance.now();
  const k = criarNavegacao({ ...area, celula: 0.25, raio: mundo(m) });
  let v = 0;
  while (!k.ler(4)) v++;
  const t1 = performance.now();
  let mau = 0;
  let c = 0;
  for (let i = 0; i < 200; i++) {
    const a = k.acaso([-9, 0, -9], 18, { rnd });
    const b = k.acaso([-9, 0, -9], 18, { rnd });
    if (!a || !b) continue;
    const w = k.caminho(a, b);
    if (!w?.completo) {
      mau++;
      continue;
    }
    c++;
    if (m.slice(1).some((q) => toca(w.pontos, q, 0.1))) mau++;
  }
  console.log(
    `labirinto de 60 caixas, 80 × 80 casas: ler ${Math.round(t1 - t0)} ms em ${v + 1} vezes, ${((performance.now() - t1) / 200).toFixed(2)} ms por caminho (com a prova)`,
  );
  ver("200 caminhos ao acaso: nenhum atravessa uma caixa", mau === 0 && c > 150, [mau, c]);
}
console.log(`${bem} certos, ${mal} falhados`);
process.exit(mal ? 1 : 0);
