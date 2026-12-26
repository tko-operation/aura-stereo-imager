#pragma once
#include <vector>
#include <algorithm>

namespace aura::dsp {

// Circular delay line with linear interpolation.
// read(d): d = delay in samples [0, maxDelay]. tick(x, 0) == x.
class DelayLine {
public:
    void prepare(int maxDelaySamples) {
        size_ = maxDelaySamples + 2; // +2 interpolation margin
        buf_.assign(size_t(size_), 0.0f);
        write_ = 0;
    }
    void reset() noexcept {
        std::fill(buf_.begin(), buf_.end(), 0.0f);
        write_ = 0;
    }
    int maxDelay() const noexcept { return size_ - 2; }

    inline void push(float x) noexcept {
        buf_[size_t(write_)] = x;
        if (++write_ >= size_) write_ = 0;
    }
    inline float read(float d) const noexcept {
        float rp = float(write_) - 1.0f - d;
        while (rp < 0.0f) rp += float(size_);
        const int   i0   = int(rp);
        const int   i1   = (i0 + 1) % size_;
        const float frac = rp - float(i0);
        return buf_[size_t(i0)] + frac * (buf_[size_t(i1)] - buf_[size_t(i0)]);
    }
    inline float tick(float x, float d) noexcept {
        push(x);
        return read(d);
    }
private:
    std::vector<float> buf_;
    int size_ = 0, write_ = 0;
};

} // namespace aura::dsp
