#include "geometry/Scene.h"
#include "raytracer/AcousticRayTracer.h"
#include "reverb/DecayAnalysis.h"
#include "reverb/ReverbTailSynthesizer.h"
#include "hrtf/HRTFDatabase.h"
#include "hrtf/HeadOrientation.h"
#include "hrtf/Binauralizer.h"
#include "dsp/PartitionedConvolver.h"
#include "engine/DynamicRenderer.h"
#include "audio/WavFile.h"

#include <iostream>
#include <iomanip>
#include <algorithm>
#include <cmath>
#include <fstream>
#include <chrono>
#include <random>

using namespace acoustics;

// Converte uma parte do echogram (eventos discretos de energia/tempo) num trem de impulsos,
// com um fade-out linear opcional perto do fim (para fazer crossfade suave com a cauda sintetizada).
void addEchogramImpulses(std::vector<float>& buffer, const Echogram& echogram, int sampleRate,
                          float fadeStartTime, float fadeEndTime) {
    for (const auto& event : echogram) {
        if (event.timeSeconds >= fadeEndTime) continue; // a partir daqui e so a cauda sintetizada
        size_t sampleIndex = static_cast<size_t>(event.timeSeconds * sampleRate);
        if (sampleIndex >= buffer.size()) continue;

        float totalEnergy = 0.0f;
        for (float e : event.energy) totalEnergy += e;
        float amplitude = std::sqrt(totalEnergy);

        if (event.timeSeconds > fadeStartTime) {
            float f = (event.timeSeconds - fadeStartTime) / (fadeEndTime - fadeStartTime);
            amplitude *= (1.0f - f); // fade-out linear
        }
        buffer[sampleIndex] += amplitude;
    }
}

int main() {
    std::cout << "=== Acoustic Ray Tracing Engine - demo Fase 0-2 ===\n\n";

    // --- 1. Construir a sala shoebox com materiais reais por superficie ---
    // Os materiais vivem aqui como variaveis locais (duram o programa todo);
    // a Scene so guarda PONTEIROS para eles, nao e dona da memoria. Isto evita
    // o perigo de reatribuir uma Scene a si propria depois de esta ja possuir
    // os materiais (o que invalidaria os ponteiros usados na sua propria geometria).
    Material concreteMat = Material::concrete();
    Material woodMat = Material::wood();
    Material drywallMat = Material::drywall();

    Scene finalScene = Scene::makeShoeboxRoom(6.0f, 3.0f, 4.0f, &concreteMat, &woodMat, &drywallMat);

    std::cout << "Sala shoebox: 6m x 3m x 4m (largura x altura x profundidade)\n";
    std::cout << "Triangulos na cena: " << finalScene.triangleCount() << "\n\n";

    // --- 2. Definir fonte e ouvinte ---
    Source source;
    source.position = Vec3(-2.0f, 1.6f, 0.0f);

    Listener listener;
    listener.position = Vec3(1.5f, 1.6f, 0.5f);
    listener.radius = 0.15f;

    float directDistance = (source.position - listener.position).length();
    std::cout << "Fonte:   " << source.position << "\n";
    std::cout << "Ouvinte: " << listener.position << "\n";
    std::cout << "Distancia direta fonte->ouvinte: " << directDistance << " m\n\n";

    // --- 3. Disparar o ray tracer acústico (Fase 1: early reflections + tentativa de cauda) ---
    RayTracerConfig rtConfig;
    rtConfig.numRays = 50000;
    rtConfig.maxBounces = 60;
    AcousticRayTracer tracer(rtConfig);

    std::cout << "A tracar " << rtConfig.numRays << " raios, ate " << rtConfig.maxBounces << " reflexoes...\n";
    Echogram echogram = tracer.trace(finalScene, source, listener);
    std::cout << "Eventos de chegada capturados: " << echogram.size() << "\n\n";

    std::sort(echogram.begin(), echogram.end(),
              [](const EchogramEvent& a, const EchogramEvent& b) { return a.timeSeconds < b.timeSeconds; });

    // --- 4. Sabine geometrico (usando a geometria e materiais REAIS da cena, todas as bandas) ---
    std::array<float, kNumBands> sabineRT60 = finalScene.sabineRT60PerBand();
    std::cout << std::fixed << std::setprecision(3);
    std::cout << "RT60 Sabine por banda (formula geometrica, a partir da cena real):\n";
    for (int b = 0; b < kNumBands; ++b) {
        std::cout << "  " << std::setw(5) << static_cast<int>(kOctaveBands[b]) << "Hz: "
                  << sabineRT60[b] << "s\n";
    }
    std::cout << "\n";

    // --- 5. Analise do decaimento REAL do echogram tracejado (Fase 2) ---
    float maxUsefulTime = *std::max_element(sabineRT60.begin(), sabineRT60.end()) * 1.3f;
    BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, maxUsefulTime);

    std::array<float, kNumBands> measuredRT60 = DecayAnalysis::estimateRT60(curve, /*minCount=*/15);
    float transitionTime = DecayAnalysis::findTransitionTime(curve, /*minCount=*/15);
    std::array<float, kNumBands> energyAtTransition = DecayAnalysis::energyAtTime(curve, transitionTime);

    std::cout << "Tempo de transicao (echogram tracejado -> cauda sintetizada): "
              << transitionTime * 1000.0f << " ms\n";
    std::cout << "RT60 medido no echogram vs. Sabine geometrico (por banda):\n";
    std::array<float, kNumBands> rt60ForSynthesis{};
    for (int b = 0; b < kNumBands; ++b) {
        bool usedSabineFallback = measuredRT60[b] <= 0.0f;
        rt60ForSynthesis[b] = usedSabineFallback ? sabineRT60[b] : measuredRT60[b];
        std::cout << "  " << std::setw(5) << static_cast<int>(kOctaveBands[b]) << "Hz: "
                  << "medido=" << (usedSabineFallback ? 0.0f : measuredRT60[b]) << "s"
                  << (usedSabineFallback ? "  (dados insuficientes, a usar Sabine)" : "") << "\n";
    }
    std::cout << "\n";

    // --- 6. Sintetizar a cauda difusa a partir do tempo de transicao ---
    // 44100Hz (nao 48000) porque e a taxa nativa do dataset HRTF MIT KEMAR (Fase 3) -
    // assim toda a pipeline usa a mesma taxa, sem precisar de resample das HRIRs.
    const int sampleRate = 44100;
    float totalDuration = *std::max_element(rt60ForSynthesis.begin(), rt60ForSynthesis.end()) * 1.2f + 0.1f;
    float crossfadeSeconds = 0.01f; // 10ms de crossfade entre o echogram tracejado e a cauda sintetizada
    float tailStartTime = std::max(0.0f, transitionTime - crossfadeSeconds);

    ReverbTailSynthesizer::Config tailConfig;
    tailConfig.sampleRate = sampleRate;
    std::vector<float> tail = ReverbTailSynthesizer::synthesize(
        rt60ForSynthesis, energyAtTransition, totalDuration - tailStartTime, tailConfig);

    // --- 6b. Calibrar o nivel absoluto da cauda por medicao direta (nao so analiticamente) ---
    // A energia "somada por bin" do echogram e a energia "instantanea por amostra" da cauda
    // sintetizada vivem em unidades diferentes (uma e integrada sobre uma janela de 10ms, a
    // outra e por amostra) - comparar os dois analiticamente pode desalinhar os niveis e criar
    // um "salto" audivel na transicao. Corrigimos isso medindo o RMS real dos dois sinais na
    // MESMA janela temporal, no dominio final (amostras), e reescalando a cauda para bater certo.
    size_t totalSamplesTmp = static_cast<size_t>(totalDuration * sampleRate);
    std::vector<float> earlyOnly(totalSamplesTmp, 0.0f);
    addEchogramImpulses(earlyOnly, echogram, sampleRate, tailStartTime, tailStartTime + crossfadeSeconds);

    auto windowRMS = [](const std::vector<float>& buf, size_t start, size_t end) -> float {
        start = std::min(start, buf.size());
        end = std::min(end, buf.size());
        if (end <= start) return 0.0f;
        double sum = 0.0;
        for (size_t i = start; i < end; ++i) sum += static_cast<double>(buf[i]) * buf[i];
        return static_cast<float>(std::sqrt(sum / static_cast<double>(end - start)));
    };

    size_t matchWindowSamples = static_cast<size_t>(0.02f * sampleRate); // janela de 20ms
    size_t tailStartSample = static_cast<size_t>(tailStartTime * sampleRate);
    float earlyRMS = windowRMS(earlyOnly, (tailStartSample > matchWindowSamples) ? tailStartSample - matchWindowSamples : 0,
                                tailStartSample);
    float tailRMS = windowRMS(tail, 0, matchWindowSamples);

    if (tailRMS > 1e-8f && earlyRMS > 1e-8f) {
        float calibration = earlyRMS / tailRMS;
        for (float& s : tail) s *= calibration;
    }

    // Fade-in da cauda sintetizada nos primeiros 'crossfadeSeconds' (evita um "clique" na transicao).
    size_t fadeInSamples = static_cast<size_t>(crossfadeSeconds * sampleRate);
    for (size_t n = 0; n < std::min(fadeInSamples, tail.size()); ++n) {
        float f = static_cast<float>(n) / static_cast<float>(fadeInSamples);
        tail[n] *= f;
    }

    // --- 7. Combinar: impulsos tracejados (com fade-out) + cauda sintetizada calibrada (com fade-in) ---
    std::vector<float> hybridIR = std::move(earlyOnly); // ja tem os impulsos ate tailStartTime+crossfade

    size_t tailOffset = tailStartSample;
    for (size_t n = 0; n < tail.size() && tailOffset + n < hybridIR.size(); ++n) {
        hybridIR[tailOffset + n] += tail[n];
    }

    // Normalizar para nao saturar (o pico do som direto deve dominar).
    float peak = 0.0f;
    for (float s : hybridIR) peak = std::max(peak, std::fabs(s));
    if (peak > 1e-6f) {
        for (float& s : hybridIR) s /= (peak * 1.05f); // 5% de margem
    }


    // --- 8. Exportar echogram completo para CSV (para analise/graficos externos) ---
    {
        std::ofstream csv("echogram.csv");
        csv << "time_s,bounces,total_energy,energy_db,dir_x,dir_y,dir_z\n";
        for (const auto& e : echogram) {
            float totalEnergy = 0.0f;
            for (float en : e.energy) totalEnergy += en;
            float energyDb = 10.0f * std::log10(std::max(totalEnergy, 1e-12f));
            csv << e.timeSeconds << "," << e.bounces << "," << totalEnergy << "," << energyDb << ","
                << e.arrivalDirection.x << "," << e.arrivalDirection.y << "," << e.arrivalDirection.z << "\n";
        }
        std::cout << "Echogram completo exportado para: echogram.csv (" << echogram.size() << " linhas)\n";
    }

    // --- 9. Exportar a IR hibrida final (mono - a versao estereo/HRTF fica para a Fase 3) ---
    std::vector<std::vector<float>> channels = {hybridIR};
    std::string outPath = "impulse_response_hybrid.wav";
    if (WavFile::write(outPath, channels, sampleRate)) {
        std::cout << "IR hibrida (early tracejado + cauda sintetizada) escrita em: " << outPath << "\n";
        std::cout << "Duracao total: " << totalDuration << "s\n";
    } else {
        std::cerr << "Falha ao escrever o ficheiro WAV.\n";
    }

    // --- 10. Fase 3: carregar HRTF e binauralizar (early por direcao + cauda decorrelacionada) ---
#ifdef HRTF_DATA_DIR
    std::string hrtfPath = HRTF_DATA_DIR; // definido pelo CMake - caminho absoluto para assets/hrtf/mit_kemar_compact
#else
    std::string hrtfPath = "assets/hrtf/mit_kemar_compact"; // fallback se compilado sem o CMake do projeto
#endif
    HRTFDatabase hrtf;
    if (!hrtf.loadFromDirectory(hrtfPath)) {
        std::cerr << "AVISO: nao foi possivel carregar o dataset HRTF em '" << hrtfPath
                  << "'. A binauralizacao (Fase 3) vai ser saltada.\n";
    } else {
        std::cout << "HRTF carregado: " << hrtf.measurementCount() << " medicoes (MIT KEMAR compact)\n";

        Binauralizer::Config binConfig;
        binConfig.sampleRate = sampleRate;
        Binauralizer::Result binaural = Binauralizer::render(
            echogram, hrtf, rt60ForSynthesis, energyAtTransition,
            transitionTime, totalDuration, crossfadeSeconds, binConfig);

        std::vector<std::vector<float>> stereoChannels = {binaural.left, binaural.right};
        std::string stereoPath = "impulse_response_binaural.wav";
        if (WavFile::write(stereoPath, stereoChannels, sampleRate)) {
            std::cout << "IR binaural (estereo, HRTF por direcao) escrita em: " << stereoPath << "\n";
            std::cout << "Ouve em auscultadores (convolve com um som seco em qualquer DAW\n";
            std::cout << "para ouvir o efeito completo de espacializacao).\n";
        } else {
            std::cerr << "Falha ao escrever o ficheiro WAV binaural.\n";
        }

        // --- 11. Fase 4: convolucao particionada (FFT) vs direta - benchmark + demo audivel ---
        std::cout << "\n--- Fase 4: convolucao particionada (FFT) ---\n";

        // Um "clap" sintetico curto (ruido branco com envelope exponencial) para servir de
        // sinal seco a espacializar - assim ha algo realmente audivel para ouvir no final,
        // nao so uma resposta ao impulso "em bruto".
        std::mt19937 clapRng(777);
        std::uniform_real_distribution<float> clapDist(-1.0f, 1.0f);
        float clapDuration = 0.15f;
        size_t clapSamples = static_cast<size_t>(clapDuration * sampleRate);
        std::vector<float> dry(clapSamples);
        for (size_t i = 0; i < clapSamples; ++i) {
            float t = static_cast<float>(i) / sampleRate;
            dry[i] = clapDist(clapRng) * std::exp(-t / 0.03f);
        }

        // Convolucao DIRETA (O(N*M)) - so para comparar tempo e validar a particionada.
        auto directConvolve = [](const std::vector<float>& x, const std::vector<float>& h) {
            std::vector<float> y(x.size() + h.size() - 1, 0.0f);
            for (size_t i = 0; i < x.size(); ++i) {
                for (size_t j = 0; j < h.size(); ++j) y[i + j] += x[i] * h[j];
            }
            return y;
        };

        auto t0 = std::chrono::steady_clock::now();
        std::vector<float> directLeft = directConvolve(dry, binaural.left);
        std::vector<float> directRight = directConvolve(dry, binaural.right);
        auto t1 = std::chrono::steady_clock::now();
        double directMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

        // Convolucao PARTICIONADA (FFT), processada em blocos - como seria feito em tempo real.
        const int blockSize = 512;
        auto streamConvolve = [blockSize](const std::vector<float>& x, const std::vector<float>& ir) {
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
            // Mais alguns blocos de silencio para escoar a cauda da convolucao (IR mais longa que 1 bloco).
            int extraBlocks = static_cast<int>(ir.size() / blockSize) + 2;
            for (int b = 0; b < extraBlocks; ++b) {
                std::vector<float> silence(blockSize, 0.0f);
                auto o = conv.processBlock(silence);
                out.insert(out.end(), o.begin(), o.end());
            }
            return out;
        };

        auto t2 = std::chrono::steady_clock::now();
        std::vector<float> streamedLeft = streamConvolve(dry, binaural.left);
        std::vector<float> streamedRight = streamConvolve(dry, binaural.right);
        auto t3 = std::chrono::steady_clock::now();
        double partitionedMs = std::chrono::duration<double, std::milli>(t3 - t2).count();

        float maxDiff = 0.0f;
        for (size_t i = 0; i < directLeft.size(); ++i) {
            maxDiff = std::max(maxDiff, std::fabs(directLeft[i] - streamedLeft[i]));
        }

        std::cout << "Sinal seco: clap sintetico de " << clapDuration << "s (" << clapSamples << " amostras)\n";
        std::cout << "IR: " << binaural.left.size() << " amostras (~" << totalDuration << "s)\n";
        std::cout << "Convolucao direta:       " << directMs << " ms\n";
        std::cout << "Convolucao particionada: " << partitionedMs << " ms (blocos de " << blockSize << " amostras)\n";
        if (partitionedMs > 0.0) {
            std::cout << "Speedup: " << (directMs / partitionedMs) << "x\n";
        }
        std::cout << "Diferenca maxima entre os dois metodos: " << maxDiff << " (deve ser ~0 - valida a FFT)\n";

        float peak = 0.0f;
        for (float s : streamedLeft) peak = std::max(peak, std::fabs(s));
        for (float s : streamedRight) peak = std::max(peak, std::fabs(s));
        if (peak > 1e-6f) {
            float inv = 1.0f / (peak * 1.05f);
            for (float& s : streamedLeft) s *= inv;
            for (float& s : streamedRight) s *= inv;
        }

        std::vector<std::vector<float>> wetChannels = {streamedLeft, streamedRight};
        if (WavFile::write("clap_spatialized.wav", wetChannels, sampleRate)) {
            std::cout << "\nClap espacializado (convolucao particionada, real e audivel) escrito em: "
                      << "clap_spatialized.wav\n";
            std::cout << "Este e o ficheiro mais facil de ouvir e perceber a espacializacao -\n";
            std::cout << "abre com auscultadores.\n";
        }

        // --- 12. Fase 5: fonte em movimento + orientacao da cabeca ---
        std::cout << "\n--- Fase 5: fonte em movimento + orientacao da cabeca ---\n";

        std::mt19937 moveRng(555);
        std::uniform_real_distribution<float> moveDist(-1.0f, 1.0f);
        float moveDuration = 6.0f;  // segundos (3 revolucoes completas)
        float period = 2.0f;        // segundos por revolucao
        size_t moveSamples = static_cast<size_t>(moveDuration * sampleRate);
        std::vector<float> movingDry(moveSamples);
        for (auto& s : movingDry) s = moveDist(moveRng);

        Vec3 dynListenerPos(0.0f, 1.6f, 0.0f);
        auto circularPath = [period](float t) {
            float angle = 2.0f * 3.14159265f * t / period; // azimute 0 a t=0, cresce no sentido horario
            return Vec3(2.0f * std::sin(angle), 1.6f, -2.0f * std::cos(angle));
        };
        auto staticHead = [](float) { return HeadOrientation{}; };
        auto trackingHead = [period](float t) {
            return HeadOrientation{360.0f * t / period, 0.0f};
        };

        DynamicRenderConfig dynConfig;
        dynConfig.sampleRate = sampleRate;

        auto [staticLeft, staticRight] = DynamicRenderer::renderMovingDirectSound(
            movingDry, dynListenerPos, hrtf, circularPath, staticHead, dynConfig);
        auto [trackLeft, trackRight] = DynamicRenderer::renderMovingDirectSound(
            movingDry, dynListenerPos, hrtf, circularPath, trackingHead, dynConfig);

        auto normalizeAndWrite = [](std::vector<float>& l, std::vector<float>& r, const std::string& path) {
            float peak = 0.0f;
            for (float s : l) peak = std::max(peak, std::fabs(s));
            for (float s : r) peak = std::max(peak, std::fabs(s));
            if (peak > 1e-6f) {
                float inv = 1.0f / (peak * 1.05f);
                for (float& s : l) s *= inv;
                for (float& s : r) s *= inv;
            }
            std::vector<std::vector<float>> channels = {l, r};
            return WavFile::write(path, channels, 44100);
        };

        if (normalizeAndWrite(staticLeft, staticRight, "moving_source_static_head.wav")) {
            std::cout << "Fonte em orbita, cabeca fixa: moving_source_static_head.wav\n";
            std::cout << "  (ouve-se o som a 'andar a volta' da cabeca, mudando de lado)\n";
        }
        if (normalizeAndWrite(trackLeft, trackRight, "moving_source_head_tracking.wav")) {
            std::cout << "Fonte em orbita, cabeca com head-tracking perfeito: moving_source_head_tracking.wav\n";
            std::cout << "  (o som fica sempre 'a frente', mesmo com a fonte a andar a volta)\n";
        }
        std::cout << "Compara os dois ficheiros para sentir o efeito da orientacao da cabeca.\n";

        // --- 13. Fase 6: Doppler, oclusao/difracao, near-field HRTF ---
        std::cout << "\n--- Fase 6: Doppler, oclusao/difracao (aprox.), near-field HRTF ---\n";

        // (a) Doppler: um tom puro sobrevoa o ouvinte em linha reta a alta velocidade.
        {
            float toneFreq = 300.0f;
            float duration = 3.0f;
            size_t n = static_cast<size_t>(duration * sampleRate);
            std::vector<float> tone(n);
            for (size_t i = 0; i < n; ++i) tone[i] = 0.8f * std::sin(2.0f * 3.14159265f * toneFreq * i / sampleRate);

            // 60 m/s (~216 km/h) em linha reta, a passar a 3m do ouvinte - exagerado de proposito
            // para o efeito Doppler ser bem audivel numa demo curta.
            auto flybySource = [](float t) { return Vec3(3.0f, 0.0f, -90.0f + 60.0f * t); };
            auto fixedHead = [](float) { return HeadOrientation{}; };

            DynamicRenderConfig dopplerConfig;
            dopplerConfig.sampleRate = sampleRate;
            dopplerConfig.enableOcclusion = false;
            dopplerConfig.enableNearField = false;

            dopplerConfig.enableDoppler = true;
            auto [dopL_on, dopR_on] = DynamicRenderer::renderMovingDirectSound(
                tone, Vec3(0, 0, 0), hrtf, flybySource, fixedHead, dopplerConfig);
            normalizeAndWrite(dopL_on, dopR_on, "doppler_on.wav");

            dopplerConfig.enableDoppler = false;
            auto [dopL_off, dopR_off] = DynamicRenderer::renderMovingDirectSound(
                tone, Vec3(0, 0, 0), hrtf, flybySource, fixedHead, dopplerConfig);
            normalizeAndWrite(dopL_off, dopR_off, "doppler_off.wav");

            std::cout << "Doppler: doppler_on.wav vs doppler_off.wav (fonte a 60m/s a passar pelo ouvinte)\n";
            std::cout << "  (com doppler ligado, o tom sobe antes de passar e desce depois - efeito sirene)\n";
        }

        // (b) Oclusao/difracao: fonte atras de uma parede, depois em campo livre, e vice-versa.
        {
            Material concreteWallMat = Material::concrete();
            Scene obstacleScene;
            obstacleScene.addTriangle(Vec3(-3, -3, 2), Vec3(3, -3, 2), Vec3(3, 3, 2), &concreteWallMat);
            obstacleScene.addTriangle(Vec3(-3, -3, 2), Vec3(3, 3, 2), Vec3(-3, 3, 2), &concreteWallMat);

            std::mt19937 occRng(321);
            std::uniform_real_distribution<float> occDist(-1.0f, 1.0f);
            float occDuration = 4.0f;
            size_t occN = static_cast<size_t>(occDuration * sampleRate);
            std::vector<float> occNoise(occN);
            for (auto& s : occNoise) s = occDist(occRng) * 0.5f;

            // Fonte oscila entre z=-1 (visivel, antes da parede em z=2) e z=5 (atras da parede).
            auto oscillatingSource = [occDuration](float t) {
                float phase = t / occDuration * 2.0f * 3.14159265f;
                float z = 2.0f + 3.0f * std::sin(phase); // oscila entre -1 e 5
                return Vec3(0.0f, 0.0f, z);
            };
            auto fixedHead2 = [](float) { return HeadOrientation{}; };

            DynamicRenderConfig occConfig;
            occConfig.sampleRate = sampleRate;
            occConfig.enableDoppler = false;
            occConfig.enableNearField = false;
            occConfig.enableOcclusion = true;

            auto [occL, occR] = DynamicRenderer::renderMovingDirectSound(
                occNoise, Vec3(0, 0, 0), hrtf, oscillatingSource, fixedHead2, occConfig, &obstacleScene);
            normalizeAndWrite(occL, occR, "occlusion_demo.wav");

            std::cout << "Oclusao/difracao: occlusion_demo.wav (fonte oscila entre livre e atras de parede)\n";
            std::cout << "  (som fica abafado/mais fraco quando a parede bloqueia a linha de vista)\n";
        }

        // (c) Near-field: fonte aproxima-se muito do ouvido direito e volta a afastar-se.
        {
            std::mt19937 nfRng(654);
            std::uniform_real_distribution<float> nfDist(-1.0f, 1.0f);
            float nfDuration = 4.0f;
            size_t nfN = static_cast<size_t>(nfDuration * sampleRate);
            std::vector<float> nfNoise(nfN);
            for (auto& s : nfNoise) s = nfDist(nfRng) * 0.5f;

            auto approachingSource = [nfDuration](float t) {
                float phase = t / nfDuration * 2.0f * 3.14159265f;
                float dist = 1.2f - 1.0f * std::sin(phase); // oscila entre 0.2m (bem perto) e 2.2m
                return Vec3(std::max(0.15f, dist), 0.0f, 0.0f);
            };
            auto fixedHead3 = [](float) { return HeadOrientation{}; };

            DynamicRenderConfig nfConfig;
            nfConfig.sampleRate = sampleRate;
            nfConfig.enableDoppler = false;
            nfConfig.enableOcclusion = false;
            nfConfig.enableNearField = true;

            auto [nfL, nfR] = DynamicRenderer::renderMovingDirectSound(
                nfNoise, Vec3(0, 0, 0), hrtf, approachingSource, fixedHead3, nfConfig);
            normalizeAndWrite(nfL, nfR, "nearfield_demo.wav");

            std::cout << "Near-field: nearfield_demo.wav (fonte oscila entre 0.2m e 2.2m do ouvido direito)\n";
            std::cout << "  (a diferenca esquerda/direita fica mais extrema quanto mais perto a fonte esta)\n";
        }
    }

    return 0;
}
