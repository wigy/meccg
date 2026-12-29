/**
 * @module http/forgot-password-link.test
 *
 * The password-reset link must come only from PUBLIC_URL, never from the
 * request's Host or X-Forwarded-Proto headers. Without PUBLIC_URL the route
 * answers 503 whatever the login, so it cannot probe for accounts.
 *
 * PUBLIC_URL is read at module load, so each case imports a fresh module graph.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

const { sendEmail } = vi.hoisted(() => ({ sendEmail: vi.fn() }));
vi.mock('../email/smtp.js', () => ({
  isEmailEnabled: () => true,
  sendEmail,
}));

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-forgot-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let port = 0;

async function start(publicUrl: string | undefined): Promise<void> {
  vi.resetModules();
  if (publicUrl === undefined) delete process.env.PUBLIC_URL;
  else process.env.PUBLIC_URL = publicUrl;
  const { handleRequest } = await import('./routes.js');
  const { createPlayer, findPlayer } = await import('../players/store.js');
  if (!findPlayer('victim')) createPlayer({ name: 'victim', email: 'victim@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  port = (server.address() as AddressInfo).port;
}

/** POST with a spoofed Host header (fetch forbids overriding Host, so use http.request). */
function forgot(login: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      port, method: 'POST', path: '/api/forgot-password',
      headers: { host: 'evil.example', 'x-forwarded-proto': 'https', 'content-type': 'application/json' },
    }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode ?? 0));
    });
    req.on('error', reject);
    req.end(JSON.stringify({ login }));
  });
}

beforeEach(() => { sendEmail.mockReset(); sendEmail.mockResolvedValue(undefined); });
afterEach(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });

describe('forgot-password link', () => {
  test('is built from PUBLIC_URL, not from request headers', async () => {
    await start('https://meccg.test');
    expect(await forgot('victim')).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const text = (sendEmail.mock.calls[0][0] as { text: string }).text;
    expect(text).toContain('https://meccg.test/?reset=');
    expect(text).not.toContain('evil.example');
  });

  test('answers 503 and sends nothing when PUBLIC_URL is unset', async () => {
    await start(undefined);
    expect(await forgot('victim')).toBe(503);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  test('answers 503 for an unknown login too when PUBLIC_URL is unset', async () => {
    await start(undefined);
    expect(await forgot('nobody')).toBe(503);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});
