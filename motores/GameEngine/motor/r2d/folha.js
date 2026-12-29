// Folhas de sprites animadas, no formato que a ferramenta "sprites" gera.

export class Folha {
  /** const folha = new Folha(jogo.render, imagem, dadosJson, imagemNormais) */
  constructor(desenho, imagem, dados, normais = null, opcoes = {}) {
    this.desenho = desenho;
    this.dados = dados;
    this.tex = desenho.textura(imagem, { normais, ...opcoes });
    this._quadro = [0, 0, dados.largura, dados.altura];
    this._ancora = [dados.apoio?.[0] ?? 0.5, 1 - (dados.apoio?.[1] ?? 1)];
  }

  duracao(animacao) {
    const a = this._anim(animacao);
    return a.quadros / a.fps;
  }

  _anim(nome) {
    const a = this.dados.animacoes[nome];
    if (!a)
      throw new Error(
        `animação "${nome}" não existe. Há: ${Object.keys(this.dados.animacoes).join(", ")}`,
      );
    return a;
  }

  /** Índice da direção mais próxima. direcao: graus (0 = direita, 90 = cima, 270 = para a câmara) ou [dx, dy]. */
  indiceDirecao(direcao) {
    const graus = Array.isArray(direcao)
      ? (Math.atan2(direcao[1], direcao[0]) * 180) / Math.PI
      : direcao;
    let melhor = 0;
    let dif = Infinity;
    this.dados.direcoes.forEach((d, i) => {
      const e = Math.abs(((((d - graus) % 360) + 540) % 360) - 180);
      if (e < dif) {
        dif = e;
        melhor = i;
      }
    });
    return melhor;
  }

  /**
   * desenhar("andar", tempoEmSegundos, x, y, { direcao: 0, altura: 1.5 })
   * (x, y) é o ponto de apoio (os pés). altura: altura do quadro no mundo.
   */
  desenhar(animacao, tempo, x, y, { direcao = 270, altura = null, ...opcoes } = {}) {
    const a = this._anim(animacao);
    const d = this.dados;
    let i = Math.floor(tempo * a.fps);
    i = a.ciclo
      ? ((i % a.quadros) + a.quadros) % a.quadros
      : Math.min(a.quadros - 1, Math.max(0, i));
    const h = altura ?? d.altura / d.pixelsPorUnidade;
    this._quadro[0] = i * d.largura;
    this._quadro[1] = a.linhas[this.indiceDirecao(direcao)] * d.altura;
    this.desenho.sprite(this.tex, x, y, (h * d.largura) / d.altura, h, {
      quadro: this._quadro,
      ancora: this._ancora,
      ...opcoes,
    });
  }
}
