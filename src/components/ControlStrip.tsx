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
 * OrbitWatch-inspired floating top bar (sentence case, calm sky-cyan dot, zero cyber-brackets).
 */
export function ControlStrip({
  datasetId,
  onDatasetId,
  cityName,
  tier,
  onTier,
  csv,
  onUploadClick,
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

  return (
    <header data-hud-obstacle className="obs-nav pointer-events-auto relative z-20 mx-3 mt-3 rounded-2xl px-4 py-2 lg:mx-5 lg:mt-4 lg:flex lg:h-12 lg:items-center lg:justify-between lg:rounded-full lg:px-4 lg:py-0">
      {/* Mobile layout (< lg) */}
      <div className="flex flex-col gap-2 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-ink" aria-hidden="true" />
            <span className="text-sm font-semibold tracking-tight text-ink">Climate × Space</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleSound}
              aria-pressed={soundOn}
              aria-label={soundOn ? 'Mute telemetry sound' : 'Enable telemetry sound'}
              className={`obs-btn-ghost p-1.5 ${
                soundOn ? 'border-line-strong text-ink' : 'text-muted'
              }`}
            >
              {soundOn ? <Volume2 size={13} strokeWidth={1.5} aria-hidden="true" /> : <VolumeX size={13} strokeWidth={1.5} aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onUploadClick}
              aria-haspopup="dialog"
              className="obs-btn-ghost inline-flex shrink-0 items-center gap-1.5 px-3 py-1 text-xs"
            >
              <Upload size={12} strokeWidth={1.5} aria-hidden="true" />
              Upload
            </button>
          </div>
        </div>

        <nav aria-label="Dataset" className="flex items-center gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const active = item.value === datasetId;
            return (
              <button
                key={item.value}
                type="button"
                aria-pressed={active}
                title={item.title}
                onClick={() => onDatasetId(item.value)}
                className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
                  active ? 'bg-[#fafafa] text-[#090a0d]' : 'text-muted hover:text-white'
                }`}
              >
                {item.short}
              </button>
            );
          })}
          <button
            type="button"
            onClick={onReplayLaunch}
            title="Replay intro"
            aria-label="Replay intro"
            className="ml-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-xs font-medium text-muted hover:text-white"
          >
            <RotateCw size={11} strokeWidth={1.5} aria-hidden="true" />
            Replay intro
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

      {/* Desktop layout (lg+): sleek floating pill rail */}
      <div className="hidden w-full items-center justify-between gap-3 lg:flex">
        {/* Left: Clean identity + subtle monochrome replay pill */}
        <div className="flex shrink-0 items-center gap-2.5">
          <span className="h-1.5 w-1.5 rounded-full bg-ink" aria-hidden="true" />
          <span className="text-sm font-semibold tracking-tight text-ink">Climate × Space</span>
          <button
            type="button"
            onClick={onReplayLaunch}
            title="Replay intro"
            aria-label="Replay intro"
            className="obs-btn-ghost ml-1 inline-flex items-center gap-1.5 px-3 py-1 text-xs text-muted hover:text-ink"
          >
            <RotateCw size={12} strokeWidth={1.5} aria-hidden="true" />
            Replay intro
          </button>
        </div>

        {/* Center: Crisp pill dataset tabs + Upload CSV */}
        <div className="flex items-center gap-2">
          <nav aria-label="Dataset" className="flex items-center gap-0.5 rounded-full border border-line bg-white/[0.04] p-0.5">
            {navItems.map((item) => {
              const active = item.value === datasetId;
              return (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={active}
                  title={item.title}
                  onClick={() => onDatasetId(item.value)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#fafafa] text-[#090a0d]'
                      : 'text-muted hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={onUploadClick}
            aria-haspopup="dialog"
            title="Upload your own CSV file"
            className="obs-btn-ghost inline-flex shrink-0 items-center gap-1.5 px-3 py-1 text-xs"
          >
            <Upload size={12} strokeWidth={1.5} aria-hidden="true" />
            Upload CSV
          </button>
        </div>

        {/* Right: Sound toggle + Reading level switch */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onToggleSound}
            aria-pressed={soundOn}
            title="Toggle synthesized telemetry sound (default off)"
            className={`obs-btn-ghost inline-flex items-center gap-1.5 px-3 py-1 text-xs ${
              soundOn ? 'border-line-strong text-ink' : 'text-muted hover:text-ink'
            }`}
          >
            {soundOn ? <Volume2 size={12} strokeWidth={1.5} aria-hidden="true" /> : <VolumeX size={12} strokeWidth={1.5} aria-hidden="true" />}
            {soundOn ? 'Sound on' : 'Sound off'}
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
