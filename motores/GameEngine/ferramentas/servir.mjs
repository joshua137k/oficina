#!/usr/bin/env node
// Mostra um projeto no browser, só neste PC e sem mais nada: node servir.mjs <pasta> [--porta 8765] [--sem-abrir]
//
// É também o «correr.mjs» de um projeto exportado: node correr.mjs. Por isso não importa nada do motor.
// Um projeto sem a pasta motor/ vai buscá-la ao motor de quem o chama (motor.mjs servir <pasta>).
// A física e os voxels precisam do Rust compilado: num projeto exportado está em build/ab-runtime/.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ktx2": "image/ktx2",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".wav": "audio/wav",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".woff2": "font/woff2",
};
const PONTE = "ab-runtime/bridge.js";

/** Junta à página a ponte do AppBuilder, como ele faz ao compilar. @param {string} pagina */
function comPonte(pagina) {
  if (pagina.includes(PONTE)) return pagina;
  const etiqueta = `<script src="/${PONTE}"></script>`;
  return /<head[^>]*>/i.test(pagina)
    ? pagina.replace(/<head[^>]*>/i, (cabeca) => cabeca + etiqueta)
    : etiqueta + pagina;
}

/**
 * O ficheiro de um pedido.
 * @param {string} pasta
 * @param {string | null} motor A pasta do motor, para um projeto que não a tem
 * @param {string} endereco
 * @returns {string | null} null se não se pode dar
 */
function ficheiroDe(pasta, motor, endereco) {
  const caminho = normalize(decodeURIComponent(endereco)).replace(/^[\\/]+/, "");
  const partes = caminho.split(sep);
  if (partes.some((parte) => parte.startsWith("."))) return null;
  // num projeto completo está em build/; numa exportação para a Web está logo na pasta
  if (partes[0] === "ab-runtime" && !existsSync(join(pasta, "ab-runtime")))
    return join(pasta, "build", caminho);
  if (partes[0] === "motor" && motor && !existsSync(join(pasta, "motor", "index.js")))
    return join(motor, ...partes.slice(1));
  return join(pasta, caminho);
}

/**
 * @param {{ pasta: string, motor?: string | null, porta?: number }} opcoes
 * @returns {Promise<{ endereco: string, porta: number, parar: () => void }>}
 */
export function servir({ pasta, motor = null, porta = 8765 }) {
  const temPonte = existsSync(join(pasta, "build", PONTE));
  const servidor = createServer((pedido, resposta) => {
    const falta = () => resposta.writeHead(404).end("não existe");
    try {
      let ficheiro = ficheiroDe(pasta, motor, new URL(pedido.url, "http://x").pathname);
      if (!ficheiro || !existsSync(ficheiro)) return falta();
      if (statSync(ficheiro).isDirectory()) ficheiro = join(ficheiro, "index.html");
      if (!existsSync(ficheiro)) return falta();
      const tipo = TIPOS[extname(ficheiro).toLowerCase()] ?? "application/octet-stream";
      resposta.writeHead(200, { "content-type": tipo, "cache-control": "no-store" });
      if (temPonte && extname(ficheiro) === ".html")
        return resposta.end(comPonte(readFileSync(ficheiro, "utf8")));
      createReadStream(ficheiro).pipe(resposta);
    } catch {
      resposta.headersSent ? resposta.destroy() : falta();
    }
  });
  return new Promise((pronto, falhou) => {
    servidor.once("error", falhou);
    servidor.listen(porta, "127.0.0.1", () => {
      const { port } = servidor.address();
      pronto({
        endereco: `http://127.0.0.1:${port}/`,
        porta: port,
        parar() {
          servidor.closeAllConnections();
          servidor.close();
        },
      });
    });
  });
}

/** @param {string} endereco */
function abrirNoBrowser(endereco) {
  const comando = { win32: ["cmd", "/c", "start", ""], darwin: ["open"] };
  const [programa, ...argumentos] = comando[process.platform] ?? ["xdg-open"];
  spawn(programa, [...argumentos, endereco], { stdio: "ignore", detached: true }).unref();
}

/**
 * O que a linha de comandos faz: serve, diz onde, e abre o browser.
 * @param {{ pasta: string, motor?: string | null, argumentos: string[], porta?: number }} opcoes
 */
export async function servirPelaLinha({ pasta, motor = null, argumentos, porta = 8765 }) {
  const pedida = argumentos.indexOf("--porta");
  const escolhida = pedida >= 0 ? Number(argumentos[pedida + 1]) : porta;
  try {
    const { endereco } = await servir({ pasta, motor, porta: escolhida });
    console.log(`${endereco}  (Ctrl+C para parar)`);
    if (!argumentos.includes("--sem-abrir")) abrirNoBrowser(endereco);
  } catch (erro) {
    const ocupada = erro.code === "EADDRINUSE";
    console.error(ocupada ? `a porta ${escolhida} está ocupada: usa --porta` : erro.message);
    process.exitCode = 1;
  }
}

const eu = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(eu)) {
  const [pasta, ...argumentos] = process.argv.slice(2);
  const outra = pasta && !pasta.startsWith("--");
  await servirPelaLinha({
    pasta: outra ? pasta : dirname(eu),
    argumentos: outra ? argumentos : process.argv.slice(2),
  });
}
