// Um projeto aberto à rede local, para o ver no telemóvel. Está sempre fechado até alguém o abrir, e abre o menos possível:
//   só este projeto, só para ler, só no endereço de rede escolhido, só com a chave que vai no código QR (muda de cada vez).
// O editor, a API, os outros projetos e as pastas do servidor e do backoffice nunca saem deste PC.
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { networkInterfaces } from "node:os";
import { sep } from "node:path";
import { MOTOR, usaMotorDaOficina } from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import * as P from "./projetos.mjs";
import { svgQR } from "./qr.mjs";

const SAI =
  /\.(html?|js|css|json|wasm|png|jpe?g|webp|gif|svg|ico|avif|mp3|ogg|wav|m4a|mp4|webm|glb|gltf|bin|ktx2|hdr|fios|woff2?|ttf|otf|txt|csv|glsl|webmanifest)$/i;
const NUNCA = /(^|\/)(\.[^/]*|dist|node_modules|target|servidor|server|backoffice|nativo)(\/|$)/i;
/** Um ficheiro do projeto, ou do motor que ele usa, pode ir para a rede? */
export function podeSair(p, caminho, ficheiro) {
  if (NUNCA.test(caminho) || !SAI.test(caminho)) return false;
  try {
    const real = realpathSync(ficheiro);
    const raizes = usaMotorDaOficina(p.pasta) ? [p.pasta, MOTOR] : [p.pasta];
    return raizes.some((raiz) => real.startsWith(realpathSync(raiz) + sep));
  } catch {
    return true;
  } // não existe: dá 404
}

/** Os endereços deste PC em redes, o mais provável primeiro. */
export function redes() {
  const l = [];
  for (const [nome, e] of Object.entries(networkInterfaces()))
    for (const i of e ?? [])
      if (i.family === "IPv4" && !i.internal && !i.address.startsWith("169.254.")) {
        const tailscale = /tailscale/i.test(nome);
        const virtual = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|docker|Loopback/i.test(nome);
        l.push({
          nome,
          ip: i.address,
          texto: `${nome} (${i.address})${tailscale ? ": só os teus aparelhos com Tailscale" : virtual ? ": rede virtual, um telemóvel não chega cá" : ""}`,
          ordem: virtual ? 2 : tailscale ? 1 : 0,
        });
      }
  return l.sort((a, b) => a.ordem - b.ordem);
}
// a mesma porta de cada vez, por projeto: o que o jogo guarda no telemóvel é de cada endereço, e o endereço tem a porta
const portaDe = (id) => 23000 + (parseInt(id.slice(0, 6), 16) % 5000);

export function partilhaNaRede({ servirProjeto, passarLigacao, difundir, responder }) {
  let a = null; // { http, p, ip, porta, chave, cena, aparelhos }
  const estado = () =>
    a && {
      projeto: a.p.id,
      ip: a.ip,
      porta: a.porta,
      endereco: a.endereco,
      qr: svgQR(a.endereco),
      aparelhos: a.aparelhos.size,
      portaMudou: a.portaMudou,
    };
  const fechar = () => {
    if (!a) return false;
    const { http, p, tomadas } = a;
    a = null;
    http.close();
    http.closeAllConnections();
    for (const t of tomadas) t.destroy();
    difundir({ t: "rede", projeto: p.id, rede: null });
    return true;
  };

  async function abrir(p, { ip, cena = "", confirmado }) {
    if (confirmado !== true) throw new P.Erro("abrir à rede precisa de confirmação", 428);
    if (!redes().some((r) => r.ip === ip)) throw new P.Erro("este PC não tem o endereço " + ip);
    if (cena) P.dentro(p, cena);
    fechar();
    const eu = {
      p,
      ip,
      cena,
      chave: randomBytes(9).toString("base64url"),
      aparelhos: new Set(),
      tomadas: new Set(),
    };
    const base = "/" + eu.chave;
    const certo = (req) => req.headers.host === `${ip}:${eu.porta}`;
    const dentro = (req) =>
      (req.headers.cookie ?? "").split(/;\s*/).includes("oficina=" + eu.chave);
    const http = (eu.http = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, "http://x");
        const c = url.pathname;
        if (!certo(req)) return responder(res, 403, "endereço recusado");
        const comChave = c === base || c.startsWith(base + "/");
        if (!comChave && !dentro(req)) return responder(res, 404, "não existe");
        if (!eu.aparelhos.has(req.socket.remoteAddress)) {
          eu.aparelhos.add(req.socket.remoteAddress);
          if (a === eu) difundir({ t: "rede", projeto: p.id, rede: estado() });
        }
        if (c === base || c === base + "/") {
          res.writeHead(302, {
            Location: `${base}/p/${p.id}/index.html?vivo=1${cena ? "&cena=" + encodeURIComponent(cena) : ""}`,
            "Set-Cookie": `oficina=${eu.chave}; Path=/; HttpOnly; SameSite=Strict`,
            "Cache-Control": "no-store",
          });
          return res.end();
        }
        await servirProjeto(req, res, url, "p", p.id, { base, rede: true });
      } catch (e) {
        if (!res.headersSent)
          responder(
            res,
            Number.isInteger(e.codigo) ? e.codigo : 500,
            e instanceof P.Erro ? e.message : "falhou",
          );
        else res.end();
      }
    }));
    http.on("connection", (s) => {
      eu.tomadas.add(s);
      s.on("close", () => eu.tomadas.delete(s));
    });
    http.on("upgrade", (req, s, cabeca) => {
      if (!certo(req) || req.headers.origin !== `http://${ip}:${eu.porta}` || !dentro(req))
        return s.destroy();
      passarLigacao(p.id, req, s, cabeca);
    });
    const sempre = portaDe(p.id);
    for (const porta of [sempre, sempre + 5000, sempre + 10000, 0]) {
      try {
        await new Promise((ok, mal) => {
          http.once("error", mal);
          http.listen(porta, ip, () => {
            http.off("error", mal);
            ok();
          });
        });
        break;
      } catch (e) {
        if (!["EADDRINUSE", "EACCES"].includes(e.code) || porta === 0) throw e;
      }
    }
    eu.porta = http.address().port;
    eu.portaMudou = eu.porta !== sempre;
    eu.endereco = `http://${ip}:${eu.porta}${base}/`;
    a = eu;
    difundir({ t: "rede", projeto: p.id, rede: estado() });
    return estado();
  }
  return { abrir, fechar, estado };
}
