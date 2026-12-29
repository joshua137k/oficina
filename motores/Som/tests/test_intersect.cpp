#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "geometry/Triangle.h"
#include "geometry/Scene.h"
#include "math/Ray.h"

using namespace acoustics;
using Catch::Approx;

TEST_CASE("Interseccao raio-triangulo basica", "[triangle]") {
    Material mat = Material::wood();
    Triangle tri(Vec3(-1, 0, -1), Vec3(1, 0, -1), Vec3(0, 0, 1), &mat);

    SECTION("raio perpendicular acerta no centro") {
        Ray ray(Vec3(0, 5, -0.3f), Vec3(0, -1, 0));
        auto hit = tri.intersect(ray);
        REQUIRE(hit.has_value());
        REQUIRE(hit->t == Approx(5.0f));
        REQUIRE(hit->point.y == Approx(0.0f).margin(1e-4f));
    }

    SECTION("raio paralelo ao triangulo nao acerta") {
        Ray ray(Vec3(0, 5, -0.3f), Vec3(1, 0, 0));
        auto hit = tri.intersect(ray);
        REQUIRE_FALSE(hit.has_value());
    }

    SECTION("raio que passa ao lado do triangulo nao acerta") {
        Ray ray(Vec3(10, 5, 10), Vec3(0, -1, 0));
        auto hit = tri.intersect(ray);
        REQUIRE_FALSE(hit.has_value());
    }
}

TEST_CASE("Scene shoebox tem 12 triangulos (2 por face x 6 faces)", "[scene]") {
    Material mat = Material::concrete();
    Scene scene = Scene::makeShoeboxRoom(4.0f, 3.0f, 5.0f, &mat, &mat, &mat);
    REQUIRE(scene.triangleCount() == 12);
}

TEST_CASE("Raio do centro da shoebox para baixo acerta no chao", "[scene]") {
    Material mat = Material::concrete();
    Scene scene = Scene::makeShoeboxRoom(4.0f, 3.0f, 5.0f, &mat, &mat, &mat);

    Ray ray(Vec3(0, 1.5f, 0), Vec3(0, -1, 0));
    auto hit = scene.intersect(ray);
    REQUIRE(hit.has_value());
    REQUIRE(hit->point.y == Approx(0.0f).margin(1e-3f));
    REQUIRE(hit->t == Approx(1.5f).margin(1e-3f));
}

TEST_CASE("Volume e area da shoebox estao corretos", "[scene]") {
    float volume = Scene::shoeboxVolume(4.0f, 3.0f, 5.0f);
    REQUIRE(volume == Approx(60.0f));

    float area = Scene::shoeboxSurfaceArea(4.0f, 3.0f, 5.0f);
    // 2*(4*3 + 4*5 + 3*5) = 2*(12+20+15) = 94
    REQUIRE(area == Approx(94.0f));
}
