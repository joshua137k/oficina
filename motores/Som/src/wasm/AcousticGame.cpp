// AcousticGame.cpp - interface C para usar o Acoustic Engine num JOGO em tempo real.
//
// Diferenca para AcousticWasm.cpp (embind, demonstracao): aqui nao ha Emscripten nem ficheiros.
// O jogo (JavaScript) entrega a geometria e a HRTF por memoria, e este modulo so CALCULA:
//   1. HRIR  - a "resposta da cabeca" para uma direcao (efeito 3D nos auscultadores);
//   2. oclusao - quanto esta uma parede entre a fonte e o ouvinte;
//   3. sala   - eco e reverberacao do espaco onde o ouvinte esta (raios -> resposta ao impulso estereo),
//               calculada em fatias para nao travar um fotograma.
// O audio em si (convolucao, filtros, Doppler) fica nos nos nativos do Web Audio, fora daqui.
//
// Convencoes (as do motor): +Y para cima; o ouvinte olha para -Z com yaw 0 e +X e a direita;
// yaw positivo roda a cabeca para a direita. Unidades em metros. Taxa das respostas: 44100 Hz.
#include "../geometry/Scene.h"
#include "../hrtf/Binauralizer.h"
#include "../hrtf/HRTFDatabase.h"
#include "../hrtf/HeadOrientation.h"
#include "../raytracer/AcousticRayTracer.h"
#include "../reverb/ReverbTailSynthesizer.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <vector>

// Exporta a funcao com o proprio nome no WebAssembly (wasi-sdk/clang). Em compilacao nativa (testes) nao faz nada.
#if defined(__wasm__)
#define AC_EXPORT(nome) extern "C" __attribute__((export_name(#nome)))
#else
#define AC_EXPORT(nome) extern "C"
#endif

using namespace acoustics;

namespace {

constexpr int kMaxMaterials = 32;
constexpr float kSampleRate = 44100.0f;
constexpr float kSpeedOfSound = 343.0f;

struct Estado {
    HRTFDatabase hrtf;
    float hrirGain = 1.0f; // iguala a energia media das respostas a 1 (ver ac_hrtf_carregar)
    int hrirTaps = 0;

    std::array<Material, kMaxMaterials> materials;
    std::vector<float> triangles;   // 9 floats por triangulo
    std::vector<uint8_t> triMat;    // material de cada triangulo
    std::unique_ptr<Scene> scene;   // construida em ac_cena_fechar()

    // --- calculo da sala, em curso ---
    AcousticRayTracer tracer;
    std::vector<Vec3> directions;
    size_t nextRay = 0;
    Vec3 listenerPos;
    float receiverRadius = 1.0f;
    Echogram echogram;
    TraceStats stats;
    std::vector<uint32_t> triHits; // atingidos por cada triangulo, no calculo da sala em curso
    std::vector<float> irL, irR;
    std::array<float, 12> info{};
};

Estado& S() {
    static Estado s;
    return s;
}

void initMaterials(Estado& s) {
    static bool done = false;
    if (done) return;
    done = true;
    s.materials[0] = Material::concrete();
    s.materials[1] = Material::wood();
    s.materials[2] = Material::glass();
    s.materials[3] = Material::carpet();
    s.materials[4] = Material::drywall();
    // Valores aproximados de tabelas de acustica arquitetonica (125 Hz ... 8 kHz).
    s.materials[5] = {"rocha", {0.02f, 0.03f, 0.04f, 0.04f, 0.05f, 0.06f, 0.07f}};
    s.materials[6] = {"cortina", {0.07f, 0.31f, 0.49f, 0.75f, 0.70f, 0.60f, 0.60f}};
    s.materials[7] = {"terra", {0.11f, 0.26f, 0.60f, 0.69f, 0.92f, 0.99f, 0.99f}};
    for (int i = 8; i < kMaxMaterials; ++i) s.materials[i] = Material::concrete();
}

Vec3 v3(const float* p) { return Vec3(p[0], p[1], p[2]); }

} // namespace

// ---------------------------------------------------------------------------------------------
// Memoria: o JS escreve aqui os dados (geometria, HRTF) e le as respostas.
// ---------------------------------------------------------------------------------------------
AC_EXPORT(ac_alocar) void* ac_alocar(int bytes) { return std::malloc(static_cast<size_t>(std::max(1, bytes))); }
AC_EXPORT(ac_libertar) void ac_libertar(void* p) { std::free(p); }

// ---------------------------------------------------------------------------------------------
// HRTF: ficheiro hrtf.bin (ver tools/pack_hrtf.mjs). Devolve o nº de medicoes, ou -1 se for invalido.
// ---------------------------------------------------------------------------------------------
AC_EXPORT(ac_hrtf_carregar) int ac_hrtf_carregar(const uint8_t* data, int length) {
    Estado& s = S();
    initMaterials(s);
    if (length < 8 || std::memcmp(data, "HRT1", 4) != 0) return -1;
    auto u16 = [&](int o) { return static_cast<int>(data[o] | (data[o + 1] << 8)); };
    auto i16 = [&](int o) { return static_cast<int>(static_cast<int16_t>(data[o] | (data[o + 1] << 8))); };
    int count = u16(4), taps = u16(6);
    if (taps < 8 || length < 8 + count * (4 + taps * 4)) return -1;

    s.hrtf.clear();
    double energy = 0.0;
    int o = 8;
    for (int m = 0; m < count; ++m) {
        int elev = i16(o), az = i16(o + 2);
        o += 4;
        std::vector<float> L(taps), R(taps);
        for (int k = 0; k < taps; ++k) { L[k] = i16(o + 2 * k) / 32768.0f; }
        o += taps * 2;
        for (int k = 0; k < taps; ++k) { R[k] = i16(o + 2 * k) / 32768.0f; }
        o += taps * 2;
        for (int k = 0; k < taps; ++k) energy += static_cast<double>(L[k]) * L[k] + static_cast<double>(R[k]) * R[k];
        s.hrtf.addMeasurement(elev, az, std::move(L), std::move(R));
    }
    s.hrtf.finalizeMeasurements();
    s.hrirTaps = taps;
    // Energia media por ouvido de uma resposta -> 1. Assim "1/distancia" dá o nivel certo sem ajustes.
    double perEar = energy / (2.0 * count);
    s.hrirGain = perEar > 1e-12 ? static_cast<float>(1.0 / std::sqrt(perEar)) : 1.0f;
    return count;
}

AC_EXPORT(ac_hrir_amostras) int ac_hrir_amostras() { return S().hrirTaps; }

// Escreve em 'out' as respostas esquerda e direita (cada uma com ac_hrir_amostras() valores) do som que
// vem da direcao do MUNDO (dx,dy,dz) (do ouvinte para a fonte), com a cabeca virada yaw/pitch (graus).
AC_EXPORT(ac_hrir) int ac_hrir(float dx, float dy, float dz, float yawDeg, float pitchDeg, float* out) {
    Estado& s = S();
    if (!s.hrtf.isLoaded()) return 0;
    Vec3 world = Vec3(dx, dy, dz).normalized();
    if (world.lengthSquared() < 0.5f) world = Vec3(0, 0, -1);
    Vec3 local = worldToHeadLocal(world, HeadOrientation{yawDeg, pitchDeg});
    HRTFPair pair = s.hrtf.getInterpolated(local);
    int n = std::min<int>(s.hrirTaps, static_cast<int>(std::min(pair.left.size(), pair.right.size())));
    for (int k = 0; k < n; ++k) {
        out[k] = pair.left[k] * s.hrirGain;
        out[n + k] = pair.right[k] * s.hrirGain;
    }
    return n;
}

// ---------------------------------------------------------------------------------------------
// Materiais e geometria
// ---------------------------------------------------------------------------------------------
// Define (ou redefine) o material 'id' (8..31 livres; 0..7 ja existem: betao, madeira, vidro, alcatifa,
// pladur, rocha, cortina, terra) com a absorcao (0..1) nas 7 bandas de oitava 125 Hz ... 8 kHz.
AC_EXPORT(ac_material_definir) void ac_material_definir(int id, const float* absorption7) {
    Estado& s = S();
    initMaterials(s);
    if (id < 0 || id >= kMaxMaterials) return;
    for (int b = 0; b < kNumBands; ++b) s.materials[id].absorption[b] = std::clamp(absorption7[b], 0.0f, 0.99f);
}

AC_EXPORT(ac_cena_limpar) void ac_cena_limpar() {
    Estado& s = S();
    s.triangles.clear();
    s.triMat.clear();
    s.scene.reset();
}

// Acrescenta n triangulos: 'v' tem 9 floats por triangulo (3 vertices), 'mat' o material de cada um.
AC_EXPORT(ac_cena_triangulos) void ac_cena_triangulos(const float* v, const uint8_t* mat, int n) {
    Estado& s = S();
    s.triangles.insert(s.triangles.end(), v, v + static_cast<size_t>(n) * 9);
    s.triMat.insert(s.triMat.end(), mat, mat + n);
}

// Constroi a cena a partir dos triangulos acrescentados. Devolve o nº de triangulos.
AC_EXPORT(ac_cena_fechar) int ac_cena_fechar() {
    Estado& s = S();
    initMaterials(s);
    s.scene = std::make_unique<Scene>();
    for (size_t i = 0; i < s.triMat.size(); ++i) {
        const float* p = &s.triangles[i * 9];
        int m = std::min<int>(s.triMat[i], kMaxMaterials - 1);
        s.scene->addTriangle(v3(p), v3(p + 3), v3(p + 6), &s.materials[m]);
    }
    return static_cast<int>(s.triMat.size());
}

// ---------------------------------------------------------------------------------------------
// Oclusao: a linha entre ouvinte e fonte atravessa paredes?
// Lanca 5 raios (centro + 4 pontos a 'raio' metros da fonte, em cruz) para obter uma transicao suave
// quando a fonte passa pela esquina de uma parede (aproximacao de difracao; nao e difracao verdadeira).
// out[0] = fracao de raios bloqueados (0..1); out[1] = nº medio de superficies atravessadas (dos bloqueados).
// ---------------------------------------------------------------------------------------------
AC_EXPORT(ac_oclusao) float ac_oclusao(float lx, float ly, float lz, float sx, float sy, float sz, float radius, float* out) {
    Estado& s = S();
    if (out) { out[0] = 0; out[1] = 0; }
    if (!s.scene || s.scene->triangleCount() == 0) return 0.0f;

    Vec3 listener(lx, ly, lz), source(sx, sy, sz);
    Vec3 axis = source - listener;
    float dist = axis.length();
    if (dist < 1e-3f) return 0.0f;
    axis = axis / dist;
    // dois eixos perpendiculares a linha de vista
    Vec3 up = std::fabs(axis.y) > 0.95f ? Vec3(1, 0, 0) : Vec3(0, 1, 0);
    Vec3 u = axis.cross(up).normalized();
    Vec3 w = axis.cross(u).normalized();

    const Vec3 targets[5] = {source, source + u * radius, source - u * radius, source + w * radius, source - w * radius};
    int blocked = 0;
    float crossed = 0.0f;
    for (const Vec3& t : targets) {
        Vec3 origin = listener;
        Vec3 dir = (t - listener);
        float len = dir.length();
        dir = dir / len;
        float remaining = len - 1e-3f;
        int count = 0;
        for (int guard = 0; guard < 8 && remaining > 1e-3f; ++guard) {
            auto hit = s.scene->intersect(Ray(origin, dir), remaining);
            if (!hit) break;
            ++count;
            float step = hit->t + 2e-3f;
            origin = origin + dir * step;
            remaining -= step;
        }
        if (count > 0) { ++blocked; crossed += static_cast<float>(count); }
    }
    float fraction = static_cast<float>(blocked) / 5.0f;
    if (out) { out[0] = fraction; out[1] = blocked ? crossed / static_cast<float>(blocked) : 0.0f; }
    return fraction;
}

// ---------------------------------------------------------------------------------------------
// Sala: eco e reverberacao "centrados no ouvinte" (como o reverb de ouvinte do Steam Audio).
// A fonte virtual esta no ouvinte; o resultado serve para TODAS as fontes. O som direto fica de fora
// (e tratado fonte a fonte). Etapas: ac_sala_iniciar -> ac_sala_passo (varias vezes) -> ac_sala_terminar.
// ---------------------------------------------------------------------------------------------
AC_EXPORT(ac_sala_iniciar) int ac_sala_iniciar(float lx, float ly, float lz, int rays, int bounces, float receiverRadius) {
    Estado& s = S();
    if (!s.scene || s.scene->triangleCount() == 0) return 0;
    RayTracerConfig cfg;
    cfg.numRays = std::max(64, rays);
    cfg.maxBounces = std::clamp(bounces, 2, 200);
    cfg.maxDistanceMeters = 400.0f;
    s.tracer = AcousticRayTracer(cfg);
    s.directions = fibonacciSphere(cfg.numRays);
    s.nextRay = 0;
    s.listenerPos = Vec3(lx, ly, lz);
    s.receiverRadius = std::max(0.2f, receiverRadius);
    s.echogram.clear();
    s.stats = TraceStats{};
    s.triHits.assign(s.triMat.size(), 0);
    s.stats.triangleHits = &s.triHits;
    s.irL.clear();
    s.irR.clear();
    return cfg.numRays;
}

// Traça mais 'n' raios. Devolve quantos faltam (0 = pronto para ac_sala_terminar).
AC_EXPORT(ac_sala_passo) int ac_sala_passo(int n) {
    Estado& s = S();
    if (!s.scene || s.directions.empty()) return 0;
    Source src{s.listenerPos};
    Listener lst;
    lst.position = s.listenerPos;
    lst.radius = s.receiverRadius;
    size_t before = s.echogram.size();
    s.tracer.traceRange(*s.scene, src, lst, s.directions, s.nextRay, static_cast<size_t>(std::max(1, n)), s.echogram, &s.stats);
    s.nextRay = std::min(s.directions.size(), s.nextRay + static_cast<size_t>(std::max(1, n)));
    // a fonte esta no ouvinte: todos os raios "chegam" a ele no inicio (som direto). Fica so o que ressaltou.
    s.echogram.erase(std::remove_if(s.echogram.begin() + static_cast<long>(before), s.echogram.end(),
                                    [](const EchogramEvent& e) { return e.bounces == 0; }),
                     s.echogram.end());
    return static_cast<int>(s.directions.size() - s.nextRay);
}

// Fecha o calculo e monta a resposta ao impulso estereo. Devolve o nº de amostras (0 = sem reverb:
// espaco aberto ou sem cena). Ver ac_sala_info para os valores calculados e ac_sala_ir para as amostras.
AC_EXPORT(ac_sala_terminar) int ac_sala_terminar(float maxSeconds) {
    Estado& s = S();
    s.info.fill(0.0f);
    s.irL.clear();
    s.irR.clear();
    if (!s.scene || s.stats.raysTraced == 0) return 0;

    const double hits = static_cast<double>(s.stats.hitSegments);
    const double escaped = static_cast<double>(s.stats.escapedRays);
    const double pEsc = (hits + escaped) > 0 ? escaped / (hits + escaped) : 1.0;
    // Abertura medida nas 2 primeiras reflexoes: ao lado da entrada de uma gruta, quase todos os raios fogem
    // logo (aberto), embora os que entram na gruta ressaltem muitas vezes. Dentro da gruta e ~1 %.
    const double openness = s.stats.earlySegments > 0 ? static_cast<double>(s.stats.earlyEscapes) / static_cast<double>(s.stats.earlySegments) : 1.0;
    s.info[3] = static_cast<float>(openness);
    if (hits < 8 || openness > 0.3) return 0; // espaco aberto (mais de 30 % dos raios foge logo): nao ha sala

    // Area das superficies que ESTA sala realmente usa: so os triangulos atingidos com a densidade tipica
    // (um chao de 300 x 300 m ao lado da gruta nao entra na conta). Numa sala fechada, o nº de ressaltos por
    // m2 e igual em todas as paredes, por isso a densidade de cada triangulo diz se pertence a sala.
    std::vector<std::array<double, 3>> dens;
    double hitsTotal = 0.0;
    for (size_t i = 0; i < s.triHits.size(); ++i) {
        if (!s.triHits[i]) continue;
        const float* p = &s.triangles[i * 9];
        double area = 0.5 * (v3(p + 3) - v3(p)).cross(v3(p + 6) - v3(p)).length();
        if (area < 1e-9) continue;
        dens.push_back({s.triHits[i] / area, area, static_cast<double>(s.triHits[i])});
        hitsTotal += s.triHits[i];
    }
    if (dens.empty()) return 0;
    std::sort(dens.begin(), dens.end(), [](const auto& a, const auto& b) { return a[0] < b[0]; });
    double acc = 0.0, refDensity = dens.back()[0];
    for (const auto& d : dens) { acc += d[2]; if (acc >= 0.5 * hitsTotal) { refDensity = d[0]; break; } } // mediana pesada pelos ressaltos
    double area = 0.0;
    for (const auto& d : dens) if (d[0] >= 0.25 * refDensity) area += d[1];
    s.info[7] = static_cast<float>(area);
    if (area < 1e-3) return 0;

    // Volume pelo percurso livre medio (4 V / S): serve para qualquer forma, fechada ou nao.
    const double mfp = s.stats.sumFreePath / hits;
    const double volume = mfp * area / 4.0;
    s.info[1] = static_cast<float>(volume);

    // RT60 por banda (Eyring), com a absorcao MEDIA DOS RESSALTOS que os raios deram (nao a media da cena
    // toda) e a abertura (raios que fogem) contada como absorcao total.
    std::array<float, kNumBands> rt60{};
    for (int b = 0; b < kNumBands; ++b) {
        double alpha = s.stats.sumAbsorption[b] / hits;
        double eff = std::clamp(alpha * (1.0 - pEsc) + pEsc, 0.005, 0.99);
        double t = 0.161 * volume / (-area * std::log(1.0 - eff));
        s.info[11] = std::max(s.info[11], static_cast<float>(t)); // RT60 real (antes do limite)
        // o limite da duracao (maxSeconds) encurta o decaimento em vez de o cortar de repente
        rt60[b] = static_cast<float>(std::clamp(t, 0.05, static_cast<double>(std::max(0.3f, maxSeconds))));
    }
    const float rt60Mid = 0.5f * (rt60[2] + rt60[3]);
    float rt60Max = 0.0f;
    for (float v : rt60) rt60Max = std::max(rt60Max, v);
    s.info[0] = rt60Mid;
    s.info[8] = rt60[0];
    s.info[9] = rt60[5];

    // Distancia critica: onde o som direto e a reverberacao tem o mesmo nivel (Q = 1).
    const double rc = 0.057 * std::sqrt(volume / rt60Mid);
    s.info[2] = static_cast<float>(rc);
    // uma sala com buracos grandes (janelas, entradas) tem menos reverberacao do que a formula fechada diz
    const double wetRms = std::clamp(1.0 / std::max(rc, 0.3), 0.0, 1.2) * std::max(0.0, 1.0 - 1.5 * openness);
    s.info[6] = static_cast<float>(wetRms);

    // Instante em que o eco discreto da lugar a cauda difusa ("mixing time" ~ raiz do volume).
    float transition = static_cast<float>(std::clamp(0.0025 * std::sqrt(volume), 0.05, 0.4));
    transition = std::min(transition, 0.6f * rt60Mid);
    s.info[5] = transition;

    const float duration = std::clamp(rt60Max, 0.3f, std::max(0.3f, maxSeconds));
    const int total = static_cast<int>(duration * kSampleRate);
    s.irL.assign(total, 0.0f);
    s.irR.assign(total, 0.0f);

    // Energia de cada parte: a fracao do decaimento exponencial antes e depois da transicao.
    const double eTotal = wetRms * wetRms;
    const double tailFraction = std::exp(-13.8 * transition / rt60Mid);
    const double eTail = eTotal * tailFraction;
    double eEarly = eTotal - eTail;

    auto energyOf = [](const std::vector<float>& v) {
        double e = 0.0;
        for (float x : v) e += static_cast<double>(x) * x;
        return e;
    };

    // --- Eco (primeiras reflexoes): cada chegada convolvida com a HRTF da sua direcao ---
    Echogram early;
    for (const auto& e : s.echogram) if (e.timeSeconds < transition) early.push_back(e);
    s.info[4] = static_cast<float>(early.size());
    const float crossfade = 0.01f;
    if (!early.empty() && eEarly > 0.0) {
        std::array<float, kNumBands> zero{};
        Binauralizer::Config bc;
        bc.sampleRate = static_cast<int>(kSampleRate);
        Binauralizer::Result r = Binauralizer::render(early, s.hrtf, zero, zero, transition, transition + 0.05f, crossfade, bc);
        double eL = energyOf(r.left), eR = energyOf(r.right);
        double e = 0.5 * (eL + eR);
        if (e > 1e-20) {
            float k = static_cast<float>(std::sqrt(eEarly / e));
            for (size_t n = 0; n < r.left.size() && n < s.irL.size(); ++n) { s.irL[n] += r.left[n] * k * s.hrirGain; s.irR[n] += r.right[n] * k * s.hrirGain; }
        } else eEarly = 0.0;
    } else {
        eEarly = 0.0;
    }

    // --- Cauda difusa: ruido filtrado por banda, com o decaimento do RT60 de cada banda ---
    const float tailStart = std::max(0.0f, transition - crossfade);
    const size_t tailStartSample = static_cast<size_t>(tailStart * kSampleRate);
    std::array<float, kNumBands> startEnergy{};
    for (int b = 0; b < kNumBands; ++b) startEnergy[b] = rt60[b]; // energia inicial ~ RT60 (Sabine: 4P/cA)
    ReverbTailSynthesizer::Config tc;
    tc.sampleRate = static_cast<int>(kSampleRate);
    tc.seed = 1111;
    std::vector<float> tailL = ReverbTailSynthesizer::synthesize(rt60, startEnergy, duration - tailStart, tc);
    tc.seed = 2222; // seed diferente: os dois ouvidos recebem cauda decorrelacionada
    std::vector<float> tailR = ReverbTailSynthesizer::synthesize(rt60, startEnergy, duration - tailStart, tc);
    // se nao houve eco, a cauda leva toda a energia
    const double eTailTarget = eTotal - eEarly;
    double tE = 0.5 * (energyOf(tailL) + energyOf(tailR));
    if (tE > 1e-20 && eTailTarget > 0.0) {
        const float k = static_cast<float>(std::sqrt(eTailTarget / tE));
        const size_t fadeIn = static_cast<size_t>(crossfade * kSampleRate);
        for (size_t n = 0; n < tailL.size() && tailStartSample + n < s.irL.size(); ++n) {
            float f = n < fadeIn ? static_cast<float>(n) / static_cast<float>(fadeIn) : 1.0f;
            s.irL[tailStartSample + n] += tailL[n] * k * f;
            s.irR[tailStartSample + n] += tailR[n] * k * f;
        }
    }
    // pequeno fade-out final, para o fim da resposta nao estalar
    const size_t fadeOut = std::min<size_t>(static_cast<size_t>(0.05f * kSampleRate), s.irL.size());
    for (size_t n = 0; n < fadeOut; ++n) {
        float f = static_cast<float>(n) / static_cast<float>(fadeOut);
        s.irL[s.irL.size() - 1 - n] *= f;
        s.irR[s.irR.size() - 1 - n] *= f;
    }
    s.info[10] = static_cast<float>(std::sqrt(0.5 * (energyOf(s.irL) + energyOf(s.irR)))); // nivel final (para teste)
    s.echogram.clear();
    s.echogram.shrink_to_fit();
    return total;
}

// 0 RT60 medio (500 Hz-1 kHz) s | 1 volume m3 | 2 distancia critica m | 3 fracao de raios que fogem |
// 4 nº de ecos discretos | 5 instante de transicao s | 6 nivel da reverberacao (RMS) | 7 area m2 |
// 8 RT60 a 125 Hz | 9 RT60 a 4 kHz | 10 nivel final da resposta | 11 RT60 real maximo (sem o limite de duracao)
AC_EXPORT(ac_sala_info) float ac_sala_info(int i) { return (i >= 0 && i < 12) ? S().info[i] : 0.0f; }
AC_EXPORT(ac_sala_ir) const float* ac_sala_ir(int channel) {
    Estado& s = S();
    return channel == 0 ? s.irL.data() : s.irR.data();
}
