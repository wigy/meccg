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
 * - GET /api/mail/inbox — list inbox messages with unread count
 * - GET /api/mail/requests — the player's open requests with AI-queue positions
 * - GET /api/mail/inbox/:id — read a message (marks as read)
 * - DELETE /api/mail/inbox/:id — delete a message (moves to deleted folder)
 * - POST /api/mail/bug-report — file a bug report or visual/play improvement suggestion (delivers to AI, copies to both players' sent)
 * - GET /api/changelog — the repository CHANGELOG.md as markdown (any session)
 * - GET /api/scoreboard — per-player completed-game tallies, most games first
 * - GET /api/scoreboard/players/:name — every completed game for one player, newest first
 * - GET /api/games/mine — the caller's own games: in progress, unfinished (saved but not
 *   currently connected), and recently finished
 * - GET /api/replay/:gameId — the replay timeline (seats + one entry per recorded transition)
 * - GET /api/replay/:gameId/frames/:index?seat=ID — one recorded state, projected for that seat
 * - GET /api/admin/users — all accounts with name, display name, email, credits (admin session)
 * - GET /api/admin/users/:name — one account's full data, credit history, games (admin session)
 * - POST /api/admin/users/:name/credits/top-up — add 1.5× consumption-since-last-addition, rounded
 *   up to the nearest hundred (admin session)
 * - GET /api/admin/requests — open (status 'new') requests across the AI/admin inboxes (admin session)
 * - GET /api/admin/requests/old?offset=N — handled requests, newest first, 50 per page (admin session)
 * - GET /api/admin/requests/:inbox/:id — one request's full message, without marking it read (admin session)
 * - DELETE /api/admin/requests/:inbox/:id — delete a request (admin session)
 * - POST /api/admin/requests/:inbox/:id/renew — set a request back to 'new', re-queueing it (admin session)
 * - POST /api/admin/yell — broadcast a message toast to every player online (admin session)
 * - POST /api/admin/mail-all — send a mail to every non-system player (admin session)
 * - GET /api/saves/check?opponent=NAME — check if a saved game exists
 * - POST /api/saves/delete — delete saved game files for an opponent
 * - GET /api/system/mail/:player/unread — unread count of a player's inbox, as the Mail badge counts it (master key)
 * - GET /api/system/ai-requests[?all=true] — list unhandled (or with all=true, every) AI request (master key)
 * - GET /api/system/players — all accounts with name, display name, email, credits (master key)
 * - GET /api/system/players/:name/credits — read credit balance (master key)
 * - POST /api/system/players/:name/credits — add/set credits with audit entry (master key)
 * - POST /api/system/players/:name/credits/top-up — the admin screen's top-up: add 1.5×
 *   consumption-since-last-addition, rounded up to the nearest hundred (master key)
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
import { cardImageRawUrl, loadCardPool } from '@meccg/shared';
import { DEV, MASTER_KEY, PUBLIC_URL, REVIEWER_PLAYERS, isAdminPlayer } from '../config.js';
import { broadcastNotification, broadcastForceReload, newestObserverTarget, getOwnActiveGame } from '../lobby/lobby.js';
import { shutdownAllGames } from '../games/launcher.js';
import { listModels } from '../games/models.js';
import { loadScoreboard, loadPlayerGames } from '../games/scoreboard.js';
import { listMySavedGames } from '../games/my-games.js';
import { gameLogDir, loadReplayIndex, loadReplayFrame } from '../games/replay.js';
import { sendMail, isRecipientList, writeSentCopy, listInbox, listSent, listOpenRequests, peekMessage, readMessage, reviewFinalizeDisposition, deleteMessage, updateMessageStatus, countUnread, countUnreadAnnouncements, listUnhandledRequests } from '../mail/store.js';
import type { MailSender, MailStatus, MailTopic } from '../mail/types.js';
import { lobbyLog } from '../lobby-log.js';
import { findPlayer, findPlayerByEmail, createPlayer, isValidPlayerName, listPlayerDecks, listCatalogDecks, findDeckById, savePlayerDeck, deletePlayerDeck, getCurrentDeck, setCurrentDeck, getDisplayName, setDisplayName, touchLastMailView, getCredits, setPasswordHash, readCreditHistory, updateCredits, listPlayers, getPlayerProfile, pendingTopUp, DEFAULT_CREDITS } from '../players/store.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { signLobbyToken, signPasswordResetToken, verifyPasswordResetToken, passwordFingerprint } from '../auth/jwt.js';
import { isEmailEnabled, sendEmail } from '../email/smtp.js';
import { getSessionPlayer, setSessionCookie, clearSessionCookie } from '../auth/session.js';

const IMAGE_CACHE_DIR = process.env.IMAGE_CACHE_DIR ?? path.join(os.homedir(), '.meccg', 'image-cache');
const SAVE_DIR = process.env.SAVE_DIR ?? path.join(os.homedir(), '.meccg', 'saves');
const WEB_CLIENT_PUBLIC = path.join(__dirname, '../../public');
const CHANGELOG_PATH = path.join(__dirname, '../../../../CHANGELOG.md');

const LOBBY_VERSION: string = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf-8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

/** Names that cannot be registered by players. Checked case-insensitively. */
const RESTRICTED_NAMES = new Set(['ai', 'server', 'admin']);

/** Minimum time between two password-reset emails to the same account. */
const RESET_EMAIL_COOLDOWN_MS = 60_000;

/** When each account was last sent a password-reset email (epoch ms). */
const lastResetEmailAt = new Map<string, number>();

/** Base URL for links in outgoing email: PUBLIC_URL, else the request's own host. */
function publicBaseUrl(req: http.IncomingMessage): string {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0] ?? 'http';
  return `${proto}://${req.headers.host ?? 'localhost'}`;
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
    req.on('error', reject);
  });
}

/** Send a JSON response. */
function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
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
      res.on('error', reject);
    }).on('error', reject);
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
  } catch {
    // Cache miss
  }

  const rawUrl = cardImageRawUrl(set, filename);
  try {
    const data = await httpsGet(rawUrl);
    fs.promises.mkdir(cacheDir, { recursive: true })
      .then(() => fs.promises.writeFile(cachePath, data))
      .catch((err: unknown) => lobbyLog.log('error', { context: 'image-cache', path: cachePath, error: (err as Error).message }));
    res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'public, max-age=86400' });
    res.end(data);
  } catch (err) {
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

  // ---- API routes ----

  if (urlPath === '/api/register' && method === 'POST') {
    await tryRoute(res, 'register', 'Registration failed', async () => {
      const body = JSON.parse(await readBody(req)) as { name?: string; email?: string; password?: string; displayName?: string };
      const { name, email, password, displayName } = body;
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
    });
    return;
  }

  if (urlPath === '/api/login' && method === 'POST') {
    await tryRoute(res, 'login', 'Login failed', async () => {
      const body = JSON.parse(await readBody(req)) as { name?: string; password?: string };
      const { name, password } = body;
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
      sendJson(res, 200, { name: player.name, isReviewer: REVIEWER_PLAYERS.includes(player.name), isAdmin: isAdminPlayer(player.name), credits: getCredits(player.name) });
      lobbyLog.log('login', { name: player.name });
    });
    return;
  }

  if (urlPath === '/api/forgot-password' && method === 'POST') {
    await tryRoute(res, 'forgot-password', 'Password reset failed', async () => {
      const body = JSON.parse(await readBody(req)) as { login?: string };
      const login = body.login?.trim();
      if (!login) {
        sendJson(res, 400, { error: 'Player name or email is required' });
        return;
      }
      if (!isEmailEnabled()) {
        sendJson(res, 503, { error: 'Email is not available on this server' });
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

      const link = `${publicBaseUrl(req)}/?reset=${signPasswordResetToken(player.name, player.passwordHash)}`;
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
    });
    return;
  }

  if (urlPath === '/api/reset-password' && method === 'POST') {
    await tryRoute(res, 'reset-password', 'Password reset failed', async () => {
      const body = JSON.parse(await readBody(req)) as { token?: string; password?: string };
      const { token, password } = body;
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
      sendJson(res, 200, { name: player.name, isReviewer: REVIEWER_PLAYERS.includes(player.name), isAdmin: isAdminPlayer(player.name), credits: getCredits(player.name) });
      lobbyLog.log('password-reset', { name: player.name });
    });
    return;
  }

  if (urlPath === '/api/logout' && method === 'POST') {
    clearSessionCookie(res);
    sendJson(res, 200, { ok: true });
    return;
  }

  if (urlPath === '/api/me' && method === 'GET') {
    await authedRoute(req, res, 'me', 'Failed to load player info', (playerName) => {
      sendJson(res, 200, { name: playerName, displayName: getDisplayName(playerName), isReviewer: REVIEWER_PLAYERS.includes(playerName), isAdmin: isAdminPlayer(playerName), credits: getCredits(playerName) });
    });
    return;
  }

  if (urlPath === '/api/me/credits/history' && method === 'GET') {
    await authedRoute(req, res, 'credits-history', 'Failed to load credit history', (playerName) => {
      sendJson(res, 200, {
        credits: getCredits(playerName),
        history: readCreditHistory(playerName),
      });
    });
    return;
  }

  if (urlPath === '/api/me/display-name' && method === 'PUT') {
    await authedRoute(req, res, 'display-name', 'Failed to update display name', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as { displayName?: string };
      if (!body.displayName || body.displayName.length < 2 || body.displayName.length > 30) {
        sendJson(res, 400, { error: 'Display name must be 2-30 characters' });
        return;
      }
      setDisplayName(playerName, body.displayName);
      sendJson(res, 200, { ok: true, displayName: body.displayName });
    });
    return;
  }

  if (urlPath === '/api/changelog' && method === 'GET') {
    await authedRoute(req, res, 'changelog', 'Failed to load changelog', () => {
      sendJson(res, 200, { markdown: fs.readFileSync(CHANGELOG_PATH, 'utf-8') });
    });
    return;
  }

  // ---- Scoreboard ----

  if (urlPath === '/api/scoreboard' && method === 'GET') {
    await authedRoute(req, res, 'scoreboard', 'Failed to load scoreboard', () => {
      sendJson(res, 200, { rows: loadScoreboard() });
    });
    return;
  }

  if (urlPath.startsWith('/api/scoreboard/players/') && method === 'GET') {
    await authedRoute(req, res, 'scoreboard-player', 'Failed to load player games', () => {
      const name = decodeURIComponent(urlPath.slice('/api/scoreboard/players/'.length));
      if (!name) {
        sendJson(res, 400, { error: 'Player name is required' });
        return;
      }
      sendJson(res, 200, { name, games: loadPlayerGames(name) });
    });
    return;
  }

  // ---- My Games ----

  if (urlPath === '/api/games/mine' && method === 'GET') {
    await authedRoute(req, res, 'games-mine', 'Failed to load your games', (playerName) => {
      const inProgress = getOwnActiveGame(playerName);
      // A game already shown as "in progress" also has a save/autosave on
      // disk (written continuously, not just at game-over) — exclude its
      // opponent from "unfinished" so it is not listed twice.
      const unfinished = listMySavedGames(playerName)
        .filter(g => g.opponent.toLowerCase() !== inProgress?.opponent.toLowerCase());
      sendJson(res, 200, { inProgress, unfinished, finished: loadPlayerGames(playerName) });
    });
    return;
  }

  // ---- Replay of a finished game ----

  const replayFrameMatch = urlPath.match(/^\/api\/replay\/([^/]+)\/frames\/(\d+)$/);
  if (replayFrameMatch && method === 'GET') {
    await authedRoute(req, res, 'replay-frame', 'Failed to load replay frame', () => {
      const gameId = decodeURIComponent(replayFrameMatch[1]);
      const frameIndex = parseInt(replayFrameMatch[2], 10);
      const seat = url.searchParams.get('seat');
      if (!seat) {
        sendJson(res, 400, { error: 'A seat is required' });
        return;
      }
      const view = loadReplayFrame(gameId, frameIndex, seat);
      if (!view) {
        sendJson(res, 404, { error: 'No such replay frame' });
        return;
      }
      sendJson(res, 200, { view });
    });
    return;
  }

  const replayMatch = urlPath.match(/^\/api\/replay\/([^/]+)$/);
  if (replayMatch && method === 'GET') {
    await authedRoute(req, res, 'replay', 'Failed to load replay', () => {
      const gameId = decodeURIComponent(replayMatch[1]);
      const index = loadReplayIndex(gameId);
      if (!index) {
        sendJson(res, 404, { error: 'No replayable recording exists for this game' });
        return;
      }
      sendJson(res, 200, index);
    });
    return;
  }

  // ---- Admin screen (admin session required) ----

  if (urlPath === '/api/admin/users' && method === 'GET') {
    await adminRoute(req, res, 'admin-users', 'Failed to load users', () => {
      sendJson(res, 200, { users: listPlayers(), initialCredits: DEFAULT_CREDITS });
    });
    return;
  }

  const adminUserMatch = urlPath.match(/^\/api\/admin\/users\/([^/]+)$/);
  if (adminUserMatch && method === 'GET') {
    await adminRoute(req, res, 'admin-user', 'Failed to load user', () => {
      const name = decodeURIComponent(adminUserMatch[1]);
      const profile = getPlayerProfile(name);
      if (!profile) { sendJson(res, 404, { error: 'Player not found' }); return; }
      const history = readCreditHistory(profile.name);
      sendJson(res, 200, {
        profile,
        history,
        games: loadPlayerGames(profile.name),
        pendingTopUp: pendingTopUp(history),
      });
    });
    return;
  }

  const adminTopUpMatch = urlPath.match(/^\/api\/admin\/users\/([^/]+)\/credits\/top-up$/);
  if (adminTopUpMatch && method === 'POST') {
    await adminRoute(req, res, 'admin-top-up', 'Failed to add credits', (adminName) => {
      topUpPlayer(res, decodeURIComponent(adminTopUpMatch[1]), adminName, 'admin-top-up');
    });
    return;
  }

  if (urlPath === '/api/admin/requests' && method === 'GET') {
    await adminRoute(req, res, 'admin-requests', 'Failed to load requests', () => {
      sendJson(res, 200, { requests: listUnhandledRequests(REQUEST_INBOXES) });
    });
    return;
  }

  if (urlPath === '/api/admin/requests/old' && method === 'GET') {
    await adminRoute(req, res, 'admin-requests-old', 'Failed to load old requests', () => {
      const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
      const old = listUnhandledRequests(REQUEST_INBOXES, { includeAll: true })
        .filter(r => r.status !== 'new')
        .reverse();
      sendJson(res, 200, { requests: old.slice(offset, offset + OLD_REQUESTS_PAGE_SIZE), total: old.length });
    });
    return;
  }

  const adminRequestMatch = urlPath.match(/^\/api\/admin\/requests\/(ai|admin)\/([a-f0-9]+)$/);
  if (adminRequestMatch && method === 'GET') {
    await adminRoute(req, res, 'admin-request-view', 'Failed to load request', () => {
      const [, inbox, msgId] = adminRequestMatch;
      // Deliberately not readMessage: viewing must not flip a 'new' request
      // to 'read', which would silently drop it from the AI work queue.
      const msg = listInbox(inbox).find(m => m.id === msgId);
      if (!msg) { sendJson(res, 404, { error: 'Request not found' }); return; }
      sendJson(res, 200, { ...msg, inbox });
    });
    return;
  }

  if (adminRequestMatch && method === 'DELETE') {
    await adminRoute(req, res, 'admin-request-delete', 'Failed to delete request', (adminName) => {
      const [, inbox, msgId] = adminRequestMatch;
      if (!deleteMessage(inbox, msgId)) { sendJson(res, 404, { error: 'Request not found' }); return; }
      lobbyLog.log('admin-request-delete', { admin: adminName, inbox, msgId });
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  const adminRenewMatch = urlPath.match(/^\/api\/admin\/requests\/(ai|admin)\/([a-f0-9]+)\/renew$/);
  if (adminRenewMatch && method === 'POST') {
    await adminRoute(req, res, 'admin-request-renew', 'Failed to renew request', (adminName) => {
      const [, inbox, msgId] = adminRenewMatch;
      const updated = updateMessageStatus(inbox, msgId, 'new');
      if (!updated) { sendJson(res, 404, { error: 'Request not found' }); return; }
      lobbyLog.log('admin-request-renew', { admin: adminName, inbox, msgId });
      sendJson(res, 200, { ok: true, message: updated });
    });
    return;
  }

  if (urlPath === '/api/admin/yell' && method === 'POST') {
    await adminRoute(req, res, 'admin-yell', 'Failed to yell', async (adminName) => {
      const body = JSON.parse(await readBody(req)) as { message?: string };
      const message = body.message?.trim();
      if (!message) { sendJson(res, 400, { error: 'message is required' }); return; }
      broadcastNotification(message);
      lobbyLog.log('admin-yell', { admin: adminName, message });
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if (urlPath === '/api/admin/mail-all' && method === 'POST') {
    await adminRoute(req, res, 'admin-mail-all', 'Failed to send mail', async (adminName) => {
      const body = JSON.parse(await readBody(req)) as { subject?: string; body?: string };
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
    });
    return;
  }

  // ---- Real-AI model catalog ----

  if (urlPath === '/api/models' && method === 'GET') {
    await tryRoute(res, 'model-catalog', 'Failed to list AI models', () => {
      sendJson(res, 200, listModels());
    });
    return;
  }

  // ---- Deck catalog ----

  if (urlPath === '/api/decks' && method === 'GET') {
    await tryRoute(res, 'deck-catalog', 'Failed to load deck catalog', () => {
      sendJson(res, 200, listCatalogDecks());
    });
    return;
  }

  // ---- Player deck collection ----

  if (urlPath === '/api/my-decks' && method === 'GET') {
    await authedRoute(req, res, 'my-decks', 'Failed to load decks', (playerName) => {
      const decks = listPlayerDecks(playerName);
      const currentDeck = getCurrentDeck(playerName);
      const currentFullDeck = currentDeck ? findDeckById(playerName, currentDeck) : null;
      sendJson(res, 200, { decks, currentDeck, currentFullDeck });
    });
    return;
  }

  if (urlPath === '/api/my-decks/current' && method === 'PUT') {
    await authedRoute(req, res, 'select-deck', 'Failed to select deck', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as { deckId?: string };
      if (!body.deckId) { sendJson(res, 400, { error: 'deckId is required' }); return; }
      setCurrentDeck(playerName, body.deckId);
      sendJson(res, 200, { ok: true, currentDeck: body.deckId });
      lobbyLog.log('deck-selected', { player: playerName, deck: body.deckId });
    });
    return;
  }

  if (urlPath === '/api/my-decks' && method === 'POST') {
    await authedRoute(req, res, 'save-deck', 'Failed to save deck', async (playerName) => {
      const deck = JSON.parse(await readBody(req)) as { id?: string; name?: string; [key: string]: unknown };
      if (!deck.id || !deck.name) {
        sendJson(res, 400, { error: 'Deck must have id and name' });
        return;
      }
      savePlayerDeck(playerName, deck as { id: string; [key: string]: unknown });
      sendJson(res, 201, { ok: true });
      lobbyLog.log('deck-saved', { player: playerName, deck: deck.id });
    });
    return;
  }

  if (urlPath.startsWith('/api/my-decks/') && method === 'DELETE' && urlPath !== '/api/my-decks/current') {
    await authedRoute(req, res, 'delete-deck', 'Failed to delete deck', (playerName) => {
      const deckId = decodeURIComponent(urlPath.slice('/api/my-decks/'.length));
      if (!deckId) { sendJson(res, 400, { error: 'Deck ID required' }); return; }
      const deleted = deletePlayerDeck(playerName, deckId);
      if (deleted) {
        lobbyLog.log('deck-deleted', { player: playerName, deck: deckId });
        sendJson(res, 200, { ok: true });
      } else {
        sendJson(res, 404, { error: 'Deck not found' });
      }
    });
    return;
  }

  // ---- Game saves ----

  if (urlPath === '/api/saves/check' && method === 'GET') {
    await authedRoute(req, res, 'save-check', 'Failed to check save', (playerName) => {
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
    });
    return;
  }

  if (urlPath === '/api/saves/delete' && method === 'POST') {
    await authedRoute(req, res, 'save-delete', 'Failed to delete save', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as { opponent?: string };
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
    });
    return;
  }

  // ---- Card requests (via mail) ----

  if (urlPath === '/api/card-requests' && method === 'POST') {
    await authedRoute(req, res, 'card-request', 'Failed to save card request', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as { deckId?: string; cardName?: string };
      if (!body.deckId || !body.cardName) {
        sendJson(res, 400, { error: 'deckId and cardName are required' });
        return;
      }
      if (getCredits(playerName) <= 0) {
        sendJson(res, 403, { error: 'No credits available' });
        return;
      }
      const decks = listPlayerDecks(playerName) as { id: string; name: string }[];
      const deckName = decks.find(d => d.id === body.deckId)?.name ?? body.deckId;
      const id = sendMail(['ai'], {
        from: getDisplayName(playerName),
        sender: 'player',
        topic: 'card-request',
        body: `**${getDisplayName(playerName)}** requested card **${body.cardName}** for deck **${deckName}** (\`${body.deckId}\`).`,
        subject: `${getDisplayName(playerName)} requested card "${body.cardName}" for deck "${deckName}"`,
        keywords: { cardName: body.cardName, deckId: body.deckId, userName: playerName },
        sentBy: playerName,
      });
      sendJson(res, 201, { ok: true, id });
    });
    return;
  }

  // ---- Certification requests (via mail) ----

  if (urlPath === '/api/certification-requests' && method === 'POST') {
    await authedRoute(req, res, 'certification-request', 'Failed to save certification request', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as { cardId?: string };
      if (!body.cardId) {
        sendJson(res, 400, { error: 'cardId is required' });
        return;
      }
      if (getCredits(playerName) <= 0) {
        sendJson(res, 403, { error: 'No credits available' });
        return;
      }
      const pool = loadCardPool();
      const def = pool[body.cardId];
      const cardName = def ? def.name : body.cardId;
      const id = sendMail(['ai'], {
        from: getDisplayName(playerName),
        sender: 'player',
        topic: 'certification-request',
        body: `**${getDisplayName(playerName)}** requested certification for card **${cardName}** (\`${body.cardId}\`).`,
        subject: `${getDisplayName(playerName)} requested certification for "${cardName}"`,
        keywords: { cardId: body.cardId, cardName, userName: playerName },
        sentBy: playerName,
      });
      sendJson(res, 201, { ok: true, id });
    });
    return;
  }

  // ---- Player mail ----

  if (urlPath === '/api/mail/inbox' && method === 'GET') {
    await authedRoute(req, res, 'mail-inbox', 'Failed to load inbox', (playerName) => {
      touchLastMailView(playerName);
      sendJson(res, 200, { messages: listInbox(playerName), unreadCount: countUnread(playerName), unreadAnnouncements: countUnreadAnnouncements(playerName) });
    });
    return;
  }

  const mailMatch = urlPath.match(/^\/api\/mail\/inbox\/([a-f0-9]+)$/);
  if (mailMatch && method === 'GET') {
    await authedRoute(req, res, 'mail-read', 'Failed to read message', (playerName) => {
      const msg = readMessage(playerName, mailMatch[1]);
      if (!msg) { sendJson(res, 404, { error: 'Message not found' }); return; }
      sendJson(res, 200, msg);
    });
    return;
  }

  if (mailMatch && method === 'DELETE') {
    await authedRoute(req, res, 'mail-delete', 'Failed to delete message', (playerName) => {
      const deleted = deleteMessage(playerName, mailMatch[1]);
      if (!deleted) { sendJson(res, 404, { error: 'Message not found' }); return; }
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  if (urlPath === '/api/mail/sent' && method === 'GET') {
    await authedRoute(req, res, 'mail-sent', 'Failed to load sent mail', (playerName) => {
      sendJson(res, 200, { messages: listSent(playerName) });
    });
    return;
  }

  if (urlPath === '/api/mail/requests' && method === 'GET') {
    await authedRoute(req, res, 'mail-requests', 'Failed to load open requests', (playerName) => {
      sendJson(res, 200, { requests: listOpenRequests(playerName) });
    });
    return;
  }

  const reviewMatch = urlPath.match(/^\/api\/mail\/inbox\/([a-f0-9]+)\/(approve|decline)$/);
  if (reviewMatch && method === 'POST') {
    await authedRoute(req, res, 'mail-review', 'Failed to process review', async (playerName) => {
      if (!REVIEWER_PLAYERS.includes(playerName)) { sendJson(res, 403, { error: 'Only reviewers can approve or decline' }); return; }
      const [, msgId, action] = reviewMatch;

      // Parse optional body for decline comments
      let comments = '';
      try {
        const raw = JSON.parse(await readBody(req)) as { comments?: string };
        comments = raw.comments ?? '';
      } catch {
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
    });
    return;
  }

  const implementMatch = urlPath.match(/^\/api\/mail\/inbox\/([a-f0-9]+)\/implement$/);
  if (implementMatch && method === 'POST') {
    await authedRoute(req, res, 'mail-implement', 'Failed to send implementation request', (playerName) => {
      if (!REVIEWER_PLAYERS.includes(playerName)) { sendJson(res, 403, { error: 'Only reviewers can implement' }); return; }
      const [, msgId] = implementMatch;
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
    });
    return;
  }

  if (urlPath === '/api/mail/send' && method === 'POST') {
    await authedRoute(req, res, 'player-mail', 'Failed to send mail', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as {
        recipients?: string[];
        subject?: string;
        topic?: MailTopic;
        body?: string;
      };
      if (!isRecipientList(body.recipients) || !body.subject || !body.topic || !body.body) {
        sendJson(res, 400, { error: 'recipients (a non-empty array of player names), subject, topic, and body are required' });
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
    });
    return;
  }

  if (urlPath === '/api/mail/bug-report' && method === 'POST') {
    await authedRoute(req, res, 'bug-report', 'Failed to send bug report', async (playerName) => {
      const body = JSON.parse(await readBody(req)) as {
        subject?: string;
        body?: string;
        otherPlayer?: string;
        category?: string;
        gameId?: string;
      };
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
      sendJson(res, 200, { ok: true, id });
    });
    return;
  }

  // ---- System API (master key required) ----

  if (urlPath.startsWith('/api/system/')) {
    const authHeader = req.headers.authorization ?? '';
    const key = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
    if (key !== MASTER_KEY) {
      sendJson(res, 403, { error: 'Invalid master key' });
      return;
    }

    if (urlPath === '/api/system/mail' && method === 'POST') {
      await tryRoute(res, 'system-mail', 'Failed to send mail', async () => {
        const body = JSON.parse(await readBody(req)) as {
          recipients?: string[];
          from?: string;
          sender?: MailSender;
          topic?: MailTopic;
          body?: string;
          subject?: string;
          keywords?: Record<string, string>;
          sentBy?: string;
          replyTo?: string;
        };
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
      });
      return;
    }

    /**
     * The newest launched game, for an Ask AI observer to attach to
     * (`specs/2026-08-17-ask-ai-observer.md`). `?since=<ISO>` restricts it to
     * games launched after that instant, which is how `bin/observe --new`
     * waits for the next game rather than the running one.
     *
     * Dev-only on top of the master key: the observer reads the game log off
     * the server's own disk, so it is a development tool by construction.
     */
    if (urlPath === '/api/system/observer-target' && method === 'GET') {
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
      return;
    }

    const systemMailMatch = urlPath.match(/^\/api\/system\/mail\/([a-z-]+)\/([a-f0-9]+)$/);
    if (systemMailMatch && method === 'PUT') {
      await tryRoute(res, 'system-mail-update', 'Failed to update message', async () => {
        const [, playerName, msgId] = systemMailMatch;
        const body = JSON.parse(await readBody(req)) as { status?: MailStatus; success?: boolean; keywords?: Record<string, string> };
        if (!body.status) { sendJson(res, 400, { error: 'status is required' }); return; }
        const updated = updateMessageStatus(playerName, msgId, body.status, body.success, body.keywords);
        if (!updated) { sendJson(res, 404, { error: 'Message not found' }); return; }
        lobbyLog.log('system-mail-update', { player: playerName, msgId, status: body.status, success: body.success });
        sendJson(res, 200, { ok: true, message: updated });
      });
      return;
    }

    if (systemMailMatch && method === 'DELETE') {
      const [, playerName, msgId] = systemMailMatch;
      const deleted = deleteMessage(playerName, msgId);
      if (!deleted) { sendJson(res, 404, { error: 'Message not found' }); return; }
      lobbyLog.log('system-mail-delete', { player: playerName, msgId });
      sendJson(res, 200, { ok: true });
      return;
    }

    // The Mail badge's count for an inbox, e.g. 'admin', so an outside
    // dashboard can say there is mail waiting without reading any of it.
    const systemUnreadMatch = urlPath.match(/^\/api\/system\/mail\/([a-z-]+)\/unread$/);
    if (systemUnreadMatch && method === 'GET') {
      sendJson(res, 200, { unreadCount: countUnread(systemUnreadMatch[1]) });
      return;
    }

    if (urlPath === '/api/system/ai-requests' && method === 'GET') {
      await tryRoute(res, 'system-ai-requests', 'Failed to list requests', () => {
        const includeAll = url.searchParams.get('all') === 'true';
        const requests = listUnhandledRequests(['ai', 'admin'], { includeAll });
        sendJson(res, 200, { requests });
      });
      return;
    }

    if (urlPath === '/api/system/players' && method === 'GET') {
      sendJson(res, 200, { users: listPlayers(), initialCredits: DEFAULT_CREDITS });
      return;
    }

    const systemTopUpMatch = urlPath.match(/^\/api\/system\/players\/([^/]+)\/credits\/top-up$/);
    if (systemTopUpMatch && method === 'POST') {
      await tryRoute(res, 'system-top-up', 'Failed to add credits', async () => {
        // Optional body { actor } names who is topping up in the audit entry
        // ("Top-up by <actor>"); scripts pass their own name, default "system".
        const raw = await readBody(req);
        const body = raw.trim() ? JSON.parse(raw) as { actor?: string } : {};
        const actor = body.actor && body.actor.trim() ? body.actor.trim() : 'system';
        topUpPlayer(res, decodeURIComponent(systemTopUpMatch[1]), actor, 'system-top-up');
      });
      return;
    }

    const systemCreditsMatch = urlPath.match(/^\/api\/system\/players\/([^/]+)\/credits$/);
    if (systemCreditsMatch && method === 'GET') {
      const playerName = decodeURIComponent(systemCreditsMatch[1]);
      if (!findPlayer(playerName)) { sendJson(res, 404, { error: 'Player not found' }); return; }
      sendJson(res, 200, { name: playerName, credits: getCredits(playerName) });
      return;
    }
    if (systemCreditsMatch && method === 'POST') {
      await tryRoute(res, 'system-credits', 'Failed to update credits', async () => {
        const playerName = decodeURIComponent(systemCreditsMatch[1]);
        const body = JSON.parse(await readBody(req)) as { mode?: 'add' | 'set'; amount?: number; reason?: string };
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
      });
      return;
    }

    if (urlPath === '/api/system/notify' && method === 'POST') {
      await tryRoute(res, 'system-notify', 'Failed to send notification', async () => {
        const body = JSON.parse(await readBody(req)) as { message?: string };
        if (!body.message) { sendJson(res, 400, { error: 'message is required' }); return; }
        broadcastNotification(body.message);
        lobbyLog.log('system-notify', { message: body.message });
        sendJson(res, 200, { ok: true });
      });
      return;
    }

    if (urlPath === '/api/system/reboot' && method === 'POST') {
      await tryRoute(res, 'system-reboot', 'Failed to initiate reboot', async () => {
        const body = JSON.parse(await readBody(req)) as { message?: string };
        const announcement = body.message ?? 'Server is rebooting. Please wait...';
        broadcastNotification(announcement);
        lobbyLog.log('reboot-initiated', { message: announcement });
        shutdownAllGames();
        sendJson(res, 200, { ok: true });
        // Give WebSocket messages time to flush, then exit
        setTimeout(() => process.exit(0), 500);
      });
      return;
    }

    if (urlPath === '/api/system/reload-clients' && method === 'POST') {
      await tryRoute(res, 'force-reload', 'Failed to broadcast reload', () => {
        broadcastForceReload();
        lobbyLog.log('force-reload');
        sendJson(res, 200, { ok: true });
      });
      return;
    }

    const gameLogMatch = urlPath.match(/^\/api\/system\/games\/([a-z0-9-]+)\/(log|cards)$/);
    if (gameLogMatch && method === 'GET') {
      const [, gameId, kind] = gameLogMatch;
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
        lobbyLog.log('error', { context: 'system-game-log', gameId, kind, error: String(err) });
        if (!res.headersSent) sendJson(res, 500, { error: 'Failed to read file' });
        else res.end();
      });
      return;
    }

    sendJson(res, 404, { error: 'Unknown system endpoint' });
    return;
  }

  // ---- Card image proxy ----
  if (urlPath.startsWith('/cards/images/')) {
    try {
      const handled = await handleImageRequest(urlPath, res);
      if (handled) return;
    } catch (err) {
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
