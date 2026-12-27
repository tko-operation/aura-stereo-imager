// Small in-place radix-2 FFT (float, real + imaginary planes). Deterministic, no allocation in forward().
#pragma once
#include <vector>
#include <cmath>
#include <cstddef>
#include "AiTypes.h"
#include "../AuraDSP/DspTypes.h"

namespace aura::ai {

class Fft {
public:
    explicit Fft(int log2n) : n_(size_t(1) << log2n) {
        bitrev_.resize(n_);
        for (size_t i = 1, j = 0; i < n_; ++i) {
            size_t bit = n_ >> 1;
            for (; j & bit; bit >>= 1) j ^= bit;
            j ^= bit;
            bitrev_[i] = j;
        }
        cos_.resize(n_ / 2);
        sin_.resize(n_ / 2);
        for (size_t k = 0; k < n_ / 2; ++k) {
            const double ang = -2.0 * aura::dsp::kPi * double(k) / double(n_);
            cos_[k] = float(std::cos(ang));
            sin_[k] = float(std::sin(ang));
        }
    }

    size_t size() const noexcept { return n_; }

    // Forward DFT (e^{-i 2 pi k n / N}); natural order in, natural order out.
    void forward(float* re, float* im) const noexcept {
        for (size_t i = 0; i < n_; ++i) {
            const size_t j = bitrev_[i];
            if (i < j) { std::swap(re[i], re[j]); std::swap(im[i], im[j]); }
        }
        for (size_t len = 2; len <= n_; len <<= 1) {
            const size_t half = len >> 1;
            const size_t step = n_ / len;
            for (size_t i = 0; i < n_; i += len) {
                for (size_t k = 0; k < half; ++k) {
                    const float wr = cos_[k * step];
                    const float wi = sin_[k * step];
                    const size_t a = i + k, b = a + half;
                    const float tr = re[b] * wr - im[b] * wi;
                    const float ti = re[b] * wi + im[b] * wr;
                    re[b] = re[a] - tr;
                    im[b] = im[a] - ti;
                    re[a] += tr;
                    im[a] += ti;
                }
            }
        }
    }

private:
    size_t n_;
    std::vector<size_t> bitrev_;
    std::vector<float> cos_, sin_;
};

} // namespace aura::ai
