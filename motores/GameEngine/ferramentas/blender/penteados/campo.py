"""A que distância está cada ponto do corpo: para os fios assentarem sem o atravessar."""
import bpy
import numpy as np

CASA = 0.004  # lado de cada casa da grelha, em metros


def _arvore_do_mais_perto():
    """Nós que dizem, para cada ponto, o sítio mais perto do corpo e a normal dele."""
    arvore = bpy.data.node_groups.new("mais perto", "GeometryNodeTree")
    arvore.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    arvore.interface.new_socket("Corpo", in_out="INPUT", socket_type="NodeSocketObject")
    arvore.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    nos = arvore.nodes
    ligar = arvore.links.new
    entrada = nos.new("NodeGroupInput")
    saida = nos.new("NodeGroupOutput")
    corpo = nos.new("GeometryNodeObjectInfo")
    perto = nos.new("GeometryNodeProximity")
    perto.target_element = "FACES"
    normal = nos.new("GeometryNodeInputNormal")
    amostra = nos.new("GeometryNodeSampleNearestSurface")
    amostra.data_type = "FLOAT_VECTOR"
    ligar(entrada.outputs["Corpo"], corpo.inputs["Object"])
    ligar(corpo.outputs["Geometry"], perto.inputs[0])
    ligar(corpo.outputs["Geometry"], amostra.inputs[0])
    ligar(normal.outputs["Normal"], amostra.inputs["Value"])
    anterior = entrada.outputs["Geometry"]
    for nome, origem in (("perto", perto.outputs["Position"]), ("normal_perto", amostra.outputs["Value"])):
        guardar = nos.new("GeometryNodeStoreNamedAttribute")
        guardar.data_type = "FLOAT_VECTOR"
        guardar.domain = "POINT"
        guardar.inputs["Name"].default_value = nome
        ligar(anterior, guardar.inputs["Geometry"])
        ligar(origem, guardar.inputs["Value"])
        anterior = guardar.outputs["Geometry"]
    ligar(anterior, saida.inputs[0])
    return arvore


class Corpo:
    """O corpo com a roupa, para perguntar distâncias. Negativo é dentro."""

    def __init__(self, objeto, minimo, maximo):
        self.objeto = objeto
        self.arvore = _arvore_do_mais_perto()
        self.minimo = np.asarray(minimo, dtype=np.float64)
        self.casas = np.ceil((np.asarray(maximo) - self.minimo) / CASA).astype(int) + 1
        eixos = [self.minimo[i] + np.arange(self.casas[i]) * CASA for i in range(3)]
        cantos = np.stack(np.meshgrid(*eixos, indexing="ij"), axis=-1).reshape(-1, 3)
        distancia, _ = self.medir(cantos)
        self.grelha = distancia.reshape(self.casas)

    def medir(self, pontos):
        """A distância certa (não a da grelha) e a direção para fora, ponto a ponto."""
        malha = bpy.data.meshes.new("perguntas")
        malha.vertices.add(len(pontos))
        malha.vertices.foreach_set("co", np.asarray(pontos, dtype=np.float32).ravel())
        objeto = bpy.data.objects.new("perguntas", malha)
        bpy.context.scene.collection.objects.link(objeto)
        modificador = objeto.modifiers.new("mais perto", "NODES")
        modificador.node_group = self.arvore
        entradas = {item.name: item.identifier for item in self.arvore.interface.items_tree if item.in_out == "INPUT"}
        getattr(modificador.properties.inputs, entradas["Corpo"]).value = self.objeto
        dados = objeto.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        listas = []
        for nome in ("perto", "normal_perto"):
            lista = np.empty(len(pontos) * 3, dtype=np.float32)
            dados.attributes[nome].data.foreach_get("vector", lista)
            listas.append(lista.reshape(-1, 3).astype(np.float64))
        bpy.data.objects.remove(objeto)
        bpy.data.meshes.remove(malha)
        perto, normal = listas
        afastado = pontos - perto
        tamanho = np.linalg.norm(afastado, axis=1)
        sinal = np.where((afastado * normal).sum(axis=1) < 0, -1.0, 1.0)
        # muito perto da pele a direção do afastamento é só ruído: vale a normal
        fora = np.where((tamanho > 1e-4)[:, None], afastado * (sinal / np.maximum(tamanho, 1e-9))[:, None], normal)
        return tamanho * sinal, fora

    def distancia(self, pontos):
        """A distância lida da grelha (rápida, com erro de um milímetro ou dois)."""
        lugar = (pontos - self.minimo) / CASA
        lugar = np.clip(lugar, 0, self.casas - 1.001)
        base = lugar.astype(int)
        resto = lugar - base
        soma = 0.0
        for canto in range(8):
            passo = np.array([canto & 1, canto >> 1 & 1, canto >> 2 & 1])
            peso = np.prod(np.where(passo, resto, 1 - resto), axis=-1)
            casa = base + passo
            soma = soma + peso * self.grelha[casa[..., 0], casa[..., 1], casa[..., 2]]
        return soma

    def subida(self, pontos):
        """A direção em que a distância cresce mais depressa (para fora do corpo)."""
        eixos = np.eye(3) * CASA
        subida = np.stack([self.distancia(pontos + e) - self.distancia(pontos - e) for e in eixos], axis=-1)
        return subida / np.maximum(np.linalg.norm(subida, axis=-1, keepdims=True), 1e-9)

    def afastar(self, fios, folga, maximo=None):
        """Empurra para fora os pontos que estão a menos de `folga` do corpo. A raiz fica onde está.

        `maximo` é o mais que se empurra de cada vez (em metros). Na beira de uma gola, que tem duas faces, um ponto que
        passe por dentro do pano saltava vários milímetros para o outro lado.
        """
        forma = fios.shape
        fios = fios.copy()
        folga = np.broadcast_to(folga, forma[:2])[:, 1:].ravel()
        for _ in range(3):
            soltos = fios[:, 1:].reshape(-1, 3)
            suspeitos = np.nonzero(self.distancia(soltos) < folga + CASA * 2)[0]
            distancia, fora = self.medir(soltos[suspeitos])
            falta = np.clip(folga[suspeitos] - distancia, 0, maximo)
            if not falta.any():
                break
            soltos[suspeitos] += fora * falta[:, None]
            fios[:, 1:] = soltos.reshape(forma[0], forma[1] - 1, 3)
        return fios
