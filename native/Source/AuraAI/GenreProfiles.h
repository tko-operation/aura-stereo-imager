#pragma once
#include <array>
#include "AiTypes.h"

namespace aura::ai {

struct Profile {
    const char* name;
    std::array<std::array<double, 2>, 4> ranges; // Hz search ranges per crossover
    std::array<double, 5> base;                   // base widths per band
    double spreadMonoMs;                          // suggested spread for a mono band
    double monoBelowHz;                           // band content below this is forced mono (Paint)
};

inline const Profile& profileFor(ProfileId id) {
    static const std::array<Profile, 4> ps = {{
        { "Club / Psytrance",   {{{80,160},{300,900},{1800,4000},{6000,12000}}},   {0.55,0.80,1.00,1.25,1.45}, 12.0, 110.0 },
        { "Modern Pop",         {{{100,220},{500,1200},{2500,5000},{7000,13000}}}, {0.70,0.90,1.00,1.15,1.35}, 10.0, 120.0 },
        { "Organic / Acoustic", {{{120,260},{600,1600},{3000,6000},{8000,14000}}}, {0.85,0.95,1.00,1.10,1.25},  8.0, 100.0 },
        { "Custom Reference",   {{{90,200},{400,1100},{2200,4500},{6500,12500}}},  {0.65,0.85,1.00,1.15,1.40}, 11.0, 110.0 },
    }};
    return ps[size_t(id)];
}

} // namespace aura::ai
