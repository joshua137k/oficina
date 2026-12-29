#include "DecayAnalysis.h"
#include <cmath>
#include <algorithm>

namespace acoustics {

BandDecayCurve DecayAnalysis::binEnergy(const Echogram& echogram, float binSizeSeconds, float maxTime) {
    int numBins = static_cast<int>(maxTime / binSizeSeconds) + 1;
    BandDecayCurve curve(numBins);
    for (int i = 0; i < numBins; ++i) {
        curve[i].timeCenter = (static_cast<float>(i) + 0.5f) * binSizeSeconds;
    }

    for (const auto& event : echogram) {
        int idx = static_cast<int>(event.timeSeconds / binSizeSeconds);
        if (idx < 0 || idx >= numBins) continue;
        for (int b = 0; b < kNumBands; ++b) curve[idx].energy[b] += event.energy[b];
        curve[idx].count += 1;
    }
    return curve;
}

std::array<float, kNumBands> DecayAnalysis::estimateRT60(const BandDecayCurve& curve, int minCount) {
    std::array<float, kNumBands> rt60{};

    for (int b = 0; b < kNumBands; ++b) {
        // Regressao linear simples: y = 10*log10(energia) vs x = tempo, so com bins fiaveis.
        double sumX = 0, sumY = 0, sumXY = 0, sumXX = 0;
        int n = 0;
        for (const auto& bin : curve) {
            if (bin.count < minCount || bin.energy[b] <= 0.0f) continue;
            double x = bin.timeCenter;
            double y = 10.0 * std::log10(static_cast<double>(bin.energy[b]));
            sumX += x; sumY += y; sumXY += x * y; sumXX += x * x;
            ++n;
        }

        if (n < 2) {
            rt60[b] = 0.0f; // dados insuficientes - o chamador deve usar Sabine como fallback
            continue;
        }

        double denom = (n * sumXX - sumX * sumX);
        if (std::fabs(denom) < 1e-9) { rt60[b] = 0.0f; continue; }

        double slope = (n * sumXY - sumX * sumY) / denom; // dB por segundo (negativo)
        if (slope >= -1e-6) { rt60[b] = 0.0f; continue; }  // declive nao-negativo, sem decaimento valido

        rt60[b] = static_cast<float>(-60.0 / slope);
    }
    return rt60;
}

float DecayAnalysis::findTransitionTime(const BandDecayCurve& curve, int minCount) {
    float lastReliableTime = 0.0f;
    for (const auto& bin : curve) {
        if (bin.count >= minCount) lastReliableTime = bin.timeCenter;
    }
    return lastReliableTime;
}

std::array<float, kNumBands> DecayAnalysis::energyAtTime(const BandDecayCurve& curve, float time) {
    std::array<float, kNumBands> result{};
    if (curve.empty()) return result;

    // Encontra o bin mais proximo do instante pedido (sem interpolacao fina - suficiente
    // para o proposito de arrancar a cauda sintetizada com um nivel de energia plausivel).
    size_t closestIdx = 0;
    float closestDist = std::fabs(curve[0].timeCenter - time);
    for (size_t i = 1; i < curve.size(); ++i) {
        float d = std::fabs(curve[i].timeCenter - time);
        if (d < closestDist) { closestDist = d; closestIdx = i; }
    }
    return curve[closestIdx].energy;
}

} // namespace acoustics
