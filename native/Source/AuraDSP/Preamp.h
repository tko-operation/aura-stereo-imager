#pragma once
#include <cmath>

namespace aura::dsp {

// Clean / Warm / Drive. The only non-linear stage -> the only real reason for oversampling.
// Warm: light tanh + even-harmonic asymmetry. Drive: harder + high-frequency rounding.
struct Preamp {
    enum Mode { Clean = 0, Warm = 1, Drive = 2 };

    void process(float* l, float* r, int n, int mode) noexcept {
        if (mode == Clean) return;
        const float drive = (mode == Warm) ? 1.8f : 4.5f;
        const float norm  = std::tanh(drive);
        const float asym  = (mode == Warm) ? 0.10f : 0.05f;
        const bool  soft  = (mode == Drive);
        float* ch[2] = { l, r };
        for (int c = 0; c < 2; ++c) {
            for (int i = 0; i < n; ++i) {
                const float x = ch[c][i] * drive;
                const float t = std::tanh(x);
                float y = (t + asym * t * std::fabs(t)) / norm; // bounded asymmetry
                if (soft) {
                    lp_[c] += 0.12f * (y - lp_[c]);             // one-pole LP
                    y = 0.65f * y + 0.35f * lp_[c];             // harmonic smoothing
                }
                ch[c][i] = y;
            }
        }
    }
    void reset() noexcept { lp_[0] = lp_[1] = 0.f; }
private:
    float lp_[2] = { 0.f, 0.f };
};

} // namespace aura::dsp
