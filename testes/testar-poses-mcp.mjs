// A ferramenta oficina_animacao: uma IA vê os ossos, faz uma animação e confere-a numa imagem.
//   node testes/testar-poses-mcp.mjs [pasta para as imagens, ou -]
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { correrPartes, criarNo, escreverCenas, pasta, verifica } from "./jogo-de-prova.mjs";
import { Filho } from "../programa/nucleo/filho.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const [, , fotos] = process.argv;
const CENA = "cenas/boneco.cena.json";
copyFileSync(
  join(aqui, "../motores/GameEngine/exemplos/blender/robo.glb"),
  join(pasta, "recursos/robo.glb"),
);
escreverCenas({ boneco: [criarNo("Modelo", "Boneco", { ficheiro: "recursos/robo.glb" })] });

async function provarFerramenta() {
  const oficina = new Filho("oficina", join(aqui, "../programa/nucleo/mcp.mjs"));
  /** @param {string} ferramenta @param {object} dados */
  const chamar = async (ferramenta, dados) => {
    const resposta = await oficina.chamar(ferramenta, { projeto: pasta, cena: CENA, ...dados });
    const textos = resposta.content.filter(({ type }) => type === "text");
    return {
      mal: !!resposta.isError,
      texto: textos.map(({ text }) => text).join("\n"),
      imagem: resposta.content.find(({ type }) => type === "image")?.data,
    };
  };
  const animar = (dados) => chamar("oficina_animacao", { no: "Boneco", ...dados });

  const lido = await animar({});
  verifica(
    "diz as animações e os ossos",
    /andar \(1 s\).*braco_e < tronco/s.test(lido.texto),
    lido,
  );

  const poses = [
    { osso: "braco_e", t: 0, repouso: true },
    { osso: "braco_e", t: 0.5, repouso: true, rodar: [0, 0, 100] },
  ];
  const feita = await animar({ animacao: "acenar", duracao: 1, poses });
  verifica(
    "faz uma animação nova",
    !feita.mal && /1\.00 s, mudei braco_e/.test(feita.texto),
    feita,
  );
  const [boneco] = JSON.parse(readFileSync(join(pasta, CENA), "utf8")).raiz.filhos;
  const { ficheiro } = boneco.props;
  verifica(
    "e o nó passa a usar o ficheiro novo",
    ficheiro === "recursos/robo-animado.glb",
    ficheiro,
  );
  const chaves = await animar({ animacao: "acenar" });
  verifica("vê as chaves dela", chaves.texto.includes("braco_e: 0, 0.5, 1"), chaves);

  const ver = (t) =>
    chamar("oficina_ver", { no: "Boneco", animacao: { no: "Boneco", nome: "acenar", t } });
  const parado = await ver(0);
  const levantado = await ver(0.5);
  verifica("oficina_ver mostra o boneco num instante", !!levantado.imagem, levantado.texto);
  verifica("e a pose muda com o instante", parado.imagem !== levantado.imagem);
  verifica("sem erros na consola", levantado.texto.includes("0 erros"), levantado.texto);
  if (fotos && fotos !== "-")
    writeFileSync(join(fotos, "poses-mcp.png"), Buffer.from(levantado.imagem, "base64"));

  const semNome = await chamar("oficina_ver", { animacao: { no: "Boneco", nome: "voar", t: 0 } });
  verifica(
    "um nome errado diz as que há",
    semNome.mal && /Há: .*andar/.test(semNome.texto),
    semNome,
  );
  const semOsso = await animar({ animacao: "acenar", poses: [{ osso: "cauda", t: 0 }] });
  verifica("um osso errado diz os que há", semOsso.mal && /braco_e/.test(semOsso.texto), semOsso);
  oficina.fechar?.();
}

await correrPartes({ ferramenta: provarFerramenta });
