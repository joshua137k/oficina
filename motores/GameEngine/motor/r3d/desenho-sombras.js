// As sombras do sol (perto e longe) e dos focos.
import { DesenhoCena } from "./desenho-cena.js";
import { olharPara, ortografica, perspetiva, multiplicar, GRAUS } from "../core/mat.js";
import { Lote } from "./desenho-lote.js";
import { MAX_LUZES, MAX_FOCOS_SOMBRA } from "./shaders.js";
import { UNIDADE_SOL_LONGE } from "./desenho-partilhado.js";

/** O que o Desenho3D sabe de sombras. */
export class DesenhoSombras extends DesenhoCena {
  /** O lado do quadrado que o mapa de sombras do sol cobre, em metros. Os níveis baixos cobrem menos. */
  _areaDoSol() {
    return this.sol.area * (this._opcoesNivel().areaSombra ?? 1);
  }

  _sombraSol() {
    const s = this.sol;
    const centro = s.centro ?? this.camara.alvo;
    const area = this._areaDoSol();
    const l = Math.hypot(...s.direcao) || 1;
    const para = [-s.direcao[0] / l, -s.direcao[1] / l, -s.direcao[2] / l];
    const v = olharPara(this._vistaSol, para, [0, 0, 0]);
    // o centro no espaço da luz, preso à grelha de texels para a sombra não tremer
    const texel = area / this._mapaSol.tam;
    const x =
      Math.round((v[0] * centro[0] + v[4] * centro[1] + v[8] * centro[2] + v[12]) / texel) * texel;
    const y =
      Math.round((v[1] * centro[0] + v[5] * centro[1] + v[9] * centro[2] + v[13]) / texel) * texel;
    const z = v[2] * centro[0] + v[6] * centro[1] + v[10] * centro[2] + v[14];
    ortografica(
      this._projSol,
      x - area / 2,
      x + area / 2,
      y - area / 2,
      y + area / 2,
      -z - area * 1.5,
      -z + area * 1.5,
    );
    multiplicar(this._vpSol, this._projSol, v);
    return para;
  }

  // o mapa de longe cobre a paisagem e só se refaz quando o sol se mexe, a grelha anda ou a cena muda
  _prepararLonge() {
    const s = this.sol;
    const area = s?.longe || 0;
    if (!area || !s.sombra || !(s.intensidade > 0) || this._nivel === "baixa") {
      this._longeLigado = false;
      return false;
    }
    const d = s.direcao;
    const l = Math.hypot(...d) || 1;
    const c = s.centroLonge ?? s.centro ?? this.camara.alvo;
    const g = area / 8;
    const centro = s.centroLonge
      ? c
      : [Math.round(c[0] / g) * g, Math.round(c[1] / g) * g, Math.round(c[2] / g) * g];
    const v = (this._longe ||= { dir: [0, 0, 0], centro: [NaN, 0, 0], area: 0 });
    const rodou = (d[0] * v.dir[0] + d[1] * v.dir[1] + d[2] * v.dir[2]) / l < 0.99999;
    const andou = centro.some((x, i) => x !== v.centro[i]);
    const novo = !this._longeLigado || this._sombraLongeVelha || rodou || andou || v.area !== area;
    this._longeLigado = true;
    if (!novo) return false;
    if (this._mapaLonge.tam !== this._mapaSol.tam) {
      const gl = this.gl;
      gl.deleteFramebuffer(this._mapaLonge.fbo);
      gl.deleteTexture(this._mapaLonge.t);
      this._mapaLonge = this._mapaSombra(this._mapaSol.tam);
    }
    v.dir = d.map((x) => x / l);
    v.centro = [...centro];
    v.area = area;
    this._sombraLongeVelha = false;
    const m = olharPara(
      this._vistaLonge,
      v.dir.map((x) => -x),
      [0, 0, 0],
    );
    const p = (i) => m[i] * centro[0] + m[4 + i] * centro[1] + m[8 + i] * centro[2] + m[12 + i];
    const x = p(0);
    const y = p(1);
    const z = p(2);
    ortografica(
      this._projLonge,
      x - area / 2,
      x + area / 2,
      y - area / 2,
      y + area / 2,
      -z - area,
      -z + area,
    );
    multiplicar(this._vpLonge, this._projLonge, m);
    return true;
  }

  // enche os grupos de longe: cada objeto com LOD entra com a malha mais simples que faz sombra
  _encherLonge() {
    for (const l of this._lotesLonge.values()) l.n = 0;
    for (const o of this._lods) {
      const ns = o._niveis;
      if (!o.visivel || ns[ns.length - 1].ate !== Infinity) continue; // o que desaparece ao longe não deixa lá a sombra
      let l = null;
      for (let i = ns.length - 1; i >= 0 && !l; i--)
        l = ns[i].sombra !== undefined ? ns[i].sombra?.fixo : ns[i].lote.sombra ? ns[i].lote : null;
      if (!l || l.material.transparente) continue;
      const chave = `${l.malha.id}|${l.material.id}${l.espelhado ? "|espelho" : ""}`;
      let g = this._lotesLonge.get(chave);
      if (!g) {
        this._lotesLonge.set(chave, (g = new Lote(this, l.malha, l.material, true, 0, "longe")));
        g.espelhado = l.espelhado;
      }
      g.copiar(o);
    }
    for (const l of this._lotesLonge.values()) l.enviar();
  }

  /** Refaz as sombras de longe no próximo fotograma (chama-o se mexeres em objetos fixos grandes). */
  refazerSombras() {
    this._sombraLongeVelha = true;
  }

  _escolherLuzes() {
    const usadas = this._luzesUsadas;
    usadas.length = 0;
    for (const l of this.luzes) if (l.visivel && l.intensidade > 0) usadas.push(l);
    if (usadas.length > MAX_LUZES) {
      const a = this.camara.alvo;
      const d = (l) => Math.hypot(l.pos[0] - a[0], l.pos[1] - a[1], l.pos[2] - a[2]) - l.alcance;
      usadas.sort((x, y) => d(x) - d(y));
      usadas.length = MAX_LUZES;
    }
    this._focosComSombra.length = 0;
    this._pontoComSombra = null;
    if (this._modo) return;
    for (const l of usadas) {
      if (l.tipo === "foco" && l.sombra && this._focosComSombra.length < MAX_FOCOS_SOMBRA)
        this._focosComSombra.push(l);
      else if (l.tipo !== "foco" && l.sombra && !this._pontoComSombra)
        this._pontoComSombra = l;
    }
  }

  // os mapas de sombra nas unidades onde os materiais os leem
  _porMapasDeSombra() {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this._mapaSol.t);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this._mapaFocos[0].t);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, this._mapaPonto.t);
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_SOL_LONGE);
    gl.bindTexture(gl.TEXTURE_2D, this._mapaLonge.t);
    // quem cria texturas a seguir (pos.js, o efeito, o espelho) escreve na unidade ativa: não pode ser a da sombra
    gl.activeTexture(gl.TEXTURE0);
  }

  // Cria ou redimensiona um mapa de profundidade retangular (ex: atlas 3x2 para luz de ponto).
  _mapaSombraRect(l, a) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, l, a);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t, 0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { t, fbo, tam: l, larg: l, alt: a };
  }

  _desenharSombraPonto(luz) {
    const gl = this.gl;
    const faceTam = this._opcoesNivel().foco >= 1024 ? 512 : 256;
    const lAtlas = faceTam * 3;
    const aAtlas = faceTam * 2;
    if (this._mapaPonto.larg !== lAtlas || this._mapaPonto.alt !== aAtlas) {
      gl.deleteFramebuffer(this._mapaPonto.fbo);
      gl.deleteTexture(this._mapaPonto.t);
      this._mapaPonto = this._mapaSombraRect(lAtlas, aAtlas);
    }
    const FACES = [
      [[1, 0, 0], [0, -1, 0]],
      [[-1, 0, 0], [0, -1, 0]],
      [[0, 1, 0], [0, 0, 1]],
      [[0, -1, 0], [0, 0, -1]],
      [[0, 0, 1], [0, -1, 0]],
      [[0, 0, -1], [0, -1, 0]],
    ];
    const vp = (this._vpPonto ||= new Float32Array(16));
    const vista = (this._vistaFoco ||= new Float32Array(16));
    const proj = (this._projFoco ||= new Float32Array(16));
    perspetiva(proj, 90 * GRAUS, 1, 0.1, Math.max(0.2, luz.alcance));
    gl.bindFramebuffer(gl.FRAMEBUFFER, this._mapaPonto.fbo);
    gl.enable(gl.SCISSOR_TEST);
    for (let f = 0; f < 6; f++) {
      const [dir, up] = FACES[f];
      const alvo = [luz.pos[0] + dir[0], luz.pos[1] + dir[1], luz.pos[2] + dir[2]];
      olharPara(vista, luz.pos, alvo, up);
      multiplicar(vp, proj, vista);
      const col = f % 3;
      const lin = Math.floor(f / 3);
      const x = col * faceTam;
      const y = lin * faceTam;
      gl.scissor(x, y, faceTam, faceTam);
      gl.viewport(x, y, faceTam, faceTam);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      const planos = this._planosDe(vp, this._planosSombra);
      let atual = null;
      for (const l of this._obterAtivos()) {
        const m = l.material;
        if (!l.n || !l.sombra || m.transparente || m.visivel === false || this._foraDeVista(l, planos))
          continue;
        const v = l.aVista(planos, this._vista3 + 1);
        if (!v.n) continue;
        const p = this._sombraSemParar(m, l.ossatura, l.troca);
        if (!p) continue;
        if (p !== atual) {
          atual = p;
          gl.useProgram(p.p);
          gl.uniformMatrix4fv(p.u("uLuzVP"), false, vp);
        }
        this._uniformsMaterial(p, m);
        this._desenharLote(l, v.vao, v.n);
      }
      if (this._multiMalhas.size) {
        for (const mm of this._multiMalhas) {
          if (!mm.visivel || !mm.sombra || !mm.n || mm.material.transparente) continue;
          mm.desenhar(planos, null, true, vp);
        }
      }
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  /**
   * Um lote conta como móvel na sombra se tiver shader de vértice (vento), ossos ou tiver mudado desde o último fotograma.
   * @param {object} l
   * @returns {boolean}
   */
  _loteSombraMovel(l) {
    return !!(l.material.vertice || l.juntas || l.versao !== l._sombraVersao);
  }

  // o mapa do sol do fotograma anterior ainda serve? (nada mexeu na sombra e a luz está no mesmo sítio)
  _sombraServe() {
    const a = this._sombraAntes;
    const planos = this._planosDe(this._vpSol, this._planosSombra);
    let contaFixa = 0;
    let contaMovel = 0;
    let temFixos = false;
    let temMoveis = false;
    let viva = false;
    for (const l of this._obterAtivos()) {
      const m = l.material;
      if (
        !l.n ||
        !l.sombra ||
        m.transparente ||
        m.visivel === false ||
        this._foraDeVista(l, planos)
      )
        continue;
      const movel = this._loteSombraMovel(l);
      const h = (l.versao * 7 + l.malha.id * 131 + m.id * 17 + l.n) % 9007199254;
      if (movel) {
        contaMovel = (contaMovel * 31 + h) % 9007199254;
        temMoveis = true;
        if (m.vertice) viva = true; // folhas ao vento: muda com o tempo
      } else {
        contaFixa = (contaFixa * 31 + h) % 9007199254;
        temFixos = true;
      }
      l._sombraMovel = movel;
      l._sombraVersao = l.versao;
    }
    if (this._cabelos?.tem) {
      contaMovel = (contaMovel * 31 + this._cabelos.versao) % 9007199254;
      temMoveis = true;
    }
    for (const mm of this._multiMalhas) {
      if (!mm.visivel || !mm.sombra || !mm.n || mm.material.transparente) continue;
      const movel = !!(mm.material.vertice || mm.versao !== mm._sombraVersao);
      const h = (mm.versao * 7 + mm.malha.id * 131 + mm.material.id * 17 + mm.n) % 9007199254;
      if (movel) {
        contaMovel = (contaMovel * 31 + h) % 9007199254;
        temMoveis = true;
        if (mm.material.vertice) viva = true;
      } else {
        contaFixa = (contaFixa * 31 + h) % 9007199254;
        temFixos = true;
      }
      mm._sombraMovel = movel;
      mm._sombraVersao = mm.versao;
    }
    let mesmoVp = a.mapa === this._mapaSol;
    for (let i = 0; mesmoVp && i < 16; i++) mesmoVp = a.vp[i] === this._vpSol[i];
    const inteira = !a.cortada;
    const igual =
      !viva && inteira && mesmoVp && a.contaFixa === contaFixa && a.contaMovel === contaMovel;
    a.fixaServe =
      mesmoVp && a.contaFixa === contaFixa && this._mapaSolFixo?.tam === this._mapaSol.tam;
    a.soMoveis = temFixos && temMoveis;
    // com vento o mapa refaz-se sempre: só leva quem deita sombra para o que a câmara vê
    a.cortada = viva && !this._comEspelho;
    a.contaFixa = contaFixa;
    a.contaMovel = contaMovel;
    a.mapa = this._mapaSol;
    a.vp.set(this._vpSol);
    return igual;
  }

  /**
   * Desenha o mapa do sol: quando há objetos parados e móveis, guarda os parados num mapa próprio e desenha só os móveis por cima.
   */
  _desenharSombraSol() {
    const a = this._sombraAntes;
    if (!a.soMoveis) {
      this._desenharSombra(this._mapaSol, this._vpSol, false, a.cortada);
      return;
    }
    const gl = this.gl;
    const tam = this._mapaSol.tam;
    if (!this._mapaSolFixo || this._mapaSolFixo.tam !== tam) {
      if (this._mapaSolFixo) {
        gl.deleteFramebuffer(this._mapaSolFixo.fbo);
        gl.deleteTexture(this._mapaSolFixo.t);
      }
      this._mapaSolFixo = this._mapaSombra(tam);
      a.fixaServe = false;
    }
    if (!a.fixaServe) {
      this._desenharSombra(this._mapaSolFixo, this._vpSol, false, false, -1, "fixos", true);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this._mapaSolFixo.fbo);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this._mapaSol.fbo);
    gl.blitFramebuffer(0, 0, tam, tam, 0, 0, tam, tam, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    this._desenharSombra(
      this._mapaSol,
      this._vpSol,
      false,
      a.cortada,
      -1,
      "moveis",
      false,
    );
  }

  // Os lados da câmara por onde a sombra não pode entrar: um objeto fora de um destes lados, e com o sol a afastá-la, não escurece nada do que se vê.
  _planosDaSombraVista() {
    const luz = this._planosDe(this._vpSol, this._planosSombra);
    const cam = this._planosDe(this._vp, this._planos);
    const d = this.sol.direcao;
    const l = Math.hypot(d[0], d[1], d[2]) || 1;
    const p = (this._planosCurtos ||= new Float32Array(48));
    p.set(luz, 0);
    let n = 24;
    for (let i = 0; i < 24; i += 4)
      if ((cam[i] * d[0] + cam[i + 1] * d[1] + cam[i + 2] * d[2]) / l <= 0) {
        for (let c = 0; c < 4; c++) p[n + c] = cam[i + c];
        n += 4;
      }
    return ((this._vistasCurtas ||= [])[n] ||= p.subarray(0, n));
  }

  _desenharSombra(
    mapa,
    vp,
    longe = false,
    curta = false,
    slot = -1,
    filtro = null,
    limpar = true,
  ) {
    const gl = this.gl;
    this._passagem = "trianguloSombra";
    gl.bindFramebuffer(gl.FRAMEBUFFER, mapa.fbo);
    if (slot >= 0) {
      const tam = mapa.tam >> 1;
      const x = (slot & 1) * tam;
      const y = (slot >> 1) * tam;
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(x, y, tam, tam);
      gl.viewport(x, y, tam, tam);
      if (limpar) gl.clear(gl.DEPTH_BUFFER_BIT);
    } else {
      gl.viewport(0, 0, mapa.tam, mapa.tam);
      if (limpar) gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    const planos = curta ? this._planosDaSombraVista() : this._planosDe(vp, this._planosSombra);
    const tudo = { vao: null, n: 0 };
    let atual = null;
    for (const l of longe
      ? [
          ...this._obterAtivos().filter((x) => !x.soSombra && !x.deLod && !x.juntas),
          ...this._lotesLonge.values(),
        ]
      : this._obterAtivos()) {
      const m = l.material;
      if (
        !l.n ||
        !l.sombra ||
        m.transparente ||
        m.visivel === false ||
        (filtro === "fixos" && l._sombraMovel) ||
        (filtro === "moveis" && !l._sombraMovel) ||
        (l.uso !== "longe" && this._foraDeVista(l, planos))
      )
        continue;
      const v = longe
        ? ((tudo.vao = l.vao), (tudo.n = l.n), tudo)
        : l.aVista(planos, this._vista3 + 1);
      if (!v.n) continue;
      const p = this._sombraSemParar(m, l.ossatura, l.troca);
      if (!p) continue;
      if (p !== atual) {
        atual = p;
        gl.useProgram(p.p);
        gl.uniformMatrix4fv(p.u("uLuzVP"), false, vp);
      }
      this._uniformsMaterial(p, m);
      this._desenharLote(l, v.vao, v.n);
    }
    if (this._multiMalhas.size) {
      for (const mm of this._multiMalhas) {
        if (!mm.visivel || !mm.sombra || !mm.n || mm.material.transparente) continue;
        if (filtro === "fixos" && mm._sombraMovel) continue;
        if (filtro === "moveis" && !mm._sombraMovel) continue;
        mm.desenhar(planos, null, true, vp);
      }
    }
    if (!longe && filtro !== "fixos") this._cabelos?.sombra(mapa.tam, vp, planos);
    if (slot >= 0) gl.disable(gl.SCISSOR_TEST);
  }
}
