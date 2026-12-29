#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "audio/AudioFile.h"
#include <cmath>

using namespace acoustics;
using Catch::Approx;

TEST_CASE("toMono com um canal devolve o mesmo canal", "[audiofile]") {
    std::vector<std::vector<float>> channels = {{0.1f, 0.2f, 0.3f}};
    auto mono = AudioFile::toMono(channels);
    REQUIRE(mono.size() == 3);
    REQUIRE(mono[0] == Approx(0.1f));
    REQUIRE(mono[2] == Approx(0.3f));
}

TEST_CASE("toMono com dois canais faz a media", "[audiofile]") {
    std::vector<std::vector<float>> channels = {{1.0f, 0.0f}, {0.0f, 1.0f}};
    auto mono = AudioFile::toMono(channels);
    REQUIRE(mono.size() == 2);
    REQUIRE(mono[0] == Approx(0.5f));
    REQUIRE(mono[1] == Approx(0.5f));
}

TEST_CASE("resampleLinear com taxas iguais devolve o mesmo sinal", "[audiofile]") {
    std::vector<float> input = {0.1f, 0.2f, 0.3f, 0.4f};
    auto out = AudioFile::resampleLinear(input, 44100, 44100);
    REQUIRE(out.size() == input.size());
    for (size_t i = 0; i < input.size(); ++i) REQUIRE(out[i] == Approx(input[i]));
}

TEST_CASE("resampleLinear upsample duplica aproximadamente o numero de amostras", "[audiofile]") {
    std::vector<float> input(1000, 0.0f);
    for (size_t i = 0; i < input.size(); ++i) input[i] = std::sin(0.1f * i);
    auto out = AudioFile::resampleLinear(input, 22050, 44100);
    REQUIRE(out.size() == Approx(input.size() * 2).margin(2));
}

TEST_CASE("resampleLinear downsample reduz para metade aproximadamente", "[audiofile]") {
    std::vector<float> input(1000, 0.5f);
    auto out = AudioFile::resampleLinear(input, 44100, 22050);
    REQUIRE(out.size() == Approx(input.size() / 2).margin(2));
    for (float s : out) REQUIRE(s == Approx(0.5f).margin(1e-4f));
}
