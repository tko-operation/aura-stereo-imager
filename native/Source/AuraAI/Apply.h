#pragma once
#include <cmath>
#include <algorithm>
#include "AiTypes.h"

namespace aura::ai {

// amount 0 = no change, 1 = full suggestion. Frequencies are interpolated on a log scale.
// A locked band keeps its own width; the lock also protects both edge frequencies of the band.
inline Params applySuggestion(const Params& cur, const Suggestion& sug,
                              const BandLocks& locks, float amount) noexcept {
    Params out = cur;
    amount = std::clamp(amount, 0.f, 1.f);
    if (amount <= 0.f) return out; // exact no-op (no log/exp round-trip)
    for (int k = 0; k < 4; ++k) {
        if (locks.band[size_t(k)] || locks.band[size_t(k + 1)]) continue;
        const float a = std::log(std::max(cur.freqs[size_t(k)], 1.f));
        const float b = std::log(std::max(sug.freqs[size_t(k)], 1.f));
        out.freqs[size_t(k)] = std::exp(a + (b - a) * amount);
    }
    for (int i = 0; i < 5; ++i) {
        if (locks.band[size_t(i)]) continue;
        out.widths[size_t(i)] = std::clamp(
            cur.widths[size_t(i)] + (sug.widths[size_t(i)] - cur.widths[size_t(i)]) * amount,
            0.f, 2.f);
        if (amount >= 0.5f) { // algorithm switches only at the halfway point
            out.algo[size_t(i)]     = sug.algo[size_t(i)];
            out.spreadMs[size_t(i)] = sug.spreadMs[size_t(i)];
        }
    }
    return out;
}

} // namespace aura::ai
