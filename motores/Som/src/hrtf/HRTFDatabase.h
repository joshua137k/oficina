#pragma once
#include "../math/Vec3.h"
#include <vector>
#include <string>

namespace acoustics {

// Um par de respostas ao impulso (esquerda/direita) para uma direção específica.
struct HRTFPair {
    float azimuthDeg = 0.0f;   // 0 = frente, 90 = direita, 180 = trás, 270 = esquerda (relativo à cabeça)
    float elevationDeg = 0.0f; // 0 = horizonte, 90 = topo, -40 = abaixo do horizonte (limite do dataset)
    std::vector<float> left;
    std::vector<float> right;
};

// Convenção de orientação da cabeça usada em toda a engine (ainda sem orientação
// configurável - isso fica para a Fase 5): o ouvinte olha para -Z, +Y é "cima",
// +X é a direita. Azimute medido no sentido horario a partir da frente (visto de cima).
struct HeadOrientedAngles {
    float azimuthDeg;
    float elevationDeg;
};
HeadOrientedAngles directionToAngles(const Vec3& arrivalDirection);

// Carrega e interpola o dataset MIT KEMAR "compact" (710 posições, elevação -40 a
// +90, azimute 0-180 por elevação - o dataset so mede metade da esfera e conta com
// a simetria esquerda/direita da cabeça para a outra metade).
//
// Estrutura esperada em disco: <path>/elevXX/H{elev}e{azimuth}a.wav (mesma
// convencao de nomes do arquivo "compact" original do MIT Media Lab).
//
// Interpolação: bilinear "latitude/longitude" - dentro de cada banda de elevação
// medida, interpola linearmente entre os 2 azimutes mais próximos; depois interpola
// linearmente entre as 2 bandas de elevação mais próximas. Não é uma triangulação
// esférica verdadeira (isso ficaria mais correto, mas exige uma malha de Delaunay
// sobre a esfera - complexidade extra que não se justifica com esta resolução
// angular já fina, ~5-15°). Uma limitação conhecida desta abordagem: interpolar
// linearmente HRIRs com ITDs (atrasos interaurais) diferentes pode gerar um ligeiro
// "borrão" de fase entre medições - imperceptível na maioria dos casos a esta
// resolução, mas mencionado aqui para quem quiser melhorar isto no futuro
// (ex.: separar e interpolar o ITD à parte da forma de onda, e usar reconstrução
// de fase mínima).
class HRTFDatabase {
public:
#ifndef ACOUSTIC_NO_FILESYSTEM
    // Carrega todos os ficheiros WAV do diretório (recursivamente pelas subpastas elevXX).
    // Devolve false se o diretório não existir ou não contiver dados válidos.
    bool loadFromDirectory(const std::string& path);
#endif

    // Alternativa sem ficheiros (WebAssembly / jogos): acrescenta uma medição (azimute 0-180,
    // um so lado) e, depois de acrescentar todas, chama finalizeMeasurements() para ordenar.
    void clear();
    void addMeasurement(int elevationDeg, int azimuthDeg, std::vector<float> left, std::vector<float> right);
    bool finalizeMeasurements();

    size_t measurementCount() const { return totalMeasurements_; }
    bool isLoaded() const { return totalMeasurements_ > 0; }

    // Devolve o par HRTF interpolado para a direção de chegada dada (em coordenadas
    // de mundo relativas à orientação da cabeça - ver HeadOrientedAngles acima).
    HRTFPair getInterpolated(const Vec3& arrivalDirection) const;

private:
    struct Measurement {
        int azimuthDeg = 0; // 0-180 (so um lado - a outra metade e obtida por espelho)
        std::vector<float> left;
        std::vector<float> right;
    };

    struct ElevationBand {
        int elevationDeg = 0;
        std::vector<Measurement> measurements; // ordenados por azimuthDeg ascendente
    };

    std::vector<ElevationBand> bands_; // ordenados por elevationDeg ascendente
    size_t totalMeasurements_ = 0;

    // Interpola dentro de uma unica banda de elevacao, ao longo do azimute (0-180).
    static void interpolateAzimuth(const ElevationBand& band, float azimuthFolded,
                                    std::vector<float>& outLeft, std::vector<float>& outRight);
};

} // namespace acoustics
