// Agua: um lago, um rio ou o mar, com ondas, reflexo e coisas que boiam.
import { No3D, P } from "./no3d.js";
import { cacheDe } from "./materiais.js";
import { usarCampo, valoresDaAgua, superficieDaAgua } from "./fluidos.js";
import { malhaDe } from "./malha.js";
import { decompor } from "./contas.js";

/** O corpo dinâmico: corpos.js di-lo ao carregar (importar um do outro dava uma volta). */
export const CorpoQueBoia = { classe: class {} };

// de frente vê-se o fundo, de raspão vê-se o que a água reflete (Fresnel)
const FS_ESPELHO = `void superficie(inout Superficie s){
  vec3 V = normalize(uCamara.xyz - vMundo);
  float f = 0.03 + 0.97 * pow(1.0 - max(dot(s.normal, V), 0.0), 5.0);
  vec3 r = ambienteEm(vMundo, reflect(-V, s.normal));
  if (uAgua.z > 0.5) {
    r = textureLod(uEspelho, clamp(gl_FragCoord.xy * uEcra.xy + s.normal.xz * 0.12, 0.002, 0.998), 0.0).rgb;
    if (uQual.y < 0.5) r = pow(r, vec3(2.2));
  }
  s.cor *= 1.0 - f;
  s.emissivo += r * f;
  s.alfa = mix(s.alfa, 1.0, f);
}`;

export class Agua extends No3D {
  static juntavel = false;
  static descricao =
    "Um plano de água com ondas. Com «Reage a quem passa», faz ondas e espuma à volta do boneco, das rochas e da margem.";
  static props = {
    tamanho: P.vetor([200, 200], { grupo: "Água", min: 0.1, passo: 1, unidade: "m" }),
    divisoes: P.inteiro(80, { grupo: "Água", min: 1, max: 200, rotulo: "Divisões" }),
    cor: P.cor("#2d8fc4", { grupo: "Água" }),
    alfa: P.numero(0.8, { grupo: "Água", min: 0, max: 1, passo: 0.01, rotulo: "Opacidade" }),
    brilho: P.numero(0.75, { grupo: "Água", min: 0, max: 1, passo: 0.01 }),
    ondas: P.numero(0.09, {
      grupo: "Água",
      min: 0,
      max: 3,
      passo: 0.01,
      unidade: "m",
      rotulo: "Altura das ondas",
    }),
    ritmo: P.numero(1, { grupo: "Água", min: 0, max: 5, passo: 0.05 }),
    espelho: P.sim(false, {
      grupo: "Água",
      rotulo: "Reflete a cena",
      dica: "Reflexo verdadeiro com a qualidade «alta» ou «ultra» (desenha a cena outra vez, a meia resolução). Nas outras reflete só o céu.",
    }),
    reage: P.sim(false, {
      grupo: "Reage",
      rotulo: "Reage a quem passa",
      dica: "Ondas e espuma à volta de quem lá entra, das rochas e da margem. Conta-se num quadrado à volta do jogador (Ambiente → Alcance).",
    }),
    espuma: P.numero(1, { grupo: "Reage", min: 0, max: 1, passo: 0.05 }),
    corEspuma: P.cor("#f4fbff", { grupo: "Reage", rotulo: "Cor da espuma" }),
    boiar: P.numero(0, {
      grupo: "Reage",
      min: 0,
      max: 5,
      passo: 0.1,
      rotulo: "Os corpos boiam",
      dica: "0: caem ao fundo. 1,5 a 3: boiam. Vale para os corpos dinâmicos que entrem na água.",
    }),
    causticas: P.numero(0, {
      grupo: "Água",
      min: 0,
      max: 3,
      passo: 0.05,
      rotulo: "Cáusticas",
      dica: "A rede de luz que a água desenha no fundo. Não conta com a qualidade «baixa».",
    }),
  };
  construir() {
    const r = this.jogo.render;
    const c = cacheDe(r).materiais;
    const k =
      "agua" +
      JSON.stringify([
        this.brilho,
        this.ondas,
        this.ritmo,
        this.espelho,
        this.reage && [this.espuma, this.corEspuma],
      ]);
    if (this.reage) {
      this._largaOnda = usarCampo(this, "agua");
      this.jogo.render.campo.nivel = this.mundo[1];
    }
    if (!c.has(k))
      c.set(
        k,
        r.material({
          cor: "#ffffff",
          brilho: this.brilho,
          transparente: true,
          uniforms: {
            uOnda: this.ondas,
            uRitmo: this.ritmo,
            ...(this.reage ? valoresDaAgua(r, this.corEspuma, this.espuma) : null),
          },
          espelho: this.espelho,
          superficie: this.reage
            ? superficieDaAgua(this.espelho ? FS_ESPELHO : "")
            : this.espelho
              ? FS_ESPELHO
              : null,
          vertice: `uniform float uOnda, uRitmo;
void vertice(inout vec3 pos, inout vec3 normal){
  vec2 q = pos.xz * iEsc.xz; float a = q.x * 0.55 + uTempo * 1.3 * uRitmo, b = q.y * 0.42 - uTempo * uRitmo;
  pos.y += (sin(a) + sin(b)) * uOnda;
  normal = normalize(vec3(-cos(a) * uOnda * 0.55, 1.0, -cos(b) * uOnda * 0.42));
}`,
        }),
      );
    this.geo = malhaDe(r, "plano", 24, this.divisoes);
    this.objetos = [r.criar(this.geo, c.get(k), { sombra: false })];
    this.objetos[0].cor(this.cor, this.alfa);
    if (this.espelho || this.causticas > 0)
      r.agua = this._agua = { nivel: 0, causticas: this.causticas, espelho: this.espelho };
    this.colocado();
  }
  desconstruir() {
    this.objetos?.[0].remover();
    this.objetos = null;
    this._largaOnda?.();
    this._largaOnda = null;
    if (this._agua && this.jogo.render.agua === this._agua) this.jogo.render.agua = null;
    this._agua = null;
  }
  // o que cai na água sobe até ficar meio de fora, e perde velocidade
  atualizar() {
    if (!(this.boiar > 0)) return;
    const f = this.jogo.fisica;
    const y = this.mundo[1];
    const [cx, , cz] = this.mundo;
    const g = -(f?.gravidade?.[1] ?? -20);
    const l = this._m;
    for (const n of this.arvore._grupos.get("_mexe") ?? []) {
      if (!(n instanceof CorpoQueBoia.classe) || !n.corpo) continue;
      const m = n.agita();
      const [x, b, z] = m.pe;
      const dentro = Math.min(1, (y - b) / Math.max(m.altura, 0.05));
      if (
        dentro <= 0 ||
        b + m.altura < y - 200 ||
        Math.abs(x - cx) > (this.tamanho[0] / 2) * Math.abs(l[0] || 1) ||
        Math.abs(z - cz) > (this.tamanho[1] / 2) * Math.abs(l[10] || 1)
      )
        continue;
      const e = n.corpo.estado();
      const M = n.corpo.massa;
      const t = this.jogo.render.tempo;
      const vaga = Math.sin(t * 1.3 + x * 0.6) * 0.06 + Math.sin(t * 0.9 + z * 0.5) * 0.05;
      n.corpo.forca([
        -e.vx * M * 1.1 * dentro,
        M * (g * this.boiar * (dentro + vaga * dentro) - e.vy * 3.2 * dentro),
        -e.vz * M * 1.1 * dentro,
      ]);
      n.corpo.binario?.([
        -e.wx * M * 0.5 * dentro,
        -e.wy * M * 0.35 * dentro,
        -e.wz * M * 0.5 * dentro,
      ]);
    }
  }
  _mudarLeve(nome) {
    if (nome === "boiar") return true;
    if (!this.objetos || (nome !== "cor" && nome !== "alfa")) return false;
    this.objetos[0].cor(this.cor, this.alfa);
    return true;
  }
  colocado() {
    const o = this.objetos?.[0];
    if (!o) return;
    decompor(this._m, o.t, o.t, o.e, 0, 0, 4, 0);
    o.e[0] *= this.tamanho[0];
    o.e[2] *= this.tamanho[1];
    if (this._agua) this._agua.nivel = o.t[1];
    if (this._largaOnda) this.jogo.render.campo.nivel = o.t[1];
    o._escrever();
  }
  mostrar(v) {
    if (!this.objetos) return;
    this.objetos[0].visivel = v;
    if (!this._agua) return;
    // uma água escondida não espelha: o reflexo desenha a cena outra vez
    const { render } = this.jogo;
    if (v) render.agua ??= this._agua;
    else if (render.agua === this._agua) render.agua = null;
  }
}
