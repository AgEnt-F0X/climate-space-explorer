import { useMemo } from 'react';
import type { ExplainRequest, JargonLabel } from '../../shared/types';
import { buildExplainerPayload } from '../../shared/explainPayload';
import { buildCsvDataset, buildCsvSeries, dictionaryLabelsFor, type ParsedCsv } from '../datasets/csvDataset';
import { useExplainer, type ExplainerSource, type ExplainerStatus } from './useExplainer';
import { summarizeSeries } from '../utils/statsEngine';

export interface JargonState {
  /** Plain-English label (and unit when known) for every header of the uploaded file. */
  labels: Record<string, JargonLabel>;
  status: ExplainerStatus;
  source: ExplainerSource;
}

/** The tier has no bearing on a header translation, so the request never re-fires when it changes. */
const JARGON_TIER = 'explorer' as const;

/**
 * Jargon translator for an uploaded CSV.
 * 1. Instantly labels every column from the deterministic dictionary.
 * 2. Asks `/api/explain` (kind `jargon`) for Gemini's labels and merges the ones that come back.
 *
 * The request is built from dictionary labels only, so an AI answer can never change the payload
 * and re-trigger itself.
 */
export function useJargonLabels(csv: ParsedCsv | null): JargonState {
  const dictionary = useMemo(() => (csv ? dictionaryLabelsFor(csv) : ({} as Record<string, JargonLabel>)), [csv]);

  const request = useMemo<ExplainRequest | null>(() => {
    if (!csv) return null;
    const series = buildCsvSeries(csv, dictionary);
    const active = series[0];
    if (!active) return null;
    const stats = summarizeSeries(active.points, { seriesId: active.meta.id, unit: active.meta.unit });
    return buildExplainerPayload({
      kind: 'jargon',
      tier: JARGON_TIER,
      dataset: buildCsvDataset(csv, series, active.meta.id),
      series: active,
      stats,
      phase: 'explore',
      jargonHeaders: { headers: csv.headers, sampleRows: csv.sampleRows },
    });
  }, [csv, dictionary]);

  const explainer = useExplainer(request);

  const labels = useMemo(() => {
    const merged: Record<string, JargonLabel> = { ...dictionary };
    const fromAi = explainer.source === 'ai' ? explainer.data?.labels : undefined;
    if (csv && fromAi) {
      for (const header of csv.headers) {
        const value = fromAi[header];
        if (typeof value === 'string' && value.trim() !== '') merged[header] = { label: value };
        else if (value && typeof value === 'object' && typeof value.label === 'string' && value.label.trim() !== '') {
          merged[header] = value;
        }
      }
    }
    return merged;
  }, [csv, dictionary, explainer.data, explainer.source]);

  return { labels, status: explainer.status, source: explainer.source };
}
