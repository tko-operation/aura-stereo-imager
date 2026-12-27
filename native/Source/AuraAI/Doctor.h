// Stereo Doctor: six diagnostic checks + one-click fixes that only touch
// parameters the plugin really has (band width, PhaseLimiter on/speed).
#pragma once
#include <array>
#include <vector>
#include <cmath>
#include <cstdint>
#include <algorithm>
#include "AiTypes.h"
#include "Fft.h"
#include "Profiles.h"

namespace aura::ai {

enum class IssueId : uint8_t {
    AntiPhaseBand = 0,  // band correlation < 0 with meaningful energy
    BassWidth,          // side energy below ~113 Hz
    BalanceDrift,       // L/R level difference > 1.5 dB (report only)
    UltraLowSide,       // side content below ~30 Hz (PA / vinyl risk)
    CombDelay,          // inter-channel delay > 0.08 ms (report only)
    OverWideHighs       // high-band correlation < 0.2 with meaningful energy
};

inline const char* issueName(IssueId id) noexcept {
    switch (id) {
        case IssueId::AntiPhaseBand:    return "Anti-phase content";
        case IssueId::BassWidth:        return "Wide bass";
        case IssueId::BalanceDrift:     return "L/R balance drift";
        case IssueId::UltraLowSide:     return "Sub-bass side content";
        case IssueId::CombDelay:        return "Inter-channel delay";
        case IssueId::OverWideHighs:    return "Over-wide highs";
    }
    return "?";
}

struct Issue {
    IssueId id = IssueId::AntiPhaseBand;
    int   band = -1;      // -1 = global, 0..4 = AURA band
    float severity = 0.f; // 0..1
    float value = 0.f;    // measured value (unit depends on id)
};

// The subset of plugin state the Doctor may propose changes to.
struct ParamSnapshot {
    std::array<float, aura::dsp::kMaxBands> width{ 1.f, 1.f, 1.f, 1.f, 1.f }; // 0..2
    std::array<bool,  aura::dsp::kMaxBands> plOn{};
    std::array<bool,  aura::dsp::kMaxBands> plFast{};
};

struct DoctorReport {
    int score = 100;                    // 0..100
    std::array<Issue, 8> issues{};
    int numIssues = 0;
    ParamSnapshot fixes{};              // proposed state (starts from "cur")
    std::array<bool, kNumBands> fixWidth{}, fixPL{};
    bool fixAny = false;
};

// Inter-channel delay on the 300..3000 Hz band by cross-correlation.
// Returns ms; > 0 means "R is late vs L". Confidence outConf in [0,1].
inline float estimateDelayMs(const float* L, const float* R, size_t n, double fs,
                             float& outConf)
{
    outConf = 0.f;
    const size_t N = 8192;
    if (n < N) return 0.f;
    Fft fft(13);
    std::vector<float> rl(N), il(N, 0.f), rr(N, 0.f), ir(N, 0.f);
    for (size_t i = 0; i < N; ++i) {
        const float w = float(0.5 - 0.5 * std::cos(2.0 * kPi * double(i) / double(N)));
        rl[i] = L[i] * w;
        rr[i] = R[i] * w;
    }
    fft.forward(rl.data(), il.data());
    fft.forward(rr.data(), ir.data());

    // Cross-spectrum, bins outside the band zeroed
    const double binHz = fs / double(N);
    const int k0 = int(300.0 / binHz), k1 = std::min(int(3000.0 / binHz), int(N / 2));
    std::vector<float> cr(N, 0.f), ci(N, 0.f);
    double magSum = 0.0;
    for (int k = k0; k <= k1; ++k) {
        // conj(L) * R
        cr[size_t(k)] = rl[size_t(k)] * rr[size_t(k)] + il[size_t(k)] * ir[size_t(k)];
        ci[size_t(k)] = rl[size_t(k)] * ir[size_t(k)] - il[size_t(k)] * rr[size_t(k)];
        magSum += std::hypot(cr[size_t(k)], ci[size_t(k)]);
        // real-signal symmetry
        cr[N - size_t(k)] =  cr[size_t(k)];
        ci[N - size_t(k)] = -ci[size_t(k)];
    }
    if (magSum < 1e-9) return 0.f;

    // IFFT with the conjugate trick (forward transform of the conjugated spectrum)
    for (auto& v : ci) v = -v;
    fft.forward(cr.data(), ci.data());
    const float inv = 1.f / float(N);
    for (size_t i = 0; i < N; ++i) { cr[i] *= inv; ci[i] = -ci[i] * inv; }

    // Peak search +-2 ms, plus mean magnitude for confidence
    const int maxLag = int(0.002 * fs);
    int best = 0;
    float bestV = -1e30f, meanAbs = 0.f;
    for (int lag = -maxLag; lag <= maxLag; ++lag) {
        const float v = cr[size_t((lag + int(N)) % int(N))];
        meanAbs += std::fabs(v);
        if (v > bestV) { bestV = v; best = lag; }
    }
    meanAbs /= float(2 * maxLag + 1);
    outConf = std::clamp((bestV - meanAbs) / (bestV + 1e-12f), 0.f, 1.f);
    // cr[lag] = sum_p R[p] * L[p - lag]: the peak at lag = +d means R is late by d.
    return float(1000.0 * double(best) / fs);
}

// Short-time correlation variation in the mid band -> center image stability [0,1]
inline float centerStability(const float* L, const float* R, size_t n, double fs)
{
    const size_t win = size_t(0.05 * fs);
    if (n < win * 8) return 1.f;
    const int chunks = int(n / win);
    double mean = 0.0;
    std::vector<float> corrs(size_t(chunks), 0.f);
    for (int c = 0; c < chunks; ++c) {
        double sLL = 0, sRR = 0, sLR = 0;
        const size_t off = size_t(c) * win;
        for (size_t i = 0; i < win; ++i) {
            const double l = L[off + i], r = R[off + i];
            sLL += l * l; sRR += r * r; sLR += l * r;
        }
        const double d = std::sqrt(sLL * sRR);
        corrs[size_t(c)] = d > 1e-12 ? float(sLR / d) : 1.f;
        mean += corrs[size_t(c)];
    }
    mean /= double(chunks);
    double var = 0.0;
    for (float c : corrs) { const double d = c - mean; var += d * d; }
    var /= double(chunks);
    return std::clamp(1.f - float(std::sqrt(var)) * 3.f, 0.f, 1.f);
}

inline DoctorReport diagnose(const Features& f,
                             const std::array<float, kNumXovers>& curFreqs,
                             const float* L, const float* R, size_t n, double fs,
                             const ParamSnapshot& cur)
{
    DoctorReport rep{};
    rep.fixes = cur;
    if (!f.valid) return rep;

    float totalE = 0.f;
    for (int k = 0; k < kNumABands; ++k) totalE += float(f.bandLL[size_t(k)] + f.bandRR[size_t(k)]);
    if (totalE <= 1e-12f) return rep;

    auto addIssue = [&](IssueId id, int band, float sev, float val) {
        sev = std::clamp(sev, 0.f, 1.f);
        if (rep.numIssues < int(rep.issues.size()))
            rep.issues[size_t(rep.numIssues++)] = { id, band, sev, val };
        static constexpr float w[] = { 25.f, 15.f, 5.f, 10.f, 10.f, 15.f };
        rep.score -= int(w[int(id)] * sev);
    };
    const bool fastMaterial = f.transientPerSec > 4.f;

    // --- Per band: anti-phase + over-wide highs ---
    for (int b = 0; b < kNumBands; ++b) {
        int k0, k1; bandRange(curFreqs, b, k0, k1);
        const BandStats st = sumBands(f, k0, k1);
        const float e = float(st.energy());
        if (e < 1e-4f * totalE) continue;
        const float c = st.correlation();

        if (c < 0.f) {
            const float sev = std::clamp(-c * (0.5f + e / totalE * 4.f), 0.f, 1.f);
            addIssue(IssueId::AntiPhaseBand, b, sev, c);
            // FIX: width down + PhaseLimiter on
            rep.fixes.width[size_t(b)]  = std::min(cur.width[size_t(b)], 0.9f);
            rep.fixes.plOn[size_t(b)]   = true;
            rep.fixes.plFast[size_t(b)] = fastMaterial;
            rep.fixWidth[size_t(b)] = rep.fixPL[size_t(b)] = true;
            rep.fixAny = true;
        } else if (b >= 3 && c < 0.2f) {
            const float sev = std::clamp((0.2f - c) * 4.f, 0.f, 1.f);
            addIssue(IssueId::OverWideHighs, b, sev, c);
            rep.fixes.width[size_t(b)]  = std::min(cur.width[size_t(b)], 1.2f);
            rep.fixes.plOn[size_t(b)]   = true;
            rep.fixes.plFast[size_t(b)] = true;
            rep.fixWidth[size_t(b)] = rep.fixPL[size_t(b)] = true;
            rep.fixAny = true;
        }
    }

    // --- Wide bass: below ~113 Hz, side share > 5 % ---
    {
        const BandStats st = sumBands(f, 0, bandIndexForHz(113.0));
        const float rho = float(st.sideRatio());
        if (rho > 0.05f && st.energy() > 1e-4 * double(totalE)) {
            addIssue(IssueId::BassWidth, 0, std::clamp(rho * 5.f, 0.f, 1.f), rho);
            rep.fixes.width[0] = 0.f; // mono bass
            rep.fixWidth[0] = true;
            rep.fixAny = true;
        }
    }

    // --- Sub side below ~30 Hz ---
    {
        const BandStats st = sumBands(f, 0, bandIndexForHz(30.0));
        const float rho = float(st.sideRatio());
        if (rho > 0.03f && st.energy() > 1e-5 * double(totalE))
            addIssue(IssueId::UltraLowSide, 0, std::clamp(rho * 8.f, 0.f, 1.f), rho);
        // same fix as BassWidth when already set; otherwise report only
    }

    // --- L/R level difference ---
    {
        const BandStats all = sumBands(f, 0, kNumABands);
        const float db = float(10.0 * std::log10((all.pLL + 1e-12) / (all.pRR + 1e-12)));
        if (std::fabs(db) > 1.5f)
            addIssue(IssueId::BalanceDrift, -1,
                     std::clamp((std::fabs(db) - 1.5f) / 6.f, 0.f, 1.f), db);
    }

    // --- Channel delay + stability (time domain, when a window is given) ---
    if (L && R && n >= 8192) {
        float conf = 0.f;
        const float dMs = estimateDelayMs(L, R, n, fs, conf);
        if (std::fabs(dMs) > 0.08f && conf > 0.3f)
            addIssue(IssueId::CombDelay, -1,
                     std::clamp(std::fabs(dMs) / 2.f, 0.f, 1.f) * conf, dMs);
        // fixing this needs bipolar TruePhase (v1.6) -> report only
        const float stab = centerStability(L, R, n, fs);
        (void)stab; // v1.6: -> Dynamic Width suggestion once dyn params join ParamSnapshot
    }

    rep.score = std::clamp(rep.score, 0, 100);
    return rep;
}

} // namespace aura::ai
