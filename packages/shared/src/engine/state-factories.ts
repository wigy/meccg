/**
 * @module state-factories
 *
 * Canonical construction of recurring state shapes: a freshly entered
 * character, the initial game-state skeleton, and the start-of-phase states
 * for Untap, Site and End-of-Turn (the Movement/Hazard equivalents live in
 * `mh-phase-state.ts`).
 *
 * Each of these was previously spelled out literally at every call site, so
 * adding a field meant finding and touching every copy. This is a neutral
 * leaf module depending only on types, so any reducer can import it without
 * risking an import cycle.
 */

import type { CardDefinitionId, CardInstanceId } from '../types/common.js';
import { CardStatus } from '../types/common.js';
import type { CharacterInPlay, ItemInPlay } from '../types/state-cards.js';
import { ZERO_EFFECTIVE_STATS } from '../types/state-cards.js';
import type { EndOfTurnPhaseState, SitePhaseState, UntapPhaseState } from '../types/state-phases.js';
import { Phase } from '../types/state-phases.js';
import type { GameState } from '../types/state.js';

/**
 * A character entering play untapped with no attachments or followers.
 * Effective stats start at zero and are filled in by `recomputeDerived`.
 *
 * @param card - The card becoming the character (its instance and definition IDs are kept).
 * @param controlledBy - `'general'` or the controlling character's instance ID.
 * @param items - Items entering play with the character (e.g. a recruitment event).
 */
export function freshCharacterInPlay(
  card: { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId },
  controlledBy: 'general' | CardInstanceId = 'general',
  items: readonly ItemInPlay[] = [],
): CharacterInPlay {
  return {
    instanceId: card.instanceId,
    definitionId: card.definitionId,
    status: CardStatus.Untapped,
    items,
    allies: [],
    hazards: [],
    followers: [],
    controlledBy,
    effectiveStats: ZERO_EFFECTIVE_STATS,
  };
}

/** The fields of a new game that differ between the draft and quick-start paths. */
export type InitialGameStateInputs = Pick<
  GameState,
  'gameId' | 'players' | 'activePlayer' | 'phaseState' | 'cardPool' | 'turnNumber' | 'startingPlayer' | 'rng'
>;

/**
 * The complete state of a newly created game: the given inputs plus every
 * other field at its empty starting value (no combat, chain, pending
 * effects, constraints, reveals, …).
 */
export function initialGameStateFields(inputs: InitialGameStateInputs): GameState {
  return {
    gameId: inputs.gameId,
    players: inputs.players,
    activePlayer: inputs.activePlayer,
    phaseState: inputs.phaseState,
    combat: null,
    chain: null,
    cardPool: inputs.cardPool,
    turnNumber: inputs.turnNumber,
    startingPlayer: inputs.startingPlayer,
    pendingEffects: [],
    pendingResolutions: [],
    activeConstraints: [],
    hazardHosts: [],
    singletonTapLocks: [],
    dragonAtHomeVictorySiteIds: [],
    rng: inputs.rng,
    stateSeq: 0,
    reverseActions: [],
    lastTurnFor: null,
    earlyCouncilProposal: null,
    cheatRollTotal: null,
    cheated: false,
    revealedInstances: {},
    handRevealedInstances: {},
  };
}

/** The Untap phase as it stands at the start of a turn: nothing untapped, accessed or passed yet. */
export function freshUntapPhaseState(): UntapPhaseState {
  return {
    phase: Phase.Untap,
    untapped: false,
    hazardSideboardDestination: null,
    hazardSideboardFetched: 0,
    hazardSideboardAccessed: false,
    resourcePlayerPassed: false,
    hazardPlayerPassed: false,
  };
}

/** The End-of-Turn phase at its first (discard) step, with neither player done. */
export function freshEndOfTurnPhaseState(): EndOfTurnPhaseState {
  return { phase: Phase.EndOfTurn, step: 'discard', discardDone: [false, false], resetHandDone: [false, false] };
}

/**
 * Company-scoped {@link SitePhaseState} fields with a concrete starting value.
 * Shared by the fresh Site phase and the per-company reset.
 */
const SITE_COMPANY_START_VALUES = {
  automaticAttacksResolved: 0,
  siteEntered: false,
  resourcePlayed: false,
  minorItemAvailable: false,
  hoardBountyAvailable: false,
  thoroughSearchAvailable: false,
  declaredAgentAttack: null,
  awaitingOnGuardReveal: false,
  pendingResourceAction: null,
} as const satisfies Partial<SitePhaseState>;

/**
 * Every company-scoped {@link SitePhaseState} field at its start-of-company
 * value — what the *active company* did during its own site phase. A single
 * SitePhaseState spans every company of the active player, so these must be
 * cleared whenever the phase moves on to another company — otherwise one
 * company's play leaks into the next (e.g. a unique faction played at Minas
 * Tirith by one company opening To Fealty Sworn, ba-33, for a Hobbit in a
 * different company; a prior company's Burglary, td-103, or Farmer Maggot,
 * as-48, skipping the next company's automatic attacks; or a Doubled
 * Vigilance, dm-51, `site-entry-roll-attack` gate that fires once per
 * company).
 *
 * Phase-scoped fields (`step`, `activeCompanyIndex`, `handledCompanyIds`,
 * `opponentInteractionThisTurn`, `pendingOpponentInfluence`,
 * `firstMinorItemNoTapAvailable`) are left to the caller.
 */
export const SITE_COMPANY_SLOT_RESET = {
  ...SITE_COMPANY_START_VALUES,
  firstItemNoTapAvailable: undefined,
  hoardKeywordGranted: undefined,
  technologyItemPlayed: undefined,
  warForgesItemPlayed: undefined,
  uniqueFactionPlayedAtSite: undefined,
  prisonersRescuedThisSitePhase: undefined,
  allyOrFactionPlayedAtSite: undefined,
  factionPlayedAtSite: undefined,
  stolenItemUnlocked: undefined,
  stolenItemPlayed: undefined,
  siteLockMinionAttackDone: undefined,
  eddyTaxTapped: undefined,
  skippedSiteEntry: undefined,
  autoAttacksSkipped: undefined,
  soloAutoAttackCharacterId: undefined,
  burglaryItemUnlock: undefined,
  tappedSiteItemUnlock: undefined,
  siteEntryReturnStep: undefined,
  siteEntryGatesFaced: undefined,
} as const satisfies Partial<SitePhaseState>;

/** A freshly entered Site phase, at `select-company` with no company handled yet. */
export function freshSitePhaseState(): SitePhaseState {
  return {
    phase: Phase.Site,
    step: 'select-company',
    activeCompanyIndex: 0,
    handledCompanyIds: [],
    ...SITE_COMPANY_START_VALUES,
    opponentInteractionThisTurn: null,
    pendingOpponentInfluence: null,
  };
}

/**
 * Return the Site phase to `select-company` for the next company: every
 * company-scoped field is cleared ({@link SITE_COMPANY_SLOT_RESET}), as is
 * any opponent-interaction bookkeeping, while the phase-scoped fields carry
 * over.
 *
 * @param handledCompanyIds - The updated handled list; defaults to the current one.
 */
export function siteSelectNextCompany(
  siteState: SitePhaseState,
  handledCompanyIds: SitePhaseState['handledCompanyIds'] = siteState.handledCompanyIds,
): SitePhaseState {
  return {
    ...siteState,
    ...SITE_COMPANY_SLOT_RESET,
    step: 'select-company',
    handledCompanyIds,
    opponentInteractionThisTurn: null,
    pendingOpponentInfluence: null,
  };
}
