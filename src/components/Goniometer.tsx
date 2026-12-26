'use client';
import { useEffect, useRef } from 'react';
import type { AuraEngine } from '@/lib/engine';

export default function Goniometer({ engine, corr }: { engine: AuraEngine | null; corr: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const corrRef = useRef(corr);
  corrRef.current = corr;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;
    let w = 200;
    let h = 200;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = wrap.clientWidth;
      h = wrap.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    let bufL = new Float32Array(2048);
    let bufR = new Float32Array(2048);
    let hasData = false;
    let frame = 0;

    const loop = () => {
      raf = requestAnimationFrame(loop);
      frame++;
      const tap = engine && engine.post;
      if (tap) {
        if (bufL.length !== tap.L.fftSize) {
          bufL = new Float32Array(tap.L.fftSize);
          bufR = new Float32Array(tap.R.fftSize);
        }
        tap.L.getFloatTimeDomainData(bufL);
        tap.R.getFloatTimeDomainData(bufR);
        hasData = true;
      }
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.44;

      // fade background
      ctx.fillStyle = 'rgba(9, 12, 19, 0.32)';
      ctx.fillRect(0, 0, w, h);

      // crosshair + circle
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - R, cy);
      ctx.lineTo(cx + R, cy);
      ctx.moveTo(cx, cy - R);
      ctx.lineTo(cx, cy + R);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.stroke();

      // L / R axis labels
      ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('L', cx - R * 0.42, cy - R * 0.82);
      ctx.fillText('R', cx + R * 0.42, cy - R * 0.82);

      if (hasData) {
        const scale = R * 0.72;
        const c = corrRef.current;
        const color = c < 0 ? '#f87171' : c < 0.5 ? '#fbbf24' : '#38bdf8';
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.75;
        const step = bufL.length > 1024 ? 2 : 1;
        for (let i = 0; i < bufL.length; i += step) {
          const l = bufL[i];
          const r = bufR[i];
          const x = cx + (r - l) * 0.7071 * scale;
          const y = cy - (l + r) * 0.7071 * scale;
          if (x < 0 || x > w || y < 0 || y > h) continue;
          ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
        }
        ctx.globalAlpha = 1;
      } else if (frame % 30 === 0) {
        ctx.fillStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.textAlign = 'center';
        ctx.font = '11px system-ui, sans-serif';
        ctx.fillText('No signal', cx, cy + 4);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [engine]);

  return (
    <div className="goniometer">
      <div className="goniometer-head">
        <span>Goniometer</span>
        <span className={`corr-badge ${corr < 0 ? 'bad' : corr < 0.5 ? 'mid' : 'ok'}`}>
          {corr >= 0 ? '+' : ''}
          {corr.toFixed(2)}
        </span>
      </div>
      <div className="goniometer-canvas-wrap" ref={wrapRef}>
        <canvas ref={canvasRef} />
      </div>
    </div>
  );
}
