// Testa Caminho3D/SeguirCaminho, mesa de mistura de Som, Mixamo e lingua (RTL/plurais/contexto).
//   node testes/testar-goal-lote1.mjs
const { Caminho3D, SeguirCaminho } = await import("../motores/GameEngine/motor/cena/caminho.js");
const { Som } = await import("../motores/GameEngine/motor/core/som.js");
const { Som: SomNo } = await import("../motores/GameEngine/motor/cena/som.js");
const { ehMixamo, mapearMixamo, normalizarEsqueletoMixamo } = await import("../motores/GameEngine/motor/r3d/mixamo.js");
const { lingua, tPlural, tContexto } = await import("../motores/GameEngine/motor/core/lingua.js");
const { MapaDeGrelha } = await import("../motores/GameEngine/motor/cena/grelha3d.js");
const { Raio } = await import("../motores/GameEngine/motor/cena/raio.js");
const { RostoVivo } = await import("../motores/GameEngine/motor/cena/rosto-vivo.js");

let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};

// 1) Caminho3D e SeguirCaminho
{
  const cam = new Caminho3D();
  cam.pontos = "0, 0, 0\n10, 0, 0\n10, 0, 10";
  cam.fechado = false;
  cam.suave = false;
  cam.construir();
  const comp = cam.comprimento(100);
  const meio = cam.amostrar(0.5);
  const perto = cam.pontoMaisProximo([10, 0, 5], 100);
  ve("Caminho3D comprimento e amostragem linear", Math.abs(comp - 20) < 0.2 && Math.abs(meio[0] - 10) < 0.2 && Math.abs(meio[2]) < 0.2, { comp, meio });
  ve("Caminho3D pontoMaisProximo", Math.abs(perto - 0.75) < 0.05, perto);

  const seg = new SeguirCaminho();
  seg.pai = cam;
  seg.progresso = 0;
  seg.velocidade = 10;
  seg.ciclo = false;
  seg.vaiEVolta = false;
  seg.orientar = true;
  seg.ligado = true;
  let chegou = 0;
  seg.sinal("chegou").ligar(() => chegou++);
  seg.construir();
  seg.atualizar(1);
  seg.atualizar(1.5);
  ve("SeguirCaminho move ao longo da curva e emite chegou", seg.progresso === 1 && !seg.ligado && chegou === 1, {
    progresso: seg.progresso,
    ligado: seg.ligado,
    chegou,
  });
}

// 2) Som: barramentos e efeitos Web Audio (com mock de AudioContext)
{
  const no = () => ({
    gain: { value: 1, cancelScheduledValues() {} },
    frequency: { value: 0 },
    Q: { value: 0 },
    delayTime: { value: 0 },
    threshold: { value: 0 },
    ratio: { value: 0 },
    attack: { value: 0 },
    release: { value: 0 },
    type: "",
    connect(x) { return x; },
    disconnect() {},
  });
  globalThis.window = {
    AudioContext: class {
      constructor() {
        this.destination = no();
      }
      createGain() { return no(); }
      createBiquadFilter() { return no(); }
      createDelay() { return no(); }
      createDynamicsCompressor() { return no(); }
      suspend() {}
      resume() {}
    },
  };
  globalThis.document = { hidden: false, documentElement: { lang: "pt", dir: "ltr" }, addEventListener() {} };
  globalThis.addEventListener = () => {};
  const som = new Som();
  const bus = som.criarBarramento("ambiente", { volume: 0.5, pai: "efeitos" });
  const ef1 = som.porEfeito("ambiente", "filtro", { tipo: "lowpass", frequencia: 800 });
  const ef2 = som.porEfeito("ambiente", "eco", { atraso: 0.2, retorno: 0.4, mistura: 0.5 });
  const ef3 = som.porEfeito("ambiente", "compressor", { limiar: -18 });
  som.mudarVolume("ambiente", 0.3);
  const okVol = som.volumeDe("ambiente") === 0.3;
  som.limparEfeitos("ambiente");
  ve("Som cria barramento e efeitos (filtro/eco/compressor)", !!bus && ef1.tipo === "filtro" && ef2.tipo === "eco" && ef3.tipo === "compressor" && okVol);
}

// 3) Mixamo
{
  const gltf = {
    nos: [
      { nome: "mixamorig:Hips" },
      { nome: "mixamorig:LeftArm" },
      { nome: "mixamorig:RightHandIndex1" },
      { nome: "CabecaCustom" },
    ],
  };
  ve("ehMixamo deteta esqueleto Mixamo", ehMixamo(gltf));
  const mudados = normalizarEsqueletoMixamo(gltf);
  ve(
    "normalizarEsqueletoMixamo renomeia ossos corretamente",
    mudados === 3 &&
      gltf.nos[0].nome === "pelvis" &&
      gltf.nos[1].nome === "upperarm_l" &&
      gltf.nos[2].nome === "index_01_r" &&
      mapearMixamo("mixamorig9:Head") === "head",
    { mudados, nomes: gltf.nos.map((n) => n.nome) },
  );
}

// 4) Lingua: RTL, plurais e contexto
{
  lingua.juntar("ar", { "menu::Abrir": "فتح", "{n} moeda": "عملة واحدة", "{n} moedas": "{n} عملات" });
  await lingua.mudar("ar");
  const rtlOk = lingua.direcao === "rtl" && globalThis.document.documentElement.dir === "rtl";
  const ctxOk = tContexto("menu", "Abrir") === "فتح";
  const pl1 = tPlural("{n} moeda", "{n} moedas", 1);
  const pl2 = tPlural("{n} moeda", "{n} moedas", 5);
  await lingua.mudar("pt");
  ve("lingua suporta RTL, tContexto e tPlural", rtlOk && ctxOk && pl1 === "عملة واحدة" && pl2 === "5 عملات", {
    rtlOk,
    ctxOk,
    pl1,
    pl2,
  });
}

// 6) MapaDeGrelha (GridMap)
{
  const g = new MapaDeGrelha();
  g.tamanho = 2;
  g.paleta = '{"bloco":{"forma":"caixa","cor":"#ff0000"}}';
  g.celulas = '{"0,0,0":{"tipo":"bloco"}}';
  g.construir();
  g.porCelula(1, 0, 2, "bloco", 1);
  const ok1 = g.totalDeCelulas === 2 && g.lerCelula(1, 0, 2)?.rot === 1;
  g.tirarCelula(0, 0, 0);
  const ok2 = g.totalDeCelulas === 1 && g.lerCelula(0, 0, 0) === null;
  g.limpar();
  ve("MapaDeGrelha (GridMap) coloca, lê, remove e limpa células", ok1 && ok2 && g.totalDeCelulas === 0, {
    ok1,
    ok2,
    total: g.totalDeCelulas,
  });
}

// 7) Gizmos de editor: riscos() em Som, Caminho3D e Raio
{
  const som = new SomNo();
  som.espacial = true;
  som.perto = 2;
  som.alcance = 10;
  Object.defineProperty(som, "mundo", { value: [0, 0, 0] });
  const rSom = som.riscos();
  const cam = new Caminho3D();
  cam.pontos = "0,0,0\n5,0,0\n5,0,5";
  cam.construir();
  Object.defineProperty(cam, "matriz", { value: Float32Array.from([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]) });
  const rCam = cam.riscos();
  const raio = new Raio();
  raio.direcao = [0, 0, -1];
  raio.comprimento = 5;
  Object.defineProperty(raio, "matriz", { value: Float32Array.from([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]) });
  const rRaio = raio.riscos();
  ve("riscos() gera linhas para Som, Caminho3D e Raio", rSom.length === 48 && rCam.length > 10 && rRaio.length === 1, {
    rSom: rSom.length,
    rCam: rCam.length,
    rRaio: rRaio.length,
  });
}

// 8) RostoVivo (pestanejar + fala)
{
  const valores = {};
  const modelo = {
    formas: ["blink", "mouthOpen"],
    forma(n, p) { valores[n] = p; },
  };
  const r = new RostoVivo();
  r.pai = { modelo };
  r.pestanejar = true;
  r.formaOlhos = "blink";
  r.formaBoca = "mouthOpen";
  r.forcaBoca = 1;
  r.fala = 0.8;
  r.ligado = true;
  r.duracaoPiscar = 0.2;
  r.construir();
  r.piscar();
  r.atualizar(0.1);
  const piscouOk = valores.blink > 0.9;
  const bocaOk = valores.mouthOpen > 0.1;
  r.atualizar(0.15);
  const abriuOk = valores.blink === 0;
  ve("RostoVivo pestaneja e anima a boca", piscouOk && bocaOk && abriuOk, valores);
}

console.log(`\nResultado: ${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
