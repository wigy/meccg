/**
 * @module cli/target-noise
 *
 * How noisy are a search's training targets? Plays Heuristics 1 self-play
 * games over the deck rotation. At a `--sample` fraction of the decisions a
 * search could handle, it runs each spec twice from independent random
 * streams and compares the two root statistics (see `target-noise`). Specs
 * are separated by `;`. The
 * report, per spec, gives:
 *
 * - the flat share, where every candidate has the same mean;
 * - best agreement: the retest rates the first search's best as its own best;
 * - pair agreement over pairs both runs tell apart, which is the ceiling for
 *   the apprentice's holdout "pair order";
 * - the share of told-apart pairs the retest ties;
 * - wall-clock per search.
 *
 * Usage:
 *   npm run target-noise -w @meccg/sim -- --specs 'mc:rollouts=16/candidates=8/turns=1;…'
 *     [--games 10] [--seed 1] [--sample 0.1] [--deck-pool train]
 *     [--max-positions 40] [--jobs N]
 */

import { loadCardPool } from '@meccg/shared';
import { playGame } from '../runner.js';
import type { Agent, AgentContext, AgentDecision } from '../types.js';
import { createHeuristicAgent } from '../agents/heuristic-agent.js';
import { isDeterminizableView } from '../search/determinize.js';
import { forwardActions } from '../ai/regress.js';
import { loadDeck, listApprovedDecks } from '../decks.js';
import type { LoadedDeck } from '../decks.js';
import { rotationPairs, deckPairForSeed } from '../deck-rotation.js';
import { createRandomStream } from '../random-stream.js';
import { parseCliArgs, numberFlag, stringFlag, resolveAgent } from './common.js';
import { sliceGames, runChildren } from './jobs.js';
import { compareRetest, emptyTotals, addRetest, mergeTotals } from '../target-noise.js';
import type { RetestTotals } from '../target-noise.js';

const args = parseCliArgs(process.argv.slice(2));
const specs = (stringFlag(args, 'specs') ?? 'mc:rollouts=16/candidates=8/turns=1')
  .split(';').map(spec => spec.trim()).filter(spec => spec.length > 0);
const games = numberFlag(args, 'games', 10);
const baseSeed = numberFlag(args, 'seed', 1);
const sample = numberFlag(args, 'sample', 0.1);
const maxPositions = numberFlag(args, 'max-positions', 40);
const jobs = numberFlag(args, 'jobs', 1);
const firstGame = numberFlag(args, 'first-game', 0);
const poolFlag = stringFlag(args, 'deck-pool') ?? 'train';
const pool = poolFlag === 'train' || poolFlag === 'held-out'
  ? poolFlag
  : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
const deckPairs = rotationPairs(pool, listApprovedDecks().map(d => d.id));

/** Child / serial mode: measure, then print one JSON line of totals. */
function runSerial(): void {
  const cardPool = loadCardPool();
  const totals = specs.map(() => emptyTotals());
  const deckCache = new Map<string, LoadedDeck>();
  const deck = (id: string): LoadedDeck => {
    let loaded = deckCache.get(id);
    if (!loaded) {
      loaded = loadDeck(id);
      deckCache.set(id, loaded);
    }
    return loaded;
  };

  for (let g = 0; g < games; g++) {
    const seed = baseSeed + firstGame + g;
    const pair = deckPairForSeed(deckPairs, baseSeed, seed);
    const coin = createRandomStream(seed ^ 0x2545f491);
    let positions = 0;

    /** Heuristics 1 plays; sampled positions are searched by every spec. */
    const seatAgent = (seat: number): Agent => {
      const inner = createHeuristicAgent();
      return {
        name: `noise:${seat}`,
        startGame(): void { inner.startGame?.(); },
        chooseAction(context: AgentContext): AgentDecision {
          if (positions < maxPositions
            && isDeterminizableView(context.view)
            && forwardActions(context.legalActions).length >= 2
            && coin() < sample) {
            positions++;
            specs.forEach((spec, s) => {
              const runs = [0, 1].map(run => {
                const searcher = resolveAgent(spec);
                const random = createRandomStream((seed * 7919 + positions * 31 + run) ^ 0x68e31da4);
                const started = Date.now();
                const decision = searcher.chooseAction({ ...context, random });
                return { stats: decision.search, ms: Date.now() - started };
              });
              if (runs[0].stats && runs[1].stats) {
                addRetest(totals[s], compareRetest(runs[0].stats, runs[1].stats), runs[0].ms + runs[1].ms);
              }
            });
          }
          return inner.chooseAction(context);
        },
      };
    };

    playGame({
      agents: [seatAgent(0), seatAgent(1)],
      decks: [deck(pair[0]), deck(pair[1])],
      seed,
      maxDecisions: 25000,
      cardPool,
    });
    console.error(`  game ${firstGame + g + 1} (seed ${seed}): ${positions} positions`);
  }
  console.log(`TOTALS ${JSON.stringify(totals)}`);
  report(totals);
}

function pct(n: number, d: number): string {
  return d === 0 ? '—' : `${(100 * n / d).toFixed(1)}%`;
}

function report(totals: readonly RetestTotals[]): void {
  console.log('| spec | positions | flat | best agrees | pair agrees | retest ties | s/search |');
  console.log('|---|---|---|---|---|---|---|');
  specs.forEach((spec, s) => {
    const t = totals[s];
    console.log(`| \`${spec}\` | ${t.positions} | ${pct(t.flat, t.positions)} | ${pct(t.bestAgree, t.bestChecked)} `
      + `| ${pct(t.pairsAgree, t.pairs)} | ${pct(t.pairsTiedInRetest, t.pairs + t.pairsTiedInRetest)} `
      + `| ${t.positions === 0 ? '—' : (t.ms / 2 / t.positions / 1000).toFixed(2)} |`);
  });
}

async function runParent(): Promise<void> {
  const slices = sliceGames(games, jobs);
  const specArgs = ['--specs', specs.join(';')];
  const outputs = await runChildren(process.argv[1], slices.map(slice => [
    ...specArgs,
    '--games', String(slice.games),
    '--first-game', String(slice.firstGame),
    '--seed', String(baseSeed),
    '--sample', String(sample),
    '--max-positions', String(maxPositions),
    '--deck-pool', poolFlag,
    '--jobs', '1',
  ]));
  const totals = specs.map(() => emptyTotals());
  for (const output of outputs) {
    const line = output.split('\n').find(l => l.startsWith('TOTALS '));
    if (!line) continue;
    (JSON.parse(line.slice('TOTALS '.length)) as RetestTotals[]).forEach((t, s) => mergeTotals(totals[s], t));
  }
  report(totals);
}

if (require.main === module) {
  if (jobs > 1) {
    runParent().catch(err => {
      console.error(err instanceof Error ? err.stack ?? err.message : String(err));
      process.exitCode = 1;
    });
  } else {
    runSerial();
    process.exit(0);
  }
}
