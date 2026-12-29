// Mudar teclas, comandos, vibração e dois jogadores (com comandos de mentira).   node testes/testar-comandos.mjs [pasta para as imagens]
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-comandos-"));
const fotos = process.argv[2];
process.env.OFICINA_CASA = join(obra, "casa");
process.env.OFICINA_SEM_BROWSER = "1";
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { verificarProjeto } = await import("../programa/nucleo/verificar.mjs");
const P = await import("../programa/nucleo/projetos.mjs");
const s = await criarServidor({});
const pasta = join(obra, "jogo");
let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
const p = await (
  await fetch(s.url + "api/criar", {
    method: "POST",
    body: JSON.stringify({ tipo: "jogo", nome: "Comandos", pasta }),
  })
).json();
const proj = P.achar(pasta);
const N = (tipo, nome, props = {}, mais = {}) => ({ tipo, nome, props, ...mais });
const cena = (nome, filhos) =>
  writeFileSync(
    join(pasta, `cenas/${nome}.cena.json`),
    JSON.stringify({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } }),
  );
const boneco = (nome, pos, cor, props = {}) =>
  N(
    "Personagem",
    nome,
    { pos, ...props },
    {
      filhos: [
        N("Malha", "Corpo", { forma: "capsula", tamanho: [0.6, 1.8, 0.6], pos: [0, 0.9, 0], cor }),
      ],
    },
  );
const base = [
  N("Ambiente", "Ar"),
  N("Sol", "Sol", { rot: [-50, 35, 0] }),
  N("Malha", "Chao", {
    forma: "caixa",
    tamanho: [60, 1, 60],
    pos: [0, -0.5, 0],
    cor: "#59634f",
    colisao: "fixa",
  }),
];
cena("um", [
  ...base,
  N("Camara", "Camara", { seguir: "../Jogador", orbitar: false }),
  boneco("Jogador", [0, 0, 0], "#3f7fd0"),
  N(
    "Ecra",
    "Menu",
    {},
    {
      filhos: [
        N("Texto", "Dica", { texto: "{tecla:saltar} para saltar", canto: "cima" }),
        N("Botao", "B", {
          aspeto: "normal",
          texto: "Teclas",
          abre: "teclas",
          canto: "cima-direita",
        }),
      ],
    },
  ),
]);
cena("dois", [
  ...base,
  N("Camara", "Camara", { seguir: "../Ana", seguirTambem: "../Rui", orbitar: false }),
  boneco("Ana", [-2, 0, 0], "#3f7fd0"),
  boneco("Rui", [2, 0, 0], "#d2553a", { jogador: 2 }),
]);
const abre = async (nome) => {
  const g = await abrir(`${s.enderecoDoJogo(p)}index.html?cena=cenas/${nome}.cena.json`, {
    largura: 1000,
    altura: 640,
  });
  await g.ate("window.__motor?.tempo > 0.2", 40000);
  await g.avaliar(`globalThis.O = (n) => __arvore.cena.obter(n); globalThis.I = __motor.input; globalThis.pads = []; globalThis.vibrou = [];
  navigator.getGamepads = () => pads; globalThis.pad = (i, id = "Xbox 360 Controller") => (pads[i] = { index: i, id, connected: true, mapping: "standard", axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: async (t, o) => { vibrou.push([i, t, o]); } } });
  globalThis.bt = (i, b, v) => { pads[i].buttons[b] = { pressed: v, value: +v }; }; 0`);
  return g;
};
const limpo = (g, nome) => {
  const e = g.consola.filter(
    (x) => x.tipo !== "info" && !/favicon/.test(x.texto) && x.tipo !== "log",
  );
  ve(`sem erros nem avisos na consola (${nome})`, !e.length, e.slice(0, 3));
};
const saltou = (g, quem = "Jogador") => g.ate(`O('${quem}').pos[1] > 0.4`, 900);
const chao = (g, quem = "Jogador") =>
  g.ate(`O('${quem}').noChao && O('${quem}').pos[1] < 0.05`, 4000);
const anda = async (g, tecla, quem) => {
  const a = await g.avaliar(`O('${quem}').mundo`);
  await g.tecla(tecla, 350);
  const b = await g.avaliar(`O('${quem}').mundo`);
  return Math.hypot(b[0] - a[0], b[2] - a[2]);
};
const toque = async (g, i, b, ms = 120) => {
  await g.avaliar(`bt(${i}, ${b}, true)`);
  await pausa(ms);
  await g.avaliar(`bt(${i}, ${b}, false)`);
};
const clica = (g, seletor, i = 0) =>
  g.avaliar(`void document.querySelectorAll(${JSON.stringify(seletor)})[${i}].click()`);
try {
  console.log("\nMudar teclas");
  let g = await abre("um");
  await g.tecla("Space", 60);
  ve("o espaço salta", await saltou(g));
  await chao(g);
  ve(
    "a dica mostra a tecla",
    /Espaço para saltar/.test(await g.avaliar("document.body.innerText")),
    await g.avaliar("document.body.innerText"),
  );
  await g.avaliar("void O('Menu/B').carregar()");
  await g.ate("!!document.querySelector('.ui-teclas')", 4000);
  await pausa(300);
  const m1 = await g.avaliar("document.querySelector('.ui-ecra').innerText");
  ve(
    "o menu tem as ações do jogo, com o que as faz",
    ["Mudar teclas", "Saltar", "Espaço", "Correr", "Shift esq.", "Seta ←", "Cruz ↑"].every((k) =>
      m1.includes(k),
    ),
    m1,
  );
  if (fotos) writeFileSync(join(fotos, "comandos-teclas.png"), await g.imagem());
  await clica(g, '[data-lugar="1:saltar:teclado"]');
  await pausa(150);
  ve(
    "espera por uma tecla",
    /Carrega numa tecla/.test(
      await g.avaliar("document.querySelector('.ui-ecra:not([hidden])').innerText"),
    ),
  );
  if (fotos) writeFileSync(join(fotos, "comandos-espera.png"), await g.imagem());
  await g.tecla("KeyJ", 60);
  await pausa(250);
  ve(
    "a tecla nova fica",
    /^J$/m.test(await g.avaliar("document.querySelector('.ui-teclas').innerText")) &&
      (await g.avaliar("I.entradasDe('saltar').join()")) === "KeyJ,pad0",
    await g.avaliar("I.entradasDe('saltar')"),
  );
  await clica(g, '[data-lugar="1:acao:teclado"]');
  await pausa(150);
  await g.tecla("KeyJ", 60);
  await pausa(250);
  const troca = await g.avaliar(
    "({ s: I.entradasDe('saltar'), a: I.entradasDe('acao'), t: document.querySelector('.ui-teclas').innerText })",
  );
  ve(
    "uma tecla já usada troca de lugar com a antiga, e o menu diz com quem",
    troca.a.includes("KeyJ") && troca.s.includes("KeyE") && /Trocada com «Saltar»/.test(troca.t),
    troca,
  );
  await clica(g, '[data-lugar="1:saltar:teclado"]');
  await pausa(150);
  await g.tecla("Escape", 60);
  await pausa(250);
  ve(
    "Esc cancela e não fecha o menu",
    (await g.avaliar(
      "I.entradasDe('saltar').includes('KeyE') && !!document.querySelector('.ui-teclas')",
    )) === true,
  );
  await clica(g, '[data-lugar="1:correr:teclado"]');
  await pausa(150);
  await g.rato("mover", 500, 600, { botao: "right" });
  await g.avaliar(
    "void document.body.dispatchEvent(new MouseEvent('mousedown', { button: 2, bubbles: true }))",
  );
  await pausa(250);
  ve(
    "um botão do rato também serve",
    await g.avaliar("I.entradasDe('correr').includes('rato2')"),
    await g.avaliar("I.entradasDe('correr')"),
  );
  await g.avaliar("void pad(0)");
  await clica(g, '[data-lugar="1:saltar:comando"]');
  await pausa(150);
  await toque(g, 0, 3);
  await pausa(250);
  ve(
    "e um botão do comando",
    await g.avaliar(
      "I.entradasDe('saltar').includes('pad3') && !I.entradasDe('saltar').includes('pad0')",
    ),
    await g.avaliar("I.entradasDe('saltar')"),
  );
  await g.tecla("Escape", 60);
  await pausa(250);
  await g.tecla("Space", 60);
  ve("no jogo, a tecla antiga já não salta", !(await saltou(g)));
  await g.tecla("KeyE", 60);
  ve("a nova salta", await saltou(g));
  await chao(g);
  ve("a dica mudou com ela", /E para saltar/.test(await g.avaliar("document.body.innerText")));
  await g.avaliar("void location.reload()");
  await pausa(1000);
  await g.ate("window.__motor?.tempo > 0.3", 30000);
  ve(
    "fica guardado",
    (await g.avaliar("__motor.input.entradasDe('saltar').join()")) === "KeyE,pad3",
    await g.avaliar("__motor.input.entradasDe('saltar')"),
  );
  await g.avaliar(
    "globalThis.O = (n) => __arvore.cena.obter(n); globalThis.I = __motor.input; void O('Menu/B').carregar()",
  );
  await g.ate("!!document.querySelector('.ui-teclas')", 4000);
  await g.avaliar(
    "void [...document.querySelectorAll('.ui-ecra button')].find((b) => /Repor/.test(b.innerText)).click()",
  );
  ve(
    "repor tudo volta às do jogo",
    (await g.avaliar("I.entradasDe('saltar').join()")) === "Space,pad0",
  );
  await limpo(g, "teclas");
  await g.fechar();

  console.log("\nComando e vibração");
  g = await abre("um");
  await g.avaliar("void pad(0)");
  await toque(g, 0, 0);
  ve("o A do comando salta", await saltou(g));
  await chao(g);
  ve(
    "a dica passa a mostrar o botão",
    /^A para saltar/m.test(await g.avaliar("document.body.innerText")),
    await g.avaliar("document.body.innerText"),
  );
  await g.avaliar("void O('Jogador').levar(30)");
  const v1 = await g.avaliar("vibrou");
  ve(
    "levar vibra o comando",
    v1.length === 1 &&
      v1[0][1] === "dual-rumble" &&
      v1[0][2].duration > 100 &&
      v1[0][2].strongMagnitude > 0.5,
    v1,
  );
  await g.avaliar("void (I.vibracao = false, O('Jogador').levar(10))");
  ve("desligada nas definições, não vibra", (await g.avaliar("vibrou.length")) === 1);
  await g.avaliar(
    "void (I.vibracao = true, pad(0, 'DualSense Wireless Controller (Vendor: 054c)'))",
  );
  await toque(g, 0, 0);
  await pausa(150);
  ve(
    "num comando da PlayStation, os nomes são os dele",
    /✕ para saltar/.test(await g.avaliar("document.body.innerText")),
  );
  await chao(g);
  await g.avaliar("void pad(1)");
  await toque(g, 1, 0);
  ve("com dois comandos e um jogador, manda aquele em que se mexe", await saltou(g));
  await chao(g);
  await g.tecla("KeyW", 60);
  ve(
    "de volta ao teclado, a dica volta também",
    /Espaço para saltar/.test(await g.avaliar("document.body.innerText")),
  );
  await limpo(g, "comando");
  await g.fechar();

  console.log("\nDois jogadores");
  g = await abre("dois");
  ve("a cena liga o segundo jogador sozinha", (await g.avaliar("I.jogadores")) === 2);
  const a1 = await anda(g, "KeyD", "Ana");
  const r1 = await g.avaliar("O('Rui').mundo[0]");
  ve("WASD mexe só o primeiro", a1 > 0.5 && Math.abs(r1 - 2) < 0.05, [a1, r1]);
  await pausa(150);
  const a0 = await g.avaliar("O('Ana').mundo[0]");
  const r2 = await anda(g, "ArrowRight", "Rui");
  const a2 = await g.avaliar("O('Ana').mundo[0]");
  ve("as setas mexem só o segundo", r2 > 0.5 && Math.abs(a2 - a0) < 0.05, [r2, a0, a2]);
  await g.tecla("ShiftRight", 60);
  ve(
    "cada um salta com a sua",
    (await saltou(g, "Rui")) && (await g.avaliar("O('Ana').pos[1] < 0.05")),
  );
  await chao(g, "Rui");
  await g.avaliar("void pad(0)");
  await toque(g, 0, 0);
  ve(
    "um só comando é do segundo jogador",
    (await saltou(g, "Rui")) && (await g.avaliar("O('Ana').pos[1] < 0.05")),
  );
  await chao(g, "Rui");
  await g.avaliar("void pad(1)");
  await toque(g, 0, 0);
  const an = await saltou(g, "Ana");
  await chao(g, "Ana");
  await toque(g, 1, 0);
  ve("com dois, um para cada", an && (await saltou(g, "Rui")));
  await g.avaliar("void (vibrou.length = 0, O('Rui').levar(20))");
  ve(
    "vibra o comando de quem levou",
    (await g.avaliar("vibrou.map((v) => v[0]).join()")) === "1",
    await g.avaliar("vibrou"),
  );
  await pausa(600);
  if (fotos) writeFileSync(join(fotos, "comandos-dois.png"), await g.imagem());
  const d0 = await g.avaliar(
    "(() => { const c = __motor.render.camara; return Math.hypot(...c.pos.map((v, i) => v - c.alvo[i])); })()",
  );
  await g.avaliar("void (O('Ana').teleportar(-9, 0, 0), O('Rui').teleportar(9, 0, 0))");
  await pausa(2200);
  const d1 = await g.avaliar(
    "(() => { const c = __motor.render.camara; return [Math.hypot(...c.pos.map((v, i) => v - c.alvo[i])), c.alvo[0]]; })()",
  );
  ve(
    "a câmara fica no meio dos dois e afasta-se com eles",
    d1[0] > d0 + 8 && Math.abs(d1[1]) < 0.5,
    [d0, d1],
  );
  await g.avaliar("void __arvore.irPara('cenas/um.cena.json')");
  await g.ate("!!O('Jogador')", 5000);
  await pausa(300);
  ve(
    "numa cena de um só, as setas voltam a ser dele",
    (await g.avaliar("I.jogadores")) === 1 && (await anda(g, "ArrowRight", "Jogador")) > 0.5,
  );
  await limpo(g, "dois");
  await g.fechar();
  const v = await verificarProjeto(proj);
  ve("o verificador aceita as cenas", v.ok && !v.avisos.length, [v.erros, v.avisos]);
} catch (e) {
  falhou++;
  console.error(e);
}
await fechar();
s.parar();
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  console.log(`\n${passou} certos, ${falhou} falhados`);
  process.exit(falhou ? 1 : 0);
}, 500);
