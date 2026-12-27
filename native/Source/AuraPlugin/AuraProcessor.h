#pragma once
// JUCE 8 wrapper around the JUCE-free AuraDSP core.
// Audio thread: processBlock() only reads cached parameter atomics and calls dsp.process().
#include <juce_audio_processors/juce_audio_processors.h>
#include <array>
#include <memory>
#include "AuraDSP/Processor.h"
#include "AuraAI/Analyzer.h"
#include "AuraAI/Apply.h"

namespace aura::plugin {

class AuraAudioProcessor final : public juce::AudioProcessor {
public:
    AuraAudioProcessor();
    ~AuraAudioProcessor() override;

    // --- AudioProcessor ---
    void prepareToPlay(double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    bool isBusesLayoutSupported(const BusesLayout& layouts) const override;
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "AURA 5-Band Stereo Imager"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    bool isMidiEffect() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return {}; }
    void changeProgramName(int, const juce::String&) override {}

    void getStateInformation(juce::MemoryBlock& destData) override;
    void setStateInformation(const void* data, int sizeInBytes) override;

    juce::AudioProcessorValueTreeState& parameters() noexcept { return apvts; }

    // ---- AI Assist (AuraAI) ----
    // Trigger from the message thread; the worker thread analyzes the latest
    // audio fed in processBlock() and applies the suggestion on the message thread.
    void requestAiAnalysis();
    bool hasAiSuggestion() const noexcept { return hasSuggestion_; }
    const aura::ai::Suggestion& lastAiSuggestion() const noexcept { return lastSuggestion_; }

private:
    struct BandControls {
        const std::atomic<float>* width     = nullptr;
        const std::atomic<float>* algo      = nullptr;
        const std::atomic<float>* spread    = nullptr;
        const std::atomic<float>* truephase = nullptr;
        const std::atomic<float>* dynThr    = nullptr;
        const std::atomic<float>* dynRange  = nullptr;
        const std::atomic<float>* plOn      = nullptr;
        const std::atomic<float>* plFast    = nullptr;
        const std::atomic<float>* preamp    = nullptr;
        const std::atomic<float>* solo      = nullptr;
        const std::atomic<float>* mute      = nullptr;
        const std::atomic<float>* bypass    = nullptr;
        const std::atomic<float>* enabled   = nullptr;
        const std::atomic<float>* lock      = nullptr;
        bool lastFast = false;
        bool fastInit = false;
    };

    void cacheParameterPointers();
    void applyParameters();
    void applyAiSuggestion(const aura::ai::Suggestion& s);

    juce::AudioProcessorValueTreeState apvts;
    aura::dsp::Processor dsp;
    aura::ai::Analyzer ai_;
    std::shared_ptr<std::atomic<bool>> alive_ = std::make_shared<std::atomic<bool>>(true);
    aura::ai::Suggestion lastSuggestion_{};
    bool hasSuggestion_ = false;
    juce::AudioParameterBool* aiAnalyzeParam_ = nullptr;

    std::array<BandControls, aura::dsp::kMaxBands> bands_{};
    const std::atomic<float>* xoverType_ = nullptr;
    const std::atomic<float>* xoverFreq_[aura::dsp::kMaxXovers] = {};
    const std::atomic<float>* dryWet_    = nullptr;
    const std::atomic<float>* delta_     = nullptr;
    const std::atomic<float>* monitor_   = nullptr;
    const std::atomic<float>* monoCheck_ = nullptr;
    const std::atomic<float>* phaseInv_  = nullptr;
    const std::atomic<float>* inGain_    = nullptr;
    const std::atomic<float>* outGain_   = nullptr;
    const std::atomic<float>* translation_ = nullptr;
    const std::atomic<float>* aiAmount_  = nullptr;
    const std::atomic<float>* aiProfile_ = nullptr;
    const std::atomic<float>* aiAnalyze_ = nullptr;
    bool lastAnalyzeTrigger_ = false;

    double fs_ = 44100.0;
    int maxBlock_ = 512;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AuraAudioProcessor)
};

} // namespace aura::plugin
