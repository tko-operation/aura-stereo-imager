// AURA Paint: measured width timeline (10 points/s per AURA band).
#pragma once
#include <vector>
#include <array>
#include <cmath>
#include <algorithm>
#include "AiTypes.h"
#include "Fft.h"
#include "Profiles.h"

namespace aura::ai {

struct WidthLane {
    std::vector<float> times;                              // seconds, 10 points/s
    std::vector<std::array<float, kNumBands>> width;       // 0..2
    bool valid = false;
};

// Measured width curve: 8k FFT, 100 ms hop, per AURA band the closed-form
// width suggestion (same formula as SuggestEngine, per frame).
inline WidthLane extractWidthLane(const float* L, const float* R, size_t n, double fs,
                                  const std::array<float, kNumXovers>& freqs,
                                  const Profile& p)
{
    WidthLane lane{};
    const size_t N = 8192, hop = size_t(fs * 0.1);
    if (n < N || !L || !R) return lane;
    Fft fft(13);
    std::vector<float> w(N), rl(N), il(N, 0.f), rr(N), ir(N, 0.f);
    for (size_t i = 0; i < N; ++i)
        w[i] = float(0.5 - 0.5 * std::cos(2.0 * kPi * double(i) / double(N)));

    // AURA band -> bin edges (ascending freqs, clamped)
    const double binHz = fs / double(N);
    std::array<int, kNumBands + 1> b0{};
    int prev = 1;
    for (int b = 0; b < kNumXovers; ++b) {
        const int e = std::clamp(int(double(freqs[size_t(b)]) / binHz), prev, int(N / 2) - 1);
        b0[size_t(b + 1)] = e;
        prev = e + 1;
    }
    b0[kNumBands] = int(N / 2);

    const size_t frames = (n - N) / hop + 1;
    lane.times.reserve(frames);
    lane.width.reserve(frames);

    for (size_t fr = 0; fr < frames; ++fr) {
        const size_t off = fr * hop;
        for (size_t i = 0; i < N; ++i) {
            rl[i] = L[off + i] * w[i];  il[i] = 0.f;
            rr[i] = R[off + i] * w[i];  ir[i] = 0.f;
        }
        fft.forward(rl.data(), il.data());
        fft.forward(rr.data(), ir.data());

        std::array<float, kNumBands> gains{};
        for (int b = 0; b < kNumBands; ++b) {
            double mP = 0.0, sP = 0.0;
            for (int k = b0[size_t(b)]; k < b0[size_t(b + 1)]; ++k) {
                const double lr = rl[size_t(k)], li = il[size_t(k)];
                const double rrr = rr[size_t(k)], ri = ir[size_t(k)];
                const double mr = 0.5 * (lr + rrr), mi = 0.5 * (li + ri);
                const double sr = 0.5 * (lr - rrr), si = 0.5 * (li - ri);
                mP += mr * mr + mi * mi;
                sP += sr * sr + si * si;
            }
            const float center = std::sqrt(
                float(std::max(b0[size_t(b)], 1)) * float(b0[size_t(b + 1)]) * float(binHz * binHz));
            if (center < float(p.monoBelowHz)) { gains[size_t(b)] = 0.f; continue; }
            const float m = float(mP), s = float(sP);
            if (s < 1e-6f * m) { gains[size_t(b)] = 1.f; continue; } // mono -> untouched
            const float tgt = std::min(profileTargetAt(p, center), 0.95f);
            const float g = std::sqrt(tgt / (1.f - tgt) * m / (s + 1e-12f));
            gains[size_t(b)] = std::clamp(g, 0.f, 2.f);
        }
        lane.times.push_back(float(double(off) / fs));
        lane.width.push_back(gains);
    }

    // 3-frame moving average (removes frame jitter)
    std::vector<std::array<float, kNumBands>> sm = lane.width;
    for (size_t i = 1; i + 1 < lane.width.size(); ++i)
        for (int b = 0; b < kNumBands; ++b)
            lane.width[i][size_t(b)] = (sm[i - 1][size_t(b)]
                                      + sm[i][size_t(b)]
                                      + sm[i + 1][size_t(b)]) / 3.f;
    lane.valid = !lane.width.empty();
    return lane;
}

} // namespace aura::ai
