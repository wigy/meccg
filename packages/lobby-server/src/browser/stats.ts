/**
 * @module stats
 *
 * Usage statistics for Umami (the `dp.js` tag in `index.html`). The app is a
 * single page, so without this Umami only ever sees one load of `/`. Reported
 * here:
 *
 * - a page view per screen (`/lobby`, `/decks`, `/game`, ...);
 * - `game-start` and `game-end` events, the latter with the minutes played;
 * - while a game is being played, a `/game/playing` page view every few
 *   minutes. Umami computes visit duration from page views only (custom events
 *   are left out), and the separate path keeps these out of the `/game` count.
 *
 * No player names or game ids are sent. Where the tag is absent or blocked,
 * `window.umami` is undefined and everything here does nothing.
 */

import { Phase, type PlayerView } from '@meccg/shared';
import { appState, type ScreenId } from './app-state.js';

/** The fields of Umami's event payload that are set here. */
type UmamiPayload = { url?: string; referrer?: string; name?: string; data?: Record<string, string | number> };

declare global {
  interface Window {
    /** Umami's tracker, when its script has loaded. */
    umami?: { track: (build: (defaults: UmamiPayload) => UmamiPayload) => unknown };
  }
}

/** localStorage key of the playing time collected per game. */
const GAMES_KEY = 'meccg-stats-games';
/** Games remembered; the least recently played are forgotten first. */
const MAX_GAMES = 20;
/** A longer gap between two states counts as this much playing time. */
const MAX_PAUSE_MS = 10 * 60_000;
/** Least time between two `/game/playing` page views. */
const PING_MS = 5 * 60_000;

/** What is remembered of one game, so that a reload continues the count. */
type GameStats = {
  /** Playing time so far, pauses capped at {@link MAX_PAUSE_MS}. */
  playedMs: number;
  /** When the last state arrived. */
  lastAt: number;
  /** When the last `/game/playing` view was sent (or the game was entered). */
  pingAt: number;
  /** Whether this browser saw the game from its start. */
  fromStart: boolean;
  /** Whether the game has ended. */
  over: boolean;
};

/** Send one payload. Statistics must never break the app, so errors are dropped. */
function send(fields: UmamiPayload): void {
  try {
    window.umami?.track(defaults => ({ ...defaults, ...fields }));
  } catch { /* not worth telling the player */ }
}

/**
 * Report a page view of `path`. Only the last path of a tick counts: entering
 * a game first shows the auth screen as a way to hide every other one. The
 * state is on `appState` because each bundle has its own copy of this module.
 */
export function trackPage(path: string): void {
  const stats = appState.stats;
  const scheduled = stats.pendingPage !== null;
  stats.pendingPage = path;
  if (scheduled) return;
  queueMicrotask(() => {
    const next = stats.pendingPage;
    stats.pendingPage = null;
    if (next === null || next === stats.page) return;
    // Only the first view of a page load came from the referring site.
    send(stats.page === null ? { url: next } : { url: next, referrer: '' });
    stats.page = next;
  });
}

/** Report a page view of a lobby screen. */
export function trackScreen(id: ScreenId): void {
  trackPage(id === 'auth-screen' ? '/login' : `/${id.replace(/-(screen|form)$/, '')}`);
}

/** Read the remembered games; unreadable storage counts as empty. */
function loadGames(): Record<string, GameStats> {
  try {
    return JSON.parse(localStorage.getItem(GAMES_KEY) ?? '{}') as Record<string, GameStats>;
  } catch {
    return {};
  }
}

/** Store the remembered games, keeping the most recently played ones. */
function saveGames(games: Record<string, GameStats>): void {
  const kept = Object.entries(games).sort((a, b) => b[1].lastAt - a[1].lastAt).slice(0, MAX_GAMES);
  try {
    localStorage.setItem(GAMES_KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch { /* storage full or disabled */ }
}

/** Kind of opponent: the AI's name, `tutorial`, or just `human`. */
function opponentKind(view: PlayerView): string {
  if (view.tutorial) return 'tutorial';
  return appState.opponentName?.startsWith('AI-') ? appState.opponentName : 'human';
}

/**
 * Account for a state received in a live game the player has a seat in.
 * Everything is driven by arriving states, so a game left open with nobody
 * playing neither sends anything nor collects playing time.
 */
export function trackGameState(gameId: string, view: PlayerView, now = Date.now()): void {
  const games = loadGames();
  const over = view.phaseState.phase === Phase.GameOver;
  let game = games[gameId];
  if (!game) {
    const fromStart = view.phaseState.phase === Phase.Setup;
    game = { playedMs: 0, lastAt: now, pingAt: now, fromStart, over };
    if (fromStart) send({ url: '/game', referrer: '', name: 'game-start', data: { opponent: opponentKind(view) } });
  } else if (!game.over) {
    game.playedMs += Math.min(Math.max(now - game.lastAt, 0), MAX_PAUSE_MS);
    game.lastAt = now;
    if (over || now - game.pingAt >= PING_MS) {
      game.pingAt = now;
      send({ url: '/game/playing', referrer: '' });
    }
    if (over) {
      game.over = true;
      // The length is unknown when part of the game was played elsewhere.
      const data: Record<string, string | number> = { opponent: opponentKind(view) };
      if (game.fromStart) data.minutes = Math.round(game.playedMs / 60_000);
      send({ url: '/game', referrer: '', name: 'game-end', data });
    }
  }
  games[gameId] = game;
  saveGames(games);
}
