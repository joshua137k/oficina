const $ = (id) => document.getElementById(id);
const log = (m) => { $("log").textContent = m + "\n" + $("log").textContent; };
$("platform").textContent = AppBridge.platform();

let rust;
AppBridge.module("backoffice")
  .then((m) => { rust = m; $("mod").textContent = "v" + m.version(); })
  .catch((e) => { $("mod").textContent = "erro"; log("módulo Rust falhou: " + e.message); });

const need = () => { if (!rust) { log("o módulo Rust ainda não carregou"); return false; } return true; };

$("btn-fft").onclick = () => {
  if (!need()) return;
  const N = 4096, fs = 4096, sig = new Float64Array(N);
  for (let i = 0; i < N; i++) sig[i] = Math.sin(2 * Math.PI * 50 * i / fs) + 0.5 * Math.sin(2 * Math.PI * 120 * i / fs);
  const t0 = performance.now();
  const mag = rust.fft_magnitude(sig);
  const dt = performance.now() - t0;
  let k = 0;
  for (let i = 1; i < mag.length; i++) if (mag[i] > mag[k]) k = i;
  log(`FFT ${N} pontos: ${dt.toFixed(2)} ms · pico em ${(k * fs / N).toFixed(0)} Hz (esperado 50)`);
};

$("btn-mat").onclick = () => {
  if (!need()) return;
  const n = 200, a = new Float64Array(n * n), b = new Float64Array(n * n);
  for (let i = 0; i < a.length; i++) { a[i] = Math.sin(i); b[i] = Math.cos(i); }

  let t0 = performance.now();
  const js = new Float64Array(n * n);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < n; k++) {
      const aik = a[i * n + k];
      for (let j = 0; j < n; j++) js[i * n + j] += aik * b[k * n + j];
    }
  const tJs = performance.now() - t0;

  t0 = performance.now();
  const rs = rust.matmul(a, b, n);
  const tRs = performance.now() - t0;

  let diff = 0;
  for (let i = 0; i < js.length; i++) diff = Math.max(diff, Math.abs(js[i] - rs[i]));
  log(`matrizes ${n}×${n}: JS ${tJs.toFixed(1)} ms · Rust ${tRs.toFixed(1)} ms · diferença máx. ${diff.toExponential(1)}`);
};

$("btn-solve").onclick = () => {
  if (!need()) return;
  // 2x + y - z = 8 ; -3x - y + 2z = -11 ; -2x + y + 2z = -3  ->  x=2, y=3, z=-1
  const x = rust.solve([2, 1, -1, -3, -1, 2, -2, 1, 2], [8, -11, -3], 3);
  log("solução: " + Array.from(x).map((v) => v.toFixed(3)).join(", ") + "  (esperado 2, 3, -1)");
};
