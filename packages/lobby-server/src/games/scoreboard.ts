/**
 * @module games/scoreboard
 *
 * Scoreboard built from the completed-game records the game-server writes
 * to `~/.meccg/games/<gameId>.json` (see `game-record.ts` in
 * `@meccg/game-server`; the directory convention is shared via the
 * `GAME_RECORDS_DIR` env variable, the same way `PLAYERS_DIR` is). Rows are
 * ordered by Elo rating, which `ratings.ts` reads from the rating files the
 * game-server maintains alongside the records.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readJson, readJsonDir } from '../json-store.js';
import { loadRatingHistory, loadRatings } from './ratings.js';
import type { PlayerRatingSummary, StoredRatingHistoryEntry } from './ratings.js';
import { toDirName } from '../players/store.js';
import { neutralError, reportError } from '../telemetry.js';
import type { DeckList, GameFormat, GameMp, PlayerGame, PlayerGameSide, ScoreboardRow } from '@meccg/shared';

/**
 * Marshalling points by category, as the game-server records them.
 * Structural for the same reason as {@link ScoreboardGameRecord}.
 */
export type ScoreboardMp = Partial<GameMp>;

/** One player's slice of a completed-game record, as read off disk. */
export interface ScoreboardRecordPlayer {
  readonly name?: string;
  readonly human?: boolean;
  readonly alignment?: string;
  /**
   * The player's avatar (Wizard, Ringwraith, fallen Istar, or the Balrog).
   * Absent on records written before the game-server recovered it from the
   * player's cards — those carry a `wizard` field that is always null.
   */
  readonly avatar?: string | null;
  readonly deck?: { readonly name?: string | null; readonly gameLength?: string | null; readonly deckList?: DeckList };
  readonly startingPlayer?: boolean;
  readonly finalScore?: number;
  readonly mp?: ScoreboardMp;
  readonly tournamentMp?: ScoreboardMp;
  readonly stagePoints?: number;
}

/**
 * The slice of a completed-game record the scoreboard reads. Structural
 * rather than imported: the lobby does not depend on `@meccg/game-server`,
 * and older records may lack newer fields (e.g. `human`).
 */
export interface ScoreboardGameRecord {
  readonly gameId?: string;
  /** Absent on constructed games. */
  readonly format?: string;
  readonly startedAt?: string;
  readonly endedAt?: string;
  readonly durationSeconds?: number;
  readonly turns?: number;
  readonly winner?: string | null;
  readonly winReason?: string;
  readonly winCard?: string | null;
  readonly players?: readonly ScoreboardRecordPlayer[];
}

/** Where the game-server writes completed-game records. */
function gameRecordsDir(): string {
  return process.env.GAME_RECORDS_DIR ?? path.join(os.homedir(), '.meccg', 'games');
}

/**
 * Where {@link archivePlayerGames} moves the records of a player whose stats
 * were reset. Outside the records directory, so neither the scoreboard nor a
 * ratings rebuild sees them; moving a file back undoes the archive.
 */
function gameArchiveDir(): string {
  return process.env.GAME_ARCHIVE_DIR ?? path.join(os.homedir(), '.meccg', 'games-archived');
}

/**
 * The completed-game record written under `gameId` (`<GAME_RECORDS_DIR>/<gameId>.json`),
 * or null when there is none or the file is not valid JSON.
 */
export function loadGameRecord(gameId: string): ScoreboardGameRecord | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(gameId)) return null;
  const record = readJson<unknown>(path.join(gameRecordsDir(), `${gameId}.json`));
  return record !== null && typeof record === 'object' && !Array.isArray(record) ? record as ScoreboardGameRecord : null;
}

/**
 * The newest record of a game between the two named players that ended at or
 * after `since`, or null. The game server names records by its own engine id,
 * which the lobby does not learn when it launches a game, so a game just
 * played is found by who played it and when it ended.
 */
export function findFinishedGame(playerA: string, playerB: string, since: Date): ScoreboardGameRecord | null {
  const names = [playerA.toLowerCase(), playerB.toLowerCase()].sort().join('\n');
  let best: ScoreboardGameRecord | null = null;
  for (const record of readGameRecords()) {
    const ended = record.endedAt ? Date.parse(record.endedAt) : NaN;
    if (!(ended >= since.getTime())) continue;
    const who = (record.players ?? []).map(p => (p.name ?? '').toLowerCase()).sort().join('\n');
    if (who !== names) continue;
    if (best === null || ended > Date.parse(best.endedAt ?? '')) best = record;
  }
  return best;
}

/**
 * Aggregate records into per-player rows, sorted by rating (descending), then
 * by games played, ties by name. Unrated players sort below every rated one.
 * Records that predate the `human` flag fall back to the lobby's `AI-` naming
 * convention.
 */
export function aggregateScoreboard(
  records: readonly ScoreboardGameRecord[],
  ratings: ReadonlyMap<string, PlayerRatingSummary> = new Map(),
): ScoreboardRow[] {
  const byName = new Map<string, {
    name: string; human: boolean; games: number; wins: number; losses: number; draws: number;
    rating: number | null; peak: number | null; provisional: boolean;
    lastPlayed: string | null;
  }>();

  for (const record of records) {
    for (const player of record.players ?? []) {
      if (!player.name) continue;
      const key = player.name.toLowerCase();
      let row = byName.get(key);
      if (!row) {
        const rating = ratings.get(key);
        row = {
          name: player.name, human: true, games: 0, wins: 0, losses: 0, draws: 0,
          rating: rating?.rating ?? null,
          peak: rating?.peak ?? null,
          provisional: rating?.provisional ?? true,
          lastPlayed: null,
        };
        byName.set(key, row);
      }
      row.human = player.human ?? !/^ai-/i.test(player.name);
      row.games++;
      if (record.winner == null) row.draws++;
      else if (record.winner.toLowerCase() === key) row.wins++;
      else row.losses++;
      if (record.endedAt && (row.lastPlayed === null || record.endedAt > row.lastPlayed)) {
        row.lastPlayed = record.endedAt;
      }
    }
  }

  return [...byName.values()].sort((a, b) =>
    (b.rating ?? -Infinity) - (a.rating ?? -Infinity)
    || b.games - a.games
    || a.name.localeCompare(b.name));
}

const ZERO_MP: GameMp =
  { character: 0, item: 0, faction: 0, ally: 0, kill: 0, misc: 0 };

/** Fill in missing categories so the client can render a fixed table. */
function normalizeMp(mp: ScoreboardMp | undefined): GameMp | null {
  return mp ? { ...ZERO_MP, ...mp } : null;
}

/** Project a record's player slice into a detail-page side. */
function toSide(player: ScoreboardRecordPlayer): PlayerGameSide {
  const name = player.name ?? '?';
  return {
    name,
    human: player.human ?? !/^ai-/i.test(name),
    alignment: player.alignment ?? null,
    avatar: player.avatar ?? null,
    deckName: player.deck?.name ?? null,
    gameLength: player.deck?.gameLength ?? null,
    startingPlayer: player.startingPlayer ?? false,
    finalScore: player.finalScore ?? null,
    mp: normalizeMp(player.mp),
    tournamentMp: normalizeMp(player.tournamentMp),
    stagePoints: player.stagePoints ?? null,
  };
}

/**
 * Every game the named player took part in, most recently finished first.
 * Name matching is case-insensitive, the same way {@link aggregateScoreboard}
 * keys its rows. Games missing `endedAt` sort last.
 *
 * `ratingHistory` annotates each game with the rating swing it caused; games
 * absent from it (finished before ratings existed) report null deltas.
 */
export function playerGames(
  records: readonly ScoreboardGameRecord[],
  playerName: string,
  ratingHistory: ReadonlyMap<string, StoredRatingHistoryEntry> = new Map(),
): PlayerGame[] {
  const key = playerName.toLowerCase();
  const games: PlayerGame[] = [];

  for (const record of records) {
    const self = (record.players ?? []).find(p => p.name?.toLowerCase() === key);
    if (!self) continue;
    const opponent = (record.players ?? []).find(p => p !== self);
    const result = record.winner == null
      ? 'draw'
      : record.winner.toLowerCase() === key ? 'win' : 'loss';

    const rated = record.gameId ? ratingHistory.get(record.gameId) : undefined;

    games.push({
      gameId: record.gameId ?? null,
      startedAt: record.startedAt ?? null,
      endedAt: record.endedAt ?? null,
      durationSeconds: record.durationSeconds ?? null,
      turns: record.turns ?? null,
      result,
      winner: record.winner ?? null,
      winReason: record.winReason ?? null,
      winCard: record.winCard ?? null,
      self: toSide(self),
      opponent: opponent ? toSide(opponent) : null,
      ratingBefore: rated?.before ?? null,
      ratingAfter: rated?.after ?? null,
      ratingDelta: rated?.delta ?? null,
    });
  }

  return games.sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
}

/**
 * Read every record in the games directory. Unreadable or malformed files
 * are skipped — a corrupt record must not take the scoreboard down.
 * Returns an empty list when the directory does not exist (no completed
 * games yet).
 */
function readGameRecords(): ScoreboardGameRecord[] {
  return readJsonDir<ScoreboardGameRecord>(gameRecordsDir());
}

/** The records of one format. */
export function recordsOf(records: readonly ScoreboardGameRecord[], format: GameFormat): ScoreboardGameRecord[] {
  return records.filter(r => (r.format === 'sealed') === (format === 'sealed'));
}

/** The decks human players played in finished games, as far as the records hold them. */
export function loadHumanDecksPlayed(): { readonly player: string; readonly deck: DeckList }[] {
  return readGameRecords().flatMap(record => (record.players ?? []).flatMap(({ name, human, deck }) =>
    name && human === true && deck?.deckList ? [{ player: name, deck: deck.deckList }] : []));
}

/** Aggregate every record of one format into scoreboard rows, rated and ranked. */
export function loadScoreboard(format: GameFormat = 'constructed'): ScoreboardRow[] {
  return aggregateScoreboard(recordsOf(readGameRecords(), format), loadRatings(format));
}

/** Every game on disk that the named player took part in, newest first; only those of `format` if given. */
export function loadPlayerGames(playerName: string, format?: GameFormat): PlayerGame[] {
  const records = readGameRecords();
  return playerGames(format ? recordsOf(records, format) : records, playerName, loadRatingHistory(playerName));
}

/** What {@link archivePlayerGames} found (and, unless a dry run, moved). */
export interface ArchivedGames {
  /** Ids (file names without `.json`) of the records the player took part in. */
  readonly gameIds: string[];
  /** Everyone those games were played against, as named in the records. */
  readonly opponents: string[];
}

/**
 * Move every completed-game record the named player took part in out of the
 * records directory into the archive directory, so the scoreboard and the
 * ratings rebuild no longer count those games. Names match the way account
 * directories do ({@link toDirName}), so letter case does not matter.
 * Unreadable files are left alone. With `dryRun` nothing is moved: the result
 * says what would be.
 */
export function archivePlayerGames(name: string, { dryRun = false }: { dryRun?: boolean } = {}): ArchivedGames {
  const key = toDirName(name);
  const dir = gameRecordsDir();
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
  } catch (err) {
    // expected: no game has been recorded yet; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'archivePlayerGames');
    return { gameIds: [], opponents: [] };
  }
  const gameIds: string[] = [];
  const opponents = new Map<string, string>();
  for (const file of files) {
    const record = readJson<ScoreboardGameRecord>(path.join(dir, file));
    const players = record?.players ?? [];
    if (!players.some(p => p.name !== undefined && toDirName(p.name) === key)) continue;
    gameIds.push(file.slice(0, -'.json'.length));
    for (const p of players) {
      if (p.name && toDirName(p.name) !== key) opponents.set(toDirName(p.name), p.name);
    }
    if (!dryRun) {
      fs.mkdirSync(gameArchiveDir(), { recursive: true });
      fs.renameSync(path.join(dir, file), path.join(gameArchiveDir(), file));
    }
  }
  return { gameIds, opponents: [...opponents.values()].sort((a, b) => a.localeCompare(b)) };
}

/** The rating-relevant slice of a record, shaped like the game-server's `RatableGame`. */
export interface RatableRecord {
  readonly gameId: string;
  readonly format: GameFormat;
  readonly endedAt: string;
  readonly winner: string | null;
  readonly players: readonly { readonly name: string; readonly human: boolean }[];
}

/**
 * Every record on disk that can be rated — an id, an end timestamp and two
 * named players — in the shape the game-server's `rebuildRatings` replays.
 * Mirrors `readRatableGames` in `bin/ratings.ts`.
 */
export function loadRatableGames(): RatableRecord[] {
  const games: RatableRecord[] = [];
  for (const record of readGameRecords()) {
    const players = record.players ?? [];
    if (!record.gameId || !record.endedAt || players.length !== 2 || !players[0]?.name || !players[1]?.name) continue;
    games.push({
      gameId: record.gameId,
      format: record.format === 'sealed' ? 'sealed' : 'constructed',
      endedAt: record.endedAt,
      winner: record.winner ?? null,
      players: players.map(p => ({ name: p.name!, human: p.human ?? !/^ai-/i.test(p.name!) })),
    });
  }
  return games;
}
