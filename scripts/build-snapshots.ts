/**
 * Downloads the public datasets and writes normalized snapshots to `src/data/*.json`.
 *
 *   npm run snapshots        (npx tsx scripts/build-snapshots.ts)
 *
 * Every step validates the real contents (ranges, row counts, cross-checks) before writing, and
 * refuses to write anything when the upstream response is not what we expect. No synthetic values.
 *
 * NASA GISS note: `data.giss.nasa.gov` is unreachable from some networks (the connection is dropped
 * before TLS). When the direct download fails, the script falls back to the verbatim copy of the
 * official CSV vendored in `scripts/vendor/` and records that in the snapshot metadata.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregateAnnualDaily } from '../src/datasets/aggregate';
import { decimalYearFromDate, isoDayFromDecimalYear } from '../src/datasets/dateMath';
import type {
  AsteroidEvent,
  AsteroidSnapshot,
  CitySnapshot,
  YearValue,
  YearValueSnapshot,
} from '../src/datasets/snapshotShapes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'src', 'data');
const VENDOR_DIR = path.join(ROOT, 'scripts', 'vendor');

const FETCHED_AT = new Date().toISOString().slice(0, 10);
/** The last year that is complete in every source (all of them publish with a lag). */
const LAST_COMPLETE_YEAR = new Date().getUTCFullYear() - 1;
/** Astronomical unit → lunar distances. */
const AU_TO_LD = 389.17;
const ASTEROID_MAX_BYTES = 300 * 1024;
const USER_AGENT = 'climate-space-explorer-snapshot-builder/1.0 (hackathon SC5; public data only)';

const URLS = {
  gistemp: 'https://data.giss.nasa.gov/gistemp/tabledata_v4/GLB.Ts+dSST.csv',
  gistempPortal: 'https://data.giss.nasa.gov/gistemp/',
  noaa: 'https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_annmean_mlo.csv',
  noaaPortal: 'https://gml.noaa.gov/ccgg/trends/data.html',
  silso: 'https://www.sidc.be/SILSO/DATA/SN_y_tot_V2.0.csv',
  silsoPortal: 'https://www.sidc.be/SILSO/datafiles',
  cadPortal: 'https://ssd.jpl.nasa.gov/tools/ca_lookup.html',
  cad: (distMax: string) =>
    `https://ssd-api.jpl.nasa.gov/cad.api?date-min=1900-01-01&date-max=${LAST_COMPLETE_YEAR}-12-31` +
    `&dist-max=${distMax}&diameter=1&fullname=1`,
  openMeteoPortal: 'https://open-meteo.com/en/docs/historical-weather-api',
  mumbai: `https://archive-api.open-meteo.com/v1/archive?latitude=19.076&longitude=72.8777` +
    `&start_date=1950-01-01&end_date=${LAST_COMPLETE_YEAR}-12-31` +
    `&daily=temperature_2m_mean&models=era5`,
};

const log = (message: string) => console.log(message);

function describe(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'AbortError') return 'timed out';
    const code = (error.cause as { code?: string } | undefined)?.code;
    return code ? `${code} ${error.message}` : error.message;
  }
  return String(error);
}

/**
 * GET with a retry protocol: first attempt with a descriptive User-Agent and a 30 s timeout;
 * if it fails or times out, retry once with a 15 s timeout and no custom User-Agent.
 */
async function fetchText(label: string, url: string): Promise<string> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attempt === 1 ? 30_000 : 15_000);
    try {
      const headers: Record<string, string> = { Accept: 'text/csv, application/json, */*' };
      if (attempt === 1) headers['User-Agent'] = USER_AGENT;
      const response = await fetch(url, { signal: controller.signal, headers });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const text = await response.text();
      if (!text.trim()) throw new Error('empty response body');
      return text;
    } catch (error) {
      lastError = error;
      log(`  ${label}: attempt ${attempt} failed (${describe(error)})`);
      if (attempt === 1) log(`  ${label}: retrying once with a 15 s timeout and no custom User-Agent`);
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

function assertRange(label: string, points: YearValue[], expected: { first: number; lastMin: number }): void {
  if (points.length === 0) throw new Error(`${label}: no valid data points`);
  const years = points.map(([year]) => year);
  if (years.some((year, i) => i > 0 && year <= years[i - 1])) {
    throw new Error(`${label}: years are not strictly increasing`);
  }
  if (years[0] !== expected.first) throw new Error(`${label}: expected first year ${expected.first}, got ${years[0]}`);
  if (years[years.length - 1] < expected.lastMin) {
    throw new Error(`${label}: expected data through at least ${expected.lastMin}, got ${years[years.length - 1]}`);
  }
  if (points.some(([, value]) => !Number.isFinite(value))) throw new Error(`${label}: non-finite value found`);
}

/** NASA GISS GISTEMP v4: line 0 is a title banner, line 1 the real header; `***` marks missing. */
function parseGistemp(csv: string): YearValue[] {
  const lines = csv.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => /^Year,/.test(line));
  if (headerIndex < 0) throw new Error('GISS: header row starting with "Year," not found');

  const header = lines[headerIndex].split(',');
  const iYear = header.indexOf('Year');
  const iAnnual = header.indexOf('J-D');
  if (iYear < 0 || iAnnual < 0) throw new Error('GISS: "Year" or "J-D" column missing from header');

  const points: YearValue[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    const cols = line.split(',');
    const year = Number(cols[iYear]);
    const raw = cols[iAnnual];
    if (!Number.isInteger(year) || !raw || raw === '***') continue;
    if (year > LAST_COMPLETE_YEAR) continue; // the running year is incomplete
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;

    // Cross-check: for a complete year the annual mean must agree with the mean of its 12 months.
    const months = cols.slice(1, 13).map(Number);
    if (months.every(Number.isFinite)) {
      const monthMean = months.reduce((a, b) => a + b, 0) / 12;
      if (Math.abs(monthMean - value) > 0.0101) {
        throw new Error(
          `GISS ${year}: annual mean ${value} disagrees with the 12-month mean ${monthMean.toFixed(4)}`,
        );
      }
    }

    points.push([year, value]);
  }
  return points;
}

/** NOAA GML Mauna Loa annual mean CO2: ~40 leading `#` comment lines, then `year,mean,unc`. */
function parseNoaaCo2(text: string): YearValue[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '' && !line.startsWith('#'));
  if (!/^year,/i.test(lines[0] ?? '')) throw new Error('NOAA: header "year,mean,unc" not found');

  const currentYear = new Date().getUTCFullYear();
  const points: YearValue[] = [];
  for (const line of lines.slice(1)) {
    const [rawYear, rawMean, rawUnc] = line.split(',');
    const year = Number(rawYear);
    const mean = Number(rawMean);
    if (!Number.isInteger(year) || !Number.isFinite(mean)) continue;
    if (year >= currentYear || Number(rawUnc) < 0) continue; // incomplete running year
    points.push([year, mean]);
  }
  return points;
}

/** SILSO yearly mean total sunspot number: semicolon-delimited, no header, years like "1995.5". */
function parseSilso(text: string): YearValue[] {
  const points: YearValue[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split(';');
    const year = Math.floor(Number(cols[0]));
    const value = Number(cols[1]);
    if (!Number.isInteger(year) || !Number.isFinite(value)) continue; // header or malformed line
    if (year < 1749) continue; // SILSO flags values before 1749 as less reliable
    if (year > LAST_COMPLETE_YEAR) continue;
    if (value < 0) continue; // -1 is the "no data" sentinel
    points.push([year, value]);
  }
  return points;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Parses the CAD calendar date ("2013-Feb-15 03:20") into an exact decimal year and its UTC day. */
function decimalYearFromCad(cd: string | null): { x: number; day: string } | null {
  if (!cd) return null;
  const match = /^(\d{4})-(\d{1,2}|[A-Za-z]{3})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/.exec(cd.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = /^\d+$/.test(match[2]) ? Number(match[2]) - 1 : MONTHS.indexOf(match[2].slice(0, 3));
  const day = Number(match[3]);
  if (!Number.isInteger(year) || month < 0 || !Number.isInteger(day)) return null;
  const date = new Date(Date.UTC(year, month, day, Number(match[4] ?? 0), Number(match[5] ?? 0)));
  return { x: decimalYearFromDate(date), day: date.toISOString().slice(0, 10) };
}

/**
 * Rounds a decimal year to 6 decimals while keeping it on the same UTC calendar day, so the
 * tooltip never shows "16 Feb" for an approach that happened just before midnight on the 15th.
 */
function snapDecimalYear(x: number, day: string): number {
  const rounded = Number(x.toFixed(6));
  const sameDay = (value: number) => isoDayFromDecimalYear(value) === day;
  if (sameDay(rounded)) return rounded;
  if (sameDay(rounded + 1e-6)) return rounded + 1e-6;
  if (sameDay(rounded - 1e-6)) return rounded - 1e-6;
  return rounded;
}

/** Most CAD records have no diameter; derive it from the absolute magnitude H (albedo 0.14). */
function resolveDiameterKm(rawDiameter: string | null, rawH: string | null): { km: number | null; estimated: boolean } {
  const d = rawDiameter ? Number(rawDiameter) : NaN;
  if (Number.isFinite(d) && d > 0) return { km: Number(d.toFixed(4)), estimated: false };
  const h = rawH ? Number(rawH) : NaN;
  if (Number.isFinite(h)) {
    const est = (1329 / Math.sqrt(0.14)) * Math.pow(10, -0.2 * h);
    return { km: Number(est.toFixed(4)), estimated: true };
  }
  return { km: null, estimated: false };
}

/** NASA JPL CNEOS close approaches. Returns `{ fields, data }` rows, distances in AU. */
async function buildAsteroids(distMax: string): Promise<AsteroidSnapshot> {
  const url = URLS.cad(distMax);
  const json = JSON.parse(await fetchText('CNEOS CAD', url)) as { fields?: string[]; data?: (string | null)[][] };

  const fields = json.fields ?? [];
  const iCd = fields.indexOf('cd');
  const iDist = fields.indexOf('dist');
  const iDiameter = fields.indexOf('diameter');
  const iH = fields.indexOf('h');
  const iName = fields.indexOf('fullname');
  if ([iCd, iDist, iDiameter, iH, iName].some((index) => index < 0)) {
    throw new Error(`CNEOS CAD: unexpected fields ${fields.join(',')}`);
  }
  if (!Array.isArray(json.data)) throw new Error('CNEOS CAD: "data" is not an array');

  const events: AsteroidEvent[] = [];
  for (const row of json.data) {
    const when = decimalYearFromCad(row[iCd]);
    const distAu = Number(row[iDist]);
    if (!when || !Number.isFinite(distAu)) continue;
    const { km, estimated } = resolveDiameterKm(row[iDiameter], row[iH]);
    const name = (row[iName] ?? '').trim();
    events.push([
      snapDecimalYear(when.x, when.day),
      // Centre-to-centre, like the Moon's distance. Three decimals: the closest passes are ~0.02 LD.
      Number((distAu * AU_TO_LD).toFixed(3)),
      km === null ? null : Number((km * 1000).toPrecision(3)),
      estimated ? 1 : 0,
      name,
    ]);
  }
  events.sort((a, b) => a[0] - b[0]);

  const counts = new Map<number, number>();
  for (const [x] of events) {
    const year = Math.floor(x);
    counts.set(year, (counts.get(year) ?? 0) + 1);
  }
  const approachesPerYear: YearValue[] = [];
  for (let year = 1900; year <= LAST_COMPLETE_YEAR; year += 1) {
    approachesPerYear.push([year, counts.get(year) ?? 0]);
  }

  if (events.length === 0) throw new Error('CNEOS CAD: no usable events');

  return {
    meta: {
      id: 'asteroids-cad',
      label: 'Asteroid and comet close approaches to Earth',
      unit: 'LD',
      source: 'NASA JPL Center for Near-Earth Object Studies (CNEOS) — Close Approach Data',
      sourceUrl: URLS.cadPortal,
      fetchedAt: FETCHED_AT,
      filters: { dateMin: '1900-01-01', dateMax: `${LAST_COMPLETE_YEAR}-12-31`, distMax },
      auToLd: AU_TO_LD,
      notes:
        `Miss distance in lunar distances (1 LD = 1/${AU_TO_LD} au). Diameter in metres: CNEOS's own estimate ` +
        `when reported, otherwise derived from absolute magnitude H with albedo 0.14 (flag 1); ` +
        `null when H is unknown. Earlier decades contain fewer detections because sky surveys were less complete.`,
    },
    events,
    approachesPerYear,
  };
}

async function buildGistemp(): Promise<YearValueSnapshot & { retrieval: 'download' | 'vendored' }> {
  let csv: string;
  let retrieval: 'download' | 'vendored';
  try {
    csv = await fetchText('NASA GISS', URLS.gistemp);
    retrieval = 'download';
  } catch (error) {
    log(`  NASA GISS: direct download failed (${describe(error)}); using the vendored copy of the official CSV`);
    csv = await readFile(path.join(VENDOR_DIR, 'GLB.Ts+dSST.csv'), 'utf8');
    retrieval = 'vendored';
  }
  const points = parseGistemp(csv);
  assertRange('GISS', points, { first: 1880, lastMin: LAST_COMPLETE_YEAR });
  return {
    retrieval,
    meta: {
      id: 'gistemp',
      label: 'Global surface temperature anomaly (GISTEMP v4)',
      unit: '°C anomaly',
      source: 'NASA Goddard Institute for Space Studies — GISTEMP v4',
      sourceUrl: URLS.gistempPortal,
      fetchedAt: FETCHED_AT,
      notes:
        'Annual (Jan–Dec) mean relative to the 1951–1980 average, from the J-D column. ' +
        (retrieval === 'vendored'
          ? 'Taken from the verbatim vendored copy in scripts/vendor because data.giss.nasa.gov was unreachable from the build machine.'
          : ''),
    },
    points,
  };
}

async function buildNoaa(): Promise<YearValueSnapshot> {
  const points = parseNoaaCo2(await fetchText('NOAA GML', URLS.noaa));
  assertRange('NOAA', points, { first: 1959, lastMin: LAST_COMPLETE_YEAR });
  return {
    meta: {
      id: 'co2-mauna-loa',
      label: 'Atmospheric CO₂ at Mauna Loa',
      unit: 'ppm',
      source: 'NOAA Global Monitoring Laboratory — Mauna Loa annual mean CO₂',
      sourceUrl: URLS.noaaPortal,
      fetchedAt: FETCHED_AT,
      notes: 'Annual mean mixing ratio in dry air, parts per million.',
    },
    points,
  };
}

async function buildSilso(): Promise<YearValueSnapshot> {
  const points = parseSilso(await fetchText('SILSO', URLS.silso));
  assertRange('SILSO', points, { first: 1749, lastMin: LAST_COMPLETE_YEAR });
  return {
    meta: {
      id: 'sunspots-silso',
      label: 'Yearly mean total sunspot number',
      unit: 'sunspots',
      source: 'SILSO, Royal Observatory of Belgium — International Sunspot Number (Version 2.0)',
      sourceUrl: URLS.silsoPortal,
      fetchedAt: FETCHED_AT,
      notes: 'Yearly mean total sunspot number. Values before 1749 (flagged less reliable by SILSO) are excluded.',
    },
    points,
  };
}

async function buildMumbai(): Promise<CitySnapshot> {
  const json = JSON.parse(await fetchText('Open-Meteo ERA5', URLS.mumbai)) as {
    daily?: { time?: (string | null)[]; temperature_2m_mean?: (number | null)[] };
  };
  const times = json.daily?.time;
  const values = json.daily?.temperature_2m_mean;
  if (!Array.isArray(times) || !Array.isArray(values) || times.length !== values.length) {
    throw new Error('Open-Meteo: unexpected response shape for daily.temperature_2m_mean');
  }

  const annual = aggregateAnnualDaily(times, values);
  const points: YearValue[] = annual.map(({ year, mean }) => [year, Number(mean.toFixed(2))]);
  assertRange('Mumbai ERA5', points, { first: 1950, lastMin: LAST_COMPLETE_YEAR });
  const droppedYears = LAST_COMPLETE_YEAR - 1950 + 1 - points.length;

  return {
    meta: {
      id: 'mumbai-era5',
      label: 'Annual mean temperature — Mumbai',
      unit: '°C',
      source: 'Open-Meteo Historical Weather API (ERA5 reanalysis, ECMWF)',
      sourceUrl: URLS.openMeteoPortal,
      fetchedAt: FETCHED_AT,
      city: 'Mumbai',
      latitude: 19.076,
      longitude: 72.8777,
      model: 'era5',
      notes:
        `Mean of daily temperature_2m_mean per calendar year; years with fewer than 330 valid days are excluded` +
        (droppedYears > 0 ? ` (${droppedYears} year(s) dropped)` : '') +
        '.',
    },
    points,
  };
}

async function writeSnapshot(name: string, data: unknown): Promise<number> {
  const text = JSON.stringify(data);
  if (text.length < 50) throw new Error(`${name}: refusing to write an effectively empty snapshot`);
  await writeFile(path.join(OUT_DIR, name), `${text}\n`, 'utf8');
  const kb = Buffer.byteLength(text) / 1024;
  log(`  wrote src/data/${name} — ${kb.toFixed(1)} KB`);
  return Buffer.byteLength(text);
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  log(`Building snapshots (complete years through ${LAST_COMPLETE_YEAR})…`);

  const gistemp = await buildGistemp();
  log(`  NASA GISS   : ${gistemp.points.length} years, ${gistemp.points[0][0]}–${gistemp.points.at(-1)?.[0]} (${gistemp.retrieval})`);
  await writeSnapshot('gistemp.json', { meta: gistemp.meta, points: gistemp.points });

  const noaa = await buildNoaa();
  log(`  NOAA CO2    : ${noaa.points.length} years, ${noaa.points[0][0]}–${noaa.points.at(-1)?.[0]}`);
  await writeSnapshot('co2-mauna-loa.json', noaa);

  const silso = await buildSilso();
  log(`  SILSO       : ${silso.points.length} years, ${silso.points[0][0]}–${silso.points.at(-1)?.[0]}`);
  await writeSnapshot('sunspots-silso.json', silso);

  let distMax = '10LD';
  let asteroids = await buildAsteroids(distMax);
  let bytes = Buffer.byteLength(JSON.stringify(asteroids));
  if (bytes > ASTEROID_MAX_BYTES) {
    log(`  CNEOS CAD   : ${(bytes / 1024).toFixed(1)} KB at dist-max=${distMax} exceeds the 300 KB cap; tightening to 5LD`);
    distMax = '5LD';
    asteroids = await buildAsteroids(distMax);
    bytes = Buffer.byteLength(JSON.stringify(asteroids));
  }
  log(
    `  CNEOS CAD   : ${asteroids.events.length} close approaches at dist-max=${distMax}, ` +
      `max ${asteroids.events.reduce((m, e) => Math.max(m, e[1]), 0)} LD, ` +      `${asteroids.events.filter((e) => e[3] === 1).length} diameters estimated from H, ` +
      `${asteroids.events.filter((e) => e[2] === null).length} size unknown`,
  );
  await writeSnapshot('asteroids-cad.json', asteroids);

  const mumbai = await buildMumbai();
  log(`  Mumbai ERA5 : ${mumbai.points.length} years, ${mumbai.points[0][0]}–${mumbai.points.at(-1)?.[0]}`);
  await writeSnapshot('mumbai-era5.json', mumbai);

  log('All snapshots written.');
}

main().catch((error: unknown) => {
  console.error(`\nSnapshot build failed: ${describe(error)}`);
  console.error('No partial output was written for the failing dataset.');
  process.exitCode = 1;
});
