// Guardar o progresso no aparelho, com um espaço de nomes por jogo. Onde fica escrito: armazem.js.
import { abrirArmazem, EmFicheiros } from "./armazem.js";

const armazem = await abrirArmazem();
const ANTERIOR = "#anterior";
const ESPACOS = "#espacos";
const TEXTOS = {
  cheio: "Não há espaço para gravar o progresso.",
  recusado: "Não foi possível gravar o progresso.",
  estragado: "A última gravação estava estragada. Foi recuperada a anterior.",
  perdido: "A gravação estava estragada e não foi possível recuperá-la.",
  versao: "Esta gravação é de uma versão mais nova do jogo.",
};

/** Um aviso simples no ecrã, uma vez de cada assunto. Para o fazer à tua maneira, passa aoFalhar. */
const vistos = new Set();
function avisoNoEcra({ motivo, texto }) {
  if (typeof document === "undefined" || !document.body || vistos.has(motivo)) return;
  vistos.add(motivo);
  const d = document.createElement("div");
  d.className = "motor-aviso-guardar";
  d.setAttribute("role", "alert");
  d.textContent = texto;
  d.style.cssText =
    "position:fixed;left:50%;top:calc(16px + env(safe-area-inset-top, 0px));transform:translateX(-50%);z-index:98;max-width:min(90vw,460px);padding:12px 18px;border-radius:10px;background:#3a1218;color:#ffe3e0;font:15px/1.4 system-ui,sans-serif;pointer-events:none";
  document.body.append(d);
  setTimeout(() => {
    d.remove();
    vistos.delete(motivo);
  }, 8000);
}

/**
 * const dados = criarGuardados("masmorra");
 * dados.escrever("recorde", { nivel: 3 });   dados.ler("recorde", { nivel: 1 });   dados.apagar("recorde");
 *
 * Espaços de gravação (cada um tem as mesmas funções):
 *   const jogo = dados.espaco("1");   jogo.escrever("mundo", {...});   jogo.descrever({ nivel: 3 });
 *   dados.espacos();                  // [{ nome: "1", quando: 1766..., resumo: { nivel: 3 } }]
 *   dados.apagarEspaco("1");
 *
 * Quando a forma do que gravas muda, sobe a versão e diz como se passa da anterior. O que foi gravado sem versão é a 1:
 *   criarGuardados("masmorra", { versao: 2, migrar: { 2: (valor, chave) => ({ ...valor, vidas: 3 }) } });
 *
 * Antes de cada gravação fica uma cópia da que lá estava: se a atual se estragar, lê-se essa. dados.anterior("mundo") dá-a.
 * Se gravar falhar, o jogo continua com os valores em memória, escrever() devolve false e o jogador é avisado.
 * aoFalhar({ chave, motivo, texto, erro }) troca esse aviso pelo teu (null: nenhum). motivo: cheio, recusado, estragado, perdido, versao.
 * await dados.gravado() espera pelo disco (só conta nas apps compiladas).
 */
export function criarGuardados(nome, { versao = 1, migrar = {}, aoFalhar = avisoNoEcra } = {}) {
  const memoria = new Map();
  const prefixo = `motor:${nome}:`;
  const avisados = new Set();
  const falhar = (chave, motivo, erro = null) => {
    dados.falha = { chave, motivo, texto: TEXTOS[motivo], erro };
    // um jogo que lê a mesma chave a cada fotograma não pode encher a consola
    if (!avisados.has(chave + motivo)) {
      avisados.add(chave + motivo);
      console[motivo === "estragado" ? "warn" : "error"](
        `guardar «${nome}», ${chave}: ${TEXTOS[motivo]}${erro ? " " + erro.message : ""}`,
      );
      aoFalhar?.(dados.falha);
    }
    return false;
  };
  if (armazem instanceof EmFicheiros) armazem.aoFalhar.add((e) => falhar("*", "recusado", e));

  /** { valor, v } do texto gravado. Atira se estiver estragado. */
  const abrir = (t) => {
    const j = JSON.parse(t);
    return j && typeof j === "object" && "~versao" in j
      ? { valor: j.valor, v: j["~versao"] }
      : { valor: j, v: 1 };
  };
  const fechar = (valor) => JSON.stringify(versao === 1 ? valor : { "~versao": versao, valor });
  const atualizada = ({ valor, v }, chave) => {
    for (let n = v + 1; n <= versao; n++) if (migrar[n]) valor = migrar[n](valor, chave);
    return valor;
  };
  const por = (c, t) => {
    const antes = armazem.ler(prefixo + c);
    if (antes === t) return;
    if (antes !== null) {
      let bom = true;
      let daFrente = false;
      try {
        daFrente = abrir(antes).v > versao;
      } catch {
        bom = false;
      }
      // a cópia não pode impedir a gravação, nem uma estragada tapar uma boa
      if (daFrente)
        try {
          armazem.escrever(`${prefixo}${c}#versao${abrir(antes).v}`, antes);
        } catch {
          /* sem espaço */
        }
      if (bom)
        try {
          armazem.escrever(prefixo + c + ANTERIOR, antes);
        } catch {
          armazem.apagar(prefixo + c + ANTERIOR);
        }
    }
    try {
      armazem.escrever(prefixo + c, t);
    } catch (e) {
      // sem espaço: a cópia anterior é a primeira a sair
      if (armazem.ler(prefixo + c + ANTERIOR) === null) throw e;
      armazem.apagar(prefixo + c + ANTERIOR);
      try {
        armazem.escrever(prefixo + c, t);
      } catch (e2) {
        if (antes !== null)
          try {
            armazem.escrever(prefixo + c, antes);
          } catch {
            /* ficou a que lá estava */
          }
        throw e2;
      }
    }
  };

  const dados = {
    /** A última falha, ou null se correu tudo bem. */
    falha: null,
    ler(c, padrao = null) {
      if (memoria.has(c)) return memoria.get(c); // não coube no aparelho: vale o que está em memória
      for (const k of [c, c + ANTERIOR]) {
        let t = null;
        try {
          t = armazem.ler(prefixo + k);
        } catch {
          /* bloqueado pelo browser */
        }
        if (t === null || t === "undefined") {
          if (k === c) return padrao;
          continue;
        }
        let g;
        try {
          g = abrir(t);
        } catch (e) {
          if (k === c) continue;
          falhar(c, "perdido", e);
          return padrao;
        }
        if (g.v > versao) {
          falhar(c, "versao");
          return padrao;
        }
        if (k !== c) falhar(c, "estragado");
        return atualizada(g, c);
      }
      falhar(c, "perdido");
      return padrao;
    },
    escrever(c, valor) {
      if (valor === undefined) {
        dados.apagar(c);
        return true;
      }
      try {
        por(c, fechar(valor));
      } catch (e) {
        memoria.set(c, valor);
        return falhar(c, /quota/i.test(e.name + e.message) ? "cheio" : "recusado", e);
      }
      memoria.delete(c);
      for (const k of [...avisados]) if (k.startsWith(c)) avisados.delete(k);
      if (dados.falha?.chave === c) dados.falha = null;
      dados._mudou?.();
      return true;
    },
    apagar(c) {
      memoria.delete(c);
      for (const k of [c, c + ANTERIOR])
        try {
          armazem.apagar(prefixo + k);
        } catch {
          /* bloqueado pelo browser */
        }
    },
    /** A gravação antes da atual, já na forma de hoje. null se não há. */
    anterior(c) {
      try {
        const t = armazem.ler(prefixo + c + ANTERIOR);
        const g = t === null ? null : abrir(t);
        return g && g.v <= versao ? atualizada(g, c) : null;
      } catch {
        return null;
      }
    },
    gravado: () => armazem.gravado(),

    /** Um espaço de gravação: as mesmas funções, com os dados à parte. */
    espaco(qual) {
      const n = String(qual);
      if (!n || /[:#@]/.test(n))
        throw new Error(`espaço de gravação: o nome «${n}» não pode ser vazio nem ter : # @`);
      const e = criarGuardados(`${nome}@${n}`, { versao, migrar, aoFalhar });
      const anotar = (mais) => {
        const l = indice();
        l[n] = { ...l[n], quando: Date.now(), ...mais };
        return porIndice(l);
      };
      e._mudou = () => {
        if (!(Date.now() - indice()[n]?.quando < 1000)) anotar();
      };
      /** O que mostrar na lista de espaços: { nivel: 3, horas: 2 }. */
      e.descrever = (resumo) => anotar({ resumo });
      return e;
    },
    /** Apaga tudo o que está nesse espaço. Pergunta primeiro ao jogador. */
    apagarEspaco(qual) {
      const n = String(qual);
      const l = indice();
      for (const k of armazem.chaves()) if (k.startsWith(`motor:${nome}@${n}:`)) armazem.apagar(k);
      delete l[n];
      return porIndice(l);
    },
    /** Os espaços com gravações, do mais recente para o mais antigo: [{ nome, quando, resumo }]. */
    espacos: () =>
      Object.entries(indice())
        .map(([n, x]) => ({ nome: n, quando: x.quando, resumo: x.resumo ?? null }))
        .sort((a, b) => b.quando - a.quando),
  };
  const indice = () => {
    try {
      return JSON.parse(armazem.ler(prefixo + ESPACOS) ?? "{}");
    } catch {
      return {};
    }
  };
  const porIndice = (l) => {
    try {
      armazem.escrever(prefixo + ESPACOS, JSON.stringify(l));
      return true;
    } catch (e) {
      return falhar(ESPACOS, "cheio", e);
    }
  };
  return dados;
}
