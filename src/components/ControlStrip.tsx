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

const UPLOAD_BUTTON =
  'inline-flex items-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-2 text-sm font-medium transition-colors';

/** Top control strip: dataset pills, city search / CSV column, birth year and the explanation-level switch. */
export function ControlStrip({
  datasetId,
  onDatasetId,
  cityName,
  city,
  onCity,
  cityLoad,
  earthSeries,
  onEarthSeries,
  overlay,
  onOverlay,
  birthYear,
  onBirthYear,
  birthYearDisabled,
  birthYearNote,
  tier,
  onTier,
  csv,
  onCsvHeader,
  onUploadClick,
}: Props) {
  const datasetOptions: readonly SegmentOption<DatasetView>[] = [
    ...DATASETS.map((option) =>
      option.value === 'city' ? { ...option, hint: `${cityName} · annual mean temperature` } : option,
    ),
    ...(csv
      ? [{ value: 'csv' as const, label: 'My CSV', hint: `${csv.fileName} · ${csv.columns.length} numeric columns` }]
      : []),
  ];

  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="mr-1 flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent/15 text-accent">
          <Orbit size={18} aria-hidden="true" />
        </span>
        <div className="leading-tight">
          <p className="text-sm font-semibold text-ink">Climate × Space</p>
          <p className="hidden text-[11px] text-muted sm:block">Data Explorer</p>
        </div>
      </div>

      <Segmented value={datasetId} options={datasetOptions} onChange={onDatasetId} ariaLabel="Dataset" />

      <button
        type="button"
        onClick={onUploadClick}
        aria-haspopup="dialog"
        title={csv ? 'Upload another CSV file' : 'Upload your own CSV file'}
        className={`${UPLOAD_BUTTON} border-accent/50 bg-accent/10 text-accent hover:bg-accent/20`}
      >
        <Upload size={14} aria-hidden="true" />
        {csv ? 'Replace CSV' : '+ Upload CSV'}
      </button>

      {datasetId === 'city' && (
        <CitySearch value={city} onChange={onCity} load={cityLoad} className="w-full sm:w-60" />
      )}

      {datasetId === 'csv' && csv && (
        <label className="flex min-w-0 flex-1 items-center gap-2 text-xs font-medium text-muted sm:flex-none">
          <span className="whitespace-nowrap">Y column</span>
          <YColumnSelect
            columns={csv.columns}
            value={csv.activeHeader}
            onChange={onCsvHeader}
            className="min-w-0 max-w-full flex-1 sm:max-w-64"
          />
        </label>
      )}

      {datasetId === 'earth-sun' && (
        <div className="flex flex-wrap items-center gap-2">
          <Segmented
            size="sm"
            value={earthSeries}
            options={EARTH_SERIES}
            onChange={onEarthSeries}
            ariaLabel="Earth × Sun series"
          />
          <Toggle checked={overlay} onChange={onOverlay} label="Overlay solar sunspot cycle" />
        </div>
      )}

      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label
          title={birthYearDisabled ? (birthYearNote ?? undefined) : undefined}
          className={`flex items-center gap-2 rounded-xl border bg-canvas px-2.5 py-1 transition-colors ${
            birthYear.error ? 'border-coral' : 'border-line'
          } ${birthYearDisabled ? 'opacity-55' : ''}`}
        >
          <span className="whitespace-nowrap text-xs font-medium text-muted">Born in</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            disabled={birthYearDisabled}
            value={birthYearDisabled ? '' : birthYear.raw}
            onChange={(event) => onBirthYear(event.target.value)}
            placeholder="e.g. 2009"
            aria-label="Birth year"
            aria-invalid={birthYear.error !== null}
            aria-describedby={birthYearNote ? 'birth-year-note' : undefined}
            className="w-[4.5rem] bg-transparent text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted/70 tabular-nums disabled:cursor-not-allowed"
          />
        </label>

        <Segmented size="sm" value={tier} options={TIERS} onChange={onTier} ariaLabel="Explanation level" />
      </div>
    </header>
  );
}
