// O painel Ficheiros: a pasta do projeto.
import {
  api,
  avisar,
  botao,
  confirmar,
  el,
  extDe,
  icone,
  importar,
  menu,
  menuDe,
  nomeDe,
  perguntar,
  tenta,
} from "./base.js";
import { E, lerFicheiros, nomeNovo, quando } from "./estado.js";
import { iconeDoFicheiro } from "./inspetor.js";

// porta-secreta.js -> PortaSecreta
const classeDe = (nome) =>
  nome
    .replace(/\.m?js$/, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((parte) => parte[0].toUpperCase() + parte.slice(1))
    .join("")
    .replace(/^\d+/, "") || "MeuGuiao";
const MODELO_GUIAO = (nome) => `// ${nome}: escreve aqui para que serve.
import { Guiao } from "../motor/cena/index.js";

export default class ${classeDe(nome)} extends Guiao {
  // Aparecem no Inspetor. Cada nó guarda os seus valores.
  static propriedades = {
    velocidade: { tipo: "numero", valor: 2, min: 0, max: 100, rotulo: "Velocidade (m/s)" },
  };
  static sinais = [];

  /** @type {number} Segundos desde que entrou na cena. */
  tempo = 0;

  // Corre uma vez, quando o nó entra na cena.
  pronto() {
  }

  // Corre 60 vezes por segundo. dt: os segundos deste passo.
  atualizar(dt) {
    this.tempo += dt;
  }
}
`;
export const cenaVazia = (nome, tipo = "No3D") =>
  JSON.stringify({ formato: 1, raiz: { tipo, nome } }, null, 2) + "\n";
export const textoDoGuiao = MODELO_GUIAO;
const PASTA_DE = {
  glb: "recursos",
  gltf: "recursos",
  png: "recursos",
  jpg: "recursos",
  jpeg: "recursos",
  webp: "recursos",
  hdr: "recursos",
  fios: "recursos",
  mp3: "recursos",
  ogg: "recursos",
  wav: "recursos",
  m4a: "recursos",
  glsl: "shaders",
};

/** Traz ficheiros do PC para o projeto. Devolve os caminhos. */
export async function trazer(ficheiros, pasta = null) {
  const novos = [];
  for (const f of ficheiros) {
    const caminho =
      (pasta ?? (E.p.tipo === "app" ? "" : (PASTA_DE[extDe(f.name)] ?? "recursos"))).replace(
        /\/?$/,
        (m, i, t) => (t ? "/" : ""),
      ) + f.name;
    try {
      await importar(E.p.id, caminho, f);
    } catch (e) {
      if (e.codigo !== 409) throw e;
      const r = await confirmar(
        "Já existe " + f.name,
        "Queres pôr o ficheiro novo no lugar do antigo?",
        [{ texto: "Substituir", valor: "sim", forte: true }],
      );
      if (!r) continue;
      await importar(E.p.id, caminho, f, true);
    }
    novos.push(caminho);
  }
  await lerFicheiros();
  if (novos.length)
    avisar(novos.length === 1 ? "Importado: " + novos[0] : `Importados ${novos.length} ficheiros`);
  return novos;
}

export function painelFicheiros(acoes) {
  const filtro = el("input.campo.cresce", {
    type: "search",
    placeholder: "Procurar ficheiros",
    "aria-label": "Procurar ficheiros",
    oninput: () => desenhar(),
  });
  const lista = el("div.arvore", {
    role: "tree",
    tabindex: 0,
    "aria-label": "Ficheiros do projeto",
  });
  const rolar = el("div.rolar", lista);
  const fechadas = new Set(["backoffice"]);
  const entrada = el("input", {
    type: "file",
    multiple: true,
    hidden: true,
    onchange: tenta(async () => {
      await trazer([...entrada.files], null);
      entrada.value = "";
    }),
  });
  let escolhido = null;
  let linhas = [];

  function desenhar() {
    lista.replaceChildren();
    linhas = [];
    const q = filtro.value.trim().toLowerCase();
    const por = new Map();
    for (const f of E.ficheiros) {
      const pai = f.caminho.includes("/") ? f.caminho.slice(0, f.caminho.lastIndexOf("/")) : "";
      por.set(pai, [...(por.get(pai) ?? []), f]);
    }
    const linha = (f, nivel) => {
      const aberta = !fechadas.has(f.caminho);
      const aba = E.abas.find((a) => a.caminho === f.caminho);
      const l = el(
        "div.item",
        {
          class: f.caminho === escolhido ? "sel" : "",
          role: "treeitem",
          "aria-selected": String(f.caminho === escolhido),
          title: f.caminho,
          draggable: !f.pasta,
          style: { "padding-left": 2 + nivel * 14 + "px" },
        },
        el("span.seta", { class: aberta ? "aberta" : "" }, f.pasta && icone("seta")),
        icone(f.pasta ? "pasta" : iconeDoFicheiro(f.caminho)),
        el("span.texto", q ? f.caminho : nomeDe(f.caminho)),
        E.principal === f.caminho &&
          el("span.fraco", { style: { "font-size": "12px" } }, "principal"),
        aba?.sujo && el("span.fraco", "por guardar"),
      );
      l._f = f;
      linhas.push(l);
      lista.append(l);
    };
    if (q)
      E.ficheiros
        .filter((f) => !f.pasta && f.caminho.toLowerCase().includes(q))
        .slice(0, 300)
        .forEach((f) => linha(f, 0));
    else
      (function ver(pasta, nivel) {
        for (const f of (por.get(pasta) ?? []).sort(
          (a, b) => !!b.pasta - !!a.pasta || a.caminho.localeCompare(b.caminho),
        )) {
          linha(f, nivel);
          if (f.pasta && !fechadas.has(f.caminho)) ver(f.caminho, nivel + 1);
        }
      })("", 0);
    if (!linhas.length)
      lista.append(el("p.vazio", q ? "Nenhum ficheiro com esse nome." : "O projeto está vazio."));
  }
  const pastaDe = (f) =>
    !f
      ? ""
      : f.pasta
        ? f.caminho
        : f.caminho.includes("/")
          ? f.caminho.slice(0, f.caminho.lastIndexOf("/"))
          : "";
  const alternar = (f) => {
    fechadas.has(f.caminho) ? fechadas.delete(f.caminho) : fechadas.add(f.caminho);
    desenhar();
  };
  const marcar = (f) => {
    escolhido = f?.caminho ?? null;
    for (const l of linhas) {
      const s = l._f.caminho === escolhido;
      l.classList.toggle("sel", s);
      l.setAttribute("aria-selected", s);
      if (s) l.scrollIntoView({ block: "nearest" });
    }
  };

  async function novo(que, pasta) {
    const jogo = E.p.tipo === "jogo";
    const pre = pasta ? pasta + "/" : "";
    if (que === "cena") {
      const r = await perguntar(
        "Cena nova",
        [
          { nome: "nome", rotulo: "Nome", valor: "nova", obrigatorio: true },
          {
            nome: "tipo",
            rotulo: "A raiz é",
            tipo: "lista",
            valor: "No3D",
            opcoes: [
              { valor: "No3D", texto: "Um nó 3D (níveis, objetos)" },
              { valor: "No2D", texto: "Um nó 2D (níveis e objetos 2D)" },
              { valor: "Camara2D", texto: "Uma câmara 2D (enquadramento reutilizável)" },
              { valor: "Personagem2D", texto: "Um personagem 2D" },
              { valor: "Inimigo2D", texto: "Um inimigo 2D (patrulha e perseguição)" },
              { valor: "CorpoDinamico2D", texto: "Um corpo 2D que cai" },
              { valor: "Area2D", texto: "Uma área 2D (moedas, portais)" },
              { valor: "CorpoDinamico", texto: "Um corpo 3D que cai (caixas, bolas)" },
              { valor: "CorpoAnimado", texto: "Um corpo movido por guião (plataformas, portas)" },
              { valor: "Personagem", texto: "Um personagem 3D" },
              { valor: "Area", texto: "Uma área 3D que sente quem entra (moedas, armadilhas)" },
              ...(E.tipos?.tipos.Ecra
                ? [{ valor: "Ecra", texto: "Um ecrã de interface (HUD, menu, inventário)" }]
                : []),
            ],
          },
        ],
        { botao: "Criar" },
      );
      if (!r) return;
      const c = nomeNovo(
        (pre.startsWith("cenas") ? pre : "cenas/") + r.nome.trim().replace(/[\\/:*?"<>|]/g, ""),
        ".cena.json",
      );
      await api("gravar", { id: E.p.id, caminho: c, texto: cenaVazia(r.nome.trim(), r.tipo) });
      await lerFicheiros();
      return acoes.abrir(c);
    }
    const r = await perguntar(
      {
        guiao: "Guião novo",
        shader: "Shader novo",
        pasta: "Pasta nova",
        ficheiro: "Ficheiro novo",
      }[que],
      [
        {
          nome: "nome",
          rotulo: "Nome",
          valor: { guiao: "novo", shader: "novo", pasta: "nova", ficheiro: "novo.txt" }[que],
          obrigatorio: true,
        },
      ],
      { botao: "Criar" },
    );
    if (!r) return;
    const nome = r.nome.trim();
    if (que === "pasta") {
      await api("pasta", { id: E.p.id, caminho: pre + nome });
      return lerFicheiros();
    }
    const c =
      que === "guiao"
        ? nomeNovo(
            (jogo && !pre.startsWith("guioes") ? "guioes/" : pre) + nome.replace(/\.js$/, ""),
            ".js",
          )
        : que === "shader"
          ? nomeNovo((pre || "shaders/") + nome.replace(/\.glsl$/, ""), ".glsl")
          : pre + nome;
    if (E.ficheiros.some((f) => f.caminho === c)) throw new Error("já existe: " + c);
    await api("gravar", {
      id: E.p.id,
      caminho: c,
      texto:
        que === "guiao"
          ? MODELO_GUIAO(nome)
          : que === "shader"
            ? "//! superficie\nvoid superficie(inout Superficie s) {\n  s.cor *= 0.5 + 0.5 * sin(vMundo.y * 8.0 + uTempo * 2.0);\n}\n"
            : "",
    });
    await lerFicheiros();
    acoes.abrir(c);
  }
  const itensNovos = (pasta) => [
    E.p.tipo === "jogo" && { texto: "Cena", icone: "cena", fn: () => novo("cena", pasta) },
    E.p.tipo === "jogo" && { texto: "Guião", icone: "guiao", fn: () => novo("guiao", pasta) },
    E.p.tipo === "jogo" && {
      texto: "Shader",
      icone: "particulas",
      fn: () => novo("shader", pasta),
    },
    { texto: "Ficheiro", icone: "ficheiro", fn: () => novo("ficheiro", pasta) },
    { texto: "Pasta", icone: "pasta", fn: () => novo("pasta", pasta) },
    "-",
    { texto: "Trazer do computador", icone: "exportar", fn: () => entrada.click() },
  ];
  async function renomear(f) {
    const r = await perguntar(
      "Mudar o nome ou o sítio",
      [
        {
          nome: "para",
          rotulo: "Caminho no projeto",
          valor: f.caminho,
          obrigatorio: true,
          ajuda:
            "As cenas e o projeto.json acertam-se sozinhos. Se houver guiões com o nome antigo, a Saída diz quais.",
        },
      ],
      { botao: "Mudar" },
    );
    if (!r || r.para.trim() === f.caminho) return;
    await acoes.mudarFicheiro(f.caminho, r.para.trim());
  }
  async function deitarFora(f) {
    if (
      !(await confirmar(
        "Deitar fora " + nomeDe(f.caminho),
        "Vai para o lixo da Oficina, de onde ainda se pode tirar.",
        [{ texto: "Deitar fora", valor: true, perigo: true }],
      ))
    )
      return;
    const r = await api("lixo", { id: E.p.id, caminho: f.caminho });
    acoes.fecharDe(f.caminho);
    await lerFicheiros();
    avisar("Está em " + r.destino);
  }
  const menuDoFicheiro = (f, x, y) =>
    menu(
      [
        f && !f.pasta && { texto: "Abrir", icone: "fora", fn: () => acoes.abrir(f.caminho) },
        f &&
          extDe(f.caminho) === "cena" && {
            texto: "Meter na cena aberta",
            icone: "mais",
            fn: () => acoes.largar(f.caminho, null, null),
          },
        f &&
          extDe(f.caminho) === "cena" && {
            texto: "Usar como cena principal",
            icone: "jogar",
            fn: () => acoes.principal(f.caminho),
          },
        f &&
          /^(glb|gltf)$/.test(extDe(f.caminho)) && {
            texto: "Meter na cena aberta",
            icone: "mais",
            fn: () => acoes.largar(f.caminho, null, null),
          },
        f &&
          E.p.temMovimentos &&
          /^(glb|gltf)$/.test(extDe(f.caminho)) && {
            texto: "Movimentos",
            icone: "personagem",
            fn: () => acoes.movimentosDe(f.caminho),
          },
        f && !f.pasta && "-",
        ...itensNovos(pastaDe(f)),
        "-",
        f && { texto: "Mudar o nome", icone: "letreiro", tecla: "F2", fn: () => renomear(f) },
        f && {
          texto: "Deitar fora",
          icone: "fechar",
          tecla: "Del",
          perigo: true,
          fn: () => deitarFora(f),
        },
        {
          texto: "Mostrar no Explorador",
          icone: "pasta",
          fn: () => api("mostrar", { id: E.p.id, caminho: f?.caminho ?? "." }),
        },
      ],
      x,
      y,
    );

  const daLinha = (e) => e.target.closest(".item")?._f;
  lista.addEventListener("click", (e) => {
    const f = daLinha(e);
    if (!f) return;
    marcar(f);
    if (f.pasta) alternar(f);
  });
  lista.addEventListener("dblclick", (e) => {
    const f = daLinha(e);
    if (f && !f.pasta) acoes.abrir(f.caminho);
  });
  lista.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const f = daLinha(e);
    marcar(f);
    menuDoFicheiro(f, e.clientX, e.clientY);
  });
  lista.addEventListener("dragstart", (e) => {
    const f = daLinha(e);
    e.dataTransfer.effectAllowed = "copy";
    e.dataTransfer.setData("application/x-oficina", f.caminho);
  });
  rolar.addEventListener("dragover", (e) => {
    const t = e.dataTransfer.types;
    if (t.includes("Files") || t.includes("application/x-oficina-no")) {
      e.preventDefault();
      if (t.includes("application/x-oficina-no")) rolar.classList.add("soltar-no");
    }
  });
  rolar.addEventListener("dragleave", (e) => {
    if (!rolar.contains(e.relatedTarget)) rolar.classList.remove("soltar-no");
  });
  rolar.addEventListener(
    "drop",
    tenta(async (e) => {
      rolar.classList.remove("soltar-no");
      const idsNo = e.dataTransfer.getData("application/x-oficina-no");
      if (idsNo) {
        e.preventDefault();
        const primeiro = idsNo.split(",")[0];
        const id = /^\d+$/.test(primeiro) ? Number(primeiro) : primeiro;
        if (id) acoes.escolher([id]);
        const destino = daLinha(e) ? pastaDe(daLinha(e)) : "cenas";
        return acoes.guardarComoCena(destino || "cenas");
      }
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      await trazer([...e.dataTransfer.files], daLinha(e) ? pastaDe(daLinha(e)) : null);
    }),
  );
  lista.addEventListener(
    "keydown",
    tenta(async (e) => {
      const i = linhas.findIndex((l) => l._f.caminho === escolhido);
      const f = linhas[i]?._f;
      if (e.key === "ArrowDown") marcar(linhas[Math.min(linhas.length - 1, i + 1)]?._f);
      else if (e.key === "ArrowUp") marcar(linhas[Math.max(0, i - 1)]?._f);
      else if (e.key === "Enter" && f) f.pasta ? alternar(f) : acoes.abrir(f.caminho);
      else if (e.key === "F2" && f) {
        e.preventDefault();
        e.stopPropagation();
        return renomear(f);
      } else if (e.key === "Delete" && f) {
        e.preventDefault();
        e.stopPropagation();
        return deitarFora(f);
      } else return;
      e.preventDefault();
      e.stopPropagation();
    }),
  );
  quando("ficheiros", desenhar);
  quando("abas", desenhar);
  desenhar();
  return {
    el: el(
      "section.doca",
      { "aria-label": "Ficheiros" },
      el(
        "div.cabeca",
        el("h2", "Ficheiros"),
        filtro,
        botao(
          "",
          (e) =>
            menuDe(
              e.currentTarget,
              itensNovos(pastaDe(E.ficheiros.find((f) => f.caminho === escolhido))),
            ),
          { icone: "mais", dica: "Criar ou trazer ficheiros" },
        ),
        entrada,
      ),
      rolar,
    ),
    novo,
  };
}
