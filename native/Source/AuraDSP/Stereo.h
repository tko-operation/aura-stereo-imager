#pragma once
#include "DspTypes.h"
#include "DelayLine.h"
#include "SmoothedParam.h"

namespace aura::dsp {

// First-order allpass: H(z) = (a + z^-1)/(1 + a*z^-1), DC gain 1.
struct Allpass1 {
    float a = 0.f, x1 = 0.f, y1 = 0.f;
    void setDelaySamples(float d) noexcept { a = (1.f - d) / (1.f + d); }
    void reset() noexcept { x1 = y1 = 0.f; }
    inline float tick(float x) noexcept {
        const float y = a * (x - y1) + x1;
        x1 = x; y1 = y;
        return y;
    }
};

// M-to-S + Spread (0..40 ms).
// The injection happens in the SIDE domain -> it cancels out of the mono sum (L+R).
// Mono-safe decorrelation without a comb-filter feel on the whole signal.
class M2SSpread {
public:
    void prepare(double fs) {
        fs_ = fs;
        midDl_.prepare(int(0.040 * fs) + 8);
        ap1_.setDelaySamples(0.0013f * float(fs)); // ~1.3 ms
        ap2_.setDelaySamples(0.0029f * float(fs)); // ~2.9 ms
        spreadMs_.prepare(fs, 30.0);
        amount_.prepare(fs, 30.0);
        spreadMs_.snap(0.0); amount_.snap(0.0);
    }
    Smoothed& spreadMs() noexcept { return spreadMs_; }
    Smoothed& amount()   noexcept { return amount_; }

    void process(float* l, float* r, int n) noexcept {
        const float amt = float(amount_.target());
        if (amt < 1e-4f) { // idle: keep the delay line warm
            for (int i = 0; i < n; ++i) midDl_.tick(0.5f * (l[i] + r[i]), 1.f);
            return;
        }
        for (int i = 0; i < n; ++i) {
            const float d  = float(spreadMs_.next()) * 0.001f * float(fs_);
            const float a  = float(amount_.next());
            const float m  = 0.5f * (l[i] + r[i]);
            const float s  = 0.5f * (l[i] - r[i]);
            const float md  = midDl_.tick(m, d);           // delayed mid
            const float inj = ap2_.tick(ap1_.tick(md - m)); // comb -> AP smoothing
            const float sn  = s + a * 0.5f * inj;
            l[i] = m + sn;
            r[i] = m - sn;
        }
    }
    void reset() noexcept { midDl_.reset(); ap1_.reset(); ap2_.reset(); }
private:
    double fs_ = 44100.0;
    DelayLine midDl_;
    Allpass1  ap1_, ap2_;
    Smoothed  spreadMs_, amount_;
};

// TruePhase (0..20 ms): accurate inter-channel delay alignment.
// v1: delays the R channel relative to L (bipolar +/- comes later).
class TruePhase {
public:
    void prepare(double fs) {
        fs_ = fs;
        dl_.prepare(int(0.020 * fs) + 8);
        ms_.prepare(fs, 20.0);
        ms_.snap(0.0);
    }
    Smoothed& ms() noexcept { return ms_; }
    void process(float* /*l*/, float* r, int n) noexcept {
        if (ms_.target() < 0.001) { // idle, keep the buffer warm
            for (int i = 0; i < n; ++i) dl_.tick(r[i], 0.f);
            return;
        }
        for (int i = 0; i < n; ++i) {
            const float d = float(ms_.next()) * 0.001f * float(fs_);
            r[i] = dl_.tick(r[i], d);
        }
    }
    void reset() noexcept { dl_.reset(); }
private:
    double fs_ = 44100.0;
    DelayLine dl_;
    Smoothed  ms_;
};

} // namespace aura::dsp
