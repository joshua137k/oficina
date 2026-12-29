#pragma once
#include "../raytracer/Echogram.h"
#include <vector>
#include <array>

namespace acoustics {

struct BandDecayBin {
    float timeCenter = 0.0f;
    std::array<float, kNumBands> energy{}; // soma de energia dos eventos que caem neste bin
    int count = 0;                          // nº de eventos do echogram neste bin
};

using BandDecayCurve = std::vector<BandDecayBin>;

// Analisa o decaimento de energia do echogram traçado: agrupa em bins temporais,
// estima o RT60 real por banda (a partir dos dados, não só da fórmula de Sabine),
// e determina a partir de que instante a amostragem de Monte Carlo deixa de ser
// fiável (poucos raios a chegar por bin) — o ponto onde trocamos para a cauda sintetizada.
class DecayAnalysis {
public:
    static BandDecayCurve binEnergy(const Echogram& echogram, float binSizeSeconds, float maxTime);

    // Ajusta uma reta a 10*log10(energia) vs tempo (só usando bins com >= minCount eventos,
    // para não ajustar a ruído estatístico de bins quase vazios) e devolve o RT60 implícito
    // no declive (tempo para a energia cair 60dB). Se não houver dados suficientes numa banda,
    // devolve 0 nessa banda (o chamador deve usar o Sabine geométrico como fallback).
    static std::array<float, kNumBands> estimateRT60(const BandDecayCurve& curve, int minCount = 15);

    // Último instante em que ainda há pelo menos minCount eventos no bin correspondente —
    // a partir daqui a estatística é pouco fiável e deve entrar o modelo sintético.
    static float findTransitionTime(const BandDecayCurve& curve, int minCount = 15);

    // Energia por banda interpolada linearmente num instante específico da curva medida.
    static std::array<float, kNumBands> energyAtTime(const BandDecayCurve& curve, float time);
};

} // namespace acoustics
