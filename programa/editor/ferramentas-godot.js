// Ferramentas médias do editor (lista Godot):
// mapaDeTeclas (entradas em projeto.json), ajudaNos (referência viva de E.tipos),
// renomearSimbolo (refactor em guioes/*.js) e traducoes (editor de textos/*.json).
import { api, avisar, botao, dialogo, el, perguntar } from "./base.js";
import { E, lerFicheiros } from "./estado.js";

async function lerJson(caminho) {
  const { texto, marca } = await api("ler", { id: E.p.id, caminho });
  return { j: JSON.parse(texto), marca };
}
async function gravarJson(caminho, j, marca) {
  return api("gravar", { id: E.p.id, caminho, texto: JSON.stringify(j, null, 2) + "\n", marca });
}

/** Janela para ver e editar o mapa de teclas (`entradas` no `projeto.json`). */
export async function mapaDeTeclas() {
  if (E.p.tipo !== "jogo") return;
  const q = await lerJson("projeto.json");
  const mapa = { ...(q.j.entradas ?? {}) };
  let aGravar = false;

  await dialogo(
    "Mapa de teclas (entradas)",
    (fechar) => {
      const lista = el("div", { style: { display: "grid", gap: "8px", "margin-bottom": "10px" } });
      const desenhar = () => {
        const linhas = Object.entries(mapa).map(([acao, teclas]) => {
          const nome = el("input.campo", {
            value: acao,
            style: { "max-width": "160px" },
            "aria-label": "Nome da ação",
          });
          const campoTeclas = el("input.campo", {
            value: Array.isArray(teclas) ? teclas.join(", ") : String(teclas ?? ""),
            placeholder: "KeyW, ArrowUp, pad0",
            "aria-label": `Teclas para ${acao}`,
          });
          nome.onchange = () => {
            const novo = nome.value.trim();
            if (!novo || novo === acao) return;
            mapa[novo] = mapa[acao];
            delete mapa[acao];
            desenhar();
          };
          campoTeclas.oninput = () => {
            mapa[acao] = campoTeclas.value
              .split(/[\s,;]+/)
              .map((t) => t.trim())
              .filter(Boolean);
          };
          const capturar = botao("Capturar", () => {
            capturar.textContent = "Prime…";
            const ouvir = (e) => {
              e.preventDefault();
              e.stopPropagation();
              removeEventListener("keydown", ouvir, true);
              capturar.textContent = "Capturar";
              const atual = Array.isArray(mapa[acao]) ? [...mapa[acao]] : [];
              if (!atual.includes(e.code)) atual.push(e.code);
              mapa[acao] = atual;
              campoTeclas.value = atual.join(", ");
            };
            addEventListener("keydown", ouvir, true);
          });
          const tirar = botao("×", () => {
            delete mapa[acao];
            desenhar();
          });
          return el(
            "div",
            { style: { display: "flex", gap: "6px", "align-items": "center" } },
            nome,
            campoTeclas,
            capturar,
            tirar,
          );
        });
        lista.replaceChildren(
          ...(linhas.length
            ? linhas
            : [el("p.fraco", "Sem ações próprias. Clica em «Nova ação» para juntar.")]),
        );
      };
      desenhar();
      const nova = botao("Nova ação", () => {
        let k = 1;
        while (`acao${k}` in mapa) k++;
        mapa[`acao${k}`] = ["Space"];
        desenhar();
      });
      const ajuda = el(
        "p.fraco",
        { style: { "font-size": "12px", "margin-top": "8px" } },
        "Códigos de tecla do browser (ex.: KeyE, ShiftLeft, Space) ou comando (pad0..pad15).",
      );
      return [lista, nova, ajuda];
    },
    {
      largo: true,
      pe: (fechar) => [
        botao("Cancelar", () => fechar(false)),
        botao(
          "Guardar",
          async () => {
            if (aGravar) return;
            aGravar = true;
            q.j.entradas = mapa;
            await gravarJson("projeto.json", q.j, q.marca);
            avisar("Mapa de teclas guardado em projeto.json");
            fechar(true);
          },
          { classe: "cheio" },
        ),
      ],
    },
  );
}

/** Janela de ajuda dentro do editor com todos os nós registados, propriedades e sinais. */
export async function ajudaNos() {
  if (!E.tipos?.tipos) return;
  return dialogo(
    "Ajuda dos nós",
    () => {
      const busca = el("input.campo", {
        type: "search",
        placeholder: "Procurar nó ou propriedade…",
        style: { "margin-bottom": "10px" },
      });
      const corpo = el("div", {
        style: { display: "grid", gap: "10px", "max-height": "60vh", overflow: "auto" },
      });
      const pintar = () => {
        const q = busca.value.trim().toLowerCase();
        const blocos = [];
        for (const [nome, info] of Object.entries(E.tipos.tipos).sort(([a], [b]) =>
          a.localeCompare(b),
        )) {
          const props = Object.entries(info.props ?? {});
          const txt = (
            nome +
            " " +
            (info.descricao ?? "") +
            " " +
            props.map(([k]) => k).join(" ")
          ).toLowerCase();
          if (q && !txt.includes(q)) continue;
          const itens = props.slice(0, 18).map(([k, p]) =>
            el(
              "span",
              {
                style: {
                  background: "var(--fundo-2, rgba(255,255,255,0.06))",
                  padding: "2px 6px",
                  "border-radius": "4px",
                  "font-size": "11px",
                },
              },
              `${k}: ${p.tipo}`,
            ),
          );
          const sinais = info.sinais?.length
            ? el("div.fraco", { style: { "font-size": "11px", "margin-top": "4px" } }, `Sinais: ${info.sinais.join(", ")}`)
            : "";
          blocos.push(
            el(
              "div",
              {
                style: {
                  border: "1px solid var(--borda, rgba(255,255,255,0.12))",
                  "border-radius": "6px",
                  padding: "8px 10px",
                },
              },
              el("strong", nome),
              el("div.fraco", { style: { "font-size": "12px", margin: "2px 0 6px" } }, info.descricao || "—"),
              el("div", { style: { display: "flex", "flex-wrap": "wrap", gap: "4px" } }, itens),
              sinais,
            ),
          );
        }
        corpo.replaceChildren(...(blocos.length ? blocos : [el("p.fraco", "Nenhum nó encontrado.")]));
      };
      busca.oninput = pintar;
      pintar();
      setTimeout(() => busca.focus());
      return [busca, corpo];
    },
    { largo: true },
  );
}

/** Muda o nome de um símbolo (palavra inteira) em todos os guiões JS do projeto. */
export async function renomearSimbolo() {
  const r = await perguntar(
    "Renomear símbolo nos guiões",
    [
      { nome: "de", rotulo: "Nome atual", valor: "", obrigatorio: true },
      { nome: "para", rotulo: "Novo nome", valor: "", obrigatorio: true },
    ],
    {
      botao: "Procurar e substituir",
      texto: "Substitui apenas ocorrências de palavra inteira nos ficheiros .js de guioes/.",
    },
  );
  if (!r) return;
  const de = r.de.trim();
  const para = r.para.trim();
  if (!/^[A-Za-z_$][\w$]*$/.test(de) || !/^[A-Za-z_$][\w$]*$/.test(para)) {
    throw new Error("Os nomes têm de ser identificadores JavaScript válidos.");
  }
  const re = new RegExp(`\\b${de}\\b`, "g");
  const scripts = E.ficheiros.filter(
    (f) => f.caminho.startsWith("guioes/") && /\.(m?js)$/.test(f.caminho),
  );
  let total = 0;
  let alterados = 0;
  for (const f of scripts) {
    const { texto, marca } = await api("ler", { id: E.p.id, caminho: f.caminho });
    const hits = texto.match(re)?.length ?? 0;
    if (!hits) continue;
    const novo = texto.replace(re, para);
    await api("gravar", { id: E.p.id, caminho: f.caminho, texto: novo, marca });
    total += hits;
    alterados++;
  }
  avisar(
    total
      ? `Substituídas ${total} ocorrências em ${alterados} guião(ões).`
      : `Nenhuma ocorrência de «${de}» encontrada.`,
  );
  await lerFicheiros();
}

/** Janela de traduções para editar os ficheiros `textos/<língua>.json`. */
export async function traducoes() {
  const ficheiros = E.ficheiros.filter(
    (f) => f.caminho.startsWith("textos/") && f.caminho.endsWith(".json"),
  );
  if (!ficheiros.length) {
    avisar("Ainda não há ficheiros em textos/. Define as línguas em Projeto → Definições.");
    return;
  }
  let escolhido = ficheiros[0].caminho;
  let dados = await lerJson(escolhido);
  const pares = () => Object.entries(dados.j);

  await dialogo(
    "Traduções",
    () => {
      const sel = el(
        "select.campo",
        { style: { "margin-bottom": "10px", "max-width": "240px" } },
        ficheiros.map((f) => el("option", { value: f.caminho }, f.caminho)),
      );
      const corpo = el("div", {
        style: { display: "grid", gap: "6px", "max-height": "58vh", overflow: "auto" },
      });
      const pintar = () => {
        corpo.replaceChildren(
          ...pares().map(([k, v]) => {
            const inp = el("input.campo", {
              value: String(v ?? ""),
              placeholder: "(por traduzir)",
              style: v ? {} : { "border-color": "#f59e0b" },
            });
            inp.oninput = () => {
              dados.j[k] = inp.value;
              inp.style.borderColor = inp.value ? "" : "#f59e0b";
            };
            return el(
              "div",
              { style: { display: "grid", "grid-template-columns": "1fr 1fr", gap: "8px", "align-items": "center" } },
              el("span", { style: { "font-size": "12px" } }, k),
              inp,
            );
          }),
        );
      };
      sel.onchange = async () => {
        escolhido = sel.value;
        dados = await lerJson(escolhido);
        pintar();
      };
      pintar();
      return [sel, corpo];
    },
    {
      largo: true,
      pe: (fechar) => [
        botao("Fechar", () => fechar(false)),
        botao(
          "Guardar",
          async () => {
            await gravarJson(escolhido, dados.j, dados.marca);
            avisar(`${escolhido} guardado.`);
            fechar(true);
          },
          { classe: "cheio" },
        ),
      ],
    },
  );
}
