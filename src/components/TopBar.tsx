'use client';
import { useRef } from 'react';
import type { AuraParams, MonitorMode, Preset, ProfileChoice, XoverType } from '@/lib/params';
import { formatFreq } from '@/lib/params';
import { PROFILE_OPTIONS, type AiSuggestion } from '@/lib/ai';
import type { EngineState } from '@/lib/engine';
import { Chip, Seg } from './ui';

interface Props {
  params: AuraParams;
  mode: 'ai' | 'deep';
  onMode: (m: 'ai' | 'deep') => void;
  activeSlot: 'A' | 'B';
  onSlot: (s: 'A' | 'B') => void;
  presets: Preset[];
  presetId: string;
  onSelectPreset: (id: string) => void;
  onSavePreset: () => void;
  onDeletePreset: () => void;
  engineState: EngineState;
  onLoadDemo: () => void;
  onPickFile: (f: File) => void;
  onMic: () => void;
  onTogglePlay: () => void;
  onPickSidechain: (f: File) => void;
  onClearSidechain: () => void;
  onAnalyze: () => void;
  onCancelAnalyze: () => void;
  onApplyAi: () => void;
  ai: { running: boolean; progress: number; suggestion: AiSuggestion | null; error: string | null };
  onPatch: (patch: Partial<AuraParams>) => void;
}

const MONITORS: { v: MonitorMode; label: string; title: string }[] = [
  { v: 'stereo', label: 'Stereo', title: 'Normal stereo' },
  { v: 'L', label: 'L', title: 'Left channel only' },
  { v: 'R', label: 'R', title: 'Right channel only' },
  { v: 'M', label: 'M', title: 'Mid (L+R)/2' },
  { v: 'S', label: 'S', title: 'Side (L-R)/2' },
  { v: 'A', label: 'A', title: 'Ambience — side highpassed > 8 kHz' },
  { v: 'mono', label: 'Mono', title: 'Mono check (L+R)' },
];

export default function TopBar(p: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const scRef = useRef<HTMLInputElement>(null);
  const factory = p.presets.filter((x) => x.factory);
  const user = p.presets.filter((x) => !x.factory);
  const current = p.presets.find((x) => x.id === p.presetId);
  const ai = p.ai;
  const os = p.params.oversampling;

  return (
    <header className="topbar">
      <div className="topbar-row">
        <div className="brand">
          <div className="brand-logo">AURA</div>
          <div className="brand-sub">
            5-Band AI Stereo Imager <span>Pro</span>
          </div>
        </div>

        <div className="transport">
          <button
            type="button"
            className="chip play-btn"
            onClick={p.onTogglePlay}
            title={p.engineState.playing ? 'Pause' : 'Play'}
            aria-label={p.engineState.playing ? 'Pause' : 'Play'}
          >
            {p.engineState.playing ? '❚❚' : '▶'}
          </button>
          <button type="button" className="chip" onClick={p.onLoadDemo} title="Generate and play a built-in 8 s demo loop">
            Demo loop
          </button>
          <button type="button" className="chip" onClick={() => fileRef.current?.click()} title="Load an audio file (mp3, wav, flac, ogg…)">
            Load audio
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) p.onPickFile(f);
              e.target.value = '';
            }}
          />
          <button type="button" className="chip" onClick={p.onMic} title="Use microphone / line input">
            Mic
          </button>
          <a className="chip" href="/tour" title="Open the shareable 90-second guided tour">
            ✦ Tour
          </a>
          <span className="source-name" title={p.engineState.sourceName || 'No source loaded'}>
            {p.engineState.sourceName || 'No source'}
            {p.engineState.ready && p.engineState.sampleRate ? (
              <em> · {(p.engineState.sampleRate / 1000).toFixed(1)} kHz</em>
            ) : null}
          </span>
        </div>

        <Seg
          value={p.mode}
          ariaLabel="UI mode"
          options={[
            { v: 'ai', label: 'AI Assist' },
            { v: 'deep', label: 'Deep Dive' },
          ]}
          onChange={p.onMode}
        />

        <div className="seg ab" role="group" aria-label="A/B compare">
          <button type="button" className={p.activeSlot === 'A' ? 'on' : ''} onClick={() => p.onSlot('A')} title="Slot A">
            A
          </button>
          <button type="button" className={p.activeSlot === 'B' ? 'on' : ''} onClick={() => p.onSlot('B')} title="Slot B">
            B
          </button>
        </div>

        <div className="preset-box">
          <select className="select" value={p.presetId} onChange={(e) => p.onSelectPreset(e.target.value)} aria-label="Preset">
            <optgroup label="Factory">
              {factory.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </optgroup>
            {user.length > 0 && (
              <optgroup label="User">
                {user.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button type="button" className="chip" onClick={p.onSavePreset} title="Save current settings as a user preset (browser storage)">
            Save
          </button>
          {current && !current.factory && (
            <button type="button" className="chip danger-ghost" onClick={p.onDeletePreset} title="Delete this user preset">
              Del
            </button>
          )}
        </div>

        <div className="ai-box">
          <select
            className="select"
            value={p.params.aiProfile}
            onChange={(e) => p.onPatch({ aiProfile: e.target.value as ProfileChoice })}
            aria-label="AI genre profile"
            title="AI genre profile"
          >
            {PROFILE_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          {!ai.running ? (
            <button
              type="button"
              className="chip primary"
              onClick={p.onAnalyze}
              title="Analyze the loaded track and suggest crossovers, widths and depth"
            >
              ✦ AI Analyze
            </button>
          ) : (
            <button type="button" className="chip danger" onClick={p.onCancelAnalyze}>
              Cancel {Math.round(ai.progress * 100)}%
            </button>
          )}
          {ai.suggestion && !ai.running && (
            <button type="button" className="chip" onClick={p.onApplyAi} title="Apply the suggestion again with the current AI Amount">
              Apply
            </button>
          )}
        </div>
      </div>

      {ai.running && (
        <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ai.progress * 100)}>
          <div style={{ width: `${Math.max(2, ai.progress * 100)}%` }} />
        </div>
      )}

      {ai.error && <div className="banner error">{ai.error}</div>}

      {ai.suggestion && !ai.running && (
        <div className={`banner ${ai.suggestion.warnings[0]?.startsWith('No phase') ? 'ok' : 'warn'}`}>
          <b>AI · {ai.suggestion.profileLabel}</b>
          <span> — {ai.suggestion.warnings.join(' ')}</span>
          <span className="banner-dim">
            {' '}
            | XO {ai.suggestion.freqs.map(formatFreq).join(' / ')} Hz | corr {ai.suggestion.features.globalCorr.toFixed(2)} | M/S{' '}
            {ai.suggestion.features.msRatioDb.toFixed(1)} dB | onsets {ai.suggestion.features.transientDensity.toFixed(1)}/s
          </span>
        </div>
      )}

      <div className="topbar-row second">
        <label className="field">
          <span>XOVER</span>
          <select
            className="select"
            value={p.params.xoverType}
            onChange={(e) => p.onPatch({ xoverType: e.target.value as XoverType })}
            title="Crossover filter topology. Linear / Hybrid change latency (brief fade on switch)."
          >
            <option value="analog">Analog (LR4)</option>
            <option value="linear">Digital Linear-Phase</option>
            <option value="hybrid">Hybrid (LR4 + Linear)</option>
          </select>
        </label>

        <label className="field">
          <span>OVERSAMPLING</span>
          <select
            className="select"
            value={String(os)}
            onChange={(e) => p.onPatch({ oversampling: Number(e.target.value) as 1 | 2 | 4 })}
            title="Oversampling around the whole wet chain (web edition: Off / 2x / 4x)"
          >
            <option value="1">Off</option>
            <option value="2">2x (realtime)</option>
            <option value="4">4x (realtime max)</option>
          </select>
        </label>
        {os > 1 && <span className="warn-text" title="Oversampling uses more CPU">CPU ≈ {os}×</span>}

        <div className="field ext-sc">
          <span>EXT SC</span>
          <Chip
            on={p.params.extscOn}
            color="#f59e0b"
            onClick={() => p.onPatch({ extscOn: !p.params.extscOn })}
            title="External sidechain drives Dynamic Width on every band"
          >
            {p.params.extscOn ? 'ON' : 'OFF'}
          </Chip>
          <Seg
            compact
            value={p.params.extscPre ? 'pre' : 'post'}
            options={[
              { v: 'pre', label: 'PRE', title: 'Detector before oversampling' },
              { v: 'post', label: 'POST', title: 'Detector after the wet chain' },
            ]}
            onChange={(v) => p.onPatch({ extscPre: v === 'pre' })}
            ariaLabel="Sidechain detector position"
          />
          <button type="button" className="chip" onClick={() => scRef.current?.click()} title="Load a sidechain track (e.g. kick)">
            {p.engineState.hasSidechain ? 'SC ✓' : 'Load SC'}
          </button>
          <input
            ref={scRef}
            type="file"
            accept="audio/*"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) p.onPickSidechain(f);
              e.target.value = '';
            }}
          />
          {p.engineState.hasSidechain && (
            <button type="button" className="chip" onClick={p.onClearSidechain} title="Remove sidechain track">
              ✕
            </button>
          )}
        </div>

        <Chip
          on={p.params.delta}
          color="#f59e0b"
          onClick={() => p.onPatch({ delta: !p.params.delta })}
          title="Delta listening: hear Processed − Dry (latency compensated)"
        >
          Δ Delta
        </Chip>

        <Chip
          on={p.params.phaseInvert}
          color="#94a3b8"
          onClick={() => p.onPatch({ phaseInvert: !p.params.phaseInvert })}
          title="Global phase / polarity invert"
        >
          Phase Ø
        </Chip>

        <label className="field">
          <span>MONITOR</span>
          <select
            className="select"
            value={p.params.monitor}
            onChange={(e) => p.onPatch({ monitor: e.target.value as MonitorMode })}
            title="LRMSA monitor matrix"
          >
            {MONITORS.map((m) => (
              <option key={m.v} value={m.v} title={m.title}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </header>
  );
}
