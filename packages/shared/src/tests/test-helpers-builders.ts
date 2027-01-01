/**
 * @module test-helpers-builders
 *
 * Scenario builders and high-level test drivers: site-phase / org-phase / MH /
 * influence / combat scenario constructors (build-state / make-state, makeSitePhase,
 * make*Combat, run*Combat, etc.), play-and-resolve drivers, setup/draft drivers,
 * constraint constructors, the on-board accessors (getAlliesOn/getItemsOn/etc.)
 * and related opts types (SingleCharCombatOpts, DetainmentStrikeOpts). Split out
 * of test-helpers.ts, which is now a thin re-export barrel. These builders import
 * the foundation (buildTestState/mint/placement) and the constant/query/
 * assertion/dispatch base layers directly (never from the barrel), so no cycle
 * forms.
 */

import { expect } from 'vitest';
import { createGame } from '../engine/init.js';
import type { GameConfig, QuickStartGameConfig } from '../engine/init.js';
import { reduce } from '../engine/reducer.js';
import type { ReducerResult } from '../engine/reducer.js';
import { Phase, Alignment, RegionType, SiteType, computeLegalActions } from '../index.js';
import { MovementType, Race } from '../types/common.js';
import type { TransferItemAction } from '../types/actions-organization.js';
import type { PlayerId, GameState, GameAction, CardDefinitionId, CardInstanceId, SitePhaseState, MovementHazardPhaseState, InfluenceAttemptAction, OpponentInfluenceAttemptAction, CreatureKeyingMatch, CombatState, ActiveConstraint, CheckKind, FreeCouncilPhaseState, PlayHazardAction } from '../index.js';
import { addConstraint, enqueueCorruptionCheck as enqueueEngineCorruptionCheck } from '../engine/pending.js';
import { resolveInstanceId } from '../types/state.js';
import { enqueuePostAttackPlayOffers } from '../engine/post-attack-play.js';
import type { CollectedEffect } from '../engine/effects/index.js';
import { ARAGORN, BILBO, FRODO, LEGOLAS, GIMLI, FARAMIR, GANDALF, GLAMDRING, STING, THE_MITHRIL_COAT, DAGGER_OF_WESTERNESSE, HAUBERK_OF_BRIGHT_MAIL, CAVE_DRAKE, ORC_WARBAND, ORC_LIEUTENANT, ORC_PATROL, BARROW_WIGHT, BERT_BURAT, TOM_TUMA, WILLIAM_WULUAG, GWAIHIR, SUN, EYE_OF_SAURON, AN_UNEXPECTED_OUTPOST, RIVENDELL, LORIEN, MORIA, MINAS_TIRITH, MOUNT_DOOM, HENNETH_ANNUN, EDHELLOND, ISENGARD, BREE } from '../index.js';
import { PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER, pool } from './test-helpers-constants.js';
import { charIdAt, companyIdAt, draftInstId, findCharInstanceId, findHandCardId, getOnGuardCard, handCardId, viableActions, viableFor } from './test-helpers-queries.js';
import { getCharacter } from './test-helpers-assertions.js';
import { dispatch, enqueueCorruptionCheck, executeAction, resolveChain, runActions, setupAutoAttackStep } from './test-helpers-dispatch.js';
import { enablePalantirUse, setItemStatus, buildTestState, mint, addCardInPlay, addCardToHand, addStoredCard, pushCardInPlay, attachAllyToChar, attachItemToChar, attachHolderWithCreature, setAllyStatus, setCharStatus } from './test-helpers-core.js';
import type { CharacterEntry } from './test-helpers-core.js';

const THE_ONE_RING = 'tw-347' as CardDefinitionId;

/** Bill Ferny (dm-3) — a minion agent character used by the dm-43/dm-50 tests. */
const BILL_FERNY = 'dm-3' as CardDefinitionId;

/**
 * Dispatch an action that opens a chain, then drive both players'
 * pass-chain-priority calls via resolveChain until the chain clears. Shared by
 * the typed `play*AndResolve` helpers below.
 */
function playAndResolve(state: GameState, action: GameAction): GameState {
  return resolveChain(dispatch(state, action));
}

export function makePlayDeck(): CardDefinitionId[] {
  // Unique items: 1 copy each
  const uniqueResources = [GLAMDRING, STING, THE_MITHRIL_COAT, THE_ONE_RING, HAUBERK_OF_BRIGHT_MAIL];
  // Non-unique items: up to 3 copies each
  const nonUniqueResources = [
    DAGGER_OF_WESTERNESSE, DAGGER_OF_WESTERNESSE, DAGGER_OF_WESTERNESSE,
  ];
  // Non-unique long events: up to 3 copies each
  const longEvents = [SUN, SUN];
  // Non-unique hazard creatures: 3 copies each
  const hazards = [
    CAVE_DRAKE, CAVE_DRAKE, CAVE_DRAKE,
    ORC_LIEUTENANT, ORC_LIEUTENANT, ORC_LIEUTENANT,
    ORC_PATROL, ORC_PATROL, ORC_PATROL,
    ORC_WARBAND, ORC_WARBAND, ORC_WARBAND,
    BARROW_WIGHT,
    BERT_BURAT, TOM_TUMA, WILLIAM_WULUAG,
    EYE_OF_SAURON, EYE_OF_SAURON,
  ];
  return [...uniqueResources, ...nonUniqueResources, ...longEvents, ...hazards];
}

export function makeQuickStartConfig(seed = 42): QuickStartGameConfig {
  return {
    players: [
      {
        id: PLAYER_1,
        name: 'Alice',
        alignment: Alignment.Wizard,
        startingCharacters: [ARAGORN, BILBO],
        playDeck: makePlayDeck(),
        siteDeck: [RIVENDELL, MORIA, MINAS_TIRITH, MOUNT_DOOM],
        sideboard: [],
      },
      {
        id: PLAYER_2,
        name: 'Bob',
        alignment: Alignment.Wizard,
        startingCharacters: [LEGOLAS, GIMLI],
        playDeck: makePlayDeck(),
        siteDeck: [LORIEN, MORIA, MINAS_TIRITH],
        sideboard: [],
      },
    ],
    seed,
  };
}

export function makeDraftConfig(seed = 42): GameConfig {
  return {
    players: [
      {
        id: PLAYER_1,
        name: 'Alice',
        alignment: Alignment.Wizard,
        draftPool: [ARAGORN, BILBO, FRODO, DAGGER_OF_WESTERNESSE, DAGGER_OF_WESTERNESSE],
        playDeck: makePlayDeck(),
        siteDeck: [RIVENDELL, MORIA, MINAS_TIRITH, MOUNT_DOOM],
        sideboard: [],
      },
      {
        id: PLAYER_2,
        name: 'Bob',
        alignment: Alignment.Wizard,
        draftPool: [LEGOLAS, GIMLI, FARAMIR, DAGGER_OF_WESTERNESSE],
        playDeck: makePlayDeck(),
        siteDeck: [LORIEN, MORIA, MINAS_TIRITH],
        sideboard: [],
      },
    ],
    seed,
  };
}

/**
 * Run through the character draft: both players pick one character each,
 * then both stop. Returns the state after draft completion (in item-draft or later).
 */
export function runSimpleDraft(config?: GameConfig): GameState {
  const gameConfig = config ?? makeDraftConfig();
  let state = createGame(gameConfig, pool);

  // Both pick one character
  state = runActions(state, [
    { type: 'draft-pick', player: PLAYER_1, characterInstanceId: draftInstId(state, 0, ARAGORN) },
    { type: 'draft-pick', player: PLAYER_2, characterInstanceId: draftInstId(state, 1, LEGOLAS) },
    { type: 'draft-stop', player: PLAYER_1 },
    { type: 'draft-stop', player: PLAYER_2 },
  ]);

  return state;
}

/**
 * Builds the pass-through actions for the starting-site-selection step,
 * picking each not-yet-done player's first site-deck card and passing.
 * Players the engine already auto-completed (a forced single-choice site
 * deck, or a Hidden Haven pre-placement) are skipped — dispatching a
 * selection for a `done` player would error.
 */
function siteSelectionCatchUpActions(state: GameState): GameAction[] {
  if (state.phaseState.phase !== Phase.Setup || state.phaseState.setupStep.step !== 'starting-site-selection') {
    return [];
  }
  const siteSelectionState = state.phaseState.setupStep.siteSelectionState;
  const actions: GameAction[] = [];
  const players: [PlayerId, PlayerId] = [PLAYER_1, PLAYER_2];
  for (let i = 0; i < 2; i++) {
    if (siteSelectionState[i].done) continue;
    const siteInstanceId = state.players[i].siteDeck[0].instanceId;
    actions.push({ type: 'select-starting-site', player: players[i], siteInstanceId });
    actions.push({ type: 'pass', player: players[i] });
  }
  return actions;
}

/**
 * Advances from wherever the character draft left off (item assignment, deck
 * draft, site selection, placement, shuffle) up to — but not including — the
 * initial-draw step. Shared by every setup runner below so each only differs
 * in how it handles the initial draw itself. Exported so a test that drives
 * its own custom draft (e.g. a non-default `draftPool`, where `runSimpleDraft`'s
 * hardcoded picks don't apply) can still reuse the rest of the setup pipeline
 * and dispatch `draw-cards` itself — e.g. to exercise the actual
 * legal-action-computed count rather than a hardcoded one, or to inspect the
 * pre-draw hand.
 */
export function advanceSetupToInitialDraw(state: GameState): GameState {
  // Item draft: assign all items to first character
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'item-draft') {
    const p1Char = state.players[0].companies[0].characters[0];
    const p2Char = state.players[1].companies[0].characters[0];
    const p1Items = state.phaseState.setupStep.itemDraftState[0].unassignedItems;
    const p2Items = state.phaseState.setupStep.itemDraftState[1].unassignedItems;

    for (const _item of p1Items) {
      const result = reduce(state, { type: 'assign-starting-item', player: PLAYER_1, itemDefId: DAGGER_OF_WESTERNESSE, characterInstanceId: p1Char });
      if (result.error) throw new Error(result.error);
      state = result.state;
    }
    for (const _item of p2Items) {
      const result = reduce(state, { type: 'assign-starting-item', player: PLAYER_2, itemDefId: DAGGER_OF_WESTERNESSE, characterInstanceId: p2Char });
      if (result.error) throw new Error(result.error);
      state = result.state;
    }
  }

  // Deck draft: pass
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'character-deck-draft') {
    state = runActions(state, [
      { type: 'pass', player: PLAYER_1 },
      { type: 'pass', player: PLAYER_2 },
    ]);
  }

  // Site selection: pick first available site (skipping any player already
  // auto-completed by the engine, e.g. a forced single-choice site deck).
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'starting-site-selection') {
    state = runActions(state, siteSelectionCatchUpActions(state));
  }

  // Character placement: pass (if needed)
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'character-placement') {
    const step = state.phaseState.setupStep;
    if (!step.placementDone[0]) {
      const result = reduce(state, { type: 'pass', player: PLAYER_1 });
      if (result.error) throw new Error(result.error);
      state = result.state;
    }
    if (!step.placementDone[1]) {
      const result = reduce(state, { type: 'pass', player: PLAYER_2 });
      if (result.error) throw new Error(result.error);
      state = result.state;
    }
  }

  // Deck shuffle
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'deck-shuffle') {
    state = runActions(state, [
      { type: 'shuffle-play-deck', player: PLAYER_1 },
      { type: 'shuffle-play-deck', player: PLAYER_2 },
    ]);
  }

  return state;
}

/**
 * Run through the entire setup from draft to Untap, including item assignment,
 * deck draft, site selection, placement, shuffle, draw, and initiative roll.
 * Returns the state at the start of turn 1 (Untap phase).
 */
export function runFullSetup(config?: GameConfig): GameState {
  let state = advanceSetupToInitialDraw(runSimpleDraft(config));

  // Initial draw
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'initial-draw') {
    state = runActions(state, [
      { type: 'draw-cards', player: PLAYER_1, count: 8 },
      { type: 'draw-cards', player: PLAYER_2, count: 8 },
    ]);
  }

  // Initiative roll (may need rerolls on ties)
  while (state.phaseState.phase === Phase.Setup) {
    state = runActions(state, [
      { type: 'roll-initiative', player: PLAYER_1 },
      { type: 'roll-initiative', player: PLAYER_2 },
    ]);
  }

  return state;
}

/**
 * Run all setup steps up through initial-draw, stopping before the initiative
 * roll. Returns the state at the `initiative-roll` setup step so tests can
 * control the dice via {@link GameState.cheatRollTotal}.
 */
export function runSetupToInitiativeRoll(config?: GameConfig): GameState {
  let state = advanceSetupToInitialDraw(runSimpleDraft(config));

  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'initial-draw') {
    state = runActions(state, [
      { type: 'draw-cards', player: PLAYER_1, count: 8 },
      { type: 'draw-cards', player: PLAYER_2, count: 8 },
    ]);
  }

  return state;
}

// ─── Shared state builder ────────────────────────────────────────────────────

import type { CompanyId, CardInPlay, AgentInPlay, PlayerState, OnGuardCard, AttackSource } from '../index.js';
import { CardStatus, ZERO_EFFECTIVE_STATS } from '../index.js';
import { recomputeDerived } from '../engine/recompute-derived.js';
export { recomputeDerived };

/**
 * Builds a freshly-minted {@link AgentInPlay} for the given agent character
 * definition in its default (untapped, one-action, face-down) state. Pass
 * `revealed: true` to build a face-up agent (e.g. for the Withdrawn to Mordor
 * dm-165 test, which targets face-up agents).
 */
export function makeAgent(
  definitionId: CardDefinitionId,
  opts?: { revealed?: boolean },
): AgentInPlay {
  return {
    id: `agent-${definitionId as string}-0` as CompanyId,
    character: {
      instanceId: mint(),
      definitionId,
      status: CardStatus.Untapped,
      items: [],
      allies: [],
      hazards: [],
      followers: [],
      controlledBy: 'general' as const,
      effectiveStats: ZERO_EFFECTIVE_STATS,
    },
    revealed: opts?.revealed ?? false,
    siteStack: [],
    remainingActions: 1,
    inPlayAtTurnStart: true,
    attackedThisSitePhase: false,
    discardAtEndOfTurn: false,
  };
}

/**
 * Builds a freshly-minted Bill Ferny {@link AgentInPlay} in its default
 * (untapped, unrevealed, one-action) state. Shared by the agent-combat tests.
 */
export function makeBillFernyAgent(): AgentInPlay {
  return { ...makeAgent(BILL_FERNY), id: 'agent-bill-ferny-0' as CompanyId };
}

/**
 * A movement/hazard state in which the hazard player (PLAYER_2) holds `hazard`
 * in hand with a face-down, untapped Bill Ferny agent at his home site (Bree),
 * facing a resource player of `opponentAlignment` whose company stands at
 * Lórien with `opponentCharacters`.
 *
 * Written for rule 1.35, which turns on nothing but the opponent's alignment:
 * building the same hazard against a Wizard and against a Ringwraith is what
 * separates "this card was never playable here" from "the Ringwraith opponent
 * is what stopped it".
 */
export function buildAgentHazardVsOpponent(
  hazard: CardDefinitionId,
  opponentAlignment: Alignment,
  opponentCharacters: CardDefinitionId[] = [],
): GameState {
  const state = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        alignment: opponentAlignment,
        companies: [{ site: LORIEN, characters: opponentCharacters }],
        hand: [],
        siteDeck: [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: RIVENDELL, characters: [] }],
        hand: [hazard],
        siteDeck: [],
      },
    ],
  });
  return {
    ...state,
    phaseState: makeMHState(),
    players: [
      state.players[0],
      { ...state.players[1], agents: [makeBillFernyAgent()] },
    ] as typeof state.players,
  };
}

/**
 * A movement/hazard state for To Get You Away (dm-92): Aragorn's company moves
 * Rivendell → Bree; the hazard player (PLAYER_2) holds `hazard` with Bree and
 * Cameth Brin (Bill Ferny's two home sites) in the location deck and — unless
 * `agent: false` — a face-down Bill Ferny agent at home at Bree, with the
 * given status (untapped by default).
 */
export function buildAgentAtBreeMHState(
  hazard: CardDefinitionId,
  camethBrin: CardDefinitionId,
  opts: { agent?: boolean; agentStatus?: CardStatus; alignment?: Alignment } = {},
): GameState {
  const state = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        ...(opts.alignment ? { alignment: opts.alignment } : {}),
        companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: BREE }],
        hand: [],
        siteDeck: [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [] }],
        hand: [hazard],
        siteDeck: [BREE, camethBrin],
      },
    ],
  });
  const mhState = { ...state, phaseState: makeMHState() };
  if (opts.agent === false) return mhState;
  const agent = makeBillFernyAgent();
  return {
    ...mhState,
    players: [
      mhState.players[RESOURCE_PLAYER],
      {
        ...mhState.players[HAZARD_PLAYER],
        agents: [{ ...agent, character: { ...agent.character, status: opts.agentStatus ?? CardStatus.Untapped } }],
      },
    ] as typeof mhState.players,
  };
}

/** Instance id of the first `defId` site card in the hazard player's location deck. */
export function hazardSiteDeckId(state: GameState, defId: CardDefinitionId): CardInstanceId {
  return state.players[HAZARD_PLAYER].siteDeck.find(s => s.definitionId === defId)!.instanceId;
}

/**
 * Dispatch the hazard player's viable `play-hazard` action whose declared
 * prison site (`prisonSiteInstanceId`, To Get You Away dm-92) is the
 * location-deck card of `prisonDef`.
 */
export function playHazardWithPrisonSite(state: GameState, prisonDef: CardDefinitionId): GameState {
  const prisonId = hazardSiteDeckId(state, prisonDef);
  const play = viableActions(state, PLAYER_2, 'play-hazard')
    .map(a => a.action as import('../index.js').PlayHazardAction)
    .find(a => a.prisonSiteInstanceId === prisonId);
  expect(play).toBeDefined();
  return dispatch(state, play!);
}

/**
 * Drive a single-strike, attacker-assigned agent attack: the hazard player
 * assigns the strike to the resource player's first character, the agent
 * rolls `agentRoll`, and the defender resolves (tapping) with `defenderRoll`.
 */
export function fightAgentStrike(state: GameState, agentRoll: number, defenderRoll: number): GameState {
  const targetId = state.players[RESOURCE_PLAYER].companies[0].characters[0];
  let s = dispatch(state, { type: 'assign-strike', player: PLAYER_2, characterId: targetId });
  s = dispatch({ ...s, cheatRollTotal: agentRoll }, { type: 'agent-strike-roll', player: PLAYER_2 });
  const resolve = viableActions({ ...s, cheatRollTotal: defenderRoll }, PLAYER_1, 'resolve-strike')
    .find(a => a.action.type === 'resolve-strike');
  expect(resolve).toBeDefined();
  return dispatch({ ...s, cheatRollTotal: defenderRoll }, resolve!.action);
}

/** Returns a copy of `state` with every company's current site tapped. */
export function withSiteTapped(state: GameState): GameState {
  const players = state.players.map(p => ({
    ...p,
    companies: p.companies.map(c => ({
      ...c,
      currentSite: c.currentSite
        ? { ...c.currentSite, status: CardStatus.Tapped }
        : c.currentSite,
    })),
  })) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Builds an Organization-phase state where P1 has two companies that share the
 * same `currentSite` instance (the second company's site is not separately
 * owned). Used by the company size-limit and race-mixing rule tests, which
 * both reason about two companies meeting at one site.
 */
export function buildTwoCompaniesAt(
  site: CardDefinitionId,
  company1Chars: CardDefinitionId[],
  company2Chars: CardDefinitionId[],
): GameState {
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      {
        id: PLAYER_1,
        companies: [
          { site, characters: company1Chars },
          { site, characters: company2Chars },
        ],
        hand: [],
        siteDeck: [MINAS_TIRITH],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });

  // Share the same site instance between both companies
  const sharedSite = built.players[0].companies[0].currentSite!;
  return {
    ...built,
    players: [
      {
        ...built.players[0],
        companies: built.players[0].companies.map((c, i) =>
          i === 1 ? { ...c, currentSite: sharedSite, siteCardOwned: false } : c,
        ),
      },
      built.players[1],
    ] as unknown as typeof built.players,
  };
}

// ─── End-of-turn phase setup ───────────────────────────────────────────────

/**
 * Build a minimal End-of-Turn phase state with P1 active, Aragorn+Bilbo at
 * Rivendell, and Legolas at Lorien. Hands and decks are configurable.
 */
export function eotState(opts?: {
  p1Hand?: CardDefinitionId[];
  p2Hand?: CardDefinitionId[];
  p1Deck?: CardDefinitionId[];
  p2Deck?: CardDefinitionId[];
}): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.EndOfTurn,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: RIVENDELL, characters: [ARAGORN, BILBO] }],
        hand: opts?.p1Hand ?? [],
        siteDeck: [MORIA],
        playDeck: opts?.p1Deck ?? [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: opts?.p2Hand ?? [],
        siteDeck: [MINAS_TIRITH],
        playDeck: opts?.p2Deck ?? [],
      },
    ],
  });
}

// ─── Shared test helpers ─────────────────────────────────────────────────────

/**
 * Return the first viable `influence-attempt` action that targets the given
 * faction instance from the player's hand (first-play influence, not
 * re-influence). Useful in faction-card tests that assert on the computed
 * `need` value for a specific character/faction pairing.
 */
export function firstFactionInfluenceAttempt(
  state: GameState,
  factionInstanceId: CardInstanceId,
  playerId: PlayerId = PLAYER_1,
): InfluenceAttemptAction | undefined {
  return viableActions(state, playerId, 'influence-attempt')
    .map(a => a.action as InfluenceAttemptAction)
    .find(a => a.factionInstanceId === factionInstanceId);
}

/**
 * Build a state in the middle of an influence-attempt chain window, suitable
 * for testing short events that boost influence checks (Muster, New Friendship,
 * A Friend or Three). The faction card has moved from hand to the chain, the
 * opponent has already passed chain priority, and it is now the resource
 * player's turn to respond — boost events are offered at this point.
 *
 * Pass the same opts as {@link buildSitePhaseState}, plus `factionDefId`
 * to identify which faction in the hand to use for the attempt.
 */
export function buildInfluenceAttemptChainState(opts: {
  characters: CharacterEntry[];
  site: CardDefinitionId;
  hand: CardDefinitionId[];
  factionDefId: CardDefinitionId;
}): GameState {
  const base = buildSitePhaseState({
    characters: [...opts.characters],
    site: opts.site,
    hand: opts.hand,
  });
  const factionInstanceId = findHandCardId(base, RESOURCE_PLAYER, opts.factionDefId);
  const attempt = firstFactionInfluenceAttempt(base, factionInstanceId);
  if (!attempt) throw new Error(`No viable influence-attempt for faction ${opts.factionDefId as string}`);
  // After dispatching the influence-attempt, the opponent (PLAYER_2) gets
  // chain priority first. Pass it so the resource player (PLAYER_1) gets
  // their response window to play boost events.
  const afterAttempt = dispatch(base, attempt);
  const passPriority = computeLegalActions(afterAttempt, PLAYER_2).find(
    ea => ea.viable && ea.action.type === 'pass-chain-priority',
  );
  if (!passPriority) throw new Error('Expected opponent to be able to pass chain priority');
  return dispatch(afterAttempt, passPriority.action);
}

/**
 * Return the first viable `opponent-influence-attempt` action that targets
 * the given opponent-controlled instance (character, ally, or faction). The
 * `revealOnly` option filters to the reveal-identical variant.
 */
export function firstOpponentInfluenceAttempt(
  state: GameState,
  targetInstanceId: CardInstanceId,
  playerId: PlayerId = PLAYER_1,
  opts?: { revealOnly?: boolean },
): OpponentInfluenceAttemptAction | undefined {
  return viableActions(state, playerId, 'opponent-influence-attempt')
    .map(a => a.action as OpponentInfluenceAttemptAction)
    .find(a => a.targetInstanceId === targetInstanceId && (opts?.revealOnly ? !!a.revealedCardInstanceId : !a.revealedCardInstanceId));
}

/** The action-type names of every viable action for a player. */
export function viableActionTypes(state: GameState, playerId: PlayerId): string[] {
  return viableFor(state, playerId).map(ea => ea.action.type);
}

/** Build a state in site phase at play-resources step with a company at a site. */
export function buildSitePhaseState(opts: {
  characters?: CharacterEntry[];
  site: CardDefinitionId;
  hand?: CardDefinitionId[];
  siteStatus?: CardStatus;
  discardPile?: CardDefinitionId[];
  /** Player 1's play deck. Defaults to empty. */
  playDeck?: CardDefinitionId[];
  /** Player 1's sideboard. Defaults to empty. */
  sideboard?: CardDefinitionId[];
  /** Player 1's alignment. Defaults to {@link Alignment.Wizard}. */
  alignment?: Alignment;
  /** Player 2's (hazard/opponent) hand. Defaults to empty. */
  opponentHand?: CardDefinitionId[];
  /** Player 1's location deck. Defaults to `[MORIA]`. */
  siteDeck?: CardDefinitionId[];
}) {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: opts.alignment, companies: [{ site: opts.site, characters: opts.characters ?? [ARAGORN] }], hand: opts.hand ?? [], siteDeck: opts.siteDeck ?? [MORIA], discardPile: opts.discardPile ?? [], ...(opts.playDeck ? { playDeck: opts.playDeck } : {}), ...(opts.sideboard ? { sideboard: opts.sideboard } : {}) },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: opts.opponentHand ?? [], siteDeck: [MINAS_TIRITH] },
    ],
    phase: Phase.Site,
  });

  const company = state.players[0].companies[0];
  if (opts.siteStatus) {
    (company.currentSite as { status: CardStatus }).status = opts.siteStatus;
  }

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
  return { ...state, phaseState: sitePhaseState };
}

/**
 * Build an M/H-phase state with PLAYER_1 (resource) moving a company from
 * Rivendell to `destination`, and PLAYER_2 (hazard) holding `hazardHand`. Used
 * by hold-targeting hazard short-event card tests (FEAR! FIRE! FOES! as-29,
 * Arouse Defenders le-101) that must be offered against a moving company whose
 * destination site type matches the card's gate. `phaseState.destinationSiteType`
 * is derived from `destination`'s own printed `siteType` (via `pool`), so
 * `site-path` play-condition cards (Choking Shadows tw-21, Whole Villages
 * Roused wh-31) that gate on `destinationSiteType` are exercised correctly too.
 *
 * `opts` covers the cases where the moving side is not a plain Wizard company:
 * `resourceAlignment` sets PLAYER_1's alignment and `origin` its starting site
 * (e.g. a Fallen-wizard company moving out of Isengard, for hazards that target
 * a Wizardhaven — Nature's Revenge wh-27), and `sitePath` the company's
 * resolved site path (Fever of Unrest td-24 gates on its Wilderness count).
 */
export function buildHazardMovingState(
  destination: CardDefinitionId,
  destinationSiteName: string,
  hazardHand: CardDefinitionId[],
  characters: CharacterEntry[] = [ARAGORN],
  opts?: { resourceAlignment?: Alignment; origin?: CardDefinitionId; sitePath?: RegionType[] },
): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        ...(opts?.resourceAlignment ? { alignment: opts.resourceAlignment } : {}),
        companies: [{ site: opts?.origin ?? RIVENDELL, characters, destinationSite: destination }],
        hand: [],
        siteDeck: [MORIA],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: hazardHand, siteDeck: [MINAS_TIRITH] },
    ],
  });
  const destinationSiteType = (pool[destination as string] as { siteType?: SiteType } | undefined)?.siteType;
  return {
    ...state,
    phaseState: makeMHState({
      hazardsPlayedThisCompany: 0,
      hazardLimitAtReveal: 4,
      destinationSiteName,
      ...(destinationSiteType ? { destinationSiteType } : {}),
      ...(opts?.sitePath ? { resolvedSitePath: opts.sitePath } : {}),
    }),
  };
}

/**
 * Build an M/H-phase state with PLAYER_1 (resource) holding one company at
 * `site` — moving to `destination` when given — and PLAYER_2 (hazard) holding
 * `hazardHand`, then install `phaseState` verbatim. Unlike
 * {@link buildHazardMovingState} the caller controls the company's origin,
 * whether it moves at all, its alignment, and the full resolved path, which
 * region-keyed dual creatures need (Lord of the Haven as-15: "a company at a
 * site in, or moving through, a Coastal Sea region").
 */
export function buildHazardCompanyMHState(opts: {
  readonly site: CardDefinitionId;
  readonly destination?: CardDefinitionId;
  readonly characters: CharacterEntry[];
  readonly hazardHand: CardDefinitionId[];
  readonly phaseState: MovementHazardPhaseState;
  readonly alignment?: Alignment;
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        ...(opts.alignment ? { alignment: opts.alignment } : {}),
        companies: [{
          site: opts.site,
          characters: opts.characters,
          ...(opts.destination ? { destinationSite: opts.destination } : {}),
        }],
        hand: [],
        siteDeck: [MINAS_TIRITH],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: opts.hazardHand, siteDeck: [RIVENDELL] },
    ],
  });
  return { ...state, phaseState: opts.phaseState };
}

/** The `keyedBy` creature keyings among `player`'s viable `play-hazard` actions. */
export function viableHazardKeyings(state: GameState, player: PlayerId): { method: string; value: string }[] {
  return viableActions(state, player, 'play-hazard')
    .map(p => (p.action as PlayHazardAction).keyedBy)
    .filter((k): k is CreatureKeyingMatch => k !== undefined)
    .map(k => ({ method: k.method, value: String(k.value) }));
}

/** `player`'s viable `play-hazard` actions playing a dual creature in its short-event mode. */
export function viableAltShortEventPlays(state: GameState, player: PlayerId): PlayHazardAction[] {
  return viableActions(state, player, 'play-hazard')
    .map(p => p.action as PlayHazardAction)
    .filter(a => a.altEventMode === 'short-event');
}

/** Every character a `play-hazard` action targets (`targetCharacterId` + `additionalTargetCharacterIds`). */
export function hazardTargetCharacters(action: PlayHazardAction): CardInstanceId[] {
  return action.targetCharacterId
    ? [action.targetCharacterId, ...(action.additionalTargetCharacterIds ?? [])]
    : [];
}

/**
 * Build a Fallen-wizard site-phase state at the play-resources step with one
 * company at `site`. Mirrors {@link buildSitePhaseState} but for Fallen-wizard
 * card tests, where alignment-sensitive logic (Wizardhaven gates, Stage
 * resources) must run against a Fallen-wizard company. P1 is the active
 * resource player; P2 is a placeholder Wizard company at a Haven.
 */
export function buildFallenWizardSitePhaseState(opts: {
  characters: CharacterEntry[];
  site: CardDefinitionId;
  hand?: CardDefinitionId[];
  siteStatus?: CardStatus;
  /**
   * Pre-set the Fallen-wizard's stage-point total. Some site-phase Stage
   * resources gate on it (Mischief in a Mean Way wh-77: "if you have 10 or
   * more stage points"). Applied after the initial recompute, so it is not
   * overwritten unless a subsequent reduce recomputes derived state.
   */
  stagePoints?: number;
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.FallenWizard, companies: [{ site: opts.site, characters: opts.characters }], hand: opts.hand ?? [], siteDeck: [ISENGARD] },
      { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [] }], hand: [], siteDeck: [RIVENDELL] },
    ],
    phase: Phase.Site,
  });

  if (opts.siteStatus) {
    (state.players[0].companies[0].currentSite as { status: CardStatus }).status = opts.siteStatus;
  }

  // Set the FW's stage-point total after the initial recompute (which would
  // otherwise reset it to the sum of in-play Stage cards, i.e. 0).
  if (opts.stagePoints !== undefined) {
    (state.players[0] as { stagePoints: number }).stagePoints = opts.stagePoints;
  }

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
  return { ...state, phaseState: sitePhaseState };
}

/**
 * Build a Fallen-wizard *organization*-phase state with one company at `site`.
 * Mirrors {@link buildFallenWizardSitePhaseState} but in the organization phase,
 * where Stage resource permanent-events are played (rule 5.F1) — e.g. the
 * site-targeting Stage resources The Fortress of Isen (wh-68), Guarded Haven
 * (wh-74), Double-dealing (wh-66). P1 is the active resource player; P2 is a
 * placeholder Wizard company at a Haven.
 */
export function buildFallenWizardOrgPhaseState(opts: {
  characters: CharacterEntry[];
  site: CardDefinitionId;
  hand?: CardDefinitionId[];
  playDeck?: CardDefinitionId[];
  discardPile?: CardDefinitionId[];
  siteStatus?: CardStatus;
  /** Cards seeded into the opponent's (P2) `cardsInPlay` — e.g. a permanent
   *  event another player controls that the tested card can discard
   *  (Keys to the White Towers wh-89). */
  opponentCardsInPlay?: CardInPlay[];
  /** Overrides P1's derived stage-point total (applied after recompute) —
   *  e.g. to cross Mask Torn's (wh-26) "more than 9 stage points" gate. */
  stagePoints?: number;
  /** P1's location deck (default `[ISENGARD]`) — e.g. far destinations for
   *  movement-planning tests (Winged Change-master wh-116). */
  siteDeck?: CardDefinitionId[];
  /** Cards seeded into P1's own `cardsInPlay` — e.g. a Stage resource put
   *  into play by the character draft (Wizard's Trove wh-85, CoE 1.9.F4). */
  cardsInPlay?: CardInPlay[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.FallenWizard, companies: [{ site: opts.site, characters: opts.characters }], hand: opts.hand ?? [], playDeck: opts.playDeck, discardPile: opts.discardPile, siteDeck: opts.siteDeck ?? [ISENGARD], cardsInPlay: opts.cardsInPlay ?? [] },
      { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [] }], hand: [], siteDeck: [RIVENDELL], cardsInPlay: opts.opponentCardsInPlay ?? [] },
    ],
    phase: Phase.Organization,
  });

  if (opts.siteStatus) {
    (state.players[0].companies[0].currentSite as { status: CardStatus }).status = opts.siteStatus;
  }
  if (opts.stagePoints !== undefined) {
    (state.players[0] as { stagePoints: number }).stagePoints = opts.stagePoints;
  }
  return state;
}

/**
 * Build a minion (Ringwraith) site-phase state at the play-resources step
 * with one company at `site`. Mirrors {@link buildSitePhaseState} but for
 * minion card tests, where alignment-sensitive logic (detainment, item MP,
 * dark-haven gates) must run against a Ringwraith company. P1 is the active
 * resource player; P2 is a placeholder minion company at a haven, unless
 * `opponent` overrides it (e.g. a hero company whose in-play characters gate
 * a site rule, like Radagast removing Rhosgobel's automatic-attacks).
 */
export function buildMinionSitePhaseState(opts: {
  characters: CharacterEntry[];
  site: CardDefinitionId;
  hand?: CardDefinitionId[];
  siteStatus?: CardStatus;
  opponent?: { alignment: Alignment; site: CardDefinitionId; characters: CharacterEntry[] };
}): GameState {
  const MINAS_MORGUL = 'le-390' as CardDefinitionId;
  const DOL_GULDUR = 'le-367' as CardDefinitionId;
  const opponent = opts.opponent ?? { alignment: Alignment.Ringwraith, site: DOL_GULDUR, characters: [] };
  const state = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: opts.site, characters: opts.characters }], hand: opts.hand ?? [], siteDeck: [MINAS_MORGUL] },
      { id: PLAYER_2, alignment: opponent.alignment, companies: [{ site: opponent.site, characters: opponent.characters }], hand: [], siteDeck: [opts.opponent ? opponent.site : MINAS_MORGUL] },
    ],
    phase: Phase.Site,
  });

  if (opts.siteStatus) {
    (state.players[0].companies[0].currentSite as { status: CardStatus }).status = opts.siteStatus;
  }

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
  return { ...state, phaseState: sitePhaseState };
}

/**
 * Build a state in the site phase at an arbitrary step with configurable
 * hands for BOTH players. `buildSitePhaseState` only wires up the resource
 * player's hand; this variant is used when tests need creatures in the
 * hazard player's hand (e.g. Framsburg's dynamic auto-attack, where the
 * hazard player plays a creature at site entry).
 */
export function buildDualHandSitePhaseState(opts: {
  site: CardDefinitionId;
  resourceCharacters?: CharacterEntry[];
  resourceHand?: CardDefinitionId[];
  hazardHand?: CardDefinitionId[];
  step?: SitePhaseState['step'];
  siteEntered?: boolean;
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: opts.site, characters: opts.resourceCharacters ?? [ARAGORN] }],
        hand: opts.resourceHand ?? [],
        siteDeck: [MORIA],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: opts.hazardHand ?? [],
        siteDeck: [MINAS_TIRITH],
      },
    ],
    phase: Phase.Site,
  });

  const sitePhaseState: SitePhaseState = {
    phase: Phase.Site,
    step: opts.step ?? 'enter-or-skip',
    activeCompanyIndex: 0,
    handledCompanyIds: [],
    siteEntered: opts.siteEntered ?? false,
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
  return { ...state, phaseState: sitePhaseState };
}

/** Build a MovementHazardPhaseState in the play-hazards step. */
export function makeMHState(overrides?: Partial<MovementHazardPhaseState>): MovementHazardPhaseState {
  // `traveledSitePath` normally mirrors `resolvedSitePath` — they only diverge
  // when a `hazard-site-type-override` site-rule (Geann a-Lisch le-374)
  // replaces `resolvedSitePath` with a virtual hazard-keying path. Default it
  // to whatever `resolvedSitePath` override was passed so existing callers
  // that only set `resolvedSitePath` keep getting real corruption checks;
  // callers exercising the override diverge them explicitly.
  const resolvedSitePath = overrides?.resolvedSitePath ?? [];
  return {
    phase: Phase.MovementHazard,
    step: 'play-hazards',
    activeCompanyIndex: 0,
    handledCompanyIds: [],
    movementType: null,
    declaredRegionPath: [],
    maxRegionDistance: 4,
    hazardsPlayedThisCompany: 0,
    hazardLimitAtReveal: 4,
    preRevealHazardLimitConstraintIds: [],
    resolvedSitePath,
    resolvedSitePathNames: [],
    traveledSitePath: resolvedSitePath,
    destinationSiteType: null,
    destinationSiteName: null,
    resourceDrawMax: 0,
    hazardDrawMax: 0,
    resourceDrawCount: 0,
    hazardDrawCount: 0,
    resourcePlayerPassed: false,
    hazardPlayerPassed: false,
    onGuardPlacedThisCompany: false,
    siteRevealed: false,
    returnedToOrigin: false,
    hazardsEncountered: [],
    hazardsEncounteredKeying: [],
    ahuntAttacksResolved: 0,
    corruptionCardsPlayedPerChar: {},
    nazgulSideboardDestination: null,
    nazgulSideboardFetched: 0,
    ...overrides,
  };
}

/**
 * Build a Ringwraith-player Movement/Hazard state stopped at the
 * reveal-new-site step: one P1 company at `origin` with `destinationSite`
 * declared, ready for the resource player to declare its movement path.
 * Used by tests for site-printed `site-revealed-as-new-site` effects
 * (Himring as-150 family), which fire the moment the path is declared.
 */
export function buildMinionMHRevealState(opts: {
  origin: CardDefinitionId;
  destination: CardDefinitionId;
  characters: CharacterEntry[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site: opts.origin, characters: opts.characters, destinationSite: opts.destination }],
        hand: [],
        siteDeck: [],
        playDeck: [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [] }],
        hand: [],
        siteDeck: [],
        playDeck: [],
      },
    ],
  });
  return { ...state, phaseState: makeMHState({ step: 'reveal-new-site', activeCompanyIndex: 0 }) };
}

/**
 * Build a Fallen-wizard Movement/Hazard state stopped at the reveal-new-site
 * step: one P1 company at `origin` with `destination` declared, P2 a Wizard
 * hazard player holding `hazardHand`. Derived state is recomputed. Used by
 * Fallen-wizard movement tests (Winged Change-master wh-116's pathless move).
 */
export function buildFallenWizardMHRevealState(opts: {
  origin: CardDefinitionId;
  destination: CardDefinitionId;
  characters: CharacterEntry[];
  hazardHand?: CardDefinitionId[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.FallenWizard,
        companies: [{ site: opts.origin, characters: opts.characters, destinationSite: opts.destination }],
        hand: [],
        siteDeck: [],
        playDeck: makePlayDeck(),
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Wizard,
        companies: [{ site: RIVENDELL, characters: [] }],
        hand: opts.hazardHand ?? [],
        siteDeck: [RIVENDELL],
        playDeck: makePlayDeck(),
      },
    ],
  });
  return { ...state, phaseState: makeMHState({ step: 'reveal-new-site', siteRevealed: false, activeCompanyIndex: 0 }) };
}

/**
 * Dispatch P1's starter-movement declare-path action for the active company
 * at the reveal-new-site step (see {@link buildMinionMHRevealState}). Throws
 * if no starter declare-path action is viable.
 */
export function declareStarterPath(state: GameState): GameState {
  const declare = viableFor(state, PLAYER_1)
    .map(a => a.action)
    .find(a => a.type === 'declare-path' && a.movementType === 'starter');
  if (!declare) throw new Error('no viable starter declare-path action for PLAYER_1');
  return dispatch(state, declare);
}

/**
 * Drive the Movement/Hazard phase hazard-limit snapshot for a single P1
 * company and return the resulting `hazardLimitAtReveal`.
 *
 * Builds a `set-hazard-limit` M/H state for a P1 company at Rivendell with the
 * given characters (moving to Moria unless `moving: false`), optionally adds
 * each `envInPlay` card to the hazard player's `cardsInPlay`, dispatches the
 * pass that triggers the snapshot, and reads back the locked-in limit. Used to
 * test environment cards that modify the hazard limit (Eyes of the Shadow
 * dm-56).
 */
export function snapshotHazardLimitFor(
  characters: CharacterEntry[],
  opts?: { moving?: boolean; envInPlay?: CardDefinitionId[] },
): number {
  const moving = opts?.moving ?? true;
  let state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: RIVENDELL, characters, ...(moving ? { destinationSite: MORIA } : {}) }],
        hand: [],
        siteDeck: [MORIA],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
    ],
  });
  for (const def of opts?.envInPlay ?? []) {
    state = addCardInPlay(state, HAZARD_PLAYER, def);
  }
  const ready = { ...state, phaseState: makeMHState({ step: 'set-hazard-limit', activeCompanyIndex: 0 }) };
  const after = dispatch(ready, { type: 'pass', player: PLAYER_1 });
  return (after.phaseState as MovementHazardPhaseState).hazardLimitAtReveal;
}

/**
 * Like {@link snapshotHazardLimitFor}, but for a single-[ARAGORN] company at an
 * arbitrary `site`, moving to `destination` (or stationary when `null`). Lets a
 * card test vary the company's origin and destination sites — e.g. Drums
 * (dm-52), whose bonus applies to companies "at or moving to an Under-deeps
 * site". `envInPlay` cards go into the hazard player's `cardsInPlay`.
 */
export function snapshotHazardLimitAtSites(
  site: CardDefinitionId,
  destination: CardDefinitionId | null,
  envInPlay: readonly CardDefinitionId[] = [],
): number {
  let state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site, characters: [ARAGORN], ...(destination ? { destinationSite: destination } : {}) }],
        hand: [],
        siteDeck: [MORIA],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
    ],
  });
  for (const def of envInPlay) {
    state = addCardInPlay(state, HAZARD_PLAYER, def);
  }
  const ready = { ...state, phaseState: makeMHState({ step: 'set-hazard-limit', activeCompanyIndex: 0 }) };
  const after = dispatch(ready, { type: 'pass', player: PLAYER_1 });
  return (after.phaseState as MovementHazardPhaseState).hazardLimitAtReveal;
}

/**
 * Organization-phase state for end-of-org company-targeting resource short
 * events (the "Fair Travels in X" family): a wizard P1 company at Rivendell
 * with `characters`, holding `handCard`, and — when `dest` is given — having
 * declared movement to it (a "moving company" that plays a new site card).
 */
export function endOfOrgCompanyEventState(
  handCard: CardDefinitionId,
  characters: readonly CardDefinitionId[],
  dest?: CardDefinitionId,
): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Wizard,
        companies: [{ site: RIVENDELL, characters: [...characters], ...(dest ? { destinationSite: dest } : {}) }],
        hand: [handCard],
        siteDeck: [MORIA],
        playDeck: [],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [], playDeck: [] },
    ],
  });
}

/** Dispatch a `play-short-event` of P1's hand card `cardDef` targeting `companyId`. */
export function playShortEventOnCompany(
  state: GameState,
  cardDef: CardDefinitionId,
  companyId: CompanyId,
): GameState {
  return dispatch(state, {
    type: 'play-short-event',
    player: PLAYER_1,
    cardInstanceId: findHandCardId(state, RESOURCE_PLAYER, cardDef),
    targetCompanyId: companyId,
  });
}

/**
 * Move `state` (typically just after an organization-phase play installed
 * hazard-limit constraints) to the M/H `set-hazard-limit` step for P1's first
 * company with the given resolved site path, dispatch the snapshotting pass,
 * and return the resulting `hazardLimitAtReveal`. Exercises the production
 * `snapshotHazardLimit` path, including path-dependent modifiers.
 */
export function snapshotHazardLimitWithPath(state: GameState, path: readonly RegionType[]): number {
  const ready: GameState = {
    ...state,
    phaseState: makeMHState({
      step: 'set-hazard-limit',
      activeCompanyIndex: 0,
      resolvedSitePath: [...path],
      destinationSiteType: null,
      destinationSiteName: null,
    }),
  };
  const after = dispatch(ready, { type: 'pass', player: PLAYER_1 });
  return (after.phaseState as MovementHazardPhaseState).hazardLimitAtReveal;
}

/**
 * Plays `creatureDefId` (keyed to Wilderness) against a single-[ARAGORN]
 * company at `site` moving to `destination`, and returns the state with the
 * combat started. Unlike {@link setupCombatWithCaveDrake} (company fixed at
 * Moria) the company's origin and destination are configurable, so a test can
 * check attack modifiers that depend on where the defending company is or is
 * going (Drums dm-52: "+1 prowess to all attacks" against a company at or
 * moving to an Under-deeps site). `hazardCardsInPlay` go into the hazard
 * player's `cardsInPlay`.
 */
export function setupCreatureCombatAtSites(opts: {
  site: CardDefinitionId;
  destination: CardDefinitionId;
  creatureDefId: CardDefinitionId;
  hazardCardsInPlay?: readonly CardInPlay[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: opts.site, characters: [ARAGORN], destinationSite: opts.destination }], hand: [], siteDeck: [MINAS_TIRITH] },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: [opts.creatureDefId],
        siteDeck: [RIVENDELL],
        ...(opts.hazardCardsInPlay ? { cardsInPlay: [...opts.hazardCardsInPlay] } : {}),
      },
    ],
  });
  const gameState = {
    ...state,
    phaseState: makeMHState({
      resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
      resolvedSitePathNames: ['Hollin', 'Enedhwaith'],
      destinationSiteType: SiteType.RuinsAndLairs,
    }),
  };
  const creatureId = handCardId(gameState, HAZARD_PLAYER);
  const companyId = companyIdAt(gameState, RESOURCE_PLAYER);
  const s = playCreatureHazardAndResolve(gameState, PLAYER_2, creatureId, companyId, { method: 'region-type', value: 'wilderness' });
  expect(s.combat).not.toBeNull();
  return s;
}

/**
 * Starts the first automatic-attack faced by a single-[ARAGORN] company at
 * `site` during the site phase and returns the resulting combat.
 * `hazardCardsInPlay` (definition IDs) go into the hazard player's
 * `cardsInPlay` first — e.g. a long-event that boosts automatic-attacks and
 * Doors of Night (Drums dm-52).
 */
export function firstAutoAttackCombatAt(
  site: CardDefinitionId,
  hazardCardsInPlay: readonly CardDefinitionId[] = [],
): CombatState {
  let state: GameState = buildSitePhaseState({ site });
  for (const def of hazardCardsInPlay) {
    state = addCardInPlay(state, HAZARD_PLAYER, def);
  }
  const result = reduce(setupAutoAttackStep(state), { type: 'pass', player: PLAYER_1 });
  expect(result.error).toBeUndefined();
  expect(result.state.combat).toBeDefined();
  return result.state.combat!;
}

/**
 * Build a {@link CombatState} in the body-check phase for a single
 * wounded character, set up against a generic automatic-attack source.
 *
 * Defaults: strikesTotal 1, strikeProwess 10, creatureRace 'orc',
 * detainment false, bodyCheckTarget 'character', attackingPlayerId
 * PLAYER_2, defendingPlayerId PLAYER_1. Override as needed.
 */
export function makeBodyCheckCombat(opts: {
  companyId: CompanyId;
  characterId: CardInstanceId;
  wasAlreadyWounded?: boolean;
  attackingPlayerId?: PlayerId;
  defendingPlayerId?: PlayerId;
  strikesTotal?: number;
  strikeProwess?: number;
  creatureBody?: number | null;
  creatureRace?: CombatState['creatureRace'];
  bodyCheckTarget?: CombatState['bodyCheckTarget'];
  detainment?: boolean;
  attackSource?: CombatState['attackSource'];
  /** Recorded strike result (default `'wounded'`; use `'success'` for a parry
   * so a `bodyCheckTarget: 'creature'` check reads as a defeated strike). */
  result?: 'success' | 'wounded' | 'eliminated' | 'survived';
  /** Marks the combat as company-vs-company (Balrog CvCC body-check tests). */
  isCvCC?: boolean;
  /** CvCC attacking character whose successful strike caused this body check. */
  attackingCharacterId?: CardInstanceId;
}): CombatState {
  return {
    attackSource: opts.attackSource ?? {
      type: 'automatic-attack',
      siteInstanceId: 'fake-site' as CardInstanceId,
      attackIndex: 0,
    },
    companyId: opts.companyId,
    defendingPlayerId: opts.defendingPlayerId ?? PLAYER_1,
    attackingPlayerId: opts.attackingPlayerId ?? PLAYER_2,
    strikesTotal: opts.strikesTotal ?? 1,
    strikeProwess: opts.strikeProwess ?? 10,
    creatureBody: opts.creatureBody ?? null,
    creatureRace: opts.creatureRace ?? Race.Orc,
    ...(opts.isCvCC ? { isCvCC: true } : {}),
    strikeAssignments: [
      {
        characterId: opts.characterId,
        excessStrikes: 0,
        resolved: true,
        result: opts.result ?? 'wounded',
        wasAlreadyWounded: opts.wasAlreadyWounded ?? false,
        ...(opts.attackingCharacterId ? { attackingCharacterId: opts.attackingCharacterId } : {}),
      },
    ],
    currentStrikeIndex: 0,
    phase: 'body-check',
    assignmentPhase: 'done',
    bodyCheckTarget: opts.bodyCheckTarget ?? 'character',
    detainment: opts.detainment ?? false,
  };
}

/**
 * Build a creature-attack {@link CombatState} whose strikes are already
 * assigned, one to each of `targetIds` (characters or allies, in order), with
 * the first strike current and awaiting `resolve-strike`.
 *
 * Defaults: strikeProwess 7, creatureRace Spider, creatureBody null,
 * attackingPlayerId PLAYER_2, defendingPlayerId PLAYER_1.
 */
export function makeResolveStrikeCombat(opts: {
  companyId: CompanyId;
  targetIds: readonly CardInstanceId[];
  strikeProwess?: number;
  creatureRace?: CombatState['creatureRace'];
  attackingPlayerId?: PlayerId;
  defendingPlayerId?: PlayerId;
}): CombatState {
  return {
    attackSource: { type: 'creature', instanceId: 'fake-creature' as CardInstanceId },
    companyId: opts.companyId,
    defendingPlayerId: opts.defendingPlayerId ?? PLAYER_1,
    attackingPlayerId: opts.attackingPlayerId ?? PLAYER_2,
    strikesTotal: opts.targetIds.length,
    strikeProwess: opts.strikeProwess ?? 7,
    creatureBody: null,
    creatureRace: opts.creatureRace ?? Race.Spider,
    strikeAssignments: opts.targetIds.map(characterId => ({ characterId, excessStrikes: 0, resolved: false })),
    currentStrikeIndex: 0,
    phase: 'resolve-strike',
    assignmentPhase: 'done',
    bodyCheckTarget: null,
    detainment: false,
  };
}

/**
 * Build a {@link CombatState} in the pre-assignment cancel window against
 * the defending player's first company, for testing cancel-attack effects.
 *
 * Defaults: `attackSource.type === 'creature'` with a freshly minted
 * instance added to the hazard player's `cardsInPlay`. Pass
 * `attackSourceType: 'on-guard-creature'` or `'automatic-attack'` to
 * exercise cancel-attack `when` filters on the attack's origin.
 *
 * Returns a new `GameState` with the combat attached and (when the source
 * is a creature) the hazard player's `cardsInPlay` extended with the
 * minted creature instance.
 */
export function makeCancelWindowCombat(
  state: GameState,
  opts: {
    creatureDefId?: CardDefinitionId;
    creatureRace?: Race;
    creatureUnique?: boolean;
    attackKeying?: readonly RegionType[];
    attackSiteKeyingTypes?: readonly SiteType[];
    attackKeyingRegionNames?: readonly string[];
    attackSourceType?: 'creature' | 'on-guard-creature' | 'automatic-attack';
    strikesTotal?: number;
    strikeProwess?: number;
  } = {},
): GameState {
  const sourceType = opts.attackSourceType ?? 'creature';
  const creatureDefId = opts.creatureDefId ?? ('tw-074' as CardDefinitionId);
  const creatureRace = opts.creatureRace ?? Race.Orc;

  let players = state.players;
  let attackSource: CombatState['attackSource'];

  if (sourceType === 'creature') {
    const creatureInstanceId = `creature-${creatureDefId as string}-${Date.now()}-${Math.random()}` as CardInstanceId;
    const hazardPlayer = state.players[HAZARD_PLAYER];
    const updatedHazardPlayer = {
      ...hazardPlayer,
      cardsInPlay: [
        ...hazardPlayer.cardsInPlay,
        { instanceId: creatureInstanceId, definitionId: creatureDefId, status: CardStatus.Untapped },
      ],
    };
    players = [state.players[RESOURCE_PLAYER], updatedHazardPlayer] as unknown as typeof state.players;
    attackSource = { type: 'creature', instanceId: creatureInstanceId };
  } else if (sourceType === 'on-guard-creature') {
    const creatureInstanceId = `on-guard-${creatureDefId as string}-${Date.now()}-${Math.random()}` as CardInstanceId;
    attackSource = { type: 'on-guard-creature', cardInstanceId: creatureInstanceId };
  } else {
    attackSource = {
      type: 'automatic-attack',
      siteInstanceId: 'fake-site' as CardInstanceId,
      attackIndex: 0,
    };
  }

  const combat: CombatState = {
    attackSource,
    companyId: companyIdAt(state, RESOURCE_PLAYER),
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: opts.strikesTotal ?? 2,
    strikeProwess: opts.strikeProwess ?? 6,
    creatureBody: null,
    creatureRace,
    creatureUnique: opts.creatureUnique,
    attackKeying: opts.attackKeying && opts.attackKeying.length > 0 ? opts.attackKeying : undefined,
    attackSiteKeyingTypes: opts.attackSiteKeyingTypes && opts.attackSiteKeyingTypes.length > 0 ? opts.attackSiteKeyingTypes : undefined,
    attackKeyingRegionNames: opts.attackKeyingRegionNames && opts.attackKeyingRegionNames.length > 0 ? opts.attackKeyingRegionNames : undefined,
    strikeAssignments: [],
    currentStrikeIndex: 0,
    phase: 'assign-strikes',
    assignmentPhase: 'defender',
    bodyCheckTarget: null,
    detainment: false,
  };

  return { ...state, players, phaseState: makeMHState(), combat };
}

/**
 * Attach a pre-assignment automatic-attack {@link CombatState} for the
 * resource player's first company against its current site, and switch the
 * (already Site-phase) `phaseState.step` to `'automatic-attacks'`.
 *
 * Unlike {@link makeCancelWindowCombat} — which always forces Movement/Hazard
 * `phaseState` — this keeps the caller's Site-phase state, so cancel-attack
 * effects that also react to the site phase itself (e.g. Riven Gate as-98's
 * `cancelsRemainingSiteAttacks`, which sets `SitePhaseState.autoAttacksSkipped`)
 * can be exercised end-to-end.
 */
export function attachSiteAutomaticAttackCombat(
  state: GameState,
  opts: { creatureRace?: Race; strikesTotal?: number; strikeProwess?: number } = {},
): GameState {
  const company = state.players[RESOURCE_PLAYER].companies[0];
  const siteInstanceId = company.currentSite?.instanceId ?? ('fake-site' as CardInstanceId);
  const combat: CombatState = {
    attackSource: { type: 'automatic-attack', siteInstanceId, attackIndex: 0 },
    companyId: company.id,
    defendingPlayerId: state.players[RESOURCE_PLAYER].id,
    attackingPlayerId: state.players[HAZARD_PLAYER].id,
    strikesTotal: opts.strikesTotal ?? 1,
    strikeProwess: opts.strikeProwess ?? 5,
    creatureBody: null,
    creatureRace: opts.creatureRace ?? Race.Man,
    strikeAssignments: [],
    currentStrikeIndex: 0,
    phase: 'assign-strikes',
    assignmentPhase: 'defender',
    bodyCheckTarget: null,
    detainment: false,
  };
  const phaseState = state.phaseState.phase === Phase.Site
    ? { ...state.phaseState, step: 'automatic-attacks' as const }
    : state.phaseState;
  return { ...state, phaseState, combat };
}

/**
 * Simulates the resource player's first company having just faced (and
 * finished) an automatic-attack of `creatureRace` during its site phase, and
 * queues the CoE 8.03 "immediately after the attack" play offer for any
 * matching hand card (e.g. Dark Numbers dm-123). The site-phase state is left
 * exactly as given (typically the play-resources step from
 * {@link buildSitePhaseState}), so cards resolved from the window see the
 * company's real site phase — Fate of the Ithil-stone (dm-128) inverts on a
 * Stolen Knowledge card played there.
 */
export function openSiteAfterAttackWindow(state: GameState, creatureRace: Race): GameState {
  const during = attachSiteAutomaticAttackCombat(state, { creatureRace });
  return enqueuePostAttackPlayOffers(during, { ...during, combat: null, phaseState: state.phaseState });
}

/**
 * MH state describing arrival at a Shadow-Hold "Moria" via an Imlad Morgul
 * shadow region. Mirrors the setup used by many combat rule tests.
 */
export function makeShadowMHState(
  overrides?: Partial<MovementHazardPhaseState>,
): MovementHazardPhaseState {
  return makeMHState({
    resolvedSitePath: [RegionType.Shadow],
    resolvedSitePathNames: ['Imlad Morgul'],
    destinationSiteType: SiteType.ShadowHold,
    destinationSiteName: 'Moria',
    ...overrides,
  });
}

/**
 * MH state describing arrival at a Shadow-Hold "Moria" via a path of two
 * shadow-land regions. For creatures keyed `{s}{s}` — i.e. those whose text
 * requires "two Shadow-lands [{s}] in site path" (Wild Fell Beast td-81).
 */
export function makeDoubleShadowMHState(
  overrides?: Partial<MovementHazardPhaseState>,
): MovementHazardPhaseState {
  return makeMHState({
    resolvedSitePath: [RegionType.Shadow, RegionType.Shadow],
    resolvedSitePathNames: ['Imlad Morgul', 'Gorgoroth'],
    destinationSiteType: SiteType.ShadowHold,
    destinationSiteName: 'Moria',
    ...overrides,
  });
}

/**
 * MH state describing arrival at a Border-hold via a Border region.
 * For creatures keyed to border-land {b} (e.g. Brigands).
 */
export function makeBorderMHState(
  overrides?: Partial<MovementHazardPhaseState>,
): MovementHazardPhaseState {
  return makeMHState({
    resolvedSitePath: [RegionType.Border],
    resolvedSitePathNames: ['Andrast'],
    destinationSiteType: SiteType.BorderHold,
    destinationSiteName: 'Pelargir',
    ...overrides,
  });
}

/**
 * MH state describing arrival at Ruins-and-Lairs "Moria" via a Rhudaur
 * wilderness region.
 */
export function makeWildernessMHState(
  overrides?: Partial<MovementHazardPhaseState>,
): MovementHazardPhaseState {
  return makeMHState({
    resolvedSitePath: [RegionType.Wilderness],
    resolvedSitePathNames: ['Rhudaur'],
    destinationSiteType: SiteType.RuinsAndLairs,
    destinationSiteName: 'Moria',
    ...overrides,
  });
}

/**
 * MH state describing arrival at Ruins-and-Lairs "Moria" via a path of two
 * wilderness regions. For creatures keyed `{w}{w}` (Hobgoblins, Tom (Tûma),
 * Elf-lord Revealed in Wrath, and Cave-drake's region-type option).
 */
export function makeDoubleWildernessMHState(
  overrides?: Partial<MovementHazardPhaseState>,
): MovementHazardPhaseState {
  return makeMHState({
    resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
    resolvedSitePathNames: ['Rhudaur', 'Arthedain'],
    destinationSiteType: SiteType.RuinsAndLairs,
    destinationSiteName: 'Moria',
    ...overrides,
  });
}

/** Build a SitePhaseState at the play-resources step. */
export function makeSitePhase(overrides?: Partial<SitePhaseState>): SitePhaseState {
  return {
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
    ...overrides,
  };
}

/**
 * Return a copy of `state` with the given player's company's current site set
 * to the requested status (e.g. Tapped). Used by faction-card tests that need
 * to exercise "playable at a tapped site" rules (Snaga-hai le-286) without
 * driving a full resource-play that would tap the site.
 */
export function setCompanySiteStatus(
  state: GameState,
  playerIdx: number,
  companyIdx: number,
  status: CardStatus,
): GameState {
  const target = state.players[playerIdx];
  const updated = {
    ...target,
    companies: target.companies.map((c, ci) =>
      ci !== companyIdx || !c.currentSite ? c : { ...c, currentSite: { ...c.currentSite, status } },
    ),
  };
  const players: GameState['players'] = playerIdx === 0
    ? [updated, state.players[1]]
    : [state.players[0], updated];
  return { ...state, players };
}

/**
 * Build a minimal two-player Organization-phase state with stock
 * companies — Aragorn+Bilbo at Rivendell vs Legolas at Lorien — and
 * empty hands/decks. Tests that don't care about the company shape but
 * need *some* valid state to layer assertions on top of should use this.
 */
export function buildSimpleTwoPlayerState(activePlayer: PlayerId = PLAYER_1): GameState {
  return buildTestState({
    activePlayer,
    phase: Phase.Organization,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: RIVENDELL, characters: [ARAGORN, BILBO] }],
        hand: [],
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: [],
        siteDeck: [RIVENDELL],
      },
    ],
  });
}

/**
 * Build a M/H phase state at the play-hazards step for a single moving
 * company (player 0) whose destination is HENNETH_ANNUN, traversing the given
 * resolved site path. The hazard player (1) has `envDefId` in play — typically
 * a `force-return-to-origin` environment (Snowstorm tw-91, Long Winter le-117,
 * Foul Fumes tw-36). Both players passing then drives the company through
 * step 8, where rule 5.31 enforcement evaluates the environment.
 *
 * Returns the assembled state plus the company's origin site instance ID and
 * company ID for post-dispatch assertions.
 *
 * Pass `opts.movingPlayerAlignment` to give the moving (player 0) side a
 * non-default alignment — e.g. `Alignment.Ringwraith` to exercise a card's
 * "no effect on a minion player" gating (Foul Fumes tw-36).
 */
export function buildForceReturnMHState(
  characters: CardDefinitionId[],
  sitePath: RegionType[],
  envDefId: CardDefinitionId,
  opts?: { movingPlayerAlignment?: Alignment },
): { state: GameState; originInstanceId: CardInstanceId; companyId: CompanyId } {
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: MINAS_TIRITH, characters }],
        hand: [],
        siteDeck: [HENNETH_ANNUN],
        ...(opts?.movingPlayerAlignment ? { alignment: opts.movingPlayerAlignment } : {}),
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [] },
    ],
  });

  const company = built.players[0].companies[0];
  const dest = built.players[0].siteDeck.find(c => c.definitionId === HENNETH_ANNUN)!;

  const withMovement: GameState = {
    ...built,
    phaseState: makeMHState({
      activeCompanyIndex: 0,
      resolvedSitePath: sitePath,
      resourcePlayerPassed: false,
      hazardPlayerPassed: false,
    }),
    players: [
      {
        ...built.players[0],
        companies: [{
          ...company,
          siteCardOwned: true,
          destinationSite: { instanceId: dest.instanceId, definitionId: dest.definitionId, status: CardStatus.Untapped },
        }],
        // Match the real plan-movement reducer: the destination card leaves the
        // site deck while the company holds it as `destinationSite`. Leaving it
        // in the deck made "the site returned to the deck" assertions pass
        // vacuously.
        siteDeck: built.players[0].siteDeck.filter(c => c.instanceId !== dest.instanceId),
      },
      built.players[1],
    ] as unknown as typeof built.players,
  };

  const state = addCardInPlay(withMovement, HAZARD_PLAYER, envDefId);
  return { state, originInstanceId: company.currentSite!.instanceId, companyId: company.id };
}

/**
 * Build a M/H phase state (play-hazards step) for an active-player company at
 * `originSite` with the given characters and an ally attached to the first
 * character, declared as moving to a freshly-minted `destinationSite`. The
 * opponent sits idle at `opponentSite`. Used to exercise ally abilities gated
 * on the company's destination region (e.g. Last Child of Ungoliant le-153).
 */
export function buildMovingAllyMHState(opts: {
  characters: CardDefinitionId[];
  originSite: CardDefinitionId;
  destinationSite: CardDefinitionId;
  allyDefId: CardDefinitionId;
  opponentSite: CardDefinitionId;
  opponentCharacters: CardDefinitionId[];
}): GameState {
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      { id: PLAYER_1, companies: [{ site: opts.originSite, characters: opts.characters }], hand: [], siteDeck: [opts.originSite] },
      { id: PLAYER_2, companies: [{ site: opts.opponentSite, characters: opts.opponentCharacters }], hand: [], siteDeck: [opts.opponentSite] },
    ],
  });
  const withAlly = attachAllyToChar(built, 0, opts.characters[0], opts.allyDefId);
  const dest = { instanceId: mint(), definitionId: opts.destinationSite, status: CardStatus.Untapped };
  return {
    ...withAlly,
    phaseState: makeMHState({ activeCompanyIndex: 0, resolvedSitePath: [RegionType.Shadow] }),
    players: [
      { ...withAlly.players[0], companies: [{ ...withAlly.players[0].companies[0], siteCardOwned: true, destinationSite: dest }] },
      withAlly.players[1],
    ] as unknown as typeof withAlly.players,
  };
}

/**
 * Build a movement/hazard phase state (play-hazards step) where the active
 * (resource) player is a Fallen-wizard who already has Stage cards **in play**,
 * and the hazard player holds `hazardHand`.
 *
 * `stageCardsInPlay` become `cardsInPlay` entries on the Fallen-wizard; every
 * entry in `stageCardsOnLeader` is attached to the first company character's
 * `items` instead — the shape the engine gives a Stage permanent-event played
 * "on a character" (Wizard's Myrmidon wh-84, The Forge-master wh-117); every
 * entry in `storedStageCards` lands in the marshalling-point pile, the shape a
 * Stage resource has once stored (CoE 2.II.4.1, rule 3.33). The resulting
 * stage-point total is derived by `recomputeDerived`, never set by hand, so
 * tests assert against the real derivation.
 *
 * Used by hazards that read the opponent's Stage state (Echoes of the Song
 * wh-17).
 */
export function buildFwStageCardsMHState(opts: {
  stageCardsInPlay: CardDefinitionId[];
  stageCardsOnLeader?: CardDefinitionId[];
  storedStageCards?: CardDefinitionId[];
  hazardHand: CardDefinitionId[];
  characters?: CharacterEntry[];
}): GameState {
  const characters = opts.characters ?? [ARAGORN, LEGOLAS];
  const leader = characters[0];
  const leaderDefId = typeof leader === 'string' ? leader : leader.defId;
  const leaderItems = typeof leader === 'string' ? [] : (leader.items ?? []);
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.FallenWizard,
        companies: [{
          site: MORIA,
          characters: [
            { defId: leaderDefId, items: [...leaderItems, ...(opts.stageCardsOnLeader ?? [])] },
            ...characters.slice(1),
          ],
        }],
        hand: [],
        siteDeck: [MINAS_TIRITH],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: opts.hazardHand, siteDeck: [RIVENDELL] },
    ],
  });
  let state: GameState = { ...built, phaseState: makeMHState() };
  for (const defId of opts.stageCardsInPlay) state = addCardInPlay(state, RESOURCE_PLAYER, defId);
  for (const defId of opts.storedStageCards ?? []) {
    state = addStoredCard(state, RESOURCE_PLAYER, defId, RIVENDELL).state;
  }
  return recomputeDerived(state);
}

/**
 * Build a movement/hazard phase state (play-hazards step) where the active
 * player is a Fallen-wizard resource player who holds a stage resource
 * permanent-event in hand and has a non-Fallen-wizard character available as a
 * target. The active company has declared movement so the resource player is
 * free to take resource actions during the phase.
 *
 * Used to verify rule 5.F1 — stage resource permanent-events can only be played
 * during the organization phase, so such a card must NOT be offered here.
 */
export function buildFwStagePermanentMHState(opts: {
  stagePermanentDefId: CardDefinitionId;
  avatarDefId: CardDefinitionId;
  targetCharDefId: CardDefinitionId;
  site: CardDefinitionId;
  destinationSite: CardDefinitionId;
}): GameState {
  const built = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.FallenWizard,
        companies: [{ site: opts.site, characters: [opts.avatarDefId, opts.targetCharDefId] }],
        hand: [opts.stagePermanentDefId],
        siteDeck: [opts.destinationSite],
        playDeck: makePlayDeck(),
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Wizard,
        companies: [{ site: opts.site, characters: [] }],
        hand: [],
        siteDeck: [opts.destinationSite],
        playDeck: makePlayDeck(),
      },
    ],
  });

  const company = built.players[0].companies[0];
  const dest = { instanceId: mint(), definitionId: opts.destinationSite, status: CardStatus.Untapped };
  return {
    ...built,
    phaseState: makeMHState({ activeCompanyIndex: 0, resolvedSitePath: [RegionType.Wilderness] }),
    players: [
      { ...built.players[0], companies: [{ ...company, siteCardOwned: true, destinationSite: dest }] },
      built.players[1],
    ] as unknown as typeof built.players,
  };
}

/** Find the instance ID of an ally with `allyDefId` attached to the named character, or undefined. */
export function findAllyInstanceId(
  state: GameState,
  playerIdx: number,
  charDefId: CardDefinitionId,
  allyDefId: CardDefinitionId,
): CardInstanceId | undefined {
  const charId = findCharInstanceId(state, playerIdx, charDefId);
  return state.players[playerIdx].characters[charId]?.allies
    .find(a => a.definitionId === allyDefId)?.instanceId;
}

/**
 * Returns a copy of `state` with `agent` appended to the given player's
 * in-play agents list. Used by tests that need a face-up (or face-down) agent
 * in play, e.g. the Withdrawn to Mordor (dm-165) card test.
 */
export function withAgentInPlay(
  state: GameState,
  playerIdx: number,
  agent: AgentInPlay,
): GameState {
  const players = state.players.map((p, i) =>
    i === playerIdx ? { ...p, agents: [...p.agents, agent] } : p,
  ) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Eliminate a Fallen-wizard's declared avatar: move it from the play deck to
 * the removed-from-play pile. Used to exercise CoE 2.2.F1's "avatar leaves
 * play" trigger, which is gated on actual elimination — not merely on the
 * avatar being absent from the company (e.g. declared but not yet played).
 */
export function withAvatarEliminated(
  state: GameState,
  playerIdx: number,
  avatarDefId: CardDefinitionId,
): GameState {
  const player = state.players[playerIdx];
  const eliminated = player.playDeck.find(c => c.definitionId === avatarDefId)!;
  const players = state.players.map((p, i) =>
    i === playerIdx
      ? { ...p, playDeck: p.playDeck.filter(c => c !== eliminated), outOfPlayPile: [...p.outOfPlayPile, eliminated] }
      : p,
  ) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Eliminate a character mid-play: remove it from its company and the
 * character map and put its card in the owner's out-of-play pile. Stands in
 * for an elimination the test does not need to stage (e.g. a failed body
 * check from A Malady Without Healing) when only the departure matters.
 * The character must carry no items, allies or followers.
 */
export function withCharacterEliminated(
  state: GameState,
  playerIdx: number,
  characterId: CardInstanceId,
): GameState {
  const player = state.players[playerIdx];
  const character = player.characters[characterId];
  const characters = { ...player.characters };
  delete characters[characterId];
  const updated = {
    ...player,
    characters,
    companies: player.companies.map(c => ({ ...c, characters: c.characters.filter(id => id !== characterId) })),
    outOfPlayPile: [...player.outOfPlayPile, { instanceId: characterId, definitionId: character.definitionId }],
  };
  const players = state.players.map((p, i) => (i === playerIdx ? updated : p)) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Place an on-guard card on a player's company and return the updated
 * GameState + card. Cards are placed face-down by default; pass
 * `revealed: true` to place a pre-revealed card (e.g. for testing the
 * post-reveal chain in rule 6.16).
 */
export function placeOnGuard(
  state: GameState,
  playerIdx: number,
  companyIdx: number,
  hazardDefId: CardDefinitionId,
  opts?: { revealed?: boolean },
): { state: GameState; ogCard: OnGuardCard } {
  const ogCard: OnGuardCard = {
    instanceId: mint(),
    definitionId: hazardDefId,
    revealed: opts?.revealed ?? false,
  };
  const company = state.players[playerIdx].companies[companyIdx];
  const updatedCompany = { ...company, onGuardCards: [...company.onGuardCards, ogCard] };
  const updatedCompanies = [...state.players[playerIdx].companies];
  updatedCompanies[companyIdx] = updatedCompany;
  const updatedPlayer = { ...state.players[playerIdx], companies: updatedCompanies };
  const p0 = playerIdx === 0 ? updatedPlayer : state.players[0];
  const p1 = playerIdx === 1 ? updatedPlayer : state.players[1];
  return { state: { ...state, players: [p0, p1] as unknown as typeof state.players }, ogCard };
}

/**
 * Build a state where both players have companies at the same site (Moria)
 * in the play-resources step, with siteEntered = true.
 * P1 is active (resource player), P2 is the hazard player.
 */
export function buildOpponentInfluenceState(opts?: {
  p1Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p2Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  turnNumber?: number;
  sitePhaseOverrides?: Partial<SitePhaseState>;
  p1Hand?: Parameters<typeof buildTestState>[0]['players'][0]['hand'];
}) {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: MORIA, characters: opts?.p1Chars ?? [ARAGORN] }],
        hand: opts?.p1Hand ?? [],
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        companies: [{ site: MORIA, characters: opts?.p2Chars ?? [LEGOLAS] }],
        hand: [],
        siteDeck: [LORIEN],
      },
    ],
    phase: Phase.Site,
    recompute: true,
  });

  return {
    ...state,
    turnNumber: opts?.turnNumber ?? 3,
    phaseState: makeSitePhase(opts?.sitePhaseOverrides),
  };
}

/** Build a state with both players' companies and configurable sites. */
export function buildTargetState(opts: {
  p1Site: CardDefinitionId;
  p2Site: CardDefinitionId;
  p1Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p2Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p1Hand?: Parameters<typeof buildTestState>[0]['players'][0]['hand'];
}) {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: opts.p1Site, characters: opts.p1Chars ?? [ARAGORN] }],
        hand: opts.p1Hand ?? [],
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        companies: [{ site: opts.p2Site, characters: opts.p2Chars ?? [LEGOLAS] }],
        hand: [],
        siteDeck: [LORIEN],
      },
    ],
    phase: Phase.Site,
    recompute: true,
  });

  return {
    ...state,
    turnNumber: 3,
    phaseState: makeSitePhase(),
  };
}

/**
 * Build a Fallen-wizard influence scenario: player 0 is a Fallen-wizard with
 * `avatar` at `p1Site`; player 1 is the opponent at `p2Site`. In-play
 * `factions` and extra in-play cards (`p1CardsInPlay`, e.g. Prophet of Doom)
 * are seeded onto player 0, and an explicit `stagePoints` override is applied
 * last (after `recomputeDerived`, which otherwise derives it from in-play stage
 * cards) so the Pallando-specific stage-point play gate can be exercised
 * directly. In the default Site phase both companies have entered their sites
 * on turn 3, so opponent-influence attempts are legal (CoE 10.10 guards met).
 */
export function buildFallenWizardInfluenceState(opts: {
  avatar: CardDefinitionId;
  p1Site: CardDefinitionId;
  p2Site: CardDefinitionId;
  p2Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p1Hand?: CardDefinitionId[];
  stagePoints?: number;
  factions?: CardDefinitionId[];
  p1CardsInPlay?: CardDefinitionId[];
  turnNumber?: number;
  phase?: Phase;
  p2Alignment?: Alignment;
}): GameState {
  const phase = opts.phase ?? Phase.Site;
  let state = buildTestState({
    activePlayer: PLAYER_1,
    phase,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.FallenWizard,
        companies: [{ site: opts.p1Site, characters: [opts.avatar] }],
        hand: opts.p1Hand ?? [],
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        alignment: opts.p2Alignment,
        companies: [{ site: opts.p2Site, characters: opts.p2Chars ?? [LEGOLAS] }],
        hand: [],
        siteDeck: [LORIEN],
      },
    ],
  });
  for (const faction of opts.factions ?? []) state = addCardInPlay(state, RESOURCE_PLAYER, faction);
  for (const card of opts.p1CardsInPlay ?? []) state = addCardInPlay(state, RESOURCE_PLAYER, card);
  state = recomputeDerived(state);
  if (phase === Phase.Site) {
    state = { ...state, turnNumber: opts.turnNumber ?? 3, phaseState: makeSitePhase() };
  } else if (opts.turnNumber !== undefined) {
    state = { ...state, turnNumber: opts.turnNumber };
  }
  if (opts.stagePoints !== undefined) {
    const players = state.players.map(
      (p, i) => i === RESOURCE_PLAYER ? { ...p, stagePoints: opts.stagePoints! } : p,
    ) as unknown as typeof state.players;
    state = { ...state, players };
  }
  return state;
}

/**
 * Build a state at play-resources with both players at Moria.
 * P2 has many characters so their unused GI is low (easier to influence).
 */
export function buildResolutionState(opts?: {
  p1Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p2Chars?: Parameters<typeof buildTestState>[0]['players'][0]['companies'][0]['characters'];
  p1Hand?: Parameters<typeof buildTestState>[0]['players'][0]['hand'];
  attackerCheatRoll?: number;
  p1Alignment?: Alignment;
  p2Alignment?: Alignment;
}) {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: MORIA, characters: opts?.p1Chars ?? [ARAGORN] }],
        hand: opts?.p1Hand ?? [],
        siteDeck: [MINAS_TIRITH],
        alignment: opts?.p1Alignment,
      },
      {
        id: PLAYER_2,
        // Give P2 many characters to use up GI (20 - sum(minds) = low unused GI)
        // Legolas(6) + Gimli(6) + Bilbo(5) = 17 mind, unused GI = 3
        companies: [{ site: MORIA, characters: opts?.p2Chars ?? [LEGOLAS, GIMLI, BILBO] }],
        hand: [],
        siteDeck: [LORIEN],
        alignment: opts?.p2Alignment,
      },
    ],
    phase: Phase.Site,
    recompute: true,
  });

  return {
    ...state,
    turnNumber: 3,
    cheatRollTotal: opts?.attackerCheatRoll ?? null,
    phaseState: makeSitePhase(),
  };
}

/** Execute the attacker's influence attempt against a specific target. */
export function attemptInfluence(state: GameState, targetDefId?: string) {
  const actions = viableActions(state, PLAYER_1, 'opponent-influence-attempt') as { action: OpponentInfluenceAttemptAction }[];
  expect(actions.length).toBeGreaterThan(0);
  const attempt = targetDefId
    ? actions.find(a => {
      const tChar = state.players[1].characters[a.action.targetInstanceId];
      return tChar && tChar.definitionId === targetDefId && !a.action.revealedCardInstanceId;
    })
    : actions.find(a => !a.action.revealedCardInstanceId);
  expect(attempt).toBeDefined();
  const result = reduce(state, attempt!.action);
  expect(result.error).toBeUndefined();
  return { state: result.state, action: attempt!.action, effects: result.effects };
}

/**
 * Split the opponent-influence attempts available to player 1 into those that
 * reveal a card from hand (`withReveal`) and the plain attempts (`base`).
 */
export function influenceRevealSplit(state: GameState) {
  const all = viableActions(state, PLAYER_1, 'opponent-influence-attempt') as { action: OpponentInfluenceAttemptAction }[];
  return {
    withReveal: all.filter(a => a.action.revealedCardInstanceId !== undefined),
    base: all.filter(a => a.action.revealedCardInstanceId === undefined),
  };
}

/**
 * Fallen-wizard influence scenario where both companies stand at `site`, the
 * opponent's character carries `itemDef`, and player 1 holds an identical copy.
 */
export function buildFwItemRevealState(site: CardDefinitionId, itemDef: CardDefinitionId): GameState {
  return buildFallenWizardInfluenceState({
    avatar: ARAGORN, p1Site: site, p2Site: site,
    p2Chars: [{ defId: LEGOLAS, items: [itemDef] }],
    p1Hand: [itemDef],
  });
}

/** Execute the defender's roll using the legal action (which includes the explanation). */
export function defendInfluence(state: GameState) {
  const actions = viableActions(state, PLAYER_2, 'opponent-influence-defend');
  expect(actions.length).toBe(1);
  const result = reduce(state, actions[0].action);
  expect(result.error).toBeUndefined();
  return result;
}

// ─── Play-and-resolve helpers ────────────────────────────────────────────────

/** Play a hazard card and resolve the chain (both players pass). */
export function playHazardAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetCompanyId: CompanyId,
): GameState {
  return playAndResolve(state, { type: 'play-hazard', player, cardInstanceId, targetCompanyId });
}

/**
 * Play a creature hazard with keying info and resolve the chain.
 * Returns the state after chain resolution (combat should be active).
 */
export function playCreatureHazardAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetCompanyId: CompanyId,
  keyedBy: CreatureKeyingMatch,
): GameState {
  const result = reduce(state, {
    type: 'play-hazard',
    player,
    cardInstanceId,
    targetCompanyId,
    keyedBy,
  });
  expect(result.error).toBeUndefined();
  return resolveChain(result.state);
}

/**
 * Run through creature combat: assign a single strike to the specified
 * character, resolve it with the given dice roll, and optionally handle
 * the body check. Returns the state after combat finalizes.
 *
 * @param state - State with active combat (after playing a creature hazard)
 * @param characterDefId - Definition ID of the character to assign the strike to
 * @param strikeRoll - Cheat roll total for strike resolution
 * @param bodyRoll - Cheat roll total for the body check (null to skip)
 * @param tapToFight - Whether to pick the tap-to-fight variant (default false)
 * @param attacker - Player whose character is being struck (default PLAYER_1)
 * @param defender - Opponent player for body checks (default PLAYER_2)
 */
export function runCreatureCombat(
  state: GameState,
  characterDefId: CardDefinitionId,
  strikeRoll: number,
  bodyRoll: number | null,
  tapToFight = false,
  attacker: PlayerId = PLAYER_1,
  defender: PlayerId = PLAYER_2,
): GameState {
  const charId = findCharInstanceId(state, attacker === PLAYER_1 ? 0 : 1, characterDefId);

  // Assign strike
  const result = reduce(state, { type: 'assign-strike', player: attacker, characterId: charId });
  expect(result.error).toBeUndefined();

  // Resolve strike
  const afterStrike = executeAction(result.state, attacker, 'resolve-strike', strikeRoll, tapToFight);

  // Body check if needed. Creature/agent body checks are rolled by the
  // defender's opponent (CoE 3.I.1: the creature belongs to the attacker,
  // here `attacker`); character body checks are rolled by `defender`.
  if (afterStrike.combat?.phase === 'body-check' && bodyRoll !== null) {
    const bodyRoller = afterStrike.combat.bodyCheckTarget === 'creature' ? attacker : defender;
    return executeAction(afterStrike, bodyRoller, 'body-check-roll', bodyRoll);
  }

  return afterStrike;
}

/** Play a short event and resolve the chain (both players pass). */
export function playShortEventAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetInstanceId: CardInstanceId,
): GameState {
  return playAndResolve(state, { type: 'play-short-event', player, cardInstanceId, targetInstanceId });
}

/** Play a permanent event and resolve the chain (both players pass). */
export function playPermanentEventAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetCharacterId?: CardInstanceId,
  opts?: {
    targetSiteDefinitionId?: CardDefinitionId;
    discardCardInstanceId?: CardInstanceId;
    discardItemInstanceId?: CardInstanceId;
    targetCompanyId?: CompanyId;
    targetItemInstanceId?: CardInstanceId;
    companionCardInstanceId?: CardInstanceId;
    storeItemInstanceId?: CardInstanceId;
    storeCharacterId?: CardInstanceId;
    opposedCharacterId?: CardInstanceId;
    targetPermanentEventInstanceId?: CardInstanceId;
  },
): GameState {
  return playAndResolve(state, {
    type: 'play-permanent-event', player, cardInstanceId, targetCharacterId,
    ...opts,
  });
}

/**
 * Play a dual-mode hazard creature (`creature-alt-event`, mode
 * `permanent-event` — the Nine: Witch-king tw-113, Khamûl tw-47, Adûnaphel
 * tw-2, Ûvatha tw-107, Ren tw-83) from the hazard player's hand in its
 * permanent-event mode against the target company, and resolve the chain. The
 * card ends up untapped in the hazard player's `cardsInPlay`.
 */
export function playAltPermanentEventAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetCompanyId: CompanyId,
): GameState {
  return playAndResolve(state, {
    type: 'play-hazard', player, cardInstanceId, targetCompanyId, altEventMode: 'permanent-event',
  });
}

/**
 * Tap an in-play dual-mode creature-permanent-event during the opponent's
 * movement/hazard phase ("becomes a short-event") and resolve the resulting
 * chain. Picks the offered `tap-alt-permanent-event` action for the given card,
 * optionally the one naming `targetCharacterId` (Adûnaphel tw-2's on-tap
 * character tap). Asserts the tap is actually offered.
 */
export function tapAltPermanentEventAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
  targetCharacterId?: CardInstanceId,
): GameState {
  const tap = viableActions(state, player, 'tap-alt-permanent-event').find(a => {
    const action = a.action as { cardInstanceId?: CardInstanceId; targetCharacterId?: CardInstanceId };
    if (action.cardInstanceId !== cardInstanceId) return false;
    return targetCharacterId === undefined || action.targetCharacterId === targetCharacterId;
  });
  expect(tap).toBeDefined();
  return playAndResolve(state, tap!.action);
}

/** Play a long event and resolve the chain (both players pass). */
export function playLongEventAndResolve(
  state: GameState,
  player: PlayerId,
  cardInstanceId: CardInstanceId,
): GameState {
  return playAndResolve(state, { type: 'play-long-event', player, cardInstanceId });
}

// ─── Auto-attack state builders ──────────────────────────────────────────────

/**
 * Adds cards to the resource player's (P1) cardsInPlay.
 *
 * @param state - A state built by `buildSitePhaseState` or similar.
 * @param cards - Card instances to add to P1's cardsInPlay.
 */
export function addP1CardsInPlay<T extends GameState>(
  state: T,
  cards: CardInPlay[],
): T {
  const players = state.players.map((p, i) =>
    i === 0 ? { ...p, cardsInPlay: [...p.cardsInPlay, ...cards] } : p,
  ) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Adds cards to the hazard player's (P2) cardsInPlay.
 *
 * @param state - A state built by `buildSitePhaseState` or similar.
 * @param cards - Card instances to add to P2's cardsInPlay.
 */
export function addP2CardsInPlay<T extends GameState>(
  state: T,
  cards: CardInPlay[],
): T {
  const players = state.players.map((p, i) =>
    i === 1 ? { ...p, cardsInPlay: [...p.cardsInPlay, ...cards] } : p,
  ) as unknown as typeof state.players;
  return { ...state, players };
}

/**
 * Build a Ringwraith site-phase state stopped at the `automatic-attacks` step,
 * with `characters` forming a single company at `site`. Used to drive a minion
 * site's "each character faces 1 strike" automatic attack (e.g. Beorn's House,
 * Edoras, Raider-hold, Thranduil's Halls, Variag Camp, The Worthy Hills). The
 * opponent sits at Minas Morgul so the state is a valid two-player game.
 *
 * Pass an all-Men/Elves company for a covert company (detainment fires) or
 * include an Orc (e.g. le-31) to make the company overt.
 *
 * @param site - Minion site definition ID hosting the each-character attack.
 * @param characters - Character definition IDs forming the entering company.
 */
export function setupRingwraithAutoAttack(
  site: CardDefinitionId,
  characters: CardDefinitionId[],
): GameState {
  const MINAS_MORGUL = 'le-390' as CardDefinitionId;
  const DOL_GULDUR = 'le-367' as CardDefinitionId;
  const LAGDUF = 'le-18' as CardDefinitionId;
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Site,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site, characters }],
        hand: [],
        siteDeck: [MINAS_MORGUL],
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Ringwraith,
        companies: [{ site: MINAS_MORGUL, characters: [LAGDUF] }],
        hand: [],
        siteDeck: [DOL_GULDUR],
      },
    ],
  });
  const sitePhaseState: SitePhaseState = {
    phase: Phase.Site,
    step: 'automatic-attacks',
    activeCompanyIndex: 0,
    handledCompanyIds: [],
    siteEntered: false,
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
  return { ...base, phaseState: sitePhaseState };
}

/**
 * Run through auto-attack combat at a site. Triggers the attack via a pass
 * action, assigns a single strike to the specified character, resolves it
 * with the given dice roll, and optionally handles the body check.
 *
 * @param baseState - State at the automatic-attacks step (use setupAutoAttackStep)
 * @param characterDefId - Definition ID of the character to assign the strike to
 * @param strikeRoll - Cheat roll total for strike resolution
 * @param bodyRoll - Cheat roll total for the body check (null to skip)
 * @param tapToFight - Whether to pick the tap-to-fight variant (default true)
 * @param attacker - Player triggering the attack (default PLAYER_1)
 * @param defender - Opponent player for body checks (default PLAYER_2)
 */
export function runAutoAttackCombat(
  baseState: GameState,
  characterDefId: CardDefinitionId,
  strikeRoll: number,
  bodyRoll: number | null,
  tapToFight = true,
  attacker: PlayerId = PLAYER_1,
  defender: PlayerId = PLAYER_2,
): ReducerResult {
  // Trigger auto-attack
  let result = reduce(baseState, { type: 'pass', player: attacker });
  expect(result.error).toBeUndefined();
  expect(result.state.combat).toBeDefined();

  const charId = findCharInstanceId(result.state, attacker === PLAYER_1 ? 0 : 1, characterDefId);

  // Assign strike
  result = reduce(result.state, { type: 'assign-strike', player: attacker, characterId: charId });
  expect(result.error).toBeUndefined();

  // Get resolve-strike action from legal actions
  const resolveActions = viableActions({ ...result.state, cheatRollTotal: strikeRoll }, attacker, 'resolve-strike');
  expect(resolveActions.length).toBeGreaterThan(0);
  const selectedAction = tapToFight
    ? (resolveActions.find(a => 'tapToFight' in a.action && a.action.tapToFight)?.action ?? resolveActions[0].action)
    : (resolveActions.find(a => 'tapToFight' in a.action && !a.action.tapToFight)?.action ?? resolveActions[0].action);

  result = reduce({ ...result.state, cheatRollTotal: strikeRoll }, selectedAction);
  expect(result.error).toBeUndefined();

  // If body check is needed. Creature/agent body checks are rolled by the
  // defender's opponent (CoE 3.I.1: the creature belongs to the attacker,
  // here `attacker`); character body checks are rolled by `defender`.
  if (result.state.combat?.phase === 'body-check' && bodyRoll !== null) {
    const bodyRoller = result.state.combat.bodyCheckTarget === 'creature' ? attacker : defender;
    const bodyActions = viableActions(result.state, bodyRoller, 'body-check-roll');
    expect(bodyActions.length).toBeGreaterThan(0);
    result = reduce({ ...result.state, cheatRollTotal: bodyRoll }, bodyActions[0].action);
    expect(result.error).toBeUndefined();
  }

  return result;
}

/**
 * Run a multi-character automatic-attack from the setupAutoAttackStep state.
 * Triggers the attack via a pass from the resource player, assigns characters
 * in strikeDefs order, then resolves each strike.
 *
 * @param baseState - State at the automatic-attacks step (use setupAutoAttackStep).
 * @param strikeDefs - Ordered list of characters and their outcome parameters.
 *   - `characterDefId`: character definition ID to assign to a strike
 *   - `roll`: cheat roll total (2–12) for strike resolution
 *   - `tapToFight`: if true (default), character taps to fight at full prowess; if false, stays untapped at prowess-3
 *   - `bodyRoll`: cheat roll for body check if wounded; defaults to 12 (survives)
 * @param resourcePlayer - The resource player who assigns characters (default PLAYER_1).
 * @param hazardPlayer - The hazard player who rolls body checks (default PLAYER_2).
 * @returns ReducerResult after all strikes resolved and combat finalized.
 */
export function runAutoAttackCombatMulti(
  baseState: GameState,
  strikeDefs: Array<{ characterDefId: CardDefinitionId; roll: number; tapToFight?: boolean; bodyRoll?: number }>,
  resourcePlayer: PlayerId = PLAYER_1,
  hazardPlayer: PlayerId = PLAYER_2,
): ReducerResult {
  // Trigger auto-attack
  const result = reduce(baseState, { type: 'pass', player: resourcePlayer });
  expect(result.error).toBeUndefined();
  expect(result.state.combat).toBeDefined();

  return continueAutoAttackCombat(result.state, strikeDefs, resourcePlayer, hazardPlayer);
}

/**
 * Continue resolving an already-active automatic-attack combat: assigns
 * characters in `strikeDefs` order (falling back to the attacker assigning
 * any remaining unassigned combatants), then resolves each strike/body-check
 * in sequence. Shares its post-trigger logic with {@link runAutoAttackCombatMulti},
 * which calls this after triggering the attack via a resource-player pass —
 * use this directly when combat is already active (e.g. after a mid-combat
 * state mutation).
 *
 * @param state - State with `combat` already active from an automatic-attack.
 * @param strikeDefs - See {@link runAutoAttackCombatMulti}.
 * @param resourcePlayer - The resource player who assigns characters (default PLAYER_1).
 * @param hazardPlayer - The hazard player who rolls body checks (default PLAYER_2).
 * @returns ReducerResult after all strikes resolved and combat finalized.
 */
export function continueAutoAttackCombat(
  state: GameState,
  strikeDefs: Array<{ characterDefId: CardDefinitionId; roll: number; tapToFight?: boolean; bodyRoll?: number }>,
  resourcePlayer: PlayerId = PLAYER_1,
  hazardPlayer: PlayerId = PLAYER_2,
): ReducerResult {
  const resIdx = state.players.findIndex(p => p.id === resourcePlayer);
  let s = state;

  // Assign characters in order
  for (const { characterDefId } of strikeDefs) {
    if (s.combat?.assignmentPhase !== 'defender') break;
    const charId = findCharInstanceId(s, resIdx, characterDefId);
    const assignable = viableActions(s, resourcePlayer, 'assign-strike');
    const act = assignable.find(ea => (ea.action as { characterId: unknown }).characterId === charId);
    if (act) {
      const r = reduce(s, act.action);
      expect(r.error).toBeUndefined();
      s = r.state;
    }
  }

  // Defender passes if still in defender assignment
  if (s.combat?.assignmentPhase === 'defender') {
    const r = reduce(s, { type: 'pass', player: resourcePlayer });
    if (!r.error) s = r.state;
  }

  // Attacker assigns any remaining unassigned combatants
  while (s.combat?.phase === 'assign-strikes' && s.combat.assignmentPhase === 'attacker') {
    const assignable = viableActions(s, hazardPlayer, 'assign-strike');
    if (assignable.length === 0) break;
    const r = reduce(s, assignable[0].action);
    if (r.error) break;
    s = r.state;
  }

  // Resolve strikes
  while (s.combat && s.combat.phase !== 'assign-strikes') {
    if (s.combat.phase === 'choose-strike-order') {
      const actions = viableActions(s, resourcePlayer, 'choose-strike-order');
      if (actions.length === 0) break;
      const r = reduce(s, actions[0].action);
      if (r.error) break;
      s = r.state;
    } else if (s.combat.phase === 'resolve-strike') {
      const charId = s.combat.strikeAssignments[s.combat.currentStrikeIndex]?.characterId;
      const defId = charId ? resolveInstanceId(s, charId) : undefined;
      const sd = defId ? strikeDefs.find(d => d.characterDefId === defId) : undefined;
      const roll = sd?.roll ?? 6;
      const tap = sd?.tapToFight ?? true;
      const actions = viableActions({ ...s, cheatRollTotal: roll }, resourcePlayer, 'resolve-strike');
      if (actions.length === 0) break;
      const chosen = tap
        ? (actions.find(a => 'tapToFight' in a.action && a.action.tapToFight)?.action ?? actions[0].action)
        : (actions.find(a => 'tapToFight' in a.action && !a.action.tapToFight)?.action ?? actions[0].action);
      const r = reduce({ ...s, cheatRollTotal: roll }, chosen);
      if (r.error) break;
      s = r.state;
    } else if (s.combat.phase === 'body-check') {
      const charIdx = s.combat.currentStrikeIndex;
      const charId = s.combat.strikeAssignments[charIdx]?.characterId;
      const defId = charId ? resolveInstanceId(s, charId) : undefined;
      const sd = defId ? strikeDefs.find(d => d.characterDefId === defId) : undefined;
      const bodyRoll = sd?.bodyRoll ?? 12;
      // Creature/agent body checks are rolled by the defender (CoE 3.I.1: the
      // creature belongs to the attacker); character body checks are rolled
      // by the attacker.
      const bodyRoller = s.combat.bodyCheckTarget === 'creature' ? resourcePlayer : hazardPlayer;
      const actions = viableActions(s, bodyRoller, 'body-check-roll');
      if (actions.length === 0) break;
      const r = reduce({ ...s, cheatRollTotal: bodyRoll }, actions[0].action);
      if (r.error) break;
      s = r.state;
    } else if (s.combat.phase === 'item-salvage') {
      const r = reduce(s, { type: 'pass', player: resourcePlayer });
      if (r.error) break;
      s = r.state;
    } else {
      break;
    }
  }

  return { state: s };
}

/**
 * Run through a card-triggered auto-attack (card-triggered-attack source) that is
 * already active on `state.combat`. Assigns each strike in `strikeDefs` order:
 * the defender fills their assignments first, then the attacker handles any
 * remaining unassigned combatants plus optional excess. Resolves each
 * character's strike in sequence and handles body checks.
 *
 * Use this after playing a resource permanent event whose `trigger-attack-on-play`
 * effect (e.g. Rescue Prisoners) places combat on the state during chain resolution.
 *
 * @param state - Game state with active `card-triggered-attack` combat.
 * @param strikeDefs - Ordered list of `{ characterDefId, roll, bodyRoll? }`. Repeat
 *   a `characterDefId` to assign excess strikes. The defending player controls
 *   character assignment; the engine assigns remaining unassigned combatants to
 *   the attacker automatically via pass.
 * @returns State after all strikes resolved and combat finalized.
 */
export function runCardTriggeredAttackCombat(
  state: GameState,
  strikeDefs: Array<{ characterDefId: CardDefinitionId; roll: number; bodyRoll?: number | null }>,
): GameState {
  const combat = state.combat!;
  const defPlayer = combat.defendingPlayerId;
  const atkPlayer = combat.attackingPlayerId;
  const defIdx = state.players.findIndex(p => p.id === defPlayer);

  let s = state;

  // Assign strikes: defender assigns first (untapped, unassigned characters only),
  // then passes so the attacker can assign any remaining unassigned combatants.
  const defAssigns = new Set<string>();
  for (const { characterDefId } of strikeDefs) {
    const charId = findCharInstanceId(s, defIdx, characterDefId);
    const assignable = viableActions(s, defPlayer, 'assign-strike');
    const thisAction = assignable.find(
      ea => (ea.action as { characterId: unknown }).characterId === charId,
    );
    if (thisAction) {
      const result = reduce(s, thisAction.action);
      expect(result.error).toBeUndefined();
      s = result.state;
      defAssigns.add(charId as string);
    }
  }

  // Defender passes if still in the defender-assignment sub-phase
  if (s.combat?.assignmentPhase === 'defender') {
    const passResult = reduce(s, { type: 'pass', player: defPlayer });
    if (!passResult.error) s = passResult.state;
  }

  // Attacker assigns any remaining unassigned combatants
  while (s.combat?.phase === 'assign-strikes' && s.combat.assignmentPhase === 'attacker') {
    const assignable = viableActions(s, atkPlayer, 'assign-strike');
    if (assignable.length === 0) break;
    const result = reduce(s, assignable[0].action);
    if (result.error) break;
    s = result.state;
  }

  // Resolve each assignment entry in sequence
  while (s.combat && s.combat.phase !== 'assign-strikes') {
    if (s.combat.phase === 'choose-strike-order') {
      s = executeAction(s, defPlayer, 'choose-strike-order');
    } else if (s.combat.phase === 'resolve-strike') {
      // Find the roll for the character currently being resolved
      const charId = s.combat.strikeAssignments[s.combat.currentStrikeIndex]?.characterId;
      const defId = charId ? resolveInstanceId(s, charId) : undefined;
      const strikeDef = defId
        ? strikeDefs.find(sd => sd.characterDefId === defId)
        : undefined;
      const roll = strikeDef?.roll ?? 6;
      s = executeAction(s, defPlayer, 'resolve-strike', roll, true);
    } else if (s.combat.phase === 'body-check') {
      const charIdx = s.combat.currentStrikeIndex;
      const charId = s.combat.strikeAssignments[charIdx]?.characterId;
      const defId = charId ? resolveInstanceId(s, charId) : undefined;
      const strikeDef = defId
        ? strikeDefs.find(sd => sd.characterDefId === defId)
        : undefined;
      const bodyRoll = strikeDef?.bodyRoll ?? null;
      // Creature/agent body checks are rolled by the defender (CoE 3.I.1: the
      // creature belongs to the attacker); character body checks are rolled
      // by the attacker.
      const bodyRoller = s.combat.bodyCheckTarget === 'creature' ? defPlayer : atkPlayer;
      if (bodyRoll !== null) {
        s = executeAction(s, bodyRoller, 'body-check-roll', bodyRoll);
      } else {
        // Skip body check with a safe roll (high number = character survives)
        s = executeAction(s, bodyRoller, 'body-check-roll', 12);
      }
    } else if (s.combat.phase === 'item-salvage') {
      s = executeAction(s, defPlayer, 'pass');
    } else {
      break;
    }
  }

  return s;
}

/** Instance ID of a company's on-guard card (defaults to the first one). */
export function onGuardCardIdAt(
  state: GameState,
  playerIdx: number,
  companyIdx = 0,
  ogIdx = 0,
): CardInstanceId {
  return getOnGuardCard(state, playerIdx, companyIdx, ogIdx).instanceId;
}

/**
 * Viable actions of a given type that target a hand card with the given
 * definition ID. Collapses the frequent pattern of collecting
 * `viableActions(...)` and then narrowing by looking up each action's
 * `cardInstanceId` in the player's hand to match `defId`.
 */
export function viableActionsForHandCard(
  state: GameState,
  playerId: PlayerId,
  actionType: string,
  playerIdx: number,
  defId: CardDefinitionId,
) {
  const matchingIds = new Set(
    state.players[playerIdx].hand
      .filter(c => c.definitionId === defId)
      .map(c => c.instanceId as string),
  );
  return viableActions(state, playerId, actionType).filter(ea => {
    const action = ea.action as { cardInstanceId?: CardInstanceId };
    return action.cardInstanceId !== undefined && matchingIds.has(action.cardInstanceId as string);
  });
}

/**
 * Character instance IDs targeted by the viable `play-short-event` actions of
 * a probe card added to the player's hand. Used to check whether a character
 * has a skill a skill-gated short event requires (e.g. sorcery for Govern the
 * Storms wh-45) — the skill-granting cards' certification probe.
 */
export function shortEventTargetIds(
  state: GameState,
  playerId: PlayerId,
  playerIdx: 0 | 1,
  probeDefId: CardDefinitionId,
): string[] {
  const withProbe = addCardToHand(state, playerIdx, probeDefId);
  return viableActionsForHandCard(withProbe, playerId, 'play-short-event', playerIdx, probeDefId)
    .map(ea => (ea.action as { targetCharacterId?: CardInstanceId }).targetCharacterId as string);
}

/** Hazards attached to a character (located by definition ID). */
export function getHazardsOn(
  state: GameState,
  playerIdx: number,
  charDefId: CardDefinitionId,
): readonly CardInPlay[] {
  return getCharacter(state, playerIdx, charDefId).hazards;
}

/** Items attached to a character (located by definition ID). */
export function getItemsOn(
  state: GameState,
  playerIdx: number,
  charDefId: CardDefinitionId,
): readonly CardInPlay[] {
  return getCharacter(state, playerIdx, charDefId).items;
}

/** Allies attached to a character (located by definition ID). */
export function getAlliesOn(
  state: GameState,
  playerIdx: number,
  charDefId: CardDefinitionId,
): readonly CardInPlay[] {
  return getCharacter(state, playerIdx, charDefId).allies;
}

/** Follower instance IDs attached to a character (located by definition ID). */
export function getFollowersOn(
  state: GameState,
  playerIdx: number,
  charDefId: CardDefinitionId,
): readonly CardInstanceId[] {
  return getCharacter(state, playerIdx, charDefId).followers;
}

/**
 * Build a single {@link CollectedEffect} wrapping a check-modifier. Used by
 * effect-resolver tests to assemble inputs without leaking resolver internals.
 */
export function makeCheckModifierEffect(
  check: CheckKind | readonly CheckKind[],
  value: number,
): CollectedEffect {
  return {
    effect: { type: 'check-modifier', check, value },
    sourceDef: undefined as never,
    sourceInstance: 'src-1' as never,
  };
}

/**
 * Build the pair of constraints River (tw-84) adds when it resolves: a
 * `site-phase-do-nothing` restriction plus a parallel `granted-action`
 * that lets an untapped ranger tap to cancel. Both share the same source
 * so `remove-constraint` sweeps them together.
 */
export function makeRiverConstraints(
  source: CardInstanceId,
  companyId: CompanyId,
  riverDefId: CardDefinitionId,
  boundSiteDefinitionId?: CardDefinitionId,
): readonly [Omit<ActiveConstraint, 'id'>, Omit<ActiveConstraint, 'id'>] {
  const restriction: Omit<ActiveConstraint, 'id'> = {
    source,
    sourceDefinitionId: riverDefId,
    scope: { kind: 'company-site-phase', companyId },
    target: { kind: 'company', companyId },
    kind: { type: 'site-phase-do-nothing', ...(boundSiteDefinitionId ? { boundSiteDefinitionId } : {}) },
  };
  const grant: Omit<ActiveConstraint, 'id'> = {
    source,
    sourceDefinitionId: riverDefId,
    scope: { kind: 'company-site-phase', companyId },
    target: { kind: 'company', companyId },
    kind: {
      type: 'granted-action',
      action: 'cancel-river',
      cost: { tap: 'character' },
      when: {
        $and: [
          { 'actor.skills': { $includes: 'ranger' } },
          { 'actor.status': 'untapped' },
        ],
      },
      apply: { type: 'remove-constraint', select: 'constraint-source' },
    },
  };
  return [restriction, grant];
}

/** Apply both River constraints to the state via {@link addConstraint}. */
export function addRiverConstraints(
  state: GameState,
  source: CardInstanceId,
  companyId: CompanyId,
  riverDefId: CardDefinitionId,
  boundSiteDefinitionId?: CardDefinitionId,
): GameState {
  const [restriction, grant] = makeRiverConstraints(source, companyId, riverDefId, boundSiteDefinitionId);
  return addConstraint(addConstraint(state, restriction), grant);
}

/**
 * Mint a River card, register both of its constraints on the active
 * company, and stash the card record somewhere `resolveInstanceId` can
 * find it so the constraint filter can read its `actor.skills`. Wraps
 * the three-step setup (mint + addConstraint×2 + pushCardInPlay) used
 * across every River test. Defaults to pushing the River into the
 * resource player's cardsInPlay because the River tests patch it there
 * as an artificial lookup target, not because the card is truly in that
 * player's ownership.
 *
 * `boundSiteDefinitionId`, when passed, ties the restriction to a specific
 * site (as `play-hazard`'s `targetSiteDefinitionId` does in production) so
 * tests can verify the restriction only fires when the company actually
 * arrives at that site.
 */
export function installRiverOnActiveCompany(
  state: GameState,
  riverDefId: CardDefinitionId,
  lookupPlayerIdx: 0 | 1 = 0,
  boundSiteDefinitionId?: CardDefinitionId,
): { state: GameState; riverInstance: CardInstanceId } {
  const riverInstance = mint();
  const companyId = companyIdAt(state, RESOURCE_PLAYER);
  const constrained = addRiverConstraints(state, riverInstance, companyId, riverDefId, boundSiteDefinitionId);
  const card: CardInPlay = {
    instanceId: riverInstance,
    definitionId: riverDefId,
    status: CardStatus.Untapped,
  };
  return { state: pushCardInPlay(constrained, lookupPlayerIdx, card), riverInstance };
}

/**
 * Build a Great Ship (tw-248) granted-action constraint payload. Mirrors
 * what the card's `self-enters-play` apply produces: a turn-scoped
 * `granted-action` that offers `cancel-chain-entry` to any untapped
 * character in the target company when the site path is coastal and the
 * most-recent unresolved hazard targets the company (or an associated entity).
 */
export function makeGreatShipConstraint(
  sourceId: CardInstanceId,
  companyId: CompanyId,
  greatShipDefId: CardDefinitionId,
): Omit<ActiveConstraint, 'id'> {
  return {
    source: sourceId,
    sourceDefinitionId: greatShipDefId,
    scope: { kind: 'turn' },
    target: { kind: 'company', companyId },
    kind: {
      type: 'granted-action',
      action: 'cancel-chain-entry',
      phase: Phase.MovementHazard,
      cost: { tap: 'character' },
      when: {
        $and: [
          { 'chain.hazardCount': { $gt: 0 } },
          { 'chain.targetsCompany': true },
          { path: { $includes: 'coastal' } },
          { path: { $noConsecutiveOtherThan: 'coastal' } },
        ],
      },
      apply: { type: 'cancel-chain-entry', select: 'most-recent-unresolved-hazard' },
    },
  };
}

/**
 * Add an `auto-attack-race-duplicate` constraint for the given source card and race.
 * Mirrors the constraint added by the `self-enters-play → add-constraint` DSL path
 * when a permanent event like The Moon Is Dead enters play.
 *
 * Use this in test fixtures that pre-place a permanent event in `cardsInPlay`
 * without going through the play chain, so the duplication logic still fires.
 */
export function addRaceDuplicateConstraint<T extends GameState>(
  state: T,
  source: CardInstanceId,
  sourceDefinitionId: CardDefinitionId,
  race: Race,
  playerId: PlayerId,
): T {
  return addConstraint(state, {
    source,
    sourceDefinitionId,
    scope: { kind: 'until-cleared' },
    target: { kind: 'player', playerId },
    kind: { type: 'auto-attack-race-duplicate', race },
  }) as T;
}

// ─── Single-character combat scaffolding ────────────────────────────────────

/**
 * Options for {@link makeSingleCharCombatState}. Describes a combat where a
 * lone hero character (player 0, company 0, character 0) faces a synthetic
 * creature attack with the given prowess/body/race — used by card tests
 * that exercise modifiers keyed to a specific enemy race.
 */
export interface SingleCharCombatOpts {
  heroDefId: CardDefinitionId;
  creatureRace: Race;
  creatureProwess: number;
  creatureBody: number | null;
  /** If true, the test skips strike assignment (phase starts at `resolve-strike`). */
  preAssigned?: boolean;
  /**
   * Alignment of the defending player. Defaults to the hero side; pass
   * `Alignment.Ringwraith` (with a minion `site`) so a minion card's test
   * exercises the minion code paths rather than hero ones.
   */
  alignment?: Alignment;
  /** Site the defending company occupies. Defaults to Moria (hero copy). */
  site?: CardDefinitionId;
  /** Site deck for the defending player. Defaults to Minas Tirith (hero copy). */
  siteDeck?: readonly CardDefinitionId[];
  /** Hazard player's hand (e.g. a combat-reactive hazard to play). Defaults to empty. */
  hazardHand?: readonly CardDefinitionId[];
  /**
   * Cards placed in the hazard player's `cardsInPlay` before combat starts —
   * e.g. the real creature / Ahunt / At-Home card the attack comes from.
   */
  hazardCardsInPlay?: readonly CardInPlay[];
  /**
   * The attack's source. Defaults to a fabricated creature instance. A
   * function receives the built state (so a site automatic-attack can name
   * the defending company's current site instance).
   */
  attackSource?: AttackSource | ((state: GameState) => AttackSource);
}

/**
 * Build a state with a single character in combat against a fabricated
 * creature with the given race/prowess/body. Phase is M/H in Shadow; when
 * `preAssigned` is true the state is ready to resolve a strike, otherwise it
 * awaits assignment. Used by e.g. Éowyn's anti-nazgûl tests.
 *
 * The defending side defaults to hero fixtures; minion card tests pass
 * `alignment`/`site`/`siteDeck` to keep the fixture on their own alignment.
 */
export function makeSingleCharCombatState(opts: SingleCharCombatOpts): GameState {
  const built = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        ...(opts.alignment ? { alignment: opts.alignment } : {}),
        companies: [{ site: opts.site ?? MORIA, characters: [opts.heroDefId] }],
        hand: [],
        siteDeck: [...(opts.siteDeck ?? [MINAS_TIRITH])],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [...(opts.hazardHand ?? [])], siteDeck: [RIVENDELL] },
    ],
  });
  const state = opts.hazardCardsInPlay ? addP2CardsInPlay(built, [...opts.hazardCardsInPlay]) : built;

  const heroId = findCharInstanceId(state, RESOURCE_PLAYER, opts.heroDefId);
  const companyId = companyIdAt(state, RESOURCE_PLAYER);
  const attackSource: AttackSource = typeof opts.attackSource === 'function'
    ? opts.attackSource(state)
    : opts.attackSource ?? { type: 'creature', instanceId: `fake-${opts.creatureRace}` as never };

  const combat: CombatState = {
    attackSource,
    companyId,
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: 1,
    strikeProwess: opts.creatureProwess,
    creatureBody: opts.creatureBody,
    creatureRace: opts.creatureRace,
    strikeAssignments: opts.preAssigned
      ? [{ characterId: heroId, excessStrikes: 0, resolved: false }]
      : [],
    currentStrikeIndex: 0,
    phase: opts.preAssigned ? 'resolve-strike' : 'assign-strikes',
    assignmentPhase: opts.preAssigned ? 'done' : 'defender',
    bodyCheckTarget: null,
    detainment: false,
  };

  return { ...state, phaseState: makeShadowMHState(), combat };
}

/**
 * Options for {@link makeCompanyCombatState}. Generalizes
 * {@link makeSingleCharCombatState} to a multi-character company facing a
 * multi-strike attack — needed by tests exercising strike-assignment choices
 * (e.g. a `face-all-strikes-option` item) where a single defender or a single
 * strike would make the choice meaningless.
 */
export interface CompanyCombatOpts {
  /** The defending company's characters (bare definition IDs or full setups). */
  characters: readonly CharacterEntry[];
  creatureRace: Race;
  creatureProwess: number;
  creatureBody: number | null;
  /** Total strikes in the attack. Defaults to 1. */
  strikesTotal?: number;
  /** Site the defending company occupies. Defaults to Moria (hero copy). */
  site?: CardDefinitionId;
  /** Site deck for the defending player. Defaults to Minas Tirith (hero copy). */
  siteDeck?: readonly CardDefinitionId[];
  /** Defending player's hand. Defaults to empty. */
  hand?: readonly CardDefinitionId[];
}

/**
 * Build a state with a multi-character company in combat against a
 * fabricated creature attack, awaiting strike assignment (defender phase,
 * nothing assigned yet).
 */
export function makeCompanyCombatState(opts: CompanyCombatOpts): GameState {
  const state = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: opts.site ?? MORIA, characters: [...opts.characters] }],
        hand: [...(opts.hand ?? [])],
        siteDeck: [...(opts.siteDeck ?? [MINAS_TIRITH])],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });

  const companyId = companyIdAt(state, RESOURCE_PLAYER);

  const combat: CombatState = {
    attackSource: { type: 'creature', instanceId: `fake-${opts.creatureRace}` as never },
    companyId,
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: opts.strikesTotal ?? 1,
    strikeProwess: opts.creatureProwess,
    creatureBody: opts.creatureBody,
    creatureRace: opts.creatureRace,
    strikeAssignments: [],
    currentStrikeIndex: 0,
    phase: 'assign-strikes',
    assignmentPhase: 'defender',
    bodyCheckTarget: null,
    detainment: false,
  };

  return { ...state, phaseState: makeShadowMHState(), combat };
}

// ─── Detainment-strike scaffolding ──────────────────────────────────────────

/**
 * Options for {@link makeDetainmentStrikeState}.
 */
export interface DetainmentStrikeOpts {
  /** Whether the attack is detainment. */
  detainment: boolean;
  /** Creature's strike prowess. */
  strikeProwess: number;
  /** Creature body — null disables creature body check. */
  creatureBody?: number | null;
  /** Pre-strike status of the defending character (default Untapped). */
  charStatus?: CardStatus;
  /**
   * If set, a Barrow-wight creature card is minted into the hazard
   * player's cardsInPlay and used as the `attackSource`. Needed for
   * rule-8.34 MP/discard routing tests, which assert where the creature
   * card lands after `finalizeCombat`.
   */
  creatureInPlay?: CardDefinitionId;
  /**
   * If set, an ally with this definition is attached to Aragorn and the
   * strike is assigned to the ally instead of the character. Used by the
   * rule-8.32 ally-detainment tests.
   */
  allyDefId?: CardDefinitionId;
  /** Pre-strike status of the ally (default Untapped). */
  allyStatus?: CardStatus;
}

/**
 * Build a single-character M/H-phase state poised to resolve one strike
 * against Aragorn from a fabricated creature. Parameterised by the
 * detainment flag and creature stats so the rule-8.32 suite can exercise
 * every branch of the wound / body-check / tap path.
 *
 * Returns the state plus Aragorn's instance id for direct status
 * assertions after the strike resolves.
 */
export function makeDetainmentStrikeState(opts: DetainmentStrikeOpts): {
  state: GameState;
  characterId: CardInstanceId;
  creatureInstanceId: CardInstanceId;
  allyId: CardInstanceId | null;
} {
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });
  const characterId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
  const companyId = companyIdAt(base, RESOURCE_PLAYER);
  const withStatus = opts.charStatus ? setCharStatus(base, RESOURCE_PLAYER, ARAGORN, opts.charStatus) : base;

  let withAlly = withStatus;
  let allyId: CardInstanceId | null = null;
  if (opts.allyDefId) {
    withAlly = attachAllyToChar(withStatus, RESOURCE_PLAYER, ARAGORN, opts.allyDefId);
    if (opts.allyStatus) {
      withAlly = setAllyStatus(withAlly, RESOURCE_PLAYER, ARAGORN, opts.allyDefId, opts.allyStatus);
    }
    allyId = withAlly.players[RESOURCE_PLAYER].characters[characterId].allies[0].instanceId;
  }

  let creatureInstanceId: CardInstanceId = 'fake-creature' as CardInstanceId;
  let stateWithCreature: GameState = withAlly;
  if (opts.creatureInPlay) {
    creatureInstanceId = mint();
    const hazardIdx = stateWithCreature.players.findIndex(p => p.id === PLAYER_2);
    const players: [PlayerState, PlayerState] = [
      stateWithCreature.players[0],
      stateWithCreature.players[1],
    ];
    players[hazardIdx] = {
      ...players[hazardIdx],
      cardsInPlay: [
        ...players[hazardIdx].cardsInPlay,
        { instanceId: creatureInstanceId, definitionId: opts.creatureInPlay, status: CardStatus.Untapped },
      ],
    };
    stateWithCreature = { ...stateWithCreature, players };
  }

  const combat: CombatState = {
    attackSource: { type: 'creature', instanceId: creatureInstanceId },
    companyId,
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: 1,
    strikeProwess: opts.strikeProwess,
    creatureBody: opts.creatureBody ?? null,
    creatureRace: Race.Orc,
    strikeAssignments: [{ characterId: allyId ?? characterId, excessStrikes: 0, resolved: false }],
    currentStrikeIndex: 0,
    phase: 'resolve-strike',
    assignmentPhase: 'done',
    bodyCheckTarget: null,
    detainment: opts.detainment,
  };

  return {
    state: { ...stateWithCreature, phaseState: makeShadowMHState(), combat },
    characterId,
    creatureInstanceId,
    allyId,
  };
}

// ─── Opponent-influence scaffolding ─────────────────────────────────────────

/**
 * Build a site-phase state where PLAYER_1 is attempting opponent influence
 * against PLAYER_2's characters. PLAYER_2 has a wizard (Gandalf) and one
 * card in hand, ready to be used as a cancel-influence response. Used by
 * Wizard's Laughter (tw-362) and other spell-cancel tests.
 */
export function buildWizardCancelInfluenceState(handCard: CardDefinitionId): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: MORIA, characters: [GANDALF, LEGOLAS] }], hand: [handCard], siteDeck: [LORIEN] },
    ],
    phase: Phase.Site,
    recompute: true,
  });
  return {
    ...state,
    turnNumber: 3,
    cheatRollTotal: 12,
    phaseState: makeSitePhase(),
  };
}

// ─── Long-event / ahunt scaffolding ─────────────────────────────────────────

/**
 * Build an order-effects M/H state for a company moving through the given
 * region path, with an ahunt long-event card (plus any extras) in the
 * hazard player's cardsInPlay. Used by ahunt card tests to drive the
 * order-effects trigger without running through movement manually.
 */
export function buildAhuntOrderEffectsState(opts: {
  ahuntDefId: CardDefinitionId;
  pathNames: readonly string[];
  pathTypes: readonly RegionType[];
  extraCardsInPlay?: readonly CardDefinitionId[];
  /**
   * Which player holds the ahunt source card (and `extraCardsInPlay`). Defaults
   * to the hazard player (P2). Set to the moving player (P1) to model a Dragons
   * "Roused" faction's own region attack — its `cancel-manifestation-attacks`
   * suppresses it for the controller's own moving company (Smaug Roused le-285).
   */
  ahuntOwnerIndex?: 0 | 1;
  /**
   * Extra in-play cards for the moving player (P1), regardless of ahunt owner.
   * Used to place a "Roused" faction in the mover's play area while an
   * opponent's same-chain Ahunt sits in P2, to test the cross cancellation.
   */
  movingPlayerCardsInPlay?: readonly CardDefinitionId[];
}): GameState {
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      { id: PLAYER_1, companies: [{ site: EDHELLOND, characters: [ARAGORN, GANDALF] }], hand: [], siteDeck: [] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ],
  });

  const ownerCards: CardInPlay[] = [
    { instanceId: mint(), definitionId: opts.ahuntDefId, status: CardStatus.Untapped },
    ...(opts.extraCardsInPlay ?? []).map(defId => ({
      instanceId: mint(),
      definitionId: defId,
      status: CardStatus.Untapped,
    })),
  ];
  const movingCards: CardInPlay[] = (opts.movingPlayerCardsInPlay ?? []).map(defId => ({
    instanceId: mint(),
    definitionId: defId,
    status: CardStatus.Untapped,
  }));

  const ownerIndex = opts.ahuntOwnerIndex ?? 1;
  let withCards = ownerIndex === 0 ? addP1CardsInPlay(base, ownerCards) : addP2CardsInPlay(base, ownerCards);
  if (movingCards.length > 0) withCards = addP1CardsInPlay(withCards, movingCards);

  return {
    ...withCards,
    phaseState: makeMHState({
      step: 'order-effects' as const,
      resolvedSitePathNames: opts.pathNames as string[],
      resolvedSitePath: opts.pathTypes as RegionType[],
    }),
  };
}

/**
 * Foes Shall Fall (dm-59) fixture: P1's company (`characters`) at Rivendell is
 * at the M/H order-effects step with the given keying path, and `holderOn`
 * bears a P2-owned `hostDefId` holding `creatureDefId` off to the side. Passing
 * the step starts any held-creature attack.
 */
export function buildHeldCreatureOrderEffectsState(opts: {
  characters: readonly CardDefinitionId[];
  holderOn: CardDefinitionId;
  hostDefId: CardDefinitionId;
  creatureDefId: CardDefinitionId;
  pathTypes: readonly RegionType[];
  pathNames: readonly string[];
}): { state: GameState; hostId: CardInstanceId; creatureId: CardInstanceId } {
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [...opts.characters] }], hand: [], siteDeck: [MORIA] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ],
  });
  const held = attachHolderWithCreature(base, RESOURCE_PLAYER, opts.holderOn, opts.hostDefId, opts.creatureDefId);
  return {
    ...held,
    state: {
      ...held.state,
      phaseState: makeMHState({
        step: 'order-effects' as const,
        resolvedSitePath: [...opts.pathTypes],
        resolvedSitePathNames: [...opts.pathNames],
      }),
    },
  };
}

/**
 * M/H play-hazards state: PLAYER_1's Aragorn moves Rivendell → Moria and
 * PLAYER_2 (hazard) holds `hand`.
 */
export function buildMovingHazardPlayState(hand: CardDefinitionId[]): GameState {
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: MORIA }], hand: [], siteDeck: [] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand, siteDeck: [MINAS_TIRITH] },
    ],
  });
  return { ...base, phaseState: makeMHState() };
}

/**
 * Come at Need (as-25) fixture: PLAYER_2 (hazard) has `hostDefId` in play with
 * `allyDefId` held off to the side with it (no MP). `phase` selects the
 * scenario:
 * - `'order-effects'` (default): PLAYER_1 is active, its company
 *   (`characters`, alignment `moverAlignment`) at Rivendell moving to
 *   `destination`, at the M/H order-effects step — passing the step starts
 *   any held-ally attack;
 * - `'organization'`: PLAYER_2 is active in its organization phase.
 */
export function buildHeldAllyState(opts: {
  hostDefId: CardDefinitionId;
  allyDefId: CardDefinitionId;
  characters?: readonly CardDefinitionId[];
  destination?: CardDefinitionId;
  moverAlignment?: Alignment;
  phase?: 'order-effects' | 'organization';
}): { state: GameState; hostId: CardInstanceId; allyId: CardInstanceId } {
  const hostId = `${PLAYER_2 as string}-9001` as CardInstanceId;
  const allyId = `${PLAYER_2 as string}-9002` as CardInstanceId;
  const organization = opts.phase === 'organization';
  const base = buildTestState({
    phase: organization ? Phase.Organization : Phase.MovementHazard,
    activePlayer: organization ? PLAYER_2 : PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1, alignment: opts.moverAlignment ?? Alignment.Wizard,
        companies: [{ site: RIVENDELL, characters: [...(opts.characters ?? [ARAGORN])], destinationSite: opts.destination ?? MORIA }],
        hand: [], siteDeck: [],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: [], siteDeck: [MINAS_TIRITH],
        cardsInPlay: [
          { instanceId: hostId, definitionId: opts.hostDefId, status: CardStatus.Untapped, setAside: [allyId] },
          { instanceId: allyId, definitionId: opts.allyDefId, status: CardStatus.Untapped, setAsideHost: hostId, setAsideNoMp: true },
        ],
      },
    ],
  });
  const state: GameState = organization
    ? base
    : { ...base, phaseState: makeMHState({ step: 'order-effects' as const, resolvedSitePath: [RegionType.Wilderness], resolvedSitePathNames: ['Hollin'] }) };
  return { state: recomputeDerived(state), hostId, allyId };
}

/**
 * Drive an already-active ahunt combat sequence to completion, forcing every
 * strike roll (and body-check roll) to `roll` via `cheatRollTotal`. Returns the
 * terminal state (combat null) plus the distinct combats observed in order
 * (one entry per attack in a multi-attack ahunt like Mordor in Arms dm-72).
 *
 * A high roll (12) defeats every strike; a mid roll lets a high-prowess attack's
 * strikes succeed, so a grouped ahunt is not fully defeated. `resourcePlayer`
 * is the moving/defending player; `hazardPlayer` rolls body checks.
 */
export function runAhuntSequence(
  start: GameState,
  roll: number,
  resourcePlayer: PlayerId = PLAYER_1,
  hazardPlayer: PlayerId = PLAYER_2,
): { end: GameState; combats: Array<{ strikes: number; prowess: number; race?: Race; body: number | null }> } {
  let cur = start;
  const combats: Array<{ strikes: number; prowess: number; race?: Race; body: number | null }> = [];
  let lastKey = '';
  for (let i = 0; i < 400 && cur.combat !== null; i++) {
    const c = cur.combat;
    const key = `${c.strikesTotal}/${c.strikeProwess}/${c.creatureRace ?? ''}`;
    if (key !== lastKey) {
      combats.push({ strikes: c.strikesTotal, prowess: c.strikeProwess, race: c.creatureRace, body: c.creatureBody });
      lastKey = key;
    }
    cur = { ...cur, cheatRollTotal: roll };
    let acts = viableActions(cur, resourcePlayer, 'assign-strike');
    if (acts.length) { cur = dispatch(cur, acts[0].action); continue; }
    // Excess strikes (more strikes than characters) are assigned by the attacker.
    acts = viableActions(cur, hazardPlayer, 'assign-strike');
    if (acts.length) { cur = dispatch(cur, acts[0].action); continue; }
    acts = viableActions(cur, resourcePlayer, 'choose-strike-order');
    if (acts.length) { cur = dispatch(cur, acts[0].action); continue; }
    acts = viableActions(cur, resourcePlayer, 'resolve-strike');
    if (acts.length) { cur = dispatch(cur, acts[0].action); continue; }
    // Creature/agent body checks are rolled by the defender (CoE 3.I.1: the
    // creature belongs to the attacker); character body checks are rolled by
    // the attacker (hazardPlayer).
    const bodyRoller = c.bodyCheckTarget === 'creature' ? resourcePlayer : hazardPlayer;
    acts = viableActions(cur, bodyRoller, 'body-check-roll');
    if (acts.length) { cur = dispatch(cur, acts[0].action); continue; }
    let stepped = false;
    for (const pid of [resourcePlayer, hazardPlayer]) {
      const p = viableActions(cur, pid, 'pass');
      if (p.length) { cur = dispatch(cur, p[0].action); stepped = true; break; }
    }
    if (!stepped) break;
  }
  return { end: cur, combats };
}

// ─── On-guard scaffolding ───────────────────────────────────────────────────

/**
 * Build a site-phase state with PLAYER_1 at the given site and PLAYER_2 at
 * Lorien. Shared scaffolding for rule 6.02 (reveal-on-guard-attacks) and
 * similar on-guard tests where only the site and characters vary.
 */
export function buildSitePhaseTwoPlayer(opts: {
  site: CardDefinitionId;
  heroChars?: readonly CardDefinitionId[];
  heroHand?: readonly CardDefinitionId[];
  heroSiteDeck?: readonly CardDefinitionId[];
}): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Site,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: opts.site, characters: [...(opts.heroChars ?? [ARAGORN])] }],
        hand: [...(opts.heroHand ?? [])],
        siteDeck: [...(opts.heroSiteDeck ?? [])],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ],
  });
}

/**
 * Build a site-phase scenario where PLAYER_1's company has an on-guard
 * card attached. Returns the pre-configured state at the `play-resources`
 * step plus the OG card record so tests can target it by instance ID.
 */
export function buildOnGuardSiteScenario(opts: {
  site: CardDefinitionId;
  heroChars?: readonly CardDefinitionId[];
  heroHand?: readonly CardDefinitionId[];
  onGuard: CardDefinitionId;
}): { testState: GameState; ogCard: OnGuardCard } {
  const base = buildSitePhaseTwoPlayer({
    site: opts.site,
    heroChars: opts.heroChars,
    heroHand: opts.heroHand,
  });
  const { state, ogCard } = placeOnGuard(base, RESOURCE_PLAYER, 0, opts.onGuard);
  return { testState: { ...state, phaseState: makeSitePhase() }, ogCard };
}

// ─── Card-specific scenario builders ────────────────────────────────────────

/**
 * Build a play-hazards M/H state for An Unexpected Outpost (dm-45): the
 * hazard player's hand always contains AN_UNEXPECTED_OUTPOST, with optional
 * sideboard, discard, extra in-play cards, and additional hand cards.
 * PLAYER_1's company sits at Rivendell heading to Moria.
 */
export function buildAnUnexpectedOutpostMH(opts?: {
  sideboard?: CardDefinitionId[];
  discardPile?: CardDefinitionId[];
  p2CardsInPlay?: CardInPlay[];
  hand?: CardDefinitionId[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: [AN_UNEXPECTED_OUTPOST, ...(opts?.hand ?? [])],
        siteDeck: [MINAS_TIRITH],
        sideboard: opts?.sideboard ?? [],
        discardPile: opts?.discardPile ?? [],
        cardsInPlay: opts?.p2CardsInPlay ?? [],
      },
    ],
  });
  return { ...state, phaseState: makeMHState() };
}

/**
 * Set up an M/H combat vs. Cave-drake at Moria via wilderness. PLAYER_1 has
 * the given pair of heroes in their company and can hold an optional hand.
 * Returns the state immediately after the creature is revealed on the chain,
 * ready for strike assignment. Used by tw-209 (Dodge) etc.
 */
export function setupCombatWithCaveDrake(opts: {
  heroChars: readonly CharacterEntry[];
  heroHand?: readonly CardDefinitionId[];
  creatureDefId: CardDefinitionId;
  hazardCharacter?: CardDefinitionId;
  /** Cards to seed into the hazard player's cardsInPlay (e.g. a permanent
   * hazard event whose effect modifies the creature attack). */
  hazardCardsInPlay?: readonly CardInPlay[];
  /** Further cards for the hazard player's hand, after the creature (e.g. a
   * combat-window hazard to play once strikes are assigned). */
  extraHazardHand?: readonly CardDefinitionId[];
}): GameState {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: MORIA, characters: [...opts.heroChars] }],
        hand: [...(opts.heroHand ?? [])],
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [opts.hazardCharacter ?? GIMLI] }],
        hand: [opts.creatureDefId, ...(opts.extraHazardHand ?? [])],
        siteDeck: [RIVENDELL],
        ...(opts.hazardCardsInPlay ? { cardsInPlay: [...opts.hazardCardsInPlay] } : {}),
      },
    ],
  });

  const mhState = makeMHState({
    resolvedSitePath: [RegionType.Wilderness, RegionType.Wilderness],
    resolvedSitePathNames: ['Hollin', 'Enedhwaith'],
    destinationSiteType: SiteType.ShadowHold,
    destinationSiteName: 'Moria',
  });
  const gameState = { ...state, phaseState: mhState };

  const creatureId = handCardId(gameState, HAZARD_PLAYER);
  const companyId = companyIdAt(gameState, RESOURCE_PLAYER);
  const wildernessKeying = { method: 'region-type' as const, value: 'wilderness' };
  const s0 = playCreatureHazardAndResolve(gameState, PLAYER_2, creatureId, companyId, wildernessKeying);
  expect(s0.combat).not.toBeNull();
  return s0;
}

/**
 * Start a {@link setupCombatWithCaveDrake} creature attack and have the
 * defender assign its (single) strike to `strikeTargetDefId`, leaving the
 * combat in `resolve-strike` — the window for combat-played hazards such as
 * Bring Our Curses Home (dm-48), which may then target a *different*
 * company member than the one facing the strike.
 */
export function setupCombatStrikeAssignedTo(opts: {
  heroChars: readonly CharacterEntry[];
  creatureDefId: CardDefinitionId;
  extraHazardHand?: readonly CardDefinitionId[];
  strikeTargetDefId: CardDefinitionId;
}): GameState {
  const combat = setupCombatWithCaveDrake({
    heroChars: opts.heroChars, creatureDefId: opts.creatureDefId, extraHazardHand: opts.extraHazardHand,
  });
  const targetId = findCharInstanceId(combat, RESOURCE_PLAYER, opts.strikeTargetDefId);
  const state = dispatch(combat, { type: 'assign-strike', player: PLAYER_1, characterId: targetId });
  expect(state.combat?.phase).toBe('resolve-strike');
  return state;
}

/**
 * Resolve a Cave-drake's two strikes against the named defender: the
 * defender passes the cancel window, then the attacker assigns both
 * strikes. Returns the state ready for strike resolution.
 */
export function assignBothStrikesTo(
  state: GameState,
  targetDefId: CardDefinitionId,
): GameState {
  const targetId = findCharInstanceId(state, RESOURCE_PLAYER, targetDefId);
  let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
  s = dispatch(s, { type: 'assign-strike', player: PLAYER_2, characterId: targetId });
  s = dispatch(s, { type: 'assign-strike', player: PLAYER_2, characterId: targetId, excess: true });
  expect(s.combat!.phase).toBe('resolve-strike');
  return s;
}

/**
 * Jump a combat (e.g. from {@link makeCancelWindowCombat}) straight to the
 * `resolve-strike` step with its single strike assigned to the resource
 * player's character `targetDefId`, skipping the assignment flow. Preserves
 * every other combat field, so effects declared in the cancel window (e.g.
 * `forcedStrikeDefeat`) carry over into the strike resolution.
 */
export function placeSingleStrikeOn(state: GameState, targetDefId: CardDefinitionId): GameState {
  const characterId = findCharInstanceId(state, RESOURCE_PLAYER, targetDefId);
  return {
    ...state,
    combat: {
      ...state.combat!,
      phase: 'resolve-strike',
      assignmentPhase: 'done',
      currentStrikeIndex: 0,
      strikeAssignments: [{ characterId, excessStrikes: 0, resolved: false }],
    },
  };
}

/**
 * Build a Ringwraith (minion) defending company at Moria facing a single
 * creature attack in the assign-strikes window, for testing
 * `convert-creature-to-ally` (Ready to His Will le-220). The named creature is
 * added to the hazard player's cards-in-play as the attack source. Returns the
 * state and the attacking creature's instance id.
 */
export function buildRingwraithCreatureCombat(opts: {
  creatureDefId: CardDefinitionId;
  creatureRace: Race;
  characters: readonly CardDefinitionId[];
  hand: readonly CardDefinitionId[];
  strikeProwess?: number;
}): { state: GameState; creatureInstanceId: CardInstanceId } {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site: MORIA, characters: [...opts.characters] }],
        hand: [...opts.hand],
        siteDeck: [MINAS_TIRITH],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
    ],
  });
  const state = makeCancelWindowCombat(base, {
    creatureDefId: opts.creatureDefId,
    creatureRace: opts.creatureRace,
    strikesTotal: 1,
    strikeProwess: opts.strikeProwess ?? 9,
  });
  const creatureInstanceId = (state.combat!.attackSource as { instanceId: CardInstanceId }).instanceId;
  return { state, creatureInstanceId };
}

/**
 * Build an M/H order-effects state where PLAYER_1's company (with the given
 * hero characters) is moving from Rivendell to a fresh copy of the given
 * destination site. Dispatching `pass` triggers the transition into
 * draw-cards, surfacing draw-count modifiers. Used by wizard draw-modifier
 * tests (Alatar, etc.).
 *
 * Pass `movementType` to set the declared movement type on the phase state
 * (defaults to null) — needed by draw-modifiers that gate on the movement
 * type, e.g. A Short Rest (td-95), which applies only to region/starter moves.
 */
export function buildMHOrderEffectsDrawState(opts: {
  heroChars: readonly CardDefinitionId[];
  destinationSite: CardDefinitionId;
  heroSiteDeck?: readonly CardDefinitionId[];
  pathTypes?: readonly RegionType[];
  pathNames?: readonly string[];
  movementType?: MovementType;
}): GameState {
  const state = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: RIVENDELL, characters: [...opts.heroChars] }],
        hand: [],
        siteDeck: [...(opts.heroSiteDeck ?? [MORIA])],
        playDeck: makePlayDeck(),
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [ARAGORN] }],
        hand: [],
        siteDeck: [MINAS_TIRITH],
        playDeck: makePlayDeck(),
      },
    ],
  });

  const destInstId = mint();
  const company = {
    ...state.players[0].companies[0],
    destinationSite: { instanceId: destInstId, definitionId: opts.destinationSite, status: CardStatus.Untapped },
  };
  const players: readonly [PlayerState, PlayerState] = [
    { ...state.players[0], companies: [company] },
    state.players[1],
  ];

  const mhState = makeMHState({
    step: 'order-effects' as MovementHazardPhaseState['step'],
    resolvedSitePath: opts.pathTypes ? [...opts.pathTypes] : [],
    resolvedSitePathNames: opts.pathNames ? [...opts.pathNames] : [],
    ...(opts.movementType !== undefined ? { movementType: opts.movementType } : {}),
  });
  return { ...state, players, phaseState: mhState } as GameState;
}

/**
 * Build an M/H draw-cards state: PLAYER_1's Aragorn company moving by region
 * movement from Rivendell to `destinationSite` (default Moria — resource 2,
 * hazard 3 draws) with `hazardCardsInPlay` in the hazard player's play area,
 * already past order-effects so the draw maxima are computed. Used by draw-step
 * card tests such as Shadow of Mordor (td-68).
 */
export function buildMHDrawCardsStepState(opts: {
  hazardCardsInPlay: readonly CardDefinitionId[];
  destinationSite?: CardDefinitionId;
}): GameState {
  let state = buildMHOrderEffectsDrawState({
    heroChars: [ARAGORN],
    destinationSite: opts.destinationSite ?? MORIA,
    pathTypes: [RegionType.Wilderness],
    movementType: MovementType.Region,
  });
  for (const card of opts.hazardCardsInPlay) state = addCardInPlay(state, HAZARD_PLAYER, card);
  state = dispatch(state, { type: 'pass', player: PLAYER_1 });
  expect((state.phaseState as MovementHazardPhaseState).step).toBe('draw-cards');
  return state;
}

/**
 * Build a mid-strike M/H-phase combat state for rule 8.12: a synthetic
 * dragon creature attack against Aragorn is at `resolve-strike`, the hazard
 * player holds Dragon's Curse (td-16, the pool's only mid-strike hazard
 * play), and the M/H phase state carries an explicit hazard limit with
 * `hazardsAlreadyPlayed` hazards already counted against the company.
 */
export function makeMidStrikeHazardPlayState(opts: {
  hazardsAlreadyPlayed: number;
  hazardLimit?: number;
}): GameState {
  const DRAGONS_CURSE = 'td-16' as CardDefinitionId;
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [DRAGONS_CURSE], siteDeck: [RIVENDELL] },
    ],
  });
  const aragornId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
  const combat: CombatState = {
    attackSource: { type: 'creature', instanceId: 'synthetic-dragon' as CardInstanceId },
    companyId: companyIdAt(base, RESOURCE_PLAYER),
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: 1,
    strikeProwess: 8,
    creatureBody: null,
    creatureRace: Race.Dragon,
    strikeAssignments: [{ characterId: aragornId, excessStrikes: 0, resolved: false }],
    currentStrikeIndex: 0,
    phase: 'resolve-strike',
    assignmentPhase: 'done',
    bodyCheckTarget: null,
    detainment: false,
  };
  return {
    ...base,
    combat,
    phaseState: makeMHState({
      hazardLimitAtReveal: opts.hazardLimit ?? 2,
      hazardsPlayedThisCompany: opts.hazardsAlreadyPlayed,
    }),
  };
}

/**
 * Build a single-company site phase at `site` with `character` (plus `hand`,
 * which must include Burglary td-103) at the automatic-attacks step, then
 * declare a burglary attempt with that character. Returns the state with the
 * `burglary-attempt` roll queued, for tests of cards that modify the roll
 * (Fast Asleep td-115).
 */
export function declareBurglaryAttempt(opts: {
  site: CardDefinitionId;
  character: CardDefinitionId;
  hand: CardDefinitionId[];
}): { state: GameState; characterId: CardInstanceId } {
  const base = buildSitePhaseTwoPlayer({ site: opts.site, heroChars: [opts.character], heroHand: opts.hand });
  const stepped = setupAutoAttackStep({ ...base, phaseState: makeSitePhase() });
  const characterId = findCharInstanceId(stepped, RESOURCE_PLAYER, opts.character);
  const burglary = findHandCardId(stepped, RESOURCE_PLAYER, 'td-103' as CardDefinitionId);
  const state = dispatch(stepped, {
    type: 'declare-burglary', player: PLAYER_1, cardInstanceId: burglary, characterInstanceId: characterId,
  });
  return { state, characterId };
}

/**
 * The viable `burglary-attempt` roll action currently offered to `playerId`
 * (throws if none), for reading its `need` or dispatching it.
 */
export function burglaryRollAction(state: GameState, playerId: PlayerId): GameAction & { need: number } {
  const roll = computeLegalActions(state, playerId).find(ea => ea.viable && ea.action.type === 'burglary-attempt');
  if (!roll) throw new Error('no burglary-attempt roll action offered');
  return roll.action as GameAction & { need: number };
}

/**
 * Viable `play-short-event` actions for any hand copy of `defId` held by
 * `playerIdx` (empty when no copy is in hand).
 */
export function shortEventPlaysOf(state: GameState, playerIdx: number, defId: CardDefinitionId) {
  const cardIds = new Set(state.players[playerIdx].hand.filter(c => c.definitionId === defId).map(c => c.instanceId));
  return viableActions(state, state.players[playerIdx].id, 'play-short-event').filter(
    ea => cardIds.has((ea.action as { cardInstanceId: CardInstanceId }).cardInstanceId),
  );
}

/**
 * Move a site-phase state to the `enter-or-skip` decision window: the active
 * company is selected but has not yet entered its site, so none of the site's
 * automatic-attacks has been faced. Used by cards played "before the
 * automatic-attack" (Quiet Lands tw-309, Come By Night Upon Them le-176).
 */
export function atSiteEnterOrSkip(state: GameState): GameState {
  const base = state.phaseState as SitePhaseState;
  return { ...state, phaseState: { ...base, step: 'enter-or-skip', siteEntered: false } };
}

/**
 * Every keying the hazard player can currently use to play the hazard
 * creature `defId` from hand, as sorted `method:value` strings (e.g.
 * `region-type:wilderness`, `site-type:shadow-hold`).
 */
export function hazardCreatureKeyings(state: GameState, defId: CardDefinitionId): string[] {
  const inst = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === defId)!.instanceId;
  return computeLegalActions(state, PLAYER_2)
    .filter(ea => ea.viable && ea.action.type === 'play-hazard' && ea.action.cardInstanceId === inst)
    .map(ea => (ea.action as { keyedBy?: CreatureKeyingMatch }).keyedBy)
    .filter((k): k is CreatureKeyingMatch => !!k)
    .map(k => `${k.method}:${String(k.value)}`)
    .sort();
}

/**
 * Organization-phase state in which P1's single-character (Aragorn) company at
 * Rivendell has declared movement to `destination`; P2 (Legolas at Lórien)
 * holds `hazards`. Pair with {@link mhWindowOnPath} to inspect hazard keying.
 */
export function buildMovingToSiteState(opts: {
  destination: CardDefinitionId;
  hand: CardDefinitionId[];
  hazards?: CardDefinitionId[];
}): GameState {
  return buildTestState({
    phase: Phase.Organization,
    activePlayer: PLAYER_1,
    players: [
      { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: opts.destination }], hand: opts.hand, siteDeck: [] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: opts.hazards ?? [], siteDeck: [MINAS_TIRITH] },
    ],
  });
}

/**
 * Put `state` into the active company's M/H `play-hazards` window over a
 * one-region site path (`regionName`, printed `regionType`) to a destination
 * of the given printed type and name.
 */
export function mhWindowOnPath(
  state: GameState,
  regionName: string,
  regionType: RegionType,
  destinationSiteType: SiteType,
  destinationSiteName: string,
): GameState {
  return {
    ...state,
    phaseState: makeMHState({
      resolvedSitePath: [regionType],
      resolvedSitePathNames: [regionName],
      destinationSiteType,
      destinationSiteName,
    }),
  };
}

/** Every viable `play-short-event` action for `playerId`, typed. */
export function viableShortEventPlays(
  state: GameState,
  playerId: PlayerId,
): import('../index.js').PlayShortEventAction[] {
  return viableActions(state, playerId, 'play-short-event')
    .map(ea => ea.action as import('../index.js').PlayShortEventAction);
}

/**
 * Organization-phase state for a non-hero resource player (PLAYER_1) with the
 * given companies and hand, against an empty Wizard opponent at Lórien.
 * `stageCards` are put into PLAYER_1's cards-in-play before the final
 * recompute so a Fallen-wizard's running stage-point total reflects them.
 */
export function buildAlignedOrgState(opts: {
  alignment: Alignment;
  companies: readonly { site: CardDefinitionId; characters: CardDefinitionId[] }[];
  hand: CardDefinitionId[];
  siteDeck: CardDefinitionId[];
  stageCards?: readonly CardDefinitionId[];
}): GameState {
  let state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: opts.alignment,
        companies: [...opts.companies],
        hand: opts.hand,
        playDeck: [...opts.siteDeck],
        siteDeck: opts.siteDeck,
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });
  for (const card of opts.stageCards ?? []) state = addCardInPlay(state, RESOURCE_PLAYER, card);
  return recomputeDerived(state);
}

/**
 * Withdraw-support strike scenario: an Orc-lieutenant attack on Aragorn
 * (bearing the ally Gwaihir), Bilbo and Legolas at Moria, its single strike
 * assigned to Bilbo and now in resolve-strike — so Aragorn, Legolas and
 * Gwaihir are all available to tap in support.
 */
export function buildSupportStrikeScenario(): {
  state: GameState;
  aragorn: CardInstanceId;
  bilbo: CardInstanceId;
  legolas: CardInstanceId;
  gwaihir: CardInstanceId;
} {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, BILBO, LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [ORC_LIEUTENANT], siteDeck: [RIVENDELL] },
    ],
  });
  const withAlly = attachAllyToChar(base, RESOURCE_PLAYER, ARAGORN, GWAIHIR);
  const gameState: GameState = {
    ...withAlly,
    phaseState: makeMHState({
      resolvedSitePath: [],
      resolvedSitePathNames: [],
      destinationSiteType: SiteType.RuinsAndLairs,
      destinationSiteName: 'Moria',
    }),
  };
  const afterChain = resolveChain(dispatch(gameState, {
    type: 'play-hazard',
    player: PLAYER_2,
    cardInstanceId: handCardId(gameState, HAZARD_PLAYER),
    targetCompanyId: companyIdAt(gameState, RESOURCE_PLAYER),
    keyedBy: { method: 'site-type', value: 'ruins-and-lairs' },
  }));
  const aragorn = charIdAt(afterChain, RESOURCE_PLAYER);
  const bilbo = charIdAt(afterChain, RESOURCE_PLAYER, 0, 1);
  const legolas = charIdAt(afterChain, RESOURCE_PLAYER, 0, 2);
  const gwaihir = afterChain.players[RESOURCE_PLAYER].characters[aragorn].allies[0].instanceId;
  const state = dispatch(afterChain, { type: 'assign-strike', player: PLAYER_1, characterId: bilbo, tapped: false });
  expect(state.combat?.phase).toBe('resolve-strike');
  return { state, aragorn, bilbo, legolas, gwaihir };
}

/**
 * Withdraw-support Free Council scenario: Bilbo and Aragorn share a company,
 * a corruption check has been declared for Bilbo (`pendingCheck`), so
 * Aragorn may tap to support it.
 */
export function buildSupportFreeCouncilScenario(): { state: GameState; bilbo: CardInstanceId; aragorn: CardInstanceId } {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.FreeCouncil,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [BILBO, ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });
  const [bilbo, aragorn] = base.players[RESOURCE_PLAYER].companies[0].characters;
  const fcState: FreeCouncilPhaseState = {
    phase: Phase.FreeCouncil,
    tiebreaker: false,
    step: 'corruption-checks',
    currentPlayer: PLAYER_1,
    checkedCharacters: [],
    firstPlayerDone: false,
    pendingCheck: {
      characterId: bilbo,
      corruptionPoints: 0,
      corruptionModifier: 4,
      possessions: [],
      need: -3,
      explanation: 'test',
      supportCount: 0,
    },
  };
  return { state: { ...base, phaseState: fcState }, bilbo, aragorn };
}

/**
 * Withdraw-support pending-check scenario: an organization-phase corruption
 * check queued for Bilbo with `allowSupport` (as Ren the Unclean tw-83
 * queues it), so his company-mate Aragorn may tap for +1.
 */
export function buildSupportPendingCheckScenario(): { state: GameState; bilbo: CardInstanceId; aragorn: CardInstanceId } {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [BILBO, ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });
  const [bilbo, aragorn] = base.players[RESOURCE_PLAYER].companies[0].characters;
  const state = enqueueEngineCorruptionCheck(base, {
    source: 'support-test-source' as CardInstanceId,
    actor: PLAYER_1,
    scope: { kind: 'phase', phase: Phase.Organization },
    characterId: bilbo,
    reason: 'test',
    allowSupport: true,
  });
  return { state, bilbo, aragorn };
}

/**
 * Withdraw-support item-boost scenario: Aragorn bears `itemDefId` (a
 * `corruption-check-boost` item such as Phial of Galadriel dm-176) and has an
 * organization-phase corruption check queued, so the item may tap to boost it.
 */
export function buildItemBoostCheckScenario(itemDefId: CardDefinitionId): { state: GameState; aragorn: CardInstanceId; item: CardInstanceId } {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
    ],
  });
  const withItem = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, itemDefId);
  const aragorn = findCharInstanceId(withItem, RESOURCE_PLAYER, ARAGORN);
  const item = withItem.players[RESOURCE_PLAYER].characters[aragorn].items[0].instanceId;
  const state = enqueueCorruptionCheck(withItem, PLAYER_1, aragorn);
  return { state, aragorn, item };
}

/**
 * Haven storage scenario: player 1's single company stands at Rivendell with
 * `p1Characters` (items attached via `CharacterEntry.items`), holding `hand`
 * and `discardPile`; player 2's company stands at Lórien with `p2Characters`.
 * `phase` defaults to Organization; pass `Phase.EndOfTurn` to exercise the
 * end-of-turn store path. Derived stats/MP are recomputed. Used by Mithril
 * (dm-173), whose on-store triggers reach the storing company, its hand and
 * discard pile, and every Dwarf in play on both sides.
 */
export function buildHavenStoreScenario(opts: {
  p1Characters: CharacterEntry[];
  p2Characters: CharacterEntry[];
  hand?: CardDefinitionId[];
  discardPile?: CardDefinitionId[];
  phase?: Phase.Organization | Phase.EndOfTurn;
}): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: opts.phase ?? Phase.Organization,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        companies: [{ site: RIVENDELL, characters: opts.p1Characters }],
        hand: opts.hand ?? [],
        discardPile: opts.discardPile ?? [],
        siteDeck: [MORIA],
        playDeck: makePlayDeck(),
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: opts.p2Characters }], hand: [], siteDeck: [MORIA] },
    ],
  });
}

/**
 * Play the item `itemDefId` from PLAYER_1's hand on `bearerDefId` during the
 * site phase, then resolve the item's queued `item-play-roll` dice-check with
 * a forced 2d6 total of `rollTotal`. Returns the state right after the play
 * (`played`, roll still pending) and after the roll (`after`), plus the
 * bearer's and item's instance IDs. Asserts that exactly one play action
 * targets the bearer and exactly one roll is offered. Used by The Ithil-stone
 * (as-69), whose play is decided by "roll + scouts in company > 9".
 */
export function playItemAndResolveRoll(
  state: GameState,
  itemDefId: CardDefinitionId,
  bearerDefId: CardDefinitionId,
  rollTotal: number,
): { played: GameState; after: GameState; bearerId: CardInstanceId; itemId: CardInstanceId } {
  const bearerId = findCharInstanceId(state, RESOURCE_PLAYER, bearerDefId);
  const itemId = findHandCardId(state, RESOURCE_PLAYER, itemDefId);
  const plays = viableActionsForHandCard(state, PLAYER_1, 'play-hero-resource', RESOURCE_PLAYER, itemDefId).filter(
    ea => (ea.action as { attachToCharacterId?: CardInstanceId }).attachToCharacterId === bearerId,
  );
  expect(plays).toHaveLength(1);
  const played = dispatch(state, plays[0].action);
  const rolls = viableActions(played, PLAYER_1, 'resolve-dice-check');
  expect(rolls).toHaveLength(1);
  const after = dispatch({ ...played, cheatRollTotal: rollTotal }, rolls[0].action);
  return { played, after, bearerId, itemId };
}

/**
 * A copy of `state` whose resource player's first company is facing a fully
 * resolved attack with one strike assignment per entry of `results`, sourced
 * from an agent (or, with `sourceType: 'creature'`, a hazard creature). Pass
 * `[]` for an attack canceled before any strike was assigned. Feed it as the
 * `prev` state of `enqueuePostAttackPlayOffers(prev, { ...prev, combat: null })`
 * to open the after-attack window. Used by Knowledge of the Enemy (dm-147):
 * "… if his company faced an agent attack and all of its strikes failed."
 */
export function withResolvedAttackStrikes(
  state: GameState,
  results: readonly NonNullable<CombatState['strikeAssignments'][number]['result']>[],
  sourceType: 'agent' | 'creature' = 'agent',
): GameState {
  const base = makeCancelWindowCombat(state, { strikesTotal: Math.max(results.length, 1) });
  const company = state.players[RESOURCE_PLAYER].companies[0];
  const attackSource: AttackSource = sourceType === 'agent'
    ? { type: 'agent', instanceId: 'test-agent' as CardInstanceId }
    : base.combat!.attackSource;
  return {
    ...base,
    phaseState: state.phaseState,
    combat: {
      ...base.combat!,
      attackSource,
      creatureRace: sourceType === 'agent' ? undefined : base.combat!.creatureRace,
      strikeAssignments: results.map((result, i) => ({
        characterId: company.characters[i % company.characters.length],
        excessStrikes: 0,
        resolved: true,
        result,
      })),
      phase: 'body-check',
      assignmentPhase: 'done',
    },
  };
}

/**
 * Append a freshly minted instance of `defId` to player `playerIdx`'s discard
 * pile, as if it had just been discarded. Returns the new state and the
 * minted instance id. Used as the `next` state of a prev/next discard diff
 * (Knowledge of the Enemy dm-147's `remove-discarded-hazard` trigger).
 */
export function withDiscardedCard(
  state: GameState,
  playerIdx: 0 | 1,
  defId: CardDefinitionId,
): { state: GameState; instanceId: CardInstanceId } {
  const instanceId = mint();
  const updated = { ...state.players[playerIdx], discardPile: [...state.players[playerIdx].discardPile, { instanceId, definitionId: defId }] };
  const players = playerIdx === 0 ? [updated, state.players[1]] : [state.players[0], updated];
  return { state: { ...state, players: players as unknown as typeof state.players }, instanceId };
}

/**
 * Build a site-phase state in which PLAYER_1's (active) company has just
 * declared a company-vs-company attack on PLAYER_2's company. Both companies
 * stand at the given sites (two versions of the same named location), the site
 * phase is driven from `play-resources` through `pass` to the
 * `declare-company-attack` step, and the first offered declaration is taken —
 * so the returned state has an active CvCC combat before any strike is
 * assigned. Used by CvCC card tests (Sack Over the Head as-99).
 */
export function buildDeclaredCvccState(opts: {
  readonly p1Alignment: Alignment;
  readonly p2Alignment: Alignment;
  readonly p1Site: CardDefinitionId;
  readonly p2Site: CardDefinitionId;
  readonly p1Characters: CharacterEntry[];
  readonly p2Characters: CharacterEntry[];
  readonly p1Hand?: CardDefinitionId[];
}): GameState {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    phase: Phase.Site,
    players: [
      { id: PLAYER_1, alignment: opts.p1Alignment, companies: [{ site: opts.p1Site, characters: opts.p1Characters }], hand: opts.p1Hand ?? [], siteDeck: [] },
      { id: PLAYER_2, alignment: opts.p2Alignment, companies: [{ site: opts.p2Site, characters: opts.p2Characters }], hand: [], siteDeck: [] },
    ],
  });
  let s: GameState = { ...base, phaseState: makeSitePhase() };
  s = dispatch(s, { type: 'pass', player: PLAYER_1 });
  const declare = viableActions(s, PLAYER_1, 'declare-company-attack')[0];
  expect(declare, 'a company-vs-company attack should be declarable').toBeDefined();
  return dispatch(s, declare.action);
}

// ── The Riddle Game (td-156) ──────────────────────────────────────────────

/** The Riddle Game (td-156) card definition id. */
const RIDDLE_GAME_ID = 'td-156' as CardDefinitionId;

/**
 * Site-phase state for The Riddle Game (td-156) tests: player 1 (active,
 * play-resources step) has one company at `p1Site` (default Lórien); player
 * 2 has a company at `p2Site` (default Lórien) and optionally a second one
 * at `p2OtherSite`. Pass `phase` to build a non-site-phase state instead.
 */
export function buildRiddleGameState(opts: {
  p1Chars: CardDefinitionId[];
  p2Chars: CardDefinitionId[];
  p1Site?: CardDefinitionId;
  p2Site?: CardDefinitionId;
  p2OtherSite?: { site: CardDefinitionId; chars: CardDefinitionId[] };
  p1Hand?: CardDefinitionId[];
  p2Hand?: CardDefinitionId[];
  phase?: Phase;
}): GameState {
  const p2Companies = [{ site: opts.p2Site ?? LORIEN, characters: opts.p2Chars }];
  if (opts.p2OtherSite) p2Companies.push({ site: opts.p2OtherSite.site, characters: opts.p2OtherSite.chars });
  const phase = opts.phase ?? Phase.Site;
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase,
    players: [
      { id: PLAYER_1, companies: [{ site: opts.p1Site ?? LORIEN, characters: opts.p1Chars }], hand: opts.p1Hand ?? [RIDDLE_GAME_ID], siteDeck: [MINAS_TIRITH], playDeck: makePlayDeck() },
      { id: PLAYER_2, companies: p2Companies, hand: opts.p2Hand ?? [], siteDeck: [MINAS_TIRITH], playDeck: makePlayDeck() },
    ],
  });
  return phase === Phase.Site ? { ...state, phaseState: makeSitePhase({ activeCompanyIndex: 0 }) } : state;
}

/** The viable actions of `type` for `player`, unwrapped. */
export function viableActionsOfType(state: GameState, player: PlayerId, type: string): GameAction[] {
  return viableActions(state, player, type).map(ea => ea.action);
}

/** Player 1's viable `play-short-event` actions for The Riddle Game in hand. */
export function riddleGamePlays(state: GameState): GameAction[] {
  const card = findHandCardId(state, RESOURCE_PLAYER, RIDDLE_GAME_ID);
  return viableActionsOfType(state, PLAYER_1, 'play-short-event')
    .filter(a => (a as { cardInstanceId: CardInstanceId }).cardInstanceId === card);
}

/** Play The Riddle Game from player 1's hand on `riddlerId` and let the chain resolve. */
export function playRiddleGame(state: GameState, riddlerId: CardInstanceId): GameState {
  const card = findHandCardId(state, RESOURCE_PLAYER, RIDDLE_GAME_ID);
  return resolveChain(dispatch(state, { type: 'play-short-event', player: PLAYER_1, cardInstanceId: card, targetCharacterId: riddlerId }));
}

/** The queued `riddle-game` resolution's kind plus its current actor, if any. */
export function riddleGamePending(state: GameState) {
  const r = state.pendingResolutions.find(p => p.kind.type === 'riddle-game');
  return r && r.kind.type === 'riddle-game' ? { ...r.kind, actor: r.actor } : undefined;
}

/** Make the current riddle-game roll for `player` with a forced 2d6 total. */
export function riddleGameRoll(state: GameState, player: PlayerId, total: number): GameState {
  const [action] = viableActionsOfType(state, player, 'riddle-game-roll');
  expect(action).toBeDefined();
  const result = reduce({ ...state, cheatRollTotal: total }, action);
  expect(result.error).toBeUndefined();
  return result.state;
}

/** Name `cardName` (a `riddling-guess` action) for `player`. */
export function riddleGameName(state: GameState, player: PlayerId, cardName: string): GameState {
  const action = viableActionsOfType(state, player, 'riddling-guess')
    .find(a => (a as { guessedCardName: string }).guessedCardName === cardName);
  expect(action).toBeDefined();
  return dispatch(state, action!);
}

/**
 * Play The Riddle Game on player 1's first character; player 2 picks his
 * first offered riddler. Returns the state awaiting player 1's roll.
 */
export function startRiddleGameToRolls(state: GameState): GameState {
  const afterPlay = playRiddleGame(state, charIdAt(state, RESOURCE_PLAYER));
  const [choose] = viableActionsOfType(afterPlay, PLAYER_2, 'riddle-game-choose');
  return dispatch(afterPlay, choose);
}

// ─── Ride Against the Enemy (as-36) scaffolding ─────────────────────────────

/**
 * M/H play-hazards state for a `reveal-character-attack` short-event (Ride
 * Against the Enemy as-36): PLAYER_1 (active) moves one character along
 * `path` (default: one Wilderness) — a hero company (Aragorn, Rivendell →
 * Moria) or, with `moverMinion`, a Ringwraith company (The Mouth, Minas
 * Morgul → Dol Guldur). `moving: false` leaves the company at its site.
 * PLAYER_2 (hazard) holds `hand`; PLAYER_1 holds `moverHand`.
 */
export function buildRevealCharacterAttackState(opts: {
  hand: CardDefinitionId[];
  path?: RegionType[];
  moving?: boolean;
  moverMinion?: boolean;
  moverHand?: CardDefinitionId[];
}): GameState {
  const minion = opts.moverMinion === true;
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        ...(minion ? { alignment: Alignment.Ringwraith } : {}),
        companies: [{
          site: minion ? ('le-390' as CardDefinitionId) : RIVENDELL,
          characters: [minion ? ('le-24' as CardDefinitionId) : ARAGORN],
          ...(opts.moving === false ? {} : { destinationSite: minion ? ('le-367' as CardDefinitionId) : MORIA }),
        }],
        hand: opts.moverHand ?? [],
        siteDeck: minion ? ['le-352' as CardDefinitionId] : [],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: opts.hand, siteDeck: [MINAS_TIRITH] },
    ],
  });
  return { ...base, phaseState: makeMHState({ resolvedSitePath: opts.path ?? [RegionType.Wilderness] }) };
}

/** The viable `play-hazard` actions for the hazard player's `eventDefId` hand card. */
export function hazardPlaysOfCard(state: GameState, eventDefId: CardDefinitionId): PlayHazardAction[] {
  const cardId = findHandCardId(state, HAZARD_PLAYER, eventDefId);
  return viableActions(state, PLAYER_2, 'play-hazard')
    .map(a => a.action as PlayHazardAction)
    .filter(a => a.cardInstanceId === cardId);
}

/**
 * Play the hazard player's `eventDefId` (a `reveal-character-attack`
 * short-event) revealing the hand character `charDefId`. Fails the test when
 * no such play is offered.
 */
export function playRevealingCharacter(state: GameState, eventDefId: CardDefinitionId, charDefId: CardDefinitionId): GameState {
  const charId = findHandCardId(state, HAZARD_PLAYER, charDefId);
  const play = hazardPlaysOfCard(state, eventDefId).find(a => a.revealedCharacterInstanceId === charId);
  expect(play).toBeDefined();
  return dispatch(state, play!);
}

/**
 * Slip Treacherously (as-38) fixture, M/H phase: P1 (resource player) has two
 * minion companies at Under-gates — Orc Captain bearing Ancient Black Axe and
 * Luitprand bearing Glamdring — and P2 (hazard player) holds the event and has
 * an Orc Captain bearing a Dagger.
 */
export function slipTreacherouslyState(): GameState {
  const orcCaptain = 'le-31' as CardDefinitionId;
  const luitprand = 'le-23' as CardDefinitionId;
  const underGates = 'as-165' as CardDefinitionId;
  const dolGuldur = 'le-367' as CardDefinitionId;
  let s = buildTestState({
    phase: Phase.Organization,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [
          { site: underGates, characters: [orcCaptain] },
          { site: underGates, characters: [luitprand] },
        ],
        hand: [],
        siteDeck: [],
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Ringwraith,
        companies: [{ site: dolGuldur, characters: [orcCaptain] }],
        hand: ['as-38' as CardDefinitionId],
        siteDeck: [],
      },
    ],
  });
  s = attachItemToChar(s, RESOURCE_PLAYER, orcCaptain, 'as-122' as CardDefinitionId);
  s = attachItemToChar(s, RESOURCE_PLAYER, luitprand, 'tw-244' as CardDefinitionId);
  s = attachItemToChar(s, HAZARD_PLAYER, orcCaptain, 'tw-206' as CardDefinitionId);
  return { ...s, phaseState: makeMHState() };
}

/** Viable `play-hazard` actions for Slip Treacherously (as-38) held by the hazard player. */
export function slipActions(state: GameState): PlayHazardAction[] {
  const id = findHandCardId(state, HAZARD_PLAYER, 'as-38' as CardDefinitionId);
  return computeLegalActions(state, PLAYER_2)
    .filter(a => a.viable && a.action.type === 'play-hazard' && a.action.cardInstanceId === id)
    .map(a => a.action as PlayHazardAction);
}

/** Play Slip Treacherously (as-38) against the first offered company and resolve the chain. */
export function playSlip(state: GameState): GameState {
  return resolveChain(dispatch(state, slipActions(state)[0]));
}

/** Status of the item `itemDefId` borne by character `charDefId` of `playerIdx`. */
export function itemStatusOf(state: GameState, playerIdx: number, charDefId: CardDefinitionId, itemDefId: CardDefinitionId) {
  return getCharacter(state, playerIdx, charDefId).items.find(i => i.definitionId === itemDefId)!.status;
}

/**
 * Organization-phase state for the duplication-limit transfer tests: PLAYER_1
 * has one Rivendell company with Bilbo (untapped `itemDefId`), Aragorn (tapped
 * `itemDefId`) and Legolas (no item). Returns the state plus character and item
 * instance ids.
 */
export function buildDuplicateItemTransferState(itemDefId: CardDefinitionId) {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      {
        id: PLAYER_1,
        companies: [{
          site: RIVENDELL,
          characters: [
            { defId: BILBO, items: [itemDefId] },
            { defId: ARAGORN, items: [itemDefId] },
            LEGOLAS,
          ],
        }],
        hand: [],
        siteDeck: [MORIA],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GANDALF] }], hand: [], siteDeck: [MORIA] },
    ],
    recompute: true,
  });
  const state = setItemStatus(base, RESOURCE_PLAYER, ARAGORN, itemDefId, CardStatus.Tapped);
  const bilbo = findCharInstanceId(state, RESOURCE_PLAYER, BILBO);
  const aragorn = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
  const legolas = findCharInstanceId(state, RESOURCE_PLAYER, LEGOLAS);
  const chars = state.players[RESOURCE_PLAYER].characters;
  return { state, bilbo, aragorn, legolas, bilboItem: chars[bilbo].items[0].instanceId, aragornItem: chars[aragorn].items[0].instanceId };
}

/** The `transfer-item` actions among a player's viable legal actions. */
export function viableTransfers(state: GameState, playerId: PlayerId): TransferItemAction[] {
  return viableFor(state, playerId)
    .filter(a => a.action.type === 'transfer-item')
    .map(a => a.action as TransferItemAction);
}

/**
 * Organization-phase state for the Palantír of Annúminas (tw-297) fetch:
 * PLAYER_1's company at Moria holds Saruman (bearer, Palantír use enabled),
 * untapped Aragorn II and a tapped Bilbo; Ringlore (tw-318) is in the discard
 * pile. Used to check that the post-fetch corruption check allows company-mate
 * support (CoE 7.1.1).
 */
export function buildPalantirFetchState(): GameState {
  const SARUMAN_DEF = 'tw-181' as CardDefinitionId;
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.Organization,
    players: [
      {
        id: PLAYER_1,
        companies: [{
          site: MORIA,
          characters: [
            { defId: SARUMAN_DEF, items: ['tw-297' as CardDefinitionId] },
            ARAGORN,
            { defId: BILBO, status: CardStatus.Tapped },
          ],
        }],
        hand: [],
        siteDeck: [RIVENDELL],
        playDeck: makePlayDeck(),
        discardPile: ['tw-318' as CardDefinitionId],
      },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [] }], hand: [], siteDeck: [MORIA] },
    ],
  });
  return enablePalantirUse(state, SARUMAN_DEF);
}
