// MapaDeGrelha: o nó GridMap do Godot. Coloca peças por coordenadas inteiras (x, y, z) numa grelha 3D.
import { No3D, P } from "./no3d.js";
import { malhaDe, ligarContactos } from "./malha.js";
import { materialDe } from "./materiais.js";

const chave = (x, y, z) => `${x},${y},${z}`;

export class MapaDeGrelha extends No3D {
  static descricao =
    "Grelha 3D de blocos/peças (como o GridMap do Godot). Usa celulas em JSON ou no.porCelula(x, y, z, tipo, rot).";
  static marca = "grelha";
  static props = {
    tamanho: P.numero(1, {
      grupo: "Grelha",
      min: 0.1,
      max: 50,
      passo: 0.1,
      unidade: "m",
      rotulo: "Tamanho da célula",
    }),
    paleta: P.texto(
      '{"bloco":{"forma":"caixa","cor":"#8a96a8"},"pilar":{"forma":"cilindro","cor":"#c0b8a4"},"rampa":{"forma":"prisma","cor":"#7f8f7a"}}',
      {
        grupo: "Grelha",
        linhas: 3,
        dica: 'JSON: { "nome": { "forma": "caixa|esfera|cilindro|cone|prisma|toroide|tubo", "cor": "#rrggbb" } }.',
      },
    ),
    celulas: P.texto("{}", {
      grupo: "Grelha",
      linhas: 4,
      dica: 'JSON: { "0,0,0": { "tipo": "bloco", "rot": 0 } }. Ou usa porCelula(x, y, z, tipo, rot).',
    }),
    colisao: P.sim(true, { grupo: "Física", rotulo: "Colisão nas células" }),
    sombra: P.sim(true, { grupo: "Material", rotulo: "Faz sombra" }),
  };

  construir() {
    this._paleta = this._lerJson(this.paleta, {});
    this._celulas = new Map();
    this._objs = new Map();
    this._corpos = new Map();
    const dados = this._lerJson(this.celulas, {});
    for (const [k, v] of Object.entries(dados)) {
      const [x, y, z] = k.split(",").map(Number);
      if ([x, y, z].every(Number.isFinite) && v?.tipo) {
        this._celulas.set(chave(x, y, z), { x, y, z, tipo: v.tipo, rot: Number(v.rot) || 0 });
      }
    }
    this._reconstruirTudo();
  }

  _lerJson(texto, padrao) {
    try {
      const v = JSON.parse(texto || "{}");
      return v && typeof v === "object" ? v : padrao;
    } catch {
      return padrao;
    }
  }

  _reconstruirTudo() {
    this._limpar();
    for (const c of this._celulas.values()) this._criarCelula(c);
  }

  _criarCelula(c) {
    const { render, recursos, fisica } = this.jogo ?? {};
    const def = this._paleta[c.tipo];
    if (!def) return;
    const k = chave(c.x, c.y, c.z);
    const s = this.tamanho;
    const m = this.matriz;
    const wx = m[12] + (c.x + 0.5) * s;
    const wy = m[13] + (c.y + 0.5) * s;
    const wz = m[14] + (c.z + 0.5) * s;
    if (render && recursos) {
      const geo = malhaDe(render, def.forma ?? "caixa", def.lados ?? 16);
      const mat = materialDe(render, recursos, {
        cor: def.cor ?? "#c9ced6",
        brilho: def.brilho ?? 0.2,
        metal: def.metal ?? 0,
        alfa: def.alfa ?? 1,
        emissivo: def.emissivo ?? 0,
        duplaFace: false,
      });
      const o = render.criar(geo, mat, { sombra: this.sombra });
      o.pos(wx, wy, wz)
        .rodar(0, (c.rot * Math.PI) / 2, 0)
        .escala(s, s, s)
        .cor(def.cor ?? "#c9ced6", def.alfa ?? 1);
      this._objs.set(k, o);
    }
    if (fisica && this.colisao) {
      const corpo = ligarContactos(
        fisica.criar({
          tipo: "fixo",
          forma: "caixa",
          pos: [wx, wy, wz],
          tamanho: [s, s, s],
          dados: this,
        }),
      );
      this._corpos.set(k, corpo);
    }
  }

  /** Coloca ou substitui uma célula na grelha. rot é o número de quartos de volta em Y (0..3). */
  porCelula(x, y, z, tipo, rot = 0) {
    const xi = Math.round(x);
    const yi = Math.round(y);
    const zi = Math.round(z);
    const k = chave(xi, yi, zi);
    this.tirarCelula(xi, yi, zi);
    if (!tipo || !this._paleta[tipo]) return this;
    const c = { x: xi, y: yi, z: zi, tipo, rot: ((Math.round(rot) % 4) + 4) % 4 };
    this._celulas.set(k, c);
    this._criarCelula(c);
    this._sincronizarTexto();
    return this;
  }

  /** Remove uma célula da grelha. */
  tirarCelula(x, y, z) {
    const k = chave(Math.round(x), Math.round(y), Math.round(z));
    this._objs.get(k)?.remover();
    this._objs.delete(k);
    this._corpos.get(k)?.remover();
    this._corpos.delete(k);
    this._celulas.delete(k);
    this._sincronizarTexto();
    return this;
  }

  /** Lê o que está numa célula, ou null. */
  lerCelula(x, y, z) {
    return this._celulas.get(chave(Math.round(x), Math.round(y), Math.round(z))) ?? null;
  }

  /** Limpa todas as células. */
  limpar() {
    this._limpar();
    this._celulas.clear();
    this._sincronizarTexto();
    return this;
  }

  _sincronizarTexto() {
    const obj = {};
    for (const [k, { tipo, rot }] of this._celulas) obj[k] = rot ? { tipo, rot } : { tipo };
    this.celulas = JSON.stringify(obj);
  }

  _limpar() {
    for (const o of this._objs?.values() ?? []) o.remover();
    for (const c of this._corpos?.values() ?? []) c.remover();
    this._objs?.clear();
    this._corpos?.clear();
  }

  desconstruir() {
    this._limpar();
  }

  mostrar(v) {
    for (const o of this._objs?.values() ?? []) o.visivel = v;
  }

  get objetos() {
    return this._objs ? [...this._objs.values()] : null;
  }

  /** Contagem atual de células preenchidas. */
  get totalDeCelulas() {
    return this._celulas?.size ?? 0;
  }
}
