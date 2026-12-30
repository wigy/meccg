/**
 * @module render-instructions.test
 *
 * Regression test for bug report 8093610d9e502973 (game ms6enliw-o6qeah, seq
 * 669): "No UI for rolling." *Muster Disperses* (tw-67) enqueues a generic
 * `dice-check` pending resolution, whose only legal action is
 * `resolve-dice-check`. {@link renderPassButton}'s whitelist of pass-like
 * action types omitted `resolve-dice-check`, so neither the roll button nor
 * the "Waiting…" indicator appeared — the player had no way to trigger the
 * roll. `resolve-dice-check` is now whitelisted with a "Roll" label, matching
 * the other generic roll actions (`roll-initiative`, `corruption-check`, …).
 *
 * Uses the hand-rolled DOM stub pattern of `company-attachments-render.test.ts`
 * (the package runs vitest in the default node environment, with no jsdom).
 */

import './test-dom-bootstrap.js'; // must precede the render-instructions import (load-time window access)
import { describe, test, expect, beforeEach, afterEach } from 'vitest';
import { Phase } from '@meccg/shared';
import type { PlayerView, EvaluatedAction, CardInstanceId, CardDefinitionId } from '@meccg/shared';
import { renderPassButton } from './render-instructions.js';
import { appState } from './app-state.js';

let allCreated: StubEl[] = [];

class StubEl {
  tagName: string;
  textContent = '';
  onclick: (() => void) | null = null;
  onkeydown: ((ev: { key: string }) => void) | null = null;
  value = '';
  id = '';
  placeholder = '';
  attributes: Record<string, string> = {};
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
  setAttribute(name: string, value: string): void { this.attributes[name] = value; }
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
});

afterEach(() => {
  delete (globalThis as unknown as { document?: unknown }).document;
  appState.lastInstanceLookup = () => undefined;
});

const resolveDiceCheck: EvaluatedAction = {
  action: {
    type: 'resolve-dice-check',
    player: 'p1',
    explanation: 'Muster: Iron Hill Dwarves: roll +4 must be >= 11 (need roll >= 7)',
  },
  viable: true,
} as EvaluatedAction;

const viewWith = (legalActions: EvaluatedAction[], self: Record<string, unknown> = {}): PlayerView =>
  ({
    phaseState: { phase: Phase.MovementHazard, step: null },
    legalActions,
    self: { id: 'p1', ...self },
    activePlayer: 'p1',
  } as unknown as PlayerView);

describe('renderPassButton', () => {
  test('shows a Roll button for a pending resolve-dice-check resolution', () => {
    renderPassButton(viewWith([resolveDiceCheck]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the resolve-dice-check action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([resolveDiceCheck]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(resolveDiceCheck.action);
  });
});

/**
 * Regression test for bug report 9bf99530666bb317 (game ms6gbt8d-5na91m, seq
 * 1300): "I must choose a character. Once selected, show Roll button." CoE
 * rule 10.3.i lets the player check their Free Council characters "in the
 * order of that player's choosing." {@link renderPassButton}'s pass-like
 * whitelist matched `corruption-check` unconditionally, so with several
 * unchecked characters it grabbed the first one returned by
 * `legalActions.find` and rendered it as a generic "Roll" button — silently
 * picking a character for the player instead of letting them click one
 * (see company-block.ts's per-character `corruptionCheckActions` map).
 * `corruption-check` is now only treated as a generic roll action when it is
 * the sole viable option.
 */
const corruptionCheckFor = (characterId: string): EvaluatedAction => ({
  action: {
    type: 'corruption-check',
    player: 'p1',
    characterId,
    corruptionPoints: 0,
    corruptionModifier: 0,
    possessions: [],
    need: 1,
    explanation: 'Need roll > 0 (CP 0)',
  },
  viable: true,
} as unknown as EvaluatedAction);

/**
 * Regression test for bug report 0fe157e9aff02fc3 (game ms7pnib4-ofnoo4):
 * "Flatter a Foe was very unintuitive -> no Roll-Button visible, rolling had
 * to be done by pressing Enter." *Flatter a Foe* (td-116) enqueues a
 * `flattery-attempt` pending resolution, whose only legal action is
 * `flattery-attempt`. {@link renderPassButton}'s whitelist of pass-like
 * action types omitted `flattery-attempt`, so neither the roll button nor the
 * "Waiting…" indicator appeared — the same class of bug as the
 * `resolve-dice-check` case above. `flattery-attempt` is now whitelisted with
 * a "Roll" label.
 */
const flatteryAttempt: EvaluatedAction = {
  action: {
    type: 'flattery-attempt',
    player: 'p1',
    characterInstanceId: 'p1-2',
    need: 8,
    explanation: 'Radagast flattery vs orc: threshold 12, unused DI 3, +2 diplomat, → need roll >= 8',
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — flattery-attempt (Flatter a Foe)', () => {
  test('shows a Roll button for a pending flattery-attempt resolution', () => {
    renderPassButton(viewWith([flatteryAttempt]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the flattery-attempt action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([flatteryAttempt]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(flatteryAttempt.action);
  });
});

/**
 * Regression test for bug report 168edbd3d46e42b1 (game msagrd6b-wruu03, seq
 * 582): "Stays stuck in resolving. Doesn't resolve. Can't make roll." *Seized
 * by Terror* (dm-88) enqueues a `seized-by-terror-roll` pending resolution,
 * whose only legal action is `seized-by-terror-roll`. {@link renderPassButton}'s
 * whitelist of pass-like action types omitted `seized-by-terror-roll` — the
 * same class of bug as the `resolve-dice-check` and `flattery-attempt` cases
 * above. `seized-by-terror-roll` is now whitelisted with a "Roll" label.
 */
const seizedByTerrorRoll: EvaluatedAction = {
  action: {
    type: 'seized-by-terror-roll',
    player: 'p1',
    targetCharacterId: 'p1-105',
    need: 10,
    explanation: 'Bofur resists Seized by Terror: need roll >= 10 (threshold 12, mind 2)',
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — seized-by-terror-roll (Seized by Terror)', () => {
  test('shows a Roll button for a pending seized-by-terror-roll resolution', () => {
    renderPassButton(viewWith([seizedByTerrorRoll]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the seized-by-terror-roll action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([seizedByTerrorRoll]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(seizedByTerrorRoll.action);
  });
});

/**
 * Regression test for bug report bc01c91f52d48674 (game msaaty2h-tgt6iw, seq
 * 477): "AI hangst on Gandalf Ring test." Gandalf's (tw-156) granted
 * `test-gold-ring` action enqueues a `gold-ring-test` pending resolution
 * (CoE rule 6.2), whose only legal action is `gold-ring-test-roll`.
 * {@link renderPassButton}'s whitelist of pass-like action types omitted
 * `gold-ring-test-roll`, so neither the roll button nor the "Waiting…"
 * indicator appeared — the same class of bug as `resolve-dice-check` and
 * `flattery-attempt` above. `gold-ring-test-roll` is now whitelisted with a
 * "Roll" label.
 */
const goldRingTestRoll: EvaluatedAction = {
  action: {
    type: 'gold-ring-test-roll',
    player: 'p1',
    goldRingInstanceId: 'p1-5',
    rollModifier: 0,
    explanation: 'Gold-ring auto-test for Beautiful Gold Ring: 2d6 +0',
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — gold-ring-test-roll (Gandalf test-gold-ring)', () => {
  test('shows a Roll button for a pending gold-ring-test-roll resolution', () => {
    renderPassButton(viewWith([goldRingTestRoll]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the gold-ring-test-roll action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([goldRingTestRoll]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(goldRingTestRoll.action);
  });
});

/**
 * Regression test for bug report 09efd3bfe29ad46f (game mtwp7oj7-93ghdt, seq
 * 1098): "Expected the card to resolve. Playing the card froze my Mac" after
 * playing Stay Her Appetite (le-140) against an opponent's ally. The card
 * enqueues a `stay-her-appetite-roll` pending resolution whose only legal
 * action is `stay-her-appetite-roll`. {@link renderPassButton}'s whitelist of
 * pass-like action types omitted `stay-her-appetite-roll`, so neither the
 * roll button nor the "Waiting…" indicator appeared — the same class of bug
 * as `seized-by-terror-roll` and `gold-ring-test-roll` above.
 * `stay-her-appetite-roll` is now whitelisted with a "Roll" label.
 */
const stayHerAppetiteRoll: EvaluatedAction = {
  action: {
    type: 'stay-her-appetite-roll',
    player: 'p1',
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — stay-her-appetite-roll (Stay Her Appetite)', () => {
  test('shows a Roll button for a pending stay-her-appetite-roll resolution', () => {
    renderPassButton(viewWith([stayHerAppetiteRoll]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the stay-her-appetite-roll action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([stayHerAppetiteRoll]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(stayHerAppetiteRoll.action);
  });
});

/**
 * Regression test for bug report 2435e295766eb629 (game mu77cexd-dexv27, seq
 * 794): "I can now play it, but the AI engine doesnt move forwards anymore."
 * Burglary (td-103), now playable directly from hand, enqueues a
 * `burglary-attempt` pending resolution, whose only legal action is
 * `burglary-attempt`. {@link renderPassButton}'s whitelist of pass-like
 * action types omitted `burglary-attempt` — the same class of bug as
 * `resolve-dice-check`, `flattery-attempt`, `seized-by-terror-roll` and
 * `gold-ring-test-roll` above. `burglary-attempt` is now whitelisted with a
 * "Roll" label.
 */
const burglaryAttempt: EvaluatedAction = {
  action: {
    type: 'burglary-attempt',
    player: 'p1',
    characterInstanceId: 'p1-130',
    need: 11,
    explanation: 'Thráin II burglary: threshold 10, bonus +0 → need roll >= 11',
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — burglary-attempt (Burglary)', () => {
  test('shows a Roll button for a pending burglary-attempt resolution', () => {
    renderPassButton(viewWith([burglaryAttempt]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the burglary-attempt action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([burglaryAttempt]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(burglaryAttempt.action);
  });
});

/**
 * Regression test for bug report 4a124a06991d909f (game ms9n2c5y-pfdcdr, seq
 * 532): "Game state is frozen — there is no further action available" right
 * after playing Wizard's Test (tw-365) via Saruman to test Bilbo's Precious
 * Gold Ring. Wizard's Test makes two rolls and offers the player a choice
 * between the totals (`choose-gold-ring-test-roll`, one action per distinct
 * rolled total). That action type was entirely absent from
 * {@link renderPassButton}'s pass-like whitelist, so once both rolls were in,
 * `passEval` found nothing, the roll button hid, and (since viable actions
 * did exist) the "Waiting…" indicator was suppressed too — no control on
 * screen let the player make the choice. Unlike the single-roll cases above,
 * `choose-gold-ring-test-roll` has no safe "default" pick (picking one would
 * silently choose the ring's fate for the player), so it renders one button
 * per option instead of joining the generic whitelist.
 */
const chooseGoldRingTestRoll = (rollTotal: number, explanation: string): EvaluatedAction => ({
  action: {
    type: 'choose-gold-ring-test-roll',
    player: 'p1',
    goldRingInstanceId: 'p1-5',
    rollTotal,
    explanation,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — choose-gold-ring-test-roll (Wizard\'s Test)', () => {
  test('renders one button per rolled total instead of hiding the panel', () => {
    renderPassButton(
      viewWith([
        chooseGoldRingTestRoll(9, 'Precious Gold Ring tests as lesser-ring, dwarven-ring on a 9'),
        chooseGoldRingTestRoll(12, 'Precious Gold Ring tests as lesser-ring, dwarven-ring, the-one-ring on a 12'),
      ]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Use 9', 'Use 12']);
  });

  test('clicking a choice button sends that total\'s action', () => {
    let sent: unknown = null;
    const nine = chooseGoldRingTestRoll(9, 'Precious Gold Ring tests as lesser-ring, dwarven-ring on a 9');
    const twelve = chooseGoldRingTestRoll(12, 'Precious Gold Ring tests as lesser-ring, dwarven-ring, the-one-ring on a 12');
    renderPassButton(viewWith([nine, twelve]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(twelve.action);
  });
});

/**
 * Regression test for bug report 20c3ed62a7350c6a (game msaihfe9-oo2tc3, seq
 * 1344): "Program freeze again. Should ask for play or discard and then show
 * creatures to fight." Playing The Great Hunt (wh-91) enqueues a
 * `great-hunt-source` pending resolution offering two viable
 * `choose-great-hunt-source` actions (reveal from the opponent's play deck or
 * discard pile). Neither action type was in {@link renderPassButton}'s
 * pass-like whitelist, so once the choice was pending, the roll/pass button
 * hid and (since viable actions did exist) the "Waiting…" indicator was
 * suppressed too — no control on screen let the player pick a pile, the same
 * class of bug as `choose-gold-ring-test-roll` above. There is no safe
 * default pile to pick silently, so it renders one button per offered pile
 * instead of joining the generic whitelist.
 */
const chooseGreatHuntSource = (source: 'deck' | 'discard'): EvaluatedAction => ({
  action: {
    type: 'choose-great-hunt-source',
    player: 'p1',
    source,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — choose-great-hunt-source (The Great Hunt)', () => {
  test('renders one button per offered pile instead of hiding the panel', () => {
    renderPassButton(
      viewWith([chooseGreatHuntSource('deck'), chooseGreatHuntSource('discard')]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Reveal Play Deck', 'Reveal Discard Pile']);
  });

  test('clicking a choice button sends that pile\'s action', () => {
    let sent: unknown = null;
    const deck = chooseGreatHuntSource('deck');
    const discard = chooseGreatHuntSource('discard');
    renderPassButton(viewWith([deck, discard]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(discard.action);
  });
});

/**
 * Regression test for bug report 648f4980dacb0e76 (game mt2ppg50-l6cytw, seq
 * 428): "Im stuck after named a creature." Playing The Hunt (dm-143) enqueues
 * a `hunt-target-choice` pending resolution offering one viable
 * `choose-hunt-target` action per hazard creature found in the opponent's
 * play deck/discard pile. `choose-hunt-target` was not in
 * {@link renderPassButton}'s pass-like whitelist and had no dedicated
 * branch, so once the choice was pending, the pass button hid and (since
 * viable actions did exist) the "Waiting…" indicator was suppressed too — no
 * control on screen let the player name a creature, the same class of bug as
 * `choose-great-hunt-source` above. There is no safe default creature to name
 * silently, so it renders one button per candidate instead of joining the
 * generic whitelist.
 */
const chooseHuntTarget = (creatureInstanceId: CardInstanceId, definitionId: CardDefinitionId): EvaluatedAction => ({
  action: {
    type: 'choose-hunt-target',
    player: 'p1',
    creatureInstanceId,
    definitionId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — choose-hunt-target (The Hunt)', () => {
  // le-77 (Hobgoblins) and tw-078 (Orc-watch) are real hazard-creature card
  // ids — the button label is resolved from `cardPool` by the definitionId
  // the action itself carries, no instance lookup needed.
  const hobgoblins = chooseHuntTarget('p2-35' as CardInstanceId, 'le-77' as CardDefinitionId);
  const orcWatch = chooseHuntTarget('p2-46' as CardInstanceId, 'tw-078' as CardDefinitionId);

  test('renders one button per named candidate instead of hiding the panel', () => {
    renderPassButton(viewWith([hobgoblins, orcWatch]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Name Hobgoblins', 'Name Orc-watch']);
  });

  test('clicking a choice button sends that creature\'s action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([hobgoblins, orcWatch]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(orcWatch.action);
  });
});

/**
 * Regression test for bug report 83d850ee4f0f258d (game mtrpvojh-cfw2na, seq
 * 98): "revealed a dragon (Bairanax) I should be able to play, but clicking
 * on it (or any other card) does nothing. The game appears locked." Playing
 * Long Dark Reach (dm-70) enqueues a `reveal-deck-choose-attacker` pending
 * resolution offering one viable `choose-long-dark-reach-attacker` action per
 * eligible creature revealed from the card-player's own play deck.
 * `choose-long-dark-reach-attacker` was not in {@link renderPassButton}'s
 * pass-like whitelist and had no dedicated branch — same class of bug as
 * `choose-hunt-target` above (its mechanical twin: mandatory, no safe
 * default, `definitionId`-carrying action) — so the pass button hid and, since
 * a viable action did exist, the "Waiting…" indicator was suppressed too: no
 * control on screen let the player name the attacker.
 */
const chooseLongDarkReachAttacker = (cardInstanceId: CardInstanceId, definitionId: CardDefinitionId): EvaluatedAction => ({
  action: {
    type: 'choose-long-dark-reach-attacker',
    player: 'p1',
    cardInstanceId,
    definitionId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — choose-long-dark-reach-attacker (Long Dark Reach)', () => {
  // td-3 (Bairanax) and tw-020 (Cave-drake) are real hazard-creature card ids
  // — the button label is resolved from `cardPool` by the definitionId the
  // action itself carries, no instance lookup needed.
  const bairanax = chooseLongDarkReachAttacker('p1-40' as CardInstanceId, 'td-3' as CardDefinitionId);
  const caveDrake = chooseLongDarkReachAttacker('p1-53' as CardInstanceId, 'tw-020' as CardDefinitionId);

  test('renders one button per eligible candidate instead of hiding the panel', () => {
    renderPassButton(viewWith([bairanax, caveDrake]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Attack with Bairanax', 'Attack with Cave-drake']);
  });

  test('clicking a choice button sends that creature\'s action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([bairanax, caveDrake]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(caveDrake.action);
  });
});

/**
 * Regression test for bug report 4e5fcb4311a5da27 (game mwdm9yf5-0n2hrq, seq
 * 841): after Desire All for Thy Belly (ba-16) resolved, the card-player saw
 * four cards revealed from the opponent's play deck but "the game is stuck,
 * i cant choose any cards". The engine offered one viable
 * `desire-choose-shown-card` per revealed card, but {@link renderPassButton}
 * had no branch for it (nor for the opponent's follow-up
 * `desire-choose-penalty`), so every control was hidden.
 */
describe('renderPassButton — Desire All for Thy Belly (ba-16)', () => {
  const show = (cardInstanceId: string): EvaluatedAction => ({
    action: { type: 'desire-choose-shown-card', player: 'p1', cardInstanceId: cardInstanceId as CardInstanceId },
    viable: true,
  } as EvaluatedAction);
  const penalty = (p: 'remove-from-game' | 'reduce-hand-size'): EvaluatedAction => ({
    action: { type: 'desire-choose-penalty', player: 'p1', penalty: p },
    viable: true,
  } as EvaluatedAction);

  test('renders one Show button per revealed card and sends the chosen card', () => {
    // tw-350 / tw-259 are real card ids (resolved via the instance lookup).
    appState.lastInstanceLookup = lookupOf({ 'p2-12': 'tw-350', 'p2-60': 'tw-259' });
    let sent: unknown = null;
    const a = show('p2-12');
    const b = show('p2-60');
    renderPassButton(viewWith([a, b]), action => { sent = action; });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children[0].textContent).toMatch(/^Show /);
    expect(tierInPhasePass.children[0].textContent).not.toContain('p2-12');
    tierInPhasePass.children[1].onclick?.();
    expect(sent).toEqual(b.action);
  });

  test('renders both penalty choices for the opponent', () => {
    let sent: unknown = null;
    const remove = penalty('remove-from-game');
    const reduce = penalty('reduce-hand-size');
    renderPassButton(viewWith([remove, reduce]), action => { sent = action; });

    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Remove shown card from game', 'Reduce hand size by one']);
    tierInPhasePass.children[1].onclick?.();
    expect(sent).toEqual(reduce.action);
  });
});

/**
 * Rule 10.13 influence-reveal-play-offer (game ms8t1uh3-07ahdy, seq 585): the
 * offer to play the revealed Celeborn had no button and the decline read
 * "Pass Resources".
 */
describe('renderPassButton — play-revealed-card (rule 10.13)', () => {
  const siteView = (legalActions: EvaluatedAction[]): PlayerView =>
    ({
      phaseState: { phase: Phase.Site, step: 'play-resources' },
      legalActions,
      self: { id: 'p1' },
      activePlayer: 'p1',
    } as unknown as PlayerView);
  const play = (controlledBy?: string): EvaluatedAction => ({
    action: { type: 'play-revealed-card', player: 'p1', cardInstanceId: 'p1-105', ...(controlledBy ? { controlledBy } : {}) },
    viable: true,
  } as unknown as EvaluatedAction);
  const pass: EvaluatedAction = { action: { type: 'pass', player: 'p1' }, viable: true } as unknown as EvaluatedAction;

  test('renders one button per play action and labels the pass "Keep in Hand"', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-105': 'tw-136', 'p1-0': 'tw-178' });
    let sent: unknown = null;
    const general = play('general');
    const radagast = play('p1-0');
    renderPassButton(siteView([pass, general, radagast]), action => { sent = action; });

    expect(passBtn.textContent).toBe('Keep in Hand');
    const btns = allCreated.filter(e => e.classList.contains('revealed-card-play-btn'));
    expect(btns.map(b => b.textContent)).toEqual([
      'Play Celeborn under general influence',
      'Play Celeborn under Radagast',
    ]);
    btns[1].onclick?.();
    expect(sent).toEqual(radagast.action);
  });

  test('renders no play button when only pass is viable', () => {
    renderPassButton(siteView([pass]), () => { /* no-op */ });
    expect(allCreated.some(e => e.classList.contains('revealed-card-play-btn'))).toBe(false);
    expect(passBtn.textContent).toBe('Pass Resources');
  });
});

/**
 * Regression test for bug report underlying feature request "change 'pass'
 * button name and place": Movement/Hazard's `draw-cards` and `play-hazards`
 * steps are two separate engine steps with independent pass semantics, but
 * both used to render an identical "Continue"/"Pass" button in the identical
 * screen position — the player could not tell a new step had begun. The
 * label logic now lives in {@link module:pass-button-label} and is
 * step-aware; this locks in that the two steps never render the same text.
 */
const drawCardsEval = (player: 'p1' = 'p1'): EvaluatedAction => ({
  action: { type: 'draw-cards', player, count: 1 },
  viable: true,
} as EvaluatedAction);

const passEval = (player: 'p1' = 'p1'): EvaluatedAction => ({
  action: { type: 'pass', player },
  viable: true,
} as EvaluatedAction);

const viewWithMH = (step: string, legalActions: EvaluatedAction[]): PlayerView =>
  ({
    phaseState: { phase: Phase.MovementHazard, step },
    legalActions,
    self: { id: 'p1' },
    activePlayer: 'p1',
  } as unknown as PlayerView);

/**
 * A play-hazards view with the fields {@link getHazardLimitLabel} (via
 * `pass-button-label.ts`) needs: `self`/`opponent`/`activeConstraints` plus
 * the hazard-limit phaseState fields. `hazardsPlayedThisCompany` defaults to
 * `0` so the remaining count equals `hazardLimitAtReveal` unless overridden.
 */
const playHazardsViewWith = (legalActions: EvaluatedAction[], hazardLimitAtReveal = 4, hazardsPlayedThisCompany = 0): PlayerView =>
  ({
    activePlayer: 'p2',
    self: { id: 'p1', companies: [] },
    opponent: { id: 'p2', companies: [{ id: 'company-p2-0' }] },
    activeConstraints: [],
    phaseState: {
      phase: Phase.MovementHazard,
      step: 'play-hazards',
      activeCompanyIndex: 0,
      hazardLimitAtReveal,
      preRevealHazardLimitConstraintIds: [],
      hazardsPlayedThisCompany,
    },
    legalActions,
  } as unknown as PlayerView);

describe('renderPassButton — Movement/Hazard draw-cards vs play-hazards labels', () => {
  test('draw-cards step renders "Draw" and a distinctly-labeled secondary pass button', () => {
    renderPassButton(viewWithMH('draw-cards', [drawCardsEval(), passEval()]), () => { /* no-op */ });

    expect(passBtn.textContent).toBe('Draw');
    expect(tierInPhasePass.children).toHaveLength(1);
    expect(tierInPhasePass.children[0].textContent).toBe('Pass Draw');
  });

  test('play-hazards step renders "Pass Hazards" on the primary button', () => {
    renderPassButton(playHazardsViewWith([passEval()]), () => { /* no-op */ });

    expect(passBtn.textContent).toBe('Pass Hazards');
  });

  test('draw-cards and play-hazards never render the same primary button text', () => {
    renderPassButton(viewWithMH('draw-cards', [drawCardsEval(), passEval()]), () => { /* no-op */ });
    const drawLabel = passBtn.textContent;

    renderPassButton(playHazardsViewWith([passEval()]), () => { /* no-op */ });
    const hazardsLabel = passBtn.textContent;

    expect(drawLabel).not.toBe(hazardsLabel);
  });
});

describe('renderPassButton — Free Council corruption-check declare step', () => {
  test('hides the bottom button when several characters are eligible, letting the player pick one', () => {
    renderPassButton(
      viewWith([corruptionCheckFor('p1-4'), corruptionCheckFor('p1-106')]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('shows a Roll button when only one character remains to be checked', () => {
    let sent: unknown = null;
    const onlyCheck = corruptionCheckFor('p1-4');
    renderPassButton(viewWith([onlyCheck]), action => { sent = action; });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');

    passBtn.onclick?.();
    expect(sent).toEqual(onlyCheck.action);
  });
});

/**
 * Regression test for bug report f46b56f4617e1f74 (game msd25yx4-jzz7ze, seq
 * 147): "Just played join the Hunt and then nothing can be done anymore."
 * Alatar (Fallen-wizard avatar, wh-1) entering play mid-game drops the
 * player's general-influence pool from the default 20 to his printed 17,
 * putting four already-recruited characters over the limit (CoE 2.II.8 /
 * 2.II.2.1.F2) and enqueuing an `influence-overflow-discard` resolution with
 * one viable action per removable character. That action type was entirely
 * absent from {@link renderPassButton}'s pass-like whitelist — the same class
 * of bug as `choose-gold-ring-test-roll`/`choose-great-hunt-source` above:
 * with several removal candidates and no safe default to auto-pick, the roll
 * button hid and (since viable actions did exist) the "Waiting…" indicator
 * was suppressed too, leaving no control on screen at all. It now renders one
 * "Remove <character>" button per candidate.
 */
const influenceOverflowDiscard = (characterInstanceId: string): EvaluatedAction => ({
  action: {
    type: 'influence-overflow-discard',
    player: 'p1',
    characterInstanceId,
  },
  viable: true,
} as EvaluatedAction);

const lookupOf = (map: Record<string, string>) =>
  ((id: CardInstanceId) => map[id as string] as CardDefinitionId | undefined);

describe('renderPassButton — influence-overflow-discard (CoE 3.47 general-influence overflow)', () => {
  test('renders one Remove button per candidate character instead of hiding the panel', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-99': 'dm-17', 'p1-105': 'le-1' });

    renderPassButton(
      viewWith([influenceOverflowDiscard('p1-99'), influenceOverflowDiscard('p1-105')]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children).toHaveLength(2);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Remove Ivic', 'Remove Asternak']);
  });

  test('clicking a candidate button sends that character\'s discard action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-99': 'dm-17' });
    const onlyCandidate = influenceOverflowDiscard('p1-99');

    renderPassButton(viewWith([onlyCandidate]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(onlyCandidate.action);
  });

  /**
   * Regression test for bug report 1f3685826a5c1f2c (game msgd0dft-euql7p,
   * seq 638): "The msg Remove Erkenbrand didnt go away for the whole turn."
   * The `influence-overflow-discard-btn` created above is appended to
   * `#visual-panel` but was missing from the stale-button cleanup preamble at
   * the top of {@link renderPassButton} (which removes `.hazard-sb-btn`,
   * `.gold-ring-choice-btn`, `.great-hunt-choice-btn`, …). Once the resolution
   * was resolved (here, by the character actually being discarded), the
   * "Remove <character>" button had no matching class in the cleanup list and
   * was never removed from the DOM, leaving it visible for the rest of the
   * turn even though clicking it no longer did anything relevant.
   */
  test('removes a stale "Remove <character>" button once the resolution is gone', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-108': 'tw-148' }); // Erkenbrand

    renderPassButton(viewWith([influenceOverflowDiscard('p1-108')]), () => { /* no-op */ });
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Remove Erkenbrand']);

    renderPassButton(viewWith([passEval()]), () => { /* no-op */ });

    expect(tierInPhasePass.children.map(c => c.textContent)).not.toContain('Remove Erkenbrand');
  });
});

/**
 * Regression tests for the multi-target CvCC attack buttons. With several
 * opponent companies at the site (one `declare-company-attack` per target),
 * the buttons were created with only the shared `enter-site-btn` class — no
 * id and no dedicated class — so the stale-button cleanup preamble at the top
 * of {@link renderPassButton} never matched them: every state re-render
 * appended a fresh set, and once the step ended the buttons stayed on screen
 * for the rest of the game, dispatching a stale `declare-company-attack` if
 * clicked. They were also indistinguishable — every button was labeled just
 * "Attack", with no way to tell which company it targets. They now carry the
 * `cvcc-attack-btn` cleanup class and the target company's name.
 */
const declareAttack = (targetCompanyId: string): EvaluatedAction => ({
  action: {
    type: 'declare-company-attack',
    player: 'p1',
    attackingCompanyId: 'company-p1-0',
    targetCompanyId,
  },
  viable: true,
} as EvaluatedAction);

const cvccViewWith = (legalActions: EvaluatedAction[]): PlayerView =>
  ({
    phaseState: { phase: Phase.Site, step: 'declare-company-attack' },
    legalActions,
    self: { id: 'p1', companies: [] },
    opponent: {
      id: 'p2',
      companies: [
        { id: 'company-p2-0', characters: ['p2-1'] },
        { id: 'company-p2-1', characters: ['p2-2'] },
      ],
      characters: {
        'p2-1': { instanceId: 'p2-1', definitionId: 'tw-148', effectiveStats: { prowess: 4 } }, // Erkenbrand
        'p2-2': { instanceId: 'p2-2', definitionId: 'tw-159', effectiveStats: { prowess: 5 } }, // Gimli
      },
    },
    activePlayer: 'p1',
  } as unknown as PlayerView);

describe('renderPassButton — multi-target CvCC attack buttons', () => {
  test('labels each Attack button with its target company and dispatches that target', () => {
    let sent: unknown = null;
    renderPassButton(
      cvccViewWith([passEval(), declareAttack('company-p2-0'), declareAttack('company-p2-1')]),
      action => { sent = action; },
    );

    const labels = tierInPhasePass.children.map(c => c.textContent);
    expect(labels).toContain("Attack Erkenbrand's company");
    expect(labels).toContain("Attack Gimli's company");

    const gimliBtn = tierInPhasePass.children.find(c => c.textContent === "Attack Gimli's company");
    gimliBtn?.onclick?.();
    expect(sent).toEqual(declareAttack('company-p2-1').action);
  });

  test('does not accumulate duplicate Attack buttons across re-renders', () => {
    const view = cvccViewWith([passEval(), declareAttack('company-p2-0'), declareAttack('company-p2-1')]);

    renderPassButton(view, () => { /* no-op */ });
    renderPassButton(view, () => { /* no-op */ });

    const attackButtons = tierInPhasePass.children.filter(c => c.textContent.startsWith('Attack'));
    expect(attackButtons).toHaveLength(2);
  });

  test('removes the Attack buttons once the step is over', () => {
    renderPassButton(
      cvccViewWith([passEval(), declareAttack('company-p2-0'), declareAttack('company-p2-1')]),
      () => { /* no-op */ },
    );

    renderPassButton(viewWith([passEval()]), () => { /* no-op */ });

    expect(tierInPhasePass.children.filter(c => c.textContent.startsWith('Attack'))).toHaveLength(0);
  });
});

/**
 * Regression test for bug report fee86d3b1b398160 (game mt90y8eu-u0ndem, seq
 * 52): "Game froze after opponent successfully played Call of Home on my
 * Círdan. No option to move game state forward." Call of Home (tw-18)
 * returning a character with an item enqueues a `transfer-returned-item`
 * resolution — one "give item to mate" action per company-mate plus a
 * decline. That action type was entirely absent from
 * {@link renderPassButton}'s pass-like whitelist and had no fallback branch,
 * so (like `influence-overflow-discard` above) the button hid and the
 * "Waiting…" indicator was suppressed too, even though three viable actions
 * existed. It now renders one "Give <item> to <character>" button per mate
 * plus a "Leave Discarded" button.
 */
const transferReturnedItem = (targetCharacterId?: string): EvaluatedAction => ({
  action: {
    type: 'transfer-returned-item',
    player: 'p1',
    itemInstanceId: targetCharacterId ? 'p1-182' : undefined,
    targetCharacterId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — transfer-returned-item (Call of Home / Pilfer Anything Unwatched)', () => {
  test('renders one Give button per company-mate plus a Leave Discarded button', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-182': 'tw-259', 'p1-184': 'tw-134', 'p1-188': 'tw-131' });

    renderPassButton(
      viewWith([transferReturnedItem('p1-184'), transferReturnedItem('p1-188'), transferReturnedItem()]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Give Horn of Anor to Boromir II',
      'Give Horn of Anor to Bilbo',
      'Leave Discarded',
    ]);
  });

  test('clicking a Give button sends that item/mate transfer action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-182': 'tw-259', 'p1-184': 'tw-134' });
    const giveToMate = transferReturnedItem('p1-184');

    renderPassButton(viewWith([giveToMate, transferReturnedItem()]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(giveToMate.action);
  });

  test('clicking Leave Discarded sends the decline action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-182': 'tw-259', 'p1-184': 'tw-134' });
    const decline = transferReturnedItem();

    renderPassButton(viewWith([transferReturnedItem('p1-184'), decline]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(decline.action);
  });
});

/**
 * Regression test for bug report 11322040de8c98af (game mtw1m0pg-7lp8hj, seq
 * 787): "I cant go on after playing The one ring." Testing a gold ring queues
 * a `discard-substitute-offer` resolution when a Leaf Brooch (dm-171) is
 * borne in the same company — the player may discard the brooch to save the
 * tested ring from its mandatory discard, or decline. `use-discard-substitute`
 * was entirely absent from {@link renderPassButton}'s pass-like whitelist and
 * had no fallback branch, so (like `transfer-returned-item` above) the button
 * hid and the "Waiting…" indicator was suppressed too, even though two viable
 * actions existed — leaving no visible way to continue after playing The One
 * Ring. It now renders one "Save <item>" button per offered item plus a
 * "Discard <item>" decline button.
 */
const useDiscardSubstitute = (itemInstanceId?: string): EvaluatedAction => ({
  action: {
    type: 'use-discard-substitute',
    player: 'p1',
    itemInstanceId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — use-discard-substitute (Leaf Brooch)', () => {
  test('renders a Save button plus a Discard decline button instead of hiding the panel', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-24': 'tw-306' });

    renderPassButton(
      viewWith([useDiscardSubstitute('p1-24'), useDiscardSubstitute()]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Save Precious Gold Ring',
      'Discard Precious Gold Ring',
    ]);
  });

  test('clicking Save sends the use action naming the saved item', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-24': 'tw-306' });
    const save = useDiscardSubstitute('p1-24');

    renderPassButton(viewWith([save, useDiscardSubstitute()]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(save.action);
  });

  test('clicking Discard sends the decline action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-24': 'tw-306' });
    const decline = useDiscardSubstitute();

    renderPassButton(viewWith([useDiscardSubstitute('p1-24'), decline]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(decline.action);
  });
});

/**
 * Regression test for bug report 31c41fd957ebe4c4 (game mufvkgk8-f5s9w4, seq
 * 538): "played [Elf-song] during long event, and now there is no other
 * possible action to do. game seems 'stuck'". Elf-song (tw-223) entering play
 * queued a `remove-corruption-offer` for Pallando at Rivendell (bearing Lure
 * of the Senses), but that action type had no branch in
 * {@link renderPassButton}, so the panel hid entirely. It now renders a
 * "Remove <card>" button per corruption card plus a "Keep Corruption" button.
 */
const removeCorruptionOffer = (corruptionInstanceId?: string): EvaluatedAction => ({
  action: {
    type: 'remove-corruption-offer',
    player: 'p1',
    corruptionInstanceId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — remove-corruption-offer (Elf-song)', () => {
  test('renders a Remove button plus a Keep Corruption button instead of hiding the panel', () => {
    appState.lastInstanceLookup = lookupOf({ 'p2-79': 'le-124' });

    renderPassButton(
      viewWith([removeCorruptionOffer(), removeCorruptionOffer('p2-79')]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Remove Lure of the Senses',
      'Keep Corruption',
    ]);
  });

  test('clicking Remove sends the action naming the corruption card', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p2-79': 'le-124' });
    const remove = removeCorruptionOffer('p2-79');

    renderPassButton(viewWith([removeCorruptionOffer(), remove]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(remove.action);
  });

  test('clicking Keep Corruption sends the decline action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p2-79': 'le-124' });
    const decline = removeCorruptionOffer();

    renderPassButton(viewWith([decline, removeCorruptionOffer('p2-79')]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(decline.action);
  });
});

/**
 * Regression test for bug report f0ce310d1b10f47f (game mvckr9fe-clofvk, seq
 * 393): "stored this card at rivendel during organization phase and the game
 * froze". Storing The Windlord Found Me (dm-164) at a Haven queued a
 * `wizard-search-on-store` resolution whose `play-wizard-from-search` /
 * `skip-wizard-search` actions had no branch in {@link renderPassButton}, so
 * the panel hid entirely. It now renders one button per offered Wizard plus a
 * skip button.
 */
const playWizardFromSearch = (source: 'play-deck' | 'discard-pile'): EvaluatedAction => ({
  action: { type: 'play-wizard-from-search', player: 'p1', wizardDefinitionId: 'tw-117', source },
  viable: true,
} as EvaluatedAction);
const skipWizardSearch: EvaluatedAction = {
  action: { type: 'skip-wizard-search', player: 'p1' },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — wizard-search-on-store (The Windlord Found Me)', () => {
  test('renders a button per Wizard source plus a skip button instead of hiding the panel', () => {
    renderPassButton(
      viewWith([playWizardFromSearch('play-deck'), playWizardFromSearch('discard-pile'), skipWizardSearch]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Play Alatar from Play Deck',
      'Play Alatar from Discard Pile',
      'Skip Wizard Search',
    ]);
  });

  test('clicking a button sends its action', () => {
    const sent: unknown[] = [];
    const fromDeck = playWizardFromSearch('play-deck');

    renderPassButton(viewWith([fromDeck, skipWizardSearch]), action => { sent.push(action); });

    tierInPhasePass.children[0].onclick?.();
    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual([fromDeck.action, skipWizardSearch.action]);
  });
});

/**
 * Regression tests for the three-tier action-button layout (feature request
 * "changing tight buttons"): buttons that end the phase, resolve an in-phase
 * decision, or activate a card-granted ability now render into three
 * always-present containers (`#tier-end-of-phase`, `#tier-in-phase-pass`,
 * `#tier-special`) instead of being appended in whatever order their branch
 * happened to run — so a given screen slot always holds the same kind of
 * action from one turn to the next. This locks in that `activate-granted-action`
 * (e.g. Carambor-style taps) surfaces a top-tier button in addition to the
 * existing portrait-click affordance, and that it is cleaned up once no
 * longer viable, mirroring the existing per-tier cleanup tests above.
 */
const activateGrantedAction = (actionId: string, characterId: string): EvaluatedAction => ({
  action: {
    type: 'activate-granted-action',
    player: 'p1',
    characterId,
    sourceCardId: characterId,
    sourceCardDefinitionId: 'tw-1',
    actionId,
    rollThreshold: 6,
  },
  viable: true,
} as unknown as EvaluatedAction);

describe('renderPassButton — top-tier special actions (activate-granted-action)', () => {
  test('renders a Special button in the top tier alongside a normal bottom-tier pass button', () => {
    renderPassButton(viewWith([passEval(), activateGrantedAction('untap-bearer', 'p1-4')]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(tierSpecial.children).toHaveLength(1);
    expect(tierSpecial.children[0].textContent).toBe('Special ▾');
    expect(tierSpecial.children[0].classList.contains('special-action-btn')).toBe(true);
  });

  test('does not render a Special button when no granted action is viable', () => {
    renderPassButton(viewWith([passEval()]), () => { /* no-op */ });

    expect(tierSpecial.children).toHaveLength(0);
  });

  test('removes a stale Special button once the granted action is gone', () => {
    renderPassButton(viewWith([passEval(), activateGrantedAction('untap-bearer', 'p1-4')]), () => { /* no-op */ });
    expect(tierSpecial.children).toHaveLength(1);

    renderPassButton(viewWith([passEval()]), () => { /* no-op */ });

    expect(tierSpecial.children).toHaveLength(0);
  });
});

/**
 * Regression test for bug report 76f10a4472a2479f (game mud1o3t3-9noe2r, seq
 * 796): "The UI did not give me an option to look at either play book. The
 * only option the UI provided was to pass." Playing Mirror of Galadriel
 * (tw-282) enqueues a `choose-peek-deck` pending resolution offering two
 * viable `choose-peek-deck` actions (look at the top of one's own or the
 * opponent's play deck) plus the ordinary `pass` action to decline. Unlike
 * `choose-great-hunt-source`/`choose-hunt-target` above, declining is always
 * viable here, so `pass` alone satisfied {@link renderPassButton}'s pass-like
 * whitelist and became the sole bottom-tier button — `choose-peek-deck` had
 * no dedicated branch, so its two options never rendered anywhere. Now one
 * button per offered deck renders alongside the existing Pass button.
 */
const choosePeekDeck = (deckOwner: 'self' | 'opponent'): EvaluatedAction => ({
  action: {
    type: 'choose-peek-deck',
    player: 'p1',
    deckOwner,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — choose-peek-deck (Mirror of Galadriel)', () => {
  test('renders a Look button per offered deck alongside the Pass button', () => {
    renderPassButton(viewWith([passEval(), choosePeekDeck('self'), choosePeekDeck('opponent')]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Continue');
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(["Look at Own Deck", "Look at Opponent's Deck"]);
  });

  test('clicking a Look button sends that deck\'s action', () => {
    let sent: unknown = null;
    const ownDeck = choosePeekDeck('self');
    const opponentDeck = choosePeekDeck('opponent');
    renderPassButton(viewWith([passEval(), ownDeck, opponentDeck]), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(opponentDeck.action);
  });

  test('clicking Pass sends the decline action', () => {
    let sent: unknown = null;
    const pass = passEval();
    renderPassButton(viewWith([pass, choosePeekDeck('self'), choosePeekDeck('opponent')]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(pass.action);
  });
});

/**
 * Regression test for bug report 5c0f64e61057c7f1 (game mxr9odh1-5lfetw, seq
 * 773): after choosing their own deck with Mirror of Galadriel (tw-282) the
 * player "was unable to reveal the top 5 cards" — the cards were shuffled at
 * once. The look is now held open by a `peek-deck-view` resolution whose only
 * action, `finish-peek-deck`, gets a "View Looked-at Cards" button (reopens
 * the pile browser with the cards) and a "Done Looking" button.
 */
const finishPeekDeck: EvaluatedAction = {
  action: {
    type: 'finish-peek-deck',
    player: 'p1',
    deckOwner: 'self',
    cardInstanceIds: ['p1-1', 'p1-2'] as CardInstanceId[],
  },
  viable: true,
} as unknown as EvaluatedAction;

describe('renderPassButton — finish-peek-deck (Mirror of Galadriel)', () => {
  const peekView = (): PlayerView => ({
    ...viewWith([finishPeekDeck]),
    stateSeq: 773,
    self: { id: 'p1', playDeck: [
      { instanceId: 'p1-1', definitionId: 'tw-244' },
      { instanceId: 'p1-2', definitionId: 'tw-120' },
      { instanceId: 'p1-3', definitionId: 'unknown-card' },
    ] },
  } as unknown as PlayerView);

  test('renders view and done buttons instead of hiding every control', () => {
    renderPassButton(peekView(), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'View Looked-at Cards (2)', 'Done Looking (Shuffle Back)',
    ]);
  });

  test('clicking Done Looking sends the finish-peek-deck action', () => {
    let sent: unknown = null;
    renderPassButton(peekView(), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(finishPeekDeck.action);
  });
});

/**
 * Regression test for bug report 9b1c1a91d30a9430 (game mxh3ox3i-jw32pt, seq
 * 1223): with Enduring Tales (dm-125) in play, discarding Lesser Spiders from
 * hand at end of turn enqueued a `hand-discard-recycle-offer` whose viable
 * `recycle-hand-discard` action had no button — only Pass (leave it
 * discarded) rendered. A recycle button now renders alongside Pass.
 */
const recycleHandDiscard: EvaluatedAction = {
  action: { type: 'recycle-hand-discard', player: 'p1', cardInstanceId: 'p1-42' as CardInstanceId },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — recycle-hand-discard (Enduring Tales)', () => {
  test('renders a recycle button alongside the Pass button', () => {
    renderPassButton(viewWith([passEval(), recycleHandDiscard]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Put p1-42 on Play Deck']);
  });

  test('clicking the recycle button sends the recycle-hand-discard action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([passEval(), recycleHandDiscard]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(recycleHandDiscard.action);
  });
});

/**
 * Regression test for bug report ce4387311a155b37 (game mvccfsbr-un4qu4, seq
 * 928): the hazard player held Cave-drake (tw-020) while the opponent's
 * company faced The Under-leas (dm-40), whose 2nd automatic-attack lets the
 * hazard player play a non-unique creature keyed to Ruins & Lairs. The engine
 * offered `play-site-auto-attack`, but the bar showed only a generic
 * "Continue" pass, so the player could not find the option and passed it
 * away. The bar now offers a "Play <creature> as auto-attack" button per
 * eligible creature next to a "Skip Auto-attack" pass.
 */
const CAVE_DRAKE_INSTANCE = 'p2-41' as CardInstanceId;

const siteAutoAttackEval: EvaluatedAction = {
  action: { type: 'play-site-auto-attack', player: 'p1', cardInstanceId: CAVE_DRAKE_INSTANCE },
  viable: true,
} as EvaluatedAction;

const siteAutoAttackView = (legalActions: EvaluatedAction[]): PlayerView =>
  ({
    phaseState: { phase: Phase.Site, step: 'play-site-auto-attack' },
    legalActions,
    self: { id: 'p1', companies: [], hand: [{ instanceId: CAVE_DRAKE_INSTANCE, definitionId: 'tw-020' as CardDefinitionId }] },
    opponent: { id: 'p2', companies: [] },
    activePlayer: 'p2',
  } as unknown as PlayerView);

describe('renderPassButton — play-site-auto-attack (The Under-leas 2nd automatic-attack)', () => {
  test('offers a button naming the eligible creature that plays it as the auto-attack', () => {
    let sent: unknown = null;
    renderPassButton(siteAutoAttackView([siteAutoAttackEval, passEval()]), action => { sent = action; });

    const playBtn = tierInPhasePass.children.find(c => c.textContent === 'Play Cave-drake as auto-attack');
    expect(playBtn).toBeDefined();
    playBtn?.onclick?.();
    expect(sent).toEqual(siteAutoAttackEval.action);
  });

  test('labels the pass button "Skip Auto-attack"', () => {
    renderPassButton(siteAutoAttackView([siteAutoAttackEval, passEval()]), () => { /* no-op */ });
    expect(passBtn.textContent).toBe('Skip Auto-attack');
  });
});

/**
 * Regression test for bug report b8875b817a1ce939 (game mvry8ilh-e14ten, seq
 * 2029): "ai opponent played Unhappy blows, now game frozen, no options for
 * me to perform". Unhappy Blows (as-42) enqueues a
 * `return-to-hand-mind-threshold` resolution whose only legal actions are one
 * `select-return-to-hand-character` per Orc/Troll (or Elf/Dwarf) in the
 * company — `pass` is offered only once the selected characters' combined
 * mind meets the rolled threshold. Nothing in {@link renderPassButton}
 * rendered the select action, so the panel hid entirely and the game froze.
 */
const selectReturnToHand = (characterInstanceId: string): EvaluatedAction => ({
  action: { type: 'select-return-to-hand-character', player: 'p1', characterInstanceId },
  viable: true,
} as EvaluatedAction);

const unhappyBlowsView = (legalActions: EvaluatedAction[]): PlayerView =>
  ({
    phaseState: { phase: Phase.MovementHazard, step: 'play-hazards' },
    legalActions,
    self: {
      id: 'p1',
      characters: {
        'p1-237': { effectiveStats: { mind: 1 } },
        'p1-1': { effectiveStats: { mind: 3 } },
      },
    },
    activePlayer: 'p1',
  } as unknown as PlayerView);

describe('renderPassButton — select-return-to-hand-character (Unhappy Blows, as-42)', () => {
  test('renders one Return button per candidate while the threshold is unmet', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-237': 'le-30', 'p1-1': 'ba-7' }); // Orc Brawler, Hill-troll

    renderPassButton(
      unhappyBlowsView([selectReturnToHand('p1-237'), selectReturnToHand('p1-1')]),
      () => { /* no-op */ },
    );

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent))
      .toEqual(['Return Orc Brawler (mind 1)', 'Return Hill-troll (mind 3)']);
  });

  test('clicking a Return button sends that character\'s select action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf({ 'p1-1': 'ba-7' });
    const candidate = selectReturnToHand('p1-1');

    renderPassButton(unhappyBlowsView([candidate]), action => { sent = action; });
    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(candidate.action);
  });

  test('keeps the Return buttons alongside a "Confirm Return" button once the threshold is met', () => {
    appState.lastInstanceLookup = lookupOf({ 'p1-1': 'ba-7' });

    renderPassButton(unhappyBlowsView([selectReturnToHand('p1-1'), passEval()]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Confirm Return');
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Return Hill-troll (mind 3)']);
  });
});

/**
 * Regression test for bug report 15140d0e02b8ae3d (game mw3njyc8-tovajp, seq
 * 157): "Im stuck". A passed Chance of Being Lost (dm-49) roll enqueues a
 * mandatory `swap-new-site-choice` resolution. That action type had no button,
 * so the hazard player had viable actions but no visible control. The offered
 * sites are the ones from the report: four Grey Havens copies and one Isles of
 * the Dead that Live.
 */
const swapNewSiteChoice = (replacementSiteInstanceId: string, siteName: string): EvaluatedAction => ({
  action: {
    type: 'swap-new-site-choice',
    player: 'p1',
    replacementSiteInstanceId,
    explanation: `Replace "Himring" with "${siteName}"`,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — swap-new-site-choice (Chance of Being Lost)', () => {
  const offered = [
    swapNewSiteChoice('p1-104', 'Grey Havens'),
    swapNewSiteChoice('p1-105', 'Grey Havens'),
    swapNewSiteChoice('p1-106', 'Grey Havens'),
    swapNewSiteChoice('p1-107', 'Grey Havens'),
    swapNewSiteChoice('p1-116', 'Isles of the Dead that Live'),
  ];
  const siteLookup = {
    'p1-104': 'tw-399',
    'p1-105': 'tw-399',
    'p1-106': 'tw-399',
    'p1-107': 'tw-399',
    'p1-116': 'tw-405',
  };

  test('renders one button per distinct replacement site', () => {
    appState.lastInstanceLookup = lookupOf(siteLookup);

    renderPassButton(viewWith(offered), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Replace "Himring" with "Grey Havens"',
      'Replace "Himring" with "Isles of the Dead that Live"',
    ]);
  });

  test('clicking a button sends that site\'s swap action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf(siteLookup);

    renderPassButton(viewWith(offered), action => { sent = action; });
    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(offered[4].action);
  });
});

/**
 * Regression test for bug report 362df0456e01aa75 (game mxahfra8-6uedrd, seq
 * 594): "When playing to remove Stage Card, we don't get anyway to remove
 * one." Echoes of the Song (wh-17) resolved its discard-stage-card option,
 * enqueueing a `force-discard-card` pending resolution for the opponent with
 * one viable action per stage card (Great Patron, Legacy of Smiths, …).
 * `force-discard-card` had no board affordance and was not a pass-like
 * action, so the opponent saw no control at all. One "Discard <name>" button
 * per candidate is now rendered.
 */
const forceDiscard = (cardInstanceId: string): EvaluatedAction => ({
  action: {
    type: 'force-discard-card',
    player: 'p1',
    cardInstanceId: cardInstanceId as CardInstanceId,
  },
  viable: true,
} as EvaluatedAction);

describe('renderPassButton — force-discard-card (Echoes of the Song)', () => {
  const offered = [forceDiscard('p1-22'), forceDiscard('p1-21')];
  const lookup = { 'p1-22': 'wh-72', 'p1-21': 'wh-76' }; // Great Patron, Legacy of Smiths

  test('renders one Discard button per candidate instead of hiding the panel', () => {
    appState.lastInstanceLookup = lookupOf(lookup);

    renderPassButton(viewWith(offered), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Discard Great Patron',
      'Discard Legacy of Smiths',
    ]);
  });

  test('clicking a button sends that card\'s discard action', () => {
    let sent: unknown = null;
    appState.lastInstanceLookup = lookupOf(lookup);

    renderPassButton(viewWith(offered), action => { sent = action; });
    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(offered[1].action);
  });
});

/**
 * Regression test for bug report ba0a081645567005 (game mxdv118k-mn4v96, seq
 * 233): Riddling Talk (td-148) played against a Tidings of Bold Spies dragon
 * attack. The engine correctly offered a single `riddling-attempt` action
 * ("need roll >= 2"), but {@link renderPassButton}'s whitelist of pass-like
 * action types omitted `riddling-attempt`, so no Roll button appeared and the
 * game was stuck. The follow-up `riddling-guess` (name a card) step had no UI
 * either. `riddling-attempt` is now whitelisted with a "Roll" label, and
 * `riddling-guess` renders a name picker.
 */
const riddlingAttempt: EvaluatedAction = {
  action: {
    type: 'riddling-attempt',
    player: 'p1',
    characterInstanceId: 'p1-197' as CardInstanceId,
    need: 2,
    explanation: 'Bilbo riddling vs dragon: threshold 8, bonus +7 → need roll >= 2',
  },
  viable: true,
} as EvaluatedAction;

const riddlingGuesses: EvaluatedAction[] = ['Cave-drake', 'Smaug'].map(name => ({
  action: { type: 'riddling-guess', player: 'p1', guessedCardName: name, explanation: `Name "${name}"` },
  viable: true,
}) as EvaluatedAction);

describe('renderPassButton — Riddling Talk (td-148)', () => {
  test('shows a Roll button for a pending riddling-attempt resolution', () => {
    renderPassButton(viewWith([riddlingAttempt]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(passBtn.textContent).toBe('Roll');
    expect(waitingEl.classList.contains('hidden')).toBe(true);
  });

  test('clicking the button sends the riddling-attempt action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([riddlingAttempt]), action => { sent = action; });

    passBtn.onclick?.();

    expect(sent).toEqual(riddlingAttempt.action);
  });

  test('riddling-guess renders a name picker that sends the matching guess', () => {
    let sent: unknown = null;
    renderPassButton(viewWith(riddlingGuesses), action => { sent = action; });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    const [datalist, input, nameBtn] = tierInPhasePass.children;
    expect(datalist.children.map(o => o.value)).toEqual(['Cave-drake', 'Smaug']);
    expect(input.attributes['list']).toBe(datalist.id);

    input.value = 'nobody';
    nameBtn.onclick?.();
    expect(sent).toBeNull();
    expect(input.classList.contains('invalid')).toBe(true);

    input.value = 'smaug';
    nameBtn.onclick?.();
    expect(sent).toEqual(riddlingGuesses[1].action);
  });
});

/**
 * Regression test for bug report c92eac4aa4c1c48b (game mxnnwf0n-x3y607, seq
 * 836): with Monstrosity of Diverse Shape (ba-21) in play, Watcher in the
 * Water (tw-110) attacked Beretar's company and was discarded. The engine
 * offered `spawn-replay-creature` to replay it from the discard pile against
 * the hazard limit, but no control rendered it — the action names a
 * permanent-event in play and a discard-pile creature, never a hand card — so
 * the player saw only Pass. A replay button now renders alongside Pass.
 */
const MONSTROSITY_INSTANCE = 'p1-46' as CardInstanceId;
const WATCHER_INSTANCE = 'p1-58' as CardInstanceId;

const spawnReplayEval: EvaluatedAction = {
  action: {
    type: 'spawn-replay-creature',
    player: 'p1',
    sourceInstanceId: MONSTROSITY_INSTANCE,
    creatureInstanceId: WATCHER_INSTANCE,
    targetCompanyId: 'company-p2-0',
    keyedBy: { method: 'region-type', value: 'wilderness' },
  },
  viable: true,
} as EvaluatedAction;

describe('renderPassButton — spawn-replay-creature (Monstrosity of Diverse Shape)', () => {
  test('renders a replay button naming the discard-pile creature alongside Pass', () => {
    appState.lastInstanceLookup = (id: CardInstanceId) =>
      ({ [WATCHER_INSTANCE]: 'tw-110', [MONSTROSITY_INSTANCE]: 'ba-21' } as Record<string, CardDefinitionId>)[id as string];
    renderPassButton(viewWith([passEval(), spawnReplayEval]), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(false);
    expect(tierInPhasePass.children.map(c => c.textContent))
      .toEqual(['Replay Watcher in the Water (keyed by region-type: wilderness)']);
  });

  test('clicking the replay button sends the spawn-replay-creature action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith([passEval(), spawnReplayEval]), action => { sent = action; });

    tierInPhasePass.children[0].onclick?.();

    expect(sent).toEqual(spawnReplayEval.action);
  });
});

/**
 * Regression test for game my8g4nai-z1s53f, seq 149: Token of Goodwill
 * (dm-160) cancelled a Lawless Men attack with Théoden as the diplomat. After
 * his passed corruption check the engine offered one `goodwill-attempt` per
 * Healing Herbs in the company, but the action type was neither pass-like nor
 * a {@link renderPassButton} choice, so the panel had no control at all. Each
 * offering now gets its own button naming the item and its bearer (the two
 * Healing Herbs are otherwise identical), and the fizzle action reads
 * "Goodwill Attempt Fails".
 */
const goodwillAttempt = (itemInstanceId: string | undefined, need: number): EvaluatedAction => ({
  action: {
    type: 'goodwill-attempt',
    player: 'p1',
    characterInstanceId: 'p1-197' as CardInstanceId,
    ...(itemInstanceId ? { itemInstanceId: itemInstanceId as CardInstanceId } : {}),
    need,
    explanation: `Token of Goodwill: need roll >= ${need}`,
  },
  viable: true,
}) as EvaluatedAction;

describe('renderPassButton — Token of Goodwill (dm-160)', () => {
  const offerings = [goodwillAttempt('p1-200', 5), goodwillAttempt('p1-199', 5)];
  const self = {
    characters: {
      'p1-191': { instanceId: 'p1-191', items: [{ instanceId: 'p1-200' }] },
      'p1-193': { instanceId: 'p1-193', items: [{ instanceId: 'p1-199' }] },
    },
  };

  beforeEach(() => {
    appState.lastInstanceLookup = lookupOf({ 'p1-200': 'tw-255', 'p1-199': 'tw-255', 'p1-191': 'tw-144', 'p1-193': 'tw-116' });
  });

  test('renders one button per item, naming the bearer', () => {
    renderPassButton(viewWith(offerings, self), () => { /* no-op */ });

    expect(passBtn.classList.contains('hidden')).toBe(true);
    expect(waitingEl.classList.contains('hidden')).toBe(true);
    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual([
      'Discard Healing Herbs (Elrohir) and roll',
      'Discard Healing Herbs (Adrazar) and roll',
    ]);
  });

  test('clicking a button sends that action', () => {
    let sent: unknown = null;
    renderPassButton(viewWith(offerings, self), action => { sent = action; });

    tierInPhasePass.children[1].onclick?.();

    expect(sent).toEqual(offerings[1].action);
  });

  test('the fizzle action renders a Goodwill Attempt Fails button that sends it', () => {
    const fizzle = goodwillAttempt(undefined, 13);
    let sent: unknown = null;
    renderPassButton(viewWith([fizzle], self), action => { sent = action; });

    expect(tierInPhasePass.children.map(c => c.textContent)).toEqual(['Goodwill Attempt Fails']);
    tierInPhasePass.children[0].onclick?.();
    expect(sent).toEqual(fizzle.action);
  });
});
