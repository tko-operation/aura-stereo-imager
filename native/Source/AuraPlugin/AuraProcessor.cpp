// JUCE 8 wrapper around the JUCE-free AuraDSP core.
#include "AuraProcessor.h"
#include "AuraParameters.h"
#include <juce_audio_utils/juce_audio_utils.h>

namespace aura::plugin {

namespace {

constexpr int kStateVersion = 1;

std::unique_ptr<juce::AudioParameterFloat> makeFloat(const juce::String& id, const juce::String& name,
                                                     float lo, float hi, float def, float skew = 1.0f,
                                                     const juce::String& suffix = {},
                                                     float interval = 0.0f) {
    juce::NormalisableRange<float> range(lo, hi, interval, skew);
    return std::make_unique<juce::AudioParameterFloat>(
        juce::ParameterID{ id, 1 }, name, range, def,
        juce::AudioParameterFloatAttributes().withLabel(suffix));
}

std::unique_ptr<juce::AudioParameterChoice> makeChoice(const juce::String& id, const juce::String& name,
                                                       const juce::StringArray& choices, int defIndex) {
    return std::make_unique<juce::AudioParameterChoice>(
        juce::ParameterID{ id, 1 }, name, choices, defIndex);
}

std::unique_ptr<juce::AudioParameterBool> makeBool(const juce::String& id, const juce::String& name, bool def) {
    return std::make_unique<juce::AudioParameterBool>(juce::ParameterID{ id, 1 }, name, def);
}

} // namespace

juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout() {
    juce::AudioProcessorValueTreeState::ParameterLayout layout;

    // ---- Global parameters ----
    layout.add(makeChoice("xover_type", "Crossover Type", { "Analog (LR4)", "Linear FIR" }, 0));
    const float defFreqs[aura::dsp::kMaxXovers] = { 150.f, 800.f, 3000.f, 8000.f };
    for (int i = 0; i < aura::dsp::kMaxXovers; ++i)
        layout.add(makeFloat("xover_freq" + juce::String(i + 1), "XOVER " + juce::String(i + 1),
                             20.f, 20000.f, defFreqs[i], 0.25f, "Hz"));

    layout.add(makeChoice("oversampling", "Oversampling (Realtime)", { "Off", "2x", "4x", "8x", "16x" }, 0));
    layout.add(makeChoice("oversampling_render", "Oversampling (Render)", { "Off", "2x", "4x", "8x", "16x" }, 3));

    layout.add(makeBool("extsc_on", "External Sidechain", false));
    layout.add(makeFloat("extsc_amount", "Ext SC Amount", 0.f, 100.f, 50.f, 1.0f, "%"));
    layout.add(makeBool("extsc_pre", "Ext SC Pre", false));

    layout.add(makeBool("global_link", "Global Band Link", false));
    layout.add(makeFloat("drywet", "Dry/Wet", 0.f, 100.f, 100.f, 1.0f, "%"));
    layout.add(makeBool("delta", "Delta", false));
    layout.add(makeChoice("monitor", "Monitor", { "Stereo", "Mono", "Mid", "Side", "Left", "Right", "Air" }, 0));
    layout.add(makeBool("monocheck", "Mono Check", false));
    layout.add(makeBool("phase_invert", "Phase Invert", false));
    layout.add(makeFloat("in_gain", "Input Gain", -24.f, 24.f, 0.f, 1.0f, "dB"));
    layout.add(makeFloat("out_gain", "Output Gain", -24.f, 24.f, 0.f, 1.0f, "dB"));
    layout.add(makeFloat("ai_amount", "AI Amount", 0.f, 100.f, 100.f, 1.0f, "%"));
    layout.add(makeChoice("ai_profile", "AI Profile", { "Club / Psytrance", "Modern Pop", "Organic / Acoustic", "Custom Reference" }, 0));
    layout.add(makeBool("ai_analyze", "AI Analyze (trigger)", false));
    layout.add(makeChoice("translation", "Translation Check", { "Off", "Phone", "Laptop", "BT Mono", "Club PA" }, 0));
    layout.add(makeChoice("mode", "Mode", { "AI Assist", "Deep Dive" }, 1));

    // ---- Per-band parameters (registered for all versions, stable IDs) ----
    for (int i = 0; i < aura::dsp::kMaxBands; ++i) {
        const juce::String n = bandName(i);
        layout.add(makeFloat(bandId(i, "width"), n + " Width", 0.f, 200.f, 100.f, 1.0f, "%"));
        layout.add(makeChoice(bandId(i, "algo"), n + " Algorithm", { "MS", "M2S", "Spread", "TruePhase" }, 0));
        layout.add(makeFloat(bandId(i, "spread"), n + " Spread", 0.f, 40.f, 0.f, 1.0f, "ms"));
        layout.add(makeFloat(bandId(i, "truephase"), n + " TruePhase", 0.f, 20.f, 0.f, 1.0f, "ms"));
        layout.add(makeFloat(bandId(i, "dyn_thr"), n + " Dyn Width Threshold", -60.f, 0.f, -24.f, 1.0f, "dB"));
        layout.add(makeFloat(bandId(i, "dyn_range"), n + " Dyn Width Range", 0.f, 100.f, 0.f, 1.0f, "%"));
        layout.add(makeBool(bandId(i, "pl_on"), n + " Phase Limiter", false));
        layout.add(makeChoice(bandId(i, "pl_speed"), n + " Phase Limiter Speed", { "Fast", "Slow" }, 1));
        layout.add(makeChoice(bandId(i, "preamp"), n + " Preamp", { "Clean", "Warm", "Drive" }, 0));
        layout.add(makeFloat(bandId(i, "depth"), n + " Depth", 0.f, 100.f, 0.f, 1.0f, "%"));
        layout.add(makeBool(bandId(i, "solo"), n + " Solo", false));
        layout.add(makeBool(bandId(i, "mute"), n + " Mute", false));
        layout.add(makeBool(bandId(i, "bypass"), n + " Bypass", false));
        layout.add(makeBool(bandId(i, "enabled"), n + " Enabled (Deletion)", true));
        layout.add(makeBool(bandId(i, "lock"), n + " AI Lock", false));
    }
    return layout;
}

// ============================================================================
AuraAudioProcessor::AuraAudioProcessor()
    : AudioProcessor(BusesProperties()
          .withInput("Input", juce::AudioChannelSet::stereo(), true)
          .withInput("Sidechain", juce::AudioChannelSet::stereo(), false)
          .withOutput("Output", juce::AudioChannelSet::stereo(), true)),
      apvts(*this, nullptr, "PARAMS", createParameterLayout()) {
    cacheParameterPointers();
    aiAnalyzeParam_ = dynamic_cast<juce::AudioParameterBool*>(apvts.getParameter("ai_analyze"));
    ai_.setDoneCallback([this](const aura::ai::Suggestion& s) {
        auto alive = alive_;
        juce::MessageManager::callAsync([this, alive, s] {
            if (!alive->load()) return;
            applyAiSuggestion(s);                // writes APVTS; smoothing is handled by the DSP layer
            if (aiAnalyzeParam_) aiAnalyzeParam_->setValueNotifyingHost(0.f); // re-arm the trigger
        });
    });
}

AuraAudioProcessor::~AuraAudioProcessor() {
    alive_->store(false);
    ai_.shutdown();
}

void AuraAudioProcessor::cacheParameterPointers() {
    for (int i = 0; i < aura::dsp::kMaxBands; ++i) {
        auto& b = bands_[size_t(i)];
        b.width     = apvts.getRawParameterValue(bandId(i, "width"));
        b.algo      = apvts.getRawParameterValue(bandId(i, "algo"));
        b.spread    = apvts.getRawParameterValue(bandId(i, "spread"));
        b.truephase = apvts.getRawParameterValue(bandId(i, "truephase"));
        b.dynThr    = apvts.getRawParameterValue(bandId(i, "dyn_thr"));
        b.dynRange  = apvts.getRawParameterValue(bandId(i, "dyn_range"));
        b.plOn      = apvts.getRawParameterValue(bandId(i, "pl_on"));
        b.plFast    = apvts.getRawParameterValue(bandId(i, "pl_speed"));
        b.preamp    = apvts.getRawParameterValue(bandId(i, "preamp"));
        b.solo      = apvts.getRawParameterValue(bandId(i, "solo"));
        b.mute      = apvts.getRawParameterValue(bandId(i, "mute"));
        b.bypass    = apvts.getRawParameterValue(bandId(i, "bypass"));
        b.enabled   = apvts.getRawParameterValue(bandId(i, "enabled"));
        b.lock      = apvts.getRawParameterValue(bandId(i, "lock"));
    }
    xoverType_ = apvts.getRawParameterValue("xover_type");
    for (int i = 0; i < aura::dsp::kMaxXovers; ++i)
        xoverFreq_[i] = apvts.getRawParameterValue("xover_freq" + juce::String(i + 1));
    dryWet_    = apvts.getRawParameterValue("drywet");
    delta_     = apvts.getRawParameterValue("delta");
    monitor_   = apvts.getRawParameterValue("monitor");
    monoCheck_ = apvts.getRawParameterValue("monocheck");
    phaseInv_  = apvts.getRawParameterValue("phase_invert");
    inGain_    = apvts.getRawParameterValue("in_gain");
    outGain_   = apvts.getRawParameterValue("out_gain");
    translation_ = apvts.getRawParameterValue("translation");
    aiAmount_  = apvts.getRawParameterValue("ai_amount");
    aiProfile_ = apvts.getRawParameterValue("ai_profile");
    aiAnalyze_ = apvts.getRawParameterValue("ai_analyze");
    // NOTE: oversampling, extsc_*, global_link, mode and b*_depth are registered
    // in the schema but not wired into the v1 DSP yet (v1.5 stages).
}

void AuraAudioProcessor::prepareToPlay(double sampleRate, int samplesPerBlock) {
    fs_ = sampleRate > 0.0 ? sampleRate : 44100.0;
    maxBlock_ = juce::jmax(32, samplesPerBlock);
    dsp.prepare(fs_, maxBlock_);
    setLatencySamples(dsp.latencySamples());
    applyParameters();
    ai_.prepare(fs_, 30); // 30 s ring, ~1.4M stereo frames
}

void AuraAudioProcessor::releaseResources() { ai_.shutdown(); }

void AuraAudioProcessor::requestAiAnalysis() {
    const int prof = aiProfile_ ? juce::jlimit(0, 3, int(std::lround(aiProfile_->load()))) : 0;
    ai_.requestAnalysis(static_cast<aura::ai::ProfileId>(prof));
}

void AuraAudioProcessor::applyAiSuggestion(const aura::ai::Suggestion& s) {
    // 1) current plugin state + band locks from the UI/APVTS
    aura::ai::Params cur{};
    aura::ai::BandLocks locks{};
    for (int k = 0; k < aura::dsp::kMaxXovers; ++k)
        cur.freqs[size_t(k)] = xoverFreq_[k] ? xoverFreq_[k]->load() : 1000.f;
    for (int i = 0; i < aura::dsp::kMaxBands; ++i) {
        const auto& b = bands_[size_t(i)];
        locks.band[size_t(i)] = b.lock && b.lock->load() > 0.5f;
        cur.widths[size_t(i)]  = b.width  ? b.width->load() / 100.f : 1.f;
        cur.algo[size_t(i)]    = (b.algo && b.algo->load() > 0.5f) ? aura::ai::AlgoM2S : aura::ai::AlgoMS;
        cur.spreadMs[size_t(i)] = b.spread ? b.spread->load() : 0.f;
    }
    // 2) blend with the suggestion; amount 0 = no change, 1 = full suggestion
    const float amount = (aiAmount_ ? aiAmount_->load() : 100.f) / 100.f;
    const aura::ai::Params next = aura::ai::applySuggestion(cur, s, locks, amount);

    // 3) write back to APVTS (the DSP smooths the changes in applyParameters())
    auto setParam = [this](const juce::String& id, float plain) {
        if (auto* p = apvts.getParameter(id)) {
            const auto& r = p->getNormalisableRange();
            p->setValueNotifyingHost(r.convertTo0to1(juce::jlimit(r.start, r.end, plain)));
        }
    };
    for (int k = 0; k < aura::dsp::kMaxXovers; ++k)
        setParam("xover_freq" + juce::String(k + 1), next.freqs[size_t(k)]);
    for (int i = 0; i < aura::dsp::kMaxBands; ++i) {
        setParam(bandId(i, "width"), next.widths[size_t(i)] * 100.f);
        setParam(bandId(i, "algo"), next.algo[size_t(i)] == aura::ai::AlgoM2S ? 1.f : 0.f);
        setParam(bandId(i, "spread"), next.spreadMs[size_t(i)]);
    }
    lastSuggestion_ = s;
    hasSuggestion_ = true;
}

bool AuraAudioProcessor::isBusesLayoutSupported(const BusesLayout& layouts) const {
    // Main input/output must be stereo; the sidechain bus may be stereo or disabled.
    if (layouts.getMainInputChannelSet() != juce::AudioChannelSet::stereo()) return false;
    if (layouts.getMainOutputChannelSet() != juce::AudioChannelSet::stereo()) return false;
    return true;
}

void AuraAudioProcessor::applyParameters() {
    // ---- global ----
    const int xoType = xoverType_ ? int(std::lround(xoverType_->load())) : 0;
    dsp.setCrossoverType(xoType == 0 ? aura::dsp::CrossoverType::LR4
                                     : aura::dsp::CrossoverType::LinearFIR);
    if (dsp.latencySamples() != getLatencySamples())
        setLatencySamples(dsp.latencySamples());

    std::array<float, aura::dsp::kMaxXovers> f{};
    for (int i = 0; i < aura::dsp::kMaxXovers; ++i)
        f[size_t(i)] = xoverFreq_[i] ? xoverFreq_[i]->load() : 1000.f;
    dsp.setXoverFreqs(f);

    dsp.setDryWet((dryWet_ ? dryWet_->load() : 100.f) / 100.f);
    dsp.setDelta(delta_ && delta_->load() > 0.5f);

    aura::dsp::Monitor mon = aura::dsp::Monitor::Stereo;
    if (monoCheck_ && monoCheck_->load() > 0.5f) {
        mon = aura::dsp::Monitor::Mono;
    } else if (monitor_) {
        const int m = juce::jlimit(0, 6, int(std::lround(monitor_->load())));
        mon = static_cast<aura::dsp::Monitor>(m);
    }
    dsp.setMonitor(mon);

    // Translation Check (listen-only speaker model, after the Monitor matrix)
    dsp.setTranslation(static_cast<aura::dsp::TranslationMode>(
        juce::jlimit(0, 4, int(std::lround(translation_ ? translation_->load() : 0.f)))));

    dsp.setInputGain(juce::Decibels::decibelsToGain(inGain_ ? inGain_->load() : 0.f));
    dsp.setOutputGain(juce::Decibels::decibelsToGain(outGain_ ? outGain_->load() : 0.f));

    // ---- per band ----
    for (int i = 0; i < aura::dsp::kMaxBands; ++i) {
        auto& b = bands_[size_t(i)];
        auto& ch = dsp.band(i);

        ch.width.set(b.width ? b.width->load() / 100.0 : 1.0);
        ch.dynThrDb.set(b.dynThr ? b.dynThr->load() : -24.f);
        ch.dynRange.set(b.dynRange ? b.dynRange->load() / 100.0 : 0.0);

        const bool fast = b.plFast && b.plFast->load() > 0.5f;
        if (!b.fastInit || fast != b.lastFast) {
            ch.limiter().setSpeed(fs_, fast);
            b.lastFast = fast;
            b.fastInit = true;
        }
        ch.plOn = b.plOn && b.plOn->load() > 0.5f;
        ch.plFast = fast;
        ch.preampMode = b.preamp ? int(std::lround(b.preamp->load())) : 0;
        ch.solo   = b.solo   && b.solo->load() > 0.5f;
        ch.mute   = b.mute   && b.mute->load() > 0.5f;
        ch.bypass = b.bypass && b.bypass->load() > 0.5f;

        // Algo: 0 = MS (no spatial stage), 1 = M2S, 2 = Spread, 3 = TruePhase.
        // v1 core exposes M2S/Spread through M2SSpread (amount + delay) and
        // TruePhase through its fractional delay; "MS" disables both.
        const int algo = b.algo ? int(std::lround(b.algo->load())) : 0;
        const float spreadMs = b.spread ? b.spread->load() : 0.f;
        const float tpMs = b.truephase ? b.truephase->load() : 0.f;
        ch.m2s().amount().set(algo == 1 || algo == 2 ? 1.0 : 0.0);
        ch.m2s().spreadMs().set(algo == 1 || algo == 2 ? spreadMs : 0.0);
        ch.truePhase().ms().set(algo == 3 ? tpMs : 0.0);

        dsp.setBandEnabled(i, b.enabled && b.enabled->load() > 0.5f);
    }
}

void AuraAudioProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer&) {
    juce::ScopedNoDenormals noDenormals;
    const int numSamples = buffer.getNumSamples();
    if (numSamples <= 0 || buffer.getNumChannels() < 2) return;

    applyParameters();

    float* l = buffer.getWritePointer(0);
    float* r = buffer.getWritePointer(1);
    const bool invert = phaseInv_ && phaseInv_->load() > 0.5f;

    // Rising edge on ai_analyze starts a background analysis of the latest audio.
    const bool trig = aiAnalyze_ && aiAnalyze_->load() > 0.5f;
    if (trig && !lastAnalyzeTrigger_)
        ai_.requestAnalysis(static_cast<aura::ai::ProfileId>(
            aiProfile_ ? juce::jlimit(0, 3, int(std::lround(aiProfile_->load()))) : 0));
    lastAnalyzeTrigger_ = trig;

    // Process in chunks that fit the pre-allocated DSP block size.
    for (int off = 0; off < numSamples; off += maxBlock_) {
        const int n = juce::jmin(maxBlock_, numSamples - off);
        ai_.feed(l + off, r + off, n); // lock-free push of the input audio
        dsp.process(l + off, r + off, n);
        if (invert) {
            for (int i = 0; i < n; ++i) { l[off + i] = -l[off + i]; r[off + i] = -r[off + i]; }
        }
    }
}

juce::AudioProcessorEditor* AuraAudioProcessor::createEditor() {
    return new juce::GenericAudioProcessorEditor(*this);
}

void AuraAudioProcessor::getStateInformation(juce::MemoryBlock& destData) {
    auto state = apvts.copyState();
    state.setProperty("stateVersion", kStateVersion, nullptr);
    if (auto xml = state.createXml())
        copyXmlToBinary(*xml, destData);
}

void AuraAudioProcessor::setStateInformation(const void* data, int sizeInBytes) {
    if (auto xml = getXmlFromBinary(data, sizeInBytes)) {
        if (xml->hasTagName(apvts.state.getType())) {
            auto state = juce::ValueTree::fromXml(*xml);
            // Future migrations: read state.getProperty("stateVersion") and upgrade.
            apvts.replaceState(state);
        }
    }
}

} // namespace aura::plugin

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() {
    return new aura::plugin::AuraAudioProcessor();
}
