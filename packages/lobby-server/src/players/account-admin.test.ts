/**
 * @module players/account-admin.test
 *
 * Stats reset and account deletion against a throwaway `~/.meccg`: game
 * records are archived (case-insensitively), ratings are rebuilt as if the
 * archived games had never been played, the account folder is moved aside so
 * the name can be registered again, and old session tokens stop working.
 *
 * HOME is pointed at a temporary directory before anything is imported,
 * because the player, record and secrets paths resolve from it at load.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type * as http from 'http';
import { describe, test, expect, beforeAll, beforeEach, afterAll } from 'vitest';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-account-admin-test-'));
process.env.HOME = home;
process.env.JWT_SECRET = 'test-jwt-secret';
process.env.MASTER_KEY = 'test-master-key';
delete process.env.PLAYERS_DIR;
delete process.env.GAME_RECORDS_DIR;
delete process.env.GAME_ARCHIVE_DIR;
delete process.env.DELETED_PLAYERS_DIR;

const meccg = path.join(home, '.meccg');
const gamesDir = path.join(meccg, 'games');
const playersDir = path.join(meccg, 'players');

type Admin = typeof import('./account-admin.js');
type Store = typeof import('./store.js');
type Scoreboard = typeof import('../games/scoreboard.js');
let admin: Admin;
let store: Store;
let scoreboard: Scoreboard;

/** Write a two-player completed-game record. */
function writeGame(gameId: string, a: string, b: string, winner: string | null, endedAt: string): void {
  fs.mkdirSync(gamesDir, { recursive: true });
  fs.writeFileSync(path.join(gamesDir, `${gameId}.json`), JSON.stringify({
    gameId, endedAt, winner, players: [{ name: a, human: true }, { name: b, human: true }],
  }));
}

/** A stored constructed rating, or null when the player is unrated. */
function rating(name: string): { rating: number; games: number } | null {
  const file = path.join(playersDir, store.toDirName(name), 'rating.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) as { rating: number; games: number } : null;
}

/** Create a plain account. */
function account(name: string): void {
  store.createPlayer({ name, email: `${name}@example.com`, passwordHash: 'x', createdAt: '2026-01-01T00:00:00.000Z' });
}

beforeAll(async () => {
  store = await import('./store.js');
  scoreboard = await import('../games/scoreboard.js');
  admin = await import('./account-admin.js');
});

beforeEach(() => {
  fs.rmSync(meccg, { recursive: true, force: true });
  store.ensureSystemPlayers();
  for (const name of ['TiliN', 'Bob', 'Carol']) account(name);
  writeGame('g1', 'TiliN', 'Bob', 'Bob', '2026-07-01T10:00:00.000Z');
  writeGame('g2', 'tilin', 'Carol', 'tilin', '2026-07-02T10:00:00.000Z');
  writeGame('g3', 'Bob', 'Carol', 'Carol', '2026-07-03T10:00:00.000Z');
  admin.rebuildAllRatings();
});

afterAll(() => {
  fs.rmSync(home, { recursive: true, force: true });
});

describe('resetPlayerStats', () => {
  test('a dry run reports the games without moving anything', () => {
    const result = admin.resetPlayerStats('TiliN', { dryRun: true });
    expect(result).toMatchObject({ ok: true, archivedGames: ['g1', 'g2'], affectedOpponents: ['Bob', 'Carol'], dryRun: true });
    expect(fs.readdirSync(gamesDir).sort()).toEqual(['g1.json', 'g2.json', 'g3.json']);
    expect(rating('TiliN')).not.toBeNull();
  });

  test('archives the player\'s games in any letter case and rebuilds every rating', () => {
    const result = admin.resetPlayerStats('tilin');
    expect(result).toMatchObject({ ok: true, name: 'TiliN', archivedGames: ['g1', 'g2'] });
    expect(fs.readdirSync(gamesDir)).toEqual(['g3.json']);
    expect(fs.readdirSync(path.join(meccg, 'games-archived')).sort()).toEqual(['g1.json', 'g2.json']);

    expect(scoreboard.loadScoreboard().map(r => r.name).sort()).toEqual(['Bob', 'Carol']);
    expect(scoreboard.loadPlayerGames('TiliN')).toEqual([]);
    expect(rating('TiliN')).toBeNull();

    // Opponents end up exactly where they would be had g1 and g2 never happened.
    const after = { bob: rating('Bob'), carol: rating('Carol') };
    fs.rmSync(meccg, { recursive: true, force: true });
    for (const name of ['Bob', 'Carol']) account(name);
    writeGame('g3', 'Bob', 'Carol', 'Carol', '2026-07-03T10:00:00.000Z');
    admin.rebuildAllRatings();
    expect(after).toEqual({ bob: rating('Bob'), carol: rating('Carol') });
  });

  test('keeps the account', () => {
    admin.resetPlayerStats('TiliN');
    expect(store.findPlayer('TiliN')?.name).toBe('TiliN');
  });

  test('refuses unknown and system accounts', () => {
    expect(admin.resetPlayerStats('nobody')).toMatchObject({ ok: false, status: 404 });
    expect(admin.resetPlayerStats('admin')).toMatchObject({ ok: false, status: 400 });
  });
});

describe('deleteAccount', () => {
  test('moves the account aside, purges its games and frees the name', () => {
    const result = admin.deleteAccount('TiliN', { purgeGames: true });
    expect(result).toMatchObject({ ok: true, archivedGames: ['g1', 'g2'] });
    expect(store.findPlayer('TiliN')).toBeNull();
    const deleted = fs.readdirSync(path.join(meccg, 'players-deleted')).filter(d => d.startsWith('tilin-'));
    expect(deleted).toHaveLength(1);
    expect(fs.existsSync(path.join(meccg, 'players-deleted', deleted[0], 'info.json'))).toBe(true);

    account('TiliN');
    expect(store.getCredits('TiliN')).toBe(store.DEFAULT_CREDITS);
    expect(rating('TiliN')).toBeNull();
    expect(scoreboard.loadScoreboard().some(r => r.name.toLowerCase() === 'tilin')).toBe(false);
  });

  test('without purgeGames the records stay', () => {
    expect(admin.deleteAccount('TiliN', { purgeGames: false })).toMatchObject({ ok: true, archivedGames: [] });
    expect(fs.readdirSync(gamesDir).sort()).toEqual(['g1.json', 'g2.json', 'g3.json']);
  });

  test('removes saves involving the player', () => {
    const saves = path.join(meccg, 'saves');
    fs.mkdirSync(saves, { recursive: true });
    for (const f of ['bob_vs_tilin.json', 'bob_vs_tilin-autosave.json', 'bob_vs_carol.json']) {
      fs.writeFileSync(path.join(saves, f), '{}');
    }
    expect(admin.deleteAccount('TiliN', { purgeGames: false })).toMatchObject({ ok: true, savesDeleted: 2 });
    expect(fs.readdirSync(saves)).toEqual(['bob_vs_carol.json']);
  });

  test('refuses while the player is in a running tournament', () => {
    const dir = path.join(meccg, 'tournaments');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 't1.json'), JSON.stringify({
      id: 't1', name: 'Winter Cup', createdBy: 'admin', createdAt: '2026-12-01T00:00:00.000Z', status: 'running',
      rounds: 3, currentRound: 1, maxPlayers: 8, matches: [],
      entries: [{ player: 'TiliN', deckId: 'd', deck: {}, registeredAt: '2026-12-01T00:00:00.000Z', dropped: false }],
    }));
    expect(admin.deleteAccount('TiliN', { purgeGames: true })).toMatchObject({ ok: false, status: 409 });
    expect(store.findPlayer('TiliN')).not.toBeNull();
    expect(fs.readdirSync(gamesDir)).toHaveLength(3);
  });

  test('revokes session tokens issued before the deletion', async () => {
    const { signLobbyToken } = await import('../auth/jwt.js');
    const { getSessionPlayer } = await import('../auth/session.js');
    const request = (token: string) => ({ headers: { cookie: `meccg-session=${token}` } }) as http.IncomingMessage;
    const old = signLobbyToken('TiliN');
    const other = signLobbyToken('Bob');
    // Tokens carry whole seconds; wait for the next one so `old` predates the deletion.
    await new Promise(resolve => setTimeout(resolve, 1100));
    admin.deleteAccount('TiliN', { purgeGames: false });
    expect(getSessionPlayer(request(old))).toBeNull();
    expect(getSessionPlayer(request(other))).toBe('Bob');
    expect(getSessionPlayer(request(signLobbyToken('TiliN')))).toBe('TiliN');
  });
});

describe('deletePlayer', () => {
  test('rejects names that could leave the players directory', () => {
    expect(store.deletePlayer('../players')).toMatchObject({ ok: false, status: 400 });
    expect(store.deletePlayer('ai')).toMatchObject({ ok: false, status: 400 });
    expect(store.deletePlayer('nobody')).toMatchObject({ ok: false, status: 404 });
  });
});
