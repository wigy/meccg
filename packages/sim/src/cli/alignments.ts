/**
 * @module cli/alignments
 *
 * Smoke-test self-play for every alignment: one seeded mirror game each of
 * hero, minion, fallen-wizard and balrog, printed as a table. Exits 1 when any
 * game is unfinished or errored.
 *
 * Usage:
 *   npm run alignments -w @meccg/sim -- [--seeds 3] [--agents heuristic,heuristic] [--max-decisions 25000]
 */

import { cliPreamble, numberFlag, resolveAgent, resolvePair } from './common.js';
import { smokeAlignments } from '../alignment-smoke.js';

const USAGE = `Usage: alignments [--seeds N] [--agents a,b] [--max-decisions N]

Plays N seeded mirror games per alignment (hero, minion, fallen-wizard, balrog).
  --seeds          games per alignment (default 3; seeds 1..N)
  --agents         agent pair (default heuristic,heuristic)
  --max-decisions  decision cap per game (default 25000)`;

const args = cliPreamble(USAGE);
const seedCount = numberFlag(args, 'seeds', 3);
const maxDecisions = numberFlag(args, 'max-decisions', 25000);
const [a, b] = resolvePair(args, 'agents', ['heuristic', 'heuristic']);
const seeds = Array.from({ length: seedCount }, (_, i) => i + 1);

const rows = smokeAlignments({ agents: [resolveAgent(a), resolveAgent(b)], seeds, maxDecisions });

console.log('alignment      deck                  seed  decisions  status');
for (const row of rows) {
  const status = row.finished ? 'ok' : `FAIL${row.error ? `: ${row.error.split('\n')[0]}` : ' (not finished)'}`;
  console.log(`${row.alignment.padEnd(14)} ${row.deckId.padEnd(21)} ${String(row.seed).padStart(4)}  ${String(row.decisions ?? '-').padStart(9)}  ${status}`);
}
const failed = rows.filter(row => !row.finished).length;
console.log(`\n${rows.length - failed}/${rows.length} finished`);
process.exit(failed > 0 ? 1 : 0);
