/**
 * @module sealed-deck
 *
 * Building a sealed deck from the opened cards: how many copies of a card were
 * opened, are in the deck, and can still be added to a section. Sites are free,
 * so they are not counted.
 *
 * Every opened card that is not in the deck may go in the sideboard. A copy
 * there is therefore not really used: adding the card to another section takes
 * it from the sideboard when no other copy is left.
 */

import { SEALED_MODES, type CardDefinition, type SealedSessionView } from '@meccg/shared';
import { cardPool, type DeckListEntry, type FullDeck } from './app-state.js';
import { initialSites } from './deck-utils.js';

/** The sections of a sealed deck. */
export type SealedSectionId = 'pool' | 'characters' | 'resources' | 'hazards' | 'sideboard' | 'sites';

/** Number of opened copies of each card. */
export function openedCopies(session: SealedSessionView): ReadonlyMap<string, number> {
  const copies = new Map<string, number>();
  for (const card of session.products.flatMap(p => p.cards ?? [])) {
    copies.set(card, (copies.get(card) ?? 0) + 1);
  }
  return copies;
}

/** An empty deck for the session's mode, with every site it may use. */
export function newSealedDeck({ modeId, createdAt }: SealedSessionView): FullDeck {
  const { name, alignment } = SEALED_MODES[modeId];
  return {
    id: 'sealed', name: `Sealed — ${name}`, alignment, gameLength: 'sealed', sealed: { modeId, createdAt },
    pool: [], deck: { characters: [], hazards: [], resources: [] }, sites: initialSites(alignment), sideboard: [],
  };
}

/** True for an opened card other than a site or region, which are not picked from the pool. */
export function isInPool(def: CardDefinition, opened: ReadonlyMap<string, number>): boolean {
  return opened.has(def.id) && def.cardType !== 'region' && !def.cardType.endsWith('-site');
}

const sectionOf = (deck: FullDeck, id: SealedSectionId): DeckListEntry[] =>
  id === 'pool' || id === 'sideboard' || id === 'sites' ? deck[id] : deck.deck[id];

const copiesIn = (entries: readonly DeckListEntry[], card: string): number =>
  entries.reduce((sum, e) => e.card === card ? sum + e.qty : sum, 0);

/** Copies of a card in the deck, the sideboard included and the sites not. */
export function usedCopies(deck: FullDeck, card: string): number {
  return (['pool', 'characters', 'resources', 'hazards', 'sideboard'] as const)
    .reduce((sum, id) => sum + copiesIn(sectionOf(deck, id), card), 0);
}

/** Copies of a card that can still be added to a section. */
export function availableCopies(
  deck: FullDeck, opened: ReadonlyMap<string, number>, card: string, section: SealedSectionId,
): number {
  if (section === 'sites') return Infinity;
  const free = Math.max(0, (opened.get(card) ?? 0) - usedCopies(deck, card));
  return section === 'sideboard' ? free : free + copiesIn(deck.sideboard, card);
}

/** Add a copy of a card to a section, from the sideboard if need be. Does nothing when none is left. */
export function takeCopy(
  deck: FullDeck, opened: ReadonlyMap<string, number>, card: string, section: SealedSectionId,
): void {
  if (availableCopies(deck, opened, card, section) === 0) return;
  if (section !== 'sites' && (opened.get(card) ?? 0) <= usedCopies(deck, card)) {
    const index = deck.sideboard.findIndex(e => e.card === card);
    if (--deck.sideboard[index].qty === 0) deck.sideboard.splice(index, 1);
  }
  const entries = sectionOf(deck, section);
  const entry = entries.find(e => e.card === card);
  if (entry) entry.qty++;
  else entries.push({ name: cardPool[card].name, card, qty: 1 });
}
