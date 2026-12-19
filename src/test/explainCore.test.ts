import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExplainRequest, ExplainResponse } from '../../shared/types';
import { buildExplainerPayload, collectAllowedNumbers } from '../../shared/explainPayload';
import {
  callUpstreamLlm,
  handleExplainCore,
  resetReasoningEffortState,
  sentencePassesGrounding,
  verifyAndGroundResponse,
  type BodyCarrierRequest,
} from '../../server/explainCore';
import { buildCityDataset, buildEarthSunDataset, getSeries, resolvePins } from '../datasets/registry';
import { buildFallbackExplainer } from '../api/fallbackExplainer';
import { correlationInfo, summarizeSeries } from '../utils/statsEngine';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

afterEach(() => {
  resetReasoningEffortState();
});

describe('Grounding Guard v2 (sentencePassesGrounding)', () => {
  const allowed = [0.85, 1.28, 0.03, 0.91, -0.12, 62];
  const windowRange: [number, number] = [1950, 1995];
  const pinYears = [1991, 1992];

  it('keeps rounded payload numbers, visible years, pin years, and small plain counts like "Grades 7–12"', () => {
    expect(sentencePassesGrounding('Temperatures rose by 0.85 °C across 1950–1995.', allowed, windowRange, pinYears)).toBe(true);
    expect(sentencePassesGrounding('Mount Pinatubo cooled 1992 by −0.12 °C.', allowed, windowRange, pinYears)).toBe(true);
    expect(sentencePassesGrounding('Built for Grades 7–12 exploring 3 key patterns.', allowed, windowRange, pinYears)).toBe(true);
    expect(sentencePassesGrounding('Trend explains R² = 0.91 with a 62% rise.', allowed, windowRange, pinYears)).toBe(true);
  });

  it('rejects invented metrics (4.7 °C, 87%) and hidden-zone years (2020) pre-reveal', () => {
    expect(sentencePassesGrounding('Warming reached 4.7 °C in this record.', allowed, windowRange, pinYears)).toBe(false);
    expect(sentencePassesGrounding('Values climbed by 87% overall.', allowed, windowRange, pinYears)).toBe(false);
    expect(sentencePassesGrounding('In 2020 temperatures jumped sharply.', allowed, windowRange, pinYears)).toBe(false);
    expect(sentencePassesGrounding('Temperatures rose by 25% recently.', allowed, windowRange, pinYears)).toBe(false);
  });

  it('replaces a single ungrounded bullet with template, and falls back completely if headline or >1 bullet fails', () => {
    const req = buildFallbackExplainerRequest();
    const partial = JSON.stringify({
      headline: 'Steady warming through 1995',
      bullets: [
        'Values shifted by 0.41 °C between 1950 and 1995.',
        'An invented 4.7 °C spike happened.', // single bad bullet
      ],
      takeaway: 'Look at the 1950–1995 slope.',
    });
    const resPartial = verifyAndGroundResponse(partial, req);
    expect(resPartial.source).toBe('ai');
    expect(resPartial.bullets[0]).toBe('Values shifted by 0.41 °C between 1950 and 1995.');
    expect(resPartial.bullets[1]).not.toContain('4.7 °C');

    // Headline fails grounding -> full fallback
    const badHeadline = JSON.stringify({
      headline: 'In 2024 temperatures reached 9.9 °C',
      bullets: ['Values shifted by 0.41 °C between 1950 and 1995.'],
      takeaway: 'Steady trend.',
    });
    expect(verifyAndGroundResponse(badHeadline, req).source).toBe('fallback');

    // > 1 bullet fails grounding -> full fallback
    const twoBadBullets = JSON.stringify({
      headline: 'Steady warming through 1995',
      bullets: [
        'Invented 4.7 °C spike.',
        'Another fake 87% rise in 2022.',
      ],
      takeaway: 'Steady trend.',
    });
    expect(verifyAndGroundResponse(twoBadBullets, req).source).toBe('fallback');
  });
});

describe('Payload builder & deterministic fallback', () => {
  it('never leaks raw DataPoint arrays and caps questions at 200 chars', () => {
    const ds = buildCityDataset();
    const series = ds.series[0];
    const stats = summarizeSeries(series.points, { seriesId: series.meta.id, unit: series.meta.unit });
    const longQuestion = 'Why is Mumbai warming? '.repeat(20);

    const payload = buildExplainerPayload({
      kind: 'qa',
      tier: 'student',
      dataset: ds,
      series,
      stats,
      phase: 'explore',
      question: longQuestion,
    });

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('"points"');
    expect(payload.question?.length).toBeLessThanOrEqual(200);
    expect(payload.dataset.from).toBe(1950);
    expect(payload.dataset.to).toBe(2025);
  });

  it('produces grounded fallback responses for all tiers and refuses off-topic questions', () => {
    const ds = buildEarthSunDataset({ active: 'temp', overlay: true });
    const series = getSeries(ds, 'temp')!;
    const stats = summarizeSeries(series.points, {
      seriesId: series.meta.id,
      unit: series.meta.unit,
      correlations: [
        correlationInfo(series.points, 'sunspots', 'Sunspot number', getSeries(ds, 'sunspots')!.points),
        correlationInfo(series.points, 'co2', 'Atmospheric CO₂', getSeries(ds, 'co2')!.points),
      ],
    });
    const pins = resolvePins(ds).map((r) => ({ x: r.pin.x, title: r.pin.title }));

    for (const tier of ['explorer', 'student', 'scientist'] as const) {
      const req = buildExplainerPayload({
        kind: 'explain',
        tier,
        dataset: ds,
        series,
        stats,
        phase: 'explore',
        pins,
      });
      const fb = buildFallbackExplainer(req);
      const allowedNums = collectAllowedNumbers(req);
      expect(fb.bullets.length).toBeGreaterThanOrEqual(2);
      for (const text of [fb.headline, ...fb.bullets, fb.takeaway]) {
        expect(
          sentencePassesGrounding(text, allowedNums, [ds.startYear, ds.endYear], pins.map((p) => Math.round(p.x))),
        ).toBe(true);
      }
    }

    const offTopicReq: ExplainRequest = {
      kind: 'qa',
      tier: 'student',
      dataset: { id: ds.id, title: ds.title, seriesLabel: series.meta.label, unit: series.meta.unit, from: 1880, to: 2025, origin: 'snapshot', phase: 'explore' },
      stats,
      question: 'Give me a good pasta recipe for dinner',
    };
    const offTopicRes = buildFallbackExplainer(offTopicReq);
    expect(offTopicRes.answer).toBe("This dataset doesn't cover that.");
  });
});

describe('reasoning_effort handling & HTTP hardening', () => {
  it('attaches reasoning_effort only for generativelanguage.googleapis.com and retries once without it on HTTP 400', async () => {
    const req = buildFallbackExplainerRequest();
    const bodies: Record<string, unknown>[] = [];

    const mockFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (bodies.length === 1) {
        return new Response('Bad Request', { status: 400 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"headline":"Mumbai 1950–1995","bullets":["Rate +0.10 °C per decade."],"takeaway":"Steady rise."}' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    await callUpstreamLlm(req, {
      apiKey: 'test-key',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: 'gemini-2.5-flash',
      reasoningEffort: 'minimal',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(bodies).toHaveLength(2);
    expect(bodies[0].reasoning_effort).toBe('minimal');
    expect(bodies[1].reasoning_effort).toBeUndefined();

    // Subsequent call remembers 400 and skips reasoning_effort immediately
    await callUpstreamLlm(req, {
      apiKey: 'test-key',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      model: 'gemini-2.5-flash',
      reasoningEffort: 'minimal',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(bodies).toHaveLength(3);
    expect(bodies[2].reasoning_effort).toBeUndefined();

    // Non-Google host never sends reasoning_effort
    resetReasoningEffortState();
    await callUpstreamLlm(req, {
      apiKey: 'test-key',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      reasoningEffort: 'minimal',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });
    expect(bodies[3].reasoning_effort).toBeUndefined();
  });

  it('rejects non-POST with 405 and oversized bodies (>64 KB) with 413', async () => {
    const getRes = createMockResponse();
    const getReq = Readable.from([]) as unknown as BodyCarrierRequest;
    getReq.method = 'GET';
    getReq.headers = {};
    await handleExplainCore(getReq, getRes.res, { apiKey: '' });
    expect(getRes.status()).toBe(405);

    const hugeRes = createMockResponse();
    const hugeReq = Readable.from([Buffer.alloc(70_000, 65)]) as unknown as BodyCarrierRequest;
    hugeReq.method = 'POST';
    hugeReq.headers = {};
    await handleExplainCore(hugeReq, hugeRes.res, { apiKey: '' });
    expect(hugeRes.status()).toBe(413);
  });
});

function buildFallbackExplainerRequest(): ExplainRequest {
  const ds = buildCityDataset();
  const series = ds.series[0];
  const stats = summarizeSeries(series.points, { seriesId: series.meta.id, unit: series.meta.unit });
  return buildExplainerPayload({
    kind: 'explain',
    tier: 'student',
    dataset: ds,
    series,
    stats,
    phase: 'draw-hidden',
    windowStart: 1950,
    windowEnd: 1995,
  });
}

export function createMockResponse() {
  let statusCode = 200;
  let body = '';
  const headers: Record<string, string> = {};
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk?: string) {
      if (chunk) body += chunk;
    },
  } as unknown as ServerResponse;

  return {
    res,
    status: () => statusCode,
    headers,
    json: <T = ExplainResponse>() => JSON.parse(body) as T,
  };
}

export type { IncomingMessage };
