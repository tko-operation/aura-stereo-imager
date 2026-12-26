#pragma once
#include "DspTypes.h"
#include "SmoothedParam.h"
#include "Stereo.h"
#include "Dynamics.h"
#include "Preamp.h"

namespace aura::dsp {

// Canonical per-band order (spec 6.4):
//   Preamp -> M2S/Spread -> TruePhase -> DynWidth -> M/S Width -> PhaseLimiter
// S/M/B handling lives in Processor (slot level, using the owner card's flags).
class BandChain {
public:
    // --- Parameters (host/UI writes targets, DSP smooths) ---
    Smoothed width;       // 0..2, 1 = neutral
    Smoothed dynThrDb;    // -60..0
    Smoothed dynRange;    // 0..1 (0 = off)

    bool plOn       = false;
    bool plFast     = false;
    int  preampMode = Preamp::Clean;
    bool solo   = false;
    bool mute   = false;
    bool bypass = false; // bit-exact passthrough (null-test requirement)

    void prepare(double fs, int /*maxBlock*/) {
        fs_ = fs;
        width.prepare(fs, 30.0);    width.snap(1.0);
        dynThrDb.prepare(fs, 30.0); dynThrDb.snap(-24.0);
        dynRange.prepare(fs, 30.0); dynRange.snap(0.0);
        m2s_.prepare(fs);
        tp_.prepare(fs);
        dyn_.prepare(fs);
        pl_.prepare(fs);
    }
    M2SSpread&    m2s()       noexcept { return m2s_; }
    TruePhase&    truePhase() noexcept { return tp_; }
    PhaseLimiter& limiter()   noexcept { return pl_; }

    void reset() noexcept {
        m2s_.reset(); tp_.reset(); pre_.reset(); dyn_.reset(); pl_.reset();
    }

    // sc: external sidechain envelope (nullable).
    void process(float* l, float* r, int n, const float* sc) noexcept {
        if (bypass) return;

        pre_.process(l, r, n, preampMode);          // 1) Preamp
        m2s_.process(l, r, n);                      // 2) M-to-S + Spread
        tp_.process(l, r, n);                       // 3) TruePhase

        pl_.setOn(plOn);
        const float dynR = float(dynRange.current());
        dyn_.setThresholdDb(float(dynThrDb.current()));
        dyn_.setRange(dynR);

        // 4) Dynamic Width -> 5) M/S Width -> 6) Phase Limiter
        for (int i = 0; i < n; ++i) {
            float m = 0.5f * (l[i] + r[i]);
            float s = 0.5f * (l[i] - r[i]);
            float g = float(width.next());
            g *= dyn_.tick(m, sc ? sc[i] : -1.f);   // dyn modulates the width
            s *= g;
            s *= pl_.tick(m, s);                    // limiter clamps after width
            l[i] = m + s;
            r[i] = m - s;
        }
    }
private:
    double fs_ = 44100.0;
    Preamp        pre_;
    M2SSpread     m2s_;
    TruePhase     tp_;
    DynamicWidth  dyn_;
    PhaseLimiter  pl_;
};

} // namespace aura::dsp
