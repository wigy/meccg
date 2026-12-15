/**
 * @module sealed/store.test
 *
 * Sealed sessions: the life of a pool (one per week, exchangeable until the
 * first product is opened), what the player may see of it, and the protection of
 * the sealed deck. Requests that a browser makes go through a real HTTP server.
 *
 * HOME is pointed at a throwaway directory before any store is imported, because
 * they resolve their paths from it at module load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import type { AddressInfo } from 'net';
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { SEALED_MODES, loadCardPool, openProduct } from '@meccg/shared';
import type { CardDefinitionId, SealedSessionView } from '@meccg/shared';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-sealed-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let store: typeof import('./store.js');
let players: typeof import('../players/store.js');
let server: http.Server;
let base = '';
let cookie = '';

const START = new Date('2026-12-15T12:00:00.000Z');
const daysLater = (days: number) => new Date(START.getTime() + days * 24 * 60 * 60 * 1000);
const sealedFile = path.join(home, '.meccg', 'players', 'alice', 'sealed.json');

beforeAll(async () => {
  store = await import('./store.js');
  players = await import('../players/store.js');
  const { handleRequest } = await import('../http/routes.js');
  const { signLobbyToken } = await import('../auth/jwt.js');
  server = http.createServer((req, res) => { void handleRequest(req, res); });
  await new Promise<void>(resolve => server.listen(0, resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  cookie = `meccg-session=${signLobbyToken('alice')}`;
});

beforeEach(() => {
  fs.rmSync(path.join(home, '.meccg', 'players'), { recursive: true, force: true });
  players.createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: 'x', createdAt: START.toISOString() });
});

afterAll(() => {
  server.close();
  fs.rmSync(home, { recursive: true, force: true });
});

/** The session of a request that must have succeeded. */
function session(result: import('./store.js').SealedResult): SealedSessionView {
  if (!result.ok) throw new Error(result.error);
  return result.session;
}

/** Start a session and open everything in it. */
function openAll(now = START): SealedSessionView {
  const started = session(store.startSealedSession('alice', 'tw-4tw', now));
  started.products.forEach((_, i) => store.openSealedProduct('alice', i, now));
  return session(store.getSealedSession('alice', now));
}

const emptyDeck = { pool: [], sites: [], sideboard: [], deck: { characters: [], hazards: [], resources: [] } };
const request = async (method: string, url: string, body?: unknown) => {
  const res = await fetch(base + url, { method, headers: { cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, text: await res.text() };
};

describe('sealed session lifetime', () => {
  test('a new session has the unopened products of its mode and lasts 7 days', () => {
    const started = session(store.startSealedSession('alice', 'le-mixed', START));
    expect(started.products).toEqual(SEALED_MODES['le-mixed'].products.map(productId => ({ productId, cards: null })));
    expect(started.expiresAt).toBe('2026-12-22T12:00:00.000Z');
    expect(started.expired).toBe(false);
  });

  test('the mode can be changed until the first product is opened', () => {
    store.startSealedSession('alice', 'tw-4tw', START);
    const changed = session(store.startSealedSession('alice', 'le-4le', daysLater(1)));
    expect(changed.modeId).toBe('le-4le');
    expect(changed.expiresAt).toBe(daysLater(8).toISOString());

    store.openSealedProduct('alice', 0, daysLater(1));
    expect(store.startSealedSession('alice', 'tw-4tw', daysLater(2)))
      .toMatchObject({ ok: false, status: 409, expiresAt: daysLater(8).toISOString() });
  });

  test('no new session within 7 days, in any mode, and one right after', () => {
    openAll();
    for (const mode of ['tw-4tw', 'le-mixed']) {
      expect(store.startSealedSession('alice', mode, new Date(daysLater(7).getTime() - 1))).toMatchObject({ ok: false, status: 409 });
    }
    expect(session(store.startSealedSession('alice', 'tw-4tw', daysLater(7))).products.every(p => p.cards === null)).toBe(true);
  });

  test('a new session deletes the old sealed deck and clears it as the current deck', () => {
    openAll();
    store.saveSealedDeck('alice', emptyDeck, START);
    players.setCurrentDeck('alice', 'alice-sealed');
    store.startSealedSession('alice', 'tw-4tw', daysLater(7));
    expect(players.findOwnDeckById('alice', 'alice-sealed')).toBeNull();
    expect(players.getCurrentDeck('alice')).toBeNull();
  });

  test('a new session leaves another current deck selected', () => {
    players.setCurrentDeck('alice', 'challenge-deck-a');
    store.startSealedSession('alice', 'tw-4tw', START);
    expect(players.getCurrentDeck('alice')).toBe('challenge-deck-a');
  });

  test('an expired session can be read but not opened or built from', () => {
    openAll();
    store.saveSealedDeck('alice', emptyDeck, START);
    const expired = session(store.getSealedSession('alice', daysLater(7)));
    expect(expired.expired).toBe(true);
    expect(expired.deck).not.toBeNull();
    expect(store.saveSealedDeck('alice', emptyDeck, daysLater(7))).toMatchObject({ ok: false, status: 409 });

    store.startSealedSession('alice', 'tw-4tw', daysLater(7));
    expect(store.openSealedProduct('alice', 0, daysLater(14))).toMatchObject({ ok: false, status: 409 });
  });
});

describe('opening products', () => {
  test('gives the contents decided when the session started, once', () => {
    store.startSealedSession('alice', 'tw-4tw', START);
    const stored = JSON.parse(fs.readFileSync(sealedFile, 'utf-8')) as { products: { productId: 'tw-starter'; seed: number }[] };
    const { productId, seed } = stored.products[0];
    const opened = session(store.openSealedProduct('alice', 0, START));
    expect(opened.products[0].cards).toEqual(openProduct(productId, seed));
    expect(session(store.openSealedProduct('alice', 0, START))).toEqual(opened);
  });

  test('no response reveals a seed or unopened contents', async () => {
    const responses = [
      await request('POST', '/api/sealed', { modeId: 'tw-4tw' }),
      await request('POST', '/api/sealed/open/0'),
      await request('GET', '/api/sealed'),
    ];
    for (const { status, text } of responses) {
      expect(status).toBe(200);
      expect(text).not.toContain('seed');
      const { products } = JSON.parse(text) as SealedSessionView;
      for (const product of products.slice(1)) expect(product).toEqual({ productId: 'tw-booster', cards: null });
    }
  });

  test.each([
    ['GET', '/api/sealed', undefined, 404],
    ['POST', '/api/sealed/open/0', undefined, 404],
    ['PUT', '/api/sealed/deck', emptyDeck, 404],
    ['POST', '/api/sealed', { modeId: 'no-such-mode' }, 400],
    ['POST', '/api/sealed', { modeId: 'toString' }, 400],
    ['POST', '/api/sealed', {}, 400],
  ])('%s %s without a session or with a bad mode is refused', async (method, url, body, status) => {
    expect((await request(method, url, body)).status).toBe(status);
  });

  test('an unknown product is refused', async () => {
    await request('POST', '/api/sealed', { modeId: 'tw-4tw' });
    expect((await request('POST', '/api/sealed/open/5')).status).toBe(404);
  });

  test('requires a login', async () => {
    expect((await fetch(`${base}/api/sealed`)).status).toBe(401);
  });
});

describe('the sealed deck', () => {
  const pool = loadCardPool();
  const resourceOf = (view: SealedSessionView) => view.products.flatMap(p => p.cards ?? [])
    .find(card => pool[card].cardType === 'hero-resource-event')!;
  const withResource = (card: CardDefinitionId, qty: number) =>
    ({ ...emptyDeck, deck: { ...emptyDeck.deck, resources: [{ name: 'x', card, qty }] } });

  test('cannot be built before everything is opened', () => {
    store.startSealedSession('alice', 'tw-4tw', START);
    store.openSealedProduct('alice', 0, START);
    expect(store.saveSealedDeck('alice', emptyDeck, START)).toMatchObject({ ok: false, status: 409 });
  });

  test('is saved unfinished, with its identity set by the server and sites free', () => {
    const card = resourceOf(openAll());
    const input = { ...withResource(card, 1), sites: [{ name: 'Moria', card: 'tw-413', qty: 1 }], id: 'other', alignment: 'balrog', gameLength: 'long', approved: true };
    const { deck } = session(store.saveSealedDeck('alice', input, START));
    expect(deck).toEqual({
      ...withResource(card, 1),
      id: 'alice-sealed', name: 'Sealed — The Wizards', alignment: 'hero', gameLength: 'sealed',
      sealed: { modeId: 'tw-4tw', createdAt: START.toISOString() },
      sites: [{ name: 'Moria', card: 'tw-413', qty: 1 }],
      deck: { ...emptyDeck.deck, resources: [{ name: pool[card].name, card, qty: 1 }] },
    });
  });

  test('cannot hold cards that were not opened', () => {
    const view = openAll();
    const opened = new Set(view.products.flatMap(p => p.cards ?? []));
    const other = Object.values(pool).find(c => c.cardType === 'hero-resource-event' && !opened.has(c.id))!;
    expect(store.saveSealedDeck('alice', withResource(other.id, 1), START)).toMatchObject({ ok: false, status: 400 });
    expect(store.saveSealedDeck('alice', withResource(resourceOf(view), 99), START)).toMatchObject({ ok: false, status: 400 });
  });

  test.each([-1, 0, 1.5, '1', null])('refuses the quantity %j', qty => {
    const card = resourceOf(openAll());
    expect(store.saveSealedDeck('alice', withResource(card, qty as number), START))
      .toEqual({ ok: false, status: 400, error: 'Malformed deck' });
  });

  test.each([null, 'deck', {}, { ...emptyDeck, deck: null }, withResource('no-such-card' as CardDefinitionId, 1)])(
    'refuses the malformed deck %j', body => {
      openAll();
      expect(store.saveSealedDeck('alice', body, START)).toEqual({ ok: false, status: 400, error: 'Malformed deck' });
    });

  test('cannot be changed or deleted as an ordinary deck, whatever the spelling of its id', async () => {
    openAll();
    store.saveSealedDeck('alice', emptyDeck, START);
    const before = players.findOwnDeckById('alice', 'alice-sealed');
    for (const deckId of ['alice-sealed', 'alice.sealed', 'alice sealed']) {
      expect((await request('POST', '/api/my-decks', { ...emptyDeck, id: deckId, name: 'Mine' })).status).toBe(409);
      expect((await request('DELETE', `/api/my-decks/${encodeURIComponent(deckId)}`)).status).toBe(409);
    }
    expect(players.findOwnDeckById('alice', 'alice-sealed')).toEqual(before);
  });

  test('becomes an ordinary deck when copied', async () => {
    openAll();
    const { deck } = session(store.saveSealedDeck('alice', emptyDeck, START));
    expect((await request('POST', '/api/my-decks', { ...deck, id: 'alice-copy', name: 'Copy' })).status).toBe(201);
    const copy = players.findOwnDeckById('alice', 'alice-copy')!;
    expect(copy.sealed).toBeUndefined();
    expect(copy.gameLength).toBeUndefined();
  });

  test('ordinary decks keep their game length', async () => {
    await request('POST', '/api/my-decks', { ...emptyDeck, id: 'alice-long', name: 'Long', gameLength: 'long' });
    expect(players.findOwnDeckById('alice', 'alice-long')?.gameLength).toBe('long');
  });
});
