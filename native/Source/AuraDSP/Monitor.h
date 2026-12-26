#pragma once
#include <cmath>
#include "DspTypes.h"

namespace aura::dsp {

enum class Monitor : int { Stereo = 0, Mono, Mid, Side, Left, Right, Air };

// Air = Side high-passed above 8 kHz (reverb / room check).
// Left / Right hard-pan the chosen channel (the other channel is silent).
struct MonitorMatrix {
    Monitor mode = Monitor::Stereo;

    void prepare(double fs) {
        a_ = float(1.0 - std::exp(-2.0 * kPi * 8000.0 / fs));
    }
    void reset() noexcept { lp_ = 0.f; }

    void process(float* l, float* r, int n) noexcept {
        switch (mode) {
            case Monitor::Stereo: return;
            case Monitor::Mono:
            case Monitor::Mid:
                for (int i = 0; i < n; ++i) { const float m = 0.5f*(l[i]+r[i]); l[i]=r[i]=m; }
                return;
            case Monitor::Side:
                for (int i = 0; i < n; ++i) { const float s = 0.5f*(l[i]-r[i]); l[i]=r[i]=s; }
                return;
            case Monitor::Left:
                for (int i = 0; i < n; ++i) r[i] = 0.f;
                return;
            case Monitor::Right:
                for (int i = 0; i < n; ++i) l[i] = 0.f;
                return;
            case Monitor::Air:
                for (int i = 0; i < n; ++i) {
                    const float s = 0.5f * (l[i] - r[i]);
                    lp_ += a_ * (s - lp_);
                    const float hp = s - lp_;
                    l[i] = r[i] = hp;
                }
                return;
        }
    }
private:
    float a_ = 0.5f, lp_ = 0.f;
};

} // namespace aura::dsp
