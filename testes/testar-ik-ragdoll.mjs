// Os ossos por cima da animação: pés no chão, mão que agarra, cabeça que olha, e o corpo que cai com a física.
//   node testes/testar-ik-ragdoll.mjs [pasta para as fotos, ou -] [uma só parte]
import {
  ANDAR,
  CENARIO,
  Esqueleto,
  abrirSemJanela,
  angulo,
  bloco,
  boneco,
  distancia,
  nasDuas,
  porFisica,
} from "./boneco-de-prova.mjs";
import {
  abrirCena,
  correrPartes,
  criarNo,
  escreverCenas,
  fotografar,
  pausa,
  semErros,
  verifica,
} from "./jogo-de-prova.mjs";
import { guiaDosTipos } from "../programa/nucleo/cenas.mjs";
import { rodarVetor } from "../motores/GameEngine/motor/core/vetores.js";
import { dobraDoMembro } from "../motores/GameEngine/motor/r3d/ik.js";
import { lugarDe } from "../motores/GameEngine/motor/r3d/ossos.js";

const pes = criarNo("PesNoChao", "Pes");
/** Uma escada: os pés pisam os degraus, e o corpo sobe por uma rampa que não se vê. */
const DEGRAUS = [1, 2, 3, 4, 5].map((qual) => {
  const degrau = bloco(
    `Degrau${qual}`,
    [6, qual * 0.09, 1.9 + qual * 0.36],
    [2, qual * 0.18, 0.36],
  );
  degrau.props.camada = "degraus";
  return degrau;
});
const RAMPA = criarNo("CorpoFixo", "Rampa", {
  pos: [6, 0.4, 2.985],
  rot: [-26.57, 0, 0],
  tamanho: [2, 0.1, 2.3],
  camada: "rampas",
});
const PATAMAR = bloco("Patamar", [6, 0.45, 5.3], [2, 0.9, 3]);
const pesDaEscada = criarNo("PesNoChao", "Pes", { naoPisa: "rampas" });
const naEscada = {
  pos: [6.1, 0.05, 0.6],
  modelo: { andaPelaAnimacao: "pes" },
  props: { atravessa: "degraus" },
};
const bola = (nome, pos) =>
  criarNo("Malha", nome, { pos, forma: "bola", escala: [0.1, 0.1, 0.1], cor: "#ffd000" });

escreverCenas({
  pes: [
    ...CENARIO,
    bloco("Rampa", [-2.6, 0.25, 0], [1.6, 0.4, 3], [25, 0, 0]),
    bloco("DeLado", [-0.9, 0.1, 0], [1.4, 0.6, 3], [0, 0, 18]),
    bloco("Degrau", [0.95, 0.12, 0], [0.36, 0.24, 2]),
    boneco("NaRampa", { pos: [-2.6, 1.2, 0.02], rot: [0, 60, 0] }, [pes]),
    boneco("DeTraves", { pos: [-0.9, 1, 0.02] }, [pes]),
    boneco("NoDegrau", { pos: [0.7, 0.6, 0.02] }, [pes]),
    boneco("NoLiso", { pos: [2.4, 0.05, 0.02] }, [pes]),
  ],
  escada: [...CENARIO, ...DEGRAUS, RAMPA, PATAMAR, boneco("Sobe", naEscada, [pesDaEscada])],
  mao: [
    ...CENARIO,
    bola("Perto", [-1.7, 1.2, 0.35]),
    bola("Longe", [-1.7, 1.2, 4]),
    boneco("Agarra", { pos: [-2, 0.02, 0] }, [
      criarNo("MaoAgarra", "Mao", { mao: "esquerda", alvo: "../../../Perto" }),
    ]),
  ],
  olhar: [
    ...CENARIO,
    bola("Alvo", [1.2, 1.8, 1]),
    boneco("Olha", { pos: [0, 0.02, 0.1] }, [
      criarNo("OlharPara", "Olhar", { alvo: "../../../Alvo" }),
    ]),
  ],
  queda: [
    ...CENARIO,
    bloco("Caixa", [4.6, 0.25, 0], [1, 0.5, 1.5]),
    boneco("Mole", { pos: [-3, 0.02, 0.1] }, [criarNo("Ragdoll", "Ragdoll")]),
    boneco("Empurrado", { pos: [0, 0.02, 0.1], rot: [0, 90, 0] }, [criarNo("Ragdoll", "Ragdoll")]),
    boneco("NaCaixa", { pos: [3.4, 0.02, 0.1], rot: [0, 90, 0], modelo: { animacao: ANDAR } }, [
      criarNo("Ragdoll", "Ragdoll"),
    ]),
  ],
  morte: [
    ...CENARIO,
    boneco("Heroi", { pos: [-3, 0.02, 0.1] }, [criarNo("Ragdoll", "Ragdoll")]),
    {
      ...boneco("Mau", { pos: [1, 0.02, 0.1], props: { desaparece: 0 } }, [
        criarNo("Ragdoll", "Ragdoll"),
      ]),
      tipo: "Inimigo",
    },
  ],
  desligado: [
    ...CENARIO,
    boneco("Sem", { pos: [-1, 0.02, 0.1] }),
    boneco("Com", { pos: [1, 0.02, 0.1] }, [
      criarNo("PesNoChao", "Pes", { ligado: false }),
      criarNo("MaoAgarra", "Mao"),
      criarNo("OlharPara", "Olhar"),
      criarNo("Ragdoll", "Ragdoll"),
    ]),
  ],
});

// ---------- pés ----------

/**
 * A que distância do chão está a sola, em metros, medida no tornozelo e na direção da rampa.
 * @param {object} jogo
 * @param {Esqueleto} esqueleto
 * @param {number} osso
 */
function solaAoChao(jogo, esqueleto, osso) {
  const [x, y, z] = esqueleto.lugar(osso);
  const dono = esqueleto.no.pai.corpo;
  const toque = jogo.jogo.fisica.raio([x, y + 0.3, z], [0, -1, 0], 2, dono);
  const alturaDoPe = lugarDe(esqueleto.ossos.repouso, osso)[1];
  return (toque.distancia - 0.3) * toque.normal[1] - alturaDoPe;
}

/** @param {Esqueleto} esqueleto @returns {number[]} Quanto cada joelho sai para a frente da perna, em metros. */
function joelhosParaAFrente({ corpo, no }) {
  const mundo = no.modelo._mundo;
  return [corpo.esquerda, corpo.direita].map(({ coxa, canela, pe }) => {
    const [anca, joelho, tornozelo] = [coxa, canela, pe].map((osso) => lugarDe(mundo, osso));
    const quanto = (joelho[1] - anca[1]) / (tornozelo[1] - anca[1]);
    return joelho[2] - (anca[2] + (tornozelo[2] - anca[2]) * quanto);
  });
}

/** @param {string} qual */
async function provarPes(qual) {
  const jogo = await abrirSemJanela("pes", qual);
  jogo.avancar(150);
  const nomes = ["NaRampa", "DeTraves", "NoDegrau", "NoLiso"];
  const medir = () =>
    nomes.map((nome) => {
      const esqueleto = new Esqueleto(jogo.obter(nome).obter("Jay"));
      const { esquerda, direita } = esqueleto.corpo;
      return [esquerda.pe, direita.pe].map((pe) => solaAoChao(jogo, esqueleto, pe));
    });
  const com = medir();
  // a animação já tem o tornozelo um pouco acima do repouso: conta o que muda em relação ao chão liso
  const doLiso = Math.max(...com[3]);
  const pior = Math.max(...com.flat().map((altura) => Math.abs(altura - doLiso)));
  verifica(
    `${qual}: os oito pés estão no chão (o pior a ${(pior * 100).toFixed(1)} cm)`,
    pior < 0.015,
    com,
  );
  for (const nome of nomes) {
    const esqueleto = new Esqueleto(jogo.obter(nome).obter("Jay"));
    const joelhos = joelhosParaAFrente(esqueleto);
    verifica(
      `${qual}: ${nome}, joelhos para a frente`,
      joelhos.every((sai) => sai > -0.005),
      joelhos,
    );
    verifica(`${qual}: ${nome}, nada estica`, esqueleto.esticou() < 0.001, esqueleto.esticou());
  }
  for (const nome of nomes) jogo.obter(`${nome}/Jay/Pes`).definir("ligado", false);
  jogo.avancar(60);
  const sem = medir();
  const levantado = Math.max(...sem.flat().map(Math.abs));
  verifica(`${qual}: desligado, os pés voltam a ficar no ar`, levantado > 0.08, sem);
  jogo.fechar();
}

/** @param {string} qual */
async function provarEscada(qual) {
  const jogo = await abrirSemJanela("escada", qual);
  jogo.avancar(60);
  const quem = jogo.obter("Sobe");
  const esqueleto = new Esqueleto(quem.obter("Jay"));
  quem.querer = [0, 1];
  let maiorSalto = 0;
  let maisFundo = 0;
  let maisDobrado = 0;
  let antes = esqueleto.lugar(esqueleto.corpo.anca)[1];
  for (let passo = 0; passo < 300; passo++) {
    jogo.avancar(1);
    const anca = esqueleto.lugar(esqueleto.corpo.anca)[1];
    maiorSalto = Math.max(maiorSalto, Math.abs(anca - antes));
    antes = anca;
    for (const { coxa, canela, pe } of [esqueleto.corpo.esquerda, esqueleto.corpo.direita]) {
      maisFundo = Math.min(maisFundo, solaAoChao(jogo, esqueleto, pe));
      const membro = { cima: coxa, meio: canela, ponta: pe };
      maisDobrado = Math.max(maisDobrado, dobraDoMembro(esqueleto.no.modelo._mundo, membro));
    }
  }
  const subiu = quem.mundo[1];
  verifica(`${qual}: sobe a escada (${subiu.toFixed(2)} m)`, subiu > 0.6, quem.mundo);
  const salto = (maiorSalto * 100).toFixed(1);
  verifica(`${qual}: a anca não dá saltos (${salto} cm por passo)`, maiorSalto < 0.045, maiorSalto);
  verifica(`${qual}: os joelhos não passam dos 140°`, maisDobrado < 140, maisDobrado);
  verifica(`${qual}: os pés quase não entram nos degraus`, maisFundo > -0.13, maisFundo);
  jogo.fechar();
}

// ---------- mão e cabeça ----------

/** @param {string} qual */
async function provarMao(qual) {
  const jogo = await abrirSemJanela("mao", qual);
  const mao = jogo.obter("Agarra/Jay/Mao");
  const esqueleto = new Esqueleto(jogo.obter("Agarra/Jay"));
  jogo.avancar(90);
  const falta = distancia(mao.palma, jogo.obter("Perto").mundo);
  verifica(
    `${qual}: a palma chega ao alvo (a ${(falta * 1000).toFixed(1)} mm)`,
    falta < 0.01,
    falta,
  );
  verifica(`${qual}: o braço não estica`, esqueleto.esticou() < 0.001, esqueleto.esticou());
  mao.agarrar([-1.9, 1.5, 0.35]);
  const antes = mao.palma;
  jogo.avancar(1);
  const saltou = distancia(antes, mao.palma);
  verifica(`${qual}: outro alvo, e a mão vai sem saltar`, saltou < 0.08 && saltou > 0.001, saltou);
  jogo.avancar(90);
  const chegou = distancia(mao.palma, [-1.9, 1.5, 0.35]);
  verifica(`${qual}: agarra um ponto dado por um guião`, chegou < 0.01, chegou);
  mao.agarrar(jogo.obter("Longe"));
  jogo.avancar(120);
  verifica(`${qual}: não se estica para o que não alcança`, mao._alcanca < 0.02, mao._alcanca);
  mao.largar();
  jogo.avancar(60);
  const { _ajustes: ajustes } = jogo.obter("Agarra/Jay").modelo;
  verifica(`${qual}: largou, e já não gasta nada`, ajustes.length === 0, ajustes.length);
  jogo.fechar();
}

/**
 * Para onde olha a cara e onde está o alvo, em graus de diferença. A personagem está virada para +Z.
 * @param {object} no
 * @param {number[]} alvo
 */
function desvioDoOlhar(no, alvo) {
  const esqueleto = new Esqueleto(no.pai);
  const { cabeca } = esqueleto.corpo;
  const [x, y, z] = esqueleto.lugar(cabeca);
  const olha = rodarVetor(no._rodou(no.pai.modelo._mundo, cabeca), [0, 0, 1]);
  return angulo(olha, [alvo[0] - x, alvo[1] - y, alvo[2] - z]);
}

/** @param {string} qual */
async function provarOlhar(qual) {
  const jogo = await abrirSemJanela("olhar", qual);
  const olhar = jogo.obter("Olha/Jay/Olhar");
  const alvo = jogo.obter("Alvo");
  jogo.avancar(120);
  const desvio = desvioDoOlhar(olhar, alvo.mundo);
  verifica(`${qual}: a cabeça aponta para o alvo (a ${desvio.toFixed(1)}°)`, desvio < 2, desvio);
  olhar.olhar([3, 1.9, 0.3]);
  let maisRapido = 0;
  let antes = olhar._angulos;
  for (let passo = 0; passo < 90; passo++) {
    jogo.avancar(1);
    const agora = olhar._angulos;
    maisRapido = Math.max(maisRapido, Math.hypot(agora[0] - antes[0], agora[1] - antes[1]) * 60);
    antes = agora;
  }
  const virou = (olhar._angulos[0] * 180) / Math.PI;
  verifica(`${qual}: não passa dos 70° (${virou.toFixed(1)}°)`, virou > 60 && virou < 70.1, virou);
  const rapidez = (maisRapido * 180) / Math.PI;
  verifica(`${qual}: não vira mais depressa do que pode`, rapidez < 261, rapidez);
  olhar.olhar([0, 1.5, -5]);
  jogo.avancar(120);
  const atras = (Math.abs(olhar._angulos[0]) * 180) / Math.PI;
  verifica(`${qual}: não segue o que está nas costas (${atras.toFixed(1)}°)`, atras < 25, atras);
  olhar.desviar();
  jogo.avancar(60);
  verifica(`${qual}: desviou, e já não gasta nada`, olhar.pai.modelo._ajustes.length === 0);
  jogo.fechar();
}

// ---------- queda ----------

/** Os ângulos dos joelhos e dos cotovelos, em graus. @param {Esqueleto} esqueleto */
function dobras({ corpo, no }) {
  const mundo = no.modelo._mundo;
  return [corpo.esquerda, corpo.direita].flatMap((lado) => [
    dobraDoMembro(mundo, { cima: lado.coxa, meio: lado.canela, ponta: lado.pe }),
    dobraDoMembro(mundo, { cima: lado.braco, meio: lado.antebraco, ponta: lado.mao }),
  ]);
}

/** @param {string} qual @param {object} jogo @param {string} nome @param {object} empurrao */
function seguirQueda(qual, jogo, nome, empurrao) {
  const quem = jogo.obter(nome);
  const ragdoll = quem.obter("Jay/Ragdoll");
  const esqueleto = new Esqueleto(quem.obter("Jay"));
  const cabeca = esqueleto.corpo.cabeca;
  let assentou = -1;
  ragdoll.sinal("assentou").ligar(() => (assentou = ragdoll._desde));
  const antes = esqueleto.lugar(cabeca);
  const comecou = ragdoll.cair(empurrao);
  jogo.avancar(1);
  const salto = distancia(antes, esqueleto.lugar(cabeca));
  verifica(`${qual}, ${nome}: cai da pose em que está, sem saltar`, comecou && salto < 0.15, salto);
  const visto = { rapido: 0, baixo: 9, esticou: 0, dobrou: 0 };
  for (let passo = 0; passo < 480 && assentou < 0; passo++) {
    jogo.avancar(1);
    for (const { corpo } of ragdoll.pecas) {
      const { y, vx, vy, vz } = corpo.estado();
      visto.rapido = Math.max(visto.rapido, Math.hypot(vx, vy, vz));
      visto.baixo = Math.min(visto.baixo, y);
    }
    visto.esticou = Math.max(visto.esticou, esqueleto.esticou());
    visto.dobrou = Math.max(visto.dobrou, ...dobras(esqueleto));
  }
  const quando = assentou.toFixed(1);
  verifica(
    `${qual}, ${nome}: assenta e fica quieto (aos ${quando} s)`,
    assentou > 0.5 && assentou < 7,
    assentou,
  );
  verifica(`${qual}, ${nome}: não explode`, visto.rapido < 13, visto);
  verifica(`${qual}, ${nome}: não atravessa o chão`, visto.baixo > -0.02, visto);
  verifica(
    `${qual}, ${nome}: nada se solta (${(visto.esticou * 100).toFixed(1)} cm)`,
    visto.esticou < 0.06,
    visto,
  );
  verifica(`${qual}, ${nome}: joelhos e cotovelos no limite`, visto.dobrou < 142, visto);
  const altura = esqueleto.lugar(cabeca)[1];
  verifica(
    `${qual}, ${nome}: ficou deitado (cabeça a ${altura.toFixed(2)} m)`,
    altura < 0.9,
    altura,
  );
  verifica(
    `${qual}, ${nome}: os corpos saíram da física`,
    ragdoll.caido && ragdoll.pecas.length === 0,
  );
  return { quem, ragdoll, esqueleto };
}

/** @param {string} qual */
async function provarQueda(qual) {
  const jogo = await abrirSemJanela("queda", qual);
  jogo.avancar(60);
  seguirQueda(qual, jogo, "Mole", {});
  seguirQueda(qual, jogo, "NaCaixa", { empurrao: [5, 2, 0] });
  const { quem, ragdoll, esqueleto } = seguirQueda(qual, jogo, "Empurrado", {
    empurrao: [4, 1, 0],
  });
  const andou = quem.mundo[0];
  verifica(`${qual}: foi para onde o empurraram, e a personagem com ele`, andou > 0.4, quem.mundo);
  const cabeca = esqueleto.corpo.cabeca;
  const quieta = esqueleto.lugar(cabeca);
  jogo.avancar(60);
  const mexeu = distancia(quieta, esqueleto.lugar(cabeca));
  verifica(`${qual}: caído, não treme (${(mexeu * 1000).toFixed(2)} mm)`, mexeu < 1e-3, mexeu);
  ragdoll.cair({ empurrao: [0, 3, 0], osso: "cabeca" });
  jogo.avancar(12);
  const levou = distancia(quieta, esqueleto.lugar(cabeca));
  verifica(`${qual}: outro empurrão acorda-o`, levou > 0.1, levou);
  ragdoll.levantar({ segundos: 0.6 });
  let maiorPasso = 0;
  let antes = esqueleto.lugar(cabeca);
  for (let passo = 0; passo < 60; passo++) {
    jogo.avancar(1);
    maiorPasso = Math.max(maiorPasso, distancia(antes, esqueleto.lugar(cabeca)));
    antes = esqueleto.lugar(cabeca);
  }
  const altura = esqueleto.lugar(cabeca)[1];
  verifica(
    `${qual}: levanta-se (cabeça a ${altura.toFixed(2)} m)`,
    altura > 1.3 && !ragdoll.caido,
    altura,
  );
  verifica(`${qual}: sem dar um salto`, maiorPasso < 0.12, maiorPasso);
  verifica(
    `${qual}: de pé, o modelo já não gasta nada`,
    quem.obter("Jay").modelo._ajustes.length === 0,
  );
  quem.querer = [1, 0];
  const deOnde = quem.mundo[0];
  jogo.avancar(30);
  verifica(`${qual}: e volta a andar`, quem.mundo[0] - deOnde > 1, quem.mundo[0] - deOnde);
  jogo.fechar();
}

/** @param {string} qual */
async function provarMorte(qual) {
  const jogo = await abrirSemJanela("morte", qual);
  jogo.avancar(30);
  const heroi = jogo.obter("Heroi");
  const mau = jogo.obter("Mau");
  heroi.levar(1000, { de: mau, empurrao: 5 });
  mau.levar(1000, { de: heroi, empurrao: 5 });
  jogo.avancar(200);
  const [doHeroi, doMau] = [heroi, mau].map((quem) => quem.obter("Jay/Ragdoll"));
  verifica(`${qual}: ao morrer, caem os dois`, doHeroi.caido && doMau.caido);
  const foram = [heroi.mundo[0], mau.mundo[0]];
  verifica(
    `${qual}: cada um para longe de quem lhe bateu`,
    foram[0] < -3.3 && foram[1] > 1.3,
    foram,
  );
  heroi.reviver();
  jogo.avancar(30);
  const { corpo, mundo } = heroi;
  const dePe = !doHeroi.caido && !heroi.suspenso && !!corpo && distancia(mundo, [-3, 0, 0.1]) < 0.1;
  verifica(`${qual}: ao reviver, volta a ficar de pé onde começou`, dePe, mundo);
  jogo.fechar();
}

// ---------- o resto ----------

async function provarDesligado() {
  const jogo = await abrirSemJanela("desligado", "jogo");
  jogo.avancar(90);
  const [sem, com] = ["Sem", "Com"].map((nome) => jogo.obter(nome).obter("Jay").modelo);
  const iguais = sem._mundo.every((valor, qual) => valor === com._mundo[qual]);
  verifica("sem nada ligado, a pose é a mesma, bit a bit", iguais);
  verifica("e não há nada a correr em cada fotograma", com._ajustes.length === 0, com._ajustes);
  jogo.fechar();
}

/** O que a IA lê com oficina_tipos. */
function provarTipos() {
  const novos = {
    PesNoChao: "pernas",
    MaoAgarra: "desvio",
    OlharPara: "levantar",
    Ragdoll: "aoMorrer",
  };
  for (const [nome, propriedade] of Object.entries(novos)) {
    const guia = guiaDosTipos(nome);
    verifica(`a IA encontra o nó ${nome} e o que ele tem`, guia.includes(propriedade), guia);
  }
}

/** @param {object} pagina @param {number} passos */
const avancar = async (pagina, passos) => {
  await pagina.avaliar(`void __arvore.jogo.relogio.avancar(${passos})`);
  await pausa(300 + passos * 10);
};

/** Parado no depurador nada mexe; e um passo de cada vez, cai como sem ele. @param {string} qual */
async function provarDepurador(qual) {
  await porFisica(qual);
  const pagina = await abrirCena("queda");
  const lerPose = () =>
    pagina.avaliar(
      `JSON.stringify([...no("Mole").obter("Jay").modelo._mundo].map((valor) => +valor.toFixed(5)))`,
    );
  await pagina.avaliar(`void __arvore.jogo.relogio.parar()`);
  await pagina.avaliar(`void no("Mole/Jay/Ragdoll").cair({ empurrao: [0, 1, 3] })`);
  await avancar(pagina, 10);
  const antes = await lerPose();
  await pausa(400);
  verifica(`${qual}: parado, os ossos não mexem`, antes === (await lerPose()));
  await avancar(pagina, 1);
  verifica(`${qual}: um passo, e mexem`, antes !== (await lerPose()));
  await avancar(pagina, 60);
  await fotografar(pagina, `queda-${qual}`);
  semErros(pagina, `queda, ${qual}`);
}

/** As cenas abertas no browser, para as fotografias e para a consola. */
async function provarNaJanela() {
  await porFisica("jogo");
  for (const nome of ["pes", "mao", "olhar"]) {
    const pagina = await abrirCena(nome);
    await pausa(1200);
    await fotografar(pagina, nome);
    semErros(pagina, nome);
  }
}

await correrPartes({
  pes: nasDuas(provarPes),
  escada: nasDuas(provarEscada),
  mao: nasDuas(provarMao),
  olhar: nasDuas(provarOlhar),
  queda: nasDuas(provarQueda),
  morte: nasDuas(provarMorte),
  desligado: provarDesligado,
  tipos: provarTipos,
  depurador: nasDuas(provarDepurador),
  janela: provarNaJanela,
});
