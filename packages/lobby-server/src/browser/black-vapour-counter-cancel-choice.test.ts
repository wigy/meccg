/**
 * @module black-vapour-counter-cancel-choice.test
 *
 * Regression test for bug report 9c826ef5fa61c894 (game mxll0sp6-fclixh,
 * seq 595): Shelob's Brood attacked Alatar's company and the defender
 * declared Many Turns and Doublings (td-132) to cancel it. The engine offered
 * the hazard player a `counter-cancel-roll` action for Black Vapour (ba-14)
 * in hand, but `handCardActions` had no group for counter-cancel actions, so
 * the card rendered as unplayable and could not be used.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import type { CardDefinition, CardInstanceId, GameAction } from '@meccg/shared';
import { counterCancelChoices, handCardActions } from './render-hand.js';

const BLACK_VAPOUR = 'p1-63' as CardInstanceId;
const MANY_TURNS = 'p2-16' as CardInstanceId;

const cardPool: Readonly<Record<string, CardDefinition>> = {};

const counterRoll: GameAction = {
  type: 'counter-cancel-roll',
  player: 'p1',
  cardInstanceId: BLACK_VAPOUR,
  targetInstanceId: MANY_TURNS,
} as GameAction;

const plusProwess: GameAction = {
  type: 'modify-attack',
  player: 'p1',
  cardInstanceId: BLACK_VAPOUR,
} as GameAction;

const nameOf = (id: CardInstanceId): string => (id === MANY_TURNS ? 'Many Turns and Doublings' : id as string);

describe('Black Vapour can counter Many Turns and Doublings from hand', () => {
  test('handCardActions groups the counter-cancel-roll action for the hand card', () => {
    const pass: GameAction = { type: 'pass-chain-priority', player: 'p1' } as GameAction;
    const groups = handCardActions(BLACK_VAPOUR, [counterRoll, pass], cardPool);
    expect(groups.counterCancel).toEqual([counterRoll]);
  });

  test('menu names the canceling card and keeps the modify-attack alternative', () => {
    const choices = counterCancelChoices([counterRoll], [plusProwess], nameOf);
    expect(choices.map(c => c.action)).toEqual([counterRoll, plusProwess]);
    expect(choices[0].label).toContain('Many Turns and Doublings');
  });
});
