"""Ajudas para criar modelos 3D no Blender (em modo de fundo) que o motor de jogos lê sem problemas.

Uso (num script que corre com ferramentas/blender/blender.mjs, ou com o MCP blender_modelo):

    from motor_blender import *
    limpar()
    verde = material("verde", (0.2, 0.7, 0.3))
    corpo = caixa("corpo", (1, 0.6, 1.4), pos=(0, 0, 1), mat=verde)
    # o script não precisa de exportar: o executor exporta o .glb, valida e gera a pré-visualização

Unidades: metros, Z para cima no Blender (o glTF sai com Y para cima). Cores em 0..1 (linear).
O motor lê: malhas, materiais (cor, emissão, transparência), texturas PNG/JPEG, hierarquia, ossos e animações.
O motor NÃO lê: shape keys (morph targets), compressão Draco/meshopt/KTX2, accessors esparsos.
"""
import json
import math
import os
import sys

import bpy
import bmesh
from mathutils import Euler, Vector

__all__ = [
    "limpar", "material", "caixa", "cilindro", "esfera", "cone", "malha", "juntar", "suavizar",
    "esqueleto", "rigido", "animar", "exportar_glb", "validar", "previa", "importar", "importar_glb",
]


# ---------------------------------------------------------------- cena

def limpar():
    """Cena vazia (sem o cubo, a câmara e a luz de origem)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = "METRIC"


def _ligar(obj):
    bpy.context.scene.collection.objects.link(obj)
    return obj


def material(nome, cor=(0.8, 0.8, 0.8), metal=0.0, rugosidade=0.6, emissao=None, forca=1.0, alfa=1.0, textura=None):
    """Material PBR simples. emissao=(r,g,b) faz brilhar. alfa<1 torna transparente. textura = caminho de um PNG/JPEG."""
    m = bpy.data.materials.get(nome) or bpy.data.materials.new(nome)
    m.use_nodes = True
    nos = m.node_tree.nodes
    p = nos.get("Principled BSDF") or nos.new("ShaderNodeBsdfPrincipled")
    p.inputs["Base Color"].default_value = (*cor[:3], 1.0)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rugosidade
    if emissao is not None:
        p.inputs["Emission Color"].default_value = (*emissao[:3], 1.0)
        p.inputs["Emission Strength"].default_value = forca
    p.inputs["Alpha"].default_value = alfa
    # cor que a pré-visualização (Workbench) mostra: não lê os nós
    m.diffuse_color = (*cor[:3], alfa)
    m.metallic, m.roughness = metal, rugosidade
    if alfa < 1.0:
        for attr, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(m, attr, val)
            except (AttributeError, TypeError):
                pass
    if textura:
        img = bpy.data.images.load(os.path.abspath(textura), check_existing=True)
        t = nos.new("ShaderNodeTexImage")
        t.image = img
        m.node_tree.links.new(t.outputs["Color"], p.inputs["Base Color"])
    return m


# ---------------------------------------------------------------- formas (bmesh: não precisam de interface)

def _objeto(nome, bm, pos, rot, mat, liso):
    me = bpy.data.meshes.new(nome)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = liso
    if mat:
        me.materials.append(mat)
    obj = bpy.data.objects.new(nome, me)
    obj.location = pos
    obj.rotation_euler = Euler([math.radians(a) for a in rot], "XYZ")
    return _ligar(obj)


def caixa(nome, tamanho=(1, 1, 1), pos=(0, 0, 0), rot=(0, 0, 0), mat=None, liso=False):
    """Caixa com as medidas em metros (x, y, z), centrada em pos."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, calc_uvs=True)
    for v in bm.verts:
        v.co.x *= tamanho[0]
        v.co.y *= tamanho[1]
        v.co.z *= tamanho[2]
    return _objeto(nome, bm, pos, rot, mat, liso)


def cilindro(nome, raio=0.5, altura=1.0, pos=(0, 0, 0), rot=(0, 0, 0), mat=None, segmentos=16, liso=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segmentos, radius1=raio, radius2=raio, depth=altura, calc_uvs=True)
    return _objeto(nome, bm, pos, rot, mat, liso)


def cone(nome, raio=0.5, altura=1.0, pos=(0, 0, 0), rot=(0, 0, 0), mat=None, segmentos=16, liso=True):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segmentos, radius1=raio, radius2=0.0, depth=altura, calc_uvs=True)
    return _objeto(nome, bm, pos, rot, mat, liso)


def esfera(nome, raio=0.5, pos=(0, 0, 0), rot=(0, 0, 0), mat=None, segmentos=16, aneis=8, liso=True):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segmentos, v_segments=aneis, radius=raio, calc_uvs=True)
    return _objeto(nome, bm, pos, rot, mat, liso)


def malha(nome, vertices, faces, pos=(0, 0, 0), mat=None, liso=False):
    """Malha à mão: vertices = [(x,y,z), ...], faces = [(i,j,k[,l]), ...] (sentido anti-horário visto de fora)."""
    me = bpy.data.meshes.new(nome)
    me.from_pydata([tuple(v) for v in vertices], [], [tuple(f) for f in faces])
    me.update()
    for poly in me.polygons:
        poly.use_smooth = liso
    if mat:
        me.materials.append(mat)
    obj = bpy.data.objects.new(nome, me)
    obj.location = pos
    return _ligar(obj)


def suavizar(obj, liso=True):
    for poly in obj.data.polygons:
        poly.use_smooth = liso


def juntar(objetos, nome):
    """Junta vários objetos de malha num só (o primeiro manda no nome e na origem)."""
    objetos = list(objetos)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in objetos:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objetos[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = nome
    obj.data.name = nome
    return obj


# ---------------------------------------------------------------- esqueleto e animação

def esqueleto(nome, ossos, pos=(0, 0, 0)):
    """Cria um esqueleto. ossos: [(nome, pai ou None, (x,y,z) da base, (x,y,z) da ponta), ...] em metros.
    A ordem tem de pôr cada pai antes dos filhos."""
    arm = bpy.data.armatures.new(nome)
    obj = bpy.data.objects.new(nome, arm)
    obj.location = pos
    _ligar(obj)
    for o in bpy.context.selected_objects:
        o.select_set(False)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    feitos = {}
    for osso, pai, cabeca, cauda in ossos:
        b = arm.edit_bones.new(osso)
        b.head = Vector(cabeca)
        b.tail = Vector(cauda)
        if pai:
            b.parent = feitos[pai]
        feitos[osso] = b
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def rigido(arm, partes, nome):
    """Liga peças rígidas aos ossos e junta tudo numa só malha com pele.
    partes: {"osso": [objetos...], ...}. Cada peça segue o seu osso com peso 1 (bom para robôs, props, personagens low-poly)."""
    todos = []
    for osso, objetos in partes.items():
        if osso not in arm.data.bones:
            raise ValueError(f"rigido: o osso «{osso}» não existe em {arm.name}")
        for o in [objetos] if not isinstance(objetos, (list, tuple)) else objetos:
            grupo = o.vertex_groups.new(name=osso)
            grupo.add([v.index for v in o.data.vertices], 1.0, "REPLACE")
            todos.append(o)
    malha_final = juntar(todos, nome)
    mod = malha_final.modifiers.new("Esqueleto", "ARMATURE")
    mod.object = arm
    malha_final.parent = arm
    return malha_final


def animar(arm, nome, quadros, fps=24, rotacoes=None, posicoes=None, ciclo=True):
    """Cria uma animação (um 'clip') para o esqueleto.
    quadros: número de fotogramas (o último repete o primeiro se ciclo=True).
    rotacoes: {"osso": {fotograma: (rx, ry, rz) em GRAUS}}; posicoes: {"osso": {fotograma: (x, y, z) em metros}}.
    Cada animação fica numa faixa NLA com o seu nome: o motor vê-as pelo nome."""
    bpy.context.scene.render.fps = fps
    bpy.context.view_layer.objects.active = arm
    ad = arm.animation_data_create()
    accao = bpy.data.actions.new(nome)
    ad.action = accao
    for osso, chaves in (rotacoes or {}).items():
        pb = arm.pose.bones[osso]
        pb.rotation_mode = "XYZ"
        for f, (rx, ry, rz) in sorted(chaves.items()):
            pb.rotation_euler = Euler((math.radians(rx), math.radians(ry), math.radians(rz)), "XYZ")
            pb.keyframe_insert("rotation_euler", frame=f)
    for osso, chaves in (posicoes or {}).items():
        pb = arm.pose.bones[osso]
        for f, p in sorted(chaves.items()):
            pb.location = p
            pb.keyframe_insert("location", frame=f)
    ad.action = None
    faixa = ad.nla_tracks.new()
    faixa.name = nome
    tira = faixa.strips.new(nome, 0, accao)
    tira.name = nome
    # volta à pose de repouso para a próxima animação começar limpa
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
    return accao


# ---------------------------------------------------------------- exportar, validar, pré-visualizar

def exportar_glb(caminho, animacoes=True):
    """Exporta para .glb sem compressão, com Y para cima e sem câmaras nem luzes, como o motor precisa."""
    caminho = os.path.abspath(caminho)
    os.makedirs(os.path.dirname(caminho), exist_ok=True)
    pedido = dict(
        filepath=caminho, export_format="GLB", export_apply=True, export_yup=True,
        export_cameras=False, export_lights=False, export_morph=False,
        export_draco_mesh_compression_enable=False, export_image_format="AUTO",
        export_skins=True, export_animations=animacoes, export_animation_mode="NLA_TRACKS",
        export_force_sampling=True, export_optimize_animation_size=False,
    )
    # nomes de opções mudam entre versões do Blender: só passa as que existem
    validos = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    bpy.ops.export_scene.gltf(**{k: v for k, v in pedido.items() if k in validos})
    return caminho


def importar(caminho):
    """Abre numa cena vazia um .glb, .gltf, .fbx, .obj, .stl, .ply, .dae ou .usd/.usdc/.usda."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    c = os.path.abspath(caminho)
    ext = os.path.splitext(c)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=c)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=c)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=c)
    elif ext == ".stl":
        bpy.ops.wm.stl_import(filepath=c)
    elif ext == ".ply":
        bpy.ops.wm.ply_import(filepath=c)
    elif ext == ".dae":
        bpy.ops.wm.collada_import(filepath=c)
    elif ext in (".usd", ".usdc", ".usda"):
        bpy.ops.wm.usd_import(filepath=c)
    else:
        raise ValueError(f"formato {ext} não suportado. Usa glb, gltf, fbx, obj, stl, ply, dae ou usd.")


importar_glb = importar  # nome antigo


def validar(max_triangulos=20000, max_ossos=64, max_textura=2048):
    """Relatório do que o motor vai receber. 'avisos' lista o que pode dar problemas."""
    dg = bpy.context.evaluated_depsgraph_get()
    malhas, tri, ossos, avisos = [], 0, 0, []
    for o in bpy.data.objects:
        if o.type == "MESH":
            e = o.evaluated_get(dg)
            m = e.to_mesh()
            t = sum(len(p.vertices) - 2 for p in m.polygons)
            e.to_mesh_clear()
            tri += t
            malhas.append({"nome": o.name, "triangulos": t, "materiais": len(o.material_slots)})
            if o.data.shape_keys:
                avisos.append(f"«{o.name}» tem shape keys: o motor não lê morph targets. Apaga-as ou aplica-as.")
            if any(s < 0 for s in o.scale):
                avisos.append(f"«{o.name}» tem escala negativa: aplica a escala (Ctrl+A) para não inverter faces.")
            if t > max_triangulos:
                avisos.append(f"«{o.name}» tem {t} triângulos (> {max_triangulos}): pesado para telemóveis.")
            if not o.material_slots:
                avisos.append(f"«{o.name}» não tem material: sai branca.")
        elif o.type == "ARMATURE":
            ossos += len(o.data.bones)
    if ossos > max_ossos:
        avisos.append(f"{ossos} ossos (> {max_ossos}): reduz para o desenho 3D não ficar lento.")
    for img in bpy.data.images:
        if img.size[0] > max_textura or img.size[1] > max_textura:
            avisos.append(f"A textura «{img.name}» tem {img.size[0]}x{img.size[1]}: usa no máximo {max_textura}.")
    animacoes = sorted({t.name for o in bpy.data.objects if o.animation_data for t in o.animation_data.nla_tracks}
                       | {a.name for a in bpy.data.actions})
    if ossos and not animacoes:
        avisos.append("Há um esqueleto mas nenhuma animação.")
    pts = [o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == "MESH" for c in o.bound_box]
    caixa_ = None
    if pts:
        lo = [min(p[i] for p in pts) for i in range(3)]
        hi = [max(p[i] for p in pts) for i in range(3)]
        caixa_ = {"min": [round(x, 3) for x in lo], "max": [round(x, 3) for x in hi], "tamanho": [round(hi[i] - lo[i], 3) for i in range(3)]}
        if max(hi[i] - lo[i] for i in range(3)) > 100:
            avisos.append("O modelo tem mais de 100 m: confirma a escala (1 unidade = 1 metro).")
    return {
        "malhas": malhas, "triangulos": tri, "ossos": ossos, "animacoes": animacoes,
        "materiais": sorted(m.name for m in bpy.data.materials), "texturas": sorted(i.name for i in bpy.data.images if i.users),
        "caixa": caixa_, "avisos": avisos,
    }


def previa(caminho_png, vistas=("frente", "lado", "cima", "3/4"), tamanho=360, quadro=None):
    """Desenha o modelo de vários lados (Workbench, rápido) e junta num só PNG para uma IA ver.
    quadro: fotograma a mostrar (para ver uma pose da animação)."""
    import numpy as np
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x = sc.render.resolution_y = tamanho
    sc.render.film_transparent = False
    sh = sc.display.shading
    sh.light, sh.color_type, sh.show_cavity = "STUDIO", "MATERIAL", False
    try:
        sc.world = bpy.data.worlds.new("fundo")
        sc.world.color = (0.16, 0.18, 0.24)
    except Exception:
        pass
    if quadro is not None:
        sc.frame_set(int(quadro))
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in bpy.data.objects:
        if o.type == "MESH":
            pts += [o.matrix_world @ Vector(c) for c in o.evaluated_get(dg).bound_box]
    if not pts:
        raise RuntimeError("previa: não há malhas na cena")
    centro = sum(pts, Vector()) / len(pts)
    raio = max((p - centro).length for p in pts) or 1.0
    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = 50
    cam = bpy.data.objects.new("cam", cam_d)
    _ligar(cam)
    sc.camera = cam
    ang = {"frente": (90, 0, 0), "lado": (90, 0, 90), "cima": (0, 0, 0), "3/4": (70, 0, 35), "tras": (90, 0, 180)}
    dist = raio * 3.2
    folhas = []
    for v in vistas:
        rx, ry, rz = ang[v]
        e = Euler([math.radians(a) for a in (rx, ry, rz)], "XYZ")
        cam.rotation_euler = e
        cam.location = centro + e.to_matrix() @ Vector((0, 0, dist))
        base = os.path.splitext(caminho_png)[0] + f".{v.replace('/', '-')}.png"
        sc.render.filepath = base
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(base)
        px = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(px)
        folhas.append(px.reshape(tamanho, tamanho, 4))
        bpy.data.images.remove(img)
        os.remove(base)
    folha = np.concatenate(folhas, axis=1)
    saida = bpy.data.images.new("folha", width=folha.shape[1], height=tamanho, alpha=True)
    saida.pixels.foreach_set(folha.ravel())
    saida.filepath_raw = os.path.abspath(caminho_png)
    saida.file_format = "PNG"
    saida.save()
    return caminho_png
