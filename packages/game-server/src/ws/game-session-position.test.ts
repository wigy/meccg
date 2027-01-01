/**
 * @module game-session-position.test
 *
 * A position prepared by a tester is restored like any saved game: both seats
 * join (whatever decks they bring) and play on from it.
 */

import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { describe, test, expect, vi } from 'vitest';
import { buildPosition, parsePosition } from '@meccg/shared';
import { GameSession } from './game-session.js';

const { TMP_HOME, SAVE_DIR } = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/meccg-session-position-test`;
  process.env.HOME = home;
  process.env.SAVE_DIR = `${home}/saves`;
  process.env.LOG_DIR = `${home}/logs`;
  delete process.env.JWT_SECRET;
  return { TMP_HOME: home, SAVE_DIR: `${home}/saves` };
});

fs.rmSync(TMP_HOME, { recursive: true, force: true });
for (const dir of ['logs', 'saves', '.meccg/logs/games']) fs.mkdirSync(path.join(TMP_HOME, dir), { recursive: true });

/** The part of a WebSocket that GameSession uses. */
class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  readonly sent: Record<string, unknown>[] = [];
  send(raw: string): void { this.sent.push(JSON.parse(raw) as Record<string, unknown>); }
  close(): void { this.readyState = 3; this.emit('close'); }
  join(name: string): void {
    this.emit('message', Buffer.from(JSON.stringify({ type: 'join', name, alignment: 0, draftPool: [], playDeck: [], siteDeck: [], sideboard: [] })));
  }
}

describe('a prepared position', () => {
  test('starts when both seats join without decks', () => {
    const r = parsePosition({
      phase: 'end-of-turn', turn: 7,
      you: { companies: [{ site: 'tw-413', characters: ['Aragorn II'] }], hand: ['Glamdring'] },
    });
    if ('problems' in r) throw new Error(r.problems.join('\n'));
    fs.writeFileSync(path.join(SAVE_DIR, 'ai-pseudo_vs_tester-autosave.json'), JSON.stringify(buildPosition(r.position, ['Tester', 'AI-Pseudo'])));

    const session = new GameSession({ dev: true, playerNames: ['Tester', 'AI-Pseudo'] });
    const [a, b] = [new FakeSocket(), new FakeSocket()];
    session.addConnection(a as never);
    session.addConnection(b as never);
    a.join('Tester');
    b.join('AI-Pseudo');

    expect([...a.sent, ...b.sent].filter(m => m.type === 'error')).toEqual([]);
    const view = a.sent.filter(m => m.type === 'state').at(-1)!.view as { turnNumber: number; phaseState: { phase: string }; self: { hand: unknown[] } };
    expect(view.turnNumber).toBe(7);
    expect(view.phaseState.phase).toBe('end-of-turn');
    expect(view.self.hand).toHaveLength(1);
    expect(b.sent.some(m => m.type === 'state')).toBe(true);
  });
});
