// As imagens de trabalho de uma parte do ecrã que não tem o tamanho das outras (um mapa num canto).
// O desenho só guarda um jogo delas. Com dois tamanhos no mesmo fotograma fazia-as de novo a cada um:
// por isso cada tamanho a mais tem as suas, que entram antes de desenhar e saem a seguir.

/** O que o desenho e os seus ajudantes guardam com o tamanho da imagem, e o valor de quando está vazio. */
const GUARDADOS = [
  {
    dono: (render) => render,
    vazio: () => ({
      _fbo: null,
      _fboCena: null,
      _fboCena2: null,
      _rbCor: null,
      _rbFundo: null,
      _cena: null,
      _cena2: null,
      _fundoCena: null,
      _largura: 0,
      _altura: 0,
      _espelho: null,
    }),
  },
  {
    dono: (render) => render._pos,
    vazio: () => ({
      l: 0,
      a: 0,
      alvos: [],
      fboCena: null,
      soCor: null,
      rbs: [],
      cena: null,
      fundo: null,
      oclusao: null,
      raios: null,
      halo: [],
    }),
  },
  {
    dono: (render) => render._volumes,
    vazio: () => ({ _alvo: null, _alvoEspelho: null, _copia: null }),
  },
  { dono: (render) => render._liquidos, vazio: () => ({ telas: null }) },
  { dono: (render) => render._lente, vazio: () => ({ telas: null }) },
];

/** As imagens de um tamanho. */
export class ImagensDoTamanho {
  /** @param {object} render O Desenho3D. */
  constructor(render) {
    /** @type {object} */
    this.render = render;
    /** @type {object[]} O que está de fora agora: as destas, ou as do tamanho principal. */
    this.fora = GUARDADOS.map(({ vazio }) => vazio());
  }

  /** Troca as do desenho por estas. Chamada outra vez, destroca. */
  trocar() {
    GUARDADOS.forEach(({ dono }, i) => {
      const objeto = dono(this.render);
      if (!objeto) return;
      const guardado = this.fora[i];
      for (const nome of Object.keys(guardado)) {
        [objeto[nome], guardado[nome]] = [guardado[nome], objeto[nome]];
      }
    });
  }

  /**
   * Desenha com estas imagens.
   * @param {() => void} desenhar
   */
  usar(desenhar) {
    this.trocar();
    try {
      desenhar();
    } finally {
      this.trocar();
    }
  }

  /** Larga-as da placa. */
  apagar() {
    this.usar(() => {
      const { render } = this;
      const { gl } = render;
      render._largarAlvos();
      render._largarEspelho();
      render._pos?.apagar();
      render._volumes?.apagarTelas();
      render._liquidos?.apagarTelas();
      render._lente?.apagarTelas();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    });
    this.fora = GUARDADOS.map(({ vazio }) => vazio());
  }
}
