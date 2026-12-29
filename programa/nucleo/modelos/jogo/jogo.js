// O jogo é feito de cenas (pasta cenas/) e guiões (pasta guioes/). Abre-o na Oficina para o editar.
import { correrProjeto } from "./motor/cena/index.js";

// ?cena=cenas/outra.cena.json abre outra cena (é assim que o editor joga a cena aberta)
await correrProjeto({ cena: new URLSearchParams(location.search).get("cena") });
