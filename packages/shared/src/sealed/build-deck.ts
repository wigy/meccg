/**
 * @module sealed/build-deck
 *
 * Builds a sealed deck from opened cards: as many characters as possible and
 * otherwise the smallest legal deck, always taking the most popular card next.
 * Popularity says nothing about combinations, so a card may be picked although
 * the card it needs is not in the deck.
 */

import { PLAY_DECK_MINIMUMS } from '../constants.js';
import { isSynthesizedActsAsSiteId } from '../data/index.js';
import {
  MAX_AGENT_MIND, copyLimit, creatureEquivalent, defHasPlayFlag, isLegalHazard, isUsableInSection, specificAvatarName,
} from '../deck-validation.js';
import { MAX_STARTING_ITEMS } from '../rules/definitions/item-draft.js';
import { isAvatarCharacter, isCharacterCard, isItemCard } from '../types/cards.js';
import type { CardDefinition, DeckList, DeckListEntry } from '../types/cards.js';
import type { CardDefinitionId } from '../types/common.js';
import { popularityScore } from './popularity.js';
import type { CardPopularity } from './popularity.js';

/** The card lists of a deck. */
export type SealedDeckCards = Pick<DeckList, 'pool' | 'deck' | 'sites' | 'sideboard'>;

/** Most characters in the starting pool, and most besides avatars in the play deck. */
const MAX_CHARACTERS = 10;
/** Limits of a starting company. */
const STARTING_COMPANY = { characters: 5, mind: 20 } as const;

/** True for a card whose rules are known to work. */
const isCertified = (def: CardDefinition): boolean => 'certified' in def && def.certified !== undefined;

const isAgent = (def: CardDefinition): boolean => 'keywords' in def && (def.keywords?.includes('agent') ?? false);

/** True for a character that can be in the starting company. Agents cannot without a card that allows it. */
function canStart(def: CardDefinition): boolean {
  return isCharacterCard(def) && def.mind !== null && !isAgent(def) && !defHasPlayFlag(def, 'not-starting-character');
}

/** True for an item that can be in the starting company. */
function canStartAsItem(def: CardDefinition, alignment: 'hero' | 'minion'): boolean {
  return isItemCard(def) && def.cardType === `${alignment}-resource-item` && def.subtype === 'minor' && !def.unique
    && !def.keywords?.includes('hoard') && !defHasPlayFlag(def, 'no-starting-company');
}

/**
 * The largest company that fits the limits; among companies of that size, the
 * most popular. `candidates` has one element per copy.
 */
function pickStartingCompany(
  candidates: readonly CardDefinition[], score: (def: CardDefinition) => number,
): readonly CardDefinition[] {
  interface Company { readonly members: readonly CardDefinition[]; readonly score: number }
  // best[n][m]: the most popular company of n characters with m mind in total.
  const best: (Company | undefined)[][] = Array.from({ length: STARTING_COMPANY.characters + 1 }, () => []);
  best[0][0] = { members: [], score: 0 };
  for (const def of candidates) {
    const mind = isCharacterCard(def) ? def.mind ?? 0 : 0;
    for (let n = STARTING_COMPANY.characters; n > 0; n--) {
      for (let m = STARTING_COMPANY.mind; m >= mind; m--) {
        const smaller = best[n - 1][m - mind];
        if (!smaller) continue;
        const total = smaller.score + score(def);
        if (total > (best[n][m]?.score ?? -1)) best[n][m] = { members: [...smaller.members, def], score: total };
      }
    }
  }
  for (const companies of [...best].reverse()) {
    const found = companies.filter(c => c !== undefined);
    if (found.length > 0) return found.reduce((a, b) => b.score > a.score ? b : a).members;
  }
  return [];
}

/**
 * Build a legal sealed deck. The same input always gives the same deck.
 *
 * Only certified cards are used, except where too few were opened to reach a
 * minimum. The characters picked for the starting company are marked as
 * favourites, which is how a deck tells the AI whom to start with.
 *
 * @param opened - Every opened card, one element per copy.
 */
export function buildSealedDeck(
  opened: readonly CardDefinitionId[],
  alignment: 'hero' | 'minion',
  popularity: CardPopularity,
  cardPool: Readonly<Record<string, CardDefinition>>,
): SealedDeckCards {
  const left = new Map<CardDefinitionId, number>();
  for (const id of opened) {
    if (cardPool[id]) left.set(id, Math.min((left.get(id) ?? 0) + 1, copyLimit(cardPool[id])));
  }

  const isHazard = (def: CardDefinition): boolean => isLegalHazard(def, alignment);
  const score = (def: CardDefinition): number => popularityScore(popularity, isHazard(def) ? 'hazards' : alignment, def);
  // Decides between cards that few players of this alignment have used.
  const scoreAnywhere = (def: CardDefinition): number =>
    (['hero', 'minion', 'fallen-wizard', 'balrog', 'hazards'] as const)
      .reduce((sum, group) => sum + popularityScore(popularity, group, def), 0);
  const ranked = [...left.keys()].map(id => cardPool[id]).sort((a, b) =>
    Number(isCertified(b)) - Number(isCertified(a))
    || score(b) - score(a)
    || scoreAnywhere(b) - scoreAnywhere(a)
    || a.id.localeCompare(b.id));

  const avatars = new Set<string>();
  let agentMind = 0;
  /** Move one copy to a section. Returns false if none is left or the deck may not hold the card. */
  const take = (def: CardDefinition, section: DeckListEntry[], favourite = false): boolean => {
    const copies = left.get(def.id) ?? 0;
    const wizard = specificAvatarName(def);
    const mind = isCharacterCard(def) && isAgent(def) ? def.mind ?? 0 : 0;
    if (copies === 0 || (wizard !== undefined && !avatars.has(wizard)) || agentMind + mind > MAX_AGENT_MIND) return false;
    left.set(def.id, copies - 1);
    agentMind += mind;
    const index = section.findIndex(e => e.card === def.id);
    if (index < 0) section.push({ name: def.name, card: def.id, qty: 1, ...(favourite ? { favourite } : {}) });
    else section[index] = { ...section[index], qty: section[index].qty + 1 };
    return true;
  };
  /** Take copies in the given order until `isFull`. Returns the number taken. */
  const fill = (section: DeckListEntry[], defs: readonly CardDefinition[], isFull: (taken: number, def: CardDefinition) => boolean): number => {
    let taken = 0;
    for (const def of defs) {
      while (!isFull(taken, def) && take(def, section)) taken++;
    }
    return taken;
  };
  const certified = ranked.filter(isCertified);

  const characters: DeckListEntry[] = [];
  const own = certified.filter(def => def.cardType === `${alignment}-character` && !isHazard(def));
  for (const def of own.filter(isAvatarCharacter)) avatars.add(def.name);
  fill(characters, own.filter(isAvatarCharacter), () => false);

  const pool: DeckListEntry[] = [];
  const starters = own.filter(canStart);
  const company = pickStartingCompany(starters.flatMap(def => Array<CardDefinition>(left.get(def.id) ?? 0).fill(def)), score);
  for (const def of company) take(def, pool, true);
  fill(pool, starters, taken => company.length + taken >= MAX_CHARACTERS);
  fill(characters, own.filter(def => !isAvatarCharacter(def)), taken => taken >= MAX_CHARACTERS);
  fill(pool, certified.filter(def => canStartAsItem(def, alignment)), taken => taken >= MAX_STARTING_ITEMS);

  const minimums = PLAY_DECK_MINIMUMS.sealed;
  const hazards: DeckListEntry[] = [];
  const allHazards = ranked.filter(isHazard);
  let creatures = 0;
  let hazardCount = 0;
  for (const def of allHazards.filter(d => creatureEquivalent(d, alignment) > 0)) {
    while (creatures < minimums.creatures && hazardCount < minimums.hazards && take(def, hazards)) {
      creatures += creatureEquivalent(def, alignment);
      hazardCount++;
    }
  }
  fill(hazards, allHazards, taken => hazardCount + taken >= minimums.hazards);

  const resources: DeckListEntry[] = [];
  fill(resources, ranked.filter(def => isUsableInSection(def, 'resources', alignment)), taken => taken >= minimums.resources);

  const sideboard: DeckListEntry[] = [];
  fill(sideboard, certified.filter(def => isUsableInSection(def, 'pool', alignment) || isHazard(def)), () => false);

  const sites = Object.values(cardPool)
    .filter(def => isUsableInSection(def, 'sites', alignment) && isCertified(def) && !isSynthesizedActsAsSiteId(def.id))
    .map(def => ({ name: def.name, card: def.id, qty: 'unique' in def && def.unique ? 1 : 4 }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return { pool, deck: { characters, hazards, resources }, sites, sideboard };
}
