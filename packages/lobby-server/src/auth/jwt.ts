/**
 * @module auth/jwt
 *
 * JWT signing and verification for lobby sessions and game tokens.
 * Uses Node's built-in crypto module with HMAC-SHA256 — no external
 * JWT library needed for this simple use case.
 */

import * as crypto from 'crypto';
import { JWT_SECRET, LOBBY_TOKEN_EXPIRY, GAME_TOKEN_EXPIRY, PASSWORD_RESET_EXPIRY } from '../config.js';
import { neutralError, reportError } from '../telemetry.js';

/** Lobby session token payload. */
export interface LobbyTokenPayload {
  readonly sub: string;  // player name
  readonly iat: number;
  readonly exp: number;
}

/** Game join token payload. */
export interface GameTokenPayload {
  readonly sub: string;  // player name
  readonly gid: string;  // game ID
  readonly iat: number;
  readonly exp: number;
}

/** Password-reset token payload. */
export interface PasswordResetTokenPayload {
  readonly sub: string;  // player name
  readonly purpose: 'password-reset';
  readonly pwd: string;  // fingerprint of the password hash the token was issued against
  readonly iat: number;
  readonly exp: number;
}

/** Parse a duration string like "7d" or "5m" into seconds. */
function parseDuration(s: string): number {
  const match = s.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error(`Invalid duration: ${s}`);
  const n = parseInt(match[1], 10);
  switch (match[2]) {
    case 's': return n;
    case 'm': return n * 60;
    case 'h': return n * 3600;
    case 'd': return n * 86400;
    default: throw new Error(`Invalid duration unit: ${match[2]}`);
  }
}

/** Base64url encode a buffer or string. */
function b64url(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input) : input;
  return buf.toString('base64url');
}

/** Sign a JWT with HMAC-SHA256. */
function sign(payload: Record<string, unknown>): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const signature = crypto.createHmac('sha256', JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');
  return `${header}.${body}.${signature}`;
}

/**
 * Verify and decode a JWT. Returns null if invalid or expired — for ANY
 * malformed input. This must never throw: the WebSocket upgrade handler
 * calls it synchronously outside every error scaffold, so an exception here
 * (e.g. `timingSafeEqual`'s RangeError on a wrong-length signature, or
 * JSON.parse on a garbage body) would take the whole lobby process down on
 * one unauthenticated request.
 */
function verify<T>(token: string): T | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const expected = crypto.createHmac('sha256', JWT_SECRET)
      .update(`${header}.${body}`)
      .digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expected);
    // timingSafeEqual THROWS on length mismatch rather than returning false.
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { exp: number };
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch (err) {
    reportError(neutralError(err), 'verify');
    return null;
  }
}

/** Sign a lobby session token for the given player name. */
export function signLobbyToken(playerName: string): string {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: playerName, iat: now, exp: now + parseDuration(LOBBY_TOKEN_EXPIRY) });
}

/** Verify a lobby session token. Returns the payload or null. */
export function verifyLobbyToken(token: string): LobbyTokenPayload | null {
  const payload = verify<LobbyTokenPayload & { purpose?: string }>(token);
  // A password-reset link must never double as a session cookie.
  return payload && payload.purpose === undefined ? payload : null;
}

/** Sign a short-lived game join token. */
export function signGameToken(playerName: string, gameId: string): string {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: playerName, gid: gameId, iat: now, exp: now + parseDuration(GAME_TOKEN_EXPIRY) });
}

/** Verify a game join token. Returns the payload or null. */
export function verifyGameToken(token: string): GameTokenPayload | null {
  return verify<GameTokenPayload>(token);
}

/**
 * Fingerprint of a stored password hash. Embedded in reset tokens so a token
 * stops working once the password changes, making each link single-use.
 */
export function passwordFingerprint(passwordHash: string): string {
  return crypto.createHash('sha256').update(passwordHash).digest('base64url').slice(0, 16);
}

/** Sign a password-reset token bound to the player's current password hash. */
export function signPasswordResetToken(playerName: string, passwordHash: string): string {
  const now = Math.floor(Date.now() / 1000);
  return sign({ sub: playerName, purpose: 'password-reset', pwd: passwordFingerprint(passwordHash), iat: now, exp: now + parseDuration(PASSWORD_RESET_EXPIRY) });
}

/**
 * Verify a password-reset token's signature, expiry and purpose. The caller
 * must still compare `pwd` against the player's current password hash.
 */
export function verifyPasswordResetToken(token: string): PasswordResetTokenPayload | null {
  const payload = verify<PasswordResetTokenPayload>(token);
  return payload?.purpose === 'password-reset' ? payload : null;
}
