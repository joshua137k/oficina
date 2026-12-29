// acoustic_wave_visualizer: simulacao de onda acustica 2D (FDTD - Finite
// Difference Time Domain) numa fatia horizontal da sala REAL definida em
// Scene (mesma geometria/materiais do resto do projeto), renderizada como
// mapa de calor. Mostra propagacao, reflexao (calibrada pela absorcao do
// material na banda de frequencia mais proxima), interferencia construtiva/
// destrutiva entre 1 ou 2 fontes, um mapa de INTENSIDADE/energia (modo 'H'),
// o calor acumulado nas paredes pela energia absorvida, e um objeto
// ressonante ("copo de vidro") que parte quando a frequencia bate perto da
// sua ressonancia natural (fisica validada em tests/test_resonance.cpp).
//
// SIMPLIFICACOES (documentadas, tal como o resto do projeto):
// - E uma fatia 2D (vista de cima), nao uma simulacao 3D completa - o custo
//   computacional de FDTD 3D em tempo real seria muito maior.
// - O limite da sala e tratado como uma fronteira parcialmente refletora,
//   com amplitude de reflexao = sqrt(1 - absorcao_do_material_na_banda) -
//   fisicamente motivado, mas simplificado (nao modela a fase da reflexao
//   nem angulos de incidencia, so a magnitude).
// - A resolucao da grelha (~25 celulas/metro) da uma boa representacao ate
//   ~1.5-2kHz; acima disso a dispersao numerica comeca a distorcer a forma
//   de onda (regra pratica: precisa de ~8-10 celulas por comprimento de onda).
// - O "calor" nas paredes e uma DRAMATIZACAO VISUAL de um facto real (energia
//   absorvida acustica converte-se em calor por atrito interno no material),
//   mas a subida de temperatura real seria fisicamente irrelevante (frações
//   de milikelvin) - aqui a acumulacao esta exagerada de proposito para se
//   ver, nao e uma previsao termica calibrada.
// - O objeto ressonante e um oscilador harmonico amortecido e forcado
//   classico (a mesma fisica do "cantor de opera parte o copo") - real na
//   forma, mas o objeto em si e imaginario/simbolico, nao um copo modelado
//   em detalhe (geometria, espessura, material especifico, etc.).
#include "raylib.h"
#include "../geometry/Scene.h"
#include "../engine/ResonantObject.h"
#include <vector>
#include <cmath>
#include <algorithm>
#include <deque>

using namespace acoustics;

int main() {
    // --- 1. A MESMA sala/materiais usados no resto da demo (main.cpp) ---
    acoustics::Material concreteMat = acoustics::Material::concrete();
    acoustics::Material woodMat = acoustics::Material::wood();
    acoustics::Material drywallMat = acoustics::Material::drywall();
    const float roomWidth = 6.0f, roomDepth = 4.0f; // eixo X e Z (fatia horizontal)

    Vec3 sourcePos(-2.0f, 1.6f, 0.0f);
    Vec3 listenerPos(1.5f, 1.6f, 0.5f);
    Vec3 glassPos(2.3f, 1.6f, -1.5f); // canto da sala, perto de duas paredes

    // --- 2. Grelha FDTD: ~25 celulas/metro ---
    const float cellsPerMeter = 25.0f;
    const int nx = static_cast<int>(roomWidth * cellsPerMeter);
    const int nz = static_cast<int>(roomDepth * cellsPerMeter);
    const int N = nx * nz;
    const float courant = 0.5f;
    const float speedOfSound = 343.0f;
    const float dx = 1.0f / cellsPerMeter;
    const float dt = courant * dx / speedOfSound; // segundos por passo da simulacao

    auto worldToGrid = [&](const Vec3& worldPos) {
        int gx = static_cast<int>((worldPos.x + roomWidth * 0.5f) * cellsPerMeter);
        int gz = static_cast<int>((worldPos.z + roomDepth * 0.5f) * cellsPerMeter);
        gx = std::clamp(gx, 1, nx - 2);
        gz = std::clamp(gz, 1, nz - 2);
        return std::pair<int, int>(gx, gz);
    };

    auto [sourceGx, sourceGz] = worldToGrid(sourcePos);
    auto [listenerGx, listenerGz] = worldToGrid(listenerPos);
    auto [source2Gx, source2Gz] = worldToGrid(Vec3(-2.0f, 1.6f, 1.3f));
    auto [glassGx, glassGz] = worldToGrid(glassPos);

    std::vector<float> p(N, 0.0f), pOld(N, 0.0f), pNew(N, 0.0f);
    std::vector<float> cellEnergy(N, 0.0f); // media movel de p^2, para o mapa de intensidade
    auto idx = [&](int x, int z) { return z * nx + x; };

    int numSources = 1;
    float freqHz = 500.0f;
    long long stepCount = 0;
    bool paused = false;
    bool heatMode = false;
    bool glassEnabled = true;

    // Calor acumulado nas 4 paredes (esquerda=-X, direita=+X, cima=-Z, baixo=+Z).
    float wallHeat[4] = {0, 0, 0, 0};
    const float wallHeatCooling = 0.9995f;

    ResonantObject glass;
    glass.resonantFreqHz = 440.0f;
    float shatterFlashTimer = 0.0f;

    auto reset = [&]() {
        std::fill(p.begin(), p.end(), 0.0f);
        std::fill(pOld.begin(), pOld.end(), 0.0f);
        std::fill(pNew.begin(), pNew.end(), 0.0f);
        std::fill(cellEnergy.begin(), cellEnergy.end(), 0.0f);
        wallHeat[0] = wallHeat[1] = wallHeat[2] = wallHeat[3] = 0.0f;
        glass.reset();
        stepCount = 0;
    };

    // --- 3. Janela raylib ---
    const int screenWidth = 1000, screenHeight = 800;
    InitWindow(screenWidth, screenHeight, "Acoustic Wave Visualizer - FDTD, energia e ressonancia");
    SetTargetFPS(60);

    Image img = GenImageColor(nx, nz, BLACK);
    Texture2D tex = LoadTextureFromImage(img);
    SetTextureFilter(tex, TEXTURE_FILTER_BILINEAR);
    std::vector<unsigned char> pixels(static_cast<size_t>(N) * 4);

    std::deque<float> listenerHistory;
    const size_t maxHistory = 400;

    while (!WindowShouldClose()) {
        float frameDt = GetFrameTime();
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) reset();
        if (IsKeyPressed(KEY_ONE)) { numSources = 1; reset(); }
        if (IsKeyPressed(KEY_TWO)) { numSources = 2; reset(); }
        if (IsKeyPressed(KEY_UP)) freqHz = std::min(2000.0f, freqHz + 50.0f);
        if (IsKeyPressed(KEY_DOWN)) freqHz = std::max(100.0f, freqHz - 50.0f);
        if (IsKeyPressed(KEY_H)) heatMode = !heatMode;
        if (IsKeyPressed(KEY_G)) glassEnabled = !glassEnabled;
        if (IsKeyPressed(KEY_LEFT_BRACKET)) glass.resonantFreqHz = std::max(100.0f, glass.resonantFreqHz - 20.0f);
        if (IsKeyPressed(KEY_RIGHT_BRACKET)) glass.resonantFreqHz = std::min(2000.0f, glass.resonantFreqHz + 20.0f);

        int bandIdx = 0;
        float bestDiff = 1e30f;
        for (int b = 0; b < kNumBands; ++b) {
            float diff = std::fabs(kOctaveBands[b] - freqHz);
            if (diff < bestDiff) { bestDiff = diff; bandIdx = b; }
        }
        float absorption = concreteMat.absorption[bandIdx];
        float reflectAmp = std::sqrt(std::max(0.0f, 1.0f - absorption));

        if (!paused) {
            float freqNorm = freqHz * dt;
            const int substeps = 2;
            for (int s = 0; s < substeps; ++s) {
                for (int z = 0; z < nz; ++z) {
                    for (int x = 0; x < nx; ++x) {
                        int i = idx(x, z);
                        float left  = (x > 0)     ? p[idx(x - 1, z)] : reflectAmp * p[i];
                        float right = (x < nx - 1) ? p[idx(x + 1, z)] : reflectAmp * p[i];
                        float down  = (z > 0)     ? p[idx(x, z - 1)] : reflectAmp * p[i];
                        float up    = (z < nz - 1) ? p[idx(x, z + 1)] : reflectAmp * p[i];
                        float lap = left + right + up + down - 4.0f * p[i];
                        pNew[i] = 2.0f * p[i] - pOld[i] + courant * courant * lap;
                        cellEnergy[i] = cellEnergy[i] * 0.995f + p[i] * p[i] * 0.005f;
                    }
                }
                float injection = std::sin(2.0f * 3.14159265f * freqNorm * static_cast<float>(stepCount)) * 1.3f;
                pNew[idx(sourceGx, sourceGz)] += injection;
                if (numSources == 2) pNew[idx(source2Gx, source2Gz)] += injection;

                // --- Calor das paredes: energia incidente na fronteira * absorcao do material ---
                for (int z = 0; z < nz; ++z) {
                    wallHeat[0] += p[idx(0, z)] * p[idx(0, z)] * absorption * 0.02f;
                    wallHeat[1] += p[idx(nx - 1, z)] * p[idx(nx - 1, z)] * absorption * 0.02f;
                }
                for (int x = 0; x < nx; ++x) {
                    wallHeat[2] += p[idx(x, 0)] * p[idx(x, 0)] * absorption * 0.02f;
                    wallHeat[3] += p[idx(x, nz - 1)] * p[idx(x, nz - 1)] * absorption * 0.02f;
                }
                for (int w = 0; w < 4; ++w) wallHeat[w] *= wallHeatCooling;

                // --- Objeto ressonante ---
                if (glassEnabled) {
                    bool wasShattered = glass.shattered;
                    glass.update(p[idx(glassGx, glassGz)], dt);
                    if (glass.shattered && !wasShattered) shatterFlashTimer = 1.0f;
                }

                std::swap(pOld, p);
                std::swap(p, pNew);
                ++stepCount;
            }

            listenerHistory.push_back(p[idx(listenerGx, listenerGz)]);
            if (listenerHistory.size() > maxHistory) listenerHistory.pop_front();
        }

        if (shatterFlashTimer > 0.0f) shatterFlashTimer = std::max(0.0f, shatterFlashTimer - frameDt * 0.6f);

        // --- Render do mapa (pressao ou intensidade/calor, consoante o modo) ---
        for (int i = 0; i < N; ++i) {
            unsigned char r, g, b;
            if (heatMode) {
                // Colormap "quente": preto -> vermelho -> laranja -> amarelo -> branco.
                float e = std::clamp(std::sqrt(cellEnergy[i]) * 2.2f, 0.0f, 1.0f);
                if (e < 0.33f) {
                    float t = e / 0.33f;
                    r = static_cast<unsigned char>(20 + t * (180 - 20));
                    g = static_cast<unsigned char>(10 + t * 20);
                    b = 10;
                } else if (e < 0.66f) {
                    float t = (e - 0.33f) / 0.33f;
                    r = static_cast<unsigned char>(180 + t * (240 - 180));
                    g = static_cast<unsigned char>(30 + t * (140 - 30));
                    b = static_cast<unsigned char>(10 + t * 20);
                } else {
                    float t = (e - 0.66f) / 0.34f;
                    r = static_cast<unsigned char>(240 + t * 15);
                    g = static_cast<unsigned char>(140 + t * (245 - 140));
                    b = static_cast<unsigned char>(30 + t * (220 - 30));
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

        int viewX = 20, viewY = 20, viewW = screenWidth - 40, viewH = 520;
        DrawTexturePro(tex, Rectangle{0, 0, (float)nx, (float)nz},
                        Rectangle{(float)viewX, (float)viewY, (float)viewW, (float)viewH},
                        Vector2{0, 0}, 0.0f, WHITE);

        auto gridToScreen = [&](int gx, int gz) {
            float sx = viewX + (gx / (float)nx) * viewW;
            float sy = viewY + (gz / (float)nz) * viewH;
            return Vector2{sx, sy};
        };

        // --- Bordas da sala coloridas pelo calor acumulado em cada parede ---
        auto heatColor = [](float h) {
            float t = std::clamp(h, 0.0f, 1.0f);
            return Color{
                static_cast<unsigned char>(120 + t * (255 - 120)),
                static_cast<unsigned char>(120 - t * 90),
                static_cast<unsigned char>(120 - t * 100),
                255
            };
        };
        float maxHeatForNorm = 40.0f; // calibrado empiricamente para o intervalo visual
        int wallThick = 5;
        DrawRectangle(viewX - wallThick, viewY, wallThick, viewH, heatColor(wallHeat[0] / maxHeatForNorm));
        DrawRectangle(viewX + viewW, viewY, wallThick, viewH, heatColor(wallHeat[1] / maxHeatForNorm));
        DrawRectangle(viewX, viewY - wallThick, viewW, wallThick, heatColor(wallHeat[2] / maxHeatForNorm));
        DrawRectangle(viewX, viewY + viewH, viewW, wallThick, heatColor(wallHeat[3] / maxHeatForNorm));

        Vector2 srcScreen = gridToScreen(sourceGx, sourceGz);
        Vector2 lisScreen = gridToScreen(listenerGx, listenerGz);
        DrawCircleV(srcScreen, 6, Color{210, 60, 50, 255});
        DrawCircleV(lisScreen, 6, Color{50, 110, 210, 255});
        if (numSources == 2) {
            Vector2 src2Screen = gridToScreen(source2Gx, source2Gz);
            DrawCircleV(src2Screen, 6, Color{210, 60, 50, 255});
        }

        // --- Objeto ressonante ("copo") ---
        if (glassEnabled) {
            Vector2 glassScreen = gridToScreen(glassGx, glassGz);
            float stress = std::clamp(std::fabs(glass.x) / glass.shatterThreshold, 0.0f, 1.0f);
            if (glass.shattered) {
                Color flashColor = Color{255, 255, 255, static_cast<unsigned char>(180 * shatterFlashTimer)};
                DrawCircleV(glassScreen, 9 + 30 * (1.0f - shatterFlashTimer), Color{255, 255, 255, static_cast<unsigned char>(200 * shatterFlashTimer)});
                for (int k = 0; k < 8; ++k) {
                    float ang = k * 3.14159265f / 4.0f;
                    float len = 10 + 40 * (1.0f - shatterFlashTimer);
                    Vector2 end = {glassScreen.x + std::cos(ang) * len, glassScreen.y + std::sin(ang) * len};
                    DrawLineEx(glassScreen, end, 2.0f, Color{200, 200, 210, static_cast<unsigned char>(220 * shatterFlashTimer + 30)});
                }
                DrawCircleV(glassScreen, 5, Color{160, 160, 165, 200});
            } else {
                Color glassColor = Color{
                    static_cast<unsigned char>(140 + stress * 100),
                    static_cast<unsigned char>(180 - stress * 100),
                    static_cast<unsigned char>(220 - stress * 60),
                    220
                };
                DrawCircleV(glassScreen, 7 + stress * 5, glassColor);
                DrawCircleLines((int)glassScreen.x, (int)glassScreen.y, 9 + stress * 5, Color{80, 80, 100, 180});
            }
        }

        DrawRectangleLines(viewX, viewY, viewW, viewH, Color{120, 120, 120, 255});

        // --- Oscilograma ---
        int oscY = viewY + viewH + 20, oscH = 80;
        DrawRectangle(viewX, oscY, viewW, oscH, Color{245, 245, 245, 255});
        DrawRectangleLines(viewX, oscY, viewW, oscH, Color{200, 200, 200, 255});
        DrawLine(viewX, oscY + oscH / 2, viewX + viewW, oscY + oscH / 2, Color{220, 220, 220, 255});
        if (listenerHistory.size() > 1) {
            for (size_t i = 0; i + 1 < listenerHistory.size(); ++i) {
                float x0 = viewX + (i / (float)maxHistory) * viewW;
                float x1 = viewX + ((i + 1) / (float)maxHistory) * viewW;
                float y0 = oscY + oscH / 2 - std::clamp(listenerHistory[i], -1.0f, 1.0f) * (oscH * 0.45f);
                float y1 = oscY + oscH / 2 - std::clamp(listenerHistory[i + 1], -1.0f, 1.0f) * (oscH * 0.45f);
                DrawLine((int)x0, (int)y0, (int)x1, (int)y1, Color{50, 110, 210, 255});
            }
        }
        DrawText("Pressao no ouvinte", viewX + 6, oscY + 4, 13, GRAY);

        // --- HUD ---
        int hy = oscY + oscH + 12;
        DrawText(TextFormat("Frequencia: %.0f Hz  |  Modo: %s  (H alterna)", freqHz, heatMode ? "INTENSIDADE/CALOR" : "pressao"),
                  viewX, hy, 16, DARKGRAY);
        DrawText(TextFormat("Absorcao do betao nesta banda: %.0f%%  ->  reflete %.0f%% da amplitude",
                              absorption * 100.0f, reflectAmp * 100.0f), viewX, hy + 20, 16, DARKGRAY);
        DrawText(TextFormat("Calor das paredes (E/D/C/B): %.0f%% %.0f%% %.0f%% %.0f%%",
                              std::min(100.0f, wallHeat[0]/maxHeatForNorm*100), std::min(100.0f, wallHeat[1]/maxHeatForNorm*100),
                              std::min(100.0f, wallHeat[2]/maxHeatForNorm*100), std::min(100.0f, wallHeat[3]/maxHeatForNorm*100)),
                  viewX, hy + 40, 16, DARKGRAY);
        if (glassEnabled) {
            float stress = std::clamp(std::fabs(glass.x) / glass.shatterThreshold, 0.0f, 1.0f);
            Color stressColor = glass.shattered ? Color{210, 60, 50, 255} : DARKGRAY;
            DrawText(TextFormat("Copo ressonante: %.0fHz (['/']')  |  stress: %.0f%%  %s",
                                  glass.resonantFreqHz, stress * 100.0f, glass.shattered ? "*** PARTIU ***" : ""),
                      viewX, hy + 60, 16, stressColor);
        }
        DrawText(TextFormat("Fontes: %d (1/2)   %s", numSources, paused ? "[PAUSADO]" : ""),
                  viewX, hy + 80, 16, paused ? Color{210, 60, 50, 255} : DARKGRAY);
        DrawText("Setas: frequencia | H: mapa de calor | G: copo | [ ]: afinar copo | Espaco: pausa | R: reiniciar",
                  viewX, hy + 104, 14, GRAY);

        EndDrawing();
    }

    UnloadTexture(tex);
    UnloadImage(img);
    CloseWindow();
    return 0;
}
