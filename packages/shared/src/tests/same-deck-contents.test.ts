/**
 * @module same-deck-contents.test
 *
 * `sameDeckContents` compares two decks by card multiset per section; it is
 * what the game server uses to enforce a tournament's registered deck.
 */

import { describe, test, expect } from 'vitest';
import { sameDeckContents } from '../deck-validation.js';
import type { CardDefinitionId, DeckList, DeckListEntry } from '../index.js';

const entry = (card: string, qty: number): DeckListEntry => ({ name: card, card: card as CardDefinitionId, qty });

function deck(overrides: Partial<DeckList> = {}): DeckList {
  return {
    id: 'a', name: 'A', alignment: 'hero',
    pool: [entry('tw-123', 1), entry('tw-149', 1)],
    deck: {
      characters: [entry('tw-156', 3)],
      hazards: [entry('tw-1', 2), entry('tw-2', 1)],
      resources: [entry('tw-3', 4)],
    },
    sites: [entry('tw-258', 1)],
    sideboard: [entry('tw-4', 2)],
    ...overrides,
  };
}

describe('sameDeckContents', () => {
  test('identical decks match, whatever their id and name', () => {
    expect(sameDeckContents(deck(), deck({ id: 'b', name: 'B' }))).toBe(true);
  });

  test('reordered and split entries match', () => {
    const other = deck({
      pool: [entry('tw-149', 1), entry('tw-123', 1)],
      deck: {
        characters: [entry('tw-156', 1), entry('tw-156', 2)],
        hazards: [entry('tw-2', 1), entry('tw-1', 2)],
        resources: [entry('tw-3', 4)],
      },
    });
    expect(sameDeckContents(deck(), other)).toBe(true);
  });

  test('one card different in the draw deck does not match', () => {
    const other = deck({
      deck: { characters: [entry('tw-156', 3)], hazards: [entry('tw-1', 2), entry('tw-2', 1)], resources: [entry('tw-5', 4)] },
    });
    expect(sameDeckContents(deck(), other)).toBe(false);
  });

  test('one copy more or less does not match', () => {
    const other = deck({ pool: [entry('tw-123', 2), entry('tw-149', 1)] });
    expect(sameDeckContents(deck(), other)).toBe(false);
  });

  test('a sideboard difference does not match', () => {
    expect(sameDeckContents(deck(), deck({ sideboard: [entry('tw-4', 1)] }))).toBe(false);
  });

  test('a site difference does not match', () => {
    expect(sameDeckContents(deck(), deck({ sites: [entry('tw-259', 1)] }))).toBe(false);
  });
});
