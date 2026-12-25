/**
 * @module tw-331.test
 *
 * Card test: Stars (tw-331)
 * Type: hero-resource-event (short, Environment), non-unique.
 *
 * Card text:
 *   "Environment. Modify the prowess of one Undead attack by -1.
 *    Alternatively, if Gates of Morning is in play, until the end of the turn,
 *    treat one Dark-domain [{d}] as a Shadow-land [{s}] or one Shadow-land
 *    [{s}] as a Wilderness [{w}]. Cannot be duplicated."
 *
 * Effects (data):
 *   - duplication-limit (scope attack, max 1) — one Stars per attack.
 *   - duplication-limit (scope turn, max 1) — one region-mode Stars per turn.
 *   - modify-attack (fromHand, defender, prowess -1, when enemy.race undead).
 *   - region-transform (when Gates of Morning, duration turn,
 *       dark → shadow, shadow → wilderness).
 *
 * | # | Rule                                                              | Status |
 * |---|-------------------------------------------------------------------|--------|
 * | 1 | Offered as modify-attack against an Undead attack                 | OK     |
 * | 2 | Not offered against a non-Undead attack                           | OK     |
 * | 3 | Playing it reduces the Undead attack's prowess by 1               | OK     |
 * | 4 | Cannot be duplicated on one attack                                | OK     |
 * | 5 | Without Gates of Morning: no region alternative                   | OK     |
 * | 6 | With Gates of Morning: Dark-domains / Shadow-lands offered         | OK     |
 * | 7 | Dark-domain → Shadow-land re-keys creatures for the turn          | OK     |
 * | 8 | Shadow-land → Wilderness re-keys creatures for the turn           | OK     |
 * | 9 | Cannot be duplicated: a second copy's region mode is not playable | OK     |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, RESOURCE_PLAYER,
  ARAGORN, LEGOLAS,
  GATES_OF_MORNING, ORC_GUARD, MORIA,
  buildMovingToSiteState, makeCompanyCombatState, resetMint,
  findHandCardId, addCardInPlay, dispatch, resolveChain, viableActions, actionAs, reduce,
  mhWindowOnPath, hazardCreatureKeyings,
} from '../test-helpers.js';
import { Race, RegionType, SiteType } from '../../index.js';
import type { CardDefinitionId, ModifyAttackAction, PlayShortEventAction } from '../../index.js';

const STARS = 'tw-331' as CardDefinitionId;
/** Animal creature keyed to Border-land or Wilderness (region types only). */
const WOLVES = 'tw-114' as CardDefinitionId;
/** Mouth of Sauron — keyed to Dark-domain region type or Dark-hold site type only. */
const MOUTH_OF_SAURON = 'tw-65' as CardDefinitionId;

describe('Stars (tw-331)', () => {
  beforeEach(() => resetMint());

  // ─── Rules 1-4: Undead attack prowess -1 ────────────────────────────────────

  test('offered as a modify-attack against an Undead attack', () => {
    const state = makeCompanyCombatState({ characters: [ARAGORN, LEGOLAS], hand: [STARS], creatureRace: Race.Undead, creatureProwess: 9, creatureBody: null });
    expect(viableActions(state, PLAYER_1, 'modify-attack').filter(a => actionAs<ModifyAttackAction>(a.action).cardInstanceId === findHandCardId(state, RESOURCE_PLAYER, STARS))).toHaveLength(1);
  });

  test('not offered against a non-Undead (Orc) attack', () => {
    const state = makeCompanyCombatState({ characters: [ARAGORN, LEGOLAS], hand: [STARS], creatureRace: Race.Orc, creatureProwess: 9, creatureBody: null });
    expect(viableActions(state, PLAYER_1, 'modify-attack').filter(a => actionAs<ModifyAttackAction>(a.action).cardInstanceId === findHandCardId(state, RESOURCE_PLAYER, STARS))).toHaveLength(0);
  });

  test('playing it reduces the Undead attack\'s prowess by 1 and discards Stars', () => {
    const state = makeCompanyCombatState({ characters: [ARAGORN, LEGOLAS], hand: [STARS], creatureRace: Race.Undead, creatureProwess: 9, creatureBody: null });
    const cardId = findHandCardId(state, RESOURCE_PLAYER, STARS);
    const result = reduce(state, { type: 'modify-attack', player: PLAYER_1, cardInstanceId: cardId });
    expect(result.error).toBeUndefined();
    expect(result.state.combat!.strikeProwess).toBe(8);
    expect(result.state.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === cardId)).toBe(false);
    expect(result.state.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === STARS)).toBe(true);
  });

  test('cannot be duplicated on one attack', () => {
    const state = makeCompanyCombatState({ characters: [ARAGORN, LEGOLAS], hand: [STARS, STARS], creatureRace: Race.Undead, creatureProwess: 9, creatureBody: null });
    const first = state.players[RESOURCE_PLAYER].hand[0].instanceId;
    const second = state.players[RESOURCE_PLAYER].hand[1].instanceId;
    const after = reduce(state, { type: 'modify-attack', player: PLAYER_1, cardInstanceId: first }).state;
    expect(after.combat!.strikeProwess).toBe(8);
    expect(viableActions(after, PLAYER_1, 'modify-attack').filter(a => actionAs<ModifyAttackAction>(a.action).cardInstanceId === second)).toHaveLength(0);
  });

  // ─── Rule 5: alternative requires Gates of Morning ──────────────────────────

  test('without Gates of Morning no region alternative is offered', () => {
    const state = buildMovingToSiteState({ destination: MORIA, hand: [STARS], hazards: [] });
    expect(viableActions(state, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined)).toHaveLength(0);
    expect(viableActions(addCardInPlay(state, RESOURCE_PLAYER, GATES_OF_MORNING), PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined).length).toBeGreaterThan(0);
  });

  // ─── Rule 6: the offered choices ────────────────────────────────────────────

  test('with Gates of Morning: Dark-domains → Shadow-land and Shadow-lands → Wilderness are offered', () => {
    const state = addCardInPlay(buildMovingToSiteState({ destination: MORIA, hand: [STARS], hazards: [] }), RESOURCE_PLAYER, GATES_OF_MORNING);
    const offered = viableActions(state, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined).map(a => `${a.targetRegionName}→${a.newRegionType}`);
    expect(offered).toContain('Gorgoroth→shadow');
    expect(offered).toContain('Udûn→shadow');
    expect(offered).toContain('Imlad Morgul→wilderness');
    expect(offered).toContain('Angmar→wilderness');
    expect(offered).not.toContain('Gorgoroth→wilderness'); // a Dark-domain only becomes a Shadow-land
    expect(offered).not.toContain('Imlad Morgul→shadow');
    expect(offered.some(o => o.startsWith('Rhudaur→'))).toBe(false); // a Wilderness
  });

  // ─── Rule 7: Dark-domain → Shadow-land ──────────────────────────────────────

  test('treating Gorgoroth as a Shadow-land re-keys creatures for the turn', () => {
    const state = addCardInPlay(buildMovingToSiteState({ destination: MORIA, hand: [STARS], hazards: [MOUTH_OF_SAURON, ORC_GUARD] }), RESOURCE_PLAYER, GATES_OF_MORNING);
    const after = resolveChain(dispatch(state, viableActions(state, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined).find(a => a.targetRegionName === 'Gorgoroth' && a.newRegionType === RegionType.Shadow)!));

    const override = after.activeConstraints.find(c => c.kind.type === 'attribute-modifier' && c.kind.attribute === 'region.type');
    expect(override?.scope).toEqual({ kind: 'turn' });
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === STARS)).toBe(true);

    const before = mhWindowOnPath(state, 'Gorgoroth', RegionType.Dark, SiteType.ShadowHold, 'Moria');
    expect(hazardCreatureKeyings(before, MOUTH_OF_SAURON)).toContain('region-type:dark');
    expect(hazardCreatureKeyings(before, ORC_GUARD)).not.toContain('region-type:shadow');

    const onPath = mhWindowOnPath(after, 'Gorgoroth', RegionType.Dark, SiteType.ShadowHold, 'Moria');
    expect(hazardCreatureKeyings(onPath, MOUTH_OF_SAURON)).not.toContain('region-type:dark');
    expect(hazardCreatureKeyings(onPath, ORC_GUARD)).toContain('region-type:shadow');
  });

  // ─── Rule 8: Shadow-land → Wilderness ──────────────────────────────────────

  test('treating Imlad Morgul as a Wilderness re-keys creatures for the turn', () => {
    const state = addCardInPlay(buildMovingToSiteState({ destination: MORIA, hand: [STARS], hazards: [WOLVES, ORC_GUARD] }), RESOURCE_PLAYER, GATES_OF_MORNING);
    const after = resolveChain(dispatch(state, viableActions(state, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined).find(a => a.targetRegionName === 'Imlad Morgul')!));

    const before = mhWindowOnPath(state, 'Imlad Morgul', RegionType.Shadow, SiteType.ShadowHold, 'Moria');
    expect(hazardCreatureKeyings(before, WOLVES)).toEqual([]);
    expect(hazardCreatureKeyings(before, ORC_GUARD)).toContain('region-type:shadow');

    const onPath = mhWindowOnPath(after, 'Imlad Morgul', RegionType.Shadow, SiteType.ShadowHold, 'Moria');
    expect(hazardCreatureKeyings(onPath, WOLVES)).toEqual(['region-type:wilderness']);
    expect(hazardCreatureKeyings(onPath, ORC_GUARD)).not.toContain('region-type:shadow');
  });

  // ─── Rule 9: cannot be duplicated (region mode) ─────────────────────────────

  test('cannot be duplicated: a second copy\'s region mode is not playable the same turn', () => {
    const state = addCardInPlay(buildMovingToSiteState({ destination: MORIA, hand: [STARS, STARS], hazards: [] }), RESOURCE_PLAYER, GATES_OF_MORNING);
    const after = resolveChain(dispatch(state, viableActions(state, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined).find(a => a.targetRegionName === 'Imlad Morgul')!));
    expect(after.players[RESOURCE_PLAYER].hand).toHaveLength(1);
    expect(viableActions(after, PLAYER_1, 'play-short-event').map(ea => ea.action as PlayShortEventAction).filter(a => a.targetRegionName !== undefined)).toHaveLength(0);
  });
});
