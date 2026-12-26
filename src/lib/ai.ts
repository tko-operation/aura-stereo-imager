import { fft } from './fft';
import { AuraParams, ProfileId, ProfileChoice, cloneParams, sanitizeFreqs } from './params';

export interface AnalysisFeatures {
  durationSec: number;
  frames: number;
  bandLevelDb: number[];
  bandCorr: number[];
  globalCorr: number;
  msRatioDb: number;
  transientDensity: number; // onsets / second
  bassShare: number; // 0..1 energy below 150 Hz
}

export interface AiSuggestion {
  profile: ProfileId;
  profileLabel: string;
  freqs: [number, number, number, number];
  widths: number[];
  depths: number[];
  plOn: boolean[];
  warnings: string[];
  features: AnalysisFeatures;
}

interface ProfileDef {
  label: string;
  ranges: [number, number][];
  defaults: [number, number, number, number];
  widths: number[];
  depths: number[];
}

export const PROFILES: Record<ProfileId, ProfileDef> = {
  club: {
    label: 'Club / Psytrance',
    ranges: [
      [80, 160],
      [380, 900],
      [1700, 3500],
      [5000, 9000],
    ],
    defaults: [110, 550, 2400, 7000],
    widths: [30, 70, 115, 155, 145],
    depths: [0, 5, 10, 15, 22],
  },
  pop: {
    label: 'Modern Pop / Electronic',
    ranges: [
      [100, 250],
      [400, 1300],
      [1600, 4200],
      [5200, 10000],
    ],
    defaults: [160, 700, 2600, 7500],
    widths: [55, 95, 120, 135, 145],
    depths: [0, 5, 10, 15, 20],
  },
  organic: {
    label: 'Organic / Acoustic',
    ranges: [
      [140, 350],
      [500, 1500],
      [1800, 4500],
      [5500, 10000],
    ],
    defaults: [220, 850, 3000, 8000],
    widths: [85, 100, 110, 115, 110],
    depths: [10, 15, 20, 25, 35],
  },
};

export const PROFILE_OPTIONS: { id: ProfileChoice; label: string }[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'club', label: 'Club / Psytrance' },
  { id: 'pop', label: 'Modern Pop / Electronic' },
  { id: 'organic', label: 'Organic / Acoustic' },
];

const TARGET_SR = 16000;
const FFT_N = 1024;
const HOP = 512;
const MAX_SECONDS = 30;

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Box-average resample one channel down to 16 kHz. */
function downsampleChannel(
  src: Float32Array,
  srcSr: number,
  maxSamples: number
): Float32Array {
  const step = srcSr / TARGET_SR;
  const outLen = Math.min(maxSamples, Math.floor(src.length / step));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const s = Math.floor(i * step);
    let e = Math.floor((i + 1) * step);
    if (e <= s) e = s + 1;
    if (e > src.length) e = src.length;
    let sum = 0;
    for (let j = s; j < e; j++) sum += src[j];
    out[i] = sum / (e - s);
  }
  return out;
}

function niceFreq(f: number): number {
  if (f < 200) return Math.round(f / 5) * 5;
  if (f < 1000) return Math.round(f / 10) * 10;
  if (f < 5000) return Math.round(f / 50) * 50;
  return Math.round(f / 100) * 100;
}

/** Find a spectral valley (smoothed power minimum) in [lo, hi]. */
function findValley(
  pTot: Float64Array,
  binHz: number,
  lo: number,
  hi: number,
  fallback: number
): number {
  const nBins = pTot.length;
  let bestF = fallback;
  let bestScore = Infinity;
  for (let f = lo; f <= hi; f *= 1.04) {
    const k0 = Math.max(1, Math.floor((f * 0.9) / binHz));
    const k1 = Math.min(nBins - 1, Math.ceil((f * 1.1) / binHz) + 1);
    let sum = 0;
    let cnt = 0;
    for (let k = k0; k <= k1; k++) {
      sum += pTot[k];
      cnt++;
    }
    const val = sum / Math.max(1, cnt);
    // small bias toward fallback to avoid arbitrary picks in flat spectra
    const score = val * (1 + 0.08 * Math.abs(Math.log(f / fallback)));
    if (score < bestScore) {
      bestScore = score;
      bestF = f;
    }
  }
  return niceFreq(clamp(bestF, lo, hi));
}

export interface AnalyzeOptions {
  buffer: AudioBuffer;
  profile: ProfileChoice;
  onProgress?: (p: number) => void;
  isCancelled?: () => boolean;
}

/** Deterministic DSP feature extraction + heuristic suggestion engine. */
export async function analyzeBuffer({
  buffer,
  profile,
  onProgress,
  isCancelled,
}: AnalyzeOptions): Promise<AiSuggestion | null> {
  const prog = (v: number) => onProgress && onProgress(v);
  const cancelled = () => (isCancelled ? isCancelled() : false);

  prog(0.02);
  await tick();
  if (cancelled()) return null;

  const sr = buffer.sampleRate;
  const len = buffer.length;
  const maxBase = Math.min(len, Math.floor(sr * MAX_SECONDS));
  const L = buffer.getChannelData(0);
  const R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const mono = new Float32Array(maxBase);
  const side = new Float32Array(maxBase);
  for (let i = 0; i < maxBase; i++) {
    const l = L[i];
    const r = R[i];
    mono[i] = (l + r) * 0.5;
    side[i] = (l - r) * 0.5;
  }
  const m16 = downsampleChannel(mono, sr, Math.floor(MAX_SECONDS * TARGET_SR));
  const s16 = downsampleChannel(side, sr, Math.floor(MAX_SECONDS * TARGET_SR));
  const n = Math.min(m16.length, s16.length);
  prog(0.12);
  await tick();
  if (cancelled()) return null;

  // ---- STFT feature extraction ----
  const half = FFT_N / 2;
  const hann = new Float64Array(FFT_N);
  for (let i = 0; i < FFT_N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_N - 1));

  const pM = new Float64Array(half + 1);
  const pS = new Float64Array(half + 1);
  const reM = new Float64Array(FFT_N);
  const imM = new Float64Array(FFT_N);
  const reS = new Float64Array(FFT_N);
  const imS = new Float64Array(FFT_N);
  const energies: number[] = [];

  const frames = Math.floor((n - FFT_N) / HOP) + 1;
  if (frames <= 0) {
    // Too short: still return a profile-default suggestion
    const fallback: ProfileId = profile === 'auto' ? 'pop' : profile;
    return buildSuggestion(fallback, null, [0, 0, 0, 0, 0], [0, 0, 0, 0, 0], 0, 0, 0, 0, n / TARGET_SR);
  }

  // Global Pearson correlation on raw 16k mono/side signals -> L/R
  let sumL = 0;
  let sumR = 0;
  let sumLL = 0;
  let sumRR = 0;
  let sumLR = 0;
  for (let i = 0; i < n; i++) {
    const l = m16[i] + s16[i];
    const r = m16[i] - s16[i];
    sumL += l;
    sumR += r;
    sumLL += l * l;
    sumRR += r * r;
    sumLR += l * r;
  }
  const covN = n * sumLR - sumL * sumR;
  const varN = Math.sqrt(Math.max(0, n * sumLL - sumL * sumL) * Math.max(0, n * sumRR - sumR * sumR));
  const globalCorr = varN > 1e-12 ? clamp(covN / varN, -1, 1) : 0;

  for (let f = 0; f < frames; f++) {
    const off = f * HOP;
    for (let i = 0; i < FFT_N; i++) {
      const w = hann[i];
      reM[i] = m16[off + i] * w;
      imM[i] = 0;
      reS[i] = s16[off + i] * w;
      imS[i] = 0;
    }
    fft(reM, imM);
    fft(reS, imS);
    for (let k = 0; k <= half; k++) {
      pM[k] += reM[k] * reM[k] + imM[k] * imM[k];
      pS[k] += reS[k] * reS[k] + imS[k] * imS[k];
    }
    let e = 0;
    for (let i = 0; i < FFT_N; i += 4) {
      const v = m16[off + i];
      e += v * v;
    }
    energies.push(e / (FFT_N / 4));

    if (f % 48 === 47) {
      prog(0.12 + 0.7 * (f / frames));
      await tick();
      if (cancelled()) return null;
    }
  }

  const binHz = TARGET_SR / FFT_N;
  const pTot = new Float64Array(half + 1);
  let totM = 0;
  let totS = 0;
  for (let k = 0; k <= half; k++) {
    pTot[k] = pM[k] + pS[k];
    totM += pM[k];
    totS += pS[k];
  }
  const msRatioDb = 10 * Math.log10((totS + 1e-20) / (totM + 1e-20));

  // onset density
  let onsets = 0;
  const prevCount = 4;
  for (let f = prevCount; f < energies.length; f++) {
    let prev = 0;
    for (let j = 1; j <= prevCount; j++) prev += energies[f - j];
    prev /= prevCount;
    if (energies[f] > prev * 1.5 && energies[f] > 1e-5) onsets++;
  }
  const durSec = n / TARGET_SR;
  const transientDensity = onsets / Math.max(0.1, durSec);

  // bass share (< 150 Hz)
  const bassBin = Math.max(1, Math.round(150 / binHz));
  let bassE = 0;
  let allE = 0;
  for (let k = 1; k <= half; k++) {
    allE += pTot[k];
    if (k <= bassBin) bassE += pTot[k];
  }
  const bassShare = allE > 0 ? bassE / allE : 0;

  prog(0.86);
  await tick();
  if (cancelled()) return null;

  // ---- profile selection ----
  let chosen: ProfileId;
  if (profile === 'auto') {
    if (bassShare > 0.2 && transientDensity > 2.5) chosen = 'club';
    else if (transientDensity < 2 && msRatioDb < -6) chosen = 'organic';
    else chosen = 'pop';
  } else {
    chosen = profile;
  }
  const def = PROFILES[chosen];

  // ---- crossover suggestion via spectral valleys ----
  const freqs: [number, number, number, number] = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) {
    const [lo, hi] = def.ranges[i];
    freqs[i] = findValley(pTot, binHz, lo, hi, def.defaults[i]);
  }
  // enforce spacing
  for (let i = 1; i < 4; i++) {
    if (freqs[i] < freqs[i - 1] * 1.6) freqs[i] = niceFreq(freqs[i - 1] * 1.6);
  }
  prog(0.94);
  await tick();
  if (cancelled()) return null;

  // ---- per-band correlation / level using suggested boundaries ----
  const edges = [20, freqs[0], freqs[1], freqs[2], freqs[3], 20000];
  const bandCorr: number[] = [];
  const bandLevelDb: number[] = [];
  for (let b = 0; b < 5; b++) {
    const k0 = Math.max(0, Math.floor(edges[b] / binHz));
    const k1 = Math.min(half, Math.ceil(edges[b + 1] / binHz));
    let pm = 0;
    let ps = 0;
    for (let k = k0; k <= k1; k++) {
      pm += pM[k];
      ps += pS[k];
    }
    const c = pm + ps > 1e-16 ? (pm - ps) / (pm + ps) : 0;
    bandCorr.push(clamp(c, -1, 1));
    bandLevelDb.push(10 * Math.log10(pm + ps + 1e-20));
  }

  prog(1);
  return buildSuggestion(chosen, null, bandCorr, bandLevelDb, globalCorr, msRatioDb, transientDensity, bassShare, durSec, freqs, frames);
}

function buildSuggestion(
  profile: ProfileId,
  _unused: null,
  bandCorrIn: number[],
  bandLevelDb: number[],
  globalCorr: number,
  msRatioDb: number,
  transientDensity: number,
  bassShare: number,
  durSec: number,
  freqsIn?: [number, number, number, number],
  frames?: number
): AiSuggestion {
  const def = PROFILES[profile];
  const freqs: [number, number, number, number] = freqsIn
    ? [...freqsIn] as [number, number, number, number]
    : [...def.defaults] as [number, number, number, number];

  const corrFactor = (c: number) => (c < 0.05 ? 0.5 : c < 0.25 ? 0.7 : c < 0.45 ? 0.85 : c < 0.6 ? 0.95 : 1);
  const widths: number[] = [];
  const depths: number[] = [];
  const plOn: boolean[] = [false, false, false, false, false];

  for (let i = 0; i < 5; i++) {
    const c = bandCorrIn[i] ?? 0;
    let w = def.widths[i] * corrFactor(c);
    if (i === 0 && c < 0.35) w = Math.min(w, 40);
    widths.push(Math.round(clamp(w, 0, 200) / 5) * 5);
    depths.push(def.depths[i]);
  }
  for (let i = 0; i < 5; i++) {
    if ((i >= 3 && widths[i] >= 125) || (bandCorrIn[i] ?? 0) < 0.1 && widths[i] > 60) plOn[i] = true;
  }

  const warnings: string[] = [];
  if (globalCorr < 0) warnings.push('Negative overall correlation — the mono sum cancels part of the signal.');
  if ((bandCorrIn[0] ?? 0) < 0.15) warnings.push('The Low band is almost uncorrelated — keep it narrow.');
  if (msRatioDb > 0) warnings.push('Side energy exceeds Mid energy (M/S ratio > 0 dB).');
  if (warnings.length === 0) warnings.push('No phase warnings — the stereo image is mono-compatible.');

  return {
    profile,
    profileLabel: def.label,
    freqs,
    widths,
    depths,
    plOn,
    warnings,
    features: {
      durationSec: durSec,
      frames: frames ?? 0,
      bandLevelDb,
      bandCorr: bandCorrIn,
      globalCorr,
      msRatioDb,
      transientDensity,
      bassShare,
    },
  };
}

/** Interpolate current params toward a suggestion, honoring locks and amount. */
export function applySuggestion(p: AuraParams, sug: AiSuggestion, amountPct: number): AuraParams {
  const a = clamp(amountPct / 100, 0, 1);
  const next = cloneParams(p);
  if (a <= 0) return next;

  // Crossovers (log interpolation). A locked band protects both its edges.
  for (let i = 0; i < 4; i++) {
    const locked = p.bands[i].lock || p.bands[i + 1].lock;
    if (locked) continue;
    const cur = p.freqs[i];
    const ratio = sug.freqs[i] / cur;
    next.freqs[i] = cur * Math.pow(ratio, a);
  }
  next.freqs = sanitizeFreqs(next.freqs);

  for (let i = 0; i < 5; i++) {
    const b = next.bands[i];
    if (b.lock) continue;
    b.width = Math.round(clamp(p.bands[i].width + (sug.widths[i] - p.bands[i].width) * a, 0, 200));
    b.depth = Math.round(clamp(p.bands[i].depth + (sug.depths[i] - p.bands[i].depth) * a, 0, 100));
    if (sug.plOn[i] && a > 0.05) b.plOn = true;
  }
  return next;
}
