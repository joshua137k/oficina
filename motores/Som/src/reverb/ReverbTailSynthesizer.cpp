#include "ReverbTailSynthesizer.h"
#include "../dsp/BiquadFilter.h"
#include <random>
#include <cmath>
#include <algorithm>

namespace acoustics {

std::vector<float> ReverbTailSynthesizer::synthesize(const std::array<float, kNumBands>& rt60PerBand,
                                                       const std::array<float, kNumBands>& initialEnergyPerBand,
                                                       float durationSeconds,
                                                       const Config& config) {
    size_t numSamples = static_cast<size_t>(std::max(0.0f, durationSeconds) * config.sampleRate);
    std::vector<float> output(numSamples, 0.0f);
    if (numSamples == 0) return output;

    std::mt19937 rng(config.seed);
    std::uniform_real_distribution<float> whiteNoise(-1.0f, 1.0f);

    constexpr float kLn10Over20 = 0.11512925465f; // ln(10)/20, para converter dB em amplitude
    // Decaimento de amplitude (nao de energia): -60dB de energia == -60dB tambem em amplitude
    // ao longo do mesmo tempo (dB e definido igual para os dois, so a formula em termos
    // lineares e que difere - aqui usamos diretamente a definicao em dB, por isso e igual).

    for (int b = 0; b < kNumBands; ++b) {
        float rt60 = rt60PerBand[b];
        if (rt60 <= 1e-4f) continue; // banda sem informacao de decaimento valida, ignora

        BiquadFilter filter;
        filter.setBandpass(kOctaveBands[b], static_cast<float>(config.sampleRate), config.bandQ);

        std::vector<float> bandBuffer(numSamples);
        for (size_t n = 0; n < numSamples; ++n) {
            bandBuffer[n] = filter.process(whiteNoise(rng));
        }

        // Normaliza a energia do ruido filtrado (RMS) para depois aplicar o envelope
        // com a escala fisica correta, independentemente do ganho do filtro nesta banda.
        double sumSq = 0.0;
        for (float s : bandBuffer) sumSq += static_cast<double>(s) * s;
        float rms = static_cast<float>(std::sqrt(sumSq / std::max<size_t>(1, numSamples)));
        if (rms < 1e-8f) continue;

        float startAmplitude = std::sqrt(std::max(0.0f, initialEnergyPerBand[b]));
        // Taxa de decaimento em amplitude: -60dB ao longo de rt60 segundos.
        float decayRatePerSecond = 60.0f * kLn10Over20 / rt60; // em nats/segundo (para exp())

        for (size_t n = 0; n < numSamples; ++n) {
            float t = static_cast<float>(n) / static_cast<float>(config.sampleRate);
            float envelope = startAmplitude * std::exp(-decayRatePerSecond * t);
            output[n] += (bandBuffer[n] / rms) * envelope;
        }
    }

    return output;
}

} // namespace acoustics
