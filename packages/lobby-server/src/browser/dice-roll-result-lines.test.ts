/**
 * @module dice-roll-result-lines.test
 *
 * Feature request "Dice Roll Results": rolls in the game log panel are opened
 * by a `── <label> ──` header line, and strike rolls / body checks end with a
 * short coloured result line read from the effect's `breakdown.outcome`. The
 * result is told from the side of the character or creature in the header,
 * the same for both players.
 */

import { describe, test, expect } from 'vitest';
import type { DiceRollEffect } from '@meccg/shared';
import {
  diceRollHeader, diceRollResult, diceRollLogEntries, diceRollNotification,
} from './dice-roll-log.js';

const STRIKE_ROLL: DiceRollEffect = {
  effect: 'dice-roll',
  playerName: 'Alice',
  die1: 3,
  die2: 4,
  label: 'Strike: Beorn',
  total: 15,
  breakdown: {
    character: [{ label: 'base', value: 7 }, { label: 'Horn of Anor', value: 1 }],
    opponent: [{ label: 'prowess', value: 10 }],
    need: 3,
    outcome: 'success',
  },
};

const BODY_CHECK: DiceRollEffect = {
  effect: 'dice-roll',
  playerName: 'Bob',
  die1: 5,
  die2: 4,
  label: 'Body check: Beorn',
  breakdown: {
    character: [],
    opponent: [{ label: 'body', value: 8 }],
    outcome: 'eliminated',
  },
};

const CORRUPTION_CHECK: DiceRollEffect = {
  effect: 'dice-roll',
  playerName: 'Alice',
  die1: 2,
  die2: 6,
  label: 'Corruption check: Frodo',
};

describe('diceRollHeader', () => {
  test('names the roll between rule marks', () => {
    expect(diceRollHeader(STRIKE_ROLL)).toBe('── Strike: Beorn ──');
  });

  test('strips card markers from the label', () => {
    expect(diceRollHeader({ ...STRIKE_ROLL, label: 'Strike: \x02tw-123\x02Beorn\x02' })).toBe('── Strike: Beorn ──');
  });

  test('gives no header to the discarded half of an old-format two-roll strike', () => {
    expect(diceRollHeader({ ...STRIKE_ROLL, label: 'Strike (reroll) (discarded): Beorn' })).toBeNull();
  });
});

describe('diceRollResult', () => {
  test.each([
    ['success', '✔ SUCCESS — strike defeated', 'success'],
    ['tie', 'TIE — strike ineffectual', 'neutral'],
    ['wounded', '✘ FAILURE — strike succeeds', 'failure'],
    ['eliminated', '✘ FAILURE — eliminated', 'failure'],
  ] as const)('strike roll %s', (outcome, text, tone) => {
    expect(diceRollResult({ ...STRIKE_ROLL, breakdown: { ...STRIKE_ROLL.breakdown!, outcome } })).toEqual({ text, tone });
  });

  test.each([
    ['eliminated', '✘ Body check FAILED — eliminated', 'failure'],
    ['wounded', '✔ Body check PASSED — survives', 'success'],
    ['failed', '✔ Body check PASSED — survives', 'success'],
  ] as const)('body check %s', (outcome, text, tone) => {
    expect(diceRollResult({ ...BODY_CHECK, breakdown: { ...BODY_CHECK.breakdown!, outcome } })).toEqual({ text, tone });
  });

  test('no breakdown gives no result line', () => {
    expect(diceRollResult(CORRUPTION_CHECK)).toBeNull();
  });

  test('a passed corruption check reads its result as a green SUCCESS line', () => {
    expect(diceRollResult({ ...CORRUPTION_CHECK, result: { success: true, text: '7 vs 4 CP — passed' } }))
      .toEqual({ text: '✔ SUCCESS — 7 vs 4 CP — passed', tone: 'success' });
  });

  test('a failed influence attempt reads its result as a red FAILURE line', () => {
    expect(diceRollResult({ ...CORRUPTION_CHECK, label: 'Influence: Rangers of the North', result: { success: false, text: '5 vs influence 10 — failed' } }))
      .toEqual({ text: '✘ FAILURE — 5 vs influence 10 — failed', tone: 'failure' });
  });

  test('card markers are stripped from the result text', () => {
    expect(diceRollResult({ ...CORRUPTION_CHECK, result: { success: false, text: '3 vs 4 CP — failed, \x02tw-123\x02Frodo\x02 discarded' } })?.text)
      .toBe('✘ FAILURE — 3 vs 4 CP — failed, Frodo discarded');
  });

  test('a breakdown outcome wins over a result', () => {
    expect(diceRollResult({ ...STRIKE_ROLL, result: { success: false, text: 'ignored' } }))
      .toEqual({ text: '✔ SUCCESS — strike defeated', tone: 'success' });
  });

  test('a breakdown without an outcome gives no result line', () => {
    expect(diceRollResult({ ...STRIKE_ROLL, breakdown: { ...STRIKE_ROLL.breakdown!, outcome: undefined } })).toBeNull();
  });
});

describe('diceRollLogEntries', () => {
  test('a strike roll gives header, roll line and result, in that order', () => {
    const entries = diceRollLogEntries(STRIKE_ROLL, 'Alice', 'Bob');
    expect(entries).toEqual([
      { message: '── Strike: Beorn ──', opts: { tone: 'roll-header' } },
      diceRollNotification(STRIKE_ROLL, 'Alice', 'Bob'),
      { message: '✔ SUCCESS — strike defeated', opts: { tone: 'roll-success' } },
    ]);
  });

  test('a failed body check ends with a failure line', () => {
    const entries = diceRollLogEntries(BODY_CHECK, 'Alice', 'Bob');
    expect(entries.at(-1)).toEqual({ message: '✘ Body check FAILED — eliminated', opts: { tone: 'roll-failure' } });
  });

  test('a corruption check gives header and roll line only', () => {
    expect(diceRollLogEntries(CORRUPTION_CHECK, 'Alice', 'Bob')).toEqual([
      { message: '── Corruption check: Frodo ──', opts: { tone: 'roll-header' } },
      diceRollNotification(CORRUPTION_CHECK, 'Alice', 'Bob'),
    ]);
  });

  test('a corruption check with a result ends with its result line', () => {
    const checked: DiceRollEffect = { ...CORRUPTION_CHECK, result: { success: false, text: '3 vs 4 CP — failed, Frodo eliminated' } };
    expect(diceRollLogEntries(checked, 'Alice', 'Bob')).toEqual([
      { message: '── Corruption check: Frodo ──', opts: { tone: 'roll-header' } },
      diceRollNotification(checked, 'Alice', 'Bob'),
      { message: '✘ FAILURE — 3 vs 4 CP — failed, Frodo eliminated', opts: { tone: 'roll-failure' } },
    ]);
  });

  test('a two-roll strike gives the header only', () => {
    const twoRoll: DiceRollEffect = { ...STRIKE_ROLL, label: 'Lucky Strike: Beorn', alternateRoll: { die1: 1, die2: 2 } };
    expect(diceRollLogEntries(twoRoll, 'Alice', 'Bob')).toEqual([
      { message: '── Lucky Strike: Beorn ──', opts: { tone: 'roll-header' } },
    ]);
  });
});
