/**
 * @module combat-dodge-strike-action.test
 *
 * Regression test for bug report "Great Shield of Rohan not highlighted to
 * tap" (game mxv0nlzs-9l16k8, seq 633): Glorfindel II faced the Isle of the
 * Ulond Dragon strike and the engine offered a `dodge-strike` action for his
 * Great-shield of Rohan, but the combat view never wired a click handler for
 * `dodge-strike` items, so the shield was not highlighted and could not be
 * tapped. This asserts the lookup now used to gate that handler resolves the
 * action for the shield's own instance ID and not for its bearer.
 */

import { describe, test, expect } from 'vitest';
import type { DodgeStrikeAction, CardInstanceId, PlayerId } from '@meccg/shared';
import { resolveDodgeStrikeAction } from './combat-dodge-strike-action.js';

const SHIELD_INSTANCE_ID = 'p1-5' as CardInstanceId;
const GLORFINDEL_INSTANCE_ID = 'p1-157' as CardInstanceId;

const SHIELD_ACTION: DodgeStrikeAction = {
  type: 'dodge-strike',
  player: 'p1' as PlayerId,
  cardInstanceId: SHIELD_INSTANCE_ID,
  characterInstanceId: GLORFINDEL_INSTANCE_ID,
  need: 7,
  explanation: 'Great-shield of Rohan: need 7+ (prowess 8 vs 14)',
};

describe('resolveDodgeStrikeAction', () => {
  test('resolves the action for the Great-shield of Rohan item', () => {
    expect(resolveDodgeStrikeAction([SHIELD_ACTION], SHIELD_INSTANCE_ID as string)).toBe(SHIELD_ACTION);
  });

  test('does not resolve for the bearer (Glorfindel II) himself', () => {
    expect(resolveDodgeStrikeAction([SHIELD_ACTION], GLORFINDEL_INSTANCE_ID as string)).toBeUndefined();
  });

  test('resolves nothing when no dodge-strike action is offered', () => {
    expect(resolveDodgeStrikeAction([], SHIELD_INSTANCE_ID as string)).toBeUndefined();
  });
});
