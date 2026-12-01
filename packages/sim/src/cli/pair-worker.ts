/**
 * @module cli/pair-worker
 *
 * Child process of the sequential gate (`gate --sprt`). Plays duplicate
 * pairs — one seed and one deck pair, played twice with the challenger and
 * champion swapped across seats and decks — and appends one JSON line per
 * finished pair to `--results`, so the parent can update its test while the
 * worker keeps playing.
 *
 * Agent random streams are keyed by role, not seat, so each agent draws the
 * same stream in both games of a pair and two copies of one agent (an A/A
 * test) play genuinely different games instead of the same game mirrored.
 * Engine randomness — shuffles and dice — stays keyed by the seed, so both
 * games of a pair see the same luck.
 *
 * Worker `k` of `J` plays seeds `first, first + J, first + 2J, …`, so the
 * workers interleave over one seed range and a stop at any moment leaves the
 * completed seeds close to a prefix of it.
 *
 * Not meant to be run by hand; see `cli/gate`.
 *
 * Usage:
 *   tsx src/cli/pair-worker.ts --challenger <spec> --champion <spec>
 *     --base-seed S --first-seed F --stride J --count N
 *     --deck-pairs 'a/b;c/d' --max-decisions N --results file.jsonl
 */

import * as fs from 'fs';
import { playGame } from '../runner.js';
import { loadDeck } from '../decks.js';
import type { LoadedDeck } from '../decks.js';
import { deckPairForSeed } from '../deck-rotation.js';
import type { DeckPair } from '../deck-rotation.js';
import { parseCliArgs, numberFlag, stringFlag, resolveAgent } from './common.js';

/** One game of a pair, from the worker's results file. */
export interface PairGameRecord {
  /** 0: challenger in seat 0; 1: champion in seat 0. */
  readonly arrangement: 0 | 1;
  readonly winnerIndex: number | null;
  readonly outcome: string;
  readonly decisions: number;
  readonly turns: number;
  readonly error?: string;
}

/** One line of the worker's results file. */
export interface PairRecord {
  readonly seed: number;
  /** Decks by seat, the same for both games. */
  readonly decks: DeckPair;
  readonly games: readonly [PairGameRecord, PairGameRecord];
}

/** Parses `a/b;c/d` into deck pairs. */
export function parseDeckPairs(text: string): DeckPair[] {
  return text.split(';').filter(p => p.length > 0).map(part => {
    const [a, b] = part.split('/');
    if (!a || !b) throw new Error(`pair-worker: bad deck pair "${part}"`);
    return [a, b] as const;
  });
}

/** Formats deck pairs for `--deck-pairs`. */
export function formatDeckPairs(pairs: readonly DeckPair[]): string {
  return pairs.map(([a, b]) => `${a}/${b}`).join(';');
}

/**
 * The challenger's score in one game (1 win, ½ draw, 0 loss), or null when
 * the game did not complete.
 */
export function challengerScore(game: PairGameRecord): number | null {
  if (game.outcome !== 'completed') return null;
  if (game.winnerIndex === null) return 0.5;
  const challengerSeat = game.arrangement === 0 ? 0 : 1;
  return game.winnerIndex === challengerSeat ? 1 : 0;
}

function main(): void {
  const args = parseCliArgs(process.argv.slice(2));
  const challengerSpec = stringFlag(args, 'challenger');
  const championSpec = stringFlag(args, 'champion');
  const resultsFile = stringFlag(args, 'results');
  const deckPairsFlag = stringFlag(args, 'deck-pairs');
  if (!challengerSpec || !championSpec || !resultsFile || !deckPairsFlag) {
    throw new Error('pair-worker: --challenger, --champion, --deck-pairs and --results are required');
  }
  const baseSeed = numberFlag(args, 'base-seed', 1);
  const firstSeed = numberFlag(args, 'first-seed', baseSeed);
  const stride = numberFlag(args, 'stride', 1);
  const count = numberFlag(args, 'count', 1);
  const maxDecisions = numberFlag(args, 'max-decisions', 25000);
  const deckPairs = parseDeckPairs(deckPairsFlag);

  const deckCache = new Map<string, LoadedDeck>();
  const deck = (id: string): LoadedDeck => {
    let loaded = deckCache.get(id);
    if (!loaded) {
      loaded = loadDeck(id);
      deckCache.set(id, loaded);
    }
    return loaded;
  };

  // One instance per role for the worker's lifetime, as the in-process gate does.
  const challenger = resolveAgent(challengerSpec);
  const champion = resolveAgent(championSpec);

  for (let k = 0; k < count; k++) {
    const seed = firstSeed + k * stride;
    const pair = deckPairForSeed(deckPairs, baseSeed, seed);
    const decks: [LoadedDeck, LoadedDeck] = [deck(pair[0]), deck(pair[1])];
    const games = ([0, 1] as const).map((arrangement): PairGameRecord => {
      const run = playGame({
        agents: arrangement === 0 ? [challenger, champion] : [champion, challenger],
        decks,
        seed,
        // Streams follow the role, not the seat: see PlayGameOptions.agentStreamKeys.
        agentStreamKeys: arrangement === 0 ? [0, 1] : [1, 0],
        maxDecisions,
      });
      return {
        arrangement,
        winnerIndex: run.winnerIndex,
        outcome: run.result.outcome,
        decisions: run.result.decisions,
        turns: run.result.turns,
        ...(run.result.error !== undefined ? { error: run.result.error } : {}),
      };
    });
    const record: PairRecord = { seed, decks: pair, games: [games[0], games[1]] };
    // Synchronous append: a line is either wholly in the file or not at all
    // when the parent reads it, and a kill loses at most the pair in play.
    fs.appendFileSync(resultsFile, JSON.stringify(record) + '\n', 'utf-8');
  }
}

if (require.main === module) {
  try {
    main();
    // Search agents may hold worker pools that keep the event loop alive.
    process.exit(0);
  } catch (err) {
    console.error(err instanceof Error ? err.stack ?? err.message : String(err));
    process.exit(1);
  }
}
