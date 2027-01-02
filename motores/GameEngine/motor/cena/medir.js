// Quanto gasta a cena e cada nó: ms de CPU, triângulos, chamadas. Só trabalha enquanto alguém pergunta; desligado, não custa nada.
// Os tempos são para um ecrã de 60 fotogramas por segundo: um passo (guiões e física, sempre 60 por segundo) mais um desenho.
// Sem isto, um ecrã de 180 mostrava um terço do custo dos guiões, e o mesmo jogo parecia caber no orçamento de um telemóvel.
import { No3D } from "./no3d.js";

const FORA = new Set(["pai", "filhos", "arvore", "guiao", "_pai3", "_sinais"]);
/** Os objetos desenhados que um nó guarda: em «objetos», num modelo, nas malhas juntas ou dentro de um ajudante (partículas, animais). */
export function objetosDoNo(no, saida = new Set()) {
  const vistos = new Set();
  const { arvore } = no;
  const render = arvore?.jogo?.render;
  const ver = (v, fundo) => {
    if (!v || typeof v !== "object" || vistos.has(v)) return;
    vistos.add(v);
    if (v._lote && v.t) return void saida.add(v);
    if (Array.isArray(v._partes)) {
      for (const p of v._partes) saida.add(p.obj);
      return;
    }
    if (
      ArrayBuffer.isView(v) ||
      typeof v._entrarNa === "function" ||
      v instanceof Node ||
      v === render ||
      v.render === render ||
      v === arvore ||
      v === arvore?.cenas
    )
      return;
    if (Array.isArray(v) || v instanceof Set || v instanceof Map) {
      for (const x of v.values()) {
        if (x === null || typeof x !== "object") break;
        ver(x, fundo);
      }
      return;
    }
    if (fundo < 3) for (const x of Object.values(v)) ver(x, fundo + 1);
  };
  for (const k of Object.keys(no)) if (!FORA.has(k)) ver(no[k], 1);
  for (const j of no._juntos ?? []) saida.add(j.obj);
  return saida;
}

export class Medidor {
  constructor(arvore) {
    this.arvore = arvore;
    this.ligado = false;
    this._nos = new Map(); // nó -> { passo, passoProprio, quadro, quadroProprio }
    this._dentro = 0; // ms dos filhos do nó que está a correr
    this._quadros = this._passos = this._msPassos = 0;
  }

  _envolver(no) {
    if (this._nos.has(no)) return;
    const r = { passo: 0, passoProprio: 0, quadro: 0, quadroProprio: 0, nomes: [] };
    const eu = this;
    this._nos.set(no, r);
    for (const nome of [
      "_passo",
      "_desenho",
      ...(this.arvore._animadores?.has(no) ? ["_correr"] : []),
    ]) {
      const era = no[nome];
      if (typeof era !== "function" || Object.hasOwn(no, nome)) continue;
      r.nomes.push(nome);
      no[nome] = function (a, b) {
        const t = performance.now();
        const antes = eu._dentro;
        eu._dentro = 0;
        try {
          return era.call(this, a, b);
        } finally {
          const d = performance.now() - t;
          const q = nome === "_passo" || b === "fisica" ? "passo" : "quadro";
          r[q] += d;
          r[q + "Proprio"] += d - eu._dentro;
          eu._dentro = antes + d;
        }
      };
    }
    for (const f of no.filhos) this._envolver(f);
  }
  _largar(no) {
    const r = this._nos.get(no);
    if (!r) return;
    for (const n of r.nomes) delete no[n];
    this._nos.delete(no);
  }

  ligar() {
    clearTimeout(this._fim);
    this._fim = setTimeout(() => this.desligar(), 4000); // ninguém perguntou mais
    if (this.ligado) return;
    this.ligado = true;
    const { render } = this.arvore.jogo;
    const a = this.arvore;
    if (render) render.medirGpu = true;
    this._envolver(a.raiz);
    this._desliga = [
      a.noJuntado.ligar((n) => this._envolver(n)),
      a.noTirado.ligar((n) => this._largar(n)),
    ];
    const eu = this;
    const era = a.atualizar;
    if (!Object.hasOwn(a, "atualizar")) {
      a.atualizar = function (dt) {
        const t = performance.now();
        try {
          return era.call(this, dt);
        } finally {
          eu._msPassos += performance.now() - t;
          eu._passos++;
        }
      };
      this._desliga.push(() => {
        delete a.atualizar;
      });
    }
    this._zerar();
    const conta = () => {
      if (!this.ligado) return;
      this._quadros++;
      requestAnimationFrame(conta);
    };
    requestAnimationFrame(conta);
  }
  desligar() {
    clearTimeout(this._fim);
    if (!this.ligado) return;
    this.ligado = false;
    for (const d of this._desliga) d();
    for (const n of [...this._nos.keys()]) this._largar(n);
    if (this.arvore.jogo.render) this.arvore.jogo.render.medirGpu = false;
  }
  _zerar() {
    this._quadros = this._passos = this._msPassos = 0;
    for (const r of this._nos.values()) r.passo = r.passoProprio = r.quadro = r.quadroProprio = 0;
  }

  /**
   * O que se mediu desde a última pergunta: { fps, msCpu, msFisica, msGpu, chamadas, triangulos, memoriaGpu, ..., nos, porNo }.
   * porNo: { caminho, nome, tipo, ms, msProprio, triangulos, triangulosProprios, objetos, chamadas }, por fotograma.
   * msCpu e os ms dos nós são para 60 fotogramas por segundo; msCpuReal é a média neste ecrã. ms é do código do nó e dos filhos. As chamadas são sem sombras, e uma chamada dividida por vários nós conta a cada um a sua parte.
   */
  ler(quantos = 80) {
    this.ligar();
    const { jogo } = this.arvore;
    const r = jogo.render;
    const q = Math.max(1, this._quadros);
    const p = Math.max(1, this._passos);
    const porQuadro = this._passos / q;
    const vezes = Math.max(1, porQuadro);
    const lista = [];
    let nos = 0;
    const ver = (n) => {
      nos++;
      const m = this._nos.get(n);
      const eu = { triangulos: 0, objetos: 0, chamadas: 0 };
      if (n instanceof No3D || n.jogo) {
        for (const o of objetosDoNo(n)) {
          if (!o.vivo || !o.visivel) continue;
          const lote = o._camara
            ? o._camara.nova?._i >= 0
              ? o._camara.nova._lote
              : null
            : o._i >= 0
              ? o._lote
              : null;
          if (!lote?.n) continue;
          eu.objetos++;
          eu.triangulos += (lote.malha?.n ?? 0) / 3;
          eu.chamadas += 1 / lote.n;
        }
        const camadasGpu = n._camadas ?? (n._camada ? [n._camada] : null);
        if (camadasGpu) {
          for (const camada of camadasGpu) {
            if (!camada || camada.morto || !camada.visivel) continue;
            eu.objetos += camada.ultimasInstancias ?? 0;
            eu.triangulos += camada.ultimosTriangulos ?? 0;
            eu.chamadas += camada.ultimasChamadas ?? 0;
          }
        }
      }
      const t = { ...eu };
      for (const f of n.filhos) {
        const s = ver(f);
        t.triangulos += s.triangulos;
        t.objetos += s.objetos;
        t.chamadas += s.chamadas;
      }
      if (n !== this.arvore.raiz)
        lista.push({
          id: n._id,
          caminho: n.caminho,
          nome: n.nome,
          tipo: n.constructor.name,
          gerado: !!n._gerado,
          ms: m ? (m.passo / p) * vezes + m.quadro / q : 0,
          msProprio: m ? (m.passoProprio / p) * vezes + m.quadroProprio / q : 0,
          triangulos: Math.round(t.triangulos),
          triangulosProprios: Math.round(eu.triangulos),
          objetos: t.objetos,
          chamadas: +t.chamadas.toFixed(1),
        });
      return t;
    };
    ver(this.arvore.raiz);
    // os mais pesados de cada medida, para nenhum ficar de fora
    const fica = new Set();
    for (const k of ["triangulos", "ms", "chamadas"])
      for (const x of [...lista].sort((a, b) => b[k] - a[k]).slice(0, Math.ceil(quantos / 2)))
        if (x[k] > 0) fica.add(x);
    // a parte do passo que este ecrã, por ser rápido, não paga em todos os fotogramas
    const e = jogo.estatisticas;
    const falta = porQuadro > 0 && porQuadro < 1 ? 1 - porQuadro : 0;
    const fisicaPorPasso = porQuadro > 0 ? e.msFisica / porQuadro : 0;
    const avisos = [];
    if (r?._avisoTapados) avisos.push(r._avisoTapados);
    const triTotal = r?.estatisticas?.triangulos ?? 0;
    const chamTotal = r?.estatisticas?.chamadas ?? 0;
    if (triTotal > 300000 || chamTotal > 150) {
      avisos.push(
        `Acima do orçamento de telemóvel: ${Math.round(triTotal).toLocaleString("pt-PT")} triângulos (limite 300 000) e ${chamTotal} chamadas (limite 150).`,
      );
    }
    const rt = r?.estatisticas?.tempos ?? {};
    const partes = {
      logica: e.msLogica ?? 0,
      fisica: e.msFisica + falta * fisicaPorPasso,
      niveis: rt.niveis ?? 0,
      tapados: rt.tapados ?? 0,
      sombras: rt.sombras ?? 0,
      lotes: rt.lotes ?? 0,
      acabamento: rt.acabamento ?? 0,
    };
    const memoriaGpu = r?.memoriaGpu?.() ?? 0;
    const dicas = [];
    const triImg = r?.estatisticas?.trianguloImagem ?? 0;
    const triSombra = r?.estatisticas?.trianguloSombra ?? 0;
    const instTotal = r?.estatisticas?.instancias ?? 0;
    if (triSombra > 150000 && triSombra > triImg * 1.25) {
      dicas.push(
        "As sombras desenham mais triângulos do que a imagem: desliga sombra na Relva e objetos pequenos, ou ativa lodSombra.",
      );
    }
    if (chamTotal > 80 && instTotal / Math.max(1, chamTotal) < 2.5) {
      dicas.push(
        `Pouco aproveitamento de instâncias (${chamTotal} chamadas para ${instTotal} cópias): usa MultiMalha, Dispersao ou liga juntarNoJogo nos elementos parados.`,
      );
    }
    if (memoriaGpu > 256 * 1024 * 1024) {
      dicas.push(
        `Memória GPU elevada (${(memoriaGpu / 1048576).toFixed(0)} MB): usa texturas .ktx2 ou reduz resoluções acima de 2048 px para Web e telemóvel.`,
      );
    }
    if (partes.acabamento > 6) {
      dicas.push(
        `Acabamento HDR pesado (${partes.acabamento.toFixed(1)} ms): usa qualidade «auto» no Ambiente para adaptar entre PC e telemóvel.`,
      );
    }
    const saida = {
      ...r?.estatisticas,
      memoriaGpu,
      memoriaJs: performance.memory?.usedJSHeapSize ?? null,
      fps: e.fps,
      msCpu: e.msCpu + falta * (this._msPassos / p + fisicaPorPasso),
      msCpuReal: e.msCpu,
      msCpuPiores5: e.msCpuPiores5 ?? 0,
      msCpuMaximo: e.msCpuMaximo ?? 0,
      msLogica: e.msLogica ?? 0,
      msFisica: e.msFisica + falta * fisicaPorPasso,
      partes,
      quadros: this._quadros,
      nos,
      avisos,
      dicas,
      porMaterial: r?.resumoMateriais?.(10) ?? [],
      porNo: [...fica].sort((a, b) => b.triangulos - a.triangulos || b.ms - a.ms).slice(0, quantos),
    };
    this._zerar();
    return saida;
  }
}
