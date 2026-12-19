# Climate × Space Data Explorer

A single-screen, zero-signup science data explorer for Grades 4–12. It turns real public climate and space
datasets (plus any CSV you drop in) into readable charts, **code-verified statistics**, and plain-language AI
explanations tuned to the reader's grade level.

Signature feature — **Draw It First**: sketch what you think happened after 1995, hit *Reveal Reality*, watch the
real curve draw over your guess, and get a Data Intuition Score with coaching.

Built for a 36-hour hackathon (Problem Statement SC5: Climate and Space Data Explorer).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
```

| Command                | What it does                                        |
| ---------------------- | --------------------------------------------------- |
| `npm run dev`          | Vite dev server                                     |
| `npm run typecheck`    | TypeScript check across app, shared, server and API |
| `npm run test`         | Vitest unit tests (stats engine, guards)            |
| `npm run build`        | Production build to `dist/`                         |
| `npm run snapshots`    | Re-download the bundled public data snapshots       |

## Environment variables

Copy `.env.example` to `.env.local` for local development. `.env.local` is git-ignored.

| Variable           | Required | Value                                                              |
| ------------------ | -------- | ------------------------------------------------------------------ |
| `LLM_BASE_URL`     | yes      | `https://generativelanguage.googleapis.com/v1beta/openai/`          |
| `LLM_MODEL`        | yes      | `gemini-3.8-flash`                                                  |
| `LLM_API_KEY`      | yes      | Your Google AI Studio key                                           |

The app still works without a key: every AI card falls back to a template generated from the same verified
numbers.

<!-- Deploy and data-source sections are completed in Phase 7. -->
