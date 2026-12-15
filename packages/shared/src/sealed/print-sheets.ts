/**
 * @module sealed/print-sheets
 *
 * Print sheets reconstructed from the cards' rarity codes.
 *
 * Cards were printed on sheets of 121, and a code such as `C2` says that the
 * card takes two of those places. Listing every card as often as it was printed
 * therefore rebuilds the sheet, and drawing places from it reproduces the odds
 * of a real pack. Sheets are derived from the card pool on first use instead of
 * being stored, so they cannot disagree with the card data.
 */

import { loadCardPool } from '../data/index.js';
import type { CardDefinitionId, CardRarity } from '../types/common.js';

/** A sheet that product slots draw from. */
export type SheetId =
  | 'tw-rare' | 'tw-uncommon' | 'tw-starter-common' | 'tw-booster-common'
  | 'td-rare' | 'td-uncommon' | 'td-common'
  | 'dm-rare' | 'dm-uncommon' | 'dm-common'
  | 'as-rare' | 'as-uncommon' | 'as-common'
  | 'le-rare' | 'le-uncommon' | 'le-starter-common' | 'le-booster-common';

/** Which cards are on a sheet, and how many places each rarity code takes. */
interface SheetDefinition {
  /** Card id prefix of the set, e.g. `tw`. */
  readonly set: string;
  readonly copies: Readonly<Partial<Record<CardRarity, number>>>;
}

/** Rare, uncommon and common sheets of the booster-only expansions. */
const NUMBERED_RARE = { R1: 1, R2: 2, R3: 3 } as const;
const NUMBERED_UNCOMMON = { U1: 1, U2: 2, U3: 3 } as const;
const NUMBERED_COMMON = { C1: 1, C2: 2, C3: 3 } as const;

const SHEET_DEFINITIONS: Readonly<Record<SheetId, SheetDefinition>> = {
  'tw-rare': { set: 'tw', copies: { R: 1 } },
  'tw-uncommon': { set: 'tw', copies: { U: 1 } },
  // The general common sheet. Starters never held cards of the booster-only one.
  'tw-starter-common': { set: 'tw', copies: { CA: 1, CA2: 2 } },
  // The general and the booster-only sheet together. No source tells in which
  // proportion boosters mixed them, so every place is equally likely.
  'tw-booster-common': { set: 'tw', copies: { CA: 1, CA2: 2, CB: 1, CB2: 2 } },
  'td-rare': { set: 'td', copies: NUMBERED_RARE },
  'td-uncommon': { set: 'td', copies: NUMBERED_UNCOMMON },
  'td-common': { set: 'td', copies: NUMBERED_COMMON },
  'dm-rare': { set: 'dm', copies: NUMBERED_RARE },
  'dm-uncommon': { set: 'dm', copies: NUMBERED_UNCOMMON },
  'dm-common': { set: 'dm', copies: NUMBERED_COMMON },
  'as-rare': { set: 'as', copies: NUMBERED_RARE },
  'as-uncommon': { set: 'as', copies: NUMBERED_UNCOMMON },
  'as-common': { set: 'as', copies: NUMBERED_COMMON },
  'le-rare': { set: 'le', copies: { R: 1 } },
  'le-uncommon': { set: 'le', copies: { U: 1, 'U+F1': 1 } },
  'le-starter-common': { set: 'le', copies: { 'CB+CS1': 1, 'CB+CS2': 2 } },
  'le-booster-common': { set: 'le', copies: { CB: 1, 'CB+CS1': 1, 'CB+CS2': 1, 'CB+F5': 1 } },
};

/** Every sheet id, in definition order. */
export const SHEET_IDS = Object.keys(SHEET_DEFINITIONS) as SheetId[];

/** Sheets already derived from the card pool. */
const sheetCache = new Map<SheetId, readonly CardDefinitionId[]>();

/**
 * All places of a print sheet, each holding a card id. A card printed more than
 * once on the sheet is listed that many times.
 */
export function getPrintSheet(id: SheetId): readonly CardDefinitionId[] {
  const cached = sheetCache.get(id);
  if (cached) return cached;
  const { set, copies } = SHEET_DEFINITIONS[id];
  const sheet = Object.values(loadCardPool())
    .filter(card => card.id.startsWith(`${set}-`))
    .flatMap(card => {
      const count = card.rarity === undefined ? 0 : copies[card.rarity] ?? 0;
      return Array.from({ length: count }, () => card.id);
    });
  sheetCache.set(id, sheet);
  return sheet;
}
