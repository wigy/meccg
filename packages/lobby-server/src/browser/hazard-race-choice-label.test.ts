/**
 * @module hazard-race-choice-label.test
 *
 * Regression test for bug 9e048f39c119eca5 (game mxsasdt1-8vj72d, seq 44):
 * clicking Two or Three Tribes Present (dm-97) in hand opened a menu of one
 * `play-hazard` choice per announceable creature type (Dúnadan, Giant, Man,
 * Orc, Spider, Wolf), but every choice was labelled just "Play hazard". The
 * player picked the top button, unknowingly announcing Dúnedain, so the Giant
 * they then played still counted against the hazard limit. Race choices now
 * name the creature type.
 */

import './test-dom-bootstrap.js'; // must precede the render-hand import (load-time window access)
import { describe, test, expect } from 'vitest';
import { Race } from '@meccg/shared';
import type { CardInstanceId, CompanyId, PlayerId, PlayHazardAction } from '@meccg/shared';
import type { CardDefinitionId } from '@meccg/shared';
import { hazardPlayLabel } from './render-hand.js';

const TRIBES = 'p1-40' as CardInstanceId;
const lookup = (id: CardInstanceId) => (id === TRIBES ? 'dm-97' as CardDefinitionId : undefined);

const announce = (race: Race): PlayHazardAction => ({
  type: 'play-hazard',
  player: 'p1' as PlayerId,
  cardInstanceId: TRIBES,
  targetCompanyId: 'company-p2-0' as CompanyId,
  chosenCreatureRace: race,
});

describe('creature-race-choice hazard choices name the creature type', () => {
  test('each race choice is labelled with its creature type and all labels are distinct', () => {
    const races = [Race.Dunadan, Race.Giant, Race.Man, Race.Orc, Race.Spider, Race.Wolf];
    const labels = races.map(r => hazardPlayLabel(announce(r), lookup, {}));
    expect(labels).toContain('Announce creature type: Giant');
    expect(labels).toContain('Announce creature type: Dunadan');
    expect(new Set(labels).size).toBe(races.length);
    expect(labels).not.toContain('Play hazard');
  });
});
