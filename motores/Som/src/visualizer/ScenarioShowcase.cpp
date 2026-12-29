// acoustic_scenarios: mostruario de 8 cenarios diferentes construidos sobre o
// mesmo motor de onda 2D (FDTD) do acoustic_wave_visualizer, cada um a testar
// um fenomeno acustico diferente. Alguns sao fisica real usada em engenharia
// a serio; outros sao analogias conceptuais - marcado claramente em cada um.
//
//   1. Buraco negro acustico  - REAL: absorcao gradual (sem reflexao abrupta),
//                               tecnica usada em terminacoes anecoicas.
//   2. Interferencia + calor  - REAL: 2 fontes coerentes, mapa de intensidade.
//   3. Quebra por ressonancia - REAL: oscilador forcado (fisica do "copo parte").
//   4. Foco de ultrassom      - REAL: "phased array", a tecnica de ultrassom
//                               medico/HIFU para concentrar energia num ponto.
//   5. Raio-X                 - ANALOGIA (nao fisica real - ver aviso no ecra).
//   6. Difracao numa fenda    - REAL: principio de Huygens.
//   7. Cancelamento de ruido  - REAL: o principio por tras de auscultadores ANC
//                               (aqui estatico/simetrico, nao um controlador
//                               adaptativo como os produtos reais).
//   8. Onda estacionaria/tubo - REAL: ressonancia de um tubo (como um instrumento
//                               de sopro) - experimenta a frequencia com as setas.
#include "raylib.h"
#include "../math/Vec3.h"
#include "../engine/ResonantObject.h"
#include <vector>
#include <cmath>
#include <algorithm>
#include <string>

using acoustics::Vec3;
using acoustics::ResonantObject;

struct SourceDef { int gx, gz; float phaseRad; };

int main() {
    const int nx = 170, nz = 110;
    const int N = nx * nz;
    auto idx = [&](int x, int z) { return z * nx + x; };

    std::vector<float> p(N, 0.0f), pOld(N, 0.0f), pNew(N, 0.0f);
    std::vector<float> cellEnergy(N, 0.0f);
    std::vector<float> damping(N, 0.0f);      // absorcao extra gradual (buraco negro)
    std::vector<float> obstacle(N, 0.0f);     // obstaculos (paredes/fendas/corpo do raio-x)
    std::vector<SourceDef> sources;
    float freqHz = 500.0f;
    long long stepCount = 0;
    bool paused = false;
    bool heatMode = false;
    int scenario = 1;
    std::string caption;

    ResonantObject glass;
    int glassGx = 0, glassGz = 0;
    bool glassScenario = false;
    float shatterFlash = 0.0f;

    auto clearFields = [&]() {
        std::fill(p.begin(), p.end(), 0.0f);
        std::fill(pOld.begin(), pOld.end(), 0.0f);
        std::fill(pNew.begin(), pNew.end(), 0.0f);
        std::fill(cellEnergy.begin(), cellEnergy.end(), 0.0f);
        std::fill(damping.begin(), damping.end(), 0.0f);
        std::fill(obstacle.begin(), obstacle.end(), 0.0f);
        sources.clear();
        stepCount = 0;
        glassScenario = false;
    };

    auto setupBlackHole = [&]() {
        clearFields();
        heatMode = false;
        freqHz = 500.0f;
        sources.push_back({(int)(nx * 0.2f), (int)(nz * 0.5f), 0.0f});
        float cx = nx * 0.74f, cz = nz * 0.5f, R = 30.0f;
        for (int z = 0; z < nz; ++z) for (int x = 0; x < nx; ++x) {
            float d = std::hypot(x - cx, z - cz);
            if (d < R) damping[idx(x, z)] = std::pow(1.0f - d / R, 3.0f) * 0.35f;
        }
        caption = "Buraco negro acustico: absorcao cresce gradualmente para o centro, sem reflexao abrupta - terminacao anecoica real.";
    };

    auto setupInterferenceHeat = [&]() {
        clearFields();
        heatMode = true;
        freqHz = 500.0f;
        sources.push_back({(int)(nx * 0.2f), (int)(nz * 0.38f), 0.0f});
        sources.push_back({(int)(nx * 0.2f), (int)(nz * 0.62f), 0.0f});
        caption = "Duas fontes coerentes: mapa de intensidade mostra as linhas de interferencia construtiva/destrutiva.";
    };

    auto setupBreak = [&]() {
        clearFields();
        heatMode = false;
        freqHz = 500.0f;
        sources.push_back({(int)(nx * 0.25f), (int)(nz * 0.5f), 0.0f});
        glassScenario = true;
        glass = ResonantObject{};
        glass.resonantFreqHz = 500.0f;
        glassGx = (int)(nx * 0.75f); glassGz = (int)(nz * 0.5f);
        caption = "Copo ressonante afinado igual a fonte - o stress sobe ate partir (fisica do oscilador forcado).";
    };

    auto setupUltrasoundFocus = [&]() {
        clearFields();
        heatMode = true;
        freqHz = 900.0f;
        float arcCx = nx * 0.15f, arcCz = nz * 0.5f, arcR = 34.0f;
        for (int i = -7; i <= 7; ++i) {
            float ang = i * 0.09f;
            sources.push_back({(int)(arcCx + arcR * std::sin(ang)), (int)(arcCz + arcR * std::cos(ang) - arcR), 0.0f});
        }
        caption = "Array em fase (phased array): a mesma tecnica do ultrassom medico/HIFU para focar energia num ponto por interferencia construtiva.";
    };

    auto setupXray = [&]() {
        clearFields();
        heatMode = true;
        freqHz = 1400.0f;
        for (int z = 12; z < nz - 12; z += 3) sources.push_back({4, z, 0.0f});
        float cx = nx * 0.55f, cz = nz * 0.5f;
        for (int z = 0; z < nz; ++z) for (int x = 0; x < nx; ++x) {
            float dx = (x - cx) / 24.0f, dz = (z - cz) / 38.0f;
            if (dx * dx + dz * dz < 1.0f) obstacle[idx(x, z)] = 0.85f;
        }
        caption = "ANALOGIA (nao fisica real): raio-X e radiacao eletromagnetica com interacao quantica, nao a equacao de onda acustica. So reaproveita o motor para mostrar 'sombra' por atenuacao.";
    };

    auto setupDiffraction = [&]() {
        clearFields();
        heatMode = false;
        freqHz = 500.0f;
        sources.push_back({(int)(nx * 0.15f), (int)(nz * 0.5f), 0.0f});
        int wallX = (int)(nx * 0.5f);
        int gapCenter = nz / 2, gapHalf = 4;
        for (int z = 0; z < nz; ++z) {
            if (std::abs(z - gapCenter) > gapHalf) obstacle[idx(wallX, z)] = 0.98f;
        }
        caption = "Onda plana atraves de uma fenda estreita: espalha-se em arcos circulares depois de passar (principio de Huygens).";
    };

    auto setupNoiseCancellation = [&]() {
        clearFields();
        heatMode = true;
        freqHz = 400.0f;
        // Fonte de "ruido" longe; fonte "anti-ruido" e o "ouvido" equidistantes -
        // cancelamento exato no ponto do ouvido por simetria de fase oposta.
        sources.push_back({(int)(nx * 0.1f), (int)(nz * 0.5f), 0.0f});          // ruido
        sources.push_back({(int)(nx * 0.62f), (int)(nz * 0.5f), 3.14159265f});  // anti-ruido (fase oposta)
        caption = "Fonte de 'ruido' + fonte 'anti-ruido' em oposicao de fase, equidistantes do ponto azul ('ouvido') - cancelamento local, o principio dos auscultadores ANC.";
    };

    auto setupStandingWave = [&]() {
        clearFields();
        heatMode = false;
        freqHz = 300.0f;
        int tubeStart = (int)(nx * 0.08f), tubeEnd = (int)(nx * 0.85f);
        int tubeZ0 = (int)(nz * 0.5f) - 6, tubeZ1 = (int)(nz * 0.5f) + 6;
        for (int x = tubeStart; x <= tubeEnd; ++x) {
            obstacle[idx(x, tubeZ0)] = 0.98f;
            obstacle[idx(x, tubeZ1)] = 0.98f;
        }
        for (int z = tubeZ0; z <= tubeZ1; ++z) obstacle[idx(tubeEnd, z)] = 0.98f; // extremo fechado
        sources.push_back({tubeStart + 2, (tubeZ0 + tubeZ1) / 2, 0.0f});
        caption = "Tubo fechado numa ponta: experimenta a frequencia (setas) ate encontrares uma ressonancia - vais ver nos e antinos bem definidos.";
    };

    auto applyScenario = [&](int s) {
        scenario = s;
        switch (s) {
            case 1: setupBlackHole(); break;
            case 2: setupInterferenceHeat(); break;
            case 3: setupBreak(); break;
            case 4: setupUltrasoundFocus(); break;
            case 5: setupXray(); break;
            case 6: setupDiffraction(); break;
            case 7: setupNoiseCancellation(); break;
            case 8: setupStandingWave(); break;
        }
    };

    const int screenWidth = 1050, screenHeight = 800;
    InitWindow(screenWidth, screenHeight, "Acoustic Scenarios - 8 fenomenos de onda");
    SetTargetFPS(60);

    Image img = GenImageColor(nx, nz, BLACK);
    Texture2D tex = LoadTextureFromImage(img);
    SetTextureFilter(tex, TEXTURE_FILTER_BILINEAR);
    std::vector<unsigned char> pixels(static_cast<size_t>(N) * 4);

    applyScenario(1);

    while (!WindowShouldClose()) {
        for (int k = 0; k < 8; ++k) {
            if (IsKeyPressed(KEY_ONE + k)) applyScenario(k + 1);
        }
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) applyScenario(scenario);
        if (IsKeyPressed(KEY_H)) heatMode = !heatMode;
        if (IsKeyPressed(KEY_UP)) freqHz = std::min(2000.0f, freqHz + 20.0f);
        if (IsKeyPressed(KEY_DOWN)) freqHz = std::max(100.0f, freqHz - 20.0f);

        if (!paused) {
            const float dt = 1.0f / 8000.0f;
            float freqNorm = freqHz * dt;
            const int substeps = 3;
            for (int s = 0; s < substeps; ++s) {
                for (int z = 0; z < nz; ++z) {
                    for (int x = 0; x < nx; ++x) {
                        int i = idx(x, z);
                        float reflectAmp = 0.985f;
                        float left  = (x > 0)      ? p[idx(x - 1, z)] : reflectAmp * p[i];
                        float right = (x < nx - 1) ? p[idx(x + 1, z)] : reflectAmp * p[i];
                        float down  = (z > 0)      ? p[idx(x, z - 1)] : reflectAmp * p[i];
                        float up    = (z < nz - 1) ? p[idx(x, z + 1)] : reflectAmp * p[i];
                        float lap = left + right + up + down - 4.0f * p[i];
                        float val = 2.0f * p[i] - pOld[i] + 0.25f * lap;
                        if (damping[i] > 0.0f) val *= (1.0f - damping[i]);
                        if (obstacle[i] > 0.0f) val *= (1.0f - obstacle[i]);
                        pNew[i] = val;
                        cellEnergy[i] = cellEnergy[i] * 0.99f + p[i] * p[i] * 0.01f;
                    }
                }
                for (const auto& src : sources) {
                    float sig = std::sin(2.0f * 3.14159265f * freqNorm * static_cast<float>(stepCount) + src.phaseRad);
                    pNew[idx(src.gx, src.gz)] += sig * 1.3f;
                }
                if (glassScenario) {
                    bool was = glass.shattered;
                    glass.update(p[idx(glassGx, glassGz)], dt);
                    if (glass.shattered && !was) shatterFlash = 1.0f;
                }
                std::swap(pOld, p);
                std::swap(p, pNew);
                ++stepCount;
            }
        }
        if (shatterFlash > 0.0f) shatterFlash = std::max(0.0f, shatterFlash - GetFrameTime() * 0.6f);

        for (int i = 0; i < N; ++i) {
            unsigned char r, g, b;
            if (obstacle[i] > 0.0f) {
                float t = obstacle[i];
                r = static_cast<unsigned char>(210 - t * 90);
                g = static_cast<unsigned char>(205 - t * 90);
                b = static_cast<unsigned char>(195 - t * 90);
            } else if (heatMode) {
                float e = std::clamp(std::sqrt(cellEnergy[i]) * 2.2f, 0.0f, 1.0f);
                if (e < 0.33f) {
                    float t = e / 0.33f;
                    r = static_cast<unsigned char>(20 + t * 160); g = static_cast<unsigned char>(10 + t * 20); b = 10;
                } else if (e < 0.66f) {
                    float t = (e - 0.33f) / 0.33f;
                    r = static_cast<unsigned char>(180 + t * 60); g = static_cast<unsigned char>(30 + t * 110); b = static_cast<unsigned char>(10 + t * 20);
                } else {
                    float t = (e - 0.66f) / 0.34f;
                    r = static_cast<unsigned char>(240 + t * 15); g = static_cast<unsigned char>(140 + t * 105); b = static_cast<unsigned char>(30 + t * 190);
                }
            } else {
                float v = std::clamp(p[i], -1.0f, 1.0f);
                if (v >= 0.0f) {
                    r = static_cast<unsigned char>(240 - v * (240 - 227));
                    g = static_cast<unsigned char>(239 - v * (239 - 73));
                    b = static_cast<unsigned char>(236 - v * (236 - 72));
                } else {
                    float a = -v;
                    r = static_cast<unsigned char>(240 - a * (240 - 42));
                    g = static_cast<unsigned char>(239 - a * (239 - 120));
                    b = static_cast<unsigned char>(236 - a * (236 - 214));
                }
            }
            size_t o = static_cast<size_t>(i) * 4;
            pixels[o] = r; pixels[o + 1] = g; pixels[o + 2] = b; pixels[o + 3] = 255;
        }
        UpdateTexture(tex, pixels.data());

        BeginDrawing();
        ClearBackground(RAYWHITE);

        int viewX = 20, viewY = 20, viewW = screenWidth - 40, viewH = 560;
        DrawTexturePro(tex, Rectangle{0, 0, (float)nx, (float)nz},
                        Rectangle{(float)viewX, (float)viewY, (float)viewW, (float)viewH},
                        Vector2{0, 0}, 0.0f, WHITE);

        auto gridToScreen = [&](int gx, int gz) {
            return Vector2{viewX + (gx / (float)nx) * viewW, viewY + (gz / (float)nz) * viewH};
        };
        for (const auto& src : sources) {
            DrawCircleV(gridToScreen(src.gx, src.gz), 5, Color{210, 60, 50, 255});
        }
        if (scenario == 7) {
            // "Ouvido": ponto equidistante das duas fontes (meio do caminho).
            int earGx = (sources[0].gx + sources[1].gx) / 2, earGz = (sources[0].gz + sources[1].gz) / 2;
            DrawCircleV(gridToScreen(earGx, earGz), 6, Color{50, 110, 210, 255});
        }
        if (glassScenario) {
            Vector2 gs = gridToScreen(glassGx, glassGz);
            if (glass.shattered) {
                for (int k = 0; k < 8; ++k) {
                    float ang = k * 3.14159265f / 4.0f;
                    float len = 8 + 35 * (1.0f - shatterFlash);
                    Vector2 end = {gs.x + std::cos(ang) * len, gs.y + std::sin(ang) * len};
                    DrawLineEx(gs, end, 2.0f, Color{200, 200, 210, static_cast<unsigned char>(220 * shatterFlash + 30)});
                }
                DrawCircleV(gs, 5, Color{160, 160, 165, 200});
            } else {
                float stress = std::clamp(std::fabs(glass.x) / glass.shatterThreshold, 0.0f, 1.0f);
                DrawCircleV(gs, 7 + stress * 5, Color{
                    static_cast<unsigned char>(140 + stress * 100),
                    static_cast<unsigned char>(180 - stress * 100),
                    static_cast<unsigned char>(220 - stress * 60), 220});
            }
        }
        DrawRectangleLines(viewX, viewY, viewW, viewH, Color{120, 120, 120, 255});

        int hy = viewY + viewH + 16;
        const char* names[9] = {"", "1 Buraco negro", "2 Interferencia+calor", "3 Quebra", "4 Foco ultrassom",
                                  "5 Raio-X (analogia)", "6 Difracao/fenda", "7 Cancelamento de ruido", "8 Onda estacionaria"};
        for (int i = 1; i <= 8; ++i) {
            Color c = (i == scenario) ? Color{210, 60, 50, 255} : GRAY;
            DrawText(names[i], viewX + (i - 1) * 128, hy, 13, c);
        }
        DrawText(caption.c_str(), viewX, hy + 26, 15, DARKGRAY);
        if (scenario == 3) {
            float stress = glass.shattered ? 100.0f : std::clamp(std::fabs(glass.x) / glass.shatterThreshold, 0.0f, 1.0f) * 100.0f;
            DrawText(TextFormat("Stress do copo: %.0f%% %s", stress, glass.shattered ? "*** PARTIU ***" : ""),
                      viewX, hy + 50, 16, glass.shattered ? Color{210, 60, 50, 255} : DARKGRAY);
        }
        DrawText(TextFormat("Frequencia: %.0f Hz", freqHz), viewX, hy + 74, 15, DARKGRAY);
        DrawText("1-8: cenario | Setas: frequencia | H: calor/pressao | Espaco: pausa | R: reiniciar",
                  viewX, hy + 98, 14, GRAY);

        EndDrawing();
    }

    UnloadTexture(tex);
    UnloadImage(img);
    CloseWindow();
    return 0;
}
