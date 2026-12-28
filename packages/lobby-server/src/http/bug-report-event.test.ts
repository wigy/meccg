/**
 * @module http/bug-report-event.test
 *
 * `bug_report.sent` is emitted when the report is filed with Shipwerk, the
 * production path, and carries no attributes or report text.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest';
import { logs } from '@opentelemetry/api';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';

process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-bugevent-test-'));
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

vi.mock('../requests/shipwerk.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  fileRequest: vi.fn(() => Promise.resolve('req-1')),
}));
vi.mock('../config.js', async importOriginal => ({
  ...(await importOriginal<object>()),
  shipwerkApi: () => ({ url: 'http://shipwerk.invalid', token: 't' }),
}));

const records = new InMemoryLogRecordExporter();
const provider = new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] });
let server: http.Server;
let base = '';
let cookie = '';

beforeAll(async () => {
  logs.setGlobalLoggerProvider(provider);
  const { handleRequest } = await import('./routes.js');
  const { createPlayer } = await import('../players/store.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  cookie = `meccg-session=${signLobbyToken('alice')}`;
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
});

describe('bug report event (Shipwerk path)', () => {
  test('a filed bug report emits bug_report.sent without the text', async () => {
    const res = await fetch(base + '/api/mail/bug-report', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ subject: 'secret subject', body: 'secret body' }),
    });
    await res.arrayBuffer();
    expect(res.status).toBe(200);
    const found = records.getFinishedLogRecords();
    expect(found).toHaveLength(1);
    expect(found[0].eventName).toBe('bug_report.sent');
    expect(found[0].attributes).toEqual({});
    expect(JSON.stringify(found[0]).includes('secret')).toBe(false);
  });
});
