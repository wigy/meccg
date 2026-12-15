/**
 * @module deck-utils
 *
 * Deck helpers shared by the deck browser, the deck editor and the Sealed page.
 * Kept apart from the editor because the Sealed page is part of the lobby
 * bundle, which loads without the editor.
 */

import { isSynthesizedActsAsSiteId } from '@meccg/shared';
import { cardPool, type DeckListEntry, type FullDeck } from './app-state.js';

/**
 * Download the deck as `<deck-name>.meccg-json`: a pure JSON copy of the
 * deck data, re-importable from the decks screen's import button.
 */
export function downloadDeck(deck: FullDeck): void {
  const blob = new Blob([JSON.stringify(deck, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${deck.name.replace(/[\\/:*?"<>|]/g, '-')}.meccg-json`;
  a.click();
  URL.revokeObjectURL(url);
}

/** Map a deck alignment to the card-alignment tag carried by its site cards. */
export const SITE_CARD_ALIGNMENTS: Record<string, string> = {
  hero: 'wizard',
  minion: 'ringwraith',
  'fallen-wizard': 'fallen-wizard',
  balrog: 'balrog',
};

/**
 * Build the initial sites section for a new deck: one copy of each unique
 * site of the alignment and four copies of each non-unique one (the havens).
 */
export function initialSites(alignment: string): DeckListEntry[] {
  const cardAlignment = SITE_CARD_ALIGNMENTS[alignment];
  const entries: DeckListEntry[] = [];
  for (const [cardId, def] of Object.entries(cardPool)) {
    // Skip synthesized `acts-as-site` companion definitions (e.g. Wondrous
    // Maps' `td-171-site`) — they share a real site's cardType/alignment so
    // engine site-lookups treat them like one, but they are not obtainable
    // cards and must never be auto-added to a new deck's Sites section.
    if (isSynthesizedActsAsSiteId(cardId)) continue;
    const d = def as unknown as { cardType: string; alignment?: string; unique?: boolean; name: string };
    if (!d.cardType.endsWith('-site') || d.alignment !== cardAlignment) continue;
    entries.push({ name: d.name, card: cardId, qty: d.unique ? 1 : 4 });
  }
  return entries.sort((a, b) => a.name.localeCompare(b.name));
}
