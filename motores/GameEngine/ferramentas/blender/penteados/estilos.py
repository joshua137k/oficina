"""Os penteados. Cada um diz como se penteiam as guias, por que nós passa e como se mexe ao vento.

Medidas em metros.

- pentear: a função que penteia as guias («caido», «em_volta», «curto» ou «apanhado»). risca: onde fica (x), ou None.
- pontos, calculo: pontos por fio no ficheiro, e enquanto se fazem as contas. fios: quantos, se não forem 40 000.
- volume: até onde o cabelo se afasta da cabeça. camadas: diferença entre os fios curtos e os compridos.
- madeixas: (tamanho, força, forma), das grandes para as pequenas. de_fora: a parte dos fios que fica solta.
  abre_na_raiz: a que distância da pele a madeixa já está fechada.
- caracol: os valores do nó «Curl Hair Curves» do Blender. ondas: ver ondas.py. tranca: ver tranca.py.
- ruido, frisado: a desordem de cada fio. pontas: quanto varia o corte. fisica: vai para o ficheiro, para o motor.
- cor: só para uma pessoa que não traga cabelo. grossura: o raio na raiz e na ponta.
"""

ESTILOS = {
    "liso": {
        "descricao": "liso e comprido, com risca ao lado e pontas em camadas",
        "pentear": "caido", "comprimento": 0.54, "volume": 0.014, "risca": 0.016, "camadas": 0.07,
        "pontos": 24, "calculo": 48,
        "madeixas": [(0.022, 0.30, 0.8), (0.008, 0.40, 0.6)],
        "ruido": {"distancia": 0.004, "escala": 5.0, "ao_longo": 1.5},
        "frisado": 0.0003,
        "fisica": {"rigidez": 0.15, "caracol": 0.0, "peso": 1.0, "aberto": 0.5},
        "cor": "castanho",
    },
    "ondulado": {
        "descricao": "ondas largas até ao peito, com risca ao lado",
        "pentear": "caido", "comprimento": 0.46, "volume": 0.022, "risca": 0.022, "camadas": 0.09,
        "pontos": 32, "calculo": 64,
        "madeixas": [(0.022, 0.40, 0.8), (0.008, 0.40, 0.6)],
        "ondas": {"comprimento": 0.085, "para_o_lado": 0.012, "para_fora": 0.008, "comeca": 0.04, "cheia": 0.16,
                  "desacerto": 0.45},
        "ruido": {"distancia": 0.003, "escala": 6.0, "ao_longo": 1.5},
        "frisado": 0.0004,
        "fisica": {"rigidez": 0.3, "caracol": 0.35, "peso": 0.95, "aberto": 0.4},
        "cor": "castanho-claro",
    },
    "cacheado": {
        "descricao": "caracóis bem definidos, com volume, pelos ombros",
        "pentear": "caido", "comprimento": 0.38, "volume": 0.026, "risca": 0.020, "camadas": 0.09, "levantar": 0.6,
        "pontos": 48, "calculo": 96,
        "grossura": (0.00010, 0.00005), "de_fora": 0.4, "abre_na_raiz": 0.14, "para_tras": 0.14,
        "madeixas": [(0.012, 0.85, 0.70)],
        "caracol": {"Radius": 0.008, "Frequency": 9.0, "Curl Start": 0.12, "Factor Start": 0.25, "Factor End": 0.9,
                    "Random Offset": 0.12},
        "ruido": {"distancia": 0.0025, "escala": 8.0, "ao_longo": 2.0},
        "frisado": 0.0005,
        "fisica": {"rigidez": 0.45, "caracol": 0.75, "peso": 0.9, "aberto": 0.2},
        "cor": "castanho",
    },
    "crespo": {
        "descricao": "caracol muito apertado, aparado em bola, com volume",
        "pentear": "em_volta", "comprimento": 0.085, "volume": 0.0, "risca": None,
        "pontos": 48, "calculo": 96,
        "grossura": (0.00009, 0.00006), "pontas": 0.04, "madeixas": [(0.0055, 0.85, 0.5)],
        "caracol": {"Radius": 0.0030, "Frequency": 12.0, "Curl Start": 0.03, "Factor Start": 0.8, "Factor End": 1.0,
                    "Random Offset": 0.15},
        "ruido": {"distancia": 0.0025, "escala": 20.0, "ao_longo": 3.0},
        "frisado": 0.0004,
        "fisica": {"rigidez": 0.85, "caracol": 1.0, "peso": 0.5, "aberto": 0.05},
        "cor": "preto",
    },
    "curto": {
        "descricao": "curto, mais comprido em cima, penteado para o lado e a esbater nas orelhas",
        "pentear": "curto", "comprimento": 0.055, "volume": 0.010, "risca": None, "muda_em": -0.032,
        "fios": 70000, "pontos": 12, "calculo": 24,
        "grossura": (0.00008, 0.00004), "madeixas": [(0.012, 0.40, 0.6), (0.005, 0.25, 0.5)],
        "ruido": {"distancia": 0.0012, "escala": 15.0, "ao_longo": 2.0},
        "frisado": 0.0004,
        "fisica": {"rigidez": 0.8, "caracol": 0.1, "peso": 0.8, "aberto": 0.3},
        "cor": "castanho",
    },
    "rabo-de-cavalo": {
        "descricao": "todo puxado para trás e preso alto, a cair solto",
        "pentear": "apanhado", "comprimento": 0.40, "volume": 0.006, "risca": None,
        "elastico": 0.42, "raio_do_elastico": 0.010, "raio_do_rabo": 0.034, "sai_para_cima": 0.25,
        "pontos": 32, "calculo": 96,
        "madeixas": [(0.012, 0.35, 0.8)],
        "ruido": {"distancia": 0.0015, "escala": 6.0, "ao_longo": 2.0},
        "frisado": 0.0002, "pontas": 0.12,
        "fisica": {"rigidez": 0.3, "caracol": 0.0, "peso": 1.0, "aberto": 0.15},
        "cor": "castanho",
    },
    "tranca": {
        "descricao": "puxado para trás e entrançado, a cair pelas costas",
        "pentear": "apanhado", "comprimento": 0.37, "volume": 0.006, "risca": None,
        "elastico": -0.30, "raio_do_elastico": 0.011, "raio_do_rabo": 0.014, "sai_para_cima": -0.6,
        "tranca": {"volta": 0.076, "abre": 0.0125, "cruza": 0.0062, "largura": 0.0096, "grossura": 0.0068,
                   "afina": 0.72, "pincel": 0.045, "pincel_abre": 0.010},
        "pontos": 88, "calculo": 200,
        "madeixas": [],
        "ruido": None,  # cresce ao longo do fio e, em baixo, desfazia os gomos
        "frisado": 0.0002, "pontas": 0.03,
        "fisica": {"rigidez": 0.6, "caracol": 0.6, "peso": 1.3, "aberto": 0.02},
        "cor": "castanho",
    },
}

# cor da raiz e da ponta, em linear
CORES = {
    "preto": ((0.006, 0.005, 0.005), (0.014, 0.011, 0.010)),
    "castanho": ((0.022, 0.010, 0.005), (0.055, 0.025, 0.011)),
    "castanho-claro": ((0.070, 0.034, 0.015), (0.15, 0.078, 0.035)),
    "louro": ((0.26, 0.155, 0.065), (0.52, 0.36, 0.18)),
    "ruivo": ((0.16, 0.035, 0.010), (0.32, 0.085, 0.022)),
    "grisalho": ((0.22, 0.22, 0.22), (0.45, 0.45, 0.44)),
    "branco": ((0.62, 0.61, 0.58), (0.80, 0.79, 0.76)),
}
