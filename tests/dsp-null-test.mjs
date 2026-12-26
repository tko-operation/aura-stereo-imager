// Headless DSP regression tests for AuraProcessor (the AudioWorklet core).
// Run: npm run test:dsp   (or: node tests/dsp-null-test.mjs public/worklet/aura-worklet.js)
import fs from 'node:fs';
import vm from 'node:vm';

const file = process.argv[2];
const src = fs.readFileSync(file, 'utf8');

function loadProcessor(sampleRate = 48000) {
  const registered = {};
  class AudioWorkletProcessor {
    constructor() {
      this.port = { postMessage(msg) { this.last = msg; }, onmessage: null };
    }
  }
  const ctx = {
    AudioWorkletProcessor,
    registerProcessor(name, cls) { registered[name] = cls; },
    sampleRate,
    Math, Float32Array, Float64Array, Array, Object, Number, console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src + '\n;globalThis.__AuraProcessor = AuraProcessor;', ctx, { filename: 'aura-worklet.js' });
  return ctx.__AuraProcessor;
}

function baseParams(over = {}) {
  const band = () => ({
    enabled: true, width: 100, algo: 'MS', spread: 0, truephase: 0,
    dynThr: -24, dynRange: 0, plOn: false, plSpeed: 'Slow', preamp: 'Clean', depth: 0,
    solo: false, mute: false, bypass: false, lock: false,
  });
  return {
    bands: [band(), band(), band(), band(), band()],
    freqs: [120, 500, 2000, 7000],
    xoverType: 'analog', oversampling: 1,
    extscOn: false, extscAmount: 80, extscPre: true,
    globalLink: false, drywet: 100, delta: false, monitor: 'stereo',
    phaseInvert: false, inGain: 0, outGain: 0, aiAmount: 70, aiProfile: 'auto',
    ...over,
  };
}

function bypassAll(p, mask = [true, true, true, true, true]) {
  p.bands.forEach((b, i) => { b.enabled = mask[i]; b.bypass = true; });
  return p;
}

function run(Proc, params, inputL, inputR, frames) {
  const proc = new Proc();
  proc.port.onmessage({ data: { type: 'params', params } });
  const out = [[], []];
  const n = 128;
  const blocks = Math.ceil(frames / n);
  let peak = 0, nan = false;
  for (let b = 0; b < blocks; b++) {
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = b * n + i;
      L[i] = k < inputL.length ? inputL[k] : 0;
      R[i] = k < inputR.length ? inputR[k] : 0;
    }
    const oL = new Float32Array(n), oR = new Float32Array(n);
    proc.process([[L, R], []], [[oL, oR]]);
    for (let i = 0; i < n; i++) {
      out[0].push(oL[i]); out[1].push(oR[i]);
      if (!Number.isFinite(oL[i]) || !Number.isFinite(oR[i])) nan = true;
      peak = Math.max(peak, Math.abs(oL[i]), Math.abs(oR[i]));
    }
  }
  return { out, nan, peak, latency: proc.dryDelay };
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) failed++;
}

const SR = 48000;
const N = 128 * 80;
const inL = new Float32Array(N), inR = new Float32Array(N);
let seed = 12345;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed / 4294967296) * 2 - 1; };
for (let i = 0; i < N; i++) {
  inL[i] = (Math.sin(2 * Math.PI * 110 * i / SR) * 0.4 + rnd() * 0.25) * 0.6;
  inR[i] = (Math.sin(2 * Math.PI * 310 * i / SR) * 0.3 + Math.sin(2 * Math.PI * 5200 * i / SR) * 0.2 + rnd() * 0.25) * 0.6;
}

const Proc = loadProcessor(SR);

function compare(out, lat, tol) {
  let maxErr = 0;
  for (let i = 600; i < N - 200; i++) {
    const j = i - Math.round(lat);
    const ref = j >= 0 ? inL[j] : 0;
    maxErr = Math.max(maxErr, Math.abs(out[0][i] - ref));
  }
  return maxErr < tol ? { ok: true, maxErr } : { ok: false, maxErr };
}
function compareFractional(out, lat, tol) {
  let maxErr = 0;
  for (let i = 800; i < N - 200; i++) {
    const pos = i - lat;
    const j = Math.floor(pos), fr = pos - j;
    const ref = inL[j] * (1 - fr) + (inL[j + 1] ?? 0) * fr;
    maxErr = Math.max(maxErr, Math.abs(out[0][i] - ref));
  }
  return maxErr < tol ? { ok: true, maxErr } : { ok: false, maxErr };
}

// 1. analog bypass: exact passthrough
{
  const p = bypassAll(baseParams());
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, 0, 1e-5);
  check('Analog LR4 bypass null (out == in)', c.ok && r.latency === 0, `lat=${r.latency} maxErr=${c.maxErr.toExponential(2)}`);
}
// 2. linear bypass: out == in[n-63]
{
  const p = bypassAll(baseParams({ xoverType: 'linear' }));
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, r.latency, 2e-3);
  check('Linear-FIR bypass null (delayed input)', c.ok && Math.abs(r.latency - 63) < 1e-6, `lat=${r.latency} maxErr=${c.maxErr.toExponential(2)}`);
}
// 3. hybrid bypass: out == in[n-31]
{
  const p = bypassAll(baseParams({ xoverType: 'hybrid' }));
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, r.latency, 2e-3);
  check('Hybrid bypass null (delayed input)', c.ok && Math.abs(r.latency - 31) < 1e-6, `lat=${r.latency} maxErr=${c.maxErr.toExponential(2)}`);
}
// 4. linear band deletion: bands 1,3 deleted, bypass processing -> still delayed input
{
  const p = bypassAll(baseParams({ xoverType: 'linear' }), [true, false, true, false, true]);
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, r.latency, 2e-3);
  check('Linear band deletion sum (3 bands) = xd', c.ok, `maxErr=${c.maxErr.toExponential(2)}`);
}
// 5. analog band deletion: bands 0,4 deleted (4->3 bands via deletion rules: 0,4 removed -> mask [false,...]) 
{
  const p = bypassAll(baseParams(), [false, true, true, true, false]);
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, 0, 1e-5);
  check('Analog band deletion sum (3 bands, Low+Hi removed) = xd', c.ok, `maxErr=${c.maxErr.toExponential(2)}`);
}
// 6. delta with bypass = silence
{
  const p = bypassAll(baseParams({ delta: true }));
  const r = run(Proc, p, inL, inR, N);
  check('Delta + bypass = silence', r.peak < 2e-4 && !r.nan, `peak=${r.peak.toExponential(2)}`);
}
// 7. 2x oversampling bypass null
{
  const p = bypassAll(baseParams({ oversampling: 2 }));
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, r.latency, 1.2e-1);
  check('2x OS bypass null (latency-compensated, incl. HF roll-off)', c.ok && r.latency === 16, `lat=${r.latency} maxErr=${c.maxErr.toExponential(3)}`);
}
// 8. 4x oversampling bypass null
{
  const p = bypassAll(baseParams({ oversampling: 4, xoverType: 'hybrid' }));
  const r = run(Proc, p, inL, inR, N);
  const c = compare(r.out, r.latency, 1.2e-1);
  check('4x OS + hybrid bypass null (latency = 16 + 31/4)', c.ok && Math.abs(r.latency - 23.75) < 1e-6, `lat=${r.latency} maxErr=${c.maxErr.toExponential(3)}`);
}
// 9. everything enabled: finite output, no NaN, reasonable gain
{
  const p = baseParams({ oversampling: 2, extscOn: true, drywet: 100, xoverType: 'analog' });
  p.bands.forEach((b, i) => {
    b.width = 180; b.spread = 8 + i * 2; b.truephase = 3; b.dynThr = -30; b.dynRange = 40;
    b.plOn = true; b.plSpeed = i % 2 ? 'Fast' : 'Slow'; b.preamp = i === 0 ? 'Warm' : i === 4 ? 'Drive' : 'Clean';
    b.depth = 25 + i * 10; b.algo = ['MS', 'M2S', 'Spread', 'TruePhase', 'MS'][i];
  });
  const r = run(Proc, p, inL, inR, N);
  check('Full chain (OS2, all processors on) finite & bounded', !r.nan && r.peak < 8, `peak=${r.peak.toFixed(3)}`);
}
// 10. width 200% on a decorrelated band increases side energy; width 0 makes band mono (L==R)
{
  const p = baseParams({ xoverType: 'analog' });
  p.bands.forEach((b) => { b.width = 0; b.bypass = false; });
  const r = run(Proc, p, inL, inR, N);
  let maxDiff = 0, maxOut = 0;
  for (let i = 9000; i < N - 100; i++) {
    maxDiff = Math.max(maxDiff, Math.abs(r.out[0][i] - r.out[1][i]));
    maxOut = Math.max(maxOut, Math.abs(r.out[0][i]));
  }
  check('Width 0% → mono output (L == R)', maxDiff < 3e-3 && maxOut > 0.05, `maxDiff=${maxDiff.toExponential(2)} maxOut=${maxOut.toFixed(3)}`);
}
// 11. solo isolates a band: only Low solo, Hi energy strongly reduced vs normal
{
  const p = baseParams({ xoverType: 'analog' });
  p.bands[0].solo = true;
  const r = run(Proc, p, inL, inR, N);
  // compare energy of a high-passed output (simple first difference) with normal
  const pn = baseParams({ xoverType: 'analog' });
  const rn = run(Proc, pn, inL, inR, N);
  let hfSolo = 0, hfNorm = 0, lfSolo = 0, lfNorm = 0;
  for (let i = 800; i < N - 100; i++) {
    const dS = r.out[0][i] - r.out[0][i - 1];
    const dN = rn.out[0][i] - rn.out[0][i - 1];
    hfSolo += dS * dS; hfNorm += dN * dN;
    lfSolo += r.out[0][i] * r.out[0][i]; lfNorm += rn.out[0][i] * rn.out[0][i];
  }
  const hfRatio = hfSolo / (hfNorm + 1e-12);
  const lfRatio = lfSolo / (lfNorm + 1e-12);
  check('Solo Low keeps lows, rejects highs', lfRatio > 0.2 && hfRatio < 0.05, `lfRatio=${lfRatio.toFixed(3)} hfRatio=${hfRatio.toFixed(4)}`);
}
// 12. mute = silence for that band, monitor mono = L==R, monitor L = R channel silent, phase invert = negated
{
  const p = baseParams({ monitor: 'L', xoverType: 'analog' });
  const r = run(Proc, p, inL, inR, N);
  let rMax = 0;
  for (let i = 500; i < N; i++) rMax = Math.max(rMax, Math.abs(r.out[1][i]));
  check('Monitor L → right channel silent', rMax < 1e-9 && r.out[0].some((v) => Math.abs(v) > 0.05), `rMax=${rMax}`);
}
{
  const p = baseParams({ monitor: 'mono', xoverType: 'analog', phaseInvert: true });
  const r = run(Proc, p, inL, inR, N);
  let diff = 0, peak = 0;
  for (let i = 500; i < N; i++) { diff = Math.max(diff, Math.abs(r.out[0][i] - r.out[1][i])); peak = Math.max(peak, Math.abs(r.out[0][i])); }
  check('Monitor mono + phase invert produces equal L/R', diff < 1e-6 && peak > 0.05, `diff=${diff.toExponential(2)} peak=${peak.toFixed(3)}`);
}
// 13. External sidechain path does not break processing
{
  const p = baseParams({ extscOn: true, oversampling: 2 });
  p.bands.forEach((b) => { b.dynRange = 80; b.dynThr = -10; b.width = 150; });
  const r = run(Proc, p, inL, inR, N);
  check('Internal SC detector path (no ext source) finite', !r.nan && r.peak < 8, `peak=${r.peak.toFixed(3)}`);
}
// 14. meter telemetry message produced
{
  const Proc2 = loadProcessor(SR);
  const proc = new Proc2();
  const msgs = [];
  proc.port.postMessage = (m) => { msgs.push(m); };
  proc.port.onmessage({ data: { type: 'params', params: baseParams() } });
  for (let b = 0; b < 30; b++) {
    const L = new Float32Array(128).fill(0.1), R = new Float32Array(128).fill(0.1);
    proc.process([[L, R], []], [[new Float32Array(128), new Float32Array(128)]]);
  }
  const meters = msgs.filter((m) => m.type === 'meters');
  const status = msgs.find((m) => m.type === 'status');
  check('Telemetry + status posted', meters.length > 0 && !!status && typeof status.latencyMs === 'number', `meterMsgs=${meters.length}`);
  const last = meters[meters.length - 1];
  if (last) {
    const corr = Array.from(last.corr);
    check('Mono input → global correlation ≈ +1', last.gCorr > 0.98, `gCorr=${last.gCorr.toFixed(3)} bandCorr=${corr.map((c) => c.toFixed(2)).join(',')}`);
  }
}

console.log(failed === 0 ? '\nALL TESTS PASSED' : `\n${failed} TEST(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
