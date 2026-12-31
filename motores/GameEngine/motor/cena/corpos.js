// Os nós com corpo na física. Cada um está no seu ficheiro: os que não pensam e o Personagem.
import { CorpoQueBoia } from "./visuais.js";
import { CorpoDinamico } from "./corpos-fisicos.js";

export { CorpoFixo, CorpoDinamico, CorpoAnimado, Area, FormaColisao } from "./corpos-fisicos.js";
export { Personagem } from "./personagem.js";

CorpoQueBoia.classe = CorpoDinamico;
