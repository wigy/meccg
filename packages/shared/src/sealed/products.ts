/**
 * @module sealed/products
 *
 * The sealed products a player can open and the modes that bundle them.
 * Both are plain tables: a new mode is a new entry and needs no code.
 *
 * Pack contents follow the card lists at https://metw.net; see
 * `specs/2026-12-14-sealed-deck-mode.md` for the sources.
 */

import type { FixedPackId } from './fixed-packs.js';
import type { SheetId } from './print-sheets.js';

/** Identifies a sealed product. */
export type ProductId =
  | 'tw-starter' | 'tw-booster' | 'td-booster' | 'dm-booster' | 'as-booster'
  | 'le-starter' | 'le-booster';

/** A number of cards drawn from one print sheet. */
export interface ProductSlot {
  readonly count: number;
  readonly sheet: SheetId;
}

/** What is inside a sealed product. */
export interface ProductDefinition {
  readonly name: string;
  /** Starter decks contain one of these packs, each equally likely. */
  readonly fixedPacks?: readonly FixedPackId[];
  /** Random cards, in the order they are revealed: the rares come last. */
  readonly slots: readonly ProductSlot[];
}

export const PRODUCTS: Readonly<Record<ProductId, ProductDefinition>> = {
  'tw-starter': {
    name: 'The Wizards Starter Deck',
    fixedPacks: ['tw-fixed-1', 'tw-fixed-2', 'tw-fixed-3', 'tw-fixed-4', 'tw-fixed-5'],
    slots: [
      { count: 40, sheet: 'tw-starter-common' },
      { count: 9, sheet: 'tw-uncommon' },
      { count: 3, sheet: 'tw-rare' },
    ],
  },
  'tw-booster': {
    name: 'The Wizards Booster',
    slots: [
      { count: 11, sheet: 'tw-booster-common' },
      { count: 3, sheet: 'tw-uncommon' },
      { count: 1, sheet: 'tw-rare' },
    ],
  },
  'td-booster': {
    name: 'The Dragons Booster',
    slots: [
      { count: 10, sheet: 'td-common' },
      { count: 4, sheet: 'td-uncommon' },
      { count: 1, sheet: 'td-rare' },
    ],
  },
  'dm-booster': {
    name: 'Dark Minions Booster',
    slots: [
      { count: 10, sheet: 'dm-common' },
      { count: 4, sheet: 'dm-uncommon' },
      { count: 1, sheet: 'dm-rare' },
    ],
  },
  'as-booster': {
    name: 'Against the Shadow Booster',
    slots: [
      { count: 6, sheet: 'as-common' },
      { count: 4, sheet: 'as-uncommon' },
      { count: 2, sheet: 'as-rare' },
    ],
  },
  'le-starter': {
    name: 'The Lidless Eye Starter Deck',
    fixedPacks: ['le-fixed-1', 'le-fixed-2', 'le-fixed-3', 'le-fixed-4', 'le-fixed-5'],
    slots: [
      { count: 37, sheet: 'le-starter-common' },
      { count: 12, sheet: 'le-uncommon' },
      { count: 3, sheet: 'le-rare' },
    ],
  },
  'le-booster': {
    name: 'The Lidless Eye Booster',
    slots: [
      { count: 10, sheet: 'le-booster-common' },
      { count: 4, sheet: 'le-uncommon' },
      { count: 1, sheet: 'le-rare' },
    ],
  },
};

/** Identifies a sealed mode. */
export type SealedModeId = 'tw-4tw' | 'le-4le' | 'tw-mixed' | 'le-mixed';

/** A way to play sealed: which side is played and which products are opened. */
export interface SealedModeDefinition {
  readonly name: string;
  readonly alignment: 'hero' | 'minion';
  /** Products in opening order, the starter first. */
  readonly products: readonly ProductId[];
}

export const SEALED_MODES: Readonly<Record<SealedModeId, SealedModeDefinition>> = {
  'tw-4tw': {
    name: 'The Wizards',
    alignment: 'hero',
    products: ['tw-starter', 'tw-booster', 'tw-booster', 'tw-booster', 'tw-booster'],
  },
  'le-4le': {
    name: 'The Lidless Eye',
    alignment: 'minion',
    products: ['le-starter', 'le-booster', 'le-booster', 'le-booster', 'le-booster'],
  },
  'tw-mixed': {
    name: 'The Wizards Mixed',
    alignment: 'hero',
    products: ['tw-starter', 'tw-booster', 'td-booster', 'dm-booster', 'as-booster'],
  },
  'le-mixed': {
    name: 'The Lidless Eye Mixed',
    alignment: 'minion',
    products: ['le-starter', 'le-booster', 'le-booster', 'dm-booster', 'as-booster'],
  },
};
