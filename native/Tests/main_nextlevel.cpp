// Next-level feature tests: Stereo Doctor, Translation Check, AURA Paint, Auto-Profile.
#include <cstdio>
#include <cmath>
#include <vector>
#include <random>
#include <array>
#include <algorithm>
#include "../Source/AuraAI/Doctor.h"
#include "../Source/AuraAI/WidthTimeline.h"
#include "../Source/AuraAI/ProfileClassifier.h"
#include "../Source/AuraDSP/Translation.h"
#include "../Source/AuraDSP/AutomationPlayer.h"
#include "../Source/AuraDSP/Processor.h"

using namespace aura::ai;
using aura::dsp::AutomationPlayer;
using aura::dsp::Processor;
using aura::dsp::TranslationEngine;
using aura::dsp::TranslationMode;
using aura::dsp::kMaxBands;
using aura::dsp::kPi;

int main() {
    const double fs = 48000.0;
    const std::array<float, kNumXovers> freqs = { 150.f, 800.f, 3000.f, 8000.f };
    int fails = 0;
    auto check = [&](bool ok, const char* name) {
        std::printf("[%s] %s\n", ok ? "PASS" : "FAIL", name);
        if (!ok) ++fails;
    };
    auto hasIssue = [](const DoctorReport& r, IssueId id) -> const Issue* {
        for (int i = 0; i < r.numIssues; ++i)
            if (r.issues[size_t(i)].id == id) return &r.issues[size_t(i)];
        return nullptr;
    };
    auto rmsOf = [](const std::vector<float>& v) {
        double s = 0.0;
        for (float x : v) s += double(x) * x;
        return std::sqrt(s / double(v.size()) + 1e-30);
    };
    auto makeSine = [&](double hz, double amp, size_t n) {
        std::vector<float> v(n);
        for (size_t i = 0; i < n; ++i) v[i] = float(amp * std::sin(2.0 * kPi * hz * double(i) / fs));
        return v;
    };

    std::vector<float> noise(96000);
    {
        std::mt19937 rng(7);
        std::uniform_real_distribution<float> u(-0.5f, 0.5f);
        for (auto& v : noise) v = u(rng);
    }

    // ===================== Stereo Doctor =====================
    std::printf("== Stereo Doctor ==\n");
    {
        std::vector<float> L = noise, R(noise.size());
        for (size_t i = 0; i < R.size(); ++i) R[i] = -L[i];
        Features f;
        check(analyze(L.data(), R.data(), L.size(), fs, f) && f.valid, "analysis valid (anti-phase noise)");
        const DoctorReport rep = diagnose(f, freqs, nullptr, nullptr, 0, fs, ParamSnapshot{});
        int nAnti = 0; bool fixOk = true;
        for (int i = 0; i < rep.numIssues; ++i) {
            const Issue& is = rep.issues[size_t(i)];
            if (is.id != IssueId::AntiPhaseBand) continue;
            ++nAnti;
            const int b = is.band;
            fixOk = fixOk && rep.fixPL[size_t(b)] && rep.fixes.plOn[size_t(b)]
                         && rep.fixWidth[size_t(b)] && rep.fixes.width[size_t(b)] <= 0.9f + 1e-6f;
        }
        check(nAnti >= 1 && fixOk && rep.fixAny && rep.score < 100,
              "anti-phase -> fix: PhaseLimiter on + width <= 0.9");
    }
    {
        const size_t n = size_t(fs);
        std::vector<float> L(n), R(n);
        std::mt19937 rng(3);
        std::uniform_real_distribution<float> u(-0.15f, 0.15f);
        for (size_t i = 0; i < n; ++i) {
            const double t = double(i) / fs;
            const float hi = u(rng); // same noise in both -> mono highs
            L[i] = 0.7f * float(std::sin(2.0 * kPi * 55.0 * t)) + hi;
            R[i] = 0.7f * float(std::sin(2.0 * kPi * 55.0 * t + 0.5 * kPi)) + hi;
        }
        Features f;
        analyze(L.data(), R.data(), n, fs, f);
        const DoctorReport rep = diagnose(f, freqs, nullptr, nullptr, 0, fs, ParamSnapshot{});
        const Issue* bw = hasIssue(rep, IssueId::BassWidth);
        check(bw && std::fabs(bw->value - 0.5f) < 0.1f && rep.fixes.width[0] == 0.f && rep.fixWidth[0],
              "wide bass (55 Hz in quadrature) -> fix: mono bass width[0] = 0");
    }
    {
        std::vector<float> L(16384), R(16384, 0.f);
        for (size_t i = 0; i < L.size(); ++i) L[i] = noise[i % noise.size()];
        const int d = 24; // 0.5 ms @ 48 kHz
        for (size_t i = size_t(d); i < L.size(); ++i) R[i] = L[i - size_t(d)];
        float conf = 0.f;
        const float dms = estimateDelayMs(L.data(), R.data(), L.size(), fs, conf);
        check(std::fabs(dms - 0.5f) < 0.1f && conf > 0.3f, "delay 0.5 ms (R late) -> estimate +-0.1 ms");
        Features f;
        analyze(L.data(), R.data(), L.size(), fs, f);
        const DoctorReport rep = diagnose(f, freqs, L.data(), R.data(), L.size(), fs, ParamSnapshot{});
        const Issue* cd = hasIssue(rep, IssueId::CombDelay);
        check(cd && std::fabs(cd->value - 0.5f) < 0.1f, "CombDelay issue reported (value ~ 0.5 ms)");
    }
    {
        std::vector<float> L = noise, R = noise;
        Features f;
        analyze(L.data(), R.data(), L.size(), fs, f);
        const DoctorReport rep = diagnose(f, freqs, nullptr, nullptr, 0, fs, ParamSnapshot{});
        check(rep.score == 100 && rep.numIssues == 0 && !rep.fixAny, "mono noise -> score 100, no issues");
    }
    {
        // L/R level difference 6 dB -> BalanceDrift (report only, no fix)
        std::vector<float> L = noise, R(noise.size());
        for (size_t i = 0; i < R.size(); ++i) R[i] = 0.5f * L[i];
        Features f;
        analyze(L.data(), R.data(), L.size(), fs, f);
        const DoctorReport rep = diagnose(f, freqs, nullptr, nullptr, 0, fs, ParamSnapshot{});
        const Issue* bd = hasIssue(rep, IssueId::BalanceDrift);
        // (R = 0.5*L also narrows the bass side content, so BassWidth fires too;
        //  BalanceDrift itself has no fix: no balance parameter exists yet.)
        check(bd && std::fabs(bd->value - 6.02f) < 0.2f, "L/R 6 dB drift -> BalanceDrift reported (report only)");
    }

    // ===================== Translation Check =====================
    std::printf("== Translation Check ==\n");
    {
        TranslationEngine tr;
        tr.prepare(fs, 512);
        check(tr.mode() == TranslationMode::Off, "default mode Off");
        auto runMode = [&](TranslationMode m, std::vector<float>& L, std::vector<float>& R, bool doReset) {
            tr.setMode(m);
            if (doReset) tr.reset();
            for (size_t off = 0; off < L.size(); off += 512) {
                const int n = int(std::min<size_t>(512, L.size() - off));
                tr.process(L.data() + off, R.data() + off, n);
            }
        };
        const size_t n = size_t(fs); // 1 s
        {
            auto L = makeSine(100.0, 0.4, n);
            auto R = L;
            runMode(TranslationMode::Phone, L, R, true);
            const double r100 = rmsOf(L);
            bool same = true;
            for (size_t i = 0; i < n; ++i) if (L[i] != R[i]) same = false;
            auto L2 = makeSine(1000.0, 0.4, n);
            auto R2 = L2;
            runMode(TranslationMode::Phone, L2, R2, true);
            const double r1k = rmsOf(L2);
            const double atten = 20.0 * std::log10((r100 + 1e-12) / (r1k + 1e-12));
            check(same, "Phone: L == R (single speaker)");
            std::printf("       Phone attenuation 100 Hz vs 1 kHz: %.1f dB\n", atten);
            check(atten < -20.0, "Phone: 100 Hz attenuated > 20 dB vs 1 kHz");
        }
        {
            // Off = exact passthrough
            TranslationEngine off;
            off.prepare(fs, 512);
            std::vector<float> L = makeSine(440.0, 0.3, n), R = makeSine(660.0, 0.2, n);
            const auto L0 = L, R0 = R;
            runMode(TranslationMode::Off, L, R, true);
            bool same = true;
            for (size_t i = 0; i < n; ++i) if (L[i] != L0[i] || R[i] != R0[i]) same = false;
            check(same, "Off: bit-exact passthrough");
        }
        for (TranslationMode m : { TranslationMode::Laptop, TranslationMode::BtMono, TranslationMode::ClubPa }) {
            std::vector<float> L(n), R(n);
            for (size_t i = 0; i < n; ++i) {
                const double t = double(i) / fs;
                L[i] = float(0.3 * std::sin(2.0 * kPi * 440.0 * t) + 0.2 * std::sin(2.0 * kPi * 90.0 * t) + 0.05 * noise[i]);
                R[i] = float(0.3 * std::sin(2.0 * kPi * 443.0 * t) - 0.2 * std::sin(2.0 * kPi * 90.0 * t) + 0.05 * noise[i + 1]);
            }
            runMode(m, L, R, true);
            bool ok = true; float peak = 0.f;
            for (size_t i = 0; i < n; ++i) {
                if (!std::isfinite(L[i]) || !std::isfinite(R[i])) ok = false;
                peak = std::max(peak, std::max(std::fabs(L[i]), std::fabs(R[i])));
            }
            const char* nm = m == TranslationMode::Laptop ? "Laptop" : (m == TranslationMode::BtMono ? "BT Mono" : "Club PA");
            check(ok && peak < 2.0f, nm);
        }
        {
            // Processor integration: Translation sits after Monitor and before Output gain
            Processor proc;
            proc.prepare(fs, 512);
            std::vector<float> L(n / 2), R(n / 2);
            for (size_t i = 0; i < L.size(); ++i) {
                const double t = double(i) / fs;
                L[i] = float(0.3 * std::sin(2.0 * kPi * 440.0 * t));
                R[i] = float(0.3 * std::sin(2.0 * kPi * 880.0 * t));
            }
            const auto L0 = L, R0 = R;
            proc.setTranslation(TranslationMode::Phone);
            for (size_t off = 0; off < L.size(); off += 512)
                proc.process(L.data() + off, R.data() + off, int(std::min<size_t>(512, L.size() - off)));
            bool same = true;
            for (size_t i = 0; i < L.size(); ++i) if (L[i] != R[i]) same = false;
            check(same, "Processor: Phone folded to mono (after Monitor)");
            proc.setTranslation(TranslationMode::Off);
            L = L0; R = R0;
            for (size_t off = 0; off < L.size(); off += 512)
                proc.process(L.data() + off, R.data() + off, int(std::min<size_t>(512, L.size() - off)));
            float d = 0.f;
            for (size_t i = 0; i < L.size(); ++i) d = std::max(d, std::fabs(L[i] - L0[i]));
            check(d < 1e-4f, "Processor: Off -> identity at default params");
        }
    }

    // ===================== AURA Paint =====================
    std::printf("== AURA Paint ==\n");
    {
        const size_t n = size_t(fs * 2.0);
        std::vector<float> L(n), R(n);
        std::mt19937 rng(11);
        std::uniform_real_distribution<float> u(-0.5f, 0.5f);
        for (size_t i = 0; i < n; ++i) { const float x = u(rng); L[i] = x; R[i] = 0.5f * x; }
        const WidthLane lane = extractWidthLane(L.data(), R.data(), n, fs, freqs, profileFor(ProfileId::Club));
        check(lane.valid && lane.width.size() >= 10, "lane valid, >= 10 points");
        const float dt = lane.width.size() > 1 ? lane.times[1] - lane.times[0] : 0.f;
        check(std::fabs(dt - 0.1f) < 1e-3f && std::fabs(lane.times[0]) < 1e-6f, "100 ms hop, starts at 0");
        bool constOk = true;
        for (int b = 1; b < kNumBands; ++b) {
            double sum = 0.0, sum2 = 0.0; int c = 0;
            for (size_t i = 1; i + 1 < lane.width.size(); ++i) {
                const double g = lane.width[i][size_t(b)];
                if (g <= 1e-3) continue;
                sum += g; sum2 += g * g; ++c;
            }
            if (c == 0) { constOk = false; continue; }
            const double mean = sum / c;
            const double sd = std::sqrt(std::max(sum2 / c - mean * mean, 0.0));
            if (sd > 0.08 * mean + 0.02) constOk = false;
        }
        check(constOk, "constant-width signal -> ~constant lane per band");
        check(lane.width[0][0] == 0.f && lane.width[lane.width.size() / 2][0] == 0.f,
              "band below profile monoBelowHz forced to 0");
    }
    {
        const float times[2] = { 0.f, 1.f };
        const float gain[10] = { 0.f, 0.5f, 1.f, 1.5f, 2.f,   2.f, 2.f, 2.f, 2.f, 0.4f };
        AutomationPlayer pl;
        pl.setLane(times, gain, 2);
        pl.setEnabled(true);
        std::array<float, kMaxBands> g{};
        pl.gains(g);
        check(g[0] == 0.f && g[4] == 2.f, "player at t=0 returns first point");
        pl.setPosition(0.5);
        pl.gains(g);
        check(std::fabs(g[0] - 1.0f) < 1e-6f && std::fabs(g[1] - 1.25f) < 1e-6f &&
              std::fabs(g[2] - 1.5f) < 1e-6f && std::fabs(g[3] - 1.75f) < 1e-6f &&
              std::fabs(g[4] - 1.2f) < 1e-6f, "player midpoint interpolation exact");
        pl.setPosition(5.0);
        pl.gains(g);
        check(g[0] == 2.f && g[4] == 0.4f, "player clamps after last point");
        pl.setEnabled(false);
        pl.gains(g);
        bool unity = true;
        for (float v : g) unity = unity && (v == 1.f);
        check(unity, "player disabled -> unity gains");
        pl.setEnabled(true);
        pl.setPosition(0.0);
        pl.advance(int(fs * 0.25), fs);
        pl.gains(g);
        check(std::fabs(pl.position() - 0.25) < 1e-9 && std::fabs(g[0] - 0.5f) < 1e-5f, "advance() moves position");
    }

    // ===================== Auto-Profile =====================
    std::printf("== Auto-Profile ==\n");
    {
        std::vector<float> L = noise, R(noise.size());
        for (size_t i = 0; i < R.size(); ++i) R[i] = -L[i];
        Features f;
        analyze(L.data(), R.data(), L.size(), fs, f);
        std::array<float, kClsIn> x{};
        buildClassifierInput(f, x);
        bool finite = true;
        for (float v : x) finite = finite && std::isfinite(v);
        check(finite && x[0] > 0.f && x[0] < 1.f, "classifier input finite, rho in (0,1)");
        ProfileClassifier untrained(defaultClassifierWeights());
        check(untrained.classify(f, 0.5f) == -1, "untrained weights -> -1 (manual fallback)");
        // Toy weights: only the output bias decides (class 0 with high probability)
        std::array<float, kClsIn> mean{}, istd{};
        istd.fill(1.f);
        std::array<float, kClsIn * kClsHid> w1{};
        std::array<float, kClsHid> b1{};
        std::array<float, kClsHid * kClsOut> w2{};
        const float b2[kClsOut] = { 4.f, 0.f, 0.f };
        const ClassifierWeights w{ mean.data(), istd.data(), w1.data(), b1.data(), w2.data(), b2, true };
        ProfileClassifier toy(w);
        const int cls = toy.classify(f, 0.5f);
        check(cls == 0 && toy.probability() > 0.9f, "trained path (toy weights) -> class 0");
        Features bad{};
        check(toy.classify(bad, 0.5f) == -1, "invalid features -> -1");
    }

    std::printf("\n%s (%d failures)\n", fails == 0 ? "ALL PASSED" : "FAILURES", fails);
    return fails;
}
