#pragma once
#include "../geometry/Scene.h"
#include "../raytracer/Echogram.h"
#include <vector>

namespace acoustics {

// Percurso completo de um único raio de som, guardado ponto a ponto,
// para poder ser desenhado/animado no visualizador 3D.
// (O AcousticRayTracer normal não guarda isto — só os eventos de chegada ao
// ouvinte — porque para 50000 raios seria caro em memória. Aqui traçamos
// muito menos raios, só para fins de visualização.)
struct RayPath {
    std::vector<Vec3> points;        // origem + cada ponto de reflexao + ponto final
    std::vector<float> arrivalTime;  // tempo acumulado (s) em cada ponto, mesmo indice que points
    bool reachesListener = false;    // se algum segmento deste raio passou perto do ouvinte
};

class RayPathTracer {
public:
    // Traça 'numRays' raios (tipicamente uma centena, não dezenas de milhar)
    // e devolve o percurso completo de cada um, para animação.
    static std::vector<RayPath> trace(const Scene& scene, const Source& source,
                                       const Listener& listener,
                                       int numRays, int maxBounces,
                                       float speedOfSound = 343.0f,
                                       float maxDistanceMeters = 60.0f);
};

} // namespace acoustics
