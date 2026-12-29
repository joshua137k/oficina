#include "FFT.h"
#include <cmath>
#include <cassert>

namespace acoustics {

void FFT::transform(std::vector<std::complex<float>>& data, bool invert) {
    size_t n = data.size();
    assert(isPowerOfTwo(n) && "FFT: o tamanho tem de ser uma potencia de 2");
    if (n <= 1) return;

    // --- Bit-reversal permutation ---
    for (size_t i = 1, j = 0; i < n; ++i) {
        size_t bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) std::swap(data[i], data[j]);
    }

    // --- Butterflies, nivel a nivel (Cooley-Tukey iterativo) ---
    for (size_t len = 2; len <= n; len <<= 1) {
        float angle = 2.0f * 3.14159265358979323846f / static_cast<float>(len) * (invert ? 1.0f : -1.0f);
        std::complex<float> wlen(std::cos(angle), std::sin(angle));
        for (size_t i = 0; i < n; i += len) {
            std::complex<float> w(1.0f, 0.0f);
            for (size_t k = 0; k < len / 2; ++k) {
                std::complex<float> u = data[i + k];
                std::complex<float> v = data[i + k + len / 2] * w;
                data[i + k] = u + v;
                data[i + k + len / 2] = u - v;
                w *= wlen;
            }
        }
    }

    if (invert) {
        for (auto& x : data) x /= static_cast<float>(n);
    }
}

void FFT::forward(std::vector<std::complex<float>>& data) { transform(data, false); }
void FFT::inverse(std::vector<std::complex<float>>& data) { transform(data, true); }

} // namespace acoustics
