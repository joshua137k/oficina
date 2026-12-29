#include "Binauralizer.h"
#include "../reverb/ReverbTailSynthesizer.h"
#include <cmath>
#include <algorithm>

namespace acoustics {

namespace {

float windowRMS(const std::vector<float>& buf, size_t start, size_t end) {
    start = std::min(start, buf.size());
    end = std::min(end, buf.size());
    if (end <= start) return 0.0f;
    double sum = 0.0;
    for (size_t i = start; i < end; ++i) sum += static_cast<double>(buf[i]) * buf[i];
    return static_cast<float>(std::sqrt(sum / static_cast<double>(end - start)));
}

// Convolui cada evento do echogram (antes de fadeEndTime) com o HRTF da sua direcao
// de chegada, com fade-out linear perto da transicao (mesma logica da versao mono).
void addEchogramHRTFImpulses(std::vector<float>& left, std::vector<float>& right,
                              const Echogram& echogram, const HRTFDatabase& hrtf,
                              int sampleRate, float fadeStartTime, float fadeEndTime) {
    for (const auto& event : echogram) {
        if (event.timeSeconds >= fadeEndTime) continue;
        size_t sampleIndex = static_cast<size_t>(event.timeSeconds * sampleRate);
        if (sampleIndex >= left.size()) continue;

        float totalEnergy = 0.0f;
        for (float e : event.energy) totalEnergy += e;
        float amplitude = std::sqrt(totalEnergy);

        if (event.timeSeconds > fadeStartTime) {
            float f = (event.timeSeconds - fadeStartTime) / (fadeEndTime - fadeStartTime);
            amplitude *= (1.0f - f);
        }
        if (amplitude <= 0.0f) continue;

        HRTFPair hrtfPair = hrtf.getInterpolated(event.arrivalDirection);
        size_t n = std::min(hrtfPair.left.size(), hrtfPair.right.size());
        for (size_t k = 0; k < n && sampleIndex + k < left.size(); ++k) {
            left[sampleIndex + k] += amplitude * hrtfPair.left[k];
            right[sampleIndex + k] += amplitude * hrtfPair.right[k];
        }
    }
}

} // namespace

Binauralizer::Result Binauralizer::render(const Echogram& echogram,
                                           const HRTFDatabase& hrtf,
                                           const std::array<float, kNumBands>& rt60ForSynthesis,
                                           const std::array<float, kNumBands>& energyAtTransition,
                                           float transitionTime,
                                           float totalDuration,
                                           float crossfadeSeconds,
                                           const Config& config) {
    Result result;
    size_t totalSamples = static_cast<size_t>(totalDuration * config.sampleRate);
    result.left.assign(totalSamples, 0.0f);
    result.right.assign(totalSamples, 0.0f);

    float tailStartTime = std::max(0.0f, transitionTime - crossfadeSeconds);

    // --- Early: convolucao por direcao com o HRTF ---
    addEchogramHRTFImpulses(result.left, result.right, echogram, hrtf, config.sampleRate,
                             tailStartTime, tailStartTime + crossfadeSeconds);

    // --- Cauda: dois sinais decorrelacionados (L/R com seeds diferentes) ---
    ReverbTailSynthesizer::Config tailConfigL;
    tailConfigL.sampleRate = config.sampleRate;
    tailConfigL.seed = config.seedLeft;
    ReverbTailSynthesizer::Config tailConfigR;
    tailConfigR.sampleRate = config.sampleRate;
    tailConfigR.seed = config.seedRight;

    float tailDuration = totalDuration - tailStartTime;
    std::vector<float> tailL = ReverbTailSynthesizer::synthesize(rt60ForSynthesis, energyAtTransition, tailDuration, tailConfigL);
    std::vector<float> tailR = ReverbTailSynthesizer::synthesize(rt60ForSynthesis, energyAtTransition, tailDuration, tailConfigR);

    // --- Calibracao por medicao direta de RMS (mesma tecnica da Fase 2, agora para os 2 canais) ---
    size_t matchWindowSamples = static_cast<size_t>(0.02f * config.sampleRate);
    size_t tailStartSample = static_cast<size_t>(tailStartTime * config.sampleRate);
    size_t windowStart = (tailStartSample > matchWindowSamples) ? tailStartSample - matchWindowSamples : 0;

    float earlyRmsL = windowRMS(result.left, windowStart, tailStartSample);
    float earlyRmsR = windowRMS(result.right, windowStart, tailStartSample);
    float earlyRefRms = std::sqrt((earlyRmsL * earlyRmsL + earlyRmsR * earlyRmsR) * 0.5f);

    float tailRmsL = windowRMS(tailL, 0, matchWindowSamples);
    float tailRmsR = windowRMS(tailR, 0, matchWindowSamples);
    float tailRefRms = std::sqrt((tailRmsL * tailRmsL + tailRmsR * tailRmsR) * 0.5f);

    if (tailRefRms > 1e-8f && earlyRefRms > 1e-8f) {
        float calibration = earlyRefRms / tailRefRms;
        for (float& s : tailL) s *= calibration;
        for (float& s : tailR) s *= calibration;
    }

    // Fade-in da cauda.
    size_t fadeInSamples = static_cast<size_t>(crossfadeSeconds * config.sampleRate);
    for (size_t n = 0; n < std::min(fadeInSamples, tailL.size()); ++n) {
        float f = static_cast<float>(n) / static_cast<float>(fadeInSamples);
        tailL[n] *= f;
        tailR[n] *= f;
    }

    // --- Combinar ---
    for (size_t n = 0; n < tailL.size() && tailStartSample + n < result.left.size(); ++n) {
        result.left[tailStartSample + n] += tailL[n];
        result.right[tailStartSample + n] += tailR[n];
    }

    // --- Normalizar (usando o pico dos DOIS canais, para preservar diferencas interaurais) ---
    float peak = 0.0f;
    for (float s : result.left) peak = std::max(peak, std::fabs(s));
    for (float s : result.right) peak = std::max(peak, std::fabs(s));
    if (peak > 1e-6f) {
        float invPeak = 1.0f / (peak * 1.05f);
        for (float& s : result.left) s *= invPeak;
        for (float& s : result.right) s *= invPeak;
    }

    return result;
}

} // namespace acoustics
