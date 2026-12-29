#pragma once
#include <cmath>

namespace acoustics {

// Um objeto fisico simples modelado como oscilador harmonico amortecido e
// forcado (ex.: um copo de vidro) - a mesma fisica por tras do classico
// "cantor de opera parte o copo": quando a frequencia de excitacao (o som)
// bate perto da frequencia de ressonancia natural do objeto, a amplitude da
// sua propria vibracao amplifica-se muito mais do que a excitacao em si
// (fator de amplificacao no pico de ressonancia ~= 1/(2*dampingRatio)).
// Se a amplitude ultrapassar 'shatterThreshold', o objeto "parte".
//
// Equacao: x'' + 2*zeta*w0*x' + w0^2*x = w0^2*forcing(t)
// (normalizada para que, longe da ressonancia, a resposta em regime
// estacionario tenda para a propria amplitude da forcing - facilita calibrar
// o shatterThreshold em unidades comparaveis a amplitude do som).
class ResonantObject {
public:
    float resonantFreqHz = 440.0f;
    float dampingRatio = 0.015f;   // vidro real tem Q muito alto (~30-100), dampingRatio baixo
    float shatterThreshold = 3.0f; // amplitude relativa acima da qual "parte"

    float x = 0.0f; // deslocamento/amplitude de vibracao do objeto
    float v = 0.0f; // velocidade
    bool shattered = false;

    // 'forcing' e o sinal que excita o objeto (ex.: a pressao acustica local),
    // 'dt' o passo de tempo REAL em segundos (nao passos de grelha).
    void update(float forcing, float dt) {
        if (shattered) return;
        float w0 = 2.0f * 3.14159265f * resonantFreqHz;
        float a = w0 * w0 * (forcing - x) - 2.0f * dampingRatio * w0 * v;
        v += a * dt;
        x += v * dt;
        if (std::fabs(x) > shatterThreshold) shattered = true;
    }

    void reset() { x = 0.0f; v = 0.0f; shattered = false; }
};

} // namespace acoustics
