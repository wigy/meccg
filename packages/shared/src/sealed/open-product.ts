/**
 * @module sealed/open-product
 *
 * Opens a sealed product. Opening is a pure function of the product and a seed:
 * the server stores only the seed while a pack is closed, and any pool can be
 * regenerated later to investigate a problem.
 */

import { createRng, nextInt, shuffle } from '../rng.js';
import type { CardDefinitionId } from '../types/common.js';
import { FIXED_PACKS } from './fixed-packs.js';
import { getPrintSheet } from './print-sheets.js';
import { PRODUCTS, type ProductId } from './products.js';

/**
 * Returns the contents of a product in reveal order: the fixed pack of a
 * starter, then commons, uncommons and rares.
 *
 * The cards of a slot are different places of the same print sheet, so a card
 * appears at most as often as it was printed on that sheet. In particular a pack
 * never holds the same rare twice unless the rare itself was printed twice.
 *
 * @param id - The product to open.
 * @param seed - The same seed always gives the same cards. Must be a random 32-bit
 *   integer: the first draw is noticeably uneven over small consecutive seeds.
 */
export function openProduct(id: ProductId, seed: number): CardDefinitionId[] {
  const { fixedPacks, slots } = PRODUCTS[id];
  const cards: CardDefinitionId[] = [];
  let rng = createRng(seed);
  if (fixedPacks) {
    let index: number;
    [index, rng] = nextInt(rng, fixedPacks.length);
    cards.push(...FIXED_PACKS[fixedPacks[index]]);
  }
  for (const { count, sheet } of slots) {
    let places: CardDefinitionId[];
    [places, rng] = shuffle(getPrintSheet(sheet), rng);
    cards.push(...places.slice(0, count));
  }
  return cards;
}
