#pragma once
// JUCE 8 wrapper around the JUCE-free AuraDSP core.
// Audio thread: processBlock() only reads cached parameter atomics and calls dsp.process().
#include <juce_audio_processors/juce_audio_processors.h>
#include <array>
#include "AuraDSP/Processor.h"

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
        bool lastFast = false;
        bool fastInit = false;
    };

    void cacheParameterPointers();
    void applyParameters();

    juce::AudioProcessorValueTreeState apvts;
    aura::dsp::Processor dsp;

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

    double fs_ = 44100.0;
    int maxBlock_ = 512;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AuraAudioProcessor)
};

} // namespace aura::plugin
