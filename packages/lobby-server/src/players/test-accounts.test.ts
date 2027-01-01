/**
 * @module players/test-accounts.test
 *
 * The accounts of a test server: they sign in, have a legal deck of every
 * alignment and fill a tournament; a second run changes nothing, and a
 * production server refuses.
 *
 * HOME is pointed at a temporary directory before anything is imported,
 * because the player and secrets paths resolve from it at load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { DeckList } from '@meccg/shared';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-test-accounts-'));
process.env.HOME = home;
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.MASTER_KEY = 'test-master-key';
delete process.env.PLAYERS_DIR;
delete process.env.TOURNAMENTS_DIR;

let seed: typeof import('./test-accounts.js');
let store: typeof import('./store.js');
let passwords: typeof import('../auth/password.js');
let tournaments: typeof import('../tournaments/store.js');

beforeAll(async () => {
  seed = await import('./test-accounts.js');
  store = await import('./store.js');
  passwords = await import('../auth/password.js');
  tournaments = await import('../tournaments/store.js');
});

beforeEach(() => {
  fs.rmSync(path.join(home, '.meccg'), { recursive: true, force: true });
  process.env.TEST_API = '1';
  delete process.env.SHIPWERK_API_TOKEN;
});

afterAll(() => {
  delete process.env.TEST_API;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('seedTestAccounts', () => {
  test('admin and the testers sign in with the test password', async () => {
    await seed.seedTestAccounts();
    for (const name of ['admin', ...seed.TEST_PLAYERS]) {
      expect(await passwords.verifyPassword(seed.TEST_PASSWORD, store.findPlayer(name)!.passwordHash), name).toBe(true);
    }
  });

  test('every tester has a deck of each alignment, a different one selected, and all are legal in a tournament', async () => {
    await seed.seedTestAccounts();
    const selected = new Set<string>();
    for (const name of seed.TEST_PLAYERS) {
      const decks = store.listPlayerDecks(name) as DeckList[];
      expect(new Set(decks.map(d => d.alignment)).size).toBe(4);
      selected.add(store.findOwnDeckById(name, store.getCurrentDeck(name)!)!.alignment);
      for (const deck of decks) {
        const event = tournaments.createTournament('admin', { name: 'Legality' });
        if (!event.ok) throw new Error(event.error);
        expect(tournaments.registerPlayer(event.tournament.id, name, deck.id), deck.name).toMatchObject({ ok: true });
      }
    }
    expect(selected.size).toBe(4);
    expect(seed.TEST_PLAYERS.length).toBeGreaterThanOrEqual(tournaments.MIN_PLAYERS);
  });

  test('a second run keeps what testers changed', async () => {
    await seed.seedTestAccounts();
    store.setDisplayName('tester1', 'Changed');
    store.setPasswordHash('admin', 'changed');
    await seed.seedTestAccounts();
    expect(store.getDisplayName('tester1')).toBe('Changed');
    expect(store.findPlayer('admin')!.passwordHash).toBe('changed');
  });

  test('refuses anywhere but on a test server', async () => {
    process.env.SHIPWERK_API_TOKEN = 'token';
    await expect(seed.seedTestAccounts()).rejects.toThrow('only for test servers');
    delete process.env.SHIPWERK_API_TOKEN;
    delete process.env.TEST_API;
    await expect(seed.seedTestAccounts()).rejects.toThrow('only for test servers');
    expect(store.findPlayer('admin')?.passwordHash ?? '').toBe('');
  });
});
