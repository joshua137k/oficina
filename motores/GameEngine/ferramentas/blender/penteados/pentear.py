"""Penteia as guias: faz cada uma crescer do couro cabeludo, passo a passo, como o cabelo cai de verdade."""
import numpy as np

from . import fios as contas, franja

PASSO = 0.004  # cada passo do fio, em metros
BAIXO = np.array([0.0, 0.0, -1.0])


class Raizes:
    """De onde sai cada guia, e em que zona da cabeça está."""

    def __init__(self, pessoa, pontos, normais, risca):
        self.pontos = pontos
        self.normais = normais
        self.lado = np.where(pontos[:, 0] >= (risca or 0.0), 1.0, -1.0)
        self.angulo = pessoa.angulo(pontos)
        alto = (pontos[:, 2] - pessoa.olhos) / pessoa.altura
        # 0 na nuca e nas orelhas, 1 no cimo da cabeça: é a camada, porque quem nasce em cima cai por fora
        self.alto = np.clip((alto + 0.5) / 1.45, 0, 1)
        self.cimo = contas.degrau(alto, 0.45, 0.85)
        self.frente = contas.degrau(-(pontos[:, 1] - pessoa.centro[1]), 0.0, 0.07)
        self.margem = pessoa.acima_da_linha(pontos)


def crescer(corpo, raizes, rumo, folga, comprimento, inercia=0.75, levantar=0.5, parar=None):
    """Faz crescer todas as guias ao mesmo tempo.

    rumo(pontos, percorrido) dá a direção que o cabelo quer; folga(percorrido) a distância a que passa do corpo.
    """
    pontos = raizes.pontos.copy()
    sentido = contas.direcao(raizes.normais * levantar + contas.direcao(rumo(pontos, 0.0)))
    caminho = [pontos]
    for numero in range(1, int(np.ceil(comprimento / PASSO)) + 1):
        percorrido = numero * PASSO
        querer = contas.direcao(rumo(pontos, percorrido))
        fora = corpo.subida(pontos)
        minimo = folga(percorrido)
        encostado = np.clip(1 - (corpo.distancia(pontos) - minimo) / 0.008, 0, 1)
        contra = np.minimum((querer * fora).sum(axis=1), 0) * encostado
        querer = contas.direcao(querer - fora * contra[:, None])
        sentido = contas.direcao(sentido * inercia + querer * (1 - inercia))
        seguinte = pontos + sentido * PASSO
        falta = np.maximum(minimo - corpo.distancia(seguinte), 0)
        seguinte = seguinte + fora * np.minimum(falta, PASSO)[:, None] * 0.7
        sentido = contas.direcao(seguinte - pontos)
        if parar is not None:
            sentido = np.where(parar(pontos)[:, None], 0.0, sentido)
        pontos = pontos + sentido * PASSO
        caminho.append(pontos)
    return np.stack(caminho, axis=1)


def ate_a_bainha(caminho, bainha, maximo):
    """O comprimento de cada guia: até passar a altura da `bainha`, e nunca mais do que `maximo`."""
    passou = caminho[:, :, 2] < bainha[:, None]
    primeiro = np.where(passou.any(axis=1), passou.argmax(axis=1), caminho.shape[1] - 1)
    return np.minimum(np.maximum(primeiro, 4) * PASSO, maximo)


def _da_risca_e_da_coroa(pessoa, raizes, estilo):
    """Para onde o cabelo sai da cabeça: à frente foge da risca, atrás abre-se à volta da coroa."""
    coroa = np.array([estilo.get("risca") or 0.0, pessoa.centro[1] + 0.035])
    quantas = len(raizes.pontos)
    a_volta = contas.direcao(raizes.pontos[:, :2] - coroa)
    atras = np.concatenate([a_volta * [0.45, 0.6], np.full((quantas, 1), -0.9)], axis=1)
    quanto = contas.degrau(coroa[1] - raizes.pontos[:, 1], -0.03, 0.09)[:, None]
    # atrás, o que nasce ao pé da risca deita-se todo para o mesmo lado e tapa-a. Só bem atrás: mais à frente isto
    # anulava o rumo para o lado, e a madeixa seguia em frente e caía pela cara
    so_atras = 1 - contas.degrau(quanto[:, 0], 0.02, 0.25)
    atras[:, 0] += 0.4 * np.exp(-((raizes.pontos[:, 0] - coroa[0]) / 0.02) ** 2) * so_atras
    # à frente sai da risca para o lado, por cima dos cantos da testa, e só depois desce: é o que emoldura a cara
    para_tras = estilo.get("para_tras", 0.05) + 0.15 * (1 - contas.degrau(raizes.margem, 0.0, 0.02))
    if estilo.get("franja"):
        para_tras = para_tras - 0.9 * franja.ao_pe(raizes)
    a_frente = np.stack([raizes.lado * estilo.get("para_o_lado", 0.9), para_tras, np.full(quantas, -0.5)], axis=1)
    return a_frente * quanto + atras * (1 - quanto)


def na_cara(pessoa, pontos):
    """1 no meio da cara, 0 fora dela. Na testa é mais estreita: o cabelo pode tapar-lhe os cantos."""
    abaixo = contas.degrau(-pessoa.acima_da_linha(pontos), 0.0, 0.012)
    nas_macas = contas.degrau(-pontos[..., 2], -(pessoa.sobrancelha + 0.012), -(pessoa.sobrancelha - 0.012))
    ao_meio = contas.degrau(33 + 13 * nas_macas - pessoa.angulo(pontos), -11, 0)
    acima_do_queixo = contas.degrau(pontos[..., 2], pessoa.olhos - 0.15, pessoa.olhos - 0.11)
    return abaixo * ao_meio * acima_do_queixo


def caido(pessoa, corpo, raizes, estilo, acaso):
    """Cabelo que cai: sai da risca, assenta na cabeça e escorre para os ombros e para as costas."""
    quantas = len(raizes.pontos)
    comprido = estilo["comprimento"]
    na_cabeca = _da_risca_e_da_coroa(pessoa, raizes, estilo)
    # à frente dos ombros só fica o que nasce à frente; o resto vai para as costas
    vai_a_frente = raizes.angulo + acaso.normal(0, 9, quantas) < estilo.get("frente_ate", 62)
    puxa = np.where(vai_a_frente, -0.30, 0.45)
    # atrás, os dois lados da risca cruzam-se um pouco: senão ficava um rego até à ponta
    ao_meio = -raizes.pontos[:, 0] * 1.2 * (1 - raizes.frente) + acaso.normal(0, 0.035, quantas)
    queda = np.stack([raizes.lado * 0.05 * raizes.frente + ao_meio, puxa * 0.25, np.full(quantas, -1.0)], axis=1)
    nos_ombros = np.stack([raizes.pontos[:, 0] * -2.0, puxa, np.full(quantas, -1.0)], axis=1)
    camada = raizes.alto * 0.8 + acaso.uniform(0, 0.2, quantas)
    volume = estilo["volume"]

    def rumo(pontos, _):
        cabeca = contas.degrau(pontos[:, 2], pessoa.olhos - 0.04, pessoa.olhos + 0.045)[:, None]
        ombros = contas.degrau(-pontos[:, 2], -(pessoa.olhos - 0.13), -(pessoa.olhos - 0.20))[:, None]
        # só escorrega enquanto está pousado; depois do ombro cai a direito
        fora = corpo.subida(pontos)
        pousado = contas.degrau(-corpo.distancia(pontos), -(volume + 0.02), -volume)
        ombros = ombros * (pousado * contas.degrau(fora[:, 2], 0.2, 0.5))[:, None]
        solto = queda * (1 - ombros) + nos_ombros * ombros
        cara = na_cara(pessoa, pontos)[:, None]
        # para o lado em que já vai, e não para o da raiz: um fio da coroa pode ter passado para o outro
        fugir = np.stack([np.where(pontos[:, 0] < 0, -0.6, 0.6), np.full(quantas, 0.25), np.full(quantas, -0.8)], 1)
        solto = solto * (1 - cara) + fugir * cara
        deitado = na_cabeca - fora * (na_cabeca * fora).sum(axis=1, keepdims=True)
        # o que se afasta da cabeça volta para ela: senão caía uma madeixa solta ao lado das outras
        na_altura = contas.degrau(pontos[:, 2], pessoa.olhos - 0.08, pessoa.olhos)
        a_mais = contas.degrau(corpo.distancia(pontos), volume + 0.004, volume + 0.02) * na_altura
        cabeca = cabeca * (1 - cara)
        return deitado * cabeca + solto * (1 - cabeca) - fora * a_mais[:, None] * 0.9

    def folga(percorrido):
        return 0.0015 + volume * camada * contas.degrau(np.array(percorrido), 0.0, 0.07)

    maximo = comprido * 1.2
    caminho = crescer(corpo, raizes, rumo, folga, maximo, estilo.get("inercia", 0.75), estilo.get("levantar", 0.5))
    moldura = raizes.frente * (raizes.angulo < 75)
    bainha = pessoa.olhos - (comprido - 0.17) + estilo.get("camadas", 0.06) * moldura
    bainha = bainha + estilo.get("camadas", 0.06) * 0.8 * raizes.cimo * acaso.uniform(0, 1, quantas)
    bainha = bainha + acaso.normal(0, comprido * 0.02, quantas)
    guias = contas.iguais(contas.alisar(caminho, 3), 48, ate_a_bainha(caminho, bainha, maximo))
    if estilo.get("franja"):
        da_franja = franja.quais(raizes)
        guias[da_franja] = franja.pentear_franja(pessoa, corpo, raizes, estilo["franja"], acaso)[da_franja]
    return guias


def em_volta(pessoa, corpo, raizes, estilo, acaso):
    """Cabelo que cresce para fora em bola: as pontas acabam numa superfície redonda, como foi aparado."""
    comprido = estilo["comprimento"]
    centro = pessoa.centro + np.array([0, 0.006, -0.012])
    para_fora = contas.direcao(raizes.pontos - centro)
    sentido = contas.direcao(para_fora * 0.7 + raizes.normais * 0.3 + np.array([0, 0, 0.12]))
    # nas têmporas e na nuca corta-se mais curto
    apara = 0.35 + 0.65 * contas.degrau(raizes.margem, 0.0, 0.055)
    tamanho = comprido * apara * (0.92 + 0.16 * raizes.cimo) * acaso.uniform(0.98, 1.02, len(raizes.pontos))
    passos = np.linspace(0, 1, 24)[None, :, None]
    cai = passos**2 * tamanho[:, None, None] * 0.12 * BAIXO
    return raizes.pontos[:, None] + sentido[:, None] * passos * tamanho[:, None, None] + cai


def _para_onde_no_curto(pessoa, raizes, risca):
    """Para onde se penteia o cabelo curto: da risca para os dois lados, a contornar a cabeça, e atrás para baixo.

    Num corte curto a risca é só uma mudança de rumo, sem uma linha de pele à vista.
    """
    quantas = len(raizes.pontos)
    coroa = pessoa.centro[1] + 0.045
    atras = contas.degrau(raizes.pontos[:, 1], coroa - 0.035, coroa + 0.02)[:, None]
    # do lado grande vai atravessado e um pouco para a frente; do pequeno desce logo
    grande = contas.degrau(raizes.pontos[:, 0], risca - 0.012, risca + 0.018)[:, None]
    a_frente = np.array([0.85, -0.50, -0.10]) * grande + np.array([-0.35, -0.25, -0.80]) * (1 - grande)
    da_coroa = contas.direcao(raizes.pontos[:, :2] - np.array([risca * 0.5, coroa - 0.01]))
    para_tras = np.concatenate([da_coroa * [0.5, 0.6], np.full((quantas, 1), -0.7)], axis=1)
    return a_frente * (1 - atras) + para_tras * atras


def curto(pessoa, corpo, raizes, estilo, acaso):
    """Corte curto com risca: comprido em cima e deitado para o lado, a esbater para as orelhas e para a nuca."""
    quantas = len(raizes.pontos)
    comprido = estilo["comprimento"]
    alto = (raizes.pontos[:, 2] - pessoa.olhos) / pessoa.altura
    em_cima = contas.degrau(alto, 0.20, 0.92)
    esbatido = 0.09 + 0.17 * contas.degrau(alto, -0.45, 0.30)
    tamanho = comprido * (esbatido + (1 - esbatido) * em_cima) * acaso.uniform(0.88, 1.08, quantas)
    # as da linha da testa são mais curtas: não tapam a cara
    tamanho = tamanho * (0.60 + 0.40 * contas.degrau(raizes.margem, 0.0, 0.03))
    dos_lados = np.stack([raizes.lado * 0.05, np.full(quantas, 0.35), np.full(quantas, -0.9)], axis=1)
    no_topo = _para_onde_no_curto(pessoa, raizes, estilo["muda_em"])
    querer = no_topo * em_cima[:, None] + dos_lados * (1 - em_cima[:, None])
    querer = querer + acaso.normal(0, 0.10, (quantas, 3))
    camada = acaso.uniform(0.2, 1.0, quantas) * (0.15 + 0.85 * em_cima)
    # à frente levanta-se um pouco antes de cair para o lado
    levanta = (0.35 * em_cima * raizes.frente + 0.05 * em_cima)[:, None]

    def rumo(pontos, percorrido):
        fora = corpo.subida(pontos)
        deitado = querer - fora * (querer * fora).sum(axis=1, keepdims=True)
        # solta-se na raiz e depois volta para a cabeça: as pontas não ficam espetadas no ar
        parte = min(percorrido / comprido, 1.0)
        a_mais = contas.degrau(corpo.distancia(pontos), estilo["volume"], estilo["volume"] + 0.012)[:, None]
        return contas.direcao(deitado) + fora * (levanta * (1 - parte * 2) - a_mais * 0.6)

    def folga(percorrido):
        return 0.001 + estilo["volume"] * camada * contas.degrau(np.array(percorrido), 0.0, 0.025)

    caminho = crescer(corpo, raizes, rumo, folga, comprido * 1.15, 0.65, estilo.get("levantar", 0.2))
    return contas.iguais(contas.alisar(caminho, 2), 24, tamanho)
