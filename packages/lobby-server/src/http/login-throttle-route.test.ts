/**
 * @module http/login-throttle-route.test
 *
 * POST /api/login refuses a name with 429 after ten failed logins, whether or
 * not the name exists, even when the password is then correct. Other names
 * are unaffected.
 *
 * HOME is pointed at a throwaway directory before `routes.ts` is imported,
 * because the player store resolves its paths from it at module load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-login-throttle-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let base = '';

const post = (p: string, body: unknown) => fetch(base + p, { method: 'POST', body: JSON.stringify(body) });
const login = (name: string, password: string) => post('/api/login', { name, password });

beforeAll(async () => {
  const { handleRequest } = await import('./routes.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  for (const name of ['victim', 'bystander', 'vic tim', 'burster']) {
    const res = await post('/api/register', { name, email: `${name}@example.com`, password: 'secret-pw' });
    expect(res.status).toBe(201);
  }
});

afterAll(() => {
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('login throttle route', () => {
  test('ten wrong passwords answer 401, then the name is refused with 429', async () => {
    for (let i = 0; i < 10; i++) expect((await login('victim', 'wrong')).status).toBe(401);

    const blocked = await login('victim', 'wrong');
    expect(blocked.status).toBe(429);
    const retryAfter = Number(blocked.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
    expect((await blocked.json() as { error: string }).error).toMatch(/^Too many failed logins; try again in \d+ minutes$/);

    expect((await login('victim', 'secret-pw')).status).toBe(429);
  });

  test('a different player can still log in', async () => {
    expect((await login('bystander', 'secret-pw')).status).toBe(200);
  });

  test('other spellings of a blocked name share its counter and its block', async () => {
    // 'vic tim', 'vic_tim', 'Vic-Tim' and 'vic.tim' all reach the same account.
    expect((await login('vic-tim', 'secret-pw')).status).toBe(200);
    for (const spelling of ['vic tim', 'vic_tim', 'Vic-Tim', 'vic.tim']) {
      for (let i = 0; i < 2; i++) expect((await login(spelling, 'wrong')).status).toBe(401);
    }
    expect((await login('VIC@TIM', 'wrong')).status).toBe(401);
    expect((await login('vic+tim', 'wrong')).status).toBe(401);
    for (const spelling of ['vic tim', 'vic-tim', 'VIC_TIM', 'vic.tim']) {
      expect((await login(spelling, 'secret-pw')).status).toBe(429);
    }
  });

  test('parallel wrong passwords get only ten answers, the rest are refused', async () => {
    // All pass the first block check before any scrypt run finishes, so the
    // route has to check again after verifying the password.
    const statuses = (await Promise.all(
      Array.from({ length: 40 }, (_, i) => login('burster', `wrong-${i}`)),
    )).map(r => r.status);
    expect(statuses.filter(s => s === 401)).toHaveLength(10);
    expect(statuses.filter(s => s === 429)).toHaveLength(30);
    expect((await login('burster', 'secret-pw')).status).toBe(429);
  });

  test('a name that does not exist also reaches 429 after ten tries', async () => {
    for (let i = 0; i < 10; i++) expect((await login('nobody-here', 'wrong')).status).toBe(401);
    expect((await login('nobody-here', 'wrong')).status).toBe(429);
  });
});
