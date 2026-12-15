/**
 * @module sealed-deck.test
 *
 * Tests for building a sealed deck from the opened cards: copies are limited to
 * those opened, the sideboard gives its copies up to the play deck, and what the
 * editor calls unusable is what deck validation refuses.
 */

import './test-dom-bootstrap.js'; // must precede the app-state import (load-time window access)
import { describe, test, expect } from 'vitest';
import { SEALED_MODES, isUsableInSection, loadCardPool, openProduct, validateDeck } from '@meccg/shared';
import type { DeckList, SealedModeId, SealedSessionView } from '@meccg/shared';
import { availableCopies, isInPool, newSealedDeck, openedCopies, takeCopy, usedCopies } from './sealed-deck.js';

const pool = loadCardPool();

function session(modeId: SealedModeId): SealedSessionView {
  return {
    modeId, createdAt: '2026-12-15T00:00:00.000Z', expiresAt: '2026-12-22T00:00:00.000Z', expired: false, deck: null,
    products: SEALED_MODES[modeId].products.map((productId, i) => ({ productId, cards: openProduct(productId, 500 + i) })),
  };
}
const DOOR = 'tw-243'; // Gates of Morning
const opened = new Map([[DOOR, 2]]);
const emptyDeck = () => newSealedDeck(session('tw-4tw'));

describe('copies of an opened card', () => {
  test('can be added until all are in the deck', () => {
    const deck = emptyDeck();
    expect(availableCopies(deck, opened, DOOR, 'resources')).toBe(2);
    takeCopy(deck, opened, DOOR, 'resources');
    takeCopy(deck, opened, DOOR, 'resources');
    takeCopy(deck, opened, DOOR, 'resources');
    expect(deck.deck.resources).toEqual([{ name: 'Gates of Morning', card: DOOR, qty: 2 }]);
    expect(availableCopies(deck, opened, DOOR, 'resources')).toBe(0);
  });

  test('come out of the sideboard when no other copy is left', () => {
    const deck = emptyDeck();
    takeCopy(deck, opened, DOOR, 'sideboard');
    takeCopy(deck, opened, DOOR, 'sideboard');
    expect(availableCopies(deck, opened, DOOR, 'sideboard')).toBe(0);
    expect(availableCopies(deck, opened, DOOR, 'resources')).toBe(2);
    takeCopy(deck, opened, DOOR, 'resources');
    expect(deck.sideboard[0].qty).toBe(1);
    takeCopy(deck, opened, DOOR, 'resources');
    expect(deck.sideboard).toEqual([]);
    expect(usedCopies(deck, DOOR)).toBe(2);
  });

  test('a free copy is used before one in the sideboard', () => {
    const deck = emptyDeck();
    takeCopy(deck, opened, DOOR, 'sideboard');
    takeCopy(deck, opened, DOOR, 'resources');
    expect(deck.sideboard[0].qty).toBe(1);
  });

  test('a card that was not opened cannot be added, but a site can', () => {
    const deck = emptyDeck();
    takeCopy(deck, opened, 'tw-244', 'resources');
    expect(deck.deck.resources).toEqual([]);
    const before = deck.sites.find(e => e.card === 'tw-421')!.qty;
    takeCopy(deck, opened, 'tw-421', 'sites');
    expect(deck.sites.find(e => e.card === 'tw-421')!.qty).toBe(before + 1);
  });
});

describe.each(Object.keys(SEALED_MODES) as SealedModeId[])('%s', modeId => {
  const view = session(modeId);
  const copies = openedCopies(view);
  const sealedPool = view.products.flatMap(p => p.cards ?? []);
  const { alignment } = SEALED_MODES[modeId];

  test('a new deck has no errors about its sites or its cards', () => {
    const errors = validateDeck(newSealedDeck(view) as unknown as DeckList, pool, { sealedPool });
    expect(errors.filter(e => e.card || e.section === 'sites' || e.section === 'general')).toEqual([]);
  });

  test('putting every opened card in the sideboard never exceeds what was opened', () => {
    const deck = newSealedDeck(view);
    for (const [card, count] of copies) {
      if (!isInPool(pool[card], copies)) continue;
      for (let i = 0; i <= count; i++) takeCopy(deck, copies, card, 'sideboard');
      expect(usedCopies(deck, card)).toBe(count);
    }
    const errors = validateDeck(deck as unknown as DeckList, pool, { sealedPool });
    expect(errors.filter(e => e.code === 'not-opened')).toEqual([]);
  });

  test('validation refuses the resources and characters that the editor dims', () => {
    for (const [card] of copies) {
      const def = pool[card];
      if (!isInPool(def, copies)) continue;
      const isCharacter = def.cardType.endsWith('-character');
      if (!isCharacter && !def.cardType.includes('-resource-')) continue;
      const section = isCharacter ? 'characters' : 'resources';
      const deck = newSealedDeck(view);
      takeCopy(deck, copies, card, section);
      const refused = validateDeck(deck as unknown as DeckList, pool, { sealedPool })
        .some(e => e.card === card && e.message.includes('has cardType'));
      expect(refused, `${def.name} in ${section}`).toBe(!isUsableInSection(def, section, alignment));
    }
  });
});
