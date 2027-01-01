/**
 * @module config
 *
 * Configuration constants for the lobby server. Values can be overridden
 * via environment variables for deployment flexibility.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as crypto from 'crypto';
import { neutralError, reportError } from './telemetry.js';

/** Port the lobby HTTP + WS server listens on. */
export const LOBBY_PORT = parseInt(process.env.LOBBY_PORT ?? '8080', 10);

/** Base port for spawned game servers. Each game gets the next available port. */
export const GAME_PORT_BASE = parseInt(process.env.GAME_PORT_BASE ?? '4000', 10);

// ---- Secrets (persisted to ~/.meccg/secrets.json) ----

const SECRETS_PATH = path.join(os.homedir(), '.meccg', 'secrets.json');

interface Secrets {
  jwtSecret: string;
  masterKey: string;
}

/** Load secrets from disk, generating missing ones. */
function loadSecrets(): Secrets {
  // The file may hold fields owned by other tools so unknown keys must survive the rewrite below.
  let existing: Record<string, unknown> & Partial<Secrets> = {};
  try {
    existing = JSON.parse(fs.readFileSync(SECRETS_PATH, 'utf-8')) as Record<string, unknown> & Partial<Secrets>;
  } catch (err) {
    // expected: the file doesn't exist yet; any other error is reported (without the
    // parser's quote of the secrets file).
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') reportError(neutralError(err), 'loadSecrets');
  }
  const secrets: Record<string, unknown> & Secrets = {
    ...existing,
    jwtSecret: process.env.JWT_SECRET ?? existing.jwtSecret ?? crypto.randomBytes(32).toString('hex'),
    masterKey: process.env.MASTER_KEY ?? existing.masterKey ?? crypto.randomBytes(32).toString('hex'),
  };
  fs.mkdirSync(path.dirname(SECRETS_PATH), { recursive: true });
  fs.writeFileSync(SECRETS_PATH, JSON.stringify(secrets, null, 2), { mode: 0o600 });
  return secrets;
}

const secrets = loadSecrets();

/** Secret used to sign JWTs. Persisted to disk so sessions survive restarts. */
export const JWT_SECRET = secrets.jwtSecret;

/** Master access key for system API calls. */
export const MASTER_KEY = secrets.masterKey;

/** Directory where player account files are stored. */
export const PLAYERS_DIR = process.env.PLAYERS_DIR ?? path.join(os.homedir(), '.meccg', 'players');

/**
 * Where deleted accounts go: `deletePlayer` moves a player's whole directory
 * here (as `<dir>-<timestamp>`) instead of removing it, so a deletion can be
 * undone by moving the folder back.
 */
export const DELETED_PLAYERS_DIR = process.env.DELETED_PLAYERS_DIR ?? path.join(os.homedir(), '.meccg', 'players-deleted');

/** Directory where tournament records are stored, one JSON file per event. */
export const TOURNAMENTS_DIR = process.env.TOURNAMENTS_DIR ?? path.join(os.homedir(), '.meccg', 'tournaments');

/** The JSON file with every player's puzzle progress (see `puzzles/puzzle-store`). */
export const PUZZLES_FILE = process.env.PUZZLES_FILE ?? path.join(os.homedir(), '.meccg', 'puzzles.json');

/** JWT expiry for lobby session cookies. */
export const LOBBY_TOKEN_EXPIRY = '7d';

/** JWT expiry for game tokens (short-lived, only needed to join). */
export const GAME_TOKEN_EXPIRY = '24h';

/** Whether the server is in dev mode. */
export const DEV = process.argv.includes('--dev') || process.env.DEV === '1';

/**
 * Whether testers may prepare game positions (`POST /api/test/position`). Only
 * `shipwerk.yml` sets TEST_API, which QA Runner's deployments alone read. The
 * requests API's token is a second lock: Shipwerk gives it to production only,
 * so a server that has it never offers this, whatever TEST_API says. Read per
 * call, so tests can set both.
 */
export function testApiEnabled(): boolean {
  return process.env.TEST_API === '1' && !process.env.SHIPWERK_API_TOKEN;
}

/** Directory containing the stock deck catalog (shipped with the repo). */
export const DECK_CATALOG_DIR = process.env.DECK_CATALOG_DIR ?? path.join(__dirname, '../../../data/decks');

/**
 * Player names allowed to use the admin screen (`/api/admin/*`): the user
 * list, per-user detail, and credit top-ups.
 */
export const ADMIN_PLAYERS: readonly string[] = ['admin'];

/** Whether the named player may use the admin screen. Case-insensitive. */
export function isAdminPlayer(name: string): boolean {
  return ADMIN_PLAYERS.includes(name.toLowerCase());
}

// ---- Outgoing email (SMTP) ----

/**
 * SMTP settings for outgoing email (password resets). Mirrors the nodemailer
 * options Ghost takes on the same host: either a well-known `MAIL_SERVICE`
 * (e.g. `Mailgun`) or an explicit `MAIL_HOST`/`MAIL_PORT`, plus credentials.
 * Email is disabled when neither a service nor a host is configured.
 */
export const MAIL_CONFIG = {
  from: process.env.MAIL_FROM ?? 'MECCG <noreply@ai-meccg.com>',
  service: process.env.MAIL_SERVICE,
  host: process.env.MAIL_HOST,
  port: process.env.MAIL_PORT ? parseInt(process.env.MAIL_PORT, 10) : undefined,
  user: process.env.MAIL_USER,
  pass: process.env.MAIL_PASS,
} as const;

/**
 * Public base URL of the lobby, used for links in outgoing email. Required for
 * password-reset email: when unset, reset email is disabled. It never falls
 * back to the request's Host header, which the client controls.
 */
export const PUBLIC_URL = process.env.PUBLIC_URL?.replace(/\/+$/, '');

/**
 * Shipwerk's requests API, where players' bug reports, wishes, card and
 * certification requests are worked on. Its deployments set both variables;
 * null means that requests can't be taken. Read per call, so tests can set
 * them.
 */
export function shipwerkApi(): { readonly url: string; readonly token: string } | null {
  const url = process.env.SHIPWERK_API_URL?.replace(/\/+$/, '');
  const token = process.env.SHIPWERK_API_TOKEN;
  return url && token ? { url, token } : null;
}

/** Lifetime of a password-reset link. */
export const PASSWORD_RESET_EXPIRY = '1h';
