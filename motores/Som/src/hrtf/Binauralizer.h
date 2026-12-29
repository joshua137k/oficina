#pragma once
#include "HRTFDatabase.h"
#include "../raytracer/Echogram.h"
#include "../geometry/Material.h"
#include <vector>
#include <array>
#include <cstdint>

namespace acoustics {

// Junta as pecas da Fase 1+2+3 numa resposta ao impulso ESTEREO binauralizada:
// - Early reflections (echogram tracejado): cada evento e convolvido com o par de
//   HRTF interpolado para a sua direcao de chegada (nao e so um impulso mono).
// - Cauda difusa: dois sinais sintetizados INDEPENDENTES (seeds diferentes) para
//   L e R - reverberacao difusa real chega de todas as direcoes simultaneamente,
//   por isso o correto perceptualmente e ruido decorrelacionado entre canais
//   (a mesma tecnica usada em algoritmos de reverb tipo FDN/Schroeder), não HRTF
//   por direcao (que nao faria sentido para uma cauda ja estatistica).
class Binauralizer {
public:
    struct Config {
        int sampleRate = 44100; // igual a taxa nativa do dataset MIT KEMAR (evita resample)
        uint32_t seedLeft = 1111;
        uint32_t seedRight = 2222; // seed diferente da esquerda -> decorrelacao no canal direito
    };

    struct Result {
        std::vector<float> left;
        std::vector<float> right;
    };

    // rt60ForSynthesis, energyAtTransition, transitionTime, totalDuration e
    // crossfadeSeconds sao os MESMOS valores computados para a IR mono da Fase 2
    // (DecayAnalysis + Scene::sabineRT60PerBand) - passados aqui para nao duplicar
    // essa analise nem arriscar os dois pipelines divergirem.
    static Result render(const Echogram& echogram,
                          const HRTFDatabase& hrtf,
                          const std::array<float, kNumBands>& rt60ForSynthesis,
                          const std::array<float, kNumBands>& energyAtTransition,
                          float transitionTime,
                          float totalDuration,
                          float crossfadeSeconds,
                          const Config& config);
};

} // namespace acoustics
