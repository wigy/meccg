/**
 * @module wh-116.test
 *
 * Card test: Winged Change-master (wh-116)
 * Type: minion-resource-event (permanent), alignment: stage. Non-unique.
 *       Radagast specific. Shapeshifter. Stage points 1.
 * Adopted attribute line (from `data/cards.json`, WH-116): prowess 3, body 9,
 *       general influence 19, direct influence 8, corruption -2.
 *
 * Card text:
 *   "Radagast specific. Shapeshifter. Place this card on Radagast if he is in
 *    play. Return this card to your hand: when you play another Shapeshifter
 *    card or, if you choose, during your organization phase. In addition to
 *    adopting the given attributes, Radagast's skills become Scout/Diplomat.
 *    If no other characters or allies (except his Black Bird) are in his
 *    company: Radagast may move to a new site with no region card maximum, he
 *    has no site path, and he is considered to move through no regions.
 *    Radagast may bear, but may not use, items."
 *
 * Engine support:
 * | # | Rule                                                          | Status      | Mechanism |
 * |---|---------------------------------------------------------------|-------------|-----------|
 * | 1 | Radagast specific: only a Radagast player may play it         | IMPLEMENTED | `radagast-specific` keyword → `wizardSpecificName` |
 * | 2 | Placed on Radagast                                            | IMPLEMENTED | `play-target` character, filter `target.name: Radagast` |
 * | 3 | Stage points (1) while in play                                | IMPLEMENTED | `stage-points` |
 * | 4 | Adopting the given attributes (prowess/body/DI/GI/corruption) | IMPLEMENTED | `stat-modifier` `op: "set"` (+ `corruption-points` -2), precedent wh-115 |
 * | 5 | Skills become Scout/Diplomat (replacing, not adding)          | IMPLEMENTED | `override-skills` via `getEffectiveSkills` |
 * | 6 | Alone (or with only his Black Bird): no region card maximum   | IMPLEMENTED | `pathless-movement` → `companyHasPathlessMovement`, org-phase destinations |
 * | 7 | ... no site path, moves through no regions                    | IMPLEMENTED | `pathless-movement` → Region `declare-path` with empty `regionPath` |
 * | 8 | Radagast may bear, but may not use, items                     | IMPLEMENTED | `play-flag: bearer-cannot-use-items` (CP still applies) |
 * | 9 | Return to hand during your organization phase (optional)      | IMPLEMENTED | `return-to-hand` `organization` |
 * |10 | Return to hand when another Shapeshifter card is played       | IMPLEMENTED | `return-to-hand` `replaced-by-keyword` + `shapeshifter` keyword |
 * |11 | Playable bare when Radagast is NOT in play ("if he is in play")| IMPLEMENTED | untargeted `play-option` on `player.avatarInPlay: false` |
 * |12 | Attaches to Radagast the moment he enters play                | IMPLEMENTED | `on-event: avatar-enters-play` move self → `in-play-on-character` |
 *
 * Modeling notes:
 *  - The pathless move is a Region movement with an empty region path, so the
 *    movement/hazard phase has an empty `resolvedSitePath` and
 *    `resolvedSitePathNames`. Only hazards keyed to the destination site can
 *    be played on it. Ordinary region paths stay available ("may move").
 *  - Under-deeps sites still need Under-deeps movement, so pathless movement
 *    never reaches them.
 *
 * Playable: YES — CERTIFIED.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  buildTestState, buildFallenWizardOrgPhaseState, buildFallenWizardMHRevealState,
  makePlayDeck, resetMint, recomputeDerived,
  viableActions, viablePlayCharacterActions, reduce,
  movementDestinationDefIds, viableRegionPaths,
  findCharInstanceId, findHandCardId, getCharacter, companyIdAt,
  attachItemToChar, attachAllyToChar, playPermanentEventAndResolve,
  dispatch,
  assertEveryInstanceReachable,
} from '../test-helpers.js';
import { getEffectiveSkills } from '../../engine/effects/index.js';
import { Alignment, Phase, effectiveGeneralInfluence } from '../../index.js';
import { MovementType } from '../../types/common.js';
import type {
  CardDefinitionId, CardInstanceId, GameState, DeclarePathAction, MovementHazardPhaseState,
} from '../../index.js';

// ── Local card-ID constants (single-use — not promoted to card-ids.ts) ──

/** Winged Change-master — the card under test. */
const WINGED = 'wh-116' as CardDefinitionId;
/** Radagast — the Fallen-wizard avatar this card is specific to. */
const RADAGAST = 'wh-8' as CardDefinitionId;
/** Saruman — a different Fallen-wizard avatar (negative control for "specific"). */
const SARUMAN = 'wh-9' as CardDefinitionId;
/** Boromir II — a hero company-mate; breaks Radagast's solitude. */
const BOROMIR = 'tw-134' as CardDefinitionId;
/** Radagast's Black Bird — the one ally that does not break his solitude. */
const BLACK_BIRD = 'wh-114' as CardDefinitionId;
/** Gwaihir — any other ally, which does break it. */
const GWAIHIR = 'tw-251' as CardDefinitionId;

/** Isengard — a Fallen-wizard Wizardhaven in Gap of Isen. */
const ISENGARD_FW = 'wh-56' as CardDefinitionId;
/** Rhosgobel — Radagast's home site, so he can be revealed from hand. */
const RHOSGOBEL = 'wh-57' as CardDefinitionId;
/** Iron Hill Dwarf-hold — 7 regions from Gap of Isen: past even the extended 6. */
const IRON_HILLS = 'tw-403' as CardDefinitionId;
/** Moria — shadow-hold in Redhorn Gate, 4 regions from Gap of Isen (normally reachable). */
const MORIA = 'tw-413' as CardDefinitionId;

/** Dagger of Westernesse — non-unique weapon, +1 prowess (DSL), 1 corruption point. */
const DAGGER = 'tw-206' as CardDefinitionId;
/** Shifter of Hues — a second Shapeshifter form. */
const SHIFTER_OF_HUES = 'wh-115' as CardDefinitionId;

/** Wolves — keyed only to Border-lands / Wildernesses (a region-keyed creature). */
const WOLVES = 'tw-114' as CardDefinitionId;
/** Orc-patrol — also keyable to a Shadow-hold site. */
const ORC_PATROL = 'tw-074' as CardDefinitionId;

/** The pathless move: a Region declare-path with an empty region path. */
const PATHLESS: DeclarePathAction = { type: 'declare-path', player: PLAYER_1, movementType: MovementType.Region, regionPath: [] };

/** Location deck holding a 7-region destination, a 4-region one and the origin. */
const SITE_DECK = [IRON_HILLS, MORIA, ISENGARD_FW];

describe('Winged Change-master (wh-116)', () => {
  beforeEach(() => resetMint());

  // ── Rules 1–3: Radagast specific, placed on Radagast, stage points ────────

  test('offered only on the Radagast character, never on a company-mate', () => {
    const state = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST, BOROMIR], hand: [WINGED] });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    const targetIds = actions.map(ea => (ea.action as { targetCharacterId?: unknown }).targetCharacterId);

    expect(targetIds).toContain(findCharInstanceId(state, RESOURCE_PLAYER, RADAGAST));
    expect(targetIds).not.toContain(findCharInstanceId(state, RESOURCE_PLAYER, BOROMIR));
    expect(actions.length).toBe(1);
  });

  test('not playable when the player counts as a different Fallen-wizard (Saruman)', () => {
    const state = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [SARUMAN, BOROMIR], hand: [WINGED] });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event').length).toBe(0);
  });

  test('placing it on Radagast attaches it and yields 1 stage point', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST, BOROMIR], hand: [WINGED] });
    expect(base.players[RESOURCE_PLAYER].stagePoints).toBe(0);

    const after = playPermanentEventAndResolve(
      base, PLAYER_1,
      findHandCardId(base, RESOURCE_PLAYER, WINGED),
      findCharInstanceId(base, RESOURCE_PLAYER, RADAGAST),
    );

    expect(getCharacter(after, RESOURCE_PLAYER, RADAGAST).items.some(i => i.definitionId === WINGED)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].stagePoints).toBe(1);
    assertEveryInstanceReachable(after);
  });

  // ── Rule 4: adopting the given attributes ────────────────────────────────

  test('the form replaces Radagast\'s attributes with its own printed line', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST] });
    const before = getCharacter(base, RESOURCE_PLAYER, RADAGAST);
    expect(before.effectiveStats.prowess).toBe(6);
    expect(before.effectiveStats.directInfluence).toBe(5);
    expect(effectiveGeneralInfluence(base, PLAYER_1)).toBe(22);

    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const radagast = getCharacter(state, RESOURCE_PLAYER, RADAGAST);
    expect(radagast.effectiveStats.prowess).toBe(3);             // printed 6 → set 3 (lower: proves "set")
    expect(radagast.effectiveStats.body).toBe(9);
    expect(radagast.effectiveStats.directInfluence).toBe(8);     // printed 5 → set 8
    expect(radagast.effectiveStats.corruptionPoints).toBe(-2);
    expect(effectiveGeneralInfluence(state, PLAYER_1)).toBe(19); // printed 22 → set 19
  });

  // ── Rule 5: skills become Scout/Diplomat ─────────────────────────────────

  test('skills become Scout/Diplomat, replacing his printed Warrior and Ranger', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST] });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const radagastId = findCharInstanceId(state, RESOURCE_PLAYER, RADAGAST);
    const radagast = state.players[RESOURCE_PLAYER].characters[radagastId];
    const radagastDef = state.cardPool[RADAGAST] as unknown as { skills: readonly string[] };

    expect([...radagastDef.skills].sort()).toEqual(['diplomat', 'ranger', 'scout', 'warrior']);
    expect([...getEffectiveSkills(state, radagast, radagastDef)].sort()).toEqual(['diplomat', 'scout']);
  });

  // ── Rule 6: no region card maximum while alone ────────────────────────────

  test('baseline: without the form a lone Radagast cannot plan a 7-region move', () => {
    const state = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], siteDeck: SITE_DECK });
    const dests = movementDestinationDefIds(state, PLAYER_1, RESOURCE_PLAYER);
    expect(dests).toContain(MORIA);
    expect(dests).not.toContain(IRON_HILLS);
  });

  test('with the form, a lone Radagast may plan movement past the region card maximum', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], siteDeck: SITE_DECK });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const dests = movementDestinationDefIds(state, PLAYER_1, RESOURCE_PLAYER);
    expect(dests).toContain(IRON_HILLS);
    expect(dests).toContain(MORIA);
    expect(dests).not.toContain(ISENGARD_FW); // never his own site
  });

  test('another character in his company removes the pathless move', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST, BOROMIR], siteDeck: SITE_DECK });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const dests = movementDestinationDefIds(state, PLAYER_1, RESOURCE_PLAYER);
    expect(dests).toContain(MORIA);
    expect(dests).not.toContain(IRON_HILLS);
  });

  test('his Black Bird does not break his solitude, but another ally does', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], siteDeck: SITE_DECK });
    const alone = attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED);

    const withBird = recomputeDerived(attachAllyToChar(alone, RESOURCE_PLAYER, RADAGAST, BLACK_BIRD));
    expect(movementDestinationDefIds(withBird, PLAYER_1, RESOURCE_PLAYER)).toContain(IRON_HILLS);

    const withEagle = recomputeDerived(attachAllyToChar(alone, RESOURCE_PLAYER, RADAGAST, GWAIHIR));
    expect(movementDestinationDefIds(withEagle, PLAYER_1, RESOURCE_PLAYER)).not.toContain(IRON_HILLS);
  });

  test('a planned pathless move is accepted by the reducer', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], siteDeck: SITE_DECK });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const companyId = companyIdAt(state, RESOURCE_PLAYER, 0);
    const ironInst = state.players[RESOURCE_PLAYER].siteDeck.find(c => c.definitionId === IRON_HILLS)!.instanceId;
    const after = dispatch(state, { type: 'plan-movement', player: PLAYER_1, companyId, destinationSite: ironInst });
    expect(after.players[RESOURCE_PLAYER].companies[0].destinationSite?.definitionId).toBe(IRON_HILLS);
  });

  // ── Rule 7: no site path, considered to move through no regions ──────────

  test('reveal offers a pathless Region declare-path; without the form the 7-region move is illegal', () => {
    const without = buildFallenWizardMHRevealState({ origin: ISENGARD_FW, destination: IRON_HILLS, characters: [RADAGAST] });
    expect(viableActions(without, PLAYER_1, 'declare-path')).toHaveLength(0);
    expect(viableActions(without, PLAYER_1, 'pass').length).toBeGreaterThan(0);

    const withForm = recomputeDerived(attachItemToChar(without, RESOURCE_PLAYER, RADAGAST, WINGED));
    expect(viableRegionPaths(withForm, PLAYER_1)).toEqual([[]]);
  });

  test('declaring the pathless move leaves an empty site path and no regions moved through', () => {
    const base = buildFallenWizardMHRevealState({ origin: ISENGARD_FW, destination: IRON_HILLS, characters: [RADAGAST] });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const result = reduce(state, PATHLESS);
    expect(result.error).toBeUndefined();
    const mh = result.state.phaseState as MovementHazardPhaseState;
    expect(mh.movementType).toBe(MovementType.Region);
    expect(mh.resolvedSitePath).toEqual([]);
    expect(mh.resolvedSitePathNames).toEqual([]);
    expect(mh.destinationSiteName).toBe('Iron Hill Dwarf-hold');
  });

  test('ordinary region paths are still offered alongside the pathless one ("may move")', () => {
    const base = buildFallenWizardMHRevealState({ origin: ISENGARD_FW, destination: MORIA, characters: [RADAGAST] });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const paths = viableRegionPaths(state, PLAYER_1);
    expect(paths.some(p => p.length === 0)).toBe(true);
    expect(paths.some(p => p.length > 0)).toBe(true);
  });

  test('not offered at reveal when another character is in his company', () => {
    const base = buildFallenWizardMHRevealState({ origin: ISENGARD_FW, destination: MORIA, characters: [RADAGAST, BOROMIR] });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const paths = viableRegionPaths(state, PLAYER_1);
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.some(p => p.length === 0)).toBe(false);
  });

  test('only site-keyed hazards can be played on the pathless move', () => {
    const base = buildFallenWizardMHRevealState({
      origin: ISENGARD_FW, destination: MORIA, characters: [RADAGAST], hazardHand: [WOLVES, ORC_PATROL],
    });
    const state = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED));
    const wolvesId = findHandCardId(state, HAZARD_PLAYER, WOLVES);
    const patrolId = findHandCardId(state, HAZARD_PLAYER, ORC_PATROL);
    const regionDeclare = viableActions(state, PLAYER_1, 'declare-path')
      .map(ea => ea.action as DeclarePathAction)
      .find(a => (a.regionPath ?? []).length > 0)!;

    // Control: an ordinary region path to Moria crosses Wildernesses, so the
    // region-keyed Wolves can be played.
    const viaRegions = dispatch(state, regionDeclare);
    const regionsPlay: GameState = { ...viaRegions, phaseState: { ...(viaRegions.phaseState as MovementHazardPhaseState), step: 'play-hazards' } };
    const regionPlays = viableActions(regionsPlay, PLAYER_2, 'play-hazard')
      .map(ea => (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId);
    expect(regionPlays).toContain(wolvesId);

    // Pathless: no regions → Wolves has nothing to key to; Orc-patrol can still
    // key to Moria's Shadow-hold site type.
    const pathless = dispatch(state, PATHLESS);
    const pathlessPlay: GameState = { ...pathless, phaseState: { ...(pathless.phaseState as MovementHazardPhaseState), step: 'play-hazards' } };
    const pathlessPlays = viableActions(pathlessPlay, PLAYER_2, 'play-hazard')
      .map(ea => (ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId);
    expect(pathlessPlays).not.toContain(wolvesId);
    expect(pathlessPlays).toContain(patrolId);
  });

  // ── Rule 8: may bear, but may not use, items ─────────────────────────────

  test('a borne item gives Radagast no bonus, but its corruption points still apply', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST] });
    const armed = recomputeDerived(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, DAGGER));
    expect(getCharacter(armed, RESOURCE_PLAYER, RADAGAST).effectiveStats.prowess).toBe(7);

    const shifted = recomputeDerived(attachItemToChar(attachItemToChar(base, RESOURCE_PLAYER, RADAGAST, WINGED), RESOURCE_PLAYER, RADAGAST, DAGGER));
    const radagast = getCharacter(shifted, RESOURCE_PLAYER, RADAGAST);
    expect(radagast.effectiveStats.prowess).toBe(3);
    expect(radagast.effectiveStats.corruptionPoints).toBe(-1); // form -2 + dagger +1
    expect(radagast.items.some(i => i.definitionId === DAGGER)).toBe(true);
  });

  // ── Rule 9: optional return to hand during your organization phase ───────

  test('may be returned to hand during your organization phase, losing its stage point', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], hand: [WINGED] });
    let state = playPermanentEventAndResolve(
      base, PLAYER_1,
      findHandCardId(base, RESOURCE_PLAYER, WINGED),
      findCharInstanceId(base, RESOURCE_PLAYER, RADAGAST),
    );
    const cardInstId = getCharacter(state, RESOURCE_PLAYER, RADAGAST)
      .items.find(i => i.definitionId === WINGED)!.instanceId;

    const ret = viableActions(state, PLAYER_1, 'return-attached-to-hand')
      .map(ea => ea.action as { cardInstanceId: CardInstanceId })
      .find(a => a.cardInstanceId === cardInstId);
    expect(ret).toBeDefined();

    state = dispatch(state, { type: 'return-attached-to-hand', player: PLAYER_1, cardInstanceId: cardInstId });
    expect(state.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === cardInstId)).toBe(true);
    expect(getCharacter(state, RESOURCE_PLAYER, RADAGAST).items.length).toBe(0);
    expect(state.players[RESOURCE_PLAYER].stagePoints).toBe(0);
    expect(getCharacter(state, RESOURCE_PLAYER, RADAGAST).effectiveStats.prowess).toBe(6);
    assertEveryInstanceReachable(state);
  });

  // ── Rule 10: playing another Shapeshifter returns this one to hand ───────

  test('playing another Shapeshifter card returns Winged Change-master to hand', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], hand: [WINGED, SHIFTER_OF_HUES] });
    const radagastId = findCharInstanceId(base, RESOURCE_PLAYER, RADAGAST);
    const wingedId = findHandCardId(base, RESOURCE_PLAYER, WINGED);
    const shifterId = findHandCardId(base, RESOURCE_PLAYER, SHIFTER_OF_HUES);

    let state = playPermanentEventAndResolve(base, PLAYER_1, wingedId, radagastId);
    expect(getCharacter(state, RESOURCE_PLAYER, RADAGAST).items.map(i => i.instanceId)).toEqual([wingedId]);

    state = playPermanentEventAndResolve(state, PLAYER_1, shifterId, radagastId);
    expect(getCharacter(state, RESOURCE_PLAYER, RADAGAST).items.map(i => i.instanceId)).toEqual([shifterId]);
    expect(state.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === wingedId)).toBe(true);
    expect(state.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === wingedId)).toBe(false);
    assertEveryInstanceReachable(state);
  });

  test('it is itself a Shapeshifter card: playing it returns another form to hand', () => {
    const base = buildFallenWizardOrgPhaseState({ site: ISENGARD_FW, characters: [RADAGAST], hand: [SHIFTER_OF_HUES, WINGED] });
    const radagastId = findCharInstanceId(base, RESOURCE_PLAYER, RADAGAST);
    const shifterId = findHandCardId(base, RESOURCE_PLAYER, SHIFTER_OF_HUES);
    const wingedId = findHandCardId(base, RESOURCE_PLAYER, WINGED);

    let state = playPermanentEventAndResolve(base, PLAYER_1, shifterId, radagastId);
    state = playPermanentEventAndResolve(state, PLAYER_1, wingedId, radagastId);
    expect(getCharacter(state, RESOURCE_PLAYER, RADAGAST).items.map(i => i.instanceId)).toEqual([wingedId]);
    expect(state.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === shifterId)).toBe(true);
  });

  // ── Rules 11–12: playable without Radagast, attaches when he is revealed ───

  test('playable bare when Radagast is not in play, and attaches the moment he enters play', () => {
    const org = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.FallenWizard,
          companies: [{ site: ISENGARD_FW, characters: [BOROMIR] }],
          hand: [WINGED, RADAGAST],
          siteDeck: [RHOSGOBEL],
          playDeck: makePlayDeck(),
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: ISENGARD_FW, characters: [] }],
          hand: [],
          siteDeck: [ISENGARD_FW],
          playDeck: makePlayDeck(),
        },
      ],
    });
    const actions = viableActions(org, PLAYER_1, 'play-permanent-event');
    expect(actions.length).toBe(1);
    expect((actions[0].action as { targetCharacterId?: unknown }).targetCharacterId).toBeUndefined();

    const bare = playPermanentEventAndResolve(org, PLAYER_1, findHandCardId(org, RESOURCE_PLAYER, WINGED));
    expect(bare.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.definitionId === WINGED)).toBe(true);
    expect(bare.players[RESOURCE_PLAYER].stagePoints).toBe(1);

    const playRadagast = viablePlayCharacterActions(bare, PLAYER_1).find(a => a.characterInstanceId
      === findHandCardId(bare, RESOURCE_PLAYER, RADAGAST));
    expect(playRadagast).toBeDefined();
    const revealed = dispatch(bare, playRadagast!);
    expect(revealed.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.definitionId === WINGED)).toBe(false);
    expect(getCharacter(revealed, RESOURCE_PLAYER, RADAGAST).items.some(i => i.definitionId === WINGED)).toBe(true);
    assertEveryInstanceReachable(revealed);
  });
});
