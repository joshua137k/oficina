#pragma once
#include <vector>
#include <string>
#include <cstdint>

namespace acoustics {

// Leitor/escritor WAV minimalista (PCM16), sem dependências externas.
// Serve para arrancar já (Fase 0) sem esperar por integração de libsndfile/RtAudio.
// Quando avançares para I/O em tempo real (Fase 5), troca isto por RtAudio;
// para formatos mais exóticos (24-bit, float, compressão), troca por libsndfile.
class WavFile {
public:
    // audio[canal][amostra], todas as amostras em float no intervalo [-1, 1].
    static bool write(const std::string& path,
                      const std::vector<std::vector<float>>& channels,
                      int sampleRate);

    // Lê um WAV PCM16 mono ou estéreo; devolve false em caso de erro/formato não suportado.
    static bool read(const std::string& path,
                      std::vector<std::vector<float>>& outChannels,
                      int& outSampleRate);
};

} // namespace acoustics
