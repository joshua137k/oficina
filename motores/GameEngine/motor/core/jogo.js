// O ciclo do jogo: passo fixo de 60 Hz para lógica e física, desenho a cada fotograma.
import { Input } from "./input.js";
import { Recursos } from "./recursos.js";
import { Som } from "./som.js";
import { criarEstado } from "./estado.js";
import { assentar, darPasso } from "./passo.js";
import { Relogio } from "./relogio.js";
import { Fisica } from "./fisica.js";
import { Desenho2D } from "../r2d/desenho2d.js";
import { Desenho3D } from "../r3d/desenho3d.js";
import {
  Registo,
  comoErro,
  ecraDoAutor,
  ecraDoJogador,
  emDesenvolvimento,
  tirarEcraDoAutor,
} from "./erros.js";

/** Milissegundos que uma imagem se pode adiantar ao limite. */
const FOLGA_DO_LIMITE = 1.5;

// visível até ao primeiro fotograma (a física e os modelos demoram uns segundos num telemóvel)
let aviso = null;
function avisarCarregamento() {
  aviso = document.createElement("div");
  aviso.className = "motor-carregar";
  // a roda anima com «transform»: continua a girar enquanto o jogo prepara as coisas
  aviso.innerHTML = `<style>.motor-carregar{position:fixed;inset:0;z-index:98;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;color:#aab4d4;background:radial-gradient(circle at 50% 40%,#1c2548,#080a14 70%);font:700 13px system-ui,sans-serif;letter-spacing:.18em;text-transform:uppercase}
.motor-carregar i{width:46px;height:46px;border-radius:50%;border:5px solid #ffffff1f;border-top-color:var(--ui-destaque,#7ff3ff);animation:motor-roda .8s linear infinite}
@keyframes motor-roda{to{transform:rotate(360deg)}}</style><i></i><span>A carregar</span>`;
  document.body.appendChild(aviso);
}
const tirarAviso = () => {
  aviso?.remove();
  aviso = null;
};

/**
 * const jogo = await criarJogo({ modo: "2d" | "3d", fisica: { gravidade: [0, -25] } });
 * jogo.atualizar = (dt) => {};          // 60 vezes por segundo: input e lógica
 * jogo.desenhar = (dt, alfa) => {};     // a cada fotograma
 * jogo.iniciar();
 *
 * Opções: canvas (elemento ou seletor), fisica (false para não usar), maxDpr (resolução máxima,
 * o principal botão de desempenho no telemóvel), suave (anti-serrilhado 3D),
 * desenvolvimento (true: um erro pára e mostra tudo; false: como na app do jogador. Sem isto o motor descobre: erros.js),
 * ecraDeErro ({ titulo, texto, recomecar, relatorio, copiado }: as palavras do ecrã que o jogador vê se o jogo tiver de parar).
 */
export async function criarJogo({
  modo = "2d",
  canvas = null,
  fisica = {},
  maxDpr = 1.5,
  limiteFps = 60,
  suave = true,
  desenvolvimento = null,
  ecraDeErro = null,
} = {}) {
  const autor = emDesenvolvimento(desenvolvimento);
  const registo = new Registo();
  // o fim da linha: já não há jogo para continuar
  const mostrarErro = (e) => {
    tirarAviso();
    console.error(e);
    if (autor) return ecraDoAutor(e);
    registo.juntar(e, "o jogo parou");
    ecraDoJogador(registo, ecraDeErro);
  };
  try {
    avisarCarregamento();
    if (typeof canvas === "string") canvas = document.querySelector(canvas);
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;display:block";
      document.body.style.cssText += ";margin:0;overflow:hidden;background:#000";
      document.body.prepend(canvas);
    }
    const d3 = modo === "3d";
    const jogo = criarEstado({
      canvas,
      modo,
      desenvolvimento: autor,
      registo,
      render: d3 ? new Desenho3D(canvas, { suave }) : new Desenho2D(canvas),
      input: new Input(canvas),
      recursos: new Recursos({ premultiplicar: !d3 }),
      som: new Som(),
    });
    jogo.limiteFps = Number.isFinite(Number(limiteFps)) ? Math.max(0, Number(limiteFps)) : 60;
    jogo.render._jogo = jogo;
    const relogio = new Relogio(() => jogo._acertarSom());
    /** Parar, avançar passo a passo e mudar a velocidade: é o que o depurador usa. */
    jogo.relogio = relogio;
    if (fisica !== false) {
      let modulo = fisica?.modulo ?? null;
      if (!modulo && window.AppBridge) modulo = await AppBridge.module("backoffice");
      if (!modulo) {
        const urls = [
          ...(fisica?.wasm ? [fisica.wasm] : []),
          "./build/ab-runtime/backoffice/backoffice.js",
          "./ab-runtime/backoffice/backoffice.js",
          "./backoffice/backoffice.js",
        ];
        for (const u of urls) {
          try {
            const mod = await import(new URL(u, document.baseURI).href);
            if (typeof mod.default === "function") await mod.default();
            modulo = mod;
            break;
          } catch {
            /* tenta o próximo caminho */
          }
        }
      }
      if (!modulo)
        throw new Error(
          "a física precisa do AppBuilder (appbuilder serve ou uma app compilada) ou do módulo backoffice.js/.wasm servido junto ao jogo",
        );
      jogo.rust = modulo;
      jogo.fisica = new Fisica(jogo.rust, { d3, ...fisica });
      jogo.render.fisica = jogo.fisica;
    }

    const ajustar = () => {
      const dpr =
        Math.min(devicePixelRatio || 1, maxDpr) * jogo.escala * (jogo.render.escalaAuto ?? 1);
      const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    };

    // promessas e funções soltas (await dentro de um guião, setTimeout): não param o ciclo, mas o autor tem de saber
    if (!autor) {
      addEventListener("unhandledrejection", (v) => {
        jogo.estatisticas.erros++;
        registo.juntar(comoErro(v.reason), "promessa");
      });
      addEventListener("error", (v) => {
        if (v.error) {
          jogo.estatisticas.erros++;
          registo.juntar(v.error, "fora do ciclo");
        }
      });
    }

    let antes = 0;
    let contagem = 0;
    let janela = 0;
    let parado = false;
    let falhas = 0;
    let pedido = 0;
    let ultimoDesenho = 0;
    let segundosPendentes = 0;
    let msPassoPendente = 0;
    let msFisicaPendente = 0;
    const amostrasCpu = new Float32Array(120);
    let amostrasPos = 0;
    let amostrasN = 0;
    const resumirPiores = () => {
      if (!amostrasN) return;
      const copia = Array.from(amostrasCpu.subarray(0, amostrasN)).sort((a, b) => a - b);
      jogo.estatisticas.msCpuPiores5 = copia[Math.min(copia.length - 1, Math.floor(copia.length * 0.95))];
      jogo.estatisticas.msCpuMaximo = copia[copia.length - 1];
    };
    const quadro = (agora) => {
      if (parado) return;
      pedido = requestAnimationFrame(quadro);
      const passou = antes ? Math.min(0.25, (agora - antes) / 1000) : 0;
      antes = agora;
      janela += passou;
      if (janela >= 0.5) {
        jogo.estatisticas.fps = Math.round(contagem / janela);
        resumirPiores();
        contagem = 0;
        janela = 0;
      }
      try {
        const t0 = performance.now();
        let msFisica = 0;
        if (jogo.pausado) jogo.emPausa?.();
        const tLogica = performance.now();
        const { passos, segundos } = relogio.repartir(passou, jogo.pausado);
        for (let i = 0; i < passos; i++) msFisica += darPasso(jogo);
        const msLogicaPasso = Math.max(0, performance.now() - tLogica - msFisica);
        segundosPendentes += segundos;
        msPassoPendente += msLogicaPasso;
        msFisicaPendente += msFisica;
        const limite = Number(jogo.limiteFps) || 0;
        // 1% mais curto: num ecrã com a mesma velocidade do limite, um relógio torto não salta imagens
        const intervalo = limite > 0 ? 990 / limite : 0;
        const desenharAgora =
          !intervalo ||
          !ultimoDesenho ||
          relogio.esperas.length > 0 ||
          agora - ultimoDesenho >= intervalo - FOLGA_DO_LIMITE;
        if (desenharAgora) {
          // conta a partir da hora certa, e não de agora: num ecrã de 75, o limite de 60 dava 37
          const horaCerta = Math.max(ultimoDesenho + intervalo, agora - intervalo);
          ultimoDesenho = Math.min(horaCerta, agora + FOLGA_DO_LIMITE);
          ajustar();
          const tAssentar = performance.now();
          assentar(jogo, segundosPendentes, relogio.alfa);
          const msLogica = msPassoPendente + (performance.now() - tAssentar);
          const vezAntes = jogo.render._vez;
          jogo.render.apresentar(jogo.pausado ? 0 : segundosPendentes);
          const desenhou = jogo.render._vez === undefined || jogo.render._vez !== vezAntes;
          if (desenhou) contagem++;
          relogio.acabarFotograma();
          const msTotal = performance.now() - t0 + (msPassoPendente - msLogicaPasso) + (msFisicaPendente - msFisica);
          amostrasCpu[amostrasPos] = msTotal;
          amostrasPos = (amostrasPos + 1) % amostrasCpu.length;
          if (amostrasN < amostrasCpu.length) amostrasN++;
          const e = jogo.estatisticas;
          e.msCpu += (msTotal - e.msCpu) * 0.1;
          e.msLogica += (msLogica - e.msLogica) * 0.1;
          e.msFisica += (msFisicaPendente - e.msFisica) * 0.1;
          e.passos = passos;
          segundosPendentes = 0;
          msPassoPendente = 0;
          msFisicaPendente = 0;
        }
        if (falhas > 0) falhas--;
        if (aviso) {
          jogo.estatisticas.msArranque = Math.round(performance.now());
          tirarAviso();
        }
      } catch (erro) {
        // os guiões e os nós já se desligaram sozinhos: aqui só chega o que é do ciclo (o jogo em código, a física, o desenho)
        if (jogo.aguentar(erro, "ciclo do jogo")) {
          relogio.resto = 0;
          // um engano passageiro perde um fotograma. Meio segundo de erros (ou mais de 1 em cada 10 fotogramas) já não é passageiro
          if ((falhas += 10) < 300) return;
        } else jogo.estatisticas.erros++;
        parado = true;
        mostrarErro(erro);
        relogio.pararNoErro(erro, retomar);
      }
    };
    jogo.iniciar = () => {
      parado = false;
      antes = falhas = 0;
      cancelAnimationFrame(pedido);
      pedido = requestAnimationFrame(quadro);
      return jogo;
    };
    const retomar = () => {
      tirarEcraDoAutor();
      jogo.iniciar();
    };
    jogo.parar = () => {
      parado = true;
    };
    /** Pára o jogo e mostra o ecrã de erro (ao jogador, sem código). */
    jogo.falhar = (e) => {
      parado = true;
      jogo.estatisticas.erros++;
      mostrarErro(e);
      relogio.pararNoErro(e, null);
    };
    window.__motor = jogo; // para inspecionar (appbuilder_js)
    return jogo;
  } catch (e) {
    mostrarErro(e);
    throw e;
  }
}
