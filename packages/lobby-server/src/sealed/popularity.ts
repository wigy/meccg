/**
 * @module sealed/popularity
 *
 * Keeps `~/.meccg/card-popularity.json`: how often human players put each card in
 * their decks. Always rebuilt in full, from the decks human players have stored
 * and the decks they played in finished games. The file has no player names.
 */

import * as os from 'os';
import * as path from 'path';
import { computeCardPopularity, loadCardPool } from '@meccg/shared';
import type { CardPopularity, DeckList } from '@meccg/shared';
import { readJson, writeJson } from '../json-store.js';
import { loadHumanDecksPlayed } from '../games/scoreboard.js';
import { listCatalogDecks, listPlayerDecks, listPlayers, toDirName } from '../players/store.js';

/** Where the statistics are stored. Read on every call, so that tests can redirect it. */
export function popularityPath(): string {
  return process.env.CARD_POPULARITY_PATH ?? path.join(os.homedir(), '.meccg', 'card-popularity.json');
}

/** The decks of each human account, stored and played. */
function humanDecks(): DeckList[][] {
  const byPlayer = new Map(listPlayers()
    .filter(p => !p.system && !/^ai-/i.test(p.name))
    .map(p => [toDirName(p.name), listPlayerDecks(p.name) as DeckList[]] as const));
  for (const { player, deck } of loadHumanDecksPlayed()) byPlayer.get(toDirName(player))?.push(deck);
  return [...byPlayer.values()];
}

/** Recompute the statistics from all decks and store them. */
export function rebuildCardPopularity(now = new Date()): CardPopularity {
  const popularity = computeCardPopularity(humanDecks(), listCatalogDecks(), loadCardPool(), now);
  writeJson(popularityPath(), popularity);
  return popularity;
}

/** The stored statistics, computed first if there are none yet. */
export function loadCardPopularity(): CardPopularity {
  return readJson<CardPopularity>(popularityPath()) ?? rebuildCardPopularity();
}
