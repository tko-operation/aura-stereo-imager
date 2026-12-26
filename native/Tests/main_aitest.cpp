// AuraAI tests — feature extraction + heuristic suggestions + apply (Lock/Amount).
// Deterministic synthetic signals, no external data.
#include <cstdio>
#include <cmath>
#include <vector>
#include <array>
#include <random>
#include <algorithm>
#include "../Source/AuraAI/AiTypes.h"
#include "../Source/AuraAI/FeatureExtractor.h"
#include "../Source/AuraAI/SuggestEngine.h"

using namespace aura::ai;

static constexpr double kFs = 48000.0;
static constexpr double kPi = 3.14159265358979323846;

// Club-like test signal: strong low, wide high, 4 kicks per second (noise bursts).
static void genClub(std::vector<float>& L, std::vector<float>& R, int seconds) {
    const int N = int(kFs) * seconds;
    L.assign(size_t(N), 0.f); R.assign(size_t(N), 0.f);
    std::mt19937 rng(7);
    std::normal_distribution<float> noise(0.f, 0.12f);
    const int kickPeriod = int(kFs * 0.25);
    for (int i = 0; i < N; ++i) {
        const double t = double(i) / kFs;
        const float low = float(0.45 * std::sin(2.0 * kPi * 90.0 * t));
        const float mid = float(0.10 * std::sin(2.0 * kPi * 1500.0 * t));
        const float hi  = float(0.12 * std::sin(2.0 * kPi * 9000.0 * t));
        const float n   = noise(rng);
        // damped 80 Hz kick burst at each beat -> strong onset + more bass
        const int ph = i % kickPeriod;
        const float kick = (ph < 600)
            ? float(4.5 * std::exp(-double(ph) / 150.0) * std::sin(2.0 * kPi * 80.0 * double(ph) / kFs))
            : 0.f;
        const float m = low + mid + kick;
        const float s = hi + n * 0.5f + kick * 0.25f;
        L[size_t(i)] = m + s;
        R[size_t(i)] = m - s;
    }
}

// Correlated (nearly mono) signal.
static void genMono(std::vector<float>& L, std::vector<float>& R, int seconds) {
    const int N = int(kFs) * seconds;
    L.assign(size_t(N), 0.f); R.assign(size_t(N), 0.f);
    for (int i = 0; i < N; ++i) {
        const double t = double(i) / kFs;
        const float x = float(0.3 * std::sin(2.0 * kPi * 110.0 * t) + 0.15 * std::sin(2.0 * kPi * 2000.0 * t));
        L[size_t(i)] = x;
        R[size_t(i)] = x + 0.002f * x; // almost identical channels
    }
}

int main() {
    int fails = 0;
    auto check = [&](const char* name, bool ok, const char* detail) {
        std::printf("[%s] %-50s %s\n", ok ? "PASS" : "FAIL", name, detail);
        if (!ok) ++fails;
    };

    // ---- A1: features are sane and deterministic ----
    std::vector<float> L, R;
    genClub(L, R, 4);
    const Features f1 = FeatureExtractor::extract(L.data(), R.data(), int(L.size()), kFs);
    const Features f2 = FeatureExtractor::extract(L.data(), R.data(), int(L.size()), kFs);
    {
        bool det = f1.frames == f2.frames && f1.globalCorr == f2.globalCorr &&
                   f1.msRatioDb == f2.msRatioDb && f1.transientDensity == f2.transientDensity &&
                   f1.bassShare == f2.bassShare && f1.pM == f2.pM && f1.pS == f2.pS;
        char buf[128];
        std::snprintf(buf, sizeof(buf), "frames=%d corr=%.2f ms=%.1f dB onsets/s=%.1f bass=%.2f",
                      f1.frames, double(f1.globalCorr), double(f1.msRatioDb),
                      double(f1.transientDensity), double(f1.bassShare));
        check("A1 club features: deterministic & plausible",
              det && f1.frames > 60 && f1.bassShare > 0.2f && f1.msRatioDb > -20.f &&
              f1.msRatioDb < 0.f && f1.transientDensity > 1.f &&
              f1.globalCorr > -1.f && f1.globalCorr < 1.f, buf);
    }

    // ---- A2: auto profile selects Club for the club signal ----
    const Suggestion s1 = suggest(f1, ProfileChoice::Auto);
    const Suggestion s2 = suggest(f1, ProfileChoice::Auto);
    {
        bool ok = s1.profile == Profile::Club && s1.profileLabel == kProfiles[0].label;
        ok = ok && s1.freqs[0] == s2.freqs[0] && s1.freqs[3] == s2.freqs[3] &&
             s1.widths == s2.widths && s1.plOn == s2.plOn;
        // freqs ascending and inside the profile ranges
        for (int i = 0; i < kNumXovers; ++i)
            ok = ok && s1.freqs[size_t(i)] >= kProfiles[0].rangeLo[size_t(i)] - 1e-3f &&
                       s1.freqs[size_t(i)] <= kProfiles[0].rangeHi[size_t(i)] + 1e-3f;
        for (int i = 1; i < kNumXovers; ++i) ok = ok && s1.freqs[size_t(i)] > s1.freqs[size_t(i) - 1];
        // widths valid & multiples of 5; low band narrow or capped at 40
        for (int i = 0; i < kNumBands; ++i) {
            ok = ok && s1.widths[size_t(i)] >= 0.f && s1.widths[size_t(i)] <= 200.f;
            ok = ok && std::fabs(std::fmod(s1.widths[size_t(i)], 5.f)) < 1e-3f;
        }
        ok = ok && s1.widths[0] <= 40.f;
        char buf[160];
        std::snprintf(buf, sizeof(buf), "profile=%s freqs=%.0f/%.0f/%.0f/%.0f widths=%.0f/%.0f/%.0f/%.0f/%.0f",
                      s1.profileLabel, double(s1.freqs[0]), double(s1.freqs[1]),
                      double(s1.freqs[2]), double(s1.freqs[3]),
                      double(s1.widths[0]), double(s1.widths[1]), double(s1.widths[2]),
                      double(s1.widths[3]), double(s1.widths[4]));
        check("A2 auto -> Club, valid freqs/widths, deterministic", ok, buf);
    }

    // ---- A3: explicit profile + mono signal -> Organic-like, no negative warnings ----
    {
        std::vector<float> mL, mR;
        genMono(mL, mR, 3);
        const Features fm = FeatureExtractor::extract(mL.data(), mR.data(), int(mL.size()), kFs);
        const Suggestion so = suggest(fm, ProfileChoice::Organic);
        const Suggestion sa = suggest(fm, ProfileChoice::Auto);
        bool ok = so.profile == Profile::Organic && so.profileLabel == kProfiles[2].label;
        ok = ok && fm.globalCorr > 0.99f && fm.msRatioDb < -20.f;
        ok = ok && sa.profile == Profile::Organic; // low onsets + side << mid
        ok = ok && (so.warningsMask & kWarnNegativeGlobal) == 0;
        // mono: high correlation -> full suggested widths (corr factor 1)
        ok = ok && std::fabs(so.widths[2] - kProfiles[2].widths[2]) < 1e-3f;
        char buf[160];
        std::snprintf(buf, sizeof(buf), "corr=%.3f ms=%.1f dB auto=%s warn=0x%x",
                      double(fm.globalCorr), double(fm.msRatioDb), sa.profileLabel,
                      unsigned(so.warningsMask));
        check("A3 mono: Organic profile, high corr, no phase warning", ok, buf);
    }

    // ---- A4: negative correlation raises warnings ----
    {
        const int N = int(kFs) * 2;
        std::vector<float> nL(static_cast<size_t>(N)), nR(static_cast<size_t>(N));
        std::mt19937 rng(11);
        std::normal_distribution<float> noise(0.f, 0.2f);
        for (int i = 0; i < N; ++i) {
            const float x = noise(rng);
            nL[size_t(i)] = x;
            nR[size_t(i)] = -x; // perfect anti-phase
        }
        const Features fn = FeatureExtractor::extract(nL.data(), nR.data(), N, kFs);
        const Suggestion sn = suggest(fn, ProfileChoice::Pop);
        bool ok = (sn.warningsMask & kWarnNegativeGlobal) != 0 && fn.globalCorr < -0.9f;
        char buf[128];
        std::snprintf(buf, sizeof(buf), "corr=%.2f mask=0x%x text=\"%s\"",
                      double(fn.globalCorr), unsigned(sn.warningsMask), warningText(sn.warningsMask));
        check("A4 anti-phase: negative correlation warning", ok, buf);
    }

    // ---- A5: too-short input -> fallback defaults ----
    {
        std::vector<float> shortL(500, 0.1f), shortR(500, 0.1f);
        const Features fs2 = FeatureExtractor::extract(shortL.data(), shortR.data(), 500, kFs);
        const Suggestion ss = suggest(fs2, ProfileChoice::Pop);
        bool ok = fs2.frames == 0 && ss.freqs == kProfiles[1].defaults &&
                  ss.profile == Profile::Pop && ss.widths[0] >= 0.f;
        char buf[96];
        std::snprintf(buf, sizeof(buf), "frames=%d freqs=%.0f/%.0f/%.0f/%.0f",
                      fs2.frames, double(ss.freqs[0]), double(ss.freqs[1]),
                      double(ss.freqs[2]), double(ss.freqs[3]));
        check("A5 short buffer -> profile defaults", ok, buf);
    }

    // ---- A6: applySuggestion: amount 0/50/100 + locks ----
    {
        CurrentParams cur{};
        cur.freqs  = { 120.f, 600.f, 2500.f, 7500.f };
        cur.widths = { 30.f, 60.f, 100.f, 100.f, 100.f };
        cur.depths = { 0.f, 0.f, 0.f, 0.f, 0.f };
        cur.plOn   = { false, false, false, false, false };
        cur.lock   = { false, false, false, false, false };

        // amount 0 -> unchanged
        const CurrentParams z = applySuggestion(cur, s1, 0.f);
        bool ok = z.freqs == cur.freqs && z.widths == cur.widths && z.depths == cur.depths;

        // amount 100 -> exactly the suggestion
        const CurrentParams full = applySuggestion(cur, s1, 100.f);
        for (int i = 0; i < kNumXovers; ++i) ok = ok && std::fabs(full.freqs[size_t(i)] - s1.freqs[size_t(i)]) < 1e-2f;
        for (int i = 0; i < kNumBands; ++i) {
            ok = ok && std::fabs(full.widths[size_t(i)] - s1.widths[size_t(i)]) < 1e-3f;
            ok = ok && std::fabs(full.depths[size_t(i)] - s1.depths[size_t(i)]) < 1e-3f;
            if (s1.plOn[size_t(i)]) ok = ok && full.plOn[size_t(i)];
        }

        // amount 50 -> midpoint interpolation (width rounded)
        const CurrentParams half = applySuggestion(cur, s1, 50.f);
        const float expW = std::round((cur.widths[2] + s1.widths[2]) * 0.5f);
        ok = ok && std::fabs(half.widths[2] - expW) < 1e-3f;
        const float expF = cur.freqs[1] * std::pow(s1.freqs[1] / cur.freqs[1], 0.5f);
        ok = ok && std::fabs(half.freqs[1] - expF) < 0.5f;

        // locks: band 2 locked -> width + depth kept; freqs 1 and 2 (edges of band 2) kept
        CurrentParams lk = cur;
        lk.lock[2] = true;
        const CurrentParams locked = applySuggestion(lk, s1, 100.f);
        ok = ok && locked.widths[2] == cur.widths[2] && locked.depths[2] == cur.depths[2] && !locked.plOn[2];
        ok = ok && locked.freqs[1] == cur.freqs[1] && locked.freqs[2] == cur.freqs[2];
        ok = ok && std::fabs(locked.freqs[0] - s1.freqs[0]) < 1e-2f &&
                   std::fabs(locked.freqs[3] - s1.freqs[3]) < 1e-2f;
        ok = ok && std::fabs(locked.widths[0] - s1.widths[0]) < 1e-3f;

        // sanitize: ascending freqs preserved for every amount and input
        for (int i = 1; i < kNumXovers; ++i) ok = ok && locked.freqs[size_t(i)] > locked.freqs[size_t(i) - 1];
        char buf[128];
        std::snprintf(buf, sizeof(buf), "midW=%.0f midF1=%.0f lockedW2=%.0f",
                      double(half.widths[2]), double(half.freqs[1]), double(locked.widths[2]));
        check("A6 apply: amount 0/50/100 + lock semantics", ok, buf);
    }

    std::printf("\n%s (%d failures)\n", fails == 0 ? "ALL AI TESTS PASSED" : "AI TESTS FAILED", fails);
    return fails == 0 ? 0 : 1;
}
