#pragma once
#include "../hrtf/HRTFDatabase.h"
#include "../hrtf/HeadOrientation.h"
#include "../geometry/Scene.h"
#include "../math/Vec3.h"
#include <vector>
#include <functional>
#include <utility>

namespace acoustics {

struct DynamicRenderConfig {
    int sampleRate = 44100;
    float segmentSeconds = 0.05f;  // HRTF recalculado ~20x/segundo (dentro do 10-20Hz do roteiro)
    float overlapFraction = 0.5f;  // 50% overlap + janela de Hann = crossfade suave (propriedade COLA)
    float speedOfSound = 343.0f;

    // --- Fase 6 ---
    bool enableDoppler = true;
    bool enableOcclusion = true;   // so tem efeito se 'occlusionScene' for passado a renderMovingDirectSound
    bool enableNearField = true;

    float occlusionAttenuationDb = -10.0f; // atenuacao extra quando a linha de vista esta bloqueada
    float occlusionLowpassHz = 800.0f;      // corte do lowpass simples aplicado na sombra (aproximacao)

    float nearFieldThresholdMeters = 1.0f;  // dataset HRTF medido a ~1.4m - abaixo disto, aproximacao near-field
    float nearFieldMaxExtraILD_dB = 6.0f;   // reforco maximo de ILD ao chegar bem perto do ouvido
};

// Espacializa um sinal seco CONTINUO ao longo de uma fonte em movimento, recalculando
// a direcao (e o HRTF correspondente) periodicamente - nao a cada amostra de audio,
// que seria caro demais, mas a cada "segmento" (tipicamente 50ms) - com uma janela de
// Hann e 50% de overlap entre segmentos sucessivos para evitar cliques na transicao
// (a mesma ideia de crossfade das Fases 2/3, aplicada agora no tempo em vez de na
// transicao early->cauda).
//
// NOTA DE DESIGN: isto so espacializa o SOM DIRETO (linha de vista fonte->ouvinte),
// nao recalcula o ray tracing completo da sala a cada segmento (isso seria uma
// operacao muito mais cara - dezenas de milissegundos por chamada mesmo com poucos
// raios). Para uma cena com fonte movel, a pratica comum (e a que seguimos aqui) e
// separar o som direto (atualizado a alta frequencia, barato - so um lookup de HRTF)
// da reverberacao da sala (atualizada com pouca ou nenhuma frequencia, cara - ray
// tracing completo). O utilizador pode somar isto a uma IR de sala estatica (Fase 3)
// se quiser um resultado mais completo - ver README.
//
// FASE 6 - tres efeitos adicionais, cada um uma SIMPLIFICACAO deliberada e
// documentada (a fisica completa de cada um seria um projeto por si so):
//
// - Doppler: a velocidade radial da fonte (diferenca finita da distancia entre
//   instantes vizinhos) da um fator de shift de pitch; aplicado por resample
//   linear do segmento a ler do buffer seco a uma taxa variavel. Correto na
//   direcao e ordem de grandeza, mas assume velocidade constante DENTRO de
//   cada segmento (50ms) - para fontes muito rapidas isso deixa de ser válido.
//
// - Oclusao/difracao: quando 'occlusionScene' bloqueia a linha de vista direta
//   fonte->ouvinte, aplicamos uma atenuacao fixa + um lowpass simples de 1 polo
//   ("som abafado atras do obstaculo"). Isto NAO e difracao geometrica
//   verdadeira (precisaria de deteccao de arestas de silhueta e um modelo tipo
//   UTD - Uniform Theory of Diffraction); e a aproximacao perceptual comum em
//   motores de jogos ("occlusion filtering"), muito mais barata de calcular.
//
// - Near-field ILD: o dataset MIT KEMAR foi medido a ~1.4m (campo distante).
//   Para fontes muito proximas (<1m), reforçamos artificialmente a diferenca
//   de nivel entre ouvidos (ILD) - o efeito real e mais complexo e dependente
//   de frequencia (ver Duda & Martens 1998), isto e so uma aproximacao
//   paramétrica simples do "fica mais lateralizado quanto mais perto".
class DynamicRenderer {
public:
    static std::pair<std::vector<float>, std::vector<float>> renderMovingDirectSound(
        const std::vector<float>& dry,
        const Vec3& listenerPosition,
        const HRTFDatabase& hrtf,
        const std::function<Vec3(float)>& sourcePositionAtTime,
        const std::function<HeadOrientation(float)>& headOrientationAtTime,
        const DynamicRenderConfig& config,
        const Scene* occlusionScene = nullptr);
};

} // namespace acoustics
