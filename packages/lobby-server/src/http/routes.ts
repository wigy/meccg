/**
 * @module http/routes
 *
 * HTTP request handler for the lobby server. Serves:
 * - POST /api/register — create a new player account
 * - POST /api/login — authenticate and set session cookie
 * - POST /api/logout — clear session cookie
 * - POST /api/forgot-password — email a password-reset link to an account (by name or email)
 * - POST /api/reset-password — set a new password with a reset-link token and log in
 * - GET /api/me — return current player name from session
 * - GET /api/decks — list all decks in the catalog
 * - GET /api/my-decks — list decks in the player's collection + current selection
 * - POST /api/my-decks — add a deck to the player's collection
 * - PUT /api/my-decks/current — set the player's current deck
 * - GET /api/sealed — the player's sealed session with the products opened so far
 * - POST /api/sealed/deck/auto-build — replace the sealed deck with an automatically built one
 * - GET /api/sealed/ai — the mode of the AI's sealed deck of the week, or null
 * - POST /api/sealed — start a sealed session in a mode (replaces an unopened or expired one)
 * - POST /api/sealed/open/:index — open one product of the session
 * - PUT /api/sealed/deck — save the deck built from the opened cards
 * - GET /api/mail/inbox — list inbox messages with unread count
 * - GET /api/mail/requests — the player's open requests with AI-queue positions
 * - GET /api/mail/inbox/:id — read a message (marks as read)
 * - DELETE /api/mail/inbox/:id — delete a message (moves to deleted folder)
 * - POST /api/mail/bug-report — file a bug report or visual/play improvement suggestion (delivers to AI, copies to both players' sent)
 * - GET /api/changelog — the repository CHANGELOG.md as markdown (any session)
 * - GET /api/scenarios — the playable scenarios: id, title, description, goal, difficulty, and for puzzles `puzzle`, `maxActions`, the player's `solved`, `bestActions`, `attempts` (any session)
 * - GET /api/rules?q=TEXT[&limit=N] — search the Council of Elrond rules by rule number or words (any session)
 * - GET /api/rules/:id — one rule by id, e.g. 1.3.2 (any session)
 * - GET /api/scoreboard?format=sealed — per-player completed-game tallies, best rated first;
 *   constructed games without the parameter, here and below
 * - GET /api/scoreboard/players/:name — every completed game for one player, newest first (takes `format` too)
 * - GET /api/games/mine — the caller's own games: in progress, unfinished (saved but not
 *   currently connected), and recently finished
 * - GET /api/replay/:gameId — the replay timeline (seats + one entry per recorded transition)
 * - GET /api/replay/:gameId/frames/:index?seat=ID[&god=1] — one recorded state, projected for that seat (god=1: both hands, finished games only)
 * - POST /api/replay/:gameId/frames/:index/ask-ai — body `{ seat, agent? }`: what an allowlisted agent would do at that frame
 *   of a finished game, from the seat's own view (one at a time: 429; 30 s limit: 504)
 * - GET /api/admin/users — all accounts with name, display name, email, credits (admin session)
 * - GET /api/admin/users/:name — one account's full data, credit history, games (admin session)
 * - POST /api/admin/users/:name/credits/top-up — add 1.5× consumption-since-last-addition, rounded
 *   up to the nearest hundred (admin session)
 * - POST /api/admin/users/:name/reset-stats — body `{ dryRun? }`: archive every game the player took part in
 *   and rebuild all ratings; the account is kept (admin session)
 * - DELETE /api/admin/users/:name — body `{ confirm: "<name>", purgeGames, dryRun? }`: delete the account so
 *   the name can be registered again; 409 while in a game or a running tournament (admin session)
 * - GET /api/admin/requests — open requests: status 'new' across the AI/admin inboxes, and those handled in Shipwerk with their progress (admin session)
 * - GET /api/admin/requests/old?offset=N — handled requests, newest first, 50 per page (admin session)
 * - GET /api/admin/requests/:inbox/:id — one request's full message, without marking it read (admin session)
 * - DELETE /api/admin/requests/:inbox/:id — delete a request (admin session)
 * - POST /api/admin/requests/:inbox/:id/renew — set a request back to 'new', re-queueing it (admin session)
 * - POST /api/admin/yell — broadcast a message toast to every player online (admin session)
 * - POST /api/admin/mail-all — send a mail to every non-system player (admin session)
 * - GET /api/tournaments — all tournaments with status, player count and the caller's own entry
 * - GET /api/tournaments/:id — one tournament: entries, matches, standings (others' decks hidden until it runs)
 * - POST /api/tournaments — create a tournament {name, rounds?, maxPlayers?} (admin session)
 * - POST /api/tournaments/:id/register — register with a legal deck {deckId}; the deck is locked
 * - DELETE /api/tournaments/:id/register — withdraw (before the start) or drop out (after it)
 * - POST /api/tournaments/:id/start — fix the rounds and pair round 1; needs 4 players (admin session)
 * - POST /api/tournaments/:id/cancel — cancel an open or running tournament (admin session)
 * - GET /api/saves/check?opponent=NAME — check if a saved game exists
 * - POST /api/saves/delete — delete saved game files for an opponent
 * - GET /api/system/mail/:player/unread — unread count of a player's inbox, as the Mail badge counts it (master key)
 * - GET /api/system/ai-requests[?all=true] — list unhandled (or with all=true, every) AI request (master key)
 * - GET /api/system/players — all accounts with name, display name, email, credits (master key)
 * - POST /api/system/players/top-up-low-credits — the same top-up for every account below
 *   the initial credits, except system accounts (master key)
 * - GET /api/system/players/:name/credits — read credit balance (master key)
 * - POST /api/system/players/:name/credits — add/set credits with audit entry (master key)
 * - POST /api/system/players/:name/credits/top-up — the admin screen's top-up: add 1.5×
 *   consumption-since-last-addition, rounded up to the nearest hundred (master key)
 * - POST /api/system/players/:name/reset-stats — the admin screen's stats reset (master key)
 * - DELETE /api/system/players/:name — the admin screen's account deletion (master key)
 * - POST /api/system/notify — broadcast notification (master key)
 * - POST /api/system/reboot — announce, kill games, shut down (master key)
 * - POST /api/system/reload-clients — force all clients to reload (master key)
 * - GET /api/system/games/:gameId/log — stream the game's JSONL state log (master key)
 * - GET /api/system/games/:gameId/cards — stream the game's instance→definition cards file (master key)
 * - GET /cards/images/* — card image proxy with disk cache
 * - GET /* — static files from public/
 *
 * The lobby server replaces the web-client's serve.ts as the HTTP
 * entry point, serving the same static files but adding auth routes.
 */

import * as http from 'http';
import * as https from 'https';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { getPuzzleProgress } from '../puzzles/puzzle-store.js';
import { cardImageRawUrl, loadCardPool, REPLAY_ASK_AGENTS, SCENARIOS } from '@meccg/shared';
import { DEV, MASTER_KEY, PUBLIC_URL, REVIEWER_PLAYERS, isAdminPlayer, shipwerkApi } from '../config.js';
import { advanceTournament, broadcastNotification, broadcastForceReload, broadcastPlayerList, newestObserverTarget, getOwnActiveGame } from '../lobby/lobby.js';
import { shutdownAllGames } from '../games/launcher.js';
import { listModels } from '../games/models.js';
import { loadScoreboard, loadPlayerGames } from '../games/scoreboard.js';
import { listMySavedGames } from '../games/my-games.js';
import { gameLogDir, loadReplayIndex, loadReplayFrame, replayAccess, replayTimelineAccess } from '../games/replay.js';

const LIVE_REPLAY_FORBIDDEN = 'A game in progress can only be replayed from your own seat';
import { emitEvent, neutralError, reportError, runServerSpan } from '../telemetry.js';
import { askReplay } from '../games/replay-ask.js';
import { sendMail, isRecipientList, writeSentCopy, listInbox, listSent, listOpenRequests, listShipwerkRequests, peekMessage, readMessage, reviewFinalizeDisposition, deleteMessage, updateMessageStatus, countUnread, countUnreadAnnouncements, listUnhandledRequests } from '../mail/store.js';
import type { ReplayAskRequest, AiSealedView, GameFormat, MailSender, MailStatus, MailTopic } from '@meccg/shared';
import { fileRequest, listAdminRequests } from '../requests/shipwerk.js';
import { parseRules, searchRules, type RuleEntry } from '../rules/rules-index.js';
import { lobbyLog } from '../lobby-log.js';
import { findPlayer, findPlayerByEmail, createPlayer, isValidPlayerName, listPlayerDecks, listCatalogDecks, findDeckById, savePlayerDeck, deletePlayerDeck, getCurrentDeck, setCurrentDeck, isSealedDeckId, getDisplayName, setDisplayName, touchLastMailView, getCredits, setPasswordHash, readCreditHistory, updateCredits, listPlayers, getPlayerProfile, pendingTopUp, DEFAULT_CREDITS } from '../players/store.js';
import { deleteAccount, resetPlayerStats } from '../players/account-admin.js';
import { currentAiSealedWeek } from '../sealed/ai-deck.js';
import { autoBuildSealedDeck, getSealedSession, openSealedProduct, saveSealedDeck, startSealedSession, type SealedResult } from '../sealed/store.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signLobbyToken, signPasswordResetToken, verifyPasswordResetToken, passwordFingerprint } from '../auth/jwt.js';
import { isEmailEnabled, sendEmail } from '../email/smtp.js';
import {
  cancelTournament, createTournament, deckLockedBy, getTournament, listTournaments, registerPlayer, startTournament,
  setMatchResult, swissPlayers, withdrawPlayer, type Tournament, type TournamentResult,
} from '../tournaments/store.js';
import { computeStandings } from '../tournaments/swiss.js';
import { loadRatings } from '../games/ratings.js';
import { getSessionPlayer, setSessionCookie, clearSessionCookie } from '../auth/session.js';

const IMAGE_CACHE_DIR = process.env.IMAGE_CACHE_DIR ?? path.join(os.homedir(), '.meccg', 'image-cache');
const SAVE_DIR = process.env.SAVE_DIR ?? path.join(os.homedir(), '.meccg', 'saves');
const WEB_CLIENT_PUBLIC = path.join(__dirname, '../../public');
const CHANGELOG_PATH = path.join(__dirname, '../../../../CHANGELOG.md');
const RULES_PATH = path.join(__dirname, '../../../../docs/coe-rules.md');

/** The parsed rules, read once per process on first use. */
let rulesIndex: RuleEntry[] | undefined;

/** Parsed rulebook, built lazily from `docs/coe-rules.md` and cached in memory. */
function getRulesIndex(): RuleEntry[] {
  rulesIndex ??= parseRules(fs.readFileSync(RULES_PATH, 'utf-8'));
  return rulesIndex;
}

/**
 * The version shown to players. Shipwerk's deployments set `APP_VERSION` to the
 * released tag (`v0.301.0`) and never touch `package.json`, which is only the
 * fallback for servers started by hand. The page adds its own `v`.
 */
const LOBBY_VERSION: string = (() => {
  const deployed = process.env.APP_VERSION?.trim().replace(/^v/, '');
  if (deployed) return deployed;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf-8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch (err) {
    // expected: the package file may be absent; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(err, 'lobby-version');
    return '0.0.0';
  }
})();

/** Names that cannot be registered by players. Checked case-insensitively. */
const RESTRICTED_NAMES = new Set(['ai', 'server', 'admin']);

/** Minimum time between two password-reset emails to the same account. */
const RESET_EMAIL_COOLDOWN_MS = 60_000;

/** When each account was last sent a password-reset email (epoch ms). */
const lastResetEmailAt = new Map<string, number>();

/** Base URL for links in outgoing email: PUBLIC_URL only, never request headers (null when unset). */
function publicBaseUrl(): string | null {
  return PUBLIC_URL || null;
}

/** Inboxes that hold AI work-queue requests, managed via /api/admin/requests. */
const REQUEST_INBOXES = ['ai', 'admin'];

/** Page size of GET /api/admin/requests/old. */
const OLD_REQUESTS_PAGE_SIZE = 50;

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
};

/** Read the full request body as a string. */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', (err) => { reportError(err, 'readBody'); reject(err); });
  });
}

/** Read the request body and parse it as JSON (throws on invalid JSON). */
async function readJson<T>(req: http.IncomingMessage): Promise<T> {
  return JSON.parse(await readBody(req)) as T;
}

/** The format a scoreboard request asks for; constructed unless it says sealed. */
function requestedFormat(url: URL): GameFormat {
  return url.searchParams.get('format') === 'sealed' ? 'sealed' : 'constructed';
}

/** Send a JSON response. */
function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

/** Answer with a sealed session, or with the reason the request was refused. */
function sendSealedResult(res: http.ServerResponse, result: SealedResult): void {
  if (result.ok) sendJson(res, 200, result.session);
  else sendJson(res, result.status, { error: result.error, expiresAt: result.expiresAt });
}

/** Scoreboard Elo of constructed games by lowercase player name. */
function constructedRatings(): Map<string, number> {
  return new Map([...loadRatings('constructed')].map(([name, r]) => [name, r.rating]));
}

/** A successful result with the tournament read again from disk, so it shows what advancing the round did. */
function refreshed(result: TournamentResult): TournamentResult {
  if (!result.ok) return result;
  const t = getTournament(result.tournament.id);
  return t ? { ok: true, tournament: t } : result;
}

/** Answer with a tournament as `viewer` may see it, or with why the request was refused. */
function sendTournamentResult(res: http.ServerResponse, result: TournamentResult, viewer: string, okStatus = 200): void {
  if (result.ok) sendJson(res, okStatus, tournamentDetails(result.tournament, viewer));
  else sendJson(res, result.status, { error: result.error });
}

/** Summary row of the tournament list. */
function tournamentSummary(t: Tournament, viewer: string): unknown {
  const mine = t.entries.find(e => e.player === viewer);
  return {
    id: t.id, name: t.name, status: t.status, rounds: t.rounds, currentRound: t.currentRound,
    maxPlayers: t.maxPlayers, players: t.entries.length, createdAt: t.createdAt,
    myEntry: mine ? { deckId: mine.deck.id, deckName: mine.deck.name, registeredAt: mine.registeredAt, dropped: mine.dropped } : null,
  };
}

/**
 * A tournament with standings. Deck snapshots of other players are shown only
 * once the event runs (or has ended); the viewer's own is always shown.
 */
function tournamentDetails(t: Tournament, viewer: string): unknown {
  const decksVisible = t.currentRound > 0;
  const standings = computeStandings(swissPlayers({ ...t, entries: t.entries.map(e => ({ ...e, dropped: false })) }, constructedRatings()), t.matches);
  return {
    id: t.id, name: t.name, status: t.status, createdBy: t.createdBy, createdAt: t.createdAt,
    rounds: t.rounds, currentRound: t.currentRound, maxPlayers: t.maxPlayers,
    entries: t.entries.map(e => ({
      player: e.player, registeredAt: e.registeredAt, dropped: e.dropped,
      ...(decksVisible || e.player === viewer ? { deck: e.deck } : {}),
    })),
    matches: t.matches,
    standings,
  };
}

/** The session info the browser gets on login, password reset and GET /api/me. */
function sessionPayload(name: string): { name: string; isReviewer: boolean; isAdmin: boolean; credits: number } {
  return { name, isReviewer: REVIEWER_PLAYERS.includes(name), isAdmin: isAdminPlayer(name), credits: getCredits(name) };
}

/**
 * File a credit-gated request for `playerName`: 403 when the player has no
 * credits, otherwise send `compose(displayName)` to Shipwerk (or, without it,
 * mail it to 'ai') and answer 201 with the new message id.
 */
async function sendCreditedAiRequest(
  res: http.ServerResponse,
  playerName: string,
  topic: MailTopic,
  compose: (who: string) => { body: string; subject: string; keywords: Record<string, string> },
): Promise<void> {
  if (getCredits(playerName) <= 0) {
    sendJson(res, 403, { error: 'No credits available' });
    return;
  }
  const who = getDisplayName(playerName);
  const id = shipwerkApi()
    ? await fileRequest({ player: playerName, topic, ...compose(who) })
    : sendMail(['ai'], { from: who, sender: 'player', topic, ...compose(who), sentBy: playerName });
  sendJson(res, 201, { ok: true, id });
}

/**
 * Run a route handler with the standard error scaffold: a thrown error is
 * logged under `context` and answered with a 500 carrying `errorMessage`.
 */
async function tryRoute(
  res: http.ServerResponse,
  context: string,
  errorMessage: string,
  handler: () => void | Promise<void>,
): Promise<void> {
  try {
    await handler();
  } catch (err) {
    reportError(err, context);
    lobbyLog.log('error', { context, error: String(err) });
    sendJson(res, 500, { error: errorMessage });
  }
}

/**
 * Run an authenticated route: answers 401 when no session player is set,
 * otherwise invokes the handler with the player name under the standard
 * {@link tryRoute} error scaffold.
 */
async function authedRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  context: string,
  errorMessage: string,
  handler: (playerName: string) => void | Promise<void>,
): Promise<void> {
  const playerName = getSessionPlayer(req);
  if (!playerName) {
    sendJson(res, 401, { error: 'Not logged in' });
    return;
  }
  await tryRoute(res, context, errorMessage, () => handler(playerName));
}

/**
 * Apply the admin screen's top-up to one player: add {@link pendingTopUp}
 * (1.5× consumption since the last addition, rounded up to the nearest
 * hundred) and log it. Shared by the admin-session route behind the
 * "Add X credits" button and the master-key system route that scripts use
 * to top up every low-balance account, so both add exactly the same amount.
 * Responds 404 for an unknown player and 400 when there is nothing to add.
 */
function topUpPlayer(res: http.ServerResponse, name: string, actor: string, logEvent: string): void {
  const profile = getPlayerProfile(name);
  if (!profile) { sendJson(res, 404, { error: 'Player not found' }); return; }
  const amount = pendingTopUp(readCreditHistory(profile.name));
  if (amount <= 0) {
    sendJson(res, 400, { error: 'No credits consumed since the last addition' });
    return;
  }
  const result = updateCredits(profile.name, 'add', amount, `Top-up by ${actor}`);
  if (!result) { sendJson(res, 404, { error: 'Player not found' }); return; }
  lobbyLog.log(logEvent, { actor, player: profile.name, amount, balance: result.balance });
  sendJson(res, 200, { name: profile.name, ...result });
}

/**
 * Who an account action is logged against: the admin's name for the admin
 * screen; for master-key calls (`actor` 'system') the optional body
 * `{ actor }` a script names, default "system".
 */
function attributedActor(actor: string, requested: string | undefined): string {
  return actor === 'system' ? requested?.trim() || 'system' : actor;
}

/** A request body that may be empty, parsed as JSON; `{}` when empty. */
async function readOptionalJson<T extends object>(req: http.IncomingMessage): Promise<Partial<T>> {
  const raw = await readBody(req);
  return raw.trim() ? JSON.parse(raw) as Partial<T> : {};
}

/**
 * Reset a player's stats (see `players/account-admin.ts`) for the admin
 * screen and the master-key route alike. Body `{ dryRun? }`; a dry run only
 * reports which games would be archived. Logs `account-reset`.
 */
async function resetStatsRoute(req: http.IncomingMessage, res: http.ServerResponse, name: string, actor: string): Promise<void> {
  const body = await readOptionalJson<{ dryRun: boolean; actor: string }>(req);
  const result = resetPlayerStats(name, { dryRun: body.dryRun === true });
  if (!result.ok) { sendJson(res, result.status, { error: result.error }); return; }
  if (!result.dryRun) {
    lobbyLog.log('account-reset', {
      actor: attributedActor(actor, body.actor), player: result.name,
      archivedGames: result.archivedGames.length, affectedOpponents: result.affectedOpponents,
    });
  }
  sendJson(res, 200, result);
}

/**
 * Delete an account (see `players/account-admin.ts`) for the admin screen
 * and the master-key route alike. Body `{ confirm, purgeGames, dryRun? }`:
 * `confirm` must repeat the account name, as typed in the confirmation
 * dialog, so a stray request cannot delete anyone. A dry run reports what
 * deleting with `purgeGames` would archive. Logs `account-deleted`.
 */
async function deleteAccountRoute(req: http.IncomingMessage, res: http.ServerResponse, name: string, actor: string): Promise<void> {
  const body = await readOptionalJson<{ confirm: string; purgeGames: boolean; dryRun: boolean; actor: string }>(req);
  if (body.dryRun === true) { resetStatsDryRun(res, name); return; }
  if (typeof body.confirm !== 'string' || body.confirm.toLowerCase() !== name.toLowerCase()) {
    sendJson(res, 400, { error: 'confirm must repeat the player name' }); return;
  }
  const result = deleteAccount(name, { purgeGames: body.purgeGames === true });
  if (!result.ok) { sendJson(res, result.status, { error: result.error }); return; }
  lobbyLog.log('account-deleted', {
    actor: attributedActor(actor, body.actor), player: result.name, purgeGames: body.purgeGames === true,
    archivedGames: result.archivedGames.length, affectedOpponents: result.affectedOpponents,
    withdrawnFrom: result.withdrawnFrom, savesDeleted: result.savesDeleted,
  });
  sendJson(res, 200, result);
}

/** Answer with what a stats reset of `name` would archive, changing nothing. */
function resetStatsDryRun(res: http.ServerResponse, name: string): void {
  const result = resetPlayerStats(name, { dryRun: true });
  if (!result.ok) { sendJson(res, result.status, { error: result.error }); return; }
  sendJson(res, 200, result);
}

/**
 * Who a master-key top-up is attributed to: the optional body `{ actor }`,
 * recorded as "Top-up by <actor>"; default "system".
 */
async function readTopUpActor(req: http.IncomingMessage): Promise<string> {
  const raw = await readBody(req);
  const body = raw.trim() ? JSON.parse(raw) as { actor?: string } : {};
  return body.actor?.trim() || 'system';
}

/** What {@link topUpLowCredits} did, by account. */
interface LowCreditsTopUp {
  /** Accounts that got credits. */
  readonly toppedUp: { name: string; delta: number; balance: number }[];
  /** Low accounts with nothing consumed since their last addition. */
  readonly skipped: string[];
  /** Accounts whose top-up failed; the error is in the lobby's log. */
  readonly failed: string[];
}

/**
 * Top up every account the admin screen's Users page shows in red (below
 * {@link DEFAULT_CREDITS}, system accounts excluded) by the amount its
 * "Add X credits" button would add, as `bin/top-up-low-credits` does, in one
 * request for a scheduler to make. One account's failure doesn't keep the
 * others from theirs.
 */
function topUpLowCredits(actor: string): LowCreditsTopUp {
  const done: LowCreditsTopUp = { toppedUp: [], skipped: [], failed: [] };
  for (const { name } of listPlayers().filter(p => !p.system && p.credits < DEFAULT_CREDITS)) {
    try {
      const amount = pendingTopUp(readCreditHistory(name));
      if (amount <= 0) { done.skipped.push(name); continue; }
      const result = updateCredits(name, 'add', amount, `Top-up by ${actor}`);
      if (!result) { done.failed.push(name); continue; }
      lobbyLog.log('system-top-up', { actor, player: name, amount, balance: result.balance });
      done.toppedUp.push({ name, delta: amount, balance: result.balance });
    } catch (err) {
      reportError(err, 'system-top-up-low');
      lobbyLog.log('error', { context: 'system-top-up-low', player: name, error: String(err) });
      done.failed.push(name);
    }
  }
  return done;
}

/**
 * Run an admin route: 401 without a session, 403 when the session player is
 * not an admin, otherwise the handler under the {@link tryRoute} scaffold.
 * The handler receives the acting admin's name, for audit trails.
 */
async function adminRoute(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  context: string,
  errorMessage: string,
  handler: (adminName: string) => void | Promise<void>,
): Promise<void> {
  const playerName = getSessionPlayer(req);
  if (!playerName) {
    sendJson(res, 401, { error: 'Not logged in' });
    return;
  }
  if (!isAdminPlayer(playerName)) {
    sendJson(res, 403, { error: 'Admin access required' });
    return;
  }
  await tryRoute(res, context, errorMessage, () => handler(playerName));
}

/** Validates that an image path component contains only safe characters. */
function isSafePathComponent(s: string): boolean {
  return /^[a-zA-Z0-9]+$/.test(s);
}

/** Fetch a URL over HTTPS, following up to 3 redirects. */
function httpsGet(url: string, redirects = 3): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        httpsGet(res.headers.location, redirects - 1).then(resolve, reject);
        res.resume();
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
        return;
      }
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', (err) => { reportError(err, 'httpsGet'); reject(err); });
    }).on('error', (err) => { reportError(err, 'httpsGet'); reject(err); });
  });
}

/** Handle card image proxy requests. Returns true if handled. */
async function handleImageRequest(urlPath: string, res: http.ServerResponse): Promise<boolean> {
  const match = urlPath.match(/^\/cards\/images\/([a-z]+)\/([a-zA-Z0-9]+\.jpg)$/);
  if (!match) return false;

  const [, set, filename] = match;
  if (!isSafePathComponent(set)) {
    res.writeHead(400);
    res.end('Bad request');
    return true;
  }

  const cacheDir = path.join(IMAGE_CACHE_DIR, set);
  const cachePath = path.join(cacheDir, filename);

  try {
    const data = await fs.promises.readFile(cachePath);
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    res.end(data);
    return true;
  } catch (err) {
    // expected: a cache miss is the normal case; any other error is reported.
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'image-cache-read');
    // Cache miss
  }

  const rawUrl = cardImageRawUrl(set, filename);
  try {
    const data = await httpsGet(rawUrl);
    fs.promises.mkdir(cacheDir, { recursive: true })
      .then(() => fs.promises.writeFile(cachePath, data))
      .catch((err: unknown) => {
        reportError(err, 'image-cache');
        lobbyLog.log('error', { context: 'image-cache', path: cachePath, error: (err as Error).message });
      });
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    res.end(data);
  } catch (err) {
    reportError(err, 'image-fetch');
    lobbyLog.log('error', { context: 'image-fetch', url: rawUrl, error: (err as Error).message });
    res.writeHead(502);
    res.end('Failed to fetch card image');
  }
  return true;
}

// ---- Live reload (dev mode) ----

/** Connected SSE clients waiting for reload signals. */
const reloadClients = new Set<http.ServerResponse>();

/**
 * Identifies this server process. Baked into every served HTML page and
 * announced on each livereload SSE (re)connect: after a dev-server restart
 * (nodemon), the reconnecting page sees a boot id different from the one it
 * was served with and reloads itself — the restart killed the old process
 * before it could push a 'reload' event, so without this handshake the
 * browser would silently keep the stale page.
 */
const BOOT_ID = String(Date.now());

/** Script injected before </head> to expose server config to the browser. */
const CONFIG_SCRIPT = `<script>window.__MECCG_DEV=${DEV};window.__LOBBY=true;window.__MECCG_VERSION=${JSON.stringify(LOBBY_VERSION)};window.__MECCG_BOOT=${JSON.stringify(BOOT_ID)};</script>`;

/**
 * SSE script for auto-reload in dev mode. A bare EventSource is NOT enough:
 * a failed reconnection attempt (connection refused while the restarting
 * server is still rebuilding) closes it permanently per spec, leaving the
 * page silently stale. The wrapper recreates the stream on every error, so
 * the page always finds the new server eventually and the boot-id check
 * reloads it.
 */
const RELOAD_SCRIPT = `<script>
(function() {
  function connect() {
    var es = new EventSource('/__livereload');
    es.onmessage = function(e) {
      if (e.data === 'reload') location.reload();
      else if (e.data.indexOf('boot:') === 0 && e.data.slice(5) !== window.__MECCG_BOOT) location.reload();
    };
    es.onerror = function() {
      es.close();
      setTimeout(connect, 2000);
    };
  }
  connect();
})();
</script>`;

if (DEV) {
  let reloadTimeout: ReturnType<typeof setTimeout> | null = null;
  fs.watch(WEB_CLIENT_PUBLIC, { recursive: true }, (_event, filename) => {
    if (!filename || filename.endsWith('~')) return;
    if (reloadTimeout) clearTimeout(reloadTimeout);
    reloadTimeout = setTimeout(() => {
      lobbyLog.log('dev-reload', { filename });
      for (const client of reloadClients) {
        client.write('data: reload\n\n');
      }
    }, 100);
  });
}

/**
 * End all live-reload SSE streams. Open SSE responses keep the HTTP server's
 * `close()` from ever completing, which makes a shutting-down dev server
 * linger on the port until a fallback timeout — long enough for nodemon's
 * next instance to crash with EADDRINUSE. Called from shutdown so the port
 * frees immediately.
 */
export function closeLiveReloadStreams(): void {
  for (const client of reloadClients) {
    client.end();
  }
  reloadClients.clear();
}

/** Notify SSE clients to reload (called after game events too). */
export function signalReload(): void {
  for (const client of reloadClients) {
    client.write('data: reload\n\n');
  }
}

/**
 * What a route handler receives. `params` holds a pattern route's regex
 * capture groups, still URL-encoded; it is empty for exact routes.
 */
interface RouteContext {
  req: http.IncomingMessage;
  res: http.ServerResponse;
  url: URL;
  params: string[];
}

/**
 * Handler of a route. `playerName` is the session player for
 * `session` routes, the acting admin for `admin` routes, and '' otherwise.
 */
type RouteHandler = (ctx: RouteContext, playerName: string) => void | Promise<void>;

/**
 * An exact (method, path) route, or the base of a {@link PatternRoute}.
 * `raw` handlers run as-is; the others run under {@link tryRoute} (`none`), {@link authedRoute} (`session`) or
 * {@link adminRoute} (`admin`) with the given log context and 500 message.
 */
type ExactRoute =
  | { guard: 'raw'; handle: RouteHandler }
  | { guard: 'none' | 'session' | 'admin'; context: string; error: string; handle: RouteHandler };

/** A route whose path is matched by `re` for one `method`; see {@link dispatchRoute}. */
type PatternRoute = ExactRoute & {
  method: string;
  /** OpenTelemetry route template with one `{name}` per capture group, e.g. `/api/rules/{id}`. */
  route: string;
  re: RegExp;
};

/** Run a route under its guard. */
async function runRoute(route: ExactRoute, ctx: RouteContext): Promise<void> {
  const { req, res } = ctx;
  switch (route.guard) {
    case 'raw': return route.handle(ctx, '');
    case 'none': return tryRoute(res, route.context, route.error, () => route.handle(ctx, ''));
    case 'session': return authedRoute(req, res, route.context, route.error, (name) => route.handle(ctx, name));
    case 'admin': return adminRoute(req, res, route.context, route.error, (name) => route.handle(ctx, name));
  }
}

/**
 * Dispatch a request to the exact route keyed `<METHOD> <path>`, else to the
 * first pattern route (in list order) with the same method whose regex
 * matches the path. Returns the matched route name (the exact path or the
 * pattern's template), or null when no route matched. `onMatch` gets the name
 * before the handler runs, because a handler usually finishes the response
 * (and so the request's span) before it returns.
 */
async function dispatchRoute(
  exact: Partial<Record<string, ExactRoute>>,
  patterns: readonly PatternRoute[],
  ctx: Omit<RouteContext, 'params'>,
  method: string,
  urlPath: string,
  onMatch?: (route: string) => void,
): Promise<string | null> {
  const exactRoute = exact[`${method} ${urlPath}`];
  if (exactRoute) {
    onMatch?.(urlPath);
    await runRoute(exactRoute, { ...ctx, params: [] });
    return urlPath;
  }
  for (const route of patterns) {
    const match = route.method === method ? route.re.exec(urlPath) : null;
    if (match) {
      onMatch?.(route.route);
      await runRoute(route, { ...ctx, params: match.slice(1) });
      return route.route;
    }
  }
  return null;
}

/** Number of cards in a saved deck over all piles, counting copies; 0 for malformed input. */
function deckCardCount(deck: unknown): number {
  const sum = (entries: unknown): number => Array.isArray(entries)
    ? entries.reduce((n: number, e: unknown) => {
      const qty = (e as { qty?: unknown } | null)?.qty;
      return n + (typeof qty === 'number' && Number.isFinite(qty) ? qty : 0);
    }, 0)
    : 0;
  const d = (deck ?? {}) as Record<string, unknown>;
  const main = (d.deck ?? {}) as Record<string, unknown>;
  return sum(d.pool) + sum(main.characters) + sum(main.hazards) + sum(main.resources)
    + sum(d.sites) + sum(d.sideboard) + sum(d.antiFwSideboard);
}

/** Exact-path API routes, keyed by `<METHOD> <path>`. */
const API_ROUTES: Partial<Record<string, ExactRoute>> = {
  'POST /api/register': { guard: 'none', context: 'register', error: 'Registration failed', handle: async ({ req, res }) => {
    const { name, email, password, displayName } = await readJson<{ name?: string; email?: string; password?: string; displayName?: string }>(req);
    if (!name || !email || !password) {
      sendJson(res, 400, { error: 'Name, email, and password are required' });
      return;
    }
    if (name.length < 2 || name.length > 30) {
      sendJson(res, 400, { error: 'Name must be 2-30 characters' });
      return;
    }
    if (!isValidPlayerName(name)) {
      sendJson(res, 400, { error: 'Name may only contain letters, numbers, spaces, hyphens, and underscores' });
      return;
    }
    if (RESTRICTED_NAMES.has(name.toLowerCase())) {
      sendJson(res, 400, { error: 'This name is restricted' });
      return;
    }
    if (password.length < 4) {
      sendJson(res, 400, { error: 'Password must be at least 4 characters' });
      return;
    }
    if (findPlayer(name)) {
      sendJson(res, 409, { error: 'Name already taken' });
      return;
    }
    if (findPlayerByEmail(email)) {
      sendJson(res, 409, { error: 'Email already registered' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const trimmedDisplay = displayName?.trim();
    createPlayer({ name, email, passwordHash, createdAt: new Date().toISOString(), ...(trimmedDisplay ? { displayName: trimmedDisplay } : {}) });
    const token = signLobbyToken(name);
    setSessionCookie(res, token);
    sendJson(res, 201, { name });
    lobbyLog.log('register', { name });
    emitEvent('player.registered');
  } },
  'POST /api/login': { guard: 'none', context: 'login', error: 'Login failed', handle: async ({ req, res }) => {
    const { name, password } = await readJson<{ name?: string; password?: string }>(req);
    if (!name || !password) {
      sendJson(res, 400, { error: 'Name and password are required' });
      return;
    }
    const player = findPlayer(name);
    if (!player) {
      sendJson(res, 401, { error: 'Invalid name or password' });
      return;
    }
    const valid = (player.allowMasterKey && password === MASTER_KEY)
      || (player.passwordHash && await verifyPassword(password, player.passwordHash));
    if (!valid) {
      sendJson(res, 401, { error: 'Invalid name or password' });
      return;
    }

    const token = signLobbyToken(player.name);
    setSessionCookie(res, token);
    sendJson(res, 200, sessionPayload(player.name));
    lobbyLog.log('login', { name: player.name });
  } },
  'POST /api/forgot-password': { guard: 'none', context: 'forgot-password', error: 'Password reset failed', handle: async ({ req, res }) => {
    const body = await readJson<{ login?: string }>(req);
    const login = body.login?.trim();
    if (!login) {
      sendJson(res, 400, { error: 'Player name or email is required' });
      return;
    }
    if (!isEmailEnabled()) {
      sendJson(res, 503, { error: 'Email is not available on this server' });
      return;
    }
    const baseUrl = publicBaseUrl();
    if (!baseUrl) {
      sendJson(res, 503, { error: 'Password reset by email is not available on this server' });
      return;
    }
    // Answer the same way whether or not the account exists, so the form
    // cannot be used to probe for registered names or addresses.
    sendJson(res, 200, { ok: true });

    const player = findPlayer(login) ?? findPlayerByEmail(login);
    if (!player?.passwordHash || !player.email || player.email.endsWith('@meccg.local')) return;
    const now = Date.now();
    if (now - (lastResetEmailAt.get(player.name) ?? 0) < RESET_EMAIL_COOLDOWN_MS) return;
    lastResetEmailAt.set(player.name, now);

    const link = `${baseUrl}/?reset=${signPasswordResetToken(player.name, player.passwordHash)}`;
    sendEmail({
      to: player.email,
      subject: 'MECCG password reset',
      text: [
        `Hello ${player.name},`,
        '',
        'Someone asked to reset the password of your MECCG account. To choose a new password, open this link within one hour:',
        '',
        link,
        '',
        'If you did not ask for this, ignore this email and your password stays as it is.',
      ].join('\n'),
    }).then(
      () => lobbyLog.log('password-reset-sent', { name: player.name }),
      (err: unknown) => lobbyLog.log('error', { context: 'password-reset-email', name: player.name, error: String(err) }),
    );
  } },
  'POST /api/reset-password': { guard: 'none', context: 'reset-password', error: 'Password reset failed', handle: async ({ req, res }) => {
    const { token, password } = await readJson<{ token?: string; password?: string }>(req);
    if (!token || !password) {
      sendJson(res, 400, { error: 'Token and password are required' });
      return;
    }
    if (password.length < 4) {
      sendJson(res, 400, { error: 'Password must be at least 4 characters' });
      return;
    }
    const payload = verifyPasswordResetToken(token);
    const player = payload ? findPlayer(payload.sub) : null;
    // The fingerprint no longer matches once the password has changed, so
    // each link works once.
    if (!payload || !player?.passwordHash || passwordFingerprint(player.passwordHash) !== payload.pwd) {
      sendJson(res, 400, { error: 'This reset link is invalid or has expired' });
      return;
    }

    setPasswordHash(player.name, await hashPassword(password));
    setSessionCookie(res, signLobbyToken(player.name));
    sendJson(res, 200, sessionPayload(player.name));
    lobbyLog.log('password-reset', { name: player.name });
  } },
  'POST /api/logout': { guard: 'raw', handle: ({ res }) => {
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
  } },
  'GET /api/me': { guard: 'session', context: 'me', error: 'Failed to load player info', handle: ({ res }, playerName) => {
    const { name, ...flags } = sessionPayload(playerName);
    sendJson(res, 200, { name, displayName: getDisplayName(playerName), ...flags });
  } },
  'GET /api/me/credits/history': { guard: 'session', context: 'credits-history', error: 'Failed to load credit history', handle: ({ res }, playerName) => {
    sendJson(res, 200, {
      credits: getCredits(playerName),
      history: readCreditHistory(playerName),
    });
  } },
  'PUT /api/me/display-name': { guard: 'session', context: 'display-name', error: 'Failed to update display name', handle: async ({ req, res }, playerName) => {
    const body = await readJson<{ displayName?: string }>(req);
    if (!body.displayName || body.displayName.length < 2 || body.displayName.length > 30) {
      sendJson(res, 400, { error: 'Display name must be 2-30 characters' });
      return;
    }
    setDisplayName(playerName, body.displayName);
    sendJson(res, 200, { ok: true, displayName: body.displayName });
  } },
  'GET /api/changelog': { guard: 'session', context: 'changelog', error: 'Failed to load changelog', handle: ({ res }) => {
    sendJson(res, 200, { markdown: fs.readFileSync(CHANGELOG_PATH, 'utf-8') });
  } },
  'GET /api/scenarios': { guard: 'session', context: 'scenarios', error: 'Failed to load scenarios', handle: ({ res }, playerName) => {
    const progress = getPuzzleProgress(playerName);
    sendJson(res, 200, {
      scenarios: SCENARIOS.map(({ id, title, description, goal, difficulty, puzzle }) => ({
        id, title, description, goal, difficulty,
        puzzle: puzzle !== undefined,
        ...(puzzle ? {
          maxActions: puzzle.maxPlayerActions,
          solved: progress[id]?.solved ?? false,
          bestActions: progress[id]?.bestActions ?? 0,
          attempts: progress[id]?.attempts ?? 0,
        } : {}),
      })),
    });
  } },
  'GET /api/rules': { guard: 'session', context: 'rules', error: 'Failed to load rules', handle: ({ res, url }) => {
    const q = (url.searchParams.get('q') ?? '').trim();
    if (q.length < 2 || q.length > 100) {
      sendJson(res, 400, { error: 'Query must be 2-100 characters' });
      return;
    }
    const rawLimit = url.searchParams.get('limit');
    const limit = rawLimit === null ? 50 : Number(rawLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      sendJson(res, 400, { error: 'Limit must be 1-100' });
      return;
    }
    sendJson(res, 200, { results: searchRules(getRulesIndex(), q, limit) });
  } },
  'GET /api/scoreboard': { guard: 'session', context: 'scoreboard', error: 'Failed to load scoreboard', handle: ({ res, url }) => {
    sendJson(res, 200, { rows: loadScoreboard(requestedFormat(url)) });
  } },
  'GET /api/games/mine': { guard: 'session', context: 'games-mine', error: 'Failed to load your games', handle: ({ res }, playerName) => {
    const inProgress = getOwnActiveGame(playerName);
    // A game already shown as "in progress" also has a save/autosave on
    // disk (written continuously, not just at game-over) — exclude its
    // opponent from "unfinished" so it is not listed twice.
    const unfinished = listMySavedGames(playerName)
      .filter(g => g.opponent.toLowerCase() !== inProgress?.opponent.toLowerCase());
    sendJson(res, 200, { inProgress, unfinished, finished: loadPlayerGames(playerName) });
  } },
  'GET /api/admin/users': { guard: 'admin', context: 'admin-users', error: 'Failed to load users', handle: ({ res }) => {
    sendJson(res, 200, { users: listPlayers(), initialCredits: DEFAULT_CREDITS });
  } },
  'GET /api/admin/requests': { guard: 'admin', context: 'admin-requests', error: 'Failed to load requests', handle: async ({ res }) => {
    sendJson(res, 200, await listAdminRequests(REQUEST_INBOXES));
  } },
  'GET /api/admin/requests/old': { guard: 'admin', context: 'admin-requests-old', error: 'Failed to load old requests', handle: ({ res, url }) => {
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    const inShipwerk = new Set(listShipwerkRequests().map(m => m.id));
    const old = listUnhandledRequests(REQUEST_INBOXES, { includeAll: true })
      .filter(r => r.status !== 'new' && !inShipwerk.has(r.id))
      .reverse();
    sendJson(res, 200, { requests: old.slice(offset, offset + OLD_REQUESTS_PAGE_SIZE), total: old.length });
  } },
  'POST /api/admin/yell': { guard: 'admin', context: 'admin-yell', error: 'Failed to yell', handle: async ({ req, res }, adminName) => {
    const body = await readJson<{ message?: string }>(req);
    const message = body.message?.trim();
    if (!message) { sendJson(res, 400, { error: 'message is required' }); return; }
    broadcastNotification(message);
    lobbyLog.log('admin-yell', { admin: adminName, message });
    sendJson(res, 200, { ok: true });
  } },
  'POST /api/admin/mail-all': { guard: 'admin', context: 'admin-mail-all', error: 'Failed to send mail', handle: async ({ req, res }, adminName) => {
    const body = await readJson<{ subject?: string; body?: string }>(req);
    const subject = body.subject?.trim();
    const text = body.body?.trim();
    if (!subject || !text) { sendJson(res, 400, { error: 'subject and body are required' }); return; }
    const recipients = listPlayers().filter((p) => !p.system).map((p) => p.name);
    if (recipients.length === 0) { sendJson(res, 400, { error: 'No players to mail' }); return; }
    const id = sendMail(recipients, {
      from: getDisplayName(adminName),
      sender: 'player',
      topic: 'announcement',
      body: text,
      subject,
      keywords: {},
      sentBy: adminName,
    });
    lobbyLog.log('admin-mail-all', { id, admin: adminName, recipients: recipients.length, subject });
    sendJson(res, 200, { ok: true, id, recipients: recipients.length });
  } },
  'GET /api/models': { guard: 'none', context: 'model-catalog', error: 'Failed to list AI models', handle: ({ res }) => {
    sendJson(res, 200, listModels());
  } },
  'GET /api/decks': { guard: 'none', context: 'deck-catalog', error: 'Failed to load deck catalog', handle: ({ res }) => {
    sendJson(res, 200, listCatalogDecks());
  } },
  'GET /api/my-decks': { guard: 'session', context: 'my-decks', error: 'Failed to load decks', handle: ({ res }, playerName) => {
    const decks = listPlayerDecks(playerName);
    const currentDeck = getCurrentDeck(playerName);
    const currentFullDeck = currentDeck ? findDeckById(playerName, currentDeck) : null;
    sendJson(res, 200, { decks, currentDeck, currentFullDeck });
  } },
  'PUT /api/my-decks/current': { guard: 'session', context: 'select-deck', error: 'Failed to select deck', handle: async ({ req, res }, playerName) => {
    const body = await readJson<{ deckId?: string }>(req);
    if (!body.deckId) { sendJson(res, 400, { error: 'deckId is required' }); return; }
    setCurrentDeck(playerName, body.deckId);
    // The list shows who has a sealed deck selected.
    broadcastPlayerList();
    sendJson(res, 200, { ok: true, currentDeck: body.deckId });
    lobbyLog.log('deck-selected', { player: playerName, deck: body.deckId });
  } },
  'POST /api/my-decks': { guard: 'session', context: 'save-deck', error: 'Failed to save deck', handle: async ({ req, res }, playerName) => {
    const deck = await readJson<{ id?: string; name?: string; [key: string]: unknown }>(req);
    if (!deck.id || !deck.name) {
      sendJson(res, 400, { error: 'Deck must have id and name' });
      return;
    }
    if (isSealedDeckId(playerName, deck.id)) {
      sendJson(res, 409, { error: 'The sealed deck can only be changed in the sealed deck editor' });
      return;
    }
    const lockedBy = deckLockedBy(playerName, deck.id);
    if (lockedBy) { sendJson(res, 409, { error: `The deck is locked by tournament ${lockedBy}` }); return; }
    // A copy or re-import of a sealed deck is an ordinary deck.
    const { sealed: _sealed, gameLength, ...rest } = deck;
    const ordinary = { ...rest, ...(gameLength !== undefined && gameLength !== 'sealed' ? { gameLength } : {}) };
    savePlayerDeck(playerName, ordinary as { id: string });
    sendJson(res, 201, { ok: true });
    lobbyLog.log('deck-saved', { player: playerName, deck: deck.id });
    emitEvent('deck.saved', { 'deck.card_count': deckCardCount(ordinary) });
  } },
  'GET /api/tournaments': { guard: 'session', context: 'tournaments', error: 'Failed to load tournaments', handle: ({ res }, playerName) => {
    sendJson(res, 200, listTournaments().map(t => tournamentSummary(t, playerName)));
  } },
  'POST /api/tournaments': { guard: 'admin', context: 'tournament-create', error: 'Failed to create tournament', handle: async ({ req, res }, adminName) => {
    const body = await readJson<{ name?: unknown; rounds?: unknown; maxPlayers?: unknown }>(req);
    const result = createTournament(adminName, body);
    sendTournamentResult(res, result, adminName, 201);
    if (result.ok) {
      lobbyLog.log('tournament-created', { admin: adminName, tournament: result.tournament.id });
      emitEvent('tournament.created', { 'tournament.id': result.tournament.id });
    }
  } },
  'GET /api/sealed': { guard: 'session', context: 'sealed', error: 'Failed to load sealed session', handle: ({ res }, playerName) => {
    sendSealedResult(res, getSealedSession(playerName));
  } },
  'GET /api/sealed/ai': { guard: 'session', context: 'sealed-ai', error: 'Failed to load the AI sealed deck', handle: ({ res }) => {
    // The mode only: the deck itself stays secret while it is in use.
    const week = currentAiSealedWeek();
    const view: AiSealedView = week && { week: week.week, modeId: week.modeId };
    sendJson(res, 200, view);
  } },
  'POST /api/sealed': { guard: 'session', context: 'sealed-start', error: 'Failed to start sealed session', handle: async ({ req, res }, playerName) => {
    const { modeId } = await readJson<{ modeId?: unknown }>(req);
    const result = startSealedSession(playerName, modeId);
    sendSealedResult(res, result);
    if (result.ok) {
      broadcastPlayerList();
      lobbyLog.log('sealed-started', { player: playerName, mode: result.session.modeId });
      emitEvent('sealed.started', { 'sealed.mode': result.session.modeId });
    }
  } },
  'PUT /api/sealed/deck': { guard: 'session', context: 'sealed-deck', error: 'Failed to save sealed deck', handle: async ({ req, res }, playerName) => {
    sendSealedResult(res, saveSealedDeck(playerName, await readJson<unknown>(req)));
  } },
  'POST /api/sealed/deck/auto-build': { guard: 'session', context: 'sealed-auto-build', error: 'Failed to build a sealed deck', handle: ({ res }, playerName) => {
    sendSealedResult(res, autoBuildSealedDeck(playerName));
  } },
  'GET /api/saves/check': { guard: 'session', context: 'save-check', error: 'Failed to check save', handle: ({ res, url }, playerName) => {
    const opponent = url.searchParams.get('opponent');
    if (!opponent) { sendJson(res, 400, { error: 'opponent required' }); return; }
    // opponent flows into the save-file path below — reject anything that is
    // not a valid player name so a `../` segment can never escape SAVE_DIR.
    if (!isValidPlayerName(opponent)) { sendJson(res, 400, { error: 'invalid opponent name' }); return; }
    const names = [playerName.toLowerCase(), opponent.toLowerCase()].sort();
    const key = names.join('_vs_');
    const saveExists = fs.existsSync(path.join(SAVE_DIR, `${key}.json`))
      || fs.existsSync(path.join(SAVE_DIR, `${key}-autosave.json`));
    sendJson(res, 200, { hasSave: saveExists });
  } },
  'POST /api/saves/delete': { guard: 'session', context: 'save-delete', error: 'Failed to delete save', handle: async ({ req, res }, playerName) => {
    const body = await readJson<{ opponent?: string }>(req);
    if (!body.opponent) { sendJson(res, 400, { error: 'opponent required' }); return; }
    // opponent flows into the unlink path below — reject anything that is not
    // a valid player name so a `../` segment can never escape SAVE_DIR.
    if (!isValidPlayerName(body.opponent)) { sendJson(res, 400, { error: 'invalid opponent name' }); return; }
    const names = [playerName.toLowerCase(), body.opponent.toLowerCase()].sort();
    const key = names.join('_vs_');
    for (const suffix of ['.json', '-autosave.json']) {
      const p = path.join(SAVE_DIR, `${key}${suffix}`);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    }
    sendJson(res, 200, { ok: true });
  } },
  'POST /api/card-requests': { guard: 'session', context: 'card-request', error: 'Failed to save card request', handle: async ({ req, res }, playerName) => {
    const { deckId, cardName } = await readJson<{ deckId?: string; cardName?: string }>(req);
    if (!deckId || !cardName) {
      sendJson(res, 400, { error: 'deckId and cardName are required' });
      return;
    }
    await sendCreditedAiRequest(res, playerName, 'card-request', (who) => {
      const decks = listPlayerDecks(playerName) as { id: string; name: string }[];
      const deckName = decks.find(d => d.id === deckId)?.name ?? deckId;
      return {
        body: `**${who}** requested card **${cardName}** for deck **${deckName}** (\`${deckId}\`).`,
        subject: `${who} requested card "${cardName}" for deck "${deckName}"`,
        keywords: { cardName, deckId, userName: playerName },
      };
    });
  } },
  'POST /api/certification-requests': { guard: 'session', context: 'certification-request', error: 'Failed to save certification request', handle: async ({ req, res }, playerName) => {
    const { cardId } = await readJson<{ cardId?: string }>(req);
    if (!cardId) {
      sendJson(res, 400, { error: 'cardId is required' });
      return;
    }
    await sendCreditedAiRequest(res, playerName, 'certification-request', (who) => {
      const def = loadCardPool()[cardId];
      const cardName = def ? def.name : cardId;
      return {
        body: `**${who}** requested certification for card **${cardName}** (\`${cardId}\`).`,
        subject: `${who} requested certification for "${cardName}"`,
        keywords: { cardId, cardName, userName: playerName },
      };
    });
  } },
  'GET /api/mail/inbox': { guard: 'session', context: 'mail-inbox', error: 'Failed to load inbox', handle: ({ res }, playerName) => {
    touchLastMailView(playerName);
    sendJson(res, 200, { messages: listInbox(playerName), unreadCount: countUnread(playerName), unreadAnnouncements: countUnreadAnnouncements(playerName) });
  } },
  'GET /api/mail/sent': { guard: 'session', context: 'mail-sent', error: 'Failed to load sent mail', handle: ({ res }, playerName) => {
    sendJson(res, 200, { messages: listSent(playerName) });
  } },
  'GET /api/mail/requests': { guard: 'session', context: 'mail-requests', error: 'Failed to load open requests', handle: ({ res }, playerName) => {
    sendJson(res, 200, { requests: listOpenRequests(playerName) });
  } },
  'POST /api/mail/send': { guard: 'session', context: 'player-mail', error: 'Failed to send mail', handle: async ({ req, res }, playerName) => {
    const body = await readJson<{
      recipients?: string[];
      subject?: string;
      topic?: MailTopic;
      body?: string;
    }>(req);
    if (!isRecipientList(body.recipients) || !body.subject || !body.topic || !body.body) {
      sendJson(res, 400, { error: 'recipients (a non-empty array of player names), subject, topic, and body are required' });
      return;
    }
    if (body.topic === 'feature-request' && shipwerkApi()) {
      const id = await fileRequest({ player: playerName, topic: body.topic, subject: body.subject, body: body.body, keywords: {} });
      sendJson(res, 200, { ok: true, id });
      return;
    }
    const id = sendMail(body.recipients, {
      from: playerName,
      sender: 'player',
      topic: body.topic,
      body: body.body,
      subject: body.subject,
      keywords: {},
      sentBy: playerName,
    });
    lobbyLog.log('player-mail', { id, from: playerName, recipients: body.recipients, topic: body.topic });
    sendJson(res, 200, { ok: true, id });
  } },
  'POST /api/mail/bug-report': { guard: 'session', context: 'bug-report', error: 'Failed to send bug report', handle: async ({ req, res }, playerName) => {
    const body = await readJson<{
      subject?: string;
      body?: string;
      otherPlayer?: string;
      category?: string;
      gameId?: string;
    }>(req);
    if (!body.subject || !body.body) {
      sendJson(res, 400, { error: 'subject and body are required' });
      return;
    }
    // "Visual & Play Improvement" reports share this endpoint, topic, and
    // recipient with bug reports (same AI queue, same priority) — only the
    // category keyword differs, so admin/ai can sort them apart without
    // touching the AI work-queue's topic-based routing. Validate against an
    // allowlist since this is client-supplied.
    const category = body.category === 'improvement' ? 'improvement' : 'bug';
    if (shipwerkApi()) {
      const id = await fileRequest({
        player: playerName, topic: 'bug-report', subject: body.subject, body: body.body,
        keywords: { category, ...(body.gameId ? { gameId: body.gameId } : {}) },
        otherPlayer: body.otherPlayer,
      });
      lobbyLog.log('bug-report', { id, from: playerName, otherPlayer: body.otherPlayer });
      emitEvent('bug_report.sent');
      sendJson(res, 200, { ok: true, id });
      return;
    }
    // No credit gate: filing is always allowed. An out-of-funds requestor's
    // report simply waits in the AI queue (run-ai skips it) until a top-up.
    const id = sendMail(['ai'], {
      from: playerName,
      sender: 'player',
      topic: 'bug-report',
      body: body.body,
      subject: body.subject,
      // gameId is a structured pointer to the game/replay alongside the
      // existing free-text "Game ID: X" line the client embeds in the body
      // (app.ts) — this lets the AI/admin recipient jump straight to the
      // matching replay instead of parsing free text. Optional: reports
      // filed from the lobby (no active game) omit it, same as before.
      keywords: { category, ...(body.gameId ? { gameId: body.gameId } : {}) },
    });
    // Place a sent copy in both players' sent folders
    const message = readMessage('ai', id);
    if (message) {
      writeSentCopy(playerName, message);
      if (body.otherPlayer && body.otherPlayer !== playerName) {
        writeSentCopy(body.otherPlayer, message);
      }
    }
    lobbyLog.log('bug-report', { id, from: playerName, otherPlayer: body.otherPlayer });
    emitEvent('bug_report.sent');
    sendJson(res, 200, { ok: true, id });
  } },
};

/**
 * Pattern API routes, tried in order after {@link API_ROUTES}. The first
 * route whose method matches and whose `re` matches the path wins.
 */
/** @internal */
export const API_PATTERN_ROUTES: readonly PatternRoute[] = [
  { method: 'GET', route: '/api/rules/{id}', re: /^\/api\/rules\/([0-9a-zA-Z.]+)$/, guard: 'session', context: 'rules-entry', error: 'Failed to load rule', handle: ({ res, params }) => {
    const id = params[0].toLowerCase();
    const entry = getRulesIndex().find(e => e.id.toLowerCase() === id);
    if (!entry) {
      sendJson(res, 404, { error: 'Rule not found' });
      return;
    }
    sendJson(res, 200, { entry });
  } },
  { method: 'GET', route: '/api/scoreboard/players/{player}', re: /^\/api\/scoreboard\/players\/(.*)$/, guard: 'session', context: 'scoreboard-player', error: 'Failed to load player games', handle: ({ res, url, params }) => {
    const name = decodeURIComponent(params[0]);
    if (!name) {
      sendJson(res, 400, { error: 'Player name is required' });
      return;
    }
    sendJson(res, 200, { name, games: loadPlayerGames(name, requestedFormat(url)) });
  } },

  // ---- Replay of a finished game ----

  { method: 'GET', route: '/api/replay/{gameId}/frames/{frame}', re: /^\/api\/replay\/([^/]+)\/frames\/(\d+)$/, guard: 'session', context: 'replay-frame', error: 'Failed to load replay frame', handle: ({ res, url, params }, playerName) => {
    const gameId = decodeURIComponent(params[0]);
    const frameIndex = parseInt(params[1], 10);
    const seat = url.searchParams.get('seat');
    if (!seat) {
      sendJson(res, 400, { error: 'A seat is required' });
      return;
    }
    if (replayAccess(gameId, seat, playerName) === 'forbidden') {
      sendJson(res, 403, { error: LIVE_REPLAY_FORBIDDEN });
      return;
    }
    const god = url.searchParams.get('god') === '1';
    const view = loadReplayFrame(gameId, frameIndex, seat, { god });
    if (!view) {
      const finished = loadReplayIndex(gameId)?.finished;
      sendJson(res, 404, {
        error: god && finished === false ? 'God view is only available for finished games' : 'No such replay frame',
      });
      return;
    }
    sendJson(res, 200, { view });
  } },
  { method: 'POST', route: '/api/replay/{gameId}/frames/{frame}/ask-ai', re: /^\/api\/replay\/([^/]+)\/frames\/(\d+)\/ask-ai$/, guard: 'session', context: 'replay-ask-ai', error: 'Failed to ask the AI', handle: async ({ req, res, params }) => {
    let body: Partial<ReplayAskRequest>;
    try {
      body = await readJson<Partial<ReplayAskRequest>>(req);
    } catch (err) {
      reportError(err, 'replay-ask-ai');
      sendJson(res, 400, { error: 'Invalid request body' });
      return;
    }
    if (typeof body.seat !== 'string' || !body.seat || (body.agent !== undefined && typeof body.agent !== 'string')) {
      sendJson(res, 400, { error: 'A seat is required' });
      return;
    }
    const result = await askReplay({
      gameId: decodeURIComponent(params[0]),
      frameIndex: parseInt(params[1], 10),
      seat: body.seat,
      agent: body.agent ?? REPLAY_ASK_AGENTS[0],
    });
    switch (result.status) {
      case 'ok':
        sendJson(res, 200, result);
        return;
      case 'busy':
        sendJson(res, 429, { error: 'Another question is being answered; try again shortly' });
        return;
      case 'timeout':
        sendJson(res, 504, { error: 'The AI ran out of time', status: 'timeout', agent: body.agent ?? REPLAY_ASK_AGENTS[0], message: 'The AI ran out of time' });
        return;
      default:
        if (result.reason === 'failed') {
          sendJson(res, 200, { status: 'error', message: result.message });
          return;
        }
        sendJson(res, result.reason === 'not-found' ? 404 : 400, { error: result.message });
    }
  } },
  { method: 'GET', route: '/api/replay/{gameId}', re: /^\/api\/replay\/([^/]+)$/, guard: 'session', context: 'replay', error: 'Failed to load replay', handle: ({ res, params }, playerName) => {
    const gameId = decodeURIComponent(params[0]);
    if (replayTimelineAccess(gameId, playerName) === 'forbidden') {
      sendJson(res, 403, { error: LIVE_REPLAY_FORBIDDEN });
      return;
    }
    const index = loadReplayIndex(gameId);
    if (!index) {
      sendJson(res, 404, { error: 'No replayable recording exists for this game' });
      return;
    }
    sendJson(res, 200, index);
  } },

  // ---- Admin screen (admin session required) ----

  { method: 'GET', route: '/api/admin/users/{player}', re: /^\/api\/admin\/users\/([^/]+)$/, guard: 'admin', context: 'admin-user', error: 'Failed to load user', handle: ({ res, params }) => {
    const profile = getPlayerProfile(decodeURIComponent(params[0]));
    if (!profile) { sendJson(res, 404, { error: 'Player not found' }); return; }
    const history = readCreditHistory(profile.name);
    sendJson(res, 200, {
      profile,
      history,
      games: loadPlayerGames(profile.name),
      pendingTopUp: pendingTopUp(history),
    });
  } },
  { method: 'POST', route: '/api/admin/users/{player}/credits/top-up', re: /^\/api\/admin\/users\/([^/]+)\/credits\/top-up$/, guard: 'admin', context: 'admin-top-up', error: 'Failed to add credits', handle: ({ res, params }, adminName) => {
    topUpPlayer(res, decodeURIComponent(params[0]), adminName, 'admin-top-up');
  } },
  { method: 'POST', route: '/api/admin/users/{player}/reset-stats', re: /^\/api\/admin\/users\/([^/]+)\/reset-stats$/, guard: 'admin', context: 'admin-reset-stats', error: 'Failed to reset stats', handle: ({ req, res, params }, adminName) =>
    resetStatsRoute(req, res, decodeURIComponent(params[0]), adminName) },
  { method: 'DELETE', route: '/api/admin/users/{player}', re: /^\/api\/admin\/users\/([^/]+)$/, guard: 'admin', context: 'admin-delete-account', error: 'Failed to delete account', handle: ({ req, res, params }, adminName) =>
    deleteAccountRoute(req, res, decodeURIComponent(params[0]), adminName) },
  { method: 'GET', route: '/api/admin/requests/{inbox}/{msgId}', re: /^\/api\/admin\/requests\/(ai|admin)\/([a-f0-9]+)$/, guard: 'admin', context: 'admin-request-view', error: 'Failed to load request', handle: ({ res, params: [inbox, msgId] }) => {
    // Deliberately not readMessage: viewing must not flip a 'new' request
    // to 'read', which would silently drop it from the AI work queue.
    const msg = listInbox(inbox).find(m => m.id === msgId);
    if (!msg) { sendJson(res, 404, { error: 'Request not found' }); return; }
    sendJson(res, 200, { ...msg, inbox });
  } },
  { method: 'DELETE', route: '/api/admin/requests/{inbox}/{msgId}', re: /^\/api\/admin\/requests\/(ai|admin)\/([a-f0-9]+)$/, guard: 'admin', context: 'admin-request-delete', error: 'Failed to delete request', handle: ({ res, params: [inbox, msgId] }, adminName) => {
    if (!deleteMessage(inbox, msgId)) { sendJson(res, 404, { error: 'Request not found' }); return; }
    lobbyLog.log('admin-request-delete', { admin: adminName, inbox, msgId });
    sendJson(res, 200, { ok: true });
  } },
  { method: 'POST', route: '/api/admin/requests/{inbox}/{msgId}/renew', re: /^\/api\/admin\/requests\/(ai|admin)\/([a-f0-9]+)\/renew$/, guard: 'admin', context: 'admin-request-renew', error: 'Failed to renew request', handle: ({ res, params: [inbox, msgId] }, adminName) => {
    if (peekMessage(inbox, msgId)?.keywords.shipwerkId) {
      sendJson(res, 409, { error: 'This request is handled in Shipwerk: retry it there' });
      return;
    }
    const updated = updateMessageStatus(inbox, msgId, 'new');
    if (!updated) { sendJson(res, 404, { error: 'Request not found' }); return; }
    lobbyLog.log('admin-request-renew', { admin: adminName, inbox, msgId });
    sendJson(res, 200, { ok: true, message: updated });
  } },

  // ---- Decks and mail ----

  { method: 'DELETE', route: '/api/my-decks/{deckId}', re: /^\/api\/my-decks\/(?!current$)(.*)$/, guard: 'session', context: 'delete-deck', error: 'Failed to delete deck', handle: ({ res, params }, playerName) => {
    const deckId = decodeURIComponent(params[0]);
    if (!deckId) { sendJson(res, 400, { error: 'Deck ID required' }); return; }
    if (isSealedDeckId(playerName, deckId)) { sendJson(res, 409, { error: 'The sealed deck is replaced by starting a new sealed session' }); return; }
    const lockedBy = deckLockedBy(playerName, deckId);
    if (lockedBy) { sendJson(res, 409, { error: `The deck is locked by tournament ${lockedBy}` }); return; }
    const deleted = deletePlayerDeck(playerName, deckId);
    if (deleted) {
      lobbyLog.log('deck-deleted', { player: playerName, deck: deckId });
      sendJson(res, 200, { ok: true });
    } else {
      sendJson(res, 404, { error: 'Deck not found' });
    }
  } },
  { method: 'GET', route: '/api/tournaments/{id}', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)$/, guard: 'session', context: 'tournament', error: 'Failed to load tournament', handle: ({ res, params }, playerName) => {
    const t = getTournament(params[0]);
    if (!t) { sendJson(res, 404, { error: 'Tournament not found' }); return; }
    sendJson(res, 200, tournamentDetails(t, playerName));
  } },
  { method: 'POST', route: '/api/tournaments/{id}/register', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)\/register$/, guard: 'session', context: 'tournament-register', error: 'Failed to register', handle: async ({ req, res, params }, playerName) => {
    const body = await readJson<{ deckId?: unknown }>(req);
    if (typeof body.deckId !== 'string' || !body.deckId) { sendJson(res, 400, { error: 'deckId is required' }); return; }
    const result = registerPlayer(params[0], playerName, body.deckId);
    sendTournamentResult(res, result, playerName);
    if (result.ok) lobbyLog.log('tournament-registered', { player: playerName, tournament: params[0], deck: body.deckId });
  } },
  { method: 'DELETE', route: '/api/tournaments/{id}/register', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)\/register$/, guard: 'session', context: 'tournament-withdraw', error: 'Failed to withdraw', handle: ({ res, params }, playerName) => {
    const result = withdrawPlayer(params[0], playerName);
    if (result.ok) advanceTournament(params[0]);
    sendTournamentResult(res, refreshed(result), playerName);
    if (result.ok) lobbyLog.log('tournament-withdrawn', { player: playerName, tournament: params[0] });
  } },
  { method: 'POST', route: '/api/tournaments/{id}/start', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)\/start$/, guard: 'admin', context: 'tournament-start', error: 'Failed to start tournament', handle: ({ res, params }, adminName) => {
    const result = startTournament(params[0], constructedRatings());
    sendTournamentResult(res, result, adminName);
    if (result.ok) {
      lobbyLog.log('tournament-started', { admin: adminName, tournament: params[0] });
      emitEvent('tournament.started', { 'tournament.id': result.tournament.id, 'tournament.player_count': result.tournament.entries.length });
    }
  } },
  { method: 'POST', route: '/api/tournaments/{id}/cancel', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)\/cancel$/, guard: 'admin', context: 'tournament-cancel', error: 'Failed to cancel tournament', handle: ({ res, params }, adminName) => {
    const result = cancelTournament(params[0]);
    sendTournamentResult(res, result, adminName);
    if (result.ok) lobbyLog.log('tournament-cancelled', { admin: adminName, tournament: params[0] });
  } },
  { method: 'POST', route: '/api/tournaments/{id}/matches/{round}/{player}/result', re: /^\/api\/tournaments\/([a-zA-Z0-9-]+)\/matches\/(\d{1,3})\/([^/]+)\/result$/, guard: 'admin', context: 'tournament-result', error: 'Failed to set result', handle: async ({ req, res, params }, adminName) => {
    const body = await readJson<{ winner?: unknown; force?: unknown }>(req);
    if (typeof body.winner !== 'string' || !body.winner) { sendJson(res, 400, { error: 'winner is required' }); return; }
    const result = setMatchResult(params[0], Number(params[1]), decodeURIComponent(params[2]), body.winner, body.force === true);
    if (result.ok) {
      lobbyLog.log('tournament-result', { admin: adminName, tournament: params[0], round: Number(params[1]), player: params[2], winner: body.winner });
      advanceTournament(params[0]);
    }
    sendTournamentResult(res, refreshed(result), adminName);
  } },
  { method: 'POST', route: '/api/sealed/open/{count}', re: /^\/api\/sealed\/open\/(\d{1,3})$/, guard: 'session', context: 'sealed-open', error: 'Failed to open product', handle: ({ res, params }, playerName) => {
    sendSealedResult(res, openSealedProduct(playerName, Number(params[0])));
  } },
  { method: 'GET', route: '/api/mail/inbox/{msgId}', re: /^\/api\/mail\/inbox\/([a-f0-9]+)$/, guard: 'session', context: 'mail-read', error: 'Failed to read message', handle: ({ res, params }, playerName) => {
    const msg = readMessage(playerName, params[0]);
    if (!msg) { sendJson(res, 404, { error: 'Message not found' }); return; }
    sendJson(res, 200, msg);
  } },
  { method: 'DELETE', route: '/api/mail/inbox/{msgId}', re: /^\/api\/mail\/inbox\/([a-f0-9]+)$/, guard: 'session', context: 'mail-delete', error: 'Failed to delete message', handle: ({ res, params }, playerName) => {
    const deleted = deleteMessage(playerName, params[0]);
    if (!deleted) { sendJson(res, 404, { error: 'Message not found' }); return; }
    sendJson(res, 200, { ok: true });
  } },
  { method: 'POST', route: '/api/mail/inbox/{msgId}/{action}', re: /^\/api\/mail\/inbox\/([a-f0-9]+)\/(approve|decline)$/, guard: 'session', context: 'mail-review', error: 'Failed to process review', handle: async ({ req, res, params: [msgId, action] }, playerName) => {
    if (!REVIEWER_PLAYERS.includes(playerName)) { sendJson(res, 403, { error: 'Only reviewers can approve or decline' }); return; }

    // Parse optional body for decline comments
    let comments = '';
    try {
      const raw = await readJson<{ comments?: string }>(req);
      comments = raw.comments ?? '';
    } catch {
      // expected-input: an empty or invalid body is not a crash; comments stay empty.
      // No body or invalid JSON — comments stay empty
    }

    const newStatus = action === 'approve' ? 'approved' : 'declined';
    const updated = updateMessageStatus(playerName, msgId, newStatus);
    if (!updated) { sendJson(res, 404, { error: 'Message not found' }); return; }
    lobbyLog.log(`mail-${action}`, { player: playerName, msgId });

    // Feature-request follow-up messages
    if (updated.topic === 'feature-request') {
      if (action === 'decline') {
        sendMail([updated.from], {
          from: playerName,
          sender: 'player',
          topic: 'feature-reply',
          subject: `Feature Request Declined: ${updated.subject}`,
          body: `Your feature request was declined.\n\n> ${updated.body.split('\n').join('\n> ')}`,
          keywords: {},
          replyTo: msgId,
        });
      } else {
        sendMail(['ai'], {
          from: playerName,
          sender: 'player',
          topic: 'feature-planning-request',
          subject: `Plan Feature: ${updated.subject}`,
          body: updated.body,
          keywords: {},
          replyTo: msgId,
          sentBy: playerName,
        });
      }
    }

    // Review-request approval: deliver the reply that handle-mail stashed as
    // pendingReplyJson in the review-request's keywords. This is the first
    // (and only) requestor-visible mail for the entire processing cycle.
    if (updated.topic === 'review-request' && action === 'approve' && updated.keywords.pendingReplyJson) {
      try {
        const pending = JSON.parse(updated.keywords.pendingReplyJson) as {
          recipient: string;
          topic: MailTopic;
          subject: string;
          body: string;
          keywords: Record<string, string>;
          replyTo?: string;
        };
        // Double-send guard. The requestor reply can be delivered by TWO
        // finalizers: this lobby approval, and the run-ai loop's PR-finalize
        // sweep (which resolves a merged PR to 'success'). Whichever runs
        // first transitions the ORIGINAL request message to a terminal
        // 'success'/'failed'. If the sweep already sent this reply and marked
        // the original terminal, approving here must NOT send it again — it
        // only records the reviewer's verdict on the review-request.
        const originalId = pending.replyTo ?? pending.keywords?.originalMessageId ?? '';
        // peekMessage, not readMessage: readMessage flips a 'new' message
        // to 'read', and a request the admin just RENEWED back into the AI
        // work queue is exactly status 'new' — reading it here silently
        // dropped it from the queue (listUnhandledRequests filters on
        // status === 'new'), and the finalize below then stamped it
        // 'success', fully undoing the renew with no error anywhere. Same
        // rule the admin request-view route documents. A renewed original
        // also must not be finalized: the admin asked for it to run again.
        const original = originalId ? peekMessage('ai', originalId) : null;
        const disposition = reviewFinalizeDisposition(original);
        if (disposition !== 'send-and-finalize') {
          lobbyLog.log('review-reply-skipped', {
            msgId,
            originalId,
            reason: disposition === 'skip-requeued'
              ? 'original re-queued for the AI'
              : `original already ${original?.status}`,
          });
        } else if (pending.recipient && pending.topic) {
          sendMail([pending.recipient], {
            from: getDisplayName('ai'),
            sender: 'ai',
            topic: pending.topic,
            subject: pending.subject,
            body: pending.body,
            keywords: pending.keywords ?? {},
            ...(pending.replyTo ? { replyTo: pending.replyTo } : {}),
            sentBy: 'ai',
          });
          lobbyLog.log('review-reply-sent', { msgId, recipient: pending.recipient, topic: pending.topic });
          // Mark the original request terminal so the run-ai sweep skips it.
          if (originalId) updateMessageStatus('ai', originalId, 'success');
        } else {
          lobbyLog.log('review-reply-invalid', { msgId, reason: 'missing recipient or topic' });
        }
      } catch (err) {
        reportError(err, 'review-reply');
        lobbyLog.log('review-reply-failed', { msgId, error: String(err) });
      }
    }

    // Review-request decline: send a review-fix-request to AI with reviewer comments
    if (updated.topic === 'review-request' && action === 'decline') {
      const reviewBody = comments
        ? `## Review Comments\n\n${comments}\n\n---\n\n## Original Review\n\n${updated.body}`
        : `## Review Declined\n\nThe reviewer declined without specific comments.\n\n---\n\n## Original Review\n\n${updated.body}`;

      sendMail(['ai'], {
        from: playerName,
        sender: 'player',
        topic: 'review-fix-request',
        subject: `Fix Review: ${updated.subject.replace(/^Review:\s*/, '')}`,
        body: reviewBody,
        keywords: { ...updated.keywords, reviewedBy: playerName, reviewRequestId: msgId },
        replyTo: msgId,
        sentBy: playerName,
      });
    }

    sendJson(res, 200, { ok: true });
  } },
  { method: 'POST', route: '/api/mail/inbox/{msgId}/implement', re: /^\/api\/mail\/inbox\/([a-f0-9]+)\/implement$/, guard: 'session', context: 'mail-implement', error: 'Failed to send implementation request', handle: ({ res, params: [msgId] }, playerName) => {
    if (!REVIEWER_PLAYERS.includes(playerName)) { sendJson(res, 403, { error: 'Only reviewers can implement' }); return; }
    const msg = readMessage(playerName, msgId);
    if (!msg) { sendJson(res, 404, { error: 'Message not found' }); return; }
    if (msg.topic !== 'feature-planning-reply') { sendJson(res, 400, { error: 'Only planning replies can be implemented' }); return; }

    sendMail(['ai'], {
      from: playerName,
      sender: 'player',
      topic: 'feature-implementation-request',
      subject: `Implement: ${msg.subject}`,
      body: msg.body,
      keywords: {
        ...(msg.keywords.originalMessageId ? { originalMessageId: msg.keywords.originalMessageId } : {}),
        ...(msg.keywords.originalRequestor ? { originalRequestor: msg.keywords.originalRequestor } : {}),
        planningReplyId: msgId,
      },
      replyTo: msgId,
      sentBy: playerName,
    });
    lobbyLog.log('mail-implement', { player: playerName, msgId });
    sendJson(res, 200, { ok: true });
  } },
];


/** Exact-path system API routes (master key checked by the caller), keyed by `<METHOD> <path>`. */
const SYSTEM_ROUTES: Partial<Record<string, ExactRoute>> = {
  'POST /api/system/mail': { guard: 'none', context: 'system-mail', error: 'Failed to send mail', handle: async ({ req, res }) => {
    const body = await readJson<{
      recipients?: string[];
      from?: string;
      sender?: MailSender;
      topic?: MailTopic;
      body?: string;
      subject?: string;
      keywords?: Record<string, string>;
      sentBy?: string;
      replyTo?: string;
    }>(req);
    if (!isRecipientList(body.recipients) || !body.from || !body.sender || !body.topic || !body.body || !body.subject) {
      sendJson(res, 400, { error: 'recipients (a non-empty array of player names), from, sender, topic, body, and subject are required' });
      return;
    }
    const id = sendMail(body.recipients, {
      from: body.from,
      sender: body.sender,
      topic: body.topic,
      body: body.body,
      subject: body.subject,
      keywords: body.keywords ?? {},
      sentBy: body.sentBy,
      replyTo: body.replyTo,
    });
    lobbyLog.log('system-mail', { id, recipients: body.recipients, topic: body.topic });
    sendJson(res, 200, { ok: true, id });
  } },
  /**
   * The newest launched game, for an Ask AI observer to attach to
   * (`specs/2026-08-17-ask-ai-observer.md`). `?since=<ISO>` restricts it to
   * games launched after that instant, which is how `bin/observe --new`
   * waits for the next game rather than the running one.
   *
   * Dev-only on top of the master key: the observer reads the game log off
   * the server's own disk, so it is a development tool by construction.
   */
  'GET /api/system/observer-target': { guard: 'raw', handle: ({ res, url }) => {
    if (!DEV) {
      sendJson(res, 403, { error: 'observer-target is only available in development mode' });
      return;
    }
    const since = url.searchParams.get('since') ?? undefined;
    if (since !== undefined && Number.isNaN(Date.parse(since))) {
      sendJson(res, 400, { error: 'since must be an ISO 8601 timestamp' });
      return;
    }
    const observerName = url.searchParams.get('name') ?? 'Observer';
    const target = newestObserverTarget(observerName, since);
    if (!target) {
      sendJson(res, 404, { error: 'no game' });
      return;
    }
    lobbyLog.log('observer-target', { port: target.port, gameId: target.gameId, observerName });
    sendJson(res, 200, target);
  } },
  'GET /api/system/ai-requests': { guard: 'none', context: 'system-ai-requests', error: 'Failed to list requests', handle: ({ res, url }) => {
    const includeAll = url.searchParams.get('all') === 'true';
    const requests = listUnhandledRequests(['ai', 'admin'], { includeAll });
    sendJson(res, 200, { requests });
  } },
  'GET /api/system/players': { guard: 'raw', handle: ({ res }) => {
    sendJson(res, 200, { users: listPlayers(), initialCredits: DEFAULT_CREDITS });
  } },
  'POST /api/system/players/top-up-low-credits': { guard: 'none', context: 'system-top-up-low', error: 'Failed to add credits', handle: async ({ req, res }) => {
    const result = topUpLowCredits(await readTopUpActor(req));
    sendJson(res, result.failed.length > 0 ? 500 : 200, result);
  } },
  'POST /api/system/notify': { guard: 'none', context: 'system-notify', error: 'Failed to send notification', handle: async ({ req, res }) => {
    const body = await readJson<{ message?: string }>(req);
    if (!body.message) { sendJson(res, 400, { error: 'message is required' }); return; }
    broadcastNotification(body.message);
    lobbyLog.log('system-notify', { message: body.message });
    sendJson(res, 200, { ok: true });
  } },
  'POST /api/system/reboot': { guard: 'none', context: 'system-reboot', error: 'Failed to initiate reboot', handle: async ({ req, res }) => {
    const body = await readJson<{ message?: string }>(req);
    const announcement = body.message ?? 'Server is rebooting. Please wait...';
    broadcastNotification(announcement);
    lobbyLog.log('reboot-initiated', { message: announcement });
    shutdownAllGames();
    sendJson(res, 200, { ok: true });
    // Give WebSocket messages time to flush, then exit
    setTimeout(() => process.exit(0), 500);
  } },
  'POST /api/system/reload-clients': { guard: 'none', context: 'force-reload', error: 'Failed to broadcast reload', handle: ({ res }) => {
    broadcastForceReload();
    lobbyLog.log('force-reload');
    sendJson(res, 200, { ok: true });
  } },
};

/**
 * Pattern system API routes (master key checked by the caller), tried in
 * order after {@link SYSTEM_ROUTES}.
 */
/** @internal */
export const SYSTEM_PATTERN_ROUTES: readonly PatternRoute[] = [
  { method: 'PUT', route: '/api/system/mail/{player}/{msgId}', re: /^\/api\/system\/mail\/([a-z-]+)\/([a-f0-9]+)$/, guard: 'none', context: 'system-mail-update', error: 'Failed to update message', handle: async ({ req, res, params: [playerName, msgId] }) => {
    const body = await readJson<{ status?: MailStatus; success?: boolean; keywords?: Record<string, string> }>(req);
    if (!body.status) { sendJson(res, 400, { error: 'status is required' }); return; }
    const updated = updateMessageStatus(playerName, msgId, body.status, body.success, body.keywords);
    if (!updated) { sendJson(res, 404, { error: 'Message not found' }); return; }
    lobbyLog.log('system-mail-update', { player: playerName, msgId, status: body.status, success: body.success });
    sendJson(res, 200, { ok: true, message: updated });
  } },
  { method: 'DELETE', route: '/api/system/mail/{player}/{msgId}', re: /^\/api\/system\/mail\/([a-z-]+)\/([a-f0-9]+)$/, guard: 'none', context: 'system-mail-delete', error: 'Failed to delete message', handle: ({ res, params: [playerName, msgId] }) => {
    const deleted = deleteMessage(playerName, msgId);
    if (!deleted) { sendJson(res, 404, { error: 'Message not found' }); return; }
    lobbyLog.log('system-mail-delete', { player: playerName, msgId });
    sendJson(res, 200, { ok: true });
  } },
  // The Mail badge's count for an inbox, e.g. 'admin', so an outside
  // dashboard can say there is mail waiting without reading any of it.
  { method: 'GET', route: '/api/system/mail/{player}/unread', re: /^\/api\/system\/mail\/([a-z-]+)\/unread$/, guard: 'none', context: 'system-mail-unread', error: 'Failed to count unread mail', handle: ({ res, params }) => {
    sendJson(res, 200, { unreadCount: countUnread(params[0]) });
  } },
  { method: 'POST', route: '/api/system/players/{player}/credits/top-up', re: /^\/api\/system\/players\/([^/]+)\/credits\/top-up$/, guard: 'none', context: 'system-top-up', error: 'Failed to add credits', handle: async ({ req, res, params }) => {
    topUpPlayer(res, decodeURIComponent(params[0]), await readTopUpActor(req), 'system-top-up');
  } },
  { method: 'POST', route: '/api/system/players/{player}/reset-stats', re: /^\/api\/system\/players\/([^/]+)\/reset-stats$/, guard: 'none', context: 'system-reset-stats', error: 'Failed to reset stats', handle: ({ req, res, params }) =>
    resetStatsRoute(req, res, decodeURIComponent(params[0]), 'system') },
  { method: 'DELETE', route: '/api/system/players/{player}', re: /^\/api\/system\/players\/([^/]+)$/, guard: 'none', context: 'system-delete-account', error: 'Failed to delete account', handle: ({ req, res, params }) =>
    deleteAccountRoute(req, res, decodeURIComponent(params[0]), 'system') },
  { method: 'GET', route: '/api/system/players/{player}/credits', re: /^\/api\/system\/players\/([^/]+)\/credits$/, guard: 'none', context: 'system-credits-read', error: 'Failed to read credits', handle: ({ res, params }) => {
    const playerName = decodeURIComponent(params[0]);
    if (!findPlayer(playerName)) { sendJson(res, 404, { error: 'Player not found' }); return; }
    sendJson(res, 200, { name: playerName, credits: getCredits(playerName) });
  } },
  { method: 'POST', route: '/api/system/players/{player}/credits', re: /^\/api\/system\/players\/([^/]+)\/credits$/, guard: 'none', context: 'system-credits', error: 'Failed to update credits', handle: async ({ req, res, params }) => {
    const playerName = decodeURIComponent(params[0]);
    const body = await readJson<{ mode?: 'add' | 'set'; amount?: number; reason?: string }>(req);
    if (body.mode !== 'add' && body.mode !== 'set') {
      sendJson(res, 400, { error: "mode must be 'add' or 'set'" }); return;
    }
    if (typeof body.amount !== 'number' || !Number.isFinite(body.amount) || !Number.isInteger(body.amount)) {
      sendJson(res, 400, { error: 'amount must be an integer' }); return;
    }
    const reason = body.reason && body.reason.trim() ? body.reason.trim() : 'Manual adjustment';
    const result = updateCredits(playerName, body.mode, body.amount, reason);
    if (!result) { sendJson(res, 404, { error: 'Player not found' }); return; }
    lobbyLog.log('system-credits', { player: playerName, mode: body.mode, amount: body.amount, delta: result.delta, balance: result.balance, reason });
    sendJson(res, 200, { name: playerName, ...result });
  } },
  { method: 'GET', route: '/api/system/games/{gameId}/{kind}', re: /^\/api\/system\/games\/([a-z0-9-]+)\/(log|cards)$/, guard: 'raw', handle: ({ res, params: [gameId, kind] }) => {
    const fileName = kind === 'log' ? `${gameId}.jsonl` : `${gameId}-cards.json`;
    const logDir = gameLogDir();
    const filePath = path.join(logDir, fileName);
    // Defence in depth against path-traversal — the regex already forbids `.` and `/`.
    if (!filePath.startsWith(logDir + path.sep)) {
      sendJson(res, 400, { error: 'Invalid game ID' });
      return;
    }
    if (!fs.existsSync(filePath)) {
      sendJson(res, 404, { error: `No ${kind} file for game ${gameId}` });
      return;
    }
    const contentType = kind === 'log' ? 'application/x-ndjson' : 'application/json';
    res.writeHead(200, { 'Content-Type': contentType });
    const stream = fs.createReadStream(filePath);
    stream.pipe(res);
    stream.on('error', (err) => {
      reportError(err, 'system-game-log');
      lobbyLog.log('error', { context: 'system-game-log', gameId, kind, error: String(err) });
      if (!res.headersSent) sendJson(res, 500, { error: 'Failed to read file' });
      else res.end();
    });
  } },
];


/** Main HTTP request handler. */
export async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const urlPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const method = req.method ?? 'GET';

  // Live reload SSE
  if (DEV && urlPath === '/__livereload') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' });
    // Announce which server process this is; a page served by an earlier
    // process reloads itself on seeing a different boot id (see BOOT_ID).
    res.write(`data: boot:${BOOT_ID}\n\n`);
    reloadClients.add(res);
    req.on('close', () => reloadClients.delete(res));
    return;
  }

  // ---- API routes (one server span per request) ----

  if (urlPath.startsWith('/api/')) {
    await runServerSpan(req, res, async (setRoute) => {
      // Exact (method, path) routes, then pattern routes in list order. No
      // pattern route matches an exact route's path, so exact-first dispatch
      // keeps the original first-match routing.
      const apiRoute = await dispatchRoute(API_ROUTES, API_PATTERN_ROUTES, { req, res, url }, method, urlPath, setRoute);
      if (apiRoute) return;

      // ---- System API (master key required) ----

      if (urlPath.startsWith('/api/system/')) {
        const authHeader = req.headers.authorization ?? '';
        const key = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
        if (key !== MASTER_KEY) {
          sendJson(res, 403, { error: 'Invalid master key' });
          return;
        }
        const systemRoute = await dispatchRoute(SYSTEM_ROUTES, SYSTEM_PATTERN_ROUTES, { req, res, url }, method, urlPath, setRoute);
        if (!systemRoute) sendJson(res, 404, { error: 'Unknown system endpoint' });
        return;
      }

      // Unknown API path: fall through to the static handler as before.
      await serveFallback(res, urlPath);
    });
    return;
  }

  await serveFallback(res, urlPath);
}

/** Card image proxy, then static files from `public/`. */
async function serveFallback(res: http.ServerResponse, urlPath: string): Promise<void> {
  // ---- Card image proxy ----
  if (urlPath.startsWith('/cards/images/')) {
    try {
      const handled = await handleImageRequest(urlPath, res);
      if (handled) return;
    } catch (err) {
      reportError(err, 'image-handler');
      lobbyLog.log('error', { context: 'image-handler', error: String(err) });
      if (!res.headersSent) { res.writeHead(500); res.end('Internal server error'); }
      return;
    }
  }

  // ---- Static files ----
  const filePath = path.join(WEB_CLIENT_PUBLIC, urlPath);
  if (!filePath.startsWith(WEB_CLIENT_PUBLIC)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  const ext = path.extname(filePath);
  const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';

  // The HTML shell and its bundled assets change on every redeploy and have
  // no content hash in their filenames, so instruct the browser to always
  // revalidate rather than serving a stale cached copy. (Hashed/long-lived
  // assets like card images set their own long max-age above.)
  const NO_CACHE_EXTS = new Set(['.html', '.css', '.js']);
  const cacheHeader: Record<string, string> = NO_CACHE_EXTS.has(ext)
    ? { 'Cache-Control': 'no-cache' }
    : {};

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (ext === '.html') {
      const reloadInject = DEV ? RELOAD_SCRIPT : '';
      const html = data.toString()
        .replace('</head>', `${CONFIG_SCRIPT}</head>`)
        .replace('</body>', `${reloadInject}</body>`);
      res.writeHead(200, { 'Content-Type': contentType, ...cacheHeader });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'Content-Type': contentType, ...cacheHeader });
    res.end(data);
  });
}
