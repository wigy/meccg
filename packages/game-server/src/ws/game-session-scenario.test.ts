/**
 * @module game-session-scenario.test
 *
 * A scenario game through the real session: the human starts in the described
 * position, the passive opponent answers the human's passes on its own, and
 * the game is neither autosaved nor recorded.
 */

import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import { describe, test, expect, vi } from 'vitest';
import { Alignment, getScenario } from '@meccg/shared';
import type { PlayerView } from '@meccg/shared';
import { GameSession } from './game-session.js';

const { TMP_HOME } = vi.hoisted(() => {
  const home = `${process.env.TMPDIR ?? '/tmp'}/meccg-scenario-session-test`;
  process.env.HOME = home;
  process.env.SAVE_DIR = `${home}/saves`;
  process.env.LOG_DIR = `${home}/logs`;
  delete process.env.JWT_SECRET;
  return { TMP_HOME: home };
});

fs.rmSync(TMP_HOME, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP_HOME, 'logs'), { recursive: true });
fs.mkdirSync(path.join(TMP_HOME, '.meccg', 'logs', 'games'), { recursive: true });

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  view: PlayerView | null = null;
  errors: string[] = [];
  messages: Array<{ type: string; [key: string]: unknown }> = [];

  send(data: string): void {
    const msg = JSON.parse(data) as { type: string; view?: PlayerView; message?: string };
    this.messages.push(msg);
    if (msg.type === 'state' && msg.view) this.view = msg.view;
    if (msg.type === 'error' && msg.message) this.errors.push(msg.message);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }

  post(msg: unknown): void {
    this.emit('message', Buffer.from(JSON.stringify(msg)));
  }

  join(name: string): void {
    // The deck is ignored by a scenario session.
    this.post({ type: 'join', name, alignment: Alignment.Wizard, draftPool: [], playDeck: [], siteDeck: [], sideboard: [] });
  }
}

describe('scenario game session', () => {
  const def = getScenario('first-company-move')!;

  test('starts in the scenario position with the human to act', () => {
    const session = new GameSession({ playerNames: ['Wigy', 'Opponent'], scenario: def, onIdle: vi.fn() });
    const ws = new FakeSocket();
    session.addConnection(ws as never);
    ws.join('Wigy');

    expect(ws.view).not.toBeNull();
    const hand = ws.view!.self.hand;
    expect(hand).toHaveLength(def.setup.hand.length);
    expect(ws.view!.legalActions.some(a => a.viable && a.action.type === 'plan-movement')).toBe(true);
  });

  test('the opponent passes on its own and the game advances to the human\'s next decision', () => {
    const session = new GameSession({ playerNames: ['Wigy', 'Opponent'], scenario: def, onIdle: vi.fn() });
    const ws = new FakeSocket();
    session.addConnection(ws as never);
    ws.join('Wigy');

    const post = (type: string): void => {
      const a = ws.view!.legalActions.find(x => x.viable && x.action.type === type);
      if (!a) throw new Error(`no ${type}; have ${ws.view!.legalActions.filter(x => x.viable).map(x => x.action.type).join()} errors ${ws.errors.join()}`);
      ws.post({ type: 'action', action: a.action });
    };
    post('plan-movement');
    post('pass'); // end organization
    post('pass'); // end long-event
    post('select-company');
    post('declare-path');
    // The opponent's hazard draw and passes happened without any message from it.
    expect(ws.errors).toEqual([]);
    expect(ws.view!.legalActions.some(a => a.viable && a.action.type === 'draw-cards')).toBe(true);
  });

  test('is not autosaved when the player disconnects', () => {
    const session = new GameSession({ playerNames: ['Wigy', 'Opponent'], scenario: def, onIdle: vi.fn() });
    const ws = new FakeSocket();
    session.addConnection(ws as never);
    ws.join('Wigy');
    ws.close();
    session.gracefulShutdown();

    const saves = fs.existsSync(path.join(TMP_HOME, 'saves')) ? fs.readdirSync(path.join(TMP_HOME, 'saves')) : [];
    expect(saves).toEqual([]);
  });

  describe('puzzle', () => {
    const puzzle = getScenario('reach-the-pass')!;
    const start = (): { session: GameSession; ws: FakeSocket; post: (type: string) => void } => {
      const session = new GameSession({ playerNames: ['Wigy', 'Opponent'], scenario: puzzle, onIdle: vi.fn() });
      const ws = new FakeSocket();
      session.addConnection(ws as never);
      ws.join('Wigy');
      const post = (type: string): void => {
        const a = ws.view!.legalActions.find(x => x.viable && x.action.type === type);
        if (!a) throw new Error(`no ${type}; have ${ws.view!.legalActions.filter(x => x.viable).map(x => x.action.type).join()}`);
        ws.post({ type: 'action', action: a.action });
      };
      return { session, ws, post };
    };
    const results = (ws: FakeSocket): Array<{ type: string; [key: string]: unknown }> => ws.messages.filter(m => m.type === 'puzzle-result');

    test('reports the action count while it runs and one solved result when the goal is met', () => {
      const { ws, post } = start();
      expect(ws.messages.find(m => m.type === 'puzzle-progress')).toMatchObject({ scenarioId: 'reach-the-pass', actions: 0, maxActions: puzzle.puzzle!.maxPlayerActions });
      const plan = ws.view!.legalActions.find(x => x.viable && x.action.type === 'plan-movement' && (x.action as { destinationSite: string }).destinationSite === 'p1-24')!;
      ws.post({ type: 'action', action: plan.action });
      post('pass'); post('pass'); post('select-company'); post('declare-path'); post('draw-cards');
      expect(results(ws)).toHaveLength(0);
      post('pass');
      expect(ws.errors).toEqual([]);
      expect(results(ws)).toEqual([{ type: 'puzzle-result', scenarioId: 'reach-the-pass', outcome: 'solved', actions: 7 }]);
    });

    test('refuses every later human action once the puzzle is over', () => {
      const { ws, post } = start();
      const plan = ws.view!.legalActions.find(x => x.viable && x.action.type === 'plan-movement' && (x.action as { destinationSite: string }).destinationSite === 'p1-24')!;
      ws.post({ type: 'action', action: plan.action });
      post('pass'); post('pass'); post('select-company'); post('declare-path'); post('draw-cards'); post('pass');
      expect(results(ws)).toHaveLength(1);
      const before = ws.errors.length;
      const legal = ws.view!.legalActions.find(x => x.viable)!;
      ws.post({ type: 'action', action: legal.action });
      expect(ws.errors.length).toBe(before + 1);
      expect(ws.errors.at(-1)).toMatch(/puzzle is over/);
      expect(results(ws)).toHaveLength(1);
    });

    test('fails the puzzle when the budget is exceeded', () => {
      const { ws, post } = start();
      const budget = puzzle.puzzle!.maxPlayerActions!;
      for (let i = 0; i <= budget && results(ws).length === 0; i++) {
        post(i % 2 === 0 ? 'plan-movement' : 'cancel-movement');
      }
      expect(results(ws)).toMatchObject([{ outcome: 'failed', actions: budget + 1, reason: `more than ${budget} actions used` }]);
    });
  });
});
