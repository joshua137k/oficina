cmake_minimum_required(VERSION 3.16)
project(AcousticEngine CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(ACOUSTIC_ENGINE_BUILD_TESTS "Build unit tests" ON)

# --- Biblioteca core: geometria, ray tracer, dsp, audio ---
add_library(acoustic_core STATIC
    src/geometry/Scene.h
    src/geometry/Triangle.h
    src/geometry/Material.h
    src/raytracer/AcousticRayTracer.h
    src/raytracer/AcousticRayTracer.cpp
    src/raytracer/Echogram.h
    src/audio/WavFile.h
    src/audio/WavFile.cpp
    src/audio/Mp3File.h
    src/audio/Mp3File.cpp
    src/audio/AudioFile.h
    src/audio/AudioFile.cpp
    src/hrtf/HRTFDatabase.h
    src/hrtf/HRTFDatabase.cpp
    src/hrtf/HeadOrientation.h
    src/hrtf/HeadOrientation.cpp
    src/hrtf/Binauralizer.h
    src/hrtf/Binauralizer.cpp
    src/engine/DynamicRenderer.h
    src/engine/DynamicRenderer.cpp
    src/dsp/BiquadFilter.h
    src/dsp/FFT.h
    src/dsp/FFT.cpp
    src/dsp/PartitionedConvolver.h
    src/dsp/PartitionedConvolver.cpp
    src/reverb/DecayAnalysis.h
    src/reverb/DecayAnalysis.cpp
    src/reverb/ReverbTailSynthesizer.h
    src/reverb/ReverbTailSynthesizer.cpp
    src/math/Vec3.h
    src/math/Ray.h
)
target_include_directories(acoustic_core PUBLIC src)

# Caminho absoluto para o dataset HRTF bundled no repo (Fase 3) - assim o demo
# encontra os dados independentemente de onde o executavel for corrido.
target_compile_definitions(acoustic_core PUBLIC
    HRTF_DATA_DIR="${CMAKE_SOURCE_DIR}/assets/hrtf/mit_kemar_compact"
)

# --- Executável de demonstração ---
add_executable(acoustic_demo src/main.cpp)
target_link_libraries(acoustic_demo PRIVATE acoustic_core)

# --- CLI para espacializar ficheiros do utilizador (.wav / .mp3) ---
add_executable(acoustic_spatialize src/spatializer/AcousticSpatializer.cpp)
target_link_libraries(acoustic_spatialize PRIVATE acoustic_core)

# --- Visualizador 3D em tempo real (raylib, obtido via FetchContent) ---
option(ACOUSTIC_ENGINE_BUILD_VISUALIZER "Build the raylib 3D visualizer" ON)
if(ACOUSTIC_ENGINE_BUILD_VISUALIZER)
    include(FetchContent)
    set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
    set(BUILD_GAMES OFF CACHE BOOL "" FORCE)
    FetchContent_Declare(
        raylib
        GIT_REPOSITORY https://github.com/raysan5/raylib.git
        GIT_TAG 5.5
    )
    FetchContent_MakeAvailable(raylib)

    add_executable(acoustic_visualizer
        src/visualizer/RayPathTracer.h
        src/visualizer/RayPathTracer.cpp
        src/visualizer/Visualizer.cpp
    )
    target_link_libraries(acoustic_visualizer PRIVATE acoustic_core raylib)

    add_executable(acoustic_player
        src/visualizer/AudioPlayer.cpp
    )
    target_link_libraries(acoustic_player PRIVATE acoustic_core raylib)
    add_executable(acoustic_chladni
    src/visualizer/ChladniSimulator.cpp
    )
    target_link_libraries(acoustic_chladni PRIVATE raylib)
    add_executable(acoustic_wave_visualizer
        src/visualizer/WaveVisualizer.cpp
    )
    target_link_libraries(acoustic_wave_visualizer PRIVATE acoustic_core raylib)
        add_executable(acoustic_wave_visualizer_3d
        src/visualizer/WaveVisualizer3D.cpp
    )
    target_link_libraries(acoustic_wave_visualizer_3d PRIVATE acoustic_core raylib)
    add_executable(acoustic_scenarios
        src/visualizer/ScenarioShowcase.cpp
    )
    target_link_libraries(acoustic_scenarios PRIVATE acoustic_core raylib)
endif()

# --- Testes unitários (Catch2, obtido via FetchContent) ---
if(ACOUSTIC_ENGINE_BUILD_TESTS)
    include(FetchContent)
    FetchContent_Declare(
        Catch2
        GIT_REPOSITORY https://github.com/catchorg/Catch2.git
        GIT_TAG v3.6.0
    )
    FetchContent_MakeAvailable(Catch2)

    add_executable(acoustic_tests
        tests/test_vec3.cpp
        tests/test_intersect.cpp
        tests/test_raytracer.cpp
        tests/test_reverb.cpp
        tests/test_hrtf.cpp
        tests/test_convolution.cpp
        tests/test_head_orientation.cpp
        tests/test_dynamic_renderer.cpp
        tests/test_phase6_effects.cpp
        tests/test_audiofile.cpp
        tests/test_resonance.cpp
    )
    target_link_libraries(acoustic_tests PRIVATE acoustic_core Catch2::Catch2WithMain)

    include(CTest)
    include(Catch)
    catch_discover_tests(acoustic_tests)
endif()


# --- Build para WebAssembly (Emscripten) ---
if(EMSCRIPTEN)
    add_executable(acoustic_wasm src/wasm/AcousticWasm.cpp)
    target_link_libraries(acoustic_wasm PRIVATE acoustic_core)
    
    # Flags corrigidas (sem espaços/aspas soltas)
    target_link_options(acoustic_wasm PRIVATE
        "-lembind"
        "-sMODULARIZE=1"
        "-sEXPORT_NAME=AcousticAPI"
        "-sALLOW_MEMORY_GROWTH=1"
        "-sMAXIMUM_MEMORY=1GB"
        "--preload-file" "${CMAKE_SOURCE_DIR}/assets@/assets"
    )
    
    set_target_properties(acoustic_wasm PROPERTIES SUFFIX ".js")
endif()