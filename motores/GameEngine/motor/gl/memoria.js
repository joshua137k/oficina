// Quanto o jogo tem ocupado na placa gráfica: soma o que se pede ao WebGL e tira o que se apaga.
// Só mexe nas chamadas que reservam e libertam memória, que são raras. É o tamanho pedido: a placa pode arredondar para cima.

const BYTES = {
  R8: 1,
  RG8: 2,
  RGB8: 3,
  RGBA8: 4,
  SRGB8_ALPHA8: 4,
  RGB10_A2: 4,
  R11F_G11F_B10F: 4,
  R16F: 2,
  RG16F: 4,
  RGBA16F: 8,
  R32F: 4,
  RG32F: 8,
  RGBA32F: 16,
  RGBA32UI: 16,
  RGBA16UI: 8,
  DEPTH_COMPONENT16: 2,
  DEPTH_COMPONENT24: 4,
  DEPTH_COMPONENT32F: 4,
  DEPTH24_STENCIL8: 4,
};

/** Passa a contar a memória deste contexto. Devolve { total() } em bytes, sem o próprio ecrã. */
export function contarMemoria(gl) {
  if (gl._memoria) return gl._memoria;
  const porFormato = new Map(Object.entries(BYTES).map(([n, b]) => [gl[n], b]));
  const porAlvo = new Map([
    [gl.TEXTURE_2D, gl.TEXTURE_BINDING_2D],
    [gl.TEXTURE_3D, gl.TEXTURE_BINDING_3D],
    [gl.TEXTURE_2D_ARRAY, gl.TEXTURE_BINDING_2D_ARRAY],
    [gl.TEXTURE_CUBE_MAP, gl.TEXTURE_BINDING_CUBE_MAP],
    [gl.ARRAY_BUFFER, gl.ARRAY_BUFFER_BINDING],
    [gl.ELEMENT_ARRAY_BUFFER, gl.ELEMENT_ARRAY_BUFFER_BINDING],
    [gl.UNIFORM_BUFFER, gl.UNIFORM_BUFFER_BINDING],
    [gl.RENDERBUFFER, gl.RENDERBUFFER_BINDING],
  ]);
  let total = 0;
  let tem = new WeakMap(); // objeto -> { b: bytes }
  const perdidos = new FinalizationRegistry((c) => {
    total -= c.b;
    c.b = 0;
  }); // apagado pelo browser, sem delete
  const por = (alvo, bytes) => {
    const o = gl.getParameter(porAlvo.get(alvo));
    if (!o) return;
    let c = tem.get(o);
    if (!c) {
      tem.set(o, (c = { b: 0 }));
      perdidos.register(o, c);
    }
    total += bytes - c.b;
    c.b = bytes;
  };
  const niveis = (n, l, a, p = 1, encolheP = false) => {
    let s = 0;
    for (let i = 0; i < n; i++)
      s += Math.max(1, l >> i) * Math.max(1, a >> i) * (encolheP ? Math.max(1, p >> i) : p);
    return s;
  };
  const bytes = (f) => porFormato.get(f) ?? 4;
  const depois = (nome, fn) => {
    const era = gl[nome];
    gl[nome] = function (...x) {
      const r = era.apply(gl, x);
      fn(...x);
      return r;
    };
  };
  depois("texStorage2D", (alvo, n, f, l, a) =>
    por(alvo, niveis(n, l, a) * bytes(f) * (alvo === gl.TEXTURE_CUBE_MAP ? 6 : 1)),
  );
  depois("texStorage3D", (alvo, n, f, l, a, p) =>
    por(alvo, niveis(n, l, a, p, alvo === gl.TEXTURE_3D) * bytes(f)),
  );
  depois("texImage2D", (alvo, nivel, f, l, a, ...x) => {
    if (!x.length) return;
    if (x.length === 1) {
      l = x[0]?.width;
      a = x[0]?.height;
    }
    if (nivel === 0 && Number.isFinite(l) && Number.isFinite(a) && porAlvo.has(alvo))
      por(alvo, l * a * bytes(f));
  });
  depois("compressedTexImage2D", (alvo, nivel, f, l, a, borda, dados) => {
    if (!porAlvo.has(alvo)) return;
    const tam = dados?.byteLength ?? 0;
    if (!tam) return;
    const o = gl.getParameter(porAlvo.get(alvo));
    if (!o) return;
    let c = tem.get(o);
    if (!c) {
      tem.set(o, (c = { b: 0 }));
      perdidos.register(o, c);
    }
    const novo = nivel === 0 ? tam : c.b + tam;
    total += novo - c.b;
    c.b = novo;
  });
  depois("renderbufferStorage", (alvo, f, l, a) => por(alvo, l * a * bytes(f)));
  depois("renderbufferStorageMultisample", (alvo, n, f, l, a) =>
    por(alvo, l * a * bytes(f) * Math.max(1, n)),
  );
  depois("bufferData", (alvo, x, uso, de = 0, quantos = 0) => {
    if (porAlvo.has(alvo))
      por(
        alvo,
        typeof x === "number"
          ? x
          : quantos
            ? quantos * (x.BYTES_PER_ELEMENT ?? 1)
            : (x?.byteLength ?? 0) - de * (x?.BYTES_PER_ELEMENT ?? 1),
      );
  });
  for (const nome of ["deleteTexture", "deleteBuffer", "deleteRenderbuffer"])
    depois(nome, (o) => {
      const c = o && tem.get(o);
      if (c) {
        total -= c.b;
        c.b = 0;
      }
    });
  gl.canvas.addEventListener?.("webglcontextlost", () => {
    total = 0;
    tem = new WeakMap();
  });
  return (gl._memoria = { total: () => total });
}
