/**
 * @module build-deck.test
 *
 * The sealed deck builder: over many pools of every mode the deck is legal, of
 * minimum size and full of characters; and it prefers certified, popular cards.
 */

import { describe, test, expect } from 'vitest';
import {
  SEALED_MODES, buildSealedDeck, computeCardPopularity, isAvatarCharacter, isCharacterCard, loadCardPool, openProduct, validateDeck,
} from '../../index.js';
import type { CardDefinitionId, DeckList, DeckListEntry, SealedModeId } from '../../index.js';

const cards = loadCardPool();
const NO_STATISTICS = computeCardPopularity([], [], cards);
const size = (entries: readonly DeckListEntry[]) => entries.reduce((sum, e) => sum + e.qty, 0);
const certified = (e: DeckListEntry) => 'certified' in cards[e.card!];

/** A pool of the mode. Seeds are spread out, see `openProduct`. */
const openMode = (modeId: SealedModeId, n: number): CardDefinitionId[] =>
  SEALED_MODES[modeId].products.flatMap((id, i) => openProduct(id, Math.imul(n * 16 + i + 1, 0x9E3779B1) >>> 0));

const build = (opened: readonly CardDefinitionId[], alignment: 'hero' | 'minion', popularity = NO_STATISTICS): DeckList => ({
  id: 'sealed', name: 'Sealed', alignment, gameLength: 'sealed', ...buildSealedDeck(opened, alignment, popularity, cards),
});

describe.each(Object.keys(SEALED_MODES) as SealedModeId[])('%s', modeId => {
  const { alignment } = SEALED_MODES[modeId];
  const built = Array.from({ length: 100 }, (_, n) => {
    const opened = openMode(modeId, n);
    return { opened, deck: build(opened, alignment) };
  });

  test('every deck is legal', () => {
    for (const { opened, deck } of built) {
      expect(validateDeck(deck, cards, { sealedPool: opened }).map(e => e.message)).toEqual([]);
    }
  });

  test('the play deck has 25 resources and 25 hazards', () => {
    for (const { deck } of built) {
      expect([size(deck.deck.resources), size(deck.deck.hazards)]).toEqual([25, 25]);
    }
  });

  test('no certified character is left out while there is room', () => {
    for (const { deck } of built) {
      const isOther = (e: DeckListEntry) => isCharacterCard(cards[e.card!]) && !isAvatarCharacter(cards[e.card!])
        && cards[e.card!].cardType === `${alignment}-character`;
      const isFull = size(deck.pool.filter(isOther)) === 10 && size(deck.deck.characters.filter(isOther)) === 10;
      const spare = deck.sideboard.filter(e => isOther(e) && !(alignment === 'hero' && deck.deck.hazards.some(h => h.card === e.card)));
      const agents = spare.filter(e => (cards[e.card!] as { keywords?: string[] }).keywords?.includes('agent'));
      expect(isFull || spare.length === agents.length).toBe(true);
    }
  });

  test('the starting company fits 5 characters and 20 mind', () => {
    for (const { deck } of built) {
      // An entry may include further copies that are not in the company.
      const company = deck.pool.filter(e => e.favourite);
      const mind = company.reduce((sum, e) => sum + ((cards[e.card!] as { mind?: number }).mind ?? 0), 0);
      expect(size(company)).toBeGreaterThanOrEqual(3);
      expect(company.length).toBeLessThanOrEqual(5);
      expect(mind).toBeLessThanOrEqual(20);
    }
  });

  test('uncertified cards are used only to reach a minimum', () => {
    for (const { deck } of built) {
      expect([...deck.pool, ...deck.deck.characters, ...deck.sideboard, ...deck.sites].every(certified)).toBe(true);
    }
  });
});

describe('choices', () => {
  test('the same cards give the same deck, whatever their order', () => {
    const opened = openMode('tw-4tw', 1);
    expect(build([...opened].reverse(), 'hero')).toEqual(build(opened, 'hero'));
  });

  test('a card that humans play is preferred', () => {
    const opened = openMode('tw-4tw', 2);
    const spare = build(opened, 'hero').sideboard.find(e => cards[e.card!].cardType === 'hero-resource-event')!;
    const played = [{ ...spare, qty: 25 }];
    const human: DeckList = {
      ...build(opened, 'hero'), gameLength: 'short', deck: { characters: [], resources: played, hazards: [{ ...played[0], card: 'tw-20' as CardDefinitionId }] },
    };
    const deck = build(opened, 'hero', computeCardPopularity([[human]], [], cards));
    expect(deck.deck.resources.map(e => e.card)).toContain(spare.card);
  });

  test('a pool short of resources gives a smaller but legal deck', () => {
    const opened = openMode('tw-4tw', 3).filter((id, i) => !cards[id].cardType.includes('-resource-') || i % 4 === 0);
    const deck = build(opened, 'hero');
    expect(size(deck.deck.resources)).toBeLessThan(25);
    expect(validateDeck(deck, cards, { sealedPool: opened }).map(e => e.message)).toEqual([]);
  });

  test('nothing opened gives an empty deck', () => {
    const deck = build([], 'minion');
    expect([deck.pool, deck.deck.characters, deck.deck.resources, deck.deck.hazards, deck.sideboard]).toEqual([[], [], [], [], []]);
  });
});
