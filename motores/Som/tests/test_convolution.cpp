#include <catch2/catch_test_macros.hpp>
#include <catch2/catch_approx.hpp>
#include "dsp/FFT.h"
#include "dsp/PartitionedConvolver.h"
#include <random>
#include <cmath>

using namespace acoustics;
using Catch::Approx;

TEST_CASE("FFT seguida de IFFT recupera o sinal original", "[fft]") {
    std::mt19937 rng(42);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);

    std::vector<std::complex<float>> data(64);
    std::vector<std::complex<float>> original(64);
    for (auto& d : data) {
        float re = dist(rng);
        d = std::complex<float>(re, 0.0f);
    }
    original = data;

    FFT::forward(data);
    FFT::inverse(data);

    for (size_t i = 0; i < data.size(); ++i) {
        REQUIRE(data[i].real() == Approx(original[i].real()).margin(1e-4f));
        REQUIRE(data[i].imag() == Approx(original[i].imag()).margin(1e-4f));
    }
}

TEST_CASE("FFT de uma senoide pura tem energia concentrada no bin correto", "[fft]") {
    const int N = 128;
    const int targetBin = 10; // frequencia = targetBin * (sampleRate/N)

    std::vector<std::complex<float>> data(N);
    for (int i = 0; i < N; ++i) {
        float sample = std::cos(2.0f * 3.14159265f * targetBin * i / N);
        data[i] = std::complex<float>(sample, 0.0f);
    }

    FFT::forward(data);

    std::vector<float> magnitude(N);
    for (int i = 0; i < N; ++i) magnitude[i] = std::abs(data[i]);

    int peakBin = 0;
    for (int i = 1; i < N / 2; ++i) if (magnitude[i] > magnitude[peakBin]) peakBin = i;

    REQUIRE(peakBin == targetBin);
}

TEST_CASE("isPowerOfTwo classifica corretamente", "[fft]") {
    REQUIRE(FFT::isPowerOfTwo(1));
    REQUIRE(FFT::isPowerOfTwo(2));
    REQUIRE(FFT::isPowerOfTwo(256));
    REQUIRE_FALSE(FFT::isPowerOfTwo(0));
    REQUIRE_FALSE(FFT::isPowerOfTwo(100));
    REQUIRE_FALSE(FFT::isPowerOfTwo(255));
}

namespace {
// Convolucao direta (O(N*M)) de referencia, so para os testes validarem a
// PartitionedConvolver contra um resultado independente e simples de auditar.
std::vector<float> directConvolve(const std::vector<float>& x, const std::vector<float>& h) {
    std::vector<float> y(x.size() + h.size() - 1, 0.0f);
    for (size_t i = 0; i < x.size(); ++i) {
        for (size_t j = 0; j < h.size(); ++j) {
            y[i + j] += x[i] * h[j];
        }
    }
    return y;
}
}

TEST_CASE("PartitionedConvolver bate com a convolucao direta para uma IR curta", "[convolver]") {
    std::mt19937 rng(123);
    std::uniform_real_distribution<float> dist(-1.0f, 1.0f);

    std::vector<float> input(500);
    for (auto& s : input) s = dist(rng);

    std::vector<float> ir(300);
    for (auto& s : ir) s = dist(rng) * 0.5f;

    std::vector<float> reference = directConvolve(input, ir);

    const int blockSize = 128;
    PartitionedConvolver convolver;
    convolver.setImpulseResponse(ir, blockSize);

    std::vector<float> streamed;
    size_t numBlocks = (input.size() + blockSize - 1) / blockSize;
    for (size_t b = 0; b < numBlocks; ++b) {
        std::vector<float> block(blockSize, 0.0f);
        for (int i = 0; i < blockSize; ++i) {
            size_t idx = b * blockSize + i;
            if (idx < input.size()) block[i] = input[idx];
        }
        auto out = convolver.processBlock(block);
        streamed.insert(streamed.end(), out.begin(), out.end());
    }
    // Processa mais alguns blocos de silencio para escoar a cauda da convolucao.
    int extraBlocks = static_cast<int>(ir.size() / blockSize) + 2;
    for (int b = 0; b < extraBlocks; ++b) {
        std::vector<float> silence(blockSize, 0.0f);
        auto out = convolver.processBlock(silence);
        streamed.insert(streamed.end(), out.begin(), out.end());
    }

    REQUIRE(streamed.size() >= reference.size());

    float maxDiff = 0.0f;
    for (size_t i = 0; i < reference.size(); ++i) {
        maxDiff = std::max(maxDiff, std::fabs(streamed[i] - reference[i]));
    }
    REQUIRE(maxDiff < 1e-3f);
}

TEST_CASE("PartitionedConvolver com impulso unitario devolve a IR inalterada", "[convolver]") {
    std::vector<float> ir = {0.1f, 0.5f, -0.3f, 0.2f, 0.05f};

    const int blockSize = 8;
    PartitionedConvolver convolver;
    convolver.setImpulseResponse(ir, blockSize);

    std::vector<float> impulseBlock(blockSize, 0.0f);
    impulseBlock[0] = 1.0f;

    auto out1 = convolver.processBlock(impulseBlock);
    std::vector<float> silence(blockSize, 0.0f);
    auto out2 = convolver.processBlock(silence);

    for (size_t i = 0; i < ir.size(); ++i) {
        float actual = (i < out1.size()) ? out1[i] : out2[i - out1.size()];
        REQUIRE(actual == Approx(ir[i]).margin(1e-4f));
    }
}

TEST_CASE("reset() limpa o estado interno da PartitionedConvolver", "[convolver]") {
    std::vector<float> ir = {1.0f, 0.5f, 0.25f};
    const int blockSize = 4;
    PartitionedConvolver convolver;
    convolver.setImpulseResponse(ir, blockSize);

    std::vector<float> impulseBlock(blockSize, 0.0f);
    impulseBlock[0] = 1.0f;
    convolver.processBlock(impulseBlock);

    convolver.reset();

    std::vector<float> silence(blockSize, 0.0f);
    auto out = convolver.processBlock(silence);
    for (float s : out) REQUIRE(s == Approx(0.0f).margin(1e-6f));
}
