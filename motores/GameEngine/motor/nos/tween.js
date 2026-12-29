// Animações em cadeia, como o create_tween() do Godot.
import { curvas } from "../extras/tempo.js";
import { Sinal } from "./sinal.js";

/**
 * this.tween()
 *   .para(porta, { y: 4 }, 0.8, "ressalto")
 *   .esperar(1)
 *   .chamar(() => som())
 *   .para(porta, { y: 0 }, 0.4)
 *   .repetir(3);                 // 0 = para sempre
 * tween.terminou.ligar(...)   tween.parar()
 * .junto() faz o passo seguinte correr ao mesmo tempo que o anterior.
 */
export class Tween {
  constructor() {
    this._grupos = []; // passos seguidos; dentro de cada grupo correm juntos
    this._i = 0;
    this._junto = false;
    this._voltas = 1;
    this.acabou = false;
    this.terminou = new Sinal("terminou");
  }

  _por(passo) {
    if (this._junto && this._grupos.length) this._grupos.at(-1).push(passo);
    else this._grupos.push([passo]);
    this._junto = false;
    return this;
  }

  para(alvo, valores, segundos, curva = "suave") {
    const f = typeof curva === "function" ? curva : curvas[curva];
    if (!f) throw new Error("curva desconhecida: " + curva);
    return this._por({
      alvo,
      valores,
      duracao: Math.max(0, segundos),
      curva: f,
      passou: 0,
      de: null,
      feito: false,
    });
  }
  esperar(segundos) {
    return this._por({ duracao: Math.max(0, segundos), passou: 0, feito: false });
  }
  chamar(fn) {
    return this._por({ fn, duracao: 0, passou: 0, feito: false });
  }
  junto() {
    this._junto = true;
    return this;
  }
  repetir(vezes = 0) {
    this._voltas = vezes <= 0 ? Infinity : vezes;
    return this;
  }
  parar() {
    this.acabou = true;
    return this;
  }

  _avancar(dt) {
    // um passo instantâneo não gasta o fotograma; o limite evita um ciclo sem fim só com chamadas
    for (let saltos = 0; saltos < 64; saltos++) {
      const grupo = this._grupos[this._i];
      if (!grupo) return this._acabar();
      let sobra = dt;
      let falta = false;
      for (const p of grupo) {
        if (p.feito) continue;
        if (p.alvo && !p.de) {
          p.de = {};
          for (const k in p.valores) p.de[k] = p.alvo[k];
        }
        p.passou += dt;
        const k = p.duracao > 0 ? Math.min(1, p.passou / p.duracao) : 1;
        if (p.alvo) {
          const v = p.curva(k);
          for (const n in p.valores) p.alvo[n] = p.de[n] + (p.valores[n] - p.de[n]) * v;
        }
        if (k < 1 - 1e-9) falta = true;
        else {
          p.feito = true;
          sobra = Math.min(sobra, Math.max(0, p.passou - p.duracao));
          p.fn?.();
          if (this.acabou) return;
        }
      }
      if (falta) return;
      dt = sobra;
      if (++this._i < this._grupos.length) continue;
      if (--this._voltas <= 0) return this._acabar();
      this._i = 0;
      for (const g of this._grupos)
        for (const p of g) {
          p.passou = 0;
          p.feito = false;
          p.de = null;
        }
      if (dt <= 0) return;
    }
  }

  _acabar() {
    if (this.acabou) return;
    this.acabou = true;
    this.terminou.emitir(this);
  }
}
