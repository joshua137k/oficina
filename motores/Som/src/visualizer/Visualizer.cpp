#include "raylib.h"
#include "raymath.h"
#include "../geometry/Scene.h"
#include "../raytracer/Echogram.h"
#include "RayPathTracer.h"

#include <vector>
#include <cmath>
#include <cstdio>

using acoustics::Vec3;
using acoustics::Scene;
using acoustics::Source;
using acoustics::Listener;
using acoustics::RayPath;
using acoustics::RayPathTracer;

// Converte Vec3 (da engine) para Vector3 (raylib).
static Vector3 toRL(const Vec3& v) { return Vector3{v.x, v.y, v.z}; }

int main() {
    // --- 1. Construir a mesma cena da demo (Fase 0-1) ---
    // Os materiais vivem como variaveis locais (duram o programa todo); a Scene
    // so guarda ponteiros para eles - ver o comentario equivalente em main.cpp.
    acoustics::Material concreteMat = acoustics::Material::concrete();
    acoustics::Material woodMat = acoustics::Material::wood();
    acoustics::Material drywallMat = acoustics::Material::drywall();

    const float roomWidth = 6.0f, roomHeight = 3.0f, roomDepth = 4.0f;
    Scene scene = Scene::makeShoeboxRoom(roomWidth, roomHeight, roomDepth, &concreteMat, &woodMat, &drywallMat);

    Source source;
    source.position = Vec3(-2.0f, 1.6f, 0.0f);

    Listener listener;
    listener.position = Vec3(1.5f, 1.6f, 0.5f);
    listener.radius = 0.15f;

    // Nº de raios reduzido para visualização (não os 50000 usados na analise acustica) -
    // o suficiente para "ver" o som a espalhar-se sem poluir o ecra.
    const int numVisRays = 250;
    const int maxBounces = 10;
    const float speedOfSound = 343.0f;

    std::vector<RayPath> paths = RayPathTracer::trace(scene, source, listener,
                                                        numVisRays, maxBounces, speedOfSound, 40.0f);

    float maxArrival = 0.0f;
    for (const auto& p : paths) {
        if (!p.arrivalTime.empty()) maxArrival = std::max(maxArrival, p.arrivalTime.back());
    }

    // --- 2. Janela raylib ---
    const int screenWidth = 1000, screenHeight = 700;
    InitWindow(screenWidth, screenHeight, "Acoustic Ray Tracer - Visualizador 3D");
    SetTargetFPS(60);

    Camera3D camera{};
    camera.up = Vector3{0.0f, 1.0f, 0.0f};
    camera.fovy = 45.0f;
    camera.projection = CAMERA_PERSPECTIVE;

    Vector3 roomCenter = {0.0f, roomHeight * 0.5f, 0.0f};

    float orbitAngle = 0.5f;      // radianos
    float orbitHeight = 4.0f;     // metros acima do centro
    float orbitRadius = 9.0f;
    bool autoRotate = true;
    bool paused = false;

    // Abrandamento: quanto tempo "de som" passa por segundo real.
    // 0.02 => 1s real == 20ms de som (som abranda ~50x, dá para acompanhar visualmente).
    float soundTimeScale = 0.02f;
    float simTime = 0.0f;

    while (!WindowShouldClose()) {
        float dt = GetFrameTime();

        // --- Controlo de camara (setas para rodar/zoom, R reinicia, espaco pausa) ---
        if (IsKeyDown(KEY_LEFT)) orbitAngle -= 1.2f * dt;
        if (IsKeyDown(KEY_RIGHT)) orbitAngle += 1.2f * dt;
        if (IsKeyDown(KEY_UP)) orbitHeight += 2.0f * dt;
        if (IsKeyDown(KEY_DOWN)) orbitHeight -= 2.0f * dt;
        if (IsKeyDown(KEY_EQUAL) || IsKeyDown(KEY_KP_ADD)) orbitRadius -= 3.0f * dt;
        if (IsKeyDown(KEY_MINUS) || IsKeyDown(KEY_KP_SUBTRACT)) orbitRadius += 3.0f * dt;
        if (IsKeyPressed(KEY_A)) autoRotate = !autoRotate;
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) simTime = 0.0f;
        if (IsKeyDown(KEY_LEFT_BRACKET)) soundTimeScale = std::max(0.002f, soundTimeScale - 0.2f * dt);
        if (IsKeyDown(KEY_RIGHT_BRACKET)) soundTimeScale = std::min(0.5f, soundTimeScale + 0.2f * dt);

        if (autoRotate) orbitAngle += 0.15f * dt;
        if (!paused) {
            simTime += dt * soundTimeScale;
            if (simTime > maxArrival + 0.5f) simTime = 0.0f; // loop, com uma pequena pausa no fim
        }

        camera.target = roomCenter;
        camera.position = Vector3{
            roomCenter.x + orbitRadius * cosf(orbitAngle),
            roomCenter.y + orbitHeight,
            roomCenter.z + orbitRadius * sinf(orbitAngle)
        };

        // --- Deteta se algum marcador esta neste instante perto do ouvinte (para "flash") ---
        bool listenerHitNow = false;
        int arrivedCount = 0;

        BeginDrawing();
        ClearBackground(RAYWHITE);

        BeginMode3D(camera);

        // Chao (madeira) e contorno da sala (paredes/teto, so wireframe para nao tapar os raios).
        DrawCube(Vector3{0, -0.02f, 0}, roomWidth, 0.04f, roomDepth, Color{170, 130, 90, 255});
        DrawCubeWires(roomCenter, roomWidth, roomHeight, roomDepth, Color{120, 120, 120, 255});
        DrawGrid(10, 1.0f);

        // Fonte (vermelho) e ouvinte (azul, com esfera do raio de deteccao a tracejado).
        DrawSphere(toRL(source.position), 0.12f, Color{210, 60, 50, 255});
        DrawSphereWires(toRL(listener.position), listener.radius, 8, 8, Color{50, 110, 210, 255});
        DrawSphere(toRL(listener.position), 0.05f, Color{50, 110, 210, 255});

        // Cada raio: percurso completo (linha fraca) + marcador a viajar (esfera pequena).
        for (const auto& path : paths) {
            if (path.points.size() < 2) continue;

            Color trailColor = path.reachesListener ? Color{240, 170, 40, 90} : Color{150, 150, 150, 40};
            for (size_t i = 0; i + 1 < path.points.size(); ++i) {
                DrawLine3D(toRL(path.points[i]), toRL(path.points[i + 1]), trailColor);
            }

            float lastT = path.arrivalTime.back();
            if (simTime > lastT) { arrivedCount++; continue; } // este raio ja chegou ao fim do seu percurso

            // Encontrar o segmento correspondente ao simTime atual e interpolar a posicao.
            for (size_t i = 0; i + 1 < path.arrivalTime.size(); ++i) {
                float t0 = path.arrivalTime[i], t1 = path.arrivalTime[i + 1];
                if (simTime >= t0 && simTime <= t1) {
                    float f = (t1 > t0) ? (simTime - t0) / (t1 - t0) : 0.0f;
                    Vec3 pos = path.points[i] + (path.points[i + 1] - path.points[i]) * f;

                    if (path.reachesListener && (pos - listener.position).length() <= listener.radius) {
                        listenerHitNow = true;
                    }

                    Color marker = path.reachesListener ? Color{250, 140, 20, 255} : Color{90, 90, 90, 200};
                    DrawSphere(toRL(pos), 0.035f, marker);
                    break;
                }
            }
        }

        if (listenerHitNow) {
            DrawSphere(toRL(listener.position), 0.16f, Color{255, 230, 90, 120});
        }

        EndMode3D();

        // --- HUD 2D ---
        DrawText(TextFormat("Tempo de som: %.1f ms  (loop ate %.1f ms)", simTime * 1000.0f, maxArrival * 1000.0f),
                  10, 10, 20, DARKGRAY);
        DrawText(TextFormat("Abrandamento: 1s real = %.1f ms de som  ( [ / ] para ajustar )", soundTimeScale * 1000.0f),
                  10, 34, 18, DARKGRAY);
        DrawText(TextFormat("Raios que chegam ao ouvinte: %d / %d", arrivedCount, numVisRays), 10, 58, 18, DARKGRAY);
        DrawText("Setas: rodar/zoom camara | A: auto-rotacao | Espaco: pausa | R: reiniciar",
                  10, screenHeight - 26, 16, GRAY);

        EndDrawing();
    }

    CloseWindow();
    return 0;
}
