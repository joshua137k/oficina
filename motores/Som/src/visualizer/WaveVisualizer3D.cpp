// acoustic_wave_visualizer_3d: simulacao de onda acustica 3D (FDTD - Finite
// Difference Time Domain) na sala REAL definida em Scene (mesma geometria e
// materiais do resto do projeto), renderizada como VOLUME 3D.
//
// Dois modos de visualizacao (tecla V):
//   - SLICES (omissao): 3 cortes ortogonais (XY / XZ / YZ) que passam pela
//     fonte, coloridos por pressao ou intensidade. E assim que se ve o campo
//     3D a propagar em todas as direcoes, como uma "ecografia" do som.
//   - VOXELS: nuvem de cubinhos so nas celulas com amplitude significativa -
//     mais lento, mas mostra literalmente o volume de energia.
//
// A fisica e a extensao direta do visualizador 2D para 3 vizinhos extra (o
// laplaciano passa de 4 para 6 vizinhos). Condicao de estabilidade de Courant
// em 3D: c*dt/dx <= 1/sqrt(3) ~= 0.577. Usamos courant = 0.5 (coeficiente
// 0.25 * 6 vizinhos = 1.5 <= 2), portanto estavel.
//
// SIMPLIFICACOES (as mesmas do 2D, agora em 3D):
//   - Fronteiras tratadas como refletoras parciais com amplitude
//     sqrt(1 - absorcao_do_material_na_banda) - modela magnitude, nao fase.
//   - Resolucao ~9 celulas/metro -> representa bem ate ~1kHz; acima disso ha
//     dispersao numerica (regra: ~8-10 celulas por comprimento de onda).
//   - O "copo" ressonante continua a ser o oscilador forcado de
//     ResonantObject.h (a mesma fisica validada em test_resonance.cpp).
#include "raylib.h"
#include "rlgl.h"
#include "../geometry/Material.h"
#include "../engine/ResonantObject.h"
#include "../math/Vec3.h"
#include <vector>
#include <cmath>
#include <algorithm>
using namespace acoustics;

// Escreve um quad 3D com textura (usado para desenhar os cortes do volume).
static void DrawQuad3DTextured(Vector3 center, Vector3 right, Vector3 up,
                               float halfW, float halfH, Texture2D tex) {
    Vector3 rx = { right.x*halfW, right.y*halfW, right.z*halfW };
    Vector3 ux = { up.x*halfH,   up.y*halfH,   up.z*halfH   };
    rlSetTexture(tex.id);
    rlBegin(RL_QUADS);
        rlTexCoord2f(0, 1); rlVertex3f(center.x - rx.x - ux.x, center.y - rx.y - ux.y, center.z - rx.z - ux.z);
        rlTexCoord2f(1, 1); rlVertex3f(center.x + rx.x - ux.x, center.y + rx.y - ux.y, center.z + rx.z - ux.z);
        rlTexCoord2f(1, 0); rlVertex3f(center.x + rx.x + ux.x, center.y + rx.y + ux.y, center.z + rx.z + ux.z);
        rlTexCoord2f(0, 0); rlVertex3f(center.x - rx.x + ux.x, center.y - rx.y + ux.y, center.z - rx.z + ux.z);
    rlEnd();
    rlSetTexture(0);
}

// Colormap partilhado (pressao ou intensidade) -> RGBA. 'a' = alpha por intensidade.
static Color colorPressure(float v) {
    v = std::clamp(v, -1.0f, 1.0f);
    unsigned char r, g, b;
    if (v >= 0.0f) {
        r = (unsigned char)(240 - v * (240 - 227));
        g = (unsigned char)(239 - v * (239 - 73));
        b = (unsigned char)(236 - v * (236 - 72));
    } else {
        float a = -v;
        r = (unsigned char)(240 - a * (240 - 42));
        g = (unsigned char)(239 - a * (239 - 120));
        b = (unsigned char)(236 - a * (236 - 214));
    }
    unsigned char alpha = (unsigned char)(std::clamp(std::fabs(v), 0.0f, 1.0f) * 255);
    return Color{ r, g, b, alpha };
}
static Color colorHeat(float e) {
    e = std::clamp(e, 0.0f, 1.0f);
    unsigned char r, g, b;
    if (e < 0.33f)      { float t = e / 0.33f;          r = (unsigned char)(20 + t*160);  g = (unsigned char)(10 + t*20);   b = 10; }
    else if (e < 0.66f) { float t = (e - 0.33f) / 0.33f; r = (unsigned char)(180 + t*60);  g = (unsigned char)(30 + t*110);  b = (unsigned char)(10 + t*20); }
    else                { float t = (e - 0.66f) / 0.34f; r = (unsigned char)(240 + t*15);  g = (unsigned char)(140 + t*105); b = (unsigned char)(30 + t*190); }
    unsigned char alpha = (unsigned char)(e * 255);
    return Color{ r, g, b, alpha };
}

int main() {
    // --- 1. Sala / materiais (os mesmos da demo principal) ---
    Material concreteMat = Material::concrete();
    const float roomWidth = 6.0f, roomHeight = 3.0f, roomDepth = 4.0f;
    Vec3 sourcePos(-2.0f, 1.5f, 0.0f);
    Vec3 source2Pos(-2.0f, 1.5f, 1.3f);
    Vec3 listenerPos(1.5f, 1.5f, 0.5f);
    Vec3 glassPos(2.3f, 1.0f, -1.5f);

    // --- 2. Grelha FDTD 3D (~9 celulas/metro) ---
    const float cellsPerMeter = 9.0f;
    const int nx = (int)(roomWidth  * cellsPerMeter);
    const int ny = (int)(roomHeight * cellsPerMeter);
    const int nz = (int)(roomDepth  * cellsPerMeter);
    const int N  = nx * ny * nz;
    const float courant = 0.5f;
    const float speedOfSound = 343.0f;
    const float dx = 1.0f / cellsPerMeter;
    const float dt = courant * dx / speedOfSound;
    const float coeff = courant * courant; // (c*dt/dx)^2 = 0.25 -> estavel em 3D

    auto idx = [&](int x, int y, int z) { return (y * nz + z) * nx + x; };
    auto clampGrid = [&](int v, int lo, int hi) { return std::clamp(v, lo, hi); };
    auto worldToGrid = [&](const Vec3& p) {
        int gx = clampGrid((int)((p.x + roomWidth*0.5f) * cellsPerMeter), 1, nx-2);
        int gy = clampGrid((int)( p.y                  * cellsPerMeter), 1, ny-2);
        int gz = clampGrid((int)((p.z + roomDepth*0.5f) * cellsPerMeter), 1, nz-2);
        return std::make_tuple(gx, gy, gz);
    };
    auto gridToWorld = [&](int gx, int gy, int gz) {
        return Vec3(-roomWidth*0.5f + (gx+0.5f)/cellsPerMeter,
                    (gy+0.5f)/cellsPerMeter,
                    -roomDepth*0.5f + (gz+0.5f)/cellsPerMeter);
    };

    auto [sgx, sgy, sgz]   = worldToGrid(sourcePos);
    auto [s2gx, s2gy, s2gz] = worldToGrid(source2Pos);
    auto [lgx, lgy, lgz]   = worldToGrid(listenerPos);
    auto [ggx, ggy, ggz]   = worldToGrid(glassPos);

    std::vector<float> p(N,0), pOld(N,0), pNew(N,0), cellEnergy(N,0);

    int numSources = 1;
    float freqHz = 500.0f;
    long long stepCount = 0;
    bool paused = false;
    bool heatMode = false;
    bool voxelMode = false;
    bool glassEnabled = true;
    ResonantObject glass; glass.resonantFreqHz = 440.0f;
    float shatterFlash = 0.0f;

    auto reset = [&]() {
        std::fill(p.begin(), p.end(), 0.0f);
        std::fill(pOld.begin(), pOld.end(), 0.0f);
        std::fill(pNew.begin(), pNew.end(), 0.0f);
        std::fill(cellEnergy.begin(), cellEnergy.end(), 0.0f);
        glass.reset(); stepCount = 0;
    };

    // --- 3. Janela / camara ---
    const int screenWidth = 1100, screenHeight = 760;
    InitWindow(screenWidth, screenHeight, "Acoustic Wave Visualizer 3D - FDTD");
    SetTargetFPS(60);

    Camera3D camera = {};
    camera.up = {0,1,0};
    camera.fovy = 45.0f;
    camera.projection = CAMERA_PERSPECTIVE;
    Vector3 roomCenter = { 0, roomHeight*0.5f, 0 };
    float orbitAngle = 0.7f, orbitHeight = 4.0f, orbitRadius = 9.0f;
    bool autoRotate = true;

    // --- 4. Texturas dos 3 cortes ---
    Image imgYZ = GenImageColor(nz, ny, BLACK); // plano x=cte  (z horizontal, y vertical)
    Image imgXZ = GenImageColor(nx, nz, BLACK); // plano y=cte  (x horizontal, z vertical)
    Image imgXY = GenImageColor(nx, ny, BLACK); // plano z=cte  (x horizontal, y vertical)
    Texture2D texYZ = LoadTextureFromImage(imgYZ);
    Texture2D texXZ = LoadTextureFromImage(imgXZ);
    Texture2D texXY = LoadTextureFromImage(imgXY);
    SetTextureFilter(texYZ, TEXTURE_FILTER_BILINEAR);
    SetTextureFilter(texXZ, TEXTURE_FILTER_BILINEAR);
    SetTextureFilter(texXY, TEXTURE_FILTER_BILINEAR);
    std::vector<unsigned char> pixYZ((size_t)nz*ny*4), pixXZ((size_t)nx*nz*4), pixXY((size_t)nx*ny*4);

    while (!WindowShouldClose()) {
        float frameDt = GetFrameTime();

        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) reset();
        if (IsKeyPressed(KEY_ONE)) { numSources = 1; reset(); }
        if (IsKeyPressed(KEY_TWO)) { numSources = 2; reset(); }
        if (IsKeyPressed(KEY_UP))   freqHz = std::min(1500.0f, freqHz + 50.0f);
        if (IsKeyPressed(KEY_DOWN)) freqHz = std::max(100.0f,  freqHz - 50.0f);
        if (IsKeyPressed(KEY_H)) heatMode = !heatMode;
        if (IsKeyPressed(KEY_V)) voxelMode = !voxelMode;
        if (IsKeyPressed(KEY_G)) glassEnabled = !glassEnabled;
        if (IsKeyPressed(KEY_LEFT_BRACKET))  glass.resonantFreqHz = std::max(100.0f,  glass.resonantFreqHz - 20.0f);
        if (IsKeyPressed(KEY_RIGHT_BRACKET)) glass.resonantFreqHz = std::min(2000.0f, glass.resonantFreqHz + 20.0f);
        if (IsKeyDown(KEY_LEFT))  orbitAngle -= 1.2f*frameDt;
        if (IsKeyDown(KEY_RIGHT)) orbitAngle += 1.2f*frameDt;
        if (IsKeyDown(KEY_UP))    orbitHeight += 2.0f*frameDt;
        if (IsKeyDown(KEY_DOWN))  orbitHeight -= 2.0f*frameDt;
        if (IsKeyPressed(KEY_A)) autoRotate = !autoRotate;
        if (autoRotate) orbitAngle += 0.12f*frameDt;

        // Banda mais proxima -> absorcao do betao -> amplitude de reflexao.
        int bandIdx = 0; float bestDiff = 1e30f;
        for (int b = 0; b < kNumBands; ++b) {
            float d = std::fabs(kOctaveBands[b] - freqHz);
            if (d < bestDiff) { bestDiff = d; bandIdx = b; }
        }
        float absorption = concreteMat.absorption[bandIdx];
        float reflectAmp = std::sqrt(std::max(0.0f, 1.0f - absorption));

        // --- 5. Passo FDTD 3D ---
        if (!paused) {
            float freqNorm = freqHz * dt;
            const int substeps = 3;
            for (int s = 0; s < substeps; ++s) {
                for (int y = 0; y < ny; ++y) {
                    for (int z = 0; z < nz; ++z) {
                        for (int x = 0; x < nx; ++x) {
                            int i = idx(x,y,z);
                            float left  = (x>0)     ? p[idx(x-1,y,z)] : reflectAmp*p[i];
                            float right = (x<nx-1)  ? p[idx(x+1,y,z)] : reflectAmp*p[i];
                            float down  = (z>0)     ? p[idx(x,y,z-1)] : reflectAmp*p[i];
                            float up    = (z<nz-1)  ? p[idx(x,y,z+1)] : reflectAmp*p[i];
                            float back  = (y>0)     ? p[idx(x,y-1,z)] : reflectAmp*p[i];
                            float front = (y<ny-1)  ? p[idx(x,y+1,z)] : reflectAmp*p[i];
                            float lap = left + right + down + up + back + front - 6.0f*p[i];
                            pNew[i] = 2.0f*p[i] - pOld[i] + coeff*lap;
                            cellEnergy[i] = cellEnergy[i]*0.995f + p[i]*p[i]*0.005f;
                        }
                    }
                }
                float inj = std::sin(2.0f*3.14159265f*freqNorm*(float)stepCount) * 1.3f;
                pNew[idx(sgx,sgy,sgz)] += inj;
                if (numSources == 2) pNew[idx(s2gx,s2gy,s2gz)] += inj;

                if (glassEnabled) {
                    bool was = glass.shattered;
                    glass.update(p[idx(ggx,ggy,ggz)], dt);
                    if (glass.shattered && !was) shatterFlash = 1.0f;
                }
                std::swap(pOld, p);
                std::swap(p, pNew);
                ++stepCount;
            }
        }
        if (shatterFlash > 0.0f) shatterFlash = std::max(0.0f, shatterFlash - frameDt*0.6f);

        // --- 6. Preencher os cortes (passam pela fonte) ---
        auto fillSlice = [&](std::vector<unsigned char>& pix, int w, int h, auto getVal) {
            for (int row = 0; row < h; ++row) for (int col = 0; col < w; ++col) {
                float v = getVal(col, row);
                Color c = heatMode ? colorHeat(std::sqrt(std::max(0.0f,v))*2.2f)
                                   : colorPressure(v);
                size_t o = ((size_t)row*w + col)*4;
                pix[o]=c.r; pix[o+1]=c.g; pix[o+2]=c.b; pix[o+3]=c.a;
            }
        };
        // YZ (x = sgx)
        fillSlice(pixYZ, nz, ny, [&](int col, int row) {
            int z = col, y = (ny-1-row); return p[idx(sgx, y, z)]; });
        // XZ (y = sgy)
        fillSlice(pixXZ, nx, nz, [&](int col, int row) {
            int x = col, z = row; return p[idx(x, sgy, z)]; });
        // XY (z = sgz)
        fillSlice(pixXY, nx, ny, [&](int col, int row) {
            int x = col, y = (ny-1-row); return p[idx(x, y, sgz)]; });
        UpdateTexture(texYZ, pixYZ.data());
        UpdateTexture(texXZ, pixXZ.data());
        UpdateTexture(texXY, pixXY.data());

        // --- 7. Render 3D ---
        camera.target = roomCenter;
        camera.position = { roomCenter.x + orbitRadius*cosf(orbitAngle),
                            roomCenter.y + orbitHeight,
                            roomCenter.z + orbitRadius*sinf(orbitAngle) };

        BeginDrawing();
        ClearBackground(RAYWHITE);
        BeginMode3D(camera);

        DrawCube({0,-0.02f,0}, roomWidth, 0.04f, roomDepth, Color{180,140,100,255});
        DrawCubeWires(roomCenter, roomWidth, roomHeight, roomDepth, Color{120,120,120,255});
        DrawGrid(10, 1.0f);

        BeginBlendMode(BLEND_ALPHA);
        if (!voxelMode) {
            // Cortes a passar pela fonte.
            Vector3 srcW = { sourcePos.x, sourcePos.y, sourcePos.z };
            // YZ: right = +Z, up = +Y
            DrawQuad3DTextured({srcW.x, roomHeight*0.5f, 0}, {0,0,1}, {0,1,0}, roomDepth*0.5f, roomHeight*0.5f, texYZ);
            // XZ: right = +X, up = +Z
            DrawQuad3DTextured({0, sourcePos.y, 0}, {1,0,0}, {0,0,1}, roomWidth*0.5f, roomDepth*0.5f, texXZ);
            // XY: right = +X, up = +Y
            DrawQuad3DTextured({0, roomHeight*0.5f, srcW.z}, {1,0,0}, {0,1,0}, roomWidth*0.5f, roomHeight*0.5f, texXY);
        } else {
            // Modo voxel: so celulas com amplitude significativa.
            float cell = 1.0f / cellsPerMeter;
            int drawn = 0; const int MAX_DRAW = 6000;
            for (int y = 0; y < ny && drawn < MAX_DRAW; ++y)
              for (int z = 0; z < nz && drawn < MAX_DRAW; ++z)
                for (int x = 0; x < nx && drawn < MAX_DRAW; ++x) {
                    int i = idx(x,y,z);
                    float mag = heatMode ? std::sqrt(cellEnergy[i])*2.2f : std::fabs(p[i]);
                    if (mag > 0.15f) {
                        Vec3 w = gridToWorld(x,y,z);
                        Color c = heatMode ? colorHeat(mag) : colorPressure(p[i]);
                        c.a = 200;
                        DrawCube({w.x,w.y,w.z}, cell, cell, cell, c);
                        ++drawn;
                    }
                }
        }
        EndBlendMode();

        DrawSphere({sourcePos.x, sourcePos.y, sourcePos.z}, 0.10f, Color{210,60,50,255});
        if (numSources == 2)
            DrawSphere({source2Pos.x, source2Pos.y, source2Pos.z}, 0.10f, Color{210,60,50,255});
        DrawSphere({listenerPos.x, listenerPos.y, listenerPos.z}, 0.09f, Color{50,110,210,255});

        if (glassEnabled) {
            float stress = glass.shattered ? 1.0f : std::clamp(std::fabs(glass.x)/glass.shatterThreshold, 0.0f, 1.0f);
            Color gc = glass.shattered ? Color{160,160,165,200}
                : Color{(unsigned char)(140+stress*100),(unsigned char)(180-stress*100),(unsigned char)(220-stress*60),220};
            DrawSphere({glassPos.x, glassPos.y, glassPos.z}, 0.10f + stress*0.05f, gc);
        }

        EndMode3D();

        // --- HUD ---
        DrawText(TextFormat("Frequencia: %.0f Hz   Modo: %s   Vista: %s",
            freqHz, heatMode ? "INTENSIDADE/CALOR" : "pressao", voxelMode ? "VOXELS" : "SLICES"),
            10, 10, 20, DARKGRAY);
        DrawText(TextFormat("Absorcao do betao nesta banda: %.0f%%  ->  reflete %.0f%% da amplitude",
            absorption*100.0f, reflectAmp*100.0f), 10, 34, 18, DARKGRAY);
        if (glassEnabled) {
            float stress = glass.shattered ? 100.0f : std::clamp(std::fabs(glass.x)/glass.shatterThreshold,0.0f,1.0f)*100.0f;
            DrawText(TextFormat("Copo: %.0fHz  stress %.0f%%  %s", glass.resonantFreqHz, stress,
                glass.shattered ? "*** PARTIU ***" : ""), 10, 58, 18,
                glass.shattered ? Color{210,60,50,255} : DARKGRAY);
        }
        DrawText(TextFormat("Fontes: %d   %s", numSources, paused ? "[PAUSADO]" : ""),
            10, 82, 18, paused ? Color{210,60,50,255} : DARKGRAY);
        DrawText("Setas: freq/camara | 1/2: fontes | H: calor | V: slices/voxels | G: copo | [ ]: afinar copo | A: auto-rot | Espaco: pausa | R: reset",
            10, screenHeight-24, 14, GRAY);
        EndDrawing();
    }

    UnloadTexture(texYZ); UnloadTexture(texXZ); UnloadTexture(texXY);
    UnloadImage(imgYZ);  UnloadImage(imgXZ);  UnloadImage(imgXY);
    CloseWindow();
    return 0;
}