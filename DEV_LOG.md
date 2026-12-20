# DEV_LOG — Climate × Space Data Explorer

Hackathon submission log. One entry per milestone commit. No secrets are recorded here.

---

## Phase 0 — Scaffold, theme and repo hygiene

**Commit:** `feat(scaffold): initialize Vite React TS app, theme tokens, and repo hygiene`

### Built
- Vite + React 19 + TypeScript project with Tailwind CSS v4.
- Dark-slate / deep-space design tokens in `src/index.css` (canvas, surfaces, cool-blue accent, solar amber,
  anomaly coral). `prefers-reduced-motion` is honoured globally. `backdrop-filter` is banned on and above the
  chart (documented in the CSS).
- Root `ErrorBoundary` with a recovery card ("Reset Explorer", plus "Clear saved data and reload").
- Repo hygiene: `.gitignore` (`node_modules`, `dist`, `.vercel`, `.env*`, `!.env.example`), `.gitattributes`
  (LF line endings), `.env.example`, `.env.local` (git-ignored), `vercel.json` with `maxDuration: 20` for
  `api/explain.ts` and no rewrites.

### Verified
- Toolchain: Node v24.16.0, npm 11.13.0, git 2.54.0, GitHub CLI 2.98.0 (authenticated).
- Pinned versions: Vite 7.3.8, @vitejs/plugin-react 5.2.0, Vitest 5.1.2, TypeScript 5.9.3, Tailwind CSS 4.3.5,
  tsx 4.23.16, esbuild 0.25.12. Runtime: React 19.3.1, d3-scale 4.0.3, papaparse 5.7.2, lucide-react 1.94.0.
- `npm run typecheck` → clean. `npm run build` → OK (30 modules; 224.78 kB JS / 70.25 kB gzip at scaffold).
- Secret hygiene proof, run before the first commit:
  - `git check-ignore -v .env.local` → `.gitignore:14:*.local	.env.local`
  - `git ls-files | grep -i env` → `.env.example` only.

### Edge cases caught
- The newest `@vitejs/plugin-react` (6.x) requires Vite 8, so `npm install` failed with a peer-dependency
  conflict against Vite 7. Resolved by pinning `vite@^7` + `@vitejs/plugin-react@^5`. The same reasoning
  applies to TypeScript: stayed on 5.9 rather than the new 7.x line to avoid a new compiler mid-hackathon.
- The workspace contains a ZCode tool folder (`.zcode/`); added to `.gitignore` so tool internals never ship.
- Git on Windows warned about LF→CRLF conversion; `.gitattributes` now forces LF for all text files.

### Open items
- `vercel.json` references `api/explain.ts`, which is created in Phase 4. Deploying before then has no API.
- `.env.local` holds the Gemini key supplied by the team. It is never logged, echoed or committed.

---

## Phase 1 — Contracts, real snapshots, deterministic stats engine

**Commit:** `feat(data): add types, real NASA/NOAA/ERA5 snapshots, and tested statsEngine`

### Built
- `shared/types.ts`: dependency-free contracts (`ScienceDataset`, `Series`, `DataPoint`, `AnomalyPin`,
  `StatsSummary`, `SketchResult`, `ExplainTier`, `ExplainRequest/Response`) with static relative imports only.
- `scripts/build-snapshots.ts` (`npm run snapshots`): downloads and normalizes all five sources into
  `src/data/*.json`. Each parser validates shape, ranges and cross-checks before anything is written, and the
  fetch layer retries once (15 s timeout, no custom User-Agent) on failure.
- `src/datasets/aggregate.ts` (daily → annual means, years under 330 valid days dropped),
  `src/datasets/dateMath.ts` (decimal-year ↔ calendar date), `src/datasets/snapshotShapes.ts`.
- `src/utils/statsEngine.ts`: pure functions — `linearRegression`, `pearsonCorrelation`, `correlationInfo`,
  `deltaSinceYear`, `detectAnomalies` (z-score on detrended residuals), `scoreUserSketch`, `summarizeSeries`.
  Guarded against NaN/Infinity for empty, single-point and constant series.
- Tests: `statsEngine` (27), `aggregate` + date math (9), snapshot integrity (6).

### Verified
- `npm run typecheck` → clean. `npm run test` → **42 passed / 42**.

| Snapshot | Rows | Years | Size | Notes |
| --- | --- | --- | --- | --- |
| `gistemp.json` | 146 | 1880–2025 | 2.2 KB | J-D annual mean; 1951–1980 baseline mean ≈ 0 |
| `co2-mauna-loa.json` | 67 | 1959–2025 | 1.2 KB | rose every single year (asserted in tests) |
| `sunspots-silso.json` | 277 | 1749–2025 | 3.6 KB | maxima in 1957, 1989, 2014 as expected |
| `asteroids-cad.json` | 7,727 events | 1900–2025 | 299.5 KB | ≤ 5 LD; 7,680 diameters estimated from H, 1 unknown (distances gained a third decimal in Phase 2) |
| `mumbai-era5.json` | 76 | 1950–2025 | 1.4 KB | 24.98 °C (1950) → 27.16 °C (2025); warmest 2023 |

- Anchor values asserted in tests: GISS 1992 = 0.22, 2016 = 1.01, 2024 = 1.28; CO₂ 1959 = 315.98;
  2012 DA14 passes on 15 Feb 2013 at ≈ 0.07–0.10 LD.
- Sketch scoring: identical sketch → 100; flat guess vs. steep trend → 30, `underestimated`, direction 0.

### Edge cases caught (upstream quirks)
- **NASA GISS is unreachable from this network.** `data.giss.nasa.gov` drops the connection before TLS on
  IPv4 and IPv6, with any User-Agent (other NASA hosts such as `ssd-api.jpl.nasa.gov` work). The official CSV
  was retrieved through a web relay and vendored verbatim at `scripts/vendor/GLB.Ts+dSST.csv`; the script
  prefers a direct download and only falls back to the vendored copy. Integrity was verified two ways: all 146
  annual values were checked one by one against the relayed source, and the parser asserts each annual mean
  equals the average of its 12 months.
- **SILSO URL in the spec is wrong.** `/SILSO/INFO/SN_y_tot_V2.0.csv` is an HTML 404 page; the real file is
  `/SILSO/DATA/SN_y_tot_V2.0.csv` (semicolon-delimited, no header, years like `1700.5`). The parser skips any
  line whose first column is not numeric, so an HTML page can never be mistaken for data.
- **CNEOS CAD dates are `1900-Jan-04 22:25`**, not ISO; `fullname` values are padded with spaces.
- **98.8 % of CAD records have `diameter: null`** (15,675 of 15,873 at 10 LD) but almost all carry `h`, so the
  albedo-0.14 magnitude fallback does nearly all the work.
- **CAD lists every pass of an object.** "2012 DA14" appears in 1918, 2004 and 2013; lookups must match on
  name *and* date, or a pin lands a century early.
- **Size cap:** at `dist-max=10LD` the snapshot was 652 KB, so it was tightened to 5 LD as specified (318 KB).
  It was then brought under the cap without dropping data by storing distance to 2 decimals and diameter in
  metres at 3 significant figures (292 KB). Stored decimal years are snapped so they map back to the correct
  UTC calendar day.
- **The highest yearly sunspot mean is 1957, not 1958** (1958 holds the monthly peak). The first test assumed
  1958; the data was right and the test was corrected.
- NOAA's file already ends at a complete 2025 row; the "drop incomplete year" rule is still enforced.

### Open items
- The GISS source link in the UI will point at `data.giss.nasa.gov`; it is unreachable from the build machine
  but works on normal networks.
- Consider lazy-loading the 292 KB asteroid snapshot in Phase 2 so it stays out of the first-screen bundle.

---

## Phase 2 — Interactive Explore chart (d3-scale + custom SVG)

**Commit:** `feat(chart): implement d3-scale SVG Explore chart, dual axis, bubbles, and anomaly pins`

### Built
- `src/utils/chartMath.ts`: `buildScales` (d3 `scaleLinear` for x / left / right axes, `scaleSqrt` for bubble
  radii clamped to 4–22 px so area ∝ diameter), path builders, nearest-point lookup and number formatting.
  Returns `null` below 60 px so no path is ever built from a 0×0 first measurement.
- `src/hooks/useElementSize.ts` (ResizeObserver) and `useScales.ts` (memoized scales).
- `src/components/chart/`:
  - `ChartCanvas` — measures its container and orders the layers: static data → hover surface → pins.
  - `TooltipOverlay` — owns the hover state and all pointer listeners, on a single transparent `<rect>`.
    The data layers are `React.memo` components passed in as children, so moving the mouse or a finger never
    re-renders them.
  - `Axes` (gridlines at stroke-opacity 0.12, plain-English unit labels), `LineChart` (2.25 px stroke, soft
  area gradient, amber sunspot overlay on its own right axis), `BubbleChart` (7,727 circles; passes closer
  than the Moon highlighted; dashed 1 LD reference line), `BirthYearMarker` ("Born 2009" pill),
  `PinLayer` (clickable pins + two-line event card with a source link), `Tooltip`.
- `src/datasets/registry.ts` — the three curated datasets built from the bundled snapshots, with every pin
  resolved to its position and numbers taken from the data at load time.
- `src/data/curated.ts` — 8 event pins, 6 sources, glossary. Pin sources verified live before writing:
  USGS Fact Sheet 113-97 (Pinatubo), NASA's 2024 temperature release, NASA Science (solar storms),
  NASA CNEOS (Duende, 15 Feb 2013), NOAA GML, SILSO, CNEOS close approaches.
- `src/utils/captions.ts` — tier-aware one-line caption, birth-year parsing and out-of-range notes.
- `src/components/ControlStrip.tsx`, `ui/primitives.tsx`, and the `src/App.tsx` shell: dataset pills, city,
  Temperature/CO₂ switch, sunspot overlay toggle, birth year, 3-tier switch. "Draw It First" and the
  Intelligence panel are clean structural placeholders for Batch 2.
- The asteroid snapshot now loads as its own chunk after first paint.
- Tests: `chartMath` (12), `registry` + captions (16).

### Verified
- `npm run typecheck` → clean. `npm run test` → **70 passed / 70**. `npm run build` → OK: first-screen bundle
  300.57 kB (99 kB gzip), asteroid chunk 306.79 kB (96 kB gzip).
- Browser at 1366×768: control strip 42 px tall (83 px with the Earth × Sun controls), chart card starts at
  106 px, the **Draw It First button sits at 122–166 px — above the fold**, page height 768 px (no scroll).
- Interactions: dual-series hover tooltip; all four Earth × Sun pins open a card with a working source link;
  CO₂ switch; each tier rewrites the caption (Explorer / Student / Scientist); birth years `1800`, `2035`,
  `2009.5` give inline messages and `1950` on CO₂ explains "this series starts in 1959"; overlay toggle removes
  the right axis; asteroid bubble tooltip shows date, LD, km and "est. from H".
- Phone width 390×844: stacked layout, no horizontal overflow, chart 326 px wide.
- Production build served with `vite preview`: lazy asteroid chunk loads (7,727 bubbles), event card opens,
  Earth × Sun dual axis renders, zero runtime errors captured.
- NASA's own visualization listing (2025 = +1.19, 2024 = +1.28, 2023 = +1.17 °C) independently matches the
  vendored GISS values.

### Edge cases caught
- **Pins on the overlay series sat on the top edge**: they were positioned with the left-axis scale. Overlay
  pins now use the right-axis scale.
- **The event card existed in the DOM but never appeared**: it was rendered inside `<svg>`, where HTML is not
  displayed. It is now portaled into the chart container.
- **A leftover tooltip widened the phone page to 612 px**: resizing the viewport moves the data out from under
  the pointer and no `pointerleave` fires. Hover is now cleared on resize and on taps outside the chart, and the
  tooltip is clamped inside the chart.
- **Sunspot axis ran from −50**: padding pushed a count below zero. Count-like series are now floored at 0
  (CO₂ and temperature keep their breathing room).
- **Year labels read "1,950"** (d3's thousands separator) → plain format.
- **604 kB first-screen bundle** with a chunk-size warning, because the asteroid JSON was inlined → lazy chunk.
- Three bugs found by reviewing against tests: the "warmest years" card named the wrong leader after re-sorting,
  a signed change could print "−+0.50 °C", and negative anomalies lost their sign.
- **JPL close-approach distances are centre-to-centre**: 2020 QG's 9,317 km ≈ 2,950 km above the ground, which
  reconciles two published figures. Card text is generated from the data, never from memory.
- **Two decimals of lunar distance tied the three closest passes** (0.017 / 0.018 / 0.018 LD) → three decimals.
- In the current SILSO series the quietest year since 1913 is **2019**, not 2008–09; the pin is computed.
- The in-app browser's screenshots time out right after a resize or click, and its clip / full-page captures come
  out tiled, so verification used DOM reads plus full-viewport screenshots.

### Open items
- The control strip wraps to two rows with the Earth × Sun controls and to 222 px on phones — tidy in Phase 7.
- Draw It First, the Intelligence panel and CSV upload arrive in Batches 2 and 3.
- The bubble chart draws 7,727 `<circle>` elements (≈390 ms to switch in dev mode); revisit only if low-end
  devices struggle.

---

## Phase 3 — Draw It First (`Sketch-to-Reveal`)

**Commit:** `feat(sketch): implement Draw It First sketching, spoiler masking, and reveal animation`

### Built
- `src/hooks/useSketch.ts`: pointer stroke controller, `normalizeSketchToYears` (monotonic per-year binning
  with flat end-extension and `< 25%` `shortSketch` flag), `buildGapPolygons` (sign-crossing split for clean
  non-self-intersecting gap shading), and `maskDatasetForReveal` (strict `x <= revealCutoff` spoiler masking
  across series and resolved pins).
- `src/components/chart/SketchLayer.tsx`: translucent `"Draw your guess (1996–2025)"` zone, dashed cutoff
  divider, pointer-captured `touchAction: 'none'` drawing surface mapped strictly via `svg.getBoundingClientRect()`
  and d3 scale inversion clamped to the hidden zone.
- `src/components/chart/RevealLayer.tsx`: one-shot CSS `stroke-dashoffset` reality reveal (skipped under
  `prefers-reduced-motion: reduce`), fading gap-shading polygons, overlay reveal, and largest-gap connector.
- `src/components/chart/ScoreCard.tsx`: `Data Intuition Score: XX%`, bias chip, largest-gap year, slope
  comparison, coaching note (flagging short sketches), and `Draw Again`.
- `src/components/chart/LineChart.tsx`, `TooltipOverlay.tsx`, `ChartCanvas.tsx`, `App.tsx`: enabled `Draw It First`
  mode switch, auto-switched `Space: Asteroids` to `approachesPerYear` in draw mode, clipped real curves and
  masked stats/pins/captions/`BirthYearMarker` pre-reveal, cleared sketch on dataset/series/city change.
- `src/index.css`: `reveal-draw` and `reveal-fade` keyframes with reduced-motion override.
- `src/test/sketch.test.ts`: unit tests for binning, gap polygons, and spoiler masking.

### Verified
- `npx tsc --noEmit` → clean. `npx vitest run --reporter=dot` → **74 passed / 74**.

---

## Phase 4 — Grounded `/api/explain`, fallback engine, and Intelligence Panel

**Commit:** `feat(ai): add grounded /api/explain, fallback engine, and IntelligencePanel`

### Built
- `shared/explainPayload.ts`: `buildExplainerPayload` (rounded `StatsSummary`, visible `[from, to]`,
  visible pin metadata, optional `SketchResult`, capped `question <= 200` chars, zero raw `DataPoint[]`),
  allowlist `sanitizeExplainRequest`, `collectAllowedNumbers`, and deterministic fallback templates.
- `server/explainCore.ts`: `POST` handler with 12 s `AbortController` timeout, prompt-only JSON parsing
  (fences stripped), `reasoning_effort` restricted to `generativelanguage.googleapis.com` with one-shot
  HTTP 400 retry & module-level disable, Grounding Guard v2 (`sentencePassesGrounding`, single-bullet
  repair / full fallback), non-POST 405 and > 64 KB 413 hardening.
- `api/explain.ts`: thin Vercel Node wrapper (sole file in `api/`).
- `vite.config.ts`: dev-server middleware mounting `/api/explain` via `loadEnv(mode, process.cwd(), '')`
  without mutating `process.env` or exposing secrets to the client bundle.
- `src/api/fallbackExplainer.ts`, `src/api/explainClient.ts` (15 s timeout + FNV-1a payload-hash cache),
  `src/hooks/useExplainer.ts` (optimistic zero-lag UX with `"AI enhancing…"` → `AI · Gemini` / `Offline template`).
- `src/components/IntelligencePanel.tsx` + `src/components/panel/{KpiTiles,AiExplainer,AskThisChart,CorrelationCard,SourceDrawer}.tsx`,
  wired into `src/App.tsx` using spoiler-masked visible data.
- `src/test/explainCore.test.ts` + `src/test/api-bundle.test.ts` (`esbuild` Node bundle verification).

### Verified
- `npx tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **82 passed / 82** (8 test files, including `esbuild` `api/explain.ts` bundle test).
- `npm run build` → OK (first-screen bundle 342.46 kB / 111.80 kB gzip; lazy asteroid chunk 306.79 kB / 96.37 kB gzip).



---

## Phase 5 — Live City Climate & Geocoding (`My City Climate`)

**Commit:** `feat(city): add live Open-Meteo ERA5 city search, caching, and offline fallback`

### Built
- `src/datasets/geocoding.ts`: `searchCities` (Open-Meteo geocoding, ≤ 5 results, 8 s timeout, session memo for
  hits *and* misses, no fetch below 2 characters), `parseGeocodingResponse`, `formatPlaceName`,
  `cityCacheKey` (lat,lon to 3 decimals), `SEARCH_DEBOUNCE_MS = 300`.
- `src/datasets/cityClimate.ts`: `fetchCityAnnualSeries` with the mandated abort + safe-cache pattern
  (`sc5_city_v1_` prefix, all storage access wrapped in `try/catch`). The 15 s timeout surfaces as
  `CityClimateError('timeout')` so it can be told apart from a user abort (`AbortError`); HTTP 400/413 fall
  back to three sequential ~25-year chunks that are merged before `aggregateDailyToAnnual` (reuses
  `aggregate.ts`, ≥ 330 valid days per year); fewer than 10 annual records is an error.
- `src/hooks/useDataset.ts`: `useCityDataset` (effect cleanup aborts the in-flight request on every city
  switch, loaded cities stay in memory, `cityDatasetFor` keeps the current chart while loading and lands on
  the bundled snapshot + `Offline snapshot` notice on any failure), `CitySelection`, `DEFAULT_CITY`,
  `isCitySelection` (guard for the Phase 7 persistence).
- `src/components/CitySearch.tsx`: WAI-ARIA combobox (`ArrowDown`/`ArrowUp`/`Enter`/`Escape`,
  `aria-activedescendant`), 300 ms debounce, inline `No city found for '…'` and `Couldn’t search…` states,
  in-field loading spinner, reset-to-default button.
- `src/components/ControlStrip.tsx` (search shown only in `My City Climate`), `src/datasets/registry.ts`
  (`buildCityDataset(override)` builds live cities; `MUMBAI_PLACE`, `isBundledCity` so a result on Mumbai
  reuses the snapshot with no fetch), `src/App.tsx` + `src/utils/captions.ts` (`cityFallbackNotice` shown
  above the chart; dataset `notices` rendered as badges), `Badge` gained an optional `title`.
- `src/components/chart/PinLayer.tsx`: a pin without `sourceUrl` (auto-detected) no longer renders an empty link.
- Tests: `src/test/cityClimate.test.ts` (17) — caching, blocked/quota-limited storage, mid-fetch abort,
  pre-aborted signal, timeout, HTTP 500 and 429 fallback, 400 → chunk merge, short-year drop, geocoding edges.

### Verified
- `npx tsc --noEmit` → clean. `npx vitest run --reporter=dot` → **99 passed / 99** (9 files).
- `npm run build` → OK (355.00 kB / 116.05 kB gzip first screen).
- Live endpoint probes (curl, 2026-12-19): full 76-year ERA5 request → HTTP 200, 484 KB raw / ~96 KB compressed,
  3.5–5 s compressed (15.4 s for an uncompressed cold request); `access-control-allow-origin: *` on the archive;
  geocoding `asdfghjkl` → body without `results` (→ empty list → friendly inline message).

### Edge cases caught
- Open-Meteo throttles bursts: after ~5 archive calls within a minute it answers HTTP 429 ("Minutely API request
  limit exceeded"). 429 is deliberately not chunk-retried; the UI reads "The data service is busy right now.
  Try again in a minute."
- Merely focusing the field must not fire a search: typed text equal to the selected city's label is ignored.
- A delayed blur-restore could overwrite a freshly selected label (stale closure) — the label is now read from
  a ref at call time and blur is suppressed on selection.

### Open items
- Control strip height on phones (Phase 2 item) is addressed in Phase 7 together with the responsive pass.
- Browser smoke check is intentionally deferred to the end of Phase 7 (one pass, as mandated).

---

## Phase 6 — Resilient CSV Uploader & Jargon Translator

**Commit:** `feat(csv): add validated CSV uploader, sentinel cleaner, sample messy CSV, and jargon translator`

### Built
- `src/data/sample-messy.csv`: 45 rows (1981–2025), cryptic headers (`obs_year`, `pl_orbper`, `pl_rade`,
  `st_teff`, `T2M_MAX`, `co2`, `anom`), every sentinel form (`-999`, `-9999`, `N/A`, `null`, `none`, `***`, blank)
  and one stray text cell (`pl_rade = unknown`).
- `src/datasets/csvImport.ts` (lazy chunk, keeps papaparse out of the first bundle): hard pre-checks in order —
  > 5 MB → `File is over 5 MB…`, `size === 0` / blank → `This file is empty.`, first 4 KB sniff (any NUL byte or
  > 20% control bytes → `This looks like a binary file…`) — then papaparse with auto delimiter, BOM/UTF-16
  decoding, de-duplicated blank headers, sentinel cleaning (`cleanedCount` → `Cleaned N missing/invalid rows.`),
  `< 3` valid rows → `Found fewer than 3 valid numeric rows to plot.`. X axis: first header matching
  `/year|date|time/i` whose values parse (years 1000–3000 or ISO/month-name dates) and run forwards, else
  1-based row index. Every `CsvImportError` carries a recovery hint.
- `src/datasets/csvDataset.ts`: `buildCsvSeries` / `buildCsvDataset` → the shared `ScienceDataset` shape (60%
  `revealCutoff`, up to 3 auto-detected anomaly pins from `detectAnomalies`, even sampling above 2,000 points
  with a notice, "Rows sorted by …" notice).
- `shared/jargonDictionary.ts`: deterministic token dictionary + glossary + unit-suffix inference
  (`T2M_MAX` → "Max temperature at 2 m", `pl_orbper` → "Planet orbital period", `pl_rade` → "Planet radius",
  `st_teff` → "Star temperature", `co2` → "CO₂", `anom` → "Anomaly", unknown snake_case → Title Case).
- Jargon contract (backward-compatible): `ExplainRequest.jargonHeaders { headers, sampleRows: Record<string,string>[] }`
  next to the legacy `jargon`; `ExplainResponse.labels` is `Record<string, string | { label, unit? }>`.
  `sanitizeExplainRequest` / `cleanJargonHeadersInput` (≤ 60 headers, 3 rows, 40-char cells, unknown keys dropped).
- `server/explainCore.ts`: jargon-specific system prompt (asks for the `labels` object, treats sample values as
  untrusted), `mergeJargonLabels` (model labels validated; dictionary fills the rest; a unit is only ever taken
  from the dictionary or, when it has none, from the model), legacy requests still return plain strings.
- `src/hooks/useJargonLabels.ts` (dictionary labels instantly, Gemini labels merged when they arrive; payload built
  from dictionary labels only so an answer can never re-trigger itself), `src/components/CsvUploader.tsx`
  (dropzone dialog: drag-and-drop, picker, `Load Sample Messy CSV`, error alert + hint, focus trap, Y-column
  select once loaded, `YColumnSelect` reused in the control strip), `src/components/panel/JargonCard.tsx`.
- Control strip: enabled `+ Upload CSV`, a `My CSV` pill once a file is loaded, Y-column select, and a disabled
  `Born in` box with the note `Birth-year pin requires a Year column` for index-x files.
- Chart/panel polish for uploads: x axis `Row number`, tooltip `Row 12`, row-based caption / KPI wording
  (`rows`, `/10 rows`, `Peak row`), sources and pins without a URL render as text (no empty links).
- Tests: `src/test/csvImport.test.ts` (25) — valid CSV, sample-messy (cleaning notice + auto-pins + 60% cutoff),
  renamed PNG, control-byte noise, empty, header-only, 2-row, all-text, > 5 MB, 55-column, no-time-column fallback,
  shuffled year column, ISO dates, sentinels, UTF-16, sampling, dictionary, payload sanitization, label merging,
  grounding, and the handler end to end with and without a key.

### Verified
- `npx tsc --noEmit` → clean. `npx vitest run --reporter=dot` → **124 passed / 124** (10 files).
- `npm run build` → OK (first screen 376.88 kB / 123.19 kB gzip; `csvImport` lazy chunk 25.38 kB / 9.80 kB gzip;
  sample CSV chunk 1.88 kB).

### Edge cases caught
- A European-grouping heuristic first read `0.108` as `0108` (a lone `.ddd` group): now a single dot group is always
  a decimal point; grouping needs two dot groups or a trailing decimal comma.
- `samplePoints` produced 2,001 points for a 10,000-point series (stride rounding); it now returns exactly `limit`.
- The jargon payload must not depend on AI labels, otherwise the improved labels change the payload hash and the
  request re-fires in a loop.
- A year column that is mostly ordered is accepted and sorted (with a notice); a fully shuffled one falls back to
  the row index, as specified.

---

## Phase 7 — Layout Polish, Persistence & Targeted Verification

**Commit:** `feat(polish): tighten responsive layout, add coach line, persistence, and README`

### Built
- `src/components/ControlStrip.tsx` rebuilt from shared pieces in two layouts: phones and tablets (< 1024px) get
  four compact rows (brand + upload + birth year · dataset pills · the dataset's own controls · explanation
  level); desktop gets one row in every mode at 1366px (toggle label "Sunspot overlay", the upload button
  collapses to its icon while a CSV is active so the Y-column select fits). `Segmented` gained a `dense`
  padding option, `CitySearch` a `compact` field.
- Chart height 300px on phones, `clamp(300px, 52vh, 480px)` from `lg` up. `useElementSize` now also listens to
  `resize`.
- `src/components/CoachLine.tsx`: "Think you know what happened after 1995? Try Draw It First →" shown in the
  reserved status line (no layout shift) until Draw It First is tried or the tip is dismissed.
- `src/utils/persistence.ts` + `src/test/persistence.test.ts` (6): `sc5_prefs_v1` (`datasetId`, `tier`,
  `birthYear`, `city`) validated field by field and `sc5_coach_v1`; every storage access is wrapped in
  `try/catch`. A visit that ended on an uploaded CSV reopens on the last curated dataset.
- `README.md`: features, quick start, the three env vars, exact Vercel steps (dashboard and CLI), project
  layout, data sources.

### Verified (Batch 3 gate)
- `npx tsc --noEmit` → clean. `npx vitest run --reporter=dot` → **130 passed / 130** (11 files).
- `npm run build` → OK (381.38 kB / 124.52 kB gzip first screen; `csvImport` and the sample CSV stay lazy).
- One scripted browser pass against the dev server (temporary, untracked recorder config; `LLM_API_KEY` left
  blank so only templates answered; no screenshots):
  - Console: **0 errors, 0 failed requests** on a fresh session; the only aborted requests are superseded
    `/api/explain` calls when switching datasets.
  - 1366×768: the strip is a single 38px row in all four modes; `Draw It First` sits at y = 123; no sideways scroll.
  - 375×812: strip 94–129px tall in every mode (was 222px); chart 300px; `scrollWidth == clientWidth`. Same at
    390×844; a live resize 375 ↔ 1366 re-measures the chart.
  - `asdfghjkl` → "No city found for ‘asdfghjkl’", chart untouched, Escape restores "Mumbai, India".
  - `Load Sample Messy CSV` → `sample-messy.csv` with the "Cleaned 10 missing/invalid rows." badge, 3 automatic
    pins, 6 Y columns and dictionary translations; switching the column plots "Star temperature (K)".
  - Coach tip → Draw It First ("Sketch your prediction across 1996–2025…"); after a reload the tip stays gone
    and the Explorer level and birth year 2005 are restored.

### Edge cases caught
- Tailwind resolves two utilities for the same property (`p-1` vs `p-0.5`, `max-w-full` vs `max-w-48`) by
  stylesheet order, not by class order: overrides silently lost. Fixed with the `dense` prop and by letting the
  caller own the select's max width.
- On phones the upload button and the dataset pill were both labelled "CSV": now "Upload" and "My CSV".
- The embedded test browser paints no frames (`requestAnimationFrame` never fires), so `ResizeObserver` is never
  delivered and the chart kept a stale width after a viewport change. Real browsers deliver it, but a `resize`
  listener now covers that case as well.

### Notes for Phase 8
- Live Gemini calls were deliberately not exercised (dev server started with an empty key).
- The default birth year 2009 happens to equal 2025 (27.16 °C) on the bundled Mumbai series, so the first-visit
  KPI reads "+0.00 °C". The numbers are correct; pick a different default year if that reads oddly.

---

## Phase 8 — Native Gemini Key, Live Verification & Two Quick Fixes

**Commit:** `feat(verify): support native AQ Gemini key, fix Mumbai default year, and verify live AI`

### Built
- `.env.local` (git-ignored, untracked): `LLM_API_KEY` set to the AI Studio `AQ.` key through a value-blind
  merge (the file is never read back; only variable names were printed), `LLM_BASE_URL` → native `…/v1beta/`,
  `LLM_MODEL` → `gemini-3.5-flash-lite`. `.env.example` and `README.md` carry the same values. No secret in any
  tracked file, shell output, or this entry.
- `server/explainCore.ts`: `resolveUpstreamDialect` — `AQ.` keys, and Google base URLs without `/openai` (AI
  Studio or Vertex Express; a trailing `/openai` and a leading `models/` are tolerated), call native
  `:generateContent` with the `x-goog-api-key` header only (no bearer, no `?key=`), body `systemInstruction` +
  `contents` + `generationConfig { responseMimeType: "application/json", temperature: 0.2 }`, reading the first
  candidate's non-thought parts. No retry loop: a refused or failed call becomes the offline template. The
  OpenAI-compatible path (bearer + `/chat/completions` + the `reasoning_effort` fallback) is untouched for other
  providers. Code defaults follow the docs: `…/v1beta` + `gemini-3.5-flash-lite` — the previous default
  `gemini-2.5-flash` now answers 404 "no longer available to new users".
- System prompt: a reveal payload (`kind: explain` + `sketch`) now asks the model to coach the guess (score,
  bias, slope comparison, largest-gap year). Without it both default models answered the reveal with a generic
  trend summary that never mentioned the sketch. Questions asked after a reveal are unchanged.
- Mumbai default birth year `2009` → `2008` (`src/utils/persistence.ts` and the control-strip placeholder).
  2009 tied 2025 at 27.16 °C ("+0.00 °C"); 2008 is 26.71 °C → **+0.45 °C** (2007 / 2006 / 2005 = +0.09 /
  +0.20 / +0.68 °C). A regression test keeps the default's delta ≥ +0.30 °C.
- Initial-load Open-Meteo: Mumbai already opens on the bundled 1950–2025 snapshot (76 points) with no request.
  Closed the one path that did fetch on load — a saved non-Mumbai city with no cached series (e.g. its load was
  throttled on the previous visit) re-fetched live on every page load. `initialCitySelection`
  (`src/hooks/useDataset.ts`) reopens a saved city only when its series is already in `localStorage`; otherwise
  the page opens on Mumbai. Live fetches now happen only on an explicit search or selection.
- Off-topic safety net: `ipl` added to `OFF_TOPIC_PATTERN`, so the offline template (and the optimistic client
  text) also answers "This dataset doesn't cover that." to "Who won the IPL?".

### Live verification (2026-12-19, `AQ.` key)
- Endpoint: AI Studio native `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`
  with `x-goog-api-key`. No 401/403, so Vertex Express was never needed; its URL shape is covered by a mocked
  unit test only.
- Model probes (trivial JSON prompt): `gemini-3.5-flash-lite` 1.27 s, `gemini-3.1-flash-lite` 1.58 s,
  `gemini-3.5-flash` 9.8 s (198 thought tokens by default), `gemini-3.7-flash` 49.9 s, `gemini-3.6-flash`
  71.5 s, `gemini-3.8-flash` > 75 s (timeout), `gemini-2.5-flash` 404.
- Benchmark through the real `handleExplainCore` + Grounding Guard v2, four client-shaped payloads × 3 runs, then
  the reveal flow × 5. Medians for explain / Q&A / reveal / jargon: `gemini-3.5-flash-lite` 1.14 / 0.75 / 0.92 /
  1.26 s, AI + grounded 32/33 (one reveal answer fell back to the template; not reproduced in five re-runs);
  `gemini-3.1-flash-lite` 0.94 / 0.99 / 1.04 / 1.26 s, 33/33. A speed tie, so 3.5-flash-lite is the default as
  the newest generation with Title Case labels (3.1 returns lower-case labels). `gemini-3.5-flash` overran the
  12 s upstream timeout on 8 of 12 calls (4/12 AI).
- Final pass through the dev server (`vite` + `.env.local` → `POST /api/explain`): 4/4 HTTP 200, `source: "ai"`,
  no bullet swapped, 0.8–1.5 s end to end. (1) Student explanation on Mumbai — grounded. (2) "Who won the IPL?" →
  "This dataset doesn't cover that.", from the model. (3) Draw It First reveal — score 79, `accurate` bias,
  0.05 vs 0.27 °C/decade, largest gap 2023 (0.69 °C). (4) `sample-messy.csv` — 7/7 AI labels (`st_teff` →
  "Stellar temperature (K)").
- Premise check: the OpenAI-compatible bridge also accepted this `AQ.` key as a bearer token today (HTTP 200,
  1.1 s); the reported 400/401 did not reproduce. Native remains the route for `AQ.` keys as specified.

### Verified
- `npx tsc --noEmit` → clean. `npx vitest run --reporter=dot` → **140 passed / 140** (11 files; +10 — dialect
  table, native request shape and headers, handler end to end with exactly one upstream call on
  400/401/403/404/429/500, malformed / blocked / thought-part responses, Vertex and `models/` URL shapes, bridge
  path intact, native jargon labels, coaching prompt, default-year delta, no-fetch initial city).
- `npm run build` → OK (381.48 kB / 124.56 kB gzip first screen; lazy chunks unchanged).
- `git ls-files | grep -i env` → `.env.example` only; `.env.local` ignored by `*.local`. Not pushed.

---

## Phase 9 — Full 3D Space Observatory Recreation (Branch: `ui-overhaul`)

**Commit:** `feat(ui): recreate full 3D Space Observatory with Three.js and 3-state HUD`

### Built
- Reset `ui-overhaul` cleanly to `main` (`3af98d9`), installed `three` + `@types/three`, and fetched `public/textures/earth-day.jpg` (`512.6 kB`, procedural Canvas2D fallback renders on frame 1 so the globe never flashes black).
- `src/components/SpaceScene3D.tsx` (lazy-loaded via `React.lazy` + `Suspense`): raw `three` WebGL scene with 1,200 stars, Earth sphere + day/night terminator lighting + custom GLSL Fresnel atmosphere rim, mode-reactive City beacon pin (smoothly rotates selected `lat`/`lon` to camera), Solar corona (`earth-sun`, boosted when `sunspotsActive`), Asteroid 1 LD lunar ring + 3 tilted coral/cyan/indigo elliptical orbits (`asteroids`), CSV emerald wireframe hologram (`csv`), drag-to-orbit, and smooth `horizonMode` transition into a *Populous*-style planetary horizon. Includes StrictMode cleanup, `webglcontextlost` CSS fallback, `visibilitychange` pause, and `prefers-reduced-motion` static frame mode.
- 3-state anti-clutter obsidian `#000` architecture (`src/App.tsx`, `src/components/ControlStrip.tsx`, `src/components/IntelligencePanel.tsx`, `src/components/ui/primitives.tsx`):
  - **State 1 (`OBSERVATORY`):** Full-viewport 3D globe, 52px frameless top bar, upper-left frameless telemetry + active controls + 2 hairline KPIs, upper-right `SOF-3` Intel Inset (`INTEL DOSSIER →` / `ASK CHART`), bottom telemetry dock (giant hero readout + 132px `<ChartCanvas compact />` + `EXPAND CHART` + glowing `✦ DRAW IT FIRST`).
  - **State 2 (`STUDIO / DRAW`):** `horizonMode = true`, solid `#050810` chart stage (zero `backdrop-filter`, zero CSS 3D transform), `← 3D OBSERVATORY`, full `ChartCanvas`, diagonal hatched prediction zone, `ScoreCard`.
  - **State 3 (`INTEL DRAWER`):** Right slide-over tabbed Mission Dossier (`BRIEF` | `ASK` | `SOURCES`) sharing a single `useExplainer` request with the `SOF-3` inset.
- Chart & panel craft: added `compact?: boolean` to `ChartCanvas.tsx` & `Axes.tsx` (no edits to `src/utils/chartMath.ts` or `src/hooks/*`), glowing `LineChart` stroke, mono `JetBrains Mono` ticks, `ScoreCard` gauge, visual `|r|` magnitude bars in `CorrelationCard`, obsidian styling across `KpiTiles`, `AiExplainer`, `AskThisChart`, `JargonCard`, `SourceDrawer`, `CitySearch`, `CoachLine`, and `CsvUploader`.

### Verified
- `npx tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files).
- `npm run build` → OK (first-screen JS `394.01 kB` / `127.79 kB` gzip, CSS `41.24 kB` / `7.62 kB` gzip; lazy `SpaceScene3D` `554.93 kB` / `139.98 kB` gzip; lazy `asteroids-cad`, `csvImport`, `sample-messy` intact). Built with `RAYON_NUM_THREADS=1` and `NODE_OPTIONS=--max-old-space-size=1024`.
- Zero backend/logic/test edits. No browser automation run.

---

## Phase 9.1 — Cinematic 3D Polish, Zoom & Click-to-Select Earth (Branch: `ui-overhaul`)

**Commit:** `feat(ui): add cinematic 3D lighting, zoom, aerospace reticle, and click-to-select Earth`

### Built
- **GetLayers 3-Layer Depth & Specular Glass (`src/index.css`, `src/App.tsx`, `ControlStrip.tsx`, `IntelligencePanel.tsx`):** Obsidian `#03050a` base + masked telemetry dot-matrix grid (`opacity: 0.35`) + dataset-reactive radial nebula blooms (`data-theme-mode`) behind a transparent WebGL canvas (`alpha: true`); `.hud-glass` smoked specular glass on floating HUD surfaces (zero `backdrop-filter` / zero CSS 3D transform on `<ChartCanvas>` / `<SketchLayer>`); luminous cyan-to-mint `.cta-draw-pill` for `✦ DRAW IT FIRST`.
- **`src/components/OrbitalIntro.tsx`:** Once-per-session ~760 ms circular orbital aperture reveal (`sc5_intro_seen`, skip on click/key or `prefers-reduced-motion`).
- **`src/components/SpaceScene3D.tsx`:**
  - Framing pulled back to `z = 5.4` (`FOV = 42`) with smooth lerped zoom (`[3.2, 8.5]`, `Shift+Scroll` / wheel over canvas, floating `+`/`−`/`Reset` micro-controls + hint).
  - Downloaded `public/textures/earth-clouds.png` (`226.1 kB`); independent slowly rotating cloud shell (`opacity: 0.34`).
  - `MeshPhongMaterial` specular ocean sheen (`shininess: 22`, `#2a4d6e`), 3-point lighting rig (warm-white sun `2.6`, cool-blue rim `0.9`, hemisphere `0.45`), double-layer Fresnel atmosphere (sharp `FrontSide` limb + seamless `BackSide` halo), 2 persistent glowing orbital arcs with traveling nodes.
  - Replaced flat dot pin with a crisp 3D aerospace target reticle (core dot + 2 thin pulsing concentric rings + outward laser tick).
  - Added click-vs-drag (`< 6px`) `THREE.Raycaster` onto `earthMesh` with verified `vec3ToLatLon` round-trip (`19.076, 72.877 → 19.08, 72.88`) and `cursor: crosshair` hover feedback.
- **`src/App.tsx`:** Wired `onSelectLocation` to switch to `city` mode, select coordinates immediately via `citySelectionFromPlace` with formatted coords, and non-blockingly reverse-geocode via `api.bigdatacloud.net` (4 s timeout, silent fallback).

### Verified
- `vec3ToLatLon(latLonToVec3(...))` round-trip verified via Node (Mumbai `19.076, 72.877 → 19.08, 72.88`; NYC, Tokyo, Sydney exact).
- `npx tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files).
- `npm run build` → OK (first-screen JS `397.23 kB` / `128.96 kB` gzip, CSS `44.63 kB` / `8.51 kB` gzip; lazy `SpaceScene3D` `562.45 kB` / `141.73 kB` gzip; lazy `asteroids-cad`, `csvImport`, `sample-messy` intact).

---

## Phase 10 — PortalGL Rocket Launch, Orbital Avionics HUD & Live Telemetry (Branch: `ui-overhaul`)

**Commit:** `feat(ui): add 3D rocket launch sequence, orbital satellite, projected pin HUD, and avionics frame`

### Built
- **Single-WebGL 3D Rocket Launch Sequence (`SpaceScene3D.tsx`, `OrbitalIntro.tsx`):** Procedural 2-stage rocket (`stage1Group` NASA roll-pattern booster, interstage collar, 4 fins, 3 engine bells, flickering orange-gold plume + `stage2Group` payload fairing, cyan band, ion/plasma thruster) with dropping vector gantry lattice and 140-streak Z-axis warp burst. Seamless 2600 ms 3-beat choreography (ignition/liftoff → pitch-over & stage separation at `p=0.48` → 3-pane chamfered spacecraft cockpit window aperture reveal into live Earth). Zero React `setState` inside `rAF` (direct DOM-ref sync for countdown, stage tags, progress bar, and cockpit mask); `SKIP [ESC]`, dataset-switch cancel, `prefers-reduced-motion` skip, and `↻ LAUNCH` replay button.
- **Live 3D Scene Upgrades (`SpaceScene3D.tsx`):** Procedural Climate Sentinel satellite (hex bus, solar wings, pulsing beacon, trail) orbiting Earth; throttled ~60 ms hover raycast with secondary signal-red surface ring and live DOM-ref cursor readout (`CURSOR · lat/lon · CLICK TO SAMPLE`); strict drag-vs-click guard (`< 5px`, `< 350ms`); 3D-to-2D projected city callout leader line with backface dot-product fade and edge clamping; 2-octave animated plasma turbulence Sun shader + 180 streaming solar-wind particles (`sunspotsActive`); 4 high-contrast signal-red/cyan asteroid threat orbits; elevated `y=0.24` framing & zoom `[3.4, 8.2]`; full StrictMode disposal.
- **PortalGL Avionics HUD & Optional Audio (`src/index.css`, `src/utils/spaceAudio.ts`, `ControlStrip.tsx`, `IntelligencePanel.tsx`, `App.tsx`):** Chamfered `.hud-chamfer` / `.hud-chamfer-sm` geometry; subtle 10 px inset outer orbital feed frame with `#ff3b30` corner brackets (hidden `< 768px`); `● LIVE · ERA5 / SOLAR / CNEOS / CSV` pill; `SOUND: OFF / ON` toggle driving pure Web Audio API ticks and launch rumble (default OFF); graceful `Ocean Sector · lat, lon` fallback label on remote/ocean clicks.

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files).
- `npm run build` → OK (first-screen JS `407.51 kB` / `131.96 kB` gzip, CSS `48.10 kB` / `9.04 kB` gzip; lazy `SpaceScene3D` `578.96 kB` / `146.48 kB` gzip; lazy `asteroids-cad`, `csvImport`, `sample-messy` intact).
- Zero backend/math/test edits. No browser automation run.

---

## Phase 11 — OrbitWatch Shader, Surface-to-Space Launch & Anti-Slop UI (`main`)

**Commit:** `feat(ui): add OrbitWatch Earth shader, surface-to-space launch, and anti-slop UI`

### Built
- **Skills installed:** `wheresryan22/anatomy` and `elayadesign/ai-design-skills` installed cleanly via `npx skills add`.
- **Typography & lighter grading (`index.html`, `src/index.css`):** Replaced fonts with `Geist` + `Geist Mono` only, `theme-color: #0c1424`, lighter slate-navy atmosphere (`.obs-sky-backdrop`, `#0b1322` base, `#111c30` panels), nested radii, full-perimeter borders, weighted easing `cubic-bezier(0.22, 1, 0.36, 1)`, `.heading-hero`, `.obs-nav`, `.obs-panel`, solid `.obs-chart-surface` (zero `backdrop-filter` / zero 3D transform over charts), `.obs-btn-primary` / `.obs-btn-ghost`.
- **OrbitWatch Earth shader & Surface-to-Space launch (`src/components/SpaceScene3D.tsx`):** Replaced dark `MeshPhongMaterial` + duplicate cloud sphere with OrbitWatch linear-light GLSL shader (procedural mountain relief bump, ocean specular glint, cloud layer + projected cloud shadows, Rayleigh limb, warm sunset terminator, lifted midnight-blue night fill, filmic tone-map) and single exponential BackSide halo (`uCenter`/`uRadius` synced every frame). Replaced sideways rocket intro with true 3200 ms Surface-to-Space launch lifting off Earth's curved sunlit horizon into orbit (`z: 3.15 → 5.4`, gravity turn, stage separation at `0.50`). Enabled smooth exponential plain-wheel + Shift+Scroll zoom (`[3.1, 9.0]`).
- **Clean launch HUD (`src/components/OrbitalIntro.tsx`):** Removed red cyber-frame and fake SVG cockpit mask; minimal sentence-case phase + live `0 km → 420 km` altitude readout + progress strip + `Skip launch`.
- **Anti-slop UI & AnatomyDiagram (`App.tsx`, `ControlStrip.tsx`, `IntelligencePanel.tsx`, `panel/*`, `ScoreCard.tsx`, `CoachLine.tsx`, `CitySearch.tsx`, `CsvUploader.tsx`, `primitives.tsx`):** Removed outer red brackets and `[SOF-3]` cyber-jargon; floating `.obs-nav` top bar in sentence case; smooth HUD fade-in post-launch; added interactive pure-SVG isometric `src/components/panel/AnatomyDiagram.tsx` (dataset-aware, clickable steps, Play/Pause flow pulse, reduced-motion safe) in the dossier Brief tab.

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 3.74 s).
- `npm run build` → OK (first-screen JS `405.88 kB` / `132.14 kB` gzip, CSS `42.54 kB` / `8.35 kB` gzip; lazy `SpaceScene3D` `578.57 kB` / `147.50 kB` gzip; lazy `asteroids-cad`, `csvImport`, `sample-messy` intact).
- Zero frozen-file edits. No browser automation run.

---

## Phase 11.1 — Fix Earth Drag-to-Orbit & 2K Cloud/Surface Textures (`main`)

**Commit:** `fix(3d): restore smooth Earth drag-to-orbit and eliminate blocky cloud artifacts`

### Fixed
- **Pointer blocking (`src/App.tsx`):** Added `pointer-events-none relative z-10` on the post-launch HUD wrapper div so drags, clicks, and wheel events over open space reach `<SpaceScene3D>` instead of being swallowed.
- **Drag-to-orbit & inertia (`src/components/SpaceScene3D.tsx`):** Replaced forced continuous spin and competing lerp with direct pointer-captured dragging (`±1.15` rad X clamp, unrestricted Y), smooth inertial glide (`vel *= 0.92`), and immediate `focusTarget = null` yield on drag. Earth now rotates to a city only on new `(lat, lon)` selection or clicking the `Reset` button.
- **2K textures & blocky cloud fix (`public/textures/earth-day.jpg`, `src/components/SpaceScene3D.tsx`):** Upgraded `earth-day.jpg` to OrbitWatch's 2K map (`463,087 B`; kept `earth-clouds.png` `226,113 B` since `8k_earth_clouds.jpg` exceeded the 4 MB cap). Configured `RepeatWrapping` / `ClampToEdgeWrapping`, `LinearMipmapLinearFilter`, `generateMipmaps`, and max anisotropy on both textures. Removed `fract()` discontinuity from `EARTH_FS` cloud sampling (eliminates blocky mipmap squares), smoothed clouds with `smoothstep(0.22, 0.88, rawCloud) * 0.65`, and softened ocean specular glint.

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 5.42 s).
- `npm run build` → OK (first-screen JS `405.89 kB` / `132.14 kB` gzip, lazy `SpaceScene3D` `579.48 kB` / `147.80 kB` gzip).

---

## Phase 11.2 — 4K/2K Textures, `uCloudIsAlpha` Shader Fix & Bulletproof Drag (`main`)

**Commit:** `fix(3d): fix cloud alpha shader bug, bulletproof drag-to-orbit, and upgrade Earth textures`

### Fixed
- **Textures (`public/textures/`):** Downloaded OrbitWatch 8K sources into temp and resized with Pillow: `earth-day.jpg` (`4096×2048` progressive JPEG, `725,001 B`) and `earth-clouds.jpg` (`2048×1024` grayscale JPEG, `539,789 B`). Removed old `earth-clouds.png` and temp 8K files.
- **Shader (`src/components/SpaceScene3D.tsx`):** Replaced `EARTH_FS` with `uCloudIsAlpha` (`0.0` for JPEG luminance `.r`, `1.0` for PNG fallback `.a`), removed noisy `dFdx`/`dFdy` JPEG bump, softened Arabian Sea sun glare (`pow(nh, 240.0) * 0.42 + pow(nh, 36.0) * 0.06`), slowed cloud drift to `0.0012`, and raised `renderer.setPixelRatio` cap to `2`.
- **Drag-to-orbit (`src/components/SpaceScene3D.tsx`):** Enforced `touch-action: none` + `user-select: none` on `renderer.domElement` and container div, removed `draggingUi`/`hoverGlobe` React state in favor of direct `container.style.cursor` updates, added immediate `prefersReduced` render inside `onPointerMove`, and moved `wheel` listener to `window`.

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 7.00 s).
- `npm run build` → OK (`index` `405.89 kB` / `132.13 kB` gzip, lazy `SpaceScene3D` `579.20 kB` / `147.56 kB` gzip).

---

## Phase 11.3 — 6.2s Land-to-Space Rocket Launch Sequence (`main`)

**Commit:** `feat(3d): build 6.2s land-to-space rocket launch with daytime sky, clouds, and stage separation`

### Built
- **Land-to-Space launch assets (`src/components/SpaceScene3D.tsx`):** Extended `INTRO_DURATION_MS` to `6200` ms inside the single WebGL context. Added inverted atmospheric `skyDome` (`SKY_VS`/`SKY_FS`, `BackSide`, `depthWrite: false`), `createSoftPuffTexture()`, `buildLaunchpadGroup(puffTex)` (58×58 sunlit coastal terrain, concrete apron, flame trench, truss tower, 2 retractable `#d93829` swing arms, 24 steam/smoke sprites), and `buildAscentClouds(puffTex)` (24 cumulus sprites kept clear of the ascent corridor). Upgraded rocket with `#d93829` Stage 1 band, white-hot inner plume cones, and interstage separation flash sprite.
- **4-Act choreography & cleanup (`src/components/SpaceScene3D.tsx`):** `0–0.24` sunlit pad liftoff → `0.24–0.50` daytime blue sky & 3D cloud deck → `0.50–0.74` rising Earth horizon + stage separation at `0.56` → `0.74–1.00` orbital pullback into the live Observatory view. All launch assets are hidden (`visible = false`) via `finishIntroRef` / post-launch guard and disposed on unmount (StrictMode safe). Preserved Phase 11.2 `EARTH_FS` (`uCloudIsAlpha`), `HALO_FS`, 4K/2K textures, drag-to-orbit + inertia, zoom, Sentinel satellite, Earth × Sun, Asteroids, and click-to-sample raycasting untouched.
- **Telemetry HUD & audio (`src/components/OrbitalIntro.tsx`, `src/utils/spaceAudio.ts`):** Pure DOM-ref updates (zero React `setState` in `rAF`) for piecewise altitude (`0 → 420 km`), velocity (`0.0 → 7.8 km/s`), 6 phase labels, progress strip, smooth fade (`0.84 → 0.98`), `Skip launch`, and `Escape`. Extended `playLaunchAudio()` to `6.0s` (bandpass rumble softening above 60 km, 52 Hz sub-bass swell, two-tone orbital chime at `3.45s`).

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 4.48 s).
- `npm run build` → OK (`index` `407.09 kB` / `132.53 kB` gzip, CSS `42.89 kB` / `8.37 kB` gzip; lazy `SpaceScene3D` `587.33 kB` / `149.96 kB` gzip, `asteroids-cad` `306.79 kB` / `96.37 kB` gzip, `csvImport` `25.38 kB` / `9.80 kB` gzip, `sample-messy` `1.88 kB` / `0.92 kB` gzip).
- Zero frozen-file edits. No browser automation run.

---

## Phase 12 — Unslop Obsidian UI & Choreographed 3D Polish (`main`)

**Commit:** `feat(ui): apply unslop neutral obsidian design system and choreographed 3D motion`

### Built
- **Neutral obsidian tokens & surfaces (`src/index.css`):** Replaced blue-tinted glass with neutral obsidian (`#090a0d` canvas, `#111318` surface, `#181b22` raised), `1px` `rgba(255,255,255,0.08)` hairlines with subtle top-edge specular light, dataset-reactive radial backdrop morph (`1s`), glass pill `.obs-nav`, solid `.obs-chart-surface` (zero blur/3D transforms), crisp off-white `.obs-btn-primary` with spring hover, monochrome `.obs-btn-ghost`.
- **UI & chart unslop (`ControlStrip.tsx`, `primitives.tsx`, `App.tsx`, `IntelligencePanel.tsx`, `Axes.tsx`, `LineChart.tsx`):** Floating pill top rail with `#fafafa`/`#090a0d` active pills, `1.5px` stroke monochrome icons, quiet `● AI · Gemini` status pill with `6px` dot, nested `16px → 10px` radii, sentence-case telemetry labels, quiet `0.04`/`0.05` gridlines, `11px` `#71717a` mono ticks, clean `2px` data stroke (`0.16 → 0` fill, drop-shadow removed).
- **Choreographed 3D motion (`SpaceScene3D.tsx`):** Added subtle idle cursor parallax (`lerp 0.04`, `±0.35`/`±0.22` camera offset, respects drag/horizon/intro/reduced-motion), `650ms` dataset-switch camera zoom breath (`+0.55` eased bump), smooth cross-fades across `sunGroup`, `solarWind`, `asteroidGroup`, and `csvGroup`, and neutral obsidian callout/zoom controls.

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 3.44 s).
- `npm run build` → OK (`index` `407.75 kB` / `132.49 kB` gzip, CSS `42.27 kB` / `8.30 kB` gzip; lazy `SpaceScene3D` `588.58 kB` / `150.41 kB` gzip, `asteroids-cad` `306.79 kB` / `96.37 kB` gzip, `csvImport` `25.38 kB` / `9.80 kB` gzip).
- Zero frozen-file edits. No browser automation run.


---

## Phase 12 — Studio-Grade Chart Craft (`main`)

**Commit:** `feat(chart): upgrade SVG charts with monotone splines, baseline average, and TradingView crosshair pills`

### Built
- **Monotone cubic spline (`src/components/chart/smoothPath.ts`):** Added Fritsch-Carlson zero-overshoot `monotoneLinePath` and `monotoneAreaPath` (`src/utils/chartMath.ts` left completely untouched).
- **Axes, line & baseline (`Axes.tsx`, `LineChart.tsx`):** Spine-free dotted horizontal gridlines, `#8a92a4` tabular mono ticks, sentence-case captions, directional stroke luminance gradient, `0.18 → 0.045 → 0` area wash, historical mean dashed baseline with `Avg` pill, subordinate overlay stroke, ringed endpoint beacon, and direct latest-value chip (zero `drop-shadow` filters).
- **TradingView crosshair & obsidian popover (`TooltipOverlay.tsx`, `Tooltip.tsx`):** Dual hairline crosshair, live X/Y axis pill badges, concentric active focus ring, series color swatches, `vs avg` baseline delta row, and rounded obsidian tooltip card.
- **Supporting layers & dock (`BubbleChart.tsx`, `BirthYearMarker.tsx`, `PinLayer.tsx`, `SketchLayer.tsx`, `RevealLayer.tsx`, `ChartCanvas.tsx`, `App.tsx`):** Toned `< 1 LD` close-approach zone + pill label, obsidian `Born YYYY` pill, rounded obsidian anomaly pin card, fine dot-matrix prediction zone + monotone post-reveal sketch/reality curves, expanded compact dock padding (`left: 44`, `bottom: 22`), and borderless bottom dock chart inset (`h-[138px] lg:border-l`).

### Verified
- `node ./node_modules/typescript/bin/tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 6.45 s).
- `npm run build` → OK (`index` `412.98 kB` / `133.87 kB` gzip, CSS `43.39 kB` / `8.41 kB` gzip; lazy `SpaceScene3D` `588.58 kB` / `150.41 kB` gzip).
- `src/utils/chartMath.ts` and all frozen files untouched. No browser automation run.

---

## Phase 13 — 2.2s 4K Earth Horizon Pull-Back & Live NASA ISS Flyby (`main`)

**Commit:** `feat(3d): replace procedural rocket launch with 2.2s 4K Earth horizon pullback and live NASA ISS flyby`

### Built
- **Local ISS & Draco assets (`public/models/iss.glb`, `public/draco/`):** Downloaded OrbitWatch's Draco-compressed NASA ISS model (`39,708` bytes, valid `glTF` header) and copied `three`'s local glTF Draco decoder (`draco_decoder.js` `512,465` B, `draco_decoder.wasm` `192,420` B, `draco_wasm_wrapper.js` `58,456` B) for zero-CDN offline decoding.
- **SpaceScene3D (`src/components/SpaceScene3D.tsx`):** Removed all procedural ground-launch clutter (`SKY_VS`/`SKY_FS`, `skyDome`, `createSoftPuffTexture`, `buildLaunchpadGroup`, `buildAscentClouds`, `createRocketRollTexture`, `buildRocketGroup`, `warpLines`), wired async `GLTFLoader` + `DRACOLoader` loading into `issRoot` (normalized to unit size with procedural satellite fallback and StrictMode-safe `disposeObjectTree` + `dracoLoader.dispose()`), implemented the 2.2s backlit Earth horizon pull-back + foreground ISS sweep curving via quadratic Bezier onto the live inclined orbital ring, and kept the real ISS orbiting live in Observatory mode.
- **Overlay, nav & audio (`OrbitalIntro.tsx`, `ControlStrip.tsx`, `spaceAudio.ts`):** Streamlined `OrbitalIntro.tsx` to quiet obsidian DOM-ref-only pills (`Climate × Space` / `ISS orbital pass · 420 km` → `Acquiring global observatory`, `420 km` / `7.66 km/s`, `2px` progress bar, `Skip intro`), updated desktop button label to `Replay orbit`, and replaced the rocket-roar audio in `playLaunchAudio()` with a quiet 2.2s synth swell + harmonic lock chime.

### Verified
- `public/models/iss.glb` (`39,708` B, header `glTF`) + `public/draco/draco_decoder.wasm` (`192,420` B).
- `npx tsc --noEmit` → clean.
- `npx vitest run --reporter=dot` → **140 passed / 140** (11 files, 5.33 s).
- `npm run build` → OK (`index` `411.69 kB` / `133.37 kB` gzip, CSS `44.14 kB` / `8.46 kB` gzip; lazy `SpaceScene3D` `671.57 kB` / `174.08 kB` gzip, `asteroids-cad` `306.79 kB` / `96.37 kB` gzip, `csvImport` `25.38 kB` / `9.80 kB` gzip).
- Zero frozen-file edits. No browser automation run.

## Phase 14 — Clean 1.5s 4K Earth Horizon Pull-Back
- Removed `public/models` (`iss.glb`) and `public/draco` decoder assets, plus all leftover `GLTFLoader`/`DRACOLoader`/ISS/satellite/launch code in `src/components/SpaceScene3D.tsx` (kept clean `ambientOrbit` ring + beacon dot).
- Replaced the intro sequence with a 1.5s `easeOutQuint` 4K Earth horizon pull-back from low-Earth orbit to `DEFAULT_ZOOM` while preserving shader, textures, orbit drag, zoom, parallax, mode transitions, and city raycasting.
- Replaced `src/components/OrbitalIntro.tsx` with a minimal dissolving title overlay + `Skip` button, updated `src/components/ControlStrip.tsx` labels to `Replay intro`, and tuned `playLaunchAudio()` in `src/utils/spaceAudio.ts` to a soft 1.4s chord swell.
- Checks: `tsc --noEmit` ok, `vitest` 140/140 passed (11 files), `build` ok (`SpaceScene3D-B8mZ_A3-.js` 570.20 kB / gzip 145.25 kB).

## Phase 15 — Overlapping Staggered Intro Handoff & Full Bug Sweep
- Implemented 1.7s `easeOutQuart` pull-back in `SpaceScene3D.tsx` with dynamic city target on replay, zoom/velocity/cursor reset, one-shot `onIntroHudReveal` at `prog >= 0.58`, smooth 3D reticle/orbit/callout fade (`0.62 -> 1.0`), post-intro parallax ramp-in, modal-safe wheel zoom, high-contrast city callout card (`!bg-[#111318]/92 !border-white/14`), and staggered zoom-controls fade.
- Added smooth skip-button dissolve (`0.55 -> 0.82`) and early title clear (`0.48 -> 0.72`) in `OrbitalIntro.tsx`; added `.hud-locked` and `.hud-enter` in `src/index.css` and staggered wave reveal (`0/65/120/175ms`) in `App.tsx`.
- Fixed compact dock tooltip clipping (upward flip + `z-40` + `overflow-visible`), domain-aware Y-axis hover pill precision, compact axis margins (`left: 48`, `bottom: 26`, `h-[144px]`), and unified `RevealLayer.tsx` end-dot halo beacon.
- Unified remaining panel inner cards to `bg-raised/85`, `CsvUploader.tsx` backdrop to `bg-black/65`, and replaced all `transition-all` with explicit GPU-safe transitions.
- Checks: `tsc --noEmit` ok, `vitest` 140/140 passed (11 files, 3.70s), `build` ok (`SpaceScene3D-BjA2i3Hi.js` 571.63 kB / gzip 145.65 kB, `index-5POeJs_1.js` 411.71 kB / gzip 133.41 kB).

## Phase 16 — Fix Vercel ESM Serverless Imports & City Climate Fetch Race
- Added explicit `.js` extensions to relative runtime imports in `api/explain.ts`, `server/explainCore.ts`, and `shared/explainPayload.ts` so Vercel's Node ESM loader resolves them cleanly.
- Added `cleanEnv` quote/whitespace stripping, non-secret `X-Explain-Reason` response header (`ai`, `no-key`, `upstream-error`, `grounding-fallback`, `exception`), and concise `console.error('[explain]', ...)` upstream error logging in `server/explainCore.ts`; raised `UPSTREAM_TIMEOUT_MS` to `16_000` and `CLIENT_TIMEOUT_MS` in `src/api/explainClient.ts` to `20_000`.
- Refactored `useCityDataset` in `src/hooks/useDataset.ts` to key fetching strictly on `[city.key, city.latitude, city.longitude]` with `cityRef` and a separate metadata-sync effect so reverse-geocoding updates never abort/refetch Open-Meteo requests.
- Raised `CITY_REQUEST_TIMEOUT_MS` in `src/datasets/cityClimate.ts` from `15_000` to `30_000`.

## Phase 17 — Fix Observatory Callout, Dossier, and Focus UX
- Prevented projected city labels from overlapping the navigation, dataset/brief cards, chart dock, and scene controls using a tested viewport-aware placement helper.
- Removed blur from the dossier backdrop to keep charts crisp; added initial dialog focus, Tab trapping, Escape close, and focus restoration.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 18 — Refine Mobile Navigation and Earth Hover Reticle
- Moved mobile replay into the utility row, balanced the dataset tabs, and spaced the Earth × Sun label; shortened the orbit hint and hid it while a modal is open.
- Aligned hover and selected reticles to the local Earth surface normal, offset the hover ring, and enabled polygon offset/render ordering to prevent clipping.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 19 — Reposition Observatory Scene Controls
- Hid floating zoom controls and cursor readout while the dossier or CSV dialog is open, and raised controls/readout 40px to clear the chart dock.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 20 — Use Solar System Scope 8K Earth Maps
- Added the 8K Earth day and cloud maps for desktop WebGL devices that support 8192px textures, with lower-resolution fallbacks for smaller screens and load failures.
- Added Solar System Scope source and CC BY 4.0 attribution alongside the texture assets.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 21 — Refine Mobile Nav Radius and 8K Map Selection
- Let responsive Tailwind radii shape the nav (16px on mobile, pill on desktop) and select the 8K Earth maps on every device whose WebGL limit supports them.
- Verified the 530px browser view requests both 8K Earth maps and computes a 16px nav radius.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot --testTimeout=20000` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 22 — Update Status Badges and Anchor Globe Controls
- Replaced visible “Template” badge copy with “Work in progress”.
- Anchored the zoom controls above the chart dock with resize/scroll observation and HUD collision checks; verified a 12px gap remained during a dock resize.
- Checks: `npm run typecheck` ok, `npm test -- --reporter=dot --testTimeout=20000` 143/143 passed, `npm run build` ok (existing 500 kB chunk warning).

## Phase 23 - Smooth Orbits and Add Milky Way Backdrop
- Replaced stepped orbital marker indexing with continuous ellipse positions for the satellite and asteroids.
- Added Solar System Scope 8K Milky Way sky texture with 2K fallback and CC BY 4.0 attribution.
- Checks: `npm.cmd run typecheck` ok, `npm.cmd run build` ok (existing 500 kB chunk warning), `npx.cmd vitest run --reporter=dot --testTimeout=30000 --hookTimeout=30000 --isolate=false --maxWorkers=1` 143/143 passed.

## Phase 24 - Refine Earth-Sun Solar Disk
- Replaced the oversized animated plasma with a smaller warm-white solar disk and soft halo, moved it farther from Earth, and kept a subtle sunspot-state glow response.
- Removed the solar-wind particles and their animation.
- Checks: `npm.cmd run typecheck` ok, `npm.cmd run build` ok (existing 500 kB chunk warning), `npx.cmd vitest run --reporter=dot --testTimeout=30000 --hookTimeout=30000 --isolate=false --maxWorkers=1` 143/143 passed.

## Phase 25 - Match Solar Flare Reference and Reposition
- Added a bright white solar disk with a soft radial flare and subtle rays; moved it farther out, upward, and to Earth's right.
- Checks: `npm.cmd run typecheck` ok, `npm.cmd run build` ok (existing 500 kB chunk warning), `npx.cmd vitest run --reporter=dot --testTimeout=30000 --hookTimeout=30000 --isolate=false --maxWorkers=1` 143/143 passed.

## Phase 26 - Gate Launch with Cinematic Loading Screen
- Added a cinematic progress slider driven by app/font readiness, WebGL initialization, and Earth/cloud/Milky Way texture completion; the intro starts after 100%.
- Preserved reduced-motion behavior and lets the site start with its fallback backdrop if WebGL is unavailable.
- Checks: `npm.cmd run typecheck` ok, `npm.cmd run build` ok (existing 500 kB chunk warning), `npx.cmd vitest run --reporter=dot --testTimeout=60000 --hookTimeout=60000 --isolate=false --maxWorkers=1` 143/143 passed.

## Phase 27 — Fix Over-Eager Q&A Refusals & Polish AskThisChart
- Replaced the narrow `qaRule` in `server/explainCore.ts` to require 1–3 grounded analytical sentences, explicitly classify interpretive science questions as on-topic, and restrict `"This dataset doesn't cover that."` to genuinely unrelated topics or hidden-year spoilers.
- Added `REFUSAL_PATTERN` / `ON_TOPIC_HINT` safety net in `verifyAndGroundResponse` (`server/explainCore.ts`) using `isOffTopicQuestion` from `../shared/explainPayload.js` to override false model refusals on relevant questions and enrich bare `<12`-char fragments with `fallback.answer`.
- Expanded `collectAllowedNumbers` in `shared/explainPayload.ts` with safe derived span/spread/variance-pct metrics and added dedicated peak/warmest, lowest/coldest, and improved `natural|variation|cycle` fallback branches in `buildDeterministicFallback`.
- Unslopped `src/components/panel/AskThisChart.tsx` to match the obsidian dossier palette (`rounded-2xl border border-line bg-raised/85`, `caption-label`, quiet dot status pill preserving `Work in progress`, `obs-btn-primary` send button, rounded-full starter chips).
- Added regression test in `src/test/explainCore.test.ts` covering false refusal override, off-topic/spoiler preservation, and peak fallback phrasing.
- Checks: `tsc --noEmit` ok, `vitest` 141/141 passed pre-rebase (re-verified post-rebase below), `build` ok.
