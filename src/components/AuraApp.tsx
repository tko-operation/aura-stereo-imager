'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BANDS,
  FACTORY_PRESETS,
  clampFreq,
  cloneParams,
  countEnabled,
  defaultParams,
  sanitizeFreqs,
  type AuraParams,
  type BandParams,
  type Preset,
} from '@/lib/params';
import { AuraEngine, type EngineState, type MeterData } from '@/lib/engine';
import { analyzeBuffer, applySuggestion, type AiSuggestion } from '@/lib/ai';
import { createDemoTrack } from '@/lib/demoTrack';
import TopBar from './TopBar';
import SpectrumView, { type SpectrumViewMode } from './SpectrumView';
import Goniometer from './Goniometer';
import BandCard from './BandCard';
import MasterPanel from './MasterPanel';

const STORAGE_KEY = 'aura.userPresets.v1';

const INITIAL_ENGINE: EngineState = {
  ready: false,
  playing: false,
  sampleRate: 0,
  latencyMs: 0,
  sourceKind: 'none',
  sourceName: '',
  hasSidechain: false,
};

const INITIAL_METERS: MeterData = {
  corr: [0, 0, 0, 0, 0],
  rms: [0, 0, 0, 0, 0],
  gCorr: 0,
};

interface AiState {
  running: boolean;
  progress: number;
  suggestion: AiSuggestion | null;
  error: string | null;
}

function errMsg(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export default function AuraApp() {
  const engineRef = useRef<AuraEngine | null>(null);
  const [engine, setEngine] = useState<AuraEngine | null>(null);
  const [params, setParams] = useState<AuraParams>(() => defaultParams());
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const [engineState, setEngineState] = useState<EngineState>(INITIAL_ENGINE);
  const [meters, setMeters] = useState<MeterData>(INITIAL_METERS);
  const [mode, setMode] = useState<'ai' | 'deep'>('ai');
  const [view, setView] = useState<SpectrumViewMode>('normal');
  const [expanded, setExpanded] = useState<boolean[]>([false, false, false, false, false]);
  const [userPresets, setUserPresets] = useState<Preset[]>([]);
  const [presetId, setPresetId] = useState('factory-init');
  const [activeSlot, setActiveSlot] = useState<'A' | 'B'>('A');
  const abRef = useRef<{ A: AuraParams | null; B: AuraParams | null }>({ A: null, B: null });
  const [ai, setAi] = useState<AiState>({ running: false, progress: 0, suggestion: null, error: null });
  const aiCancelRef = useRef(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3600);
  };

  // ---- engine lifecycle ----
  useEffect(() => {
    const eng = new AuraEngine();
    engineRef.current = eng;
    setEngine(eng);
    eng.onMeters = (m) => setMeters(m);
    eng.onState = (s) => setEngineState(s);
    eng.setParams(paramsRef.current);

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Preset[];
        if (Array.isArray(saved)) {
          setUserPresets(
            saved.filter((p) => p && p.id && p.name && p.params && Array.isArray(p.params.bands) && p.params.bands.length === 5)
          );
        }
      }
    } catch {
      /* ignore corrupt storage */
    }

    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  // push params to the DSP
  useEffect(() => {
    engineRef.current?.setParams(params);
  }, [params]);

  const ensure = async (): Promise<AuraEngine> => {
    const eng = engineRef.current;
    if (!eng) throw new Error('Audio engine is not ready');
    await eng.init();
    eng.setParams(paramsRef.current);
    return eng;
  };

  // ---- param helpers ----
  const patch = (p: Partial<AuraParams>) => setParams((prev) => ({ ...prev, ...p }));
  const patchBand = (i: number, b: Partial<BandParams>) =>
    setParams((prev) => ({ ...prev, bands: prev.bands.map((x, j) => (j === i ? { ...x, ...b } : x)) }));

  const onWidth = (i: number, v: number) => {
    setParams((prev) => {
      const delta = v - prev.bands[i].width;
      return {
        ...prev,
        bands: prev.bands.map((b, j) => {
          if (j === i) return { ...b, width: v };
          if (prev.globalLink && b.enabled) {
            return { ...b, width: Math.max(0, Math.min(200, b.width + delta)) };
          }
          return b;
        }),
      };
    });
  };

  const toggleBandEnabled = (i: number) => {
    const p = paramsRef.current;
    const b = p.bands[i];
    if (b.enabled && countEnabled(p) <= 3) {
      showToast('Band Deletion: at least 3 bands must stay enabled');
      return;
    }
    patchBand(i, { enabled: !b.enabled, solo: false });
    if (b.enabled) showToast(`${BANDS[i].name} deleted — it merges into its neighbour, no hole in the spectrum`);
    else showToast(`${BANDS[i].name} restored`);
  };

  const onFreq = (i: number, f: number) => {
    if (i < 0) return;
    setParams((prev) => {
      const nf = [...prev.freqs] as [number, number, number, number];
      nf[i] = clampFreq(f);
      return { ...prev, freqs: sanitizeFreqs(nf, i) };
    });
  };

  const changeMode = (m: 'ai' | 'deep') => {
    setMode(m);
    setExpanded(m === 'deep' ? [true, true, true, true, true] : [false, false, false, false, false]);
  };

  const toggleExpand = (i: number) => {
    setExpanded((prev) => prev.map((v, j) => (j === i ? !v : v)));
  };

  // ---- presets ----
  const allPresets = useMemo(() => [...FACTORY_PRESETS, ...userPresets], [userPresets]);

  const persistUser = (list: Preset[]) => {
    setUserPresets(list);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      showToast('Could not write localStorage');
    }
  };

  const applyPreset = (id: string) => {
    const pr = allPresets.find((x) => x.id === id);
    if (!pr) return;
    setParams(cloneParams(pr.params));
    setPresetId(id);
    setActiveSlot('A');
    abRef.current = { A: null, B: null };
    showToast(`Preset: ${pr.name}`);
  };

  const savePreset = () => {
    const name = window.prompt('Preset name', 'My AURA preset');
    if (!name || !name.trim()) return;
    const pr: Preset = {
      id: 'user-' + Date.now().toString(36),
      name: name.trim().slice(0, 60),
      factory: false,
      params: cloneParams(paramsRef.current),
    };
    persistUser([...userPresets, pr]);
    setPresetId(pr.id);
    showToast(`Saved preset: ${pr.name}`);
  };

  const deletePreset = () => {
    const pr = userPresets.find((x) => x.id === presetId);
    if (!pr) return;
    if (!window.confirm(`Delete preset "${pr.name}"?`)) return;
    persistUser(userPresets.filter((x) => x.id !== presetId));
    setPresetId('factory-init');
    showToast(`Deleted preset: ${pr.name}`);
  };

  // ---- A/B ----
  const switchSlot = (slot: 'A' | 'B') => {
    if (slot === activeSlot) return;
    abRef.current[activeSlot] = cloneParams(paramsRef.current);
    const next = abRef.current[slot];
    if (next) setParams(cloneParams(next));
    else abRef.current[slot] = cloneParams(paramsRef.current);
    setActiveSlot(slot);
  };

  // ---- transport ----
  const loadDemo = async () => {
    try {
      const eng = await ensure();
      const buf = createDemoTrack(eng.ctx!);
      await eng.playBuffer(buf, 'AURA demo loop (126 BPM)', 'demo');
      setAi((prev) => ({ ...prev, suggestion: null, error: null }));
      showToast('Demo loop ready — try the AI Analyze button');
    } catch (err) {
      showToast('Could not start audio: ' + errMsg(err));
    }
  };

  const pickFile = async (file: File) => {
    try {
      const eng = await ensure();
      const arr = await file.arrayBuffer();
      const buf = await eng.ctx!.decodeAudioData(arr);
      await eng.playBuffer(buf, file.name, 'file');
      setAi((prev) => ({ ...prev, suggestion: null, error: null }));
      showToast(`Loaded: ${file.name}`);
    } catch (err) {
      showToast('Could not load file: ' + errMsg(err));
    }
  };

  const useMic = async () => {
    try {
      const eng = await ensure();
      await eng.enableMic();
      setAi((prev) => ({ ...prev, suggestion: null, error: null }));
      showToast('Microphone input active');
    } catch (err) {
      showToast('Microphone unavailable: ' + errMsg(err));
    }
  };

  const togglePlay = async () => {
    const eng = engineRef.current;
    if (!eng || eng.kind === 'none') {
      showToast('Load the demo loop or an audio file first');
      return;
    }
    try {
      await ensure();
      await eng.togglePlayback();
    } catch (err) {
      showToast(errMsg(err));
    }
  };

  const pickSidechain = async (file: File) => {
    try {
      const eng = await ensure();
      const arr = await file.arrayBuffer();
      const buf = await eng.ctx!.decodeAudioData(arr);
      eng.setSidechain(buf);
      patch({ extscOn: true });
      showToast(`Sidechain loaded: ${file.name}`);
    } catch (err) {
      showToast('Could not load sidechain: ' + errMsg(err));
    }
  };

  const clearSidechain = () => {
    engineRef.current?.setSidechain(null);
    patch({ extscOn: false });
    showToast('Sidechain removed');
  };

  // ---- AI ----
  const runAnalyze = async () => {
    const eng = engineRef.current;
    if (ai.running) return;
    if (!eng || !eng.buffer) {
      showToast('Load the demo loop or an audio file first — AI Analyze needs a track');
      return;
    }
    if (eng.kind === 'mic') {
      showToast('AI Analyze needs a recorded track (not the live mic)');
      return;
    }
    aiCancelRef.current = false;
    setAi({ running: true, progress: 0, suggestion: null, error: null });
    await new Promise((r) => setTimeout(r, 20));
    try {
      const res = await analyzeBuffer({
        buffer: eng.buffer,
        profile: paramsRef.current.aiProfile,
        onProgress: (prog) => setAi((prev) => (prev.running ? { ...prev, progress: prog } : prev)),
        isCancelled: () => aiCancelRef.current,
      });
      if (!res) {
        setAi({ running: false, progress: 0, suggestion: null, error: null });
        showToast('AI analysis cancelled');
        return;
      }
      const next = applySuggestion(paramsRef.current, res, paramsRef.current.aiAmount);
      setParams(next);
      setAi({ running: false, progress: 1, suggestion: res, error: null });
      showToast(`AI suggestion applied (${res.profileLabel}, ${paramsRef.current.aiAmount}%)`);
    } catch (err) {
      setAi({ running: false, progress: 0, suggestion: null, error: 'AI analysis failed: ' + errMsg(err) });
    }
  };

  const cancelAnalyze = () => {
    aiCancelRef.current = true;
  };

  const applyAiAgain = () => {
    if (!ai.suggestion) return;
    setParams(applySuggestion(paramsRef.current, ai.suggestion, paramsRef.current.aiAmount));
    showToast(`AI suggestion applied at ${paramsRef.current.aiAmount}%`);
  };

  return (
    <div className="aura-root">
      <TopBar
        params={params}
        mode={mode}
        onMode={changeMode}
        activeSlot={activeSlot}
        onSlot={switchSlot}
        presets={allPresets}
        presetId={presetId}
        onSelectPreset={applyPreset}
        onSavePreset={savePreset}
        onDeletePreset={deletePreset}
        engineState={engineState}
        onLoadDemo={loadDemo}
        onPickFile={pickFile}
        onMic={useMic}
        onTogglePlay={togglePlay}
        onPickSidechain={pickSidechain}
        onClearSidechain={clearSidechain}
        onAnalyze={runAnalyze}
        onCancelAnalyze={cancelAnalyze}
        onApplyAi={applyAiAgain}
        ai={ai}
        onPatch={patch}
      />

      <main className="aura-main">
        <section className="panel spectrum-panel" aria-label="Spectrum">
          <SpectrumView
            engine={engine}
            params={params}
            view={view}
            suggestion={ai.suggestion}
            mode={mode}
            corr={meters.corr}
            onFreq={onFreq}
            onToggleBand={toggleBandEnabled}
            onViewChange={setView}
          />
        </section>

        <aside className="panel meter-panel" aria-label="Goniometer and meters">
          <Goniometer engine={engine} corr={meters.gCorr} />
          <div className="info-grid">
            <div>
              <span>Latency</span>
              <b>{engineState.latencyMs ? `${engineState.latencyMs.toFixed(2)} ms` : '—'}</b>
            </div>
            <div>
              <span>Sample rate</span>
              <b>{engineState.sampleRate ? `${(engineState.sampleRate / 1000).toFixed(1)} kHz` : '—'}</b>
            </div>
            <div>
              <span>XOVER</span>
              <b>{params.xoverType}</b>
            </div>
            <div>
              <span>OS</span>
              <b>{params.oversampling === 1 ? 'Off' : `${params.oversampling}x`}</b>
            </div>
            <div>
              <span>Bands</span>
              <b>{countEnabled(params)} / 5</b>
            </div>
            <div>
              <span>Slot</span>
              <b>{activeSlot}</b>
            </div>
          </div>
          <div className="hint-box">
            <b>Tips</b>
            <p>Drag the coloured handles or vertical lines to move crossovers. Double-click a band to delete / restore it.</p>
            <p>Scroll or drag knobs vertically. Shift = fine. Double-click a knob resets it.</p>
          </div>
        </aside>
      </main>

      <section className="bands-row" aria-label="Band cards">
        {BANDS.map((info, i) => {
          const lo = i === 0 ? 20 : params.freqs[i - 1];
          const hi = i === 4 ? 20000 : params.freqs[i];
          return (
            <BandCard
              key={info.key}
              index={i}
              info={info}
              band={params.bands[i]}
              expanded={expanded[i]}
              loFreq={lo}
              hiFreq={hi}
              corr={meters.corr[i] ?? 0}
              onWidth={(v) => onWidth(i, v)}
              onPatch={(b) => patchBand(i, b)}
              onToggleExpand={() => toggleExpand(i)}
              onToggleEnabled={() => toggleBandEnabled(i)}
            />
          );
        })}
        <MasterPanel params={params} gCorr={meters.gCorr} onPatch={patch} />
      </section>

      <footer className="aura-footer">
        <span>
          AURA 2.0 — deterministic DSP + heuristic AI in an AudioWorklet. Native VST3 / AU / AAX (JUCE 8) is the next stage of
          the same architecture; see README for the full roadmap and DSP notes.
        </span>
        <span className="footer-dim">Stereo imager · 5 bands · Band Deletion · Phase Limiter · Depth · Delta · LRMSA</span>
      </footer>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
