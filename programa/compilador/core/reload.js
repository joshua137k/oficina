/* Só no modo de teste: recarrega a página quando os ficheiros do projeto mudam. */
(function () {
  let last = null;
  async function tick() {
    try {
      const r = await fetch("/ab-runtime/mtime", { cache: "no-store" });
      const t = (await r.json()).mtime;
      if (last !== null && t !== last) location.reload();
      last = t;
    } catch (e) { /* servidor parado: tenta de novo */ }
    setTimeout(tick, 1000);
  }
  tick();
})();
