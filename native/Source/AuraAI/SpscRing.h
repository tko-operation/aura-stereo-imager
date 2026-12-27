#pragma once
#include <atomic>
#include <vector>
#include <cstddef>

namespace aura::ai {

struct StereoFrame { float l, r; };

// Single-producer single-consumer ring. The audio thread pushes without locks;
// when full, the oldest frame is dropped (analysis uses the latest material).
template <typename T>
class SpscRing {
public:
    void prepare(size_t minCap) {
        size_t cap = 16;
        while (cap < minCap) cap <<= 1;
        buf_.assign(cap, T{});
        mask_ = cap - 1;
        head_.store(0, std::memory_order_relaxed);
        tail_.store(0, std::memory_order_relaxed);
    }
    void push(const T& v) noexcept {
        const size_t h = head_.load(std::memory_order_relaxed);
        const size_t t = tail_.load(std::memory_order_acquire);
        if (h - t >= buf_.size())
            tail_.store(t + 1, std::memory_order_release); // drop-oldest
        buf_[h & mask_] = v;
        head_.store(h + 1, std::memory_order_release);
    }
    size_t pop(T* dst, size_t maxN) noexcept {
        const size_t h = head_.load(std::memory_order_acquire);
        const size_t t = tail_.load(std::memory_order_relaxed);
        size_t n = h - t;
        if (n > maxN) n = maxN;
        for (size_t i = 0; i < n; ++i) dst[i] = buf_[(t + i) & mask_];
        tail_.store(t + n, std::memory_order_release);
        return n;
    }
    void clear() noexcept {
        tail_.store(head_.load(std::memory_order_acquire), std::memory_order_release);
    }
    size_t capacity() const noexcept { return buf_.size(); }
private:
    std::vector<T> buf_;
    size_t mask_ = 0;
    std::atomic<size_t> head_{0}, tail_{0};
};

} // namespace aura::ai
