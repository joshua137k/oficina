// ChladniSimulator.cpp — Simulador de padroes nodais de Chladni (placa 2D)
//
// Fisica: equacao biharmonica de placas finas (Kirchhoff-Love):
//     D * grad^4(w) + rho*h * d2w/dt2 + c * dw/dt = F(x,y,t)
// resolvida por diferencas finitas explicitas num grid 2D, com um estencil
// de 13 pontos para o operador biharmonico (grad^4 = grad^2 aplicado duas
// vezes, o "Laplaciano do Laplaciano"). As particulas ("areia") sao
// empurradas por um modelo estocastico de saltacao: quanto maior a
// vibracao local, mais forte o "chacoalhar" aleatorio, fazendo-as migrar
// estatisticamente para as zonas de amplitude minima (linhas nodais) - o
// mesmo mecanismo qualitativo do fenomeno real (Chladni, 1787).
//
// SIMPLIFICACOES DOCUMENTADAS (mesma filosofia dos outros visualizers do
// projeto - ver comentarios em WaveVisualizer.cpp / ScenarioShowcase.cpp):
//
// - Fronteira livre (free edge) EXATA precisaria de momento fletor e forca
//   de corte de Kirchhoff nulos na borda (combinacoes de 2as/3as derivadas
//   - ver Leissa, "Vibration of Plates", 1969, para as autofuncoes exatas
//   de placas livres, tipicamente funcoes de Bessel/hiperbolicas). Aqui
//   aproximamos com espelhamento simples dos pontos fantasma (2 camadas,
//   reflexao sem inversao de sinal) - NAO e a condicao de fronteira livre
//   exata, mas produz padroes nodais qualitativamente corretos e estaveis
//   para uma demo em tempo real.
// - D (rigidez a flexao) e rho*h (massa por area) estao em unidades de
//   grelha NAO-DIMENSIONAIS, nao SI. A equacao biharmonica explicita e
//   MUITO mais rigida (dt ~ dx^2) do que a equacao de onda de 2a ordem
//   usada nos outros visualizers (dt ~ dx); em unidades fisicas reais
//   (placa de aco em mm/kg/Pa) o passo de tempo estavel seria impraticavel
//   para tempo real. O "freqHz" mostrado no ecra e por isso um mapeamento
//   ESTILIZADO (nao calibrado a Hz reais de uma placa fisica especifica) -
//   o objetivo e mostrar como a TOPOLOGIA do padrao nodal fica mais
//   complexa com a frequencia (mais linhas, celulas mais pequenas), nao
//   reproduzir a resposta em frequencia absoluta de uma placa real.
// - O modelo de particulas e um passeio aleatorio modulado pela vibracao
//   local (saltacao estocastica), nao uma simulacao granular com
//   contacto/atrito grao-a-grao (DEM) - suficiente para reproduzir a
//   migracao visual para os nos.
#include "raylib.h"
#include <vector>
#include <cmath>
#include <algorithm>
#include <random>

namespace {

// --- Grelha da placa (nao-dimensional: dx = 1 unidade de grelha) ---
constexpr int kNx = 120;
constexpr int kNy = 120;
constexpr int kFieldSize = kNx * kNy;

inline int fieldIndex(int x, int y) { return y * kNx + x; } // x,y ja devem estar em [0,n)

// Reflexao "espelho" para os pontos fantasma - aproxima uma borda livre sem
// inverter o sinal (ver nota de simplificacao no topo do ficheiro).
inline int mirror(int i, int n) {
    while (i < 0 || i >= n) {
        if (i < 0) i = -i - 1;
        if (i >= n) i = 2 * n - i - 1;
    }
    return i;
}

struct Particle {
    float x, y;   // posicao continua em coordenadas de grelha [0,kNx) x [0,kNy)
    float vx, vy; // velocidade (inercia/atrito do passeio aleatorio)
};

} // namespace

int main() {
    // --- Campos da placa: deslocamento atual, anterior e proximo (double buffer) ---
    std::vector<float> w(kFieldSize, 0.0f), wOld(kFieldSize, 0.0f), wNew(kFieldSize, 0.0f);

    auto getW = [&](const std::vector<float>& field, int x, int y) {
        return field[fieldIndex(mirror(x, kNx), mirror(y, kNy))];
    };

    // Parametros fisicos (nao-dimensionais - ver nota no topo do ficheiro).
    float D = 40.0f;        // rigidez a flexao da placa
    const float rhoh = 1.0f; // massa por unidade de area
    float damping = 0.035f;  // amortecimento viscoso (perdas internas + ar)
    const float dt = 0.02f;  // passo de tempo interno (unidades de grelha)
    const int substepsPerFrame = 8;

    float simTime = 0.0f;
    float freqHz = 300.0f;             // rotulo mostrado ao utilizador (ver nota)
    // Mapeamento Hz -> rad/unidade-de-tempo calibrado para que a gama mostrada
    // (50-3000 "Hz") varra aproximadamente os modos (n,m) de n~2 a n~22 do
    // estimador w_nm ~= sqrt(D/rhoh) * ((n*pi/kNx)^2 + (m*pi/kNy)^2) - a gama em
    // que a grelha de 120 celulas ainda resolve o padrao com qualidade (regra
    // pratica: pelo menos ~6 celulas por meio-comprimento de onda). Fora desta
    // gama a placa vibra de forma incoerente ("ruido" espacial) em vez de
    // formar uma onda estacionaria limpa - foi isso que estava a acontecer
    // com o mapeamento anterior (0.01), que ia parar a modos demasiado finos
    // para a grelha (n~47 a 950Hz) mesmo nas frequencias mais "razoaveis".
    const float freqToOmega = 0.00115f;
    float driveAmplitude = 2.2f;
    int driverGx = kNx / 2, driverGz = kNy / 2;
    // Disco do "transdutor" maior do que um ponto: um forcamento pontual
    // acopla-se (mal) a TODOS os modos por igual, incluindo os de alta ordem
    // que a grelha nao resolve, desperdicando energia em "ruido" numerico. Um
    // disco mais largo funciona como um filtro passa-baixo espacial (a
    // transformada de Fourier de um disco decai para numero de onda alto),
    // favorecendo os modos baixos que realmente conseguimos representar bem.
    const int driverRadius = 6;

    bool paused = false;
    bool heatmapMode = false;

    // --- Particulas ("areia") ---
    const int numParticles = 10000;
    std::vector<Particle> particles(numParticles);
    std::mt19937 rng(1234);
    std::uniform_real_distribution<float> distX(0.0f, (float)kNx);
    std::uniform_real_distribution<float> distY(0.0f, (float)kNy);
    std::uniform_real_distribution<float> distJitter(-1.0f, 1.0f);

    auto scatterParticles = [&]() {
        for (auto& p : particles) {
            p.x = distX(rng);
            p.y = distY(rng);
            p.vx = 0.0f;
            p.vy = 0.0f;
        }
    };
    scatterParticles();

    auto resetPlate = [&]() {
        std::fill(w.begin(), w.end(), 0.0f);
        std::fill(wOld.begin(), wOld.end(), 0.0f);
        std::fill(wNew.begin(), wNew.end(), 0.0f);
        simTime = 0.0f;
    };

    const int screenWidth = 900, screenHeight = 820;
    InitWindow(screenWidth, screenHeight, "Chladni - Padroes Nodais e Ressonancia 2D");
    SetTargetFPS(60);

    Image img = GenImageColor(kNx, kNy, BLACK);
    Texture2D tex = LoadTextureFromImage(img);
    SetTextureFilter(tex, TEXTURE_FILTER_BILINEAR);
    std::vector<unsigned char> pixels((size_t)kNx * kNy * 4);

    // Presets espalhados pela gama, do modo mais simples ao mais complexo (teclas 1-9).
    const float presetFreqs[9] = {80, 150, 230, 320, 430, 560, 720, 950, 1400};

    const int plateX = 20, plateY = 20, plateW = screenWidth - 40, plateH = 560;

    while (!WindowShouldClose()) {
        // --- Input ---
        if (IsKeyPressed(KEY_SPACE)) paused = !paused;
        if (IsKeyPressed(KEY_R)) scatterParticles();
        if (IsKeyPressed(KEY_C)) resetPlate();
        if (IsKeyPressed(KEY_H)) heatmapMode = !heatmapMode;
        if (IsKeyDown(KEY_UP)) freqHz = std::min(3000.0f, freqHz + 300.0f * GetFrameTime());
        if (IsKeyDown(KEY_DOWN)) freqHz = std::max(30.0f, freqHz - 300.0f * GetFrameTime());
        if (IsKeyDown(KEY_RIGHT_BRACKET)) damping = std::min(0.5f, damping + 0.1f * GetFrameTime());
        if (IsKeyDown(KEY_LEFT_BRACKET)) damping = std::max(0.005f, damping - 0.1f * GetFrameTime());
        if (IsKeyDown(KEY_EQUAL) || IsKeyDown(KEY_KP_ADD)) driveAmplitude = std::min(4.0f, driveAmplitude + 1.5f * GetFrameTime());
        if (IsKeyDown(KEY_MINUS) || IsKeyDown(KEY_KP_SUBTRACT)) driveAmplitude = std::max(0.1f, driveAmplitude - 1.5f * GetFrameTime());
        for (int k = 0; k < 9; ++k) {
            if (IsKeyPressed(KEY_ONE + k)) freqHz = presetFreqs[k];
        }
        if (IsMouseButtonDown(MOUSE_BUTTON_LEFT)) {
            Vector2 m = GetMousePosition();
            if (m.x >= plateX && m.x <= plateX + plateW && m.y >= plateY && m.y <= plateY + plateH) {
                driverGx = std::clamp((int)(((m.x - plateX) / plateW) * kNx), 1, kNx - 2);
                driverGz = std::clamp((int)(((m.y - plateY) / plateH) * kNy), 1, kNy - 2);
            }
        }

        // --- Passos de simulacao da placa (biharmonica) ---
        if (!paused) {
            float omega = freqHz * freqToOmega;
            for (int s = 0; s < substepsPerFrame; ++s) {
                for (int y = 0; y < kNy; ++y) {
                    for (int x = 0; x < kNx; ++x) {
                        // Estencil biharmonico de 13 pontos (grad^2 aplicado duas vezes,
                        // equivalente a (Laplaciano)^2 na formulacao classica de diferencas
                        // finitas - ver p.ex. LeVeque, "Finite Difference Methods for ODEs
                        // and PDEs", cap. sobre operadores de ordem elevada).
                        float c0 = getW(w, x, y);
                        float n4 = getW(w, x + 1, y) + getW(w, x - 1, y) + getW(w, x, y + 1) + getW(w, x, y - 1);
                        float nDiag = getW(w, x + 1, y + 1) + getW(w, x + 1, y - 1) + getW(w, x - 1, y + 1) + getW(w, x - 1, y - 1);
                        float n2 = getW(w, x + 2, y) + getW(w, x - 2, y) + getW(w, x, y + 2) + getW(w, x, y - 2);
                        float biharm = 20.0f * c0 - 8.0f * n4 + 2.0f * nDiag + n2;

                        int i = fieldIndex(x, y);
                        float accelTerm = -(D / rhoh) * biharm;
                        float dampTerm = -(damping / rhoh) * (c0 - wOld[i]) / dt;
                        wNew[i] = 2.0f * c0 - wOld[i] + dt * dt * (accelTerm + dampTerm);
                    }
                }

                // Forcamento do "transdutor": disco pequeno em torno do driver, oscilando a
                // frequencia escolhida (ver nota sobre o mapeamento estilizado de freqHz).
                float drive = driveAmplitude * std::sin(omega * simTime);
                for (int dz = -driverRadius; dz <= driverRadius; ++dz) {
                    for (int dx = -driverRadius; dx <= driverRadius; ++dx) {
                        if (dx * dx + dz * dz > driverRadius * driverRadius) continue;
                        int gx = driverGx + dx, gz = driverGz + dz;
                        if (gx < 0 || gx >= kNx || gz < 0 || gz >= kNy) continue;
                        wNew[fieldIndex(gx, gz)] += drive * dt * dt;
                    }
                }

                // --- Rede de seguranca: se o campo explodir numericamente (esquema
                // explicito para uma EDP de 4a ordem e sensivel), reescala o campo em
                // vez de deixar dar NaN/Inf. Nao deveria disparar com os parametros por
                // omissao, mas protege contra combinacoes extremas de D/damping/freq.
                float maxAbs = 0.0f;
                for (float v : wNew) maxAbs = std::max(maxAbs, std::fabs(v));
                if (maxAbs > 50.0f) {
                    float scale = 50.0f / maxAbs;
                    for (float& v : wNew) v *= scale;
                }

                std::swap(wOld, w);
                std::swap(w, wNew);
                simTime += dt;
            }
        }

        // --- Normalizacao dinamica do campo ---
        // A escala ABSOLUTA de w depende de D, damping e de quao perto estamos
        // de uma ressonancia - pode ser muito pequena mesmo quando ha um padrao
        // nodal bem definido. Normalizamos pelo maximo atual do campo (calculado
        // todos os frames, mesmo em pausa, para o HUD/heatmap ficarem coerentes)
        // para que o heatmap e a agitacao das particulas mostrem sempre o padrao
        // RELATIVO (onde ha mais/menos vibracao AGORA), independente da escala.
        float maxAbsW = 0.0f, maxLocalVel = 0.0f;
        for (int i = 0; i < kFieldSize; ++i) {
            maxAbsW = std::max(maxAbsW, std::fabs(w[i]));
            maxLocalVel = std::max(maxLocalVel, std::fabs(w[i] - wOld[i]));
        }

        // --- Atualizar particulas: passeio aleatorio modulado pela vibracao local ---
        // (modelo de saltacao estocastica - ver nota de simplificacao no topo do ficheiro)
        if (!paused) {
            float pdt = GetFrameTime() * 12.0f; // escala de tempo das particulas, independente da fisica da placa
            const float kickGain = 3.2f;
            const float friction = 6.0f;
            // So agita particulas se ja houver vibracao mensuravel - evita que
            // ruido numerico residual no arranque produza agitacao sem sentido.
            bool plateActive = maxLocalVel > 1e-6f;
            for (auto& p : particles) {
                int gx = std::clamp((int)p.x, 0, kNx - 1);
                int gy = std::clamp((int)p.y, 0, kNy - 1);
                int gi = fieldIndex(gx, gy);
                // Velocidade local RELATIVA ao maximo atual (0..1) - ver nota acima.
                float localVel = plateActive ? std::fabs(w[gi] - wOld[gi]) / maxLocalVel : 0.0f;

                p.vx += kickGain * localVel * distJitter(rng) - friction * p.vx * pdt;
                p.vy += kickGain * localVel * distJitter(rng) - friction * p.vy * pdt;
                p.x += p.vx * pdt;
                p.y += p.vy * pdt;

                if (p.x < 0.0f) { p.x = 0.0f; p.vx = -p.vx * 0.4f; }
                if (p.x > kNx - 1) { p.x = (float)(kNx - 1); p.vx = -p.vx * 0.4f; }
                if (p.y < 0.0f) { p.y = 0.0f; p.vy = -p.vy * 0.4f; }
                if (p.y > kNy - 1) { p.y = (float)(kNy - 1); p.vy = -p.vy * 0.4f; }
            }
        }

        // --- Render: textura da placa (metal liso, ou mapa de calor da vibracao) ---
        for (int y = 0; y < kNy; ++y) {
            for (int x = 0; x < kNx; ++x) {
                unsigned char r, g, b;
                if (heatmapMode) {
                    float v = (maxAbsW > 1e-6f) ? std::clamp(w[fieldIndex(x, y)] / maxAbsW, -1.0f, 1.0f) : 0.0f;
                    if (v >= 0.0f) {
                        r = (unsigned char)(235 - v * (235 - 227));
                        g = (unsigned char)(235 - v * (235 - 73));
                        b = (unsigned char)(235 - v * (235 - 72));
                    } else {
                        float a = -v;
                        r = (unsigned char)(235 - a * (235 - 42));
                        g = (unsigned char)(235 - a * (235 - 120));
                        b = (unsigned char)(235 - a * (235 - 214));
                    }
                } else {
                    // "Metal" liso, quase uniforme (como a placa real vista de cima).
                    r = 200; g = 200; b = 206;
                }
                size_t o = ((size_t)y * kNx + x) * 4;
                pixels[o] = r; pixels[o + 1] = g; pixels[o + 2] = b; pixels[o + 3] = 255;
            }
        }
        UpdateTexture(tex, pixels.data());

        BeginDrawing();
        ClearBackground(RAYWHITE);

        DrawTexturePro(tex, Rectangle{0, 0, (float)kNx, (float)kNy},
                        Rectangle{(float)plateX, (float)plateY, (float)plateW, (float)plateH},
                        Vector2{0, 0}, 0.0f, WHITE);
        DrawRectangleLines(plateX, plateY, plateW, plateH, Color{100, 100, 100, 255});

        // Particulas (areia) - pontos escuros sobre a placa.
        for (const auto& p : particles) {
            float sx = plateX + (p.x / kNx) * plateW;
            float sy = plateY + (p.y / kNy) * plateH;
            DrawPixel((int)sx, (int)sy, Color{40, 38, 36, 255});
            DrawPixel((int)sx + 1, (int)sy, Color{40, 38, 36, 180});
            DrawPixel((int)sx, (int)sy + 1, Color{40, 38, 36, 180});
        }

        // Marcador do transdutor (driver).
        {
            float sx = plateX + (driverGx / (float)kNx) * plateW;
            float sy = plateY + (driverGz / (float)kNy) * plateH;
            DrawCircleLines((int)sx, (int)sy, 8, Color{210, 60, 50, 255});
            DrawCircleV(Vector2{sx, sy}, 3, Color{210, 60, 50, 255});
        }

        // --- HUD ---
        int hy = plateY + plateH + 16;
        DrawText(TextFormat("Frequencia do driver: %.0f Hz (estilizada - ver nota no codigo-fonte)", freqHz),
                  plateX, hy, 18, DARKGRAY);
        DrawText(TextFormat("Amortecimento: %.3f  |  Amplitude do driver: %.2f", damping, driveAmplitude),
                  plateX, hy + 24, 16, DARKGRAY);
        DrawText(TextFormat("Particulas: %d  |  Modo: %s  %s", numParticles,
                              heatmapMode ? "MAPA DE VIBRACAO" : "placa metalica",
                              paused ? "[PAUSADO]" : ""),
                  plateX, hy + 46, 16, paused ? Color{210, 60, 50, 255} : DARKGRAY);
        DrawText(TextFormat("Amplitude atual (nao-normalizada): %.5f  -  heatmap/particulas sao SEMPRE normalizados por isto", maxAbsW),
                  plateX, hy + 68, 13, Color{140, 140, 140, 255});
        DrawText("Clique/arraste: move o driver | Setas: frequencia | 1-9: presets | H: mapa de calor",
                  plateX, hy + 90, 15, GRAY);
        DrawText("R: dispersa particulas | C: zera a placa | [ ]: amortecimento | -/+: amplitude | Espaco: pausa",
                  plateX, hy + 112, 15, GRAY);
        DrawText("Fisica: eq. biharmonica de placas finas (Kirchhoff-Love), fronteira livre aproximada -",
                  plateX, hy + 138, 14, Color{150, 150, 150, 255});
        DrawText("particulas migram para as linhas nodais (amplitude ~0) por saltacao estocastica.",
                  plateX, hy + 156, 14, Color{150, 150, 150, 255});

        EndDrawing();
    }

    UnloadTexture(tex);
    UnloadImage(img);
    CloseWindow();
    return 0;
}