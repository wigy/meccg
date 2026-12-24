/**
 * @module tw-294.test
 *
 * Card test: Old Road (tw-294)
 * Type: hero-resource-event (short, wizard alignment)
 * Text: "Tap a character at a untapped Haven [{H}] during the site phase. The
 *   character makes an attempt to bring a faction into play (reveal the
 *   faction with the card). The length of the site path from this Haven to
 *   the site at which the faction can be played must be two or less (this
 *   must be verified by an available site card). The influence check for this
 *   attempt is modified by -1 and is not modified by the influencing
 *   character's direct influence. If the attempt is successful tap the
 *   character's site. May be used to influence an opponent's faction only when
 *   you are attempting to bring your copy of the faction into play. Cannot be
 *   included in a Fallen-wizard's deck."
 *
 * Effects:
 * | # | Effect                                              | Status      | Notes                                         |
 * |---|-----------------------------------------------------|-------------|-----------------------------------------------|
 * | 1 | deck-restriction: excluded from Fallen-wizard decks | IMPLEMENTED | rule 1.18                                     |
 * | 2 | play-window: site / play-resources                  | IMPLEMENTED | not offered in other phases                   |
 * | 3 | remote-faction-influence (path ≤ 2, -1, no DI,      | IMPLEMENTED | new DSL primitive (this certification)        |
 * |   | opponent faction only with identical reveal)        |             |                                               |
 *
 * Fixtures: Rivendell (haven). Bree (nearest haven Rivendell, path
 * wilderness+wilderness = 2) hosts Rangers of the North (influence # 10,
 * Dúnedain +1). Dunnish Clan-hold (Rivendell, 3 wildernesses) hosts
 * Dunlendings — out of reach. Aragorn II: dúnadan, DI 3, +2 DI against
 * Rangers of the North (both ignored by Old Road).
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, CardStatus,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, ELROND, GALADRIEL,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH, BREE, DUNNISH_CLAN_HOLD,
  RANGERS_OF_THE_NORTH, DUNLENDINGS,
  findCharInstanceId, dispatch, viableActions,
  makeSitePhase, resolveChain,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import type {
  CardDefinitionId, CardInstanceId, InfluenceAttemptAction, OpponentInfluenceAttemptAction,
} from '../../index.js';
import { computeLegalActions } from '../../index.js';

const OLD_ROAD = 'tw-294' as CardDefinitionId;

describe('Old Road (tw-294)', () => {
  beforeEach(() => resetMint());

  // ── Offering the remote attempt ─────────────────────────────────────────

  test('a character at an untapped Haven may influence a faction whose site is ≤ 2 regions away (Bree), need ignores DI and adds -1', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        recompute: true,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE, MORIA] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    const oldRoadId = state.players[RESOURCE_PLAYER].hand[0].instanceId;
    const rangersId = state.players[RESOURCE_PLAYER].hand[1].instanceId;

    const attempts = viableActions(state, PLAYER_1, 'influence-attempt').map(ea => ea.action as InfluenceAttemptAction);
    expect(attempts).toHaveLength(1);
    expect(attempts[0].factionInstanceId).toBe(rangersId);
    expect(attempts[0].influencingCharacterId).toBe(findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN));
    expect(attempts[0].viaRemoteInfluence).toEqual({ eventInstanceId: oldRoadId, siteDefinitionId: BREE });
    // influence # 10 − Dúnedain standard modification (+1) − Old Road (−1);
    // Aragorn's DI 3 and his +2 DI against Rangers of the North do not count.
    expect(attempts[0].need).toBe(10);

    // Old Road is not offered as a plain short event.
    expect(viableActions(state, PLAYER_1, 'play-short-event')).toHaveLength(0);
  });

  test('the site path must be verified by an available site card (Bree not in the location deck → not playable)', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [MORIA] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    expect(viableActions(state, PLAYER_1, 'influence-attempt')).toHaveLength(0);
  });

  test('a faction whose site path is longer than two regions (Dunnish Clan-hold, 3) cannot be reached', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, DUNLENDINGS], siteDeck: [DUNNISH_CLAN_HOLD] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    expect(viableActions(state, PLAYER_1, 'influence-attempt')).toHaveLength(0);
  });

  test('not playable away from a Haven', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        players: [
          { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    expect(viableActions(state, PLAYER_1, 'influence-attempt')).toHaveLength(0);
  });

  test('not playable at a tapped Haven', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Site,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const p1 = base.players[RESOURCE_PLAYER];
    const company = p1.companies[0];
    const tapped = {
      ...base,
      players: [
        { ...p1, companies: [{ ...company, currentSite: { ...company.currentSite!, status: CardStatus.Tapped } }] },
        base.players[HAZARD_PLAYER],
      ] as typeof base.players,
      phaseState: makeSitePhase(),
    };
    expect(viableActions(tapped, PLAYER_1, 'influence-attempt')).toHaveLength(0);
  });

  test('a tapped character cannot make the attempt', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Site,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [{ defId: ARAGORN, status: CardStatus.Tapped }] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    expect(viableActions({ ...base, phaseState: makeSitePhase() }, PLAYER_1, 'influence-attempt')).toHaveLength(0);
  });

  test('only during the site phase — not offered in the organization phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const oldRoadId = state.players[RESOURCE_PLAYER].hand[0].instanceId;
    const offered = computeLegalActions(state, PLAYER_1)
      .filter(ea => ea.viable && (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === oldRoadId);
    expect(offered).toHaveLength(0);
  });

  // ── Resolving the attempt ───────────────────────────────────────────────

  test('success: Old Road discarded, character tapped, faction in play, the Haven tapped', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        recompute: true,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    const oldRoadId = state.players[RESOURCE_PLAYER].hand[0].instanceId;
    const rangersId = state.players[RESOURCE_PLAYER].hand[1].instanceId;
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const attempt = viableActions(state, PLAYER_1, 'influence-attempt')[0].action;

    const declared = dispatch(state, attempt);
    expect(declared.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === oldRoadId)).toBe(true);
    expect(declared.players[RESOURCE_PLAYER].hand).toHaveLength(0);
    expect(declared.players[RESOURCE_PLAYER].characters[aragornId].status).toBe(CardStatus.Tapped);

    const afterChain = resolveChain(declared);
    const roll = viableActions(afterChain, PLAYER_1, 'faction-influence-roll')[0].action as { need: number };
    expect(roll.need).toBe(10);
    const resolved = dispatch({ ...afterChain, cheatRollTotal: 10 }, roll as never);
    expect(resolved.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === rangersId)).toBe(true);
    expect(resolved.players[RESOURCE_PLAYER].companies[0].currentSite!.status).toBe(CardStatus.Tapped);
  });

  test('failure (roll 9 < need 10): faction discarded, the Haven stays untapped', () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        recompute: true,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    const rangersId = state.players[RESOURCE_PLAYER].hand[1].instanceId;
    const attempt = viableActions(state, PLAYER_1, 'influence-attempt')[0].action;
    const afterChain = resolveChain(dispatch(state, attempt));
    const roll = viableActions(afterChain, PLAYER_1, 'faction-influence-roll')[0].action;
    const resolved = dispatch({ ...afterChain, cheatRollTotal: 9 }, roll);
    expect(resolved.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === rangersId)).toBe(false);
    expect(resolved.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === rangersId)).toBe(true);
    expect(resolved.players[RESOURCE_PLAYER].companies[0].currentSite!.status).toBe(CardStatus.Untapped);
  });

  // ── Opponent's faction: only while revealing your copy ──────────────────

  test("an opponent's faction may be influenced only with the identical faction revealed", () => {
    const withCopy = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        recompute: true,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
          {
            id: PLAYER_2, companies: [{ site: LORIEN, characters: [ELROND, GALADRIEL] }], hand: [], siteDeck: [MINAS_TIRITH],
            cardsInPlay: [{ instanceId: 'opp-rangers' as CardInstanceId, definitionId: RANGERS_OF_THE_NORTH, status: CardStatus.Untapped }],
          },
        ],
      }),
      phaseState: makeSitePhase(),
      turnNumber: 3,
    };
    const copyId = withCopy.players[RESOURCE_PLAYER].hand[1].instanceId;
    const remoteOpp = viableActions(withCopy, PLAYER_1, 'opponent-influence-attempt')
      .map(ea => ea.action as OpponentInfluenceAttemptAction)
      .filter(a => a.viaRemoteInfluence !== undefined);
    expect(remoteOpp).toHaveLength(1);
    expect(remoteOpp[0].targetInstanceId).toBe('opp-rangers');
    expect(remoteOpp[0].revealedCardInstanceId).toBe(copyId);
    // No remote attempt on the opponent's faction without a reveal.
    expect(remoteOpp.every(a => a.revealedCardInstanceId !== undefined)).toBe(true);

    const withoutCopy = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD], siteDeck: [BREE] },
          {
            id: PLAYER_2, companies: [{ site: LORIEN, characters: [ELROND] }], hand: [], siteDeck: [MINAS_TIRITH],
            cardsInPlay: [{ instanceId: 'opp-rangers' as CardInstanceId, definitionId: RANGERS_OF_THE_NORTH, status: CardStatus.Untapped }],
          },
        ],
      }),
      phaseState: makeSitePhase(),
      turnNumber: 3,
    };
    expect(viableActions(withoutCopy, PLAYER_1, 'opponent-influence-attempt')
      .filter(ea => (ea.action as OpponentInfluenceAttemptAction).viaRemoteInfluence !== undefined)).toHaveLength(0);
  });

  test("opponent's faction: DI not counted, -1 applied, success discards it and taps the Haven", () => {
    const state = {
      ...buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.Site,
        recompute: true,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [OLD_ROAD, RANGERS_OF_THE_NORTH], siteDeck: [BREE] },
          {
            id: PLAYER_2, companies: [{ site: LORIEN, characters: [ELROND, GALADRIEL] }], hand: [], siteDeck: [MINAS_TIRITH],
            cardsInPlay: [{ instanceId: 'opp-rangers' as CardInstanceId, definitionId: RANGERS_OF_THE_NORTH, status: CardStatus.Untapped }],
          },
        ],
      }),
      phaseState: makeSitePhase(),
      turnNumber: 3,
    };
    const oldRoadId = state.players[RESOURCE_PLAYER].hand[0].instanceId;
    const attempt = viableActions(state, PLAYER_1, 'opponent-influence-attempt')
      .map(ea => ea.action as OpponentInfluenceAttemptAction)
      .find(a => a.viaRemoteInfluence !== undefined)!;

    const declared = dispatch({ ...state, cheatRollTotal: 12 }, attempt);
    expect(declared.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === oldRoadId)).toBe(true);
    const pending = declared.pendingResolutions.find(r => r.kind.type === 'opponent-influence-defend');
    expect(pending).toBeDefined();
    const queued = (pending!.kind as { attempt: { influencerDI: number; boostModifier?: number; targetMind: number } }).attempt;
    expect(queued.influencerDI).toBe(0);
    expect(queued.boostModifier).toBe(-1);
    expect(queued.targetMind).toBe(0);

    // Elrond (10) + Galadriel (9) leave 1 unused GI: 12 + 0 − 1 − 2 − 1 = 8 > 0.
    const defend = viableActions(declared, PLAYER_2, 'opponent-influence-defend')[0].action;
    const resolved = dispatch({ ...declared, cheatRollTotal: 2 }, defend);
    expect(resolved.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === 'opp-rangers')).toBe(false);
    expect(resolved.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === 'opp-rangers')).toBe(true);
    expect(resolved.players[RESOURCE_PLAYER].companies[0].currentSite!.status).toBe(CardStatus.Tapped);
  });
});
