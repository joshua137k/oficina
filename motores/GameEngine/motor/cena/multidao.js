// Multidao: centenas ou milhares de bonecos animados num só nó. Perseguem, desviam-se, atacam e morrem.
// Não são nós: cada um é um número (0, 1, 2...). É isso que os torna baratos. Para um chefe ou um guarda com cabeça, usa Inimigo.
import { olhoPerto } from "../r3d/vistas.js";
import { calculo } from "../gpu/calculo.js";
import { Enxame, MAX_CORPOS } from "../gpu/enxame.js";
import { corLinear } from "../core/mat.js";
import { criarRng } from "./gerador.js";
import { ficheirosDaTabela, MateriaisDasCopias, TABELA_DE_MATERIAIS } from "./materiais.js";
import { SaltosDaMultidao } from "./multidao-saltos.js";
import { atingir, Projetil } from "./inteligencia.js";
import { No3D, P } from "./no3d.js";
import { Copias, Gravacao } from "../r3d/gravada.js";

const NENHUMA = 0;
const OUTRA = 255; // a animação que se vê: o lugar em GESTOS mais um
const LIVRE = 0;
const VIVO = 1;
const MORTO = 2;
const GESTOS = ["parado", "andar", "correr", "atacar", "levar", "morrer", "saltar"];
const NO_AR = 7;
const PALAVRAS = {
  parado: /parad|idle|stand|espera/i,
  andar: /andar|walk|zombie.?walk/i,
  correr: /corr|run|sprint/i,
  atacar: /atac|attack|punch|soco|golpe|slash|bite|mord/i,
  levar: /levar|hit|hurt|dano|react/i,
  morrer: /morr|death|die|dead|dying/i,
  saltar: /salt|jump/i,
};
const PROPS = {
  parado: "animParado",
  andar: "animAndar",
  correr: "animCorrer",
  atacar: "animAtacar",
  levar: "animLevar",
  morrer: "animMorrer",
  saltar: "animSaltar",
};

export class Multidao extends No3D {
  static juntavel = false;
  static marca = "multidao";
  static descricao =
    "Centenas ou milhares de bonecos num só nó: hordas, exércitos, público. Perseguem o alvo pelo mapa da Navegacao, não se atravessam, atacam e levam dano. Com WebGPU as contas vão para a placa gráfica. Para poucos inimigos com cabeça, usa Inimigo.";
  static props = {
    ficheiro: P.recurso("glb,gltf", {
      grupo: "Bonecos",
      rotulo: "Modelo",
      dica: "Vazio: cápsulas, para experimentar. Com poucos triângulos (menos de 2000) cabem muitos mais.",
    }),
    quantos: P.inteiro(100, { grupo: "Bonecos", min: 0, max: 20000, rotulo: "Ao começar" }),
    maximo: P.inteiro(1000, {
      grupo: "Bonecos",
      min: 1,
      max: 20000,
      rotulo: "Máximo ao mesmo tempo",
    }),
    area: P.vetor([20, 20], {
      grupo: "Bonecos",
      min: 0,
      max: 2000,
      unidade: "m",
      eixos: ["x", "z"],
      rotulo: "Nascem numa área de",
    }),
    semente: P.inteiro(1, { grupo: "Bonecos", min: 0, max: 999999 }),
    escalaBoneco: P.vetor([0.92, 1.08], {
      grupo: "Bonecos",
      min: 0.01,
      max: 50,
      passo: 0.01,
      eixos: ["de", "a"],
      rotulo: "Tamanho (de, a)",
    }),
    cor1: P.cor("#ffffff", { grupo: "Bonecos", rotulo: "Tinta de" }),
    cor2: P.cor("#ffffff", {
      grupo: "Bonecos",
      rotulo: "Tinta a",
      dica: "Cada um fica com uma cor entre as duas.",
    }),
    materiais: { ...TABELA_DE_MATERIAIS, grupo: "Bonecos" },
    sombra: P.sim(true, { grupo: "Bonecos", rotulo: "Fazem sombra" }),
    sombraAte: P.numero(35, {
      grupo: "Bonecos",
      min: 0,
      max: 1000,
      unidade: "m",
      rotulo: "Sombra até",
      dica: "Os que estão mais longe da câmara não fazem sombra.",
    }),
    verAte: P.numero(0, {
      grupo: "Bonecos",
      min: 0,
      max: 5000,
      unidade: "m",
      rotulo: "Veem-se até",
      dica: "0: sempre.",
    }),
    raio: P.numero(0.35, {
      grupo: "Corpo",
      min: 0.05,
      max: 10,
      passo: 0.05,
      unidade: "m",
      rotulo: "Largura (raio)",
    }),
    altura: P.numero(1.8, { grupo: "Corpo", min: 0.1, max: 30, unidade: "m" }),
    velocidade: P.vetor([2, 3.4], {
      grupo: "Corpo",
      min: 0,
      max: 50,
      eixos: ["de", "a"],
      unidade: "m/s",
      rotulo: "Velocidade (de, a)",
    }),
    salto: P.numero(8.5, {
      grupo: "Corpo",
      min: 0,
      max: 50,
      unidade: "m/s",
      rotulo: "Força do salto",
      dica: "Saltam os buracos e as beiras que a Navegacao descobre, e usam os nós Ligacao. 0: não saltam. Não sobem escadas.",
    }),
    gravidade: P.numero(22, {
      grupo: "Corpo",
      min: 0.1,
      max: 200,
      unidade: "m/s²",
      dica: "Só conta nos saltos.",
    }),
    vida: P.numero(20, { grupo: "Corpo", min: 0, max: 1e6, passo: 1 }),
    desaparece: P.numero(3, {
      grupo: "Corpo",
      min: 0,
      max: 600,
      unidade: "s",
      rotulo: "Desaparecem depois de mortos",
    }),
    alvo: P.texto("jogador", {
      grupo: "Ataque",
      rotulo: "Perseguem o grupo",
      dica: "Sem ninguém nesse grupo, perseguem o Personagem controlado pelo jogador.",
    }),
    acordam: P.numero(0, {
      grupo: "Ataque",
      min: 0,
      max: 1000,
      unidade: "m",
      rotulo: "Acordam a",
      dica: "Ficam parados até o alvo chegar a esta distância. 0: perseguem sempre.",
    }),
    alcance: P.numero(0.9, {
      grupo: "Ataque",
      min: 0,
      max: 100,
      unidade: "m",
      dica: "Entre as bordas dos dois corpos.",
    }),
    dano: P.numero(5, { grupo: "Ataque", min: 0, max: 1e6, passo: 1 }),
    empurrao: P.numero(1, { grupo: "Ataque", min: 0, max: 50, unidade: "m/s", rotulo: "Empurrão" }),
    preparar: P.numero(0.35, {
      grupo: "Ataque",
      min: 0,
      max: 10,
      passo: 0.05,
      unidade: "s",
      rotulo: "Tempo de aviso",
    }),
    intervalo: P.numero(1.2, {
      grupo: "Ataque",
      min: 0.05,
      max: 60,
      unidade: "s",
      rotulo: "Entre ataques",
    }),
    aoMesmoTempo: P.inteiro(4, {
      grupo: "Ataque",
      min: 1,
      max: 500,
      rotulo: "Atacam ao mesmo tempo",
    }),
    placa: P.opcao("auto", ["auto", "nunca"], {
      grupo: "Desempenho",
      rotulo: "Contas na placa",
      dica: "«auto»: na placa gráfica quando há WebGPU, senão no processador.",
    }),
    animParado: P.animacao({
      grupo: "Animações",
      rotulo: "Parado",
      dica: "Vazio procura pelo nome (parado, idle...).",
    }),
    animAndar: P.animacao({ grupo: "Animações", rotulo: "Andar" }),
    animCorrer: P.animacao({ grupo: "Animações", rotulo: "Correr" }),
    animAtacar: P.animacao({ grupo: "Animações", rotulo: "Atacar" }),
    animLevar: P.animacao({ grupo: "Animações", rotulo: "Levar" }),
    animMorrer: P.animacao({ grupo: "Animações", rotulo: "Morrer" }),
    animSaltar: P.animacao({ grupo: "Animações", rotulo: "Saltar" }),
    mistura: P.numero(0.2, {
      grupo: "Animações",
      min: 0,
      max: 2,
      passo: 0.05,
      unidade: "s",
      rotulo: "Passar de uma para outra",
      dica: "0: muda de repente.",
    }),
    passada: P.numero(1.4, {
      grupo: "Animações",
      min: 0.1,
      max: 20,
      unidade: "m/s",
      rotulo: "Andar foi feito para",
      dica: "A velocidade a que a animação de andar não patina.",
    }),
    passadaCorrer: P.numero(3.6, {
      grupo: "Animações",
      min: 0.1,
      max: 40,
      unidade: "m/s",
      rotulo: "Correr foi feito para",
    }),
  };
  static sinais = ["nasceu", "levou", "morreu", "atacou", "saltou", "acabaram"];
  static recursos = (p) => [p.ficheiro, ...ficheirosDaTabela(p.materiais)].filter(Boolean);
  entrar() {
    super.entrar();
    this.arvore._porNoGrupo("_multidao", this);
  }
  sair() {
    this.arvore?._tirarDoGrupo("_multidao", this);
    super.sair();
  }

  construir() {
    const { render, recursos } = this.jogo;
    const n = Math.max(this.maximo, this.quantos);
    const gltf = this.ficheiro
      ? recursos.get(this.ficheiro)
      : capsulaGltf(render, this.raio, this.altura);
    const nomes = Object.keys(gltf.animacoes);
    this._clip = {};
    for (const g of GESTOS) {
      const quer = this[PROPS[g]];
      const q = nomes.includes(quer) ? quer : nomes.find((x) => PALAVRAS[g].test(x));
      if (q) this._clip[g] = q;
    }
    this._clip.andar ??= this._clip.correr;
    this._clip.correr ??= this._clip.andar;
    this.gravacao = new Gravacao(render, gltf, Object.values(this._clip).filter(Boolean));
    for (const g in this._clip)
      if (this._clip[g]) this._clip[g] = this.gravacao.clips[this._clip[g]];
    this.lugares = n;
    (this._materiais ??= new MateriaisDasCopias(this, {
      comCor: true,
      refazer: () => {
        if (!this.gravacao) return;
        this._criarNoGrupo(() => this._fazerCopias());
        if (this.editor) this.desenhar(0);
      },
    })).ler();
    this._fazerCopias();
    this.n = 0;
    this.vivos = 0;
    this.estado = new Uint8Array(n);
    this.vidas = new Float32Array(n);
    this._tam = new Float32Array(n);
    this._cores = new Float32Array(n * 3);
    this._vel = new Float32Array(n);
    this._espera = new Float32Array(n);
    this._golpe = new Float32Array(n);
    this._t = new Float32Array(n);
    this._gesto = new Uint8Array(n);
    this._emp = new Float32Array(n * 2);
    this._ve = new Float32Array(n * 3);
    this._novo = new Uint8Array(n);
    this._com = new Uint8Array(n);
    this._linha = new Float32Array(n);
    this._antes = new Float32Array(n);
    this._funde = new Float32Array(n);
    this._acordado = new Uint8Array(n);
    this._livres = [];
    this._cor = [0, 0, 0];
    this._rng = criarRng(this.semente);
    this._passos = 0;
    this._atacam = 0;
    this._fluxo = null;
    this._terrenos = null;
    this._presa = null;
    this._pensa = 0;
    this.enxame = new Enxame(n, this.raio * Math.max(...this.escalaBoneco));
    this.saltos = new SaltosDaMultidao(n, this._medidas());
    if (this.editor) {
      this._encher(this.mundo[1]);
      this.desenhar(0);
      return;
    }
    if (this.placa === "auto") {
      const e = this.enxame;
      calculo()
        .then((g) => g && e === this.enxame && e.ligar(g))
        .catch((e) => console.error(e));
    }
  }
  // muda os materiais sem mexer nos bonecos: cada um fica onde está
  _fazerCopias() {
    const { render } = this.jogo;
    const materiais = this._materiais.escolher;
    this._perto?.remover();
    this._longe?.remover();
    this._perto = this.sombra
      ? new Copias(render, this.gravacao, this.lugares, { sombra: true, materiais })
      : null;
    this._longe = new Copias(render, this.gravacao, this.lugares, { sombra: false, materiais });
  }
  desconstruir() {
    this._materiais?.largar();
    this.enxame?.remover();
    this.enxame = null;
    this._perto?.remover();
    this._longe?.remover();
    this._perto = this._longe = null;
    this.gravacao?.remover();
    this.gravacao = null;
  }
  /** As contas estão a ser feitas na placa gráfica? */
  get naPlaca() {
    return !!this.enxame?.naPlaca;
  }

  // ---------- nascer e morrer ----------
  _encher(y = null) {
    const [ax, az] = this.area;
    const m = this._m;
    const r = this._rng;
    for (let i = 0; i < this.quantos; i++)
      for (let voltas = 0; voltas < 12; voltas++) {
        const x = (r() - 0.5) * ax;
        const z = (r() - 0.5) * az;
        const p = [
          m[12] + m[0] * x + m[8] * z,
          m[13] + m[1] * x + m[9] * z,
          m[14] + m[2] * x + m[10] * z,
        ];
        if (this.juntar(p[0], y ?? p[1], p[2], { solto: y !== null }) >= 0) break;
      }
  }
  /** Junta um boneco. Devolve o número dele, ou -1 se não couber mais nenhum ou se ali não houver chão. */
  juntar(
    x,
    y,
    z,
    { vida = this.vida, velocidade = null, escala = null, cor = null, solto = false } = {},
  ) {
    if (!this.enxame) return -1;
    if (!solto) {
      y = this._chaoEm(x, y, z);
      if (y === null) return -1;
    }
    const i = this._livres.pop() ?? (this.n < this.lugares ? this.n++ : -1);
    const r = this._rng;
    const e = this.escalaBoneco;
    const v = this.velocidade;
    if (i < 0) return -1;
    const s = escala ?? e[0] + (e[1] - e[0]) * r();
    const g = r() * 6.283;
    this.estado[i] = VIVO;
    this.vidas[i] = vida;
    this._tam[i] = s;
    this._vel[i] = velocidade ?? v[0] + (v[1] - v[0]) * r();
    this._espera[i] = r() * this.intervalo * 0.5;
    this._golpe[i] = 0;
    this._gesto[i] = 0;
    this._t[i] = r() * 4;
    this._com[i] = NENHUMA;
    this._funde[i] = 0;
    this._emp[i * 2] = this._emp[i * 2 + 1] = 0;
    this._acordado[i] = this.acordam > 0 ? 0 : 1;
    if (cor) this._cores.set(corLinear(cor, this._cor), i * 3);
    else {
      const a = corLinear(this.cor1, [0, 0, 0]);
      const b = corLinear(this.cor2, [0, 0, 0]);
      const k = r();
      for (let c = 0; c < 3; c++) this._cores[i * 3 + c] = a[c] + (b[c] - a[c]) * k;
    }
    this.enxame.por(i, x, y, z, this.raio * s, g);
    this.enxame.mandar(i, 0, 0);
    this._ve[i * 3] = x;
    this._ve[i * 3 + 1] = y;
    this._ve[i * 3 + 2] = z;
    this.vivos++;
    this.emitir("nasceu", i);
    return i;
  }
  _nav() {
    for (const n of this.arvore._grupos.get("_navegacao") ?? [])
      if (n.cobre([this.mundo[0], this.mundo[1], this.mundo[2]])) return n;
    return null;
  }
  _chaoEm(x, y, z) {
    const nav = this._nav()?.nav;
    const f = this.jogo.fisica;
    if (nav?.pronta) {
      const s = nav.casaDe([x, y, z], {
        raio: this.raio,
        procura: this.raio * 2 + 0.5,
        alcance: 6,
      });
      return s < 0 ? null : nav.ponto(s)[1];
    }
    const t = this._terreno(x, z);
    if (t !== null) return t;
    const r = f?.d3 ? f.raio([x, y + 3, z], [0, -1, 0], 12, null, { fixos: true }) : null;
    return r ? y + 3 - r.distancia : y;
  }
  _terreno(x, z) {
    if (!this._terrenos) {
      this._terrenos = [];
      const ver = (n) => {
        if (n.alturaEm && n.dados) this._terrenos.push(n);
        n.filhos.forEach(ver);
      };
      ver(this.arvore.raiz);
    }
    for (const t of this._terrenos) {
      if (!t.arvore) {
        this._terrenos = null;
        return null;
      }
      const y = t.alturaEm(x, z);
      if (Number.isFinite(y)) return y;
    }
    return null;
  }
  /** Tira vida a um. { de, empurrao }. Devolve false se já não estava vivo. */
  levar(i, dano, { de = null, empurrao = 0, ponto = null } = {}) {
    if (this.estado[i] !== VIVO) return false;
    this.vidas[i] -= Math.max(0, dano);
    this._acordado[i] = 1;
    const onde = ponto ?? de?.mundo;
    if (empurrao > 0 && onde && !this.saltos.noAr[i]) {
      const p = this.ondeEsta(i);
      const x = p[0] - onde[0];
      const z = p[2] - onde[2];
      const l = Math.hypot(x, z) || 1;
      this._emp[i * 2] += (x / l) * empurrao;
      this._emp[i * 2 + 1] += (z / l) * empurrao;
    }
    this.emitir("levou", i, dano, de);
    if (this.vidas[i] > 0) {
      if (this._clip.levar && !this._golpe[i]) this._por(i, 4);
      return true;
    }
    this.estado[i] = MORTO;
    this.vivos--;
    this._por(i, 5);
    this._espera[i] = this.desaparece;
    if (this._golpe[i]) {
      this._golpe[i] = 0;
      this._atacam--;
    }
    this.emitir("morreu", i, de);
    if (!this.vivos) this.emitir("acabaram");
    return true;
  }
  _por(i, g) {
    this._gesto[i] = g;
    this._t[i] = 0;
    if (this._com[i] !== NENHUMA) this._com[i] = OUTRA;
  }
  _largar(i) {
    this.estado[i] = LIVRE;
    this.saltos.largar(i);
    this.enxame.mandar(i, -1, 0);
    this._livres.push(i);
  }
  /** Dano a todos os que estão nesta bola. Menos nas bordas. Devolve quantos levaram. */
  explodir(ponto, raio, dano, { empurrao = 8, de = null } = {}) {
    let n = 0;
    for (let i = 0; i < this.n; i++) {
      if (this.estado[i] !== VIVO) continue;
      const p = this.ondeEsta(i);
      const d = Math.hypot(p[0] - ponto[0], p[1] + this.altura * 0.4 - ponto[1], p[2] - ponto[2]);
      if (d < raio) {
        const k = 1 - (d / raio) * 0.6;
        this.levar(i, dano * k, { de, empurrao: empurrao * k, ponto });
        n++;
      }
    }
    return n;
  }
  /** Tira todos. */
  limpar() {
    for (let i = 0; i < this.n; i++) if (this.estado[i]) this._largar(i);
    this.vivos = 0;
    this._atacam = 0;
    this._golpe.fill(0);
    return this;
  }

  // ---------- perguntas ----------
  /** Onde está um deles, [x, y, z] nos pés. */
  ondeEsta(i) {
    const v = this._ve;
    const o = i * 3;
    return [v[o], v[o + 1], v[o + 2]];
  }
  /** O vivo mais perto de um ponto, ou -1. */
  maisPerto(ponto, ate = Infinity) {
    let m = -1;
    let d = ate * ate;
    const v = this._ve;
    for (let i = 0, o = 0; i < this.n; i++, o += 3)
      if (this.estado[i] === VIVO) {
        const q = (v[o] - ponto[0]) ** 2 + (v[o + 1] - ponto[1]) ** 2 + (v[o + 2] - ponto[2]) ** 2;
        if (q < d) {
          d = q;
          m = i;
        }
      }
    return m;
  }
  /** Os vivos a menos de «ate» metros. */
  aVolta(ponto, ate) {
    const l = [];
    const v = this._ve;
    for (let i = 0, o = 0; i < this.n; i++, o += 3)
      if (
        this.estado[i] === VIVO &&
        (v[o] - ponto[0]) ** 2 + (v[o + 1] - ponto[1]) ** 2 + (v[o + 2] - ponto[2]) ** 2 < ate * ate
      )
        l.push(i);
    return l;
  }
  /** O primeiro em que um raio acerta: { i, distancia, ponto } ou null. Para tiros e para a mira. Não sabe das paredes: compara com fisica.raio. */
  raioEm(origem, direcao, max = 100) {
    const l = Math.hypot(...direcao) || 1;
    const d = direcao.map((c) => c / l);
    const v = this._ve;
    const h = this.altura;
    let melhor = max;
    let quem = -1;
    for (let i = 0, o = 0; i < this.n; i++, o += 3) {
      if (this.estado[i] !== VIVO) continue;
      const s = this._tam[i];
      const r = this.raio * s * 1.1;
      const x = v[o] - origem[0];
      const z = v[o + 2] - origem[2];
      // um cilindro de pé: primeiro no plano, depois a altura
      const a = d[0] * d[0] + d[2] * d[2];
      const b = d[0] * x + d[2] * z;
      const c = x * x + z * z - r * r;
      let t = 0;
      let fim = max;
      if (a < 1e-9) {
        if (c > 0) continue;
      } else {
        const q = b * b - a * c;
        if (q < 0) continue;
        t = Math.max(0, (b - Math.sqrt(q)) / a);
        fim = (b + Math.sqrt(q)) / a;
      }
      const y = origem[1] - v[o + 1];
      const alto = h * s;
      if (Math.abs(d[1]) < 1e-9) {
        if (y < -0.1 || y > alto) continue;
      } else {
        const t1 = (-0.1 - y) / d[1];
        const t2 = (alto - y) / d[1];
        t = Math.max(t, Math.min(t1, t2));
        fim = Math.min(fim, Math.max(t1, t2));
      }
      if (t <= fim && t < melhor) {
        melhor = t;
        quem = i;
      }
    }
    return quem < 0
      ? null
      : { i: quem, distancia: melhor, ponto: origem.map((c, k) => c + d[k] * melhor) };
  }

  // ---------- cada passo ----------
  _escolherAlvo() {
    const g = this.arvore._grupos.get(this.alvo);
    const l = (
      g?.size ? [...g] : [...(this.arvore._grupos.get("_mexe") ?? [])].filter((n) => n._temJogador)
    ).filter((n) => n.arvore && !n.morto);
    if (l.length < 2) return (this._presa = l[0] ?? null);
    // com vários jogadores vão ao que está mais perto do meio deles
    let x = 0;
    let z = 0;
    let c = 0;
    for (let i = 0; i < this.n; i++)
      if (this.estado[i] === VIVO) {
        x += this._ve[i * 3];
        z += this._ve[i * 3 + 2];
        c++;
      }
    const d = (n) =>
      (n.mundo[0] - x / (c || 1)) ** 2 +
      (n.mundo[2] - z / (c || 1)) ** 2 -
      (n === this._presa ? 4 : 0);
    return (this._presa = l.sort((a, b) => d(a) - d(b))[0]);
  }
  _medidas() {
    return {
      salto: this.salto,
      gravidade: this.gravidade,
      velocidade: Math.max(0.1, ...this.velocidade),
    };
  }
  _caminhos(alvo) {
    const nav = this._nav()?.nav;
    if (!nav?.pronta) return;
    const s = nav.casaDe(alvo, { raio: this.raio, procura: 3, alcance: 4 });
    const f = this._fluxo;
    if (f && !f.pronto) {
      if (f.passo(2)) {
        this.enxame.porMapa({
          ...f,
          min: [nav.min[0], nav.min[2]],
          celula: nav.celula,
          nx: nav.nx,
          nz: nav.nz,
          degrau: Math.max(0.6, this.altura * 0.5),
        });
      }
      return;
    }
    if (s >= 0 && (!f || f.casa !== s || f.versao !== nav.versao)) {
      this.saltos.medidas = this._medidas();
      this._fluxo = nav.fluxo(s, {
        raio: this.raio,
        pode: this.salto > 0 ? (p) => this.saltos.conta(p) !== null : null,
      });
    }
  }
  // chegou a uma beira de onde se salta?
  _saltar(i, dt) {
    const passagem = this.saltos.passagemPara(i, this.enxame.mapa, this.enxame.pos, dt);
    if (!passagem || !this.saltos.comecar(i, passagem, this.ondeEsta(i))) return false;
    this.enxame.mandar(i, -1, 0);
    this._emp[i * 2] = this._emp[i * 2 + 1] = 0;
    this._gesto[i] = 0;
    if (this._clip.saltar) this._t[i] = 0;
    passagem.dados?.no?.emitir("usada", this._quem(i));
    this.emitir("saltou", i);
    return true;
  }
  _voar(i, dt) {
    const v = this.saltos.passo(i, dt);
    if (v)
      this.enxame.por(
        i,
        ...v.ate,
        this.raio * this._tam[i],
        v.virado,
        this.estado[i] === VIVO ? this._vel[i] : 0,
      );
  }
  atualizar(dt) {
    const e = this.enxame;
    if (!e || this.editor) return;
    // a física e a Navegacao só conhecem o mundo depois dos primeiros passos
    if (!this._cheia) {
      const nav = this._nav();
      if (++this._passos < 4 || (nav && !nav.pronta && this._passos < 1200)) return;
      this._cheia = true;
      this._encher();
    }
    if ((this._pensa -= dt) <= 0) {
      this._pensa = 0.2;
      this._escolherAlvo();
    }
    const a = this._presa;
    const vale = a?.arvore && !a.morto ? a : null;
    const corpo = vale ? (vale.agita?.() ?? { pe: vale.mundo, raio: 0.3, altura: 1.6 }) : null;
    const pe = corpo?.pe;
    if (pe) {
      e.alvo = pe;
      this._caminhos(pe);
    }
    e.temAlvo = !!pe;
    // quem ocupa lugar sem ser da multidão: os mais perto de alguém dela tanto faz, cabem oito
    e.corpos = [];
    for (const n of this.arvore._grupos.get("_mexe") ?? [])
      if (n.corpo && !n.morto && n.agita && e.corpos.length < MAX_CORPOS) {
        const m = n.agita();
        e.corpos.push([...m.pe, m.raio]);
      }
    const { estado, _espera: espera, _golpe: golpe, _emp: emp, _ve: ve } = this;
    const longe2 = this.acordam ** 2;
    const para = this.alcance * 0.75 + (corpo?.raio ?? 0);
    const trava = Math.exp(-5 * dt);
    const saltam = this.salto > 0 && e.mapa?.saltos?.size > 0;
    for (let i = 0; i < this.n; i++) {
      const s = estado[i];
      if (s === LIVRE) continue;
      if (this.saltos.noAr[i]) {
        this._voar(i, dt);
        if (s === MORTO) espera[i] -= dt;
        continue;
      }
      const o = i * 3;
      const k = i * 2;
      let ex = emp[k];
      let ez = emp[k + 1];
      if (ex || ez) {
        ex *= trava;
        ez *= trava;
        if (ex * ex + ez * ez < 0.01) ex = ez = 0;
        emp[k] = ex;
        emp[k + 1] = ez;
      }
      if (s === MORTO) {
        if ((espera[i] -= dt) <= 0) this._largar(i);
        else e.mandar(i, ex || ez ? 0 : -1, 0, ex, ez);
        continue;
      }
      espera[i] -= dt;
      let anda = 0;
      if (pe) {
        const x = pe[0] - ve[o];
        const z = pe[2] - ve[o + 2];
        const d2 = x * x + z * z;
        const chega = this.alcance + corpo.raio + this.raio * this._tam[i];
        if (!this._acordado[i] && d2 < longe2) this._acordado[i] = 1;
        if (this._acordado[i]) {
          anda = this._vel[i];
          const alto = Math.abs(pe[1] - ve[o + 1]) < this.altura;
          if (golpe[i] > 0) {
            anda = 0;
            if ((golpe[i] -= dt) <= 0) {
              golpe[i] = 0;
              this._atacam--;
              if (alto && d2 < (chega * 1.25) ** 2) {
                atingir(vale, this.dano, { de: this._quem(i), empurrao: this.empurrao });
                this.emitir("atacou", i, vale);
                if (!this.enxame) return;
              }
            }
          } else if (
            this.dano > 0 &&
            alto &&
            d2 < chega * chega &&
            espera[i] <= 0 &&
            this._atacam < this.aoMesmoTempo
          ) {
            this._atacam++;
            golpe[i] = Math.max(0.01, this.preparar);
            espera[i] = this.preparar + this.intervalo * (0.8 + Math.random() * 0.4);
            this._por(i, 3);
          }
        }
      }
      if (saltam && anda > 0 && !(ex || ez) && this._saltar(i, dt)) {
        if (!this.enxame) return;
        continue;
      }
      e.mandar(i, anda, para + this.raio * this._tam[i], ex, ez);
    }
    e.passo(dt, this.n);
  }
  // quem bateu, para o alvo saber de que lado veio
  _quem(i) {
    const m = this;
    return { mundo: this.ondeEsta(i), nome: this.nome, multidao: m, i };
  }

  desenhar(dt) {
    const e = this.enxame;
    if (!e || !this._longe) return;
    const { pos, vel } = e;
    const {
      estado,
      _ve: ve,
      _t: t,
      _gesto: gesto,
      _clip: C,
      _tam: tam,
      _cores: cores,
      gravacao: g,
      _com,
      _linha,
      _antes,
      _funde,
      mistura: misturam,
    } = this;
    const olhos = (this.jogo.render.vistas ?? [this.jogo.render]).map((v) => v.camara.pos);
    const varios = olhos.length > 1;
    const sombra2 = this.sombraAte ** 2;
    const ver2 = this.verAte > 0 ? this.verAte ** 2 : Infinity;
    // a placa responde 1 a 3 passos depois: adianta-se o que falta, e chega-se lá de mansinho
    const atraso = Math.min(4, e.passos - e.lidos) / 60;
    const k = dt > 0 ? 1 - Math.exp(-dt * 22) : 1;
    const semMapa = !e.mapa;
    const A = this._perto;
    const B = this._longe;
    A?.limpar();
    B.limpar();
    if (this.visivelNoMundo)
      for (let i = 0; i < this.n; i++) {
        const s = estado[i];
        if (s === LIVRE) continue;
        const o = i * 4;
        const q = i * 3;
        const voo = this.saltos.noAr[i] ? this.saltos.voos.get(i) : null;
        const anda = voo ? voo.rapidez : vel[o + 3];
        const w = Math.sqrt(vel[o] * vel[o] + vel[o + 1] * vel[o + 1]) || 1;
        const f = (anda * atraso) / w;
        const x = voo ? voo.onde[0] : pos[o] + vel[o] * f;
        const z = voo ? voo.onde[2] : pos[o + 2] + vel[o + 1] * f;
        const sx = x - ve[q];
        const sz = z - ve[q + 2];
        const salto = sx * sx + sz * sz > 9 ? 1 : k;
        ve[q] += sx * salto;
        ve[q + 2] += sz * salto;
        const y = voo
          ? voo.onde[1]
          : semMapa && !this.editor
            ? (this._terreno(ve[q], ve[q + 2]) ?? pos[o + 1])
            : pos[o + 1];
        ve[q + 1] += (y - ve[q + 1]) * salto;
        let clip;
        let ciclo = true;
        let passo = dt;
        let qual = 6;
        const com = _com[i];
        if (s === MORTO) {
          clip = C.morrer;
          ciclo = false;
        } else if (voo && voo.forca && C.saltar) {
          clip = C.saltar;
          ciclo = false;
          qual = NO_AR;
          passo *= clip.duracao / voo.tempo;
        } else {
          if (gesto[i] >= 3) {
            clip = gesto[i] === 3 ? C.atacar : C.levar;
            qual = gesto[i] + 1;
            ciclo = false;
            if (!clip || t[i] >= clip.duracao) {
              gesto[i] = 0;
              clip = null;
            }
          }
          if (!clip) {
            // quem já corre só abranda um pouco mais abaixo: ao pé da fronteira não anda a trocar
            ciclo = true;
            const corre =
              anda >
              ((this.passada + this.passadaCorrer) / 2) * (com === 3 ? 0.92 : com === 2 ? 1.08 : 1);
            if (anda < (com === 1 ? 0.35 : 0.25)) {
              clip = C.parado ?? C.andar;
              qual = 1;
            } else {
              clip = corre ? C.correr : C.andar;
              qual = corre ? 3 : 2;
              passo *= anda / (corre ? this.passadaCorrer : this.passada) / tam[i];
            }
          }
        }
        t[i] += passo;
        if (com !== qual) {
          // de andar para correr o pé continua onde ia
          if (com + qual === 5 && com > 1 && com < 4) {
            const de = com === 3 ? C.correr : C.andar;
            if (de && clip) t[i] = (t[i] / de.duracao) * clip.duracao;
          }
          // a meio de outra passagem fica com a pose que mais se via
          if (com !== NENHUMA && misturam > 0) {
            if (_funde[i] < 0.5) _antes[i] = _linha[i];
            _funde[i] = 1;
          }
          _com[i] = qual;
        }
        if (_funde[i] > 0) _funde[i] = Math.max(0, _funde[i] - dt / misturam);
        const c = varios ? olhoPerto(olhos, ve[q], ve[q + 1], ve[q + 2]) : olhos[0];
        const dx = ve[q] - c[0];
        const dy = ve[q + 1] - c[1];
        const dz = ve[q + 2] - c[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > ver2) continue;
        // sem animação de morrer, encolhe para dentro do chão
        const some =
          s === MORTO ? Math.min(1, this._espera[i] / Math.min(0.6, this.desaparece || 1)) : 1;
        const meio = (voo ? voo.virado : vel[o + 2]) / 2;
        this._cor[0] = cores[q];
        this._cor[1] = cores[q + 1];
        this._cor[2] = cores[q + 2];
        const linha = (_linha[i] = g.linha(clip, t[i], ciclo));
        const funde = _funde[i];
        (A && d2 < sombra2 ? A : B).por(
          ve[q],
          ve[q + 1],
          ve[q + 2],
          linha,
          Math.sin(meio),
          Math.cos(meio),
          tam[i] * Math.max(0.01, some),
          this._cor,
          0,
          _antes[i],
          funde * funde * (3 - 2 * funde),
        );
      }
    A?.pronto();
    B.pronto();
  }
  _mudarLeve(nome) {
    if (nome === "materiais" && this.gravacao) {
      this._materiais.trocar();
      return true;
    }
    return ![
      "ficheiro",
      "quantos",
      "maximo",
      "area",
      "semente",
      "escalaBoneco",
      "cor1",
      "cor2",
      "sombra",
      "raio",
      "altura",
      "placa",
      ...Object.values(PROPS),
    ].includes(nome);
  }
  /** O que o editor risca à volta: a área onde nascem. */
  riscos() {
    const m = this._m;
    const [a, b] = this.area.map((v) => v / 2);
    const q = [
      [-a, -b],
      [a, -b],
      [a, b],
      [-a, b],
    ].map(([x, z]) => [
      m[12] + m[0] * x + m[8] * z,
      m[13] + m[1] * x + m[9] * z + 0.03,
      m[14] + m[2] * x + m[10] * z,
    ]);
    return q.map((p, i) => [p, q[(i + 1) % 4], "#e0a13a"]);
  }
}

// sem modelo: uma cápsula com um nariz, para se ver para onde olha
function capsulaGltf(render, raio, altura) {
  const c = render.malha.capsula(raio, altura, 8);
  const nariz = render.malha.caixa(raio * 0.5, raio * 0.4, raio * 0.8);
  const geo = {
    posicao: Float32Array.from(c.posicao, (v, i) => (i % 3 === 1 ? v + altura / 2 : v)),
    normal: c.normal,
    uv: c.uv,
    indices: c.indices,
  };
  const n = {
    posicao: Float32Array.from(nariz.posicao, (v, i) => v + [0, altura * 0.8, raio][i % 3]),
    normal: nariz.normal,
    uv: nariz.uv,
    indices: nariz.indices,
  };
  const material = {
    corLinear: [1, 1, 1, 1],
    imagem: null,
    brilho: 0.2,
    emissivoLinear: [0, 0, 0],
    transparente: false,
    corte: 0,
    duplaFace: false,
  };
  return {
    ordem: [0],
    nos: [{ malha: 0, pele: -1, pai: -1, t: [0, 0, 0], r: [0, 0, 0, 1], s: [1, 1, 1] }],
    malhas: [
      [
        { geo, material },
        { geo: n, material },
      ],
    ],
    peles: [],
    animacoes: {},
  };
}

// um Projetil também acerta na multidão
Projetil.multidoes = (no, origem, direcao, max) => {
  let r = null;
  for (const m of no.arvore?._grupos.get("_multidao") ?? []) {
    const q = m.raioEm(origem, direcao, r?.distancia ?? max);
    if (q) r = { ...q, multidao: m };
  }
  return r;
};
