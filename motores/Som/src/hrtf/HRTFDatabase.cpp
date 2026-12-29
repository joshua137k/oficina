#include "HRTFDatabase.h"
#ifndef ACOUSTIC_NO_FILESYSTEM
#include "../audio/WavFile.h"
#include <filesystem>
#endif
#include <algorithm>
#include <cmath>
#include <cctype>

#ifndef ACOUSTIC_NO_FILESYSTEM
namespace fs = std::filesystem;
#endif

namespace acoustics {

namespace {

constexpr float kPi = 3.14159265358979323846f;

// Combina dois vetores (tipicamente de tamanhos iguais - o dataset e uniforme -
// mas trata tamanhos diferentes com seguranca, preenchendo com zero).
std::vector<float> blend(const std::vector<float>& a, const std::vector<float>& b, float weightB) {
    size_t n = std::max(a.size(), b.size());
    std::vector<float> out(n, 0.0f);
    float weightA = 1.0f - weightB;
    for (size_t i = 0; i < n; ++i) {
        float av = (i < a.size()) ? a[i] : 0.0f;
        float bv = (i < b.size()) ? b[i] : 0.0f;
        out[i] = av * weightA + bv * weightB;
    }
    return out;
}

#ifndef ACOUSTIC_NO_FILESYSTEM
// Extrai o azimute (inteiro, graus) do nome do ficheiro, formato "H{elev}e{azimuth}a.wav".
bool parseAzimuthFromFilename(const std::string& stem, int& outAzimuth) {
    size_t ePos = stem.find('e', 1);
    if (ePos == std::string::npos) return false;
    size_t start = ePos + 1;
    size_t end = start;
    while (end < stem.size() && std::isdigit(static_cast<unsigned char>(stem[end]))) ++end;
    if (end == start) return false;
    outAzimuth = std::stoi(stem.substr(start, end - start));
    return true;
}

// Extrai a elevacao (inteiro, graus, pode ser negativo) do nome da pasta "elevXX".
bool parseElevationFromDirName(const std::string& dirName, int& outElevation) {
    const std::string prefix = "elev";
    if (dirName.rfind(prefix, 0) != 0) return false;
    try {
        outElevation = std::stoi(dirName.substr(prefix.size()));
        return true;
    } catch (...) {
        return false;
    }
}

#endif // ACOUSTIC_NO_FILESYSTEM

} // namespace

HeadOrientedAngles directionToAngles(const Vec3& arrivalDirection) {
    Vec3 d = arrivalDirection.normalized();
    float elevationRad = std::asin(std::clamp(d.y, -1.0f, 1.0f));
    float azimuthRad = std::atan2(d.x, -d.z); // 0=frente(-Z), 90=direita(+X), 180=tras(+Z)
    float azimuthDeg = azimuthRad * 180.0f / kPi;
    if (azimuthDeg < 0.0f) azimuthDeg += 360.0f;
    return {azimuthDeg, elevationRad * 180.0f / kPi};
}

#ifndef ACOUSTIC_NO_FILESYSTEM
bool HRTFDatabase::loadFromDirectory(const std::string& path) {
    bands_.clear();
    totalMeasurements_ = 0;

    if (!fs::exists(path) || !fs::is_directory(path)) return false;

    for (const auto& entry : fs::directory_iterator(path)) {
        if (!entry.is_directory()) continue;

        int elevation = 0;
        if (!parseElevationFromDirName(entry.path().filename().string(), elevation)) continue;

        ElevationBand band;
        band.elevationDeg = elevation;

        for (const auto& fileEntry : fs::directory_iterator(entry.path())) {
            if (fileEntry.path().extension() != ".wav") continue;

            std::string stem = fileEntry.path().stem().string(); // sem ".wav"
            int azimuth = 0;
            if (!parseAzimuthFromFilename(stem, azimuth)) continue;

            std::vector<std::vector<float>> channels;
            int sampleRate = 0;
            if (!WavFile::read(fileEntry.path().string(), channels, sampleRate)) continue;
            if (channels.size() < 2) continue; // esperamos estereo (L/R)

            Measurement m;
            m.azimuthDeg = azimuth;
            m.left = channels[0];
            m.right = channels[1];
            band.measurements.push_back(std::move(m));
        }

        if (band.measurements.empty()) continue;

        std::sort(band.measurements.begin(), band.measurements.end(),
                  [](const Measurement& a, const Measurement& b) { return a.azimuthDeg < b.azimuthDeg; });

        totalMeasurements_ += band.measurements.size();
        bands_.push_back(std::move(band));
    }

    std::sort(bands_.begin(), bands_.end(),
              [](const ElevationBand& a, const ElevationBand& b) { return a.elevationDeg < b.elevationDeg; });

    return !bands_.empty();
}

#endif // ACOUSTIC_NO_FILESYSTEM

void HRTFDatabase::clear() {
    bands_.clear();
    totalMeasurements_ = 0;
}

void HRTFDatabase::addMeasurement(int elevationDeg, int azimuthDeg, std::vector<float> left, std::vector<float> right) {
    auto it = std::find_if(bands_.begin(), bands_.end(),
                           [&](const ElevationBand& b) { return b.elevationDeg == elevationDeg; });
    if (it == bands_.end()) {
        ElevationBand band;
        band.elevationDeg = elevationDeg;
        bands_.push_back(std::move(band));
        it = bands_.end() - 1;
    }
    Measurement m;
    m.azimuthDeg = azimuthDeg;
    m.left = std::move(left);
    m.right = std::move(right);
    it->measurements.push_back(std::move(m));
    ++totalMeasurements_;
}

bool HRTFDatabase::finalizeMeasurements() {
    for (auto& band : bands_) {
        std::sort(band.measurements.begin(), band.measurements.end(),
                  [](const Measurement& a, const Measurement& b) { return a.azimuthDeg < b.azimuthDeg; });
    }
    std::sort(bands_.begin(), bands_.end(),
              [](const ElevationBand& a, const ElevationBand& b) { return a.elevationDeg < b.elevationDeg; });
    return !bands_.empty();
}

void HRTFDatabase::interpolateAzimuth(const ElevationBand& band, float azimuthFolded,
                                      std::vector<float>& outLeft, std::vector<float>& outRight) {
    const auto& m = band.measurements;
    if (m.empty()) { outLeft.clear(); outRight.clear(); return; }

    if (azimuthFolded <= static_cast<float>(m.front().azimuthDeg)) {
        outLeft = m.front().left;
        outRight = m.front().right;
        return;
    }
    if (azimuthFolded >= static_cast<float>(m.back().azimuthDeg)) {
        outLeft = m.back().left;
        outRight = m.back().right;
        return;
    }

    // Procura o par [i, i+1] que envolve azimuthFolded (linear - o nr de azimutes
    // por banda e pequeno, ~7 a 37, nao vale a pena binary search).
    for (size_t i = 0; i + 1 < m.size(); ++i) {
        float lo = static_cast<float>(m[i].azimuthDeg);
        float hi = static_cast<float>(m[i + 1].azimuthDeg);
        if (azimuthFolded >= lo && azimuthFolded <= hi) {
            float w = (hi > lo) ? (azimuthFolded - lo) / (hi - lo) : 0.0f;
            outLeft = blend(m[i].left, m[i + 1].left, w);
            outRight = blend(m[i].right, m[i + 1].right, w);
            return;
        }
    }

    // Nao deveria chegar aqui, mas por seguranca devolve a mais proxima.
    outLeft = m.front().left;
    outRight = m.front().right;
}

HRTFPair HRTFDatabase::getInterpolated(const Vec3& arrivalDirection) const {
    HRTFPair result;
    if (bands_.empty()) return result;

    HeadOrientedAngles angles = directionToAngles(arrivalDirection);
    result.azimuthDeg = angles.azimuthDeg;
    result.elevationDeg = angles.elevationDeg;

    // Dobra o azimute para [0,180] - a outra metade da esfera e obtida por
    // simetria espelhando os canais esquerdo/direito (a cabeca e simetrica).
    float az = angles.azimuthDeg;
    bool mirrored = false;
    if (az > 180.0f) { az = 360.0f - az; mirrored = true; }

    // Encontra as 2 bandas de elevacao mais proximas (ou clampa nos extremos do dataset).
    float elev = std::clamp(angles.elevationDeg,
                             static_cast<float>(bands_.front().elevationDeg),
                             static_cast<float>(bands_.back().elevationDeg));

    size_t lowIdx = 0, highIdx = 0;
    float elevWeight = 0.0f;
    if (elev <= static_cast<float>(bands_.front().elevationDeg)) {
        lowIdx = highIdx = 0;
    } else if (elev >= static_cast<float>(bands_.back().elevationDeg)) {
        lowIdx = highIdx = bands_.size() - 1;
    } else {
        for (size_t i = 0; i + 1 < bands_.size(); ++i) {
            float lo = static_cast<float>(bands_[i].elevationDeg);
            float hi = static_cast<float>(bands_[i + 1].elevationDeg);
            if (elev >= lo && elev <= hi) {
                lowIdx = i; highIdx = i + 1;
                elevWeight = (hi > lo) ? (elev - lo) / (hi - lo) : 0.0f;
                break;
            }
        }
    }

    std::vector<float> lowL, lowR, highL, highR;
    interpolateAzimuth(bands_[lowIdx], az, lowL, lowR);
    if (highIdx != lowIdx) {
        interpolateAzimuth(bands_[highIdx], az, highL, highR);
    } else {
        highL = lowL; highR = lowR;
    }

    result.left = blend(lowL, highL, elevWeight);
    result.right = blend(lowR, highR, elevWeight);

    if (mirrored) std::swap(result.left, result.right);

    return result;
}

} // namespace acoustics
