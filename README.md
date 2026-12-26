# AURA — 5-Band AI Stereo Imager Pro

AURA is a 5-band stereo imager: per-band Width **and** Depth, M-to-S / Spread / TruePhase spatial tools, a Phase Limiter, Dynamic Width, Band Deletion, Delta listening, LRMSA monitoring and a track-aware AI assistant. It starts from an AI suggestion (AI Assist) and lets you go as deep as you want (Deep Dive).

This repository is the **web edition** of the AURA v2.0 specification: the complete DSP chain runs in a real-time `AudioWorkletProcessor` (plain JS, no allocations in `process()`, deterministic) and the UI is a Next.js app that deploys to Vercel. The native VST3 / AU / AAX (JUCE 8 + C++20) port and the ONNX upgrade path are described in the [roadmap](#roadmap).

## Live demo

- Live app: **https://aura-stereo-imager.vercel.app**
- Guided tour (shareable walkthrough for reviewers / subscribers): **https://aura-stereo-imager.vercel.app/tour**
- Source: **https://github.com/tko-operation/aura-stereo-imager**
- Build prompt for the Explainer & Visual Effects layer (for Manu): [`docs/MANU_PROMPT.md`](docs/MANU_PROMPT.md)

Open the app URL, press **Demo loop**, then **✦ AI Analyze**. Or open `/tour` to watch the 90-second auto-playing tour with animated explainers (chapter deep links: `/tour?step=bands`, `/tour?step=ai`, `/tour?step=roadmap`).

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run typecheck  # tsc --noEmit
npm run test:dsp   # headless DSP regression tests (null tests, deletion sums, meters…)
```

Requirements: Node 20+ (CI uses Node 22).

## Features

### DSP (AudioWorklet — `public/worklet/aura-worklet.js`)

- **5 adjustable bands** with 4 draggable crossovers + **Band Deletion** (3–5 bands). Deleting a band removes its boundary and merges the band into its lower neighbour (Low merges right). No hole in the spectrum — different from Mute.
- **Crossover bank** (LP stack + subtraction, sum = delayed input always):
  - **Analog / Minimum-Phase**: 4th-order Linkwitz-Riley (24 dB/oct), ~0 latency.
  - **Digital Linear-Phase**: windowed-sinc FIR (Blackman-Harris, 127 taps), latency reported in the UI.
  - **Hybrid**: LR4 + delay for crossovers below 1 kHz, 63-tap Blackman FIR above 1 kHz.
- **Per-band chain** (in canonical order): Preamp → M2S / Spread → TruePhase → Dynamic Width → M/S Width → Phase Limiter → Depth → S/M/B.
  - **Preamp**: Clean / Warm (tanh + even-harmonic bias) / Drive (soft-clip + HF rounding).
  - **M-to-S / Spread**: all-pass chain + R-channel delay 0–40 ms, M2S adds a Mid→Side component.
  - **TruePhase**: fractional delay 0–20 ms.
  - **Dynamic Width**: RMS/peak envelope follower with Threshold (−60…0 dB) and Range (0–100 %), or driven by external sidechain.
  - **M/S Width**: 0–200 %, one-pole smoothed (~30 ms).
  - **Phase Limiter**: soft Side-energy limiter (`ratio = Side_RMS / (Mid_RMS + ε)`), FAST (~5 ms) / SLOW (~75 ms) + LIMIT on/off.
  - **Depth / Distance**: all-pass chain + pre-delay + HF damping (0–100 %).
  - **Solo / Mute / Bypass**.
- **Oversampling**: Off / 2× / 4× with polyphase FIR up/down-sampling around the wet chain. (The spec's 8× / 16× offline profile is for the native master build; the web edition follows the spec note "2×–4× for Web Audio / WASM".) Latency shown in the meter panel.
- **External sidechain**: load a second audio file (e.g. a kick); Internal / External, PRE / POST detector position, SC Amount.
- **Global**: Dry/Wet, Delta (Processed − Dry, latency compensated), Global Band Linking, Input/Output gain, Phase invert.
- **Monitor matrix**: Stereo, L, R, M, S, A (Side high-passed > 8 kHz), Mono.
- **Metering**: per-band Pearson correlation (colour-coded), global correlation, goniometer, spectrum taps for L/R/M/S.

### AI analysis (deterministic DSP + heuristics, no ML runtime)

- Lock-free-style snapshot of the loaded track is analyzed on the main thread in async chunks (progress + cancel, never blocks the audio thread).
- Features: STFT band power, M/S power ratio, per-band correlation `(Pm − Ps) / (Pm + Ps)`, onset density, bass share, global Pearson correlation.
- Genre profiles: **Auto-detect**, **Club / Psytrance**, **Modern Pop / Electronic**, **Organic / Acoustic**.
- Suggestions: crossovers at smoothed spectral valleys, per-band Width (modulated by band correlation; Low kept narrow when it is not mono-compatible), Depth, Phase Limiter enable, phase warnings (e.g. negative correlation, Side > Mid).
- **Lock** per band protects both crossover edges, Width and Depth. **AI Amount** interpolates: linear for Width/Depth, log for crossovers. Suggestions show as a white ghost overlay on the spectrum.

### UI

- Top bar: AI Assist / Deep Dive, A/B, preset manager (factory + user presets in localStorage), oversampling, XOVER type, Ext SC, Delta, Phase, Monitor, transport (Demo loop / Load audio / Mic).
- Horizontal interactive spectrum: Normal, Split L/R, Split M/S, Overlay (AI ghost). Drag handles/lines to move crossovers, double-click a band to delete / restore it. Band correlation strip at the bottom, width bars at the top.
- 5 colour-coded band cards: Width knob, S/M/B, Lock, correlation, expandable Deep Dive controls.
- Master panel: Dry/Wet, AI Amount, SC Amount, In/Out gain, Global Link, Mono Check, extended global correlation meter.
- Resizable UI (CSS grid, no hard-coded pixel layouts), keyboard-accessible knobs (arrows, Home/End, double-click reset, Shift = fine).

## How to use

1. Press **Demo loop** (built-in 8 s 126 BPM mix) or **Load audio** (mp3 / wav / flac / ogg…). **Mic** uses the microphone / line input.
2. Press **✦ AI Analyze** — choose a profile first (or leave Auto-detect). AURA measures the track and applies the suggestion with the **AI Amount** (default 70 %). Lock any band that you do not want the AI to touch.
3. Tweak: drag crossovers in the spectrum, drag Width knobs, open **Deep Dive** cards for Spread, TruePhase, Dynamic Width, Phase Limiter, Preamp and Depth.
4. Use **Δ Delta** to hear only what AURA added/removed, **Mono Check** for phase, **Monitor** L/R/M/S/A for LRMSA checks, **A/B** to compare two settings.
5. **Save** stores a user preset in the browser. Reload the page — state is not auto-saved (presets are).

## Architecture

```
app/                        Next.js App Router (layout, page, tour/, globals.css, icon)
docs/MANU_PROMPT.md         Marathon prompt: Explainer & Visual Effects layer brief for Manu
public/worklet/
  aura-worklet.js           AURA DSP core: AudioWorkletProcessor (plain JS, deterministic,
                            pre-allocated buffers, zero allocations in process())
src/
  lib/
    params.ts               Parameter schema, defaults, band colours, factory presets
    engine.ts               AudioContext / worklet node / analyser taps / transport
    ai.ts                   Feature extraction (FFT, STFT) + heuristic SuggestEngine
    fft.ts                  Radix-2 FFT
    demoTrack.ts            Deterministic built-in demo loop generator
  components/
    AuraApp.tsx             State owner, presets, A/B, AI orchestration
    tour/
      TourApp.tsx           Shareable guided tour controller (autoplay, chapters, ?step= deep links)
      TourVisual.tsx        Canvas scene engine: 8 animated explainer scenes
      tourSteps.ts          Tour chapter content + durations
    TopBar.tsx              Mode / transport / analyze / global DSP switches
    SpectrumView.tsx        Interactive 5-band spectrum + AI ghost + correlation strip
    Goniometer.tsx          Vectorscope from post L/R taps
    BandCard.tsx            Per-band card + Deep Dive controls
    MasterPanel.tsx         Master knobs, Global Link, Mono Check, correlation meter
    ui.tsx                  Knob, Range, Seg, Chip
tests/dsp-null-test.mjs     Headless worklet tests (vm sandbox, no browser needed)
```

### Signal chain (worklet)

```
Input gain → SC detector → Oversampling UP → Crossover bank → N active bands
  per band: Preamp → M2S/Spread → TruePhase → Dyn Width → M/S Width
            → Phase Limiter → Depth → S/M/B
→ Sum → Oversampling DOWN → Dry delay (latency compensated) → Dry/Wet + Delta
→ Monitor matrix → Phase → Output gain → meters/telemetry
```

### Crossover & Band Deletion

`LP1..LP4` are lowpasses at the active boundaries. Segments are derived by subtraction:

```
band0 = LP1, band1 = LP2 − LP1, band2 = LP3 − LP2, band3 = LP4 − LP3, band4 = xd − LP4
```

With deletion mask `[enabled0, enabled1, enabled2, enabled3 && enabled4]`, the remaining boundaries produce `K+1` segments that map ascending to the enabled bands. The sum equals `xd` for every 3–5 band combination, which the DSP tests verify.

### Latency (web edition)

`latency = crossoverFinnLatency + (os > 1 ? 16 : 0)` base-rate samples:

| XOVER | Latency |
|---|---|
| Analog (LR4) | 0 |
| Linear (FIR 127) | 63 samples |
| Hybrid (FIR 63) | 31 samples |
| + Oversampling 2× / 4× | + 16 samples (up/down FIR pair, linear phase) |

Dry path is delayed by the same amount, so Delta = Processed − Dry stays aligned. The worklet reports latency to the UI.

## Tests

`npm run test:dsp` runs the worklet in a Node `vm` sandbox with a mock `AudioWorkletProcessor`. Covered:

- Analog LR4 bypass null (bit-exact passthrough), Linear and Hybrid bypass null (delayed passthrough)
- Band Deletion sums (3-band combinations, Analog + Linear)
- Delta with bypass = silence
- Oversampling 2× / 4× bypass null + latency values
- Full chain with all processors on: finite, bounded output
- Width 0 % → mono, Solo Low rejects highs, Monitor L silences right, Mono + phase invert, sidechain path, telemetry/correlation

CI (`.github/workflows/ci.yml`) runs typecheck, DSP tests, worklet syntax check and the production build on every push/PR.

## Roadmap

> The spec targets a native plugin first; this repo delivers the web/WASM-style edition end to end. The same DSP structure maps 1:1 to C++.

- **Now (web edition v2.0)**: full 5-band chain, AI heuristic assistant, presets, delta, LRMSA, goniometer, split views, oversampling 2×/4×.
- **Next (native)**: port `AuraDSP` to C++20 without JUCE (`/AuraDSP`, `/AuraAI`, `/AuraPlugin`), JUCE 8 wrapper, APVTS schema + state recall, VST3 + AU (AAX after Avid licensing), pluginval/auval in CI, DAW & sample-rate matrices, offline 8×/16× render profile, reference-track AI profile, optional quantized ONNX model (< 500 KB) with heuristic fallback.
- **WASM**: compile the same C++ core with Emscripten (check `emcc --compile-only` in CI) and swap it under the existing AudioWorklet UI.

See the original v2.0 product specification for the complete parameter schema, acceptance criteria and performance targets.

## Deploy

The repo is Vercel-ready (zero config):

```bash
npm i -g vercel
vercel        # preview
vercel --prod # production
```

Or import the GitHub repository in the Vercel dashboard — framework preset **Next.js**, no extra environment variables.

## Licence

MIT
