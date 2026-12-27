cmake_minimum_required(VERSION 3.22)
project(AuraNative C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Optional: build the JUCE 8 plugin wrapper (VST3 + AU). Off by default so the
# JUCE-free core + tests build anywhere without downloading JUCE.
option(AURA_BUILD_JUCE "Build the JUCE 8 VST3/AU wrapper (downloads JUCE via FetchContent)" OFF)

# ---------------------------------------------------------------------------
# JUCE-free, header-only DSP core (compiles with Emscripten as-is).
# ---------------------------------------------------------------------------
add_library(AuraDSP INTERFACE)
target_include_directories(AuraDSP INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/Source)
if (MSVC)
    target_compile_options(AuraDSP INTERFACE /W4 /WX)
else()
    # No -ffast-math: keeps NaN/Inf handling and bit-reproducibility for the
    # null tests and for WASM. Release speed comes from -O2/-O3.
    target_compile_options(AuraDSP INTERFACE -Wall -Wextra -Wpedantic -Werror -fno-exceptions -fno-rtti)
endif()

# ---------------------------------------------------------------------------
# JUCE-free, header-only AI layer (feature extraction + heuristic suggestions).
# ---------------------------------------------------------------------------
add_library(AuraAI INTERFACE)
target_include_directories(AuraAI INTERFACE ${CMAKE_CURRENT_SOURCE_DIR}/Source)
target_link_libraries(AuraAI INTERFACE AuraDSP)

# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------
enable_testing()

add_executable(AuraNullTests Tests/main_nulltest.cpp)
target_link_libraries(AuraNullTests PRIVATE AuraDSP)
add_test(NAME aura_nulltests COMMAND AuraNullTests)

find_package(Threads REQUIRED)
add_executable(AuraAiDemo Tests/ai_demo.cpp)
target_link_libraries(AuraAiDemo PRIVATE AuraAI Threads::Threads)
add_test(NAME aura_aidemo COMMAND AuraAiDemo)

add_executable(AuraNextTests Tests/main_nextlevel.cpp)
target_link_libraries(AuraNextTests PRIVATE AuraAI)
add_test(NAME aura_nexttests COMMAND AuraNextTests)

# Auto-Profile feature export (raw f32le stereo -> CSV row)
add_executable(export_features tools/export_features_main.cpp)
target_link_libraries(export_features PRIVATE AuraAI)

# WASM portability guard (when Emscripten is available):
#   emcc -DAURA_NO_THREADS --compile-only -std=c++20 -I Source -x c++ Source/AuraDSP/Processor.h
#   emcc -DAURA_NO_THREADS --compile-only -std=c++20 -I Source -x c++ Source/AuraAI/Analyzer.h
#   emcc -DAURA_NO_THREADS --compile-only -std=c++20 -I Source -x c++ Source/AuraAI/Apply.h

# ---------------------------------------------------------------------------
# Optional JUCE 8 plugin wrapper: VST3 + AU (Standalone also built on desktop)
# ---------------------------------------------------------------------------
if (AURA_BUILD_JUCE)
    include(FetchContent)
    FetchContent_Declare(JUCE
        GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
        GIT_TAG 8.0.9
        GIT_SHALLOW TRUE)
    FetchContent_MakeAvailable(JUCE)

    juce_add_plugin(AuraPlugin
        VERSION 1.0.0
        COMPANY_NAME "AURA"
        BUNDLE_ID "com.aura.stereoimager"
        IS_SYNTH FALSE
        NEEDS_MIDI_INPUT FALSE
        NEEDS_MIDI_OUTPUT FALSE
        IS_MIDI_EFFECT FALSE
        COPY_PLUGIN_AFTER_BUILD FALSE
        PLUGIN_MANUFACTURER_CODE Tkoo
        PLUGIN_CODE Aura
        FORMATS VST3 AU Standalone
        PRODUCT_NAME "AuraStereoImager")

    target_sources(AuraPlugin PRIVATE Source/AuraPlugin/AuraProcessor.cpp)
    # The JUCE target needs exceptions/RTTI, so it only reuses the headers
    # (not the -fno-exceptions INTERFACE target AuraDSP).
    target_include_directories(AuraPlugin PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/Source)
    target_compile_definitions(AuraPlugin PRIVATE
        JUCE_WEB_BROWSER=0
        JUCE_USE_CURL=0
        JUCE_VST3_CAN_REPLACE_VST2=0
        JUCE_DISPLAY_SPLASH_SCREEN=0
        JUCE_REPORT_APP_USAGE=0)
    target_link_libraries(AuraPlugin PRIVATE
        juce::juce_audio_utils
        juce::juce_audio_processors
        juce::juce_gui_basics
        Threads::Threads)
endif()
