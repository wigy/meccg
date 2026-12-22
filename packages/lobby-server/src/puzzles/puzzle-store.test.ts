/**
 * @module puzzles/puzzle-store.test
 *
 * The puzzle store against a temporary file: attempts counting, the best
 * action count only ever improving, persistence across a reload, and a file
 * error being reported and dropped.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, test, expect, beforeEach, afterAll, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-puzzle-store-'));
const file = path.join(dir, 'nested', 'puzzles.json');
process.env.PUZZLES_FILE = file;

type Store = typeof import('./puzzle-store.js');
let store: Store;

beforeEach(async () => {
  fs.rmSync(path.join(dir, 'nested'), { recursive: true, force: true });
  vi.resetModules();
  store = await import('./puzzle-store.js');
});

afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('puzzle store', () => {
  test('a player with no attempts has no progress', () => {
    expect(store.getPuzzleProgress('alice')).toEqual({});
  });

  test('counts every attempt and marks the puzzle solved by a solving one', () => {
    store.recordPuzzleResult('alice', 'reach-the-pass', 'failed', 9);
    expect(store.getPuzzleProgress('alice')['reach-the-pass']).toMatchObject({ solved: false, bestActions: 0, attempts: 1 });
    store.recordPuzzleResult('alice', 'reach-the-pass', 'solved', 7);
    const p = store.getPuzzleProgress('alice')['reach-the-pass'];
    expect(p).toMatchObject({ solved: true, bestActions: 7, attempts: 2 });
    expect(new Date(p.lastAt).toString()).not.toBe('Invalid Date');
  });

  test('the best result is only improved, never made worse', () => {
    store.recordPuzzleResult('alice', 'p', 'solved', 5);
    store.recordPuzzleResult('alice', 'p', 'solved', 8);
    expect(store.getPuzzleProgress('alice').p).toMatchObject({ bestActions: 5, attempts: 2 });
    store.recordPuzzleResult('alice', 'p', 'failed', 20);
    expect(store.getPuzzleProgress('alice').p).toMatchObject({ solved: true, bestActions: 5, attempts: 3 });
    store.recordPuzzleResult('alice', 'p', 'solved', 4);
    expect(store.getPuzzleProgress('alice').p).toMatchObject({ bestActions: 4, attempts: 4 });
  });

  test('keeps players and puzzles apart', () => {
    store.recordPuzzleResult('alice', 'a', 'solved', 3);
    store.recordPuzzleResult('bob', 'a', 'failed', 3);
    store.recordPuzzleResult('alice', 'b', 'failed', 3);
    expect(store.getPuzzleProgress('alice').a.solved).toBe(true);
    expect(store.getPuzzleProgress('alice').b.solved).toBe(false);
    expect(store.getPuzzleProgress('bob').a.solved).toBe(false);
  });

  test('persists across a reload of the module', async () => {
    store.recordPuzzleResult('alice', 'a', 'solved', 3);
    vi.resetModules();
    const reloaded = await import('./puzzle-store.js');
    expect(reloaded.getPuzzleProgress('alice').a).toMatchObject({ solved: true, bestActions: 3, attempts: 1 });
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).toHaveProperty('alice.a.attempts', 1);
  });

  test('treats names like __proto__ as ordinary names', () => {
    store.recordPuzzleResult('__proto__', 'a', 'solved', 3);
    expect(store.getPuzzleProgress('__proto__').a?.solved).toBe(true);
    expect(({} as Record<string, unknown>).a).toBeUndefined();
  });

  test('a malformed file is reported and left intact, not overwritten', async () => {
    fs.mkdirSync(path.join(dir, 'nested'), { recursive: true });
    fs.writeFileSync(file, '{"bob":{"a":{"solved":tru');
    vi.resetModules();
    const reportError = vi.fn();
    vi.doMock('../telemetry.js', () => ({ reportError }));
    const bad = await import('./puzzle-store.js');
    expect(bad.recordPuzzleResult('alice', 'a', 'solved', 3)).toBeNull();
    expect(reportError).toHaveBeenCalled();
    expect(fs.readFileSync(file, 'utf-8')).toBe('{"bob":{"a":{"solved":tru');
    vi.doUnmock('../telemetry.js');
  });

  test('a file that cannot be written is reported and the result dropped', async () => {
    fs.mkdirSync(path.join(dir, 'nested'), { recursive: true });
    fs.mkdirSync(file); // a directory where the file should be: the rename fails
    vi.resetModules();
    const reportError = vi.fn();
    vi.doMock('../telemetry.js', () => ({ reportError }));
    const failing = await import('./puzzle-store.js');
    expect(failing.recordPuzzleResult('alice', 'a', 'solved', 3)).toBeNull();
    expect(reportError).toHaveBeenCalled();
    vi.doUnmock('../telemetry.js');
  });
});
