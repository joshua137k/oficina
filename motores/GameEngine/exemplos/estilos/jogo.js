// Galeria da interface: muda de estilo e experimenta o título, os modais e o HUD.
// Escolhido um estilo, usa criarInterface({ estilo: "nome" }) no teu jogo.
import { criarJogo, criarInterface, ESTILOS } from "./motor/index.js";
import { cubo } from "./motor/ui/icones.js";

const jogo = await criarJogo({ modo: "2d", fisica: false });
const { render } = jogo;
render.camara.y = 0;
render.camara.altura = 12;
render.ambiente = [1, 1, 1];

// fundo simples em movimento, para os menus terem um jogo atrás
const bolas = Array.from({ length: 40 }, (_, i) => ({
  x: (i * 7.3) % 26 - 13, y: (i * 4.7) % 12 - 6, raio: 0.2 + (i % 5) * 0.16, v: 0.3 + (i % 7) * 0.12,
  cor: ["#5b7cff", "#ff8a5b", "#58d6a5", "#d76bff"][i % 4],
}));
jogo.atualizar = (dt) => {
  for (const b of bolas) b.y = ((b.y + b.v * dt + 7) % 14) - 7;
};
jogo.desenhar = () => {
  render.retangulo(0, 0, 60, 14, "#2b3352", { camada: -1 });
  render.retangulo(0, -5, 60, 3, "#3d6b52");
  for (const b of bolas) render.circulo(b.x, b.y, b.raio, b.cor);
};

const ui = await criarInterface({ jogo, nome: "estilos", destaque: "#ffcf4a", tinta: "#2a1c00" });

const COMANDOS = [[["A", "D"], "andar"], ["Espaço", "saltar"], ["Esc", "pausa"]];
let emJogo = false;
let moedas = 128;

// o HUD de exemplo, igual em todos os estilos
const contaMoedas = ui.hud.contador({ icone: "moeda", valor: moedas });
ui.hud.vidas({ max: 3 }).definir(2);
ui.hud.barra({ cor: "#7fe3a0", valor: 0.65 });
ui.hud.objetivos(["Encontra a chave", "Abre a porta"]).definir(0);
ui.hud.chefe("Guardião").definir(0.7);
ui.hud.pontos().definir(4200);
ui.hud.botao({ icone: "pausa", titulo: "Pausa", ao: () => ui.pausar() });
const blocos = ui.hud.itens(["#68aa42", "#8a5a33", "#8d8d93", "#c99a5b", "#b4503f"].map((c) => ({ html: cubo(c), titulo: "bloco" })), { ao: (i) => blocos.definir(i) });
blocos.definir(0);

// ---------- os modais ----------
const MODAIS = {
  Confirmar: async () => {
    const sim = await ui.confirmar({ titulo: "Apagar o mundo?", texto: "Não há volta atrás.", sim: "Apagar", nao: "Cancelar", perigo: true });
    ui.aviso(sim ? "Apagado" : "Fica como está", { icone: "info" });
  },
  Conversa: async () => {
    const r = await ui.dialogo([
      { quem: "Guarda", texto: "Alto! Há muito tempo que ninguém passa por esta porta." },
      { quem: "Guarda", texto: "Queres mesmo entrar?", opcoes: [{ texto: "Quero entrar", valor: "sim" }, { texto: "Agora não", valor: "nao" }] },
    ]);
    if (r) ui.aviso(r === "sim" ? "A porta abre-se" : "Ficaste à porta", { icone: "info" });
  },
  Mochila: () => ui.inventario({
    itens: [
      { nome: "Poção", icone: "coracao", quantidade: 3, descricao: "Recupera uma vida." },
      { nome: "Cristal", icone: "cristal", quantidade: 12, descricao: "Vale dinheiro na loja." },
      { nome: "Picareta", icone: "picareta", descricao: "Parte pedra." },
      { nome: "Relva", html: cubo("#68aa42"), quantidade: 40, descricao: "Um bloco de relva." },
    ],
    ao: (item) => ui.aviso(`Usaste: ${item.nome}`),
  }),
  Loja: () => ui.loja({
    saldo: () => moedas,
    artigos: [
      { nome: "Poção", preco: 20, icone: "coracao", descricao: "Uma vida" },
      { nome: "Botas", preco: 80, icone: "saltar", descricao: "Salto duplo", unico: true },
      { nome: "Asas", preco: 500, icone: "asa", descricao: "Voar", unico: true },
    ],
    comprar: (a) => { moedas -= a.preco; contaMoedas.definir(moedas); },
  }),
  "Níveis": () => ui.niveis({ total: 12, abertos: 5, estrelas: [3, 3, 2, 1], ao: (n) => ui.aviso(`Nível ${n}`, { icone: "mapa" }) }),
  Resultado: () => ui.resultado({
    titulo: "Ganhaste!",
    subtitulo: "Novo recorde",
    dados: [["Tempo", "31 s"], ["Moedas", moedas]],
    botoes: [{ texto: "Voltar aos estilos", icone: "voltar", principal: true, ao: () => menu() }],
  }),
};

function modais() {
  const grelha = document.createElement("div");
  grelha.className = "menu-grelha";
  for (const [nome, abrir] of Object.entries(MODAIS)) grelha.append(ui.botao(nome, abrir));
  ui.abrir({ nome: "modais", titulo: "Modais", conteudo: [grelha], botoes: [{ texto: "Voltar", icone: "voltar", principal: true, ao: () => ui.voltar() }] });
}

// ---------- título ----------
const seletor = () => ui.escolha(null, Object.keys(ESTILOS).map((n) => [n, n]), {
  valor: ui.estilo,
  ao: (nome) => { ui.estilo = nome; menu(nome); },
});

function verHud() {
  emJogo = true;
  ui.fechar();
  ui.anuncio("Nível 1", ui.toque ? "Pausa no canto de cima" : "Esc para a pausa");
}

function menu(focar = null) {
  emJogo = false;
  const grupo = seletor();
  ui.titulo({
    titulo: "Estilos de",
    realce: "interface",
    subtitulo: ESTILOS[ui.estilo],
    conteudo: [grupo],
    botoes: [
      { texto: "Ver o HUD", icone: "jogar", principal: true, ao: verHud },
      { texto: "Modais", icone: "mapa", ao: modais },
      { texto: "Definições", icone: "definicoes", ao: () => ui.definicoes() },
    ],
  });
  // quem escolhe com o teclado continua no mesmo sítio
  if (focar) grupo.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
}

ui.ligarPausa({ pode: () => emJogo, comandos: COMANDOS, botoes: () => [{ texto: "Mudar de estilo", icone: "casa", ao: () => menu() }] });
menu();
jogo.iniciar();

// ---------- verificação: nada sai do ecrã nem fica uma peça por cima de outra ----------
function verificar(estilos = Object.keys(ESTILOS)) {
  const antes = ui.estilo;
  const falhas = [];
  const medir = (nome) => {
    const e = document.querySelector(".ui-ecra:not([hidden])");
    const sobra = e.scrollHeight - e.clientHeight;
    const fora = [...e.querySelectorAll(".ui-caixa *")].filter((x) => { const r = x.getBoundingClientRect(); return r.width && !x.closest(".ui-grelha") && (r.right > innerWidth + 1 || r.left < -1); }).length;
    const cortado = [...e.querySelectorAll("button, h1, kbd, b")].filter((x) => x.clientWidth && x.scrollWidth > x.clientWidth + 2).map((x) => x.textContent).slice(0, 3);
    if (sobra > 1 || fora || cortado.length) falhas.push(`${ui.estilo}/${nome}: rola ${sobra}px, ${fora} fora, cortado [${cortado}]`);
  };
  const sobrepostos = () => {
    const pecas = [...document.querySelectorAll(".ui-hud .ui-canto > *")].filter((x) => x.offsetParent && getComputedStyle(x).visibility !== "hidden");
    const nome = (x) => x.className.split(" ")[0];
    pecas.forEach((a, i) => pecas.slice(i + 1).forEach((b) => {
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) falhas.push(`${ui.estilo}/hud: ${nome(a)} por cima de ${nome(b)}`);
    }));
  };
  for (const estilo of estilos) {
    ui.estilo = estilo;
    menu(); medir("titulo");
    modais(); medir("modais");
    for (const [nome, abrir] of Object.entries(MODAIS)) {
      menu(); modais(); abrir(); medir(nome); ui.fechar();
    }
    menu(); ui.definicoes(); medir("definicoes");
    verHud(); ui.hud.arrumar(); sobrepostos();
    ui.pausar(); medir("pausa");
  }
  ui.estilo = antes;
  menu();
  return `${innerWidth}x${innerHeight}: ${falhas.join(" ; ") || "tudo cabe"}`;
}

window.__exemplo = { ui, menu, modais, verHud, MODAIS, verificar };
