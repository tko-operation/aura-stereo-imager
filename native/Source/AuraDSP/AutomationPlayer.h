#pragma once
#include <array>
#include <algorithm>
#include "DspTypes.h"

namespace aura::dsp {

// Plays a WidthLane sample-accurately. Does not own the data (the plugin manages it).
// Layout: point-major [point][band]. The curve can be edited live in the UI.
class AutomationPlayer {
public:
    void setLane(const float* timesSec, const float* gainsPointMajor,
                 int numPoints) noexcept {
        t_ = timesSec; g_ = gainsPointMajor; count_ = numPoints;
    }
    void setEnabled(bool e) noexcept { en_ = e; }
    void setPosition(double sec) noexcept { pos_ = sec; }
    void advance(int n, double fs) noexcept { pos_ += double(n) / fs; }
    double position() const noexcept { return pos_; }

    // Once per block; the gain changes at < 10 Hz -> no zipper risk
    void gains(std::array<float, kMaxBands>& out) const noexcept {
        out.fill(1.f);
        if (!en_ || !t_ || !g_ || count_ < 2) return;
        const float p = float(pos_);
        if (p <= t_[0]) {
            for (int b = 0; b < kMaxBands; ++b) out[size_t(b)] = g_[size_t(b)];
            return;
        }
        if (p >= t_[size_t(count_ - 1)]) {
            for (int b = 0; b < kMaxBands; ++b)
                out[size_t(b)] = g_[size_t((count_ - 1) * kMaxBands + b)];
            return;
        }
        int lo = 0, hi = count_ - 1; // binary search
        while (hi - lo > 1) {
            const int mid = (lo + hi) / 2;
            if (t_[size_t(mid)] <= p) lo = mid; else hi = mid;
        }
        const float t0 = t_[size_t(lo)], t1 = t_[size_t(hi)];
        const float x = (p - t0) / std::max(t1 - t0, 1e-6f);
        for (int b = 0; b < kMaxBands; ++b) {
            const float g0 = g_[size_t(lo * kMaxBands + b)];
            const float g1 = g_[size_t(hi * kMaxBands + b)];
            out[size_t(b)] = std::clamp(g0 + x * (g1 - g0), 0.f, 2.f);
        }
    }
private:
    const float* t_ = nullptr;
    const float* g_ = nullptr;
    int count_ = 0;
    double pos_ = 0.0;
    bool en_ = false;
};

} // namespace aura::dsp
