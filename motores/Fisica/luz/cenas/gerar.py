"""Cenas de teste da ótica. Uso: py gerar.py  (cria prisma.json e otica.json nesta pasta)"""
import json, math, os
AQUI = os.path.dirname(os.path.abspath(__file__))
ID = [1,0,0,0, 0,1,0,0, 0,0,1,0]

def poli(faces):
    p, i = [], []
    for f in faces:
        b = len(p) // 3
        for v in f: p += v
        for k in range(1, len(f) - 1): i += [b, b + k, b + k + 1]
    return dict(posicao=p, normal=[], uv=[], cor=[], indices=i)
def caixa(c, l):
    x, y, z = c; a, b, d = (k / 2 for k in l)
    v = lambda i, j, k: [x + a * i, y + b * j, z + d * k]
    return poli([[v(-1,-1,1),v(1,-1,1),v(1,1,1),v(-1,1,1)], [v(1,-1,-1),v(-1,-1,-1),v(-1,1,-1),v(1,1,-1)],
                 [v(1,-1,1),v(1,-1,-1),v(1,1,-1),v(1,1,1)], [v(-1,-1,-1),v(-1,-1,1),v(-1,1,1),v(-1,1,-1)],
                 [v(-1,1,1),v(1,1,1),v(1,1,-1),v(-1,1,-1)], [v(-1,-1,-1),v(1,-1,-1),v(1,-1,1),v(-1,-1,1)]])
def esfera(c, r, n=64):
    p, q, i = [], [], []
    for a in range(n + 1):
        t = math.pi * a / n
        for b in range(2 * n + 1):
            f = math.pi * b / n
            u = [math.sin(t) * math.cos(f), math.cos(t), math.sin(t) * math.sin(f)]
            q += u; p += [c[k] + r * u[k] for k in range(3)]
            if a < n and b < 2 * n:
                k = a * (2 * n + 1) + b
                i += [k, k + 1, k + 2 * n + 1, k + 1, k + 2 * n + 2, k + 2 * n + 1]
    return dict(posicao=p, normal=q, uv=[], cor=[], indices=i)
def prisma(pontos, y0, y1):
    n = len(pontos)
    b = [[x, y0, z] for x, z in pontos]; t = [[x, y1, z] for x, z in pontos]
    return poli([b[::-1], t] + [[b[k], b[(k+1)%n], t[(k+1)%n], t[k]] for k in range(n)])

class Cena:
    def __init__(s, cam, alvo, fov, ceu):
        s.m, s.g, s.o = [], [], []
        s.k = dict(tipo="cena-motor", fisico=True, largura=1280, altura=720, ceu=ceu, chao=ceu, fundo=ceu, texturas=[], materiais=s.m, malhas=s.g,
                   fotogramas=[dict(camara=dict(pos=cam, alvo=alvo, fov=fov), objetos=s.o, luzes=[])])
    def por(s, malha, **mat):
        s.g.append(malha); s.m.append(mat)
        s.o.append(dict(malha=len(s.g) - 1, material=len(s.m) - 1, m=ID, cor=[1,1,1], emite=0))
    def gravar(s, nome):
        json.dump(s.k, open(os.path.join(AQUI, nome), "w"))

# ---------- prisma de Newton: vidro flint denso (SF10) a separar luz branca ----------
c = Cena([1.45, 0.95, -0.55], [1.02, 0.2, -1.75], 50, [0.012] * 3)
c.por(caixa([0, -0.05, 0], [8, 0.1, 8]), cor=[0.75] * 3, rugosidade=1)
A, L, n = math.radians(60), 0.5, 1.728
# desvio mínimo: o raio entra ao longo de +x e atravessa o prisma paralelo à base
i1 = math.asin(n * math.sin(A / 2))
R = L / math.sqrt(3)
base = [(R * math.sin(k * 2 * math.pi / 3), -R * math.cos(k * 2 * math.pi / 3)) for k in range(3)]  # vértice em -z
g = i1 - A / 2  # roda até a normal da face de entrada fazer i1 com +x
rot = lambda p, a: (p[0] * math.cos(a) - p[1] * math.sin(a), p[0] * math.sin(a) + p[1] * math.cos(a))
c.por(prisma([rot(p, g) for p in base], 0.001, 0.35), cor=[1] * 3, transmissao=1, ior=n, abbe=28.4)
# fonte: fenda luminosa dentro de uma caixa preta com abertura
c.por(caixa([-2.6, 0.5, 0], [0.01, 1.0, 0.02]), cor=[0] * 3, emissivo=[2500] * 3)
PRETO = dict(cor=[0.02] * 3, rugosidade=1)
for z in (-1, 1):
    c.por(caixa([-0.55, 0.6, z * 0.757], [0.02, 1.2, 1.5]), **PRETO)
    c.por(caixa([-1.6, 0.6, z * 0.3], [2.1, 1.2, 0.02]), **PRETO)
c.por(caixa([-1.6, 1.2, 0], [2.1, 0.02, 0.62]), **PRETO)
c.por(caixa([-2.68, 0.6, 0], [0.02, 1.2, 0.62]), **PRETO)
# ecrã branco a 2,6 m, de frente para o raio que sai com o desvio mínimo (59,5°)
d = 2 * i1 - A
ux, uz = math.cos(d), -math.sin(d)
e = [2.6 * ux, 2.6 * uz]
q = lambda a, y, f=0: [e[0] - uz * a + ux * f, y, e[1] + ux * a + uz * f]
c.por(poli([[q(-0.55, 0), q(0.55, 0), q(0.55, 0.5), q(-0.55, 0.5)]]), cor=[0.85] * 3, rugosidade=1)
c.gravar("prisma.json")

# ---------- mesa: vidro, bolha de sabão, metais quentes, dupla fenda ----------
c = Cena([0, 1.15, 4.6], [0, 0.55, 0], 36, [0.05, 0.055, 0.07])
c.por(caixa([0, -0.05, 0], [14, 0.1, 10]), cor=[0.32, 0.3, 0.29], rugosidade=0.45)
c.por(caixa([0, 3.6, 1.2], [2.6, 0.02, 0.5]), cor=[0] * 3, emissivo=[7] * 3)
c.por(caixa([-3.2, 1.6, 1.0], [0.02, 2.0, 0.5]), cor=[0] * 3, emissivo=[6] * 3)
c.por(esfera([-1.55, 0.42, 0.25], 0.42), cor=[1] * 3, transmissao=1, ior=1.5168, abbe=64.17)
c.por(esfera([-0.5, 0.62, -0.1], 0.5), cor=[1] * 3, transmissao=1, ior=1.0, pelicula=dict(n=1.33, cima=80, baixo=750))
for k, t in enumerate((950, 1100, 1300, 1500)):
    c.por(esfera([0.42 + 0.42 * k, 0.17, 0.55], 0.17, 32), cor=[0.3] * 3, temperatura=t, referencia=1500, brilho=4, rugosidade=0.5)
# riscas da dupla fenda com luz branca: fendas de 4 µm a 20 µm, ecrã de ±5°
def cie(l):
    s = lambda m, a, b: math.exp(-0.5 * ((l - m) / (a if l < m else b)) ** 2)
    x = 1.056 * s(599.8, 37.9, 31.0) + 0.362 * s(442.0, 16.0, 26.7) - 0.065 * s(501.1, 20.4, 26.2)
    y = 0.821 * s(568.8, 46.9, 40.5) + 0.286 * s(530.9, 16.3, 31.1)
    z = 1.217 * s(437.0, 11.8, 36.0) + 0.681 * s(459.0, 26.0, 13.8)
    return [3.2404542 * x - 1.5371385 * y - 0.4985314 * z, -0.969266 * x + 1.8760108 * y + 0.041556 * z, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z]
def fendas(l, s, a=4000, d=20000):
    u = math.pi * a * s / l
    return (1 if abs(u) < 1e-9 else math.sin(u) / u) ** 2 * math.cos(math.pi * d * s / l) ** 2
LS = range(380, 781, 5)
branco = [sum(cie(l)[k] for l in LS) for k in range(3)]
N = 240
for i in range(N):
    s = math.sin(math.radians(((i + 0.5) / N - 0.5) * 16))
    r = [sum(cie(l)[k] * fendas(l, s) for l in LS) / branco[k] for k in range(3)]
    m = min(0, *r)
    c.por(caixa([1.05 + ((i + 0.5) / N - 0.5) * 2.0, 1.05, -0.6], [2.0 / N, 0.5, 0.01]), cor=[0] * 3, emissivo=[1.6 * (x - m) for x in r])
c.gravar("otica.json")
