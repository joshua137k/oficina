// O save de um jogo, igual no editor e no navegador.
// O browser guarda à parte o que uma página escreve dentro de outra: o jogo no editor e o mesmo jogo numa janela não viam o mesmo localStorage.
// Aqui fica uma cópia comum (CASA/saves/<id>.json). A página do jogo lê-a antes de o jogo começar e manda para cá o que muda.
// Nada se perde: antes de trocar um save por outro fica uma cópia em CASA/saves/<id>/. O telemóvel e o segundo jogador têm o seu à parte.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { CASA } from "./caminhos.mjs";
import { Erro } from "./projetos.mjs";

const pasta = (id) => join(CASA, "saves", id);
const ficheiro = (id) => join(CASA, "saves", id + ".json");
const COPIAS = 30;
const MAXIMO = 12e6;
const paginas = new Map(); // página -> { n: último envio dela, v: a versão que daí resultou (-1: juntou-se ao que outro sítio escreveu) }

/** { v: versão, quando, d: { chave: texto } }. v é 0 enquanto não há save. */
export function lerSave(id) {
  if (!existsSync(ficheiro(id))) return { v: 0, quando: 0, d: {} };
  try {
    const s = JSON.parse(readFileSync(ficheiro(id), "utf8"));
    if (s?.d && Number.isInteger(s.v)) return s;
  } catch {
    /* estragado: fica guardado ao lado */
  }
  mkdirSync(pasta(id), { recursive: true });
  renameSync(ficheiro(id), join(pasta(id), `${Date.now()}-estragado.txt`));
  return { v: 0, quando: 0, d: {} };
}
function escrever(id, s) {
  mkdirSync(join(CASA, "saves"), { recursive: true });
  const t = JSON.stringify(s);
  const tmp = ficheiro(id) + ".tmp";
  if (t.length > MAXIMO) throw new Erro("o save é grande de mais", 413);
  writeFileSync(tmp, t);
  renameSync(tmp, ficheiro(id)); // ou fica todo, ou fica o de antes
}
const PORQUE = {
  troca: "antes de se escolher outro save",
  editor: "save que estava no editor",
  navegador: "save que estava no navegador",
  zero: "antes de começar do zero",
  repor: "antes de repor uma cópia",
};
function porCopia(id, d, porque) {
  if (!Object.keys(d).length) return;
  mkdirSync(pasta(id), { recursive: true });
  let q = Date.now();
  while (existsSync(join(pasta(id), `${q}-${porque}.json`))) q++;
  writeFileSync(join(pasta(id), `${q}-${porque}.json`), JSON.stringify(d));
  for (const c of copias(id).slice(COPIAS)) rmSync(join(pasta(id), c.nome));
}
const tamanho = (d) => Object.entries(d).reduce((n, [k, v]) => n + k.length + v.length, 0);
export const copias = (id) =>
  (existsSync(pasta(id)) ? readdirSync(pasta(id)) : [])
    .map((nome) => ({ nome, m: nome.match(/^(\d+)-(\w+)\.json$/) }))
    .filter((c) => c.m)
    .map(({ nome, m }) => ({
      nome,
      quando: +m[1],
      porque: PORQUE[m[2]] ?? m[2],
      tamanho: statSync(join(pasta(id), nome)).size,
    }))
    .sort((a, b) => b.quando - a.quando);
export const estadoDoSave = (id) => {
  const s = lerSave(id);
  return {
    v: s.v,
    quando: s.quando,
    chaves: Object.keys(s.d).length,
    tamanho: tamanho(s.d),
    copias: copias(id),
  };
};
export function apagarSave(id) {
  const s = lerSave(id);
  porCopia(id, s.d, "zero");
  if (s.v) escrever(id, { v: s.v + 1, quando: Date.now(), d: {} });
  return estadoDoSave(id);
}
export function reporSave(id, nome) {
  if (!copias(id).some((c) => c.nome === nome)) throw new Erro("não há essa cópia do save", 404);
  const s = lerSave(id);
  const d = JSON.parse(readFileSync(join(pasta(id), nome), "utf8"));
  porCopia(id, s.d, "repor");
  escrever(id, { v: s.v + 1, quando: Date.now(), d });
  return estadoDoSave(id);
}

const soTexto = (d) =>
  d &&
  typeof d === "object" &&
  !Array.isArray(d) &&
  Object.values(d).every((v) => typeof v === "string");
/** O que a página do jogo pede. O jogo é código do projeto: só mexe no save dele. */
export async function pedidoDoSave(id, q) {
  if (q?.a === "ler") {
    // ao recarregar, a página nova pode chegar antes da despedida da antiga: espera-se por ela
    const ja = () => {
      const g = q.adeus && paginas.get(id + String(q.adeus[0]));
      return g && g.n >= q.adeus[1] ? g : null;
    };
    for (let i = 0; q.adeus && i < 30 && !ja(); i++) await new Promise((r) => setTimeout(r, 50));
    return { ...lerSave(id), base: ja()?.v ?? null };
  }
  const s = lerSave(id);
  if (q?.a === "muda") {
    if (!soTexto(q.p) || !Array.isArray(q.t)) throw new Erro("save inválido");
    const quem = id + String(q.pag);
    const antes = paginas.get(quem);
    if (antes && antes.n >= q.n) return { v: -1, seguido: false }; // chegou depois de um mais novo da mesma página
    const d = new Map(Object.entries(s.d)); // um Map: uma chave «__proto__» é só mais uma chave
    for (const k of q.t) d.delete(String(k));
    for (const [k, v] of Object.entries(q.p)) d.set(k, v);
    escrever(id, { v: s.v + 1, quando: Date.now(), d: Object.fromEntries(d) });
    const seguido = s.v === q.de;
    paginas.delete(quem);
    paginas.set(quem, { n: q.n, v: seguido ? s.v + 1 : -1 });
    if (paginas.size > 200) paginas.delete(paginas.keys().next().value);
    return { v: seguido ? s.v + 1 : -1, seguido };
  }
  if (q?.a === "fica") {
    // escolheu-se um de dois saves; o outro fica como cópia
    if (!soTexto(q.d)) throw new Erro("save inválido");
    if (q.qual === "este") {
      porCopia(id, s.d, "troca");
      escrever(id, { v: s.v + 1, quando: Date.now(), d: q.d });
      return { v: s.v + 1 };
    }
    porCopia(id, q.d, q.onde === "editor" ? "editor" : "navegador");
    return { v: s.v };
  }
  throw new Erro("pedido desconhecido");
}

/** Corre na página, antes de tudo o resto. */
function cliente(onde, forca) {
  const MARCA = "oficina:save";
  // o editor pede isto antes de fechar o jogo. Responde-se sempre, para ele não ficar à espera
  let guardarJa = async () => {};
  addEventListener("message", async (e) => {
    if (parent === window || e.source !== parent || e.data?.oficina !== "guardar") return;
    await guardarJa().catch(() => {});
    parent.postMessage({ oficina: "guardado" }, "*");
  });
  const ls = (() => {
    try {
      return localStorage;
    } catch {
      return null;
    }
  })();
  // os testes e as IA abrem o jogo num browser sem janela: não podem mexer no save de quem joga
  const parado = () => {
    try {
      if (new URLSearchParams(location.search).has("semsave"))
        sessionStorage["oficina:semsave"] = "1";
      return sessionStorage["oficina:semsave"] === "1";
    } catch {
      return false;
    }
  };
  if (!ls || (!forca && /Headless/.test(navigator.userAgent)) || parado()) return;
  const aqui = parent === window ? "navegador" : "editor";
  const tudo = () => {
    const d = {};
    for (let i = 0; i < ls.length; i++) {
      const k = ls.key(i);
      if (k !== MARCA)
        Object.defineProperty(d, k, {
          value: ls.getItem(k),
          enumerable: true,
          configurable: true,
          writable: true,
        });
    }
    return d;
  };
  const conta = (d) => {
    let h = 2166136261;
    for (const k of Object.keys(d).sort())
      for (const t of [k, d[k]]) {
        for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619);
        h = Math.imul(h ^ 31, 16777619);
      }
    return h >>> 0;
  };
  const marca = (() => {
    try {
      return JSON.parse(ls.getItem(MARCA));
    } catch {
      return null;
    }
  })();
  const marcar = (m) => {
    try {
      ls.setItem(MARCA, JSON.stringify(m));
    } catch {
      /* sem espaço */
    }
  };
  const pedir = (q) => {
    const x = new XMLHttpRequest();
    x.open("POST", onde, false);
    x.send(JSON.stringify(q));
    if (x.status !== 200) throw new Error("save: " + x.status);
    return JSON.parse(x.responseText);
  };
  // v: a versão comum de onde vem o que está aqui. -1: aqui faltam coisas que o outro sítio escreveu, e só se veem ao recarregar
  const pag = Math.random().toString(36).slice(2) + Date.now().toString(36);
  let antes = tudo();
  let v = 0;
  let n = 0;
  let falhou = false;
  let aSair = false;
  try {
    const s = pedir({ a: "ler", adeus: marca?.adeus });
    const meu = conta(antes);
    const dele = conta(s.d);
    const vazio = !Object.keys(antes).length;
    const usar = () => {
      for (const k of Object.keys(antes)) if (!(k in s.d)) ls.removeItem(k);
      for (const k of Object.keys(s.d)) if (antes[k] !== s.d[k]) ls.setItem(k, s.d[k]);
      antes = tudo();
      v = s.v;
    };
    const mudei = marca ? marca.h !== meu || (marca.adeus && s.base === null) : !vazio;
    const mudou = (s.base ?? marca?.v ?? 0) !== s.v;
    if (meu === dele || !mudei) usar();
    else if (!mudou)
      v = pedir({
        a: "muda",
        pag,
        n: ++n,
        de: s.v,
        p: antes,
        t: Object.keys(s.d).filter((k) => !(k in antes)),
      }).v;
    else return escolher(s);
    marcar({ v, h: conta(antes) });
  } catch (e) {
    falhou = true;
    console.warn("O save não ficou em comum entre o editor e o navegador: " + e.message);
  }

  // ---------- o que muda vai para lá ----------
  let relogio = 0;
  let aEnviar = null;
  let avisei = false;
  const diferenca = () => {
    const d = tudo();
    const p = {};
    const t = [];
    let q = 0;
    for (const k of Object.keys(d))
      if (antes[k] !== d[k]) {
        Object.defineProperty(p, k, { value: d[k], enumerable: true });
        q++;
      }
    for (const k of Object.keys(antes))
      if (!(k in d)) {
        t.push(k);
        q++;
      }
    return q ? { d, texto: JSON.stringify({ a: "muda", pag, n: ++n, de: v, p, t }) } : null;
  };
  const enviar = () => {
    relogio = 0;
    if (aEnviar) return;
    const m = diferenca();
    if (!m) return;
    aEnviar = fetch(onde, { method: "POST", body: m.texto })
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status);
        const j = await r.json();
        antes = m.d;
        falhou = false;
        v = j.v;
        if (!j.seguido && !avisei) {
          avisei = true;
          console.warn(
            "Este jogo está aberto em dois sítios ao mesmo tempo: em cada coisa guardada fica a última escrita.",
          );
        }
        marcar({ v, h: conta(antes) });
      })
      .catch(() => {
        falhou = true;
      })
      .finally(() => {
        aEnviar = null;
        if (!diferenca()) return;
        if (document.hidden && !falhou) enviar();
        else relogio ||= setTimeout(enviar, falhou ? 3000 : 150);
      });
  };
  guardarJa = async () => {
    await aEnviar;
    clearTimeout(relogio);
    enviar();
    await aEnviar;
  };
  // à saída já não há tempo para esperar. O browser só leva 64 KB: se não couber, a marca fica como estava e o save sobe da próxima vez
  const despedir = () => {
    const m = diferenca();
    if (m && navigator.sendBeacon(onde, m.texto)) {
      marcar({ v, h: conta(m.d), adeus: [pag, n] });
      antes = m.d;
    }
  };
  // numa página escondida o browser atrasa os temporizadores (até um minuto): aí envia-se logo que o jogo acabe o que está a guardar
  const mexeu = () => {
    if (aSair) despedir();
    else if (document.hidden) {
      if (!relogio) {
        relogio = -1;
        queueMicrotask(enviar);
      }
    } else relogio ||= setTimeout(enviar, 150);
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      clearTimeout(relogio);
      enviar();
    }
  });
  for (const n of ["setItem", "removeItem", "clear"]) {
    const era = Storage.prototype[n];
    Storage.prototype[n] = function (...a) {
      const r = era.apply(this, a);
      if (this === ls && a[0] !== MARCA) mexeu();
      return r;
    };
  }
  setInterval(() => {
    if (!relogio && !aEnviar && diferenca()) enviar();
  }, 2000); // localStorage.x = 1 não passa pelo setItem
  addEventListener("pagehide", () => {
    aSair = true;
    despedir();
  }); // o jogo pode guardar depois disto: vai no mexeu()
  addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });

  // ---------- dois saves diferentes: escolhe quem joga ----------
  function escolher(s) {
    window.stop();
    const outro = aqui === "editor" ? "no navegador" : "no editor";
    const kb = (d) => {
      const n = Object.keys(d).reduce((q, k) => q + k.length + d[k].length, 0);
      return n < 1024 ? n + " letras" : (n / 1024).toFixed(1).replace(".", ",") + " KB";
    };
    document.documentElement.innerHTML = `<head><meta charset="utf-8"><title>Dois saves</title><style>body{margin:0;min-height:100vh;display:grid;place-content:center;background:#15181e;color:#e8ecf2;font:16px/1.5 system-ui,sans-serif}main{max-width:560px;padding:24px}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 16px;color:#aeb7c4}div{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:16px}button{font:inherit;text-align:left;padding:14px;border-radius:8px;border:1px solid #3a4250;background:#1f242d;color:inherit;cursor:pointer}button:hover,button:focus-visible{border-color:#ff9d3c;outline:0}strong,small{display:block}small{color:#aeb7c4}</style></head><body><main><h1>Este jogo tem dois saves</h1><p>Até agora, o editor e o navegador guardavam à parte. Escolhe com qual queres continuar nos dois. O outro fica guardado como cópia: no editor, em Abrir, Save do jogo.</p><div><button id="este"><strong></strong><small></small></button><button id="outro"><strong></strong><small></small></button></div></main></body>`;
    const [a, b] = ["este", "outro"].map((i) => document.getElementById(i));
    const por = (x, t, q) => {
      x.children[0].textContent = t;
      x.children[1].textContent = q;
    };
    por(a, "O que está " + (aqui === "editor" ? "no editor" : "neste navegador"), kb(antes));
    por(
      b,
      s.v && !Object.keys(s.d).length ? "Começar do zero" : "O que está " + outro,
      (Object.keys(s.d).length ? kb(s.d) + ", guardado a " : "apagado a ") +
        new Date(s.quando).toLocaleString("pt-PT"),
    );
    const fica = (qual) => () => {
      const r = pedir({ a: "fica", qual, onde: aqui, d: antes });
      if (qual === "outro") {
        for (const k of Object.keys(antes)) ls.removeItem(k);
        for (const k of Object.keys(s.d)) ls.setItem(k, s.d[k]);
      }
      marcar({ v: r.v, h: conta(tudo()) });
      location.reload();
    };
    a.onclick = fica("este");
    b.onclick = fica("outro");
    a.focus();
  }
}
/** O pedaço de página que põe o save em comum. forca: também num browser sem janela (só para o teste disto). */
export const scriptDoSave = (onde, forca = process.env.OFICINA_SAVE_EM_TESTE === "1") =>
  `<script>(${cliente})(${JSON.stringify(onde)},${forca})</script>`;
