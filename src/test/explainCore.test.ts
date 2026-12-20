import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ExplainRequest, ExplainResponse, SketchResult } from '../../shared/types';
import { buildDeterministicFallback, buildExplainerPayload, collectAllowedNumbers } from '../../shared/explainPayload';
import {
  callUpstreamLlm,
  handleExplainCore,
  resetReasoningEffortState,
  resolveUpstreamDialect,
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

    const iplRes = buildFallbackExplainer({ ...offTopicReq, question: 'Who won the IPL?' });
    expect(iplRes.answer).toBe("This dataset doesn't cover that.");
  });

  it('overrides false Q&A refusals on science questions, preserves off-topic/spoiler refusals, and returns full peak sentences', () => {
    const ds = buildCityDataset();
    const series = ds.series[0];
    const stats = summarizeSeries(series.points, { seriesId: series.meta.id, unit: series.meta.unit });

    const makeQaReq = (question: string, phase: 'explore' | 'draw-hidden' = 'explore', windowEnd = 2025) =>
      buildExplainerPayload({
        kind: 'qa',
        tier: 'student',
        dataset: ds,
        series,
        stats,
        phase,
        windowStart: 1950,
        windowEnd,
        question,
      });

    const falseRefusalJson = JSON.stringify({
      headline: `${series.meta.label} (1950–2025)`,
      bullets: ['Linear trend across 1950–2025.'],
      takeaway: 'Check the trend.',
      answer: "This dataset doesn't cover that.",
    });

    // Valid science question must never be falsely refused
    const natVarRes = verifyAndGroundResponse(falseRefusalJson, makeQaReq('Is this natural variation?'));
    expect(natVarRes.answer).not.toBe("This dataset doesn't cover that.");
    expect(natVarRes.answer!.length).toBeGreaterThan(20);

    // Truly off-topic question stays refused
    const pastaRes = verifyAndGroundResponse(falseRefusalJson, makeQaReq('Give me a pasta recipe'));
    expect(pastaRes.answer).toBe("This dataset doesn't cover that.");

    // Hidden-year spoiler question during draw-hidden stays refused
    const spoilerJson = JSON.stringify({
      headline: `${series.meta.label} (1950–1995)`,
      bullets: ['Linear trend across 1950–1995.'],
      takeaway: 'Check the trend.',
      answer: "This dataset doesn't cover that.",
    });
    const spoilerRes = verifyAndGroundResponse(spoilerJson, makeQaReq('What happened in 2023?', 'draw-hidden', 1995));
    expect(spoilerRes.answer).toBe("This dataset doesn't cover that.");

    // Peak question fallback returns a full contextual sentence
    const peakFb = buildDeterministicFallback(makeQaReq('Which year was warmest?'));
    expect(peakFb.answer).toContain('The highest value in 1950–2025 was');
    expect(peakFb.answer).toContain('series average');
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

describe('native Gemini adapter (AQ. auth keys)', () => {
  /** The base URL shipped before native keys: the adapter must strip the `/openai` bridge suffix. */
  const OPENAI_BRIDGE = 'https://generativelanguage.googleapis.com/v1beta/openai/';
  const nativeOptions = (apiKey: string, baseUrl = OPENAI_BRIDGE) => ({
    apiKey,
    baseUrl,
    model: 'gemini-3.5-flash-lite',
    reasoningEffort: 'minimal',
  });

  it('routes AQ. keys to native :generateContent with x-goog-api-key only (no bearer, no ?key=)', async () => {
    const req = buildFallbackExplainerRequest();
    const { calls, fetchImpl } = recordingFetch(200, {
      candidates: [{ content: { parts: [{ text: groundedAnswer(req) }] } }],
    });

    const text = await callUpstreamLlm(req, { ...nativeOptions('AQ.unit-test-key'), fetchImpl });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent');
    expect(calls[0].headers['x-goog-api-key']).toBe('AQ.unit-test-key');
    expect(calls[0].headers.Authorization).toBeUndefined();
    expect(calls[0].url).not.toContain('key=');
    expect(calls[0].body).toMatchObject({
      systemInstruction: { parts: [{ text: expect.stringContaining('STRICT GROUNDING') }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(req) }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    expect(calls[0].body).not.toHaveProperty('messages');
    expect(calls[0].body).not.toHaveProperty('reasoning_effort');
    expect(verifyAndGroundResponse(text, req).source).toBe('ai');
  });

  it('detects the dialect from the key prefix and the base URL', () => {
    expect(resolveUpstreamDialect('AQ.abc', OPENAI_BRIDGE)).toBe('gemini-native');
    expect(resolveUpstreamDialect('AQ.abc', 'https://api.openai.com/v1')).toBe('gemini-native');
    expect(resolveUpstreamDialect('AIzaLegacy', OPENAI_BRIDGE)).toBe('openai-compatible');
    expect(resolveUpstreamDialect('AIzaLegacy', 'https://generativelanguage.googleapis.com/v1beta/')).toBe('gemini-native');
    expect(resolveUpstreamDialect('AIzaLegacy', 'https://aiplatform.googleapis.com/v1')).toBe('gemini-native');
    expect(resolveUpstreamDialect('AIzaLegacy', 'not a url')).toBe('openai-compatible');
    expect(resolveUpstreamDialect('sk-other', 'https://api.openai.com/v1')).toBe('openai-compatible');
  });

  it('serves the handler end to end on the native path and never retries a refused call', async () => {
    const req = buildFallbackExplainerRequest();
    const body = Buffer.from(JSON.stringify(req), 'utf8');

    const post = async (fetchImpl: typeof fetch) => {
      const mock = createMockResponse();
      const request = Readable.from([body]) as unknown as BodyCarrierRequest;
      request.method = 'POST';
      request.headers = { 'content-type': 'application/json', 'content-length': String(body.length) };
      await handleExplainCore(request, mock.res, { ...nativeOptions('AQ.unit-test-key'), fetchImpl });
      return mock;
    };

    const live = recordingFetch(200, { candidates: [{ content: { parts: [{ text: groundedAnswer(req) }] } }] });
    const ok = await post(live.fetchImpl);
    expect(ok.status()).toBe(200);
    expect(ok.json<ExplainResponse>().source).toBe('ai');

    // 401/403 must surface as the offline template after exactly one call — never a retry loop.
    for (const status of [400, 401, 403, 404, 429, 500]) {
      const refused = recordingFetch(status, { error: { code: status, message: 'refused' } });
      const offline = await post(refused.fetchImpl);
      expect(refused.calls, `HTTP ${status}: upstream calls`).toHaveLength(1);
      expect(offline.status()).toBe(200);
      expect(offline.json<ExplainResponse>().source).toBe('fallback');
    }
  });

  it('returns null (→ offline template) for a malformed or blocked native response and skips thought parts', async () => {
    const req = buildFallbackExplainerRequest();
    for (const payload of [null, {}, { candidates: [] }, { candidates: [{ content: { parts: [] } }] }, { promptFeedback: { blockReason: 'SAFETY' } }]) {
      const { fetchImpl } = recordingFetch(200, payload);
      expect(await callUpstreamLlm(req, { ...nativeOptions('AQ.unit-test-key'), fetchImpl })).toBeNull();
    }

    const thinking = recordingFetch(200, {
      candidates: [{ content: { parts: [{ text: 'Let me think about this…', thought: true }, { text: groundedAnswer(req) }] } }],
    });
    expect(await callUpstreamLlm(req, { ...nativeOptions('AQ.unit-test-key'), fetchImpl: thinking.fetchImpl })).toBe(
      groundedAnswer(req),
    );
  });

  it('builds bare-native and Vertex Express URLs and tolerates a models/ prefix on the id', async () => {
    const req = buildFallbackExplainerRequest();
    const { calls, fetchImpl } = recordingFetch(200, { candidates: [{ content: { parts: [{ text: '{}' }] } }] });
    const cases: [apiKey: string, baseUrl: string, model: string, endpoint: string][] = [
      ['AIzaLegacy', 'https://generativelanguage.googleapis.com/v1beta/', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'],
      ['AQ.unit-test-key', 'https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.5-flash-lite', 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent'],
      ['AIzaLegacy', 'https://aiplatform.googleapis.com/v1', 'models/gemini-3.5-flash-lite', 'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.5-flash-lite:generateContent'],
      ['AIzaLegacy', 'https://aiplatform.googleapis.com/v1/publishers/google/', 'gemini-3.5-flash-lite', 'https://aiplatform.googleapis.com/v1/publishers/google/models/gemini-3.5-flash-lite:generateContent'],
    ];

    for (const [apiKey, baseUrl, model, endpoint] of cases) {
      await callUpstreamLlm(req, { apiKey, baseUrl, model, reasoningEffort: 'minimal', fetchImpl });
      expect(calls.at(-1)?.url).toBe(endpoint);
    }
  });

  it('keeps the OpenAI-compatible path (bearer token, /chat/completions) for non-AQ. keys on the bridge', async () => {
    const req = buildFallbackExplainerRequest();
    const { calls, fetchImpl } = recordingFetch(200, { choices: [{ message: { content: groundedAnswer(req) } }] });
    resetReasoningEffortState();

    const text = await callUpstreamLlm(req, {
      apiKey: 'AIzaLegacy',
      baseUrl: OPENAI_BRIDGE,
      model: 'gemini-2.5-flash',
      reasoningEffort: 'minimal',
      fetchImpl,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect(calls[0].headers.Authorization).toBe('Bearer AIzaLegacy');
    expect(calls[0].headers['x-goog-api-key']).toBeUndefined();
    expect(calls[0].body).toMatchObject({ model: 'gemini-2.5-flash', reasoning_effort: 'minimal' });
    expect(verifyAndGroundResponse(text, req).source).toBe('ai');
  });

  it('asks the model to coach the sketch after a reveal, and nowhere else', async () => {
    const dataset = buildCityDataset();
    const series = dataset.series[0];
    const stats = summarizeSeries(series.points, { seriesId: series.meta.id, unit: series.meta.unit });
    const sketch: SketchResult = {
      score: 79,
      nrmse: 0.21,
      rmse: 0.35,
      directionMatch: 1,
      bias: 'accurate',
      meanError: 0.1,
      largestGap: { x: 2023, gap: 0.69 },
      userSlopePerDecade: 0.08,
      actualSlopePerDecade: 0.2,
      hiddenStart: 1996,
      hiddenEnd: 2025,
      pointsDrawn: 2,
    };
    const build = (
      kind: 'explain' | 'qa',
      phase: 'explore' | 'draw-revealed',
      withSketch: boolean,
      question?: string,
    ) =>
      buildExplainerPayload({
        kind,
        tier: 'student',
        dataset,
        series,
        stats,
        phase,
        sketch: withSketch ? sketch : null,
        question,
      });

    const { calls, fetchImpl } = recordingFetch(200, { candidates: [{ content: { parts: [{ text: '{}' }] } }] });
    const systemPromptOf = async (request: ExplainRequest) => {
      await callUpstreamLlm(request, { ...nativeOptions('AQ.unit-test-key'), fetchImpl });
      return String(
        (calls.at(-1)?.body.systemInstruction as { parts: { text: string }[] }).parts[0].text,
      );
    };

    const reveal = await systemPromptOf(build('explain', 'draw-revealed', true));
    expect(reveal).toContain('Coach them on it');
    expect(await systemPromptOf(build('explain', 'explore', false))).not.toContain('Coach them on it');
    // A question asked after the reveal is still answered as a question, not forced into coaching.
    const question = await systemPromptOf(build('qa', 'draw-revealed', true, 'Why the gap in 2023?'));
    expect(question).not.toContain('Coach them on it');
    expect(question).toContain("This dataset doesn't cover that.");
  });
});

interface UpstreamCall {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** `fetch` stand-in that records every upstream call and answers with `status` + `payload`. */
function recordingFetch(status: number, payload: unknown): { calls: UpstreamCall[]; fetchImpl: typeof fetch } {
  const calls: UpstreamCall[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

/** A model answer built from the request's own numbers, so it passes the grounding guard by construction. */
function groundedAnswer(req: ExplainRequest): string {
  const fallback = buildDeterministicFallback(req);
  return JSON.stringify({ headline: fallback.headline, bullets: fallback.bullets, takeaway: fallback.takeaway });
}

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
