"""Os nós de cabelo que vêm com o Blender, postos a trabalhar sem janela."""
import os

import bpy
import numpy as np

FICHEIRO_DOS_NOS = ("datafiles", "assets", "nodes", "procedural_hair_node_assets.blend")


def grupo(nome):
    """O grupo de nós `nome` da biblioteca do Blender (só o traz uma vez)."""
    existente = bpy.data.node_groups.get(nome)
    if existente:
        return existente
    caminho = os.path.join(bpy.utils.resource_path("LOCAL"), *FICHEIRO_DOS_NOS)
    with bpy.data.libraries.load(caminho) as (_, destino):
        destino.node_groups = [nome]
    return bpy.data.node_groups[nome]


def _entradas(arvore):
    """As entradas do grupo por nome. Um nome repetido fica «Seed», «Seed 2»…"""
    por_nome = {}
    for item in arvore.interface.items_tree:
        if item.item_type != "SOCKET" or item.in_out != "INPUT":
            continue
        nome = item.name
        repetido = 2
        while nome in por_nome:
            nome = f"{item.name} {repetido}"
            repetido += 1
        por_nome[nome] = item.identifier
    return por_nome


def _dar_valor(entradas, identificador, valor):
    """Um valor, ou «@nome» para ler um número de cada fio."""
    entrada = getattr(entradas, identificador)
    if isinstance(valor, str) and valor.startswith("@"):
        entrada.type = "ATTRIBUTE"
        entrada.attribute_name = valor[1:]
    else:
        entrada.value = valor


def juntar_no(objeto, nome, opcoes):
    """Junta ao objeto um modificador com o grupo `nome`. Um valor «@abc» lê o atributo abc de cada fio."""
    arvore = nome if isinstance(nome, bpy.types.NodeTree) else grupo(nome)
    modificador = objeto.modifiers.new(arvore.name, "NODES")
    modificador.node_group = arvore
    por_nome = _entradas(arvore)
    for chave, valor in opcoes.items():
        if chave not in por_nome:
            raise KeyError(f"o nó «{arvore.name}» não tem a entrada «{chave}»: {list(por_nome)}")
        _dar_valor(modificador.properties.inputs, por_nome[chave], valor)
    return modificador


def criar_curvas(nome, pontos, superficie=None):
    """Um objeto de cabelo com `pontos` (fios, pontos, 3)."""
    dados = bpy.data.hair_curves.new(nome)
    fios, quantos = pontos.shape[:2]
    if fios:
        dados.add_curves([quantos] * fios)
        dados.attributes["position"].data.foreach_set("vector", pontos.astype(np.float32).ravel())
    if superficie:
        dados.surface = superficie
        dados.surface_uv_map = "couro"
    objeto = bpy.data.objects.new(nome, dados)
    bpy.context.scene.collection.objects.link(objeto)
    return objeto


def dar_atributo(objeto, nome, valores):
    """Um número por fio, para os nós lerem com «@nome»."""
    dados = objeto.data
    atributo = dados.attributes.get(nome) or dados.attributes.new(nome, "FLOAT", "CURVE")
    atributo.data.foreach_set("value", np.asarray(valores, dtype=np.float32))


def ler_pontos(dados):
    """Os pontos das curvas, (fios, pontos, 3). Todos os fios têm de ter o mesmo número de pontos."""
    total = len(dados.points)
    if total == 0:
        raise RuntimeError("os nós do Blender não deram fios nenhuns")
    lista = np.empty(total * 3, dtype=np.float32)
    dados.attributes["position"].data.foreach_get("vector", lista)
    return lista.reshape(len(dados.curves), -1, 3).astype(np.float64)


def calcular(objeto):
    """Corre os modificadores, devolve os pontos e apaga o objeto."""
    avaliado = objeto.evaluated_get(bpy.context.evaluated_depsgraph_get())
    for modificador in avaliado.modifiers:
        for aviso in getattr(modificador, "node_warnings", []):
            if aviso.type == "ERROR":
                raise RuntimeError(f"{modificador.name}: {aviso.message}")
    pontos = ler_pontos(avaliado.data)
    dados = objeto.data
    bpy.data.objects.remove(objeto)
    bpy.data.hair_curves.remove(dados)
    return pontos


def passar(pontos, passos, atributos=None):
    """Passa os fios por uma lista de nós: [("Curl Hair Curves", {...}), ...]."""
    objeto = criar_curvas("fios", pontos)
    for nome, valores in (atributos or {}).items():
        dar_atributo(objeto, nome, valores)
    for nome, opcoes in passos:
        juntar_no(objeto, nome, opcoes)
    return calcular(objeto)
