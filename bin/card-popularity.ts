#!/usr/bin/env -S npx tsx
/**
 * @module bin/card-popularity
 *
 * Rebuild the statistics of how often human players put each card in their
 * decks (`~/.meccg/card-popularity.json`), and print the most popular cards. The
 * lobby server does the same every Friday, before it builds the AI's sealed deck.
 *
 * Usage:
 *   bin/card-popularity.ts [n]   Rebuild, then list the top n cards of each group (default 10)
 */

import { popularityPath, rebuildCardPopularity } from '../packages/lobby-server/src/sealed/popularity.js';

const top = Number(process.argv[2] ?? 10);
if (!Number.isInteger(top) || top < 0) {
  console.error('Usage: bin/card-popularity.ts [n]');
  process.exit(1);
}

const popularity = rebuildCardPopularity();
console.log(`${popularity.decks} decks, written to ${popularityPath()}`);
for (const [group, { players, cards }] of Object.entries(popularity.groups)) {
  console.log(`\n${group} (${players} players)`);
  for (const [key, score] of Object.entries(cards).slice(0, top)) console.log(`  ${score.toFixed(3)}  ${key}`);
}
