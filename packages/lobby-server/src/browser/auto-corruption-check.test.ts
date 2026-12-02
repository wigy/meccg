/**
 * @module auto-corruption-check.test
 *
 * Regression for bug report a4886a38a7166660: during the Free Council every
 * character's corruption check had to be declared by hand, even checks that
 * cannot fail (e.g. Sam Gamgee needing a roll above -2). The engine now
 * flags such checks `cannotFail`, and `getAutoCorruptionCheckAction` picks
 * one out so the client declares it automatically. Checks that can fail
 * are never fired on the player's behalf.
 */

import './test-dom-bootstrap.js'; // must precede browser-module imports (load-time window access)
import { describe, test, expect } from 'vitest';
import type { CardInstanceId, CorruptionCheckAction, EvaluatedAction, PlayerId } from '@meccg/shared';
import { getAutoCorruptionCheckAction } from './game-connection.js';

const PLAYER = 'p1' as PlayerId;

function check(id: string, need: number, cannotFail?: boolean): CorruptionCheckAction {
  return {
    type: 'corruption-check',
    player: PLAYER,
    characterId: id as CardInstanceId,
    corruptionPoints: need - 1,
    corruptionModifier: 0,
    possessions: [],
    need,
    explanation: '',
    ...(cannotFail ? { cannotFail: true } : {}),
  };
}

describe('Free Council auto-declares corruption checks that cannot fail', () => {
  test('picks the flagged check among several', () => {
    const risky = check('i-1', 6);
    const safe = check('i-2', -2, true);
    const legalActions: EvaluatedAction[] = [
      { action: risky, viable: true },
      { action: safe, viable: true },
      { action: { type: 'concede', player: PLAYER }, viable: true },
    ];
    expect(getAutoCorruptionCheckAction(legalActions)).toEqual(safe);
  });

  test('leaves checks that can fail to the player', () => {
    const legalActions: EvaluatedAction[] = [
      { action: check('i-1', 6), viable: true },
      { action: { type: 'concede', player: PLAYER }, viable: true },
    ];
    expect(getAutoCorruptionCheckAction(legalActions)).toBeNull();
  });
});
