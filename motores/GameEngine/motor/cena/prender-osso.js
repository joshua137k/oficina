// PrenderOsso (BoneAttachment3D do Godot): prende nós filhos (espadas, escudos, chapéus, FormaColisao) a um osso de um Modelo.
import { partes, multiplicar } from "./contas.js";
import { No3D, P } from "./no3d.js";

const eModelo = (no) => !!no && "modelo" in no && typeof no.tocar === "function";

const tmpM = new Float32Array(16);

export class PrenderOsso extends No3D {
  static marca = "osso";
  static descricao =
    "Prende nós filhos a um osso de um Modelo (como o BoneAttachment3D do Godot). " +
    "Coloca dentro do Modelo e escolhe o osso (ex.: RightHand, Head): espadas, escudos, partículas ou FormaColisao seguem o osso automaticamente.";
  static props = {
    osso: P.texto("", {
      grupo: "Osso",
      rotulo: "Osso",
      dica: "Nome do osso no esqueleto do Modelo (ex.: RightHand, Head, Spine).",
    }),
    modelo: P.no({
      grupo: "Osso",
      rotulo: "Modelo (opcional)",
      dica: "Vazio: usa o Modelo pai, ou o primeiro Modelo irmão.",
    }),
    desvio: P.vetor([0, 0, 0], {
      grupo: "Osso",
      passo: 0.01,
      unidade: "m",
      rotulo: "Desvio local",
      dica: "Pequeno ajuste na posição, já virado com o osso.",
    }),
    rodarOsso: P.sim(true, { grupo: "Osso", rotulo: "Seguir rotação do osso" }),
    escalarOsso: P.sim(false, { grupo: "Osso", rotulo: "Seguir escala do osso" }),
  };

  construir() {
    this._idxOsso = -1;
    this._gltfRef = null;
    this._nomeOssoRef = "";
  }

  _mudarLeve(nome) {
    if (["osso", "modelo", "desvio", "rodarOsso", "escalarOsso"].includes(nome)) {
      if (nome === "osso" || nome === "modelo") this._gltfRef = null;
      return true;
    }
    return false;
  }

  /** O nó Modelo cujo esqueleto este nó acompanha. */
  get alvoDoModelo() {
    if (this.modelo) return this.obter(this.modelo);
    if (eModelo(this.pai)) return this.pai;
    return this.pai?.filhos?.find(eModelo) ?? null;
  }

  /** Lista os nomes dos ossos do Modelo alvo. @returns {string[]} */
  get ossos() {
    return this.alvoDoModelo?.modelo?.gltf?.nos?.map((n) => n.nome).filter(Boolean) ?? [];
  }

  _seguirOsso() {
    if (!this.osso) return;
    const dono = this.alvoDoModelo;
    const mod = dono?.modelo;
    if (!mod?.gltf || !mod._mundo) return;
    if (this._gltfRef !== mod.gltf || this._nomeOssoRef !== this.osso) {
      this._gltfRef = mod.gltf;
      this._nomeOssoRef = this.osso;
      this._idxOsso = mod.gltf.nos.findIndex((n) => n.nome === this.osso);
    }
    if (this._idxOsso < 0) return;
    if (!mod._jaAtualizou) mod._atualizar();
    const off = this._idxOsso * 16;
    const ossoMat = mod._mundo.subarray(off, off + 16);
    multiplicar(tmpM, dono.matriz, ossoMat);
    const { pos, quat, escala } = partes(tmpM);
    const [dx, dy, dz] = this.desvio;
    let px = pos[0];
    let py = pos[1];
    let pz = pos[2];
    if (dx || dy || dz) {
      const [qx, qy, qz, qw] = quat;
      const tx = 2 * (qy * dz - qz * dy);
      const ty = 2 * (qz * dx - qx * dz);
      const tz = 2 * (qx * dy - qy * dx);
      px += dx + qw * tx + (qy * tz - qz * ty);
      py += dy + qw * ty + (qz * tx - qx * tz);
      pz += dz + qw * tz + (qx * ty - qy * tx);
    }
    this._receberMundo([px, py, pz], quat, this.rodarOsso);
    if (this.escalarOsso) this.escala = [escala[0], escala[1], escala[2]];
  }

  atualizar() {
    this._seguirOsso();
  }

  desenhar() {
    this._seguirOsso();
  }
}
