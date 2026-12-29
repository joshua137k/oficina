#include "AcousticRayTracer.h"
#include "../math/Ray.h"
#include <cmath>
#include <algorithm>

namespace acoustics {

Vec3 AcousticRayTracer::closestPointOnSegment(const Vec3& p0, const Vec3& p1, const Vec3& target, float& outT) {
    Vec3 segment = p1 - p0;
    float segLenSq = segment.lengthSquared();
    if (segLenSq < 1e-12f) {
        outT = 0.0f;
        return p0;
    }
    float t = (target - p0).dot(segment) / segLenSq;
    t = std::clamp(t, 0.0f, 1.0f);
    outT = t;
    return p0 + segment * t;
}

Echogram AcousticRayTracer::trace(const Scene& scene, const Source& source, const Listener& listener) const {
    Echogram echogram;
    echogram.reserve(config_.numRays / 4); // estimativa grosseira, evita realocações constantes

    std::vector<Vec3> directions = fibonacciSphere(config_.numRays);
    traceRange(scene, source, listener, directions, 0, directions.size(), echogram, nullptr);
    return echogram;
}

void AcousticRayTracer::traceRange(const Scene& scene, const Source& source, const Listener& listener,
                                   const std::vector<Vec3>& directions, size_t firstRay, size_t rayCount,
                                   Echogram& echogram, TraceStats* stats) const {
    // Energia inicial por raio: dividimos a energia total da fonte (normalizada a 1) pelo
    // nº de raios, para que o somatório de todos os raios convirja para a energia total emitida
    // (estimador de Monte Carlo clássico em acoustic ray tracing).
    // Usa-se o nº TOTAL de direções (não o da fatia), para que as fatias somadas deem o mesmo que trace().
    const float initialEnergy = 1.0f / static_cast<float>(directions.size());
    const size_t lastRay = std::min(directions.size(), firstRay + rayCount);

    for (size_t rayIndex = firstRay; rayIndex < lastRay; ++rayIndex) {
        const Vec3& dir0 = directions[rayIndex];
        if (stats) ++stats->raysTraced;
        Vec3 origin = source.position;
        Vec3 direction = dir0;

        std::array<float, kNumBands> energy;
        energy.fill(initialEnergy);

        float totalDistance = 0.0f;

        for (int bounce = 0; bounce <= config_.maxBounces; ++bounce) {
            Ray ray(origin, direction);

            // Distância máxima restante antes de ultrapassarmos o orçamento de distância total.
            float remainingDistance = config_.maxDistanceMeters - totalDistance;
            if (remainingDistance <= 0.0f) break; // limite de distancia: truncagem, nao conta como fuga

            auto hit = scene.intersect(ray, remainingDistance);
            // Ponto final deste segmento: ou o hit na geometria, ou o limite de distância (raio "perdido" no infinito).
            Vec3 segmentEnd = hit ? hit->point : ray.at(remainingDistance);

            // --- Teste de chegada ao listener: o som passa perto o suficiente do ouvinte? ---
            float tClosest = 0.0f;
            Vec3 closest = closestPointOnSegment(origin, segmentEnd, listener.position, tClosest);
            float distToListener = (closest - listener.position).length();

            if (distToListener <= listener.radius) {
                float distAlongSegment = (closest - origin).length();
                float arrivalDistance = totalDistance + distAlongSegment;
                float arrivalTime = arrivalDistance / config_.speedOfSound;

                // Atenuação por divergência geométrica (lei do inverso do quadrado da distância),
                // usando um mínimo de 1m para evitar singularidade perto da própria fonte.
                float spreadingAttenuation = 1.0f / std::max(1.0f, arrivalDistance * arrivalDistance);

                EchogramEvent event;
                event.timeSeconds = arrivalTime;
                event.bounces = bounce;
                // Direção de chegada: de onde o som "vem", do ponto de vista do listener.
                event.arrivalDirection = (origin - listener.position).normalized();

                for (int b = 0; b < kNumBands; ++b) {
                    event.energy[b] = energy[b] * spreadingAttenuation;
                }
                echogram.push_back(event);
            }

            if (!hit) {
                // So conta como "fuga" se ainda havia muito orcamento de distancia (senao foi o limite que cortou o raio).
                if (stats && remainingDistance > 0.5f * config_.maxDistanceMeters) {
                    ++stats->escapedRays;
                    if (bounce < 2) { ++stats->earlySegments; ++stats->earlyEscapes; }
                }
                break; // raio escapou da cena sem bater em nada
            }

            if (stats) {
                stats->sumFreePath += hit->t;
                ++stats->hitSegments;
                if (bounce < 2) ++stats->earlySegments;
                for (int b = 0; b < kNumBands; ++b) stats->sumAbsorption[b] += hit->material->absorption[b];
                if (stats->triangleHits && hit->triangleIndex >= 0 && static_cast<size_t>(hit->triangleIndex) < stats->triangleHits->size())
                    ++(*stats->triangleHits)[static_cast<size_t>(hit->triangleIndex)];
            }

            // Aplica absorção do material em cada banda antes da próxima reflexão.
            float maxRemainingEnergy = 0.0f;
            for (int b = 0; b < kNumBands; ++b) {
                energy[b] *= hit->material->reflectance(b);
                maxRemainingEnergy = std::max(maxRemainingEnergy, energy[b]);
            }
            if (maxRemainingEnergy < config_.energyThreshold) break; // raio "morreu", não vale a pena continuar

            totalDistance += hit->t;
            origin = hit->point;
            direction = direction.reflect(hit->normal);
        }
    }
}

} // namespace acoustics
