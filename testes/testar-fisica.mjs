// Os mesmos casos nos três motores de física 3D: Rapier («jogo»), a da Oficina em tempo real («real») e «preciso».
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { molde } from "../programa/nucleo/semear.mjs";
import { Fisica } from "../motores/GameEngine/motor/core/fisica.js";
import { Arvore } from "../motores/GameEngine/motor/nos/arvore.js";
import { CorpoDinamico, Personagem } from "../motores/GameEngine/motor/cena/corpos.js";

let certos = 0;
let falhados = 0;
const ver = (nome, ok, valor) => {
  ok ? certos++ : falhados++;
  console.log(
    (ok ? "  certo   " : "  FALHOU  ") + nome + (valor === undefined ? "" : "  -> " + valor),
  );
};
const rust = {};
for (const t of ["3d", "real"]) {
  const { pasta } = await molde(t, console.log);
  const m = await import(pathToFileURL(join(pasta, "backoffice.js")).href);
  await m.default({ module_or_path: readFileSync(join(pasta, "backoffice_bg.wasm")) });
  rust[t] = m;
}
const chaoDeTriangulos = (n, l, alt = () => 0) => {
  const v = [];
  const i = [];
  for (let a = 0; a <= n; a++)
    for (let b = 0; b <= n; b++) {
      const x = (b / n - 0.5) * l;
      const z = (a / n - 0.5) * l;
      v.push(x, alt(x, z), z);
    }
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++) {
      const p = a * (n + 1) + b;
      i.push(p, p + n + 1, p + 1, p + 1, p + n + 1, p + n + 2);
    }
  return { vertices: new Float32Array(v), indices: new Uint32Array(i) };
};
const so = process.argv[2]; // um motor de cada vez, para correr os três em paralelo
for (const motor of so ? [so] : ["jogo", "real", "preciso"]) {
  console.log("\n" + motor);
  const nova = () =>
    new Fisica(rust[motor === "jogo" ? "3d" : "real"], { d3: true, gravidade: [0, -20, 0], motor });
  const andar = (f, s, cada) => {
    for (let k = 0; k < Math.round(s * 60); k++) {
      cada?.(k);
      f._passo(1 / 60);
    }
  };
  const e = (c) => c.estado();

  {
    // assentar em cada chão
    for (const [nome, chao] of [
      ["caixa", (f) => f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [40, 1, 40] })],
      ["malha", (f) => f.criarMalha(chaoDeTriangulos(20, 40))],
    ]) {
      const f = nova();
      chao(f);
      const cs = [
        f.criar({ pos: [0, 2, 0] }),
        f.criar({ forma: "bola", pos: [3, 2, 0.3] }),
        f.criar({
          forma: "capsula",
          pos: [6, 2, 0.3],
          raio: 0.4,
          altura: 1.8,
          travarRotacao: true,
        }),
        f.criar({ forma: "cilindro", pos: [-4, 2, 0.3], raio: 0.5, altura: 1 }),
      ];
      andar(f, 2);
      const erro = cs.map((c, i) => Math.abs(e(c).y - [0.5, 0.5, 0.9, 0.5][i]));
      ver(
        `caixa, bola, cápsula e cilindro assentam em ${nome}`,
        Math.max(...erro) < 0.02,
        erro.map((x) => x.toFixed(4)).join(" "),
      );
    }
  }
  {
    // rolar numa malha sem tropeçar
    const f = nova();
    f.criarMalha(chaoDeTriangulos(40, 40));
    const b = f.criar({ forma: "bola", pos: [-15, 0.5, 0.13] });
    b.velocidade(8, 0, 0);
    let salto = 0;
    andar(f, 2, (k) => {
      if (k > 20) salto = Math.max(salto, e(b).y - 0.5);
    });
    ver(
      "a bola rola nas arestas da malha sem saltar",
      salto < 0.02 && e(b).x > -4,
      `salto ${salto.toFixed(4)} m, x ${e(b).x.toFixed(2)}`,
    );
  }
  {
    // pilha (no modo preciso é cara: fica mais baixa)
    const N = motor === "preciso" ? 3 : 8;
    const f = nova();
    f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [40, 1, 40] });
    const cs = Array.from({ length: N }, (_, i) => f.criar({ pos: [0, 0.5 + i * 1.01, 0] }));
    andar(f, 3);
    const t = e(cs[N - 1]);
    ver(
      `uma pilha de ${N} caixas fica de pé`,
      Math.abs(t.y - (N - 0.5)) < 0.15 && Math.hypot(t.x, t.z) < 0.15,
      `topo ${t.y.toFixed(3)}`,
    );
  }
  {
    // raio
    const f = nova();
    f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [40, 1, 40] });
    f.criarMalha({ ...chaoDeTriangulos(4, 10), pos: [100, 0, 0] });
    const bola = f.criar({ tipo: "fixo", forma: "bola", pos: [5, 1, 0], raio: 1 });
    const cap = f.criar({ tipo: "fixo", forma: "capsula", pos: [-5, 1, 0], raio: 0.5, altura: 2 });
    f._passo(1 / 60);
    const r1 = f.raio([0, 1, 0], [1, 0, 0]);
    const r2 = f.raio([0, 1, 0], [-2, 0, 0]);
    const r3 = f.raio([1, 5, 1], [0, -1, 0]);
    const r4 = f.raio([100.3, 5, 1], [0, -1, 0]);
    const r5 = f.raio([0, 1, 0], [1, 0, 0], 100, bola);
    const r6 = f.raio([0, 1, 0], [0, 1, 0]);
    ver(
      "raio em bola, cápsula, caixa e malha",
      r1?.corpo === bola &&
        Math.abs(r1.distancia - 4) < 1e-3 &&
        r2?.corpo === cap &&
        Math.abs(r2.distancia - 4.5) < 1e-3 &&
        Math.abs(r3?.distancia - 5) < 1e-3 &&
        Math.abs(r4?.distancia - 5) < 1e-3 &&
        r4.normal[1] > 0.99 &&
        r5 === null &&
        r6 === null,
    );
  }
  {
    // eventos e remover
    const f = nova();
    f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [40, 1, 40] });
    const sensor = f.criar({
      tipo: "fixo",
      forma: "bola",
      pos: [2, 1, 0],
      raio: 0.5,
      sensor: true,
    });
    const heroi = f.criar({
      tipo: "cinematico",
      forma: "capsula",
      pos: [0, 0.92, 0],
      raio: 0.4,
      altura: 1.8,
    });
    const visto = [];
    sensor.aoTocar = (o, c, s) => o === heroi && visto.push((c ? "entra" : "sai") + (s ? "" : "!"));
    andar(f, 1.5, () => heroi.mover(3 / 60, -0.05, 0));
    ver("o personagem entra e sai de um sensor", visto.join() === "entra,sai", visto.join());
    const caixa = f.criar({ pos: [-8, 3, 0] });
    let toques = 0;
    caixa.aoTocar = (_, c) => (toques += c);
    andar(f, 1);
    ver("a caixa avisa quando bate no chão", toques >= 1, toques);
    const id = caixa.id;
    caixa.remover();
    const outra = f.criar({ forma: "bola", pos: [-8, 3, 0], raio: 0.3 });
    andar(f, 1.5);
    ver(
      "um corpo removido dá o lugar a outro",
      outra.id === id && Math.abs(e(outra).y - 0.3) < 0.02,
      e(outra).y.toFixed(3),
    );
  }
  {
    // personagem
    const f = nova();
    f.criarMalha(
      chaoDeTriangulos(40, 80, (x) => (x > 5 && x < 15 ? (x - 5) * 0.5 : x >= 15 ? 5 : 0)),
    );
    f.criar({ tipo: "fixo", pos: [-6, 2, 0], tamanho: [1, 4, 10] });
    const p = f.criar({
      tipo: "cinematico",
      forma: "capsula",
      pos: [0, 1.2, 0],
      raio: 0.4,
      altura: 1.8,
    });
    andar(f, 0.5, () => p.mover(0, -0.1, 0));
    const y0 = e(p).y;
    ver("o personagem fica no chão", p.noChao && Math.abs(y0 - 0.9) < 0.03, y0.toFixed(3));
    andar(f, 1, () => p.mover(0, -0.02, 0));
    ver("parado, não desliza", Math.hypot(e(p).x, e(p).z) < 0.01);
    andar(f, 2, () => p.mover(-0.1, -0.05, 0.03));
    ver(
      "a parede trava-o e ele desliza por ela",
      Math.abs(e(p).x + 5.1) < 0.05 && e(p).z > 3,
      `x ${e(p).x.toFixed(2)} z ${e(p).z.toFixed(2)}`,
    );
    p.teleportar(2, 0.92, 0);
    andar(f, 3, () => p.mover(0.1, -0.05, 0));
    ver(
      "sobe uma rampa de 27 graus",
      e(p).y > 5.2 && p.noChao,
      `y ${e(p).y.toFixed(2)} x ${e(p).x.toFixed(2)}`,
    );
    let ar = 0;
    andar(f, 2.5, () => (ar += !p.mover(-0.1, -0.05, 0)));
    ver(
      "desce a rampa colado ao chão",
      ar < 5 && e(p).y < 1.6,
      `${ar} passos no ar, y ${e(p).y.toFixed(2)}`,
    );
    const cx = f.criar({ pos: [e(p).x - 1.5, e(p).y + 0.2, 0], tamanho: [0.6, 0.6, 0.6] });
    const x0 = e(cx).x;
    andar(f, 0.5, () => p.mover(-0.06, -0.05, 0));
    ver("empurra uma caixa", e(cx).x < x0 - 0.3, (e(cx).x - x0).toFixed(2));
  }
  {
    // plataforma
    const f = nova();
    const pl = f.criar({ tipo: "cinematico", pos: [0, 0, 0], tamanho: [4, 0.5, 4], atrito: 1 });
    const c = f.criar({ pos: [0, 0.75, 0], atrito: 1 });
    andar(f, 0.3);
    let x = 0;
    andar(f, 2, () => pl.moverPara((x += 1 / 60), x * 0.5, 0));
    ver(
      "a plataforma leva a caixa",
      Math.abs(e(c).x - 2) < 0.2 && Math.abs(e(c).y - 1.75) < 0.05,
      `${e(c).x.toFixed(2)}, ${e(c).y.toFixed(2)}`,
    );
  }
  {
    // nós: mudar de sítio entre a física e o desenho (menus, eventos) não se pode perder
    const f = nova();
    f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [60, 1, 60] });
    const jogo = {
      fisica: f,
      input: { eixo: () => 0, botao: () => false, premido: () => false },
      render: { camara: { pos: [0, 5, 10], alvo: [0, 0, 0] } },
    };
    const arvore = new Arvore();
    arvore.jogo = jogo;
    const eu = new Personagem("Eu", { pos: [0, 0.1, 0] });
    const cx = new CorpoDinamico("Caixa", { pos: [4, 1, 0] });
    arvore.raiz.juntar(eu);
    arvore.raiz.juntar(cx);
    const quadros = (n, meio) => {
      for (let k = 0; k < n; k++) {
        arvore.atualizar(1 / 60);
        f._passo(1 / 60);
        if (!k) meio?.();
        f._interpolar(1);
        arvore.desenhar(1 / 60, 1);
      }
    };
    quadros(30);
    quadros(30, () => {
      eu.teleportar(-8, 0.1, 5);
      cx.teleportar(9, 2, -3);
    });
    const perto = (n, x, z) => Math.hypot(n.mundo[0] - x, n.mundo[2] - z) < 0.05;
    ver(
      "teletransporte pedido fora do passo da física",
      perto(eu, -8, 5) &&
        perto(cx, 9, -3) &&
        Math.abs(e(eu.corpo).x + 8) < 0.05 &&
        Math.abs(e(cx.corpo).x - 9) < 0.05,
      `${eu.mundo.map((v) => v.toFixed(2))} | ${cx.mundo.map((v) => v.toFixed(2))}`,
    );
    eu.teleportar(0, -40, 0);
    quadros(40);
    ver(
      "abaixo do limite, o personagem volta ao início",
      perto(eu, 0, 0) && eu.mundo[1] > -0.1,
      eu.mundo.map((v) => v.toFixed(2)).join(),
    );
  }
  {
    // peso
    const f = nova();
    f.criarMalha(chaoDeTriangulos(60, 60));
    const n = motor === "preciso" ? 20 : 200;
    for (let i = 0; i < n; i++)
      f.criar({
        forma: i % 2 ? "caixa" : "bola",
        pos: [
          (i % 10) * 1.3 - 6,
          1 + Math.floor(i / 50) * 1.4,
          Math.floor((i % 50) / 10) * 1.3 - 3,
        ],
      });
    const t = performance.now();
    const passos = motor === "preciso" ? 30 : 180;
    let pior = 0;
    for (let k = 0; k < passos; k++) {
      const a = performance.now();
      f._passo(1 / 60);
      pior = Math.max(pior, performance.now() - a);
    }
    console.log(
      `  tempo    ${n} corpos: ${((performance.now() - t) / passos).toFixed(2)} ms por passo, pior ${pior.toFixed(1)} ms` +
        (f.w.contas ? `, falhas ${f.w.contas()[2]}` : ""),
    );
  }
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
