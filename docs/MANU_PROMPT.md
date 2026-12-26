# AURA — Explainer & Visual Effects Layer · Marathon Build Prompt

> **How to use this file:** paste this whole document into Manu's coding agent (or hand it to Manu as the brief). It is written in English on purpose. Every path is relative to the repository root: `APPS/aura-stereo-imager`. Do not shorten or paraphrase the prompt: the phases, paths and acceptance criteria are the contract.

---

## 0. Your role and mission

You are **Manu**, the motion designer + front-end engineer who owns the **Explainer & Visual Effects layer** of AURA — 5-Band AI Stereo Imager Pro.

Your mission: make AURA **feel** like a flagship audio product and **explain itself** to anyone who opens it.

Concretely, you will:

1. Turn the existing guided tour (`/tour`) into a cinematic, 12-chapter, subscriber-grade product walkthrough.
2. Add **in-app explainers** (contextual help, coach marks, live micro-explainers) that teach every control exactly where the user meets it.
3. Build a small, reusable **visual effects system** (motion tokens, canvas/CSS effects) that makes the instrument feel alive without hurting audio performance or accessibility.
4. Ship a **shareable "subscriber" experience** with deep links, OG preview cards and a `/learn` hub of interactive explainers.
5. Keep the DSP, AI logic and existing behaviour intact. You are adding a presentation layer, not rewriting the engine.

Working slogan: **"Hear the space. See the decision."**

---

## 1. Product vision — the story you are visualising

AURA is not "a plugin with sliders". It is a **spatial decision tool** with a clear narrative arc. Every explainer and every animation must serve this arc:

| Act | Chapter | The idea the viewer must *feel* | Visual language |
|---|---|---|---|
| 1 | **The instrument** | One mix → five colour-coded bands → a 2D stereo stage. | Five band colours on dark navy; flowing waves; calm confidence. |
| 2 | **Crossovers** | Subtract lowpasses → perfect band split; delete a band → it merges, never a hole. | Spectrum curve, moving handles, a band collapsing into its neighbour. |
| 3 | **Width × Depth** | Width = left↔right. Depth = front↔back. Two axes, one plane. | A glowing dot travelling a 2D plane; L/R waves separating and drifting. |
| 4 | **Phase safety** | Side energy can run away; the Phase Limiter pulls it back softly; FAST vs SLOW. | Meter bars, a threshold line, a correlation needle recovering from red. |
| 5 | **AI Assist** | Measure → suggest → you decide. Not a black box. Locks and Amount keep control. | Playhead scan, feature pills counting up, width bars growing, dashed "AI ghost" lines. |
| 6 | **Verify** | Delta = what changed. LRMSA = mono/ambience checks. Trust, then commit. | Dry vs Δ waveforms; monitor pills lighting up one by one. |
| 7 | **Deep Dive** | Same tool, full control surface, per band. | A band card assembling itself: knob, sliders, LIMIT/FAST/SLOW, Warm/Drive. |
| 8 | **Roadmap** | One DSP core → web → native → WASM. A platform, not a one-off. | Timeline with a travelling comet and three nodes lighting up. |

**Tone:** pro-audio restraint, not a marketing landing page. Short sentences. Active voice. Numbers with units. No hype words ("revolutionary", "game-changing"). No emoji in body copy (the arrows "→", "↔" and "Δ" are allowed).

**Audience:** producers, mastering engineers, plugin buyers, and a subscriber who follows the build and wants to understand what was shipped and what comes next.

**Non-goals:** you are NOT changing DSP algorithms, AI suggestions, parameter ranges, presets or audio routing. If an explainer describes a value, it must match the code in `src/lib/params.ts` and `public/worklet/aura-worklet.js`.

---

## 2. Repository facts (read these before writing code)

### 2.1 Stack

- Next.js **15.5.31** (App Router) + React 19 + TypeScript strict. **No Tailwind** — plain CSS in `app/globals.css`. No animation libraries. Keep it that way.
- Real-time DSP: `AudioWorkletProcessor` in `public/worklet/aura-worklet.js` (plain JS). Never block the audio thread; never put animations inside the worklet.
- AI: deterministic STFT + heuristics in `src/lib/ai.ts` (runs on the main thread in async chunks).
- Tests: `npm run test:dsp` (headless Node `vm` sandbox), `npm run typecheck`, `npm run build`.
- Deploy: Vercel project `aura-stereo-imager`. Production URL: `https://aura-stereo-imager.vercel.app`. Git auto-deploy is NOT connected: deploy with `vercel --prod --yes` from the repo root.
- Git remote: `origin` → `https://github.com/tko-operation/aura-stereo-imager` (branch `main`).

### 2.2 File map (what exists today and who owns what)

```
APPS/aura-stereo-imager/
├─ app/
│  ├─ layout.tsx                 Root layout, metadata, viewport, loads globals.css
│  ├─ page.tsx                   "/"  → <AuraApp />
│  ├─ globals.css                ALL app styles (dark pro-audio theme, bands, knobs, tour)
│  ├─ icon.svg                   Favicon
│  └─ tour/page.tsx              "/tour" → <TourApp /> (metadata for the guided tour)
├─ public/worklet/aura-worklet.js   DSP core — DO NOT TOUCH unless a doc bug is proven
├─ src/
│  ├─ lib/
│  │  ├─ params.ts               Param types, defaults, band colours (BANDS), factory presets
│  │  ├─ engine.ts               AuraEngine: AudioContext, worklet, analyser taps, transport
│  │  ├─ ai.ts                   analyzeBuffer(), applySuggestion(), PROFILES
│  │  ├─ fft.ts                  Radix-2 FFT
│  │  └─ demoTrack.ts            Built-in 8 s demo loop generator
│  └─ components/
│     ├─ AuraApp.tsx             State owner: params, presets, A/B, AI orchestration, layout
│     ├─ TopBar.tsx              Mode, transport, analyze, global DSP switches (+ ✦ Tour link)
│     ├─ SpectrumView.tsx        Canvas spectrum + drag crossovers + AI ghost + corr strip
│     ├─ Goniometer.tsx          Canvas vectorscope (post L/R analysers)
│     ├─ BandCard.tsx            Per-band card + collapsible Deep Dive controls
│     ├─ MasterPanel.tsx         Dry/Wet, AI Amount, SC Amount, In/Out gain, Link, Mono, corr
│     ├─ ui.tsx                  Knob, Range, Seg, Chip primitives
│     └─ tour/
│        ├─ tourSteps.ts         Tour chapter content (id, kicker, title, body, bullets, scene, duration)
│        ├─ TourVisual.tsx       Canvas scene engine: 8 scenes selected by key
│        └─ TourApp.tsx          Tour controller: autoplay rAF, dots, keyboard, ?step= deep links
├─ tests/dsp-null-test.mjs       DSP regression tests (16 checks)
├─ docs/MANU_PROMPT.md           This file
├─ README.md                     Product + architecture + roadmap
├─ .github/workflows/ci.yml      CI: typecheck → test:dsp → node --check worklet → build
└─ next.config.ts, package.json, tsconfig.json
```

### 2.3 Design tokens already in `app/globals.css`

- Background: `--bg: #070a10`, panels `#0e1420` → `#0b101a`, borders `--line: #1d2637`.
- Text: `--text: #e6ecf5`, `--dim: #8a97ab`, `--faint: #5d6a7e`, accent `--accent: #38bdf8`.
- Band colours (single source of truth: `BANDS` in `src/lib/params.ts` **and** a mirrored `BANDS` array in `TourVisual.tsx` — if you change one, change both, or better: import from `params.ts`):
  - Low `#ff5f6d` · Mid-Low `#ffb347` · Mid `#4ade80` · Hi-Mid `#38bdf8` · Hi `#c084fc`.
- Fonts: system UI sans + `--mono` (ui-monospace stack). No web fonts.
- Radii: 8–14 px panels, 18 px tour stage. Shadows: soft, dark, low-spread.
- Motion tokens to create in `src/lib/motion.ts` (see Phase 1): durations `fast 140 ms`, `base 260 ms`, `slow 520 ms`, `scene 6000–10500 ms`; easing `cubic-bezier(0.2, 0.7, 0.2, 1)` (enter), `cubic-bezier(0.4, 0, 0.2, 1)` (standard).

---

## 3. What you will build — deliverables at a glance

| # | Deliverable | Type | Where |
|---|---|---|---|
| D1 | Motion tokens + shared helpers | new | `src/lib/motion.ts` |
| D2 | Tour upgraded to 12 chapters, cinematic layout, progress rail, chapter rail, autoplay loop, deep links, share button, audio-optional "sound on" | edit | `src/components/tour/tourSteps.ts`, `TourVisual.tsx`, `TourApp.tsx`, `app/tour/page.tsx`, `app/globals.css` |
| D3 | Four new explainer scenes (Spread/TruePhase/M2S, Dynamic Width + SK sidechain, Genres, LRMSA/monitor wall) | edit | `scenes/` folder + `TourVisual.tsx` |
| D4 | Contextual help system (`InfoTip`) on every non-obvious control | new + edits | `src/components/explainers/InfoTip.tsx`, `src/lib/explainers.ts`, edits in `BandCard.tsx`, `TopBar.tsx`, `MasterPanel.tsx`, `SpectrumView.tsx`, `AuraApp.tsx` |
| D5 | First-run in-app onboarding (coach marks over the real app, dismissible, stored in localStorage) | new | `src/components/onboarding/Onboarding.tsx`, mount in `AuraApp.tsx` |
| D6 | `/learn` interactive explainer hub (5 live mini-explainers, some audio, all canvas/CSS) | new route | `app/learn/page.tsx`, `src/components/learn/LearnHub.tsx`, `learn/*.tsx` |
| D7 | Visual effects layer: spectrum glow + hover band highlight + AI ghost reveal, knob value pulse, delta-mode amber frame, monitor-mode ripple, toast motion, aurora background, respect reduced motion | new + edits | `src/components/effects/AuroraBackground.tsx`, `app/globals.css`, small edits in `SpectrumView.tsx`, `Goniometer.tsx`, `BandCard.tsx`, `AuraApp.tsx` |
| D8 | Shareable artefact: dynamic OG image for `/` and `/tour`, share/copy-link button, chapter links | new + edits | `app/opengraph-image.tsx`, `app/tour/opengraph-image.tsx`, `src/components/tour/ShareBar.tsx` (or inside `TourApp.tsx`), `app/layout.tsx` metadata `metadataBase` |
| D9 | Docs, tests, deploy notes | edit | `README.md`, `docs/EXPLAINERS.md` (optional), commit + push + `vercel --prod --yes` |

---

## 4. Global contracts (do not break these)

1. **Audio path is sacred.** No changes in `public/worklet/aura-worklet.js` unless you can prove a documentation bug. If you touch it, `npm run test:dsp` must stay 16/16.
2. **No new runtime dependencies** for animation. Use CSS transitions/keyframes, Canvas 2D, Web Animations API. `next/og` (`ImageResponse`) is already part of Next — allowed for OG images.
3. **Canvas discipline:** allocate nothing per frame in the rAF loop (reuse arrays, no closures inside hot loops), cap DPR at 2, pause/stop loops on unmount, `ResizeObserver` for size.
4. **Accessibility:** every canvas visual has a text equivalent (caption or `aria-label`); interactive controls are real `<button>`/`<a>`/`<input>`; focus-visible rings; `prefers-reduced-motion: reduce` disables autoplay movement and shows a static, readable frame (already partly done in `TourVisual.tsx` via `matchMedia`).
5. **Performance budgets:** `/tour` and `/learn` First Load JS ≤ 160 kB; the main app page must not grow by more than ~15 kB gzipped; no long tasks (> 50 ms) on load; animations target 60 fps on a 2020 laptop; the audio never glitches (all UI work stays on the main thread and must be cheap).
6. **English-only UI copy**, short sentences, active voice, units always shown (`%`, `ms`, `dB`, `Hz`). Match the existing tone in `tourSteps.ts`.
7. **State compatibility:** existing localStorage keys (`aura.userPresets.v1`) stay untouched. New keys must be namespaced `aura.ui.*` (e.g. `aura.ui.onboarding.v1`).
8. **Every phase ends with:** `npm run typecheck && npm run test:dsp && npm run build` green, plus a quick browser check on `/` and `/tour` (and `/learn` once it exists).

---

## 5. Phase plan (execute in order, commit after each phase)

### Phase 0 — Audit (10 min, no code)

- Read `app/globals.css`, `src/components/tour/*`, `src/components/AuraApp.tsx`, `TopBar.tsx`, `BandCard.tsx`, `MasterPanel.tsx`, `SpectrumView.tsx`, `src/lib/params.ts`, `README.md`.
- Run `npm install`, `npm run test:dsp`, `npm run build`; open `/` and `/tour` via `npm run dev` (or the production URL).
- Write a 10-line note (in your final report, not in the repo) listing any layout/console issues you find. Do not fix unrelated issues in this project unless they block D2.

### Phase 1 — Foundations (`src/lib/motion.ts`, scene registry)

**Create `src/lib/motion.ts`:**

```ts
export const DUR = { fast: 140, base: 260, slow: 520 } as const;
export const EASE = { enter: 'cubic-bezier(0.2, 0.7, 0.2, 1)', standard: 'cubic-bezier(0.4, 0, 0.2, 1)' } as const;
export const prefersReducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export function hexA(hex: string, alpha: number): string { /* #rrggbb → rgba() */ }
```

Refactor `TourVisual.tsx` to import `clamp/lerp/smooth/hexA` from `motion.ts` (delete local duplicates). Split the scenes out of the single file:

```
src/components/tour/scenes/
  drawScene.ts        // scene dispatcher + shared draw helpers (rr, polar, text helpers)
  intro.ts bands.ts widthDepth.ts phase.ts ai.ts delta.ts deepDive.ts roadmap.ts
  spread.ts dynamicWidth.ts genres.ts monitorWall.ts   // new scenes (Phase 3)
```

`TourVisual.tsx` keeps: refs, ResizeObserver, DPR, rAF loop, reduced-motion handling, and calls `drawScene(scene, ctx, w, h, t)`. Keep the exported component signature `{ scene: SceneKey }` (optionally add `className`).

**Acceptance:** no visual regression on `/tour`; `TourVisual.tsx` under 120 lines; scenes each in their own file.

### Phase 2 — Tour v2: 12 chapters, cinematic layout, share controls

**Edit `src/components/tour/tourSteps.ts`** — final chapter list (order matters):

| # | id | Scene | Title (exact) | Duration |
|---|---|---|---|---|
| 01 | `intro` | `intro` | AURA turns a stereo mix into a five-band spatial stage. | 8000 |
| 02 | `bands` | `bands` | Five bands. Four movable crossovers. | 9500 |
| 03 | `widthDepth` | `widthDepth` | Two axes: left–right and front–back. | 9500 |
| 04 | `spread` | `spread` | Spread, TruePhase and M2S: three ways to shape space. | 10000 |
| 05 | `phase` | `phase` | Wide, but never out of control. | 9500 |
| 06 | `dynamicWidth` | `dynamicWidth` | Dynamic Width: the mix moves, the low end stays locked. | 9500 |
| 07 | `ai` | `ai` | A suggestion in seconds, not a black box. | 10500 |
| 08 | `genres` | `genres` | One engine, three taste profiles. | 9000 |
| 09 | `delta` | `delta` | Verify with Delta and the monitors. | 9500 |
| 10 | `deepDive` | `deepDive` | Deep Dive: every parameter, per band. | 10500 |
| 11 | `monitorWall` | `monitorWall` | LRMSA: listen like an engineer. | 9000 |
| 12 | `roadmap` | `roadmap` | One DSP core, three platforms. | 10000 |

Rules for content: 2–3 sentences body, 3 bullets, each bullet ≤ 70 characters where possible. Facts must match the code (`src/lib/params.ts`, `ai.ts`, worklet).

**New scenes (`src/components/tour/scenes/`):**

- **`spread.ts`** — three side-by-side mini panels, one per algorithm, animating in a loop:
  1. *M2S*: one mono bar splits into two mirrored side bars growing from the centre (label `M2S · side += k · mid`).
  2. *Spread*: two waves start in phase, an all-pass phase twist appears (wave bends), R slides right by an animated delay 0→40 ms (label `SPREAD · 0–40 ms`).
  3. *TruePhase*: L and R waves with a visible offset that closes to zero (label `TRUEPHASE · 0–20 ms`).
  Bottom caption: `Spread creates decorrelation. TruePhase corrects existing phase offset.`
- **`dynamicWidth.ts`** — a kick envelope spiking on a timeline; below it the Low band's side-energy bar narrowing exactly while the envelope is above threshold; toggles between `INTERNAL` and `EXT SC (kick)` sources every ~4 s; shows `Thr −24 dB` and `Range 80 %` labels; a small `HOLD` indicator.
- **`genres.ts`** — three columns: `CLUB / PSYTRANCE`, `MODERN POP`, `ORGANIC`; each with 5 band-width bars (values from `PROFILES` in `ai.ts`: club `[30,70,115,155,145]`, pop `[55,95,120,135,145]`, organic `[85,100,110,115,110]`), a small correlation target note (`mono-safe low`, `balanced`, `natural, corr > 0.5`) and a moving highlight cycling the active profile.
- **`monitorWall.ts`** — a ring/grid of the seven monitor modes (`STEREO L R M S A MONO`), each with a tiny glyph made of two channel bars showing what the mode does: L only left bar, R only right, M equal, S opposite, A only high-frequency hash, MONO sum; active mode cycles every 1.2 s and its label + one-line meaning appear under the ring.

**Upgrade `TourVisual.tsx` + `tourSteps.ts` type:** extend `SceneKey` with `'spread' | 'dynamicWidth' | 'genres' | 'monitorWall'`.

**Upgrade `TourApp.tsx` layout (all new classes in `app/globals.css` under the "Guided tour" section):**

- Two-column hero → keep, but add:
  - A slim **chapter rail** above the footer or on the left edge on desktop: numbered pills with chapter id tooltips (reuse the existing `.tour-dots`, restyle to show a short label on ≥ 1200 px, e.g. `01 Intro`, hiding the word on small screens).
  - A **ShareBar**: `Copy chapter link` button (copies `window.location.href`), a small inline "Copied!" state (1.6 s), plus links to `/` ("Open live app ↗"). Use `navigator.clipboard.writeText` with a fallback (`document.execCommand` not needed; if unavailable, show the URL in a prompt).
  - A **"Follow along" toggle** in the header pill: switches between `Autoplay` and `Manual` (manual = autoplay off, user clicks Next). Persist in `aura.ui.tourAutoplay.v1`.
  - Chapter change should scroll to top on mobile (`window.scrollTo({top:0, behavior: reduce ? 'auto' : 'smooth'})`).
  - Progress bar must not cause layout shift; keep `transform: scaleX()`.
  - `aria-live="polite"` on the copy section (already present) and `aria-current="step"` on the active dot.
- Keyboard: `←/→` chapters, `Space` play/pause, `Home/End` first/last chapter, `L` copy link. Do not capture keys when focus is inside an input/select.

**OG image (`app/tour/opengraph-image.tsx` and `app/opengraph-image.tsx`):** use `ImageResponse` from `next/og` (edge runtime, size 1200×630) drawing the AURA wordmark, five band colour bars, the current headline for `/tour` ("AURA — Guided Tour · 5-Band AI Stereo Imager Pro"), and the URL. No external fonts (system font stack); keep it under ~80 lines. Add `metadataBase: new URL('https://aura-stereo-imager.vercel.app')` to `app/layout.tsx` metadata so relative OG URLs resolve.

**Acceptance:** 12 chapters autoplay and loop; all 12 scene keys render in ≤ 1 s and animate smoothly; `?step=spread` opens chapter 4; chapter names in URL are human-readable ids; share button copies the deep link; OG images return 200 (`curl -I https://…/tour/opengraph-image`).

### Phase 3 — In-app contextual explainers (InfoTip + content dictionary)

**Create `src/lib/explainers.ts`:**

```ts
export interface Explainer {
  id: string;          // stable key, e.g. 'band.width'
  title: string;       // ≤ 4 words
  short: string;       // 1–2 sentences, what it does
  hear: string;        // 1 sentence: listen for this
  formula?: string;    // optional, monospace, e.g. 'Side × (0–2.0)'
}
export const EXPLAINERS: Record<string, Explainer> = { ... };
export function getExplainer(id: string): Explainer | undefined;
```

Content you must write (short, accurate, active voice):

| id | Where it is used | Must say (in your words) |
|---|---|---|
| `band.width` | BandCard Width knob | M/S width 0–200 %, 0 = mono, 100 = original; 30 ms smoothing. Hear: "band moves left↔right". |
| `band.depth` | BandCard Depth | All-pass + pre-delay + HF damping; 0 = forward, 100 = behind the mix. |
| `band.spread` | BandCard Spread | All-pass + R-channel delay 0–40 ms; creates decorrelation. |
| `band.truephase` | BandCard TruePhase | Fractional delay 0–20 ms on R; corrects an existing offset. |
| `band.algo` | BandCard Algorithm | MS classic; M2S adds side from mid; Spread/TruePhase activate the matching stage. |
| `band.dyn` | BandCard Dyn Thr/Range | Envelope below threshold narrows the side; Range = depth. |
| `band.pl` | BandCard Phase Limiter | Soft limiter on Side when Side/Mid > 1.5; FAST 5 ms, SLOW 75 ms; LIMIT off = bypass. |
| `band.preamp` | BandCard Preamp | Clean / Warm (tanh + even bias) / Drive (soft-clip + HF rounding). |
| `band.delete` | BandCard Delete band | Removes boundary; band merges into lower neighbour; sum stays flat; differs from Mute. |
| `band.lock` | BandCard Lock | Protects both frequency edges, width and depth from the next AI Analyze. |
| `xover.type` | TopBar XOVER | Analog LR4 (0 latency), Linear FIR 127 taps (63 samples), Hybrid (31 samples). |
| `oversampling` | TopBar Oversampling | Off/2x/4x around the wet chain; +16 samples latency; web cap 4x. |
| `extsc` | TopBar EXT SC | Second track drives Dynamic Width; PRE/POST detector position. |
| `delta` | TopBar Delta | Plays Processed − Dry, latency compensated. |
| `phase` | TopBar Phase Ø | Global polarity invert. |
| `monitor` | TopBar Monitor | L/R/M/S/A (>8 kHz side)/Stereo/Mono. |
| `drywet` | Master Dry/Wet | Gain-matched blend, dry path is latency compensated. |
| `aiAmount` | Master AI Amount | Interpolation strength; log for crossovers, linear for width/depth; locks respected. |
| `globalLink` | Master Global Link | Moving one Width moves all enabled bands by the same delta. |
| `monoCheck` | Master Mono Check | Switches monitor to Mono; listen for cancellation. |
| `inGain` / `outGain` | Master | dB trim before/after the chain. |
| `spectrum` | SpectrumView header | Drag handles to move crossovers; double-click a band to delete/restore. |
| `goniometer` | Goniometer header | L/R vectorscope: vertical = mono, wide horizontal = wide/out-of-phase. |
| `correlation` | Goniometer badge / Master | Pearson correlation; > +0.5 safe, 0–0.5 caution, < 0 phase risk. |

**Create `src/components/explainers/InfoTip.tsx`** — a client component:

```tsx
interface InfoTipProps {
  id: string;               // key in EXPLAINERS
  label?: string;           // accessible name, default "More info: <title>"
  placement?: 'top' | 'bottom' | 'left' | 'right'; // default 'top', auto-flip inside viewport
  size?: 'sm' | 'md';       // 16px / 20px icon button
}
```

Behaviour:

- Renders a small `?` icon button (`aria-expanded`, `aria-controls`, `aria-haspopup="dialog"`).
- Opens on click, hover (with 120 ms open delay), and keyboard focus; closes on `Escape`, outside click, or blur.
- Popover: absolutely positioned relative to the trigger, 260–300 px wide, dark panel (`#0d1524`), 1 px border, radius 12, shadow; contains title, `short`, a `Hear:` line with a small ear/▶ glyph, optional monospace `formula`. Clamp inside the viewport (measure with `getBoundingClientRect` and flip `top`/`bottom` if needed).
- Renders in a portal to `document.body` or uses `position: fixed` computed from trigger rect so it is never clipped by band-card overflow. Close on scroll/resize.
- `role="dialog"` or a simple labelled tooltip; ensure screen readers can read the text (prefer a popover that stays in the DOM only while open, with `aria-describedby`).
- Only one popover open at a time (module-level event or a small context).

**Wire InfoTips (edit these files, do not change any layout logic beyond adding a small icon next to labels):**

- `src/components/BandCard.tsx`: `band.width`, `band.delete`, `band.lock`, `band.dyn`, `band.pl`, `band.preamp` (and `band.algo` inside the Deep Dive grid).
- `src/components/TopBar.tsx`: `xover.type`, `oversampling`, `extsc`, `delta`, `phase`, `monitor`.
- `src/components/MasterPanel.tsx`: `drywet`, `aiAmount`, `globalLink`, `monoCheck`, `inGain`, `outGain`, `correlation` (next to "Global correlation").
- `src/components/Goniometer.tsx` or `AuraApp.tsx` meter panel: `goniometer`, `correlation`.
- `src/components/SpectrumView.tsx` header: `spectrum`.
- `src/components/tour/TourApp.tsx` is context, not covered by InfoTips.

Styling: `.infotip` classes added to `app/globals.css` (trigger button styles, `.infotip-pop`, `.infotip-hear`, `.infotip-formula`, arrow not required). Must not shift neighbouring controls on hover/focus.

**Acceptance:** every listed control shows the right `title` content; keyboard: Tab to icon → Enter opens → Tab into popover → Esc closes and returns focus to the trigger; on a 360 px viewport popovers stay inside the screen; no console errors; no re-render storms (InfoTip state is local).

### Phase 4 — First-run onboarding for the real app

**Create `src/components/onboarding/Onboarding.tsx`** and mount it in `src/components/AuraApp.tsx` (rendered after `<TopBar />`, fixed-position overlay above the grid).

- Shows only when `localStorage.getItem('aura.ui.onboarding.v1')` is empty, and only on the `/` page.
- 5 coach-mark steps, each with a spotlight cut-out over the real target element (find via `data-tour` attributes you add to existing markup: `data-tour="transport"`, `data-tour="analyze"`, `data-tour="spectrum"`, `data-tour="bands"`, `data-tour="master"`). Use a full-screen dim overlay with a rectangular hole (four absolutely positioned dim panels, or a box-shadow trick: `box-shadow: 0 0 0 9999px rgba(4,7,12,0.72)` on a highlighted rect). Compute the target rect with `getBoundingClientRect`, listen to resize/scroll, clamp tooltip inside viewport.
- Steps (copy):
  1. **Transport** — "Start with the demo loop or load your own track. The demo needs no file."
  2. **AI Analyze** — "One click measures the track and applies a suggestion. Lock bands first if you want to protect them."
  3. **Spectrum** — "Drag the handles to move crossovers. Double-click a band to delete it — it merges into its neighbour."
  4. **Bands** — "Each card owns one band: Width knob, Solo/Mute/Bypass, Lock, and ▸ for Deep Dive."
  5. **Master** — "Mix with Dry/Wet, control AI strength with Amount, verify with Mono Check and Δ Delta."
- Controls: `Skip`, `Back`, `Next`, `Finish`; progress dots; `Esc` = skip; focus trap inside the tooltip; restore focus to the previous element on close. On finish or skip set `aura.ui.onboarding.v1 = 'done'` (never show again).
- Provide a way to replay: a small "?" / "Show tour tips again" chip in the meter panel `.hint-box` (clear that localStorage key and remount onboarding). Add `data-tour` attributes only where needed; do not restyle the targets.
- `prefers-reduced-motion`: no spotlight transition animation, just show/hide.

**Acceptance:** first visit on a clean profile shows 5 steps; skip → key stored; reload → no overlay; replay works; nothing blocks audio controls while closed; z-index below `.toast`; keyboard-operable; mobile (≤ 800 px) tooltip fits and targets still visible (if a target is off-screen, scroll it into view with `scrollIntoView({block:'center'})` before measuring).

### Phase 5 — `/learn` interactive explainer hub

**Create `app/learn/page.tsx` (server page + metadata: title `AURA — Learn | Stereo imaging explained`, description) and `src/components/learn/`:**

```
src/components/learn/
  LearnHub.tsx            // page shell (header with brand + "Open app" + "Walkthrough" links, grid of cards)
  MiniSpectrumSplit.tsx   // Explainers 1, 2, 3
  MiniMeter.tsx           // Explainers 4, 5
  LearnCard.tsx           // reusable card frame (title, kicker, body, canvas + controls, "Try it in the app →" link)
```

Hub header mirrors `.tour-top` (reuse `.tour-*` classes or factor shared styles). Cards are 2-column on desktop, 1-column below 900 px. Each card has: kicker, title, 2–3 sentence explanation, an interactive canvas/CSS demo, one or two real controls, and a deep link to the relevant place in the app or tour (`/tour?step=phase`, `/tour?step=ai`, etc.).

Five explainers (each canvas, no audio required, 100% deterministic, reduced-motion aware):

1. **"What is correlation?"** — two sine waves L and R with a phase-offset slider (−180°…+180°); output shows mono sum amplitude and a live correlation readout computed from the same formulas as `Goniometer`/worklet (`corr = cos(offset)` for pure sine; display Pearson over a 4 k sample window). Show the badge colours used in the app (green > 0.5, amber 0–0.5, red < 0).
2. **"Width in 5 seconds"** — a stereo pair of decorrelated waves; a Width slider 0–200 % (styled like `.range-row`); L/R separation and Side amplitude update live; a mini "M/S" readout (`Side = (L − R)/2`).
3. **"Delete vs Mute"** — synthetic spectrum with 5 regions; buttons `Mute Mid` / `Delete Mid`; on Mute the Mid region drops to the floor (a visible notch) while the total-sum bar dips; on Delete the boundaries jump and the sum bar stays at 100 % with label `sum = xd · flat`. Use the same synthetic `specDb` from the tour's `bands` scene (export it from the scene file or `src/lib/explainers.ts` helpers).
4. **"Phase Limiter, honestly"** — a Side RMS bar with a periodic spike, a threshold line at 1.5× Mid, a LIMIT on/off chip and FAST/SLOW toggle; when LIMIT is on, the spike is clamped with an attack envelope matching the app's ~5 ms / ~75 ms time constants (simulate at 60 fps with exponential smoothing); a correlation needle reacts (formula `(M² − S²)/(M² + S²)`).
5. **"Where should the crossovers go?"** — a toggle between three synthetic spectra (kick+bass, vocal+piano, full mix) with five band fills and draggable crossover handles; a side readout "valley near X Hz" computed live with the same valley idea as `findValley` in `ai.ts` (re-implement a light version over 64 log bins, do not import the whole analyzer). No AI call on this page.

**Acceptance:** `/learn` renders static metadata, builds as a static route, cards animate only while visible (`IntersectionObserver` to pause rAF off-screen, or single shared rAF that skips hidden canvases), all controls keyboard-accessible, `?` not needed here. Deep links work. Page total JS increase ≤ 30 kB gzipped.

### Phase 6 — Visual effects layer (restrained, pro-audio)

Add these effects; each must degrade gracefully under `prefers-reduced-motion`:

1. **Aurora background** (`src/components/effects/AuroraBackground.tsx`) — a fixed, `pointer-events: none`, CSS-only layer with two or three large slow-drifting radial gradients at ≤ 8 % opacity behind `.aura-root` / `.tour-root`; pure CSS keyframes (60 s loop), `aria-hidden`, hidden under reduced motion. Mount once in `src/app/layout.tsx`? No — keep it in `app/page.tsx` behind `<AuraApp />` only if it does not interfere with z-index; simplest: render inside `AuraApp` as the first child with `position: fixed; inset: 0; z-index: -1`.
2. **Spectrum band hover + active drag highlight** (`SpectrumView.tsx`) — on hover over a band region, raise that region's fill alpha from `0.075` to `0.12` and draw the band label near the handle; while dragging a crossover (`dragBoundary.current !== null`) increase the handle radius from 7 to 9 and add an outer ring in the band colour. Everything stays in the existing rAF draw (keep a `hover` ref updated by a pointermove handler; no React state per mousemove).
3. **AI ghost reveal** — when `suggestion` changes (new analysis), animate the ghost dashed crossovers and width bars in: alpha ramps 0 → 1 over 450 ms with a small upward wipe. Implement inside the draw loop by storing the suggestion-change timestamp in a ref (`useRef`) updated in an effect keyed on `suggestion`.
4. **Knob interaction feedback** (`ui.tsx`) — while dragging or key-adjusting, add a class `is-adjusting` (state inside `Knob`) that scales the knob slightly (1.04) and brightens the value; pulse the value colour on double-click reset (200 ms). CSS only, transform/opacity/colour, no layout.
5. **Delta listening frame** (`AuraApp.tsx` + CSS) — when `params.delta` is on, add `.is-delta` to `.aura-root`: a thin amber inner outline on `.spectrum-panel` and a small "Δ DELTA — hearing Processed − Dry" badge in the spectrum header (`.spectrum-head`). Removes cleanly when off.
6. **Monitor change ripple** — when `params.monitor` changes away from `stereo`, flash a small pill near the monitor select / in the goniometer header for 1.2 s with the mode name and meaning (reuse `MONITORS` labels; keep the meaning strings in a local map).
7. **Toast motion** — `.toast` enters with `translate(-50%, 8px)` → `translate(-50%, 0)` and fade over 180 ms; respects reduced motion.
8. **Tour scene transition** — crossfade the canvas between scenes over 350 ms: in `TourVisual`, keep a `prevScene` and draw the previous scene with alpha `1 - smooth(0, 0.35, t)` for the first 0.35 s while drawing the new scene from alpha 0 to 1. Reset timestamps on scene change.

**Guardrails:** no blur filters on large live areas; no `will-change` on many elements; at most one rAF loop per canvas component; never animate `width/height/top/left` — use `transform/opacity` or canvas.

### Phase 7 — Shareable subscriber artefacts & docs

- **`README.md`**: update the "Live demo" block with `/tour` and `/learn` links; add a short "Explainers & effects" section listing D1–D8, their files, and how to test them; keep the existing roadmap.
- **Optional `docs/EXPLAINERS.md`**: table of explainer ids → short texts → where they are mounted (generated manually from `explainers.ts`).
- **CI** — no changes needed unless you add a test. If you add pure helpers with logic (e.g. `motion.ts` math or the valley mini-implementation), you may add `tests/ui-helpers-test.mjs` (plain Node, no deps) and wire it into `package.json` as `"test:ui": "node tests/ui-helpers-test.mjs"` and into `.github/workflows/ci.yml` after `test:dsp`.
- **Git:** branch `feat/explainers-effects`; conventional commits per phase (`feat(tour): …`, `feat(explainers): …`, `feat(learn): …`, `feat(effects): …`, `docs: …`). Push the branch, then fast-forward `main` (or open a PR via `gh pr create` if the user prefers review) — do not force-push.
- **Deploy:** from `APPS/aura-stereo-imager`: `vercel --prod --yes`. Then verify:
  - `https://aura-stereo-imager.vercel.app/tour` → 200, 12 chapters, autoplay works, `?step=ai` opens chapter 7.
  - `https://aura-stereo-imager.vercel.app/learn` → 200, all 5 explainers interactive.
  - `https://aura-stereo-imager.vercel.app/` → 200, Demo loop + AI Analyze still work, onboarding appears once on a clean profile, InfoTips open.
  - `curl -I https://aura-stereo-imager.vercel.app/tour/opengraph-image` → 200 `image/png`.

---

## 6. Definition of done (final report must include evidence)

1. `npm run typecheck` → exit 0.
2. `npm run test:dsp` → **ALL TESTS PASSED** (16/16, unchanged; or more if you added `test:ui`).
3. `npm run build` → success; note First Load JS of `/`, `/tour`, `/learn`.
4. Browser evidence: `/tour` (all chapters, autoplay on/off, deep link, share copy), `/` (onboarding once, InfoTips for every mapped control, delta frame, AI ghost reveal), `/learn` (each explainer control), desktop 1600 px + mobile 390 px.
5. No console errors or warnings on the three routes.
6. Accessibility: keyboard-only pass of InfoTip, onboarding, tour, and each `/learn` control; reduced-motion check via DevTools emulation.
7. Live URLs confirmed with `curl -I`/`curl -s -o /dev/null -w "%{http_code}"`.
8. Report: what you built, files created/edited, what you verified, what you could not verify, any follow-ups.

---

## 7. Copy deck (use or refine; keep the numbers exact)

**Tour scene captions (bottom-of-canvas helper text, 10 px mono, `rgba(148,163,184,0.65)`):**

- intro: `FIVE BANDS · TWO AXES · ONE DETERMINISTIC DSP CORE`
- bands: `DRAG CROSSOVERS · DOUBLE-CLICK A BAND TO DELETE IT`
- widthDepth: `WIDTH = LEFT↔RIGHT · DEPTH = FRONT↔BACK`
- spread: `SPREAD CREATES DECORRELATION · TRUEPHASE CORRECTS EXISTING OFFSET`
- phase: `SIDE / MID > 1.5 → SOFT LIMITER PULLS SIDE BACK`
- dynamicWidth: `BELOW THRESHOLD → SIDE NARROWS · RANGE SETS DEPTH`
- ai: `MEASURE → SUGGEST → YOU DECIDE`
- genres: `ONE ENGINE · THREE TASTE PROFILES · AUTO-DETECT AVAILABLE`
- delta: `Δ = PROCESSED − DRY (LATENCY COMPENSATED)`
- deepDive: `EVERY PARAMETER · EVERY BAND · WHEN YOU WANT IT`
- monitorWall: `L · R · M · S · A (> 8 kHz) · STEREO · MONO`
- roadmap: `ONE DETERMINISTIC DSP CORE · SAME ARCHITECTURE ON EVERY PLATFORM`

**Onboarding tooltip buttons:** `Skip tour`, `Back`, `Next`, `Finish`.

**InfoTip "Hear:" lines (examples):**

- band.width: `Hear: the band move between the speakers.`
- band.depth: `Hear: the band step back into the room.`
- band.pl: `Hear: the low end stay focused while the sides open up.`
- delta: `Hear: only what AURA added or removed.`
- monoCheck: `Hear: anything that cancels in mono.`
- extsc: `Hear: Low narrow for a moment on each kick.`

---

## 8. Guardrails — do not do these

- Do not edit DSP math, parameter ranges, defaults, preset values, AI thresholds or worklet message shapes.
- Do not add npm packages for animation, icons, tooltips or charts (no framer-motion, GSAP, tippy, recharts, lucide).
- Do not convert the app to Tailwind or CSS-in-JS; keep `app/globals.css`.
- Do not use emoji as UI icons beyond the existing `✦`, `Δ`, `↗`, `❚❚`, `▶` glyphs.
- Do not introduce a global store or context for one-off UI state; keep effects out of `AuraApp` state unless they are real app state.
- Do not auto-play audio without a user gesture; never play audio from `/tour` or `/learn` automatically. (An optional "Sound on" button in the tour is allowed only if it starts a short Web Audio demo after a click and cleans up on pause/leave.)
- Do not touch `vercel.json`/deployment settings; deploy is CLI-based.
- Do not delete or rename existing routes; `/` and `/tour` must stay stable for shared links.
- Do not claim behaviour you did not observe in the browser — say "not verified" in the report.

---

## 9. Starting checklist (tick these before your first commit)

- [ ] Read §2 file map and run the three checks once.
- [ ] Branch `feat/explainers-effects` created.
- [ ] `src/lib/motion.ts` created; scenes split into `src/components/tour/scenes/`.
- [ ] `/tour` still works after the refactor; screenshot mentally checked at 1600 px and 390 px.
- [ ] Then continue Phase 2 → 7 in order; commit after each phase; final `vercel --prod --yes`; report with evidence.

Now begin. Build it like the product it explains: calm, precise, alive.
