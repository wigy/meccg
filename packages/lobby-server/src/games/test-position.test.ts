/**
 * @module games/test-position.test
 *
 * The test API: only on test servers, only for signed-in players, and what it
 * stores is the save of the pair's next game.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-test-position-'));
process.env.HOME = home;
process.env.SAVE_DIR = path.join(home, 'saves');
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let base = '';
let alice = '';

beforeAll(async () => {
  const { handleRequest } = await import('../http/routes.js');
  const { createPlayer } = await import('../players/store.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  for (const name of ['Alice', 'Bob']) createPlayer({ name, email: `${name}@example.com`, passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  alice = `meccg-session=${signLobbyToken('Alice')}`;
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });

beforeEach(() => {
  process.env.TEST_API = '1';
  delete process.env.SHIPWERK_API_TOKEN;
  fs.rmSync(process.env.SAVE_DIR!, { recursive: true, force: true });
});

const position = { you: { companies: [{ site: 'tw-413', characters: ['Aragorn II'] }] } };

async function post(body: unknown, cookie = alice): Promise<{ status: number; body: Record<string, unknown> }> {
  const res = await fetch(`${base}/api/test/position`, {
    method: 'POST', headers: { 'content-type': 'application/json', cookie }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() as Record<string, unknown> };
}

const saves = (): string[] => fs.existsSync(process.env.SAVE_DIR!) ? fs.readdirSync(process.env.SAVE_DIR!) : [];

describe('POST /api/test/position', () => {
  test('stores the save of the next game against the opponent', async () => {
    expect(await post(position)).toMatchObject({ status: 200, body: { opponent: 'AI-Pseudo' } });
    expect(saves()).toEqual(['ai-pseudo_vs_alice-autosave.json']);
    expect((await post({ ...position, against: 'bob' })).body.opponent).toBe('Bob');
    const save = JSON.parse(fs.readFileSync(path.join(process.env.SAVE_DIR!, 'alice_vs_bob-autosave.json'), 'utf-8')) as { nameToPlayerId: object; state: object };
    expect(save.nameToPlayerId).toEqual({ alice: 'p1', bob: 'p2' });
    expect(save.state).toMatchObject({ cheated: true });
    expect(save.state).not.toHaveProperty('cardPool');
  });

  test('replaces an earlier save of the pair', async () => {
    fs.mkdirSync(process.env.SAVE_DIR!, { recursive: true });
    fs.writeFileSync(path.join(process.env.SAVE_DIR!, 'ai-pseudo_vs_alice.json'), '{}');
    expect((await post(position)).status).toBe(200);
    expect(saves()).toEqual(['ai-pseudo_vs_alice-autosave.json']);
  });

  test('refuses what it cannot use and stores nothing', async () => {
    expect((await post({ ...position, against: 'nobody' })).status).toBe(400);
    expect((await post({ ...position, against: '../../evil' })).status).toBe(400);
    expect((await post({ ...position, against: 'alice' })).status).toBe(400);
    expect((await post({ you: {} })).body.problems).toContain('you: needs a company');
    expect((await post(position, '')).status).toBe(401);
    expect(saves()).toEqual([]);
  });

  test('does not exist unless it is a test server', async () => {
    delete process.env.TEST_API;
    expect((await post(position)).status).toBe(404);
    process.env.TEST_API = '1';
    process.env.SHIPWERK_API_TOKEN = 'production';
    expect((await post(position)).status).toBe(404);
    expect(saves()).toEqual([]);
  });
});
