/**
 * @module sealed/popularity.test
 *
 * Which decks on disk the popularity statistics are built from: stored and played
 * decks of human accounts, never those of system accounts or AI seats.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { test, expect, beforeAll, afterAll } from 'vitest';
import type { CardDefinitionId, DeckList } from '@meccg/shared';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-popularity-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.GAME_RECORDS_DIR = path.join(home, 'games');

let popularity: typeof import('./popularity.js');
let players: typeof import('../players/store.js');

beforeAll(async () => {
  popularity = await import('./popularity.js');
  players = await import('../players/store.js');
});
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); });

/** A finished hero deck of 25 copies of one resource. */
const deck = (card: string): DeckList => ({
  id: `deck-${card}`, name: card, alignment: 'hero', pool: [], sites: [], sideboard: [],
  deck: {
    characters: [],
    resources: [{ card: card as CardDefinitionId, qty: 25, name: card }],
    hazards: [{ card: 'tw-20' as CardDefinitionId, qty: 25, name: 'hazard' }],
  },
});

test('counts stored and played decks of humans only', () => {
  players.ensureSystemPlayers();
  for (const name of ['Alice', 'Bob']) {
    players.createPlayer({ name, email: `${name}@example.com`, passwordHash: 'x', createdAt: '2026-12-15T00:00:00.000Z' });
  }
  players.savePlayerDeck('Alice', deck('tw-244'));
  players.savePlayerDeck('ai', deck('tw-245'));
  fs.mkdirSync(process.env.GAME_RECORDS_DIR!, { recursive: true });
  const seats = [
    { name: 'bob', human: true, deck: { deckList: deck('tw-246') } },
    { name: 'AI-MC', human: false, deck: { deckList: deck('tw-247') } },
  ];
  fs.writeFileSync(path.join(process.env.GAME_RECORDS_DIR!, 'g1.json'), JSON.stringify({ gameId: 'g1', winner: 'bob', players: seats }));

  const built = popularity.rebuildCardPopularity();
  expect(built.decks).toBe(2);
  expect(built.groups.hero.players).toBe(2);
  expect(Object.keys(built.groups.hero.cards)).toHaveLength(2);

  expect(popularity.loadCardPopularity()).toEqual(built);
  expect(fs.readFileSync(popularity.popularityPath(), 'utf-8')).not.toMatch(/alice|bob/i);
});
