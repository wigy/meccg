/**
 * @module replay-ask.test
 *
 * The replay viewer's Ask AI backend, with the child process faked: the
 * allowlist and finished-game refusals, frame → seq mapping, parsing the
 * child's answer, the exit/timeout/size failures, and the single-flight lock.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EventEmitter } from 'events';
import type { ChildProcess } from 'child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-replay-ask-'));
process.env.GAME_LOG_DIR = dir;

import { ASK_OUTPUT_LIMIT, ASK_TIMEOUT_MS, askReplay, type SpawnFn } from './replay-ask.js';

function writeGame(id: string, phases: [number, string][]): void {
  const players = ['p1', 'p2'].map(pid => ({
    id: pid, name: pid, hand: [], playDeck: [], siteDeck: [], discardPile: [], sideboard: [], siteDiscardPile: [],
    killPile: [], outOfPlayPile: [], companies: [], characters: {}, agents: [],
  }));
  const lines = phases.map(([stateSeq, phase]) => JSON.stringify({
    ts: '2026-08-01T10:00:00.000Z', event: 'state', stateSeq, reason: 'x', turn: 1, phase, activePlayer: 'p1',
    legalActions: {},
    state: {
      gameId: 'g', stateSeq, players, activePlayer: 'p1', turnNumber: 1, startingPlayer: 'p1',
      phaseState: { phase, winner: null, finalScores: {}, finishedPlayers: [], winReason: 'last-player' },
    },
  }));
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), lines.join('\n') + '\n');
}

beforeAll(() => {
  writeGame('done-1', [[5, 'organization'], [9, 'organization'], [12, 'game-over']]);
  writeGame('live-1', [[5, 'organization'], [9, 'organization']]);
});
afterAll(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

/** A fake child: stdout emitter, kill spy, and helpers to finish it. */
class FakeChild extends EventEmitter {
  stdout = new EventEmitter();
  kill = vi.fn(() => true);
  pid: number | undefined = undefined;
  say(text: string): void { this.stdout.emit('data', Buffer.from(text)); }
  exit(code: number): void { this.emit('close', code); }
}

function fakeSpawn(): { spawn: SpawnFn; children: FakeChild[]; calls: { args: string[]; env: NodeJS.ProcessEnv; options: Parameters<SpawnFn>[2] }[] } {
  const children: FakeChild[] = [];
  const calls: { args: string[]; env: NodeJS.ProcessEnv; options: Parameters<SpawnFn>[2] }[] = [];
  const spawn: SpawnFn = (_cmd, args, options) => {
    const child = new FakeChild();
    children.push(child);
    calls.push({ args, env: options.env, options });
    return child as unknown as ChildProcess;
  };
  return { spawn, children, calls };
}

const ask = (over: Partial<Parameters<typeof askReplay>[0]> = {}) =>
  ({ gameId: 'done-1', frameIndex: 1, seat: 'p1', agent: 'h2', ...over });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('askReplay refusals', () => {
  test('an agent off the allowlist never spawns', async () => {
    const f = fakeSpawn();
    const r = await askReplay(ask({ agent: 'mc:ms=60000' }), f.spawn);
    expect(r).toMatchObject({ status: 'error', reason: 'bad-agent' });
    expect(f.children).toHaveLength(0);
  });

  test('an unfinished game, bad seat, unknown game and unknown frame are refused', async () => {
    const f = fakeSpawn();
    expect(await askReplay(ask({ gameId: 'live-1' }), f.spawn)).toMatchObject({ reason: 'unfinished' });
    expect(await askReplay(ask({ seat: 'p9' }), f.spawn)).toMatchObject({ reason: 'bad-seat' });
    expect(await askReplay(ask({ gameId: 'nope-1' }), f.spawn)).toMatchObject({ reason: 'not-found' });
    expect(await askReplay(ask({ frameIndex: 3 }), f.spawn)).toMatchObject({ reason: 'not-found' });
    expect(f.children).toHaveLength(0);
  });
});

describe('askReplay child handling', () => {
  test('maps the frame index to its seq, sets GAME_LOG_DIR and parses the answer', async () => {
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    const args = f.calls[0].args;
    expect(args.slice(args.indexOf('--game'))).toEqual(['--game', 'done-1', '--seq', '9', '--seat', 'p1', '--agent', 'h2']);
    expect(f.calls[0].env.GAME_LOG_DIR).toBe(dir);
    f.children[0].say(JSON.stringify({ ok: true, agent: 'h2', lines: ['a', 'b'], elapsedMs: 12 }) + '\n');
    f.children[0].exit(0);
    expect(await p).toEqual({ status: 'ok', agent: 'h2', lines: ['a', 'b'], elapsedMs: 12 });
  });

  test('a non-zero exit is an error carrying the child message', async () => {
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    f.children[0].say(JSON.stringify({ ok: false, message: 'boom' }) + '\n');
    f.children[0].exit(1);
    expect(await p).toMatchObject({ status: 'error', message: 'boom', reason: 'failed' });
  });

  test('unparseable output with exit 0 is an error', async () => {
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    f.children[0].say('garbage');
    f.children[0].exit(0);
    expect(await p).toMatchObject({ status: 'error' });
  });

  test('a hung child is killed after the timeout', async () => {
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    await vi.advanceTimersByTimeAsync(ASK_TIMEOUT_MS - 1);
    expect(f.children[0].kill).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toEqual({ status: 'timeout' });
    expect(f.children[0].kill).toHaveBeenCalled();
  });

  test('kills the whole process group of a detached child', async () => {
    const f = fakeSpawn();
    const killGroup = vi.fn();
    const p = askReplay(ask(), f.spawn, killGroup);
    f.children[0].pid = 4242;
    expect(f.calls[0].options).toMatchObject({ detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    await vi.advanceTimersByTimeAsync(ASK_TIMEOUT_MS);
    expect(await p).toEqual({ status: 'timeout' });
    expect(killGroup).toHaveBeenCalledWith(4242);
    expect(f.children[0].kill).not.toHaveBeenCalled();
  });

  test('oversized output kills the child and is rejected', async () => {
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    f.children[0].say('x'.repeat(ASK_OUTPUT_LIMIT + 1));
    expect(await p).toMatchObject({ status: 'error' });
    expect(f.children[0].kill).toHaveBeenCalled();
  });

  test('a second concurrent call is busy, and the lock is released afterwards', async () => {
    const f = fakeSpawn();
    const first = askReplay(ask(), f.spawn);
    expect(await askReplay(ask(), f.spawn)).toEqual({ status: 'busy' });
    expect(f.children).toHaveLength(1);
    f.children[0].exit(1);
    await first;
    const third = askReplay(ask(), f.spawn);
    expect(f.children).toHaveLength(2);
    f.children[1].say(JSON.stringify({ ok: true, agent: 'h2', lines: ['x'], elapsedMs: 1 }));
    f.children[1].exit(0);
    expect((await third).status).toBe('ok');
  });

  test('a spawn that throws releases the lock', async () => {
    const boom: SpawnFn = () => { throw new Error('no npx'); };
    expect(await askReplay(ask(), boom)).toMatchObject({ status: 'error' });
    const f = fakeSpawn();
    const p = askReplay(ask(), f.spawn);
    expect(f.children).toHaveLength(1);
    f.children[0].exit(1);
    await p;
  });
});
