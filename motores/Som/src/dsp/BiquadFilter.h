#pragma once
#include <cmath>

namespace acoustics {

// Filtro biquad IIR, formulas do RBJ Audio EQ Cookbook.
// Usado para "colorir" ruido branco numa banda de oitava especifica,
// ao sintetizar a cauda reverberante tardia (Fase 2).
class BiquadFilter {
public:
    // Bandpass de ganho de pico constante (0dB no centro da banda).
    // Q tipico para bandas de oitava: ~1.4 (largura de banda de 1 oitava).
    void setBandpass(float centerFreq, float sampleRate, float Q) {
        float w0 = 2.0f * 3.14159265358979323846f * centerFreq / sampleRate;
        float alpha = std::sin(w0) / (2.0f * Q);
        float cosW0 = std::cos(w0);

        float a0 = 1.0f + alpha;
        b0_ = alpha / a0;
        b1_ = 0.0f;
        b2_ = -alpha / a0;
        a1_ = (-2.0f * cosW0) / a0;
        a2_ = (1.0f - alpha) / a0;

        reset();
    }

    // Direct Form II transposed - processa uma amostra de cada vez.
    float process(float input) {
        float output = b0_ * input + z1_;
        z1_ = b1_ * input - a1_ * output + z2_;
        z2_ = b2_ * input - a2_ * output;
        return output;
    }

    void reset() { z1_ = 0.0f; z2_ = 0.0f; }

private:
    float b0_ = 1.0f, b1_ = 0.0f, b2_ = 0.0f;
    float a1_ = 0.0f, a2_ = 0.0f;
    float z1_ = 0.0f, z2_ = 0.0f;
};

} // namespace acoustics
