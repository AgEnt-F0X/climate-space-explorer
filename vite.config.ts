import type { IncomingMessage, ServerResponse } from 'node:http';
import { loadEnv, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { handleExplainCore } from './server/explainCore';

/**
 * Mounts `/api/explain` inside Vite's dev server using `.env*` loaded via `loadEnv`,
 * without mutating `process.env` or exposing secrets to the client bundle.
 */
function explainDevMiddleware(mode: string): Plugin {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  return {
    name: 'explain-dev-middleware',
    configureServer(server) {
      server.middlewares.use('/api/explain', (req, res, next) => {
        if (req.url && req.url !== '/' && !req.url.startsWith('/?')) {
          next();
          return;
        }
        const env = { ...fileEnv, ...process.env };
        void handleExplainCore(req as IncomingMessage, res as ServerResponse, {
          apiKey: env.LLM_API_KEY,
          baseUrl: env.LLM_BASE_URL,
          model: env.LLM_MODEL,
          reasoningEffort: env.LLM_REASONING_EFFORT,
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), explainDevMiddleware(mode)],
  test: {
    environment: 'node',
    include: ['src/test/**/*.test.ts'],
  },
}));
