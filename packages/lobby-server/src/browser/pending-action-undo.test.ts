/**
 * @module pending-action-undo.test
 *
 * Tests for the client-side undo window (`pending-action.ts`) and its hook in
 * `sendAction` (`game-connection.ts`). A chosen move is held for
 * `UNDO_WINDOW_MS` before it is sent; Undo drops it so the server never sees
 * it; each decision point allows one undo.
 */

import './test-dom-bootstrap.js'; // must precede browser-module imports (load-time window access)
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';

/** Minimal element: just what the undo toast and the render pipeline touch. */
class FakeEl {
  id = '';
  className = '';
  textContent = '';
  title = '';
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  private listeners: Record<string, ((e: unknown) => void)[]> = {};
  private classes = new Set<string>();
  classList = {
    add: (c: string) => { this.classes.add(c); },
    remove: (c: string) => { this.classes.delete(c); },
    contains: (c: string) => this.classes.has(c),
    toggle: (c: string, on?: boolean) => {
      const want = on ?? !this.classes.has(c);
      if (want) this.classes.add(c); else this.classes.delete(c);
      return want;
    },
  };
  appendChild(child: FakeEl): FakeEl { child.parent = this; this.children.push(child); return child; }
  remove(): void {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter(c => c !== this);
    this.parent = null;
  }
  get isConnected(): boolean {
    let el: FakeEl | null = this.parent;
    if (this === fakeBody) return true;
    while (el && el !== fakeBody) el = el.parent;
    return el === fakeBody;
  }
  addEventListener(type: string, fn: (e: unknown) => void): void { (this.listeners[type] ??= []).push(fn); }
  click(): void { for (const fn of this.listeners.click ?? []) fn({ stopPropagation() { /* no-op */ } }); }
  find(pred: (el: FakeEl) => boolean): FakeEl | null {
    if (pred(this)) return this;
    for (const c of this.children) { const hit = c.find(pred); if (hit) return hit; }
    return null;
  }
}

const fakeBody = new FakeEl();
const store = new Map<string, string>();
Object.assign(globalThis, {
  document: {
    body: fakeBody,
    createElement: () => new FakeEl(),
    getElementById: (id: string) => fakeBody.find(el => el.id === id),
    addEventListener() { /* no-op */ },
  },
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  },
});

/** A button inside the undo toast, by class name. */
function toastButton(cls: string): FakeEl {
  return fakeBody.find(el => el.className === cls)!;
}

vi.mock('./session.js', () => ({
  clearGameSession: vi.fn(), clearPlayerName: vi.fn(), saveGameSession: vi.fn(),
}));
vi.mock('./pseudo-ai.js', () => ({ connectPseudoAi: vi.fn() }));
vi.mock('./render.js', () => ({
  renderState: vi.fn(), renderDraft: vi.fn(), renderMHInfo: vi.fn(), renderSiteInfo: vi.fn(),
  renderFreeCouncilInfo: vi.fn(), renderGameOverView: vi.fn(), renderActions: vi.fn(),
  renderLog: vi.fn(), renderHand: vi.fn(), renderOpponentHand: vi.fn(), renderPlayerNames: vi.fn(),
  renderPhaseMeter: vi.fn(), renderDrafted: vi.fn(), renderPassButton: vi.fn(), renderDeckPiles: vi.fn(),
  resetDeckPiles: vi.fn(), showNotification: vi.fn(), prepareSiteSelection: vi.fn(),
  prepareFetchFromPile: vi.fn(), prepareEmptyFetchNotice: vi.fn(() => false),
  prepareRevealRemoveFromDiscard: vi.fn(), prepareArrangeDeckTop: vi.fn(),
  prepareChooseRevealedCard: vi.fn(), prepareRearrangeDefenderDeck: vi.fn(),
  clearSelectionState: vi.fn(), setTargetingInstruction: vi.fn(), getTargetingInstruction: vi.fn(),
  renderChainPanel: vi.fn(), clearGameMessageLog: vi.fn(),
}));
vi.mock('./company-view.js', () => ({ renderCompanyViews: vi.fn(), resetCompanyViews: vi.fn() }));
vi.mock('./tutorial-panel.js', () => ({
  clearTutorialPanel: vi.fn(), renderTutorialPanel: vi.fn(), setExitTutorial: vi.fn(),
}));
vi.mock('./early-council.js', () => ({ renderEarlyCouncil: vi.fn() }));
vi.mock('./withdraw-support.js', () => ({ renderWithdrawSupport: vi.fn() }));
vi.mock('./dice.js', () => ({ rollDice: vi.fn(), clearDice: vi.fn(), waitForDice: vi.fn(async () => {}) }));
vi.mock('./flip-animate.js', () => ({ snapshotPositions: vi.fn(), animateFromSnapshot: vi.fn() }));
vi.mock('./spectators.js', () => ({ setSpectators: vi.fn() }));
vi.mock('./ask-ai.js', () => ({
  handleAiExplanation: vi.fn(), setAskAiSender: vi.fn(), setObserver: vi.fn(),
}));
vi.mock('./effect-log-buffer.js', () => ({
  queueEffectLog: vi.fn(), flushEffectLog: vi.fn(), clearEffectLog: vi.fn(),
}));
vi.mock('./dice-roll-log.js', () => ({ diceRollLogLine: vi.fn(), diceRollNotification: vi.fn(), diceRollCaption: vi.fn() }));
vi.mock('./render-toolbar-status.js', () => ({ buildToolbarStatusText: vi.fn(() => '') }));
vi.mock('@meccg/shared', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@meccg/shared')>();
  return {
    ...actual,
    buildInstanceLookup: vi.fn(() => () => undefined),
    buildCompanyNames: vi.fn(() => ({})),
    buildAgentNames: vi.fn(() => ({})),
    describeAction: vi.fn((a: { type: string }) => a.type),
  };
});

import type { EvaluatedAction, GameAction, PlayerId, StateMessage } from '@meccg/shared';
import { appState, AUTO_PASS_KEY } from './app-state.js';
import { renderStateMessage, sendAction } from './game-connection.js';
import { renderActions, showNotification } from './render.js';
import {
  UNDO_WINDOW_KEY, UNDO_WINDOW_MS, UNDO_TOAST_ID, cancelPending, dropPending, flushPending,
  hasPending, queueAction, reconcilePending, resetUndoAllowance,
} from './pending-action.js';

const PLAYER = 'p1' as PlayerId;
const PASS: GameAction = { type: 'pass', player: PLAYER };
const DRAW: GameAction = { type: 'draw-cards', player: PLAYER, count: 1 } as unknown as GameAction;

class StubWebSocket {
  static OPEN = 1;
  readyState = StubWebSocket.OPEN;
  send = vi.fn();
  close = vi.fn();
}

/** The stub socket's `send` mock. */
function sent(): ReturnType<typeof vi.fn> {
  return (appState.ws as unknown as StubWebSocket).send;
}

/** Types of actions put on the wire so far. */
function sentTypes(): string[] {
  return sent().mock.calls.map(c => (JSON.parse(c[0] as string) as { action: GameAction }).action.type);
}

/** A minimal state message offering the given actions. */
function stateMsg(actions: readonly GameAction[], seq = 1): StateMessage {
  const legalActions: EvaluatedAction[] = actions.map(action => ({ action, viable: true }) as EvaluatedAction);
  return {
    type: 'state',
    view: {
      stateSeq: seq,
      turnNumber: 1,
      phaseState: { phase: 'organization' },
      self: { id: PLAYER, name: 'Alice', companies: [], characters: {}, agents: [] },
      opponent: { id: 'p2', name: 'Bob', companies: [], characters: {}, agents: [] },
      legalActions,
      activePlayer: PLAYER,
    },
  } as unknown as StateMessage;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 0; });
  localStorage.removeItem(UNDO_WINDOW_KEY);
  localStorage.removeItem(AUTO_PASS_KEY);
  dropPending();
  resetUndoAllowance();
  appState.ws = new StubWebSocket() as unknown as typeof appState.ws;
  appState.autoPassInputLockUntil = 0;
  appState.replaying = false;
  appState.spectating = false;
  appState.autoReconnect = false;
});

afterEach(() => {
  dropPending();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Render a state so the game has a decision to undo back to. */
async function arriveState(actions: readonly GameAction[], seq = 1): Promise<void> {
  await renderStateMessage(stateMsg(actions, seq));
}

describe('pending-action module', () => {
  test('holds the action for the window, then sends it once', () => {
    const send = vi.fn();
    expect(queueAction(PASS, send)).toBe('queued');
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith(PASS);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('shows a toast while pending and removes it afterwards', () => {
    queueAction(PASS, vi.fn(), { description: 'Pass' });
    const toast = document.getElementById(UNDO_TOAST_ID) as unknown as FakeEl | null;
    expect(toast?.children[0].textContent).toBe('Pass');
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(document.getElementById(UNDO_TOAST_ID)).toBeNull();
  });

  test('the toast shows card names without their id markers', () => {
    queueAction(PASS, vi.fn(), { description: 'Draft \x02tw-168\x02Glorfindel II\x02' });
    const toast = document.getElementById(UNDO_TOAST_ID) as unknown as FakeEl | null;
    expect(toast?.children[0].textContent).toBe('Draft Glorfindel II');
  });

  test('undo drops the action and calls onCancel; one undo per decision', () => {
    const send = vi.fn();
    const onCancel = vi.fn();
    queueAction(PASS, send, { onCancel });
    expect(cancelPending()).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(send).not.toHaveBeenCalled();

    // Second pick of the same decision goes out immediately.
    expect(queueAction(DRAW, send)).toBe('sent');
    expect(send).toHaveBeenCalledWith(DRAW);
  });

  test('a new decision restores the undo allowance', () => {
    const send = vi.fn();
    queueAction(PASS, send);
    cancelPending();
    resetUndoAllowance();
    expect(queueAction(PASS, send)).toBe('queued');
    expect(send).not.toHaveBeenCalled();
  });

  test('Undo button in the toast cancels the action', () => {
    const send = vi.fn();
    queueAction(PASS, send);
    toastButton('undo-toast-undo').click();
    expect(hasPending()).toBe(false);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(send).not.toHaveBeenCalled();
  });

  test('Send now sends immediately', () => {
    const send = vi.fn();
    queueAction(PASS, send);
    toastButton('undo-toast-send').click();
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('concede and finished bypass the window', () => {
    const send = vi.fn();
    expect(queueAction({ type: 'concede', player: PLAYER } as GameAction, send)).toBe('sent');
    expect(queueAction({ type: 'finished', player: PLAYER } as GameAction, send)).toBe('sent');
    expect(send).toHaveBeenCalledTimes(2);
  });

  test('setting off means immediate send', () => {
    localStorage.setItem(UNDO_WINDOW_KEY, 'false');
    const send = vi.fn();
    expect(queueAction(PASS, send)).toBe('sent');
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('flushPending with nothing pending is a no-op', () => {
    expect(() => flushPending()).not.toThrow();
  });

  test('a pending action that is no longer legal is dropped', () => {
    const send = vi.fn();
    queueAction(PASS, send);
    expect(reconcilePending([{ action: DRAW, viable: true } as EvaluatedAction])).toBe(true);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(send).not.toHaveBeenCalled();
  });

  test('a pending action that is still legal stays pending', () => {
    const send = vi.fn();
    queueAction(PASS, send);
    expect(reconcilePending([{ action: PASS, viable: true } as EvaluatedAction])).toBe(false);
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('sendAction with the undo window', () => {
  test('does not reach the socket before the window ends', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    expect(sent()).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(sentTypes()).toEqual(['pass']);
  });

  test('undo means the socket never sees the action and the decision is re-rendered', async () => {
    await arriveState([PASS, DRAW]);
    const rendersBefore = vi.mocked(renderActions).mock.calls.length;
    sendAction(PASS);
    cancelPending();
    expect(vi.mocked(renderActions).mock.calls.length).toBe(rendersBefore + 1);
    const lastCall = vi.mocked(renderActions).mock.calls.at(-1)!;
    expect((lastCall[0] as EvaluatedAction[]).map(ea => ea.action.type)).toEqual(['pass', 'draw-cards']);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(sent()).not.toHaveBeenCalled();
  });

  test('after one undo the next pick in the same decision is sent immediately', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    cancelPending();
    sendAction(DRAW);
    expect(sentTypes()).toEqual(['draw-cards']);
  });

  test('a new server state resets the one-undo allowance', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    cancelPending();
    await arriveState([PASS, DRAW], 2);
    sendAction(DRAW);
    expect(sent()).not.toHaveBeenCalled();
    expect(hasPending()).toBe(true);
  });

  test('input is locked while an action is pending (no double-send)', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    sendAction(DRAW);
    sendAction(DRAW);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(sentTypes()).toEqual(['pass']);
  });

  test('a pending action that becomes illegal after a state update is cancelled', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    await arriveState([DRAW], 2);
    expect(hasPending()).toBe(false);
    expect(showNotification).toHaveBeenCalledWith('Move no longer available', true);
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(sent()).not.toHaveBeenCalled();
  });

  test('setting off sends immediately', async () => {
    localStorage.setItem(UNDO_WINDOW_KEY, 'false');
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    expect(sentTypes()).toEqual(['pass']);
  });

  test('concede is sent immediately', async () => {
    const concede = { type: 'concede', player: PLAYER } as GameAction;
    await arriveState([PASS, concede]);
    sendAction(concede);
    expect(sentTypes()).toEqual(['concede']);
  });

  test('replays never hold actions', async () => {
    await arriveState([PASS]);
    appState.replaying = true;
    sendAction(PASS);
    expect(sentTypes()).toEqual(['pass']);
    appState.replaying = false;
  });

  test('dropPending discards the action without sending it (socket close / leaving)', async () => {
    await arriveState([PASS, DRAW]);
    sendAction(PASS);
    dropPending();
    vi.advanceTimersByTime(UNDO_WINDOW_MS * 2);
    expect(sent()).not.toHaveBeenCalled();
  });

  test('auto-pass bypasses the window', async () => {
    localStorage.setItem(AUTO_PASS_KEY, 'true');
    await arriveState([PASS]);
    vi.advanceTimersByTime(1500);
    expect(sentTypes()).toEqual(['pass']);
    expect(hasPending()).toBe(false);
  });
});
