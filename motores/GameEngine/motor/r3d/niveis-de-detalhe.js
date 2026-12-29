// Objetos com níveis de detalhe: de longe desenham-se com menos triângulos.
import { Objeto, raioDe, caixaDe } from "./objeto.js";

/**
 * Um objeto com níveis de detalhe (LOD): muda de malha conforme a distância à câmara.
 * Usa-se como um Objeto normal (pos, rodar, seguir, cor, visivel). Ver Desenho3D.lod().
 */
export class ObjetoLOD extends Objeto {
  constructor(desenho, niveis) {
    super(desenho, niveis[0].lote);
    this._niveis = niveis; // [{ lote, ate }], do mais detalhado para o mais simples
    this._querVisivel = true;
    /** Nível em uso (0 = o mais detalhado), ou -1 quando está longe de mais para ser desenhado. */
    this.nivel = 0;
    this.peloTamanho = false; // os «ate» crescem com a escala da cópia
    this._rever = -1; // antes de a câmara andar até aqui, o nível não pode mudar
    this._virado = false; // está nos grupos das peças espelhadas
    /** De onde se mede a distância, se não for do sítio do objeto: [x, y, z]. */
    this.ancora = null;
  }

  // uma escala negativa (ou o fim dela) passa todos os níveis para os grupos do outro lado do espelho
  _virar() {
    const e = this.e;
    const outro = e[0] * e[1] * e[2] < 0;
    if (outro === this._virado || !this.vivo) return;
    this._virado = outro;
    const d = this.desenho;
    const vira = (l) => l && d._outroLado(l);
    const par = (p) => p && { fixo: vira(p.fixo), troca: vira(p.troca) };
    this._sairDosGrupos();
    d._usar(this, -1);
    const k = Math.max(
      0,
      this._niveis.findIndex((n) => n.lote === this._lote),
    );
    const feitos = new Map();
    const oMesmo = (p) => feitos.get(p) ?? feitos.set(p, par(p)).get(p);
    this._niveis = this._niveis.map((n) => ({
      ...n,
      lote: vira(n.lote),
      ...(n.sombra !== undefined && { camara: oMesmo(n.camara), sombra: oMesmo(n.sombra) }),
    }));
    this._lote = this._niveis[k].lote;
    d._usar(this, 1);
    this._voltarAosGrupos();
    d._sombraLongeVelha = true;
  }
  _sairDosGrupos() {
    this._dentro = this._i >= 0;
    if (this._dentro) this._lote.tirar(this);
  }
  _voltarAosGrupos() {
    if (this._dentro) this._lote.juntar(this);
  }

  _escrever() {
    this._rever = -1;
    this._virar();
    return super._escrever();
  }

  get visivel() {
    return this._querVisivel;
  }
  set visivel(v) {
    if (!this.vivo || v === this._querVisivel) return;
    this._querVisivel = v;
    if (this._i >= 0) this._lote.tirar(this);
    else if (v && this.nivel >= 0) this._lote.juntar(this);
  }

  // está toda fora do que a câmara vê? (esfera à volta da origem do objeto, com folga)
  _fora(planos) {
    const t = this.t;
    const e = this.e;
    const raio =
      raioDe(this._niveis[0].lote.malha) *
        Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2])) *
        1.05 +
      0.5;
    for (let i = 0; i < 24; i += 4)
      if (planos[i] * t[0] + planos[i + 1] * t[1] + planos[i + 2] * t[2] + planos[i + 3] < -raio)
        return true;
    return false;
  }

  // distância à caixa do objeto (0 lá dentro) em vez de à origem: conta para o que é alto ou comprido
  _ateCaixa(x, y, z) {
    const t = this.t;
    const e = this.e;
    const malha = this._niveis[0].lote.malha;
    const dx = x - t[0];
    const dy = y - t[1];
    const dz = z - t[2];
    // nas malhas pequenas a diferença não se vê e poupam-se contas
    if (raioDe(malha) * Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2])) < 1)
      return Math.hypot(dx, dy, dz);
    const qx = -t[4];
    const qy = -t[5];
    const qz = -t[6];
    const w = t[7];
    const c = caixaDe(malha);
    const ux = 2 * (qy * dz - qz * dy);
    const uy = 2 * (qz * dx - qx * dz);
    const uz = 2 * (qx * dy - qy * dx);
    const lx = dx + w * ux + qy * uz - qz * uy;
    const ly = dy + w * uy + qz * ux - qx * uz;
    const lz = dz + w * uz + qx * uy - qy * ux;
    const fora = (l, a, b) => {
      const p = Math.min(a, b);
      const q = Math.max(a, b);
      return l < p ? p - l : l > q ? l - q : 0;
    };
    return Math.hypot(
      fora(lx, c[0] * e[0], c[3] * e[0]),
      fora(ly, c[1] * e[1], c[4] * e[1]),
      fora(lz, c[2] * e[2], c[5] * e[2]),
    );
  }

  _tamanho() {
    const e = this.e;
    return this.peloTamanho ? Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2]), 1e-3) : 1;
  }

  // o nível que a distância pede
  _nivelPara(x, y, z, distancia, pelaCaixa) {
    distancia *= this._tamanho();
    const de = this.ancora ?? this.t;
    const d =
      (pelaCaixa && !this.ancora
        ? this._ateCaixa(x, y, z)
        : Math.hypot(de[0] - x, de[1] - y, de[2] - z)) / distancia;
    const niveis = this._niveis;
    // só volta a um nível mais detalhado 10% antes da fronteira: assim não pisca em cima dela
    const atual = this.nivel < 0 ? niveis.length : this.nivel;
    let n = 0;
    while (n < niveis.length && d > niveis[n].ate * (n < atual ? 0.9 : 1)) n++;
    // a fronteira mais próxima diz quanto a câmara tem de andar para valer a pena voltar a perguntar
    let folga = Infinity;
    for (let i = 0; i < niveis.length; i++) {
      const l = niveis[i].ate;
      folga = Math.min(folga, Math.abs(d - l), Math.abs(d - l * 0.9));
    }
    this._folga = folga * distancia;
    return n === niveis.length ? -1 : n;
  }

  _escolher(x, y, z, distancia = 1, pelaCaixa = false) {
    const niveis = this._niveis;
    const n = this._nivelPara(x, y, z, distancia, pelaCaixa);
    if (n === this.nivel) return;
    this.nivel = n;
    if (!this._querVisivel) {
      if (n >= 0) this._lote = niveis[n].lote;
      return;
    }
    if (this._i >= 0) this._lote.tirar(this);
    if (n < 0) return;
    this._lote = niveis[n].lote;
    this._lote.juntar(this);
  }

  remover() {
    if (!this.vivo) return;
    super.remover();
    this.desenho._lods.delete(this);
    this.desenho._lodsVelhos = true;
  }
}

// o lugar de um objeto num grupo de cópias; t[3] diz quanto dele se vê enquanto troca (1 = todo)
class Fatia {
  constructor(dono) {
    this.dono = dono;
    this.t = new Float32Array(8);
    this.e = dono.e;
    this._i = -1;
    this._lote = null;
    this._ossos = null;
  }
  por(lote, quanto) {
    if (this._lote !== lote) {
      if (this._i >= 0) this._lote.tirar(this);
      this._lote = lote;
      if (lote) {
        this.t.set(this.dono.t);
        this.t[3] = quanto;
        lote.juntar(this);
      }
    } else if (lote && this.t[3] !== quanto) {
      this.t[3] = quanto;
      lote.escrever(this);
    }
  }
  copiar() {
    if (this._i < 0) return;
    const quanto = this.t[3];
    this.t.set(this.dono.t);
    this.t[3] = quanto;
    this._lote.escrever(this);
  }
}

// o que se desenha de um objeto numa passagem (câmara ou sombra), com a troca suave entre dois níveis
class Presenca {
  constructor(dono) {
    this.dono = dono;
    this.nova = new Fatia(dono);
    this.velha = new Fatia(dono);
    this.par = null; // { fixo, troca } do nível em uso
    this.k = 1; // 0 a 1 durante a troca
  }
  mudar(par, suave) {
    const antes = this.par;
    this.par = par;
    if (suave && (!antes || antes.troca) && (!par || par.troca)) {
      this.k = 1e-4;
      this.velha.por(antes ? antes.troca : null, -this.k);
      this.nova.por(par ? par.troca : null, this.k);
      return true;
    }
    this.k = 1;
    this.velha.por(null, 0);
    this.nova.por(par ? par.fixo : null, 1);
    return false;
  }
  /** Devolve true quando a troca acaba. */
  avancar(passo) {
    if (this.k >= 1) return true;
    this.k += passo;
    if (this.k >= 1) {
      this.mudar(this.par, false);
      return true;
    }
    if (this.nova._lote) this.nova.por(this.nova._lote, this.k);
    if (this.velha._lote) this.velha.por(this.velha._lote, -this.k);
    return false;
  }
  copiar() {
    this.nova.copiar();
    this.velha.copiar();
  }
}

/**
 * LOD com troca suave (render.lodSuave): o nível novo aparece por cima do antigo aos poucos. A câmara só desenha o que vê
 * e a sombra tem o seu próprio nível, que não muda quando a câmara roda.
 */
export class ObjetoLODSuave extends ObjetoLOD {
  constructor(desenho, niveis) {
    super(desenho, niveis); // [{ lote, ate, camara: { fixo, troca } | null, sombra: { fixo, troca } | null, imagem }]
    /** Segundos que demora a trocar de nível, ou null para usar o render.lodSuave. */
    this.segundos = null;
    this._camara = new Presenca(this);
    this._sombra = new Presenca(this);
    this.nivel = -2; // ainda por escolher
    this._medidas = null; // raio e caixa no mundo, refeitos quando o objeto muda
    this._naVista = false;
    this._k = -1; // o seu lugar na lista compacta do desenho
  }

  get visivel() {
    return this._querVisivel;
  }
  set visivel(v) {
    if (!this.vivo || v === this._querVisivel) return;
    this._querVisivel = v;
    this.desenho._lodsMudados.add(this);
    this.desenho._sombraLongeVelha = true;
    if (!v) {
      this._camara.mudar(null, false);
      this._sombra.mudar(null, false);
      this._naVista = false;
    }
  }

  // o próximo fotograma volta a escolher o nível, sem o fazer aparecer aos poucos
  _sairDosGrupos() {
    this._camara.mudar(null, false);
    this._sombra.mudar(null, false);
    this._naVista = this._naLuz = false;
  }
  _voltarAosGrupos() {}

  _escrever() {
    this._medidas = null;
    if (this._camara) this._virar();
    this.desenho._lodsMudados.add(this);
    this._camara?.copiar();
    this._sombra?.copiar();
    return this;
  }

  // corre para todos os objetos a cada fotograma: as contas pesadas ficam guardadas
  _medir() {
    const e = this.e;
    const t = this.t;
    const malha = this._niveis[0].lote.malha;
    const m = Math.max(Math.abs(e[0]), Math.abs(e[1]), Math.abs(e[2]));
    const r = raioDe(malha) * m;
    const c = caixaDe(malha);
    const q = [t[4], t[5], t[6], t[7]];
    const [x, y, z, w] = q;
    // os três eixos do objeto no mundo, e a caixa centrada neles
    const ex = [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)];
    const ey = [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)];
    const ez = [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)];
    const meio = [0, 1, 2].map((i) => ((c[i] + c[i + 3]) / 2) * e[i]);
    const lado = [0, 1, 2].map((i) => Math.abs(((c[i + 3] - c[i]) / 2) * e[i]));
    return (this._medidas = Float64Array.of(
      r * 1.05 + 0.5,
      r < 1 ? 0 : 1,
      ...ex,
      ...ey,
      ...ez,
      ...lado,
      ...[0, 1, 2].map((i) => t[i] + ex[i] * meio[0] + ey[i] * meio[1] + ez[i] * meio[2]),
    ));
  }

  // c: { x, y, z, distancia, pelaCaixa, suave, minimo, luz, trocar }; vista = a câmara vê-o neste fotograma
  // devolve quantos metros a câmara tem de andar para a resposta poder ser outra (0 = pergunta já no próximo)
  _escolherSuave(c, vista) {
    if (!this._querVisivel) return 0;
    const cam = this._camara;
    const som = this._sombra;
    const niveis = this._niveis;
    if (this.nivel === -2) this.nivel = niveis.length - 1;
    const m = this._medidas || this._medir();
    const t = this.t;
    const px = t[0];
    const py = t[1];
    const pz = t[2];
    const raio = -m[0];
    const L = c.luz;
    let dentro = true;
    if (L)
      for (let i = 0; i < 24; i += 4)
        if (L[i] * px + L[i + 1] * py + L[i + 2] * pz + L[i + 3] < raio) {
          dentro = false;
          break;
        }
    let d2;
    if (c.pelaCaixa && m[1] && !this.ancora) {
      const dx = c.x - m[14];
      const dy = c.y - m[15];
      const dz = c.z - m[16];
      const a = Math.abs(dx * m[2] + dy * m[3] + dz * m[4]) - m[11];
      const b = Math.abs(dx * m[5] + dy * m[6] + dz * m[7]) - m[12];
      const g = Math.abs(dx * m[8] + dy * m[9] + dz * m[10]) - m[13];
      d2 = (a > 0 ? a * a : 0) + (b > 0 ? b * b : 0) + (g > 0 ? g * g : 0);
    } else {
      const de = this.ancora ?? t;
      const dx = c.x - de[0];
      const dy = c.y - de[1];
      const dz = c.z - de[2];
      d2 = dx * dx + dy * dy + dz * dz;
    }
    // o mesmo que _nivelPara, sem raízes quadradas
    const atual = this.nivel < 0 ? niveis.length : this.nivel;
    const distancia = this.peloTamanho ? c.distancia * this._tamanho() : c.distancia;
    let n = 0;
    for (; n < niveis.length; n++) {
      const l = niveis[n].ate * distancia * (n < atual ? 0.9 : 1);
      if (d2 <= l * l) break;
    }
    if (n === niveis.length) n = -1;
    const suave = c.suave && (this.segundos ?? this.desenho.lodSuave) > 0;
    // uma troca de cada vez: a seguinte espera que esta acabe
    if (suave && n !== this.nivel && (cam.k < 1 || som.k < 1)) n = this.nivel;
    this.nivel = n;
    const par = vista ? this._parDaCamara(n, c.semImagens) : null;
    if (par !== cam.par && cam.mudar(par, suave && vista && this._naVista)) c.trocar.add(cam);
    this._naVista = vista;
    // a sombra pode trocar mais cedo para malhas simples: numa silhueta no chão o detalhe não se vê
    let ns = n;
    if (c.alcanceSombra !== 1 && n >= 0) {
      const antes = this._nivelSombra ?? niveis.length;
      for (ns = 0; ns < niveis.length - 1; ns++) {
        const l = niveis[ns].ate * distancia * c.alcanceSombra * (ns < antes ? 0.9 : 1);
        if (d2 <= l * l) break;
      }
      ns = suave && som.k < 1 && antes < niveis.length ? antes : Math.max(ns, n);
      this._nivelSombra = ns;
    }
    const s = n < 0 ? -1 : Math.max(ns, Math.min(c.minimo, niveis.length - 1));
    const luz = s >= 0 && dentro;
    const ps = luz ? niveis[s].sombra : null;
    if (ps !== som.par && som.mudar(ps, suave && this._naLuz)) c.trocar.add(som);
    this._naLuz = luz || n < 0;
    if (cam.k < 1 || som.k < 1 || !vista) return 0;
    const d = Math.sqrt(d2);
    let folga = Infinity;
    for (let i = 0; i < niveis.length; i++) {
      const l = niveis[i].ate * distancia;
      const q = l * c.alcanceSombra;
      folga = Math.min(folga, Math.abs(d - l), Math.abs(d - l * 0.9));
      if (q !== l) folga = Math.min(folga, Math.abs(d - q), Math.abs(d - q * 0.9));
    }
    return folga;
  }

  // o que a câmara desenha neste nível. Sem imagens (arame, liso, exportar): a última malha antes delas
  _parDaCamara(nivel, semImagens) {
    const niveis = this._niveis;
    if (nivel < 0) return null;
    if (!semImagens) return niveis[nivel].camara;
    let n = nivel;
    while (n > 0 && (!niveis[n].camara || niveis[n].imagem)) n--;
    return niveis[n].imagem ? null : niveis[n].camara;
  }

  // põe-no no grupo do seu nível mesmo fora da vista (para exportar a cena)
  _tudo() {
    if (this._querVisivel && this.nivel >= 0)
      this._camara.mudar(this._parDaCamara(this.nivel, true), false);
  }
}
