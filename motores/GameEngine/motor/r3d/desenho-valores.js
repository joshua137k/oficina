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
    let atual = null;
    let material = null;
    let faltamFios = !!this._cabelos;
    let comCobertura = false;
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
      const m = l.material;
      // o cabelo em fios vem depois do que é opaco e antes do que é transparente
      if (faltamFios && m.transparente) {
        faltamFios = false;
        this._cabelos.desenhar(planos, espelho);
        atual = null;
      }
      const p = this._programa(m, l.ossatura, false, l.troca);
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
          // os transparentes ficam no fim da ordem; não são ordenados por distância
          gl.enable(gl.BLEND);
          // em HDR o alfa é o brilho do que é opaco, para os reflexos: um transparente tapa-o, não o aumenta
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
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindVertexArray(null);
    if (faltamFios) this._cabelos.desenhar(planos, espelho);
  }
}
