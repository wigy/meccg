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
process.env.PUZZLES_FILE = path.join(home, 'puzzles.json');
process.env.APP_VERSION = 'v9.8.7';

let server: http.Server;
let base = '';
let alice = '';
let admin = '';
let mailId = '';

/** Two minimal recorded games: `gdone-1` ends in game-over, `glive-1` does not. */
function writeReplayFixtures(): void {
  const dir = path.join(home, '.meccg', 'logs', 'games');
  fs.mkdirSync(dir, { recursive: true });
  // Seat p1 belongs to the registered player `alice`; p2 to someone else.
  const players = ['p1', 'p2'].map(id => ({
    id, name: id === 'p1' ? 'alice' : 'p2', hand: [], playDeck: [], siteDeck: [], discardPile: [], sideboard: [], siteDiscardPile: [],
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

describe('scenarios route', () => {
  const list = async (cookie: string): Promise<Record<string, unknown>[]> => {
    const res = await fetch(`${base}/api/scenarios`, { headers: { cookie } });
    expect(res.status).toBe(200);
    return ((await res.json()) as { scenarios: Record<string, unknown>[] }).scenarios;
  };

  test('GET /api/scenarios lists the scenarios without their setup data', async () => {
    const scenarios = await list(alice);
    expect(scenarios).toHaveLength(4);
    for (const s of scenarios) {
      expect(Object.keys(s)).toEqual(expect.arrayContaining(['description', 'difficulty', 'goal', 'id', 'title', 'puzzle']));
      expect(s).not.toHaveProperty('setup');
    }
    expect(scenarios.map(s => s.id)).toContain('survive-the-strike');
    expect(scenarios.find(s => s.id === 'first-company-move')).toMatchObject({ puzzle: false });
    expect(scenarios.find(s => s.id === 'reach-the-pass')).toMatchObject({ puzzle: true, solved: false, bestActions: 0, attempts: 0, maxActions: 7 });
  });

  test('GET /api/scenarios shows the logged-in player\'s own solved mark and best action count', async () => {
    const { recordPuzzleResult } = await import('../puzzles/puzzle-store.js');
    recordPuzzleResult('alice', 'reach-the-pass', 'solved', 6);
    recordPuzzleResult('alice', 'reach-the-pass', 'failed', 8);
    const mine = (await list(alice)).find(s => s.id === 'reach-the-pass');
    expect(mine).toMatchObject({ solved: true, bestActions: 6, attempts: 2 });
    const adminsView = (await list(admin)).find(s => s.id === 'reach-the-pass');
    expect(adminsView).toMatchObject({ solved: false, bestActions: 0, attempts: 0 });
  });

  test('no route accepts a puzzle result', async () => {
    const { getPuzzleProgress } = await import('../puzzles/puzzle-store.js');
    const before = JSON.stringify(getPuzzleProgress('alice'));
    const body = JSON.stringify({ scenarioId: 'reach-the-pass', outcome: 'solved', actions: 1 });
    for (const [method, url] of [
      ['POST', '/api/scenarios'], ['PUT', '/api/scenarios'], ['POST', '/api/scenarios/reach-the-pass/result'],
      ['POST', '/api/puzzles'], ['POST', '/api/puzzles/reach-the-pass/result'], ['PUT', '/api/me/puzzles'],
    ]) {
      const res = await fetch(`${base}${url}`, { method, headers: { cookie: alice, 'content-type': 'application/json' }, body });
      expect(res.status, `${method} ${url}`).toBeGreaterThanOrEqual(400);
    }
    expect(JSON.stringify(getPuzzleProgress('alice'))).toBe(before);
  });

  test('GET /api/scenarios requires a session', async () => {
    expect((await fetch(`${base}/api/scenarios`)).status).toBe(401);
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
      ['POST', '/api/admin/users/alice/reset-stats', 'anon', 401, 'Not logged in'],
      ['POST', '/api/admin/users/alice/reset-stats', 'alice', 403, 'Admin access required'],
      ['POST', '/api/admin/users/nobody/reset-stats', 'admin', 404, 'Player not found'],
      ['POST', '/api/admin/users/admin/reset-stats', 'admin', 400, 'System accounts cannot be reset or deleted'],
      ['POST', '/api/admin/users/alice/reset-stats', 'admin', 200, '"archivedGames":[]'],
      ['DELETE', '/api/admin/users/alice', 'anon', 401, 'Not logged in'],
      ['DELETE', '/api/admin/users/alice', 'alice', 403, 'Admin access required'],
      ['DELETE', '/api/admin/users/alice', 'admin', 400, 'confirm must repeat the player name'],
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
      ['POST', '/api/system/players/nobody/reset-stats', 'master', 404, 'Player not found'],
      ['POST', '/api/system/players/alice/reset-stats', 'badkey', 403, 'Invalid master key'],
      ['DELETE', '/api/system/players/alice', 'master', 400, 'confirm must repeat the player name'],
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

describe('account deletion routes', () => {
  test('DELETE /api/admin/users/:name with a matching confirm deletes the account', async () => {
    const { createPlayer } = await import('../players/store.js');
    createPlayer({ name: 'dave', email: 'dave@example.com', passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
    const del = (confirm: string) => fetch(`${base}/api/admin/users/dave`, {
      method: 'DELETE', headers: { cookie: admin }, body: JSON.stringify({ confirm, purgeGames: true }),
    });
    expect((await del('dan')).status).toBe(400);
    const res = await del('Dave');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, name: 'dave', archivedGames: [] });
    expect((await fetch(`${base}/api/admin/users/dave`, { headers: { cookie: admin } })).status).toBe(404);
    expect((await del('dave')).status).toBe(404);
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

describe('replay access of unfinished games', () => {
  test('a live game is replayable only from its own seat; finished games stay public', async () => {
    const { signLobbyToken } = await import('../auth/jwt.js');
    const bob = `meccg-session=${signLobbyToken('bob')}`;
    const get = (p: string, cookie: string) => fetch(base + p, { headers: { cookie } });
    const msg = 'A game in progress can only be replayed from your own seat';

    expect((await get('/api/replay/glive-1/frames/0?seat=p1', alice)).status).toBe(200);
    const other = await get('/api/replay/glive-1/frames/0?seat=p2', alice);
    expect(other.status).toBe(403);
    expect(await other.json()).toEqual({ error: msg });
    expect((await get('/api/replay/glive-1/frames/0?seat=p1', bob)).status).toBe(403);
    expect((await get('/api/replay/glive-1/frames/0?seat=p2', bob)).status).toBe(403);
    const timeline = await get('/api/replay/glive-1', bob);
    expect(timeline.status).toBe(403);
    expect(await timeline.json()).toEqual({ error: msg });
    expect((await get('/api/replay/glive-1', alice)).status).toBe(200);

    for (const seat of ['p1', 'p2']) {
      expect((await get(`/api/replay/gdone-1/frames/0?seat=${seat}`, bob)).status).toBe(200);
    }
    expect((await get('/api/replay/gdone-1', bob)).status).toBe(200);
  });
});

describe('tournament routes', () => {
  const call = (method: string, p: string, cookie?: string, body?: unknown) =>
    fetch(base + p, { method, headers: cookie ? { cookie } : {}, body: body === undefined ? undefined : JSON.stringify(body) });
  const names = ['alice', 'bob', 'carol', 'dave', 'erin'];
  const cookies: Record<string, string> = {};

  async function legalDeck(): Promise<Record<string, unknown>> {
    const { findDeckById } = await import('../players/store.js');
    return findDeckById('x', 'challenge-deck-1') as unknown as Record<string, unknown>;
  }

  async function create(name: string): Promise<string> {
    const r = await call('POST', '/api/tournaments', admin, { name });
    expect(r.status).toBe(201);
    return ((await r.json()) as { id: string }).id;
  }

  beforeAll(async () => {
    const { createPlayer, savePlayerDeck } = await import('../players/store.js');
    const { signLobbyToken } = await import('../auth/jwt.js');
    const deck = await legalDeck();
    for (const n of names) {
      if (n !== 'alice') createPlayer({ name: n, email: `${n}@example.com`, passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
      cookies[n] = `meccg-session=${signLobbyToken(n)}`;
      savePlayerDeck(n, { ...deck, id: 'mine' });
    }
  });

  test('only admins create, start and cancel', async () => {
    expect((await call('POST', '/api/tournaments', alice, { name: 'x' })).status).toBe(403);
    expect((await call('POST', '/api/tournaments', undefined, { name: 'x' })).status).toBe(401);
    expect((await call('POST', '/api/tournaments', admin, {})).status).toBe(400);
    const id = await create('Guarded');
    expect((await call('POST', `/api/tournaments/${id}/start`, alice)).status).toBe(403);
    expect((await call('POST', `/api/tournaments/${id}/cancel`, alice)).status).toBe(403);
    expect((await call('GET', '/api/tournaments/unknown', alice)).status).toBe(404);
  });

  test('registers a legal deck, refuses illegal and sealed ones', async () => {
    const id = await create('Register');
    const { savePlayerDeck, sealedDeckId } = await import('../players/store.js');
    savePlayerDeck('bob', { id: 'bad', name: 'Bad', pool: [], deck: { characters: [], resources: [], hazards: [] }, sites: [] } as { id: string });
    const bad = await call('POST', `/api/tournaments/${id}/register`, cookies.bob, { deckId: 'bad' });
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: string }).error).toContain('not legal');
    const sealed = await call('POST', `/api/tournaments/${id}/register`, cookies.bob, { deckId: sealedDeckId('bob') });
    expect(sealed.status).toBe(409);
    expect((await call('POST', `/api/tournaments/${id}/register`, cookies.bob, {})).status).toBe(400);
    const ok = await call('POST', `/api/tournaments/${id}/register`, cookies.bob, { deckId: 'mine' });
    expect(ok.status).toBe(200);
    expect((await call('POST', `/api/tournaments/${id}/register`, cookies.bob, { deckId: 'mine' })).status).toBe(409);
    const list = (await (await call('GET', '/api/tournaments', cookies.bob)).json()) as { id: string; players: number; myEntry: unknown }[];
    expect(list.find(t => t.id === id)).toMatchObject({ players: 1, myEntry: { deckId: 'mine' } });
  });

  test('hides other decks during registration and shows them when running', async () => {
    const id = await create('Hidden');
    for (const n of names.slice(0, 4)) await call('POST', `/api/tournaments/${id}/register`, cookies[n], { deckId: 'mine' });
    const view = async (c: string) => (await (await call('GET', `/api/tournaments/${id}`, c)).json()) as
      { entries: { player: string; deck?: unknown }[]; matches: unknown[]; standings: unknown[] };
    const before = await view(cookies.alice);
    expect(before.entries.find(e => e.player === 'alice')!.deck).toBeDefined();
    expect(before.entries.find(e => e.player === 'bob')!.deck).toBeUndefined();
    const start = await call('POST', `/api/tournaments/${id}/start`, admin);
    expect(start.status).toBe(200);
    const after = await view(cookies.alice);
    expect(after.entries.find(e => e.player === 'bob')!.deck).toBeDefined();
    expect(after.matches).toHaveLength(2);
    expect(after.standings).toHaveLength(4);
  });

  test('keeps other decks hidden when cancelled before the start', async () => {
    const id = await create('Never ran');
    for (const n of names.slice(0, 2)) await call('POST', `/api/tournaments/${id}/register`, cookies[n], { deckId: 'mine' });
    expect((await call('POST', `/api/tournaments/${id}/cancel`, admin)).status).toBe(200);
    const v = (await (await call('GET', `/api/tournaments/${id}`, cookies.alice)).json()) as { entries: { player: string; deck?: unknown }[] };
    expect(v.entries.find(e => e.player === 'bob')!.deck).toBeUndefined();
  });

  test('start needs 4 players', async () => {
    const id = await create('Small');
    await call('POST', `/api/tournaments/${id}/register`, cookies.carol, { deckId: 'mine' });
    expect((await call('POST', `/api/tournaments/${id}/start`, admin)).status).toBe(409);
  });

  test('the registered deck is locked until the event is cancelled', async () => {
    const id = await create('Locked');
    expect((await call('POST', `/api/tournaments/${id}/register`, cookies.erin, { deckId: 'mine' })).status).toBe(200);
    const deck = await legalDeck();
    const put = await call('POST', '/api/my-decks', cookies.erin, { ...deck, id: 'mine', name: 'Edited' });
    expect(put.status).toBe(409);
    expect(((await put.json()) as { error: string }).error).toBe('The deck is locked by tournament Locked');
    expect((await call('DELETE', '/api/my-decks/mine', cookies.erin)).status).toBe(409);
    // A copy is allowed.
    expect((await call('POST', '/api/my-decks', cookies.erin, { ...deck, id: 'copy', name: 'Copy' })).status).toBe(201);
    expect((await call('POST', `/api/tournaments/${id}/cancel`, admin)).status).toBe(200);
    expect((await call('POST', '/api/my-decks', cookies.erin, { ...deck, id: 'mine', name: 'Edited' })).status).toBe(201);
    expect((await call('DELETE', '/api/my-decks/mine', cookies.erin)).status).toBe(200);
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

describe('POST /api/system/players/top-up-low-credits', () => {
  test('tops up the low accounts that consumed something, once', async () => {
    const { createPlayer, updateCredits, getCredits, readCreditHistory, DEFAULT_CREDITS } = await import('../players/store.js');
    const account = (name: string): void => {
      createPlayer({ name, email: `${name}@example.com`, passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
      updateCredits(name, 'set', DEFAULT_CREDITS, 'start');
    };
    for (const name of ['Low Player', 'rich', 'lowered']) account(name);
    updateCredits('Low Player', 'add', -250, 'request');
    updateCredits('rich', 'add', 500, 'gift');
    updateCredits('rich', 'add', -100, 'request');
    // Below the initial credits with nothing consumed since the last addition.
    updateCredits('lowered', 'set', 10, 'by hand');
    updateCredits('lowered', 'add', 1, 'gift');
    const post = (key: string) => fetch(`${base}/api/system/players/top-up-low-credits`, {
      method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify({ actor: 'Shipwerk' }),
    });
    type Result = { toppedUp: { name: string; delta: number; balance: number }[]; skipped: string[]; failed: string[] };

    expect((await post('wrong')).status).toBe(403);
    expect(getCredits('Low Player')).toBe(DEFAULT_CREDITS - 250);

    const first = await post('test-master-key');
    expect(first.status).toBe(200);
    const result = await first.json() as Result;
    expect(result.toppedUp).toContainEqual({ name: 'Low Player', delta: 400, balance: DEFAULT_CREDITS + 150 });
    expect(result.toppedUp.map(p => p.name)).not.toContain('rich');
    expect(result.skipped).toContain('lowered');
    expect(result.failed).toEqual([]);
    expect(readCreditHistory('Low Player').at(-1)).toMatchObject({ amount: 400, explanation: 'Top-up by Shipwerk' });

    const again = await (await post('test-master-key')).json() as Result;
    expect(again.toppedUp).toEqual([]);
    expect(getCredits('Low Player')).toBe(DEFAULT_CREDITS + 150);
  });
});

describe('lobby page', () => {
  test('shows the deployed version from APP_VERSION, without its v', async () => {
    const res = await fetch(`${base}/`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('window.__MECCG_VERSION="9.8.7"');
  });
});
