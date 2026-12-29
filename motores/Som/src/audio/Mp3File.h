#pragma once
#include <vector>
#include <string>

namespace acoustics {

// Descodifica um ficheiro MP3 para canais separados de PCM float (-1..1),
// usando o dr_mp3 (single-header, domínio público - ver third_party/).
class Mp3File {
public:
    static bool read(const std::string& path, std::vector<std::vector<float>>& outChannels, int& outSampleRate);
};

} // namespace acoustics
