/**
 * @module open-product
 *
 * Sealed products: the reconstructed print sheets and fixed packs agree with the
 * cards' rarity codes, and opening a product gives the documented contents.
 */

import { describe, test, expect } from 'vitest';
import {
  FIXED_PACKS, PRODUCTS, SEALED_MODES, SHEET_IDS, getPrintSheet, loadCardPool, openProduct,
} from '../../index.js';
import type { CardDefinitionId, FixedPackId, ProductId } from '../../index.js';

const pool = loadCardPool();
const productIds = Object.keys(PRODUCTS) as ProductId[];
const packsOf = (set: string) => (Object.keys(FIXED_PACKS) as FixedPackId[])
  .filter(id => id.startsWith(set)).map(id => FIXED_PACKS[id]);
/** Spreads test seeds over 32 bits, as the first draw is uneven over small ones. */
const spread = (i: number) => Math.imul(i + 1, 0x9E3779B1) >>> 0;
const isAvatar = (id: CardDefinitionId) => {
  const card = pool[id];
  return card.cardType.endsWith('-character') && 'mind' in card && card.mind === null;
};

describe('print sheets', () => {
  // Every sheet had 121 places. The database accounts for only 120 of the
  // Against the Shadow uncommons.
  test.each(SHEET_IDS)('%s has the size of a printed sheet', id => {
    const expected = id === 'as-uncommon' ? 120 : id === 'tw-booster-common' ? 242 : 121;
    expect(getPrintSheet(id)).toHaveLength(expected);
  });

  test('regions come only from boosters', () => {
    const regions = (id: Parameters<typeof getPrintSheet>[0]) =>
      getPrintSheet(id).filter(card => pool[card].cardType === 'region').length;
    expect(regions('tw-starter-common')).toBe(0);
    expect(regions('tw-booster-common')).toBeGreaterThan(0);
  });
});

describe('fixed packs', () => {
  test.each(Object.entries(FIXED_PACKS))('%s has 24 cards including two avatars', (_id, cards) => {
    expect(cards).toHaveLength(24);
    expect(cards.filter(isAvatar)).toHaveLength(2);
  });

  // The havens of The Wizards are in every pack but coded as booster commons.
  const uncodedHavens = ['Rivendell', 'Grey Havens', 'Lórien', 'Edhellond'];

  test.each(['tw', 'le'])('%s cards appear in as many packs as their F code says', set => {
    const packs = packsOf(set);
    const offenders = Object.values(pool)
      .filter(card => card.id.startsWith(`${set}-`))
      .filter(card => {
        const coded = Number(/F(\d)$/.exec(card.rarity ?? '')?.[1] ?? 0);
        const expected = set === 'tw' && uncodedHavens.includes(card.name) ? 5 : coded;
        return packs.filter(pack => pack.includes(card.id)).length !== expected;
      })
      .map(card => `${card.id} (${card.name}): ${card.rarity}`);
    expect(offenders).toEqual([]);
  });
});

describe('openProduct', () => {
  const sizes: Record<ProductId, number> = {
    'tw-starter': 76, 'le-starter': 76,
    'tw-booster': 15, 'td-booster': 15, 'dm-booster': 15, 'le-booster': 15,
    'as-booster': 12,
  };

  test.each(productIds)('%s is reproducible and differs between seeds', id => {
    expect(openProduct(id, 7)).toEqual(openProduct(id, 7));
    expect(openProduct(id, 7)).not.toEqual(openProduct(id, 8));
  });

  test.each(productIds)('%s always has the documented contents', id => {
    const { fixedPacks, slots } = PRODUCTS[id];
    for (let i = 0; i < 200; i++) {
      const cards = openProduct(id, spread(i));
      expect(cards).toHaveLength(sizes[id]);
      let start = 0;
      if (fixedPacks) {
        start = 24;
        expect(fixedPacks.map(pack => FIXED_PACKS[pack])).toContainEqual(cards.slice(0, start));
      }
      for (const { count, sheet } of slots) {
        const places = getPrintSheet(sheet);
        for (const card of new Set(cards.slice(start, start + count))) {
          const drawn = cards.slice(start, start + count).filter(c => c === card).length;
          expect(drawn).toBeLessThanOrEqual(places.filter(c => c === card).length);
        }
        start += count;
      }
    }
  });

  test('all five fixed packs turn up about equally often', () => {
    const opened = Array.from({ length: 2000 }, (_, i) => openProduct('tw-starter', spread(i)).slice(0, 24));
    for (const pack of packsOf('tw')) {
      const share = opened.filter(cards => cards.every((card, i) => card === pack[i])).length / opened.length;
      expect(share).toBeGreaterThan(0.16);
      expect(share).toBeLessThan(0.24);
    }
  });

  test('a card printed twice on the sheet is opened twice as often', () => {
    const counts = { C1: 0, C2: 0 };
    for (let i = 0; i < 4000; i++) {
      for (const card of openProduct('td-booster', spread(i))) {
        const rarity = pool[card].rarity;
        if (rarity === 'C1' || rarity === 'C2') counts[rarity]++;
      }
    }
    const perCard = (rarity: 'C1' | 'C2') =>
      counts[rarity] / new Set(getPrintSheet('td-common').filter(c => pool[c].rarity === rarity)).size;
    expect(Math.abs(perCard('C2') / perCard('C1') - 2)).toBeLessThan(0.15);
  });

  test('promos are never opened', () => {
    for (const sheet of SHEET_IDS) {
      expect(getPrintSheet(sheet).filter(card => pool[card].rarity === 'P')).toEqual([]);
    }
  });
});

describe('sealed modes', () => {
  test.each(Object.entries(SEALED_MODES))('%s opens its starter first and gives an avatar of its alignment', (_id, mode) => {
    expect(mode.products[0]).toBe(mode.alignment === 'hero' ? 'tw-starter' : 'le-starter');
    const avatars = openProduct(mode.products[0], 1).filter(isAvatar);
    expect(avatars.length).toBeGreaterThanOrEqual(2);
    for (const id of avatars) expect(pool[id].cardType).toBe(`${mode.alignment}-character`);
  });
});
