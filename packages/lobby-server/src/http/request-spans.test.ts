/**
 * @module http/request-spans.test
 *
 * One SERVER span per `/api/` request through `handleRequest`, grouped by
 * route template; none for static files.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { context, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { TracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace';

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-spans-test-'));
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

const exporter = new InMemorySpanExporter();
const provider = new TracerProvider({ spanProcessors: [new SimpleSpanProcessor({ exporter })] });
let server: http.Server;
let base = '';

beforeAll(async () => {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  trace.setGlobalTracerProvider(provider);
  const { handleRequest } = await import('./routes.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  context.disable();
});

beforeEach(() => { exporter.reset(); });

/** Fetch, then wait for the span to be finished (it ends as the response closes). */
async function get(p: string): Promise<number> {
  const r = await fetch(base + p);
  await r.arrayBuffer();
  await new Promise(resolve => setTimeout(resolve, 50));
  return r.status;
}

describe('request spans', () => {
  test('a pattern route reports its template, never the actual id', async () => {
    await get('/api/rules/10.16');
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].kind).toBe(1);
    expect(spans[0].name).toBe('GET /api/rules/{id}');
    expect(spans[0].attributes).toMatchObject({
      'http.request.method': 'GET',
      'http.route': '/api/rules/{id}',
      'http.response.status_code': 401,
    });
  });

  test('an exact route reports its path', async () => {
    await get('/api/changelog');
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].attributes['http.route']).toBe('/api/changelog');
  });

  test('an unknown API path has a span without http.route', async () => {
    await get('/api/no-such');
    const spans = exporter.getFinishedSpans();
    expect(spans).toHaveLength(1);
    expect(spans[0].attributes['http.route']).toBeUndefined();
    expect(spans[0].attributes['http.request.method']).toBe('GET');
  });

  test('static files have no span', async () => {
    await get('/index.html');
    expect(exporter.getFinishedSpans()).toHaveLength(0);
  });
});
