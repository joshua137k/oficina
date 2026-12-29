#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "engine/DynamicRenderer.h"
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
}

TEST_CASE("DynamicRenderer produz saida sem NaN/Inf e do tamanho esperado", "[dynamic]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    std::mt19937 rng(1);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    std::vector<float> dry(sampleRate); // 1s de ruido branco
    for (auto& s : dry) s = dist(rng);

    auto sourcePos = [](float t) { return Vec3(2.0f * std::sin(t), 0.0f, -2.0f * std::cos(t)); };
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;

    auto [left, right] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config);

    REQUIRE(left.size() >= dry.size());
    REQUIRE(right.size() == left.size());
    for (float s : left) REQUIRE(std::isfinite(s));
    for (float s : right) REQUIRE(std::isfinite(s));
}

TEST_CASE("Fonte em movimento circular: dominancia L/R muda com o tempo", "[dynamic]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    std::mt19937 rng(2);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    float period = 2.0f; // segundos por revolucao completa
    std::vector<float> dry(sampleRate * 2); // 2s = 1 revolucao completa
    for (auto& s : dry) s = dist(rng);

    // Percurso circular: t=0 fonte a frente, t=period/4 fonte a direita,
    // t=period/2 fonte atras, t=3*period/4 fonte a esquerda.
    auto sourcePos = [period](float t) {
        float angle = 2.0f * 3.14159265f * t / period;
        return Vec3(2.0f * std::sin(angle), 0.0f, -2.0f * std::cos(angle));
    };
    auto headOri = [](float) { return HeadOrientation{}; };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;

    auto [left, right] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, headOri, config);

    // Perto de t=period/4 (fonte a direita): canal direito deve dominar.
    size_t idxRight = static_cast<size_t>((period / 4.0f) * sampleRate);
    float rmsL_whenRight = rms(left, idxRight - 2000, idxRight + 2000);
    float rmsR_whenRight = rms(right, idxRight - 2000, idxRight + 2000);
    REQUIRE(rmsR_whenRight > rmsL_whenRight);

    // Perto de t=3*period/4 (fonte a esquerda): canal esquerdo deve dominar.
    size_t idxLeft = static_cast<size_t>((3.0f * period / 4.0f) * sampleRate);
    float rmsL_whenLeft = rms(left, idxLeft - 2000, idxLeft + 2000);
    float rmsR_whenLeft = rms(right, idxLeft - 2000, idxLeft + 2000);
    REQUIRE(rmsL_whenLeft > rmsR_whenLeft);
}

TEST_CASE("Head-tracking perfeito mantem a fonte sempre a frente (L/R mais equilibrado)", "[dynamic]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    std::mt19937 rng(3);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
    int sampleRate = 44100;
    float period = 2.0f;
    std::vector<float> dry(sampleRate * 2);
    for (auto& s : dry) s = dist(rng);

    auto sourcePos = [period](float t) {
        float angle = 2.0f * 3.14159265f * t / period;
        return Vec3(2.0f * std::sin(angle), 0.0f, -2.0f * std::cos(angle));
    };
    auto noTracking = [](float) { return HeadOrientation{}; };
    auto perfectTracking = [period](float t) {
        float azimuthDeg = 360.0f * t / period;
        return HeadOrientation{azimuthDeg, 0.0f};
    };

    DynamicRenderConfig config;
    config.sampleRate = sampleRate;

    auto [leftNoTrack, rightNoTrack] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, noTracking, config);
    auto [leftTrack, rightTrack] = DynamicRenderer::renderMovingDirectSound(
        dry, Vec3(0, 0, 0), hrtf, sourcePos, perfectTracking, config);

    // Com head-tracking perfeito, a fonte esta sempre "a frente" - a diferenca
    // L/R media ao longo do tempo todo deve ser MENOR do que sem tracking
    // (sem tracking, a fonte passa por esquerda/direita, criando muito mais
    // diferenca L/R nalgumas alturas).
    auto meanAbsLRDiff = [](const std::vector<float>& l, const std::vector<float>& r) {
        double sum = 0.0;
        size_t n = std::min(l.size(), r.size());
        size_t win = 2000;
        int count = 0;
        for (size_t i = 0; i + win < n; i += win) {
            float rl = rms(l, i, i + win);
            float rr = rms(r, i, i + win);
            sum += std::fabs(rl - rr);
            ++count;
        }
        return count > 0 ? sum / count : 0.0;
    };

    double diffNoTrack = meanAbsLRDiff(leftNoTrack, rightNoTrack);
    double diffTrack = meanAbsLRDiff(leftTrack, rightTrack);

    REQUIRE(diffTrack < diffNoTrack);
}
