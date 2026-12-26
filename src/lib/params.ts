export type Algo = 'MS' | 'M2S' | 'Spread' | 'TruePhase';
export type PreampMode = 'Clean' | 'Warm' | 'Drive';
export type XoverType = 'analog' | 'linear' | 'hybrid';
export type MonitorMode = 'stereo' | 'L' | 'R' | 'M' | 'S' | 'A' | 'mono';
export type PlSpeed = 'Fast' | 'Slow';
export type ProfileId = 'club' | 'pop' | 'organic';
export type ProfileChoice = ProfileId | 'auto';

export interface BandParams {
  enabled: boolean;
  width: number; // %
  algo: Algo;
  spread: number; // ms
  truephase: number; // ms
  dynThr: number; // dB
  dynRange: number; // %
  plOn: boolean;
  plSpeed: PlSpeed;
  preamp: PreampMode;
  depth: number; // %
  solo: boolean;
  mute: boolean;
  bypass: boolean;
  lock: boolean;
}

export interface AuraParams {
  bands: BandParams[]; // always length 5
  freqs: [number, number, number, number];
  xoverType: XoverType;
  oversampling: 1 | 2 | 4;
  extscOn: boolean;
  extscAmount: number; // %
  extscPre: boolean;
  globalLink: boolean;
  drywet: number; // %
  delta: boolean;
  monitor: MonitorMode;
  phaseInvert: boolean;
  inGain: number; // dB
  outGain: number; // dB
  aiAmount: number; // %
  aiProfile: ProfileChoice;
}

export interface BandInfo {
  key: string;
  name: string;
  color: string;
  freqLabel: string;
}

export const BANDS: BandInfo[] = [
  { key: 'low', name: 'Low', color: '#ff5f6d', freqLabel: 'Sub & bass' },
  { key: 'midlow', name: 'Mid-Low', color: '#ffb347', freqLabel: 'Low mids' },
  { key: 'mid', name: 'Mid', color: '#4ade80', freqLabel: 'Core' },
  { key: 'himid', name: 'Hi-Mid', color: '#38bdf8', freqLabel: 'Presence' },
  { key: 'high', name: 'Hi', color: '#c084fc', freqLabel: 'Air' },
];

export const FREQ_MIN = 30;
export const FREQ_MAX = 16000;

export function defaultBand(): BandParams {
  return {
    enabled: true,
    width: 100,
    algo: 'MS',
    spread: 0,
    truephase: 0,
    dynThr: -24,
    dynRange: 0,
    plOn: false,
    plSpeed: 'Slow',
    preamp: 'Clean',
    depth: 0,
    solo: false,
    mute: false,
    bypass: false,
    lock: false,
  };
}

export function defaultParams(): AuraParams {
  return {
    bands: [defaultBand(), defaultBand(), defaultBand(), defaultBand(), defaultBand()],
    freqs: [120, 500, 2000, 7000],
    xoverType: 'analog',
    oversampling: 1,
    extscOn: false,
    extscAmount: 80,
    extscPre: true,
    globalLink: false,
    drywet: 100,
    delta: false,
    monitor: 'stereo',
    phaseInvert: false,
    inGain: 0,
    outGain: 0,
    aiAmount: 70,
    aiProfile: 'auto',
  };
}

export function cloneParams(p: AuraParams): AuraParams {
  return {
    ...p,
    freqs: [p.freqs[0], p.freqs[1], p.freqs[2], p.freqs[3]],
    bands: p.bands.map((b) => ({ ...b })),
  };
}

export function countEnabled(p: AuraParams): number {
  return p.bands.reduce((n, b) => n + (b.enabled ? 1 : 0), 0);
}

export function clampFreq(f: number): number {
  return Math.max(FREQ_MIN, Math.min(FREQ_MAX, f));
}

/** Keep crossovers ordered and separated by at least a small ratio. */
export function sanitizeFreqs(
  freqs: [number, number, number, number],
  changedIndex = -1,
  minRatio = 1.2
): [number, number, number, number] {
  const f = freqs.map((v) => clampFreq(v));
  if (changedIndex >= 0) {
    for (let i = changedIndex + 1; i < 4; i++) {
      if (f[i] < f[i - 1] * minRatio) f[i] = f[i - 1] * minRatio;
    }
    for (let i = changedIndex - 1; i >= 0; i--) {
      if (f[i] > f[i + 1] / minRatio) f[i] = f[i + 1] / minRatio;
    }
  } else {
    for (let i = 1; i < 4; i++) {
      if (f[i] < f[i - 1] * minRatio) f[i] = f[i - 1] * minRatio;
    }
  }
  for (let i = 0; i < 4; i++) f[i] = clampFreq(f[i]);
  return [f[0], f[1], f[2], f[3]] as [number, number, number, number];
}

export function formatFreq(f: number): string {
  if (f >= 1000) return `${(f / 1000).toFixed(f >= 10000 ? 1 : 2)}k`;
  return `${Math.round(f)}`;
}

/* ------------------------------------------------------------------ */
/* Factory presets                                                     */
/* ------------------------------------------------------------------ */

export interface Preset {
  id: string;
  name: string;
  factory: boolean;
  params: AuraParams;
}

function withBands(
  base: AuraParams,
  widths: number[],
  overrides: Partial<BandParams>[] = []
): BandParams[] {
  return base.bands.map((b, i) => ({ ...b, width: widths[i], ...(overrides[i] || {}) }));
}

function makePresets(): Preset[] {
  const list: Preset[] = [];

  const init = defaultParams();
  list.push({ id: 'factory-init', name: 'Init (Flat)', factory: true, params: init });

  const club = defaultParams();
  club.freqs = [110, 550, 2400, 7500];
  club.bands = withBands(club, [30, 70, 115, 155, 145], [
    {},
    {},
    {},
    { plOn: true, plSpeed: 'Fast' },
    { plOn: true, plSpeed: 'Slow' },
  ]);
  club.bands[2].depth = 8;
  club.bands[3].depth = 15;
  club.bands[4].depth = 22;
  list.push({ id: 'factory-club', name: 'Club / Psytrance', factory: true, params: club });

  const pop = defaultParams();
  pop.freqs = [160, 700, 2600, 7500];
  pop.bands = withBands(pop, [55, 95, 120, 135, 145], [
    {},
    {},
    {},
    { plOn: true, plSpeed: 'Slow' },
    { plOn: true, plSpeed: 'Slow' },
  ]);
  pop.bands[3].depth = 10;
  pop.bands[4].depth = 18;
  list.push({ id: 'factory-pop', name: 'Modern Pop / Electronic', factory: true, params: pop });

  const organic = defaultParams();
  organic.freqs = [220, 850, 3000, 8000];
  organic.bands = withBands(organic, [85, 100, 110, 115, 110], [
    {},
    {},
    {},
    {},
    {},
  ]);
  organic.bands[0].preamp = 'Warm';
  organic.bands[1].preamp = 'Warm';
  organic.bands[2].depth = 10;
  organic.bands[3].depth = 18;
  organic.bands[4].depth = 28;
  organic.bands[4].plOn = true;
  list.push({ id: 'factory-organic', name: 'Organic / Acoustic', factory: true, params: organic });

  const deep = defaultParams();
  deep.freqs = [100, 450, 1900, 6500];
  deep.bands = withBands(deep, [40, 80, 120, 150, 160], [
    { plOn: true, plSpeed: 'Slow' },
    { plOn: true, plSpeed: 'Slow' },
    { plOn: true, plSpeed: 'Fast' },
    { plOn: true, plSpeed: 'Fast' },
    { plOn: true, plSpeed: 'Slow' },
  ]);
  deep.bands[0].depth = 20;
  deep.bands[1].depth = 15;
  deep.bands[2].depth = 25;
  deep.bands[3].depth = 35;
  deep.bands[4].depth = 45;
  deep.bands[2].algo = 'M2S';
  deep.bands[3].spread = 6;
  deep.bands[4].spread = 12;
  list.push({ id: 'factory-deep', name: 'Deep Dive — 2D Stage', factory: true, params: deep });

  const mono = defaultParams();
  mono.monitor = 'mono';
  list.push({ id: 'factory-mono', name: 'Mono Check', factory: true, params: mono });

  return list;
}

export const FACTORY_PRESETS: Preset[] = makePresets();
