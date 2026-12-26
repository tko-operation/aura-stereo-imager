#pragma once
// Deterministic DSP feature extraction for the AuraAI layer (JUCE-free).
// No exceptions, no RTTI, no threads, no I/O. Same input -> same features.
#include <vector>
#include <array>
#include <cmath>
#include <algorithm>
#include <cstdint>
#include "AiTypes.h"

namespace aura::ai {

namespace detail {

inline constexpr double kPi = 3.14159265358979323846;
inline constexpr double kTargetSr = 16000.0;
inline constexpr int    kFftN = 1024;
inline constexpr int    kHop  = 512;
inline constexpr int    kMaxSeconds = 30;
inline constexpr int    kMaxSamples16k = kMaxSeconds * int(kTargetSr);
inline constexpr int    kFramesPerChunk = 48;

inline float clampf(float v, float lo, float hi) {
    return v < lo ? lo : (v > hi ? hi : v);
}

// In-place radix-2 FFT (n must be a power of two).
inline void fft(std::vector<float>& re, std::vector<float>& im) {
    const int n = int(re.size());
    int j = 0;
    for (int i = 1; i < n; ++i) {
        int bit = n >> 1;
        for (; j & bit; bit >>= 1) j ^= bit;
        j ^= bit;
        if (i < j) { std::swap(re[size_t(i)], re[size_t(j)]); std::swap(im[size_t(i)], im[size_t(j)]); }
    }
    for (int len = 2; len <= n; len <<= 1) {
        const double ang = -2.0 * kPi / double(len);
        const int half = len >> 1;
        for (int i = 0; i < n; i += len) {
            for (int k = 0; k < half; ++k) {
                const double a = ang * double(k);
                const float wr = float(std::cos(a));
                const float wi = float(std::sin(a));
                const int u = i + k;
                const int v = u + half;
                const float tr = re[size_t(v)] * wr - im[size_t(v)] * wi;
                const float ti = re[size_t(v)] * wi + im[size_t(v)] * wr;
                re[size_t(v)] = re[size_t(u)] - tr;
                im[size_t(v)] = im[size_t(u)] - ti;
                re[size_t(u)] += tr;
                im[size_t(u)] += ti;
            }
        }
    }
}

// Box-average resample one channel down to 16 kHz.
inline void downsample(const float* src, int srcLen, double srcSr, std::vector<float>& out, int maxOut) {
    const double step = srcSr / kTargetSr;
    const int outLen = std::min(maxOut, int(double(srcLen) / step));
    out.assign(size_t(std::max(outLen, 0)), 0.f);
    for (int i = 0; i < outLen; ++i) {
        const int s = int(double(i) * step);
        int e = int(double(i + 1) * step);
        if (e <= s) e = s + 1;
        if (e > srcLen) e = srcLen;
        if (s >= srcLen) break;
        double sum = 0.0;
        for (int j = s; j < e; ++j) sum += double(src[j]);
        out[size_t(i)] = float(sum / double(e - s));
    }
}

} // namespace detail

class FeatureExtractor {
public:
    // Extract features from a stereo buffer (L/R may be the same pointer for mono).
    // Uses at most kMaxSeconds (30 s) from the start of the buffer.
    static Features extract(const float* L, const float* R, int numSamples, double sampleRate) {
        Features f{};
        if (!L || numSamples <= 0 || sampleRate <= 0.0) return f;
        if (!R) R = L;

        const int maxBase = std::min(numSamples, int(sampleRate * detail::kMaxSeconds));
        std::vector<float> mono(static_cast<size_t>(maxBase)), side(static_cast<size_t>(maxBase));
        for (int i = 0; i < maxBase; ++i) {
            const float l = L[i], r = R[i];
            mono[size_t(i)] = 0.5f * (l + r);
            side[size_t(i)] = 0.5f * (l - r);
        }
        std::vector<float> m16, s16;
        detail::downsample(mono.data(), maxBase, sampleRate, m16, detail::kMaxSamples16k);
        detail::downsample(side.data(), maxBase, sampleRate, s16, detail::kMaxSamples16k);
        const int n = std::min(int(m16.size()), int(s16.size()));
        if (n < detail::kFftN) {
            f.durationSec = double(n) / detail::kTargetSr;
            f.frames = 0;
            return f;
        }

        // ---- global Pearson correlation on L = m+s, R = m-s ----
        double sumL = 0, sumR = 0, sumLL = 0, sumRR = 0, sumLR = 0;
        for (int i = 0; i < n; ++i) {
            const double l = double(m16[size_t(i)]) + double(s16[size_t(i)]);
            const double r = double(m16[size_t(i)]) - double(s16[size_t(i)]);
            sumL += l; sumR += r;
            sumLL += l * l; sumRR += r * r; sumLR += l * r;
        }
        const double covN = double(n) * sumLR - sumL * sumR;
        const double varN = std::sqrt(std::max(0.0, double(n) * sumLL - sumL * sumL) *
                                      std::max(0.0, double(n) * sumRR - sumR * sumR));
        f.globalCorr = varN > 1e-12 ? detail::clampf(float(covN / varN), -1.f, 1.f) : 0.f;

        // ---- STFT feature extraction ----
        const int N = detail::kFftN, hop = detail::kHop, half = N / 2;
        std::vector<float> hann(static_cast<size_t>(N));
        for (int i = 0; i < N; ++i)
            hann[size_t(i)] = float(0.5 - 0.5 * std::cos(2.0 * detail::kPi * double(i) / double(N - 1)));

        f.pM.assign(size_t(half + 1), 0.f);
        f.pS.assign(size_t(half + 1), 0.f);
        std::vector<float> reM(static_cast<size_t>(N)), imM(static_cast<size_t>(N)),
                            reS(static_cast<size_t>(N)), imS(static_cast<size_t>(N));
        std::vector<float> energies;
        const int frames = (n - N) / hop + 1;
        energies.reserve(size_t(frames));

        for (int fr = 0; fr < frames; ++fr) {
            const int off = fr * hop;
            for (int i = 0; i < N; ++i) {
                const float w = hann[size_t(i)];
                reM[size_t(i)] = m16[size_t(off + i)] * w;
                imM[size_t(i)] = 0.f;
                reS[size_t(i)] = s16[size_t(off + i)] * w;
                imS[size_t(i)] = 0.f;
            }
            detail::fft(reM, imM);
            detail::fft(reS, imS);
            for (int k = 0; k <= half; ++k) {
                f.pM[size_t(k)] += reM[size_t(k)] * reM[size_t(k)] + imM[size_t(k)] * imM[size_t(k)];
                f.pS[size_t(k)] += reS[size_t(k)] * reS[size_t(k)] + imS[size_t(k)] * imS[size_t(k)];
            }
            // frame energy for onset detection (mono, every 4th sample)
            float e = 0.f;
            for (int i = 0; i < N; i += 4) { const float v = m16[size_t(off + i)]; e += v * v; }
            energies.push_back(e / float(N / 4));
        }
        f.frames = frames;
        f.binHz = float(detail::kTargetSr / double(N));

        f.pTot.assign(size_t(half + 1), 0.f);
        double totM = 0.0, totS = 0.0;
        for (int k = 0; k <= half; ++k) {
            f.pTot[size_t(k)] = f.pM[size_t(k)] + f.pS[size_t(k)];
            totM += f.pM[size_t(k)];
            totS += f.pS[size_t(k)];
        }
        f.msRatioDb = float(10.0 * std::log10((totS + 1e-20) / (totM + 1e-20)));

        // ---- onset density ----
        int onsets = 0;
        const int prevCount = 4;
        for (int fr = prevCount; fr < int(energies.size()); ++fr) {
            float prev = 0.f;
            for (int j = 1; j <= prevCount; ++j) prev += energies[size_t(fr - j)];
            prev /= float(prevCount);
            if (energies[size_t(fr)] > prev * 1.5f && energies[size_t(fr)] > 1e-5f) ++onsets;
        }
        f.durationSec = double(n) / detail::kTargetSr;
        f.transientDensity = float(onsets) / float(std::max(0.1, f.durationSec));

        // ---- bass share (< 150 Hz) ----
        const int bassBin = std::max(1, int(std::lround(150.0 / double(f.binHz))));
        double bassE = 0.0, allE = 0.0;
        for (int k = 1; k <= half; ++k) {
            allE += f.pTot[size_t(k)];
            if (k <= bassBin) bassE += f.pTot[size_t(k)];
        }
        f.bassShare = allE > 0.0 ? float(bassE / allE) : 0.f;
        return f;
    }
};

} // namespace aura::ai
