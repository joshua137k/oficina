// Mudar o nome ou o sítio de nós e de ficheiros: o que aponta para eles acerta-se, e o código fica avisado. Sem browser.
//   node testes/testar-ligacoes.mjs
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-lig-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const C = await import("../programa/nucleo/cenas.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const R = await import("../programa/nucleo/referencias.mjs");
let passou = 0;
let falhou = 0;
const igual = (nome, a, b) => {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  ok ? passou++ : falhou++;
  console.log(
    `${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "\n     " + JSON.stringify(a) + "\n  != " + JSON.stringify(b)}`,
  );
};
const pasta = join(obra, "jogo");
const por = (f, t) => {
  mkdirSync(join(pasta, f, ".."), { recursive: true });
  writeFileSync(join(pasta, f), typeof t === "string" ? t : JSON.stringify(t, null, 2) + "\n");
};
const tem = (f) => readFileSync(join(pasta, f), "utf8");
const json = (f) => JSON.parse(tem(f));

por("app.json", { name: "Ligações", icon: "recursos/icone.png" });
por("projeto.json", { cenaPrincipal: "cenas/principal.cena.json", modulos: ["nos/porta.js"] });
por(
  "index.html",
  '<script type="module" src="./jogo.js"></script>\n<img src="recursos/icone.png">\n',
);
por("jogo.js", 'import { x } from "./nos/porta.js";\n');
por("nos/porta.js", "export const x = 1;\n");
por("recursos/icone.png", "x");
por("recursos/moeda.glb", "x");
por("recursos/sons/plim.wav", "x");
por(
  "guioes/moeda.js",
  'import { Guiao, P } from "../motor/cena/index.js";\nexport default class extends Guiao {\n  static propriedades = { alvo: P.no(), texto: "Jogador" };\n  pronto() {\n    this.heroi = this.obter("../../Jogador");\n    const titulo = "Jogador";\n    this.som = "recursos/sons/plim.wav";\n    this.outro = `recursos/sons/${titulo}.wav`;\n  }\n}\n',
);
por("cenas/moeda.cena.json", {
  formato: 1,
  raiz: {
    tipo: "Area",
    nome: "Moeda",
    guiao: { ficheiro: "guioes/moeda.js", props: { alvo: "../../Jogador/Mao" } },
    filhos: [
      { tipo: "Modelo", nome: "Corpo", props: { ficheiro: "recursos/moeda.glb" } },
      { tipo: "Camara", nome: "Olho", props: { seguir: "../../../Jogador" } },
    ],
  },
});
por("cenas/principal.cena.json", {
  formato: 1,
  raiz: {
    tipo: "No3D",
    nome: "Principal",
    filhos: [
      { tipo: "Personagem", nome: "Jogador", filhos: [{ tipo: "No3D", nome: "Mao" }] },
      { tipo: "Camara", nome: "Camara", props: { seguir: "../Jogador" } },
      {
        tipo: "No3D",
        nome: "Moedas",
        filhos: [
          {
            cena: "cenas/moeda.cena.json",
            nome: "Moeda1",
            ligacoes: [{ sinal: "entrou", para: "../../Jogador", metodo: "somar" }],
          },
        ],
      },
      {
        tipo: "Letreiro",
        nome: "Placa",
        props: { texto: "Jogador" },
        guiao: {
          ficheiro: "guioes/moeda.js",
          props: { alvo: "/Moedas/Moeda1/Corpo", texto: "Jogador" },
        },
      },
    ],
  },
});
const p = { pasta, id: "x" };
const F = "cenas/principal.cena.json";
/** O mesmo que oficina_cena_mudar faz. */
const mudar = (f, ops) => {
  const { cena, marca } = C.lerCena(p, f);
  const saber = C.saberDoProjeto(p, f);
  const r = C.mudar(cena, ops, undefined, saber);
  P.gravar(p, f, JSON.stringify(r.cena, null, 2) + "\n", marca);
  return { ...r, ...{ outras: C.acertarOutras(p, f, r.antes, r.depois, undefined, saber) } };
};
const no = (f, c) => C.achar(json(f), c).no;
try {
  // ---------- nós ----------
  let r = mudar(F, [{ op: "definir", no: "Jogador", nome: "Heroi" }]);
  igual("a câmara segue o nome novo", no(F, "Camara").props.seguir, "../Heroi");
  igual("a ligação do sinal também", no(F, "Moedas/Moeda1").ligacoes[0].para, "../../Heroi");
  igual(
    "a cena metida dentro desta também: guião e propriedade",
    [
      no("cenas/moeda.cena.json").guiao.props.alvo,
      no("cenas/moeda.cena.json", "Olho").props.seguir,
    ],
    ["../../Heroi/Mao", "../../../Heroi"],
  );
  igual(
    "um texto igual ao nome não muda",
    [no(F, "Placa").props.texto, no(F, "Placa").guiao.props.texto],
    ["Jogador", "Jogador"],
  );
  igual(
    "avisa sobre o guião, com ficheiro e linha",
    r.outras.guioes.map((g) => [g.ficheiro, g.linha, g.de, g.para]),
    [["guioes/moeda.js", 5, "../../Jogador", "../../Heroi"]],
  );
  igual(
    "não ficam campos internos no ficheiro",
    /_id/.test(tem(F) + tem("cenas/moeda.cena.json")),
    false,
  );

  mudar(F, [{ op: "mover", no: "Heroi", pai: "Moedas" }]);
  igual(
    "mover um nó acerta os caminhos",
    [
      no(F, "Camara").props.seguir,
      no(F, "Moedas/Moeda1").ligacoes[0].para,
      no("cenas/moeda.cena.json").guiao.props.alvo,
    ],
    ["../Moedas/Heroi", "../Heroi", "../Heroi/Mao"],
  );
  r = mudar(F, [
    { op: "definir", no: "Moedas", nome: "Itens" },
    { op: "definir", no: "Itens/Heroi", nome: "Eva" },
    { op: "definir", no: "Camara", props: { fov: 50 } },
  ]);
  igual(
    "várias mudanças seguidas",
    [no(F, "Camara").props.seguir, no("cenas/moeda.cena.json").guiao.props.alvo],
    ["../Itens/Eva", "../Eva/Mao"],
  );
  igual(
    "caminho a partir da raiz, para dentro de outra cena",
    no(F, "Placa").guiao.props.alvo,
    "/Itens/Moeda1/Corpo",
  );
  mudar("cenas/moeda.cena.json", [{ op: "definir", no: "Corpo", nome: "Disco" }]);
  igual(
    "mudar um nó da cena de dentro acerta quem a usa",
    no(F, "Placa").guiao.props.alvo,
    "/Itens/Moeda1/Disco",
  );
  // trocar os nomes de dois nós: nenhum caminho fica no nó errado
  mudar(F, [
    { op: "juntar", pai: "", no: { tipo: "No3D", nome: "A" } },
    { op: "juntar", pai: "", no: { tipo: "No3D", nome: "B" } },
    { op: "definir", no: "Camara", props: { seguir: "../A" } },
  ]);
  mudar(F, [
    { op: "definir", no: "B", nome: "C" },
    { op: "definir", no: "A", nome: "B" },
    { op: "definir", no: "C", nome: "A" },
  ]);
  igual("trocar dois nomes", no(F, "Camara").props.seguir, "../B");
  // a mesma cena em dois sítios, com caminhos que já não podem ser iguais
  mudar(F, [{ op: "juntar", pai: "Itens", no: { cena: "cenas/moeda.cena.json", nome: "Moeda2" } }]);
  r = mudar(F, [{ op: "mover", no: "Itens/Moeda2", pai: "" }]);
  igual(
    "sem um caminho que sirva a todas: avisa e não muda",
    [
      no("cenas/moeda.cena.json").guiao.props.alvo,
      r.outras.avisos.some((a) => a.ficheiro === "cenas/moeda.cena.json" && a.sitio === "alvo"),
    ],
    ["../Eva/Mao", true],
  );

  // ---------- as pistas de um Animador ----------
  mudar(F, [
    { op: "juntar", pai: "", no: { tipo: "Malha", nome: "Porta" } },
    { op: "juntar", pai: "", no: { tipo: "Animador", nome: "Anim" } },
    {
      op: "animar",
      no: "Anim",
      animacao: "abrir",
      dados: {
        duracao: 1,
        pistas: [
          {
            no: "../Porta",
            prop: "pos",
            chaves: [
              { t: 0, v: [0, 0, 0] },
              { t: 1, v: [0, 3, 0] },
            ],
          },
          { no: "../Itens/Eva", tipo: "chamar", chaves: [{ t: 0.5, metodo: "olhar" }] },
        ],
      },
    },
  ]);
  const pistas = (c = "Anim") => no(F, c).props.animacoes.abrir.pistas.map((x) => x.no);
  mudar(F, [{ op: "definir", no: "Porta", nome: "Portao" }]);
  igual("a pista segue o nome novo", pistas(), ["../Portao", "../Itens/Eva"]);
  mudar(F, [{ op: "mover", no: "Anim", pai: "Itens" }]);
  igual("e o Animador que muda de sítio", pistas("Itens/Anim"), ["../../Portao", "../Eva"]);
  mudar(F, [
    { op: "definir", no: "Itens/Eva", nome: "Rui" },
    { op: "definir", no: "Itens/Rui", nome: "Eva" },
  ]);
  r = C.mudar(json(F), [
    {
      op: "animar",
      no: "Itens/Anim",
      animacao: "abrir",
      dados: {
        duracao: 1,
        pistas: [
          { no: "../Nada", prop: "pos", chaves: [] },
          { no: "../../Portao", prop: "popo", chaves: [] },
          { no: "../../Portao", prop: "cor", chaves: [{ t: 0, v: "azul" }] },
          { no: "../Moeda1/Disco", prop: "pos", chaves: [] },
        ],
      },
    },
  ]);
  igual(
    "avisa do nó, da propriedade e do valor errados, e não do que está dentro de outra cena",
    r.feitos.filter((x) => x.startsWith("ATENÇÃO")).map((x) => x.match(/pista \d/)[0]),
    ["pista 1", "pista 2", "pista 3"],
  );
  igual(
    "tirar a animação",
    Object.keys(
      C.achar(
        C.mudar(json(F), [{ op: "animar", no: "Itens/Anim", animacao: "abrir", dados: null }]).cena,
        "Itens/Anim",
      ).no.props.animacoes,
    ),
    [],
  );
  let torta = "";
  try {
    C.mudar(json(F), [
      { op: "animar", no: "Itens/Anim", animacao: "x", dados: { duracao: 0, pistas: [] } },
    ]);
  } catch (e) {
    torta = e.message;
  }
  igual("uma animação torta não entra", /duracao/.test(torta), true);

  // ---------- ficheiros ----------
  const antes = tem(F);
  const m = R.mudarFicheiro(p, "cenas/moeda.cena.json", "cenas/itens/moeda.cena.json");
  igual(
    "mudar uma cena de pasta acerta quem a usa",
    [
      no(F, "Itens/Moeda1").cena,
      existsSync(join(pasta, "cenas/moeda.cena.json")),
      m.mudados.map((x) => x.caminho),
    ],
    ["cenas/itens/moeda.cena.json", false, [F]],
  );
  igual(
    "e o resto do ficheiro fica igual",
    tem(F),
    antes.replaceAll("cenas/moeda.cena.json", "cenas/itens/moeda.cena.json"),
  );
  R.mudarFicheiro(p, F, "cenas/inicio.cena.json");
  R.mudarFicheiro(p, "nos/porta.js", "nos/portas/porta.js");
  igual("cena principal e módulos no projeto.json", json("projeto.json"), {
    cenaPrincipal: "cenas/inicio.cena.json",
    modulos: ["nos/portas/porta.js"],
  });
  const g = R.mudarFicheiro(p, "guioes/moeda.js", "guioes/itens/moeda.js");
  igual(
    "o guião nas cenas",
    [
      no("cenas/itens/moeda.cena.json").guiao.ficheiro,
      no("cenas/inicio.cena.json", "Placa").guiao.ficheiro,
    ],
    ["guioes/itens/moeda.js", "guioes/itens/moeda.js"],
  );
  const s = R.mudarFicheiro(p, "recursos", "dados");
  igual(
    "uma pasta inteira",
    [no("cenas/itens/moeda.cena.json", "Disco").props.ficheiro, json("app.json").icon],
    ["dados/moeda.glb", "dados/icone.png"],
  );
  igual(
    "avisa sobre o código, com ficheiro, linha e o nome certo",
    s.avisos.map((a) => [a.ficheiro, a.linha, a.para]),
    [
      ["guioes/itens/moeda.js", 7, "dados/sons/plim.wav"],
      ["guioes/itens/moeda.js", 8, null],
      ["index.html", 2, "dados/icone.png"],
    ],
  );
  let erro = "";
  try {
    R.mudarFicheiro(p, "dados", "dados/dentro");
  } catch (e) {
    erro = e.message;
  }
  igual(
    "uma pasta não vai para dentro dela",
    [/dentro/.test(erro), existsSync(join(pasta, "dados/moeda.glb"))],
    [true, true],
  );
  const i = R.mudarFicheiro(p, "guioes/itens/moeda.js", "guioes/moeda.js");
  R.mudarFicheiro(p, "guioes/moeda.js", "guioes/a/moeda.js");
  por("guioes/b.js", 'import { Guiao } from "../motor/cena/index.js";\n');
  igual(
    "o import de um guião que muda de pasta",
    R.mudarFicheiro(p, "guioes/b.js", "guioes/c/b.js").avisos.map((a) => [
      a.ficheiro,
      a.linha,
      a.para,
    ]),
    [["guioes/c/b.js", 1, "../../motor/cena/index.js"]],
  );
  R.mudarFicheiro(p, "dados/moeda.glb", "dados/Moeda.glb");
  igual(
    "mudar só as maiúsculas",
    no("cenas/itens/moeda.cena.json", "Disco").props.ficheiro,
    "dados/Moeda.glb",
  );
} catch (x) {
  falhou++;
  console.log("FALHOU  " + x.stack);
}
console.log(`\n${passou} certos, ${falhou} falhados`);
rmSync(obra, { recursive: true, force: true });
process.exit(falhou ? 1 : 0);
