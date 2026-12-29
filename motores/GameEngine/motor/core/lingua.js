// Traduções. A chave é o próprio texto em português: quem faz o jogo escreve tudo na sua língua e junta depois um ficheiro por cada língua.
//   textos/en.json:  { "Jogar": "Play", "Vida: {}": "Health: {}", "Apanhaste {n} moedas": "You got {n} coins" }
//   lingua.mudar("en")      t("Apanhaste {n} moedas", { n: 3 })
import { Sinal } from "../nos/sinal.js";

/** O que o próprio motor escreve (menus, definições, teclas). O jogo pode trocar qualquer um no ficheiro dele. */
const DO_MOTOR = {
  en: {
    Definições: "Settings",
    Volume: "Volume",
    "Volume geral": "Master volume",
    Música: "Music",
    Efeitos: "Effects",
    Voz: "Voice",
    Som: "Sound",
    Resolução: "Resolution",
    Gráficos: "Graphics",
    Auto: "Auto",
    Baixa: "Low",
    Normal: "Normal",
    Alta: "High",
    "Ray trace": "Ray trace",
    "Gráficos ao pormenor": "Graphics details",
    "Mostrar FPS": "Show FPS",
    "Ecrã inteiro": "Full screen",
    Voltar: "Back",
    Continuar: "Continue",
    Fechar: "Close",
    Pausa: "Pause",
    Comandos: "Controls",
    Idioma: "Language",
    Legendas: "Subtitles",
    "Tamanho das legendas": "Subtitle size",
    Pequenas: "Small",
    Normais: "Normal",
    Grandes: "Large",
    Vibração: "Vibration",
    "Mudar teclas": "Change keys",
    Teclas: "Keys",
    Repor: "Reset",
    "Repor tudo": "Reset all",
    "Carrega numa tecla…": "Press a key…",
    "Carrega num botão…": "Press a button…",
    "Esc cancela": "Esc cancels",
    Teclado: "Keyboard",
    Comando: "Gamepad",
    Jogador: "Player",
    Sombras: "Shadows",
    Baixas: "Low",
    Médias: "Medium",
    Altas: "High",
    Máximas: "Maximum",
    "Detalhe ao longe": "Distant detail",
    "Reflexos na água e no metal": "Reflections on water and metal",
    "Sombras nos cantos": "Ambient occlusion",
    "Brilho das luzes": "Light glow",
    "Cantos escurecidos": "Vignette",
    Sim: "Yes",
    Não: "No",
    Cancelar: "Cancel",
    Objetivos: "Objectives",
    Esquerda: "Left",
    Direita: "Right",
    Cima: "Up",
    Baixo: "Down",
    Saltar: "Jump",
    Ação: "Action",
    Correr: "Run",
    Espaço: "Space",
    "Seta ↑": "Arrow ↑",
    "Seta ↓": "Arrow ↓",
    "Seta ←": "Arrow ←",
    "Seta →": "Arrow →",
    "Shift esq.": "Left Shift",
    "Shift dir.": "Right Shift",
    "Ctrl esq.": "Left Ctrl",
    "Ctrl dir.": "Right Ctrl",
    "Rato esq.": "Left click",
    "Rato dir.": "Right click",
    "Rato meio": "Middle click",
    "Cruz ↑": "D-pad ↑",
    "Cruz ↓": "D-pad ↓",
    "Cruz ←": "D-pad ←",
    "Cruz →": "D-pad →",
    "Alavanca esq.": "Left stick",
    "Alavanca dir.": "Right stick",
    "Trocada com": "Swapped with",
  },
  es: {
    Definições: "Ajustes",
    Volume: "Volumen",
    "Volume geral": "Volumen general",
    Música: "Música",
    Efeitos: "Efectos",
    Voz: "Voz",
    Som: "Sonido",
    Resolução: "Resolución",
    Gráficos: "Gráficos",
    Auto: "Auto",
    Baixa: "Baja",
    Normal: "Normal",
    Alta: "Alta",
    "Ray trace": "Ray trace",
    "Gráficos ao pormenor": "Gráficos en detalle",
    "Mostrar FPS": "Mostrar FPS",
    "Ecrã inteiro": "Pantalla completa",
    Voltar: "Volver",
    Continuar: "Continuar",
    Fechar: "Cerrar",
    Pausa: "Pausa",
    Comandos: "Controles",
    Idioma: "Idioma",
    Legendas: "Subtítulos",
    "Tamanho das legendas": "Tamaño de los subtítulos",
    Pequenas: "Pequeños",
    Normais: "Normales",
    Grandes: "Grandes",
    Vibração: "Vibración",
    "Mudar teclas": "Cambiar teclas",
    Teclas: "Teclas",
    Repor: "Restablecer",
    "Repor tudo": "Restablecer todo",
    "Carrega numa tecla…": "Pulsa una tecla…",
    "Carrega num botão…": "Pulsa un botón…",
    "Esc cancela": "Esc cancela",
    Teclado: "Teclado",
    Comando: "Mando",
    Jogador: "Jugador",
    Sombras: "Sombras",
    Baixas: "Bajas",
    Médias: "Medias",
    Altas: "Altas",
    Máximas: "Máximas",
    "Detalhe ao longe": "Detalle a lo lejos",
    "Reflexos na água e no metal": "Reflejos en agua y metal",
    "Sombras nos cantos": "Oclusión ambiental",
    "Brilho das luzes": "Brillo de las luces",
    "Cantos escurecidos": "Viñeta",
    Sim: "Sí",
    Não: "No",
    Cancelar: "Cancelar",
    Objetivos: "Objetivos",
    Esquerda: "Izquierda",
    Direita: "Derecha",
    Cima: "Arriba",
    Baixo: "Abajo",
    Saltar: "Saltar",
    Ação: "Acción",
    Correr: "Correr",
    Espaço: "Espacio",
    "Seta ↑": "Flecha ↑",
    "Seta ↓": "Flecha ↓",
    "Seta ←": "Flecha ←",
    "Seta →": "Flecha →",
    "Shift esq.": "Shift izq.",
    "Shift dir.": "Shift der.",
    "Ctrl esq.": "Ctrl izq.",
    "Ctrl dir.": "Ctrl der.",
    "Rato esq.": "Clic izq.",
    "Rato dir.": "Clic der.",
    "Rato meio": "Clic central",
    "Cruz ↑": "Cruceta ↑",
    "Cruz ↓": "Cruceta ↓",
    "Cruz ←": "Cruceta ←",
    "Cruz →": "Cruceta →",
    "Alavanca esq.": "Palanca izq.",
    "Alavanca dir.": "Palanca der.",
    "Trocada com": "Cambiada con",
  },
  fr: {
    Definições: "Paramètres",
    Volume: "Volume",
    "Volume geral": "Volume général",
    Música: "Musique",
    Efeitos: "Effets",
    Voz: "Voix",
    Som: "Son",
    Resolução: "Résolution",
    Gráficos: "Graphismes",
    Auto: "Auto",
    Baixa: "Bas",
    Normal: "Normal",
    Alta: "Haut",
    "Ray trace": "Ray trace",
    "Gráficos ao pormenor": "Graphismes en détail",
    "Mostrar FPS": "Afficher les FPS",
    "Ecrã inteiro": "Plein écran",
    Voltar: "Retour",
    Continuar: "Continuer",
    Fechar: "Fermer",
    Pausa: "Pause",
    Comandos: "Commandes",
    Idioma: "Langue",
    Legendas: "Sous-titres",
    "Tamanho das legendas": "Taille des sous-titres",
    Pequenas: "Petits",
    Normais: "Normaux",
    Grandes: "Grands",
    Vibração: "Vibration",
    "Mudar teclas": "Changer les touches",
    Teclas: "Touches",
    Repor: "Réinitialiser",
    "Repor tudo": "Tout réinitialiser",
    "Carrega numa tecla…": "Appuie sur une touche…",
    "Carrega num botão…": "Appuie sur un bouton…",
    "Esc cancela": "Échap annule",
    Teclado: "Clavier",
    Comando: "Manette",
    Jogador: "Joueur",
    Sombras: "Ombres",
    Baixas: "Basses",
    Médias: "Moyennes",
    Altas: "Hautes",
    Máximas: "Maximales",
    "Detalhe ao longe": "Détail au loin",
    "Reflexos na água e no metal": "Reflets sur l'eau et le métal",
    "Sombras nos cantos": "Occlusion ambiante",
    "Brilho das luzes": "Halo des lumières",
    "Cantos escurecidos": "Vignettage",
    Sim: "Oui",
    Não: "Non",
    Cancelar: "Annuler",
    Objetivos: "Objectifs",
    Esquerda: "Gauche",
    Direita: "Droite",
    Cima: "Haut",
    Baixo: "Bas",
    Saltar: "Sauter",
    Ação: "Action",
    Correr: "Courir",
    Espaço: "Espace",
    "Seta ↑": "Flèche ↑",
    "Seta ↓": "Flèche ↓",
    "Seta ←": "Flèche ←",
    "Seta →": "Flèche →",
    "Shift esq.": "Maj gauche",
    "Shift dir.": "Maj droite",
    "Ctrl esq.": "Ctrl gauche",
    "Ctrl dir.": "Ctrl droite",
    "Rato esq.": "Clic gauche",
    "Rato dir.": "Clic droit",
    "Rato meio": "Clic central",
    "Cruz ↑": "Croix ↑",
    "Cruz ↓": "Croix ↓",
    "Cruz ←": "Croix ←",
    "Cruz →": "Croix →",
    "Alavanca esq.": "Stick gauche",
    "Alavanca dir.": "Stick droit",
    "Trocada com": "Échangée avec",
  },
};
/** Os nomes das línguas, cada um na sua. */
export const NOMES = {
  pt: "Português",
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  it: "Italiano",
  nl: "Nederlands",
  pl: "Polski",
  ro: "Română",
  uk: "Українська",
  ru: "Русский",
  tr: "Türkçe",
  ja: "日本語",
  zh: "中文",
  ko: "한국어",
  ar: "العربية",
};

class Lingua {
  constructor() {
    this.atual = "pt";
    /** A língua em que o jogo foi escrito: essa não precisa de ficheiro. */
    this.original = "pt";
    /** As que o jogo tem, pela ordem do menu. Só com a original não há escolha a mostrar. */
    this.disponiveis = ["pt"];
    this.mudou = new Sinal("mudou");
    this._textos = {};
    this._ler = null;
    /** Textos pedidos sem tradução na língua atual: lingua.emFalta.get("en"). Ajuda a completar os ficheiros. */
    this.emFalta = new Map();
  }
  /** disponiveis: ["pt", "en"]; ler: função que devolve os textos de uma língua (ou uma promessa). */
  configurar({ original = "pt", disponiveis = [original], ler = null } = {}) {
    this.original = original;
    this._ler = ler;
    this.disponiveis = [...new Set([original, ...disponiveis])];
    this._textos = {};
    this.emFalta.clear();
    return this;
  }
  /** Junta textos a uma língua, sem ficheiro: lingua.juntar("en", { Jogar: "Play" }). */
  juntar(qual, textos) {
    Object.assign((this._textos[qual] ??= {}), textos);
    if (!this.disponiveis.includes(qual)) this.disponiveis.push(qual);
  }
  /** Muda a língua de tudo o que está no ecrã. */
  async mudar(qual) {
    if (!this.disponiveis.includes(qual))
      throw new Error(`o jogo não tem a língua «${qual}» (tem: ${this.disponiveis.join(", ")})`);
    if (qual !== this.original && this._ler && !this._textos[qual]?._lido) {
      const lidos = await this._ler(qual);
      this._textos[qual] = Object.defineProperty({ ...lidos, ...this._textos[qual] }, "_lido", {
        value: true,
      });
    }
    if (qual === this.atual) return;
    this.atual = qual;
    if (typeof document !== "undefined") {
      document.documentElement.lang = qual;
      document.documentElement.dir = this.direcao;
    }
    this.mudou.emitir(qual);
  }
  /** Direção de escrita da língua atual ("rtl" para árabe, hebraico, persa e urdu; senão "ltr"). */
  get direcao() {
    return /^(ar|he|fa|ur)(-|$)/i.test(this.atual) ? "rtl" : "ltr";
  }
  /** A melhor das que o jogo tem, pela língua do aparelho. */
  doAparelho() {
    for (const l of navigator.languages ?? [navigator.language ?? ""]) {
      const c =
        this.disponiveis.find((d) => d === l) ??
        this.disponiveis.find((d) => d === l.slice(0, 2).toLowerCase());
      if (c) return c;
    }
    return this.original;
  }
}
export const lingua = new Lingua();

/** Um nó de texto do HTML que muda sozinho quando a língua muda. */
export function textoVivo(texto) {
  const n = document.createTextNode(t(String(texto)));
  n._pt = String(texto);
  return n;
}
/** O texto de um elemento, também vivo. */
export function porTexto(e, texto) {
  e.replaceChildren(textoVivo(texto ?? ""));
}
if (typeof document !== "undefined")
  lingua.mudou.ligar(() => {
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = w.nextNode());) if (n._pt !== undefined) n.data = t(n._pt);
  });
/** Como se escrevem os números na língua atual: 1 234,5 ou 1,234.5. */
export const regiao = () => (lingua.atual === "pt" ? "pt-PT" : lingua.atual);

/** O texto na língua atual. {nome} é trocado pelo valor: t("Olá, {nome}", { nome: "Ana" }). */
export function t(texto, valores = null) {
  if (typeof texto !== "string" || !texto) return texto;
  let r = texto;
  if (lingua.atual !== lingua.original || lingua.atual !== "pt") {
    r = lingua._textos[lingua.atual]?.[texto] || DO_MOTOR[lingua.atual]?.[texto]; // vazio: por traduzir
    if (!r) {
      r = texto;
      if (lingua.atual !== lingua.original && /\p{L}{2}/u.test(texto)) {
        const f = lingua.emFalta.get(lingua.atual) ?? new Set();
        if (f.size < 2000) f.add(texto);
        lingua.emFalta.set(lingua.atual, f);
      }
    }
  }
  return valores ? r.replace(/\{(\w+)\}/g, (tudo, k) => valores[k] ?? tudo) : r;
}

/** Tradução com singular/plural: tPlural("{n} moeda", "{n} moedas", n). */
export function tPlural(singular, plural, n, valores = null) {
  const base = Math.abs(Number(n)) === 1 ? singular : plural;
  return t(base, { n, ...(valores ?? {}) });
}

/** Tradução com contexto (chave "contexto::texto" no ficheiro de língua). */
export function tContexto(contexto, texto, valores = null) {
  const chave = `${contexto}::${texto}`;
  const trad = lingua._textos[lingua.atual]?.[chave] ?? DO_MOTOR[lingua.atual]?.[chave];
  if (trad) return valores ? trad.replace(/\{(\w+)\}/g, (tudo, k) => valores[k] ?? tudo) : trad;
  return t(texto, valores);
}
