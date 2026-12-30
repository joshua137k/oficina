// Jogo 2D feito com cenas (pasta cenas/) e guiões (pasta guioes/). Abre-o na Oficina para o editar.
import { correrProjeto } from "./motor/cena/index.js";

await correrProjeto({ cena: new URLSearchParams(location.search).get("cena") });
