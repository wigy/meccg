/**
 * @module card-rarity
 *
 * Engine data integrity — every card definition carries the print rarity
 * recorded in the authoritative card database (`data/cards.json`). Sealed play
 * builds its booster and starter sheets from these codes, so a missing or
 * wrong one would silently skew what players open.
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { describe, test, expect } from 'vitest';
import { ACTS_AS_SITE_ID_SUFFIX } from '../../../types/effects.js';
import { pool } from '../../test-helpers.js';

/** The parts of a `data/cards.json` set entry this test reads. */
interface DatabaseSet {
  readonly cards: Readonly<Record<string, { readonly id: string; readonly rarity: string }>>;
}

/** Rarity by database id in lower case (`tw-20`). */
function loadDatabaseRarities(): Map<string, string> {
  const file = join(__dirname, '../../../../../../data/cards.json');
  const sets = Object.values(JSON.parse(readFileSync(file, 'utf-8')) as Record<string, DatabaseSet>);
  return new Map(sets.flatMap(set => Object.values(set.cards).map(card => [card.id.toLowerCase(), card.rarity] as const)));
}

describe('card rarities', () => {
  // Cards that act as a site get a derived site definition, which was never printed.
  const isDerived = (id: string) => id.endsWith(ACTS_AS_SITE_ID_SUFFIX);

  test('every printed card has the rarity recorded in the card database', () => {
    const rarities = loadDatabaseRarities();
    const offenders = Object.values(pool)
      .filter(card => !isDerived(card.id))
      .filter(card => {
        // Eight TW creatures use zero-padded ids (tw-020) unlike the database.
        const databaseId = card.id.replace(/-0+(?=\d)/, '-');
        return card.rarity === undefined || card.rarity !== rarities.get(databaseId);
      })
      .map(card => `${card.id} (${card.name}): ${card.rarity}`);
    expect(offenders).toEqual([]);
  });

  test('derived site definitions have no rarity, so they cannot end up in a pack', () => {
    const derived = Object.values(pool).filter(card => isDerived(card.id));
    expect(derived.length).toBeGreaterThan(0);
    expect(derived.filter(card => card.rarity !== undefined)).toEqual([]);
  });
});
