/**
 * @module lobby/sealed-pairing.test
 *
 * The lobby asks whether two seats may play before every new game, tells the
 * players when they may not, and hands the opened cards to the game server. The
 * decision itself is tested in `sealed/play.test.ts`, so it is mocked here.
 */

import * as fs from 'fs';
import * as path from 'path';
import type WebSocket from 'ws';
import { describe, test, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const { saveDir, launchGame, play } = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/meccg-sealed-pairing-test-${process.pid}`;
  process.env.SAVE_DIR = dir;
  return {
    saveDir: dir,
    launchGame: vi.fn(),
    play: { pairPlayers: vi.fn(), aiGameProblem: vi.fn(), aiSealedSeat: vi.fn(), sealedPoolsOf: vi.fn() },
  };
});

vi.mock('../games/launcher.js', () => ({ launchGame }));
vi.mock('../games/models.js', () => ({ resolveModelFile: () => undefined }));
vi.mock('../auth/jwt.js', () => ({ signGameToken: () => 'token' }));
vi.mock('../lobby-log.js', () => ({ lobbyLog: { log: () => undefined } }));
vi.mock('../players/store.js', () => ({
  getDisplayName: (name: string) => name,
  getCredits: () => 0,
  toDirName: (name: string) => name.toLowerCase(),
  findOwnDeckById: () => null,
  findDeckById: () => null,
  listCatalogDecks: () => [],
}));
vi.mock('../mail/store.js', () => ({ countUnread: () => 0, mailNotification: () => ({ type: 'mail-notification' }) }));
vi.mock('../sealed/play.js', () => ({
  ...play,
  AI_SEALED_DECK: 'sealed',
  hasSealedDeckSelected: () => true,
  isAiSealedDeckId: (id: string) => id.startsWith('sealed'),
}));

import { playerConnected } from './lobby.js';

type Message = { type: string; message?: string };

/** A player in the lobby: what they were sent, and a way to send for them. */
function connect(name: string): { sent: Message[]; say: (msg: unknown) => void; types: () => string[]; leave: () => void } {
  const sent: Message[] = [];
  const handlers = new Map<string, (data?: unknown) => void>();
  playerConnected(name, {
    readyState: 1, OPEN: 1, close: () => undefined,
    send: (raw: string) => { sent.push(JSON.parse(raw) as Message); },
    on: (event: string, cb: (data?: unknown) => void) => { handlers.set(event, cb); },
  } as unknown as WebSocket);
  return {
    sent, types: () => sent.map(m => m.type),
    say: msg => handlers.get('message')!(JSON.stringify(msg)),
    leave: () => handlers.get('close')!(),
  };
}
/** Ends the game that the test launched, if any. */
let endGame: () => void = () => undefined;
const settle = () => new Promise(resolve => setImmediate(resolve));
const refused = { ok: false, error: 'Sealed decks only play each other.' };

beforeEach(() => {
  vi.resetAllMocks();
  fs.rmSync(saveDir, { recursive: true, force: true });
  launchGame.mockResolvedValue({ port: 1, tokens: ['a', 'b'], onEnd: (end: () => void) => { endGame = end; } });
  play.aiGameProblem.mockReturnValue(null);
});
afterEach(() => { endGame(); endGame = () => undefined; });
afterAll(() => { fs.rmSync(saveDir, { recursive: true, force: true }); });

describe('challenges', () => {
  test('a refused one does not reach the opponent', () => {
    play.pairPlayers.mockReturnValue(refused);
    const [alice, bob] = [connect('Alice'), connect('Bob')];
    alice.say({ type: 'challenge', opponentName: 'Bob' });

    expect(alice.sent.find(m => m.type === 'error')?.message).toBe(refused.error);
    expect(bob.types()).not.toContain('challenge-received');
    alice.leave(); bob.leave();
  });

  test('the decks are checked again when it is accepted', async () => {
    play.pairPlayers.mockReturnValueOnce({ ok: true }).mockReturnValueOnce(refused);
    const [alice, bob] = [connect('Alice'), connect('Bob')];
    alice.say({ type: 'challenge', opponentName: 'Bob' });
    expect(bob.types()).toContain('challenge-received');
    bob.say({ type: 'accept-challenge', from: 'Alice' });
    await settle();

    for (const player of [alice, bob]) expect(player.sent.find(m => m.type === 'error')?.message).toBe(refused.error);
    expect(launchGame).not.toHaveBeenCalled();
    alice.leave(); bob.leave();
  });

  test('a game of two sealed decks is launched with the opened cards', async () => {
    const sealedPools = { Alice: ['tw-1'], Bob: ['tw-2'] };
    play.pairPlayers.mockReturnValue({ ok: true, sealedPools });
    play.sealedPoolsOf.mockReturnValue(sealedPools);
    const [alice, bob] = [connect('Alice'), connect('Bob')];
    alice.say({ type: 'challenge', opponentName: 'Bob' });
    bob.say({ type: 'accept-challenge', from: 'Alice' });
    await settle();

    expect(launchGame).toHaveBeenCalledWith('Alice', 'Bob', { sealedPools });
    alice.leave(); bob.leave();
  });

  test('a saved game may be continued with any decks', () => {
    play.pairPlayers.mockReturnValue(refused);
    fs.mkdirSync(saveDir, { recursive: true });
    fs.writeFileSync(path.join(saveDir, 'alice_vs_bob-autosave.json'), '{}');
    const [alice, bob] = [connect('Alice'), connect('Bob')];
    alice.say({ type: 'challenge', opponentName: 'Bob' });

    expect(bob.types()).toContain('challenge-received');
    alice.leave(); bob.leave();
  });
});

describe('games against an AI', () => {
  test('a refused one is not started', async () => {
    play.aiGameProblem.mockReturnValue('The AI has no sealed deck yet.');
    const alice = connect('Alice');
    alice.say({ type: 'play-heuristic-ai', deckId: 'sealed' });
    await settle();

    expect(alice.sent.find(m => m.type === 'error')?.message).toBe('The AI has no sealed deck yet.');
    expect(launchGame).not.toHaveBeenCalled();
    alice.leave();
  });

  test('the AI gets its deck of the week, and the player does not learn which', async () => {
    const deck = { id: 'ai-sealed-2026-12-11' };
    const sealedPools = { Alice: ['tw-1'], 'AI-Heuristic': ['tw-2'] };
    play.aiSealedSeat.mockReturnValue({ id: 'sealed:2026-12-11', deck, sealedPools });
    const alice = connect('Alice');
    alice.say({ type: 'play-heuristic-ai', deckId: 'sealed' });
    await settle();

    expect(launchGame).toHaveBeenCalledWith('Alice', 'AI-Heuristic', expect.objectContaining({ aiDeckContent: deck, sealedPools }));
    expect(JSON.stringify(alice.sent)).not.toContain('tw-2');
    alice.leave();
  });

  test('the Pseudo-AI does not play sealed decks', async () => {
    const alice = connect('Alice');
    alice.say({ type: 'play-pseudo-ai', deckId: 'approved-a' });
    await settle();

    expect(alice.types()).toContain('error');
    expect(launchGame).not.toHaveBeenCalled();
    alice.leave();
  });
});
