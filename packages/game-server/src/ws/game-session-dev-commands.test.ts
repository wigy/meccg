/**
 * @module game-session-dev-commands.test
 *
 * Tests that the developer tools (undo, cheat-roll, swap-hand, save/load, …)
 * answer only the players of the game. The lobby starts every game server
 * with `--dev`, so without this check a spectator or an unjoined socket could
 * rewrite a live game and, by marking it cheated, void its rated result.
 */

import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { describe, test, expect, vi } from 'vitest';
import { Alignment } from '@meccg/shared';
import type { CardDefinitionId, GameState } from '@meccg/shared';
import { GameSession } from './game-session.js';

// GameSession and its loggers resolve SAVE_DIR / LOG_DIR / the home directory
// once at import time, so these must be redirected before the imports above
// run — which is exactly what vi.hoisted guarantees.
const { TMP_HOME } = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/meccg-session-dev-commands-test`;
  process.env.HOME = home;
  process.env.SAVE_DIR = `${home}/saves`;
  process.env.LOG_DIR = `${home}/logs`;
  delete process.env.JWT_SECRET;
  return { TMP_HOME: home };
});

// Wiped on the way in rather than torn down afterwards: the loggers open their
// streams asynchronously, so deleting the tree in afterAll races them.
fs.rmSync(TMP_HOME, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP_HOME, 'logs'), { recursive: true });
fs.mkdirSync(path.join(TMP_HOME, '.meccg', 'logs', 'games'), { recursive: true });

const BALIN = 'tw-123' as CardDefinitionId;
const GANDALF = 'tw-156' as CardDefinitionId;
const THRAIN = 'tw-149' as CardDefinitionId;
const RIVENDELL = 'tw-258' as CardDefinitionId;

const REFUSAL = 'Only a player of this game can use developer tools';

/** A stand-in for the `ws` WebSocket carrying only what GameSession touches. */
class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly sent: Record<string, unknown>[] = [];

  send(raw: string): void {
    this.sent.push(JSON.parse(raw) as Record<string, unknown>);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }

  message(msg: Record<string, unknown>): void {
    this.emit('message', Buffer.from(JSON.stringify(msg)));
  }

  join(name: string): void {
    this.message({
      type: 'join',
      name,
      alignment: Alignment.Wizard,
      draftPool: [BALIN, THRAIN],
      playDeck: [GANDALF],
      siteDeck: [RIVENDELL],
      sideboard: [],
    });
  }

  /** Whether an `info` message starting with `CHEAT:` has arrived. */
  sawCheat(): boolean {
    return this.sent.some(m => m.type === 'info' && String(m.message).startsWith('CHEAT:'));
  }
}

/** Reads the session's private game state. */
function stateOf(session: GameSession): GameState {
  const state = (session as unknown as { state: GameState | null }).state;
  if (!state) throw new Error('game has not started');
  return state;
}

/** A session with Alice and Bob seated and their sockets returned. */
function seatedGame(): { alice: FakeSocket; bob: FakeSocket; session: GameSession } {
  const session = new GameSession({ dev: true, playerNames: ['Alice', 'Bob'] });
  const alice = new FakeSocket();
  const bob = new FakeSocket();
  session.addConnection(alice as never);
  session.addConnection(bob as never);
  alice.join('Alice');
  bob.join('Bob');
  return { alice, bob, session };
}

const DEV_COMMANDS: readonly Record<string, unknown>[] = [
  { type: 'swap-hand' },
  { type: 'undo' },
  { type: 'cheat-roll', total: 7 },
  { type: 'reseed' },
  { type: 'load' },
  { type: 'save' },
  { type: 'summon-card', cardName: 'Gandalf' },
];

describe('developer commands', () => {
  test('a spectator is refused every developer command', () => {
    const { alice, bob, session } = seatedGame();
    const handsBefore = stateOf(session).players.map(p => JSON.stringify(p.hand));

    const watcher = new FakeSocket();
    session.addConnection(watcher as never);
    watcher.join('Rodrigo');

    for (const cmd of DEV_COMMANDS) {
      watcher.sent.length = 0;
      watcher.message(cmd);
      expect(watcher.sent, String(cmd.type)).toEqual([{ type: 'error', message: REFUSAL }]);
    }

    const state = stateOf(session);
    expect(state.players.map(p => JSON.stringify(p.hand))).toEqual(handsBefore);
    expect(state.cheated ?? false).toBe(false);
    expect(alice.sawCheat()).toBe(false);
    expect(bob.sawCheat()).toBe(false);
  });

  test('a socket that never joined is refused', () => {
    const { session } = seatedGame();
    const before = JSON.stringify(stateOf(session));

    const stranger = new FakeSocket();
    session.addConnection(stranger as never);
    for (const cmd of [{ type: 'swap-hand' }, { type: 'undo' }]) {
      stranger.sent.length = 0;
      stranger.message(cmd);
      expect(stranger.sent, cmd.type).toEqual([{ type: 'error', message: REFUSAL }]);
    }

    expect(JSON.stringify(stateOf(session))).toBe(before);
  });

  test('a seated player can still use the developer tools', () => {
    const { alice, bob, session } = seatedGame();

    alice.message({ type: 'cheat-roll', total: 7 });

    for (const socket of [alice, bob]) {
      expect(socket.sent).toContainEqual({ type: 'info', message: 'CHEAT: next roll will be 7.' });
    }
    expect(stateOf(session).cheated).toBe(true);
  });
});
