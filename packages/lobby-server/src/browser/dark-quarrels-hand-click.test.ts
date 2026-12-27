/**
 * @module dark-quarrels-hand-click.test
 *
 * Regression test for bug report 6e69826487f0b95a (game mxtnx9ht-lrwu6c,
 * seq 735, turn 11 site phase): an Orc automatic attack faced the company
 * while Gates of Morning was in play. The engine offered both `cancel-attack`
 * and `halve-strikes` for Dark Quarrels (tw-207) in hand, but the hand
 * renderer's combat-attack-event branch shadowed the cancel, so clicking the
 * card always halved the strikes and the attack could not be canceled.
 *
 * `combatAttackEventChoices` now lists the cancel alongside the halving.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import type { CardInstanceId, GameAction } from '@meccg/shared';
import { combatAttackEventChoices, handCardActions } from './render-hand.js';

const DARK_QUARRELS = 'p1-14' as CardInstanceId;

const legalActions: GameAction[] = [
  { type: 'cancel-attack', player: 'p1', cardInstanceId: DARK_QUARRELS } as GameAction,
  { type: 'halve-strikes', player: 'p1', cardInstanceId: DARK_QUARRELS } as GameAction,
  { type: 'pass', player: 'p1' } as GameAction,
];

describe('Dark Quarrels (tw-207) hand click', () => {
  test('offers both cancel-attack and halve-strikes as choices', () => {
    const actions = handCardActions(DARK_QUARRELS, legalActions, {});
    expect(actions.combatAttackEvent).not.toBeNull();
    const choices = combatAttackEventChoices(actions.combatAttackEvent, actions.cancelAttack);
    expect(choices.map(c => c.action.type)).toEqual(['cancel-attack', 'halve-strikes']);
  });

  test('a halve-only card still has a single direct choice', () => {
    const halveOnly = legalActions.filter(a => a.type !== 'cancel-attack');
    const actions = handCardActions(DARK_QUARRELS, halveOnly, {});
    const choices = combatAttackEventChoices(actions.combatAttackEvent, actions.cancelAttack);
    expect(choices.map(c => c.action.type)).toEqual(['halve-strikes']);
  });
});
