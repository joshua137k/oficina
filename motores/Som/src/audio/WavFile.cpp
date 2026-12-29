#include "WavFile.h"
#include <fstream>
#include <algorithm>
#include <cstring>

namespace acoustics {

namespace {
void writeU32(std::ofstream& f, uint32_t v) { f.write(reinterpret_cast<const char*>(&v), 4); }
void writeU16(std::ofstream& f, uint16_t v) { f.write(reinterpret_cast<const char*>(&v), 2); }

uint32_t readU32(std::ifstream& f) {
    uint32_t v = 0;
    f.read(reinterpret_cast<char*>(&v), 4);
    return v;
}
uint16_t readU16(std::ifstream& f) {
    uint16_t v = 0;
    f.read(reinterpret_cast<char*>(&v), 2);
    return v;
}
} // namespace

bool WavFile::write(const std::string& path,
                     const std::vector<std::vector<float>>& channels,
                     int sampleRate) {
    if (channels.empty()) return false;
    int numChannels = static_cast<int>(channels.size());
    size_t numSamples = channels[0].size();
    for (const auto& ch : channels) {
        if (ch.size() != numSamples) return false; // canais têm de ter o mesmo comprimento
    }

    std::ofstream f(path, std::ios::binary);
    if (!f) return false;

    const int bitsPerSample = 16;
    const int blockAlign = numChannels * bitsPerSample / 8;
    const int byteRate = sampleRate * blockAlign;
    const uint32_t dataSize = static_cast<uint32_t>(numSamples * blockAlign);

    f.write("RIFF", 4);
    writeU32(f, 36 + dataSize);
    f.write("WAVE", 4);

    f.write("fmt ", 4);
    writeU32(f, 16); // tamanho do subchunk fmt
    writeU16(f, 1);  // PCM
    writeU16(f, static_cast<uint16_t>(numChannels));
    writeU32(f, static_cast<uint32_t>(sampleRate));
    writeU32(f, static_cast<uint32_t>(byteRate));
    writeU16(f, static_cast<uint16_t>(blockAlign));
    writeU16(f, bitsPerSample);

    f.write("data", 4);
    writeU32(f, dataSize);

    for (size_t i = 0; i < numSamples; ++i) {
        for (int c = 0; c < numChannels; ++c) {
            float sample = std::clamp(channels[c][i], -1.0f, 1.0f);
            int16_t pcm = static_cast<int16_t>(sample * 32767.0f);
            f.write(reinterpret_cast<const char*>(&pcm), 2);
        }
    }
    return true;
}

bool WavFile::read(const std::string& path,
                    std::vector<std::vector<float>>& outChannels,
                    int& outSampleRate) {
    std::ifstream f(path, std::ios::binary);
    if (!f) return false;

    char riff[4];
    f.read(riff, 4);
    if (std::strncmp(riff, "RIFF", 4) != 0) return false;
    readU32(f); // tamanho total, ignorado
    char wave[4];
    f.read(wave, 4);
    if (std::strncmp(wave, "WAVE", 4) != 0) return false;

    int numChannels = 0, bitsPerSample = 0, sampleRate = 0;
    bool haveFmt = false;

    while (f) {
        char chunkId[4];
        f.read(chunkId, 4);
        if (f.eof()) break;
        uint32_t chunkSize = readU32(f);

        if (std::strncmp(chunkId, "fmt ", 4) == 0) {
            uint16_t audioFormat = readU16(f);
            numChannels = readU16(f);
            sampleRate = static_cast<int>(readU32(f));
            readU32(f); // byteRate
            readU16(f); // blockAlign
            bitsPerSample = readU16(f);
            haveFmt = true;
            if (audioFormat != 1 || bitsPerSample != 16) return false; // só suportamos PCM16 por agora
            long remaining = static_cast<long>(chunkSize) - 16;
            if (remaining > 0) f.seekg(remaining, std::ios::cur);
        } else if (std::strncmp(chunkId, "data", 4) == 0) {
            if (!haveFmt) return false;
            size_t numSamples = chunkSize / (numChannels * (bitsPerSample / 8));
            outChannels.assign(numChannels, std::vector<float>(numSamples));
            for (size_t i = 0; i < numSamples; ++i) {
                for (int c = 0; c < numChannels; ++c) {
                    int16_t pcm = 0;
                    f.read(reinterpret_cast<char*>(&pcm), 2);
                    outChannels[c][i] = static_cast<float>(pcm) / 32768.0f;
                }
            }
        } else {
            f.seekg(chunkSize, std::ios::cur); // salta chunks desconhecidos (ex. LIST, cue)
        }
    }

    outSampleRate = sampleRate;
    return haveFmt;
}

} // namespace acoustics
