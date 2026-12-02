/**
 * @module hazard-option-target-label.test
 *
 * Regression test for bug d46bc7a6cc57347d (game mx18kho4-xcdc9o, seq 1090):
 * Returned Beyond All Hope (as-35) offers one `play-hazard` choice per
 * eligible creature in the hazard player's discard pile (each carrying an
 * `optionTargetInstanceId`), but every choice was labelled just "Play hazard"
 * — the player could not tell which creature each option would return to
 * hand. Option-target choices now name the chosen card, in both the hand menu
 * and the action description.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import type { CardInstanceId, CompanyId, PlayerId, PlayHazardAction } from '@meccg/shared';
import { describeAction } from '@meccg/shared';
import type { CardDefinition, CardDefinitionId } from '@meccg/shared';
import { hazardPlayLabel } from './render-hand.js';

const RETURNED = 'p1-69' as CardInstanceId;
const CREATURE_A = 'p1-100' as CardInstanceId;
const CREATURE_B = 'p1-66' as CardInstanceId;

const pool = {
  'as-35': { id: 'as-35', name: 'Returned Beyond All Hope', cardType: 'hazard-event' },
  'le-60': { id: 'le-60', name: 'Creature Alpha', cardType: 'hazard-creature' },
  'le-70': { id: 'le-70', name: 'Creature Beta', cardType: 'hazard-creature' },
} as unknown as Readonly<Record<string, CardDefinition>>;

const defs: Record<string, string> = { [RETURNED]: 'as-35', [CREATURE_A]: 'le-60', [CREATURE_B]: 'le-70' };
const lookup = (id: CardInstanceId) => defs[id as string] as CardDefinitionId | undefined;

const recover = (creatureId: CardInstanceId): PlayHazardAction => ({
  type: 'play-hazard',
  player: 'p1' as PlayerId,
  cardInstanceId: RETURNED,
  targetCompanyId: 'company-p2-3' as CompanyId,
  optionId: 'recover-creature-from-discard',
  optionTargetInstanceId: creatureId,
});

describe('play-option hazard choices name the chosen card', () => {
  test('hand menu labels each discard-pile candidate with its card name', () => {
    const labels = [CREATURE_A, CREATURE_B].map(id => hazardPlayLabel(recover(id), lookup, {}, pool));
    expect(labels[0]).toContain('Creature Alpha');
    expect(labels[1]).toContain('Creature Beta');
    expect(labels[0]).not.toEqual(labels[1]);
  });

  test('action description names the chosen card', () => {
    const desc = describeAction(recover(CREATURE_B), pool, lookup);
    expect(desc).toContain('Returned Beyond All Hope');
    expect(desc).toContain('Creature Beta');
  });
});
