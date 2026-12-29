#include <catch2/catch_test_macros.hpp>
#include "engine/ResonantObject.h"
#include <cmath>

using namespace acoustics;

namespace {
// Simula 'seconds' segundos de excitacao senoidal a 'driveFreqHz' e devolve
// o objeto apos a simulacao (para inspecionar shattered, x, etc.).
ResonantObject simulate(float resonantFreqHz, float driveFreqHz, float amplitude, float seconds) {
    ResonantObject obj;
    obj.resonantFreqHz = resonantFreqHz;
    float dt = 1.0f / 44100.0f;
    int steps = static_cast<int>(seconds / dt);
    for (int i = 0; i < steps; ++i) {
        float t = i * dt;
        float forcing = amplitude * std::sin(2.0f * 3.14159265f * driveFreqHz * t);
        obj.update(forcing, dt);
        if (obj.shattered) break;
    }
    return obj;
}
}

TEST_CASE("Excitar exatamente na frequencia de ressonancia parte o objeto", "[resonance]") {
    auto obj = simulate(440.0f, 440.0f, 1.0f, 3.0f);
    REQUIRE(obj.shattered);
}

TEST_CASE("Excitar longe da frequencia de ressonancia NAO parte o objeto", "[resonance]") {
    auto obj = simulate(440.0f, 300.0f, 1.0f, 5.0f);
    REQUIRE_FALSE(obj.shattered);
}

TEST_CASE("Quanto mais perto da ressonancia, mais rapido acumula amplitude", "[resonance]") {
    // Mede a amplitude (nao deixando partir - threshold alto) apos um tempo fixo,
    // para varias frequencias de excitacao, e confirma que o pico esta em 440Hz.
    auto amplitudeAfter = [](float driveFreqHz) {
        ResonantObject obj;
        obj.resonantFreqHz = 440.0f;
        obj.shatterThreshold = 1e9f; // nunca parte, so queremos medir a amplitude
        float dt = 1.0f / 44100.0f;
        int steps = static_cast<int>(1.5f / dt);
        float maxAbs = 0.0f;
        for (int i = 0; i < steps; ++i) {
            float t = i * dt;
            float forcing = std::sin(2.0f * 3.14159265f * driveFreqHz * t);
            obj.update(forcing, dt);
            maxAbs = std::max(maxAbs, std::fabs(obj.x));
        }
        return maxAbs;
    };

    float ampAtResonance = amplitudeAfter(440.0f);
    float ampOff20pct = amplitudeAfter(440.0f * 1.2f);
    float ampOff50pct = amplitudeAfter(440.0f * 1.5f);

    REQUIRE(ampAtResonance > ampOff20pct);
    REQUIRE(ampOff20pct > ampOff50pct);
}

TEST_CASE("Objeto silencioso (forcing=0) nunca parte", "[resonance]") {
    ResonantObject obj;
    float dt = 1.0f / 44100.0f;
    for (int i = 0; i < 44100 * 2; ++i) obj.update(0.0f, dt);
    REQUIRE_FALSE(obj.shattered);
    REQUIRE(obj.x == 0.0f);
}

TEST_CASE("reset() limpa o estado apos partir", "[resonance]") {
    auto obj = simulate(440.0f, 440.0f, 1.0f, 3.0f);
    REQUIRE(obj.shattered);
    obj.reset();
    REQUIRE_FALSE(obj.shattered);
    REQUIRE(obj.x == 0.0f);
    REQUIRE(obj.v == 0.0f);
}
