/**
 * @module http/routes.test
 *
 * Request matrix for the lobby's pattern routes (`API_PATTERN_ROUTES`,
 * `SYSTEM_PATTERN_ROUTES`): each request goes through `handleRequest` on a
 * real HTTP server and must hit the expected route, guard and response.
 * Covers first-match order (exact routes before pattern routes), method
 * fall-through to static files, the master-key gate, and the standard 500
 * error scaffold on every system route.
 *
 * HOME is pointed at a throwaway directory before `routes.ts` is imported,
 * because the player, mail and secrets stores resolve their paths from it at
 * module load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest';

// The route is tested for its status codes; the child process is covered in replay-ask.test.ts.
const { askReplay } = vi.hoisted(() => ({ askReplay: vi.fn() }));
vi.mock('../games/replay-ask.js', () => ({ askReplay }));

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-routes-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let server: http.Server;
let base = '';
let alice = '';
let admin = '';
let mailId = '';

/** Two minimal recorded games: `gdone-1` ends in game-over, `glive-1` does not. */
function writeReplayFixtures(): void {
  const dir = path.join(home, '.meccg', 'logs', 'games');
  fs.mkdirSync(dir, { recursive: true });
  const players = ['p1', 'p2'].map(id => ({
    id, name: id, hand: [], playDeck: [], siteDeck: [], discardPile: [], sideboard: [], siteDiscardPile: [],
    killPile: [], outOfPlayPile: [], companies: [], characters: {}, agents: [],
  }));
  const line = (stateSeq: number, phase: string): string => JSON.stringify({
    ts: '2026-08-01T10:00:00.000Z', event: 'state', stateSeq, reason: 'x', turn: 1, phase, activePlayer: 'p1',
    legalActions: {},
    state: {
      gameId: 'g', stateSeq, players, activePlayer: 'p1', turnNumber: 1, startingPlayer: 'p1',
      phaseState: { phase, winner: null, finalScores: {}, finishedPlayers: [], winReason: 'last-player' },
    },
  });
  fs.writeFileSync(path.join(dir, 'gdone-1.jsonl'), [line(1, 'game-over')].join('\n') + '\n');
  fs.writeFileSync(path.join(dir, 'glive-1.jsonl'), [line(1, 'organization')].join('\n') + '\n');
}

beforeAll(async () => {
  const { handleRequest } = await import('./routes.js');
  const { createPlayer } = await import('../players/store.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  createPlayer({ name: 'admin', email: 'admin@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  alice = `meccg-session=${signLobbyToken('alice')}`;
  admin = `meccg-session=${signLobbyToken('admin')}`;
  const sent = await fetch(`${base}/api/system/mail`, {
    method: 'POST',
    headers: { authorization: 'Bearer test-master-key' },
    body: JSON.stringify({ recipients: ['alice'], from: 'sys', sender: 'system', topic: 'general', body: 'b', subject: 's' }),
  });
  writeReplayFixtures();
  mailId = (await sent.json() as { id: string }).id;
});

afterAll(() => {
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('rules routes', () => {
  const get = (p: string, cookie?: string) => fetch(base + p, { headers: cookie ? { cookie } : {} });

  test('GET /api/rules searches by rule number and words', async () => {
    const byId = await get('/api/rules?q=10.3', alice);
    expect(byId.status).toBe(200);
    const { results } = await byId.json() as { results: { id: string }[] };
    expect(results[0].id).toBe('10.3');

    const words = await get('/api/rules?q=hazard%20limit', alice);
    const found = await words.json() as { results: { text: string }[] };
    expect(found.results.length).toBeGreaterThan(0);
    expect(found.results.length).toBeLessThanOrEqual(50);

    const limited = await (await get('/api/rules?q=the&limit=3', alice)).json() as { results: unknown[] };
    expect(limited.results).toHaveLength(3);
  });

  test('GET /api/rules rejects bad queries and anonymous callers', async () => {
    expect((await get('/api/rules?q=a', alice)).status).toBe(400);
    expect((await get('/api/rules', alice)).status).toBe(400);
    expect((await get('/api/rules?q=hazard&limit=0', alice)).status).toBe(400);
    expect((await get('/api/rules?q=hazard')).status).toBe(401);
  });

  test('GET /api/rules/:id returns one rule or 404', async () => {
    const ok = await get('/api/rules/1.3.2', alice);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { entry: { id: string } }).entry.id).toBe('1.3.2');
    expect((await get('/api/rules/99.99', alice)).status).toBe(404);
    expect((await get('/api/rules/1.3.2')).status).toBe(401);
  });
});

describe('lobby pattern routes', () => {
  test('dispatch, guards and fall-through match the request matrix', async () => {
    // [method, path, caller, expected status, expected body (substring)]
    const matrix: [string, string, 'anon' | 'alice' | 'admin' | 'master' | 'badkey', number, string][] = [
      ['GET', '/api/scoreboard/players/alice', 'anon', 401, '"Not logged in"'],
      ['GET', '/api/scoreboard/players/alice', 'alice', 200, '{"name":"alice","games":[]}'],
      ['GET', '/api/scoreboard/players/', 'alice', 400, 'Player name is required'],
      ['GET', '/api/scoreboard/players/%E0', 'alice', 500, 'Failed to load player games'],
      ['POST', '/api/scoreboard/players/alice', 'alice', 404, 'Not found'],
      ['GET', '/api/replay/g1/frames/0', 'alice', 400, 'A seat is required'],
      ['GET', '/api/replay/g1/frames/0?seat=p1', 'alice', 404, 'No such replay frame'],
      ['GET', '/api/replay/g1', 'alice', 404, 'No replayable recording'],
      ['GET', '/api/replay/a/b', 'alice', 404, 'Not found'],
      ['GET', '/api/admin/users/alice', 'alice', 403, 'Admin access required'],
      ['GET', '/api/admin/users/alice', 'admin', 200, '"pendingTopUp":0'],
      ['GET', '/api/admin/users/nobody', 'admin', 404, 'Player not found'],
      ['POST', '/api/admin/users/alice/credits/top-up', 'admin', 400, 'No credits consumed'],
      ['GET', '/api/admin/requests/ai/abc', 'admin', 404, 'Request not found'],
      ['GET', '/api/admin/requests/xx/abc', 'admin', 404, 'Not found'],
      ['POST', '/api/admin/requests/ai/abc/renew', 'admin', 404, 'Request not found'],
      ['DELETE', '/api/admin/requests/ai/abc', 'admin', 404, 'Request not found'],
      ['PUT', '/api/admin/requests/ai/abc', 'admin', 404, 'Not found'],
      ['DELETE', '/api/my-decks/current', 'alice', 404, 'Not found'],
      ['DELETE', '/api/my-decks/', 'alice', 400, 'Deck ID required'],
      ['DELETE', '/api/my-decks/currentx', 'alice', 404, 'Deck not found'],
      ['GET', '/api/my-decks/nodeck', 'alice', 404, 'Not found'],
      ['GET', '/api/mail/inbox/abc', 'alice', 404, 'Message not found'],
      ['GET', '/api/mail/inbox/XYZ', 'alice', 404, 'Not found'],
      ['GET', '/api/mail/inbox/MAIL', 'alice', 200, '"subject":"s"'],
      ['POST', '/api/mail/inbox/MAIL/approve', 'alice', 403, 'Only reviewers can approve or decline'],
      ['POST', '/api/mail/inbox/abc/approve', 'admin', 404, 'Message not found'],
      ['POST', '/api/mail/inbox/MAIL/implement', 'alice', 403, 'Only reviewers can implement'],
      ['POST', '/api/mail/inbox/abc/implement', 'admin', 404, 'Message not found'],
      ['GET', '/api/system/players/alice/credits', 'badkey', 403, 'Invalid master key'],
      ['GET', '/api/system/whatever', 'master', 404, 'Unknown system endpoint'],
      ['GET', '/api/system/mail/alice/unread', 'master', 200, '{"unreadCount":0}'],
      ['GET', '/api/system/mail/ALICE/unread', 'master', 404, 'Unknown system endpoint'],
      ['PUT', '/api/system/mail/alice/abc', 'master', 500, 'Failed to update message'],
      ['GET', '/api/system/mail/alice/abc', 'master', 404, 'Unknown system endpoint'],
      ['POST', '/api/system/players/nobody/credits/top-up', 'master', 404, 'Player not found'],
      ['GET', '/api/system/players/alice/credits', 'master', 200, '{"name":"alice","credits":'],
      ['GET', '/api/system/players/nobody/credits', 'master', 404, 'Player not found'],
      ['GET', '/api/system/players/%E0/credits', 'master', 500, 'Failed to read credits'],
      ['DELETE', '/api/system/players/alice/credits', 'master', 404, 'Unknown system endpoint'],
      ['GET', '/api/system/games/g-2/log', 'master', 404, 'No log file for game g-2'],
      ['GET', '/api/system/games/G.1/log', 'master', 404, 'Unknown system endpoint'],
      ['DELETE', '/api/system/mail/alice/MAIL', 'master', 200, '{"ok":true}'],
      ['DELETE', '/api/system/mail/alice/MAIL', 'master', 404, 'Message not found'],
    ];
    const headers = {
      anon: {},
      alice: { cookie: alice },
      admin: { cookie: admin },
      master: { authorization: 'Bearer test-master-key' },
      badkey: { authorization: 'Bearer wrong' },
    };
    const results: string[] = [];
    const expected: string[] = [];
    for (const [method, urlPath, caller, status, body] of matrix) {
      const res = await fetch(base + urlPath.replace('MAIL', mailId), { method, headers: headers[caller] });
      const text = await res.text();
      results.push(`${method} ${urlPath} -> ${res.status} ${text.includes(body) ? body : text}`);
      expected.push(`${method} ${urlPath} -> ${status} ${body}`);
    }
    expect(results).toEqual(expected);
  });
});

describe('replay god view route', () => {
  test('200 for a finished game, 404 for an unfinished one, 400 without a seat', async () => {
    const get = async (p: string): Promise<{ status: number; body: string }> => {
      const res = await fetch(base + p, { headers: { cookie: alice } });
      return { status: res.status, body: await res.text() };
    };
    const done = await get('/api/replay/gdone-1/frames/0?seat=p1&god=1');
    expect(done.status).toBe(200);
    expect(done.body).toContain('"legalActions":[]');
    const live = await get('/api/replay/glive-1/frames/0?seat=p1&god=1');
    expect(live.status).toBe(404);
    expect(live.body).toContain('God view is only available for finished games');
    expect((await get('/api/replay/glive-1/frames/0?seat=p1')).status).toBe(200);
    expect((await get('/api/replay/gdone-1/frames/0?god=1')).status).toBe(400);
  });
});

describe('replay ask-ai route', () => {
  const post = async (p: string, body: unknown, cookie: string | null = alice): Promise<{ status: number; body: string }> => {
    const res = await fetch(base + p, {
      method: 'POST',
      headers: cookie ? { cookie } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });
    return { status: res.status, body: await res.text() };
  };
  const url = '/api/replay/gdone-1/frames/3/ask-ai';

  test('maps each askReplay outcome to its status code', async () => {
    askReplay.mockResolvedValueOnce({ status: 'ok', agent: 'h2', lines: ['x'], elapsedMs: 5 });
    const ok = await post(url, { seat: 'p1' });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toMatchObject({ status: 'ok', lines: ['x'] });
    // The default agent is h2 and the frame/seat reach askReplay.
    expect(askReplay).toHaveBeenLastCalledWith({ gameId: 'gdone-1', frameIndex: 3, seat: 'p1', agent: 'h2' });

    const cases: [unknown, number][] = [
      [{ status: 'error', reason: 'bad-agent', message: 'm' }, 400],
      [{ status: 'error', reason: 'bad-seat', message: 'm' }, 400],
      [{ status: 'error', reason: 'unfinished', message: 'm' }, 400],
      [{ status: 'error', reason: 'not-found', message: 'm' }, 404],
      [{ status: 'error', reason: 'failed', message: 'm' }, 200],
      [{ status: 'busy' }, 429],
      [{ status: 'timeout' }, 504],
    ];
    for (const [result, status] of cases) {
      askReplay.mockResolvedValueOnce(result);
      expect((await post(url, { seat: 'p1', agent: 'random' })).status).toBe(status);
    }

    // The browser's apiSend reads `error` from a failed response, so a timeout must carry it.
    askReplay.mockResolvedValueOnce({ status: 'timeout' });
    const timeout = await post(url, { seat: 'p1' });
    expect(JSON.parse(timeout.body)).toMatchObject({ error: 'The AI ran out of time', status: 'timeout' });
    askReplay.mockResolvedValueOnce({ status: 'error', reason: 'failed', message: 'boom' });
    expect(JSON.parse((await post(url, { seat: 'p1' })).body)).toEqual({ status: 'error', message: 'boom' });
  });

  test('refuses a missing seat or bad body, and requires a session', async () => {
    expect((await post(url, {})).status).toBe(400);
    expect((await post(url, 'not json')).status).toBe(400);
    expect((await post(url, { seat: 'p1' }, null)).status).toBe(401);
  });
});
