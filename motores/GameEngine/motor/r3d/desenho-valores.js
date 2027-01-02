// O que se manda à placa em cada fotograma: os valores comuns, os de cada material, e os lotes.
import { DesenhoSombras } from "./desenho-sombras.js";
import { olharPara, perspetiva, GRAUS, multiplicar, corLinear } from "../core/mat.js";
import { MAX_LUZES } from "./shaders.js";
import {
  BASE_CAM,
  BASE_LUZ,
  ONDE_SITIOS,
  ONDE_MAPA,
  UNIDADE_SONDAS,
  UNIDADE_FORMAS,
  NADA,
  UNIDADE_PROPRIA,
  UNIDADES,
} from "./desenho-partilhado.js";
import { uniforme } from "../gl/gl.js";
import { enviarMapa } from "./mapa-de-luz.js";
import { ligarCobertura } from "./recorte.js";
import { bolaDe } from "./objetos.js";

/** Desenhar os lotes, com os valores que os shaders leem. */
export class DesenhoValores extends DesenhoSombras {
  _uniformsFotograma() {
    const d = this._dados;
    const c = this.camara;
    d.fill(0);
    d.set(this._vp, 0);
    d.set(this._vista, 16);
    const temSol = this.sol && this.sol.intensidade > 0;
    const paraSol = temSol ? this._sombraSol() : [0, 1, 0];
    d.set(this._vpSol, 32);
    this._focosComSombra.forEach((l, i) => {
      const alvo = [l.pos[0] + l.direcao[0], l.pos[1] + l.direcao[1], l.pos[2] + l.direcao[2]];
      olharPara(this._vistaFoco, l.pos, alvo);
      perspetiva(this._projFoco, Math.min(150, l.angulo) * GRAUS, 1, 0.1, l.alcance);
      multiplicar(this._vpFocos[i], this._projFoco, this._vistaFoco);
      d.set(this._vpFocos[i], 48 + i * 16);
    });
    const v = (i, x, y, z, w) => {
      d[i] = x;
      d[i + 1] = y;
      d[i + 2] = z;
      d[i + 3] = w;
    };
    v(BASE_CAM, c.pos[0], c.pos[1], c.pos[2], this.tempo);
    const { ceu, chao } = this._coresDoAmbiente();
    v(BASE_CAM + 4, ceu[0], ceu[1], ceu[2], 0);
    v(BASE_CAM + 8, chao[0], chao[1], chao[2], 0);
    v(BASE_CAM + 12, paraSol[0], paraSol[1], paraSol[2], temSol && this.sol.sombra ? 1 : 0);
    if (temSol) {
      const k = corLinear(this.sol.cor);
      const i = this.sol.intensidade;
      v(BASE_CAM + 16, k[0] * i, k[1] * i, k[2] * i, this._areaDoSol() / this._mapaSol.tam);
    }
    if ((this.nevoa || this.ar) && !this._modo) {
      const n = corLinear(this.nevoa?.cor ?? this.ar?.cor ?? this.fundo);
      v(BASE_CAM + 20, n[0], n[1], n[2], this.nevoa ? 1 : 0);
    }
    v(
      BASE_CAM + 24,
      this._luzesUsadas.length,
      this.nevoa?.perto ?? 20,
      this.nevoa?.longe ?? 100,
      this.mostrar === "normais" ? 1 : 0,
    );
    const base = BASE_LUZ;
    const passo = MAX_LUZES * 4;
    this._luzesUsadas.forEach((l, i) => {
      const o = base + i * 4;
      v(o, l.pos[0], l.pos[1], l.pos[2], l.alcance);
      const k = corLinear(l.cor);
      const foco = l.tipo === "foco";
      v(o + passo, k[0] * l.intensidade, k[1] * l.intensidade, k[2] * l.intensidade, foco ? 1 : 0);
      if (foco) {
        const n = Math.hypot(...l.direcao) || 1;
        const meio = (l.angulo / 2) * GRAUS;
        v(o + passo * 2, l.direcao[0] / n, l.direcao[1] / n, l.direcao[2] / n, Math.cos(meio));
        v(o + passo * 3, Math.cos(meio * 0.7), this._focosComSombra.indexOf(l), 0, 0);
      } else {
        v(o + passo * 3, 0, this._pontoComSombra === l ? 0 : -1, 0, 0);
      }
    });
    const nivel = this._opcoesNivel();
    const s = this._sondas;
    const fim = BASE_LUZ + MAX_LUZES * 16;
    v(fim, nivel.amostras, this._emHdr ? 1 : 0, nivel.ggx ? 1 : 0, s ? 1 : 0);
    if (s) v(fim + 4, s.origem[0], s.origem[1], s.origem[2], s.forca);
    v(
      fim + 8,
      s ? 1 / s.passo[0] : 0,
      s ? 1 / s.passo[1] : 0,
      s ? 1 / s.passo[2] : 0,
      0.5 / this._mapaSol.tam,
    );
    v(fim + 12, s?.n[0] ?? 1, s?.n[1] ?? 1, s?.n[2] ?? 1, 0.5 / this._mapaFocos[0].tam);
    this._refazLonge = !this._modo && this._prepararLonge();
    if (this._longeLigado) {
      d.set(this._vpLonge, fim + 16);
      const texel = this._longe.area / this._mapaLonge.tam;
      v(fim + 32, 1, texel, 0.5 / this._mapaLonge.tam, (texel * 1.5) / (this._longe.area * 2));
    }
    const agua = this.agua;
    const ar = this.ar;
    this._comEspelho = !!(
      !this._modo &&
      agua?.espelho &&
      nivel.espelho &&
      !c.ortografica &&
      c.pos[1] > agua.nivel
    );
    if (agua) v(fim + 36, agua.nivel, agua.causticas ?? 0, this._comEspelho ? 1 : 0, 0);
    if (ar)
      v(
        fim + 40,
        ar.densidade ?? 0,
        ar.base ?? 0,
        1 / Math.max(0.05, ar.altura ?? 4),
        nivel.raios ? (ar.raios ?? 0) : 0,
      );
    const sitios = this._arredores?.enviar(d, ONDE_SITIOS) ?? 0;
    // sem GGX nem leituras a mais: na qualidade baixa o mapa só dá a luz, sem reflexo
    if (this.ambiente.mapa) enviarMapa(this.ambiente, d, ONDE_MAPA, this._nivel !== "baixa");
    v(fim + 44, 1 / this.largura, 1 / this.altura, sitios, 0);
    const topo = corLinear(this.ceu?.topo ?? this.fundo);
    const horizonte = corLinear(this.ceu?.horizonte ?? this.fundo);
    v(fim + 48, topo[0], topo[1], topo[2], 0);
    v(fim + 52, horizonte[0], horizonte[1], horizonte[2], 0);
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + UNIDADE_SONDAS);
    gl.bindTexture(gl.TEXTURE_3D, s?.t ?? this._semSondas);
    gl.activeTexture(gl.TEXTURE0);
    this._arredores?.ligar();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this._ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, d);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this._ubo);
    return !!(temSol && this.sol.sombra) && !this._modo;
  }

  _uniformsMaterial(p, m) {
    // a sombra só lê os valores que o vertice() do jogo declara: os outros podiam cair em cima de um nome do motor
    const gl = this.gl;
    const us = p.sombra === "de todos" ? NADA : m.uniforms;
    const extra = p.sombra ? null : m._doMotor;
    const postos = (p.postos ||= new Map());
    const vez = (p.vez = (p.vez | 0) + 1);
    let unidade = UNIDADE_PROPRIA;
    let quantos = 0;
    // primeiro os valores do jogo, depois os do motor que tinham o mesmo nome
    for (let lista = us; lista; lista = lista === us ? extra : null)
      for (const chave in lista) {
        const valor = lista[chave];
        const nome = lista === us ? (p.nomes?.[chave] ?? chave) : chave;
        let q = postos.get(nome);
        if (!q) postos.set(nome, (q = { vez: 0, tamanho: 0 }));
        q.vez = vez;
        quantos++;
        if (valor?.t === undefined) {
          uniforme(gl, p.u(nome), valor);
          q.tamanho = typeof valor === "number" ? 1 : (valor?.length ?? 0);
          continue;
        }
        gl.activeTexture(gl.TEXTURE0 + unidade);
        gl.bindTexture(gl.TEXTURE_2D, this._naPlaca(valor));
        gl.uniform1i(p.u(nome), unidade++);
        q.tamanho = -1;
      }
    // o programa é de vários materiais: o que outro lá deixou e este não tem volta a zero, como num programa por estrear
    if (postos.size > quantos)
      for (const [nome, q] of postos) {
        if (q.vez === vez || !q.tamanho) continue;
        if (q.tamanho > 0)
          uniforme(gl, p.u(nome), q.tamanho === 1 ? 0 : new Float32Array(q.tamanho));
        else if (p.u(nome)) gl.uniform1i(p.u(nome), UNIDADES[nome] ?? 0);
        q.tamanho = 0;
        if (p.guardado) p.guardado.v.fill(NaN); // podia ser um dos valores que o motor guarda
      }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, m.textura ? this._naPlaca(m.textura) : this.branco.t);
    // o que o programa já tem não se volta a enviar
    const u = (p.guardado ||= {
      cor: gl.getUniformLocation(p.p, "uCorMat"),
      em: gl.getUniformLocation(p.p, "uEmissivo"),
      br: gl.getUniformLocation(p.p, "uBrilho"),
      co: gl.getUniformLocation(p.p, "uCorte"),
      re: gl.getUniformLocation(p.p, "uRepetir"),
      v: new Float32Array(12).fill(NaN),
    });
    const v = u.v;
    const c = m.cor;
    const e = m.emissivoLinear;
    const r = m.repetir;
    const f = Math.fround;
    if (u.cor && (v[0] !== f(c[0]) || v[1] !== f(c[1]) || v[2] !== f(c[2]) || v[3] !== f(c[3]))) {
      v[0] = c[0];
      v[1] = c[1];
      v[2] = c[2];
      v[3] = c[3];
      gl.uniform4fv(u.cor, c);
    }
    if (u.em && (v[4] !== f(e[0]) || v[5] !== f(e[1]) || v[6] !== f(e[2]))) {
      v[4] = e[0];
      v[5] = e[1];
      v[6] = e[2];
      gl.uniform3f(u.em, e[0], e[1], e[2]);
    }
    if (u.br && (v[7] !== f(m.brilho) || v[8] !== f(m.emissivo))) {
      v[7] = m.brilho;
      v[8] = m.emissivo;
      gl.uniform2f(u.br, m.brilho, m.emissivo);
    }
    if (u.co && v[9] !== f(m.corte)) {
      v[9] = m.corte;
      gl.uniform1f(u.co, m.corte);
    }
    if (u.re && (v[10] !== f(r[0]) || v[11] !== f(r[1]))) {
      v[10] = r[0];
      v[11] = r[1];
      gl.uniform2f(u.re, r[0], r[1]);
    }
  }

  _desenharLote(l, vao = l.vao, n = l.n) {
    const gl = this.gl;
    if (l.juntas) {
      gl.activeTexture(gl.TEXTURE4);
      gl.bindTexture(gl.TEXTURE_2D, l.texOssos);
    }
    if (l.comFormas) {
      gl.activeTexture(gl.TEXTURE0 + UNIDADE_FORMAS);
      gl.bindTexture(gl.TEXTURE_2D, l.malha.texFormas);
    }
    gl.bindVertexArray(vao);
    if (l.espelhado) gl.frontFace(this._noEspelho ? gl.CCW : gl.CW);
    if (this._modo === "arame" && !l.material.ferramenta) {
      const a = this._arestasDe(l.malha);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, a.b);
      gl.drawElementsInstanced(gl.LINES, a.n, l.malha.tipo, 0, n);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, l.malha.indices); // os índices fazem parte do VAO: ficam como estavam
    } else gl.drawElementsInstanced(gl.TRIANGLES, l.malha.n, l.malha.tipo, 0, n);
    if (l.espelhado) gl.frontFace(this._noEspelho ? gl.CW : gl.CCW);
    this._contar(l.material, (l.malha.n / 3) * n, n);
  }

  /**
   * Soma uma chamada às estatísticas.
   * @param {object} material
   * @param {number} triangulos
   * @param {number} copias
   */
  _contar(material, triangulos, copias) {
    const e = this.estatisticas;
    e.chamadas++;
    e.triangulos += triangulos;
    e[this._passagem] += triangulos;
    if (this._passagem !== "trianguloImagem") return;
    this._desenhadas += copias;
    if (this._gastos) this._juntarGasto(material, triangulos, copias);
  }

  /** Até que distância se vê uma peça de um metro de raio, ao quadrado. 0: não se corta nenhuma pelo tamanho. */
  _corteDosPequenos() {
    const minimo = this._opcoesNivel().minPixeis ?? 0;
    if (!(minimo > 0) || this.camara.ortografica || this._modo) return 0;
    return ((this._proj[5] * this.altura) / minimo) ** 2;
  }

  /**
   * Calcula o centro no mundo e o raio de uma instância de um lote.
   * @param {object} l
   * @param {number} i Índice da instância.
   * @param {Float32Array} saida [x, y, z, r]
   */
  _centroInstancia(l, i, saida) {
    const [bx, by, bz, raio] = bolaDe(l.malha);
    const o = i * 8;
    const t = l.t;
    const e = l.e;
    const sx = e[o];
    const sy = e[o + 1];
    const sz = e[o + 2];
    const vx = bx * sx;
    const vy = by * sy;
    const vz = bz * sz;
    const qx = t[o + 4];
    const qy = t[o + 5];
    const qz = t[o + 6];
    const qw = t[o + 7];
    const ax = qy * vz - qz * vy + qw * vx;
    const ay = qz * vx - qx * vz + qw * vy;
    const az = qx * vy - qy * vx + qw * vz;
    saida[0] = t[o] + vx + 2 * (qy * az - qz * ay);
    saida[1] = t[o + 1] + vy + 2 * (qz * ax - qx * az);
    saida[2] = t[o + 2] + vz + 2 * (qx * ay - qy * ax);
    saida[3] = raio * Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz)) + (l.material.desloca ?? 0);
  }

  /**
   * Ordena e desenha todos os lotes transparentes (não decalques) de trás para a frente,
   * tanto entre materiais/malhas diferentes como entre instâncias do mesmo lote.
   * @param {object[]} lotes
   * @param {Float32Array} planos
   * @param {number} qual
   * @param {object | null} paredes
   * @param {number} cortePx2
   */
  _desenharTransparentes(lotes, planos, qual, paredes, cortePx2) {
    const gl = this.gl;
    const e = this.estatisticas;
    const [cx, cy, cz] = this.camara.pos;
    const orto = !!this.camara.ortografica;
    let fx = 0;
    let fy = 0;
    let fz = -1;
    if (orto) {
      const a = this.camara.alvo;
      const dx = a[0] - cx;
      const dy = a[1] - cy;
      const dz = a[2] - cz;
      const comp = Math.hypot(dx, dy, dz) || 1;
      fx = dx / comp;
      fy = dy / comp;
      fz = dz / comp;
    }
    const dist = (x, y, z) => {
      const dx = x - cx;
      const dy = y - cy;
      const dz = z - cz;
      return orto ? dx * fx + dy * fy + dz * fz : dx * dx + dy * dy + dz * dz;
    };
    const centro = (this._transpCentro ||= new Float32Array(4));
    const itens = (this._transpItens ||= []);
    itens.length = 0;
    const qualVista = this._vista3 + qual;

    for (const l of lotes) {
      const ordem = l.material.ordem ?? 0;
      if (l.n === 1 || l.juntas || l.gravada) {
        if (this._foraDeVista(l, planos, paredes, cortePx2)) {
          e.cortados++;
          continue;
        }
        let d2;
        if (l.n === 1) {
          this._centroInstancia(l, 0, centro);
          d2 = dist(centro[0], centro[1], centro[2]);
        } else {
          let sx = 0;
          let sy = 0;
          let sz = 0;
          for (let i = 0; i < l.n; i++) {
            this._centroInstancia(l, i, centro);
            sx += centro[0];
            sy += centro[1];
            sz += centro[2];
          }
          d2 = dist(sx / l.n, sy / l.n, sz / l.n);
        }
        itens.push({ l, i: -1, d2, ordem });
        continue;
      }

      const testarPx = cortePx2 > 0 && !l.material.ferramenta;
      let visiveis = 0;
      for (let i = 0; i < l.n; i++) {
        this._centroInstancia(l, i, centro);
        const x = centro[0];
        const y = centro[1];
        const z = centro[2];
        const r = centro[3];
        let ve = true;
        for (let k = 0; k < 24; k += 4) {
          if (planos[k] * x + planos[k + 1] * y + planos[k + 2] * z + planos[k + 3] < -r) {
            ve = false;
            break;
          }
        }
        if (!ve) continue;
        const dx = x - cx;
        const dy = y - cy;
        const dz = z - cz;
        const d2Euclid = dx * dx + dy * dy + dz * dz;
        if (testarPx && r * r * cortePx2 < d2Euclid) continue;
        if (paredes && paredes.tapada(x, y, z, r)) {
          e.tapados++;
          continue;
        }
        visiveis++;
        itens.push({ l, i, d2: orto ? dx * fx + dy * fy + dz * fz : d2Euclid, ordem });
      }
      if (!visiveis) e.cortados++;
    }

    if (!itens.length) return;
    itens.sort((a, b) => a.ordem - b.ordem || b.d2 - a.d2);

    const corridas = (this._transpCorridas ||= []);
    corridas.length = 0;
    const lotesMult = (this._transpMult ||= new Set());
    lotesMult.clear();

    for (let k = 0; k < itens.length; k++) {
      const it = itens[k];
      if (it.i < 0) {
        corridas.push({ l: it.l, inteiro: true, base: 0, quantos: it.l.n });
        continue;
      }
      const l = it.l;
      const lista = (l._ordIdx ||= []);
      if (!lotesMult.has(l)) {
        lista.length = 0;
        lotesMult.add(l);
      }
      const base = lista.length;
      lista.push(it.i);
      let quantos = 1;
      while (k + 1 < itens.length && itens[k + 1].l === l && itens[k + 1].i >= 0) {
        lista.push(itens[++k].i);
        quantos++;
      }
      corridas.push({ l, inteiro: false, base, quantos });
    }

    for (const l of lotesMult) {
      l.subirOrdenados(qualVista, l._ordIdx, l._ordIdx.length);
      l._ordIdx.length = 0;
    }

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(
      gl.SRC_ALPHA,
      gl.ONE_MINUS_SRC_ALPHA,
      this._emHdr ? gl.ZERO : gl.ONE,
      gl.ONE_MINUS_SRC_ALPHA,
    );
    gl.depthMask(false);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    let atual = null;
    let material = null;
    for (const r of corridas) {
      const l = r.l;
      const m = l.material;
      const p = this._programaSemParar(m, l.ossatura, l.troca);
      if (!p) continue;
      if (p !== atual) {
        atual = p;
        gl.useProgram(p.p);
        material = null;
      }
      if (m !== material) {
        material = m;
        this._uniformsMaterial(p, m);
        if (m.duplaFace) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
      }
      if (r.inteiro) {
        this._desenharLote(l, l.vao, r.quantos);
      } else {
        const v = l.vistas[qualVista];
        l.apontarOrdenados(v, r.base);
        this._desenharLote(l, v.vao, r.quantos);
      }
    }

    itens.length = 0;
    corridas.length = 0;
    lotesMult.clear();
  }

  // os lotes que se veem: qual = 0 na câmara, 2 no espelho de água
  _desenharLotes(planos, qual) {
    const gl = this.gl;
    const e = this.estatisticas;
    const espelho = qual === 2;
    const paredes = espelho ? null : this._paredes;
    const cortePx2 = espelho ? 0 : this._corteDosPequenos();
    const semCeu = this._modo === "solido" || this._modo === "arame";
    const multi = this._multi.grupos.size && this.usarMultiDraw && this._modo !== "arame" ? this._multi : null;
    multi?.comecarPassagem();
    this._passagem = espelho ? "trianguloReflexo" : "trianguloImagem";
    const transpLotes = (this._transpLotes ||= []);
    transpLotes.length = 0;
    let atual = null;
    let material = null;
    let faltamMultiOpacas = this._multiMalhas.size > 0;
    let faltamFios = !!this._cabelos;
    let comCobertura = false;
    const desenharMultiOpacas = () => {
      faltamMultiOpacas = false;
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      if (comCobertura) {
        ligarCobertura(this, null);
        comCobertura = false;
      }
      for (const mm of this._multiMalhas) {
        if (mm.material.transparente) continue;
        mm.desenhar(planos, paredes, false);
      }
      atual = null;
      material = null;
    };
    for (const l of this._obterAtivos()) {
      // a primeira peça de um grupo que aparece desenha-as todas
      const grupoMulti = multi && l._noGrupo ? multi.grupoDe(l) : null;
      if (grupoMulti && multi.jaDesenhado(grupoMulti)) continue;
      if (
        !l.n ||
        l.soSombra ||
        l.material.visivel === false ||
        this._naoSeVe(l) ||
        (espelho && l.material.transparente && !l.material.colado) ||
        (semCeu && this._eCeu(l))
      )
        continue;
      const m = l.material;
      if (m.transparente && !m.colado) {
        transpLotes.push(l);
        continue;
      }
      let v = null;
      if (!grupoMulti) {
        if (this._foraDeVista(l, planos, paredes, cortePx2)) {
          e.cortados++;
          continue;
        }
        v = l.aVista(planos, this._vista3 + qual, paredes, cortePx2);
        if (!v.n) {
          e.cortados++;
          continue;
        }
      }
      if (faltamMultiOpacas && m.transparente) desenharMultiOpacas();
      // o cabelo em fios vem depois do que é opaco e antes dos decalques e transparentes
      if (faltamFios && m.transparente) {
        faltamFios = false;
        this._cabelos.desenhar(planos, espelho);
        atual = null;
      }
      const p = this._programaSemParar(m, l.ossatura, l.troca);
      if (!p) continue;
      if (p !== atual) {
        atual = p;
        gl.useProgram(p.p);
        material = null;
      }
      if (m !== material) {
        material = m;
        this._uniformsMaterial(p, m);
        if (m.duplaFace) gl.disable(gl.CULL_FACE);
        else gl.enable(gl.CULL_FACE);
        // um decalque está mesmo em cima de uma superfície: puxa-se para a frente, para ela não o tapar
        if (m.colado) {
          gl.enable(gl.POLYGON_OFFSET_FILL);
          gl.polygonOffset(-1, -4);
        } else gl.disable(gl.POLYGON_OFFSET_FILL);
        const cobertura = p.cobertura;
        if (cobertura || comCobertura) ligarCobertura(this, cobertura ? m : null, espelho);
        comCobertura = cobertura;
        if (m.transparente) {
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(
            gl.SRC_ALPHA,
            gl.ONE_MINUS_SRC_ALPHA,
            this._emHdr ? gl.ZERO : gl.ONE,
            gl.ONE_MINUS_SRC_ALPHA,
          );
          gl.depthMask(false);
        }
      }
      if (grupoMulti) multi.desenharGrupo(grupoMulti, planos, paredes, cortePx2);
      else this._desenharLote(l, v.vao, v.n);
    }
    if (comCobertura) ligarCobertura(this, null);
    if (faltamMultiOpacas) desenharMultiOpacas();
    if (faltamFios) this._cabelos.desenhar(planos, espelho);
    if (transpLotes.length) {
      this._desenharTransparentes(transpLotes, planos, qual, paredes, cortePx2);
      transpLotes.length = 0;
    }
    if (this._multiMalhas.size && !espelho) {
      let abriuBlend = false;
      for (const mm of this._multiMalhas) {
        if (!mm.material.transparente) continue;
        if (!abriuBlend) {
          abriuBlend = true;
          gl.enable(gl.BLEND);
          gl.blendFuncSeparate(
            gl.SRC_ALPHA,
            gl.ONE_MINUS_SRC_ALPHA,
            this._emHdr ? gl.ZERO : gl.ONE,
            gl.ONE_MINUS_SRC_ALPHA,
          );
          gl.depthMask(false);
        }
        mm.desenhar(planos, paredes, false);
      }
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
  }
}
