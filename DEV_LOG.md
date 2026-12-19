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
| `asteroids-cad.json` | 7,727 events | 1900–2025 | 292 KB | ≤ 5 LD; 7,680 diameters estimated from H, 1 unknown |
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
