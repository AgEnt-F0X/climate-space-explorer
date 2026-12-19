# Project Rules (Token & Speed Optimized)

## Hard NO-READ List
- NEVER read, cat, or inspect `src/data/*.json`, `package-lock.json`, `dist/`, `node_modules/`, or `.env.local`.
- To orient in a new session, read ONLY `DEV_LOG.md` (tail/summary) and `shared/types.ts` + targeted files you are actively editing.

## Command & Tool Discipline
- Use compact output flags only: `npx vitest run --reporter=dot`, `npx tsc --noEmit`, `git status --short`, `git diff --stat`.
- Read only needed line ranges of large files; never dump full file contents into chat.
- Do NOT run browser automation (`control-browser`) or take screenshots unless explicitly asked in the current prompt.

## Architecture Guardrails
- `api/explain.ts` is the ONLY file inside `api/`; server logic stays in `server/` with static relative imports (no path aliases).
- Never print, echo, or commit `.env.local` or API keys.
- Commit once per completed phase and append a brief entry to `DEV_LOG.md`.

## Output Style (Terse)
- Zero narration, zero plan recaps, zero filler.
- End every task with a 4–6 line receipt: files touched, check results (`typecheck`/`test`/`build`), commit hash, and blockers (if any).
