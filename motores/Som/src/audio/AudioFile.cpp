#include "AudioFile.h"
#include "WavFile.h"
#include "Mp3File.h"
#include <algorithm>
#include <cctype>

namespace acoustics {

namespace {
std::string toLower(std::string s) {
    std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return std::tolower(c); });
    return s;
}
bool endsWith(const std::string& s, const std::string& suffix) {
    if (s.size() < suffix.size()) return false;
    return s.compare(s.size() - suffix.size(), suffix.size(), suffix) == 0;
}
} // namespace

bool AudioFile::load(const std::string& path, std::vector<std::vector<float>>& outChannels, int& outSampleRate) {
    std::string lower = toLower(path);
    if (endsWith(lower, ".mp3")) {
        return Mp3File::read(path, outChannels, outSampleRate);
    }
    if (endsWith(lower, ".wav")) {
        return WavFile::read(path, outChannels, outSampleRate);
    }
    return false; // extensao nao reconhecida
}

std::vector<float> AudioFile::toMono(const std::vector<std::vector<float>>& channels) {
    if (channels.empty()) return {};
    if (channels.size() == 1) return channels[0];

    size_t n = channels[0].size();
    std::vector<float> mono(n, 0.0f);
    for (const auto& ch : channels) {
        size_t m = std::min(n, ch.size());
        for (size_t i = 0; i < m; ++i) mono[i] += ch[i];
    }
    float invCount = 1.0f / static_cast<float>(channels.size());
    for (float& s : mono) s *= invCount;
    return mono;
}

std::vector<float> AudioFile::resampleLinear(const std::vector<float>& input, int fromRate, int toRate) {
    if (fromRate == toRate || input.empty()) return input;

    double ratio = static_cast<double>(fromRate) / static_cast<double>(toRate);
    size_t outLen = static_cast<size_t>(input.size() / ratio);
    std::vector<float> output(outLen);

    for (size_t i = 0; i < outLen; ++i) {
        double srcPos = i * ratio;
        size_t i0 = static_cast<size_t>(srcPos);
        size_t i1 = std::min(i0 + 1, input.size() - 1);
        float frac = static_cast<float>(srcPos - i0);
        output[i] = input[i0] * (1.0f - frac) + input[i1] * frac;
    }
    return output;
}

} // namespace acoustics
