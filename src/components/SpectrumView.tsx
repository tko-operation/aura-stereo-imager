'use client';
import { useEffect, useRef } from 'react';
import type { AuraParams } from '@/lib/params';
import { BANDS, formatFreq } from '@/lib/params';
import type { AiSuggestion } from '@/lib/ai';
import type { AuraEngine } from '@/lib/engine';

export type SpectrumViewMode = 'normal' | 'lr' | 'ms' | 'overlay';

const FMIN = 20;
const FMAX = 20000;
const DB_MIN = -96;
const DB_MAX = 0;

interface Props {
  engine: AuraEngine | null;
  params: AuraParams;
  view: SpectrumViewMode;
  suggestion: AiSuggestion | null;
  mode: 'ai' | 'deep';
  corr: number[];
  onFreq: (boundary: number, f: number) => void;
  onToggleBand: (band: number) => void;
  onViewChange: (v: SpectrumViewMode) => void;
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function hexToRgba(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const n = parseInt(h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function edgeFreqs(freqs: number[]): number[] {
  return [FMIN, freqs[0], freqs[1], freqs[2], freqs[3], FMAX];
}

export default function SpectrumView({
  engine,
  params,
  view,
  suggestion,
  mode,
  corr,
  onFreq,
  onToggleBand,
  onViewChange,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ engine, params, view, suggestion, mode, corr, onFreq, onToggleBand });
  latest.current = { engine, params, view, suggestion, mode, corr, onFreq, onToggleBand };

  const sizeRef = useRef({ w: 800, h: 300 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth;
      const h = wrap.clientHeight;
      sizeRef.current = { w, h };
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    let arrL = new Float32Array(2048);
    let arrR = new Float32Array(2048);
    let arrM = new Float32Array(2048);
    let arrS = new Float32Array(2048);

    const loop = () => {
      raf = requestAnimationFrame(loop);
      const { engine: eng, params: P, view: V, suggestion: SUG, mode: MODE, corr: CORR } = latest.current;
      const { w, h } = sizeRef.current;
      if (w < 10 || h < 10) return;

      const plotTop = 44;
      const stripH = 26;
      const plotBottom = h - stripH;
      const logRange = Math.log(FMAX / FMIN);
      const xOf = (f: number) => (Math.log(Math.max(FMIN, f) / FMIN) / logRange) * w;
      const fOf = (x: number) => FMIN * Math.pow(FMAX / FMIN, clamp(x / w, 0, 1));

      // background
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#0c111b');
      bg.addColorStop(1, '#080b12');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const edges = edgeFreqs(P.freqs);
      const xs = edges.map(xOf);

      // band colour fills
      for (let i = 0; i < 5; i++) {
        const x0 = xs[i];
        const x1 = xs[i + 1];
        const enabled = P.bands[i].enabled;
        ctx.fillStyle = enabled ? hexToRgba(BANDS[i].color, 0.075) : 'rgba(148,163,184,0.03)';
        ctx.fillRect(x0, plotTop, Math.max(1, x1 - x0), plotBottom - plotTop);
      }

      // grid
      const gridFreqs = [30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 15000];
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      for (const f of gridFreqs) {
        const x = xOf(f);
        ctx.strokeStyle = 'rgba(148,163,184,0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, plotTop);
        ctx.lineTo(x, plotBottom);
        ctx.stroke();
        ctx.fillStyle = 'rgba(148,163,184,0.5)';
        ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x, plotBottom - 4);
      }
      for (const db of [-80, -60, -40, -20, 0]) {
        const y = plotBottom - ((db - DB_MIN) / (DB_MAX - DB_MIN)) * (plotBottom - plotTop);
        ctx.strokeStyle = 'rgba(148,163,184,0.07)';
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      // ---- spectrum data ----
      let hasSignal = false;
      let sr = 48000;
      let fftSize = 4096;
      const tap = eng && eng.post;
      if (tap && eng && eng.ctx) {
        sr = eng.ctx.sampleRate;
        fftSize = tap.L.fftSize;
        if (arrL.length !== tap.L.frequencyBinCount) {
          arrL = new Float32Array(tap.L.frequencyBinCount);
          arrR = new Float32Array(tap.R.frequencyBinCount);
          arrM = new Float32Array(tap.M.frequencyBinCount);
          arrS = new Float32Array(tap.S.frequencyBinCount);
        }
        tap.L.getFloatFrequencyData(arrL);
        tap.R.getFloatFrequencyData(arrR);
        tap.M.getFloatFrequencyData(arrM);
        tap.S.getFloatFrequencyData(arrS);
        hasSignal = Number.isFinite(arrL[Math.min(40, arrL.length - 1)]);
      }
      const binHz = sr / fftSize;
      const readDb = (arr: Float32Array, f: number) => {
        const b = f / binHz;
        const i0 = Math.min(arr.length - 2, Math.max(0, Math.floor(b)));
        const fr = clamp(b - i0, 0, 1);
        const v = arr[i0] * (1 - fr) + arr[i0 + 1] * fr;
        return Number.isFinite(v) ? v : DB_MIN;
      };
      const powerDb = (arrA: Float32Array, arrB: Float32Array, f: number) => {
        const a = readDb(arrA, f);
        const b = readDb(arrB, f);
        const p = Math.pow(10, a / 10) + Math.pow(10, b / 10);
        const d = 10 * Math.log10(p + 1e-30);
        return Number.isFinite(d) ? clamp(d, DB_MIN, DB_MAX + 3) : DB_MIN;
      };
      const powerLR = (f: number) => powerDb(arrL, arrR, f);

      const drawCurve = (opts: {
        top: number;
        bottom: number;
        baseline: number;
        flip: boolean;
        getDb: (f: number) => number;
        stroke: string;
        fillTop: string;
        fillBottom: string;
      }) => {
        const span = opts.flip ? opts.bottom - opts.baseline : opts.baseline - opts.top;
        if (span <= 2) return;
        const pts: [number, number][] = [];
        for (let x = 0; x <= w; x += 2) {
          const db = opts.getDb(fOf(x));
          const norm = clamp((db - DB_MIN) / (DB_MAX - DB_MIN), 0, 1);
          const y = opts.baseline + (opts.flip ? 1 : -1) * norm * span;
          pts.push([x, y]);
        }
        if (pts.length === 0) return;
        ctx.beginPath();
        ctx.moveTo(0, opts.baseline);
        for (const [x, y] of pts) ctx.lineTo(x, y);
        ctx.lineTo(w, opts.baseline);
        ctx.closePath();
        const g = ctx.createLinearGradient(
          0,
          opts.flip ? opts.baseline : opts.top,
          0,
          opts.flip ? opts.bottom : opts.baseline
        );
        g.addColorStop(0, opts.fillTop);
        g.addColorStop(1, opts.fillBottom);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.strokeStyle = opts.stroke;
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.stroke();
      };

      if (V === 'lr') {
        const mid = (plotTop + plotBottom) / 2;
        ctx.strokeStyle = 'rgba(148,163,184,0.22)';
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.lineTo(w, mid);
        ctx.stroke();
        drawCurve({
          top: plotTop,
          bottom: plotBottom,
          baseline: mid,
          flip: false,
          getDb: (f) => readDb(arrL, f),
          stroke: '#38bdf8',
          fillTop: 'rgba(56,189,248,0.34)',
          fillBottom: 'rgba(56,189,248,0.02)',
        });
        drawCurve({
          top: plotTop,
          bottom: plotBottom,
          baseline: mid,
          flip: true,
          getDb: (f) => readDb(arrR, f),
          stroke: '#f472b6',
          fillTop: 'rgba(244,114,182,0.34)',
          fillBottom: 'rgba(244,114,182,0.02)',
        });
        ctx.fillStyle = 'rgba(56,189,248,0.85)';
        ctx.font = '10px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText('L', 6, plotTop + 11);
        ctx.fillStyle = 'rgba(244,114,182,0.85)';
        ctx.fillText('R', 6, plotBottom - 6);
      } else if (V === 'ms') {
        const mid = (plotTop + plotBottom) / 2;
        ctx.strokeStyle = 'rgba(148,163,184,0.22)';
        ctx.beginPath();
        ctx.moveTo(0, mid);
        ctx.lineTo(w, mid);
        ctx.stroke();
        drawCurve({
          top: plotTop,
          bottom: plotBottom,
          baseline: mid,
          flip: false,
          getDb: (f) => readDb(arrM, f),
          stroke: '#a78bfa',
          fillTop: 'rgba(167,139,250,0.34)',
          fillBottom: 'rgba(167,139,250,0.02)',
        });
        drawCurve({
          top: plotTop,
          bottom: plotBottom,
          baseline: mid,
          flip: true,
          getDb: (f) => readDb(arrS, f),
          stroke: '#34d399',
          fillTop: 'rgba(52,211,153,0.34)',
          fillBottom: 'rgba(52,211,153,0.02)',
        });
        ctx.font = '10px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(167,139,250,0.9)';
        ctx.fillText('M', 6, plotTop + 11);
        ctx.fillStyle = 'rgba(52,211,153,0.9)';
        ctx.fillText('S', 6, plotBottom - 6);
      } else {
        drawCurve({
          top: plotTop,
          bottom: plotBottom,
          baseline: plotBottom,
          flip: false,
          getDb: hasSignal ? powerLR : () => DB_MIN,
          stroke: '#dbeafe',
          fillTop: 'rgba(96,165,250,0.34)',
          fillBottom: 'rgba(96,165,250,0.02)',
        });
      }

      if (!hasSignal) {
        ctx.fillStyle = 'rgba(148,163,184,0.5)';
        ctx.font = '12px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Load the demo loop or an audio file, then press play', w / 2, (plotTop + plotBottom) / 2);
      }

      // ---- AI suggestion ghost overlay ----
      const showGhost = !!SUG && (V === 'overlay' || MODE === 'ai');
      if (showGhost && SUG) {
        // suggested crossovers
        ctx.setLineDash([5, 5]);
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 4; i++) {
          const x = xOf(SUG.freqs[i]);
          ctx.strokeStyle = 'rgba(255,255,255,0.55)';
          ctx.beginPath();
          ctx.moveTo(x, plotTop);
          ctx.lineTo(x, plotBottom);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        // suggested width ghost bars (top strip)
        const sEdges = edgeFreqs(SUG.freqs);
        for (let i = 0; i < 5; i++) {
          const x0 = xOf(sEdges[i]);
          const x1 = xOf(sEdges[i + 1]);
          const bw = Math.max(2, (x1 - x0) * (SUG.widths[i] / 200));
          ctx.strokeStyle = 'rgba(255,255,255,0.6)';
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(x0 + 2, 2.5, Math.max(2, bw - 4), 5);
          ctx.setLineDash([]);
          ctx.fillStyle = 'rgba(255,255,255,0.28)';
          ctx.fillRect(x0 + 2, 2.5, Math.max(2, bw - 4), 5);
        }
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.font = '9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.fillText('AI GHOST', 6, 12);
      }

      // ---- band width bars (current) + labels ----
      for (let i = 0; i < 5; i++) {
        const b = P.bands[i];
        if (!b.enabled) continue;
        const x0 = xs[i];
        const x1 = xs[i + 1];
        const bw = Math.max(2, (x1 - x0) * (b.width / 200));
        ctx.fillStyle = hexToRgba(BANDS[i].color, 0.6);
        ctx.fillRect(x0 + 2, plotTop - 8, Math.max(2, bw - 4), 3);
      }

      // ---- crossover dividers & handles ----
      const activeMask = [
        P.bands[0].enabled,
        P.bands[1].enabled,
        P.bands[2].enabled,
        P.bands[3].enabled && P.bands[4].enabled,
      ];
      for (let i = 0; i < 4; i++) {
        const x = xOf(P.freqs[i]);
        const active = activeMask[i] && P.bands[i].enabled && P.bands[i + 1]?.enabled !== undefined;
        // boundary i is the edge between band i and i+1; when band i is disabled the
        // boundary is removed (merged into the lower neighbour).
        const merged = !P.bands[i].enabled;
        const col = BANDS[i + 1].color;
        ctx.strokeStyle = merged ? 'rgba(148,163,184,0.25)' : hexToRgba(col, 0.85);
        ctx.lineWidth = merged ? 1 : 1.5;
        ctx.setLineDash(merged ? [4, 4] : []);
        ctx.beginPath();
        ctx.moveTo(x, plotTop);
        ctx.lineTo(x, plotBottom);
        ctx.stroke();
        ctx.setLineDash([]);
        // handle
        const hy = 20;
        ctx.beginPath();
        ctx.arc(x, hy, 7, 0, Math.PI * 2);
        ctx.fillStyle = merged ? '#334155' : col;
        ctx.fill();
        ctx.strokeStyle = '#0b0f18';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = merged ? 'rgba(148,163,184,0.5)' : 'rgba(255,255,255,0.85)';
        ctx.font = '9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${formatFreq(P.freqs[i])}`, x, 37);
        void active;
      }

      // ---- per-band correlation strip ----
      const sy = plotBottom;
      ctx.fillStyle = 'rgba(255,255,255,0.025)';
      ctx.fillRect(0, sy, w, stripH);
      ctx.strokeStyle = 'rgba(148,163,184,0.12)';
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.lineTo(w, sy);
      ctx.stroke();
      for (let i = 0; i < 5; i++) {
        const x0 = xs[i];
        const x1 = xs[i + 1];
        const bw = x1 - x0;
        if (bw < 8) continue;
        const enabled = P.bands[i].enabled;
        ctx.font = '9px ui-monospace, monospace';
        ctx.textAlign = 'center';
        if (!enabled) {
          ctx.fillStyle = 'rgba(148,163,184,0.4)';
          ctx.fillText('deleted', (x0 + x1) / 2, sy + 15);
          continue;
        }
        const c = clamp(CORR[i] ?? 0, -1, 1);
        const cx = (x0 + x1) / 2;
        const half = Math.max(4, bw / 2 - 6);
        const ty = sy + 17;
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        ctx.fillRect(x0 + 4, ty, bw - 8, 4);
        ctx.fillStyle = 'rgba(148,163,184,0.5)';
        ctx.fillRect(cx - 0.5, ty - 1, 1, 6);
        const color = c > 0.5 ? '#4ade80' : c >= 0 ? '#fbbf24' : '#f87171';
        ctx.fillStyle = color;
        ctx.fillRect(c >= 0 ? cx : cx + c * half, ty, Math.abs(c) * half, 4);
        ctx.fillStyle = color;
        ctx.fillText(`${c >= 0 ? '+' : ''}${c.toFixed(2)}`, cx, sy + 12);
      }
    };

    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  // ---- pointer interactions ----
  const hitDivider = (clientX: number, clientY: number): number => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return -1;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (y > rect.height - 8) return -1;
    const { w } = sizeRef.current;
    const P = latest.current.params;
    const logRange = Math.log(FMAX / FMIN);
    let best = -1;
    let bestD = 15;
    for (let i = 0; i < 4; i++) {
      const xi = (Math.log(P.freqs[i] / FMIN) / logRange) * w;
      const d = Math.abs(x - xi);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };

  const freqFromClientX = (clientX: number): number => {
    const canvas = canvasRef.current;
    if (!canvas) return 1000;
    const rect = canvas.getBoundingClientRect();
    const x = clamp(clientX - rect.left, 0, rect.width);
    return FMIN * Math.pow(FMAX / FMIN, x / rect.width);
  };

  const dragBoundary = useRef<number | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const hit = hitDivider(e.clientX, e.clientY);
    if (hit >= 0) {
      dragBoundary.current = hit;
      e.currentTarget.setPointerCapture(e.pointerId);
      latest.current.onFreq(hit, freqFromClientX(e.clientX));
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragBoundary.current !== null) {
      latest.current.onFreq(dragBoundary.current, freqFromClientX(e.clientX));
      return;
    }
    const hit = hitDivider(e.clientX, e.clientY);
    e.currentTarget.style.cursor = hit >= 0 ? 'ew-resize' : 'crosshair';
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragBoundary.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* no capture */
    }
  };
  const onDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (hitDivider(e.clientX, e.clientY) >= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { w } = sizeRef.current;
    const P = latest.current.params;
    const logRange = Math.log(FMAX / FMIN);
    const xs = edgeFreqs(P.freqs).map((f) => (Math.log(f / FMIN) / logRange) * w);
    for (let i = 0; i < 5; i++) {
      if (x >= xs[i] && x < xs[i + 1]) {
        latest.current.onToggleBand(i);
        break;
      }
    }
  };

  const views: { v: SpectrumViewMode; label: string; title: string }[] = [
    { v: 'normal', label: 'Normal', title: 'One combined spectrum' },
    { v: 'lr', label: 'Split L/R', title: 'Left (top) / Right (bottom)' },
    { v: 'ms', label: 'Split M/S', title: 'Mid (top) / Side (bottom)' },
    { v: 'overlay', label: 'Overlay', title: 'AI suggestion overlay' },
  ];

  return (
    <>
      <div className="spectrum-head">
        <div className="spectrum-title">
          <b>Spectrum</b>
          <span>drag the handles to move crossovers · double-click a band to delete / restore it</span>
        </div>
        <div className="spectrum-tabs" role="tablist" aria-label="Spectrum view">
          {views.map((v) => (
            <button
              key={v.v}
              type="button"
              role="tab"
              aria-selected={view === v.v}
              title={v.title}
              className={view === v.v ? 'on' : ''}
              onClick={() => onViewChange(v.v)}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="spectrum-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="spectrum-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onDoubleClick}
        />
      </div>
    </>
  );
}
