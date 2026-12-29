#!/usr/bin/env node
// Testes da mistura de animações (misturar, camada) com um modelo feito no Blender.   node ferramentas/testar-anim.mjs
// Não precisa de WebGL nem do Blender: lê exemplos/blender/robo.glb (feito por exemplos/blender/robo.py).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { interpretarGltf } from "../motor/r3d/gltf.js";
import { Modelo } from "../motor/r3d/objetos.js";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
let bem = 0;
let mal = 0;
const ver = (nome, c) => {
  if (c) bem++;
  else {
    mal++;
    console.log("FALHOU: " + nome);
  }
};
const perto = (a, b, e = 1e-3) => Math.abs(a - b) < e;

const b = readFileSync(join(raiz, "exemplos/blender/robo.glb"));
const gltf = await interpretarGltf(
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
  async () => {
    throw new Error("sem ficheiros");
  },
);
ver(
  "o glb do Blender tem as animações andar e parado",
  ["andar", "parado"].every((n) => n in gltf.animacoes),
);
ver("tem uma pele com 7 ossos", gltf.peles.length === 1 && gltf.peles[0].juntas.length === 7);

const novo = () => new Modelo(null, gltf, []);
const osso = (nome) => gltf.nos.findIndex((n) => n.nome === nome);
const perna = osso("perna_e");
const tronco = osso("tronco");
ver("os ossos têm nome", perna >= 0 && tronco >= 0);
// ângulo (graus) entre a pose atual do osso e a sua pose de repouso
const rotX = (m, i) => {
  const q = m._pose[0].r.subarray(i * 4, i * 4 + 4);
  const r = gltf.nos[i].r;
  const d = Math.abs(q[0] * r[0] + q[1] * r[1] + q[2] * r[2] + q[3] * r[3]);
  return (2 * Math.acos(Math.min(1, d)) * 180) / Math.PI;
};

// uma animação sozinha
const so = novo().tocar("andar", { fade: 0 });
so._avancar(0);
const inicio = rotX(so, perna);
ver("andar começa com a perna a ~35° (ou -35)", perto(Math.abs(inicio), 35, 1.5));

// pesos 1/0 dão o mesmo que tocar; 0.5/0.5 de andar e parado dão metade
const a = novo().misturar({ andar: 1 }, { fade: 0 });
a._avancar(0);
ver("misturar com um só peso = tocar", perto(rotX(a, perna), inicio, 0.5));
const m = novo().misturar({ andar: 1, parado: 1 }, { fade: 0 });
m._avancar(0);
ver(
  "misturar 50/50 com parado a meio do ângulo",
  perto(Math.abs(rotX(m, perna)), Math.abs(inicio) / 2, 2),
);
ver(
  "a duração da mistura é a média ponderada",
  perto(
    m.leitor.mistura.duracao,
    (gltf.animacoes.andar.duracao + gltf.animacoes.parado.duracao) / 2,
  ),
);

// a fase avança de forma sincronizada e dá a volta
const v = novo().misturar({ andar: 0.7, parado: 0.3 }, { fade: 0 });
for (let i = 0; i < 100; i++) v._avancar(1 / 60);
ver("a fase fica entre 0 e 1 depois de dar voltas", v.leitor.fase >= 0 && v.leitor.fase < 1);
let erro = false;
try {
  novo().misturar({ voar: 1 });
} catch {
  erro = true;
}
ver("misturar com animação que não existe dá erro", erro);
erro = false;
try {
  novo().misturar({ andar: 0 });
} catch {
  erro = true;
}
ver("misturar sem pesos dá erro", erro);

// tocar sai da mistura
const t = novo().misturar({ andar: 1 });
t.tocar("parado");
ver("tocar sai do modo mistura", t.leitor.mistura === null && t.animacao === "parado");

// camada com máscara: só o tronco (e filhos) segue «andar»; a perna fica em «parado»
const c = novo().tocar("parado", { fade: 0 });
c.camada("andar", { ossos: ["tronco"], peso: 1 });
c._avancar(0);
ver("a perna (fora da máscara) fica parada", perto(rotX(c, perna), 0, 0.5));
const bracos = osso("braco_e");
ver("o braço (filho do tronco) segue a camada", Math.abs(rotX(c, bracos)) > 20);
ver(
  "a máscara inclui os filhos do tronco",
  c._camada.mascara[bracos] === 1 && c._camada.mascara[perna] === 0,
);
erro = false;
try {
  novo().camada("andar", { ossos: ["osso_que_nao_existe"] });
} catch (e) {
  erro = /nenhum dos ossos/.test(e.message);
}
ver("camada com ossos que não existem dá erro claro", erro);
c.camada(null);
c._avancar(0);
ver("camada(null) tira a camada", c._camada === null && perto(rotX(c, bracos), 0, 0.5));

// passagem entre animações: a que era de uma só vez fica no fim, a que era em ciclo continua
const u = novo().tocar("andar", { ciclo: false, fade: 0 });
for (let i = 0; i < 200; i++) u._avancar(1 / 60);
const noFim = rotX(u, perna);
ver("de uma só vez: acaba", u.acabou && perto(u.tempo, gltf.animacoes.andar.duracao));
u.tocar("parado", { fade: 0.5 });
u._avancar(0.001);
ver(
  "a passagem parte da pose final, sem recomeçar",
  perto(rotX(u, perna), noFim, 1) && perto(u.leitor.anterior.tempo, gltf.animacoes.andar.duracao),
);
const w = novo().tocar("andar", { fade: 0, velocidade: 2 });
w._avancar(0.05);
w.tocar("parado", { fade: 0.5 });
w._avancar(0.05);
ver(
  "a animação de onde se vem mantém a velocidade",
  perto(w.leitor.anterior.tempo, 0.2 % gltf.animacoes.andar.duracao),
);

// passagens: sair de uma mistura e interromper outra passagem não dão saltos
const suave = (nome, preparar, trocar) => {
  const heroi = novo();
  preparar(heroi);
  const antes = rotX(heroi, perna);
  trocar(heroi);
  heroi._avancar(0.0005);
  ver(nome, perto(rotX(heroi, perna), antes, 0.6));
};
suave(
  "de uma mistura para uma animação",
  (heroi) => heroi.misturar({ andar: 1 }, { fade: 0 })._avancar(0.001),
  (heroi) => heroi.tocar("parado", { fade: 0.5 }),
);
suave(
  "trocar a meio de outra passagem",
  (heroi) => {
    heroi.tocar("andar", { fade: 0 })._avancar(0.001);
    heroi.tocar("parado", { fade: 0.4 })._avancar(0.2);
  },
  (heroi) => heroi.tocar("andar", { fade: 0.4 }),
);
const lento = novo().tocar("andar", { fade: 0 });
lento._avancar(0.01);
lento.tocar("parado", { fade: 0.2, velocidade: 0 });
lento._avancar(0.3);
ver("com velocidade 0 a passagem também acaba", lento.leitor.anterior === null);

// várias camadas, que entram e saem devagar
const cc = novo().tocar("parado", { fade: 0 });
cc.camada("andar", { ossos: ["braco_e"], qual: "esquerdo", fade: 0.2 });
cc.camada("andar", { ossos: ["perna_e"], qual: "perna" });
cc._avancar(0.1);
ver("uma camada entra devagar", perto(cc.camadas.get("esquerdo").peso, 0.5));
ver("e outra ao mesmo tempo, logo", cc.camadas.get("perna").peso === 1 && rotX(cc, perna) > 10);
cc.camada(null, { qual: "esquerdo", fade: 0.1 });
cc._avancar(0.02);
ver("sai devagar", cc.camadas.get("esquerdo").peso > 0.2);
cc._avancar(0.2);
ver("e desaparece", !cc.camadas.has("esquerdo") && cc.camadas.has("perna"));
cc.camada({ andar: 1, parado: 1 }, { qual: "perna" });
cc._avancar(0);
ver("uma camada também mistura", cc.camadas.get("perna").leitor.mistura.nomes.length === 2);

// um ponto preso a um osso
const pt = novo().pos(3, 0, -2);
const no = perna;
const mundoOsso = pt.ponto("perna_e");
ver(
  "ponto: a origem do osso soma a posição do modelo",
  perto(mundoOsso[0], pt._mundo[no * 16 + 12] + 3) &&
    perto(mundoOsso[2], pt._mundo[no * 16 + 14] - 2),
);
const parado = pt.ponto("perna_e", [0.1, 0.2, 0.3], { repouso: true });
ver(
  "ponto em repouso: na pose de repouso fica onde se deu",
  perto(parado[0], 3.1) && perto(parado[1], 0.2) && perto(parado[2], -1.7),
);
erro = false;
try {
  pt.ponto("nada");
} catch (e) {
  erro = /não existe/.test(e.message);
}
ver("ponto num osso que não existe dá erro claro", erro);

// dobrar um osso por cima da animação
const db = novo();
const antesB = db.ponto("braco_e").slice();
const antesT = db.ponto("tronco").slice();
const antesP = db.ponto("perna_e").slice();
db.dobrar("tronco", [0, Math.PI / 2, 0]);
const depoisB = db.ponto("braco_e").slice();
const dt0 = [antesB[0] - antesT[0], antesB[2] - antesT[2]];
const dt1 = [depoisB[0] - antesT[0], depoisB[2] - antesT[2]];
ver(
  "dobrar: o osso não sai do sítio",
  db.ponto("tronco").every((v, i) => perto(v, antesT[i])),
);
ver(
  "dobrar: os filhos rodam com ele (90 graus à volta de Y)",
  perto(dt1[0], dt0[1]) && perto(dt1[1], -dt0[0]),
);
ver(
  "dobrar: o resto fica igual",
  db.ponto("perna_e").every((v, i) => perto(v, antesP[i])),
);
db.dobrar("tronco", null);
ver(
  "dobrar(null) tira a dobra",
  db._dobras === null && db.ponto("braco_e").every((v, i) => perto(v, antesB[i])),
);

console.log(`${bem} passaram, ${mal} falharam`);
process.exitCode = mal ? 1 : 0;
