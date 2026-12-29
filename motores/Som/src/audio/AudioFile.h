#pragma once
#include <vector>
#include <string>

namespace acoustics {

// Carregador unificado: deteta o formato pela extensão do ficheiro (.wav ou
// .mp3) e devolve os canais separados em PCM float. Inclui utilitários para
// preparar o sinal para o resto da engine (downmix para mono, resample).
class AudioFile {
public:
    static bool load(const std::string& path, std::vector<std::vector<float>>& outChannels, int& outSampleRate);

    // Downmix simples: média aritmética dos canais.
    static std::vector<float> toMono(const std::vector<std::vector<float>>& channels);

    // Resample por interpolação linear - suficiente para preparar um sinal de
    // entrada para a engine (não é um resampler de qualidade de masterização;
    // para isso precisarias de um filtro sinc/polyphase - ver nota no README).
    static std::vector<float> resampleLinear(const std::vector<float>& input, int fromRate, int toRate);
};

} // namespace acoustics
