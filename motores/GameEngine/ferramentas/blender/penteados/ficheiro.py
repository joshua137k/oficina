"""O ficheiro .fios: escrever e ler. O formato está descrito em docs/GUIA.md, secção «Cabelo em fios»."""
import json
import os
import struct

import numpy as np

VERSAO = 1


def _alinhar(tamanho):
    """O múltiplo de 4 que se segue."""
    return (tamanho + 3) // 4 * 4


def para_o_motor(pontos):
    """Do Blender (Z para cima) para o glTF e o motor (Y para cima)."""
    pontos = np.asarray(pontos)
    return np.stack([pontos[..., 0], pontos[..., 2], -pontos[..., 1]], axis=-1)


def para_o_blender(pontos):
    """Do motor (Y para cima) para o Blender (Z para cima)."""
    pontos = np.asarray(pontos)
    return np.stack([pontos[..., 0], -pontos[..., 2], pontos[..., 1]], axis=-1)


def _numero(valor):
    return round(float(valor), 6)


def escrever(caminho, penteado):
    """Grava o penteado. `posicoes` e `guias` já vêm no espaço do motor.

    penteado: dicionário com o JSON do cabeçalho em `cabecalho`, e as listas `posicoes` (fios, pontos, 3),
    `guias` (guias, pontos, 3), `quais` (fios, 3), `pesos` (fios, 3) e `tom` (fios).
    """
    posicoes = penteado["posicoes"].astype(np.float64)
    minimo = np.floor(posicoes.min(axis=(0, 1)) * 1e4) / 1e4
    maximo = np.ceil(posicoes.max(axis=(0, 1)) * 1e4) / 1e4
    fios, pontos = posicoes.shape[:2]
    juntos = np.zeros((fios, pontos, 4), "<u2")
    juntos[..., :3] = np.rint((posicoes - minimo) / (maximo - minimo) * 65535)
    quais = np.zeros((fios, 4), "<u2")
    quais[:, :3] = penteado["quais"]
    pesos = np.zeros((fios, 4), "u1")
    pesos[:, :3] = penteado["pesos"]
    pesos[:, 3] = penteado["tom"]
    listas = {
        "posicoes": juntos.tobytes(),
        "guias": penteado["guias"].astype("<f4").tobytes(),
        "quais": quais.tobytes(),
        "pesos": pesos.tobytes(),
    }
    onde = 0
    indice = {}
    for nome, dados in listas.items():
        indice[nome] = {"onde": onde, "bytes": len(dados)}
        onde += _alinhar(len(dados))
    cabecalho = dict(penteado["cabecalho"])
    cabecalho.update({
        "fios": fios,
        "pontos": pontos,
        "guias": penteado["guias"].shape[0],
        "pontosDaGuia": penteado["guias"].shape[1],
        "caixa": {"min": [_numero(v) for v in minimo], "max": [_numero(v) for v in maximo]},
        "listas": indice,
    })
    texto = json.dumps(cabecalho, ensure_ascii=False).encode("utf-8")
    texto += b" " * (_alinhar(len(texto)) - len(texto))
    # primeiro para o lado: quem estiver a ler o ficheiro antigo nunca apanha um a meio
    provisorio = f"{caminho}.novo"
    with open(provisorio, "wb") as saida:
        saida.write(b"FIOS" + struct.pack("<II", VERSAO, len(texto)) + texto)
        for dados in listas.values():
            saida.write(dados + b"\0" * (_alinhar(len(dados)) - len(dados)))
    os.replace(provisorio, caminho)


def ler(caminho):
    """Abre um .fios. Devolve o cabeçalho e as listas, ainda no espaço do motor."""
    with open(caminho, "rb") as entrada:
        dados = entrada.read()
    versao, tamanho = struct.unpack("<II", dados[4:12])
    if dados[:4] != b"FIOS" or versao != VERSAO:
        raise ValueError(f"{caminho} não é um .fios da versão {VERSAO}")
    cabecalho = json.loads(dados[12:12 + tamanho])

    def lista(nome, tipo, forma):
        parte = cabecalho["listas"][nome]
        inicio = 12 + tamanho + parte["onde"]
        return np.frombuffer(dados[inicio:inicio + parte["bytes"]], tipo).reshape(forma)

    fios = cabecalho["fios"]
    minimo = np.array(cabecalho["caixa"]["min"])
    maximo = np.array(cabecalho["caixa"]["max"])
    juntos = lista("posicoes", "<u2", (fios, cabecalho["pontos"], 4))
    return {
        "cabecalho": cabecalho,
        "posicoes": minimo + juntos[..., :3] / 65535 * (maximo - minimo),
        "guias": lista("guias", "<f4", (cabecalho["guias"], cabecalho["pontosDaGuia"], 3)),
        "quais": lista("quais", "<u2", (fios, 4))[:, :3],
        "pesos": lista("pesos", "u1", (fios, 4))[:, :3],
        "tom": lista("pesos", "u1", (fios, 4))[:, 3],
    }
