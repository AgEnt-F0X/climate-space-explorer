import { useEffect, useMemo, useState } from 'react';
import type { ExplainRequest, ExplainResponse } from '../../shared/types';
import { buildFallbackExplainer } from '../api/fallbackExplainer';
import { fetchExplanation, getCachedExplanation } from '../api/explainClient';

export type ExplainerStatus = 'enhancing' | 'ready';
export type ExplainerSource = 'ai' | 'fallback';

export interface ExplainerState {
  data: ExplainResponse | null;
  status: ExplainerStatus;
  source: ExplainerSource;
}

/**
 * Optimistic zero-lag explainer hook:
 * 1. Immediately renders the deterministic fallback template with `status: 'enhancing'`.
 * 2. Resolves `/api/explain` (cached by payload hash, 15 s timeout) and swaps in AI text seamlessly.
 */
export function useExplainer(request: ExplainRequest | null): ExplainerState {
  const immediate = useMemo(() => {
    if (!request) return { data: null, status: 'ready' as ExplainerStatus, source: 'fallback' as ExplainerSource };
    const cached = getCachedExplanation(request);
    if (cached) {
      return { data: cached.response, status: 'ready' as ExplainerStatus, source: cached.source };
    }
    return {
      data: buildFallbackExplainer(request),
      status: 'enhancing' as ExplainerStatus,
      source: 'fallback' as ExplainerSource,
    };
  }, [request]);

  const [state, setState] = useState<ExplainerState>(immediate);

  useEffect(() => {
    setState(immediate);
    if (!request || immediate.status === 'ready') return;

    const controller = new AbortController();
    fetchExplanation(request, controller.signal).then(
      ({ response, source }) => {
        if (!controller.signal.aborted) {
          setState({ data: response, status: 'ready', source });
        }
      },
      () => {
        if (!controller.signal.aborted) {
          setState((prev) => ({ ...prev, status: 'ready', source: 'fallback' }));
        }
      },
    );

    return () => {
      controller.abort();
    };
  }, [request, immediate]);

  return state;
}
