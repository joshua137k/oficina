#pragma once
#include "FFT.h"
#include <vector>
#include <complex>

namespace acoustics {

// Convolução particionada uniforme (overlap-add via FFT), para aplicar respostas
// ao impulso longas (dezenas de milhares de amostras) em tempo real sem o custo
// O(N*M) da convolução direta.
//
// Algoritmo (Gardner, W. G. 1995, "Efficient Convolution Without Input-Output
// Delay" - aqui so a variante UNIFORME, nao a nao-uniforme completa do artigo):
//   1. A IR e cortada em P particoes de tamanho B, cada uma transformada por FFT
//      (zero-padded a 2B, para convolucao linear correta via overlap-add).
//   2. Cada bloco de entrada (tamanho B) tambem e transformado por FFT.
//   3. A saida no dominio da frequencia e a soma, para cada particao k, do
//      produto entre o espectro da IR na particao k e o espectro de entrada de
//      k blocos atras (uma "delay line" de espectros de entrada).
//   4. IFFT dessa soma, e overlap-add com a "cauda" guardada do bloco anterior.
//
// Isto reduz a complexidade de O(B*P) multiplicacoes DIRETAS por bloco para
// O(P * B*log(B)) via FFT - a mesma qualidade de saida, muito mais rapido para
// IRs longas. A latencia e de um bloco (B amostras) - a variante nao-uniforme
// do Gardner reduziria isto ainda mais usando particoes pequenas so no inicio,
// mas isso fica como possivel melhoria futura (ver README).
class PartitionedConvolver {
public:
    // Prepara a convolucao para a resposta ao impulso 'ir', particionada em
    // blocos de 'partitionSize' amostras (TEM de ser uma potencia de 2, ex.
    // 256, 512, 1024 - tamanhos tipicos para um bom compromisso latencia/custo).
    void setImpulseResponse(const std::vector<float>& ir, int partitionSize);

    // Processa um bloco de entrada (tamanho == partitionSize) e devolve o bloco
    // de saida correspondente (mesmo tamanho). Chamadas sucessivas devem passar
    // blocos CONTIGUOS de audio (e um processo com estado - streaming).
    std::vector<float> processBlock(const std::vector<float>& inputBlock);

    void reset();

    int partitionSize() const { return partitionSize_; }
    size_t numPartitions() const { return irPartitionsFreq_.size(); }

private:
    int partitionSize_ = 0;
    int fftSize_ = 0; // 2 * partitionSize_ (zero-padding para convolucao linear)

    std::vector<std::vector<std::complex<float>>> irPartitionsFreq_;   // H_0..H_{P-1}, no dominio da frequencia
    std::vector<std::vector<std::complex<float>>> inputHistoryFreq_;   // delay line circular de espectros de entrada
    size_t historyHead_ = 0; // indice do espectro de entrada mais recente

    std::vector<float> overlapTail_; // cauda guardada do bloco anterior (tamanho partitionSize_)
};

} // namespace acoustics
