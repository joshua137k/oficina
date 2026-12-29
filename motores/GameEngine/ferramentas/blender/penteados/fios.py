"""Contas com muitos fios de uma vez, em numpy: comprimentos, pontos a distâncias iguais, alisar, ao acaso."""
import numpy as np


def direcao(vetores):
    """Os vetores com comprimento 1."""
    return vetores / np.maximum(np.linalg.norm(vetores, axis=-1, keepdims=True), 1e-9)


def degrau(valores, de, ate):
    """0 antes de `de`, 1 depois de `ate`, e uma subida suave entre os dois."""
    parte = np.clip((valores - de) / (ate - de), 0, 1)
    return parte * parte * (3 - 2 * parte)


def percurso(fios):
    """A distância de cada ponto à raiz, medida ao longo do fio."""
    passos = np.linalg.norm(np.diff(fios, axis=1), axis=2)
    return np.concatenate([np.zeros((len(fios), 1)), np.cumsum(passos, axis=1)], axis=1)


def iguais(fios, quantos, comprimentos=None):
    """Os mesmos fios com `quantos` pontos a distâncias iguais. `comprimentos` corta-os (em metros)."""
    andado = percurso(fios)
    total = andado[:, -1]
    if comprimentos is not None:
        total = np.minimum(total, comprimentos)
    return no_percurso(fios, andado, total[:, None] * np.linspace(0, 1, quantos)[None])


def no_percurso(fios, andado, pedidos):
    """O sítio de cada fio às distâncias `pedidos` da raiz (em metros). `andado` é o `percurso` dos fios."""
    # uma pesquisa só para todos os fios: cada fio fica no seu pedaço de uma régua comprida
    regua = andado[:, -1].max() + 1.0
    desvio = np.arange(len(fios))[:, None] * regua
    lugar = np.searchsorted((andado + desvio).ravel(), (pedidos + desvio).ravel(), side="right") - 1
    lugar = lugar.reshape(pedidos.shape) - np.arange(len(fios))[:, None] * fios.shape[1]
    lugar = np.clip(lugar, 0, fios.shape[1] - 2)
    antes = np.take_along_axis(andado, lugar, axis=1)
    depois = np.take_along_axis(andado, lugar + 1, axis=1)
    parte = np.clip((pedidos - antes) / np.maximum(depois - antes, 1e-9), 0, 1)[..., None]
    inicio = np.take_along_axis(fios, lugar[..., None], axis=1)
    fim = np.take_along_axis(fios, lugar[..., None] + 1, axis=1)
    return inicio + (fim - inicio) * parte


def cordas_iguais(fios, quantos, voltas=6):
    """Como `iguais`, mas a contar a direito de um ponto ao seguinte, que é a distância que o motor vê.

    Num caracol a linha a direito é mais curta do que o fio entre os dois pontos, e a diferença muda com a curva.
    Os pontos ficam em cima do fio dado: só escorregam ao longo dele.
    """
    andado = percurso(fios)
    parte = np.tile(np.linspace(0, 1, quantos), (len(fios), 1))
    for _ in range(voltas):
        pontos = no_percurso(fios, andado, parte * andado[:, -1:])
        cordas = percurso(pontos)
        certo = cordas / np.maximum(cordas[:, -1:], 1e-9)
        parte = interpolar(np.linspace(0, 1, quantos), certo, parte)
    pontos = no_percurso(fios, andado, parte * andado[:, -1:])
    # num caracol mais apertado do que o passo, a conta de cima salta de um lado para o outro e não acerta
    passos = np.linalg.norm(np.diff(pontos, axis=1), axis=2)
    maus = passos.max(axis=1) > passos.min(axis=1) * 1.15
    if maus.any():
        pontos[maus] = _a_compasso(fios[maus], quantos)
    return pontos


def _a_compasso(fios, quantos, tentativas=12):
    """Pontos a distâncias iguais, um de cada vez, como quem mede com um compasso: devagar, mas acerta sempre.

    Procura o maior passo com que todos os pontos cabem no fio. A ponta pode ficar mais curta, menos do que um passo.
    """
    maior = percurso(fios)[:, -1] / (quantos - 1)
    menor = maior * 0.1
    melhor, _ = _andar(fios, quantos, menor)
    for _ in range(tentativas):
        passo = (menor + maior) / 2
        pontos, coube = _andar(fios, quantos, passo)
        melhor[coube] = pontos[coube]
        menor = np.where(coube, passo, menor)
        maior = np.where(coube, maior, passo)
    return melhor


def _andar(fios, quantos, passo):
    """Dá `quantos - 1` passos ao longo de cada fio, todos com `passo` metros a direito. Diz também em quais coube."""
    linhas = np.arange(len(fios))
    ordem = np.arange(fios.shape[1])[None]
    pontos = np.repeat(fios[:, :1], quantos, axis=1)
    aqui = fios[:, 0]
    seguinte = np.ones(len(fios), dtype=int)  # o primeiro ponto do fio que ainda está para a frente
    coube = np.ones(len(fios), dtype=bool)
    for numero in range(1, quantos):
        longe = np.linalg.norm(fios - aqui[:, None], axis=2)
        passou = (longe >= passo[:, None]) & (ordem >= seguinte[:, None])
        coube &= passou.any(axis=1)
        chega = passou.argmax(axis=1)
        inicio = np.where((chega == seguinte)[:, None], aqui, fios[linhas, chega - 1])
        aqui = np.where(coube[:, None], _cruzar(inicio, fios[linhas, chega], aqui, passo), aqui)
        seguinte = np.where(coube, chega, seguinte)
        pontos[:, numero] = aqui
    return pontos, coube


def _cruzar(inicio, fim, centro, raio):
    """Onde o bocado de `inicio` a `fim` sai da esfera à volta de `centro`."""
    lado = fim - inicio
    do_centro = inicio - centro
    a = np.maximum((lado * lado).sum(axis=1), 1e-18)
    b = (do_centro * lado).sum(axis=1)
    c = (do_centro * do_centro).sum(axis=1) - raio * raio
    parte = (-b + np.sqrt(np.maximum(b * b - a * c, 0))) / a
    return inicio + lado * np.clip(parte, 0, 1)[:, None]


def interpolar(pedidos, onde, valores):
    """`np.interp` para muitas linhas: em cada uma, `onde` cresce de 0 a 1 e `valores` é o que lá está."""
    linhas = np.arange(len(onde))[:, None]
    # as linhas umas a seguir às outras, com um intervalo entre elas, para uma pesquisa só
    regua = (onde + linhas * 2).ravel()
    tudo = (pedidos[None] + linhas * 2).ravel()
    return np.interp(tudo, regua, valores.ravel()).reshape(len(onde), -1)


def alisar(fios, vezes):
    """Tira os bicos: cada ponto vai para perto da média dos vizinhos. A raiz e a ponta ficam."""
    fios = fios.copy()
    for _ in range(vezes):
        fios[:, 1:-1] = fios[:, 1:-1] * 0.5 + (fios[:, :-2] + fios[:, 2:]) * 0.25
    return fios


def os_mais_perto(pontos, sitios, quantos, castigo=None):
    """Para cada ponto, os `quantos` sítios mais perto e a distância. `castigo(inicio, fim)` afasta pares."""
    quais = np.empty((len(pontos), quantos), dtype=np.int64)
    longe = np.empty((len(pontos), quantos))
    for inicio in range(0, len(pontos), 4000):
        parte = pontos[inicio:inicio + 4000]
        distancias = np.linalg.norm(parte[:, None] - sitios[None], axis=2)
        if castigo:
            distancias = distancias + castigo(inicio, inicio + len(parte))
        ordem = np.argsort(distancias, axis=1, kind="stable")[:, :quantos]
        quais[inicio:inicio + len(parte)] = ordem
        longe[inicio:inicio + len(parte)] = np.take_along_axis(distancias, ordem, axis=1)
    return quais, longe


def castigo_da_risca(fios, guias, risca):
    """Para `os_mais_perto`: uma guia do outro lado da risca conta como se estivesse 5 cm mais longe."""
    if risca is None:
        return None

    def castigo(inicio, fim):
        lado = (fios[inicio:fim, 0, 0] >= risca)[:, None] != (guias[:, 0, 0] >= risca)[None]
        return np.where(lado, 0.05, 0.0)

    return castigo


def pesos_em_bytes(distancias):
    """Três distâncias em três pesos de 0 a 255 que somam sempre 255."""
    pesos = 1 / np.maximum(distancias, 1e-4) ** 2
    pesos = pesos / pesos.sum(axis=1, keepdims=True) * 255
    inteiros = np.floor(pesos).astype(np.int64)
    falta = 255 - inteiros.sum(axis=1)
    inteiros[np.arange(len(pesos)), np.argmax(pesos, axis=1)] += falta
    return inteiros
