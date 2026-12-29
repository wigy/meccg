/**
 * @module requests/shipwerk.test
 *
 * Players' requests against a fake Shipwerk: what is sent for each kind, that
 * nothing is kept when Shipwerk doesn't take it or isn't configured, and the
 * reply and charge once they are finished.
 *
 * HOME is a throwaway directory before anything is imported, because the
 * stores resolve their paths from it at module load.
 */

import * as fs from 'fs';
import * as http from 'http';
import type { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-requests-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.PLAYERS_DIR = path.join(home, 'players');

interface Sent {
  type: string;
  title: string;
  description: string;
  instructions: string;
  requester: string;
  ref: string;
  attachments: { name: string; content: string }[];
}

const sent: Sent[] = [];
const auth: (string | undefined)[] = [];
let status: Record<string, unknown> = { status: 'waiting', cost_usd: 0 };
let listed: Record<string, unknown>[] = [];
let refuse = false;

const shipwerk = http.createServer((req, res) => {
  let raw = '';
  req.on('data', chunk => { raw += String(chunk); });
  req.on('end', () => {
    auth.push(req.headers.authorization);
    if (refuse) {
      res.writeHead(503).end('{"error":"restarting"}');
      return;
    }
    if (req.url?.startsWith('/requests?')) {
      res.writeHead(200).end(JSON.stringify({ requests: listed, total: listed.length }));
      return;
    }
    if (req.method === 'POST') sent.push(JSON.parse(raw) as Sent);
    res.writeHead(req.method === 'POST' ? 201 : 200).end(JSON.stringify({ id: 7, ...status }));
  });
});

let lobby: http.Server;
let base = '';
let cookie = '';
let store: typeof import('../mail/store.js');
let players: typeof import('../players/store.js');
let requests: typeof import('./shipwerk.js');

const post = (route: string, body: unknown): Promise<Response> =>
  fetch(base + route, { method: 'POST', headers: { cookie }, body: JSON.stringify(body) });

beforeAll(async () => {
  await new Promise<void>(resolve => shipwerk.listen(0, resolve));
  process.env.SHIPWERK_API_URL = `http://localhost:${(shipwerk.address() as AddressInfo).port}/`;
  process.env.SHIPWERK_API_TOKEN = 'secret';
  const { handleRequest } = await import('../http/routes.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  store = await import('../mail/store.js');
  players = await import('../players/store.js');
  requests = await import('./shipwerk.js');
  for (const name of ['alice', 'bob', 'admin']) {
    players.createPlayer({ name, email: `${name}@example.com`, passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
  }
  cookie = `meccg-session=${signLobbyToken('alice')}`;
  lobby = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => lobby.listen(0, resolve));
  base = `http://localhost:${(lobby.address() as AddressInfo).port}`;

  const logs = path.join(home, '.meccg', 'logs', 'games');
  fs.mkdirSync(logs, { recursive: true });
  const line = (stateSeq: number): string => JSON.stringify({
    ts: '2026-08-01T10:00:00.000Z', event: 'state', stateSeq, reason: 'draw', action: { type: 'draw', n: stateSeq }, turn: 1, phase: 'organization',
    activePlayer: 'p1', legalActions: {},
    state: { stateSeq, players: [{ id: 'p1', name: 'alice', hand: [{ instanceId: 'p1-17', definitionId: 'tw-207' }] }] },
  });
  fs.writeFileSync(path.join(logs, 'g-1.jsonl'), Array.from({ length: 20 }, (_, i) => line(i + 1)).join('\n') + '\n');
  fs.writeFileSync(path.join(logs, 'g-1-cards.json'), JSON.stringify({ instances: { 'p1-17': 'tw-207' }, cards: { 'tw-207': { id: 'tw-207', name: 'Dagger' } } }));
});

afterAll(() => {
  lobby.close();
  shipwerk.close();
  fs.rmSync(home, { recursive: true, force: true });
});

beforeEach(() => {
  sent.length = 0;
  refuse = false;
  listed = [];
  status = { status: 'waiting', cost_usd: 0 };
  fs.rmSync(path.join(home, 'players', 'ai', 'mail'), { recursive: true, force: true });
  for (const name of ['alice', 'bob']) fs.rmSync(path.join(home, 'players', name, 'mail'), { recursive: true, force: true });
});

const bug = {
  subject: 'Bug Report: Stuck', body: 'Game ID: g-1\nSequence number: 10\n\nIt hangs.', category: 'bug', gameId: 'g-1', otherPlayer: 'bob',
};

describe('filing', () => {
  test('a bug report carries the guide and the game around the reported state', async () => {
    expect((await post('/api/mail/bug-report', bug)).status).toBe(200);
    expect(auth.at(-1)).toBe('Bearer secret');
    const [req] = sent;
    expect(req).toMatchObject({ type: 'bug', title: 'Stuck', description: bug.body, requester: 'alice' });
    expect(req.instructions).toContain('# Handling a bug report');
    expect(req.attachments.map(a => a.name)).toEqual(
      ['actions.txt', 'cards.json', 'state-10.json', 'state-11.json', 'state-9.json', 'state-8.json', 'state-7.json', 'state-6.json', 'state-5.json']);
    expect(req.attachments[2].content).toContain('"p1-17 tw-207 Dagger"');
    expect(req.attachments[0].content.split('\n')[9]).toBe('10 turn 1 organization active=p1 draw {"type":"draw","n":10}');
    // Both players have a copy.
    expect(store.listSent('alice')).toHaveLength(1);
    expect(store.listSent('bob')).toHaveLength(1);
    expect(store.listOpenRequests('alice').map(r => r.status)).toEqual(['waiting']);
  });

  test('improvements, wishes, cards and certifications are features with their own guides', async () => {
    await post('/api/mail/bug-report', { subject: 'Improvement: Bigger', body: 'Bigger cards.', category: 'improvement' });
    await post('/api/mail/send', { recipients: ['admin'], topic: 'feature-request', subject: 'Feature Request: Chat', body: 'Add chat.' });
    await post('/api/card-requests', { deckId: 'd1', cardName: 'Gandalf' });
    await post('/api/certification-requests', { cardId: 'tw-156' });
    expect(sent.map(r => r.type)).toEqual(['feature', 'feature', 'feature', 'feature']);
    expect(sent.map(r => /# Handling an? (.*)/.exec(r.instructions)?.[1])).toEqual(
      ['feature or improvement request', 'feature or improvement request', 'card request', 'certification request']);
    expect(sent.map(r => r.title).slice(0, 2)).toEqual(['Bigger', 'Chat']);
    expect(sent[2].description).toContain('**Gandalf**');
    expect(store.listInbox('admin')).toEqual([]);
  });

  test('nothing is kept when Shipwerk does not take it', async () => {
    refuse = true;
    expect((await post('/api/mail/bug-report', bug)).status).toBe(500);
    expect(store.listSent('alice')).toEqual([]);
    expect(store.listInbox('ai')).toEqual([]);
  });

  test('requests are refused when Shipwerk is not configured', async () => {
    const token = process.env.SHIPWERK_API_TOKEN;
    delete process.env.SHIPWERK_API_TOKEN;
    try {
      const answers = await Promise.all([
        post('/api/mail/bug-report', bug),
        post('/api/mail/send', { recipients: ['admin'], topic: 'feature-request', subject: 'Feature Request: Chat', body: 'Add chat.' }),
        post('/api/card-requests', { deckId: 'd1', cardName: 'Gandalf' }),
        post('/api/certification-requests', { cardId: 'tw-156' }),
      ]);
      expect(answers.map(r => r.status)).toEqual([503, 503, 503, 503]);
    } finally {
      process.env.SHIPWERK_API_TOKEN = token;
    }
    expect(sent).toEqual([]);
    expect(store.listSent('alice')).toEqual([]);
    expect(store.listInbox('ai')).toEqual([]);
    expect(store.listInbox('admin')).toEqual([]);
  });
});

describe('the admin list', () => {
  interface Listed { requests: { id: string; from: string; subject: string; status: string; shipwerk?: object }[]; warning?: string; total?: number }
  const list = async (route: string): Promise<Listed> => {
    const { signLobbyToken } = await import('../auth/jwt.js');
    const res = await fetch(base + route, { headers: { cookie: `meccg-session=${signLobbyToken('admin')}` } });
    expect(res.status).toBe(200);
    return await res.json() as Listed;
  };
  const inShipwerk = {
    id: 7, status: 'working', stage: 'coding', state: 'failed', type: 'bug', title: 'Stuck', requester: 'alice',
    created_at: '2026-08-01T10:00:00.000Z', url: 'https://sw.example.com/projects/5/work/7', cost_usd: 0,
  };
  const progress = { id: 7, stage: 'coding', state: 'failed', url: inShipwerk.url };

  test('requests in Shipwerk are open ones, with who asked and their progress', async () => {
    await post('/api/mail/bug-report', bug);
    listed = [inShipwerk, { ...inShipwerk, id: 8, status: 'waiting', title: 'No copy', requester: 'bob', created_at: '2026-07-01T10:00:00.000Z' }];
    const { requests: open, warning } = await list('/api/admin/requests');
    expect(warning).toBeUndefined();
    expect(open).toHaveLength(2);
    expect(open[0]).toMatchObject({ id: '', from: 'bob', subject: 'No copy', status: 'waiting' });
    expect(open[1]).toMatchObject({ id: store.listInbox('ai')[0].id, from: 'alice', subject: 'Bug Report: Stuck', status: 'processing', shipwerk: progress });
    expect((await list('/api/admin/requests/old')).total).toBe(0);
  });

  test('their copies are listed when Shipwerk cannot be asked', async () => {
    await post('/api/mail/bug-report', bug);
    refuse = true;
    const { requests: open, warning } = await list('/api/admin/requests');
    expect(warning).toContain('Shipwerk');
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ from: 'alice', status: 'waiting' });
    expect(open[0].shipwerk).toBeUndefined();
  });

  test('a finished one moves to the older requests', async () => {
    await post('/api/mail/bug-report', bug);
    status = { status: 'done', cost_usd: 0 };
    await requests.checkRequests();
    expect((await list('/api/admin/requests')).requests).toEqual([]);
    expect((await list('/api/admin/requests/old')).requests[0]).toMatchObject({ from: 'alice', status: 'success' });
  });
});

describe('following', () => {
  test('a released change is told and charged once', async () => {
    await post('/api/mail/bug-report', bug);
    status = { status: 'working', cost_usd: 0.5 };
    await requests.checkRequests();
    expect(store.listSent('alice')[0].status).toBe('processing');
    const before = players.getCredits('alice');
    status = { status: 'done', cost_usd: 1.234, version: 'v1.2.3', changes: ['Unstick: It goes on.'] };
    await requests.checkRequests();
    await requests.checkRequests();
    expect(players.getCredits('alice')).toBe(before - 123);
    expect(store.listSent('alice')[0].status).toBe('success');
    const inbox = store.listInbox('alice');
    expect(inbox).toHaveLength(1);
    expect(inbox[0]).toMatchObject({ topic: 'bug-reply', subject: 'Done: Bug Report: Stuck' });
    for (const text of ['v1.2.3', '- Unstick: It goes on.', '> It hangs.', 'Charged 123 credits']) expect(inbox[0].body).toContain(text);
    expect(store.listOpenRequests('alice')).toEqual([]);
  });

  test('a card costs its flat price', async () => {
    await post('/api/card-requests', { deckId: 'd1', cardName: 'Gandalf' });
    const before = players.getCredits('alice');
    status = { status: 'done', cost_usd: 3 };
    await requests.checkRequests();
    expect(players.getCredits('alice')).toBe(before - 5);
  });

  test('a declined request is free and says why', async () => {
    await post('/api/mail/bug-report', bug);
    const before = players.getCredits('alice');
    status = { status: 'cancelled', cost_usd: 2, reason: 'Rule 2.II says so.' };
    await requests.checkRequests();
    expect(players.getCredits('alice')).toBe(before);
    expect(store.listInbox('alice')[0].body).toContain('Rule 2.II says so.');
    expect(store.listSent('alice')[0].status).toBe('declined');
  });

  test('a request that cannot be looked up stays open', async () => {
    await post('/api/mail/bug-report', bug);
    refuse = true;
    await requests.checkRequests();
    expect(store.listOpenRequests('alice')).toHaveLength(1);
  });
});
