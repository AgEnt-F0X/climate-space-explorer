import { FileSpreadsheet, Globe, Orbit, Sun, Upload } from 'lucide-react';
import type { ExplainTier } from '../../shared/types';
import type { CuratedId } from '../datasets/registry';
import { Segmented, type SegmentOption } from './ui/primitives';

/** The three curated datasets plus, once a file is loaded, the uploaded CSV. */
export type DatasetView = CuratedId | 'csv';

const DATASET_META: readonly { value: CuratedId; label: string; short: string }[] = [
  { value: 'city', label: 'My City Climate', short: 'My City' },
  { value: 'earth-sun', label: 'Earth × Sun', short: 'Earth × Sun' },
  { value: 'asteroids', label: 'Space: Asteroids', short: 'Asteroids' },
];

const TIERS: readonly SegmentOption<ExplainTier>[] = [
  { value: 'explorer', label: 'Explorer', hint: 'Grades 4–6 · everyday words' },
  { value: 'student', label: 'Student', hint: 'Grades 7–12 · cause and effect' },
  { value: 'scientist', label: 'Scientist', hint: 'Full statistics' },
];

/** What the strip needs to know about a loaded CSV. */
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
}

function datasetIcon(id: DatasetView) {
  if (id === 'city') return <Globe size={13} aria-hidden="true" className="shrink-0" />;
  if (id === 'earth-sun') return <Sun size={13} aria-hidden="true" className="shrink-0" />;
  if (id === 'asteroids') return <Orbit size={13} aria-hidden="true" className="shrink-0" />;
  return <FileSpreadsheet size={13} aria-hidden="true" className="shrink-0" />;
}

function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-primary)]/30 bg-[#060b16] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
        <svg width="22" height="22" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="6.5" fill="none" stroke="var(--accent-primary)" strokeWidth="1.6" />
          <ellipse
            cx="14"
            cy="14"
            rx="12.5"
            ry="4.8"
            fill="none"
            stroke="var(--accent-secondary)"
            strokeWidth="1.35"
            strokeOpacity="0.85"
            transform="rotate(-24 14 14)"
          />
          <circle cx="24" cy="9.5" r="2" fill="var(--accent-secondary)" />
        </svg>
      </div>
      <div className="leading-none">
        <div className="flex items-center gap-1.5">
          <p className="font-display text-sm font-bold text-ink lg:text-[15px]">Climate × Space</p>
          <span
            className="inline-block h-1.5 w-1.5 rounded-full bg-[var(--accent-primary)] shadow-[0_0_8px_var(--accent-primary)]"
            aria-hidden="true"
          />
        </div>
        <p className="mt-1 hidden font-mono text-[9px] tracking-[0.18em] text-muted uppercase sm:block">
          Data Observatory
        </p>
      </div>
    </div>
  );
}

function UploadButton({ onClick, compact }: { onClick: () => void; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      title="Upload your own CSV file"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-ok/50 bg-ok/8 font-mono font-medium text-ok transition-colors hover:border-ok hover:bg-ok/16 ${
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
      }`}
    >
      <Upload size={13} aria-hidden="true" />
      <span>{compact ? 'Upload' : '+ Upload CSV'}</span>
    </button>
  );
}

function DatasetSwitch({
  datasetId,
  onDatasetId,
  cityName,
  csv,
  compact,
}: Pick<Props, 'datasetId' | 'onDatasetId' | 'cityName' | 'csv'> & { compact?: boolean }) {
  const short = Boolean(compact && csv !== null);
  const options: SegmentOption<DatasetView>[] = DATASET_META.map((item) => ({
    value: item.value,
    label: short ? item.short : item.label,
    icon: compact ? undefined : datasetIcon(item.value),
    ...(item.value === 'city' ? { hint: `${cityName} · annual mean temperature` } : {}),
  }));
  if (csv) {
    options.push({
      value: 'csv',
      label: 'My CSV',
      icon: compact ? undefined : datasetIcon('csv'),
      hint: `${csv.fileName} · ${csv.columns.length} numeric columns`,
    });
  }
  return (
    <Segmented
      size="sm"
      dense
      value={datasetId}
      options={options}
      onChange={onDatasetId}
      ariaLabel="Dataset"
      className={compact ? 'w-full [&>button]:flex-1 [&>button]:px-1.5' : '[&>button]:px-2.5 [&>button]:py-1.5'}
    />
  );
}

function TierSwitch({
  tier,
  onTier,
  compact,
}: {
  tier: ExplainTier;
  onTier: (tier: ExplainTier) => void;
  compact?: boolean;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      {!compact && <span className="telemetry-eyebrow hidden xl:inline">Level</span>}
      <Segmented
        size="sm"
        dense={compact}
        value={tier}
        options={TIERS}
        onChange={onTier}
        ariaLabel="Explanation level"
        className={compact ? '[&>button]:px-2 [&>button]:text-[11px]' : '[&>button]:px-2.5 [&>button]:py-1'}
      />
    </div>
  );
}

/**
 * Top Floating Observatory Bar.
 * Contextual dataset controls (city search, Earth × Sun layers, Y-column, birth year) live inside
 * the Chart Stage Context Strip so the top bar stays sleek and uncluttered (~52px on desktop).
 */
export function ControlStrip({ datasetId, onDatasetId, cityName, tier, onTier, csv, onUploadClick }: Props) {
  return (
    <header className="glass-panel rounded-2xl px-3 py-2 lg:px-4">
      {/* Phones and tablets */}
      <div className="flex flex-col gap-2 lg:hidden">
        <div className="flex items-center justify-between gap-2">
          <Brand />
          <UploadButton onClick={onUploadClick} compact />
        </div>
        <DatasetSwitch compact datasetId={datasetId} onDatasetId={onDatasetId} cityName={cityName} csv={csv} />
        <div className="flex items-center justify-between gap-2">
          <span className="telemetry-eyebrow">Level</span>
          <TierSwitch compact tier={tier} onTier={onTier} />
        </div>
      </div>

      {/* Desktop: single ~52px floating rail */}
      <div className="hidden items-center justify-between gap-3 lg:flex">
        <Brand />

        <div className="flex min-w-0 items-center gap-2">
          <DatasetSwitch datasetId={datasetId} onDatasetId={onDatasetId} cityName={cityName} csv={csv} />
          <UploadButton onClick={onUploadClick} />
        </div>

        <TierSwitch tier={tier} onTier={onTier} />
      </div>
    </header>
  );
}
