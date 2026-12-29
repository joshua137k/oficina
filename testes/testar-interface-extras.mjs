// Testa as adições de interface, entrada e editor pedidas na auditoria do Dobre.
//   node testes/testar-interface-extras.mjs
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const obra = mkdtempSync(join(tmpdir(), "oficina-ui-extras-"));
process.env.OFICINA_CASA = join(obra, "casa");
mkdirSync(process.env.OFICINA_CASA);

const { criarServidor } = await import("../programa/nucleo/servidor.mjs");
const { abrir, fechar, pausa } = await import("../programa/nucleo/ver.mjs");
const { escalaDoEcra } = await import("../motores/GameEngine/motor/cena/interface-tema.js");

let passou = 0;
let falhou = 0;
const ve = (nome, ok, extra = "") => {
  ok ? passou++ : falhou++;
  console.log(`${ok ? "  certo" : "FALHOU "}  ${nome}${ok ? "" : "  " + JSON.stringify(extra)}`);
};

// 1) escalaMaxima (Node)
ve(
  "escalaDoEcra limita pela escalaMaxima",
  escalaDoEcra({ ajustar: "altura", desenhado: [1280, 720], escalaMinima: 0.5, escalaMaxima: 1.2 }, 1920, 1440) === 1.2,
);
ve(
  "escalaDoEcra sem limite quando escalaMaxima = 0",
  escalaDoEcra({ ajustar: "altura", desenhado: [1280, 720], escalaMinima: 0.5, escalaMaxima: 0 }, 1920, 1440) === 2,
);

const s = await criarServidor({});
const jogo = join(obra, "jogo");
const post = async (n, d) => {
  const r = await fetch(s.url + "api/" + n, { method: "POST", body: JSON.stringify(d) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.erro);
  return j;
};
const p = await post("criar", { tipo: "jogo", nome: "Extras", pasta: jogo });

// Cena de teste de runtime + recursos (SVG sprite + cena-modelo para Repetidor)
writeFileSync(
  join(jogo, "simbolos.svg"),
  '<svg xmlns="http://www.w3.org/2000/svg"><symbol id="estrela" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></symbol></svg>',
);
writeFileSync(
  join(jogo, "cenas/item.cena.json"),
  JSON.stringify({
    raiz: {
      tipo: "Texto",
      nome: "Linha",
      props: { texto: "Item" },
      filhos: [],
    },
  }),
);
writeFileSync(
  join(jogo, "cenas/extras.cena.json"),
  JSON.stringify({
    raiz: {
      tipo: "Ecra",
      nome: "Extras",
      props: { escalaMaxima: 1.25 },
      filhos: [
        {
          tipo: "Painel",
          nome: "CaixaMargem",
          props: {
            fundo: "cor",
            margem: 20,
            deslizar: true,
            molduraLargura: 2,
            molduraCor: "#ff0000",
            degrade: true,
            corFim: "#0000ff",
            degradeAngulo: 90,
            medida: [240, 120],
          },
          filhos: [
            {
              tipo: "Texto",
              nome: "FilhoPreso",
              props: { texto: "{tecla:cima}", canto: "cima-esquerda", desvio: [0, 0] },
              filhos: [],
            },
            {
              tipo: "Texto",
              nome: "FilhoDir",
              props: { texto: "D", canto: "baixo-direita", desvio: [4, 6] },
              filhos: [],
            },
          ],
        },
        {
          tipo: "Painel",
          nome: "DragOrigem",
          props: { fundo: "cor", arrastavel: true, medida: [40, 40], canto: "esquerda" },
          filhos: [],
        },
        {
          tipo: "Painel",
          nome: "DropAlvo",
          props: { fundo: "cor", aceitaLargar: true, medida: [60, 60], canto: "direita" },
          filhos: [],
        },
        {
          tipo: "Coluna",
          nome: "FaixaBaixoCol",
          props: { canto: "faixa-baixo", medida: [0, 0] },
          filhos: [{ tipo: "Texto", nome: "Rodape", props: { texto: "OK" }, filhos: [] }],
        },
        {
          tipo: "Botao",
          nome: "BtTecla",
          props: { texto: "Usar", aspeto: "normal", tecla: "acao", mostrarTecla: true, canto: "cima-direita" },
          filhos: [],
        },
        {
          tipo: "Barra",
          nome: "Anel",
          props: { forma: "circulo", espessura: 40, contorno: 3, corContorno: "#ffffff", medida: [64, 64] },
          filhos: [],
        },
        {
          tipo: "Imagem",
          nome: "SvgUso",
          props: { ficheiro: "simbolos.svg#estrela", medida: [32, 32] },
          filhos: [],
        },
        {
          tipo: "Deslizar",
          nome: "Sl",
          props: { rotulo: "Som", textoMin: "Baixo", textoMax: "Alto", mostrarValor: false },
          filhos: [],
        },
        {
          tipo: "Cor",
          nome: "Cor1",
          props: { rotulo: "Tinta", valor: "#112233" },
          filhos: [],
        },
        {
          tipo: "Carta",
          nome: "Carta1",
          props: { titulo: "Fogo", subtitulo: "10 dano", destaque: true },
          filhos: [],
        },
        {
          tipo: "Tabela",
          nome: "Tab1",
          props: { colunas: "Nome\nValor", linhas: '[["Espada",10],["Escudo",8]]' },
          filhos: [],
        },
        {
          tipo: "Repetidor",
          nome: "Rep1",
          props: { modelo: "cenas/item.cena.json", dados: '["A","B","C"]' },
          filhos: [],
        },
        {
          tipo: "Seguidor3D",
          nome: "Seg1",
          props: { ponto: [0, 0, -5] },
          filhos: [{ tipo: "Texto", nome: "Marca", props: { texto: "Alvo" }, filhos: [] }],
        },
      ],
    },
  }),
);
writeFileSync(
  join(jogo, "projeto.json"),
  JSON.stringify({ cenaPrincipal: "cenas/extras.cena.json", fisica: "nenhuma" }),
);

// 2) Testar em runtime no browser
const g = await abrir(s.url + `p/${p.id}/index.html`, { largura: 1280, altura: 720, quadros: true });
try {
  await g.ate("!!window.__arvore?.cena && !!window.__arvore.cena.obter('Rep1')", 30000);
  await pausa(400);
  const res = await g.avaliar(`(() => {
    const c = __arvore.cena;
    const input = __arvore.jogo.original.input;
    const filho = c.obter("CaixaMargem/FilhoPreso");
    const filhoDir = c.obter("CaixaMargem/FilhoDir");
    const caixa = c.obter("CaixaMargem");
    const dragOrigem = c.obter("DragOrigem");
    const dropAlvo = c.obter("DropAlvo");
    const faixa = c.obter("FaixaBaixoCol");
    const bt = c.obter("BtTecla");
    const anel = c.obter("Anel");
    const svg = c.obter("SvgUso");
    const sl = c.obter("Sl");
    const tab = c.obter("Tab1");
    const rep = c.obter("Rep1");
    const carta = c.obter("Carta1");
    const cor = c.obter("Cor1");
    const seg = c.obter("Seg1");

    // #10 arrastar, largar e roda
    let arrastouOk = false, largouOk = false, rodouOk = false;
    dragOrigem.sinal("arrastou").ligar(() => { arrastouOk = true; });
    dropAlvo.sinal("largou").ligar((outro) => { largouOk = outro === dragOrigem; });
    dropAlvo.sinal("rodou").ligar((dy) => { rodouOk = dy === 120; });
    const dt = new DataTransfer();
    dragOrigem.el.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }));
    dropAlvo.el.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
    dropAlvo.el.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
    dropAlvo.el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 120 }));

    // #13 escalaUi nas Definições
    const uiEscala = __arvore._interface;
    const zoomAntes = +c._dentro.style.zoom || 1;
    uiEscala._mudar("escalaUi", 1.15);
    const zoomDepois = +c._dentro.style.zoom || 1;
    uiEscala._mudar("escalaUi", 1);

    // teclasMudaram + nomeDe
    let mudou = 0;
    const off = input.teclasMudaram.ligar(() => mudou++);
    const nomeCimaAntes = input.nomeDe("cima");
    input.mudarTecla("acao", "KeyE", "KeyK");
    const kbdDepois = bt.el.querySelector("kbd.ui-tecla")?.textContent;
    input.reporTeclas();
    off();

    return {
      nomeCimaAntes,
      mudou,
      kbdDepois,
      margemVarL: filho.el.style.getPropertyValue("--uc-l"),
      margemVarT: filho.el.style.getPropertyValue("--uc-t"),
      margemDirR: filhoDir.el.style.getPropertyValue("--uc-r"),
      margemDirB: filhoDir.el.style.getPropertyValue("--uc-b"),
      arrastouOk,
      largouOk,
      rodouOk,
      zoomAntes,
      zoomDepois,
      temApiPublica: typeof __arvore.jogo.original.som.contexto === "function" &&
        typeof __arvore.jogo.original.render.lote === "function" &&
        typeof __arvore.jogo.original.render.usar === "function",
      posInlineVazio: filho.el.style.left === "",
      deslizarOverflow: caixa.el.style.overflow,
      moldura: caixa.el.style.border,
      degrade: caixa.el.style.background.includes("linear-gradient"),
      faixaAltura: faixa.el.getBoundingClientRect().height,
      anelFuro: anel.el.style.getPropertyValue("--b-furo"),
      anelBorda: anel.el.style.border,
      svgUse: svg.el.querySelector("svg use")?.getAttribute("href"),
      slExtremos: [...sl.el.querySelectorAll(".ui-deslizador-extremo")].map((e) => e.textContent),
      slSaidaHidden: sl.el.querySelector("output")?.hidden,
      tabLinhas: tab.el.querySelectorAll("tbody tr").length,
      repFilhos: rep._copias.length,
      cartaTitulo: carta.el.querySelector(".uc-carta-titulo")?.textContent,
      corValor: cor.el.querySelector("input[type=color]")?.value,
      segExiste: !!seg.el,
      teclasOpacity: (() => {
        const ui = __arvore._interface;
        ui.teclas();
        const bg = getComputedStyle(document.querySelector('.ui-ecra[data-nome="teclas"]')).backgroundColor;
        ui.fechar();
        return bg;
      })(),
    };
  })()`);

  ve("nomeDe('cima') prefere letra (W) a seta", res.nomeCimaAntes === "W", res.nomeCimaAntes);
  ve("teclasMudaram dispara em mudarTecla e reporTeclas", res.mudou === 2, res.mudou);
  ve("Botao mostrarTecla atualiza com teclasMudaram", res.kbdDepois === "K", res.kbdDepois);
  ve("margem no Painel aplica-se a filho preso a canto (#24)", res.margemVarL === "20px" && res.margemVarT === "20px", [res.margemVarL, res.margemVarT]);
  ve("margem no Painel aplica-se a baixo-direita (#24)", res.margemDirR === "24px" && res.margemDirB === "26px", [res.margemDirR, res.margemDirB]);
  ve("arrastar/largar e roda emitem sinais (#10)", res.arrastouOk && res.largouOk && res.rodouOk, [res.arrastouOk, res.largouOk, res.rodouOk]);
  ve("escalaUi nas Definições escala o Ecra (#13)", Math.abs(res.zoomDepois / res.zoomAntes - 1.15) < 0.02, [res.zoomAntes, res.zoomDepois]);
  ve("APIs públicas som.contexto, render.lote e render.usar existem", res.temApiPublica, res.temApiPublica);
  ve("geometria vai por variáveis CSS, sem left inline (#19)", res.posInlineVazio, res.posInlineVazio);
  ve("Painel deslizar ativa overflow auto (#12)", res.deslizarOverflow === "auto", res.deslizarOverflow);
  ve("Painel moldura e degradê (#18)", res.moldura.includes("2px solid") && res.degrade, [res.moldura, res.degrade]);
  ve("faixa-baixo em Coluna com medida 0 tem altura do conteúdo (#20)", res.faixaAltura > 0, res.faixaAltura);
  ve("Barra circular espessura e contorno (#17)", res.anelFuro === "60%" && res.anelBorda.includes("3px solid"), [res.anelFuro, res.anelBorda]);
  ve("Imagem suporta ficheiro.svg#simbolo (#22)", /simbolos\.svg#estrela$/.test(res.svgUse ?? ""), res.svgUse);
  ve("Deslizar textoMin, textoMax e mostrarValor (#23)", res.slExtremos.join(",") === "Baixo,Alto" && res.slSaidaHidden === true, [res.slExtremos, res.slSaidaHidden]);
  ve("Tabela cria linhas (#21)", res.tabLinhas === 2, res.tabLinhas);
  ve("Repetidor instancia cena-modelo por item (#11)", res.repFilhos === 3, res.repFilhos);
  ve("Carta e Cor existem (#21)", res.cartaTitulo === "Fogo" && res.corValor === "#112233", [res.cartaTitulo, res.corValor]);
  ve("Seguidor3D existe (#8)", res.segExiste, res.segExiste);
  ve("menu Mudar teclas tem fundo opaco (#25)", /0\.96|rgba\(16, 20, 38, 0\.9/.test(res.teclasOpacity), res.teclasOpacity);
} finally {
  await fechar(g);
}

// 2b) Testar cenaDeAbertura (#26) — grava em projeto.json para o index.html a usar a sério
writeFileSync(
  join(jogo, "cenas/abertura.cena.json"),
  JSON.stringify({ raiz: { tipo: "Ecra", nome: "Abertura", props: {}, filhos: [{ tipo: "Texto", nome: "Titulo", props: { texto: "Splash" }, filhos: [] }] } }),
);
writeFileSync(
  join(jogo, "projeto.json"),
  JSON.stringify({ cenaDeAbertura: "cenas/abertura.cena.json", tempoDeAbertura: 0.25, cenaPrincipal: "cenas/extras.cena.json", fisica: "nenhuma" }),
);
const ga = await abrir(s.url + `p/${p.id}/index.html`, { largura: 1280, altura: 720, quadros: true });
try {
  await ga.ate("!!window.__arvore?.cena && window.__arvore.cena.nome === 'Extras'", 30000);
  const okAb = await ga.avaliar(`__arvore.cena.nome === 'Extras'`);
  ve("cenaDeAbertura abre e transita para cenaPrincipal (#26)", okAb, okAb);
} finally {
  await fechar(ga);
  writeFileSync(join(jogo, "projeto.json"), JSON.stringify({ cenaPrincipal: "cenas/extras.cena.json", fisica: "nenhuma" }));
}

// 3) Testar olho só no editor (#27)
const ge = await abrir(s.url + "#" + p.id, { largura: 1400, altura: 850, quadros: true });
try {
  await ge.ate("!!window.__oficina?.E.vista", 40000);
  await pausa(500);
  const resEd = await ge.avaliar(`(() => {
    const d = __oficina.E.aba.doc;
    const filho = d.raiz.filhos.find((f) => f.nome === "CaixaMargem");
    if (!filho) return { erro: "sem CaixaMargem" };
    const visAntes = filho.props.visivel;
    __oficina.E.escondidosEditor.add(filho._id);
    __oficina.E.vista.esconderEditor([...__oficina.E.escondidosEditor]);
    return {
      visAntes,
      visDepois: filho.props.visivel,
      escondido: __oficina.E.escondidosEditor.has(filho._id),
    };
  })()`);
  ve("olho do editor não altera props.visivel (#27)", !resEd.erro && resEd.escondido && resEd.visAntes === resEd.visDepois, resEd);
} finally {
  await fechar(ge);
  await s.fechar?.();
  rmSync(obra, { recursive: true, force: true });
}

console.log(`\nResultado: ${passou} certos, ${falhou} falhados`);
process.exit(falhou ? 1 : 0);
