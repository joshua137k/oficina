// O ícone, a janela, o ecrã e as permissões: o que o app.json diz ao AppBuilder para compilar.
import { BASE, avisar, botao, dialogo, el, importar, tenta } from "./base.js";
import { gravarJson, lerJson } from "./dialogos.js";
import { E, lerFicheiros } from "./estado.js";

const LADO_DO_ICONE = 512;
const JANELA_MENOR = 200;
const JANELA_DE_ORIGEM = { width: 1000, height: 700 };

/** O que cada permissão deixa fazer, para quem não sabe o nome dela. */
const PERMISSOES = [
  ["sqlite", "Base de dados", "Guardar dados com AppBridge.db()"],
  ["sync", "Sincronizar aparelhos", "Juntar os dados do PC e do telemóvel pelo Wi-Fi"],
  ["notifications", "Notificações", "Mostrar avisos do sistema"],
  ["schedule", "Avisos marcados", "Avisar a uma hora certa, com a app fechada"],
  ["camera", "Câmara", "Tirar fotografias e ler códigos"],
  ["microphone", "Microfone", "Gravar som"],
  ["location", "Localização", "Saber onde o aparelho está"],
  ["bluetooth", "Bluetooth", "Falar com aparelhos perto (só Android)"],
  ["sensors", "Sensores", "Inclinação e movimento, muitas vezes por segundo"],
  ["vibrate", "Vibração", "Fazer o telemóvel vibrar"],
];

const ORIENTACOES = [
  ["auto", "Como o utilizador o virar"],
  ["portrait", "Sempre ao alto"],
  ["landscape", "Sempre deitado"],
];

/**
 * Qualquer imagem passa a um PNG quadrado. Uma que não é quadrada fica inteira, com o resto transparente.
 * @param {Blob} ficheiro
 * @returns {Promise<Blob>}
 */
async function iconeQuadrado(ficheiro) {
  const endereco = URL.createObjectURL(ficheiro);
  try {
    const imagem = new Image();
    imagem.src = endereco;
    await imagem.decode().catch(() => {
      throw new Error("Esse ficheiro não é uma imagem que eu consiga ler.");
    });
    // um SVG sem medidas chega com zero
    const largura = imagem.naturalWidth || LADO_DO_ICONE;
    const altura = imagem.naturalHeight || LADO_DO_ICONE;
    const escala = LADO_DO_ICONE / Math.max(largura, altura);
    const tela = el("canvas", { width: LADO_DO_ICONE, height: LADO_DO_ICONE });
    const pincel = tela.getContext("2d");
    pincel.imageSmoothingQuality = "high";
    pincel.drawImage(
      imagem,
      (LADO_DO_ICONE - largura * escala) / 2,
      (LADO_DO_ICONE - altura * escala) / 2,
      largura * escala,
      altura * escala,
    );
    return await new Promise((pronto) => tela.toBlob(pronto, "image/png"));
  } finally {
    URL.revokeObjectURL(endereco);
  }
}

/** O ícone de agora e o botão de escolher outro. Só se grava ao guardar. */
function campoDoIcone() {
  const temIcone = E.ficheiros.some((ficheiro) => ficheiro.caminho === "icon.png");
  const campo = { elemento: null, /** @type {Blob | null} */ novo: null };
  const imagem = el("img", { alt: "Ícone da app", width: 72, height: 72, hidden: !temIcone });
  if (temIcone) imagem.src = `${BASE}p/${E.p.id}/icon.png?${Date.now()}`;
  const nota = el(
    "small",
    temIcone ? "" : "Sem ícone, o .exe fica com o do Windows e o Android com um quadrado azul.",
  );
  const escolha = el("input", { type: "file", accept: "image/*", hidden: true, name: "icone" });
  escolha.addEventListener(
    "change",
    tenta(async () => {
      if (!escolha.files[0]) return;
      campo.novo = await iconeQuadrado(escolha.files[0]);
      imagem.src = URL.createObjectURL(campo.novo);
      imagem.hidden = false;
      nota.textContent = "Fica gravado quando guardares.";
    }),
  );
  campo.elemento = el(
    "div.linha-campo",
    el("span", "Ícone"),
    el(
      "div.valor",
      imagem,
      escolha,
      botao("Escolher imagem…", () => escolha.click(), { icone: "pasta", classe: "cheio" }),
    ),
    nota,
  );
  return campo;
}

const linha = (rotulo, entrada, ajuda) =>
  el("label.linha-campo", el("span", rotulo), entrada, ajuda && el("small", ajuda));

const caixa = (nome, ligada, rotulo, ajuda) =>
  el(
    "label",
    { style: { display: "flex", gap: "8px", "align-items": "baseline" } },
    el("input", { type: "checkbox", name: nome, defaultChecked: ligada }),
    el("span", rotulo, ajuda && el("small.fraco", " " + ajuda)),
  );

const numero = (nome, valor) =>
  el("input.campo", { type: "number", name: nome, value: valor, min: JANELA_MENOR, step: 1 });

/** @param {Record<string, any>} app O app.json. @param {HTMLElement} icone */
function camposDaApp(app, icone) {
  const janela = { ...JANELA_DE_ORIGEM, ...app.window };
  const permissoes = app.permissions ?? [];
  const orientacao = el(
    "select.campo",
    { name: "orientation" },
    ORIENTACOES.map(([valor, texto]) =>
      el("option", { value: valor, selected: valor === (app.orientation ?? "auto") }, texto),
    ),
  );
  const cor = /^#[0-9a-f]{6}$/i.test(app.background_color ?? "") ? app.background_color : "#ffffff";
  return [
    icone,
    linha(
      "Cor ao abrir",
      el("input.campo", { type: "color", name: "background_color", value: cor }),
      "No Android: o ecrã antes de a app aparecer, e as barras de cima e de baixo. Os ícones das barras são brancos: escolhe uma cor escura.",
    ),
    linha("Telemóvel virado", orientacao, "Só no Android."),
    linha("Largura da janela no PC", numero("largura", janela.width)),
    linha("Altura da janela no PC", numero("altura", janela.height)),
    caixa("fullscreen", app.fullscreen === true, "Ecrã inteiro", "Sem barras nem moldura."),
    caixa(
      "remember_window",
      app.remember_window !== false,
      "Lembrar a janela",
      "Abre com o tamanho e no sítio da última vez.",
    ),
    caixa(
      "single_instance",
      app.single_instance !== false,
      "Uma janela só",
      "Abrir outra vez mostra a que já está aberta.",
    ),
    el(
      "fieldset",
      { style: { border: 0, padding: 0, margin: 0, display: "grid", gap: "6px" } },
      el("legend", { style: { "font-weight": 600, "padding-bottom": "6px" } }, "Permissões"),
      PERMISSOES.map(([nome, rotulo, ajuda]) =>
        caixa("permissao-" + nome, permissoes.includes(nome), rotulo, ajuda),
      ),
    ),
  ];
}

/**
 * Passa o que está nos campos para o app.json. O que esta janela não mostra fica como estava.
 * @param {Record<string, any>} app @param {HTMLFormControlsCollection} campos
 */
function passarParaApp(app, campos) {
  const mostradas = PERMISSOES.map(([nome]) => nome);
  const outras = (app.permissions ?? []).filter((nome) => !mostradas.includes(nome));
  const ligadas = mostradas.filter((nome) => campos["permissao-" + nome].checked);
  app.permissions = [...ligadas, ...outras];
  app.background_color = campos.background_color.value;
  app.orientation = campos.orientation.value;
  app.window = {
    ...app.window,
    width: Math.round(campos.largura.valueAsNumber),
    height: Math.round(campos.altura.valueAsNumber),
  };
  app.fullscreen = campos.fullscreen.checked;
  // estes dois vêm ligados: só se escrevem desligados
  for (const nome of ["remember_window", "single_instance"]) {
    if (campos[nome].checked) delete app[nome];
    else app[nome] = false;
  }
}

/** Abre a janela e, se a guardarem, grava o app.json e o ícone. */
export async function definicoesDaApp() {
  const ficheiro = await lerJson("app.json");
  const icone = campoDoIcone();
  const formulario = el(
    "form",
    { style: { display: "grid", gap: "12px" } },
    camposDaApp(ficheiro.j, icone.elemento),
  );
  const guardar = await dialogo("Ícone, janela e permissões", () => [formulario], {
    pe: (fechar) => {
      const conferir = (evento) => {
        evento?.preventDefault();
        if (formulario.reportValidity()) fechar(true);
      };
      formulario.addEventListener("submit", conferir);
      return [
        botao("Cancelar", () => fechar(null), { classe: "cheio" }),
        botao("Guardar", () => conferir(), { classe: "forte" }),
      ];
    },
  });
  if (!guardar) return;
  passarParaApp(ficheiro.j, formulario.elements);
  await gravarJson("app.json", ficheiro.j, ficheiro.marca);
  if (icone.novo) await importar(E.p.id, "icon.png", icone.novo, true);
  avisar("Guardado. Conta na próxima compilação.");
  await lerFicheiros();
}
