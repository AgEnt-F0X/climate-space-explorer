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
