// Os materiais partilhados, no Inspetor: ficheiros .material.json que várias peças usam.
// Gravam-se sozinhos, como o tema.
import { api, botao, el, icone, menuDe, nomeDe, perguntar, tenta } from "./base.js";
import { E, doc, existe, infoDe, lerFicheiros, nomeNovo, valorDe } from "./estado.js";
import { gravarDepois, lerTema } from "./tema.js";

const FIM = ".material.json";
const OS_OUTROS = "*";

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * O material partilhado deste nó, ou "".
 * @param {object} no
 * @param {object} info O que infoDe() diz do nó.
 * @returns {string}
 */
export function materialDo(no, info) {
  if (!("material" in (info.props ?? {})) || !E.tipos?.material) return "";
  return no.props?.material ?? info.props.material ?? "";
}

/**
 * Todos os materiais partilhados que o nó usa: o de uma Malha, ou os da tabela de um Modelo.
 * @param {object} no
 * @param {object} info
 * @returns {string[]}
 */
export function materiaisDo(no, info) {
  const tabela = no.props?.materiais ?? info.props?.materiais ?? {};
  return [...new Set([materialDo(no, info), ...Object.values(tabela)].filter(Boolean))];
}

/**
 * Pergunta o nome e grava um material novo em recursos/.
 * @param {string} sugestao
 * @param {() => Promise<Record<string, unknown>> | Record<string, unknown>} lerValores Pedidos só
 *   depois de haver nome. Só se escreve o que não for o valor de origem.
 * @returns {Promise<string | null>} O ficheiro, ou null se desistiu.
 */
async function gravarMaterial(sugestao, lerValores) {
  const resposta = await perguntar(
    "Material partilhado",
    [
      {
        nome: "nome",
        rotulo: "Nome",
        valor: sugestao,
        obrigatorio: true,
        ajuda: "Fica em recursos/. Várias peças podem usar o mesmo.",
      },
    ],
    { botao: "Criar" },
  );
  if (!resposta) return null;
  const nome = resposta.nome.trim().replace(/[\\/:*?"<>|]/g, "");
  const caminho = nomeNovo("recursos/" + nome, FIM);
  const valores = await lerValores();
  const escrito = {};
  for (const [prop, esquema] of Object.entries(E.tipos.material)) {
    const valor = valores[prop];
    if (valor !== undefined && !igual(valor, esquema.valor)) escrito[prop] = valor;
  }
  const texto = JSON.stringify(escrito, null, 2) + "\n";
  await api("gravar", { id: E.p.id, caminho, texto });
  await lerFicheiros();
  return caminho;
}

/** Faz um material com o aspeto do nó que o Inspetor mostra, e põe-no em todos os escolhidos. */
export const criarMaterial = tenta(async (ids, props) => {
  const material = await gravarMaterial("material", () => props);
  if (!material) return;
  const documento = doc();
  // num só passo: o ficheiro passa a mandar, e o que estava no nó sai
  documento.mudar("Partilhar material", () => {
    for (const id of ids) {
      const no = documento.no(id);
      const novas = { ...no.props, material };
      for (const prop of Object.keys(E.tipos.material)) if (prop !== "cor") delete novas[prop];
      no.props = novas;
    }
  });
});

/**
 * Quantos nós usam este material, a partir deste.
 * @param {object} raiz
 * @param {string} ficheiro
 * @returns {number}
 */
function quantosUsam(raiz, ficheiro) {
  const { material, materiais } = raiz.props ?? {};
  const usa = material === ficheiro || Object.values(materiais ?? {}).includes(ficheiro);
  return (raiz.filhos ?? []).reduce((soma, no) => soma + quantosUsam(no, ficheiro), usa ? 1 : 0);
}

/**
 * Mostra na vista os valores que ainda se estão a escrever.
 * @param {string} ficheiro
 * @param {Record<string, unknown>} valores
 */
async function mostrarNaVista(ficheiro, valores) {
  const origem = Object.entries(E.tipos.material).map(([prop, esquema]) => [prop, esquema.valor]);
  try {
    await E.vista?.porMaterial(ficheiro, {
      ...Object.fromEntries(origem),
      ...structuredClone(valores),
    });
  } catch (erro) {
    console.error(erro.message);
  }
}

/**
 * Os campos de um ficheiro de material.
 * @param {string} ficheiro
 * @param {string} prefixo Para os campos de dois materiais não terem o mesmo id.
 * @param {object} contexto
 */
function camposDoFicheiro(ficheiro, prefixo, { no, linhaDe, acoes, abrirGrupo, aoLer, titulo }) {
  const documento = doc();
  const caixa = el("div");
  const noDeAgora = () => documento.no(no._id);
  if (!existe(ficheiro)) {
    const aviso = el("p.fraco", `O ficheiro ${ficheiro} não existe.`);
    caixa.append(abrirGrupo("Material partilhado", [aviso]));
    return caixa;
  }
  const encher = async () => {
    const tema = await lerTema(ficheiro);
    const agora = noDeAgora();
    if (!agora || !caixa.isConnected) return;
    if (!materiaisDo(agora, infoDe(agora)).includes(ficheiro)) return;
    const linhas = [];
    const grupos = new Map();
    const mudar = (prop, valor) => {
      if (valor === undefined) delete tema.v[prop];
      else tema.v[prop] = valor;
      mostrarNaVista(ficheiro, tema.v);
      gravarDepois(ficheiro);
      for (const acertar of linhas) acertar();
      aoLer(tema.v);
    };
    for (const [prop, esquema] of Object.entries(E.tipos.material)) {
      const escrever = (valor) => mudar(prop, igual(valor, esquema.valor) ? undefined : valor);
      const contexto = { no: noDeAgora, abrir: acoes.abrir };
      const linha = linhaDe(prefixo + prop, esquema, escrever, () => mudar(prop), contexto);
      const acertar = () => linha.por(tema.v[prop] ?? esquema.valor, esquema.valor);
      acertar();
      linhas.push(acertar);
      grupos.set(esquema.grupo, [...(grupos.get(esquema.grupo) ?? []), linha.el]);
    }
    const nota =
      `${nomeDe(ficheiro)}: o que mudares aqui grava-se logo e vale para todas as peças ` +
      `que o usam (${quantosUsam(documento.raiz, ficheiro)} nesta cena). Ctrl+Z não o desfaz.`;
    caixa.replaceChildren(
      el("p.nota-tema", { class: "fraco" }, nota),
      ...[...grupos].map(([grupo, campos]) => abrirGrupo(titulo + grupo.toLowerCase(), campos)),
    );
    aoLer(tema.v);
  };
  tenta(encher)();
  return caixa;
}

/**
 * Os campos dos materiais partilhados do nó, para o Inspetor.
 * @param {object} no
 * @param {object} info
 * @param {object} contexto linhaDe, acoes e abrirGrupo do Inspetor. aoLer(valores): o Inspetor
 *   esconde a cor do nó se for o material a mandar nela.
 */
export function camposDoMaterial(no, info, contexto) {
  const ficheiros = materiaisDo(no, info);
  if (!ficheiros.length) return null;
  const caixa = el("div");
  const deUmaPeca = !!materialDo(no, info);
  ficheiros.forEach((ficheiro, i) => {
    const titulo = deUmaPeca ? "Partilhado: " : `${nomeDe(ficheiro).replace(FIM, "")}: `;
    const aoLer = deUmaPeca ? contexto.aoLer : () => {};
    const prefixo = i ? `material-${i}-` : "material-";
    caixa.append(camposDoFicheiro(ficheiro, prefixo, { ...contexto, no, titulo, aoLer }));
  });
  return caixa;
}

/**
 * O botão «mais» de uma linha: faz um material com o aspeto que essa parte já tem. As imagens dela
 * saem do .glb para recursos/.
 * @param {object} material
 * @param {(ficheiro: string) => void} por
 * @param {{ modelo: string, mapas: boolean }} deOnde
 */
function botaoNovo(material, por, { modelo, mapas }) {
  const criar = tenta(async () => {
    const { nome } = material;
    const ficheiro = await gravarMaterial(nome || "material", () =>
      api("aspetoDoMaterial", { id: E.p.id, modelo, material: nome, mapas }),
    );
    if (ficheiro) por(ficheiro);
  });
  const dica = material.comImagem
    ? "Fazer um material com o aspeto desta parte. As imagens saem do modelo para recursos/"
    : "Fazer um material com o aspeto desta parte";
  return botao("", criar, { icone: "mais", dica });
}

/**
 * Uma linha da tabela: o nome do material no .glb e o ficheiro que o substitui.
 * @param {{ nome: string, falta?: boolean }} material
 * @param {string} ficheiro
 * @param {(ficheiro: string) => void} por
 * @param {(ficheiro: string) => void} abrir
 * @param {{ modelo: string, mapas: boolean }} deOnde
 */
function linhaDaTabela(material, ficheiro, por, abrir, deOnde) {
  const { nome, falta } = material;
  const rotulo = nome === OS_OUTROS ? "Os outros" : nome || "(sem nome)";
  const escolher = el("button.bt.cheio", {
    type: "button",
    "aria-label": `Material de ${rotulo}`,
    title: ficheiro || "Fica o do modelo. Carrega para escolher outro",
    onclick: () => {
      const materiais = E.ficheiros.filter((f) => !f.pasta && f.caminho.endsWith(FIM));
      const opcoes = materiais.map(({ caminho }) => ({
        texto: caminho,
        icone: "ficheiro",
        fn: () => por(caminho),
      }));
      const nenhum = { texto: "O do modelo", icone: "fechar", fn: () => por("") };
      const vazio = { texto: "Ainda não há materiais no projeto", desligado: true };
      menuDe(escolher, [nenhum, "-", ...(opcoes.length ? opcoes : [vazio])], { largura: 340 });
    },
  });
  escolher.append(icone("ficheiro"), el("span", ficheiro ? nomeDe(ficheiro) : "O do modelo"));
  const abrirFicheiro = () => abrir(ficheiro);
  const lado = ficheiro
    ? botao("", abrirFicheiro, { icone: "fora", dica: "Abrir este ficheiro" })
    : !falta && nome !== OS_OUTROS && botaoNovo(material, por, deOnde);
  const titulo = falta ? `${rotulo} (o modelo não tem)` : rotulo;
  return el("div.prop", el("div.rotulo", el("span", titulo)), el("div.recurso", escolher, lado));
}

/**
 * O campo «materiais» de um Modelo: uma linha por material do .glb.
 * @param {object} esquema
 * @param {(tabela: Record<string, string>) => void} mudar
 * @param {{ no: () => object, abrir: (ficheiro: string) => void }} contexto
 */
export function campoDosMateriais(esquema, mudar, { no, abrir }) {
  const caixa = el("div");
  let tabela = {};
  let vez = 0;
  let mostrado = null;
  const por = (nome, ficheiro) => {
    const nova = { ...tabela };
    if (ficheiro) nova[nome] = ficheiro;
    else delete nova[nome];
    mudar(nova);
  };
  const encher = tenta(async (ficheiro) => {
    const esta = ++vez;
    const doModelo = ficheiro ? await E.vista?.materiaisDoModelo?.(ficheiro) : [];
    if (esta !== vez) return;
    if (!doModelo) mostrado = null; // a vista ainda está a abrir: tenta outra vez a seguir
    const nomes = new Set((doModelo ?? []).map((material) => material.nome));
    const aMais = Object.keys(tabela).filter((nome) => nome !== OS_OUTROS && !nomes.has(nome));
    const linhas = [
      ...(doModelo ?? []),
      ...aMais.map((nome) => ({ nome, falta: !!doModelo })),
      { nome: OS_OUTROS },
    ];
    caixa.replaceChildren(
      ...linhas.map((material) =>
        linhaDaTabela(
          material,
          tabela[material.nome] ?? "",
          (escolhido) => por(material.nome, escolhido),
          abrir,
          { modelo: ficheiro, mapas: !!valorDe(no(), "mapas") },
        ),
      ),
    );
  });
  return {
    el: caixa,
    alta: true,
    por(valor) {
      tabela = valor ?? {};
      const ficheiro = valorDe(no(), esquema.de ?? "ficheiro") ?? "";
      const chave = JSON.stringify([ficheiro, tabela]);
      if (chave === mostrado) return;
      mostrado = chave;
      encher(ficheiro);
    },
  };
}
