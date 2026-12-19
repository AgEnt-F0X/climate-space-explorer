import type { ExplainRequest, ExplainResponse } from '../../shared/types';

const CLIENT_TIMEOUT_MS = 15_000;
const MAX_CACHE_ENTRIES = 80;

export interface ExplainClientResult {
  response: ExplainResponse;
  source: 'ai' | 'fallback';
}

const responseCache = new Map<string, ExplainResponse>();

/** Stable FNV-1a 32-bit hash for compact in-memory cache keys. */
function hashKey(payload: ExplainRequest): string {
  const text = JSON.stringify(payload);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export function getCachedExplanation(payload: ExplainRequest): ExplainClientResult | null {
  const hit = responseCache.get(hashKey(payload));
  if (!hit) return null;
  return { response: hit, source: hit.source ?? 'fallback' };
}

function setCachedExplanation(payload: ExplainRequest, response: ExplainResponse): void {
  const key = hashKey(payload);
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest !== undefined) responseCache.delete(oldest);
  }
  responseCache.set(key, response);
}

export function clearExplainCache(): void {
  responseCache.clear();
}

/**
 * Calls `POST /api/explain` with a 15 s AbortController timeout and caches responses by payload hash.
 */
export async function fetchExplanation(
  payload: ExplainRequest,
  signal?: AbortSignal,
): Promise<ExplainClientResult> {
  const cached = getCachedExplanation(payload);
  if (cached) return cached;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CLIENT_TIMEOUT_MS);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`/api/explain returned HTTP ${res.status}`);
    }

    const parsed = (await res.json()) as ExplainResponse;
    const source: 'ai' | 'fallback' = parsed.source === 'ai' ? 'ai' : 'fallback';
    const normalized: ExplainResponse = { ...parsed, source };
    setCachedExplanation(payload, normalized);
    return { response: normalized, source };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onExternalAbort);
  }
}
