/**
 * @module dm-103.test
 *
 * Card test: Wraith-lord (dm-103)
 * Type: hazard-event (short)
 *
 * Text:
 *   "Playable on a moving company with two Dark-domains [{d}] in its site
 *    path. Each Nazgûl that attacks target company this turn receives +2
 *    prowess and lowers the body of any characters it wounds by one (for the
 *    rest of the turn). Each Nazgûl so played does not count against the
 *    hazard limit. Cannot be duplicated on a given turn."
 *
 * Effects:
 * | # | Rule (card text)                                   | Mechanism                                                        |
 * |---|----------------------------------------------------|------------------------------------------------------------------|
 * | 1 | moving company with two Dark-domains in site path  | play-condition site-path: moving AND                              |
 * |   |                                                    | sitePath.darkCount >= 2                                          |
 * | 2 | target company                                     | play-target company                                              |
 * | 3 | each Nazgûl attacking it this turn: +2 prowess     | add-constraint creature-attack-boost (race ringwraith, prowess 2, |
 * |   |                                                    | scope turn) on target-company                                    |
 * | 4 | lowers body of characters it wounds by one         | same constraint's `woundBodyModifier: -1` → turn-scoped           |
 * |   | (rest of the turn)                                 | character-stat-modifier installed as the wound lands             |
 * |   |                                                    | (`applyAttackWoundBodyModifiers`, combat-strike.ts), so the      |
 * |   |                                                    | ensuing body check already uses the lowered body                 |
 * | 5 | Nazgûl so played don't count against hazard limit  | add-constraint creature-type-no-hazard-limit (race ringwraith)   |
 * | 6 | cannot be duplicated on a given turn               | duplication-limit scope turn                                     |
 *
 * Playable: YES
 * Certified: 2026-12-25
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, reduce, resolveChain, makeMHState,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  ARAGORN, LEGOLAS, RIVENDELL, LORIEN, MORIA, MINAS_TIRITH, ORC_PATROL,
  companyIdAt, findHandCardId, viableActionsForHandCard, phaseStateAs,
  playCreatureHazardAndResolve, runCreatureCombat, getCharacter,
} from '../test-helpers.js';
import { computeLegalActions, RegionType, SiteType, CardStatus } from '../../index.js';
import type { CardDefinitionId, GameState, MovementHazardPhaseState } from '../../index.js';

const WRAITH_LORD = 'dm-103' as CardDefinitionId;
/** Ûvatha the Horseman — Nazgûl creature, 1 strike, prowess 15, body 9, keyed {d}/{D}. */
const UVATHA = 'tw-107' as CardDefinitionId;

/** "Bert" (Bûrat) — troll, 1 strike, prowess 12, keyed {w}/{s}/{S}. */
const BERT = 'tw-016' as CardDefinitionId;

const SHADOW_KEYING = { method: 'region-type' as const, value: 'shadow' };
const DARK_KEYING = { method: 'region-type' as const, value: 'dark' };
const DARK_HOLD_KEYING = { method: 'site-type' as const, value: 'dark-hold' };

/**
 * M/H state: Aragorn's company moving along `path` (or sitting stationary at
 * Moria when `moving` is false), the hazard player holding `hand`.
 */
const mhState = (
  hand: CardDefinitionId[],
  path: RegionType[] = [RegionType.Dark, RegionType.Dark],
  mh: Partial<MovementHazardPhaseState> = {},
  moving = true,
): GameState => {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN], ...(moving ? { destinationSite: MINAS_TIRITH } : {}) }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand, siteDeck: [RIVENDELL] },
    ],
  });
  return {
    ...base,
    phaseState: makeMHState({
      resolvedSitePath: path,
      destinationSiteType: SiteType.DarkHold,
      hazardLimitAtReveal: 4,
      ...mh,
    }),
  };
};

const playWraithLord = (state: GameState): GameState => {
  const result = reduce(state, {
    type: 'play-hazard',
    player: PLAYER_2,
    cardInstanceId: findHandCardId(state, HAZARD_PLAYER, WRAITH_LORD),
    targetCompanyId: companyIdAt(state, RESOURCE_PLAYER),
  });
  expect(result.error).toBeUndefined();
  return resolveChain(result.state);
};

const playCreature = (state: GameState, def: CardDefinitionId, keying: { method: 'region-type' | 'site-type'; value: string }): GameState => {
  return playCreatureHazardAndResolve(
    state, PLAYER_2, findHandCardId(state, HAZARD_PLAYER, def), companyIdAt(state, RESOURCE_PLAYER), keying,
  );
};

const creaturePlayViable = (state: GameState, def: CardDefinitionId): boolean | undefined => {
  const id = findHandCardId(state, HAZARD_PLAYER, def);
  const actions = computeLegalActions(state, PLAYER_2).filter(
    a => a.action.type === 'play-hazard' && a.action.cardInstanceId === id,
  );
  if (actions.length === 0) return undefined;
  return actions.some(a => a.viable);
};

describe('Wraith-lord (dm-103)', () => {
  beforeEach(() => resetMint());

  test('playable on a moving company with two Dark-domains in its site path', () => {
    const state = mhState([WRAITH_LORD]);
    const plays = viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, WRAITH_LORD);
    expect(plays.length).toBeGreaterThan(0);
  });

  test('not playable with only one Dark-domain in the site path', () => {
    const state = mhState([WRAITH_LORD], [RegionType.Dark, RegionType.Shadow]);
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, WRAITH_LORD)).toHaveLength(0);
  });

  test('not playable on a company that is not moving', () => {
    // Stationary at Moria: the phase still carries the current site's type
    // in `destinationSiteType`, which must not count as movement.
    const state = mhState([WRAITH_LORD], [RegionType.Dark, RegionType.Dark], { destinationSiteType: SiteType.ShadowHold }, false);
    expect(viableActionsForHandCard(state, PLAYER_2, 'play-hazard', HAZARD_PLAYER, WRAITH_LORD)).toHaveLength(0);
  });

  test('Nazgûl attacking the target company receive +2 prowess (Ûvatha 15 → 17)', () => {
    const without = playCreature(mhState([UVATHA]), UVATHA, DARK_KEYING);
    expect(without.combat!.strikeProwess).toBe(15);

    const withLord = playCreature(playWraithLord(mhState([WRAITH_LORD, UVATHA])), UVATHA, DARK_KEYING);
    expect(withLord.combat!.strikeProwess).toBe(17);
  });

  test('non-Nazgûl attacks are not boosted', () => {
    const afterLord = playWraithLord(mhState([WRAITH_LORD, ORC_PATROL]));
    const combat = playCreature(afterLord, ORC_PATROL, DARK_HOLD_KEYING);
    expect(combat.combat!.strikeProwess).toBe(6);
  });

  test('a character wounded by the Nazgûl has body lowered by one, already for the body check', () => {
    // Aragorn body 9. A body-check roll of 9 does not exceed 9 → he survives
    // normally; with Wraith-lord his body is 8 for the check → eliminated.
    const plain = runCreatureCombat(playCreature(mhState([UVATHA]), UVATHA, DARK_KEYING), ARAGORN, 2, 9);
    expect(getCharacter(plain, RESOURCE_PLAYER, ARAGORN).status).toBe(CardStatus.Inverted);
    expect(getCharacter(plain, RESOURCE_PLAYER, ARAGORN).effectiveStats.body).toBe(9);

    const lorded = playCreature(playWraithLord(mhState([WRAITH_LORD, UVATHA])), UVATHA, DARK_KEYING);
    const eliminated = runCreatureCombat(lorded, ARAGORN, 2, 9);
    const aragornId = lorded.players[RESOURCE_PLAYER].companies[0].characters[0];
    expect(eliminated.players[RESOURCE_PLAYER].characters[aragornId]).toBeUndefined();
  });

  test('the body reduction lasts for the rest of the turn on a surviving wounded character', () => {
    const lorded = playCreature(playWraithLord(mhState([WRAITH_LORD, UVATHA])), UVATHA, DARK_KEYING);
    const after = runCreatureCombat(lorded, ARAGORN, 2, 4);
    const aragorn = getCharacter(after, RESOURCE_PLAYER, ARAGORN);
    expect(aragorn.status).toBe(CardStatus.Inverted);
    expect(aragorn.effectiveStats.body).toBe(8);
    const bodyMod = after.activeConstraints.find(c => c.kind.type === 'character-stat-modifier');
    expect(bodyMod?.scope).toEqual({ kind: 'turn' });
  });

  test('a non-Nazgûl wound does not lower body', () => {
    // Wraith-lord's constraint is installed on a two-Dark-domain path; the
    // company then faces "Bert" (troll, 1 strike) keyed to a Shadow-land.
    const afterLord = playWraithLord(mhState([WRAITH_LORD, BERT]));
    const onShadow: GameState = {
      ...afterLord,
      phaseState: {
        ...phaseStateAs<MovementHazardPhaseState>(afterLord),
        resolvedSitePath: [RegionType.Shadow],
        destinationSiteType: SiteType.ShadowHold,
      },
    };
    const combat = playCreature(onShadow, BERT, SHADOW_KEYING);
    expect(combat.combat!.strikeProwess).toBe(12);
    const after = runCreatureCombat(combat, ARAGORN, 2, 4);
    const aragorn = getCharacter(after, RESOURCE_PLAYER, ARAGORN);
    expect(aragorn.status).toBe(CardStatus.Inverted);
    expect(aragorn.effectiveStats.body).toBe(9);
    expect(after.activeConstraints.some(c => c.kind.type === 'character-stat-modifier')).toBe(false);
  });

  test('Nazgûl played against the company do not count against the hazard limit', () => {
    // Hazard limit 1: Wraith-lord itself takes the slot.
    const afterLord = playWraithLord(mhState([WRAITH_LORD, UVATHA, ORC_PATROL], undefined, { hazardLimitAtReveal: 1 }));
    expect(phaseStateAs<MovementHazardPhaseState>(afterLord).hazardsPlayedThisCompany).toBe(1);

    expect(creaturePlayViable(afterLord, UVATHA)).toBe(true);
    expect(creaturePlayViable(afterLord, ORC_PATROL)).toBe(false);

    const result = reduce(afterLord, {
      type: 'play-hazard',
      player: PLAYER_2,
      cardInstanceId: findHandCardId(afterLord, HAZARD_PLAYER, UVATHA),
      targetCompanyId: companyIdAt(afterLord, RESOURCE_PLAYER),
      keyedBy: DARK_KEYING,
    });
    expect(result.error).toBeUndefined();
    expect(phaseStateAs<MovementHazardPhaseState>(result.state).hazardsPlayedThisCompany).toBe(1);
  });

  test('without Wraith-lord a Nazgûl counts against the hazard limit', () => {
    const state = mhState([UVATHA], undefined, { hazardLimitAtReveal: 1, hazardsPlayedThisCompany: 1 });
    expect(creaturePlayViable(state, UVATHA)).toBe(false);
  });

  test('cannot be duplicated on a given turn', () => {
    const afterLord = playWraithLord(mhState([WRAITH_LORD, WRAITH_LORD]));
    expect(viableActionsForHandCard(afterLord, PLAYER_2, 'play-hazard', HAZARD_PLAYER, WRAITH_LORD)).toHaveLength(0);
  });
});
