/**
 * @module lobby/game-events.test
 *
 * Business events of the game lifecycle: `game.started`, `game.finished`
 * and `game.launch_failed`, carrying the game kind and no player names.
 */

import type WebSocket from 'ws';
import { describe, test, expect, vi, beforeAll, beforeEach } from 'vitest';
import { logs } from '@opentelemetry/api';
import { InMemoryLogRecordExporter, LoggerProvider, SimpleLogRecordProcessor } from '@opentelemetry/sdk-logs';

const launchGame = vi.fn();

vi.mock('../games/launcher.js', () => ({
  launchGame: (...args: unknown[]) => launchGame(...args) as unknown,
  killGame: () => Promise.resolve(),
}));
vi.mock('../games/models.js', () => ({ resolveModelFile: () => undefined }));
vi.mock('../auth/jwt.js', () => ({ signGameToken: (name: string, gid: string) => `token-${name}-${gid}` }));
vi.mock('../lobby-log.js', () => ({ lobbyLog: { log: () => undefined } }));
vi.mock('../players/store.js', () => ({
  getDisplayName: (name: string) => name,
  getCredits: () => 0,
  toDirName: (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
  findOwnDeckById: () => null,
  findDeckById: (_playerName: string, deckId: string) => ({ id: deckId, name: deckId, approved: true }),
  listCatalogDecks: () => [],
}));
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

import { playerConnected } from './lobby.js';

const records = new InMemoryLogRecordExporter();

beforeAll(() => {
  logs.setGlobalLoggerProvider(new LoggerProvider({ processors: [new SimpleLogRecordProcessor({ exporter: records })] }));
});

beforeEach(() => {
  launchGame.mockReset();
  records.reset();
});

/** A fake lobby WebSocket exposing its handlers. */
function fakeWs(): { ws: WebSocket; emit: (event: string, data?: unknown) => void } {
  const handlers = new Map<string, (data?: unknown) => void>();
  const ws = {
    readyState: 1,
    OPEN: 1,
    send: () => undefined,
    on: (event: string, cb: (data?: unknown) => void) => { handlers.set(event, cb); },
    close: () => undefined,
  } as unknown as WebSocket;
  return { ws, emit: (event, data) => handlers.get(event)?.(data) };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

describe('game events', () => {
  test('an AI launch emits game.started, and the end emits game.finished', async () => {
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9201, tokens: ['a', 'b'], gameId: 'Zed-vs-Heuristic-1',
      onEnd: (cb: () => void) => { endGame = cb; },
    });
    const conn = fakeWs();
    playerConnected('Zed', conn.ws);
    conn.emit('message', Buffer.from(JSON.stringify({ type: 'play-heuristic-ai', deckId: 'deck-1' })));
    await settle();

    let found = records.getFinishedLogRecords();
    expect(found).toHaveLength(1);
    expect(found[0].eventName).toBe('game.started');
    expect(found[0].attributes).toEqual({ 'game.kind': 'ai' });

    endGame!();
    found = records.getFinishedLogRecords();
    expect(found).toHaveLength(2);
    expect(found[1].eventName).toBe('game.finished');
    expect(found[1].attributes['game.kind']).toBe('ai');
    const duration = found[1].attributes['game.duration_s'] as number;
    expect(Number.isInteger(duration)).toBe(true);
    expect(duration).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(found).includes('Zed')).toBe(false);
    conn.emit('close');
  });

  test('a rejected launch emits game.launch_failed only', async () => {
    launchGame.mockRejectedValueOnce(new Error('no port'));
    const conn = fakeWs();
    playerConnected('Yan', conn.ws);
    conn.emit('message', Buffer.from(JSON.stringify({ type: 'play-heuristic-ai', deckId: 'deck-1' })));
    await settle();
    // The crash report is a separate record without an event name.
    const found = records.getFinishedLogRecords().filter(r => r.eventName !== undefined);
    expect(found.map(r => r.eventName)).toEqual(['game.launch_failed']);
    expect(found[0].attributes).toEqual({ 'game.kind': 'ai' });
    conn.emit('close');
  });
});
