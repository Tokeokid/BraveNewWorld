import React, { useId, useState } from 'react';
import { formatCurrency, formatCurrencyWhole } from '../../utils/format';

export interface LineSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
  fill?: boolean;
  dashed?: boolean;
}

interface NeonAreaLineChartProps {
  labels: string[];
  series: LineSeries[];
  height?: number;
  valueFormatter?: (v: number) => string;
  emptyText?: string;
}

export const NeonAreaLineChart: React.FC<NeonAreaLineChartProps> = ({
  labels,
  series,
  height = 190,
  valueFormatter = formatCurrencyWhole,
  emptyText = 'Not enough data yet.',
}) => {
  const uid = useId().replace(/:/g, '');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (labels.length === 0 || series.length === 0) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
        {emptyText}
      </div>
    );
  }

  const W = 540;
  const H = height;
  const padL = 48;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = series.flatMap((s) => s.values);
  const rawMin = Math.min(0, ...allVals);
  const rawMax = Math.max(10, ...allVals);
  const span = rawMax - rawMin || 1;
  const minVal = rawMin < 0 ? rawMin * 1.08 : 0;
  const maxVal = rawMax * 1.12;
  const effectiveSpan = maxVal - minVal || span;

  const xFor = (i: number) =>
    labels.length <= 1 ? padL + plotW / 2 : padL + (i / (labels.length - 1)) * plotW;
  const yFor = (v: number) => padT + plotH - ((v - minVal) / effectiveSpan) * plotH;

  const ticks = [0, 0.33, 0.66, 1].map((t) => minVal + t * effectiveSpan);
  const inspectedIdx = activeIdx !== null ? activeIdx : labels.length - 1;

  return (
    <div>
      {/* Live interactive readout strip */}
      <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <span className="pill cyan tabular">{labels[inspectedIdx]}</span>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {series.map((s) => (
            <span key={s.id} className="row" style={{ fontSize: 12, gap: 5 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: s.color,
                  boxShadow: `0 0 8px ${s.color}`,
                }}
              />
              <span style={{ color: 'var(--text-secondary)' }}>{s.label}:</span>
              <strong className="tabular">{valueFormatter(s.values[inspectedIdx] ?? 0)}</strong>
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
        onMouseLeave={() => setActiveIdx(null)}
      >
        <defs>
          <filter id={`glow-${uid}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          {series.map((s) => (
            <linearGradient key={s.id} id={`fill-${uid}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.34" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.01" />
            </linearGradient>
          ))}
        </defs>

        {/* Horizontal gridlines */}
        {ticks.map((tick, idx) => {
          const y = yFor(tick);
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--chart-label)"
                fontSize="11"
                className="tabular"
              >
                {valueFormatter(tick)}
              </text>
            </g>
          );
        })}

        {/* Zero baseline when negative values exist */}
        {minVal < 0 && (
          <line
            x1={padL}
            y1={yFor(0)}
            x2={W - padR}
            y2={yFor(0)}
            stroke="rgba(251, 113, 133, 0.45)"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}

        {/* Area fills & glowing strokes */}
        {series.map((s) => {
          const pts = s.values.map((v, i) => ({ x: xFor(i), y: yFor(v) }));
          const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
          const baseY = yFor(Math.max(0, minVal));
          const areaPath =
            pts.length > 1
              ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
              : '';

          return (
            <g key={s.id}>
              {s.fill !== false && areaPath && (
                <path d={areaPath} fill={`url(#fill-${uid}-${s.id})`} />
              )}
              <path
                d={linePath}
                fill="none"
                stroke={s.color}
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={s.dashed ? '6 5' : undefined}
                filter={`url(#glow-${uid})`}
                className={s.dashed ? undefined : 'chart-line-anim'}
              />
              {pts.map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={i === inspectedIdx ? 5.2 : labels.length <= 12 ? 3 : 0}
                  fill={i === inspectedIdx ? '#ffffff' : s.color}
                  stroke={s.color}
                  strokeWidth={i === inspectedIdx ? 2.5 : 1}
                />
              ))}
            </g>
          );
        })}

        {/* Inspected vertical cursor */}
        <line
          x1={xFor(inspectedIdx)}
          y1={padT}
          x2={xFor(inspectedIdx)}
          y2={H - padB}
          stroke="var(--border-accent)"
          strokeDasharray="3 3"
          strokeWidth="1"
        />

        {/* X labels (intelligently thinned when many points) */}
        {labels.map((lbl, i) => {
          const step = labels.length > 16 ? Math.ceil(labels.length / 7) : labels.length > 9 ? 2 : 1;
          if (i % step !== 0 && i !== labels.length - 1) return null;
          return (
            <text
              key={i}
              x={xFor(i)}
              y={H - 8}
              textAnchor="middle"
              fill={i === inspectedIdx ? 'var(--accent-cyan)' : 'var(--chart-label)'}
              fontSize="11"
              fontWeight={i === inspectedIdx ? 700 : 500}
            >
              {lbl}
            </text>
          );
        })}

        {/* Invisible touch/hover hit columns */}
        {labels.map((_, i) => {
          const colW = plotW / Math.max(1, labels.length);
          const x = labels.length <= 1 ? padL : xFor(i) - colW / 2;
          return (
            <rect
              key={i}
              x={Math.max(padL, x)}
              y={padT}
              width={colW}
              height={plotH}
              fill="transparent"
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setActiveIdx(i)}
              onClick={() => setActiveIdx(i)}
            />
          );
        })}
      </svg>
    </div>
  );
};

export interface GroupedBarSeries {
  id: string;
  label: string;
  color: string;
  values: number[];
}

interface NeonGroupedBarChartProps {
  labels: string[];
  series: GroupedBarSeries[];
  height?: number;
  valueFormatter?: (v: number) => string;
}

export const NeonGroupedBarChart: React.FC<NeonGroupedBarChartProps> = ({
  labels,
  series,
  height = 190,
  valueFormatter = formatCurrencyWhole,
}) => {
  const uid = useId().replace(/:/g, '');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  if (labels.length === 0 || series.length === 0) {
    return (
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
        No data to chart yet.
      </div>
    );
  }

  const W = 540;
  const H = height;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const maxVal = Math.max(10, ...series.flatMap((s) => s.values)) * 1.15;
  const groupW = plotW / labels.length;
  const barGap = 4;
  const barW = Math.max(6, Math.min(26, (groupW - 14 - barGap * (series.length - 1)) / series.length));

  const inspected = activeIdx !== null ? activeIdx : labels.length - 1;
  const ticks = [0, 0.5, 1].map((t) => t * maxVal);

  return (
    <div>
      <div className="row-between" style={{ marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <span className="pill indigo">{labels[inspected]}</span>
        <div className="row" style={{ flexWrap: 'wrap', gap: 10 }}>
          {series.map((s) => (
            <span key={s.id} className="row" style={{ fontSize: 12, gap: 5 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 3,
                  background: s.color,
                  boxShadow: `0 0 8px ${s.color}`,
                }}
              />
              <span style={{ color: 'var(--text-secondary)' }}>{s.label}:</span>
              <strong className="tabular">{valueFormatter(s.values[inspected] ?? 0)}</strong>
            </span>
          ))}
        </div>
      </div>

      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.id} id={`bar-${uid}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="1" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0.45" />
            </linearGradient>
          ))}
        </defs>

        {ticks.map((tick, idx) => {
          const y = padT + plotH - (tick / maxVal) * plotH;
          return (
            <g key={idx}>
              <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="var(--chart-grid)" strokeWidth="1" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fill="var(--chart-label)" fontSize="10" className="tabular">
                {valueFormatter(tick)}
              </text>
            </g>
          );
        })}

        {labels.map((lbl, gIdx) => {
          const centerX = padL + gIdx * groupW + groupW / 2;
          const totalBarsW = series.length * barW + (series.length - 1) * barGap;
          const startX = centerX - totalBarsW / 2;
          const isFocus = gIdx === inspected;

          return (
            <g
              key={lbl}
              style={{ cursor: 'pointer' }}
              onMouseEnter={() => setActiveIdx(gIdx)}
              onClick={() => setActiveIdx(gIdx)}
            >
              {isFocus && (
                <rect
                  x={padL + gIdx * groupW + 3}
                  y={padT}
                  width={groupW - 6}
                  height={plotH}
                  rx="8"
                  fill="rgba(34, 211, 238, 0.06)"
                />
              )}
              {series.map((s, sIdx) => {
                const val = Math.max(0, s.values[gIdx] ?? 0);
                const bh = (val / maxVal) * plotH;
                const x = startX + sIdx * (barW + barGap);
                const y = padT + plotH - bh;
                return (
                  <rect
                    key={s.id}
                    x={x}
                    y={y}
                    width={barW}
                    height={Math.max(2, bh)}
                    rx="5"
                    fill={`url(#bar-${uid}-${s.id})`}
                    opacity={isFocus ? 1 : 0.78}
                  />
                );
              })}
              <text
                x={centerX}
                y={H - 8}
                textAnchor="middle"
                fill={isFocus ? 'var(--accent-cyan)' : 'var(--chart-label)'}
                fontSize="10"
                fontWeight={isFocus ? 700 : 500}
              >
                {lbl}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface NeonRadialGaugeProps {
  percent: number;
  label: string;
  sublabel?: string;
  colorStart?: string;
  colorEnd?: string;
  size?: number;
}

export const NeonRadialGauge: React.FC<NeonRadialGaugeProps> = ({
  percent,
  label,
  sublabel,
  colorStart = '#22d3ee',
  colorEnd = '#34d399',
  size = 112,
}) => {
  const uid = useId().replace(/:/g, '');
  const clamped = Math.max(0, Math.min(100, percent));
  const stroke = 10;
  const r = (size - stroke * 2) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);

  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={`ring-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={colorStart} />
            <stop offset="100%" stopColor={colorEnd} />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--chart-grid)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={`url(#ring-${uid})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{
            transition: 'stroke-dashoffset 550ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter: `drop-shadow(0 0 6px ${colorStart}66)`,
          }}
        />
      </svg>
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
        }}
      >
        <div className="tabular" style={{ fontSize: 18, fontWeight: 800, lineHeight: 1.05 }}>
          {Math.round(clamped)}%
        </div>
        <div style={{ fontSize: 10, color: 'var(--text-secondary)', fontWeight: 650, marginTop: 2 }}>
          {label}
        </div>
        {sublabel && (
          <div style={{ fontSize: 9, color: 'var(--text-muted)' }}>{sublabel}</div>
        )}
      </div>
    </div>
  );
};

export { formatCurrency };
