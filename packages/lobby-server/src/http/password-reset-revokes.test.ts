/**
 * @module http/password-reset-revokes.test
 *
 * A successful POST /api/reset-password logs the account out everywhere
 * else: a session cookie issued before the reset answers 401, while the
 * cookie the reset itself returns keeps working.
 *
 * HOME is pointed at a throwaway directory before `routes.ts` is imported,
 * because the player store resolves its paths from it at module load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-reset-revokes-test-'));
process.env.HOME = home;
process.env.PLAYERS_DIR = path.join(home, 'players');
process.env.DELETED_PLAYERS_DIR = path.join(home, 'players-deleted');
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let base = '';

const post = (p: string, body: unknown) => fetch(base + p, { method: 'POST', body: JSON.stringify(body) });
const me = (cookie: string) => fetch(base + '/api/me', { headers: { cookie } });
const cookieOf = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

beforeAll(async () => {
  const { handleRequest } = await import('./routes.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  vi.useRealTimers();
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('password reset revokes other sessions', () => {
  test('the old cookie is rejected and the reset cookie works', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));

    const registered = await post('/api/register', { name: 'resetter', email: 'resetter@example.com', password: 'old-secret' });
    expect(registered.status).toBe(201);
    const oldCookie = cookieOf(registered);
    expect((await me(oldCookie)).status).toBe(200);

    vi.setSystemTime(new Date('2027-01-01T12:00:05Z'));
    const { findPlayer } = await import('../players/store.js');
    const { signPasswordResetToken } = await import('../auth/jwt.js');
    const token = signPasswordResetToken('resetter', findPlayer('resetter')!.passwordHash!);

    const reset = await post('/api/reset-password', { token, password: 'new-secret' });
    expect(reset.status).toBe(200);
    const newCookie = cookieOf(reset);

    expect((await me(oldCookie)).status).toBe(401);
    const fresh = await me(newCookie);
    expect(fresh.status).toBe(200);
    expect((await fresh.json() as { name: string }).name).toBe('resetter');
  });
});
