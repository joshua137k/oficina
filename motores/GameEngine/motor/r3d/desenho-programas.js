// Os materiais e os programas (shaders) deles: compilar, escolher a variante, partilhar e largar.
import { DesenhoTexturas } from "./desenho-texturas.js";
import { corLinear } from "../core/mat.js";
import { VARIANTE, PUBLICOS, LEITORES, MODOS, UNIDADES } from "./desenho-partilhado.js";
import { fsProprio, fsMotor, vsProprio, vsMotor, vsSombra, fsSombra } from "./shaders.js";
import { separarNomes } from "../gl/nomes.js";
import { programa } from "../gl/gl.js";
import { definicoesDePessoa, variantePara, varianteDasPessoas } from "./pessoas.js";
import { Pos } from "./pos.js";

/**
 * Quantos programas sem uso ficam na placa. Um lugar onde se volta pede os mesmos: guardados, não se compilam outra vez.
 */
const PROGRAMAS_DE_RESERVA = 512;

/** O que o Desenho3D sabe de materiais e de shaders. */
export class DesenhoProgramas extends DesenhoTexturas {
  /**
   * material({ cor, textura, repetir: [x, y], brilho: 0..1, emissivo: 0..n, transparente, corte, duplaFace,
   *            normais, forcaNormais, rugosidade, metal, mapaMetal, mapaEmissivo, superficie, vertice, uniforms })
   *   normais:    mapa de normais (imagem ou render.textura(img, { dados: true })). forcaNormais: 1 = como está no mapa
   *   rugosidade: mapa de rugosidade (lê o verde, como no glTF), ou "azul" se vier no azul do mapa de normais.
   *               Substitui o «brilho» (brilho = 1 - rugosidade)
   *   metal:      0 é plástico, pedra ou madeira; 1 é metal: não tem cor própria, reflete tingido pela «cor»
   *   mapaMetal:  onde é metal (lê o azul, como no glTF; uma imagem cinzenta também serve). Multiplica «metal».
   *               "rugosidade": está no azul do mapa de rugosidade
   *   mapaEmissivo: que partes acendem, e de que cor. Multiplica «emissivoLinear»
   *   superficie: "void superficie(inout Superficie s){ ... }"  (s.cor, s.alfa, s.normal, s.emissivo, s.brilho, s.metal;
   *               há vUv, vMundo, uTempo)
   *   vertice:    "void vertice(inout vec3 pos, inout vec3 normal){ ... }"  (espaço do objeto; há uTempo)
   * Shaders completos: material({ vertice, fragmento, uniforms }) com "#include <motor>" no início de cada um.
   * anisotropia: 1 a 16, para as imagens deste material (não para o que já vem de render.textura()).
   * colado: a imagem de um decalque. Desenha-se à frente da superfície onde está, e antes dos outros transparentes.
   * nome: aparece nos erros deste material.
   * recorteSuave: true, com «corte» e uma imagem: bordas suaves e o mesmo volume ao longe (ver recorte.js).
   * tipo: "pele" ou "cabelo": material de pessoa, com as opções de OpcoesDePessoa (ver pessoas.js). Na qualidade «baixa» não conta.
   */
  material({
    cor = "#ffffff",
    textura: tex = null,
    repetir = [1, 1],
    brilho = 0.15,
    emissivo = 0,
    transparente = false,
    corte = 0,
    duplaFace = false,
    semLuz = false,
    ordem = 0,
    ruido = 0,
    escalaRuido = 1,
    translucido = 0,
    contorno = 0,
    corContorno = "#ffffff",
    espelho = false,
    normais = null,
    forcaNormais = 1,
    rugosidade = null,
    metal = 0,
    mapaMetal = null,
    mapaEmissivo = null,
    oclusao = null,
    forcaOclusao = 1,
    peleDupla = false,
    superficie = null,
    vertice = null,
    fragmento = null,
    desloca = null,
    fundo = false,
    ferramenta = false,
    particulas = false,
    colado = false,
    anisotropia = 1,
    uniforms = {},
    corLinear: linear = null,
    emissivoLinear = [0, 0, 0],
    nome = "",
    ...dePessoa
  } = {}) {
    const rgb = linear ?? [...corLinear(cor), 1];
    const nossas = new Set(); // as texturas que o motor fez para este material: vão-se com ele
    const mapa = (x, dados = true) => {
      if (x.t !== undefined) return x;
      const t = this._texturaDe(x, dados, anisotropia);
      nossas.add(t);
      return t;
    };
    const recorteSuave = !!dePessoa.recorteSuave && corte > 0 && !transparente;
    if (recorteSuave) this._haRecortes = true;
    if (tex && recorteSuave && tex.t === undefined) {
      tex = this._texturaRecortada(tex, corte, Math.max(8, anisotropia));
      nossas.add(tex);
    }
    if (tex) tex = mapa(tex, false);
    // se o código do jogo declara este nome, o valor do motor fica à parte e não pisa o dele
    const codigo = [superficie, vertice, fragmento].join("\n");
    const postos = new Set();
    let doMotor = null;
    const por = (n, valor) => {
      if (new RegExp(`\\buniform\\b[^;]*\\b${n}\\b`).test(codigo)) (doMotor ||= {})[n] = valor;
      else {
        uniforms[n] = valor;
        postos.add(n);
      }
    };
    const semIluminacao = !!semLuz;
    if (normais && !semIluminacao) {
      por("uNormais", mapa(normais));
      por("uForcaNormais", forcaNormais);
    }
    if (rugosidade === "azul" && !normais)
      throw new Error('rugosidade: "azul" precisa de um mapa em «normais»');
    const comMapaDeRugosidade = !semIluminacao && !!rugosidade && rugosidade !== "azul";
    if (comMapaDeRugosidade) por("uRugosidade", mapa(rugosidade));
    if (mapaMetal === "rugosidade" && !comMapaDeRugosidade && !semIluminacao)
      throw new Error('mapaMetal: "rugosidade" precisa de um mapa em «rugosidade»');
    const defines = [];
    if (semIluminacao) defines.push("SEM_LUZ");
    if (normais && !semIluminacao) defines.push("NORMAIS");
    // o código do material pode escrever em s.metal
    if (!semIluminacao && (metal > 0 || /\.\s*metal\b/.test(codigo))) {
      defines.push("METAL");
      por("uMetal", metal);
      if (mapaMetal === "rugosidade") defines.push("METAL_NO_AZUL");
      else if (mapaMetal) {
        defines.push("MAPA_METAL");
        por("uMapaMetal", mapa(mapaMetal));
      }
    }
    if (/\bnoSitio\b/.test(superficie ?? "")) defines.push("NO_SITIO");
    if (mapaEmissivo) {
      defines.push("MAPA_EMISSIVO");
      por("uMapaEmissivo", mapa(mapaEmissivo, false));
    }
    if (oclusao && !semIluminacao) {
      defines.push("OCLUSAO");
      por("uOclusao", mapa(oclusao, true));
      por("uForcaOclusao", forcaOclusao);
    }
    if (peleDupla) defines.push("PELE_DUPLA");
    // técnicas opcionais: só entram no shader de quem as pede
    if (ruido > 0) {
      defines.push("RUIDO");
      por("uGrao", [ruido, 1 / Math.max(0.01, escalaRuido * 4)]);
      this._criarRuido();
    }
    if (translucido > 0 && !semIluminacao) {
      defines.push("TRANSLUCIDO");
      por("uTransluz", translucido);
    }
    if (contorno > 0) {
      defines.push("CONTORNO");
      por("uContorno", [...corLinear(corContorno), contorno]);
    }
    if (espelho && !semIluminacao) defines.push("ESPELHO");
    if (rugosidade && !semIluminacao) defines.push(rugosidade === "azul" ? "RUGOSIDADE_AZUL" : "RUGOSIDADE");
    const pessoa = semIluminacao
      ? null
      : definicoesDePessoa(dePessoa, por, mapa, () => {
          const fios = tex && this._mapaDosFios(tex);
          if (fios) nossas.add(fios);
          return fios;
        });
    if (pessoa) this._haPessoas = true;
    const m = {
      id: this._nMateriais++,
      defines,
      pessoa,
      recorteSuave,
      semLuz: semIluminacao,
      ordem: Number(ordem) || 0,
      cor: new Float32Array(rgb),
      textura: tex,
      repetir,
      brilho,
      metal,
      emissivo,
      emissivoLinear,
      transparente,
      corte,
      duplaFace,
      superficie,
      vertice,
      fragmento,
      desloca,
      fundo,
      ferramenta,
      particulas,
      colado,
      uniforms,
      _programas: [null, null],
      nome,
      _doMotor: doMotor,
      _postos: postos,
      _nossas: nossas,
      _usado: false,
    };
    for (const t of nossas) t.usos = (t.usos ?? 0) + 1;
    this._lembrar(this._todosMateriais, m);
    this._materiaisPerdidos.register(m, { id: m.id, nossas });
    // compila já a variante sem ossos: os erros de GLSL aparecem onde o material é criado
    // (com compilarEmParalelo no arranque espera por pronto(), para não compilar a variante errada)
    if (!this.adiarShaders && (superficie || vertice || fragmento) && !(this.compilarEmParalelo && this._fotogramas === 0))
      this._programa(m, 0, true);
    return m;
  }

  // comOssos: o que a malha traz (Lote.ossatura): 0 nada, 1 ossos, 2 ossos e formas
  // `soPedir`: o programa pode ficar a compilar em paralelo; quem o vai usar já não passa isto e espera por ele
  _programa(
    m,
    comOssos,
    soPedir = false,
    troca = false,
    variante = this._variante,
    emParalelo = this.compilarEmParalelo,
  ) {
    variante = variantePara(m, variante);
    // ferramenta: true (a grelha do editor) desenha-se por inteiro em todos os modos
    if (m.ferramenta) variante &= ~(VARIANTE.LISO | VARIANTE.ARAME);
    // materiais sem luz ignoram variantes de iluminação, reduzindo compilações de shaders
    if (m.semLuz) {
      variante &= ~(
        VARIANTE.LEVE |
        VARIANTE.SONDAS |
        VARIANTE.LONGE |
        VARIANTE.LUZES |
        VARIANTE.CAUSTICAS |
        VARIANTE.ARREDORES |
        VARIANTE.MAPA_AMBIENTE |
        VARIANTE.REALISTA
      );
    }
    const i = Number(comOssos) + (troca ? 3 : 0) + variante * 6;
    const feito = m._programas[i];
    if (feito && !feito.morto) return soPedir ? feito : this._acabado(feito);
    const defines = [...m.defines];
    if (variante & VARIANTE.REALISTA) defines.push(...m.pessoa);
    if (comOssos) defines.push("OSSOS");
    if (comOssos === 2) defines.push("FORMAS");
    if (m.transparente) defines.push("TRANSPARENTE");
    if (troca) defines.push("TROCA");
    for (const nome in VARIANTE) if (variante & VARIANTE[nome]) defines.push(nome);
    // sem o código do jogo: um material com shader completo passa a ser desenhado pelo do motor
    if (variante & VARIANTE.LISO) return this._programaLiso(m, i, defines, soPedir, emParalelo);
    const completo = !!m.fragmento;
    const fs = completo ? fsProprio : fsMotor;
    const vs = completo && m.vertice ? vsProprio : vsMotor;
    const { jogo, nomes } = this._separar(
      m,
      defines,
      vs,
      fs,
      m.vertice,
      m.fragmento ?? m.superficie,
    );
    const p = (m._programas[i] = this._partilhado(
      vs(defines, jogo[0]),
      fs(defines, jogo[1]),
      m.nome ? `material «${m.nome}»` : completo ? "material do utilizador" : "material 3D",
      emParalelo,
      nomes,
    ));
    p.cobertura = !!(variante & VARIANTE.COBERTURA);
    let tem = this._programasDe.get(m._programas);
    if (!tem) {
      this._programasDe.set(m._programas, (tem = []));
      this._programasPerdidos.register(m._programas, tem);
    }
    tem.push(p);
    return soPedir && emParalelo ? p : this._acabado(p);
  }

  _programaLiso(m, i, defines, soPedir, emParalelo) {
    if (m.superficie || m.fragmento) defines.push("COM_CODIGO");
    const vertice = m.fragmento ? null : m.vertice;
    const { jogo, nomes } = this._separar(m, defines, vsMotor, fsMotor, vertice, null);
    const p = (m._programas[i] = this._partilhado(
      vsMotor(defines, jogo[0]),
      fsMotor(defines, null),
      m.nome ? `material «${m.nome}», liso` : "material liso",
      emParalelo,
      nomes,
    ));
    let tem = this._programasDe.get(m._programas);
    if (!tem) {
      this._programasDe.set(m._programas, (tem = []));
      this._programasPerdidos.register(m._programas, tem);
    }
    tem.push(p);
    return soPedir && emParalelo ? p : this._acabado(p);
  }

  // o código do jogo com os nomes que chocam com os do motor já trocados: { jogo: [vértices, fragmentos], nomes }
  _separar(m, defines, vs, fs, vertice, fragmento, outro = null) {
    if (!vertice && !fragmento) return { jogo: [vertice, fragmento], nomes: null };
    // num shader completo o motor só entra onde estiver o include
    const parte = (faz, inteiro, jogo) => ({
      motor: !inteiro
        ? faz(defines, "\n")
        : jogo.includes("#include <motor>")
          ? faz(defines, "#include <motor>")
          : "",
      jogo,
    });
    return separarNomes(
      [parte(vs, vs === vsProprio, vertice), parte(fs, fs === fsProprio, fragmento)],
      {
        defines,
        outro,
        publicos: PUBLICOS,
        ligados: LEITORES,
        dono: `material ${m.nome ? `«${m.nome}»` : `sem nome (nº ${m.id})`}`,
        temValor: (n) => Object.hasOwn(m.uniforms, n) && !m._postos.has(n),
      },
    );
  }

  // o mesmo código é um só programa, seja de quantos materiais for. usos: quantos lugares de materiais e de sombras o têm
  _partilhado(vs, fs, nome, emParalelo, nomes = null) {
    const chave = vs + "\0" + fs;
    let p = this._programasVivos.get(chave);
    if (!p) {
      p = programa(this.gl, vs, fs, nome, emParalelo);
      p.chave = chave;
      p.nomes = nomes;
      p.usos = p.fora = 0;
      p.porLigar = true;
      p.morto = false;
      this._programasVivos.set(chave, p);
      this._geridos.set(p.p, p);
      this.estatisticas.compilacoes = (this.estatisticas.compilacoes ?? 0) + 1;
    }
    this._reserva?.delete(p);
    p.usos++;
    return p;
  }

  // menos um a usar o programa; com zero sai da placa. Devolve true se saiu. Um jogo que chame gl.deleteProgram() também passa por aqui
  // guardar: foi o motor a varrer (troca de cena), e não o jogo a pedir. O programa fica de reserva.
  _devolver(p, guardar = false) {
    if (p.morto) return true;
    if (--p.usos > 0) return false;
    if (guardar) {
      this._guardarDeReserva(p);
      return false;
    }
    this._apagarPrograma(p);
    return true;
  }

  /** Fica na placa sem ninguém a usá-lo. Cheia a reserva, sai o que lá está há mais tempo. */
  _guardarDeReserva(p) {
    const reserva = (this._reserva ??= new Set());
    reserva.add(p);
    for (const velho of reserva) {
      if (reserva.size <= PROGRAMAS_DE_RESERVA) return;
      this._apagarPrograma(velho);
    }
  }

  _apagarPrograma(p) {
    this._reserva?.delete(p);
    p.morto = true;
    if (this._programasVivos.get(p.chave) === p) this._programasVivos.delete(p.chave);
    // apagar um programa que a placa ainda compila deixa um erro de WebGL: espera-se por ele
    if (p.porLigar) this.gl.getProgramParameter(p.p, this.gl.LINK_STATUS);
    p.largar();
    this.gl.deleteProgram(p.p);
  }

  _devolverTodos(tem, guardar = false) {
    for (const p of tem.splice(0))
      if (p.fora > 0) p.fora--;
      else this._devolver(p, guardar);
  }

  _largarSombras(id, guardar = false) {
    for (const k of ["-", "o", "f", "-t", "ot", "ft"]) {
      const p = this._programasSombra.get(k + id);
      if (p) {
        this._programasSombra.delete(k + id);
        this._devolver(p, guardar);
      }
    }
  }

  // o que a cena usa neste momento. Fora do modo LEVE, luzes, nevoeiro de altura, cáusticas e sombra de longe
  // ficam sempre prontos por uniforms (reduz até 16x o número de variantes e evita recompilações a meio do jogo).
  _varianteCerta() {
    if (this._modo) return MODOS[this._modo];
    const o = this._opcoesNivel();
    const s = this.sol;
    const leve = !o.ggx && o.amostras <= 4;
    if (this.luzes.size > 0) this._houveLuzes = true;
    return (
      (leve ? VARIANTE.LEVE : 0) |
      (this._sondas ? VARIANTE.SONDAS : 0) |
      (leve && this._houveLuzes ? VARIANTE.LUZES : 0) |
      (this._arredores?.ha ? VARIANTE.ARREDORES : 0) |
      (this.ambiente.mapa ? VARIANTE.MAPA_AMBIENTE : 0) |
      (leve && this.agua?.causticas > 0 && this._nivel !== "baixa" ? VARIANTE.CAUSTICAS : 0) |
      (leve && this.ar?.densidade > 0 ? VARIANTE.ALTURA : 0) |
      varianteDasPessoas(this) |
      (leve && s?.longe && s.sombra && s.intensidade > 0 && this._nivel !== "baixa" ? VARIANTE.LONGE : 0)
    );
  }

  _pedirVariante(v) {
    const lista = new Set();
    if (this._padrao) {
      lista.add(this._programa(this._padrao, 0, true, false, v, true));
      lista.add(this._programa(this._padrao, 1, true, false, v, true));
    }
    for (const l of this._ordem)
      if (l.n && !l.soSombra && l.material.visivel !== false)
        lista.add(this._programa(l.material, l.ossatura, true, l.troca, v, true));
    for (const mm of this._multiMalhas)
      if (mm.n && mm.material.visivel !== false)
        lista.add(this._programa(mm.material, 0, true, false, v, true));
    return { v, lista };
  }

  // quando a cena passa a usar outra coisa (uma luz, outro nível), os programas novos compilam ao lado e só entram quando estão todos prontos
  _escolherVariante() {
    const quer = this._varianteCerta();
    const gl = this.gl;
    if (this._fotogramas++ === 0) {
      this._variante = quer;
      return;
    }
    this._prepararEscondidos();
    let p = this._aCompilar;
    if (quer !== this._variante) {
      if (p?.v !== quer) p = this._aCompilar = this._pedirVariante(quer);
    }
    // há luzes apagadas no modo LEVE: prepara já a versão com luzes, para acenderem sem soluço
    else if (
      !p &&
      this._fotogramas === 90 &&
      !this._modo &&
      this.luzes.size &&
      (quer & VARIANTE.LEVE) &&
      !(quer & VARIANTE.LUZES)
    )
      p = this._aCompilar = this._pedirVariante(quer | VARIANTE.LUZES);
    if (!p) return;
    const ext = (this._extParalelo ??= gl.getExtension("KHR_parallel_shader_compile") || false);
    for (const x of p.lista) {
      if (x.morto) {
        p.lista.delete(x);
        continue;
      }
      if (
        x.porLigar &&
        ext &&
        !gl.isContextLost() &&
        !gl.getProgramParameter(x.p, ext.COMPLETION_STATUS_KHR)
      )
        continue;
      const novo = x.porLigar;
      this._acabado(x);
      p.lista.delete(x);
      if (novo && !ext) break; // sem a extensão, um por fotograma
    }
    if (p.lista.size) return;
    if (p.v === quer) {
      this._variante = quer;
      this._escondidos = null;
    }
    this._aCompilar = null;
  }

  /**
   * O que ainda não se vê (outro nível de detalhe, uma porta fechada) também vai precisar de um programa. Pede-se aqui,
   * um por fotograma e a compilar ao lado. Senão, compila no fotograma em que aparece, e o jogo encrava.
   */
  _prepararEscondidos() {
    if (this._modo || this._aCompilar || this._fotogramas < 60) return;
    this._extParalelo ??= this.gl.getExtension("KHR_parallel_shader_compile") || false;
    if (!this._extParalelo) return;
    this._escondidos ??= this._ordem.filter(
      (lote) => !lote.n && lote.usos > 0 && !lote.soSombra && lote.material.visivel !== false,
    );
    const lote = this._escondidos.pop();
    if (!lote || lote.morto) return;
    this._programa(lote.material, lote.ossatura, true, lote.troca, this._variante, true);
  }

  _acabado(p) {
    if (!p.porLigar || p.morto) return p;
    p.porLigar = false;
    // com erros não se partilha: cada material com este código tem de se queixar
    try {
      p.acabar();
    } catch (e) {
      this._programasVivos.delete(p.chave);
      throw e;
    }
    this._ligar(p);
    return p;
  }

  /**
   * Programa de cor de um grupo sem bloquear o fotograma quando compilarEmParalelo está ativo.
   * Enquanto a placa termina de compilar um material novo a meio do jogo, usa o shader base já pronto (se possível)
   * ou devolve null nesse fotograma, evitando travadas.
   * @param {object} material
   * @param {number} ossatura
   * @param {boolean} troca
   * @returns {object | null}
   */
  _programaSemParar(material, ossatura, troca) {
    if (!this.compilarEmParalelo || this._fotogramas <= 1) {
      return this._programa(material, ossatura, false, troca);
    }
    const p = this._programa(material, ossatura, true, troca, this._variante, true);
    if (!p.porLigar) return p;
    const gl = this.gl;
    this._extParalelo ??= gl.getExtension("KHR_parallel_shader_compile") || false;
    if (!this._extParalelo || gl.isContextLost()) return this._acabado(p);
    if (gl.getProgramParameter(p.p, this._extParalelo.COMPLETION_STATUS_KHR)) return this._acabado(p);
    // regista em _aCompilar para ser acompanhado por _escolherVariante() e por testes que esperam o fim da compilação
    (this._aCompilar ??= { v: this._variante, lista: new Set() }).lista.add(p);
    if (
      !material.vertice &&
      !material.fragmento &&
      !material.transparente &&
      this._padrao &&
      material !== this._padrao
    ) {
      const fb = this._programa(this._padrao, ossatura, true, troca, this._variante, true);
      if (!fb.porLigar) return fb;
    }
    return null;
  }

  /**
   * Arranque rápido em cenas com muitos materiais: põe `render.compilarEmParalelo = true` antes de criares os materiais
   * e, com a cena montada, faz `await render.pronto((p) => barra(p))` antes de `jogo.iniciar()`.
   * A placa compila materiais, sombras e pós-processamento HDR ao mesmo tempo, sem travar o primeiro fotograma.
   * `so(material)` limita a espera: devolve false nos materiais que só aparecem mais tarde (outra zona do jogo).
   * `render.adiarShaders = true` enquanto crias essa zona: os shaders dela só começam a compilar no `pronto()` seguinte.
   */
  async pronto(aoAvancar = null, so = null) {
    const gl = this.gl;
    const ext = gl.getExtension("KHR_parallel_shader_compile");
    const lista = new Set();
    const posLista = new Set();
    this._variante = this._varianteCerta();
    if (this._padrao) {
      lista.add(this._programa(this._padrao, 0, true, false, this._variante, true));
      lista.add(this._programa(this._padrao, 1, true, false, this._variante, true));
    }
    for (const l of this._ordem) {
      if (so && !so(l.material)) continue;
      if (!l.soSombra) lista.add(this._programa(l.material, l.ossatura, true, l.troca, this._variante, true));
      if (l.sombra && !l.material.transparente)
        lista.add(this._sombraDe(l.material, l.ossatura, true, l.troca));
    }
    for (const mm of this._multiMalhas) {
      if (so && !so(mm.material)) continue;
      lista.add(this._programa(mm.material, 0, true, false, this._variante, true));
      if (mm.sombra && !mm.material.transparente)
        lista.add(this._sombraDe(mm.material, 0, true, false));
    }
    // aquece também os shaders de acabamento HDR durante o carregamento, em vez de travar no 1.º fotograma
    const querHdr =
      this._opcoesNivel().hdr &&
      this._hdrPossivel &&
      this.mostrar !== "normais" &&
      this.acabamento &&
      !this._modo;
    if (querHdr) {
      this._pos ||= new Pos(gl, this.suave);
      for (const p of this._pos.programasPendentes()) posLista.add(p);
    }
    const total = lista.size + posLista.size;
    if (!total) {
      aoAvancar?.(1);
      return;
    }
    while (ext && (lista.size || posLista.size)) {
      for (const p of lista)
        if (
          p.morto ||
          gl.isContextLost() ||
          gl.getProgramParameter(p.p, ext.COMPLETION_STATUS_KHR)
        ) {
          lista.delete(p);
          this._acabado(p);
        }
      for (const p of posLista)
        if (gl.isContextLost() || gl.getProgramParameter(p.p, ext.COMPLETION_STATUS_KHR)) {
          posLista.delete(p);
          this._pos._pronto(p);
        }
      aoAvancar?.(1 - (lista.size + posLista.size) / total);
      if (lista.size || posLista.size) await new Promise((r) => setTimeout(r, 15));
    }
    // sem essa extensão cada programa bloqueia: um de cada vez, para o ecrã não congelar
    let t = performance.now();
    let feitos = 0;
    for (const p of lista) {
      this._acabado(p);
      feitos++;
      if (performance.now() - t < 10) continue;
      aoAvancar?.(feitos / total);
      await new Promise((r) => setTimeout(r, 0));
      t = performance.now();
    }
    for (const p of posLista) {
      this._pos._pronto(p);
      feitos++;
      if (performance.now() - t < 10) continue;
      aoAvancar?.(feitos / total);
      await new Promise((r) => setTimeout(r, 0));
      t = performance.now();
    }
    aoAvancar?.(1);
  }

  _ligar(p) {
    const gl = this.gl;
    const bloco = gl.getUniformBlockIndex(p.p, "Frame");
    if (bloco !== gl.INVALID_INDEX) gl.uniformBlockBinding(p.p, bloco, 0);
    gl.useProgram(p.p);
    for (const nome in UNIDADES) gl.uniform1i(p.u(nome), UNIDADES[nome]);
  }

  // programa de profundidade: partilhado por todos os materiais sem vertice() próprio
  _sombraDe(m, comOssos, soPedir = false, troca = false) {
    const vertice = m.fragmento ? null : m.vertice;
    const chave = "-of"[comOssos] + (troca ? "t" : "") + (vertice ? m.id : "");
    let p = this._programasSombra.get(chave);
    if (!p || p.morto) {
      const defines = [["OSSOS", "FORMAS"].slice(0, comOssos), troca ? "TROCA" : []].flat();
      const { jogo, nomes } = this._separar(
        m,
        defines,
        vsSombra,
        fsSombra,
        vertice,
        null,
        m.superficie,
      );
      p = this._partilhado(
        vsSombra(defines, jogo[0]),
        fsSombra(troca ? ["TROCA"] : []),
        m.nome && vertice ? `sombra do material «${m.nome}»` : "sombra 3D",
        soPedir,
        nomes,
      );
      p.sombra = vertice ? "do material" : "de todos";
      this._programasSombra.set(chave, p);
    }
    return soPedir ? p : this._acabado(p);
  }

  /**
   * O programa de sombra de um grupo, sem parar o jogo: enquanto a placa o compila, devolve null, o grupo fica sem sombra
   * e os mapas guardados refazem-se no fotograma seguinte. O primeiro fotograma espera: ainda não há nada no ecrã.
   * @param {object} material
   * @param {number} ossatura Ver Lote.ossatura.
   * @param {boolean} troca
   * @returns {object | null}
   */
  _sombraSemParar(material, ossatura, troca) {
    const p = this._sombraDe(material, ossatura, true, troca);
    if (!p.porLigar) return p;
    const gl = this.gl;
    this._extParalelo ??= gl.getExtension("KHR_parallel_shader_compile") || false;
    const esperar = !this._extParalelo || this._fotogramas <= 1 || gl.isContextLost();
    if (!esperar && !gl.getProgramParameter(p.p, this._extParalelo.COMPLETION_STATUS_KHR)) {
      this._sombraAntes.mapa = null;
      this._sombraLongeVelha = true;
      return null;
    }
    return this._acabado(p);
  }

  // devolve os programas, as sombras e as texturas que o motor fez para ele. Se voltar a ser usado, tudo se refaz
  _largarMaterial(m, guardar = false) {
    this._devolverTodos(this._programasDe.get(m._programas) ?? [], guardar);
    m._programas = [null, null];
    this._largarSombras(m.id, guardar);
    if (m._nossas.soltas) return;
    m._nossas.soltas = true;
    for (const t of m._nossas) if (--t.usos <= 0) this._tirarDaPlaca(t);
  }

  /**
   * Devolve à placa gráfica um material que já não vais usar: os programas e as texturas feitas a partir das imagens dele, se mais nenhum
   * material os usar. Os objetos com este material deixam de existir. O que fizeste com render.textura() é teu: render.libertarTextura(t).
   */
  libertarMaterial(m) {
    if (!m?._programas || m === this._padrao) return;
    this._tirarLotes((l) => l.material === m);
    for (const mm of [...this._multiMalhas]) if (mm.material === m) mm.remover();
    this._largarMaterial(m);
  }

  _materialGltf(g, mapas = false, extras = null) {
    let cache = mapas ? this._materiaisGltfMapas : this._materiaisGltf;
    if (extras) {
      const k = JSON.stringify([mapas, extras]);
      const t = (this._materiaisGltfExtras ||= new Map());
      cache = t.get(k);
      if (!cache) t.set(k, (cache = new WeakMap()));
    }
    let m = cache.get(g);
    if (!m) {
      cache.set(
        g,
        (m = this.material({
          ...extras,
          ...(mapas && !g.semLuz
            ? {
                normais: g.imagemNormais,
                forcaNormais: g.forcaNormais,
                rugosidade: g.imagemRugosidade,
                metal: g.metal,
                mapaMetal: g.imagemRugosidade ? "rugosidade" : null,
                oclusao: g.imagemOclusao,
                forcaOclusao: g.forcaOclusao,
              }
            : null),
          mapaEmissivo: g.imagemEmissiva,
          corLinear: g.corLinear,
          textura: g.imagem,
          brilho: g.brilho,
          emissivoLinear: g.emissivoLinear,
          transparente: g.transparente,
          corte: g.corte,
          duplaFace: g.duplaFace,
          semLuz: !!g.semLuz,
          nome: g.nome || "",
        })),
      );
    }
    return m;
  }
}
