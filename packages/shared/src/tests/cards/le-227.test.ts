/**
 * @module le-227.test
 *
 * Card test: Seize Prisoners (le-227)
 * Type: minion-resource-event (permanent), alignment ringwraith, non-unique.
 * Marshalling Points: 2 misc — received only once stored.
 *
 * Card text:
 *   "Playable during the site phase at an already tapped Free-hold [{F}]. The
 *    company faces an attack (attack type as first automatic-attack at site—3
 *    strikes with 8 prowess). If no characters are untapped after the attack,
 *    discard Seize Prisoners. Otherwise, tap a character in the company and put
 *    Seize Prisoners under his control. No marshalling points are received and
 *    that character may not untap until Seize Prisoners is stored at a
 *    Darkhaven [{DH}], Shadow-hold [{S}], or Dark-hold [{D}] during his
 *    organization phase. Cannot be duplicated at a given site."
 *
 * Effects (the minion mirror of Rescue Prisoners tw-315):
 *   1. `play-target` site, filter `siteType: free-hold`.
 *   2. `play-flag tapped-site-only`.
 *   3. `play-target` character (post-attack bearer, any untapped member).
 *   4. `storable-at` haven (a minion haven is a Darkhaven) / shadow-hold /
 *      dark-hold, 2 misc MP.
 *   5. `duplication-limit` scope site, max 1.
 *   6. `trigger-attack-on-play` 3 strikes × 8 prowess with
 *      `creatureTypeFromSiteAutoAttack` (race copied from the site's first
 *      automatic-attack) and `keepMandatory` ("tap a character" — no decline).
 *   7. `play-flag bearer-cannot-untap-until-stored`.
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  CardStatus, Phase,
  buildSitePhaseState, buildTestState, makePlayDeck, resetMint, mint,
  viableActions, playPermanentEventAndResolve, runCardTriggeredAttackCombat,
  findCharInstanceId, attachItemToChar, addToPile, dispatch,
} from '../test-helpers.js';
import type { CardDefinitionId, PlayPermanentEventAction, SelectCardBearerAction, GameState } from '../../index.js';
import { Alignment } from '../../index.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';

const SEIZE_PRISONERS = 'le-227' as CardDefinitionId;

const GORBAG = 'le-11' as CardDefinitionId;
const SHAGRAT = 'le-39' as CardDefinitionId;
const GRISHNAKH = 'le-12' as CardDefinitionId;
const LAGDUF = 'le-18' as CardDefinitionId;

const EDORAS_LE = 'le-372' as CardDefinitionId;          // free-hold, first auto-attack Men
const THRANDUILS_HALLS_LE = 'le-408' as CardDefinitionId; // free-hold, first auto-attack Elves
const MOUNT_GUNDABAD = 'le-395' as CardDefinitionId;     // shadow-hold
const CIRITH_UNGOL = 'le-362' as CardDefinitionId;       // dark-hold
const DOL_GULDUR = 'le-367' as CardDefinitionId;         // Darkhaven
const VARIAG_CAMP = 'le-411' as CardDefinitionId;        // border-hold
const BAG_END_LE = 'le-350' as CardDefinitionId;          // free-hold, first auto-attack Hobbits
const CARN_DUM = 'le-359' as CardDefinitionId;            // Darkhaven (opponent/site-deck filler)

const FOUR_ORCS = [GORBAG, SHAGRAT, GRISHNAKH, LAGDUF];

const untapPhase = {
  phase: Phase.Untap,
  untapped: false,
  hazardSideboardDestination: null,
  hazardSideboardFetched: 0,
  hazardSideboardAccessed: false,
  resourcePlayerPassed: false,
  hazardPlayerPassed: false,
} as unknown as GameState['phaseState'];

describe('Seize Prisoners (le-227)', () => {
  beforeEach(() => resetMint());

  // ── Play restrictions ──

  test('NOT playable during the organization phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Ringwraith,
          companies: [{ site: EDORAS_LE, characters: [GORBAG] }],
          hand: [SEIZE_PRISONERS], siteDeck: [CARN_DUM], playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: CARN_DUM, characters: [SHAGRAT] }], hand: [], siteDeck: [CARN_DUM] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable at an untapped Free-hold', () => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site: EDORAS_LE, characters: [GORBAG], hand: [SEIZE_PRISONERS],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable at a tapped Shadow-hold or Border-hold', () => {
    for (const site of [MOUNT_GUNDABAD, VARIAG_CAMP]) {
      const state = buildSitePhaseState({
        alignment: Alignment.Ringwraith, site, siteStatus: CardStatus.Tapped,
        characters: [GORBAG], hand: [SEIZE_PRISONERS],
      });
      expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
    }
  });

  test('IS playable at an already tapped Free-hold, bearer chosen after the attack', () => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site: EDORAS_LE, siteStatus: CardStatus.Tapped,
      characters: [GORBAG], hand: [SEIZE_PRISONERS],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as PlayPermanentEventAction).targetCharacterId).toBeUndefined();
  });

  // ── The attack: race from the site's first automatic-attack, 3 × 8 ──

  test.each([
    [EDORAS_LE, 'man'],
    [THRANDUILS_HALLS_LE, 'elf'],
    [BAG_END_LE, 'hobbit'],
  ])('at %s the company faces a %s attack of 3 strikes with 8 prowess', (site, race) => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site, siteStatus: CardStatus.Tapped,
      characters: FOUR_ORCS, hand: [SEIZE_PRISONERS],
    });
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId);
    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikesTotal).toBe(3);
    expect(after.combat!.strikeProwess).toBe(8);
    expect(after.combat!.creatureRace).toBe(race);
  });

  // ── No untapped characters after the attack → discard ──

  test('discarded when no characters are untapped after the attack', () => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site: EDORAS_LE, siteStatus: CardStatus.Tapped,
      characters: [GORBAG, SHAGRAT, GRISHNAKH], hand: [SEIZE_PRISONERS],
    });
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const afterPlay = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId);
    const afterCombat = runCardTriggeredAttackCombat(afterPlay, [
      { characterDefId: GORBAG, roll: 12 },
      { characterDefId: SHAGRAT, roll: 12 },
      { characterDefId: GRISHNAKH, roll: 12 },
    ]);
    const p = afterCombat.players[RESOURCE_PLAYER];
    expect(p.discardPile.some(c => c.definitionId === SEIZE_PRISONERS)).toBe(true);
    expect(p.cardsInPlay.some(c => c.definitionId === SEIZE_PRISONERS)).toBe(false);
    expect(Object.values(p.characters).some(ch => ch.items.some(i => i.definitionId === SEIZE_PRISONERS))).toBe(false);
  });

  // ── Otherwise: mandatory tap + attach, bearer cannot untap ──

  test('otherwise a character MUST tap and take control; he cannot untap until stored', () => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site: EDORAS_LE, siteStatus: CardStatus.Tapped,
      characters: FOUR_ORCS, hand: [SEIZE_PRISONERS],
    });
    const lagdufId = findCharInstanceId(state, RESOURCE_PLAYER, LAGDUF);
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const afterPlay = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId);
    const afterCombat = runCardTriggeredAttackCombat(afterPlay, [
      { characterDefId: GORBAG, roll: 12 },
      { characterDefId: SHAGRAT, roll: 12 },
      { characterDefId: GRISHNAKH, roll: 12 },
    ]);
    expect(afterCombat.combat).toBeNull();

    // Only Lagduf is untapped: he is the sole choice and there is no decline.
    expect(viableActions(afterCombat, PLAYER_1, 'pass')).toHaveLength(0);
    const bearerActions = viableActions(afterCombat, PLAYER_1, 'select-card-bearer');
    expect(bearerActions).toHaveLength(1);
    expect((bearerActions[0].action as SelectCardBearerAction).characterId).toBe(lagdufId);

    const afterKeep = dispatch(afterCombat, bearerActions[0].action);
    const lagduf = afterKeep.players[RESOURCE_PLAYER].characters[lagdufId];
    expect(lagduf.status).toBe(CardStatus.Tapped);
    expect(lagduf.items.some(i => i.definitionId === SEIZE_PRISONERS)).toBe(true);
    expect(afterKeep.activeConstraints.some(
      c => c.kind.type === 'bearer-cannot-untap' && c.target.kind === 'character' && c.target.characterId === lagdufId,
    )).toBe(true);

    const afterUntap = dispatch({ ...afterKeep, phaseState: untapPhase }, { type: 'untap', player: PLAYER_1 });
    expect(afterUntap.players[RESOURCE_PLAYER].characters[lagdufId].status).toBe(CardStatus.Tapped);
    // The other (unencumbered) characters untap normally.
    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    expect(afterUntap.players[RESOURCE_PLAYER].characters[gorbagId].status).toBe(CardStatus.Untapped);
  });

  // ── Cannot be duplicated at a given site ──

  test('NOT playable when a copy is already in play at the same site', () => {
    const state = buildSitePhaseState({
      alignment: Alignment.Ringwraith, site: EDORAS_LE, siteStatus: CardStatus.Tapped,
      characters: [GORBAG, SHAGRAT], hand: [SEIZE_PRISONERS],
    });
    const withCopy = attachItemToChar(state, RESOURCE_PLAYER, GORBAG, SEIZE_PRISONERS);
    expect(viableActions(withCopy, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  // ── Storage at a Darkhaven, Shadow-hold or Dark-hold during organization ──

  test.each([
    [DOL_GULDUR, 1],
    [MOUNT_GUNDABAD, 1],
    [CIRITH_UNGOL, 1],
    [VARIAG_CAMP, 0],
    [EDORAS_LE, 0],
  ])('organization phase at %s offers %i store action(s)', (site, expected) => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Ringwraith,
          companies: [{ site, characters: [{ defId: GORBAG, items: [SEIZE_PRISONERS] }] }],
          hand: [], siteDeck: [CARN_DUM], playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: CARN_DUM, characters: [SHAGRAT] }], hand: [], siteDeck: [CARN_DUM] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'store-item')).toHaveLength(expected);
  });

  test('storing at a Darkhaven moves the card out of play', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [{ defId: GORBAG, items: [SEIZE_PRISONERS] }] }],
          hand: [], siteDeck: [CARN_DUM], playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: CARN_DUM, characters: [SHAGRAT] }], hand: [], siteDeck: [CARN_DUM] },
      ],
    });
    const gorbagId = findCharInstanceId(state, RESOURCE_PLAYER, GORBAG);
    const store = viableActions(state, PLAYER_1, 'store-item')[0];
    const after = dispatch(state, store.action);
    expect(after.players[RESOURCE_PLAYER].characters[gorbagId].items
      .some(i => i.definitionId === SEIZE_PRISONERS)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].killPile.some(c => c.definitionId === SEIZE_PRISONERS)).toBe(true);
  });

  // ── Marshalling points: none while carried, 2 misc once stored ──

  test('no marshalling points while carried by a character', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Ringwraith,
          companies: [{ site: EDORAS_LE, characters: [{ defId: GORBAG, items: [SEIZE_PRISONERS] }] }],
          hand: [], siteDeck: [CARN_DUM], playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: CARN_DUM, characters: [SHAGRAT] }], hand: [], siteDeck: [CARN_DUM] },
      ],
    });
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
  });

  test('2 misc marshalling points once stored', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1, alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG] }],
          hand: [], siteDeck: [CARN_DUM], playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: CARN_DUM, characters: [SHAGRAT] }], hand: [], siteDeck: [CARN_DUM] },
      ],
    });
    const stored = recomputeDerived(addToPile(base, RESOURCE_PLAYER, 'killPile', { instanceId: mint(), definitionId: SEIZE_PRISONERS }));
    expect(stored.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(2);
  });
});
