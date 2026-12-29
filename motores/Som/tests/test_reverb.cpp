#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "reverb/DecayAnalysis.h"
#include "reverb/ReverbTailSynthesizer.h"
#include "geometry/Scene.h"
#include <cmath>

using namespace acoustics;
using Catch::Approx;

// Constrói um echogram sintético com decaimento exponencial conhecido, para validar
// que o DecayAnalysis consegue recuperar o RT60 correto a partir dos dados.
static Echogram makeSyntheticDecayEchogram(float rt60Seconds, float durationSeconds,
                                            float eventsPerSecond, int band) {
    Echogram echogram;
    float decayRate = 13.815511f / rt60Seconds; // ln(10^6): -60dB em ENERGIA == fator 1e-6
    int numEvents = static_cast<int>(durationSeconds * eventsPerSecond);
    for (int i = 0; i < numEvents; ++i) {
        float t = (static_cast<float>(i) / eventsPerSecond);
        EchogramEvent e;
        e.timeSeconds = t;
        e.bounces = i;
        e.energy.fill(0.0f);
        // Energia inicial = 1.0, decai exponencialmente: E(t) = exp(-decayRate * t).
        e.energy[band] = std::exp(-decayRate * t);
        echogram.push_back(e);
    }
    return echogram;
}

TEST_CASE("DecayAnalysis recupera RT60 correto de um decaimento sintetico conhecido", "[decay]") {
    const float trueRT60 = 0.8f;
    Echogram echogram = makeSyntheticDecayEchogram(trueRT60, /*duration=*/1.2f, /*eventsPerSecond=*/2000.0f, /*band=*/2);

    BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, 1.2f);
    auto rt60 = DecayAnalysis::estimateRT60(curve, /*minCount=*/5);

    REQUIRE(rt60[2] == Approx(trueRT60).margin(0.05f)); // tolerancia de 50ms - regressao nunca e perfeita
}

TEST_CASE("DecayAnalysis: bandas sem eventos suficientes devolvem 0 (fallback)", "[decay]") {
    Echogram echogram; // vazio
    BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, 1.0f);
    auto rt60 = DecayAnalysis::estimateRT60(curve, 5);
    for (float r : rt60) REQUIRE(r == Approx(0.0f));
}

TEST_CASE("findTransitionTime encontra o ultimo bin com contagem suficiente", "[decay]") {
    Echogram echogram = makeSyntheticDecayEchogram(0.5f, 1.0f, 1000.0f, 0);
    BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, 1.0f);
    float transition = DecayAnalysis::findTransitionTime(curve, 5);
    // Com 1000 eventos/s e bins de 10ms, cada bin tem ~10 eventos - deve encontrar transicao perto do fim.
    REQUIRE(transition > 0.5f);
}

TEST_CASE("Scene::sabineRT60PerBand da valores positivos e plausiveis para uma sala shoebox", "[scene][sabine]") {
    Material mat = Material::concrete();
    Scene scene = Scene::makeShoeboxRoom(6.0f, 3.0f, 4.0f, &mat, &mat, &mat);

    auto rt60 = scene.sabineRT60PerBand();
    for (float r : rt60) {
        REQUIRE(r > 0.0f);
        REQUIRE(r < 30.0f); // sanity check - nao deve dar valores absurdos
    }
}

TEST_CASE("Scene::enclosedVolume da o volume correto para uma shoebox", "[scene][volume]") {
    Material mat = Material::concrete();
    Scene scene = Scene::makeShoeboxRoom(6.0f, 3.0f, 4.0f, &mat, &mat, &mat);
    REQUIRE(scene.enclosedVolume() == Approx(6.0f * 3.0f * 4.0f).margin(0.01f));
}

TEST_CASE("ReverbTailSynthesizer produz um sinal que decai ao longo do tempo", "[reverb]") {
    std::array<float, kNumBands> rt60{};
    rt60.fill(0.3f);
    std::array<float, kNumBands> initialEnergy{};
    initialEnergy.fill(1.0f);

    ReverbTailSynthesizer::Config config;
    config.sampleRate = 16000; // mais baixo para o teste correr rapido
    std::vector<float> tail = ReverbTailSynthesizer::synthesize(rt60, initialEnergy, 0.6f, config);

    REQUIRE(tail.size() == static_cast<size_t>(0.6f * 16000));

    // RMS na primeira decima parte do sinal deve ser maior que na ultima decima parte
    // (o sinal tem de decair, nao pode manter energia constante nem crescer).
    auto rms = [](const std::vector<float>& v, size_t start, size_t end) {
        double sum = 0.0;
        for (size_t i = start; i < end; ++i) sum += static_cast<double>(v[i]) * v[i];
        return std::sqrt(sum / static_cast<double>(end - start));
    };

    size_t n = tail.size();
    float rmsStart = static_cast<float>(rms(tail, 0, n / 10));
    float rmsEnd = static_cast<float>(rms(tail, n - n / 10, n));

    REQUIRE(rmsStart > rmsEnd);
    REQUIRE(rmsEnd >= 0.0f);
}

TEST_CASE("ReverbTailSynthesizer com RT60 zero nao produz NaN/Inf", "[reverb]") {
    std::array<float, kNumBands> rt60{}; // tudo 0 - nenhuma banda deve ser sintetizada
    std::array<float, kNumBands> initialEnergy{};
    initialEnergy.fill(1.0f);

    std::vector<float> tail = ReverbTailSynthesizer::synthesize(rt60, initialEnergy, 0.2f, ReverbTailSynthesizer::Config{});
    for (float s : tail) {
        REQUIRE(std::isfinite(s));
        REQUIRE(s == Approx(0.0f)); // sem RT60 valido, a saida deve ficar a zero
    }
}
