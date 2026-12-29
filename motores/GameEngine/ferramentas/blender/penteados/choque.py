"""As cápsulas de choque: cabeça, pescoço, ombros, peito e costas, ajustadas à malha desta pessoa."""
import numpy as np

from .pessoa import pontos_da_malha


def pontos_por_osso(pessoa):
    """Os vértices da pele e da roupa, cada um no osso que mais o puxa."""
    por_osso = {}
    for objeto in pessoa.partes["pele"] + pessoa.partes["roupa"]:
        nomes = {grupo.index: grupo.name for grupo in objeto.vertex_groups}
        pontos = pontos_da_malha(objeto)
        for vertice in objeto.data.vertices:
            if not vertice.groups:
                continue
            mais_forte = max(vertice.groups, key=lambda grupo: grupo.weight)
            por_osso.setdefault(nomes[mais_forte.group], []).append(pontos[vertice.index])
    return {nome: np.array(pontos) for nome, pontos in por_osso.items()}


def distancia_ao_eixo(pontos, de, ate):
    """A distância de cada ponto ao segmento de reta."""
    eixo = ate - de
    parte = np.clip((pontos - de) @ eixo / max(eixo @ eixo, 1e-12), 0, 1)
    return np.linalg.norm(pontos - de - parte[..., None] * eixo, axis=-1)


def ajustar(pontos, de, ate, raio):
    """Acerta a cápsula à nuvem de pontos por mínimos quadrados. Depois encolhe-a para ficar por dentro da pele."""
    valores = np.concatenate([de, ate, [raio]]).astype(np.float64)
    inicio = valores.copy()

    def erro(v):
        superficie = distancia_ao_eixo(pontos, v[:3], v[3:6]) - v[6]
        # uma mola fraca ao palpite, para a cápsula não fugir quando os pontos não a prendem
        return np.concatenate([superficie, (v - inicio) * 0.02 * np.sqrt(len(pontos))])

    for _ in range(25):
        agora = erro(valores)
        derivada = np.stack([(erro(valores + passo) - agora) / 1e-5 for passo in np.eye(7) * 1e-5], axis=1)
        mudar = np.linalg.solve(derivada.T @ derivada + np.eye(7) * 1e-4, -derivada.T @ agora)
        valores = valores + np.clip(mudar, -0.01, 0.01)
    distancias = distancia_ao_eixo(pontos, valores[:3], valores[3:6])
    return valores[:3], valores[3:6], float(np.percentile(distancias, 12))


def _palpites(pessoa, ossos):
    """O sítio de partida de cada cápsula: (osso, de, até, raio, que pontos conta)."""
    cabeca = pessoa.centro
    altura = pessoa.altura
    queixo = pessoa.olhos - altura
    alvos = [
        ("head", cabeca + [0, -0.02, 0.015], cabeca + [0, 0.02, 0.005], 0.075,
         lambda p: p[:, 2] > pessoa.olhos + altura * 0.1),
        ("head", cabeca + [0, -0.035, -0.01], cabeca + [0, -0.045, -0.09], 0.055,
         lambda p: (p[:, 2] < pessoa.olhos + altura * 0.1) & (np.abs(p[:, 0]) < 0.062) & (p[:, 2] > queixo)),
    ]
    pescoco = ossos["neck_01"].head_local
    alvos.append(("neck_01", np.array(pescoco), np.array(ossos["head"].head_local), 0.05, None))
    for letra in ("l", "r"):
        ombro = np.array(ossos[f"upperarm_{letra}"].head_local)
        clavicula = np.array(ossos[f"clavicle_{letra}"].head_local)
        cotovelo = np.array(ossos[f"lowerarm_{letra}"].head_local)
        alvos.append((f"clavicle_{letra}", clavicula * 0.7 + ombro * 0.3, ombro, 0.05, None))
        alvos.append((f"upperarm_{letra}", ombro, ombro * 0.35 + cotovelo * 0.65, 0.045, None))
    for nome, seguinte in (("spine_03", "neck_01"), ("spine_02", "spine_03")):
        meio = (np.array(ossos[nome].head_local) + np.array(ossos[seguinte].head_local)) / 2
        alvos.append((nome, meio + [-0.07, 0, 0], meio + [0.07, 0, 0], 0.09, None))
    return alvos


def capsulas(pessoa):
    """A lista de cápsulas, no espaço do Blender."""
    ossos = pessoa.esqueleto.data.bones
    nuvens = pontos_por_osso(pessoa)
    lista = []
    for osso, de, ate, raio, escolher in _palpites(pessoa, ossos):
        pontos = nuvens.get(osso)
        if pontos is None:
            continue
        if escolher:
            pontos = pontos[escolher(pontos)]
        if len(pontos) < 20:
            continue
        de, ate, raio = ajustar(pontos, np.asarray(de), np.asarray(ate), raio)
        lista.append({"osso": osso, "de": de, "ate": ate, "raio": raio})
    return lista


def deixar_folga(lista, guias):
    """Encolhe as cápsulas até nenhuma guia em repouso ficar dentro delas (tirando o pé do fio)."""
    livres = guias[:, 3:].reshape(-1, 3)
    for capsula in lista:
        perto = distancia_ao_eixo(livres, capsula["de"], capsula["ate"]).min()
        capsula["raio"] = float(min(capsula["raio"], perto - 0.001))
    return [capsula for capsula in lista if capsula["raio"] > 0.015]
