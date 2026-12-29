// VIDA: conhecimento e modelos sobre a Terra e os seres vivos. O cálculo é Rust compilado (vida.wasm); aqui só está a porta.
// Geologia, clima, solo, plantas, fichas de espécies reais e fantásticas, ecossistemas e animais em tempo real.
// Não desenha nada, por isso serve para 2D, 3D, texto ou um servidor. Um jogo que não importa este ficheiro não paga nada.
//
//   import { criarVida } from "./motor/vida/index.js";
//   const vida = await criarVida();
//   vida.lei("velocidadeMaxima", { M: 120 }).valor;             // uma lei, com a fonte
//   vida.especie("lobo"); vida.especie({ id: "meu", massa: 40, dieta: { erva: 1 } });
//
//   const m = vida.mundo({ semente: "norte", clima: "boreal", especies: "auto" });   // ecossistema, dia a dia
//   m.passo(3650); m.avaliar(); m.camada("altura").valores;
//
//   const h = vida.habitat({ clima: "savana", especies: [{ id: "gazela", quantos: 20 }, { id: "leao", quantos: 3 }] });
//   jogo.atualizar = (dt) => { h.passo(dt); for (const a of h.animais()) desenhar(a.x, a.y, a.z, a.rumo, a.patas); };
//
// Metros, graus Celsius, kg, dias. +Y para cima; rumo 0 aponta para +X e π/2 para +Z. As casas contam-se linha a linha.

/** Erro com a explicação que veio do Rust. */
export class ErroVida extends Error {}

async function lerWasm(bytes) {
  if (bytes) return bytes;
  const url = new URL("vida.wasm", import.meta.url);
  if (url.protocol === "file:" && typeof process !== "undefined")
    return (await import("node:fs")).readFileSync(url);
  const r = await fetch(url);
  if (!r.ok) throw new Error("não consegui carregar " + url);
  return new Uint8Array(await r.arrayBuffer());
}

/** Carrega o núcleo. `bytes` só é preciso se o vida.wasm não estiver ao lado deste ficheiro. */
export async function criarVida({ bytes } = {}) {
  return ligar(await WebAssembly.compile(await lerWasm(bytes)));
}
/** O mesmo sem esperar, para quem já tem os bytes (Node). */
export function criarVidaJa(bytes) {
  return ligar(new WebAssembly.Module(bytes));
}

function ligar(modulo) {
  const { exports: w } = new WebAssembly.Instance(modulo, {});
  const cod = new TextEncoder();
  const dec = new TextDecoder();
  function chamar(op, args = {}) {
    const t = cod.encode(JSON.stringify({ ...args, op }));
    const p = w.vida_alocar(t.length);
    new Uint8Array(w.memory.buffer, p, t.length).set(t);
    const n = w.vida_chamar(p, t.length);
    w.vida_libertar(p, t.length);
    const r = JSON.parse(dec.decode(new Uint8Array(w.memory.buffer, w.vida_saida(), n)));
    if (r.erro !== undefined) throw new ErroVida(r.erro);
    return r.ok;
  }
  /** Os mapas vêm direto da memória do Rust (sem passar por JSON), já copiados. */
  function camada(quem, nome) {
    const r = chamar("camada", { ...quem, nome, semValores: true });
    r.valores = new Float32Array(w.memory.buffer, w.vida_camada(), w.vida_camada_n()).slice();
    return r;
  }

  /** O que mundo e habitat têm em comum: o terreno, as plantas e o tempo. */
  class Lugar {
    constructor(quem, r) {
      this.quem = quem;
      this.id = r.id;
      this.resumo = r.resumo;
      this.casas = r.resumo.casas;
      this.celula = r.resumo.celula;
      this.tamanho = this.casas * this.celula;
    }
    camada(nome) {
      return camada(this.quem, nome);
    }
    /** Tudo sobre um sítio: `casa(indice)` ou `casa(x, z)` em metros. */
    casa(a, z) {
      return chamar(
        "casa",
        z === undefined ? { ...this.quem, casa: a } : { ...this.quem, x: a, z },
      );
    }
    arvoresDaCasa(casa, maximo) {
      return chamar("arvoresDaCasa", { ...this.quem, casa, maximo });
    }
    altura(x, z) {
      return w.vida_altura(this.id, x, z);
    }
    eventos(limpar = false) {
      return chamar("eventos", { ...this.quem, limpar });
    }
    libertar() {
      return chamar("libertar", this.quem);
    }
  }
  class Mundo extends Lugar {
    constructor(opcoes) {
      const r = chamar("mundo", opcoes);
      super({ mundo: r.id }, r);
    }
    povoar(especies) {
      return chamar("povoar", { ...this.quem, especies });
    }
    passo(dias = 1) {
      return chamar("passo", { ...this.quem, dias }).dia;
    }
    estado() {
      return chamar("estado", this.quem);
    }
    historico(desde) {
      return chamar("historico", { ...this.quem, desde });
    }
    avaliar() {
      return chamar("avaliar", this.quem);
    }
  }
  class Habitat extends Lugar {
    constructor(opcoes) {
      const r = chamar("habitat", opcoes);
      super({ habitat: r.id }, r);
      this.campos = r.campos;
      this.acoes = r.acoes;
      this.especies = r.especies;
      this.largura = r.passoVista;
      this.passo(0);
    }
    /** Avança `dt` segundos reais. Devolve quantos animais há. */
    passo(dt) {
      return (this.quantos = w.vida_habitat_passo(this.id, dt));
    }
    /** Os números de todos os animais, `largura` por animal (ver `campos`). Vale só até ao próximo passo: não a guardes. */
    vista() {
      return new Float32Array(
        w.memory.buffer,
        w.vida_habitat_vista(this.id),
        w.vida_habitat_vista_n(this.id),
      );
    }
    /** Os animais como objetos. Mais cómodo do que `vista()` e mais lento; para centenas, usa `vista()`. */
    animais() {
      const v = this.vista();
      const l = this.largura;
      const o = [];
      for (let i = 0; i < v.length; i += l) {
        o.push({
          id: v[i],
          especie: this.especies[v[i + 1]],
          x: v[i + 2],
          y: v[i + 3],
          z: v[i + 4],
          rumo: v[i + 5],
          velocidade: v[i + 6],
          acao: this.acoes[v[i + 7]],
          massa: v[i + 8],
          barriga: v[i + 9],
          sede: v[i + 10],
          sono: v[i + 11],
          medo: v[i + 12],
          folego: v[i + 13],
          reserva: v[i + 14],
          idadeAnos: v[i + 15],
          macho: v[i + 16] > 0,
          fase: v[i + 17],
          andamento: ANDAMENTOS[v[i + 18]],
          prenhe: v[i + 19] > 0,
          patas: [
            [v[i + 20], v[i + 21]],
            [v[i + 22], v[i + 23]],
            [v[i + 24], v[i + 25]],
            [v[i + 26], v[i + 27]],
          ],
        });
      }
      return o;
    }
    por(especie, quantos = 1, x, z) {
      const r = chamar("por", { ...this.quem, especie, quantos, x, z });
      this.especies = r.especies;
      this.passo(0);
      return r.ids;
    }
    /** O estado de um animal e a lista das vontades que o fizeram decidir; `null` se já não existe. */
    agente(id) {
      return chamar("agente", { ...this.quem, id });
    }
    ambiente() {
      return chamar("ambiente", this.quem);
    }
    /** O que mete medo sem ser animal: `ameacas([{ x, z, v, raio, massa }])`, por exemplo o jogador (70 kg). Os corajosos avisam e atacam: ouve os eventos `cargaAviso` e `ataque`. Fica até mudares. */
    ameacas(lista) {
      return chamar("ameacas", { ...this.quem, lista });
    }
    matar(id) {
      return chamar("matar", { ...this.quem, id });
    }
  }

  return {
    chamar,
    ajuda: () => chamar("ajuda"),
    leis: (procurar, area) => chamar("leis", { procurar, area }),
    lei: (id, args = {}) => chamar("lei", { id, args }),
    especies: (filtro = {}) => chamar("especies", filtro),
    especie: (especie) => chamar("especie", { especie }),
    estudos: (procurar) => chamar("estudos", { procurar }),
    arvores: () => chamar("arvores"),
    rochas: () => chamar("rochas"),
    climas: () => chamar("climas"),
    biomas: () => chamar("biomas"),
    comidas: () => chamar("comidas"),
    esqueleto: (especie, opcoes = {}) => chamar("esqueleto", { ...opcoes, especie }),
    passada: (opcoes) => chamar("passada", opcoes),
    modelo: (tipo, parametros) => chamar("modelo", { ...parametros, tipo }),
    teia: (especies) => chamar("teia", { especies }),
    mundo: (opcoes = {}) => new Mundo(opcoes),
    habitat: (opcoes = {}) => new Habitat(opcoes),
  };
}
export const ANDAMENTOS = ["parado", "passo", "trote", "galope", "noAr", "rasteja"];
