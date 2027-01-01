/**
 * @module sealed/play.test
 *
 * Who may play whom: sealed decks only play each other, must be legal, and must
 * come from a pool that has not expired. Uses the real stores in a throwaway
 * home directory, set before they are imported because they read it then.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-sealed-play-test-'));
process.env.HOME = home;
// Outside `.meccg`, which beforeEach deletes: the lobby log opens its file
// asynchronously on import, and an open racing that delete fails with ENOENT.
process.env.LOG_DIR = path.join(home, 'lobby-log');
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let play: typeof import('./play.js');
let store: typeof import('./store.js');
let players: typeof import('../players/store.js');

const NOW = new Date('2026-12-15T12:00:00.000Z');
const LATER = new Date('2026-12-23T12:00:00.000Z');
const emptyDeck = { pool: [], sites: [], sideboard: [], deck: { characters: [], hazards: [], resources: [] } };
const name = (player: string) => player;

/** Give the player an opened pool with an (illegal, empty) deck, and select it. */
function selectSealedDeck(player: string): void {
  store.startSealedSession(player, 'tw-4tw', NOW);
  for (let i = 0; i < 5; i++) store.openSealedProduct(player, i, NOW);
  store.saveSealedDeck(player, emptyDeck, NOW);
  players.setCurrentDeck(player, players.sealedDeckId(player));
}

beforeAll(async () => {
  play = await import('./play.js');
  store = await import('./store.js');
  players = await import('../players/store.js');
});
beforeEach(() => {
  fs.rmSync(path.join(home, '.meccg'), { recursive: true, force: true });
  for (const player of ['alice', 'bob']) {
    players.createPlayer({ name: player, email: `${player}@example.com`, passwordHash: 'x', createdAt: NOW.toISOString() });
    players.setCurrentDeck(player, 'some-deck');
  }
});
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); });

describe('pairing two players', () => {
  test('two constructed decks play without opened cards', () => {
    expect(play.pairPlayers('alice', 'bob', name, NOW)).toEqual({ ok: true });
    expect(play.sealedPoolsOf('alice', 'bob')).toBeUndefined();
  });

  test('a sealed deck does not play a constructed one, whoever challenges', () => {
    selectSealedDeck('alice');
    for (const [a, b] of [['alice', 'bob'], ['bob', 'alice']]) {
      expect(play.pairPlayers(a, b, name, NOW)).toEqual({
        ok: false, error: 'alice has a sealed deck selected and bob does not. Sealed decks only play each other.',
      });
    }
    expect(play.sealedPoolsOf('alice', 'bob')).toBeUndefined();
  });

  test('an unfinished sealed deck is refused', () => {
    selectSealedDeck('alice');
    selectSealedDeck('bob');
    const pairing = play.pairPlayers('alice', 'bob', name, NOW);
    expect(pairing).toMatchObject({ ok: false });
    expect((pairing as { error: string }).error).toContain('alice’s sealed deck is not legal yet');
  });

  test('an expired pool is refused', () => {
    selectSealedDeck('alice');
    selectSealedDeck('bob');
    expect(play.pairPlayers('alice', 'bob', name, LATER)).toEqual({ ok: false, error: 'alice’s sealed pool has expired.' });
  });
});

describe('playing the AI', () => {
  test('a constructed deck cannot face a sealed one', () => {
    expect(play.aiGameProblem('alice', 'random', NOW)).toBeNull();
    for (const deckId of [play.AI_SEALED_DECK, 'sealed:2026-12-11', players.sealedDeckId('alice')]) {
      expect(play.aiGameProblem('alice', deckId, NOW)).toContain('only play each other');
    }
  });

  test('an unfinished or expired sealed deck is refused', () => {
    selectSealedDeck('alice');
    expect(play.aiGameProblem('alice', play.AI_SEALED_DECK, NOW)).toContain('not legal yet');
    expect(play.aiGameProblem('alice', play.AI_SEALED_DECK, LATER)).toContain('expired');
  });

  test('without a stored week there is no AI sealed seat', () => {
    expect(play.aiSealedSeat('alice', 'AI-MC')).toBeNull();
  });
});
