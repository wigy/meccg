/**
 * @module reducer-utils
 *
 * Shared utility functions used by multiple reducer phase handlers.
 * Includes state cloning, dice rolling, deck exhaustion, company management,
 * and card effect resolution helpers.
 */

import type { GameState, PlayerState, PlayerId, CardInstanceId, CardInstance, CardInPlay, CardDefinitionId, CompanyId, GameAction, Company, CombatState, ChainEntry, CharacterInPlay, ItemInPlay, AllyInPlay, CardDefinition, FactionCard, SiteCard, TwoDiceSix, DieRoll, GameEffect, DiceRollEffect, PlayableAtEntry, StrikeAssignment, OnGuardCard } from '../index.js';
import type { AttackSource } from '../types/state-combat.js';
import type { CardEffect, CreatureAltEventEffect, OnEventEffect, Condition, FetchToDeckEffect, EventMaintenanceEffect, DuplicationLimitEffect, PlayConditionEffect, PlayTargetEffect, OpponentInfluenceOverrideEffect, FactionSiegeEffect, FwSiteAlignmentRestrictionEffect, TapTakeItemEffect, SetCompanySpecialMovementAction, ForceCheckAllInPlayFields } from '../types/effects.js';
import { buildMovementMap, regionDistanceInclusive } from '../movement-map.js';
import type { ResolutionScope, ResolutionId, ActiveConstraint, SiteFlag } from '../types/pending.js';
import { GENERAL_INFLUENCE } from '../constants.js';
import { formatSignedNumber } from '../format-helpers.js';
import { hasPlayFlag } from '../effects/play-flags.js';
import { shuffle, nextInt } from '../rng.js';
import { getPlayerIndex, isMinionOrBalrog } from '../state-utils.js';
import { isSiteCard, isAvatarCharacter, isCharacterCard, isAllyCard, isFactionCard, isHalfOrc, isResourceEventCard, isItemCard } from '../types/cards.js';
import { hasCharacterPlayTargetEffect, matchesCharacterPlayTarget } from '../stage-resource-characters.js';
import { Alignment, CardStatus, Race, RegionType, Skill, SiteType, WIZARD_SPECIFIC_KEYWORD_NAMES } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import type { HazardEncounterKeying } from '../types/state-phases.js';
import { resolveInstanceId, ownerOf } from '../types/state.js';
import { logHeading, logDetail } from './legal-actions/log.js';
import { buildInPlayNames, buildControllerInPlayNames, buildControllerFactionRaces, buildFactionPlayableAt, buildFactionPlayableRegions } from './recompute-derived.js';
import { matchesCondition, matchesContext } from '../effects/index.js';
import { resolveDef, resolveEnemyBody, normalizeCreatureRace, resolveCheckModifier, getEffectiveSkills, buildInfluenceTargetContext, resolveAttackerChosenStrikeReduction } from './effects/index.js';
import type { ResolverContext } from './effects/index.js';
import { addConstraint, characterPossessions, enqueueCorruptionCheck, enqueueResolution } from './pending.js';
import { revealInstances, forgetDeckReveals } from './visibility.js';
import { placeCardSetAside } from './set-aside.js';
import { freeOrDiscardFollowers } from './follower-dispersal.js';
import { partitionLeavingTrophies } from './trophy-dispersal.js';
import { evaluateRules } from '../rules/evaluator.js';
import { STAGE_RESOURCE_DRAFT_RULES } from '../rules/definitions/character-draft.js';

/**
 * Result of applying a {@link GameAction} to a {@link GameState}.
 * If `error` is present, `state` is returned unchanged.
 */
export interface ReducerResult {
  readonly state: GameState;
  /** Human-readable error message if the action was rejected. */
  readonly error?: string;
  /** Visual effects to broadcast to clients (dice rolls, etc.). */
  readonly effects?: readonly GameEffect[];
}


/**
 * True if `def` is a character carrying the `agent` keyword. Agents are
 * restricted during normal play (home-site-only) and, for Fallen-wizards,
 * during the character draft (rule 1.42) unless an enabling Stage resource
 * (e.g. Thrall of the Voice) has been drafted.
 */
export function isAgentCharacter(def: CardDefinition | undefined): boolean {
  return isCharacterCard(def) && (def.keywords ?? []).includes('agent');
}

/**
 * True if `def` is a Fallen-wizard "Stage" resource drafted during the
 * character draft — Thrall of the Voice (wh-82), Hidden Haven (wh-75): a
 * resource event flagged as a `starting-item`. Such cards are neither
 * characters nor minor items, so they ride in
 * {@link DraftPlayerState.draftedStageResources} rather than `drafted` and do
 * not consume the starting-company budget.
 */
export function isStageResourceCard(def: CardDefinition | undefined): boolean {
  return isResourceEventCard(def) && (def.keywords ?? []).includes('starting-item');
}

/**
 * True if `siteDef` matches a single `playableAt` entry from an ally or
 * faction card. Shared by the site-phase play-legality check
 * ({@link legal-actions/site.ts}) and Crown of Flowers pairing
 * ({@link legal-actions/organization.ts}), so both agree on where a given
 * ally/faction may be played.
 */
export function siteMatchesEntry(
  siteDef: SiteCard,
  entry: PlayableAtEntry,
  effectiveSiteType: SiteType = siteDef.siteType,
  regionType?: RegionType,
  isUnderDeepsSurface = false,
  dragonAtHomeVictory = false,
): boolean {
  if ('region' in entry) {
    // Region entries match any non-haven site in the named region.
    if (effectiveSiteType === 'haven') return false;
    return siteDef.region === entry.region;
  }
  // `any` entries match every site, subject only to the optional `when`
  // condition (A Panoply of Wings wh-37: "any non-Haven, non-Shadow-hold,
  // non-Dark-hold site in a Wilderness"). All other entries key on a fixed
  // site name or site type.
  const baseMatches = 'any' in entry
    ? true
    : 'site' in entry
      ? siteDef.name === entry.site
      : effectiveSiteType === entry.siteType;
  if (!baseMatches) return false;
  if (!entry.when) return true;
  const autoAttackRaces = siteDef.automaticAttacks.map(a => normalizeCreatureRace(a.creatureType));
  const ctx: Record<string, unknown> = {
    site: {
      name: siteDef.name,
      siteType: effectiveSiteType,
      // The region *type* of the site (from the separate region card). Lets a
      // faction gate on "Ruins & Lairs in a Wilderness" (Wild Hounds wh-40) via
      // `when: { "site.regionType": "wilderness" }`. Only supplied by callers
      // that have `state` in scope (the faction paths); undefined elsewhere.
      regionType,
      region: siteDef.region,
      // The site's printed keywords (e.g. `under-deeps`, `hoard`). Lets an
      // ally/faction gate on "an Under-deeps site with a Troll automatic-attack"
      // (Cave Troll ba-35) via `when: { "site.keywords": { "$includes": "under-deeps" } }`.
      keywords: siteDef.keywords ?? [],
      autoAttack: { race: autoAttackRaces },
      // The dragon whose lair this Ruins & Lairs site is (a card id) — absent
      // for ordinary sites. Lets a faction/ally exclude Dragon's lairs via
      // `{ "site.lairOf": { "$exists": false } }` (A Few Recruits ba-80:
      // "non-Dragon's lair").
      lairOf: (siteDef as { lairOf?: unknown }).lairOf,
      // True when this site is the roll-0 surface entrance of an Under-deeps
      // site. Together with the `under-deeps` keyword this lets a faction/ally
      // gate on "not an Under-deeps site or surface site thereof" (ba-80).
      isUnderDeepsSurface,
      // True when an at-home Dragon manifestation was ever defeated at this
      // site (`GameState.dragonAtHomeVictorySiteIds`), regardless of which
      // company won or whether it remains in play. Lets a faction/ally gate on
      // "a site where an at home Dragon manifestation was defeated" (Returned
      // Exiles td-146).
      dragonAtHomeVictory,
    },
  };
  return matchesCondition(entry.when, ctx);
}

/**
 * True if an at-home Dragon manifestation was ever fully defeated at
 * `siteDefId` — recorded permanently in {@link GameState.dragonAtHomeVictorySiteIds}
 * by `combat-finalize.ts`. See {@link siteMatchesEntry}'s `dragonAtHomeVictory`
 * parameter, which this feeds.
 */
export function siteHasDragonAtHomeVictory(state: GameState, siteDefId: CardDefinitionId): boolean {
  return (state.dragonAtHomeVictorySiteIds ?? []).includes(siteDefId);
}

/**
 * True if `def` carries a `recruitment-vehicle` effect (Thrall of the Voice).
 * Drafting such a Stage resource lifts the Fallen-wizard restriction on
 * drafting characters with mind > 5 (rule 1.44) or agent characters (rule
 * 1.42). Detected by effect, not card id, so future enablers work unchanged.
 */
export function hasRecruitmentVehicleEffect(def: CardDefinition | undefined): boolean {
  const effects = (def as { effects?: readonly { type: string }[] } | undefined)?.effects ?? [];
  return effects.some(e => e.type === 'recruitment-vehicle');
}

/**
 * True if `def` carries an **agent-summons** recruitment-vehicle effect
 * (`agentRecruit: true`) — Open to the Summons (wh-46). Such a card lets a
 * Ringwraith/Fallen-wizard player bring one agent into a company at a Darkhaven
 * and, sitting in the play deck during the character draft, lifts the agent
 * draft-gate for one agent (rules 1.41/1.42). Detected by effect, not card id,
 * so future enablers work unchanged.
 */
export function hasAgentSummonsEffect(def: CardDefinition | undefined): boolean {
  const effects = (def as { effects?: readonly { type: string; agentRecruit?: boolean }[] } | undefined)?.effects ?? [];
  return effects.some(e => e.type === 'recruitment-vehicle' && e.agentRecruit === true);
}

/**
 * Counts the agent-summons enablers (Open to the Summons, wh-46) a player has
 * **drafted** during the character draft. Each such enabler lets the player
 * draft **one** agent as a starting character (rules 1.41/1.42, CoE
 * 1.9.R2/1.9.F1).
 *
 * Only enablers already drafted into {@link DraftPlayerState.draftedStageResources}
 * count. Open to the Summons is brought "in lieu of a minor item" and revealed
 * "as if it were a character" when starting companies are determined, so it must
 * be drafted from the pool as any other card in an earlier round *before* an
 * agent may be drafted — a copy merely sitting undrafted in the pool (or held in
 * the play deck) does NOT lift the gate. Both a Ringwraith and a Fallen-wizard
 * may draft the enabler (it carries the `starting-item` keyword and an
 * agent-summons effect); at finalize {@link resolveThrallCharacterPairings}
 * places it with the drafted agent, reducing that agent's mind.
 */
export function countAgentSummonsEnablersForDraft(
  state: GameState,
  draft: {
    readonly draftedStageResources: readonly { readonly definitionId: CardDefinitionId }[];
  },
): number {
  return draft.draftedStageResources.reduce(
    (n, card) => (hasAgentSummonsEffect(defById(state, card.definitionId)) ? n + 1 : n),
    0,
  );
}

/**
 * Counts how many agent characters a player has already drafted into their
 * starting company (rules 1.41/1.42 — each requires an enabler). Used together
 * with {@link countAgentSummonsEnablersForDraft} to decide whether one more agent
 * may be drafted via an Open-to-the-Summons enabler.
 */
export function countDraftedAgents(
  state: GameState,
  drafted: readonly { readonly definitionId: CardDefinitionId }[],
): number {
  return drafted.reduce(
    (n, card) => (isAgentCharacter(defById(state, card.definitionId)) ? n + 1 : n),
    0,
  );
}

/**
 * True if the player holds any card that "may be played with a starting company
 * in lieu of a minor item" — a `starting-company-placement` effect (Open to the
 * Summons wh-46, Orders from Lugbúrz as-94, Thrall of the Voice wh-82…). Such a
 * card keeps the item-draft step reachable even when the player drafted no minor
 * items, so the placement can still be offered.
 *
 * Both the play deck and the sideboard are scanned: Balrog-specific starting
 * resources (Gangways over the Fire ba-60, Orders from the Great Demon ba-70)
 * are resource-events carrying the `starting-item` keyword, so
 * {@link isStageResourceCard} sinks any that were left in the starting-company
 * pool to the sideboard during {@link applyDraftResults}. They must still be
 * offered for placement from there — otherwise they silently vanish from the
 * starting company.
 */
export function hasStartingCompanyPlacementInDeck(
  state: GameState,
  player: {
    readonly playDeck: readonly { readonly definitionId: CardDefinitionId }[];
    readonly sideboard: readonly { readonly definitionId: CardDefinitionId }[];
  },
): boolean {
  const hasPlacement = (card: { readonly definitionId: CardDefinitionId }): boolean =>
    hasStartingCompanyPlacementEffect(defById(state, card.definitionId));
  return player.playDeck.some(hasPlacement) || player.sideboard.some(hasPlacement);
}

/**
 * True if `def` carries a `starting-company-placement` effect — a card "played
 * with a starting company in lieu of a minor item" (Thrall of the Voice wh-82,
 * Open to the Summons wh-46, Orders from Lugbúrz as-94…). Such a card is placed
 * during the item-draft step rather than entering play on its own at draft
 * finalize, so {@link applyDraftResults} keeps it in hand until then.
 */
export function hasStartingCompanyPlacementEffect(def: CardDefinition | undefined): boolean {
  const effects = (def as { effects?: readonly { type: string }[] } | undefined)?.effects ?? [];
  return effects.some(e => e.type === 'starting-company-placement');
}

/**
 * Count the minor items a player has placed on their starting characters.
 *
 * Only true minor items (item cards) count toward the starting-item budget of
 * two (CoE 1.9: "play up to two minor items from their pool"). Fallen-wizard
 * Stage resources such as Thrall of the Voice (wh-82) are *placed with* a
 * character — they ride in {@link CharacterInPlay.items} so their effects (e.g.
 * the −1 mind reduction) apply — but they are resource-events, not minor items,
 * and are governed by the separate "exactly three stage points" pool rule
 * (CoE 1.7.F1 / 1.9.F4). They must therefore never consume the two-item budget.
 */
export function countStartingMinorItems(state: GameState, player: PlayerState): number {
  let count = 0;
  for (const char of Object.values(player.characters)) {
    for (const item of char.items) {
      if (isItemCard(defById(state, item.definitionId))) count++;
    }
  }
  return count;
}

/**
 * True when a player still has an unassigned Stage resource during item draft
 * whose sole effect requires a character bearer (Gandalf's Friend wh-98,
 * Squire of the Hunt wh-95, etc. — deferred by {@link applyDraftResults}) and
 * at least one drafted character it could legally attach to.
 *
 * CoE 1.9.F4: a drafted, non-duplicated Stage resource "is put into play" —
 * placement is mandatory, only *which* character it lands on is the player's
 * choice — unlike an ordinary minor item, which CoE 1.7 makes optional ("you
 * *can* place up to two minor items"). `pass` must not be allowed to discard
 * a mandatory Stage resource the way it discards leftover optional items.
 */
export function hasUnassignedMandatoryStageResource(
  state: GameState,
  player: PlayerState,
  itemDraft: { readonly unassignedItems: readonly CardInstance[] },
): boolean {
  const allCharIds = player.companies.flatMap(c => c.characters);
  return itemDraft.unassignedItems.some(card => {
    const def = defById(state, card.definitionId);
    if (isItemCard(def) || !hasCharacterPlayTargetEffect(def)) return false;
    return allCharIds.some(charId => {
      const charDef = defById(state, player.characters[charId]?.definitionId);
      return isCharacterCard(charDef) && matchesCharacterPlayTarget(charDef, def);
    });
  });
}

/**
 * Roll 2d6, respecting an optional cheat roll target. If `cheatRollTotal` is
 * set on the state, produces dice that sum to that total (using RNG to pick
 * the split) and clears the cheat field. Otherwise uses normal RNG.
 *
 * Returns the roll, updated RNG, and the new cheatRollTotal (null after use).
 */
export function roll2d6(state: GameState): { roll: TwoDiceSix; rng: typeof state.rng; cheatRollTotal: number | null } {
  let rng = state.rng;
  let d1: DieRoll;
  let d2: DieRoll;
  let cheatRollTotal: number | null = state.cheatRollTotal;

  if (cheatRollTotal !== null && cheatRollTotal >= 2 && cheatRollTotal <= 12) {
    // Pick a random valid split for the target total
    const minD1 = Math.max(1, cheatRollTotal - 6);
    const maxD1 = Math.min(6, cheatRollTotal - 1);
    const range = maxD1 - minD1 + 1;
    const [pick, rng2] = nextInt(rng, range);
    rng = rng2;
    d1 = (minD1 + pick) as DieRoll;
    d2 = (cheatRollTotal - d1) as DieRoll;
    cheatRollTotal = null;  // consumed
  } else {
    const [d1raw, rng2] = nextInt(rng, 6);
    const [d2raw, rng3] = nextInt(rng2, 6);
    rng = rng3;
    d1 = (d1raw + 1) as DieRoll;
    d2 = (d2raw + 1) as DieRoll;
  }

  return { roll: { die1: d1, die2: d2 }, rng, cheatRollTotal };
}

/**
 * Build a `dice-roll` visual effect for a 2d6 result. Centralizes the
 * repeated `{ effect: 'dice-roll', playerName, die1: roll.die1, die2: roll.die2, label }`
 * object literal used throughout the reducers to broadcast roll animations.
 */
export function diceRollEffect(
  playerName: string,
  roll: TwoDiceSix,
  label: string,
  total?: number,
  tappedCharacterId?: CardInstanceId,
  alternateRoll?: TwoDiceSix,
): DiceRollEffect {
  return {
    effect: 'dice-roll',
    playerName,
    die1: roll.die1,
    die2: roll.die2,
    label,
    ...(total !== undefined ? { total } : {}),
    ...(tappedCharacterId !== undefined ? { tappedCharacterId } : {}),
    ...(alternateRoll !== undefined ? { alternateRoll: { die1: alternateRoll.die1, die2: alternateRoll.die2 } } : {}),
  };
}

/**
 * Returns a copy of a `dice-roll` effect carrying the final outcome of the
 * check it belongs to (see {@link RollResult}). Used by corruption checks and
 * influence attempts, whose outcome is only known after the roll is compared
 * to its target — clients show it as a ✔/✘ result line under the roll.
 *
 * @param success - Whether the roller's check passed (or the influence succeeded).
 * @param text - Short plain-text explanation, e.g. `7 vs 4 CP — passed`.
 */
export function withRollResult(effect: DiceRollEffect, success: boolean, text: string): DiceRollEffect {
  return { ...effect, result: { success, text } };
}

/**
 * Result wording for a corruption-check outcome, following the `<total> vs
 * <cp> CP — ` prefix of the roll's result text.
 */
export function corruptionOutcomeText(outcome: CorruptionOutcome, charName: string): string {
  switch (outcome) {
    case 'success': return 'passed';
    case 'tap-success': return `passed, ${charName} taps`;
    case 'discard': return `failed, ${charName} discarded`;
    case 'eliminate': return `failed, ${charName} eliminated`;
  }
}

/**
 * Roll 2d6 for the player at `rollerIndex`: advance the RNG (consuming any
 * cheat roll), build the {@link diceRollEffect} toast and store the roll as
 * that player's `lastDiceRoll`. `label` may be a function of the roll so the
 * toast can quote the dice. The caller applies any modifier, compares to its
 * threshold and continues from the returned `state`.
 */
export function rollDiceForPlayer(
  state: GameState,
  rollerIndex: number,
  label: string | ((roll: TwoDiceSix, total: number) => string),
): { readonly roll: TwoDiceSix; readonly total: number; readonly rollEffect: DiceRollEffect; readonly state: GameState } {
  const { roll, rng, cheatRollTotal } = roll2d6(state);
  const total = roll.die1 + roll.die2;
  const rollEffect = diceRollEffect(state.players[rollerIndex].name, roll, typeof label === 'string' ? label : label(roll, total));
  const rolledState = updatePlayer({ ...state, rng, cheatRollTotal }, rollerIndex, p => ({ ...p, lastDiceRoll: roll }));
  return { roll, total, rollEffect, state: rolledState };
}

/**
 * Build the {@link ResolutionScope} for a corruption check or other resolution
 * enqueued during a company's combat. Companies resolve hazards in the
 * movement/hazard phase and automatic attacks in the site phase; each phase
 * has its own subphase scope so the queue is swept at the correct boundary.
 * Centralizes the repeated `phase === MovementHazard ? company-mh-subphase :
 * company-site-subphase` selection used across the combat reducers.
 */
export function companySubphaseScope(phase: Phase, companyId: CompanyId): ResolutionScope {
  return phase === Phase.MovementHazard
    ? { kind: 'company-mh-subphase', companyId }
    : { kind: 'company-site-subphase', companyId };
}

/** Creates a mutable copy of the 2-player tuple, preserving the tuple type. */
export function clonePlayers(state: GameState): [PlayerState, PlayerState] {
  return [{ ...state.players[0] }, { ...state.players[1] }];
}

/**
 * Look up a player by their {@link PlayerId}, or `undefined` if no player
 * matches. Centralizes the ubiquitous `state.players.find(p => p.id === id)`
 * lookup. A `null`/`undefined` id (e.g. `state.activePlayer` before a player
 * is active) never matches and yields `undefined`, mirroring the raw `.find`
 * behavior. Callers that know the id is valid (e.g. it came from a validated
 * action or phase state) can assert the result with `!`.
 */
export function playerById(state: GameState, id: PlayerId | null | undefined): PlayerState | undefined {
  return state.players.find(p => p.id === id);
}

/**
 * Look up the active player's state — the player whose id matches
 * `state.activePlayer`. Centralizes the ubiquitous
 * `playerById(state, state.activePlayer)` lookup, mirroring {@link hazardPlayer}
 * for the active side.
 *
 * Returns `undefined` when no player is active yet (e.g. before setup assigns
 * the active player), matching the underlying {@link playerById} behavior.
 * Callers that need the player must handle the `undefined` case explicitly.
 */
export function activePlayerState(state: GameState): PlayerState | undefined {
  return playerById(state, state.activePlayer);
}

/**
 * Look up the active company — the active player's company currently
 * resolving its movement/hazard or site phase, i.e.
 * `activePlayer.companies[phaseState.activeCompanyIndex]`.
 *
 * Returns `undefined` outside those two phases, when no player is active,
 * or when the index no longer points at a company (e.g. the company was
 * dissolved mid-phase).
 */
export function activeCompany(state: GameState): Company | undefined {
  const ps = state.phaseState;
  if (ps.phase !== Phase.MovementHazard && ps.phase !== Phase.Site) return undefined;
  return activePlayerState(state)?.companies[ps.activeCompanyIndex];
}

/**
 * Variant of {@link activeCompany} for call sites that also need the active
 * player's index (e.g. to {@link updatePlayer} it afterwards), or that hold a
 * phase-state snapshot rather than reading `state.phaseState`. Looks up
 * `state.players[activeIdx].companies[activeCompanyIndex]` with no phase
 * check. `company` is typed like that plain array index, so callers that may
 * run after the company dissolved mid-phase must still guard against
 * `undefined` at runtime.
 */
export function activeCompanyAt(
  state: GameState,
  activeCompanyIndex: number,
): { playerIndex: 0 | 1; company: Company } {
  const playerIndex = getPlayerIndex(state, state.activePlayer!);
  return { playerIndex, company: state.players[playerIndex].companies[activeCompanyIndex] };
}

/**
 * Look up the hazard player — the non-active player in a two-player game.
 * Centralizes the ubiquitous `state.players.find(p => p.id !== state.activePlayer)!`
 * lookup used wherever a hazard/opponent reference is needed (auto-attacks,
 * on-guard reveals, attacker-chosen defenders, etc.).
 *
 * `activePlayerId` defaults to `state.activePlayer`, but can be passed
 * explicitly when the active player is tracked in a local variable rather
 * than on the state. The result is asserted non-null because every game has
 * exactly two players and the active player is always one of them.
 */
export function hazardPlayer(state: GameState, activePlayerId: PlayerId | null | undefined = state.activePlayer): PlayerState {
  return state.players.find(p => p.id !== activePlayerId)!;
}

/**
 * Immutably update a single player's state.
 *
 * Replaces the common 4-line pattern:
 *   const newPlayers = clonePlayers(state);
 *   newPlayers[i] = { ...player, field: value };
 *   return { ...state, players: newPlayers };
 * with:
 *   return updatePlayer(state, i, p => ({ ...p, field: value }));
 */
export function updatePlayer(
  state: GameState,
  playerIndex: number,
  updater: (p: PlayerState) => PlayerState,
): GameState {
  const players: [PlayerState, PlayerState] = [state.players[0], state.players[1]];
  players[playerIndex] = updater(state.players[playerIndex]);
  return { ...state, players };
}

/**
 * Set the tapped/untapped status of one site card on every company standing
 * on it.
 *
 * Several companies may share one physical site card (a split at a site, a
 * sibling arriving where another company already is — the extra companies
 * carry `siteCardOwned: false` and the SAME `currentSite.instanceId`). Each
 * company holds its own copy of the `SiteInPlay` record, so tapping or
 * untapping the card must update every copy, or the companies disagree about
 * the state of one card.
 */
export function setCompaniesSiteStatus(
  companies: readonly Company[],
  siteInstanceId: CardInstanceId,
  status: CardStatus,
): Company[] {
  return companies.map(c => (c.currentSite?.instanceId === siteInstanceId && c.currentSite.status !== status
    ? { ...c, currentSite: { ...c.currentSite, status } }
    : c));
}

/**
 * {@link setCompaniesSiteStatus} across both players: set the status of the
 * site card `siteInstanceId` on every company (of either player) standing on it.
 */
export function setSiteStatusEverywhere(
  state: GameState,
  siteInstanceId: CardInstanceId,
  status: CardStatus,
): GameState {
  const players: [PlayerState, PlayerState] = [state.players[0], state.players[1]];
  for (let i = 0; i < 2; i++) {
    const companies = setCompaniesSiteStatus(players[i].companies, siteInstanceId, status);
    if (companies.some((c, ci) => c !== players[i].companies[ci])) players[i] = { ...players[i], companies };
  }
  return { ...state, players };
}

/**
 * "Remove this card from the game": move the spent event `eventInstanceId` —
 * already sitting in `ownerId`'s discard pile from play time — to that
 * player's out-of-play pile, logging under `label`. No-op when the card is not
 * in the discard pile (e.g. already relocated by an earlier resolution step).
 */
export function removeSpentEventFromGame(
  state: GameState,
  ownerId: PlayerId,
  eventInstanceId: CardInstanceId,
  label: string,
): GameState {
  const ownerIdx = getPlayerIndex(state, ownerId);
  const spent = state.players[ownerIdx].discardPile.find(c => c.instanceId === eventInstanceId);
  if (!spent) return state;
  const next = updatePlayer(state, ownerIdx, p => ({
    ...p,
    discardPile: p.discardPile.filter(c => c.instanceId !== eventInstanceId),
    outOfPlayPile: [...p.outOfPlayPile, spent],
  }));
  logDetail(`${label}: removed from the game (→ ${next.players[ownerIdx].name}'s out-of-play pile)`);
  return next;
}

/**
 * Immutably update a single character in a player's `characters` map.
 * Returns the player unchanged if `charId` is not found.
 */
export function updateCharacter(
  player: PlayerState,
  charId: CardInstanceId | string,
  updater: (c: CharacterInPlay) => CharacterInPlay,
): PlayerState {
  const key = charId as CardInstanceId;
  const char = player.characters[key];
  if (!char) return player;
  return {
    ...player,
    characters: { ...player.characters, [key]: updater(char) },
  };
}

/**
 * Result of locating an item or ally among a player's characters:
 * the immutably updated player, the host character's instance id, and the
 * attachment as it was found (pre-update) so callers can validate it
 * (status, definition effects) and name it in logs before committing.
 */
export interface AttachmentUpdate<A> {
  readonly player: PlayerState;
  readonly charId: CardInstanceId;
  readonly attachment: A;
}

/**
 * Locate an item or ally by instance ID among a player's characters.
 * Returns the host character's id, the attachment, and its index within
 * the host's `items`/`allies` array — or `null` when no character bears it.
 */
export function findAttachment(player: PlayerState, kind: 'items', attachmentId: CardInstanceId): { charId: CardInstanceId; attachment: ItemInPlay; index: number } | null;
export function findAttachment(player: PlayerState, kind: 'allies', attachmentId: CardInstanceId): { charId: CardInstanceId; attachment: AllyInPlay; index: number } | null;
export function findAttachment(
  player: PlayerState,
  kind: 'items' | 'allies',
  attachmentId: CardInstanceId,
): { charId: CardInstanceId; attachment: ItemInPlay | AllyInPlay; index: number } | null {
  for (const [charId, char] of characterEntries(player)) {
    const attachments: readonly (ItemInPlay | AllyInPlay)[] = char[kind];
    const index = attachments.findIndex(a => a.instanceId === attachmentId);
    if (index >= 0) return { charId, attachment: attachments[index], index };
  }
  return null;
}

/**
 * Find an item or ally by instance ID among a player's characters and
 * replace it via `updater`, returning the updated player plus the host and
 * the original attachment. Returns `null` when no character bears it.
 * Centralizes the recurring search-host / copy-array / updateCharacter
 * sequence used by tap-to-activate and similar reducers.
 */
export function updateAttachment(player: PlayerState, kind: 'items', attachmentId: CardInstanceId, updater: (a: ItemInPlay) => ItemInPlay): AttachmentUpdate<ItemInPlay> | null;
export function updateAttachment(player: PlayerState, kind: 'allies', attachmentId: CardInstanceId, updater: (a: AllyInPlay) => AllyInPlay): AttachmentUpdate<AllyInPlay> | null;
export function updateAttachment(
  player: PlayerState,
  kind: 'items' | 'allies',
  attachmentId: CardInstanceId,
  updater: (a: never) => ItemInPlay | AllyInPlay,
): AttachmentUpdate<ItemInPlay | AllyInPlay> | null {
  const found = findAttachment(player, kind as 'items', attachmentId);
  if (!found) return null;
  const updated = [...player.characters[found.charId][kind]];
  updated[found.index] = updater(found.attachment as never);
  return {
    player: updateCharacter(player, found.charId, c => ({ ...c, [kind]: updated })),
    charId: found.charId,
    attachment: found.attachment,
  };
}

/**
 * Find an item or ally by instance ID among a player's characters and
 * remove it from its host, returning the updated player plus the host and
 * the removed attachment (for the caller to place into a pile via
 * `toCardInstance`). Returns `null` when no character bears it.
 */
export function removeAttachment(player: PlayerState, kind: 'items', attachmentId: CardInstanceId): AttachmentUpdate<ItemInPlay> | null;
export function removeAttachment(player: PlayerState, kind: 'allies', attachmentId: CardInstanceId): AttachmentUpdate<AllyInPlay> | null;
export function removeAttachment(
  player: PlayerState,
  kind: 'items' | 'allies',
  attachmentId: CardInstanceId,
): AttachmentUpdate<ItemInPlay | AllyInPlay> | null {
  const found = findAttachment(player, kind as 'items', attachmentId);
  if (!found) return null;
  const updated = player.characters[found.charId][kind].filter((_, i) => i !== found.index);
  return {
    player: updateCharacter(player, found.charId, c => ({ ...c, [kind]: updated })),
    charId: found.charId,
    attachment: found.attachment,
  };
}

/**
 * Partition a leaving character's allies into those that return to their
 * owner's hand and those that go to the discard pile.
 *
 * An ally carrying a `return-to-hand` effect whose triggers include
 * `controller-leaves-play` (Radagast's Black Bird wh-114: "You may return … to
 * your hand … if its controlling character leaves active play") is preserved to
 * hand instead of discarded. Every "controlling character leaves active play"
 * path goes through {@link removeCharacterFromPlay}, which routes its allies
 * through this helper so the rule fires uniformly.
 */
export function partitionLeavingAllies(
  state: GameState,
  allies: readonly AllyInPlay[],
): { toHand: CardInstance[]; toDiscard: CardInstance[] } {
  const toHand: CardInstance[] = [];
  const toDiscard: CardInstance[] = [];
  for (const ally of allies) {
    const def = defById(state, ally.definitionId);
    const returnsToHand = getCardEffects(def).some(
      e => e.type === 'return-to-hand' && e.during.includes('controller-leaves-play'),
    );
    (returnsToHand ? toHand : toDiscard).push(toCardInstance(ally));
  }
  return { toHand, toDiscard };
}

/**
 * Where the card of a character leaving play lands:
 * - `'discard'` — its owner's discard pile;
 * - `'out-of-play'` — its owner's out-of-play pile (eliminated);
 * - `'kill'` — the *opposing* player's kill pile (CvCC elimination, CoE 3.v);
 * - `'hand'` — its owner's hand;
 * - `'off-to-side'` — kept in its owner's `characters` map as a bare record
 *   (no possessions, no followers, under general influence) but in no
 *   company — a Press-gang / No Better Use capture.
 */
export type CharacterLeavePlayDestination = 'discard' | 'out-of-play' | 'kill' | 'hand' | 'off-to-side';

/** Options for {@link removeCharacterFromPlay}. */
export interface RemoveCharacterOptions {
  /** Where the character card itself goes. */
  readonly destination: CharacterLeavePlayDestination;
  /**
   * Where the character's items go: its owner's discard pile (default), its
   * owner's hand (Unhappy Blows as-42), or nowhere — `'keep'` leaves them to
   * the caller, which still reads them off its own `CharacterInPlay`
   * (combat item salvage, CoE 3.I.2; Sacrifice of Form setting them aside).
   */
  readonly items?: 'discard' | 'hand' | 'keep';
  /**
   * Defer the freed followers' general-influence charge to the next
   * organization phase (CoE 2.II.2.2.3). Default `true`; `false` only for a
   * removal during the owner's own organization phase.
   */
  readonly deferFollowers?: boolean;
  /** Prefix for the trace log lines. */
  readonly logPrefix: string;
}

/**
 * Take a character out of active play and disperse everything it held, so
 * no card instance disappears. The one shared shape behind every "character
 * leaves play" path (corruption failure, body check, strike elimination,
 * effect discard, CoE 3.22 voluntary discard, return to hand, successful
 * influence, captures):
 *
 * - the character is removed from its company (and from its controller's
 *   followers list); its card goes to `options.destination`;
 * - followers revert to general influence ({@link freeOrDiscardFollowers});
 * - items go to the owner's discard pile, unless `options.items` says
 *   otherwise;
 * - allies are discarded, except one that returns to hand when its
 *   controller leaves play — Radagast's Black Bird wh-114
 *   ({@link partitionLeavingAllies});
 * - attached hazards go to their *owner's* discard pile (a card is always
 *   discarded to its owner's pile), falling back to the opponent when the
 *   owner cannot be resolved;
 * - trophies go to the owner's marshalling-point pile or out of play per
 *   CoE 3.IV.4 ({@link partitionLeavingTrophies}).
 *
 * Replacement effects that redirect a discard (Tookish Blood, Press-gang,
 * Pallando the Soul-keeper) and the follow-up sweeps (empty companies,
 * departure events) stay with the callers, which differ on those. Returns
 * `state` unchanged when the character is not in play.
 */
export function removeCharacterFromPlay(
  state: GameState,
  playerIndex: number,
  characterId: CardInstanceId,
  options: RemoveCharacterOptions,
): GameState {
  const owner = state.players[playerIndex];
  const char = owner?.characters[characterId];
  if (!char) {
    logDetail(`${options.logPrefix}: ${characterId as string} not in play — nothing to remove`);
    return state;
  }
  const { destination, logPrefix } = options;
  const itemsTo = options.items ?? 'discard';
  const opponentIndex = 1 - playerIndex;
  const card = toCardInstance(char);
  const items = itemsTo === 'keep' ? [] : char.items.map(toCardInstance);
  const { toHand: alliesToHand, toDiscard: alliesToDiscard } = partitionLeavingAllies(state, char.allies);
  const { toKillPile, toOutOfPlay } = partitionLeavingTrophies(state, char, logPrefix);
  logDetail(`${logPrefix}: ${cardName(state, char.definitionId, characterId as string)} leaves play → ${destination} — ${char.items.length} item(s) → ${itemsTo}, ${alliesToHand.length} ally(ies) → hand, ${alliesToDiscard.length} ally(ies) discarded, ${char.hazards.length} hazard(s) to their owners, ${char.followers.length} follower(s) revert to GI`);

  const characters: Record<CardInstanceId, CharacterInPlay> = { ...owner.characters };
  freeOrDiscardFollowers(state, characters, char, logPrefix, options.deferFollowers ?? true);
  if (destination === 'off-to-side') {
    characters[characterId] = { ...char, items: [], allies: [], hazards: [], followers: [], trophies: [], controlledBy: 'general' };
  } else {
    delete characters[characterId];
  }

  const players = clonePlayers(state);
  players[playerIndex] = {
    ...owner,
    characters,
    companies: owner.companies.map(c => (c.characters.includes(characterId)
      ? { ...c, characters: c.characters.filter(id => id !== characterId) }
      : c)),
    hand: [
      ...owner.hand,
      ...(destination === 'hand' ? [card] : []),
      ...(itemsTo === 'hand' ? items : []),
      ...alliesToHand,
    ],
    discardPile: [
      ...owner.discardPile,
      ...(destination === 'discard' ? [card] : []),
      ...(itemsTo === 'discard' ? items : []),
      ...alliesToDiscard,
    ],
    outOfPlayPile: [...owner.outOfPlayPile, ...(destination === 'out-of-play' ? [card] : []), ...toOutOfPlay],
    killPile: [...owner.killPile, ...toKillPile],
  };
  if (destination === 'kill') {
    players[opponentIndex] = { ...players[opponentIndex], killPile: [...players[opponentIndex].killPile, card] };
  }
  for (const hazard of char.hazards) {
    let hazOwnerIdx = players.findIndex(p => p.id === ownerOf(hazard.instanceId));
    if (hazOwnerIdx === -1) hazOwnerIdx = opponentIndex;
    logDetail(`${logPrefix}: hazard ${hazard.instanceId as string} → ${players[hazOwnerIdx].name}'s discard pile`);
    players[hazOwnerIdx] = { ...players[hazOwnerIdx], discardPile: [...players[hazOwnerIdx].discardPile, toCardInstance(hazard)] };
  }
  return { ...state, players };
}

/**
 * Produce a {@link ReducerResult} rejecting an action whose `type` did not
 * match the expected value. When `context` is supplied the message names the
 * step the rejection happened in (e.g. `during draw-cards step`).
 */
export function wrongActionType(
  state: GameState,
  action: GameAction,
  expected: GameAction['type'],
  context?: string,
): ReducerResult {
  const msg = context
    ? `Expected '${expected}' during ${context}, got '${action.type}'`
    : `Expected ${expected} action`;
  return { state, error: msg };
}

/**
 * Extract the minimal `{ instanceId, definitionId }` tuple from any card-like
 * object (CardInstance, CardInPlay, CharacterInPlay, etc.). Used when moving
 * a card between piles — downstream piles only care about the tuple, not
 * whatever status/attachment bookkeeping the source location carried.
 */
export function toCardInstance(c: { readonly instanceId: CardInstance['instanceId']; readonly definitionId: CardInstance['definitionId'] }): CardInstance {
  return { instanceId: c.instanceId, definitionId: c.definitionId };
}

/**
 * Look up a card definition from the card pool by its {@link CardDefinitionId}.
 *
 * The pool is keyed by plain `string`, so indexing it with a branded
 * `CardDefinitionId` otherwise requires an `as string` cast at every call site.
 * This helper centralizes that cast and the intent ("get the definition for this
 * id"). Returns `undefined` for an unknown definition id. Complements
 * {@link resolveDef}, which resolves a definition from a {@link CardInstanceId}.
 */
export function defById(state: GameState, definitionId: CardDefinitionId): CardDefinition | undefined {
  return state.cardPool[definitionId];
}

/**
 * The site card definition of the site a company currently occupies, or
 * `undefined` when the company is not at a site (or its `currentSite` does not
 * resolve to a site definition).
 */
export function companySiteDef(state: GameState, company: Company | undefined): SiteCard | undefined {
  const def = company?.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  return def && isSiteCard(def) ? def : undefined;
}

/**
 * True when a site reference (a `currentSite`/`destinationSite`-shaped card
 * pointer) resolves to a site card carrying the `under-deeps` keyword.
 * Shared by rule 5.31's force-return-to-origin ("moving to or from an
 * Under-deeps site", The Way is Shut dm-98, `findForcingEnvironment` in
 * `mh-hazard-play.ts`) and the ahunt-attack `underDeepsMove` match branch
 * (Earth-tremors dm-53, `collectMatchingAhuntAttacks` in `mh-steps.ts`) so
 * both "moving to or from an Under-deeps site" clauses share one reading of
 * what counts as an Under-deeps site.
 */
export function isUnderDeepsSiteRef(
  state: GameState,
  ref: { definitionId: CardDefinitionId } | null | undefined,
): boolean {
  if (!ref) return false;
  const siteDef = defById(state, ref.definitionId);
  return isSiteCard(siteDef) && (siteDef.keywords?.includes('under-deeps') ?? false);
}

/**
 * True when a company's origin (`currentSite`) or declared destination
 * (`destinationSite`) is an Under-deeps site. See {@link isUnderDeepsSiteRef}.
 */
export function companyMovesUnderDeeps(state: GameState, company: Company | undefined): boolean {
  return isUnderDeepsSiteRef(state, company?.currentSite) || isUnderDeepsSiteRef(state, company?.destinationSite);
}

/**
 * `tap-site-on-play`: taps the active company's current site when a resource
 * event carrying the flag enters play, unless the site carries the
 * `never-taps` site-rule (e.g. The Worthy Hills). Shared by permanent-event
 * resolution ({@link import('./chain-reducer.js').resolvePermanentEvent}) and
 * the short-event reducer (Far-sight tw-238: "Tap the sage and the site"),
 * so both event modes tap the site through the same code path.
 *
 * Per CoE rule 2.V.5, when this tap successfully happens during the site
 * phase's `play-resources` step, it opens the "additional minor item" bonus
 * window — mirroring the bookkeeping `handleSitePlayHeroResource` performs
 * for items/allies/factions ({@link ./reducer-site.js}).
 */
export function applyTapSiteOnPlayFlag(
  state: GameState,
  def: CardDefinition | undefined,
  playerIndex: number,
): GameState {
  if (!hasPlayFlag(def, 'tap-site-on-play')) return state;
  const ps = state.phaseState as { activeCompanyIndex?: number };
  const activeCompanyIndex = ps.activeCompanyIndex ?? 0;
  const company = state.players[playerIndex].companies[activeCompanyIndex];
  const siteInPlay = company?.currentSite;
  if (!siteInPlay || siteInPlay.status === CardStatus.Tapped) return state;
  const siteDef = defById(state, siteInPlay.definitionId);
  const neverTaps = siteDef && isSiteCard(siteDef)
    && (siteDef.effects ?? []).some(e => e.type === 'site-rule' && e.rule === 'never-taps');
  if (neverTaps) {
    logDetail(`"${def?.name ?? '?'}" tap-site-on-play: site has never-taps — leaving site untapped`);
    return state;
  }
  logDetail(`"${def?.name ?? '?'}" tap-site-on-play: tapping site ${siteInPlay.definitionId as string}`);
  let newState = setSiteStatusEverywhere(state, siteInPlay.instanceId, CardStatus.Tapped);
  if (newState.phaseState.phase === Phase.Site) {
    const siteState = newState.phaseState;
    if (!siteState.resourcePlayed) {
      logDetail(`"${def?.name ?? '?'}" tap-site-on-play: opens the rule 2.V.5 additional minor item bonus`);
      newState = { ...newState, phaseState: { ...siteState, resourcePlayed: true, minorItemAvailable: true } };
    }
  }
  return newState;
}

/**
 * True if the given player's avatar (wizard, ringwraith, fallen-wizard, or
 * Balrog) has been eliminated during the game.
 *
 * Per CoE rule 2.2 an eliminated avatar is placed in its player's
 * removed-from-play pile (`outOfPlayPile`) and applies a standing -5
 * miscellaneous marshalling-point penalty to that player — a penalty that is in
 * effect for the running MP total throughout the game (reflected in the MP
 * display), not merely at final scoring. Avatars are the only characters with
 * `mind === null` (see {@link isAvatarCharacter}), so scanning the pile for such
 * a character is the canonical check. Shared by {@link recomputeDerived} (which
 * folds the -5 into the running misc tally) and the Free Council end-game scorer
 * so both agree on when the penalty applies.
 *
 * Entries flagged `removedFromGame` are skipped: undrafted pool avatars (e.g.
 * spare wizard copies left in the starting pool, CoE 1.9) are sunk into the
 * same pile but were never in play, so they were not eliminated and must not
 * trigger the -5 penalty or the no-replacement-avatar restriction.
 */
export function hasEliminatedAvatar(state: GameState, playerIndex: number): boolean {
  const player = state.players[playerIndex];
  if (!player) return false;
  return player.outOfPlayPile.some(card =>
    !card.removedFromGame && isAvatarCharacter(defById(state, card.definitionId)));
}

/**
 * True if a character counts as only half a character for company-size
 * purposes (CoE rule 3.24): every Hobbit and every Orc scout.
 *
 * Centralises the half-size predicate so every "company size" call site
 * (organization grant-action checks, company formation, the hazard limit
 * computation, the `company.size` DSL context, and card-level
 * `maxCompanySize` play-gates whose text uses the glossary term "size", e.g.
 * Stealth tw-332 and Sneakin' le-231) stays in agreement. Cards phrased in
 * terms of raw "characters" instead of "size" (e.g. Alone and Unadvised
 * as-24, whose own DSL uses `company.characterCount` for its discard trigger
 * and corruption modifier) compare against the company's sheer character
 * count instead, for internal consistency with their own effects.
 */
function countsAsHalfCharacter(def: CardDefinition): boolean {
  if (!isCharacterCard(def)) return false;
  const isHobbit = def.race === Race.Hobbit;
  const isOrcScout = def.race === Race.Orc && def.skills.includes(Skill.Scout);
  return isHobbit || isOrcScout;
}

/**
 * Compute a company's effective size per CoE rule 3.24: each Hobbit or Orc
 * scout counts as half a character, all others as one, and the running total
 * is rounded up. Non-character or unresolved instances count as a full
 * character (defensive — companies should only hold characters).
 *
 * This is the single source of truth for "company size" wherever the CoE
 * glossary term applies — the hazard limit, the organizing max-of-seven, and
 * card-level `maxCompanySize` play-gates phrased in terms of "size" (see
 * {@link countsAsHalfCharacter}).
 */
export function companyEffectiveSize(state: GameState, company: Company): number {
  return companyEffectiveSizeOf(state, company.characters);
}

/**
 * Variant of {@link companyEffectiveSize} that operates on a raw list of
 * character instance IDs, for callers that have the roster but not a full
 * {@link Company} (e.g. while a company is being assembled).
 */
export function companyEffectiveSizeOf(state: GameState, charInstIds: readonly CardInstanceId[]): number {
  let halfCount = 0;
  let fullCount = 0;
  for (const charInstId of charInstIds) {
    const defId = resolveInstanceId(state, charInstId);
    const def = defId ? defById(state, defId) : undefined;
    if (def && isCharacterCard(def) && countsAsHalfCharacter(def)) {
      halfCount++;
      logDetail(`  ${def.name} (${def.race}${def.race === Race.Orc ? '/scout' : ''}) counts as half`);
    } else {
      fullCount++;
    }
  }
  const size = Math.ceil(fullCount + halfCount / 2);
  logDetail(`Company size: ${fullCount} full + ${halfCount} half = ${size}`);
  return size;
}

/**
 * Variant of {@link companyEffectiveSizeOf} that exempts up to
 * `exemptLeaderCount` Leader-keyword characters from the count before
 * applying CoE rule 3.24's half-character rounding (used by *Orders from the
 * Great Demon*, ba-70, whose `extra-leader-slot` effect with `exemptFromSizeCap` exempts one Leader
 * per copy in play from the company-size maximum).
 */
export function companyEffectiveSizeExemptingLeaders(
  state: GameState,
  charInstIds: readonly CardInstanceId[],
  exemptLeaderCount: number,
): number {
  if (exemptLeaderCount <= 0) return companyEffectiveSizeOf(state, charInstIds);
  let remaining = exemptLeaderCount;
  const counted: CardInstanceId[] = [];
  for (const charInstId of charInstIds) {
    const defId = resolveInstanceId(state, charInstId);
    const def = defId ? defById(state, defId) : undefined;
    if (remaining > 0 && def && isCharacterCard(def) && (def.keywords?.includes('leader') ?? false)) {
      remaining--;
      logDetail(`  ${def.name} exempted from company-size maximum (extra-leader-slot)`);
      continue;
    }
    counted.push(charInstId);
  }
  return companyEffectiveSizeOf(state, counted);
}

/**
 * Look up a card's display name from the card pool by its definition ID.
 *
 * Every {@link CardDefinition} carries a `name`, so the only failure case is
 * an unknown definition ID. When the card is not in the pool, returns
 * `fallback` if provided, otherwise the definition ID as a string. Used
 * throughout the engine for human-readable log labels.
 */
export function cardName(
  state: GameState,
  definitionId: CardDefinitionId,
  fallback?: string,
): string {
  return defById(state, definitionId)?.name ?? fallback ?? (definitionId as string);
}

/**
 * Evaluate a DSL {@link Condition} filter against a {@link CardDefinition}.
 *
 * Card definitions are matched as plain objects so that filters can reference
 * any definition field (name, race, type, keywords, …) via dot paths. The
 * {@link matchesCondition} context type is the structural `Record<string, unknown>`
 * shape, so a definition needs a structural cast at the call boundary; this
 * helper centralizes that cast and the intent ("does this card match the filter?").
 */
export function matchesDefinition(def: CardDefinition, condition: Condition): boolean {
  return matchesCondition(condition, def as unknown as Record<string, unknown>);
}

/**
 * Like {@link matchesDefinition}, but a creature printed with several races
 * ("Orcs. Men." — Goblin-faces wh-13, stored as `race: "orc"` plus
 * `additionalRaces: ["man"]`) counts as each of its races, so a `race: "man"`
 * filter matches it too. This mirrors the engine's per-race treatment of
 * attacks (`creatureAttackRaces`). Used by filters that name a race on a
 * card pile or hand (Thrice Outnumbered's fetch and maintenance).
 */
export function matchesDefinitionAnyRace(def: CardDefinition, condition: Condition): boolean {
  if (matchesDefinition(def, condition)) return true;
  const rec = def as unknown as Record<string, unknown>;
  const extra = rec.additionalRaces;
  if (!rec.race || !Array.isArray(extra) || extra.length === 0) return false;
  for (const r of extra) {
    if (matchesCondition(condition, { ...rec, race: r })) {
      logDetail(`filter matched ${def.name} via additional race ${String(r)}`);
      return true;
    }
  }
  return false;
}

/**
 * Like {@link matchesDefinition}, but also matches a definition whose
 * `cardType` carries the *opposite* alignment prefix (`hero-` ↔ `minion-`)
 * in two cases:
 *
 * - **Fallen-wizard players.** CoE 1.3.F1/F4 let a Fallen-wizard's deck (and
 *   thus their own sideboard/discard pile) legitimately hold both hero-typed
 *   and minion-typed resource/character cards, but per-card "retrieve a
 *   resource or character from your sideboard or discard pile" filters
 *   (Smoke Rings dm-159, Weigh All Things to a Nicety le-253, …) are written
 *   with a single alignment's `cardType` list because a Wizard's or
 *   Ringwraith's own piles never hold the other side's cards. Without this,
 *   those filters wrongly decline half of a Fallen-wizard's own retrievable pool.
 * - **Dual-alignment cards** (`alignment: "dual"` — Beasts of the Wood wh-38,
 *   Wild Hounds wh-40, Tidings of Death le-245, Deadly Dart le-419). These are
 *   usable by either side, so a hero fetch filter (Smoke Rings, Longbottom
 *   Leaf ba-30) must accept a dual `minion-resource-faction` as if it were
 *   the matching `hero-resource-faction`, for any player alignment.
 */
export function matchesDefinitionAcrossAlignment(
  def: CardDefinition,
  condition: Condition,
  playerAlignment: Alignment,
): boolean {
  if (matchesDefinitionAnyRace(def, condition)) return true;
  const isDual = (def as { alignment?: string }).alignment === 'dual';
  if (playerAlignment !== Alignment.FallenWizard && !isDual) return false;
  const cardType = (def as { cardType?: string }).cardType;
  const flippedCardType = cardType?.startsWith('hero-') ? cardType.replace('hero-', 'minion-')
    : cardType?.startsWith('minion-') ? cardType.replace('minion-', 'hero-')
    : undefined;
  if (!flippedCardType) return false;
  return matchesCondition(condition, { ...(def as unknown as Record<string, unknown>), cardType: flippedCardType });
}

/**
 * CoE 7.2.1's corruption-card test: `cardType: "hazard-corruption"` **or** a
 * `hazard-event` carrying the `"corruption"` game keyword — every printed
 * "Corruption." hazard in the data files is modeled as the latter. Shared by
 * every call site that needs to recognize a corruption card by its
 * definition (`movement-hazard.ts`'s one-per-turn limit, `organization.ts`'s
 * no-tap removal roll, `discard-bearer-corruption`'s bearer sweep, and the
 * `own-hazard-corruption-cards` grant-action target scope).
 */
export function isCorruptionCardDef(def: CardDefinition | undefined): boolean {
  if (!def) return false;
  if (def.cardType === 'hazard-corruption') return true;
  return 'keywords' in def && (def as { keywords?: readonly string[] }).keywords?.includes('corruption') === true;
}

/**
 * Untapped opponent `cardsInPlay` cards matching `filter` — candidate targets
 * for a `tap-discard-in-play` effect (Praise to Elbereth tw-305: "cancel one
 * Nazgûl event"). Only scans `cardsInPlay` (a Nazgûl permanent-event lives
 * there, not attached to a character) and only untapped cards: a tapped card
 * has already resolved its ability for the turn and gains nothing from being
 * discarded pre-emptively.
 */
export function collectTapDiscardInPlayTargets(
  state: GameState,
  opponent: PlayerState,
  filter: Condition,
): CardInstanceId[] {
  const targets: CardInstanceId[] = [];
  for (const c of opponent.cardsInPlay) {
    if (c.status !== CardStatus.Untapped) continue;
    const cDef = defById(state, c.definitionId);
    if (cDef && matchesDefinition(cDef, filter)) targets.push(c.instanceId);
  }
  return targets;
}

/**
 * Cards in `player`'s piles that a `tap-take-item` effect (Old Cache le-213,
 * Swag le-236) may hand to a tapping character: every card in the effect's
 * `source` piles whose definition matches `filter`. Play-deck and
 * discard-pile sources are dropped while a `cancel-deck-search` card (Lady
 * of the Golden Wood as-13) cancels this player's searches.
 */
export function collectTapTakeItemCandidates(
  state: GameState,
  player: PlayerState,
  effect: TapTakeItemEffect,
): { cardInstanceId: CardInstanceId; source: 'sideboard' | 'discard-pile' | 'deck' }[] {
  const searchCanceled = deckSearchCancellerFor(state, player.id) !== null;
  const candidates: { cardInstanceId: CardInstanceId; source: 'sideboard' | 'discard-pile' | 'deck' }[] = [];
  for (const source of effect.source) {
    if (searchCanceled && source !== 'sideboard') continue;
    const pile = source === 'sideboard' ? player.sideboard
      : source === 'deck' ? player.playDeck
      : player.discardPile;
    for (const card of pile) {
      const def = defById(state, card.definitionId);
      if (def && matchesDefinitionAcrossAlignment(def, effect.filter, player.alignment)) {
        candidates.push({ cardInstanceId: card.instanceId, source });
      }
    }
  }
  return candidates;
}

/**
 * Cards in `player`'s piles that a `fetch-to-deck` pending effect may fetch:
 * every card in the effect's `source` piles whose definition matches the
 * effect's `filter`, honouring the `homeSiteTypes` (Inner Cunning dm-68) and
 * `playableAtSite` (Strider ba-1) restrictions. The triggering event card
 * (`sourceCardId`) is never a candidate. Shared by the legal-action generator
 * and the reducer, which ends a multi-pick fetch early once nothing eligible
 * remains (Longbottom Leaf ba-30 with a single resource in the sideboard).
 */
export function collectFetchFromPileCandidates(
  state: GameState,
  player: PlayerState,
  effect: FetchToDeckEffect,
  sourceCardId: CardInstanceId | undefined,
): { cardInstanceId: CardInstanceId; source: 'sideboard' | 'discard-pile' | 'deck' }[] {
  const candidates: { cardInstanceId: CardInstanceId; source: 'sideboard' | 'discard-pile' | 'deck' }[] = [];
  const requiredSite = effect.playableAtSite !== undefined ? defById(state, effect.playableAtSite) : undefined;
  for (const source of effect.source) {
    const pile = source === 'sideboard' ? player.sideboard
      : (source === 'deck' || source === 'play-deck') ? player.playDeck
      : player.discardPile;
    const pileSource: 'sideboard' | 'discard-pile' | 'deck' = source === 'sideboard' ? 'sideboard'
      : (source === 'deck' || source === 'play-deck') ? 'deck'
      : 'discard-pile';
    for (const card of pile) {
      if (card.instanceId === sourceCardId) continue;
      const def = defById(state, card.definitionId);
      if (!def || !matchesDefinitionAcrossAlignment(def, effect.filter, player.alignment)) continue;
      if (effect.homeSiteTypes && effect.homeSiteTypes.length > 0
        && !agentHomeSiteMatchesTypes(state, def as { homesite?: string }, effect.homeSiteTypes)) {
        continue;
      }
      if (effect.playableAtSite !== undefined) {
        if (!isSiteCard(requiredSite) || !isCardPlayableAtSiteDef(def, requiredSite, state, player)) {
          logDetail(`fetch-from-pile: ${def.name ?? (card.definitionId as string)} filtered out — not playable at ${requiredSite?.name ?? (effect.playableAtSite as string)}`);
          continue;
        }
      }
      candidates.push({ cardInstanceId: card.instanceId, source: pileSource });
    }
  }
  return candidates;
}

/**
 * Returns `true` when the given site definition carries an
 * `allow-creature-by-race` site-rule that grants the given creature definition a
 * keying bypass at the site: the rule's `race` matches the creature's race and,
 * if the rule carries an optional `except` condition, the creature does **not**
 * match it. Shared by the normal hazard-creature keying path
 * (`legal-actions/movement-hazard.ts`) and the `dynamic-auto-attack` eligibility
 * check (`legal-actions/site.ts`) so both honour the same "any <race> (except …)
 * may be keyed to this site" rule (Geann a-Lisch as-138, The Iron-deeps ba-91).
 */
export function siteRuleAllowsCreatureByRace(
  siteDef: CardDefinition | undefined,
  creatureDef: CardDefinition,
): boolean {
  if (!siteDef || !isSiteCard(siteDef) || !siteDef.effects) return false;
  const race = (creatureDef as unknown as { race?: Race }).race;
  if (!race) return false;
  return siteDef.effects.some(
    e => e.type === 'site-rule' && e.rule === 'allow-creature-by-race'
      && 'race' in e && e.race === race
      && (!('except' in e) || !e.except || !matchesDefinition(creatureDef, e.except)),
  );
}

/**
 * Build the DSL condition context for a "target company" — the active
 * movement/hazard company a hazard is being evaluated against. Exposes under
 * `company`:
 *
 * - `alignment` — the defending company's alignment label (or null).
 * - `homeSites` — home-site names of the company's characters.
 * - `characterNames` — names of the characters in the company (for
 *   "unless the company contains <named character>" clauses).
 * - `maxUntappedWarriorProwess` — the highest effective prowess among the
 *   company's *untapped Warriors* (0 if none), for "unless the company contains
 *   an untapped warrior with prowess greater than N" clauses.
 * - `containsWizard` — true if any character in the company has `race ===
 *   "wizard"`, for "unless it contains a Wizard" clauses (Fifteen Birds in
 *   Five Firtrees dm-129).
 * - `itemNames` — names of every item borne by any character in the company
 *   (e.g. "the bearer of The One Ring").
 * - `itemKeywords` — combined `keywords` of every item borne by any character
 *   in the company (e.g. `"ring"` for "possessing any Ring"), via
 *   {@link itemKeywordsOf}.
 * - `hasWoundedCharacter` — true if any character in the company is Inverted
 *   (wounded), for "only if a character in target company is wounded" clauses
 *   (Morgul-rats td-49).
 * - `facedRaces` — creature races of every attack the company has already
 *   faced this turn (the turn-scoped `Company.facedHazardRaces`), for
 *   "playable on a company that has already faced a Dragon or Drake attack
 *   this turn" (Worm's Stench td-88).
 *
 * Also exposes `inPlay` — the list of card names the active player has in
 * play (via {@link buildInPlayNames}), so a condition can combine a company
 * predicate with a named prerequisite, e.g. `{ "$or": [ { "company.hasWoundedCharacter":
 * true }, { "inPlay": "Doors of Night" } ] }`.
 *
 * Shared by the creature/short-event targeting checks (`legal-actions/
 * movement-hazard.ts`) and short-event resolution (`chain-reducer.ts`) so both
 * evaluate identical company predicates. `owner` is the player whose company
 * this is — needed for per-character tap status and effective stats.
 */
export function buildTargetCompanyConditionContext(
  state: GameState,
  owner: PlayerState,
  company: { readonly characters: readonly CardInstanceId[]; readonly id?: CompanyId; readonly facedHazardRaces?: readonly Race[] },
  alignment?: string,
): Record<string, unknown> {
  const homeSites: string[] = [];
  const characterNames: string[] = [];
  const itemNames: string[] = [];
  const itemKeywords: string[] = [];
  let maxUntappedWarriorProwess = 0;
  let containsWizard = false;
  let hasWoundedCharacter = false;
  for (const charInstId of company.characters) {
    const inPlay = owner.characters[charInstId];
    const defId = inPlay?.definitionId ?? resolveInstanceId(state, charInstId);
    if (!defId) continue;
    const charDef = defById(state, defId);
    if (!charDef || !isCharacterCard(charDef)) continue;
    characterNames.push(charDef.name);
    if (charDef.homesite) {
      homeSites.push(...charDef.homesite.split(',').map(s => s.trim()));
    }
    if (inPlay && inPlay.status === CardStatus.Untapped && charDef.skills.includes(Skill.Warrior)) {
      const prowess = inPlay.effectiveStats.prowess;
      if (prowess > maxUntappedWarriorProwess) maxUntappedWarriorProwess = prowess;
    }
    if (charDef.race === Race.Wizard) containsWizard = true;
    if (inPlay && inPlay.status === CardStatus.Inverted) hasWoundedCharacter = true;
    if (inPlay) {
      itemNames.push(...defNamesOf(state, inPlay.items));
      itemKeywords.push(...itemKeywordsOf(state, inPlay.items));
    }
  }
  const covert = isCovertCompany(company, owner, state);
  return {
    company: {
      homeSites, characterNames, maxUntappedWarriorProwess, containsWizard,
      alignment: alignment ?? null, covert, itemNames, itemKeywords, hasWoundedCharacter,
      facedRaces: company.facedHazardRaces ?? [],
    },
    inPlay: buildInPlayNames(state),
  };
}

/**
 * Resolve the {@link RegionType} of the region a site sits in.
 *
 * A site definition records its containing region only by name (`region`);
 * the region's type lives on the separate region card. This joins the two via
 * the card pool. Used to gate plays that care about a site's own region type —
 * e.g. Hidden Haven (wh-75), "Playable on a … Ruins & Lairs in a Wilderness,
 * Border-land, or Shadow-land" — which a filter over the site definition alone
 * cannot express. Returns `undefined` when the site has no region or the region
 * card is absent from the pool.
 */
export function siteRegionTypeOf(state: GameState, siteDef: CardDefinition | undefined): RegionType | undefined {
  if (!siteDef || !isSiteCard(siteDef) || !siteDef.region) return undefined;
  return regionTypesByName(state.cardPool).get(siteDef.region);
}

/**
 * Region name → region type, built once per card pool.
 *
 * The card pool is loaded once per game and never mutated, so the join is
 * memoized on the pool object itself. Before this cache the lookup scanned
 * every card in the pool on each call, and because it is reached from the
 * effect-resolution context of nearly every reducer step it accounted for
 * about 69% of all engine CPU time in a profiled self-play game (2.7 ms per
 * `reduce`, 0.2 ms with the cache). The first region card of a given name
 * wins, matching the original linear scan.
 */
const regionTypesByNameCache = new WeakMap<object, Map<string, RegionType | undefined>>();

function regionTypesByName(cardPool: GameState['cardPool']): Map<string, RegionType | undefined> {
  const cached = regionTypesByNameCache.get(cardPool);
  if (cached) return cached;
  const byName = new Map<string, RegionType | undefined>();
  for (const card of Object.values(cardPool)) {
    if (card.cardType === 'region' && !byName.has(card.name)) {
      byName.set(card.name, (card as { regionType?: RegionType }).regionType);
    }
  }
  regionTypesByNameCache.set(cardPool, byName);
  return byName;
}

/**
 * Find the first element matching `id` in a read-only array of card-like
 * objects, or `undefined` if none matches. Centralizes the ubiquitous
 * `pile.find(c => c.instanceId === id)` lookup used to locate a card instance
 * within a specific pile/zone. Complements {@link removeById}.
 */
export function findById<T extends { readonly instanceId: CardInstance['instanceId'] }>(
  arr: readonly T[],
  id: CardInstance['instanceId'],
): T | undefined {
  return arr.find(c => c.instanceId === id);
}

/**
 * Remove the first element matching `id` from a read-only array of card-like
 * objects. Returns the unchanged array reference if no match is found, so
 * callers can short-circuit when nothing changed.
 */
export function removeById<T extends { readonly instanceId: CardInstance['instanceId'] }>(
  arr: readonly T[],
  id: CardInstance['instanceId'],
): readonly T[] {
  const idx = arr.findIndex(c => c.instanceId === id);
  if (idx === -1) return arr;
  return [...arr.slice(0, idx), ...arr.slice(idx + 1)];
}

/**
 * Returns all `on-event` effects from a card definition that match `eventName`.
 * Handles `null`/`undefined` and cards without an `effects` field. Replaces the
 * verbose triple-check `!def || !('effects' in def) || !def.effects` + manual
 * `if (effect.type !== 'on-event') continue; if (effect.event !== X) continue;` pattern.
 */
export function getOnEventEffects(
  def: CardDefinition | null | undefined,
  eventName: string,
): readonly OnEventEffect[] {
  return getCardEffects(def).filter((e): e is OnEventEffect => e.type === 'on-event' && e.event === eventName);
}

/**
 * An in-play, not-yet-paired resource-pairing card (Crown of Flowers dm-121)
 * together with the environment reinterpretation it grants the one resource
 * played "with it".
 */
export interface UnpairedResourcePairingCard {
  /** Instance ID of the pairing card in the player's `cardsInPlay`. */
  readonly instanceId: CardInstanceId;
  /** Card names considered in play for the paired resource (e.g. Gates of Morning). */
  readonly assumeInPlay: readonly string[];
  /** Card names considered NOT in play for the paired resource (e.g. Doors of Night). */
  readonly assumeNotInPlay: readonly string[];
}

/**
 * The player's in-play cards carrying an `on-event: self-enters-play →
 * offer-resource-play` effect that have not yet had a resource played with
 * them (no `linkedInstanceId`). Crown of Flowers (dm-121): "has no effect until
 * you play a resource with it. You can play one resource from your hand with
 * this card. The resource is considered to be played … as though Gates of
 * Morning were in play and Doors of Night were not."
 */
export function unpairedResourcePairingCards(
  state: GameState,
  player: PlayerState,
): UnpairedResourcePairingCard[] {
  const result: UnpairedResourcePairingCard[] = [];
  for (const card of player.cardsInPlay) {
    if (card.linkedInstanceId !== undefined) continue;
    const offer = getOnEventEffects(defById(state, card.definitionId), 'self-enters-play')
      .map(e => e.apply)
      .find((a): a is Extract<typeof a, { type: 'offer-resource-play' }> => a.type === 'offer-resource-play');
    if (!offer) continue;
    result.push({
      instanceId: card.instanceId,
      assumeInPlay: offer.assumeInPlay ?? [],
      assumeNotInPlay: offer.assumeNotInPlay ?? [],
    });
  }
  return result;
}

/**
 * The in-play card names as the resource played "with" a pairing card sees
 * them: the pairing's `assumeNotInPlay` names removed and its missing
 * `assumeInPlay` names added (Crown of Flowers dm-121: "as though Gates of
 * Morning were in play and Doors of Night were not"). Used to evaluate a
 * resource's `when: { inPlay: … }` gate under the pairing's reinterpretation.
 */
export function reinterpretInPlayNames(
  names: readonly string[],
  pairing: UnpairedResourcePairingCard,
): string[] {
  const out = names.filter(n => !pairing.assumeNotInPlay.includes(n));
  for (const n of pairing.assumeInPlay) if (!out.includes(n)) out.push(n);
  return out;
}

/**
 * True for a `short` hazard-event whose `self-enters-play-combat` on-event
 * declares one of the combat-reactive applies that resolve and discard
 * immediately during a combat play window instead of attaching to a
 * character like a Dragon's Curse-style permanent event (see
 * `handleCombatPlayHazard`):
 *
 *  - `add-constraint`/`company-stat-modifier` — Words of Power and Terror (tw-115)
 *  - `modify-current-strike-prowess` — a one-strike prowess bonus (Fury of the Iron Crown, tw-492)
 *  - `force-attacker-kill-on-resolution` — schedules a post-combat forced kill (tw-492)
 *  - `force-body-check-on-strike-failure` — schedules a forced character body
 *    check if the strike fails (Dragon's Blood, td-14)
 */
export function isCombatReactiveShortEvent(def: CardDefinition | null | undefined): boolean {
  if (!def || def.cardType !== 'hazard-event' || def.eventType !== 'short') return false;
  return getOnEventEffects(def, 'self-enters-play-combat').some(
    e => (e.apply.type === 'add-constraint' && e.apply.constraint === 'company-stat-modifier')
      || e.apply.type === 'modify-current-strike-prowess'
      || e.apply.type === 'force-attacker-kill-on-resolution'
      || e.apply.type === 'force-body-check-on-strike-failure',
  ) || getCardEffects(def).some(
    // Passion of Wrath (td-53): mutually-exclusive one-strike modifier modes.
    e => e.type === 'play-option' && e.apply.type === 'modify-current-strike-prowess',
  );
}

/**
 * True when a triggered-action `apply` is a "discard this card" move — the
 * `move` shape `{ select: 'self', to: 'discard' }` that replaced the legacy
 * `discard-self` verb. Event sweepers and on-event handlers use this to detect
 * "discard the bearer when the event fires" uniformly.
 *
 * The slot-specific removal stays inline in each sweeper, because the move
 * locator (`reducer-move`) does not scan every attachment slot — e.g. allies.
 * Matches `select`/`to` only (not `from`): the bearer is located by the calling
 * sweeper, so the source zone is immaterial to the detection.
 */
export function isSelfDiscardMove(
  apply: { readonly type?: string; readonly select?: string; readonly to?: string } | undefined,
): boolean {
  return apply?.type === 'move' && apply.select === 'self' && apply.to === 'discard';
}

/**
 * Fire every company-bound permanent event's `on-event:
 * company-member-wounded` → `add-constraint` (`company-stat-modifier`) when a
 * character or ally in that company **becomes wounded**.
 *
 * Something Has Slipped (le-139): "If a character in the company becomes
 * wounded, the prowess of each character in the company is modified by -2 for
 * the rest of the turn." The card sits in its owner's `cardsInPlay` bound to
 * the company via `CardInPlay.companyId`. Each genuine wound installs one
 * turn-scoped company prowess modifier — CRF 22 rules the -2 applies *for
 * each* character wounded (so it stacks) and that wounding an ally triggers
 * it too. Callers must pass only combatants that actually transitioned to
 * wounded (an already-wounded combatant cannot "become wounded" — CRF 22),
 * and must call this as the wound lands so later strikes of the same attack
 * already see the penalty (CoE 3.iv.5, passive conditions resolve
 * immediately).
 *
 * `woundedId` may be a character or an ally instance; the company is the one
 * containing the character (or the ally's host character).
 */
export function applyCompanyMemberWoundedConstraints(
  state: GameState,
  playerIdx: number,
  woundedId: CardInstanceId,
): GameState {
  const player = state.players[playerIdx];
  if (!player) return state;
  const company = player.companies.find(c =>
    c.characters.some(charId =>
      charId === woundedId
      || (player.characters[charId]?.allies ?? []).some(a => a.instanceId === woundedId),
    ),
  );
  if (!company) return state;
  let next = state;
  for (const p of state.players) {
    for (const card of p.cardsInPlay) {
      if ((card.companyId as string | undefined) !== (company.id as string)) continue;
      const def = defById(state, card.definitionId);
      for (const evt of getOnEventEffects(def, 'company-member-wounded')) {
        const apply = evt.apply as { type: string; constraint?: string; stat?: string; value?: number; scope?: string };
        if (apply.type !== 'add-constraint' || apply.constraint !== 'company-stat-modifier') continue;
        if ((apply.stat !== 'prowess' && apply.stat !== 'body') || typeof apply.value !== 'number') {
          logDetail(`company-member-wounded: ${def?.name ?? card.definitionId as string} has unsupported stat/value — skipping`);
          continue;
        }
        if ((apply.scope ?? 'turn') !== 'turn') {
          logDetail(`company-member-wounded: ${def?.name ?? card.definitionId as string} has unsupported scope "${apply.scope}" — skipping`);
          continue;
        }
        logDetail(`company-member-wounded: ${woundedId as string} became wounded — ${def?.name ?? card.definitionId as string} gives company ${company.id as string} ${apply.stat} ${formatSignedNumber(apply.value)} for the rest of the turn`);
        next = addConstraint(next, {
          source: card.instanceId,
          sourceDefinitionId: card.definitionId,
          scope: { kind: 'turn' },
          target: { kind: 'company', companyId: company.id },
          kind: { type: 'company-stat-modifier', stat: apply.stat, value: apply.value },
        });
      }
    }
  }
  return next;
}

/**
 * Apply every `creature-attack-boost` constraint's `woundBodyModifier` to a
 * character the current attack just wounded.
 *
 * Wraith-lord (dm-103): "Each Nazgûl that attacks target company this turn
 * … lowers the body of any characters it wounds by one (for the rest of the
 * turn)." For each boost constraint that reaches the attacked company
 * (company target, or a player target owning it), whose race filter matches
 * the attack (any of `combat.creatureRaces`, else `combat.creatureRace`), and
 * that carries a `woundBodyModifier`, a turn-scoped `character-stat-modifier`
 * (body) is installed on the wounded character. Callers invoke this as the
 * wound lands (CoE 3.iv.5) so the body check that follows reads the lowered
 * `effectiveStats.body`. Each wound installs its own modifier, so a
 * character wounded twice in one turn by such attacks is lowered twice.
 */
export function applyAttackWoundBodyModifiers(
  state: GameState,
  combat: CombatState,
  woundedCharId: CardInstanceId,
): GameState {
  if (state.activeConstraints.length === 0) return state;
  const defenderId = state.players.find(p => p.companies.some(c => c.id === combat.companyId))?.id;
  const attackRaces: readonly Race[] = combat.creatureRaces
    ?? (combat.creatureRace !== undefined ? [combat.creatureRace] : []);
  let next = state;
  for (const constraint of state.activeConstraints) {
    if (constraint.kind.type !== 'creature-attack-boost') continue;
    const modifier = constraint.kind.woundBodyModifier;
    if (modifier === undefined || modifier === 0) continue;
    if (constraint.target.kind === 'company') {
      if (constraint.target.companyId !== combat.companyId) continue;
    } else if (constraint.target.kind === 'player') {
      if (constraint.target.playerId !== defenderId) continue;
    } else {
      continue;
    }
    const races = constraint.kind.race === undefined
      ? undefined
      : Array.isArray(constraint.kind.race) ? constraint.kind.race as readonly Race[] : [constraint.kind.race as Race];
    if (races && !attackRaces.some(r => races.includes(r))) continue;
    const sourceName = defById(state, constraint.sourceDefinitionId)?.name ?? (constraint.sourceDefinitionId as string);
    logDetail(`${sourceName}: ${woundedCharId as string} wounded by a ${attackRaces.join('/') || 'matching'} attack — body ${formatSignedNumber(modifier)} for the rest of the turn`);
    next = addConstraint(next, {
      source: constraint.source,
      sourceDefinitionId: constraint.sourceDefinitionId,
      scope: { kind: 'turn' },
      target: { kind: 'character', characterId: woundedCharId },
      kind: { type: 'character-stat-modifier', stat: 'body', value: modifier, characterId: woundedCharId },
    });
  }
  return next;
}

/**
 * Discard any of a wounded character's attached allies/items carrying an
 * `on-event: bearer-wounded` self-discard effect (Great Bats as-74, Regiment
 * of Black Crows as-76, Await the Advent of Allies dm-117). Per CoE rule
 * 3.iv.5, "any passive condition actions of the strike succeeding are
 * resolved immediately" — before the body check that follows — so callers
 * must invoke this as soon as a character is actually wounded (not deferred
 * to end-of-combat), or an already-forfeit ally could still act (e.g. tap to
 * support a later strike in the same attack) before the discard catches up.
 */
export function applyBearerWoundedDiscards(
  state: GameState,
  defPlayerIdx: number,
  charIds: readonly CardInstanceId[],
): GameState {
  let defPlayer = state.players[defPlayerIdx];
  let anyDiscarded = false;
  for (const charId of charIds) {
    const charData = defPlayer.characters[charId];
    if (!charData) continue;
    const alliesToDiscard: (typeof charData.allies)[number][] = [];
    for (const ally of charData.allies) {
      const allyDef = defById(state, ally.definitionId);
      const bearerWoundedEvents = getOnEventEffects(allyDef, 'bearer-wounded');
      if (bearerWoundedEvents.some(e => isSelfDiscardMove(e.apply))) {
        const allyName = allyDef?.name ?? (ally.definitionId as string);
        logDetail(`bearer-wounded: discarding ally "${allyName}" from wounded character ${charId as string}`);
        alliesToDiscard.push(ally);
        anyDiscarded = true;
      }
    }
    const itemsToDiscard: (typeof charData.items)[number][] = [];
    for (const item of charData.items) {
      const itemDef = defById(state, item.definitionId);
      const bearerWoundedEvents = getOnEventEffects(itemDef, 'bearer-wounded');
      if (bearerWoundedEvents.some(e => isSelfDiscardMove(e.apply))) {
        const itemName = itemDef?.name ?? (item.definitionId as string);
        logDetail(`bearer-wounded: discarding attached card "${itemName}" from wounded character ${charId as string}`);
        itemsToDiscard.push(item);
        anyDiscarded = true;
      }
    }
    if (alliesToDiscard.length > 0 || itemsToDiscard.length > 0) {
      const remainingAllies = charData.allies.filter(a => !alliesToDiscard.some(d => d.instanceId === a.instanceId));
      const remainingItems = charData.items.filter(i => !itemsToDiscard.some(d => d.instanceId === i.instanceId));
      const newDiscard = [
        ...defPlayer.discardPile,
        ...alliesToDiscard.map(a => toCardInstance(a)),
        ...itemsToDiscard.map(i => toCardInstance(i)),
      ];
      defPlayer = {
        ...defPlayer,
        characters: {
          ...defPlayer.characters,
          [charId as string]: { ...charData, allies: remainingAllies, items: remainingItems },
        },
        discardPile: newDiscard,
      };
    }
  }
  if (!anyDiscarded) return state;
  return updatePlayer(state, defPlayerIdx, () => defPlayer);
}

/**
 * True when a triggered-action `apply` is a "store this card too" move — the
 * `move` shape `{ select: 'self', to: 'kill-pile' }`. Mirrors
 * {@link isSelfDiscardMove}; used by `host-item-stored` handlers (e.g. Align
 * Palantír tw-190, "If the Palantír is stored, this card is stored too") to
 * detect a companion item that must follow its host into the marshalling
 * point pile.
 */
export function isSelfStoreMove(
  apply: { readonly type?: string; readonly select?: string; readonly to?: string } | undefined,
): boolean {
  return apply?.type === 'move' && apply.select === 'self' && apply.to === 'kill-pile';
}

/**
 * Returns the effects array from a card definition, or an empty array if the
 * card has no effects or the definition is absent.
 *
 * Eliminates the verbose triple-check `!def || !('effects' in def) || !def.effects`
 * that precedes every `for (const effect of def.effects)` loop.
 */
export function getCardEffects(
  def: CardDefinition | null | undefined,
): readonly CardEffect[] {
  if (!def || !('effects' in def)) return [];
  return (def as { readonly effects?: readonly CardEffect[] }).effects ?? [];
}

/**
 * The first effect of the given `type` on a card definition, narrowed to that
 * effect's interface, or `undefined` when the card has none. Replaces the
 * `getCardEffects(def).find((e): e is XEffect => e.type === 'x')` idiom.
 */
export function findCardEffect<K extends CardEffect['type']>(
  def: CardDefinition | null | undefined,
  type: K,
): Extract<CardEffect, { readonly type: K }> | undefined {
  return getCardEffects(def).find((e): e is Extract<CardEffect, { readonly type: K }> => e.type === type);
}

/** True when a card definition carries at least one effect of the given `type`. */
export function hasCardEffect(def: CardDefinition | null | undefined, type: CardEffect['type']): boolean {
  return getCardEffects(def).some(e => e.type === type);
}

/**
 * True for a **bare** card in a player's `cardsInPlay`: one not attached to a
 * character/item/site/agent, not bound to a company, not set aside under a
 * host, and not a pending trigger attack. Bare cards are the general play-area
 * permanent/long-events whose effects apply on their own; attached or
 * company-bound cards are collected through their own attachment paths.
 */
export function isBareInPlayCard(card: CardInPlay): boolean {
  return card.attachedTo === undefined && card.attachedToItem === undefined
    && card.attachedToSite === undefined && card.attachedToAgentId === undefined
    && card.companyId === undefined && card.setAsideHost === undefined
    && !card.pendingTriggerAttack;
}

/** One effect of type `K` on a card in play, as yielded by {@link inPlayEffects}. */
export interface InPlayEffect<K extends CardEffect['type']> {
  readonly card: CardInPlay;
  readonly def: CardDefinition;
  readonly effect: Extract<CardEffect, { readonly type: K }>;
  /** Index into `state.players` of the player whose `cardsInPlay` holds `card`. */
  readonly playerIndex: number;
}

/**
 * Every effect of the given `type` carried by a card in **either** player's
 * `cardsInPlay` (player order, then play-area order, then effect order).
 * Definitions are resolved through {@link defById}; cards attached to
 * characters (items, allies, hazards in `CharacterInPlay`) are *not* scanned.
 * With `bare: true`, only {@link isBareInPlayCard} cards contribute. Replaces
 * the hand-rolled `players → cardsInPlay → getCardEffects → type filter` scan
 * behind the many "some card in play carries effect X" queries.
 */
export function* inPlayEffects<K extends CardEffect['type']>(
  state: GameState,
  type: K,
  opts: { readonly bare?: boolean } = {},
): Generator<InPlayEffect<K>> {
  for (let playerIndex = 0; playerIndex < state.players.length; playerIndex++) {
    for (const card of state.players[playerIndex].cardsInPlay) {
      if (opts.bare && !isBareInPlayCard(card)) continue;
      const def = defById(state, card.definitionId);
      if (!def) continue;
      for (const effect of getCardEffects(def)) {
        if (effect.type === type) yield { card, def, effect: effect as Extract<CardEffect, { readonly type: K }>, playerIndex };
      }
    }
  }
}

/**
 * The first entry {@link inPlayEffects} yields, or `undefined` when no card in
 * either player's `cardsInPlay` carries an effect of `type`.
 */
export function firstInPlayEffect<K extends CardEffect['type']>(
  state: GameState,
  type: K,
  opts: { readonly bare?: boolean } = {},
): InPlayEffect<K> | undefined {
  const next = inPlayEffects(state, type, opts).next();
  return next.done ? undefined : next.value;
}

/**
 * True when either player controls an in-play card carrying a
 * `cancel-card-effects` effect naming `cardName`. This is the generic
 * "cancels the effects of X" primitive (The Way is Shut dm-98; Earth-tremors
 * dm-53): while such a card is in play, the named card's own effect is
 * treated as absent, wherever that effect is actually consumed —
 * {@link import('./legal-actions/pending.js').applyOneConstraint}'s
 * `constraintSuppressedByCancelEffect` wraps this for `ActiveConstraint`-based
 * effects (site-phase restrictions, etc.); callers whose target effect is
 * *not* modeled as an `ActiveConstraint` (a `grant-extra-mh-phase` short
 * event's `Company.extraMHPhasePending` flag in `chain-reducer.ts`, or a
 * `hazard-draw-multiplier` constraint consumed directly by
 * `transitionToDrawCards` in `mh-steps.ts` rather than through the
 * constraint-filtering switch) call this directly with the source card's own
 * name instead of going through a constraint.
 */
export function isCardNameEffectCanceled(state: GameState, cardName: string | undefined): boolean {
  if (!cardName) return false;
  for (const { def, effect } of inPlayEffects(state, 'cancel-card-effects')) {
    if (effect.cardNames.includes(cardName)) {
      logDetail(`"${def.name}" cancels the effects of "${cardName}"`);
      return true;
    }
  }
  return false;
}

/**
 * True when the given definition, sitting in a player's `cardsInPlay`, is a
 * **Nazgûl permanent-event** for rule 5.24 (Sideboarding with a Nazgûl).
 *
 * The Nine are printed as dual creature/permanent-event cards (Witch-king of
 * Angmar tw-113, Khamûl tw-47, Adûnaphel tw-2, …): modelled as
 * `hazard-creature` definitions carrying a `creature-alt-event` of mode
 * `permanent-event`. A creature can only be in `cardsInPlay` at all by having
 * been played in that mode, so the effect is the whole test. A plain
 * `hazard-event` with the keyword also qualifies, covering any Nazgûl printed
 * as a pure permanent-event.
 */
export function isNazgulPermanentEvent(def: CardDefinition | null | undefined): boolean {
  if (!def) return false;
  const keywords = (def as { keywords?: readonly string[] }).keywords ?? [];
  if (!keywords.includes('Nazgûl')) return false;
  if (def.cardType === 'hazard-event') return true;
  return getCardEffects(def).some(
    e => e.type === 'creature-alt-event' && e.mode === 'permanent-event',
  );
}

/**
 * Count all Nazgûl permanent-events currently in play across both players,
 * backing "the number of Nazgûl permanent-events in play" (The Pale Sword
 * tw-97: playing it against the Witch-king of Angmar boosts his prowess by
 * +1 plus this count). Nazgûl permanent-events are only ever reachable in a
 * player's `cardsInPlay` — see {@link isNazgulPermanentEvent} — so no other
 * zone needs scanning.
 */
export function countNazgulPermanentEventsInPlay(state: GameState): number {
  let count = 0;
  for (const p of state.players) {
    for (const cip of p.cardsInPlay) {
      if (isNazgulPermanentEvent(defById(state, cip.definitionId))) count += 1;
    }
  }
  return count;
}

/**
 * For a `hazard-creature` definition sitting in a player's `cardsInPlay` (only
 * reachable there by having been played in `creature-alt-event` mode
 * `permanent-event` — see {@link isNazgulPermanentEvent}), returns an
 * "effective" definition with `cardType: 'hazard-event'` and
 * `eventType: 'permanent'` for filter matching — otherwise returns `def`
 * unchanged.
 *
 * Used by discard-in-play effects like Marvels Told (td-134: "discard a
 * hazard non-environment permanent-event or long-event") whose filter checks
 * `cardType: 'hazard-event'`. Rule 2.IV.vii.5 and CRF 22 both call these
 * dual creature/event cards "Nazgûl permanent-events" once played that way —
 * functionally permanent-events for as long as they remain in play — but the
 * underlying card data still carries `cardType: 'hazard-creature'`, which
 * would otherwise make them invisible to any filter that keys off
 * `cardType`. Not restricted to the Nine: any `hazard-creature` printed with
 * a `creature-alt-event` permanent-event mode qualifies (e.g. Lady of the
 * Golden Wood as-13).
 */
export function effectiveInPlayDef(def: CardDefinition): CardDefinition {
  if (def.cardType !== 'hazard-creature') return def;
  const isAltPermanentEvent = getCardEffects(def).some(
    e => e.type === 'creature-alt-event' && e.mode === 'permanent-event',
  );
  if (!isAltPermanentEvent) return def;
  return { ...def, cardType: 'hazard-event', eventType: 'permanent' } as unknown as CardDefinition;
}

/**
 * True when `instanceId` is the creature card whose attack is currently being
 * fought. A dual creature/permanent-event card (Adûnaphel tw-2, Ûvatha tw-107,
 * …) played *as a creature* sits in its player's `cardsInPlay` for the
 * duration of its attack, but it is a creature then — not a permanent-event —
 * so it must never be treated as one (e.g. as a Marvels Told td-134 discard
 * target, or as a permanent-event the hazard player may tap).
 */
export function isAttackingCreatureCard(state: GameState, instanceId: CardInstanceId): boolean {
  return !!state.combat && attackSourceCreatureInstanceId(state.combat) === instanceId;
}

/**
 * One untapped dual-mode creature permanent-event in a player's `cardsInPlay`,
 * as yielded by {@link untappedAltPermanentEvents}.
 */
export interface UntappedAltPermanentEvent {
  readonly card: CardInPlay;
  readonly def: CardDefinition;
  /** All effects of `def` (from {@link getCardEffects}). */
  readonly effects: readonly CardEffect[];
  /** The card's `creature-alt-event` effect (always mode `permanent-event`). */
  readonly altEvent: CreatureAltEventEffect;
  /**
   * True when the card carries the `no-hazard-limit` play flag, so its
   * conversion is offered even once the company's hazard limit is reached.
   */
  readonly bypassesLimit: boolean;
}

/**
 * Every untapped card in `player.cardsInPlay` that is a dual-mode creature
 * played as a permanent-event (`creature-alt-event` mode `permanent-event`).
 * Shared scan behind the hazard player's voluntary conversions of such cards
 * — tap to a short-event (tw-2 / tw-107 / tw-46 / tw-4 / tw-44), attack as
 * itself (tw-86), return to hand (dm-110) — each of which then applies its own
 * mode-specific filter (`persistent`, `attacksAsCreature`, …) and the
 * hazard-limit gate via `bypassesLimit`. The creature currently attacking
 * (played as a creature, not as a permanent-event) is excluded.
 */
export function untappedAltPermanentEvents(
  state: GameState,
  player: PlayerState,
): UntappedAltPermanentEvent[] {
  const result: UntappedAltPermanentEvent[] = [];
  // A dual-mode creature played *as a creature* also sits in `cardsInPlay`
  // while its attack is being fought. It is not a permanent-event, so it
  // must never be offered as one (e.g. Hoarmûrath of Dír tapping itself to
  // give its own attack +1 strike).
  for (const card of player.cardsInPlay) {
    if (card.status !== CardStatus.Untapped) continue;
    if (isAttackingCreatureCard(state, card.instanceId)) {
      logDetail(`${card.definitionId as string} (${card.instanceId as string}) is the attacking creature, not a permanent-event — skipped`);
      continue;
    }
    const def = defById(state, card.definitionId);
    if (!def) continue;
    const effects = getCardEffects(def);
    const altEvent = effects.find((e): e is CreatureAltEventEffect => e.type === 'creature-alt-event');
    if (altEvent?.mode !== 'permanent-event') continue;
    result.push({ card, def, effects, altEvent, bypassesLimit: 'effects' in def && hasPlayFlag(def, 'no-hazard-limit') });
  }
  return result;
}

/**
 * True when the given character bears an attached card (stored in its `items` —
 * where a resource permanent-event played "on a character" is kept) whose
 * effects include one of the given `effectType`. Used to detect the continuous
 * markers placed by *Await the Advent of Allies* (dm-117):
 * `general-influence-exempt`, `own-mp-not-counted`, and
 * `company-immobile-while-attached`. Detected by effect type — not card id — so
 * any future card carrying the same marker works unchanged.
 */
export function characterBearsAttachedEffect(
  state: GameState,
  char: CharacterInPlay,
  effectType: CardEffect['type'],
): boolean {
  for (const item of char.items) {
    const def = defById(state, item.definitionId);
    if (getCardEffects(def).some(e => e.type === effectType)) return true;
  }
  return false;
}

/**
 * Extra properties to stamp on a follower whose controlling character left
 * play. An ordinary follower simply reverts to general influence, but a
 * Ringwraith follower — an avatar card played as a follower (CoE 2.II.2.1) —
 * can only ever be controlled by a Ringwraith avatar, so it cannot: per CoE
 * rule 3.08 it instead enters a grace period, giving its player until the end
 * of their next organization phase to bring a Ringwraith avatar back into play
 * to re-control it before it is discarded. Spread the result into the freed
 * follower alongside `controlledBy: 'general'` at every site that strips
 * follower control.
 */
export function ringwraithReclaimMark(
  state: GameState,
  follower: CharacterInPlay,
): { ringwraithReclaim: 'grace' } | Record<string, never> {
  const def = defById(state, follower.definitionId);
  if (def && isCharacterCard(def) && isAvatarCharacter(def)) {
    logDetail(`Ringwraith follower ${follower.instanceId as string} lost its controlling avatar — a Ringwraith avatar must re-control it by the end of its player's next organization phase or it is discarded (CoE 3.08)`);
    return { ringwraithReclaim: 'grace' };
  }
  return {};
}

/**
 * True when the player at `playerIndex` has any card in play carrying an
 * `extra-under-deeps-mh-phase` effect (Gangways over the Fire, ba-60). Such a
 * card lets each of the player's moving companies take repeated Under-deeps
 * movement/hazard phases. Detected by effect, not card id, so future enablers
 * work unchanged.
 */
export function playerHasExtraUnderDeepsMH(state: GameState, playerIndex: number): boolean {
  const player = state.players[playerIndex];
  if (!player) return false;
  return player.cardsInPlay.some(cip =>
    hasCardEffect(defById(state, cip.definitionId), 'extra-under-deeps-mh-phase'),
  );
}

/**
 * Collect any `faction-influence-restriction` environment (e.g. Mordor in Arms
 * dm-72) that applies to a faction influence attempt at a site in
 * `siteRegionName`. Returns the summed check modifier and the set of card names
 * whose one-shot influence boosts are suppressed ("cannot be done with Muster").
 *
 * Restrictions flagged `noEffectOnMinion` are ignored when the influencing
 * (resource) player is a Ringwraith/Sauron (minion) player. Shared by the
 * influence-attempt legal-action generator (for the displayed `need`) and the
 * roll resolver (for the actual modifier) so both agree.
 */
export function collectFactionInfluenceRestriction(
  state: GameState,
  siteRegionName: string | undefined,
  influencerIsMinion: boolean,
  factionDef?: CardDefinition,
): { modifier: number; blockedCardNames: Set<string> } {
  const blockedCardNames = new Set<string>();
  let modifier = 0;
  let playableRegions: readonly string[] | undefined;
  for (const { card, effect: eff } of inPlayEffects(state, 'faction-influence-restriction')) {
    if (card.setAsideHost !== undefined) continue;
    if (eff.noEffectOnMinion && influencerIsMinion) continue;
    if (factionDef && eff.exceptFactions?.includes(factionDef.name)) continue;
    if (eff.matchFactionPlayableRegions) {
      // "a faction playable at a site in …" (Sentinels of Númenor dm-158):
      // match on the faction's playable-site regions, not the current site.
      if (!factionDef) continue;
      playableRegions ??= factionPlayableSiteRegions(state, factionDef);
      if (!playableRegions.some(r => eff.regionNames.includes(r))) continue;
    } else if (!siteRegionName || !eff.regionNames.includes(siteRegionName)) {
      continue;
    }
    modifier += eff.modifier;
    for (const bc of (eff.blockCards ?? [])) blockedCardNames.add(bc);
  }
  return { modifier, blockedCardNames };
}

/**
 * The instance ID of the `contain-influenced-factions` carrier (Sentinels of
 * Númenor dm-158) in `player`'s play area under which a faction of definition
 * `factionDef` that `player` just influenced into play must be placed, or
 * `undefined` when no carrier applies (the faction is excepted, or not playable
 * at a site in any of the carrier's regions). Shared by every faction
 * influence success path so the stamp is applied however the faction entered
 * play.
 */
export function factionContainerHost(
  state: GameState,
  player: PlayerState,
  factionDef: CardDefinition,
): CardInstanceId | undefined {
  if (!isFactionCard(factionDef)) return undefined;
  let regions: readonly string[] | undefined;
  for (const cip of player.cardsInPlay) {
    if (cip.setAsideHost !== undefined) continue;
    const def = defById(state, cip.definitionId);
    for (const eff of getCardEffects(def)) {
      if (eff.type !== 'contain-influenced-factions') continue;
      if (eff.exceptFactions?.includes(factionDef.name)) continue;
      regions ??= factionPlayableSiteRegions(state, factionDef);
      if (regions.some(r => eff.regionNames.includes(r))) return cip.instanceId;
    }
  }
  return undefined;
}

/**
 * If `def` is a permanent resource event carrying a `reshuffle-from-discard`
 * effect flagged as its **alternative short-event mode** (Great Army of the
 * North ba-38), returns that effect; otherwise `undefined`. Such a card is a
 * "Permanent-event/Short-event" card: it may be played either as a
 * permanent-event (its ongoing effects) or as a resource short-event that
 * resolves the reshuffle and discards the card.
 */
export function altShortEventReshuffleEffect(
  def: CardDefinition | null | undefined,
): import('../types/effects.js').ReshuffleFromDiscardEffect | undefined {
  const rdef = def ?? undefined;
  if (!isResourceEventCard(rdef) || rdef.eventType !== 'permanent') return undefined;
  return getCardEffects(rdef).find(
    (e): e is import('../types/effects.js').ReshuffleFromDiscardEffect =>
      e.type === 'reshuffle-from-discard' && e.altShortEventMode === true,
  );
}

/**
 * True when the playing player has at least one card in their discard pile that
 * matches a `reshuffle-from-discard` effect's `filter` — i.e. the reshuffle
 * short-event mode would actually recycle something (Great Army of the North
 * ba-38: an Orc/Troll faction in the discard).
 */
export function playerHasReshuffleMatch(
  state: GameState,
  player: PlayerState,
  effect: import('../types/effects.js').ReshuffleFromDiscardEffect,
): boolean {
  return player.discardPile.some(c => {
    const def = defById(state, c.definitionId);
    return !!def && matchesDefinition(def, effect.filter);
  });
}

/**
 * Collects the **player-scoped, ongoing** faction-influence `check-modifier`
 * effects (`target: "player-in-play"`) carried by bare permanent resource
 * events in the influencing player's `cardsInPlay` — cards not attached to any
 * character/item/site/agent/company. Each effect's `when` is pre-filtered
 * against the faction-influence resolver context here (mirroring how a faction
 * card's own effects are pre-filtered), so the returned entries can be folded
 * straight into the `resolveCheckModifier` pass at both the display and the
 * roll site. Used by Great Army of the North (ba-38): "+1 to your influence
 * attempts against Orc and Troll factions."
 */
export function collectPlayerInPlayInfluenceEffects(
  state: GameState,
  playerId: PlayerId,
  ctx: import('./effects/resolver.js').ResolverContext,
): import('./effects/resolver.js').CollectedEffect[] {
  const player = playerById(state, playerId);
  if (!player) return [];
  const collected: import('./effects/resolver.js').CollectedEffect[] = [];
  for (const cip of player.cardsInPlay) {
    // Only bare permanent-events in the player's own play area contribute — a
    // card attached to a character/item/site/agent, or bound to a company, is
    // collected through its own attachment path (or is a faction whose
    // "Standard Modifications" are scoped to influencing that faction).
    if (!isBareInPlayCard(cip)) continue;
    const def = defById(state, cip.definitionId);
    if (!isResourceEventCard(def) || def.eventType !== 'permanent') continue;
    for (const effect of getCardEffects(def)) {
      if (effect.type !== 'check-modifier') continue;
      if (effect.target !== 'player-in-play') continue;
      if (effect.when && !matchesContext(effect.when, ctx)) continue;
      collected.push({ effect, sourceDef: def, sourceInstance: cip.instanceId });
    }
  }
  return collected;
}

/**
 * Sums the **game-wide, ongoing** `check-modifier` effects (`target:
 * "all-in-play"`) carried by bare in-play events in *either* player's
 * `cardsInPlay`, for a given {@link CheckKind}. Unlike
 * {@link collectPlayerInPlayInfluenceEffects} (which is scoped to the
 * influencing player's own cards and only benefits that player), an
 * `all-in-play` modifier applies to **every** matching check by **either**
 * player — the reading of a hazard long-event whose text says "*All* … attempts
 * are modified by -3" (Times Are Evil td-76).
 *
 * Only bare, unattached events contribute (a card attached to a
 * character/item/site/agent, or bound to a company, is collected through its
 * own attachment path). Each effect's `when` is evaluated against the check
 * resolver context. Shared by the influence-attempt legal-action generator (for
 * the displayed `need`) and the roll resolver (for the actual modifier) so both
 * agree, mirroring {@link collectFactionInfluenceRestriction}.
 */
export function collectGlobalCheckModifier(
  state: GameState,
  check: import('../types/common.js').CheckKind,
  ctx: import('./effects/resolver.js').ResolverContext,
): number {
  const collected: import('./effects/resolver.js').CollectedEffect[] = [];
  const ctxRecord = ctx as unknown as Record<string, unknown>;
  for (const { card, def, effect } of inPlayEffects(state, 'check-modifier', { bare: true })) {
    if (effect.target !== 'all-in-play') continue;
    if (effect.when && !matchesContext(effect.when, ctxRecord)) continue;
    collected.push({ effect, sourceDef: def, sourceInstance: card.instanceId });
  }
  return resolveCheckModifier(collected, check, ctxRecord);
}

/**
 * Name of the first bare in-play event in **either** player's `cardsInPlay`
 * carrying a `check-extra-roll` effect for the given {@link CheckKind} whose
 * `when` matches `ctx`, or `undefined` when none applies. Scans the same bare,
 * unattached play-area cards as {@link collectGlobalCheckModifier} — the effect
 * is game-wide. Used by Tidings of Death (le-245): "for each influence check
 * [against a faction] make an additional roll and choose which result to use".
 */
export function globalCheckExtraRollSource(
  state: GameState,
  check: import('../types/common.js').CheckKind,
  ctx: import('./effects/resolver.js').ResolverContext,
): string | undefined {
  const ctxRecord = ctx as unknown as Record<string, unknown>;
  for (const { def, effect } of inPlayEffects(state, 'check-extra-roll', { bare: true })) {
    const kinds: readonly string[] = Array.isArray(effect.check) ? effect.check : [effect.check];
    if (!kinds.includes(check)) continue;
    if (effect.when && !matchesContext(effect.when, ctxRecord)) continue;
    return def.name;
  }
  return undefined;
}

/**
 * Roll 2d6 twice and keep the better (higher) total — the "make an additional
 * roll and choose which result to use" of a `check-extra-roll` effect, for a
 * check where a higher total is never a worse outcome. Returns the kept roll,
 * the other roll as `alternateRoll` (for the dice-roll effect), and the
 * advanced RNG / cheat-roll state. A pending cheat roll is consumed by the
 * first roll only.
 */
export function roll2d6KeepBetter(state: GameState): {
  roll: TwoDiceSix; alternateRoll: TwoDiceSix; rng: typeof state.rng; cheatRollTotal: number | null;
} {
  const r1 = roll2d6(state);
  const r2 = roll2d6({ ...state, rng: r1.rng, cheatRollTotal: r1.cheatRollTotal });
  const firstBetter = r1.roll.die1 + r1.roll.die2 >= r2.roll.die1 + r2.roll.die2;
  return {
    roll: firstBetter ? r1.roll : r2.roll,
    alternateRoll: firstBetter ? r2.roll : r1.roll,
    rng: r2.rng,
    cheatRollTotal: r2.cheatRollTotal,
  };
}

/**
 * True while a bare in-play event in **either** player's `cardsInPlay` carries
 * a `nullify-influence-modifications` effect — Webs of Fear & Treachery
 * (le-150): "Except for unused general influence and unused normal direct
 * influence (including influence modifications given in a character's card
 * text), all modifications to each influence attempt are reduced to zero."
 *
 * Only bare, unattached cards contribute, mirroring
 * {@link collectGlobalCheckModifier} — a long-event resolves bare into the
 * declaring player's play area via `in-play-general`, and the effect is
 * game-wide, so both players' areas are scanned.
 *
 * Every influence-check computation consults this flag: the faction-influence
 * display (`legal-actions/site.ts`), the paused faction-influence roll
 * (`legal-actions/pending.ts`), the faction roll resolver (`reducer-site.ts`),
 * the opponent-influence attempt (`reducer-site.ts`) and the agent influence
 * attempt (`mh-agents.ts`). See {@link import('../types/effects.js').NullifyInfluenceModificationsEffect}
 * for exactly what survives the nullification.
 */
export function influenceModificationsNullified(state: GameState): boolean {
  const found = firstInPlayEffect(state, 'nullify-influence-modifications', { bare: true });
  if (!found) return false;
  logDetail(`Influence modifications nullified by "${found.def.name}" (${found.card.definitionId as string})`);
  return true;
}

/**
 * Product of the `factor`s of every `multiply-standard-modifications` effect
 * on a bare in-play event in **either** player's `cardsInPlay` — Old
 * Prejudice (le-214): "Triple all standard modifications for influence checks
 * against factions." Returns 1 when no such card is in play. Mirrors
 * {@link influenceModificationsNullified}'s "either player, bare card" scan.
 */
export function standardModificationMultiplier(state: GameState): number {
  let factor = 1;
  for (const { card, def, effect } of inPlayEffects(state, 'multiply-standard-modifications', { bare: true })) {
    logDetail(`Standard modifications multiplied by ${effect.factor} by "${def.name}" (${card.definitionId as string})`);
    factor *= effect.factor;
  }
  return factor;
}

/**
 * Collects the effects printed on a faction card that apply to an influence
 * attempt against it (gated by each effect's `when` against `ctx`). The
 * faction's influence `check-modifier`s — its "Standard Modifications" — are
 * scaled by {@link standardModificationMultiplier} (Old Prejudice le-214).
 * Shared by the three faction-influence computations (display, paused roll,
 * roll resolver) so they always agree on the need.
 */
export function collectFactionCardEffects(
  state: GameState,
  factionDef: CardDefinition,
  ctx: import('./effects/resolver.js').ResolverContext,
  sourceInstance: CardInstanceId,
): import('./effects/resolver.js').CollectedEffect[] {
  const factor = standardModificationMultiplier(state);
  const collected: import('./effects/resolver.js').CollectedEffect[] = [];
  for (const effect of getCardEffects(factionDef)) {
    if (effect.when && !matchesContext(effect.when, ctx)) continue;
    const scaled = factor !== 1 && effect.type === 'check-modifier'
      ? {
        ...effect,
        value: typeof effect.value === 'number' ? effect.value * factor : `(${effect.value}) * ${factor}`,
      }
      : effect;
    collected.push({ effect: scaled, sourceDef: factionDef, sourceInstance });
  }
  return collected;
}

/**
 * True while a bare in-play event in **either** player's `cardsInPlay` carries
 * a `hand-discard-recycle-option` effect — Enduring Tales (dm-125): "When any
 * player discards a card from his hand, he may discard it to the top of his
 * play deck (and always face down) instead of to his discard pile." Mirrors
 * {@link influenceModificationsNullified}'s "either player, bare card" scan.
 * Consulted by `hand-discard-recycle-trigger.ts` to decide whether to offer
 * the redirect at all.
 */
export function handDiscardRecycleOptionInPlay(state: GameState): { readonly sourceName: string } | null {
  const found = firstInPlayEffect(state, 'hand-discard-recycle-option', { bare: true });
  return found ? { sourceName: found.def.name } : null;
}

/**
 * Total stage points a single card definition contributes (MEWH §1): the sum of
 * its `stage-points` effect values (usually one, may be zero). Used both by the
 * derived per-player total and by the discard-stage-resource legality check.
 *
 * A `stage-points` effect may carry a `when` condition, in which case the
 * points are only granted while it matches. The condition is evaluated against
 * `context` — for a card attached to a character that is a bearer context, so
 * a card can make its points conditional on who bears it (Inner Rot wh-23:
 * "If he is a Fallen-wizard, he receives 2 stage points", encoded as
 * `{ "bearer.race": "fallen-wizard" }`). Callers with no context (bare in-play
 * cards, the deck-legality check) pass none, and any conditional effect is
 * skipped — its condition cannot be satisfied without a bearer.
 */
export function stagePointsOfCard(
  def: CardDefinition | null | undefined,
  context: object = {},
): number {
  let total = 0;
  for (const effect of getCardEffects(def)) {
    // `whileCompanyAtSite` stage points (Deep Mines wh-55, Rhosgobel wh-57) are
    // granted by *occupying the site*, not by the card being in play, so they
    // are tallied separately from the player's companies — never here.
    if (effect.type !== 'stage-points' || effect.whileCompanyAtSite) continue;
    if (effect.when && !matchesContext(effect.when, context)) continue;
    total += effect.value;
  }
  return total;
}

/**
 * True when a card definition is a **Stage card** — any card carrying
 * `alignment: "stage"` (MEWH §1). Stage cards are the Fallen-wizard-only
 * resources that build the player's stage-point total.
 */
export function isStageCardDef(state: GameState, definitionId: CardDefinitionId): boolean {
  const def = defById(state, definitionId);
  return !!def && (def as { alignment?: string }).alignment === 'stage';
}

/**
 * Every **Stage card** the player currently holds, as card instance IDs.
 *
 * A Stage card is any card whose definition carries `alignment: "stage"` (MEWH
 * §1) — that covers stage permanent-events (`cardsInPlay`), stage
 * permanent-events played *on a character* (which the engine attaches to the
 * bearer's `items`, see `recompute-derived.ts`), stage items and stage allies.
 * Fallen-wizard sites that grant stage points only while occupied (Deep Mines
 * wh-55) are deliberately excluded: they are sites, not Stage cards their
 * controller holds, and they cannot be discarded.
 *
 * CoE 2.II.4.1 (rule 3.33): a Stage resource that has been **stored** — storing
 * moves it out of `cardsInPlay` into the marshalling-point pile (`killPile`) —
 * "may be discarded while stored if their player must discard a Stage
 * resource", so the pile is scanned too. Nothing else in `killPile` carries the
 * stage alignment (it otherwise holds defeated creatures and ordinary stored
 * items), so the scan needs no further qualification.
 *
 * Used by the forced stage-card discard (`force-discard-stage-card`, Echoes of
 * the Song wh-17) both to gate the option ("more than one stage card") and to
 * build the candidate list the opponent chooses from.
 */
export function stageCardsHeld(state: GameState, player: PlayerState): CardInstanceId[] {
  const found: CardInstanceId[] = [];
  const isStage = (definitionId: CardDefinitionId): boolean => isStageCardDef(state, definitionId);
  for (const card of player.cardsInPlay) {
    if (isStage(card.definitionId)) found.push(card.instanceId);
  }
  for (const char of Object.values(player.characters)) {
    for (const item of char.items) {
      if (isStage(item.definitionId)) found.push(item.instanceId);
    }
    for (const ally of char.allies) {
      if (isStage(ally.definitionId)) found.push(ally.instanceId);
    }
  }
  for (const card of player.killPile) {
    if (isStage(card.definitionId)) found.push(card.instanceId);
  }
  return found;
}

/**
 * Stage points a **site** definition grants while a company occupies it (the
 * `whileCompanyAtSite` variant of the `stage-points` effect). Returns 0 for
 * ordinary cards and for stage cards whose points come from being in play.
 * Summed once per distinct occupied site instance in `recompute-derived.ts`.
 */
export function siteOccupancyStagePointsOfCard(def: CardDefinition | null | undefined): number {
  let total = 0;
  for (const effect of getCardEffects(def)) {
    if (effect.type === 'stage-points' && effect.whileCompanyAtSite) total += effect.value;
  }
  return total;
}

/**
 * True when an active `wizardhaven-conversion` constraint (Hidden Haven, wh-75)
 * has turned the site with `siteDefinitionId` into a Wizardhaven for `playerId`.
 *
 * The conversion is player-scoped (matched on the constraint's player target),
 * so an opponent's company sharing the same site does not gain haven benefits —
 * the card grants "one of *your* Wizardhavens".
 */
/**
 * True when a site-only {@link SiteFlag} marker is active for the given site
 * (matched by definition id across all versions of the site). Returns false
 * when no site is supplied. Use for flags whose effect ignores the
 * constraint's player `target` (e.g. `skip-automatic-attacks`,
 * `cancel-attacks-at-site`, `site-nothing-playable-as-written`).
 */
export function hasSiteFlag(
  constraints: readonly ActiveConstraint[],
  flag: SiteFlag,
  siteDefinitionId: CardDefinitionId | undefined,
): boolean {
  if (!siteDefinitionId) return false;
  return constraints.some(
    c => c.kind.type === 'site-flag' && c.kind.flag === flag && c.kind.siteDefinitionId === siteDefinitionId,
  );
}

/**
 * True when a player-gated {@link SiteFlag} marker is active for the given site.
 * `match` selects whether the constraint's player `target` must be `playerId`
 * (`'self'`, the controller-gated flags — `wizardhaven-conversion`,
 * `cross-alignment-resources-unlocked`, `technology-item-unlocked`) or anyone
 * *other* than `playerId` (`'opponent'`, the `site-protected` protection flag).
 * Returns false when no site is supplied.
 */
export function hasSiteFlagForPlayer(
  constraints: readonly ActiveConstraint[],
  flag: SiteFlag,
  siteDefinitionId: CardDefinitionId | undefined,
  playerId: PlayerId,
  match: 'self' | 'opponent' = 'self',
): boolean {
  if (!siteDefinitionId) return false;
  return constraints.some(
    c =>
      c.kind.type === 'site-flag'
      && c.kind.flag === flag
      && c.kind.siteDefinitionId === siteDefinitionId
      && c.target.kind === 'player'
      && (match === 'self' ? c.target.playerId === playerId : c.target.playerId !== playerId),
  );
}

export function isWizardhavenConversionFor(
  state: GameState,
  siteDefinitionId: CardDefinitionId | undefined,
  playerId: PlayerId,
): boolean {
  return hasSiteFlagForPlayer(state.activeConstraints, 'wizardhaven-conversion', siteDefinitionId, playerId);
}

/**
 * True when `player` has an in-play character or `cardsInPlay` permanent-event
 * carrying a `fw-kill-mp-full` effect (Alatar wh-1; A Merrier World wh-59) —
 * the MEWH §4 kill-MP exemption. Consulted by both the marshalling-point tally
 * (`recompute-derived.ts`, full printed kill MP instead of the flat 1) and
 * combat finalization (`combat-finalize.ts`, routing a defeated **detainment**
 * creature to the kill pile so it scores at all — the "even with *" clause).
 * Only Fallen-wizard players are ever subject to the §4 clamp, so this returns
 * `false` for any other alignment.
 */
export function playerHasKillMpExemption(state: GameState, player: PlayerState): boolean {
  if (player.alignment !== 'fallen-wizard') return false;
  for (const char of Object.values(player.characters)) {
    const def = resolveDef(state, char.instanceId);
    for (const effect of getCardEffects(def)) {
      if (effect.type === 'fw-kill-mp-full') return true;
    }
  }
  for (const card of player.cardsInPlay) {
    const def = resolveDef(state, card.instanceId);
    for (const effect of getCardEffects(def)) {
      if (effect.type === 'fw-kill-mp-full') return true;
    }
  }
  return false;
}

/**
 * True when some in-play permanent-event (either player's `cardsInPlay`)
 * carries a `force-agent-attack` effect — Ordered to Kill (dm-152): "Each
 * face up agent must attack if a company enters a site where he is
 * located." While true, `declareAgentAttackActions` omits the `pass` action
 * whenever a revealed agent stands at the company's current site and has not
 * yet attacked this site phase, forcing the hazard player to declare its
 * attack instead of skipping it.
 */
export function agentAttackIsMandatory(state: GameState): boolean {
  return firstInPlayEffect(state, 'force-agent-attack') !== undefined;
}

/**
 * True when some in-play permanent-event (either player's `cardsInPlay`)
 * carries an `agent-attack-on-skip` effect — Near to Hear a Whisper (as-31):
 * "Any agent may attack a company at his site at the start of the site phase
 * if the company chooses not to enter the site." While true,
 * `handleSiteEnterOrSkip` routes a company's `pass` action through the
 * `skip-site-reveal-on-guard` / `declare-agent-attack` steps instead of
 * advancing straight to the next company.
 */
export function agentAttackAllowedOnSkip(state: GameState): boolean {
  return firstInPlayEffect(state, 'agent-attack-on-skip') !== undefined;
}

/**
 * True when the given company holds an unrevealed on-guard card whose
 * definition carries an `on-guard-reveal` effect with the
 * `company-skips-site` trigger — Near to Hear a Whisper (as-31): "May be
 * revealed on-guard if the company chooses not to enter the site." Consulted
 * by `handleSiteEnterOrSkip` (to decide whether a `pass` opens the
 * `skip-site-reveal-on-guard` window) and `skipSiteRevealOnGuardActions`
 * (`legal-actions/site.ts`, to build the actual reveal actions).
 */
export function companySkipsSiteOnGuardCards(state: GameState, company: Company): OnGuardCard[] {
  const eligible: OnGuardCard[] = [];
  for (const ogCard of company.onGuardCards) {
    if (ogCard.revealed) continue;
    const def = defById(state, ogCard.definitionId);
    if (!def) continue;
    const hasTrigger = getCardEffects(def).some(
      e => e.type === 'on-guard-reveal' && e.trigger === 'company-skips-site',
    );
    if (hasTrigger && !onGuardEventDuplicationBlocked(state, def)) eligible.push(ogCard);
  }
  return eligible;
}

/**
 * True when revealing an on-guard hazard event would put a copy into play
 * that its own copy restrictions forbid. Revealing is playing the card
 * (CoE 2.V.i "reveal and play", 2.V.6), so a unique event already in play,
 * or a game-scoped `duplication-limit` ("Cannot be duplicated", e.g. Rank
 * upon Rank dm-80) already met by copies in play or declared on the chain,
 * makes the on-guard copy unrevealable.
 */
export function onGuardEventDuplicationBlocked(state: GameState, def: CardDefinition): boolean {
  const copies = countCopiesInPlay(state, def.name) + countCopiesDeclaredInChain(state, def.name);
  if ((def as { unique?: boolean }).unique && copies > 0) {
    logDetail(`On-guard event "${def.name}" is unique and already in play — not revealable`);
    return true;
  }
  const gameLimit = findDuplicationLimitEffect(def, 'game');
  if (gameLimit && copies >= gameLimit.max) {
    logDetail(`On-guard event "${def.name}" cannot be duplicated (${copies}/${gameLimit.max} in play) — not revealable`);
    return true;
  }
  return false;
}

/**
 * True when some in-play permanent-event (either player's `cardsInPlay`)
 * carries a `discard-unrevealed-on-guard` effect — Ordered to Kill (dm-152):
 * "any unrevealed on-guard cards are discarded instead of being returned to
 * their owner's hand." While true, `returnOnGuardCardsToHand` routes
 * leftover on-guard cards to the hazard player's discard pile instead of
 * their hand at site-phase cleanup.
 */
export function unrevealedOnGuardDiscarded(state: GameState): boolean {
  return firstInPlayEffect(state, 'discard-unrevealed-on-guard') !== undefined;
}

/**
 * The `<wizard>-specific` avatar name a site definition binds to (e.g.
 * "Radagast" for Rhosgobel's `radagast-specific` keyword), or `null` when the
 * site carries no such keyword. Kept local to avoid a module cycle with
 * `fallen-wizard-specific.ts` (which depends on this module).
 */
function siteWizardSpecificName(def: CardDefinition | undefined): string | null {
  if (!def || !('keywords' in def)) return null;
  for (const k of (def as { keywords?: readonly string[] }).keywords ?? []) {
    if (k in WIZARD_SPECIFIC_KEYWORD_NAMES) return WIZARD_SPECIFIC_KEYWORD_NAMES[k];
  }
  return null;
}

/**
 * The Fallen-wizard player who **inherently protects** the site with
 * `siteDefinitionId`, or `null` when the site is not an inherently protected
 * Wizardhaven (Rhosgobel wh-57: `site-rule protected-wizardhaven`). The owner is
 * the Fallen-wizard for whom this is a Wizardhaven ({@link isHavenForPlayer}, so
 * a Fallen-wizard haven or a Hidden-Haven conversion) and who counts as the
 * avatar named by the site's `<wizard>-specific` keyword, if any — so only the
 * Radagast player owns Rhosgobel even in the rare Fallen-wizard-vs-Fallen-wizard
 * matchup where both players nominally treat it as a haven.
 */
export function inherentProtectedWizardhavenOwner(
  state: GameState,
  siteDefinitionId: CardDefinitionId | undefined,
): PlayerId | null {
  if (!siteDefinitionId) return null;
  const siteDef = defById(state, siteDefinitionId);
  if (!isSiteCard(siteDef)) return null;
  const isInherentlyProtected = getCardEffects(siteDef).some(
    e => e.type === 'site-rule' && e.rule === 'protected-wizardhaven',
  );
  if (!isInherentlyProtected) return null;
  const requiredWizard = siteWizardSpecificName(siteDef);
  for (const player of state.players) {
    if (!isHavenForPlayer(siteDef, player.alignment, { state, siteDefinitionId, playerId: player.id })) continue;
    if (requiredWizard && findFallenWizardAvatarName(state, player) !== requiredWizard) continue;
    return player.id;
  }
  return null;
}

/**
 * True when the site with `siteDefinitionId` is a **protected site** for the
 * given player — either an active `site-protected` constraint binds it (The
 * Fortress of Isen wh-68 / Guarded Haven wh-74 family) or it is an inherently
 * protected Wizardhaven ({@link inherentProtectedWizardhavenOwner}, Rhosgobel
 * wh-57). `match` selects the protector relationship, mirroring
 * {@link hasSiteFlagForPlayer}: `'self'` (default) tests protection *owned by*
 * `playerId`; `'opponent'` tests protection owned by someone *other than*
 * `playerId` (the marshalling-point block a protected site imposes on the
 * opponent).
 */
export function isSiteProtectedForPlayer(
  state: GameState,
  siteDefinitionId: CardDefinitionId | undefined,
  playerId: PlayerId,
  match: 'self' | 'opponent' = 'self',
): boolean {
  if (hasSiteFlagForPlayer(state.activeConstraints, 'site-protected', siteDefinitionId, playerId, match)) {
    return true;
  }
  const owner = inherentProtectedWizardhavenOwner(state, siteDefinitionId);
  if (owner === null) return false;
  return match === 'self' ? owner === playerId : owner !== playerId;
}

/**
 * True when the given player controls a **protected Wizardhaven** — a site that
 * is both (a) one of their Wizardhavens (a Fallen-wizard haven, or a site
 * converted into one via `wizardhaven-conversion`) and (b) protected for them,
 * either by a `site-protected` constraint (e.g. The Fortress of Isen wh-68,
 * Fortress of the Towers wh-69, Guarded Haven wh-74) or because the site is an
 * inherently protected Wizardhaven one of their companies occupies (Rhosgobel
 * wh-57). Used by play-conditions such as A Strident Spawn (wh-61) / An Untimely
 * Brood (wh-62), which require "a protected Wizardhaven".
 */
export function playerHasProtectedWizardhaven(state: GameState, playerId: PlayerId): boolean {
  for (const c of state.activeConstraints) {
    if (!(c.kind.type === 'site-flag' && c.kind.flag === 'site-protected')) continue;
    if (c.target.kind !== 'player' || c.target.playerId !== playerId) continue;
    const siteDefId = c.kind.siteDefinitionId;
    const siteDef = state.cardPool[siteDefId];
    if (!isSiteCard(siteDef)) continue;
    const isFwHaven = siteDef.siteType === 'haven' && siteDef.alignment === 'fallen-wizard';
    if (isFwHaven || isWizardhavenConversionFor(state, siteDefId, playerId)) return true;
  }
  // Inherently protected Wizardhaven (Rhosgobel): the player controls it while
  // one of their companies occupies it.
  const player = playerById(state, playerId);
  if (player) {
    for (const company of player.companies) {
      if (inherentProtectedWizardhavenOwner(state, company.currentSite?.definitionId) === playerId) return true;
    }
  }
  return false;
}

/**
 * Counts the **distinct** protected Wizardhaven sites the given player controls
 * — the same predicate as {@link playerHasProtectedWizardhaven}, but returning
 * how many separate sites qualify rather than a boolean. Distinctness is by
 * site {@link CardDefinitionId} so a single site protected by both a constraint
 * and inherent status (or occupied by two companies) is counted once. Used by
 * play-conditions that require *more than one* protected Wizardhaven, e.g. Await
 * the Onset (wh-96): "two protected Wizardhavens [{H}]".
 */
export function protectedWizardhavenCount(state: GameState, playerId: PlayerId): number {
  const sites = new Set<CardDefinitionId>();
  for (const c of state.activeConstraints) {
    if (!(c.kind.type === 'site-flag' && c.kind.flag === 'site-protected')) continue;
    if (c.target.kind !== 'player' || c.target.playerId !== playerId) continue;
    const siteDefId = c.kind.siteDefinitionId;
    const siteDef = state.cardPool[siteDefId];
    if (!isSiteCard(siteDef)) continue;
    const isFwHaven = siteDef.siteType === 'haven' && siteDef.alignment === 'fallen-wizard';
    if (isFwHaven || isWizardhavenConversionFor(state, siteDefId, playerId)) sites.add(siteDefId);
  }
  const player = playerById(state, playerId);
  if (player) {
    for (const company of player.companies) {
      const siteDefId = company.currentSite?.definitionId;
      if (siteDefId && inherentProtectedWizardhavenOwner(state, siteDefId) === playerId) sites.add(siteDefId);
    }
  }
  return sites.size;
}

/**
 * Whether `siteDef` functions as a *haven* for a player of the given alignment
 * (MEWH §3, "Wizardhavens").
 *
 * For most alignments a haven is simply any site whose `siteType` is `haven`
 * (each side plays at its own havens/darkhavens). A **Fallen-wizard** is the
 * exception: his havens are his own Wizardhaven sites only (the fallen-wizard
 * haven sites Isengard, The White Towers and Rhosgobel). METW Havens (Grey
 * Havens, Rivendell, Lórien, Edhellond) and MELE Darkhavens (Minas Morgul, Dol
 * Guldur, Carn Dûm, Geann a-Lisch) are **not** havens for him even though their
 * `siteType` is `haven` — so haven-only effects (healing, bringing characters
 * into play, etc.) do not apply to a Fallen-wizard standing there.
 *
 * Use this in place of a bare `siteDef.siteType === 'haven'` check wherever the
 * haven property is consumed *for a particular player*.
 *
 * A site dynamically converted into a Wizardhaven by Hidden Haven (wh-75) is
 * also a haven — but only for the Fallen-wizard who converted it, and only at
 * the bound site. Pass the `conversion` context (state + the site's definition
 * id + the player) so this returns true for the converting player even though
 * the site's printed type is Ruins & Lairs and its alignment is not
 * `fallen-wizard`. See {@link isWizardhavenConversionFor}.
 */
/**
 * The marshalling-point value to which a newly-played faction should be pinned
 * because the player has a `played-after-faction-mp-pin` card in play (Await the
 * Onset wh-96, "each faction you play after … is worth 1 MP"), or `undefined`
 * when no such card is in play. The value is stamped on the faction instance
 * ({@link CardInPlay.mpPinned}) at influence time so it persists independently of
 * the carrier. At most one such card applies (the carrier is duplication-limited).
 */
export function playedAfterFactionMpPin(state: GameState, player: PlayerState): number | undefined {
  for (const card of player.cardsInPlay) {
    const def = defById(state, card.definitionId);
    if (!def) continue;
    for (const effect of getCardEffects(def)) {
      if (effect.type === 'played-after-faction-mp-pin') return effect.value;
    }
  }
  return undefined;
}

export function isHavenForPlayer(
  siteDef: CardDefinition | undefined,
  alignment: Alignment,
  conversion?: { state: GameState; siteDefinitionId: CardDefinitionId | undefined; playerId: PlayerId },
): boolean {
  if (!siteDef || !isSiteCard(siteDef)) return false;
  if (conversion && isWizardhavenConversionFor(conversion.state, conversion.siteDefinitionId, conversion.playerId)) {
    return true;
  }
  if (siteDef.siteType !== 'haven') return false;
  if (alignment === 'fallen-wizard') return siteDef.alignment === 'fallen-wizard';
  return true;
}

/**
 * CvCC alignment matrix (CoE rule 8.41, MEWH §8 "attack permissions" and the
 * Special Orc & Troll overt rule).
 *
 * Returns true if a company of `attackerAlignment` may legally attack a company
 * of `defenderAlignment`, given each side's covert/overt status (`attackerCovert`
 * / `defenderCovert`). Overt status comes from {@link isCovertCompany} at the
 * call site (a Fallen-wizard company with an Orc/Troll, or a named overt ally,
 * is overt).
 *
 * Key MEWH rules:
 * - An **overt** Fallen-wizard company may attack **any** opponent company, and
 *   any company may attack an **overt** Fallen-wizard company ("…and vice versa").
 * - **Non-overt** Fallen-wizard companies and **Wizard** companies may **not**
 *   attack each other.
 * - Fallen-wizard ↔ Ringwraith may always attack (MELE p. 80).
 */
export function canAttackAlignment(
  attackerAlignment: Alignment,
  defenderAlignment: Alignment,
  attackerCovert = true,
  defenderCovert = true,
): boolean {
  // An overt Fallen-wizard attacks anyone; anyone attacks an overt Fallen-wizard.
  if (attackerAlignment === 'fallen-wizard' && !attackerCovert) return true;
  if (defenderAlignment === 'fallen-wizard' && !defenderCovert) return true;

  switch (attackerAlignment) {
    case 'wizard':
      // Wizard can attack Ringwraith / Balrog. A Fallen-wizard defender is
      // reachable only when overt (handled above); a covert one is off-limits.
      return defenderAlignment === 'ringwraith' || defenderAlignment === 'balrog';
    case 'ringwraith':
      // Ringwraith can attack Wizard / Fallen-wizard (FW ↔ Ringwraith always).
      return defenderAlignment === 'wizard' || defenderAlignment === 'fallen-wizard';
    case 'fallen-wizard':
      // Covert Fallen-wizard can attack Ringwraith / Balrog, but not a Wizard.
      return defenderAlignment === 'ringwraith' || defenderAlignment === 'balrog';
    case 'balrog':
      // Balrog can attack Wizard / Fallen-wizard.
      return defenderAlignment === 'wizard' || defenderAlignment === 'fallen-wizard';
    default:
      return false;
  }
}

/** True for the two minion player alignments (Ringwraith/Sauron and Balrog). */
function isMinionAlignment(alignment: Alignment): boolean {
  return alignment === 'ringwraith' || alignment === 'balrog';
}

/**
 * True when any character in `company` has the Ringwraith race — i.e. the
 * company "contains a Ringwraith" (a Ringwraith avatar or a Ringwraith follower
 * played under another's control, both of which carry `race: ringwraith`).
 */
export function companyHasRingwraith(state: GameState, owner: PlayerState, company: Company): boolean {
  for (const charInstId of company.characters) {
    const defId = owner.characters[charInstId]?.definitionId ?? resolveInstanceId(state, charInstId);
    if (!defId) continue;
    const charDef = defById(state, defId);
    if (charDef && isCharacterCard(charDef) && charDef.race === Race.Ringwraith) return true;
  }
  return false;
}

/**
 * The Ringwraith mode a company is in through its **allies** (rather than a
 * company-bound mode card): a `ringwraith-mode` effect with
 * `granted: "each-ringwraith-bears"` applies while the company contains at
 * least one Ringwraith and every Ringwraith in it controls an ally carrying
 * that same mode effect (Black Horse as-72: "If each Ringwraith in a company
 * has a Black Horse, the company is in Black Rider mode"). Derived live from
 * the allies borne right now, so the mode lapses the moment one leaves
 * (CoE 2.II.7.R3). Undefined when no ally grants a mode.
 */
export function companyAllyRingwraithMode(
  state: GameState,
  owner: PlayerState,
  characterIds: readonly CardInstanceId[],
): import('../types/effects.js').RingwraithModeEffect['mode'] | undefined {
  const allyModes = (ch: CharacterInPlay): Set<string> => {
    const modes = new Set<string>();
    for (const ally of ch.allies) {
      for (const e of getCardEffects(defById(state, ally.definitionId))) {
        if (e.type === 'ringwraith-mode' && e.granted === 'each-ringwraith-bears' && e.mode) modes.add(e.mode);
      }
    }
    return modes;
  };
  let common: Set<string> | undefined;
  for (const charId of characterIds) {
    const ch = owner.characters[charId];
    if (!ch) continue;
    const charDef = defById(state, ch.definitionId);
    if (!isCharacterCard(charDef) || charDef.race !== Race.Ringwraith) continue;
    const modes = allyModes(ch);
    common = common === undefined ? modes : new Set([...common].filter(m => modes.has(m)));
    if (common.size === 0) return undefined;
  }
  if (common === undefined) return undefined;
  return [...common][0] as import('../types/effects.js').RingwraithModeEffect['mode'];
}

/**
 * Number of Ringwraith followers the revealed Ringwraith `avatar` may control
 * with no influence: the avatar's own `ringwraith-follower-slots` count (The
 * Witch-king le-58) plus the `count` of every ally carrying that effect borne
 * by any character in the avatar's company (Black Horse as-72: "Each Black
 * Horse in your Ringwraith's company allows you to play one Ringwraith
 * follower who requires no direct influence to control").
 */
export function ringwraithFollowerSlotCount(
  state: GameState,
  owner: { readonly characters: Readonly<Record<string, CharacterInPlay>>; readonly companies: readonly Company[] },
  avatar: CharacterInPlay,
): number {
  let slots = 0;
  for (const e of getCardEffects(defById(state, avatar.definitionId))) {
    if (e.type === 'ringwraith-follower-slots') slots += e.count;
  }
  const company = owner.companies.find(c => c.characters.includes(avatar.instanceId));
  for (const charId of company?.characters ?? []) {
    const ch = owner.characters[charId as string];
    for (const ally of ch?.allies ?? []) {
      for (const e of getCardEffects(defById(state, ally.definitionId))) {
        if (e.type === 'ringwraith-follower-slots') slots += e.count;
      }
    }
  }
  return slots;
}

/**
 * True when any character in `company` has the Balrog race — i.e. the
 * company "contains a Balrog" (the Balrog avatar, `race: balrog`).
 */
export function companyHasBalrog(state: GameState, owner: PlayerState, company: Company): boolean {
  for (const charInstId of company.characters) {
    const defId = owner.characters[charInstId]?.definitionId ?? resolveInstanceId(state, charInstId);
    if (!defId) continue;
    const charDef = defById(state, defId);
    if (charDef && isCharacterCard(charDef) && charDef.race === Race.Balrog) return true;
  }
  return false;
}

/**
 * True when any character in `company` has the Wizard race — i.e. the
 * company "contains a Wizard" (a Wizard avatar). Used by Palm to Palm
 * (dm-153): playable only on a company without a Wizard, and discarded the
 * moment a Wizard joins the company it is bound to.
 */
export function companyHasWizard(state: GameState, owner: PlayerState, company: Company): boolean {
  for (const charInstId of company.characters) {
    const defId = owner.characters[charInstId]?.definitionId ?? resolveInstanceId(state, charInstId);
    if (!defId) continue;
    const charDef = defById(state, defId);
    if (charDef && isCharacterCard(charDef) && charDef.race === Race.Wizard) return true;
  }
  return false;
}

/**
 * The bonus a company-bound `grant-attempt-support` permanent event (Palm to
 * Palm dm-153) grants for `check` when a company-mate taps in support of a
 * roll made by another character in `companyId` — `undefined` when no such
 * card is in play for that company/check. Shared by the `influence-attempt`
 * and `remove-self-on-roll` legal-action emitters (which offer one extra
 * variant per eligible untapped supporter) and their reducers (which apply
 * the bonus and tap the chosen supporter).
 */
export function companyAttemptSupportBonus(
  state: GameState,
  companyId: CompanyId,
  check: 'influence' | 'corruption-removal',
): number | undefined {
  for (const { card, effect } of inPlayEffects(state, 'grant-attempt-support')) {
    if (card.companyId !== companyId) continue;
    if (!effect.checks.includes(check)) continue;
    return effect.value ?? 1;
  }
  return undefined;
}

/**
 * The characters in `company` who "use shadow-magic": Ringwraiths by race
 * (CoE rule — a Ringwraith can always use shadow-magic) plus any character
 * whose effective skills include `"shadow-magic"`. Order follows
 * `company.characters`. Shared by shadow-magic play-target eligibility
 * (`company.hasShadowMagicUser` context, `legal-actions/organization-events.ts`)
 * and by cards that force a corruption check on "the shadow-magic using
 * character" in a company (Sojourn in Shadows wh-49).
 */
export function companyShadowMagicUsers(
  state: GameState,
  owner: PlayerState,
  company: Company,
): { readonly id: CardInstanceId; readonly isRingwraith: boolean }[] {
  const users: { id: CardInstanceId; isRingwraith: boolean }[] = [];
  for (const charInstId of company.characters) {
    const charData = owner.characters[charInstId];
    if (!charData) continue;
    const charDef = defById(state, charData.definitionId);
    if (!charDef || !isCharacterCard(charDef)) continue;
    const isRingwraith = charDef.race === Race.Ringwraith;
    const usesShadowMagic = isRingwraith || getEffectiveSkills(state, charData, charDef).includes('shadow-magic');
    if (usesShadowMagic) users.push({ id: charInstId, isRingwraith });
  }
  return users;
}

/**
 * True when `siteDef` carries a `no-storage` site-rule that applies to a
 * player of `alignment` — resources may never be stored at the site by that
 * player. The rule's optional `when` condition is evaluated against
 * `{ player: { alignment } }`; absent `when`, the ban is unconditional
 * (Geann a-Lisch le-374: "Resources may never be stored at this site").
 * Barad-dûr declares `when: { "player.alignment": "balrog" }` for the MEBA
 * clause "A Balrog player may not store anything at Barad-dûr".
 */
export function siteForbidsStorage(siteDef: SiteCard, alignment: Alignment): boolean {
  return (siteDef.effects ?? []).some(e =>
    e.type === 'site-rule' && e.rule === 'no-storage'
    && (!e.when || matchesContext(e.when, { player: { alignment } })));
}

/**
 * True if the site is a **Darkhaven** [{DH}] — a Haven controlled by a minion
 * side (Ringwraith: Minas Morgul / Dol Guldur / Carn Dûm / Geann a-Lisch;
 * Balrog: Moria / The Under-gates), as opposed to a hero Haven or a
 * Fallen-wizard Wizardhaven. Every minion Haven carries a minion alignment, so
 * a Darkhaven is a `haven` site whose alignment is `ringwraith` or `balrog`.
 */
export function isDarkhavenSiteDef(siteDef: CardDefinition | undefined): boolean {
  if (!siteDef || !isSiteCard(siteDef)) return false;
  return siteDef.siteType === SiteType.Haven
    && (siteDef.alignment === 'ringwraith' || siteDef.alignment === 'balrog');
}

/**
 * CoE 2.II.3.1.R2 (rule 3.07): "Characters in a Ringwraith's company can only
 * be other Ringwraiths, unless at a Darkhaven." Returns true when the roster
 * `charInstIds` would mix at least one Ringwraith-race character with at least
 * one non-Ringwraith character — the composition the rule forbids anywhere but
 * a Darkhaven.
 *
 * Mirrors the shape of the race-mixing check of rule 3.25
 * (`wouldViolateRaceMixing` in `legal-actions/organization-companies.ts`):
 * callers apply it only to the roster a company would *end up with*, and only
 * away from a Darkhaven, so the two restrictions read the same way at every
 * call site.
 */
export function wouldViolateRingwraithComposition(
  state: GameState,
  charInstIds: readonly CardInstanceId[],
): boolean {
  let ringwraiths = 0;
  let others = 0;
  for (const id of charInstIds) {
    const defId = resolveInstanceId(state, id);
    const def = defId ? defById(state, defId) : undefined;
    if (!def || !isCharacterCard(def)) continue;
    if (def.race === Race.Ringwraith) ringwraiths++;
    else others++;
  }
  return ringwraiths > 0 && others > 0;
}

/**
 * Build the condition-matcher context describing a prospective CvCC attack:
 * `{ attacker: { alignment, isMinion, hasRingwraith }, defender: { … } }`.
 * Shared by `cvcc-attack-permission` (extra permission grants) and the
 * `deny-company-attack` site-rule (site-based prohibitions).
 */
function buildCvCCContext(
  state: GameState,
  attacker: PlayerState,
  attackerCompany: Company,
  defender: PlayerState,
  defenderCompany: Company,
): Record<string, unknown> {
  return {
    attacker: {
      alignment: attacker.alignment,
      isMinion: isMinionAlignment(attacker.alignment),
      hasRingwraith: companyHasRingwraith(state, attacker, attackerCompany),
    },
    defender: {
      alignment: defender.alignment,
      isMinion: isMinionAlignment(defender.alignment),
      hasRingwraith: companyHasRingwraith(state, defender, defenderCompany),
    },
  };
}

/**
 * Whether an in-play permanent-event grants an *extra* CvCC attack permission
 * (beyond {@link canAttackAlignment}) for this specific attacker→defender pair.
 *
 * Scans every in-play permanent-event on both players' `cardsInPlay` for a
 * `cvcc-attack-permission` effect and, for each, matches its optional `when`
 * against a context describing both companies:
 * `{ attacker: { alignment, isMinion, hasRingwraith }, defender: { … } }`.
 * Returns true as soon as one permission matches. Backs Prone to Violence
 * (ba-42): "Any minion company without a Ringwraith may attack another minion
 * company without a Ringwraith."
 */
export function cvccAttackPermitted(
  state: GameState,
  attacker: PlayerState,
  attackerCompany: Company,
  defender: PlayerState,
  defenderCompany: Company,
): boolean {
  const ctx = buildCvCCContext(state, attacker, attackerCompany, defender, defenderCompany);
  for (const { card, def, effect } of inPlayEffects(state, 'cvcc-attack-permission')) {
    if (effect.when && !matchesCondition(effect.when, ctx)) continue;
    logDetail(`CvCC attack permitted by ${def.name ?? (card.definitionId as string)}: ${attacker.alignment} ${attackerCompany.id} → ${defender.alignment} ${defenderCompany.id}`);
    return true;
  }
  return false;
}

/**
 * Whether a `deny-company-attack` site-rule forbids this CvCC attack.
 *
 * CvCC requires both companies at the same location, but each player holds his
 * own version of the site card (hero/minion twins share a name), so the rule is
 * looked up on **both** companies' current site definitions. Each rule's
 * optional `when` is matched against the shared CvCC context
 * (`{ attacker, defender }` — see {@link cvccAttackPermitted}); a match denies
 * the attack outright (site prohibitions beat `cvcc-attack-permission` grants).
 * Backs Rivendell (as-160): "A minion company may not attack another company
 * at this site."
 *
 * Also denies the attack when the defending company sits at a site carrying a
 * `cancel-attacks-at-site` flag owned by the defender — Chambers in the Royal
 * Court (wh-97) / Hidden Haven (wh-75): "If one of your companies is at this
 * site, all attacks against it are canceled." A CvCC attack is an attack
 * (CoE 3.V), so it would be canceled immediately; the engine simply never
 * lets it be declared.
 */
export function siteDeniesCompanyAttack(
  state: GameState,
  attacker: PlayerState,
  attackerCompany: Company,
  defender: PlayerState,
  defenderCompany: Company,
): boolean {
  const defenderSiteDefId = defenderCompany.currentSite?.definitionId;
  if (hasSiteFlagForPlayer(state.activeConstraints, 'cancel-attacks-at-site', defenderSiteDefId, defender.id)) {
    logDetail(`CvCC attack denied: attacks against ${defenderCompany.id} are canceled at its site (cancel-attacks-at-site)`);
    return true;
  }
  const ctx = buildCvCCContext(state, attacker, attackerCompany, defender, defenderCompany);
  const siteDefIds = [attackerCompany.currentSite?.definitionId, defenderCompany.currentSite?.definitionId];
  for (const siteDefId of siteDefIds) {
    if (!siteDefId) continue;
    const siteDef = defById(state, siteDefId);
    if (!siteDef || !isSiteCard(siteDef)) continue;
    for (const eff of siteDef.effects ?? []) {
      if (eff.type !== 'site-rule' || eff.rule !== 'deny-company-attack') continue;
      if (eff.when && !matchesCondition(eff.when, ctx)) continue;
      logDetail(`CvCC attack denied by site-rule on ${siteDef.name}: ${attacker.alignment} ${attackerCompany.id} → ${defender.alignment} ${defenderCompany.id}`);
      return true;
    }
  }
  return false;
}

/**
 * Whether a `deny-company-move` site-rule on `siteDef` forbids `company` from
 * declaring movement to that site. The rule's optional `when` is matched
 * against `{ company: { hasRingwraith } }`. Backs Rivendell (as-160):
 * "A Ringwraith may not move to this site."
 */
export function siteDeniesCompanyMove(
  state: GameState,
  player: PlayerState,
  company: Company,
  siteDef: SiteCard,
): boolean {
  for (const eff of siteDef.effects ?? []) {
    if (eff.type !== 'site-rule' || eff.rule !== 'deny-company-move') continue;
    const ctx = { company: { hasRingwraith: companyHasRingwraith(state, player, company) } };
    if (eff.when && !matchesCondition(eff.when, ctx)) continue;
    logDetail(`Movement to ${siteDef.name} denied for company ${company.id as string} by deny-company-move site-rule`);
    return true;
  }
  // bearer-site-movement-restriction (Sack Over the Head as-99: "Target Troll
  // cannot move to a Darkhaven"): a card attached to (or carried by) one of
  // the company's characters forbids destinations of the listed site types.
  for (const charId of company.characters) {
    const sources = [
      ...player.cardsInPlay.filter(c => c.attachedTo === charId && c.setAsideHost === undefined),
      ...(player.characters[charId]?.items ?? []),
    ];
    for (const src of sources) {
      const eff = findCardEffect(defById(state, src.definitionId), 'bearer-site-movement-restriction');
      if (!eff || !eff.siteTypes.includes(siteDef.siteType as string)) continue;
      logDetail(`Movement to ${siteDef.name} (${siteDef.siteType}) denied for company ${company.id as string}: ${charId as string} bears ${defById(state, src.definitionId)?.name ?? src.definitionId as string}`);
      return true;
    }
  }
  return false;
}

/**
 * Every `fw-site-alignment-restriction` effect currently in play, game-wide —
 * carried either by a general permanent event (`cardsInPlay`, e.g. Heart Grown
 * Cold wh-21) or by a hazard permanent-event attached to a character
 * (`character.hazards[]`, e.g. Cast from the Order wh-15, which is "playable on
 * a Fallen-wizard" and so lands on its bearer rather than in `cardsInPlay`).
 * Paired with the owning definition so callers can name the source card in logs.
 */
function collectInPlayFwSiteAlignmentRestrictions(
  state: GameState,
): { def: CardDefinition; eff: FwSiteAlignmentRestrictionEffect }[] {
  const found: { def: CardDefinition; eff: FwSiteAlignmentRestrictionEffect }[] = [];
  const collect = (definitionId: CardDefinitionId): void => {
    const def = defById(state, definitionId);
    if (!def) return;
    for (const eff of getCardEffects(def)) {
      if (eff.type !== 'fw-site-alignment-restriction') continue;
      found.push({ def, eff });
    }
  };
  for (const other of state.players) {
    for (const card of other.cardsInPlay) collect(card.definitionId);
    for (const [, char] of characterEntries(other)) {
      for (const hazard of char.hazards) collect(hazard.definitionId);
    }
  }
  return found;
}

/**
 * Whether an in-play `fw-site-alignment-restriction` bars the Fallen-wizard
 * `player` from using `siteDef` — i.e. forces him to use the *other* alignment's
 * version of that location.
 *
 * A Fallen-wizard's location deck may hold both the hero and the minion card for
 * the same place (CoE rule 1.28), and the two play differently (hero Lórien is a
 * Haven, minion Lórien is a Free-hold). Heart Grown Cold (wh-21) takes the choice
 * away: while it is in play the Fallen-wizard must use the minion card for hero
 * Havens, and — as his stage points grow — for Free-holds and Border-holds too.
 *
 * The restriction is game-wide (either player may have the card in play) and is
 * evaluated per Fallen-wizard player: each effect's optional `when` is matched
 * against `{ player: { alignment, stagePoints } }`, so stage-point clauses key
 * off the restricted player, not the card's controller.
 *
 * A `fallen-wizard-site` (any Wizardhaven) counts as *both* a hero and a minion
 * site (MEWH §10) and is therefore never barred; only `hero-site` and
 * `minion-site` cards can be.
 */
export function fwSiteVersionForbidden(
  state: GameState,
  player: PlayerState,
  siteDef: SiteCard,
): boolean {
  if (player.alignment !== 'fallen-wizard') return false;
  if (siteDef.cardType !== 'hero-site' && siteDef.cardType !== 'minion-site') return false;

  const ctx = { player: { alignment: player.alignment, stagePoints: player.stagePoints } };
  for (const { def, eff } of collectInPlayFwSiteAlignmentRestrictions(state)) {
    // The barred version is the opposite of the one the card demands.
    const barredCardType = eff.require === 'minion' ? 'hero-site' : 'minion-site';
    if (siteDef.cardType !== barredCardType) continue;
    if (!eff.siteTypes.includes(siteDef.siteType)) continue;
    if (eff.when && !matchesCondition(eff.when, ctx)) {
      logDetail(`${def.name}: ${siteDef.name} (${siteDef.siteType}) not locked for ${player.id as string} — condition not met (${player.stagePoints} stage points)`);
      continue;
    }
    logDetail(`${def.name}: Fallen-wizard ${player.id as string} must use the ${eff.require} version of ${siteDef.name} — the ${siteDef.cardType} card (${siteDef.siteType}) is unusable`);
    return true;
  }
  return false;
}

/**
 * Whether an in-play `fw-site-alignment-restriction` currently *governs* which
 * version of `siteDef`'s location the Fallen-wizard `player` may use — i.e.
 * some effect names this site's printed type and its optional `when` holds.
 *
 * A governing card overrides the default covert/overt site-usage rule
 * ({@link fwSiteUsageForbidden}): Heart Grown Cold (wh-21) tells a Fallen-wizard
 * to use *minion* cards for hero Havens, which a covert company could never do
 * under 2.II.7.F1 alone. Per CoE 10.28 the card effect wins over the rule it
 * contradicts, so the general rule steps aside wherever a card has spoken.
 * Which of the two versions is barred stays {@link fwSiteVersionForbidden}'s
 * job — this predicate only answers "is a card deciding this location?".
 *
 * A restriction names a *location* by the printed type of one of its versions,
 * so the other version answers to it too: Heart Grown Cold locks "hero Havens",
 * and the minion card it thereby demands for Rivendell is a Free-hold. Hence the
 * fall-back scan over the other printings of the same location. The card pool is
 * only searched once a restriction is actually in play, which is the rare case.
 */
function fwCardRestrictionGoverns(
  state: GameState,
  player: PlayerState,
  siteDef: SiteCard,
): boolean {
  const ctx = { player: { alignment: player.alignment, stagePoints: player.stagePoints } };
  const governed = new Set<string>();
  for (const { eff } of collectInPlayFwSiteAlignmentRestrictions(state)) {
    if (eff.when && !matchesCondition(eff.when, ctx)) continue;
    for (const siteType of eff.siteTypes) governed.add(siteType);
  }
  if (governed.size === 0) return false;
  if (governed.has(siteDef.siteType)) return true;
  for (const other of Object.values(state.cardPool)) {
    if (other.id === siteDef.id) continue;
    if (!isSiteCard(other) || other.name !== siteDef.name) continue;
    if (other.cardType !== 'hero-site' && other.cardType !== 'minion-site') continue;
    if (governed.has(other.siteType)) return true;
  }
  return false;
}

/**
 * CoE 2.II.7.F2: the version of a location a Fallen-wizard has already
 * committed to — the `hero-site` / `minion-site` card type of a site card of
 * that name he has in play (any company's current or declared destination site)
 * or in his site discard pile. Returns `undefined` while he is still free to
 * choose.
 *
 * Locations are matched by printed name because the hero and minion cards for
 * one place are distinct definitions (hero Rivendell tw-421 vs minion Rivendell
 * as-160). A Wizardhaven (`fallen-wizard-site`) counts as both alignments
 * (MEWH §10) and therefore never commits the player to either version.
 */
export function fwCommittedSiteVersion(
  state: GameState,
  player: PlayerState,
  siteName: string,
): 'hero-site' | 'minion-site' | undefined {
  const versionOf = (defId: CardDefinitionId | undefined): 'hero-site' | 'minion-site' | undefined => {
    if (defId === undefined) return undefined;
    const def = defById(state, defId);
    if (!def || !isSiteCard(def) || def.name !== siteName) return undefined;
    if (def.cardType !== 'hero-site' && def.cardType !== 'minion-site') return undefined;
    return def.cardType;
  };
  for (const company of player.companies) {
    const inPlay = versionOf(company.currentSite?.definitionId)
      ?? versionOf(company.destinationSite?.definitionId);
    if (inPlay) return inPlay;
  }
  for (const card of player.siteDiscardPile) {
    const discarded = versionOf(card.definitionId);
    if (discarded) return discarded;
  }
  return undefined;
}

/**
 * Whether CoE rule 2.II.7.F1/F2 bars the Fallen-wizard `player`'s `company`
 * from using `siteDef` as a destination.
 *
 * A Fallen-wizard's location deck mixes hero, minion and Fallen-wizard site
 * cards (CoE 1.28), so most places are in it twice. Two rules narrow the choice:
 *
 * - **F2** — once he has used one version of a location (it is in play under one
 *   of his companies, is a declared destination, or has been discarded to his
 *   site discard pile) he is committed to that version for the rest of the game.
 * - **F1** — otherwise the choice follows the moving company's covert/overt
 *   status ({@link isCovertCompany}). Ruins & Lairs (which is what Isengard and
 *   The White Towers are printed as outside their Wizardhaven versions) stay
 *   free either way. A **covert** company may only use hero cards. An **overt**
 *   company must use the minion card for Border-holds and Free-holds — and so
 *   for the places that are Havens for a Wizard, whose minion card is a
 *   Free-hold — and the hero card for Shadow-holds and Dark-holds, and so for
 *   the places that are Darkhavens for a Ringwraith, whose hero card is a
 *   Dark-hold. A `haven`-typed hero or minion card is therefore always the wrong
 *   version for an overt company; his havens are the Wizardhavens instead.
 *
 * Wizardhavens (`fallen-wizard-site`) are exempt throughout — they count as both
 * a hero and a minion site (MEWH §10). A card that dictates which version to use
 * (Heart Grown Cold wh-21) overrides F1 for the site types it names; see
 * {@link fwCardRestrictionGoverns}.
 */
export function fwSiteUsageForbidden(
  state: GameState,
  player: PlayerState,
  company: Company,
  siteDef: SiteCard,
): boolean {
  if (player.alignment !== 'fallen-wizard') return false;
  if (siteDef.cardType !== 'hero-site' && siteDef.cardType !== 'minion-site') return false;

  // 2.II.7.F2 — already committed to the other version of this location.
  const committed = fwCommittedSiteVersion(state, player, siteDef.name);
  if (committed !== undefined && committed !== siteDef.cardType) {
    logDetail(`Rule 2.II.7.F2: Fallen-wizard ${player.id as string} already uses the ${committed} version of ${siteDef.name} — the ${siteDef.cardType} card is unusable`);
    return true;
  }

  // 2.II.7.F1 — Ruins & Lairs may be used in either version.
  if (siteDef.siteType === SiteType.RuinsAndLairs) return false;

  // A card effect naming this site type decides the version instead (CoE 10.28).
  if (fwCardRestrictionGoverns(state, player, siteDef)) return false;

  const covert = isCovertCompany(company, player, state);
  // The version an overt company must use for this site type; `undefined` when
  // neither version of a `haven`-typed card is the right one for an overt
  // company (a Wizard Haven's minion card is a Free-hold, a Ringwraith
  // Darkhaven's hero card is a Dark-hold — the haven card is never it).
  const overtRequires: 'hero-site' | 'minion-site' | undefined =
    siteDef.siteType === SiteType.BorderHold || siteDef.siteType === SiteType.FreeHold
      ? 'minion-site'
      : siteDef.siteType === SiteType.ShadowHold || siteDef.siteType === SiteType.DarkHold
        ? 'hero-site'
        : undefined;
  const required = covert ? 'hero-site' : overtRequires;
  if (required === siteDef.cardType) return false;

  logDetail(`Rule 2.II.7.F1: ${covert ? 'covert' : 'overt'} Fallen-wizard company ${company.id as string} cannot use the ${siteDef.cardType} card for ${siteDef.name} (${siteDef.siteType}) — ${required === undefined ? 'neither version is usable' : `the ${required} card is required`}`);
  return true;
}

/**
 * Whether an opponent's in-play `deny-opponent-wizardhaven` effect bars
 * `player` from using the Wizardhaven (`fallen-wizard-site`) card `siteDef`.
 *
 * The Fortress of Isen (wh-68) / Fortress of the Towers (wh-69): "Other
 * Fallen-wizards may not use the Wizardhaven [{H}] card for Isengard." Only
 * cards controlled by *another* player count — the controller keeps using
 * their own Wizardhaven — and only the Wizardhaven printing of the named
 * location is barred.
 */
export function wizardhavenUseDenied(
  state: GameState,
  player: PlayerState,
  siteDef: SiteCard,
): boolean {
  if (siteDef.cardType !== 'fallen-wizard-site') return false;
  for (const other of state.players) {
    if (other.id === player.id) continue;
    for (const card of other.cardsInPlay) {
      const def = defById(state, card.definitionId);
      if (!def) continue;
      for (const eff of getCardEffects(def)) {
        if (eff.type !== 'deny-opponent-wizardhaven' || eff.site !== siteDef.name) continue;
        logDetail(`${def.name} (${other.id as string}): ${player.id as string} may not use the Wizardhaven card for ${siteDef.name}`);
        return true;
      }
    }
  }
  return false;
}

/**
 * The result of a corruption check on a character, before any cards are moved.
 *
 * - `success` — the roll exceeded the corruption point total; nothing happens.
 * - `tap-success` — a roll of CP or CP-1 on a character resolved as a *minion*
 *   (a minion character or the Fallen-wizard avatar): the character taps and the
 *   check is **considered successful** (so a store/transfer it gated still
 *   succeeds). CoE 7.1.
 * - `discard` — a roll of CP or CP-1 on a hero character: it is discarded.
 * - `eliminate` — a roll of CP or CP-1 on a Wizard avatar, or any roll two or
 *   more below CP on any character: the character is eliminated.
 */
export type CorruptionOutcome = 'success' | 'tap-success' | 'discard' | 'eliminate';

/** True when `charDef` is the Wizard avatar (eliminated on any failed check, CoE 10.01). */
function isWizardAvatarChar(charDef: CardDefinition | undefined): boolean {
  return !!charDef && isCharacterCard(charDef) && isAvatarCharacter(charDef)
    && charDef.alignment === 'wizard';
}

/**
 * The race value to use when matching a character against card-text race
 * filters. Per CoE glossary rule g.wiz.F1, card text that refers to a
 * Fallen-wizard player's "Wizard" is treated as referring to that player's
 * Fallen-wizard avatar — so a Fallen-wizard avatar must match *both* a
 * `wizard` filter (Alone and Unadvised as-24's "non-Wizard, non-Ringwraith
 * character") and a literal `fallen-wizard` filter (Fool's Bane wh-19's
 * "playable on a Fallen-wizard"). Returned as a two-element array so the
 * condition matcher's array semantics (`$includes`/`$ne` against any
 * element) satisfy both kinds of filter at once; every other character
 * returns its single actual race unchanged.
 */
export function raceForCardTextFilter(charDef: CardDefinition | undefined): Race | Race[] | undefined {
  if (!charDef || !isCharacterCard(charDef)) return undefined;
  if (charDef.race === Race.FallenWizard && isAvatarCharacter(charDef)) return [Race.FallenWizard, Race.Wizard];
  return charDef.race;
}

/**
 * Whether a character satisfies a card's `requiredRace` active condition
 * (e.g. Vanishment tw-356 "Wizard only"). Uses {@link raceForCardTextFilter}
 * so a Fallen-wizard avatar satisfies a `wizard` requirement (CoE g.wiz.F1).
 */
export function characterHasRequiredRace(charDef: CardDefinition | undefined, requiredRace: Race): boolean {
  const race = raceForCardTextFilter(charDef);
  if (race === undefined) return false;
  return Array.isArray(race) ? race.includes(requiredRace) : race === requiredRace;
}

/**
 * Whether a character resolves corruption checks as a *minion* — i.e. taps (and
 * the check is considered successful) on a roll of CP or CP-1 rather than being
 * discarded/eliminated (CoE 7.1, 7.1.F1).
 *
 * - The **Fallen-wizard avatar** always taps like a minion.
 * - For a **Fallen-wizard** player, only **Orc/Troll** characters are minions;
 *   all his other characters are treated as hero characters (MEWH "all of your
 *   non-Orc/Troll characters are considered hero characters"), so a minion-typed
 *   Man he controls still resolves as a hero.
 * - For **Ringwraith/Balrog** players, any **minion-character** card is a minion.
 */
function isCorruptionMinionMode(
  charDef: CardDefinition | undefined,
  ownerAlignment: Alignment,
): boolean {
  if (!charDef || !isCharacterCard(charDef)) return false;
  if (isAvatarCharacter(charDef) && charDef.alignment === 'fallen-wizard') return true;
  if (ownerAlignment === 'fallen-wizard') {
    return charDef.race === Race.Orc || charDef.race === Race.Troll;
  }
  return charDef.cardType === 'minion-character';
}

/**
 * Classifies the outcome of a corruption check from the modified roll `total`,
 * the corruption point total `cp`, the character definition, and the alignment
 * of the player who controls it. Implements CoE 7.1 (with the MEWH minion/
 * Fallen-wizard tap rule and 7.1.F1 Orc/Troll handling). Pure — moves no cards.
 */
export function classifyCorruptionOutcome(
  charDef: CardDefinition | undefined,
  ownerAlignment: Alignment,
  total: number,
  cp: number,
): CorruptionOutcome {
  if (total > cp) return 'success';
  if (total >= cp - 1) {
    // Roll of CP or CP-1: alignment/type dependent.
    if (isCorruptionMinionMode(charDef, ownerAlignment)) return 'tap-success';
    if (isWizardAvatarChar(charDef)) return 'eliminate';
    return 'discard';
  }
  // Two or more below CP: eliminated regardless of alignment.
  return 'eliminate';
}

/**
 * Returns the `leader-control` effect on a faction definition, or `undefined`.
 * Carried by LE "Orcs of Udûn"-style factions (le-262, le-275, le-279, le-281,
 * le-282, le-291) that an Orc or Troll leader may place under their control.
 */
export function getLeaderControlEffect(
  def: CardDefinition | null | undefined,
): import('../types/effects.js').LeaderControlEffect | undefined {
  return findCardEffect(def, 'leader-control');
}

/**
 * True when `charDef` is eligible to take `factionDef` under its control:
 * the faction carries a `leader-control` effect and the character's race is in
 * the effect's `races` list and it carries the required keyword (e.g. an Orc or
 * Troll leader). Shared by the legal-action generator (which offers the control
 * variant) and the influence resolver (which validates it on success).
 */
export function leaderControlEligibility(
  factionDef: CardDefinition | null | undefined,
  charDef: CardDefinition | null | undefined,
): boolean {
  const effect = getLeaderControlEffect(factionDef);
  if (!effect || !charDef || !isCharacterCard(charDef)) return false;
  const raceOk = effect.races.includes(charDef.race);
  const keywordOk = (charDef.keywords ?? []).includes(effect.requiresKeyword as never);
  return raceOk && keywordOk;
}

/**
 * Returns the first `event-maintenance` effect on the card, or `undefined` if
 * none exists. Centralizes the recurring pattern of iterating a card's effects
 * to find the maintenance trigger, used both when computing available legal
 * actions and when validating the chosen payment.
 */
export function findEventMaintenanceEffect(
  def: CardDefinition | null | undefined,
): EventMaintenanceEffect | undefined {
  return findCardEffect(def, 'event-maintenance');
}

/**
 * Returns the card's `duplication-limit` effect for the given {@link
 * DuplicationLimitEffect.scope}, or `undefined` if none matches. Centralizes
 * the recurring `effects.find(...)` type-guard used across the legal-action
 * handlers to enforce per-scope copy limits (e.g. one per turn, one per
 * company, one per active check).
 */
export function findDuplicationLimitEffect(
  def: CardDefinition | null | undefined,
  scope: DuplicationLimitEffect['scope'],
): DuplicationLimitEffect | undefined {
  return getCardEffects(def).find(
    (e): e is DuplicationLimitEffect => e.type === 'duplication-limit' && e.scope === scope,
  );
}

/**
 * True if the player has already drafted as many copies of Stage resource
 * `defId` as its player-scoped `duplication-limit` allows ("Cannot be duplicated
 * by a given player" — Bad Company wh-63, Open to the Summons wh-46). Every
 * drafted Stage resource ends up in that player's play area (CoE 1.9.F4), so the
 * in-play duplication cap must already hold at draft time. Cards with no
 * player-scoped limit are never blocked.
 */
export function stageResourceDuplicationLimitReached(
  state: GameState,
  draft: { readonly draftedStageResources: readonly { readonly definitionId: CardDefinitionId }[] },
  defId: CardDefinitionId,
): boolean {
  const limit = findDuplicationLimitEffect(defById(state, defId), 'player');
  if (!limit) return false;
  const drafted = draft.draftedStageResources.filter(c => c.definitionId === defId).length;
  return drafted >= limit.max;
}

/**
 * True if a Fallen-wizard's draft pool still holds at least one Stage
 * resource that is currently a legal pick (CoE 1.9.F4: "A Fallen-wizard
 * player must also attempt to draft the Stage resource(s) in their pool
 * simultaneously with their characters"). While this holds, the Fallen-wizard
 * may not call `draft-stop` — they must draft the resource (or wait until it
 * becomes illegal, e.g. a duplication limit) before stopping. Mirrors the
 * per-card evaluation in `legal-actions/draft.ts` so the reducer's
 * `draft-stop` guard and the legal-action offer never diverge.
 */
export function fwHasViableStageResourcePick(
  state: GameState,
  draft: {
    readonly pool: readonly { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId }[];
    readonly draftedStageResources: readonly { readonly definitionId: CardDefinitionId }[];
  },
): boolean {
  return draft.pool.some(card => {
    const def = defById(state, card.definitionId);
    if (!isStageResourceCard(def)) return false;
    const context = {
      card: {
        name: def?.name ?? (card.instanceId as string),
        isStageResource: true,
        isAgentSummonsEnabler: hasAgentSummonsEffect(def),
      },
      ctx: {
        isFallenWizard: true,
        isRingwraith: false,
        duplicationLimitReached: stageResourceDuplicationLimitReached(state, draft, card.definitionId),
      },
    };
    return evaluateRules(STAGE_RESOURCE_DRAFT_RULES, context) === undefined;
  });
}

/**
 * Returns the card's `play-condition` effect for the given {@link
 * PlayConditionEffect.requires}, or `undefined` if none matches. Centralizes
 * the recurring `effects.find(...)` type-guard used across the legal-action
 * handlers to gate playability on a specific prerequisite kind (site type,
 * card-not-in-play, player state, etc.).
 */
export function findPlayConditionEffect(
  def: CardDefinition | null | undefined,
  requires: PlayConditionEffect['requires'],
): PlayConditionEffect | undefined {
  return getCardEffects(def).find(
    (e): e is PlayConditionEffect => e.type === 'play-condition' && e.requires === requires,
  );
}

/**
 * Recursively collects the resource subtypes a `Condition` requires via a
 * `playableResources: { $includes: <subtype> }` clause — the shape a
 * `play-target` site filter uses to say "at a site where X is playable"
 * (When I Know Anything td-166, Andúril tw-192, …). Only descends into
 * `$and`: an `$or` branch means the resource is merely one of several
 * acceptable options, not a hard requirement, so it does not count.
 */
function siteFilterRequiredResources(filter: Condition): string[] {
  const isAnd = (c: Condition): c is { $and: readonly Condition[] } => '$and' in c;
  if (isAnd(filter)) return filter.$and.flatMap(siteFilterRequiredResources);
  if ('$or' in filter || '$not' in filter) return [];
  const includes = (filter as { playableResources?: { $includes?: string } }).playableResources;
  return typeof includes?.$includes === 'string' ? [includes.$includes] : [];
}

/**
 * The resource subtype(s) a permanent-event "requires a site where X is
 * playable" to be played — from either a `play-condition` with
 * `requires: 'site-has-resource'` (the DSL shape organization/short-events
 * use) or a `play-target` effect targeting `site` with a `playableResources`
 * filter (the shape actual in-play permanent-events use, e.g. td-166). Used
 * both by the `permanent-event-mp` MP override (Man of Skill wh-119) and by
 * the `stored-permanent-event` hazard play-target (Which Might Be Lies
 * dm-100) to recognize "a permanent-event that required an X site to be
 * played" regardless of which of the two DSL shapes the card used.
 */
export function permanentEventSiteResourceSubtypes(def: CardDefinition): string[] {
  if ((def as { eventType?: string }).eventType !== 'permanent') return [];
  const siteHasResource = findPlayConditionEffect(def, 'site-has-resource');
  if (siteHasResource?.subtype) return [siteHasResource.subtype];
  const sitePlayTarget = getCardEffects(def).find(
    (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'site',
  );
  return sitePlayTarget?.filter ? siteFilterRequiredResources(sitePlayTarget.filter) : [];
}

/**
 * Number of cards in {@link GameState.activePlayer}'s play deck. Backs the
 * `play-condition` `requires: 'active-player-deck-size'` gate (Great Secrets
 * Buried There, dm-63) — see {@link PlayConditionEffect.minDeckSize} for why
 * the active player is always the correct party to check.
 */
export function activePlayerDeckSize(state: GameState): number {
  return state.players.find(p => p.id === state.activePlayer)?.playDeck.length ?? 0;
}

/**
 * Number of cards in `playerId`'s own play deck. Backs the `play-condition`
 * `requires: 'card-player-deck-size'` gate (Long Dark Reach, dm-70: "if you
 * have at least ten cards in your play deck") — unlike
 * {@link activePlayerDeckSize}, which always checks the *active* (moving)
 * player regardless of who is playing the card, this checks whichever player
 * is actually declaring the play. For a hazard short-event that is the hazard
 * player, not the active player, so the two helpers diverge whenever "you" in
 * the card text refers to the card-player rather than "your opponent".
 */
export function cardPlayerDeckSize(state: GameState, playerId: PlayerId): number {
  return state.players[getPlayerIndex(state, playerId)]?.playDeck.length ?? 0;
}

/**
 * Records on the current {@link SitePhaseState} that `company` has, this site
 * phase, successfully freed characters taken prisoner (CoE 8.36 rescue, or a
 * kept Rescue Prisoners tw-315). Exposed to `when` clauses as
 * `company.prisonersRescuedThisSitePhase`; any site restriction belongs in the
 * card's own condition — e.g. Pass the Doors of Dol Guldur (dm-154) pairs it
 * with `site.name: "Dol Guldur"`.
 *
 * The flag lives on the per-company site-phase state that is rebuilt for each
 * company's site phase. A no-op outside the site phase, so callers can invoke
 * it unconditionally on any rescue path.
 */
export function markPrisonersRescued(
  state: GameState,
  company: Company | undefined,
): GameState {
  if (state.phaseState.phase !== Phase.Site) return state;
  logDetail(`Rescue: company ${company?.id as string ?? '?'} freed prisoners this site phase`);
  return {
    ...state,
    phaseState: { ...state.phaseState, prisonersRescuedThisSitePhase: true },
  };
}

/**
 * One card the playing company could discard to satisfy a
 * `discard-keyword-card` / `discard-named-card` play-condition.
 */
export interface DiscardCandidate {
  /** The instance that would be discarded — rides the play action's `discardCardInstanceId`. */
  readonly instanceId: CardInstanceId;
  /** Which zone it was found in, for logging. */
  readonly source: 'character-items' | 'cards-in-play' | 'kill-pile';
  /** The candidate's card name, for logging. */
  readonly name: string;
}

/**
 * Enumerates every card **the given company controls** that satisfies the
 * given predicate, scanning the zones named by a discard play-condition's
 * `sources`, so the player can choose which one to discard as the play cost.
 *
 * Zone semantics: `character-items` covers the items of the company's own
 * characters (permanent events played on a character live in
 * `character.items` too); `cards-in-play` covers bare company-bound permanent
 * events in `PlayerState.cardsInPlay`, scoped to entries bound to this very
 * company ("a card it controls"); `kill-pile` covers the marshalling point
 * pile — successfully stored items live there per CoE rule 2.II.4.1 (e.g. a
 * Sapling of the White Tree stored at Minas Tirith).
 */
function collectDiscardCandidates(
  state: GameState,
  player: PlayerState,
  company: Company,
  sources: NonNullable<PlayConditionEffect['sources']>,
  matchesDef: (def: CardDefinition) => boolean,
): DiscardCandidate[] {
  const candidates: DiscardCandidate[] = [];
  const check = (defId: CardDefinitionId): { ok: boolean; name: string } => {
    const def = defById(state, defId);
    return { ok: def != null && matchesDef(def), name: def?.name ?? (defId as string) };
  };
  for (const source of sources) {
    if (source === 'character-items') {
      for (const charId of company.characters) {
        const ch = player.characters[charId];
        if (!ch) continue;
        for (const item of ch.items) {
          const { ok, name } = check(item.definitionId);
          if (ok) candidates.push({ instanceId: item.instanceId, source, name });
        }
      }
    } else if (source === 'cards-in-play') {
      for (const card of player.cardsInPlay) {
        // "a card it controls" — only cards bound to this very company.
        if (card.companyId !== company.id) continue;
        const { ok, name } = check(card.definitionId);
        if (ok) candidates.push({ instanceId: card.instanceId, source, name });
      }
    } else {
      for (const card of player.killPile) {
        const { ok, name } = check(card.definitionId);
        if (ok) candidates.push({ instanceId: card.instanceId, source, name });
      }
    }
  }
  return candidates;
}

/**
 * Enumerates every card the given company controls that carries the keyword
 * named by a `discard-keyword-card` play-condition.
 *
 * Pass the Doors of Dol Guldur (dm-154): "Playable on a company if the company
 * discards (for no effect) a Stolen Knowledge card it controls." A Stolen
 * Knowledge card may be attached to one of the company's characters (Dark
 * Numbers dm-123, Knowledge of the Enemy dm-147) or be a bare company-bound
 * permanent event in `cardsInPlay` (another copy of dm-154 itself).
 *
 * Returns an empty list when the condition cannot be satisfied, in which case
 * the card is not playable.
 */
export function keywordDiscardCandidates(
  state: GameState,
  player: PlayerState,
  company: Company,
  condition: PlayConditionEffect,
): DiscardCandidate[] {
  const keyword = condition.cardKeyword;
  if (!keyword) return [];
  return collectDiscardCandidates(
    state, player, company, condition.sources ?? ['character-items'],
    def => ((def as { keywords?: readonly string[] }).keywords ?? []).includes(keyword),
  );
}

/**
 * Enumerates every card the given company controls (its characters' items and
 * the permanent events bound to it) that carries `keyword` — the cost of a
 * `grant-action` declaring `cost.discardCompanyKeywordCard` (Into the Smoking
 * Cone dm-146: "discard (for no effect) a Lost Knowledge card it controls").
 */
export function companyKeywordDiscardCandidates(
  state: GameState,
  player: PlayerState,
  company: Company,
  keyword: string,
): DiscardCandidate[] {
  return collectDiscardCandidates(
    state, player, company, ['character-items', 'cards-in-play'],
    def => ((def as { keywords?: readonly string[] }).keywords ?? []).includes(keyword),
  );
}

/**
 * Enumerates every card the given company controls with the exact name given
 * by a `discard-named-card` play-condition — the named sibling of
 * {@link keywordDiscardCandidates}.
 *
 * The White Tree (tw-348): "Playable only if you discard a Sapling of the
 * White Tree from your marshalling point pile or from a character's control
 * at Minas Tirith."
 *
 * Returns an empty list when the condition cannot be satisfied, in which case
 * the card is not playable.
 */
export function namedDiscardCandidates(
  state: GameState,
  player: PlayerState,
  company: Company,
  condition: PlayConditionEffect,
): DiscardCandidate[] {
  const cardName = condition.cardName;
  if (!cardName) return [];
  return collectDiscardCandidates(
    state, player, company, condition.sources ?? ['character-items'],
    def => def.name === cardName,
  );
}

/**
 * Enumerates every item borne by a character of the given company that
 * satisfies a `discard-company-item` play-condition's `itemFilter`, evaluated
 * against the item's printed `{ item: { name, subtype, marshallingPoints,
 * keywords } }`. Only real item cards count — resource events attached to a
 * character (e.g. a Stolen Knowledge card) also live in `character.items` but
 * are not items.
 *
 * Tower Raided (as-57): "if your company there: bears an item worth at least 2
 * marshalling points … discard the item."
 *
 * Returns an empty list when no item qualifies, in which case the card is not
 * playable.
 */
export function companyItemDiscardCandidates(
  state: GameState,
  player: PlayerState,
  company: Company,
  condition: PlayConditionEffect,
): DiscardCandidate[] {
  const candidates: DiscardCandidate[] = [];
  for (const charId of company.characters) {
    const ch = player.characters[charId];
    if (!ch) continue;
    for (const item of ch.items) {
      const def = defById(state, item.definitionId);
      if (!def || !isItemCard(def)) continue;
      const ctx = {
        item: {
          name: def.name,
          subtype: def.subtype,
          marshallingPoints: def.marshallingPoints,
          keywords: (def as { keywords?: readonly string[] }).keywords ?? [],
        },
      };
      if (condition.itemFilter && !matchesCondition(condition.itemFilter, ctx)) continue;
      candidates.push({ instanceId: item.instanceId, source: 'character-items', name: def.name });
    }
  }
  return candidates;
}

/**
 * Returns ALL of the card's `play-condition` effects for the given {@link
 * PlayConditionEffect.requires}. A card may carry the same prerequisite kind
 * more than once — Greater Half-orcs (wh-86) requires both "A Strident Spawn"
 * and "Half-orcs" in play via two `card-in-play` conditions — and every one of
 * them must hold, so callers gating on a repeatable prerequisite must iterate
 * this list rather than use {@link findPlayConditionEffect} (which silently
 * checks only the first).
 */
export function findPlayConditionEffects(
  def: CardDefinition | null | undefined,
  requires: PlayConditionEffect['requires'],
): PlayConditionEffect[] {
  return getCardEffects(def).filter(
    (e): e is PlayConditionEffect => e.type === 'play-condition' && e.requires === requires,
  );
}

/**
 * Returns the player's avatar character (wizard/ringwraith/fallen-wizard/balrog),
 * or `undefined` if the player has no avatar in play. Matches the first character
 * whose definition has `mind === null` and who is controlled under general
 * influence: a Ringwraith follower (an avatar card played under another
 * Ringwraith's control, CoE 2.II.2.1.R5) counts as an avatar card but does
 * not count as its player's avatar.
 */
export function findPlayerAvatar(
  state: GameState,
  player: { readonly characters: Readonly<Record<string, CharacterInPlay>> },
): CharacterInPlay | undefined {
  for (const char of Object.values(player.characters)) {
    if (char.controlledBy !== 'general') continue;
    const def = resolveDef(state, char.instanceId);
    if (isAvatarCharacter(def)) return char;
  }
  return undefined;
}

/**
 * True when the player counts as **Sauron** rather than a Ringwraith — i.e. they
 * have a bare permanent-event in `cardsInPlay` carrying a `play-as-sauron`
 * marker (The Lidless Eye le-203; its sibling manifestation Sauron ba-43).
 *
 * While this holds the player "is Sauron, not a Ringwraith": they may not reveal
 * a Ringwraith avatar nor play any Ringwraith follower. Detected by effect type
 * (not card id) so any future card carrying the marker works unchanged. Set-aside
 * hosts are skipped (their effects are dormant).
 */
export function playerPlaysAsSauron(
  state: GameState,
  player: { readonly cardsInPlay: readonly CardInPlay[] },
): boolean {
  for (const card of player.cardsInPlay) {
    if (card.setAsideHost !== undefined) continue;
    const def = defById(state, card.definitionId);
    if (hasCardEffect(def, 'play-as-sauron')) return true;
  }
  return false;
}

/**
 * True when the player's one-character-play-per-turn limit is lifted — i.e.
 * they have a bare permanent-event in `cardsInPlay` carrying a
 * `no-character-play-limit` marker (Sauron ba-43: "there is no limit to the
 * number of characters you may bring into play").
 *
 * Consumed by the `one-character-per-turn` gate in
 * `organization-characters.ts`, which is skipped entirely while this holds.
 * Detected by effect type (not card id) so any future card carrying the marker
 * works unchanged. Set-aside hosts are skipped (their effects are dormant).
 */
export function playerHasNoCharacterPlayLimit(
  state: GameState,
  player: { readonly cardsInPlay: readonly CardInPlay[] },
): boolean {
  for (const card of player.cardsInPlay) {
    if (card.setAsideHost !== undefined) continue;
    const def = defById(state, card.definitionId);
    if (hasCardEffect(def, 'no-character-play-limit')) return true;
  }
  return false;
}

/**
 * Keywords that mark a card as a *magic card* (a spell). Any of these on a
 * card's `keywords` list qualifies: the generic `spell` tag plus the three
 * casting classes. Backs Akhôrahil the Ringwraith's (le-51) magic-recycling
 * passive ({@link MagicDiscardToDeckEffect}).
 */
const MAGIC_CARD_KEYWORDS = ['spell', 'sorcery', 'spirit-magic', 'shadow-magic'] as const;

/**
 * True when `def` is a magic card — it carries any {@link MAGIC_CARD_KEYWORDS}.
 */
export function isMagicCard(def: CardDefinition | undefined): boolean {
  if (!def || !('keywords' in def) || !Array.isArray((def as { keywords?: readonly string[] }).keywords)) {
    return false;
  }
  const keywords = (def as { keywords: readonly string[] }).keywords;
  return MAGIC_CARD_KEYWORDS.some(k => keywords.includes(k));
}

/**
 * True when `playerIndex`'s revealed avatar in play carries a
 * `magic-discard-to-deck` passive (Akhôrahil the Ringwraith le-51). Such a
 * player recycles the magic cards they cast back into their play deck instead
 * of discarding them.
 */
export function playerRecyclesMagicToDeck(state: GameState, playerIndex: number): boolean {
  const avatar = findPlayerAvatar(state, state.players[playerIndex]);
  if (!avatar) return false;
  const def = resolveDef(state, avatar.instanceId);
  return hasCardEffect(def, 'magic-discard-to-deck');
}

/**
 * Dispose of a just-played event `card` for the player at `playerIndex`. By
 * default the card goes to that player's discard pile. But when the card is a
 * magic card ({@link isMagicCard}) and the player's revealed avatar carries the
 * `magic-discard-to-deck` passive ({@link playerRecyclesMagicToDeck}) — i.e.
 * Akhôrahil the Ringwraith (le-51) is their Ringwraith — the card is instead
 * shuffled back into their play deck and the deck reshuffled: "As your
 * Ringwraith, when a magic card used by him has to be discarded, return it to
 * the play deck and reshuffle."
 *
 * Callers pass the already-removed-from-hand event instance; this helper only
 * decides its destination (no card instance disappears: it lands in exactly one
 * of playDeck or discardPile).
 */
export function discardOrRecyclePlayedEvent(
  state: GameState,
  playerIndex: number,
  card: CardInstance,
): GameState {
  const def = defById(state, card.definitionId);
  if (isMagicCard(def) && playerRecyclesMagicToDeck(state, playerIndex)) {
    const player = state.players[playerIndex];
    const [shuffledDeck, nextRng] = shuffle([...player.playDeck, card], state.rng);
    logDetail(
      `${def && 'name' in def ? def.name : (card.definitionId as string)}: magic card returned to ${player.id as string}'s ` +
      `play deck and reshuffled (Akhôrahil the Ringwraith) instead of discarding`,
    );
    return {
      ...updatePlayer(state, playerIndex, p => ({ ...p, playDeck: shuffledDeck })),
      rng: nextRng,
    };
  }
  return updatePlayer(state, playerIndex, p => ({ ...p, discardPile: [...p.discardPile, card] }));
}

/**
 * The name of a player's Wizard avatar in play (e.g. "Radagast", "Gandalf"),
 * or `undefined` when no avatar is in play. Backs faction "Standard
 * Modifications: if <Wizard> is your Wizard (+N)" clauses — exposed on the
 * faction-influence resolver context as `controller.wizard` so a
 * `check-modifier` can gate on `{ "controller.wizard": "Radagast" }`
 * (Wild Hounds wh-40). The avatar is a company character, not a `cardsInPlay`
 * entry, so it is not reachable via `controller.inPlay`.
 */
export function playerWizardName(
  state: GameState,
  player: { readonly characters: Readonly<Record<string, CharacterInPlay>> },
): string | undefined {
  const avatar = findPlayerAvatar(state, player);
  if (!avatar) return undefined;
  const def = resolveDef(state, avatar.instanceId);
  return def && 'name' in def ? (def as { name: string }).name : undefined;
}

/**
 * Builds the base {@link ResolverContext} of a faction-influence check: the
 * check reason plus the faction being influenced (name, race, and the
 * flattened `playableAt` / `playableRegions` a DSL condition can gate on —
 * e.g. Lord of the Carrock as-14 race-gating a game-wide modifier, or Firiel
 * dm-10 keying on playable regions) and the `influenceTarget` root.
 *
 * Callers needing the influencer fold in `bearer` / `controller` on top
 * (spread this first). Also passed alone to `collectGlobalCheckModifier`,
 * which evaluates game-wide modifiers with no influencer in context.
 */
export function buildFactionCheckContext(state: GameState, def: FactionCard): ResolverContext {
  return {
    reason: 'faction-influence-check',
    faction: {
      name: def.name,
      race: def.race,
      playableAt: buildFactionPlayableAt(def),
      playableRegions: buildFactionPlayableRegions(state, def),
    },
    influenceTarget: buildInfluenceTargetContext(def, 'faction'),
  };
}

/**
 * Builds the `controller` sub-object of a faction-influence
 * {@link ResolverContext}: what the influencing player has in play, the races
 * of their factions already in play (Wain-easterlings le-141 "any *other*
 * Orc faction"), and their avatar's name — Fallen-wizard faction standards
 * (wh-37/38/40) condition their modifier on `controller.wizard`.
 */
export function buildFactionControllerContext(
  state: GameState,
  playerId: PlayerId,
): NonNullable<ResolverContext['controller']> {
  const player = playerById(state, playerId);
  return {
    inPlay: buildControllerInPlayNames(state, playerId),
    factionRaces: buildControllerFactionRaces(state, playerId),
    ...(player ? { wizard: playerWizardName(state, player) } : {}),
  };
}

/**
 * Returns the name of the Fallen-wizard a player counts "as" for the play of
 * Stage resources (CoE 2.2.F2), or `undefined` if the player has no such
 * identity. Used to evaluate the `player.avatar` predicate of "Playable if you
 * are Alatar, Pallando, or Saruman"-style Stage cards (The Fortress of Isen
 * wh-68, A Strident Spawn wh-61, etc.).
 *
 * Unlike {@link findPlayerAvatar}, this does **not** require the avatar
 * character to currently be in play. A Fallen-wizard declares their specific
 * avatar at the start of the game (CoE 1.8.F1, at least one copy must be in the
 * deck) and counts "as" that wizard for non-specific Stage resources from then
 * on. The identity is lost only when the avatar is *eliminated* (CoE 2.2.F2):
 * an eliminated avatar goes to the player's removed-from-play pile and the
 * player can never reveal another (CoE 2.2). Merely not having played the
 * avatar yet — or having it leave play without elimination — does not revoke
 * the identity.
 *
 * Resolution order:
 * - If the avatar character is in play, its name is returned (covers every
 *   alignment, preserving the in-play-avatar semantics for non-Fallen-wizards).
 * - Otherwise, for a Fallen-wizard whose avatar has not been eliminated, the
 *   declared avatar is read off the avatar card present elsewhere in the
 *   player's card pool (hand, play deck, discard pile, or sideboard).
 */
export function findFallenWizardAvatarName(
  state: GameState,
  player: PlayerState,
): string | undefined {
  const inPlay = findPlayerAvatar(state, player);
  if (inPlay) {
    const def = resolveDef(state, inPlay.instanceId);
    return def?.name;
  }
  if (player.alignment !== 'fallen-wizard') return undefined;
  // An eliminated avatar sits in the removed-from-play pile (CoE 2.2); once
  // eliminated the player no longer counts as that Fallen-wizard (CoE 2.2.F2).
  for (const card of player.outOfPlayPile) {
    if (isAvatarCharacter(defById(state, card.definitionId))) return undefined;
  }
  // The declared avatar persists in the player's deck/hand/discard/sideboard
  // even before it is first played (CoE 1.8.F1 guarantees at least one copy).
  for (const card of [...player.hand, ...player.playDeck, ...player.discardPile, ...player.sideboard]) {
    const def = defById(state, card.definitionId);
    if (isAvatarCharacter(def)) return def?.name;
  }
  return undefined;
}

/**
 * Iterates a player's characters-in-play, yielding each `[instanceId, char]`
 * pair with the key correctly typed as a {@link CardInstanceId}.
 *
 * The characters map is keyed by instance ID, but `Object.entries` types the
 * keys as plain `string`, forcing callers to cast each key back to a branded
 * `CardInstanceId`. This helper centralizes that cast so phase handlers can
 * iterate characters without per-call-site assertions.
 */
export function characterEntries(
  player: { readonly characters: Readonly<Record<string, CharacterInPlay>> },
): [CardInstanceId, CharacterInPlay][] {
  return Object.entries(player.characters) as [CardInstanceId, CharacterInPlay][];
}

/**
 * Returns the instance IDs of a player's characters-in-play, correctly typed
 * as {@link CardInstanceId}s rather than plain `string`s. See
 * {@link characterEntries} for why the cast is needed.
 */
export function characterIds(
  player: { readonly characters: Readonly<Record<string, CharacterInPlay>> },
): CardInstanceId[] {
  return Object.keys(player.characters) as CardInstanceId[];
}

/**
 * The company fields a `set-company-special-movement` apply writes: the mode
 * label plus the granting card's movement data (destination filter, named
 * crossing regions, site path, hazard-limit adjustment). Shared by the
 * grant-action (Gwaihir tw-251) and on-event (Eagle-mounts tw-220, Paths of
 * the Dead tw-302, Belegaer td-100) routes so both copy the same data.
 * Called without an apply it yields every field cleared, for the end-of-turn
 * reset.
 */
export function specialMovementCompanyFields(
  apply?: SetCompanySpecialMovementAction,
): Pick<Company, 'specialMovement' | 'specialMovementDestinationFilter' | 'crossingRegions' | 'crossingSitePath' | 'crossingHazardLimitDelta' | 'crossingHazardLimitFloor'> {
  return {
    specialMovement: apply?.specialMovement,
    specialMovementDestinationFilter: apply?.destinationFilter,
    crossingRegions: apply?.crossingRegions,
    crossingSitePath: apply?.crossingSitePath,
    crossingHazardLimitDelta: apply?.crossingHazardLimitDelta,
    crossingHazardLimitFloor: apply?.crossingHazardLimitFloor,
  };
}

/**
 * Shared implementation of the `force-check-all-in-play` sweep (Ren the
 * Unclean tw-83's short-event form, Mithril dm-173's `on-event` form): one
 * `corruption-check` pending resolution per character in play — both
 * players' — whose definition matches `fields.filter`, actor = the
 * character's controller.
 *
 * `firstPlayerId`'s checks are enqueued first; the other player's checks
 * carry `blockedBy` naming every first-player check ID, so `topResolutionFor`
 * hides them until that queue drains. `selectableOrder` marks every check;
 * `declarerMayTapSupport` / `declarerNoResourceAid` mark only `declarerId`'s
 * checks (`allowSupport` / `noResourceAid`). No-op unless `fields.check` is
 * `"corruption"`.
 */
export function enqueueCorruptionChecksAllInPlay(
  state: GameState,
  fields: ForceCheckAllInPlayFields,
  opts: {
    readonly source: CardInstanceId;
    readonly reason: string;
    readonly scope: ResolutionScope;
    readonly firstPlayerId: PlayerId;
    readonly declarerId: PlayerId;
  },
): GameState {
  if (fields.check !== 'corruption') return state;
  const ordered = [...state.players].sort((a, b) =>
    (a.id === opts.firstPlayerId ? 0 : 1) - (b.id === opts.firstPlayerId ? 0 : 1));
  let current = state;
  let firstCheckIds: ResolutionId[] = [];
  for (const player of ordered) {
    const isFirst = player.id === opts.firstPlayerId;
    const isDeclarer = player.id === opts.declarerId;
    for (const [charId, char] of characterEntries(player)) {
      if (fields.filter) {
        const charDef = defById(current, char.definitionId);
        if (!charDef || !isCharacterCard(charDef) || !matchesDefinition(charDef, fields.filter)) continue;
      }
      current = enqueueCorruptionCheck(current, {
        source: opts.source,
        actor: player.id,
        scope: opts.scope,
        characterId: charId,
        reason: opts.reason,
        modifier: fields.modifier ?? 0,
        possessions: characterPossessions(char),
        selectableOrder: fields.selectableOrder ? true : undefined,
        allowSupport: isDeclarer && fields.declarerMayTapSupport ? true : undefined,
        noResourceAid: isDeclarer && fields.declarerNoResourceAid ? true : undefined,
        blockedBy: !isFirst && firstCheckIds.length > 0 ? firstCheckIds : undefined,
      });
      const minted = current.pendingResolutions[current.pendingResolutions.length - 1];
      if (isFirst) firstCheckIds = [...firstCheckIds, minted.id];
      logDetail(`${opts.reason}: corruption check (${formatSignedNumber(fields.modifier ?? 0)}) enqueued for ${charId as string} (${player.name}${isFirst ? ' — checks first' : ' — waits for the other player'})`);
    }
  }
  return current;
}

/**
 * Returns the company that contains the given character, or `undefined` if no
 * company holds it. Centralizes the recurring `companies.find(c =>
 * c.characters.includes(charId))` lookup so phase handlers can locate a
 * character's company without repeating the membership predicate.
 */
export function findCharacterCompany(
  companies: readonly Company[],
  characterId: CardInstanceId,
): Company | undefined {
  return companies.find(c => c.characters.includes(characterId));
}

/**
 * Ioreth (td-93) / site-rule "healing-affects-all" (Rhosgobel tw-420, Old
 * Forest tw-417): a healing effect (wounded → well) that targeted a single
 * character extends to every other wounded character in the same company.
 * Shared by every apply path that can heal a targeted character — the
 * chain-entry play-option apply (And Forth He Hastened, Halfling Strength)
 * and the grant-action apply (Healing Herbs tw-255, Athelas tw-195, le-310)
 * both call this after writing the primary heal, so the extension can never
 * drift between the two mechanisms.
 *
 * `wasWounded`/`nowStatus` describe the primary target's transition — call
 * only when that transition was actually a heal (wounded → well).
 */
export function extendHealingToCompany(
  state: GameState,
  playerIndex: number,
  targetCharId: CardInstanceId,
  nowStatus: CardStatus,
): GameState {
  const player = state.players[playerIndex];
  const company = findCharacterCompany(player.companies, targetCharId);
  if (!company) return state;
  const hasCompanyFlag = company.characters.some(charId => {
    const ch = player.characters[charId];
    if (!ch) return false;
    const charDef = defById(state, ch.definitionId);
    return hasPlayFlag(charDef, 'healing-affects-all');
  });
  let hasSiteRule = false;
  if (company.currentSite) {
    const siteDef = defById(state, company.currentSite.definitionId);
    hasSiteRule = !!(siteDef && 'effects' in siteDef &&
      getCardEffects(siteDef).some(
        e => e.type === 'site-rule' && e.rule === 'healing-affects-all',
      ));
  }
  if (!hasCompanyFlag && !hasSiteRule) return state;
  const source = hasCompanyFlag ? 'play-flag' : 'site-rule';
  let current = state;
  for (const charId of company.characters) {
    if (charId === targetCharId) continue;
    const ch = current.players[playerIndex].characters[charId];
    if (ch && ch.status === CardStatus.Inverted) {
      // A bearer-cannot-untap lock still holds a healed character tapped.
      const healedTo = nowStatus === CardStatus.Untapped && characterHasCannotUntapConstraint(current, charId)
        ? CardStatus.Tapped
        : nowStatus;
      logDetail(`${source} healing-affects-all: extending heal to ${charId as string} (→ ${healedTo})`);
      current = updatePlayer(current, playerIndex, p =>
        updateCharacter(p, charId as string, c => ({ ...c, status: healedTo })));
    }
  }
  return current;
}

/**
 * The company bonus of a riddling attempt (Riddling Talk-style contests):
 * every sage and every Hobbit in the riddling character's company adds their
 * per-head bonus. Shared by the legal-action preview
 * (`legal-actions/pending.ts`) and the roll resolution
 * (`pending-reducers.ts`) so the `need` shown to the player can never drift
 * from the roll actually made.
 */
export function riddlingCompanyBonus(
  state: GameState,
  player: PlayerState,
  characterInstanceId: CardInstanceId,
  sageBonus: number,
  hobbitBonus: number,
): { sages: number; hobbits: number; bonus: number } {
  const company = findCharacterCompany(player.companies, characterInstanceId);
  let sages = 0;
  let hobbits = 0;
  if (company) {
    for (const charId of company.characters) {
      const c = player.characters[charId];
      if (!c) continue;
      const def = defById(state, c.definitionId);
      if (!isCharacterCard(def)) continue;
      if (def.skills.includes(Skill.Sage)) sages++;
      if (def.race === Race.Hobbit) hobbits++;
    }
  }
  return { sages, hobbits, bonus: sages * sageBonus + hobbits * hobbitBonus };
}

/**
 * Returns the company with the given id, or `undefined` if none matches.
 * Centralizes the ubiquitous `companies.find(c => c.id === companyId)` lookup
 * used across combat, organization, and pending-resolution handlers to locate a
 * company by its {@link CompanyId}.
 */
export function companyById(
  companies: readonly Company[],
  id: CompanyId,
): Company | undefined {
  return companies.find(c => c.id === id);
}

/**
 * {@link companyById} across every player's companies — for callers that hold
 * only a {@link CompanyId} (e.g. an active constraint's company target or an
 * attack's defending company) and do not know which player owns it.
 */
export function companyByIdInGame(
  state: GameState,
  id: CompanyId,
): Company | undefined {
  for (const player of state.players) {
    const company = companyById(player.companies, id);
    if (company) return company;
  }
  return undefined;
}

/**
 * Finds the player and company containing the given character across all players.
 *
 * Each character belongs to exactly one player's company. This helper replaces the
 * recurring nested-loop pattern that iterates `state.players` to find which player
 * and company a character belongs to — used in effect collection where we need to
 * walk the rest of the company's members.
 *
 * Returns `undefined` if the character is not currently in any company (e.g. it
 * has been eliminated or is between phase transitions).
 */
export function findPlayerAndCompany(
  state: GameState,
  characterId: CardInstanceId,
): { readonly player: PlayerState; readonly playerIndex: number; readonly company: Company } | undefined {
  for (let i = 0; i < state.players.length; i++) {
    const player = state.players[i];
    const company = findCharacterCompany(player.companies, characterId);
    if (company) return { player, playerIndex: i, company };
  }
  return undefined;
}

/**
 * Where a character currently stands, for location-gated rules worded "at a
 * site in <region>, or moving with <region> in his site path" (e.g. In the
 * Heart of his Realm dm-67). Two independent facts:
 *
 * - The **current** (arrived, or simply stationary) site's containing region
 *   — `regionType` / `regionName`, resolved via {@link siteRegionTypeOf} and
 *   the site definition's own `region` field. Always populated when the
 *   character's company has a `currentSite`, regardless of phase.
 * - The **transit** path — `pathRegionTypes` / `pathRegionNames` — populated
 *   only while the character's company is the *active* mover of an
 *   in-progress movement/hazard phase, read from that phase state's
 *   `resolvedSitePath` / `resolvedSitePathNames`. Empty otherwise (the
 *   engine does not persist a company's site path outside that window — see
 *   `mh-steps.ts`'s `transitionToDrawCards`, which computes and consumes it
 *   for the same active company).
 */
export interface CharacterLocation {
  readonly regionType?: RegionType;
  readonly regionName?: string;
  readonly pathRegionTypes: readonly RegionType[];
  readonly pathRegionNames: readonly string[];
  /** True when the character's controller is a Ringwraith/Balrog player. */
  readonly minion: boolean;
}

/** Resolves {@link CharacterLocation} for `characterId`, or `undefined` if it belongs to no company. */
export function characterLocation(state: GameState, characterId: CardInstanceId): CharacterLocation | undefined {
  const found = findPlayerAndCompany(state, characterId);
  if (!found) return undefined;
  const { player, company } = found;

  let regionType: RegionType | undefined;
  let regionName: string | undefined;
  if (company.currentSite) {
    const siteDef = defById(state, company.currentSite.definitionId);
    if (isSiteCard(siteDef)) {
      regionType = siteRegionTypeOf(state, siteDef);
      regionName = siteDef.region || undefined;
    }
  }

  let pathRegionTypes: readonly RegionType[] = [];
  let pathRegionNames: readonly string[] = [];
  if (
    state.phaseState.phase === Phase.MovementHazard
    && state.activePlayer === player.id
    && player.companies[state.phaseState.activeCompanyIndex]?.id === company.id
  ) {
    pathRegionTypes = state.phaseState.resolvedSitePath;
    pathRegionNames = state.phaseState.resolvedSitePathNames;
  }

  return { regionType, regionName, pathRegionTypes, pathRegionNames, minion: isMinionOrBalrog(player) };
}

/**
 * True when `loc` falls within `spec`'s named region types/names, either at
 * its current site or (while transiting) along its resolved path. A `spec`
 * with neither field set matches nothing.
 */
export function locationMatchesSpec(
  loc: CharacterLocation,
  spec: { readonly regionTypes?: readonly RegionType[]; readonly regionNames?: readonly string[] },
): boolean {
  if (spec.regionTypes && spec.regionTypes.length > 0) {
    if (loc.regionType !== undefined && spec.regionTypes.includes(loc.regionType)) return true;
    if (loc.pathRegionTypes.some(rt => spec.regionTypes!.includes(rt))) return true;
  }
  if (spec.regionNames && spec.regionNames.length > 0) {
    if (loc.regionName !== undefined && spec.regionNames.includes(loc.regionName)) return true;
    if (loc.pathRegionNames.some(n => spec.regionNames!.includes(n))) return true;
  }
  return false;
}

/**
 * True when `skill` is suppressed for `characterId` by a `skill-suppression`
 * effect on any in-play card whose location spec matches the character's
 * current location (see {@link CharacterLocation}). Consulted by
 * {@link getEffectiveSkills} so every consumer of a character's skills
 * (site grant-actions, sage-tap abilities, …) automatically respects the
 * suppression without each caller re-checking it.
 */
export function isSkillSuppressedForCharacter(state: GameState, characterId: CardInstanceId, skill: string): boolean {
  const loc = characterLocation(state, characterId);
  if (!loc) return false;
  for (const { effect: eff } of inPlayEffects(state, 'skill-suppression')) {
    if ((eff.skill as string) !== skill) continue;
    if (eff.noEffectOnMinion && loc.minion) continue;
    if (locationMatchesSpec(loc, eff)) return true;
  }
  return false;
}

/**
 * Filters a sideboard to the cards whose definitions match `predicate`,
 * returning `{ instanceId, name }` pairs for legal-action generation. Cards
 * whose definitions cannot be resolved from the card pool are skipped.
 */
export function filterSideboardByDef(
  state: GameState,
  sideboard: readonly CardInstance[],
  predicate: (def: CardDefinition) => boolean,
): { instanceId: CardInstanceId; name: string }[] {
  const result: { instanceId: CardInstanceId; name: string }[] = [];
  for (const card of sideboard) {
    const def = state.cardPool[card.definitionId];
    if (def && predicate(def)) {
      result.push({ instanceId: card.instanceId, name: def.name });
    }
  }
  return result;
}

/**
 * Moves one card from a player's sideboard to the destination locked in by
 * an active sideboard-fetch sub-flow: appended to the discard pile, or
 * shuffled into the play deck. Shared move core of the organization-phase
 * avatar-tap access (CoE 2.II.6), the untap-phase hazard sideboard access
 * (CoE 2.I), and the Nazgûl sideboarding of rule 5.24 — each caller layers
 * its own phase-state bookkeeping (fetch counter, sub-flow exit, hazard-limit
 * flags) on top of the returned state.
 *
 * Returns an error result when the card is not in the player's sideboard;
 * otherwise the updated state (players and rng only — phase state untouched).
 */
export function moveSideboardCard(
  state: GameState,
  playerIndex: number,
  sideboardCardInstanceId: CardInstanceId,
  destination: 'deck' | 'discard',
  logPrefix: string,
): ReducerResult {
  const player = state.players[playerIndex];
  const cardIdx = player.sideboard.findIndex(c => c.instanceId === sideboardCardInstanceId);
  if (cardIdx === -1) return { state, error: 'Sideboard card not found' };
  const sideboardCard = player.sideboard[cardIdx];
  const def = defById(state, sideboardCard.definitionId)!;

  const newSideboard = [...player.sideboard];
  newSideboard.splice(cardIdx, 1);

  if (destination === 'discard') {
    logDetail(`${logPrefix} → discard: ${def.name} (${sideboardCardInstanceId as string})`);
    return {
      state: updatePlayer(state, playerIndex, p => ({
        ...p,
        sideboard: newSideboard,
        discardPile: [...p.discardPile, sideboardCard],
      })),
    };
  }

  logDetail(`${logPrefix} → play deck: ${def.name} (${sideboardCardInstanceId as string}), shuffling`);
  const [shuffledDeck, nextRng] = shuffle([...player.playDeck, sideboardCard], state.rng);
  return {
    state: {
      ...updatePlayer(state, playerIndex, p => ({ ...p, sideboard: newSideboard, playDeck: shuffledDeck })),
      rng: nextRng,
    },
  };
}

/**
 * Collects the instance ids of every item card sitting in the given fetch
 * `zones` of the player's piles (`discard-pile` → discardPile, `sideboard` →
 * sideboard, `hand` → hand; any other zone contributes nothing), optionally
 * restricted by a definition-level `filter` condition. Zone order is
 * preserved. Used by the `place-item-on-character` grant-action scans (The
 * Forge-master wh-117, Reforging tw-314); each call site supplies its own
 * zone default.
 */
export function fetchZoneItemInstanceIds(
  state: GameState,
  player: PlayerState,
  zones: readonly ('discard-pile' | 'deck' | 'hand' | 'sideboard')[],
  filter?: Condition,
): CardInstanceId[] {
  const ids: CardInstanceId[] = [];
  for (const zone of zones) {
    const pile = zone === 'discard-pile' ? player.discardPile
      : zone === 'sideboard' ? player.sideboard
        : zone === 'hand' ? player.hand
          : [];
    for (const c of pile) {
      const cdef = defById(state, c.definitionId);
      if (!cdef || !isItemCard(cdef)) continue;
      if (filter && !matchesDefinition(cdef, filter)) continue;
      ids.push(c.instanceId);
    }
  }
  return ids;
}

/**
 * True when at least one card in the given fetch zones matches `filter` and
 * is playable at `siteDefId` — the same candidate test the resulting
 * `fetch-from-pile` window applies to a `playableAtSite` fetch. Lets the
 * grant-action scanners withhold a "search for a card playable at this
 * site" ability (Mistress Lobelia dm-178, Strider ba-1) that would only tap
 * its source for nothing — e.g. Lobelia at Bag End, where no item, ally or
 * faction is ever playable.
 */
export function hasSitePlayableFetchCandidate(
  state: GameState,
  player: PlayerState,
  zones: readonly ('discard-pile' | 'deck' | 'hand' | 'sideboard')[],
  filter: Condition | undefined,
  siteDefId: CardDefinitionId,
): boolean {
  const siteDef = defById(state, siteDefId);
  if (!isSiteCard(siteDef)) return false;
  for (const zone of zones) {
    const pile = zone === 'discard-pile' ? player.discardPile
      : zone === 'sideboard' ? player.sideboard
        : zone === 'deck' ? player.playDeck
          : player.hand;
    for (const c of pile) {
      const cdef = defById(state, c.definitionId);
      if (!cdef) continue;
      if (filter && !matchesDefinitionAcrossAlignment(cdef, filter, player.alignment)) continue;
      if (isCardPlayableAtSiteDef(cdef, siteDef, state)) return true;
    }
  }
  return false;
}

/**
 * Counts how many cards with the given name are currently in any player's
 * `cardsInPlay`. Used when checking `duplication-limit` constraints with
 * `scope: "game"` to prevent more than the allowed number of copies being
 * in play simultaneously.
 */
/**
 * Returns the effective general-influence pool for the player.
 *
 * The base pool is 20 (CoE 1.54). A Fallen-wizard is the exception (CoE 3.09 /
 * CRF-22 "MEWH"): the white-hand number printed on the left side of his avatar
 * card *is* his general influence once that avatar is in play, replacing the
 * base 20 for as long as it stays in play. Before the avatar is revealed (and
 * for every other alignment) the pool is the base 20. On top of either base,
 * permanent events (e.g. Bade to Rule: +5) contribute `generalInfluenceBonus`.
 *
 * `generalInfluenceOverride` displaces whichever base would otherwise apply: a
 * Radagast Shapeshifter form (wh-112/115/116) adopts a whole attribute line,
 * so its printed general influence *is* the pool while the form is on him.
 * Ordinary bonuses still stack on top of the adopted number.
 *
 * `ignoreBonus` drops `generalInfluenceBonus` from the result — Will not Come
 * Down (dm-101): "Unused general influence modification does not apply." The
 * base pool (20, a fallen-wizard's printed number, or an override) is not a
 * "modification" and still applies; only the additive bonus (e.g. Bade to
 * Rule) is stripped.
 */
export function effectiveGeneralInfluence(state: GameState, playerId: PlayerId, ignoreBonus = false): number {
  const player = playerById(state, playerId);
  if (!player) return GENERAL_INFLUENCE;
  const bonus = ignoreBonus ? 0 : (player.generalInfluenceBonus ?? 0);
  if (player.generalInfluenceOverride !== undefined) return player.generalInfluenceOverride + bonus;
  const avatar = findPlayerAvatar(state, player);
  if (avatar) {
    const def = resolveDef(state, avatar.instanceId);
    if (isCharacterCard(def) && def.alignment === 'fallen-wizard'
      && 'generalInfluence' in def && typeof def.generalInfluence === 'number') {
      return def.generalInfluence + bonus;
    }
  }
  return GENERAL_INFLUENCE + bonus;
}

/**
 * The portion of a player's general influence that may be spent to control
 * characters (subtract `generalInfluenceUsed` for the remaining capacity).
 * This is the full pool ({@link effectiveGeneralInfluence}) minus any
 * `generalInfluenceControlPenalty` — the part of an in-play GI bonus that is
 * restricted to defensive/unused use only (e.g. Truths of Doom wh-108: +6 to
 * the pool but only +2 usable to control characters). For the common case
 * (no control-restricted bonus) this equals {@link effectiveGeneralInfluence}.
 */
export function generalInfluenceControlLimit(state: GameState, playerId: PlayerId): number {
  const player = playerById(state, playerId);
  const penalty = player?.generalInfluenceControlPenalty ?? 0;
  return effectiveGeneralInfluence(state, playerId) - penalty;
}

/**
 * Count copies of a card (matched by name, so reprints count together) in one
 * of a character's attachment piles. This is the per-character count that a
 * `duplication-limit` with scope `character` ("Cannot be duplicated on a given
 * character") is checked against. A missing character holds no copies.
 */
export function copiesOnCharacter(
  state: GameState,
  char: CharacterInPlay | undefined,
  def: { readonly name: string },
  pile: 'items' | 'hazards',
): number {
  if (!char) return 0;
  return char[pile].filter(c => defById(state, c.definitionId)?.name === def.name).length;
}

/**
 * Sum {@link copiesOnCharacter} over every character of a company — the count
 * a company-scoped `duplication-limit` on a character-attached card ("Cannot
 * be duplicated on a given company") is checked against.
 */
export function copiesInCompany(
  state: GameState,
  player: PlayerState,
  characterIds: readonly CardInstanceId[],
  def: { readonly name: string },
  pile: 'items' | 'hazards',
): number {
  return characterIds.reduce((sum, id) => sum + copiesOnCharacter(state, player.characters[id], def, pile), 0);
}

/**
 * Count copies of a card (by name) currently in play across both players:
 * every `cardsInPlay` entry plus Stage cards attached as character items.
 */
export function countCopiesInPlay(state: GameState, name: string): number {
  let count = 0;
  for (const p of state.players) {
    for (const c of p.cardsInPlay) {
      if (defById(state, c.definitionId)?.name === name) count += 1;
    }
    // Stage permanent-events "placed on the avatar" (Give Welcome to the
    // Unexpected wh-99, Pallando's Hood wh-105, Wizard's Myrmidon wh-84) live in
    // a character's `items`, not `cardsInPlay`; count them there too so a unique
    // such card cannot be played a second time while one is already attached.
    for (const char of Object.values(p.characters)) {
      for (const item of char.items) {
        if (defById(state, item.definitionId)?.name === name) count += 1;
      }
    }
  }
  return count;
}

/**
 * A chain entry that is still live — neither resolved nor negated — and that
 * physically holds a card, paired with that card and its definition.
 *
 * Returned by {@link pendingChainCards}; the shape every "look at what is
 * still pending on the chain" scan needs (cancel targets, hazard counts,
 * duplication-limit checks).
 */
export interface PendingChainCard {
  readonly entry: ChainEntry;
  readonly card: CardInstance;
  readonly def: CardDefinition | undefined;
}

/**
 * The live (unresolved, un-negated) card-carrying entries of the active chain,
 * in declaration order, each with its card and definition resolved. Empty when
 * no chain is active. Entries without a card (passive conditions and other
 * non-card actions) are skipped.
 */
export function pendingChainCards(state: GameState): PendingChainCard[] {
  const chain = state.chain;
  if (!chain) return [];
  const out: PendingChainCard[] = [];
  for (const entry of chain.entries) {
    if (entry.resolved || entry.negated || !entry.card) continue;
    out.push({ entry, card: entry.card, def: defById(state, entry.card.definitionId) });
  }
  return out;
}

/** True when `def` is a hazard creature or hazard event definition. */
export function isHazardCreatureOrEventDef(def: CardDefinition | undefined): boolean {
  return def?.cardType === 'hazard-creature' || def?.cardType === 'hazard-event';
}

/**
 * Number of hazards (creatures or hazard events) still pending on the active
 * chain. Zero when no chain is active. Backs the granted-action `chain.hazardCount`
 * context (e.g. Great Ship: tap to cancel a hazard needs at least one to cancel).
 */
export function countUnresolvedChainHazards(state: GameState): number {
  return pendingChainCards(state).filter(pc => isHazardCreatureOrEventDef(pc.def)).length;
}

/**
 * `play-target` kinds that count as "the current company or an entity
 * associated with that company" under CoE 2.IV.vii.3 — a character or ally
 * in the company, or an item borne by one. A hazard's site targeting (its
 * "site path"/new site) and faction targeting are deliberately excluded:
 * those are separate entries in the 2.IV.vii.3 target list, distinct from
 * "the company or an entity associated with it".
 */
const COMPANY_ASSOCIATED_PLAY_TARGETS: ReadonlySet<string> = new Set([
  'company', 'character', 'ally', 'item', 'stored-item',
]);

/**
 * Whether the most-recent still-live hazard-creature/hazard-event chain entry
 * — the one `cancel-chain-entry` `select: "most-recent-unresolved-hazard"`
 * would negate — targets a company or an entity associated with a company
 * (CoE 2.IV.vii.3) as an active condition of playing the card itself.
 *
 * A creature attack always targets the current company (CoE 2.IV.vii.2), so
 * any pending hazard-creature entry qualifies unconditionally. A hazard event
 * only qualifies when it carries a `play-target` effect naming one of
 * {@link COMPANY_ASSOCIATED_PLAY_TARGETS}; an event that targets only a site
 * or faction, or that "doesn't have a target" at all (a long-event like Wake
 * of War tw-108), does not qualify. Backs Tom Bombadil (tw-350) and Leaflock
 * (tw-265): "Tap to cancel a hazard that targets (as an active condition of
 * playing the card itself) a company, or an entity associated with a
 * company".
 */
export function mostRecentUnresolvedHazardTargetsCompany(state: GameState): boolean {
  const pending = pendingChainCards(state).filter(pc => isHazardCreatureOrEventDef(pc.def));
  const mostRecent = pending[pending.length - 1];
  if (!mostRecent?.def) return false;
  if (mostRecent.def.cardType === 'hazard-creature') return true;
  return getCardEffects(mostRecent.def).some(
    e => e.type === 'play-target' && COMPANY_ASSOCIATED_PLAY_TARGETS.has(e.target),
  );
}

/**
 * Count in-play copies of `name` that are currently being targeted for discard
 * by an unresolved chain entry.
 *
 * CRF 22 Annotation 11 ("Cannot be Duplicated"): a card that cannot be
 * duplicated may still be played while a copy is already in play, *provided
 * that copy is currently being targeted by an effect that will discard it*. The
 * canonical case is a Twilight (tw-106) on the chain canceling an in-play Gates
 * of Morning (tw-243): the moving player may respond with a fresh Gates of
 * Morning because the existing one is about to be discarded.
 *
 * An in-play environment card is "targeted for discard" when an unresolved,
 * un-negated short-event chain entry names its instance id as its target — such
 * an entry cancels and discards the target on resolution (see
 * `resolveEnvironmentCancel` in `chain-reducer.ts`). The count returned here is
 * subtracted from {@link countCopiesInPlay} in the game-scope duplication-limit
 * check so the replacement copy becomes playable.
 */
export function countCopiesInPlayTargetedForDiscard(state: GameState, name: string): number {
  const chain = state.chain;
  if (!chain) return 0;
  const targetedForDiscard = (instanceId: CardInstanceId): boolean =>
    chain.entries.some(
      e => !e.resolved && !e.negated
        && e.payload.type === 'short-event'
        && e.payload.targetInstanceId === instanceId,
    );
  let count = 0;
  for (const p of state.players) {
    for (const c of p.cardsInPlay) {
      if (defById(state, c.definitionId)?.name !== name) continue;
      if (targetedForDiscard(c.instanceId)) count += 1;
    }
  }
  return count;
}

/**
 * Count copies of `name` currently declared on the chain but not yet resolved
 * into any player's `cardsInPlay`.
 *
 * A permanent-event or long-event chain entry physically holds its card
 * (`ChainEntry.card`) until it resolves and moves into the declaring player's
 * `cardsInPlay` (CoE: cards on the chain are not yet "in play"). Until then,
 * {@link countCopiesInPlay} cannot see it. A `duplication-limit` scope
 * `"game"` check taken while a first copy is still declaring on the chain
 * would therefore miss it and let a second copy be declared before the first
 * resolves — e.g. two Gates of Morning (tw-243, "cannot be duplicated")
 * declared back-to-back with priority merely passing between them, both
 * landing in play together once the chain resolves. Add this count to
 * {@link countCopiesInPlay} in every game-scope duplication-limit check so a
 * pending chain entry is visible immediately.
 */
export function countCopiesDeclaredInChain(state: GameState, name: string): number {
  return pendingChainCards(state).filter(pc => pc.def?.name === name).length;
}

/**
 * True when the card definition `defId` carries the given (lowercased) keyword.
 * Keyword matching is case-insensitive so `"Spawn"` in card data matches
 * `"spawn"`.
 */
function defHasKeyword(state: GameState, defId: CardDefinitionId, keyword: string): boolean {
  const def = defById(state, defId);
  const kws = (def as { keywords?: readonly string[] } | undefined)?.keywords;
  return kws ? kws.some(k => k.toLowerCase() === keyword) : false;
}

/**
 * Count all `spawn`-keyword cards currently in play across both players, backing
 * "the number of Spawn cards in play" (The Reek ba-23, Darkness Made by Malice
 * ba-15, Desire All for Thy Belly ba-16). "Eliminated Spawn do not count" is
 * satisfied automatically: eliminated cards leave the in-play zones for a
 * discard/out-of-play pile, so they are not scanned here.
 *
 * Spawn cards may be in play as characters (The Balrog ba-3), allies (Evil
 * Things Lingering ba-45), attached hazards, or bare permanent-events in
 * `cardsInPlay` (Spawn of Ungoliant ba-24 and its kin). All of these zones are
 * counted.
 */
export function countSpawnCardsInPlay(state: GameState): number {
  let count = 0;
  for (const p of state.players) {
    for (const cip of p.cardsInPlay) {
      if (defHasKeyword(state, cip.definitionId, 'spawn')) count += 1;
    }
    for (const ch of Object.values(p.characters)) {
      if (defHasKeyword(state, ch.definitionId, 'spawn')) count += 1;
      for (const ally of ch.allies) {
        if (defHasKeyword(state, ally.definitionId, 'spawn')) count += 1;
      }
      for (const hazard of ch.hazards) {
        if (defHasKeyword(state, hazard.definitionId, 'spawn')) count += 1;
      }
      for (const item of ch.items) {
        if (defHasKeyword(state, item.definitionId, 'spawn')) count += 1;
      }
    }
  }
  return count;
}

/**
 * Count cards named `name` that `player` holds: copies in their `cardsInPlay`
 * (non-attached permanent events like Great Patron wh-72) plus copies among
 * their characters' `items`. Backs `duplication-limit` checks with
 * `scope: "player"` ("cannot be duplicated by a given player").
 */
export function countPlayerHeldCopies(state: GameState, player: PlayerState, name: string): number {
  const inPlay = player.cardsInPlay.filter(c => defById(state, c.definitionId)?.name === name).length;
  return Object.values(player.characters).reduce(
    (count, ch) => count + ch.items.filter(item => defById(state, item.definitionId)?.name === name).length,
    inPlay,
  );
}

/**
 * Count cards named `name` attached to the company's characters (their
 * `items` or `allies`). Backs `duplication-limit` checks with
 * `scope: "company"` for attachable cards ("cannot be duplicated in a
 * given company").
 */
export function countAttachedInCompany(
  state: GameState,
  player: PlayerState,
  company: Company,
  name: string,
  kind: 'items' | 'allies',
): number {
  return company.characters.reduce((count, charInstId) => {
    const ch = player.characters[charInstId];
    if (!ch) return count;
    return count + ch[kind].filter(att => defById(state, att.definitionId)?.name === name).length;
  }, 0);
}

/**
 * Count cards named `name` in any player's `cardsInPlay` that are bound to
 * the given company. Backs `duplication-limit` checks with
 * `scope: "company"` for company-targeting events.
 */
export function countCompanyBoundCopies(state: GameState, name: string, companyId: CompanyId): number {
  return state.players.reduce((count, p) =>
    count + p.cardsInPlay.filter(c =>
      defById(state, c.definitionId)?.name === name
        && (c.companyId as string | undefined) === (companyId as string),
    ).length,
  0);
}

/**
 * Count copies of `name` declared on the chain, targeting `companyId`, but not
 * yet resolved into `cardsInPlay` (the company-scoped counterpart of
 * {@link countCopiesDeclaredInChain} — see its doc comment for why declared-but-
 * unresolved chain entries must be counted). Without this, two copies of a
 * company-scoped `duplication-limit` card (e.g. Fell Rider le-183, "Cannot be
 * duplicated on a given company") could be declared back-to-back on the same
 * company — priority merely passing between them — because the first was
 * still sitting on the chain, not yet in `cardsInPlay`, when the second one's
 * legality was checked. Add this count to {@link countCompanyBoundCopies} in
 * every company-scope duplication-limit check so a pending chain entry
 * targeting the same company is visible immediately.
 */
export function countCompanyBoundCopiesDeclaredInChain(state: GameState, name: string, companyId: CompanyId): number {
  return pendingChainCards(state).filter(({ entry, def }) =>
    entry.payload.type === 'permanent-event'
    && (entry.payload as { targetCompanyId?: CompanyId }).targetCompanyId === companyId
    && def?.name === name,
  ).length;
}

/**
 * Count copies of the permanent event named `name` currently bound to the
 * site identified by `siteDefId`. A copy counts when it is borne as an item
 * whose `playedAtSiteDefId` names that site (recorded when a
 * `select-card-bearer` resolution attaches the card to its bearer — the item
 * then travels with the bearer, so its *current* location cannot be used),
 * or when it is a site-attached permanent event living in `cardsInPlay` with
 * `attachedToSite === siteDefId`. Backs `duplication-limit` checks with
 * `scope: "site"` (e.g. Guarded Haven wh-74 / Saruman's Machinery wh-120:
 * "Cannot be duplicated on a given site"; Rescue Prisoners tw-315: "Cannot
 * be duplicated at a given site").
 */
export function countPermanentEventCopiesAtSite(state: GameState, name: string, siteDefId: CardDefinitionId): number {
  return state.players.reduce((count, p) => {
    for (const ch of Object.values(p.characters)) {
      count += ch.items.filter(item =>
        item.playedAtSiteDefId === siteDefId && defById(state, item.definitionId)?.name === name,
      ).length;
    }
    count += p.cardsInPlay.filter(c => c.attachedToSite === siteDefId && defById(state, c.definitionId)?.name === name).length;
    return count;
  }, 0);
}

/**
 * Count copies of `name` declared on the chain, targeting `siteDefId`, but not
 * yet resolved into `cardsInPlay` (the site-scoped counterpart of
 * {@link countCopiesDeclaredInChain} — see its doc comment for why declared-but-
 * unresolved chain entries must be counted). Without this, two copies of a
 * site-scoped `duplication-limit` card (e.g. Guarded Haven wh-74) could be
 * declared back-to-back at the same site — priority merely passing between
 * them — because the first was still sitting on the chain, not yet attached
 * to the site, when the second one's legality was checked. Add this count to
 * {@link countPermanentEventCopiesAtSite} in every site-scope duplication-limit
 * check so a pending chain entry targeting the same site is visible
 * immediately.
 */
export function countPermanentEventCopiesDeclaredInChainAtSite(
  state: GameState,
  name: string,
  siteDefId: CardDefinitionId,
): number {
  return pendingChainCards(state).filter(({ entry, def }) =>
    entry.payload.type === 'permanent-event'
    && entry.payload.targetSiteDefinitionId === siteDefId
    && def?.name === name,
  ).length;
}

/**
 * Count copies of the permanent event named `name` currently attached to the
 * item instance `itemInstanceId` (an `attachedToItem` binding in any player's
 * `cardsInPlay`). Backs `duplication-limit` checks with `scope: "item"` (e.g.
 * Barrow-blade dm-119: "Cannot be duplicated on a given Dagger").
 */
export function countItemAttachedCopies(state: GameState, itemInstanceId: CardInstanceId, name: string): number {
  return state.players.reduce((count, p) =>
    count + p.cardsInPlay.filter(c => c.attachedToItem === itemInstanceId && defById(state, c.definitionId)?.name === name).length,
  0);
}

/**
 * Resolve a list of card instances (items, allies, possessions, …) to their
 * definition names, dropping any that fail to resolve. Centralizes the
 * `instances.map(defById(...)?.name).filter(defined)` pattern used to build
 * condition-matcher contexts (`itemNames`, `allyNames`, `possessions`).
 */
export function defNamesOf(state: GameState, instances: readonly { readonly definitionId: CardDefinitionId }[]): string[] {
  return instances
    .map(i => defById(state, i.definitionId)?.name)
    .filter((n): n is string => n != null);
}

/**
 * CoE rule 2.IV.5 / CRF-22 Annotation 25: a company is considered to be "at"
 * its site card at all times except from the moment its new site card is
 * revealed (i.e. it moves this turn) until immediately prior to the site
 * phases that follow the end of all movement/hazard phases for the turn.
 * `currentSite` is reassigned to the destination as soon as the company's
 * own M/H sub-phase completes (mh-hazard-play.ts step 8), so it cannot be
 * used on its own to answer "is this company at a site" during the rest of
 * the movement/hazard phase — a company that moved this turn (`moved ===
 * true`) is "en route", not at any site, for as long as `state.phaseState`
 * is still `Phase.MovementHazard`, regardless of which company is currently
 * being resolved. A company that stayed put (`moved === false`) never left
 * its site and remains "at" it throughout.
 *
 * The `moved` flag alone misses the mirror-image case: a company that is
 * *departing* its origin site is also "en route" for the rest of its own
 * M/H sub-phase, from the moment its new site is revealed (`siteRevealed`,
 * true only for moving companies — see mh-steps.ts) until `moved` flips at
 * step 8 — even though `currentSite` still reads as the (stale) origin the
 * whole time. Concrete violation this closes: a company sitting at Minas
 * Tirith declared movement to Gobel Mírlond; mid-sub-phase (site already
 * revealed, `moved` still false because step 8 hadn't run), Choice of
 * Lúthien (dm-120, "Playable on Arwen in Minas Tirith") was still offered
 * even though the company had already left Minas Tirith behind for the
 * rest of this movement/hazard phase.
 */
export function isCompanyAtSite(state: GameState, player: PlayerState, company: Company): boolean {
  if (state.phaseState.phase !== Phase.MovementHazard) return true;
  if (company.moved) return false;
  const mhState = state.phaseState;
  const isActiveMovingCompany = mhState.siteRevealed && player.companies[mhState.activeCompanyIndex]?.id === company.id;
  return !isActiveMovingCompany;
}

/**
 * Evaluate a `play-condition` `requires: 'company-context'` DSL condition
 * against a specific company (the play-target character's company for a
 * character-targeting permanent event).
 *
 * Exposes `{ site: { name, type, isOwnWizardhaven }, company: { characterNames,
 * itemNames, allyNames, playedFactionHere, ...extra } }`.
 * `itemNames` aggregates every item / attached permanent event borne by any
 * character in the company, so a card can gate on "in the same company as
 * <named card>" (the named card being attached to a company-mate).
 * `extra` merges caller-supplied site-phase fields into `company` (e.g.
 * `uniqueFactionPlayedAtSite` from {@link SitePhaseState}, which this helper
 * cannot see on its own). `playedFactionHere` is derived
 * from `player.factionsPlayedAtSites` — a persistent, never-cleared record of
 * every site (by definitionId) where this player has ever played a faction —
 * since "if you have played a faction there" (No Strangers at this Time,
 * as-51) is a fact about the site, not scoped to the current site-phase visit,
 * so unlike `site.name`/`site.type`/`isOwnWizardhaven` it is not gated by
 * {@link isCompanyAtSite}. `site.isOwnWizardhaven` is `true` when the
 * company's current site is one of the player's own Wizardhavens (a
 * Fallen-wizard haven, or a site converted into one via Hidden Haven wh-75) —
 * this is what "at one of your Wizardhavens [{H}]" means, distinguishing a
 * Fallen-wizard's own havens from generic METW Havens/MELE Darkhavens that
 * merely share `type: "haven"`. `site.name`/`site.type`/`isOwnWizardhaven`
 * are all `undefined`/`false` while the company is "en route" per rule 2.IV.5
 * (see {@link isCompanyAtSite}) — e.g. Choice of Lúthien (dm-120), "Playable
 * on Arwen in Minas Tirith", cannot be played on a company that just arrived
 * at Minas Tirith but hasn't reached its site phase yet.
 *
 * Used by To Fealty Sworn (ba-33) and the Fallen-wizard "squire" companions
 * (Squire of the Hunt wh-95, Gandalf's Friend wh-98, Pallando's Apprentice
 * wh-104).
 */
export function matchesCompanyContextCondition(
  state: GameState,
  player: PlayerState,
  company: Company,
  condition: Condition,
  extra: Record<string, unknown> = {},
): boolean {
  const atSite = isCompanyAtSite(state, player, company);
  const rawSiteDefId = company.currentSite?.definitionId;
  const siteDefId = atSite ? rawSiteDefId : undefined;
  const siteDef = siteDefId ? defById(state, siteDefId) : undefined;
  const siteName = siteDef?.name;
  const siteType = siteDef && isSiteCard(siteDef) ? siteDef.siteType : undefined;
  const isOwnWizardhaven = isHavenForPlayer(
    siteDef,
    player.alignment,
    siteDefId ? { state, siteDefinitionId: siteDefId, playerId: player.id } : undefined,
  );
  const playedFactionHere = rawSiteDefId != null && !!player.factionsPlayedAtSites?.[rawSiteDefId];

  const characterNames: string[] = [];
  const itemNames: string[] = [];
  const allyNames: string[] = [];
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    const cn = defById(state, char.definitionId)?.name;
    if (cn != null) characterNames.push(cn);
    itemNames.push(...defNamesOf(state, char.items));
    allyNames.push(...defNamesOf(state, char.allies));
  }

  const context: Record<string, unknown> = {
    site: { name: siteName, type: siteType, isOwnWizardhaven },
    company: { characterNames, itemNames, allyNames, playedFactionHere, ...extra },
  };
  return matchesCondition(condition, context);
}

/**
 * Returns a character's effective keyword tags: the keywords printed on its
 * card definition plus any granted by a `grant-keyword` effect on a card it
 * bears (items/permanent events in `items`). E.g. *By the Ringwraith's Word*
 * (le-174) makes its bearer a leader, so a play-target filter such as
 * *Smart and Secret*'s (le-229) `{ "target.keywords": { "$includes": "leader" } }`
 * must see the granted keyword too.
 */
export function characterKeywordsOf(
  state: GameState,
  charData: { readonly items: readonly { readonly definitionId: CardDefinitionId }[] },
  charDef: CardDefinition,
): string[] {
  const keywords = [...((charDef as { keywords?: readonly string[] }).keywords ?? [])];
  for (const item of charData.items) {
    for (const effect of getCardEffects(defById(state, item.definitionId))) {
      if (effect.type === 'grant-keyword' && !keywords.includes(effect.keyword)) keywords.push(effect.keyword);
    }
  }
  return keywords;
}

/**
 * Collect the combined `keywords` of all given item instances. Used to build
 * the `itemKeywords` field of condition-matcher contexts so filters can gate
 * on an item keyword borne by a character (e.g. `target.itemKeywords`).
 */
export function itemKeywordsOf(state: GameState, items: readonly { readonly definitionId: CardDefinitionId }[]): string[] {
  return items.flatMap(item => {
    const iDef = defById(state, item.definitionId);
    return iDef && 'keywords' in iDef ? (iDef as { keywords?: readonly string[] }).keywords ?? [] : [];
  });
}

/**
 * Returns the item instances among `items` whose own card definition
 * matches `filter` (e.g. a play-target's `itemFilter`). Evaluated per-item
 * against the item's full definition via {@link matchesDefinition} — unlike
 * {@link itemKeywordsOf}, which aggregates keywords across every item for a
 * character-level eligibility check, this identifies *which* individual
 * item(s) qualify so a card can designate one (Use Palantír tw-355: "enable
 * him to use one Palantír he bears" — a bearer of several must pick one).
 */
export function itemsMatchingFilter(
  state: GameState,
  items: readonly { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId }[],
  filter: Condition,
): CardInstanceId[] {
  const out: CardInstanceId[] = [];
  for (const item of items) {
    const itemDef = defById(state, item.definitionId);
    if (itemDef && matchesDefinition(itemDef, filter)) out.push(item.instanceId);
  }
  return out;
}

/**
 * Collect the `subtype` of all given item instances that declare one. Used to
 * build the `itemSubtypes` field of condition-matcher contexts.
 */
export function itemSubtypesOf(state: GameState, items: readonly { readonly definitionId: CardDefinitionId }[]): string[] {
  return items
    .map(item => {
      const iDef = defById(state, item.definitionId);
      return iDef && 'subtype' in iDef ? (iDef as { subtype?: string }).subtype : undefined;
    })
    .filter((s): s is string => s != null);
}

/**
 * Game-wide environment override contributed by in-play cards carrying an
 * `environment-override` effect (Peril Returned td-54). Returns the union of
 * every such card's `considerInPlay` names (treated as in play regardless of any
 * actual card) and `considerNotInPlay` names (treated as out of play even while
 * their card sits in `cardsInPlay`). Both sets are empty in the common case.
 *
 * The override is global — an environment card reshapes the interpretation for
 * every player — so both players' `cardsInPlay` are scanned and the result is
 * consulted by both the `inPlay`-context builder (`buildInPlayNames`) and the
 * name-in-play predicates below, keeping every "is X in play?" query consistent.
 */
export function collectEnvironmentOverride(state: GameState): { add: Set<string>; remove: Set<string> } {
  const add = new Set<string>();
  const remove = new Set<string>();
  for (const { effect: eff } of inPlayEffects(state, 'environment-override')) {
    for (const n of eff.considerInPlay ?? []) add.add(n);
    for (const n of eff.considerNotInPlay ?? []) remove.add(n);
  }
  return { add, remove };
}

/**
 * Applies the game-wide {@link collectEnvironmentOverride} to a single name
 * query, returning `true`/`false` when the name is forced in/out of play, or
 * `undefined` when no override touches it (caller falls back to a physical
 * scan). Additions win over removals for a name in both lists.
 */
function overriddenInPlay(state: GameState, name: string): boolean | undefined {
  const { add, remove } = collectEnvironmentOverride(state);
  if (add.has(name)) return true;
  if (remove.has(name)) return false;
  return undefined;
}

/**
 * True if any player has a card with the given name among their characters or
 * cards in play. Used for "card-not-in-play" play conditions, where the named
 * blocker may be either a character or a permanent in play.
 *
 * Honors the game-wide environment override (Peril Returned td-54) so a name
 * "considered in play" (Doors of Night) reads as in play with no actual card,
 * and a name "considered out of play" (Gates of Morning) reads as absent even
 * while its card remains in `cardsInPlay`.
 */
export function isCardNameInPlayOrCharacters(state: GameState, name: string): boolean {
  const override = overriddenInPlay(state, name);
  if (override !== undefined) return override;
  return state.players.some(p =>
    Object.values(p.characters).some(ch =>
      defById(state, ch.definitionId)?.name === name
      || ch.items.some(item => defById(state, item.definitionId)?.name === name),
    )
    || p.cardsInPlay.some(c => defById(state, c.definitionId)?.name === name),
  );
}

/**
 * The `move` effect by which a card relocates *itself* from the sideboard into
 * the play deck — the Balrog sideboard family's "You may bring this card from
 * your sideboard into your play deck and reshuffle during your organization
 * phase" (Terror Heralds Doom ba-78 et al.). Returns undefined when the card
 * declares no such effect. Shared by the organization-phase legal-action
 * generator and its reducer.
 */
export function selfSideboardToDeckMove(
  def: CardDefinition | undefined,
): import('../types/effects.js').MoveEffect | undefined {
  if (!def) return undefined;
  return getCardEffects(def).find((e): e is import('../types/effects.js').MoveEffect => {
    if (e.type !== 'move' || e.select !== 'self' || e.to !== 'deck') return false;
    const from = Array.isArray(e.from) ? e.from : [e.from];
    return from.includes('sideboard');
  });
}

/**
 * True if a named card is in play for the given player, checking every in-play
 * zone the player controls: `cardsInPlay` (permanent/long events, factions,
 * stage cards), the player's characters, and cards attached to those characters
 * (items and hazards). Attachment-aware because some "in play" cards live only
 * as character-attached permanent events — e.g. Flame of Udûn (ba-58), a Demon
 * fána played on The Balrog and held in his `items`. Backs the resource
 * short-event `card-in-play` play-condition (Terror Heralds Doom ba-78:
 * "Playable ... if Flame of Udûn is in play").
 */
export function isCardNameInPlayForPlayer(
  state: GameState,
  player: PlayerState,
  name: string,
): boolean {
  // Environment overrides (Peril Returned td-54) are game-wide, so they resolve
  // the query before the per-player scan (Doors of Night considered in play,
  // Gates of Morning considered out, for every player).
  const override = overriddenInPlay(state, name);
  if (override !== undefined) return override;
  if (player.cardsInPlay.some(c => defById(state, c.definitionId)?.name === name)) return true;
  for (const ch of Object.values(player.characters)) {
    if (defById(state, ch.definitionId)?.name === name) return true;
    if (ch.items.some(i => defById(state, i.definitionId)?.name === name)) return true;
    if (ch.hazards.some(h => defById(state, h.definitionId)?.name === name)) return true;
  }
  return false;
}

/**
 * All card names in play for the given player, attachment-aware: `cardsInPlay`
 * plus every character, the items and hazards attached to them. The list form
 * of {@link isCardNameInPlayForPlayer}; used to populate a `defender.inPlay`
 * combat context so a `when` gate can test `{ $includes: "<name>" }` for a card
 * that lives only as a character-attached permanent event (e.g. Great Shadow
 * ba-62, a Demon fána on The Balrog). Backs Darkness Wielded (ba-55):
 * "Playable on an attack against The Balrog's company if Great Shadow is in play."
 */
export function inPlayNamesForPlayerDeep(
  state: GameState,
  player: PlayerState,
): readonly string[] {
  const names: string[] = [];
  const push = (id: import('../types/common.js').CardDefinitionId): void => {
    const n = defById(state, id)?.name;
    if (n) names.push(n);
  };
  for (const c of player.cardsInPlay) push(c.definitionId);
  for (const ch of Object.values(player.characters)) {
    push(ch.definitionId);
    for (const i of ch.items) push(i.definitionId);
    for (const h of ch.hazards) push(h.definitionId);
  }
  // Apply the game-wide environment override (Peril Returned td-54) so a
  // `defender.inPlay` `$includes` gate sees the same considered-in/out set.
  const { add, remove } = collectEnvironmentOverride(state);
  if (add.size === 0 && remove.size === 0) return names;
  const adjusted = names.filter(n => !remove.has(n) || add.has(n));
  for (const n of add) {
    if (!adjusted.includes(n)) adjusted.push(n);
  }
  return adjusted;
}

/**
 * Parse a comma-separated homesite string into individual site name tokens.
 * e.g. "Goblin-gate, Mount Gundabad" → ["Goblin-gate", "Mount Gundabad"].
 * An empty or whitespace-only string yields an empty array, so callers can pass
 * `def.homesite ?? ''` without a separate truthiness guard.
 */
export function parseHomesiteNames(homesite: string): string[] {
  return homesite.split(',').map(s => s.trim()).filter(s => s.length > 0);
}

/**
 * The name of the site an agent currently stands at: the top of its site-stack
 * if it has moved out of hiding, otherwise its first printed home site (a
 * face-down agent sitting at home). Returns null when neither resolves.
 *
 * Shared by the agent legal-action computers and the agent reducers so "the
 * agent's site" means the same thing on both sides of an action.
 */
export function agentCurrentSiteName(
  state: GameState,
  agent: { readonly siteStack: readonly CardInstance[] },
  agentDef: { readonly homesite?: string },
): string | null {
  if (agent.siteStack.length > 0) {
    const topSite = agent.siteStack[agent.siteStack.length - 1];
    const siteDef = defById(state, topSite.definitionId);
    return siteDef && isSiteCard(siteDef) ? siteDef.name : null;
  }
  return parseHomesiteNames(agentDef.homesite ?? '')[0] ?? null;
}

/**
 * Evaluate a card's `agentFilter` condition (Twisted Tales dm-96: "an untapped
 * *diplomat* agent") against an agent's card definition. Follows the usual
 * play-target convention of exposing the candidate under `target.*`, so cards
 * express their restriction as a DSL condition rather than a hardcoded keyword.
 * An absent filter matches every agent.
 */
export function agentMatchesFilter(agentDef: CardDefinition, filter?: Condition): boolean {
  if (!filter) return true;
  if (!isCharacterCard(agentDef)) return false;
  return matchesCondition(filter, {
    target: {
      name: agentDef.name,
      race: agentDef.race,
      skills: agentDef.skills ?? [],
      keywords: agentDef.keywords ?? [],
    },
  });
}

/**
 * Sum the turn-scoped `agent-attack-boost` constraints (Sudden Fury dm-91)
 * that apply to an attack by `agentDef` at the site named by
 * `siteDefinitionId` — "any attack by a scout agent at this site has its
 * number of strikes increased by one and attacker chooses defending
 * characters". Sites are compared by name so every version of the bound site
 * counts. Consulted by every agent-attack builder (site-phase
 * `declare-agent-attack`, M/H `agent-tap-attack` and `tap-agent-at-site`).
 */
export function agentAttackSiteBoost(
  state: GameState,
  agentDef: CardDefinition,
  siteDefinitionId: CardDefinitionId | undefined,
): { strikesBonus: number; attackerChoosesDefenders: boolean } {
  const boost = { strikesBonus: 0, attackerChoosesDefenders: false };
  if (!siteDefinitionId) return boost;
  const siteName = defById(state, siteDefinitionId)?.name;
  if (siteName === undefined) return boost;
  for (const c of state.activeConstraints) {
    if (c.kind.type !== 'agent-attack-boost') continue;
    if (defById(state, c.kind.siteDefinitionId)?.name !== siteName) continue;
    if (!agentMatchesFilter(agentDef, c.kind.agentFilter)) continue;
    boost.strikesBonus += c.kind.strikesBonus;
    if (c.kind.attackerChoosesDefenders) boost.attackerChoosesDefenders = true;
    logDetail(`Agent attack by "${agentDef.name}" at ${siteName}: agent-attack-boost from ${c.sourceDefinitionId as string} (+${c.kind.strikesBonus} strikes, attacker chooses: ${String(c.kind.attackerChoosesDefenders)})`);
  }
  return boost;
}

/**
 * Resolves a character definition's *printed* home site(s) to the matching
 * {@link SiteCard}s in the card pool.
 *
 * The `homesite` field is a comma-separated list of site *names*; each name is
 * resolved against the card pool. A single site name can exist in more than one
 * alignment's map with *different* types (e.g. Dol Guldur is a minion haven but
 * a hero dark-hold), so when the character definition carries an alignment the
 * lookup is restricted to sites of that same alignment (falling back to
 * any-alignment sites of that name only when no alignment-matched site exists).
 * This keys the classification off the map the character actually uses. Shared
 * core of {@link agentHomeSiteMatchesTypes}, {@link characterHomeSiteTypes} and
 * {@link characterHomeSiteRegions}.
 */
export function characterHomeSiteCards(
  state: GameState,
  def: { homesite?: string; alignment?: Alignment } | undefined,
): SiteCard[] {
  if (!def?.homesite) return [];
  const names = new Set(parseHomesiteNames(def.homesite));
  if (names.size === 0) return [];
  const align = def.alignment;
  // Collect same-named sites, preferring those matching the character's alignment.
  const named = Object.values(state.cardPool).filter(
    (d): d is SiteCard => isSiteCard(d) && names.has(d.name),
  );
  const aligned = align !== undefined ? named.filter(s => s.alignment === align) : [];
  return aligned.length > 0 ? aligned : named;
}

/**
 * True if a character definition is an agent whose *printed* home site is a
 * site of one of the given {@link SiteType}s (resolution per
 * {@link characterHomeSiteCards}). Used by Inner Cunning (dm-68) — both mode
 * 1's reveal broadening ("if his home site is a Shadow-hold or Dark-hold") and
 * mode 2's fetch filter ("any agent whose home site is a Shadow-hold or
 * Dark-hold").
 */
export function agentHomeSiteMatchesTypes(
  state: GameState,
  def: { homesite?: string; alignment?: Alignment } | undefined,
  types: readonly SiteType[],
): boolean {
  return characterHomeSiteCards(state, def).some(s => types.includes(s.siteType));
}

/**
 * The distinct printed {@link SiteType}s of a character's home sites.
 *
 * Companion to {@link agentHomeSiteMatchesTypes} that returns the *set* of types
 * rather than a boolean, so a play-target filter context can expose
 * `target.homeSiteTypes` and gate on "who has a Border-hold or Free-hold as a
 * home site" (Faithless Steward as-83). Resolution per
 * {@link characterHomeSiteCards}.
 */
export function characterHomeSiteTypes(
  state: GameState,
  def: { homesite?: string; alignment?: Alignment } | undefined,
): SiteType[] {
  return [...new Set(characterHomeSiteCards(state, def).map(s => s.siteType))];
}

/**
 * The distinct named regions of a character's home sites.
 *
 * Companion to {@link characterHomeSiteTypes} for the region-name form of the
 * same standard-modification pattern, e.g. Wild Horses (wh-39): "Men with home
 * sites in [Rohan, Khand, …] (+3)". Resolution per
 * {@link characterHomeSiteCards}, with one addition: the compound `"Any site in
 * <Region>"` home-site form (see `homesiteMatchesSite`) names its region
 * directly, with no site lookup needed.
 */
export function characterHomeSiteRegions(
  state: GameState,
  def: { homesite?: string; alignment?: Alignment } | undefined,
): string[] {
  const ANY_SITE_IN_PREFIX = 'Any site in ';
  if (def?.homesite?.startsWith(ANY_SITE_IN_PREFIX)) {
    return [def.homesite.slice(ANY_SITE_IN_PREFIX.length)];
  }
  const regions = new Set<string>();
  for (const s of characterHomeSiteCards(state, def)) {
    if (s.region) regions.add(s.region);
  }
  return [...regions];
}

/**
 * Evaluates whether an {@link AgentHomeSiteFactionLockEffect} (Faithless Steward
 * as-83) is currently *active* for its bearer character. Active means the bearer
 * is **unwounded** and its company is standing at one of the character's home
 * sites whose printed type is in `homeSiteTypes`. Returns the locked site's
 * printed `name` when active so callers can match "any version of that site".
 */
export function agentHomeSiteFactionLockState(
  state: GameState,
  char: CharacterInPlay,
  charDef: { homesite?: string },
  company: Company | undefined,
  homeSiteTypes: readonly SiteType[],
): { active: boolean; siteName?: string } {
  // Only while the bearer is unwounded (wounded == inverted).
  if (char.status === CardStatus.Inverted) return { active: false };
  const currentSite = company?.currentSite;
  if (!currentSite) return { active: false };
  const siteDef = state.cardPool[currentSite.definitionId];
  if (!siteDef || !isSiteCard(siteDef)) return { active: false };
  // The current site must be one of the bearer's home sites AND of a
  // qualifying type (Border-hold / Free-hold).
  if (!homeSiteTypes.includes(siteDef.siteType)) return { active: false };
  const homeNames = parseHomesiteNames(charDef.homesite ?? '');
  if (!homeNames.includes(siteDef.name)) return { active: false };
  return { active: true, siteName: siteDef.name };
}

/**
 * True if any in-play {@link AgentHomeSiteFactionLockEffect} (Faithless Steward
 * as-83) currently bars faction plays at the named site — i.e. some player's
 * character bears an active lock whose current home site prints that name. Used
 * by the site-phase faction legal-action gate to forbid factions at "any
 * version of that site". Scans both players since the lock applies to everyone.
 */
export function siteFactionLockedByAgentHomeSite(
  state: GameState,
  siteName: string,
): boolean {
  for (const player of state.players) {
    for (const char of Object.values(player.characters)) {
      for (const item of char.items) {
        const def = resolveDef(state, item.instanceId);
        if (!def) continue;
        const lock = findCardEffect(def, 'agent-home-site-faction-lock');
        if (!lock) continue;
        const charDef = resolveDef(state, char.instanceId);
        if (!charDef || !isCharacterCard(charDef)) continue;
        const company = findCharacterCompany(player.companies, char.instanceId);
        const st = agentHomeSiteFactionLockState(state, char, charDef, company, lock.homeSiteTypes);
        if (st.active && st.siteName === siteName) return true;
      }
    }
  }
  return false;
}

/**
 * True if a character named `charName` is already in play as a character on
 * either player, or has been eliminated into either player's `outOfPlayPile`.
 * Backs the uniqueness check shared by the organization phase and
 * recruit-via-event: a `unique` character cannot be brought into play while a
 * same-named character is already in play or has been eliminated, per the
 * glossary's "unique" entry (docs/coe-rules.md) — an eliminated unique
 * permanently occupies the "in play and/or removed-from-play" slot, so no
 * other copy (including the opponent's) may enter play afterward. A merely
 * discarded (not eliminated) copy does not block replay, so `discardPile` is
 * deliberately not scanned. Entries flagged `removedFromGame` (undrafted
 * starting-pool leftovers, CoE 1.9) are also skipped: those are "removed from
 * the game," not eliminated, and the glossary's "unique" entry says such a
 * card "may be played again by either player." (The `.unique` gate lives at
 * the call site; this only tests name-in-play-or-eliminated.)
 */
export function isUniqueCharacterInPlay(state: GameState, charName: string): boolean {
  for (const p of state.players) {
    for (const char of Object.values(p.characters)) {
      const def = resolveDef(state, char.instanceId);
      if (isCharacterCard(def) && def.name === charName) return true;
    }
    for (const card of p.outOfPlayPile) {
      if (card.removedFromGame) continue;
      const def = state.cardPool[card.definitionId];
      if (isCharacterCard(def) && def.name === charName) return true;
    }
  }
  return false;
}

// ─── Opponent-influence override (Prophet of Doom wh-106) ────────────────────

/** Sentinel penalty when the target region is unreachable in the region graph. */
const UNREACHABLE_REGION_PENALTY = 99;

/**
 * The active player's in-play `opponent-influence-override` effect (Prophet of
 * Doom wh-106), or `undefined` if none is in play. The effect is carried by a
 * stage permanent-event in the player's `cardsInPlay`.
 */
export function getOpponentInfluenceOverride(
  state: GameState,
  player: PlayerState,
): OpponentInfluenceOverrideEffect | undefined {
  for (const card of player.cardsInPlay) {
    const def = defById(state, card.definitionId);
    const eff = findCardEffect(def, 'opponent-influence-override');
    if (eff) return eff;
  }
  return undefined;
}

/**
 * The value an `opponent-influence-override` contributes to the influence check
 * in place of the influencer's unused direct influence: the player's unused
 * general influence divided by `divisor` (rounded per `roundUp`), clamped to
 * `[0, max]`. Prophet of Doom: half of unused GI, rounded up, capped at 10.
 */
export function generalInfluenceSubstitutionValue(
  unusedGeneralInfluence: number,
  sub: NonNullable<OpponentInfluenceOverrideEffect['generalInfluenceSubstitution']>,
): number {
  const quotient = unusedGeneralInfluence / sub.divisor;
  const rounded = sub.roundUp ? Math.ceil(quotient) : Math.floor(quotient);
  return Math.max(0, Math.min(sub.max, rounded));
}

/**
 * Name of the site a company currently occupies, or undefined when it has no
 * site card in play. The site *name* — not its definition id — is the identity
 * of the physical location: each location exists as several alignment-specific
 * cards (e.g. Rivendell is `tw-421` for hero players and `as-160` for minion
 * players) and both players may have a copy in play at once (rule g.site.1).
 * Any "at the same site" check that compares companies across players must
 * therefore compare names, not definition ids.
 */
export function companySiteName(state: GameState, company: Company | undefined): string | undefined {
  const siteId = company?.currentSite?.instanceId;
  if (!siteId) return undefined;
  const def = resolveDef(state, siteId);
  return def && isSiteCard(def) ? def.name : undefined;
}

/** Region name of the site a company currently occupies, or undefined. */
export function companySiteRegion(state: GameState, company: Company | undefined): string | undefined {
  const siteId = company?.currentSite?.instanceId;
  if (!siteId) return undefined;
  const def = resolveDef(state, siteId);
  return def && isSiteCard(def) ? def.region : undefined;
}

/**
 * The site types at which a faction is "normally playable": every
 * `siteType` entry of its `playableAt`, plus the site type of each named
 * playable site. A named site is looked up among the site definitions of the
 * faction's own alignment (hero faction → hero sites, minion faction → minion
 * sites), falling back to any site of that name when no aligned version
 * exists. Used by Early Harvest (as-26): "a faction that is normally playable
 * at a Border-hold".
 */
export function factionPlayableSiteTypes(state: GameState, factionDef: CardDefinition): readonly string[] {
  if (!isFactionCard(factionDef)) return [];
  const alignedSiteType = factionDef.cardType === 'minion-resource-faction' ? 'minion-site' : 'hero-site';
  const types = new Set<string>();
  for (const entry of factionDef.playableAt) {
    if ('siteType' in entry) {
      types.add(entry.siteType);
    } else if ('site' in entry) {
      const named = Object.values(state.cardPool).filter(d => isSiteCard(d) && d.name === entry.site);
      const aligned = named.filter(d => d.cardType === alignedSiteType);
      for (const d of (aligned.length > 0 ? aligned : named)) {
        if (isSiteCard(d)) types.add(d.siteType);
      }
    }
  }
  return [...types];
}

/**
 * The set of region names where a faction may be played, resolved from its
 * `playableAt` entries: named-site entries map to that site's region and
 * named-region entries contribute directly. Site-type / any entries have no
 * single region and are skipped. Used to approximate "the region the faction is
 * played in" for Prophet of Doom's region-distance penalty when re-influencing
 * an opponent's in-play faction (the game does not record the exact site a
 * faction was played at).
 */
export function factionPlayableSiteRegions(state: GameState, factionDef: CardDefinition): readonly string[] {
  if (!isFactionCard(factionDef)) return [];
  const regions = new Set<string>();
  for (const entry of factionDef.playableAt) {
    if ('region' in entry) {
      regions.add(entry.region);
    } else if ('site' in entry) {
      for (const d of Object.values(state.cardPool)) {
        if (isSiteCard(d) && d.name === entry.site && d.region) regions.add(d.region);
      }
    }
  }
  return [...regions];
}

/**
 * The inclusive region-distance penalty (CRF 22: both endpoint regions count)
 * for a Prophet-of-Doom influence attempt: the minimum distance from the
 * influencer's region to any of the candidate target regions. Returns 0 when
 * either side is undeterminable (no penalty) and a large sentinel when a
 * determinable target is unreachable in the region graph.
 */
export function influenceRegionPenalty(
  state: GameState,
  influencerRegion: string | undefined,
  targetRegions: readonly string[],
): number {
  if (!influencerRegion || targetRegions.length === 0) return 0;
  const map = buildMovementMap(state.cardPool);
  let best: number | null = null;
  for (const target of targetRegions) {
    const d = regionDistanceInclusive(map, influencerRegion, target);
    if (d === null) continue;
    if (best === null || d < best) best = d;
  }
  return best ?? UNREACHABLE_REGION_PENALTY;
}

/**
 * One `playableAt` entry of an ally/faction card matched against a site
 * definition: a named site, a site type, or a region (non-haven sites only),
 * with the entry's optional `when` condition evaluated against the site
 * (mirrors `siteMatchesEntry` in `legal-actions/site.ts`, on printed types).
 */
function playableAtEntryMatchesSite(
  entry: import('../types/cards-resources.js').PlayableAtEntry,
  siteDef: SiteCard,
  state: GameState,
): boolean {
  if ('region' in entry) {
    if (siteDef.siteType === 'haven') return false;
    return siteDef.region === entry.region;
  }
  const baseMatches = 'any' in entry
    ? true
    : 'site' in entry
      ? siteDef.name === entry.site
      : siteDef.siteType === entry.siteType;
  if (!baseMatches) return false;
  if (!entry.when) return true;
  const autoAttackRaces = siteDef.automaticAttacks.map(a => normalizeCreatureRace(a.creatureType));
  return matchesCondition(entry.when, {
    site: {
      name: siteDef.name,
      siteType: siteDef.siteType,
      region: siteDef.region,
      regionType: siteRegionTypeOf(state, siteDef),
      autoAttack: { race: autoAttackRaces },
    },
  });
}

/**
 * Names of every card `player` has **stored** — the resource cards in their
 * marshalling-point pile (`killPile`). Defeated hazard creatures share that
 * pile but are not "stored", so hazard cards are excluded. Backs "if you have
 * a stored <card>" conditions (Gems of Arda dm-170: "If you have a stored
 * Vein of Arda, playable at any Under-deeps site").
 */
export function storedCardNames(state: GameState, player: PlayerState): string[] {
  const names: string[] = [];
  for (const card of player.killPile) {
    const def = defById(state, card.definitionId);
    if (!def || isHazardCreatureOrEventDef(def)) continue;
    names.push(def.name);
  }
  return names;
}

/**
 * The `player` context exposed to an `item-play-site` filter: the playing
 * player's stored card names (`player.storedNames`), so a filter can gate
 * site playability on "if you have a stored <card>" (Gems of Arda dm-170).
 */
export function itemPlaySitePlayerContext(state: GameState, player: PlayerState): { storedNames: string[] } {
  return { storedNames: storedCardNames(state, player) };
}

/**
 * True when `def` — an item, ally, or faction — is playable at the site
 * described by `siteDef`, per each card type's own playability rule:
 *
 * - **Items**: the item's subtype must appear in the site's printed
 *   `playableResources` list, or an `item-play-site` effect on the item
 *   must name the site (`sites`) / match it (`filter`) — except for hoard
 *   items, whose `filter` (matching a hoard site) is an addition to the
 *   `playableResources` tier gate, not a replacement for it. A `deny: true`
 *   `item-play-site` effect instead excludes a matching site outright, on
 *   top of the normal tier gate (Sapling of the White Tree tw-322: "Not
 *   playable in a Shadow-hold or Dark-hold").
 * - **Allies / factions**: some `playableAt` entry must match the site, or
 *   (when playability is expressed via a `play-target` DSL effect instead
 *   of `playableAt` entries, e.g. Noble Hound dm-179: "any tapped or
 *   untapped Border-hold") the effect's `filter` must match the site.
 *
 * Other card types return false. Backs the `playableAtSite` restriction of
 * `fetch-to-deck` pending effects (Strider ba-1: "search your discard pile
 * for any one item, ally, or faction playable at his current site").
 */
export function isCardPlayableAtSiteDef(def: CardDefinition, siteDef: SiteCard, state: GameState, player?: PlayerState): boolean {
  if (isItemCard(def)) {
    const playerCtx = player ? itemPlaySitePlayerContext(state, player) : undefined;
    const denyPlaySite = getCardEffects(def).find(
      (e): e is import('../types/effects.js').ItemPlaySiteEffect => e.type === 'item-play-site' && e.deny === true,
    );
    if (denyPlaySite) {
      const autoAttackRaces = siteDef.automaticAttacks.map(a => normalizeCreatureRace(a.creatureType));
      const matchesSiteList = denyPlaySite.sites?.includes(siteDef.name) ?? false;
      const matchesFilter = denyPlaySite.filter
        ? matchesContext(denyPlaySite.filter, { site: { ...siteDef, autoAttackRaces } })
        : false;
      if (matchesSiteList || matchesFilter) return false;
    }
    if ((siteDef.playableResources as readonly string[]).includes(def.subtype as string)) return true;
    // An `additional` play site (Forgotten Scrolls dm-169: "Can also be played
    // at Minas Tirith if the site is tapped") widens normal playability. This
    // helper has no site tap state, so a tapped-only extra site is not counted.
    const extraSite = getCardEffects(def).find(
      (e): e is import('../types/effects.js').ItemPlaySiteEffect => e.type === 'item-play-site' && e.additional === true,
    );
    if (extraSite && extraSite.onlyIfTapped !== true && extraSite.sites?.includes(siteDef.name)) return true;
    const playSite = getCardEffects(def).find(
      (e): e is import('../types/effects.js').ItemPlaySiteEffect => e.type === 'item-play-site' && e.deny !== true && e.additional !== true,
    );
    if (playSite?.sites?.includes(siteDef.name)) return true;
    // A hoard item's own subtype must still appear in the site's printed
    // playableResources list (already checked above and failed at this point) —
    // the "hoard" keyword adds the requirement that the site contain a hoard,
    // it doesn't waive the site's minor/major/greater/gold-ring tier gate.
    const isHoardItem = (def.keywords as readonly string[] | undefined)?.includes('hoard') === true;
    if (playSite?.filter && !isHoardItem) {
      const autoAttackRaces = siteDef.automaticAttacks.map(a => normalizeCreatureRace(a.creatureType));
      return matchesContext(playSite.filter, { site: { ...siteDef, autoAttackRaces }, ...(playerCtx ? { player: playerCtx } : {}) });
    }
    return false;
  }
  if (isAllyCard(def) || isFactionCard(def)) {
    if (def.playableAt.some(entry => playableAtEntryMatchesSite(entry, siteDef, state))) return true;
    const sitePlayTarget = getCardEffects(def).find(
      (e): e is import('../types/effects.js').PlayTargetEffect => e.type === 'play-target' && e.target === 'site',
    );
    if (sitePlayTarget) {
      return !sitePlayTarget.filter || matchesDefinition(siteDef, sitePlayTarget.filter);
    }
    return false;
  }
  return false;
}

/**
 * Enter the deck exhaustion sub-flow: return site cards to location deck,
 * set deckExhaustPending so the player can exchange cards with the sideboard.
 */
export function startDeckExhaust(state: GameState, playerIndex: 0 | 1): GameState {
  const player = state.players[playerIndex];
  logHeading(`Deck exhaustion started for ${player.name}`);
  logDetail(`Returning ${player.siteDiscardPile.length} site card(s) to location deck`);

  const newPlayers = clonePlayers(state);
  newPlayers[playerIndex] = {
    ...player,
    siteDeck: [...player.siteDeck, ...player.siteDiscardPile],
    siteDiscardPile: [],
    deckExhaustPending: true,
    deckExhaustExchangeCount: 0,
  };

  return { ...state, players: newPlayers };
}

/**
 * Complete the deck exhaustion: shuffle the discard pile into a new play deck,
 * increment exhaustion count, and clear the pending flag.
 *
 * Fires `play-deck-exhausted` — discards any permanent event that declares
 * `on-event: play-deck-exhausted` with a self-discard `move` apply, whether it
 * sits in either player's `cardsInPlay` (Safe from the Shadow, Tokens to Show)
 * or is attached to a character as an item / hazard (Fool's Bane wh-19 and
 * Cruel Claw Perceived wh-16, both hazard permanent-events played on the
 * opponent's avatar). An attached card returns to *its owner's* discard pile,
 * so an opponent-owned hazard goes back to the opponent's pile.
 */
export function completeDeckExhaust(state: GameState, playerIndex: 0 | 1): GameState {
  const startingPlayer = state.players[playerIndex];
  logHeading(`Deck exhaustion #${startingPlayer.deckExhaustionCount + 1} complete for ${startingPlayer.name}`);

  // CoE rule 2.4 / CRF 22 "Exhausted": cards discarded because a play deck is
  // exhausted must land in the discard pile *before* it is shuffled into the
  // new play deck, so they get shuffled in with the rest rather than
  // stranded in the freshly-emptied pile. So the play-deck-exhausted discard
  // cascade below runs first; the shuffle (at the end of this function)
  // reads the discard pile afterward.
  let result: GameState = state;

  // Fire play-deck-exhausted: discard permanent events that auto-discard on deck exhaustion.
  for (let pi = 0; pi < 2; pi++) {
    const p = result.players[pi];
    const toDiscard: typeof p.cardsInPlay[0][] = [];
    for (const card of p.cardsInPlay) {
      const def = defById(result, card.definitionId);
      if (getOnEventEffects(def, 'play-deck-exhausted').some(e => isSelfDiscardMove(e.apply))) {
        toDiscard.push(card);
      }
    }
    // Echo of All Joy (td-110): a discarded protector's attached long-event
    // (`CardInPlay.attachedToLongEvent`) is discarded along with it — mirrors
    // the postReduce `sweepProtectedLongEventCascade`, applied here up front
    // so the target lands in the discard pile before this player's shuffle.
    for (const card of [...toDiscard]) {
      if (card.attachedToLongEvent === undefined) continue;
      const target = p.cardsInPlay.find(c => c.instanceId === card.attachedToLongEvent);
      if (target && !toDiscard.some(c => c.instanceId === target.instanceId)) {
        toDiscard.push(target);
      }
    }
    if (toDiscard.length === 0) continue;
    const discardIds = new Set(toDiscard.map(c => c.instanceId));
    const updatedPlayers = result.players.map((pl, idx) => {
      if (idx !== pi) return pl;
      const remaining = pl.cardsInPlay.filter(c => !discardIds.has(c.instanceId));
      const discarded = pl.discardPile.concat(toDiscard.map(c => ({ instanceId: c.instanceId, definitionId: c.definitionId })));
      logDetail(`play-deck-exhausted: discarding ${toDiscard.map(c => cardName(result, c.definitionId)).join(', ')} from player ${pl.name} cardsInPlay`);
      return { ...pl, cardsInPlay: remaining, discardPile: discarded };
    });
    result = { ...result, players: updatedPlayers as unknown as typeof result.players };
  }

  // Same trigger for cards attached to a character (items and hazards). The
  // card leaves its host and lands in its owner's discard pile.
  for (let pi = 0; pi < 2; pi++) {
    for (const [charId, char] of Object.entries(result.players[pi].characters)) {
      for (const slot of ['items', 'hazards'] as const) {
        for (const card of char[slot]) {
          const def = defById(result, card.definitionId);
          if (!getOnEventEffects(def, 'play-deck-exhausted').some(e => isSelfDiscardMove(e.apply))) continue;
          const ownerIndex = getPlayerIndex(result, ownerOf(card.instanceId));
          logDetail(`play-deck-exhausted: discarding ${cardName(result, card.definitionId)} from ${charId} to ${result.players[ownerIndex].name}'s discard pile`);
          result = updatePlayer(result, pi, p => {
            const host = p.characters[charId as CardInstanceId];
            if (!host) return p;
            return {
              ...p,
              characters: {
                ...p.characters,
                [charId]: { ...host, [slot]: host[slot].filter(c => c.instanceId !== card.instanceId) },
              },
            };
          });
          result = updatePlayer(result, ownerIndex, p => ({
            ...p,
            discardPile: [...p.discardPile, toCardInstance(card)],
          }));
        }
      }
    }
  }

  const exhaustingPlayer = result.players[playerIndex];
  const newExhaustionCount = exhaustingPlayer.deckExhaustionCount + 1;
  // The play deck is normally empty here, but the exchange sub-flow
  // (`deckExhaustPending`) is an interactive window: a card can legally enter
  // the play deck before the exhaust completes (Sudden Call le-235's
  // mandatory "reveal and reshuffle into play deck" from hand). Shuffling
  // only the discard pile would silently destroy such a card — every minted
  // instance must stay reachable in state.
  const [newPlayDeck, newRng] = shuffle([...exhaustingPlayer.playDeck, ...exhaustingPlayer.discardPile], result.rng);
  logDetail(`Shuffled ${exhaustingPlayer.discardPile.length} card(s) from discard (and ${exhaustingPlayer.playDeck.length} already in the play deck) into new play deck`);

  const newPlayers = clonePlayers(result);
  newPlayers[playerIndex] = {
    ...exhaustingPlayer,
    playDeck: newPlayDeck,
    discardPile: [],
    deckExhaustionCount: newExhaustionCount,
    deckExhaustPending: false,
    deckExhaustExchangeCount: 0,
  };

  // The shuffle destroys any positional reveal knowledge of the cards now in
  // the new play deck (see forgetDeckReveals) — without this, every discard
  // ever revealed (e.g. swept by The Great Hunt wh-91) stayed unmasked at
  // its exact shuffled position in the opponent's projected deck view.
  return forgetDeckReveals({ ...result, players: newPlayers, rng: newRng }, playerIndex);
}

/**
 * Draw `count` cards for `playerIndex` in one atomic step, exhausting and
 * reshuffling the play deck (CoE rule 2.4) whenever it runs dry mid-draw, then
 * resuming the draw from the reshuffled deck. For multi-card effects that
 * resolve in a single reducer pass (e.g. Dark Tryst as-80's "draw three
 * cards", Palantír of Elostirion le-332's granted-action draw) there is no
 * interactive window to offer the sub-flow's optional discard/sideboard
 * exchange — only the exhaustion + reshuffle itself is mandatory, and rule
 * 2.4 says that part "cannot be responded to" and happens immediately. Stops
 * only when both the play deck and discard pile are empty (nothing left to
 * shuffle in).
 */
export function drawCardsExhausting(
  state: GameState,
  playerIndex: 0 | 1,
  count: number,
): { readonly state: GameState; readonly drawnCards: readonly CardInstance[] } {
  let current = state;
  const drawnCards: CardInstance[] = [];
  let remaining = count;
  while (remaining > 0) {
    const player = current.players[playerIndex];
    if (player.playDeck.length === 0) {
      if (player.discardPile.length === 0) break;
      current = completeDeckExhaust(startDeckExhaust(current, playerIndex), playerIndex);
      continue;
    }
    const take = Math.min(remaining, player.playDeck.length);
    drawnCards.push(...player.playDeck.slice(0, take));
    current = updatePlayer(current, playerIndex, p => ({ ...p, playDeck: p.playDeck.slice(take) }));
    remaining -= take;
  }
  return { state: current, drawnCards };
}

/**
 * Returns the name of an in-play card (either player's `cardsInPlay`) whose
 * `cancel-deck-search` effect cancels own-deck/discard searches for the given
 * acting player, or `null` when none applies.
 *
 * Each `cancel-deck-search` effect declares which players it hits via
 * `affects`: the default `"minion"` covers Ringwraith/Balrog players (MEBA: the
 * Balrog player is a minion player) — "all effects are automatically canceled
 * which allow a minion player to search through or look at any portion of his
 * play deck or discard pile outside of the normal sequence of play" (Lady of
 * the Golden Wood as-13) — while `"non-minion"` covers Wizard and
 * Fallen-wizard players (Bane of the Ithil-stone tw-13, which "has no effect on
 * a minion player"), and `"all"` covers everyone.
 *
 * An optional `when` on the effect narrows it per acting player, evaluated
 * against `{ player: { alignment, minion, playDeckSize } }`. Flotsam and Jetsam
 * (wh-18) gates on the acting player's *current* play-deck size ("15 or fewer
 * cards in his play deck, 20 or fewer if a Fallen-wizard"), so the same card in
 * play cancels one player's searches and not the other's, and starts biting
 * mid-game as a deck runs down.
 */
export function deckSearchCancellerFor(state: GameState, actorId: PlayerId): string | null {
  const actor = state.players.find(p => p.id === actorId);
  if (!actor) return null;
  const actorIsMinion = isMinionOrBalrog(actor);
  const actorCtx = {
    player: {
      alignment: actor.alignment,
      minion: actorIsMinion,
      playDeckSize: actor.playDeck.length,
    },
  };
  for (const { def, effect } of inPlayEffects(state, 'cancel-deck-search')) {
    const affects = effect.affects ?? 'minion';
    if (affects !== 'all' && (affects === 'minion') !== actorIsMinion) continue;
    if (effect.when && !matchesCondition(effect.when, actorCtx)) {
      logDetail(`cancel-deck-search: "${def.name}" does not apply to player ${actorId as string} (alignment ${actor.alignment}, play deck ${actor.playDeck.length})`);
      continue;
    }
    return def.name;
  }
  return null;
}

/**
 * Applies any in-play `cancel-deck-search` effect to a `fetch-to-deck` payload
 * about to be enqueued for `actorId`: the canceled `deck` / `discard-pile`
 * sources are stripped from the fetch. Returns the (possibly reduced) effect,
 * or `null` when every source was canceled — the caller must then skip
 * enqueueing the fetch entirely (the search fizzles). Sideboard sources are
 * never affected (the card only cancels play-deck / discard-pile access).
 */
export function gateDeckSearchFetch(
  state: GameState,
  actorId: PlayerId,
  effect: FetchToDeckEffect,
): FetchToDeckEffect | null {
  if (!effect.source.some(s => s === 'deck' || s === 'discard-pile')) return effect;
  const canceller = deckSearchCancellerFor(state, actorId);
  if (!canceller) return effect;
  const remaining = effect.source.filter(s => s !== 'deck' && s !== 'discard-pile');
  if (remaining.length === 0) {
    logDetail(`cancel-deck-search: "${canceller}" cancels the play-deck/discard search for player ${actorId as string} — fetch fizzles`);
    return null;
  }
  logDetail(`cancel-deck-search: "${canceller}" strips play-deck/discard sources from ${actorId as string}'s fetch (remaining: ${remaining.join(', ')})`);
  return { ...effect, source: remaining };
}

/**
 * Handle exchange-sideboard during deck exhaustion sub-flow.
 * Swaps one card between discard pile and sideboard.
 */
export function handleExchangeSideboard(state: GameState, action: GameAction): ReducerResult {
  if (action.type !== 'exchange-sideboard') return { state, error: 'Expected exchange-sideboard action' };

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];

  if (!player.deckExhaustPending) {
    return { state, error: 'No deck exhaustion sub-flow active' };
  }
  if (player.deckExhaustExchangeCount >= 5) {
    return { state, error: 'Already exchanged 5 cards' };
  }

  const discardIdx = player.discardPile.findIndex(c => c.instanceId === action.discardCardInstanceId);
  if (discardIdx === -1) {
    return { state, error: 'Card not found in discard pile' };
  }
  const sideboardIdx = player.sideboard.findIndex(c => c.instanceId === action.sideboardCardInstanceId);
  if (sideboardIdx === -1) {
    return { state, error: 'Card not found in sideboard' };
  }

  const discardCard = player.discardPile[discardIdx];
  const sideboardCard = player.sideboard[sideboardIdx];
  const discardName = cardName(state, discardCard.definitionId, '?');
  const sideboardName = cardName(state, sideboardCard.definitionId, '?');
  logDetail(`Exchange: ${discardName} (discard → sideboard) ↔ ${sideboardName} (sideboard → discard)`);

  const newPlayers = clonePlayers(state);
  newPlayers[playerIndex] = {
    ...player,
    discardPile: [...removeById(player.discardPile, discardCard.instanceId), sideboardCard],
    sideboard: [...removeById(player.sideboard, sideboardCard.instanceId), discardCard],
    deckExhaustExchangeCount: player.deckExhaustExchangeCount + 1,
  };

  return { state: { ...state, players: newPlayers } };
}

/**
 * Ids of companies still waiting for the hazard player's
 * `forced-join-keep-company` choice (CoE rule 2.IV.6.1). Such companies share
 * a site but must not be joined: one stays, the rest return to their sites of
 * origin once the choice is made (see `forced-join.ts`).
 */
export function companiesAwaitingForcedJoinChoice(state: GameState): Set<string> {
  const ids = new Set<string>();
  for (const r of state.pendingResolutions) {
    if (r.kind.type !== 'forced-join-keep-company') continue;
    for (const id of r.kind.companyIds) ids.add(id as string);
  }
  return ids;
}

/**
 * Auto-joins the active player's companies that end up at the same
 * non-haven site at the end of all movement/hazard phases (CoE rule
 * 2.IV.6: "The resource player must immediately join any companies at
 * the same non-haven site at the end of a turn's movement/hazard
 * phases"). Companies sharing a haven are left alone — joining havens
 * is always a player choice.
 *
 * Companies are joined in declaration order: the first company at each
 * non-haven site becomes the target, and every subsequent company there
 * has its characters folded into the target and is removed. The merged
 * company keeps `siteCardOwned=true` if any of the merging companies
 * held the physical site card.
 */
export function autoMergeNonHavenCompanies(state: GameState, playerIndex: number): GameState {
  const player = state.players[playerIndex];
  if (player.companies.length < 2) return state;

  // Rule 2.IV.6.1: companies whose join would break a composition rule and
  // that still await the hazard player's choice of survivor are never joined.
  const awaitingChoice = companiesAwaitingForcedJoinChoice(state);

  // Group companies by site instance id, preserving encounter order.
  const groups = new Map<string, number[]>();
  for (let i = 0; i < player.companies.length; i++) {
    const c = player.companies[i];
    if (!c.currentSite) continue;
    if (awaitingChoice.has(c.id as string)) continue;
    // Left Behind (td-41): a "left behind" company only rejoins its original
    // company by explicit choice ("may rejoin"), so it is exempt from the
    // automatic same-site merge (rule 2.IV.6). The optional rejoin is offered
    // as a `left-behind-rejoin` resolution at the M/H→Site transition.
    if (c.leftBehind) continue;
    const key = c.currentSite.instanceId as string;
    const existing = groups.get(key);
    if (existing) {
      existing.push(i);
    } else {
      groups.set(key, [i]);
    }
  }

  // Collect indices to remove and the target index per group.
  const mergeMap = new Map<number, number[]>(); // target idx → source idxs to fold in
  for (const [siteInstanceId, indices] of groups) {
    if (indices.length < 2) continue;
    const firstIdx = indices[0];
    const siteDef = state.cardPool[player.companies[firstIdx].currentSite!.definitionId];
    const isHaven = siteDef && isSiteCard(siteDef) && siteDef.siteType === 'haven';
    if (isHaven) continue;
    mergeMap.set(firstIdx, indices.slice(1));
    logDetail(`Auto-merge rule 2.IV.6: ${indices.length} companies at non-haven site ${siteDef?.name ?? siteInstanceId} → joining into company ${player.companies[firstIdx].id as string}`);
  }

  if (mergeMap.size === 0) return state;

  const toRemove = new Set<number>();
  for (const sources of mergeMap.values()) for (const s of sources) toRemove.add(s);

  const companies: Company[] = [];
  for (let i = 0; i < player.companies.length; i++) {
    if (toRemove.has(i)) continue;
    const c = player.companies[i];
    const folds = mergeMap.get(i);
    if (!folds || folds.length === 0) {
      companies.push(c);
      continue;
    }
    let characters = [...c.characters];
    let siteCardOwned = c.siteCardOwned;
    let onGuardCards = [...c.onGuardCards];
    let hazards = [...c.hazards];
    for (const srcIdx of folds) {
      const src = player.companies[srcIdx];
      characters = [...characters, ...src.characters];
      siteCardOwned = siteCardOwned || src.siteCardOwned;
      onGuardCards = [...onGuardCards, ...src.onGuardCards];
      hazards = [...hazards, ...src.hazards];
    }
    companies.push({ ...c, characters, siteCardOwned, onGuardCards, hazards });
  }

  // Rule 2.IV.6 merges change every folded company's roster, so any
  // Fellowship (tw-240)-style permanent event bound to a merging company
  // must be swept, exactly like the explicit merge-companies action does.
  const affectedCompanyIds: CompanyId[] = [];
  for (const [targetIdx, sources] of mergeMap) {
    affectedCompanyIds.push(player.companies[targetIdx].id);
    for (const srcIdx of sources) affectedCompanyIds.push(player.companies[srcIdx].id);
  }

  const newPlayers: [PlayerState, PlayerState] = [state.players[0], state.players[1]];
  newPlayers[playerIndex] = { ...player, companies };
  let merged: GameState = { ...state, players: newPlayers };
  for (const [targetIdx, sources] of mergeMap) {
    merged = retargetMergedCompanyConstraints(
      merged, sources.map(i => player.companies[i].id), player.companies[targetIdx].id,
    );
  }
  return sweepCompanyMembershipChangedEvents(
    sweepAutoDiscardResourceEvents(sweepAutoDiscardHazards(merged)),
    affectedCompanyIds,
  );
}

/**
 * Company-targeted active constraints follow their company into a merge: when
 * `fromCompanyIds` fold into `toCompanyId` (explicit merge-companies, the
 * rule 2.IV.6 auto-merge, Left Behind td-41's rejoin), every constraint that
 * targets a folded company — or whose company-bound scope (`company-mh-phase`,
 * `company-site-phase`) names one — is retargeted to the surviving company.
 * Without this the constraint was stranded on the vanished company id: its
 * effect silently lapsed for the merged characters, and it could re-attach to
 * whatever company later reused the id.
 */
export function retargetMergedCompanyConstraints(
  state: GameState,
  fromCompanyIds: readonly CompanyId[],
  toCompanyId: CompanyId,
): GameState {
  const from = new Set<string>(fromCompanyIds.filter(id => id !== toCompanyId) as string[]);
  if (from.size === 0) return state;
  let changed = false;
  const activeConstraints = state.activeConstraints.map(c => {
    let next = c;
    if (c.target.kind === 'company' && from.has(c.target.companyId as string)) {
      next = { ...next, target: { kind: 'company', companyId: toCompanyId } };
    }
    if ((c.scope.kind === 'company-mh-phase' || c.scope.kind === 'company-site-phase') && from.has(c.scope.companyId as string)) {
      next = { ...next, scope: { ...c.scope, companyId: toCompanyId } };
    }
    if (next !== c) {
      changed = true;
      logDetail(`merge: constraint ${c.id as string} (${c.kind.type}) follows its company into ${toCompanyId as string}`);
    }
    return next;
  });
  return changed ? { ...state, activeConstraints } : state;
}

/**
 * Removes companies with no characters and returns their site cards
 * to the player's location deck or site discard pile.
 *
 * Rule 2.07: the site "must be immediately returned to its player's location
 * deck if it is untapped, discarded if it is tapped". *Discarded* means the
 * **site** discard pile — the pile `startDeckExhaust` returns to the location
 * deck — and not `discardPile`, which is the play deck's.
 *
 * Sending a site to the play deck's discard instead lost it twice over: it
 * could never come back as a site, and `completeDeckExhaust` shuffles that pile
 * into the play deck, so a site card ended up among the cards drawn.
 *
 * Why it matters beyond the tidiness: a player with no companies can only bring
 * a character into play at a site in their location deck, so every site that
 * leaks is a site they can never start a new company at — and a player who runs
 * out of havens cannot recover from losing their last character at all.
 *
 * This is not the only leak. Tracking every site instance through twelve
 * self-play games still shows a company dissolved during the organization phase
 * losing both its current and its destination site, before and after this fix
 * alike. That one is located but not diagnosed.
 */
export function cleanupEmptyCompanies(state: GameState): GameState {
  // Cross-player transfers collected while scanning each owner's empty
  // companies and applied after the per-player rebuild below: on-guard cards
  // and company-attached hazards belong to the dissolving company's OPPONENT,
  // so they cannot be routed inside the owner's own map callback.
  const handReturns: [CardInstance[], CardInstance[]] = [[], []];
  const hazardDiscards: [CardInstance[], CardInstance[]] = [[], []];
  // Company IDs are index-based and recycled by `nextCompanyId` once the
  // dissolved slot is gone from `player.companies` — a later split/merge can
  // reissue the exact same ID (e.g. "company-p1-2") for an unrelated company.
  // Any `activeConstraint` still targeting the dissolved company (River's
  // site-phase-do-nothing, etc.) must be dropped here, or it silently
  // reattaches to whichever future company inherits the recycled ID.
  const dissolvedCompanyIds = new Set<string>();
  const newPlayers = state.players.map((player, playerIdx) => {
    const emptyCompanies = player.companies.filter(c => c.characters.length === 0);
    const keptCompanies = player.companies.filter(c => c.characters.length > 0);
    for (const c of emptyCompanies) dissolvedCompanyIds.add(c.id as string);

    // Build a set of site instance IDs still claimed by a kept company —
    // as the site it is at (CoE rule 2.07: another company at the same site
    // keeps it in play) or as its planned destination. The physical card was
    // drawn from the location deck exactly once (see clearPlannedMovement's
    // symmetric guard), so returning it while a kept company's
    // destinationSite still holds the same instance would duplicate it:
    // once in the site deck, once in play.
    const occupiedSiteIds = new Set(
      keptCompanies.flatMap(c =>
        [c.currentSite?.instanceId as string, c.destinationSite?.instanceId as string].filter(Boolean)),
    );

    // Return sites from empty companies: tapped sites go to discard, untapped to site deck.
    // Skip if another company from the same player is still at that site.
    // Two empty companies can share one site instance (both moved to the same
    // site and were wiped out) — return it once, not once per company.
    const untappedSites: CardInstance[] = [];
    const tappedSites: CardInstance[] = [];
    const queuedCurrentSiteIds = new Set<string>();
    for (const c of emptyCompanies) {
      if (c.currentSite) {
        if (occupiedSiteIds.has(c.currentSite.instanceId as string)) {
          logDetail(`cleanupEmptyCompanies: site ${c.currentSite.instanceId as string} still occupied by another company — leaving in play`);
          continue;
        }
        if (queuedCurrentSiteIds.has(c.currentSite.instanceId as string)) continue;
        queuedCurrentSiteIds.add(c.currentSite.instanceId as string);
        const siteCardInst = toCardInstance(c.currentSite);
        if (c.currentSite.status === CardStatus.Tapped) {
          tappedSites.push(siteCardInst);
        } else {
          untappedSites.push(siteCardInst);
        }
      }
    }

    // Return each empty company's *planned* destination too. `plan-movement`
    // draws the destination out of the site deck and stores it only on the
    // company (reducer-organization.ts), so dropping the company without
    // returning it deletes that site instance from the game — the leak the
    // docstring above records. Mirror `clearPlannedMovement`: return it unless a
    // surviving company still holds the same instance (as its current or its own
    // destination site), and dedupe against the current sites already queued so a
    // shared instance is returned once. Destinations are never entered, so they
    // are untapped and go back to the location deck.
    const returningSiteIds = new Set<string>(
      [...untappedSites, ...tappedSites].map(s => s.instanceId as string),
    );
    for (const c of emptyCompanies) {
      const dest = c.destinationSite;
      if (!dest) continue;
      const id = dest.instanceId as string;
      if (occupiedSiteIds.has(id) || returningSiteIds.has(id)) continue;
      if (keptCompanies.some(k => k.destinationSite?.instanceId === dest.instanceId)) continue;
      returningSiteIds.add(id);
      const destInst = toCardInstance(dest);
      if (dest.status === CardStatus.Tapped) {
        tappedSites.push(destInst);
      } else {
        untappedSites.push(destInst);
      }
    }

    const newSiteDeck = [...player.siteDeck, ...untappedSites];

    // A dissolving company can still carry the opponent's cards, and dropping
    // the company must not drop them (no card instance may ever disappear):
    // - On-guard cards return to the hazard player's hand, exactly as the
    //   site-phase cleanup (`returnOnGuardCardsToHand`) would have done had
    //   the company survived to the end of its site phase.
    // - Company-targeting hazards in play are discarded to the hazard
    //   player's discard pile, the company they targeted having ceased to
    //   exist. Both routes go to the dissolving company owner's opponent —
    //   the player who placed them there.
    const opponentIdx = playerIdx === 0 ? 1 : 0;
    for (const c of emptyCompanies) {
      for (const og of c.onGuardCards) {
        logDetail(`cleanupEmptyCompanies: returning on-guard card ${og.instanceId as string} from dissolved company ${c.id as string} to the hazard player's hand`);
        handReturns[opponentIdx].push(toCardInstance(og));
      }
      for (const hz of c.hazards) {
        logDetail(`cleanupEmptyCompanies: discarding company hazard ${hz.instanceId as string} from dissolved company ${c.id as string} to the hazard player's discard pile`);
        hazardDiscards[opponentIdx].push(toCardInstance(hz));
      }
    }

    // CoE rule 2.07: permanent-events bound to a now-empty company are discarded.
    const emptyCompanyIds = new Set(emptyCompanies.map(c => c.id as string));
    const boundToEmpty = player.cardsInPlay.filter(c => c.companyId && emptyCompanyIds.has(c.companyId as string));
    const remainingCardsInPlay = player.cardsInPlay.filter(c => !c.companyId || !emptyCompanyIds.has(c.companyId as string));
    if (boundToEmpty.length > 0) {
      logDetail(`cleanupEmptyCompanies: discarding ${boundToEmpty.length} permanent-event(s) bound to empty company/companies`);
    }

    const newSiteDiscardPile = [...player.siteDiscardPile, ...tappedSites];
    const newDiscardPile = [...player.discardPile, ...boundToEmpty.map(toCardInstance)];

    return {
      ...player,
      companies: keptCompanies,
      siteDeck: newSiteDeck,
      siteDiscardPile: newSiteDiscardPile,
      discardPile: newDiscardPile,
      cardsInPlay: remainingCardsInPlay,
    };
  });

  const mergedPlayers = newPlayers.map((p, i) => (
    handReturns[i].length === 0 && hazardDiscards[i].length === 0
      ? p
      : { ...p, hand: [...p.hand, ...handReturns[i]], discardPile: [...p.discardPile, ...hazardDiscards[i]] }
  ));

  const survivingConstraints = dissolvedCompanyIds.size === 0
    ? state.activeConstraints
    : state.activeConstraints.filter((c: ActiveConstraint) => {
      if (c.target.kind !== 'company' || !dissolvedCompanyIds.has(c.target.companyId as string)) return true;
      logDetail(`cleanupEmptyCompanies: dropping constraint ${c.id as string} (${c.kind.type}) targeting dissolved company ${c.target.companyId as string}`);
      return false;
    });

  const cleanedState: GameState = {
    ...state,
    players: [mergedPlayers[0], mergedPlayers[1]],
    activeConstraints: survivingConstraints,
  };
  return reindexActiveCompanyAfterCleanup(state, cleanedState);
}

/**
 * Companies are removed from the array by a plain filter, so any company
 * after a removed one shifts to a lower index. The movement/hazard and site
 * phases track "the company currently being processed" purely by
 * `activeCompanyIndex`, and every dissolved-company check scattered through
 * those phases tests `!companies[activeCompanyIndex]` — which only fires
 * correctly if the dissolved company was the last one in the array. If the
 * active company dissolves mid-phase (e.g. its last character dies to a
 * corruption check) while a later sibling company still exists, that sibling
 * silently shifts into the active company's old slot, and the phase mistakes
 * the sibling for the company that just finished — skipping the sibling's
 * own movement/hazard or site phase entirely for the turn.
 *
 * Re-resolve `activeCompanyIndex` by company identity here, the single choke
 * point where the companies array can shrink, so callers keep seeing a
 * correct index (or a correct out-of-bounds sentinel when the active company
 * itself was the one removed).
 */
function reindexActiveCompanyAfterCleanup(before: GameState, after: GameState): GameState {
  const activeCompanyIndex = (before.phaseState as { activeCompanyIndex?: number }).activeCompanyIndex;
  if (activeCompanyIndex === undefined || !before.activePlayer) return after;

  const beforePlayer = playerById(before, before.activePlayer);
  const activeCompanyId = beforePlayer?.companies[activeCompanyIndex]?.id;
  if (!activeCompanyId) return after;

  const afterPlayer = playerById(after, before.activePlayer);
  const newIndex = afterPlayer?.companies.findIndex(c => c.id === activeCompanyId) ?? -1;
  if (newIndex === activeCompanyIndex) return after;

  const resolvedIndex = newIndex >= 0 ? newIndex : (afterPlayer?.companies.length ?? activeCompanyIndex);
  logDetail(`cleanupEmptyCompanies: re-resolved activeCompanyIndex ${activeCompanyIndex} → ${resolvedIndex} for company ${activeCompanyId as string} after company removal shifted the array`);
  const patchedPhaseState = {
    ...(after.phaseState as { activeCompanyIndex?: number }),
    activeCompanyIndex: resolvedIndex,
  } as GameState['phaseState'];
  return { ...after, phaseState: patchedPhaseState };
}

/**
 * Outcome applied by {@link sweepCharacterAttachments} to each selected
 * attachment: discard it to the bearer's owner's discard pile
 * (`'discard-own'`), discard it to the opponent's discard pile
 * (`'discard-opponent'` — attached hazards are owned by the hazard player),
 * or tap it in place (`'tap'`).
 */
type SweepAttachmentOutcome = 'discard-own' | 'discard-opponent' | 'tap';

/**
 * Shared skeleton for the player × company × character × attachment sweeps
 * ({@link sweepAutoDiscardHazards}, {@link sweepAutoDiscardResourceEvents},
 * {@link sweepTapAtSiteItems}). Walks both players' companies and each
 * company member's `slot` attachments, collecting the attachments the
 * selector accepts, then applies `outcome` to them.
 *
 * `selectFor` is a curried per-company factory: it receives the company (and
 * its player) and returns a per-character factory — or `null` to skip the
 * company entirely — which in turn yields the per-attachment predicate. The
 * currying lets callers hoist per-company pre-passes (e.g. company mind
 * totals, current-site lookup) and per-character context (e.g. the bearer's
 * own mind) out of the innermost attachment loop.
 *
 * The no-card-may-disappear invariant is upheld: a discarded attachment is
 * removed from the character and appended to exactly one discard pile
 * (chosen by `outcome`); a tapped attachment stays on the character. When
 * nothing matches, the input `state` is returned by reference (no
 * allocation).
 */
function sweepCharacterAttachments(
  state: GameState,
  slot: 'hazards' | 'items',
  outcome: SweepAttachmentOutcome,
  selectFor: (
    company: Company,
    player: PlayerState,
  ) => ((char: CharacterInPlay, charId: CardInstanceId) => (attachment: CardInPlay | ItemInPlay) => boolean) | null,
): GameState {
  let changed = false;
  const newPlayers = clonePlayers(state);

  for (let pi = 0; pi < 2; pi++) {
    const player = newPlayers[pi];
    for (const company of player.companies) {
      const selectorFor = selectFor(company, player);
      if (!selectorFor) continue;
      for (const charId of company.characters) {
        const char = player.characters[charId];
        if (!char) continue;
        const select = selectorFor(char, charId);
        const attachments = char[slot] as readonly (CardInPlay | ItemInPlay)[];
        const selected = new Set<string>();
        for (const attachment of attachments) {
          if (select(attachment)) selected.add(attachment.instanceId as string);
        }
        if (selected.size === 0) continue;
        changed = true;

        const newList = outcome === 'tap'
          ? attachments.map(a => selected.has(a.instanceId as string) ? { ...a, status: CardStatus.Tapped } : a)
          : attachments.filter(a => !selected.has(a.instanceId as string));
        const updatedChar: CharacterInPlay = slot === 'hazards'
          ? { ...char, hazards: newList as readonly CardInPlay[] }
          : { ...char, items: newList as readonly ItemInPlay[] };
        newPlayers[pi] = {
          ...newPlayers[pi],
          characters: { ...newPlayers[pi].characters, [charId]: updatedChar },
        };

        if (outcome !== 'tap') {
          const discarded = attachments.filter(a => selected.has(a.instanceId as string));
          // 'discard-opponent': hazards are owned by the opponent
          // (hazard player = 1 - pi); resource events go to their own
          // player's pile.
          const pileIdx = outcome === 'discard-own' ? pi : 1 - pi;
          newPlayers[pileIdx] = {
            ...newPlayers[pileIdx],
            discardPile: [...newPlayers[pileIdx].discardPile, ...discarded.map(toCardInstance)],
          };
        }
      }
    }
  }

  return changed ? { ...state, players: [newPlayers[0], newPlayers[1]] as unknown as typeof state.players } : state;
}

/**
 * Fires the `company-composition-changed` event against every attached
 * hazard carrying an `on-event` + self-discard `move` effect for that event.
 * When the effect's `when` condition is met, the hazard is discarded to
 * its owner's discard pile — the same pattern Treebeard uses for
 * `company-arrives-at-site`, reused here for hazards that care about
 * company size (e.g. Alone and Unadvised).
 */
export function sweepAutoDiscardHazards(state: GameState): GameState {
  return sweepCharacterAttachments(state, 'hazards', 'discard-opponent', company => {
    const companyCharCount = company.characters.length;
    return (_char, charId) => hazard => {
      const hDef = defById(state, hazard.definitionId);
      // Match a self-discard `move` (the hazard discards itself to its
      // owner's discard pile) gated on the company-size `when` condition.
      const ctx = { company: { characterCount: companyCharCount } };
      const trigger = getOnEventEffects(hDef, 'company-composition-changed').find(
        e => isSelfDiscardMove(e.apply) && !!e.when && matchesCondition(e.when, ctx),
      );
      if (!trigger) return false;
      logDetail(`self-discard move: "${hDef?.name}" on ${charId as string} (company size ${companyCharCount})`);
      return true;
    };
  });
}

/**
 * Sweeps resource permanent events attached to characters' `items` slots that
 * carry `on-event: company-composition-changed` + a `move self→discard` apply.
 *
 * Mirrors {@link sweepAutoDiscardHazards} but for resource-side events. The
 * context extended with `company.hasHigherMindThanBearer` lets cards like
 * *By the Ringwraith's Word* declare a conditional auto-discard.
 *
 * `hasHigherMindThanBearer` is `true` when any other character in the bearer's
 * company has a non-null `mind` value strictly greater than the bearer's own
 * non-null `mind`. Both sides must have numeric minds; null-mind avatars do not
 * participate in the comparison.
 *
 * Call after any action that changes a company's character roster.
 */
export function sweepAutoDiscardResourceEvents(state: GameState): GameState {
  return sweepCharacterAttachments(state, 'items', 'discard-own', (company, player) => {
    const companyCharCount = company.characters.length;

    // Pre-compute mind values for all characters in this company
    const companyMinds: number[] = [];
    for (const chId of company.characters) {
      const ch = player.characters[chId];
      if (!ch) continue;
      const chDef = state.cardPool[ch.definitionId];
      const mind = chDef && 'mind' in chDef && typeof (chDef as { mind: unknown }).mind === 'number'
        ? (chDef as { mind: number }).mind
        : null;
      if (mind !== null) companyMinds.push(mind);
    }

    return (char, charId) => {
      // Determine bearer's mind for higher-mind comparison
      const bearerDef = state.cardPool[char.definitionId];
      const bearerMind = bearerDef && 'mind' in bearerDef && typeof (bearerDef as { mind: unknown }).mind === 'number'
        ? (bearerDef as { mind: number }).mind
        : null;
      const hasHigherMindThanBearer = bearerMind !== null
        && companyMinds.some(m => m > bearerMind);

      const ctx = { company: { characterCount: companyCharCount, hasHigherMindThanBearer } };

      return item => {
        const itemDef = defById(state, item.definitionId);
        const trigger = getOnEventEffects(itemDef, 'company-composition-changed').find(
          e => isSelfDiscardMove(e.apply) && !!e.when && matchesCondition(e.when, ctx),
        );
        if (!trigger) return false;
        logDetail(`sweepAutoDiscardResourceEvents: "${itemDef?.name}" on ${charId as string} (hasHigherMind=${hasHigherMindThanBearer})`);
        return true;
      };
    };
  });
}

/**
 * `postReduce` sweep: taps every untapped item in a character's `items`
 * whose definition carries a `tap-at-site` effect once the bearer's company
 * currently sits at one of the named sites. A level-triggered check (not an
 * arrival-edge trigger) re-run after every action, so it catches arrival,
 * staying put, and a company that was already at the site when the card was
 * played — matching "if bearer is ever at <site>" card text. Pairing the
 * card with `play-flag: "no-auto-untap"` (checked separately by
 * `handleUntap`, `reducer-untap.ts`) makes the tap permanent.
 *
 * Used by Map to Mithril (td-133): "Tap Map to Mithril if bearer is ever at
 * Moria; this card never untaps."
 */
export function sweepTapAtSiteItems(state: GameState): GameState {
  return sweepCharacterAttachments(state, 'items', 'tap', company => {
    if (!company.currentSite) return null;
    const siteDef = defById(state, company.currentSite.definitionId);
    const siteName = siteDef?.name;
    if (!siteName) return null;

    return (_char, charId) => item => {
      if (item.status !== CardStatus.Untapped) return false;
      const itemDef = defById(state, item.definitionId);
      const trigger = (getCardEffects(itemDef) as CardEffect[]).find(
        (e): e is import('../types/effects.js').TapAtSiteEffect =>
          e.type === 'tap-at-site' && e.siteNames.includes(siteName),
      );
      if (!trigger) return false;
      logDetail(`sweepTapAtSiteItems: tapping "${itemDef?.name}" on ${charId as string} — bearer at ${siteName}`);
      return true;
    };
  });
}

/**
 * Post-action housekeeping primitive: discard every in-play card matching
 * `predicate` from each player's `cardsInPlay` into that **same** player's
 * `discardPile`. Returns the (possibly unchanged) state together with the
 * instance ids that were discarded, so callers that must also prune dependent
 * state (e.g. {@link discardOrphanedSiteAttachedEvents}, which clears the
 * discarded cards' `activeConstraints`) can do so.
 *
 * When nothing matches, the returned `state` is the **same reference** as the
 * input (no allocation), preserving reducer identity for no-op sweeps.
 * `onDiscard` is invoked once per matched card, in `cardsInPlay` order, before
 * the card is moved — use it for per-card logging.
 *
 * Centralizes the "partition `cardsInPlay` by a predicate, route matches to
 * discard" skeleton shared by the company/leader/orphan-event sweeps. The
 * no-card-may-disappear invariant is upheld: every card removed from
 * `cardsInPlay` is appended to `discardPile`.
 */
export function discardCardsInPlayWhere(
  state: GameState,
  predicate: (card: CardInPlay, player: PlayerState) => boolean,
  onDiscard?: (card: CardInPlay, player: PlayerState) => void,
): { readonly state: GameState; readonly removedInstanceIds: readonly CardInstanceId[] } {
  let changed = false;
  const removedInstanceIds: CardInstanceId[] = [];
  const newPlayers = clonePlayers(state);

  for (let pi = 0; pi < 2; pi++) {
    const player = newPlayers[pi];
    const matched = player.cardsInPlay.filter(c => predicate(c, player));
    if (matched.length === 0) continue;
    changed = true;
    const matchedSet = new Set(matched.map(c => c.instanceId as string));
    for (const card of matched) {
      removedInstanceIds.push(card.instanceId);
      onDiscard?.(card, player);
    }
    newPlayers[pi] = {
      ...player,
      cardsInPlay: player.cardsInPlay.filter(c => !matchedSet.has(c.instanceId as string)),
      discardPile: [...player.discardPile, ...matched.map(toCardInstance)],
    };
  }

  if (!changed) return { state, removedInstanceIds };
  return {
    state: { ...state, players: [newPlayers[0], newPlayers[1]] as unknown as typeof state.players },
    removedInstanceIds,
  };
}

/**
 * Whether `company` (owned by `player`) contains a character whose printed
 * `race` equals `race`. Shared by the {@link ProhibitCompanyEventsEffect}
 * machinery (Stormcrow td-73) to detect "a company with a Wizard".
 */
export function companyContainsRace(
  state: GameState,
  player: PlayerState,
  company: Company,
  race: Race,
): boolean {
  return company.characters.some(cId => {
    const ch = player.characters[cId];
    if (!ch) return false;
    const def = defById(state, ch.definitionId);
    return !!def && isCharacterCard(def) && def.race === race;
  });
}

/**
 * Collects the races prohibited by every in-play
 * {@link ProhibitCompanyEventsEffect} (Stormcrow td-73), across both players'
 * `cardsInPlay`. A card still resolving a `trigger-attack-on-play` keep is
 * skipped (its ongoing effects are suppressed until the keep is confirmed).
 */
function collectProhibitedCompanyEventRaces(state: GameState): Race[] {
  const races: Race[] = [];
  for (const { card, effect } of inPlayEffects(state, 'prohibit-company-events')) {
    if (!card.pendingTriggerAttack) races.push(effect.companyHasRace);
  }
  return races;
}

/**
 * Whether a resource permanent-event played on the company as a whole (e.g.
 * Fellowship tw-240) may **not** be played on `company` (owned by `player`)
 * because an in-play {@link ProhibitCompanyEventsEffect} (Stormcrow td-73)
 * targets a race present in the company. Consulted by the organization-phase
 * `play-target: company` emitter.
 */
export function isCompanyEventPlayProhibited(
  state: GameState,
  player: PlayerState,
  company: Company,
): boolean {
  const races = collectProhibitedCompanyEventRaces(state);
  return races.some(race => companyContainsRace(state, player, company, race));
}

/**
 * `postReduce` sweep: while a {@link ProhibitCompanyEventsEffect} (Stormcrow
 * td-73) is in play, discard every resource permanent-event bound to a
 * matching company (a company containing a prohibited race) to its owner's
 * discard pile. Runs continuously so it also catches a matching character
 * joining a company that already carries such an event. Company-bound
 * resource permanent-events are exactly the "played on the company as a whole"
 * cards (Fellowship); character-attached permanent-events (which set
 * `attachedTo`, not `companyId`) are untouched.
 */
export function sweepProhibitedCompanyEvents(state: GameState): GameState {
  const races = collectProhibitedCompanyEventRaces(state);
  if (races.length === 0) return state;
  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    (card, player) => {
      if (card.companyId === undefined) return false;
      const def = defById(state, card.definitionId);
      if (!def) return false;
      if (def.cardType !== 'hero-resource-event' && def.cardType !== 'minion-resource-event') return false;
      if ((def as { eventType?: string }).eventType !== 'permanent') return false;
      const company = player.companies.find(c => c.id === card.companyId);
      if (!company) return false;
      return races.some(race => companyContainsRace(state, player, company, race));
    },
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`Stormcrow: discarding company-bound resource event "${def?.name ?? card.definitionId}" — company has a prohibited race`);
    },
  );
  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * The company-roster `on-event` names a company-bound permanent event can
 * self-discard on:
 *
 * - `company-membership-changes` — any character or ally joins or leaves the
 *   company (Fellowship tw-240). Its optional `when` is evaluated against
 *   `{ company: { hasWizard } }` (the *post-change* composition), so Palm to
 *   Palm (dm-153) discards only when the change leaves a Wizard present.
 * - `character-leaves-company` — a *character* departs (split-off, move,
 *   discard, elimination, return to hand, influenced away); joins and merges
 *   into the company do not count. Swarm of Bats (le-237).
 * - `character-splits-off-company` — CoE rule 2.II.3.6/2.II.3.6.1 "splits off
 *   into another company" (`split-company` / `move-to-company` source). A
 *   company-bound event normally stays with the original company through a
 *   split, so this only matters for card text overriding that (Palm to Palm).
 * - `leader-leaves-company` — a leader leaves (Orders from Lugbúrz as-94).
 */
export type CompanyRosterEvent =
  | 'company-membership-changes'
  | 'character-leaves-company'
  | 'character-splits-off-company'
  | 'leader-leaves-company';

/**
 * Fires `eventName` against every company-targeted permanent event
 * (cardsInPlay whose `companyId` is in `companyIds`) carrying an
 * `on-event: <eventName>` + self-discard `move` apply, discarding it. When
 * `whenCtx` is given, an effect's optional `when` is matched against the
 * context it builds for the card's company; without it, `when` is ignored.
 */
export function sweepCompanyBoundSelfDiscard(
  state: GameState,
  eventName: CompanyRosterEvent,
  companyIds: readonly CompanyId[],
  whenCtx?: (player: PlayerState, company: Company) => Record<string, unknown>,
): GameState {
  if (companyIds.length === 0) return state;
  const affected = new Set(companyIds.map(id => id as string));
  return discardCardsInPlayWhere(
    state,
    (card, player) => {
      if (!affected.has(card.companyId as string)) return false;
      const def = defById(state, card.definitionId);
      const effect = getOnEventEffects(def, eventName).find(e => isSelfDiscardMove(e.apply));
      if (!effect) return false;
      if (!effect.when || !whenCtx) return true;
      const company = player.companies.find(c => c.id === card.companyId);
      return !!company && matchesCondition(effect.when, whenCtx(player, company));
    },
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`${eventName}: discarding "${def?.name}" (company ${card.companyId as string})`);
    },
  ).state;
}

/**
 * Fires `company-membership-changes` (with its `{ company.hasWizard }` `when`
 * context) on `companyIds`. Call after any join or leave that has no further
 * departure events — otherwise use {@link sweepDepartureEvents}.
 */
export function sweepCompanyMembershipChangedEvents(
  state: GameState,
  companyIds: readonly CompanyId[],
): GameState {
  return sweepCompanyBoundSelfDiscard(
    state,
    'company-membership-changes',
    companyIds,
    (player, company) => ({ company: { hasWizard: companyHasWizard(state, player, company) } }),
  );
}

/**
 * Runs the company-roster self-discard sweeps (see {@link CompanyRosterEvent})
 * after characters/allies left `companyIds`, in rule order:
 * `company-membership-changes` (also on `joinedCompanyIds`), then
 * `character-splits-off-company` if `splitOff`, `character-leaves-company`
 * unless `characterLeft` is false (only an ally left), and
 * `leader-leaves-company` if `leaderLeft`.
 *
 * Call after any action that changes a company's character or ally roster.
 */
export function sweepDepartureEvents(
  state: GameState,
  companyIds: readonly CompanyId[],
  opts: { splitOff?: boolean; characterLeft?: boolean; leaderLeft?: boolean; joinedCompanyIds?: readonly CompanyId[] } = {},
): GameState {
  let result = sweepCompanyMembershipChangedEvents(state, [...companyIds, ...(opts.joinedCompanyIds ?? [])]);
  if (opts.splitOff) result = sweepCompanyBoundSelfDiscard(result, 'character-splits-off-company', companyIds);
  if (opts.characterLeft !== false) result = sweepCompanyBoundSelfDiscard(result, 'character-leaves-company', companyIds);
  if (opts.leaderLeft) result = sweepCompanyBoundSelfDiscard(result, 'leader-leaves-company', companyIds);
  return result;
}

/**
 * Discard any faction held under a leader's control (`controlledBy` set, the LE
 * "Orcs of Udûn"-style factions) whose controlling character is no longer in
 * that player's `characters` — i.e. the leader has **left play** (eliminated,
 * influenced away, etc.). Implements "Discard the faction if the leader … leaves
 * play." Runs as post-action housekeeping so every removal path is covered by a
 * single chokepoint; the "leader moves" half is handled at M/H step 8.
 */
export function discardOrphanedControlledFactions(state: GameState): GameState {
  return discardCardsInPlayWhere(
    state,
    (card, player) => card.controlledBy !== undefined && !player.characters[card.controlledBy],
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`leader-control: discarding "${def?.name ?? card.definitionId}" — controlling leader left play`);
    },
  ).state;
}

/**
 * True when a site-bound permanent event's card text keeps its bound site
 * permanent — "This site is never discarded or returned to its location deck."
 * Such a card is exempt from the site-attached orphan sweep (it persists while
 * its site is unoccupied) and its bound origin site is always returned to the
 * owner's location deck rather than discarded when a company leaves it. Shared
 * by Caverns Unchoked (ba-51, `surface-region-adjacency`), Breach the Hold
 * (ba-50, `surface-site-roll-zero`), Roots of the Earth (ba-74,
 * `site-instance-transform`), and Eddy in Fate's Tide (ba-57, `eddy-lock`,
 * "This site is never discarded").
 *
 * Also true for Girdle of Radagast (wh-110, `region-type-conversion`): a
 * permanent Fallen-wizard **stage** resource bound to a Wizardhaven purely to
 * anchor its region-conversion effect. It contributes stage points for the rest
 * of the game and must persist when the company leaves the haven, so it is
 * exempt from the orphan sweep (the haven itself is never discarded regardless).
 *
 * Also true for Mallorn (dm-148, `site-always-returns-to-deck` add-constraint):
 * "If Bag End is discarded, return it to its location deck" — the bound site
 * is never truly out of circulation, so the enchantment persists across
 * visits (haven-for-healing/character-play, untaps-in-untap-phase, and the
 * Hobbit-faction marshalling bonus) rather than being swept the moment the
 * company departs.
 */
export function cardKeepsBoundSitePermanent(def: CardDefinition | null | undefined): boolean {
  return getCardEffects(def).some(
    e => e.type === 'surface-region-adjacency'
      || e.type === 'surface-site-roll-zero'
      || (e.type === 'site-instance-transform' && !e.discardWithSite)
      || e.type === 'eddy-lock'
      || e.type === 'site-lock'
      || e.type === 'region-type-conversion'
      // Long Grievous Siege (ba-40): the besieged Border-hold is off to the
      // side and never any company's current site, so the host must not be
      // swept as a site-attached orphan.
      || e.type === 'faction-siege'
      || (e.type === 'on-event' && e.apply.type === 'add-constraint' && e.apply.constraint === 'site-always-returns-to-deck'),
  );
}

/**
 * Whether the given site *definition* never untaps for `forPlayer` — i.e. that
 * player's `cardsInPlay` holds a bound (`attachedToSite === siteDefId`),
 * non-`pendingTriggerAttack` card carrying an `eddy-lock` (ba-57) or `site-lock`
 * (ba-72) effect. Used at re-placement (mh-hazard-play step 8) so the owner's
 * company arrives at a version of the locked site **tapped** ("never untaps for
 * you"). The engine never untaps a stationary site, so re-placement is the only
 * refresh point.
 */
export function siteNeverUntapsForOwner(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
  forPlayer: PlayerId,
): boolean {
  if (!siteDefId) return false;
  const owner = state.players.find(p => p.id === forPlayer);
  if (!owner) return false;
  return owner.cardsInPlay.some(c => {
    if (c.attachedToSite !== siteDefId || c.pendingTriggerAttack) return false;
    return getCardEffects(defById(state, c.definitionId)).some(
      e => e.type === 'eddy-lock' || e.type === 'site-lock',
    );
  });
}

/**
 * Sum of the `factionInfluenceModifier` of every in-play `site-lock` (People
 * Diminished ba-72) or `faction-siege` (Long Grievous Siege ba-40) card of
 * either player bound to the given site and not still `pendingTriggerAttack`.
 * Both cards read "-5 … at any version of this site", and hero/minion twins of
 * a site use distinct definition ids, so the binding is matched by the bound
 * site's printed *name* (definition-id equality is a fast path of that).
 * Applied to the faction-influence need in the site-phase legal-action path
 * and to the roll in `resolveInfluenceAttemptRoll`.
 */
export function siteFactionInfluenceModifier(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
): number {
  if (!siteDefId) return 0;
  const siteName = defById(state, siteDefId)?.name;
  let total = 0;
  for (const p of state.players) {
    for (const c of p.cardsInPlay) {
      if (c.attachedToSite === undefined || c.pendingTriggerAttack) continue;
      const boundMatches = c.attachedToSite === siteDefId
        || (siteName !== undefined && defById(state, c.attachedToSite)?.name === siteName);
      if (!boundMatches) continue;
      for (const e of getCardEffects(defById(state, c.definitionId))) {
        if (e.type === 'site-lock' && typeof e.factionInfluenceModifier === 'number') {
          total += e.factionInfluenceModifier;
        } else if (e.type === 'faction-siege') {
          total += e.factionInfluenceModifier;
        }
      }
    }
  }
  return total;
}

/**
 * Every in-play card of either player besieging `siteDefId` (bound via
 * `CardInPlay.attachedToSite`, not still `pendingTriggerAttack`) that carries a
 * `site-phase-start-attack` effect — the attacks a company at that site must
 * face at the beginning of its site phase, before deciding whether to enter
 * (Siege tw-87). Returned in `cardsInPlay` order so the sequence a company
 * faces is stable across recomputations.
 */
export function siteStartOfPhaseAttacks(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
): readonly { readonly cardInstanceId: CardInstanceId; readonly effect: import('../types/effects.js').SitePhaseStartAttackEffect }[] {
  if (!siteDefId) return [];
  const out: { cardInstanceId: CardInstanceId; effect: import('../types/effects.js').SitePhaseStartAttackEffect }[] = [];
  for (const { card: c, effect } of inPlayEffects(state, 'site-phase-start-attack')) {
    if (c.attachedToSite === siteDefId && !c.pendingTriggerAttack) out.push({ cardInstanceId: c.instanceId, effect });
  }
  return out;
}

/**
 * Every in-play card of either player besieging `siteDefId` that carries a
 * `company-movement-roll` effect — the end-of-organization-phase rolls a
 * company at that site must make to keep its movement (Siege tw-87).
 */
export function siteMovementRolls(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
): readonly {
  readonly cardInstanceId: CardInstanceId;
  readonly sourceDefinitionId: CardDefinitionId;
  readonly effect: import('../types/effects.js').CompanyMovementRollEffect;
}[] {
  if (!siteDefId) return [];
  const out: {
    cardInstanceId: CardInstanceId;
    sourceDefinitionId: CardDefinitionId;
    effect: import('../types/effects.js').CompanyMovementRollEffect;
  }[] = [];
  for (const { card: c, effect } of inPlayEffects(state, 'company-movement-roll')) {
    if (c.attachedToSite !== siteDefId || c.pendingTriggerAttack) continue;
    out.push({ cardInstanceId: c.instanceId, sourceDefinitionId: c.definitionId, effect });
  }
  return out;
}

/**
 * Aggregated anti-minion flags of every in-play `site-lock` card (of either
 * player) bound to the given site *definition* (and not still
 * `pendingTriggerAttack`). No Strangers at this Time (as-51) sets both flags:
 * against a minion (Ringwraith) company at any version of the bound site,
 * `convertDetainment` makes the site's detainment automatic-attacks resolve as
 * normal attacks, and `duplicateFirstAutoAttack` adds one exact copy of the
 * site's first automatic-attack. Both are gated on the defending company's
 * alignment by the caller (`reducer-site.ts`).
 */
export function siteLockAntiMinion(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
): { convertDetainment: boolean; duplicateFirstAutoAttack: boolean } {
  const result = { convertDetainment: false, duplicateFirstAutoAttack: false };
  if (!siteDefId) return result;
  for (const { card: c, effect: e } of inPlayEffects(state, 'site-lock')) {
    if (c.attachedToSite !== siteDefId || c.pendingTriggerAttack) continue;
    if (e.convertDetainmentVsMinion) result.convertDetainment = true;
    if (e.duplicateFirstAutoAttackVsMinion) result.duplicateFirstAutoAttack = true;
  }
  return result;
}

/**
 * The `eddy-lock` effect of an Eddy in Fate's Tide (ba-57) permanent-event that
 * is in play and bound to the given site *definition* — i.e. some player's
 * `cardsInPlay` holds a card whose `attachedToSite` equals `siteDefId` and which
 * carries an `eddy-lock` effect (and is not still `pendingTriggerAttack`).
 * Returns the effect (for its `taxTapCharacters`) or `undefined`.
 *
 * Scans **both** players so the tax applies to any company at any version of the
 * bound site definition, regardless of which player owns the Eddy. When
 * `forPlayer` is given, only that player's copies are considered — used for the
 * owner-only "never untaps for you" placement check.
 */
export function siteEddyLock(
  state: GameState,
  siteDefId: CardDefinitionId | undefined,
  forPlayer?: PlayerId,
): import('../types/effects.js').EddyLockEffect | undefined {
  if (!siteDefId) return undefined;
  for (const p of state.players) {
    if (forPlayer !== undefined && p.id !== forPlayer) continue;
    for (const c of p.cardsInPlay) {
      if (c.attachedToSite !== siteDefId || c.pendingTriggerAttack) continue;
      const eff = findCardEffect(defById(state, c.definitionId), 'eddy-lock');
      if (eff) return eff;
    }
  }
  return undefined;
}

/**
 * Discards site-bound permanent events whose site has left play. A card with
 * `attachedToSite` set models a permanent event that transforms a specific
 * site (Hold Rebuilt and Repaired, as-88 — "Discard this card when the site
 * is discarded or returned to its location deck"). The site is considered
 * gone once no company on either side has that definition id as its
 * `currentSite` **or** its declared `destinationSite` (M/H step 8 returns an
 * untapped non-haven origin to the location deck or discards a tapped one).
 * The destination counts because a revealed destination site card is already
 * on the table during the movement/hazard phase — that is exactly when a
 * site-targeting *hazard* binds to it (Nature's Revenge wh-27), well before
 * the company arrives and it becomes the current site. When a bound card is
 * discarded, every active constraint it sourced (the site-type override and
 * the auto-attacks-detainment flag) is cleared so the transformation does not
 * outlive the card.
 *
 * Runs as a post-action sweep alongside {@link discardOrphanedControlledFactions}.
 */
/**
 * True if `characterId` is currently held "off to the side" as a prisoner —
 * by a hazard host (Troll-purse dm-95 and other prisoner-taking cards), by
 * Press-gangers (ba-22), or captured by a bearer. Per CoE 3.III.4 such a
 * character "cannot be affected except by cards that specifically affect
 * prisoners", so ordinary character-targeting plays must skip it.
 */
export function isCharacterHeldPrisoner(state: GameState, characterId: CardInstanceId): boolean {
  if (state.hazardHosts.some(h => h.prisoners.includes(characterId))) return true;
  return state.activeConstraints.some(
    c => c.target.kind === 'character'
      && c.target.characterId === characterId
      && (c.kind.type === 'character-is-prisoner' || c.kind.type === 'character-pressed' || c.kind.type === 'character-captured-by-bearer'),
  );
}

/**
 * The prisoners that the player at `playerIndex` may rescue at the company's
 * current site (CoE rule 8.36): a hazard host whose `rescueSiteCard` matches
 * the company's current site location and that holds at least one prisoner
 * owned by the player. Prisoners are held off to the side at the rescue site
 * (CoE 3.III.1), not in any company, so any of the player's companies that
 * enters the site may rescue them. Returns the host instance and the
 * rescuable prisoner ids, or null if no rescue is available. Shared by the
 * legal-action layer (which offers `rescue-prisoner`) and the reducer (which
 * resolves it).
 */
export function rescuablePrisonersAtSite(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
): { hostInstanceId: CardInstanceId; prisonerIds: readonly CardInstanceId[] } | null {
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  if (!company?.currentSite) return null;
  const siteDefId = company.currentSite.definitionId;
  for (const host of state.hazardHosts) {
    if (host.prisoners.length === 0) continue;
    if (host.rescueSiteCard.definitionId !== siteDefId) continue;
    const prisonerIds = host.prisoners.filter(p => player.characters[p] !== undefined);
    if (prisonerIds.length > 0) {
      return { hostInstanceId: host.hostCard.instanceId, prisonerIds };
    }
  }
  return null;
}

/**
 * Drop `characterId` from whichever hazard host holds it prisoner — e.g. a
 * prisoner eliminated by a periodic body check (Spells of the Barrow-wights
 * dm-90's `untapBodyCheck`) rather than freed by a rescue-attack. Clears its
 * `character-is-prisoner` constraint and removes it from the host's prisoner
 * list; if the host has no prisoners left, the record is dropped and, if the
 * host card lives only in the record (not a `cardsInPlay` permanent, e.g.
 * dm-58/dm-90), it is discarded to its owner so the instance is preserved.
 * A no-op if `characterId` is not held prisoner by any host.
 *
 * Mirrors `freePrisonersOfHost` (`reducer-site.ts`), which frees an entire
 * host's prisoners on a faced rescue-attack; this instead drops a single
 * prisoner outside the rescue flow.
 */
export function removePrisonerFromHost(state: GameState, characterId: CardInstanceId): GameState {
  const host = state.hazardHosts.find(h => h.prisoners.includes(characterId));
  if (!host) return state;
  const activeConstraints = state.activeConstraints.filter(c =>
    !(c.kind.type === 'character-is-prisoner'
      && c.kind.hostInstanceId === host.hostCard.instanceId
      && c.target.kind === 'character'
      && c.target.characterId === characterId));
  const remainingPrisoners = host.prisoners.filter(p => p !== characterId);
  if (remainingPrisoners.length > 0) {
    const hazardHosts = state.hazardHosts.map(h => (h === host ? { ...h, prisoners: remainingPrisoners } : h));
    return { ...state, activeConstraints, hazardHosts };
  }
  const hazardHosts = state.hazardHosts.filter(h => h !== host);
  let newState: GameState = { ...state, activeConstraints, hazardHosts };
  const hostInPlay = state.players.some(p => p.cardsInPlay.some(c => c.instanceId === host.hostCard.instanceId));
  if (!hostInPlay) {
    const ownerIdx = getPlayerIndex(state, host.ownedBy);
    logDetail(`removePrisonerFromHost: host ${host.hostCard.instanceId as string} has no prisoners left — discarded to ${state.players[ownerIdx].name}'s pile`);
    newState = updatePlayer(newState, ownerIdx, p => ({ ...p, discardPile: [...p.discardPile, host.hostCard] }));
  }
  return newState;
}

/**
 * Whether `def` is a `trigger-attack-on-play` permanent event that *detaches*
 * from its bound site once kept, continuing to score MP from `cardsInPlay`
 * regardless of the site's occupancy (Burning Rick, Cot, and Tree le-173,
 * Smoke on the Wind le-230: "put this card in your marshalling point pile";
 * Descent through Fire ba-56 / Tempest of Fire ba-77: "place this card in
 * your marshalling point pile"). Such a card's `attachedToSite` only records
 * *where it was played* (for its `duplication-limit` scope, see
 * {@link countPermanentEventCopiesAtSite}) — unlike a site-transforming event,
 * it has no ongoing tie to that site.
 *
 * `afterAttack: 'move-to-mp-pile'` alone is *not* sufficient: it is also the
 * mechanical mode (tap bearer, leave in `cardsInPlay`, no untap constraint)
 * for Invade Their Domain (ba-64) / Lord and Usurper (ba-65) / People
 * Diminished (ba-72), whose text keeps them literally site-bound ("Discard
 * this card when the site is discarded or returned to its location deck")
 * — ba-65 even requires ba-64 to still be `card-attached-to-site` as a play
 * condition. Those cards are marked by `discardUniqueFactionsAtSite` (as
 * opposed to the detaching cards' `discardFactionsAtSite` /
 * `returnFactionsAtSite` / no discard field at all) and must keep following
 * the default discard-on-vacate sweep below.
 *
 * Whether the card survives the attack at all is decided solely by the
 * card-triggered-attack combat resolution in `combat-finalize.ts`, never by
 * this generic occupancy sweep.
 */
function cardKeptInMarshallingPointPile(def: CardDefinition | null | undefined): boolean {
  const effects = getCardEffects(def);
  // A site transform that is discarded with its site (Tower Raided as-57)
  // stays bound to it: its transform reads `attachedToSite`.
  if (effects.some(e => e.type === 'site-instance-transform' && e.discardWithSite)) return false;
  return effects.some(
    e => e.type === 'trigger-attack-on-play' && e.afterAttack === 'move-to-mp-pile'
      && !e.discardUniqueFactionsAtSite,
  );
}

/**
 * Whether `def` carries a `discard-on-card-leaves-play` effect, meaning its
 * card text fully specifies its own discard condition (e.g. Stone of Erech
 * tw-334: "Discard if the Men of Lamedon leave play") rather than relying on
 * the default "discard when the bound site leaves play" semantics that
 * `attachedToSite` cards get by default. `attachedToSite` on such a card
 * records only *where it was played* (its `play-target: "site"` play
 * condition), not an ongoing tie to that site's occupancy — the card must
 * survive its site being discarded and only leave play when its own printed
 * condition fires. Exempts the card from the site-attached orphan sweep
 * (bug report: game mu8paowa-e04tsn, seq 1135 — Stone of Erech was wrongly
 * discarded when the company left Vale of Erech, even though the Men of
 * Lamedon were still in play).
 */
function cardHasOwnLeavesPlayDiscardCondition(def: CardDefinition | null | undefined): boolean {
  return hasCardEffect(def, 'discard-on-card-leaves-play');
}

/**
 * Whether `def` is played *at* its site rather than *on* the site card
 * (`play-target: "site"` with `playedAtSite: true`). Per CoE rule 5.3.1 such
 * a permanent-event affects all versions of the site, so it must survive the
 * site card leaving play (bug report: game mumfbhhk-01p0g8, seq 1130 — The
 * White Tree tw-348 was wrongly discarded when the company left Minas Tirith).
 */
function cardPlayedAtSite(def: CardDefinition | null | undefined): boolean {
  return getCardEffects(def).some(e => e.type === 'play-target' && e.target === 'site' && e.playedAtSite === true);
}

export function discardOrphanedSiteAttachedEvents(state: GameState): GameState {
  const occupied = new Set<string>();
  for (const p of state.players) {
    for (const co of p.companies) {
      if (co.currentSite) occupied.add(co.currentSite.definitionId as string);
      // A site-targeting hazard permanent-event (Troll-purse dm-95, Siege
      // tw-87) is played during the M/H phase on the company's *destination*
      // site, which only becomes its `currentSite` when the company arrives at
      // M/H step 8. Without counting declared destinations the card would be
      // swept as an orphan on the very action that played it. If the company is
      // later returned to its site of origin the destination is cleared and the
      // attached card is swept then, as its text requires ("Discard … when the
      // site card is returned to the location deck").
      if (co.destinationSite) occupied.add(co.destinationSite.definitionId as string);
    }
    // No Strangers at this Time (as-51) / Eddy in Fate's Tide (ba-57) / People
    // Diminished (ba-72): "This site is never discarded and never untaps for
    // you." While such a `site-lock`/`eddy-lock` card is bound to a site, that
    // site is never returned to its location deck or discarded when the last
    // company leaves — so any *other* permanent event bound to the same site
    // (e.g. Chambers in the Royal Court wh-97, Guarded Haven wh-74) must also
    // survive: its own "discard when the site is discarded/returned" trigger
    // never fires. Treat the site as occupied for the whole sweep rather than
    // only exempting the site-lock card itself (bug report on game
    // mshb5l69-65659o: Chambers/Guarded Haven were wrongly discarded when the
    // company moved off a No-Strangers-locked site).
    for (const card of p.cardsInPlay) {
      if (card.attachedToSite !== undefined && cardKeepsBoundSitePermanent(defById(state, card.definitionId))) {
        occupied.add(card.attachedToSite as string);
      }
    }
  }

  // A site-attached event that is currently holding prisoners (e.g. Troll-purse
  // dm-95) must persist while its prisoners are held — discarding it would
  // orphan their `character-is-prisoner` constraints. Such hosts are exempt
  // from the orphan sweep.
  const activeHosts = new Set<string>();
  for (const host of state.hazardHosts) {
    if (host.prisoners.length > 0) activeHosts.add(host.hostCard.instanceId as string);
  }

  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    card => card.attachedToSite !== undefined
      && !occupied.has(card.attachedToSite as string)
      && !activeHosts.has(card.instanceId as string)
      // Caverns Unchoked (ba-51) / Breach the Hold (ba-50) / Roots of the Earth
      // (ba-74): "This site is never discarded or returned to its location
      // deck." The card is permanent and keeps its bound Under-deeps site in
      // play even while unoccupied — exempt it from the orphan sweep.
      && !cardKeepsBoundSitePermanent(defById(state, card.definitionId))
      // move-to-mp-pile cards (Burning Rick, Cot, and Tree le-173, Smoke on
      // the Wind le-230, Descent through Fire ba-56, …) keep scoring MP from
      // cardsInPlay for the rest of the game — exempt them too.
      && !cardKeptInMarshallingPointPile(defById(state, card.definitionId))
      // Cards with their own `discard-on-card-leaves-play` condition (Stone
      // of Erech tw-334) fully specify when they leave play; `attachedToSite`
      // only recorded their play location, not an ongoing site binding —
      // exempt them from the default "site left play" discard trigger.
      && !cardHasOwnLeavesPlayDiscardCondition(defById(state, card.definitionId))
      // Cards played *at* a site rather than on its card (The White Tree
      // tw-348) have no ongoing tie to the site card's presence.
      && !cardPlayedAtSite(defById(state, card.definitionId)),
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`site-attached event: discarding "${def?.name ?? card.definitionId}" — bound site ${card.attachedToSite as string} left play`);
    },
  );

  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Discard any permanent event bound to an agent ({@link CardInPlay.attachedToAgentId})
 * once its bound agent leaves play entirely (defeated, discarded, …). A card
 * whose own effects mark it as `agent-reveal-site-override` additionally
 * discards the moment its agent is revealed — Inner Cunning (dm-68) mode 1:
 * "Discard when the agent is revealed." Cards without that marker (Never Seen
 * Him dm-74: an ongoing extra-agent-action grant) stay attached through reveal
 * and persist for as long as the agent remains in play, face-up or face-down.
 * Runs as part of the post-reduce sweep, mirroring
 * {@link discardOrphanedSiteAttachedEvents}.
 */
export function discardOrphanedAgentAttachedEvents(state: GameState): GameState {
  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    (card, player) => {
      if (card.attachedToAgentId === undefined) return false;
      const agent = player.agents.find(a => a.id === card.attachedToAgentId);
      if (!agent) return true;
      const def = defById(state, card.definitionId);
      const discardsOnReveal = hasCardEffect(def, 'agent-reveal-site-override');
      return discardsOnReveal && agent.revealed;
    },
    (card, player) => {
      const def = state.cardPool[card.definitionId];
      const agent = player.agents.find(a => a.id === card.attachedToAgentId);
      logDetail(`agent-attached event: discarding "${def?.name ?? card.definitionId}" — bound agent ${card.attachedToAgentId as string} ${agent ? 'was revealed' : 'left play'}`);
    },
  );

  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Discard item-attached permanent events whose host item has left play. A card
 * with `attachedToItem` set (Barrow-blade dm-119, "play this with the Dagger")
 * is kept in cards-in-play bound to a specific item instance. When that item is
 * no longer borne by any character on either side and has not merely been
 * stored (discarded, returned to hand, transferred away, eliminated, …) the
 * event is orphaned and must be discarded. Mirrors
 * {@link discardOrphanedSiteAttachedEvents}.
 *
 * CoE 2.II.4.1: storing an item places it in its player's marshalling point
 * pile — it has not left play, so a permanent event bonded to it (with no
 * `host-item-stored` self-store move of its own, e.g. Align Palantír tw-190)
 * keeps scoring its own MP rather than being swept as orphaned. This applies
 * whether the item lands in `killPile` (CoE 2.II.4.1) or under an item-cache
 * host's `setAside` (Armory dm-116's alternate storage destination).
 */
export function discardOrphanedItemAttachedEvents(state: GameState): GameState {
  // Collect every item instance still in play: borne by a character, stored
  // in the marshalling point pile, or cached under an item-cache host.
  const itemIds = new Set<string>();
  for (const p of state.players) {
    for (const ch of Object.values(p.characters)) {
      for (const it of ch.items) itemIds.add(it.instanceId as string);
    }
    for (const card of p.killPile) itemIds.add(card.instanceId as string);
    for (const host of p.cardsInPlay) {
      for (const cached of host.setAside ?? []) itemIds.add(cached as string);
    }
  }

  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    card => card.attachedToItem !== undefined && !itemIds.has(card.attachedToItem as string),
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`item-attached event: discarding "${def?.name ?? card.definitionId}" — host item ${card.attachedToItem as string} left play`);
    },
  );

  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Discard faction-attached permanent events whose target faction has left
 * play. A `faction-siege` card (Long Grievous Siege ba-40) is kept in
 * cards-in-play with `attachedTo` pointing at the target faction's in-play
 * instance. When that faction is no longer in any player's `cardsInPlay`
 * (returned to hand, discarded, re-influenced away, …) the event is orphaned
 * and discarded; its set-aside site card is then routed back to its owner's
 * location deck by the site-card branch of `sweepSetAside`. Mirrors
 * {@link discardOrphanedSiteAttachedEvents}.
 */
export function discardOrphanedFactionAttachedEvents(state: GameState): GameState {
  // Every faction instance currently in play (either player's cardsInPlay).
  const factionIds = new Set<string>();
  for (const p of state.players) {
    for (const c of p.cardsInPlay) {
      const def = defById(state, c.definitionId);
      if (def && isFactionCard(def)) factionIds.add(c.instanceId as string);
    }
  }

  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    card => card.attachedTo !== undefined
      && !factionIds.has(card.attachedTo as string)
      && hasCardEffect(defById(state, card.definitionId), 'faction-siege'),
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`faction-attached event: discarding "${def?.name ?? card.definitionId}" — target faction ${card.attachedTo as string} left play`);
    },
  );

  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Discard `site-item-trap` permanent events bound to an in-play
 * permanent-event (`CardInPlay.attachedTo`) once that target has left play.
 * Known to an Ounce (td-39) played on a Dragon at-home manifestation:
 * "Discard this card when the associated … Dragon manifestation leaves play."
 * (The site-bound mode is covered by {@link discardOrphanedSiteAttachedEvents}.)
 */
export function discardOrphanedPermanentEventAttachedTraps(state: GameState): GameState {
  const inPlayIds = new Set<string>();
  for (const p of state.players) {
    for (const c of p.cardsInPlay) inPlayIds.add(c.instanceId as string);
  }
  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    card => card.attachedTo !== undefined
      && !inPlayIds.has(card.attachedTo as string)
      && hasCardEffect(defById(state, card.definitionId), 'site-item-trap'),
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`site-item-trap: discarding "${def?.name ?? card.definitionId}" — target permanent-event ${card.attachedTo as string} left play`);
    },
  );
  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Discard permanent events placed "with" a stored card
 * ({@link CardInPlay.attachedToStored} — Wizard's Trove wh-85
 * `storage-site-transfer` mode) once the stored card is no longer in the
 * controller's marshalling-point pile (e.g. displaced back to hand by Neither
 * so Ancient Nor so Potent dm-73). Runs as part of the post-reduce sweep,
 * mirroring {@link discardOrphanedItemAttachedEvents}.
 */
export function discardOrphanedStoredAttachedEvents(state: GameState): GameState {
  const { state: next, removedInstanceIds } = discardCardsInPlayWhere(
    state,
    (card, player) => card.attachedToStored !== undefined
      && !player.killPile.some(c => c.instanceId === card.attachedToStored),
    card => {
      const def = state.cardPool[card.definitionId];
      logDetail(`stored-attached event: discarding "${def?.name ?? card.definitionId}" — stored card ${card.attachedToStored as string} left the marshalling-point pile`);
    },
  );

  if (removedInstanceIds.length === 0) return state;
  const removedSources = new Set(removedInstanceIds.map(id => id as string));
  return {
    ...next,
    activeConstraints: next.activeConstraints.filter(c => !removedSources.has(c.source as string)),
  };
}

/**
 * Number of in-play copies of the named card attached (via `attachedTo`) to
 * the given faction instance, across both players. Backs `duplication-limit`
 * scope `'faction'` ("Cannot be duplicated on your faction", Long Grievous
 * Siege ba-40) — the analogue of `countItemAttachedCopies` for faction hosts.
 */
export function countFactionAttachedCopies(
  state: GameState,
  cardName: string,
  factionInstanceId: CardInstanceId,
): number {
  let count = 0;
  for (const p of state.players) {
    for (const c of p.cardsInPlay) {
      if (c.attachedTo !== factionInstanceId) continue;
      if (defById(state, c.definitionId)?.name === cardName) count++;
    }
  }
  return count;
}

/**
 * The faction card definition an in-play card `sourceInstanceId` is bound to
 * via `CardInPlay.attachedTo` (the generic faction play-target binding also
 * used by `attached-faction-mp-bonus` and `faction-siege`). Searches *both*
 * players' `cardsInPlay` for both the source and its target, since a hazard
 * permanent-event's faction target may belong to either player (Trouble on
 * All Borders as-40: "a unique faction in play"), unlike the resource-event
 * cards above which only ever bind to the controller's own faction. Returns `undefined` when the
 * source card is not attached, its target has since left play, or the target
 * is not actually a faction card.
 */
export function attachedFactionDef(
  state: GameState,
  sourceInstanceId: CardInstanceId,
): CardDefinition | undefined {
  let attachedTo: CardInstanceId | undefined;
  for (const p of state.players) {
    const card = p.cardsInPlay.find(c => c.instanceId === sourceInstanceId);
    if (card) {
      attachedTo = card.attachedTo;
      break;
    }
  }
  if (attachedTo === undefined) return undefined;
  for (const p of state.players) {
    const factionCard = p.cardsInPlay.find(c => c.instanceId === attachedTo);
    if (!factionCard) continue;
    const def = defById(state, factionCard.definitionId);
    return def && isFactionCard(def) ? def : undefined;
  }
  return undefined;
}

/**
 * Regions containing a site where `factionDef` is playable, plus every region
 * adjacent to one of them ("the region containing a site where the faction is
 * playable, or any region adjacent to this one" — the shared "besiege region"
 * primitive behind {@link factionSiegeEligibleSites} (Long Grievous Siege
 * ba-40, further filtered by site type) and the `ahunt-attack`
 * `regionsFromAttachedFaction` field (Trouble on All Borders as-40, matched
 * directly against a moving company's site path). Faction playability is
 * evaluated with {@link isCardPlayableAtSiteDef} against every site
 * definition in the pool, so named-site, site-type, and region `playableAt`
 * entries all contribute.
 */
export function factionPlayableRegionsAndAdjacent(
  state: GameState,
  factionDef: CardDefinition,
): Set<string> {
  const regionSet = new Set<string>();
  for (const def of Object.values(state.cardPool)) {
    if (!isSiteCard(def) || !def.region) continue;
    if (isCardPlayableAtSiteDef(factionDef, def, state)) regionSet.add(def.region);
  }
  // Expand with adjacent regions (region cards carry the adjacency graph).
  const adjacent = new Set<string>();
  for (const def of Object.values(state.cardPool)) {
    const rc = def as { cardType?: string; name?: string; adjacentRegions?: readonly string[] };
    if (rc.cardType !== 'region' || !rc.name || !regionSet.has(rc.name)) continue;
    for (const adj of rc.adjacentRegions ?? []) adjacent.add(adj);
  }
  for (const r of adjacent) regionSet.add(r);
  return regionSet;
}

/**
 * The site card instances in `player`'s location deck that a `faction-siege`
 * event may besiege for the given target faction: sites of the effect's
 * printed `siteType` whose region is the region of some site where the faction
 * is playable, or a region adjacent thereto ("The Border-hold must be in the
 * same region or adjacent thereto as a site where the target faction is
 * playable", Long Grievous Siege ba-40). CRF: "There must be an eligible
 * borderhold for this card to be played" — an empty result makes the play
 * illegal.
 */
export function factionSiegeEligibleSites(
  state: GameState,
  player: PlayerState,
  factionDef: CardDefinition,
  siege: FactionSiegeEffect,
): CardInstance[] {
  const regionSet = factionPlayableRegionsAndAdjacent(state, factionDef);

  return player.siteDeck.filter(inst => {
    const def = defById(state, inst.definitionId);
    return !!def && isSiteCard(def)
      && def.siteType === siege.siteType
      && !!def.region && regionSet.has(def.region);
  });
}

/**
 * `regionName` plus every region adjacent to it (region cards carry the
 * adjacency graph via `adjacentRegions`). Shared "same region or adjacent
 * thereto" primitive — used by {@link factionSiegeEligibleSites} (Long
 * Grievous Siege ba-40) and the `roll-then-swap-new-site` effect (Chance of
 * Being Lost dm-49): "a different site … located in the same region or an
 * adjacent region as the company's new site."
 */
export function regionAndAdjacentRegions(state: GameState, regionName: string): Set<string> {
  const regions = new Set<string>([regionName]);
  for (const def of Object.values(state.cardPool)) {
    const rc = def as { cardType?: string; name?: string; adjacentRegions?: readonly string[] };
    if (rc.cardType !== 'region' || rc.name !== regionName) continue;
    for (const adj of rc.adjacentRegions ?? []) regions.add(adj);
  }
  return regions;
}

/**
 * Candidate replacement sites for `roll-then-swap-new-site` (Chance of Being
 * Lost dm-49): entries of `hazardSiteDeck` that are a *different* site (by
 * name) than `destinationDef`, whose region is `destinationDef`'s region or
 * a region adjacent to it. Empty when `destinationDef` has no region (should
 * not happen for a real site card).
 */
export function regionAdjacentSwapEligibleSites(
  state: GameState,
  hazardSiteDeck: readonly CardInstance[],
  destinationDef: { readonly name: string; readonly region?: string | null },
): CardInstance[] {
  if (!destinationDef.region) return [];
  const regions = regionAndAdjacentRegions(state, destinationDef.region);
  return hazardSiteDeck.filter(inst => {
    const def = defById(state, inst.definitionId);
    return !!def && isSiteCard(def) && def.name !== destinationDef.name
      && !!def.region && regions.has(def.region);
  });
}

/**
 * Discard "placed with the creature" events whose converted-creature ally has
 * left play. A `convert-creature-to-ally` event (Ready to His Will le-220) is
 * kept in cards-in-play with `attachedTo` set to the ally created from the
 * converted creature. When that ally is eliminated or otherwise removed from
 * every company, the event is orphaned and must be discarded (it can no longer
 * score its ally marshalling point). Mirrors
 * {@link discardOrphanedSiteAttachedEvents}.
 */
export function discardOrphanedConvertedAllyEvents(state: GameState): GameState {
  // Collect every ally instance currently in play.
  const allyIds = new Set<string>();
  for (const p of state.players) {
    for (const ch of Object.values(p.characters)) {
      for (const ally of ch.allies) allyIds.add(ally.instanceId as string);
    }
  }

  const leftAllies: { creatureId: CardInstanceId; holderId: PlayerId }[] = [];
  const swept = discardCardsInPlayWhere(
    state,
    card => {
      if (card.attachedTo === undefined || allyIds.has(card.attachedTo as string)) return false;
      const def = resolveDef(state, card.instanceId);
      const effects = def ? getCardEffects(def) : [];
      return effects.some(e => e.type === 'convert-creature-to-ally');
    },
    (card, player) => {
      const def = state.cardPool[card.definitionId];
      logDetail(`converted-ally event: discarding "${def?.name ?? card.definitionId}" — its converted-creature ally left play`);
      leftAllies.push({ creatureId: card.attachedTo as CardInstanceId, holderId: player.id });
    },
  ).state;
  return returnConvertedCreaturesToOwner(swept, leftAllies);
}

/**
 * A converted-creature ally is the *hazard player's* creature card serving
 * the other player's character. The generic ally-dispersal paths (bearer
 * eliminated, discarded, returned to hand, …) drop a leaving ally into the
 * bearer's own discard pile; for a converted creature that is the wrong
 * pile — a card always goes to its owner's piles. Move each such creature
 * from a non-owner's discard pile (or hand) to its owner's discard pile.
 */
function returnConvertedCreaturesToOwner(
  state: GameState,
  leftAllies: readonly { creatureId: CardInstanceId; holderId: PlayerId }[],
): GameState {
  let result = state;
  for (const { creatureId, holderId } of leftAllies) {
    // The event (and so the ally) belongs to the converting player; the
    // creature card is the opponent's — the hazard player who played it.
    const holderIdx = result.players.findIndex(p => p.id === holderId);
    if (holderIdx < 0) continue;
    const ownerIdx = 1 - holderIdx;
    const holder = result.players[holderIdx];
    const card = findById(holder.discardPile, creatureId) ?? findById(holder.hand, creatureId);
    if (!card) continue;
    logDetail(`converted-ally event: returning converted creature ${creatureId as string} to its owner's discard pile`);
    result = updatePlayer(result, holderIdx, p => ({
      ...p,
      discardPile: removeById(p.discardPile, creatureId),
      hand: removeById(p.hand, creatureId),
    }));
    result = updatePlayer(result, ownerIdx, p => ({ ...p, discardPile: [...p.discardPile, toCardInstance(card)] }));
  }
  return result;
}

/**
 * The active player's companies that have not yet been handled this phase,
 * offered as `select-company` actions. Shared by the site phase and the
 * movement/hazard phase: the resource player picks which unhandled company
 * resolves next. Only the active player may select; the opponent receives no
 * actions during this step. `handledCompanyIds` is the phase state's running
 * set of already-resolved companies (`SitePhaseState.handledCompanyIds` /
 * `MovementHazardPhaseState.handledCompanyIds`).
 */
export function selectCompanyActions(
  state: GameState,
  playerId: PlayerId,
  handledCompanyIds: readonly CompanyId[],
): GameAction[] {
  const isActive = state.activePlayer === playerId;
  if (!isActive) {
    logDetail(`Not active player — no actions during select-company step`);
    return [];
  }

  const player = playerById(state, playerId)!;
  const handledSet = new Set(handledCompanyIds);

  const actions: GameAction[] = [];
  for (const company of player.companies) {
    if (handledSet.has(company.id)) {
      logDetail(`Company ${company.id} already handled — skipping`);
      continue;
    }
    logDetail(`Company ${company.id} not yet handled — offering select-company`);
    actions.push({ type: 'select-company', player: playerId, companyId: company.id });
  }

  logDetail(`${actions.length} unhandled company(ies) available for selection`);
  return actions;
}

/**
 * True when an in-play card (either player's `cardsInPlay`) carries a
 * `combat-attacker-chooses-defenders` effect with `scope: "all-attacks"` whose
 * `when` gate matches the attacking creature's race — i.e. a permanent-event
 * that hands strike assignment to the attacker for a whole class of attacks.
 *
 * Backs the permanent-event half of Alatar the Hunter (as-7): "all Maia
 * attacks: … attacker chooses defending characters". The gate is evaluated
 * against `{ attack: { creatureRace } }`, matching the vocabulary of the
 * global `body-check-modifier` (`scope: "all-attacks"`), so the same race
 * condition reads identically on both effects. Unscoped
 * `combat-attacker-chooses-defenders` effects are the printed *creature* rule
 * and are deliberately ignored here — otherwise a dual creature/permanent-event
 * card sitting in `cardsInPlay` would export its own creature rule to every
 * attack in the game.
 */
export function globalAttackerChoosesDefenders(
  state: GameState,
  creatureRace: Race | undefined,
): boolean {
  const ctx = { attack: { creatureRace } };
  for (const { card, def, effect } of inPlayEffects(state, 'combat-attacker-chooses-defenders')) {
    if (effect.scope !== 'all-attacks') continue;
    if (effect.when && !matchesCondition(effect.when, ctx)) continue;
    logDetail(`Attacker-chooses-defenders granted globally by "${def.name ?? (card.definitionId as string)}" (attack race ${creatureRace ?? '?'})`);
    return true;
  }
  return false;
}

/**
 * Resolves whether the attacker assigns strikes for an attack about to begin:
 * the attack's own printed rule (a creature's `combat-attacker-chooses-defenders`
 * effect, or a site automatic-attack's `attacker-chooses-defenders` combat rule)
 * OR'd with any global grant from {@link globalAttackerChoosesDefenders}.
 *
 * Every combat-creation site funnels through this so a global grant reaches
 * hazard creatures and site automatic-attacks alike.
 */
export function resolveAttackerChoosesDefenders(
  state: GameState,
  printedRule: boolean,
  creatureRace: Race | undefined,
): boolean {
  return printedRule || globalAttackerChoosesDefenders(state, creatureRace);
}

/**
 * True when a `free-strike-assignment` environment effect (Cloudless Day
 * td-104) is in play, granting the defender free choice of strike targets
 * for the attack about to begin. Scoped to hazard-creature-sourced attacks
 * only — `attackSourceType` of `"creature"`, `"on-guard-creature"`, or
 * `"played-auto-attack"` — the same set `applyTapOnStrikeAssignment`
 * (`reducer-combat.ts`) uses to mean "hazard creature attack"; a site's own
 * automatic-attack, an agent, or a CvCC attack never qualifies.
 *
 * Called at every hazard-creature-sourced combat-initiation site alongside
 * {@link resolveAttackerChoosesDefenders}, mirroring how
 * {@link globalAttackerChoosesDefenders} scans `cardsInPlay` for a global
 * grant. When true, callers must both skip the attack's own
 * attacker-chooses-defenders rule and set
 * `CombatState.defenderFreeStrikeAssignment` so `assignStrikeActions`
 * (`legal-actions/combat.ts`) drops its untapped-only gate.
 */
export function resolveDefenderFreeStrikeAssignment(
  state: GameState,
  attackSourceType: AttackSource['type'],
  creatureRace: Race | undefined,
): boolean {
  if (attackSourceType !== 'creature'
    && attackSourceType !== 'on-guard-creature'
    && attackSourceType !== 'played-auto-attack') {
    return false;
  }
  const ctx = { attack: { creatureRace } };
  for (const { card, def, effect } of inPlayEffects(state, 'free-strike-assignment')) {
    if (effect.when && !matchesCondition(effect.when, ctx)) continue;
    logDetail(`Free strike assignment granted by "${def.name ?? (card.definitionId as string)}" — defender may assign to any character regardless of status`);
    return true;
  }
  return false;
}

/**
 * Prowess penalty for a strike's excess strikes (CoE 3.iv.2/3.V.ii: -1 per
 * excess strike allocated to a character facing more than one strike this
 * attack). Normally this is a flat `excessStrikes`, but
 * `CombatState.firstExcessStrikePenalty` (from a `modify-attack`
 * `firstExcessStrikePenalty`, e.g. Pierced by Many Wounds dm-79) overrides
 * the first excess strike's cost while leaving every further excess strike
 * on the same character at -1. Shared by the reducer (`combat-strike.ts`,
 * the actual resolution) and the legal-action "need" preview
 * (`legal-actions/combat.ts`) so both agree on the same number.
 */
export function excessStrikePenalty(combat: CombatState, excessStrikes: number): number {
  if (excessStrikes <= 0) return 0;
  if (combat.firstExcessStrikePenalty === undefined) return excessStrikes;
  return combat.firstExcessStrikePenalty + (excessStrikes - 1);
}

/**
 * Resolves the effective creature body a `bodyCheckTarget: 'creature'` body
 * check is rolled against: `combat.creatureBody` with (1) any per-strike
 * `strikeCreatureBodyModifier` (Arrows Shorn of Ebony td-99), (2) the facing
 * character's `enemy-modifier` body-reduction effects from their own card and
 * borne items (e.g. Wormsbane td-172's "-2 to strike's body against a Dragon
 * or Drake strike"), and (3) any `character-creature-body-modifier` active
 * constraint (Biter and Beater! as-46) applied in that order.
 *
 * Shared by the reducer (`handleBodyCheckRoll` in `combat-actions.ts`, the
 * actual resolution) and the legal-action "need" preview
 * (`bodyCheckActions` in `legal-actions/combat.ts`) so both agree on the
 * same number — the preview quoting an unreduced body previously misled
 * players about whether a body check would actually defeat the creature.
 */
export function resolveCreatureBodyForCheck(
  state: GameState,
  combat: CombatState,
  strike: StrikeAssignment | undefined,
): number {
  let body = combat.creatureBody ?? 0;
  // Per-strike creature body modifier (Arrows Shorn of Ebony td-99: "-2
  // body") — applies only to this strike's own creature body check, unlike
  // a whole-attack `modify-attack`'s persistent `CombatState.creatureBody` change.
  if (strike?.strikeCreatureBodyModifier) {
    const modified = body + strike.strikeCreatureBodyModifier;
    logDetail(`Strike-scoped creature body modifier: ${body} ${formatSignedNumber(strike.strikeCreatureBodyModifier)} = ${modified}`);
    body = modified;
  }
  if (strike && combat.creatureRace) {
    const defIdx = getPlayerIndex(state, combat.defendingPlayerId);
    const charData = state.players[defIdx].characters[strike.characterId];
    if (charData) {
      const inPlayNames = buildInPlayNames(state);
      const enemy = { race: combat.creatureRace, name: '', prowess: combat.strikeProwess, body: combat.creatureBody };
      // Mechanical Bow (wh-53): "-1 to the body of any strike its bearer faces
      // if he taps to face the strike." The recorded `strikeMode` gates the
      // bearer's `enemy-modifier` body reduction on `combat.strikeMode: tap`.
      const modifiedBody = resolveEnemyBody(state, charData, enemy, body, inPlayNames, strike.strikeMode);
      if (modifiedBody !== body) {
        logDetail(`Enemy body modified by character effects: ${body} → ${modifiedBody}`);
        body = modifiedBody;
      }
    }
  }
  // Biter and Beater! (as-46): "lower the body of strikes their bearers
  // face by 1" — a short-event counterpart to an item's `enemy-modifier`,
  // reaching the bearer without requiring the bonus to live on a borne item.
  if (strike) {
    const creatureBodyMods = state.activeConstraints.filter(
      c => c.kind.type === 'character-creature-body-modifier' && c.kind.characterId === strike.characterId,
    );
    for (const mod of creatureBodyMods) {
      if (mod.kind.type !== 'character-creature-body-modifier') continue;
      const reduced = Math.max(0, body - mod.kind.value);
      if (reduced !== body) {
        logDetail(`Creature body modified by character-creature-body-modifier constraint: ${body} → ${reduced}`);
        body = reduced;
      }
    }
  }
  return body;
}

/**
 * Build a fresh {@link CombatState} for a newly-initiated attack, filling the
 * four fields every fresh combat starts with: empty strike assignments, strike
 * index 0, the `assign-strikes` phase, and no body-check target. Callers pass
 * the attack-specific fields (source, players, prowess, body, assignmentPhase,
 * detainment, and any optional flags).
 *
 * Also applies any passive `attacker-chooses-defenders-attacks` strike
 * reduction (More Alert than Most dm-150) now that `fields.strikesTotal` and
 * `fields.attackerChoosesDefenders` are both final — see
 * {@link resolveAttackerChosenStrikeReduction}.
 */
export function makeCombatState(
  state: GameState,
  fields: Omit<CombatState, 'strikeAssignments' | 'currentStrikeIndex' | 'phase' | 'bodyCheckTarget'>,
): CombatState {
  const attackerChoosesDefenders = fields.attackerChoosesDefenders ?? false;
  const inPlayNames = buildInPlayNames(state);
  const multiAttackCount = fields.multiAttackCount ?? 1;
  if (multiAttackCount > 1 && fields.strikesPerAttack !== undefined) {
    // Multi-attack creature (Assassin tw-8: three attacks of one strike
    // each). `strikesTotal` pools every attack's strikes, but a strike
    // reduction such as More Alert than Most's "-1 strike, minimum 1"
    // applies to each attack individually — reducing the pooled total would
    // collapse three one-strike attacks into a single attack, so one
    // cancel-attack (Concealment) would then cancel all of them.
    const excess = fields.excessStrikesPerAttack ?? 0;
    const perAttackFull = fields.strikesPerAttack + excess;
    const reducedPerAttack = resolveAttackerChosenStrikeReduction(
      state, perAttackFull, attackerChoosesDefenders, inPlayNames,
    );
    const reduction = Math.max(0, perAttackFull - reducedPerAttack);
    const newExcess = Math.max(0, excess - reduction);
    const newStrikesPerAttack = fields.strikesPerAttack - (reduction - (excess - newExcess));
    if (reduction > 0) {
      logDetail(`Attacker-chosen strike reduction per attack: ${perAttackFull} → ${reducedPerAttack} strike(s) for each of ${multiAttackCount} attack(s)`);
    }
    return {
      strikeAssignments: [],
      currentStrikeIndex: 0,
      phase: 'assign-strikes',
      bodyCheckTarget: null,
      ...fields,
      strikesTotal: fields.strikesTotal - (fields.strikesPerAttack - newStrikesPerAttack) * multiAttackCount,
      strikesPerAttack: newStrikesPerAttack,
      excessStrikesPerAttack: fields.excessStrikesPerAttack !== undefined && newExcess > 0 ? newExcess : undefined,
    };
  }
  const strikesTotal = resolveAttackerChosenStrikeReduction(
    state, fields.strikesTotal, attackerChoosesDefenders, inPlayNames,
  );
  return {
    strikeAssignments: [],
    currentStrikeIndex: 0,
    phase: 'assign-strikes',
    bodyCheckTarget: null,
    ...fields,
    strikesTotal,
  };
}

/**
 * Generate a unique company ID for a player by finding the highest existing
 * index among their companies and incrementing it. This avoids ID collisions
 * that can occur when companies are merged (removing lower-indexed IDs) and
 * then new companies are created.
 */
export function nextCompanyId(player: PlayerState): CompanyId {
  const maxIdx = player.companies.reduce((max, c) => {
    const match = (c.id as string).match(/company-.*-(\d+)$/);
    return match ? Math.max(max, parseInt(match[1], 10)) : max;
  }, -1);
  return `company-${player.id as string}-${maxIdx + 1}` as CompanyId;
}

/**
 * True when `companyId` has an in-play permanent event (either player's
 * `cardsInPlay`) bound to it that carries the `block-company-joins` play-flag
 * (Fell Rider le-183). While such a card is in play, no ally and no
 * direct-influence follower may join the company.
 */
export function companyBlocksJoins(state: GameState, companyId: CompanyId): boolean {
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      if (card.companyId !== companyId) continue;
      const def = defById(state, card.definitionId);
      if (def && hasPlayFlag(def, 'block-company-joins')) return true;
    }
  }
  return false;
}

/**
 * True when any character in the given company bears an item / attached
 * permanent-event carrying the `no-allies-in-company` play-flag — while such a
 * card is on a company member, no ally may be played to the company. Allies are
 * only ever played during the site phase, so this realizes "no allies in his
 * company outside the organization phase" without a phase gate. Used by Flame of
 * Udûn (ba-58).
 */
export function companyHasNoAllyRestriction(
  state: GameState,
  player: PlayerState,
  company: Company,
): boolean {
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    for (const item of char.items) {
      const def = defById(state, item.definitionId);
      if (def && hasPlayFlag(def, 'no-allies-in-company')) return true;
    }
  }
  return false;
}

/**
 * Clear a company's planned destination, returning the destination site card
 * to its owner's location deck. Shared by the player-driven `cancel-movement`
 * action and by effects that strip a declared movement (Siege tw-87: a failed
 * end-of-organization-phase roll means "the company may not move this turn";
 * Hiding tw-256: "Scout's company may not move to another site this turn").
 *
 * Rules 3.37 / 3.39: if the destination instance is still in play at another
 * sibling company (as its `currentSite` or its own `destinationSite`), the card
 * must stay in play — only this company's claim on it is dropped. The physical
 * card was drawn from the location deck exactly once, by whichever company took
 * it. A no-op when the company has no planned movement.
 */
export function clearPlannedMovement(
  state: GameState,
  playerIndex: number,
  companyId: CompanyId,
): GameState {
  const player = state.players[playerIndex];
  const companyIdx = player.companies.findIndex(c => c.id === companyId);
  if (companyIdx === -1) return state;
  const company = player.companies[companyIdx];
  const destination = company.destinationSite;
  if (!destination) return state;

  const siblingStillHasIt = player.companies.some(
    c => c.id !== company.id
      && (c.currentSite?.instanceId === destination.instanceId
        || c.destinationSite?.instanceId === destination.instanceId),
  );

  const companies = [...player.companies];
  companies[companyIdx] = { ...company, destinationSite: null, movementPath: [] };

  let siteDeck = player.siteDeck;
  if (siblingStillHasIt) {
    logDetail(`Cancel movement: company ${company.id as string}, destination ${destination.instanceId as string} still in play at a sibling — not returning to site deck`);
  } else {
    logDetail(`Cancel movement: company ${company.id as string}, returning site ${destination.instanceId as string} to site deck`);
    siteDeck = [...player.siteDeck, toCardInstance(destination)];
  }

  return updatePlayer(state, playerIndex, p => ({ ...p, companies, siteDeck }));
}

/**
 * True when any character in the given company bears a card carrying the
 * `bearer-cannot-move` play-flag — "Radagast may not move" (Shifter of Hues
 * wh-115).
 *
 * A company moves as a unit, so a character who may not move keeps their whole
 * company stationary for as long as they are in it; the player's escape hatch
 * is the ordinary organization-phase split, which re-forms the rest of the
 * characters into a company the immobile one is not part of. That makes this a
 * company-level movement gate derived from a character-level flag, checked
 * alongside the `company-cannot-move` constraint (Hide in Dark Places le-192)
 * at both movement-planning sites.
 */
export function companyHasImmobileCharacter(
  state: GameState,
  player: PlayerState,
  company: Company,
): boolean {
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    const charDef = defById(state, char.definitionId);
    if (charDef && hasPlayFlag(charDef, 'bearer-cannot-move')) return true;
    for (const attached of char.items) {
      const def = defById(state, attached.definitionId);
      if (def && hasPlayFlag(def, 'bearer-cannot-move')) return true;
    }
  }
  return false;
}

/**
 * True when `company` may make a pathless region movement (no region card
 * maximum, no site path, no regions moved through) through a
 * `pathless-movement` effect on its sole character or on a card attached to
 * them. That character must be the only one in the company, and every ally
 * there must be named in the effect's `exceptAllies` (Winged Change-master
 * wh-116: "If no other characters or allies (except his Black Bird) are in
 * his company").
 */
export function companyHasPathlessMovement(
  state: GameState,
  player: PlayerState,
  company: Company,
): boolean {
  if (company.characters.length !== 1) return false;
  const char = player.characters[company.characters[0]];
  if (!char) return false;
  const sources = [char.definitionId, ...char.items.map(i => i.definitionId)];
  for (const defId of sources) {
    const def = defById(state, defId);
    if (!def || !('effects' in def) || !def.effects) continue;
    for (const eff of def.effects) {
      if (eff.type !== 'pathless-movement') continue;
      const except = eff.exceptAllies ?? [];
      const strayAlly = char.allies.find(a => !except.includes(defById(state, a.definitionId)?.name ?? ''));
      if (strayAlly) {
        logDetail(`Company ${company.id as string}: pathless movement unavailable — ally ${defById(state, strayAlly.definitionId)?.name ?? '?'} is in the company`);
        continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * True when a play-option would add a constraint scoped to the target
 * character's company's own movement/hazard phase (`scope: "company-mh-phase"`,
 * e.g. the hazard-limit decrease of Many Turns and Doublings td-132 / Deeper
 * Shadow le-179) although that company has already finished its M/H phase
 * this turn. Its end-of-phase sweep has already run, so the constraint would
 * affect nothing and be stranded on the company id (re-attaching to whatever
 * company later reuses it). Such an option is not offered.
 *
 * Likewise, while another company is resolving its movement/hazard phase
 * (any step past `select-company`), the option is not offered for a target
 * outside that active company: the effect ("decrease the hazard limit
 * against the ranger's company") only matters for the company whose hazard
 * limit is in force, so it must not be spent while a different company is
 * facing hazards (e.g. a ranger in a waiting company "reducing" the hazard
 * limit of a lone non-ranger company currently moving).
 */
export function companyMHPhaseOptionSpent(
  state: GameState,
  player: PlayerState,
  targetCharacterId: CardInstanceId,
  opt: import('../types/effects.js').PlayOptionEffect,
): boolean {
  if (opt.apply.type !== 'add-constraint' || opt.apply.scope !== 'company-mh-phase') return false;
  if (state.phaseState.phase !== Phase.MovementHazard) return false;
  const companyId = findCharacterCompany(player.companies, targetCharacterId)?.id;
  if (companyId === undefined) return false;
  if (state.phaseState.handledCompanyIds.includes(companyId)) return true;
  if (state.phaseState.step === 'select-company') return false;
  const current = activeCompany(state);
  return current !== undefined && current.id !== companyId;
}

/**
 * True when the character has an active `bearer-cannot-untap` constraint
 * (Reforging tw-314, Rescue Prisoners tw-315, etc.) or bears a
 * `bearer-never-untaps` card (Endless Whispers dm-54) — the bearer stays tapped
 * until the source card is stored/discarded, overriding effects that would
 * otherwise untap them (e.g. Hall of Fire dm-134's "untap or heal" offer).
 */
export function characterHasCannotUntapConstraint(
  state: GameState,
  characterInstanceId: CardInstanceId,
): boolean {
  if (state.players.some(p => {
    const char = p.characters[characterInstanceId];
    return char !== undefined && bearsNeverUntapCard(state, char);
  })) return true;
  return state.activeConstraints.some(
    c => c.target.kind === 'character' && c.target.characterId === characterInstanceId && isBearerCannotUntapLive(state, c),
  );
}

/**
 * True when a card attached to `char` carries the `bearer-never-untaps`
 * play-flag (Endless Whispers dm-54): the character can never become
 * untapped while bearing it. Enforced by `applyNeverUntapsLock`
 * (`never-untaps.ts`).
 */
export function bearsNeverUntapCard(state: GameState, char: CharacterInPlay): boolean {
  return [...char.hazards, ...char.items, ...char.allies].some(card =>
    hasPlayFlag(defById(state, card.definitionId), 'bearer-never-untaps'),
  );
}

/**
 * True when `c` is a `bearer-cannot-untap` lock that still binds: its source
 * card is still borne by the targeted character. The lock lasts "until this
 * card is stored" — once the card has left the character by any other route
 * (discarded with its eliminated bearer, dropped when the bearer returned to
 * hand, …) nothing will ever store it, and a character that later re-enters
 * play under the same instance id must not stay tapped forever.
 */
export function isBearerCannotUntapLive(state: GameState, c: ActiveConstraint): boolean {
  if (c.kind.type !== 'bearer-cannot-untap' || c.target.kind !== 'character') return false;
  const characterId = c.target.characterId;
  const sourceId = c.kind.cardInstanceId;
  return state.players.some(p => p.characters[characterId]?.items.some(i => i.instanceId === sourceId) ?? false);
}

/**
 * An in-play `grant-ally-play` permission (Glove of Radagast wh-111) plus the
 * instance id of the character bearing it. Returned by
 * {@link findAllyPlayGrant}.
 */
export interface AllyPlayGrant {
  readonly effect: import('../types/effects.js').GrantAllyPlayEffect;
  /** The character bearing the granting permanent-event (Radagast). */
  readonly bearerId: CardInstanceId;
}

/**
 * Finds a `grant-ally-play` permission active for the given company: an attached
 * permanent-event (stored among a company member's `items`) whose definition
 * carries a `grant-ally-play` effect. Returns the effect and the bearer's
 * instance id, or `undefined` when the company has no such grant. Backs Glove of
 * Radagast (wh-111): "Any non-unique ally with 1 mind … is considered playable
 * with Radagast at his site."
 */
export function findAllyPlayGrant(
  state: GameState,
  player: PlayerState,
  company: Company,
): AllyPlayGrant | undefined {
  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    for (const item of char.items) {
      const def = defById(state, item.definitionId);
      if (!def) continue;
      const eff = findCardEffect(def, 'grant-ally-play');
      if (eff) return { effect: eff, bearerId: charId };
    }
  }
  return undefined;
}

/**
 * True when a `grant-ally-play` permission active for `company` extends
 * playability to the given ally definition: the ally matches the grant's
 * `filter` and — when `excludeBearerControlsCopy` is set — the bearer does not
 * already control a copy of it (same card name in the bearer's `allies`). Used
 * both to relax the site-match check for a hand ally and to source granted
 * allies from the discard pile (Glove of Radagast wh-111).
 */
export function allyPlayGrantAllowsAlly(
  state: GameState,
  player: PlayerState,
  company: Company,
  allyDef: CardDefinition,
): boolean {
  const grant = findAllyPlayGrant(state, player, company);
  if (!grant) return false;
  if (grant.effect.filter && !matchesCondition(grant.effect.filter, { target: allyDef as unknown as Record<string, unknown> })) {
    return false;
  }
  if (grant.effect.excludeBearerControlsCopy) {
    const bearer = player.characters[grant.bearerId];
    const allyName = allyDef.name;
    if (bearer && bearer.allies.some(a => defById(state, a.definitionId)?.name === allyName)) {
      return false;
    }
  }
  return true;
}

/**
 * A player-scoped, Wizardhaven-keyed `grant-ally-play` permission (An Untimely
 * Brood wh-62) plus the instance id of the granting permanent-event. Unlike the
 * bearer-scoped grant located by {@link findAllyPlayGrant}, this permission is a
 * free-standing permanent-event in the player's `cardsInPlay`.
 */
export interface WizardhavenAllyPlayGrant {
  readonly effect: import('../types/effects.js').GrantAllyPlayEffect;
  /** The permanent-event card instance carrying the grant (wh-62). */
  readonly sourceId: CardInstanceId;
}

/**
 * Finds a player-scoped `grant-ally-play` permission satisfying `pred` among
 * the player's in-play permanent-events. Returns the effect and the granting
 * card's instance id, or `undefined` when the player has no such grant. Backs
 * An Untimely Brood (wh-62, `atProtectedWizardhavens`: "One non-unique ally
 * with a mind of 1 is playable at one of your … protected Wizardhavens each of
 * your site phases") and Friend of Secret Things (wh-109, `maxCompanySize`:
 * "Your companies with a company size of 2 or less may play allies at tapped
 * sites") — both free-standing permanent-events in `cardsInPlay`.
 */
export function findPlayerAllyPlayGrant(
  state: GameState,
  player: PlayerState,
  pred: (eff: import('../types/effects.js').GrantAllyPlayEffect) => boolean,
): WizardhavenAllyPlayGrant | undefined {
  for (const card of player.cardsInPlay) {
    const def = defById(state, card.definitionId);
    if (!def) continue;
    const eff = getCardEffects(def).find(
      (e): e is import('../types/effects.js').GrantAllyPlayEffect =>
        e.type === 'grant-ally-play' && pred(e),
    );
    if (eff) return { effect: eff, sourceId: card.instanceId };
  }
  return undefined;
}

/**
 * True when a turn-scoped `granted-action-used` lock is active for the given
 * source card instance and action id — i.e. a once-per-turn / once-per-phase
 * ability has already been used this turn. The lock is added by the reducer on
 * first use and cleared at turn-end. Shared by the grant-action scanner
 * (Strangling Coils ba-76) and the Wizardhaven ally grant (An Untimely Brood
 * wh-62, action id `grant-ally-play`).
 */
export function grantedActionUsedThisTurn(
  state: GameState,
  sourceInstanceId: CardInstanceId,
  actionId: string,
): boolean {
  return state.activeConstraints.some(c =>
    c.kind.type === 'granted-action-used'
    && c.kind.sourceInstanceId === sourceInstanceId
    && c.kind.actionId === actionId,
  );
}

/**
 * Discards every ally and every direct-influence follower character in the
 * given company (Fell Rider le-183: "Discard all allies and Ringwraith
 * followers in the company"). Allies and follower items go to the controlling
 * player's discard pile; follower hazards go to the opponent's. The company's
 * non-follower members (the Ringwraith avatar and any GI-controlled
 * characters) keep their slots but lose their allies. A company-membership
 * sweep runs afterwards so other company-bound cards react to the departures.
 * Direct-influence usage is recomputed by the top-level reducer.
 */
export function purgeCompanyAlliesAndFollowers(
  state: GameState,
  playerIndex: number,
  companyId: CompanyId,
): GameState {
  return purgeCompany(state, playerIndex, companyId, true);
}

/**
 * Discards every follower character in a company, leaving the general-influence
 * members (and their allies) in place. A follower's own attached allies and
 * items go to the owner's discard; its hazards go to the opponent's discard.
 *
 * Backs Black Rider (le-170): "Discard this card and any other Ringwraith
 * followers in the company …" — evaluated at a following organization phase
 * when the mode card self-discards. Unlike {@link purgeCompanyAlliesAndFollowers}
 * (Fell Rider's on-play purge) this does NOT discard the non-follower members'
 * own allies, since Black Rider's text targets followers only.
 */
export function purgeCompanyFollowers(
  state: GameState,
  playerIndex: number,
  companyId: CompanyId,
): GameState {
  return purgeCompany(state, playerIndex, companyId, false);
}

/**
 * Shared implementation behind {@link purgeCompanyAlliesAndFollowers} and
 * {@link purgeCompanyFollowers}.
 *
 * Every direct-influence follower in the company is discarded outright: its
 * items and its own card go to the owner's discard pile, its attached hazards
 * to the opponent's. The remaining general-influence members keep their slots
 * and drop the departed followers from their `followers` lists. A
 * company-membership sweep runs afterwards so other company-bound cards react
 * to the departures; direct-influence usage is recomputed by the top-level
 * reducer.
 *
 * @param includeNonFollowerAllies - when true (Fell Rider le-183, "Discard all
 * allies and Ringwraith followers"), the surviving members lose their allies
 * too and the purge runs even if the company has no followers at all. When
 * false (Black Rider le-170) only the departing followers' own allies go.
 */
function purgeCompany(
  state: GameState,
  playerIndex: number,
  companyId: CompanyId,
  includeNonFollowerAllies: boolean,
): GameState {
  const player = state.players[playerIndex];
  const company = player.companies.find(c => c.id === companyId);
  if (!company) return state;
  const opponentIndex = playerIndex === 0 ? 1 : 0;

  const newChars: Record<string, CharacterInPlay> = { ...player.characters };
  const discard: CardInstance[] = [...player.discardPile];
  const oppDiscard: CardInstance[] = [...state.players[opponentIndex].discardPile];

  // Followers in the company = characters controlled by another character.
  const followerSet = new Set<string>();
  for (const id of company.characters) {
    const c = newChars[id as string];
    if (c && c.controlledBy !== 'general') followerSet.add(id as string);
  }
  // Without the ally sweep there is nothing to do for a follower-less company.
  if (followerSet.size === 0 && !includeNonFollowerAllies) return state;

  // Discard every ally borne by any character in the company. Skipped when only
  // followers are targeted — their allies go with the rest of their cards below.
  if (includeNonFollowerAllies) {
    for (const id of company.characters) {
      const c = newChars[id as string];
      if (!c) continue;
      for (const ally of c.allies) discard.push(toCardInstance(ally));
    }
  }

  // Discard each follower character entirely (items → owner discard, hazards → opponent).
  for (const id of followerSet) {
    const f = newChars[id];
    if (!f) continue;
    if (!includeNonFollowerAllies) {
      for (const ally of f.allies) discard.push(toCardInstance(ally));
    }
    for (const item of f.items) discard.push(toCardInstance(item));
    for (const hz of f.hazards) oppDiscard.push(toCardInstance(hz));
    discard.push(toCardInstance(f));
    delete newChars[id];
  }

  // Remaining (non-follower) members keep their slot, drop any discarded
  // follower from their `followers` list, and lose their allies if those were
  // targeted too.
  for (const id of company.characters) {
    if (followerSet.has(id as string)) continue;
    const c = newChars[id as string];
    if (!c) continue;
    newChars[id as string] = {
      ...c,
      ...(includeNonFollowerAllies ? { allies: [] } : {}),
      followers: c.followers.filter(fid => !followerSet.has(fid as string)),
    };
  }

  const newCompanies = player.companies.map(co =>
    co.id === companyId
      ? { ...co, characters: co.characters.filter(id => !followerSet.has(id as string)) }
      : co,
  );

  const updatedPlayers = state.players.map((p, i) =>
    i === playerIndex
      ? { ...player, characters: newChars, companies: newCompanies, discardPile: discard }
      : i === opponentIndex
        ? { ...p, discardPile: oppDiscard }
        : p,
  ) as unknown as readonly [PlayerState, PlayerState];

  const result: GameState = { ...state, players: updatedPlayers };
  return sweepDepartureEvents(result, [companyId], { characterLeft: followerSet.size > 0 });
}

/**
 * Move a card from a player's `cardsInPlay` to that same player's discard
 * pile. A no-op when the instance is not in that player's `cardsInPlay`.
 */
export function discardEventCard(state: GameState, cardInstanceId: CardInstanceId, playerIndex: number): GameState {
  const player = state.players[playerIndex];
  const eventCard = findById(player.cardsInPlay, cardInstanceId);
  if (!eventCard) return state;
  const newPlayers = clonePlayers(state);
  newPlayers[playerIndex] = {
    ...newPlayers[playerIndex],
    cardsInPlay: removeById(player.cardsInPlay, cardInstanceId),
    discardPile: [...player.discardPile, toCardInstance(eventCard)],
  };
  return {
    ...state,
    players: newPlayers,
  };
}

/**
 * Removes a played event card from the game entirely, routing it from
 * `cardsInPlay` to the owner's out-of-play pile instead of the discard pile.
 * Backs "Remove this card from the game." on fetch short-events such as
 * Longbottom Leaf (ba-30) — the no-card-disappears invariant is preserved
 * (the instance lands in `outOfPlayPile`, never dropped).
 */
export function removeEventCardFromGame(state: GameState, cardInstanceId: CardInstanceId, playerIndex: number): GameState {
  const player = state.players[playerIndex];
  const eventCard = findById(player.cardsInPlay, cardInstanceId);
  if (!eventCard) return state;
  const newPlayers = clonePlayers(state);
  newPlayers[playerIndex] = {
    ...newPlayers[playerIndex],
    cardsInPlay: removeById(player.cardsInPlay, cardInstanceId),
    outOfPlayPile: [...player.outOfPlayPile, toCardInstance(eventCard)],
  };
  return {
    ...state,
    players: newPlayers,
  };
}

/**
 * Resolve (skip) the current pending effect and advance to the next one.
 * If no more effects remain, move the event card from cardsInPlay to discard.
 */
export function resolvePendingEffect(state: GameState): ReducerResult {
  const current = state.pendingEffects[0];
  const remaining = state.pendingEffects.slice(1);
  const effectOwner = current.type === 'card-effect' && current.actor
    ? current.actor
    : state.activePlayer!;
  const ownerIndex = getPlayerIndex(state, effectOwner);

  let newState: GameState = { ...state, pendingEffects: remaining };
  if (remaining.length === 0 && current.type === 'card-effect') {
    if (!current.skipDiscard) {
      // Fetch short-events flagged `removeFromGame` (Longbottom Leaf ba-30) are
      // removed from the game even when the player passes / takes fewer than the
      // maximum number of cards.
      newState = current.effect.type === 'fetch-to-deck' && current.effect.removeFromGame
        ? removeEventCardFromGame(newState, current.cardInstanceId, ownerIndex)
        : discardEventCard(newState, current.cardInstanceId, ownerIndex);
    }
    // Enqueue post-fetch corruption check when all picks are resolved (including
    // the pass/skip case). Applies whether skipDiscard is true (grant-action items
    // like Dwarven Ring and Palantír that stay in play) or false (event cards).
    if (current.postCorruptionCheck) {
      newState = enqueueCorruptionCheck(newState, {
        source: current.cardInstanceId,
        actor: effectOwner,
        scope: { kind: 'phase', phase: newState.phaseState.phase },
        characterId: current.postCorruptionCheck.characterId,
        modifier: current.postCorruptionCheck.modifier,
        reason: 'card effect',
        allowSupport: true, // CoE 7.1.1
      });
    }
  }
  // When skipping a fetch-to-deck effect by passing, emit a text notification
  // so both players see that the optional retrieval was declined.
  const skipEffects: import('../index.js').GameEffect[] = [];
  if (current.type === 'card-effect' && current.effect.type === 'fetch-to-deck') {
    const playerName = (state.players.find(p => p.id === effectOwner) as { name: string } | undefined)?.name ?? effectOwner as string;
    const eventDef = resolveDef(state, current.cardInstanceId);
    const cardName = eventDef?.name ?? current.cardInstanceId as string;
    skipEffects.push({ effect: 'text-notification', message: `${playerName} declines to retrieve a card (${cardName})` });
  }
  return { state: newState, effects: skipEffects.length > 0 ? skipEffects : undefined };
}

/**
 * Handle fetching a card from sideboard or discard pile into the play deck or hand.
 *
 * Part of the fetch-to-deck effect resolution. The current effect is the
 * first entry in {@link GameState.pendingEffects}. After the fetch,
 * the effect is consumed; if no more effects remain, the event card moves
 * from cardsInPlay to the player's discard pile.
 *
 * When the effect's `to` field is `'hand'`, the card is moved into the player's
 * hand instead of being shuffled into the play deck.
 */
export function handleFetchFromPile(state: GameState, action: GameAction): ReducerResult {
  if (action.type !== 'fetch-from-pile') return { state, error: 'Expected fetch-from-pile action' };

  if (state.pendingEffects.length === 0) {
    return { state, error: 'No effect sub-flow active' };
  }
  const current = state.pendingEffects[0];
  if (current.type !== 'card-effect' || current.effect.type !== 'fetch-to-deck') {
    return { state, error: `Expected fetch-to-deck effect, got ${current.type}` };
  }

  const playerIndex = getPlayerIndex(state, action.player);
  const player = state.players[playerIndex];

  // Find the card in the specified source pile
  const sourcePile = action.source === 'sideboard' ? player.sideboard
    : action.source === 'deck' ? player.playDeck
    : player.discardPile;
  const cardIdx = sourcePile.findIndex(c => c.instanceId === action.cardInstanceId);
  if (cardIdx === -1) {
    return { state, error: `Card not found in ${action.source as string}` };
  }

  const fetchedCard = sourcePile[cardIdx];
  const def = state.cardPool[fetchedCard.definitionId];

  // Validate card matches filter condition
  if (!def || !matchesDefinitionAcrossAlignment(def, current.effect.filter, player.alignment)) {
    return { state, error: 'Card does not match fetch filter' };
  }

  // Home-site-type restriction (Inner Cunning dm-68 mode 2): the fetched agent's
  // printed home site must be a site of one of the listed types.
  if (current.effect.homeSiteTypes && current.effect.homeSiteTypes.length > 0) {
    if (!agentHomeSiteMatchesTypes(state, def as { homesite?: string }, current.effect.homeSiteTypes)) {
      return { state, error: 'Card does not match fetch home-site-type restriction' };
    }
  }

  // Site-playability restriction (Strider ba-1: "playable at his current
  // site") — the qualifying site was captured when the fetch was enqueued.
  if (current.effect.playableAtSite !== undefined) {
    const requiredSite = defById(state, current.effect.playableAtSite);
    if (!isSiteCard(requiredSite) || !isCardPlayableAtSiteDef(def, requiredSite, state, player)) {
      return { state, error: `Card is not playable at ${requiredSite && 'name' in requiredSite ? requiredSite.name : 'the required site'}` };
    }
  }

  const fetchTo = current.effect.to ?? 'deck';
  logDetail(`Fetching ${def?.name ?? '?'} from ${action.source as string} → ${fetchTo}${fetchTo === 'deck' ? ', shuffling' : ''}`);

  // Remove from source pile
  const newSourcePile = removeById(sourcePile, fetchedCard.instanceId);

  const newPlayers = clonePlayers(state);
  let nextRng = state.rng;

  if (fetchTo === 'hand') {
    // Place fetched card directly in the player's hand; reshuffle the deck if it was the source
    if (action.source === 'sideboard') {
      newPlayers[playerIndex] = { ...player, sideboard: newSourcePile, hand: [...player.hand, fetchedCard] };
    } else if (action.source === 'deck') {
      const [reshuffledDeck, rng2] = shuffle(newSourcePile, state.rng);
      nextRng = rng2;
      newPlayers[playerIndex] = { ...player, playDeck: reshuffledDeck, hand: [...player.hand, fetchedCard] };
    } else {
      newPlayers[playerIndex] = { ...player, discardPile: newSourcePile, hand: [...player.hand, fetchedCard] };
    }
  } else if (fetchTo === 'set-aside') {
    // Remove from the source pile only — placement into the fetching host's
    // own set-aside cache (`placeCardSetAside`) happens once `newState` below
    // is assembled (Rumours of Rings ba-31).
    if (action.source === 'sideboard') {
      newPlayers[playerIndex] = { ...player, sideboard: newSourcePile };
    } else if (action.source === 'deck') {
      const [reshuffledDeck, rng2] = shuffle(newSourcePile, state.rng);
      nextRng = rng2;
      newPlayers[playerIndex] = { ...player, playDeck: reshuffledDeck };
    } else {
      newPlayers[playerIndex] = { ...player, discardPile: newSourcePile };
    }
  } else {
    // Default: place in play deck and shuffle
    const [shuffledDeck, rng2] = shuffle([...player.playDeck, fetchedCard], state.rng);
    nextRng = rng2;
    if (action.source === 'sideboard') {
      newPlayers[playerIndex] = { ...player, sideboard: newSourcePile, playDeck: shuffledDeck };
    } else if (action.source === 'deck') {
      // Re-insert into deck then shuffle (card was removed from deck already)
      newPlayers[playerIndex] = { ...player, playDeck: shuffledDeck };
    } else {
      newPlayers[playerIndex] = { ...player, discardPile: newSourcePile, playDeck: shuffledDeck };
    }
  }

  // Decrement the count; if more picks remain, re-enqueue with count-1 so the
  // player is prompted for the next pick (e.g. Vilya's 3-card fetch).
  // When no eligible card remains for the next pick ("up to two" with only
  // one matching card — Longbottom Leaf ba-30), the fetch ends now instead of
  // leaving a dead pending effect that blocks the rest of the phase.
  let newCount = current.effect.count - 1;
  if (newCount > 0
    && collectFetchFromPileCandidates(state, newPlayers[playerIndex], current.effect, current.cardInstanceId).length === 0) {
    logDetail(`Fetch: no eligible cards remain for ${newCount} further pick(s) — ending fetch`);
    newCount = 0;
  }
  const remaining = newCount > 0
    ? [{ ...current, effect: { ...current.effect, count: newCount } } as import('../types/state-combat.js').PendingEffect, ...state.pendingEffects.slice(1)]
    : state.pendingEffects.slice(1);
  let newState: GameState = { ...state, players: newPlayers, rng: nextRng, pendingEffects: remaining };
  if (fetchTo === 'set-aside') {
    // Rumours of Rings (ba-31): the fetched item is kept "off to the side"
    // with the fetching host itself, out of play and scoring no marshalling
    // points of its own.
    newState = placeCardSetAside(newState, current.cardInstanceId, fetchedCard, false, true);
  }
  // Reveal-to-opponent (Inner Cunning dm-68 mode 2): the fetched card's identity
  // becomes public as it is taken to hand.
  if (current.effect.type === 'fetch-to-deck' && current.effect.revealToOpponent) {
    logDetail(`Fetch: revealing ${def?.name ?? '?'} (${fetchedCard.instanceId as string}) to opponent`);
    newState = revealInstances(newState, [fetchedCard]);
  }
  // Any shuffle of the play deck destroys the opponent's knowledge of where a
  // previously-revealed card sits. Without this, a once-played card (e.g. a
  // short event recorded in handRevealedInstances) fetched back into the deck
  // stays unmasked and is shown face-up in its owner's hand once redrawn.
  const deckShuffled = (fetchTo !== 'hand' && fetchTo !== 'set-aside') || action.source === 'deck';
  if (deckShuffled) {
    newState = forgetDeckReveals(newState, playerIndex);
  }
  // unlockTappedSitePlay (Dragon-lore td-108): the fetched item may be played
  // immediately despite its target site already being tapped.
  if (fetchTo === 'hand' && current.effect.type === 'fetch-to-deck' && current.effect.unlockTappedSitePlay
    && newState.phaseState.phase === Phase.Site) {
    logDetail(`Fetch: ${def?.name ?? '?'} (${fetchedCard.instanceId as string}) unlocked for play at the tapped site`);
    newState = { ...newState, phaseState: { ...newState.phaseState, tappedSiteItemUnlock: fetchedCard.instanceId } };
  }
  if (remaining.length === 0) {
    if (current.skipDiscard) {
      // mustPlayOrDiscard (Dwarven Ring of Bávor's Tribe tw-214): the found
      // item cannot simply sit in hand — block every other action until the
      // actor plays it at the bearer's site or discards it. The corruption
      // check (if any) is deferred to fire once that choice resolves,
      // instead of immediately after the fetch.
      if (fetchTo === 'hand' && current.effect.type === 'fetch-to-deck' && current.effect.mustPlayOrDiscard) {
        const bearerId = current.postCorruptionCheck?.characterId;
        const bearerCompany = bearerId ? findCharacterCompany(player.companies, bearerId) : undefined;
        logDetail(`Fetch: ${def?.name ?? '?'} (${fetchedCard.instanceId as string}) must be played or discarded immediately`);
        newState = enqueueResolution(newState, {
          source: current.cardInstanceId,
          actor: action.player,
          scope: { kind: 'phase', phase: newState.phaseState.phase },
          kind: {
            type: 'play-or-discard-fetched-item',
            cardInstanceId: fetchedCard.instanceId,
            ...(bearerCompany ? { companyId: bearerCompany.id } : {}),
            ...(current.postCorruptionCheck ? { postCorruptionCheck: current.postCorruptionCheck } : {}),
          },
        });
      } else if (current.postCorruptionCheck) {
        newState = enqueueCorruptionCheck(newState, {
          source: current.cardInstanceId,
          actor: action.player,
          scope: { kind: 'phase', phase: newState.phaseState.phase },
          characterId: current.postCorruptionCheck.characterId,
          modifier: current.postCorruptionCheck.modifier,
          reason: 'Palantír',
          allowSupport: true, // CoE 7.1.1
        });
      }
    } else {
      // Longbottom Leaf (ba-30) and any fetch short-event flagged
      // `removeFromGame` route the spent card to the out-of-play pile instead
      // of the discard pile once the last pick resolves.
      newState = current.effect.type === 'fetch-to-deck' && current.effect.removeFromGame
        ? removeEventCardFromGame(newState, current.cardInstanceId, playerIndex)
        : discardEventCard(newState, current.cardInstanceId, playerIndex);
      // For short events that have a postCorruptionCheck (e.g. Vilya), enqueue
      // the corruption check after the card is discarded.
      if (current.postCorruptionCheck) {
        newState = enqueueCorruptionCheck(newState, {
          source: current.cardInstanceId,
          actor: action.player,
          scope: { kind: 'phase', phase: newState.phaseState.phase },
          characterId: current.postCorruptionCheck.characterId,
          modifier: current.postCorruptionCheck.modifier,
          reason: 'card effect',
          allowSupport: true, // CoE 7.1.1
        });
      }
    }
  }
  return { state: newState };
}

/**
 * Returns true if the given company is covert, false if overt.
 *
 * A company is overt if it contains:
 * - Any character with Race.Orc or Race.Troll (rule glossary: "overt"), EXCEPT
 *   Half-orcs, which never make a company overt (CRF-22: "some allies can make a
 *   company overt, but Half-orcs do not"). See {@link isHalfOrc}.
 * - The Balrog avatar (an avatar character of a Balrog-alignment player).
 * - Any ally carrying a `company-overt` effect (e.g. Regiment of Black Crows,
 *   Great Bats, Great Lord of Goblin-gate, Last Child of Ungoliant).
 * - Any hazard permanent-event attached to a member character carrying a
 *   `company-overt` effect (e.g. Cast from the Order wh-15: "the Fallen-wizard's
 *   company is overt").
 *
 * Ringwraith in Fell Rider mode also makes a company overt, but Fell Rider mode
 * is not yet tracked — when it is implemented, add the check here.
 *
 * A company is covert when none of the overt conditions are met (rule glossary:
 * "covert").
 */
export function isCovertCompany(
  company: { readonly characters: readonly CardInstanceId[]; readonly id?: import('../index.js').CompanyId },
  player: PlayerState,
  state: GameState,
): boolean {
  const overtRaces = new Set<Race>([Race.Orc, Race.Troll]);

  for (const charId of company.characters) {
    const charData = player.characters[charId];
    if (!charData) continue;

    const charDef = defById(state, charData.definitionId);
    if (charDef && isCharacterCard(charDef)) {
      // Orc/Troll race makes company overt — but a Half-orc never does
      if (overtRaces.has(charDef.race) && !isHalfOrc(charDef)) return false;
      // Balrog avatar (avatar character in a Balrog-alignment game) makes company overt
      if (isAvatarCharacter(charDef) && player.alignment === 'balrog') return false;
    }

    // Check allies for company-overt effect
    for (const ally of charData.allies) {
      const allyDef = defById(state, ally.definitionId);
      if (!allyDef || !isAllyCard(allyDef)) continue;
      if (hasCardEffect(allyDef, 'company-overt')) {
        return false; // overt
      }
    }

    // Check attached hazard permanent-events for company-overt effect
    for (const hazard of charData.hazards) {
      const hazardDef = defById(state, hazard.definitionId);
      if (!hazardDef) continue;
      if (hasCardEffect(hazardDef, 'company-overt')) {
        return false; // overt
      }
    }
  }

  // Fell Rider mode card: permanent event bound to this company with a
  // `company-overt` effect makes the Ringwraith company overt (MELE §1.2).
  // We can only check this when the company ID is available.
  if (company.id !== undefined) {
    for (const card of player.cardsInPlay) {
      if (card.companyId !== company.id) continue;
      const cardDef = defById(state, card.definitionId);
      if (!cardDef) continue;
      if (hasCardEffect(cardDef, 'company-overt')) {
        return false; // overt (e.g. Fell Rider)
      }
    }
  }

  return true; // covert
}

/**
 * The instance ID of the *creature card* behind an attack, or `null` when the
 * attack has no creature card to dispose of (an automatic attack built into a
 * site, an agent, a company-vs-company attack, a card-triggered attack, …).
 *
 * Three {@link AttackSource} variants carry a creature card, each under a
 * different field name:
 *
 * - `creature` — a creature hazard played from hand (`instanceId`)
 * - `on-guard-creature` — a creature revealed from an on-guard slot (`cardInstanceId`)
 * - `played-auto-attack` — a site auto-attack played as a card (`instanceId`)
 *
 * Everything that has to *find the card* after combat — trophy assignment,
 * rule 8.22 starred-creature disposal, kill-pile placement, cancel cleanup —
 * needs exactly this derivation, so it lives here rather than being re-spelled
 * at each site.
 */
export function attackSourceCreatureInstanceId(combat: CombatState): CardInstanceId | null {
  const source = combat.attackSource;
  switch (source.type) {
    case 'creature': return source.instanceId;
    case 'on-guard-creature': return source.cardInstanceId;
    case 'played-auto-attack': return source.instanceId;
    default: return null;
  }
}

/**
 * Per-region-type occurrence counts for a site path, keyed as `{type}Count`
 * so DSL conditions and value expressions can reference them directly
 * (e.g. `destinationSite.sitePath.wildernessCount >= 2`).
 */
export interface RegionTypeCounts {
  wildernessCount: number;
  shadowCount: number;
  darkCount: number;
  coastalCount: number;
  freeCount: number;
  borderCount: number;
}

/**
 * Count occurrences of each region type in a site path.
 *
 * Callers that expose the path length to the DSL spread the result and add
 * their own key for it — the name differs by context (`regionCount` for
 * draw-modifier resolution, `length` for hazard-play conditions).
 */
export function regionTypeCounts(path: readonly RegionType[]): RegionTypeCounts {
  const counts: RegionTypeCounts = {
    wildernessCount: 0, shadowCount: 0, darkCount: 0,
    coastalCount: 0, freeCount: 0, borderCount: 0,
  };
  for (const rt of path) {
    switch (rt) {
      case RegionType.Wilderness: counts.wildernessCount++; break;
      case RegionType.Shadow: counts.shadowCount++; break;
      case RegionType.Dark: counts.darkCount++; break;
      case RegionType.Coastal: counts.coastalCount++; break;
      case RegionType.Free: counts.freeCount++; break;
      case RegionType.Border: counts.borderCount++; break;
    }
  }
  return counts;
}

/**
 * Check whether any of a creature's region types can be keyed to a site path.
 *
 * Each distinct region type is an independent keying option (OR). If the same
 * type appears N times on the creature card, the path must contain at least N
 * regions of that type.
 *
 * Per CoE: "If multiple of the same region type appear on the creature card,
 * the company must be moving through at least that many corresponding regions
 * (but which need not be consecutive)."
 */
export function regionTypesMatch(required: readonly RegionType[], path: readonly RegionType[]): boolean {
  return satisfiedRegionTypes(required, path).length > 0;
}

/**
 * Which of a creature's required region types are individually satisfied by
 * a site path, honoring per-type count thresholds (e.g. Rain-drake td-57:
 * three Wilderness icons OR one Coastal Sea icon — a path with a single
 * Wilderness must not be reported as satisfying the Wilderness keying just
 * because a different type, Coastal Sea, separately meets its own count).
 *
 * Callers that only need a yes/no answer should use {@link regionTypesMatch}.
 * Callers that report *which* type justified the match (e.g. building the
 * `keyedBy` reason attached to a play action) must use this instead of
 * checking `path.includes(rt)`, which ignores the count requirement.
 */
export function satisfiedRegionTypes(required: readonly RegionType[], path: readonly RegionType[]): RegionType[] {
  // Count how many of each type the creature requires
  const requiredCounts = new Map<RegionType, number>();
  for (const rt of required) requiredCounts.set(rt, (requiredCounts.get(rt) ?? 0) + 1);
  // Count how many of each type are in the path
  const pathCounts = new Map<RegionType, number>();
  for (const rt of path) pathCounts.set(rt, (pathCounts.get(rt) ?? 0) + 1);
  // Any type with enough matches in the path is sufficient (OR)
  const satisfied: RegionType[] = [];
  for (const [rt, need] of requiredCounts) {
    if ((pathCounts.get(rt) ?? 0) >= need) satisfied.push(rt);
  }
  return satisfied;
}

/**
 * Derives the list of creature races the defending company has already
 * faced this M/H sub-phase by looking up each hazard name in
 * `phaseState.hazardsEncountered` and extracting its race. Used by
 * creature self-effects (e.g. Orc-lieutenant +4 prowess if an Orc attack
 * was already faced), and by the `followsAttackRaces` creature-keying
 * restriction (e.g. Wolf-riders td-86: "may be played following any Orc
 * attack not keyed to a site") — `hazardsEncountered` only ever records
 * creature-sourced attacks (`combat.attackSource.type === 'creature'`,
 * see `recordHazardEncountered` in `combat-finalize.ts`), which is exactly
 * "not keyed to a site" (a hand-played M/H creature, not a site
 * automatic-attack or on-guard reveal).
 */
export function deriveFacedRaces(state: GameState, hazardNames: readonly string[]): Race[] {
  const races = new Set<Race>();
  for (const name of hazardNames) {
    for (const def of Object.values(state.cardPool)) {
      if ((def as { cardType?: string }).cardType !== 'hazard-creature') continue;
      if (def.name !== name) continue;
      const race = (def as { race?: Race }).race;
      if (race) races.add(race);
      break;
    }
  }
  return Array.from(races);
}

/**
 * True when the target company has, this M/H sub-phase, already faced a
 * creature-sourced attack matching a `followsAttackKeyedTo` restriction: by
 * one of `restriction.races` (any race, if omitted) whose *own play* was
 * keyed by one of `restriction.regionTypes` or `restriction.siteTypes` (any
 * keying, if both omitted). Race is resolved the same way `deriveFacedRaces`
 * does (by name lookup against `hazard-creature` defs in `state.cardPool`),
 * since {@link HazardEncounterKeying} only stores the name and its own
 * declared keying, not the race — the race never varies per-play. Used by
 * Carrion Birds (td-7): "after any Orc, Troll, or Man attack keyed to
 * wilderness."
 */
export function matchesFollowsAttackKeyedTo(
  state: GameState,
  keyingRecords: readonly HazardEncounterKeying[],
  restriction: { readonly races?: readonly Race[]; readonly regionTypes?: readonly RegionType[]; readonly siteTypes?: readonly SiteType[] },
): HazardEncounterKeying | undefined {
  return keyingRecords.find(rec => {
    if (restriction.races) {
      const race = Object.values(state.cardPool).find(
        def => (def as { cardType?: string }).cardType === 'hazard-creature' && def.name === rec.name,
      ) as { race?: Race } | undefined;
      if (!race?.race || !restriction.races.includes(race.race)) return false;
    }
    if (!restriction.regionTypes && !restriction.siteTypes) return true;
    const regionMatch = restriction.regionTypes?.some(rt => rec.regionTypes.includes(rt)) ?? false;
    const siteMatch = restriction.siteTypes?.some(st => rec.siteTypes.includes(st)) ?? false;
    return regionMatch || siteMatch;
  });
}

/**
 * Applies every `tap-on-company-item-play` effect for an item that was just
 * **played** onto `characterId`: each untapped permanent event bound to that
 * character's company (`CardInPlay.companyId`) whose effect's `itemFilter`
 * matches the item is tapped in place.
 *
 * Into the Smoking Cone (dm-146): "Tap this card if the company plays a ring
 * special item". Called from the site-phase item-play handler
 * (`reducer-site.ts`) and from the post-gold-ring-test special-ring play
 * (`applyRingPlayOfferResolution`, `pending-reducers.ts`) — the two ways a
 * company plays an item.
 */
export function tapCompanyCardsOnItemPlay(
  state: GameState,
  playerIndex: number,
  characterId: CardInstanceId,
  itemDef: CardDefinition | undefined,
): GameState {
  if (!itemDef) return state;
  const player = state.players[playerIndex];
  const company = player.companies.find(c => c.characters.includes(characterId));
  if (!company) return state;
  const ctx = {
    item: {
      keywords: (itemDef as { keywords?: readonly string[] }).keywords ?? [],
      name: itemDef.name,
      subtype: (itemDef as { subtype?: string }).subtype,
      cardType: itemDef.cardType,
    },
  };
  const toTap = new Set<string>();
  for (const card of player.cardsInPlay) {
    if (card.companyId !== company.id || card.status !== CardStatus.Untapped) continue;
    const def = defById(state, card.definitionId);
    const trigger = getCardEffects(def).find(
      e => e.type === 'tap-on-company-item-play' && matchesCondition(e.itemFilter, ctx),
    );
    if (!trigger) continue;
    logDetail(`${def?.name ?? '?'}: company ${company.id as string} played ${itemDef.name} — tapping it`);
    toTap.add(card.instanceId as string);
  }
  if (toTap.size === 0) return state;
  return updatePlayer(state, playerIndex, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay.map(c => (toTap.has(c.instanceId as string) ? { ...c, status: CardStatus.Tapped } : c)),
  }));
}

/**
 * Applies every `invert-on-company-card-play` effect for a resource card that
 * was just **played** (resolved into play) on `companyId` or on one of its
 * characters: each `Tapped` permanent event bound to that company whose
 * `cardFilter` matches the played card and whose `when` matches the company's
 * site is inverted in place.
 *
 * Fate of the Ithil-stone (dm-128): "If this card is tapped, invert it … if
 * the company enters Barad-dûr and plays a Stolen Knowledge card during the
 * same site phase." The trigger only fires during the site phase, for the
 * company taking it, once that company has entered its site (any step past
 * `enter-or-skip`). A `singletonLock` effect is skipped when another copy has
 * already claimed the game-wide lock, and claims it on inverting.
 */
export function invertCompanyCardsOnCardPlay(
  state: GameState,
  playerIndex: number,
  companyId: CompanyId | undefined,
  playedDef: CardDefinition | undefined,
): GameState {
  if (!playedDef || !companyId) return state;
  if (state.phaseState.phase !== Phase.Site) return state;
  const siteState = state.phaseState;
  if (siteState.step === 'select-company' || siteState.step === 'siege-attacks' || siteState.step === 'enter-or-skip') return state;
  const player = state.players[playerIndex];
  if (player.id !== state.activePlayer) return state;
  const company = player.companies[siteState.activeCompanyIndex];
  if (!company || company.id !== companyId) return state;
  const siteDef = company.currentSite ? defById(state, company.currentSite.definitionId) : undefined;
  const cardCtx = {
    card: {
      keywords: (playedDef as { keywords?: readonly string[] }).keywords ?? [],
      name: playedDef.name,
      cardType: playedDef.cardType,
    },
  };
  const siteCtx = { site: { name: siteDef?.name } };
  let locks = state.singletonTapLocks ?? [];
  const toInvert = new Set<string>();
  for (const card of player.cardsInPlay) {
    if (card.companyId !== company.id || card.status !== CardStatus.Tapped) continue;
    const def = defById(state, card.definitionId);
    if (!def) continue;
    const trigger = getCardEffects(def).find(
      (e): e is import('../types/effects.js').InvertOnCompanyCardPlayEffect =>
        e.type === 'invert-on-company-card-play'
        && matchesCondition(e.cardFilter, cardCtx)
        && (!e.when || matchesCondition(e.when, siteCtx)),
    );
    if (!trigger) continue;
    if (trigger.singletonLock && locks.includes(def.name)) {
      logDetail(`${def.name}: another copy has already been inverted — this copy cannot be`);
      continue;
    }
    if (trigger.singletonLock) locks = [...locks, def.name];
    logDetail(`${def.name}: company ${company.id as string} played ${playedDef.name} at ${siteDef?.name ?? '?'} — inverting it`);
    toInvert.add(card.instanceId as string);
  }
  if (toInvert.size === 0) return state;
  const inverted = updatePlayer(state, playerIndex, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay.map(c => (toInvert.has(c.instanceId as string) ? { ...c, status: CardStatus.Inverted } : c)),
  }));
  return { ...inverted, singletonTapLocks: locks };
}

/**
 * Fire `on-event: character-gains-item` corruption checks for all characters
 * in the given company that bear a hazard declaring this event. Called after
 * an item is successfully attached to any company member during site phase —
 * both a normal item play and an item taken by a scout via Lucky Search
 * (tw-269).
 * The check is enqueued for the hazard bearer, not the character who gained
 * the item — matching the card text "makes a corruption check each time a
 * character in his company gains an item."
 */
export function fireCharacterGainsItemChecks(
  state: GameState,
  playerIndex: number,
  companyIndex: number,
): GameState {
  const player = state.players[playerIndex];
  const company = player.companies[companyIndex];
  let newState = state;

  for (const charId of company.characters) {
    const char = player.characters[charId];
    if (!char) continue;
    for (const hazard of char.hazards) {
      const hDef = defById(newState, hazard.definitionId);
      for (const effect of getOnEventEffects(hDef, 'character-gains-item')) {
        if (effect.apply.type !== 'force-check' || effect.apply.check !== 'corruption') continue;

        logDetail(`character-gains-item: "${hDef?.name}" triggers corruption check for character ${charId as string}`);
        const possessions = characterPossessions(char);
        newState = enqueueCorruptionCheck(newState, {
          source: hazard.instanceId,
          actor: player.id,
          scope: { kind: 'phase', phase: Phase.Site },
          characterId: charId,
          reason: `${hDef?.name} (item gained)`,
          possessions,
          // CoE 7.1.1: any corruption check declared but not yet resolved may
          // be supported by tapping untapped company mates for +1 each.
          allowSupport: true,
        });
      }
    }
  }
  return newState;
}

/**
 * Sums `body-check-modifier` effect values from all items attached to the
 * character being body-checked (CoE rule 2.V.2.2). A negative total lowers
 * the effective roll, protecting the bearer. Backs Helm of Fear (as-126):
 * "All body checks against the bearer are modified by -1." Returns 0 when no
 * such item is attached. Applies to combat body checks (`combat-actions.ts`)
 * and to every non-combat character body check (prisoner untap checks,
 * Mount Slain, force-check-all-company, event-forced checks) — Troth-ring
 * (as-135): "-1 to all body checks against bearer."
 */
export function bodyCheckRollModifier(state: GameState, charData: CharacterInPlay): number {
  const charDef = defById(state, charData.definitionId);
  const bearerRace = isCharacterCard(charDef) ? charDef.race : undefined;
  let total = 0;
  for (const item of charData.items) {
    const itemDef = defById(state, item.definitionId);
    if (!itemDef) continue;
    for (const effect of getCardEffects(itemDef)) {
      if (effect.type !== 'body-check-modifier') continue;
      if (effect.scope === 'all-attacks') continue; // global modifiers are collected separately
      if (effect.when && !matchesCondition(effect.when, { bearer: { race: bearerRace } })) continue;
      logDetail(`Body-check modifier ${formatSignedNumber(effect.value)} from ${itemDef.name ?? (item.definitionId as string)}`);
      total += effect.value;
    }
  }
  return total;
}

/**
 * Dice-check `modifiers` entry carrying {@link bodyCheckRollModifier} for a
 * non-combat character body check — empty when the character bears no
 * body-check-modifying item, so unaffected checks keep their modifier list.
 */
export function itemBodyCheckModifiers(state: GameState, charData: CharacterInPlay): { kind: 'constant'; value: number }[] {
  const value = bodyCheckRollModifier(state, charData);
  return value !== 0 ? [{ kind: 'constant', value }] : [];
}
