#pragma once
#include <complex>
#include <vector>
#include <cstdint>

namespace acoustics {

// FFT/IFFT radix-2 Cooley-Tukey, in-place. O tamanho de 'data' TEM de ser uma
// potencia de 2 (a PartitionedConvolver garante isto ao escolher o tamanho de
// particao). Escrita de raiz para nao trazer uma dependencia externa so para
// isto (PFFFT/KissFFT seriam a escolha natural num motor de producao, mas para
// os tamanhos de FFT usados aqui - potencias de 2 pequenas/medias - uma FFT
// propria e simples, didatica, e suficientemente rapida).
class FFT {
public:
    // Transformada direta, in-place. 'data' e substituido pelo seu espectro.
    static void forward(std::vector<std::complex<float>>& data);

    // Transformada inversa, in-place, JA NORMALIZADA por 1/N (devolve o sinal
    // original, nao uma versao escalada).
    static void inverse(std::vector<std::complex<float>>& data);

    static bool isPowerOfTwo(size_t n) { return n > 0 && (n & (n - 1)) == 0; }

private:
    // Cooley-Tukey iterativo: bit-reversal seguido de combinacao "butterfly" nivel a nivel.
    static void transform(std::vector<std::complex<float>>& data, bool invert);
};

} // namespace acoustics
