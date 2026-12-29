"""Exemplo: robô low-poly com esqueleto e duas animações (parado e andar), pronto para o motor.
   node ferramentas/blender/blender.mjs modelo exemplos/blender/robo.py --saida robo.glb --previa robo.png
O script só constrói a cena. O executor exporta o .glb, valida e desenha a pré-visualização."""
from motor_blender import *

azul = material("azul", (0.15, 0.45, 0.9), metal=0.2, rugosidade=0.5)
cinza = material("cinza", (0.55, 0.58, 0.62), metal=0.6, rugosidade=0.4)
luz = material("olhos", (0.1, 0.1, 0.1), emissao=(0.3, 1.0, 0.9), forca=3.0)

# esqueleto (metros; Z para cima; o robô olha para -Y)
arm = esqueleto("esqueleto", [
    ("raiz",   None,    (0, 0, 0.55), (0, 0, 0.75)),
    ("tronco", "raiz",  (0, 0, 0.75), (0, 0, 1.15)),
    ("cabeca", "tronco", (0, 0, 1.15), (0, 0, 1.45)),
    ("braco_e", "tronco", (0.28, 0, 1.1), (0.28, 0, 0.7)),
    ("braco_d", "tronco", (-0.28, 0, 1.1), (-0.28, 0, 0.7)),
    ("perna_e", "raiz", (0.12, 0, 0.55), (0.12, 0, 0.05)),
    ("perna_d", "raiz", (-0.12, 0, 0.55), (-0.12, 0, 0.05)),
])

# peças rígidas, cada uma ligada ao seu osso
partes = {
    "tronco": [caixa("peito", (0.45, 0.3, 0.45), (0, 0, 0.95), mat=azul), caixa("anca", (0.36, 0.26, 0.2), (0, 0, 0.66), mat=cinza)],
    "cabeca": [esfera("cabeca", 0.17, (0, 0, 1.3), mat=cinza), caixa("olhos", (0.2, 0.04, 0.05), (0, -0.15, 1.32), mat=luz)],
    "braco_e": [cilindro("braco_e", 0.05, 0.4, (0.28, 0, 0.9), mat=cinza)],
    "braco_d": [cilindro("braco_d", 0.05, 0.4, (-0.28, 0, 0.9), mat=cinza)],
    "perna_e": [caixa("perna_e", (0.13, 0.15, 0.5), (0.12, 0, 0.3), mat=azul)],
    "perna_d": [caixa("perna_d", (0.13, 0.15, 0.5), (-0.12, 0, 0.3), mat=azul)],
}
rigido(arm, partes, "robo")

# animações: «parado» respira, «andar» balança pernas e braços (ciclo de 24 fotogramas)
animar(arm, "parado", 48, rotacoes={"tronco": {0: (0, 0, 0), 24: (3, 0, 0), 48: (0, 0, 0)}})
animar(arm, "andar", 24, rotacoes={
    "perna_e": {0: (35, 0, 0), 12: (-35, 0, 0), 24: (35, 0, 0)},
    "perna_d": {0: (-35, 0, 0), 12: (35, 0, 0), 24: (-35, 0, 0)},
    "braco_e": {0: (-30, 0, 0), 12: (30, 0, 0), 24: (-30, 0, 0)},
    "braco_d": {0: (30, 0, 0), 12: (-30, 0, 0), 24: (30, 0, 0)},
    "tronco": {0: (0, 0, 4), 12: (0, 0, -4), 24: (0, 0, 4)},
})
