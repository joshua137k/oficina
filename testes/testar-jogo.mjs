// Um jogo a correr no browser: erros nos guiões, qualidade escolhida pelo jogador, pausa, troca de cena e progresso gravado.
//   node testes/testar-jogo.mjs [pasta de outro motor/, para comparar]
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const obra = mkdtempSync(join(tmpdir(), "oficina-jogo-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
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
    body: JSON.stringify({ tipo: "jogo", nome: "Ensaio", pasta }),
  })
).json();
// com uma cópia do motor dentro dele, um projeto usa essa
if (process.argv[2]) {
  cpSync(process.argv[2], join(pasta, "motor"), { recursive: true });
}
const por = (f, t) => {
  mkdirSync(join(pasta, f, ".."), { recursive: true });
  writeFileSync(join(pasta, f), typeof t === "string" ? t : JSON.stringify(t, null, 2));
};
const cena = (filhos) => ({ formato: 1, raiz: { tipo: "No3D", nome: "Raiz", filhos } });
const G = (nome, ficheiro, mais = {}) => ({ tipo: "No3D", nome, guiao: { ficheiro }, ...mais });

// um som de 1 s em wav
const wav = Buffer.alloc(44 + 16000);
wav.write("RIFF", 0);
wav.writeUInt32LE(36 + 16000, 4);
wav.write("WAVEfmt ", 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(8000, 24);
wav.writeUInt32LE(16000, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write("data", 36);
wav.writeUInt32LE(16000, 40);
for (let i = 0; i < 8000; i++) wav.writeInt16LE(Math.round(8000 * Math.sin(i / 3)), 44 + i * 2);
mkdirSync(join(pasta, "recursos"), { recursive: true });
writeFileSync(join(pasta, "recursos", "nota.wav"), wav);
por(
  "guioes/conta.js",
  `import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { atualizar() { this.vezes = (this.vezes ?? 0) + 1; } }\n`,
);
por(
  "guioes/mau.js",
  `import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { atualizar() { this.vezes = (this.vezes ?? 0) + 1; if (this.vezes > 20) null.nada; } }\n`,
);
por(
  "guioes/tardio.js",
  `import { Guiao } from "../motor/cena/index.js";\nexport default class extends Guiao { async pronto() { await new Promise((r) => setTimeout(r, 200)); throw new Error("falhou mais tarde"); } }\n`,
);
por("guioes/partido.js", "export default class { isto não é javascript\n");
por(
  "cenas/erros.cena.json",
  cena([
    { tipo: "Camara", nome: "Camara" },
    G("Bom", "guioes/conta.js"),
    G("Mau", "guioes/mau.js", { filhos: [G("Filho", "guioes/conta.js")] }),
    G("Tardio", "guioes/tardio.js"),
  ]),
);
por(
  "cenas/partida.cena.json",
  cena([
    { tipo: "Camara", nome: "Camara" },
    G("Bom", "guioes/conta.js"),
    G("Partido", "guioes/partido.js"),
    { tipo: "NaoExiste", nome: "Estranho" },
  ]),
);
por(
  "cenas/a.cena.json",
  cena([
    { tipo: "Camara", nome: "Camara" },
    { tipo: "Ambiente", nome: "Ambiente", props: { qualidade: "alta" } },
    G("Bom", "guioes/conta.js"),
    { tipo: "Som", nome: "Musica", props: { ficheiro: "recursos/nota.wav", ciclo: true } },
    {
      tipo: "Som",
      nome: "DoMenu",
      props: { ficheiro: "recursos/nota.wav", ciclo: true, naPausa: true },
    },
  ]),
);
por(
  "cenas/b.cena.json",
  cena([
    { tipo: "Camara", nome: "Camara" },
    { tipo: "Ambiente", nome: "Ambiente", props: { qualidade: "normal" } },
    G("Bom", "guioes/conta.js"),
  ]),
);

const jogar = async (qual, extra = "") => {
  const g = await abrir(
    `${s.enderecoDoJogo?.(p) ?? `${s.url}p/${p.id}/`}index.html?cena=cenas/${qual}.cena.json${extra}`,
    { largura: 640, altura: 400 },
  );
  g.js = async (c) => {
    try {
      return await Promise.race([g.avaliar(c), pausa(12000).then(() => "sem resposta")]);
    } catch (e) {
      return "erro: " + e.message.split("\n")[0];
    }
  };
  g.arrancou = await g.ate(
    "window.__motor?.tempo > 0.05 || !!document.querySelector('.motor-erro, .motor-parou')",
    15000,
  );
  await g.js("globalThis.no = (n) => __arvore.cena.obter(n)");
  return g;
};
try {
  // ---------- 6. erros ----------
  let g = await jogar("erros");
  await g.ate("!!document.querySelector('.motor-erro')", 4000);
  ve(
    "em desenvolvimento o erro pára e mostra o código",
    await g.js("document.querySelector('.motor-erro')?.textContent.includes('guioes/mau.js')"),
  );
  await g.fechar();
  g = await jogar("erros", "&jogador");
  await pausa(1200);
  const e = await g.js(
    "({ t: __motor.tempo, codigo: !!document.querySelector('.motor-erro'), mau: no('Mau').guiao.vezes, bom: no('Bom').guiao.vezes, filho: no('Mau/Filho').guiao.vezes, tardio: no('Tardio').guiao._desligado, lista: __motor.registo?.erros.map((x) => x.onde + ' | ' + x.mensagem) })",
  );
  await pausa(500);
  const e2 = await g.js(
    "({ t: __motor.tempo, bom: no('Bom').guiao.vezes, mau: no('Mau').guiao.vezes })",
  );
  ve("jogador: o jogo continua depois do erro", e2.t > e.t + 0.2 && e2.bom > e.bom, [e, e2]);
  ve("jogador: só o guião que falhou se desligou", e2.mau === 21 && e.filho > 21, [e, e2]);
  ve("jogador: não vê código", e.codigo === false, e);
  ve("jogador: um guião async que falha também se desliga", e.tardio === true, e);
  ve(
    "jogador: o registo diz o ficheiro, o nó e o método",
    e.lista?.some((x) => x.includes("guioes/mau.js em «Raiz/Mau», atualizar()")),
    e.lista,
  );
  await g.ate("localStorage.getItem('motor-erros')", 3000);
  ve(
    "jogador: o registo fica guardado para o autor",
    await g.js(
      "JSON.parse(localStorage.getItem('motor-erros') ?? '[]').some((x) => x.pilha.includes('mau.js'))",
    ),
  );
  // no núcleo
  await g.js(
    "(() => { const a = __motor.atualizar; let n = 0; __motor.atualizar = (dt) => { if (n++ === 0) throw new Error('uma vez'); a(dt); }; })()",
  );
  const t3 = await g.js("__motor.tempo");
  await pausa(500);
  ve(
    "jogador: um engano passageiro do ciclo não pára o jogo",
    (await g.js("__motor.tempo")) > t3 + 0.2,
  );
  await g.js("__motor.atualizar = () => { throw new Error('segredo do código'); }");
  await g.ate("!!document.querySelector('.motor-parou')", 5000);
  const ecra = await g.js("document.querySelector('.motor-parou')?.innerText ?? ''");
  ve(
    "jogador: erro repetido no ciclo pára com um ecrã simples, sem código",
    ecra.includes("O jogo parou") &&
      !/segredo|Error|\.js/.test(ecra) &&
      !(await g.js("!!document.querySelector('.motor-erro')")),
    ecra,
  );
  await g.fechar();
  g = await jogar("partida", "&jogador");
  ve(
    "jogador: um guião com erro de escrita e um tipo em falta não impedem a cena de abrir",
    (await g.js("no('Bom').guiao.vezes")) > 0 && (await g.js("__motor.registo.erros.length")) === 2,
    await g.js(
      "[document.body.innerText.slice(0, 200), __motor.registo?.erros.map((x) => x.onde + x.mensagem)]",
    ),
  );
  await g.fechar();

  // ---------- 7. qualidade ----------
  g = await jogar("a");
  ve("a cena pede a sua qualidade", (await g.js("__motor.render.qualidade")) === "alta");
  await g.js("__arvore.irPara('cenas/b.cena.json').then(() => 0)");
  ve(
    "sem escolha do jogador, vale a de cada cena",
    (await g.js("__motor.render.qualidade")) === "normal",
  );
  await g.js(
    "(async () => { const { criarInterface } = await import('./motor/ui/index.js'); globalThis.ui = await criarInterface({ jogo: __motor, nome: 'ensaio' }); ui.opcoes.graficos = 'baixa'; ui._aplicar(); })()",
  );
  const q = [await g.js("__motor.render.qualidade")];
  await g.js("__arvore.irPara('cenas/a.cena.json').then(() => 0)");
  q.push(await g.js("__motor.render.qualidade"));
  await g.js("__arvore.irPara('cenas/b.cena.json').then(() => 0)");
  q.push(await g.js("__motor.render.qualidade"));
  ve("a escolha do jogador ganha à das cenas", q.join() === "baixa,baixa,baixa", q);
  await g.fechar();

  // ---------- 8. pausa ----------
  g = await jogar("a");
  await g.tecla("KeyA");
  await g.js("Promise.all([no('Musica').tocar(), no('DoMenu').tocar()]).then(() => 0)");
  await pausa(300);
  await g.js("__motor.pausado = true");
  await pausa(300);
  const som =
    "({ jogo: __motor.som.ctx.state, t: __motor.som.ctx.currentTime, menu: __motor.som.menu?.ctx?.state, tm: __motor.som.menu?.ctx?.currentTime })";
  const s1 = await g.js(som);
  await pausa(400);
  const s2 = await g.js(som);
  ve("em pausa o som do jogo cala-se", s1.jogo === "suspended" && s1.t === s2.t, [s1, s2]);
  ve("em pausa a música do menu ouve-se", s2.menu === "running" && s2.tm > s1.tm, [s1, s2]);
  await g.tecla("KeyA");
  await pausa(200);
  ve(
    "carregar numa tecla não acorda o som do jogo",
    (await g.js("__motor.som.ctx.state")) === "suspended",
  );
  await g.js("__motor.pausado = false");
  await pausa(400);
  const s3 = await g.js(som);
  ve(
    "sem pausa o som volta no mesmo ponto",
    s3.jogo === "running" && s3.t > s2.t && s3.t < s2.t + 0.6,
    [s2, s3],
  );
  await g.js("__motor.pausado = true");
  const troca = await g.js(
    "Promise.race([__arvore.irPara('cenas/b.cena.json').then(() => 'acabou'), new Promise((r) => setTimeout(() => r('à espera'), 3000))])",
  );
  ve(
    "em pausa a troca de cena acaba",
    troca === "acabou" && (await g.js("__arvore.cena.cena")) === "cenas/b.cena.json",
    troca,
  );
  const v1 = await g.js("no('Bom').guiao.vezes ?? 0");
  await pausa(300);
  ve(
    "a cena nova espera pelo fim da pausa",
    v1 === 0 && (await g.js("__motor.pausado && !(no('Bom').guiao.vezes > 0)")) === true,
    v1,
  );
  await g.js("__motor.pausado = false");
  await pausa(300);
  ve("e depois corre", (await g.js("no('Bom').guiao.vezes")) > 5);
  await g.fechar();

  // ---------- 12. progresso, com os ficheiros de uma app a fingir ----------
  g = await jogar("a");
  const r12 = await g.js(`(async () => {
    const { criarGuardados } = await import('./motor/extras/guardar.js'), d = criarGuardados('ensaio12');
    d.escrever('mundo', { nivel: 1 }); d.escrever('mundo', { nivel: 2 });
    localStorage.setItem('motor:ensaio12:mundo', '{"niv');
    return [d.ler('mundo', 'perdido'), document.querySelector('.motor-aviso-guardar')?.textContent ?? 'sem aviso'];
  })()`);
  ve(
    "gravação estragada: recupera a anterior e avisa no ecrã",
    r12[0]?.nivel === 1 && /recuperada/.test(r12[1]),
    r12,
  );
  const maus = g.consola.filter((c) => c.tipo === "erro" && !/favicon/.test(c.texto));
  ve("consola sem erros", !maus.length, maus);
  await g.fechar();
} catch (x) {
  ve("o ensaio chegou ao fim", false, x.stack);
}
fechar();
s.parar();
console.log(`\n${passou} certos, ${falhou} falhados`);
setTimeout(() => {
  try {
    rmSync(obra, { recursive: true, force: true });
  } catch {
    /* em uso */
  }
  process.exit(falhou ? 1 : 0);
}, 800);
