/**
 * @module cli/gate-sprt
 *
 * The sequential mode of `gate` (`--sprt`): a pentanomial GSPRT over
 * duplicate pairs, played by parallel `pair-worker` children and evaluated
 * after every pair that completes. The test stops — and the workers are
 * killed — as soon as the log-likelihood ratio leaves its bounds, so a clear
 * result costs a fraction of a fixed-length match and a close one runs until
 * it is resolved or `--max-pairs` runs out.
 *
 * Statistics live in `sprt`; deck schedules in `deck-rotation`.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { SprtTracker } from '../sprt.js';
import type { SprtBounds, SprtStatus, PairedElo, VarianceRatio, Trinomial } from '../sprt.js';
import type { DeckPair } from '../deck-rotation.js';
import { startChild } from './jobs.js';
import type { ChildHandle } from './jobs.js';
import { challengerScore, formatDeckPairs } from './pair-worker.js';
import type { PairRecord } from './pair-worker.js';

/** One sequential test: challenger against one opponent. */
export interface SequentialTestConfig {
  readonly challenger: string;
  readonly opponent: string;
  readonly bounds: SprtBounds;
  readonly baseSeed: number;
  /** Cap on pairs; reaching it without a decision is "inconclusive". */
  readonly maxPairs: number;
  /** Parallel workers. */
  readonly jobs: number;
  /** Deck pairs the seeds rotate through (one entry = fixed decks). */
  readonly deckPairs: readonly DeckPair[];
  readonly maxDecisions: number;
  /**
   * Stop as soon as the test decides (default true). False plays all
   * `maxPairs` — a fixed-length match, the right source for an Elo estimate,
   * since stopping on a boundary biases it.
   */
  readonly stopEarly?: boolean;
}

/** The challenger's record on one deck matchup. */
export interface MatchupTally {
  pairs: number;
  /** Sum of pair scores (each in [0, 1]). */
  score: number;
}

/** Result of a sequential test. */
export interface SequentialTestResult {
  readonly status: SprtStatus;
  readonly elo: PairedElo;
  readonly varianceRatio: VarianceRatio | null;
  readonly trinomial: Trinomial;
  /** Pairs with a game that did not complete — each one is an engine bug. */
  readonly failures: number;
  /** Per deck matchup, keyed `deckA vs deckB`. */
  readonly byMatchup: ReadonlyMap<string, MatchupTally>;
  readonly wallMs: number;
}

const POLL_MS = 1000;
const PROGRESS_MS = 15000;

const signed = (value: number, digits = 0): string => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

/** Reads the lines appended to a file since the last call. */
class Tail {
  private offset = 0;
  private partial = '';

  constructor(private readonly file: string) {}

  read(): string[] {
    if (!fs.existsSync(this.file)) return [];
    const size = fs.statSync(this.file).size;
    if (size <= this.offset) return [];
    const fd = fs.openSync(this.file, 'r');
    try {
      const buffer = Buffer.alloc(size - this.offset);
      fs.readSync(fd, buffer, 0, buffer.length, this.offset);
      this.offset = size;
      const text = this.partial + buffer.toString('utf-8');
      const lines = text.split('\n');
      this.partial = lines.pop() ?? '';
      return lines.filter(line => line.trim().length > 0);
    } finally {
      fs.closeSync(fd);
    }
  }
}

/** Seeds of a `maxPairs` block that worker `index` of `jobs` plays. */
export function workerSeedCount(maxPairs: number, jobs: number, index: number): number {
  return index >= maxPairs ? 0 : Math.ceil((maxPairs - index) / jobs);
}

/** Runs one sequential test to a decision, inconclusive end, or error. */
export async function runSequentialTest(config: SequentialTestConfig): Promise<SequentialTestResult> {
  const tracker = new SprtTracker(config.bounds);
  const byMatchup = new Map<string, MatchupTally>();
  let failures = 0;

  const workerScript = path.join(__dirname, 'pair-worker.ts');
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-sprt-'));
  const jobs = Math.max(1, Math.min(config.jobs, config.maxPairs));
  const workers: { child: ChildHandle; tail: Tail; finished: boolean; code: number | null }[] = [];

  const killAll = (): void => {
    for (const worker of workers) worker.child.kill();
  };
  const onSignal = (): void => {
    killAll();
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  const startedAt = Date.now();
  try {
    for (let index = 0; index < jobs; index++) {
      const count = workerSeedCount(config.maxPairs, jobs, index);
      if (count === 0) continue;
      const file = path.join(tempDir, `pairs-${index}.jsonl`);
      const child = startChild(workerScript, [
        '--challenger', config.challenger,
        '--champion', config.opponent,
        '--base-seed', String(config.baseSeed),
        '--first-seed', String(config.baseSeed + index),
        '--stride', String(jobs),
        '--count', String(count),
        '--deck-pairs', formatDeckPairs(config.deckPairs),
        '--max-decisions', String(config.maxDecisions),
        '--results', file,
      ]);
      const worker = { child, tail: new Tail(file), finished: false, code: null as number | null };
      void child.exited.then(code => {
        worker.finished = true;
        worker.code = code;
      });
      workers.push(worker);
    }

    let status = tracker.status();
    let lastProgress = Date.now();
    for (;;) {
      await new Promise(resolve => setTimeout(resolve, POLL_MS));
      // Snapshot "all finished" before draining, so a pair written just
      // before exit is never left unread.
      const allFinished = workers.every(w => w.finished);

      for (const worker of workers) {
        for (const line of worker.tail.read()) {
          const record = JSON.parse(line) as PairRecord;
          const first = challengerScore(record.games[0]);
          const second = challengerScore(record.games[1]);
          if (first === null || second === null) {
            failures++;
            const bad = record.games.find(g => g.outcome !== 'completed');
            console.log(`  seed ${record.seed} (${record.decks.join(' vs ')}): ${bad?.outcome ?? '?'}${bad?.error ? ` — ${bad.error}` : ''}`);
            continue;
          }
          status = tracker.addPair(first, second);
          const key = `${record.decks[0]} vs ${record.decks[1]}`;
          const tally = byMatchup.get(key) ?? { pairs: 0, score: 0 };
          tally.pairs++;
          tally.score += (first + second) / 2;
          byMatchup.set(key, tally);
        }
      }

      for (const worker of workers) {
        if (worker.finished && worker.code !== 0) {
          throw new Error(`pair worker exited ${worker.code}: ${worker.child.stderrTail()}`);
        }
      }

      const now = Date.now();
      if (now - lastProgress >= PROGRESS_MS) {
        lastProgress = now;
        const elo = tracker.elo();
        console.log(`  … ${status.pairs} pairs, LLR ${status.llr.toFixed(2)} [${status.lower.toFixed(2)}, ${status.upper.toFixed(2)}], Elo ${signed(elo.elo)}`);
      }

      if ((status.decision !== 'continue' && config.stopEarly !== false) || allFinished) break;
    }
    killAll();
    return {
      status,
      elo: tracker.elo(),
      varianceRatio: tracker.varianceRatio(),
      trinomial: tracker.trinomial(),
      failures,
      byMatchup,
      wallMs: Date.now() - startedAt,
    };
  } finally {
    killAll();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

/** Human-readable verdict of a test. */
export function describeDecision(status: SprtStatus): string {
  switch (status.decision) {
    case 'accept-h1': return 'H1 accepted';
    case 'accept-h0': return 'H0 accepted';
    default: return 'inconclusive';
  }
}

/** Prints a test's full report. */
export function printSequentialResult(label: string, config: SequentialTestConfig, result: SequentialTestResult): void {
  const { status, elo, varianceRatio, trinomial } = result;
  const [losses, draws, wins] = trinomial;
  console.log('');
  console.log(`── ${label}: ${config.challenger} vs ${config.opponent}, SPRT [${config.bounds.elo0}, ${config.bounds.elo1}] ──`);
  console.log(`decision:     ${describeDecision(status)} after ${status.pairs} pair(s) in ${(result.wallMs / 1000).toFixed(0)}s`);
  console.log(`LLR:          ${status.llr.toFixed(3)} (bounds ${status.lower.toFixed(3)}, ${status.upper.toFixed(3)})`);
  console.log(`pentanomial:  ${status.pentanomial.join(', ')}  (pairs scoring 0, ¼, ½, ¾, 1)`);
  console.log(`games:        ${wins}W-${losses}L-${draws}D`);
  console.log(`elo diff:     ${signed(elo.elo)} [${signed(elo.low)}, ${signed(elo.high)}] (95%, paired; score ${(elo.score * 100).toFixed(1)}%)`);
  if (varianceRatio) {
    console.log(`variance:     pentanomial/trinomial ${varianceRatio.ratio.toFixed(3)} `
      + `(pair ${varianceRatio.pairVariance.toFixed(4)} vs independent ${varianceRatio.independentVariance.toFixed(4)}) — `
      + (varianceRatio.ratio < 1
        ? `pairing saves ${((1 - varianceRatio.ratio) * 100).toFixed(0)}% of games`
        : 'pairing saves nothing here'));
  }
  if (result.byMatchup.size > 1) {
    console.log('by matchup:');
    for (const [key, tally] of [...result.byMatchup].sort(([a], [b]) => a.localeCompare(b))) {
      console.log(`  ${key.padEnd(40)} ${String(tally.pairs).padStart(5)} pairs, score ${(100 * tally.score / tally.pairs).toFixed(1)}%`);
    }
  }
  console.log(`failures:     ${result.failures}`);
}
