// Testes do nó Animador (linha do tempo). Sem browser.   node ferramentas/testar-animador.mjs
import { NoCena, No3D, P } from "../motor/cena/no3d.js";
import {
  Animador,
  erroNasAnimacoes,
  mostrarInstante,
  pelaCurva,
  valorEm,
} from "../motor/cena/animador.js";
import { ArvoreDeCenas } from "../motor/cena/index.js";
import { TIPOS } from "../motor/cena/cenas.js";

globalThis.document ??= { baseURI: "http://localhost/" };
let bem = 0;
let mal = 0;
const ver = (nome, ok, extra) => {
  ok
    ? bem++
    : (mal++,
      console.log("FALHOU: " + nome + (extra === undefined ? "" : "  " + JSON.stringify(extra))));
};
const perto = (a, b, e = 1e-6) =>
  Array.isArray(a)
    ? a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < e)
    : Math.abs(a - b) < e;
const erros = [];
console.error = (...a) => erros.push(a.join(" "));

/** Uma cena com uma porta, um guião que regista chamadas e um animador. */
function cena(animacoes, props = {}, desenvolvimento = true) {
  const jogo = { pausado: false, desenvolvimento, recursos: {}, aguentar: () => !desenvolvimento };
  const arv = new ArvoreDeCenas(jogo);
  const raiz = new No3D("Raiz");
  const porta = new No3D("Porta");
  const solto = new NoCena("Contas");
  const an = new Animador("Animador", { animacoes, ...props });
  const diz = [];
  solto.texto = "";
  solto.guiao = {
    ligado: true,
    valor: 0,
    somar: (...d) => diz.push(["somar", ...d]),
    dizer: (t) => diz.push(t),
  };
  raiz.juntar(an, porta, solto); // o animador vem antes: a ordem na árvore não pode contar
  arv.mudarCena(raiz);
  arv.arrumar();
  const correr = (s, dt = 1 / 60) => {
    for (let i = 0; i < Math.round(s / dt); i++) {
      arv.atualizar(dt);
      arv.desenhar(dt, 0);
    }
  };
  return { arv, jogo, raiz, porta, solto, an, diz, correr };
}
const pos = (...c) => ({
  no: "../Porta",
  prop: "pos",
  chaves: c.map(([t, y, k]) => ({ t, v: [0, y, 0], ...(k ? { c: k } : {}) })),
});
const chama = (...ts) => ({
  no: "../Contas",
  tipo: "chamar",
  chaves: ts.map((t) => ({ t, metodo: "dizer", dados: [t] })),
});

// ---------- contas ----------
{
  const p = {
    chaves: [
      { t: 1, v: 10 },
      { t: 2, v: 20, c: "salto" },
      { t: 3, v: 40 },
    ],
  };
  ver("antes da primeira chave", valorEm(p, 0) === 10);
  ver("a meio, linear", perto(valorEm(p, 1.25), 12.5));
  ver("em cima da chave", valorEm(p, 2) === 20);
  ver("salto: fica até à seguinte", valorEm(p, 2.999) === 20 && valorEm(p, 3) === 40);
  ver("depois da última", valorEm(p, 99) === 40);
  ver(
    "vetor",
    perto(
      valorEm(
        {
          chaves: [
            { t: 0, v: [0, 2] },
            { t: 1, v: [4, 0] },
          ],
        },
        0.5,
      ),
      [2, 1],
    ),
  );
  ver(
    "cor",
    valorEm(
      {
        chaves: [
          { t: 0, v: "#000000" },
          { t: 1, v: "#ff8000" },
        ],
      },
      0.5,
    ) === "#804000",
  );
  ver(
    "sim/não não se mistura",
    valorEm(
      {
        chaves: [
          { t: 0, v: true },
          { t: 1, v: false },
        ],
      },
      0.99,
    ) === true,
  );
  ver(
    "texto não se mistura",
    valorEm(
      {
        chaves: [
          { t: 0, v: "a" },
          { t: 1, v: "b" },
        ],
      },
      0.99,
    ) === "a",
  );
  ver(
    "curva suave",
    perto(
      valorEm(
        {
          chaves: [
            { t: 0, v: 0, c: "suave" },
            { t: 1, v: 1 },
          ],
        },
        0.25,
      ),
      0.15625,
    ),
  );
  ver(
    "bézier linear",
    [0.1, 0.5, 0.9].every((x) => perto(pelaCurva([0.25, 0.25, 0.75, 0.75], x), x, 1e-4)),
  );
  ver(
    "bézier ease do CSS, a meio (0,8024)",
    perto(pelaCurva([0.25, 0.1, 0.25, 1], 0.5), 0.8024, 1e-3),
    pelaCurva([0.25, 0.1, 0.25, 1], 0.5),
  );
  const c = { chaves: [0, 1, 2, 3].map((t) => ({ t, v: 5 * t, c: "continua" })) };
  ver(
    "continua: pontos em linha dão uma linha",
    [0.3, 1.5, 2.8].every((t) => perto(valorEm(c, t), 5 * t)),
  );
  const q = {
    chaves: [
      [0, 0],
      [1, 1],
      [2, 0],
    ].map(([t, v]) => ({ t, v, c: "continua" })),
  };
  const e = 1e-4;
  ver(
    "continua: não há esquina na chave do meio",
    perto((valorEm(q, 1) - valorEm(q, 1 - e)) / e, (valorEm(q, 1 + e) - valorEm(q, 1)) / e, 1e-2),
  );
}
// ---------- validar ----------
{
  const bom = {
    a: {
      duracao: 1,
      pistas: [
        pos([0, 0], [1, 1, [0.4, 0, 0.6, 1]]),
        chama(0.5),
        { no: "../M", tipo: "clip", chaves: [{ t: 0, v: "andar" }] },
      ],
    },
  };
  ver("umas animações boas passam", erroNasAnimacoes(bom) === null, erroNasAnimacoes(bom));
  const mau = (nome, muda, espera) => {
    const c = structuredClone(bom);
    muda(c);
    const e = erroNasAnimacoes(c);
    ver("recusa " + nome, !!e && e.includes(espera), e);
  };
  mau("sem duração", (c) => delete c.a.duracao, "duracao");
  mau("ciclo inventado", (c) => (c.a.ciclo = "x"), "ciclo");
  mau("pista sem nó", (c) => delete c.a.pistas[0].no, "«no»");
  mau("chaves fora de ordem", (c) => c.a.pistas[0].chaves.reverse(), "ordem");
  mau("curva inventada", (c) => (c.a.pistas[0].chaves[0].c = "zás"), "curva");
  mau("valores misturados", (c) => (c.a.pistas[0].chaves[1].v = 3), "mesmo tipo");
  mau("chamada sem método", (c) => delete c.a.pistas[1].chaves[0].metodo, "metodo");
  mau("NaN", (c) => (c.a.pistas[0].chaves[0].v = [NaN, 0, 0]), "«v»");
}
// ---------- tocar uma vez ----------
{
  const c = cena({ abrir: { duracao: 1, pistas: [pos([0, 0], [1, 3]), chama(0, 0.5, 1)] } });
  const fim = [];
  c.an.sinal("acabou").ligar((n) => fim.push(n));
  c.correr(0.2);
  ver("parado até alguém o tocar", c.porta.pos[1] === 0 && !c.an.aTocar);
  c.an.tocar("abrir");
  c.correr(0.5);
  ver("a meio", perto(c.porta.pos[1], 1.5, 1e-6), c.porta.pos);
  ver("chamou no início e a meio", JSON.stringify(c.diz) === "[0,0.5]", c.diz);
  c.correr(1);
  ver("fica no fim", c.porta.pos[1] === 3 && !c.an.aTocar);
  ver("chamou a do fim, uma vez cada", JSON.stringify(c.diz) === "[0,0.5,1]", c.diz);
  ver("«acabou» uma vez, com o nome", JSON.stringify(fim) === '["abrir"]', fim);
  c.an.tocar("abrir", { velocidade: -2 });
  c.correr(0.25);
  ver("para trás ao dobro", perto(c.porta.pos[1], 1.5, 1e-6), c.porta.pos);
  c.correr(0.5);
  ver("para trás acaba no princípio", c.porta.pos[1] === 0 && fim.length === 2);
  ver("para trás chama por ordem inversa", JSON.stringify(c.diz.slice(3)) === "[1,0.5,0]", c.diz);
  let e = "";
  try {
    c.an.tocar("fechar");
  } catch (x) {
    e = x.message;
  }
  ver("nome errado diz o que há", e.includes("fechar") && e.includes("abrir"), e);
}
// ---------- vê-se no mesmo fotograma, mesmo com o animador depois do nó ----------
{
  const c = cena({ a: { duracao: 1, pistas: [pos([0, 5], [1, 5])] } });
  c.an.tocar("a");
  c.arv.atualizar(1 / 60);
  c.arv.desenhar(1 / 60, 0);
  ver("a matriz do nó já está certa nesse fotograma", c.porta._m[13] === 5, c.porta._m[13]);
}
// ---------- ciclos ----------
for (const dt of [1 / 60, 0.04, 0.27, 0.9]) {
  const c = cena({
    r: { duracao: 0.5, ciclo: "repete", pistas: [pos([0, 0], [0.5, 1]), chama(0, 0.2)] },
  });
  c.an.tocar("r");
  const n = Math.round(5.6 / dt);
  const T = n * dt;
  for (let i = 0; i < n; i++) c.arv.desenhar(dt, 0);
  const espera = (k) => Math.floor((T - k) / 0.5 + 1e-9) + 1;
  const conta = (v) => c.diz.filter((x) => x === v).length;
  ver(
    `repete com passo ${dt.toFixed(3)}: nenhuma chamada falta nem se repete`,
    Math.abs(conta(0) - espera(0)) <= (Math.abs((T / 0.5) % 1) < 1e-6 ? 1 : 0) &&
      conta(0.2) === espera(0.2),
    [conta(0), espera(0), conta(0.2), espera(0.2)],
  );
  ver(
    `repete com passo ${dt.toFixed(3)}: o valor`,
    perto(c.porta.pos[1], (T % 0.5) / 0.5, 1e-6) ||
      perto(Math.abs(c.porta.pos[1] - (T % 0.5) / 0.5), 1, 1e-6),
    [c.porta.pos[1], T % 0.5],
  );
}
for (const dt of [1 / 60, 0.07, 0.6]) {
  const c = cena({
    v: { duracao: 1, ciclo: "vaivem", pistas: [pos([0, 0], [1, 1]), chama(0, 0.25, 1)] },
  });
  c.an.tocar("v");
  const n = Math.round(3.7 / dt);
  const T = n * dt;
  for (let i = 0; i < n; i++) c.arv.desenhar(dt, 0);
  const f = T % 2;
  const certo = f > 1 ? 2 - f : f;
  const ordem = [];
  for (let v = 0; v < 6; v++)
    ordem.push(
      ...(v % 2
        ? [
            [v + 0.75, 0.25],
            [v + 1, 0],
          ]
        : [
            [v + 0.25, 0.25],
            [v + 1, 1],
          ]),
    );
  const espera = [0, ...ordem.filter(([t]) => t <= T + 1e-9).map((x) => x[1])];
  ver(`vaivém com passo ${dt.toFixed(3)}: o valor`, perto(c.porta.pos[1], certo, 1e-6), [
    c.porta.pos[1],
    certo,
  ]);
  ver(
    `vaivém com passo ${dt.toFixed(3)}: as chamadas por ordem`,
    JSON.stringify(c.diz) === JSON.stringify(espera),
    [c.diz, espera],
  );
}
// ---------- mistura ----------
{
  const c = cena({
    a: { duracao: 1, ciclo: "repete", pistas: [pos([0, 0], [1, 0])] },
    b: {
      duracao: 1,
      ciclo: "repete",
      pistas: [
        pos([0, 10], [1, 10]),
        { no: "../Porta", prop: "rot", chaves: [{ t: 0, v: [0, 90, 0] }] },
      ],
    },
  });
  c.an.tocar("a");
  c.correr(0.1);
  c.an.tocar("b", { fade: 0.5 });
  c.correr(0.25);
  ver("a meio da mistura está a meio", perto(c.porta.pos[1], 5, 1e-6), c.porta.pos);
  ver("o que só a nova muda parte de onde estava", perto(c.porta.rot[1], 45, 1e-6), c.porta.rot);
  c.correr(0.3);
  ver("no fim fica só a nova", c.porta.pos[1] === 10 && c.an._camadas.length === 1);
  let salto = 0;
  let antes = 10;
  c.an.tocar("a", { fade: 0.3 });
  for (let i = 0; i < 40; i++) {
    if (i === 6) c.an.tocar("b", { fade: 0.3 });
    c.correr(1 / 60);
    salto = Math.max(salto, Math.abs(c.porta.pos[1] - antes));
    antes = c.porta.pos[1];
  }
  ver("trocar a meio de uma mistura não dá saltos", salto < 0.8, salto);
  c.an.misturar({ a: 1, b: 3 }, { fade: 0 });
  c.correr(0.05);
  ver("misturar por pesos", perto(c.porta.pos[1], 7.5, 1e-6), c.porta.pos);
  const d = cena({
    x: { duracao: 1, ciclo: "repete", pistas: [pos([0, 0], [1, 1])] },
    y: { duracao: 2, ciclo: "repete", pistas: [pos([0, 0], [2, 1])] },
  });
  d.an.misturar({ x: 1, y: 1 });
  d.correr(0.75);
  ver(
    "durações diferentes: as voltas ficam certas (1,5 s por volta)",
    perto(d.porta.pos[1], 0.5, 1e-6),
    d.porta.pos,
  );
  d.an.misturar({ x: 1, y: 3 });
  d.correr(1 / 60);
  ver(
    "mudar os pesos não faz saltar a fase",
    perto(d.porta.pos[1], 0.5 + 1 / 60 / 1.75, 1e-6),
    d.porta.pos,
  );
  const f = cena({ curta: { duracao: 0.1, pistas: [pos([0, 8])] } });
  const fim = [];
  f.an.sinal("acabou").ligar((n) => fim.push(n));
  f.an.tocar("curta", { fade: 0.4 });
  f.correr(0.2);
  ver(
    "mais curta do que a mistura: ainda não acabou",
    !fim.length && perto(f.porta.pos[1], 4, 1e-6),
    f.porta.pos,
  );
  f.correr(0.3);
  ver("e acaba no valor certo", fim.length === 1 && f.porta.pos[1] === 8, f.porta.pos);
}
// ---------- fila, pausa, instante ----------
{
  const c = cena({
    a: { duracao: 0.2, pistas: [pos([0, 0], [0.2, 1])] },
    b: { duracao: 0.2, pistas: [pos([0, 5], [0.2, 6]), chama(0)] },
  });
  const diz = [];
  c.an.sinal("acabou").ligar((n) => diz.push("-" + n));
  c.an.sinal("comecou").ligar((n) => diz.push("+" + n));
  c.an.tocar("a").depois("b").depois("a");
  c.correr(1);
  ver("a fila toca por ordem", diz.join("") === "+a-a+b-b+a-a", diz);
  c.an.tocar("a");
  c.correr(0.1);
  c.an.pausado = true;
  const y = c.porta.pos[1];
  c.correr(0.5);
  ver("em pausa não anda", c.porta.pos[1] === y);
  c.an.pausado = false;
  c.correr(0.05);
  ver("e continua", c.porta.pos[1] > y);
  c.arv.pausada = true;
  const z = c.porta.pos[1];
  c.correr(0.1);
  ver("a pausa da árvore também o pára", c.porta.pos[1] === z);
  c.arv.pausada = false;
  c.jogo.pausado = true;
  c.arv.desenhar(0.1, 0);
  ver("e a pausa do jogo", c.porta.pos[1] === z);
  c.jogo.pausado = false;
  c.diz.length = 0;
  c.an.tocar("b").irPara(0.1);
  ver("irPara põe logo o valor", perto(c.porta.pos[1], 5.5));
  c.correr(0.05);
  ver("irPara não chama o que ficou para trás", !c.diz.length, c.diz);
}
// ---------- quem é chamado mexe no animador ----------
{
  const c = cena({
    a: {
      duracao: 1,
      pistas: [
        pos([0, 0], [1, 1]),
        {
          no: "../Contas",
          tipo: "chamar",
          chaves: [
            { t: 0.5, metodo: "trocar" },
            { t: 0.5, metodo: "nunca" },
          ],
        },
      ],
    },
    b: { duracao: 1, pistas: [pos([0, 7])] },
  });
  let nunca = 0;
  c.solto.guiao.trocar = () => c.an.tocar("b");
  c.solto.guiao.nunca = () => nunca++;
  c.an.tocar("a");
  c.correr(0.6);
  ver("um método pode trocar a animação", c.an.atual === "b" && c.porta.pos[1] === 7 && !nunca, [
    c.an.atual,
    c.porta.pos,
    nunca,
  ]);
  const d = cena({
    a: {
      duracao: 1,
      pistas: [
        { no: "..", tipo: "chamar", chaves: [{ t: 0.1, metodo: "libertar" }] },
        pos([0, 0], [1, 1]),
      ],
    },
  });
  d.an.tocar("a");
  d.correr(0.5);
  ver("e pode libertar a cena toda", d.raiz.libertado && !d.arv._animadores.size);
}
// ---------- guiões, inteiros, faltas ----------
{
  class Conta extends NoCena {
    static props = { n: P.inteiro(0), refeito: P.numero(0) };
    construir() {
      this.vezes = (this.vezes ?? 0) + 1;
    }
  }
  const c = cena({
    a: {
      duracao: 1,
      pistas: [
        {
          no: "../Contas",
          prop: "guiao:valor",
          chaves: [
            { t: 0, v: 0 },
            { t: 1, v: 8 },
          ],
        },
        {
          no: "../Conta",
          prop: "n",
          chaves: [
            { t: 0, v: 0 },
            { t: 1, v: 3 },
          ],
        },
        { no: "../Falta", prop: "pos", chaves: [{ t: 0, v: [0, 0, 0] }] },
        { no: "../Porta", prop: "popo", chaves: [{ t: 0, v: 1 }] },
      ],
    },
  });
  const k = new Conta("Conta");
  c.raiz.juntar(k);
  erros.length = 0;
  c.an.tocar("a");
  c.correr(0.6); // n = 1,8
  ver("propriedade de um guião", perto(c.solto.guiao.valor, 4.8, 1e-6), c.solto.guiao.valor);
  ver("um inteiro fica inteiro", Number.isInteger(k.n) && k.n === 2, k.n);
  ver("só refaz o nó quando o valor muda", k.vezes === 3, k.vezes);
  ver(
    "nó e propriedade em falta: um aviso de cada",
    erros.length === 2 && erros[0].includes("../Falta") && erros[1].includes("popo"),
    erros,
  );
  c.porta.libertar();
  erros.length = 0;
  c.correr(0.2);
  ver("um nó já libertado não dá erro", !erros.length, erros);
}
// ---------- um erro no aparelho do jogador ----------
{
  const c = cena(
    {
      a: {
        duracao: 1,
        ciclo: "repete",
        pistas: [
          { no: "../Contas", tipo: "chamar", chaves: [{ t: 0.1, metodo: "naoHa" }] },
          pos([0, 0], [1, 1]),
        ],
      },
    },
    {},
    false,
  );
  c.jogo.aguentar = () => true;
  c.an.tocar("a");
  let rebentou = false;
  try {
    c.correr(0.5);
  } catch {
    rebentou = true;
  }
  ver("método que não existe: o jogo do jogador não pára", !rebentou);
}
// ---------- mostrar um instante (editor) ----------
{
  const c = cena({ a: { duracao: 1, pistas: [pos([0, 0], [1, 4]), chama(0)] } });
  const mexidos = [];
  const r = mostrarInstante(c.an, "a", 0.5, (n, p) => mexidos.push([n.nome, p, [...n.pos]]));
  ver(
    "mostrar um instante",
    c.porta.pos[1] === 2 &&
      !c.diz.length &&
      r.length === 2 &&
      r[0].valor[1] === 2 &&
      r[1].no.nome === "Contas",
  );
  ver(
    "diz o que vai mudar antes de mudar",
    JSON.stringify(mexidos) === '[["Porta","pos",[0,0,0]]]',
    mexidos,
  );
}
ver("o tipo está no menu", TIPOS.get("Animador") === Animador);
ver(
  "os ficheiros das chaves são lidos antes",
  JSON.stringify(
    Animador.recursos({
      animacoes: {
        a: {
          duracao: 1,
          pistas: [
            {
              no: "../M",
              prop: "textura",
              chaves: [
                { t: 0, v: "recursos/a.png" },
                { t: 1, v: "recursos/b.png" },
              ],
            },
            { no: "../L", prop: "texto", chaves: [{ t: 0, v: "Olá a.png" }] },
          ],
        },
      },
    }),
  ) === '["recursos/a.png","recursos/b.png"]',
);

console.log(`${bem} certos, ${mal} falhados`);
process.exit(mal ? 1 : 0);
