/**
 * @module lobby/lobby
 *
 * Manages online player presence and the challenge/accept flow.
 * Each authenticated player has a WebSocket connection to the lobby.
 * The lobby tracks who is online, routes challenges, and triggers
 * game launches when both players agree.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type WebSocket from 'ws';
import type { DeckList, ScenarioDefinition } from '@meccg/shared';
import { getScenario } from '@meccg/shared';
import { recordPuzzleResult } from '../puzzles/puzzle-store.js';
import type { GameStartingMessage, LobbyClientMessage, LobbyServerMessage } from './protocol.js';
import { killGame, launchGame } from '../games/launcher.js';
import type { LaunchOptions, LaunchResult } from '../games/launcher.js';
import { resolveModelFile } from '../games/models.js';
import { signGameToken } from '../auth/jwt.js';
import { writeJson } from '../json-store.js';
import { lobbyLog } from '../lobby-log.js';
import { getDisplayName, getCredits, findOwnDeckById, findDeckById, listCatalogDecks } from '../players/store.js';
import { AI_SEALED_DECK, aiGameProblem, aiSealedSeat, hasSealedDeckSelected, isAiSealedDeckId, pairPlayers, sealedPoolsOf } from '../sealed/play.js';
import { mailNotification } from '../mail/store.js';
import { modularAgentSpec } from '../runtime-config.js';
import { findFinishedGame, loadGameRecord } from '../games/scoreboard.js';
import { loadRatings } from '../games/ratings.js';
import { emitEvent, neutralError, reportError } from '../telemetry.js';
import { isOversizedMessageError } from '@meccg/game-server';
import {
  advanceIfRoundComplete, finishMatchGame, getTournament, markMatchPlaying,
  type Tournament, type TournamentMatch,
} from '../tournaments/store.js';

/**
 * Sim agent spec for the "Play vs MC-AI" button.
 *
 * A server-side constant rather than a protocol field on purpose: the spec
 * becomes argv of a spawned process, and a client-supplied one could name an
 * arbitrary weights file via `bc:<path>`. The `ms` budget bounds wall-clock
 * per decision so a search cannot stall a human's game; `turns=3` is the
 * shortest horizon measured to separate candidates at all (a 1-turn horizon
 * leaves almost every decision tied at 0).
 *
 * Promoted from its trial run 2026-07-28: measured on challenge decks a/b,
 * this agent beats the heuristic by +152 Elo [+59, +273] at 8 rollouts and
 * +352 [+228, +672] at 16, and beats the strongest trained policy by +149
 * [+39, +301]. It is the strongest opponent available and, unlike the
 * determinizing tree search, converts extra budget into strength — see
 * `specs/2026-07-28-parallel-monte-carlo.md` for scaling it across cores.
 *
 * Interactive play is latency-bound: the 2 s budget stays fixed and
 * `jobs=<cores−2>` buys more rollout rounds inside it, i.e. a stronger
 * opponent at unchanged pacing. Two cores are left for the game-server
 * process itself and the rest of the box. Batch harnesses must keep the
 * default `jobs=1` and parallelize across games via SIM_JOBS instead —
 * per-decision fan-out under SIM_JOBS would oversubscribe the machine.
 *
 * `candidates=4`, narrowed from 6 on 2026-08-02. At a fixed budget of 16
 * playouts the split between width and samples is flat: `2x8` gates at
 * −27 Elo [−96, +40] and `8x2` at −14 [−71, +41] against the `4x4`
 * reference, both spanning zero over 100 games each, and only the
 * degenerate `1x16` is genuinely worse at −154 [−255, −73]. Four is inside
 * that flat range, so it costs no measured strength — and under a *time*
 * budget a cheaper round is the point, because more rounds then fit inside
 * the same 2 s.
 *
 * Deliberately not pinned to an explicit `rollouts`: in time-budget mode
 * that becomes a round *cap* (`TIME_MODE_ROUND_CAP` in `agents/mc-agent`),
 * which would end the search early and leave most of the budget unspent.
 * The horizon stays at 3 — the sweep above held `turns=1` throughout, so it
 * says nothing about the horizon this spec uses.
 */
const MC_AGENT_SPEC = `mc:jobs=${Math.max(1, os.cpus().length - 2)}/ms=2000/turns=3/candidates=4`;

/*
 * The "Play vs Modular AI" button plays Heuristics 2
 * (`specs/2026-07-27-heuristics-2-ai.md`) with the spec `modularAgentSpec()`
 * returns: `h2` unless the operator's `~/.meccg/config.json` names an `h2:`
 * spec with tunable overrides. Like {@link MC_AGENT_SPEC} it is never chosen
 * by a client — the spec becomes argv. It explains itself: every decision is
 * reproducible through `npm run explain -w @meccg/sim`.
 */

/** A server-managed AI opponent the lobby can seat (see {@link AI_OPPONENTS}). */
interface AiOpponent {
  /** Seat name: also the save key and the rejoin key, so each AI needs its own. */
  readonly name: string;
  /** Sim agent spec to launch it with; absent for the default (heuristic) client or a model-driven one. */
  readonly agentSpec?: () => string;
}

/**
 * The one table mapping each "Play vs X-AI" message to its AI seat name and
 * agent spec. A rejoin looks the seat name back up here, so relaunching
 * 'AI-MC' keeps the MC spec instead of silently seating the heuristic and
 * changing opponents mid-match. The Real-AI is identified by its model
 * (remembered per game), not by a spec.
 */
const AI_OPPONENTS = {
  'play-heuristic-ai': { name: 'AI-Heuristic' },
  'play-mc-ai': { name: 'AI-MC', agentSpec: () => MC_AGENT_SPEC },
  'play-modular-ai': { name: 'AI-Modular', agentSpec: modularAgentSpec },
  'play-real-ai': { name: 'AI-Real' },
} as const satisfies Record<string, AiOpponent>;

/**
 * `deckId` sentinel meaning "pick an approved catalog deck at random,
 * server-side" (see {@link PlayHeuristicAiMessage} and siblings in
 * `protocol.ts`). Never forwarded past {@link resolveAiDeckId}: the result of
 * the roll — not the sentinel — is what gets launched, remembered for
 * rejoin, and logged.
 */
const RANDOM_DECK_SENTINEL = 'random';

/** Outcome of resolving a client-supplied AI `deckId` (see {@link resolveAiDeckId}). */
type ResolvedAiDeck =
  | { readonly kind: 'catalog'; readonly id: string }
  | { readonly kind: 'custom'; readonly id: string; readonly deck: DeckList };

/**
 * Resolve a client-supplied AI `deckId` into either a catalog deck id
 * (unchanged) or a player-owned deck's content, ready for {@link launchGame}.
 *
 * - {@link RANDOM_DECK_SENTINEL} picks uniformly from the approved catalog
 *   right here — never re-resolved once picked. The concrete id this returns
 *   is what the caller must remember for rejoin ({@link ActiveGameInfo.aiDeckId})
 *   and is the only thing ever echoed back to the human's own socket:
 *   re-resolving 'random' on every rejoin would swap the AI's deck mid-match,
 *   and echoing the sentinel's *result* to the player who asked for a
 *   surprise would defeat the point of asking.
 * - Anything else is looked up first in `requestingPlayerName`'s own
 *   collection, then the shared catalog (mirroring `findDeckById`'s
 *   precedence, which already sanitizes the id against path traversal — see
 *   `players/store.ts`). A personal deck resolves to `kind: 'custom'` with
 *   its content, which the caller must forward to the AI client directly
 *   (`@meccg/sim`'s catalog-only `loadDeck` cannot see a personal deck); a
 *   catalog deck resolves to `kind: 'catalog'` unchanged, same as before this
 *   function existed.
 *
 * Returns null when the id names neither an approved catalog deck (for
 * 'random') nor any deck reachable by the requesting player.
 */
function resolveAiDeckId(deckId: string, requestingPlayerName: string): ResolvedAiDeck | null {
  if (deckId === RANDOM_DECK_SENTINEL) {
    const approved = listCatalogDecks().filter(d => d.approved === true);
    if (approved.length === 0) return null;
    const pick = approved[Math.floor(Math.random() * approved.length)];
    return { kind: 'catalog', id: pick.id };
  }
  const owned = findOwnDeckById(requestingPlayerName, deckId);
  if (owned) return { kind: 'custom', id: deckId, deck: owned };
  const deck = findDeckById(requestingPlayerName, deckId);
  return deck ? { kind: 'catalog', id: deckId } : null;
}

/** Connection info for an active game that a player can rejoin. */
interface ActiveGameInfo {
  readonly port: number;
  readonly token: string;
  readonly opponent: string;
  readonly opponentDisplayName: string;
  /** AI deck ID used for this game (only set for AI games), remembered for rejoin. */
  readonly aiDeckId?: string;
  /** Model file the Real-AI plays with (only set for Real-AI games), remembered for rejoin. */
  readonly aiModelFile?: string;
  /** Scenario games: the scenario being played, resent to the browser on a reconnect. */
  readonly scenario?: { readonly id: string; readonly title: string; readonly goal: string; readonly puzzle?: boolean };
}

/** A connected player in the lobby. */
interface OnlinePlayer {
  readonly name: string;
  ws: WebSocket;
  /** Set of player names who have sent us a challenge. */
  readonly pendingFrom: Set<string>;
  /** Whether this player is currently in a game. */
  inGame: boolean;
  /** Active game connection info, kept for rejoin after server restart. */
  activeGame: ActiveGameInfo | null;
  /**
   * Whether a `rejoin-game` launch is currently in flight for this player.
   * Guards against a duplicate `rejoin-game` message (e.g. a client retry
   * firing before the first game-server has finished spawning) launching a
   * second game-server process that restores the same save and races the
   * first one's actions.
   */
  rejoining: boolean;
}

/** An ongoing game (human-vs-human or vs an AI seat) that others can watch. */
interface WatchableGame {
  readonly port: number;
  readonly player1: string;
  readonly player2: string;
  /**
   * The game server's own game id — the name of its log file under
   * `~/.meccg/logs/games`. Carried so the Ask AI observer can open the right
   * log the moment it is told which game to attach to
   * (`specs/2026-08-17-ask-ai-observer.md`).
   */
  readonly gameId: string;
  /** When the game server was launched, ISO 8601. Orders "newest game". */
  readonly launchedAt: string;
}

/** The lobby state: tracks online players and pending challenges. */
const onlinePlayers = new Map<string, OnlinePlayer>();

/**
 * Games in progress, keyed by port — human-vs-human and AI games alike.
 * Every entry is broadcast as a "p1 vs. p2" row that non-participants can
 * watch; the game server seats any non-player join as a spectator, so an
 * AI seat needs no special handling.
 */
const watchableGames = new Map<number, WatchableGame>();

/**
 * Active-game info per player name, surviving lobby reconnects. The
 * OnlinePlayer entry doubles as the presence list and is deleted when the
 * lobby socket closes, which used to take `activeGame` with it: a
 * reconnecting client's 'rejoin-game' then relaunched a NEW game server
 * while the old one was still alive inside its idle-exit grace period,
 * and the lobby briefly listed the same game twice. Entries live exactly
 * as long as the game-server child process ({@link clearPlayerGame}).
 */
const activeGamesByName = new Map<string, ActiveGameInfo>();

/** Record `info` as `player`'s active game, both on the player and in {@link activeGamesByName}. */
function setActiveGame(player: OnlinePlayer, info: ActiveGameInfo): void {
  player.activeGame = info;
  activeGamesByName.set(player.name, info);
}

/**
 * Clear a player's in-game state because the game on `port` ended. Looks
 * the player up by name — the OnlinePlayer captured at launch may have
 * been replaced by a lobby reconnect — and does nothing if the player has
 * already moved on to a newer game: during a relaunch the old server's
 * exit arrives after the new game started, and must not clobber it.
 */
function clearPlayerGame(name: string, port: number): void {
  const stored = activeGamesByName.get(name);
  if (stored?.port === port) activeGamesByName.delete(name);
  const current = onlinePlayers.get(name);
  if (!current) return;
  if (stored?.port === port || current.activeGame?.port === port) {
    current.inGame = false;
    current.activeGame = null;
    current.pendingFrom.clear();
  }
}

/**
 * Kill a still-running game server that is being replaced, forgetting its
 * players' active-game entries up front so its exit callback (which runs
 * concurrently with the replacement launch) cannot clobber the new game's
 * state. Resolves once the old process has exited — and its final
 * autosave has been written — so callers can safely launch or delete
 * saves afterwards.
 */
async function killLingeringGame(port: number): Promise<void> {
  const game = watchableGames.get(port);
  if (game) {
    for (const n of [game.player1, game.player2]) {
      if (activeGamesByName.get(n)?.port === port) activeGamesByName.delete(n);
    }
  }
  await killGame(port);
}

/** Send a typed message to a WebSocket. */
function send(ws: WebSocket, msg: LobbyServerMessage): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

/** Send a typed message to every online player. */
function broadcastToOnline(msg: LobbyServerMessage): void {
  for (const p of onlinePlayers.values()) {
    send(p.ws, msg);
  }
}

/** Broadcast the current online player list and games in progress to everyone. */
export function broadcastPlayerList(): void {
  const players = Array.from(onlinePlayers.values()).map(p => ({
    name: p.name,
    displayName: getDisplayName(p.name),
    credits: getCredits(p.name),
    inGame: p.inGame,
    sealed: hasSealedDeckSelected(p.name),
  }));
  const games = Array.from(watchableGames.values()).map(g => ({
    port: g.port,
    player1: g.player1,
    player1DisplayName: getDisplayName(g.player1),
    player2: g.player2,
    player2DisplayName: getDisplayName(g.player2),
  }));
  broadcastToOnline({ type: 'online-players', players, games });
}

/**
 * Cancel every pending challenge that involves `name` because they are entering
 * a game — both challenges they sent (they are in other players' `pendingFrom`)
 * and challenges they received (`name`'s own `pendingFrom`). Any player whose
 * incoming-challenge prompt names `name` is told to dismiss it. Callers should
 * mark `name` as in-game and re-broadcast the player list afterwards so the
 * challenger's stale "Sent" button clears too.
 */
function cancelChallengesInvolving(name: string): void {
  // Outgoing: `name` challenged others — remove it from their pendingFrom and
  // dismiss the prompt they were shown.
  for (const other of onlinePlayers.values()) {
    if (other.name === name) continue;
    if (other.pendingFrom.delete(name)) {
      send(other.ws, { type: 'challenge-cancelled', from: name });
    }
  }
  // Incoming: others challenged `name` — drop those; `name`'s lobby prompt is
  // hidden behind the game screen, so no notification is needed.
  const player = onlinePlayers.get(name);
  if (player) player.pendingFrom.clear();
}

/** Send a typed message to a specific player if they are online. Silently drops if offline. */
/**
 * What an Ask AI observer needs to attach to a game
 * (`specs/2026-08-17-ask-ai-observer.md`).
 */
export interface ObserverTarget {
  readonly port: number;
  readonly gameId: string;
  readonly player1: string;
  readonly player2: string;
  readonly launchedAt: string;
  /** Join token, signed for the observer's own name. */
  readonly token: string;
}

/**
 * The most recently launched game an observer could attach to, or null when
 * there is none. With `since`, only games launched after that instant count —
 * which is how `bin/observe --new` waits for the next game instead of
 * attaching to the one already running.
 *
 * The token mirrors the spectator token (`watch-<port>`): the game server checks
 * only that a token's subject matches the joining name, since a non-player
 * connection has no seat to protect.
 */
export function newestObserverTarget(observerName: string, since?: string): ObserverTarget | null {
  const cutoff = since === undefined ? null : Date.parse(since);
  let newest: WatchableGame | null = null;
  for (const game of watchableGames.values()) {
    if (cutoff !== null && !(Date.parse(game.launchedAt) > cutoff)) continue;
    if (!newest || game.launchedAt > newest.launchedAt) newest = game;
  }
  if (!newest) return null;
  return {
    port: newest.port,
    gameId: newest.gameId,
    player1: newest.player1,
    player2: newest.player2,
    launchedAt: newest.launchedAt,
    token: signGameToken(observerName, `observe-${newest.port}`),
  };
}

/** A player's own game currently in progress, as surfaced on the "My Games" page. */
export interface OwnActiveGame {
  readonly opponent: string;
  readonly opponentDisplayName: string;
  /** The game server's own game id, when the game is registered as watchable. */
  readonly gameId: string | null;
}

/**
 * The named player's own game in progress, or null if they are not
 * currently in one. Mirrors the internal use of {@link activeGamesByName} at
 * connection-restore time; `gameId` comes from {@link watchableGames}, keyed
 * by the same port, since {@link ActiveGameInfo} does not carry it.
 */
export function getOwnActiveGame(name: string): OwnActiveGame | null {
  const info = activeGamesByName.get(name);
  // Scenario games are practice positions: never listed under "My Games".
  if (!info || info.scenario) return null;
  return {
    opponent: info.opponent,
    opponentDisplayName: info.opponentDisplayName,
    gameId: watchableGames.get(info.port)?.gameId ?? null,
  };
}

/**
 * Whether the named player has a game server running, scenario games
 * included. Account deletion refuses while one does: the game's record would
 * be written for an account that no longer exists.
 */
export function isPlayerInGame(name: string): boolean {
  const key = name.toLowerCase();
  return [...activeGamesByName.keys()].some(n => n.toLowerCase() === key);
}

/**
 * Remove a deleted account from the lobby: cancel every challenge involving
 * it, drop it from presence and close its socket, then re-broadcast the
 * player list. Revoking its session tokens is the caller's job
 * (`auth/session.ts`), so the client cannot simply reconnect.
 */
export function evictPlayer(name: string): void {
  const key = name.toLowerCase();
  for (const player of [...onlinePlayers.values()]) {
    if (player.name.toLowerCase() !== key) continue;
    cancelChallengesInvolving(player.name);
    onlinePlayers.delete(player.name);
    player.ws.close();
  }
  for (const other of onlinePlayers.values()) {
    for (const from of [...other.pendingFrom]) {
      if (from.toLowerCase() === key) other.pendingFrom.delete(from);
    }
  }
  lobbyLog.log('evict', { name, online: onlinePlayers.size });
  broadcastPlayerList();
}

export function notifyPlayer(name: string, msg: LobbyServerMessage): void {
  const player = onlinePlayers.get(name);
  if (player) {
    send(player.ws, msg);
  }
}

/** Send a system notification to all online players. */
export function broadcastNotification(message: string): void {
  broadcastToOnline({ type: 'system-notification', message });
}

/** Tell all connected clients to reload the page. Used during controlled reboot. */
export function broadcastForceReload(): void {
  broadcastToOnline({ type: 'force-reload' });
}

/** Register a new player connection in the lobby. */
export function playerConnected(name: string, ws: WebSocket): void {
  // If already connected (e.g. page refresh), update the WS but preserve game state
  const existing = onlinePlayers.get(name);
  if (existing) {
    // Point the entry at the new socket BEFORE closing the old one. The old
    // socket's 'close' handler guards on `current.ws === ws(old)` before
    // removing the player; if `close()` were to fire that handler
    // synchronously (an already-closing socket) while `existing.ws` still
    // held the old socket, the reconnecting player would be deleted from
    // presence. Reassigning first makes the guard fail for the old socket
    // regardless of when its close event fires.
    const oldWs = existing.ws;
    existing.ws = ws;
    oldWs.close();
  }

  // A fresh connection may belong to a player whose game server is still
  // running (the lobby socket dropped — e.g. a proxy idle timeout — while
  // the game lived on): restore the active game so 'rejoin-game' reconnects
  // to it instead of launching a duplicate server.
  const restored = activeGamesByName.get(name) ?? null;
  const player: OnlinePlayer = existing ?? { name, ws, pendingFrom: new Set(), inGame: restored !== null, activeGame: restored, rejoining: false };
  if (!existing) onlinePlayers.set(name, player);
  lobbyLog.log('connect', { name, online: onlinePlayers.size });
  broadcastPlayerList();

  // Mail that arrived while the player was offline produced no live
  // mail-notification, so seed the client's unread badge on connect.
  send(ws, mailNotification(name));

  ws.on('message', (raw: Buffer) => {
    try {
      const msg = JSON.parse(raw.toString()) as LobbyClientMessage;
      handleMessage(name, msg);
    } catch {
      // expected-input: a malformed lobby message is invalid user input, not a crash.
      send(ws, { type: 'error', message: 'Invalid message format' });
    }
  });

  ws.on('error', (err) => {
    // expected-input: `ws` closes a connection that sends a message over
    // maxPayload with code 1009 itself; that is client input, not a crash.
    if (isOversizedMessageError(err)) return;
    reportError(err, 'lobby-ws');
  });

  ws.on('close', () => {
    // Only remove if this is still the current connection for this player
    const current = onlinePlayers.get(name);
    if (current && current.ws === ws) {
      onlinePlayers.delete(name);
      lobbyLog.log('disconnect', { name, online: onlinePlayers.size });
      broadcastPlayerList();
    }
  });
}

/** Handle a message from a connected player. */
function handleMessage(fromName: string, msg: LobbyClientMessage): void {
  const from = onlinePlayers.get(fromName);
  if (!from) return;

  switch (msg.type) {
    case 'challenge': {
      const target = onlinePlayers.get(msg.opponentName);
      if (!target) {
        send(from.ws, { type: 'error', message: `${msg.opponentName} is not online` });
        return;
      }
      if (target.inGame) {
        send(from.ws, { type: 'error', message: `${msg.opponentName} is already in a game` });
        return;
      }
      if (msg.opponentName === fromName) {
        send(from.ws, { type: 'error', message: 'You cannot challenge yourself' });
        return;
      }
      const refusal = pairingProblem(from, target);
      if (refusal) {
        send(from.ws, { type: 'error', message: refusal });
        send(from.ws, { type: 'challenge-declined', by: target.name, byDisplayName: getDisplayName(target.name) });
        return;
      }
      target.pendingFrom.add(fromName);
      send(target.ws, { type: 'challenge-received', from: fromName, fromDisplayName: getDisplayName(fromName) });
      break;
    }

    case 'accept-challenge': {
      if (!from.pendingFrom.has(msg.from)) {
        send(from.ws, { type: 'error', message: 'No pending challenge from that player' });
        return;
      }
      from.pendingFrom.delete(msg.from);
      const challenger = onlinePlayers.get(msg.from);
      if (!challenger) {
        send(from.ws, { type: 'error', message: `${msg.from} is no longer online` });
        return;
      }
      // Either player may have selected another deck since the challenge.
      const refusal = pairingProblem(challenger, from);
      if (refusal) {
        send(from.ws, { type: 'error', message: refusal });
        send(challenger.ws, { type: 'error', message: refusal });
        send(challenger.ws, { type: 'challenge-declined', by: fromName, byDisplayName: getDisplayName(fromName) });
        return;
      }
      void startGame(challenger, from);
      break;
    }

    case 'decline-challenge': {
      from.pendingFrom.delete(msg.from);
      const challenger = onlinePlayers.get(msg.from);
      if (challenger) {
        send(challenger.ws, { type: 'challenge-declined', by: fromName, byDisplayName: getDisplayName(fromName) });
      }
      break;
    }

    case 'cancel-challenge': {
      // Withdraw a challenge `fromName` sent to `msg.opponentName`: drop it from
      // the target's pending set and dismiss the prompt they were shown.
      const target = onlinePlayers.get(msg.opponentName);
      if (target && target.pendingFrom.delete(fromName)) {
        send(target.ws, { type: 'challenge-cancelled', from: fromName });
      }
      break;
    }

    case 'play-heuristic-ai':
    case 'play-mc-ai':
    case 'play-modular-ai':
    case 'play-real-ai':
    case 'play-pseudo-ai': {
      if (from.inGame) {
        send(from.ws, { type: 'error', message: 'You are already in a game' });
        return;
      }
      const aiName = msg.type === 'play-pseudo-ai' ? 'AI-Pseudo' : AI_OPPONENTS[msg.type].name;
      const refusal = hasSave(fromName, aiName) ? null
        : msg.type === 'play-pseudo-ai' && hasSealedDeckSelected(fromName)
          ? 'A sealed deck cannot be played against the Pseudo-AI.'
          : aiGameProblem(fromName, msg.deckId ?? '');
      if (refusal) {
        send(from.ws, { type: 'error', message: refusal });
        return;
      }
      if (msg.type === 'play-pseudo-ai') void startPseudoAiGame(from, msg.deckId);
      else {
        const modelFile = msg.type === 'play-real-ai' ? msg.model : undefined;
        void startAiGame(from, AI_OPPONENTS[msg.type], msg.deckId, modelFile);
      }
      break;
    }

    case 'play-tutorial': {
      // A still-live Mentor game (e.g. an abandoned tab's session inside
      // its idle-exit grace period) must not block a fresh start; any
      // other live game does.
      const lingeringMentorPort = from.activeGame?.opponent === 'Mentor' ? from.activeGame.port : null;
      if (from.inGame && lingeringMentorPort === null) {
        send(from.ws, { type: 'error', message: 'You are already in a game' });
        return;
      }
      from.inGame = false;
      from.activeGame = null;
      void (async () => {
        // Kill the lingering Mentor server BEFORE deleting the saves: it
        // writes a final autosave on SIGTERM, which would otherwise land
        // after the delete and resurrect the run the player just dropped.
        if (lingeringMentorPort !== null) await killLingeringGame(lingeringMentorPort);
        // The Start button always begins a fresh run at step 1: drop any
        // autosaved mid-tutorial progress. Only the reload/rejoin flow
        // ('rejoin-game' with the Mentor) resumes a saved tutorial.
        deleteSaveFiles(from.name, 'mentor');
        await startTutorialGame(from);
      })();
      break;
    }

    case 'play-scenario': {
      const scenario = typeof msg.scenarioId === 'string' ? getScenario(msg.scenarioId) : undefined;
      if (!scenario) {
        send(from.ws, { type: 'error', message: 'Unknown scenario' });
        return;
      }
      // A still-live scenario game of this player's own (an abandoned tab)
      // must not block a fresh start; any other live game does.
      const lingeringScenarioPort = from.activeGame?.scenario ? from.activeGame.port : null;
      if (from.inGame && lingeringScenarioPort === null) {
        send(from.ws, { type: 'error', message: 'You are already in a game' });
        return;
      }
      from.inGame = false;
      from.activeGame = null;
      void (async () => {
        if (lingeringScenarioPort !== null) await killLingeringGame(lingeringScenarioPort);
        await startScenarioGame(from, scenario);
      })();
      break;
    }

    case 'watch-game': {
      const game = watchableGames.get(msg.port);
      if (!game) {
        send(from.ws, { type: 'error', message: 'That game is no longer in progress' });
        return;
      }
      // A player of the game cannot "watch" it: joining the game server with
      // their own name would replace their real player connection.
      if (game.player1 === fromName || game.player2 === fromName) {
        send(from.ws, { type: 'error', message: 'You are a player in that game' });
        return;
      }
      // The game server authenticates spectators by the same JWT as players
      // (token.sub must equal the join name); it does not check the game id,
      // so any valid id works. The watcher's name is not one of the two
      // players, so the server seats them as a spectator.
      const token = signGameToken(fromName, `watch-${game.port}`);
      lobbyLog.log('watch-game', { watcher: fromName, port: game.port, player1: game.player1, player2: game.player2 });
      send(from.ws, {
        type: 'game-watching',
        port: game.port,
        token,
        player1DisplayName: getDisplayName(game.player1),
        player2DisplayName: getDisplayName(game.player2),
      });
      break;
    }

    case 'rejoin-game': {
      // The field comes straight off the socket; a missing or non-string
      // opponent would otherwise throw from startsWith below.
      const opponentName = (msg as { opponent?: unknown }).opponent;
      if (typeof opponentName !== 'string' || opponentName === '') {
        send(from.ws, { type: 'error', message: 'Invalid message format' });
        return;
      }
      const isAi = opponentName.startsWith('AI-');

      // If a live game against this opponent is already known — the server
      // survived while only the client's sockets dropped, or the opponent
      // already relaunched one that includes us — send back the stored
      // connection info instead of launching another server.
      if (from.activeGame && from.activeGame.opponent === opponentName) {
        lobbyLog.log('rejoin-existing', { name: fromName, opponent: opponentName });
        send(from.ws, { type: 'game-starting', ...from.activeGame });
        break;
      }

      // Scenario games are never saved, so there is nothing to rejoin once the
      // server is gone. 'Opponent' is the reserved passive scenario seat; a live
      // scenario was answered above, so reaching here means no live server.
      if (opponentName === 'Opponent' || from.activeGame?.scenario) {
        send(from.ws, { type: 'error', message: 'Scenario games cannot be rejoined; start the scenario again' });
        break;
      }

      // A relaunch is already in flight for this player (e.g. the client's
      // rejoin-retry timer fired again before the first game-server finished
      // spawning). Launching a second one would leave two live game-server
      // processes restoring the same save and racing each other's actions —
      // the AI seat then looks like it is fighting itself (e.g. transferring
      // an item back and forth forever). Drop the duplicate instead; the
      // in-flight launch will answer with 'game-starting' when it is done.
      if (from.rejoining) {
        lobbyLog.log('rejoin-ignored', { name: fromName, opponent: opponentName, reason: 'launch already in progress' });
        break;
      }

      // The OPPONENT'S relaunch may equally be in flight: when a
      // human-vs-human game server crashes, both clients' sockets close at
      // once and both send a symmetric rejoin within milliseconds. The
      // per-player guards above all pass for the second arrival (the first
      // launch has not yet stored anyone's activeGame), so without this
      // check both rejoins launched a server each — two processes restoring
      // the same save and racing each other's autosaves. Drop the duplicate:
      // if the in-flight launch includes us, startGame answers both seats
      // with 'game-starting' when it lands; if it turns out to be a game
      // with someone else, the client's retry timer re-asks and then gets
      // the "already in another game" answer above.
      const opponentPlayer = isAi || opponentName === 'Mentor' ? undefined : onlinePlayers.get(opponentName);
      if (opponentPlayer?.rejoining) {
        lobbyLog.log('rejoin-ignored', { name: fromName, opponent: opponentName, reason: 'opponent relaunch already in progress' });
        break;
      }

      // Capture AI deck and model before clearing state, so the rejoin can reuse them
      const storedAiDeckId = from.activeGame?.aiDeckId;
      const storedAiModelFile = from.activeGame?.aiModelFile;

      // The Real-AI is identified by its model rather than by a spec, so it
      // needs the same treatment as the spec agents below. Without a
      // remembered model there is nothing to relaunch: seating the heuristic
      // would swap the opponent and move the game onto a different save key,
      // so refuse instead.
      if (opponentName === 'AI-Real' && storedAiModelFile === undefined) {
        send(from.ws, { type: 'error', message: 'Cannot rejoin: the Real-AI model for this game is no longer known' });
        return;
      }

      // A human opponent must exist and be free before anything is torn down.
      let humanOpponent: OnlinePlayer | undefined;
      if (opponentName !== 'Mentor' && !isAi) {
        humanOpponent = onlinePlayers.get(opponentName);
        if (!humanOpponent) {
          send(from.ws, { type: 'error', message: `${opponentName} is no longer online` });
          return;
        }
        if (humanOpponent.activeGame && humanOpponent.activeGame.opponent !== fromName) {
          send(from.ws, { type: 'error', message: `${opponentName} is already in another game` });
          return;
        }
        // A human rejoin only resumes a saved game (the game server
        // autosaves continuously, so a crash or dropped socket always leaves
        // one). Without a save this would force a fresh, unaccepted game on
        // the opponent and skip the challenge's deck checks.
        if (!hasSave(fromName, opponentName)) {
          send(from.ws, { type: 'error', message: `There is no saved game with ${opponentName} to resume; challenge them instead` });
          return;
        }
      }

      // A different game of ours may still be live (e.g. this client's
      // session predates a game started from another tab). It is being
      // abandoned, so kill it before launching: one player must never have
      // two live game servers — the stale one would linger in the
      // watchable-games list as a duplicate row.
      const lingering = activeGamesByName.get(fromName);

      // Clear stale inGame state from the dead game
      from.inGame = false;
      from.activeGame = null;
      from.rejoining = true;
      const clearRejoining = (): void => { from.rejoining = false; };

      const relaunch = async (): Promise<void> => {
        if (lingering) await killLingeringGame(lingering.port);
        if (opponentName === 'Mentor') {
          // Relaunch the tutorial server; it restores the autosaved tutorial
          // (state + script cursor) and resumes at the same step. The Mentor
          // seat is played server-side, so a normal rejoin would never seat.
          await startTutorialGame(from);
        } else if (opponentName === 'AI-Pseudo') {
          await startPseudoAiGame(from);
        } else if (isAi) {
          // Preserve which AI it was (see AI_OPPONENTS); an unknown name
          // falls back to the heuristic, as it always has.
          const ai: AiOpponent = Object.values(AI_OPPONENTS).find(a => a.name === opponentName)
            ?? AI_OPPONENTS['play-heuristic-ai'];
          await startAiGame(from, ai, storedAiDeckId, storedAiModelFile);
        } else {
          const opponent = humanOpponent!;
          opponent.inGame = false;
          opponent.activeGame = null;
          await startGame(from, opponent);
        }
      };
      void relaunch().finally(clearRejoining);
      break;
    }

    case 'start-tournament-match': {
      void startTournamentMatch(from, msg.tournamentId);
      break;
    }

    case 'stop-game': {
      // A rejoin relaunch is already tearing down/replacing this player's
      // game server — and has already cleared `activeGame` itself while it
      // does so — so this check must run before the activeGame check below,
      // or an in-flight relaunch would be misreported as "not in a game".
      // Racing our own kill against the relaunch's own kill could kill the
      // server the relaunch is simultaneously trying to reuse or replace.
      if (from.rejoining) {
        send(from.ws, { type: 'error', message: 'A game is already restarting' });
        return;
      }
      if (!from.activeGame) {
        send(from.ws, { type: 'error', message: 'You are not in a game' });
        return;
      }
      const { port, opponent } = from.activeGame;
      lobbyLog.log('stop-game', { name: fromName, port });
      // Clear synchronously, before awaiting the kill, so: (1) a duplicate
      // stop-game arriving before the kill resolves sees no active game and
      // is dropped rather than killing the process twice, and (2) the
      // broadcast below re-enables this player's "Play vs X" buttons right
      // away instead of after the (slower) process teardown.
      from.inGame = false;
      from.activeGame = null;
      from.pendingFrom.clear();
      broadcastPlayerList();
      void (async () => {
        // Kill the server BEFORE deleting the saves: it writes a final
        // autosave on shutdown, which would otherwise land after the
        // delete and resurrect the game the player just stopped — the
        // opponent's client auto-reconnects on socket-close and would
        // relaunch straight back into it (rejoin-game above).
        await killLingeringGame(port);
        deleteSaveFiles(fromName, opponent);
      })();
      break;
    }
  }
}

/**
 * Why two players cannot start a new game, or null. A saved game between them is
 * continued whatever decks they have selected now, so it is never refused.
 */
function pairingProblem(player1: OnlinePlayer, player2: OnlinePlayer): string | null {
  if (hasSave(player1.name, player2.name)) return null;
  const pairing = pairPlayers(player1.name, player2.name, getDisplayName);
  return pairing.ok ? null : pairing.error;
}

/** Launch a game between two players. */
async function startGame(player1: OnlinePlayer, player2: OnlinePlayer): Promise<void> {
  const sealedPools = sealedPoolsOf(player1.name, player2.name);
  await launchManagedGame(player1, player2, sealedPools && { sealedPools }, { errorContext: 'game-start', kind: 'human' });
}

/** The deck each player of a tournament match is registered with, by player name. */
function lockedDecksOf(t: Tournament, match: TournamentMatch): Record<string, DeckList> | null {
  const deckA = t.entries.find(e => e.player === match.a)?.deck;
  const deckB = t.entries.find(e => e.player === match.b)?.deck;
  return deckA && deckB && match.b ? { [match.a]: deckA, [match.b]: deckB } : null;
}

/** Who won a game ended just now, if the game server recorded a winner of this match. */
function winnerOfMatchGame(match: TournamentMatch, gameId: string, launchedAt: Date): string | null {
  const record = loadGameRecord(gameId) ?? (match.b ? findFinishedGame(match.a, match.b, launchedAt) : null);
  const winner = record?.winner;
  return winner === match.a || winner === match.b ? winner : null;
}

/** Scoreboard Elo of constructed games by lowercase player name, for pairing tie-breaks. */
function constructedRatings(): Map<string, number> {
  return new Map([...loadRatings('constructed')].map(([name, r]) => [name, r.rating]));
}

/**
 * Pair the next round or finish the event when the current round is complete,
 * tell the players and log it. Call after any change to a match result.
 */
export function advanceTournament(id: string): void {
  const { outcome, tournament } = advanceIfRoundComplete(id, constructedRatings());
  if (!tournament || outcome === 'none') return;
  if (outcome === 'finished') {
    lobbyLog.log('tournament-finished', { tournament: id });
    emitEvent('tournament.finished', { 'tournament.id': id, 'tournament.rounds': tournament.rounds });
    return;
  }
  lobbyLog.log('tournament-round', { tournament: id, round: tournament.currentRound });
  for (const m of tournament.matches.filter(x => x.round === tournament.currentRound)) {
    for (const [player, opponent] of [[m.a, m.b], ...(m.b ? [[m.b, m.a]] : [])] as [string, string | null][]) {
      notifyPlayer(player, {
        type: 'tournament-round-ready', tournamentId: id, tournamentName: tournament.name,
        round: tournament.currentRound, opponent,
      });
    }
  }
}

/** Start the pending match of `player` in the current round of a running tournament. */
async function startTournamentMatch(player: OnlinePlayer, tournamentId: string): Promise<void> {
  const fail = (message: string): void => send(player.ws, { type: 'error', message });
  const t = typeof tournamentId === 'string' ? getTournament(tournamentId) : null;
  if (!t || t.status !== 'running') { fail('That tournament is not running'); return; }
  const match = t.matches.find(m => m.round === t.currentRound && m.b !== null && (m.a === player.name || m.b === player.name));
  if (!match || match.b === null) { fail('You have no match to play in this round'); return; }
  if (match.state !== 'pending') { fail('Your match has already been started or is finished'); return; }
  if (player.inGame) { fail('You are already in a game'); return; }
  const opponentName = match.a === player.name ? match.b : match.a;
  const opponent = onlinePlayers.get(opponentName);
  if (!opponent || opponent.inGame) { fail('Your opponent is not online'); return; }
  const lockedDecks = lockedDecksOf(t, match);
  if (!lockedDecks) { fail('The registered decks of this match are missing'); return; }
  const [first, second] = match.a === player.name ? [player, opponent] : [opponent, player];
  const launchedAt = new Date();
  let gameId = '';
  const registered = (name: string): string | undefined => lockedDecks[name]?.id;
  await launchManagedGame(first, second, { lockedDecks }, {
    errorContext: 'tournament-match-start',
    kind: 'tournament',
    logFields: { tournament: true },
    seatExtra: (seat) => ({ deckId: registered(seat === 0 ? first.name : second.name) }),
    onLaunched: (result) => {
      gameId = result.gameId;
      try {
        const marked = markMatchPlaying(t.id, match.round, match.a, result.gameId);
        lobbyLog.log('tournament-match-start', {
          tournament: t.id, round: match.round, player1: match.a, player2: match.b, game: result.gameId, ok: marked.ok,
        });
      } catch (err) {
        reportError(err, 'startTournamentMatch');
        lobbyLog.log('error', { context: 'tournament-match-start', error: String(err) });
      }
    },
    onGameEnd: () => {
      try {
        const winner = winnerOfMatchGame(match, gameId, launchedAt);
        const res = finishMatchGame(t.id, match.round, match.a, gameId, winner);
        lobbyLog.log('tournament-match-end', { tournament: t.id, round: match.round, player1: match.a, winner, ok: res.ok });
        advanceTournament(t.id);
      } catch (err) {
        reportError(err, 'startTournamentMatch');
        lobbyLog.log('error', { context: 'tournament-match-end', error: String(err) });
      }
    },
  });
}

/** Per-variant details for a game launch (see {@link launchManagedGame}). */
interface GameLaunchDetails {
  /**
   * Extra fields for the `game-start` log entry (inserted between the player
   * names and the port) and the `game-end` log entry.
   */
  logFields?: Record<string, boolean | string>;
  /** `context` value for the error log entry when the launch fails. */
  errorContext: string;
  /** Kind of game, reported in the business events. */
  kind: 'human' | 'ai' | 'pseudo-ai' | 'tutorial' | 'scenario' | 'tournament';
  /** Extra {@link ActiveGameInfo} fields remembered for rejoin (e.g. the AI deck). */
  gameInfoExtra?: Partial<ActiveGameInfo>;
  /** Extra fields for the `game-starting` message (e.g. the pseudo-AI token). */
  startingExtra?: (result: LaunchResult) => Partial<Omit<GameStartingMessage, 'type'>>;
  /** Extra fields for the `game-starting` message of one human seat (0 or 1). */
  seatExtra?: (seat: number) => Partial<Omit<GameStartingMessage, 'type'>>;
  /** Called once the game server is up, before the players are told. */
  onLaunched?: (result: LaunchResult) => void;
  /** Called when the game server exits, after the players are free again. */
  onGameEnd?: () => void;
}

/**
 * Shared skeleton for launching a game: `player1` against either a second
 * human or a server-managed opponent seat named by a string (AI, Mentor, or
 * pseudo-AI). Marks every human busy, launches the game server, records each
 * human's active game (seat `i` gets token `i`) and the watchable game, and
 * wires up the end-of-game cleanup.
 */
async function launchManagedGame(
  player1: OnlinePlayer,
  opponent: OnlinePlayer | string,
  launchOptions: LaunchOptions | undefined,
  { logFields = {}, errorContext, kind, gameInfoExtra, startingExtra, seatExtra, onLaunched, onGameEnd }: GameLaunchDetails,
): Promise<void> {
  const managedSeat = typeof opponent === 'string';
  const humans = managedSeat ? [player1] : [player1, opponent];
  const names = [player1.name, managedSeat ? opponent : opponent.name];
  const startedAt = Date.now();
  for (const human of humans) human.inGame = true;
  // Entering a game withdraws every challenge involving these players.
  for (const human of humans) cancelChallengesInvolving(human.name);

  try {
    const result = await launchGame(names[0], names[1], launchOptions);
    lobbyLog.log('game-start', { player1: names[0], player2: names[1], ...logFields, port: result.port });
    onLaunched?.(result);

    const gameInfos = humans.map((_, seat): ActiveGameInfo => ({
      port: result.port,
      token: result.tokens[seat],
      opponent: names[1 - seat],
      opponentDisplayName: managedSeat ? names[1 - seat] : getDisplayName(names[1 - seat]),
      ...gameInfoExtra,
    }));
    humans.forEach((human, seat) => setActiveGame(human, gameInfos[seat]));
    // Register the game so others can watch it — shown as a "player vs.
    // <opponent>" row instead of a Challenge button.
    watchableGames.set(result.port, {
      port: result.port,
      player1: names[0],
      player2: names[1],
      gameId: result.gameId,
      launchedAt: new Date().toISOString(),
    });

    // Built from named fields rather than `...gameInfo`: `gameInfoExtra` (the
    // AI's resolved deck id, its model file, ...) must stay server-side book-
    // keeping only. It used to be spread wholesale into this message — which
    // TypeScript's excess-property check does not catch on a spread — so a
    // 'random'-resolved AI deck id was handed straight back to the human's
    // own socket, defeating the point of asking for a surprise opponent.
    humans.forEach((human, seat) => {
      const { port, token, opponent: opponentName, opponentDisplayName } = gameInfos[seat];
      send(human.ws, {
        type: 'game-starting', port, token, opponent: opponentName, opponentDisplayName,
        ...startingExtra?.(result),
        ...seatExtra?.(seat),
      });
    });
    broadcastPlayerList();
    emitEvent('game.started', {
      'game.kind': kind,
      ...(kind === 'scenario' && typeof logFields.scenario === 'string' ? { 'scenario.id': logFields.scenario } : {}),
    });

    result.onEnd(() => {
      for (const human of humans) clearPlayerGame(human.name, result.port);
      watchableGames.delete(result.port);
      broadcastPlayerList();
      lobbyLog.log('game-end', { player1: names[0], player2: names[1], ...logFields });
      emitEvent('game.finished', { 'game.kind': kind, 'game.duration_s': Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) });
      onGameEnd?.();
    });
  } catch (err) {
    reportError(err, 'launchManagedGame');
    emitEvent('game.launch_failed', { 'game.kind': kind });
    lobbyLog.log('error', { context: errorContext, error: String(err) });
    for (const human of humans) {
      human.inGame = false;
      human.activeGame = null;
    }
    for (const human of humans) send(human.ws, { type: 'error', message: 'Failed to start game server' });
    broadcastPlayerList();
  }
}

/**
 * Launch a game against an AI opponent: the Heuristic-AI (rule-based
 * strategy) by default, a Real-AI when `modelFile` names a trained model
 * from the server's models directory, or any sim registry agent when
 * `ai` has an agent spec. The model argument is a bare file name validated
 * against the directory listing — never a client supplied path; the agent
 * spec is likewise only ever a server-side constant (see {@link AI_OPPONENTS}).
 */
async function startAiGame(
  player: OnlinePlayer,
  ai: AiOpponent,
  deckId?: string,
  modelFile?: string,
): Promise<void> {
  if (!deckId) {
    send(player.ws, { type: 'error', message: 'Select a deck for the AI before starting' });
    return;
  }
  const sealed = isAiSealedDeckId(deckId)
    ? aiSealedSeat(player.name, ai.name, deckId === AI_SEALED_DECK ? undefined : deckId) : null;
  const resolvedDeck: ResolvedAiDeck | null = sealed
    ? { kind: 'custom', id: sealed.id, deck: sealed.deck } : resolveAiDeckId(deckId, player.name);
  if (!resolvedDeck) {
    send(player.ws, { type: 'error', message: 'Unknown AI deck' });
    return;
  }
  let aiModelPath: string | undefined;
  if (modelFile !== undefined) {
    const resolved = resolveModelFile(modelFile);
    if (!resolved) {
      send(player.ws, { type: 'error', message: 'Unknown AI model' });
      return;
    }
    aiModelPath = resolved;
  }
  await launchManagedGame(player, ai.name, {
    ai: true,
    aiDeckId: resolvedDeck.kind === 'catalog' ? resolvedDeck.id : undefined,
    aiDeckContent: resolvedDeck.kind === 'custom' ? resolvedDeck.deck : undefined,
    aiModelPath, aiAgentSpec: ai.agentSpec?.(),
    ...(sealed ? { sealedPools: sealed.sealedPools } : {}),
  }, {
    logFields: { ai: true },
    errorContext: 'ai-game-start',
    kind: 'ai',
    // Remember the RESOLVED id, never the 'random' sentinel — a rejoin looks
    // this back up through resolveAiDeckId, and a personal deck id
    // round-trips through it too (findOwnDeckById re-reads the same file).
    gameInfoExtra: { aiDeckId: resolvedDeck.id, aiModelFile: modelFile },
  });
}

/** Save directory shared with the game servers (same default as game-session). */
const SAVE_DIR = process.env.SAVE_DIR ?? path.join(os.homedir(), '.meccg', 'saves');

/** The save and autosave paths of a name pair. */
function savePaths(name1: string, name2: string): string[] {
  const key = [name1.toLowerCase(), name2.toLowerCase()].sort().join('_vs_');
  return ['.json', '-autosave.json'].map(suffix => path.join(SAVE_DIR, `${key}${suffix}`));
}

/** Whether the next game between a name pair continues a saved one. */
function hasSave(name1: string, name2: string): boolean {
  return savePaths(name1, name2).some(p => fs.existsSync(p));
}

/**
 * Make `save` the game that `name1` and `name2` continue the next time they
 * play each other, in place of any save they have. Used by the test API.
 */
export function replaceSave(name1: string, name2: string, save: object): void {
  const [manual, auto] = savePaths(name1, name2);
  writeJson(auto, save);
  fs.rmSync(manual, { force: true });
}

/**
 * Delete every save and autosave involving `name` (files are keyed
 * `<a>_vs_<b>[-autosave].json` by lowercased name). Returns how many files
 * were removed. Used when an account is deleted.
 */
export function deletePlayerSaves(name: string): number {
  const key = name.toLowerCase();
  let files: string[];
  try {
    files = fs.readdirSync(SAVE_DIR);
  } catch (err) {
    // expected: no game has been saved yet; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'deletePlayerSaves');
    return 0;
  }
  let removed = 0;
  for (const file of files) {
    const pair = file.replace(/(-autosave)?\.json$/, '');
    if (pair === file || !pair.split('_vs_').includes(key)) continue;
    try {
      fs.unlinkSync(path.join(SAVE_DIR, file));
      removed++;
    } catch (err) {
      reportError(neutralError(err), 'deletePlayerSaves');
      lobbyLog.log('error', { context: 'save-delete', error: String(err) });
    }
  }
  return removed;
}

/**
 * Delete the save and autosave files for a name pair, so the next game
 * between them starts fresh instead of restoring the old state.
 */
function deleteSaveFiles(name1: string, name2: string): void {
  for (const savePath of savePaths(name1, name2)) {
    try {
      if (fs.existsSync(savePath)) fs.unlinkSync(savePath);
    } catch (err) {
      reportError(neutralError(err), 'save-delete');
      lobbyLog.log('error', { context: 'save-delete', error: String(err) });
    }
  }
}

/**
 * Launch the guided tutorial: a scripted teaching game against the
 * server-driven "Mentor" seat (no AI client process; the game session
 * plays the Mentor itself). Decks are fixed by the shared tutorial module.
 */
async function startTutorialGame(player: OnlinePlayer): Promise<void> {
  await launchManagedGame(player, 'Mentor', { tutorial: true }, {
    logFields: { tutorial: true },
    errorContext: 'tutorial-game-start',
    kind: 'tutorial',
  });
}

/**
 * Launch a scenario: a preset position against the passive server-played
 * "Opponent" seat (no AI client process). Scenario games are marked in the
 * lobby log (`scenario`) and never reach the scoreboard, Elo or "my games":
 * the game server neither records nor autosaves them.
 */
async function startScenarioGame(player: OnlinePlayer, scenario: ScenarioDefinition): Promise<void> {
  const summary = { id: scenario.id, title: scenario.title, goal: scenario.goal, puzzle: scenario.puzzle !== undefined };
  // A puzzle result is taken only from this game server's own report, for
  // this player and this scenario: nothing a client sends can record one.
  const onPuzzleResult = scenario.puzzle === undefined ? undefined : (result: { outcome: 'solved' | 'failed'; actions: number }): void => {
    const progress = recordPuzzleResult(player.name, scenario.id, result.outcome, result.actions);
    lobbyLog.log('puzzle-result', { player: player.name, scenario: scenario.id, outcome: result.outcome, actions: result.actions, recorded: progress !== null });
    emitEvent('puzzle.finished', { 'scenario.id': scenario.id, 'puzzle.outcome': result.outcome, 'puzzle.actions': result.actions });
  };
  await launchManagedGame(player, 'Opponent', { scenario: scenario.id, onPuzzleResult }, {
    logFields: { scenario: scenario.id },
    errorContext: 'scenario-game-start',
    kind: 'scenario',
    gameInfoExtra: { scenario: summary },
    startingExtra: () => ({ scenario: summary }),
  });
}

/** Launch a pseudo-AI game where the human controls both sides via two WS connections. */
async function startPseudoAiGame(player: OnlinePlayer, deckId?: string): Promise<void> {
  // No AI client process — the web client connects twice (as human + AI), so
  // the game-starting message also carries the AI seat's token. The spectator
  // projection hides both hands, so the game is safe to watch even though one
  // human controls both seats.
  await launchManagedGame(player, 'AI-Pseudo', { aiDeckId: deckId }, {
    logFields: { pseudoAi: true },
    errorContext: 'pseudo-ai-game-start',
    kind: 'pseudo-ai',
    startingExtra: (result) => ({ pseudoAi: true, aiToken: result.tokens[1] }),
  });
}
