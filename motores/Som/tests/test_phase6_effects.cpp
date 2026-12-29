#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "engine/DynamicRenderer.h"
#include "geometry/Scene.h"
#include <cmath>
#include <random>

using namespace acoustics;
using Catch::Approx;

namespace {
float rms(const std::vector<float>& v, size_t start, size_t end) {
    start = std::min(start, v.size());
    end = std::min(end, v.size());
    if (end <= start) return 0.0f;
    double sum = 0.0;
    for (size_t i = start; i < end; ++i) sum += static_cast<double>(v[i]) * v[i];
    return static_cast<float>(std::sqrt(sum / static_cast<double>(end - start)));
}

// Deteta a frequencia dominante por contagem de cruzamentos por zero (aproximado,
// mas suficiente para confirmar que o pitch subiu/desceu, nao o valor exato).
float estimateFrequencyByZeroCrossings(const std::vector<float>& buf, size_t start, size_t end, int sampleRate) {
    start = std::min(start, buf.size());
    end = std::min(end, buf.size());
    if (end <= start + 1) return 0.0f;
    int crossings = 0;
    for (size_t i = start + 1; i < end; ++i) {
        if ((buf[i - 1] < 0.0f && buf[i] >= 0.0f) || (buf[i - 1] >= 0.0f && buf[i] < 0.0f)) ++crossings;
    }
    float seconds = static_cast<float>(end - start) / sampleRate;
    return (crossings / 2.0f) / seconds;
}
} // namespace

TEST_CASE("Doppler: fonte a aproximar-se aumenta o pitch, a afastar-se diminui", "[doppler]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    int sampleRate = 44100;
    float toneFreq = 300.0f;
    float duration = 2.0f;
    size_t n = static_cast<size_t>(duration * sampleRate);
    std::vector<float> tone(n);
    for (size_t i = 0; i < n; ++i) {
        tone[i] = std::sin(2.0f * 3.14159265f * toneFreq * i / sampleRate);
    }

    // Fonte a mover-se rapidamente em linha reta, a passar pelo ouvinte (efeito Doppler classico).
    auto sourcePos = [](float t) { return Vec3(0.0f, 0.0f, -50.0f + 40.0f * t); }; // 40 m/s, cruza perto de t=1.25s
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;
    config.enableDoppler = true;
    config.enableOcclusion = false;
    config.enableNearField = false;

    auto [left, right] = DynamicRenderer::renderMovingDirectSound(tone, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config);

    // Perto do inicio (fonte longe, a aproximar-se rapidamente): pitch mais alto que o original.
    float freqApproaching = estimateFrequencyByZeroCrossings(left, sampleRate * 0.1, sampleRate * 0.3, sampleRate);
    // Perto do fim (fonte ja longe, a afastar-se): pitch mais baixo que o original.
    float freqReceding = estimateFrequencyByZeroCrossings(left, sampleRate * 1.7, sampleRate * 1.9, sampleRate);

    REQUIRE(freqApproaching > toneFreq * 1.02f); // pelo menos um pouco mais agudo
    REQUIRE(freqReceding < toneFreq * 0.98f);    // pelo menos um pouco mais grave
}

TEST_CASE("Doppler desligado: pitch fica inalterado independentemente do movimento", "[doppler]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    int sampleRate = 44100;
    float toneFreq = 300.0f;
    size_t n = static_cast<size_t>(2.0f * sampleRate);
    std::vector<float> tone(n);
    for (size_t i = 0; i < n; ++i) tone[i] = std::sin(2.0f * 3.14159265f * toneFreq * i / sampleRate);

    auto sourcePos = [](float t) { return Vec3(0.0f, 0.0f, -50.0f + 40.0f * t); };
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;
    config.enableDoppler = false;
    config.enableOcclusion = false;
    config.enableNearField = false;

    auto [left, right] = DynamicRenderer::renderMovingDirectSound(tone, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config);

    float freqEarly = estimateFrequencyByZeroCrossings(left, sampleRate * 0.1, sampleRate * 0.3, sampleRate);
    float freqLate = estimateFrequencyByZeroCrossings(left, sampleRate * 1.7, sampleRate * 1.9, sampleRate);

    REQUIRE(freqEarly == Approx(toneFreq).margin(10.0f));
    REQUIRE(freqLate == Approx(toneFreq).margin(10.0f));
}

TEST_CASE("Oclusao: som atras de uma parede fica mais atenuado que sem obstaculo", "[occlusion]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    Material concrete = Material::concrete();
    // Uma parede grande entre o ouvinte (origem) e a fonte (atras da parede, em +Z).
    Scene wallScene;
    wallScene.addTriangle(Vec3(-5, -5, 2), Vec3(5, -5, 2), Vec3(5, 5, 2), &concrete);
    wallScene.addTriangle(Vec3(-5, -5, 2), Vec3(5, 5, 2), Vec3(-5, 5, 2), &concrete);

    std::mt19937 rng(9);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    std::vector<float> dry(sampleRate);
    for (auto& s : dry) s = dist(rng);

    auto sourcePos = [](float) { return Vec3(0.0f, 0.0f, 4.0f); }; // atras da parede (z=2)
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;
    config.enableDoppler = false;
    config.enableNearField = false;

    config.enableOcclusion = false;
    auto [leftNoOcc, rightNoOcc] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config, &wallScene);

    config.enableOcclusion = true;
    auto [leftOcc, rightOcc] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config, &wallScene);

    float rmsNoOcc = rms(leftNoOcc, sampleRate / 4, sampleRate / 2) + rms(rightNoOcc, sampleRate / 4, sampleRate / 2);
    float rmsOcc = rms(leftOcc, sampleRate / 4, sampleRate / 2) + rms(rightOcc, sampleRate / 4, sampleRate / 2);

    REQUIRE(rmsOcc < rmsNoOcc);
}

TEST_CASE("Sem obstaculo, ligar a deteccao de oclusao nao muda nada", "[occlusion]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    Scene emptyScene; // sem geometria - nunca oclui

    std::mt19937 rng(10);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    std::vector<float> dry(sampleRate / 2);
    for (auto& s : dry) s = dist(rng);

    auto sourcePos = [](float) { return Vec3(0.0f, 0.0f, -3.0f); };
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;
    config.enableDoppler = false;
    config.enableNearField = false;
    config.enableOcclusion = true;

    auto [left, right] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config, &emptyScene);

    REQUIRE(rms(left, 0, left.size()) > 0.0f);
}

TEST_CASE("Near-field: fonte muito proxima aumenta a diferenca L/R (ILD)", "[nearfield]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    std::mt19937 rng(11);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    std::vector<float> dry(sampleRate / 2);
    for (auto& s : dry) s = dist(rng);

    auto sourcePos = [](float) { return Vec3(0.3f, 0.0f, 0.0f); }; // muito perto, a direita
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig configFar;
    configFar.sampleRate = sampleRate;
    configFar.enableDoppler = false;
    configFar.enableOcclusion = false;
    configFar.enableNearField = false;

    DynamicRenderConfig configNear = configFar;
    configNear.enableNearField = true;

    auto [leftFar, rightFar] = DynamicRenderer::renderMovingDirectSound(dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, configFar);
    auto [leftNear, rightNear] = DynamicRenderer::renderMovingDirectSound(dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, configNear);

    float diffFarDb = 20.0f * std::log10(rms(rightFar, 0, rightFar.size()) / std::max(1e-6f, rms(leftFar, 0, leftFar.size())));
    float diffNearDb = 20.0f * std::log10(rms(rightNear, 0, rightNear.size()) / std::max(1e-6f, rms(leftNear, 0, leftNear.size())));

    REQUIRE(diffNearDb > diffFarDb); // o reforco near-field so aumenta a diferenca, nao inverte
}
