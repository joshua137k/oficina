#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "hrtf/HeadOrientation.h"
#include "hrtf/HRTFDatabase.h"
#include <cmath>

using namespace acoustics;
using Catch::Approx;

TEST_CASE("Sem rotacao, a direcao de mundo e a direcao local sao iguais", "[head]") {
    Vec3 world(0.3f, 0.1f, -0.9f);
    Vec3 local = worldToHeadLocal(world, HeadOrientation{});
    Vec3 expected = world.normalized();
    REQUIRE(local.x == Approx(expected.x).margin(1e-4f));
    REQUIRE(local.y == Approx(expected.y).margin(1e-4f));
    REQUIRE(local.z == Approx(expected.z).margin(1e-4f));
}

TEST_CASE("Rodar a cabeca 90 graus para a direita traz o que estava a direita para a frente", "[head]") {
    Vec3 worldRight(1.0f, 0.0f, 0.0f);
    HeadOrientation head{90.0f, 0.0f};
    Vec3 local = worldToHeadLocal(worldRight, head);

    // Frente no referencial local e -Z.
    REQUIRE(local.x == Approx(0.0f).margin(1e-3f));
    REQUIRE(local.z == Approx(-1.0f).margin(1e-3f));
}

TEST_CASE("Rodar a cabeca 90 graus para a esquerda traz o que estava a direita para tras", "[head]") {
    Vec3 worldRight(1.0f, 0.0f, 0.0f);
    HeadOrientation head{-90.0f, 0.0f};
    Vec3 local = worldToHeadLocal(worldRight, head);

    REQUIRE(local.z == Approx(1.0f).margin(1e-3f)); // atras = +Z
}

TEST_CASE("Cabeca a olhar diretamente para uma fonte movel: azimute local fica ~0", "[head]") {
    // Se a cabeca fizer "head-tracking" perfeito (yaw da cabeca == azimute da fonte
    // no mundo), a fonte deve aparecer sempre a frente no referencial local.
    for (float sourceAzimuthDeg : {0.0f, 45.0f, 90.0f, 135.0f, 200.0f, 300.0f}) {
        float rad = sourceAzimuthDeg * 3.14159265f / 180.0f;
        Vec3 worldDir(std::sin(rad), 0.0f, -std::cos(rad)); // azimute 0 = -Z, cresce no sentido horario

        HeadOrientation head{sourceAzimuthDeg, 0.0f}; // head-tracking perfeito
        Vec3 local = worldToHeadLocal(worldDir, head);
        HeadOrientedAngles angles = directionToAngles(local);

        float diff = std::fmod(std::fabs(angles.azimuthDeg - 0.0f) + 180.0f, 360.0f) - 180.0f;
        REQUIRE(std::fabs(diff) < 1.0f);
    }
}
