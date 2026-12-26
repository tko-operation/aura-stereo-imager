#pragma once
// Heuristic suggestion engine for the AuraAI layer (JUCE-free).
// Mirrors the web edition's analyzeBuffer/Suggestion/applySuggestion logic:
// profile selection -> spectral-valley crossover freqs -> band correlation/
// level -> per-band width/depth/PhaseLimiter suggestion -> warnings.
// applySuggestion interpolates toward the suggestion with Lock + Amount.
#include <cmath>
#include <algorithm>
#include <array>
#include "AiTypes.h"
#include "FeatureExtractor.h"

namespace aura::ai {

inline float niceFreq(float f) {
    if (f < 200.f)  return std::round(f / 5.f) * 5.f;
    if (f < 1000.f) return std::round(f / 10.f) * 10.f;
    if (f < 5000.f) return std::round(f / 50.f) * 50.f;
    return std::round(f / 100.f) * 100.f;
}

// Spectral valley: smoothed power minimum inside [lo, hi] with a small bias to the fallback.
inline float findValley(const std::vector<float>& pTot, float binHz,
                        float lo, float hi, float fallback) {
    const int nBins = int(pTot.size());
    float bestF = fallback;
    float bestScore = 1e30f;
    for (float f = lo; f <= hi; f *= 1.04f) {
        const int k0 = std::max(1, int(std::floor((f * 0.9f) / binHz)));
        const int k1 = std::min(nBins - 1, int(std::ceil((f * 1.1f) / binHz)) + 1);
        float sum = 0.f;
        int cnt = 0;
        for (int k = k0; k <= k1; ++k) { sum += pTot[size_t(k)]; ++cnt; }
        const float val = sum / float(std::max(1, cnt));
        const float score = val * (1.f + 0.08f * std::fabs(std::log(f / fallback)));
        if (score < bestScore) { bestScore = score; bestF = f; }
    }
    return niceFreq(detail::clampf(bestF, lo, hi));
}

inline void computeBandCorr(const Features& ft, const std::array<float, kNumXovers>& freqs,
                            std::array<float, kNumBands>& bandCorr,
                            std::array<float, kNumBands>& bandLevelDb) {
    const float binHz = ft.binHz > 0.f ? ft.binHz : (float(detail::kTargetSr) / float(detail::kFftN));
    const int half = int(ft.pM.size()) - 1;
    const std::array<float, kNumBands + 1> edges = {
        20.f, freqs[0], freqs[1], freqs[2], freqs[3], 20000.f
    };
    for (int b = 0; b < kNumBands; ++b) {
        const int k0 = std::max(0, int(std::floor(edges[size_t(b)] / binHz)));
        const int k1 = std::min(half, int(std::ceil(edges[size_t(b) + 1] / binHz)));
        float pm = 0.f, ps = 0.f;
        for (int k = k0; k <= k1 && k <= half; ++k) {
            pm += ft.pM[size_t(k)];
            ps += ft.pS[size_t(k)];
        }
        const float c = (pm + ps) > 1e-16f ? (pm - ps) / (pm + ps) : 0.f;
        bandCorr[size_t(b)] = detail::clampf(c, -1.f, 1.f);
        bandLevelDb[size_t(b)] = 10.f * std::log10(pm + ps + 1e-20f);
    }
}

inline Suggestion suggest(const Features& ft, ProfileChoice choice) {
    Suggestion s{};
    s.features = ft;

    // ---- profile selection ----
    Profile chosen = Profile::Pop;
    if (choice == ProfileChoice::Auto) {
        if (ft.bassShare > 0.2f && ft.transientDensity > 2.5f) chosen = Profile::Club;
        else if (ft.transientDensity < 2.f && ft.msRatioDb < -6.f) chosen = Profile::Organic;
        else chosen = Profile::Pop;
    } else {
        chosen = static_cast<Profile>(static_cast<int>(choice) - 1);
    }
    s.profile = chosen;
    const ProfileDef& def = profileDef(chosen);
    s.profileLabel = def.label;

    // ---- crossover suggestion via spectral valleys ----
    std::array<float, kNumXovers> freqs = def.defaults;
    if (ft.frames > 0 && !ft.pTot.empty() && ft.binHz > 0.f) {
        for (int i = 0; i < kNumXovers; ++i)
            freqs[size_t(i)] = findValley(ft.pTot, ft.binHz, def.rangeLo[size_t(i)],
                                          def.rangeHi[size_t(i)], def.defaults[size_t(i)]);
        for (int i = 1; i < kNumXovers; ++i)
            if (freqs[size_t(i)] < freqs[size_t(i) - 1] * 1.6f)
                freqs[size_t(i)] = niceFreq(freqs[size_t(i) - 1] * 1.6f);
    }
    s.freqs = freqs;

    // ---- per-band correlation / level using the suggested boundaries ----
    std::array<float, kNumBands> bandCorr{}, bandLevelDb{};
    if (ft.frames > 0 && !ft.pM.empty()) {
        computeBandCorr(ft, freqs, bandCorr, bandLevelDb);
    }
    s.features.bandCorr = bandCorr;
    s.features.bandLevelDb = bandLevelDb;

    // ---- width / depth / PhaseLimiter ----
    auto corrFactor = [](float c) {
        if (c < 0.05f) return 0.5f;
        if (c < 0.25f) return 0.7f;
        if (c < 0.45f) return 0.85f;
        if (c < 0.6f)  return 0.95f;
        return 1.0f;
    };
    for (int i = 0; i < kNumBands; ++i) {
        const float c = bandCorr[size_t(i)];
        float w = def.widths[size_t(i)] * corrFactor(c);
        if (i == 0 && c < 0.35f) w = std::min(w, 40.f);
        s.widths[size_t(i)] = std::round(detail::clampf(w, 0.f, 200.f) / 5.f) * 5.f;
        s.depths[size_t(i)] = def.depths[size_t(i)];
    }
    for (int i = 0; i < kNumBands; ++i) {
        const bool hiWide = (i >= 3 && s.widths[size_t(i)] >= 125.f);
        const bool weakCorr = (bandCorr[size_t(i)] < 0.1f && s.widths[size_t(i)] > 60.f);
        s.plOn[size_t(i)] = hiWide || weakCorr;
    }

    // ---- warnings ----
    uint32_t w = 0;
    if (ft.globalCorr < 0.f) w |= kWarnNegativeGlobal;
    if (bandCorr[0] < 0.15f) w |= kWarnLowUncorrelated;
    if (ft.msRatioDb > 0.f)  w |= kWarnSideExceedsMid;
    s.warningsMask = w;
    return s;
}

// Interpolate current params toward a suggestion, honoring locks and amount (0..100 %).
// Crossovers use log interpolation; a locked band protects both of its edges.
inline CurrentParams applySuggestion(const CurrentParams& cur, const Suggestion& sug, float amountPct) {
    CurrentParams next = cur;
    const float a = detail::clampf(amountPct / 100.f, 0.f, 1.f);
    if (a <= 0.f) return next;

    for (int i = 0; i < kNumXovers; ++i) {
        const bool locked = cur.lock[size_t(i)] || cur.lock[size_t(i) + 1];
        if (locked) continue;
        const float c = cur.freqs[size_t(i)];
        if (c <= 0.f) { next.freqs[size_t(i)] = sug.freqs[size_t(i)]; continue; }
        const float ratio = sug.freqs[size_t(i)] / c;
        next.freqs[size_t(i)] = c * std::pow(ratio, a);
    }
    // sanitize: ascending order with minimum spacing
    for (int i = 0; i < kNumXovers; ++i)
        next.freqs[size_t(i)] = detail::clampf(next.freqs[size_t(i)], 20.f, 20000.f);
    for (int i = 1; i < kNumXovers; ++i)
        if (next.freqs[size_t(i)] < next.freqs[size_t(i) - 1] * 1.05f)
            next.freqs[size_t(i)] = next.freqs[size_t(i) - 1] * 1.05f;

    for (int i = 0; i < kNumBands; ++i) {
        if (cur.lock[size_t(i)]) continue;
        next.widths[size_t(i)] = std::round(detail::clampf(
            cur.widths[size_t(i)] + (sug.widths[size_t(i)] - cur.widths[size_t(i)]) * a, 0.f, 200.f));
        next.depths[size_t(i)] = std::round(detail::clampf(
            cur.depths[size_t(i)] + (sug.depths[size_t(i)] - cur.depths[size_t(i)]) * a, 0.f, 100.f));
        if (sug.plOn[size_t(i)] && a > 0.05f) next.plOn[size_t(i)] = true;
    }
    return next;
}

} // namespace aura::ai
