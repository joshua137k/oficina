"""Fotografias de um .fios já gravado, na cabeça da pessoa: é a prova de que o ficheiro ficou bem."""
import math
import os

import bpy
import numpy as np
from mathutils import Vector

from . import ficheiro, nos
from .pessoa import Pessoa

# nome: (volta em graus, subida em graus)
VISTAS = {"frente": (0, 0), "lado": (90, 0), "tras": (180, 0), "tres-quartos": (38, 6), "cima": (20, 65)}
AZIMUTE = 0.35  # a aspereza do fio à volta dele
LARGURA = 5.969 - 0.215 * AZIMUTE + 2.532 * AZIMUTE**2 - 10.73 * AZIMUTE**3 + 5.574 * AZIMUTE**4


def _quanto_absorve(cor):
    """Quanta luz o fio come por dentro, para um cabelo cheio ficar com esta cor.

    A conta do Cycles (de Chiang) supõe luz a saltar entre muitos fios. Nas pontas e no cabelo curto há poucos, e o
    preto saía cinzento e o castanho louro. Por isso as cores escuras comem mais, perto do que a melanina come.
    """
    absorve = [(math.log(max(parte, 1e-4)) / LARGURA) ** 2 for parte in cor]
    a_mais = 1 + 4.6 * max(min(absorve) - 0.27, 0)
    return [parte * a_mais for parte in absorve]


def _material(cor):
    """Cabelo de fio, com a cor da raiz à ponta e uma variação de fio para fio."""
    material = bpy.data.materials.new("cabelo")
    nos_dele = material.node_tree.nodes
    ligar = material.node_tree.links.new
    nos_dele.clear()
    fio = nos_dele.new("ShaderNodeBsdfHairPrincipled")
    fio.model = "CHIANG"
    fio.parametrization = "ABSORPTION"
    fio.inputs["Roughness"].default_value = 0.28
    fio.inputs["Radial Roughness"].default_value = AZIMUTE
    fio.inputs["Random Roughness"].default_value = 0.2
    informacao = nos_dele.new("ShaderNodeHairInfo")
    rampa = nos_dele.new("ShaderNodeValToRGB")
    rampa.color_ramp.elements[0].color = (*_quanto_absorve(cor["raiz"]), 1)
    rampa.color_ramp.elements[1].color = (*_quanto_absorve(cor["ponta"]), 1)
    tom = nos_dele.new("ShaderNodeHueSaturation")
    brilho = nos_dele.new("ShaderNodeMapRange")
    brilho.inputs["To Min"].default_value = 0.6
    brilho.inputs["To Max"].default_value = 1.4
    saida = nos_dele.new("ShaderNodeOutputMaterial")
    ligar(informacao.outputs["Intercept"], rampa.inputs["Fac"])
    ligar(informacao.outputs["Random"], brilho.inputs["Value"])
    ligar(brilho.outputs["Result"], tom.inputs["Value"])
    ligar(rampa.outputs["Color"], tom.inputs["Color"])
    ligar(tom.outputs["Color"], fio.inputs["Absorption Coefficient"])
    ligar(fio.outputs[0], saida.inputs["Surface"])
    return material


def _dar_cabelo(penteado):
    """Põe na cena os fios do ficheiro, com a grossura e a cor que ele diz."""
    fios = ficheiro.para_o_blender(penteado["posicoes"])
    objeto = nos.criar_curvas("cabelo", fios)
    grossura = penteado["cabecalho"]["grossura"]
    raios = np.linspace(grossura["raiz"], grossura["ponta"], fios.shape[1])
    raio = objeto.data.attributes.get("radius") or objeto.data.attributes.new("radius", "FLOAT", "POINT")
    raio.data.foreach_set("value", np.tile(raios, len(fios)).astype(np.float32))
    objeto.data.materials.append(_material(penteado["cabecalho"]["cor"]))


def _luz(nome, sitio, alvo, energia, tamanho):
    """Uma luz quadrada virada para o alvo."""
    dados = bpy.data.lights.new(nome, "AREA")
    dados.energy = energia
    dados.size = tamanho
    luz = bpy.data.objects.new(nome, dados)
    luz.location = sitio
    luz.rotation_euler = (alvo - luz.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(luz)


def _preparar(alvo, amostras, contraluz):
    """Cycles na placa gráfica, com três luzes."""
    cena = bpy.context.scene
    cena.render.engine = "CYCLES"
    cena.cycles.samples = amostras
    cena.cycles.use_denoising = True
    cena.cycles.denoiser = "OPENIMAGEDENOISE"
    cena.cycles.sample_clamp_indirect = 3
    cena.cycles_curves.shape = "RIBBONS"
    preferencias = bpy.context.preferences.addons["cycles"].preferences
    preferencias.compute_device_type = "OPTIX"
    preferencias.refresh_devices()
    placas = [aparelho for aparelho in preferencias.devices if aparelho.type == "OPTIX"]
    for aparelho in preferencias.devices:
        aparelho.use = aparelho.type == "OPTIX"
    cena.cycles.device = "GPU" if placas else "CPU"
    cena.view_settings.view_transform = "AgX"
    cena.view_settings.look = "AgX - Medium High Contrast"
    mundo = bpy.data.worlds.new("estudio")
    mundo.node_tree.nodes["Background"].inputs[0].default_value = (0.20, 0.21, 0.235, 1)
    cena.world = mundo
    _luz("principal", alvo + Vector((-1.2, -1.6, 1.1)), alvo, 48, 0.7)
    _luz("enchimento", alvo + Vector((1.7, -1.0, 0.2)), alvo, 12, 1.2)
    _luz("contraluz", alvo + Vector((0.9, 1.7, 1.0)), alvo, contraluz, 0.6)


def fotografar(pedido):
    """Tira as fotografias pedidas. Devolve os caminhos."""
    penteado = ficheiro.ler(pedido["saida"])
    pessoa = Pessoa(pedido["pessoa"])
    for objeto in pessoa.partes["cabelo"]:
        objeto.hide_render = True
    _dar_cabelo(penteado)
    minimo = -penteado["posicoes"][..., 1].max(), penteado["posicoes"][..., 1].min()
    alto = max(-minimo[0], pessoa.topo) + 0.02
    baixo = min(minimo[1], pessoa.olhos - pessoa.altura * 1.9) - 0.01
    tamanho = min(max(alto - baixo, 0.36), 0.62)
    alvo = Vector((0, pessoa.centro[1], alto - tamanho / 2))
    _preparar(Vector((0, pessoa.centro[1], pessoa.olhos)), pedido.get("amostras", 160), pedido.get("contraluz", 9))
    cena = bpy.context.scene
    cena.render.resolution_x = cena.render.resolution_y = pedido.get("lado", 700)
    camara = bpy.data.objects.new("camara", bpy.data.cameras.new("camara"))
    camara.data.lens = 85
    cena.collection.objects.link(camara)
    cena.camera = camara
    distancia = tamanho * 85 / 36
    nome = os.path.splitext(os.path.basename(pedido["saida"]))[0]
    feitas = []
    vistas = pedido.get("vistas") or VISTAS
    for vista in vistas:
        volta, subida = (math.radians(graus) for graus in VISTAS[vista])
        para_la = Vector((math.sin(volta) * math.cos(subida), -math.cos(volta) * math.cos(subida), math.sin(subida)))
        camara.location = alvo + para_la * distancia
        camara.rotation_euler = (-para_la).to_track_quat("-Z", "Y").to_euler()
        cena.render.filepath = os.path.join(pedido["fotos"], f"{nome}-{vista}.png")
        bpy.ops.render.render(write_still=True)
        feitas.append(cena.render.filepath)
    return feitas
