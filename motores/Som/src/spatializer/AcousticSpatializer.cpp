// acoustic_spatialize: ferramenta de linha de comandos que pega num ficheiro
// de audio (.wav ou .mp3) fornecido pelo utilizador e o espacializa:
//
//   static - fonte parada na sala (early tracejado + cauda sintetizada + HRTF)
//   orbit  - fonte a dar a volta ao ouvinte (Fase 5, sem reverberacao de sala)
//   split  - separacao mid/side (aproximada, NAO e IA): a parte "ao centro"
//            da mistura (tipicamente voz + baixo + bombo, se a musica for
//            mixada dessa forma convencional) e colocada numa posicao da
//            sala, e a parte "lateral" (tipicamente instrumentos e ambiencia
//            espalhados entre os canais) e colocada noutra posicao.
//
// Uso: acoustic_spatialize <ficheiro.mp3|ficheiro.wav> [static|orbit|split]
//
// SOBRE O MODO "split" - LIMITACAO IMPORTANTE:
// Isto NAO e separacao de fontes por IA (tipo Spleeter/Demucs) - isso exige
// uma rede neuronal treinada em milhares de horas de audio, fora do ambito
// de um projeto de processamento de sinal classico em C++. O que fazemos e
// mid/side (M/S) processing: Mid = (L+R)/2 (o que e IGUAL nos dois canais -
// normalmente a voz principal, baixo e bombo em misturas convencionais, que
// costumam ser centradas), Side = (L-R)/2 (o que e DIFERENTE entre canais -
// normalmente guitarras, teclas, reverbs e outros instrumentos espalhados
// no palco estereo). E uma tecnica antiga e real (usada em "karaoke effect"
// e em processamento de radio ha decadas), mas e uma heuristica sobre a
// CONVENCAO de mistura, nao uma deteccao real de "isto e uma voz" - falha em
// gravacoes mono, vozes gravadas fora do centro, ou misturas muito
// processadas (reverb/chorus estereo na voz, por exemplo).
#include "geometry/Scene.h"
#include "raytracer/AcousticRayTracer.h"
#include "reverb/DecayAnalysis.h"
#include "reverb/ReverbTailSynthesizer.h"
#include "hrtf/HRTFDatabase.h"
#include "hrtf/Binauralizer.h"
#include "hrtf/HeadOrientation.h"
#include "engine/DynamicRenderer.h"
#include "dsp/PartitionedConvolver.h"
#include "audio/AudioFile.h"
#include "audio/WavFile.h"

#include <iostream>
#include <iomanip>
#include <algorithm>
#include <cmath>
#include <filesystem>

using namespace acoustics;

namespace {

// Calcula a IR binaural completa (Fases 1-3) para uma fonte numa posicao
// especifica da sala de demonstracao (6x3x4m, betao/madeira/gesso).
Binauralizer::Result computeRoomBinauralIR(const Vec3& sourcePosition, const HRTFDatabase& hrtf, int sampleRate) {
    Material concreteMat = Material::concrete();
    Material woodMat = Material::wood();
    Material drywallMat = Material::drywall();
    Scene scene = Scene::makeShoeboxRoom(6.0f, 3.0f, 4.0f, &concreteMat, &woodMat, &drywallMat);

    Source source; source.position = sourcePosition;
    Listener listener; listener.position = Vec3(1.5f, 1.6f, 0.5f); listener.radius = 0.15f;

    RayTracerConfig rtConfig; rtConfig.numRays = 50000; rtConfig.maxBounces = 60;
    AcousticRayTracer tracer(rtConfig);
    Echogram echogram = tracer.trace(scene, source, listener);

    std::array<float, kNumBands> sabineRT60 = scene.sabineRT60PerBand();
    float maxUsefulTime = *std::max_element(sabineRT60.begin(), sabineRT60.end()) * 1.3f;
    BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, maxUsefulTime);
    std::array<float, kNumBands> measuredRT60 = DecayAnalysis::estimateRT60(curve, 15);
    float transitionTime = DecayAnalysis::findTransitionTime(curve, 15);
    std::array<float, kNumBands> energyAtTransition = DecayAnalysis::energyAtTime(curve, transitionTime);

    std::array<float, kNumBands> rt60ForSynthesis{};
    for (int b = 0; b < kNumBands; ++b) {
        rt60ForSynthesis[b] = (measuredRT60[b] > 0.0f) ? measuredRT60[b] : sabineRT60[b];
    }
    float totalDuration = *std::max_element(rt60ForSynthesis.begin(), rt60ForSynthesis.end()) * 1.2f + 0.1f;
    float crossfadeSeconds = 0.01f;

    Binauralizer::Config binConfig; binConfig.sampleRate = sampleRate;
    return Binauralizer::render(echogram, hrtf, rt60ForSynthesis, energyAtTransition,
                                 transitionTime, totalDuration, crossfadeSeconds, binConfig);
}

// Convolucao particionada (Fase 4) em streaming - eficiente mesmo para ficheiros longos.
std::vector<float> streamConvolve(const std::vector<float>& x, const std::vector<float>& ir, int blockSize = 512) {
    PartitionedConvolver conv;
    conv.setImpulseResponse(ir, blockSize);
    std::vector<float> out;
    out.reserve(x.size() + ir.size());
    size_t numBlocks = (x.size() + blockSize - 1) / blockSize;
    for (size_t b = 0; b < numBlocks; ++b) {
        std::vector<float> block(blockSize, 0.0f);
        for (int i = 0; i < blockSize; ++i) {
            size_t idx = b * blockSize + i;
            if (idx < x.size()) block[i] = x[idx];
        }
        auto o = conv.processBlock(block);
        out.insert(out.end(), o.begin(), o.end());
    }
    int extraBlocks = static_cast<int>(ir.size() / blockSize) + 2;
    for (int b = 0; b < extraBlocks; ++b) {
        std::vector<float> silence(blockSize, 0.0f);
        auto o = conv.processBlock(silence);
        out.insert(out.end(), o.begin(), o.end());
    }
    return out;
}

void addInto(std::vector<float>& dst, const std::vector<float>& src) {
    if (dst.size() < src.size()) dst.resize(src.size(), 0.0f);
    for (size_t i = 0; i < src.size(); ++i) dst[i] += src[i];
}

void normalizeAndWrite(std::vector<float>& left, std::vector<float>& right, const std::string& path, int sampleRate) {
    float peak = 0.0f;
    for (float s : left) peak = std::max(peak, std::fabs(s));
    for (float s : right) peak = std::max(peak, std::fabs(s));
    if (peak > 1e-6f) {
        float inv = 1.0f / (peak * 1.05f);
        for (float& s : left) s *= inv;
        for (float& s : right) s *= inv;
    }
    std::vector<std::vector<float>> channels = {left, right};
    if (WavFile::write(path, channels, sampleRate)) {
        std::cout << "\nEscrito: " << path << " (" << left.size() / (double)sampleRate << "s)\n";
        std::cout << "Ouve com auscultadores para o efeito completo.\n";
    } else {
        std::cerr << "Erro ao escrever " << path << "\n";
    }
}

} // namespace

int main(int argc, char** argv) {
    if (argc < 2) {
        std::cout << "Uso: acoustic_spatialize <ficheiro.mp3|ficheiro.wav> [static|orbit|split]\n";
        std::cout << "  static (omissao) - fonte parada na sala (early + reverberacao real)\n";
        std::cout << "  orbit            - fonte a dar a volta ao ouvinte (sem reverberacao de sala)\n";
        std::cout << "  split            - separacao mid/side aproximada: 'voz' (centro) de um lado,\n";
        std::cout << "                     'instrumental' (laterais) do outro - ver comentarios no\n";
        std::cout << "                     codigo-fonte para a limitacao importante disto\n";
        return 1;
    }

    std::string inputPath = argv[1];
    std::string mode = (argc >= 3) ? argv[2] : "static";
    const int sampleRate = 44100; // taxa nativa do dataset HRTF (ver Fase 3)

    // --- 1. Carregar o ficheiro do utilizador ---
    std::vector<std::vector<float>> rawChannels;
    int nativeSampleRate = 0;
    std::cout << "A carregar " << inputPath << "...\n";
    if (!AudioFile::load(inputPath, rawChannels, nativeSampleRate)) {
        std::cerr << "Erro: nao consegui ler '" << inputPath << "' (formatos suportados: .wav, .mp3)\n";
        return 1;
    }
    std::cout << "  " << rawChannels.size() << " canal(is), " << nativeSampleRate << "Hz, "
              << (rawChannels.empty() ? 0 : rawChannels[0].size()) << " amostras "
              << "(" << (rawChannels.empty() ? 0.0 : rawChannels[0].size() / (double)nativeSampleRate) << "s)\n";

    // --- 2. Carregar o HRTF (dataset MIT KEMAR - Fase 3) ---
#ifdef HRTF_DATA_DIR
    std::string hrtfPath = HRTF_DATA_DIR;
#else
    std::string hrtfPath = "assets/hrtf/mit_kemar_compact";
#endif
    HRTFDatabase hrtf;
    if (!hrtf.loadFromDirectory(hrtfPath)) {
        std::cerr << "Erro: nao consegui carregar o dataset HRTF em '" << hrtfPath << "'\n";
        return 1;
    }

    std::vector<float> outLeft, outRight;

    if (mode == "split") {
        // --- Modo split: mid/side aproximado, cada parte numa posicao diferente da sala ---
        if (rawChannels.size() < 2) {
            std::cerr << "Erro: 'split' precisa de audio ESTEREO (o ficheiro carregado e mono).\n";
            std::cerr << "Sem 2 canais nao ha Mid/Side para separar - usa 'static' ou 'orbit'.\n";
            return 1;
        }
        std::cout << "Modo: split (mid/side aproximado - ver limitacao nos comentarios do codigo-fonte)\n";

        std::vector<float> L = rawChannels[0], R = rawChannels[1];
        if (nativeSampleRate != sampleRate) {
            L = AudioFile::resampleLinear(L, nativeSampleRate, sampleRate);
            R = AudioFile::resampleLinear(R, nativeSampleRate, sampleRate);
        }
        size_t n = std::min(L.size(), R.size());
        std::vector<float> mid(n), side(n);
        for (size_t i = 0; i < n; ++i) {
            mid[i] = 0.5f * (L[i] + R[i]);
            side[i] = 0.5f * (L[i] - R[i]);
        }

        Vec3 midPos(-1.3f, 1.6f, -0.4f);   // "voz" - ligeiramente a esquerda-frente
        Vec3 sidePos(2.0f, 1.6f, 0.8f);    // "instrumental" - mais para a direita, mais atras

        std::cout << "A calcular a IR da sala para a posicao 'centro' (voz)...\n";
        Binauralizer::Result irMid = computeRoomBinauralIR(midPos, hrtf, sampleRate);
        std::cout << "A calcular a IR da sala para a posicao 'lateral' (instrumental)...\n";
        Binauralizer::Result irSide = computeRoomBinauralIR(sidePos, hrtf, sampleRate);

        std::cout << "A convolver as duas partes (particionada, FFT)...\n";
        outLeft = streamConvolve(mid, irMid.left);
        outRight = streamConvolve(mid, irMid.right);
        addInto(outLeft, streamConvolve(side, irSide.left));
        addInto(outRight, streamConvolve(side, irSide.right));

    } else if (mode == "orbit") {
        // --- Modo orbit: fonte a dar a volta ao ouvinte (Fase 5, sem sala) ---
        std::cout << "Modo: orbit (fonte em orbita a volta do ouvinte, 2m de raio, 4s/revolucao)\n";
        std::vector<float> dry = AudioFile::toMono(rawChannels);
        if (nativeSampleRate != sampleRate) dry = AudioFile::resampleLinear(dry, nativeSampleRate, sampleRate);

        Vec3 listenerPos(0, 1.6f, 0);
        auto circularPath = [](float t) {
            float period = 4.0f;
            float angle = 2.0f * 3.14159265f * t / period;
            return Vec3(2.0f * std::sin(angle), 1.6f, -2.0f * std::cos(angle));
        };
        auto fixedHead = [](float) { return HeadOrientation{}; };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;

        auto [l, r] = DynamicRenderer::renderMovingDirectSound(dry, listenerPos, hrtf, circularPath, fixedHead, config);
        outLeft = std::move(l);
        outRight = std::move(r);

    } else {
        // --- Modo static: convolucao com a IR binaural da sala (Fase 1-4) ---
        std::cout << "Modo: static (sala 6x3x4m, betao/madeira/gesso - a mesma da demo principal)\n";
        std::cout << "A calcular a resposta ao impulso da sala (ray tracing + HRTF)...\n";
        std::vector<float> dry = AudioFile::toMono(rawChannels);
        if (nativeSampleRate != sampleRate) dry = AudioFile::resampleLinear(dry, nativeSampleRate, sampleRate);

        Binauralizer::Result binaural = computeRoomBinauralIR(Vec3(-2.0f, 1.6f, 0.0f), hrtf, sampleRate);
        std::cout << "  IR binaural: " << binaural.left.size() << " amostras\n";
        std::cout << "A convolver (particionada, FFT) - pode demorar um pouco em ficheiros longos...\n";

        outLeft = streamConvolve(dry, binaural.left);
        outRight = streamConvolve(dry, binaural.right);
    }

    // --- 3. Normalizar e exportar ---
    std::filesystem::path inPath(inputPath);
    std::string outPath = inPath.stem().string() + "_spatialized_" + mode + ".wav";
    normalizeAndWrite(outLeft, outRight, outPath, sampleRate);

    return 0;
}
