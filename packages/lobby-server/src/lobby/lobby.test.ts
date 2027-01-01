/**
 * @module lobby/lobby.test
 *
 * Tests for lobby presence and the watchable-games broadcast: a player who
 * enters an AI game must show up as a "player vs. AI-*" game row (watchable
 * by others) rather than as a challengeable individual entry.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type WebSocket from 'ws';
import { describe, test, expect, vi, beforeAll } from 'vitest';

// SAVE_DIR is read once when lobby.ts loads, so it must be set before
// lobby.ts is imported — hence the dynamic import below. A human rejoin
// needs a save file.
const saveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-lobby-saves-'));
process.env.SAVE_DIR = saveDir;

/** Write an autosave for a name pair, as a crashed game server leaves one. */
function writeSave(name1: string, name2: string): void {
  const key = [name1.toLowerCase(), name2.toLowerCase()].sort().join('_vs_');
  fs.writeFileSync(path.join(saveDir, `${key}-autosave.json`), '{}');
}

const launchGame = vi.fn();

vi.mock('../games/launcher.js', () => ({
  launchGame: (...args: unknown[]) => launchGame(...args) as unknown,
}));
vi.mock('../games/models.js', () => ({
  resolveModelFile: () => undefined,
}));
vi.mock('../auth/jwt.js', () => ({
  signGameToken: (name: string, gid: string) => `token-${name}-${gid}`,
}));
vi.mock('../lobby-log.js', () => ({
  lobbyLog: { log: () => undefined },
}));
/** Approved catalog decks the 'random' sentinel can resolve to in tests. */
const APPROVED_CATALOG_DECKS = [
  { id: 'approved-a', name: 'Approved A', approved: true },
  { id: 'approved-b', name: 'Approved B', approved: true },
];

vi.mock('../players/store.js', () => ({
  getDisplayName: (name: string) => name,
  getCredits: () => 0,
  toDirName: (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
  // Every id not covered by a specific fixture below resolves as a plain
  // catalog deck, matching pre-existing tests that pass arbitrary ids
  // (e.g. 'deck-1') straight through with no deck actually on disk.
  findOwnDeckById: (playerName: string, deckId: string) =>
    playerName === 'Alice' && deckId === 'alices-custom-deck'
      ? { id: 'alices-custom-deck', name: 'Alice’s Custom Deck', approved: false }
      : null,
  // 'bobs-custom-deck' stands in for an id nobody can resolve (e.g. another
  // player's own deck) — every other id resolves as a plain catalog deck.
  findDeckById: (_playerName: string, deckId: string) =>
    deckId === 'bobs-custom-deck' ? null : { id: deckId, name: deckId, approved: true },
  listCatalogDecks: () => APPROVED_CATALOG_DECKS,
}));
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

let playerConnected: typeof import('./lobby.js')['playerConnected'];
beforeAll(async () => {
  ({ playerConnected } = await import('./lobby.js'));
});

/** A fake lobby WebSocket that records sent messages and exposes its handlers. */
function fakeWs(): {
  ws: WebSocket;
  sent: { type: string; [key: string]: unknown }[];
  emit: (event: string, data?: unknown) => void;
} {
  const sent: { type: string; [key: string]: unknown }[] = [];
  const handlers = new Map<string, (data?: unknown) => void>();
  const ws = {
    readyState: 1,
    OPEN: 1,
    send: (raw: string) => { sent.push(JSON.parse(raw) as { type: string }); },
    on: (event: string, cb: (data?: unknown) => void) => { handlers.set(event, cb); },
    close: () => undefined,
  } as unknown as WebSocket;
  return { ws, sent, emit: (event, data) => handlers.get(event)?.(data) };
}

/** Send a client message through a fake connection's message handler. */
function say(conn: ReturnType<typeof fakeWs>, msg: object): void {
  conn.emit('message', Buffer.from(JSON.stringify(msg)));
}

/** Wait for the async game-start path (mocked launchGame) to settle. */
const settle = () => new Promise(resolve => setImmediate(resolve));

describe('lobby AI games in the watchable list', () => {
  test('an AI game is broadcast as a watchable "player vs. AI" row for its whole lifetime', async () => {
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9001,
      tokens: ['tok-alice', 'tok-ai'],
      onEnd: (cb: () => void) => { endGame = cb; },
    });

    const alice = fakeWs();
    const bob = fakeWs();
    playerConnected('Alice', alice.ws);
    playerConnected('Bob', bob.ws);

    say(alice, { type: 'play-heuristic-ai', deckId: 'deck-1' });
    await settle();

    // Everyone is told Alice is busy, and the game row names the AI opponent.
    const online = bob.sent.filter(m => m.type === 'online-players').pop()!;
    expect(online.games).toEqual([{
      port: 9001,
      player1: 'Alice',
      player1DisplayName: 'Alice',
      player2: 'AI-Heuristic',
      player2DisplayName: 'AI-Heuristic',
    }]);
    const aliceEntry = (online.players as { name: string; inGame: boolean }[]).find(p => p.name === 'Alice')!;
    expect(aliceEntry.inGame).toBe(true);

    // A non-participant can watch it...
    say(bob, { type: 'watch-game', port: 9001 });
    const watching = bob.sent.filter(m => m.type === 'game-watching').pop()!;
    expect(watching.port).toBe(9001);
    expect(watching.player2DisplayName).toBe('AI-Heuristic');

    // ...but the player in the game cannot.
    say(alice, { type: 'watch-game', port: 9001 });
    const err = alice.sent.filter(m => m.type === 'error').pop()!;
    expect(err.message).toBe('You are a player in that game');

    // When the game ends the row disappears and Alice is challengeable again.
    endGame!();
    const after = bob.sent.filter(m => m.type === 'online-players').pop()!;
    expect(after.games).toEqual([]);
    const aliceAfter = (after.players as { name: string; inGame: boolean }[]).find(p => p.name === 'Alice')!;
    expect(aliceAfter.inGame).toBe(false);

    say(bob, { type: 'watch-game', port: 9001 });
    const gone = bob.sent.filter(m => m.type === 'error').pop()!;
    expect(gone.message).toBe('That game is no longer in progress');

    alice.emit('close');
    bob.emit('close');
  });

  test('a pseudo-AI game is broadcast as a watchable row too', async () => {
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9002,
      tokens: ['tok-carol', 'tok-pseudo'],
      onEnd: (cb: () => void) => { endGame = cb; },
    });

    const carol = fakeWs();
    const dave = fakeWs();
    playerConnected('Carol', carol.ws);
    playerConnected('Dave', dave.ws);

    say(carol, { type: 'play-pseudo-ai', deckId: 'deck-2' });
    await settle();

    const online = dave.sent.filter(m => m.type === 'online-players').pop()!;
    expect(online.games).toEqual([{
      port: 9002,
      player1: 'Carol',
      player1DisplayName: 'Carol',
      player2: 'AI-Pseudo',
      player2DisplayName: 'AI-Pseudo',
    }]);

    endGame!();
    const after = dave.sent.filter(m => m.type === 'online-players').pop()!;
    expect(after.games).toEqual([]);

    carol.emit('close');
    dave.emit('close');
  });
});

describe('AI deck resolution', () => {
  test('deckId "random" resolves to a concrete approved catalog deck, never revealed to the human', async () => {
    launchGame.mockClear();
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9010,
      tokens: ['tok-alice', 'tok-ai'],
      onEnd: (cb: () => void) => { endGame = cb; },
    });
    // Math.random() * 2 -> 1, so the second approved deck ('approved-b') is picked.
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0.9);

    const alice = fakeWs();
    playerConnected('Alice', alice.ws);
    say(alice, { type: 'play-heuristic-ai', deckId: 'random' });
    await settle();

    expect(launchGame).toHaveBeenCalledWith('Alice', 'AI-Heuristic', expect.objectContaining({
      aiDeckId: 'approved-b',
      aiDeckContent: undefined,
    }));

    // The human's own socket must never learn which deck the roll picked —
    // that is the whole point of asking for a surprise opponent.
    const starting = alice.sent.filter(m => m.type === 'game-starting').pop()!;
    expect(starting).not.toHaveProperty('aiDeckId');
    expect(JSON.stringify(starting)).not.toContain('approved-b');

    randomSpy.mockRestore();
    endGame!();
    alice.emit('close');
  });

  test('a plain catalog deckId is forwarded unchanged, as before', async () => {
    launchGame.mockClear();
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9011,
      tokens: ['tok-alice', 'tok-ai'],
      onEnd: (cb: () => void) => { endGame = cb; },
    });

    const alice = fakeWs();
    playerConnected('Alice', alice.ws);
    say(alice, { type: 'play-heuristic-ai', deckId: 'stock-deck' });
    await settle();

    expect(launchGame).toHaveBeenCalledWith('Alice', 'AI-Heuristic', expect.objectContaining({
      aiDeckId: 'stock-deck',
      aiDeckContent: undefined,
    }));

    endGame!();
    alice.emit('close');
  });

  test('a player-owned deckId resolves to its content, forwarded as aiDeckContent', async () => {
    launchGame.mockClear();
    let endGame: (() => void) | undefined;
    launchGame.mockResolvedValueOnce({
      port: 9012,
      tokens: ['tok-alice', 'tok-ai'],
      onEnd: (cb: () => void) => { endGame = cb; },
    });

    const alice = fakeWs();
    playerConnected('Alice', alice.ws);
    say(alice, { type: 'play-heuristic-ai', deckId: 'alices-custom-deck' });
    await settle();

    expect(launchGame).toHaveBeenCalledTimes(1);
    const launchOptions = launchGame.mock.calls[0]?.[2] as { aiDeckId?: string; aiDeckContent?: { id?: string } };
    expect(launchOptions.aiDeckId).toBeUndefined();
    expect(launchOptions.aiDeckContent?.id).toBe('alices-custom-deck');

    endGame!();
    alice.emit('close');
  });

  test('an unresolvable deckId is rejected with an error, not launched', async () => {
    launchGame.mockClear();

    const alice = fakeWs();
    playerConnected('Alice', alice.ws);
    // Bob's own decks are invisible to Alice: findOwnDeckById/findDeckById
    // (mocked above) only resolve 'alices-custom-deck' for player 'Alice'.
    say(alice, { type: 'play-heuristic-ai', deckId: 'bobs-custom-deck' });
    await settle();

    expect(launchGame).not.toHaveBeenCalled();
    const err = alice.sent.filter(m => m.type === 'error').pop()!;
    expect(err.message).toBe('Unknown AI deck');

    alice.emit('close');
  });
});

describe('rejoin-game deduplication', () => {
  test('a second rejoin-game arriving before the first launch finishes is dropped', async () => {
    launchGame.mockClear();
    let resolveLaunch: ((result: unknown) => void) | undefined;
    launchGame.mockImplementationOnce(() => new Promise(resolve => { resolveLaunch = resolve; }));

    const alice = fakeWs();
    const bob = fakeWs();
    playerConnected('Alice', alice.ws);
    playerConnected('Bob', bob.ws);
    writeSave('Alice', 'Bob');

    // Two rejoin-game messages for the same opponent arrive back-to-back —
    // e.g. the client's rejoin-retry timer firing again before the first
    // game-server has finished spawning. Only the first should launch a
    // server; a second live process restoring the same save would race the
    // first one's actions (reported as the AI seat endlessly re-transferring
    // an item between characters).
    say(alice, { type: 'rejoin-game', opponent: 'Bob' });
    say(alice, { type: 'rejoin-game', opponent: 'Bob' });
    await settle();

    expect(launchGame).toHaveBeenCalledTimes(1);

    resolveLaunch!({
      port: 9003,
      tokens: ['tok-alice', 'tok-bob'],
      onEnd: () => undefined,
    });
    await settle();

    expect(alice.sent.filter(m => m.type === 'game-starting')).toHaveLength(1);

    alice.emit('close');
    bob.emit('close');
  });
});

/**
 * A fake WebSocket whose `close()` fires its registered 'close' handler
 * SYNCHRONOUSLY — modelling an already-closing socket, the case that made a
 * reconnect delete the player from presence when the old socket was closed
 * before the entry was repointed at the new one.
 */
function fakeWsSyncClose(): ReturnType<typeof fakeWs> {
  const sent: { type: string; [key: string]: unknown }[] = [];
  const handlers = new Map<string, (data?: unknown) => void>();
  const ws = {
    readyState: 1,
    OPEN: 1,
    send: (raw: string) => { sent.push(JSON.parse(raw) as { type: string }); },
    on: (event: string, cb: (data?: unknown) => void) => { handlers.set(event, cb); },
    close: () => { handlers.get('close')?.(undefined); },
  } as unknown as WebSocket;
  return { ws, sent, emit: (event, data) => handlers.get(event)?.(data) };
}

describe('reconnect with a synchronously-closing old socket', () => {
  test('the reconnecting player stays in presence (old socket close must not evict them)', () => {
    const observer = fakeWs();
    playerConnected('Observer', observer.ws);

    // First connection whose close() fires synchronously.
    const first = fakeWsSyncClose();
    playerConnected('Zara', first.ws);

    // Reconnect: playerConnected calls first.ws.close(), which synchronously
    // runs first's close handler. Zara must remain online.
    const second = fakeWs();
    playerConnected('Zara', second.ws);

    const online = observer.sent.filter(m => m.type === 'online-players').pop()!;
    const names = (online.players as { name: string }[]).map(p => p.name);
    expect(names).toContain('Zara');

    // And Zara's new socket is the live one: a broadcast reaches it.
    playerConnected('Late', fakeWs().ws);
    expect(second.sent.some(m => m.type === 'online-players')).toBe(true);

    first.emit('close');
    second.emit('close');
    observer.emit('close');
  });
});
