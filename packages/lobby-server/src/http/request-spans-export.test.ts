/**
 * @module http/request-spans-export.test
 *
 * End to end: with OTEL_* pointing at a local receiver, a request served by
 * `handleRequest` is delivered as a SERVER span with its route template.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { test, expect } from 'vitest';
import { startOtlpTestReceiver } from '@meccg/game-server';

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-spans-export-'));
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

test('exports a server span for an API request', async () => {
  const receiver = await startOtlpTestReceiver();
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = receiver.url;
  process.env.OTEL_EXPORTER_OTLP_PROTOCOL = 'http/json';
  const { initTelemetry, shutdownTelemetry } = await import('../telemetry.js');
  initTelemetry();
  const { handleRequest } = await import('./routes.js');
  const server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  try {
    const r = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/rules/10.16`);
    await r.arrayBuffer();
    await new Promise(resolve => setTimeout(resolve, 50));
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    await shutdownTelemetry();
  }
  const attrs = (span: object): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    for (const a of ((span as { attributes?: unknown }).attributes ?? []) as { key: string; value: Record<string, unknown> }[]) {
      out[a.key] = Object.values(a.value)[0];
    }
    return out;
  };
  const span = receiver.spans().find(s => attrs(s)['http.route'] === '/api/rules/{id}');
  expect(span).toBeDefined();
  expect(span!.kind).toBe(2);
  expect(attrs(span!)).toMatchObject({ 'http.request.method': 'GET', 'http.response.status_code': 401 });
  await receiver.close();
  delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  delete process.env.OTEL_EXPORTER_OTLP_PROTOCOL;
});
