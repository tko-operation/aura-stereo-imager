#pragma once
#include <atomic>
#include <thread>
#include <mutex>
#include <condition_variable>
#include <functional>
#include <array>
#include <chrono>
#include <algorithm>
#include "SpscRing.h"
#include "FeatureExtractor.h"
#include "SuggestEngine.h"

namespace aura::ai {

// Background analyzer: audio thread feeds a lock-free ring; the worker thread
// extracts features and publishes a Suggestion through a seqlock snapshot.
// Define AURA_NO_THREADS for WASM / single-threaded builds (analysis runs inline).
class Analyzer {
public:
    using DoneCb = std::function<void(const Suggestion&)>;

    Analyzer() = default;
    ~Analyzer() { shutdown(); }
    Analyzer(const Analyzer&) = delete;
    Analyzer& operator=(const Analyzer&) = delete;

    void prepare(double fs, size_t ringSeconds = 30) {
        shutdown();
        fs_ = fs;
        ring_.prepare(size_t(fs * double(ringSeconds)) + 1024);
        seq_.store(0, std::memory_order_relaxed);
#ifndef AURA_NO_THREADS
        stop_ = false;
        pending_ = false;
        running_.store(false, std::memory_order_release);
        worker_ = std::thread([this] { workerLoop_(); });
#endif
    }
    void shutdown() {
        {
            std::lock_guard<std::mutex> lk(mu_);
            stop_ = true;
        }
        cv_.notify_all();
        if (worker_.joinable()) worker_.join();
        running_.store(false, std::memory_order_release);
    }
    void setDoneCallback(DoneCb cb) {
        std::lock_guard<std::mutex> lk(mu_);
        cb_ = std::move(cb);
    }

    // AUDIO THREAD: no locks, no allocation, no waiting
    void feed(const float* l, const float* r, int n) noexcept {
        for (int i = 0; i < n; ++i) ring_.push({l[i], r[i]});
    }

    bool requestAnalysis(ProfileId id) {
#ifdef AURA_NO_THREADS // WASM: run on the calling thread (demo purposes)
        runAnalysis_(id);
        return true;
#else
        std::lock_guard<std::mutex> lk(mu_);
        if (running_.load(std::memory_order_acquire)) return false;
        running_.store(true, std::memory_order_release);
        pending_ = true; reqId_ = id;
        cv_.notify_one();
        return true;
#endif
    }
    bool isRunning() const noexcept { return running_.load(std::memory_order_acquire); }

    // Snapshot from the double buffer — safe to read from any thread.
    bool latest(Suggestion& out) const noexcept {
        for (int attempt = 0; attempt < 4; ++attempt) {
            const uint64_t s1 = seq_.load(std::memory_order_acquire);
            if (s1 == 0 || (s1 & 1u) != 0) return false; // empty or writer active
            const uint64_t completed = s1 >> 1;          // number of finished analyses
            out = slots_[(completed - 1) & 1].data;
            if (seq_.load(std::memory_order_acquire) == s1) return true;
        }
        return false;
    }

private:
    struct Slot { Suggestion data{}; };

    void runAnalysis_(ProfileId id) {
        const auto t0 = std::chrono::steady_clock::now();
        FeatureExtractor ex;
        ex.prepare(fs_);
        StereoFrame tmp[4096];
        const double budgetSec = 10.0;
        double got = 0.0;
        for (;;) {
            if (std::chrono::steady_clock::now() - t0 > std::chrono::milliseconds(1500)) break;
            if (got >= budgetSec) break;
            const size_t n = ring_.pop(tmp, 4096);
            if (n == 0) break;
            const size_t lim = std::min(n, size_t((budgetSec - got) * fs_));
            for (size_t i = 0; i < lim; ++i) ex.push(tmp[i].l, tmp[i].r);
            got += double(lim) / fs_;
            if (lim < n) break;
        }
        ring_.clear(); // only the freshest material is analyzed
        Features f;
        ex.finalize(f);
        Suggestion s;
        SuggestEngine::suggest(f, id, s);

        // seqlock publish: odd seq = writing, even = stable
        const uint64_t cur = seq_.load(std::memory_order_relaxed);
        const uint64_t completed = cur >> 1;
        seq_.store(cur + 1, std::memory_order_release);
        slots_[completed & 1].data = s;
        seq_.store(cur + 2, std::memory_order_release);

        DoneCb cb;
        { std::lock_guard<std::mutex> lk(mu_); running_.store(false, std::memory_order_release); cb = cb_; }
        if (cb) cb(s);
    }
    void workerLoop_() {
        std::unique_lock<std::mutex> lk(mu_);
        while (!stop_) {
            cv_.wait(lk, [&] { return stop_ || pending_; });
            if (stop_) return;
            pending_ = false;
            const ProfileId id = reqId_;
            lk.unlock();
            runAnalysis_(id);
            lk.lock();
        }
    }

    double fs_ = 44100.0;
    SpscRing<StereoFrame> ring_;
    std::mutex mu_;
    std::condition_variable cv_;
    bool stop_ = false, pending_ = false;
    std::atomic<bool> running_{false};
    ProfileId reqId_ = ProfileId::Club;
    DoneCb cb_;
    std::thread worker_;
    std::array<Slot, 2> slots_{};
    std::atomic<uint64_t> seq_{0};
};

} // namespace aura::ai
