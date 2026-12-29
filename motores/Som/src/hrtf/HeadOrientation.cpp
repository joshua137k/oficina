#include "HeadOrientation.h"
#include <cmath>

namespace acoustics {

namespace {
constexpr float kPi = 3.14159265358979323846f;

// Roda um vetor em torno do eixo Y (yaw) por 'angleRad'.
Vec3 rotateYawAxis(const Vec3& v, float angleRad) {
    float c = std::cos(angleRad), s = std::sin(angleRad);
    return Vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}

// Roda um vetor em torno do eixo X (pitch) por 'angleRad'.
Vec3 rotatePitchAxis(const Vec3& v, float angleRad) {
    float c = std::cos(angleRad), s = std::sin(angleRad);
    return Vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c);
}
} // namespace

Vec3 worldToHeadLocal(const Vec3& worldDirection, const HeadOrientation& head) {
    // Aplica a rotacao INVERSA da cabeca (-yaw, depois -pitch) ao vetor de mundo,
    // trazendo-o para o referencial local. A ordem inversa (yaw primeiro, pitch
    // depois, ambos negados) desfaz corretamente uma orientacao yaw-depois-pitch.
    float yawRad = -head.yawDeg * kPi / 180.0f;
    float pitchRad = -head.pitchDeg * kPi / 180.0f;

    Vec3 v = rotateYawAxis(worldDirection, yawRad);
    v = rotatePitchAxis(v, pitchRad);
    return v.normalized();
}

} // namespace acoustics
