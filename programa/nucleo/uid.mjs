// UIDs estáveis nos recursos (recursos.uid.json): deteta ficheiros movidos ou renomeados fora do editor
// (Explorador do Windows, Git) e repara automaticamente as referências nas cenas e em projeto.json.
import { createHash, randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, writeFileSync } from "node:fs";
import { extname, join } from "node:path";
import { ficheiros } from "./projetos.mjs";

export const FICHEIRO_UID = "recursos.uid.json";
const EXT_RECURSOS =
  /\.(glb|gltf|png|jpe?g|webp|hdr|mp3|ogg|wav|m4a|glsl|fios|js|mjs|json)$/i;
const IGNORAR = new Set([FICHEIRO_UID, "app.json", "motor.json", "projeto.json", "package.json"]);

/** Impressão digital rápida (tamanho + SHA-1 dos primeiros e últimos 64 KB). */
function impressaoDigital(caminhoReal) {
  const st = statSync(caminhoReal);
  const h = createHash("sha1");
  const bloco = 65536;
  const fd = openSync(caminhoReal, "r");
  try {
    const buf = Buffer.alloc(Math.min(bloco, st.size));
    if (st.size > 0) {
      const lidos = readSync(fd, buf, 0, buf.length, 0);
      h.update(buf.subarray(0, lidos));
      if (st.size > bloco) {
        const fim = Buffer.alloc(Math.min(bloco, st.size - bloco));
        const lidosFim = readSync(fd, fim, 0, fim.length, Math.max(bloco, st.size - fim.length));
        h.update(fim.subarray(0, lidosFim));
      }
    }
  } finally {
    closeSync(fd);
  }
  return { hash: h.digest("hex").slice(0, 16), tamanho: st.size };
}

function novoUid(mapa) {
  for (;;) {
    const id = "uid_" + randomBytes(5).toString("hex");
    if (!(id in mapa)) return id;
  }
}

/**
 * Lê o ficheiro recursos.uid.json de um projeto.
 * @param {{ pasta: string }} projeto
 * @returns {{ versao: number, mapa: Record<string, { caminho: string, hash: string, tamanho: number }> }}
 */
export function lerUids(projeto) {
  const f = join(projeto.pasta, FICHEIRO_UID);
  if (!existsSync(f)) return { versao: 1, mapa: {} };
  try {
    const j = JSON.parse(readFileSync(f, "utf8"));
    if (j && typeof j.mapa === "object") return { versao: 1, mapa: j.mapa };
  } catch {
    /* estragado: recria */
  }
  return { versao: 1, mapa: {} };
}

/** Substitui caminhos literais antigos pelos novos em cenas (.cena.json) e projeto.json. */
function repararReferencias(projeto, trocas) {
  if (!trocas.length) return [];
  const atualizados = [];
  const lista = ficheiros(projeto).filter(
    (f) =>
      !f.pasta &&
      (f.caminho.endsWith(".cena.json") ||
        f.caminho === "projeto.json" ||
        f.caminho.endsWith(".tema.json")),
  );
  for (const { caminho } of lista) {
    const real = join(projeto.pasta, caminho);
    let texto;
    try {
      texto = readFileSync(real, "utf8");
    } catch {
      continue;
    }
    let novoTexto = texto;
    for (const { de, para } of trocas) {
      const alvo = JSON.stringify(de);
      if (novoTexto.includes(alvo)) novoTexto = novoTexto.replaceAll(alvo, JSON.stringify(para));
    }
    if (novoTexto !== texto) {
      writeFileSync(real, novoTexto, "utf8");
      atualizados.push(caminho);
    }
  }
  return atualizados;
}

/**
 * Sincroniza os UIDs do projeto, deteta recursos movidos/renomeados fora do editor e repara cenas automaticamente.
 * @param {{ pasta: string }} projeto
 * @param {{ gravar?: boolean, reparar?: boolean }} [opcoes]
 */
export function sincronizarUids(projeto, { gravar = true, reparar = true } = {}) {
  const dados = lerUids(projeto);
  const mapa = dados.mapa;
  const atuais = ficheiros(projeto).filter(
    (f) => !f.pasta && !IGNORAR.has(f.caminho) && EXT_RECURSOS.test(f.caminho),
  );
  const existentes = new Set(atuais.map((f) => f.caminho));

  // Índice caminho -> uid já conhecido
  const porCaminho = new Map();
  const desaparecidos = [];
  for (const [uid, info] of Object.entries(mapa)) {
    if (existentes.has(info.caminho)) porCaminho.set(info.caminho, uid);
    else desaparecidos.push({ uid, ...info });
  }

  // Novos caminhos ainda sem UID (candidatos a serem ficheiros movidos/renomeados)
  const semUid = [];
  let mudou = false;
  for (const { caminho } of atuais) {
    const real = join(projeto.pasta, caminho);
    let fp;
    try {
      fp = impressaoDigital(real);
    } catch {
      continue;
    }
    const uidExistente = porCaminho.get(caminho);
    if (uidExistente) {
      const info = mapa[uidExistente];
      if (info.hash !== fp.hash || info.tamanho !== fp.tamanho) {
        info.hash = fp.hash;
        info.tamanho = fp.tamanho;
        mudou = true;
      }
    } else {
      semUid.push({ caminho, ...fp, ext: extname(caminho).toLowerCase() });
    }
  }

  // Emparelha desaparecidos com ficheiros novos de conteúdo idêntico e mesma extensão
  const movidos = [];
  const usados = new Set();
  for (const ant of desaparecidos) {
    const extAnt = extname(ant.caminho).toLowerCase();
    const par = semUid.find(
      (n) =>
        !usados.has(n.caminho) &&
        n.ext === extAnt &&
        n.tamanho === ant.tamanho &&
        n.hash === ant.hash &&
        n.tamanho > 0,
    );
    if (par) {
      usados.add(par.caminho);
      mapa[ant.uid] = { caminho: par.caminho, hash: par.hash, tamanho: par.tamanho };
      movidos.push({ uid: ant.uid, de: ant.caminho, para: par.caminho });
      mudou = true;
    }
  }

  // Atribui novos UIDs aos ficheiros realmente novos
  let novos = 0;
  for (const n of semUid) {
    if (usados.has(n.caminho)) continue;
    const uid = novoUid(mapa);
    mapa[uid] = { caminho: n.caminho, hash: n.hash, tamanho: n.tamanho };
    novos++;
    mudou = true;
  }

  // Limpa entradas de ficheiros apagados (só se não foram reatribuídos)
  for (const ant of desaparecidos) {
    if (mapa[ant.uid]?.caminho === ant.caminho) {
      delete mapa[ant.uid];
      mudou = true;
    }
  }

  const cenasAtualizadas = reparar && movidos.length ? repararReferencias(projeto, movidos) : [];

  if (gravar && (mudou || !existsSync(join(projeto.pasta, FICHEIRO_UID)))) {
    const ordenado = Object.fromEntries(
      Object.entries(mapa).sort(([, a], [, b]) => a.caminho.localeCompare(b.caminho)),
    );
    writeFileSync(
      join(projeto.pasta, FICHEIRO_UID),
      JSON.stringify({ versao: 1, mapa: ordenado }, null, 2) + "\n",
      "utf8",
    );
  }

  return { movidos, cenasAtualizadas, novos, total: Object.keys(mapa).length };
}
