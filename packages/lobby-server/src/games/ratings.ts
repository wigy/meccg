/**
 * @module games/ratings
 *
 * Read side of the Elo ratings the game-server writes to
 * `~/.meccg/players/<name>/rating.json`, or `rating-sealed.json` for sealed games (see `rating-store.ts` in
 * `@meccg/game-server`; the directory convention is shared via `PLAYERS_DIR`,
 * the same way `GAME_RECORDS_DIR` is). The lobby never writes these files on
 * the live path — out of band they are touched only by `bin/ratings rebuild`
 * and by the admin's stats reset (`players/account-admin.ts`), which runs the
 * game-server's same rebuild.
 *
 * The stored shape is declared structurally rather than imported, for the same
 * reason `scoreboard.ts` declares the game record structurally: the lobby does
 * not depend on `@meccg/game-server`, and files written by older versions may
 * lack newer fields.
 */

import * as fs from 'fs';
import * as path from 'path';
import { PLAYERS_DIR } from '../config.js';
import { readJson } from '../json-store.js';
import { toDirName } from '../players/store.js';
import type { GameFormat } from '@meccg/shared';
import { neutralError, reportError } from '../telemetry.js';

/** Mirrors `RATING_FILES` in the game-server's `rating-store.ts`. */
const RATING_FILES: Readonly<Record<GameFormat, string>> = {
  constructed: 'rating.json',
  sealed: 'rating-sealed.json',
};

/** One rated game as stored in a player's rating history. */
export interface StoredRatingHistoryEntry {
  readonly gameId?: string;
  readonly opponent?: string;
  readonly opponentRating?: number;
  readonly before?: number;
  readonly after?: number;
  readonly delta?: number;
}

/** A player's rating file, as read off disk. */
export interface StoredRating {
  readonly name?: string;
  readonly rating?: number;
  readonly peak?: number;
  readonly games?: number;
  readonly provisional?: boolean;
  readonly updatedAt?: string | null;
  readonly history?: readonly StoredRatingHistoryEntry[];
}

/** A player's rating as the scoreboard consumes it. */
export interface PlayerRatingSummary {
  readonly rating: number;
  readonly peak: number;
  readonly ratedGames: number;
  readonly provisional: boolean;
}

/**
 * Every rating of one format on disk, keyed by lowercase player name — the same key
 * `aggregateScoreboard` and `playerGames` use. Unreadable or malformed files
 * are skipped: a corrupt rating must not take the scoreboard down.
 */
export function loadRatings(format: GameFormat): Map<string, PlayerRatingSummary> {
  const ratings = new Map<string, PlayerRatingSummary>();
  for (const stored of readRatingFiles(format)) {
    if (!stored.name || typeof stored.rating !== 'number') continue;
    ratings.set(stored.name.toLowerCase(), {
      rating: stored.rating,
      peak: stored.peak ?? stored.rating,
      ratedGames: stored.games ?? 0,
      provisional: stored.provisional ?? true,
    });
  }
  return ratings;
}

/**
 * One player's rating history keyed by game id, for annotating the games on
 * the player detail page. Games of both formats are included. Empty when the player has no rating file yet.
 */
export function loadRatingHistory(playerName: string): Map<string, StoredRatingHistoryEntry> {
  const key = playerName.toLowerCase();
  const byGame = new Map<string, StoredRatingHistoryEntry>();
  for (const stored of [...readRatingFiles('constructed'), ...readRatingFiles('sealed')]) {
    if (stored.name?.toLowerCase() !== key) continue;
    for (const entry of stored.history ?? []) {
      if (entry.gameId) byGame.set(entry.gameId, entry);
    }
  }
  return byGame;
}

/**
 * Read every rating file of one format under the players directory, skipping accounts
 * with no rating file or a malformed one.
 */
function readRatingFiles(format: GameFormat): StoredRating[] {
  let dirs: string[];
  try {
    dirs = fs.readdirSync(PLAYERS_DIR);
  } catch (err) {
    // expected: no players directory yet; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'readRatingFiles');
    return [];
  }
  return dirs
    .map(dir => readJson<StoredRating>(path.join(PLAYERS_DIR, dir, RATING_FILES[format])))
    .filter((stored): stored is StoredRating => stored !== null);
}

/** Path of a player's rating file of one format, whether or not it exists. */
export function ratingFilePath(playerName: string, format: GameFormat): string {
  return path.join(PLAYERS_DIR, toDirName(playerName), RATING_FILES[format]);
}
