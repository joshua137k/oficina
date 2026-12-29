"""Corre dentro do Blender: põe cabelo em fios numa pessoa .glb e grava um .fios. Chama-se com penteado.mjs.

O pedido vem em JSON na variável MOTOR_PENTEADO:
  { "pessoa": ".glb", "saida": ".fios", "penteado": "liso", "fios": 40000 ou null, "guias": 400, "cor": "castanho",
    "comprimento": null, "testa": null, "cantos": null,
    "franja": null, "semente": 1, "fotos": "pasta ou null", "relatorio": ".json" }
Com "desenhar" em vez de "penteado", não faz cabelo: só fotografa o .fios que lá estiver.
"""
import json
import os
import sys
import time
import traceback

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from penteados import ficheiro, montar  # noqa: E402
from penteados.estilos import CORES, ESTILOS  # noqa: E402
from penteados.pessoa import Pessoa, para_linear  # noqa: E402


FIOS = 40000  # quando nem o pedido nem o penteado dizem quantos


def cor_pedida(texto, da_pessoa, do_estilo):
    """Um nome da lista, ou «#rrggbb» (sRGB) para a ponta, com a raiz mais escura.

    Sem pedido, a cor é a do cabelo que a pessoa já trazia; se não trazia nenhum, a do penteado.
    """
    if not texto and da_pessoa:
        return [v * 0.7 for v in da_pessoa], [v * 1.3 for v in da_pessoa]
    texto = texto or do_estilo
    if texto in CORES:
        return CORES[texto]
    if not texto.startswith("#") or len(texto) != 7:
        raise ValueError(f"não conheço a cor «{texto}»: usa #rrggbb ou {', '.join(CORES)}")
    partes = [int(texto[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    ponta = [para_linear(parte) for parte in partes]
    return [p * 0.45 for p in ponta], ponta


def cabecalho(pedido, estilo, feito, cor_da_pessoa):
    """O JSON do ficheiro, sem o que se sabe pelas listas."""
    raiz, ponta = cor_pedida(pedido.get("cor"), cor_da_pessoa, estilo["cor"])
    grossura = estilo.get("grossura", (0.00008, 0.00004))
    capsulas = []
    for capsula in feito["choque"]:
        capsulas.append({
            "osso": capsula["osso"],
            "de": [round(float(v), 5) for v in ficheiro.para_o_motor(capsula["de"])],
            "ate": [round(float(v), 5) for v in ficheiro.para_o_motor(capsula["ate"])],
            "raio": round(capsula["raio"], 5),
        })
    return {
        "nome": pedido["penteado"], "autor": "Oficina (penteado.mjs)", "licenca": "",
        "modelo": os.path.basename(pedido["pessoa"]), "osso": "head", "semente": pedido["semente"],
        "grossura": {"raiz": grossura[0], "ponta": grossura[1]},
        "cor": {"raiz": [round(v, 5) for v in raiz], "ponta": [round(v, 5) for v in ponta]},
        "fisica": estilo["fisica"], "choque": capsulas, "esconder": ["hair__*"],
    }


def medir_a_testa(pessoa, raizes):
    """Das sobrancelhas às primeiras raízes a sério (o 5.º por cento mais baixo), a meio da testa, em metros."""
    ao_meio = raizes[(np.abs(raizes[:, 0]) < 0.012) & (raizes[:, 1] < pessoa.centro[1]) & (raizes[:, 2] > pessoa.olhos)]
    return float(np.percentile(ao_meio[:, 2], 5) - pessoa.sobrancelha)


def pentear(pedido):
    """Faz o penteado pedido e grava-o."""
    estilo = dict(ESTILOS[pedido["penteado"]])
    if pedido.get("comprimento"):
        estilo["comprimento"] = pedido["comprimento"]
    if pedido.get("franja"):
        if estilo["pentear"] != "caido":
            raise ValueError(f"o penteado «{pedido['penteado']}» não leva franja: só o liso, o ondulado e o cacheado")
        estilo["franja"] = pedido["franja"]
    pessoa = Pessoa(pedido["pessoa"], pedido.get("testa"), pedido.get("cantos"))
    quantos = pedido.get("fios") or estilo.get("fios", FIOS)
    feito = montar.fazer(pessoa, estilo, quantos, pedido["guias"], pedido["semente"])
    ficheiro.escrever(pedido["saida"], {
        "cabecalho": cabecalho(pedido, estilo, feito, pessoa.cor_do_cabelo()),
        "posicoes": ficheiro.para_o_motor(feito["posicoes"]), "guias": ficheiro.para_o_motor(feito["guias"]),
        "quais": feito["quais"], "pesos": feito["pesos"], "tom": feito["tom"],
    })
    return {"fios": len(feito["posicoes"]), "pontos": feito["posicoes"].shape[1], "guias": len(feito["guias"]),
            "testa": medir_a_testa(pessoa, feito["posicoes"][:, 0]), "nariz": pessoa.nariz,
            "bytes": os.path.getsize(pedido["saida"])}


def principal():
    """Faz o pedido e escreve o relatório, também quando corre mal."""
    pedido = json.loads(os.environ["MOTOR_PENTEADO"])
    relatorio = {"ok": False}
    inicio = time.time()
    try:
        if pedido.get("penteado"):
            relatorio.update(pentear(pedido))
            relatorio["segundos"] = round(time.time() - inicio, 1)
        if pedido.get("fotos"):
            from penteados import fotografar
            relatorio["fotos"] = fotografar.fotografar(pedido)
        relatorio["ok"] = True
    except Exception:
        relatorio["erro"] = traceback.format_exc()
    with open(pedido["relatorio"], "w", encoding="utf-8") as saida:
        json.dump(relatorio, saida, ensure_ascii=False)


principal()
