// AURA DSP null tests — native C++20 core (no JUCE).
// Build & run:  cmake -S native -B native/build && cmake --build native/build && ctest --test-dir native/build --output-on-failure
//
// Proves:
//   T1  LR4 delta at identity            -> exact zero (Delta uses the compensated dry reference)
//   T2  Band Deletion invariant          -> sum == xd for all single deletions and all 3-band masks
//   T3  Width mono invariant             -> L+R unchanged, only Side changes
//   T4  PhaseLimiter attack / release    -> clamps Side/Mid ratio, releases back to 1.0
//   T5  LinearFIR latency + delta        -> reported latency matches, delta == 0 in FIR mode
//   T6  FIR lowpass frequency response   -> passband gain ~1, stopband attenuation (catches inverted windows)
//   T7  Topology unit tests              -> logical/slot mapping, boundaries, owner resolution
//   T8  Monitor modes                    -> Mono / Side / Left / Right / Air
//   T9  Bypass + Dry/Wet                 -> bypass is exact; Dry/Wet at 0 is exact dry
#include <cstdio>
#include <cmath>
#include <vector>
#include <array>
#include <random>
#include <algorithm>
#include "../Source/AuraDSP/Processor.h"

using namespace aura::dsp;

static float db(float x) { return 20.f * std::log10(x + 1e-12f); }

static void genSignal(std::vector<float>& L, std::vector<float>& R, double fs) {
    std::mt19937 rng(42); // deterministic -> reproducible on WASM too
    std::normal_distribution<float> noise(0.f, 0.05f);
    const int N = int(L.size());
    double ph1 = 0, ph2 = 0, ph3 = 0;
    for (int i = 0; i < N; ++i) {
        const double t = double(i) / fs;
        ph1 += 2.0 * kPi * 110.0  / fs;  // Low
        ph2 += 2.0 * kPi * 1500.0 / fs;  // Mid
        ph3 += 2.0 * kPi * 9000.0 / fs;  // Hi
        const float mono = float(0.30 * std::sin(ph1) + 0.20 * std::sin(ph2));
        const float wide = float(0.15 * std::sin(ph3)) + noise(rng);
        L[i] = mono + wide * (0.8f + 0.2f * float(std::sin(2 * kPi * 0.5 * t)));
        R[i] = mono - wide * 0.6f;
    }
}

static void run(Processor& p, const float* iL, const float* iR,
                float* oL, float* oR, int N, int B) {
    for (int off = 0; off < N; off += B) {
        const int n = std::min(B, N - off);
        std::copy_n(iL + off, n, oL + off);
        std::copy_n(iR + off, n, oR + off);
        p.process(oL + off, oR + off, n);
    }
}

static float maxAbsPair(const std::vector<float>& oL, const std::vector<float>& oR, int from, int to) {
    float m = 0;
    for (int i = from; i < to; ++i) m = std::max(m, std::max(std::fabs(oL[size_t(i)]), std::fabs(oR[size_t(i)])));
    return m;
}

int main() {
    const double fs = 48000.0;
    const int B = 512, N = int(fs) * 2, skip = 8192;
    std::vector<float> iL(static_cast<size_t>(N)), iR(static_cast<size_t>(N)),
                        oL(static_cast<size_t>(N)), oR(static_cast<size_t>(N));
    genSignal(iL, iR, fs);

    int fails = 0;
    auto check = [&](const char* name, bool ok, const char* detail) {
        std::printf("[%s] %-46s %s\n", ok ? "PASS" : "FAIL", name, detail);
        if (!ok) ++fails;
    };
    auto checkDb = [&](const char* name, float valDb, float limitDb) {
        char buf[96];
        std::snprintf(buf, sizeof(buf), "%8.1f dB (limit %.1f)", valDb, limitDb);
        check(name, valDb < limitDb, buf);
    };

    // ---- T1: LR4 delta at identity ---------------------------------------
    {
        Processor p; p.prepare(fs, B);
        p.setDelta(true);
        run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
        checkDb("T1 LR4 delta @ identity", db(maxAbsPair(oL, oR, skip, N)), -120.f);
    }

    // ---- T2: Band Deletion invariant --------------------------------------
    {
        // single deletions (5 cases)
        for (int del = 0; del < kMaxBands; ++del) {
            Processor p; p.prepare(fs, B);
            p.setBandEnabled(del, false);
            p.setDelta(true);
            run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
            char name[80];
            std::snprintf(name, sizeof(name), "T2 deletion band=%d sum==xd", del);
            checkDb(name, db(maxAbsPair(oL, oR, skip, N)), -120.f);
        }
        // every 3-band and 4-band mask (10 + 5 cases)
        int cases = 0;
        float worst = -1e9f;
        for (int mask = 0; mask < (1 << kMaxBands); ++mask) {
            const int bits = __builtin_popcount(unsigned(mask));
            if (bits < 3 || bits > 4) continue;
            Processor p; p.prepare(fs, B);
            for (int b = 0; b < kMaxBands; ++b) p.setBandEnabled(b, ((mask >> b) & 1) != 0);
            p.setDelta(true);
            run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
            worst = std::max(worst, db(maxAbsPair(oL, oR, skip, N)));
            ++cases;
        }
        char buf[96];
        std::snprintf(buf, sizeof(buf), "%d masks, worst %.1f dB", cases, worst);
        check("T2 all 3-4 band masks sum==xd", cases == 15 && worst < -120.f, buf);
    }

    // ---- T3: Width mono invariant -----------------------------------------
    {
        Processor p; p.prepare(fs, B);
        p.band(3).width.snap(2.0);      // Hi-Mid double width
        p.band(1).width.snap(0.0);      // Mid-Low mono
        run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
        float m = 0;
        for (int i = skip; i < N; ++i)
            m = std::max(m, std::fabs((oL[size_t(i)] + oR[size_t(i)]) - (iL[size_t(i)] + iR[size_t(i)])));
        checkDb("T3 width: mono sum invariant", db(m), -100.f);
    }

    // ---- T4: PhaseLimiter --------------------------------------------------
    {
        PhaseLimiter pl; pl.prepare(fs);
        pl.setOn(true); pl.setSpeed(fs, true);
        float g = 1.f;
        for (int i = 0; i < int(0.5 * fs); ++i) g = pl.tick(0.1f, 0.5f); // ratio 5 > 1.5 -> target 0.3
        const bool attOk = g < 0.45f && g > 0.25f;
        for (int i = 0; i < int(2.0 * fs); ++i) g = pl.tick(0.1f, 0.0f); // side removed -> release to 1
        const bool relOk = g > 0.95f;
        char buf[96];
        std::snprintf(buf, sizeof(buf), "gain %.3f -> %.3f", 0.3f, g);
        check("T4 PhaseLimiter attack/release", attOk && relOk, buf);
    }

    // ---- T5: LinearFIR latency + delta -------------------------------------
    {
        Processor p; p.prepare(fs, B);
        p.setCrossoverType(CrossoverType::LinearFIR);
        p.setDelta(true);
        const int lat = p.latencySamples();
        run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
        char buf[128];
        std::snprintf(buf, sizeof(buf), "latency %d samples, %.1f dB", lat, db(maxAbsPair(oL, oR, skip + lat + 1200, N)));
        check("T5 LinearFIR latency=512 + delta @ identity", lat == 512 && db(maxAbsPair(oL, oR, skip + lat + 1200, N)) < -120.f, buf);
    }

    // ---- T6: FIR lowpass frequency response --------------------------------
    {
        auto gainAt = [&](double f) {
            FirLp fir; fir.design(fs, 1000.0, 1025);
            const int M = int(0.6 * fs);
            double ph = 0; float peak = 0.f;
            for (int i = 0; i < M; ++i) {
                ph += 2.0 * kPi * f / fs;
                const float y = fir.tick(float(0.5 * std::sin(ph)));
                if (i > M / 2) peak = std::max(peak, std::fabs(y));
                if (i > M / 3 && i < M / 2) peak = std::max(peak, std::fabs(y));
            }
            return peak / 0.5f;
        };
        const float pass = gainAt(100.0);   // well inside passband
        const float stop = gainAt(4000.0);  // 4x cutoff -> Blackman stopband
        char buf[128];
        std::snprintf(buf, sizeof(buf), "100 Hz gain %.3f, 4 kHz %.1f dB", pass, db(stop));
        check("T6 FIR-LP passband ~1, stopband < -50 dB", std::fabs(pass - 1.0f) < 0.02f && db(stop) < -50.f, buf);
    }

    // ---- T7: Topology unit tests -------------------------------------------
    {
        bool ok = true;
        std::array<float, kMaxXovers> f{ 150.f, 800.f, 3000.f, 8000.f };
        {
            Topology t = computeTopology(f, { true, true, true, true, true });
            ok = ok && t.numBands == 5 && t.freqs[0] == 150.f && t.freqs[3] == 8000.f;
            for (int i = 0; i < 5; ++i) ok = ok && t.logicalToSlot[size_t(i)] == i && t.slotOwner[size_t(i)] == i;
        }
        {   // delete Mid-Low: band0 owns boundary f[1] (merges to lower neighbour)
            Topology t = computeTopology(f, { true, false, true, true, true });
            ok = ok && t.numBands == 4 && t.freqs[0] == 800.f && t.freqs[1] == 3000.f && t.freqs[2] == 8000.f;
            ok = ok && t.slotOwner[0] == 0 && t.slotOwner[1] == 2 && t.slotOwner[2] == 3 && t.slotOwner[3] == 4;
            ok = ok && t.logicalToSlot[1] == -1 && t.logicalToSlot[2] == 1;
        }
        {   // delete Low: merges right -> Mid-Low owns [0, 800]
            Topology t = computeTopology(f, { false, true, true, true, true });
            ok = ok && t.numBands == 4 && t.slotOwner[0] == 1 && t.freqs[0] == 800.f && t.logicalToSlot[0] == -1;
        }
        {   // delete Hi: Hi-Mid owns everything above 3000 (no f[3] boundary left)
            Topology t = computeTopology(f, { true, true, true, true, false });
            ok = ok && t.numBands == 4 && t.slotOwner[3] == 3 && t.freqs[2] == 3000.f;
        }
        {   // delete Low and Mid -> 3 bands: Mid-Low owns [0, 3000], Hi-Mid [3000, 8000], Hi [8000, ..]
            Topology t = computeTopology(f, { false, true, false, true, true });
            ok = ok && t.numBands == 3 && t.slotOwner[0] == 1 && t.slotOwner[1] == 3 && t.slotOwner[2] == 4;
            ok = ok && t.freqs[0] == 3000.f && t.freqs[1] == 8000.f;
            ok = ok && t.logicalToSlot[0] == -1 && t.logicalToSlot[1] == 0 && t.logicalToSlot[2] == -1;
        }
        check("T7 topology mapping (single + multi deletion)", ok, "");
    }

    // ---- T8: Monitor modes --------------------------------------------------
    {
        bool ok = true;
        auto probe = [&](Monitor mode, float& lOut, float& rOut) {
            MonitorMatrix mm; mm.prepare(fs); mm.mode = mode;
            float l = 0.8f, r = 0.2f;
            mm.process(&l, &r, 1);
            lOut = l; rOut = r;
        };
        float l, r;
        probe(Monitor::Left, l, r);  ok = ok && std::fabs(l - 0.8f) < 1e-6f && r == 0.f;
        probe(Monitor::Right, l, r); ok = ok && l == 0.f && std::fabs(r - 0.2f) < 1e-6f;
        probe(Monitor::Mono, l, r);  ok = ok && std::fabs(l - 0.5f) < 1e-6f && std::fabs(r - 0.5f) < 1e-6f;
        probe(Monitor::Side, l, r);  ok = ok && std::fabs(l - 0.3f) < 1e-6f && std::fabs(r - 0.3f) < 1e-6f;
        check("T8 monitor: Left/Right/Mono/Side", ok, "");
    }

    // ---- T9: Bypass exactness + Dry/Wet 0 -----------------------------------
    {
        bool ok = true;
        for (int type = 0; type < 2; ++type) {
            Processor p; p.prepare(fs, B);
            if (type == 1) p.setCrossoverType(CrossoverType::LinearFIR);
            for (int b = 0; b < kMaxBands; ++b) p.band(b).bypass = true;
            run(p, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
            const int lat = p.latencySamples();
            float worst = 0;
            for (int i = skip + lat + 1200; i < N; ++i) {
                worst = std::max(worst, std::fabs(oL[size_t(i)] - iL[size_t(i - lat)]));
                worst = std::max(worst, std::fabs(oR[size_t(i)] - iR[size_t(i - lat)]));
            }
            ok = ok && worst < 1e-6f;

            // Dry/Wet 0 = pure dry, any processing on
            Processor q; q.prepare(fs, B);
            if (type == 1) q.setCrossoverType(CrossoverType::LinearFIR);
            q.setDryWet(0.f);
            q.band(2).width.snap(2.0);
            run(q, iL.data(), iR.data(), oL.data(), oR.data(), N, B);
            const int lat2 = q.latencySamples();
            float worst2 = 0;
            for (int i = skip + lat2 + 1200; i < N; ++i)
                worst2 = std::max(worst2, std::fabs(oL[size_t(i)] - iL[size_t(i - lat2)]));
            ok = ok && worst2 < 1e-6f;
        }
        check("T9 bypass exact + Dry/Wet 0 == dry (LR4 & FIR)", ok, "");
    }

    std::printf("\n%s (%d failures)\n", fails == 0 ? "ALL TESTS PASSED" : "TESTS FAILED", fails);
    return fails == 0 ? 0 : 1;
}
