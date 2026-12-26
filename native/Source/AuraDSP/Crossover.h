#pragma once
#include <array>
#include <vector>
#include <cmath>
#include <algorithm>
#include "DspTypes.h"
#include "SmoothedParam.h"
#include "DelayLine.h"

namespace aura::dsp {

// ---------------------------------------------------------------- Biquad (TDF-II)
struct Biquad {
    struct Coefs { float b0, b1, b2, a1, a2; };
    Coefs c{1.f, 0.f, 0.f, 0.f, 0.f};
    float z1 = 0.f, z2 = 0.f;

    inline float tick(float x) noexcept {
        const float y = c.b0 * x + z1;
        z1 = c.b1 * x - c.a1 * y + z2;
        z2 = c.b2 * x - c.a2 * y;
        return y;
    }
    void reset() noexcept { z1 = z2 = 0.f; }
};

// 2nd-order Butterworth LP (Q = 1/sqrt(2)), RBJ. Coefficients only — state is kept.
inline Biquad::Coefs butterLp2Coefs(double fs, double freq) noexcept {
    const double w     = 2.0 * kPi * freq / fs;
    const double cw    = std::cos(w), sw = std::sin(w);
    const double alpha = sw * 0.7071067811865476; // s / (2Q)
    const double a0    = 1.0 + alpha;
    return { float((1.0 - cw) * 0.5 / a0), float((1.0 - cw) / a0),
             float((1.0 - cw) * 0.5 / a0),
             float(-2.0 * cw / a0),       float((1.0 - alpha) / a0) };
}

// LR4-LP = 2 x cascaded Butterworth-2 -> 24 dB/oct, zero latency.
struct Lr4Lp {
    Biquad s1, s2;
    void set(double fs, double f) noexcept {
        const auto c = butterLp2Coefs(fs, f);
        s1.c = c; s2.c = c; // state (z1,z2) stays -> no click on frequency drag
    }
    void reset() noexcept { s1.reset(); s2.reset(); }
    inline float tick(float x) noexcept { return s2.tick(s1.tick(x)); }
};

// ---------------------------------------------------- Linear-phase FIR LP
// Windowed sinc (Blackman), symmetric -> latency (taps-1)/2.
struct FirLp {
    std::vector<float> h, st;
    int pos = 0;

    int latency() const noexcept { return (int(h.size()) - 1) / 2; }

    void design(double fs, double fc, int taps) {
        h.assign(size_t(taps), 0.f);
        st.assign(size_t(taps), 0.f);
        pos = 0;
        const double r = fc / fs;
        const int    M = taps - 1;
        double sum = 0.0;
        for (int n = 0; n < taps; ++n) {
            const double x = double(n) - M / 2.0;
            const double sinc = (std::fabs(x) < 1e-12)
                ? 2.0 * r
                : std::sin(2.0 * kPi * r * x) / (kPi * x);
            // Standard Blackman window: 1.0 at the centre, 0 at both ends.
            // (The window must peak at the centre of the sinc, so the minus sign
            //  on the first cosine term is essential — a plus sign inverts it.)
            const double w = 0.42
                           - 0.50 * std::cos(2.0 * kPi * n / M)
                           + 0.08 * std::cos(4.0 * kPi * n / M);
            h[size_t(n)] = float(sinc * w);
            sum += h[size_t(n)];
        }
        for (auto& v : h) v = float(v / sum); // DC gain = 1
    }
    void reset() noexcept { std::fill(st.begin(), st.end(), 0.f); pos = 0; }

    inline float tick(float x) noexcept {
        st[size_t(pos)] = x;
        float y = 0.f;
        int idx = pos;
        const int N = int(h.size());
        for (int k = 0; k < N; ++k) {
            y += h[size_t(k)] * st[size_t(idx)];
            if (--idx < 0) idx = N - 1;
        }
        if (--pos < 0) pos = N - 1;
        return y;
    }
};

enum class CrossoverType : int { LR4 = 0, LinearFIR = 1 };

// ------------------------------------------------------------- Topology
// Band Deletion: a deleted band merges into its LOWER neighbour (Low merges right).
// The sum of the active bands is always == xd (no hole in the spectrum).
struct Topology {
    std::array<float, kMaxXovers> freqs{};        // active boundaries, ascending
    int numBands = kMaxBands;                     // 1..5
    std::array<int8_t, kMaxBands> logicalToSlot{}; // -1 = deleted
    std::array<int8_t, kMaxBands> slotOwner{};     // slot -> owner of the settings
};

inline Topology computeTopology(const std::array<float, kMaxXovers>& f,
                                const std::array<bool,  kMaxBands>& enabled) noexcept {
    Topology t{};

    // 1) Owner resolution
    std::array<int8_t, kMaxBands> owner{};
    int last = -1;
    for (int i = 0; i < kMaxBands; ++i) {
        if (enabled[i]) { owner[i] = int8_t(i); last = i; }
        else              owner[i] = int8_t(last); // -1 = waits for merge to the right
    }
    int first = -1;
    for (int i = 0; i < kMaxBands; ++i)
        if (enabled[i]) { first = i; break; }

    if (first < 0) { // defensive: all deleted -> force all on
        t.freqs = f; t.numBands = kMaxBands;
        for (int i = 0; i < kMaxBands; ++i) {
            t.logicalToSlot[i] = int8_t(i);
            t.slotOwner[i]     = int8_t(i);
        }
        return t;
    }
    for (int i = 0; i < first; ++i) owner[i] = int8_t(first);

    // 2) Slots + boundary frequencies: slot upper edge = top member's upper edge.
    //    The last slot has no upper boundary (it runs to Nyquist).
    int enabledCount = 0;
    for (int i = 0; i < kMaxBands; ++i) enabledCount += enabled[i] ? 1 : 0;

    int slot = 0, nf = 0;
    t.freqs.fill(0.f);
    t.logicalToSlot.fill(-1);
    t.slotOwner.fill(-1);
    for (int i = 0; i < kMaxBands; ++i) {
        if (!enabled[i]) { t.logicalToSlot[i] = -1; continue; }
        int top = i;
        for (int j = i + 1; j < kMaxBands; ++j)
            if (owner[j] == i) top = j;
        t.logicalToSlot[i] = int8_t(slot);
        t.slotOwner[slot]  = int8_t(i);
        // Write the upper edge only for slots that still have a band above them.
        if (slot < enabledCount - 1 && top < kMaxXovers) t.freqs[size_t(nf++)] = f[size_t(top)];
        ++slot;
    }
    t.numBands = slot;
    return t;
}

// ------------------------------------------------------------- CrossoverBank
// LP stack + subtraction:
//   band[0]   = LP1
//   band[k]   = LP(k+1) - LP(k)
//   band[n-1] = xd - LP(n-1)      (xd = latency-delayed input)
// => sum == xd always. Deletion = the boundary disappears from the stack.
class CrossoverBank {
public:
    static constexpr int kFadeLen = 256; // topology change fade-in (samples)

    void prepare(double fs, int /*maxBlock*/) {
        fs_ = fs;
        for (auto& sm : freqSm_) sm.prepare(fs, 30.0);
        for (int c = 0; c < 2; ++c) dryRef_[c].prepare(firTaps_ + 8);
        dirty_ = true;
    }
    void setType(CrossoverType t) noexcept {
        if (t != type_) { type_ = t; dirty_ = true; }
    }
    CrossoverType type() const noexcept { return type_; }

    // Call once per block; cheap when nothing changed.
    void setTopology(const Topology& t) noexcept {
        if (t.numBands != topo_.numBands) { topo_ = t; dirty_ = true; return; }
        bool same = true;
        for (int k = 0; k < t.numBands - 1; ++k)
            if (std::abs(t.freqs[size_t(k)] - topo_.freqs[size_t(k)]) > 0.01f) same = false;
        if (same) return;

        if (type_ == CrossoverType::LR4) {
            // Frequency drag: smoothed through the coefficients, no rebuild
            for (int k = 0; k < t.numBands - 1; ++k) freqSm_[k].set(t.freqs[size_t(k)]);
            topo_ = t;
            for (int k = 0; k < t.numBands - 1; ++k)
                freqSm_[k].set(t.freqs[size_t(k)]);
        } else {
            // FIR: recomputes the coefficients (in production: background thread
            // + atomic swap + dual-bank crossfade; see README "known limits")
            topo_ = t; dirty_ = true;
        }
    }
    const Topology& topology() const noexcept { return topo_; }

    int latencySamples() const noexcept {
        return type_ == CrossoverType::LinearFIR ? (firTaps_ - 1) / 2 : 0;
    }

    // outL/outR: kMaxBands pointers; slots [0, numBands) are written.
    void process(const float* inL, const float* inR, int n,
                 float* const* outL, float* const* outR) noexcept {
        if (dirty_) rebuild_();
        const int nb = topo_.numBands;
        if (nb < 1) return;
        const int nf = nb - 1;
        std::array<float, kMaxXovers> lpL{}, lpR{};

        for (int i = 0; i < n; ++i) {
            // Coefficient refresh every 32 samples (zipper control, LR4 only)
            if ((i & 31) == 0 && type_ == CrossoverType::LR4) {
                for (int k = 0; k < nf; ++k) {
                    double v = freqSm_[k].current();
                    for (int s = 0; s < 32; ++s) v = freqSm_[k].next();
                    curFreqs_[size_t(k)] = float(v);
                    lr4_[0][k].set(fs_, v);
                    lr4_[1][k].set(fs_, v);
                }
            }
            const float xL = inL[i], xR = inR[i];
            float xdL, xdR;

            if (type_ == CrossoverType::LR4) {
                for (int k = 0; k < nf; ++k) {
                    lpL[size_t(k)] = lr4_[0][k].tick(xL);
                    lpR[size_t(k)] = lr4_[1][k].tick(xR);
                }
                xdL = xL; xdR = xR; // zero latency
            } else {
                for (int k = 0; k < nf; ++k) {
                    lpL[size_t(k)] = fir_[0][k].tick(xL);
                    lpR[size_t(k)] = fir_[1][k].tick(xR);
                }
                const float lat = float(fir_[0][0].latency());
                xdL = dryRef_[0].tick(xL, lat);
                xdR = dryRef_[1].tick(xR, lat);
            }

            // Bands by subtraction
            float prevL = 0.f, prevR = 0.f;
            for (int b = 0; b < nb; ++b) {
                const float loL = (b == nb - 1) ? xdL : lpL[size_t(b)];
                const float loR = (b == nb - 1) ? xdR : lpR[size_t(b)];
                outL[b][i] = loL - prevL;
                outR[b][i] = loR - prevR;
                prevL = loL; prevR = loR;
            }

            if (fade_ > 0) { // soft fade over structural changes
                const float g = 1.f - float(fade_) / float(kFadeLen);
                for (int b = 0; b < nb; ++b) { outL[b][i] *= g; outR[b][i] *= g; }
                --fade_;
            }
        }
    }

private:
    void rebuild_() noexcept {
        const int nf = topo_.numBands - 1;
        for (int k = 0; k < nf; ++k) {
            const double f = topo_.freqs[size_t(k)];
            freqSm_[k].snap(f);
            curFreqs_[size_t(k)] = float(f);
            lr4_[0][k].set(fs_, f); lr4_[0][k].reset();
            lr4_[1][k].set(fs_, f); lr4_[1][k].reset();
            fir_[0][k].design(fs_, f, firTaps_); fir_[0][k].reset();
            fir_[1][k].design(fs_, f, firTaps_); fir_[1][k].reset();
        }
        dryRef_[0].reset(); dryRef_[1].reset();
        fade_  = kFadeLen;
        dirty_ = false;
    }

    double fs_ = 44100.0;
    CrossoverType type_ = CrossoverType::LR4;
    Topology topo_{};
    bool dirty_ = true;
    int firTaps_ = 1025; // ~10.7 ms @ 48 kHz, enough down to ~90 Hz

    Lr4Lp    lr4_[2][kMaxXovers];
    FirLp    fir_[2][kMaxXovers];
    DelayLine dryRef_[2]; // FIR-mode xd
    Smoothed freqSm_[kMaxXovers];
    std::array<float, kMaxXovers> curFreqs_{};
    int fade_ = 0;
};

} // namespace aura::dsp
