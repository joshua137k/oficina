"""As proporções da cara: onde estão as sobrancelhas e a base do nariz, e a altura a que o cabelo deve começar."""
import numpy as np

# A testa (das sobrancelhas ao cabelo) em partes do nariz (das sobrancelhas à base dele). Com 1 já parece grande.
TESTA = {"mulher": 0.72, "homem": 0.78}
# Quanto sobem os cantos da testa: 0 é uma linha redonda, 1 são entradas de quem já perde cabelo.
CANTOS = {"mulher": 0.0, "homem": 0.35}

# Dos lados da cabeça para trás. Ângulo em graus (0 à frente, 90 na orelha, 180 na nuca) e altura acima dos olhos, em
# partes da distância dos olhos ao cimo da cabeça.
LADOS = (
    (53, 0.38), (59, 0.21), (65, 0.05), (72, -0.05), (78, 0.0), (84, 0.16), (98, 0.19), (107, 0.10), (113, -0.15),
    (122, -0.36), (134, -0.47), (150, -0.53), (180, -0.52),
)
# À frente: ângulo, quanto a linha desce em relação ao meio, e quanto os cantos altos a sobem.
FRENTE = ((0, 0.0, 0.0), (14, 0.004, 0.02), (28, 0.025, 0.075), (38, 0.06, 0.10), (47, 0.065, 0.08))


def base_do_nariz(pele, olhos):
    """A altura do ponto onde o nariz acaba e começa o lábio, pelo perfil da cara (Blender: a frente é -Y)."""
    ao_meio = pele[(np.abs(pele[:, 0]) < 0.004) & (np.abs(pele[:, 2] - olhos + 0.04) < 0.06)]
    alturas = np.arange(olhos - 0.09, olhos + 0.005, 0.0015)
    perfil = np.full(len(alturas), np.nan)
    for numero, altura in enumerate(alturas):
        daqui = ao_meio[np.abs(ao_meio[:, 2] - altura) < 0.0015]
        if len(daqui):
            perfil[numero] = -daqui[:, 1].min()
    perfil = np.interp(alturas, alturas[~np.isnan(perfil)], perfil[~np.isnan(perfil)])
    acima_da_boca = alturas > olhos - 0.05
    lugar = int(np.argmax(np.where(acima_da_boca, perfil, -1)))
    # da ponta do nariz para baixo, até o perfil voltar a sair para o lábio
    while lugar > 0 and perfil[lugar - 1] <= perfil[lugar] + 1e-4:
        lugar -= 1
    return float(alturas[lugar])


def linha_do_cabelo(meio, cantos):
    """Os ângulos e as alturas da linha do cabelo. `meio` é a altura à frente, nas mesmas partes de `LADOS`."""
    frente = [(angulo, meio - desce + sobe * cantos) for angulo, desce, sobe in FRENTE]
    return np.array([*frente, *LADOS]).T
