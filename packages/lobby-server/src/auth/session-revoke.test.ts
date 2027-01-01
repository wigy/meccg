/**
 * @module auth/session-revoke.test
 *
 * `revokeSessions` drops every token issued before the current second and
 * keeps tokens issued afterwards in the same second, so a password reset can
 * revoke the old sessions and then hand out a fresh cookie that works.
 *
 * DELETED_PLAYERS_DIR (where the revocation table lives) is pointed at a
 * throwaway directory before the modules are imported.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type * as http from 'http';
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-session-revoke-test-'));
process.env.DELETED_PLAYERS_DIR = path.join(home, 'players-deleted');
process.env.JWT_SECRET = 'test-jwt-secret';

let revokeSessions: typeof import('./session.js').revokeSessions;
let getSessionPlayer: typeof import('./session.js').getSessionPlayer;
let signLobbyToken: typeof import('./jwt.js').signLobbyToken;

beforeAll(async () => {
  ({ revokeSessions, getSessionPlayer } = await import('./session.js'));
  ({ signLobbyToken } = await import('./jwt.js'));
});

const requestWith = (token: string) => ({ headers: { cookie: `meccg-session=${token}` } }) as http.IncomingMessage;

afterAll(() => {
  vi.useRealTimers();
  fs.rmSync(home, { recursive: true, force: true });
});

describe('revokeSessions', () => {
  test('rejects a token issued before and accepts one issued in the same second after', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-01T12:00:00.100Z'));
    const before = signLobbyToken('revokee');
    expect(getSessionPlayer(requestWith(before))).toBe('revokee');

    vi.setSystemTime(new Date('2027-01-01T12:00:01.200Z'));
    revokeSessions('revokee');
    vi.setSystemTime(new Date('2027-01-01T12:00:01.900Z'));
    const after = signLobbyToken('revokee');

    expect(getSessionPlayer(requestWith(before))).toBeNull();
    expect(getSessionPlayer(requestWith(after))).toBe('revokee');
  });

  test('other accounts are unaffected', () => {
    vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
    const other = signLobbyToken('bystander');
    vi.setSystemTime(new Date('2027-01-01T12:00:10Z'));
    revokeSessions('revokee');
    expect(getSessionPlayer(requestWith(other))).toBe('bystander');
  });
});
