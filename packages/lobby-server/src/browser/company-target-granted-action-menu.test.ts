/**
 * @module company-target-granted-action-menu.test
 *
 * Regression test for bug report 600c63150c8ad875 (game mwl7dvlq-vuavwr,
 * seq 75): Dwar the Ringwraith (le-52) may tap to give +1 prowess / +1 body
 * to "any one of your companies", which the engine offers as one
 * `activate-granted-action` per target company (`targetCompanyId`). The
 * Special menu rendered all three entries with the same label, so the player
 * could not tell which company each would boost. Each entry is now labelled
 * with the target company's name.
 */

import './test-dom-bootstrap.js'; // must precede the company-modals import (load-time window access)
import { describe, test, expect } from 'vitest';
import type { ActivateGrantedAction, CardDefinitionId, CardInstanceId, CompanyId, PlayerId } from '@meccg/shared';
import { buildGrantedActionMenuItems } from './company-modals.js';

const DWAR = 'p1-5' as CardInstanceId;

const COMPANY_NAMES: Readonly<Record<string, string>> = {
  'company-p1-0': "Ciryaher's company at Minas Morgul",
  'company-p1-1': "Dwar the Ringwraith's company at Dol Guldur",
  'company-p1-2': "Lieutenant of Dol Guldur's company at Moria",
};

const boost = (targetCompanyId: string): ActivateGrantedAction => ({
  type: 'activate-granted-action',
  player: 'p1' as PlayerId,
  characterId: DWAR,
  sourceCardId: DWAR,
  sourceCardDefinitionId: 'le-52' as CardDefinitionId,
  actionId: 'company-stat-boost',
  rollThreshold: 0,
  targetCompanyId: targetCompanyId as CompanyId,
});

describe('granted action targeting a company (bug 600c63150c8ad875)', () => {
  test('each company-targeted entry names its target company', () => {
    const actions = Object.keys(COMPANY_NAMES).map(boost);
    const items = buildGrantedActionMenuItems(
      actions,
      () => {},
      () => 'Dwar the Ringwraith',
      id => COMPANY_NAMES[id as string],
    );
    const labels = items.map(i => i.label);
    expect(labels).toEqual(Object.values(COMPANY_NAMES).map(n => `Boost Company — ${n}`));
    expect(new Set(labels).size).toBe(actions.length);
  });
});
