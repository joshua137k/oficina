"""Corre dentro do Blender (blender -b --python executar.py). Lê o pedido de MOTOR_BLENDER_PEDIDO (JSON):
   { "script": "caminho .py", "importar": "caminho .glb", "saida": ".glb", "previa": ".png", "vistas": [...], "quadro": n, "relatorio": ".json" }
Fluxo: limpar -> script do utilizador (ou importar um .glb) -> exportar .glb -> validar -> pré-visualização."""
import json
import os
import sys
import traceback

pedido = json.loads(os.environ["MOTOR_BLENDER_PEDIDO"])
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import motor_blender as mb  # noqa: E402

rel = {"ok": False, "ficheiro": None, "previa": None, "erro": None}
try:
    if pedido.get("importar"):
        mb.importar(pedido["importar"])
    else:
        mb.limpar()
        codigo = open(pedido["script"], encoding="utf-8").read()
        exec(compile(codigo, pedido["script"], "exec"), {"__name__": "__main__", "__file__": pedido["script"]})
    if pedido.get("saida"):
        rel["ficheiro"] = mb.exportar_glb(pedido["saida"])
        rel["tamanho_bytes"] = os.path.getsize(rel["ficheiro"])
    rel["modelo"] = mb.validar()
    if pedido.get("previa"):
        try:
            rel["previa"] = mb.previa(pedido["previa"], vistas=pedido.get("vistas") or ("frente", "lado", "cima", "3/4"),
                                      quadro=pedido.get("quadro"))
        except Exception as e:  # a pré-visualização falhar não invalida o modelo
            rel["previa_erro"] = f"{type(e).__name__}: {e}"
    rel["ok"] = True
except Exception:
    rel["erro"] = traceback.format_exc()
with open(pedido["relatorio"], "w", encoding="utf-8") as f:
    json.dump(rel, f, ensure_ascii=False, indent=1)
sys.exit(0 if rel["ok"] else 1)
