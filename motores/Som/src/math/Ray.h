#pragma once
#include "Vec3.h"
#include <vector>
#include <cmath>

namespace acoustics {

struct Ray {
    Vec3 origin;
    Vec3 direction; // deve estar normalizada

    Ray() = default;
    Ray(const Vec3& o, const Vec3& d) : origin(o), direction(d.normalized()) {}

    Vec3 at(float t) const { return origin + direction * t; }
};

// Gera N direções distribuídas quase uniformemente numa esfera unitária,
// usando a espiral de Fibonacci (boa distribuição, barata, determinística).
// É assim que "disparamos" os raios de som em todas as direções a partir da fonte.
inline std::vector<Vec3> fibonacciSphere(int n) {
    std::vector<Vec3> points;
    points.reserve(n);

    const float goldenAngle = 3.14159265358979323846f * (3.0f - std::sqrt(5.0f));

    for (int i = 0; i < n; ++i) {
        float t = (n > 1) ? static_cast<float>(i) / static_cast<float>(n - 1) : 0.0f;
        float yCoord = 1.0f - 2.0f * t;              // de 1 a -1
        float radius = std::sqrt(std::max(0.0f, 1.0f - yCoord * yCoord));
        float theta = goldenAngle * static_cast<float>(i);

        float xCoord = std::cos(theta) * radius;
        float zCoord = std::sin(theta) * radius;

        points.push_back(Vec3(xCoord, yCoord, zCoord));
    }
    return points;
}

} // namespace acoustics
