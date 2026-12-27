// Shared AURA band geometry + profile targets for the analysis band axis.
// Analysis bands = the 40 log bands of FeatureExtractor (20 Hz .. 20 kHz);
// AURA bands = the 5 plugin bands, edges at the current crossover frequencies.
#pragma once
#include <array>
#include <cmath>
#include <algorithm>
#include "GenreProfiles.h"
#include "FeatureExtractor.h"

namespace aura::ai {

inline constexpr int    kNumBands  = aura::dsp::kMaxBands;   // 5
inline constexpr int    kNumXovers = aura::dsp::kMaxXovers;  // 4
inline constexpr int    kNumABands = kLogBands;              // 40
inline constexpr double kABandLowHz = kBandLoHz;             // 20 Hz

// AURA band b -> analysis band range [k0, k1) for the given crossover frequencies.
inline void bandRange(const std::array<float, kNumXovers>& f, int b,
                      int& k0, int& k1) noexcept {
    k0 = (b == 0) ? 0 : bandIndexForHz(double(f[size_t(b - 1)]));
    k1 = (b == kNumBands - 1) ? kNumABands : bandIndexForHz(double(f[size_t(b)]));
    if (k1 <= k0) k1 = std::min(k0 + 1, kNumABands);
}

// Base width of a profile at frequency hz (log interpolation between band nodes).
inline float profileWidthAt(const Profile& p, float hz) noexcept {
    double x[kNumBands], w[kNumBands];
    double prev = std::max(20.0, double(hz));
    for (int i = 0; i < kNumBands - 1; ++i) {
        x[i] = std::sqrt(p.ranges[size_t(i)][0] * p.ranges[size_t(i)][1]);
        w[i] = p.base[size_t(i)];
        prev = x[i];
    }
    x[kNumBands - 1] = std::max(16000.0, prev * 1.5);
    w[kNumBands - 1] = p.base[size_t(kNumBands - 1)];
    const double lh = std::log(std::max(double(hz), 20.0));
    if (lh <= std::log(x[0])) return float(w[0]);
    if (lh >= std::log(x[kNumBands - 1])) return float(w[kNumBands - 1]);
    for (int i = 0; i < kNumBands - 1; ++i) {
        const double l0 = std::log(x[i]), l1 = std::log(x[i + 1]);
        if (lh <= l1) {
            const double t = (lh - l0) / std::max(l1 - l0, 1e-9);
            return float(w[i] + t * (w[i + 1] - w[i]));
        }
    }
    return float(w[kNumBands - 1]);
}

// Band statistics derived from the per-band linear powers in Features.
struct BandStats {
    double pLL = 0.0, pRR = 0.0, pLR = 0.0; // band sums: |L|^2, |R|^2, Re(L*conj(R))
    double energy() const noexcept { return pLL + pRR; }
    double midPower() const noexcept { return 0.25 * (pLL + pRR + 2.0 * pLR); }
    double sidePower() const noexcept { return 0.25 * (pLL + pRR - 2.0 * pLR); }
    double sideRatio() const noexcept {
        const double m = midPower() + sidePower();
        return m > 1e-18 ? std::max(sidePower(), 0.0) / m : 0.0;
    }
    float correlation() const noexcept {
        const double d = std::sqrt(std::max(pLL * pRR, 1e-18));
        return d > 1e-12 ? float(std::clamp(pLR / d, -1.0, 1.0)) : 1.f;
    }
};

// Sum analysis bands [k0, k1).
inline BandStats sumBands(const Features& f, int k0, int k1) noexcept {
    BandStats st{};
    k0 = std::clamp(k0, 0, kNumABands);
    k1 = std::clamp(k1, k0, kNumABands);
    for (int k = k0; k < k1; ++k) {
        st.pLL += f.bandLL[size_t(k)];
        st.pRR += f.bandRR[size_t(k)];
        st.pLR += f.bandLR[size_t(k)];
    }
    return st;
}

// Target side fraction S/(M+S) at hz for a profile: width w -> tgt = w^2 / (1 + w^2).
// (w = 1 -> 0.5 neutral side == mid, w = 0 -> mono, w = 2 -> 0.8.)
inline float profileTargetAt(const Profile& p, float hz) noexcept {
    const float w = profileWidthAt(p, hz);
    return w * w / (1.f + w * w);
}

} // namespace aura::ai
