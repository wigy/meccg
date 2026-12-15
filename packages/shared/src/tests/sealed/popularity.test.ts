/**
 * @module popularity.test
 *
 * Card popularity: which decks count, one vote per player, reprints counted
 * together, and scores of cards that few or no decks hold.
 */

import { describe, test, expect } from 'vitest';
import { computeCardPopularity, loadCardPool, popularityKey, popularityScore } from '../../index.js';
import type { CardDefinitionId, DeckList, PopularityGroup } from '../../index.js';

const pool = loadCardPool();
const id = (name: string, type: string) =>
  Object.values(pool).find(def => def.name === name && def.cardType === type)!.id;

const CRAM = id('Cram', 'hero-resource-item');
const ORCRIST = id('Orcrist', 'hero-resource-item');
const GLAMDRING = id('Glamdring', 'hero-resource-item');
const CAVE_DRAKE = id('Cave-drake', 'hazard-creature');
const ASSASSIN = id('Assassin', 'hazard-creature');
const HIGH_HELM = id('High Helm', 'minion-resource-item');

const entry = (card: CardDefinitionId, qty = 1) => ({ card, qty, name: card });

/** A finished deck: each list is filled up to 25 with copies of its first card. */
function deck(resources: CardDefinitionId[], hazards: CardDefinitionId[] = [CAVE_DRAKE], extra: Partial<DeckList> = {}): DeckList {
  const filled = (cards: CardDefinitionId[]) => cards.map((card, i) => entry(card, i === 0 ? 26 - cards.length : 1));
  return {
    id: 'deck', name: 'Deck', alignment: 'hero', pool: [], sites: [], sideboard: [],
    deck: { characters: [], resources: filled(resources), hazards: filled(hazards) },
    ...extra,
  };
}

const compute = (players: DeckList[][], catalog: DeckList[] = []) => computeCardPopularity(players, catalog, pool);
/** Score of a card in a group of one player's or several players' decks. */
const score = (players: DeckList[][], card: CardDefinitionId, group: PopularityGroup = 'hero') =>
  popularityScore(compute(players), group, pool[card]);

describe('which decks count', () => {
  test('sealed, unfinished, catalog and repeated decks do not', () => {
    const catalog = deck([CRAM]);
    const own = deck([ORCRIST]);
    const result = compute([[
      own, { ...own, id: 'same-cards', name: 'Same cards' },
      { ...catalog, id: 'my-copy' },
      deck([GLAMDRING], [CAVE_DRAKE], { gameLength: 'sealed' }),
      deck([GLAMDRING], []),
    ]], [catalog]);

    expect(result.decks).toBe(1);
    expect(Object.keys(result.groups.hero.cards)).toEqual([popularityKey(pool[ORCRIST])]);
  });

  test.each([
    ['an unknown alignment', { alignment: 'wizard' }],
    ['no starting pool', { pool: undefined }],
    ['no play deck', { deck: undefined }],
    ['an empty entry', { pool: [null] }],
  ])('a deck with %s is skipped', (_, change) => {
    const broken = { ...deck([ORCRIST]), ...change } as unknown as DeckList;
    expect(compute([[broken, deck([CRAM])]], [broken]).decks).toBe(1);
  });

  test('a changed catalog deck does', () => {
    expect(compute([[deck([CRAM, ORCRIST])]], [deck([CRAM])]).decks).toBe(1);
  });

  test('the sideboard does not', () => {
    const result = compute([[deck([CRAM], [CAVE_DRAKE], { sideboard: [entry(ORCRIST)] })]]);
    expect(result.groups.hero.cards).not.toHaveProperty([popularityKey(pool[ORCRIST])]);
  });
});

describe('votes', () => {
  test('each player has one vote, however many decks they have', () => {
    const regular = [[CRAM], [CRAM, GLAMDRING], [CRAM, ORCRIST, GLAMDRING]].map(cards => deck(cards));
    const players = [regular, [deck([ORCRIST])], [deck([ORCRIST, GLAMDRING])]];
    expect(score(players, ORCRIST)).toBeGreaterThan(score(players, CRAM));
  });

  test('a card in half of a player’s decks gets half the vote', () => {
    const { cards } = compute([[deck([CRAM, ORCRIST]), deck([CRAM])]]).groups.hero;
    const unseen = score([[deck([CRAM, ORCRIST]), deck([CRAM])]], GLAMDRING);
    expect(cards[popularityKey(pool[ORCRIST])] - unseen).toBeCloseTo((cards[popularityKey(pool[CRAM])] - unseen) / 2);
  });

  test('hazards count over all alignments, resources only within their own', () => {
    const players = [[deck([CRAM], [ASSASSIN])], [deck([HIGH_HELM], [ASSASSIN], { alignment: 'minion' })]];
    const { groups } = compute(players);
    expect([groups.hero.players, groups.minion.players, groups.hazards.players]).toEqual([1, 1, 2]);
    expect(groups.hero.cards).not.toHaveProperty([popularityKey(pool[HIGH_HELM])]);
    expect(score(players, ASSASSIN, 'hazards')).toBeGreaterThan(score(players, CAVE_DRAKE, 'hazards'));
  });

  test('reprints count as one card', () => {
    const printings = Object.values(pool).filter(def => popularityKey(def) === popularityKey(pool[CAVE_DRAKE]));
    expect(printings.length).toBeGreaterThan(1);
    const [first, second] = printings.map(def => def.id);
    const players = [[deck([CRAM], [first])], [deck([CRAM], [second])]];
    expect(Object.keys(compute(players).groups.hazards.cards)).toHaveLength(1);
    expect(score(players, first, 'hazards')).toBe(score(players, second, 'hazards'));
  });
});

describe('smoothing', () => {
  test('a staple of many players outranks a card that the only player of another group always plays', () => {
    const many = Array.from({ length: 10 }, () => [deck([CRAM])]);
    const one = [deck([HIGH_HELM], [CAVE_DRAKE], { alignment: 'minion' })];
    expect(score([...many, one], CRAM)).toBeGreaterThan(score([...many, one], HIGH_HELM, 'minion'));
  });

  test('an unseen card scores below a seen one of its type but above nothing', () => {
    const players = [[deck([CRAM])]];
    expect(score(players, ORCRIST)).toBeGreaterThan(0);
    expect(score(players, ORCRIST)).toBeLessThan(score(players, CRAM));
  });

  test('without any decks all scores are 0', () => {
    expect(score([], CRAM)).toBe(0);
  });
});
