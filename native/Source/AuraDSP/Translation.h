// Translation Check: listen-only playback models (phone, laptop, BT mono, club PA).
// Placed after the Monitor matrix and before the output gain; never printed to renders
// by the plugin itself (hosts render what the monitor chain emits).
#pragma once
#include <cmath>
#include <algorithm>
#include "DspTypes.h"
#include "Crossover.h"   // Biquad
#include "DelayLine.h"
#include "Dynamics.h"    // RmsDetector

namespace aura::dsp {

enum class TranslationMode : int { Off = 0, Phone, Laptop, BtMono, ClubPa };

// RBJ designers (Crossover.h only has the Butterworth LP)
inline Biquad::Coefs rbjHp2(double fs, double f, double q = 0.7071) noexcept {
    const double w = 2.0 * kPi * f / fs, cw = std::cos(w), sw = std::sin(w);
    const double al = sw / (2.0 * q), a0 = 1.0 + al;
    return { float((1.0 + cw) * 0.5 / a0), float(-(1.0 + cw) / a0),
             float((1.0 + cw) * 0.5 / a0), float(-2.0 * cw / a0), float((1.0 - al) / a0) };
}
inline Biquad::Coefs rbjLp2(double fs, double f, double q = 0.7071) noexcept {
    const double w = 2.0 * kPi * f / fs, cw = std::cos(w), sw = std::sin(w);
    const double al = sw / (2.0 * q), a0 = 1.0 + al;
    return { float((1.0 - cw) * 0.5 / a0), float((1.0 - cw) / a0),
             float((1.0 - cw) * 0.5 / a0), float(-2.0 * cw / a0), float((1.0 - al) / a0) };
}

class TranslationEngine {
public:
    void prepare(double fs, int /*maxBlock*/) {
        fs_ = fs;
        // Speaker models: 4th-order band limiting (HP x2 + LP x2)
        phF_.set(fs, 300.0, std::min(12000.0, 0.45 * fs)); // Phone
        ltF_[0].set(fs, 180.0, std::min(15000.0, 0.45 * fs)); // Laptop (one chain per channel)
        ltF_[1].set(fs, 180.0, std::min(15000.0, 0.45 * fs));
        btF_.set(fs,  90.0, std::min(15000.0, 0.45 * fs)); // BT
        paF_.set(fs,  45.0, std::min(16000.0, 0.45 * fs)); // Club

        const int ms = int(0.050 * fs) + 8; // all delays fit in 50 ms
        xtalk_[0].prepare(ms); xtalk_[1].prepare(ms);
        paDly_.prepare(ms);
        for (auto& c : paComb_) c.dl.prepare(ms);
        paAp_.dl.prepare(ms);
        btEnv_.setTime(fs, 5.0);
        designPaReverb(fs);
        fade_ = 0;
        reset();
    }

    void setMode(TranslationMode m) noexcept {
        if (m != mode_) { mode_ = m; reset(); fade_ = 64; }
    }
    TranslationMode mode() const noexcept { return mode_; }

    void reset() noexcept {
        phF_.reset(); ltF_[0].reset(); ltF_[1].reset(); btF_.reset(); paF_.reset();
        xtalk_[0].reset(); xtalk_[1].reset(); paDly_.reset();
        for (auto& c : paComb_) { c.dl.reset(); c.store = 0.f; }
        paAp_.dl.reset();
        btEnv_.reset(); btGain_ = 1.f;
    }

    // Listen-only: never printed to renders by the plugin itself.
    void process(float* l, float* r, int n) noexcept {
        switch (mode_) {
            case TranslationMode::Off: return;
            case TranslationMode::Phone: {
                const float comp = 1.f / std::tanh(1.5f); // small-signal gain -> 1
                for (int i = 0; i < n; ++i) {
                    float m = 0.5f * (l[i] + r[i]);
                    m = phF_.tick(m);
                    m = std::tanh(1.5f * m) * comp;
                    l[i] = r[i] = m * 0.9f;
                }
                break;
            }
            case TranslationMode::Laptop: {
                // Narrow stereo: speakers ~12 cm apart -> ~0.35 ms comb + 35 % bleed
                const float d = float(0.00035 * fs_);
                for (int i = 0; i < n; ++i) {
                    const float L = ltF_[0].tick(l[i]);
                    const float R = ltF_[1].tick(r[i]);
                    const float cL = xtalk_[0].tick(R, d);
                    const float cR = xtalk_[1].tick(L, d);
                    l[i] = L + 0.35f * cL;
                    r[i] = R + 0.35f * cR;
                }
                break;
            }
            case TranslationMode::BtMono: {
                for (int i = 0; i < n; ++i) {
                    float m = 0.5f * (l[i] + r[i]);
                    m = btF_.tick(m);
                    const float env = btEnv_.tick(m);
                    float g = 1.f;
                    if (env > 0.5f) g = 0.5f / (env + 1e-9f); // soft limiter
                    btGain_ += 0.002f * (g - btGain_);
                    l[i] = r[i] = m * btGain_ * 0.9f;
                }
                break;
            }
            case TranslationMode::ClubPa: {
                // Far field: mono + 7 ms comb (two sources at different distances)
                // + short room (3 combs + allpass), band limit 45-16k, dual mono
                const float tau = float(0.007 * fs_);
                for (int i = 0; i < n; ++i) {
                    float m = 0.5f * (l[i] + r[i]);
                    m = paF_.tick(m);
                    const float far = m + 0.35f * paDly_.tick(m, tau);
                    float wet = 0.f;
                    for (auto& c : paComb_) wet += c.tick(far);
                    wet = paAp_.tick(wet * 0.33f);
                    const float y = 0.75f * far + 0.35f * wet;
                    l[i] = r[i] = y * 0.85f;
                }
                break;
            }
        }
        if (fade_ > 0) { // soften the mode switch (ramp in over <= 64 samples)
            const int k = std::min(n, fade_);
            for (int i = 0; i < k; ++i) {
                const float g = float(64 - (fade_ - i)) / 64.f;
                l[i] *= g; r[i] *= g;
            }
            fade_ -= k;
        }
    }

    void designPaReverb(double fs) { // called from prepare()
        paComb_[0].design(fs, 29.7, 1.4);
        paComb_[1].design(fs, 37.1, 1.4);
        paComb_[2].design(fs, 41.3, 1.4);
        paAp_.len = float(0.005 * fs);
    }

private:
    struct BandFilter { // 4th-order band limit for one channel (HP x2 + LP x2)
        Biquad hp[2], lp[2];
        void set(double fs, double lo, double hi) {
            const auto h = rbjHp2(fs, lo), l = rbjLp2(fs, hi);
            hp[0].c = h; hp[1].c = h; lp[0].c = l; lp[1].c = l;
        }
        void reset() { hp[0].reset(); hp[1].reset(); lp[0].reset(); lp[1].reset(); }
        inline float tick(float x) noexcept {
            return lp[1].tick(lp[0].tick(hp[1].tick(hp[0].tick(x))));
        }
    };
    struct Comb {
        DelayLine dl; float fb = 0.f, damp = 0.25f, store = 0.f; float len = 0.03f;
        void design(double fs, double ms, double rt60) {
            len = float(0.001 * ms * fs);
            fb  = float(std::pow(10.0, -3.0 * (0.001 * ms) / rt60));
        }
        inline float tick(float x) noexcept {
            const float out = dl.read(len);
            store = out * (1.f - damp) + store * damp;
            dl.push(x + store * fb);
            return out;
        }
    };
    struct Apf {
        DelayLine dl; float len = 0.005f, g = 0.5f;
        inline float tick(float x) noexcept {
            const float b = dl.read(len);
            const float out = -x + b;
            dl.push(x + b * g);
            return out;
        }
    };

    double fs_ = 44100.0;
    TranslationMode mode_ = TranslationMode::Off;
    int fade_ = 0;

    BandFilter phF_, ltF_[2], btF_, paF_;
    DelayLine xtalk_[2], paDly_;
    Comb paComb_[3];
    Apf  paAp_;
    RmsDetector btEnv_;
    float btGain_ = 1.f;
};

} // namespace aura::dsp
