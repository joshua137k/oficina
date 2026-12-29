// Ícones desenhados em SVG: iguais em todos os sistemas (os emoji não são) e sem ficheiros.

// "f:" no início = preenchido; senão é traço
const CAMINHOS = {
  jogar: "f:M7 4.5v15l13-7.5z",
  pausa: "f:M6 4h4v16H6zM14 4h4v16h-4z",
  casa: "M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10",
  repetir: "M20 12a8 8 0 1 1-2.4-5.7M20 3v5h-5",
  voltar: "M15 4l-8 8 8 8",
  fechar: "M5 5l14 14M19 5L5 19",
  definicoes:
    "M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z",
  info: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 11v6M12 7.5v.5",
  som: "M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a9 9 0 0 1 0 12",
  ecra: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5",
  coracao:
    "f:M12 21C5 16 2.500 12.500 2.500 8.500C2.500 5.500 4.800 3.500 7.500 3.500c2 0 3.500 1 4.500 2.700 1-1.700 2.500-2.700 4.500-2.700 2.700 0 5 2 5 5 0 4-2.500 7.500-9.500 12.500z",
  moeda:
    "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7.5v9M9.5 9.5h3.5a1.5 1.5 0 0 1 0 3h-2a1.5 1.5 0 0 0 0 3h3.500",
  cristal: "f:M7 3h10l5 6-10 12L2 9z",
  raio: "f:M13 2L4 14h6l-1 8 9-12h-6z",
  trofeu:
    "M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a4 4 0 0 0 4 4M17 6h3v1a4 4 0 0 1-4 4M12 14v3M8 21h8M9 21l.5-4h5l.500 4",
  relogio: "M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18zM12 7v5l4 2",
  mapa: "M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15",
  dado: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 8v.1M16 8v.1M12 12v.1M8 16v.1M16 16v.1",
  sol: "M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2",
  asa: "M3 15c8 0 14-3 18-10-1 9-6 14-13 14M3 15c3 0 5-1 7-3M8 19c3-1 6-3 7-6",
  saltar: "M5 13l7-7 7 7M5 19l7-7 7 7",
  disparar: "M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM12 2v5M12 17v5M2 12h5M17 12h5",
  bola: "f:M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14z",
  rodar: "M4 12a8 8 0 0 1 14-5l2 2M20 4v5h-5M20 12a8 8 0 0 1-14 5l-2-2M4 20v-5h5",
  picareta: "M4 9c5-6 11-6 16 0M12 5v3M12.500 8L6 20",
  bloco: "M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9",
  pessoas:
    "M9 5a3.500 3.500 0 1 1 0 7 3.500 3.500 0 0 1 0-7zM3 20c0-3.500 2.500-5.500 6-5.500s6 2 6 5.500M16 6a3 3 0 0 1 0 6M17.500 15c2.300.6 3.500 2.400 3.500 5",
  certo: "M4 12.500l5 5L20 6.500",
  cadeado: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3",
  estrela: "f:M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.9 6.4 20l1.3-6.2L3 9.5l6.3-.7z",
  espada: "M20 4l-9.500 9.500M20 4v4.500L12 16M20 4h-4.500L8 12M6 11l7 7M9 15l-5 5",
  escudo: "M12 3l8 3v6c0 5-3.500 7.800-8 9-4.500-1.200-8-4-8-9V6z",
  pocao: "M9 3h6M10 3v5l-4.500 8.500A3 3 0 0 0 8 21h8a3 3 0 0 0 2.500-4.500L14 8V3M7.500 14h9",
  fogo: "M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2.500 1.500-4 2.500-5 .3 2 1 2.800 2 3 .8-3-.5-6 1.500-9z",
  gelo: "M12 2v20M3.300 7l17.400 10M20.700 7L3.300 17M9 4l3 3 3-3M9 20l3-3 3 3",
  mochila: "M8 7V6a4 4 0 0 1 8 0v1M6 21V11a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v10zM9 21v-6h6v6M9 11h6",
};

/** icone("jogar") -> texto SVG com o tamanho do texto à volta e a cor atual. */
export function icone(nome) {
  let d = CAMINHOS[nome];
  if (!d) return "";
  const cheio = d.startsWith("f:");
  if (cheio) d = d.slice(2);
  const estilo = cheio
    ? 'fill="currentColor"'
    : 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
  return `<svg class="ui-icone" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" ${estilo}><path d="${d}"/></svg>`;
}

/** Um cubo visto de canto, para ícones de blocos. */
export function cubo(cor) {
  return `<svg class="ui-cubo" viewBox="0 0 24 24" aria-hidden="true">
<path d="M12 2l9 5-9 5-9-5z" fill="${cor}"/><path d="M12 2l9 5-9 5-9-5z" fill="#fff" opacity=".25"/>
<path d="M3 7l9 5v10l-9-5z" fill="${cor}"/><path d="M3 7l9 5v10l-9-5z" fill="#000" opacity=".18"/>
<path d="M21 7l-9 5v10l9-5z" fill="${cor}"/><path d="M21 7l-9 5v10l9-5z" fill="#000" opacity=".4"/></svg>`;
}

export const nomesDeIcones = Object.keys(CAMINHOS);
