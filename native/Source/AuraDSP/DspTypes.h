#pragma once
#include <cstdint>

namespace aura::dsp {

inline constexpr double kPi = 3.14159265358979323846;
inline constexpr int kMaxBands  = 5;
inline constexpr int kMaxXovers = 4;

inline constexpr float kDefaultFreqs[kMaxXovers] = { 150.f, 800.f, 3000.f, 8000.f };

} // namespace aura::dsp
