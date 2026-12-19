# Climate × Space Data Explorer

A single-screen, zero-signup science data explorer for Grades 4–12. It turns real public climate and space
datasets (plus any CSV you drop in) into readable charts, **code-verified statistics**, and plain-language AI
explanations tuned to the reader's grade level.

Signature feature — **Draw It First**: sketch what you think happened after 1995, hit *Reveal Reality*, watch the
real curve draw over your guess, and get a Data Intuition Score with coaching.

Built for a 36-hour hackathon (Problem Statement SC5: Climate and Space Data Explorer).

## What it does

| Mode | Data | Notes |
| --- | --- | --- |
| **My City Climate** | Annual mean temperature since 1950 | Starts on a bundled Mumbai snapshot; search any city for live ERA5 data. Falls back to the snapshot with an `Offline snapshot` badge when offline. |
| **Earth × Sun** | NASA GISTEMP, NOAA Mauna Loa CO₂, SILSO sunspots | Optional sunspot overlay on the right axis, plus code-computed correlations. |
| **Space: Asteroids** | NASA JPL CNEOS close approaches (1900–2025) | Bubble chart; auto-switches to yearly counts for sketching. |
| **+ Upload CSV** | Your own file | Up to 5 MB. Sentinel values (`-999`, `N/A`, `null`, …) are cleaned, columns are detected, cryptic headers are translated to plain English, and outliers get automatic pins. Try it with the one-click *Load Sample Messy CSV*. |

Every number on screen comes from one deterministic stats engine. The AI only narrates those numbers, and every
sentence it writes is checked against them before it is shown.

## Quick start

Requires Node.js 20.19+ (or 22.12+) and npm.

```bash
npm install
npm run dev        # http://localhost:5173
```

| Command             | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm run dev`       | Vite dev server (`/api/explain` is served locally by a middleware)   |
| `npm run typecheck` | TypeScript check across app, shared, server and API                  |
| `npm run test`      | Vitest unit tests (130 tests: stats, guards, city, CSV, persistence) |
| `npm run build`     | Production build to `dist/`                                          |
| `npm run preview`   | Serve the production build locally                                   |
| `npm run snapshots` | Re-download the bundled public data snapshots                        |

## Environment variables

Copy `.env.example` to `.env.local` for local development. `.env.local` is git-ignored.

| Variable        | Required | Value                                                      |
| --------------- | -------- | ---------------------------------------------------------- |
| `LLM_API_KEY`   | yes      | Your Google AI Studio key (`AQ.…` or legacy `AIza…`)       |
| `LLM_BASE_URL`  | yes      | `https://generativelanguage.googleapis.com/v1beta/`         |
| `LLM_MODEL`     | yes      | A Gemini model id on that endpoint, e.g. `gemini-3.5-flash-lite` |

Keys that start with `AQ.` (what AI Studio issues now) and Google base URLs without `/openai` are called through
the native Gemini `:generateContent` API with the `x-goog-api-key` header. Other keys, or a base URL ending in
`/openai/`, use the OpenAI-compatible chat format.

Optional: `LLM_REASONING_EFFORT` (`minimal` by default; sent only on the OpenAI-compatible `/openai/` endpoint).

The app still works without a key: every AI card falls back to a template generated from the same verified
numbers, and CSV headers are translated with a built-in dictionary.

## Deploy to Vercel

The app is a static Vite build plus one serverless function (`api/explain.ts`), which Vercel detects
automatically. `vercel.json` already sets `maxDuration: 20` for it.

**With the dashboard**

1. Push the repository to GitHub, GitLab or Bitbucket.
2. On [vercel.com](https://vercel.com) choose **Add New… → Project** and import the repository.
3. Keep the detected settings: Framework Preset **Vite**, Build Command `npm run build`, Output Directory `dist`,
   and click **Deploy**.
4. Open **Project → Settings → Environment Variables** and add `LLM_API_KEY`, `LLM_BASE_URL` and `LLM_MODEL`
   (Production; add Preview too if you want them on preview URLs).
5. Open **Deployments → ⋯ → Redeploy** so the new variables are applied.

**With the CLI**

```bash
npm i -g vercel
vercel                                   # link the project, first preview deploy
vercel env add LLM_API_KEY production    # paste the key when prompted
vercel env add LLM_BASE_URL production
vercel env add LLM_MODEL production
vercel --prod
```

The static app and the function share no secrets with the browser: the key is read only inside the serverless
function.

## Project layout

```
api/explain.ts            the only file in api/ — thin Vercel wrapper
server/explainCore.ts     POST handler: 12 s timeout, prompt-only JSON, grounding guard
shared/                   dependency-free contracts, payload sanitiser, fallback templates,
                          jargon dictionary (used by both the app and the function)
src/datasets/             snapshots → ScienceDataset, live city fetch, CSV import
src/utils/statsEngine.ts  every statistic shown or sent to the model
src/components/           chart (d3-scale SVG), control strip, intelligence panel, CSV dialog
```

## Data sources

All sources are public and need no key. City and geocoding requests go straight from the browser to Open-Meteo;
uploaded CSV files are parsed locally and never leave the device.

- NASA GISS — GISTEMP v4 surface temperature analysis
- NOAA Global Monitoring Laboratory — Mauna Loa CO₂
- SILSO, Royal Observatory of Belgium — International Sunspot Number
- NASA JPL CNEOS — Close Approach Data
- Open-Meteo — Geocoding API and Historical Weather API (ERA5 reanalysis)
