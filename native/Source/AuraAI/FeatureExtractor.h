#pragma once
#include <array>
#include <vector>
#include <complex>
#include <cmath>
#include <cstring>
#include <algorithm>
#include "../AuraDSP/DspTypes.h"

namespace aura::ai {

using aura::dsp::kPi;

inline constexpr int    kLogBands  = 40;      // 20 Hz .. 20 kHz, ~1/4 octave
inline constexpr double kBandLoHz  = 20.0;
inline constexpr double kBandHiHz  = 20000.0;

inline int bandIndexForHz(double hz) noexcept {
    const double x = std::log(std::max(hz, 1.0) / kBandLoHz) / std::log(kBandHiHz / kBandLoHz);
    return std::clamp(int(x * kLogBands), 0, kLogBands - 1);
}
inline double bandCenterHz(int b) noexcept {
    return kBandLoHz * std::pow(kBandHiHz / kBandLoHz, (double(b) + 0.5) / kLogBands);
}

struct Features {
    bool   valid        = false;  // true when enough frames were analyzed
    double durationSec  = 0.0;
    double globalCorr   = 1.0;    // Pearson L/R
    double midRmsDb     = -120.0;
    double sideRmsDb    = -120.0;
    double rmsDb        = -120.0; // full mix RMS
    double crestDb      = 0.0;    // peak / RMS, dB
    double leftRmsDb    = -120.0;
    double rightRmsDb   = -120.0;
    double transientPerSec = 0.0;
    std::array<double, kLogBands> bandMidDb{};
    std::array<double, kLogBands> bandSideDb{};
    // Per-band linear power sums (frame average): |L|^2, |R|^2, Re(L*conj(R))
    std::array<double, kLogBands> bandLL{};
    std::array<double, kLogBands> bandRR{};
    std::array<double, kLogBands> bandLR{};
};

// Features from raw stereo (fs), decimated to ~16 kHz.
// push() does not allocate. Deterministic.
class FeatureExtractor {
public:
    void prepare(double fs) {
        fs_ = fs;
        dec_   = std::max(1, int(std::lround(fs / 16000.0)));
        decFs_ = fs / double(dec_);
        const double fc = decFs_ * 0.45;                 // anti-alias before decimation
        lpA_ = float(1.0 - std::exp(-2.0 * kPi * fc / fs));
        fftN_ = 256; hop_ = 128;
        hann_.resize(size_t(fftN_));
        for (int i = 0; i < fftN_; ++i)
            hann_[size_t(i)] = float(0.5 * (1.0 - std::cos(2.0 * kPi * i / (fftN_ - 1))));
        frameMid_.assign(size_t(fftN_), 0.f);
        frameSide_.assign(size_t(fftN_), 0.f);
        fftBuf_.assign(size_t(fftN_), {});
        midRe_.assign(size_t(fftN_ / 2 + 1), 0.f);
        midIm_.assign(size_t(fftN_ / 2 + 1), 0.f);
        prevMidMag_.assign(size_t(fftN_ / 2), 0.f);
        prevSideMag_.assign(size_t(fftN_ / 2), 0.f);
        reset();
    }
    void reset() noexcept {
        lpL_ = lpR_ = 0.f; decPhase_ = 0; pos_ = 0;
        n_ = 0; sL_ = sR_ = sLL_ = sRR_ = sLR_ = sM2_ = sS2_ = 0.0;
        peak_ = 0.0;
        bandMidE_.fill(0.0); bandSideE_.fill(0.0);
        bandLL_.fill(0.0); bandRR_.fill(0.0); bandLR_.fill(0.0);
        frames_ = 0; onsets_ = 0;
        fluxMean_ = 0.0; fluxM2_ = 0.0; lastOnset_ = -1e9;
        std::fill(frameMid_.begin(), frameMid_.end(), 0.f);
        std::fill(frameSide_.begin(), frameSide_.end(), 0.f);
        std::fill(prevMidMag_.begin(), prevMidMag_.end(), 0.f);
        std::fill(prevSideMag_.begin(), prevSideMag_.end(), 0.f);
    }

    // one raw sample (audio or worker thread)
    inline void push(float l, float r) noexcept {
        lpL_ += lpA_ * (l - lpL_);
        lpR_ += lpA_ * (r - lpR_);
        if (++decPhase_ >= dec_) { decPhase_ = 0; processDec_(lpL_, lpR_); }
    }

    void finalize(Features& f) noexcept {
        f.durationSec = n_ / decFs_;
        f.valid = (frames_ >= 4) && (n_ > 2.0) && std::isfinite(sLL_) && std::isfinite(sRR_);
        if (n_ > 2.0) {
            const double num = n_ * sLR_ - sL_ * sR_;
            const double den = std::sqrt(std::max((n_ * sLL_ - sL_ * sL_) *
                                                  (n_ * sRR_ - sR_ * sR_), 1e-12));
            f.globalCorr = std::clamp(num / den, -1.0, 1.0);
            f.midRmsDb   = 10.0 * std::log10(std::max(sM2_ / n_, 1e-12));
            f.sideRmsDb  = 10.0 * std::log10(std::max(sS2_ / n_, 1e-12));
            f.rmsDb      = 10.0 * std::log10(std::max((sLL_ + sRR_) / (2.0 * n_), 1e-12));
            f.leftRmsDb  = 10.0 * std::log10(std::max(sLL_ / n_, 1e-12));
            f.rightRmsDb = 10.0 * std::log10(std::max(sRR_ / n_, 1e-12));
            const double rmsLin = std::sqrt(std::max((sLL_ + sRR_) / (2.0 * n_), 1e-12));
            f.crestDb = 20.0 * std::log10(std::max(peak_, 1e-12) / rmsLin);
        }
        const double nf = std::max(double(frames_), 1.0);
        for (int b = 0; b < kLogBands; ++b) {
            f.bandMidDb[size_t(b)]  = 10.0 * std::log10(std::max(bandMidE_[size_t(b)]  / nf, 1e-12));
            f.bandSideDb[size_t(b)] = 10.0 * std::log10(std::max(bandSideE_[size_t(b)] / nf, 1e-12));
            f.bandLL[size_t(b)] = bandLL_[size_t(b)] / nf;
            f.bandRR[size_t(b)] = bandRR_[size_t(b)] / nf;
            f.bandLR[size_t(b)] = bandLR_[size_t(b)] / nf;
        }
        f.transientPerSec = (f.durationSec > 0.0) ? double(onsets_) / f.durationSec : 0.0;
    }

private:
    inline void processDec_(float l, float r) noexcept {
        const double m = 0.5 * (double(l) + r);
        const double s = 0.5 * (double(l) - r);
        n_ += 1.0;
        sL_ += l; sR_ += r; sLL_ += double(l) * l; sRR_ += double(r) * r; sLR_ += double(l) * r;
        sM2_ += m * m; sS2_ += s * s;
        const double al = std::fabs(double(l)), ar = std::fabs(double(r));
        if (al > peak_) peak_ = al;
        if (ar > peak_) peak_ = ar;
        frameMid_[size_t(pos_)]  = float(m);
        frameSide_[size_t(pos_)] = float(s);
        if (++pos_ == fftN_) {
            pos_ -= hop_;
            std::memmove(frameMid_.data(),  frameMid_.data()  + hop_, size_t(fftN_ - hop_) * sizeof(float));
            std::memmove(frameSide_.data(), frameSide_.data() + hop_, size_t(fftN_ - hop_) * sizeof(float));
            computeFrame_();
        }
    }

    void computeFrame_() noexcept {
        // Mid spectrum: store bins for the L/R reconstruction, band energy + flux
        for (int i = 0; i < fftN_; ++i) fftBuf_[size_t(i)] = {frameMid_[size_t(i)] * hann_[size_t(i)], 0.f};
        fftInplace_(fftBuf_);
        double flux = 0.0;
        for (int k = 1; k <= fftN_ / 2; ++k) {
            const float re = fftBuf_[size_t(k)].real();
            const float im = fftBuf_[size_t(k)].imag();
            midRe_[size_t(k)] = re; midIm_[size_t(k)] = im;
            const float mag = std::abs(fftBuf_[size_t(k)]);
            bandMidE_[size_t(bandIndexForHz(double(k) * decFs_ / fftN_))] += double(mag) * mag;
            const float pm = prevMidMag_[size_t(k - 1)];
            if (mag > pm) flux += mag - pm;
            prevMidMag_[size_t(k - 1)] = mag;
        }
        // Side spectrum
        for (int i = 0; i < fftN_; ++i) fftBuf_[size_t(i)] = {frameSide_[size_t(i)] * hann_[size_t(i)], 0.f};
        fftInplace_(fftBuf_);
        for (int k = 1; k <= fftN_ / 2; ++k) {
            const float sre = fftBuf_[size_t(k)].real();
            const float sim = fftBuf_[size_t(k)].imag();
            const float mag = std::abs(fftBuf_[size_t(k)]);
            const int b = bandIndexForHz(double(k) * decFs_ / fftN_);
            bandSideE_[size_t(b)] += double(mag) * mag;
            prevSideMag_[size_t(k - 1)] = mag;
            // L = M + S, R = M - S (the FFT is linear) -> per-band L/R/cross power
            const double lr = double(midRe_[size_t(k)]) + sre, li = double(midIm_[size_t(k)]) + sim;
            const double rr = double(midRe_[size_t(k)]) - sre, ri = double(midIm_[size_t(k)]) - sim;
            bandLL_[size_t(b)] += lr * lr + li * li;
            bandRR_[size_t(b)] += rr * rr + ri * ri;
            bandLR_[size_t(b)] += lr * rr + li * ri;
        }
        // transient = spectral flux above an adaptive threshold
        ++frames_;
        const double delta = flux - fluxMean_;
        fluxMean_ += delta / double(frames_);
        fluxM2_   += delta * (flux - fluxMean_);
        const double var  = (frames_ > 1) ? fluxM2_ / double(frames_ - 1) : 1e-12;
        const double tNow = double(frames_) * hop_ / decFs_;
        if (frames_ > 8 && flux > fluxMean_ + 3.0 * std::sqrt(var) + 1e-6 &&
            tNow - lastOnset_ > 0.03) { ++onsets_; lastOnset_ = tNow; }
    }

    void fftInplace_(std::vector<std::complex<float>>& a) noexcept {
        const size_t n = a.size();
        for (size_t i = 1, j = 0; i < n; ++i) {
            size_t bit = n >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            if (i < j) std::swap(a[i], a[j]);
        }
        for (size_t len = 2; len <= n; len <<= 1) {
            const float ang = float(-2.0 * kPi / double(len));
            const std::complex<float> wlen(std::cos(ang), std::sin(ang));
            for (size_t i = 0; i < n; i += len) {
                std::complex<float> w(1.f);
                for (size_t k = 0; k < len / 2; ++k) {
                    const auto u = a[i + k];
                    const auto v = a[i + k + len / 2] * w;
                    a[i + k] = u + v;
                    a[i + k + len / 2] = u - v;
                    w *= wlen;
                }
            }
        }
    }

    double fs_ = 44100.0, decFs_ = 16000.0;
    int dec_ = 3, decPhase_ = 0, fftN_ = 256, hop_ = 128, pos_ = 0;
    float lpA_ = 0.1f, lpL_ = 0.f, lpR_ = 0.f;
    double n_ = 0, sL_ = 0, sR_ = 0, sLL_ = 0, sRR_ = 0, sLR_ = 0, sM2_ = 0, sS2_ = 0;
    double peak_ = 0.0;
    std::vector<float> hann_, frameMid_, frameSide_, midRe_, midIm_, prevMidMag_, prevSideMag_;
    std::vector<std::complex<float>> fftBuf_;
    std::array<double, kLogBands> bandMidE_{}, bandSideE_{};
    std::array<double, kLogBands> bandLL_{}, bandRR_{}, bandLR_{};
    uint64_t frames_ = 0, onsets_ = 0;
    double fluxMean_ = 0.0, fluxM2_ = 0.0, lastOnset_ = -1e9;
};

// Convenience: run the extractor over a whole buffer (offline: tools, tests).
inline bool analyze(const float* L, const float* R, size_t n, double fs, Features& f) {
    if (!L || !R || n == 0 || fs <= 0.0) return false;
    FeatureExtractor ex;
    ex.prepare(fs);
    for (size_t i = 0; i < n; ++i) ex.push(L[i], R[i]);
    ex.finalize(f);
    return f.valid;
}

} // namespace aura::ai
