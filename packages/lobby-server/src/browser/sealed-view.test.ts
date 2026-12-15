/**
 * @module sealed-view.test
 *
 * Tests for what the Sealed page works out from a session: grouping a product's
 * cards by rarity, the pool summary, the time left and the reveal order.
 */

import { describe, test, expect } from 'vitest';
import { PRODUCTS, SEALED_MODES, loadCardPool, openProduct } from '@meccg/shared';
import type { CardDefinitionId, ProductId, SealedModeId } from '@meccg/shared';
import { formatTimeLeft, groupCards, productSize, revealTimes, summarizePool } from './sealed-view.js';

const pool = loadCardPool();
const productIds = Object.keys(PRODUCTS) as ProductId[];

describe('groupCards', () => {
  test.each(productIds)('%s: the groups hold every card, in order, under its own rarity', id => {
    const cards = openProduct(id, 12345);
    expect(cards).toHaveLength(productSize(id));
    const groups = groupCards(id, cards);
    expect(groups.flatMap(g => g.cards)).toEqual(cards);
    expect(groups.at(-1)!.tier).toBe('rare');
    for (const { tier, cards: members } of groups) {
      if (tier === 'fixed') continue;
      const letter = tier === 'common' ? 'C' : tier === 'uncommon' ? 'U' : 'R';
      for (const card of members) {
        expect((pool[card] as { rarity?: string }).rarity, card).toMatch(new RegExp(`^${letter}`));
      }
    }
  });
});

describe('summarizePool', () => {
  test.each(Object.keys(SEALED_MODES) as SealedModeId[])('%s: every opened card is counted once', modeId => {
    const cards = SEALED_MODES[modeId].products.flatMap((id, i) => openProduct(id, 1000 + i));
    const summary = summarizePool(cards, modeId, pool);
    expect(Object.values(summary).reduce((a: number, b: number) => a + b, 0)).toBe(cards.length);
    expect(summary.characters).toBeGreaterThan(0);
  });

  test('cards of the other side are kept apart', () => {
    const ids = ['hero-character', 'minion-character'].map(type =>
      Object.keys(pool).find(id => pool[id].cardType === type) as CardDefinitionId);
    expect(summarizePool(ids, 'tw-4tw', pool)).toMatchObject({ characters: 1, otherSide: 1 });
    expect(summarizePool(ids, 'le-4le', pool)).toMatchObject({ characters: 1, otherSide: 1 });
  });
});

describe('formatTimeLeft', () => {
  const end = '2026-12-22T12:00:00.000Z';
  test.each([
    ['2026-12-15T12:00:00.000Z', '7 days 0 h'],
    ['2026-12-21T09:30:00.000Z', '1 day 2 h'],
    ['2026-12-22T08:45:00.000Z', '3 h 15 min'],
    ['2026-12-22T11:55:00.000Z', '5 min'],
    ['2026-12-22T11:59:30.000Z', 'less than a minute'],
    ['2026-12-23T00:00:00.000Z', 'less than a minute'],
  ])('at %s: %s', (now, expected) => {
    expect(formatTimeLeft(end, new Date(now))).toBe(expected);
  });
});

describe('revealTimes', () => {
  test.each(productIds)('%s: cards turn over in order, within a few seconds', id => {
    const times = revealTimes(groupCards(id, openProduct(id, 7)));
    expect(times).toHaveLength(productSize(id));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times.at(-1)).toBeLessThan(6000);
  });
});
