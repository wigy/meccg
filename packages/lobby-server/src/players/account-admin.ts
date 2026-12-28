/**
 * @module players/account-admin
 *
 * Admin actions that wipe a player's history: **reset stats** (keep the
 * account, archive every game it played and rebuild ratings) and **delete
 * account** (optionally the same reset, then remove the account so its name
 * can be registered again).
 *
 * Why archiving the game records is needed at all: the scoreboard is built
 * from the completed-game records in `~/.meccg/games`, which name players
 * and live outside their account folders, and ratings are recomputed from
 * those same records by `bin/ratings rebuild`. Removing only the account
 * folder would leave the old games on the scoreboard and bring the old
 * rating back on the next rebuild. Opponents' ratings also carry the Elo
 * deltas of the archived games, so every rating is rebuilt, not just the
 * player's.
 *
 * Everything is moved, never deleted (records to `games-archived/`, the
 * account folder to `players-deleted/`), so both actions can be undone by
 * hand. Lobby logs are left untouched: they are the AI's only human
 * training data.
 */

import * as fs from 'fs';
import { rebuildRatings } from '@meccg/game-server';
import type { GameFormat } from '@meccg/shared';
import { archivePlayerGames, loadRatableGames } from '../games/scoreboard.js';
import { revokeSessions } from '../auth/session.js';
import { deletePlayerSaves, evictPlayer, isPlayerInGame } from '../lobby/lobby.js';
import { listTournaments, withdrawPlayer } from '../tournaments/store.js';
import { lobbyLog } from '../lobby-log.js';
import { deletePlayer, findPlayer, isSystemPlayer } from './store.js';
import { ratingFilePath } from '../games/ratings.js';

/** Both rating formats; neither moves the other's ratings. */
const FORMATS: readonly GameFormat[] = ['constructed', 'sealed'];

/** A refused account action, with the HTTP status the routes answer it with. */
export interface AccountRefusal {
  readonly ok: false;
  readonly status: 400 | 404 | 409;
  readonly error: string;
}

/** Outcome of a stats reset or its dry run. */
export type ResetStatsResult =
  | {
    readonly ok: true;
    /** The account's stored name. */
    readonly name: string;
    /** Ids of the game records archived (or, on a dry run, that would be). */
    readonly archivedGames: string[];
    /** Opponents whose tallies and ratings change with the archive. */
    readonly affectedOpponents: string[];
    readonly dryRun: boolean;
  }
  | AccountRefusal;

/** Outcome of an account deletion. */
export type DeleteAccountResult =
  | {
    readonly ok: true;
    readonly name: string;
    /** Game records archived; empty when games were not purged. */
    readonly archivedGames: string[];
    readonly affectedOpponents: string[];
    /** Tournaments still in registration the player was withdrawn from. */
    readonly withdrawnFrom: string[];
    /** Save and autosave files removed. */
    readonly savesDeleted: number;
    /** Where the account folder was moved. */
    readonly archivedTo: string;
  }
  | AccountRefusal;

/**
 * Recompute every rating of both formats from the game records still on
 * disk. The game-server's rebuild deletes the rating files of accounts no
 * longer in any game, so a player whose games were all archived ends up
 * unrated. Idempotent.
 */
export function rebuildAllRatings(): void {
  const games = loadRatableGames();
  for (const format of FORMATS) rebuildRatings(games, new Map(), format);
}

/** The account record, or a refusal for unknown and system accounts. */
function lookUp(name: string): { readonly name: string } | AccountRefusal {
  const player = findPlayer(name);
  if (!player) return { ok: false, status: 404, error: 'Player not found' };
  if (isSystemPlayer(player.name)) return { ok: false, status: 400, error: 'System accounts cannot be reset or deleted' };
  return { name: player.name };
}

/**
 * Clear a player's stats while keeping the account (password, decks, mail,
 * credits): archive every game record they took part in, drop their rating
 * files and rebuild everyone's ratings. With `dryRun` nothing changes; the
 * result lists what would be archived. The name is never released.
 */
export function resetPlayerStats(name: string, { dryRun = false }: { dryRun?: boolean } = {}): ResetStatsResult {
  const account = lookUp(name);
  if ('ok' in account) return account;
  const { gameIds, opponents } = archivePlayerGames(account.name, { dryRun });
  if (!dryRun) {
    for (const format of FORMATS) fs.rmSync(ratingFilePath(account.name, format), { force: true });
    rebuildAllRatings();
  }
  return { ok: true, name: account.name, archivedGames: gameIds, affectedOpponents: opponents, dryRun };
}

/**
 * Tournament entries that block deleting `name`: a running tournament they
 * have not dropped out of. Their matches still have to be played or forfeited.
 */
function runningTournaments(name: string): string[] {
  const key = name.toLowerCase();
  return listTournaments()
    .filter(t => t.status === 'running' && t.entries.some(e => e.player.toLowerCase() === key && !e.dropped))
    .map(t => t.name);
}

/**
 * Delete an account so its name can be registered again. Refused while the
 * player is in a live game or a running tournament. With `purgeGames` the
 * stats are reset first ({@link resetPlayerStats}); without it the old games
 * stay on the scoreboard under the name. Then: withdraw from tournaments in
 * registration, delete saves, disconnect the player and revoke their
 * sessions, and move the account folder to `players-deleted/`.
 */
export function deleteAccount(name: string, { purgeGames }: { purgeGames: boolean }): DeleteAccountResult {
  const account = lookUp(name);
  if ('ok' in account) return account;
  if (isPlayerInGame(account.name)) return { ok: false, status: 409, error: 'The player is in a game' };
  const running = runningTournaments(account.name);
  if (running.length > 0) {
    return { ok: false, status: 409, error: `The player is in a running tournament: ${running.join(', ')}` };
  }

  let archivedGames: string[] = [];
  let affectedOpponents: string[] = [];
  if (purgeGames) {
    const reset = resetPlayerStats(account.name);
    if (!reset.ok) return reset;
    ({ archivedGames, affectedOpponents } = reset);
  }

  const key = account.name.toLowerCase();
  const withdrawnFrom: string[] = [];
  for (const t of listTournaments()) {
    if (t.status !== 'registration') continue;
    const entry = t.entries.find(e => e.player.toLowerCase() === key && !e.dropped);
    if (entry && withdrawPlayer(t.id, entry.player).ok) withdrawnFrom.push(t.name);
  }

  const savesDeleted = deletePlayerSaves(account.name);
  evictPlayer(account.name);
  revokeSessions(account.name);
  const deleted = deletePlayer(account.name);
  if (!deleted.ok) return deleted;
  lobbyLog.log('account-folder-moved', { player: account.name, to: deleted.archivedTo });
  return {
    ok: true, name: account.name, archivedGames, affectedOpponents, withdrawnFrom, savesDeleted,
    archivedTo: deleted.archivedTo,
  };
}
