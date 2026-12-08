/**
 * @module le-5.test
 *
 * Card test: Carambor (le-5)
 * Type: minion-character
 * Effects: 1 (`tap-self-extra-mh-phase`, `source: "character"`)
 *
 * Card text:
 *   "Unique. May tap at the end of his company's movement/hazard phase to
 *    allow it to move to an additional site on the same turn. Another site
 *    card may be played and another movement/hazard phase immediately
 *    follows for his company. The new site path must contain at least one
 *    Wilderness [{w}]."
 *
 * Engine Support:
 * | # | Rule                                                            | Status      | Notes                                                          |
 * |---|-------------------------------------------------------------------|-------------|-----------------------------------------------------------------|
 * | 1 | Offers the tap when Carambor is untapped in the company          | IMPLEMENTED | `findTapSelfExtraMHPhaseSources` (no composition condition)            |
 * | 2 | An already-tapped Carambor offers nothing                        | IMPLEMENTED | untapped-status check in `findTapSelfExtraMHPhaseSources`              |
 * | 3 | Tapping Carambor grants an extra movement/hazard phase           | IMPLEMENTED | routes to the shared `extra-mh-move-offer` step                 |
 * | 4 | Destination offer restricted to sites with a Wilderness in path  | IMPLEMENTED | `requiresDestinationSitePathIncludes` filters `extraMHMoveDestinations` |
 * | 5 | Declining leaves the company untapped and finishes normally      | IMPLEMENTED | `pass` at `character-tap-mh-offer` → `finalizeCompanyMH`        |
 * | 6 | Declining keeps River's site-phase restriction at this site      | IMPLEMENTED | constraints swept only on `extra-mh-move`, not at the offer     |
 * | 7 | Tap is offered before the end-of-phase hand reset                | IMPLEMENTED | `endCompanyMH` enters `character-tap-mh-offer` ahead of `reset-hand` |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, dispatch, reduce, makeMHState, resolveChain,
  viableActions, viableFor,
  PLAYER_1, PLAYER_2,
  LEGOLAS, LORIEN,
  Phase,
} from '../test-helpers.js';
import { Alignment, CardStatus } from '../../index.js';
import type { CardDefinitionId, CardInstanceId, GameState, MovementHazardPhaseState } from '../../index.js';
import type { CharacterTapExtraMHPhaseAction, ExtraMHMoveAction } from '../../types/actions-movement-hazard.js';

const CARAMBOR = 'le-5' as CardDefinitionId;
const RIVER = 'tw-84' as CardDefinitionId;       // hazard-event: site-phase-do-nothing on arrival
const ETTENMOORS = 'le-373' as CardDefinitionId; // R&L, nearestHaven Carn Dûm
const CARN_DUM = 'le-359' as CardDefinitionId;   // minion haven (Carambor's homesite)
const BAG_END = 'le-350' as CardDefinitionId;    // free-hold, nearestHaven Carn Dûm, sitePath includes wilderness
const ZARAK_DUM = 'le-417' as CardDefinitionId;  // ruins-and-lairs, nearestHaven Carn Dûm, sitePath = [shadow] (no wilderness)
const IRON_DEEPS = 'dm-33' as CardDefinitionId;  // under-deeps (wizard); adjacent: Carn Dûm(0), Under-leas(6), Under-vaults(7)
const CARN_DUM_SURFACE = 'tw-380' as CardDefinitionId; // wizard haven — Iron-deeps' roll-0 surface site, sitePath includes wilderness
const MOUNT_GRAM = 'tw-415' as CardDefinitionId; // wizard, same region (Angmar) as Carn Dûm, sitePath includes wilderness — NOT Under-deeps-adjacent to Iron-deeps

/**
 * Build a movement/hazard `play-hazards` state for PLAYER_1's (Ringwraith)
 * company at Carn Dûm, with Carambor (at `status`) and both Bag End (has a
 * Wilderness in its site path) and Zarak Dûm (does not) reachable in the site
 * deck.
 */
function stateWithCarambor(status: CardStatus): GameState {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site: CARN_DUM, characters: [{ defId: CARAMBOR, status }] }],
        hand: [],
        siteDeck: [BAG_END, ZARAK_DUM],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
    ],
  });
  return { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
}

/** Both players pass the play-hazards step, ending the company's M/H phase. */
function passToAdvance(state: GameState): GameState {
  const afterP1 = dispatch(state, { type: 'pass', player: PLAYER_1 });
  return dispatch(afterP1, { type: 'pass', player: PLAYER_2 });
}

describe('Carambor (le-5)', () => {
  beforeEach(() => resetMint());

  test('offers the tap when Carambor is untapped in the company', () => {
    const state = passToAdvance(stateWithCarambor(CardStatus.Untapped));
    const mh = state.phaseState as MovementHazardPhaseState;
    expect(mh.step).toBe('character-tap-mh-offer');

    const tapActions = viableActions(state, PLAYER_1, 'character-tap-extra-mh-phase');
    expect(tapActions.length).toBe(1);
    expect(viableActions(state, PLAYER_1, 'pass').length).toBe(1);
  });

  test('does NOT offer the tap when Carambor is already tapped', () => {
    const state = passToAdvance(stateWithCarambor(CardStatus.Tapped));
    // No qualifying offer — the lone company finalizes straight to the Site phase.
    expect(state.phaseState.phase).toBe(Phase.Site);
  });

  test('tapping Carambor taps him and advances to the shared extra-mh-move-offer step, offering only Wilderness-path destinations', () => {
    const offered = passToAdvance(stateWithCarambor(CardStatus.Untapped));
    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;

    const tapAction: CharacterTapExtraMHPhaseAction = {
      type: 'character-tap-extra-mh-phase',
      player: PLAYER_1,
      companyId,
      characterInstanceId: caramborId,
    };
    const tapped = dispatch(offered, tapAction);
    const mh = tapped.phaseState as MovementHazardPhaseState;

    expect(mh.step).toBe('extra-mh-move-offer');
    expect(tapped.players[0].characters[caramborId].status).toBe(CardStatus.Tapped);

    const bagEndInst = tapped.players[0].siteDeck.find(s => s.definitionId === BAG_END)!;
    const zarakDumInst = tapped.players[0].siteDeck.find(s => s.definitionId === ZARAK_DUM)!;
    const extraMoves = viableActions(tapped, PLAYER_1, 'extra-mh-move')
      .map(ea => ea.action as ExtraMHMoveAction);

    // Bag End's site path contains a Wilderness — offered. Zarak Dûm's does
    // not — excluded, even though it is otherwise reachable from Carn Dûm.
    expect(extraMoves.some(a => a.destinationSite === bagEndInst.instanceId)).toBe(true);
    expect(extraMoves.some(a => a.destinationSite === zarakDumInst.instanceId)).toBe(false);
    expect(viableActions(tapped, PLAYER_1, 'pass').length).toBe(1);
  });

  test('with two qualifying bearers, tapping the second one taps exactly that character', () => {
    // Two Carambor copies are not deck-legal (unique), but the engine must
    // still resolve exactly the character the action names: legal actions
    // offer every qualifying bearer, so the handler must accept each one.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [CARAMBOR, CARAMBOR] }],
          hand: [],
          siteDeck: [BAG_END],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const offered = passToAdvance({ ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) });
    expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

    const [firstId, secondId] = offered.players[0].companies[0].characters;
    const offeredIds = viableActions(offered, PLAYER_1, 'character-tap-extra-mh-phase')
      .map(ea => (ea.action as CharacterTapExtraMHPhaseAction).characterInstanceId);
    expect(offeredIds).toEqual([firstId, secondId]);

    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase',
      player: PLAYER_1,
      companyId: offered.players[0].companies[0].id,
      characterInstanceId: secondId,
    });

    expect((tapped.phaseState as MovementHazardPhaseState).step).toBe('extra-mh-move-offer');
    expect(tapped.players[0].characters[secondId].status).toBe(CardStatus.Tapped);
    expect(tapped.players[0].characters[firstId].status).toBe(CardStatus.Untapped);
  });

  test('accepting the extra move re-enters a fresh movement/hazard phase at the new destination', () => {
    const offered = passToAdvance(stateWithCarambor(CardStatus.Untapped));
    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;

    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
    });
    const bagEndInst = tapped.players[0].siteDeck.find(s => s.definitionId === BAG_END)!;

    const moved = dispatch(tapped, {
      type: 'extra-mh-move', player: PLAYER_1, companyId, destinationSite: bagEndInst.instanceId,
    });
    const mh = moved.phaseState as MovementHazardPhaseState;

    expect(mh.step).toBe('reveal-new-site');
    expect(moved.players[0].companies[0].destinationSite?.definitionId).toBe(BAG_END);
    expect(mh.hazardsPlayedThisCompany).toBe(0);
  });

  test('rejects an extra-mh-move to a site without a Wilderness in its path even if forged directly', () => {
    const offered = passToAdvance(stateWithCarambor(CardStatus.Untapped));
    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;

    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
    });
    const zarakDumInst = tapped.players[0].siteDeck.find(s => s.definitionId === ZARAK_DUM)!;

    const result = reduce(tapped, {
      type: 'extra-mh-move', player: PLAYER_1, companyId, destinationSite: zarakDumInst.instanceId,
    });

    // The move is rejected — the reducer re-derives the same Wilderness-path
    // filter server-side, not just at the legal-action layer.
    expect(result.error).toBeDefined();
    expect((result.state.phaseState as MovementHazardPhaseState).step).toBe('extra-mh-move-offer');
    expect(result.state.players[0].companies[0].destinationSite?.definitionId).not.toBe(ZARAK_DUM);
  });

  test('declining the tap finishes the company and advances to the Site phase', () => {
    const offered = passToAdvance(stateWithCarambor(CardStatus.Untapped));
    expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

    const declined = dispatch(offered, { type: 'pass', player: PLAYER_1 });
    expect(declined.phaseState.phase).toBe(Phase.Site);

    // Carambor stays untapped — the player declined to use him.
    const caramborId = offered.players[0].companies[0].characters[0];
    expect(declined.players[0].characters[caramborId]?.status).toBe(CardStatus.Untapped);
  });

  test('viableFor never offers a play against the untapped-Carambor gate once tapped', () => {
    const state = passToAdvance(stateWithCarambor(CardStatus.Tapped));
    // Finalizes straight through — no character-tap-mh-offer step reachable.
    const actions = viableFor(state, PLAYER_1).map(a => a.action);
    expect(actions.some(a => a.type === 'character-tap-extra-mh-phase')).toBe(false);
  });

  // Bag End and Zarak Dûm are `ringwraith`-alignment site cards. A Fallen-wizard's
  // location deck legally includes them (CoE 1.4.F1: one copy of each hero site
  // and each minion site), so they must still be offered as extra-mh-move
  // destinations even though their alignment field doesn't equal 'fallen-wizard'.
  // Bug report (game mt4mes68-zk42ok, stateSeq 365): the extra-move offer only
  // scanned the site deck for candidates, so a site the player already has in
  // play via a different company (no unused copy left in the deck) was never
  // offered — even though CoE rule 2.II.7 lets a company declare movement to
  // "a specific site card at which the player already has a different
  // company". Mirrors the sibling-in-play candidate the org-phase
  // `plan-movement` offer already grants (rule 3.37 / 3.39).
  test('offers a site the player already has in play via a sibling company even with no copy left in the site deck', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [
            { site: CARN_DUM, characters: [{ defId: CARAMBOR, status: CardStatus.Untapped }] },
            { site: BAG_END, characters: [] },
          ],
          hand: [],
          // No Bag End copy left in the site deck — the sibling company
          // already used the only physical copy to reach Bag End.
          siteDeck: [ZARAK_DUM],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const siblingCompanyId = base.players[0].companies[1].id;
    const offered = passToAdvance({
      ...base,
      phaseState: makeMHState({ activeCompanyIndex: 0, handledCompanyIds: [siblingCompanyId] }),
    });
    expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;
    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
    });

    const bagEndSiblingInst = tapped.players[0].companies[1].currentSite!;
    const extraMoves = viableActions(tapped, PLAYER_1, 'extra-mh-move')
      .map(ea => ea.action as ExtraMHMoveAction);

    expect(extraMoves.some(a => a.destinationSite === bagEndSiblingInst.instanceId)).toBe(true);

    const moved = dispatch(tapped, {
      type: 'extra-mh-move', player: PLAYER_1, companyId, destinationSite: bagEndSiblingInst.instanceId,
    });
    expect(moved.players[0].companies[0].destinationSite?.instanceId).toBe(bagEndSiblingInst.instanceId);
    // The shared instance isn't drawn from the deck — it wasn't there.
    expect(moved.players[0].siteDeck.some(s => s.definitionId === BAG_END)).toBe(false);
  });

  test('offers Wilderness-path destinations to a Fallen-wizard company despite its mixed-alignment site deck', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.FallenWizard,
          companies: [{ site: CARN_DUM, characters: [{ defId: CARAMBOR, status: CardStatus.Untapped }] }],
          hand: [],
          siteDeck: [BAG_END, ZARAK_DUM],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const offered = passToAdvance({ ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) });
    expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;
    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
    });

    const bagEndInst = tapped.players[0].siteDeck.find(s => s.definitionId === BAG_END)!;
    const zarakDumInst = tapped.players[0].siteDeck.find(s => s.definitionId === ZARAK_DUM)!;
    const extraMoves = viableActions(tapped, PLAYER_1, 'extra-mh-move')
      .map(ea => ea.action as ExtraMHMoveAction);

    expect(extraMoves.some(a => a.destinationSite === bagEndInst.instanceId)).toBe(true);
    expect(extraMoves.some(a => a.destinationSite === zarakDumInst.instanceId)).toBe(false);
  });

  // Bug report (game mu5hzes8-yeaq7a, stateSeq 214): tapping Carambor while
  // the company was at an Under-deeps site offered ten destinations instead
  // of the one adjacent surface site. `extraMHMoveDestinations` ran the
  // Under-deeps origin through the ordinary starter/region reachable-sites
  // graph, which happily treated the site's static `region` field as a
  // normal region-movement origin and returned every site within region
  // distance — even though CoE rule 2.II.7.iii restricts a company at an
  // Under-deeps site to Under-deeps Movement only, and 2.II.7.iii further
  // requires the new site to be listed as adjacent on the site card.
  test('restricts extra-move destinations to Under-deeps-adjacent sites when the company is at an Under-deeps site', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.FallenWizard,
          companies: [{ site: IRON_DEEPS, characters: [{ defId: CARAMBOR, status: CardStatus.Untapped }] }],
          hand: [],
          siteDeck: [CARN_DUM_SURFACE, MOUNT_GRAM],
        },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
      ],
    });
    const offered = passToAdvance({ ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) });
    expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

    const caramborId = offered.players[0].companies[0].characters[0];
    const companyId = offered.players[0].companies[0].id;
    const tapped = dispatch(offered, {
      type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
    });

    const carnDumInst = tapped.players[0].siteDeck.find(s => s.definitionId === CARN_DUM_SURFACE)!;
    const mountGramInst = tapped.players[0].siteDeck.find(s => s.definitionId === MOUNT_GRAM)!;
    const extraMoves = viableActions(tapped, PLAYER_1, 'extra-mh-move')
      .map(ea => ea.action as ExtraMHMoveAction);

    // Carn Dûm is Iron-deeps' roll-0 surface site — Under-deeps-adjacent and
    // offered. Mount Gram shares Carn Dûm's region and has a Wilderness in
    // its site path (so it isn't filtered by Carambor's own restriction),
    // but it is not listed as adjacent on Iron-deeps and must be excluded.
    expect(extraMoves.some(a => a.destinationSite === carnDumInst.instanceId)).toBe(true);
    expect(extraMoves.some(a => a.destinationSite === mountGramInst.instanceId)).toBe(false);
  });

  // Bug report (game mvccfsbr-un4qu4, stateSeq 912): River was played on the
  // site Carambor's company moved to. Offering Carambor's extra M/H phase
  // swept River's company-site-phase constraints up front, so when the player
  // declined the tap the company entered the site and acted freely in its
  // site phase. River only stops binding once the company actually moves on.
  describe('with River played on the destination', () => {
    function riverAtCarnDum(): { state: GameState; riverInst: CardInstanceId } {
      const base = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.MovementHazard,
        players: [
          {
            id: PLAYER_1,
            alignment: Alignment.Ringwraith,
            companies: [{ site: ETTENMOORS, characters: [CARAMBOR], destinationSite: CARN_DUM }],
            hand: [],
            siteDeck: [BAG_END],
            playDeck: [],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [RIVER], siteDeck: [], playDeck: [] },
        ],
      });
      let state: GameState = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
      const riverInst = state.players[1].hand[0].instanceId;
      state = resolveChain(dispatch(state, {
        type: 'play-hazard', player: PLAYER_2, cardInstanceId: riverInst, targetCompanyId: state.players[0].companies[0].id,
      }));
      return { state: passToAdvance(state), riverInst };
    }

    test('declining the tap keeps River binding the site phase', () => {
      const { state: offered, riverInst } = riverAtCarnDum();
      expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');

      const declined = dispatch(offered, { type: 'pass', player: PLAYER_1 });
      expect(declined.phaseState.phase).toBe(Phase.Site);
      const kinds = declined.activeConstraints.filter(c => c.source === riverInst).map(c => c.kind.type).sort();
      expect(kinds).toEqual(['granted-action', 'site-phase-do-nothing']);
    });

    test('taking the extra move drops River\'s constraints for this site', () => {
      const { state: offered, riverInst } = riverAtCarnDum();
      const companyId = offered.players[0].companies[0].id;
      const caramborId = offered.players[0].companies[0].characters[0];

      const tapped = dispatch(offered, {
        type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
      });
      expect(tapped.activeConstraints.some(c => c.source === riverInst)).toBe(true);

      const bagEndInst = tapped.players[0].siteDeck.find(s => s.definitionId === BAG_END)!;
      const moved = dispatch(tapped, {
        type: 'extra-mh-move', player: PLAYER_1, companyId, destinationSite: bagEndInst.instanceId,
      });
      expect(moved.activeConstraints.some(c => c.source === riverInst)).toBe(false);
    });
  });

  // Bug report (game mvtivm3a-2vg1s5, stateSeq 249–252): with a hand over the
  // hand size at the end of the company's M/H phase, the player had to discard
  // down to 8 before Carambor's tap was offered. The tap happens "at the end of
  // his company's movement/hazard phase", ahead of the hand reset (CoE
  // 2.IV.viii), so it must be offered first and the discard follows.
  describe('with a hand over the hand size', () => {
    function overHandSize(): GameState {
      const base = buildTestState({
        activePlayer: PLAYER_1,
        phase: Phase.MovementHazard,
        players: [
          {
            id: PLAYER_1,
            alignment: Alignment.Ringwraith,
            companies: [{ site: CARN_DUM, characters: [CARAMBOR] }],
            hand: Array.from({ length: 10 }, () => RIVER),
            siteDeck: [BAG_END, ZARAK_DUM],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
        ],
      });
      return passToAdvance({ ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) });
    }

    function discardDownTo8(state: GameState): GameState {
      let s = state;
      while (s.players[0].hand.length > 8) {
        s = dispatch(s, { type: 'discard-card', player: PLAYER_1, cardInstanceId: s.players[0].hand[0].instanceId });
      }
      return s;
    }

    test('offers the tap before the reset-hand discard, then resets and offers the extra move', () => {
      const offered = overHandSize();
      expect((offered.phaseState as MovementHazardPhaseState).step).toBe('character-tap-mh-offer');
      expect(offered.players[0].hand.length).toBe(10);
      expect(viableActions(offered, PLAYER_1, 'character-tap-extra-mh-phase').length).toBe(1);

      const caramborId = offered.players[0].companies[0].characters[0];
      const companyId = offered.players[0].companies[0].id;
      const tapped = dispatch(offered, {
        type: 'character-tap-extra-mh-phase', player: PLAYER_1, companyId, characterInstanceId: caramborId,
      });
      expect((tapped.phaseState as MovementHazardPhaseState).step).toBe('reset-hand');
      expect(tapped.players[0].characters[caramborId].status).toBe(CardStatus.Tapped);

      const reset = discardDownTo8(tapped);
      expect(reset.players[0].hand.length).toBe(8);
      expect((reset.phaseState as MovementHazardPhaseState).step).toBe('extra-mh-move-offer');

      // The Wilderness-path restriction still applies after the reset.
      const bagEndInst = reset.players[0].siteDeck.find(s => s.definitionId === BAG_END)!;
      const zarakDumInst = reset.players[0].siteDeck.find(s => s.definitionId === ZARAK_DUM)!;
      const extraMoves = viableActions(reset, PLAYER_1, 'extra-mh-move').map(ea => ea.action as ExtraMHMoveAction);
      expect(extraMoves.some(a => a.destinationSite === bagEndInst.instanceId)).toBe(true);
      expect(extraMoves.some(a => a.destinationSite === zarakDumInst.instanceId)).toBe(false);
    });

    test('declining before the reset discards down to hand size and finishes without re-offering', () => {
      const offered = overHandSize();
      const declined = dispatch(offered, { type: 'pass', player: PLAYER_1 });
      expect((declined.phaseState as MovementHazardPhaseState).step).toBe('reset-hand');

      const reset = discardDownTo8(declined);
      expect(reset.phaseState.phase).toBe(Phase.Site);
      const caramborId = offered.players[0].companies[0].characters[0];
      expect(reset.players[0].characters[caramborId]?.status).toBe(CardStatus.Untapped);
    });
  });
});
