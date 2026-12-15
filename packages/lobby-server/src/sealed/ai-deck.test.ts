/**
 * @module sealed/ai-deck.test
 *
 * The AI's weekly sealed deck: when a week starts, that it is built once per
 * week, and what players may learn of it; and playing against it. Also the
 * automatic building of a player's deck, which works the same way.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { SEALED_MODES, loadCardPool, validateDeck } from '@meccg/shared';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-sealed-ai-test-'));
process.env.HOME = home;
process.env.MASTER_KEY = 'test-master-key';
process.env.JWT_SECRET = 'test-jwt-secret';

let ai: typeof import('./ai-deck.js');
let play: typeof import('./play.js');
let store: typeof import('./store.js');
let players: typeof import('../players/store.js');

beforeAll(async () => {
  ai = await import('./ai-deck.js');
  play = await import('./play.js');
  store = await import('./store.js');
  players = await import('../players/store.js');
});
beforeEach(() => {
  fs.rmSync(ai.aiSealedPath(), { force: true });
  fs.rmSync(path.join(home, '.meccg', 'players'), { recursive: true, force: true });
});
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); });

const TUESDAY = new Date('2026-12-15T12:00:00.000Z');
const NEXT_FRIDAY = new Date('2026-12-18T00:00:00.000Z');

test.each([
  ['2026-12-17T23:59:59.999Z', '2026-12-11'],
  ['2026-12-18T00:00:00.000Z', '2026-12-18'],
  ['2026-12-18T23:59:59.999Z', '2026-12-18'],
  ['2027-01-03T10:00:00.000Z', '2027-01-01'],
])('%s is in the week of Friday %s', (now, friday) => {
  expect(ai.weekStart(new Date(now)).toISOString()).toBe(`${friday}T00:00:00.000Z`);
});

describe('the deck of the week', () => {
  test('is built once, and replaced on the next Friday', () => {
    expect(ai.currentAiSealedWeek()).toBeNull();
    expect(ai.ensureAiSealedWeek(TUESDAY)).toBe(true);
    const first = ai.currentAiSealedWeek()!;
    expect(ai.ensureAiSealedWeek(new Date(NEXT_FRIDAY.getTime() - 1))).toBe(false);
    expect(ai.currentAiSealedWeek()).toEqual(first);

    expect(ai.ensureAiSealedWeek(NEXT_FRIDAY)).toBe(true);
    expect(ai.loadAiSealedWeeks().map(w => w.week)).toEqual(['2026-12-18', '2026-12-11']);
  });

  test('is a legal sealed deck of its pool', () => {
    ai.ensureAiSealedWeek(TUESDAY);
    const { deck, modeId, products } = ai.currentAiSealedWeek()!;
    expect(deck.alignment).toBe(SEALED_MODES[modeId].alignment);
    expect(products.map(p => p.productId)).toEqual(SEALED_MODES[modeId].products);
    expect(validateDeck(deck, loadCardPool(), { sealedPool: products.flatMap(p => p.opened) })).toEqual([]);
  });
});

describe('playing against it', () => {
  /** A player with an automatically built sealed deck selected. */
  function createPlayer(): void {
    players.createPlayer({ name: 'alice', email: 'alice@example.com', passwordHash: 'x', createdAt: TUESDAY.toISOString() });
    store.startSealedSession('alice', 'le-mixed', TUESDAY);
    SEALED_MODES['le-mixed'].products.forEach((_, i) => store.openSealedProduct('alice', i, TUESDAY));
    expect(store.autoBuildSealedDeck('alice', TUESDAY).ok).toBe(true);
    players.setCurrentDeck('alice', players.sealedDeckId('alice'));
  }

  test('a sealed deck plays the AI’s sealed deck and no other', () => {
    createPlayer();
    expect(play.aiGameProblem('alice', play.AI_SEALED_DECK, TUESDAY)).toContain('no sealed deck yet');
    ai.ensureAiSealedWeek(TUESDAY);
    expect(play.aiGameProblem('alice', play.AI_SEALED_DECK, TUESDAY)).toBeNull();
    expect(play.aiGameProblem('alice', 'random', TUESDAY)).toContain('only play the AI');
  });

  test('a game rejoined after Friday keeps its deck', () => {
    createPlayer();
    ai.ensureAiSealedWeek(TUESDAY);
    const started = play.aiSealedSeat('alice', 'AI-MC')!;
    expect(Object.keys(started.sealedPools)).toEqual(['alice', 'AI-MC']);
    ai.ensureAiSealedWeek(NEXT_FRIDAY);
    expect(play.aiSealedSeat('alice', 'AI-MC', started.id)).toEqual(started);
    expect(play.aiSealedSeat('alice', 'AI-MC')!.id).not.toBe(started.id);
  });

  test('an automatically built deck keeps the player’s notes', () => {
    createPlayer();
    store.saveSealedDeck('alice', { notes: 'Mine', pool: [], sites: [], sideboard: [], deck: { characters: [], hazards: [], resources: [] } }, TUESDAY);
    const built = store.autoBuildSealedDeck('alice', TUESDAY);
    expect(built.ok && built.session.deck?.notes).toBe('Mine');
    expect(built.ok && built.session.deck?.deck.resources.length).toBeGreaterThan(0);
  });
});
