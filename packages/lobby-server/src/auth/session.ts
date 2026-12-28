/**
 * @module auth/session
 *
 * Cookie-based session management. The lobby session token is stored
 * in an HttpOnly cookie named "meccg-session". This module provides
 * helpers to read the token from incoming requests and set it on responses.
 */

import type * as http from 'http';
import * as path from 'path';
import { DELETED_PLAYERS_DIR } from '../config.js';
import { readJson, writeJson } from '../json-store.js';
import { toDirName } from '../players/store.js';
import { verifyLobbyToken, type LobbyTokenPayload } from './jwt.js';

const COOKIE_NAME = 'meccg-session';

/** Extract the session token from the request's cookies. Returns null if absent. */
export function getSessionToken(req: http.IncomingMessage): string | null {
  const cookie = req.headers.cookie;
  if (!cookie) return null;
  const match = cookie.split(';').map(s => s.trim()).find(s => s.startsWith(`${COOKIE_NAME}=`));
  return match ? match.slice(COOKIE_NAME.length + 1) : null;
}

/** File recording, per account directory name, when its sessions were revoked (epoch seconds). */
function revokedSessionsPath(): string {
  return path.join(DELETED_PLAYERS_DIR, 'revoked-sessions.json');
}

/** In-memory copy of {@link revokedSessionsPath}, read on first use. */
let revoked: Record<string, number> | null = null;

/** The revocation table, loaded from disk once per process. */
function revokedSessions(): Record<string, number> {
  revoked ??= readJson<Record<string, number>>(revokedSessionsPath()) ?? {};
  return revoked;
}

/**
 * Invalidate every session token issued to `name` before the current second. Session tokens
 * are stateless JWTs, so a deleted account's cookie would otherwise keep
 * working for its remaining lifetime — and would log its holder into a new
 * account later registered under the same name. Tokens issued afterwards
 * (a fresh login or registration) are unaffected.
 */
export function revokeSessions(name: string, now: Date = new Date()): void {
  const table = { ...revokedSessions(), [toDirName(name)]: Math.floor(now.getTime() / 1000) };
  writeJson(revokedSessionsPath(), table);
  revoked = table;
}

/** A verified token's payload, or null when its sessions have been revoked since it was issued. */
function unlessRevoked(payload: LobbyTokenPayload | null): LobbyTokenPayload | null {
  if (!payload) return null;
  const revokedAt = revokedSessions()[toDirName(payload.sub)];
  return revokedAt !== undefined && payload.iat < revokedAt ? null : payload;
}

/** Verify the session cookie and return the player name, or null if invalid. */
export function getSessionPlayer(req: http.IncomingMessage): string | null {
  const token = getSessionToken(req);
  if (!token) return null;
  const payload = unlessRevoked(verifyLobbyToken(token));
  return payload?.sub ?? null;
}

/** Set the session cookie on the response. */
export function setSessionCookie(res: http.ServerResponse, token: string): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${7 * 86400}`);
}

/** Clear the session cookie. */
export function clearSessionCookie(res: http.ServerResponse): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`);
}

/** Extract the lobby token payload from a cookie string (for WS upgrade). */
export function getPayloadFromCookie(cookie: string | undefined): LobbyTokenPayload | null {
  if (!cookie) return null;
  const match = cookie.split(';').map(s => s.trim()).find(s => s.startsWith(`${COOKIE_NAME}=`));
  if (!match) return null;
  return unlessRevoked(verifyLobbyToken(match.slice(COOKIE_NAME.length + 1)));
}
