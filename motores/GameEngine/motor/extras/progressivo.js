// Carregar aos poucos: o jogo abre cedo com o essencial e o resto entra em fatias de poucos
// milissegundos por fotograma, por ordem de prioridade, sem encravar.
//
//   const fila = criarProgressivo({ orcamentoMs: 6, aoAvancar: (p, nome) => barra(p) });
//   fila.juntar("chão", () => construirChao(), { prioridade: 10 });       // maior = primeiro
//   fila.juntar("floresta", function* () { for (const a of arvores) { plantar(a); yield; } });
//   fila.juntar("música", () => recursos.carregar({ musica: "recursos/musica.ogg" }));
//   await fila.essencial(5);    // resolve quando acabar tudo o que tem prioridade >= 5
//   await fila.tudo();
export function criarProgressivo({ orcamentoMs = 6, aoAvancar = null } = {}) {
  const fila = [];
  const esperas = [];
  let total = 0;
  let feitas = 0;
  let atual = null;
  let ocupado = false;
  let marcado = false;
  let erro = null;

  const falta = (minima) =>
    (atual && atual.prioridade >= minima) || fila.some((t) => t.prioridade >= minima);

  function avisar() {
    for (let i = esperas.length - 1; i >= 0; i--) {
      const e = esperas[i];
      if (erro) e.falhar(erro);
      else if (!falta(e.minima)) e.resolver();
      else continue;
      esperas.splice(i, 1);
    }
  }

  function acabou(tarefa) {
    feitas++;
    atual = null;
    aoAvancar?.(feitas / total, tarefa.nome);
    avisar();
  }

  function marcar() {
    if (marcado || ocupado || erro || (!atual && !fila.length)) return;
    marcado = true;
    // setTimeout e não requestAnimationFrame: continua com o separador escondido
    setTimeout(passo, 0);
  }

  function passo() {
    marcado = false;
    const inicio = performance.now();
    try {
      while (performance.now() - inicio < orcamentoMs) {
        if (!atual) {
          if (!fila.length) break;
          atual = fila.shift();
        }
        const t = atual;
        const r = t.gerador ? t.gerador.next() : t.fazer();
        if (t.gerador) {
          if (r.done) acabou(t);
          continue;
        }
        if (r && typeof r.next === "function") {
          t.gerador = r;
          continue;
        }
        if (r && typeof r.then === "function") {
          ocupado = true;
          r.then(
            () => {
              ocupado = false;
              acabou(t);
              marcar();
            },
            (e) => {
              ocupado = false;
              erro = e;
              avisar();
            },
          );
          return;
        }
        acabou(t);
      }
    } catch (e) {
      erro = e;
      console.error(e);
      avisar();
      return;
    }
    setTimeout(marcar, 8); // deixa o fotograma ser desenhado
  }

  const esperar = (minima) =>
    new Promise((resolver, falhar) => {
      esperas.push({ minima, resolver, falhar });
      avisar();
      marcar();
    });

  return {
    juntar(nome, fazer, { prioridade = 0 } = {}) {
      total++;
      const i = fila.findIndex((t) => t.prioridade < prioridade);
      fila.splice(i < 0 ? fila.length : i, 0, { nome, fazer, prioridade, gerador: null });
      marcar();
      return this;
    },
    essencial: (minima = 1) => esperar(minima),
    tudo: () => esperar(-Infinity),
    get progresso() {
      return total ? feitas / total : 1;
    },
  };
}
