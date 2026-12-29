// Uma cena aberta no editor: a árvore de dados, a escolha e a história (desfazer/refazer).
// Tudo o que muda a cena passa por mudar(): a vista 3D acerta-se sozinha pela diferença.
import { esquecerAoVivo, filhosDeDentro, idDeDentro, noDeDentro, partirId } from "./dentro.js";
import { mudouArvore } from "./ligacoes.js";

let proximo = 1;
const pares = (o) => JSON.stringify(o ?? null);

/**
 * A mesma árvore que «novo», mas com os ramos iguais aos de «velho» a serem os próprios de «velho». É o que deixa a história guardar
 * 200 passos de uma cena grande: cada passo só ocupa o que mudou. O que sai daqui não se altera (só trocarFicheiros, que muda todos).
 */
export function partilhar(novo, velho) {
  if (!velho || novo === velho || novo._id !== velho._id) return novo;
  const a = novo.filhos;
  const b = velho.filhos;
  let iguais = a?.length === b?.length;
  if (a && b) {
    let por = null;
    for (let i = 0; i < a.length; i++) {
      const par =
        b[i]?._id === a[i]._id ? b[i] : (por ??= new Map(b.map((f) => [f._id, f]))).get(a[i]._id);
      a[i] = partilhar(a[i], par);
      if (a[i] !== b[i]) iguais = false;
    }
  }
  if (!iguais) return novo;
  const seu = ({ filhos, ...r }) => JSON.stringify(r); // só os filhos do nó: uma propriedade também se pode chamar «filhos»
  return seu(novo) === seu(velho) ? velho : novo;
}

export class Documento {
  constructor(ficheiro, cena, marca) {
    this.ficheiro = ficheiro;
    this.marca = marca;
    this.extra = { ...cena, raiz: undefined };
    this.raiz = structuredClone(cena.raiz);
    this._numerar(this.raiz);
    this.escolhidos = [];
    this.fechados = new Set();
    /** @type {Map<number, boolean>} As cópias que mostram (ou não) os nós de dentro, por número. */
    this.abertas = new Map();
    /** @type {(cena: string) => object | null | undefined} Quem abre o documento é que sabe ler as outras cenas. */
    this.lerRaiz = () => null;
    this.historia = [];
    this.passo = 0;
    this.guardado = 0;
    this.mudouFora = false;
    this.aoMudar = null; // (antes, depois) => void
    this.aoFicheiro = null; // (caminho, texto) => void: desfez-se ou refez-se um passo que mudou um ficheiro à parte
    this.acertar = null; // (antes, depois) => void: um nó mudou de nome ou de sítio; acerta aqui os caminhos, no mesmo passo
    this.raizGuardada = structuredClone(this.raiz); // como está no disco, com os mesmos _id
  }
  // um passo que só mudou um ficheiro à parte (a escultura de um terreno), que já está gravado, não deixa a cena por guardar
  get sujo() {
    return (
      this.guardado < 0 ||
      this.historia
        .slice(Math.min(this.guardado, this.passo), Math.max(this.guardado, this.passo))
        .some((h) => !h.soFicheiro)
    );
  }
  _numerar(n) {
    n._id = proximo++;
    n.filhos?.forEach((f) => this._numerar(f));
    return n;
  }

  /** O nó e o pai. Um nó que vem de outra cena não tem pai aqui: não se apaga, não se move e não se duplica. */
  achar(id, n = this.raiz, pai = null) {
    const dentro = partirId(id);
    if (dentro) {
      const no = noDeDentro(this.no(dentro.copia), dentro.caminho, this.lerRaiz);
      return no && { no, pai: null };
    }
    if (n._id === id) return { no: n, pai };
    for (const f of n.filhos ?? []) {
      const r = this.achar(id, f, n);
      if (r) return r;
    }
    return null;
  }
  no(id) {
    return this.achar(id)?.no ?? null;
  }
  get escolhido() {
    return this.no(this.escolhidos.at(-1));
  }
  /** O pai de um nó, também quando ele vem de outra cena. */
  paiDe(id) {
    const dentro = partirId(id);
    if (!dentro) return this.achar(id)?.pai ?? null;
    const nomes = dentro.caminho.split("/").slice(0, -1);
    return this.no(nomes.length ? idDeDentro(dentro.copia, nomes.join("/")) : dentro.copia);
  }
  /** Os filhos de um nó como o jogo os monta: numa cópia, primeiro os da cena dela. */
  filhosDe(no) {
    return no.deDentro ? no.filhos : [...filhosDeDentro(no, this.lerRaiz), ...(no.filhos ?? [])];
  }
  /** Esta cópia mostra os nós de dentro? Se já lhe mudaram algum, sim, até alguém dizer que não. */
  estaAberta(no) {
    return !!no.cena && !no.deDentro && (this.abertas.get(no._id) ?? !!no.mudancas);
  }
  /** Os números das cópias que mostram os nós de dentro. */
  copiasAbertas() {
    const ids = [];
    const ver = (no) => {
      if (this.estaAberta(no)) ids.push(no._id);
      no.filhos?.forEach(ver);
    };
    ver(this.raiz);
    return ids;
  }
  /** O caminho de um nó até outro: "../Jogador". */
  caminho(de, ate) {
    const fila = (id) => {
      const nos = [];
      for (let no = this.no(id); no; no = this.paiDe(no._id)) nos.unshift(no);
      return nos;
    };
    const a = fila(de);
    const b = fila(ate);
    let i = 0;
    while (i < a.length && i < b.length && a[i]._id === b[i]._id) i++;
    return [...a.slice(i).map(() => ".."), ...b.slice(i).map((n) => n.nome)].join("/") || ".";
  }
  /** O nó num caminho a partir de outro, ou null. */
  seguir(de, caminho) {
    let no = this.no(de);
    for (const parte of String(caminho)
      .split("/")
      .filter((x) => x && x !== ".")) {
      if (!no) return null;
      no =
        parte === ".."
          ? this.paiDe(no._id)
          : (this.filhosDe(no).find((filho) => filho.nome === parte) ?? null);
    }
    return no;
  }
  nomeLivre(pai, nome, menos = null) {
    const usados = new Set((pai.filhos ?? []).filter((f) => f !== menos).map((f) => f.nome));
    if (!usados.has(nome)) return nome;
    const base = nome.replace(/\d+$/, "") || "No";
    for (let i = 2; ; i++) if (!usados.has(base + i)) return base + i;
  }

  /** Muda a cena. fn altera this.raiz. junta: mudanças seguidas com a mesma chave são um só passo. */
  mudar(nome, fn, junta = null) {
    const antes = structuredClone(this.raiz);
    if (fn() === false) {
      this.raiz = antes;
      return false;
    }
    if (this.acertar && mudouArvore(antes, this.raiz)) this.acertar(antes, this.raiz);
    const passo = this._par(antes);
    if (passo.depois === passo.antes) return false;
    const u = this.historia[this.passo - 1];
    const agora = Date.now();
    if (
      junta &&
      u?.junta === junta &&
      agora - u.quando < 1200 &&
      this.passo === this.historia.length &&
      this.guardado !== this.passo
    ) {
      u.depois = partilhar(passo.depois, u.antes);
      u.quando = agora;
    } else {
      if (this.guardado > this.passo) this.guardado = -1;
      this.historia.length = this.passo;
      this.historia.push({ nome, ...passo, junta, quando: agora, sel: [...this.escolhidos] });
      if (this.historia.length > 200) {
        this.historia.shift();
        this.guardado--;
      } else this.passo++;
    }
    this.aoMudar?.(antes, this.raiz);
    return true;
  }
  /**
   * Um passo que muda um ficheiro que se grava sozinho. f: { f: caminho, antes, depois } em texto; antes null se ele nasceu agora.
   * fn: o que muda também na cena, se mudar. Ao desfazer e refazer, aoFicheiro(caminho, texto) volta a pô-lo.
   */
  mudarFicheiro(nome, ficheiro, fn = null) {
    const antes = structuredClone(this.raiz);
    fn?.();
    if (this.guardado > this.passo) this.guardado = -1;
    this.historia.length = this.passo;
    this.historia.push({
      nome,
      ...this._par(antes),
      junta: null,
      quando: Date.now(),
      sel: [...this.escolhidos],
      ficheiro,
      soFicheiro: !fn,
    });
    if (this.historia.length > 200) {
      this.historia.shift();
      this.guardado--;
    } else this.passo++;
    this.aoMudar?.(antes, this.raiz);
  }
  /**
   * Outro programa mudou o ficheiro. A cena passa a ser a do disco num passo que se pode desfazer. Os nós com o mesmo nome no mesmo
   * sítio ficam com o mesmo _id: a escolha, os ramos fechados e a história continuam a servir. guardada: false para uma cópia recuperada.
   */
  mudouDeFora(cena, marca, { nome = "Mudança de fora", guardada = true } = {}) {
    const antes = structuredClone(this.raiz);
    const extra = [this.extra, { ...cena, raiz: undefined }];
    const raiz = structuredClone(cena.raiz);
    (function dar(n, a) {
      n._id = a?._id ?? proximo++;
      const livres = new Set(a?.filhos);
      const par = new Map();
      for (const f of n.filhos ?? []) {
        const i = [...livres].find((x) => x.nome === f.nome);
        if (i) {
          par.set(f, i);
          livres.delete(i);
        }
      }
      // mudou de nome: o mesmo tipo, entre os que sobraram
      for (const f of n.filhos ?? [])
        if (!par.has(f)) {
          const i = [...livres].find((x) => x.tipo === f.tipo && x.cena === f.cena);
          if (i) {
            par.set(f, i);
            livres.delete(i);
          }
        }
      for (const f of n.filhos ?? []) dar(f, par.get(f));
    })(raiz, antes);
    this.marca = marca;
    const mudou =
      pares(limpar(antes)) !== pares(limpar(raiz)) || pares(extra[0]) !== pares(extra[1]);
    if (mudou) {
      this.raiz = raiz;
      this.extra = extra[1];
      if (this.guardado > this.passo) this.guardado = -1;
      this.historia.length = this.passo;
      this.historia.push({
        nome,
        ...this._par(antes),
        extra,
        junta: null,
        quando: Date.now(),
        sel: [...this.escolhidos],
      });
      if (this.historia.length > 200) {
        this.historia.shift();
        this.guardado--;
      } else this.passo++;
      this.escolhidos = this.escolhidos.filter((i) => this.no(i));
    }
    if (guardada) {
      this.guardado = this.passo;
      this.raizGuardada = structuredClone(this.raiz);
    }
    if (mudou) this.aoMudar?.(antes, this.raiz);
    return mudou;
  }
  // o antes e o depois de um passo, a partilharem o que for igual entre eles e no passo anterior
  _par(antes) {
    const a = partilhar(antes, this.historia.at(-1)?.depois ?? this.raizGuardada);
    return { antes: a, depois: partilhar(structuredClone(this.raiz), a) };
  }
  _ir(estado, extra) {
    const antes = this.raiz;
    if (extra) this.extra = extra;
    this.raiz = structuredClone(estado);
    this.escolhidos = this.escolhidos.filter((i) => this.no(i));
    this.aoMudar?.(antes, this.raiz);
  }
  desfazer() {
    if (!this.passo) return null;
    const h = this.historia[--this.passo];
    this._ir(h.antes, h.extra?.[0]);
    if (h.ficheiro && h.ficheiro.antes !== null) this.aoFicheiro?.(h.ficheiro.f, h.ficheiro.antes);
    return h.nome;
  }
  refazer() {
    if (this.passo >= this.historia.length) return null;
    const h = this.historia[this.passo++];
    this._ir(h.depois, h.extra?.[1]);
    if (h.ficheiro) this.aoFicheiro?.(h.ficheiro.f, h.ficheiro.depois);
    return h.nome;
  }

  /** Os nós escolhidos, sem os que já vão dentro de outro escolhido e sem a raiz. */
  topo() {
    return this.escolhidos
      .map((i) => this.achar(i))
      .filter(
        (r) =>
          r?.pai &&
          !this.escolhidos.some((j) => j !== r.no._id && this.achar(r.no._id, this.no(j) ?? {})),
      );
  }
  juntar(paiId, dados, indice = null) {
    // dentro de uma cópia só se muda o que lá está: o nó novo fica filho dela
    paiId = partirId(paiId)?.copia ?? paiId;
    const novo = this._numerar(limpar(dados));
    this.mudar("Juntar " + novo.nome, () => {
      const p = this.no(paiId) ?? this.raiz;
      novo.nome = this.nomeLivre(p, novo.nome);
      (p.filhos ??= []).splice(indice ?? p.filhos.length, 0, novo);
      this.fechados.delete(p._id);
    });
    return novo._id;
  }
  apagar() {
    const t = this.topo();
    if (!t.length) return;
    this.mudar(t.length > 1 ? `Apagar ${t.length} nós` : "Apagar " + t[0].no.nome, () => {
      for (const { no } of t) {
        const { pai } = this.achar(no._id);
        pai.filhos = pai.filhos.filter((f) => f._id !== no._id);
      }
      this.escolhidos = [];
    });
  }
  duplicar() {
    const t = this.topo();
    const novos = [];
    if (!t.length) return;
    this.mudar("Duplicar", () => {
      for (const { no } of t) {
        const { pai } = this.achar(no._id);
        const c = this._numerar(limpar(no));
        c.nome = this.nomeLivre(pai, no.nome);
        pai.filhos.splice(pai.filhos.findIndex((f) => f._id === no._id) + 1, 0, c);
        novos.push(c._id);
      }
      this.escolhidos = novos;
    });
  }
  /** lugares: id → { pos, rot, escala } para o nó não se mexer no mundo ao mudar de pai. */
  mover(ids, paiId, indice, lugares = {}) {
    if ([paiId, ...ids].some(partirId)) return false; // vêm de outra cena: a ordem deles é a de lá
    if (ids.some((i) => i === this.raiz._id || this.achar(paiId, this.no(i) ?? {}))) return false;
    return this.mudar("Mover nós", () => {
      const destino = this.no(paiId);
      let onde = indice ?? destino.filhos?.length ?? 0;
      for (const id of ids) {
        const { no, pai } = this.achar(id);
        const i = pai.filhos.indexOf(no);
        pai.filhos.splice(i, 1);
        if (pai === destino && i < onde) onde--;
        no.nome = this.nomeLivre(destino, no.nome);
        if (pai !== destino && lugares[id]) no.props = semOmissao({ ...no.props, ...lugares[id] });
        (destino.filhos ??= []).splice(onde++, 0, no);
      }
    });
  }
  definir(ids, nome, valor, omissao, junta = true) {
    return this.mudar(
      "Mudar " + nome,
      () => {
        for (const id of ids) {
          const n = this.no(id);
          if (!n) continue;
          const p = { ...n.props };
          if (valor === undefined || (!n.cena && pares(valor) === pares(omissao))) delete p[nome];
          else p[nome] = valor;
          n.props = p;
          if (!Object.keys(p).length) delete n.props;
        }
      },
      junta ? nome + ids.join() : null,
    );
  }
  /** Uma cópia volta a ter por dentro o que a cena dela tem. */
  reporCopia(id) {
    return this.mudar("Repor o que está dentro", () => {
      delete this.no(id).mudancas;
    });
  }
  /** Acabou o arrasto: os nós voltam a ler-se da cena. */
  esquecerAoVivo() {
    (function ver(no) {
      delete no._aoVivo;
      esquecerAoVivo(no);
      no.filhos?.forEach(ver);
    })(this.raiz);
  }
  /** Um ficheiro mudou de nome: troca-o em toda a cena e na história, para o desfazer não trazer o nome antigo. mapa: Map antigo → novo. */
  trocarFicheiros(mapa) {
    let vezes = 0;
    const vistos = new Set(); // os passos da história partilham ramos: cada um muda-se uma vez
    const ver = (o) => {
      if (vistos.has(o)) return;
      vistos.add(o);
      for (const k in o) {
        const v = o[k];
        if (typeof v === "string") {
          if (mapa.has(v)) {
            o[k] = mapa.get(v);
            vezes++;
          }
        } else if (v && typeof v === "object") ver(v);
      }
    };
    ver(this.raiz);
    ver(this.raizGuardada);
    for (const h of this.historia) {
      ver(h.antes);
      ver(h.depois);
      if (mapa.has(h.ficheiro?.f)) h.ficheiro.f = mapa.get(h.ficheiro.f);
    }
    return vezes;
  }
  texto() {
    return JSON.stringify({ ...this.extra, raiz: limpar(this.raiz) }, null, 2) + "\n";
  }
  json() {
    return { ...this.extra, raiz: limpar(this.raiz) };
  }
}
export function limpar(n) {
  const { _id, _aoVivo, filhos, ...r } = n;
  const s = structuredClone(r);
  if (s.props && !Object.keys(s.props).length) delete s.props;
  if (s.mudancas && !Object.keys(s.mudancas).length) delete s.mudancas;
  if (s.grupos && !s.grupos.length) delete s.grupos;
  if (s.ligacoes && !s.ligacoes.length) delete s.ligacoes;
  if (filhos?.length) s.filhos = filhos.map(limpar);
  return s;
}
function semOmissao(p) {
  for (const [k, v] of [
    ["pos", "[0,0,0]"],
    ["rot", "[0,0,0]"],
    ["escala", "[1,1,1]"],
  ])
    if (pares(p[k]) === v) delete p[k];
  return p;
}

/**
 * O que a vista tem de fazer quando muda alguma coisa num nó de dentro de uma cópia.
 * @param {object} antes a cópia, antes
 * @param {object} depois a mesma, depois
 * @returns {{ t: "definir" | "guiao", id: string, nome?: string, valor?: any }[]}
 */
function diferencaLaDentro(antes, depois) {
  if (pares(antes.mudancas) === pares(depois.mudancas)) return [];
  const ops = [];
  const caminhos = new Set([antes, depois].flatMap(({ mudancas }) => Object.keys(mudancas ?? {})));
  for (const caminho of caminhos) {
    const id = idDeDentro(depois._id, caminho);
    const era = antes.mudancas?.[caminho] ?? {};
    const e = depois.mudancas?.[caminho] ?? {};
    if (pares(era.guiao) !== pares(e.guiao)) ops.push({ t: "guiao", id });
    for (const nome of new Set([...Object.keys(era.props ?? {}), ...Object.keys(e.props ?? {})]))
      if (pares(era.props?.[nome]) !== pares(e.props?.[nome]))
        ops.push({ t: "definir", id, nome, valor: e.props?.[nome] });
  }
  return ops;
}

/** O que a vista tem de fazer para passar de uma árvore à outra. */
export function diferenca(antes, depois) {
  const mapa = (raiz) => {
    const m = new Map();
    (function ver(n, pai) {
      m.set(n._id, { n, pai });
      n.filhos?.forEach((f) => ver(f, n._id));
    })(raiz, null);
    return m;
  };
  const a = mapa(antes);
  const b = mapa(depois);
  const ops = [];
  if (antes._id !== depois._id) return [{ t: "montar" }];
  const refeitos = new Set();
  const base = (x) => pares([x.n.tipo, x.n.cena]);
  for (const [id, x] of a)
    if (!b.has(id) && (b.has(x.pai) || x.pai === null)) ops.push({ t: "tirar", id });
  (function ver(n, pai) {
    const x = a.get(n._id);
    const falta =
      !x ||
      x.pai !== pai ||
      base(x) !== base({ n }) ||
      (n.cena && Object.keys(x.n.props ?? {}).some((k) => n.props?.[k] === undefined));
    if (falta) {
      if (pai === null) {
        ops.length = 0;
        ops.push({ t: "montar" });
        refeitos.add("tudo");
        return;
      }
      if (x) ops.push({ t: "tirar", id: n._id });
      ops.push({ t: "juntar", pai, id: n._id });
      return;
    }
    if (x.n.nome !== n.nome) ops.push({ t: "nome", id: n._id, nome: n.nome });
    if (pares(x.n.guiao) !== pares(n.guiao))
      ops.push({ t: "guiao", id: n._id, guiao: n.guiao ?? null });
    for (const k of new Set([...Object.keys(x.n.props ?? {}), ...Object.keys(n.props ?? {})]))
      if (pares(x.n.props?.[k]) !== pares(n.props?.[k]))
        ops.push({ t: "definir", id: n._id, nome: k, valor: n.props?.[k] });
    ops.push(...diferencaLaDentro(x.n, n));
    for (const f of n.filhos ?? []) {
      ver(f, n._id);
      if (refeitos.has("tudo")) return;
    }
    // um filho que se junta fica no fim: se não é esse o lugar dele, acerta-se a ordem a seguir
    const agora = (n.filhos ?? []).map((f) => f._id);
    const refeito = new Set(
      ops.filter((o) => o.t === "juntar" && o.pai === n._id).map((o) => o.id),
    );
    const ficou = [
      ...(x.n.filhos ?? []).map((f) => f._id).filter((i) => agora.includes(i) && !refeito.has(i)),
      ...agora.filter((i) => refeito.has(i)),
    ];
    if (pares(ficou) !== pares(agora)) ops.push({ t: "ordem", pai: n._id, ids: agora });
  })(depois, null);
  return ops;
}
