// Testes das funcionalidades médias da lista Godot (Lote 1):
// lerObj (.obj direto), convexoDe (Quickhull 3D), ObstaculoNav (desvio dinâmico),
// e render.cinema.movimento (motion blur) + render.cinema.sombraContacto (contact shadows) no WebGL2 real.
//   node Oficina/testes/testar-godot-medio-1.mjs -
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { lerObj } from "../motores/GameEngine/motor/r3d/obj.js";
import { convexoDe } from "../motores/GameEngine/motor/cena/convexo.js";
import { ObstaculoNav } from "../motores/GameEngine/motor/cena/obstaculo-nav.js";
import { Andador } from "../motores/GameEngine/motor/cena/andar.js";
import { Arvore } from "../motores/GameEngine/motor/nos/arvore.js";
import { caixa } from "../motores/GameEngine/motor/r3d/malhas.js";

// 1) lerObj (.obj direto)
function testarObj() {
  console.log("\nlerObj (.obj direto)");
  const txt = `
# cubo de teste com quad e índice negativo
o Cubo
usemtl Pedra
v -1 -1 -1
v  1 -1 -1
v  1  1 -1
v -1  1 -1
v -1 -1  1
v  1 -1  1
v  1  1  1
v -1  1  1
vt 0 0
vt 1 0
vt 1 1
vt 0 1
f 1/1 2/2 3/3 4/4
f -4/1 -3/2 -2/3 -1/4
`;
  const m = lerObj(txt);
  verifica("triangula quads em 4 triângulos (12 índices)", m.indices.length === 12, m.indices.length);
  verifica("suporta índices negativos e UVs", m.posicao.length === 24 && m.uv.length === 16, {
    pos: m.posicao.length,
    uv: m.uv.length,
  });
  let normaisOk = true;
  for (let i = 0; i < m.normal.length; i += 3) {
    const l = Math.hypot(m.normal[i], m.normal[i + 1], m.normal[i + 2]);
    if (Math.abs(l - 1) > 0.01) normaisOk = false;
  }
  verifica("calcula normais unitárias quando faltam vn", normaisOk);
  verifica("preserva grupo e nome do material", m.grupos.length === 1 && m.grupos[0].nome === "Cubo" && m.grupos[0].material === "Pedra", m.grupos);
}

// 2) convexoDe (Quickhull 3D)
function testarConvexo() {
  console.log("\nconvexoDe (Quickhull 3D)");
  const geo = caixa(2, 4, 6);
  const casco = convexoDe(geo);
  verifica("caixa produz 8 vértices e 12 faces convexas", casco.vertices.length === 8 && casco.faces.length === 12, {
    v: casco.vertices.length,
    f: casco.faces.length,
  });
  verifica("centro e caixa envolvente corretos", casco.min[0] === -1 && casco.max[1] === 2 && casco.max[2] === 3, casco);

  // Ponto interior não deve aumentar o casco
  const comInterior = {
    posicao: new Float32Array([...geo.posicao, 0, 0, 0, 0.2, 0.3, -0.4]),
  };
  const casco2 = convexoDe(comInterior);
  verifica("pontos interiores são descartados do casco", casco2.vertices.length === 8, casco2.vertices.length);

  // Degenerado (coplanar) usa fallback de caixa
  const plano = { posicao: new Float32Array([0, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1]) };
  const cascoP = convexoDe(plano);
  verifica("malha coplanar cai no fallback sem erro", cascoP.vertices.length === 8 && cascoP.faces.length === 12, cascoP);
}

// 3) ObstaculoNav + Andador._desviar
function testarObstaculoNav() {
  console.log("\nObstaculoNav (desvio dinâmico)");
  const arv = new Arvore();
  const ob = new ObstaculoNav("Pilar", { raio: 1.0, altura: 2.0, ligado: true });
  ob.pos = [0, 0, -2.2];
  arv.raiz.juntar(ob);
  ob.construir();

  const eu = {
    arvore: arv,
    jogo: { fisica: { raio: () => null } },
    velocidade: 4,
    corrida: 1,
    aAndarA: [0, 0],
    _andador: null,
  };
  const and = new Andador(eu);
  const dirSem = and._desviar(null, [0, 0, 0], { raio: 0.4, altura: 1.8 }, [0, -1], 1);
  verifica("desvia lateralmente de um ObstaculoNav à frente", Math.abs(dirSem[0]) > 0.15, dirSem);

  ob.ligado = false;
  const dirDesl = and._desviar(null, [0, 0, 0], { raio: 0.4, altura: 1.8 }, [0, -1], 1);
  verifica("com obstáculo desligado segue em frente", Math.abs(dirDesl[0]) < 0.01 && dirDesl[1] < -0.99, dirDesl);
}

// 4) WebGL2 Chrome: cinema.movimento + cinema.sombraContacto
escreverCenas({
  cinema: [
    criarNo("Ambiente", "Ar", { qualidade: "ultra", halo: 0, vinheta: 0 }),
    criarNo("Sol", "Sol", { rot: [-45, 35, 0], intensidade: 2 }),
    criarNo("Camara", "Camara", { pos: [0, 1.5, 5], alvo: [0, 0.5, 0] }),
    criarNo("Malha", "Chao", { tamanho: [12, 0.2, 12], pos: [0, -0.1, 0], cor: "#7a8570" }),
    criarNo("Malha", "Cubo", { tamanho: [1, 1, 1], pos: [0, 0.5, 0], cor: "#d45544" }),
    criarNo("ObstaculoNav", "Obs", { pos: [2, 0, 0], raio: 0.7 }),
  ],
});

async function testarWebGL2Cinema() {
  const pagina = await abrirCena("cinema");
  const ok = await pagina.avaliar(`(async () => {
    render.cinema.sombraContacto = 0.85;
    render.cinema.movimento = 0.6;
    await quadros(3);
    render.camara.pos = [1.5, 1.6, 4.5];
    await quadros(3);
    render.camara.pos = [0, 1.5, 5];
    await quadros(3);
    return {
      temReproj: !!render._vpAnterior,
      obsRegistado: __arvore._grupos.get("_obstaculosNav")?.size === 1,
    };
  })()`);
  verifica("sombraContacto e movimento compilam e correm em WebGL2", ok.temReproj, ok);
  verifica("ObstaculoNav registado na árvore real", ok.obsRegistado, ok);
  semErros(pagina, "cinema (sombraContacto + movimento + ObstaculoNav)");
  await pagina.fechar();
}

testarObj();
testarConvexo();
testarObstaculoNav();
await correrPartes({ webgl2: testarWebGL2Cinema });
