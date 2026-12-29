#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "hrtf/HRTFDatabase.h"
#include "audio/WavFile.h"
#include <cmath>
#include <string>

using namespace acoustics;
using Catch::Approx;

namespace {
float rms(const std::vector<float>& v) {
    double sum = 0.0;
    for (float s : v) sum += static_cast<double>(s) * s;
    return static_cast<float>(std::sqrt(sum / std::max<size_t>(1, v.size())));
}
}

TEST_CASE("HRTFDatabase carrega o dataset MIT KEMAR compact bundled", "[hrtf]") {
    HRTFDatabase hrtf;
    bool loaded = hrtf.loadFromDirectory(HRTF_DATA_DIR);
    REQUIRE(loaded);
    REQUIRE(hrtf.isLoaded());
    // 368 ficheiros WAV no dataset bundled (ver assets/hrtf/mit_kemar_compact).
    REQUIRE(hrtf.measurementCount() == 368);
}

TEST_CASE("directionToAngles da azimute/elevacao plausiveis para direcoes cardeais", "[hrtf]") {
    // Frente: -Z -> azimute 0.
    auto front = directionToAngles(Vec3(0, 0, -1));
    REQUIRE(front.azimuthDeg == Approx(0.0f).margin(0.5f));
    REQUIRE(front.elevationDeg == Approx(0.0f).margin(0.5f));

    // Direita: +X -> azimute 90.
    auto right = directionToAngles(Vec3(1, 0, 0));
    REQUIRE(right.azimuthDeg == Approx(90.0f).margin(0.5f));

    // Tras: +Z -> azimute 180.
    auto back = directionToAngles(Vec3(0, 0, 1));
    REQUIRE(back.azimuthDeg == Approx(180.0f).margin(0.5f));

    // Cima: +Y -> elevacao 90.
    auto up = directionToAngles(Vec3(0, 1, 0));
    REQUIRE(up.elevationDeg == Approx(90.0f).margin(0.5f));
}

TEST_CASE("getInterpolated num ponto exato da grelha bate com a medicao original", "[hrtf]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    // H0e000a.wav = elevacao 0, azimute 0 = frente exata (ponto da grelha, sem interpolacao real).
    std::vector<std::vector<float>> channels;
    int sr = 0;
    REQUIRE(WavFile::read(std::string(HRTF_DATA_DIR) + "/elev0/H0e000a.wav", channels, sr));

    HRTFPair result = hrtf.getInterpolated(Vec3(0, 0, -1));
    REQUIRE(result.left.size() == channels[0].size());

    // Deve ser (quase) identico - float PCM16 arredondado, margem pequena.
    float maxDiff = 0.0f;
    for (size_t i = 0; i < result.left.size(); ++i) {
        maxDiff = std::max(maxDiff, std::fabs(result.left[i] - channels[0][i]));
    }
    REQUIRE(maxDiff < 0.01f);
}

TEST_CASE("Som vindo da direita tem mais energia no canal direito", "[hrtf]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    HRTFPair fromRight = hrtf.getInterpolated(Vec3(1, 0, 0)); // azimute 90
    float rmsLeft = rms(fromRight.left);
    float rmsRight = rms(fromRight.right);

    // O ouvido direito, mais proximo da fonte, deve captar mais energia (ILD).
    REQUIRE(rmsRight > rmsLeft);
}

TEST_CASE("Simetria esquerda/direita: som da esquerda e o espelho do som da direita", "[hrtf]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    HRTFPair fromRight = hrtf.getInterpolated(Vec3(1, 0, 0));
    HRTFPair fromLeft = hrtf.getInterpolated(Vec3(-1, 0, 0));

    REQUIRE(fromLeft.left.size() == fromRight.right.size());
    float maxDiffSwapped = 0.0f;
    for (size_t i = 0; i < fromLeft.left.size(); ++i) {
        maxDiffSwapped = std::max(maxDiffSwapped, std::fabs(fromLeft.left[i] - fromRight.right[i]));
    }
    REQUIRE(maxDiffSwapped < 0.01f);
}

TEST_CASE("Direcoes fora do intervalo de elevacao medido nao crasham (clamp)", "[hrtf]") {
    HRTFDatabase hrtf;
    REQUIRE(hrtf.loadFromDirectory(HRTF_DATA_DIR));

    // Diretamente para baixo: elevacao -90, fora do minimo medido (-40) - deve clampar, nao crashar.
    HRTFPair down = hrtf.getInterpolated(Vec3(0, -1, 0));
    REQUIRE_FALSE(down.left.empty());
    REQUIRE_FALSE(down.right.empty());
}
