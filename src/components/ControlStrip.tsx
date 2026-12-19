import { RotateCw, Upload, Volume2, VolumeX } from 'lucide-react';
import type { ExplainTier } from '../../shared/types';
import type { CuratedId } from '../datasets/registry';
import { Segmented, type SegmentOption } from './ui/primitives';

export type DatasetView = CuratedId | 'csv';

const DATASET_NAV: readonly { value: CuratedId; label: string; short: string }[] = [
  { value: 'city', label: 'City Climate', short: 'City' },
  { value: 'earth-sun', label: 'Earth × Sun', short: 'Earth×Sun' },
  { value: 'asteroids', label: 'Asteroids', short: 'Asteroids' },
];

const TIERS: readonly SegmentOption<ExplainTier>[] = [
  { value: 'explorer', label: 'Explorer', hint: 'Grades 4–6 · everyday words' },
  { value: 'student', label: 'Student', hint: 'Grades 7–12 · cause and effect' },
  { value: 'scientist', label: 'Scientist', hint: 'Full statistics' },
];

function liveFeedLabel(id: DatasetView): string {
  if (id === 'city') return 'LIVE · ERA5';
  if (id === 'earth-sun') return 'LIVE · SOLAR';
  if (id === 'asteroids') return 'LIVE · CNEOS';
  return 'LIVE · CSV';
}

export interface CsvStripState {
  fileName: string;
  columns: { value: string; label: string; raw?: string }[];
  activeHeader: string;
}

interface Props {
  datasetId: DatasetView;
  onDatasetId: (id: DatasetView) => void;
  cityName: string;
  tier: ExplainTier;
  onTier: (tier: ExplainTier) => void;
  csv: CsvStripState | null;
  onUploadClick: () => void;
  studioActive?: boolean;
  onReplayLaunch: () => void;
  soundOn: boolean;
  onToggleSound: () => void;
}

/**
 * PortalGL-inspired Top Avionics Hairline Bar (52px desktop, clean wrap on 375px mobile).
 */
export function ControlStrip({
  datasetId,
  onDatasetId,
  cityName,
  tier,
  onTier,
  csv,
  onUploadClick,
  studioActive = false,
  onReplayLaunch,
  soundOn,
  onToggleSound,
}: Props) {
  const navItems: { value: DatasetView; label: string; short: string; title?: string }[] = [
    ...DATASET_NAV.map((item) => ({
      ...item,
      title: item.value === 'city' ? `${cityName} · annual mean temperature` : undefined,
    })),
    ...(csv
      ? [{ value: 'csv' as DatasetView, label: 'My CSV', short: 'CSV', title: csv.fileName }]
      : []),
  ];

  const feedLabel = studioActive ? 'STUDIO' : liveFeedLabel(datasetId);

  return (
    <header className="hud-glass pointer-events-auto relative z-20 border-x-0 border-t-0 px-3 py-2 lg:flex lg:h-[52px] lg:items-center lg:justify-between lg:px-5 lg:py-0">
      {/* Mobile layout (< lg) */}
      <div className="flex flex-col gap-2 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="animate-signal-pulse h-1.5 w-1.5 rounded-full bg-[#ff3b30]" aria-hidden="true" />
            <span className="font-display text-sm font-bold tracking-tight text-ink">CLIMATE × SPACE</span>
            <span className="font-mono text-[9px] tracking-[0.14em] text-[#ff3b30] uppercase">
              {feedLabel}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundOn}
              aria-label={soundOn ? 'Mute telemetry sound' : 'Enable telemetry sound'}
              className={`border p-1 transition-colors ${
                soundOn ? 'border-accent/60 text-accent' : 'border-white/20 text-muted'
              }`}
            >
              {soundOn ? <Volume2 size={12} aria-hidden="true" /> : <VolumeX size={12} aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onUploadClick}
              aria-haspopup="dialog"
              className="inline-flex shrink-0 items-center gap-1 border border-white/20 bg-black px-2 py-1 font-mono text-[10px] tracking-wider text-ink uppercase transition-colors hover:border-ok/60 hover:text-ok"
            >
              <Upload size={11} aria-hidden="true" />
              Upload
            </button>
          </div>
        </div>

        <nav aria-label="Dataset" className="flex items-center gap-3 overflow-x-auto">
          {navItems.map((item) => {
            const active = item.value === datasetId;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => onDatasetId(item.value)}
                className={`whitespace-nowrap border-b pb-1 font-mono text-[10px] tracking-[0.14em] uppercase transition-colors ${
                  active
                    ? 'border-accent font-semibold text-ink'
                    : 'border-transparent text-muted hover:text-ink'
                }`}
              >
                {item.short}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onReplayLaunch}
            className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono text-[10px] tracking-[0.12em] text-muted uppercase hover:text-accent"
          >
            <RotateCw size={10} aria-hidden="true" />
            Launch
          </button>
        </nav>

        <Segmented
          size="sm"
          dense
          value={tier}
          options={TIERS}
          onChange={onTier}
          ariaLabel="Explanation level"
          className="w-full [&>button]:flex-1"
        />
      </div>

      {/* Desktop layout (lg+): crisp 52px avionics bar */}
      <div className="hidden w-full items-center justify-between gap-4 lg:flex">
        {/* Left: Mission Identity + LIVE pill + Replay Launch */}
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="font-display text-[15px] font-bold tracking-tight text-ink">
            CLIMATE × SPACE
          </span>
          <span className="hud-chamfer-sm inline-flex items-center gap-1.5 border border-[#ff3b30]/45 bg-[#ff3b30]/10 px-2 py-0.5 font-mono text-[9px] font-semibold tracking-[0.16em] text-[#ff3b30] uppercase">
            <span className="animate-signal-pulse h-1.5 w-1.5 rounded-full bg-[#ff3b30]" aria-hidden="true" />
            {feedLabel}
          </span>
          <button
            type="button"
            onClick={onReplayLaunch}
            title="Replay 3D rocket launch sequence"
            className="hud-chamfer-sm inline-flex items-center gap-1 border border-white/15 bg-black/60 px-2 py-0.5 font-mono text-[9px] tracking-[0.14em] text-muted uppercase transition-colors hover:border-accent/60 hover:text-accent"
          >
            <RotateCw size={10} aria-hidden="true" />
            Launch
          </button>
        </div>

        {/* Center: Frameless uppercase monospace nav + Upload CSV */}
        <div className="flex items-center gap-5">
          <nav aria-label="Dataset" className="flex items-center gap-5">
            {navItems.map((item) => {
              const active = item.value === datasetId;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  title={item.title}
                  onClick={() => onDatasetId(item.value)}
                  className={`relative py-3.5 font-mono text-[11px] tracking-[0.14em] uppercase transition-colors ${
                    active ? 'font-semibold text-ink' : 'text-muted hover:text-ink'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute right-0 bottom-0 left-0 h-[1.5px] bg-accent shadow-[0_0_8px_#38bdf8]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onUploadClick}
            aria-haspopup="dialog"
            title="Upload your own CSV file"
            className="hud-chamfer-sm inline-flex shrink-0 items-center gap-1.5 border border-white/25 bg-black/60 px-2.5 py-1 font-mono text-[10px] font-medium tracking-[0.12em] text-ink uppercase transition-colors hover:border-ok/70 hover:text-ok"
          >
            <Upload size={11} aria-hidden="true" />
            + Upload CSV
          </button>
        </div>

        {/* Right: Sound toggle + Tier switch */}
        <div className="flex shrink-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundOn}
            title="Toggle synthesized aerospace telemetry sound (default OFF)"
            className={`hud-chamfer-sm inline-flex items-center gap-1.5 border px-2 py-1 font-mono text-[9px] tracking-[0.14em] uppercase transition-colors ${
              soundOn
                ? 'border-accent/60 bg-accent/10 text-accent'
                : 'border-white/15 bg-black/60 text-muted hover:border-white/35 hover:text-ink'
            }`}
          >
            {soundOn ? <Volume2 size={11} aria-hidden="true" /> : <VolumeX size={11} aria-hidden="true" />}
            {soundOn ? 'Sound: On' : 'Sound: Off'}
          </button>

          <Segmented
            size="sm"
            dense
            value={tier}
            options={TIERS}
            onChange={onTier}
            ariaLabel="Explanation level"
          />
        </div>
      </div>
    </header>
  );
}
