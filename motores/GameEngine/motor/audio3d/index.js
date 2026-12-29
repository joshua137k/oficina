// Áudio 3D com acústica de sala (opcional): eco e reverberação do sítio onde o ouvinte está, som abafado
// atrás de paredes, som 3D em auscultadores (HRTF) e efeito Doppler. Usa o Acoustic Engine (C++ em WebAssembly)
// para CALCULAR; o som em si passa pelos nós nativos do Web Audio (convolução, filtros), por isso o jogo não
// trava e não é preciso AudioWorklet nem threads. Um jogo que não importa este ficheiro não paga nada.
//
//   import { criarAcustica } from "./motor/audio3d/index.js";
//   const ac = await criarAcustica(jogo.som);          // carrega o WebAssembly e as respostas da cabeça (HRTF)
//   ac.caixa([0, 5, 0], [30, 10, 20], "rocha");        // uma caverna (paredes vistas por dentro)
//   ac.caixa([0, 2, 8], [8, 4, 0.5], "betao");         // uma parede
//   ac.fecharCena();
//   const f = await ac.fonte({ buffer, posicao: [3, 1, -4], ciclo: true });
//   await ac.preparar();                               // calcula já a sala de onde o ouvinte começa
//   jogo.atualizar = (dt) => { ac.ouvinte(posicaoDaCamara, paraOndeOlha); f.posicao[0] += dt; ac.atualizar(dt); };
//
// Coordenadas: metros, +Y para cima. `frente` é o vetor para onde o ouvinte olha (qualquer tamanho).
import { criarNucleo, MATERIAIS } from "./nucleo.js";

export { MATERIAIS };

const TAXA_WASM = 44100;
const DEG = 180 / Math.PI;

/** Muda a taxa de amostragem (interpolação cúbica) e corrige a energia, para a resposta soar igual. */
function reamostrar(v, de, para) {
  if (de === para) return v;
  const n = Math.max(1, Math.round((v.length * para) / de));
  const o = new Float32Array(n);
  const k = de / para;
  const g = Math.sqrt(de / para); // mais amostras por segundo = mais energia somada
  const at = (i) => v[Math.min(v.length - 1, Math.max(0, i))];
  for (let i = 0; i < n; i++) {
    const x = i * k;
    const i0 = Math.floor(x);
    const t = x - i0;
    const a = at(i0 - 1);
    const b = at(i0);
    const c = at(i0 + 1);
    const d = at(i0 + 2);
    o[i] =
      g * (b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))));
  }
  return o;
}

async function carregarBytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error("não consegui carregar " + url);
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Liga o áudio 3D ao motor. `som` é o `jogo.som`. Opções:
 *   raios (6000)         raios por cálculo da sala: mais = eco mais fiel e mais lento
 *   ressaltos (40)       reflexões máximas por raio
 *   distanciaSala (4)    metros que o ouvinte anda até a sala ser recalculada
 *   duracaoMax (3)       segundos máximos da reverberação (encurta o RT60 em vez de o cortar)
 *   reverb (1)           volume da reverberação (0 desliga)
 *   orcamentoMs (2)      tempo máximo por fotograma gasto a calcular a sala
 *   abafamento           { corte: 600, ganho: 0.35 }: a que frequência e quanto baixa o som atrás de uma parede
 *   ctx, saida           (testes) usar um contexto de áudio e uma saída que já existam
 *   bytes                (testes) { wasm, hrtf } em vez de os carregar por rede
 */
export async function criarAcustica(som, opcoes = {}) {
  const ctx = opcoes.ctx ?? som._contexto();
  if (!ctx) throw new Error("este aparelho não tem Web Audio");
  const saida = opcoes.saida ?? som.saida;
  const base = new URL("./", import.meta.url);
  const bytes = opcoes.bytes ?? {
    wasm: await carregarBytes(new URL("acustica.wasm", base)),
    hrtf: await carregarBytes(new URL("hrtf.bin", base)),
  };
  const nucleo = await criarNucleo(bytes);
  const taxa = ctx.sampleRate;

  const cfg = {
    raios: 6000,
    ressaltos: 40,
    distanciaSala: 4,
    duracaoMax: 3,
    orcamentoMs: 2,
    raioRecetor: 1,
    ...opcoes,
    abafamento: { corte: 600, ganho: 0.35, ...(opcoes.abafamento ?? {}) },
  };

  // ---------- barramentos ----------
  const secoBus = ctx.createGain(); // som direto (já em estéreo binaural)
  secoBus.connect(saida);
  const salaEntrada = ctx.createGain(); // soma mono do que cada fonte manda para a sala
  salaEntrada.channelCount = 1;
  salaEntrada.channelCountMode = "explicit";
  const molhadoBus = ctx.createGain(); // nível da reverberação
  molhadoBus.connect(saida);
  // duas "salas" em paralelo: a nova entra enquanto a antiga sai (sem estalos)
  const salas = [0, 1].map(() => {
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.channelCount = 1;
    conv.channelCountMode = "explicit";
    const g = ctx.createGain();
    g.gain.value = 0;
    salaEntrada.connect(conv);
    conv.connect(g).connect(molhadoBus);
    return { conv, g, vazia: true };
  });
  let salaAtiva = 0;
  let nivelReverb = cfg.reverb ?? 1;
  molhadoBus.gain.value = nivelReverb;

  const estado = {
    ouvinte: { pos: [0, 1.6, 0], frente: [0, 0, -1], yaw: 0, pitch: 0 },
    fontes: new Set(),
    sala: { pos: null, info: null, aberta: false, emCurso: false, passo: 200, falta: 0, ms: 0 },
    cenaMudou: true,
    tempo: 0,
    ms: 0,
  };

  function trocarSala(esq, dir, info) {
    const nova = salas[1 - salaAtiva];
    const antiga = salas[salaAtiva];
    const t = ctx.currentTime;
    if (esq) {
      const b = ctx.createBuffer(2, Math.max(1, Math.round((esq.length * taxa) / TAXA_WASM)), taxa);
      b.copyToChannel(reamostrar(esq, TAXA_WASM, taxa), 0);
      b.copyToChannel(reamostrar(dir, TAXA_WASM, taxa), 1);
      nova.conv.buffer = b;
      nova.vazia = false;
      nova.g.gain.cancelScheduledValues(t);
      // a primeira sala (ainda não havia outra) entra logo; as seguintes misturam-se com a anterior em ~0,5 s
      if (antiga.vazia) nova.g.gain.setValueAtTime(1, t);
      else nova.g.gain.setTargetAtTime(1, t, 0.2);
    }
    antiga.g.gain.cancelScheduledValues(t);
    antiga.g.gain.setTargetAtTime(0, t, 0.2);
    if (esq) salaAtiva = 1 - salaAtiva;
    estado.sala.info = info;
    estado.sala.aberta = !esq;
  }

  function iniciarSala() {
    const s = estado.sala;
    s.pos = estado.ouvinte.pos.slice();
    s.emCurso = !!nucleo.salaIniciar(s.pos, cfg.raios, cfg.ressaltos, cfg.raioRecetor);
    s.falta = s.emCurso ? cfg.raios : 0;
    s.ms = 0;
    estado.cenaMudou = false;
    if (!s.emCurso) trocarSala(null, null, null);
  }

  function fatiaSala(orcamento) {
    const s = estado.sala;
    const t0 = performance.now();
    while (s.falta > 0 && performance.now() - t0 < orcamento) {
      const a = performance.now();
      s.falta = nucleo.salaPasso(s.passo);
      const dt = performance.now() - a;
      // ajusta o tamanho da fatia ao tempo que ela demora (alvo: metade do orçamento)
      s.passo = Math.max(
        50,
        Math.min(
          4000,
          Math.round(s.passo * Math.min(2, Math.max(0.5, (orcamento * 0.5) / Math.max(0.05, dt)))),
        ),
      );
    }
    s.ms += performance.now() - t0;
    if (s.falta <= 0) {
      const t1 = performance.now();
      const r = nucleo.salaTerminar(cfg.duracaoMax);
      s.ms += performance.now() - t1;
      s.emCurso = false;
      trocarSala(r.esq, r.dir, r.info);
    }
  }

  // ---------- fontes ----------
  const cacheBuffers = new WeakMap();
  const distancia = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  function respostaCabeca(fonte) {
    const o = estado.ouvinte;
    const d = [
      fonte.posicao[0] - o.pos[0],
      fonte.posicao[1] - o.pos[1],
      fonte.posicao[2] - o.pos[2],
    ];
    const h = nucleo.hrir(d[0], d[1], d[2], o.yaw, o.pitch, fonte._hrir);
    const n = nucleo.taps;
    const m = Math.max(2, Math.round((n * taxa) / TAXA_WASM));
    const b = ctx.createBuffer(2, m, taxa);
    b.copyToChannel(reamostrar(h.subarray(0, n), TAXA_WASM, taxa).subarray(0, m), 0);
    b.copyToChannel(reamostrar(h.subarray(n), TAXA_WASM, taxa).subarray(0, m), 1);
    fonte._dir = [d[0], d[1], d[2]];
    fonte._yaw = o.yaw;
    fonte._pitch = o.pitch;
    return b;
  }

  /**
   * Cria uma fonte de som no espaço.
   *   buffer   um AudioBuffer (ou `dados`: ArrayBuffer de um ficheiro de som, como o devolve recursos.get)
   *   no       em alternativa, qualquer AudioNode (osciladores, etc.)
   *   posicao  [x, y, z] (muda-se à vontade: fonte.posicao[0] = ...)
   *   volume (1), ciclo (true), velocidade (1), alcance (60 m), distanciaRef (1 m), doppler (1: 0 desliga), abafar (true)
   */
  async function fonte(o = {}) {
    let buffer = o.buffer;
    if (!buffer && o.dados) {
      buffer = cacheBuffers.get(o.dados);
      if (!buffer) {
        buffer = await ctx.decodeAudioData(o.dados.slice(0));
        cacheBuffers.set(o.dados, buffer);
      }
    }
    const f = {
      posicao: o.posicao ? [...o.posicao] : [0, 0, 0],
      volume: o.volume ?? 1,
      alcance: o.alcance ?? 60,
      distanciaRef: o.distanciaRef ?? 1,
      doppler: o.doppler ?? 1,
      abafar: o.abafar ?? true,
      ocluida: 0,
      distancia: 0,
      _velocidade: o.velocidade ?? 1,
      _hrir: new Float32Array(2 * nucleo.taps),
      _dir: null,
      _ultimaHrir: -1,
      _ultimaOcl: -1,
      _alvoOcl: 0,
      _d0: null,
      _vr: 0,
      _ativo: 0,
    };
    // entrada -> abafamento -> (distância -> HRTF A/B) e (envio para a sala)
    f.entrada = ctx.createGain();
    f.entrada.channelCount = 1;
    f.entrada.channelCountMode = "explicit";
    f.filtro = ctx.createBiquadFilter();
    f.filtro.type = "lowpass";
    f.filtro.frequency.value = 22000;
    f.filtro.Q.value = 0.5;
    f.abafo = ctx.createGain();
    f.distancia_g = ctx.createGain();
    f.envio = ctx.createGain();
    f.entrada.connect(f.filtro).connect(f.abafo);
    f.abafo.connect(f.distancia_g);
    f.abafo.connect(f.envio).connect(salaEntrada);
    f.hrtf = [0, 1].map((i) => {
      const conv = ctx.createConvolver();
      conv.normalize = false;
      conv.channelCount = 1;
      conv.channelCountMode = "explicit";
      const g = ctx.createGain();
      g.gain.value = i === 0 ? 1 : 0;
      f.distancia_g.connect(conv);
      conv.connect(g).connect(secoBus);
      return { conv, g };
    });
    f.hrtf[0].conv.buffer = f.hrtf[1].conv.buffer = respostaCabeca(f);
    f.filtro.frequency.value = 22000;
    if (buffer) {
      f.origem = ctx.createBufferSource();
      f.origem.buffer = buffer;
      f.origem.loop = o.ciclo ?? true;
      f.origem.playbackRate.value = o.velocidade ?? 1;
      f.origem.connect(f.entrada);
      f.origem.start(ctx.currentTime, o.inicio ?? 0);
    } else if (o.no) {
      o.no.connect(f.entrada);
    }
    f.parar = () => {
      try {
        f.origem?.stop();
      } catch {}
      for (const n of [
        f.origem,
        f.entrada,
        f.filtro,
        f.abafo,
        f.distancia_g,
        f.envio,
        ...f.hrtf.flatMap((h) => [h.conv, h.g]),
      ]) {
        try {
          n?.disconnect();
        } catch {}
      }
      estado.fontes.delete(f);
    };
    estado.fontes.add(f);
    atualizarFonte(f, 1 / 60, true);
    return f;
  }

  function atualizarFonte(f, dt, primeira = false) {
    const o = estado.ouvinte;
    const agora = ctx.currentTime;
    const d = distancia(f.posicao, o.pos);
    f.distancia = d;

    // distância: 1/d (como no Acoustic Engine), com fuga suave no limite do alcance
    const ref = f.distanciaRef;
    let ganho = f.volume * (ref / Math.max(ref, d));
    ganho *= Math.min(1, Math.max(0, (f.alcance - d) / (0.25 * f.alcance)));
    // na primeira vez o valor é posto já (sem rampa), para o som não começar com o ganho de partida
    const ajustar = (param, valor, tau) =>
      primeira ? param.setValueAtTime(valor, agora) : param.setTargetAtTime(valor, agora, tau);
    ajustar(f.distancia_g.gain, ganho, 0.02);
    ajustar(
      f.envio.gain,
      Math.min(1, Math.max(0, (f.alcance - d) / (0.25 * f.alcance))) * f.volume,
      0.05,
    );

    // Doppler: velocidade radial (positiva = afasta-se), suavizada
    if (f.origem && f.doppler > 0) {
      if (f._d0 != null && dt > 0 && Math.abs(d - f._d0) < 5) {
        f._vr += ((d - f._d0) / dt - f._vr) * Math.min(1, dt * 10);
      } else f._vr = 0;
      const fator = Math.min(1.6, Math.max(0.6, 343 / (343 + f._vr * f.doppler)));
      f.origem.playbackRate.setTargetAtTime(fator * (f._velocidade ?? 1), agora, 0.05);
    }
    f._d0 = d;

    // oclusão: 20 vezes por segundo, uma fonte de cada vez no tempo
    if (!f.abafar) f._alvoOcl = 0;
    else if (primeira || estado.tempo - f._ultimaOcl > 0.05) {
      f._ultimaOcl = estado.tempo;
      f._alvoOcl = nucleo.triangulos ? nucleo.oclusao(o.pos, f.posicao, 0.4).fracao : 0;
    }
    f.ocluida += (f._alvoOcl - f.ocluida) * (primeira ? 1 : Math.min(1, dt * 12));
    const k = f.ocluida;
    const a = cfg.abafamento;
    ajustar(f.filtro.frequency, 22000 * Math.pow(a.corte / 22000, k), 0.03);
    ajustar(f.abafo.gain, 1 + (a.ganho - 1) * k, 0.03);

    // cabeça (HRTF): novas respostas só quando a direção muda (>1,5°), no máximo 20 vezes por segundo
    const dx = f.posicao[0] - o.pos[0];
    const dy = f.posicao[1] - o.pos[1];
    const dz = f.posicao[2] - o.pos[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    let mudou = !f._dir;
    if (f._dir) {
      const l0 = Math.hypot(...f._dir) || 1;
      const cos = (dx * f._dir[0] + dy * f._dir[1] + dz * f._dir[2]) / (len * l0);
      mudou = cos < 0.99966 || Math.abs(o.yaw - f._yaw) > 1.5 || Math.abs(o.pitch - f._pitch) > 1.5;
    }
    if (mudou && !primeira && estado.tempo - f._ultimaHrir > 0.05) {
      f._ultimaHrir = estado.tempo;
      const nova = f.hrtf[1 - f._ativo];
      const velha = f.hrtf[f._ativo];
      nova.conv.buffer = respostaCabeca(f);
      nova.g.gain.setTargetAtTime(1, agora, 0.012);
      velha.g.gain.setTargetAtTime(0, agora, 0.012);
      f._ativo = 1 - f._ativo;
    }
  }

  // ---------- API ----------
  const api = {
    nucleo,
    /** Geometria acústica (simplificada: dezenas a poucas centenas de triângulos chegam). Chama fecharCena() no fim. */
    caixa: (c, t, m) => {
      nucleo.caixa(c, t, m);
      estado.cenaMudou = true;
    },
    malha: (p, i, m, mat) => {
      nucleo.malha(p, i, m, mat);
      estado.cenaMudou = true;
    },
    material: (nome, absorcao) => nucleo.material(nome, absorcao),
    limparCena: () => {
      nucleo.limparCena();
      estado.cenaMudou = true;
    },
    fecharCena: () => {
      const n = nucleo.fecharCena();
      estado.cenaMudou = true;
      return n;
    },

    /** Posição e para onde o ouvinte olha (vetor), todos os fotogramas. */
    ouvinte(posicao, frente = estado.ouvinte.frente) {
      const o = estado.ouvinte;
      o.pos = [posicao[0], posicao[1], posicao[2]];
      o.frente = [frente[0], frente[1], frente[2]];
      const l = Math.hypot(frente[0], frente[1], frente[2]) || 1;
      o.yaw = Math.atan2(frente[0], -frente[2]) * DEG;
      o.pitch = Math.asin(Math.max(-1, Math.min(1, frente[1] / l))) * DEG;
    },
    fonte,
    /** Um fotograma: fontes, oclusão e, se for preciso, mais uma fatia do cálculo da sala. */
    atualizar(dt = 1 / 60) {
      const t0 = performance.now();
      estado.tempo += dt;
      const s = estado.sala;
      if (
        !s.emCurso &&
        nucleo.triangulos &&
        (estado.cenaMudou || !s.pos || distancia(s.pos, estado.ouvinte.pos) > cfg.distanciaSala)
      )
        iniciarSala();
      if (s.emCurso) fatiaSala(cfg.orcamentoMs);
      for (const f of estado.fontes) atualizarFonte(f, dt);
      estado.ms += (performance.now() - t0 - estado.ms) * 0.1;
    },
    /** Calcula já a sala do ouvinte (no carregamento do nível). Devolve quando acabar, sem travar a página. */
    async preparar() {
      if (!nucleo.triangulos) return;
      if (!estado.sala.emCurso) iniciarSala();
      while (estado.sala.emCurso) {
        fatiaSala(8);
        await new Promise((r) => setTimeout(r, 0));
      }
    },
    /** Recalcula a sala no próximo fotograma (por exemplo depois de abrir uma porta). */
    recalcular() {
      estado.cenaMudou = true;
    },
    get reverb() {
      return nivelReverb;
    },
    set reverb(v) {
      nivelReverb = v;
      molhadoBus.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    /** Números para o HUD e para testes. */
    get estatisticas() {
      const s = estado.sala;
      return {
        fontes: estado.fontes.size,
        msPorFotograma: +estado.ms.toFixed(3),
        msUltimaSala: +s.ms.toFixed(1),
        calculandoSala: s.emCurso,
        salaAberta: s.aberta,
        triangulos: nucleo.triangulos,
        rt60: s.info?.rt60 ?? 0,
        rt60Real: s.info?.rt60Real ?? 0,
        volume: s.info?.volume ?? 0,
        ecos: s.info?.ecos ?? 0,
        distanciaCritica: s.info?.distanciaCritica ?? 0,
      };
    },
    destruir() {
      for (const f of [...estado.fontes]) f.parar();
      for (const n of [secoBus, salaEntrada, molhadoBus, ...salas.flatMap((x) => [x.conv, x.g])]) {
        try {
          n.disconnect();
        } catch {}
      }
    },
  };
  return api;
}
