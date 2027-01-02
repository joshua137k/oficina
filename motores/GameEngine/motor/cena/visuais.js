// Os nós que se veem, cada um no seu ficheiro: malhas, modelos, luzes, ambiente, câmara, partículas e água.

export * from "./materiais.js";
export { malhaDe, Malha, ligarContactos } from "./malha.js";
export { Modelo } from "./modelo.js";
export { LuzPonto, LuzFoco, Sol } from "./luzes.js";
export { Ambiente, ESTILOS_AMBIENTE } from "./ambiente.js";
export { Camara } from "./camara.js";
export { Particulas } from "./particulas.js";
export { CorpoQueBoia, Agua } from "./agua.js";
