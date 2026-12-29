// AcousticWasm.cpp — Full engine exposed to JavaScript via Emscripten
#include <emscripten/bind.h>
#include <emscripten/val.h>
#include <emscripten/threading.h>
#include "../hrtf/HRTFDatabase.h"
#include "../hrtf/HeadOrientation.h"
#include "../hrtf/Binauralizer.h"
#include "../engine/DynamicRenderer.h"
#include "../engine/ResonantObject.h"
#include "../geometry/Scene.h"
#include "../raytracer/AcousticRayTracer.h"
#include "../reverb/DecayAnalysis.h"
#include "../reverb/ReverbTailSynthesizer.h"
#include "../dsp/PartitionedConvolver.h"
#include "../audio/WavFile.h"
#include "../audio/AudioFile.h"
#include <cmath>
#include <algorithm>
#include <random>
#include <string>
#include <vector>

using namespace emscripten;
using namespace acoustics;

// ============================================================
// Helper: convert between JS typed arrays and std::vector<float>
// ============================================================
static std::vector<float> vecFromJS(const val& v) {
    std::vector<float> rv(v["length"].as<unsigned>());
    val memoryView = val(typed_memory_view(rv.size(), rv.data()));
    memoryView.call<void>("set", v);
    return rv;
}

static val makeJSArray(const std::vector<float>& vec) {
    val result = val::global("Float32Array").new_(vec.size());
    val memoryView = val(typed_memory_view(vec.size(), vec.data()));
    result.call<void>("set", memoryView);
    return result;
}

// ============================================================
// Result structs returned to JS
// ============================================================
struct StereoResult {
    val left;
    val right;
};

struct RoomIRResult {
    val left;
    val right;
    float transitionTime;
    float totalDuration;
    val rt60; // Float32Array(7)
    int echogramCount;
};

struct EchogramJS {
    std::vector<float> times;
    std::vector<float> energies; // total energy per event
    std::vector<float> dirX, dirY, dirZ;
    std::vector<int> bounces;
};

struct WaveSimState {
    int nx, nz;
    val pressure;       // Float32Array(nx*nz)
    val energy;         // Float32Array(nx*nz)
    float glassStress;
    bool glassShattered;
};

// ============================================================
// Main Engine Class
// ============================================================
class AcousticEngineJS {
private:
    HRTFDatabase hrtf_;
    bool ready_ = false;

public:
    AcousticEngineJS() {
        ready_ = hrtf_.loadFromDirectory("/assets/hrtf/mit_kemar_compact");
    }

    bool isReady() const { return ready_; }

    // ========================================================
    // 1. SPATIAL AUDIO — static source in a room (full pipeline)
    // ========================================================
    RoomIRResult computeRoomIR(
        float srcX, float srcY, float srcZ,
        float lstX, float lstY, float lstZ,
        float roomW, float roomH, float roomD,
        int wallMatIdx, int floorMatIdx, int ceilMatIdx,
        int numRays, int maxBounces, int sampleRate)
    {
        RoomIRResult result;
        result.transitionTime = 0;
        result.totalDuration = 0;
        result.echogramCount = 0;
        result.left = val::global("Float32Array").new_(0);
        result.right = val::global("Float32Array").new_(0);
        result.rt60 = val::global("Float32Array").new_(7);

        if (!ready_) return result;

        Material wallMat = getMaterial(wallMatIdx);
        Material floorMat = getMaterial(floorMatIdx);
        Material ceilMat = getMaterial(ceilMatIdx);

        Scene scene = Scene::makeShoeboxRoom(roomW, roomH, roomD, &wallMat, &floorMat, &ceilMat);

        Source source;
        source.position = Vec3(srcX, srcY, srcZ);
        Listener listener;
        listener.position = Vec3(lstX, lstY, lstZ);
        listener.radius = 0.15f;

        RayTracerConfig rtConfig;
        rtConfig.numRays = numRays;
        rtConfig.maxBounces = maxBounces;
        AcousticRayTracer tracer(rtConfig);
        Echogram echogram = tracer.trace(scene, source, listener);
        result.echogramCount = (int)echogram.size();

        std::sort(echogram.begin(), echogram.end(),
            [](const EchogramEvent& a, const EchogramEvent& b) { return a.timeSeconds < b.timeSeconds; });

        // Sabine + measured RT60
        std::array<float, kNumBands> sabineRT60 = scene.sabineRT60PerBand();
        float maxUsefulTime = *std::max_element(sabineRT60.begin(), sabineRT60.end()) * 1.3f;
        BandDecayCurve curve = DecayAnalysis::binEnergy(echogram, 0.01f, maxUsefulTime);
        std::array<float, kNumBands> measuredRT60 = DecayAnalysis::estimateRT60(curve, 10);
        float transitionTime = DecayAnalysis::findTransitionTime(curve, 10);
        std::array<float, kNumBands> energyAtTransition = DecayAnalysis::energyAtTime(curve, transitionTime);

        std::array<float, kNumBands> rt60ForSynthesis{};
        for (int b = 0; b < kNumBands; ++b) {
            rt60ForSynthesis[b] = (measuredRT60[b] > 0.0f) ? measuredRT60[b] : sabineRT60[b];
        }

        float totalDuration = *std::max_element(rt60ForSynthesis.begin(), rt60ForSynthesis.end()) * 1.2f + 0.1f;
        float crossfadeSeconds = 0.01f;

        // Fill rt60 output
        std::vector<float> rt60Vec(7);
        for (int b = 0; b < 7; ++b) rt60Vec[b] = rt60ForSynthesis[b];
        result.rt60 = makeJSArray(rt60Vec);
        result.transitionTime = transitionTime;
        result.totalDuration = totalDuration;

        // Binauralize
        Binauralizer::Config binConfig;
        binConfig.sampleRate = sampleRate;
        Binauralizer::Result binaural = Binauralizer::render(
            echogram, hrtf_, rt60ForSynthesis, energyAtTransition,
            transitionTime, totalDuration, crossfadeSeconds, binConfig);

        result.left = makeJSArray(binaural.left);
        result.right = makeJSArray(binaural.right);
        return result;
    }

    // ========================================================
    // 2. SPATIAL AUDIO — moving source with effects
    // ========================================================
    StereoResult renderMovingSource(
        const val& dryInput,
        float lstX, float lstY, float lstZ,
        float srcStartX, float srcStartY, float srcStartZ,
        float srcEndX, float srcEndY, float srcEndZ,
        float duration,
        bool enableDoppler, bool enableOcclusion, bool enableNearField,
        float headYawDeg, float headPitchDeg,
        int sampleRate)
    {
        std::vector<float> dry = vecFromJS(dryInput);
        Vec3 listenerPos(lstX, lstY, lstZ);
        Vec3 startPos(srcStartX, srcStartY, srcStartZ);
        Vec3 endPos(srcEndX, srcEndY, srcEndZ);

        auto sourcePos = [=](float t) {
            float frac = (duration > 0.0f) ? std::clamp(t / duration, 0.0f, 1.0f) : 0.0f;
            return startPos + (endPos - startPos) * frac;
        };

        HeadOrientation headOri{headYawDeg, headPitchDeg};
        auto headOriFn = [headOri](float) { return headOri; };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;
        config.enableDoppler = enableDoppler;
        config.enableOcclusion = enableOcclusion;
        config.enableNearField = enableNearField;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            dry, listenerPos, hrtf_, sourcePos, headOriFn, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 3. ORBIT SOURCE — circular path
    // ========================================================
    StereoResult renderOrbitSource(
        const val& dryInput,
        float radius, float period, float duration,
        bool headTracking,
        int sampleRate)
    {
        std::vector<float> dry = vecFromJS(dryInput);
        Vec3 listenerPos(0, 1.6f, 0);

        auto circularPath = [radius, period](float t) {
            float angle = 2.0f * 3.14159265f * t / period;
            return Vec3(radius * std::sin(angle), 1.6f, -radius * std::cos(angle));
        };

        auto headOriFn = [period, headTracking](float t) {
            if (!headTracking) return HeadOrientation{};
            return HeadOrientation{360.0f * t / period, 0.0f};
        };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            dry, listenerPos, hrtf_, circularPath, headOriFn, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 4. DOPPLER FLYBY
    // ========================================================
    StereoResult renderDopplerFlyby(
        float toneFreq, float speed, float closestDist, float duration,
        bool dopplerOn, int sampleRate)
    {
        size_t n = static_cast<size_t>(duration * sampleRate);
        std::vector<float> tone(n);
        for (size_t i = 0; i < n; ++i) {
            tone[i] = 0.8f * std::sin(2.0f * 3.14159265f * toneFreq * i / sampleRate);
        }

        float startZ = -speed * duration * 0.5f;
        auto flybySource = [speed, closestDist, startZ](float t) {
            return Vec3(closestDist, 0.0f, startZ + speed * t);
        };
        auto fixedHead = [](float) { return HeadOrientation{}; };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;
        config.enableDoppler = dopplerOn;
        config.enableOcclusion = false;
        config.enableNearField = false;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            tone, Vec3(0, 0, 0), hrtf_, flybySource, fixedHead, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 5. OCCLUSION — source behind a wall
    // ========================================================
    StereoResult renderOcclusion(
        const val& dryInput,
        float srcX, float srcY, float srcZ,
        bool occlusionOn, int sampleRate)
    {
        std::vector<float> dry = vecFromJS(dryInput);

        Material concreteWall = Material::concrete();
        Scene wallScene;
        wallScene.addTriangle(Vec3(-5, -5, 2), Vec3(5, -5, 2), Vec3(5, 5, 2), &concreteWall);
        wallScene.addTriangle(Vec3(-5, -5, 2), Vec3(5, 5, 2), Vec3(-5, 5, 2), &concreteWall);

        auto sourcePos = [srcX, srcY, srcZ](float) { return Vec3(srcX, srcY, srcZ); };
        auto headOri = [](float) { return HeadOrientation{}; };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;
        config.enableDoppler = false;
        config.enableNearField = false;
        config.enableOcclusion = occlusionOn;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            dry, Vec3(0, 0, 0), hrtf_, sourcePos, headOri, config, &wallScene);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 6. NEAR-FIELD ILD
    // ========================================================
    StereoResult renderNearField(
        const val& dryInput,
        float distance, float azimuthDeg,
        bool nearFieldOn, int sampleRate)
    {
        std::vector<float> dry = vecFromJS(dryInput);
        float rad = azimuthDeg * 3.14159265f / 180.0f;
        Vec3 srcPos(distance * std::sin(rad), 0.0f, -distance * std::cos(rad));

        auto sourcePos = [srcPos](float) { return srcPos; };
        auto headOri = [](float) { return HeadOrientation{}; };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;
        config.enableDoppler = false;
        config.enableOcclusion = false;
        config.enableNearField = nearFieldOn;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            dry, Vec3(0, 0, 0), hrtf_, sourcePos, headOri, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 7. GLASS RESONANCE / BREAKING
    // ========================================================
    val simulateResonance(
        float resonantFreq, float driveFreq, float amplitude,
        float duration, int sampleRate)
    {
        ResonantObject obj;
        obj.resonantFreqHz = resonantFreq;
        float dt = 1.0f / (float)sampleRate;
        int steps = static_cast<int>(duration / dt);
        std::vector<float> displacement(steps);
        
        for (int i = 0; i < steps; ++i) {
            float t = i * dt;
            float forcing = amplitude * std::sin(2.0f * 3.14159265f * driveFreq * t);
            obj.update(forcing, dt);
            displacement[i] = obj.x;
            if (obj.shattered) {
                // Fill rest with zeros (broken)
                for (int j = i + 1; j < steps; ++j) displacement[j] = 0.0f;
                break;
            }
        }

        // Return { displacement: Float32Array, shattered: bool, finalX: float }
        val result = val::object();
        result.set("displacement", makeJSArray(displacement));
        result.set("shattered", obj.shattered);
        result.set("maxAmplitude", obj.shattered ? obj.shatterThreshold : 
            *std::max_element(displacement.begin(), displacement.end(),
                [](float a, float b) { return std::fabs(a) < std::fabs(b); }));
        return result;
    }

    // Generate audio of glass breaking effect
    StereoResult renderGlassBreakAudio(
        float resonantFreq, float driveFreq, float duration, int sampleRate)
    {
        size_t n = static_cast<size_t>(duration * sampleRate);
        std::vector<float> excitation(n);
        ResonantObject glass;
        glass.resonantFreqHz = resonantFreq;
        float dt = 1.0f / (float)sampleRate;

        for (size_t i = 0; i < n; ++i) {
            float t = i * dt;
            float forcing = std::sin(2.0f * 3.14159265f * driveFreq * t);
            glass.update(forcing, dt);
            // Use displacement as "sound"
            excitation[i] = glass.x * 0.3f;
            if (glass.shattered) {
                // After shatter: noise burst decay
                std::mt19937 rng(42);
                std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
                for (size_t j = i; j < n; ++j) {
                    float decay = std::exp(-(float)(j - i) / (sampleRate * 0.1f));
                    excitation[j] = dist(rng) * decay;
                }
                break;
            }
        }

        // Spatialize the glass sound slightly to the right
        auto sourcePos = [](float) { return Vec3(0.5f, 0.0f, -1.5f); };
        auto headOri = [](float) { return HeadOrientation{}; };
        DynamicRenderConfig config;
        config.sampleRate = sampleRate;
        config.enableDoppler = false;
        config.enableOcclusion = false;
        config.enableNearField = true;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            excitation, Vec3(0, 0, 0), hrtf_, sourcePos, headOri, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 8. PARTITIONED CONVOLUTION — apply IR to user audio
    // ========================================================
    StereoResult convolveWithIR(
        const val& dryInput, const val& irLeftInput, const val& irRightInput,
        int blockSize)
    {
        std::vector<float> dry = vecFromJS(dryInput);
        std::vector<float> irL = vecFromJS(irLeftInput);
        std::vector<float> irR = vecFromJS(irRightInput);

        auto streamConvolve = [&](const std::vector<float>& x, const std::vector<float>& ir) {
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
        };

        std::vector<float> outL = streamConvolve(dry, irL);
        std::vector<float> outR = streamConvolve(dry, irR);

        // Normalize
        float peak = 0.0f;
        for (float s : outL) peak = std::max(peak, std::fabs(s));
        for (float s : outR) peak = std::max(peak, std::fabs(s));
        if (peak > 1e-6f) {
            float inv = 1.0f / (peak * 1.05f);
            for (float& s : outL) s *= inv;
            for (float& s : outR) s *= inv;
        }

        return { makeJSArray(outL), makeJSArray(outR) };
    }

    // ========================================================
    // 9. GENERATE TEST SIGNALS
    // ========================================================
    val generateTone(float freq, float duration, float amplitude, int sampleRate) {
        size_t n = static_cast<size_t>(duration * sampleRate);
        std::vector<float> buf(n);
        for (size_t i = 0; i < n; ++i)
            buf[i] = amplitude * std::sin(2.0f * 3.14159265f * freq * i / sampleRate);
        return makeJSArray(buf);
    }

    val generateNoise(float duration, float amplitude, int sampleRate, int seed) {
        size_t n = static_cast<size_t>(duration * sampleRate);
        std::vector<float> buf(n);
        std::mt19937 rng(seed);
        std::uniform_real_distribution<float> dist(-amplitude, amplitude);
        for (size_t i = 0; i < n; ++i) buf[i] = dist(rng);
        return makeJSArray(buf);
    }

    val generateClap(float duration, int sampleRate, int seed) {
        size_t n = static_cast<size_t>(duration * sampleRate);
        std::vector<float> buf(n);
        std::mt19937 rng(seed);
        std::uniform_real_distribution<float> dist(-1.0f, 1.0f);
        for (size_t i = 0; i < n; ++i) {
            float t = (float)i / sampleRate;
            buf[i] = dist(rng) * std::exp(-t / 0.03f);
        }
        return makeJSArray(buf);
    }

    // ========================================================
    // 10. HEAD ROTATION SPATIALIZATION (real-time-ish)
    // ========================================================
    StereoResult spatializeWithHeadRotation(
        const val& dryInput,
        float srcX, float srcY, float srcZ,
        float yawStartDeg, float yawEndDeg,
        float duration, int sampleRate)
    {
        std::vector<float> dry = vecFromJS(dryInput);
        Vec3 listenerPos(0, 0, 0);
        Vec3 srcPos(srcX, srcY, srcZ);

        auto sourcePos = [srcPos](float) { return srcPos; };
        auto headOriFn = [yawStartDeg, yawEndDeg, duration](float t) {
            float frac = (duration > 0) ? std::clamp(t / duration, 0.0f, 1.0f) : 0.0f;
            float yaw = yawStartDeg + (yawEndDeg - yawStartDeg) * frac;
            return HeadOrientation{yaw, 0.0f};
        };

        DynamicRenderConfig config;
        config.sampleRate = sampleRate;

        auto [left, right] = DynamicRenderer::renderMovingDirectSound(
            dry, listenerPos, hrtf_, sourcePos, headOriFn, config, nullptr);

        return { makeJSArray(left), makeJSArray(right) };
    }

    // ========================================================
    // 11. SABINE RT60 for a room (quick, no ray tracing)
    // ========================================================
    val computeSabineRT60(float w, float h, float d,
                          int wallMat, int floorMat, int ceilMat) {
        Material wm = getMaterial(wallMat);
        Material fm = getMaterial(floorMat);
        Material cm = getMaterial(ceilMat);
        Scene scene = Scene::makeShoeboxRoom(w, h, d, &wm, &fm, &cm);
        auto rt60 = scene.sabineRT60PerBand();
        std::vector<float> result(7);
        for (int b = 0; b < 7; ++b) result[b] = rt60[b];
        return makeJSArray(result);
    }

    // ========================================================
    // 12. GET HRTF for a direction (for inspection)
    // ========================================================
    StereoResult getHRTF(float dirX, float dirY, float dirZ) {
        HRTFPair pair = hrtf_.getInterpolated(Vec3(dirX, dirY, dirZ).normalized());
        return { makeJSArray(pair.left), makeJSArray(pair.right) };
    }

private:
    Material getMaterial(int idx) {
        switch (idx) {
            case 0: return Material::concrete();
            case 1: return Material::wood();
            case 2: return Material::glass();
            case 3: return Material::carpet();
            case 4: return Material::drywall();
            default: return Material::concrete();
        }
    }
};

// ============================================================
// EMBIND
// ============================================================
EMSCRIPTEN_BINDINGS(acoustic_full) {
    value_object<StereoResult>("StereoResult")
        .field("left", &StereoResult::left)
        .field("right", &StereoResult::right);

    value_object<RoomIRResult>("RoomIRResult")
        .field("left", &RoomIRResult::left)
        .field("right", &RoomIRResult::right)
        .field("transitionTime", &RoomIRResult::transitionTime)
        .field("totalDuration", &RoomIRResult::totalDuration)
        .field("rt60", &RoomIRResult::rt60)
        .field("echogramCount", &RoomIRResult::echogramCount);

    class_<AcousticEngineJS>("AcousticEngine")
        .constructor<>()
        .function("isReady", &AcousticEngineJS::isReady)
        .function("computeRoomIR", &AcousticEngineJS::computeRoomIR)
        .function("renderMovingSource", &AcousticEngineJS::renderMovingSource)
        .function("renderOrbitSource", &AcousticEngineJS::renderOrbitSource)
        .function("renderDopplerFlyby", &AcousticEngineJS::renderDopplerFlyby)
        .function("renderOcclusion", &AcousticEngineJS::renderOcclusion)
        .function("renderNearField", &AcousticEngineJS::renderNearField)
        .function("simulateResonance", &AcousticEngineJS::simulateResonance)
        .function("renderGlassBreakAudio", &AcousticEngineJS::renderGlassBreakAudio)
        .function("convolveWithIR", &AcousticEngineJS::convolveWithIR)
        .function("generateTone", &AcousticEngineJS::generateTone)
        .function("generateNoise", &AcousticEngineJS::generateNoise)
        .function("generateClap", &AcousticEngineJS::generateClap)
        .function("spatializeWithHeadRotation", &AcousticEngineJS::spatializeWithHeadRotation)
        .function("computeSabineRT60", &AcousticEngineJS::computeSabineRT60)
        .function("getHRTF", &AcousticEngineJS::getHRTF);
}