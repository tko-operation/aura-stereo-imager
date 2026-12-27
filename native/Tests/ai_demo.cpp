// AURA AI demo: synthesize a "psytrance mix", analyze it, print the suggestion
// with an ASCII spectrum, and test Lock / Amount semantics.
#include <cstdio>
#include <cmath>
#include <cstdint>
#include <algorithm>
#include <vector>
#include <random>
#include <atomic>
#include <thread>
#include <chrono>
#include "../Source/AuraAI/Analyzer.h"
#include "../Source/AuraAI/Apply.h"
#include "../Source/AuraAI/GenreProfiles.h"

using namespace aura::ai;
using aura::dsp::kPi;

static void synthMix(std::vector<float>& L, std::vector<float>& R, double fs) {
    const int N = int(6.0 * fs);
    L.resize(size_t(N)); R.resize(size_t(N));
    std::mt19937 rng(7);
    std::uniform_real_distribution<float> uni(-1.f, 1.f);
    float lpBass = 0.f, lpHat = 0.f;
    for (int i = 0; i < N; ++i) {
        const double t = double(i) / fs;
        const double tk = std::fmod(t, 0.5);                 // kick 120 BPM
        const float kick = (tk < 0.25f)
            ? float(std::sin(2*kPi*(45.0 + 105.0*std::exp(-tk*30.0))*tk) * std::exp(-tk*22.0)) : 0.f;
        const double ph = 2*kPi*55.0*t;                      // bass 55 Hz
        const float bassRaw = float(0.6*std::sin(ph) + 0.25*std::sin(2*ph) + 0.12*std::sin(3*ph));
        lpBass += 0.02f*(bassRaw - lpBass);
        const float bass = lpBass * (0.8f + 0.2f*float(std::sin(2*kPi*2.0*t)));
        const float chordL = 0.20f*float(std::sin(2*kPi*220.0*t + 0.03*std::sin(2*kPi*5.0*t)))
                           + 0.12f*float(std::sin(2*kPi*277.18*t));
        const float chordR = 0.20f*float(std::sin(2*kPi*220.0*1.003*t - 0.03*std::sin(2*kPi*5.0*t)))
                           + 0.12f*float(std::sin(2*kPi*277.18*0.997*t));
        const double th = std::fmod(t + 0.125, 0.25);        // hat 8th notes
        const float hat = (th < 0.02) ? uni(rng)*float(std::exp(-th*300.0)) : 0.f;
        lpHat += 0.9f*(hat - lpHat);
        const float hatH = hat - lpHat;                      // HP
        float l = 0.9f*kick + bass + chordL;
        float r = 0.9f*kick + bass + chordR;
        if (int(t / 0.25) % 2 == 0) l += 0.5f*hatH; else r += 0.5f*hatH; // hard-panned hat
        L[size_t(i)] = std::tanh(1.5f*l);
        R[size_t(i)] = std::tanh(1.5f*r);
    }
}

static const char* kRamp = " .:-=+*#%@";
static void printReport(const Features& f, const Suggestion& s) {
    char line[kLogBands + 1], mark[kLogBands + 1];
    for (int b = 0; b < kLogBands; ++b) {
        const double v = std::clamp((f.bandMidDb[size_t(b)] + 70.0) / 65.0, 0.0, 1.0);
        line[b] = kRamp[int(v * 9)];
    }
    line[kLogBands] = 0;
    std::fill(mark, mark + kLogBands, ' ');
    for (int k = 0; k < 4; ++k) {
        const int b = bandIndexForHz(s.freqs[size_t(k)]);
        if (b < kLogBands) mark[b] = 'V';
    }
    mark[kLogBands] = 0;
    std::printf("  spectrum |%s|\n  xover    |%s|\n", line, mark);
    const char* names[5] = {"Low","MidLow","Mid","HiMid","Hi"};
    std::printf("  %-6s %-22s %-8s %-10s %s\n", "band", "width", "algo", "spread", "warn");
    for (int i = 0; i < 5; ++i)
        std::printf("  %-6s %5.2f                %-8s %4.1f ms    %d\n",
            names[i], s.widths[size_t(i)],
            s.algo[size_t(i)] == AlgoM2S ? "M2S" : "MS",
            s.spreadMs[size_t(i)],
            int((s.phaseWarnings >> i) & 1));
    std::printf("  xover: %.0f / %.0f / %.0f / %.0f Hz   confidence %.2f   [%s]\n",
        s.freqs[0], s.freqs[1], s.freqs[2], s.freqs[3], s.confidence, s.profileName);
}

int main() {
    const double fs = 48000.0;
    const int B = 512;
    std::vector<float> L, R;
    synthMix(L, R, fs);
    const int N = int(L.size());

    int fails = 0;
    auto check = [&](bool ok, const char* name) {
        std::printf("[%s] %s\n", ok ? "PASS" : "FAIL", name);
        if (!ok) ++fails;
    };

    // ---- Unit: SuggestEngine edge cases ------------------------------------
    {
        Suggestion s;
        Features silent{}; silent.durationSec = 0.1; silent.midRmsDb = -90;
        SuggestEngine::suggest(silent, ProfileId::Club, s);
        check(s.confidence < 0.2f, "silent signal -> low confidence");

        Features bad{}; bad.durationSec = 8.0; bad.midRmsDb = -20; bad.globalCorr = -0.6;
        for (int b = 0; b < kLogBands; ++b) { bad.bandMidDb[size_t(b)] = -20; bad.bandSideDb[size_t(b)] = -8; }
        const Profile& p = profileFor(ProfileId::Club);
        SuggestEngine::suggest(bad, ProfileId::Club, s);
        check(s.phaseWarnings != 0, "out-of-phase -> phase warning");
        check(s.widths[4] < float(p.base[4]), "out-of-phase -> width narrows");
    }

    // ---- End-to-end: feed -> analyze -> apply ------------------------------
    Analyzer an;
    an.prepare(fs, 30);
    std::atomic<bool> done{false};
    an.setDoneCallback([&](const Suggestion&) { done = true; });

    for (int off = 0; off < N; off += B) {           // simulate a realtime feed
        const int n = std::min(B, N - off);
        an.feed(L.data() + off, R.data() + off, n);
    }

    check(an.requestAnalysis(ProfileId::Club), "requestAnalysis Club");
    check(!an.requestAnalysis(ProfileId::Pop), "second request is rejected while running");
    auto t0 = std::chrono::steady_clock::now();
    while (!done && std::chrono::steady_clock::now() - t0 < std::chrono::seconds(5))
        std::this_thread::sleep_for(std::chrono::milliseconds(5));

    Suggestion s;
    check(an.latest(s), "latest() snapshot available");
    std::printf("\n=== AURA AI Analyze — track: synthetic psytrance mix (6 s @ 48k) ===\n");
    {
        // print the measured features once more, quickly
        FeatureExtractor ex; ex.prepare(fs);
        for (int i = 0; i < N; ++i) ex.push(L[size_t(i)], R[size_t(i)]);
        Features f; ex.finalize(f);
        std::printf("  measured: dur %.1f s | corr %.2f | mid %.1f dB | side %.1f dB | transients %.1f/s\n\n",
                    f.durationSec, f.globalCorr, f.midRmsDb, f.sideRmsDb, f.transientPerSec);
        printReport(f, s);
    }

    // monotonic + low narrow
    bool mono = true;
    for (int k = 1; k < 4; ++k) mono = mono && (s.freqs[size_t(k)] > s.freqs[size_t(k-1)]);
    check(mono, "suggested crossovers are ascending");
    check(s.widths[0] <= 0.86f, "Low band is suggested narrow");

    // ---- Apply: Lock + Amount ----------------------------------------------
    Params cur{};
    cur.freqs = {120.f, 700.f, 2500.f, 7000.f};
    cur.widths.fill(1.f);
    cur.algo.fill(AlgoMS);

    BandLocks locks{}; locks.band[2] = true;         // Mid locked
    Params full = applySuggestion(cur, s, locks, 1.0f);
    check(std::fabs(full.widths[2] - 1.f) < 1e-6f, "locked band keeps its width (amount=1)");
    check(std::fabs(full.widths[4] - s.widths[4]) < 1e-5f, "free band gets the suggestion (amount=1)");

    Params none = applySuggestion(cur, s, locks, 0.0f);
    check(none.freqs == cur.freqs && none.widths == cur.widths, "amount=0 -> no change");

    Params half = applySuggestion(cur, s, BandLocks{}, 0.5f);
    const float expect = std::sqrt(cur.freqs[0] * s.freqs[0]); // log-lerp
    check(std::fabs(half.freqs[0] - expect) < expect * 0.01f, "frequencies interpolate on log scale");

    std::printf("\n  Apply example (Club, amount=0.7, Mid locked):\n");
    Params applied = applySuggestion(cur, s, locks, 0.7f);
    for (int k = 0; k < 4; ++k)
        std::printf("    xover%d: %6.0f -> %6.0f Hz\n", k + 1, cur.freqs[size_t(k)], applied.freqs[size_t(k)]);
    const char* names[5] = {"Low","MidLow","Mid","HiMid","Hi"};
    for (int i = 0; i < 5; ++i)
        std::printf("    %-6s width %4.2f -> %4.2f %s\n", names[i], cur.widths[size_t(i)],
                    applied.widths[size_t(i)], locks.band[size_t(i)] ? "(LOCK)" : "");

    // ---- Profile comparison ------------------------------------------------
    for (ProfileId id : {ProfileId::Pop, ProfileId::Organic}) {
        for (int off = 0; off < N; off += B) { // the ring was consumed: feed the mix again
            const int n = std::min(B, N - off);
            an.feed(L.data() + off, R.data() + off, n);
        }
        done = false;
        an.requestAnalysis(id);
        t0 = std::chrono::steady_clock::now();
        while (!done && std::chrono::steady_clock::now() - t0 < std::chrono::seconds(5))
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
        an.latest(s);
        std::printf("\n  %-18s xover %.0f/%.0f/%.0f/%.0f Hz  widths %.2f %.2f %.2f %.2f %.2f  conf %.2f\n",
            s.profileName, s.freqs[0], s.freqs[1], s.freqs[2], s.freqs[3],
            s.widths[0], s.widths[1], s.widths[2], s.widths[3], s.widths[4], s.confidence);
    }

    an.shutdown();
    std::printf("\n%s (%d failures)\n", fails == 0 ? "ALL PASSED" : "FAILURES", fails);
    return fails;
}
