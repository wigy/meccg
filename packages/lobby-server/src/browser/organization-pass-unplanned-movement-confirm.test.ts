/**
 * @module organization-pass-unplanned-movement-confirm.test
 *
 * Regression test for improvement request d7099d8255852c34 (game
 * my2efmfj-6iyey7): "during organization phase it is way too easy to skip
 * selecting new destinations for your companies ... it is not possible to
 * revert to a previous phase". The log shows the player passing
 * Organization in turn 6 with one of two companies unplanned and in turn 8
 * with neither company planned. Staying put is legal, so the engine is
 * correct, but the "Next Phase" button now asks for confirmation whenever a
 * company still has a viable `plan-movement` action.
 *
 * Uses the DOM stub / dialog mock pattern from draft-stop-empty-confirm.test.ts.
 */

import './test-dom-bootstrap.js'; // must precede the render-instructions import (load-time window access)
import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest';
import { Phase } from '@meccg/shared';
import type { PlayerView, EvaluatedAction, CardInstanceId, CompanyId } from '@meccg/shared';

const { showConfirm } = vi.hoisted(() => ({ showConfirm: vi.fn() }));
vi.mock('./dialog.js', () => ({ showConfirm }));

// Vitest hoists the vi.mock call above to the top of the module (before this
// static import runs), so render-instructions picks up the mocked showConfirm.
import { renderPassButton } from './render-instructions.js';

let allCreated: StubEl[] = [];

class StubEl {
  tagName: string;
  textContent = '';
  onclick: (() => void) | null = null;
  parentElement: StubEl | null = null;
  children: StubEl[] = [];
  classList = {
    classes: new Set<string>(),
    add: (...cs: string[]) => { for (const c of cs) this.classList.classes.add(c); },
    remove: (...cs: string[]) => { for (const c of cs) this.classList.classes.delete(c); },
    toggle: (c: string, force?: boolean) => {
      const on = force ?? !this.classList.classes.has(c);
      if (on) this.classList.classes.add(c); else this.classList.classes.delete(c);
    },
    contains: (c: string) => this.classList.classes.has(c),
  };
  constructor(tagName: string) { this.tagName = tagName; allCreated.push(this); }
  set className(value: string) { this.classList.classes = new Set(value.split(/\s+/).filter(Boolean)); }
  get className(): string { return [...this.classList.classes].join(' '); }
  appendChild(child: StubEl): StubEl { child.parentElement = this; this.children.push(child); return child; }
  remove(): void {
    allCreated = allCreated.filter(e => e !== this);
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
  }
}

let passBtn: StubEl;
let waitingEl: StubEl;
let tierInPhasePass: StubEl;
let tierSpecial: StubEl;

beforeEach(() => {
  allCreated = [];
  passBtn = new StubEl('button');
  waitingEl = new StubEl('div');
  tierInPhasePass = new StubEl('div');
  tierSpecial = new StubEl('div');
  const byId: Record<string, StubEl | null> = {
    'pass-btn': passBtn,
    'waiting-indicator': waitingEl,
    'tier-in-phase-pass': tierInPhasePass,
    'tier-special': tierSpecial,
  };
  (globalThis as unknown as { document: unknown }).document = {
    createElement: (tag: string) => new StubEl(tag),
    getElementById: (id: string) => (id in byId ? byId[id] : null),
    querySelectorAll: (selector: string) => {
      const cls = selector.replace(/^\./, '');
      return allCreated.filter(e => e.classList.contains(cls));
    },
  };
  showConfirm.mockReset();
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
});

const passEval: EvaluatedAction = {
  action: { type: 'pass', player: 'p1' },
  viable: true,
} as EvaluatedAction;

const planEval = (companyId: string): EvaluatedAction => ({
  action: { type: 'plan-movement', player: 'p1', companyId: companyId as CompanyId, destinationSite: 'p1-75' as CardInstanceId },
  viable: true,
} as EvaluatedAction);

const orgView = (legalActions: EvaluatedAction[]): PlayerView => ({
  phaseState: { phase: Phase.Organization },
  selfIndex: 0,
  legalActions,
  self: {
    id: 'p1',
    companies: [
      { id: 'company-p1-0', characters: [] },
      { id: 'company-p1-1', characters: [] },
    ],
    characters: {},
  },
  activePlayer: 'p1',
} as unknown as PlayerView);

describe('renderPassButton — Organization pass with unplanned movement', () => {
  test('asks for confirmation when a company can still plan movement', async () => {
    const onAction = vi.fn();
    showConfirm.mockResolvedValue(true);
    renderPassButton(orgView([passEval, planEval('company-p1-0'), planEval('company-p1-1')]), onAction);

    expect(passBtn.textContent).toBe('Next Phase');
    passBtn.onclick?.();

    expect(showConfirm).toHaveBeenCalledTimes(1);
    expect(onAction).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(onAction).toHaveBeenCalledWith(passEval.action);
  });

  test('declining the confirmation keeps the player in Organization', async () => {
    const onAction = vi.fn();
    showConfirm.mockResolvedValue(false);
    renderPassButton(orgView([passEval, planEval('company-p1-0')]), onAction);
    passBtn.onclick?.();

    await Promise.resolve();
    expect(onAction).not.toHaveBeenCalled();
  });

  test('passes immediately when every company has planned (no plan-movement offered)', () => {
    const onAction = vi.fn();
    renderPassButton(orgView([passEval]), onAction);
    passBtn.onclick?.();

    expect(showConfirm).not.toHaveBeenCalled();
    expect(onAction).toHaveBeenCalledWith(passEval.action);
  });
});
