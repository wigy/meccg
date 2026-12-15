/**
 * @module sealed/popularity
 *
 * How often human players put each card in their decks. The sealed deck builder
 * takes popular cards first. Only decks built by humans may be counted: AI decks
 * and catalog decks would feed the builder its own choices.
 */

import { PLAY_DECK_MINIMUMS } from '../constants.js';
import type { CardDefinition, DeckList, DeckListEntry } from '../types/cards.js';

/** The choices a card competes in: hazards are shared, the rest depends on the side played. */
export type PopularityGroup = DeckList['alignment'] | 'hazards';

/** Scores of one group, each between 0 and 1. */
export interface GroupPopularity {
  /** Players whose decks the scores come from. */
  readonly players: number;
  /** Score of each card found in a deck, by {@link popularityKey}. */
  readonly cards: Readonly<Record<string, number>>;
  /** Score of a card found in no deck, by card type. */
  readonly unseen: Readonly<Record<string, number>>;
}

/** Popularity of every card. Holds no player names. */
export interface CardPopularity {
  readonly builtAt: string;
  readonly decks: number;
  readonly groups: Readonly<Record<PopularityGroup, GroupPopularity>>;
}

const GROUPS: readonly PopularityGroup[] = ['hero', 'minion', 'fallen-wizard', 'balrog', 'hazards'];

/**
 * How many imaginary average players are added to the real ones. They pull a
 * score towards the average of the card's type while there are few decks.
 */
const SMOOTHING_PLAYERS = 2;

/** Reprints of a card share a key: they have the same name and type. */
export function popularityKey(def: CardDefinition): string {
  return `${def.cardType}:${def.name}`;
}

/** How popular a card is in a group. A higher score is more popular. */
export function popularityScore(popularity: CardPopularity, group: PopularityGroup, def: CardDefinition): number {
  const { cards, unseen } = popularity.groups[group];
  return cards[popularityKey(def)] ?? unseen[def.cardType] ?? 0;
}

/** The deck's entries in each group. The sideboard and the sites are not counted. */
function groupedEntries(deck: DeckList): readonly (readonly [PopularityGroup, readonly DeckListEntry[]])[] {
  return [
    [deck.alignment, [...deck.pool, ...deck.deck.characters, ...deck.deck.resources]],
    ['hazards', deck.deck.hazards],
  ];
}

/** Text that two decks share exactly when they hold the same counted cards. */
function contentsOf(deck: DeckList): string {
  return JSON.stringify(groupedEntries(deck).map(([group, entries]) => {
    const copies = new Map<string, number>();
    for (const { card, qty } of entries) if (card) copies.set(card, (copies.get(card) ?? 0) + qty);
    return [group, [...copies].sort(([a], [b]) => a.localeCompare(b))];
  }));
}

/**
 * True if the counted parts of a deck have the expected form. Stored decks are
 * not checked when they are saved, and one bad deck must not spoil the statistics.
 */
function isWellFormed(deck: DeckList): boolean {
  if (!(['hero', 'minion', 'fallen-wizard', 'balrog'] as readonly unknown[]).includes(deck?.alignment)) return false;
  const sections: readonly unknown[] = [deck.pool, deck.deck?.characters, deck.deck?.resources, deck.deck?.hazards];
  return sections.every(section => Array.isArray(section) && section.every((entry: Partial<DeckListEntry> | null) =>
    typeof entry?.qty === 'number' && (entry.card === null || typeof entry.card === 'string')));
}

/** True for a deck that shows what its builder wanted: not sealed, and not just begun. */
function isFreeChoice(deck: DeckList): boolean {
  if (deck.sealed || deck.gameLength === 'sealed') return false;
  const size = (entries: readonly DeckListEntry[]) => entries.reduce((sum, e) => sum + e.qty, 0);
  return size(deck.deck.resources) >= PLAY_DECK_MINIMUMS.sealed.resources
    && size(deck.deck.hazards) >= PLAY_DECK_MINIMUMS.sealed.hazards;
}

/**
 * Compute the popularity of every card. Each player has one vote per group: the
 * share of their different decks that hold the card. The score of a card is the
 * average over the players, smoothed towards the average of its type.
 *
 * @param decksByPlayer - The decks of each human player. Malformed, sealed and
 *   unfinished decks, repeated decks and unmodified catalog decks among them are skipped.
 * @param catalog - The catalog decks.
 */
export function computeCardPopularity(
  decksByPlayer: readonly (readonly DeckList[])[],
  catalog: readonly DeckList[],
  cardPool: Readonly<Record<string, CardDefinition>>,
  now = new Date(),
): CardPopularity {
  const catalogContents = new Set(catalog.filter(isWellFormed).map(contentsOf));
  const votes = Object.fromEntries(GROUPS.map(g => [g, new Map<string, number>()])) as Record<PopularityGroup, Map<string, number>>;
  const players = Object.fromEntries(GROUPS.map(g => [g, 0])) as Record<PopularityGroup, number>;
  let decks = 0;

  for (const all of decksByPlayer) {
    const own = new Map(all.filter(deck => isWellFormed(deck) && isFreeChoice(deck)).map(deck => [contentsOf(deck), deck] as const));
    for (const contents of catalogContents) own.delete(contents);
    decks += own.size;

    const decksWith = new Map<PopularityGroup, { decks: number; readonly cards: Map<string, number> }>();
    for (const deck of own.values()) {
      for (const [group, entries] of groupedEntries(deck)) {
        const tally = decksWith.get(group) ?? { decks: 0, cards: new Map<string, number>() };
        decksWith.set(group, tally);
        tally.decks++;
        const defs = entries.map(e => e.card && cardPool[e.card]).filter(def => !!def);
        for (const key of new Set(defs.map(popularityKey))) tally.cards.set(key, (tally.cards.get(key) ?? 0) + 1);
      }
    }
    for (const [group, tally] of decksWith) {
      players[group]++;
      for (const [key, count] of tally.cards) {
        votes[group].set(key, (votes[group].get(key) ?? 0) + count / tally.decks);
      }
    }
  }

  // The average of a type is over all its cards, also those in no deck.
  const typeOf = new Map(Object.values(cardPool).map(def => [popularityKey(def), def.cardType] as const));
  const groups = Object.fromEntries(GROUPS.map(group => {
    const total = new Map<string, { sum: number; cards: number }>();
    for (const [key, type] of typeOf) {
      const entry = total.get(type) ?? { sum: 0, cards: 0 };
      total.set(type, { sum: entry.sum + (votes[group].get(key) ?? 0), cards: entry.cards + 1 });
    }
    const smoothed = (vote: number, type: string) => {
      const { sum, cards } = total.get(type)!;
      const average = players[group] > 0 ? sum / cards / players[group] : 0;
      return (vote + SMOOTHING_PLAYERS * average) / (players[group] + SMOOTHING_PLAYERS);
    };
    const result: GroupPopularity = {
      players: players[group],
      cards: Object.fromEntries([...votes[group]]
        .map(([key, vote]) => [key, smoothed(vote, typeOf.get(key)!)] as const)
        .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))),
      unseen: Object.fromEntries([...total.keys()].map(type => [type, smoothed(0, type)] as const).filter(([, score]) => score > 0)),
    };
    return [group, result];
  })) as Record<PopularityGroup, GroupPopularity>;

  return { builtAt: now.toISOString(), decks, groups };
}
