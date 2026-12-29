// acoustic_player: toca os ficheiros .wav gerados pelo acoustic_demo, com uma
// visualizacao 3D animada EM SINCRONIA com o audio - usa GetMusicTimePlayed()
// como fonte de tempo e as MESMAS formulas de posicao usadas em main.cpp para
// gerar cada ficheiro, por isso o que ves e exatamente o que estas a ouvir.
#include "raylib.h"
#include "../math/Vec3.h"

#include <vector>
#include <string>
#include <cmath>
#include <cstdio>

using acoustics::Vec3;

static Vector3 toRL(const Vec3& v) { return Vector3{v.x, v.y, v.z}; }

enum class SceneKind {
    RoomStatic,     // impulse_response_*.wav, clap_spatialized.wav - sala + fonte fixa
    OrbitMoving,     // moving_source_*.wav - fonte em orbita
    FlybyDoppler,    // doppler_*.wav - fonte em linha reta a alta velocidade
    OcclusionWall,   // occlusion_demo.wav - fonte oscila atras/a frente de uma parede
    NearFieldAxis    // nearfield_demo.wav - fonte oscila perto/longe no eixo X
};

struct Track {
    std::string label;
    std::string path;
    SceneKind kind;
    bool headTracking = false; // so relevante para OrbitMoving
};

// Parametros TEM de bater certo com os usados em main.cpp para gerar estes ficheiros
// (ver comentarios la). Isto e o preco de nao partilhar uma fonte de verdade unica -
// documentado no README como possivel melhoria futura.
constexpr float kOrbitPeriod = 2.0f;
constexpr float kDopplerToneFreq = 300.0f;
constexpr float kOcclusionDuration = 4.0f;
constexpr float kNearFieldDuration = 4.0f;

Vec3 orbitSourcePos(float t) {
    float angle = 2.0f * 3.14159265f * t / kOrbitPeriod;
    return Vec3(2.0f * std::sin(angle), 1.6f, -2.0f * std::cos(angle));
}
float orbitHeadYawDeg(float t, bool tracking) {
    return tracking ? (360.0f * t / kOrbitPeriod) : 0.0f;
}
Vec3 dopplerSourcePos(float t) { return Vec3(3.0f, 0.0f, -90.0f + 60.0f * t); }
Vec3 occlusionSourcePos(float t) {
    float phase = t / kOcclusionDuration * 2.0f * 3.14159265f;
    return Vec3(0.0f, 0.0f, 2.0f + 3.0f * std::sin(phase));
}
Vec3 nearFieldSourcePos(float t) {
    float phase = t / kNearFieldDuration * 2.0f * 3.14159265f;
    float dist = 1.2f - 1.0f * std::sin(phase);
    return Vec3(std::max(0.15f, dist), 0.0f, 0.0f);
}

int main() {
    std::vector<Track> tracks = {
        {"1. IR sala (mono, early+cauda)",     "impulse_response_hybrid.wav",   SceneKind::RoomStatic},
        {"2. IR binaural (estereo, HRTF)",     "impulse_response_binaural.wav", SceneKind::RoomStatic},
        {"3. Clap espacializado",              "clap_spatialized.wav",          SceneKind::RoomStatic},
        {"4. Fonte em orbita (cabeca fixa)",   "moving_source_static_head.wav", SceneKind::OrbitMoving, false},
        {"5. Fonte em orbita (head-tracking)", "moving_source_head_tracking.wav", SceneKind::OrbitMoving, true},
        {"6. Doppler ligado",                  "doppler_on.wav",                SceneKind::FlybyDoppler},
        {"7. Doppler desligado",               "doppler_off.wav",               SceneKind::FlybyDoppler},
        {"8. Oclusao atras de parede",         "occlusion_demo.wav",            SceneKind::OcclusionWall},
        {"9. Near-field (fonte muito perto)",  "nearfield_demo.wav",            SceneKind::NearFieldAxis},
    };

    const int screenWidth = 1100, screenHeight = 720;
    InitWindow(screenWidth, screenHeight, "Acoustic Engine - Player/Visualizador");
    InitAudioDevice();
    SetTargetFPS(60);

    Music music{};
    bool musicLoaded = false;
    int currentTrack = -1;
    int selectedIndex = 0;
    bool paused = false;

    Camera3D camera{};
    camera.up = Vector3{0, 1, 0};
    camera.fovy = 45.0f;
    camera.projection = CAMERA_PERSPECTIVE;
    float orbitAngle = 0.6f;

    auto loadAndPlay = [&](int idx) {
        if (musicLoaded) {
            StopMusicStream(music);
            UnloadMusicStream(music);
            musicLoaded = false;
        }
        if (!FileExists(tracks[idx].path.c_str())) {
            currentTrack = -1;
            return;
        }
        music = LoadMusicStream(tracks[idx].path.c_str());
        PlayMusicStream(music);
        musicLoaded = true;
        currentTrack = idx;
        paused = false;
    };

    while (!WindowShouldClose()) {
        float dt = GetFrameTime();
        orbitAngle += 0.1f * dt;

        if (IsKeyPressed(KEY_UP)) selectedIndex = (selectedIndex - 1 + (int)tracks.size()) % (int)tracks.size();
        if (IsKeyPressed(KEY_DOWN)) selectedIndex = (selectedIndex + 1) % (int)tracks.size();
        if (IsKeyPressed(KEY_ENTER)) loadAndPlay(selectedIndex);
        if (IsKeyPressed(KEY_SPACE) && musicLoaded) {
            paused = !paused;
            if (paused) PauseMusicStream(music); else ResumeMusicStream(music);
        }
        if (IsKeyPressed(KEY_R) && musicLoaded) {
            StopMusicStream(music);
            PlayMusicStream(music);
            paused = false;
        }
        for (int k = KEY_ONE; k <= KEY_NINE; ++k) {
            if (IsKeyPressed(k)) {
                int idx = k - KEY_ONE;
                if (idx < (int)tracks.size()) { selectedIndex = idx; loadAndPlay(idx); }
            }
        }

        float musicTime = 0.0f;
        if (musicLoaded) {
            UpdateMusicStream(music);
            musicTime = GetMusicTimePlayed(music);
            if (!IsMusicStreamPlaying(music) && !paused && musicTime < 0.01f) {
                // stream chegou ao fim (raylib nao repete sozinho aqui) - reinicia.
                PlayMusicStream(music);
            }
        }

        camera.target = Vector3{0, 1.0f, 0};
        camera.position = Vector3{8.0f * std::cos(orbitAngle), 4.5f, 8.0f * std::sin(orbitAngle)};

        BeginDrawing();
        ClearBackground(RAYWHITE);
        BeginMode3D(camera);
        DrawGrid(10, 1.0f);

        if (currentTrack >= 0) {
            const Track& tr = tracks[currentTrack];
            switch (tr.kind) {
                case SceneKind::RoomStatic: {
                    Vec3 source(-2.0f, 1.6f, 0.0f), listener(1.5f, 1.6f, 0.5f);
                    DrawCube(Vector3{0, -0.02f, 0}, 6.0f, 0.04f, 4.0f, Color{170, 130, 90, 255});
                    DrawCubeWires(Vector3{0, 1.5f, 0}, 6.0f, 3.0f, 4.0f, Color{120, 120, 120, 255});
                    DrawSphere(toRL(source), 0.12f, Color{210, 60, 50, 255});
                    DrawSphere(toRL(listener), 0.10f, Color{50, 110, 210, 255});
                    break;
                }
                case SceneKind::OrbitMoving: {
                    Vec3 listener(0, 1.6f, 0);
                    Vec3 source = orbitSourcePos(musicTime);
                    DrawSphere(toRL(listener), 0.12f, Color{50, 110, 210, 255});
                    DrawSphere(toRL(source), 0.15f, Color{210, 60, 50, 255});
                    // Indicador da orientacao da cabeca (seta a apontar para onde a "cara" olha).
                    float yawDeg = orbitHeadYawDeg(musicTime, tr.headTracking);
                    float yawRad = yawDeg * 3.14159265f / 180.0f;
                    Vec3 forward = Vec3(std::sin(yawRad), 0, -std::cos(yawRad));
                    DrawLine3D(toRL(listener), toRL(listener + forward * 0.8f), Color{40, 180, 90, 255});
                    DrawCylinderEx(toRL(listener + forward * 0.8f), toRL(listener + forward * 1.0f), 0.05f, 0.0f, 8, Color{40, 180, 90, 255});
                    // Trilho da orbita.
                    for (int i = 0; i < 64; ++i) {
                        float a0 = 2.0f * 3.14159265f * i / 64.0f, a1 = 2.0f * 3.14159265f * (i + 1) / 64.0f;
                        Vec3 p0(2.0f * std::sin(a0), 1.6f, -2.0f * std::cos(a0));
                        Vec3 p1(2.0f * std::sin(a1), 1.6f, -2.0f * std::cos(a1));
                        DrawLine3D(toRL(p0), toRL(p1), Color{200, 200, 200, 120});
                    }
                    break;
                }
                case SceneKind::FlybyDoppler: {
                    Vec3 listener(0, 0, 0);
                    Vec3 source = dopplerSourcePos(musicTime);
                    DrawSphere(toRL(listener), 0.15f, Color{50, 110, 210, 255});
                    // Cor: azul-ish a aproximar-se, vermelho-ish a afastar-se (convencao Doppler classica).
                    float dtFd = 0.01f;
                    float dPlus = (dopplerSourcePos(musicTime + dtFd) - listener).length();
                    float dMinus = (dopplerSourcePos(musicTime - dtFd) - listener).length();
                    float radialVel = (dPlus - dMinus) / (2.0f * dtFd);
                    Color sourceColor = (radialVel < 0) ? Color{60, 100, 230, 255} : Color{230, 90, 60, 255};
                    DrawSphere(toRL(source), 0.25f, sourceColor);
                    DrawLine3D(Vector3{-100, 0, -100 + 3}, Vector3{100, 0, -100 + 3}, Color{200, 200, 200, 100});
                    break;
                }
                case SceneKind::OcclusionWall: {
                    Vec3 listener(0, 0, 0);
                    Vec3 source = occlusionSourcePos(musicTime);
                    DrawSphere(toRL(listener), 0.15f, Color{50, 110, 210, 255});
                    DrawCube(Vector3{0, 1.0f, 2.0f}, 6.0f, 3.0f, 0.15f, Color{140, 140, 140, 230});
                    bool occluded = source.z > 2.0f;
                    Color sourceColor = occluded ? Color{140, 140, 140, 255} : Color{210, 60, 50, 255};
                    DrawSphere(toRL(source), occluded ? 0.18f : 0.15f, sourceColor);
                    break;
                }
                case SceneKind::NearFieldAxis: {
                    Vec3 listener(0, 0, 0);
                    Vec3 source = nearFieldSourcePos(musicTime);
                    DrawSphere(toRL(listener), 0.15f, Color{50, 110, 210, 255});
                    DrawSphereWires(toRL(listener), 1.0f, 12, 12, Color{200, 200, 200, 90}); // limiar near-field
                    DrawSphere(toRL(source), 0.10f, Color{210, 60, 50, 255});
                    break;
                }
            }
        } else {
            DrawSphere(Vector3{0, 1, 0}, 0.15f, Color{180, 180, 180, 255});
        }

        EndMode3D();

        // --- HUD 2D: lista de faixas ---
        DrawRectangle(0, 0, 380, screenHeight, Color{245, 245, 245, 235});
        DrawText("Acoustic Engine - Player", 16, 14, 20, DARKGRAY);
        DrawText("Setas: navegar | Enter: tocar | Espaco: pausa | R: reiniciar", 16, 40, 13, GRAY);

        int y = 74;
        for (int i = 0; i < (int)tracks.size(); ++i) {
            bool exists = FileExists(tracks[i].path.c_str());
            Color textColor = !exists ? Color{190, 190, 190, 255} : (i == currentTrack ? Color{210, 60, 50, 255} : DARKGRAY);
            const char* prefix = (i == selectedIndex) ? "> " : "  ";
            std::string line = std::string(prefix) + tracks[i].label + (!exists ? "  (nao encontrado)" : "");
            DrawText(line.c_str(), 16, y, 16, textColor);
            y += 26;
        }

        y += 20;
        if (currentTrack >= 0 && musicLoaded) {
            DrawText(TextFormat("A tocar: %s", tracks[currentTrack].label.c_str()), 16, y, 16, DARKGRAY); y += 24;
            DrawText(TextFormat("Tempo: %.2fs / %.2fs", musicTime, GetMusicTimeLength(music)), 16, y, 16, DARKGRAY); y += 24;
            if (paused) { DrawText("PAUSADO", 16, y, 18, Color{210, 60, 50, 255}); y += 24; }

            if (tracks[currentTrack].kind == SceneKind::FlybyDoppler) {
                float dtFd = 0.01f;
                float dPlus = (dopplerSourcePos(musicTime + dtFd) - Vec3(0,0,0)).length();
                float dMinus = (dopplerSourcePos(musicTime - dtFd) - Vec3(0,0,0)).length();
                float radialVel = (dPlus - dMinus) / (2.0f * dtFd);
                float dopplerFactor = 343.0f / (343.0f + radialVel);
                DrawText(TextFormat("Velocidade radial: %.1f m/s", radialVel), 16, y, 15, DARKGRAY); y += 22;
                DrawText(TextFormat("Fator Doppler: %.3fx (%.0fHz)", dopplerFactor, kDopplerToneFreq * dopplerFactor), 16, y, 15, DARKGRAY); y += 22;
            }
            if (tracks[currentTrack].kind == SceneKind::OcclusionWall) {
                Vec3 s = occlusionSourcePos(musicTime);
                bool occ = s.z > 2.0f;
                DrawText(occ ? "Estado: OCLUIDO (atras da parede)" : "Estado: linha de vista livre", 16, y, 15,
                          occ ? Color{140,140,140,255} : Color{40,150,70,255});
                y += 22;
            }
            if (tracks[currentTrack].kind == SceneKind::NearFieldAxis) {
                Vec3 s = nearFieldSourcePos(musicTime);
                DrawText(TextFormat("Distancia: %.2fm", s.length()), 16, y, 15, DARKGRAY); y += 22;
            }
        } else {
            DrawText("Nada a tocar - Enter para tocar a faixa selecionada.", 16, y, 14, GRAY);
            DrawText("(Corre o acoustic_demo primeiro para gerar os .wav)", 16, y + 20, 14, GRAY);
        }

        EndDrawing();
    }

    if (musicLoaded) UnloadMusicStream(music);
    CloseAudioDevice();
    CloseWindow();
    return 0;
}
