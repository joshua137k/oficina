#pragma once
#include <array>
#include <string>

namespace acoustics {

// Bandas de oitava standard usadas em acústica de salas (Hz).
constexpr int kNumBands = 7;
constexpr std::array<float, kNumBands> kOctaveBands = {
    125.0f, 250.0f, 500.0f, 1000.0f, 2000.0f, 4000.0f, 8000.0f
};

// Material acústico: coeficiente de absorção alpha por banda (0 = reflete tudo, 1 = absorve tudo).
// Valores de referência aproximados (tabelas típicas de acústica arquitetónica).
struct Material {
    std::string name;
    std::array<float, kNumBands> absorption{}; // alpha por banda

    // Fração de energia refletida numa dada banda.
    float reflectance(int band) const { return 1.0f - absorption[band]; }

    static Material concrete() {
        return {"concrete", {0.01f, 0.01f, 0.02f, 0.02f, 0.02f, 0.03f, 0.03f}};
    }
    static Material wood() {
        return {"wood", {0.15f, 0.11f, 0.10f, 0.07f, 0.06f, 0.07f, 0.07f}};
    }
    static Material glass() {
        return {"glass", {0.35f, 0.25f, 0.18f, 0.12f, 0.07f, 0.04f, 0.04f}};
    }
    static Material carpet() {
        return {"carpet", {0.02f, 0.06f, 0.14f, 0.37f, 0.60f, 0.65f, 0.65f}};
    }
    static Material drywall() {
        return {"drywall", {0.29f, 0.10f, 0.05f, 0.04f, 0.07f, 0.09f, 0.09f}};
    }
};

} // namespace acoustics
