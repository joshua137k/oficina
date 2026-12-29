#pragma once
#include "../geometry/Material.h"
#include <vector>
#include <array>
#include <cstdint>

namespace acoustics {

// Sintetiza a reverberação tardia (cauda difusa) como ruído colorido por banda de oitava,
// com um envelope de decaimento exponencial ajustado ao RT60 de cada banda.
// Isto substitui o ray tracing puro na cauda, onde traçar raios suficientes para convergir
// estatisticamente seria demasiado caro (a abordagem usada por engines como o Steam Audio).
class ReverbTailSynthesizer {
public:
    struct Config {
        int sampleRate = 48000;
        uint32_t seed = 12345;
        float bandQ = 1.4f; // Q ~1.4 aproxima uma largura de banda de 1 oitava
    };

    // Gera 'durationSeconds' de audio mono, comecando com a energia 'initialEnergyPerBand'
    // (tipicamente medida no echogram no instante de transicao) e decaindo a taxa de
    // 'rt60PerBand' (segundos para cair 60dB) em cada banda.
    static std::vector<float> synthesize(const std::array<float, kNumBands>& rt60PerBand,
                                          const std::array<float, kNumBands>& initialEnergyPerBand,
                                          float durationSeconds,
                                          const Config& config);
};

} // namespace acoustics
