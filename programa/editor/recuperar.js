// Cópias do que está por guardar. O ficheiro do projeto só muda quando a pessoa guarda; a cópia fica em ~/.oficina/recuperar
// e, se o editor se fechar sem guardar (falha, corte de luz, janela fechada), é oferecida ao abrir o projeto outra vez.
import { api, botao, dialogo, el } from "./base.js";
import { E, existe, saida } from "./estado.js";

/** Este editor aberto. O núcleo sabe, pela ligação dos eventos, quais ainda estão vivos: não se oferece o que está aberto noutro lado. */
export const SESSAO = crypto.randomUUID();
const ESPERA = 1500;
const vezes = new Map(); // aba -> relógio
let avisou = false;

/** Chama-se sempre que uma aba muda. Junta as mudanças seguidas: a cópia fica no disco cerca de 1,5 s depois. */
export function copiarDepois(a) {
  if (a.tipo !== "ver" && !a.sujo && (a.copia || vezes.has(a))) return void copiar(a); // desfez tudo: a cópia sai já
  if (a.tipo === "ver" || !a.sujo || vezes.has(a)) return;
  vezes.set(
    a,
    setTimeout(() => copiar(a), ESPERA),
  );
}
/** Grava a cópia já, ou tira-a se a aba já não tem nada por guardar. */
export function copiar(a) {
  clearTimeout(vezes.get(a));
  vezes.delete(a);
  if (!E.p) return Promise.resolve();
  const id = E.p.id;
  return (a.aCopiar = (a.aCopiar ?? Promise.resolve())
    .then(async () => {
      const antiga = a.copia;
      if (a.sujo && E.abas.includes(a)) {
        const texto = a.doc ? a.doc.texto() : a.texto;
        if (antiga === a.caminho && a.copiado === texto) return;
        await api("copiaGuardar", {
          id,
          caminho: a.caminho,
          texto,
          marca: a.marca,
          sessao: SESSAO,
        });
        a.copia = a.caminho;
        a.copiado = texto;
        if (antiga && antiga !== a.caminho)
          await api("copiaTirar", { id, caminho: antiga, sessao: SESSAO });
      } else if (antiga) {
        a.copia = null;
        a.copiado = null;
        await api("copiaTirar", { id, caminho: antiga, sessao: SESSAO });
      }
      avisou = false;
    })
    .catch((e) => {
      if (!avisou) {
        avisou = true;
        saida("aviso", "Não consegui guardar a cópia de recuperação: " + e.message);
      }
    }));
}
addEventListener("visibilitychange", () => {
  if (document.hidden) for (const a of [...vezes.keys()]) copiar(a);
});

const ha = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1
    ? "há menos de um minuto"
    : m < 60
      ? `há ${m} min`
      : m < 1440
        ? `há ${Math.round(m / 60)} h`
        : "em " + new Date(t).toLocaleDateString("pt-PT");
};
/** Ao abrir o projeto: há cópias de um editor que se fechou sem guardar? repor(copia) abre o ficheiro e mete lá o texto, por guardar. */
export async function oferecerCopias(repor) {
  const id = E.p.id;
  const l = await api("copias", { id });
  if (!l.length || E.p?.id !== id) return;
  const r = await dialogo(
    "Recuperar o que não ficou guardado?",
    () => [
      el(
        "p",
        "O editor fechou-se com mudanças por guardar. Os ficheiros do projeto não foram tocados. Se recuperares, as mudanças voltam ao editor e podes desfazê-las.",
      ),
      el(
        "ul",
        l.map((c) =>
          el(
            "li",
            c.caminho,
            el(
              "span.fraco",
              `, ${ha(c.quando)}${!existe(c.caminho) ? ". O ficheiro já não existe: volta a ser criado" : c.mudou ? ". O ficheiro mudou no disco depois disso" : ""}`,
            ),
          ),
        ),
      ),
    ],
    {
      pe: (fechar) => [
        botao("Mais tarde", () => fechar(null), { classe: "cheio" }),
        botao("Deitar fora", () => fechar("fora"), { classe: "cheio perigo" }),
        botao("Recuperar", () => fechar("sim"), { classe: "forte" }),
      ],
    },
  );
  if (!r || E.p?.id !== id) return;
  for (const c of l) {
    if (r === "sim") {
      try {
        await repor(c);
      } catch (e) {
        saida("erro", `Não consegui recuperar ${c.caminho}: ${e.message}. A cópia ficou guardada.`);
        continue;
      }
    }
    await api("copiaTirar", { id, caminho: c.caminho, sessao: c.sessao, antigas: true });
  }
}
