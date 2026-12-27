#pragma once
#include <array>
#include <cstdint>

namespace aura::ai {

enum class ProfileId : int { Club = 0, Pop = 1, Organic = 2, CustomRef = 3 };
enum Algo : uint8_t { AlgoMS = 0, AlgoM2S = 1 };

// POD, no allocation — safe to pass across threads.
struct Suggestion {
    std::array<float, 4>  freqs{};        // suggested crossover frequencies, ascending
    std::array<float, 5>  widths{};       // 0..2 (1 = neutral, 2 = double)
    std::array<uint8_t,5> algo{};         // AlgoMS / AlgoM2S
    std::array<float, 5>  spreadMs{};     // M2S-mode spread
    float    confidence = 0.f;            // 0..1
    uint8_t  phaseWarnings = 0;           // bit i = band i
    char     profileName[24]{};
};

struct BandLocks { std::array<bool, 5> band{}; }; // a locked band protects both of its edges

struct Params { // the plugin's current state, shown to the AI
    std::array<float, 4>  freqs{};
    std::array<float, 5>  widths{};
    std::array<uint8_t,5> algo{};
    std::array<float, 5>  spreadMs{};
};

} // namespace aura::ai
