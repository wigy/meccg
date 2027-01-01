/**
 * @module players/test-accounts
 *
 * The accounts every test server starts with, so testers needn't register
 * players and pick decks first: `admin` with a password (only the master key
 * opens it elsewhere) and enough players with legal decks for a tournament.
 * `shipwerk.yml` runs it as the seed command, and its testing guide tells
 * testers the names. Keep the two in step.
 */

import type { DeckList } from '@meccg/shared';
import { testApiEnabled } from '../config.js';
import { hashPassword } from '../auth/password.js';
import { createPlayer, ensureSystemPlayers, findDeckById, findPlayer, savePlayerDeck, setCurrentDeck, setPasswordHash } from './store.js';

/** The password of every seeded account. Public: it opens only throwaway test servers. */
export const TEST_PASSWORD = 'tester';

/** A stock deck of each alignment. Every tester has all of them, the n-th tester with the n-th selected. */
export const TEST_DECKS: readonly string[] = [
  'challenge-deck-a', // hero
  'challenge-deck-f', // minion
  'challenge-deck-o', // fallen-wizard
  'challenge-deck-1', // balrog
];

/** The seeded players: as many as a tournament needs, one per deck. */
export const TEST_PLAYERS: readonly string[] = TEST_DECKS.map((_, i) => `tester${i + 1}`);

/**
 * Create the test accounts that don't exist yet; existing ones stay as they
 * are. Throws where the test API is off, so a production server can never get
 * an admin with a known password.
 */
export async function seedTestAccounts(): Promise<void> {
  if (!testApiEnabled()) throw new Error('Test accounts are only for test servers (TEST_API=1 and no SHIPWERK_API_TOKEN)');
  ensureSystemPlayers();
  if (!findPlayer('admin')?.passwordHash) setPasswordHash('admin', await hashPassword(TEST_PASSWORD));
  for (const [i, name] of TEST_PLAYERS.entries()) {
    if (findPlayer(name)) continue;
    createPlayer({ name, email: `${name}@example.com`, passwordHash: await hashPassword(TEST_PASSWORD), createdAt: new Date().toISOString() });
    for (const id of TEST_DECKS) {
      const deck = findDeckById(name, id);
      if (!deck) throw new Error(`Stock deck ${id} is missing`);
      // A copy, as the lobby makes it: with an id of its own, and not approved.
      const copy: DeckList = { ...deck, approved: undefined, id: `${name}-${id}` };
      savePlayerDeck(name, copy);
    }
    setCurrentDeck(name, `${name}-${TEST_DECKS[i]}`);
  }
}
