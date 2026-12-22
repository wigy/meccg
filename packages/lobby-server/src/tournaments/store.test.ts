/**
 * @module tournaments/store.test
 *
 * Unit tests of the tournament store against a throwaway HOME, so the
 * player, deck and tournament directories are all temporary.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { DeckList } from '@meccg/shared';
import { describe, test, expect, beforeAll, afterAll } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-tournament-store-'));
process.env.HOME = home;
process.env.PLAYERS_DIR = path.join(home, 'players');
process.env.TOURNAMENTS_DIR = path.join(home, 'tournaments');

type Store = typeof import('./store.js');
type Players = typeof import('../players/store.js');
let store: Store;
let players: Players;

const NAMES = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];

/** Give every player a copy of a legal catalog deck under the id `mine`. */
function giveDecks(): void {
  const catalog = players.findDeckById('x', 'challenge-deck-1');
  if (!catalog) throw new Error('catalog deck missing');
  for (const n of NAMES) players.savePlayerDeck(n, { ...catalog, id: 'mine' });
}

function created(name = 'Open'): string {
  const r = store.createTournament('admin', { name });
  if (!r.ok) throw new Error(r.error);
  return r.tournament.id;
}

function registerAll(id: string, count: number): void {
  for (const n of NAMES.slice(0, count)) expect(store.registerPlayer(id, n, 'mine').ok).toBe(true);
}

beforeAll(async () => {
  store = await import('./store.js');
  players = await import('../players/store.js');
  giveDecks();
});

afterAll(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

describe('create and list', () => {
  test('creates in registration and lists newest first', () => {
    const a = store.createTournament('admin', { name: 'First' }, new Date('2026-01-01T00:00:00Z'));
    const b = store.createTournament('admin', { name: 'Second', rounds: 4, maxPlayers: 8 }, new Date('2026-02-01T00:00:00Z'));
    expect(a.ok && a.tournament.status).toBe('registration');
    expect(a.ok && a.tournament.maxPlayers).toBe(64);
    expect(b.ok && b.tournament.rounds).toBe(4);
    const names = store.listTournaments().map(t => t.name).filter(n => n === 'First' || n === 'Second');
    expect(names).toEqual(['Second', 'First']);
  });

  test('rejects a bad name, rounds or maxPlayers with 400', () => {
    for (const input of [{}, { name: ' ' }, { name: 'x', rounds: -1 }, { name: 'x', maxPlayers: 3 }, { name: 'x', maxPlayers: 65 }]) {
      const r = store.createTournament('admin', input);
      expect(r.ok).toBe(false);
      expect(!r.ok && r.status).toBe(400);
    }
  });

  test('unknown id is 404', () => {
    const r = store.cancelTournament('nope');
    expect(!r.ok && r.status).toBe(404);
  });
});

describe('registration', () => {
  test('stores a snapshot independent of later deck changes', () => {
    const id = created();
    expect(store.registerPlayer(id, 'p1', 'mine').ok).toBe(true);
    const deck = players.findDeckById('p1', 'mine')!;
    players.savePlayerDeck('p1', { ...deck, name: 'Changed' } as DeckList);
    const entry = store.getTournament(id)!.entries[0];
    expect(entry.deck.name).not.toBe('Changed');
    expect(entry.deck.id).toBe('mine');
    players.savePlayerDeck('p1', deck);
  });

  test('refuses a duplicate registration with 409', () => {
    const id = created();
    store.registerPlayer(id, 'p1', 'mine');
    const r = store.registerPlayer(id, 'p1', 'mine');
    expect(!r.ok && r.status).toBe(409);
  });

  test('refuses an illegal deck with 400 and a message', () => {
    const id = created();
    players.savePlayerDeck('p1', { id: 'bad', name: 'Bad', pool: [], deck: { characters: [], resources: [], hazards: [] }, sites: [] } as unknown as DeckList);
    const r = store.registerPlayer(id, 'p1', 'bad');
    expect(!r.ok && r.status).toBe(400);
    expect(!r.ok && r.error).toContain('not legal');
  });

  test('refuses the sealed deck with 409', () => {
    const id = created();
    const r = store.registerPlayer(id, 'p1', players.sealedDeckId('p1'));
    expect(!r.ok && r.status).toBe(409);
  });

  test('unknown deck is 404; full event is 409', () => {
    const id = store.createTournament('admin', { name: 'Tiny', maxPlayers: 4 });
    if (!id.ok) throw new Error(id.error);
    const r = store.registerPlayer(id.tournament.id, 'p1', 'missing');
    expect(!r.ok && r.status).toBe(404);
    registerAll(id.tournament.id, 4);
    const full = store.registerPlayer(id.tournament.id, 'p5', 'mine');
    expect(!full.ok && full.status).toBe(409);
    expect(!full.ok && full.error).toContain('full');
  });

  test('withdraw removes the entry during registration', () => {
    const id = created();
    registerAll(id, 2);
    expect(store.withdrawPlayer(id, 'p1').ok).toBe(true);
    expect(store.getTournament(id)!.entries.map(e => e.player)).toEqual(['p2']);
    const again = store.withdrawPlayer(id, 'p1');
    expect(!again.ok && again.status).toBe(409);
  });
});

describe('start, drop and cancel', () => {
  test('start with fewer than 4 players is refused', () => {
    const id = created();
    registerAll(id, 3);
    const r = store.startTournament(id);
    expect(!r.ok && r.status).toBe(409);
  });

  test('start pairs round 1, marks the bye done and caps the rounds', () => {
    const id = created();
    registerAll(id, 5);
    const r = store.startTournament(id);
    if (!r.ok) throw new Error(r.error);
    const t = r.tournament;
    expect(t.status).toBe('running');
    expect(t.currentRound).toBe(1);
    expect(t.rounds).toBe(3);
    expect(t.matches).toHaveLength(3);
    const bye = t.matches.filter(m => m.b === null);
    expect(bye).toHaveLength(1);
    expect(bye[0].state).toBe('done');
    expect(bye[0].winner).toBe(bye[0].a);
    expect(t.matches.filter(m => m.b !== null).every(m => m.state === 'pending' && m.gameId === null)).toBe(true);
    const again = store.startTournament(id);
    expect(!again.ok && again.status).toBe(409);
  });

  test('admin rounds are capped to avoid impossible pairings', () => {
    const r = store.createTournament('admin', { name: 'Many', rounds: 10 });
    if (!r.ok) throw new Error(r.error);
    registerAll(r.tournament.id, 4);
    const s = store.startTournament(r.tournament.id);
    expect(s.ok && s.tournament.rounds).toBe(3);
  });

  test('withdrawing after the start is a drop and loses the open match', () => {
    const id = created();
    registerAll(id, 4);
    store.startTournament(id);
    const r = store.withdrawPlayer(id, 'p1');
    if (!r.ok) throw new Error(r.error);
    expect(r.tournament.entries.find(e => e.player === 'p1')!.dropped).toBe(true);
    const m = r.tournament.matches.find(x => x.a === 'p1' || x.b === 'p1')!;
    expect(m.state).toBe('done');
    expect(m.winner).not.toBe('p1');
  });

  test('cancel works while open or running, not twice', () => {
    const id = created();
    expect(store.cancelTournament(id).ok).toBe(true);
    const again = store.cancelTournament(id);
    expect(!again.ok && again.status).toBe(409);
    const reg = store.registerPlayer(id, 'p1', 'mine');
    expect(!reg.ok && reg.status).toBe(409);
  });
});

describe('lockedDeckIds', () => {
  test('locks while open or running and releases after cancel', () => {
    const id = created('Lock');
    expect(store.lockedDeckIds('p6')).not.toContain('mine');
    store.registerPlayer(id, 'p6', 'mine');
    expect(store.lockedDeckIds('p6')).toContain('mine');
    expect(store.deckLockedBy('p6', 'mine')).toBe('Lock');
    store.cancelTournament(id);
    expect(store.deckLockedBy('p6', 'mine')).toBeNull();
  });
});
