'use client';
import type { AuraParams } from '@/lib/params';
import { Chip, Knob } from './ui';

interface Props {
  params: AuraParams;
  gCorr: number;
  onPatch: (patch: Partial<AuraParams>) => void;
}

export default function MasterPanel({ params, gCorr, onPatch }: Props) {
  const c = Math.max(-1, Math.min(1, gCorr));
  const color = c > 0.5 ? '#4ade80' : c >= 0 ? '#fbbf24' : '#f87171';

  return (
    <section className="master-panel" aria-label="Master panel">
      <div className="master-title">
        <span>MASTER</span>
        <em>v2.0 · web edition</em>
      </div>

      <Knob
        label="Dry/Wet"
        value={params.drywet}
        min={0}
        max={100}
        step={1}
        defaultValue={100}
        onChange={(v) => onPatch({ drywet: v })}
        format={(v) => `${Math.round(v)}%`}
        color="#e2e8f0"
      />
      <Knob
        label="AI Amount"
        value={params.aiAmount}
        min={0}
        max={100}
        step={1}
        defaultValue={70}
        onChange={(v) => onPatch({ aiAmount: v })}
        format={(v) => `${Math.round(v)}%`}
        color="#a78bfa"
        title="How strongly AI suggestions are applied (0 % = no change)"
      />
      <Knob
        label="SC Amount"
        value={params.extscAmount}
        min={0}
        max={100}
        step={1}
        defaultValue={80}
        onChange={(v) => onPatch({ extscAmount: v })}
        format={(v) => `${Math.round(v)}%`}
        color="#f59e0b"
        disabled={!params.extscOn}
        title="External sidechain depth into Dynamic Width"
      />
      <Knob
        label="In Gain"
        value={params.inGain}
        min={-24}
        max={24}
        step={0.5}
        defaultValue={0}
        onChange={(v) => onPatch({ inGain: v })}
        format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
        color="#38bdf8"
      />
      <Knob
        label="Out Gain"
        value={params.outGain}
        min={-24}
        max={24}
        step={0.5}
        defaultValue={0}
        onChange={(v) => onPatch({ outGain: v })}
        format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
        color="#38bdf8"
      />

      <div className="master-toggles">
        <Chip
          on={params.globalLink}
          color="#38bdf8"
          onClick={() => onPatch({ globalLink: !params.globalLink })}
          title="Global Band Linking: moving one band's Width moves all enabled bands by the same delta"
        >
          Global Link
        </Chip>
        <Chip
          on={params.monitor === 'mono'}
          color="#f87171"
          onClick={() => onPatch({ monitor: params.monitor === 'mono' ? 'stereo' : 'mono' })}
          title="Mono check: sum L+R and listen for phase problems"
        >
          Mono Check
        </Chip>
      </div>

      <div className="master-corr">
        <div className="master-corr-head">
          <span>Global correlation</span>
          <b style={{ color }}>
            {c >= 0 ? '+' : ''}
            {c.toFixed(2)}
          </b>
        </div>
        <div className="corr-track">
          <div className="corr-zero" />
          <div
            className="corr-fill"
            style={{
              left: c >= 0 ? '50%' : `${50 + c * 50}%`,
              width: `${Math.max(0.5, Math.abs(c) * 50)}%`,
              background: color,
            }}
          />
        </div>
        <div className="corr-legend">
          <span>-1</span>
          <span>0</span>
          <span>+1</span>
        </div>
      </div>
    </section>
  );
}
