// Os nós de ecrã (menus, letreiros, botões): a lista deles. Cada grupo está em interface-*.js.
import { Ecra, Painel, Linha, Coluna, Grelha, Margens, Centro } from "./interface-caixas.js";
import { Texto, Imagem, Botao, Barra, Lista, Separadores } from "./interface-pecas.js";
import { Janela } from "./interface-janela.js";
import { Deslizar, CampoDeTexto, Interruptor, Seletor } from "./interface-campos.js";
import { Seguidor3D, Repetidor, Cor, Carta, Tabela, TextoRico } from "./interface-extras.js";

export { interfaceDaArvore, linhasDaLegenda, lugarDe, NoDeInterface } from "./interface-base.js";
export { TEMA, porTema, escalaDoEcra } from "./interface-tema.js";
export { Ecra, Painel, Linha, Coluna, Grelha, Margens, Centro } from "./interface-caixas.js";
export { Texto, Imagem, Botao, Barra, Lista, Separadores } from "./interface-pecas.js";
export { Deslizar, CampoDeTexto, Interruptor, Seletor } from "./interface-campos.js";
export { Seguidor3D, Repetidor, Cor, Carta, Tabela, TextoRico } from "./interface-extras.js";
export { Janela } from "./interface-janela.js";

/** Os tipos deste ficheiro, pela ordem do menu «Juntar nó». */
export const TIPOS_DE_INTERFACE = {
  Ecra,
  Painel,
  Texto,
  TextoRico,
  Imagem,
  Botao,
  Barra,
  Janela,
  Linha,
  Coluna,
  Grelha,
  Margens,
  Centro,
  Lista,
  Separadores,
  Deslizar,
  CampoDeTexto,
  Interruptor,
  Seletor,
  Seguidor3D,
  Repetidor,
  Cor,
  Carta,
  Tabela,
};
