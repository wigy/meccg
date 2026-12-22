/**
 * @module lobby/protocol-scenario.test
 *
 * The lobby's `play-scenario` message over the real lobby handler with a faked
 * launcher: a known id launches a game server with the scenario against the
 * passive "Opponent" seat and tells the browser the goal; an unknown id gets an
 * error and launches nothing; scenario games are marked in the lobby log.
 */

import { describe, test, expect, vi } from 'vitest';
import type WebSocket from 'ws';

const harness = vi.hoisted(() => ({
  launches: [] as { port: number; endCbs: (() => void)[] }[],
  options: [] as (Record<string, unknown> | undefined)[],
  names: [] as [string, string][],
  killed: [] as number[],
}));

vi.mock('../games/launcher.js', () => ({
  launchGame: vi.fn((p1: string, p2: string, options?: Record<string, unknown>) => {
    harness.options.push(options);
    harness.names.push([p1, p2]);
    const port = 4001 + harness.launches.length;
    const endCbs: (() => void)[] = [];
    harness.launches.push({ port, endCbs });
    return Promise.resolve({
      port,
      tokens: ['token-1', 'token-2'] as [string, string],
      onEnd: (cb: () => void) => { endCbs.push(cb); },
      pseudoAiRelay: null,
    });
  }),
  // Mirrors the real launcher: killing fires the game's exit callbacks
  // (registered at launch) before the kill promise resolves.
  killGame: vi.fn((port: number) => {
    harness.killed.push(port);
    const launch = harness.launches.find(l => l.port === port);
    if (launch) for (const cb of launch.endCbs) cb();
    return Promise.resolve();
  }),
}));
vi.mock('../games/models.js', () => ({ resolveModelFile: () => undefined }));
vi.mock('../auth/jwt.js', () => ({ signGameToken: () => 'signed-token' }));
vi.mock('../players/store.js', () => ({ getDisplayName: (n: string) => n, getCredits: () => 0 }));
// Nobody in these tests plays a sealed deck; see `sealed/play.test.ts`.
vi.mock('../sealed/play.js', () => ({
  AI_SEALED_DECK: 'sealed',
  aiGameProblem: () => null,
  aiSealedSeat: () => null,
  hasSealedDeckSelected: () => false,
  isAiSealedDeckId: () => false,
  pairPlayers: () => ({ ok: true }),
  sealedPoolsOf: () => undefined,
}));
vi.mock('../mail/store.js', () => ({
  countUnread: () => 0,
  mailNotification: () => ({ type: 'mail-notification', unreadCount: 0, unreadAnnouncements: 0 }),
}));
vi.mock('../lobby-log.js', () => ({ lobbyLog: { log: () => {}, close: () => {} } }));

import { playerConnected, getOwnActiveGame } from './lobby.js';

/** A fake lobby WebSocket recording sent messages and exposing its handlers. */
function makeWs() {
  const handlers: Record<string, (arg?: unknown) => void> = {};
  return {
    OPEN: 1,
    readyState: 1,
    sent: [] as { type: string; [key: string]: unknown }[],
    on(event: string, cb: (arg?: unknown) => void) { handlers[event] = cb; },
    close() {},
    send(data: string) { this.sent.push(JSON.parse(data) as { type: string }); },
    emit(event: string, arg?: unknown) { handlers[event]?.(arg); },
    message(msg: object) { handlers['message']?.(Buffer.from(JSON.stringify(msg))); },
  };
}

/** Let the lobby's fire-and-forget async launch chains settle. */
const settle = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

describe('play-scenario', () => {
  test('a known id launches the game server with the scenario and announces the goal', async () => {
    const ws = makeWs();
    playerConnected('wigy', ws as unknown as WebSocket);
    ws.message({ type: 'play-scenario', scenarioId: 'survive-the-strike' });
    await settle();

    const i = harness.options.length - 1;
    expect(harness.options[i]).toMatchObject({ scenario: 'survive-the-strike' });
    expect(harness.names[i]).toEqual(['wigy', 'Opponent']);
    const started = ws.sent.find(m => m.type === 'game-starting');
    expect(started).toBeDefined();
    expect(started?.opponent).toBe('Opponent');
    expect(started?.scenario).toMatchObject({ id: 'survive-the-strike' });
    expect((started?.scenario as { goal: string }).goal).toContain('Barrow-downs');
    expect(ws.sent.find(m => m.type === 'error')).toBeUndefined();
  });

  test('an unknown id gets an error and launches nothing', async () => {
    const ws = makeWs();
    playerConnected('frodo', ws as unknown as WebSocket);
    const before = harness.launches.length;
    ws.message({ type: 'play-scenario', scenarioId: 'no-such-scenario' });
    ws.message({ type: 'play-scenario' });
    await settle();

    expect(harness.launches.length).toBe(before);
    const errors = ws.sent.filter(m => m.type === 'error');
    expect(errors).toHaveLength(2);
    expect(errors[0].message).toBe('Unknown scenario');
  });

  test('a player already in another game is refused', async () => {
    const ws = makeWs();
    playerConnected('sam', ws as unknown as WebSocket);
    ws.message({ type: 'play-tutorial' });
    await settle();
    const before = harness.launches.length;
    ws.message({ type: 'play-scenario', scenarioId: 'corruption-check' });
    await settle();

    expect(harness.launches.length).toBe(before);
    expect(ws.sent.filter(m => m.type === 'error').at(-1)?.message).toBe('You are already in a game');
  });

  test('starting another scenario replaces a lingering scenario server', async () => {
    const ws = makeWs();
    playerConnected('pippin', ws as unknown as WebSocket);
    ws.message({ type: 'play-scenario', scenarioId: 'first-company-move' });
    await settle();
    const oldPort = ws.sent.find(m => m.type === 'game-starting')?.port as number;

    ws.message({ type: 'play-scenario', scenarioId: 'corruption-check' });
    await settle();
    expect(harness.killed).toContain(oldPort);
    const starts = ws.sent.filter(m => m.type === 'game-starting');
    expect(starts).toHaveLength(2);
    expect(starts[1].port).not.toBe(oldPort);
  });
  test('a running scenario is not listed as the player\'s own active game', async () => {
    const ws = makeWs();
    playerConnected('merry', ws as unknown as WebSocket);
    ws.message({ type: 'play-scenario', scenarioId: 'first-company-move' });
    await settle();
    expect(ws.sent.find(m => m.type === 'game-starting')).toBeDefined();
    expect(getOwnActiveGame('merry')).toBeNull();
  });

  test('a rejoin to a scenario game is refused and launches nothing', async () => {
    const ws = makeWs();
    playerConnected('bilbo', ws as unknown as WebSocket);
    const before = harness.launches.length;
    ws.message({ type: 'rejoin-game', opponent: 'Opponent' });
    await settle();
    expect(harness.launches.length).toBe(before);
    expect(ws.sent.filter(m => m.type === 'error').at(-1)?.message).toContain('Scenario games cannot be rejoined');
  });
});
