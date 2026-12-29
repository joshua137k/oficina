"""Cabelo apanhado atrás: vai todo ter a um elástico e segue em rabo de cavalo ou em trança."""
import numpy as np

from . import fios as contas, pentear, tranca

PONTOS_NA_CABECA = 32
PONTOS_DO_RABO = 192


class Elastico:
    """Onde o cabelo se prende, e a linha do meio do rabo daí para baixo."""

    def __init__(self, pessoa, corpo, estilo):
        altura = pessoa.olhos + estilo["elastico"] * pessoa.altura
        perto = np.abs(pessoa.pontos[:, 2] - altura) + np.abs(pessoa.pontos[:, 0]) * 0.5 < 0.02
        atras = pessoa.pontos[perto][:, 1].max()
        self.sitio = np.array([0.0, atras + 0.014, altura])
        self.raio = estilo["raio_do_elastico"]
        meio = self._cair(corpo, estilo)
        self.meio = contas.iguais(meio[None], PONTOS_DO_RABO)[0]
        self.lados = self._lados()

    def _cair(self, corpo, estilo):
        """O fio do meio do rabo: sai para trás, dobra com o peso e encosta-se às costas."""
        sentido = contas.direcao(np.array([0.0, 1.0, estilo["sai_para_cima"]]))
        ponto = self.sitio.copy()
        caminho = [ponto]
        passo = pentear.PASSO
        for numero in range(int(estilo["comprimento"] / passo)):
            grossura = estilo["raio_do_rabo"] * contas.degrau(np.array(numero * passo), 0.0, 0.06)
            querer = np.array([0.0, -0.05, -1.0])
            sentido = contas.direcao(sentido * 0.9 + querer * 0.1)
            ponto = ponto + sentido * passo
            falta = grossura + 0.004 - corpo.distancia(ponto[None])[0]
            if falta > 0:
                ponto = ponto + corpo.subida(ponto[None])[0] * min(falta, passo * 0.7)
            caminho.append(ponto)
        return contas.alisar(np.array(caminho)[None], 12)[0]

    def _lados(self):
        """Dois eixos de través em cada ponto da linha do meio: o da largura e o da espessura."""
        ao_longo = contas.direcao(np.gradient(self.meio, axis=0))
        largura = np.tile([1.0, 0.0, 0.0], (len(ao_longo), 1))
        return np.stack([largura, contas.direcao(np.cross(largura, ao_longo))], axis=1)

    def no_disco(self, raizes, acaso):
        """O lugar de cada fio dentro do rabo (disco de raio 1): quem vem de cima fica por cima."""
        de_onde = raizes - self.sitio
        volta = np.arctan2(de_onde[:, 2], de_onde[:, 0]) + acaso.normal(0, 0.5, len(raizes))
        raio = np.sqrt(acaso.uniform(0, 1, len(raizes)))
        return np.stack([np.cos(volta) * raio, np.sin(volta) * raio], axis=1)

    def no_elastico(self, disco):
        """O ponto do elástico por onde passa cada fio."""
        return self.sitio + np.einsum("fe,ec->fc", disco * self.raio, self.lados[0])


def apanhado(pessoa, corpo, raizes, estilo, acaso):
    """As guias, da raiz até ao elástico, esticadas por cima da cabeça."""
    elastico = Elastico(pessoa, corpo, estilo)
    camada = raizes.alto * acaso.uniform(0.6, 1.0, len(raizes.pontos))

    def rumo(pontos, _):
        fora = corpo.subida(pontos)
        ate_la = contas.direcao(elastico.sitio - pontos)
        # em cima vai primeiro a direito para trás: a apontar logo para um elástico baixo, os fios do meio da testa
        # fugiam para os dois lados e abriam ali uma cunha de pele
        em_cima = contas.degrau(pontos[:, 2], pessoa.olhos + pessoa.altura * 0.30, pessoa.olhos + pessoa.altura * 0.60)
        a_frente = 1 - contas.degrau(pontos[:, 1], pessoa.centro[1] - 0.02, pessoa.centro[1] + 0.05)
        a_direito = (em_cima * a_frente)[:, None]
        ate_la = contas.direcao(ate_la * (1 - a_direito) + np.array([0.0, 1.0, 0.0]) * a_direito)
        deitado = ate_la - fora * (ate_la * fora).sum(axis=1, keepdims=True)
        perto = contas.degrau(-np.linalg.norm(elastico.sitio - pontos, axis=1), -0.05, -0.02)[:, None]
        return deitado * (1 - perto) + ate_la * perto

    def folga(percorrido):
        return 0.0015 + estilo["volume"] * camada * contas.degrau(np.array(percorrido), 0.0, 0.05)

    def chegou(pontos):
        return np.linalg.norm(elastico.sitio - pontos, axis=1) < 0.012

    caminho = crescer_ate(corpo, raizes, rumo, folga, chegou)
    caminho = contas.iguais(caminho, PONTOS_NA_CABECA)
    return prender(caminho, elastico.no_elastico(elastico.no_disco(raizes.pontos, acaso)))


def crescer_ate(corpo, raizes, rumo, folga, chegou):
    """Cresce até ao elástico, com folga de comprimento para quem dá a volta à cabeça."""
    return pentear.crescer(corpo, raizes, rumo, folga, 0.36, 0.6, 0.3, chegou)


def prender(fios, sitios):
    """Puxa a ponta de cada fio para o sítio dela no elástico, e o resto do fio aos poucos."""
    parte = np.linspace(0, 1, fios.shape[1])[None, :, None]
    return fios + (sitios - fios[:, -1])[:, None] * contas.degrau(parte, 0.35, 1.0)


def continuar(pessoa, corpo, fios, estilo, acaso):
    """Junta a cada fio, que acaba no elástico, o seu bocado de rabo ou de trança."""
    elastico = Elastico(pessoa, corpo, estilo)
    disco = elastico.no_disco(fios[:, 0], acaso)
    fios = prender(fios, elastico.no_elastico(disco))
    ao_longo = np.linspace(0, 1, PONTOS_DO_RABO)
    if estilo.get("tranca"):
        rabo = tranca.entrancar(elastico.meio, elastico.lados, disco, estilo["tranca"], acaso)
        # do elástico até a trança ganhar corpo
        entrada = contas.degrau(ao_longo, 0.0, 0.07)[None, :, None]
        rabo = rabo * entrada + fios[:, -1:] * (1 - entrada)
    else:
        largura = 0.25 + 0.75 * contas.degrau(ao_longo, 0.0, 0.3) - 0.55 * contas.degrau(ao_longo, 0.45, 1.0)
        rabo = elastico.meio + np.einsum("fe,pec,p->fpc", disco * estilo["raio_do_rabo"], elastico.lados, largura)
    return np.concatenate([fios, rabo[:, 1:]], axis=1)


def guias_por_inteiro(pessoa, corpo, guias, estilo):
    """As guias lisas até à ponta do rabo: a parte da cabeça mais a linha do meio."""
    elastico = Elastico(pessoa, corpo, estilo)
    desvio = guias[:, -1:] - elastico.meio[0]
    rabo = elastico.meio[None] + desvio
    return np.concatenate([guias, rabo[:, 1:]], axis=1)
