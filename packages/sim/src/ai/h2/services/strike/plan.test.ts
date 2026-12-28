/**
 * @module ai/h2/services/strike/plan.test
 *
 * The minimal setup: no hands, no cards in play, a bare company against a
 * featureless creature. Every expectation is hand-counted in 36ths.
 */

import { describe, test, expect } from 'vitest';
import { CardStatus } from '@meccg/shared';
import type { CardDefinition, CardInstanceId } from '@meccg/shared';
import { NO_ABILITIES } from './ability.js';
import type { StrikeTarget } from './prowess.js';
import type { AttackProfile } from './sequence.js';
import {
  EXHAUSTIVE_PLAN_BUDGET,
  attacksOutcomes,
  bestPlan,
  defencePlanCount,
  pAtLeastUntapped,
  pKill,
  probability,
  untappedDistribution,
} from './plan.js';

const cardPool = { hero: { body: 9 } as unknown as CardDefinition };

const aragorn: StrikeTarget = {
  instanceId: 'p1-1' as CardInstanceId,
  definitionId: 'hero',
  name: 'A',
  prowess: 5,
  status: CardStatus.Untapped,
  isAlly: false,
  abilities: NO_ABILITIES,
};
const boromir: StrikeTarget = { ...aragorn, instanceId: 'p1-2' as CardInstanceId, name: 'B' };

/** A plain Orc: one strike at prowess 9, no body. */
const orc: AttackProfile = { strikeProwess: 9, strikes: 1, creatureBody: null, detainment: false, bodyCheckModifier: 0 };

describe('one prowess-5 character against a prowess-9 strike', () => {
  test('tapping to fight maximises the kill: wins on 5+', () => {
    const { plan, outcomes } = bestPlan([aragorn], orc, cardPool, pKill);
    expect(plan.assignments[0].mode).toBe('fight');
    expect(pKill(outcomes)).toBeCloseTo(30 / 36, 12);
    expect(pAtLeastUntapped(1)(outcomes)).toBe(0);
  });

  test('staying untapped keeps the tap on 7+ (a 7 ties and still stays up)', () => {
    const { plan, outcomes } = bestPlan([aragorn], orc, cardPool, pAtLeastUntapped(1));
    expect(plan.assignments[0].mode).toBe('stay-untapped');
    expect(pAtLeastUntapped(1)(outcomes)).toBeCloseTo(21 / 36, 12);
    expect(pKill(outcomes)).toBeCloseTo(15 / 36, 12);
    // Wounded on 6 or less, then eliminated when the body check beats 9.
    expect(probability(outcomes, o => o.fates['p1-1'] === 'eliminated')).toBeCloseTo((15 / 36) * (6 / 36), 12);
  });

  test('the distribution sums to 1', () => {
    const { outcomes } = bestPlan([aragorn], orc, cardPool, pAtLeastUntapped(1));
    expect(untappedDistribution(outcomes).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });
});

describe('two prowess-5 characters against one strike', () => {
  test('for the kill, the spare character supports: wins on 4+', () => {
    const { plan, outcomes } = bestPlan([aragorn, boromir], orc, cardPool, pKill);
    expect(plan.assignments[0].supporters).toHaveLength(1);
    expect(pKill(outcomes)).toBeCloseTo(33 / 36, 12);
  });

  test('keeping one tap is free: the spare character simply sits out', () => {
    const { outcomes } = bestPlan([aragorn, boromir], orc, cardPool, pAtLeastUntapped(1));
    expect(pAtLeastUntapped(1)(outcomes)).toBeCloseTo(1, 12);
  });

  test('keeping both taps means facing at −3 with no support', () => {
    const { plan, outcomes } = bestPlan([aragorn, boromir], orc, cardPool, pAtLeastUntapped(2));
    expect(plan.assignments[0]).toMatchObject({ mode: 'stay-untapped', supporters: [] });
    expect(pAtLeastUntapped(2)(outcomes)).toBeCloseTo(21 / 36, 12);
  });
});

describe('excess strikes', () => {
  test('three strikes on one character: the two excess are −2, so the kill needs 7+', () => {
    const { outcomes } = bestPlan([aragorn], { ...orc, strikes: 3 }, cardPool, pKill);
    expect(pKill(outcomes)).toBeCloseTo(21 / 36, 12);
  });
});

describe('a large company stays within the plan budget', () => {
  // Game my75cn8o-vbz2wg, turn 7: AI-Modular's seven untapped characters
  // priced sites guarded by four-strike attacks. The exhaustive support search
  // was 35 · 16 · 5³ = 70 000 plans per attack, re-run for every reachable
  // condition of the company, and the organization decision took minutes.
  const company: StrikeTarget[] = Array.from({ length: 7 }, (_, i) => ({
    ...aragorn,
    instanceId: `p2-${i}` as CardInstanceId,
    name: `C${i}`,
  }));
  const fourStrikes: AttackProfile = { ...orc, strikes: 4, strikeProwess: 8 };

  test('the exhaustive plan space is over budget', () => {
    expect(defencePlanCount(company, fourStrikes)).toBe(70_000);
    expect(defencePlanCount(company, fourStrikes)).toBeGreaterThan(EXHAUSTIVE_PLAN_BUDGET);
  });

  test('supporters are still placed, and quickly, across several attacks', () => {
    const start = Date.now();
    const { plan, outcomes } = bestPlan(company, fourStrikes, cardPool, pKill);
    expect(plan.assignments).toHaveLength(4);
    expect(plan.assignments.flatMap(a => a.supporters)).toHaveLength(3);
    expect(probability(outcomes, () => true)).toBeCloseTo(1, 12);

    const chained = attacksOutcomes(company, [fourStrikes, { ...fourStrikes, strikes: 3, strikeProwess: 9 }], cardPool, pKill);
    expect(probability(chained, () => true)).toBeCloseTo(1, 12);
    expect(Date.now() - start).toBeLessThan(10_000);
  });
});
