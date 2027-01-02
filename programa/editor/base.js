// Peças que todo o editor usa: elementos, ícones, pedidos ao núcleo, menus, diálogos e avisos.
export const BASE = location.pathname.replace(/[^/]*$/, "");

export async function api(nome, dados = {}) {
  let r;
  try {
    r = await fetch(BASE + "api/" + nome, { method: "POST", body: JSON.stringify(dados) });
  } catch {
    throw new Error("a Oficina deixou de responder. Fecha e volta a abrir o programa.");
  }
  const j = await r.json().catch(() => ({ erro: "resposta estranha do núcleo" }));
  if (!r.ok) throw Object.assign(new Error(j.erro ?? "falhou"), { codigo: r.status });
  return j;
}
export async function importar(id, caminho, ficheiro, substituir = false) {
  const r = await fetch(
    `${BASE}api/importar?id=${id}&caminho=${encodeURIComponent(caminho)}${substituir ? "&substituir" : ""}`,
    { method: "PUT", body: ficheiro },
  );
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.erro), { codigo: r.status });
  return j;
}

/** el("button.bt.forte", { onclick, title }, "Texto", outro) */
export function el(tag, atrib = null, ...filhos) {
  const [nome, ...classes] = tag.split(".");
  const e = document.createElement(nome || "div");
  if (classes.length) e.className = classes.join(" ");
  if (atrib && (typeof atrib !== "object" || atrib instanceof Node || Array.isArray(atrib))) {
    filhos.unshift(atrib);
    atrib = null;
  }
  for (const [k, v] of Object.entries(atrib ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    // o que vem de um jogo pode ser um objeto onde se esperava um texto: nunca vira HTML nem código no editor
    if (
      k === "innerHTML" ||
      k === "outerHTML" ||
      k === "srcdoc" ||
      (k.startsWith("on") && typeof v !== "function")
    )
      continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className += " " + v;
    else if (k === "style" && typeof v === "object")
      for (const [a, b] of Object.entries(v)) e.style.setProperty(a, b);
    else if (k in e && !k.startsWith("aria") && k !== "list") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat(9).filter((f) => f !== null && f !== undefined && f !== false));
  return e;
}

// ---------- ícones (16 × 16, traço) ----------
const I = {
  no: '<circle cx="8" cy="8" r="5"/>',
  no3d: '<circle cx="8" cy="8" r="5.500"/><path d="M8 2.500v11M2.500 8h11"/>',
  gerador:
    '<rect x="2.200" y="2.200" width="11.600" height="11.600" rx="2.200"/><circle cx="5.600" cy="5.600" r=".9" fill="currentColor"/><circle cx="10.400" cy="5.600" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="5.600" cy="10.400" r=".9" fill="currentColor"/><circle cx="10.400" cy="10.400" r=".9" fill="currentColor"/>',
  medir: '<path d="M2 13h12M3.500 13V8.500M7 13V5M10.500 13V7M13.500 13V3"/>',
  malha: '<path d="M8 1.800 13.500 5v6L8 14.200 2.500 11V5zM2.500 5 8 8.200 13.500 5M8 8.200v6"/>',
  modelo:
    '<circle cx="8" cy="3.600" r="2"/><path d="M8 5.600v4.400M4 7.200l4-.8 4 .8M8 10l-2.500 4M8 10l2.500 4"/>',
  cabelo:
    '<path d="M3 13.500c-1.500-7 0-11.500 5-11.500s6.500 4.500 5 11.500M5.500 13.500c-.8-4 .2-7 2.500-8.500 2.300 1.500 3.300 4.500 2.500 8.500M8 2v3"/>',
  terreno: '<path d="M1.500 12.500 6 5l3 4.500L11 7l3.500 5.500z"/>',
  dispersao:
    '<path d="M5 2.500 2.500 7H4L1.800 10.500h6.400L6 7h1.500zM5 10.500v3M12 6l-1.600 3h.8L10 11.200h4L12.800 9h.8zM12 11.200v2.300"/>',
  agua: '<path d="M1.500 6c2-2 3.300 2 6.500 0s4.500 2 6.500 0M1.500 10.500c2-2 3.300 2 6.500 0s4.500 2 6.500 0"/>',
  particulas:
    '<circle cx="5" cy="11" r="2"/><circle cx="11" cy="8" r="1.500"/><circle cx="6.500" cy="4" r="1.200"/>',
  sol: '<circle cx="8" cy="8" r="2.800"/><path d="M8 1.500v2M8 12.500v2M1.500 8h2M12.500 8h2M3.400 3.400l1.400 1.400M11.200 11.200l1.400 1.400M12.600 3.400l-1.400 1.400M4.800 11.200l-1.400 1.400"/>',
  luz: '<path d="M5.500 9.500a4 4 0 1 1 5 0c-.5.5-.7 1-.7 1.700H6.200c0-.7-.2-1.200-.7-1.700zM6.500 13.800h3"/>',
  foco: '<path d="M5.500 2h5v4h-5zM5.500 6 2 13.500h12L10.500 6"/>',
  sonda:
    '<circle cx="8" cy="8" r="4"/><path d="M6 7.500a2 2 0 0 1 1.500-1.500M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3"/>',
  sprite:
    '<path d="M3 2h10v12H3zM5 11l2.500-3 1.500 1.500 1-1L12 11M9.500 5h1"/>',
  bocados: '<path d="M2 2h12v12H2zM6 2v12M10 2v12M2 6h12M2 10h12"/>',
  rasto:
    '<path d="M2 13C2.500 7.500 6 3.500 12 2.500M5.500 13C6 9.500 8 7.500 12 6.500M12 1.500v6"/>',
  decalque: '<path d="M2 11 8 8l6 3-6 3zM8 2v6M5.800 5.800 8 8l2.200-2.200"/>',
  ambiente: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c4 4 4 8 0 12M8 2c-4 4-4 8 0 12"/>',
  escada: '<path d="M5 2v12M11 2v12M5 5h6M5 8h6M5 11h6"/>',
  saltar: '<path d="M2 12.500C4 4 12 4 14 12.500M14 8.500v4l-3.800-1.200"/>',
  inimigo:
    '<circle cx="8" cy="5" r="2.700"/><path d="M3 14c0-3 2-4.800 5-4.800s5 1.800 5 4.800M6 1.500 5 .600M10 1.500l1-.900"/>',
  navegacao:
    '<path d="M2 13.500h3.500v-4H9v-4h5M11.500 3 14 5.500 11.500 8"/><circle cx="2.500" cy="13.500" r=".600"/>',
  projetil:
    '<circle cx="11" cy="5" r="2.800"/><path d="M7.500 8.500 2 14M6 6.500l-3 3M9.500 10l-3 3"/>',
  nevoa:
    '<path d="M4 9.500a2.600 2.600 0 0 1 .4-5.200A3.600 3.600 0 0 1 11.300 5 2.300 2.300 0 0 1 12 9.500zM2.500 12h8M12.500 12h1M4.500 14h6.500"/>',
  fogo: '<path d="M8 14.200c-2.800 0-4.700-1.800-4.700-4.300 0-2.200 1.500-3.300 2.200-5.100.9.600 1.300 1.300 1.400 2.200C8.300 5.700 8.500 3.800 8 1.800c2.800 1.300 4.800 4.600 4.800 7.900 0 2.700-2 4.500-4.800 4.500z"/>',
  vento:
    '<path d="M2 5.500h7.500a2 2 0 1 0-2-2M2 8.500h10.500a2 2 0 1 1-2 2M2 11.500h4"/>',
  agitador:
    '<path d="M2 5.500c2-1.800 3.500 1.400 6 0s4-1.400 6 0M8 8.500a2.500 2.500 0 1 1-2.500 2.500M8 11h.01"/>',
  camara: '<path d="M1.800 4.500h8.400v7H1.800zM10.200 7l4-2.300v6.600l-4-2.300"/>',
  corpo: '<path d="M2.500 2.500h11v11h-11z"/><path d="M5.500 8h5M8 5.500v5"/>',
  dinamico: '<path d="M4 7.500h8v6H4zM8 1.500V6M6 4l2 2 2-2"/>',
  animado: '<path d="M6 5h7.500v7.500H6zM1.500 6.500H4M1.500 9H4M1.500 11.500H4"/>',
  personagem: '<circle cx="8" cy="4" r="2.300"/><path d="M4 14c0-4 1.500-6 4-6s4 2 4 6"/>',
  junta:
    '<circle cx="8" cy="8" r="2.200"/><path d="M1.500 12.500 6.200 9.200M9.800 6.800l4.700-3.300"/>',
  pes: '<path d="M4 2v6.500l5 1.500c1.500.500 2.500 1 2.500 2.500H4M2 14.500l12-1.500"/>',
  queda:
    '<circle cx="12.500" cy="10.500" r="1.800"/>' +
    '<path d="m10.500 11.500-4 1L3 9.500M6.500 12.500l-4 .500M9 12l.500-4.500M2 14.800h12"/>',
  mao: '<path d="M5 14 3 8.500M5 14h6l1.300-6.500M5.500 9V3M8 8.500V2M10.500 9V3"/>',
  area: '<path d="M2.500 5V2.500H5M11 2.500h2.500V5M13.500 11v2.500H11M5 13.500H2.500V11M5.500 5.500h5v5h-5z"/>',
  som: '<path d="M2 6.200h2.200L8 3v10L4.200 9.800H2zM10.500 5.800c1.200 1.200 1.200 3.200 0 4.400M12.300 4c2.200 2.200 2.200 5.800 0 8"/>',
  tempo: '<circle cx="8" cy="8.500" r="5.500"/><path d="M8 5.500v3l2 1.500M6 1.500h4"/>',
  letreiro: '<path d="M3 4V2.800h10V4M8 2.800v10.400M6 13.200h4"/>',
  botao: '<rect x="1.500" y="4.500" width="13" height="7" rx="2"/><path d="M5 8h6"/>',
  cena: '<path d="M2 6h12v7.500H2zM2 6l1-3.500 11 1.200L14 6M5.500 2.800 5 6M9.500 3.200 9 6"/>',
  guiao: '<path d="M4 1.800h6l3 3v9.400H4zM10 1.800v3h3M6.200 7.500h4.600M6.200 10h4.600"/>',
  pasta: '<path d="M1.800 3.500h4.400l1.500 2h6.500v7.500H1.800z"/>',
  ficheiro: '<path d="M4 1.800h5.500L12.500 5v9.200H4zM9.500 1.800V5h3"/>',
  imagem:
    '<path d="M2 3h12v10H2zM2 11l3.500-3.500L9 11l2-2 3 2.500"/><circle cx="10.500" cy="6" r="1"/>',
  mais: '<path d="M8 3v10M3 8h10"/>',
  menos: '<path d="M3 8h10"/>',
  fechar: '<path d="m3.500 3.500 9 9M12.500 3.500l-9 9"/>',
  seta: '<path d="m5.500 3 5 5-5 5"/>',
  olho: '<path d="M1.500 8C3 5.200 5.300 3.800 8 3.800s5 1.400 6.500 4.200c-1.500 2.800-3.800 4.200-6.500 4.200S3 10.800 1.500 8z"/><circle cx="8" cy="8" r="2"/>',
  olhofechado:
    '<path d="M1.500 7c1.500 2.500 3.800 3.700 6.500 3.700S13 9.500 14.500 7M4 9.700 2.800 11.700M8 10.700V13M12 9.700l1.200 2"/>',
  jogar: '<path d="M4 2.500 13 8l-9 5.500z" fill="currentColor"/>',
  jogarcena: '<path d="M2 3h12v10H2zM6.500 5.800 10.500 8l-4 2.200z"/>',
  parar: '<path d="M4 4h8v8H4z" fill="currentColor"/>',
  recarregar: '<path d="M13 8a5 5 0 1 1-1.500-3.600M13 2v3h-3"/>',
  repor: '<path d="M3 7h6.500a3.500 3.500 0 0 1 0 7H6M3 7l3-3M3 7l3 3"/>',
  desfazer: '<path d="M3 7h6.500a3.500 3.500 0 0 1 0 7H6M3 7l3-3M3 7l3 3"/>',
  refazer: '<path d="M13 7H6.500a3.500 3.500 0 0 0 0 7H10M13 7l-3-3M13 7l-3 3"/>',
  escolher: '<path d="M3.500 2 13 8l-4.300 1L7 13.500z"/>',
  mover:
    '<path d="M8 1.500v13M1.500 8h13M6 3.500l2-2 2 2M6 12.500l2 2 2-2M3.500 6l-2 2 2 2M12.500 6l2 2-2 2"/>',
  rodar: '<path d="M13.500 8A5.500 5.500 0 1 1 11 3.400M13.500 1.800v3h-3"/>',
  escalar: '<path d="M2.500 9.500v4h4zM13.500 6.500v-4h-4zM13.500 2.500l-11 11"/>',
  mundo: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2v12"/>',
  iman: '<path d="M3 2.500v5.500a5 5 0 0 0 10 0V2.500h-3V8a2 2 0 0 1-4 0V2.500zM3 5.200h3M10 5.200h3"/>',
  grelha: '<path d="M2 5.500h12M2 10.500h12M5.500 2v12M10.500 2v12"/>',
  pousar: '<path d="M8 1.500V9M5 6l3 3 3-3M2 13.500h12"/>',
  animador:
    '<path d="M1.800 4h12.400M1.800 8h12.400M1.800 12h12.400"/><path d="m5 2.300 1.700 1.700L5 5.700 3.300 4zM10.500 6.300 12.200 8l-1.700 1.700L8.800 8zM7 10.300 8.700 12 7 13.700 5.300 12z" fill="currentColor"/>',
  chave: '<path d="M8 3.200 12.800 8 8 12.800 3.200 8z"/>',
  osso: '<path d="M5.500 9.500 9.500 5.500M9.200 5.200a1.900 1.900 0 1 1 2-3 1.900 1.900 0 1 1 1.600 2.700 1.900 1.900 0 0 1-3 1.400M5.200 9.200a1.900 1.900 0 1 0-3 2 1.900 1.900 0 1 0 2.700 1.600 1.900 1.900 0 0 0 1.400-3"/>',
  estados:
    '<rect x="1.500" y="2" width="5" height="4" rx="1"/><rect x="9.500" y="10" width="5" height="4" rx="1"/><path d="M6.500 4H12v5.500M10 7.500l2 2 2-2M4 6v6h5"/>',
  "chave-cheia": '<path d="M8 3.200 12.800 8 8 12.800 3.200 8z" fill="currentColor"/>',
  pausa: '<path d="M4.500 3h2.500v10H4.500zM9 3h2.500v10H9z" fill="currentColor"/>',
  gravar: '<circle cx="8" cy="8" r="4.300" fill="currentColor"/>',
  principio: '<path d="M3.500 3v10M12.500 3.500 6 8l6.500 4.500z" fill="currentColor"/>',
  "mais-opcoes": '<path d="M3 8h.01M8 8h.01M13 8h.01" stroke-width="2.400"/>',
  aviso: '<path d="M8 2.200 14.500 13.500h-13zM8 6.500v3.300M8 11.700v.01"/>',
  visto: '<path d="m3 8.500 3.300 3.300L13 5"/>',
  ecra: '<path d="M1.500 3h13v8.500h-13zM5.500 14h5"/>',
  painel: '<path d="M2 3h12v10H2z"/><path d="M2 6h12"/>',
  barra:
    '<rect x="1.500" y="5.500" width="13" height="5" rx="2.500"/><path d="M4 8h5" stroke-width="2.500"/>',
  janela: '<path d="M2 3h12v10H2zM2 6h12M11.500 4.500h.01"/>',
  linha: '<path d="M1.500 5h3.500v6H1.500zM6.300 5h3.500v6H6.300zM11 5h3.500v6H11z"/>',
  coluna: '<path d="M5 1.500h6V5H5zM5 6.300h6v3.500H5zM5 11h6v3.500H5z"/>',
  margens:
    '<path d="M1.500 1.500h13v13h-13z"/><path d="M4.500 4.500h7v7h-7z" stroke-dasharray="2 1.500"/>',
  centro: '<path d="M5 6h6v4H5zM8 1.500V4M8 12v2.500M1.500 8H3M13 8h1.500"/>',
  lista: '<path d="M5.500 4H14M5.500 8H14M5.500 12H14M2.500 4h.01M2.500 8h.01M2.500 12h.01"/>',
  separadores: '<path d="M1.500 5.500h13v8h-13zM1.500 5.500v-3H6v3M6 3.500h4v2"/>',
  deslizar: '<path d="M1.500 8h13"/><circle cx="6" cy="8" r="2.300" fill="currentColor"/>',
  campo: '<path d="M1.500 4.500h13v7h-13zM4 6.500v3"/>',
  interruptor:
    '<rect x="1.500" y="4.500" width="13" height="7" rx="3.500"/><circle cx="11" cy="8" r="1.800" fill="currentColor"/>',
  seletor: '<path d="M1.500 4.500h13v7h-13zM9.500 7l1.500 1.800L12.500 7"/>',
  aparelhos: '<path d="M1.500 3h9v7h-9zM4 13h4M12 6h2.500v7.500H12z"/>',
  telemovel: '<rect x="4.500" y="1.500" width="7" height="13" rx="1.500"/><path d="M7 12.500h2"/>',
  servidor: '<path d="M2 2.500h12v4.500H2zM2 9h12v4.500H2zM4.500 4.800h.01M4.500 11.300h.01"/>',
  arame:
    '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c-4 3.500-4 8.500 0 12M8 2c4 3.500 4 8.500 0 12"/>',
  solido: '<circle cx="8" cy="8" r="6" fill="currentColor"/>',
  textura:
    '<circle cx="8" cy="8" r="6"/><path d="M8 2v12a6 6 0 0 1-6-6h12a6 6 0 0 0-6-6z" fill="currentColor"/>',
  completo:
    '<circle cx="8" cy="8" r="6"/><path d="M11 3.200A6 6 0 0 1 4 12.500 8 8 0 0 0 11 3.200z" fill="currentColor"/>',
  ajustar: '<path d="M2 3v10M14 3v10M4.500 8h7M6.500 6l-2 2 2 2M9.500 6l2 2-2 2"/>',
  isolar: '<path d="M2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3M5.500 5.500h5v5h-5z"/>',
  procurar: '<circle cx="7" cy="7" r="4.500"/><path d="m10.500 10.500 3.500 3.500"/>',
  definicoes:
    '<path d="M2 4.500h7M12 4.500h2M2 11.500h2M7 11.500h7"/><circle cx="10.500" cy="4.500" r="1.700"/><circle cx="5.500" cy="11.500" r="1.700"/>',
  exportar: '<path d="M8 10V2M5 5l3-3 3 3M2.500 9v4.500h11V9"/>',
  guardar: '<path d="M2.500 2.500h9l2 2v9h-11zM5 2.500V6h5V2.500M5 13.500V9.500h6v4"/>',
  sinal:
    '<path d="M5 8h6"/><circle cx="3.500" cy="8" r="1.700"/><path d="m9 5.500 2.500 2.500L9 10.500M13.500 4v8"/>',
  telemovel: '<rect x="4.500" y="1.500" width="7" height="13" rx="1.500"/><path d="M7 12.500h2"/>',
  app: '<rect x="2" y="3" width="12" height="10" rx="1.500"/><path d="M2 6h12"/>',
  fora: '<path d="M9 2.500h4.500V7M13.500 2.500 7.500 8.500M11.500 9.500v4h-9v-9h4"/>',
  aviso: '<path d="M8 2 14.500 13.500h-13zM8 6.500v3.500M8 11.700v.3"/>',
};
export const ICONE_DE_TIPO = {
  No: "no",
  Animador: "animador",
  ArvoreDeAnimacao: "estados",
  PesNoChao: "pes",
  MaoAgarra: "mao",
  OlharPara: "olho",
  Ragdoll: "queda",
  No3D: "no3d",
  No2D: "no3d",
  Sprite2D: "imagem",
  Painel9Partes2D: "painel",
  SpriteAnimado2D: "sprite",
  Forma2D: "malha",
  Poligono2D: "malha",
  Camara2D: "camara",
  Paralaxe2D: "no3d",
  Ambiente2D: "ambiente",
  Luz2D: "luz",
  LuzDirecional2D: "sol",
  OclusorLuz2D: "luz",
  Mapa2D: "terreno",
  Texto2D: "texto",
  Dialogo2D: "texto",
  Linha2D: "rasto",
  Rasto2D: "rasto",
  Particulas2D: "particulas",
  Caminho2D: "caminho",
  SeguirCaminho2D: "caminho",
  Marcador2D: "no3d",
  CorpoFixo2D: "fisica",
  CorpoDinamico2D: "fisica",
  CorpoAnimado2D: "fisica",
  Personagem2D: "personagem",
  Inimigo2D: "inimigo",
  Area2D: "area",
  FormaColisao2D: "area",
  Junta2D: "junta",
  MaoDoRato2D: "mao",
  Raio2D: "raio",
  Projetil2D: "projetil",
  Som2D: "som",
  Navegacao2D: "navegacao",
  Gerador: "gerador",
  Malha: "malha",
  Modelo: "modelo",
  Cabelo: "cabelo",
  Terreno: "terreno",
  Dispersao: "dispersao",
  MultiMalha: "dispersao",
  Relva: "dispersao",
  Agua: "agua",
  Liquido: "agua",
  Particulas: "particulas",
  NevoaRasteira: "nevoa",
  Fumo: "nevoa",
  Fogo: "fogo",
  Agitador: "agitador",
  Vento: "vento",
  Inimigo: "inimigo",
  Multidao: "inimigo",
  Navegacao: "navegacao",
  Escada: "escada",
  Ligacao: "saltar",
  Projetil: "projetil",
  Sol: "sol",
  LuzPonto: "luz",
  LuzFoco: "foco",
  SondaDeReflexo: "sonda",
  Decalque: "decalque",
  Rasto: "rasto",
  Sprite: "sprite",
  Bocados: "bocados",
  Ambiente: "ambiente",
  Camara: "camara",
  CorpoFixo: "corpo",
  CorpoDinamico: "dinamico",
  CorpoAnimado: "animado",
  Personagem: "personagem",
  Area: "area",
  FormaColisao: "area",
  PrenderOsso: "osso",
  Som: "som",
  Temporizador: "tempo",
  Letreiro: "letreiro",
  Botao: "botao",
  Junta: "junta",
  MaoDoRato: "mao",
  Habitat: "dispersao",
};
export function icone(nome) {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${I[nome] ?? I.no}</svg>`;
  return t.content.firstChild;
}
export const botao = (texto, fn, { icone: ic, classe = "", dica, premido, desligado } = {}) =>
  el(
    "button.bt" + (texto ? "" : ".so"),
    {
      type: "button",
      class: classe,
      title: dica,
      "aria-label": texto ? null : dica,
      "aria-pressed": premido === undefined ? null : String(premido),
      disabled: !!desligado,
      onclick: fn,
    },
    ic && icone(ic),
    texto,
  );

// ---------- avisos ----------
export function avisar(texto, tipo = "") {
  const c = el("div.aviso-caixa", { class: tipo }, String(texto?.message ?? texto));
  document.querySelector("#avisos").append(c);
  while (document.querySelector("#avisos").children.length > 4)
    document.querySelector("#avisos").firstChild.remove();
  setTimeout(() => c.remove(), tipo === "erro" ? 9000 : 3500);
}
/** Corre fn e mostra o erro, se houver. */
export const tenta =
  (fn) =>
  async (...a) => {
    try {
      return await fn(...a);
    } catch (e) {
      console.error(e);
      avisar(e, "erro");
    }
  };

// ---------- menus ----------
let aberto = null;
export function fecharMenu() {
  aberto?.remove();
  aberto = null;
}
/** itens: [{ texto, icone, tecla, fn, perigo, desligado, marcado } | "-"]. marcado (sim ou não): um interruptor, com o visto à esquerda. */
export function menu(itens, x, y, { largura } = {}) {
  fecharMenu();
  const antes = document.activeElement;
  const m = (aberto = el(
    "div.menu",
    { role: "menu", style: largura ? { width: largura + "px" } : {} },
    itens.filter(Boolean).map((i) =>
      i === "-"
        ? el("hr")
        : el(
            "button",
            {
              type: "button",
              role: i.marcado === undefined ? "menuitem" : "menuitemcheckbox",
              "aria-checked": i.marcado === undefined ? null : String(!!i.marcado),
              class: i.perigo ? "perigo" : "",
              title: i.dica,
              disabled: !!i.desligado,
              onclick: () => {
                fecharMenu();
                antes?.focus?.();
                tenta(i.fn)();
              },
            },
            i.marcado !== undefined
              ? el("span.visto", { "aria-hidden": "true" }, i.marcado && icone("visto"))
              : i.icone && icone(i.icone),
            el("span.cresce", i.texto),
            i.tecla && el("span.tecla", i.tecla),
          ),
    ),
  ));
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 4)) + "px";
  m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 4)) + "px";
  const bs = () => [...m.querySelectorAll("button:not(:disabled)")];
  bs()[0]?.focus();
  m.addEventListener("keydown", (e) => {
    const l = bs();
    const i = l.indexOf(document.activeElement);
    if (e.key === "ArrowDown") l[(i + 1) % l.length]?.focus();
    else if (e.key === "ArrowUp") l[(i - 1 + l.length) % l.length]?.focus();
    else if (e.key === "Escape") {
      fecharMenu();
      antes?.focus?.();
    } else if (e.key.length === 1)
      l.find(
        (b, k) => k > i && b.textContent.toLowerCase().startsWith(e.key.toLowerCase()),
      )?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
}
export const menuDe = (alvo, itens, o) => {
  const r = alvo.getBoundingClientRect();
  menu(itens, r.left, r.bottom + 2, o);
};
addEventListener(
  "pointerdown",
  (e) => {
    if (aberto && !aberto.contains(e.target)) fecharMenu();
  },
  true,
);
addEventListener("blur", fecharMenu);

// ---------- diálogos ----------
/** Mostra um diálogo. conteudo(fechar) devolve os elementos. Resolve com o valor dado a fechar(valor). */
export function dialogo(titulo, conteudo, { largo = false, pe = null } = {}) {
  return new Promise((ok) => {
    const d = el("dialog", { class: largo ? "largo" : "", "aria-label": titulo });
    let valor = null;
    const fechar = (v = null) => {
      valor = v;
      d.close();
    };
    d.addEventListener("close", () => {
      d.remove();
      ok(valor);
    });
    d.append(
      el(
        "div.dentro-dlg",
        el("h1", titulo),
        el("div.conteudo", conteudo(fechar, d)),
        el("div.pe", pe ? pe(fechar, d) : botao("Fechar", () => fechar(), { classe: "cheio" })),
      ),
    );
    document.body.append(d);
    d.showModal();
  });
}
/** campos: [{ nome, rotulo, tipo: "texto"|"numero"|"opcoes"|"sim"|"lista"|"area", valor, opcoes, ajuda, obrigatorio }] */
export function perguntar(titulo, campos, { botao: b = "Está bem", texto = null } = {}) {
  return new Promise((ok) => {
    const d = el("dialog", { "aria-label": titulo });
    let valor = null;
    const f = el("form", {
      onsubmit: (e) => {
        e.preventDefault();
        valor = {};
        for (const c of campos) {
          const i = f.elements[c.nome];
          valor[c.nome] =
            c.tipo === "sim" ? i.checked : c.tipo === "numero" ? Number(i.value) : i.value;
        }
        d.close();
      },
    });
    f.append(
      el("h1", titulo),
      el(
        "div.conteudo",
        texto && el("p", texto),
        campos.map((c) => {
          if (c.tipo === "opcoes")
            return el(
              "fieldset",
              { style: { border: 0, padding: 0, margin: 0 } },
              el("legend", { style: { "font-weight": 600, "padding-bottom": "6px" } }, c.rotulo),
              el(
                "div.escolhas",
                c.opcoes.map((o) =>
                  el(
                    "label.escolha",
                    el("input", {
                      type: "radio",
                      name: c.nome,
                      value: o.valor,
                      defaultChecked: o.valor === c.valor,
                    }),
                    el("strong", o.texto),
                    o.ajuda && el("small", o.ajuda),
                  ),
                ),
              ),
            );
          if (c.tipo === "sim")
            return el(
              "label",
              { style: { display: "flex", gap: "8px", "align-items": "center" } },
              el("input", { type: "checkbox", name: c.nome, defaultChecked: !!c.valor }),
              el("span", c.rotulo, c.ajuda && el("small.fraco", " " + c.ajuda)),
            );
          const i =
            c.tipo === "lista"
              ? el(
                  "select.campo",
                  { name: c.nome },
                  c.opcoes.map((o) =>
                    el(
                      "option",
                      { value: o.valor ?? o, selected: (o.valor ?? o) === c.valor },
                      o.texto ?? o,
                    ),
                  ),
                )
              : c.tipo === "area"
                ? el("textarea.campo", { name: c.nome, value: c.valor ?? "", rows: c.linhas ?? 4 })
                : el("input.campo", {
                    name: c.nome,
                    type: c.tipo === "numero" ? "number" : "text",
                    step: "any",
                    value: c.valor ?? "",
                    required: !!c.obrigatorio,
                    autocomplete: "off",
                    spellcheck: false,
                  });
          return el("label.linha-campo", el("span", c.rotulo), i, c.ajuda && el("small", c.ajuda));
        }),
      ),
      el(
        "div.pe",
        botao("Cancelar", () => d.close(), { classe: "cheio" }),
        el("button.bt.forte", { type: "submit" }, b),
      ),
    );
    d.append(f);
    d.addEventListener("close", () => {
      d.remove();
      ok(valor);
    });
    document.body.append(d);
    d.showModal();
    const p = f.querySelector("input.campo, textarea");
    p?.focus();
    p?.select?.();
  });
}
/** Devolve o valor do botão escolhido, ou null. */
export const confirmar = (titulo, texto, botoes) =>
  dialogo(titulo, () => [el("p", texto)], {
    pe: (fechar) => [
      botao("Cancelar", () => fechar(null), { classe: "cheio" }),
      ...botoes.map((b) =>
        botao(b.texto, () => fechar(b.valor), {
          classe: b.perigo ? "cheio perigo" : b.forte ? "forte" : "cheio",
        }),
      ),
    ],
  });

/** Uma divisória que se arrasta. mudar(px) recebe quanto o rato andou desde o início. */
export function puxador(direcao, comecar, mudar) {
  const p = el("div.puxa." + direcao, {
    role: "separator",
    "aria-orientation": direcao === "v" ? "vertical" : "horizontal",
  });
  p.addEventListener("pointerdown", (e) => {
    const x = e.clientX;
    const y = e.clientY;
    const ini = comecar();
    p.setPointerCapture(e.pointerId);
    document.body.classList.add("a-puxar");
    for (const f of document.querySelectorAll("iframe")) f.style.pointerEvents = "none";
    const m = (k) => mudar(ini, direcao === "v" ? k.clientX - x : k.clientY - y);
    p.addEventListener("pointermove", m);
    p.addEventListener(
      "lostpointercapture",
      () => {
        p.removeEventListener("pointermove", m);
        for (const f of document.querySelectorAll("iframe")) f.style.pointerEvents = "";
      },
      { once: true },
    );
  });
  return p;
}
export const lembrar = {
  ler: (k, s) => {
    try {
      return JSON.parse(localStorage.getItem("oficina." + k)) ?? s;
    } catch {
      return s;
    }
  },
  por: (k, v) => {
    try {
      localStorage.setItem("oficina." + k, JSON.stringify(v));
    } catch {
      /* cheio */
    }
  },
};
export const nomeDe = (c) => c.split("/").at(-1);
export const extDe = (c) =>
  c.endsWith(".cena.json")
    ? "cena"
    : nomeDe(c).includes(".")
      ? nomeDe(c).split(".").at(-1).toLowerCase()
      : "";
