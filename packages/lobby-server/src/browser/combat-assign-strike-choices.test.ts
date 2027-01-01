/**
 * @module combat-assign-strike-choices.test
 *
 * Regression test for bug report "Horn of defiance" (game mwuddq0a-5zih58,
 * seq 1188–1192): the engine offered Glorfindel II (bearer of Horn of
 * Defiance, td-183) both a plain `assign-strike` and an `allStrikes`
 * variant, but clicking him in the combat view always dispatched the plain
 * one, so the player could never choose to face all strikes.
 */

import { describe, test, expect } from 'vitest';
import type { AssignStrikeAction, CardInstanceId, PlayerId } from '@meccg/shared';
import { assignStrikeChoices } from './combat-assign-strike-choices.js';

const P1 = 'p1' as PlayerId;
const GLORFINDEL = 'p1-125' as CardInstanceId;
const WACHO = 'p1-132' as CardInstanceId;

const PLAIN: AssignStrikeAction = { type: 'assign-strike', player: P1, characterId: GLORFINDEL, tapped: false };
const ALL_STRIKES: AssignStrikeAction = { type: 'assign-strike', player: P1, characterId: GLORFINDEL, tapped: false, allStrikes: true };
const OTHER: AssignStrikeAction = { type: 'assign-strike', player: P1, characterId: WACHO, tapped: false };

describe('assignStrikeChoices', () => {
  test('offers both plain and face-all-strikes choices for the Horn of Defiance bearer', () => {
    const choices = assignStrikeChoices([PLAIN, ALL_STRIKES, OTHER], GLORFINDEL as string);
    expect(choices.map(c => c.action)).toEqual([PLAIN, ALL_STRIKES]);
    expect(choices.map(c => c.label)).toEqual(['Assign strike', 'Face all strikes']);
  });

  test('offers a single choice for a character with only a plain assignment', () => {
    const choices = assignStrikeChoices([PLAIN, ALL_STRIKES, OTHER], WACHO as string);
    expect(choices.map(c => c.action)).toEqual([OTHER]);
  });
});
