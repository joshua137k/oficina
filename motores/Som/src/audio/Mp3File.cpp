#define DR_MP3_IMPLEMENTATION
#include "../../third_party/dr_mp3.h"
#include "Mp3File.h"

namespace acoustics {

bool Mp3File::read(const std::string& path, std::vector<std::vector<float>>& outChannels, int& outSampleRate) {
    drmp3_config config;
    drmp3_uint64 totalFrames = 0;
    float* pSampleData = drmp3_open_file_and_read_pcm_frames_f32(path.c_str(), &config, &totalFrames, nullptr);
    if (pSampleData == nullptr) return false;

    int channels = static_cast<int>(config.channels);
    outSampleRate = static_cast<int>(config.sampleRate);

    outChannels.assign(channels, std::vector<float>(totalFrames));
    for (drmp3_uint64 i = 0; i < totalFrames; ++i) {
        for (int c = 0; c < channels; ++c) {
            outChannels[c][i] = pSampleData[i * channels + c];
        }
    }

    drmp3_free(pSampleData, nullptr);
    return true;
}

} // namespace acoustics
