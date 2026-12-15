/**
 * @module sealed/sites
 *
 * The sites of a sealed deck. They are not picked: every deck has all sites of
 * the side its starter is for, whatever was opened.
 */

import { isSynthesizedActsAsSiteId } from '../data/index.js';
import { isUsableInSection } from '../deck-validation.js';
import type { CardDefinition, DeckListEntry } from '../types/cards.js';
import type { SealedModeDefinition } from './products.js';

/** All hero or all minion sites, by name: one copy of each unique site and four of each haven. */
export function sealedSites(
  alignment: SealedModeDefinition['alignment'], cardPool: Readonly<Record<string, CardDefinition>>,
): DeckListEntry[] {
  return Object.values(cardPool)
    .filter(def => isUsableInSection(def, 'sites', alignment) && !isSynthesizedActsAsSiteId(def.id))
    .map(def => ({ name: def.name, card: def.id, qty: 'unique' in def && def.unique ? 1 : 4 }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
