/**
 * @module tournaments/store
 *
 * Tournament records, one JSON file per event in {@link TOURNAMENTS_DIR}.
 * Players register with a legal constructed deck; a full snapshot of it is
 * stored in the entry and the player's deck id stays locked while the event
 * is open or running (see {@link lockedDeckIds}). The admin starts the event,
 * which fixes the number of rounds and pairs round 1 with the swiss module.
 *
 * Operations return a {@link TournamentResult}: the updated record, or an HTTP
 * status and message saying why the request was refused.
 */

import { randomUUID } from 'crypto';
import * as path from 'path';
import { loadCardPool, validateDeck } from '@meccg/shared';
import type { DeckList } from '@meccg/shared';
import { TOURNAMENTS_DIR } from '../config.js';
import { readJson, readJsonDir, writeJson } from '../json-store.js';
import { findDeckById, isSealedDeckId } from '../players/store.js';
import { defaultRounds, pairRound, type SwissMatch, type SwissPlayer } from './swiss.js';

/** Fewest registered players an event can start with. */
export const MIN_PLAYERS = 4;

/** Default and highest value of `maxPlayers`. */
export const MAX_PLAYERS = 64;

/** A pairing of the event: the swiss match plus the game that plays it. */
export interface TournamentMatch extends SwissMatch {
  readonly gameId: string | null;
  readonly state: 'pending' | 'playing' | 'done';
  /** Why the match is open again, e.g. `no result` after a game without a winner. */
  readonly note?: string;
}

/** One registered player. */
export interface TournamentEntry {
  readonly player: string;
  /** The deck as it was at registration; later edits of the deck file do not change it. */
  readonly deck: DeckList;
  readonly registeredAt: string;
  readonly dropped: boolean;
}

/** A tournament as stored on disk. */
export interface Tournament {
  readonly id: string;
  readonly name: string;
  readonly createdBy: string;
  readonly createdAt: string;
  readonly status: 'registration' | 'running' | 'finished' | 'cancelled';
  /** 0 until the admin sets it or the event starts. */
  readonly rounds: number;
  readonly currentRound: number;
  readonly maxPlayers: number;
  readonly entries: readonly TournamentEntry[];
  readonly matches: readonly TournamentMatch[];
}

/** The updated tournament, or why the request was refused. */
export type TournamentResult =
  | { readonly ok: true; readonly tournament: Tournament }
  | { readonly ok: false; readonly status: 400 | 404 | 409; readonly error: string };

const NOT_FOUND: TournamentResult = { ok: false, status: 404, error: 'Tournament not found' };

function refuse(status: 400 | 404 | 409, error: string): TournamentResult {
  return { ok: false, status, error };
}

function filePath(id: string): string {
  return path.join(TOURNAMENTS_DIR, `${id.replace(/[^a-zA-Z0-9-]/g, '-')}.json`);
}

function save(t: Tournament): TournamentResult {
  writeJson(filePath(t.id), t);
  return { ok: true, tournament: t };
}

/** One tournament, or null when unknown. */
export function getTournament(id: string): Tournament | null {
  return readJson<Tournament>(filePath(id));
}

/** All tournaments, newest first. */
export function listTournaments(): Tournament[] {
  return readJsonDir<Tournament>(TOURNAMENTS_DIR).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Highest number of rounds a field of `n` can play without a rematch. */
export function maxRoundsFor(n: number): number {
  return Math.max(1, n - 1);
}

/** Create an event in `registration`. `rounds` 0 means "decide at start". */
export function createTournament(
  createdBy: string,
  input: { name?: unknown; rounds?: unknown; maxPlayers?: unknown },
  now: Date = new Date(),
): TournamentResult {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name || name.length > 80) return refuse(400, 'name is required (at most 80 characters)');
  const rounds = input.rounds ?? 0;
  if (typeof rounds !== 'number' || !Number.isInteger(rounds) || rounds < 0 || rounds > 20) {
    return refuse(400, 'rounds must be a whole number from 1 to 20, or omitted to decide at start');
  }
  const maxPlayers = input.maxPlayers ?? MAX_PLAYERS;
  if (typeof maxPlayers !== 'number' || !Number.isInteger(maxPlayers) || maxPlayers < MIN_PLAYERS || maxPlayers > MAX_PLAYERS) {
    return refuse(400, `maxPlayers must be a whole number from ${MIN_PLAYERS} to ${MAX_PLAYERS}`);
  }
  return save({
    id: randomUUID(), name, createdBy, createdAt: now.toISOString(), status: 'registration',
    rounds, currentRound: 0, maxPlayers, entries: [], matches: [],
  });
}

/**
 * Register `player` with the deck `deckId`. The deck must be a legal
 * constructed deck; the entry keeps a snapshot of it.
 */
export function registerPlayer(id: string, player: string, deckId: string, now: Date = new Date()): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  if (t.status !== 'registration') return refuse(409, 'Registration is closed');
  if (t.entries.some(e => e.player === player)) return refuse(409, 'You are already registered');
  if (t.entries.length >= t.maxPlayers) return refuse(409, 'The tournament is full');
  if (isSealedDeckId(player, deckId)) return refuse(409, 'Sealed decks cannot enter a tournament');
  const deck = findDeckById(player, deckId);
  if (!deck) return refuse(404, 'Deck not found');
  if (deck.sealed) return refuse(409, 'Sealed decks cannot enter a tournament');
  const errors = validateDeck(deck, loadCardPool());
  if (errors.length > 0) {
    const listed = errors.slice(0, 5).map(e => e.message).join('; ');
    return refuse(400, `The deck is not legal: ${listed}`);
  }
  const snapshot = JSON.parse(JSON.stringify(deck)) as DeckList;
  return save({ ...t, entries: [...t.entries, { player, deck: snapshot, registeredAt: now.toISOString(), dropped: false }] });
}

/**
 * Withdraw `player`: removes the entry during registration; once running it is
 * a drop. The dropped player's open matches are lost to the opponent.
 */
export function withdrawPlayer(id: string, player: string): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  const entry = t.entries.find(e => e.player === player && !e.dropped);
  if (!entry) return refuse(409, 'You are not registered');
  if (t.status === 'registration') {
    return save({ ...t, entries: t.entries.filter(e => e !== entry) });
  }
  if (t.status !== 'running') return refuse(409, 'The tournament is over');
  const matches = t.matches.map((m): TournamentMatch => {
    if (m.state === 'done' || (m.a !== player && m.b !== player)) return m;
    return { ...m, state: 'done', winner: m.a === player ? m.b : m.a };
  });
  return save({ ...t, entries: t.entries.map(e => (e === entry ? { ...e, dropped: true } : e)), matches });
}

/** The players still in the event, as swiss pairing input. */
export function swissPlayers(t: Tournament, ratings: ReadonlyMap<string, number>): SwissPlayer[] {
  return t.entries.filter(e => !e.dropped).map(e => ({ name: e.player, rating: ratings.get(e.player.toLowerCase()) ?? null }));
}

/** Turn swiss pairings into stored matches; a bye is done at once. */
function toMatches(pairings: readonly SwissMatch[]): TournamentMatch[] {
  return pairings.map(m => (m.b === null
    ? { ...m, winner: m.a, gameId: null, state: 'done' as const }
    : { ...m, gameId: null, state: 'pending' as const }));
}

/** Start the event: fix the rounds, set round 1 and pair it. */
export function startTournament(id: string, ratings: ReadonlyMap<string, number> = new Map()): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  if (t.status !== 'registration') return refuse(409, 'The tournament has already started or ended');
  const n = t.entries.length;
  if (n < MIN_PLAYERS) return refuse(409, `At least ${MIN_PLAYERS} players are needed to start`);
  const rounds = Math.min(t.rounds > 0 ? t.rounds : defaultRounds(n), maxRoundsFor(n));
  const matches = toMatches(pairRound(swissPlayers(t, ratings), [], 1));
  return save({ ...t, status: 'running', rounds, currentRound: 1, matches });
}

/** Cancel an event that is open or running. */
export function cancelTournament(id: string): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  if (t.status !== 'registration' && t.status !== 'running') return refuse(409, 'The tournament is already over');
  return save({ ...t, status: 'cancelled' });
}

/** The tournaments that lock `player`'s decks, as `{ deckId, tournament }` pairs. */
export function lockedDecks(player: string): { deckId: string; tournamentName: string }[] {
  const locked: { deckId: string; tournamentName: string }[] = [];
  for (const t of listTournaments()) {
    if (t.status !== 'registration' && t.status !== 'running') continue;
    for (const e of t.entries) {
      if (e.player === player) locked.push({ deckId: e.deck.id, tournamentName: t.name });
    }
  }
  return locked;
}

/** Ids of the decks `player` has locked in open or running tournaments. */
export function lockedDeckIds(player: string): string[] {
  return lockedDecks(player).map(l => l.deckId);
}

/** The name of the tournament that locks `deckId` for `player`, or null. */
export function deckLockedBy(player: string, deckId: string): string | null {
  const norm = (s: string): string => s.replace(/[^a-z0-9-]/g, '-');
  return lockedDecks(player).find(l => norm(l.deckId) === norm(deckId))?.tournamentName ?? null;
}

/** What {@link advanceIfRoundComplete} did. */
export type AdvanceOutcome = 'none' | 'round' | 'finished';

function matchOf(t: Tournament, round: number, a: string): TournamentMatch | undefined {
  return t.matches.find(m => m.round === round && m.a === a);
}

function replaceMatch(t: Tournament, match: TournamentMatch, next: TournamentMatch): Tournament {
  return { ...t, matches: t.matches.map(m => (m === match ? next : m)) };
}

/** Mark a pending match of the current round as played in game `gameId`. */
export function markMatchPlaying(id: string, round: number, a: string, gameId: string): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  if (t.status !== 'running' || round !== t.currentRound) return refuse(409, 'That round is not being played');
  const match = matchOf(t, round, a);
  if (!match || match.b === null) return refuse(404, 'Match not found');
  if (match.state !== 'pending') return refuse(409, 'The match has already been started');
  const { note: _note, ...rest } = match;
  return save(replaceMatch(t, match, { ...rest, state: 'playing', gameId }));
}

/**
 * Record the end of the game `gameId` of a match: `winner` makes it done;
 * without one (no record, no winner) the match is pending again with the note
 * `no result`. A match that is no longer playing that game is left alone.
 */
export function finishMatchGame(id: string, round: number, a: string, gameId: string, winner: string | null): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  const match = matchOf(t, round, a);
  if (!match || match.b === null) return refuse(404, 'Match not found');
  if (match.state !== 'playing' || match.gameId !== gameId) return refuse(409, 'The match is not being played in that game');
  if (winner !== null && winner !== match.a && winner !== match.b) return refuse(400, 'The winner is not in the match');
  const next: TournamentMatch = winner === null
    ? { ...match, state: 'pending', gameId: null, note: 'no result' }
    : { ...match, state: 'done', winner };
  return save(replaceMatch(t, match, next));
}

/**
 * Admin override: set the winner of a match by hand (forfeit, no-show). The
 * match must not be done already unless `force`.
 */
export function setMatchResult(id: string, round: number, a: string, winner: string, force = false): TournamentResult {
  const t = getTournament(id);
  if (!t) return NOT_FOUND;
  if (t.status !== 'running') return refuse(409, 'The tournament is not running');
  const match = matchOf(t, round, a);
  if (!match || match.b === null) return refuse(404, 'Match not found');
  if (winner !== match.a && winner !== match.b) return refuse(400, 'The winner must be one of the players of the match');
  if (match.state === 'done' && !force) return refuse(409, 'The match already has a result');
  const { note: _note, ...rest } = match;
  return save(replaceMatch(t, match, { ...rest, state: 'done', winner }));
}

/**
 * If every match of the current round is done, pair the next round, or finish
 * the event after the last one. Rounds made only of byes are passed through.
 * Dropped players are not paired.
 */
export function advanceIfRoundComplete(
  id: string,
  ratings: ReadonlyMap<string, number> = new Map(),
): { outcome: AdvanceOutcome; tournament: Tournament | null } {
  let t = getTournament(id);
  let outcome: AdvanceOutcome = 'none';
  while (t && t.status === 'running') {
    const current = t.currentRound;
    const round = t.matches.filter(m => m.round === current);
    if (round.some(m => m.state !== 'done')) break;
    if (t.currentRound >= t.rounds) {
      const res = save({ ...t, status: 'finished' });
      t = res.ok ? res.tournament : t;
      outcome = 'finished';
      break;
    }
    const next = t.currentRound + 1;
    const pairings = pairRound(swissPlayers(t, ratings), t.matches, next);
    const res = save({ ...t, currentRound: next, matches: [...t.matches, ...toMatches(pairings)] });
    t = res.ok ? res.tournament : t;
    outcome = 'round';
  }
  return { outcome, tournament: t };
}
