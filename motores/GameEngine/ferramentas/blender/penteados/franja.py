"""A franja: os fios da frente caem sobre a testa e cortam-se à altura das sobrancelhas."""
import numpy as np

from . import fios as contas, pentear

TIPOS = ("direita", "lado")
FUNDO = 0.046  # quanto a franja entra pela cabeça dentro, a meio
ABERTURA = 50  # até que ângulo vai para cada lado, em graus


def _atras_da_franja(raizes):
    """Quantos metros a raiz está para trás da franja (negativo: é da franja). É um triângulo, mais fundo a meio."""
    return raizes.margem - FUNDO * (1 - (raizes.angulo / ABERTURA) ** 2)


def quais(raizes):
    """As guias que são da franja."""
    return (raizes.angulo < ABERTURA) & (_atras_da_franja(raizes) < 0)


def ao_pe(raizes):
    """1 logo atrás da franja, 0 a três centímetros dela: esses fios saem um pouco para a frente e tapam a costura."""
    return (1 - contas.degrau(_atras_da_franja(raizes), 0.0, 0.03)) * (1 - contas.degrau(raizes.angulo, 40, 60))


def aparar(pessoa, fios, acaso):
    """O comprimento de cada fio, com a tesoura passada por cima dos olhos.

    As guias já param nas sobrancelhas, mas os fios entre elas e os que as madeixas puxam desciam até aos olhos.
    Só corta os fios curtos: os compridos que passam ao lado da cara não são da franja.
    """
    andado = contas.percurso(fios)
    # cada um à sua altura: senão via-se o corte a direito
    limite = pessoa.olhos + 0.0145 + np.abs(acaso.normal(0, 0.004, len(fios)))
    nos_olhos = (np.abs(fios[..., 0]) < 0.047) & (fios[..., 2] < limite[:, None]) & (fios[..., 1] < pessoa.centro[1])
    corta = nos_olhos.any(axis=1) & (andado[:, -1] < 0.16)
    onde = np.maximum(nos_olhos.argmax(axis=1) - 1, 1)
    return np.where(corta, andado[np.arange(len(fios)), onde], andado[:, -1])


def pentear_franja(pessoa, corpo, raizes, tipo, acaso):
    """O caminho de cada guia, como se todas fossem da franja: (guias, 48, 3)."""
    quantas = len(raizes.pontos)
    de_lado = 1.1 if tipo == "lado" else 0.05
    para_a_frente = np.stack([raizes.lado * de_lado, np.full(quantas, -1.0), np.full(quantas, -0.35)], axis=1)
    camada = acaso.uniform(0.4, 1.0, quantas)

    def rumo(pontos, _):
        desceu = contas.degrau(-pessoa.acima_da_linha(pontos), -0.030, -0.004)[:, None]
        # na têmpora deixa de ir para o lado e desce com o resto do cabelo: senão as pontas abriam-se no ar
        vai = raizes.lado * de_lado * (1 - contas.degrau(pessoa.angulo(pontos), 28, 50))
        para_baixo = np.stack([vai, np.full(quantas, 0.05), np.full(quantas, -1.0)], axis=1)
        # assenta na testa: as pontas não ficam no ar
        a_mais = contas.degrau(corpo.distancia(pontos), 0.006, 0.016)[:, None]
        return para_a_frente * (1 - desceu) + para_baixo * desceu - corpo.subida(pontos) * a_mais * 1.4

    def folga(percorrido):
        return 0.0015 + 0.0055 * camada * contas.degrau(np.array(percorrido), 0.0, 0.03)

    caminho = pentear.crescer(corpo, raizes, rumo, folga, 0.15, 0.6, 0.45)
    if tipo == "lado":
        # por cima das sobrancelhas à frente dos olhos, e comprida só na têmpora
        fim = np.abs(caminho[:, 20, 0])
        bainha = pessoa.sobrancelha + 0.008 - 0.006 * contas.degrau(fim, 0.01, 0.03)
        bainha = bainha - 0.035 * contas.degrau(fim, 0.048, 0.060)
    else:
        bainha = pessoa.sobrancelha + 0.001 - 0.012 * (raizes.angulo / ABERTURA) ** 2
    bainha = bainha + acaso.normal(0, 0.0015, quantas)
    return contas.iguais(contas.alisar(caminho, 2), 48, pentear.ate_a_bainha(caminho, bainha, 0.15))
