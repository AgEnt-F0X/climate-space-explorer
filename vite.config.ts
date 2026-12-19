import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The dev-only middleware that hosts /api/explain (Phase 4) is registered here as well,
// so `npm run dev` behaves like production without the Vercel CLI.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'node',
    include: ['src/test/**/*.test.ts'],
  },
});
