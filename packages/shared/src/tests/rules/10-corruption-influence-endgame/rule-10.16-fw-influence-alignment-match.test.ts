/**
 * @module rule-10.16-fw-influence-alignment-match
 *
 * CoE Rules — Section 10: Corruption, Influence, Actions/Timing & Ending the Game
 * Rule 10.16: Fallen-Wizard Influence Alignment Match
 *
 * Source: docs/coe-rules.txt
 *
 * The first sentence is implemented (reveal gate in `opponentInfluenceActions`,
 * legal-actions/site.ts, sharing `cardAlignmentMismatchesSite` with rule 6.21).
 * The manifestation carve-out of the second sentence stays pending.
 */

/*
 * RULING:
 *
 * [FALLEN-WIZARD] For a Fallen-wizard player to reveal a matching card as part of an influence attempt, the card must also match the alignment of the site where the influence attempt is declared.
 * [FALLEN-WIZARD] A matching manifestation may be revealed by a Fallen-wizard player as part of an influence attempt at a site where the influencing player cannot play cards that give marshalling points, but the revealed card cannot be played as the result of a successful influence attempt.
 */

import { describe, test, expect } from 'vitest';
import type { CardDefinitionId } from '../../test-helpers.js';
import {
  buildFallenWizardInfluenceState, buildTargetState, addCardInPlay, attachAllyToChar,
  influenceRevealSplit, buildFwItemRevealState,
  HAZARD_PLAYER, ARAGORN, LEGOLAS, GWAIHIR, DAGGER_OF_WESTERNESSE, MORIA,
} from '../../test-helpers.js';
import { ETTENMOORS_HERO, ETTENMOORS_MINION, THE_WHITE_TOWERS_FW, RANGERS_OF_THE_NORTH } from '../../../card-ids.js';

const MINION_ITEM = 'le-345' as CardDefinitionId; // Strange Rations — minion minor item
const DUAL_ITEM = 'le-419' as CardDefinitionId;   // Deadly Dart — dual alignment
const BREE_MINION = 'le-356' as CardDefinitionId;

describe('Rule 10.16 — Fallen-Wizard Influence Alignment Match', () => {
  test('[FALLEN-WIZARD] hero item cannot be revealed at a minion site; base attempt still offered', () => {
    const state = buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_MINION, p2Site: ETTENMOORS_MINION,
      p2Chars: [{ defId: LEGOLAS, items: [DAGGER_OF_WESTERNESSE] }],
      p1Hand: [DAGGER_OF_WESTERNESSE],
    });
    const { withReveal, base } = influenceRevealSplit(state);
    expect(withReveal).toHaveLength(0);
    expect(base.length).toBeGreaterThan(0);
  });

  test('[FALLEN-WIZARD] hero item can be revealed at a hero site', () => {
    expect(influenceRevealSplit(buildFwItemRevealState(ETTENMOORS_HERO, DAGGER_OF_WESTERNESSE)).withReveal.length).toBeGreaterThan(0);
  });

  test('[FALLEN-WIZARD] minion item can be revealed at a minion site (identical minion item in play)', () => {
    const state = buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_MINION, p2Site: ETTENMOORS_MINION,
      p2Chars: [{ defId: LEGOLAS, items: [MINION_ITEM] }],
      p1Hand: [MINION_ITEM],
    });
    expect(influenceRevealSplit(state).withReveal.length).toBeGreaterThan(0);
  });

  test('[FALLEN-WIZARD] dual item can be revealed at either site', () => {
    for (const site of [ETTENMOORS_HERO, ETTENMOORS_MINION]) {
      const state = buildFallenWizardInfluenceState({
        avatar: ARAGORN, p1Site: site, p2Site: site,
        p2Chars: [{ defId: LEGOLAS, items: [DUAL_ITEM] }],
        p1Hand: [DUAL_ITEM],
      });
      expect(influenceRevealSplit(state).withReveal.length).toBeGreaterThan(0);
    }
  });

  test('[FALLEN-WIZARD] any alignment may be revealed at a Fallen-wizard site', () => {
    const state = buildFwItemRevealState(THE_WHITE_TOWERS_FW, DAGGER_OF_WESTERNESSE);
    expect(influenceRevealSplit(state).withReveal.length).toBeGreaterThan(0);
  });

  test('[FALLEN-WIZARD] identical ally cannot be revealed at a mismatched site', () => {
    const mismatched = attachAllyToChar(buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_MINION, p2Site: ETTENMOORS_MINION, p1Hand: [GWAIHIR],
    }), HAZARD_PLAYER, LEGOLAS, GWAIHIR);
    const { withReveal, base } = influenceRevealSplit(mismatched);
    expect(withReveal.filter(a => a.action.targetKind === 'ally')).toHaveLength(0);
    expect(base.some(a => a.action.targetKind === 'ally')).toBe(true);
    const matched = attachAllyToChar(buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_HERO, p2Site: ETTENMOORS_HERO, p1Hand: [GWAIHIR],
    }), HAZARD_PLAYER, LEGOLAS, GWAIHIR);
    expect(influenceRevealSplit(matched).withReveal.some(a => a.action.targetKind === 'ally')).toBe(true);
  });

  test('[FALLEN-WIZARD] identical faction cannot be revealed at a mismatched site', () => {
    const mismatched = addCardInPlay(buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: BREE_MINION, p2Site: BREE_MINION, p1Hand: [RANGERS_OF_THE_NORTH],
    }), HAZARD_PLAYER, RANGERS_OF_THE_NORTH);
    const { withReveal, base } = influenceRevealSplit(mismatched);
    expect(base.some(a => a.action.targetKind === 'faction')).toBe(true);
    expect(withReveal.filter(a => a.action.targetKind === 'faction')).toHaveLength(0);
  });

  test('[FALLEN-WIZARD] identical character cannot be revealed when its alignment mismatches the site', () => {
    const mismatched = buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_MINION, p2Site: ETTENMOORS_MINION, p1Hand: [LEGOLAS],
    });
    const { withReveal, base } = influenceRevealSplit(mismatched);
    expect(withReveal).toHaveLength(0);
    expect(base.length).toBeGreaterThan(0);
    const matched = buildFallenWizardInfluenceState({
      avatar: ARAGORN, p1Site: ETTENMOORS_HERO, p2Site: ETTENMOORS_HERO, p1Hand: [LEGOLAS],
    });
    expect(influenceRevealSplit(matched).withReveal.length).toBeGreaterThan(0);
  });

  test('a non-Fallen-wizard player may reveal an identical card regardless of site alignment', () => {
    const state = buildTargetState({
      p1Site: ETTENMOORS_MINION, p2Site: ETTENMOORS_MINION,
      p2Chars: [{ defId: LEGOLAS, items: [DAGGER_OF_WESTERNESSE] }],
      p1Hand: [DAGGER_OF_WESTERNESSE],
    });
    expect(influenceRevealSplit(state).withReveal.length).toBeGreaterThan(0);
    const moria = buildTargetState({ p1Site: MORIA, p2Site: MORIA, p1Hand: [LEGOLAS] });
    expect(influenceRevealSplit(moria).withReveal.length).toBeGreaterThan(0);
  });

  // Second sentence: matching manifestation revealed at a site where marshalling-point
  // cards cannot be played, but then not playable. Not modelled (rules 10.3.v / 8.F3).
  test.todo('[FALLEN-WIZARD] A matching manifestation may be revealed at a non-MP site but cannot be played as the result');
});
