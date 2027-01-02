// O servidor da Oficina: serve o editor, os projetos e a API. Só atende este PC e só com a chave no endereço.
//
// O código de um projeto não é de confiança: pode ter um ciclo sem fim, ou vir de outra pessoa. Por isso cada projeto corre
// na sua própria origem, e o browser dá a cada uma um processo e um armazenamento à parte:
//   http://127.0.0.1:PORTA/<chave>/                        o editor e a API. Aqui nunca corre código de um projeto
//   http://p-<id>.localhost:PORTA/<chave do projeto>/p/<id>/     o projeto a correr
//   http://q-<id>.localhost:PORTA/...                            o mesmo projeto como segundo jogador, com o seu próprio armazenamento
//   http://v-<id>.localhost:PORTA/<chave do projeto>/vista/<id>/ a vista 3D do editor (usa o motor e os nós do projeto)
// Para o telemóvel há outro servidor, que só existe enquanto alguém o abre: rede.mjs.
// A chave do projeto sai da chave do editor, mas não a revela: com ela só se leem os ficheiros desse projeto.
// O armazenamento do browser é de cada origem, e a origem tem a porta: por isso a porta é sempre a mesma (nucleo.mjs).
import { PROJETOS } from "./pasta-projetos.mjs";
import { completarTextos } from "./textos.mjs";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { homedir, networkInterfaces } from "node:os";
import { basename, dirname, extname, join, parse, relative, resolve } from "node:path";
import { APPBUILDER, CASA, EDITOR, LIGHTRENDER, MOTOR, OFICINA } from "./caminhos.mjs";
import {
  abrirInstalador,
  comandoDeCompilar,
  estadoDoCompilador,
  infoDoCompilador,
  modoDeCompilar,
} from "./compilador.mjs";
import { criarEnsaios } from "./ensaios.mjs";
import { juntarMovimentos, movimentoGlb, procurarMovimentos, rigDe, temMovimentos } from "./movimentos.mjs";
import { gravarAnimacao } from "./poses.mjs";
import * as P from "./projetos.mjs";
import { basesDeProjetos } from "./bases.mjs";
import { copias } from "./copias.mjs";
import { guioesComNos, mudarFicheiro } from "./referencias.mjs";
import { converterModelo, servirModelo } from "./modelos3d.mjs";
import { modulo } from "./rust.mjs";
import { exportarHtml } from "./exportar-html.mjs";
import { exportarProjeto } from "./exportar.mjs";
import * as Motor from "../../motores/GameEngine/ferramentas/partilhado.mjs";
import { partilhaNaRede, podeSair, redes } from "./rede.mjs";
import { fugasDoJogo } from "./medidas.mjs";
import { arrumar } from "./legivel.mjs";
import { procurar } from "./procura.mjs";
import { aspetoDoMaterial } from "./imagens-do-modelo.mjs";
import { reporAntes, substituir } from "./substituir.mjs";
import { apagarSave, estadoDoSave, pedidoDoSave, reporSave, scriptDoSave } from "./saves.mjs";
import { servidoresDeProjetos } from "./servidores.mjs";
import { sitesExportados } from "./sites-exportados.mjs";
import { sincronizarUids } from "./uid.mjs";
import { verificarProjeto } from "./verificar.mjs";
import { correrEnsaio, correrTodosEnsaios, listarEnsaios } from "./ensaios-jogo.mjs";
import { contextoDoProjeto } from "./contexto-projeto.mjs";
import { criarCheckpoint, listarCheckpoints, restaurarCheckpoint } from "./checkpoints.mjs";

/** O que a janela 3D usa do editor. Ela corre noutra origem e só vê isto. */
const FICHEIROS_DA_VISTA = new Set([
  "vista.js",
  "vista2d.js",
  "vista-jogo2d.js",
  "vista-2d-caixas.js",
  "pincel-mapa2d.js",
  "grelha-do-mapa.js",
  "api-motor.js",
  "dentro.js",
  "mudancas.js",
  "vista-estados.js",
  "vista-poses.js",
  "poses-editar.js",
]);

const TIPOS = {
  html: "text/html",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  wasm: "application/wasm",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  ktx2: "image/ktx2",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  gif: "image/gif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  hdr: "image/vnd.radiance",
  fios: "application/octet-stream",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  woff2: "font/woff2",
  ttf: "font/ttf",
  glb: "model/gltf-binary",
  gltf: "model/gltf+json",
  txt: "text/plain",
  md: "text/plain",
  glsl: "text/plain",
  webmanifest: "application/manifest+json",
};
const tipoDe = (f) => {
  const t = TIPOS[extname(f).slice(1).toLowerCase()] ?? "application/octet-stream";
  return /^(text|application\/(json|manifest))/.test(t) ? t + "; charset=utf-8" : t;
};
const LIMITE = 512 * 1024 * 1024;

// A Oficina.exe é uma app compilada, e a ponte da janela dela aparece também nas páginas de dentro. O jogo não a pode ver:
// julgava-se compilado, esperava por ficheiros que não respondem e guardava no localStorage sem saber que há um save comum.
const SEM_A_PONTE_DA_JANELA = `<script>
for (const nome of ["NativeDesktop", "__NATIVE_PLATFORM__", "__NATIVE_TITLEBAR__"]) delete window[nome];
</script>`;

// vai em cada página de um projeto: passa a consola ao editor, dá sinal de vida e entrega-lhe as teclas dele (F5 e F8)
const ESPIA = `${SEM_A_PONTE_DA_JANELA}<script>(()=>{if(parent===window)return;const D=(m)=>{try{parent.postMessage(m,"*")}catch{}};const e=(t,a)=>{let x;try{x=a.map(x=>x instanceof Error?(x.stack||x.message):typeof x==="object"?JSON.stringify(x):String(x)).join(" ")}catch{x="(não se consegue mostrar)"}D({oficina:"consola",tipo:t,texto:x.slice(0,20000)})};for(const[n,t]of[["log","info"],["info","info"],["warn","aviso"],["error","erro"]]){const o=console[n];console[n]=(...a)=>{o.apply(console,a);e(t,a)}}addEventListener("error",v=>e("erro",[v.error||v.message]));addEventListener("unhandledrejection",v=>e("erro",[v.reason]));const vivo=()=>{const m=window.__motor,r=m?.render?.estatisticas;D({oficina:"vivo",fps:m?.estatisticas?.fps,contas:r&&Number.isFinite(r.triangulos)?{triangulos:r.triangulos,chamadas:r.chamadas,trianguloImagem:r.trianguloImagem,trianguloSombra:r.trianguloSombra,trianguloReflexo:r.trianguloReflexo}:null})};vivo();setInterval(vivo,500);if(/[/]vista[/]/.test(location.pathname))return;for(const[n,r]of[["alert"],["confirm",false],["prompt",null]])window[n]=(t="")=>{e("aviso",[n+"(): o browser não mostra esta janela dentro do editor. Usa «Noutra janela». Texto: "+t]);return r};addEventListener("message",v=>{if(v.source!==parent||v.data?.oficina!=="medir")return;let r=null,x=null;try{r=window.__arvore?.diagnostico?.()??null}catch(y){x=String(y.message)}D({oficina:"medida",r,x})});addEventListener("keydown",v=>{if(v.code==="F8"||(v.code==="F5"&&!v.ctrlKey)){v.preventDefault();v.stopImmediatePropagation();D({oficina:"tecla",code:v.code})}},true)})()</script>`;

/** O depurador: só se lê quando o editor o pede. Um jogo aberto noutra janela não o carrega. */
const DEPURADOR = `<script>
addEventListener("message", async (mensagem) => {
  if (parent === window || mensagem.source !== parent) return;
  if (typeof mensagem.data?.pedido !== "number") return;
  try {
    const { atender } = await import("./motor/cena/depurador-editor.js");
    atender(mensagem);
  } catch {
    const erro =
      "Este projeto tem uma cópia antiga do motor, sem depurador. No menu Projeto podes passá-lo a usar o da Oficina.";
    parent.postMessage({ oficina: "resposta", resposta: mensagem.data.pedido, erro }, mensagem.origin);
  }
});
</script>`;

// numa janela do browser ou num telemóvel, abertos pelo editor: recarrega quando um ficheiro do projeto muda
const VIVO = (base, id) =>
  `<script>if(parent===window&&new URLSearchParams(location.search).has("vivo"))new EventSource("${base}/vivo/${id}").onmessage=()=>location.reload()</script>`;
/** Dá à página de um projeto o SQLite que o AppBridge.db() usa em «Correr». Nas apps compiladas é a janela que o dá. */
const SQL_DO_ENSAIO = (base, id) =>
  `<script>window.__abEnsaio={sql:async(nome,sql,parametros)=>(await fetch("${base}/sql/${id}",{method:"POST",body:JSON.stringify({nome,sql,parametros:JSON.parse(parametros)})})).text()}</script>`;
/** Abre um endereço no browser de sempre. */
export const abrirBrowser = (u) => {
  if (process.env.OFICINA_SEM_BROWSER) return;
  (process.platform === "win32"
    ? spawn("rundll32.exe", ["url.dll,FileProtocolHandler", u], { detached: true, stdio: "ignore" })
    : spawn("xdg-open", [u], { detached: true, stdio: "ignore" })
  ).unref();
};

/**
 * O código de um módulo em Rust do projeto. O de um projeto sem cópia do motor junta-se aqui.
 * @param {{ pasta: string }} p
 * @param {string} nome
 * @returns {import("./rust.mjs").Fonte | null}
 */
function codigoRust(p, nome) {
  if (nome === "backoffice" && Motor.usaRustDaOficina(p.pasta)) return Motor.rustDoProjeto(p.pasta);
  const pasta = P.dentro(p, nome);
  return existsSync(join(pasta, "Cargo.toml")) ? pasta : null;
}

/** @param {string} obra */
const tirarObra = (obra) =>
  rmSync(obra, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });

/**
 * O AppBuilder só vê uma pasta: para um projeto sem cópia do motor, faz-se uma completa à parte.
 * @param {{ id: string, pasta: string }} p
 * @returns {string | null} null se o projeto se compila onde está
 */
function obraParaCompilar(p) {
  if (!Motor.estaIncompleto(p.pasta)) return null;
  const obras = join(CASA, "para-compilar");
  mkdirSync(obras, { recursive: true });
  // o que ficou de uma Oficina que fechou a meio. As outras podem estar a ser usadas por outra Oficina
  for (const nome of readdirSync(obras))
    if (Date.now() - statSync(join(obras, nome)).mtimeMs > 3 * 3600 * 1000)
      tirarObra(join(obras, nome));
  const obra = join(obras, `${p.id}-${randomBytes(3).toString("hex")}`);
  Motor.montar(p.pasta, obra, { semEnsaios: true });
  return obra;
}

/** porta: 0 é uma ao acaso (testes, MCP). portaMudou: a porta de sempre estava ocupada, e o editor avisa. */
export async function criarServidor({
  porta = 0,
  chave = randomBytes(18).toString("base64url"),
  portaMudou = false,
} = {}) {
  const chaveDe = (id) => createHmac("sha256", chave).update(id).digest("base64url").slice(0, 24);
  const enderecoDoJogo = (p) => `http://p-${p.id}.localhost:${real}/${chaveDe(p.id)}/p/${p.id}/`;
  const enderecoDaVista = (p) =>
    `http://v-${p.id}.localhost:${real}/${chaveDe(p.id)}/vista/${p.id}/`;
  const enderecoDoSegundo = (p) => enderecoDoJogo(p).replace("//p-", "//q-");
  let real = 0;
  const eu = {}; // o que isto devolve, para quem precisa de abrir o jogo
  const base = "/" + chave;
  const ouvintes = new Set();
  const vigias = new Map();
  const trabalhos = new Map();
  const janelas = new Map(); // janelas: projeto -> as que recarregam sozinhas
  const difundir = (m) => {
    const t = `data: ${JSON.stringify(m)}\n\n`;
    for (const r of ouvintes) r.write(t);
  };

  function vigiar(p) {
    if (vigias.has(p.id)) return;
    const pendentes = new Map();
    try {
      const v = watch(p.pasta, { recursive: true }, (_, nome) => {
        if (!nome) return;
        const c = String(nome).replaceAll("\\", "/");
        if (/^(motor|dist|\.git|\.oficina|node_modules)(\/|$)|\/target\/|\.oficina-tmp$/.test(c))
          return;
        clearTimeout(pendentes.get(c));
        pendentes.set(
          c,
          setTimeout(() => {
            pendentes.delete(c);
            let marca = null;
            try {
              const f = join(p.pasta, c);
              if (statSync(f).isFile())
                marca = statSync(f).size < 8e6 ? P.marcaDe(readFileSync(f)) : "grande";
            } catch {
              /* apagado */
            }
            difundir({ t: "ficheiro", projeto: p.id, caminho: c, marca });
            // vários ficheiros gravados de seguida dão uma só recarga
            clearTimeout(pendentes.get(""));
            pendentes.set(
              "",
              setTimeout(() => {
                for (const r of janelas.get(p.id) ?? []) r.write("data: mudou\n\n");
              }, 350),
            );
          }, 120),
        );
      });
      v.on("error", () => vigias.delete(p.id));
      vigias.set(p.id, v);
    } catch {
      /* sem vigia: o editor continua a funcionar */
    }
  }

  function trabalho(p, nome, cmd, args, opcoes = {}) {
    const t = {
      id: randomBytes(4).toString("hex"),
      projeto: p.id,
      nome,
      estado: "a correr",
      inicio: Date.now(),
      fim: null,
      registo: [],
      ficheiros: [],
    };
    trabalhos.set(t.id, t);
    const linha = (l) => {
      l = l.replace(/\x1b\[[0-9;]*m/g, "").trimEnd();
      if (!l) return;
      t.registo.push(l);
      if (t.registo.length > 2000) t.registo.splice(0, 500);
      difundir({ t: "trabalho", id: t.id, projeto: p.id, nome, linha: l });
    };
    difundir({ t: "trabalho", id: t.id, projeto: p.id, nome, estado: t.estado });
    t.acabou = new Promise((ok) => {
      const f = spawn(cmd, args, {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        ...opcoes,
      });
      t.parar = () => {
        t.parado = true;
        f.kill();
      };
      const resto = { a: "", b: "" };
      for (const [k, s] of [
        ["a", f.stdout],
        ["b", f.stderr],
      ])
        s.on("data", (d) => {
          const l = (resto[k] + d).split(/\r?\n|\r/);
          resto[k] = l.pop();
          l.forEach(linha);
        });
      const fim = (bem, porque) => {
        if (t.fim) return;
        linha(resto.a);
        linha(resto.b);
        if (porque) linha(porque);
        t.fim = Date.now();
        t.estado = bem ? "pronto" : t.parado ? "parado" : "falhou";
        try {
          opcoes.aoAcabar?.(t, bem);
        } catch (e) {
          t.estado = "falhou";
          linha(e.message);
        }
        difundir({
          t: "trabalho",
          id: t.id,
          projeto: p.id,
          nome,
          estado: t.estado,
          ficheiros: t.ficheiros,
        });
        ok(t);
      };
      f.on("error", (e) => fim(false, e.message));
      f.on("close", (c) => fim(c === 0, c === 0 || t.parado ? "" : `acabou com o código ${c}`));
    });
    return t;
  }
  const resumo = (t) => ({
    id: t.id,
    projeto: t.projeto,
    nome: t.nome,
    estado: t.estado,
    segundos: Math.round(((t.fim ?? Date.now()) - t.inicio) / 1000),
    ficheiros: t.ficheiros,
    registo: t.registo.slice(-200),
  });

  function compilar(p, alvo, teste = false) {
    if (!["windows", "android", "linux"].includes(alvo))
      throw new P.Erro("alvo desconhecido: " + alvo);
    if (
      [...trabalhos.values()].some(
        (t) => t.projeto === p.id && t.estado === "a correr" && t.nome.startsWith("Compilar"),
      )
    )
      throw new P.Erro("já há uma compilação deste projeto a correr", 409);
    const inicio = Date.now() - 2000;
    // os outros modos juntam eles o motor
    const obra = modoDeCompilar() === "servidor" ? obraParaCompilar(p) : null;
    const { programa, argumentos } = comandoDeCompilar(p.pasta, alvo, teste);
    return trabalho(p, "Compilar para " + alvo, programa, argumentos, {
      cwd: obra ?? p.pasta,
      aoAcabar(t, bem) {
        const d = join(p.pasta, "dist");
        if (obra) {
          if (bem) cpSync(join(obra, "dist"), d, { recursive: true });
          tirarObra(obra);
        }
        if (!bem) return;
        const rx = { windows: /-windows-amd64\.exe$/, linux: /-linux-amd64$/, android: /\.apk$/ }[
          alvo
        ];
        if (existsSync(d))
          t.ficheiros = readdirSync(d)
            .filter((f) => rx.test(f) && statSync(join(d, f)).mtimeMs >= inicio)
            .map((f) => ({ caminho: join(d, f), nome: f, tamanho: statSync(join(d, f)).size }));
        if (!t.ficheiros.length) {
          t.estado = "falhou";
          throw new Error("a compilação acabou sem deixar um ficheiro em dist");
        }
      },
    });
  }

  const servidores = servidoresDeProjetos({ trabalho });
  const sites = sitesExportados(abrirBrowser);
  const ensaios = criarEnsaios({ compilar, achar: P.achar });
  const sessoes = new Map();
  const recuperar = copias(sessoes); // os editores abertos
  const API = {
    copias: ({ id }) => recuperar.listar(P.projeto(id)),
    copiaGuardar: ({ id, ...c }) => recuperar.guardar(P.projeto(id), c),
    copiaTirar: ({ id, ...c }) => recuperar.tirar(P.projeto(id), c),
    estado: () => ({
      versao: 1,
      pasta: OFICINA,
      projetos: PROJETOS,
      luz: !!LIGHTRENDER,
    }),
    projetos: () => P.listar(),
    projeto: ({ id }) => {
      const p = P.projeto(id);
      P.marcarAberto(id);
      vigiar(p);
      const uids = p.exemplo ? null : sincronizarUids(p);
      return {
        ...p,
        ficheiros: P.ficheiros(p),
        uidsReparados: uids?.movidos ?? [],
        temMovimentos: temMovimentos(),
        motorVelho: P.motorVelho(p),
        motor: P.estadoDoMotor(p),
        avisoDoMotor: P.avisoDoMotor(p),
        enderecos: {
          jogo: enderecoDoJogo(p),
          segundo: enderecoDoSegundo(p),
          vista: enderecoDaVista(p),
        },
        portaMudou,
        rede: rede.estado()?.projeto === p.id ? rede.estado() : null,
      };
    },
    // fora do editor
    save: ({ id }) => {
      P.projeto(id);
      return estadoDoSave(id);
    },
    saveDoZero: ({ id, confirmado }) => {
      P.projeto(id);
      if (confirmado !== true) throw new P.Erro("começar do zero precisa de confirmação", 428);
      return apagarSave(id);
    },
    saveRepor: ({ id, copia }) => {
      P.projeto(id);
      return reporSave(id, copia);
    },
    dados: ({ id }) => bases.estado(P.projeto(id).id),
    dadosDoZero: async ({ id, confirmado }) => {
      P.projeto(id);
      if (confirmado !== true) throw new P.Erro("começar do zero precisa de confirmação", 428);
      await bases.doZero(id);
      return bases.estado(id);
    },
    abrirNoBrowser: ({ id, cena }) => {
      const p = P.projeto(id);
      if (cena) P.dentro(p, cena);
      vigiar(p);
      const u = `${enderecoDoJogo(p)}index.html?vivo=1${cena ? "&cena=" + encodeURIComponent(cena) : ""}`;
      abrirBrowser(u);
      return u;
    },
    redes: () => redes(),
    naRede: ({ id, ...o }) => {
      const p = P.projeto(id);
      vigiar(p);
      return rede.abrir(p, o);
    },
    foraDaRede: () => rede.fechar(),
    servidor: ({ id }) => servidores.estado(P.projeto(id)),
    servidorArrancar: ({ id, confirmado }) => servidores.arrancar(P.projeto(id), confirmado),
    servidorParar: ({ id }) => servidores.parar(id),
    criar: (d) => P.criar(d),
    juntar: ({ pasta }) => P.juntarPasta(pasta),
    ficheiros: ({ id }) => P.ficheiros(P.projeto(id)),
    uids: ({ id }) => sincronizarUids(P.projeto(id)),
    ler: ({ id, caminho }) => P.ler(P.projeto(id), caminho),
    gravar: ({ id, caminho, texto, marca }) => P.gravar(P.projeto(id), caminho, texto, marca),
    pasta: ({ id, caminho }) => P.criarPasta(P.projeto(id), caminho),
    converter: ({ id, caminho, substituir }) =>
      converterModelo(P.projeto(id), caminho, { substituir: !!substituir }),
    renomear: ({ id, de, para }) => mudarFicheiro(P.projeto(id), de, para),
    arrumar: async ({ texto }) => {
      try {
        return { texto: await arrumar(String(texto)) };
      } catch (e) {
        throw new P.Erro("não arrumei, porque o código tem um erro: " + e.message.split("\n")[0]);
      }
    },
    procurar: ({ id, texto, igual, palavra, limite, abertos }) =>
      procurar(P.projeto(id), texto, {
        igual: !!igual,
        palavra: !!palavra,
        limite,
        abertos: abertos && typeof abertos === "object" ? abertos : {},
      }),
    substituir: ({ id, texto, por, igual, palavra, so, experimentar }) =>
      substituir(P.projeto(id), texto, por, {
        igual: !!igual,
        palavra: !!palavra,
        so: Array.isArray(so) ? so : undefined,
        experimentar: !!experimentar,
      }),
    reporAntes: ({ id, copia }) => reporAntes(P.projeto(id), copia),
    aspetoDoMaterial: ({ id, modelo, material, mapas }) =>
      aspetoDoMaterial(P.projeto(id), modelo, String(material), !!mapas),
    guioesCom: ({ id, nomes }) => guioesComNos(P.projeto(id), nomes),
    lixo: ({ id, caminho }) => P.paraOLixo(P.projeto(id), caminho),
    vida: ({ id }) => P.juntarVida(P.projeto(id)),
    fisica: ({ id, qual }) => P.escolherFisica(P.projeto(id), qual),
    textos: ({ id, linguas }) => completarTextos(P.projeto(id), linguas),
    motor: ({ id }) => P.atualizarMotor(P.projeto(id)),
    motorPassar: ({ id, aceitar, experimentar }) =>
      P.usarMotorDaOficina(P.projeto(id), { aceitar: !!aceitar, experimentar: !!experimentar }),
    exportar: ({ id, destino }) => exportarProjeto(P.projeto(id).pasta, destino),
    compilar: ({ id, alvo, teste }) => resumo(compilar(P.projeto(id), alvo, teste)),
    testar: ({ id, acao, ...argumentos }) => ensaios.pedir(P.projeto(id), acao, argumentos),
    compilador: () => estadoDoCompilador(),
    compiladorInfo: () => infoDoCompilador(),
    compiladorInstalar: ({ alvo }) => abrirInstalador(alvo),
    exportarHtml: ({ id }) => exportarHtml(P.projeto(id).pasta),
    abrirHtml: ({ id }) => sites.abrir(P.projeto(id)),
    trabalhos: ({ id }) =>
      [...trabalhos.values()]
        .filter((t) => !id || t.projeto === id)
        .slice(-20)
        .reverse()
        .map(resumo),
    parar: ({ trabalho: t }) => {
      trabalhos.get(t)?.parar?.();
      return true;
    },
    mostrar: ({ id, caminho = "." }) => {
      const f = P.dentro(P.projeto(id), caminho);
      if (process.platform === "win32")
        spawn("explorer.exe", statSync(f).isDirectory() ? [f] : ["/select,", f], {
          detached: true,
          stdio: "ignore",
        }).unref();
      return true;
    },
    pastas: ({ em }) => {
      const p = resolve(em || PROJETOS);
      const d = existsSync(p) ? p : homedir();
      return {
        em: d,
        pai: dirname(d) === d ? null : dirname(d),
        discos:
          process.platform === "win32"
            ? "CDEFGH"
                .split("")
                .map((l) => l + ":\\")
                .filter((l) => existsSync(l))
            : ["/"],
        casa: homedir(),
        projeto: existsSync(join(d, "app.json")),
        pastas: readdirSync(d, { withFileTypes: true })
          .filter((e) => e.isDirectory() && !/^[.$]/.test(e.name))
          .map((e) => ({ nome: e.name, projeto: existsSync(join(d, e.name, "app.json")) }))
          .sort((a, b) => b.projeto - a.projeto || a.nome.localeCompare(b.nome)),
      };
    },
    // cena: a cena exportada pelo motor (criarGravador). modo: "sondas" (luz assada) ou "imagem"
    luz: ({ id, cena, modo, saida, opcoes = {} }) => {
      if (!LIGHTRENDER) throw new P.Erro("não encontrei o Light Render neste PC");
      const p = P.projeto(id);
      const f = P.dentro(p, saida);
      const entrada = join(CASA, "luz-" + p.id + ".json");
      if (/^(motor|dist)\//.test(saida) || !/\.(json|png|exr|mp4)$/.test(saida))
        throw new P.Erro("destino inválido: " + saida);
      writeFileSync(entrada, typeof cena === "string" ? cena : JSON.stringify(cena));
      const extra = [];
      for (const [k, v] of Object.entries(opcoes)) {
        if (!/^[a-z-]+$/.test(k)) continue;
        if (v === true) extra.push("--" + k);
        else if (v !== false && v != null && Number.isFinite(+v)) extra.push("--" + k, String(+v));
      }
      return resumo(
        trabalho(
          p,
          modo === "sondas" ? "Assar a luz" : "Imagem com ray tracing",
          LIGHTRENDER,
          [modo === "sondas" ? "sondas" : "render", entrada, "-o", f, ...extra],
          {
            aoAcabar(t, bem) {
              if (bem && existsSync(f))
                t.ficheiros = [
                  {
                    caminho: f,
                    nome: basename(f),
                    relativo: relative(p.pasta, f).replaceAll("\\", "/"),
                    tamanho: statSync(f).size,
                  },
                ];
            },
          },
        ),
      );
    },
    esqueleto: ({ ossos }) => rigDe(ossos),
    movimentos: (d) => procurarMovimentos(d),
    gravarAnimacao: ({ id, caminho, nome, duracao, canais }) =>
      gravarAnimacao(P.projeto(id), caminho, nome, { duracao, canais }),
    juntarMovimentos: ({ id, caminho, rig, nomes }) =>
      juntarMovimentos(P.projeto(id), caminho, rig, nomes),
    verificar: ({ id }) => verificarProjeto(P.projeto(id)),
    ensaiosListar: ({ id }) => listarEnsaios(P.projeto(id)),
    ensaiosCorrer: async ({ id, caminho }) => {
      const res = await correrEnsaio(eu, P.projeto(id), caminho);
      return {
        ...res.resumo,
        notas: res.notas,
        fotos: res.fotos.map((f) => ({ rotulo: f.rotulo, png: f.buffer.toString("base64") })),
      };
    },
    ensaiosCorrerTodos: async ({ id }) => {
      const todos = await correrTodosEnsaios(eu, P.projeto(id));
      return {
        ok: todos.ok,
        total: todos.total,
        passaram: todos.passaram,
        falharam: todos.falharam,
        resultados: todos.resultados.map((r) => ({
          ...(r.resumo ?? {
            caminho: r.caminho,
            nome: r.nome,
            ok: r.ok,
            duracaoMs: r.duracaoMs,
            passou: r.passou,
            falhou: r.falhou,
            errosConsola: r.errosConsola,
            afirmacoes: r.afirmacoes,
          }),
          fotoFinal: r.fotos?.length ? r.fotos.at(-1).buffer.toString("base64") : null,
        })),
      };
    },
    contextoProjeto: ({ id }) => contextoDoProjeto(P.projeto(id), { detalhe: "resumo" }),
    checkpointsListar: ({ id }) => listarCheckpoints(P.projeto(id)),
    checkpointCriar: ({ id, titulo, resumo }) =>
      criarCheckpoint(P.projeto(id), { titulo: titulo || "Checkpoint manual", autor: "humano", resumo: resumo || "" }),
    checkpointRestaurar: ({ id, checkpointId }) => restaurarCheckpoint(P.projeto(id), checkpointId),
    fugas: ({ id, cena, vezes }) => {
      const p = P.projeto(id);
      if (cena) P.dentro(p, cena);
      return fugasDoJogo(eu, p, { cena, vezes });
    },
    documentos: ({ qual }) => {
      const f = {
        guia: join(MOTOR, "docs", "GUIA.md"),
        appbuilder: join(APPBUILDER, "README.md"),
        oficina: join(OFICINA, "README.md"),
      }[qual];
      if (!f || !existsSync(f)) throw new P.Erro("não há esse documento", 404);
      return readFileSync(f, "utf8");
    },
  };

  function servir(res, f, { espia = null, trocar = null, cabecalhos = null } = {}) {
    if (!existsSync(f) || !statSync(f).isFile())
      return responder(res, 404, "não existe: " + basename(f));
    const cab = {
      "Content-Type": tipoDe(f),
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
      ...cabecalhos,
    };
    if (espia === null && !trocar) {
      res.writeHead(200, { ...cab, "Content-Length": statSync(f).size });
      return void createReadStream(f).pipe(res);
    }
    let t = readFileSync(f, "utf8");
    if (trocar) t = trocar(t);
    if (espia) t = /<head[^>]*>/i.test(t) ? t.replace(/<head[^>]*>/i, (m) => m + espia) : espia + t;
    res.writeHead(200, cab);
    res.end(t);
  }
  const responder = (res, codigo, d, j = typeof d !== "string") => {
    res.writeHead(codigo, {
      "Content-Type": (j ? "application/json" : "text/plain") + "; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end(j ? JSON.stringify(d) : d);
  };
  const corpo = (req) =>
    new Promise((ok, mal) => {
      const l = [];
      let n = 0;
      req.on("data", (d) => {
        n += d.length;
        if (n > LIMITE) {
          mal(new P.Erro("ficheiro grande de mais", 413));
          req.destroy();
        } else l.push(d);
      });
      req.on("end", () => ok(Buffer.concat(l)));
      req.on("error", mal);
    });

  /** O que se serve na origem de um projeto: os ficheiros dele, a ponte do AppBuilder, os módulos em Rust e a vista. Mais nada. */
  async function servirProjeto(
    req,
    res,
    url,
    qual,
    id,
    { base = "/" + chaveDe(id), rede = false } = {},
  ) {
    const p = P.projeto(id);
    const temServidor = servidores.portaDe(id) !== null;
    let c = decodeURIComponent(url.pathname);
    let m;
    if (c === "/favicon.ico" && !temServidor) {
      res.writeHead(204);
      return res.end();
    } // o browser pede-o sempre; não é um erro do jogo
    // o jogo pede «/salas» na raiz do endereço: só o servidor dele sabe responder. De outro site não se aceita (na rede, já se viu a chave)
    if (!c.startsWith(base + "/"))
      return temServidor &&
        qual !== "v" &&
        (rede || req.headers["sec-fetch-site"] === "same-origin")
        ? servidores.passar(id, req, res, url.pathname + url.search)
        : responder(res, 404, "não existe");
    c = c.slice(base.length + 1);
    if (c === `vivo/${id}`) {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-store",
        Connection: "keep-alive",
      });
      res.write(": ola\n\n");
      const l = janelas.get(id) ?? new Set();
      janelas.set(id, l.add(res));
      return void req.on("close", () => l.delete(res));
    }
    if (c === `save/${id}`) {
      // o telemóvel e o segundo jogador têm o seu à parte
      if (qual !== "p" || rede || req.method !== "POST") return responder(res, 404, "não existe");
      let q;
      try {
        q = JSON.parse(await corpo(req));
      } catch (e) {
        if (e instanceof P.Erro) throw e;
        throw new P.Erro("save inválido");
      }
      return responder(res, 200, await pedidoDoSave(id, q), true);
    }
    if (c === `sql/${id}`) {
      if (qual === "v" || req.method !== "POST") return responder(res, 404, "não existe");
      const pedido = JSON.parse(await corpo(req));
      const semJanela =
        /Headless/.test(req.headers["user-agent"]) && process.env.OFICINA_BASES_EM_TESTE !== "1";
      const lugar = semJanela ? "ia" : rede ? "t" : qual;
      return responder(res, 200, await bases.pedir(p, lugar, pedido), true);
    }
    if (c.startsWith(`p/${id}/`)) {
      const nome = c.slice(13) || "index.html";
      const f = P.resolver(p, nome);
      if (temServidor && qual !== "v" && (!existsSync(f) || !/^(GET|HEAD)$/.test(req.method)))
        return servidores.passar(
          id,
          req,
          res,
          "/" + url.pathname.split("/").slice(4).join("/") + url.search,
        );
      if (rede && !podeSair(p, nome, f)) return responder(res, 404, "não existe");
      if (!/\.html?$/i.test(f)) return servir(res, f);
      const raiz = `${base}/p/${id}/`;
      return servir(res, f, {
        espia:
          ESPIA +
          DEPURADOR +
          (qual === "p" && !rede ? scriptDoSave(`${base}/save/${id}`) : "") +
          VIVO(base, id) +
          SQL_DO_ENSAIO(base, id) +
          `<script src="${base}/ab/${id}/bridge.js"></script>`,
        trocar: (t) =>
          t
            .replace(/<script[^>]*src=["']\/ab-runtime\/bridge\.js["'][^>]*><\/script>/gi, "")
            .replace(/\b(src|href)=(["'])\/(?!\/)/gi, `$1=$2${raiz}`),
      });
    }
    if (qual === "v" && c === `vista/${id}/`) {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      });
      return res.end(
        `<!doctype html><html lang="pt" style="background:#15181e"><head><meta charset="utf-8"><base href="${base}/p/${id}/">${ESPIA}<title>Vista</title></head><body><script type="module" src="${base}/vista.js"></script></body></html>`,
      );
    }
    if (qual === "v" && FICHEIROS_DA_VISTA.has(c)) return servir(res, join(EDITOR, c));
    if (qual === "v" && servirModelo(c, { base, id, res, servir, espia: ESPIA })) return;
    if ((m = c.match(/^ab\/([0-9a-f]{10})\/(.+)$/)) && m[1] === id) {
      if (m[2] === "bridge.js")
        return servir(res, join(APPBUILDER, "core", "bridge.js"), {
          trocar: (t) => t.replaceAll("`/ab-runtime/", `\`${base}/ab/${id}/`),
        });
      const [nome, ...resto] = m[2].split("/");
      const rust = codigoRust(p, nome);
      if (!rust || resto.length !== 1 || !/^[\w.-]+$/.test(resto[0]))
        return responder(res, 404, "não há esse módulo");
      const d = await modulo(rust, nome, (l) =>
        difundir({ t: "rust", projeto: id, linha: l }),
      ).catch((e) => {
        difundir({
          t: "rust",
          projeto: id,
          linha: "O Rust não compilou:\n" + e.message,
          erro: true,
        });
        throw new P.Erro("o Rust não compilou: " + e.message, 500);
      });
      return servir(res, join(d, resto[0]));
    }
    responder(res, 404, "não existe");
  }
  // o que o editor mostra de um projeto (imagens, sons, vídeos, modelos 3D) sem que nada lá dentro possa correr
  const SO_VER = /\.(png|jpe?g|webp|gif|svg|ico|hdr|mp3|ogg|wav|m4a|mp4|glb|gltf|bin|fios)$/i;

  const atender = async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      const host = String(req.headers.host).match(
        /^(?:127\.0\.0\.1|localhost|([pqv])-([0-9a-f]{10})\.localhost):(\d+)$/i,
      );
      // outro site não consegue chegar aqui: nem pelo nome (rebinding), nem sem a chave
      if (!host || +host[3] !== real) return responder(res, 403, "endereço recusado");
      if (host[1])
        return await servirProjeto(req, res, url, host[1].toLowerCase(), host[2].toLowerCase());
      let c = decodeURIComponent(url.pathname);
      if (c === base) {
        res.writeHead(302, { Location: base + "/" });
        return res.end();
      }
      if (!c.startsWith(base + "/")) return responder(res, 404, "abre a Oficina pelo atalho dela");
      c = c.slice(base.length + 1);
      if (c === "" || c.startsWith("editor/")) {
        const f = resolve(EDITOR, c === "" ? "index.html" : c.slice(7));
        if (relative(EDITOR, f).startsWith("..")) return responder(res, 403, "não");
        return servir(
          res,
          f,
          /\.html$/.test(f)
            ? {
                cabecalhos: {
                  "Content-Security-Policy":
                    "script-src 'self'; object-src 'none'; base-uri 'none'",
                },
              }
            : {},
        );
      }
      if (c === "api/eventos") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
        });
        res.write(": ola\n\n");
        ouvintes.add(res);
        const sessao = url.searchParams.get("sessao");
        if (sessao) sessoes.set(sessao, (sessoes.get(sessao) ?? 0) + 1);
        return void req.on("close", () => {
          ouvintes.delete(res);
          if (sessao) {
            const n = sessoes.get(sessao) - 1;
            n ? sessoes.set(sessao, n) : sessoes.delete(sessao);
            semEditor();
          }
        });
      }
      if (c.startsWith("api/")) {
        if (req.method === "PUT" && c === "api/importar") {
          const p = P.projeto(url.searchParams.get("id"));
          const destino = url.searchParams.get("caminho");
          if (existsSync(P.dentro(p, destino)) && !url.searchParams.has("substituir"))
            throw new P.Erro("já existe: " + destino, 409);
          return responder(res, 200, P.gravar(p, destino, await corpo(req)));
        }
        const fn = Object.hasOwn(API, c.slice(4)) ? API[c.slice(4)] : null;
        if (!fn) return responder(res, 404, { erro: "não existe" });
        if (req.method !== "POST") return responder(res, 405, { erro: "usa POST" });
        const b = await corpo(req);
        return responder(res, 200, (await fn(b.length ? JSON.parse(b) : {})) ?? null, true);
      }
      if (c === "vazio") return responder(res, 200, ""); // para onde vai um quadro antes de ser tirado: larga o processo, mesmo preso
      let m;
      if ((m = c.match(/^(p|vista)\/([0-9a-f]{10})\/(.*)$/))) {
        const p = P.projeto(m[2]);
        if (m[1] === "p" && SO_VER.test(m[3]))
          return servir(res, P.resolver(p, m[3]), {
            cabecalhos: {
              "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'",
            },
          });
        if (m[1] === "p" && !/(^|\.html?)$/i.test(m[3]))
          return responder(res, 404, "os ficheiros do projeto estão na origem dele");
        res.writeHead(302, {
          Location:
            (m[1] === "p"
              ? enderecoDoJogo(p) + m[3].split("/").map(encodeURIComponent).join("/")
              : enderecoDaVista(p)) + url.search,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        return res.end();
      }
      if ((m = c.match(/^movimento\/(\w+)\/(.+)$/))) {
        const b = movimentoGlb(m[1], m[2]);
        res.writeHead(200, {
          "Content-Type": "model/gltf-binary",
          "Cache-Control": "no-store",
          "Content-Length": b.length,
        });
        return res.end(b);
      }
      responder(res, 404, "não existe");
    } catch (e) {
      if (!(e instanceof P.Erro)) console.error(e);
      if (!res.headersSent)
        responder(
          res,
          e.codigo && Number.isInteger(e.codigo)
            ? e.codigo
            : e instanceof SyntaxError || e instanceof URIError
              ? 400
              : 500,
          { erro: e.message },
        );
      else res.end();
    }
  };
  // sem nenhum editor aberto durante 20 s, fecha-se o que ele tinha aberto para fora
  let aFechar = 0;
  const semEditor = () => {
    clearTimeout(aFechar);
    aFechar = setTimeout(() => {
      if (!sessoes.size) {
        rede.fechar();
        servidores.pararTodos();
      }
    }, 20000);
    aFechar.unref();
  };
  const passarLigacao = (id, req, s, cabeca) => {
    const u = new URL(req.url, "http://x");
    const m = u.pathname.match(/^\/[\w-]+\/p\/[0-9a-f]{10}(\/.*)$/);
    servidores.passarLigacao(id, req, s, cabeca, (m ? m[1] : u.pathname) + u.search);
  };
  const bases = basesDeProjetos();
  const rede = partilhaNaRede({ servirProjeto, passarLigacao, difundir, responder });
  const http = createServer(atender);
  const http6 = createServer(atender);
  // WebSocket: só da página do próprio projeto, e só para o servidor dele
  for (const h of [http, http6])
    h.on("upgrade", (req, s, cabeca) => {
      const m = String(req.headers.host).match(/^[pq]-([0-9a-f]{10})\.localhost:(\d+)$/i);
      if (!m || +m[2] !== real || req.headers.origin !== "http://" + req.headers.host)
        return s.destroy();
      passarLigacao(m[1].toLowerCase(), req, s, cabeca);
    });
  await new Promise((ok, mal) => {
    http.once("error", mal);
    http.listen(porta, "127.0.0.1", ok);
  });
  real = http.address().port;
  // o browser experimenta «x.localhost» primeiro em ::1: sem ninguém lá, cada ligação começa com uma espera
  await new Promise((ok) => {
    http6.once("error", ok);
    http6.listen(real, "::1", ok);
  });
  const bater = setInterval(() => {
    for (const l of [ouvintes, ...janelas.values()]) for (const r of l) r.write(": \n\n");
  }, 20000);
  bater.unref();
  return Object.assign(eu, {
    porta: real,
    chave,
    enderecoDoJogo,
    enderecoDaVista,
    url: `http://127.0.0.1:${real}${base}/`,
    http,
    API,
    compilar,
    ensaios,
    trabalhos,
    resumo,
    difundir,
    servidores,
    rede,
    parar() {
      clearInterval(bater);
      clearTimeout(aFechar);
      rede.fechar();
      sites.pararTodos();
      servidores.pararTodos();
      ensaios.fechar().catch(() => {});
      bases.pararTodas();
      recuperar.parar();
      for (const v of vigias.values()) v.close();
      for (const r of ouvintes) r.end();
      for (const h of [http, http6]) {
        h.closeAllConnections();
        h.close();
      }
    },
  });
}
