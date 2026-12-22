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

import * as fs from 'fs';
import { PUZZLES_FILE } from '../config.js';
import { writeJson } from '../json-store.js';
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

/**
 * Read the store. A missing file is an empty store; any other failure (corrupt
 * or unreadable file) is reported and yields null so that nothing is written
 * over the existing data.
 */
function load(): PuzzleStoreData | null {
  let text: string;
  try {
    text = fs.readFileSync(PUZZLES_FILE, 'utf-8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    reportError(err, 'puzzle-store.load');
    return null;
  }
  try {
    const data: unknown = JSON.parse(text);
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) return data as PuzzleStoreData;
    throw new Error('puzzle store is not a JSON object');
  } catch (err) {
    reportError(err, 'puzzle-store.load');
    return null;
  }
}

/** The player's progress on every puzzle they have attempted, by scenario id. */
export function getPuzzleProgress(player: string): Readonly<Record<string, PuzzleProgress>> {
  const data = load() ?? {};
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
    if (data === null) return null;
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
