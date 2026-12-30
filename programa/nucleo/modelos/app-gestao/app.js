// NOME_DA_APP: onde a app começa. Os ecrãs estão em ecras/, o que ela guarda em dados.js, e as peças em pecas/.
import { criar } from "./pecas/base.js";
import { Navegacao } from "./pecas/navegacao.js";
import { prepararDados } from "./dados.js";
import { desenharArtigo, desenharArtigoNovo } from "./ecras/artigo.js";
import { desenharArtigos } from "./ecras/artigos.js";
import { desenharDefinicoes, lembrarAspeto } from "./ecras/definicoes.js";
import { desenharMovimentos } from "./ecras/movimentos.js";

const NOME = "NOME_DA_APP";
const palco = document.querySelector("#ecra");

/**
 * Troca o ecrã por uma mensagem de erro, com um botão para voltar a tentar.
 *
 * @param {Error} erro
 */
function falhou(erro) {
  console.error(erro);
  palco.replaceChildren(
    criar("h1", {}, "A app não conseguiu continuar"),
    criar("p", {}, erro.message),
    criar("button", { type: "button", onclick: () => location.reload() }, "Tentar outra vez"),
  );
}

try {
  await prepararDados();
  await lembrarAspeto();
  const navegacao = new Navegacao({
    menu: document.querySelector("#menu"),
    palco,
    nome: NOME,
    aoFalhar: falhou,
    ecras: [
      { endereco: "artigos", menu: "Artigos", desenhar: () => desenharArtigos(navegacao) },
      { endereco: "artigos/novo", desenhar: () => desenharArtigoNovo(navegacao) },
      { endereco: "artigos/:id", desenhar: (partes) => desenharArtigo(navegacao, partes) },
      { endereco: "movimentos", menu: "Movimentos", desenhar: () => desenharMovimentos(navegacao) },
      { endereco: "definicoes", menu: "Definições", desenhar: desenharDefinicoes },
    ],
  });
  await navegacao.mudar();
} catch (erro) {
  falhou(erro);
}
