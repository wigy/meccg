/**
 * @module auto-pass-game-over-exclusion.test
 *
 * Regression test for bug report 6575bb9978749a2e ("Can not see the final
 * points result (it was too fast to see)", game mx9ch6we-xn1pzu, stateSeq
 * 900). With the auto-pass toggle on, the game-over state offers `finished`
 * as the player's only viable action, so the client fired it 1.5s after the
 * scoring table appeared. Sending `finished` disconnects to the lobby, so the
 * final score vanished before it could be read.
 *
 * `getAutoPassAction` now never fires `finished`; leaving the game-over
 * screen is always the player's own click.
 */

import './test-dom-bootstrap.js'; // must precede browser-module imports (load-time window access)
import { describe, test, expect } from 'vitest';
import type { EvaluatedAction, PlayerId } from '@meccg/shared';
import { getAutoPassAction } from './game-connection.js';

const PLAYER = 'p1' as PlayerId;

describe('auto-pass leaves the game-over screen to the player', () => {
  test('does not fire finished when it is the only viable action', () => {
    const legalActions: EvaluatedAction[] = [
      { action: { type: 'finished', player: PLAYER }, viable: true },
      { action: { type: 'concede', player: PLAYER }, viable: true },
    ];

    expect(getAutoPassAction(legalActions)).toBeNull();
  });
});
