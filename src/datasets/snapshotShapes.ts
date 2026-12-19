/**
 * Shapes of the bundled JSON snapshots in `src/data/`.
 * Written by `scripts/build-snapshots.ts`; read by `src/datasets/registry.ts`.
 * Points are `[year, value]` tuples to keep the files small.
 */

export interface SnapshotMeta {
  id: string;
  label: string;
  unit: string;
  source: string;
  sourceUrl: string;
  /** ISO date the data was retrieved. */
  fetchedAt: string;
  notes?: string;
}

export type YearValue = [year: number, value: number];

export interface YearValueSnapshot {
  meta: SnapshotMeta;
  points: YearValue[];
}

export interface CitySnapshot extends YearValueSnapshot {
  meta: SnapshotMeta & {
    city: string;
    latitude: number;
    longitude: number;
    model: string;
  };
}

/**
 * One close approach: `[decimalYear, missDistanceLD, diameterM | null, estimatedFromH, name]`.
 * The calendar date is recovered from the decimal year at load time (the script snaps the stored
 * value so it always maps back to the correct UTC day).
 */
export type AsteroidEvent = [number, number, number | null, 0 | 1, string];

export interface AsteroidSnapshot {
  meta: SnapshotMeta & {
    filters: { dateMin: string; dateMax: string; distMax: string };
    auToLd: number;
  };
  events: AsteroidEvent[];
  /** Close approaches per calendar year, ready for Draw It First. */
  approachesPerYear: YearValue[];
}
