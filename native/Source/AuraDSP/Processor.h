#pragma once
#include <array>
#include <vector>
#include <algorithm>
#include "DspTypes.h"
#include "Crossover.h"
#include "BandChain.h"
#include "Monitor.h"
#include "DelayLine.h"
#include "Translation.h"

namespace aura::dsp {

// Input -> Crossover -> [BandChain x N] -> Sum -> DryDelay -> Dry/Wet/Delta
//        -> Monitor -> Output
// Delta and Dry/Wet always use the latency-compensated dry reference, so
// Delta == 0 exactly when processing is the identity (also in FIR mode).
//
// Real-time contract: no allocation, no locks, no I/O in process().
// All buffers are allocated in prepare().
class Processor {
public:
    void prepare(double fs, int maxBlock) {
        fs_ = fs; maxBlock_ = maxBlock;
        xover_.prepare(fs, maxBlock);
        storage_.assign(size_t(2 * kMaxBands * maxBlock), 0.f);
        dryL_.assign(size_t(maxBlock), 0.f);
        dryR_.assign(size_t(maxBlock), 0.f);
        for (int b = 0; b < kMaxBands; ++b) {
            bufL_[size_t(b)] = storage_.data() + size_t(2 * b)     * size_t(maxBlock);
            bufR_[size_t(b)] = storage_.data() + size_t(2 * b + 1) * size_t(maxBlock);
            bands_[size_t(b)].prepare(fs, maxBlock);
        }
        // Pre-allocate the dry reference delay for the max FIR latency -> no runtime alloc
        dryRef_[0].prepare(kMaxLatency + 8);
        dryRef_[1].prepare(kMaxLatency + 8);
        monitor_.prepare(fs);
        monitor_.reset();
        translation_.prepare(fs, maxBlock);
    }

    // --- Settings ---
    void setCrossoverType(CrossoverType t) { xover_.setType(t); }
    CrossoverType crossoverType() const    { return xover_.type(); }

    void setXoverFreq(int idx, float hz) {
        if (idx < 0 || idx >= kMaxXovers) return;
        const float lo = (idx > 0) ? freqHz_[size_t(idx-1)] + 1.f : 20.f;
        const float hi = (idx < kMaxXovers-1) ? freqHz_[size_t(idx+1)] - 1.f
                                              : float(0.45 * fs_);
        freqHz_[size_t(idx)] = std::clamp(hz, lo, std::max(lo, hi)); // keep ascending
    }
    float xoverFreq(int idx) const { return freqHz_[size_t(idx)]; }
    // Set all four crossovers at once (host automation friendly: sorted, then clamped).
    void setXoverFreqs(const std::array<float, kMaxXovers>& freqs) {
        std::array<float, kMaxXovers> a = freqs;
        std::sort(a.begin(), a.end());
        for (int i = 0; i < kMaxXovers; ++i) {
            const float lo = (i > 0) ? freqHz_[size_t(i)] + 1.f : 20.f;
            const float hi = float(0.45 * fs_);
            freqHz_[size_t(i)] = std::clamp(a[size_t(i)], lo, std::max(lo, hi));
        }
    }
    void setBandEnabled(int band, bool on) { enabled_[size_t(band)] = on; }
    bool bandEnabled(int band) const       { return enabled_[size_t(band)]; }
    BandChain& band(int i) { return bands_[size_t(i)]; }

    void setDryWet(float w)  { dryWet_ = std::clamp(w, 0.f, 1.f); }
    void setDelta(bool d)    { delta_ = d; }
    void setMonitor(Monitor m) { monitor_.mode = m; }
    void setTranslation(TranslationMode m) { translation_.setMode(m); }
    TranslationMode translationMode() const { return translation_.mode(); }
    void setInputGain(float g)  { inGain_ = g; }
    void setOutputGain(float g) { outGain_ = g; }

    int latencySamples() const noexcept { return xover_.latencySamples(); }

    void process(float* l, float* r, int n) noexcept {
        // 1) Input gain
        for (int i = 0; i < n; ++i) { l[i] *= inGain_; r[i] *= inGain_; }

        // 2) Topology + split into bands
        const Topology topo = computeTopology(freqHz_, enabled_);
        xover_.setTopology(topo);
        xover_.process(l, r, n, bufL_.data(), bufR_.data());

        // 3) Dry reference, latency compensated
        const float lat = float(latencySamples());
        for (int i = 0; i < n; ++i) {
            dryL_[size_t(i)] = dryRef_[0].tick(l[i], lat);
            dryR_[size_t(i)] = dryRef_[1].tick(r[i], lat);
        }

        // 4) Solo logic (slot level, using the owner card's flags)
        const int nb = topo.numBands;
        bool anySolo = false;
        for (int s = 0; s < nb; ++s)
            anySolo = anySolo || bands_[size_t(topo.slotOwner[size_t(s)])].solo;

        // 5) Band chains + sum
        std::fill_n(l, n, 0.f);
        std::fill_n(r, n, 0.f);
        for (int s = 0; s < nb; ++s) {
            auto& ch = bands_[size_t(topo.slotOwner[size_t(s)])];
            const bool audible = !ch.mute && (!anySolo || ch.solo);
            if (!audible) continue;
            ch.process(bufL_[size_t(s)], bufR_[size_t(s)], n, nullptr);
            for (int i = 0; i < n; ++i) { l[i] += bufL_[size_t(s)][i]; r[i] += bufR_[size_t(s)][i]; }
        }

        // 6) Dry/Wet + Delta (both against the latency-compensated dry)
        if (delta_) {
            for (int i = 0; i < n; ++i) { l[i] -= dryL_[size_t(i)]; r[i] -= dryR_[size_t(i)]; }
        } else if (dryWet_ < 1.f) {
            const float w = dryWet_, d = 1.f - w;
            for (int i = 0; i < n; ++i) {
                l[i] = l[i] * w + dryL_[size_t(i)] * d;
                r[i] = r[i] * w + dryR_[size_t(i)] * d;
            }
        }

        // 7) Monitor + Translation Check + Output gain
        monitor_.process(l, r, n);
        translation_.process(l, r, n);
        for (int i = 0; i < n; ++i) { l[i] *= outGain_; r[i] *= outGain_; }
    }

private:
    static constexpr int kMaxLatency = 1032; // >= (1025 - 1) / 2 = 512, with margin

    double fs_ = 44100.0;
    int maxBlock_ = 512;

    CrossoverBank xover_;
    std::array<BandChain, kMaxBands> bands_;
    MonitorMatrix monitor_;
    TranslationEngine translation_;

    std::vector<float> storage_, dryL_, dryR_;
    std::array<float*, kMaxBands> bufL_{}, bufR_{};
    DelayLine dryRef_[2];

    std::array<bool,  kMaxBands>  enabled_{ true, true, true, true, true };
    std::array<float, kMaxXovers> freqHz_{ 150.f, 800.f, 3000.f, 8000.f };

    float dryWet_ = 1.f, inGain_ = 1.f, outGain_ = 1.f;
    bool  delta_ = false;
};

} // namespace aura::dsp
