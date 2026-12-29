// O que reage a quem passa: névoa rasteira, fumo, fogo, ondas e pegadas. A conta é feita na placa (r3d/campo.js e r3d/volumes.js).
import { corLinear } from "../core/mat.js";
import { LER_CAMPO, LER_MARGENS } from "../r3d/campo.js";
import { Particulas3D } from "../extras/particulas.js";
import { partes } from "./contas.js";
import { No3D, P } from "./no3d.js";
import { arDe, ArNoNo, CONTA } from "./ar.js";
import { potenciaDaChama, somarPluma } from "./calor.js";

/**
 * Quem mexe no ar, na água e no chão. Um por árvore; nasce com o primeiro nó que precisa e corre uma vez por fotograma.
 * Personagem, CorpoDinamico, CorpoAnimado e Agitador entram sozinhos (grupo «_mexe»).
 */
class Reacao {
  constructor(arvore) {
    this.arvore = arvore;
    this.usos = 0;
    this.sabe = new WeakMap();
    this.lista = [];
  }
  usar(parte) {
    const larga = this.arvore.jogo.render.campo.usar(parte);
    this.usos++;
    let feito = false;
    return () => {
      if (feito) return;
      feito = true;
      larga();
      if (!--this.usos) this.arvore._reacao = null;
    };
  }
  correr(dt) {
    const { render, input } = this.arvore.jogo;
    const campo = render.campo;
    const lista = this.lista;
    if (!campo.ligado || !(dt > 0)) return;
    lista.length = 0;
    let centro = null;
    for (const n of this.arvore._grupos.get("_mexe") ?? []) {
      if (!n.arvore || !n.visivelNoMundo) {
        this.sabe.delete(n);
        continue;
      }
      const m = n.agita();
      const eu = this.sabe.get(n);
      const [x, y, z] = m.pe;
      if (!eu || Math.hypot(x - eu.x, y - eu.y, z - eu.z) > 3 + dt * 60) {
        this.sabe.set(n, { x, y, z, vx: 0, vy: 0, vz: 0, andou: 0, lado: 1 });
        if (n.controlado) centro ??= [x, z];
        continue;
      } // acabou de chegar, ou saltou de sítio
      // as posições mudam ao ritmo da física: a velocidade alisa-se para não dar socos
      const k = 1 - Math.exp(-dt * 14);
      eu.vx += ((x - eu.x) / dt - eu.vx) * k;
      eu.vy += ((y - eu.y) / dt - eu.vy) * k;
      eu.vz += ((z - eu.z) / dt - eu.vz) * k;
      if (m.pegadas !== "nenhuma" && m.noChao) this._pegadas(campo, eu, m, x, z);
      else {
        eu.mx = eu.mz = undefined;
      }
      eu.x = x;
      eu.y = y;
      eu.z = z;
      if (n.controlado) centro ??= [x, z];
      lista.push({
        x,
        y,
        z,
        vx: eu.vx,
        vy: eu.vy,
        vz: eu.vz,
        raio: m.raioInteiro ?? m.raio,
        altura: m.altura,
        fumo: m.fumo,
        agua: m.agua,
      });
    }
    if (!centro) {
      const { pos, alvo } = render.camara;
      const dx = alvo[0] - pos[0];
      const dz = alvo[2] - pos[2];
      const l = Math.hypot(dx, dz) || 1;
      const a = Math.min(l, campo.tamanho * 0.3);
      centro = [pos[0] + (dx / l) * a, pos[2] + (dz / l) * a];
    }
    campo.avancar(dt, centro, lista);
  }
  _pegadas(campo, eu, m, x, z) {
    const dx = x - eu.x;
    const dz = z - eu.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-5) return;
    if (m.pegadas === "pés") {
      const v = Math.hypot(eu.vx, eu.vz) || 1;
      const corre = v > m.altura * 3.2;
      const passada = m.altura * (corre ? 0.62 : 0.4);
      eu.andou += d;
      if (eu.andou < passada) return;
      eu.andou = 0;
      eu.lado = -eu.lado;
      const ux = eu.vx / v;
      const uz = eu.vz / v;
      const aba = m.altura * (corre ? 0.035 : 0.055) * eu.lado;
      campo.marcar({
        tipo: "pe",
        x: x - uz * aba,
        z: z + ux * aba,
        dx: ux,
        dz: uz,
        largura: m.altura * 0.062,
        comprimento: m.altura * 0.16,
        forca: corre ? 1 : 0.85,
      });
    } else {
      const largura = m.raio * (m.pegadas === "rasto" ? 1 : 1.6);
      const passo = m.pegadas === "rasto" ? 0.06 : largura * 1.6;
      eu.mx ??= x;
      eu.mz ??= z;
      if (Math.hypot(x - eu.mx, z - eu.mz) < passo) return;
      campo.marcar(
        m.pegadas === "rasto"
          ? { tipo: "rasto", x: eu.mx, z: eu.mz, x2: x, z2: z, largura, forca: 0.8 }
          : { tipo: "redonda", x, z, largura, forca: 0.9 },
      );
      eu.mx = x;
      eu.mz = z;
    }
  }
}
/** Um nó passa a usar uma parte do campo: "fumo", "agua" ou "marcas". Devolve a função que a larga (chama-a em desconstruir). */
export function usarCampo(no, parte) {
  return (no.arvore._reacao ??= new Reacao(no.arvore)).usar(parte);
}

// ---------- a água que reage ----------
/** O código do material: ondas do campo na normal, espuma em cima delas, à volta das rochas e na margem. antes: outra superficie() para correr no fim. */
export function superficieDaAgua(antes = "") {
  return `${LER_CAMPO}
uniform highp sampler2D uOndaViva;
uniform vec4 uEspuma; // cor, quanto
uniform float uTexelOnda;
${LER_MARGENS}
float acasoE(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float ruidoE(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(acasoE(i), acasoE(i + vec2(1.0, 0.0)), f.x), mix(acasoE(i + vec2(0.0, 1.0)), acasoE(i + vec2(1.0, 1.0)), f.x), f.y); }
${antes ? antes.replace("void superficie(", "void superficieAntes(") : ""}
void superficie(inout Superficie s){
  float dentro = dentroDoCampo(vMundo.xz), espuma = 0.0;
  vec2 inclina = vec2(0.0);
  if (dentro > 0.0) {
    vec2 uv = vMundo.xz * uCampo.z; float e = uTexelOnda, m = 2.0 * e * uCampo.w;
    vec4 c = textureLod(uOndaViva, uv, 0.0);
    inclina = vec2(textureLod(uOndaViva, uv + vec2(e, 0.0), 0.0).x - textureLod(uOndaViva, uv - vec2(e, 0.0), 0.0).x, textureLod(uOndaViva, uv + vec2(0.0, e), 0.0).x - textureLod(uOndaViva, uv - vec2(0.0, e), 0.0).x) / m * dentro;
    espuma = c.z * dentro;
    // a margem: uma linha que respira, e uma segunda mais fina que se afasta
    float f = fundura(vMundo.xz);
    if (f > -0.4) {
      float onda = sin(uTempo * 0.9 + vMundo.x * 0.35 + vMundo.z * 0.28) * 0.5 + 0.5, largo = 0.10 + 0.13 * onda;
      float g = ruidoE(vMundo.xz * 2.1 + uTempo * 0.25), fg = f + (ruidoE(vMundo.xz * 9.0 - uTempo * 0.2) - 0.5) * 0.07;
      espuma += (smoothstep(largo, 0.0, fg) * 0.95 + smoothstep(0.05, 0.0, abs(fg - largo * (1.6 + g))) * 0.45) * dentro;
    }
  }
  s.normal = normalize(s.normal - vec3(inclina.x, 0.0, inclina.y) * 2.2);
  ${antes ? "superficieAntes(s);" : ""}
  if (espuma > 0.01) {
    vec2 q = vMundo.xz * 5.5 + vec2(uTempo * 0.12, -uTempo * 0.09) + inclina * 2.0;
    float n = ruidoE(q) * 0.55 + ruidoE(q * 2.3 + 7.0) * 0.3 + ruidoE(q * 5.1 + 3.0) * 0.15;
    float k = smoothstep(1.0 - espuma, 1.25 - espuma * 0.75, n + 0.12) * uEspuma.a;
    s.cor = mix(s.cor, uEspuma.rgb, k); s.brilho *= 1.0 - k * 0.8; s.alfa = mix(s.alfa, 1.0, k * 0.92); s.emissivo *= 1.0 - k;
  }
}`;
}
/** Os valores que esse código lê. Vão por referência: o campo muda-os e o material vê. */
export const valoresDaAgua = (render, cor, quanto) => {
  const c = render.campo;
  return {
    uCampo: c.lugar,
    uOndaViva: c.onda,
    uTopo: c.topo,
    uTopoLugar: c.topoLugar,
    uTexelOnda: 1 / 512,
    uEspuma: [...corLinear(cor), quanto],
  };
};

// ---------- o chão que guarda pegadas ----------
const CHAOS = { areia: [0.05, 0.62, 0], neve: [0.13, 0.72, 1], lama: [0.07, 0.42, 2] }; // fundura em metros, escuro lá dentro, feitio
export const TIPOS_DE_CHAO = ["nenhum", ...Object.keys(CHAOS)];
export const SUPERFICIE_COM_MARCAS = `${LER_CAMPO}
uniform highp sampler2D uMarcas;
uniform vec3 uChaoMole;
float covaEm(vec2 uv){ vec2 m = textureLod(uMarcas, uv, 0.0).rg; return m.y * 0.45 * (1.0 - m.x) - m.x; }
void superficie(inout Superficie s){
  float dentro = s.normal.y > 0.35 ? dentroDoCampo(vMundo.xz) : 0.0;
  if (dentro <= 0.0) return;
  vec2 uv = vMundo.xz * uCampo.z, t = 1.0 / vec2(textureSize(uMarcas, 0)); vec2 m = textureLod(uMarcas, uv, 0.0).rg * dentro;
  if (m.x + m.y < 0.004) return;
  vec2 g = vec2(covaEm(uv + vec2(t.x, 0.0)) - covaEm(uv - vec2(t.x, 0.0)), covaEm(uv + vec2(0.0, t.y)) - covaEm(uv - vec2(0.0, t.y))) * uChaoMole.x / (2.0 * t.x * uCampo.w) * dentro;
  s.normal = normalize(s.normal - vec3(g.x, 0.0, g.y));
  s.cor *= mix(vec3(1.0), uChaoMole.z > 0.5 && uChaoMole.z < 1.5 ? vec3(uChaoMole.y * 0.92, uChaoMole.y * 0.98, min(uChaoMole.y * 1.12, 1.0)) : vec3(uChaoMole.y), m.x);
  s.cor *= 1.0 + m.y * 0.1;
  if (uChaoMole.z > 1.5) s.brilho = max(s.brilho, m.x * 0.75); // na lama fica água na pegada
}`;
export const valoresDoChao = (render, tipo) => ({
  uCampo: render.campo.lugar,
  uMarcas: render.campo.marcas,
  uChaoMole: CHAOS[tipo],
});

// ---------- nós ----------
/** O visto dos nós que já tinham o seu vento. */
const SEGUE_O_VENTO = {
  rotulo: "Segue o vento da cena",
  dica: "Soma ao vento daqui o dos nós Vento, dos Agitador e do ar da cena.",
};
/** 0 antes de 0, 1 depois de 1, sem cantos. */
const macio = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Mexe no ar, na água e no chão por onde passa. Para o que não é Personagem nem corpo físico: um animal, uma roda, uma espada. */
export class Agitador extends No3D {
  static juntavel = false;
  static marca = "agitador";
  static descricao =
    "Mexe no fumo, na água e no chão por onde passa. Põe-no dentro do que anda: um animal, uma roda, uma espada. Os Personagens e os corpos com física já o fazem sozinhos.";
  static props = {
    raio: P.numero(0.4, { grupo: "Agitar", min: 0.05, max: 10, passo: 0.05, unidade: "m" }),
    altura: P.numero(1, {
      grupo: "Agitar",
      min: 0.05,
      max: 50,
      unidade: "m",
      dica: "Do nó para cima. Só mexe na água se a superfície passar por aqui.",
    }),
    fumo: P.numero(1, { grupo: "Agitar", min: 0, max: 3, passo: 0.05, rotulo: "Força no fumo" }),
    agua: P.numero(1, { grupo: "Agitar", min: 0, max: 3, passo: 0.05, rotulo: "Força na água" }),
    pegadas: P.opcao("nenhuma", ["nenhuma", "pés", "rasto", "redonda"], {
      grupo: "Agitar",
      dica: "«pés» para quem anda em duas pernas, «rasto» para uma roda ou o que se arrasta, «redonda» para patas e cascos.",
    }),
  };
  static leves = ["raio", "altura", "fumo", "agua", "pegadas"];
  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_mexe", this);
    /** @type {Float64Array} Onde estava (x, y, z) e a que velocidade ia, para o ar da cena. */
    this._andar = new Float64Array(6).fill(NaN);
    this._tirarDoAr = arDe(this.arvore).juntarVento(this);
  }
  sair() {
    this.arvore?._tirarDoGrupo("_mexe", this);
    this._tirarDoAr?.();
    super.sair();
  }
  /** A velocidade com que o nó anda, alisada como a do campo. */
  atualizar(dt) {
    if (!(dt > 0)) return;
    const m = this.matriz;
    const andar = this._andar;
    const saltou = !(Math.hypot(m[12] - andar[0], m[13] - andar[1], m[14] - andar[2]) <= 3 + dt * 60);
    const k = 1 - Math.exp(-dt * 14);
    for (let i = 0; i < 3; i++) {
      andar[3 + i] = saltou ? 0 : andar[3 + i] + ((m[12 + i] - andar[i]) / dt - andar[3 + i]) * k;
      andar[i] = m[12 + i];
    }
  }
  get sopra() {
    const andar = this._andar;
    return this.fumo > 0 && andar?.[3] ** 2 + andar?.[4] ** 2 + andar?.[5] ** 2 > 0.0025 && this.visivelNoMundo;
  }
  /** O ar ao pé vai com ele, até duas vezes o raio. */
  somarVento(conta) {
    const m = this.matriz;
    const x = conta[CONTA.PX] - m[12];
    const y = conta[CONTA.PY] - m[13];
    const z = conta[CONTA.PZ] - m[14];
    const fora = Math.max(-y, y - this.altura, 0);
    const lado = Math.sqrt(x * x + z * z);
    const quanto = macio((2 * this.raio - lado) / (1.5 * this.raio)) * macio(1 - fora / this.raio) * this.fumo;
    if (quanto <= 0) return;
    conta[CONTA.X] += this._andar[3] * quanto;
    conta[CONTA.Y] += this._andar[4] * quanto;
    conta[CONTA.Z] += this._andar[5] * quanto;
  }
  agita() {
    return {
      pe: this.mundo,
      raio: this.raio,
      altura: this.altura,
      fumo: this.fumo,
      agua: this.agua,
      pegadas: this.pegadas,
      noChao: true,
    };
  }
  riscos() {
    const [x, y, z] = this.mundo;
    const r = this.raio;
    const s = [];
    for (let i = 0; i < 20; i++) {
      const a = (i * Math.PI) / 10;
      const b = a + Math.PI / 10;
      for (const h of [0, this.altura])
        s.push([
          [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r],
          [x + Math.cos(b) * r, y + h, z + Math.sin(b) * r],
          "#5ed0ff",
        ]);
    }
    return s;
  }
}

class Volume extends No3D {
  static juntavel = false;
  static vivoNoEditor = true;
  construir() {
    this._larga = this.reage ? usarCampo(this, "fumo") : null;
    this.v = this.jogo.render.volumes.juntar({
      tipo: this.constructor.volume,
      min: [0, 0, 0],
      max: [0, 0, 0],
      u: {},
    });
    this._semente = (((this.mundo[0] * 7.13 + this.mundo[2] * 3.77) % 1) + 1) % 1;
    this._valores(0);
  }
  desconstruir() {
    if (this.v) this.jogo.render.volumes.tirar(this.v);
    this.v = null;
    this._larga?.();
    this._larga = null;
  }
  _mudarLeve(nome) {
    return nome !== "reage";
  }
  mostrar(v) {
    if (this.v) this.v.visivel = v;
  }
  desenhar(dt) {
    if (this.v) this._valores(dt);
  }
  /** O ar da cena um pouco acima do nó, para quem o segue. */
  _arDaCena(acima) {
    return (this._ar ??= new ArNoNo()).ler(this, acima);
  }
}

export class NevoaRasteira extends Volume {
  static volume = "nevoa";
  static marca = "nevoa";
  static descricao =
    "Fumo baixo com volume, que se abre e faz redemoinhos por onde alguém passa. O sol e as luzes atravessam-no.";
  static props = {
    area: P.vetor([24, 24], {
      grupo: "Névoa",
      min: 0.5,
      passo: 0.5,
      unidade: "m",
      rotulo: "Área (largura, comprimento)",
    }),
    altura: P.numero(1.4, { grupo: "Névoa", min: 0.1, max: 60, unidade: "m" }),
    redonda: P.sim(true, { grupo: "Névoa" }),
    borda: P.numero(0.35, {
      grupo: "Névoa",
      min: 0.01,
      max: 1,
      passo: 0.05,
      rotulo: "Borda macia",
    }),
    densidade: P.numero(0.9, { grupo: "Névoa", min: 0, max: 10, passo: 0.05 }),
    novelos: P.numero(3, {
      grupo: "Névoa",
      min: 0.2,
      max: 50,
      unidade: "m",
      rotulo: "Tamanho dos novelos",
    }),
    farrapos: P.numero(0.7, {
      grupo: "Névoa",
      min: 0,
      max: 1,
      passo: 0.05,
      dica: "0 é um manto liso. 1 são farrapos soltos.",
    }),
    vento: P.vetor([0.25, 0.1], {
      grupo: "Névoa",
      passo: 0.05,
      unidade: "m/s",
      rotulo: "Vento (x, z)",
    }),
    segueVento: P.sim(false, { grupo: "Névoa", ...SEGUE_O_VENTO }),
    cor: P.cor("#dfe6ee", { grupo: "Névoa" }),
    reage: P.sim(true, { grupo: "Névoa", rotulo: "Reage a quem passa" }),
  };
  _valores(dt) {
    const {
      pos: [x, y, z],
      escala: e,
    } = partes(this.matriz);
    const m = this._m;
    const a = Math.atan2(-m[2], m[0]);
    const c = Math.cos(a);
    const s = Math.sin(a);
    const l = Math.max(0.05, (this.area[0] / 2) * Math.abs(e[0]));
    const k = Math.max(0.05, (this.area[1] / 2) * Math.abs(e[2]));
    const h = Math.max(0.02, this.altura * Math.abs(e[1]));
    const X = Math.abs(l * c) + Math.abs(k * s);
    const Z = Math.abs(l * s) + Math.abs(k * c);
    const v = this.v;
    const w = (this._vento ??= [0, 0]);
    w[0] += this.vento[0] * dt;
    w[1] += this.vento[1] * dt;
    if (this.segueVento) {
      const ar = this._arDaCena(h / 2);
      w[0] += ar[0] * dt;
      w[1] += ar[2] * dt;
    }
    v.min = [x - X, y, z - Z];
    v.max = [x + X, y + h, z + Z];
    v.u = {
      uCor: [...corLinear(this.cor), this.densidade],
      uLugar: [x, z, y, h],
      uArea: [l, k, c, s],
      uFeitio: [1 / (this.novelos * 8), this.borda, this.redonda ? 1 : 0, this.farrapos],
      uVento: w,
    };
  }
}

class Ardente extends Volume {
  static volume = "fogo";
  // chama: raio, altura, força. fumo: densidade, altura, abertura
  _caixa(chama, fumo) {
    const {
      pos: [x, y, z],
      escala: e,
    } = partes(this.matriz);
    const k = Math.abs(e[0]);
    const h = Math.abs(e[1]);
    const r = chama.raio * k;
    const alt = chama.altura * h;
    const topo = fumo.densidade > 0 ? alt * (chama.forca > 0 ? 0.45 : 0) + fumo.altura * h : 0;
    const cima = Math.max(alt * 1.25 * (chama.forca > 0 ? 1 : 0), topo, 0.05);
    const v = this.v;
    const vento = this._ventoDaColuna(cima / 2);
    const lado =
      Math.max(
        r * 1.7 + alt * 0.12,
        topo ? r * (0.6 + ((fumo.abertura * fumo.altura * h) / r) * 0.5) * 1.7 : 0,
      ) +
      Math.hypot(...vento) * cima * 0.35;
    v.min = [x - lado, y - r * 0.1, z - lado];
    v.max = [x + lado, y + cima, z + lado];
    v.u = {
      uLugar: [x, y, z, this._semente],
      uChama: [r, Math.max(alt, 0.05), chama.forca, chama.ritmo ?? 1],
      uFumo: [
        fumo.densidade,
        Math.max(fumo.altura * h, 0.05),
        fumo.abertura,
        chama.forca > 0 ? 1 : 0,
      ],
      uLevado: [vento[0], vento[1], chama.brilho ?? 1, 0],
    };
  }
  /** O vento (x, z) que dobra a coluna: o do nó e, se o segue, o da cena. */
  _ventoDaColuna(acima) {
    if (!this.segueVento) return (this._sopro = this.vento);
    const ar = this._arDaCena(acima);
    const junto = (this._junto ??= [0, 0]);
    junto[0] = this.vento[0] + ar[0];
    junto[1] = this.vento[1] + ar[2];
    return (this._sopro = junto);
  }
}

export class Fogo extends Ardente {
  static marca = "fogo";
  static descricao =
    "Chama com volume, fumo por cima, luz que treme e fagulhas. Dobra-se com o vento e com quem passa. Num guião: this.no.acender() e this.no.apagar().";
  static props = {
    aceso: P.sim(true, { grupo: "Chama" }),
    raio: P.numero(0.45, { grupo: "Chama", min: 0.02, max: 20, passo: 0.05, unidade: "m" }),
    altura: P.numero(1.6, { grupo: "Chama", min: 0.05, max: 60, unidade: "m" }),
    forca: P.numero(1, { grupo: "Chama", min: 0, max: 2, passo: 0.05, rotulo: "Força" }),
    ritmo: P.numero(1, { grupo: "Chama", min: 0, max: 5, passo: 0.05 }),
    corBase: P.cor("#ff8a1e", { grupo: "Chama", rotulo: "Cor no meio" }),
    corPonta: P.cor("#c2210a", { grupo: "Chama", rotulo: "Cor nas pontas" }),
    brilho: P.numero(1, { grupo: "Chama", min: 0, max: 8, passo: 0.1 }),
    vento: P.vetor([0, 0], { grupo: "Chama", passo: 0.1, unidade: "m/s", rotulo: "Vento (x, z)" }),
    segueVento: P.sim(false, { grupo: "Chama", ...SEGUE_O_VENTO }),
    reage: P.sim(true, { grupo: "Chama", rotulo: "Dobra-se com quem passa" }),
    fumo: P.numero(0.7, { grupo: "Fumo", min: 0, max: 5, passo: 0.05, rotulo: "Quanto" }),
    alturaFumo: P.numero(3.5, {
      grupo: "Fumo",
      min: 0.1,
      max: 200,
      unidade: "m",
      rotulo: "Altura",
    }),
    abertura: P.numero(0.35, { grupo: "Fumo", min: 0, max: 2, passo: 0.05 }),
    corFumo: P.cor("#4a4644", { grupo: "Fumo", rotulo: "Cor" }),
    luz: P.numero(2.2, {
      grupo: "Luz",
      min: 0,
      max: 50,
      rotulo: "Intensidade",
      dica: "0 não faz luz. O motor usa as 8 luzes mais perto.",
    }),
    alcance: P.numero(9, { grupo: "Luz", min: 0.5, max: 200, unidade: "m" }),
    fagulhas: P.numero(10, {
      grupo: "Fagulhas",
      min: 0,
      max: 300,
      passo: 1,
      rotulo: "Por segundo",
    }),
  };
  static sinais = ["acendeu", "apagou"];
  entrar() {
    super.entrar();
    this._tirarCalor = arDe(this.arvore).juntarCalor(this);
  }
  sair() {
    this._tirarCalor?.();
    super.sair();
  }
  /** Um fogo apagado não aquece: o calor vai e vem com a chama. */
  get aquece() {
    return this._vivo > 0 && this.forca > 0 && this.visivelNoMundo;
  }
  /** A pluma por cima deste fogo, para o ar da cena (ver calor.js). */
  somarCalor(conta) {
    const m = this.matriz;
    const diametro = 2 * this.raio * Math.sqrt(m[0] * m[0] + m[1] * m[1] + m[2] * m[2]);
    const altura = this.altura * Math.sqrt(m[4] * m[4] + m[5] * m[5] + m[6] * m[6]);
    conta[CONTA.DIAMETRO] = diametro;
    conta[CONTA.POTENCIA] = potenciaDaChama(altura, diametro) * this.forca * this._vivo;
    somarPluma(conta, m, 12);
  }
  construir() {
    this._vivo ??= this.aceso ? 1 : 0;
    super.construir();
    const r = this.jogo.render;
    this._l =
      this.luz > 0
        ? r.luz({ tipo: "ponto", cor: this.corBase, intensidade: 0, alcance: this.alcance })
        : null;
    this.po =
      this.fagulhas > 0
        ? new Particulas3D(r, {
            max: Math.min(400, Math.ceil(this.fagulhas * 1.6) + 4),
            emissivo: 4,
          })
        : null;
    this._resto = 0;
    this._acertarLuz(0);
  }
  desconstruir() {
    super.desconstruir();
    if (this._l) this.jogo.render.removerLuz(this._l);
    this._l = null;
    this.po?.remover();
    this.po = null;
  }
  _mudarLeve(nome) {
    return !["reage", "luz", "fagulhas"].includes(nome);
  }
  acender() {
    if (!this.aceso) {
      this.aceso = true;
      this.emitir("acendeu");
    }
    return this;
  }
  apagar() {
    if (this.aceso) {
      this.aceso = false;
      this.emitir("apagou");
    }
    return this;
  }
  atualizar(dt) {
    this._vivo = Math.max(0, Math.min(1, this._vivo + (this.aceso ? dt / 0.6 : -dt / 0.9)));
    if (!this.po) return;
    if (this._vivo > 0.3 && this.visivelNoMundo) {
      const [x, y, z] = this.mundo;
      const r = this.raio * 0.6;
      for (this._resto += dt * this.fagulhas * this._vivo; this._resto >= 1; this._resto--) {
        const a = Math.random() * 6.283;
        const d = Math.sqrt(Math.random()) * r;
        this.po.emitir(
          [x + Math.cos(a) * d, y + this.altura * (0.2 + Math.random() * 0.4), z + Math.sin(a) * d],
          1,
          {
            vida: [0.6, 1.8],
            velocidade: [this.altura * 0.6, this.altura * 1.5],
            direcao: [(this._sopro ?? this.vento)[0] * 0.3, 1, (this._sopro ?? this.vento)[1] * 0.3],
            abertura: 1.1,
            gravidade: 0.4,
            atrito: 0.7,
            tamanho: [0.012 + this.raio * 0.012, 0.02 + this.raio * 0.03],
            cor: [this.corBase, "#ffd27a"],
          },
        );
      }
    }
    this.po.atualizar(dt);
  }
  _acertarLuz() {
    const l = this._l;
    if (!l) return;
    const t = this.jogo.render.tempo * this.ritmo * 9 + this._semente * 40;
    const [x, y, z] = this.mundo;
    const treme =
      0.86 + 0.09 * Math.sin(t) + 0.06 * Math.sin(t * 2.3 + 1) + 0.05 * Math.sin(t * 5.1);
    l.pos = [
      x + Math.sin(t * 0.7) * this.raio * 0.12,
      y + this.altura * 0.45,
      z + Math.cos(t * 0.9) * this.raio * 0.12,
    ];
    l.intensidade = this.visivelNoMundo
      ? this.luz * treme * this._vivo * Math.min(1.3, this.forca)
      : 0;
    l.alcance = this.alcance;
    l.cor = this.corBase;
  }
  desenhar(dt) {
    this._acertarLuz();
    this.po?.desenhar();
    super.desenhar(dt);
  }
  _valores() {
    const f = this.forca * this._vivo;
    this._caixa(
      {
        raio: this.raio,
        altura: this.altura * (0.35 + 0.65 * this._vivo),
        forca: f,
        ritmo: this.ritmo,
        brilho: this.brilho,
      },
      {
        densidade: this.fumo * Math.min(1, this._vivo * 1.5),
        altura: this.alturaFumo,
        abertura: this.abertura,
      },
    );
    Object.assign(this.v.u, {
      uCorBase: corLinear(this.corBase),
      uCorPonta: corLinear(this.corPonta),
      uCorFumo: corLinear(this.corFumo),
    });
    this.v.visivel = this.visivelNoMundo && this._vivo > 0;
  }
}

export class Fumo extends Ardente {
  static marca = "nevoa";
  static descricao =
    "Coluna de fumo com volume: chaminé, vapor, escombros. Dobra-se com o vento e com quem passa.";
  static props = {
    ligado: P.sim(true, { grupo: "Fumo" }),
    raio: P.numero(0.3, {
      grupo: "Fumo",
      min: 0.02,
      max: 30,
      passo: 0.05,
      unidade: "m",
      rotulo: "Raio em baixo",
    }),
    altura: P.numero(5, { grupo: "Fumo", min: 0.2, max: 200, unidade: "m" }),
    abertura: P.numero(0.35, { grupo: "Fumo", min: 0, max: 2, passo: 0.05 }),
    densidade: P.numero(1.4, { grupo: "Fumo", min: 0, max: 10, passo: 0.05 }),
    ritmo: P.numero(1, { grupo: "Fumo", min: 0, max: 5, passo: 0.05 }),
    cor: P.cor("#a9abad", { grupo: "Fumo" }),
    vento: P.vetor([0.6, 0.2], {
      grupo: "Fumo",
      passo: 0.1,
      unidade: "m/s",
      rotulo: "Vento (x, z)",
    }),
    segueVento: P.sim(false, { grupo: "Fumo", ...SEGUE_O_VENTO }),
    reage: P.sim(true, { grupo: "Fumo", rotulo: "Dobra-se com quem passa" }),
  };
  construir() {
    this._vivo ??= this.ligado ? 1 : 0;
    super.construir();
  }
  atualizar(dt) {
    this._vivo = Math.max(0, Math.min(1, this._vivo + (this.ligado ? dt : -dt) / 1.5));
  }
  _valores() {
    this._caixa(
      { raio: this.raio, altura: this.altura, forca: 0, ritmo: this.ritmo },
      { densidade: this.densidade * this._vivo, altura: this.altura, abertura: this.abertura },
    );
    Object.assign(this.v.u, {
      uCorBase: [0, 0, 0],
      uCorPonta: [0, 0, 0],
      uCorFumo: corLinear(this.cor),
    });
    this.v.visivel = this.visivelNoMundo && this._vivo > 0;
  }
}
