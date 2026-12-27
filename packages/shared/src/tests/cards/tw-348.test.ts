/**
 * @module tests/cards/tw-348
 *
 * Card test for **The White Tree** (tw-348).
 *
 * The White Tree is a unique permanent resource event worth 5 MP.
 * Card text: "Unique. Sage only at Minas Tirith. Playable only if you
 * discard a Sapling of the White Tree borne by one of your characters
 * at Minas Tirith, or one from your Marshalling Points pile stored at
 * Minas Tirith. Minas Tirith becomes a Haven [{H}] for the purposes
 * of healing and playing hazards."
 *
 * Rules tested:
 * - Requires a sage character in the company at Minas Tirith
 * - Site must be Minas Tirith (play-target site filter)
 * - Requires discarding a Sapling of the White Tree (from character
 *   items or the marshalling point pile, where stored items live per
 *   CoE rule 2.II.4.1)
 * - Not playable without a Sapling
 * - Not playable at other sites
 * - Not playable without a sage
 * - After entering play, adds a site-type-override constraint making
 *   Minas Tirith a haven for healing
 * - Wounded characters at Minas Tirith heal during untap when White
 *   Tree is in play
 * - Stays in play (with its haven override) when the company leaves
 *   Minas Tirith — it is played *at* the site, not on the site card
 *   (CoE rule 5.3.1)
 */

import { describe, test, beforeEach, expect } from 'vitest';
import {
  buildSitePhaseState, resetMint, PLAYER_1, PLAYER_2,
  playPermanentEventAndResolve, handCardId,
  attachItemToChar, findCharInstanceId, RESOURCE_PLAYER,
  viablePlayCharacterActions,
} from '../test-helpers.js';
import {
  computeLegalActions, reduce, Phase, CardStatus,
  ELROND, ARAGORN, LEGOLAS, HALDIR, MINAS_TIRITH, MORIA, LORIEN,
  SAPLING_OF_THE_WHITE_TREE, RIVENDELL,
} from '../../index.js';
import type {
  CardDefinitionId, GameState, CardInstance, PlayPermanentEventAction, ConstraintId, SitePhaseState,
} from '../../index.js';
import { buildTestState, mint } from '../test-helpers.js';
import { discardOrphanedSiteAttachedEvents } from '../../engine/reducer-utils.js';

const THE_WHITE_TREE = 'tw-348' as CardDefinitionId;

describe('tw-348 The White Tree', () => {
  beforeEach(() => resetMint());

  test('playable by a sage at Minas Tirith with Sapling on character', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(1);

    const action = playActions[0].action as PlayPermanentEventAction;
    expect(action.discardCardInstanceId).toBeDefined();
    expect(action.targetSiteDefinitionId).toBe(MINAS_TIRITH);
  });

  test('playable with Sapling stored in the marshalling point pile', () => {
    // Regression for the karmi bug report (game mqi3vh2z-32ok2s, seq 804):
    // a Sapling stored at Minas Tirith lands in the marshalling point pile
    // (killPile) per CoE 2.II.4.1, and The White Tree must find it there.
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    const saplingInstance: CardInstance = {
      instanceId: mint(),
      definitionId: SAPLING_OF_THE_WHITE_TREE,
    };
    const p0 = state.players[0];
    const updatedP0 = { ...p0, killPile: [...p0.killPile, saplingInstance] };
    state = { ...state, players: [updatedP0, state.players[1]] } as typeof state;

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(1);

    const action = playActions[0].action as PlayPermanentEventAction;
    expect(action.discardCardInstanceId).toBe(saplingInstance.instanceId);
  });

  test('not playable without a Sapling', () => {
    const state = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(0);
  });

  test('not playable at a non-Minas Tirith site', () => {
    let state: GameState = buildSitePhaseState({
      site: RIVENDELL,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(0);
  });

  test('not playable without a sage in the company', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ARAGORN],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ARAGORN, SAPLING_OF_THE_WHITE_TREE);

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(0);
  });

  test('playing discards the Sapling from the character', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const saplingId = state.players[0].characters[elrondId].items[0].instanceId;
    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);

    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingId,
    });

    // Sapling should be in discard pile
    const saplingInDiscard = state.players[0].discardPile.some(
      c => c.definitionId === SAPLING_OF_THE_WHITE_TREE,
    );
    expect(saplingInDiscard).toBe(true);

    // Sapling should no longer be on the character
    const elrond = state.players[0].characters[elrondId];
    expect(elrond.items).toHaveLength(0);

    // The White Tree should be in cardsInPlay
    const wtInPlay = state.players[0].cardsInPlay.some(
      c => c.definitionId === THE_WHITE_TREE,
    );
    expect(wtInPlay).toBe(true);
  });

  test('playing discards the Sapling from the marshalling point pile', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    const saplingInstance: CardInstance = {
      instanceId: mint(),
      definitionId: SAPLING_OF_THE_WHITE_TREE,
    };
    const p0 = state.players[0];
    const updatedP0 = { ...p0, killPile: [...p0.killPile, saplingInstance] };
    state = { ...state, players: [updatedP0, state.players[1]] } as typeof state;

    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);

    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingInstance.instanceId,
    });

    // Sapling should be in discard pile, no longer in the marshalling point pile
    expect(state.players[0].killPile.some(c => c.definitionId === SAPLING_OF_THE_WHITE_TREE)).toBe(false);
    const saplingInDiscard = state.players[0].discardPile.some(
      c => c.definitionId === SAPLING_OF_THE_WHITE_TREE,
    );
    expect(saplingInDiscard).toBe(true);

    // White Tree should be in cardsInPlay
    const wtInPlay = state.players[0].cardsInPlay.some(
      c => c.definitionId === THE_WHITE_TREE,
    );
    expect(wtInPlay).toBe(true);
  });

  test('adds site-type-override constraint making Minas Tirith a haven', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const saplingId = state.players[0].characters[elrondId].items[0].instanceId;
    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);

    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingId,
    });

    // Should have an active constraint overriding Minas Tirith to haven
    const override = state.activeConstraints.find(
      c => c.kind.type === 'attribute-modifier'
        && c.kind.attribute === 'site.type'
        && c.kind.op === 'override'
        && c.kind.value === 'haven'
        && (c.kind.filter as { 'site.definitionId'?: string } | undefined)?.['site.definitionId'] === (MINAS_TIRITH as unknown as string),
    );
    expect(override).toBeDefined();
    expect(override!.scope.kind).toBe('until-cleared');
  });

  test('wounded characters at Minas Tirith heal during untap when White Tree is in play', () => {
    // Build untap-phase state with a wounded character at Minas Tirith
    // and a site-type-override constraint (simulating White Tree in play)
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MINAS_TIRITH, characters: [{ defId: ELROND, status: CardStatus.Inverted }] }],
          hand: [],
          siteDeck: [MORIA],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    // Add attribute-modifier constraint for Minas Tirith → haven
    const whiteTreeInstance = mint();
    const constraintState: GameState = {
      ...state,
      activeConstraints: [
        ...state.activeConstraints,
        {
          id: ('c-1') as import('../../index.js').ConstraintId,
          source: whiteTreeInstance,
          sourceDefinitionId: THE_WHITE_TREE,
          scope: { kind: 'until-cleared' },
          target: { kind: 'player', playerId: PLAYER_1 },
          kind: {
            type: 'attribute-modifier' as const,
            attribute: 'site.type' as const,
            op: 'override' as const,
            value: 'haven' as import('../../index.js').SiteType,
            filter: { 'site.definitionId': MINAS_TIRITH as unknown as string },
          },
        },
      ],
    };

    const result = reduce(constraintState, { type: 'untap', player: PLAYER_1 });
    expect(result.error).toBeUndefined();

    // Wounded character should heal to tapped (like at a haven)
    const elrondId = findCharInstanceId(result.state, RESOURCE_PLAYER, ELROND);
    const elrond = result.state.players[0].characters[elrondId];
    expect(elrond.status).toBe(CardStatus.Tapped);
  });

  test('wounded characters at Minas Tirith stay wounded without White Tree', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MINAS_TIRITH, characters: [{ defId: ELROND, status: CardStatus.Inverted }] }],
          hand: [],
          siteDeck: [MORIA],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });

    const result = reduce(state, { type: 'untap', player: PLAYER_1 });
    expect(result.error).toBeUndefined();

    // Without the constraint, Minas Tirith is a free-hold — no healing
    const elrondId = findCharInstanceId(result.state, RESOURCE_PLAYER, ELROND);
    const elrond = result.state.players[0].characters[elrondId];
    expect(elrond.status).toBe(CardStatus.Inverted);
  });

  test('does NOT let a non-Minas Tirith, non-haven character be recruited there (Haven only for healing and hazards)', () => {
    // Regression for the Gamling bug report (game ms79d5f9-7xs9ad, seq 1741):
    // Haldir (homesite Lórien, not a sage/avatar) was playable at Minas
    // Tirith while The White Tree was in play, even though the card text
    // only makes Minas Tirith a Haven "for the purposes of healing and
    // playing hazards" — not for playing characters (CoE rule 2.II.2.2).
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          hand: [HALDIR],
          siteDeck: [],
          companies: [{ site: MINAS_TIRITH, characters: [ELROND] }],
        },
        {
          id: PLAYER_2,
          hand: [],
          siteDeck: [],
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        },
      ],
      recompute: true,
    });

    // Simulate The White Tree already in play, installing its
    // `healing-and-hazards`-scoped site-type-override to Haven.
    const whiteTreeInstance = mint();
    const constraintState: GameState = {
      ...state,
      activeConstraints: [
        ...state.activeConstraints,
        {
          id: ('c-1') as ConstraintId,
          source: whiteTreeInstance,
          sourceDefinitionId: THE_WHITE_TREE,
          scope: { kind: 'until-cleared' },
          target: { kind: 'player', playerId: PLAYER_1 },
          kind: {
            type: 'attribute-modifier' as const,
            attribute: 'site.type' as const,
            op: 'override' as const,
            value: 'haven' as import('../../index.js').SiteType,
            filter: { 'site.definitionId': MINAS_TIRITH as unknown as string },
            excludesCharacterPlay: true,
          },
        },
      ],
    };

    const minasTirithInst = constraintState.players[0].companies[0].currentSite!.instanceId;
    const viable = viablePlayCharacterActions(constraintState, PLAYER_1);
    expect(viable.some(a => a.atSite === minasTirithInst)).toBe(false);
  });

  test('playable during the organization phase (not restricted to the site phase)', () => {
    // Regression for the KakitaBen bug report (game ms7zrew8-h6uhu5, seq 857):
    // a company was already sitting at Minas Tirith with a sage (Arwen) when
    // the player reached the organization phase, and wanted to play The White
    // Tree there. The card's text declares no site-phase timing ("Sage only
    // at Minas Tirith. Playable only if you discard a Sapling…"), so per CoE
    // rule 2.1.1 a resource permanent-event with no such restriction must be
    // playable during any phase of the turn — not just the site phase.
    let state: GameState = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MINAS_TIRITH, characters: [ELROND] }],
          hand: [THE_WHITE_TREE],
          siteDeck: [MORIA],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(1);

    const action = playActions[0].action as PlayPermanentEventAction;
    expect(action.discardCardInstanceId).toBeDefined();
    expect(action.targetSiteDefinitionId).toBe(MINAS_TIRITH);
  });

  test('playable during the untap phase (rule 2.1.1)', () => {
    // Regression for the lvnsage bug report (game my3pnord-6i2age, seq 726):
    // Bilbo (a sage) bore a Sapling of the White Tree at Minas Tirith during
    // his player's untap phase, yet The White Tree in hand was marked "Cards
    // cannot be played during the untap phase". Rule 2.1.1 lets the resource
    // player play resource permanent-events during any phase of their turn.
    let state: GameState = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: MINAS_TIRITH, characters: [ELROND] }],
          hand: [THE_WHITE_TREE],
          siteDeck: [MORIA],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [RIVENDELL],
        },
      ],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);
    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const saplingId = state.players[0].characters[elrondId].items[0].instanceId;
    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);

    const playActions = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(1);
    const action = playActions[0].action as PlayPermanentEventAction;
    expect(action.cardInstanceId).toBe(whiteTreeId);
    expect(action.discardCardInstanceId).toBe(saplingId);
    expect(action.targetSiteDefinitionId).toBe(MINAS_TIRITH);

    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingId,
    });
    expect(state.phaseState.phase).toBe(Phase.Untap);
    expect(state.players[0].cardsInPlay.some(c => c.definitionId === THE_WHITE_TREE)).toBe(true);
    expect(state.players[0].discardPile.some(c => c.instanceId === saplingId)).toBe(true);
  });

  test('binds the haven override to the targeted site, not the active company\'s site', () => {
    // Regression for the KakitaBen bug report (game mtytzhi5-cbtkfq, seq 1012):
    // the site-phase-active company (company index 0) was at a different
    // site (Moria) than the one The White Tree targeted (Minas Tirith, held
    // by a second company). `buildConstraintKind`'s site-type-override case
    // unconditionally re-resolved the site from the active company during
    // the Site phase, discarding the card's explicit targetSiteDefinitionId
    // — so the resulting haven override bound to Moria instead of Minas
    // Tirith, and a wounded character stationed at Minas Tirith (Beregond,
    // as a follower) never healed at untap.
    let state: GameState = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Site,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [
            { site: MORIA, characters: [ARAGORN] },
            { site: MINAS_TIRITH, characters: [ELROND] },
          ],
          hand: [THE_WHITE_TREE],
          siteDeck: [],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });
    const sitePhaseState: SitePhaseState = {
      phase: Phase.Site,
      step: 'play-resources',
      activeCompanyIndex: 0,
      handledCompanyIds: [],
      siteEntered: true,
      resourcePlayed: false,
      minorItemAvailable: false,
      hoardBountyAvailable: false,
      thoroughSearchAvailable: false,
      declaredAgentAttack: null,
      automaticAttacksResolved: 0,
      awaitingOnGuardReveal: false,
      pendingResourceAction: null,
      opponentInteractionThisTurn: null,
      pendingOpponentInfluence: null,
    };
    state = { ...state, phaseState: sitePhaseState };
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const saplingId = state.players[0].characters[elrondId].items[0].instanceId;
    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);

    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingId,
    });

    const override = state.activeConstraints.find(
      c => c.kind.type === 'attribute-modifier'
        && c.kind.attribute === 'site.type'
        && c.kind.op === 'override'
        && c.kind.value === 'haven',
    );
    expect(override).toBeDefined();
    expect((override!.kind as { filter?: { 'site.definitionId'?: string } }).filter?.['site.definitionId'])
      .toBe(MINAS_TIRITH as unknown as string);
  });

  test('stays in play when the company leaves Minas Tirith', () => {
    // Regression for the Dain bug report (game mumfbhhk-01p0g8, seq 1130):
    // The White Tree was bound to Minas Tirith via `attachedToSite`, so the
    // orphaned-site-attachment sweep discarded it the moment its company
    // moved away. It is played *at* Minas Tirith, not on the site card, and
    // affects all versions of the site (CoE rule 5.3.1).
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);
    const elrondId = findCharInstanceId(state, RESOURCE_PLAYER, ELROND);
    const saplingId = state.players[0].characters[elrondId].items[0].instanceId;
    const whiteTreeId = handCardId(state, RESOURCE_PLAYER);
    state = playPermanentEventAndResolve(state, PLAYER_1, whiteTreeId, undefined, {
      targetSiteDefinitionId: MINAS_TIRITH,
      discardCardInstanceId: saplingId,
    });
    expect(state.players[0].cardsInPlay.some(c => c.instanceId === whiteTreeId)).toBe(true);

    // The company moves on to Moria — no company occupies Minas Tirith.
    const company = state.players[0].companies[0];
    const moved: GameState = {
      ...state,
      players: [
        { ...state.players[0], companies: [{ ...company, currentSite: { ...company.currentSite!, definitionId: MORIA } }] },
        state.players[1],
      ] as GameState['players'],
    };

    const swept = discardOrphanedSiteAttachedEvents(moved);
    expect(swept.players[0].cardsInPlay.some(c => c.instanceId === whiteTreeId)).toBe(true);
    expect(swept.players[0].discardPile.some(c => c.instanceId === whiteTreeId)).toBe(false);
    expect(swept.activeConstraints.some(c => c.source === whiteTreeId)).toBe(true);
  });

  test('unique — not playable if already in play', () => {
    let state: GameState = buildSitePhaseState({
      site: MINAS_TIRITH,
      characters: [ELROND],
      hand: [THE_WHITE_TREE],
    });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, SAPLING_OF_THE_WHITE_TREE);

    // Put The White Tree already in play
    const wtInPlay = { instanceId: mint(), definitionId: THE_WHITE_TREE, status: CardStatus.Untapped };
    const p0 = state.players[0];
    const updatedP0 = { ...p0, cardsInPlay: [...p0.cardsInPlay, wtInPlay] };
    state = { ...state, players: [updatedP0, state.players[1]] } as typeof state;

    const actions = computeLegalActions(state, PLAYER_1);
    const playActions = actions
      .filter(a => a.viable && a.action.type === 'play-permanent-event');
    expect(playActions).toHaveLength(0);
  });
});
