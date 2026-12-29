"""As ondas largas do cabelo ondulado: vizinhos ondulam juntos, e por isso veem-se ondas e não cordões torcidos."""
import numpy as np

from . import fios as contas


def ondular(fios, centro, ondas, quanto, acaso):
    """Curva os fios para um lado e para o outro, e para fora e para dentro.

    ondas: "comprimento" de uma onda, "para_o_lado" e "para_fora" (metros), "comeca" e "cheia" (a que distância da
    raiz a onda começa e fica inteira) e "desacerto" (em voltas: quanto as ondas mudam de uma zona para outra).
    quanto: a força da onda em cada ponto, de 0 a 1.
    """
    andado = contas.percurso(fios)
    ao_longo = contas.direcao(np.gradient(fios, axis=1))
    # para fora da cabeça; do pescoço para baixo, para fora do corpo
    para_fora = fios - centro
    para_fora[..., 2] = np.maximum(para_fora[..., 2], 0)
    para_o_lado = contas.direcao(np.cross(ao_longo, para_fora))
    para_fora = contas.direcao(np.cross(para_o_lado, ao_longo))
    voltas = (andado - _onde_passa(fios, andado, centro[2])[:, None]) / ondas["comprimento"]
    voltas = voltas + _por_zonas(fios[:, 0], acaso)[:, None] * ondas["desacerto"]
    voltas = voltas + acaso.normal(0, 0.03, len(fios))[:, None]
    fase = voltas * 2 * np.pi
    forca = contas.degrau(andado, ondas["comeca"], ondas["cheia"]) * quanto
    forca = forca * acaso.uniform(0.8, 1.1, len(fios))[:, None]
    lado = np.sin(fase) * forca * ondas["para_o_lado"]
    fora = np.sin(fase + 1.3) * forca * ondas["para_fora"]
    return fios + para_o_lado * lado[..., None] + para_fora * fora[..., None]


def _onde_passa(fios, andado, altura):
    """A distância da raiz a que cada fio desce abaixo de `altura`: é daí que se contam as ondas.

    Contadas da raiz ou da ponta, fios vizinhos de camadas diferentes ficavam desencontrados e as ondas apagavam-se.
    """
    abaixo = fios[..., 2] < altura
    primeiro = np.where(abaixo.any(axis=1), abaixo.argmax(axis=1), fios.shape[1] - 1)
    linhas = np.arange(len(fios))
    return andado[linhas, primeiro] - (altura - fios[linhas, primeiro, 2])


def _por_zonas(raizes, acaso):
    """Um número de -1 a 1 que muda devagar pela cabeça: raízes vizinhas têm quase o mesmo."""
    soma = np.zeros(len(raizes))
    for tamanho, peso in ((0.11, 0.6), (0.045, 0.4)):
        for _ in range(3):
            rumo = contas.direcao(acaso.normal(size=3))
            soma += np.sin(raizes @ rumo * 2 * np.pi / tamanho + acaso.uniform(0, 2 * np.pi)) * peso / 2
    return np.clip(soma, -1, 1)
