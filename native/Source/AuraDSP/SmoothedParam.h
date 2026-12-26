#pragma once
#include <cmath>

namespace aura::dsp {

// One-pole parameter smoothing. Safe on the audio thread (no allocation, no locks).
class Smoothed {
public:
    void prepare(double sampleRate, double timeMs) noexcept {
        fs_   = sampleRate;
        coef_ = 1.0 - std::exp(-1.0 / (sampleRate * timeMs * 0.001));
    }
    void set(double v)          noexcept { target_ = v; }
    void snap(double v)         noexcept { target_ = v; current_ = v; }
    void snapToTarget()         noexcept { current_ = target_; }
    double next()               noexcept { current_ += coef_ * (target_ - current_); return current_; }
    double current()      const noexcept { return current_; }
    double target()       const noexcept { return target_; }
    bool   isSettled(double eps = 1e-6) const noexcept {
        return std::abs(target_ - current_) < eps;
    }
private:
    double fs_ = 44100.0, coef_ = 0.01, current_ = 0.0, target_ = 0.0;
};

} // namespace aura::dsp
