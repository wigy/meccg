/**
 * @module cli/gate
 *
 * Regression gate: the challenger agent plays a paired-seed, side-swapped
 * match against the champion, and the gate passes only when the 95% lower
 * confidence bound of the challenger's Elo difference stays at or above
 * `--min-elo` (default −75) and every game completes. The process exits
 * non-zero on failure so CI can block a weaker agent from promotion. Use
 * `--min-elo 0` for a strict promotion gate ("must demonstrably beat the
 * champion"); tighter bounds need more games (the CI narrows as 1/√N).
 *
 * `--jobs N` pre-plays the match schedule in parallel: the paired-seed
 * schedule is deterministic (each of `rounds × pairs` consecutive seeds is
 * played once per seating), so bench children play seed slices of both
 * seatings concurrently and the cached outcomes feed the unchanged rating
 * harness — results are identical to a serial run.
 *
 * `--sprt elo0,elo1` (or `gainer` = [0, 30], `non-regression` = [−20, 0])
 * switches to the sequential gate: a pentanomial GSPRT over duplicate pairs
 * (α = β = 0.05 unless `--alpha`/`--beta`), evaluated after every pair and
 * stopped as soon as it decides; it passes only when it accepts H1. With
 * `--deck-pool train|held-out|d1,d2,…` each seed plays the next deck pair of
 * the rotation instead of the fixed `--decks` (see `deck-rotation`), and
 * `--gauntlet 'a;b'` adds a non-regression test against each member after the
 * main test passes. See `cli/gate-sprt`.
 *
 * Usage:
 *   npm run gate -w @meccg/sim -- --challenger <agent> [--champion heuristic]
 *     [--pairs N] [--rounds N] [--seed S] [--min-elo E] [--decks d1,d2]
 *     [--max-decisions N] [--jobs N] [--allow-dirty]
 *   npm run gate -w @meccg/sim -- --challenger <agent> [--champion heuristic]
 *     --sprt elo0,elo1|gainer|non-regression [--alpha A] [--beta B]
 *     [--max-pairs N] [--deck-pool train|held-out|d1,d2,…] [--decks d1,d2]
 *     [--gauntlet 'a;b;…'] [--gauntlet-sprt elo0,elo1] [--seed S]
 *     [--max-decisions N] [--jobs N] [--allow-dirty]
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runMatch, estimatePairedEloDiff, MIN_PAIRS_FOR_INTERVAL } from '../tournament.js';
import type { TournamentPlayFn } from '../tournament.js';
import { parseCliArgs, numberFlag, stringFlag, resolveAgent, resolveDecks } from './common.js';
import { verifyTree, describeTree } from './tree-check.js';
import { sliceGames, runChildren } from './jobs.js';
import { parseSprtBounds, NON_REGRESSION_BOUNDS } from '../sprt.js';
import { rotationPairs, HELD_OUT_DECKS } from '../deck-rotation.js';
import type { DeckPair } from '../deck-rotation.js';
import { listApprovedDecks } from '../decks.js';
import { runSequentialTest, printSequentialResult, describeDecision } from './gate-sprt.js';
import type { SequentialTestConfig } from './gate-sprt.js';

const args = parseCliArgs(process.argv.slice(2));
const championSpec = stringFlag(args, 'champion') ?? 'heuristic';
const challengerFlag = stringFlag(args, 'challenger');
if (challengerFlag === undefined) {
  throw new Error('gate: --challenger <agent> is required');
}
const challengerSpec: string = challengerFlag;
const pairsPerRound = numberFlag(args, 'pairs', 25);
const rounds = numberFlag(args, 'rounds', 8);
const baseSeed = numberFlag(args, 'seed', 1);
const minElo = numberFlag(args, 'min-elo', -75);
const maxDecisions = numberFlag(args, 'max-decisions', 25000);
// SIM_JOBS lets a driver script (e.g. selfplay_loop.sh) parallelize every
// CLI call it makes without threading a flag through its own interface.
const jobs = numberFlag(args, 'jobs', Number(process.env.SIM_JOBS ?? 1) || 1);
const sprtFlag = stringFlag(args, 'sprt');

// Which tree is this measuring? A gate result is quoted long after the run, so
// it has to name the revision it belongs to — and it has to refuse when the code
// being run is not the code in this directory. See `cli/tree-check`.
const tree = verifyTree({ moduleDir: __dirname, allowDirty: args.flags['allow-dirty'] === true });


const signed = (value: number): string => `${value >= 0 ? '+' : ''}${value.toFixed(0)}`;

/** One cached game outcome from a bench child. */
interface CachedResult {
  readonly seed: number;
  readonly winnerIndex: number | null;
  readonly outcome: string;
  readonly decisions: number;
  readonly turns: number;
  readonly error?: string;
}

/**
 * Pre-plays every scheduled game with bench children: the schedule uses
 * seeds `baseSeed .. baseSeed + rounds*pairs - 1`, each seed once per
 * seating. Returns a play function serving the cached outcomes.
 */
async function prePlaySchedule(decks: ReturnType<typeof resolveDecks>): Promise<TournamentPlayFn> {
  const totalSeeds = rounds * pairsPerRound;
  const slices = sliceGames(totalSeeds, jobs);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-gate-'));
  const benchScript = path.join(path.dirname(process.argv[1]), 'bench.ts');

  const argLists: string[][] = [];
  const shardMeta: { arrangement: number; file: string }[] = [];
  for (const arrangement of [0, 1]) {
    // Semicolon, not comma: an agent spec may be a module *set*
    // (`h2:combat,kill`), and passing those to the child on a comma made the
    // child read fifteen agents. See `resolvePair`.
    const agents = arrangement === 0
      ? `${challengerSpec};${championSpec}`
      : `${championSpec};${challengerSpec}`;
    for (const slice of slices) {
      const file = path.join(tempDir, `results-${arrangement}-${slice.index}.jsonl`);
      shardMeta.push({ arrangement, file });
      argLists.push([
        '--agents', agents,
        '--decks', `${decks[0].id},${decks[1].id}`,
        '--games', String(slice.games),
        '--seed', String(baseSeed + slice.firstGame),
        '--max-decisions', String(maxDecisions),
        '--results', file,
      ]);
    }
  }
  await runChildren(benchScript, argLists);

  const cache = new Map<string, CachedResult>();
  for (const { arrangement, file } of shardMeta) {
    for (const line of fs.readFileSync(file, 'utf-8').split('\n')) {
      if (!line.trim()) continue;
      const record = JSON.parse(line) as CachedResult;
      cache.set(`${record.seed}:${arrangement}`, record);
    }
  }
  fs.rmSync(tempDir, { recursive: true, force: true });

  // Names as runMatch will assign them (suffixed only on spec collision).
  const challengerName = challengerSpec === championSpec ? `${challengerSpec}-challenger` : challengerSpec;

  return options => {
    const arrangement = options.names?.[0] === challengerName ? 0 : 1;
    const cached = cache.get(`${options.seed}:${arrangement}`);
    if (!cached) throw new Error(`gate --jobs: no pre-played result for seed ${options.seed} arrangement ${arrangement}`);
    return {
      result: {
        outcome: cached.outcome as 'completed',
        decisions: cached.decisions,
        turns: cached.turns,
        error: cached.error,
      },
      winnerIndex: cached.winnerIndex,
    };
  };
}

async function fixedLengthMain(): Promise<void> {
  const decks = resolveDecks(args);
  const totalGames = rounds * pairsPerRound * 2;
  console.log(`Gate: challenger ${challengerSpec} vs champion ${championSpec}`);
  console.log(`  ${describeTree(tree)}`);
  console.log(`  ${totalGames} games (${rounds} round(s) × ${pairsPerRound} paired seeds, side-swapped${jobs > 1 ? `, ${jobs} jobs` : ''}); decks ${decks[0].id}/${decks[1].id}; seeds from ${baseSeed}`);
  console.log(`  criterion: Elo-diff 95% lower bound ≥ ${minElo}, and all games complete`);

  const play = jobs > 1 ? await prePlaySchedule(decks) : undefined;
  let lastReport = Date.now();
  const match = runMatch({
    champion: { name: championSpec, agent: resolveAgent(championSpec) },
    challenger: { name: challengerSpec, agent: resolveAgent(challengerSpec) },
    decks,
    baseSeed,
    rounds,
    pairsPerRound,
    maxDecisions,
    play,
    onGame: (finished, total, record) => {
      if (record.outcome !== 'completed') {
        console.log(`  seed ${record.seed} (${record.seats.join(' vs ')}): ${record.outcome}${record.error ? ` — ${record.error}` : ''}`);
      }
      const now = Date.now();
      if (now - lastReport > 5000) {
        lastReport = now;
        console.log(`  … ${finished}/${total} games`);
      }
    },
  });

  const challenger = match.challenger;
  const champion = match.champion;
  console.log('');
  console.log(`score:     ${challenger.wins}W-${challenger.losses}L-${challenger.draws}D (score ${(match.elo.score * 100).toFixed(1)}%) over ${match.elo.games} rated games`);
  console.log(`elo diff:  ${signed(match.elo.diff)} [${signed(match.elo.low)}, ${signed(match.elo.high)}] (95% CI, challenger − champion)`);
  const paired = estimatePairedEloDiff(match.games, challenger.name);
  if (paired) {
    console.log(`  paired:  ${signed(paired.diff)} [${signed(paired.low)}, ${signed(paired.high)}] over ${paired.games / 2} complete pair(s) — the criterion`);
  } else {
    console.log(`  paired:  too few complete pairs (<${MIN_PAIRS_FOR_INTERVAL}) — falling back to the per-game interval`);
  }
  console.log(`glicko-2:  challenger ${challenger.rating.rating.toFixed(0)} ±${(1.96 * challenger.rating.rd).toFixed(0)}, champion ${champion.rating.rating.toFixed(0)} ±${(1.96 * champion.rating.rd).toFixed(0)} → diff ${signed(match.glickoDiff.diff)} [${signed(match.glickoDiff.low)}, ${signed(match.glickoDiff.high)}]`);
  console.log(`failures:  ${match.failures}`);
  console.log('');

  // The paired estimate is the criterion when there are enough complete pairs,
  // because the schedule was *built* to be paired and the unpaired interval
  // spends that structure on nothing. It is only ever a narrower reading of the
  // same games, never a different set of games.
  const rated = paired ?? match.elo;
  const eloOk = rated.low >= minElo;
  const cleanOk = match.failures === 0;
  if (eloOk && cleanOk) {
    console.log(`PASS — Elo-diff lower bound ${signed(rated.low)} ≥ ${minElo} and all games completed`);
  } else {
    if (!eloOk) console.log(`FAIL — Elo-diff lower bound ${signed(rated.low)} < ${minElo}: challenger is too weak`);
    if (!cleanOk) console.log(`FAIL — ${match.failures} game(s) did not complete (engine bug or decision limit)`);
    process.exitCode = 1;
  }
}

/**
 * The deck pairs the sequential gate's seeds rotate through: the
 * `--deck-pool` rotation when given, else the fixed `--decks` pair.
 */
function sequentialDeckPairs(): { pairs: DeckPair[]; description: string } {
  const poolFlag = stringFlag(args, 'deck-pool');
  if (poolFlag === undefined) {
    const decks = resolveDecks(args);
    return { pairs: [[decks[0].id, decks[1].id]], description: `fixed ${decks[0].id}/${decks[1].id}` };
  }
  const approved = listApprovedDecks().map(d => d.id);
  const pool = poolFlag === 'train' || poolFlag === 'held-out'
    ? poolFlag
    : poolFlag.split(',').map(id => id.trim()).filter(id => id.length > 0);
  const pairs = rotationPairs(pool, approved);
  const description = poolFlag === 'train'
    ? `rotating ${pairs.length} pairs of approved decks, holding out ${HELD_OUT_DECKS.join(', ')}`
    : poolFlag === 'held-out'
      ? `rotating ${pairs.length} held-out pairs (${HELD_OUT_DECKS.join(', ')} against the pool) — confirmation only`
      : `rotating ${pairs.length} pairs of ${poolFlag}`;
  return { pairs, description };
}

async function sequentialMain(sprt: string): Promise<void> {
  const alpha = args.flags['alpha'] !== undefined ? numberFlag(args, 'alpha', 0.05) : undefined;
  const beta = args.flags['beta'] !== undefined ? numberFlag(args, 'beta', 0.05) : undefined;
  const bounds = parseSprtBounds(sprt, alpha, beta);
  const gauntletSprt = stringFlag(args, 'gauntlet-sprt');
  const gauntletBounds = gauntletSprt !== undefined
    ? parseSprtBounds(gauntletSprt, alpha, beta)
    : { ...NON_REGRESSION_BOUNDS, ...(alpha !== undefined ? { alpha } : {}), ...(beta !== undefined ? { beta } : {}) };
  const gauntletFlag = stringFlag(args, 'gauntlet');
  const gauntlet = gauntletFlag === undefined
    ? []
    : gauntletFlag.split(';').map(spec => spec.trim()).filter(spec => spec.length > 0);
  const maxPairs = numberFlag(args, 'max-pairs', 4000);
  const { pairs: deckPairs, description } = sequentialDeckPairs();

  console.log(`Sequential gate: challenger ${challengerSpec} vs champion ${championSpec}`);
  console.log(`  ${describeTree(tree)}`);
  console.log(`  SPRT [${bounds.elo0}, ${bounds.elo1}] Elo, α=${bounds.alpha ?? 0.05}, β=${bounds.beta ?? 0.05}; duplicate pairs (seed + deck pair, agents swapped across seats and decks), up to ${maxPairs}; ${jobs} job(s); seeds from ${baseSeed}`);
  console.log(`  decks: ${description}`);
  if (gauntlet.length > 0) {
    console.log(`  gauntlet (after a pass): ${gauntlet.join(', ')} at SPRT [${gauntletBounds.elo0}, ${gauntletBounds.elo1}]`);
  }
  console.log('  criterion: every test accepts H1, and all games complete');

  const base = { challenger: challengerSpec, baseSeed, maxPairs, jobs, deckPairs, maxDecisions };
  const verdicts: { label: string; passed: boolean; reason: string }[] = [];

  const runOne = async (label: string, config: SequentialTestConfig): Promise<boolean> => {
    const result = await runSequentialTest(config);
    printSequentialResult(label, config, result);
    const accepted = result.status.decision === 'accept-h1';
    const clean = result.failures === 0;
    const reasons: string[] = [describeDecision(result.status)];
    if (!clean) reasons.push(`${result.failures} pair(s) with a non-completed game`);
    verdicts.push({ label: `${label} vs ${config.opponent}`, passed: accepted && clean, reason: reasons.join('; ') });
    return accepted && clean;
  };

  const mainPassed = await runOne('main', { ...base, opponent: championSpec, bounds });
  if (mainPassed) {
    for (const member of gauntlet) {
      await runOne('gauntlet', { ...base, opponent: member, bounds: gauntletBounds });
    }
  } else if (gauntlet.length > 0) {
    console.log('\n  gauntlet skipped: the main test did not pass');
  }

  console.log('');
  for (const verdict of verdicts) {
    console.log(`${verdict.passed ? 'PASS' : 'FAIL'} — ${verdict.label}: ${verdict.reason}`);
  }
  if (!verdicts.every(v => v.passed)) process.exitCode = 1;
}

async function main(): Promise<void> {
  if (sprtFlag !== undefined) await sequentialMain(sprtFlag);
  else await fixedLengthMain();
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
