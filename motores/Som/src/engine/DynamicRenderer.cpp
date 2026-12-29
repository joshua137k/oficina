#include "DynamicRenderer.h"
#include "../math/Ray.h"
#include <cmath>
#include <algorithm>

namespace acoustics {

namespace {

// Leitura interpolada linearmente de um buffer numa posicao fracionaria (para o
// resample de Doppler). Fora dos limites, clampa (silencio implicito nas pontas).
float sampleLinear(const std::vector<float>& buf, float idx) {
    if (buf.empty()) return 0.0f;
    if (idx <= 0.0f) return buf.front();
    if (idx >= static_cast<float>(buf.size() - 1)) return buf.back();
    size_t i0 = static_cast<size_t>(idx);
    size_t i1 = i0 + 1;
    float frac = idx - static_cast<float>(i0);
    return buf[i0] * (1.0f - frac) + buf[i1] * frac;
}

// Distancia fonte->ouvinte usada so para a diferenca finita do Doppler.
float distanceAt(const std::function<Vec3(float)>& sourcePositionAtTime, const Vec3& listenerPos, float t) {
    return (sourcePositionAtTime(t) - listenerPos).length();
}

} // namespace

std::pair<std::vector<float>, std::vector<float>> DynamicRenderer::renderMovingDirectSound(
    const std::vector<float>& dry,
    const Vec3& listenerPosition,
    const HRTFDatabase& hrtf,
    const std::function<Vec3(float)>& sourcePositionAtTime,
    const std::function<HeadOrientation(float)>& headOrientationAtTime,
    const DynamicRenderConfig& config,
    const Scene* occlusionScene) {

    int segmentSamples = static_cast<int>(config.segmentSeconds * config.sampleRate);
    if (segmentSamples < 2) segmentSamples = 2;
    int hopSamples = std::max(1, static_cast<int>(segmentSamples * (1.0f - config.overlapFraction)));

    std::vector<float> window(segmentSamples);
    for (int i = 0; i < segmentSamples; ++i) {
        window[i] = 0.5f * (1.0f - std::cos(2.0f * 3.14159265f * i / (segmentSamples - 1)));
    }

    size_t outputSize = dry.size() + 256;
    std::vector<float> outLeft(outputSize, 0.0f);
    std::vector<float> outRight(outputSize, 0.0f);

    // Coeficiente do lowpass de 1 polo usado na oclusao (recalculado uma vez, fora do loop).
    float rc = 1.0f / (2.0f * 3.14159265f * config.occlusionLowpassHz);
    float dt = 1.0f / config.sampleRate;
    float lowpassAlpha = dt / (rc + dt);
    float occlusionLinearGain = std::pow(10.0f, config.occlusionAttenuationDb / 20.0f);

    for (size_t h = 0; h < dry.size(); h += hopSamples) {
        float centerTime = (static_cast<float>(h) + segmentSamples * 0.5f) / config.sampleRate;

        Vec3 sourcePos = sourcePositionAtTime(centerTime);
        HeadOrientation headOri = headOrientationAtTime(centerTime);

        Vec3 toSource = sourcePos - listenerPosition;
        float distance = std::max(0.1f, toSource.length());
        Vec3 worldDir = toSource.normalized();
        Vec3 localDir = worldToHeadLocal(worldDir, headOri);

        HRTFPair pair = hrtf.getInterpolated(localDir);
        float amplitude = 1.0f / distance;

        // --- Fase 6a: Doppler - fator de shift a partir da velocidade radial ---
        float dopplerFactor = 1.0f;
        if (config.enableDoppler) {
            float dtFd = 0.005f; // janela pequena para a diferenca finita da distancia
            float dPlus = distanceAt(sourcePositionAtTime, listenerPosition, centerTime + dtFd);
            float dMinus = distanceAt(sourcePositionAtTime, listenerPosition, centerTime - dtFd);
            float radialVelocity = (dPlus - dMinus) / (2.0f * dtFd); // positivo = a afastar-se
            dopplerFactor = config.speedOfSound / (config.speedOfSound + radialVelocity);
            dopplerFactor = std::clamp(dopplerFactor, 0.5f, 2.0f); // evita artefactos extremos
        }

        // --- Fase 6b: Oclusao/difracao (aproximacao) - a linha de vista esta bloqueada? ---
        bool occluded = false;
        if (config.enableOcclusion && occlusionScene != nullptr) {
            Ray losRay(listenerPosition, worldDir);
            auto hit = occlusionScene->intersect(losRay, distance - 1e-3f);
            occluded = hit.has_value();
        }

        // --- Fase 6c: Near-field ILD (aproximacao parametrica) ---
        float nearFieldBoostDb = 0.0f;
        if (config.enableNearField && distance < config.nearFieldThresholdMeters) {
            float closeness = 1.0f - (distance / config.nearFieldThresholdMeters); // 0..1
            nearFieldBoostDb = closeness * config.nearFieldMaxExtraILD_dB;
        }
        // O ouvido "perto" (do lado de onde o som vem) fica mais alto; o "longe" mais atenuado -
        // reforcando artificialmente o ILD natural do HRTF quando a fonte esta muito perto.
        float nearFieldNearGain = std::pow(10.0f, (nearFieldBoostDb * 0.5f) / 20.0f);
        float nearFieldFarGain = std::pow(10.0f, (-nearFieldBoostDb * 0.5f) / 20.0f);
        bool sourceOnRight = localDir.x >= 0.0f;
        float leftGain = sourceOnRight ? nearFieldFarGain : nearFieldNearGain;
        float rightGain = sourceOnRight ? nearFieldNearGain : nearFieldFarGain;

        size_t hrirLen = std::min(pair.left.size(), pair.right.size());

        float lowpassState = 0.0f; // reset por segmento (ver limitacao no README)

        for (int i = 0; i < segmentSamples; ++i) {
            size_t globalIdx = h + i;
            if (globalIdx >= dry.size() && i > 0) break;

            // Le o sinal seco com resample de Doppler (posicao fracionaria em vez de i inteiro).
            float readPos = static_cast<float>(h) + static_cast<float>(i) * dopplerFactor;
            float drySample = sampleLinear(dry, readPos);

            float windowedSample = drySample * window[i] * amplitude;

            if (occluded) {
                lowpassState += lowpassAlpha * (windowedSample - lowpassState);
                windowedSample = lowpassState * occlusionLinearGain;
            }

            if (windowedSample == 0.0f) continue;

            for (size_t k = 0; k < hrirLen; ++k) {
                size_t dstIdx = globalIdx + k;
                if (dstIdx >= outLeft.size()) break;
                outLeft[dstIdx] += windowedSample * pair.left[k] * leftGain;
                outRight[dstIdx] += windowedSample * pair.right[k] * rightGain;
            }
        }
    }

    return {outLeft, outRight};
}

} // namespace acoustics
