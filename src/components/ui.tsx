'use client';
import { useRef } from 'react';

/* ------------------------------------------------------------------ */
/* Knob                                                                */
/* ------------------------------------------------------------------ */

export interface KnobProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  onChange: (v: number) => void;
  label: string;
  color?: string;
  size?: number;
  format?: (v: number) => string;
  disabled?: boolean;
  title?: string;
}

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)];
}

function arcPath(cx: number, cy: number, r: number, a0: number, a1: number): string {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export function Knob({
  value,
  min,
  max,
  step = 1,
  defaultValue,
  onChange,
  label,
  color = '#38bdf8',
  size = 46,
  format,
  disabled = false,
  title,
}: KnobProps) {
  const drag = useRef<{ x: number; y: number; val: number } | null>(null);
  const range = max - min;

  const apply = (v: number) => {
    if (disabled) return;
    const clamped = Math.min(max, Math.max(min, v));
    const snapped = Math.round(clamped / step) * step;
    onChange(Math.min(max, Math.max(min, snapped)));
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, val: value };
  };
  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = d.y - e.clientY;
    const dx = e.clientX - d.x;
    const fine = e.shiftKey ? 0.15 : 1;
    apply(d.val + (((dy + dx * 0.5) / 170) * range * fine));
  };
  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    drag.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* no capture */
    }
  };
  const onKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const big = (max - min) / 20;
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      apply(value + (e.shiftKey ? step : Math.max(step, big)));
      e.preventDefault();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      apply(value - (e.shiftKey ? step : Math.max(step, big)));
      e.preventDefault();
    } else if (e.key === 'Home') {
      apply(min);
      e.preventDefault();
    } else if (e.key === 'End') {
      apply(max);
      e.preventDefault();
    }
  };

  const t = range > 0 ? Math.min(1, Math.max(0, (value - min) / range)) : 0;
  const angle = -135 + 270 * t;
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 6;
  const [px, py] = polar(cx, cy, r - 4, angle);
  const [px2, py2] = polar(cx, cy, r - 15, angle);
  const text = format ? format(value) : String(Math.round(value));

  return (
    <div className={`knob ${disabled ? 'is-disabled' : ''}`} title={title}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={Math.round(value * 100) / 100}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDoubleClick={() => defaultValue !== undefined && apply(defaultValue)}
      >
        <path d={arcPath(cx, cy, r, -135, 135)} stroke="#262c3a" strokeWidth={4.5} fill="none" strokeLinecap="round" />
        {t > 0.004 && (
          <path d={arcPath(cx, cy, r, -135, angle)} stroke={color} strokeWidth={4.5} fill="none" strokeLinecap="round" />
        )}
        <circle cx={cx} cy={cy} r={r - 4} fill="#161b26" stroke="#2f3748" strokeWidth={1} />
        <line x1={px2} y1={py2} x2={px} y2={py} stroke={color} strokeWidth={2} strokeLinecap="round" />
      </svg>
      <div className="knob-value">{text}</div>
      <div className="knob-label">{label}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Range slider row                                                    */
/* ------------------------------------------------------------------ */

export interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  color?: string;
  disabled?: boolean;
}

export function Range({ label, value, min, max, step = 1, onChange, format, color, disabled }: RangeProps) {
  return (
    <label className={`range-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="range-label">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={color ? ({ accentColor: color } as React.CSSProperties) : undefined}
      />
      <span className="range-val">{format ? format(value) : String(value)}</span>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Segmented control                                                   */
/* ------------------------------------------------------------------ */

export interface SegOption<T extends string> {
  v: T;
  label: string;
  title?: string;
}

export function Seg<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  compact = false,
}: {
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  ariaLabel?: string;
  compact?: boolean;
}) {
  return (
    <div className={`seg ${compact ? 'seg-compact' : ''}`} role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          className={o.v === value ? 'on' : ''}
          title={o.title}
          onClick={() => onChange(o.v)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Chip / toggle button                                                */
/* ------------------------------------------------------------------ */

export function Chip({
  on,
  onClick,
  children,
  color,
  title,
  disabled,
  className = '',
}: {
  on?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  color?: string;
  title?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      className={`chip ${on ? 'on' : ''} ${className}`}
      style={on && color ? ({ '--chip-color': color } as React.CSSProperties) : undefined}
      onClick={onClick}
      aria-pressed={on}
    >
      {children}
    </button>
  );
}
