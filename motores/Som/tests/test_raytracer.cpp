#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "geometry/Scene.h"
#include "raytracer/AcousticRayTracer.h"
#include <algorithm>

using namespace acoustics;
using Catch::Approx;

TEST_CASE("Ray tracer captura som direto com tempo de chegada correto", "[raytracer]") {
    Material mat = Material::concrete();
    Scene scene = Scene::makeShoeboxRoom(10.0f, 4.0f, 10.0f, &mat, &mat, &mat);

    Source source;
    source.position = Vec3(-2.0f, 2.0f, 0.0f);

    Listener listener;
    listener.position = Vec3(2.0f, 2.0f, 0.0f);
    listener.radius = 0.2f; // raio maior para garantir amostragem suficiente com poucos raios no teste

    RayTracerConfig config;
    config.numRays = 20000;
    config.maxBounces = 5;
    AcousticRayTracer tracer(config);

    Echogram echogram = tracer.trace(scene, source, listener);
    REQUIRE_FALSE(echogram.empty());

    // O som direto (bounces == 0) deve existir e ter o menor tempo de chegada.
    auto directIt = std::min_element(echogram.begin(), echogram.end(),
        [](const EchogramEvent& a, const EchogramEvent& b) { return a.timeSeconds < b.timeSeconds; });
    REQUIRE(directIt != echogram.end());
    REQUIRE(directIt->bounces == 0);

    float expectedDistance = (source.position - listener.position).length(); // = 4.0
    float expectedTime = expectedDistance / config.speedOfSound;
    REQUIRE(directIt->timeSeconds == Approx(expectedTime).margin(1e-3f));
}

TEST_CASE("Energia decai com mais reflexoes (absorcao aplicada)", "[raytracer]") {
    Material absorbentMat = Material::carpet(); // alta absorcao a frequencias medias/altas
    Scene scene = Scene::makeShoeboxRoom(6.0f, 3.0f, 6.0f, &absorbentMat, &absorbentMat, &absorbentMat);

    Source source;
    source.position = Vec3(0.0f, 1.5f, 0.0f);
    Listener listener;
    listener.position = Vec3(0.5f, 1.5f, 0.5f);
    listener.radius = 0.25f;

    RayTracerConfig config;
    config.numRays = 20000;
    config.maxBounces = 30;
    AcousticRayTracer tracer(config);

    Echogram echogram = tracer.trace(scene, source, listener);
    REQUIRE_FALSE(echogram.empty());

    std::sort(echogram.begin(), echogram.end(),
        [](const EchogramEvent& a, const EchogramEvent& b) { return a.bounces < b.bounces; });

    // Energia total (soma das bandas) do primeiro evento (menos bounces) deve ser
    // maior ou igual a de um evento tardio (mais bounces) na banda de alta absorcao.
    float earlyEnergy = 0.0f, lateEnergy = 0.0f;
    for (float e : echogram.front().energy) earlyEnergy += e;
    for (float e : echogram.back().energy) lateEnergy += e;

    REQUIRE(earlyEnergy >= lateEnergy);
}
