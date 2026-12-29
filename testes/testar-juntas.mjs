// Juntas, motores, molas, forças lidas, cópias, cordas e «agarrar», nos dois motores de física, contra contas feitas à mão.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { molde } from "../programa/nucleo/semear.mjs";
import { Fisica } from "../motores/GameEngine/motor/core/fisica.js";
import { Arvore } from "../motores/GameEngine/motor/nos/arvore.js";
import { CorpoDinamico, CorpoFixo } from "../motores/GameEngine/motor/cena/corpos.js";
import { Junta, MaoDoRato } from "../motores/GameEngine/motor/cena/juntas.js";
import { Camara } from "../motores/GameEngine/motor/cena/visuais.js";

let certos = 0;
let falhados = 0;
const ver = (nome, ok, valor) => {
  ok ? certos++ : falhados++;
  console.log(
    (ok ? "  certo   " : "  FALHOU  ") + nome + (valor === undefined ? "" : "  -> " + valor),
  );
};
const G = 10;
const F = (v, n = 3) => (Array.isArray(v) ? v.map((x) => x.toFixed(n)).join(" ") : v.toFixed(n));
const perto = (a, b, t) => Math.abs(a - b) <= t;
for (const motor of process.argv[2] ? [process.argv[2]] : ["jogo", "real"]) {
  console.log("\n" + motor);
  const real = motor === "real";
  const { pasta } = await molde(real ? "real" : "3d", console.log);
  const rust = await import(pathToFileURL(join(pasta, "backoffice.js")).href);
  await rust.default({ module_or_path: readFileSync(join(pasta, "backoffice_bg.wasm")) });
  const nova = () => new Fisica(rust, { d3: true, gravidade: [0, -G, 0], motor });
  const andar = (f, s, cada) => {
    for (let k = 0; k < Math.round(s * 60); k++) {
      cada?.(k);
      f._passo(1 / 60);
    }
  };
  const e = (c) => c.estado();
  const kg = (m, x, extra = {}) => ({
    pos: x,
    tamanho: [0.5, 0.5, 0.5],
    densidade: m / 0.125,
    ...extra,
  });
  const t = real ? 1 : 6; // o Rapier é aproximado: folga maior

  {
    // dobradiça com travão: força e binário
    const f = nova();
    const b = f.criar(kg(3, [2, 0, 0]));
    const j = f.junta({
      b,
      ponto: [0, 0, 0],
      eixo: [0, 0, 1],
      motor: { velocidade: 0, forca: 1000 },
    });
    andar(f, 2);
    const s = j.estado();
    ver("massa", perto(b.massa, 3, 1e-3), F(b.massa));
    ver(
      "a dobradiça segura 30 N e o travão 60 N·m",
      perto(s.forca[1], 30, 0.05 * t) && perto(s.motor, 60, 0.1 * t) && Math.abs(e(b).y) < 0.02 * t,
      `força ${F(s.forca)}, travão ${F(s.motor)}, y ${F(e(b).y, 4)}`,
    );
  }
  {
    // motor de velocidade e posição, limites
    const f = nova();
    const b = f.criar(kg(1, [1, 0, 0]));
    const j = f.junta({
      b,
      ponto: [0, 0, 0],
      eixo: [0, 1, 0],
      motor: { velocidade: 3, forca: 500 },
    });
    andar(f, 4);
    ver(
      "motor de velocidade: 3 rad/s, e conta as voltas",
      perto(j.estado().velocidade, 3, 0.02 * t) && perto(j.estado().posicao, 12, 0.2),
      `${F(j.estado().velocidade)} rad/s, ${F(j.estado().posicao)} rad`,
    );
    const f2 = nova();
    const c = f2.criar(kg(1, [1, 0, 0]));
    const k = f2.junta({
      b: c,
      ponto: [0, 0, 0],
      eixo: [0, 1, 0],
      limites: [-0.5, 0.8],
      motor: { velocidade: 3, forca: 5 },
    });
    andar(f2, 2);
    ver(
      "o limite trava o motor",
      perto(k.estado().posicao, 0.8, 0.02) && perto(Math.abs(k.estado().batente), 5, 0.3),
      `${F(k.estado().posicao)} rad, batente ${F(k.estado().batente)}`,
    );
    k.motor({ posicao: -0.3, forca: 200 });
    andar(f2, 2);
    ver("motor de posição", perto(k.estado().posicao, -0.3, 0.01), F(k.estado().posicao, 4));
    k.limites();
    k.soltar();
    c.impulso(0, 0, -2);
    const w0 = Math.abs(k.estado().velocidade);
    andar(f2, 1);
    ver(
      "solta, roda à vontade",
      Math.abs(k.estado().velocidade) > 0.5,
      `${F(w0)} -> ${F(k.estado().velocidade)}`,
    );
  }
  {
    // calha com mola
    const f = nova();
    const b = f.criar(kg(2, [0, 0, 0]));
    const j = f.junta({
      tipo: "calha",
      b,
      eixo: [0, 1, 0],
      motor: { posicao: 0, rigidez: 500, amortecimento: 60 },
    });
    andar(f, 4);
    ver(
      "mola de 500 N/m com 2 kg desce 4 cm",
      perto(j.estado().posicao, -0.04, 1e-3) && perto(j.estado().motor, 20, 0.1 * t),
      `${F(j.estado().posicao, 4)} m, ${F(j.estado().motor)} N`,
    );
    j.motor({ posicao: 0, rigidez: 500, amortecimento: 60, forca: 8 });
    const v0 = e(b).vy;
    andar(f, 1);
    const v1 = e(b).vy;
    andar(f, 1);
    ver(
      "com 8 N de força máxima, a mola perde",
      perto(e(b).vy - v1, -(20 - 8) / 2, 0.1),
      F(e(b).vy - v1),
    );
  }
  {
    // rótula, soldada, cilíndrica
    const f = nova();
    const a = f.criar({ tipo: "fixo", pos: [0, 5, 0] });
    const b = f.criar(kg(1, [0, 3, 0]));
    const c = f.criar(kg(4, [0.5, 3, 0]));
    const r = f.junta({ tipo: "rotula", a, b, ponto: [0, 4, 0] });
    const s = f.junta({ tipo: "soldada", a: b, b: c, ponto: [0.25, 3, 0] });
    andar(f, 6);
    const d = Math.hypot(e(b).x - e(c).x, e(b).y - e(c).y, e(b).z - e(c).z);
    ver(
      "rótula e solda não abrem",
      perto(d, 0.5, 0.002 * t) && perto(Math.hypot(e(b).x, e(b).y - 4, e(b).z), 1, 0.003 * t),
      `solda ${F(d, 4)}, rótula ${F(Math.hypot(e(b).x, e(b).y - 4, e(b).z), 4)}`,
    );
    const f2 = nova();
    const p = f2.criar(kg(1, [0, 0, 0]));
    const q = f2.junta({ tipo: "cilindrica", b: p, eixo: [1, 0, 0] });
    p.impulso(2, 0, 0);
    f2.w.impulso_rodar(p.id, 0.1, 0, 0);
    andar(f2, 1);
    ver(
      "a cilíndrica roda e desliza no eixo",
      perto(e(p).x, 2, 0.05) && Math.abs(e(p).y) < 0.01 && e(p).wx > 1,
      `x ${F(e(p).x)}, roda ${F(e(p).wx)}`,
    );
  }
  {
    // cópias
    const f = nova();
    const mao = f.criar({ tipo: "fixo", pos: [0, 0, 0], tamanho: [0.1, 0.1, 0.1] });
    const a = f.criar(kg(1, [1, 0, 0]));
    const b = f.criar(kg(1, [-1, 0, 0]));
    const ja = f.junta({
      tipo: "calha",
      a: mao,
      b: a,
      eixo: [1, 0, 0],
      motor: { posicao: 0.4, forca: 100 },
    });
    const jb = f.junta({ tipo: "calha", a: mao, b, eixo: [1, 0, 0] });
    jb.copiar(ja, -1);
    const roda = f.criar(kg(1, [0, 3, 0]));
    const jr = f.junta({ b: roda, eixo: [0, 0, 1] });
    jr.copiar(ja, 5, 0.5);
    andar(f, 3);
    ver(
      "a cópia liga calhas, e uma calha a uma roda",
      perto(ja.estado().posicao, 0.4, 0.01) &&
        perto(jb.estado().posicao, -ja.estado().posicao, 1e-3 * t) &&
        perto(jr.estado().posicao, 5 * ja.estado().posicao + 0.5, 2e-3 * t),
      [ja, jb, jr].map((x) => F(x.estado().posicao, 4)).join(" "),
    );
  }
  {
    // corda e guincho
    const f = nova();
    const g = f.criar({ tipo: "fixo", pos: [0, 10, 0] });
    const c = f.criar(kg(5, [0, 8, 0]));
    const j = f.junta({ tipo: "corda", a: g, b: c, ponto: [0, 10, 0], comprimento: 4 });
    andar(f, 4);
    ver(
      "a corda estica até 4 m e segura 50 N",
      perto(e(c).y, 6, 0.02 * t) && perto(Math.abs(j.estado().batente), 50, 0.5 * t),
      `y ${F(e(c).y)}, ${F(j.estado().batente)} N`,
    );
    let l = 4;
    andar(f, 3, () => j.comprimento((l -= 1 / 60)));
    andar(f, 1);
    ver("o guincho puxa", perto(e(c).y, 9, 0.05 * t), F(e(c).y));
  }
  {
    // massas de 75 para 1
    const f = nova();
    let a = null;
    const js = [];
    for (let i = 0; i < 6; i++) {
      const b = f.criar(kg(1, [0.5 + i, 0, 0]));
      js.push(f.junta({ tipo: "rotula", a, b, ponto: [i, 0, 0] }));
      a = b;
    }
    const peso = f.criar(kg(75, [6.5, 0, 0]));
    f.junta({ tipo: "rotula", a, b: peso, ponto: [6, 0, 0] });
    let pior = 0;
    andar(f, 5, () => (pior = Math.max(pior, Math.hypot(e(peso).x, e(peso).y, e(peso).z) - 6.5)));
    ver(
      "75 kg numa corrente de peças de 1 kg",
      pior < (real ? 0.002 : 0.6),
      `esticou ${F(pior * 100, 2)} cm em 6,5 m`,
    );
  }
  {
    // agarrar
    const f = nova();
    f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [40, 1, 40] });
    const c = f.criar(kg(2, [0, 0.25, 0]));
    andar(f, 2);
    const m = f.agarrar(c, [0, 0.5, 0]);
    m.puxar(3, 2, 0);
    andar(f, 3);
    ver(
      "agarra a caixa (mesmo a dormir) e leva-a",
      perto(e(c).x, 3, 0.05) && perto(e(c).y, 1.72, 0.08),
      `${F(e(c).x)} ${F(e(c).y)}, ${F(m.estado().forca[1])} N`,
    );
    m.remover();
    andar(f, 2);
    ver("larga-a", perto(e(c).y, 0.25, 0.02), F(e(c).y));
    const pesada = f.criar(kg(2000, [6, 0.25, 0]));
    const n = f.agarrar(pesada, [6, 0.5, 0], { forca: 100 });
    n.puxar(6, 5, 0);
    andar(f, 1);
    ver("com 100 N não levanta 2 toneladas", e(pesada).y < 0.3, F(e(pesada).y));
  }
  {
    // remover pelo meio, sem trocar os motores das outras
    const f = nova();
    const cs = [0, 1, 2].map((i) => f.criar(kg(1, [i * 3 + 1, 0, 0])));
    const js = cs.map((b, i) =>
      f.junta({
        b,
        ponto: [i * 3, 0, 0],
        eixo: [0, 1, 0],
        limites: [-9, 9],
        motor: { posicao: 0.2 * (i + 1), forca: 100 },
      }),
    );
    andar(f, 1);
    js[0].remover();
    cs[1].remover();
    andar(f, 1);
    js[2].motor({ posicao: -0.5, forca: 100 });
    andar(f, 2);
    ver(
      "tirar juntas e corpos não baralha as outras",
      !js[1].viva && perto(js[2].estado().posicao, -0.5, 0.01) && f.juntas.size === 1,
      F(js[2].estado().posicao),
    );
    ver("a peça solta cai", e(cs[0]).y < -10, F(e(cs[0]).y, 1));
  }
  {
    // chocam ou não
    const y = (chocam) => {
      const f = nova();
      const a = f.criar({ tipo: "fixo", pos: [0, 0, 0] });
      const b = f.criar({ pos: [1.2, 0, 0], tamanho: [1, 1, 1] });
      f.junta({ a, b, ponto: [0, 0, 0], eixo: [0, 0, 1], chocam });
      let baixo = 0;
      andar(f, 2, () => (baixo = Math.min(baixo, e(b).y)));
      return baixo;
    };
    ver("peças ligadas só chocam se se pedir", y(false) < -1.1, F(y(false)));
  }
  {
    // forças que duram o passo
    const f = nova();
    const c = f.criar(kg(2, [0, 5, 0]));
    const d = f.criar(kg(2, [4, 5, 0]));
    const r = f.criar(kg(2, [8, 5, 0]));
    andar(f, 1, () => {
      c.forca([0, 2 * G, 0]);
      d.forca([6, 2 * G, 0]);
      r.forca([0, 2 * G, 0]);
      r.forca([0, 3, 0], [8.5, e(r).y, 0]);
      r.forca([0, -3, 0], [7.5, e(r).y, 0]);
    });
    ver("uma força igual ao peso segura o corpo no ar", perto(e(c).y, 5, 0.01), F(e(c).y));
    ver(
      "6 N em 2 kg durante 1 s dão 3 m/s",
      perto(e(d).vx, 3, 0.03) && perto(e(d).x, 5.5, 0.04),
      `${F(e(d).vx)} m/s, ${F(e(d).x)} m`,
    );
    ver(
      "duas forças opostas fazem rodar sem sair do sítio",
      e(r).wz > 1 && perto(e(r).y, 5, 0.02) && perto(e(r).x, 8, 0.02),
      `${F(e(r).wz)} rad/s`,
    );
    andar(f, 0.5);
    ver("sem voltar a pedir, a força acaba", e(c).y < 4.2 && perto(e(d).vx, 3, 0.03), F(e(c).y));
  }
  {
    // travão do ar
    const f = nova();
    const a = f.criar(kg(1, [0, 50, 0])).amortecer(1, 0);
    const b = f.criar(kg(1, [5, 50, 0])).amortecer(0, 2);
    a.velocidade(4, 0, 0);
    b.impulsoRodar?.([0, 0, 1]);
    b.velocidade(4, 0, 0);
    andar(f, 1);
    ver(
      "o travão tira 63% num segundo, e só a quem o tem",
      perto(e(a).vx, 4 * Math.exp(-1), 0.05) && perto(e(b).vx, 4, 0.001),
      `${F(e(a).vx)} e ${F(e(b).vx)} m/s`,
    );
  }
  {
    // equipas
    const x = (a, b) => {
      const f = nova();
      f.criar({ tipo: "fixo", pos: [0, -0.5, 0], tamanho: [20, 1, 20] });
      const c = f.criar(kg(1, [0, 0.25, 0])).equipa(a);
      const d = f.criar(kg(1, [0.3, 0.25, 0])).equipa(b);
      andar(f, 2);
      return Math.hypot(e(d).x - e(c).x, e(d).y - e(c).y);
    };
    ver(
      "peças da mesma equipa atravessam-se e ficam no chão",
      perto(x(3, 3), 0.3, 0.02),
      F(x(3, 3)),
    );
    ver(
      "equipas diferentes, ou sem equipa, chocam",
      x(3, 4) > 0.45 && x(0, 0) > 0.45,
      `${F(x(3, 4))} ${F(x(0, 0))}`,
    );
  }
  {
    // carga pesada numa corrente leve, empurrada: não pode saltar
    const f = nova();
    let antes = null;
    const elos = [];
    for (let i = 0; i < 10; i++) {
      const b = f
        .criar({
          pos: [0, -0.5 * (i + 0.5), 0],
          forma: "cilindro",
          tamanho: [0.07, 0.5, 0.07],
          densidade: 520,
        })
        .equipa(1);
      f.junta({ tipo: "rotula", ...(antes ? { a: antes } : {}), b, ponto: [0, -0.5 * i, 0] });
      elos.push((antes = b));
    }
    const c = f.criar(kg(500, [0, -5.5, 0], [1, 1, 1]));
    f.junta({ tipo: "rotula", a: antes, b: c, ponto: [0, -5, 0] });
    c.impulsoEm([c.massa, 0, 0], [0, -5.5, 0]);
    let alto = -99;
    let perto1 = 99;
    andar(f, 12, () => {
      const p = e(c);
      alto = Math.max(alto, p.y);
      perto1 = Math.min(perto1, Math.hypot(p.x, p.y, p.z));
    });
    ver(
      "500 kg numa corrente de elos finos baloiçam sem saltar",
      perto1 > 5.35 && alto < -5.3,
      `distância menor ${F(perto1)}, ponto mais alto ${F(alto)}`,
    );
  }
  {
    // nós
    const f = nova();
    const arvore = new Arvore();
    const rato = { x: 0, y: 0, premido: false, clique: false, roda: 0 };
    arvore.jogo = {
      fisica: f,
      input: { eixo: () => 0, botao: () => false, premido: () => false, bloqueado: false, rato },
      render: {
        camara: { pos: [0, 5, 10], alvo: [0, 0, 0] },
        raioDoEcra: (x, y) => ({ origem: [x, y, 10], direcao: [0, 0, -1] }),
      },
    };
    const r = arvore.raiz;
    const base = r.juntar(new CorpoFixo("Base", { tamanho: [0.5, 0.5, 0.5] }));
    // a junta entra antes da peça: tem de esperar por ela
    const j = base.juntar(
      new Junta("Ombro", {
        peca: "../../Braco",
        eixo: "z",
        motor: "posicao",
        alvo: 45,
        forca: 400,
        limitada: true,
        minimo: -10,
        maximo: 100,
      }),
    );
    const braco = r.juntar(
      new CorpoDinamico("Braco", { pos: [1, 0, 0], tamanho: [2, 0.2, 0.2], densidade: 12.5 }),
    );
    const j2 = r.juntar(
      new Junta("Fraca", { pos: [2, 0, 0], tipo: "soldada", suporte: "../Braco", parteCom: 900 }),
    );
    j2.juntar(
      new CorpoDinamico("Balde", { pos: [0.3, 0, 0], tamanho: [0.4, 0.4, 0.4], densidade: 15 }),
    );
    let partiu = 0;
    j2.sinal("partiu").ligar(() => partiu++);
    const quadros = (n) => {
      for (let k = 0; k < n; k++) {
        arvore.atualizar(1 / 60);
        rato.clique = false;
        f._passo(1 / 60);
        f._interpolar(1);
        arvore.desenhar(1 / 60, 1);
      }
    };
    quadros(180);
    ver(
      "os nós fazem um braço que vai a 45 graus",
      perto(j.posicao, 45, 3) && perto(braco.rot[2], j.posicao, 0.5),
      `${F(j.posicao, 1)}°, braço ${F(braco.rot[2], 1)}°, esforço ${F(j.esforco, 1)} N·m, reação ${F(j.reacao.forca, 1)}`,
    );
    j.alvo = 90;
    quadros(150);
    ver("mudar o alvo no guião chega", perto(j.posicao, 90, 3), F(j.posicao, 1));
    ver("a solda ainda aguenta", !partiu && j2.junta?.viva);
    j2.parteCom = 5;
    quadros(30);
    ver("a junta parte-se e avisa", partiu === 1 && !j2.junta, partiu);
    const caixa = r.juntar(new CorpoDinamico("Caixa", { pos: [5, 1, 0], tamanho: [1, 1, 1] }));
    const mao = r.juntar(new MaoDoRato("Mao"));
    f.criar({ tipo: "fixo", pos: [5, 0, 0], tamanho: [10, 1, 10] });
    quadros(10);
    Object.assign(rato, { x: 5, y: 1, premido: true, clique: true });
    quadros(1);
    const quem = mao.agarrado;
    rato.x = 7;
    rato.y = 3;
    quadros(120);
    ver(
      "a mão do rato arrasta a caixa",
      quem === caixa && arvore.maoOcupada && perto(caixa.mundo[0], 7, 0.5) && caixa.mundo[1] > 2.3,
      F(caixa.mundo, 2),
    );
    rato.premido = false;
    quadros(2);
    ver("e larga-a", !mao.agarrado && !arvore.maoOcupada);
    braco.definir("tamanho", [2, 0.3, 0.3]);
    quadros(60);
    ver("mudar uma peça a meio refaz a junta", j.junta?.viva);
  }
  {
    // a câmara chega-se à frente de uma parede e volta para trás devagar
    const f = nova();
    const arvore = new Arvore();
    const c = { pos: [0, 0, 0], alvo: [0, 0, 0] };
    arvore.jogo = {
      fisica: f,
      input: { ponteiros: new Map(), bloqueado: false },
      render: { camara: c },
    };
    const r = arvore.raiz;
    r.juntar(new CorpoFixo("Heroi", { tamanho: [0.5, 1, 0.5] }));
    const parede = r.juntar(new CorpoFixo("Parede", { pos: [0, 0, 4], tamanho: [20, 20, 0.4] }));
    const cam = r.juntar(
      new Camara("Olho", {
        seguir: "../Heroi",
        distancia: 9,
        altura: 0,
        inclinacao: 0,
        paredes: true,
      }),
    );
    const quadros = (n) => {
      for (let k = 0; k < n; k++) {
        arvore.atualizar(1 / 60);
        f._passo(1 / 60);
        f._interpolar(1);
        cam.desenhar(1 / 60);
      }
      return c.pos[2];
    };
    ver("a câmara fica à frente da parede", perto(quadros(5), 3.55, 0.02), F(c.pos, 2));
    parede.libertar();
    const z = quadros(6);
    ver(
      "sem parede afasta-se aos poucos",
      z > 3.6 && z < 7 && perto(quadros(240), 9, 0.05),
      `${F(z, 2)} -> ${F(c.pos[2], 2)}`,
    );
  }
}
console.log(`\n${certos} certos, ${falhados} falhados`);
process.exit(falhados ? 1 : 0);
