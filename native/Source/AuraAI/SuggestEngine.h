// SuggestEngine.h — pure function, no side effects, no allocation.
#pragma once
#include <cmath>
#include <cstdio>
#include <algorithm>
#include "AiTypes.h"
#include "FeatureExtractor.h"
#include "GenreProfiles.h"

namespace aura::ai {

class SuggestEngine {
public:
    static void suggest(const Features& f, ProfileId id, Suggestion& out) noexcept {
        const Profile& p = profileFor(id);
        std::snprintf(out.profileName, sizeof(out.profileName), "%s", p.name);
        out.freqs = {150.f, 800.f, 3000.f, 8000.f};
        out.widths.fill(1.f);
        out.algo.fill(AlgoMS);
        out.spreadMs.fill(0.f);
        out.phaseWarnings = 0;

        const double level = (f.midRmsDb + 55.0) / 25.0; // -55 dB -> 0, -30 dB -> 1
        out.confidence = float(std::clamp(
            std::min(f.durationSec / 8.0, 1.0) * std::clamp(level, 0.05, 1.0), 0.0, 1.0));
        if (f.durationSec < 0.5 || f.midRmsDb < -60.0) { out.confidence = 0.05f; return; }

        // 3-tap smoothing of the spectrum
        std::array<double, kLogBands> sm{};
        for (int b = 0; b < kLogBands; ++b) {
            const double a = f.bandMidDb[size_t(std::max(b - 1, 0))];
            const double c = f.bandMidDb[size_t(std::min(b + 1, kLogBands - 1))];
            sm[size_t(b)] = (a + 2.0 * f.bandMidDb[size_t(b)] + c) * 0.25;
        }

        // Crossovers = spectral valleys inside the profile's search ranges
        for (int k = 0; k < 4; ++k) {
            const int bLo = bandIndexForHz(p.ranges[size_t(k)][0]);
            const int bHi = bandIndexForHz(p.ranges[size_t(k)][1]);
            int best = bLo;
            double bestV = sm[size_t(bLo)];
            for (int b = bLo + 1; b <= bHi; ++b)
                if (sm[size_t(b)] < bestV) { bestV = sm[size_t(b)]; best = b; }
            out.freqs[size_t(k)] = float(bandCenterHz(best));
        }
        // Force ascending order + minimum spacing 2.2x
        for (int k = 1; k < 4; ++k) {
            float fq = out.freqs[size_t(k)];
            fq = std::max(fq, out.freqs[size_t(k - 1)] * 2.2f);
            fq = std::min(fq, float(p.ranges[size_t(k)][1]));
            out.freqs[size_t(k)] = fq;
        }

        // Per-band widths: band side/mid ratio + global correlation
        const int edge[6] = {0,
            bandIndexForHz(out.freqs[0]), bandIndexForHz(out.freqs[1]),
            bandIndexForHz(out.freqs[2]), bandIndexForHz(out.freqs[3]), kLogBands};
        for (int i = 0; i < 5; ++i) {
            double sideMid = 0.0;
            int cnt = 0;
            for (int b = edge[i]; b < edge[i + 1]; ++b) {
                sideMid += f.bandSideDb[size_t(b)] - f.bandMidDb[size_t(b)];
                ++cnt;
            }
            if (cnt > 0) sideMid /= double(cnt); else sideMid = -60.0;

            double w = p.base[size_t(i)];
            uint8_t algo = AlgoMS;
            float spread = 0.f;
            if (i == 0) {
                w = std::min(w, 0.85);            // low is always kept fairly narrow
            } else if (sideMid < -30.0) {         // practically mono band -> M2S
                w = std::min(w + 0.35, 2.0);
                algo = AlgoM2S;
                spread = float(p.spreadMonoMs);
            }
            if (f.globalCorr < 0.10 && sideMid > -10.0) { // phase suspicion
                w *= 0.7;
                out.phaseWarnings |= uint8_t(1u << i);
            }
            out.widths[size_t(i)]  = float(std::clamp(w, 0.0, 2.0));
            out.algo[size_t(i)]    = algo;
            out.spreadMs[size_t(i)] = spread;
        }
    }
};

} // namespace aura::ai
