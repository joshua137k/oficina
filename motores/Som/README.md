# Acoustic Engine — Ray Tracing Acústico & Áudio Binaural 3D

Motor de áudio que simula propagação sonora num espaço 3D (eco, reverberação,
absorção por material) e binauraliza o resultado via HRTF para reproduzir a
posição espacial do som em auscultadores estéreo normais.

## Estado atual

✅ **Fase 0 — Fundamentos**: matemática (Vec3, Ray), leitura/escrita WAV própria.
✅ **Fase 1 — Geometria & Ray Tracing Acústico**: interseção raio-triângulo
(Möller–Trumbore), cena com materiais por banda de frequência, disparo de raios
distribuídos por espiral de Fibonacci, deteção de chegada a uma esfera recetora
virtual, echogram (tempo, energia por banda, direção de chegada, nº de bounces).
✅ **Fase 2 — Reverberação tardia (cauda difusa)**: análise do decaimento real
do echogram por banda (binning temporal + regressão log-linear para RT60
medido), fórmula de Sabine geométrica genérica (área/absorção/volume calculados
a partir da malha e materiais reais, não só para shoebox), deteção do "tempo de
transição" onde a amostragem de Monte Carlo deixa de ser fiável, síntese da
cauda como ruído colorido por banda (biquad bandpass) com envelope exponencial,
e combinação early+cauda com crossfade calibrado por medição direta de RMS
(evita saltos de nível audíveis na transição).
✅ **Visualizador 3D (adiantamento da Fase 5)**: janela em tempo real (raylib)
que mostra a sala, a fonte, o ouvinte, e os raios de som a viajar e a ressaltar
nas paredes em câmara lenta — ver secção abaixo.
✅ **Fase 3 — HRTF e binauralização**: dataset MIT KEMAR compact (368 medições,
368 posições, bundled em `assets/hrtf/`), interpolação bilinear azimute/elevação
com simetria esquerda/direita, e um `Binauralizer` que convolve cada evento do
echogram com o HRTF da sua direção de chegada (early) e sintetiza a cauda como
ruído decorrelacionado L/R (tail) - resultado: uma IR estéreo real, testada e
fisicamente validada (som à esquerda do ouvinte -> canal esquerdo domina).
✅ **Fase 4 — Convolução particionada em tempo real (FFT)**: FFT radix-2
própria (Cooley-Tukey), `PartitionedConvolver` (overlap-add uniforme, streaming
por blocos), validada bit-a-bit contra convolução direta (diferença ~0), e uma
demo audível de ponta a ponta: um "clap" sintético convolvido com a IR binaural
da Fase 3, exportado já espacializado.
✅ **Fase 5 — Fonte em movimento + orientação da cabeça** (som direto; a
reverberação da sala continua estática - ver notas abaixo): `HeadOrientation`
(yaw/pitch, rotação mundo->cabeça) e `DynamicRenderer` (recalcula o HRTF a
~20Hz com crossfade de Hann/overlap-add entre segmentos, em vez de a cada
amostra). Validado: fonte em órbita com cabeça fixa produz ±14dB de diferença
L/R ao longo do tempo (o som "roda"); com head-tracking perfeito, a diferença
L/R fica em 0dB em todos os instantes (o som mantém-se sempre "à frente").
✅ **Fase 6 — Doppler, oclusão/difração (aproximada), near-field HRTF**:
resample linear do sinal seco por segmento (Doppler), deteção de bloqueio de
linha de vista + atenuação/lowpass (oclusão), reforço paramétrico de ILD para
fontes muito próximas (near-field). Validado: tom de 300Hz sobe para ~380Hz a
aproximar-se e desce para ~260Hz a afastar-se (com Doppler desligado, fica
estável nos 300Hz nos dois casos).

Roteiro original (Fases 0-6) completo. Ideias de continuação nas notas de
cada fase e no fim deste documento.

✅ **Extras pós-roteiro**: suporte a ficheiros do utilizador (`.wav`/`.mp3`
via `acoustic_spatialize`), um player com visualização 3D sincronizada
(`acoustic_player`), um visualizador de ondas 2D em mapa de calor na sala real
(`acoustic_wave_visualizer`), e um modo de energia/ressonância com um objeto
que "parte" quando a frequência bate na sua ressonância natural — ver secções
abaixo.

## Espacializar os teus próprios ficheiros (.wav / .mp3)

```bash
./acoustic_spatialize <ficheiro.mp3|ficheiro.wav> [static|orbit|split]
```

- **static** (omissão) — o teu áudio como se fosse tocado na posição da fonte
  da sala de demonstração, com a reverberação real da sala (Fase 1-4 completas).
- **orbit** — o teu áudio a dar a volta ao ouvinte (Fase 5, sem reverberação).
- **split** — separa aproximadamente "voz" (conteúdo ao centro da mistura) de
  "instrumental" (conteúdo lateral) e coloca cada um numa posição diferente
  da sala. **Precisa de ficheiro estéreo.**

Aceita MP3 via [dr_mp3](https://github.com/mackron/dr_libs) (single-header,
domínio público, bundled em `third_party/`). O áudio é convertido para mono
(exceto no modo `split`, que precisa dos 2 canais), resampleado para 44100Hz
se necessário (resample linear simples - não é qualidade de masterização), e
depois processado exatamente pelo mesmo motor usado no resto do projeto.
Testado de ponta a ponta com um MP3 real gerado por `ffmpeg` (tom de 440Hz,
22050Hz estéreo) - descodificação, resample, ray tracing, HRTF e convolução
particionada, tudo confirmado a funcionar e a produzir ficheiros de saída com
a duração e o pico de amplitude esperados.

Funciona com ficheiros de vários minutos (usa a `PartitionedConvolver` da
Fase 4, não convolução direta).

### Modo `split`: separação de voz/instrumental — LIMITAÇÃO IMPORTANTE

Isto **não é separação de fontes por IA** (tipo Spotify/Demucs/Spleeter) -
isso exige uma rede neuronal treinada em milhares de horas de áudio, fora do
âmbito de um projeto de processamento de sinal clássico em C++. O que se faz
é **processamento Mid/Side (M/S)**, uma técnica antiga e real (usada em
"karaoke effect" e rádio há décadas):

- **Mid** = `(L+R)/2` — o que é **igual** nos dois canais. Em misturas
  convencionais de pop/rock, isto costuma apanhar a voz principal, o baixo e
  o bombo (tipicamente mixados ao centro).
- **Side** = `(L-R)/2` — o que é **diferente** entre canais. Costuma apanhar
  guitarras, teclas, reverbs e outros instrumentos espalhados no palco estéreo.

**Testei com um caso sintético controlado** (tom de 400Hz igual nos dois
canais = "voz", tom de 800Hz só no canal direito = "instrumento") e a
separação funciona na direção certa - mas revelou uma limitação real e
interessante da própria técnica, não um bug: como `Mid=(L+R)/2`, um som
gravado **só num canal** (like o meu teste de 800Hz só na direita) contribui
**metade da sua energia para o Mid também**, não só para o Side. Ou seja,
mesmo no caso mais favorável para a técnica, um instrumento "hard-panned"
(todo para um lado) ainda vaza parcialmente para o canal da "voz". Funciona
bem quando a voz está mesmo ao centro (comum em música comercial); funciona
mal em gravações mono, vozes gravadas fora do centro, ou misturas com muito
reverb/chorus estéreo na voz.

## Mostruário de cenários (acoustic_scenarios)

Um sétimo executável: 8 fenómenos de onda diferentes, todos construídos sobre
o mesmo motor FDTD do `acoustic_wave_visualizer`, alguns física real usada em
engenharia a sério, outros analogias conceptuais marcadas como tal.

```bash
./acoustic_scenarios     # Linux/Mac
acoustic_scenarios.exe   # Windows (dentro de build/Release)
```

**Controlos:** teclas `1` a `8` mudam de cenário, `Setas` mudam a frequência,
`H` alterna pressão/calor, `Espaço` pausa, `R` reinicia o cenário atual.

| # | Cenário | Física |
|---|---------|--------|
| 1 | Buraco negro acústico | **Real** - absorção gradual sem reflexão abrupta, técnica genuína de terminação anecoica |
| 2 | Interferência + calor | **Real** - 2 fontes coerentes, mapa de intensidade |
| 3 | Quebra por ressonância | **Real** - oscilador forçado (`ResonantObject.h`, testado em `test_resonance.cpp`) |
| 4 | Foco de ultrassom | **Real** - "phased array", a técnica usada em ultrassom médico/HIFU |
| 5 | Raio-X | **Analogia** - raio-X é radiação eletromagnética com interação quântica, não a equação de onda acústica; só reaproveita o motor para mostrar "sombra" por atenuação |
| 6 | Difração numa fenda | **Real** - princípio de Huygens |
| 7 | Cancelamento de ruído | **Real** (versão simplificada/simétrica) - o princípio por trás de auscultadores ANC, aqui estático em vez de um controlador adaptativo |
| 8 | Onda estacionária num tubo | **Real** - ressonância de tubo, como um instrumento de sopro - experimenta a frequência até encontrares um nó/antinó bem definido |

Testado neste ambiente sandboxed: correu de forma estável durante os testes
(incluindo troca entre cenários com `xdotool`), sem crashes, com amplitude de
onda real a desenvolver-se em cada cenário (confirmado por análise de pixel).

## Visualizador 3D (raylib)

```bash
./acoustic_visualizer     # Linux/Mac
acoustic_visualizer.exe   # Windows (dentro de build/Release)
```

Abre uma janela com a sala em 3D, a fonte (esfera vermelha), o ouvinte (esfera
azul), e ~250 raios de som disparados da fonte a viajar e a ressaltar nas
paredes. Os raios que acabam por chegar perto do ouvinte ficam a laranja; o
resto fica cinzento. A animação corre em câmara lenta (por omissão, 1 segundo
real = 20ms de som — o som real seria demasiado rápido para ver).

**Controlos:**
- `Setas esquerda/direita` — roda a câmara à volta da sala
- `Setas cima/baixo` — sobe/desce a câmara
- `+` / `-` — aproxima/afasta o zoom
- `A` — liga/desliga a rotação automática da câmara
- `Espaço` — pausa/retoma a animação
- `R` — reinicia a animação do início
- `[` / `]` — torna a animação mais lenta / mais rápida

A primeira vez que compilares vai também descarregar e compilar o raylib via
`FetchContent` (demora um pouco mais, só na primeira vez). Se não quiseres o
visualizador (só o `acoustic_demo` e os testes), desliga-o com
`-DACOUSTIC_ENGINE_BUILD_VISUALIZER=OFF`.

O código do visualizador (`src/visualizer/`) usa um `RayPathTracer` separado
do `AcousticRayTracer` principal: traça só ~250 raios (em vez dos 50000 usados
na análise acústica) e guarda o percurso completo ponto a ponto, para poder
animar a posição de cada "partícula de som" ao longo do tempo. É código
propositadamente independente do motor de análise, para não complicar o
`AcousticRayTracer` com preocupações de renderização.

## Fase 2 — Reverberação tardia (como funciona)

1. **`Scene::sabineRT60PerBand()`** — calcula RT60 pela fórmula de Sabine a
   partir da geometria e materiais *reais* da cena (soma `área × absorção` por
   triângulo, por banda; volume via teorema da divergência), não uma média
   manual. Funciona para qualquer malha, não só shoebox.
2. **`DecayAnalysis`** — agrupa o echogram em bins temporais (`binEnergy`),
   ajusta uma reta a `10·log10(energia)` vs. tempo só nos bins com eventos
   suficientes (`estimateRT60`) para obter o **RT60 medido de facto** pelo ray
   tracer, e encontra o **tempo de transição**: o instante a partir do qual
   os bins passam a ter poucos eventos (amostragem de Monte Carlo poucofiável).
3. **`ReverbTailSynthesizer`** — a partir do tempo de transição, sintetiza a
   cauda como ruído branco filtrado por banda (`BiquadFilter`, bandpass RBJ)
   com envelope de decaimento exponencial ajustado ao RT60 (medido, ou Sabine
   como fallback se não houver dados suficientes numa banda).
4. **Combinação em `main.cpp`** — o crossfade entre o echogram tracejado e a
   cauda sintetizada é calibrado por **medição direta de RMS** no domínio das
   amostras (não por comparação analítica de "energia por bin" vs "energia por
   amostra", que têm unidades diferentes e causavam um salto audível de ~18dB
   nos testes iniciais — ver comentários em `main.cpp` se quiseres perceber
   a armadilha em detalhe).

**Observação honesta sobre os números:** no cenário de demonstração (sala
6x3x4m, 50000 raios), o RT60 *medido* pelo ray tracer sai bem mais baixo e
mais uniforme entre bandas (~0.9s) do que o Sabine geométrico (1.0-3.0s,
variando mais por banda). Isto não é um bug: o tempo de transição acontece
cedo (~575ms) porque só temos 50000 raios, por isso o ajuste está a captar
sobretudo reflexões early-to-mid, não o campo verdadeiramente difuso tardio
(que precisaria de MUITOS mais raios/bounces para convergir bem). É exatamente
a limitação que motivou esta abordagem híbrida - aumentar `numRays` ou
`maxBounces` no `RayTracerConfig` deve aproximar o valor medido do Sabine.

## Visualizador de ondas (mapa de calor FDTD, na sala real)

Um terceiro executável, diferente dos outros dois: em vez de mostrar raios
(partículas de som) ou tocar áudio, resolve a **equação de onda acústica em
2D** (FDTD - Finite Difference Time Domain) numa fatia horizontal da MESMA
sala/materiais usados no resto do projeto, e mostra o campo de pressão como
mapa de calor em tempo real - vês literalmente a onda a propagar-se, a
refletir nas paredes, e a formar padrões de interferência construtiva/
destrutiva.

```bash
./acoustic_wave_visualizer     # Linux/Mac
acoustic_wave_visualizer.exe   # Windows (dentro de build/Release)
```

**Controlos:**
- `Setas cima/baixo` — muda a frequência (100Hz a 2000Hz)
- `1` / `2` — 1 ou 2 fontes (2 fontes mostra o padrão de interferência clássico)
- `H` — alterna entre mapa de pressão e mapa de **intensidade/energia** (calor)
- `G` — liga/desliga o objeto ressonante ("copo de vidro")
- `[` / `]` — afina a frequência de ressonância do objeto (100Hz a 2000Hz)
- `Espaço` — pausa
- `R` — reinicia a simulação

**O que é real física, e o que é simplificado:**
- A propagação da onda em si (equação de onda 2D discretizada) é uma
  simulação genuína, não uma animação aproximada.
- A reflexão nas paredes usa a absorção REAL do material de betão
  (`Material::concrete()`, a mesma classe usada em toda a engine) na banda de
  oitava mais próxima da frequência escolhida - muda a frequência e repara
  como a reflexão fica mais ou menos intensa, refletindo os números reais de
  `kOctaveBands`.
- **Simplificação**: é uma fatia 2D (vista de cima), não uma simulação 3D
  completa - o custo computacional de FDTD 3D em tempo real seria muito
  maior. A fronteira também só modela a MAGNITUDE da reflexão (via
  amplitude = `sqrt(1 - absorção)`), não a fase nem o ângulo de incidência.
- A resolução da grelha (~25 células/metro) dá uma representação boa até
  ~1.5-2kHz; acima disso a dispersão numérica começa a distorcer a forma de
  onda (regra prática: precisa de ~8-10 células por comprimento de onda).

Testado neste ambiente sandboxed via screenshots: a onda propaga-se
corretamente a partir da fonte (vermelho), e depois de alguns segundos a
simulação mostra amplitude real e saturada (vermelho/azul fortes) por toda a
sala, confirmando que a física está a funcionar.

### Energia, calor nas paredes, e o objeto ressonante ("copo parte-se")

Três adições que respondem diretamente a "quero ver a força da onda, alta
frequência a partir coisas, vibração a virar calor":

1. **Mapa de intensidade (`H`)** — em vez da pressão instantânea (que oscila
   entre positivo/negativo), mostra uma média móvel de `pressão²` por célula
   - um verdadeiro mapa de "onde está a energia", com um colormap quente
   (preto → vermelho → laranja → amarelo → branco).
2. **Calor nas paredes** — cada parede acumula `pressão² × absorção_do_material`
   ao longo do tempo (com arrefecimento lento), desenhado como um brilho na
   borda da sala. Isto é uma **dramatização visual** de um facto real: energia
   acústica absorvida converte-se em calor por atrito interno no material -
   mas a subida de temperatura real seria fisicamente irrelevante (frações de
   milikelvin); aqui está exagerada de propósito para se ver, não é uma
   previsão térmica calibrada.
3. **Objeto ressonante** (`G`, afinar com `[`/`]`) — um oscilador harmónico
   amortecido e forçado (`src/engine/ResonantObject.h`), a mesma física por
   trás do clássico "cantor de ópera parte o copo": quando a frequência da
   fonte bate perto da frequência de ressonância natural do objeto, a
   amplitude da sua própria vibração amplifica-se muito mais do que a
   excitação em si (fator de amplificação no pico ≈ `1/(2×dampingRatio)`).
   Se ultrapassar um limiar, "parte" (efeito visual de estilhaços).

**Validado com testes automáticos** (`test_resonance.cpp`, 10 assertions) E
confirmado a correr de verdade (screenshots + análise de pixel do texto do
HUD): afinado exatamente na frequência da fonte (500Hz), o copo parte por
volta dos **4 segundos**; desafinado (440Hz vs 500Hz, ~12% de diferença), o
copo **não parte mesmo depois de 8 segundos** - o contraste esperado de um
sistema ressonante com amortecimento baixo (Q alto, como vidro real).

## Player/Visualizador de áudio (raylib)

Para além do `acoustic_visualizer` (mostra os raios a viajar pela sala), há um
segundo executável feito para **ouvires** os ficheiros que o `acoustic_demo`
gera, com uma animação 3D sincronizada ao que está a tocar - usa o tempo real
de reprodução (`GetMusicTimePlayed`) e as MESMAS fórmulas de posição usadas em
`main.cpp` para gerar cada ficheiro, por isso o que vês é matematicamente o
que estás a ouvir, não uma animação aproximada.

```bash
./acoustic_demo        # gera os .wav primeiro (se ainda não o fizeste)
./acoustic_player       # Linux/Mac
acoustic_player.exe     # Windows (dentro de build/Release)
```

**Controlos:**
- `Setas cima/baixo` — navega na lista de faixas
- `Enter` — toca a faixa selecionada
- `1` a `9` — atalho direto para cada faixa
- `Espaço` — pausa/retoma
- `R` — reinicia a faixa atual

**O que vês em cada faixa:**
- IR da sala / binaural / clap → a sala (Fase 1-4), fonte e ouvinte fixos
- Fonte em órbita (cabeça fixa/head-tracking) → fonte a dar a volta ao
  ouvinte, com uma seta verde a indicar para onde a "cabeça" está virada
  (fixa numa versão, a seguir a fonte na outra - a mesma diferença que ouves)
- Doppler → fonte a voar em linha reta; a esfera fica azulada a aproximar-se
  e avermelhada a afastar-se, com a velocidade radial e o fator Doppler
  mostrados ao vivo no HUD
- Oclusão → a fonte oscila entre um lado e outro de uma parede cinzenta; a
  esfera muda de cor quando fica bloqueada
- Near-field → a fonte oscila entre muito perto e mais longe do ouvido
  direito, com a distância atual mostrada no HUD

**Nota**: neste ambiente de desenvolvimento sandboxed não há placa de som, por
isso só consegui validar visualmente (screenshots) que a UI, a seleção de
faixas, e a animação sincronizada funcionam - não consegui ouvir de facto. A
reprodução de áudio em si usa o backend de áudio nativo do raylib (miniaudio),
testado e usado em milhares de projetos - deve funcionar sem problemas no teu
computador com colunas/auscultadores reais.

## Build

Precisas de CMake ≥3.16 e um compilador C++17. Os testes usam Catch2, e o
visualizador usa raylib — ambos obtidos automaticamente via `FetchContent`
(precisa de acesso à internet na primeira configuração).

```bash
mkdir build && cd build
cmake .. -DCMAKE_BUILD_TYPE=Release
make -j$(nproc)

./acoustic_demo    # corre a demo: sala shoebox, ray tracing, exporta WAV
./acoustic_tests   # corre os testes unitários (ou: ctest)
```

Para desligar os testes (build mais rápido, sem baixar o Catch2):
`cmake .. -DACOUSTIC_ENGINE_BUILD_TESTS=OFF`

## Estrutura

```
src/
  math/        Vec3, Ray, amostragem de direções (fibonacciSphere)
  geometry/    Triangle (interseção), Material (absorção por banda), Scene
  raytracer/   AcousticRayTracer (motor principal), Echogram (estrutura de dados)
  reverb/      DecayAnalysis (RT60 medido, tempo de transicao) + ReverbTailSynthesizer (Fase 2)
  audio/       WavFile, Mp3File (dr_mp3), AudioFile (dispatch + downmix + resample)
  hrtf/        HRTFDatabase (Fase 3) + HeadOrientation (Fase 5) + Binauralizer
  dsp/         BiquadFilter (Fase 2), FFT + PartitionedConvolver (Fase 4)
  engine/      DynamicRenderer (Fase 5/6), ResonantObject (ressonância/quebra)
  visualizer/  Visualizer.cpp (raios), WaveVisualizer.cpp (FDTD+calor), AudioPlayer.cpp (player), ScenarioShowcase.cpp (8 fenómenos)
  spatializer/ AcousticSpatializer.cpp (CLI para .wav/.mp3 do utilizador)
  main.cpp     Demo: sala -> ray tracing -> Sabine -> cauda -> HRTF -> convolucao -> movimento -> WAV -> CSV
assets/
  hrtf/mit_kemar_compact/  Dataset MIT KEMAR compact (368 medições, ~1.5MB)
third_party/
  dr_mp3.h     Descodificador MP3 single-header (domínio público)
tests/         Testes unitários (Catch2) - 49 casos, ~108800 assertions no total
```

## Como o ray tracer funciona (resumo)

1. Dispara N raios da fonte em direções distribuídas uniformemente numa esfera
   (espiral de Fibonacci — barata e sem os clusters nos polos que uma grelha
   lat/long teria).
2. Cada raio percorre a cena, testando interseção com todos os triângulos
   (`Scene::intersect`, O(n) — trocar por BVH quando a contagem de triângulos
   crescer).
3. Em cada segmento do percurso, testa-se a distância mínima do segmento à
   posição do ouvinte (`closestPointOnSegment`). Se essa distância for ≤ ao
   raio da "esfera recetora" virtual, regista-se um evento no echogram: tempo
   de chegada (distância acumulada / velocidade do som), energia por banda
   (atenuada por divergência geométrica 1/r² e pela absorção acumulada nos
   bounces anteriores), e a direção de chegada.
4. Em cada colisão com geometria, a energia é multiplicada pela refletância do
   material em cada banda de oitava; quando a energia cai abaixo de um limiar,
   o raio é descartado (poupa tempo de computação em raios já inaudíveis).
5. O resultado é um **echogram**: uma nuvem de eventos discretos (tempo,
   energia por banda, direção). É isto que a Fase 3 vai convolver com HRTFs
   por direção para produzir o áudio binaural final.

## Fase 3 — HRTF e binauralização (como funciona)

1. **Dataset**: MIT KEMAR "compact" (368 ficheiros WAV estéreo, 44.1kHz, 128
   amostras/medição), bundled em `assets/hrtf/mit_kemar_compact/` (~1.5MB,
   copyright 1994 MIT Media Lab, uso livre com atribuição - ver
   `ATTRIBUTION.txt` nessa pasta). Cobre elevação -40° a +90° e azimute 0-180°
   por elevação (a outra metade da esfera é obtida por simetria esquerda/direita).
2. **`HRTFDatabase`** — carrega o dataset (`loadFromDirectory`), e interpola
   (`getInterpolated`) qualquer direção 3D: dobra o azimute para [0,180] e
   marca se é preciso espelhar L/R; interpola linearmente entre os 2 azimutes
   mais próximos dentro de cada banda de elevação; depois interpola entre as
   2 bandas de elevação mais próximas. Não é uma triangulação esférica
   verdadeira (mais correta, mas exigiria uma malha de Delaunay na esfera) -
   uma simplificação razoável dada a resolução angular já fina do dataset.
3. **Convenção de orientação**: o ouvinte olha para -Z, +Y é "cima", +X é a
   direita (a orientação da cabeça ainda não é configurável - isso é Fase 5).
4. **`Binauralizer`** — junta tudo: cada evento do echogram é convolvido com
   o par HRTF da sua direção de chegada (early reflections *realmente*
   espacializadas, não só um impulso mono); a cauda difusa usa dois sinais
   **decorrelacionados** (seeds diferentes para L/R, técnica standard em
   reverbs tipo FDN/Schroeder - reverberação difusa chega de todas as
   direções ao mesmo tempo, por isso HRTF por direção não faz sentido aqui).
   A calibração de nível na transição usa a mesma técnica de medição direta
   de RMS da Fase 2, agora para os dois canais.

**Validado**: com a fonte à esquerda do ouvinte na cena de demo, o canal
esquerdo domina por ~9dB nos primeiros 50ms (som direto) - a espacialização
está fisicamente correta. Testes unitários (`test_hrtf.cpp`) verificam
carregamento do dataset, conversão direção->ângulos, correspondência exata
num ponto da grelha, dominância L/R para uma fonte lateral, e simetria
esquerda/direita.

**Limitação conhecida**: a interpolação linear entre HRIRs com ITDs
(atrasos interaurais) diferentes pode gerar um ligeiro "borrão" de fase -
imperceptível na maioria dos casos a esta resolução (~5-15°), mas uma
melhoria futura seria separar e interpolar o ITD à parte da forma de onda.

**Nota sobre sample rate**: o pipeline inteiro passou a usar 44100Hz (a taxa
nativa do dataset HRTF), não 48000Hz como nas Fases 1-2 - assim evita-se
resample das HRIRs. Um motor de produção resamplearia as HRIRs para a taxa
de saída desejada em vez de restringir todo o pipeline a uma taxa fixa.

## Fase 4 — Convolução particionada (como funciona)

1. **`FFT`** — radix-2 Cooley-Tukey iterativo (bit-reversal + butterflies),
   escrito de raiz em vez de trazer PFFFT/KissFFT como dependência - para os
   tamanhos usados aqui (potências de 2 pequenas/médias) é simples, didático,
   e suficientemente rápido. Só aceita tamanhos que sejam potência de 2.
2. **`PartitionedConvolver`** — convolução particionada **uniforme** via
   overlap-add (Gardner 1995 descreve a variante *não-uniforme*, mais
   eficiente mas mais complexa - implementámos só a base uniforme, que já
   reduz a complexidade de O(B·P) multiplicações diretas por bloco para
   O(P·B·log B) via FFT). A IR é cortada em partições de tamanho fixo B
   (potência de 2), cada uma transformada uma vez; cada bloco de entrada novo
   é transformado e combinado com uma "delay line" circular de espectros de
   entrada anteriores, um por partição da IR.
3. **Validação** — testado bit-a-bit contra convolução direta (`test_convolution.cpp`):
   diferença máxima ~0 para uma IR e sinal aleatórios, processados em blocos.
4. **Demo em `main.cpp`** — um "clap" sintético (ruído branco com envelope
   exponencial, 150ms) é convolvido com a IR binaural da Fase 3, usando a
   convolução particionada em blocos de 512 amostras (como seria feito em
   tempo real, bloco a bloco), e o resultado é exportado como
   `clap_spatialized.wav` - o ficheiro mais fácil de ouvir e perceber a
   espacialização de todo o projeto.

**Observação honesta sobre os números:** no benchmark da demo (IR de ~55800
amostras, clap de ~6600 amostras), a convolução particionada saiu só ~1.8-2x
mais rápida que a direta, não a ordem de magnitude que se esperaria em teoria.
Motivo: a nossa implementação aloca vetores novos a cada bloco (sem reutilizar
buffers), usa FFT complexa em vez de FFT real (desperdiça metade do array,
já que o sinal de entrada é real), e os tamanhos aqui usados ainda não são
grandes o suficiente para a vantagem assimptótica de O(N log N) vs O(N·M)
dominar sobre esses custos constantes. Para IRs mais longas (várias dezenas
de segundos) ou muitas convoluções em simultâneo, a vantagem cresceria muito
mais. Um motor de produção otimizaria isto com FFT real (metade do custo),
reutilização de buffers, e SIMD.

## Fase 5 — Fonte em movimento e orientação da cabeça (como funciona)

1. **`HeadOrientation`** (`src/hrtf/HeadOrientation.h`) — yaw (rodar para os
   lados) e pitch (olhar para cima/baixo), sem roll. `worldToHeadLocal` aplica
   a rotação inversa da orientação da cabeça a uma direção de mundo, para
   depois passar a `HRTFDatabase::getInterpolated`.
2. **`DynamicRenderer`** (`src/engine/DynamicRenderer.h`) — em vez de
   recalcular a cada amostra (impossível) ou a cada frame de vídeo (caro
   demais para HRTF), recalcula a direção e o HRTF a cada **segmento** (50ms
   por omissão, ~20Hz - dentro do intervalo 10-20Hz sugerido no roteiro
   original), com uma janela de Hann e 50% de overlap entre segmentos
   sucessivos (propriedade COLA - a soma das janelas dá uma constante, sem
   modulação de amplitude indesejada, e sem cliques na transição).
3. **Simplificação deliberada**: o `DynamicRenderer` só espacializa o **som
   direto** (linha de vista fonte->ouvinte) - não recalcula o ray tracing
   completo da sala a cada segmento, porque isso custaria dezenas de
   milissegundos por chamada mesmo com poucos raios, inviável a 20Hz. Isto
   segue a prática comum em motores de áudio 3D de jogos: separar o som
   direto (atualizado a alta frequência, barato - só um lookup de HRTF) da
   reverberação da sala (atualizada com pouca ou nenhuma frequência, cara -
   ray tracing completo). Combinar isto com a IR de sala estática da Fase 3/4
   é tão simples como somar os dois sinais (ambos já estéreo); não o fizemos
   aqui para manter os ficheiros de demo focados e fáceis de comparar.

**Validado** (`main.cpp`, fonte em órbita de 2m de raio à volta do ouvinte,
período de 2s): com a cabeça fixa, a diferença L/R chega a ±14dB consoante a
fonte está à direita ou à esquerda - o som "roda" à volta da cabeça, tal como
seria de esperar. Com head-tracking perfeito (a orientação da cabeça segue
exatamente o azimute da fonte), a diferença L/R fica em **0.0dB em todos os
instantes testados** - o som mantém-se sempre "à frente", que é precisamente
o que o head-tracking deveria fazer. Ficheiros: `moving_source_static_head.wav`
vs. `moving_source_head_tracking.wav` - compara os dois para sentir a diferença.

## Fase 6 — Doppler, oclusão/difração, near-field HRTF (como funciona)

Três efeitos adicionais no `DynamicRenderer`, cada um com uma **simplificação
deliberada e documentada no código** (a física completa de cada um seria um
projeto à parte):

1. **Doppler** — a velocidade radial da fonte (diferença finita da distância
   fonte-ouvinte, `(d(t+ε)-d(t-ε))/2ε`) dá um fator de shift `c/(c+v_radial)`,
   aplicado como resample linear do sinal seco (lê-se o buffer a uma posição
   fracionária `h + i·fator` em vez de `h + i`). Assume velocidade constante
   dentro de cada segmento de 50ms - para fontes muito rápidas isso deixa de
   ser válido, mas é razoável para a maioria dos casos.
2. **Oclusão/difração** — quando `Scene::intersect` deteta que a linha de
   vista direta fonte->ouvinte está bloqueada, aplica-se uma atenuação fixa
   (-10dB por omissão) + um lowpass de 1 polo (~800Hz). **Isto não é difração
   geométrica verdadeira** (precisaria de deteção de arestas de silhueta e um
   modelo tipo UTD - Uniform Theory of Diffraction); é a aproximação
   perceptual ("occlusion filtering") comum em motores de jogos - "som
   abafado atrás do obstáculo" - muito mais barata de calcular.
3. **Near-field ILD** — o dataset MIT KEMAR foi medido a ~1.4m (campo
   distante). Para fontes muito próximas (<1m), reforça-se artificialmente a
   diferença de nível entre ouvidos, proporcional a `1 - distância/limiar`.
   O efeito real é mais complexo e depende de frequência (ver Duda & Martens
   1998, "Range dependence of the response of a spherical head model") -
   isto é só uma aproximação paramétrica do "fica mais lateralizado quanto
   mais perto", não os cálculos completos do modelo esférico.

**Validado** (`test_phase6_effects.cpp` + `main.cpp`): um tom de 300Hz a
sobrevoar o ouvinte a 60m/s sobe para **~380Hz** ao aproximar-se e desce para
**~260Hz** ao afastar-se (medido por contagem de cruzamentos de zero); com o
Doppler desligado, o mesmo cenário fica estável nos 300Hz nos dois momentos.
A oclusão e o near-field foram validados isoladamente nos testes unitários
(fonte fixa atrás de uma parede fica mais atenuada que em campo livre; fonte
muito próxima aumenta a diferença L/R mais do que a mesma fonte longe).
Ficheiros de demo: `doppler_on.wav` / `doppler_off.wav`, `occlusion_demo.wav`,
`nearfield_demo.wav`.

