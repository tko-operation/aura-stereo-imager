#pragma once
#include <array>
#include <cstdint>
#include <cstddef>
#include <vector>

namespace aura::ai {

inline constexpr int kNumBands  = 5;
inline constexpr int kNumXovers = 4;

enum class Profile : uint8_t { Club = 0, Pop = 1, Organic = 2 };
enum class ProfileChoice : uint8_t { Auto = 0, Club = 1, Pop = 2, Organic = 3 };

struct ProfileDef {
    const char* label;
    std::array<float, kNumXovers> rangeLo;
    std::array<float, kNumXovers> rangeHi;
    std::array<float, kNumXovers> defaults;
    std::array<float, kNumBands>  widths; // percent 0..200
    std::array<float, kNumBands>  depths; // percent 0..100 (Depth is a v1.5 DSP stage)
};

// Same profiles as the web edition (src/lib/ai.ts).
inline constexpr ProfileDef kProfiles[3] = {
    // Club / Psytrance
    { "Club / Psytrance",
      { 80.f, 380.f, 1700.f, 5000.f },
      { 160.f, 900.f, 3500.f, 9000.f },
      { 110.f, 550.f, 2400.f, 7000.f },
      { 30.f, 70.f, 115.f, 155.f, 145.f },
      { 0.f, 5.f, 10.f, 15.f, 22.f } },
    // Modern Pop / Electronic
    { "Modern Pop / Electronic",
      { 100.f, 400.f, 1600.f, 5200.f },
      { 250.f, 1300.f, 4200.f, 10000.f },
      { 160.f, 700.f, 2600.f, 7500.f },
      { 55.f, 95.f, 120.f, 135.f, 145.f },
      { 0.f, 5.f, 10.f, 15.f, 20.f } },
    // Organic / Acoustic
    { "Organic / Acoustic",
      { 140.f, 500.f, 1800.f, 5500.f },
      { 350.f, 1500.f, 4500.f, 10000.f },
      { 220.f, 850.f, 3000.f, 8000.f },
      { 85.f, 100.f, 110.f, 115.f, 110.f },
      { 10.f, 15.f, 20.f, 25.f, 35.f } },
};

inline const ProfileDef& profileDef(Profile p) {
    return kProfiles[size_t(p)];
}

// Warning bit mask (AiTypes stays free of std::string so it is POD-friendly).
inline constexpr uint32_t kWarnNegativeGlobal = 1u << 0;
inline constexpr uint32_t kWarnLowUncorrelated = 1u << 1;
inline constexpr uint32_t kWarnSideExceedsMid = 1u << 2;

inline const char* warningText(uint32_t mask) {
    if (mask & kWarnNegativeGlobal) return "Negative overall correlation - the mono sum cancels part of the signal.";
    if (mask & kWarnLowUncorrelated) return "The Low band is almost uncorrelated - keep it narrow.";
    if (mask & kWarnSideExceedsMid) return "Side energy exceeds Mid energy (M/S ratio > 0 dB).";
    return "No phase warnings - the stereo image is mono-compatible.";
}

// Deterministic DSP features from a sliding window of audio (16 kHz internal rate).
struct Features {
    double durationSec = 0.0;
    int    frames = 0;
    float  globalCorr = 0.f;        // L/R Pearson correlation over the whole window
    float  msRatioDb = 0.f;         // 10*log10(SidePower / MidPower)
    float  transientDensity = 0.f;  // onsets per second
    float  bassShare = 0.f;         // 0..1 energy share below 150 Hz
    float  binHz = 0.f;
    std::array<float, kNumBands> bandLevelDb{};
    std::array<float, kNumBands> bandCorr{};
    // Accumulated power spectra (size FFT_N/2 + 1) for valley search / band stats.
    // Kept in the feature struct so SuggestEngine can re-derive band stats.
    std::vector<float> pM, pS, pTot;
};

// One suggestion for the host/UI. POD except for the std::array members.
struct Suggestion {
    Profile profile = Profile::Pop;
    const char* profileLabel = "";
    std::array<float, kNumXovers> freqs{};     // Hz, ascending
    std::array<float, kNumBands>  widths{};    // percent 0..200 (DSP factor = pct / 100)
    std::array<float, kNumBands>  depths{};    // percent 0..100
    std::array<bool, kNumBands>   plOn{};      // PhaseLimiter on
    uint32_t warningsMask = 0;
    Features  features;
};

// Current user state the suggestion is applied to (mirrors the web AuraParams subset).
struct CurrentParams {
    std::array<float, kNumXovers> freqs{};  // Hz
    std::array<float, kNumBands>  widths{}; // percent 0..200
    std::array<float, kNumBands>  depths{}; // percent 0..100
    std::array<bool, kNumBands>   plOn{};
    std::array<bool, kNumBands>   lock{};   // AI lock per band (protects width, depth and adjacent freqs)
};

} // namespace aura::ai
