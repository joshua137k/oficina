// Peças prontas para jogos. Todas são opcionais:
//   import { criarAcaso, masmorra, criarEfeitos } from "./motor/extras/index.js";
export { criarAcaso, semear } from "./acaso.js";
export { criarRuido } from "./ruido.js";
export { masmorra, caverna, labirinto, plataformas, distancias } from "./gerar.js";
export { caminho, visivel, simplificar, criarGrelha3D } from "./caminhos.js";
export { criarNavegacao } from "./navegacao.js";
export { criarTerreno } from "./terreno.js";
export { criarAgenda, criarTremor, criarMaquina, curvas, lerpCor } from "./tempo.js";
export { criarGuardados } from "./guardar.js";
export { criarEfeitos } from "./efeitos.js";
export { Particulas2D, Particulas3D, ParticulasImagem, ParticulasPlaca } from "./particulas.js";
export { IMAGENS as IMAGENS_DE_PARTICULAS } from "./imagens-de-particulas.js";
export * as texturas from "./texturas.js";
export { Raytracer } from "./raytracing.js";
export { criarGravador } from "./exportar.js";
export { criarProgressivo } from "./progressivo.js";
export { criarCascata, materialCascata, materialAgua, malhaCascata } from "./agua.js";
export { criarRasto } from "./rasto.js";
