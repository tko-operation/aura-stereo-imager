# AURA — 5-Band AI Stereo Imager Pro

AURA is a 5-band stereo imager: per-band Width **and** Depth, M-to-S / Spread / TruePhase spatial tools, a Phase Limiter, Dynamic Width, Band Deletion, Delta listening, LRMSA monitoring and a track-aware AI assistant. It starts from an AI suggestion (AI Assist) and lets you go as deep as you want (Deep Dive).

This repository contains two editions of AURA:

- **Web edition** (deployed): the complete DSP chain runs in a real-time `AudioWorkletProcessor` (plain JS, no allocations in `process()`, deterministic) and the UI is a Next.js app that deploys to Vercel.
- **Native core** (`native/`): the same architecture as a JUCE-free, header-only C++20 library (`AuraDSP` + `AuraAI`) with native null/feature tests, plus an optional JUCE 8 wrapper (`AuraPlugin`, VST3 + AU) — see [Native core](#native-core-c20-juce-free).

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

CI (`.github/workflows/ci.yml`) runs typecheck, DSP tests, worklet syntax check, the production build, and the native C++ tests on every push/PR.

## Native core (C++20, JUCE-free)

`native/` holds the native edition of the same architecture. `AuraDSP` and `AuraAI` are header-only C++20 without JUCE (WASM/Emscripten friendly: no `<filesystem>`, no threads, no locks, no I/O, `-fno-exceptions -fno-rtti`, no allocations in `process()`). `AuraPlugin` is an optional JUCE 8 wrapper (VST3 + AU + Standalone) on top of them.

```
native/
  CMakeLists.txt                 AuraDSP + AuraAI interface libs, AuraNullTests, AuraAiDemo, optional AuraPlugin (JUCE 8)
  Source/AuraDSP/                header-only DSP core (namespace aura::dsp)
    DspTypes.h                   constants (kPi, kMaxBands=5, kMaxXovers=4)
    SmoothedParam.h              one-pole parameter smoothing (~30 ms)
    DelayLine.h                  circular delay line, linear interpolation, maxDelay()
    Crossover.h                  Biquad, Lr4Lp (2x Butterworth-2, 24 dB/oct), FirLp (Blackman windowed sinc,
                                 1025 taps, latency 512), Topology / computeTopology (Band Deletion),
                                 CrossoverBank (LP stack + subtraction, sum == xd, latencySamples())
    Stereo.h                     Allpass1, M2SSpread (0-40 ms, side-domain injection), TruePhase (0-20 ms)
    Dynamics.h                   RmsDetector, DynamicWidth (thr/range, ext SC input), PhaseLimiter (FAST/SLOW, floor -12 dB)
    Preamp.h                     Clean / Warm / Drive
    BandChain.h                  Preamp -> M2S/Spread -> TruePhase -> DynWidth -> M/S Width -> PhaseLimiter, S/M/B
    Monitor.h                    Stereo / Mono / Mid / Side / Left / Right / Air (Side HP > 8 kHz)
    Processor.h                  Input -> Crossover -> bands -> Sum -> latency-compensated dry -> Dry/Wet + Delta
                                 -> Monitor -> Translation Check -> Output, prepare(), latencySamples(), setXoverFreqs()
    Translation.h                Translation Check (listen-only): Off / Phone / Laptop / BT Mono / Club PA;
                                 RBJ HP/LP bands, per-channel filters, cross-talk comb, soft limiter, comb+allpass room
    AutomationPlayer.h           sample-accurate playback of a WidthLane curve (binary search + interpolation)
  Source/AuraAI/                 header-only AI layer (namespace aura::ai)
    AiTypes.h                    ProfileId (Club/Pop/Organic/CustomRef), Algo (MS/M2S), Suggestion, BandLocks, Params (POD)
    SpscRing.h                   lock-free SPSC ring, audio thread -> worker thread, drop-oldest when full
    FeatureExtractor.h           16 kHz decimation + anti-alias LP, 256-pt radix-2 FFT STFT, 40 log bands (20 Hz-20 kHz)
                                 mid/side, global Pearson correlation, spectral-flux transients (adaptive 3-sigma)
    GenreProfiles.h              4 profiles: crossover search ranges, base widths, mono-band spread
    SuggestEngine.h              pure function: spectral valleys -> crossovers (ascending, min 2.2x), widths from
                                 side/mid + correlation, M2S for mono bands, phase warnings, confidence
    Apply.h                      applySuggestion(): Lock + Amount; log-lerp freqs, linear widths, algo/spread at >= 0.5
    Analyzer.h                   worker thread, request/cancel-by-busy, 1.5 s time guard, 10 s audio budget,
                                 seqlock double-buffer snapshot (latest()), AURA_NO_THREADS for WASM/inline
    Fft.h                        in-place radix-2 FFT (float, re/im planes), precomputed twiddles + bit reversal
    Profiles.h                   shared band geometry (kNumBands=5, kNumABands=40 log bands, bandRange), BandStats,
                                 sumBands(), profileWidthAt/profileTargetAt (width w -> side fraction w^2/(1+w^2))
    Doctor.h                     Stereo Doctor: 6 checks (AntiPhaseBand, BassWidth, BalanceDrift, UltraLowSide,
                                 CombDelay, OverWideHighs), 0-100 score, ParamSnapshot fixes (width + PhaseLimiter only),
                                 estimateDelayMs (300-3000 Hz cross-correlation), centerStability
    WidthTimeline.h              AURA Paint capture: extractWidthLane() 8k FFT, 100 ms hop -> 10 width points/s/band
    ProfileClassifier.h          Auto-Profile MLP (86 -> 32 tanh -> 3 softmax), buildClassifierInput(), fallback -1
    ProfileClassifierWeights.h   generated weights header (shipped placeholder: kClsTrained = false)
  Source/AuraPlugin/             JUCE 8 wrapper (optional)
    AuraParameters.h             APVTS schema, all spec parameters with stable IDs
    AuraProcessor.h/.cpp         AudioProcessor: parameter -> DSP targets, latency report, state v1, generic editor,
                                 AI Assist wiring (feed -> request -> apply -> APVTS)
  Tests/main_nulltest.cpp        T1-T9 (null, deletion, mono invariant, limiter, FIR, response, topology, monitor, bypass)
  Tests/ai_demo.cpp              synthetic psytrance mix -> analyze -> ASCII spectrum + suggestion; Lock/Amount checks
  Tests/main_nextlevel.cpp       Doctor / Translation / Paint / Auto-Profile checks (30 checks)
  tools/export_features_main.cpp  raw f32le stereo -> CSV feature row (86 features + label)
  tools/train_classifier.py      CSV -> ProfileClassifierWeights.h (numpy softmax-regression MLP, held-out check)
```

### Build and test (core + AI, no JUCE needed)

```bash
cmake -S native -B native/build -DCMAKE_BUILD_TYPE=Release
cmake --build native/build
ctest --test-dir native/build --output-on-failure
```

Observed on macOS / AppleClang 21 (Release, `-Wall -Wextra -Wpedantic -Werror -fno-exceptions -fno-rtti`):

```
[PASS] T1 LR4 delta @ identity                          -140.3 dB (limit -120.0)
[PASS] T2 deletion band=0..4 sum==xd                    -138.2 .. -141.0 dB
[PASS] T2 all 3-4 band masks sum==xd                    15 masks, worst -137.6 dB
[PASS] T3 width: mono sum invariant                     -135.0 dB
[PASS] T4 PhaseLimiter attack/release                   gain 0.300 -> 1.000
[PASS] T5 LinearFIR latency=512 + delta @ identity      512 samples, -144.5 dB
[PASS] T6 FIR-LP passband ~1, stopband < -50 dB         100 Hz gain 1.000, 4 kHz -142.1 dB
[PASS] T7 topology mapping (single + multi deletion)
[PASS] T8 monitor: Left/Right/Mono/Side
[PASS] T9 bypass exact + Dry/Wet 0 == dry (LR4 & FIR)
```

AuraAiDemo (`ctest` test `aura_aidemo`, synthetic 6 s psytrance mix @ 48 kHz):

```
[PASS] silent signal -> low confidence
[PASS] out-of-phase -> phase warning
[PASS] out-of-phase -> width narrows
[PASS] requestAnalysis Club
[PASS] second request is rejected while running
[PASS] latest() snapshot available

=== AURA AI Analyze — track: synthetic psytrance mix (6 s @ 48k) ===
  measured: dur 6.0 s | corr 0.84 | mid -6.6 dB | side -17.2 dB | transients 0.5/s

  spectrum |      @   @ @ @@@@@@@@@@@@@@@@@@@@@     |
  xover    |        V             V       V     V   |
  band   width                  algo     spread     warn
  Low     0.55                MS        0.0 ms    0
  MidLow  0.80                MS        0.0 ms    0
  Mid     1.00                MS        0.0 ms    0
  HiMid   1.25                MS        0.0 ms    0
  Hi      1.45                MS        0.0 ms    0
  xover: 87 / 900 / 3877 / 10928 Hz   confidence 0.75   [Club / Psytrance]
[PASS] suggested crossovers are ascending
[PASS] Low band is suggested narrow
[PASS] locked band keeps its width (amount=1)
[PASS] free band gets the suggestion (amount=1)
[PASS] amount=0 -> no change
[PASS] frequencies interpolate on log scale

  Apply example (Club, amount=0.7, Mid locked):
    xover1:    120 ->     96 Hz
    xover2:    700 ->    700 Hz
    xover3:   2500 ->   2500 Hz
    xover4:   7000 ->   9561 Hz
    Low    width 1.00 -> 0.69 
    MidLow width 1.00 -> 0.86 
    Mid    width 1.00 -> 1.00 (LOCK)
    HiMid  width 1.00 -> 1.17 
    Hi     width 1.00 -> 1.32 

  Modern Pop         xover 103/1158/4608/10928 Hz  widths 0.70 0.90 1.00 1.15 1.35  conf 0.75
  Organic / Acoustic xover 206/1600/6000/13200 Hz  widths 0.85 0.95 1.00 1.10 1.25  conf 0.75

ALL PASSED (0 failures)
```

AuraNextTests (`ctest` test `aura_nexttests`, 30 checks, observed):

```
== Stereo Doctor ==
[PASS] analysis valid (anti-phase noise)
[PASS] anti-phase -> fix: PhaseLimiter on + width <= 0.9
[PASS] wide bass (55 Hz in quadrature) -> fix: mono bass width[0] = 0
[PASS] delay 0.5 ms (R late) -> estimate +-0.1 ms
[PASS] CombDelay issue reported (value ~ 0.5 ms)
[PASS] mono noise -> score 100, no issues
[PASS] L/R 6 dB drift -> BalanceDrift reported (report only)
== Translation Check ==
[PASS] default mode Off
[PASS] Phone: L == R (single speaker)
       Phone attenuation 100 Hz vs 1 kHz: -37.2 dB
[PASS] Phone: 100 Hz attenuated > 20 dB vs 1 kHz
[PASS] Off: bit-exact passthrough
[PASS] Laptop
[PASS] BT Mono
[PASS] Club PA
[PASS] Processor: Phone folded to mono (after Monitor)
[PASS] Processor: Off -> identity at default params
== AURA Paint ==
[PASS] lane valid, >= 10 points
[PASS] 100 ms hop, starts at 0
[PASS] constant-width signal -> ~constant lane per band
[PASS] band below profile monoBelowHz forced to 0
[PASS] player at t=0 returns first point
[PASS] player midpoint interpolation exact
[PASS] player clamps after last point
[PASS] player disabled -> unity gains
[PASS] advance() moves position
== Auto-Profile ==
[PASS] classifier input finite, rho in (0,1)
[PASS] untrained weights -> -1 (manual fallback)
[PASS] trained path (toy weights) -> class 0
[PASS] invalid features -> -1

ALL PASSED (0 failures)
```

Why the numbers are far below the spec limits: the band sum is algebraically `xd` (LP stack + subtraction) and Delta compares against the same latency-compensated dry reference, so only float rounding remains (-80 dBFS per spec, -120 dB used here). T6 guards the FIR lowpass response itself (an inverted window would pass the null tests but destroy the crossover). `emcc --compile-only` checks are noted in `native/CMakeLists.txt` but were not run here (no Emscripten installed).

### Fixes and additions vs. the original header drop

- **FIR Blackman window sign**: the drop used `0.42 + 0.50 cos + 0.08 cos` (zero at the centre, 1 at the edges), which inverts the window and ruins the lowpass. Corrected to `0.42 - 0.50 cos + 0.08 cos`; T6 verifies passband gain 1.000 and stopband attenuation.
- **Topology boundary list**: the last active slot no longer writes an unused upper edge; `freqs` now has exactly `numBands - 1` boundaries for every deletion mask (and `logicalToSlot`/`slotOwner` are initialised).
- **LR4 frequency smoothing**: `next()` was called once per 32 samples (~32x slower than 30 ms). It now advances 32 smoothing steps every 32 samples (true 30 ms time constant) and updates biquad coefficients at that rate.
- **Monitor Left/Right**: hard-pan (opposite channel is silenced) instead of copying the channel to both sides; matches the spec ("L = only the left channel") and the web edition.
- **No `-ffast-math` / `/fp:fast`** in the core flags: keeps NaN/Inf semantics and bit-reproducible tests; `-O2/-O3` still applies.
- **`Processor::setXoverFreqs()`**: sets all four crossovers at once (sorted, clamped ascending) for host automation.
- **Tests**: T1-T5 from the drop, T2 extended to all 15 3/4-band masks, plus T6 FIR response, T7 topology, T8 monitor modes, T9 bypass exactness and Dry/Wet 0. The drop's expected printout was not real output; the values above are what the tests actually print.
- **AuraNextTests (four next-level features)** — see the observed output below. C++ details:
  - **Stereo Doctor** (`Doctor.h`): six checks; fixes only touch `width` and `PhaseLimiter` (`ParamSnapshot`), `BalanceDrift` and `CombDelay` are report-only because the plugin has no balance parameter and TruePhase is unipolar. `estimateDelayMs` uses an 8192-pt FFT cross-spectrum (300-3000 Hz) + IFFT peak; `bandRange` uses the 40-band log axis with edges at the current crossovers (bass < 113 Hz = bands below `bandIndexForHz(113)`).
  - **Translation Check** (`AuraDSP/Translation.h` + Processor patch): Off / Phone / Laptop / BT Mono / Club PA, inserted after the Monitor matrix and before Output gain. Laptop now uses one filter chain per channel (the drop shared one chain and noted it as a compromise); Phone's make-up gain is `1/tanh(1.5)` as its comment says (the drop's literal 0.6106 was inconsistent with that comment); `prepare()` calls `designPaReverb()` itself; the mode-switch fade is a real 64-sample ramp (the drop only faded the last `fade_` samples set to 64).
  - **AURA Paint** (`WidthTimeline.h` + `AuraDSP/AutomationPlayer.h`): `extractWidthLane()` gives 10 points/s per band using profile targets derived from `Profile::base` (`profileTargetAt`), with `Profile::monoBelowHz` added to the genre table. The 3-frame smoothing uses a copy of the lane so the moving average is symmetric (the drop wrote in place, weighting the previous point twice).
  - **Auto-Profile** (`ProfileClassifier.h` + `ProfileClassifierWeights.h` + tools): the analysis band axis is the existing 40 log bands, so the input is 86 features (rho[40] + logE[40] + 6), not 66; the training script matches. Weights are a shipped placeholder with `kClsTrained = false` (classify returns -1 -> manual profile). `defaultClassifierWeights()` returns a static reference so `ProfileClassifier`'s stored reference cannot dangle. `export_features` and `train_classifier.py` were exercised end-to-end on synthetic data (90 rows, 87 CSV columns, header 43 KB, generated header compiled with `-Werror -fno-exceptions -fno-rtti`, classify returned class 0 prob 0.959); the 100 % accuracy printed there is meaningless because the data was synthetic jitter.
- **AuraAI layer (the AI Assist edition)**: replaced the first C++ mirror with the full AI layer drop — `AiTypes` (POD Suggestion/BandLocks/Params), `SpscRing` (lock-free SPSC, drop-oldest), `FeatureExtractor` (16 kHz decimation, 256-pt FFT, 40 log bands, Pearson, flux transients), `GenreProfiles` (Club/Pop/Organic/CustomRef), `SuggestEngine` (valley crossovers, widths, M2S for mono bands, phase warnings), `Apply` (Lock + Amount), `Analyzer` (worker thread, time guard, seqlock snapshot). Fixes vs. the drop: `kPi` resolved as `aura::dsp::kPi`; side/mid average computed as a true average (the drop initialised it to -60 and divided at the end, which made the mono/M2S threshold depend on band count); `Analyzer::latest()` uses a real seqlock (odd/even sequence) instead of an unsynchronised double-buffer read; the time-budget loop stops when `got >= budgetSec` (the drop wrapped a negative value to `size_t`); `reset()` clears the previous-magnitude frame; `applySuggestion` returns exactly on `amount = 0` (no log/exp round-trip); the demo resizes the synth buffers, resolves `kPi`, re-feeds the ring before the profile comparison (the ring is consumed by the first analysis), and prints `\n` instead of literal `\\n`.

### JUCE 8 wrapper (optional)

```bash
cmake -S native -B native/build-juce -DCMAKE_BUILD_TYPE=Release -DAURA_BUILD_JUCE=ON
cmake --build native/build-juce --target AuraPlugin_VST3 AuraPlugin_AU AuraPlugin_Standalone
```

This fetches JUCE 8.0.9 with FetchContent. Built on macOS (Release) -> `native/build-juce/AuraPlugin_artefacts/Release/`:

- `VST3/AuraStereoImager.vst3` (ad-hoc signed)
- `AU/AuraStereoImager.component`
- `Standalone/AuraStereoImager.app`

The wrapper registers the complete APVTS schema (98 parameters, stable IDs `b{1..5}_*`, `xover_*`, `drywet`, `delta`, `monitor`, `translation`, `ai_profile`, `ai_analyze`, ...; state XML with `stateVersion = 1`), declares a stereo main bus plus an optional stereo sidechain bus, reports latency to the host (`0` for LR4, `512` for Linear FIR, updated on type change) and opens `GenericAudioProcessorEditor`. Wired to the DSP: crossover type and freqs, per-band width, Dynamic Width threshold/range, Phase Limiter on/speed, Preamp, Solo/Mute/Bypass, band enabled (Deletion), Algorithm (MS/M2S/Spread/TruePhase -> M2SSpread/TruePhase targets), Dry/Wet, Delta, Monitor, **Translation Check** (`translation`: Off/Phone/Laptop/BT Mono/Club PA), Mono Check, Phase Invert, Input/Output gain. AI Assist is wired into the plugin: `processBlock()` feeds the input audio into `aura::ai::Analyzer` (lock-free push, no allocation); a rising edge on `ai_analyze` starts a background analysis with the selected `ai_profile`; the finished suggestion is posted to the message thread, blended with the current state using `ai_amount` (0-100 %) and `b*_lock` (locked bands keep width and protect both edge frequencies), and written back to the APVTS (`xover_freq*`, `b*_width`, `b*_algo`, `b*_spread`); then the trigger resets itself. `lastAiSuggestion()` exposes the phase-warning bits and the suggested curve to an editor. Registered in the schema but not yet wired into the v1 DSP: `oversampling`, `oversampling_render`, `extsc_*`, `global_link`, `mode`, `b*_depth` (Depth is a v1.5 stage). The built plugins were not installed into DAW folders and were not run through a DAW, `pluginval` or `auval`.

### Known limits of the native v1 core

- FIR redesign is blocking in `setTopology` and convolution is O(n * taps) (reference implementation); production needs a background coefficient thread + atomic swap + dual-bank crossfade and partitioned FFT convolution.
- Depth, Hybrid crossover, Oversampling and External Sidechain are not in the native DSP yet (the `BandChain::process` sidechain pointer and the APVTS IDs are ready). The AI layer and its background-thread/lock-free FIFO are done; the visual AI ghost curve in the editor is still open (the generic editor shows parameters only).
- **Stereo Doctor**: `Diagnose` runs on demand with an audio window (the drop's signature: Features + current freqs + raw window + ParamSnapshot). `BalanceDrift` and `CombDelay` are reports only (no balance parameter, unipolar TruePhase). Fixes propose band width / PhaseLimiter state; they are not yet applied from the plugin's generic editor (no Doctor button yet).
- **Translation Check**: Club PA is an impressionistic model (7 ms comb + 3 combs + allpass), not an acoustics simulation. The plugin has no separate render path, so the selected model is audible in offline renders too when enabled; set it to Off for printing.
- **AURA Paint**: the native side has the capture (`extractWidthLane`) and the sample-accurate player (`AutomationPlayer`); they are not yet wired into `Processor`/APVTS, there is no VST3 automation write, and the web canvas editor was not built.
- **Auto-Profile**: shipped weights are a placeholder (`kClsTrained = false`), so classify() returns -1 and the plugin keeps the manual profile. The training pipeline was only smoke-tested on synthetic data; real accuracy needs >= ~30 labelled tracks per profile.
- TruePhase is unipolar (R delayed vs. L); bipolar +/-10 ms needs a symmetric buffer.
- Emscripten compile check requires `emcc` (not installed in this workspace).

## Roadmap

> The spec targets a native plugin first; this repo delivers the web/WASM-style edition end to end. The same DSP structure maps 1:1 to C++.

- **Now (web edition v2.0)**: full 5-band chain, AI heuristic assistant, presets, delta, LRMSA, goniometer, split views, oversampling 2×/4×.
  - **Done (native core v1)**: JUCE-free `AuraDSP` + `AuraAI` in C++20 with native tests (T1-T9, AI demo), JUCE 8 wrapper with full APVTS schema + state recall producing VST3/AU/Standalone; AI Assist wired into the plugin (feed -> analyze -> Lock/Amount apply -> APVTS).
- **Done (native, next-level layer)**: Stereo Doctor (diagnose + fixes), Translation Check (4 speaker models + Off) in Processor and the JUCE `translation` parameter, AURA Paint capture + AutomationPlayer, Auto-Profile MLP + export/train tools (placeholder weights).
- **Next (native)**: custom JUCE editor (spectrum with AI ghost curve + Apply button, Doctor button + report panel, Translate selector, Paint lane editor, band cards, goniometer), apply Doctor fixes from the plugin, wire Paint lane into Processor/APVTS (+ VST3 automation write), balance parameter + bipolar TruePhase (then BalanceDrift/CombDelay fixes), train Auto-Profile on real labelled tracks and auto-select the profile, Depth stage, Oversampling 2x-16x (realtime/offline), External Sidechain wiring, Hybrid crossover, non-blocking FIR (background thread + dual-bank crossfade, partitioned FFT), AAX (after Avid licensing), pluginval/auval in CI, DAW & sample-rate matrices, reference-track AI profile (CustomRef), optional quantized ONNX model (< 500 KB) with heuristic fallback.
- **Next (web)**: Doctor report in the Deep Dive top bar, Translation Check listening switch + tour step, Paint canvas editor; the current web app has none of the four features yet.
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
