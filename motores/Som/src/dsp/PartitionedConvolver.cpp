#include "PartitionedConvolver.h"
#include <algorithm>
#include <cassert>

namespace acoustics {

void PartitionedConvolver::setImpulseResponse(const std::vector<float>& ir, int partitionSize) {
    assert(FFT::isPowerOfTwo(static_cast<size_t>(partitionSize)) &&
           "PartitionedConvolver: partitionSize tem de ser potencia de 2");

    partitionSize_ = partitionSize;
    fftSize_ = partitionSize_ * 2;

    size_t numPartitions = (ir.size() + partitionSize_ - 1) / partitionSize_;
    if (numPartitions == 0) numPartitions = 1;

    irPartitionsFreq_.assign(numPartitions, std::vector<std::complex<float>>(fftSize_, {0.0f, 0.0f}));

    for (size_t p = 0; p < numPartitions; ++p) {
        std::vector<std::complex<float>> block(fftSize_, std::complex<float>(0.0f, 0.0f));
        size_t offset = p * partitionSize_;
        for (int i = 0; i < partitionSize_; ++i) {
            size_t srcIdx = offset + i;
            if (srcIdx < ir.size()) block[i] = std::complex<float>(ir[srcIdx], 0.0f);
        }
        FFT::forward(block);
        irPartitionsFreq_[p] = std::move(block);
    }

    inputHistoryFreq_.assign(numPartitions, std::vector<std::complex<float>>(fftSize_, {0.0f, 0.0f}));
    historyHead_ = 0;
    overlapTail_.assign(partitionSize_, 0.0f);
}

void PartitionedConvolver::reset() {
    for (auto& block : inputHistoryFreq_) std::fill(block.begin(), block.end(), std::complex<float>(0.0f, 0.0f));
    std::fill(overlapTail_.begin(), overlapTail_.end(), 0.0f);
    historyHead_ = 0;
}

std::vector<float> PartitionedConvolver::processBlock(const std::vector<float>& inputBlock) {
    size_t numPartitions = irPartitionsFreq_.size();
    std::vector<float> output(partitionSize_, 0.0f);
    if (numPartitions == 0) return output;

    // --- FFT do novo bloco de entrada (zero-padded a fftSize_) ---
    std::vector<std::complex<float>> inputFreq(fftSize_, std::complex<float>(0.0f, 0.0f));
    for (int i = 0; i < partitionSize_ && i < static_cast<int>(inputBlock.size()); ++i) {
        inputFreq[i] = std::complex<float>(inputBlock[i], 0.0f);
    }
    FFT::forward(inputFreq);

    // Insere o novo espectro na "delay line" circular (o mais recente fica em historyHead_).
    historyHead_ = (historyHead_ + numPartitions - 1) % numPartitions;
    inputHistoryFreq_[historyHead_] = std::move(inputFreq);

    // --- Soma no dominio da frequencia: H_k * X_{n-k} para cada particao k ---
    std::vector<std::complex<float>> accum(fftSize_, std::complex<float>(0.0f, 0.0f));
    for (size_t k = 0; k < numPartitions; ++k) {
        const auto& H = irPartitionsFreq_[k];
        const auto& X = inputHistoryFreq_[(historyHead_ + k) % numPartitions];
        for (int bin = 0; bin < fftSize_; ++bin) {
            accum[bin] += H[bin] * X[bin];
        }
    }

    FFT::inverse(accum);

    // --- Overlap-add: metade inicial soma com a cauda do bloco anterior; metade final e guardada ---
    for (int i = 0; i < partitionSize_; ++i) {
        output[i] = accum[i].real() + overlapTail_[i];
    }
    for (int i = 0; i < partitionSize_; ++i) {
        overlapTail_[i] = accum[partitionSize_ + i].real();
    }

    return output;
}

} // namespace acoustics
