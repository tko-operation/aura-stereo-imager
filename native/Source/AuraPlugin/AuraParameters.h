#pragma once
// APVTS parameter schema for the AURA JUCE wrapper (JUCE 8).
// All spec parameters are registered here from v1.0 on, with stable IDs, so
// presets and DAW sessions stay compatible when later versions add UI/stages.
#include <juce_audio_processors/juce_audio_processors.h>

namespace aura::plugin {

juce::AudioProcessorValueTreeState::ParameterLayout createParameterLayout();

inline juce::String bandId(int band0, const char* name) {
    return "b" + juce::String(band0 + 1) + "_" + name;
}

inline juce::String bandName(int band0) {
    static const char* names[] = { "Low", "Mid-Low", "Mid", "Hi-Mid", "Hi" };
    return names[band0];
}

} // namespace aura::plugin
