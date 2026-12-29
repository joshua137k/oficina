"""Abre a pessoa .glb e descobre-lhe a cabeça: olhos, orelhas, couro cabeludo e linha do cabelo."""
import fnmatch

import bmesh
import bpy
import numpy as np

from . import rosto

MATERIAIS = {"pele": "pele__*", "olhos": "eyes__*", "cabelo": "hair__*", "roupa": "clothes__*",
             "sobrancelhas": "eyebrows__*"}


def pontos_da_malha(objeto):
    """Os vértices da malha, no mundo."""
    lista = np.empty(len(objeto.data.vertices) * 3)
    objeto.data.vertices.foreach_get("co", lista)
    matriz = np.array(objeto.matrix_world)
    return lista.reshape(-1, 3) @ matriz[:3, :3].T + matriz[:3, 3]


def _do_material(padrao):
    """As malhas que têm um material com um nome destes."""
    achados = []
    for objeto in bpy.data.objects:
        if objeto.type != "MESH":
            continue
        nomes = [material.name for material in objeto.data.materials if material]
        if any(fnmatch.fnmatch(nome, padrao) for nome in nomes):
            achados.append(objeto)
    return achados


def para_linear(valor):
    """Uma cor de 0 a 1 em sRGB (a dos ficheiros de imagem) para linear (a das contas de luz)."""
    return valor / 12.92 if valor <= 0.04045 else ((valor + 0.055) / 1.055) ** 2.4


def _cor_do_meio(imagem):
    """A mediana dos píxeis opacos da imagem, em linear."""
    pontos = np.empty(len(imagem.pixels), dtype=np.float32)
    imagem.pixels.foreach_get(pontos)
    pontos = pontos.reshape(-1, imagem.channels)
    if imagem.channels == 4:
        pontos = pontos[pontos[:, 3] > 0.5]
    if not len(pontos):
        return None
    meio = np.median(pontos[:, :3], axis=0)
    return [para_linear(float(valor)) for valor in meio]


class Pessoa:
    """A pessoa aberta no Blender, na pose de repouso, com as medidas da cabeça."""

    def __init__(self, caminho, testa=None, cantos=None):
        """testa: a altura da testa em partes do nariz. cantos: 0 (redonda) a 1 (entradas). None escolhe pela pessoa."""
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.gltf(filepath=caminho)
        self.esqueleto = next(objeto for objeto in bpy.data.objects if objeto.type == "ARMATURE")
        self.esqueleto.data.pose_position = "REST"
        for objeto in list(bpy.data.objects):
            if objeto.type == "MESH" and not objeto.vertex_groups:
                bpy.data.objects.remove(objeto)  # a bolinha que o Blender cria para mostrar os ossos
        bpy.context.view_layer.update()
        self.partes = {nome: _do_material(padrao) for nome, padrao in MATERIAIS.items()}
        if not self.partes["pele"]:
            raise ValueError(f"não achei a pele (material {MATERIAIS['pele']}) em {caminho}")
        self.pele = self.partes["pele"][0]
        self.pontos = pontos_da_malha(self.pele)
        self._medir()
        self._medir_a_cara(testa, cantos)

    def _medir(self):
        """Os olhos, o cimo da cabeça e as orelhas."""
        self.topo = self.pontos[:, 2].max()
        if self.partes["olhos"]:
            olhos = pontos_da_malha(self.partes["olhos"][0])
            self.olhos = float(olhos[:, 2].mean())
        else:
            osso = self.esqueleto.data.bones["head"].head_local.z
            self.olhos = float(osso + (self.topo - osso) * 0.2)
        self.altura = self.topo - self.olhos
        alturas = self.pontos[:, 2] - self.olhos
        zona = self.pontos[np.abs(alturas) < self.altura * 0.5]
        largas = zona[np.abs(zona[:, 0]) > np.abs(zona[:, 0]).max() * 0.95]
        self.orelha = float(largas[:, 1].mean())
        cabeca = self.pontos[alturas > self.altura * 0.35]
        self.centro = np.array([0.0, (cabeca[:, 1].min() + cabeca[:, 1].max()) / 2, self.olhos + self.altura * 0.2])

    def _medir_a_cara(self, testa, cantos):
        """As sobrancelhas, a base do nariz e a linha do cabelo que lhes fica bem."""
        if self.partes["sobrancelhas"]:
            self.sobrancelha = float(np.median(pontos_da_malha(self.partes["sobrancelhas"][0])[:, 2]))
        else:
            self.sobrancelha = self.olhos + self.altura * 0.09
        self.nariz = self.sobrancelha - rosto.base_do_nariz(self.pontos, self.olhos)
        quem = "homem" if self._e_homem() else "mulher"
        testa = rosto.TESTA[quem] if testa is None else testa
        cantos = rosto.CANTOS[quem] if cantos is None else cantos
        # a linha começa rala e só se vê cheia um centímetro acima: desconta-se aqui
        meio = (self.sobrancelha + testa * self.nariz - 0.010 - self.olhos) / self.altura
        self.linha = rosto.linha_do_cabelo(meio, cantos)

    def _e_homem(self):
        """Pelo nome das texturas da pele e da roupa («..._male_...»)."""
        nomes = [imagem.name.lower() for imagem in bpy.data.images]
        return any("male" in nome.replace("female", "") for nome in nomes)

    def angulo(self, pontos):
        """O ângulo à volta da cabeça, em graus: 0 à frente, 180 atrás, igual dos dois lados."""
        return np.degrees(np.arctan2(np.abs(pontos[..., 0]), self.orelha - pontos[..., 1]))

    def acima_da_linha(self, pontos):
        """Quantos metros o ponto está acima da linha do cabelo (negativo é cara, orelha ou pescoço)."""
        linha = np.interp(self.angulo(pontos), *self.linha) * self.altura
        return pontos[..., 2] - self.olhos - linha

    def cor_do_cabelo(self):
        """A cor do cabelo que a pessoa já trazia (linear): o meio da textura, só onde há cabelo. None se não houver."""
        for objeto in self.partes["cabelo"]:
            for material in objeto.data.materials:
                for no in material.node_tree.nodes if material and material.node_tree else ():
                    if no.type == "TEX_IMAGE" and no.image and no.image.colorspace_settings.name == "sRGB":
                        return _cor_do_meio(no.image)
        return None

    def corpo_inteiro(self):
        """A pele e a roupa numa malha só, para os choques."""
        malha = bmesh.new()
        for objeto in self.partes["pele"] + self.partes["roupa"]:
            copia = objeto.data.copy()
            copia.transform(objeto.matrix_world)
            malha.from_mesh(copia)
            bpy.data.meshes.remove(copia)
        dados = bpy.data.meshes.new("corpo")
        malha.to_mesh(dados)
        malha.free()
        objeto = bpy.data.objects.new("corpo", dados)
        bpy.context.scene.collection.objects.link(objeto)
        return objeto

    def couro(self, risca, irregular, semente):
        """A malha do couro cabeludo, cortada pela risca, com o atributo «nasce» (0 a 1) e um mapa UV próprio."""
        malha = bmesh.new()
        malha.from_mesh(self.pele.data)
        malha.transform(self.pele.matrix_world)
        bmesh.ops.remove_doubles(malha, verts=malha.verts, dist=1e-5)
        fora = [v for v in malha.verts if self.acima_da_linha(np.array(v.co)) < -0.03]
        bmesh.ops.delete(malha, geom=fora, context="VERTS")
        for corte in (0.006, 0.0035):
            compridas = [aresta for aresta in malha.edges if aresta.calc_length() > corte]
            bmesh.ops.subdivide_edges(malha, edges=compridas, cuts=2, use_grid_fill=True)
            bmesh.ops.triangulate(malha, faces=malha.faces)
        if risca is not None:
            geometria = list(malha.verts) + list(malha.edges) + list(malha.faces)
            corte = bmesh.ops.bisect_plane(malha, geom=geometria, plane_co=(risca, 0, 0), plane_no=(1, 0, 0))
            arestas = [peca for peca in corte["geom_cut"] if isinstance(peca, bmesh.types.BMEdge)]
            bmesh.ops.split_edges(malha, edges=arestas)
        return self._acabar_couro(malha, irregular, semente)

    def _acabar_couro(self, malha, irregular, semente):
        """Passa a malha para um objeto, com o atributo «nasce» e o mapa UV."""
        dados = bpy.data.meshes.new("couro")
        malha.to_mesh(dados)
        malha.free()
        pontos = np.empty(len(dados.vertices) * 3)
        dados.vertices.foreach_get("co", pontos)
        pontos = pontos.reshape(-1, 3)
        acima = self.acima_da_linha(pontos) + ondas(pontos, semente) * irregular
        nasce = np.clip(acima / 0.012, 0, 1) ** 1.3  # a linha começa rala
        dados.attributes.new("nasce", "FLOAT", "POINT").data.foreach_set("value", nasce.astype(np.float32))
        # cada ponto do couro tem o seu lugar no mapa: a cabeça vista de cima, aberta como um leque
        centro = np.array([0.0, self.centro[1], self.olhos - self.altura])
        raio = pontos - centro
        abertura = np.arccos(raio[:, 2] / np.linalg.norm(raio, axis=1)) / np.pi
        volta = np.arctan2(raio[:, 1], raio[:, 0])
        mapa = np.stack([0.5 + np.cos(volta) * abertura * 0.7, 0.5 + np.sin(volta) * abertura * 0.7], axis=1)
        cantos = np.empty(len(dados.loops), dtype=np.int32)
        dados.loops.foreach_get("vertex_index", cantos)
        uv = dados.uv_layers.get("couro") or dados.uv_layers.new(name="couro")
        uv.data.foreach_set("uv", mapa[cantos].astype(np.float32).ravel())
        objeto = bpy.data.objects.new("couro", dados)
        bpy.context.scene.collection.objects.link(objeto)
        return objeto


def ondas(pontos, semente):
    """Um ruído suave de -1 a 1, sempre o mesmo para a mesma semente: serve para a linha da testa não ser régua."""
    acaso = np.random.RandomState(semente % 2**32)
    soma = np.zeros(pontos.shape[:-1])
    for tamanho, forca in ((0.030, 0.45), (0.012, 0.35), (0.005, 0.2)):
        for _ in range(4):
            direcao = acaso.normal(size=3)
            direcao /= np.linalg.norm(direcao)
            soma += np.sin(pontos @ direcao * 2 * np.pi / tamanho + acaso.uniform(0, 6.28)) * forca / 2
    return np.clip(soma, -1, 1)


def area_que_nasce(couro):
    """A área do couro cabeludo, em metros quadrados, contando só onde nasce cabelo."""
    dados = couro.data
    dados.calc_loop_triangles()
    nasce = np.empty(len(dados.vertices), dtype=np.float32)
    dados.attributes["nasce"].data.foreach_get("value", nasce)
    total = 0.0
    for triangulo in dados.loop_triangles:
        total += triangulo.area * float(nasce[list(triangulo.vertices)].mean())
    return total
