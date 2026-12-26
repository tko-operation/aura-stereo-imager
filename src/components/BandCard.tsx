'use client';
import type { Algo, BandInfo, BandParams, PlSpeed, PreampMode } from '@/lib/params';
import { formatFreq } from '@/lib/params';
import { Chip, Knob, Range, Seg } from './ui';

interface Props {
  index: number;
  info: BandInfo;
  band: BandParams;
  expanded: boolean;
  loFreq: number;
  hiFreq: number;
  corr: number;
  onWidth: (v: number) => void;
  onPatch: (patch: Partial<BandParams>) => void;
  onToggleExpand: () => void;
  onToggleEnabled: () => void;
}

const ALGOS: { v: Algo; label: string; title: string }[] = [
  { v: 'MS', label: 'MS', title: 'Classic Mid/Side width' },
  { v: 'M2S', label: 'M2S', title: 'Mid-to-Side decorrelation: adds a side component from mid' },
  { v: 'Spread', label: 'Spread', title: 'All-pass chain + channel delay spread' },
  { v: 'TruePhase', label: 'TruePhase', title: 'TruePhase delay / phase alignment' },
];

const SPEEDS: { v: PlSpeed; label: string; title: string }[] = [
  { v: 'Fast', label: 'FAST', title: 'Attack ~5 ms — drums & percussion' },
  { v: 'Slow', label: 'SLOW', title: 'Attack ~75 ms — vocals & pads' },
];

const PREAMPS: { v: PreampMode; label: string; title: string }[] = [
  { v: 'Clean', label: 'Clean', title: 'Transparent' },
  { v: 'Warm', label: 'Warm', title: 'Light tanh saturation with even-harmonic bias' },
  { v: 'Drive', label: 'Drive', title: 'Harder soft-clip + HF rounding' },
];

export default function BandCard(p: Props) {
  const b = p.band;
  const info = p.info;
  const corrColor = p.corr > 0.5 ? 'ok' : p.corr >= 0 ? 'mid' : 'bad';

  return (
    <article
      className={`band-card ${!b.enabled ? 'is-deleted' : ''} ${b.solo ? 'is-solo' : ''} ${b.mute ? 'is-muted' : ''}`}
      style={{ ['--band' as string]: info.color }}
    >
      <div className="band-head">
        <span className="band-dot" />
        <div className="band-title">
          <b>{info.name}</b>
          <span>
            {formatFreq(p.loFreq)}–{formatFreq(p.hiFreq)} Hz
          </span>
        </div>
        <span className={`corr-badge small ${b.enabled ? corrColor : 'off'}`}>
          {b.enabled ? `${p.corr >= 0 ? '+' : ''}${p.corr.toFixed(2)}` : '—'}
        </span>
        <button
          type="button"
          className="icon-btn"
          onClick={p.onToggleExpand}
          title={p.expanded ? 'Collapse Deep Dive' : 'Open Deep Dive controls'}
          aria-expanded={p.expanded}
        >
          {p.expanded ? '▾' : '▸'}
        </button>
      </div>

      {b.enabled ? (
        <div className="band-main">
          <Knob
            label="Width"
            value={b.width}
            min={0}
            max={200}
            step={1}
            defaultValue={100}
            onChange={p.onWidth}
            color={info.color}
            size={54}
            format={(v) => `${Math.round(v)}%`}
            title="M/S Width 0–200 %. Double-click resets to 100 %."
          />
          <div className="band-buttons">
            <div className="btn-row">
              <Chip on={b.solo} color={info.color} onClick={() => p.onPatch({ solo: !b.solo })} title="Solo this band">
                S
              </Chip>
              <Chip on={b.mute} color="#f87171" onClick={() => p.onPatch({ mute: !b.mute })} title="Mute this band (hole in the spectrum)">
                M
              </Chip>
              <Chip on={b.bypass} color="#94a3b8" onClick={() => p.onPatch({ bypass: !b.bypass })} title="Bypass band processing">
                B
              </Chip>
              <Chip on={b.lock} color="#fbbf24" onClick={() => p.onPatch({ lock: !b.lock })} title="Lock band for AI: keeps frequency edges, width and depth">
                Lock
              </Chip>
            </div>
            <div className="btn-row">
              <Chip on={b.plOn} color="#f59e0b" onClick={() => p.onPatch({ plOn: !b.plOn })} title="Phase Limiter LIMIT switch">
                PL {b.plOn ? 'ON' : 'OFF'}
              </Chip>
              <button type="button" className="link-btn" onClick={p.onToggleEnabled} title="Band Deletion: removes the band from the crossover bank (merges into the lower neighbour). Mute is different: it keeps the band and silences it.">
                Delete band
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="band-deleted-box">
          <p>
            Band deleted — its neighbours merge and the crossover is recalculated for {4} boundaries minus one. No hole in the spectrum.
          </p>
          <button type="button" className="chip" onClick={p.onToggleEnabled}>
            Restore band
          </button>
        </div>
      )}

      {p.expanded && b.enabled && (
        <div className="band-deep">
          <div className="deep-field">
            <span className="dlabel">Algorithm</span>
            <Seg compact value={b.algo} options={ALGOS} onChange={(v) => p.onPatch({ algo: v })} ariaLabel={`${info.name} algorithm`} />
          </div>
          <Range
            label="Spread"
            value={b.spread}
            min={0}
            max={40}
            step={0.5}
            onChange={(v) => p.onPatch({ spread: v })}
            format={(v) => `${v.toFixed(1)} ms`}
            color={info.color}
          />
          <Range
            label="TruePhase"
            value={b.truephase}
            min={0}
            max={20}
            step={0.1}
            onChange={(v) => p.onPatch({ truephase: v })}
            format={(v) => `${v.toFixed(1)} ms`}
            color={info.color}
          />
          <Range
            label="Dyn Thr"
            value={b.dynThr}
            min={-60}
            max={0}
            step={1}
            onChange={(v) => p.onPatch({ dynThr: v })}
            format={(v) => `${Math.round(v)} dB`}
            color={info.color}
            disabled={b.dynRange === 0}
          />
          <Range
            label="Dyn Range"
            value={b.dynRange}
            min={0}
            max={100}
            step={1}
            onChange={(v) => p.onPatch({ dynRange: v })}
            format={(v) => `${Math.round(v)}%`}
            color={info.color}
          />
          <div className="deep-field">
            <span className="dlabel">Phase Limiter</span>
            <div className="row-gap">
              <Chip on={b.plOn} color="#f59e0b" onClick={() => p.onPatch({ plOn: !b.plOn })} title="LIMIT: when off, the phase limiter is bypassed">
                LIMIT
              </Chip>
              <Seg compact value={b.plSpeed} options={SPEEDS} onChange={(v) => p.onPatch({ plSpeed: v })} ariaLabel={`${info.name} phase limiter speed`} />
            </div>
          </div>
          <div className="deep-field">
            <span className="dlabel">Preamp</span>
            <Seg compact value={b.preamp} options={PREAMPS} onChange={(v) => p.onPatch({ preamp: v })} ariaLabel={`${info.name} preamp colour`} />
          </div>
          <Range
            label="Depth"
            value={b.depth}
            min={0}
            max={100}
            step={1}
            onChange={(v) => p.onPatch({ depth: v })}
            format={(v) => `${Math.round(v)}%`}
            color={info.color}
          />
        </div>
      )}
    </article>
  );
}
