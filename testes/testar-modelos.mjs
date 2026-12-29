// Abre modelos 3D no editor, como uma pessoa, e converte um .obj pelo Blender: node testes/testar-modelos.mjs [pasta para as imagens]
import { noProjetos } from "../programa/nucleo/pasta-projetos.mjs";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const obra = mkdtempSync(join(tmpdir(), "oficina-mod-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);
const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const s = await criarServidor({});
const fotos = process.argv[2];
let mal = 0;
let n = 0;
const ve = (nome, ok, extra = "") => {
  n++;
  if (!ok) mal++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};
/** Conta os triângulos no próprio ficheiro: os animais mudam, e o teste não pode ter o número escrito à mão. */
const triangulosDe = (f) => {
  const b = readFileSync(f);
  const j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString("utf8"));
  return j.meshes
    .flatMap((x) => x.primitives)
    .reduce((t, p) => t + j.accessors[p.indices ?? p.attributes.POSITION].count / 3, 0);
};
const pedir = async (c, d) => {
  const r = await fetch(s.url + "api/" + c, { method: "POST", body: JSON.stringify(d) });
  return { ok: r.ok, codigo: r.status, ...(await r.json()) };
};
try {
  // um projeto do tipo App não tem motor: o visualizador tem de funcionar na mesma
  const pasta = join(obra, "app");
  const p = await pedir("criar", { tipo: "app", nome: "Modelos", pasta });
  const veado = fileURLToPath(
    noProjetos("FlorestaEncantada/recursos/modelos/veado.glb"),
  );
  mkdirSync(join(pasta, "recursos"));
  copyFileSync(veado, join(pasta, "recursos", "veado com espaço.glb"));
  writeFileSync(
    join(pasta, "recursos", "cubo.obj"),
    "o cubo\nv 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nv 0 0 1\nv 1 0 1\nv 1 1 1\nv 0 1 1\nf 1 4 3 2\nf 5 6 7 8\nf 1 2 6 5\nf 3 4 8 7\nf 2 3 7 6\nf 1 5 8 4\n",
  );
  writeFileSync(join(pasta, "recursos", "partido.fbx"), "lixo");
  writeFileSync(join(pasta, "recursos", "mau.glb"), "lixo");
  const g = await abrir(s.url + "#" + p.id, { largura: 1440, altura: 900, quadros: true });
  const js = (c) => g.avaliar(c);
  const Q = /\/modelo\//;
  const m = (c) => g.em(Q, c);
  const foto = async (t) => fotos && writeFileSync(join(fotos, t + ".png"), await g.imagem());
  ve("o editor abre", await g.ate("!!window.__oficina?.E.ficheiros"));
  // duplo clique no painel dos ficheiros
  const alvo = async (t) => {
    await g.ate(
      `[...document.querySelectorAll('.item')].some(e=>e.textContent.trim()==='${t}')`,
      8000,
    );
    return js(
      `(()=>{const e=[...document.querySelectorAll('.item')].find(e=>e.textContent.trim()==='${t}');if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`,
    );
  };
  const duplo = async (t) => {
    const c = await alvo(t);
    if (!c)
      throw new Error(
        "não vejo " +
          t +
          " nos ficheiros: " +
          (await js(
            "[...document.querySelectorAll('.item')].map(e=>e.textContent.trim()).join(' | ')",
          )),
      );
    await g.rato("mover", ...c);
    for (const k of [1, 2]) {
      await g.rato("descer", ...c, { clickCount: k });
      await g.rato("subir", ...c, { clickCount: k });
    }
  };
  if (
    !(await js(
      "[...document.querySelectorAll('.item')].some(e=>e.textContent.trim()==='cubo.obj')",
    ))
  )
    await duplo("recursos");
  await duplo("veado com espaço.glb");
  ve(
    "duplo clique abre o visualizador",
    await g.ate("window.modeloVisto?.jogo.estatisticas.fps > 0", 15000, Q),
    g.consola.slice(-3),
  );
  ve(
    "mostra os triângulos, os ossos e as animações",
    new RegExp(triangulosDe(veado) + "[\\s\\S]*Ossos\\s*30[\\s\\S]*Animações\\s*7").test(
      await m("document.querySelector('.numeros').innerText"),
    ),
    await m("document.querySelector('.numeros').innerText"),
  );
  await m(
    "[...document.querySelectorAll('.lista button')].find(b=>b.dataset.nome==='correr').click()",
  );
  const t1 = await m("modeloVisto.modelo.tempo");
  await pausa(170);
  const t2 = await m("modeloVisto.modelo.tempo");
  ve("a animação toca", t1 !== t2, [t1, t2]);
  await m(
    "(()=>{const r=document.querySelector('input[type=range]');r.value=.25;r.dispatchEvent(new Event('input'))})()",
  );
  await pausa(300);
  ve(
    "arrastar o tempo pára e fica no instante certo",
    Math.abs((await m("modeloVisto.modelo.tempo")) - 0.25) < 0.01 &&
      !(await m("modeloVisto.anim.toca")),
  );
  for (const modo of ["arame", "forma", "normais", "normal"]) {
    await m(`document.querySelector('[data-modo=${modo}]').click()`);
    await pausa(250);
    await foto("modelo-" + modo);
  }
  ve(
    "mudar a maneira de ver mantém a animação",
    (await m("modeloVisto.modelo.animacao")) === "correr" &&
      Math.abs((await m("modeloVisto.modelo.tempo")) - 0.25) < 0.01,
  );
  await m("[...document.querySelectorAll('.partes input')][1].click()");
  ve(
    "esconder uma parte",
    (await m("modeloVisto.modelo._partes.filter(p=>p.obj.visivel).length")) === 1,
  );
  ve(
    "sem erros até aqui",
    !g.consola.some((c) => c.tipo === "erro" && !/favicon/.test(c.texto)),
    g.consola.filter((c) => c.tipo === "erro"),
  );
  await duplo("mau.glb");
  ve(
    "um .glb estragado explica o que se passa",
    await g.ate("/Não consegui abrir este modelo/.test(document.body.innerText)", 8000, Q),
  );
  await duplo("cubo.obj");
  await g.ate(
    "[...document.querySelectorAll('button')].some(b=>/Converter para/.test(b.textContent))",
  );
  await foto("obj");
  await js(
    "[...document.querySelectorAll('button')].find(b=>/Converter para/.test(b.textContent)).click()",
  );
  ve(
    "um .obj converte-se e abre logo",
    (await g.ate("window.modeloVisto?.tri === 12", 45000, Q)) &&
      existsSync(join(pasta, "recursos", "cubo.glb")),
  );
  await pausa(400);
  await foto("cubo");
  ve(
    "o original fica como estava",
    readFileSync(join(pasta, "recursos", "cubo.obj"), "utf8").startsWith("o cubo"),
  );
  const r1 = await pedir("converter", { id: p.id, caminho: "recursos/cubo.obj" });
  ve("não substitui sem perguntar", r1.codigo === 409, r1);
  const r2 = await pedir("converter", { id: p.id, caminho: "recursos/partido.fbx" });
  ve(
    "um .fbx estragado dá uma explicação curta",
    !r2.ok && /estragado/.test(r2.erro) && r2.erro.length < 600 && !/Traceback/.test(r2.erro),
    r2,
  );
  const r3 = await pedir("converter", { id: p.id, caminho: "../../fora.obj" });
  ve("não sai da pasta do projeto", r3.codigo === 403, r3);
} catch (e) {
  ve("o teste chegou ao fim", false, e.stack);
}
console.log(`${n - mal}/${n}`);
await fechar();
s.fechar?.();
try {
  rmSync(obra, { recursive: true, force: true });
} catch {
  /* ainda em uso */
}
process.exit(mal ? 1 : 0);
