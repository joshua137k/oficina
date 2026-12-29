// Núcleo da ferramenta de sprites: serve o modelo a um Chrome sem janela, recebe os píxeis e grava
// a folha PNG, o JSON e (opcional) o mapa de normais. Sem dependências npm.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { png } from "./png.mjs";

const aqui = dirname(fileURLToPath(import.meta.url));
const motor = resolve(aqui, "../../motor");
const TIPOS = {
  ".js": "text/javascript",
  ".html": "text/html; charset=utf-8",
  ".json": "application/json",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".bin": "application/octet-stream",
};

export function encontrarBrowser() {
  const p = process.env;
  const candidatos = [p.CHROME];
  if (process.platform === "win32") {
    for (const base of [p.ProgramFiles, p["ProgramFiles(x86)"], p.LOCALAPPDATA]) {
      if (base)
        candidatos.push(
          join(base, "Google/Chrome/Application/chrome.exe"),
          join(base, "Microsoft/Edge/Application/msedge.exe"),
        );
    }
  } else if (process.platform === "darwin") {
    candidatos.push("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
  } else {
    for (const n of ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"])
      candidatos.push(`/usr/bin/${n}`, `/snap/bin/${n}`);
  }
  const b = candidatos.find((c) => c && existsSync(c));
  if (!b)
    throw new Error(
      "não encontrei o Chrome, Chromium ou Edge. Define a variável CHROME com o caminho.",
    );
  return b;
}

async function noBrowser(caminhoModelo, pedido, { limite = 180000 } = {}) {
  const browser = encontrarBrowser();
  const pastaModelo = dirname(caminhoModelo);
  const chave = "/" + randomBytes(12).toString("hex");
  let terminar, falhar;
  const promessa = new Promise((ok, erro) => {
    terminar = ok;
    falhar = erro;
  });

  const servir = (res, base, relativo) => {
    const f = resolve(base, relativo);
    if (!f.startsWith(base + sep) || !existsSync(f) || !statSync(f).isFile())
      return res.writeHead(404).end();
    res.writeHead(200, {
      "content-type": TIPOS[extname(f).toLowerCase()] ?? "application/octet-stream",
    });
    res.end(readFileSync(f));
  };

  const servidor = createServer((req, res) => {
    let url;
    try {
      url = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      return res.writeHead(400).end();
    }
    if (!url.startsWith(chave + "/")) return res.writeHead(404).end();
    url = url.slice(chave.length + 1);
    if (req.method === "POST") {
      const partes = [];
      req.on("data", (d) => partes.push(d));
      req.on("end", () => {
        res.writeHead(204).end();
        const corpo = Buffer.concat(partes);
        if (url === "erro") falhar(new Error(corpo.toString()));
        else if (url === "resultado") terminar(corpo);
      });
      return;
    }
    if (url === "ferramenta/pagina.html") {
      res.writeHead(200, { "content-type": TIPOS[".html"] });
      return res.end(
        '<!doctype html><meta charset="utf-8"><script type="module" src="pagina.js"></script>',
      );
    }
    if (url === "ferramenta/pagina.js") return servir(res, aqui, "pagina.js");
    if (url === "pedido") {
      res.writeHead(200, { "content-type": TIPOS[".json"] });
      return res.end(JSON.stringify({ ...pedido, ficheiro: basename(caminhoModelo) }));
    }
    if (url.startsWith("motor/")) return servir(res, motor, url.slice(6));
    if (url.startsWith("modelo/")) return servir(res, pastaModelo, url.slice(7));
    res.writeHead(404).end();
  });
  await new Promise((ok) => servidor.listen(0, "127.0.0.1", ok));

  const perfil = mkdtempSync(join(tmpdir(), "motor-sprites-"));
  // SwiftShader (desenho por software): o resultado não depende da placa gráfica
  const processo = spawn(
    browser,
    [
      "--headless=new",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--force-color-profile=srgb",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-background-networking",
      "--disable-component-update",
      `--user-data-dir=${perfil}`,
      `http://127.0.0.1:${servidor.address().port}${chave}/ferramenta/pagina.html`,
    ],
    { stdio: "ignore" },
  );
  processo.on("error", (e) => falhar(e));
  const saiu = new Promise((ok) => processo.on("exit", ok));
  const relogio = setTimeout(() => falhar(new Error("o browser não respondeu a tempo")), limite);

  try {
    const corpo = await promessa;
    const n = corpo.readUInt32LE(0);
    return { info: JSON.parse(corpo.subarray(4, 4 + n).toString()), resto: corpo.subarray(4 + n) };
  } finally {
    clearTimeout(relogio);
    processo.kill();
    servidor.closeAllConnections();
    servidor.close();
    await Promise.race([saiu, new Promise((ok) => setTimeout(ok, 5000))]);
    try {
      rmSync(perfil, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    } catch {
      /* o sistema limpa depois */
    }
  }
}

function verificarModelo(modelo) {
  const caminho = resolve(modelo);
  if (!/\.(glb|gltf)$/i.test(caminho))
    throw new Error("o modelo tem de ser .glb ou .gltf: " + caminho);
  if (!existsSync(caminho)) throw new Error("não encontrei o modelo: " + caminho);
  return caminho;
}

/** Animações, tamanho e contagens de um modelo. */
export async function informacao(modelo) {
  return (await noBrowser(verificarModelo(modelo), { apenasInfo: true })).info;
}

/** "4" -> [0, 90, 180, 270]; "0,180" -> [0, 180]; 1 -> [270] (de frente). */
export function lerDirecoes(v = 1) {
  if (Array.isArray(v)) return v.map(Number);
  const s = String(v);
  if (s.includes(",")) return s.split(",").map(Number);
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 64)
    throw new Error('direções: um número (1 a 64) ou uma lista de graus, ex: "0,180"');
  if (n === 1) return [270];
  return Array.from({ length: n }, (_, i) => +((i * 360) / n).toFixed(3));
}

/** "andar:8,saltar:6:uma" -> [{nome:"andar",quadros:8},{nome:"saltar",quadros:6,ciclo:false}] */
export function lerAnimacoes(v) {
  if (!v) return null;
  if (Array.isArray(v)) return v;
  return String(v)
    .split(",")
    .map((parte) => {
      const [nome, quadros, modo] = parte.trim().split(":");
      return {
        nome,
        ...(quadros ? { quadros: Number(quadros) } : {}),
        ...(modo === "uma" ? { ciclo: false } : {}),
      };
    });
}

/**
 * gerarFolha({ modelo, saida, tamanho, direcoes, animacoes, fps, elevacao, normais, luz, sombra, pixelArt, rodarModelo })
 * saida: caminho sem extensão. Devolve os caminhos gravados e o JSON da folha.
 */
export async function gerarFolha({
  modelo,
  saida = null,
  tamanho = 128,
  direcoes = 1,
  animacoes = null,
  fps = 12,
  elevacao = 10,
  normais = false,
  luz = null,
  sombra = false,
  pixelArt = false,
  rodarModelo = 0,
}) {
  const caminho = verificarModelo(modelo);
  tamanho = Number(tamanho);
  if (!(tamanho >= 16 && tamanho <= 1024))
    throw new Error("tamanho (altura de cada quadro) entre 16 e 1024");
  elevacao = Number(elevacao);
  if (!(elevacao >= -89 && elevacao <= 89)) throw new Error("elevação entre -89 e 89 graus");
  luz ??= normais ? "plana" : "cozida";
  if (!["plana", "cozida"].includes(luz)) throw new Error('luz: "plana" ou "cozida"');
  const base = resolve(
    saida ?? join(dirname(caminho), basename(caminho).replace(/\.\w+$/, "")),
  ).replace(/\.(png|json)$/i, "");

  const { info, resto } = await noBrowser(caminho, {
    tamanho,
    elevacao,
    normais: !!normais,
    luz,
    sombra: !!sombra,
    pixelArt: !!pixelArt,
    rodarModelo: Number(rodarModelo),
    fps: Number(fps),
    direcoes: lerDirecoes(direcoes),
    animacoes: lerAnimacoes(animacoes),
  });

  const { dados, W, H } = info;
  const bytes = W * H * 4;
  mkdirSync(dirname(base), { recursive: true });
  const ficheiros = { imagem: base + ".png", dados: base + ".json" };
  writeFileSync(ficheiros.imagem, png(W, H, resto.subarray(0, bytes)));
  dados.imagem = basename(ficheiros.imagem);
  if (normais) {
    ficheiros.normais = base + "_normais.png";
    writeFileSync(ficheiros.normais, png(W, H, resto.subarray(bytes, bytes * 2)));
    dados.normais = basename(ficheiros.normais);
  }
  writeFileSync(ficheiros.dados, JSON.stringify(dados, null, 1) + "\n");
  return { ficheiros, dados, folha: [W, H] };
}
