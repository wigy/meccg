/**
 * @module telemetry-export.test
 *
 * A reported error really leaves the process: {@link initTelemetry} starts the
 * SDK from the `OTEL_*` variables and the report arrives at an OTLP receiver.
 * In its own file because the SDK registers itself globally.
 */

import * as http from 'http';
import type { AddressInfo } from 'net';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { initTelemetry, reportError, shutdownTelemetry } from './telemetry.js';

const received: { url: string; body: string }[] = [];
const receiver = http.createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c: Buffer) => chunks.push(c));
  req.on('end', () => {
    received.push({ url: req.url ?? '', body: Buffer.concat(chunks).toString('utf8') });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
});

beforeAll(async () => {
  await new Promise<void>(resolve => { receiver.listen(0, '127.0.0.1', resolve); });
  const { port } = receiver.address() as AddressInfo;
  vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', `http://127.0.0.1:${port}/otlp`);
  vi.stubEnv('OTEL_METRICS_EXPORTER', 'none');
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await new Promise(resolve => { receiver.close(resolve); });
});

test('a reported error reaches the configured receiver', async () => {
  initTelemetry();
  reportError(new RangeError('export probe'), 'exportProbe');
  await shutdownTelemetry(); // flushes
  const logs = received.filter(r => r.url === '/otlp/v1/logs');
  expect(logs).toHaveLength(1);
  expect(logs[0].body).toContain('export probe');
  expect(logs[0].body).toContain('exportProbe');
});
