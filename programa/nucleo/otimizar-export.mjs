// Auditoria e otimização automática de recursos na exportação (Web/Android):
// - Avisa sobre texturas gigantes (> 2048 px ou > 1,5 MB) e ficheiros órfãos não referenciados.
// - Converte texturas PNG/JPG pesadas da pasta exportada para WebP (usando Python Pillow ou ffmpeg se disponível)
//   sem nunca alterar os ficheiros originais do projeto.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join } from "node:path";

const IMG_CONVERTIVEL = /\.(png|jpe?g)$/i;
const IMG_QUALQUER = /\.(png|jpe?g|webp)$/i;
const ATIVO_VERIFICAVEL = /\.(glb|gltf|png|jpe?g|webp|hdr|mp3|ogg|wav|m4a)$/i;
const TEXTO_REF = /\.(cena\.json|json|m?js|html?|css)$/i;
const LIMITE_DIM = 2048;
const LIMITE_BYTES = 1.5 * 1024 * 1024;
const MIN_WEBP_BYTES = 128 * 1024;

/** Lê largura e altura do cabeçalho de um PNG ou JPEG em JS puro (sem dependências). */
export function dimensoesDaImagem(caminhoReal) {
  try {
    const buf = readFileSync(caminhoReal);
    // PNG: assinatura 89 50 4E 47, IHDR width/height em bytes 16..23
    if (buf.length >= 24 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
      return { largura: buf.readUInt32BE(16), altura: buf.readUInt32BE(20) };
    }
    // JPEG: procurar SOF0..SOF3 (0xFF 0xC0..0xC3)
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
      let i = 2;
      while (i + 8 < buf.length) {
        if (buf[i] !== 0xff) break;
        const m = buf[i + 1];
        const len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xc3) {
          return { altura: buf.readUInt16BE(i + 5), largura: buf.readUInt16BE(i + 7) };
        }
        if (len < 2) break;
        i += 2 + len;
      }
    }
  } catch {
    /* ignora */
  }
  return null;
}

/**
 * Audita os ficheiros exportados: deteta texturas gigantes e recursos órfãos não referenciados.
 * @param {string} para Pasta exportada.
 * @param {string[]} vao Lista de caminhos relativos exportados.
 * @returns {{ avisos: string[], gigantes: object[], orfaos: string[] }}
 */
export function auditarRecursosExportados(para, vao) {
  const avisos = [];
  const gigantes = [];
  const orfaos = [];

  // 1. Texturas grandes
  for (const c of vao) {
    if (!IMG_QUALQUER.test(c)) continue;
    const real = join(para, c);
    if (!existsSync(real)) continue;
    const bytes = statSync(real).size;
    const dim = dimensoesDaImagem(real);
    const grandeDim = dim && (dim.largura > LIMITE_DIM || dim.altura > LIMITE_DIM);
    const grandeBytes = bytes > LIMITE_BYTES;
    if (grandeDim || grandeBytes) {
      gigantes.push({ caminho: c, bytes, ...(dim ?? {}) });
    }
  }
  if (gigantes.length) {
    const amostra = gigantes
      .slice(0, 4)
      .map(
        (g) =>
          `${g.caminho} (${(g.bytes / 1048576).toFixed(1)} MB${g.largura ? `, ${g.largura}×${g.altura}` : ""})`,
      )
      .join(", ");
    avisos.push(
      `Texturas grandes na exportação (${gigantes.length}): ${amostra}${gigantes.length > 4 ? "…" : ""}. Considera reduzir para ≤ 2048 px ou WebP.`,
    );
  }

  // 2. Ficheiros órfãos (ativos não citados em nenhuma cena, script, HTML ou CSS)
  let corpus = "";
  for (const c of vao) {
    if (!TEXTO_REF.test(c)) continue;
    try {
      corpus += "\n" + readFileSync(join(para, c), "utf8");
    } catch {
      /* ignora */
    }
  }
  for (const c of vao) {
    if (!ATIVO_VERIFICAVEL.test(c)) continue;
    const nome = basename(c);
    if (/^(icone|icon|favicon|splash|logo)/i.test(nome)) continue;
    if (!corpus.includes(c) && !corpus.includes(nome)) orfaos.push(c);
  }
  if (orfaos.length) {
    const amostra = orfaos.slice(0, 5).join(", ") + (orfaos.length > 5 ? "…" : "");
    avisos.push(
      `Possíveis ficheiros órfãos (${orfaos.length}, não citados em cenas/código): ${amostra}. Podes pô-los em «naoExportar» no projeto.json.`,
    );
  }

  return { avisos, gigantes, orfaos };
}

/** Converte um PNG/JPG para WebP usando ffmpeg ou Python Pillow (se instalado). */
function converterParaWebp(origem, destino) {
  const ff = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-i", origem, "-quality", "82", destino], {
    windowsHide: true,
    timeout: 15000,
  });
  if (ff.status === 0 && existsSync(destino)) return true;
  const py = spawnSync(
    "py",
    [
      "-c",
      "import sys; from PIL import Image; Image.open(sys.argv[1]).save(sys.argv[2], 'WEBP', quality=82, method=4)",
      origem,
      destino,
    ],
    { windowsHide: true, timeout: 15000 },
  );
  return py.status === 0 && existsSync(destino);
}

/**
 * Converte para WebP o conteúdo das texturas PNG/JPG pesadas (> 128 KB) da pasta exportada.
 * O ficheiro fica com o mesmo nome: o browser reconhece o formato pelo conteúdo, e nenhuma referência
 * (nomes montados no código, caminhos relativos, .gltf) precisa de mudar.
 * @param {string} para Pasta exportada.
 * @param {string[]} vao Caminhos relativos exportados.
 * @param {(linha: string) => void} [registo]
 */
export function otimizarTexturasExportadas(para, vao, registo) {
  const candidatas = vao.filter((c) => {
    if (!IMG_CONVERTIVEL.test(c)) return false;
    if (/^(icone|icon|favicon|splash|logo)/i.test(basename(c))) return false;
    const real = join(para, c);
    return existsSync(real) && statSync(real).size >= MIN_WEBP_BYTES;
  });

  let convertidas = 0;
  let poupadosBytes = 0;
  for (const c of candidatas) {
    const original = join(para, c);
    const provisorio = original + ".provisorio.webp";
    if (!converterParaWebp(original, provisorio)) {
      rmSync(provisorio, { force: true });
      break;
    }
    const antes = statSync(original).size;
    const depois = statSync(provisorio).size;
    if (depois < antes * 0.85) {
      renameSync(provisorio, original);
      convertidas++;
      poupadosBytes += antes - depois;
    } else {
      rmSync(provisorio, { force: true });
    }
  }

  if (!convertidas) return { convertidas, poupadosBytes, avisos: [] };
  const msg =
    `Otimização WebP: ${convertidas} texturas convertidas (-${(poupadosBytes / 1048576).toFixed(2)} MB). ` +
    "Mantêm o nome, com o conteúdo em WebP.";
  registo?.(msg);
  return { convertidas, poupadosBytes, avisos: [msg] };
}
