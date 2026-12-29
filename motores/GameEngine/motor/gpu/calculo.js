// Contas na placa gráfica (WebGPU). O desenho continua em WebGL2; isto serve para o que é pesado de mais para o processador:
// milhares de bonecos a olharem uns para os outros, grelhas, ondas, procura do mais perto.
//
//   const g = await criarCalculo();                 // null se o aparelho não tem WebGPU (quase todos os telemóveis)
//   const pos = g.lista("vec4f", 8192, dados);      // uma lista na placa
//   const vel = g.lista("vec4f", 8192);
//   const andar = g.conta({ nome: "andar", listas: { pos, vel }, valores: { dt: "f32", alvo: "vec3f" },
//     codigo: `fn cada(i: u32) { vel[i] += vec4f(normalize(v.alvo - pos[i].xyz), 0.0) * v.dt; pos[i] += vel[i] * v.dt; }` });
//   andar.correr(8192, { dt, alvo: [0, 0, 0] });    // chama cada(i) para i de 0 a 8191
//   const p = await pos.ler();                      // o resultado chega 1 ou 2 fotogramas depois, sem parar o jogo
//
// O código é WGSL. O wgpu, do Rust, lê a mesma linguagem: uma conta escrita aqui serve num programa nativo.

const TIPOS = {
  f32: [1, 4, Float32Array],
  i32: [1, 4, Int32Array],
  u32: [1, 4, Uint32Array],
  vec2f: [2, 8, Float32Array],
  vec4f: [4, 16, Float32Array],
  vec4u: [4, 16, Uint32Array],
  vec4i: [4, 16, Int32Array],
};
// nos valores também cabe vec3f: [quantos números, alinhamento em bytes, classe]
const VALORES = { ...TIPOS, vec3f: [3, 16, Float32Array] };
const NOME = /^[a-z][A-Za-z0-9]*$/;
const GRUPO = 64;

class Lista {
  constructor(calculo, tipo, n, dados) {
    const t = TIPOS[tipo];
    if (!t) throw new Error(`lista: não há o tipo «${tipo}». Há: ${Object.keys(TIPOS).join(", ")}`);
    if (!(Number.isInteger(n) && n > 0))
      throw new Error("lista: diz quantos elementos tem, um número inteiro maior do que 0");
    const bytes = n * t[1];
    const teto = calculo.dispositivo.limits.maxStorageBufferBindingSize;
    if (bytes > teto)
      throw new Error(
        `lista: ${Math.ceil(bytes / 1048576)} MB não cabem; esta placa aceita ${Math.floor(teto / 1048576)} MB por lista`,
      );
    this.calculo = calculo;
    this.tipo = tipo;
    this.n = n;
    this.numeros = n * t[0];
    this.Classe = t[2];
    this.bytes = bytes;
    this.buffer = calculo.dispositivo.createBuffer({
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
    this._leituras = [];
    calculo._listas.add(this);
    if (dados) this.escrever(dados);
  }
  /** Manda números para a placa. apartir: o elemento onde começa. */
  escrever(dados, apartir = 0) {
    const d = ArrayBuffer.isView(dados) ? dados : this.Classe.from(dados);
    const onde = (apartir * this.bytes) / this.n;
    if (onde < 0 || onde + d.byteLength > this.bytes)
      throw new Error(
        `lista: ${d.length} números a partir do elemento ${apartir} não cabem em ${this.numeros}`,
      );
    this.calculo.enviar(); // o que já se pediu usa os números de antes
    this.calculo.dispositivo.queue.writeBuffer(this.buffer, onde, d);
    return this;
  }
  /** O que lá está depois das contas já pedidas. Devolve uma cópia tua, ou escreve em «destino». quantos: elementos, do primeiro. */
  async ler(destino = null, quantos = this.n) {
    const c = this.calculo;
    const d = c.dispositivo;
    const bytes = (Math.min(quantos, this.n) * this.bytes) / this.n;
    const b =
      this._leituras.pop() ??
      d.createBuffer({
        size: this.bytes,
        usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
      });
    c._encoder().copyBufferToBuffer(this.buffer, 0, b, 0, bytes);
    c.enviar();
    try {
      await b.mapAsync(GPUMapMode.READ, 0, bytes);
    } catch (e) {
      b.destroy();
      if (c.perdida || !this.buffer) return null;
      throw e;
    }
    const v = new this.Classe(b.getMappedRange(0, bytes));
    const r = destino ? (destino.set(v), destino) : v.slice();
    b.unmap();
    if (this.buffer) this._leituras.push(b);
    else b.destroy();
    return r;
  }
  remover() {
    if (!this.buffer) return;
    this.calculo.enviar();
    this.buffer.destroy();
    this.buffer = null;
    for (const b of this._leituras.splice(0)) b.destroy();
    this.calculo._listas.delete(this);
  }
}

class Conta {
  constructor(calculo, { nome = "conta", listas = {}, valores = {}, codigo, so = [] }) {
    if (typeof codigo !== "string" || !/\bfn\s+cada\s*\(/.test(codigo))
      throw new Error(`${nome}: falta «fn cada(i: u32) { ... }» no código`);
    this.calculo = calculo;
    this.nome = nome;
    this.listas = listas;
    this.vezes = 0;
    for (const n of [...Object.keys(listas), ...Object.keys(valores)])
      if (!NOME.test(n) || n === "v")
        throw new Error(
          `${nome}: «${n}» não serve de nome (letras e números, a começar por minúscula, e não «v»)`,
        );
    const max = calculo.dispositivo.limits.maxStorageBuffersPerShaderStage;
    if (Object.keys(listas).length > max)
      throw new Error(
        `${nome}: tem ${Object.keys(listas).length} listas e a placa aceita ${max} por conta`,
      );
    // os valores ficam todos num bloco, cada um no sítio que o WGSL manda
    this._sitios = {};
    let onde = 0;
    for (const [n, tipo] of Object.entries(valores)) {
      const t = VALORES[tipo];
      if (!t)
        throw new Error(
          `${nome}: não há o tipo «${tipo}» (em «${n}»). Há: ${Object.keys(VALORES).join(", ")}`,
        );
      onde = Math.ceil(onde / t[1]) * t[1];
      this._sitios[n] = [onde / 4, t[0], t[2], tipo];
      onde += t[0] * 4;
    }
    this._sitios.quantos_ = [onde / 4, 1, Uint32Array, "u32"];
    onde += 4;
    const bytes = Math.ceil(onde / 16) * 16;
    const f = new Float32Array(bytes / 4);
    this._bloco = { f, u: new Uint32Array(f.buffer), i: new Int32Array(f.buffer) };
    this._bytes = bytes;
    const d = calculo.dispositivo;
    const cabeca =
      `struct Valores_ { ${Object.entries(this._sitios)
        .map(([n, s]) => `${n}: ${s[3]}`)
        .join(", ")} }\n@group(0) @binding(0) var<uniform> v: Valores_;\n` +
      Object.entries(listas)
        .map(
          ([n, l], i) =>
            `@group(0) @binding(${i + 1}) var<storage, ${so.includes(n) ? "read" : "read_write"}> ${n}: array<${l.atomica ? `atomic<${l.tipo}>` : l.tipo}>;\n`,
        )
        .join("");
    this._antes = cabeca.split("\n").length - 1;
    this._codigo = codigo;
    const code =
      cabeca +
      codigo +
      `\n@compute @workgroup_size(${GRUPO}) fn principal_(@builtin(global_invocation_id) g_: vec3u, @builtin(num_workgroups) n_: vec3u) { let i_ = g_.x + g_.y * n_.x * ${GRUPO}u; if (i_ < v.quantos_) { cada(i_); } }`;
    const V = GPUShaderStage.COMPUTE;
    d.pushErrorScope("validation"); // um erro no código diz-se uma vez só, em _preparar
    this._modulo = d.createShaderModule({ label: nome, code });
    this._ambito = d.popErrorScope();
    this._grupoDe = d.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: V,
          buffer: { type: "uniform", hasDynamicOffset: true, minBindingSize: bytes },
        },
        ...Object.keys(listas).map((n, i) => ({
          binding: i + 1,
          visibility: V,
          buffer: { type: so.includes(n) ? "read-only-storage" : "storage" },
        })),
      ],
    });
    this._layout = d.createPipelineLayout({ bindGroupLayouts: [this._grupoDe] });
    this._grupos = new Map();
  }
  async _preparar() {
    const { dispositivo: d } = this.calculo;
    const info = await this._modulo.getCompilationInfo();
    const geral = await this._ambito;
    const erros = info.messages.filter((m) => m.type === "error");
    if (erros.length) {
      const linhas = this._codigo.split("\n");
      throw new Error(
        `${this.nome}: o código da conta tem erros\n` +
          erros
            .slice(0, 4)
            .map((m) => {
              const l = m.lineNum - this._antes;
              return `  linha ${l}: ${m.message}\n    ${(linhas[l - 1] ?? "").trim()}`;
            })
            .join("\n"),
      );
    }
    if (geral) throw new Error(`${this.nome}: ${geral.message}`);
    this._tubo = await d.createComputePipelineAsync({
      label: this.nome,
      layout: this._layout,
      compute: { module: this._modulo, entryPoint: "principal_" },
    });
    return this;
  }
  /**
   * Chama cada(i) para i de 0 a quantos - 1. As contas correm pela ordem em que se pedem, e cada uma vê o resultado das anteriores.
   * Dentro da mesma conta não há ordem: não leias uma lista onde outro i está a escrever (usa duas listas e troca-as com «listas»).
   */
  correr(quantos, valores = {}, listas = null) {
    const c = this.calculo;
    if (c.perdida || !(quantos > 0)) return this;
    const b = this._bloco;
    for (const [n, x] of Object.entries(valores)) {
      const s = this._sitios[n];
      if (!s || n === "quantos_")
        throw new Error(
          `${this.nome}: não tem o valor «${n}». Tem: ${
            Object.keys(this._sitios)
              .filter((k) => k !== "quantos_")
              .join(", ") || "nenhum"
          }`,
        );
      const m = s[2] === Float32Array ? b.f : s[2] === Int32Array ? b.i : b.u;
      if (s[1] === 1) m[s[0]] = x;
      else for (let k = 0; k < s[1]; k++) m[s[0] + k] = x[k];
    }
    b.u[this._sitios.quantos_[0]] = quantos;
    const onde = c._valores(b.f, this._bytes);
    const usa = listas ? { ...this.listas, ...listas } : this.listas;
    const chave =
      Object.values(usa)
        .map((l) => c._numero(l))
        .join() +
      "|" +
      c._numero(onde.buffer);
    let g = this._grupos.get(chave);
    if (!g) {
      for (const [n, l] of Object.entries(usa))
        if (!l.buffer) throw new Error(`${this.nome}: a lista «${n}» já foi removida`);
      if (this._grupos.size > 32) this._grupos.clear();
      g = c.dispositivo.createBindGroup({
        layout: this._grupoDe,
        entries: [
          { binding: 0, resource: { buffer: onde.buffer, size: this._bytes } },
          ...Object.values(usa).map((l, i) => ({ binding: i + 1, resource: { buffer: l.buffer } })),
        ],
      });
      this._grupos.set(chave, g);
    }
    const grupos = Math.ceil(quantos / GRUPO);
    const teto = c.dispositivo.limits.maxComputeWorkgroupsPerDimension;
    const largo = Math.min(grupos, teto);
    const p = c._passagem();
    p.setPipeline(this._tubo);
    p.setBindGroup(0, g, [onde.desvio]);
    p.dispatchWorkgroups(largo, Math.ceil(grupos / largo));
    this.vezes++;
    c.estatisticas.contas++;
    return this;
  }
}

const PAGINA = 65536;

export class Calculo {
  constructor(dispositivo, nome) {
    this.dispositivo = dispositivo;
    /** O nome da placa, para um menu de definições. */
    this.nome = nome;
    /** true depois de a placa se perder (o Windows reiniciou o controlador): já não faz contas. aoPerder avisa. */
    this.perdida = false;
    this.aoPerder = null;
    this.estatisticas = { contas: 0, envios: 0 };
    this._listas = new Set();
    this._numeros = new WeakMap();
    this._proximo = 0;
    this._paginas = [];
    this._pagina = 0;
    this._cheio = 0;
    this._e = null;
    this._p = null;
    dispositivo.addEventListener("uncapturederror", (e) =>
      console.error("contas na placa: " + e.error.message),
    );
    dispositivo.lost.then((m) => {
      this.perdida = true;
      if (m.reason !== "destroyed") {
        console.warn("a placa gráfica deixou de fazer contas: " + m.message);
        this.aoPerder?.();
      }
    });
  }
  /** Uma lista na placa. tipo: f32, i32, u32, vec2f, vec4f, vec4u, vec4i. (vec3f não: ocupa o mesmo que vec4f e engana.) */
  lista(tipo, n, dados = null) {
    return new Lista(this, tipo, n, dados);
  }
  /** Uma lista de inteiros onde muitos podem somar ao mesmo tempo: atomicAdd(&lista[k], 1u). tipo: u32 ou i32. */
  contador(n, tipo = "u32") {
    const l = new Lista(this, tipo, n, null);
    l.atomica = true;
    return l;
  }
  /** Prepara uma conta. so: nomes das listas que só se leem (deixa várias contas lerem a mesma). Dá erro com a linha se o código estiver mal. */
  async conta(o) {
    return new Conta(this, o)._preparar();
  }
  _numero(o) {
    let n = this._numeros.get(o);
    if (n === undefined) this._numeros.set(o, (n = this._proximo++));
    return n;
  }
  _encoder() {
    if (this._p) {
      this._p.end();
      this._p = null;
    }
    return (this._e ??= this.dispositivo.createCommandEncoder());
  }
  _passagem() {
    if (!this._p) {
      this._p = (this._e ??= this.dispositivo.createCommandEncoder()).beginComputePass();
      if (!this._marcado) {
        this._marcado = true;
        queueMicrotask(() => {
          this._marcado = false;
          this.enviar();
        });
      }
    }
    return this._p;
  }
  // cada conta tem os seus valores: ficam numa página partilhada, uns a seguir aos outros, e vão todos juntos
  _valores(f, bytes) {
    const passo = Math.ceil(bytes / 256) * 256;
    if (this._cheio + passo > PAGINA) {
      this._pagina++;
      this._cheio = 0;
    }
    const p = (this._paginas[this._pagina] ??= {
      buffer: this.dispositivo.createBuffer({
        size: PAGINA,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
      dados: new Float32Array(PAGINA / 4),
      ate: 0,
    });
    const desvio = this._cheio;
    p.dados.set(f, desvio / 4);
    this._cheio += passo;
    p.ate = this._cheio;
    return { buffer: p.buffer, desvio };
  }
  /** Manda à placa o que está pedido. Acontece sozinho no fim de cada passo do jogo. */
  enviar() {
    if (!this._e || this.perdida) {
      this._e = this._p = null;
      return this;
    }
    this._p?.end();
    this._p = null;
    for (const p of this._paginas)
      if (p.ate) {
        this.dispositivo.queue.writeBuffer(p.buffer, 0, p.dados, 0, p.ate / 4);
        p.ate = 0;
      }
    this._pagina = 0;
    this._cheio = 0;
    this.dispositivo.queue.submit([this._e.finish()]);
    this._e = null;
    this.estatisticas.envios++;
    return this;
  }
  /** Espera que a placa acabe tudo. Só para medir ou testar: num jogo faz esperar. */
  async acabar() {
    this.enviar();
    await this.dispositivo.queue.onSubmittedWorkDone();
    return this;
  }
  remover() {
    for (const l of [...this._listas]) l.remover();
    for (const p of this._paginas) p.buffer.destroy();
    this._paginas = [];
    this.perdida = true;
    this.dispositivo.destroy();
  }
}

/** Há WebGPU neste aparelho? Devolve um Calculo, ou null (sem erro nenhum) quando não há. */
export async function criarCalculo() {
  try {
    const a = await navigator.gpu?.requestAdapter(
      /Windows/.test(navigator.userAgent) ? {} : { powerPreference: "high-performance" },
    ); // no Windows o browser ignora-a, com um aviso
    if (!a || a.info?.isFallbackAdapter) return null; // um adaptador a fingir faz as contas no processador, e mais devagar
    const L = a.limits;
    const d = await a.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: Math.min(L.maxStorageBufferBindingSize, 1 << 30),
        maxBufferSize: Math.min(L.maxBufferSize, 1 << 30),
        maxStorageBuffersPerShaderStage: L.maxStorageBuffersPerShaderStage,
      },
    });
    return new Calculo(
      d,
      a.info?.description ||
        [a.info?.vendor, a.info?.architecture].filter(Boolean).join(" ") ||
        "placa gráfica",
    );
  } catch (e) {
    console.warn("sem contas na placa: " + e.message);
    return null;
  }
}
let unico = null;
/** O Calculo do jogo: um só para toda a página. */
export const calculo = () =>
  (unico ??= criarCalculo().then((c) => {
    if (c)
      c.dispositivo.lost.then(() => {
        unico = null;
      });
    return c;
  }));
