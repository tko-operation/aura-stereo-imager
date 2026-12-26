'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TOUR_STEPS } from './tourSteps';
import TourVisual from './TourVisual';

export default function TourApp() {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const progressRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef(0);

  const current = TOUR_STEPS[step];
  const total = TOUR_STEPS.length;

  const go = useCallback((next: number) => {
    elapsedRef.current = 0;
    setStep(((next % total) + total) % total);
  }, [total]);

  // initial deep link (?step=<id or index>) and URL sync
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('step');
      if (q) {
        const byId = TOUR_STEPS.findIndex((s) => s.id === q);
        const byIdx = Number(q);
        if (byId >= 0) setStep(byId);
        else if (Number.isInteger(byIdx) && byIdx >= 0 && byIdx < TOUR_STEPS.length) setStep(byIdx);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('step', current.id);
      window.history.replaceState(null, '', url.toString());
    } catch {
      /* ignore */
    }
  }, [current.id]);

  // autoplay timer + progress bar
  useEffect(() => {
    const bar = progressRef.current;
    if (!playing) {
      if (bar) bar.style.transform = `scaleX(${Math.min(1, elapsedRef.current / current.duration)})`;
      return;
    }
    let raf = 0;
    const t0 = performance.now() - elapsedRef.current;
    let advanced = false;
    const tick = (now: number) => {
      const el = now - t0;
      elapsedRef.current = el;
      const frac = Math.min(1, el / current.duration);
      if (bar) bar.style.transform = `scaleX(${frac})`;
      if (frac >= 1 && !advanced) {
        advanced = true;
        elapsedRef.current = 0;
        setStep((s) => (s + 1) % total);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, step, current.duration, total]);

  // keyboard controls
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        go(step + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        go(step - 1);
      } else if (e.key === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, step]);

  return (
    <div className="tour-root">
      <header className="tour-top">
        <a className="tour-brand" href="/" title="Back to the AURA app">
          <span className="tour-logo">AURA</span>
          <span className="tour-sub">5-Band AI Stereo Imager Pro</span>
        </a>
        <div className="tour-top-right">
          <span className="tour-pill">Guided tour · {Math.round(TOUR_STEPS.reduce((n, s) => n + s.duration, 0) / 1000)} s</span>
          <a className="tour-link" href="/">
            Open the live app ↗
          </a>
        </div>
      </header>

      <main className="tour-main">
        <section className="tour-copy" key={current.id} aria-live="polite">
          <div className="tour-kicker">{current.kicker}</div>
          <h1>{current.title}</h1>
          <p>{current.body}</p>
          <ul>
            {current.bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          {step === total - 1 && (
            <a className="tour-cta" href="/">
              Try it with the demo loop →
            </a>
          )}
        </section>

        <section className="tour-stage" aria-label="Animated explainer">
          <TourVisual scene={current.scene} />
          <div className="tour-dots" role="tablist" aria-label="Tour chapters">
            {TOUR_STEPS.map((s, i) => (
              <button
                key={s.id}
                type="button"
                role="tab"
                aria-selected={i === step}
                aria-label={`${i + 1}. ${s.title}`}
                title={`${i + 1}. ${s.title}`}
                className={i === step ? 'on' : ''}
                onClick={() => go(i)}
              >
                <span>{String(i + 1).padStart(2, '0')}</span>
              </button>
            ))}
          </div>
        </section>
      </main>

      <footer className="tour-controls">
        <button type="button" className="tour-btn" onClick={() => go(step - 1)} title="Previous chapter (←)">
          ← Prev
        </button>
        <button
          type="button"
          className="tour-btn primary"
          onClick={() => setPlaying((p) => !p)}
          title="Play / pause autoplay (Space)"
          aria-pressed={playing}
        >
          {playing ? '❚❚ Pause tour' : '▶ Play tour'}
        </button>
        <button type="button" className="tour-btn" onClick={() => go(step + 1)} title="Next chapter (→)">
          Next →
        </button>
        <div className="tour-progress" aria-hidden="true">
          <div ref={progressRef} />
        </div>
        <span className="tour-count">
          {String(step + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
        </span>
      </footer>

      <p className="tour-foot">
        This page is the shareable walkthrough of the web edition. Every claim here is implemented in the live app — open it and press
        <b> Demo loop</b>, then <b>✦ AI Analyze</b>. Chapter links: add <code>?step=bands</code>, <code>?step=ai</code>,{' '}
        <code>?step=roadmap</code>… to the URL.
      </p>
    </div>
  );
}
