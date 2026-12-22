/**
 * @module puzzles/puzzle-store
 *
 * Per-player puzzle progress in one JSON file ({@link PUZZLES_FILE}):
 * `{ [playerName]: { [scenarioId]: PuzzleProgress } }`. Kept indefinitely.
 *
 * Results are written only by the lobby itself, from the game server it
 * launched for that player and scenario (see `lobby.ts`); no HTTP route and
 * no client message can record one.
 */

import { PUZZLES_FILE } from '../config.js';
import { readJson, writeJson } from '../json-store.js';
import { reportError } from '../telemetry.js';

/** How one player has fared on one puzzle. */
export interface PuzzleProgress {
  /** True once the puzzle has been solved at least once. */
  readonly solved: boolean;
  /** Fewest actions of any solving attempt; 0 while unsolved. */
  readonly bestActions: number;
  /** Finished attempts, solved or failed. */
  readonly attempts: number;
  /** ISO time of the latest finished attempt. */
  readonly lastAt: string;
}

type PuzzleStoreData = Record<string, Record<string, PuzzleProgress>>;

function load(): PuzzleStoreData {
  const data = readJson<PuzzleStoreData>(PUZZLES_FILE);
  return data !== null && typeof data === 'object' && !Array.isArray(data) ? data : {};
}

/** The player's progress on every puzzle they have attempted, by scenario id. */
export function getPuzzleProgress(player: string): Readonly<Record<string, PuzzleProgress>> {
  const data = load();
  return Object.hasOwn(data, player) ? data[player] : {};
}

/**
 * Record a finished attempt: `attempts` goes up; a solved attempt marks the
 * puzzle solved and keeps the lower of the old and the new `bestActions`.
 * Returns the new progress, or null when the file could not be written (the
 * failure is reported and the result dropped, never thrown).
 */
export function recordPuzzleResult(
  player: string,
  scenarioId: string,
  outcome: 'solved' | 'failed',
  actions: number,
): PuzzleProgress | null {
  try {
    const data = load();
    const mine = Object.hasOwn(data, player) ? data[player] : {};
    const old = Object.hasOwn(mine, scenarioId) ? mine[scenarioId] : undefined;
    const solvedNow = outcome === 'solved';
    const best = solvedNow
      ? (old?.solved ? Math.min(old.bestActions, actions) : actions)
      : (old?.bestActions ?? 0);
    const next: PuzzleProgress = {
      solved: (old?.solved ?? false) || solvedNow,
      bestActions: best,
      attempts: (old?.attempts ?? 0) + 1,
      lastAt: new Date().toISOString(),
    };
    writeJson(PUZZLES_FILE, { ...data, [player]: { ...mine, [scenarioId]: next } });
    return next;
  } catch (err) {
    reportError(err, 'recordPuzzleResult');
    return null;
  }
}
