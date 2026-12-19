import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import type { ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import type { ExplainRequest, ExplainResponse, JargonLabel } from '../../shared/types';
import { translateHeader, translateHeaders } from '../../shared/jargonDictionary';
import { MAX_JARGON_HEADERS, buildDeterministicFallback, buildExplainerPayload, sanitizeExplainRequest } from '../../shared/explainPayload';
import { handleExplainCore, mergeJargonLabels, verifyAndGroundResponse, type BodyCarrierRequest } from '../../server/explainCore';
import {
  CSV_ERRORS,
  MAX_CSV_BYTES,
  importCsvBytes,
  importCsvFile,
  looksBinary,
  parseCsvText,
  parseDateValue,
  parseNumericCell,
} from '../datasets/csvImport';
import {
  buildCsvDataset,
  buildCsvSeries,
  csvPointLabel,
  csvRevealCutoff,
  samplePoints,
  type ParsedCsv,
} from '../datasets/csvDataset';
import { summarizeSeries } from '../utils/statsEngine';

const SAMPLE = readFileSync(resolve(process.cwd(), 'src/data/sample-messy.csv'), 'utf8');

/** Label text of a `labels` entry, whichever shape it has. */
const labelOf = (value: string | JargonLabel | undefined): string | undefined =>
  typeof value === 'string' ? value : value?.label;

const datasetFor = (csv: ParsedCsv, header = csv.numericHeaders[0]) =>
  buildCsvDataset(csv, buildCsvSeries(csv, translateHeaders(csv.headers)), header);

const jargonRequest = (csv: ParsedCsv): ExplainRequest =>
  buildExplainerPayload({
    kind: 'jargon',
    tier: 'explorer',
    dataset: datasetFor(csv),
    series: buildCsvSeries(csv, translateHeaders(csv.headers))[0],
    stats: summarizeSeries(buildCsvSeries(csv, translateHeaders(csv.headers))[0].points),
    phase: 'explore',
    jargonHeaders: { headers: csv.headers, sampleRows: csv.sampleRows },
  });

// ── Hard pre-checks ───────────────────────────────────────────────────────────────────────────

describe('CSV hard pre-checks', () => {
  it('rejects a renamed PNG (NUL bytes) as binary, whatever the file is called', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
    expect(looksBinary(png)).toBe(true);
    expect(() => importCsvBytes(png, 'renamed.csv')).toThrow(CSV_ERRORS.binary.message);

    const file = new File([png], 'disguised.png', { type: 'image/png' });
    await expect(importCsvFile(file)).rejects.toMatchObject({
      message: 'This looks like a binary file (e.g., an image), not a plain-text CSV.',
      hint: expect.any(String),
    });
  });

  it('rejects files whose first 4 KB are more than 20% control bytes even without a NUL', () => {
    const fill = (value: number, every = 1) => {
      const bytes = new Uint8Array(100);
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = i % every === 0 ? value : 0x41;
      return bytes;
    };
    expect(looksBinary(fill(0x01, 4))).toBe(true); // 25% control bytes
    expect(looksBinary(fill(0x01, 10))).toBe(false); // 10%: under the threshold

    // Tabs, line feeds and carriage returns are text, not control noise.
    expect(looksBinary(new TextEncoder().encode('a,b\r\n1,2\r\n\t3,4\r\n'))).toBe(false);
    // Multi-byte UTF-8 (é, °) is text too.
    expect(looksBinary(new TextEncoder().encode('city,temp\nSão Paulo,23°\n'))).toBe(false);
  });

  it('rejects empty and whitespace-only files', async () => {
    await expect(importCsvFile(new File([], 'empty.csv'))).rejects.toMatchObject({ message: CSV_ERRORS.empty.message });
    expect(() => parseCsvText('   \n\n  ', 'blank.csv')).toThrow(CSV_ERRORS.empty.message);
    expect(() => importCsvBytes(new Uint8Array(0), 'zero.csv')).toThrow(CSV_ERRORS.empty.message);
  });

  it('rejects files over 5 MB before touching the parser', async () => {
    const big = new Uint8Array(MAX_CSV_BYTES + 1);
    expect(() => importCsvBytes(big, 'big.csv')).toThrow('File is over 5 MB. Please upload a smaller CSV.');
    await expect(importCsvFile(new File([big], 'big.csv'))).rejects.toMatchObject({
      message: 'File is over 5 MB. Please upload a smaller CSV.',
    });
  });
});

// ── Parsing, cleaning and column detection ───────────────────────────────────────────────────

describe('CSV parsing and smart column detection', () => {
  it('parses a plain valid CSV into a year-x dataset with translated columns', () => {
    const csv = parseCsvText('year,temp_c,rain_mm\n2001,20.5,10\n2002,21.0,12\n2003,22.1,9\n', 'simple.csv');
    expect(csv.fileName).toBe('simple.csv');
    expect(csv.x).toEqual({ kind: 'year', header: 'year' });
    expect(csv.numericHeaders).toEqual(['temp_c', 'rain_mm']);
    expect(csv.cleanedCount).toBe(0);
    expect(csv.notices).toEqual([]);
    expect(csv.rows.map((row) => row.x)).toEqual([2001, 2002, 2003]);

    const dataset = datasetFor(csv);
    expect(dataset.kind).toBe('csv');
    expect(dataset.origin).toBe('upload');
    expect(dataset.xUnit).toBe('year');
    expect(dataset.startYear).toBe(2001);
    expect(dataset.endYear).toBe(2003);
    expect(dataset.activeSeriesId).toBe('temp_c');
    expect(dataset.series[0].meta).toMatchObject({ id: 'temp_c', label: 'Temperature', unit: '°C', rawLabel: 'temp_c' });
  });

  it('cleans the bundled sample-messy.csv: sentinels, the stray text cell, notice and auto-pins', () => {
    const csv = parseCsvText(SAMPLE, 'sample-messy.csv');
    expect(csv.headers).toEqual(['obs_year', 'pl_orbper', 'pl_rade', 'st_teff', 'T2M_MAX', 'co2', 'anom']);
    expect(csv.x).toEqual({ kind: 'year', header: 'obs_year' });
    expect(csv.numericHeaders).toEqual(['pl_orbper', 'pl_rade', 'st_teff', 'T2M_MAX', 'co2', 'anom']);
    expect(csv.rows).toHaveLength(45);
    expect(csv.cleanedCount).toBe(10);
    expect(csv.notices).toEqual(['Cleaned 10 missing/invalid rows.']);

    const at = (year: number) => csv.rows.find((row) => row.x === year)?.cells;
    expect(at(1985)?.anom).toBeNull(); // ***
    expect(at(1987)?.st_teff).toBeNull(); // -999
    expect(at(1991)?.['T2M_MAX']).toBeNull(); // N/A
    expect(at(1994)?.pl_rade).toBeNull(); // stray text "unknown"
    expect(at(1999)?.co2).toBeNull(); // blank
    expect(at(2009)?.co2).toBeNull(); // -999
    expect(at(2010)?.pl_orbper).toBeNull(); // -9999
    expect(at(2016)?.['T2M_MAX']).toBeNull(); // null
    expect(at(2020)?.anom).toBeNull(); // none
    // A genuine value next to the sentinels survives untouched.
    const raw1986 = SAMPLE.split('\n').find((line) => line.startsWith('1986,'))?.split(',')[6];
    expect(at(1986)?.anom).toBeCloseTo(Number(raw1986), 6);

    // Sample rows keep the raw text so the translator sees the real file.
    expect(csv.sampleRows).toHaveLength(3);
    expect(csv.sampleRows[0].obs_year).toBe('1981');

    const series = buildCsvSeries(csv, translateHeaders(csv.headers));
    const orbital = series.find((entry) => entry.meta.id === 'pl_orbper');
    expect(orbital?.points).toHaveLength(44);
    expect(orbital?.meta).toMatchObject({ label: 'Planet orbital period', unit: 'days' });

    const dataset = buildCsvDataset(csv, series, 'pl_orbper');
    expect(dataset.notices).toEqual(['Cleaned 10 missing/invalid rows.']);
    expect(dataset.pins.length).toBeGreaterThan(0);
    expect(dataset.pins.length).toBeLessThanOrEqual(3);
    expect(dataset.pins.every((pin) => pin.detected && pin.seriesId === 'pl_orbper' && pin.sourceUrl === '')).toBe(true);
    expect(dataset.pins[0].x).toBe(1998); // the planted 541.6-day spike
    expect(dataset.pins[0].summary).toContain('541.6 days');

    // Draw It First hides the last 40%: 27 of the 44 orbital-period points stay visible.
    const visible = orbital ? orbital.points.filter((point) => point.x <= dataset.revealCutoff).length : 0;
    expect(visible / 44).toBeCloseTo(0.6, 1);
    expect(dataset.revealCutoff).toBe(csvRevealCutoff(orbital?.points ?? []));
  });

  it('rejects files with fewer than 3 valid numeric rows', () => {
    expect(() => parseCsvText('year,temp\n2001,20\n2002,21\n', 'two.csv')).toThrow(CSV_ERRORS.tooFewRows.message);
    expect(() => parseCsvText('year,temp\n', 'header.csv')).toThrow('Found fewer than 3 valid numeric rows to plot.');
    expect(() => parseCsvText('name,note\na,b\nc,d\ne,f\n', 'text.csv')).toThrow(CSV_ERRORS.tooFewRows.message);
    // Three numeric cells, but two of them are sentinels.
    expect(() => parseCsvText('year,temp\n2001,20\n2002,-999\n2003,N/A\n', 'sparse.csv')).toThrow(CSV_ERRORS.tooFewRows.message);
  });

  it('handles a 55-column CSV cleanly and caps the jargon payload above it', () => {
    const header = ['year', ...Array.from({ length: 54 }, (_, i) => `col_${i + 1}`)];
    const lines = [header.join(',')];
    for (let year = 1990; year < 2000; year += 1) {
      lines.push([year, ...Array.from({ length: 54 }, (_, i) => String(((i * year) % 97) + (i === 7 ? 500 : 0)))].join(','));
    }
    const csv = parseCsvText(lines.join('\n'), 'wide.csv');
    expect(csv.headers).toHaveLength(55);
    expect(csv.numericHeaders).toHaveLength(54);

    const series = buildCsvSeries(csv, translateHeaders(csv.headers));
    const dataset = buildCsvDataset(csv, series, 'col_8');
    expect(dataset.series).toHaveLength(54);
    expect(dataset.activeSeriesId).toBe('col_8');
    expect(dataset.notices).toEqual([]);
    expect(Object.keys(translateHeaders(csv.headers))).toHaveLength(55);
    expect(MAX_JARGON_HEADERS).toBeGreaterThanOrEqual(55);
  });

  it('falls back to a 1-based row index when there is no time column and flags the birth-year pin', () => {
    const csv = parseCsvText('value_a,value_b\n3,10\n5,12\n7,11\n9,15\n', 'rows.csv');
    expect(csv.x).toEqual({ kind: 'index', header: null });
    expect(csv.rows.map((row) => row.x)).toEqual([1, 2, 3, 4]);

    const dataset = datasetFor(csv, 'value_a');
    expect(dataset.xUnit).toBe('index');
    expect(dataset.startYear).toBe(1);
    expect(dataset.endYear).toBe(4);
    expect(dataset.series[0].points).toEqual([{ x: 1, y: 3 }, { x: 2, y: 5 }, { x: 3, y: 7 }, { x: 4, y: 9 }]);
    expect(dataset.revealCutoff).toBe(2); // 2 visible, 2 hidden
    expect(csvPointLabel(3, 'index')).toBe('row 3');
  });

  it('ignores a "time" column that holds no dates or years', () => {
    const csv = parseCsvText('time,value\nnoon,1\nnoon,2\nnoon,3\nnoon,4\n', 'timeofday.csv');
    expect(csv.x.kind).toBe('index');
  });

  it('sorts a mostly-ordered year column and says so; a fully shuffled one falls back to row index', () => {
    const lines = ['year,value'];
    for (let year = 2001; year <= 2010; year += 1) lines.push(`${year === 2005 ? 2006 : year === 2006 ? 2005 : year},${year - 2000}`);
    const csv = parseCsvText(lines.join('\n'), 'mostly-sorted.csv');
    expect(csv.x).toEqual({ kind: 'year', header: 'year' });
    expect(csv.rows.map((row) => row.x)).toEqual([2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010]);
    expect(csv.rows[4].cells.value).toBe(6);
    expect(csv.notices).toEqual(['Rows sorted by year.']);

    const shuffled = parseCsvText('year,value\n2003,1\n2001,2\n2004,3\n2002,4\n', 'shuffled.csv');
    expect(shuffled.x).toEqual({ kind: 'index', header: null });
    expect(shuffled.notices).toEqual([]);
  });

  it('parses ISO dates into a decimal-year x axis', () => {
    const csv = parseCsvText('date,co2\n2020-01-01,414\n2021-06-15,416\n2022-03-20,418\n', 'dates.csv');
    expect(csv.x).toEqual({ kind: 'date', header: 'date' });
    expect(csv.rows[0].x).toBeCloseTo(2020, 5);
    expect(csv.rows[1].x).toBeGreaterThan(2021.45);
    expect(parseDateValue('2021-06-15')).toBeCloseTo(2021.455, 2);
    expect(parseDateValue('not a date')).toBeNull();
    expect(parseDateValue('2021-02-30')).toBeNull();
  });

  it('treats every sentinel as missing and still reads real numbers', () => {
    for (const sentinel of ['', ' ', 'na', 'N/A', 'nan', 'NaN', 'null', 'NULL', 'none', 'None', '***', '-999', '-9999', '-999.0']) {
      expect(parseNumericCell(sentinel), sentinel).toBeNull();
    }
    expect(parseNumericCell('1,234.5')).toBe(1234.5);
    expect(parseNumericCell('1.5')).toBe(1.5);
    expect(parseNumericCell('1e3')).toBe(1000);
    expect(parseNumericCell('-2.5')).toBe(-2.5);
    expect(parseNumericCell('0.108')).toBe(0.108); // one dot group is a decimal point
    expect(parseNumericCell('1.234.567')).toBe(1234567); // two dot groups are thousands
    expect(parseNumericCell('1.234,5', true)).toBe(1234.5);
    expect(parseNumericCell('oops')).toBeNull();
    expect(parseNumericCell('12%')).toBeNull();
    expect(parseNumericCell(undefined)).toBeNull();
  });

  it('decodes UTF-16 exports and de-duplicates blank or repeated headers', () => {
    // A real UTF-16LE buffer: BOM + "year,value\n2001,5\n…" with NUL high bytes.
    const text = 'year,value\n2001,5\n2002,6\n2003,7\n';
    const bytes = [0xff, 0xfe];
    for (let i = 0; i < text.length; i += 1) bytes.push(text.charCodeAt(i), 0);
    const csv = importCsvBytes(new Uint8Array(bytes), 'excel.csv');
    expect(csv.x.kind).toBe('year');
    expect(csv.rows).toHaveLength(3);

    const dupes = parseCsvText('value,,value,\n1,a,2,b\n3,c,4,d\n5,e,6,f\n', 'dupes.csv');
    expect(dupes.headers).toEqual(['value', 'Column 2', 'value (2)', 'Column 4']);
    expect(dupes.numericHeaders).toEqual(['value', 'value (2)']);
  });

  it('evenly samples very long series while keeping the first and last point', () => {
    const points = Array.from({ length: 10_000 }, (_, i) => ({ x: i + 1, y: i }));
    const sampled = samplePoints(points);
    expect(sampled.length).toBeLessThanOrEqual(2000);
    expect(sampled[0]).toEqual({ x: 1, y: 0 });
    expect(sampled[sampled.length - 1]).toEqual({ x: 10_000, y: 9999 });
  });
});

// ── Jargon dictionary (deterministic fallback) ───────────────────────────────────────────────

describe('jargon dictionary', () => {
  it('translates the mandated cryptic headers', () => {
    expect(translateHeader('T2M_MAX').label).toBe('Max temperature at 2 m');
    expect(translateHeader('pl_orbper').label).toBe('Planet orbital period');
    expect(translateHeader('pl_rade').label).toBe('Planet radius');
    expect(translateHeader('st_teff').label).toBe('Star temperature');
    expect(translateHeader('co2').label).toBe('CO₂');
    expect(translateHeader('anom').label).toBe('Anomaly');
  });

  it('degrades unknown headers to Title Case and composes known tokens', () => {
    expect(translateHeader('foo_bar').label).toBe('Foo Bar');
    expect(translateHeader('sea_ice_extent').label).toBe('Sea Ice Extent');
    expect(translateHeader('wind_speed_kmh')).toEqual({ label: 'Wind Speed', unit: 'km/h' });
    expect(translateHeader('temp_c')).toEqual({ label: 'Temperature', unit: '°C' });
    expect(translateHeader('obsYear').label).toBe('Observation Year');
    expect(translateHeader('  ').label).toBe('Column');
  });

  it('only infers units when the header makes them certain', () => {
    expect(translateHeader('pl_orbper').unit).toBe('days');
    expect(translateHeader('pl_rade').unit).toBe('Earth radii');
    expect(translateHeader('st_teff').unit).toBe('K');
    expect(translateHeader('T2M_MAX').unit).toBe('°C');
    expect(translateHeader('co2').unit).toBe('ppm');
    expect(translateHeader('mystery_column').unit).toBeUndefined();
  });
});

// ── Jargon request/response contract (shared + server) ───────────────────────────────────────

describe('jargon translator contract', () => {
  const csv = parseCsvText(SAMPLE, 'sample-messy.csv');
  const req = jargonRequest(csv);

  it('builds a jargon payload with headers and 3 object sample rows, sanitized server-side', () => {
    expect(req.kind).toBe('jargon');
    expect(req.jargonHeaders?.headers).toEqual(csv.headers);
    expect(req.jargonHeaders?.sampleRows).toHaveLength(3);
    expect(req.jargonHeaders?.sampleRows[4]).toBeUndefined();

    const sanitized = sanitizeExplainRequest(
      JSON.parse(
        JSON.stringify({
          ...req,
          jargonHeaders: {
            headers: [...csv.headers, '', 42, '   ', csv.headers[0]],
            sampleRows: [{ obs_year: '1981', pl_rade: 'x'.repeat(80), junk: 'drop me' }, 'not a row', null],
          },
        }),
      ),
    );
    expect(sanitized?.jargonHeaders?.headers).toEqual(csv.headers); // blanks, non-strings and repeats dropped
    expect(sanitized?.jargonHeaders?.sampleRows).toHaveLength(1);
    expect(sanitized?.jargonHeaders?.sampleRows[0].pl_rade).toHaveLength(40);
    expect(sanitized?.jargonHeaders?.sampleRows[0]).not.toHaveProperty('junk');
  });

  it('falls back to dictionary labels deterministically (object shape for jargonHeaders, strings for legacy jargon)', () => {
    const fallback = buildDeterministicFallback(req);
    expect(fallback.source).toBe('fallback');
    expect(fallback.labels?.T2M_MAX).toEqual({ label: 'Max temperature at 2 m', unit: '°C' });
    expect(labelOf(fallback.labels?.pl_orbper)).toBe('Planet orbital period');
    expect(Object.keys(fallback.labels ?? {})).toEqual(csv.headers);
    expect(fallback.bullets[0]).toBe('obs_year → Observation year');

    const legacy = buildDeterministicFallback({
      ...req,
      jargonHeaders: undefined,
      jargon: { headers: ['pl_rade'], sampleRows: [['1.2']] },
    });
    expect(legacy.labels).toEqual({ pl_rade: 'Planet radius' });
  });

  it('merges valid AI labels, repairs the rest from the dictionary, and never lets a guess override a known unit', () => {
    const parsed = {
      headline: 'Plain-English column labels',
      bullets: ['T2M_MAX is the hottest part of the day.', 'pl_orbper is how long a planet takes to go round its star.'],
      labels: {
        T2M_MAX: { label: 'Hottest daytime temperature', unit: 'K' }, // wrong unit → dictionary °C wins
        pl_orbper: 'Year length of the orbit', // bare string is accepted
        pl_rade: { label: '' }, // empty → dictionary
        st_teff: { label: 'x'.repeat(80) }, // too long → dictionary
        co2: { label: '<script>alert(1)</script>' }, // markup → dictionary
        unknown_header: { label: 'Should be ignored' },
      },
    };
    const { labels, aiCount } = mergeJargonLabels(parsed, req);
    expect(aiCount).toBe(2);
    expect(labels.T2M_MAX).toEqual({ label: 'Hottest daytime temperature', unit: '°C' });
    expect(labels.pl_orbper).toEqual({ label: 'Year length of the orbit', unit: 'days' });
    expect(labels.pl_rade.label).toBe('Planet radius');
    expect(labels.st_teff.label).toBe('Star temperature');
    expect(labels.co2.label).toBe('CO₂');
    expect(labels).not.toHaveProperty('unknown_header');
  });

  it('keeps the model unit only where the dictionary has none', () => {
    const { labels } = mergeJargonLabels({ labels: { obs_year: { label: 'Discovery year', unit: 'yr' } } }, req);
    expect(labels.obs_year).toEqual({ label: 'Discovery year', unit: 'yr' });
  });

  it('returns the grounded AI response with labels, and falls back wholly when the model ignores the labels format', () => {
    const good = verifyAndGroundResponse(
      JSON.stringify({
        headline: 'Plain-English column labels',
        bullets: ['T2M_MAX is the hottest part of the day.', 'st_teff is how hot the host star is.'],
        labels: { T2M_MAX: { label: 'Hottest daytime temperature' }, st_teff: { label: 'Host star heat' } },
      }),
      req,
    );
    expect(good.source).toBe('ai');
    expect(good.labels?.T2M_MAX).toEqual({ label: 'Hottest daytime temperature', unit: '°C' });
    expect(good.labels?.pl_rade).toEqual({ label: 'Planet radius', unit: 'Earth radii' });

    const noLabels = verifyAndGroundResponse(JSON.stringify({ headline: 'Labels', bullets: ['Nothing here.'] }), req);
    expect(noLabels.source).toBe('fallback');
    expect(labelOf(noLabels.labels?.pl_rade)).toBe('Planet radius');

    // An invented number in a bullet is swapped for the template bullet, as with every other kind.
    const invented = verifyAndGroundResponse(
      JSON.stringify({
        headline: 'Plain-English column labels',
        bullets: ['T2M_MAX reached 87 degrees in this file.', 'st_teff is how hot the host star is.'],
        labels: { T2M_MAX: { label: 'Hottest daytime temperature' } },
      }),
      req,
    );
    expect(invented.source).toBe('ai');
    expect(invented.bullets[0]).not.toContain('87');
  });
});

// ── Handler end to end ────────────────────────────────────────────────────────────────────────

function mockRequest(body: string): BodyCarrierRequest {
  const req = Readable.from([Buffer.from(body, 'utf8')]) as unknown as BodyCarrierRequest;
  req.method = 'POST';
  req.headers = { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(body)) };
  return req;
}

function mockResponse() {
  let status = 200;
  let raw = '';
  const res = {
    get statusCode() {
      return status;
    },
    set statusCode(value: number) {
      status = value;
    },
    setHeader() {},
    end(chunk?: string) {
      if (chunk) raw += chunk;
    },
  } as unknown as ServerResponse;
  return { res, status: () => status, json: <T>() => JSON.parse(raw) as T };
}

describe('POST /api/explain with kind = jargon', () => {
  const csv = parseCsvText(SAMPLE, 'sample-messy.csv');
  const body = JSON.stringify(jargonRequest(csv));

  it('answers with dictionary labels and source fallback when no key is configured', async () => {
    const saved = process.env.LLM_API_KEY;
    delete process.env.LLM_API_KEY;
    try {
      const mock = mockResponse();
      await handleExplainCore(mockRequest(body), mock.res, {});
      expect(mock.status()).toBe(200);
      const json = mock.json<ExplainResponse>();
      expect(json.source).toBe('fallback');
      expect(json.labels?.pl_orbper).toEqual({ label: 'Planet orbital period', unit: 'days' });
    } finally {
      if (saved !== undefined) process.env.LLM_API_KEY = saved;
    }
  });

  it('asks Gemini for labels and returns the merged, validated set with source ai', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: '```json\n' +
                  JSON.stringify({
                    headline: 'Plain-English column labels',
                    bullets: ['pl_rade is how big the planet is compared with Earth.'],
                    labels: { pl_rade: { label: 'Planet size compared with Earth' }, anom: { label: 'Temperature change from normal' } },
                  }) +
                  '\n```',
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const mock = mockResponse();
    // The bridge URL is spelled out: the code default is now the native Gemini API.
    await handleExplainCore(mockRequest(body), mock.res, {
      apiKey: 'test-key',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      fetchImpl,
    });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    // The chat-completions body carries our sanitized request as the user message.
    const chatBody = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, { body: string }])[1].body));
    const sent = JSON.parse(chatBody.messages[1].content);
    expect(sent.kind).toBe('jargon');
    expect(sent.jargonHeaders.headers).toEqual(csv.headers);
    expect(sent.jargonHeaders.sampleRows[0]['T2M_MAX']).toBe('33.8');
    expect(chatBody.messages[0].content).toContain('"labels"'); // the system prompt asks for the labels object
    expect(JSON.stringify(sent)).not.toContain('sampleRows":[['); // object rows, never the legacy shape

    const json = mock.json<ExplainResponse>();
    expect(mock.status()).toBe(200);
    expect(json.source).toBe('ai');
    expect(json.labels?.pl_rade).toEqual({ label: 'Planet size compared with Earth', unit: 'Earth radii' });
    expect(json.labels?.anom).toEqual({ label: 'Temperature change from normal' });
    expect(json.labels?.st_teff).toEqual({ label: 'Star temperature', unit: 'K' });
    expect(Object.keys(json.labels ?? {})).toEqual(csv.headers);
  });

  it('sends the same labels request natively (x-goog-api-key, no bearer) for an AQ. key', async () => {
    const fetchImpl = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      headline: 'Plain-English column labels',
                      bullets: ['pl_rade is how big the planet is compared with Earth.'],
                      labels: { pl_rade: { label: 'Planet size compared with Earth' } },
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const mock = mockResponse();
    await handleExplainCore(mockRequest(body), mock.res, { apiKey: 'AQ.unit-test-key', fetchImpl });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, { headers: Record<string, string>; body: string }];
    expect(url).toMatch(/^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\/[^/:]+:generateContent$/);
    expect(init.headers['x-goog-api-key']).toBe('AQ.unit-test-key');
    expect(init.headers.Authorization).toBeUndefined();
    const nativeBody = JSON.parse(init.body);
    expect(nativeBody.systemInstruction.parts[0].text).toContain('"labels"');
    expect(JSON.parse(nativeBody.contents[0].parts[0].text).jargonHeaders.headers).toEqual(csv.headers);

    const json = mock.json<ExplainResponse>();
    expect(mock.status()).toBe(200);
    expect(json.source).toBe('ai');
    expect(json.labels?.pl_rade).toEqual({ label: 'Planet size compared with Earth', unit: 'Earth radii' });
  });
});
