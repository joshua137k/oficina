// A ferramenta oficina_animacao do MCP: ver e mudar as animações de um modelo, osso a osso.
import * as Cenas from "./cenas.mjs";
import * as P from "./projetos.mjs";
import { mudarAnimacao, verAnimacoes } from "./poses.mjs";

/**
 * O ficheiro do modelo, dito diretamente ou por um nó de uma cena.
 * @param {object} projeto
 * @param {{ modelo?: string, cena?: string, no?: string }} pedido
 */
function acharModelo(projeto, { modelo, cena, no }) {
  if (modelo) return { ficheiro: modelo, daCena: null };
  if (!cena || !no) throw new P.Erro("diz «modelo» (o .glb), ou «cena» e «no»");
  const lida = Cenas.lerCena(projeto, cena);
  const ficheiro = Cenas.achar(lida.cena, no).no.props?.ficheiro;
  if (!ficheiro) throw new P.Erro(`«${no}» não é um Modelo com ficheiro`);
  return { ficheiro, daCena: lida };
}

/**
 * @param {{ animacoes: Record<string, number>, ossos: { nome: string, pai: string | null }[], chaves: Record<string, number[]> | null }} visto
 */
function emTexto({ animacoes, ossos, chaves }) {
  const linhas = [
    `Animações: ${
      Object.entries(animacoes)
        .map(([nome, duracao]) => `${nome} (${duracao} s)`)
        .join(", ") || "nenhuma"
    }`,
    `Ossos (osso < pai): ${ossos.map(({ nome, pai }) => (pai ? `${nome} < ${pai}` : nome)).join(", ")}`,
  ];
  for (const [osso, tempos] of Object.entries(chaves ?? {})) {
    const poucas = tempos.length <= 12;
    linhas.push(
      `  ${osso}: ${poucas ? tempos.join(", ") : `${tempos.length} chaves, de ${tempos[0]} a ${tempos.at(-1)} s`}`,
    );
  }
  return linhas.join("\n");
}

export const FERRAMENTA_DE_ANIMACAO = {
  d:
    "Vê ou muda as animações de um modelo .glb, osso a osso. Sem «poses»: diz as animações, os ossos e, com «animacao», as chaves dela. " +
    "Com «poses»: muda essa animação, ou faz uma nova (com «duracao», ou «de» para começar como cópia de outra). " +
    "Cada pose: {osso, t: segundos, rodar:[x,y,z] graus a mais nos eixos do modelo (X lado, Y cima, Z frente), mover:[x,y,z], repouso:true (parte da pose de repouso), tirar:true (tira a chave), alcance: segundos à volta que acompanham, ou 'tudo'}. " +
    "Por omissão, numa gravação o alcance é 0.25 s; nas outras muda só essa chave. O original não muda: nasce um «-animado.glb», e com «cena» e «no» o nó passa a usá-lo. " +
    "Confere sempre com oficina_ver e animacao:{no, nome, t}.",
  p: {
    projeto: { type: "string", description: "Nome, pasta ou id do projeto" },
    modelo: { type: "string", description: "O .glb, por exemplo recursos/heroi.glb" },
    cena: { type: "string" },
    no: { type: "string", description: "O nó Modelo, em vez de «modelo»" },
    animacao: { type: "string" },
    de: { type: "string", description: "Começa como uma cópia desta animação" },
    duracao: { type: "number", description: "Segundos" },
    poses: { type: "array", items: { type: "object" } },
  },
  r: ["projeto"],
  /** @param {object} pedido @returns {Promise<string>} */
  async f(pedido) {
    const projeto = P.achar(pedido.projeto);
    const { ficheiro, daCena } = acharModelo(projeto, pedido);
    const { animacao, de, duracao, poses } = pedido;
    if (!poses) return emTexto(await verAnimacoes(projeto, ficheiro, animacao));
    if (!animacao) throw new P.Erro("diz «animacao», o nome da que mudas ou da nova");
    const feita = await mudarAnimacao(projeto, ficheiro, { animacao, de, duracao, poses });
    const linhas = [
      `«${animacao}» gravada em ${feita.caminho}: ${feita.duracao.toFixed(2)} s, mudei ${feita.mudados.join(", ") || "nenhum osso"}.`,
    ];
    if (daCena && feita.caminho !== ficheiro) {
      const props = { ficheiro: feita.caminho };
      const { cena } = Cenas.mudar(daCena.cena, [{ op: "definir", no: pedido.no, props }]);
      Cenas.gravarCena(projeto, pedido.cena, cena, daCena.marca);
      linhas.push(`O nó «${pedido.no}» passou a usar esse ficheiro.`);
    } else if (feita.caminho !== ficheiro) {
      linhas.push("Os nós das cenas ainda usam o ficheiro antigo: muda-lhes «ficheiro».");
    }
    return linhas.join("\n");
  },
};
