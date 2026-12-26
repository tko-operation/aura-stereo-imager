/*
 * AURA — 5-Band AI Stereo Imager Pro
 * Real-time DSP core (AudioWorkletProcessor, plain JS, WASM-friendly logic).
 *
 * Signal chain (per block):
 *   Input gain -> SC detector -> Oversampling UP -> Crossover bank -> N bands
 *     per band: Preamp -> M2S/Spread -> TruePhase -> Dyn Width -> M/S Width
 *               -> Phase Limiter -> Depth -> S/M/B
 *   -> Sum -> Oversampling DOWN -> Dry delay -> Dry/Wet + Delta -> Monitor
 *   -> Phase -> Output gain
 *
 * Zero allocations in process(). All buffers are allocated in the constructor
 * or on parameter reconfiguration (never inside the audio loop).
 */

const MAX_OS = 4;
const N_BANDS = 5;

const PREAMP_CLEAN = 0;
const PREAMP_WARM = 1;
const PREAMP_DRIVE = 2;

const ALGO_MS = 0;
const ALGO_M2S = 1;
const ALGO_SPREAD = 2;
const ALGO_TRUEPHASE = 3;

/* ------------------------------------------------------------------ */
/* Math helpers / filter primitives                                    */
/* ------------------------------------------------------------------ */

function sinc(x) {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

function blackman(n, N) {
  const a = (2 * Math.PI * n) / (N - 1);
  return 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a);
}

function blackmanHarris(n, N) {
  const a = (2 * Math.PI * n) / (N - 1);
  return (
    0.35875 -
    0.48829 * Math.cos(a) +
    0.14128 * Math.cos(2 * a) -
    0.01168 * Math.cos(3 * a)
  );
}

// Windowed-sinc lowpass. `fs` and `cutoff` in the same unit. DC gain = 1.
function designLowpass(fs, cutoff, N, win) {
  const h = new Float64Array(N);
  const D = (N - 1) / 2;
  const fc = cutoff / fs;
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const w = win === 'bh' ? blackmanHarris(i, N) : blackman(i, N);
    const v = 2 * fc * sinc(2 * fc * (i - D)) * w;
    h[i] = v;
    sum += v;
  }
  if (sum !== 0) {
    for (let i = 0; i < N; i++) h[i] /= sum;
  }
  return h;
}

class Biquad {
  constructor() {
    this.b0 = 1;
    this.b1 = 0;
    this.b2 = 0;
    this.a1 = 0;
    this.a2 = 0;
    this.z1 = 0;
    this.z2 = 0;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }

  setLowpass(fs, f, q) {
    const w0 = (2 * Math.PI * Math.min(f, fs * 0.48)) / fs;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 - cw) / 2) / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setHighpass(fs, f, q) {
    const w0 = (2 * Math.PI * Math.min(f, fs * 0.48)) / fs;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = ((1 + cw) / 2) / a0;
    this.b1 = (-(1 + cw)) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  setAllpass(fs, f, q) {
    const w0 = (2 * Math.PI * Math.min(f, fs * 0.48)) / fs;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = (1 - alpha) / a0;
    this.b1 = (-2 * cw) / a0;
    this.b2 = (1 + alpha) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// 4th order Linkwitz-Riley lowpass (two cascaded Butterworth-2 sections).
class LR4Lowpass {
  constructor() {
    this.s1 = new Biquad();
    this.s2 = new Biquad();
  }
  set(fs, f) {
    this.s1.setLowpass(fs, f, 0.7071067811865476);
    this.s2.setLowpass(fs, f, 0.7071067811865476);
  }
  reset() {
    this.s1.reset();
    this.s2.reset();
  }
  process(x) {
    return this.s2.process(this.s1.process(x));
  }
}

// Circular FIR lowpass with fixed tap count.
class FirLowpass {
  constructor(N) {
    this.N = N;
    this.h = null;
    this.buf = new Float64Array(N);
    this.w = 0;
    this.D = (N - 1) >> 1;
  }
  design(fs, f, win) {
    this.h = designLowpass(fs, f, this.N, win);
  }
  reset() {
    this.buf.fill(0);
    this.w = 0;
  }
  process(x) {
    const N = this.N;
    const h = this.h;
    const buf = this.buf;
    let w = this.w;
    buf[w] = x;
    let acc = 0;
    let idx = w;
    for (let k = 0; k < N; k++) {
      acc += h[k] * buf[idx];
      idx--;
      if (idx < 0) idx = N - 1;
    }
    w++;
    if (w >= N) w = 0;
    this.w = w;
    return acc;
  }
}

class IntDelay {
  constructor(maxD) {
    this.len = maxD + 2;
    this.buf = new Float64Array(this.len);
    this.w = 0;
  }
  reset() {
    this.buf.fill(0);
    this.w = 0;
  }
  process(x, D) {
    const len = this.len;
    let w = this.w + 1;
    if (w >= len) w = 0;
    this.w = w;
    this.buf[w] = x;
    let idx = w - D;
    if (idx < 0) idx += len;
    return this.buf[idx];
  }
}

// Polyphase FIR upsampler (zero-stuff + lowpass), length 16*M+1.
class Upsampler {
  constructor(M) {
    this.M = M;
    this.N = 16 * M + 1;
    const h = designLowpass(1, 0.45 / M, this.N, 'blackman');
    this.coefs = [];
    let maxLen = 0;
    for (let p = 0; p < M; p++) {
      const c = [];
      for (let j = 0; p + j * M < this.N; j++) c.push(h[p + j * M] * M);
      this.coefs.push(Float64Array.from(c));
      if (c.length > maxLen) maxLen = c.length;
    }
    this.L = maxLen + 2;
    this.histL = new Float64Array(2 * this.L);
    this.histR = new Float64Array(2 * this.L);
    this.hw = 0;
    this.outL = new Float64Array(M);
    this.outR = new Float64Array(M);
    this.identity = M === 1;
  }
  push(xL, xR) {
    if (this.identity) {
      this.outL[0] = xL;
      this.outR[0] = xR;
      return;
    }
    const L = this.L;
    let w = this.hw + 1;
    if (w >= L) w = 0;
    this.hw = w;
    const hL = this.histL;
    const hR = this.histR;
    hL[w] = xL;
    hL[w + L] = xL;
    hR[w] = xR;
    hR[w + L] = xR;
    const base = w + L;
    const M = this.M;
    for (let p = 0; p < M; p++) {
      const c = this.coefs[p];
      let sl = 0;
      let sr = 0;
      for (let j = 0; j < c.length; j++) {
        sl += c[j] * hL[base - j];
        sr += c[j] * hR[base - j];
      }
      this.outL[p] = sl;
      this.outR[p] = sr;
    }
  }
}

class Downsampler {
  constructor(M) {
    this.M = M;
    this.N = 16 * M + 1;
    this.h = designLowpass(1, 0.45 / M, this.N, 'blackman');
    this.buf = new Float64Array(2 * this.N);
    this.w = 0;
    this.out = 0;
    this.identity = M === 1;
  }
  push(x) {
    if (this.identity) {
      this.out = x;
      return x;
    }
    const N = this.N;
    let w = this.w + 1;
    if (w >= N) w = 0;
    this.w = w;
    const buf = this.buf;
    buf[w] = x;
    buf[w + N] = x;
    const h = this.h;
    const base = w + N;
    let acc = 0;
    for (let k = 0; k < N; k++) acc += h[k] * buf[base - k];
    this.out = acc;
    return acc;
  }
}

/* ------------------------------------------------------------------ */
/* Crossover bank: LP stack + subtraction                              */
/* ------------------------------------------------------------------ */

const MODE_ANALOG = 0;
const MODE_FIR_BIG = 1;
const MODE_FIR_SMALL = 2;
const MODE_LR_DELAY = 3;

class Boundary {
  constructor() {
    this.lrL = new LR4Lowpass();
    this.lrR = new LR4Lowpass();
    this.firBigL = new FirLowpass(127);
    this.firBigR = new FirLowpass(127);
    this.firSmallL = new FirLowpass(63);
    this.firSmallR = new FirLowpass(63);
    this.dlL = new IntDelay(40);
    this.dlR = new IntDelay(40);
    this.mode = MODE_ANALOG;
    this.D = 0;
  }
  reset() {
    this.lrL.reset();
    this.lrR.reset();
    this.firBigL.reset();
    this.firBigR.reset();
    this.firSmallL.reset();
    this.firSmallR.reset();
    this.dlL.reset();
    this.dlR.reset();
  }
  design(fs, f, mode) {
    this.mode = mode;
    if (mode === MODE_ANALOG) {
      this.lrL.set(fs, f);
      this.lrR.set(fs, f);
    } else if (mode === MODE_FIR_BIG) {
      this.firBigL.design(fs, f, 'bh');
      this.firBigR.design(fs, f, 'bh');
    } else if (mode === MODE_FIR_SMALL) {
      this.firSmallL.design(fs, f, 'blackman');
      this.firSmallR.design(fs, f, 'blackman');
    } else {
      this.lrL.set(fs, f);
      this.lrR.set(fs, f);
      this.D = 31;
    }
  }
  processL(x) {
    const m = this.mode;
    if (m === MODE_ANALOG) return this.lrL.process(x);
    if (m === MODE_FIR_BIG) return this.firBigL.process(x);
    if (m === MODE_FIR_SMALL) return this.firSmallL.process(x);
    return this.dlL.process(this.lrL.process(x), this.D);
  }
  processR(x) {
    const m = this.mode;
    if (m === MODE_ANALOG) return this.lrR.process(x);
    if (m === MODE_FIR_BIG) return this.firBigR.process(x);
    if (m === MODE_FIR_SMALL) return this.firSmallR.process(x);
    return this.dlR.process(this.lrR.process(x), this.D);
  }
}

class CrossoverBank {
  constructor() {
    this.fs = 48000;
    this.type = 'analog';
    this.bounds = [];
    for (let k = 0; k < 4; k++) this.bounds.push(new Boundary());
    this.mask = [false, false, false, false];
    this.lpL = new Float64Array(4);
    this.lpR = new Float64Array(4);
    this.xdL = new IntDelay(70);
    this.xdR = new IntDelay(70);
    this.xDelay = 0;
    this.latencyOS = 0; // crossover latency in oversampled samples
  }
  configure(fs, type, freqs, mask, reset) {
    this.fs = fs;
    this.type = type;
    let lat = 0;
    for (let k = 0; k < 4; k++) {
      this.mask[k] = mask[k];
      if (!mask[k]) continue;
      let mode;
      if (type === 'linear') mode = MODE_FIR_BIG;
      else if (type === 'hybrid') mode = freqs[k] >= 1000 ? MODE_FIR_SMALL : MODE_LR_DELAY;
      else mode = MODE_ANALOG;
      this.bounds[k].design(fs, freqs[k], mode);
    }
    if (type === 'linear') lat = 63;
    else if (type === 'hybrid') lat = 31;
    else lat = 0;
    this.xDelay = lat;
    this.latencyOS = lat;
    if (reset) {
      for (let k = 0; k < 4; k++) this.bounds[k].reset();
      this.xdL.reset();
      this.xdR.reset();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Per-band processing chain                                           */
/* ------------------------------------------------------------------ */

class BandChain {
  constructor() {
    this.apSpL = new Biquad();
    this.apSpR = new Biquad();
    this.dp1L = new Biquad();
    this.dp2L = new Biquad();
    this.dp1R = new Biquad();
    this.dp2R = new Biquad();
    this.driveLpL = 0;
    this.driveLpR = 0;
    this.dampL = 0;
    this.dampR = 0;
    this.env = 0;
    this.dynSmooth = 1;
    this.wSmooth = 1;
    this.plMid = 0;
    this.plSide = 0;
    this.plGain = 1;
    this.dlLen = 8;
    this.dl = new Float64Array(16);
    this.dlW = 0;
    this.dl2Len = 8;
    this.dl2 = new Float64Array(16);
    this.dl2W = 0;
    this.oL = 0;
    this.oR = 0;
  }

  configure(fs) {
    this.fs = fs;
    this.apSpL.setAllpass(fs, 700, 0.7);
    this.apSpR.setAllpass(fs, 1100, 0.7);
    this.dp1L.setAllpass(fs, 900, 0.7);
    this.dp2L.setAllpass(fs, 2600, 0.7);
    this.dp1R.setAllpass(fs, 1300, 0.7);
    this.dp2R.setAllpass(fs, 3400, 0.7);
    // R delay line: up to 65 ms (spread 40 ms + truephase 20 ms)
    this.dlLen = Math.ceil(fs * 0.07) + 8;
    this.dl = new Float64Array(2 * this.dlLen + 2);
    this.dlW = 0;
    // Depth pre-delay: up to 4 ms
    this.dl2Len = Math.ceil(fs * 0.005) + 8;
    this.dl2 = new Float64Array(4 * this.dl2Len + 4);
    this.dl2W = 0;
    this.resetState();
  }

  resetState() {
    this.apSpL.reset();
    this.apSpR.reset();
    this.dp1L.reset();
    this.dp2L.reset();
    this.dp1R.reset();
    this.dp2R.reset();
    this.dl.fill(0);
    this.dlW = 0;
    this.dl2.fill(0);
    this.dl2W = 0;
    this.driveLpL = 0;
    this.driveLpR = 0;
    this.dampL = 0;
    this.dampR = 0;
    this.env = 0;
    this.dynSmooth = 1;
    this.wSmooth = 1;
    this.plMid = 0;
    this.plSide = 0;
    this.plGain = 1;
  }

  process(l, r, sc, C) {
    // 1. Preamp colouration
    if (C.preamp === PREAMP_WARM) {
      l = Math.tanh(l * 1.4 + 0.07) - 0.06994;
      r = Math.tanh(r * 1.4 + 0.07) - 0.06994;
    } else if (C.preamp === PREAMP_DRIVE) {
      l = Math.tanh(l * 2.8);
      r = Math.tanh(r * 2.8);
      this.driveLpL += C.driveC * (l - this.driveLpL);
      this.driveLpR += C.driveC * (r - this.driveLpR);
      l = this.driveLpL;
      r = this.driveLpR;
    }

    // 2. Spread / TruePhase (allpass + R delay)
    if (C.spreadActive) {
      l = this.apSpL.process(l);
      r = this.apSpR.process(r);
    }
    if (C.rDelay > 0) {
      const L = this.dlLen;
      let w = this.dlW + 1;
      if (w >= L) w = 0;
      this.dlW = w;
      const dl = this.dl;
      dl[w] = r;
      dl[w + L] = r;
      const pos = w + L - C.rDelay;
      const i0 = pos | 0;
      const fr = pos - i0;
      r = dl[i0] * (1 - fr) + dl[i0 + 1] * fr;
    }
    if (C.algo === ALGO_M2S) {
      const k = 0.2 * (l + r);
      l += k;
      r -= k;
    }

    // 3. Mid/Side + Dynamic Width + M/S Width
    let mid = (l + r) * 0.5;
    let side = (l - r) * 0.5;

    const det = C.useSc ? sc : mid < 0 ? -mid : mid;
    this.env += (det > this.env ? C.envA : C.envR) * (det - this.env);
    let dynTarget = 1;
    if (C.dynRange > 0 && this.env < C.dynLinThr) dynTarget = 1 - C.dynRange;
    this.dynSmooth += C.smoothCoef * (dynTarget - this.dynSmooth);
    this.wSmooth += C.widthCoef * (C.width - this.wSmooth);
    side *= this.wSmooth * this.dynSmooth;

    // 4. Phase Limiter (soft side-energy limiter)
    if (C.plOn) {
      const am = mid < 0 ? -mid : mid;
      const as = side < 0 ? -side : side;
      this.plMid += C.plCoef * (am - this.plMid);
      this.plSide += C.plCoef * (as - this.plSide);
      const ratio = this.plSide / (this.plMid + 1e-6);
      const target = ratio > C.plThr ? C.plThr / ratio : 1;
      this.plGain += (target < this.plGain ? C.plAtk : C.plRel) * (target - this.plGain);
      side *= this.plGain;
    } else if (this.plGain !== 1) {
      this.plGain += 0.01 * (1 - this.plGain);
      side *= this.plGain;
    }

    l = mid + side;
    r = mid - side;

    // 5. Depth / Distance
    if (C.depthOn) {
      const L = this.dl2Len;
      let w = this.dl2W + 1;
      if (w >= L) w = 0;
      this.dl2W = w;
      const d2 = this.dl2;
      const oL = 2 * L;
      d2[w] = l;
      d2[w + L] = l;
      d2[w + oL] = r;
      d2[w + 3 * L] = r;
      const pos = w + L - C.depthDelay;
      const i0 = pos | 0;
      const fr = pos - i0;
      let wl = d2[i0] * (1 - fr) + d2[i0 + 1] * fr;
      let wr = d2[oL + i0] * (1 - fr) + d2[oL + i0 + 1] * fr;
      wl = this.dp2L.process(this.dp1L.process(wl));
      wr = this.dp2R.process(this.dp1R.process(wr));
      this.dampL += C.depthDampC * (wl - this.dampL);
      this.dampR += C.depthDampC * (wr - this.dampR);
      l += C.depthMix * (this.dampL - l);
      r += C.depthMix * (this.dampR - r);
    }

    this.oL = l;
    this.oR = r;
  }
}

/* ------------------------------------------------------------------ */
/* Processor                                                           */
/* ------------------------------------------------------------------ */

class AuraProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.fs = sampleRate;
    this.p = null;
    this.os = 1;
    this.xtype = '';
    this.freqs = [0, 0, 0, 0];
    this.mask = [false, false, false, false];
    this.engineReady = false;

    this.chains = [];
    for (let i = 0; i < N_BANDS; i++) this.chains.push(new BandChain());

    this.up = null;
    this.downL = null;
    this.downR = null;
    this.bank = new CrossoverBank();

    // scratch buffers for crossover segments
    this.segL = new Float64Array(5);
    this.segR = new Float64Array(5);
    this.enabledBands = [];
    this.enabledSeg = [];
    this.anySolo = false;

    // dry delay (duplicated circular buffer, fractional)
    this.dryLen = 512;
    this.dryL = new Float32Array(2 * this.dryLen + 2);
    this.dryR = new Float32Array(2 * this.dryLen + 2);
    this.dryW = 0;
    this.dryDelay = 0;

    // smoothed globals
    this.sIn = 1;
    this.sOut = 1;
    this.sWet = 1;
    this.extEnv = 0;

    // monitor helpers
    this.hpA = new Biquad();
    this.hpA.setHighpass(this.fs, 8000, 0.7);
    this.monitor = 'stereo';

    // meters
    this.bandMeter = [];
    for (let i = 0; i < N_BANDS; i++) {
      this.bandMeter.push({ eL: 0, eR: 0, eLL: 0, eRR: 0, eLR: 0 });
    }
    this.gMeter = { eL: 0, eR: 0, eLL: 0, eRR: 0, eLR: 0 };
    this.meterDecay = 0.99;
    this.telCount = 0;
    this.outPeakL = 0;
    this.outPeakR = 0;

    this.cfg = [];
    this.baseGainCoef = 0.03;

    this.port.onmessage = (e) => {
      const msg = e.data;
      if (msg && msg.type === 'params') this.setParams(msg.params);
    };
  }

  setParams(p) {
    this.p = p;
    const os = Math.max(1, Math.min(MAX_OS, p.oversampling | 0));
    const fsOS = this.fs * os;
    const en = [
      !!p.bands[0].enabled,
      !!p.bands[1].enabled,
      !!p.bands[2].enabled,
      !!p.bands[3].enabled,
      !!p.bands[4].enabled,
    ];
    const mask = [en[0], en[1], en[2], en[3] && en[4]];

    const osChanged = os !== this.os;
    const typeChanged = p.xoverType !== this.xtype;
    const maskChanged = mask.some((v, i) => v !== this.mask[i]);
    const freqChanged = p.freqs.some((f, i) => Math.abs(f - this.freqs[i]) > 1e-3);
    const hard = !this.engineReady || osChanged || typeChanged || maskChanged;

    this.os = os;

    if (osChanged || !this.up) {
      this.up = new Upsampler(os);
      this.downL = new Downsampler(os);
      this.downR = new Downsampler(os);
    }

    if (hard) {
      for (let i = 0; i < N_BANDS; i++) {
        this.chains[i].configure(fsOS);
      }
      this.bank.configure(fsOS, p.xoverType, p.freqs, mask, true);
    } else if (freqChanged) {
      this.bank.configure(fsOS, p.xoverType, p.freqs, mask, false);
    }

    this.mask = mask;
    this.xtype = p.xoverType;
    this.freqs = [p.freqs[0], p.freqs[1], p.freqs[2], p.freqs[3]];

    // enabled band -> segment mapping
    const eb = [];
    for (let i = 0; i < N_BANDS; i++) if (p.bands[i].enabled) eb.push(i);
    this.enabledBands = eb;
    let solo = false;
    for (let i = 0; i < N_BANDS; i++) if (p.bands[i].enabled && p.bands[i].solo) solo = true;
    this.anySolo = solo;

    // latency compensation (base-rate samples).
    // Up + down FIR pair: (16M)/M = 16 base samples. Crossover FIR: latencyOS / os.
    const osLat = os > 1 ? 16 : 0;
    this.dryDelay = this.bank.latencyOS / os + osLat;

    this.baseGainCoef = 1 - Math.exp(-1 / (this.fs * 0.02));
    this.meterDecay = Math.exp(-1 / (fsOS * 0.12));

    // derived per-band configuration
    const cfg = [];
    for (let i = 0; i < N_BANDS; i++) {
      const b = p.bands[i];
      const algo = b.algo === 'M2S' ? ALGO_M2S : b.algo === 'Spread' ? ALGO_SPREAD : b.algo === 'TruePhase' ? ALGO_TRUEPHASE : ALGO_MS;
      const spreadActive = b.spread > 0.001 || algo === ALGO_SPREAD;
      const spreadSamples = spreadActive ? Math.max(b.spread, algo === ALGO_SPREAD && b.spread <= 0 ? 4 : 0) * 0.001 * fsOS : 0;
      const tpSamples = b.truephase * 0.001 * fsOS;
      const plCoef = 1 - Math.exp(-1 / (fsOS * (b.plSpeed === 'Fast' ? 0.005 : 0.075)));
      const depth = Math.max(0, Math.min(1, b.depth / 100));
      const dynRange = Math.max(0, Math.min(1, b.dynRange / 100));
      cfg.push({
        preamp: b.preamp === 'Warm' ? PREAMP_WARM : b.preamp === 'Drive' ? PREAMP_DRIVE : PREAMP_CLEAN,
        algo,
        spreadActive,
        rDelay: spreadSamples + tpSamples,
        width: b.width / 100,
        dynRange,
        dynLinThr: Math.pow(10, b.dynThr / 20),
        useSc: !!p.extscOn,
        envA: 1 - Math.exp(-1 / (fsOS * 0.003)),
        envR: 1 - Math.exp(-1 / (fsOS * 0.06)),
        smoothCoef: 1 - Math.exp(-1 / (fsOS * 0.03)),
        widthCoef: 1 - Math.exp(-1 / (fsOS * 0.03)),
        plOn: !!b.plOn,
        plCoef,
        plThr: 1.5,
        plAtk: 1 - Math.exp(-1 / (fsOS * 0.005)),
        plRel: 1 - Math.exp(-1 / (fsOS * 0.08)),
        depthOn: depth > 0.001,
        depth,
        depthDelay: depth * 0.002 * fsOS,
        depthDampC: 1 - Math.exp((-2 * Math.PI * (13000 - 6000 * depth)) / fsOS),
        depthMix: 0.55 * depth,
        driveC: 1 - Math.exp((-2 * Math.PI * 9000) / fsOS),
        solo: !!b.solo,
        mute: !!b.mute,
        bypass: !!b.bypass,
        enabled: !!b.enabled,
      });
    }
    this.cfg = cfg;

    if (hard) {
      this.up && (this.up.hw = 0, this.up.histL.fill(0), this.up.histR.fill(0));
      this.downL && (this.downL.buf.fill(0), this.downL.w = 0);
      this.downR && (this.downR.buf.fill(0), this.downR.w = 0);
      for (let i = 0; i < N_BANDS; i++) this.chains[i].resetState();
      this.dryL.fill(0);
      this.dryR.fill(0);
      this.dryW = 0;
      this.engineReady = true;
    }

    this.port.postMessage({
      type: 'status',
      visible: true,
      latencySamples: this.dryDelay,
      latencyMs: (this.dryDelay / this.fs) * 1000,
      os,
      xover: p.xoverType,
      sampleRate: this.fs,
    });
  }

  process(inputs, outputs) {
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out.length > 1 ? out[1] : out[0];
    const n = outL.length;
    const inMain = inputs[0];
    const inSC = inputs[1];

    if (!inMain || inMain.length === 0) {
      outL.fill(0);
      if (out.length > 1) outR.fill(0);
      return true;
    }

    const P = this.p;
    if (!P) {
      const mL = inMain[0];
      const mR = inMain.length > 1 ? inMain[1] : inMain[0];
      for (let i = 0; i < n; i++) {
        outL[i] = mL[i];
        if (out.length > 1) outR[i] = mR[i];
      }
      return true;
    }

    const mL = inMain[0];
    const mR = inMain.length > 1 ? inMain[1] : inMain[0];
    const hasSC = !!(inSC && inSC.length > 0 && inSC[0]);
    const scL = hasSC ? inSC[0] : null;
    const scR = hasSC && inSC.length > 1 ? inSC[1] : scL;

    const M = this.os;
    const up = this.up;
    const downL = this.downL;
    const downR = this.downR;
    const bank = this.bank;
    const cfg = this.cfg;
    const chains = this.chains;
    const enabledBands = this.enabledBands;
    const segL = this.segL;
    const segR = this.segR;
    const anySolo = this.anySolo;
    const lpL = bank.lpL;
    const lpR = bank.lpR;

    const inGainT = Math.pow(10, P.inGain / 20);
    const outGainT = Math.pow(10, P.outGain / 20);
    const wetT = Math.max(0, Math.min(1, P.drywet / 100));
    const extscOn = !!P.extscOn;
    const extscPre = !!P.extscPre;
    const inverts = !!P.phaseInvert;
    const delta = !!P.delta;
    const monitor = P.monitor || 'stereo';
    const aCoef = 1 - Math.exp(-1 / (this.fs * 0.01));
    const extAmt = Math.max(0, Math.min(1, P.extscAmount / 100));

    // active boundary order
    const ab = [];
    for (let k = 0; k < 4; k++) if (bank.mask[k]) ab.push(k);
    const realBounds = ab.length;
    const hasXDelay = bank.xDelay > 0;

    let peakL = 0;
    let peakR = 0;
    const decay = this.meterDecay;
    const md = 1 - decay;

    for (let i = 0; i < n; i++) {
      // input gain (smoothed)
      this.sIn += this.baseGainCoef * (inGainT - this.sIn);
      this.sOut += this.baseGainCoef * (outGainT - this.sOut);
      this.sWet += this.baseGainCoef * (wetT - this.sWet);

      const rawL = mL[i];
      const rawR = mR[i];
      const inL = rawL * this.sIn;
      const inR = rawR * this.sIn;

      // external sidechain detector (peak)
      let scLevel = 0;
      if (extscOn) {
        let s = 0;
        if (hasSC) {
          const a = scL[i];
          const b = scR[i];
          s = (a < 0 ? -a : a) > (b < 0 ? -b : b) ? (a < 0 ? -a : a) : b < 0 ? -b : b;
        } else if (extscPre) {
          const a = inL < 0 ? -inL : inL;
          const b = inR < 0 ? -inR : inR;
          s = a > b ? a : b;
        } else {
          const a = outL[i > 0 ? i - 1 : 0];
          const b = outR[i > 0 ? i - 1 : 0];
          s = (a < 0 ? -a : a) > (b < 0 ? -b : b) ? (a < 0 ? -a : a) : b < 0 ? -b : b;
        }
        this.extEnv += (s > this.extEnv ? aCoef : aCoef * 0.25) * (s - this.extEnv);
        scLevel = this.extEnv * extAmt;
      }

      // ---- Oversampling UP ----
      up.push(inL, inR);

      let wetL = 0;
      let wetR = 0;

      for (let sub = 0; sub < M; sub++) {
        const xl = up.outL[sub];
        const xr = up.outR[sub];

        // ---- Crossover bank ----
        for (let k = 0; k < 4; k++) {
          if (bank.mask[k]) {
            lpL[k] = bank.bounds[k].processL(xl);
            lpR[k] = bank.bounds[k].processR(xr);
          }
        }
        let xdL, xdR;
        if (hasXDelay) {
          xdL = bank.xdL.process(xl, bank.xDelay);
          xdR = bank.xdR.process(xr, bank.xDelay);
        } else {
          xdL = xl;
          xdR = xr;
        }

        // band segments from active boundary LP stack
        if (realBounds > 0) {
          const b0 = ab[0];
          segL[0] = lpL[b0];
          segR[0] = lpR[b0];
          for (let s = 1; s < realBounds; s++) {
            const bp = ab[s - 1];
            const bc = ab[s];
            segL[s] = lpL[bc] - lpL[bp];
            segR[s] = lpR[bc] - lpR[bp];
          }
          const bl = ab[realBounds - 1];
          segL[realBounds] = xdL - lpL[bl];
          segR[realBounds] = xdR - lpR[bl];
        } else {
          segL[0] = xdL;
          segR[0] = xdR;
        }

        // ---- per-band processing ----
        let sumL = 0;
        let sumR = 0;
        for (let j = 0; j < enabledBands.length; j++) {
          const bi = enabledBands[j];
          const C = cfg[bi];
          const chain = chains[bi];
          const rawbL = segL[j];
          const rawbR = segR[j];
          let oL, oR;
          if (C.bypass) {
            oL = rawbL;
            oR = rawbR;
          } else {
            chain.process(rawbL, rawbR, scLevel, C);
            oL = chain.oL;
            oR = chain.oR;
          }
          if (C.mute || (anySolo && !C.solo)) {
            oL = 0;
            oR = 0;
          }
          sumL += oL;
          sumR += oR;

          // band correlation / RMS meters
          const mm = this.bandMeter[bi];
          mm.eL = decay * mm.eL + md * oL;
          mm.eR = decay * mm.eR + md * oR;
          mm.eLL = decay * mm.eLL + md * oL * oL;
          mm.eRR = decay * mm.eRR + md * oR * oR;
          mm.eLR = decay * mm.eLR + md * oL * oR;
        }

        // ---- Oversampling DOWN (decimate on phase 0 → integer 16-sample latency) ----
        downL.push(sumL);
        downR.push(sumR);
        if (sub === 0) {
          wetL = downL.out;
          wetR = downR.out;
        }
      }

      // ---- Dry delay (latency compensated, fractional) ----
      const L = this.dryLen;
      let w = this.dryW + 1;
      if (w >= L) w = 0;
      this.dryW = w;
      const dL = this.dryL;
      const dR = this.dryR;
      dL[w] = inL;
      dL[w + L] = inL;
      dR[w] = inR;
      dR[w + L] = inR;
      const dpos = w + L - this.dryDelay;
      const di = dpos | 0;
      const dfr = dpos - di;
      const dryL = dL[di] * (1 - dfr) + dL[di + 1] * dfr;
      const dryR = dR[di] * (1 - dfr) + dR[di + 1] * dfr;

      // ---- Dry/Wet + Delta ----
      let oL, oR;
      if (delta) {
        oL = wetL - dryL;
        oR = wetR - dryR;
      } else {
        const wv = this.sWet;
        oL = dryL + (wetL - dryL) * wv;
        oR = dryR + (wetR - dryR) * wv;
      }

      // global meter (pre-monitor)
      const gm = this.gMeter;
      gm.eL = decay * gm.eL + md * oL;
      gm.eR = decay * gm.eR + md * oR;
      gm.eLL = decay * gm.eLL + md * oL * oL;
      gm.eRR = decay * gm.eRR + md * oR * oR;
      gm.eLR = decay * gm.eLR + md * oL * oR;

      // ---- Monitor matrix ----
      if (monitor === 'L') {
        oR = 0;
      } else if (monitor === 'R') {
        oL = 0;
      } else if (monitor === 'M') {
        const m = (oL + oR) * 0.5;
        oL = m;
        oR = m;
      } else if (monitor === 'S') {
        const s = (oL - oR) * 0.5;
        oL = s;
        oR = s;
      } else if (monitor === 'A') {
        const s = this.hpA.process((oL - oR) * 0.5);
        oL = s;
        oR = s;
      } else if (monitor === 'mono') {
        const m = (oL + oR) * 0.5;
        oL = m;
        oR = m;
      }

      // phase + output gain
      const og = this.sOut * (inverts ? -1 : 1);
      oL *= og;
      oR *= og;

      outL[i] = oL;
      if (out.length > 1) outR[i] = oR;

      const aL = oL < 0 ? -oL : oL;
      const aR = oR < 0 ? -oR : oR;
      if (aL > peakL) peakL = aL;
      if (aR > peakR) peakR = aR;
    }

    this.outPeakL = peakL;
    this.outPeakR = peakR;

    // ---- Telemetry ----
    this.telCount += n;
    if (this.telCount >= this.fs * 0.05) {
      this.telCount = 0;
      this.postMeters();
    }

    return true;
  }

  postMeters() {
    const corr = new Float32Array(N_BANDS);
    const rms = new Float32Array(N_BANDS);
    for (let i = 0; i < N_BANDS; i++) {
      const m = this.bandMeter[i];
      const vL = m.eLL - m.eL * m.eL;
      const vR = m.eRR - m.eR * m.eR;
      const cov = m.eLR - m.eL * m.eR;
      const den = Math.sqrt(Math.max(0, vL) * Math.max(0, vR) + 1e-20);
      let c = den > 1e-12 ? cov / den : 0;
      if (c > 1) c = 1;
      if (c < -1) c = -1;
      const level = Math.sqrt(Math.max(0, m.eLL + m.eRR) * 0.5);
      if (level < 1e-4) c = 0;
      corr[i] = c;
      rms[i] = level;
    }
    const gm = this.gMeter;
    const vL = gm.eLL - gm.eL * gm.eL;
    const vR = gm.eRR - gm.eR * gm.eR;
    const cov = gm.eLR - gm.eL * gm.eR;
    const den = Math.sqrt(Math.max(0, vL) * Math.max(0, vR) + 1e-20);
    let gc = den > 1e-12 ? cov / den : 0;
    if (gc > 1) gc = 1;
    if (gc < -1) gc = -1;
    if (Math.sqrt(Math.max(0, gm.eLL + gm.eRR) * 0.5) < 1e-4) gc = 0;

    this.port.postMessage(
      {
        type: 'meters',
        corr,
        rms,
        gCorr: gc,
        peakL: this.outPeakL,
        peakR: this.outPeakR,
      },
      [corr.buffer, rms.buffer]
    );
  }
}

registerProcessor('aura-processor', AuraProcessor);
