#pragma once
#include "../math/Vec3.h"
#include "../geometry/Material.h"
#include <array>
#include <vector>

namespace acoustics {

// Um evento de chegada de som ao recetor: quando chegou, com que energia (por banda)
// e de que direção (usado depois para escolher/interpolar o HRTF correto).
struct EchogramEvent {
    float timeSeconds = 0.0f;
    std::array<float, kNumBands> energy{};  // energia por banda de oitava
    Vec3 arrivalDirection;                  // direção de onde o som "vem", vista do ouvinte (normalizada)
    int bounces = 0;                        // nº de reflexões até chegar (0 = som direto)
};

using Echogram = std::vector<EchogramEvent>;

struct Source {
    Vec3 position;
};

struct Listener {
    Vec3 position;
    float radius = 0.15f; // raio da "esfera recetora" virtual (compromisso entre resolução e nº de raios necessários)
};

} // namespace acoustics
