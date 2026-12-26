/**
 * Built-in demo loop so the plugin can be auditioned without loading a file.
 * 8 seconds, 126 BPM: kick, sub bass, snare, hats, wide detuned pad, pluck.
 */
export function createDemoTrack(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const dur = 8;
  const len = Math.floor(sr * dur);
  const buf = ctx.createBuffer(2, len, sr);
  const L = buf.getChannelData(0);
  const R = buf.getChannelData(1);

  const bpm = 126;
  const beat = 60 / bpm;
  const steps = Math.round(dur / (beat / 4)); // 16th steps
  const stepDur = beat / 4;

  // deterministic PRNG (mulberry32)
  let seed = 0x9e3779b9;
  const rnd = () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const addSample = (i: number, l: number, r: number) => {
    if (i >= 0 && i < len) {
      L[i] += l;
      R[i] += r;
    }
  };

  // ---- kick (every beat) ----
  for (let b = 0; b < dur / beat; b++) {
    const start = Math.floor(b * beat * sr);
    const kickLen = Math.floor(0.32 * sr);
    for (let i = 0; i < kickLen; i++) {
      const t = i / sr;
      const phase = 2 * Math.PI * (48 * t + (75 / 26) * (1 - Math.exp(-t * 26)));
      const env = Math.exp(-t * 15) * (1 - Math.exp(-t * 3000));
      const v = Math.sin(phase) * env * 0.85;
      addSample(start + i, v, v);
    }
  }

  // ---- snare on beats 2 and 4 ----
  for (let b = 0; b < dur / beat; b++) {
    if (b % 2 !== 1) continue;
    const start = Math.floor(b * beat * sr);
    const snLen = Math.floor(0.22 * sr);
    let lp = 0;
    for (let i = 0; i < snLen; i++) {
      const t = i / sr;
      const nz = rnd() * 2 - 1;
      lp = lp * 0.55 + nz * 0.45;
      const hp = nz - lp * 0.6;
      const env = Math.exp(-t * 24);
      const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 35) * 0.25;
      const v = (hp * 0.38 + body) * env;
      addSample(start + i, v, v * 0.95);
    }
  }

  // ---- hats (8th offbeats + a few 16ths), slightly panned ----
  for (let s = 0; s < steps; s++) {
    const isOff = s % 4 === 2;
    const isGhost = s % 8 === 3 || s % 16 === 11;
    if (!isOff && !isGhost) continue;
    const start = Math.floor(s * stepDur * sr);
    const hLen = Math.floor((isOff ? 0.07 : 0.035) * sr);
    const pan = 0.5 + (s % 2 === 0 ? 0.18 : -0.18);
    let prev = 0;
    for (let i = 0; i < hLen; i++) {
      const t = i / sr;
      const nz = rnd() * 2 - 1;
      const hp = nz - prev;
      prev = nz;
      const env = Math.exp(-t * (isOff ? 70 : 120));
      const v = hp * env * (isOff ? 0.12 : 0.07);
      addSample(start + i, v * (1 - pan), v * pan);
    }
  }

  // ---- sub / mid bass (8th notes, A minor) ----
  const bassNotes = [55, 55, 55, 65.41, 55, 55, 73.42, 49];
  for (let s = 0; s < steps; s++) {
    if (s % 4 === 0) continue; // leave kick on the beat
    const start = Math.floor(s * stepDur * sr);
    const note = bassNotes[Math.floor(s / 4) % bassNotes.length];
    const noteLen = Math.floor(stepDur * 0.95 * sr);
    for (let i = 0; i < noteLen; i++) {
      const t = i / sr;
      const env = Math.min(1, t * 400) * Math.exp(-t * 9);
      // saw-ish + sub sine
      let saw = 0;
      for (let h = 1; h <= 6; h++) saw += Math.sin(2 * Math.PI * note * h * t) / h;
      const v = (saw * 0.11 + Math.sin(2 * Math.PI * note * t) * 0.2) * env;
      addSample(start + i, v * 0.95, v * 0.95);
    }
  }

  // ---- wide stereo pad (A minor 9 chord), two slightly different L/R voices ----
  const padNotes = [110, 164.81, 220, 261.63, 329.63, 493.88];
  const padLen = len;
  for (let i = 0; i < padLen; i++) {
    const t = i / sr;
    const swell = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.25 * t - Math.PI / 2);
    let l = 0;
    let r = 0;
    for (let nIdx = 0; nIdx < padNotes.length; nIdx++) {
      const f = padNotes[nIdx];
      const det = 0.004;
      const vib = 1 + 0.002 * Math.sin(2 * Math.PI * 0.31 * t + nIdx);
      const lSaw = Math.sin(2 * Math.PI * f * (1 - det) * vib * t) + 0.5 * Math.sin(2 * Math.PI * f * 2 * (1 - det) * vib * t) + 0.25 * Math.sin(2 * Math.PI * f * 3 * t);
      const rSaw = Math.sin(2 * Math.PI * f * (1 + det) * vib * t + 0.6) + 0.5 * Math.sin(2 * Math.PI * f * 2 * (1 + det) * vib * t + 0.6) + 0.25 * Math.sin(2 * Math.PI * f * 3 * t + 0.6);
      const g = 0.032;
      l += lSaw * g;
      r += rSaw * g;
    }
    L[i] += l * swell;
    R[i] += r * swell;
  }

  // ---- occasional wide pluck / arp with stereo ping-pong ----
  const arp = [440, 659.25, 523.25, 783.99, 659.25, 440, 587.33, 880];
  for (let s = 0; s < steps; s += 2) {
    const start = Math.floor(s * stepDur * sr);
    const f = arp[(s / 2) % arp.length];
    const pLen = Math.floor(0.28 * sr);
    const pan = (s / 2) % 2 === 0 ? 0.25 : 0.75;
    for (let i = 0; i < pLen; i++) {
      const t = i / sr;
      const env = Math.exp(-t * 16) * Math.min(1, t * 600);
      const v =
        (Math.sin(2 * Math.PI * f * t) +
          0.4 * Math.sin(2 * Math.PI * f * 2 * t) +
          0.2 * Math.sin(2 * Math.PI * f * 3.01 * t)) *
        env *
        0.085 *
        (0.55 + 0.45 * Math.sin(2 * Math.PI * 0.5 * s * stepDur));
      addSample(start + i, v * (1 - pan) * 1.4, v * pan * 1.4);
    }
  }

  // soft limiter to avoid clipping, fade edges
  const fade = Math.floor(0.01 * sr);
  for (let i = 0; i < len; i++) {
    let l = L[i];
    let r = R[i];
    l = Math.tanh(l * 1.15) * 0.9;
    r = Math.tanh(r * 1.15) * 0.9;
    if (i < fade) {
      l *= i / fade;
      r *= i / fade;
    } else if (i > len - fade) {
      const k = (len - i) / fade;
      l *= k;
      r *= k;
    }
    L[i] = l;
    R[i] = r;
  }

  return buf;
}
