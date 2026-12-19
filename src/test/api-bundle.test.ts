import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Readable } from 'node:stream';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ExplainRequest, ExplainResponse } from '../../shared/types';
import { buildExplainerPayload } from '../../shared/explainPayload';
import { buildCityDataset } from '../datasets/registry';
import { summarizeSeries } from '../utils/statsEngine';

type BundledHandler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

function makeMockRes() {
  let statusCode = 200;
  let raw = '';
  const headers: Record<string, string> = {};
  const res = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(v: number) {
      statusCode = v;
    },
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = v;
    },
    end(chunk?: string) {
      if (chunk) raw += chunk;
    },
  } as unknown as ServerResponse;

  return {
    res,
    status: () => statusCode,
    headers,
    json: <T>() => JSON.parse(raw) as T,
  };
}

describe('api/explain.ts esbuild Node bundle proof', () => {
  let tempDir = '';
  let bundledHandler: BundledHandler;
  const savedKey = process.env.LLM_API_KEY;

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'explain-bundle-'));
    const outfile = join(tempDir, 'explain.mjs');

    await build({
      entryPoints: [resolve(process.cwd(), 'api/explain.ts')],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
    });

    const mod = (await import(pathToFileURL(outfile).href)) as { default: BundledHandler };
    bundledHandler = mod.default;
  });

  afterAll(() => {
    if (savedKey === undefined) delete process.env.LLM_API_KEY;
    else process.env.LLM_API_KEY = savedKey;
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('bundles cleanly with esbuild and returns HTTP 200 + valid fallback JSON when LLM_API_KEY is empty', async () => {
    process.env.LLM_API_KEY = '';

    const ds = buildCityDataset();
    const series = ds.series[0];
    const stats = summarizeSeries(series.points, { seriesId: series.meta.id, unit: series.meta.unit });
    const payload = buildExplainerPayload({
      kind: 'explain',
      tier: 'student',
      dataset: ds,
      series,
      stats,
      phase: 'explore',
    }) as ExplainRequest;

    const bodyStr = JSON.stringify(payload);
    const req = Readable.from([Buffer.from(bodyStr, 'utf8')]) as unknown as IncomingMessage;
    req.method = 'POST';
    req.headers = {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(bodyStr, 'utf8')),
    };

    const mockRes = makeMockRes();
    await bundledHandler(req, mockRes.res);

    expect(mockRes.status()).toBe(200);
    expect(mockRes.headers['content-type']).toMatch(/application\/json/);

    const json = mockRes.json<ExplainResponse>();
    expect(typeof json.headline).toBe('string');
    expect(json.headline.length).toBeGreaterThan(0);
    expect(Array.isArray(json.bullets)).toBe(true);
    expect(json.bullets.length).toBeGreaterThanOrEqual(2);
    expect(typeof json.takeaway).toBe('string');
    expect(json.source).toBe('fallback');
  });
});
