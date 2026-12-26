export type SceneKey =
  | 'intro'
  | 'bands'
  | 'widthDepth'
  | 'phase'
  | 'ai'
  | 'delta'
  | 'deepDive'
  | 'roadmap';

export interface TourStep {
  id: string;
  kicker: string;
  title: string;
  body: string;
  bullets: string[];
  scene: SceneKey;
  /** Autoplay duration in milliseconds. */
  duration: number;
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 'intro',
    kicker: '01 — The instrument',
    title: 'AURA turns a stereo mix into a five-band spatial stage.',
    body:
      'AURA is a 5-band AI stereo imager: five adjustable bands, a Width axis (left ↔ right) and a Depth axis (near ↔ far), a Phase Limiter that protects mono compatibility, and an AI assistant that starts with a suggestion instead of a black box.',
    bullets: [
      '5 bands + Band Deletion (3–5 bands)',
      'Per-band Width 0–200 % and Depth 0–100 %',
      'Starts with AI, goes as deep as you want',
    ],
    scene: 'intro',
    duration: 8500,
  },
  {
    id: 'bands',
    kicker: '02 — Crossovers',
    title: 'Five bands. Four movable crossovers.',
    body:
      'A four-stage lowpass stack is subtracted to build five complementary bands. Drag a crossover and the spectrum re-draws. Double-click a band and Band Deletion merges it into its neighbour — with no hole in the sum.',
    bullets: [
      'Analog LR4 · Digital Linear-Phase · Hybrid',
      'Every band has one colour across the whole UI',
      'Band Deletion ≠ Mute: the sum stays perfectly flat',
    ],
    scene: 'bands',
    duration: 9500,
  },
  {
    id: 'widthDepth',
    kicker: '03 — Width × Depth',
    title: 'Two axes: left–right and front–back.',
    body:
      'Width is the classic Mid/Side gain per band. Depth pushes a band further into the room with an all-pass phase chain, a small pre-delay and high-frequency damping. Together they place every band in a 2D space.',
    bullets: [
      'Width 0 % = mono, 100 % = original, 200 % = double',
      'Depth 0 % = dry and forward, 100 % = behind the mix',
      'Spread 0–40 ms, TruePhase 0–20 ms, M2S decorrelation',
    ],
    scene: 'widthDepth',
    duration: 9500,
  },
  {
    id: 'phase',
    kicker: '04 — Phase safety',
    title: 'Wide, but never out of control.',
    body:
      'Every band measures its Side energy against Mid. When Side starts to dominate, the Phase Limiter smoothly pulls it back: FAST for transients and drums, SLOW for vocals and pads. FAST, SLOW or off — your call.',
    bullets: [
      'Per-band Pearson correlation meter',
      'Phase Limiter: FAST ~5 ms / SLOW ~75 ms + LIMIT switch',
      'Soft limiter: no hard chopping, no pumping',
    ],
    scene: 'phase',
    duration: 9500,
  },
  {
    id: 'ai',
    kicker: '05 — AI Assist',
    title: 'A suggestion in seconds, not a black box.',
    body:
      'AI Analyze measures the loaded track: band energy, M/S ratio, per-band correlation and onset density. It picks a genre profile, finds the spectral valleys for crossovers, proposes Width and Depth, and warns you about phase risk. You decide how strongly to apply it.',
    bullets: [
      'Club / Psytrance · Modern Pop · Organic · Auto',
      'Lock any band to protect it from the AI',
      'AI Amount interpolates: linear width, log frequency',
    ],
    scene: 'ai',
    duration: 10500,
  },
  {
    id: 'delta',
    kicker: '06 — Verify',
    title: 'Hear exactly what changed. Then check the mono.',
    body:
      'Delta plays Processed − Dry with latency compensation, so you hear only the change. LRMSA monitoring gives you L, R, Mid, Side and Ambience (Side above 8 kHz), plus Mono Check and a goniometer to confirm the mix survives a phone speaker.',
    bullets: [
      'Δ Delta listening (latency compensated)',
      'Monitor: Stereo · L · R · M · S · A · Mono',
      'Global + per-band correlation, live goniometer',
    ],
    scene: 'delta',
    duration: 9500,
  },
  {
    id: 'deepDive',
    kicker: '07 — Deep Dive',
    title: 'Every parameter, per band, when you want it.',
    body:
      'Switch to Deep Dive and every band card opens: Preamp colour, M2S / Spread, TruePhase, Dynamic Width, Phase Limiter speed and Depth. The top bar adds oversampling, crossover topology, external sidechain, phase invert and A/B.',
    bullets: [
      'Preamp Clean / Warm / Drive per band',
      'Dynamic Width with internal or external sidechain',
      'Oversampling, external SC, A/B, user presets',
    ],
    scene: 'deepDive',
    duration: 10500,
  },
  {
    id: 'roadmap',
    kicker: '08 — What comes next',
    title: 'One DSP core, three platforms.',
    body:
      'This live build is the web edition: the complete chain runs in an AudioWorklet. The same architecture continues into a native VST3 / AU / AAX plugin in JUCE 8 with 8× / 16× offline rendering, then into a WASM core with an optional lightweight ONNX model.',
    bullets: [
      'Now — web edition v2.0, live on Vercel',
      'Next — native VST3 / AU / AAX (JUCE 8, C++20)',
      'Later — WASM + optional ONNX genre refinement',
    ],
    scene: 'roadmap',
    duration: 10000,
  },
];
