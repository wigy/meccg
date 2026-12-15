/**
 * @module sealed-view
 *
 * What the Sealed page shows, worked out from the session: how the cards of a
 * product are grouped, what a pool contains, and how long it lasts. Free of DOM
 * access so that it can be tested directly.
 */

import { FIXED_PACKS, PRODUCTS, SEALED_MODES } from '@meccg/shared';
import type { CardDefinition, CardDefinitionId, ProductId, SealedModeId } from '@meccg/shared';

/** How a card came to be in a product; drives its heading and colour. */
export type CardTier = 'fixed' | 'common' | 'uncommon' | 'rare';

/** Consecutive cards of a product that came from the same print sheet. */
export interface CardGroup {
  readonly tier: CardTier;
  readonly cards: readonly CardDefinitionId[];
}

/** Heading of each group, in the plural. */
export const TIER_LABELS: Readonly<Record<CardTier, string>> = {
  fixed: 'Fixed pack', common: 'Commons', uncommon: 'Uncommons', rare: 'Rares',
};

/** The parts of a product in reveal order, each with its number of cards. */
function productParts(id: ProductId): { tier: CardTier; count: number }[] {
  const { fixedPacks, slots } = PRODUCTS[id];
  return [
    ...(fixedPacks ? [{ tier: 'fixed' as const, count: FIXED_PACKS[fixedPacks[0]].length }] : []),
    ...slots.map(({ sheet, count }): { tier: CardTier; count: number } => ({
      tier: sheet.endsWith('-rare') ? 'rare' : sheet.endsWith('-uncommon') ? 'uncommon' : 'common',
      count,
    })),
  ];
}

/** Number of cards in a product. */
export function productSize(id: ProductId): number {
  return productParts(id).reduce((sum, part) => sum + part.count, 0);
}

/** Split the contents of an opened product, given in reveal order, by tier. */
export function groupCards(id: ProductId, cards: readonly CardDefinitionId[]): CardGroup[] {
  let start = 0;
  return productParts(id).map(({ tier, count }) => {
    const group = { tier, cards: cards.slice(start, start + count) };
    start += count;
    return group;
  });
}

/** Number of opened cards by how the mode's side can use them. */
export interface PoolSummary {
  readonly characters: number;
  readonly resources: number;
  readonly hazards: number;
  readonly sites: number;
  readonly regions: number;
  /** Cards of the other side. Its items can still be played. */
  readonly otherSide: number;
}

/** Count the opened cards for the summary line. */
export function summarizePool(
  cards: readonly CardDefinitionId[],
  modeId: SealedModeId,
  cardPool: Readonly<Record<string, CardDefinition>>,
): PoolSummary {
  const { alignment } = SEALED_MODES[modeId];
  const summary = { characters: 0, resources: 0, hazards: 0, sites: 0, regions: 0, otherSide: 0 };
  for (const card of cards) {
    const { cardType } = cardPool[card];
    if (cardType === `${alignment}-character`) summary.characters++;
    else if (cardType.startsWith(`${alignment}-resource-`)) summary.resources++;
    else if (cardType.startsWith('hazard-')) summary.hazards++;
    else if (cardType === `${alignment}-site`) summary.sites++;
    else if (cardType === 'region') summary.regions++;
    else summary.otherSide++;
  }
  return summary;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Time until `expiresAt` in its two largest units, e.g. "6 days 4 h". */
export function formatTimeLeft(expiresAt: string, now: Date): string {
  const left = Math.max(0, Date.parse(expiresAt) - now.getTime());
  const days = Math.floor(left / DAY);
  const hours = Math.floor((left % DAY) / HOUR);
  const minutes = Math.floor((left % HOUR) / MINUTE);
  if (days > 0) return `${days} ${days === 1 ? 'day' : 'days'} ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes} min`;
  return minutes > 0 ? `${minutes} min` : 'less than a minute';
}

/**
 * When each card of a reveal turns over, in milliseconds from the start. The
 * whole reveal takes a few seconds however many cards there are, and every rare
 * gets a pause of its own.
 */
export function revealTimes(groups: readonly CardGroup[]): number[] {
  const total = groups.reduce((sum, group) => sum + group.cards.length, 0);
  const step = Math.min(140, 2600 / Math.max(1, total));
  let time = 400;
  return groups.flatMap(({ tier, cards }) => cards.map(() => {
    time += tier === 'rare' ? 600 : step;
    return time;
  }));
}
