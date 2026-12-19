import type { ExplainRequest, ExplainResponse } from '../../shared/types';
import { buildDeterministicFallback } from '../../shared/explainPayload';

/**
 * Client-side deterministic fallback explainer.
 * Runs immediately (zero-lag UX) before `/api/explain` responds, and stays on screen if offline.
 */
export function buildFallbackExplainer(req: ExplainRequest): ExplainResponse {
  return buildDeterministicFallback(req);
}
