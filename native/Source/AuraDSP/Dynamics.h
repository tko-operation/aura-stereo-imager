#pragma once
#include <cmath>
#include <algorithm>

namespace aura::dsp {

struct RmsDetector {
    float c_ = 0.01f, acc_ = 0.f;
    void setTime(double fs, double ms) noexcept {
        c_ = float(1.0 - std::exp(-1.0 / (fs * ms * 0.001)));
    }
    void reset() noexcept { acc_ = 0.f; }
    inline float tick(float x) noexcept {
        acc_ += c_ * (x * x - acc_);
        return std::sqrt(std::max(acc_, 0.f));
    }
};

// Dynamic Width: the band narrows when its level (or ExtSC) falls below the threshold.
// Returns a width multiplier [1-range, 1]. range=0 -> always 1.
class DynamicWidth {
public:
    void prepare(double fs) {
        det_.setTime(fs, 30.0);
        smooth_ = float(1.0 - std::exp(-1.0 / (fs * 0.010))); // 10 ms gain ramp
        mul_ = 1.f;
    }
    void setThresholdDb(float db) noexcept { thrDb_ = db; }
    void setRange(float r)         noexcept { range_ = r; } // 0..1
    float range() const            noexcept { return range_; }
    void  reset()                  noexcept { det_.reset(); mul_ = 1.f; }

    // sc < 0 -> use the band's own mid; sc >= 0 -> external sidechain envelope
    inline float tick(float mid, float sc) noexcept {
        if (range_ < 1e-4f) { mul_ += smooth_ * (1.f - mul_); return mul_; }
        const float src = (sc >= 0.f) ? sc : mid;
        const float rms = det_.tick(src);
        const float db  = 20.f * std::log10(rms + 1e-9f);
        float target = 1.f;
        if (db < thrDb_) {
            const float duck = std::min((thrDb_ - db) / 24.f, 1.f); // 24 dB zone
            target = 1.f - range_ * duck;
        }
        mul_ += smooth_ * (target - mul_);
        return mul_;
    }
private:
    RmsDetector det_;
    float thrDb_ = -24.f, range_ = 0.f, mul_ = 1.f, smooth_ = 0.002f;
};

// Phase Limiter: keeps the Side/Mid ratio in check.
// Works in the Side domain -> the mono sum (L+R) is untouched.
// FAST ~5 ms (transients), SLOW ~60 ms (RMS tracking). Floor -12 dB (0.25).
class PhaseLimiter {
public:
    void prepare(double fs) { setSpeed(fs, false); }
    void setOn(bool on)          noexcept { on_ = on; }
    void setSpeed(double fs, bool fast) noexcept {
        fast_ = fast;
        const double ms = fast ? 5.0 : 60.0;
        rm_.setTime(fs, ms);
        rs_.setTime(fs, ms);
        atk_ = float(1.0 - std::exp(-1.0 / (fs * (fast ? 0.002 : 0.020))));
        rel_ = float(1.0 - std::exp(-1.0 / (fs * (fast ? 0.050 : 0.300))));
    }
    bool isFast() const noexcept { return fast_; }
    float gain()  const noexcept { return gain_; }
    void reset()       noexcept { rm_.reset(); rs_.reset(); gain_ = 1.f; }

    inline float tick(float m, float s) noexcept {
        if (!on_) { gain_ += rel_ * (1.f - gain_); return gain_; }
        const float mR = rm_.tick(m), sR = rs_.tick(s);
        const float ratio = sR / (mR + 1e-9f);
        float target = 1.f;
        if (ratio > thr_) target = std::max(thr_ / ratio, 0.25f); // soft knee
        const float c = (target < gain_) ? atk_ : rel_;
        gain_ += c * (target - gain_);
        return gain_;
    }
private:
    RmsDetector rm_, rs_;
    bool  on_ = false, fast_ = false;
    float thr_ = 1.5f, gain_ = 1.f, atk_ = 0.01f, rel_ = 0.0005f;
};

} // namespace aura::dsp
