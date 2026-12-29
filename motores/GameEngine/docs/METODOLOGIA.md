# Metodologia: parecer bom sem gastar muito

Documento de trabalho para quem cria jogos com este motor (JavaScript, WebGL2 com GLSL ES 3.00, física Rapier em WebAssembly, PC e Android). Serve para pessoas e para IAs.

Data de referência: 23 de dezembro de 2026.

## Como ler este documento

Há três tipos de afirmação, e convém não os confundir.

1. **Facto do motor.** Foi lido no código (`motor/r3d/desenho3d.js`, `motor/r3d/shaders.js`, `motor/r3d/objetos.js`, `motor/core/jogo.js`, `motor/core/recursos.js`, `motor/gl/gl.js`, `motor/extras/`) ou em `docs/GUIA.md`, na data acima. Se o motor mudar (está previsto ganhar níveis de qualidade), é preciso confirmar de novo.
2. **Técnica conhecida.** Vem de fontes listadas no fim, escrita por palavras próprias.
3. **[PROPOSTA NÃO TESTADA].** Ideia, código, número ou orçamento que ainda não foi experimentado neste motor.

**Aviso geral sobre o código:** nenhum dos trechos GLSL ou JavaScript deste documento foi compilado nem executado. Foram escritos a partir da leitura do motor. Cada trecho é, por isso, uma [PROPOSTA NÃO TESTADA], mesmo quando a técnica em si é antiga e comum. Antes de usar: criar o material, abrir a consola, confirmar zero erros, olhar para o resultado e medir.

## Índice

- Parte 0: a mentalidade
- Parte 1: o que o motor faz hoje (e o que muda as decisões)
- Parte 2: ferramentas comuns (ruído, malhas, quads animados na placa gráfica)
- Parte 3: técnicas por efeito (água, cascata, rios, fogo, fumo, céu, nuvens, relva, árvores, chuva, neve, explosões, destruição, tecido, multidões, vidro, reflexos, sombras falsas, luzes falsas, pegadas, interiores falsos)
- Parte 4: luz, cor, pós-processamento e níveis de qualidade
- Parte 5: ecrãs de carregamento e carregamento progressivo
- Parte 6: orçamentos de desempenho
- Parte 7: LOD, impostores e culling
- Parte 8: como medir
- Parte 9: o que faz um jogo parecer «bugado» e como evitar
- Parte 10: regras obrigatórias para uma IA
- Parte 11: melhorias propostas ao motor
- Parte 12: fontes

---

# Parte 0: a mentalidade

## 0.1 A pergunta certa

A pergunta não é «como é que a água funciona?». É «o que é que o jogador precisa de ver para acreditar que é água?».

O jogador não mede caudais nem conserva massa. Repara em poucas coisas: a silhueta, o sentido do movimento, o ritmo, o contraste entre claro e escuro, o que acontece onde a coisa toca noutra, e o som. Se essas seis estiverem certas, o resto pode ser inventado.

## 0.2 A ordem de preferência

Quando há várias formas de fazer um efeito, escolhe pela ordem seguinte e só avança para a seguinte quando a anterior não chegar.

1. **Parado e assado:** cor, sombra ou oclusão já gravadas na textura ou nas cores dos vértices. Custo por fotograma: zero.
2. **Movimento de textura:** deslizar um padrão pelas UV. Custo: uma ou duas leituras de textura por píxel.
3. **Movimento de vértices:** uma função do tempo na `vertice()`. Custo: proporcional ao número de vértices.
4. **Partículas sem estado:** a posição de cada quad é uma fórmula do tempo, calculada na placa gráfica. Custo no CPU: zero.
5. **Partículas com estado:** o CPU atualiza cada uma. Custo: cresce com o número.
6. **Corpos de física:** só quando o jogador interage com as peças e o resultado importa para o jogo.
7. **Simulação (fluidos, tecido, partes moles):** neste motor, não.

## 0.3 A cascata como exemplo do método

Uma cascata não é uma simulação de fluidos. É uma fita curva de triângulos com camadas de shader postas uma de cada vez: primeiro a cor, depois os riscos que descem, depois a espuma, depois as bordas irregulares, depois a névoa em baixo, depois o som. Em cada passo olha-se para o resultado. Pára-se quando já convence à distância a que o jogador a vai ver.

Este método vale para tudo:

1. **Forma primeiro.** Uma malha com a silhueta certa, cor lisa. Se a silhueta não convence parada, nenhum shader a salva.
2. **Movimento principal.** Uma só camada a mexer, no sentido e velocidade certos.
3. **Segunda escala de detalhe.** Outra camada, com outra velocidade, para quebrar a repetição.
4. **Contacto.** Espuma, pó, salpicos, escurecimento, marcas: o sítio onde o efeito toca no mundo.
5. **Bordas.** Nada termina numa linha reta. Desfazer as bordas com ruído.
6. **Luz e brilho.** Emissão, realce, uma luz pontual se o orçamento deixar.
7. **Som.** Muitas vezes vale mais do que a camada gráfica seguinte.
8. **Medir.** Cada camada paga-se. A que não se nota sai.

As camadas servem também para os níveis de qualidade (qualidade baixa usa as camadas 1 a 3, alta usa todas) e para o carregamento progressivo (mostra-se a camada 1 cedo e as restantes aparecem a seguir).

---

# Parte 1: o que o motor faz hoje

Estes factos condicionam tudo o que vem depois. Vários não estão no GUIA.

## 1.1 Desenho e agrupamento

- Cópias com a mesma malha, o mesmo material e a mesma opção de sombra formam um «lote» e são uma só chamada de desenho (`Desenho3D._lote`). Modelos com ossos do mesmo glTF também se agrupam: as matrizes de cada cópia vão numa textura.
- A medição em `benchmark/RESULTADOS.md` mostra que agrupar pesa muito mais do que a biblioteca: 8000 objetos agrupados demoram 1,4 ms num PC com GTX 1070 Ti e 3,9 ms no emulador Android, contra 28 ms e 15 ms sem agrupar. Não há medições em telemóveis reais.
- Há corte por campo de visão (*frustum culling*), mas **só para lotes com uma única cópia cuja geometria tenha `geo.limites = { min, max }`** (`_foraDeVista`). O GUIA diz que não há culling por objeto; na prática há este caso, e é muito útil (ver 7.3). O mesmo corte aplica-se nos passos de sombra, com o volume da luz.
- Os materiais opacos são desenhados pela ordem em que foram criados. Os transparentes vêm depois, também pela ordem de criação do material. **Não há ordenação por distância.** Quem controla a ordem dos transparentes és tu, pela ordem em que chamas `render.material`.
- A mistura de transparentes é só a normal (alfa). **Não há mistura aditiva.** Os transparentes não escrevem profundidade e não fazem sombra.

## 1.2 Materiais e shaders

- `superficie()` corre no fragment shader. Além de `vUv`, `vMundo` e `uTempo`, o código atual deixa ler `vNormal`, `vCor` (cor da cópia vezes cor do vértice), `gl_FrontFacing`, `gl_FragCoord` e o bloco do fotograma: `uCamara.xyz`, `uSolDir.xyz`, `uSolCor.rgb`, `uCeu.rgb`, `uChao.rgb`, `uNevoa`.
- `vertice()` corre no vertex shader, em espaço do objeto. Como é inserida depois das declarações comuns, também vê `aVert`, `aTex`, `aVCor`, `iPos`, `iRot`, `iEsc`, `uCamara` e a função `rodarQuat(q, v)`. Isto permite desfasar o vento por cópia e fazer quads virados para a câmara.
- A mesma `vertice()` é usada no passo de sombra. Por isso a sombra acompanha o vento e as ondas. Dentro de `vertice()` não se pode usar `vMundo` nem `vCor`, porque o programa de sombra não os declara.
- A `superficie()` **não** corre no passo de sombra. Um `discard` feito lá (dissolver, recorte procedural) não se reflete na sombra. A sombra só respeita `corte` com o alfa da textura.
- `uniforme()` aceita um número (`float`) ou arrays com 1, 2, 3, 4, 9 ou 16 valores. **Arrays com outros tamanhos são ignorados sem erro.** Uniforms inteiros ou booleanos não funcionam: usa `float`. Para passar quatro `vec4`, usa um `mat4`.
- `render.textura()` cria texturas **sRGB**. O hardware converte para linear na leitura. Para cores está certo. Para dados (mapas de fluxo, máscaras, alturas) distorce os valores: 0,5 passa a cerca de 0,21. Ver o remédio em 3.3.
- Cores dadas como texto são convertidas para linear. Cores que passes por `uniforms` em array **não** são convertidas: escreve-as já em linear, ou usa `corLinear` de `motor/core/mat.js`.
- A saída de cada material passa por névoa, limite entre 0 e 1 e correção de gama (`paraEcra`). O alvo é de 8 bits. Não há HDR: qualquer valor acima de 1 é cortado antes de chegar ao `render.efeito`.
- O `render.efeito` recebe apenas `uCena`, `uTempo` e `uResolucao`. Não recebe profundidade nem uniforms teus. Mudar o texto do efeito recompila o programa, por isso nunca se constroem valores dentro da string a cada fotograma.
- Os materiais **não** têm acesso à imagem da cena nem à profundidade. Logo, hoje não há refração verdadeira, partículas suaves, nem espuma por comparação de profundidade.

## 1.3 Luz e sombra

- Um sol com um mapa de sombra de 1024 píxeis que cobre `sol.area` metros (30 por omissão) à volta de `sol.centro` ou do alvo da câmara. O centro é preso à grelha de texels, o que evita o tremor quando a câmara anda.
- Até 8 luzes pontuais ou focos, escolhidas pela distância ao alvo da câmara. Até 2 focos com sombra de 512 píxeis. As luzes pontuais não fazem sombra.
- Luz ambiente em dois tons: `ambiente.ceu` de cima e `ambiente.chao` de baixo.
- Especular de Blinn-Phong controlado por `brilho`.

## 1.4 Ciclo do jogo

- `atualizar(dt)` corre a 60 Hz fixos, no máximo 5 passos por fotograma. Abaixo de 12 fps o jogo passa a andar em câmara lenta em vez de dar saltos.
- A interpolação automática com `alfa` só se aplica aos **corpos de física**. O que moveres à mão em `atualizar` tens de interpolar tu (ver 9.4).
- `maxDpr` (1,5 por omissão) e `jogo.escala` controlam a resolução. São o botão de desempenho mais forte quando o custo está nos píxeis.
- Não há tratamento de perda de contexto WebGL.

## 1.5 Memória

- `render.limpar()` remove objetos, modelos e luzes. Não apaga materiais, texturas nem as malhas já enviadas para a placa gráfica.
- `render.libertarMalha(geo)` apaga uma malha. Não há função para apagar um material ou uma textura.
- Consequência: cria os materiais **uma vez** e reutiliza-os entre níveis. Liberta as malhas geradas por nível (terreno, relva) antes de criar as seguintes.

---

# Parte 2: ferramentas comuns

## 2.1 Ruído em GLSL

**O que é.** Uma função que devolve valores «ao acaso mas suaves». É a base de água, fogo, fumo, nuvens, espuma e bordas irregulares.

**Quando usar.** Para padrões que mexem e não podem repetir-se à vista.

**Quando não usar.** Em telemóvel, a cobrir o ecrã inteiro. Aí vale uma textura de ruído.

**Como fazer.** Guarda o texto numa constante e junta-o à frente do teu shader.

```js
export const RUIDO = `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
float ruido(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p){
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * ruido(p); p *= 2.03; a *= 0.5; }
  return s;
}
`;
```

**Alternativa em textura (preferida em telemóvel).** Gera uma imagem de ruído que se repita sem costuras, uma vez no carregamento, e lê-a com `texture()`. `render.textura` aceita `{ width, height, data }` e repete por omissão. Um canal por frequência dá quatro ruídos por leitura.

**Custo.** `fbm` de 4 oitavas são 16 chamadas a `hash21` por píxel. Uma leitura de textura é muito mais barata e tem mipmaps, o que também evita cintilação ao longe.

**Armadilhas.** O ruído procedural cintila quando um píxel cobre várias células: reduz as oitavas com a distância. `uTempo` cresce sem parar e em sessões longas perde precisão: quando deslizares uma textura que repete, usa `fract(uTempo * velocidade)`.

## 2.2 Quads animados na placa gráfica (partículas sem estado)

**O que é.** Uma única malha com N quadrados. Cada quadrado guarda quatro números ao acaso na cor dos vértices. A `vertice()` calcula a posição a partir desses números e do tempo. O CPU não faz nada depois de criar a malha.

**Quando usar.** Chuva, neve, névoa, fumo contínuo, fogo, pirilampos, pó no ar, salpicos de cascata, folhas a cair.

**Quando não usar.** Quando a partícula tem de colidir, reagir ao jogador ou nascer em sítios que mudam muito (aí usa `Particulas3D` ou um conjunto de sistemas pequenos pré-criados).

```js
import { criarAcaso } from "./motor/extras/index.js";

export function nuvemDeQuads(n, semente = 1, limites = null) {
  const sorte = criarAcaso("quads-" + semente);
  const posicao = new Float32Array(n * 12), normal = new Float32Array(n * 12);
  const uv = new Float32Array(n * 8), cor = new Float32Array(n * 16), indices = new Uint32Array(n * 6);
  const cantos = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let k = 0; k < n; k++) {
    const s = [sorte.n(), sorte.n(), sorte.n(), sorte.n()];
    for (let v = 0; v < 4; v++) {
      const i = k * 4 + v;
      normal.set([0, 1, 0], i * 3);
      uv.set(cantos[v], i * 2);
      cor.set(s, i * 4);
    }
    const b = k * 4;
    indices.set([b, b + 3, b + 2, b, b + 2, b + 1], k * 6);
  }
  const geo = { posicao, normal, uv, cor, indices };
  if (limites) geo.limites = limites;
  return geo;
}
```

A cor dos vértices entra na cor e no alfa do material, por isso a `superficie()` destes efeitos tem de **substituir** `s.cor` e `s.alfa`, não multiplicar.

Quad virado para a câmara:

```glsl
// assume objeto sem rotação e com escala 1
vec3 virar(vec3 centro, float tam){
  vec3 f = normalize(uCamara.xyz - (iPos.xyz + centro));
  vec3 d = normalize(cross(vec3(0.0, 1.0, 0.0), f));
  vec3 c = cross(f, d);
  return centro + (d * (aTex.x - 0.5) + c * (0.5 - aTex.y)) * tam;
}
```

**Custo.** Uma chamada de desenho para N partículas. O custo real é o preenchimento: muitos quads grandes e transparentes sobrepostos.

**Armadilhas.** Se deres `limites`, têm de abranger todo o percurso das partículas, ou o sistema inteiro desaparece quando a origem sai do ecrã. Sem `limites`, nunca é cortado. Partículas do mesmo lote não são ordenadas entre si: usa alfas baixos, ou `corte` para partículas opacas recortadas.

## 2.3 Material «sem luz»

Muitos efeitos (fogo, faíscas, céu, marcas) não devem receber sombra nem especular. Dentro de `superficie()`:

```glsl
s.emissivo = minhaCor;
s.cor = vec3(0.0);
s.brilho = 0.0;
```

A névoa continua a aplicar-se.

---

# Parte 3: técnicas por efeito

## 3.1 Água parada ou de mar calmo

**O que é.** Um plano subdividido com ondas na `vertice()`, detalhe fino nas normais, reflexo do céu por Fresnel e espuma na margem.

**Quando usar.** Lagos, mar à volta de uma ilha, piscinas, poças grandes.

**Quando não usar.** Se a água tem de encher e esvaziar recipientes ou escorrer por onde o jogador quiser: isso é jogo de simulação, não é este motor. Para uma poça pequena não são precisas ondas geométricas: basta a normal a mexer.

**Camadas, por ordem.**
1. Plano de cor azul-escura, `brilho` alto.
2. Duas ou três ondas de Gerstner nos vértices.
3. Ondulação fina nas normais com duas camadas de ruído a andar em sentidos diferentes.
4. Fresnel: quanto mais rasante se olha, mais céu se vê.
5. Cor por profundidade (assada nos vértices).
6. Espuma na margem.
7. Transparência junto à margem.

**Ondas de Gerstner.** Ao contrário de um seno simples, puxam os vértices na horizontal em direção à crista, o que afia as cristas e alarga os vales. A soma de (inclinação × frequência × amplitude) de todas as ondas não deve passar de 1, senão as cristas fazem laçadas.

**Profundidade sem textura de profundidade.** Como o material não lê a profundidade da cena, calcula-a no carregamento com a altura do terreno e guarda-a na cor dos vértices:

```js
const geo = render.malha.plano(90, 90, 128);
geo.cor = new Float32Array((geo.posicao.length / 3) * 4).fill(1);
for (let i = 0; i < geo.posicao.length / 3; i++) {
  const x = geo.posicao[i * 3], z = geo.posicao[i * 3 + 2];
  const prof = Math.min(1, Math.max(0, (0 - terreno.alturaEm(x, z)) / 2));  // mar em y = 0
  geo.cor[i * 4] = prof;
}
const agua = render.material({
  transparente: true, brilho: 0.8,
  uniforms: { uCeuHor: [0.45, 0.62, 0.75], uCeuAlto: [0.1, 0.25, 0.55] },
  vertice: `
    void onda(vec2 dir, float compr, float amp, float q, vec2 xz, inout vec3 p, inout vec3 n){
      float w = 6.28318 / compr;
      float f = w * dot(dir, xz) + uTempo * sqrt(9.8 * w);
      float c = cos(f), s = sin(f);
      p.x += q * amp * dir.x * c;  p.z += q * amp * dir.y * c;  p.y += amp * s;
      n.x -= dir.x * w * amp * c;  n.z -= dir.y * w * amp * c;  n.y -= q * w * amp * s;
    }
    void vertice(inout vec3 pos, inout vec3 normal){
      vec2 xz = pos.xz;
      vec3 n = vec3(0.0, 1.0, 0.0);
      onda(normalize(vec2(1.0, 0.3)), 9.0, 0.10, 0.6, xz, pos, n);
      onda(normalize(vec2(-0.4, 1.0)), 5.0, 0.05, 0.5, xz, pos, n);
      onda(normalize(vec2(0.7, -0.7)), 3.0, 0.025, 0.4, xz, pos, n);
      normal = normalize(n);
    }`,
  superficie: RUIDO + `
    uniform vec3 uCeuHor, uCeuAlto;
    void superficie(inout Superficie s){
      float prof = vCor.r;
      vec2 p = vMundo.xz;
      vec2 a = p * 0.9 + vec2(uTempo * 0.25, uTempo * 0.11);
      vec2 b = p * 2.1 - vec2(uTempo * 0.17, uTempo * 0.31);
      float e = 0.15;
      float h0 = ruido(a) + 0.5 * ruido(b);
      float hx = ruido(a + vec2(e, 0.0)) + 0.5 * ruido(b + vec2(e, 0.0));
      float hz = ruido(a + vec2(0.0, e)) + 0.5 * ruido(b + vec2(0.0, e));
      s.normal = normalize(s.normal + vec3(h0 - hx, 0.0, h0 - hz) * 0.8);

      vec3 V = normalize(uCamara.xyz - vMundo);
      float F = 0.02 + 0.98 * pow(1.0 - max(dot(s.normal, V), 0.0), 5.0);
      vec3 R = reflect(-V, s.normal);
      vec3 ceu = mix(uCeuHor, uCeuAlto, clamp(R.y, 0.0, 1.0));

      float espuma = (1.0 - smoothstep(0.02, 0.18, prof)) * smoothstep(0.35, 0.7, ruido(p * 3.0 + uTempo * 0.4));
      vec3 corpo = mix(vec3(0.05, 0.35, 0.35), vec3(0.005, 0.04, 0.09), prof);
      s.cor = mix(corpo * (1.0 - F), vec3(0.8), espuma);
      s.emissivo = ceu * F * (1.0 - espuma);
      s.alfa = max(mix(0.45, 0.95, prof), espuma);
    }`,
});
render.criar(geo, agua, { sombra: false });
```

**Custo.** 128 divisões são 32 768 triângulos e 16 641 vértices: aceitável em PC, a reduzir para 64 em telemóvel. O fragment shader tem 7 chamadas de ruído; em telemóvel troca-as por uma textura.

**Armadilhas.** As ondas têm de ter comprimento várias vezes maior do que a distância entre vértices (90 m / 128 = 0,7 m; uma onda de 3 m ainda se aguenta, de 1 m não). Os objetos a boiar precisam da mesma fórmula em JavaScript, ignorando o desvio horizontal (erro pequeno com ondas baixas). Dá `sombra: false` à água. A física não sabe das ondas.

## 3.2 Cascata

**O que é.** Uma fita curva com o perfil de uma queda (horizontal constante, vertical quadrática), shader em camadas e névoa de quads na base.

**Quando usar.** Sempre que se quer uma cascata.

**Quando não usar.** Uma torneira ou um fio de água: um cilindro fino com textura a descer chega.

**Passo 1: a malha.** O parâmetro `t` ao longo da fita é proporcional ao tempo de queda. Por isso, deslizar o padrão em `t` a velocidade constante dá de graça a aceleração visual.

```js
export function fita({ largura = 3, altura = 6, avanco = 1.5, colunas = 12, linhas = 32 } = {}) {
  const p = [], n = [], u = [], idx = [];
  for (let j = 0; j <= linhas; j++) {
    const t = j / linhas, y = altura * (1 - t * t), z = avanco * t;
    const l = Math.hypot(avanco, 2 * altura * t);
    for (let i = 0; i <= colunas; i++) {
      p.push((i / colunas - 0.5) * largura, y, z);
      n.push(0, avanco / l, (2 * altura * t) / l);
      u.push(i / colunas, t);
    }
  }
  for (let j = 0; j < linhas; j++)
    for (let i = 0; i < colunas; i++) {
      const a = j * (colunas + 1) + i, b = a + colunas + 1;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  return { posicao: new Float32Array(p), normal: new Float32Array(n), uv: new Float32Array(u),
    indices: new Uint32Array(idx), limites: { min: [-largura / 2, 0, 0], max: [largura / 2, altura, avanco] } };
}
```

**Passo 2: as camadas.** Um uniform `uCamadas` liga-as uma a uma. Serve para afinar (vês o que cada uma dá), para os níveis de qualidade e para a entrada progressiva depois do carregamento.

```js
const matCascata = render.material({
  transparente: true, duplaFace: true, brilho: 0.4,
  uniforms: { uCamadas: 4 },
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      // a lâmina de água estremece mais quanto mais caiu
      pos.z += sin(pos.x * 3.1 + pos.y * 2.0 + uTempo * 7.0) * 0.05 * aTex.y;
    }`,
  superficie: RUIDO + `
    uniform float uCamadas;
    void superficie(inout Superficie s){
      float x = vUv.x, t = vUv.y;
      // camada 1: cor base, mais clara para baixo
      vec3 cor = mix(vec3(0.02, 0.16, 0.22), vec3(0.12, 0.42, 0.5), t);
      float alfa = 0.85;
      // camada 2: riscos grossos a cair
      float k2 = clamp(uCamadas - 1.0, 0.0, 1.0);
      float r1 = ruido(vec2(x * 14.0, t * 3.0 - uTempo * 1.6));
      cor = mix(cor, vec3(0.55, 0.78, 0.85), smoothstep(0.45, 0.8, r1) * k2);
      // camada 3: riscos finos mais rápidos, espuma no topo e na base
      float k3 = clamp(uCamadas - 2.0, 0.0, 1.0);
      float r2 = ruido(vec2(x * 37.0, t * 7.0 - uTempo * 3.1));
      float topo = 1.0 - smoothstep(0.0, 0.07, t);
      float base = smoothstep(0.72, 1.0, t);
      float espuma = clamp(smoothstep(0.62, 0.85, r2) * 0.7 + topo * r2 + base * (0.5 + r1), 0.0, 1.0) * k3;
      cor = mix(cor, vec3(0.85, 0.93, 0.95), espuma);
      // camada 4: bordas rasgadas e falhas na lâmina
      float k4 = clamp(uCamadas - 3.0, 0.0, 1.0);
      float rasgo = (ruido(vec2(t * 9.0 - uTempo * 4.0, x * 3.0)) - 0.5) * 0.12;
      float borda = smoothstep(0.0, 0.12, x + rasgo) * smoothstep(0.0, 0.12, 1.0 - x - rasgo);
      float falhas = mix(1.0, smoothstep(0.12, 0.35, r1 + (1.0 - t) * 0.4), 0.7);
      alfa *= mix(1.0, borda * falhas, k4);

      s.cor = cor;
      s.emissivo = cor * espuma * 0.25;
      s.alfa = alfa;
    }`,
});
render.criar(fita(), matCascata, { pos: [0, 0, 0], sombra: false });
```

**Passo 3: névoa na base.** Cria o material da névoa **depois** do da cascata, para ser desenhado por cima.

```js
const matNevoa = render.material({
  transparente: true, duplaFace: true, brilho: 0,
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      float vida = fract(uTempo * 0.45 + aVCor.x);
      vec3 centro = vec3((aVCor.y - 0.5) * 3.2, 0.1 + vida * 1.4, (aVCor.z - 0.5) * 0.8 + vida * 0.9);
      float tam = 0.5 + vida * 1.3;
      vec3 f = normalize(uCamara.xyz - (iPos.xyz + centro));
      vec3 d = normalize(cross(vec3(0.0, 1.0, 0.0), f));
      vec3 c = cross(f, d);
      pos = centro + (d * (aTex.x - 0.5) + c * (0.5 - aTex.y)) * tam;
      normal = f;
    }`,
  superficie: `
    void superficie(inout Superficie s){
      float vida = fract(uTempo * 0.45 + vCor.x);
      float disco = 1.0 - smoothstep(0.1, 0.5, length(vUv - 0.5));
      s.emissivo = vec3(0.6, 0.72, 0.78);
      s.cor = vec3(0.0);
      s.alfa = disco * smoothstep(0.0, 0.2, vida) * (1.0 - vida) * 0.45;
    }`,
});
const nevoa = nuvemDeQuads(40, 3, { min: [-3, -1, -2], max: [3, 3, 3] });
render.criar(nevoa, matNevoa, { pos: [0, 0, 1.5], sombra: false });
```

**Passo 4: o que a cola ao mundo.** Poço na base com o material de água e anéis que se afastam do ponto de impacto (`sin(distancia * 9.0 - uTempo * 8.0)` a desvanecer com a distância); rochas escurecidas e com `brilho` alto à volta (parecem molhadas); som em ciclo, de preferência pelo áudio 3D.

**Custo.** 768 triângulos na fita e 80 na névoa. Duas chamadas de desenho. O custo está no preenchimento quando a câmara está muito perto.

**Armadilhas.** Uma fita plana vista de lado desaparece: faz duas ou três fitas paralelas com larguras e velocidades diferentes, ou curva a secção. A névoa demasiado densa parece algodão. A transparência entre fita, névoa e água depende da ordem de criação dos materiais.

## 3.3 Rios (mapas de fluxo)

**O que é.** Uma malha que segue o leito, com uma textura que indica em cada ponto a direção e a velocidade da corrente. O padrão da superfície é arrastado por esse campo. É a técnica que a Valve descreveu para a água de *Left 4 Dead 2* e *Portal 2*.

**Quando usar.** Rios com curvas, correnteza a contornar pedras, lava, lama, areia movediça.

**Quando não usar.** Rio reto e estreito: basta fazer as UV seguirem o comprimento e deslizar `v`.

**Como fazer.** Arrastar uma textura indefinidamente estica-a até ficar irreconhecível. A solução é usar duas cópias com meio ciclo de desfasamento e passar de uma para a outra: quando uma recomeça, está invisível.

```glsl
uniform sampler2D uFluxo, uPadrao;
uniform float uArea;   // metros cobertos pelo mapa de fluxo

// render.textura cria sRGB: volta a codificar para recuperar o número que está no ficheiro
vec2 dado(vec2 c){ return mix(c * 12.92, 1.055 * pow(c, vec2(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void superficie(inout Superficie s){
  vec2 fluxo = dado(texture(uFluxo, vMundo.xz / uArea + 0.5).rg) * 2.0 - 1.0;
  float ruidoFase = texture(uPadrao, vMundo.xz * 0.03).g * 0.5;   // evita que o rio inteiro pulse junto
  float f0 = fract(uTempo * 0.35 + ruidoFase), f1 = fract(f0 + 0.5);
  vec2 uv = vMundo.xz * 0.4;
  float a = texture(uPadrao, uv - fluxo * f0 * 0.8).r;
  float b = texture(uPadrao, uv - fluxo * f1 * 0.8 + vec2(0.5, 0.27)).r;
  float p = mix(a, b, abs(f0 * 2.0 - 1.0));
  float espuma = smoothstep(0.6, 0.8, p) * smoothstep(0.3, 0.9, length(fluxo));
  s.cor = mix(vec3(0.02, 0.12, 0.14), vec3(0.7), espuma);
  s.brilho = 0.7;
}
```

O mapa de fluxo pode ser pintado à mão (vermelho = x, verde = z, cinzento médio = parado) ou gerado no carregamento a partir da linha central do rio, desviando à volta das pedras.

**Custo.** 4 leituras de textura por píxel.

**Armadilhas.** A conversão sRGB descrita acima. Deslocamentos grandes (mais de um mosaico por ciclo) esticam demais. Se notares um «respirar», aumenta a variação de fase. A física não é arrastada: para isso, lê o mesmo campo em JavaScript e aplica um impulso aos corpos que estão no rio.

## 3.4 Fogo

**O que é.** Alguns quads virados para a câmara (ou dois planos cruzados) com uma máscara em forma de chama, ruído a subir e uma rampa de três cores.

**Quando usar.** Fogueiras, tochas, velas, motores, incêndios.

**Quando não usar.** Simulação de combustão nunca. Para uma vela muito longe basta um quad emissivo pequeno.

**Camadas.** (1) Brasas ou lenha com `emissivo`. (2) Chama principal. (3) Chama interior mais pequena e amarela. (4) Faíscas a subir. (5) Fumo (3.5). (6) Luz pontual a oscilar. (7) Som.

```js
const matFogo = render.material({
  transparente: true, duplaFace: true, brilho: 0,
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      vec3 centro = vec3((aVCor.x - 0.5) * 0.25, 0.45 + aVCor.z * 0.1, (aVCor.y - 0.5) * 0.25);
      float tam = 0.7 + aVCor.w * 0.4;
      vec3 f = normalize(uCamara.xyz - (iPos.xyz + centro));
      vec3 d = normalize(cross(vec3(0.0, 1.0, 0.0), f));
      pos = centro + (d * (aTex.x - 0.5) + vec3(0.0, 1.0, 0.0) * (0.5 - aTex.y)) * tam;
      normal = f;
    }`,
  superficie: RUIDO + `
    void superficie(inout Superficie s){
      float h = 1.0 - vUv.y;
      float n = fbm(vec2(vUv.x * 3.0 + vCor.y * 7.0, h * 2.5 - uTempo * 1.8));
      float forma = 1.0 - smoothstep(0.2, 0.5, abs(vUv.x - 0.5) * (1.0 + h * 1.5));
      float chama = forma * n * 1.8 - h * 0.7;
      vec3 c = mix(vec3(0.6, 0.02, 0.0), vec3(1.0, 0.3, 0.01), smoothstep(0.1, 0.4, chama));
      c = mix(c, vec3(1.0, 0.85, 0.3), smoothstep(0.4, 0.75, chama));
      s.emissivo = c; s.cor = vec3(0.0); s.brilho = 0.0;
      s.alfa = smoothstep(0.03, 0.22, chama);
    }`,
});
render.criar(nuvemDeQuads(6, 9, { min: [-1, 0, -1], max: [1, 2, 1] }), matFogo, { pos: [0, 0, 0], sombra: false });
const luzFogo = render.luz({ pos: [0, 0.8, 0], cor: "#ff8a2a", intensidade: 1.4, alcance: 7 });
// em desenhar:
luzFogo.intensidade = 1.4 + Math.sin(jogo.tempo * 13) * 0.15 + Math.sin(jogo.tempo * 29) * 0.1;
```

**Custo.** 12 triângulos, uma chamada, `fbm` sobre a área da chama. Em telemóvel, usa textura de ruído.

**Armadilhas.** Sem mistura aditiva, o fogo não «soma» luz: compensa com cores saturadas e o núcleo claro. Em HDR futuro, o núcleo deve passar de 1 para o brilho (*bloom*) o apanhar. Muitas fogueiras esgotam as 8 luzes: dá luz só às mais próximas.

**Alternativa: folha de animação (*flipbook*).** Uma textura com, por exemplo, 8×8 imagens de uma chama; o shader escolhe a célula com `floor(idade * 64.0)` e mistura com a seguinte. Mais bonita e mais barata por píxel, mas ocupa memória. A mistura com vetores de movimento (descrita por Klemen Lozar, a partir de trabalho da Guerrilla) dá transições suaves com menos imagens.

## 3.5 Fumo

**O que é.** Quads grandes e macios que sobem, crescem, rodam devagar e desaparecem.

**Quando usar.** Chaminés, escapes, restos de explosão, fogueiras.

**Quando não usar.** Para encher uma sala de fumo usa antes `render.nevoa`: custa quase nada.

**Como fazer.** O mesmo sistema de 2.2. `vida = fract(uTempo * v + aVCor.x)`; altura proporcional a `vida`; tamanho a crescer; desvio lateral do vento proporcional a `vida * vida`; alfa que entra depressa e sai devagar (`smoothstep(0.0, 0.1, vida) * (1.0 - vida)`). Para o rasgar, multiplica o disco por ruído e sobe o limiar com a idade (dissolver): o fumo desfaz-se em farrapos em vez de apenas empalidecer. Cor: escura na base, clara no topo.

**Custo.** O preenchimento. Vinte quads de meio ecrã são dez ecrãs pintados. Limite prático proposto: 10 a 20 quads grandes por sistema em telemóvel. [PROPOSTA NÃO TESTADA]

**Armadilhas.** Sem partículas suaves, os quads cortam o chão numa linha reta. Remédios: nascer acima do chão; desvanecer o alfa em função de `vMundo.y - alturaDoChao` (um uniform), o que é barato e resolve o caso comum. Muito perto da câmara, desvanece também por `distance(vMundo, uCamara.xyz)`.

## 3.6 Céu

**O que é.** Uma esfera grande à volta da câmara com um gradiente e um disco de sol. O motor só tem `render.fundo` de cor lisa.

**Quando usar.** Em qualquer jogo de exterior. É uma das melhorias visuais mais baratas.

**Quando não usar.** Interiores, vistas de cima onde o céu nunca aparece.

**Porque precisa de `fragmento`.** A névoa do motor mistura por distância. Uma cúpula a 90 m ficaria toda da cor da névoa. Um fragment shader próprio não passa por `paraEcra`.

```js
const matCeu = render.material({   // cria-o DEPOIS dos outros materiais opacos
  duplaFace: true,
  uniforms: { uHor: [0.45, 0.62, 0.75], uAlto: [0.05, 0.18, 0.5] },
  fragmento: `#include <motor>
    in vec3 vMundo;
    out vec4 saida_;
    uniform vec3 uHor, uAlto;
    void main(){
      vec3 d = normalize(vMundo - uCamara.xyz);
      vec3 c = mix(uHor, uAlto, pow(clamp(d.y, 0.0, 1.0), 0.55));
      float sol = max(dot(d, uSolDir.xyz), 0.0);
      c += uSolCor.rgb * (smoothstep(0.9993, 0.9997, sol) + pow(sol, 64.0) * 0.15);
      saida_ = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
    }`,
});
const ceu = render.criar(render.malha.esfera(1, 32), matCeu, { escala: render.camara.longe * 0.9, sombra: false });
// em desenhar:
ceu.pos(...render.camara.pos);
```

Faz a cor do horizonte igual à cor da névoa: a transição entre o mundo e o céu desaparece.

**Custo.** Muito baixo se for desenhado depois dos opacos (o teste de profundidade rejeita os píxeis tapados). É por isso que o material do céu deve ser criado no fim.

**Armadilhas.** `sombra: false` é obrigatório, ou a cúpula tapa o sol. O raio tem de ficar dentro de `camara.longe`.

## 3.7 Nuvens

**O que é.** Ruído fractal projetado no céu, com um limiar que decide o que é nuvem.

**Quando usar.** Céu visível durante muito tempo.

**Quando não usar.** Nuvens volumétricas com marcha de raios são caras demais para o jogo (servem para o modo de captura). Para um estilo low-poly, umas poucas malhas brancas a derivar devagar ficam melhor.

**Como fazer.** Dentro do `main` do céu, antes da conversão final:

```glsl
if (d.y > 0.02) {
  vec2 p = d.xz / (d.y + 0.15) * 1.6 + vec2(uTempo * 0.01, 0.0);
  float n = fbm(p + fbm(p * 1.7) * 0.6);          // a segunda chamada distorce e tira o ar regular
  float nuvem = smoothstep(0.5, 0.75, n) * smoothstep(0.02, 0.2, d.y);
  float lado = fbm(p + uSolDir.xz * 0.15);         // amostra deslocada para o sol: dá lado claro e escuro
  vec3 corN = mix(vec3(0.55, 0.6, 0.7), vec3(1.0), clamp((n - lado) * 4.0 + 0.5, 0.0, 1.0));
  c = mix(c, corN, nuvem);
}
```

(`RUIDO` junta-se logo a seguir ao `#include <motor>`.) A distorção de ruído com ruído é a técnica de *domain warping* explicada por Inigo Quilez.

**Sombras de nuvens no chão.** Na `superficie()` do terreno: `s.cor *= mix(0.7, 1.0, smoothstep(0.4, 0.6, ruido(vMundo.xz * 0.02 + uTempo * 0.02)));`. Escurece também a luz ambiente, o que não é correto, mas convence e dá vida a grandes áreas planas.

**Custo.** Três `fbm` por píxel de céu. Em telemóvel, textura de ruído.

**Armadilhas.** Perto do horizonte o padrão comprime-se e cintila: desvanece-o, como no código.

## 3.8 Relva

**O que é.** Milhares de lâminas simples agrupadas em pedaços (*chunks*), com vento nos vértices e encolhimento à distância.

**Quando usar.** Exteriores com câmara próxima do chão.

**Quando não usar.** Vista de cima ou afastada: uma boa cor de terreno com variação por ruído chega e não custa nada.

**Lâmina opaca ou textura com recorte.** O clássico (GPU Gems, capítulo 7) usa três quads cruzados em estrela com uma textura de várias ervas recortada por alfa. Poupa triângulos mas custa preenchimento, e nas placas de telemóvel o `discard` desliga parte da rejeição antecipada por profundidade (orientação da Arm). Neste motor, para o estilo low-poly, propõe-se lâminas opacas de 1 triângulo. [PROPOSTA NÃO TESTADA]

```js
import { corLinear } from "./motor/core/mat.js";

export function pedacoDeRelva(cx, cz, lado, n, alturaEm, sorte) {
  const posicao = new Float32Array(n * 9), normal = new Float32Array(n * 9);
  const uv = new Float32Array(n * 6), cor = new Float32Array(n * 12), indices = new Uint32Array(n * 3);
  const base = corLinear("#5f9a45");
  let ymin = Infinity, ymax = -Infinity;
  for (let k = 0; k < n; k++) {
    const x = cx + (sorte.n() - 0.5) * lado, z = cz + (sorte.n() - 0.5) * lado, y = alturaEm(x, z);
    const h = 0.18 + sorte.n() * 0.2, a = sorte.n() * 6.283, w = 0.035;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w, tom = 0.8 + sorte.n() * 0.4;
    posicao.set([x - dx, y, z - dz, x + dx, y, z + dz, x, y + h, z], k * 9);
    normal.set([0, 1, 0, 0, 1, 0, 0, 1, 0], k * 9);
    uv.set([h, 0, h, 0, h, 1], k * 6);               // u = altura da lâmina, v = 0 na raiz e 1 na ponta
    for (let v = 0; v < 3; v++) {
      const luz = tom * (v === 2 ? 1.25 : 0.65);     // raiz escura: finge a oclusão
      cor.set([base[0] * luz, base[1] * luz, base[2] * luz, 1], k * 12 + v * 4);
    }
    indices.set([k * 3, k * 3 + 1, k * 3 + 2], k * 3);
    ymin = Math.min(ymin, y); ymax = Math.max(ymax, y + h);
  }
  return { posicao, normal, uv, cor, indices,
    limites: { min: [cx - lado / 2, ymin, cz - lado / 2], max: [cx + lado / 2, ymax, cz + lado / 2] } };
}

const matRelva = render.material({
  duplaFace: true, brilho: 0,
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      float h = aTex.y;
      float fase = dot(pos.xz, vec2(0.35, 0.22));
      float rajada = sin(uTempo * 1.3 + fase) + 0.4 * sin(uTempo * 3.1 + fase * 2.7);
      pos.x += rajada * 0.09 * h;
      pos.z += rajada * 0.04 * h;
      pos.y -= h * aTex.x * smoothstep(22.0, 32.0, distance(pos.xz, uCamara.xz));
    }`,
  superficie: `
    void superficie(inout Superficie s){
      if (!gl_FrontFacing) s.normal = -s.normal;   // o motor inverte no verso; aqui queremos a normal para cima
    }`,
});
```

O detalhe da `superficie()` é importante: o motor inverte a normal nas faces de trás, o que deixaria metade das lâminas escuras.

**Custo.** Um pedaço de 8 m com 1500 lâminas são 1500 triângulos e uma chamada. Com `limites`, os pedaços fora do ecrã não são desenhados. Orçamento proposto: 20 000 a 60 000 lâminas visíveis em PC, 5000 a 12 000 em telemóvel. [PROPOSTA NÃO TESTADA]

**Armadilhas.** Cada pedaço é uma geometria diferente, por isso é uma chamada de desenho: pedaços entre 8 e 16 m equilibram corte e número de chamadas. Usa `sombra: false`. Ao mudar de nível, chama `libertarMalha` em cada pedaço. O LOD do motor mede a distância à posição do objeto, que aqui é a origem: não uses `render.lod` nestes pedaços, controla tu o `visivel`.

## 3.9 Árvores e vento

**O que é.** Poucos tipos de árvore, muitas cópias instanciadas, vento na `vertice()` e três níveis de detalhe.

**Quando usar.** Qualquer floresta.

**Quando não usar.** Ossos para abanar árvores: desperdício.

**Vento em três escalas** (ideia descrita para a vegetação de *Crysis* no GPU Gems 3): o tronco inclina-se devagar; os ramos oscilam com fase própria; as folhas tremem depressa e pouco.

```glsl
void vertice(inout vec3 pos, inout vec3 normal){
  float fase = dot(iPos.xz, vec2(0.21, 0.17));             // cada árvore no seu tempo
  float h = max(pos.y, 0.0);
  float tronco = sin(uTempo * 0.9 + fase) * 0.012 * h * h; // cresce com o quadrado da altura
  float longe = length(pos.xz);                            // distância ao eixo do tronco
  float ramo = sin(uTempo * 2.3 + fase + pos.y * 1.7) * 0.03 * longe;
  float folha = sin(uTempo * 9.0 + dot(pos, vec3(7.0, 5.0, 6.0))) * 0.008 * longe;
  pos.x += tronco;
  pos.y += ramo + folha;
}
```

O vento é dado no espaço do objeto, por isso cópias rodadas abanam em direções diferentes. Para uma direção única de vento, roda o desvio ao contrário da cópia: `pos += rodarQuat(vec4(-iRot.xyz, iRot.w), vec3(tronco, 0.0, 0.0));`.

**Copas.** Para o estilo low-poly, volumes opacos (icosferas deformadas) são o melhor. Para um estilo mais realista, planos com folhas recortadas (`corte: 0.5`, `duplaFace: true`) e **normais copiadas de uma esfera** à volta da copa, para a luz ficar macia e não em fatias.

**Custo.** Uma chamada por malha, material e nível. A contagem que importa é cópias × triângulos.

**Armadilhas.** Texturas recortadas «emagrecem» ao longe porque os mipmaps fazem a média do alfa: baixa o `corte` para 0,3 a 0,4, ou engorda o alfa nos mipmaps à mão. A física usa um cilindro fixo no tronco, nunca a malha da copa.

## 3.10 Chuva

**O que é.** Riscos verticais que caem dentro de uma caixa que acompanha a câmara, mais salpicos e superfícies molhadas.

**Quando usar.** Ambiente chuvoso.

**Quando não usar.** Milhares de corpos ou de objetos no CPU: nunca.

```js
const matChuva = render.material({
  transparente: true, duplaFace: true, brilho: 0,
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      vec3 caixa = vec3(20.0, 12.0, 20.0);
      vec3 p = aVCor.xyz * caixa;
      p.y -= uTempo * 14.0;
      p.x += uTempo * 1.5;
      p = mod(p - uCamara.xyz + 0.5 * caixa, caixa) - 0.5 * caixa + uCamara.xyz;
      vec3 d = normalize(cross(vec3(0.0, 1.0, 0.0), uCamara.xyz - p));
      pos = p + d * (aTex.x - 0.5) * 0.012 + vec3(0.0, 1.0, 0.0) * (0.5 - aTex.y) * 0.35;
    }`,
  superficie: `
    void superficie(inout Superficie s){
      s.emissivo = vec3(0.45, 0.55, 0.65); s.cor = vec3(0.0); s.brilho = 0.0;
      s.alfa = 0.35 * (1.0 - vUv.y);
    }`,
});
render.criar(nuvemDeQuads(1500, 4), matChuva, { sombra: false });   // sem limites: segue a câmara
```

**O resto é o que convence.**
- **Superfícies molhadas** (ver a série de Sébastien Lagarde): a água escurece a cor difusa e aumenta o brilho. `s.cor *= mix(1.0, 0.6, uMolhado); s.brilho = mix(s.brilho, 0.85, uMolhado);`, com mais efeito nas faces viradas para cima.
- **Poças:** onde o ruído do mundo passa um limiar e `s.normal.y > 0.9`, brilho máximo e reflexo do céu como em 3.1.
- **Anéis:** nas poças, dividir o chão em células; em cada uma, um anel com centro e fase ao acaso, `1.0 - smoothstep(0.0, 0.04, abs(length(p - centro) - idade * 0.4))`.
- **Salpicos:** quads pequenos no chão com o sistema de 2.2.
- **Ambiente:** céu cinzento, névoa mais próxima, sol fraco, som de chuva, um relâmpago de vez em quando (subir `render.ambiente` por 2 ou 3 fotogramas e tocar o trovão depois). Atenção: flashes repetidos podem incomodar pessoas fotossensíveis; dá opção para os desligar.

**Custo.** 3000 triângulos, uma chamada. Preenchimento baixo, porque os riscos são finos.

**Armadilhas.** Chove dentro de casa: o sistema não sabe de telhados. Remédios: desligar ao entrar num interior, ou na `vertice()` colapsar as gotas dentro de uma caixa dada por uniforms.

## 3.11 Neve

**O que é.** O mesmo sistema da chuva, com quads quadrados pequenos, queda lenta (0,8 a 1,5 m/s) e deriva sinusoidal em x e z com fase própria.

**Quando usar e não.** Como a chuva.

**Neve acumulada sem partículas.** Na `superficie()` de qualquer material:

```glsl
float neve = smoothstep(0.55, 0.8, s.normal.y + (ruido(vMundo.xz * 1.5) - 0.5) * 0.3) * uNeve;
s.cor = mix(s.cor, vec3(0.75, 0.8, 0.86), neve);
s.brilho = mix(s.brilho, 0.25, neve);
```

Com `uNeve` a subir de 0 a 1 ao longo de um minuto, o mundo cobre-se sem custo de geometria. Para dar volume, a `vertice()` pode empurrar pela normal as faces viradas para cima.

**Custo.** Baixo.

**Armadilhas.** Flocos com menos de um píxel cintilam: tamanho mínimo proporcional à distância. Brancos puros queimam a imagem: usa 0,75 a 0,85.

## 3.12 Explosões

**O que é.** Uma sequência curta de camadas independentes, cada uma com o seu tempo. Não há física de gases.

**Quando usar.** Qualquer explosão, impacto ou desmoronamento.

**Camadas e tempos propostos** [PROPOSTA NÃO TESTADA, a afinar a olho]:

| Camada | Começa | Dura | Como |
|---|---|---|---|
| Clarão | 0 s | 0,05 a 0,1 s | esfera emissiva quase branca |
| Luz | 0 s | 0,3 s | `render.luz` forte que decai |
| Bola de fogo | 0 s | 0,4 s | esfera a crescer, deformada por ruído, cor de branco a laranja a preto |
| Onda de choque | 0,02 s | 0,25 s | anel rente ao chão a alargar |
| Estilhaços | 0 s | 1 a 2 s | `Particulas3D` com gravidade |
| Faíscas | 0 s | 0,5 s | `Particulas3D` emissivo, rápidas |
| Fumo | 0,1 s | 2 a 4 s | quads que sobem e se dissolvem |
| Marca no chão | 0 s | 10 s ou mais | decalque escuro (3.19) |
| Tremor de câmara | 0 s | 0,3 s | `criarTremor` |
| Som | 0 s | 1 s ou mais | `sfx.explosao` |

```js
const bola = render.material({
  transparente: true, brilho: 0,
  vertice: RUIDO + `void vertice(inout vec3 pos, inout vec3 normal){
      pos += normal * (ruido(pos.xy * 7.0 + pos.z * 3.0 + uTempo * 3.0) - 0.5) * 0.45; }`,
  superficie: RUIDO + `void superficie(inout Superficie s){
      float idade = vCor.r;                                  // passada por obj.corLinear
      float n = ruido(vMundo.xz * 3.0 + vMundo.y * 2.0);
      vec3 c = mix(vec3(1.0, 0.9, 0.5), vec3(1.0, 0.25, 0.0), smoothstep(0.0, 0.35, idade));
      c = mix(c, vec3(0.03), smoothstep(0.35, 0.8, idade + n * 0.3));
      s.emissivo = c; s.cor = vec3(0.0); s.brilho = 0.0;
      s.alfa = 1.0 - smoothstep(0.5, 1.0, idade + n * 0.4); }`,
});
// uma reserva de esferas criada no carregamento; cada uma: o.corLinear(idade, 0, 0); o.escala(raio(idade));
```

Cria a reserva de objetos, materiais, partículas e luz **no carregamento**. A primeira explosão nunca pode ser o momento em que se compila um shader.

**Custo.** Curto mas intenso. O perigo é várias em simultâneo: limita a 3 ou 4 ativas e reaproveita a mais antiga.

**Armadilhas.** Uma luz nova pode expulsar outra das 8 e fazê-la piscar. Explosões sem som e sem tremor parecem fracas por mais gráficos que tenham.

## 3.13 Destruição

**O que é.** Trocar o objeto inteiro por peças já partidas, no instante do impacto.

**Quando usar.** Caixas, barris, vidros, paredes específicas.

**Quando não usar.** Fraturar malhas em tempo real. Destruir tudo o que há no mundo.

**Como fazer.**
1. No Blender, parte o objeto em 6 a 20 peças e exporta-as (ou usa caixas pequenas com a mesma textura, que no estilo low-poly convence).
2. No jogo, a caixa inteira tem um corpo fixo. Ao partir: remove objeto e corpo, cria as peças com corpos dinâmicos e um impulso para fora.
3. Passados 2 a 4 segundos, remove os corpos (os objetos ficam parados onde estão), e depois encolhe-os até desaparecerem.
4. Junta pó, som e tremor. Disfarçam a troca.

**Três níveis conforme o custo.** Peças com física (poucas, perto); peças animadas por fórmula na `vertice()` a partir de um uniform com o instante da explosão (muitas, decorativas, sem CPU); animação assada no Blender (ossos, um por peça, que o motor já lê) para grandes desmoronamentos coreografados.

**Custo.** Cada corpo dinâmico pesa na física, sobretudo quando se amontoam. Limite proposto: 40 a 60 peças vivas em PC, 15 a 25 em telemóvel. [PROPOSTA NÃO TESTADA]

**Armadilhas.** Peças criadas sobrepostas saltam com violência: deixa uma folga de 1 a 2 cm. Peças muito pequenas atravessam o chão: torna-as maiores que 10 cm ou usa `ccd: true`. Peças dinâmicas com malha de triângulos não são suportadas: usa caixas.

## 3.14 Tecido e bandeiras

**O que é.** Um plano subdividido com ondas na `vertice()`, preso num lado.

**Quando usar.** Bandeiras, estandartes, cortinas ao vento, velas de barco, capas simples.

**Quando não usar.** Tecido que tem de assentar sobre o corpo ou objetos: usa ossos animados no Blender.

```js
const bandeira = render.material({
  duplaFace: true, textura: imagemBandeira,
  vertice: `
    void vertice(inout vec3 pos, inout vec3 normal){
      float w = aTex.x;                          // 0 no mastro, 1 na ponta
      float f = pos.x * 4.0 - uTempo * 6.0 + pos.z * 1.5;
      float amp = 0.18 * w;
      pos.y += sin(f) * amp;
      float dx = cos(f) * 4.0 * amp + sin(f) * 0.18 / 2.0;   // 2.0 = largura do plano
      float dz = cos(f) * 1.5 * amp;
      normal = normalize(vec3(-dx, 1.0, -dz));
    }`,
});
const o = render.criar(render.malha.plano(2, 1.2, 16), bandeira, { pos: [0, 3, 0], rot: [Math.PI / 2, 0, 0] });
```

Recalcular a normal é o que faz a bandeira parecer tecido: sem isso, a forma mexe mas a luz fica plana.

**Custo.** 512 triângulos.

**Armadilhas.** Confirma que a textura não está invertida e que o lado preso é o do mastro. A sombra acompanha automaticamente.

## 3.15 Multidões

**O que é.** Fazer parecer que há muita gente gastando em poucos.

**Quando usar.** Estádios, praças, exércitos ao fundo.

**Camadas por distância.**
1. **Perto (até 10 m, no máximo 10 a 20):** modelos com animação completa.
2. **Médio:** o mesmo modelo simplificado, com a pose atualizada poucas vezes por segundo.
3. **Longe:** bonecos rígidos instanciados com salto e balanço na `vertice()`, fase tirada de `iPos`.
4. **Muito longe:** quads com a imagem da personagem (a ferramenta de sprites do motor gera-os).

**O estrangulamento é o CPU.** Cada `render.modelo` recalcula ossos em JavaScript quando muda. Os modelos iguais já saem numa só chamada de desenho, mas as contas de pose são uma por cada um.

**Atualizar menos vezes** (o que a Unreal chama *Update Rate Optimization*, usado no Fortnite). Para figurantes parados, `modelo.instante(nome, tempo)` fixa a pose e deixa o motor sem trabalho até à chamada seguinte:

```js
let n = 0;
jogo.desenhar = () => {
  n++;
  for (let i = n % 4; i < figurantes.length; i += 4)     // um quarto por fotograma
    figurantes[i].instante("parado", (jogo.tempo + i * 0.37) % duracao);
};
```

Em modelos que se deslocam, cada `pos()` marca o modelo para recálculo, por isso este ganho não se aplica; ver a melhoria proposta em 11.

**Variedade barata.** `obj.cor`/`modelo.cor` diferente, escala entre 0,92 e 1,08, fases diferentes, rotações ligeiras.

**Animação em textura** (*vertex animation textures*): gravar as posições ou os ossos de cada fotograma numa textura e animar só na placa gráfica. É o caminho para centenas de figuras. Exige trabalho no motor. [PROPOSTA NÃO TESTADA]

**Armadilhas.** Todos sincronizados parece exército de robôs. Não dês corpo de física a quem o jogador nunca toca.

## 3.16 Vidro

**O que é.** Uma superfície quase invisível de frente, refletora de lado, com um brilho forte do sol.

**Quando usar.** Janelas, frascos, redomas, ecrãs.

**Quando não usar.** Refração verdadeira: o material não lê a cena, e só no modo de captura com *ray tracing* é que há.

```js
const vidro = render.material({
  transparente: true, brilho: 0.95,
  superficie: `
    void superficie(inout Superficie s){
      vec3 V = normalize(uCamara.xyz - vMundo);
      float F = pow(1.0 - abs(dot(s.normal, V)), 3.0);
      vec3 R = reflect(-V, s.normal);
      vec3 ambiente = mix(vec3(0.1, 0.09, 0.08), vec3(0.5, 0.65, 0.85), smoothstep(-0.1, 0.3, R.y));
      s.cor = vec3(0.02, 0.05, 0.06);
      s.emissivo = ambiente * F;
      s.alfa = clamp(0.12 + F * 0.7, 0.0, 1.0);
    }`,
});
```

Uma faixa diagonal clara e fixa (o «reflexo de desenho animado») ajuda o jogador a ver que há vidro. Para a juntar, soma à emissão `vec3(0.15) * (1.0 - smoothstep(0.0, 0.03, abs(fract((vMundo.x + vMundo.y) * 0.6) - 0.5)))`.

**Custo.** Baixo.

**Armadilhas.** Sem ordenação, vidros atrás de vidros podem sair pela ordem errada. Evita sobrepor transparentes. Não uses `duplaFace` em vidros fechados (caixas, garrafas). A física tem de ter um corpo, senão atravessa-se.

## 3.17 Reflexos

Do mais barato para o mais caro.

1. **Céu analítico por Fresnel** (como na água e no vidro). Funciona hoje, custa quase nada, chega para a maior parte dos casos.
2. **Textura de ambiente** (*matcap* ou panorama numa textura 2D lida pela direção refletida): para metais e carros. Funciona hoje.
3. **Geometria espelhada:** para um chão polido numa sala, cria uma segunda cópia dos objetos importantes com escala y negativa por baixo do chão e um chão semitransparente por cima. Funciona hoje, desde que o material das cópias tenha `duplaFace: true` (a escala negativa inverte o sentido dos triângulos). Duplica o custo dos objetos espelhados.
4. **Reflexo planar verdadeiro:** desenhar a cena outra vez de uma câmara espelhada para uma textura, cortando pelo plano da água (técnica de projeção oblíqua de Eric Lengyel). Precisa de suporte no motor. [PROPOSTA NÃO TESTADA]
5. **Reflexos no espaço do ecrã:** precisam de cor e profundidade anteriores; só com o novo pós-processamento. Têm falhas nas bordas. [PROPOSTA NÃO TESTADA]
6. **Ray tracing:** só em captura.

**Armadilha comum.** Um reflexo demasiado perfeito e nítido parece errado. Distorce a direção refletida com as normais e baixa a intensidade.

## 3.18 Sombras falsas e luzes falsas

### Sombra em disco (*blob shadow*)

**O que é.** Um quad escuro e macio no chão, por baixo da personagem ou do objeto.

**Quando usar.** Qualidade baixa; objetos pequenos (moedas, pássaros, projéteis); para o jogador perceber onde vai cair num jogo de plataformas, mesmo quando há sombra verdadeira.

**Quando não usar.** Onde a sombra verdadeira já resolve, para não ficar a dobrar.

```js
const disco = render.material({
  transparente: true, brilho: 0,
  superficie: `void superficie(inout Superficie s){
    s.cor = vec3(0.0); s.emissivo = vec3(0.0); s.brilho = 0.0;
    s.alfa = 0.55 * (1.0 - smoothstep(0.15, 0.5, length(vUv - 0.5))) * vCor.a; }`,
});
const sombra = render.criar(render.malha.plano(1, 1), disco, { sombra: false });
// em desenhar:
const r = fisica.raio([heroi.x, heroi.y, heroi.z], [0, -1, 0], 20, heroi);
sombra.visivel = !!r;
if (r) {
  sombra.pos(heroi.x, heroi.y - r.distancia + 0.02, heroi.z);
  sombra.escala(Math.max(0.4, 1.2 - r.distancia * 0.1));
  sombra.cor("#ffffff", Math.max(0.2, 1 - r.distancia / 15));
}
```

**Custo.** Um raio e 2 triângulos. **Armadilhas.** Em rampas, roda o quad pela normal que o raio devolve.

### Oclusão falsa no contacto

Escurecer a base das paredes, cantos e o pé das árvores, na textura, nas cores dos vértices ou em quads de disco. É o que «assenta» os objetos no chão.

### Luzes falsas

- **Poça de luz:** quad no chão, transparente, com cor quente e alfa radial baixo. Parece um candeeiro a iluminar sem gastar uma das 8 luzes.
- **Feixe de luz:** um cone aberto, `duplaFace`, transparente, com alfa a cair ao longo do comprimento e nas bordas (`abs(dot(normal, V))`).
- **Halo:** quad virado para a câmara com disco macio por cima de lâmpadas.
- **Janelas acesas e néones:** `emissivo`. Não iluminam nada à volta, mas o olho aceita.
- **Luz pintada:** acrescentar cor nos vértices do chão e das paredes perto de fontes fixas.

**Quando não usar.** Quando a luz tem de iluminar personagens que passam: aí precisas de uma luz verdadeira.

**Armadilhas.** Sem mistura aditiva, uma poça de luz sobre chão claro pode escurecer em vez de clarear: a cor emitida tem de ser mais clara do que o chão.

## 3.19 Pegadas e marcas

**O que é.** Três formas, conforme o caso.

**A. Reserva de decalques.** Um conjunto fixo de quads (por exemplo 64) reaproveitados em roda.

```js
const reserva = Array.from({ length: 64 }, () => {
  const o = render.criar(render.malha.plano(0.18, 0.3), matPegada, { sombra: false });
  o.visivel = false;
  return o;
});
let proximo = 0;
function marcar(x, y, z, angulo) {
  const o = reserva[proximo++ % reserva.length];
  o.visivel = true;
  o.pos(x, y + 0.015, z);
  o.rodar(0, angulo, 0);
}
```

Simples, uma chamada de desenho. As marcas não acompanham bem terreno irregular.

**B. Mapa de marcas.** Uma textura que cobre a área de jogo vista de cima. Pinta-se num `canvas` 2D e atualiza-se a textura; o material do chão lê-a. Segue qualquer relevo e aceita marcas ilimitadas. O motor não tem função para atualizar uma textura, mas o WebGL permite:

```js
const tela = document.createElement("canvas"); tela.width = tela.height = 512;
const tex = render.textura(tela, { filtro: "nearest", repetir: false });  // "nearest" evita mipmaps
function atualizarMarcas() {
  const gl = render.gl;
  gl.activeTexture(gl.TEXTURE0);            // nunca numa unidade onde estejam os mapas de sombra
  gl.bindTexture(gl.TEXTURE_2D, tex.t);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, tela);
}
```

Atualiza só quando há marcas novas, no máximo algumas vezes por segundo. Para filtragem suave, muda `TEXTURE_MIN_FILTER` e `TEXTURE_MAG_FILTER` para `LINEAR` depois de criar. [PROPOSTA NÃO TESTADA]

**C. Neve ou lama que afunda** (ideia da neve deformável de *Batman: Arkham Origins*): o mesmo mapa lido também na `vertice()` de um chão muito subdividido, baixando os vértices onde há marca. Declara `uniform highp sampler2D uMarcas;` e lê com `textureLod(uMarcas, uv, 0.0).r`.

**Quando usar cada um.** A para buracos de bala e pegadas esparsas; B para trilhos, tinta, queimaduras; C quando a deformação é parte do jogo ou do ambiente.

**Armadilhas.** Marcas sem limite enchem a memória. Decalques a menos de 1 cm da superfície tremem (z-fighting).

## 3.20 Interiores falsos

**O que é.** *Interior mapping* (Joost van Dongen, 2008): o shader calcula, atrás de um plano de janela, a interseção do raio de visão com as paredes de uma divisão imaginária. Vêem-se salas com profundidade sem um único triângulo.

**Quando usar.** Prédios vistos de fora, cidades.

**Quando não usar.** Salas onde o jogador entra.

**Como fazer.** Com `V` o sentido da câmara para o ponto e `p = fract(vMundo / tamanhoDaSala)`, calcula a distância até ao próximo plano em cada eixo, fica com a menor e pinta parede, chão ou teto conforme o eixo. Uma textura com várias salas dá variedade. **Custo:** algumas divisões por píxel. **Armadilhas:** direções paralelas a um plano (dividir por zero): soma um valor pequeno. [PROPOSTA NÃO TESTADA]

---

# Parte 4: luz, cor, pós-processamento e níveis de qualidade

## 4.1 O que dá mais aspeto por menos custo

Por ordem proposta: (1) paleta coerente; (2) um sol quente e uma ambiente fria; (3) sombra do sol; (4) névoa da cor do horizonte; (5) céu com gradiente; (6) sombra de contacto ou oclusão assada; (7) variação de cor por ruído no chão; (8) movimento no ambiente (vento, pó); (9) som; (10) pós-processamento.

Os pontos 1 a 9 funcionam hoje.

## 4.2 Oclusão assada nos vértices (funciona hoje)

**O que é.** Calcular uma vez, no carregamento ou no Blender, quanto céu vê cada vértice, e escurecer a cor dos cantos.

**Quando usar.** Cenário fixo. É a melhor relação entre aspeto e custo.

**Quando não usar.** Objetos que se mexem; malhas com poucos vértices (uma caixa tem 4 por face: a sombra fica em gradientes grandes e errados, é preciso subdividir).

**Como fazer.** No Blender, assar para os atributos de cor do vértice e exportar (o motor lê `COLOR_0`). Em código:

```js
function assarOclusao(geo, fisica, { raios = 24, alcance = 1.5, forca = 0.7, origem = [0, 0, 0] } = {}) {
  const n = geo.posicao.length / 3;
  geo.cor ??= new Float32Array(n * 4).fill(1);
  for (let i = 0; i < n; i++) {
    const nx = geo.normal[i * 3], ny = geo.normal[i * 3 + 1], nz = geo.normal[i * 3 + 2];
    const p = [geo.posicao[i * 3] + origem[0] + nx * 0.02,
               geo.posicao[i * 3 + 1] + origem[1] + ny * 0.02,
               geo.posicao[i * 3 + 2] + origem[2] + nz * 0.02];
    let tapados = 0;
    for (let r = 0; r < raios; r++) {
      const z = 1 - (2 * (r + 0.5)) / raios, a = r * 2.39996, q = Math.sqrt(1 - z * z);
      let dx = nx + q * Math.cos(a), dy = ny + z, dz = nz + q * Math.sin(a);   // hemisfério à volta da normal
      if (fisica.raio(p, [dx, dy, dz], alcance)) tapados++;
    }
    for (let k = 0; k < 3; k++) geo.cor[i * 4 + k] *= 1 - forca * (tapados / raios);
  }
}
```

Tem de correr antes do primeiro `render.criar` com essa geometria, porque é aí que vai para a placa gráfica. Os raios precisam de corpos já criados; é provável que seja preciso um passo de física antes de os consultar. **Custo:** vértices × raios, uma vez; em cenas grandes, repartir por fotogramas (5.5) ou gravar o resultado.

**Armadilha.** A cor do vértice multiplica também a luz direta, não só a ambiente. Mantém `forca` moderada.

## 4.3 Luz assada em sondas

**O que é.** Pontos no espaço onde se guarda, de antemão, a luz indireta que chega de cada lado. Os objetos que passam interpolam as sondas vizinhas. Uma forma compacta são os harmónicos esféricos (nove coeficientes chegam para luz difusa, Ramamoorthi e Hanrahan); uma mais simples é o «cubo de ambiente», seis cores, uma por direção.

**Quando usar.** Interiores e zonas com luz colorida ou contrastada.

**Quando não usar.** Exterior aberto, onde a ambiente céu e chão já resolve.

**Como fazer neste motor.** [PROPOSTA NÃO TESTADA] (a) Grelha de sondas, cada uma com 6 cores, guardada numa textura 2D (o motor só liga texturas 2D a materiais); (b) no shader, ler as 8 sondas à volta de `vMundo` e pesar as cores por `s.normal` ao quadrado; (c) calcular as sondas no Blender ou com o traçador de raios. A alternativa que funciona hoje é meter a luz indireta nas cores dos vértices do cenário e, para as personagens, mudar `render.ambiente` suavemente conforme a zona onde o jogador está.

**Armadilhas.** Sondas dentro de paredes vazam escuridão ou luz: marcá-las inválidas. Objetos grandes apanham uma só amostra se a consulta for por objeto.

## 4.4 HDR e tom ACES

**O que é.** Desenhar a cena em vírgula flutuante, sem cortar os valores acima de 1, e só no fim comprimir para o ecrã com uma curva de filme.

**Quando usar.** Qualidade alta.

**Quando não usar.** Qualidade baixa; estilos de cores lisas em que a curva altera a paleta.

**Como fazer.** [PROPOSTA NÃO TESTADA] no motor: alvo `RGBA16F` (exige `EXT_color_buffer_float`; verificar as amostras suportadas para MSAA e ter recuo para o caminho atual); tirar o `clamp` e a gama de `paraEcra` neste modo; passo final:

```glsl
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
// final: cor = pow(aces(corLinear * uExposicao), vec3(1.0 / 2.2));
```

É o ajuste de Krzysztof Narkowicz (domínio público ou MIT), o mesmo que o `raytracing.js` do motor já usa. O autor avisa que satura os brilhos e que, para se aproximar da curva ACES original, se multiplica a entrada por 0,6.

**Armadilhas.** A mistura de transparentes passa a ser em linear e o aspeto muda: rever alfas. Materiais com `fragmento` próprio (o céu de 3.6) que convertem a gama têm de saber em que modo estão.

## 4.5 Brilho (*bloom*)

**O que é.** As zonas muito claras sangram luz para os vizinhos.

**Como fazer.** [PROPOSTA NÃO TESTADA] Reduzir a imagem em cadeia (1/2, 1/4, 1/8, 1/16, 1/32), ampliar de volta somando, e juntar pouco (3 a 8 %) à imagem. A cadeia de reduções e ampliações é a abordagem apresentada por Jorge Jimenez para *Call of Duty: Advanced Warfare*; a versão simples usa filtros de 4 amostras. Precisa de vários passos, que o `render.efeito` atual não permite.

**Sem HDR**, um passo único com poucas amostras sobre as zonas claras dá um brilho modesto, com tendência a parecer desfocado.

**Armadilhas.** Exagero: se se nota como efeito, está forte demais.

## 4.6 Oclusão ambiente no ecrã (SSAO)

**O que é.** Escurecer os cantos comparando a profundidade de píxeis vizinhos (ver *Scalable Ambient Obscurance*, McGuire e colegas).

**Quando usar.** Qualidade alta em PC.

**Quando não usar.** Telemóvel; cenários que já têm oclusão assada.

**Como fazer.** [PROPOSTA NÃO TESTADA] O motor tem de resolver a profundidade para uma textura, calcular a oclusão a meia resolução com 8 a 16 amostras e desfocar respeitando as bordas. **Armadilhas:** halos à volta das personagens, ruído, escurecimento de zonas com sol direto.

## 4.7 Outros efeitos de ecrã que funcionam hoje

Um só `render.efeito` pode juntar vinheta, correção de cor, ligeiro contraste e saturação, e grão. Combina tudo num único shader; a compilação é uma e o custo é um passo.

```js
render.efeito = `vec4 efeito(vec2 uv){
  vec3 c = texture(uCena, uv).rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.12);                               // saturação
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);               // contraste
  c *= mix(vec3(0.95, 0.98, 1.06), vec3(1.05, 1.0, 0.94), l);  // sombras frias, luzes quentes
  c *= 1.0 - 0.35 * dot(uv - 0.5, uv - 0.5);
  return vec4(c, 1.0);
}`;
```

Ligar um efeito faz o motor desenhar para um alvo intermédio e copiar, o que custa memória e largura de banda em telemóvel. Em qualidade baixa, `render.efeito = null`.

## 4.8 Níveis de qualidade

O jogador escolhe; o jogo sugere. Valores iniciais propostos, todos por afinar. [PROPOSTA NÃO TESTADA]

| Opção | Baixa | Normal | Alta | Captura (ray trace) |
|---|---|---|---|---|
| Resolução (`maxDpr` × `escala`) | 1 × 0,75 | 1,25 × 1 | 1,5 a 2 × 1 | a pedida |
| Anti-serrilhado | não | sim | sim (4 amostras) | por acumulação |
| Sombra do sol | não (discos) | sim | sim | por raios |
| Luzes pontuais criadas | 2 | 4 | 8 | sem limite prático |
| Distâncias de LOD | × 0,6 | × 1 | × 1,5 | nível máximo |
| Partículas | × 0,35 | × 1 | × 1,5 | × 1,5 |
| Camadas de shader | 1 a 3 | 1 a 4 | todas | todas |
| Relva | nenhuma | metade | toda | toda |
| Pós-processamento | nenhum | cor e vinheta | HDR, ACES, brilho, oclusão | ACES, desfoque de profundidade |
| Luz indireta | ambiente | assada | sondas | calculada |

Os tamanhos dos mapas de sombra (1024 e 512) são constantes no motor: o jogo não os muda hoje.

```js
export const QUALIDADE = {
  baixa:  { dpr: 0.75, sombraSol: false, lod: 0.6, particulas: 0.35, camadas: 3, relva: 0,   efeito: false },
  normal: { dpr: 1.0,  sombraSol: true,  lod: 1.0, particulas: 1.0,  camadas: 4, relva: 0.5, efeito: true },
  alta:   { dpr: 1.0,  sombraSol: true,  lod: 1.5, particulas: 1.5,  camadas: 4, relva: 1,   efeito: true },
};
```

Usa `q.dpr` em `jogo.escala`, `q.sombraSol` em `render.sol.sombra`, `q.camadas` em `uCamadas`, `q.particulas` no número de quads ao criar, `q.lod` a multiplicar os `ate` ao criar os `render.lod`, `q.efeito` para ligar ou não o `render.efeito`. As opções que se aplicam na criação (partículas, LOD, relva) pedem recriar o nível: faz-lo atrás de um `ui.transicao`.

**Escolha automática.** Começa em «normal», mede 3 segundos depois do carregamento, e desce se a mediana do tempo por fotograma passar o alvo. Só sobe se houver folga grande e nunca mais de uma vez: oscilar entre níveis é pior do que ficar no mais baixo. Guarda a escolha com `criarGuardados`, e a escolha manual do jogador manda sempre.

**Regra de ouro:** o jogo tem de ser jogável e legível em «baixa». Nada que seja informação de jogo (um buraco, um inimigo, um perigo) pode depender de um efeito que se desliga.

## 4.9 Ray trace para capturas e vídeo

**O que existe.** `motor/extras/raytracing.js` faz *path tracing* progressivo num canvas próprio, com até 32 esferas, 16 caixas, um chão, ou uma função de distância. **Não desenha as malhas do jogo.**

**Caminho 1, barato e sem novo renderizador (recomendado primeiro).** [PROPOSTA NÃO TESTADA] Gravar fotograma a fotograma, sem depender do tempo real, a 2 ou 4 vezes a resolução e reduzir depois:

```js
jogo.parar();
jogo.canvas.width = 3840; jogo.canvas.height = 2160;
async function fotograma() {
  const dt = 1 / 60;
  jogo.input._passo(); jogo.atualizar?.(dt); jogo.fisica?._passo(dt); jogo.tempo += dt;
  jogo.fisica?._interpolar(1);
  jogo.render.comecar(jogo.tempo); jogo.desenhar?.(dt, 1); jogo.render.apresentar(dt);
  return new Promise((ok) => jogo.canvas.toBlob(ok, "image/png"));   // no mesmo instante do desenho
}
```

Usa funções internas (`_passo`, `_interpolar`) que podem mudar. Os PNG juntam-se com `ffmpeg`. O som não é capturado.

**Caminho 2, ray trace das malhas.** [PROPOSTA NÃO TESTADA] Construir uma árvore de volumes (BVH) em Rust, guardar triângulos e nós em texturas `RGBA32F`, percorrer com `texelFetch` no fragment shader, acumular amostras como o traçador atual, e desenhar em mosaicos para não bloquear a placa gráfica. Objetos animados obrigam a atualizar a árvore. É um projeto à parte.

**Regra:** o ray trace é para imagens e vídeo. Nunca é o modo de jogo.

---

# Parte 5: ecrãs de carregamento e carregamento progressivo

## 5.1 O princípio

O jogador aceita esperar se vê que alguma coisa acontece; não aceita um ecrã parado, nem um jogo que abre e logo encrava. Há três objetivos: mostrar algo cedo, ficar jogável cedo, e melhorar sem o jogador notar os solavancos.

## 5.2 O que o motor faz hoje

- Mostra «A carregar» (com animação em CSS, que continua mesmo com o JavaScript ocupado) até ao primeiro fotograma.
- `recursos.carregar` carrega **tudo em paralelo**, sem prioridades. Pode ser chamado várias vezes, o que permite fazer as prioridades no jogo.
- `render.material` compila o shader **no momento e de forma síncrona**, e envia a textura.
- A malha vai para a placa gráfica no primeiro `render.criar` que a usa.
- O programa de sombra, a variante com ossos e o efeito de ecrã só compilam no primeiro uso.

## 5.3 Fases propostas

| Fase | O que entra | O que o jogador vê |
|---|---|---|
| 0 | HTML, motor | logótipo e roda (já existe) |
| 1 | cores, céu, chão, malhas simples, sons de interface | menu com fundo vivo |
| 2 | o necessário para os primeiros 30 s: jogador, zona inicial, materiais principais | barra de progresso com texto do que se faz |
| 3 | jogável | o jogo, em versão simples ao longe |
| 4 (em segundo plano) | texturas finais, camadas extra, modelos detalhados, zonas seguintes, música | melhorias graduais |

```js
await recursos.carregar({ heroi: "recursos/heroi.glb", chao: "recursos/chao.png" }, (p) => barra(p * 0.6));
montarZonaInicial();
await aquecer();            // 5.4
jogo.iniciar();
recursos.carregar({ heroiDetalhe: "recursos/heroi_alto.glb", musica: "recursos/musica.ogg" })
  .then(() => fila.juntar(trocarPorDetalhe, 1));
```

## 5.4 Pré-compilar shaders

**O que é.** Fazer toda a compilação enquanto há um ecrã de carregamento à frente. É a causa mais frequente de solavancos na primeira vez que aparece um efeito. A Epic descreve o mesmo problema no Unreal Engine e a sua resposta é preparar antecipadamente tudo o que pode ser desenhado.

**Como fazer neste motor.**
1. Criar **todos** os materiais, de todos os efeitos e níveis de qualidade usados, no carregamento, **um por fotograma** para a barra avançar.
2. Criar uma cópia de cada combinação (malha com material; modelo com ossos; partículas; explosão) à frente da câmara.
3. Desenhar um ou dois fotogramas atrás do ecrã de carregamento. Alguns controladores só terminam a compilação no primeiro desenho, por isso criar não chega.
4. Esconder as cópias (`visivel = false`) e guardá-las como reserva.
5. Se houver `render.efeito`, defini-lo antes desses fotogramas.

```js
const proximoFotograma = () => new Promise(requestAnimationFrame);
async function aquecer(criadores, barra) {
  const feitos = [];
  for (let i = 0; i < criadores.length; i++) {
    feitos.push(criadores[i]());
    barra(i / criadores.length);
    await proximoFotograma();
  }
  return feitos;
}
```

**Melhoria no motor.** [PROPOSTA NÃO TESTADA] Usar `KHR_parallel_shader_compile`: lançar todas as compilações, depois todas as ligações, e só então consultar `COMPLETION_STATUS_KHR` sem bloquear. A recomendação da MDN é não consultar o estado de compilação, só o de ligação, e ler os registos apenas em caso de erro. O `gl.js` atual consulta logo após cada compilação, o que impede o paralelismo.

## 5.5 Dividir trabalho por fotogramas

**O que é.** Uma fila de tarefas pequenas com um orçamento em milissegundos por fotograma.

```js
function criarFila(orcamentoMs = 3) {
  const tarefas = [];
  return {
    juntar(fn, prioridade = 1) { tarefas.push({ fn, prioridade }); tarefas.sort((a, b) => b.prioridade - a.prioridade); },
    correr() {
      const fim = performance.now() + orcamentoMs;
      while (tarefas.length && performance.now() < fim) tarefas.shift().fn();
    },
    get porFazer() { return tarefas.length; },
  };
}
// jogo.desenhar = () => { fila.correr(); ... };
```

Uma tarefa não pode ser interrompida a meio: parte o trabalho grande em fatias (uma linha do terreno, um pedaço de relva, 200 vértices de oclusão). Os geradores (`function*` com `yield`) facilitam. Trabalho de cálculo pesado vai para Rust, que é mais rápido mas continua a bloquear a mesma linha de execução; um Web Worker resolveria, e não está suportado pelo motor. [PROPOSTA NÃO TESTADA]

## 5.6 Ordem de prioridade

1. O que o jogador vê já e o que responde ao toque.
2. O que está perto e pode ser tocado (colisões **antes** do aspeto: nunca mostrar um chão sem física).
3. Sons de ações imediatas.
4. O que está longe e visível.
5. Detalhe e camadas extra.
6. Zonas ainda não alcançadas.

## 5.7 Melhorar sem se notar

- O motor não troca a malha nem o material de um objeto. Cria o novo, esconde o antigo (`visivel = false`), no mesmo fotograma.
- Trocar longe, fora do ecrã, atrás de névoa ou durante um clarão.
- Camadas de shader entram com o uniform a subir em 0,5 a 1 s.
- Objetos novos «crescem» do chão em 0,3 s em vez de aparecerem. O Fortnite *Save the World* usa uma animação de entrada por shader para poder cortar mais perto.
- Não trocar nada no meio de um salto ou de um combate, se possível.

## 5.8 Texturas e modelos

- `createImageBitmap` já descodifica fora do fluxo principal; o envio para a placa gráfica e os mipmaps não. Envia poucas texturas por fotograma.
- Tamanhos: 256 ou 512 para quase tudo no estilo do projeto; 1024 só com razão; potências de dois.
- Memória: uma textura RGBA com mipmaps ocupa cerca de largura × altura × 4 × 1,33 bytes. Uma 2048×2048 são cerca de 22 MB.
- O motor não lê KTX2 nem glTF comprimido. Reduz o tamanho no Blender.
- Atlas: juntar várias imagens numa textura permite um só material para vários objetos, logo menos chamadas.

## 5.9 O ecrã de carregamento em si

Barra verdadeira (avança por trabalho feito, não por tempo), texto curto do que se prepara, uma dica de jogo, o estilo visual do jogo. Sem vídeos pesados a competir com o carregamento. Se demorar menos de 1 s, não mostres dicas: piscam e incomodam.

---

# Parte 6: orçamentos de desempenho

## 6.1 Tempo

| Alvo | Fotograma | Observação |
|---|---|---|
| PC 60 fps | 16,7 ms | alvo base |
| Telemóvel 60 fps | 16,7 ms | só jogos simples ou aparelhos bons |
| Telemóvel 30 fps estáveis | 33,3 ms | alvo seguro para cenas ricas |

Trabalha com 80 % do orçamento (13 ms a 60 fps): o resto é para o sistema, os picos e o aquecimento. Nos telemóveis, o aquecimento baixa a velocidade ao fim de minutos; um jogo que corre bem 30 segundos pode não correr bem aos 15 minutos. A Google documenta casos de jogos que baixam a qualidade em função da temperatura (ADPF); num jogo web não há acesso direto a essa informação, por isso mede em sessões longas.

## 6.2 Repartição proposta a 60 fps

[PROPOSTA NÃO TESTADA]

| Parte | PC | Telemóvel |
|---|---|---|
| Lógica do jogo (JavaScript) | 2 ms | 3 ms |
| Física | 2 ms | 3 ms |
| Envio do desenho (CPU) | 2 ms | 3 ms |
| Placa gráfica | 10 ms | 10 ms |
| Folga | o resto | o resto |

CPU e placa gráfica trabalham em paralelo, pelo que o fotograma é limitado pelo mais lento dos dois.

## 6.3 Contagens propostas

[PROPOSTA NÃO TESTADA]: são pontos de partida prudentes, não limites medidos. Não há medições em telemóveis reais neste projeto.

| Recurso | PC | Telemóvel |
|---|---|---|
| Chamadas de desenho (com sombras) | até 500 | até 150 |
| Triângulos por fotograma (com sombras) | até 1 500 000 | até 300 000 |
| Personagens com ossos animadas | até 80 | até 20 |
| Ossos por personagem | até 64 | até 40 |
| Corpos dinâmicos ativos | até 200 | até 60 |
| Luzes pontuais (além do sol) | 8 | 4 |
| Materiais diferentes visíveis | até 80 | até 30 |
| Memória de texturas | até 512 MB | até 128 MB |
| Camadas transparentes a cobrir o ecrã | até 4 | até 2 |

## 6.4 Píxeis

O custo que mais surpreende em telemóvel é o número de píxeis pintados. Um cálculo usado nas orientações da Arm: píxeis do ecrã × fotogramas por segundo × um fator de sobreposição (cerca de 2,5). Um canvas de 618 × 1372 (412 × 915 CSS com `maxDpr` 1,5) a 60 fps dá cerca de 127 milhões de fragmentos por segundo. Passar `dpr` para 1 corta isso para menos de metade.

Regras para telemóveis com placas que desenham por mosaicos: opacos sempre que possível; poucos `discard`; transparências pequenas; poucos passos de ecrã.

## 6.5 Triângulos por tipo de objeto

Propostas coerentes com o limite de malha do motor (cerca de 20 000 por malha para telemóvel, segundo o GUIA): personagem principal 3000 a 8000; inimigo 1000 a 3000; prop pequeno 50 a 300; árvore perto 500 a 1500, longe 50 a 150; edifício modular 200 a 1500. [PROPOSTA NÃO TESTADA]

---

# Parte 7: LOD, impostores e culling

## 7.1 LOD

**O que é.** Várias versões do mesmo objeto, escolhidas pela distância.

**Quando usar.** Muitas cópias a várias distâncias.

**Quando não usar.** Malhas já muito simples; cena pequena em que tudo está perto.

**Como fazer.** `render.lod` (GUIA, secção 7). Três níveis: 100 %, cerca de 40 %, cerca de 15 % dos triângulos. O último sem sombra. O motor tem 10 % de folga para não piscar na fronteira.

**Custo.** O motor calcula a distância de cada objeto com LOD em cada fotograma, no CPU: com dezenas de milhares, isso nota-se, e aí agrupa-se por pedaços (7.3). Cada nível é um lote, logo uma chamada a mais.

**Armadilhas.** A distância ignora a escala do objeto: faz LODs próprios para cópias gigantes. Silhuetas que mudam muito entre níveis fazem «saltos» visíveis: preserva o contorno e simplifica o interior. Não se aplica a modelos animados.

## 7.2 Impostores

**O que é.** Fotografias do objeto tiradas de várias direções, guardadas numa textura; ao longe mostra-se um quad com a fotografia certa. A versão «octaédrica», popularizada por Ryan Brucks, distribui as direções de forma a permitir misturar vistas vizinhas. O Fortnite usa impostores combinados com HLOD para as árvores e o fundo do mapa; a apresentação japonesa da Epic refere que só se assa o hemisfério superior, que os impostores não fazem sombra e que se desfazem vistos de perto.

**Quando usar.** Florestas e cenários ao longe, objetos com muitos triângulos.

**Quando não usar.** Perto; objetos que mudam ou se animam; quando o LOD de 50 triângulos já chega (frequente no estilo low-poly).

**Como fazer neste motor.** [PROPOSTA NÃO TESTADA] Versão simples: gerar 8 vistas com a ferramenta de sprites (`--direcoes 8`), criar um quad com `corte: 0.5`, virado para a câmara só em torno do eixo vertical na `vertice()`, escolhendo a coluna da textura pelo ângulo entre `iPos` e `uCamara`. A escolha da coluna faz-se alterando as UV na `vertice()`, o que hoje não é possível diretamente (a `vertice()` não escreve UV): tem de se fazer na `superficie()`, calculando o ângulo a partir de `vMundo`, ou o motor tem de o permitir. O impostor entra como último nível do `render.lod`.

**Armadilhas.** Luz já pintada na fotografia não muda com o sol (a ferramenta gera mapas de normais; o 3D lê-os desde 23/12/2026, com `normais` no material). Memória das texturas. Salto visível na troca.

## 7.3 Pedaços e fusão de malhas (o HLOD possível)

**O que é.** Juntar muitos objetos fixos de uma zona numa só malha. É o que o HLOD do Unreal faz para o que está longe: troca centenas de objetos por um substituto.

**Quando usar.** Cenário fixo com muitas peças diferentes (cidade modular, ruínas).

**Quando não usar.** Muitas cópias da mesma malha perto (a instanciação já resolve); objetos que se partem ou mexem.

**Como fazer.** No carregamento, transformar os vértices de cada peça para o mundo, concatenar `posicao`, `normal`, `uv`, `cor` e `indices`, calcular `limites` e criar **um** objeto. Uma grelha de pedaços de 16 a 32 m. Como o lote fica com uma só cópia e com `limites`, **o motor corta-o quando está fora de vista**, na cena e nas sombras. Para o fundo distante, uma segunda versão simplificada de cada pedaço, trocada à mão pela distância ao centro do pedaço.

**Custo.** Mais memória (a geometria repete-se); menos chamadas.

**Armadilhas.** Pedaços grandes demais nunca são cortados; pequenos demais são muitas chamadas. Um só material por pedaço pede atlas de texturas. Chamar `libertarMalha` ao mudar de nível.

## 7.4 Culling

- **Por campo de visão:** automático para lotes de uma cópia com `limites`. Modelos glTF não trazem `limites` na geometria: podes atribuí-los à mão em cópias únicas e grandes. Para lotes instanciados, controla `visivel` por zona.
- **Por distância:** `render.lod` com o último `ate` finito, ou `visivel = false` à mão. Esconde o corte com névoa: `nevoa.longe` ligeiramente antes da distância de corte, e `camara.longe` logo a seguir. A névoa é a técnica de otimização mais antiga e continua a valer.
- **Por salas e portais:** em interiores, o desenho do nível é o culling. Corredores em cotovelo, portas, e `visivel = false` nas salas não adjacentes. O Unity tem um sistema assado para isto; aqui faz-se à mão com uma lista de vizinhanças.
- **Cadência:** não é preciso decidir a visibilidade em cada fotograma. Um quinto das zonas por fotograma chega.
- **Não visível também na lógica:** inimigos longe pensam 2 vezes por segundo, não 60; partículas longe não se emitem; sons longe não tocam.

---

# Parte 8: como medir

## 8.1 O que o motor dá

`window.__motor.estatisticas`: `fps`, `msCpu`, `msFisica`, `passos`, `erros`, `msArranque`. `window.__motor.render.estatisticas`: `chamadas`, `triangulos` (incluem os passos de sombra), `instancias`, `cortados`. `msCpu` é uma média móvel do tempo de JavaScript e não diz quanto a placa gráfica demorou.

## 8.2 Método

1. Definir uma cena de pior caso, repetível (mesma semente, mesma câmara).
2. Medir no aparelho mais fraco que se quer suportar, não só no PC de desenvolvimento. O emulador Android usa a placa do PC e não representa um telemóvel.
3. Mudar **uma** coisa de cada vez.
4. Registar antes e depois.

## 8.3 Descobrir o que está a limitar

| Experiência | Se melhorar muito, o limite é |
|---|---|
| `jogo.escala = 0.5` | píxeis (preenchimento, shaders de fragmento, transparências) |
| sombras desligadas | passos de sombra |
| metade dos objetos, mesma resolução | chamadas, vértices ou CPU |
| `msCpu` alto e constante | JavaScript |
| `msFisica` alto | corpos, contactos, raios |
| picos isolados | compilação, envio de recursos, limpeza de memória |

O fps está preso à frequência do ecrã: 60 fps não diz se sobra muito ou nada. O benchmark do projeto mede o tempo até a placa gráfica acabar; o mesmo método serve para medições finas. A extensão de cronómetro da placa gráfica (`EXT_disjoint_timer_query_webgl2`) parece não estar disponível no Chrome para Android; não se confirmou a situação atual.

## 8.4 Apanhar solavancos

A média esconde os engasgos. Guarda os piores:

```js
let antes = performance.now(); const picos = [];
(function medir(agora) {
  if (agora - antes > 33) picos.push({ t: Math.round(agora), ms: Math.round(agora - antes), chamadas: __motor.render.estatisticas.chamadas });
  antes = agora; requestAnimationFrame(medir);
})(antes);
```

A Epic usou no Fortnite um registo de engasgos ligado nos testes internos para descobrir carregamentos síncronos. O equivalente aqui é este registo mais o separador de desempenho das ferramentas do browser.

## 8.5 Pôr no ecrã

Um painel escondido (tecla ou gesto) com fps, pior fotograma dos últimos 5 s, chamadas, triângulos, objetos e corpos. Sem isto, otimiza-se às cegas.

---

# Parte 9: o que faz um jogo parecer «bugado»

## 9.1 Sombras que tremem

**Causa.** O mapa de sombra muda de sítio em frações de texel quando a câmara anda, roda ou o sol se move.
**O que o motor já faz.** Prende o centro à grelha de texels (a técnica descrita pela Microsoft).
**O que ainda pode tremer.** Mudar `sol.area` durante o jogo; rodar o sol continuamente (ciclo de dia); `sol.centro` atribuído a algo que salta.
**Como evitar.** `area` constante por nível; sol parado, ou mover em passos pequenos e raros; `area` o mais pequena que a jogabilidade permita (30 m dá texels de 3 cm; 120 m dá 12 cm e sombras em escada).

## 9.2 Riscas e manchas de auto-sombra, sombras soltas

**Causa.** Precisão do mapa: pouco desvio dá riscas (*acne*); muito desvio separa a sombra do pé do objeto (*peter panning*).
**O motor** usa um desvio fixo, um desvio pela normal proporcional ao texel e `polygonOffset`.
**Como evitar.** Paredes e chão com espessura (nunca planos isolados a fazer sombra); não usar `area` enorme; juntar sombra de contacto. O volume de profundidade do sol está ligado a `area` (objetos muito altos ou longe do centro podem deixar de fazer sombra). Além de `area`, tudo fica iluminado: esconde essa fronteira com névoa.

## 9.3 Z-fighting (superfícies a piscar)

**Causa.** Duas superfícies quase à mesma profundidade. A precisão concentra-se junto do plano próximo da câmara (artigo de Nathan Reed). Com profundidade de 24 bits e `perto` = 0,1, o passo de precisão a 100 m anda pela ordem dos 6 mm e a 200 m pelos 2,4 cm.
**Como evitar.** `camara.perto` o maior possível (0,3 em terceira pessoa); `camara.longe` o menor possível; decalques, águas rasas e marcas a 1 a 2 cm da superfície; nunca duas faces coincidentes na modelação (apagar faces internas de peças modulares); não sobrepor chão de duas peças.

## 9.4 Tremor de movimento (*jitter*)

**Causa.** A lógica corre a 60 Hz e o ecrã a 90, 120 ou 144 Hz (ou irregular). O que é movido à mão anda aos solavancos; câmara e personagem lidas em momentos diferentes tremem uma em relação à outra.
**Como evitar.** Guardar o estado anterior e o atual e desenhar a mistura com `alfa` (é o esquema de Glenn Fiedler, que o motor aplica aos corpos de física):

```js
let antes = 0, x = 0;
jogo.atualizar = (dt) => { antes = x; x += 3 * dt; };
jogo.desenhar = (dt, alfa) => { obj.pos(antes + (x - antes) * alfa, 1, 0); };
```

A câmara segue a posição **desenhada** (`corpo.x`), nunca `corpo.estado()`, e é atualizada em `desenhar`. A suavização da câmara usa `1 - Math.exp(-8 * dt)`, não um fator fixo por fotograma. Ao teletransportar, repor também o estado anterior.

## 9.5 Saltos e movimento diferentes com poucos fps

**Causa.** Física ligada ao fotograma.
**Como evitar.** Toda a lógica em `atualizar` (o motor já fixa o passo); `input.premido` só em `atualizar`; nada de temporizadores com `setTimeout` para regras de jogo (usar `criarAgenda`); `heroi.mover` uma vez por passo.
**Para o salto ser agradável** (independente de fps): tempo de tolerância depois de sair da borda (cerca de 0,1 s), memória do botão antes de aterrar (cerca de 0,1 s), e gravidade maior na descida do que na subida.
**Abaixo de 12 fps** o motor abranda o jogo, o que é preferível a atravessar o chão.

## 9.6 Objetos que atravessam paredes

**Causa.** Num passo de 1/60 s, o objeto passa de um lado ao outro sem nunca se sobrepor. Regra prática: se `velocidade / 60` for maior que a espessura somada do obstáculo e do objeto, há risco. A 30 m/s são 50 cm por passo.
**Como evitar.** `ccd: true` em projéteis e peças rápidas; para balas, um `fisica.raio` por passo entre a posição anterior e a nova, em vez de um corpo; paredes e chão com pelo menos 20 a 50 cm; limitar a velocidade máxima de queda; personagens sempre com `mover()` (cinemático), nunca com `teleportar` para andar; não criar corpos sobrepostos. A documentação do Rapier avisa que o CCD custa mais e que dois corpos rápidos podem ainda atravessar-se. Não se confirmou a versão do Rapier usada pelo motor nem o varrimento automático que as versões recentes descrevem.
**Colisão diferente do visual:** usa formas simples ligeiramente justas; confirma que a escala do modelo e a do corpo batem certo.

## 9.7 Objetos que aparecem de repente (*popping*)

LOD com troca visível, luzes que saem do grupo das 8, sombras que terminam a meio, objetos criados à vista. Remédios: névoa antes do corte; distâncias folgadas; nunca criar mais de 8 luzes visíveis na mesma zona (ou gerir tu quais existem, desvanecendo a intensidade); entradas com crescimento.

## 9.8 Transparências na ordem errada

Criar os materiais transparentes de trás para a frente no sentido habitual da cena (água, depois cascata, depois névoa, depois vidro). Evitar transparentes grandes sobrepostos. Preferir `corte` (recorte) quando o alfa é só ligado ou desligado.

## 9.9 Cintilação e serrilhado ao longe

Geometria fina (vedações, fios) e padrões de alta frequência. Remédios: mipmaps (ligados por omissão com filtro linear); engrossar ou retirar detalhe fino ao longe; reduzir o ruído procedural com a distância.

## 9.10 Ecrã preto, faces invisíveis, pontos negros

- Faces invisíveis: normais ou sentido dos triângulos invertidos no Blender; escala negativa.
- Pontos negros ou brancos: `NaN` no shader, por `normalize` de vetor nulo, `pow` de base negativa, divisão por zero.
- `smoothstep` com os limites trocados (primeiro maior que o segundo) tem resultado indefinido em GLSL: escreve `1.0 - smoothstep(a, b, x)`.
- Ao voltar à aplicação no Android pode perder-se o contexto WebGL e o motor não o recupera: melhoria proposta em 11.

## 9.11 Fugas de memória

Materiais criados em cada nível ou em cada disparo; malhas geradas sem `libertarMalha`; corpos esquecidos; ouvintes de eventos acumulados. Teste: mudar de nível 20 vezes e confirmar que o desempenho e a memória não pioram.

## 9.12 Sensação de jogo «partido» sem erro nenhum

Ações sem resposta imediata (som, partícula, pequeno movimento); câmara dentro das paredes (raio da personagem para a câmara e encurtar); personagem presa em degraus; pés a flutuar ou enterrados; animação que não acompanha a velocidade (usar `misturar` e ajustar `velocidade`); interface que não cabe no ecrã; botões de toque pequenos.

---

# Parte 10: regras obrigatórias para uma IA que cria um jogo com este motor

## Antes de programar
1. Perguntar o que o GUIA manda perguntar (aparelho, orientação, estilo, referência), se ainda não foi dito.
2. Declarar o aparelho mais fraco a suportar e o alvo de fps.
3. Listar os efeitos necessários e, para cada um, o degrau da escada de 0.2 que vai ser usado.
4. Manter a consistência com o projeto: personagem humana de referência com 1,77 m, 1 unidade = 1 m, texturas de 256 ou 512 com o filtro escolhido para o estilo, paleta única.

## Aspeto
5. Construir por camadas (0.3) e olhar para o resultado depois de cada uma.
6. Nunca simular fluidos, gases ou tecido. Usar os truques da Parte 3.
7. Silhueta e movimento antes de textura e efeitos.
8. Dar som e resposta a cada ação do jogador.
9. Não ligar um efeito só porque existe.

## Desempenho
10. Criar cada malha, material e textura **uma vez** e reutilizar. Nunca criar materiais dentro de `atualizar` ou `desenhar`.
11. Para variar a cor usar `obj.cor`, não um material novo.
12. Usar reservas (*pools*) para projéteis, efeitos, marcas, inimigos.
13. Não alocar objetos, arrays ou strings em cada fotograma no código que corre muito.
14. Usar `render.lod` onde há muitas cópias; pedaços com `limites` para cenário fixo.
15. `sombra: false` em água, partículas, relva, céu, decalques e objetos minúsculos.
16. Partículas decorativas na placa gráfica (2.2), não no CPU.
17. Menos de 8 luzes por zona; o resto são luzes falsas.
18. Trabalho pesado no carregamento ou repartido pela fila, nunca num único fotograma de jogo.
19. Pré-compilar e aquecer todos os materiais antes de mostrar o jogo.

## Robustez
20. Toda a regra em `atualizar`, com `dt`; desenho em `desenhar`; interpolar o que se move à mão.
21. `ccd` ou raios para o que é rápido; paredes com espessura.
22. Nada de faces coincidentes; `perto` e `longe` da câmara justos.
23. Nunca editar `motor/` dentro de um jogo.
24. Materiais antes dos objetos; transparentes pela ordem em que devem ser desenhados.
25. Uniforms: apenas `float` ou arrays de 1, 2, 3, 4, 9 ou 16 valores; cores em linear; texturas de dados têm de compensar o sRGB.

## Qualidade e verificação
26. Oferecer qualidade baixa, normal e alta, com a informação de jogo visível em todas.
27. Testar com `appbuilder_verificar`; confirmar zero erros na consola.
28. Ver o jogo (captura de ecrã), não só os números.
29. Registar chamadas, triângulos e fps da pior cena.
30. Dizer o que foi testado, o que não foi e em que aparelho. Nunca chamar «medido» a um número estimado.

---

# Parte 11: melhorias propostas ao motor

Todas são [PROPOSTA NÃO TESTADA]. A ordem reflete o ganho esperado face ao esforço.

1. **Mistura aditiva** no material (`mistura: "aditiva"`): fogo, faíscas, feixes e luzes falsas.
2. **Texturas de dados** (`render.textura(img, { dados: true })`, formato `RGBA8`): mapas de fluxo, máscaras.
3. **Atualizar uma textura** (`render.atualizarTextura`): mapas de marcas.
4. **Aquecimento:** `render.preparar()` que compila tudo, com `KHR_parallel_shader_compile`.
5. **Culling por lote ou por cópia** com limites calculados automaticamente para qualquer geometria.
6. **Ordenar transparentes** por distância.
7. **Uniforms no efeito de ecrã** e acesso à profundidade.
8. **Alvo HDR**, ACES, brilho em cadeia e oclusão ambiente, só nas qualidades que os usam.
9. **Profundidade da cena nos materiais** (cópia antes dos transparentes): partículas suaves, espuma de contacto, refração.
10. **Ritmo de animação** por modelo (atualizar pose a cada N fotogramas, separado da posição).
11. **Recuperação de contexto WebGL** perdido.
12. **Tamanho dos mapas de sombra** configurável por qualidade.
13. **Libertar materiais e texturas.**
14. **`invalidateFramebuffer`** nos anexos que não voltam a ser lidos (recomendação da MDN para telemóveis).
15. **Ray trace de malhas** para capturas.

---

# Parte 12: fontes

Todo o texto acima foi escrito por palavras próprias.

## Fontes cujo conteúdo foi obtido e lido (através de um resumidor automático de páginas)

- MDN, boas práticas de WebGL: https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
- NVIDIA, GPU Gems, capítulo 1, simulação de água por modelos físicos: https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models
- NVIDIA, GPU Gems, capítulo 7, relva: https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-7-rendering-countless-blades-waving-grass
- Cyanilux, análise de um shader de cascata: https://www.cyanilux.com/tutorials/waterfall-shader-breakdown/
- Microsoft, melhorar mapas de sombra: https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps
- Glenn Fiedler, passo de tempo fixo: https://gafferongames.com/post/fix_your_timestep/
- Rapier, deteção contínua de colisões: https://rapier.rs/docs/user_guides/javascript/rigid_body_ccd/
- Krzysztof Narkowicz, curva ACES: https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/
- Apresentação sobre escalar o desempenho no Unreal (Fortnite): https://www.slideshare.net/slideshow/forts-and-fights-scaling-performance-on-unreal-engine-97097044/97097044
- Epic Games Japan, técnicas do Fortnite (HLOD, impostores, sombras): https://www.docswell.com/s/EpicGamesJapan/5NL2DZ-fortnite-97791917

## Fontes localizadas por pesquisa (só título ou excerto; o texto integral não foi lido)

- Alex Vlachos, Valve, fluxo de água, SIGGRAPH 2010 (o PDF foi descarregado mas não foi possível extrair o texto): https://www.advances.realtimerendering.com/s2010/Vlachos-Waterflow(SIGGRAPH%202010%20Advanced%20RealTime%20Rendering%20Course).pdf
- Epic, «Optimizing UE4 for Fortnite: Battle Royale», GDC 2018: https://dev.epicgames.com/community/learning/talks-and-demos/mdj/optimizing-ue4-for-fortnite-battle-royale-gdc-2018-unreal-engine
- Epic, engasgos de compilação de shaders (a página recusou o pedido): https://www.unrealengine.com/en-US/tech-blog/game-engines-and-shader-stuttering-unreal-engines-solution-to-the-problem
- Epic, HLOD em World Partition: https://dev.epicgames.com/documentation/unreal-engine/world-partition-hierarchical-level-of-detail-in-unreal-engine
- Epic, volumes de distância de corte: https://dev.epicgames.com/documentation/unreal-engine/cull-distance-volumes-in-unreal-engine
- Khronos, KHR_parallel_shader_compile: https://registry.khronos.org/webgl/extensions/KHR_parallel_shader_compile/
- Arm, boas práticas para GPU: https://documentation-service.arm.com/static/67a62b17091bfc3e0a947695
- Google, ADPF em jogos Android: https://developer.android.com/stories/games/netmarble-got-adpf
- Ryan Brucks, impostores octaédricos (página de etiqueta): https://shaderbits.com/blog/tag/foliage
- GPU Gems 3, vegetação de Crysis: https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch16.html
- GPU Gems 3, multidões animadas: https://developer.nvidia.com/gpugems/GPUGems3/gpugems3_ch02.html
- Veer Sharma, GDC 2021, shaders para efeitos estilizados: https://media.gdcvault.com/GDC+2021/Veer_Submission_GDC_2021_PPT.pdf
- Inigo Quilez, distorção de domínio: https://iquilezles.org/articles/warp
- Inigo Quilez, nuvens: https://iquilezles.org/articles/dynclouds
- Sébastien Lagarde, chuva e superfícies molhadas (através do resumo da fxguide): https://www.fxguide.com/?p=43362
- Colin Barré-Brisebois, neve deformável: https://www.slideshare.net/colinbb/gdc2014-deformable-snow-rendering-in-batman-arkham-origins
- Klemen Lozar, mistura de fotogramas com vetores de movimento (referido em): https://80.lv/articles/vfx-of-star-citizen-working-on-explosions/
- Joost van Dongen, interior mapping: https://joostdevblog.blogspot.com/2018/09/interior-mapping-real-rooms-without.html
- Jorge Jimenez, pós-processamento em Call of Duty: https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/
- McGuire, Mara e Luebke, Scalable Ambient Obscurance: https://research.nvidia.com/publication/2012-06_scalable-ambient-obscurance
- Ramamoorthi e Hanrahan, iluminação difusa por harmónicos esféricos: https://cseweb.ucsd.edu/~ravir/papers/envmap/
- Eric Lengyel, projeção oblíqua: https://terathon.com/lengyel/Lengyel-Oblique.pdf
- Nathan Reed, precisão de profundidade: https://www.reedbeta.com/blog/depth-precision-visualized/
- NVIDIA, partículas suaves: https://developer.download.nvidia.com/whitepapers/2007/SDK10/SoftParticles_hi.pdf
- Unity, occlusion culling: https://docs.unity3d.com/Manual/occlusion-culling-window.html

## Documentos do próprio projeto

- `docs/GUIA.md`, `motor/r3d/`, `motor/core/`, `motor/gl/gl.js`, `motor/extras/`, `benchmark/RESULTADOS.md`.

## O que não foi possível confirmar

- Como o Fortnite faz especificamente água, cascatas, relva ou vento: não se encontrou fonte. As técnicas desses capítulos vêm de outras fontes e da prática comum, não do Fortnite.
- O texto integral das palestras do Fortnite da GDC 2018.
- Valores de orçamento para telemóveis (chamadas de desenho, triângulos) publicados por uma fonte: não se encontraram; os da Parte 6 são propostas.
- Tempos das camadas de uma explosão: propostas.
- Comportamento de qualquer código deste documento: não foi executado.

---

## Adenda de 23/12/2026: o que passou a existir no motor depois de escrito este documento

As partes anteriores descrevem o motor tal como estava antes desta data. Onde houver diferença, vale esta adenda e a secção 21 do [GUIA.md](GUIA.md).

- **Níveis de qualidade** (`render.qualidade`): baixa, normal, alta, raytrace e auto, com escolha no menu de definições.
- **HDR, ACES, GGX, sombras suaves, oclusão ambiente, brilho e reflexos de ecrã** nos níveis alta e raytrace.
- **Sondas de luz** assadas pelo Light Render (`render.carregarSondas`).
- **Carregamento progressivo** (`criarProgressivo`).
- **Cascata e água** por camadas de shader (`criarCascata`, `materialAgua`).
- **Exportação da cena** para o Light Render (`criarGravador`), que foi refeito em Rust.

Lições medidas ao construir isto, para não repetir:

1. A oclusão ambiente a meia resolução tem de ler a profundidade no centro de um píxel inteiro, sempre o mesmo. Caso contrário aparecem riscas no chão.
2. Sombras com mais amostras pedem mais afastamento da superfície, ou aparecem faixas.
3. A luz do jogo costuma estar dentro da esfera que a representa. No ray tracing, o que brilha não pode fazer sombra.
4. No painel de pré-visualização do Claude o primeiro fotograma só é desenhado quando se tira uma captura. Os tempos de arranque medidos aí não valem. Mede na app compilada (`appbuilder_verificar`).
5. As cores curtas como `#888` eram lidas como azul escuro. Corrigido em `motor/core/mat.js`.

---

## Segunda adenda de 23/12/2026: mapas de normais, arranque em paralelo e lições da Floresta Encantada

O que passou a existir no motor (tudo opcional; os jogos que não o usam ficam iguais):

- **Mapas de normais e de rugosidade** nos materiais (`normais`, `forcaNormais`, `rugosidade`) e nos modelos (`mapas: true`).
- **Texturas de dados e anisotropia** (`render.textura(img, { dados: true, anisotropia: 8 })`).
- **Compilação de shaders em paralelo** (`render.compilarEmParalelo` e `await render.pronto()`).

O exemplo pequeno é `exemplos/relevo-3d`. Lições medidas ao fazer a «Floresta Encantada» (cachoeira, mata com LOD, fada, dia e noite; não vem no kit):

1. O arranque na app de Windows passou de 10,3 s para 4,4 s só com a compilação em paralelo. O JavaScript gastava 1,5 s; o resto era o primeiro fotograma, a compilar shaders um a um.
2. Texturas com fendas pintadas (musgo com sulcos escuros) repetem-se à vista. Tira as fendas da textura e deixa o relevo ao mapa de normais.
3. Rocha sem UV: projeta a textura em três planos na `superficie()`, com cor e normais.
4. Água que corre: guarda a direção da corrente na cor dos vértices e mistura duas fases do padrão. Assim o padrão nunca estica.
5. Cachoeira: a coordenada vertical cresce com o tempo de queda, não com a altura. A água acelera sozinha.
6. Se o jogador pode voar, desenha o que está por cima e por trás da falésia. Uma borda vazia estraga a cena toda.
7. Ao longe, um arbusto de 400 triângulos em ponto grande chega para fazer uma serra com árvores.
8. Andar: calcula a velocidade do pé no chão em cada clip e acerta por ela a velocidade da animação. Os pés deixam de patinar.
9. Voo: usa `misturar` com pesos pela velocidade (pairar, voar, disparar, subir, descer). A troca seca de clips parece um boneco.
10. Mede a placa com ela livre. Outro programa a usá-la muda os fotogramas por segundo por completo.

## Terceira adenda de 23/12/2026: voo sem tremor, detalhe de perto e um mundo debaixo de água (Floresta Encantada 0.3.0)

**Tremor de uma personagem movida à mão**
- Sintoma: ao voar ou descer, a personagem salta um pouco para cima e para baixo. Causa: `atualizar` corre a 60 Hz e o ecrã a outro ritmo; a câmara e a personagem não avançam ao mesmo tempo.
- Medido num ecrã simulado de 144 Hz: 15 píxeis de tremor a descer. Com interpolação ficou em 0,001 píxeis.
- Receita: guarda a posição do passo anterior no início de `atualizar`. Em `desenhar(dt, alfa)` faz `vista = antes + (agora - antes) * alfa`. Desenha a personagem **e** a câmara só com `vista`. Interpola também os ângulos.
- Uma câmara que recua ao bater numa parede não pode andar em degraus. Procura primeiro o embate em passos e depois afina o ponto por bissecção.

**Detalhe de perto**
- Mede a distância até à caixa do objeto (`render.lodPelaCaixa`). Numa árvore de 12 m a origem está na raiz.
- As folhas de perto fazem-se no arranque a partir das folhas simples: contorno, dobra ao meio e nervuras no shader. Não pesam no que se descarrega.
- Não estiques uma malha para fazer comprimentos diferentes. Uma hera de 1 m esticada para 6 m fica com folhas compridas. Faz três comprimentos.
- Prende as plantas penduradas à rocha verdadeira. A malha da parede tem relevo: lê a distância da própria malha, não da fórmula de base.
- As nervuras devem desvanecer com `fwidth` quando ficam mais finas do que um píxel. Sem isso cintilam.
- Uma folha colada à câmara tapa a personagem. Desfaz-se em pontos no shader com `discard`, conforme a distância à câmara.
- Uma textura com direção (musgo de um tronco) fica em riscos numa parede. Mistura-a com cópias rodadas de 90 graus antes de a usar.

**Dois mundos num só jogo**
- Marca cada material com o mundo a que pertence e troca com `material.visivel`. O mundo escondido não custa nada.
- Troca de mundo quando a **câmara** passa a superfície, não quando passa a personagem.

**Debaixo de água**
- A água tira o vermelho. Se a luz for toda azul, os corais vermelhos ficam pretos. Junta uma luz fraca quase neutra.
- O mapa de sombras não cobre tudo, e fora dele conta como iluminado. Numa gruta isso faz manchas claras no teto. Corta a luz dos raios fora da gruta.
- Se uma mancha de luz muda ao rodar a câmara, vem de um efeito somado ao longo do olhar (raios de luz), não da luz na superfície. O remédio foi pôr às escuras a rocha por cima do teto: um teto que só faz sombra, deslocado 24 m na direção do sol.

- Raios de luz em folhas presas à câmara: lê o padrão dos fios em toda a espessura de cada folha, em 4 pontos. Com uma só leitura, o padrão anda com a câmara e «roda» por cima da rocha quando se avança. Medido: 0,87 de variação por ponto, contra 0,55 depois (0,57 sem raios nenhuns).
- Os raios só somam luz. Um véu que tapa a rocha clareia e escurece o teto conforme se anda.
- A força dos raios não depende de para onde se olha. Um termo como `pow(dot(olhar, sol), 3)` faz a imagem respirar ao virar.
- Não faças ondular o ecrã todo debaixo de água. Num ecrã grande enjoa.
- Teto e paredes de gruta sem reflexo (`s.brilho = -1.0`).

**Trocas de detalhe e sombras que o jogador não nota**
- Sintoma 1: ao subir, as árvores perdem a sombra. Causa: o mapa do sol cobria 66 m e só 54 das 236 árvores à vista cabiam lá. Remédio: `render.sol.longe`.
- Sintoma 2: ao andar, as plantas mudam de forma à vista. Remédio: `render.lodSuave = 0.5`. Medido em blocos de imagem de 0 a 255: a pior troca passou de 56,7 para 4,2.
- Sintoma 3: a sombra muda quando a câmara roda. Causa: o nível da sombra seguia a câmara. Remédio: a sombra tem nível próprio.
- Com 15 267 plantas, rever todas em cada fotograma custava 5,9 ms de processador. Uma lista compacta (centro e raio seguidos na memória) e a revisão por turnos do que está fora da vista baixaram para cerca de 3 a 4 ms, e a escolha de níveis para 1,3 ms.
- Não escrevas `gl_FragDepth` num efeito que cobre o ecrã todo. A placa deixa de saltar o que está escondido. Aqui os raios da floresta passaram de 3,5–8 ms para 1,2 ms só por separar o material do mar do da floresta.
- Mede a placa com `EXT_disjoint_timer_query_webgl2` e alterna as variantes a medir em fotogramas seguidos. O relógio do processador mistura o jogo com o resto do PC.

**Testar no browser**
- `py -m http.server` só aceita 5 ligações em fila. Um jogo com 65 módulos pode ficar a preto. Usa um servidor com fila maior.
- Põe `onerror` no `<script type="module">` do jogo: se um ficheiro falhar, tenta de novo ou avisa.

**Transformação de uma personagem**
- Um corpo e duas roupas no mesmo ficheiro, com um uniform de 0 a 1 que dissolve uma e faz crescer a outra.
- A cena completa (2,75 s, câmara à volta) só acontece da primeira vez. Depois é curta e não tira o controlo ao jogador.

**Teclas num jogo de browser**
- Não uses Ctrl com WASD: Ctrl+W fecha a página e nenhum código o impede.
