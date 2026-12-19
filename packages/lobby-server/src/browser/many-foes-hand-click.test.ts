/**
 * @module many-foes-hand-click.test
 *
 * Regression test for bug report 66ef1e33c728d760 (game mxur5qr2-v7ghcp,
 * seq 48, turn 1 movement/hazard): Lesser Spiders attacked Celeborn's company
 * and, in the pre-assignment window, the engine offered
 * `enable-multi-strike-option` for Many Foes He Fought (td-131) in hand. The
 * browser hand renderer never looked for that action type, so the card
 * rendered dimmed as unplayable and could not be clicked.
 *
 * `handCardActions().combatAttackEvent` (used by `render-hand.ts`'s per-card
 * dispatch) now surfaces it — and the same-shaped `halve-strikes` — so
 * clicking the card plays it directly on the live attack.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import type { CardInstanceId, GameAction } from '@meccg/shared';
import { handCardActions } from './render-hand.js';

const MANY_FOES = 'p1-24' as CardInstanceId;
const HALVE_CARD = 'p1-30' as CardInstanceId;
const OTHER = 'p1-5' as CardInstanceId;

const legalActions: GameAction[] = [
  { type: 'enable-multi-strike-option', player: 'p1', cardInstanceId: MANY_FOES } as GameAction,
  { type: 'halve-strikes', player: 'p1', cardInstanceId: HALVE_CARD } as GameAction,
  { type: 'pass', player: 'p1' } as GameAction,
];

describe('Many Foes He Fought (td-131) hand click', () => {
  test('surfaces the enable-multi-strike-option action for the hand card', () => {
    expect(handCardActions(MANY_FOES, legalActions, {}).combatAttackEvent).toEqual(legalActions[0]);
  });

  test('surfaces the halve-strikes action for its hand card', () => {
    expect(handCardActions(HALVE_CARD, legalActions, {}).combatAttackEvent).toEqual(legalActions[1]);
  });

  test('other hand cards get no combat-attack-event action', () => {
    expect(handCardActions(OTHER, legalActions, {}).combatAttackEvent).toBeNull();
    expect(handCardActions(null, legalActions, {}).combatAttackEvent).toBeNull();
  });
});
