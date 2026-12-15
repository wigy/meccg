/**
 * @module sealed-deck-validation
 *
 * Sealed decks: `validateDeck` with the opened cards limits the deck to those
 * cards, lets sites in freely, and applies the sealed minimums (25 resources,
 * 25 hazards, 10 creatures), which a pool short of cards lowers.
 */

import { describe, test, expect } from 'vitest';
import { SEALED_MODES, loadCardPool, openProduct, validateDeck } from '../../index.js';
import type { CardDefinitionId, DeckList, DeckListEntry, SealedModeId } from '../../index.js';
import { HAZARD_DECK_30, HERO_RESOURCES_30 } from '../test-helpers.js';

const pool = loadCardPool();
const id = (card: string) => card as CardDefinitionId;
const entry = (card: string, qty: number): DeckListEntry => ({ name: pool[card].name, card: id(card), qty });
/** The first `count` copies of a list of entries. */
const take = (entries: readonly DeckListEntry[], count: number): DeckListEntry[] => {
  let left = count;
  return entries.flatMap(e => {
    const qty = Math.min(e.qty, left);
    left -= qty;
    return qty > 0 ? [{ ...e, qty }] : [];
  });
};
/** Opened cards, one id per copy. */
const opened = (...entries: readonly DeckListEntry[]): CardDefinitionId[] =>
  entries.flatMap(e => Array.from({ length: e.qty }, () => e.card!));

const GANDALF = entry('tw-156', 1);
const RESOURCES_25 = take(HERO_RESOURCES_30, 25);
const HAZARDS_25 = take(HAZARD_DECK_30, 25);

function sealedDeck(changes: Partial<DeckList> = {}, cards: Partial<DeckList['deck']> = {}): DeckList {
  return {
    id: 'test-sealed', name: 'Sealed', alignment: 'hero', gameLength: 'sealed',
    pool: [], sideboard: [], sites: [entry('tw-421', 4), entry('tw-413', 1)],
    deck: { characters: [GANDALF], resources: RESOURCES_25, hazards: HAZARDS_25, ...cards },
    ...changes,
  };
}
const messages = (deck: DeckList, sealedPool: readonly CardDefinitionId[]) =>
  validateDeck(deck, pool, { sealedPool }).map(e => `${e.section}: ${e.message}`);

const FULL_POOL = opened(GANDALF, ...HERO_RESOURCES_30, ...HAZARD_DECK_30);

describe('sealed deck validation', () => {
  test('a 25/25 deck from opened cards is legal, with sites that were not opened', () => {
    expect(messages(sealedDeck(), FULL_POOL)).toEqual([]);
  });

  test('the same deck is too small as a constructed deck', () => {
    const errors = validateDeck({ ...sealedDeck(), gameLength: undefined }, pool).map(e => e.message);
    expect(errors).toContain('play deck: only 25 resources (min 30)');
  });

  test('a card that was not opened is rejected', () => {
    const deck = sealedDeck({ sideboard: [entry('tw-244', 1)] });
    expect(messages(deck, FULL_POOL)).toEqual([
      `sideboard: sealed deck: "${pool['tw-244'].name}" has 1 copies but only 0 opened`,
    ]);
  });

  test('copies are counted over all sections and reported once, where they run out', () => {
    // Three Gates of Morning are in the play deck; only two were opened.
    const twoGates = opened(GANDALF, ...HERO_RESOURCES_30, ...HAZARD_DECK_30);
    twoGates.splice(twoGates.indexOf(id('tw-243')), 1);
    expect(messages(sealedDeck(), twoGates)).toEqual([
      'resources: sealed deck: "Gates of Morning" has 3 copies but only 2 opened',
    ]);
  });

  test('24 resources are too few while more were opened, even if they sit in the sideboard', () => {
    const deck = sealedDeck({ sideboard: [entry('tw-362', 3)] }, { resources: take(HERO_RESOURCES_30, 24) });
    expect(messages(deck, FULL_POOL)).toContain('resources: play deck: only 24 resources (min 25)');
  });

  test('hazards must equal resources when neither is short', () => {
    const deck = sealedDeck({}, { resources: take(HERO_RESOURCES_30, 27) });
    expect(messages(deck, FULL_POOL)).toEqual(['hazards: play deck: 25 hazards must equal 27 resources']);
  });

  describe('when too few resources were opened', () => {
    // Twilight may count as a resource, so leave it out of the opened hazards.
    const hazards = HAZARD_DECK_30.filter(e => e.card !== id('tw-106'));
    const shortPool = opened(GANDALF, ...take(HERO_RESOURCES_30, 20), ...hazards);

    test('all of them plus 25 hazards are legal', () => {
      const deck = sealedDeck({}, { resources: take(HERO_RESOURCES_30, 20), hazards: take(hazards, 25) });
      expect(messages(deck, shortPool)).toEqual([]);
    });

    test('holding one back is not', () => {
      const deck = sealedDeck({}, { resources: take(HERO_RESOURCES_30, 19), hazards: take(hazards, 25) });
      expect(messages(deck, shortPool)).toEqual(['resources: play deck: only 19 resources (min 20)']);
    });

    test('more than 25 hazards are not', () => {
      const deck = sealedDeck({}, { resources: take(HERO_RESOURCES_30, 20), hazards: take(hazards, 26) });
      expect(messages(deck, shortPool)).toEqual(['hazards: play deck: 26 hazards must be exactly 25']);
    });
  });

  test('10 creatures are needed when the pool has them', () => {
    const creatures = take(HAZARD_DECK_30, 9);
    const events = ['tw-28', 'tw-106', 'tw-21', 'tw-27', 'tw-68', 'tw-93'].map(card => entry(card, 3));
    const hazards = take([...creatures, ...events], 25);
    const deck = sealedDeck({}, { hazards });
    expect(messages(deck, opened(GANDALF, ...HERO_RESOURCES_30, ...HAZARD_DECK_30, ...events)))
      .toContain('hazards: play deck: only 9 creatures in hazards (min 10)');
    expect(messages(deck, opened(GANDALF, ...HERO_RESOURCES_30, ...creatures, ...events)))
      .toEqual([]);
  });

  test('the sideboard has no maximum', () => {
    const spare = Object.values(pool)
      .filter(c => c.cardType === 'hero-resource-event' && !c.unique && !HERO_RESOURCES_30.some(e => e.card === c.id))
      .slice(0, 41).map(c => entry(c.id, 1));
    expect(spare).toHaveLength(41);
    const errors = messages(sealedDeck({ sideboard: spare }), [...FULL_POOL, ...opened(...spare)]);
    expect(errors.filter(e => e.includes('(max'))).toEqual([]);
  });

  test('the Sealed game length and the opened cards go together', () => {
    expect(messages(sealedDeck({ gameLength: 'short' }), FULL_POOL))
      .toEqual(['general: sealed deck: the game length must be Sealed']);
    expect(validateDeck(sealedDeck(), pool).map(e => e.message))
      .toContain('the Sealed game length is only for decks built from opened packs');
  });

  test.each(Object.keys(SEALED_MODES) as SealedModeId[])('a legal deck can be built from any %s pool', modeId => {
    const { alignment, products } = SEALED_MODES[modeId];
    for (let i = 0; i < 50; i++) {
      const cards = products.flatMap((product, n) => openProduct(product, Math.imul(i * 5 + n + 1, 0x9E3779B1) >>> 0));
      const counts = new Map<CardDefinitionId, number>();
      for (const card of cards) counts.set(card, (counts.get(card) ?? 0) + 1);
      const usable = (test: (cardType: string) => boolean): DeckListEntry[] => [...counts]
        .filter(([card]) => test(pool[card].cardType))
        // Wizard-specific cards need their wizard, which this deck may lack.
        .filter(([card]) => { const c = pool[card]; return !('keywords' in c && c.keywords?.some(k => k.endsWith('-specific'))); })
        .map(([card, count]) => { const c = pool[card]; return entry(card, 'unique' in c && c.unique ? 1 : Math.min(3, count)); });
      const creatures = usable(type => type === 'hazard-creature');
      const avatar = cards.find(card => { const c = pool[card]; return c.cardType === `${alignment}-character` && 'mind' in c && c.mind === null; })!;
      const deck = sealedDeck({ alignment, sites: [] }, {
        characters: [entry(avatar, 1)],
        resources: take(usable(type => type.startsWith(`${alignment}-resource-`)), 25),
        hazards: take([...creatures, ...usable(type => type.startsWith('hazard-') && type !== 'hazard-creature')], 25),
      });
      expect(messages(deck, cards)).toEqual([]);
    }
  });
});
