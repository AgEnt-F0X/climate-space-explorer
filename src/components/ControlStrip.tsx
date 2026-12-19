import { Orbit, Upload } from 'lucide-react';
import type { ExplainTier } from '../../shared/types';
import type { CuratedId, EarthSeriesId } from '../datasets/registry';
import type { CityLoadState, CitySelection } from '../hooks/useDataset';
import type { BirthYearState } from '../utils/captions';
import { CitySearch } from './CitySearch';
import { Segmented, Toggle, type SegmentOption } from './ui/primitives';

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

interface Props {
  datasetId: CuratedId;
  onDatasetId: (id: CuratedId) => void;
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
  tier: ExplainTier;
  onTier: (tier: ExplainTier) => void;
}

/** Top control strip: dataset pills, city search, birth year and the 3-tier explanation switch. */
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
  tier,
  onTier,
}: Props) {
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

      <Segmented
        value={datasetId}
        options={DATASETS.map((option) =>
          option.value === 'city' ? { ...option, hint: `${cityName} · annual mean temperature` } : option,
        )}
        onChange={onDatasetId}
        ariaLabel="Dataset"
      />

      <button
        type="button"
        disabled
        title="Arrives in a later build"
        className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-xl border border-dashed border-line-strong px-3 py-2 text-sm font-medium text-muted opacity-70"
      >
        <Upload size={14} aria-hidden="true" />
        Upload CSV
      </button>

      {datasetId === 'city' && (
        <CitySearch value={city} onChange={onCity} load={cityLoad} className="w-full sm:w-60" />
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
          className={`flex items-center gap-2 rounded-xl border bg-canvas px-2.5 py-1 transition-colors ${
            birthYear.error ? 'border-coral' : 'border-line'
          }`}
        >
          <span className="whitespace-nowrap text-xs font-medium text-muted">Born in</span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={birthYear.raw}
            onChange={(event) => onBirthYear(event.target.value)}
            placeholder="e.g. 2009"
            aria-label="Birth year"
            aria-invalid={birthYear.error !== null}
            aria-describedby="birth-year-note"
            className="w-[4.5rem] bg-transparent text-sm font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted/70 tabular-nums"
          />
        </label>

        <Segmented size="sm" value={tier} options={TIERS} onChange={onTier} ariaLabel="Explanation level" />
      </div>
    </header>
  );
}
