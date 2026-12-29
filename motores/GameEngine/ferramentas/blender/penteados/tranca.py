"""A trança de três pernas, feita com contas: cada perna passa à vez por cima das outras duas."""
import numpy as np

from . import fios as contas

PERNAS = 3


def _desenho(meio, tranca):
    """Quanto a trança já afinou em cada ponto da linha do meio, e em que volta vai."""
    andado = contas.percurso(meio[None])[0]
    parte = andado / andado[-1]
    magra = 1 - (1 - tranca["afina"]) * parte
    # mais fina, também dá voltas mais curtas: os gomos ficam sempre com a mesma forma
    passos = np.diff(andado) / (tranca["volta"] * (magra[1:] + magra[:-1]) / 2)
    return andado, magra, np.concatenate([[0.0], np.cumsum(passos)]) * 2 * np.pi


def _pernas(meio, lados, magra, fase, tranca):
    """Para cada perna: a linha do meio dela, e os dois eixos do seu corte (largura e espessura)."""
    largura, para_tras = lados[:, 0], lados[:, 1]
    feitas = []
    for numero in range(PERNAS):
        daqui = fase + numero * 2 * np.pi / PERNAS
        # um oito deitado: por cima vai de fora para dentro, e é isso que faz os «V» da trança
        de_lado = np.sin(daqui) * tranca["abre"] * magra
        de_cima = -np.sin(2 * daqui) * tranca["cruza"] * magra
        linha = meio + largura * de_lado[:, None] + para_tras * de_cima[:, None]
        ao_longo = contas.direcao(np.gradient(linha, axis=0))
        atravessado = contas.direcao(np.cross(ao_longo, para_tras))
        feitas.append((linha, atravessado, contas.direcao(np.cross(atravessado, ao_longo))))
    return feitas


def entrancar(meio, lados, disco, tranca, acaso):
    """Os fios da trança, do elástico à ponta: (fios, pontos do meio, 3).

    meio: a linha por onde a trança cai. lados: em cada ponto, o eixo da largura e o que aponta para longe das costas.
    disco: o lugar de cada fio no elástico, num disco de raio 1.
    tranca: "volta" (o comprimento de um cruzamento completo), "abre" e "cruza" (quanto cada perna sai do meio, para o
    lado e para cima), "largura" e "grossura" (meia perna), "afina" (o tamanho na ponta), "pincel" e "pincel_abre".
    """
    andado, magra, fase = _desenho(meio, tranca)
    pernas = _pernas(meio, lados, magra, fase, tranca)
    # quem chega pela esquerda vai para a perna que começa à esquerda: nenhum fio atravessa o elástico
    da_esquerda = np.argsort([linha[0] @ lados[0, 0] for linha, _, _ in pernas])
    ordem = np.argsort(np.argsort(disco[:, 0], kind="stable"), kind="stable")
    qual = da_esquerda[ordem * PERNAS // len(disco)]
    angulo = acaso.uniform(0, 2 * np.pi, len(disco))
    raio = np.sqrt(acaso.uniform(0, 1, len(disco)))
    no_corte = np.stack([np.cos(angulo) * raio * tranca["largura"], np.sin(angulo) * raio * tranca["grossura"]], 1)
    feitos = np.empty((len(disco), len(meio), 3))
    for numero, (linha, atravessado, para_cima) in enumerate(pernas):
        meus = no_corte[qual == numero]
        feitos[qual == numero] = (linha + meus[:, 0, None, None] * (atravessado * magra[:, None])
                                  + meus[:, 1, None, None] * (para_cima * magra[:, None]))
    return _atar(feitos, meio, lados, disco, andado, tranca)


def _atar(fios, meio, lados, disco, andado, tranca):
    """Aperta a trança perto da ponta, como com um elástico, e solta daí para baixo um pincel."""
    no = andado[-1] - tranca["pincel"]
    solto = contas.degrau(andado, no - 0.022, no)
    abre = 0.0035 + (tranca["pincel_abre"] - 0.0035) * contas.degrau(andado, no, no + tranca["pincel"] * 0.6)
    pincel = meio + np.einsum("fe,pec,p->fpc", disco, lados, abre)
    return fios * (1 - solto)[None, :, None] + pincel * solto[None, :, None]
