#pragma once
#include "../math/Vec3.h"
#include "../math/Ray.h"
#include "Material.h"
#include <optional>

namespace acoustics {

struct HitRecord {
    float t = 0.0f;       // distância ao longo do raio
    Vec3 point;
    Vec3 normal;
    const Material* material = nullptr;
    int triangleIndex = -1; // preenchido por Scene::intersect (posicao do triangulo na cena); -1 se vier de Triangle::intersect
};

struct Triangle {
    Vec3 v0, v1, v2;
    Vec3 normal;
    const Material* material = nullptr;

    Triangle() = default;
    Triangle(const Vec3& a, const Vec3& b, const Vec3& c, const Material* mat)
        : v0(a), v1(b), v2(c), material(mat) {
        normal = (v1 - v0).cross(v2 - v0).normalized();
    }

    // Area do triangulo (formula do produto vetorial / 2). Necessaria para Sabine geral.
    float area() const {
        return 0.5f * (v1 - v0).cross(v2 - v0).length();
    }

    // Interseção raio-triângulo (algoritmo de Möller-Trumbore).
    // tMin evita auto-interseção numérica na origem do raio.
    std::optional<HitRecord> intersect(const Ray& ray, float tMin = 1e-4f, float tMax = 1e30f) const {
        constexpr float kEpsilon = 1e-8f;

        Vec3 edge1 = v1 - v0;
        Vec3 edge2 = v2 - v0;
        Vec3 pvec = ray.direction.cross(edge2);
        float det = edge1.dot(pvec);

        if (std::fabs(det) < kEpsilon) return std::nullopt; // raio paralelo ao triângulo

        float invDet = 1.0f / det;
        Vec3 tvec = ray.origin - v0;
        float u = tvec.dot(pvec) * invDet;
        if (u < 0.0f || u > 1.0f) return std::nullopt;

        Vec3 qvec = tvec.cross(edge1);
        float v = ray.direction.dot(qvec) * invDet;
        if (v < 0.0f || u + v > 1.0f) return std::nullopt;

        float t = edge2.dot(qvec) * invDet;
        if (t < tMin || t > tMax) return std::nullopt;

        HitRecord hit;
        hit.t = t;
        hit.point = ray.at(t);
        // Normal orientada contra o raio incidente (para reflexão correta).
        hit.normal = (normal.dot(ray.direction) < 0.0f) ? normal : -normal;
        hit.material = material;
        return hit;
    }
};

} // namespace acoustics
