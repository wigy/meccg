/**
 * @module lobby/tournament-match.test
 *
 * Starting a tournament match from the lobby, and what the end of its game
 * does: the winner is recorded from the game record, the next round is paired
 * and the players are told. The game server is a fake launcher; tournaments,
 * decks and game records are real files in a throwaway HOME.
 */

import * as fs from 'fs';
import type WebSocket from 'ws';
import { describe, test, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';

const { home, launchGame } = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? '/tmp'}/meccg-tournament-match-test-${process.pid}`;
  process.env.HOME = dir;
  process.env.PLAYERS_DIR = `${dir}/players`;
  process.env.TOURNAMENTS_DIR = `${dir}/tournaments`;
  process.env.GAME_RECORDS_DIR = `${dir}/games`;
  process.env.SAVE_DIR = `${dir}/saves`;
  return { home: dir, launchGame: vi.fn() };
});

vi.mock('../games/launcher.js', () => ({ launchGame, killGame: () => undefined }));
vi.mock('../games/models.js', () => ({ resolveModelFile: () => undefined }));
vi.mock('../auth/jwt.js', () => ({ signGameToken: () => 'token' }));
vi.mock('../lobby-log.js', () => ({ lobbyLog: { log: () => undefined } }));
vi.mock('../mail/store.js', () => ({ countUnread: () => 0, mailNotification: () => ({ type: 'mail-notification' }) }));

import { playerConnected } from './lobby.js';
import * as store from '../tournaments/store.js';
import * as players from '../players/store.js';

type Message = { type: string; message?: string; deckId?: string; round?: number; opponent?: string | null };

function connect(name: string): { sent: Message[]; say: (msg: unknown) => void; leave: () => void } {
  const sent: Message[] = [];
  const handlers = new Map<string, (data?: unknown) => void>();
  playerConnected(name, {
    readyState: 1, OPEN: 1, close: () => undefined,
    send: (raw: string) => { sent.push(JSON.parse(raw) as Message); },
    on: (event: string, cb: (data?: unknown) => void) => { handlers.set(event, cb); },
  } as unknown as WebSocket);
  return { sent, say: msg => handlers.get('message')!(JSON.stringify(msg)), leave: () => handlers.get('close')!() };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const NAMES = ['p1', 'p2', 'p3', 'p4'];
let endGame: () => void = () => undefined;
let tournamentId = '';

beforeAll(() => {
  const catalog = players.findDeckById('x', 'challenge-deck-1');
  if (!catalog) throw new Error('catalog deck missing');
  for (const n of NAMES) players.savePlayerDeck(n, { ...catalog, id: 'mine' });
});
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); });

beforeEach(() => {
  vi.resetAllMocks();
  fs.rmSync(process.env.GAME_RECORDS_DIR!, { recursive: true, force: true });
  launchGame.mockResolvedValue({ port: 1, gameId: 'game-1', tokens: ['a', 'b'], onEnd: (end: () => void) => { endGame = end; } });
  const created = store.createTournament('admin', { name: 'Cup', rounds: 2 });
  if (!created.ok) throw new Error(created.error);
  tournamentId = created.tournament.id;
  for (const n of NAMES) store.registerPlayer(tournamentId, n, 'mine');
  store.startTournament(tournamentId);
});

/** The first match of round 1, and the other one. */
function matches(): { first: store.TournamentMatch; other: store.TournamentMatch } {
  const [first, other] = store.getTournament(tournamentId)!.matches;
  return { first, other };
}

describe('start-tournament-match', () => {
  test('is refused while the opponent is offline', async () => {
    const { first } = matches();
    const me = connect(first.a);
    me.say({ type: 'start-tournament-match', tournamentId });
    await settle();

    expect(me.sent.find(m => m.type === 'error')?.message).toBe('Your opponent is not online');
    expect(launchGame).not.toHaveBeenCalled();
    me.leave();
  });

  test('is refused while the opponent is in a game', async () => {
    const { first } = matches();
    const [me, opp] = [connect(first.a), connect(first.b!)];
    opp.say({ type: 'play-tutorial' });
    await settle();
    expect(launchGame).toHaveBeenCalledTimes(1);
    me.say({ type: 'start-tournament-match', tournamentId });
    await settle();

    expect(me.sent.find(m => m.type === 'error')?.message).toBe('Your opponent is not online');
    expect(launchGame).toHaveBeenCalledTimes(1);
    endGame();
    me.leave(); opp.leave();
  });

  test('launches with both snapshot decks and marks the match playing', async () => {
    const { first } = matches();
    const [a, b] = [connect(first.a), connect(first.b!)];
    b.say({ type: 'start-tournament-match', tournamentId });
    await settle();

    const t = store.getTournament(tournamentId)!;
    const options = launchGame.mock.calls[0][2] as { lockedDecks: Record<string, { id: string }> };
    expect(launchGame.mock.calls[0].slice(0, 2)).toEqual([first.a, first.b]);
    expect(Object.keys(options.lockedDecks).sort()).toEqual([first.a, first.b].sort());
    expect(options.lockedDecks[first.a]).toEqual(t.entries.find(e => e.player === first.a)!.deck);
    expect(t.matches[0]).toMatchObject({ state: 'playing', gameId: 'game-1' });
    for (const p of [a, b]) expect(p.sent.find(m => m.type === 'game-starting')?.deckId).toBe('mine');
    endGame();
    a.leave(); b.leave();
  });

  test('the end of the game records the winner and pairs the next round', async () => {
    const { first, other } = matches();
    const [a, b, c, d] = [connect(first.a), connect(first.b!), connect(other.a), connect(other.b!)];
    store.setMatchResult(tournamentId, 1, other.a, other.a);
    a.say({ type: 'start-tournament-match', tournamentId });
    await settle();
    fs.mkdirSync(process.env.GAME_RECORDS_DIR!, { recursive: true });
    fs.writeFileSync(`${process.env.GAME_RECORDS_DIR}/game-1.json`, JSON.stringify({
      winner: first.b, endedAt: new Date().toISOString(), players: [{ name: first.a }, { name: first.b }],
    }));
    endGame();

    const t = store.getTournament(tournamentId)!;
    expect(t.matches[0]).toMatchObject({ state: 'done', winner: first.b });
    expect(t.currentRound).toBe(2);
    for (const p of [a, b, c, d]) {
      expect(p.sent.find(m => m.type === 'tournament-round-ready')).toMatchObject({ round: 2 });
    }
    for (const p of [a, b, c, d]) p.leave();
  });

  test('a game without a record leaves the match pending', async () => {
    const { first } = matches();
    const [a, b] = [connect(first.a), connect(first.b!)];
    a.say({ type: 'start-tournament-match', tournamentId });
    await settle();
    endGame();

    expect(store.getTournament(tournamentId)!.matches[0]).toMatchObject({ state: 'pending', note: 'no result' });
    a.leave(); b.leave();
  });
});
