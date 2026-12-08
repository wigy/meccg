/**
 * @module le-237.test
 *
 * Card test: Swarm of Bats (le-237)
 * Type: minion-resource-event (permanent, company-targeting)
 * Alignment: ringwraith
 * Text:
 *   "Playable at a Darkhaven [{DH}], Shadow-hold [{S}], or Dark-hold [{D}] during the
 *    organization phase on an overt company that has more than one Orc. Any attack
 *    against this company has its prowess and body modified by -1. Discard this card
 *    if a character leaves the company for any reason. Cannot be duplicated on a
 *    given company."
 *
 * Effects:
 * | # | Effect Type          | Status | Notes                                                   |
 * |---|----------------------|--------|---------------------------------------------------------|
 * | 1 | play-target: company | OK     | filter: siteType∈[haven,shadow-hold,dark-hold], overt,  |
 * |   |                      |        | orcCount≥2 — organization-events.ts                     |
 * | 2 | stat-modifier prowess| OK     | -1 to all-attacks, company-scoped — resolver.ts         |
 * | 3 | stat-modifier body   | OK     | -1 to all-attacks, company-scoped — resolver.ts         |
 * | 4 | on-event:character-  | OK     | sweepDepartureEvents — reducer-utils.ts                 |
 * |   | leaves-company       |        | (a character joining does NOT discard it)                |
 * | 5 | duplication-limit    | OK     | scope=company, max=1 — organization-events.ts           |
 *
 * Fixtures:
 *   - GORBAG (le-11): orc character, mind 6
 *   - ORC_CAPTAIN (le-31): orc character, mind 3
 *   - ASTERNAK (le-1): man character, mind 3 (not an orc)
 *   - WULUAG (as-6): troll character (overt but not orc), mind 4
 *   - DOL_GULDUR (le-367): siteType=haven (darkhaven)
 *   - MORIA_MINION (le-392): siteType=shadow-hold; auto-attack Orcs 4s/7p
 *   - BARAD_DUR (le-352): siteType=dark-hold
 *   - BAG_END_MINION (le-350): siteType=free-hold (not valid for Swarm)
 *   - MOUNT_GUNDABAD (le-395): siteType=shadow-hold
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint,
  buildSitePhaseState, makeMHState,
  PLAYER_1, PLAYER_2,
  Phase, Alignment, CardStatus,
  viableActions,
  companyIdAt, mint,
  playPermanentEventAndResolve,
  handCardId,
  addP1CardsInPlay,
  dispatch, findCharInstanceId,
  autoMergeNonHavenCompanies,
  setupAutoAttackStep,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import type { CardDefinitionId, CardInPlay, CardInstanceId, CombatState } from '../../index.js';
import { reduce } from '../../engine/reducer.js';
import { resolveAttackBody } from '../../engine/effects/index.js';
import { buildInPlayNames } from '../../engine/recompute-derived.js';
import { Race } from '../../index.js';

const SWARM_OF_BATS = 'le-237' as CardDefinitionId;

const GORBAG = 'le-11' as CardDefinitionId;         // orc, mind 6, prowess 6
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;    // orc, mind 3
const ASTERNAK = 'le-1' as CardDefinitionId;         // man, mind 3 (not orc)
const WULUAG = 'as-6' as CardDefinitionId;           // troll, mind 4 (overt, not orc)

const DOL_GULDUR = 'le-367' as CardDefinitionId;    // haven (darkhaven)
const MORIA_MINION = 'le-392' as CardDefinitionId;  // shadow-hold; auto-attack Orcs 4s/7p
const BARAD_DUR = 'le-352' as CardDefinitionId;     // dark-hold
const BAG_END_MINION = 'le-350' as CardDefinitionId; // free-hold (not valid)
const MOUNT_GUNDABAD = 'le-395' as CardDefinitionId; // shadow-hold

// ─── Helper ──────────────────────────────────────────────────────────────────

/** Add Swarm of Bats to P1's cardsInPlay bound to the P1 company. */
function addSwarmToP1Company(state: ReturnType<typeof buildTestState>): ReturnType<typeof buildTestState> {
  const compId = companyIdAt(state, RESOURCE_PLAYER);
  const swarmInstance: CardInPlay = {
    instanceId: mint(),
    definitionId: SWARM_OF_BATS,
    status: CardStatus.Untapped,
    companyId: compId,
  };
  return addP1CardsInPlay(state, [swarmInstance]);
}

describe('Swarm of Bats (le-237)', () => {
  beforeEach(() => resetMint());

  // ─── Play restriction: valid site types ──────────────────────────────────

  test('playable at a Darkhaven (siteType=haven) with 2+ Orcs', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as { targetCompanyId?: unknown }).targetCompanyId).toBe(
      companyIdAt(state, RESOURCE_PLAYER),
    );
  });

  test('NOT playable outside the organization phase ("during the organization phase")', () => {
    // Regression: the card declared no phase gate, so the permanent-event
    // emitter offered it in every resource-play window (movement/hazard,
    // site, end-of-turn) despite the printed restriction.
    const state = buildTestState({
      phase: Phase.EndOfTurn,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('playable at a Shadow-hold with 2+ Orcs', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: MORIA_MINION, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(1);
  });

  test('playable at a Dark-hold with 2+ Orcs', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: BARAD_DUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(1);
  });

  test('NOT playable at a Free-hold', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: BAG_END_MINION, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(0);
  });

  // ─── Play restriction: more than one Orc ─────────────────────────────────

  test('NOT playable when company has exactly one Orc', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ASTERNAK] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(0);
  });

  test('NOT playable when company has no Orcs (Troll + Man overt company)', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [WULUAG, ASTERNAK] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });
    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(0);
  });

  // ─── After resolve: card in cardsInPlay bound to company ─────────────────

  test('resolves to cardsInPlay with companyId bound to the target company', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });

    const swarmId = handCardId(state, RESOURCE_PLAYER);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const after = playPermanentEventAndResolve(state, PLAYER_1, swarmId, undefined, { targetCompanyId: companyId });

    const swarmInPlay = after.players[RESOURCE_PLAYER].cardsInPlay.find(
      c => c.definitionId === SWARM_OF_BATS,
    );
    expect(swarmInPlay).toBeDefined();
    expect(swarmInPlay!.companyId).toBe(companyId);
  });

  // ─── Attack modification: prowess -1 (via automatic attack) ─────────────

  test('automatic attack at a site against the bound company has prowess reduced by 1', () => {
    // MORIA_MINION auto-attack: Orcs, 4 strikes, prowess 7
    // With Swarm of Bats: prowess should be 7 - 1 = 6
    const base = buildSitePhaseState({
      site: MORIA_MINION,
      characters: [GORBAG, ORC_CAPTAIN],
    });

    const withSwarm = addSwarmToP1Company(base);
    const attackState = setupAutoAttackStep(withSwarm);

    // Trigger the automatic attack with pass
    const result = reduce(attackState, { type: 'pass', player: PLAYER_1 });
    expect(result.error).toBeUndefined();
    expect(result.state.combat).toBeDefined();
    // MORIA_MINION Orcs: base 7, reduced by Swarm to 6
    expect(result.state.combat!.strikeProwess).toBe(6);
  });

  test('automatic attack against a company WITHOUT Swarm has unmodified prowess', () => {
    // Same setup but no Swarm in cardsInPlay — verify baseline is 7
    const base = buildSitePhaseState({
      site: MORIA_MINION,
      characters: [GORBAG, ORC_CAPTAIN],
    });

    const attackState = setupAutoAttackStep(base);
    const result = reduce(attackState, { type: 'pass', player: PLAYER_1 });
    expect(result.error).toBeUndefined();
    expect(result.state.combat).toBeDefined();
    // No Swarm — baseline prowess is 7
    expect(result.state.combat!.strikeProwess).toBe(7);
  });

  // ─── Attack modification: body -1 (via resolver) ─────────────────────────

  test('attack body is reduced by 1 for the bound company', () => {
    const base = buildSitePhaseState({
      site: MORIA_MINION,
      characters: [GORBAG, ORC_CAPTAIN],
    });

    const compId = companyIdAt(base, RESOURCE_PLAYER);
    const withSwarm = addSwarmToP1Company(base);

    // Verify that resolveAttackBody subtracts 1 for the bound company
    const inPlayNames = buildInPlayNames(withSwarm);
    const bodyWithSwarm = resolveAttackBody(withSwarm, 8, inPlayNames, Race.Orc, { companyId: compId });
    const bodyWithout = resolveAttackBody(base, 8, inPlayNames, Race.Orc, { companyId: compId });

    expect(bodyWithout).toBe(8);    // baseline
    expect(bodyWithSwarm).toBe(7);  // reduced by 1
  });

  test('attack body is NOT reduced for a different company', () => {
    const base = buildSitePhaseState({
      site: MORIA_MINION,
      characters: [GORBAG, ORC_CAPTAIN],
    });

    // Swarm bound to P1 company; asking about P2 company — should not reduce
    const p2CompId = companyIdAt(base, HAZARD_PLAYER);
    const withSwarm = addSwarmToP1Company(base);

    const inPlayNames = buildInPlayNames(withSwarm);
    const body = resolveAttackBody(withSwarm, 8, inPlayNames, Race.Orc, { companyId: p2CompId });
    expect(body).toBe(8); // Swarm is on P1's company, not P2's
  });

  // ─── Discard when character leaves ───────────────────────────────────────

  test('discards from cardsInPlay when a character splits from the company', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });

    const swarmId = handCardId(state, RESOURCE_PLAYER);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const withSwarm = playPermanentEventAndResolve(state, PLAYER_1, swarmId, undefined, { targetCompanyId: companyId });

    expect(withSwarm.players[RESOURCE_PLAYER].cardsInPlay).toHaveLength(1);

    // Orc Captain (second character in company) leaves via split-company
    const orcCaptainInstId = withSwarm.players[RESOURCE_PLAYER].companies[0].characters[1];
    const splitResult = reduce(withSwarm, {
      type: 'split-company',
      player: PLAYER_1,
      sourceCompanyId: companyId,
      characterId: orcCaptainInstId,
    });
    expect(splitResult.error).toBeUndefined();
    const afterSplit = splitResult.state;

    // Swarm must be discarded — membership changed
    expect(afterSplit.players[RESOURCE_PLAYER].cardsInPlay).toHaveLength(0);
    expect(
      afterSplit.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === SWARM_OF_BATS),
    ).toBe(true);
  });

  test('stays in play when another company auto-joins it at a non-haven site (rule 2.IV.6)', () => {
    // Bug report (game mvj4blbj-kkinem, stateSeq 1267): a lone character's
    // company at Mount Gundabad auto-joined the Swarm's company there at the
    // end of the site phase and the Swarm was discarded, although no
    // character left the company — the card only discards on a departure.
    const built = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [
            { site: MOUNT_GUNDABAD, characters: [GORBAG, ORC_CAPTAIN] },
            { site: MOUNT_GUNDABAD, characters: [WULUAG] },
          ],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [],
        },
      ],
    });

    const targetCompanyId = companyIdAt(built, RESOURCE_PLAYER, 0);
    const swarm: CardInPlay = {
      instanceId: mint(),
      definitionId: SWARM_OF_BATS,
      status: CardStatus.Untapped,
      companyId: targetCompanyId,
    };
    const sharedSite = built.players[RESOURCE_PLAYER].companies[0].currentSite!;
    const state = {
      ...built,
      players: [
        {
          ...built.players[RESOURCE_PLAYER],
          companies: built.players[RESOURCE_PLAYER].companies.map((c, i) =>
            i === 1 ? { ...c, currentSite: sharedSite, siteCardOwned: false } : c,
          ),
          cardsInPlay: [swarm],
        },
        built.players[HAZARD_PLAYER],
      ] as typeof built.players,
    };

    const merged = autoMergeNonHavenCompanies(state, RESOURCE_PLAYER);

    expect(merged.players[RESOURCE_PLAYER].companies).toHaveLength(1);
    expect(merged.players[RESOURCE_PLAYER].companies[0].characters).toHaveLength(3);
    expect(merged.players[RESOURCE_PLAYER].cardsInPlay.map(c => c.instanceId)).toContain(swarm.instanceId);
    expect(merged.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === SWARM_OF_BATS)).toBe(false);
  });

  test('stays in play when a character joins via merge-companies', () => {
    const base = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN, WULUAG] }],
          hand: [],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [],
        },
      ],
    });

    // Split Wuluag off first, then bind the Swarm to the remaining Orc company.
    const companyId = companyIdAt(base, RESOURCE_PLAYER, 0);
    const split = dispatch(base, {
      type: 'split-company',
      player: PLAYER_1,
      sourceCompanyId: companyId,
      characterId: findCharInstanceId(base, RESOURCE_PLAYER, WULUAG),
    });
    const withSwarm = addSwarmToP1Company(split);
    const swarmId = withSwarm.players[RESOURCE_PLAYER].cardsInPlay[0].instanceId;

    const after = dispatch(withSwarm, {
      type: 'merge-companies',
      player: PLAYER_1,
      sourceCompanyId: companyIdAt(withSwarm, RESOURCE_PLAYER, 1),
      targetCompanyId: companyId,
    });

    expect(after.players[RESOURCE_PLAYER].companies).toHaveLength(1);
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.map(c => c.instanceId)).toContain(swarmId);
  });

  // ─── Duplication limit: one per company ──────────────────────────────────

  test('cannot play a second copy on the same company', () => {
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: DOL_GULDUR, characters: [GORBAG, ORC_CAPTAIN] }],
          hand: [SWARM_OF_BATS],
          siteDeck: [MORIA_MINION],
        },
        {
          id: PLAYER_2,
          companies: [{ site: BARAD_DUR, characters: [ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
      ],
    });

    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const existingSwarm: CardInPlay = {
      instanceId: mint(),
      definitionId: SWARM_OF_BATS,
      status: CardStatus.Untapped,
      companyId,
    };
    const withExisting = addP1CardsInPlay(state, [existingSwarm]);

    const actions = viableActions(withExisting, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(0);
  });

  test('discarded when a character is eliminated in an attack that ends in a trophy offer', () => {
    // Gorbag (Orc) defeated his strike, Asternak is about to fail his body
    // check and be eliminated. Fury of the Iron Crown (tw-492) forced the
    // creature into the kill pile, so Gorbag may take it as a trophy — the
    // combat pauses in the trophy-offer phase. Asternak already left the
    // company, so Swarm of Bats must be gone before the defender chooses.
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: MORIA_MINION, characters: [GORBAG, ORC_CAPTAIN, ASTERNAK] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
        { id: PLAYER_2, companies: [{ site: BARAD_DUR, characters: [WULUAG] }], hand: [], siteDeck: [MOUNT_GUNDABAD] },
      ],
    });
    const withSwarm = addSwarmToP1Company(base);
    const swarmId = withSwarm.players[RESOURCE_PLAYER].cardsInPlay[0].instanceId;
    const creatureId = 'trophy-creature-1' as CardInstanceId;
    const creature: CardInPlay = { instanceId: creatureId, definitionId: 'tw-072' as CardDefinitionId, status: CardStatus.Untapped };
    const gorbagId = findCharInstanceId(withSwarm, RESOURCE_PLAYER, GORBAG);
    const asternakId = findCharInstanceId(withSwarm, RESOURCE_PLAYER, ASTERNAK);
    const combat: CombatState = {
      attackSource: { type: 'creature', instanceId: creatureId },
      companyId: companyIdAt(withSwarm, RESOURCE_PLAYER),
      defendingPlayerId: PLAYER_1,
      attackingPlayerId: PLAYER_2,
      strikesTotal: 2,
      strikeProwess: 30,
      creatureBody: null,
      creatureRace: Race.Orc,
      strikeAssignments: [
        { characterId: gorbagId, excessStrikes: 0, resolved: true, result: 'success' },
        { characterId: asternakId, excessStrikes: 0, resolved: true, result: 'wounded', wasAlreadyWounded: false },
      ],
      currentStrikeIndex: 1,
      phase: 'body-check',
      assignmentPhase: 'done',
      bodyCheckTarget: 'character',
      detainment: false,
      forcedCreatureKillOnResolution: {},
    };
    const ready = {
      ...withSwarm,
      players: withSwarm.players.map((p, i) =>
        i === HAZARD_PLAYER ? { ...p, cardsInPlay: [...p.cardsInPlay, creature] } : p,
      ) as unknown as typeof withSwarm.players,
      phaseState: makeMHState(),
      combat,
      cheatRollTotal: 12,
    };

    const after = dispatch(ready, viableActions(ready, PLAYER_2, 'body-check-roll')[0].action);

    // Asternak was eliminated and left the company…
    expect(after.players[RESOURCE_PLAYER].companies[0].characters).not.toContain(asternakId);
    // …the combat pauses for Gorbag's trophy choice…
    expect(after.combat?.phase).toBe('trophy-offer');
    expect(after.combat?.trophyEligibleCharacters).toEqual([gorbagId]);
    // …and Swarm of Bats is already discarded, since a character left.
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === swarmId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === swarmId)).toBe(true);

    // Taking the trophy finishes the combat without resurrecting the event.
    const taken = dispatch(after, viableActions(after, PLAYER_1, 'take-trophy')[0].action);
    expect(taken.combat).toBeNull();
    expect(taken.players[RESOURCE_PLAYER].characters[gorbagId as string].trophies?.map(c => c.instanceId)).toEqual([creatureId]);
    expect(taken.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === swarmId)).toBe(false);
  });
});
