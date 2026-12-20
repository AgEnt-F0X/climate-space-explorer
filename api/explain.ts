import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleExplainCore } from '../server/explainCore.js';

/** Thin Vercel Node function wrapping `server/explainCore.ts`. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  return handleExplainCore(req, res);
}
