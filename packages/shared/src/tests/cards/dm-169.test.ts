/**
 * @module dm-169.test
 *
 * Card test: Forgotten Scrolls (dm-169)
 * Type: hero-resource-item (minor, non-unique, 1 CP, 0 MP), keyword `lost-knowledge`
 *
 * "Lost Knowledge. Can also be played at Minas Tirith if the site is tapped.
 *  Cannot be included with a starting company. After this item is played, the
 *  bearer faces an attack (cannot be canceled): Trap — 1 strike with 8 prowess
 *  (weapons do not modify prowess against this strike). If its bearer is at a
 *  Ruins & Lairs [{R}], discard Forgotten Scrolls to make information playable
 *  at the site until the end of the turn."
 *
 * | # | Rule                                              | Mechanism                                                         |
 * |---|---------------------------------------------------|-------------------------------------------------------------------|
 * | 1 | Lost Knowledge                                    | `lost-knowledge` keyword (consumed by Into the Smoking Cone dm-146) |
 * | 2 | Also playable at Minas Tirith if the site tapped  | `item-play-site` `additional` + `onlyIfTapped`, sites [Minas Tirith] |
 * | 3 | Cannot be included with a starting company        | play-flag `no-starting-company`                                   |
 * | 4 | After play, bearer faces Trap 1@8, uncancelable,  | `item-play-attack` (strike pre-assigned to the bearer,            |
 * |   | weapons do not modify prowess                     | combatRules cannot-be-canceled + weapons-ineffective)             |
 * | 5 | At a Ruins & Lairs, discard to make information   | grant-action, cost discard self, when bearer.siteType R&L, apply   |
 * |   | playable at the site until end of turn            | add-constraint `site-resource-unlocked` `atBearerSite`, scope turn |
 *
 * Normal playability is unchanged: as a minor item it is playable at any
 * untapped site listing minor items (Barrow-downs). Hero Minas Tirith lists
 * only factions, so the item is playable there solely while the site is tapped.
 *
 * Fixtures (hero): Aragorn (warrior, prowess 6) + Glamdring (weapon), Elrond
 * (sage) for Dreams of Lore (tw-210, Information permanent-event needing an
 * untapped site where Information is playable). Barrow-downs (R&L: minor,
 * major — no Information), Ettenmoors (another R&L), Moria (Shadow-hold),
 * Minas Tirith (Free-hold: faction only), Rivendell (haven).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, buildSitePhaseState, resetMint, mint, dispatch,
  viableActions, findCharInstanceId, findHandCardId, grantedActionsFor,
  expectCharItemCount, expectInDiscardPile, makeSitePhase, pool,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
} from '../test-helpers.js';
import { computeCombatProwess } from '../../engine/recompute-derived.js';
import { addConstraint } from '../../engine/pending.js';
import {
  CardStatus, Phase, Race, SetupStep, computeLegalActions,
  ARAGORN, ELROND, LEGOLAS, GLAMDRING, DAGGER_OF_WESTERNESSE,
  BARROW_DOWNS, MORIA, MINAS_TIRITH, RIVENDELL, LORIEN,
} from '../../index.js';
import type { CardDefinitionId, CardInstanceId, CharacterCard, GameState } from '../../index.js';

const FORGOTTEN_SCROLLS = 'dm-169' as CardDefinitionId;
const DREAMS_OF_LORE = 'tw-210' as CardDefinitionId;  // Information permanent-event (sage)
const ETTENMOORS = 'tw-395' as CardDefinitionId;      // R&L, minor only

describe('Forgotten Scrolls (dm-169)', () => {
  beforeEach(() => resetMint());

  // ─── Rule 2: playability (normal sites + tapped Minas Tirith) ──────────────

  test('playable as a minor item at an untapped site that lists minor items', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS] });
    const scrollsId = findHandCardId(state, RESOURCE_PLAYER, FORGOTTEN_SCROLLS);
    const plays = viableActions(state, PLAYER_1, 'play-hero-resource')
      .filter(ea => (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId === scrollsId);
    expect(plays.length).toBeGreaterThan(0);
  });

  test('NOT playable at a tapped site that lists minor items (no tapped-site exemption elsewhere)', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS], siteStatus: CardStatus.Tapped });
    expect(viableActions(state, PLAYER_1, 'play-hero-resource')).toHaveLength(0);
  });

  test('playable at Minas Tirith when the site is tapped', () => {
    const state = buildSitePhaseState({ site: MINAS_TIRITH, hand: [FORGOTTEN_SCROLLS], siteStatus: CardStatus.Tapped, siteDeck: [RIVENDELL] });
    const scrollsId = findHandCardId(state, RESOURCE_PLAYER, FORGOTTEN_SCROLLS);
    const plays = viableActions(state, PLAYER_1, 'play-hero-resource')
      .filter(ea => (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId === scrollsId);
    expect(plays.length).toBe(1);

    const next = dispatch(state, plays[0].action);
    expectCharItemCount(next, RESOURCE_PLAYER, ARAGORN, 1);
    // The item's play still triggers the Trap attack at Minas Tirith.
    expect(next.combat?.attackSource.type).toBe('item-play-attack');
  });

  test('NOT playable at an untapped Minas Tirith (it lists no minor items)', () => {
    const state = buildSitePhaseState({ site: MINAS_TIRITH, hand: [FORGOTTEN_SCROLLS], siteDeck: [RIVENDELL] });
    expect(viableActions(state, PLAYER_1, 'play-hero-resource')).toHaveLength(0);
  });

  test('NOT playable at another tapped site lacking minor items (Rivendell)', () => {
    const state = buildSitePhaseState({ site: RIVENDELL, hand: [FORGOTTEN_SCROLLS], siteStatus: CardStatus.Tapped });
    expect(viableActions(state, PLAYER_1, 'play-hero-resource')).toHaveLength(0);
  });

  // ─── Rule 3: cannot be included with a starting company ──────────────────

  test('rejected as a starting item; an unrestricted minor item is accepted', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    const scrollsInst = { instanceId: mint(), definitionId: FORGOTTEN_SCROLLS };
    const daggerInst = { instanceId: mint(), definitionId: DAGGER_OF_WESTERNESSE };
    const state: GameState = {
      ...base,
      phaseState: {
        phase: Phase.Setup,
        setupStep: {
          step: SetupStep.ItemDraft,
          itemDraftState: [
            { unassignedItems: [scrollsInst, daggerInst], done: false },
            { unassignedItems: [], done: true },
          ],
          remainingPool: [[], []],
        },
      },
    } as GameState;

    const actions = computeLegalActions(state, PLAYER_1)
      .filter(ea => ea.action.type === 'assign-starting-item');
    const scrollsActions = actions.filter(ea => (ea.action as { itemDefId?: string }).itemDefId === FORGOTTEN_SCROLLS);
    expect(scrollsActions.length).toBeGreaterThan(0);
    expect(scrollsActions.every(ea => !ea.viable)).toBe(true);
    expect(scrollsActions[0].reason).toMatch(/starting company/i);
    const daggerActions = actions.filter(ea => ea.viable && (ea.action as { itemDefId?: string }).itemDefId === DAGGER_OF_WESTERNESSE);
    expect(daggerActions.length).toBeGreaterThan(0);
  });

  // ─── Rule 4: after play, the bearer faces the Trap attack ────────────────

  test('playing it starts a Trap attack: 1 strike at 8 prowess, pre-assigned to the bearer', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS] });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const play = viableActions(state, PLAYER_1, 'play-hero-resource')[0];
    const next = dispatch(state, play.action);

    expectCharItemCount(next, RESOURCE_PLAYER, ARAGORN, 1);
    const combat = next.combat!;
    expect(combat).not.toBeNull();
    expect(combat.attackSource).toMatchObject({ type: 'item-play-attack', bearerInstanceId: aragornId });
    expect(combat.strikesTotal).toBe(1);
    expect(combat.strikeProwess).toBe(8);
    expect(combat.creatureBody).toBeNull();
    expect(combat.phase).toBe('resolve-strike');
    expect(combat.strikeAssignments).toEqual([
      expect.objectContaining({ characterId: aragornId, resolved: false }),
    ]);
  });

  test('the strike goes to the bearer even when another character is in the company', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS], characters: [ARAGORN, ELROND] });
    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const play = viableActions(state, PLAYER_1, 'play-hero-resource')
      .find(ea => (ea.action as { attachToCharacterId?: CardInstanceId }).attachToCharacterId === elrondId)!;
    const next = dispatch(state, play.action);
    expect(next.combat!.strikeAssignments.map(a => a.characterId)).toEqual([elrondId]);
  });

  test('the attack cannot be canceled', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS] });
    const next = dispatch(state, viableActions(state, PLAYER_1, 'play-hero-resource')[0].action);
    expect(next.combat!.uncancelable).toBe(true);
    expect(viableActions(next, PLAYER_1, 'cancel-attack')).toHaveLength(0);
  });

  test('weapons do not modify prowess against the strike', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS], characters: [{ defId: ARAGORN, items: [GLAMDRING] }] });
    const next = dispatch(state, viableActions(state, PLAYER_1, 'play-hero-resource')[0].action);
    expect(next.combat!.weaponsIneffective).toBe(true);

    const aragornId = findCharInstanceId(next, RESOURCE_PLAYER, ARAGORN);
    const aragorn = next.players[RESOURCE_PLAYER].characters[aragornId];
    const aragornDef = pool[ARAGORN as string] as CharacterCard;
    // Glamdring would raise Aragorn's prowess; against the Trap it is ignored.
    expect(computeCombatProwess(next, aragorn, aragornDef, Race.Special, 'tap')).toBeGreaterThan(aragornDef.prowess);
    expect(computeCombatProwess(next, aragorn, aragornDef, Race.Special, 'tap', next.combat!.weaponsIneffective)).toBe(aragornDef.prowess);
  });

  test('after the strike resolves, the bearer keeps the scrolls and the site phase continues', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS] });
    let s = dispatch(state, viableActions(state, PLAYER_1, 'play-hero-resource')[0].action);
    // Roll high: the strike fails.
    const resolve = viableActions(s, PLAYER_1, 'resolve-strike')[0];
    expect(resolve).toBeDefined();
    s = dispatch({ ...s, cheatRollTotal: 12 }, resolve.action);
    // Drain any remaining combat steps (e.g. passes) until combat ends.
    for (let i = 0; i < 5 && s.combat; i++) {
      const pass = viableActions(s, PLAYER_1, 'pass')[0] ?? viableActions(s, PLAYER_2, 'pass')[0];
      if (!pass) break;
      s = dispatch(s, pass.action);
    }
    expect(s.combat).toBeNull();
    expect(s.phaseState.phase).toBe(Phase.Site);
    expectCharItemCount(s, RESOURCE_PLAYER, ARAGORN, 1);
  });

  test('a wounding strike leaves the scrolls with the (wounded) bearer', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, hand: [FORGOTTEN_SCROLLS] });
    let s = dispatch(state, viableActions(state, PLAYER_1, 'play-hero-resource')[0].action);
    const resolve = viableActions(s, PLAYER_1, 'resolve-strike')[0];
    s = dispatch({ ...s, cheatRollTotal: 2 }, resolve.action);
    // Body check for the wounded bearer (roll low so he survives).
    for (let i = 0; i < 5 && s.combat; i++) {
      const bodyCheck = viableActions(s, PLAYER_2, 'body-check-roll')[0];
      const pass = viableActions(s, PLAYER_1, 'pass')[0] ?? viableActions(s, PLAYER_2, 'pass')[0];
      const next = bodyCheck ?? pass;
      if (!next) break;
      s = dispatch({ ...s, cheatRollTotal: 2 }, next.action);
    }
    expect(s.combat).toBeNull();
    const aragornId = findCharInstanceId(s, RESOURCE_PLAYER, ARAGORN);
    expect(s.players[RESOURCE_PLAYER].characters[aragornId].status).toBe(CardStatus.Inverted);
    expectCharItemCount(s, RESOURCE_PLAYER, ARAGORN, 1);
  });

  // ─── Rule 5: discard at a Ruins & Lairs to make information playable ─────

  test('the discard ability is offered when the bearer is at a Ruins & Lairs', () => {
    const state = buildSitePhaseState({ site: BARROW_DOWNS, characters: [{ defId: ARAGORN, items: [FORGOTTEN_SCROLLS] }] });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    expect(grantedActionsFor(state, aragornId, 'unlock-information-at-site', PLAYER_1)).toHaveLength(1);
  });

  test('the discard ability is NOT offered away from a Ruins & Lairs', () => {
    const atShadowHold = buildSitePhaseState({ site: MORIA, siteDeck: [RIVENDELL], characters: [{ defId: ARAGORN, items: [FORGOTTEN_SCROLLS] }] });
    expect(grantedActionsFor(atShadowHold, findCharInstanceId(atShadowHold, RESOURCE_PLAYER, ARAGORN), 'unlock-information-at-site', PLAYER_1)).toHaveLength(0);
    const atHaven = buildSitePhaseState({ site: RIVENDELL, characters: [{ defId: ARAGORN, items: [FORGOTTEN_SCROLLS] }] });
    expect(grantedActionsFor(atHaven, findCharInstanceId(atHaven, RESOURCE_PLAYER, ARAGORN), 'unlock-information-at-site', PLAYER_1)).toHaveLength(0);
  });

  test('discarding it unlocks Information at that site for the turn, and an Information card becomes playable', () => {
    const state = buildSitePhaseState({
      site: BARROW_DOWNS,
      hand: [DREAMS_OF_LORE],
      characters: [{ defId: ARAGORN, items: [FORGOTTEN_SCROLLS] }, ELROND],
    });
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const dreamsId = findHandCardId(state, RESOURCE_PLAYER, DREAMS_OF_LORE);
    const dreamsPlays = (s: GameState) => computeLegalActions(s, PLAYER_1)
      .filter(ea => ea.viable && (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === dreamsId);

    // Barrow-downs does not list Information: Dreams of Lore is not playable.
    expect(dreamsPlays(state)).toHaveLength(0);

    const next = dispatch(state, grantedActionsFor(state, aragornId, 'unlock-information-at-site', PLAYER_1)[0]);
    expectCharItemCount(next, RESOURCE_PLAYER, ARAGORN, 0);
    expectInDiscardPile(next, RESOURCE_PLAYER, FORGOTTEN_SCROLLS);

    const unlock = next.activeConstraints.find(c => c.kind.type === 'site-resource-unlocked');
    expect(unlock).toBeDefined();
    expect(unlock!.scope.kind).toBe('turn');
    expect(unlock!.target).toEqual({ kind: 'player', playerId: PLAYER_1 });
    expect(unlock!.kind).toMatchObject({ subtype: 'information', siteDefinitionId: BARROW_DOWNS });

    // Now the sage may play Dreams of Lore at Barrow-downs.
    expect(dreamsPlays(next).length).toBeGreaterThan(0);
  });

  test('the unlock covers only that site, not other Ruins & Lairs', () => {
    const atBarrow = buildSitePhaseState({
      site: BARROW_DOWNS,
      characters: [{ defId: ARAGORN, items: [FORGOTTEN_SCROLLS] }],
    });
    const unlocked = dispatch(atBarrow, grantedActionsFor(atBarrow, findCharInstanceId(atBarrow, RESOURCE_PLAYER, ARAGORN), 'unlock-information-at-site', PLAYER_1)[0]);
    const unlock = unlocked.activeConstraints.find(c => c.kind.type === 'site-resource-unlocked')!;

    // Same constraint, but the company stands at another Ruins & Lairs.
    const elsewhere = buildSitePhaseState({ site: ETTENMOORS, hand: [DREAMS_OF_LORE], characters: [ELROND] });
    const dreamsId = findHandCardId(elsewhere, RESOURCE_PLAYER, DREAMS_OF_LORE);
    const withUnlock: GameState = { ...elsewhere, activeConstraints: [...elsewhere.activeConstraints, unlock] };
    const plays = computeLegalActions(withUnlock, PLAYER_1)
      .filter(ea => ea.viable && (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === dreamsId);
    expect(plays).toHaveLength(0);
  });

  test('the unlock is the discarding player\'s only', () => {
    const atBarrow = buildSitePhaseState({
      site: BARROW_DOWNS,
      hand: [DREAMS_OF_LORE],
      characters: [ELROND],
    });
    const dreamsId = findHandCardId(atBarrow, RESOURCE_PLAYER, DREAMS_OF_LORE);
    const foreign = addConstraint({ ...atBarrow, phaseState: makeSitePhase() }, {
      source: mint(),
      sourceDefinitionId: FORGOTTEN_SCROLLS,
      scope: { kind: 'turn' },
      target: { kind: 'player', playerId: PLAYER_2 },
      kind: { type: 'site-resource-unlocked', siteDefinitionId: BARROW_DOWNS, subtype: 'information' },
    });
    const plays = computeLegalActions(foreign, PLAYER_1)
      .filter(ea => ea.viable && (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === dreamsId);
    expect(plays).toHaveLength(0);
  });
});
