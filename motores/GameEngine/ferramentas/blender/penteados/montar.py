"""Junta tudo: guias penteadas, fios entre elas, madeixas, caracóis e o que o motor precisa de saber."""
import numpy as np

from . import apanhar, choque, fios as contas, franja, nos, ondas, pentear
from .campo import Corpo
from .pessoa import area_que_nasce

PONTOS_DA_GUIA = 16
PENTEAR = {
    "caido": pentear.caido, "em_volta": pentear.em_volta, "curto": pentear.curto, "apanhado": apanhar.apanhado,
}


def _semear_guias(couro, quantas, area, semente):
    """Raízes das guias, espalhadas por igual (disco de Poisson), e a normal da pele em cada uma."""
    vazio = nos.criar_curvas("guias", np.zeros((0, 3, 3)), couro)
    nos.juntar_no(vazio, "Generate Hair Curves", {
        "Surface Source": "Object", "Surface": couro, "Resting Surface": False, "Hair Length": 0.01,
        "Control Points": 3, "Distribution Method": "Poisson Disk", "Density": quantas / area * 0.96,
        "Density Mask": "@nasce", "Seed": semente,
    })
    pontos = nos.calcular(vazio)
    return pontos[:, 0], contas.direcao(pontos[:, -1] - pontos[:, 0])


def _fechar_a_risca(corpo, fios, risca, acaso):
    """Chega à risca os fios que nascem perto dela, com um pouco de desordem: sem isto era uma faixa de pele."""
    perto = 0.009
    desvio = fios[:, 0, 0] - risca
    longe = np.abs(desvio)
    novo = np.where(longe < perto, longe * (longe / perto) ** 0.9, longe) * np.where(desvio >= 0, 1, -1)
    novo = novo + acaso.normal(0, 0.0009, len(fios)) * (longe < perto)
    raizes = fios[:, 0] + np.stack([novo - desvio, np.zeros(len(fios)), np.zeros(len(fios))], axis=1)
    distancia, fora = corpo.medir(raizes)
    mudar = raizes - fora * distancia[:, None] - fios[:, 0]
    volta = 1 - contas.degrau(np.linspace(0, 1, fios.shape[1]), 0.0, 0.1)
    return fios + mudar[:, None] * volta[None, :, None] * (longe < perto)[:, None, None]


def _encher(pessoa, couro, guias, quantos, area, semente, acaso):
    """Os fios todos, entre as guias, e já baralhados."""
    densidade = quantos / area * 1.12
    for _ in range(5):
        objeto = nos.criar_curvas("fios", guias, couro)
        nos.juntar_no(objeto, "Attach Hair Curves to Surface", {
            "Surface Object": couro, "Surface UV Map": "@couro", "Resting Surface": False, "Snap to Surface": False,
        })
        nos.juntar_no(objeto, "Interpolate Hair Curves", {
            "Resting Surface": False, "Part by Mesh Islands": True, "Interpolation Guides": 4,
            "Density": densidade, "Density Mask": "@nasce", "Seed": semente + 1,
        })
        pontos = nos.calcular(objeto)
        # o Blender semeia triângulo a triângulo: nos que a linha do cabelo corta, nasciam alguns já na cara
        pontos = pontos[pessoa.acima_da_linha(pontos[:, 0]) > 0]
        if len(pontos) >= quantos:
            return pontos[acaso.permutation(len(pontos))[:quantos]]
        densidade *= quantos / len(pontos) * 1.05
    raise RuntimeError(f"só consegui {len(pontos)} fios dos {quantos} pedidos")


def _madeixas(estilo, semente):
    """Os nós que juntam os fios em madeixas."""
    lista = []
    for numero, (tamanho, _, forma) in enumerate(estilo["madeixas"]):
        lista.append(("Clump Hair Curves", {
            "Factor": f"@junta{numero}", "Shape": forma, "Tip Spread": 0.001, "Guide Distance": tamanho,
            "Existing Guide Map": False, "Seed": semente + 10 + numero, "Seed 2": semente + 20 + numero,
        }))
    return lista


def _passos(estilo, semente):
    """A lista de nós do Blender por que os fios passam."""
    lista = []
    ruido = estilo["ruido"]
    if ruido:
        lista.append(("Hair Curves Noise", {
            "Distance": ruido["distancia"], "Scale": ruido["escala"], "Scale along Curve": ruido["ao_longo"],
            "Shape": 0.6, "Seed": semente + 2, "Preserve Length": True,
        }))
    lista.extend(_madeixas(estilo, semente))
    caracol = estilo.get("caracol")
    if caracol:
        lista.append(("Curl Hair Curves", {"Existing Guide Map": True, "Seed": semente + 30, **caracol}))
    if estilo["frisado"]:
        lista.append(("Frizz Hair Curves", {
            "Distance": estilo["frisado"], "Factor": "@solto", "Shape": 0.4, "Seed": semente + 40,
        }))
    return lista


def _numeros_de_cada_fio(raizes, pessoa, estilo, acaso):
    """Quanto se corta a cada fio, e quão solto é: poucos fios fogem muito, a maioria quase nada."""
    quantos = len(raizes)
    corte = 1 - np.abs(acaso.normal(0, estilo.get("pontas", 0.07), quantos))
    margem = pessoa.acima_da_linha(raizes)
    # na linha da testa há fios de todos os tamanhos, muitos deles curtos: sem isto parecia uma peruca
    na_linha = 1 - contas.degrau(margem, 0.0, 0.014)
    # a franja nasce toda ali: cortada assim, ficava rala e com a ponta aos bicos
    corte = corte * (1 - na_linha * acaso.uniform(0.2, 0.9, quantos) * (0.15 if estilo.get("franja") else 1))
    solto = 0.6 + 0.8 * acaso.uniform(0, 1, quantos) ** 3
    fogem = acaso.uniform(0, 1, quantos) < estilo.get("soltos", 0.025)
    solto = np.where(fogem, solto * acaso.uniform(2.5, 6.0, quantos), solto)
    return np.clip(corte, 0.1, 1), solto


def _abrir_na_raiz(antes, depois, ate):
    """Junto à cabeça os fios ficam espalhados, como nasceram, e só a `ate` metros da raiz é que são madeixa.

    Sem isto as madeixas saíam da pele já feitas em cordas, com a cabeça à vista entre elas.
    """
    antes = contas.iguais(antes, depois.shape[1])  # o nó dos caracóis junta pontos
    quanto = contas.degrau(contas.percurso(depois), ate * 0.15, ate)[..., None]
    return antes * (1 - quanto) + depois * quanto


def _quanto_se_juntam(fios, estilo, acaso):
    """A força com que cada fio vai para a sua madeixa. Alguns ficam de fora e tapam os buracos entre elas."""
    fora = acaso.uniform(0, 1, len(fios)) < estilo.get("de_fora", 0.2)
    junta = np.where(fora, acaso.uniform(0.2, 0.7, len(fios)), 1.0)
    # um fio de poucos milímetros não chega para fazer madeixa
    junta = junta * contas.degrau(contas.percurso(fios)[:, -1], 0.018, 0.045)
    return {f"junta{numero}": junta * forca for numero, (_, forca, _) in enumerate(estilo["madeixas"])}


def _ligar_as_guias(fios, guias, risca):
    """As 3 guias de cada fio e o peso de cada uma. Não mistura os dois lados da risca à frente."""
    quais, longe = contas.os_mais_perto(fios[:, 0], guias[:, 0], 3, contas.castigo_da_risca(fios, guias, risca))
    return quais, contas.pesos_em_bytes(longe)


def _tirar_de_dentro(corpo, fios):
    """Os fios por fora da pele e da roupa, e quais se rasgaram.

    Um fio que atravessa a cabeça ou uma orelha tem pontos empurrados para um lado e pontos empurrados para o outro, e
    entre eles fica um bocado a direito pelo meio.
    """
    for _ in range(2):
        folga = np.minimum(contas.percurso(fios) * 0.5, 0.0014)
        fios = contas.alisar(corpo.afastar(fios, folga), 1)
    fios = corpo.afastar(fios, np.minimum(contas.percurso(fios) * 0.4, 0.0011))
    passos = np.linalg.norm(np.diff(fios, axis=1), axis=2)
    return fios, passos.max(axis=1) > np.median(passos, axis=1) * 3 + 0.001


def _tapam_a_cara(pessoa, fios):
    """Os fios que passam à frente dos olhos, ou do nariz e da boca."""
    a_frente = fios[..., 1] < pessoa.centro[1]
    de_lado = np.abs(fios[..., 0])
    acima = fios[..., 2] - pessoa.olhos
    olhos = (de_lado < 0.047) & (np.abs(acima) < 0.015)
    boca = (de_lado < 0.036) & (acima > -0.080) & (acima < 0)
    return (a_frente & (olhos | boca)).any(axis=1)


def _assentar(pessoa, corpo, fios, soltos, estilo, acaso):
    """Tira os fios de dentro do corpo e deixa em cada um os pontos do estilo, a distâncias iguais.

    Empurra-se enquanto há muitos pontos, e só depois se escolhem os que ficam. Ao contrário (era assim), o empurrão
    mudava as distâncias já acertadas, sobretudo nos ombros. `soltos` são os mesmos fios sem madeixas nem caracóis: os
    que se rasgam ficam assim, e também os caracóis que balançam para a frente da cara.
    """
    fios, rasgados = _tirar_de_dentro(corpo, fios)
    if estilo.get("caracol"):
        rasgados |= _tapam_a_cara(pessoa, fios)
    if rasgados.any():
        inteiros, _ = _tirar_de_dentro(corpo, contas.iguais(soltos[rasgados], fios.shape[1]))
        fios[rasgados] = inteiros
    if estilo.get("franja"):
        # depois de empurrados: antes, os que assentavam nas sobrancelhas ainda desciam
        fios = contas.iguais(fios, fios.shape[1], franja.aparar(pessoa, fios, acaso))
    fios = contas.cordas_iguais(fios, estilo["pontos"])
    # entre dois pontos o fio corta a direito: os poucos que assim tocam na pele saem, sem se notar na distância
    return corpo.afastar(fios, np.minimum(contas.percurso(fios) * 0.2, 0.0003), 0.0006)


def _endireitar_perdidos(fios, guias, risca, acaso, sem_a_propria=False):
    """Os fios a meio de duas guias que se separam (na coroa e no fim da risca) caíam sozinhos pela cara.

    Um fio que acaba longe de todas as guias vizinhas passa a seguir uma das duas mais perto da raiz dele. Qual delas
    é ao acaso: assim os dois rumos misturam-se na fronteira, e não fica lá uma falha de pele.
    """
    salto = 1 if sem_a_propria else 0  # as guias comparam-se com as outras, não com elas próprias
    ao_pe, longe = contas.os_mais_perto(fios[:, 0], guias[:, 0], 4 + salto, contas.castigo_da_risca(fios, guias, risca))
    ao_pe = ao_pe[:, salto:]
    guias = contas.iguais(guias, fios.shape[1])
    pontas = np.linalg.norm(guias[ao_pe, -1] - fios[:, None, -1], axis=2).min(axis=1)
    perdidos = pontas > 0.030 + longe[:, salto]
    segunda = (acaso.uniform(0, 1, len(fios)) < 0.4) & (longe[:, salto + 1] < 0.03)
    minha = guias[np.where(segunda, ao_pe[:, 1], ao_pe[:, 0])[perdidos]]
    fios = fios.copy()
    # encosta-se à guia aos poucos: com o desvio todo até à ponta, ficava uma madeixa solta no ar
    encosta = 1 - 0.8 * contas.degrau(np.linspace(0, 1, fios.shape[1]), 0.02, 0.35)
    fios[perdidos] = minha + (fios[perdidos, :1] - minha[:, :1]) * encosta[None, :, None]
    return fios


def _soltar_os_que_fogem(fios, estilo, semente, numeros):
    """Um fio que a madeixa puxa para longe (para o outro lado da risca, por cima da cara) fica fora dela.

    Faz as madeixas uma vez só para medir, e baixa a força aos que se afastaram demais.
    """
    passos = _madeixas(estilo, semente)
    if not passos:
        return numeros
    desvio = np.linalg.norm(nos.passar(fios, passos, numeros) - fios, axis=2).max(axis=1)
    fica = 1 - contas.degrau(desvio, 0.030, 0.045)
    return {nome: valores * fica if nome.startswith("junta") else valores for nome, valores in numeros.items()}


def fazer(pessoa, estilo, quantos, quantas_guias, semente):
    """Faz o penteado. Devolve as listas no espaço do Blender."""
    acaso = np.random.RandomState(semente % 2**32)
    corpo = Corpo(pessoa.corpo_inteiro(), [-0.32, -0.30, pessoa.olhos - 0.75], [0.32, 0.32, pessoa.topo + 0.16])
    risca = estilo.get("risca")
    couro = pessoa.couro(risca, 0.0045, semente)
    area = area_que_nasce(couro)
    pontos, normais = _semear_guias(couro, quantas_guias, area, semente)
    raizes = pentear.Raizes(pessoa, pontos, normais, risca)
    guias = PENTEAR[estilo["pentear"]](pessoa, corpo, raizes, estilo, acaso)
    guias = corpo.afastar(_endireitar_perdidos(guias, guias, risca, acaso, sem_a_propria=True), 0.0015)
    fios = _encher(pessoa, couro, guias, quantos, area, semente, acaso)
    fios = _endireitar_perdidos(fios, guias, risca, acaso)
    if risca is not None:
        fios = _fechar_a_risca(corpo, fios, risca, acaso)
    if estilo["pentear"] == "apanhado":
        fios = apanhar.continuar(pessoa, corpo, fios, estilo, acaso)
        guias = apanhar.guias_por_inteiro(pessoa, corpo, guias, estilo)
    corte, solto = _numeros_de_cada_fio(fios[:, 0], pessoa, estilo, acaso)
    fios = contas.iguais(fios, estilo["calculo"], contas.percurso(fios)[:, -1] * corte)
    if estilo.get("ondas"):
        fora_da_cara = 1 - pentear.na_cara(pessoa, fios)
        fios = ondas.ondular(fios, pessoa.centro, estilo["ondas"], fora_da_cara, acaso)
    numeros = {"solto": solto, **_quanto_se_juntam(fios, estilo, acaso)}
    numeros = _soltar_os_que_fogem(fios, estilo, semente, numeros)
    juntos = nos.passar(fios, _passos(estilo, semente), numeros)
    abertos = _abrir_na_raiz(fios, juntos, estilo["abre_na_raiz"]) if estilo.get("abre_na_raiz") else juntos
    fios = _assentar(pessoa, corpo, abertos, fios, estilo, acaso)
    guias = contas.iguais(guias, PONTOS_DA_GUIA)
    quais, pesos = _ligar_as_guias(fios, guias, risca)
    return {
        "posicoes": fios, "guias": guias, "quais": quais, "pesos": pesos,
        "tom": acaso.randint(0, 256, len(fios)),
        "choque": choque.deixar_folga(choque.capsulas(pessoa), guias),
    }
