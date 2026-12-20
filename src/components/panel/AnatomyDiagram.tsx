import { useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { DatasetKind } from '../../../shared/types';

interface AnatomyStep {
  id: string;
  label: string;
  short: string;
  role: string;
  accent: string;
}

const DIAGRAMS: Record<DatasetKind, { title: string; steps: AnatomyStep[] }> = {
  city: {
    title: 'How city temperature data works',
    steps: [
      { id: 'solar', label: 'Solar radiation', short: 'Sun', role: 'Incoming shortwave energy heats land, roofs, and coastal ocean.', accent: '#ffb347' },
      { id: 'urban', label: 'Urban atmosphere', short: 'Air', role: 'Greenhouse gases and city heat retention slow nighttime cooling.', accent: '#5cc8ff' },
      { id: 'surface', label: 'Surface warming', short: 'Ground', role: '2-meter air temperature rises gradually with multi-year variability.', accent: '#ff7a7a' },
      { id: 'era5', label: 'ERA5 reanalysis grid', short: 'ERA5', role: 'ECMWF blends satellite and station observations into daily 1950–2025 records.', accent: '#5be3a0' },
    ],
  },
  'earth-sun': {
    title: 'Sunspots vs. greenhouse forcing',
    steps: [
      { id: 'cycle', label: '11-year sunspot cycle', short: 'Cycle', role: 'Solar magnetic activity swings every ~11 years from quiet to active.', accent: '#ffb347' },
      { id: 'tsi', label: 'Solar irradiance', short: '~0.1%', role: 'Total sunlight reaching Earth varies by only about 0.1% across a cycle.', accent: '#ffd285' },
      { id: 'co2', label: 'CO₂ blanket', short: 'CO₂', role: 'Rising carbon dioxide traps outgoing infrared heat year after year.', accent: '#5cc8ff' },
      { id: 'anom', label: 'Global anomaly', short: 'Temp', role: 'NASA GISS surface temperatures track CO₂ closely, not the 11-year cycle.', accent: '#5be3a0' },
    ],
  },
  asteroids: {
    title: 'How close approaches are tracked',
    steps: [
      { id: 'survey', label: 'Survey telescopes', short: 'Sky', role: 'Automated ground and space surveys scan the sky nightly for faint motion.', accent: '#5cc8ff' },
      { id: 'solver', label: 'JPL CNEOS solver', short: 'Orbit', role: 'Orbital mechanics projects each asteroid path decades into the past and future.', accent: '#818cf8' },
      { id: 'ld', label: '1 LD threshold', short: '1 LD', role: 'One lunar distance (384,400 km) separates Moon-closer passes from outer flybys.', accent: '#ffb347' },
      { id: 'earth', label: 'Earth pass', short: 'Pass', role: 'Distance and estimated size (from magnitude H) populate the 7,727-event log.', accent: '#ff7a7a' },
    ],
  },
  csv: {
    title: 'How your CSV is analyzed',
    steps: [
      { id: 'raw', label: 'Raw CSV file', short: 'CSV', role: 'Parsed locally in your browser; raw rows are never uploaded to an LLM.', accent: '#9eb3d1' },
      { id: 'clean', label: 'Sentinel cleaner', short: 'Clean', role: 'Strips N/A, -999, blanks, and stray text while detecting valid time axes.', accent: '#5be3a0' },
      { id: 'stats', label: 'Local stats engine', short: 'Math', role: 'Computes slope, R², peak values, and anomalies deterministically.', accent: '#5cc8ff' },
      { id: 'ai', label: 'Grounded AI brief', short: 'AI', role: 'Gemini synthesizes plain-English copy verified against local computed numbers.', accent: '#ffb347' },
    ],
  },
};

/**
 * Interactive isometric SVG system explainer inspired by wheresryan22/anatomy.
 * Zero WebGL cost; respects prefers-reduced-motion.
 */
export function AnatomyDiagram({ kind }: { kind: DatasetKind }) {
  const diagram = DIAGRAMS[kind];
  const [activeIdx, setActiveIdx] = useState(0);
  const [playing, setPlaying] = useState(true);

  const safeIdx = Math.min(activeIdx, diagram.steps.length - 1);
  const active = diagram.steps[safeIdx];

  // Isometric diamond positions laid out neatly across a 360×118 canvas
  const centers = [
    { x: 52, y: 58 },
    { x: 138, y: 58 },
    { x: 224, y: 58 },
    { x: 310, y: 58 },
  ];

  return (
    <section
      aria-label={diagram.title}
      className="rounded-2xl border border-line bg-[#101b2e]/90 p-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="caption-label">{diagram.title}</p>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          aria-label={playing ? 'Pause signal pulse' : 'Play signal pulse'}
          className="inline-flex items-center gap-1 rounded-lg border border-line bg-raised/70 px-2 py-1 text-[11px] font-medium text-muted transition-colors hover:border-accent hover:text-ink"
        >
          {playing ? <Pause size={11} aria-hidden="true" /> : <Play size={11} aria-hidden="true" />}
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <svg
        viewBox="0 0 362 110"
        className="mt-2.5 h-auto w-full select-none"
        role="img"
        aria-label={`Interactive system diagram for ${diagram.title}`}
      >
        {/* Connecting signal lines */}
        {centers.slice(0, -1).map((c, idx) => (
          <line
            key={`link-${idx}`}
            x1={c.x + 26}
            y1={c.y}
            x2={centers[idx + 1].x - 26}
            y2={centers[idx + 1].y}
            stroke={diagram.steps[idx].accent}
            strokeOpacity={0.7}
            strokeWidth={1.6}
            className={playing ? 'animate-anatomy-flow' : undefined}
          />
        ))}

        {/* Isometric stacked prism blocks */}
        {diagram.steps.map((step, idx) => {
          const { x, y } = centers[idx];
          const selected = idx === safeIdx;
          const lift = selected ? -5 : 0;
          return (
            <g
              key={step.id}
              transform={`translate(${x}, ${y + lift})`}
              onClick={() => setActiveIdx(idx)}
              className="cursor-pointer transition-transform duration-300"
              role="button"
              tabIndex={0}
              aria-pressed={selected}
              aria-label={step.label}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveIdx(idx);
                }
              }}
            >
              {/* Subtle ground shadow */}
              <polygon
                points="0,24 28,12 0,0 -28,12"
                fill="rgba(4, 9, 20, 0.55)"
              />
              {/* Left side face */}
              <polygon
                points="-26,-4 0,8 0,22 -26,10"
                fill={selected ? '#1e3354' : '#14233b'}
                stroke={selected ? step.accent : 'rgba(186,210,245,0.22)'}
                strokeWidth={selected ? 1.4 : 0.9}
              />
              {/* Right side face */}
              <polygon
                points="26,-4 0,8 0,22 26,10"
                fill={selected ? '#172844' : '#0f1b2f'}
                stroke={selected ? step.accent : 'rgba(186,210,245,0.2)'}
                strokeWidth={selected ? 1.4 : 0.9}
              />
              {/* Top isometric diamond face */}
              <polygon
                points="0,-16 26,-4 0,8 -26,-4"
                fill={selected ? `${step.accent}33` : '#1a2c4a'}
                stroke={selected ? step.accent : 'rgba(186,210,245,0.32)'}
                strokeWidth={selected ? 1.6 : 1}
              />
              {/* Tiny accent dot */}
              <circle cx={0} cy={-4} r={selected ? 3.5 : 2.5} fill={step.accent} />
              {/* Crisp monospace short label */}
              <text
                x={0}
                y={38}
                textAnchor="middle"
                fontSize={10}
                fontWeight={selected ? 600 : 500}
                fill={selected ? '#eef4fc' : '#9eb3d1'}
                className="font-mono"
              >
                {step.short}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="mt-2 rounded-lg border border-line bg-canvas/55 px-3 py-2">
        <p className="text-xs font-semibold text-ink">{active.label}</p>
        <p className="mt-0.5 text-xs leading-5 text-muted">{active.role}</p>
      </div>
    </section>
  );
}
