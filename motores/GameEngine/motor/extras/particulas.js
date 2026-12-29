// Partículas em 2D (sprites) e em 3D (cópias de uma malha, ou imagens viradas para a câmara; uma só chamada de desenho).
// A capacidade é fixa: quando enche, a mais antiga é reaproveitada.
import { cor as lerCor, corLinear } from "../core/mat.js";
import { POR_PARTICULA } from "../r3d/enxames.js";
import { VARIADAS, imagemDeParticula } from "./imagens-de-particulas.js";

const entre = (v) => (Array.isArray(v) ? v[0] + Math.random() * (v[1] - v[0]) : v);

class Base {
  constructor(max) {
    this.lista = Array.from({ length: max }, () => ({
      vida: 0,
      total: 1,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      g: 0,
      atrito: 0,
      t0: 0,
      t1: 0,
      cor: [1, 1, 1],
      ang: 0,
      vang: 0,
    }));
    this._proxima = 0;
    this.vivas = 0;
  }
  _nova() {
    const p = this.lista[this._proxima];
    this._proxima = (this._proxima + 1) % this.lista.length;
    return p;
  }
  _preencher(
    p,
    x,
    y,
    z,
    {
      vida = [0.3, 0.8],
      velocidade = [1, 4],
      gravidade = 0,
      atrito = 1.5,
      tamanho = [0.08, 0.18],
      fim = 0,
      cor = "#ffffff",
      direcao = null,
      abertura = Math.PI * 2,
    },
    d3,
  ) {
    p.vida = p.total = entre(vida);
    p.x = x;
    p.y = y;
    p.z = z;
    const v = entre(velocidade);
    if (d3) {
      // direção ao acaso numa esfera, ou num cone à volta de «direcao»
      let dx = Math.random() * 2 - 1;
      let dy = Math.random() * 2 - 1;
      let dz = Math.random() * 2 - 1;
      const l = Math.hypot(dx, dy, dz) || 1;
      dx /= l;
      dy /= l;
      dz /= l;
      if (direcao) {
        const k = Math.min(1, abertura / Math.PI);
        dx = direcao[0] + dx * k;
        dy = direcao[1] + dy * k;
        dz = direcao[2] + dz * k;
      }
      p.vx = dx * v;
      p.vy = dy * v;
      p.vz = dz * v;
    } else {
      const a =
        (direcao ? Math.atan2(direcao[1], direcao[0]) : 0) + (Math.random() - 0.5) * abertura;
      p.vx = Math.cos(a) * v;
      p.vy = Math.sin(a) * v;
      p.vz = 0;
    }
    p.g = gravidade;
    p.atrito = atrito;
    p.t0 = entre(tamanho);
    p.t1 = p.t0 * fim;
    const c =
      Array.isArray(cor) && typeof cor[0] === "string"
        ? cor[Math.floor(Math.random() * cor.length)]
        : cor;
    (d3 ? corLinear : lerCor)(c, p.cor);
    p.ang = Math.random() * 6.28;
    p.vang = (Math.random() - 0.5) * 10;
  }
  atualizar(dt) {
    let n = 0;
    for (const p of this.lista) {
      if (p.vida <= 0) continue;
      p.vida -= dt;
      const k = Math.exp(-p.atrito * dt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * dt;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.ang += p.vang * dt;
      if (p.vida > 0) n++;
    }
    this.vivas = n;
  }
}

/**
 * const faiscas = new Particulas2D(render, { max: 400 });
 * faiscas.emitir(x, y, 20, { cor: ["#ffd36b", "#ff7a3d"], velocidade: [2, 6], gravidade: -9, vida: [0.2, 0.6] });
 * em atualizar: faiscas.atualizar(dt)   em desenhar: faiscas.desenhar(camada)
 * direcao: [x, y] e abertura (radianos) fazem um jato. fim: tamanho no fim (0..n vezes o inicial).
 */
export class Particulas2D extends Base {
  constructor(desenho, { max = 500, semLuz = true } = {}) {
    super(max);
    this.desenho = desenho;
    this.semLuz = semLuz;
    this._opcoes = { cor: null, alfa: 1, camada: 0, semLuz };
  }
  emitir(x, y, quantas = 12, opcoes = {}) {
    for (let i = 0; i < quantas; i++) this._preencher(this._nova(), x, y, 0, opcoes, false);
  }
  desenhar(camada = 5) {
    const o = this._opcoes;
    const d = this.desenho;
    o.camada = camada;
    for (const p of this.lista) {
      if (p.vida <= 0) continue;
      const k = p.vida / p.total;
      const t = p.t1 + (p.t0 - p.t1) * k;
      o.cor = p.cor;
      o.alfa = Math.min(1, k * 2);
      d.sprite(d.disco, p.x, p.y, t * 2, t * 2, o);
    }
  }
}

// um material por desenho e por brilho, e um só cubo: recriar as partículas (mudar de nível) não gasta nada na placa
const materiais = new WeakMap();
const cubos = new WeakMap();
function cuboDe(desenho) {
  if (!cubos.has(desenho)) cubos.set(desenho, desenho.malha.caixa(1, 1, 1));
  return cubos.get(desenho);
}
function materialDe(desenho, emissivo) {
  let m = materiais.get(desenho);
  if (!m) materiais.set(desenho, (m = new Map()));
  if (!m.has(emissivo))
    m.set(emissivo, desenho.material({ brilho: 0, emissivo, particulas: true }));
  return m.get(emissivo);
}

/**
 * const po = new Particulas3D(render, { max: 300 });
 * po.emitir([x, y, z], 20, { cor: "#ffcc55", velocidade: [2, 5], gravidade: -9 });
 * em atualizar: po.atualizar(dt)   em desenhar: po.desenhar()
 * São cubos pequenos que encolhem; não fazem sombra. Com render.limpar() cria um novo.
 * Quando já não as quiseres: po.remover().
 */
export class Particulas3D extends Base {
  constructor(desenho, { max = 300, emissivo = 0.8, malha = null } = {}) {
    super(max);
    const m = malha ?? cuboDe(desenho);
    const material = materialDe(desenho, emissivo);
    for (const p of this.lista) {
      p.obj = desenho.criar(m, material, { sombra: false });
      p.obj.visivel = false;
    }
  }
  emitir([x, y, z], quantas = 12, opcoes = {}) {
    for (let i = 0; i < quantas; i++) {
      const p = this._nova();
      this._preencher(p, x, y, z, opcoes, true);
      p.pintar = true;
    }
  }
  desenhar() {
    for (const p of this.lista) {
      const o = p.obj;
      if (p.vida <= 0) {
        if (o.visivel) o.visivel = false;
        continue;
      }
      const t = p.t1 + (p.t0 - p.t1) * (p.vida / p.total);
      if (!o.visivel) o.visivel = true;
      if (p.pintar) {
        o.corLinear(p.cor[0], p.cor[1], p.cor[2]);
        p.pintar = false;
      }
      o.pos(p.x, p.y, p.z);
      o.rodar(p.ang, p.ang * 0.7, 0);
      o.escala(t);
    }
  }
  /** Tira as partículas da cena. */
  remover() {
    for (const p of this.lista) p.obj.remover();
  }
}

/**
 * Muitas partículas com imagem, feitas na placa gráfica: até um milhão. Não se ordenam (melhor com soma perto de 1, ou pequenas).
 * const chuva = new ParticulasPlaca(render, { max: 200000, imagem: "risco", bate: "morre" }); chuva.jeito({ vida: [1, 2], velocidade: [8, 10], ... });
 * em atualizar: chuva.emitir([x, y, z], 3000); chuva.atualizar(dt);     no fim: chuva.remover()
 * bate: "nao", "salta", "para" ou "morre", ao tocar no que a câmara vê. Precisa de qualidade «normal» ou melhor.
 */
export class ParticulasPlaca {
  constructor(
    render,
    {
      max = 100000,
      imagem = "brilho",
      colunas = null,
      linhas = null,
      virada = "camara",
      estica = 0,
      suave = 0.3,
      luz = 0,
      base = false,
      bate = "nao",
      salta = 0.3,
    } = {},
  ) {
    const f =
      typeof imagem === "string" ? imagemDeParticula(imagem) : { imagem, colunas: 1, linhas: 1 };
    this.render = render;
    this.variada = typeof imagem === "string" && VARIADAS.has(imagem);
    this.max = Math.max(1, Math.min(1048576, Math.round(max)));
    this.e = render.enxames.juntarNaPlaca({
      max: this.max,
      textura: f.imagem.t !== undefined ? f.imagem : render._texturaDe(f.imagem),
      colunas: colunas ?? f.colunas,
      linhas: linhas ?? f.linhas,
      virada,
      estica,
      base,
      suave,
      luz,
      bate,
      salta,
      visivel: true,
    });
    this.jeito({});
  }
  /** Como são e como andam. As opções das ParticulasImagem, mais forma ("disco", "anel", "esfera", "caixa"), raio, caixa, eixos e segue. */
  jeito({
    vida = [0.5, 1.2],
    velocidade = [1, 2.5],
    gravidade = 0,
    atrito = 1.5,
    tamanho = [0.05, 0.1],
    fim = 1,
    cor = "#ffffff",
    corFim = null,
    direcao = null,
    abertura = Math.PI * 2,
    opacidade = 1,
    aparece = 0.1,
    desaparece = 0.4,
    soma = 0,
    brilho = 1,
    roda = [0, 0],
    direita = false,
    vento = [0, 0, 0],
    turbulencia = 0,
    animacao = null,
    ritmo = 12,
    forma = "disco",
    raio = 0.2,
    caixa = [1, 1, 1],
    eixos = [1, 0, 0, 0, 1, 0, 0, 0, 1],
    segue = false,
  }) {
    const par = (v) => (Array.isArray(v) ? v : [v, v]);
    const c = par(cor);
    this.e.p = {
      vida: par(vida),
      velocidade: par(velocidade),
      gravidade,
      atrito,
      tamanho: par(tamanho),
      fim,
      cor1: [...corLinear(c[0])],
      cor2: [...corLinear(c[1])],
      corFim: corFim ? [...corLinear(corFim)] : null,
      direcao,
      abertura,
      opacidade,
      aparece,
      desaparece,
      soma,
      brilho,
      roda: par(roda),
      direita,
      vento,
      turbulencia,
      animacao: animacao ?? (this.variada ? "acaso" : "vida"),
      ritmo,
      forma,
      raio,
      caixa,
      eixos,
      segue,
    };
    return this;
  }
  emitir(onde, quantas = 1000) {
    this.render.enxames.nascer(this.e, onde, quantas);
    return this;
  }
  /** Faz de conta que já nasciam há um bocado. */
  encher(onde, porSegundo) {
    const t = this.e.p.vida[1];
    const passos = Math.min(60, Math.ceil(t / 0.05));
    this.e.encher = { onde, passos, dt: t / passos, porPasso: (porSegundo * t) / passos };
    return this;
  }
  atualizar(dt) {
    this.e.dt += dt;
  }
  empurrar(x, y, z) {
    const a = this.e.anda;
    a[0] += x;
    a[1] += y;
    a[2] += z;
  }
  desenhar() {}
  /** As que cabem: quantas estão vivas só a placa sabe. */
  get vivas() {
    return this.max;
  }
  set visivel(v) {
    this.e.visivel = v;
  }
  remover() {
    this.render.enxames.tirar(this.e);
  }
}

/**
 * Partículas com imagem, sempre viradas para a câmara: fumo, chamas, neve, folhas, faíscas compridas.
 * const fumo = new ParticulasImagem(render, { max: 300, imagem: "fumo", luz: 1 });
 * fumo.emitir([x, y, z], 3, { tamanho: [0.5, 0.9], fim: 2.5, vida: [1, 2], cor: "#cccccc", opacidade: 0.6 });
 * em atualizar: fumo.atualizar(dt)   em desenhar: fumo.desenhar()   no fim: fumo.remover()
 * imagem: um nome de IMAGENS, ou uma imagem tua com { colunas, linhas } se for uma folha com várias.
 * Além das opções das outras: corFim, opacidade, aparece e desaparece (frações da vida), soma (0 tapa, 1 só junta luz) e somaFim,
 * brilho, roda ([de, a] graus por segundo), direita (nasce sem estar rodada), vento [x, y, z], turbulencia, animacao ("vida", "repete", "parada", "acaso") e ritmo (imagens por segundo).
 */
export class ParticulasImagem extends Base {
  constructor(
    render,
    {
      max = 300,
      imagem = "brilho",
      colunas = null,
      linhas = null,
      virada = "camara",
      estica = 0,
      suave = 0.3,
      luz = 0,
      base = false,
      ordenar = true,
    } = {},
  ) {
    super(max);
    const f =
      typeof imagem === "string" ? imagemDeParticula(imagem) : { imagem, colunas: 1, linhas: 1 };
    this.render = render;
    this.tempo = 0;
    this.quadros = (colunas ?? f.colunas) * (linhas ?? f.linhas);
    this.variada = typeof imagem === "string" && VARIADAS.has(imagem);
    for (const p of this.lista) {
      p.corFim = [1, 1, 1];
      p.o = null;
      p.q = 0;
      p.a = 0;
    }
    this.e = render.enxames.juntar({
      dados: new Float32Array(max * POR_PARTICULA),
      n: 0,
      textura: f.imagem.t !== undefined ? f.imagem : render._texturaDe(f.imagem),
      colunas: colunas ?? f.colunas,
      linhas: linhas ?? f.linhas,
      virada,
      estica,
      base,
      suave,
      luz,
      ordenar,
      visivel: true,
      min: [0, 0, 0],
      max: [0, 0, 0],
    });
  }
  emitir([x, y, z], quantas = 12, o = {}) {
    for (let i = 0; i < quantas; i++) {
      const p = this._nova();
      this._preencher(p, x, y, z, { fim: 1, ...o }, true);
      if (o.corFim) corLinear(o.corFim, p.corFim);
      else {
        p.corFim[0] = p.cor[0];
        p.corFim[1] = p.cor[1];
        p.corFim[2] = p.cor[2];
      }
      p.o = o;
      p.a = o.opacidade ?? 1;
      p.q = Math.floor(Math.random() * this.quadros);
      if (o.direita) p.ang = 0;
      p.vang = o.roda ? (entre(o.roda) * Math.PI) / 180 : 0;
    }
  }
  atualizar(dt) {
    let n = 0;
    this.tempo += dt;
    for (const p of this.lista) {
      if (p.vida <= 0) continue;
      p.vida -= dt;
      if (p.vida <= 0) continue;
      n++;
      const o = p.o;
      const k = Math.exp(-p.atrito * dt);
      const w = o.vento;
      const tu = o.turbulencia ?? 0;
      let wx = w ? w[0] : 0;
      let wy = w ? w[1] : 0;
      let wz = w ? w[2] : 0;
      if (tu > 0) {
        // redemoinhos lentos: quem está perto vai para o mesmo lado
        const t = this.tempo * 0.7;
        const a = p.x * 0.9;
        const b = p.y * 0.9;
        const c = p.z * 0.9;
        wx += tu * (Math.sin(b * 1.3 + t) + Math.sin(c * 2.1 - t * 1.7) * 0.6);
        wy += tu * 0.6 * (Math.sin(a * 1.7 - t * 1.3) + Math.sin(c * 1.1 + t) * 0.6);
        wz += tu * (Math.cos(b * 1.5 - t * 1.1) + Math.sin(a * 2.3 + t * 1.9) * 0.6);
      }
      p.vx = wx + (p.vx - wx) * k;
      p.vy = wy + (p.vy - wy) * k + p.g * dt;
      p.vz = wz + (p.vz - wz) * k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.ang += p.vang * dt;
    }
    this.vivas = n;
  }
  /** Leva as que já nasceram com o emissor. */
  empurrar(dx, dy, dz) {
    for (const p of this.lista)
      if (p.vida > 0) {
        p.x += dx;
        p.y += dy;
        p.z += dz;
      }
  }
  desenhar() {
    const { dados, min, max } = this.e;
    const Q = this.quadros;
    let i = 0;
    let mx = 0;
    min.fill(Infinity);
    max.fill(-Infinity);
    for (const p of this.lista) {
      if (p.vida <= 0) continue;
      const o = p.o;
      const k = 1 - p.vida / p.total;
      const t = p.t0 + (p.t1 - p.t0) * (1 - (1 - k) * (1 - k));
      const ap = o.aparece ?? 0.1;
      const de = o.desaparece ?? 0.4;
      const b = o.brilho ?? 1;
      const a = p.a * (ap > 0 && k < ap ? k / ap : 1) * (de > 0 && k > 1 - de ? (1 - k) / de : 1);
      dados[i] = p.x;
      dados[i + 1] = p.y;
      dados[i + 2] = p.z;
      dados[i + 3] = t;
      dados[i + 4] = (p.cor[0] + (p.corFim[0] - p.cor[0]) * k) * b;
      dados[i + 5] = (p.cor[1] + (p.corFim[1] - p.cor[1]) * k) * b;
      dados[i + 6] = (p.cor[2] + (p.corFim[2] - p.cor[2]) * k) * b;
      dados[i + 7] = a;
      dados[i + 8] = p.vx;
      dados[i + 9] = p.vy;
      dados[i + 10] = p.vz;
      dados[i + 11] = p.ang;
      let q = 0;
      if (Q > 1) {
        const modo = o.animacao ?? (this.variada ? "acaso" : "vida");
        q =
          modo === "acaso"
            ? p.q
            : modo === "vida"
              ? k * (Q - 1)
              : modo === "repete"
                ? (p.q + (p.total - p.vida) * (o.ritmo ?? 12)) % Q
                : 0;
      }
      const q0 = Math.floor(q);
      dados[i + 12] = q0;
      dados[i + 13] = o.animacao === "repete" ? (q0 + 1) % Q : Math.min(q0 + 1, Q - 1);
      dados[i + 14] = q - q0;
      const s = o.soma ?? 0;
      dados[i + 15] = s + ((o.somaFim ?? s) - s) * k;
      if (p.x < min[0]) min[0] = p.x;
      if (p.y < min[1]) min[1] = p.y;
      if (p.z < min[2]) min[2] = p.z;
      if (p.x > max[0]) max[0] = p.x;
      if (p.y > max[1]) max[1] = p.y;
      if (p.z > max[2]) max[2] = p.z;
      const l = t + (this.e.estica > 0 ? Math.hypot(p.vx, p.vy, p.vz) * this.e.estica : 0);
      if (l > mx) mx = l;
      i += POR_PARTICULA;
    }
    for (let e = 0; e < 3; e++) {
      min[e] -= mx;
      max[e] += mx;
    }
    this.e.n = i / POR_PARTICULA;
  }
  set visivel(v) {
    this.e.visivel = v;
  }
  remover() {
    this.render.enxames.tirar(this.e);
  }
}
