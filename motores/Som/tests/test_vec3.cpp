#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "math/Vec3.h"
#include "math/Ray.h"

using namespace acoustics;
using Catch::Approx;

TEST_CASE("Vec3 operacoes basicas", "[vec3]") {
    Vec3 a(1.0f, 2.0f, 3.0f);
    Vec3 b(4.0f, 5.0f, 6.0f);

    SECTION("soma e subtracao") {
        Vec3 sum = a + b;
        REQUIRE(sum.x == Approx(5.0f));
        REQUIRE(sum.y == Approx(7.0f));
        REQUIRE(sum.z == Approx(9.0f));

        Vec3 diff = b - a;
        REQUIRE(diff.x == Approx(3.0f));
    }

    SECTION("dot product") {
        REQUIRE(a.dot(b) == Approx(1*4 + 2*5 + 3*6));
    }

    SECTION("cross product ortogonal") {
        Vec3 x(1, 0, 0);
        Vec3 y(0, 1, 0);
        Vec3 z = x.cross(y);
        REQUIRE(z.x == Approx(0.0f));
        REQUIRE(z.y == Approx(0.0f));
        REQUIRE(z.z == Approx(1.0f));
    }

    SECTION("normalizacao produz comprimento 1") {
        Vec3 v(3.0f, 4.0f, 0.0f);
        Vec3 n = v.normalized();
        REQUIRE(n.length() == Approx(1.0f).margin(1e-5f));
    }

    SECTION("reflexao num plano horizontal") {
        Vec3 incident(1.0f, -1.0f, 0.0f);
        Vec3 normal(0.0f, 1.0f, 0.0f);
        Vec3 reflected = incident.reflect(normal);
        REQUIRE(reflected.x == Approx(1.0f));
        REQUIRE(reflected.y == Approx(1.0f));
    }
}

TEST_CASE("fibonacciSphere gera direcoes normalizadas", "[ray]") {
    auto dirs = fibonacciSphere(100);
    REQUIRE(dirs.size() == 100);
    for (const auto& d : dirs) {
        REQUIRE(d.length() == Approx(1.0f).margin(1e-4f));
    }
}
