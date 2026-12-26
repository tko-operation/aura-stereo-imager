'use client';
import { useEffect, useRef } from 'react';
import type { SceneKey } from './tourSteps';

const BANDS = ['#ff5f6d', '#ffb347', '#4ade80', '#38bdf8', '#c084fc'];
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const SANS = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}
function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
function mix(c1: string, c2: string, t: number) {
  const a = parseInt(c1.slice(1), 16);
  const b = parseInt(c2.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r}, ${g}, ${bl})`;
}
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}
function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)];
}

/* ------------------------------------------------------------------ */
/* Scene 1 — Intro: five flowing band waves + rings                    */
/* ------------------------------------------------------------------ */
function sceneIntro(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const cx = w / 2;
  const cy = h / 2;
  const maxR = Math.min(w, h) * 0.46;
  for (let k = 0; k < 7; k++) {
    const r = ((t * 34 + k * 62) % 434) + 30;
    const rr2 = Math.min(r, maxR);
    ctx.strokeStyle = hexA(BANDS[k % 5], Math.max(0, 0.32 - r / 1500));
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, rr2, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let k = 0; k < 30; k++) {
    const px = (k * 97.13 + t * (9 + (k % 5) * 4)) % w;
    const py = h * 0.16 + ((k * 53.7) % (h * 0.68)) + Math.sin(t * 0.8 + k) * 8;
    ctx.fillStyle = hexA(BANDS[k % 5], 0.35);
    ctx.beginPath();
    ctx.arc(px, py, 1.3 + (k % 3) * 0.6, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 5; i++) {
    const base = h * (0.27 + i * 0.115);
    const amp = h * (0.045 + 0.018 * Math.sin(t * 1.2 + i));
    ctx.beginPath();
    for (let x = 0; x <= w; x += 5) {
      const u = x / w;
      const e = Math.pow(Math.sin(Math.PI * clamp(u, 0, 1)), 1.4);
      const y = base + amp * e * Math.sin(u * 11 * Math.PI + t * (1.5 + i * 0.28) + i * 1.3);
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = BANDS[i];
    ctx.lineWidth = 2.2;
    ctx.shadowColor = BANDS[i];
    ctx.shadowBlur = 14;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }
}

/* ------------------------------------------------------------------ */
/* Scene 2 — Crossovers + Band Deletion                                 */
/* ------------------------------------------------------------------ */
function specDb(f: number): number {
  const peaks: [number, number, number][] = [
    [60, 0.95, 0.32],
    [180, 0.72, 0.4],
    [900, 0.55, 0.5],
    [2500, 0.46, 0.42],
    [7000, 0.36, 0.32],
  ];
  let s = 0.01;
  for (const [p, amp, bw] of peaks) {
    const d = Math.log2(f / p) / bw;
    s += amp * Math.exp(-d * d);
  }
  return -90 + 88 * Math.min(1, Math.pow(s, 0.42));
}

function sceneBands(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const padX = w * 0.08;
  const top = h * 0.16;
  const bottom = h * 0.84;
  const FMIN = 20;
  const FMAX = 20000;
  const LG = Math.log(FMAX / FMIN);
  const xOf = (f: number) => padX + (Math.log(f / FMIN) / LG) * (w - 2 * padX);

  const cyc = 0.5 - 0.5 * Math.cos(t * 0.72);
  const base = [120, 500, 2000, 7000];
  const sug = [145, 830, 2500, 5500];
  const freqs = base.map((b, i) => b * Math.pow(sug[i] / b, cyc));
  const del = smooth(0.32, 0.46, cyc) * (1 - smooth(0.74, 0.9, cyc));

  const drawSet = (
    bounds: number[],
    colors: string[],
    alpha: number,
    deletableIndex: number
  ) => {
    if (alpha <= 0.01) return;
    const edges = [20, ...bounds, 20000];
    for (let r = 0; r < colors.length; r++) {
      const x0 = xOf(edges[r]);
      const x1 = xOf(edges[r + 1]);
      ctx.fillStyle = hexA(colors[r], 0.1 * alpha);
      ctx.fillRect(x0, top, Math.max(1, x1 - x0), bottom - top);
    }
    for (let i = 0; i < bounds.length; i++) {
      const x = xOf(bounds[i]);
      const isDel = deletableIndex >= 0 && Math.abs(bounds[i] - freqs[2]) < 0.5;
      ctx.strokeStyle = isDel ? `rgba(148,163,184,${0.5 * alpha})` : hexA(colors[Math.min(i + 1, colors.length - 1)], 0.9 * alpha);
      ctx.lineWidth = isDel ? 1 : 1.5;
      ctx.setLineDash(isDel ? [4, 4] : []);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.setLineDash([]);
      if (!isDel) {
        ctx.beginPath();
        ctx.arc(x, top - 16, 7, 0, Math.PI * 2);
        ctx.fillStyle = hexA(colors[Math.min(i + 1, colors.length - 1)], alpha);
        ctx.fill();
        ctx.strokeStyle = `rgba(8,12,20,${alpha})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  };

  // active (5-band) layout and deleted (4-band, Mid merged into Mid-Low) layout
  drawSet(freqs, BANDS, 1 - del, -1);
  drawSet([freqs[0], freqs[1], freqs[3]], [BANDS[0], BANDS[1], BANDS[3], BANDS[4]], del, -1);

  // spectrum curve
  ctx.beginPath();
  for (let x = padX; x <= w - padX; x += 2) {
    const f = FMIN * Math.pow(FMAX / FMIN, (x - padX) / (w - 2 * padX));
    const db = specDb(f);
    const y = bottom - clamp((db + 90) / 90, 0, 1) * (bottom - top);
    if (x === padX) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = 'rgba(226,232,240,0.9)';
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // frequency labels
  ctx.font = `10px ${MONO}`;
  ctx.textAlign = 'center';
  const labels: [number, string][] = [
    [freqs[0], `${Math.round(freqs[0])}`],
    [freqs[1], `${Math.round(freqs[1])}`],
    [freqs[2], `${(freqs[2] / 1000).toFixed(2)}k`],
    [freqs[3], `${(freqs[3] / 1000).toFixed(2)}k`],
  ];
  for (const [f, s] of labels) {
    ctx.fillStyle = 'rgba(226,232,240,0.8)';
    ctx.fillText(s, xOf(f), top - 32);
  }

  // deleted badge
  if (del > 0.05) {
    ctx.globalAlpha = del;
    const bx = xOf(freqs[1]);
    ctx.fillStyle = 'rgba(13,20,32,0.85)';
    rr(ctx, bx + 8, bottom + 14, 168, 24, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(148,163,184,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.textAlign = 'left';
    ctx.fillText('Mid-Low deleted → merged', bx + 16, bottom + 30);
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = 'rgba(148,163,184,0.65)';
    ctx.textAlign = 'center';
    ctx.fillText('DRAG CROSSOVERS · DOUBLE-CLICK A BAND TO DELETE IT', w / 2, bottom + 28);
  }
}

/* ------------------------------------------------------------------ */
/* Scene 3 — Width × Depth plane                                        */
/* ------------------------------------------------------------------ */
function sceneWidthDepth(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const left = w * 0.12;
  const right = w * 0.92;
  const top = h * 0.12;
  const bottom = h * 0.62;
  ctx.font = `10px ${MONO}`;

  // grid
  ctx.strokeStyle = 'rgba(148,163,184,0.11)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const gx = lerp(left, right, i / 4);
    const gy = lerp(top, bottom, i / 4);
    ctx.beginPath();
    ctx.moveTo(gx, top);
    ctx.lineTo(gx, bottom);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(left, gy);
    ctx.lineTo(right, gy);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(148,163,184,0.7)';
  ctx.textAlign = 'center';
  ctx.fillText('WIDTH  0 → 200 %', (left + right) / 2, bottom + 22);
  ctx.save();
  ctx.translate(left - 24, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText('DEPTH  0 → 100 %', 0, 0);
  ctx.restore();

  const dotAt = (tt: number) => {
    const wx = 0.5 + 0.4 * Math.sin(tt * 0.7);
    const dp = 0.5 + 0.4 * Math.sin(tt * 1.05 + 1.2);
    return { wx, dp, px: left + wx * (right - left), py: bottom - dp * (bottom - top) };
  };
  const cur = dotAt(t);
  // trail
  for (let k = 14; k >= 1; k--) {
    const p = dotAt(t - k * 0.055);
    const c = mix('#38bdf8', '#c084fc', p.dp);
    ctx.fillStyle = hexA(c.startsWith('rgb') ? '#c084fc' : c, 0.22 * (1 - k / 15));
    ctx.beginPath();
    ctx.arc(p.px, p.py, 6 * (1 - k / 18), 0, Math.PI * 2);
    ctx.fill();
  }
  // crosshair
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.setLineDash([3, 4]);
  ctx.beginPath();
  ctx.moveTo(left, cur.py);
  ctx.lineTo(cur.px, cur.py);
  ctx.lineTo(cur.px, bottom);
  ctx.stroke();
  ctx.setLineDash([]);
  // dot
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 20;
  ctx.fillStyle = '#e9d5ff';
  ctx.beginPath();
  ctx.arc(cur.px, cur.py, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#0b101a';
  ctx.beginPath();
  ctx.arc(cur.px, cur.py, 3, 0, Math.PI * 2);
  ctx.fill();

  // readouts
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(226,232,240,0.85)';
  ctx.fillText(`WIDTH ${Math.round(cur.wx * 200)} %`, left, top - 10);
  ctx.textAlign = 'right';
  ctx.fillText(`DEPTH ${Math.round(cur.dp * 100)} %`, right, top - 10);

  // L/R waves at the bottom
  const wy = h * 0.86;
  const span = h * 0.1;
  const sep = cur.wx * span * 0.55;
  const order = cur.dp * 16; // depth shifts R further (pre-delay feel)
  const ripple = (1 - cur.dp) * 0.8;
  ctx.lineWidth = 1.8;
  const drawWave = (color: string, delay: number, gain: number, label: string, lx: number) => {
    ctx.beginPath();
    for (let x = left; x <= right; x += 4) {
      const u = (x - left) / (right - left);
      const y =
        wy +
        span * 0.4 * gain * Math.sin(u * 13 * Math.PI + t * 3.2 - delay) +
        span * 0.16 * ripple * gain * Math.sin(u * 55 * Math.PI + t * 8.5 - delay);
      if (x === left) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = color;
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(label, lx, wy - span * 0.62);
  };
  drawWave('#38bdf8', 0, 1 + sep * 0.004, 'L', left);
  drawWave('#f472b6', order * 0.06, 1 - sep * 0.004, 'R', left + 26);
}

/* ------------------------------------------------------------------ */
/* Scene 4 — Phase Limiter + correlation gauge                          */
/* ------------------------------------------------------------------ */
function scenePhase(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const bx = w * 0.08;
  const bw = w * 0.44;
  const mid = 0.55 + 0.07 * Math.sin(t * 1.7);
  const spike = Math.pow(Math.max(0, Math.sin(t * 1.85)), 5);
  const sideRaw = 0.42 + 0.72 * spike;
  const ratio = sideRaw / mid;
  const gain = Math.min(1, 1.5 / ratio);
  const sideLim = sideRaw * gain;
  const corr = clamp((1 - ratio * ratio) / (1 + ratio * ratio), -1, 1);

  const bar = (y: number, value: number, color: string, label: string, outline: boolean) => {
    ctx.font = `10px ${MONO}`;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(148,163,184,0.8)';
    ctx.fillText(label, bx, y - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    rr(ctx, bx, y, bw, 16, 8);
    ctx.fill();
    const v = clamp(value / 1.6, 0, 1);
    if (outline) {
      ctx.strokeStyle = hexA(color, 0.85);
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      rr(ctx, bx + 1, y + 1, Math.max(8, bw * v - 2), 14, 7);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = color;
      rr(ctx, bx, y, Math.max(8, bw * v), 16, 8);
      ctx.fill();
    }
  };

  bar(h * 0.22, mid, BANDS[3], 'MID RMS', false);
  bar(h * 0.36, sideRaw, '#f59e0b', 'SIDE RMS (raw)', false);
  bar(h * 0.5, sideLim, BANDS[2], 'SIDE RMS (limited)', false);

  // threshold marker at 1.5 * mid
  const thX = bx + bw * clamp((1.5 * mid) / 1.6, 0, 1);
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(thX, h * 0.32);
  ctx.lineTo(thX, h * 0.7);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(226,232,240,0.7)';
  ctx.textAlign = 'center';
  ctx.fillText('LIMIT 1.5×', thX, h * 0.735);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = `11px ${MONO}`;
  ctx.fillText(`ratio ${ratio.toFixed(2)}`, bx, h * 0.82);
  ctx.fillStyle = gain < 0.999 ? '#4ade80' : 'rgba(148,163,184,0.6)';
  ctx.fillText(gain < 0.999 ? `limiter −${((1 - gain) * 100).toFixed(0)} %` : 'limiter idle', bx, h * 0.88);

  // gauge
  const gx = w * 0.78;
  const gy = h * 0.56;
  const gr = Math.min(w, h) * 0.19;
  ctx.strokeStyle = 'rgba(148,163,184,0.18)';
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.arc(gx, gy, gr, (-135 * Math.PI) / 180 + Math.PI / 2, (135 * Math.PI) / 180 + Math.PI / 2);
  ctx.stroke();
  const color = corr > 0.5 ? '#4ade80' : corr >= 0 ? '#fbbf24' : '#f87171';
  const ang = -135 + 135 * (corr + 1);
  const [ax, ay] = polar(gx, gy, gr - 14, ang);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(gx, gy);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(gx, gy, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = `700 20px ${MONO}`;
  ctx.fillText(`${corr >= 0 ? '+' : ''}${corr.toFixed(2)}`, gx, gy + gr + 26);
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(148,163,184,0.75)';
  ctx.fillText('BAND CORRELATION', gx, gy + gr + 42);
  // FAST / SLOW badges
  const chips = ['FAST 5 ms', 'SLOW 75 ms'];
  ctx.font = `10px ${MONO}`;
  chips.forEach((label, i) => {
    const cx = gx - 62 + i * 68;
    const on = (i === 0 && spike > 0.25) || (i === 1 && spike <= 0.25);
    ctx.strokeStyle = on ? '#38bdf8' : 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 1;
    rr(ctx, cx - 32, gy - gr - 46, 64, 20, 6);
    ctx.stroke();
    ctx.fillStyle = on ? '#e0f2fe' : 'rgba(148,163,184,0.55)';
    ctx.fillText(label, cx, gy - gr - 32);
  });
}

/* ------------------------------------------------------------------ */
/* Scene 5 — AI Analyze                                                 */
/* ------------------------------------------------------------------ */
function sceneAI(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const x0 = w * 0.08;
  const x1 = w * 0.92;
  ctx.font = `10px ${MONO}`;
  // waveform
  const n = 86;
  const wy = h * 0.24;
  const wh = h * 0.16;
  const head = clamp((t * 0.32) % 1.2, 0, 1);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const amp = 0.12 + 0.88 * Math.abs(Math.sin(i * 0.37 + 0.4) * Math.sin(i * 0.11 + 0.7)) * (0.5 + 0.5 * Math.sin(u * Math.PI));
    const bx = lerp(x0, x1, u);
    const bh = amp * wh;
    const bandIdx = Math.min(4, Math.floor(u * 5));
    ctx.fillStyle = u <= head ? hexA(BANDS[bandIdx], 0.85) : 'rgba(148,163,184,0.22)';
    ctx.fillRect(bx - 2.2, wy - bh / 2, 4.4, bh);
  }
  const phx = lerp(x0, x1, head);
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(phx, wy - wh * 0.7);
  ctx.lineTo(phx, wy + wh * 0.7);
  ctx.stroke();
  ctx.fillStyle = 'rgba(226,232,240,0.8)';
  ctx.textAlign = 'left';
  ctx.fillText('ANALYZING TRACK · 16 kHz FEATURE STREAM', x0, wy - wh * 0.72);

  // feature pills
  const feats = ['CORR +0.96', 'M/S −16.6 dB', 'ONSETS 5.3/s', 'CLUB / PSYTRANCE'];
  ctx.textAlign = 'center';
  feats.forEach((f, i) => {
    const a = smooth(0.25 + i * 0.14, 0.45 + i * 0.14, t);
    if (a <= 0.01) return;
    const pw = w * 0.19;
    const px = x0 + i * (pw + w * 0.02);
    const py = h * 0.47;
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(56,189,248,0.08)';
    rr(ctx, px, py, pw, 28, 9);
    ctx.fill();
    ctx.strokeStyle = 'rgba(56,189,248,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#cfe8ff';
    ctx.fillText(f, px + pw / 2, py + 18);
    ctx.globalAlpha = 1;
  });

  // suggestion rows
  const names = ['LOW', 'MID-LOW', 'MID', 'HI-MID', 'HI'];
  const vals = [30, 70, 115, 155, 145];
  const barX = w * 0.27;
  const barW = w * 0.52;
  names.forEach((nm, i) => {
    const a = smooth(0.9 + i * 0.16, 1.2 + i * 0.16, t);
    const y = h * (0.63 + i * 0.07);
    ctx.globalAlpha = 0.25 + 0.75 * a;
    ctx.fillStyle = BANDS[i];
    ctx.beginPath();
    ctx.arc(x0 + 5, y, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#dbe5f3';
    ctx.fillText(nm, x0 + 18, y + 4);
    if (i === 2 && a > 0.6) {
      ctx.fillStyle = '#fbbf24';
      ctx.font = `9px ${MONO}`;
      ctx.fillText('LOCKED', x0 + 68, y + 4);
      ctx.font = `10px ${MONO}`;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    rr(ctx, barX, y - 5, barW, 10, 5);
    ctx.fill();
    const v = (vals[i] / 200) * barW * a;
    ctx.fillStyle = BANDS[i];
    rr(ctx, barX, y - 5, Math.max(6, v), 10, 5);
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e6ecf5';
    ctx.fillText(`${Math.round(lerp(100, vals[i], a))} %`, x1, y + 4);
    // ghost crossover ticks at the top of the bar area
    ctx.globalAlpha = 1;
  });

  // AI ghost crossovers
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 1;
  const gf = [0.1, 0.34, 0.62, 0.82];
  ctx.globalAlpha = smooth(1.4, 2.2, t);
  gf.forEach((u) => {
    const gx = lerp(x0, x1, u);
    ctx.beginPath();
    ctx.moveTo(gx, wy - wh * 0.5);
    ctx.lineTo(gx, h * 0.93);
    ctx.stroke();
  });
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.fillText('AI GHOST', x0, h * 0.955);
}

/* ------------------------------------------------------------------ */
/* Scene 6 — Delta + monitor matrix                                     */
/* ------------------------------------------------------------------ */
function sceneDelta(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const x0 = w * 0.08;
  const x1 = w * 0.92;
  ctx.font = `10px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(148,163,184,0.8)';
  ctx.fillText('DRY', x0, h * 0.16);
  ctx.fillStyle = '#f59e0b';
  ctx.fillText('Δ  PROCESSED − DRY (latency compensated)', x0, h * 0.5);

  const drawWave = (yMid: number, amp: number, color: string, delta: boolean, alpha: number) => {
    ctx.beginPath();
    for (let x = x0; x <= x1; x += 3) {
      const u = (x - x0) / (x1 - x0);
      const env = Math.pow(Math.sin(u * Math.PI), 0.7);
      const v = 0.55 * Math.sin(u * 55 + t * 2.2) + 0.3 * Math.sin(u * 131 + t * 3.9) + 0.15 * Math.sin(u * 310 + t * 6.1);
      const mod = delta ? 0.25 + 0.75 * Math.abs(Math.sin(u * 8 + t * 1.3)) : 1;
      const y = yMid + v * env * amp * mod;
      if (x === x0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = hexA(color, alpha);
    ctx.lineWidth = delta ? 2 : 1.5;
    ctx.stroke();
  };
  drawWave(h * 0.3, h * 0.1, '#38bdf8', false, 0.5);
  drawWave(h * 0.64, h * 0.12, '#f59e0b', true, 0.95);
  ctx.beginPath();
  ctx.moveTo(x0, h * 0.64);
  ctx.lineTo(x1, h * 0.64);
  ctx.strokeStyle = 'rgba(148,163,184,0.15)';
  ctx.stroke();

  // monitor pills
  const monitors = ['STEREO', 'L', 'R', 'M', 'S', 'A', 'MONO'];
  const active = Math.floor(t * 1.1) % monitors.length;
  const totalW = x1 - x0;
  const gap = totalW * 0.012;
  const pw = (totalW - gap * (monitors.length - 1)) / monitors.length;
  monitors.forEach((m, i) => {
    const px = x0 + i * (pw + gap);
    const on = i === active;
    ctx.fillStyle = on ? 'rgba(56,189,248,0.2)' : 'rgba(255,255,255,0.04)';
    rr(ctx, px, h * 0.84, pw, 30, 9);
    ctx.fill();
    ctx.strokeStyle = on ? 'rgba(56,189,248,0.8)' : 'rgba(148,163,184,0.2)';
    ctx.lineWidth = on ? 1.5 : 1;
    ctx.stroke();
    ctx.fillStyle = on ? '#e0f2fe' : 'rgba(148,163,184,0.75)';
    ctx.textAlign = 'center';
    ctx.fillText(m, px + pw / 2, h * 0.84 + 19);
  });
}

/* ------------------------------------------------------------------ */
/* Scene 7 — Deep Dive band card                                        */
/* ------------------------------------------------------------------ */
function sceneDeepDive(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const px = w * 0.11;
  const py = h * 0.09;
  const pw = w * 0.78;
  const ph = h * 0.82;
  ctx.fillStyle = 'rgba(15,22,36,0.92)';
  rr(ctx, px, py, pw, ph, 16);
  ctx.fill();
  ctx.strokeStyle = '#24304a';
  ctx.lineWidth = 1;
  ctx.stroke();
  // accent top
  ctx.save();
  rr(ctx, px, py, pw, ph, 16);
  ctx.clip();
  ctx.fillStyle = BANDS[3];
  ctx.fillRect(px, py, pw, 2.5);
  ctx.restore();

  // header
  ctx.fillStyle = BANDS[3];
  ctx.beginPath();
  ctx.arc(px + 24, py + 30, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.textAlign = 'left';
  ctx.font = `700 13px ${SANS}`;
  ctx.fillStyle = '#e6ecf5';
  ctx.fillText('Hi-Mid', px + 38, py + 34);
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(148,163,184,0.8)';
  ctx.fillText('2.00k–7.00k Hz', px + 92, py + 34);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#4ade80';
  ctx.fillText('+0.78', px + pw - 22, py + 34);

  // width knob
  const kx = px + 62;
  const ky = py + 112;
  const kr = 30;
  const knobV = 0.5 + 0.35 * Math.sin(t * 0.9); // 0..1 → 80..160 %
  const widthPct = Math.round(lerp(80, 160, knobV));
  ctx.strokeStyle = '#262c3a';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(kx, ky, kr, (-135 * Math.PI) / 180 + Math.PI / 2, (135 * Math.PI) / 180 + Math.PI / 2);
  ctx.stroke();
  const ka = -135 + 270 * (widthPct / 200);
  const [ax, ay] = polar(kx, ky, kr, ka);
  ctx.strokeStyle = BANDS[3];
  ctx.beginPath();
  ctx.arc(kx, ky, kr, Math.PI / 2 - (135 * Math.PI) / 180, Math.PI / 2 + (ka * Math.PI) / 180);
  ctx.stroke();
  ctx.strokeStyle = BANDS[3];
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(kx, ky);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e6ecf5';
  ctx.font = `700 12px ${MONO}`;
  ctx.fillText(`${widthPct}%`, kx, ky + kr + 30);
  ctx.fillStyle = 'rgba(148,163,184,0.7)';
  ctx.font = `9px ${MONO}`;
  ctx.fillText('WIDTH', kx, ky + kr + 44);

  // sliders
  const sx = px + pw * 0.34;
  const sw = pw * 0.55;
  const rows: [string, number, string][] = [
    ['Spread', 0.2 + 0.25 * (0.5 + 0.5 * Math.sin(t * 1.1 + 0.4)), 'ms'],
    ['TruePhase', 0.15 + 0.3 * (0.5 + 0.5 * Math.sin(t * 0.9 + 1.7)), 'ms'],
    ['Dyn Range', 0.45 + 0.3 * (0.5 + 0.5 * Math.sin(t * 1.3 + 2.6)), '%'],
    ['Depth', 0.2 + 0.4 * (0.5 + 0.5 * Math.sin(t * 0.8 + 3.4)), '%'],
  ];
  ctx.font = `10px ${MONO}`;
  rows.forEach(([label, v, unit], i) => {
    const y = py + 118 + i * 38;
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(148,163,184,0.85)';
    ctx.fillText(label, px + 24, y);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    rr(ctx, sx, y - 12, sw, 5, 3);
    ctx.fill();
    ctx.fillStyle = BANDS[3];
    rr(ctx, sx, y - 12, sw * v, 5, 3);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(sx + sw * v, y - 9.5, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e0f2fe';
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#e6ecf5';
    const shown = unit === 'ms' ? (v * 40).toFixed(1) : Math.round(v * 100).toString();
    ctx.fillText(`${shown} ${unit}`, px + pw - 22, y);
  });

  // chips
  const cy = py + ph - 46;
  const chips: [string, boolean][] = [
    ['LIMIT', Math.sin(t * 2) > -0.2],
    ['FAST', Math.sin(t * 1.4) > 0],
    ['SLOW', Math.sin(t * 1.4) <= 0],
    ['WARM', Math.sin(t * 0.8) > 0.2],
    ['DRIVE', Math.sin(t * 0.8 + 2) > 0.5],
  ];
  let cx = px + 24;
  ctx.font = `10px ${MONO}`;
  chips.forEach(([label, on]) => {
    const cw = label.length * 7 + 18;
    ctx.fillStyle = on ? 'rgba(56,189,248,0.18)' : 'rgba(255,255,255,0.04)';
    rr(ctx, cx, cy, cw, 24, 7);
    ctx.fill();
    ctx.strokeStyle = on ? 'rgba(56,189,248,0.7)' : 'rgba(148,163,184,0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = on ? '#e0f2fe' : 'rgba(148,163,184,0.65)';
    ctx.textAlign = 'left';
    ctx.fillText(label, cx + 9, cy + 16);
    cx += cw + 6;
  });
}

/* ------------------------------------------------------------------ */
/* Scene 8 — Roadmap                                                    */
/* ------------------------------------------------------------------ */
function sceneRoadmap(ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  const x0 = w * 0.1;
  const x1 = w * 0.9;
  const y = h * 0.46;
  const ph = clamp(t / 7.5, 0, 1);
  const px = lerp(x0, x1, ph);

  ctx.strokeStyle = 'rgba(148,163,184,0.18)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.stroke();

  const grad = ctx.createLinearGradient(x0, 0, x1, 0);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(0.5, '#818cf8');
  grad.addColorStop(1, '#c084fc');
  ctx.strokeStyle = grad;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(px, y);
  ctx.stroke();

  // particles
  for (let k = 0; k < 5; k++) {
    const u = ((t * 0.22 + k * 0.2) % 1) * ph;
    const gx = lerp(x0, px, u);
    ctx.fillStyle = 'rgba(224,242,254,0.75)';
    ctx.beginPath();
    ctx.arc(gx, y, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  const nodes: [number, string, string, string][] = [
    [0.1, 'NOW', 'Web edition v2.0', 'AudioWorklet DSP · AI heuristics'],
    [0.5, 'NEXT', 'Native plugin', 'VST3 · AU · AAX · JUCE 8'],
    [0.9, 'LATER', 'WASM + ONNX', 'Portable core · optional model'],
  ];
  nodes.forEach(([u, tag, title, sub]) => {
    const nx = lerp(x0, x1, u);
    const reached = ph >= u - 0.02;
    const active = reached && ph < u + 0.16;
    if (active) {
      const pulse = 12 + 8 * Math.sin(t * 4);
      ctx.strokeStyle = 'rgba(125,211,252,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(nx, y, pulse, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(nx, y, 8, 0, Math.PI * 2);
    ctx.fillStyle = reached ? '#e0f2fe' : '#1b2538';
    ctx.fill();
    ctx.strokeStyle = reached ? '#38bdf8' : 'rgba(148,163,184,0.4)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.font = `700 10px ${MONO}`;
    ctx.fillStyle = reached ? '#7dd3fc' : 'rgba(148,163,184,0.6)';
    ctx.fillText(tag, nx, y - 30);
    ctx.font = `700 14px ${SANS}`;
    ctx.fillStyle = reached ? '#e6ecf5' : 'rgba(148,163,184,0.65)';
    ctx.fillText(title, nx, y + 44);
    ctx.font = `10px ${MONO}`;
    ctx.fillStyle = 'rgba(148,163,184,0.75)';
    ctx.fillText(sub, nx, y + 62);
  });

  // progress head
  ctx.shadowColor = '#a78bfa';
  ctx.shadowBlur = 18;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(px, y, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.textAlign = 'center';
  ctx.font = `10px ${MONO}`;
  ctx.fillStyle = 'rgba(148,163,184,0.6)';
  ctx.fillText('ONE DETERMINISTIC DSP CORE · SAME ARCHITECTURE ON EVERY PLATFORM', w / 2, h * 0.86);
}

function drawScene(scene: SceneKey, ctx: CanvasRenderingContext2D, w: number, h: number, t: number) {
  switch (scene) {
    case 'intro':
      return sceneIntro(ctx, w, h, t);
    case 'bands':
      return sceneBands(ctx, w, h, t);
    case 'widthDepth':
      return sceneWidthDepth(ctx, w, h, t);
    case 'phase':
      return scenePhase(ctx, w, h, t);
    case 'ai':
      return sceneAI(ctx, w, h, t);
    case 'delta':
      return sceneDelta(ctx, w, h, t);
    case 'deepDive':
      return sceneDeepDive(ctx, w, h, t);
    case 'roadmap':
      return sceneRoadmap(ctx, w, h, t);
  }
}

export default function TourVisual({ scene }: { scene: SceneKey }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const start = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (w < 10 || h < 10) return;
      ctx.clearRect(0, 0, w, h);
      const t = reduce ? 2.4 : (now - start) / 1000;
      drawScene(scene, ctx, w, h, t);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [scene]);

  return (
    <div className="tour-canvas-wrap" ref={wrapRef}>
      <canvas ref={canvasRef} aria-hidden="true" />
    </div>
  );
}
