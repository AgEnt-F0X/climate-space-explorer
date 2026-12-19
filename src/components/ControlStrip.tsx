import { Orbit, Upload } from 'lucide-react';
import type { ExplainTier } from '../../shared/types';
import type { CuratedId, EarthSeriesId } from '../datasets/registry';
import type { CityLoadState, CitySelection } from '../hooks/useDataset';
import type { BirthYearState } from '../utils/captions';
import { YColumnSelect, type CsvColumnOption } from './CsvUploader';
import { CitySearch } from './CitySearch';
import { Segmented, Toggle, type SegmentOption } from './ui/primitives';

/** The three curated datasets plus, once a file is loaded, the uploaded CSV. */
export type DatasetView = CuratedId | 'csv';

const DATASETS: readonly SegmentOption<CuratedId>[] = [
  { value: 'city', label: 'My City Climate' },
  { value: 'earth-sun', label: 'Earth × Sun' },
  { value: 'asteroids', label: 'Space: Asteroids' },
];

/** Shorter pill labels for phones once a fourth pill (the CSV) is on screen. */
const DATASETS_SHORT: Record<CuratedId, string> = {
  city: 'My City',
  'earth-sun': 'Earth × Sun',
  asteroids: 'Asteroids',
};

const EARTH_SERIES: readonly SegmentOption<EarthSeriesId>[] = [
  { value: 'temp', label: 'Temperature' },
  { value: 'co2', label: 'CO₂' },
];

const TIERS: readonly SegmentOption<ExplainTier>[] = [
  { value: 'explorer', label: 'Explorer', hint: 'Grades 4–6 · everyday words' },
  { value: 'student', label: 'Student', hint: 'Grades 7–12 · cause and effect' },
  { value: 'scientist', label: 'Scientist', hint: 'Full statistics' },
];

/** What the strip needs to know about a loaded CSV. */
export interface CsvStripState {
  fileName: string;
  columns: CsvColumnOption[];
  activeHeader: string;
}

interface Props {
  datasetId: DatasetView;
  onDatasetId: (id: DatasetView) => void;
  cityName: string;
  city: CitySelection;
  onCity: (city: CitySelection) => void;
  cityLoad: CityLoadState;
  earthSeries: EarthSeriesId;
  onEarthSeries: (id: EarthSeriesId) => void;
  overlay: boolean;
  onOverlay: (value: boolean) => void;
  birthYear: BirthYearState;
  onBirthYear: (raw: string) => void;
  /** True when the active dataset has no Year column; the birth-year box is then disabled. */
  birthYearDisabled: boolean;
  birthYearNote: string | null;
  tier: ExplainTier;
  onTier: (tier: ExplainTier) => void;
  csv: CsvStripState | null;
  onCsvHeader: (header: string) => void;
  onUploadClick: () => void;
}

function Brand() {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent/15 text-accent lg:h-8 lg:w-8">
        <Orbit size={18} aria-hidden="true" />
      </span>
      <div className="leading-tight">
        <p className="text-xs font-semibold text-ink lg:text-sm">Climate × Space</p>
        <p className="hidden text-[11px] text-muted sm:block">Data Explorer</p>
      </div>
    </div>
  );
}

/**
 * "+ Upload CSV" normally; a phone gets the short "Upload", and once a file is loaded on desktop the
 * button collapses to its icon so the Y-column select can share the row.
 */
function UploadButton({ onClick, compact, collapsed }: { onClick: () => void; compact?: boolean; collapsed?: boolean }) {
  const label = collapsed ? 'Upload another CSV file' : compact ? 'Upload' : '+ Upload CSV';
  return (
    <button
      type="button"
      onClick={onClick}
      aria-haspopup="dialog"
      aria-label={collapsed ? label : undefined}
      title={collapsed ? label : 'Upload your own CSV file'}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-dashed border-accent/50 bg-accent/10 font-medium text-accent transition-colors hover:bg-accent/20 lg:px-3 lg:py-2 lg:text-sm px-2.5 py-1 text-xs ${
        collapsed ? 'lg:px-2' : ''
      }`}
    >
      <Upload size={14} aria-hidden="true" />
      {collapsed ? null : label}
    </button>
  );
}

function BirthYearBox({
  birthYear,
  onBirthYear,
  disabled,
  note,
  compact,
  className = '',
}: {
  birthYear: BirthYearState;
  onBirthYear: (raw: string) => void;
  disabled: boolean;
  note: string | null;
  compact?: boolean;
  className?: string;
}) {
  return (
    <label
      title={disabled ? (note ?? undefined) : undefined}
      className={`flex shrink-0 items-center gap-1.5 rounded-xl border bg-canvas px-2 transition-colors lg:gap-2 lg:px-2.5 lg:py-1 py-1 ${
        birthYear.error ? 'border-coral' : 'border-line'
      } ${disabled ? 'opacity-55' : ''} ${className}`}
    >
      <span className="whitespace-nowrap text-xs font-medium text-muted">{compact ? 'Born' : 'Born in'}</span>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={4}
        disabled={disabled}
        value={disabled ? '' : birthYear.raw}
        onChange={(event) => onBirthYear(event.target.value)}
        placeholder={compact ? '2008' : 'e.g. 2008'}
        aria-label="Birth year"
        aria-invalid={birthYear.error !== null}
        aria-describedby={note ? 'birth-year-note' : undefined}
        className={`bg-transparent font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted/70 tabular-nums disabled:cursor-not-allowed ${
          compact ? 'w-10 text-xs' : 'w-[4.5rem] text-sm'
        }`}
      />
    </label>
  );
}

function TierSwitch({
  tier,
  onTier,
  compact,
  className = '',
}: {
  tier: ExplainTier;
  onTier: (tier: ExplainTier) => void;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Segmented
      size="sm"
      dense={compact}
      value={tier}
      options={TIERS}
      onChange={onTier}
      ariaLabel="Explanation level"
      className={`${compact ? '[&>button]:px-2 [&>button]:text-[11px]' : ''} ${className}`}
    />
  );
}

type ContextProps = Pick<
  Props,
  | 'datasetId'
  | 'cityName'
  | 'city'
  | 'onCity'
  | 'cityLoad'
  | 'csv'
  | 'onCsvHeader'
  | 'earthSeries'
  | 'onEarthSeries'
  | 'overlay'
  | 'onOverlay'
> & { compact?: boolean };

/** Controls that depend on the active dataset: city search, CSV column, or the Earth × Sun layers. */
function ContextControls({ datasetId, cityName, compact, ...rest }: ContextProps) {
  if (datasetId === 'city') {
    return (
      <CitySearch
        value={rest.city}
        onChange={rest.onCity}
        load={rest.cityLoad}
        compact={compact}
        className={compact ? 'min-w-0 flex-1' : 'w-60'}
      />
    );
  }
  if (datasetId === 'csv' && rest.csv) {
    return (
      <label className={`flex min-w-0 items-center gap-2 text-xs font-medium text-muted ${compact ? 'flex-1' : ''}`}>
        <span className="whitespace-nowrap">Y column</span>
        <YColumnSelect
          columns={rest.csv.columns}
          value={rest.csv.activeHeader}
          onChange={rest.onCsvHeader}
          className={compact ? 'max-w-full flex-1' : 'max-w-56'}
        />
      </label>
    );
  }
  if (datasetId === 'earth-sun') {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          size="sm"
          dense={compact}
          value={rest.earthSeries}
          options={EARTH_SERIES}
          onChange={rest.onEarthSeries}
          ariaLabel="Earth × Sun series"
        />
        <Toggle
          checked={rest.overlay}
          onChange={rest.onOverlay}
          label={compact ? 'Sunspots' : 'Sunspot overlay'}
        />
      </div>
    );
  }
  return null;
}

/** Dataset pills; every pill gets an equal share of the row on phones. */
function DatasetSwitch({
  datasetId,
  onDatasetId,
  cityName,
  csv,
  compact,
}: Pick<Props, 'datasetId' | 'onDatasetId' | 'cityName' | 'csv'> & { compact?: boolean }) {
  const short = compact && csv !== null;
  const options: SegmentOption<DatasetView>[] = DATASETS.map((option) => ({
    ...option,
    label: short ? DATASETS_SHORT[option.value] : option.label,
    ...(option.value === 'city' ? { hint: `${cityName} · annual mean temperature` } : {}),
  }));
  if (csv) {
    options.push({ value: 'csv', label: 'My CSV', hint: `${csv.fileName} · ${csv.columns.length} numeric columns` });
  }
  return (
    <Segmented
      size="sm"
      dense
      value={datasetId}
      options={options}
      onChange={onDatasetId}
      ariaLabel="Dataset"
      className={
        compact ? 'w-full [&>button]:flex-1 [&>button]:px-1' : '[&>button]:px-2 [&>button]:py-1.5 [&>button]:text-sm'
      }
    />
  );
}

/**
 * Top control strip, laid out twice from the same pieces:
 * - phones (< 1024px): four compact rows — brand + upload + birth year, dataset pills, the dataset's
 *   own controls, the explanation level — so it stays under ~130px tall;
 * - desktop: one row in every mode at 1366px (it may wrap neatly to two on narrower laptops).
 */
export function ControlStrip(props: Props) {
  const { datasetId, onDatasetId, cityName, csv, onUploadClick, birthYearDisabled, birthYearNote, ...pieces } = props;
  const hasContext = datasetId !== 'asteroids';

  return (
    <header>
      {/* Phones and tablets */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 lg:hidden">
        <Brand />
        <UploadButton onClick={onUploadClick} compact />
        <BirthYearBox
          compact
          className="ml-auto"
          birthYear={pieces.birthYear}
          onBirthYear={pieces.onBirthYear}
          disabled={birthYearDisabled}
          note={birthYearNote}
        />
        <DatasetSwitch compact datasetId={datasetId} onDatasetId={onDatasetId} cityName={cityName} csv={csv} />
        {hasContext && (
          <div className="flex w-full min-w-0 items-center gap-2">
            <ContextControls datasetId={datasetId} cityName={cityName} compact {...pieces} csv={csv} />
          </div>
        )}
        <TierSwitch compact className="ml-auto" tier={pieces.tier} onTier={pieces.onTier} />
      </div>

      {/* Desktop: one row at 1366px wide in every mode, so Draw It First stays above the fold. */}
      <div className="hidden flex-wrap items-center gap-x-1.5 gap-y-2 lg:flex">
        <Brand />
        <DatasetSwitch datasetId={datasetId} onDatasetId={onDatasetId} cityName={cityName} csv={csv} />
        <UploadButton onClick={onUploadClick} collapsed={datasetId === 'csv'} />
        <ContextControls datasetId={datasetId} cityName={cityName} {...pieces} csv={csv} />
        <div className="ml-auto flex items-center gap-2">
          <BirthYearBox
            birthYear={pieces.birthYear}
            onBirthYear={pieces.onBirthYear}
            disabled={birthYearDisabled}
            note={birthYearNote}
          />
          <TierSwitch tier={pieces.tier} onTier={pieces.onTier} />
        </div>
      </div>
    </header>
  );
}
