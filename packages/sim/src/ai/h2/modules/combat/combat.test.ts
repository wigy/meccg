/**
 * @module ai/h2/modules/combat/combat.test
 *
 * The module end to end, on the checked-in positions it is meant to handle.
 *
 * The dice mathematics is pinned in `strike-model.test.ts` and re-checked
 * against the real reducer by `npm run calibrate`; what is tested here is the
 * part a calibration run cannot see — that the module claims the right
 * decisions, prices the outcomes into one comparable currency, and explains
 * where every hand-chosen number came from.
 */

import { describe, test, expect } from 'vitest';
import { computeLegalActions, loadCardPool } from '@meccg/shared';
import type { GameAction } from '@meccg/shared';
import type { Evaluation, ModuleContext, Rationale } from '../../core/types.js';
import type { Tunables } from '../../core/tunables.js';
import { DEFAULT_TUNABLES } from '../../core/tunables.js';
import { collectTunables } from '../../core/rationale.js';
import { computeStanding } from '../../services/standing.js';
import { evaluateDecision } from '../../core/registry.js';
import { loadScenario, scenarioView } from '../../scenario-store.js';
import { testWinProbModel } from '../../test-support.js';
import { combatModule } from './combat.js';
import { attackStillDefeatable } from './mp-value.js';
import type { AgentContext } from '../../../../types.js';
import { createHeuristic2Agent } from '../../agent.js';

const CARD_POOL = loadCardPool();
const MODEL = testWinProbModel();

/** The module context for a checked-in scenario. */
function contextFor(scenarioId: string): ModuleContext {
  const scenario = loadScenario(scenarioId);
  const view = scenarioView(scenario);
  const legalActions = view.legalActions.filter(e => e.viable).map(e => e.action);
  return {
    view,
    cardPool: CARD_POOL,
    legalActions,
    tunables: DEFAULT_TUNABLES,
    standing: computeStanding(view, MODEL, DEFAULT_TUNABLES),
  };
}

/** Evaluations for a scenario, ranked best first. */
function rank(scenarioId: string): readonly Evaluation[] {
  return evaluateDecision([combatModule], contextFor(scenarioId)).evaluations;
}

/** Every leaf of an evaluation's rationale tree, flattened. */
function leavesOf(evaluation: Evaluation): { label: string; value: unknown }[] {
  const out: { label: string; value: unknown }[] = [];
  const walk = (node: Rationale): void => {
    out.push({ label: node.label, value: node.value });
    for (const child of node.children ?? []) walk(child);
  };
  walk(evaluation.rationale);
  return out;
}

/** The evaluation of the first action matching a predicate. */
function find(evaluations: readonly Evaluation[], predicate: (a: GameAction) => boolean): Evaluation | undefined {
  return evaluations.find(e => predicate(e.action));
}

/** Whether an action is `resolve-strike` with the given tap mode. */
function isResolve(tapToFight: boolean) {
  return (action: GameAction): boolean =>
    action.type === 'resolve-strike'
    && (action as unknown as { tapToFight?: boolean }).tapToFight === tapToFight;
}

const STRIKE_SCENARIOS = [
  'combat/first-strike-resolution',
  'combat/creature-with-body',
  'combat/strike-event-in-hand',
  'combat/two-strike-attack',
];

describe('claiming decisions', () => {
  test.each(STRIKE_SCENARIOS)('claims the strike window in %s', scenarioId => {
    expect(combatModule.claims!(contextFor(scenarioId))).toBe(true);
  });

  test('declines a decision with no combat in progress', () => {
    // Combat is a phase-independent sub-state, so the phase alone would not
    // identify it — the module checks the combat itself.
    expect(combatModule.claims!(contextFor('organization/turn14-company-planning'))).toBe(false);
  });

  test('scores every candidate it claims, so the ranking is in one currency', () => {
    for (const scenarioId of STRIKE_SCENARIOS) {
      const context = contextFor(scenarioId);
      const { modules, evaluations } = evaluateDecision([combatModule], context);
      expect(modules).toEqual(['combat']);
      expect(evaluations).toHaveLength(context.legalActions.length);
      for (const evaluation of evaluations) {
        expect(evaluation.outcomes.reduce((sum, o) => sum + o.p, 0)).toBeCloseTo(1, 9);
        expect(Number.isFinite(evaluation.utility)).toBe(true);
      }
    }
  });

  test('ranks best first', () => {
    for (const scenarioId of STRIKE_SCENARIOS) {
      const evaluations = rank(scenarioId);
      for (let i = 1; i < evaluations.length; i++) {
        expect(evaluations[i - 1].utility).toBeGreaterThanOrEqual(evaluations[i].utility);
      }
    }
  });
});

describe('facing a dangerous strike', () => {
  // first-strike-resolution: tapping needs 4, staying untapped needs 7 — a
  // 2.8% chance of being struck against 25%.
  const evaluations = rank('combat/first-strike-resolution');

  test('tapping to fight beats staying untapped when the strike can wound', () => {
    const tap = find(evaluations, isResolve(true))!;
    const untap = find(evaluations, isResolve(false));
    if (untap) expect(tap.utility).toBeGreaterThan(untap.utility);
  });

  test('the safer option is also the one with less spread', () => {
    const tap = find(evaluations, isResolve(true))!;
    const untap = find(evaluations, isResolve(false));
    if (untap) expect(tap.sigmaTsd).toBeLessThan(untap.sigmaTsd);
  });
});

describe('facing a harmless strike', () => {
  // creature-with-body: the character out-prowesses the attack, so tapping is
  // a certain parry — but staying untapped costs almost nothing and keeps the
  // character available for the site phase, which is what the tap tempo term
  // exists to notice.
  const evaluations = rank('combat/creature-with-body');

  test('staying untapped is preferred when the strike is unlikely to land', () => {
    const tap = find(evaluations, isResolve(true))!;
    const untap = find(evaluations, isResolve(false))!;
    expect(untap.utility).toBeGreaterThan(tap.utility);
  });
});

describe('spending a card', () => {
  const evaluations = rank('combat/strike-event-in-hand');

  test('charges the card against every outcome, not only the good ones', () => {
    const card = find(evaluations, a => a.type === 'play-strike-event');
    if (!card) return;
    // Comparing the card option against a *different* option would conflate
    // the price with everything else that differs. Re-evaluating the same
    // option with the price set to zero isolates it exactly: the card is paid
    // for whether or not the dice cooperate, so the whole expectation moves by
    // the full price.
    const free = { ...contextFor('combat/strike-event-in-hand'), tunables: { ...DEFAULT_TUNABLES, provisionalCardPrice: 0 } };
    const unpriced = combatModule.evaluate(card.action, free)!;
    expect(unpriced.expectedTsd - card.expectedTsd).toBeCloseTo(DEFAULT_TUNABLES.provisionalCardPrice, 9);
    expect(collectTunables(card.rationale).has('provisionalCardPrice')).toBe(true);
  });
});

describe('supporting a strike', () => {
  // support-strike-tap-cost: Halbarad (0 MP) faces the first of a two-strike
  // attack, with four untapped company mates able to support — one of them,
  // Thranduil, is the company's only character with free direct influence
  // left, so tapping him forfeits an influence attempt the other three do not.
  const evaluations = rank('combat/support-strike-tap-cost');
  const isSupport = (supporterId: string) => (action: GameAction): boolean =>
    action.type === 'support-strike'
    && (action as unknown as { supportingCharacterId?: string }).supportingCharacterId === supporterId;

  test('a supporter who forfeits an influence attempt is priced above a flat tap', () => {
    const bestInfluencer = find(evaluations, isSupport('p2-109'))!;
    const spare = find(evaluations, isSupport('p2-98'))!;
    // Both supporters buy the same improved strike, so any utility gap is the
    // tap price alone — and a flat tunable would have priced them identically.
    expect(bestInfluencer.utility).toBeLessThan(spare.utility);
  });

  test('explains the forfeited influence attempt, not just a flat tap', () => {
    const bestInfluencer = find(evaluations, isSupport('p2-109'))!;
    const spare = find(evaluations, isSupport('p2-98'))!;
    expect(collectTunables(bestInfluencer.rationale).has('tapTempoCost')).toBe(true);
    expect(JSON.stringify(bestInfluencer.rationale)).toContain('influence attempt forfeited');
    expect(JSON.stringify(spare.rationale)).not.toContain('influence attempt forfeited');
  });
});

describe('explanations', () => {
  test('name every constant they used', () => {
    for (const evaluation of rank('combat/first-strike-resolution')) {
      const named = collectTunables(evaluation.rationale);
      expect(named.has('tapTempoCost')).toBe(true);
      expect(named.has('woundTempoCost')).toBe(true);
      expect(named.has('eliminationTempoCost')).toBe(true);
    }
  });

  test('declare what the module does not model', () => {
    for (const evaluation of rank('combat/first-strike-resolution')) {
      expect(evaluation.assumptions).toContain('the attacker plays no cards into this combat');
    }
  });

  test('report the outcome distribution the calibration harness checks', () => {
    const tap = find(rank('combat/two-strike-attack'), isResolve(true))!;
    expect(tap.outcomes.length).toBeGreaterThan(0);
    for (const outcome of tap.outcomes) {
      expect(outcome.p).toBeGreaterThan(0);
      expect(outcome.label.length).toBeGreaterThan(0);
    }
  });
});

describe('kill marshalling points', () => {
  test('are discounted while other strikes are still unresolved', () => {
    // two-strike-attack: defeating this strike unlocks the points but does not
    // bank them, which is what stops a single parry reading as income.
    const evaluation = find(rank('combat/two-strike-attack'), isResolve(true))!;
    const defeated = evaluation.outcomes.find(o => o.label.includes('strike defeated'));
    expect(defeated?.label).not.toContain('attack beaten');
  });
});

describe('cancelling a strike after assignment', () => {
  // Bug report: facing Assassin (tw-8), which assigns all 3 of its strikes to
  // one character up front, the AI never used cancel-by-tap across three
  // separate opportunities and instead tapped a companion to support the
  // final strike — which still left the struck character exposed to a wound.
  // Root cause: the module only routed cancel-by-tap, cancel-attack and
  // halve-strikes through `evaluateAttackWindow` while `!hasCurrentStrike`,
  // but a multi-attack creature that pre-assigns every strike makes
  // `hasCurrentStrike` true for the whole cancel-by-tap sub-phase, so those
  // candidates fell through to the switch, where they are unowned and
  // silently dropped from the ranking (CRF 22 explicitly allows cancelling
  // by tap even after strikes are assigned and after facing another attack).
  const evaluations = rank('combat/assassin-cancel-by-tap-after-assignment');
  const isCancelByTap = (characterId: string) => (action: GameAction): boolean =>
    action.type === 'cancel-by-tap'
    && (action as unknown as { characterId?: string }).characterId === characterId;

  test('claims cancel-by-tap once strikes are already assigned to a target', () => {
    const cancel = find(evaluations, isCancelByTap('p2-103'));
    expect(cancel).toBeDefined();
  });

  test('a cancelled strike forfeits the kill: the cancel never banks the attack', () => {
    // A cancelled strike is not a defeated one (`combat-finalize.ts` awards
    // the kill only when every assigned strike succeeded), so the branches
    // after a cancel-by-tap must not carry the "attack beaten" credit that
    // facing the strikes could earn. The exact-lookahead oracle
    // (`oracle.test.ts`) is what decides whether cancelling is *preferred*.
    const cancel = find(evaluations, isCancelByTap('p2-103'))!;
    expect(cancel.outcomes.some(o => o.label.includes('attack beaten'))).toBe(false);
    const declined = find(evaluations, a => a.type === 'pass')!;
    expect(declined).toBeDefined();
  });
});

describe('declining Slayer\'s cancel-by-tap', () => {
  // Slayer (tw-89): two one-strike attacks, both pre-assigned to Orc Tracker.
  // Declining the cancel means both are rolled against him, the second as the
  // first left him; the walk used to read the second as an excess −1 and
  // priced the pass as one strike, so the AI kept the tap a human spent
  // (mwa9yq5y-7hf72s seq 337).
  const evaluations = rank('combat/slayer-cancel-by-tap');

  test('faces both strikes on the one character', () => {
    const declined = find(evaluations, a => a.type === 'pass')!;
    expect(declined.outcomes.some(o => o.label.split('; ').length === 2
      && o.label.split('; ').every(part => part.startsWith('Orc Tracker')))).toBe(true);
    expect(declined.outcomes.some(o => o.label.includes('Orc Veteran'))).toBe(false);
  });

  test('so the cancel ranks above taking the attack', () => {
    const declined = find(evaluations, a => a.type === 'pass')!;
    const cancel = find(evaluations, a => a.type === 'cancel-by-tap')!;
    expect(cancel.utility).toBeGreaterThan(declined.utility);
  });
});

describe('choosing which strike resolves next', () => {
  test('every candidate is scored — the decision is claimed, not just owned', () => {
    // At this step there is deliberately no *current* strike: picking one is
    // the decision. The module used to handle ordering only inside the
    // strike-window switch, which that branch never reaches, so it claimed the
    // decision and then declined every candidate on it — 124 times in three
    // self-play games, and indistinguishable in `coverage` from an action type
    // nobody owns.
    const scenario = loadScenario('combat/choose-strike-order');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const ordering = legalActions.filter(a => a.type === 'choose-strike-order');
    expect(ordering.length).toBeGreaterThan(1);

    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    expect(combatModule.claims!(context)).toBe(true);
    for (const action of ordering) {
      expect(combatModule.evaluate(action, context)).not.toBeNull();
    }
  });

  test('it names the character facing each strike, not the strike index', () => {
    const scenario = loadScenario('combat/choose-strike-order');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const first = legalActions.find(a => a.type === 'choose-strike-order')!;
    const evaluation = combatModule.evaluate(first, context)!;
    // The action's own `characterId` is documented as informational and the
    // engine may omit it; the authority is `strikeIndex` into the assignments.
    expect(evaluation.outcomes[0].label).not.toMatch(/^p\d+-\d+/);
  });
});

describe('the defender\'s own assignment window', () => {
  // A six-strike attack on a two-character company, one strike already
  // assigned, the defender still holding the assignment for the other five.
  const SCENARIO = 'combat/mid-assignment-window';

  test('prices the whole attack, not just the strikes handed out so far', () => {
    // Nothing has resolved while the attack is still being assigned, so all six
    // strikes are still to come. Counting the assignments made instead read
    // this as a one-strike attack — and the decision is precisely about the
    // five strikes that are *not* in that count.
    const context = contextFor(SCENARIO);
    const combat = context.view.combat!;
    expect(combat.strikesTotal).toBe(6);
    expect(combat.strikeAssignments).toHaveLength(1);
    const evaluation = combatModule.evaluate(
      context.legalActions.find(a => a.type === 'assign-strike')!, context)!;
    expect(leavesOf(evaluation).find(l => l.label === 'strikes faced')?.value).toBe(6);
  });

  test('the strikes already assigned stay on the characters they were given to', () => {
    const context = contextFor(SCENARIO);
    const assigned = context.view.combat!.strikeAssignments[0].characterId;
    const evaluation = combatModule.evaluate(
      context.legalActions.find(a => a.type === 'assign-strike')!, context)!;
    const opening = leavesOf(evaluation).filter(l => l.label.startsWith('strike 1 →'));
    expect(opening).toHaveLength(1);
    // The projection names the character, so the settled strike is identified
    // by not being the one this candidate is assigning.
    const target = (context.legalActions.find(a => a.type === 'assign-strike') as unknown as
      { characterId: string }).characterId;
    expect(target).not.toBe(assigned);
    expect(opening[0].label).not.toContain(target);
  });

  test('passing is worse than assigning, because the attacker assigns what is left', () => {
    // `handleCombatPass`: "Defender passed — n strike(s) remaining, attacker
    // assigns". Pricing that as the attack the defence would have arranged for
    // itself made passing weakly dominant by construction — the sequence
    // answers every strike with the best remaining parrier either way, so
    // forcing one onto a named character could only score lower. On this
    // position the two came out equal to five decimal places, and across ten
    // recorded human games the AI passed 33 of the 86 assignment decisions the
    // human answered by assigning.
    const evaluations = rank(SCENARIO);
    const pass = find(evaluations, a => a.type === 'pass')!;
    const assign = find(evaluations, a => a.type === 'assign-strike')!;
    expect(assign.utility).toBeGreaterThan(pass.utility);
    expect(evaluations[0].action.type).toBe('assign-strike');
  });

  test('says out loud what it assumes the attacker would do with the assignment', () => {
    const pass = find(rank(SCENARIO), a => a.type === 'pass')!;
    expect(pass.assumptions.join(' ')).toMatch(/attacker assigning every unallocated strike/);
  });

  test('leaves the pre-assignment cancel window alone', () => {
    // Passing *there* really is "take the attack as it stands": the defender
    // keeps the assignment, so the best-parrier projection is the right one and
    // this change must not reach it.
    const context = contextFor('combat/two-strike-attack');
    const combat = context.view.combat!;
    expect(combat.assignmentPhase).not.toBe('defender');
    const pass = context.legalActions.find(a => a.type === 'pass');
    if (pass) {
      expect(combatModule.evaluate(pass, context)!.assumptions.join(' '))
        .not.toMatch(/attacker assigning every unallocated strike/);
    }
  });
});

describe('the handed-assignment off-switch', () => {
  const SCENARIO = 'combat/mid-assignment-window';

  /** The module's ranking with one tunable overridden. */
  function rankWith(scenarioId: string, pessimism: number): readonly Evaluation[] {
    const context = contextFor(scenarioId);
    return evaluateDecision([combatModule], {
      ...context,
      tunables: { ...DEFAULT_TUNABLES, handedAssignmentPessimism: pessimism },
    }).evaluations;
  }

  test('at zero it is the projection the module used to make', () => {
    // Which is what makes "was this worth anything" a gate question rather than
    // an argument: `--champion h2:all/handedAssignmentPessimism=0` is the same
    // binary with only this reading changed.
    const evaluations = rankWith(SCENARIO, 0);
    const pass = find(evaluations, a => a.type === 'pass')!;
    const assign = find(evaluations, a => a.type === 'assign-strike')!;
    expect(pass.utility).toBeCloseTo(assign.utility, 9);
  });

  test('it is monotone: the more the attacker uses it, the less passing is worth', () => {
    const utilityAt = (pessimism: number): number =>
      find(rankWith(SCENARIO, pessimism), a => a.type === 'pass')!.utility;
    expect(utilityAt(0.5)).toBeLessThan(utilityAt(0));
    expect(utilityAt(1)).toBeLessThan(utilityAt(0.5));
  });

  test('a mixture is still a distribution', () => {
    const pass = find(rankWith(SCENARIO, 0.5), a => a.type === 'pass')!;
    expect(pass.outcomes.reduce((sum, o) => sum + o.p, 0)).toBeCloseTo(1, 9);
  });
});

describe('a tie in the defender\'s assignment window', () => {
  // assign-two-strikes: a two-strike attack the defender still holds the
  // assignment for, and the shape the corpus is actually made of — the
  // attacker's pick and the defence's best parrier name the same character, so
  // the two projections agree to the last decimal. Priced on the projection
  // alone the decision is a coin flip, and half of those flips hand the
  // opponent a choice the defender could have made himself.
  const SCENARIO = 'combat/assign-two-strikes';

  /** The module's ranking with tunables overridden. */
  function rankWith(scenarioId: string, overrides: Partial<Tunables>): readonly Evaluation[] {
    const context = contextFor(scenarioId);
    return evaluateDecision([combatModule], {
      ...context,
      tunables: { ...DEFAULT_TUNABLES, ...overrides },
    }).evaluations;
  }

  test('the two projections really do coincide here', () => {
    const evaluations = rankWith(SCENARIO, { concededAssignmentTsd: 0 });
    const pass = find(evaluations, a => a.type === 'pass')!;
    const assign = find(evaluations, a => a.type === 'assign-strike')!;
    expect(pass.utility).toBeCloseTo(assign.utility, 9);
  });

  test('and the tie goes to the seat that keeps the choice', () => {
    // Not a preference invented to make the number come out: whatever the
    // attacker would do with the assignment the defence could have done to
    // itself, so the choice set passing gives away is a subset of the one it
    // keeps, and keeping it cannot come out worse.
    const evaluations = rank(SCENARIO);
    const pass = find(evaluations, a => a.type === 'pass')!;
    const assign = find(evaluations, a => a.type === 'assign-strike')!;
    expect(assign.utility).toBeGreaterThan(pass.utility);
    // The whole gap is the margin and nothing else — the two are the same
    // attack, so anything wider would be a difference the model invented.
    expect(assign.expectedTsd - pass.expectedTsd)
      .toBeCloseTo(DEFAULT_TUNABLES.concededAssignmentTsd, 9);
    expect(collectTunables(pass.rationale).has('concededAssignmentTsd')).toBe(true);
  });

  test('nothing is conceded in a window the defender is not assigning in', () => {
    // Assassin (tw-8) assigned every strike itself; what reopens is the
    // cancel-by-tap window, where passing declines to spend a tap and hands
    // over nothing.
    const ASSASSIN = 'combat/assassin-cancel-by-tap-after-assignment';
    const charged = find(rank(ASSASSIN), a => a.type === 'pass')!;
    const free = find(rankWith(ASSASSIN, { concededAssignmentTsd: 0 }), a => a.type === 'pass')!;
    expect(charged.expectedTsd).toBe(free.expectedTsd);
  });

  test('the off-switch takes the margin with the reading it belongs to', () => {
    // At `handedAssignmentPessimism=0` the model says the attacker makes no use
    // of what he was handed, so there is nothing conceded to charge for and the
    // gate compares two whole readings rather than one and a half.
    const evaluations = rankWith(SCENARIO, { handedAssignmentPessimism: 0 });
    const pass = find(evaluations, a => a.type === 'pass')!;
    const assign = find(evaluations, a => a.type === 'assign-strike')!;
    expect(pass.utility).toBeCloseTo(assign.utility, 9);
  });
});

describe('cancelling an attack costs what the action names', () => {
  // Every `cancel-attack` used to cost one flat card, so tapping Galadriel for
  // a Concealment tied tapping Frodo, and the scout was chosen at random.
  const SCENARIO = 'combat/concealment-which-scout-taps';
  const scout = (evaluation: Evaluation): string =>
    (evaluation.action as unknown as { scoutInstanceId?: string }).scoutInstanceId ?? '';

  test('charges the tap of the scout it taps', () => {
    const context = contextFor(SCENARIO);
    const cancels = context.legalActions.filter(a => a.type === 'cancel-attack')
      .map(a => combatModule.evaluate(a, context)!);
    expect(cancels.length).toBeGreaterThan(1);
    const nameOf = (id: string): string | undefined => {
      const character = context.view.self.characters[id as never];
      return (CARD_POOL[character.definitionId] as unknown as { name?: string }).name;
    };
    const galadriel = cancels.find(e => nameOf(scout(e)) === 'Galadriel')!;
    const frodo = cancels.find(e => nameOf(scout(e)) === 'Frodo')!;
    expect(galadriel.expectedTsd).toBeLessThan(frodo.expectedTsd);
    expect(leavesOf(frodo).some(l => l.label === 'taps Frodo')).toBe(true);
    // Never cheaper than the card alone.
    for (const cancel of cancels) {
      expect(cancel.expectedTsd).toBeLessThanOrEqual(-DEFAULT_TUNABLES.provisionalCardPrice);
    }
  });
});

describe('weakening an attack before it is assigned', () => {
  // `modify-attack` had no owner, so the defence never tapped a Black Arrow
  // (-1 prowess and body on one attack) or played a Vanish in Sunlight! —
  // which the human, in recorded game mu7dqqli-hsmh3m, did first against an
  // 11-prowess troll.
  const SCENARIO = 'combat/black-arrow-weakens-attack';
  const isModify = (action: GameAction): boolean => action.type === 'modify-attack';

  test('is priced as facing the weaker attack, less the tap', () => {
    const evaluations = rank(SCENARIO);
    const modify = find(evaluations, isModify);
    expect(modify).toBeDefined();
    const leaves = leavesOf(modify!);
    expect(leaves.find(l => l.label === 'prowess')?.value).toBe(-1);
    expect(leaves.find(l => l.label === 'what it costs')?.value).toBe(DEFAULT_TUNABLES.tapTempoCost);
  });

  test('is the best thing to do against the troll', () => {
    expect(isModify(rank(SCENARIO)[0].action)).toBe(true);
  });

  test('declines a modifier shape it does not read', () => {
    const context = contextFor(SCENARIO);
    const modify = context.legalActions.find(isModify)!;
    const bearer = (modify as unknown as { characterInstanceId: string }).characterInstanceId;
    const item = context.view.self.characters[bearer as never].items
      .find(i => i.instanceId === (modify as unknown as { cardInstanceId: string }).cardInstanceId)!;
    const computed = {
      ...context,
      cardPool: {
        ...context.cardPool,
        [item.definitionId]: {
          ...context.cardPool[item.definitionId],
          effects: [{ type: 'modify-attack', cost: { tap: 'self' }, prowessModifierExpr: 'x' }],
        },
      },
    } as unknown as ModuleContext;
    expect(combatModule.evaluate(modify, computed)).toBeNull();
  });
});

describe('cancelling a strike with a card the target carries', () => {
  // `cancel-strike` had no owner, so the decision was only partly covered and
  // the defence faced a 12-prowess Barrow-wight untapped at prowess 6 instead
  // of tapping the Troll-chief's Shadow-cloak (game mvdparjz-nnjb3o, turn 4).
  const SCENARIO = 'combat/shadow-cloak-cancels-barrow-wight';
  const isCancel = (action: GameAction): boolean => action.type === 'cancel-strike';

  test('covers the whole decision', () => {
    const context = contextFor(SCENARIO);
    expect(context.legalActions.some(isCancel)).toBe(true);
    expect(evaluateDecision([combatModule], context).complete).toBe(true);
  });

  test('is priced at the tap alone', () => {
    const cancel = find(rank(SCENARIO), isCancel);
    expect(cancel).toBeDefined();
    expect(cancel!.expectedTsd).toBeCloseTo(-DEFAULT_TUNABLES.tapTempoCost);
  });

  test('is the best thing to do against the Barrow-wight', () => {
    expect(isCancel(rank(SCENARIO)[0].action)).toBe(true);
  });
});

describe('a company-combat-boost event in the assignment window', () => {
  // The Dwarves Are upon You! had no owner, so the assignment window fell back
  // whole and the agent assigned where the human boosted every Dwarf first
  // (game mvjum705-ua2jlu, seq 141: five strikes at prowess 7).
  const SCENARIO = 'combat/dwarves-are-upon-you-boost';
  const isBoost = (action: GameAction): boolean => action.type === 'play-short-event';

  test('covers the whole decision', () => {
    const context = contextFor(SCENARIO);
    expect(context.legalActions.some(isBoost)).toBe(true);
    expect(evaluateDecision([combatModule], context).complete).toBe(true);
  });

  test('beats assigning without it', () => {
    expect(isBoost(rank(SCENARIO)[0].action)).toBe(true);
  });

  test('leaves short events it cannot read to their own module', () => {
    const context = contextFor(SCENARIO);
    const unreadable = { type: 'play-short-event', player: context.view.self.id, cardInstanceId: 'not-in-hand' } as unknown as GameAction;
    expect(combatModule.claimsAction!(unreadable, context)).toBe(false);
  });
});

describe('boosting a strike with an item the target carries', () => {
  // `tap-item-for-strike` had no owner, so the whole strike fell back and the
  // agent faced it bare where the human tapped Shield of Iron-bound Ash for +1
  // (game mvo7l3ak-pot1ur, seq 894: need 4 with the Shield, 5 without).
  const SCENARIO = 'combat/shield-of-iron-bound-ash-boosts-strike';
  const isShield = (action: GameAction): boolean => action.type === 'tap-item-for-strike';

  test('covers the whole decision', () => {
    const context = contextFor(SCENARIO);
    expect(context.legalActions.some(isShield)).toBe(true);
    expect(evaluateDecision([combatModule], context).complete).toBe(true);
  });

  test('charges the item tap', () => {
    const shield = find(rank(SCENARIO), isShield);
    expect(shield).toBeDefined();
    expect(leavesOf(shield!).some(l => l.label === 'item spent' && l.value === DEFAULT_TUNABLES.tapTempoCost)).toBe(true);
  });

  test('is the best thing to do against the strike', () => {
    expect(isShield(rank(SCENARIO)[0].action)).toBe(true);
  });
});

describe('an ally that may not be attacked', () => {
  // Game mwk7rt81-7bhvnu, turn 12: six strikes against a company of three
  // characters, one controlling Great Bats ("may not be attacked"). The engine
  // offers only the characters; the projection of the attacker's assignment
  // used to aim its first strike at the bats, which made handing the
  // assignment over look as safe as keeping it, and the AI passed.
  const SCENARIO = 'combat/attacker-assigns-past-unattackable-ally';

  test('is never projected to face a strike when the attacker assigns', () => {
    const context = contextFor(SCENARIO);
    const evaluation = combatModule.evaluate(
      context.legalActions.find(a => a.type === 'pass')!, context)!;
    const strikes = leavesOf(evaluation).filter(l => /^strike \d+ →/.test(l.label));
    expect(strikes.length).toBeGreaterThan(0);
    for (const strike of strikes) expect(strike.label).not.toContain('Great Bats');
  });

  test('so the defender keeps the assignment rather than handing it over', () => {
    const context = contextFor(SCENARIO);
    const evaluations = evaluateDecision([combatModule], context).evaluations;
    expect(evaluations[0].action.type).toBe('assign-strike');
  });
});

describe('the only character a strike can go to', () => {
  // Game mwd349zu-hn5s33: one strike, Óin the only target, and a committed
  // plan to play Iron Hill Dwarves with his company. The attacker could only
  // have given the strike to Óin as well, so passing changed nothing but who
  // chose — and the whole agent passed, because the plan layer read
  // *assigning* the strike as spending Óin's tap and charged it the plan.
  test('the whole agent assigns it rather than handing the choice over', () => {
    const context = contextFor('combat/lone-target-with-committed-plan');
    const decision = createHeuristic2Agent().chooseAction({
      view: context.view,
      cardPool: context.cardPool,
      legalActions: context.legalActions,
      evaluated: context.view.legalActions,
      random: () => 0.5,
    } as unknown as AgentContext);
    expect(decision.action.type).toBe('assign-strike');
  });
});

describe('a strike the target can cancel with his own item', () => {
  // mxvqw4l2-bwc1gb seq 119: a Giant (prowess 13, one strike) keyed to
  // Wilderness against Balin, Anborn, Bard Bowman, Galdor and Bergil. Balin
  // wears an untapped Elven Cloak, which taps to cancel exactly this strike.
  // The sequence model only knew company-mate cancels (Fatty Bolger), so it
  // priced every target as a roll needing 10+ to 12+ and handed the strike to
  // Galdor, who was wounded; Balin would have cancelled it for a tapped cloak.
  const SCENARIO = 'combat/elven-cloak-cancels-giant';
  const BALIN = 'p2-198';

  test('assigns the strike to the character whose Elven Cloak cancels it', () => {
    const evaluations = rank(SCENARIO);
    expect(evaluations[0].action.type).toBe('assign-strike');
    expect((evaluations[0].action as unknown as { characterId: string }).characterId).toBe(BALIN);
  });

  test('explains the assignment as a cancel, not a roll', () => {
    const balin = find(rank(SCENARIO), a => a.type === 'assign-strike'
      && (a as unknown as { characterId: string }).characterId === BALIN)!;
    expect(balin.outcomes.some(o => /Elven Cloak cancels the strike on Balin/.test(o.label))).toBe(true);
  });
});

describe('Assassin: cancelling two attacks against a tapped Radagast (my7rxgcv-4ujrim)', () => {
  // Assassin (tw-8) pre-assigns all three strikes to the tapped Radagast. The
  // AI passed all three cancel-by-tap windows (seqs 818, 823, 827) and the last
  // strike wounded him. The plan is to cancel two attacks, tapping the
  // characters worth least untapped, and face the one that is left.
  const isCancel = (characterId: string) => (action: GameAction): boolean =>
    action.type === 'cancel-by-tap'
    && (action as unknown as { characterId?: string }).characterId === characterId;
  const nameToId = (scenarioId: string, definitionId: string): string => {
    const view = contextFor(scenarioId).view;
    return Object.values(view.self.characters).find(c => c.definitionId === definitionId)!.instanceId;
  };
  const A = 'combat/assassin-cancel-two-radagast';
  const B = 'combat/assassin-cancel-two-radagast-after-one';

  test('scenario A: the engine offers cancel-by-tap for the four untapped companions', () => {
    const offered = contextFor(A).legalActions
      .filter(a => a.type === 'cancel-by-tap')
      .map(a => (a as unknown as { characterId: string }).characterId)
      .sort();
    const expected = ['tw-126', 'tw-159', 'tw-168', 'tw-162'].map(d => nameToId(A, d)).sort();
    expect(offered).toEqual(expected);
  });

  test('scenario A: tapping Halbarad is ranked first and above passing', () => {
    const evaluations = rank(A);
    const halbarad = find(evaluations, isCancel(nameToId(A, 'tw-162')))!;
    const pass = find(evaluations, a => a.type === 'pass')!;
    expect(evaluations[0]).toBe(halbarad);
    expect(halbarad.utility).toBeGreaterThan(pass.utility);
  });

  test('scenario A: Halbarad outranks the Beorn, Gimli and Legolas cancels', () => {
    const evaluations = rank(A);
    const halbarad = find(evaluations, isCancel(nameToId(A, 'tw-162')))!;
    for (const definitionId of ['tw-126', 'tw-159', 'tw-168']) {
      const other = find(evaluations, isCancel(nameToId(A, definitionId)))!;
      expect(halbarad.utility).toBeGreaterThan(other.utility);
    }
  });

  test('scenario A: the Halbarad rationale plans two cancels and faces one strike', () => {
    const halbarad = find(rank(A), isCancel(nameToId(A, 'tw-162')))!;
    const leaves = leavesOf(halbarad);
    expect(leaves.find(l => l.label === 'cancels planned')?.value).toBe(2);
    expect(leaves.find(l => l.label === 'strikes faced')?.value).toBe(1);
  });

  test('scenario B: Halbarad outranks passing and Legolas', () => {
    const evaluations = rank(B);
    const halbarad = find(evaluations, isCancel(nameToId(B, 'tw-162')))!;
    const legolas = find(evaluations, isCancel(nameToId(B, 'tw-168')))!;
    const pass = find(evaluations, a => a.type === 'pass')!;
    expect(halbarad.utility).toBeGreaterThan(pass.utility);
    expect(halbarad.utility).toBeGreaterThan(legolas.utility);
  });

  test('scenario B: passing is priced against the 2 strikes that are left', () => {
    const pass = find(rank(B), a => a.type === 'pass')!;
    expect(leavesOf(pass).find(l => l.label === 'strikes faced')?.value).toBe(2);
  });
});

describe('attackStillDefeatable', () => {
  const combat = contextFor('combat/assassin-cancel-by-tap-after-assignment').view.combat!;

  test('is true for an uncancelled attack whose strikes are all unresolved', () => {
    expect(attackStillDefeatable(combat)).toBe(true);
  });

  test('is false once an attack was cancelled', () => {
    expect(attackStillDefeatable({ ...combat, anyAttackCanceled: true })).toBe(false);
  });
});
