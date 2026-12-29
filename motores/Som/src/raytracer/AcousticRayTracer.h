#pragma once
#include "../geometry/Scene.h"
#include "Echogram.h"

namespace acoustics {

struct RayTracerConfig {
    int numRays = 20000;          // nº de raios disparados da fonte
    int maxBounces = 40;          // limite de reflexões por raio
    float speedOfSound = 343.0f;  // m/s (ar a ~20ºC)
    float maxDistanceMeters = 200.0f; // distância acumulada máxima antes de desistir do raio
    float energyThreshold = 1e-6f;    // energia mínima (por banda) antes de descartar o raio
};

// Estatisticas opcionais recolhidas durante o traçado (usadas pelo modulo de jogo para estimar
// o volume da sala e saber se o espaco e fechado ou aberto). Nao alteram o echogram.
struct TraceStats {
    double sumFreePath = 0.0;   // soma do comprimento dos segmentos que terminaram numa superficie
    long long hitSegments = 0;  // nº desses segmentos
    long long escapedRays = 0;  // raios que sairam da cena sem bater em nada (ou passaram o limite de distancia)
    long long raysTraced = 0;   // nº de raios traçados
    std::array<double, kNumBands> sumAbsorption{}; // soma da absorcao (por banda) dos materiais atingidos
    std::vector<uint32_t>* triangleHits = nullptr;  // opcional: quantas vezes cada triangulo foi atingido
    long long earlySegments = 0; // segmentos das 2 primeiras reflexoes (0 e 1)...
    long long earlyEscapes = 0;  // ...e quantos deles escaparam: mede se o espaco em volta e aberto
};

class AcousticRayTracer {
public:
    explicit AcousticRayTracer(RayTracerConfig config = {}) : config_(config) {}

    // Traça a cena inteira e devolve o echogram (lista de eventos de chegada ao listener).
    Echogram trace(const Scene& scene, const Source& source, const Listener& listener) const;

    // Traça apenas os raios [firstRay, firstRay + rayCount) de 'directions' (normalmente
    // fibonacciSphere(config.numRays)) e ACRESCENTA os eventos a 'out'. trace() e isto com todos os
    // raios. Serve para repartir o calculo por varios fotogramas num jogo em tempo real.
    void traceRange(const Scene& scene, const Source& source, const Listener& listener,
                    const std::vector<Vec3>& directions, size_t firstRay, size_t rayCount,
                    Echogram& out, TraceStats* stats = nullptr) const;

    const RayTracerConfig& config() const { return config_; }

private:
    RayTracerConfig config_;

    // Ponto mais próximo do segmento [p0,p1] ao ponto "target"; devolve também o parâmetro t em [0,1].
    static Vec3 closestPointOnSegment(const Vec3& p0, const Vec3& p1, const Vec3& target, float& outT);
};

} // namespace acoustics
