/**
 * @module mh-agents
 *
 * Agent actions during the movement/hazard phase: the per-action handlers
 * (move, move-back, return-home, heal, untap, turn-face-down, key-creatures,
 * influence-attempt and the hazard-granted influence attempts, tap-attack,
 * tap-agent-at-site) plus their private helpers (computeAgentInfluenceAttempt,
 * declareAgentInfluenceAttempt, revealAgentForInfluence,
 * resolveAgent, chargeAgentActionTail, updateAgent, countExtraAgentActions,
 * computeAgentAttackProwess, revealAgentForAttack), and the hazard-slot helpers
 * chargeHazardSlot and commitHazardEventPlay, which `mh-hazard-play` also uses.
 * Extracted from
 * `reducer-movement-hazard.ts` as the provably-closed transitive closure of the
 * agent handlers — it calls no other reducer-movement-hazard function.
 * `reducer-movement-hazard` imports the handlers it dispatches one-way from
 * here; `legal-actions/movement-hazard` imports `countExtraAgentActions` here.
 *
 * Pure relocation: the logic is unchanged from its previous home.
 */

import type { GameState, MovementHazardPhaseState, Company, GameAction, CombatState, CharacterCard, AgentInPlay, SiteInPlay, CardDefinition, CardInstance, PlayHazardAction, GameEffect, SiteCard } from '../index.js';
import type { TapAgentEffect, AgentTapAttackEffect, AgentTapReturnCharacterEffect, AgentTapFactionInfluenceEffect, AgentTapMultiInfluenceEffect, AgentInfluenceBoostEffect, AgentTapOpponentInfluenceEffect } from '../types/effects.js';
import type { CardInstanceId, CompanyId, Race } from '../types/common.js';
import { hasPlayFlag } from '../effects/play-flags.js';
import { getPlayerIndex } from '../state-utils.js';
import { isCharacterCard, isAllyCard, isFactionCard, isSiteCard } from '../types/cards.js';
import { Alignment, CardStatus, Skill } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { logDetail } from './legal-actions/log.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import type { ReducerResult } from './reducer-utils.js';
import { controlCostOf } from './control-cost.js';
import { activeCompany, agentAttackSiteBoost, makeCombatState, characterEntries, defById, findById, findCharacterCompany, getCardEffects, removeById, updatePlayer, wrongActionType, roll2d6, diceRollEffect, effectiveGeneralInfluence, parseHomesiteNames, influenceModificationsNullified, agentCurrentSiteName, agentMatchesFilter, findCardEffect, isCardPlayableAtSiteDef } from './reducer-utils.js';
import { agentSiteAlignment } from '../movement-map.js';
import { enqueueResolution, addConstraint, matchingCheckModifiers } from './pending.js';
import { allyEffectiveMind } from './ally-stats.js';
import { availableDI, normalUnusedDI } from './legal-actions/organization.js';
import { crossAlignmentInfluencePenalty } from '../alignment-rules.js';
import { formatSignedNumber } from '../format-helpers.js';
import { getEffectiveSiteType } from './effective.js';

/**
 * Count the total extra agent actions in play, e.g. Great Need or Purpose
 * (dm-62). Three sources contribute:
 *  - Untargeted cardsInPlay effects (no `attachedToAgentId`), which grant the
 *    bonus to every agent — summed across both players.
 *  - A revealed agent's own `whileRevealed` effect (My Precious dm-29),
 *    scoped to that agent alone.
 *  - A permanent event attached to one specific agent via
 *    `CardInPlay.attachedToAgentId` (Never Seen Him dm-74), scoped to that
 *    agent alone.
 *
 * When `agentId` is given, the result is the total applicable to that one
 * agent (untargeted + its own self/attached bonuses). When omitted (legacy
 * callers), self/attached bonuses are summed across every agent — the
 * pre-existing behavior for callers that don't yet know which agent they
 * care about. Exported so legal-actions can reuse the same logic.
 */
export function countExtraAgentActions(state: GameState, agentId?: CompanyId): number {
  const sumEffects = (defId: CardDefinition['id'], requireGlobal: boolean, revealed: boolean): number =>
    getCardEffects(defById(state, defId)).reduce(
      (n, e) => {
        if (e.type !== 'extra-agent-actions') return n;
        const eff = e as { value?: number; whileRevealed?: boolean };
        // A card in cardsInPlay contributes only if it is NOT a face-up-agent
        // effect; an agent contributes its whileRevealed effect only while revealed.
        if (requireGlobal && eff.whileRevealed) return n;
        if (!requireGlobal && (!eff.whileRevealed || !revealed)) return n;
        return n + (eff.value ?? 0);
      }, 0,
    );
  return state.players.reduce((sum, p) =>
    sum
      + p.cardsInPlay
        .filter(card => card.attachedToAgentId === undefined || card.attachedToAgentId === agentId)
        .reduce((s, card) => s + sumEffects(card.definitionId, true, false), 0)
      + p.agents
        .filter(a => agentId === undefined || a.id === agentId)
        .reduce((s, a) => s + sumEffects(a.character.definitionId, false, a.revealed), 0),
  0);
}

/**
 * Shared helper: charge one hazard slot unless the play is `free`, and reset the
 * resource player's pass, since any hazard play lets them respond again.
 *
 * Free plays are a hazard with the `no-hazard-limit` flag or a limit exemption,
 * and an agent's extra action granted by an effect like Great Need or Purpose:
 * only the agent's BASE action costs a slot (extra actions have
 * remainingActions <= extraAgentActions before decrement).
 */
export function chargeHazardSlot(mhState: MovementHazardPhaseState, free: boolean): MovementHazardPhaseState {
  return {
    ...mhState,
    hazardsPlayedThisCompany: free ? mhState.hazardsPlayedThisCompany : mhState.hazardsPlayedThisCompany + 1,
    resourcePlayerPassed: false,
  };
}

/**
 * Commit a hazard short-event that bypasses the chain: move the card from hand
 * to discard and charge its hazard slot (free with the `no-hazard-limit` flag).
 */
export function commitHazardEventPlay(
  state: GameState,
  mhState: MovementHazardPhaseState,
  hazardIndex: number,
  handCard: CardInstance,
  def: CardDefinition,
): GameState {
  return {
    ...updatePlayer(state, hazardIndex, p => ({
      ...p,
      hand: removeById(p.hand, handCard.instanceId),
      discardPile: [...p.discardPile, handCard],
    })),
    phaseState: chargeHazardSlot(mhState, hasPlayFlag(def, 'no-hazard-limit')),
  };
}

/**
 * Shared helper: update one agent in the hazard player's agents array.
 */
function updateAgent(
  state: GameState,
  hazardIndex: number,
  agentIdx: number,
  updater: (a: AgentInPlay) => AgentInPlay,
): GameState {
  return updatePlayer(state, hazardIndex, p => ({
    ...p,
    agents: p.agents.map((a, i) => i === agentIdx ? updater(a) : a),
  }));
}


/**
 * Handle `agent-move`: move agent to an adjacent site from its location deck.
 *
 * Pushes destination site onto `siteStack`, taps agent, increments hazard count.
 */
/**
 * Locate the acting agent for an agent action. Returns the hazard player's
 * index, the player, the agent's index, and the agent — or an error if no
 * agent matches. Shared opening for every `agent-*` handler.
 */
function resolveAgent(
  state: GameState,
  playerId: import('../types/common.js').PlayerId,
  agentId: string,
): { hazardIndex: number; hazardPlayer: GameState['players'][number]; agentIdx: number; agent: AgentInPlay } | { error: string } {
  const hazardIndex = getPlayerIndex(state, playerId);
  const hazardPlayer = state.players[hazardIndex];
  const agentIdx = hazardPlayer.agents.findIndex(a => a.id === agentId);
  if (agentIdx === -1) return { error: 'Agent not found' };
  return { hazardIndex, hazardPlayer, agentIdx, agent: hazardPlayer.agents[agentIdx] };
}

/**
 * Shared tail for the simple status-change agent actions: apply `mutate` to
 * the agent, decrement its remaining actions, and charge the agent action
 * (extra-action aware). The action is "extra" when the agent's remaining
 * actions are already within the granted-extra count.
 */
function chargeAgentActionTail(
  state: GameState,
  mhState: MovementHazardPhaseState,
  agentRef: { hazardIndex: number; agentIdx: number; agent: AgentInPlay },
  mutate: (a: AgentInPlay) => AgentInPlay,
): ReducerResult {
  const isExtra = agentRef.agent.remainingActions <= countExtraAgentActions(state, agentRef.agent.id);
  const newState = updateAgent(state, agentRef.hazardIndex, agentRef.agentIdx,
    a => ({ ...mutate(a), remainingActions: a.remainingActions - 1 }));
  return { state: { ...newState, phaseState: chargeHazardSlot(mhState, isExtra) } };
}

export function handleAgentMove(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-move') return wrongActionType(state, action, 'agent-move');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  const { hazardIndex, hazardPlayer, agentIdx, agent: agentBeforeMove } = r;

  const destCard = findById(hazardPlayer.siteDeck, action.destinationSiteInstanceId);
  if (!destCard) return { state, error: 'Destination site not in location deck' };

  const destDef = defById(state, destCard.definitionId);
  const destName = destDef && isSiteCard(destDef) ? destDef.name : String(destCard.definitionId);
  logDetail(`Agent ${action.agentId as string}: moving to "${destName}"`);

  const destEntry: SiteInPlay = {
    instanceId: destCard.instanceId,
    definitionId: destCard.definitionId,
    status: CardStatus.Untapped,
  };

  const isExtraMove = agentBeforeMove.remainingActions <= countExtraAgentActions(state, agentBeforeMove.id);

  const newState = updatePlayer(state, hazardIndex, p => ({
    ...p,
    agents: p.agents.map((a, i) => i !== agentIdx ? a : {
      ...a,
      character: { ...a.character, status: CardStatus.Tapped },
      siteStack: [...a.siteStack, destEntry],
      remainingActions: a.remainingActions - 1,
    }),
    siteDeck: removeById(p.siteDeck, destCard.instanceId),
  }));

  return { state: { ...newState, phaseState: chargeHazardSlot(mhState, isExtraMove) } };
}

/**
 * Handle `agent-move-back`: move agent one step back along its site stack.
 *
 * Pops the top site from `siteStack` (returning it to location deck), taps agent.
 */
export function handleAgentMoveBack(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-move-back') return wrongActionType(state, action, 'agent-move-back');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  const { hazardIndex, agentIdx, agent } = r;
  if (agent.siteStack.length <= 1) return { state, error: 'Cannot move back: no prior site in stack' };

  const topSite = agent.siteStack[agent.siteStack.length - 1];
  const backDef = state.cardPool[agent.siteStack[agent.siteStack.length - 2].definitionId];
  const backName = backDef && isSiteCard(backDef) ? backDef.name : 'previous site';
  logDetail(`Agent ${action.agentId as string}: moving back to "${backName}", returning ${topSite.instanceId as string} to deck`);

  const isExtraMoveBack = agent.remainingActions <= countExtraAgentActions(state, agent.id);
  const newState = updatePlayer(state, hazardIndex, p => ({
    ...p,
    agents: p.agents.map((a, i) => i !== agentIdx ? a : {
      ...a,
      character: { ...a.character, status: CardStatus.Tapped },
      siteStack: a.siteStack.slice(0, -1),
      remainingActions: a.remainingActions - 1,
    }),
    siteDeck: [...p.siteDeck, topSite],
  }));

  return { state: { ...newState, phaseState: chargeHazardSlot(mhState, isExtraMoveBack) } };
}

/**
 * Handle `agent-return-home`: return agent to a home site, clearing the site stack.
 *
 * All current siteStack entries are returned to location deck; chosen home site becomes sole entry.
 * Taps agent.
 */
/**
 * Handle `agent-return-home`: return agent to its home site.
 *
 * All siteStack entries are returned to the location deck. Does NOT tap
 * the agent (rule 4.1). For face-down agents, siteStack becomes empty.
 * For face-up agents, the chosen home site card is placed with the agent.
 */
export function handleAgentReturnHome(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-return-home') return wrongActionType(state, action, 'agent-return-home');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  const { hazardIndex, hazardPlayer, agentIdx, agent } = r;

  if (agent.revealed) {
    // Face-up: home site card must be placed with agent
    const homeCard = hazardPlayer.siteDeck.find(s => s.instanceId === action.homeSiteInstanceId);
    if (!homeCard) return { state, error: 'Home site not in location deck (required for face-up agent)' };

    const homeDef = defById(state, homeCard.definitionId);
    const homeName = homeDef && isSiteCard(homeDef) ? homeDef.name : String(homeCard.definitionId);
    logDetail(`Agent ${action.agentId as string}: returning home (face-up) to "${homeName}", returning ${agent.siteStack.length} site(s) to deck`);

    const homeSiteEntry: SiteInPlay = {
      instanceId: homeCard.instanceId,
      definitionId: homeCard.definitionId,
      status: CardStatus.Untapped,
    };

    const isExtraReturnFaceUp = agent.remainingActions <= countExtraAgentActions(state, agent.id);
    const newState = updatePlayer(state, hazardIndex, p => ({
      ...p,
      agents: p.agents.map((a, i) => i !== agentIdx ? a : {
        ...a,
        siteStack: [homeSiteEntry],
        remainingActions: a.remainingActions - 1,
        // does NOT tap (rule 4.1)
      }),
      siteDeck: [...removeById(p.siteDeck, homeCard.instanceId), ...agent.siteStack],
    }));
    return { state: { ...newState, phaseState: chargeHazardSlot(mhState, isExtraReturnFaceUp) } };
  }

  // Face-down: siteStack becomes empty, no site card needed
  logDetail(`Agent ${action.agentId as string}: returning home (face-down), returning ${agent.siteStack.length} site(s) to deck`);

  const isExtraReturnFaceDown = agent.remainingActions <= countExtraAgentActions(state, agent.id);
  const newState = updatePlayer(state, hazardIndex, p => ({
    ...p,
    agents: p.agents.map((a, i) => i !== agentIdx ? a : {
      ...a,
      siteStack: [],
      remainingActions: a.remainingActions - 1,
      // does NOT tap (rule 4.1)
    }),
    siteDeck: [...p.siteDeck, ...agent.siteStack],
  }));
  return { state: { ...newState, phaseState: chargeHazardSlot(mhState, isExtraReturnFaceDown) } };
}

/**
 * Handle `agent-heal`: heal a wounded (Inverted) agent to Tapped.
 */
export function handleAgentHeal(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-heal') return wrongActionType(state, action, 'agent-heal');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  if (r.agent.character.status !== CardStatus.Inverted) return { state, error: 'Agent is not wounded' };
  logDetail(`Agent ${action.agentId as string}: healed (inverted → tapped)`);
  return chargeAgentActionTail(state, mhState, r, a => ({ ...a, character: { ...a.character, status: CardStatus.Tapped } }));
}

/**
 * Handle `agent-untap`: untap a tapped agent.
 */
export function handleAgentUntap(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-untap') return wrongActionType(state, action, 'agent-untap');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  if (r.agent.character.status !== CardStatus.Tapped) return { state, error: 'Agent is not tapped' };
  logDetail(`Agent ${action.agentId as string}: untapped`);
  return chargeAgentActionTail(state, mhState, r, a => ({ ...a, character: { ...a.character, status: CardStatus.Untapped } }));
}

/**
 * Handle `agent-turn-face-down`: turn a revealed untapped agent face-down.
 *
 * Does not tap the agent. The current site remains in siteStack (now face-down).
 */
export function handleAgentTurnFaceDown(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-turn-face-down') return wrongActionType(state, action, 'agent-turn-face-down');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  if (!r.agent.revealed) return { state, error: 'Agent is not revealed' };
  if (r.agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped to turn face-down' };
  logDetail(`Agent ${action.agentId as string}: turned face-down`);
  return chargeAgentActionTail(state, mhState, r, a => ({ ...a, revealed: false }));
}

/**
 * Handle `agent-key-creatures`: tap an untapped agent to key creatures to its site.
 *
 * Taps the agent. (The actual keying logic for creature hazards is handled
 * by the hazard-play legal-action computer which checks `keyedAgents`.)
 */
export function handleAgentKeyCreatures(state: GameState, action: GameAction, mhState: MovementHazardPhaseState): ReducerResult {
  if (action.type !== 'agent-key-creatures') return wrongActionType(state, action, 'agent-key-creatures');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  if (r.agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped to key creatures' };
  logDetail(`Agent ${action.agentId as string}: tapped to key creatures to its site`);
  return chargeAgentActionTail(state, mhState, r, a => ({ ...a, character: { ...a.character, status: CardStatus.Tapped } }));
}

/**
 * Handle `agent-influence-attempt` (rule 10.14).
 *
 * The agent taps (not as an agent action, not against hazard limit) and is
 * revealed. The influence attempt is resolved using the standard
 * `opponent-influence-defend` pending resolution with rule 10.14 bonuses:
 *   - +2 to influencer DI if agent is at one of its home sites
 *   - Target mind treated as 0, +2 to attacker roll if target shares a home
 *     site with the agent (character/ally) or faction is playable at agent's
 *     home site (faction)
 */
/**
 * Sum an agent's conditional `direct-influence` stat-modifiers whose `when`
 * condition matches the given influence context. Agents live in `player.agents`
 * — outside `recompute-derived` (which only processes `player.characters`) — so
 * an agent's conditional DI bonus is applied here at influence time rather than
 * via effective stats. Used by Lobelia dm-28 ("+3 direct influence against
 * Hobbits and Hobbit factions").
 */
function agentConditionalDirectInfluence(agentDef: CardDefinition, ctx: Record<string, unknown>): number {
  let bonus = 0;
  for (const eff of getCardEffects(agentDef)) {
    if (eff.type !== 'stat-modifier' || eff.stat !== 'direct-influence') continue;
    if (typeof eff.value !== 'number') continue;
    if (eff.when && !matchesCondition(eff.when, ctx)) continue;
    bonus += eff.value;
  }
  return bonus;
}

/**
 * Consume one-shot influence `check-modifier` constraints banked on the given
 * agent (Good Sense Revolts dm-61's "Alternatively, modify an influence
 * attempt by an agent by +4" mode) whose `when` matches the attempt about to
 * resolve. Mirrors the opponent-influence boost fold in
 * `handleOpponentInfluenceAttempt` (reducer-site.ts lines ~4243-4262), scoped
 * to agent-initiated rule-10.14 attempts — native ability or a granted
 * attempt — instead of a normal character's declared attempt.
 */
function foldAgentInfluenceBoost(
  state: GameState,
  agentCharacterInstanceId: CardInstanceId,
  ctx: Record<string, unknown>,
): { boost: number; consumedIds: readonly string[] } {
  let boost = 0;
  const consumedIds: string[] = [];
  for (const constraint of matchingCheckModifiers(state, 'influence', { characterId: agentCharacterInstanceId, ctx })) {
    if (!constraint.kind.when) continue;
    boost += constraint.kind.value;
    consumedIds.push(constraint.id as string);
    logDetail(`Agent influence boost ${formatSignedNumber(constraint.kind.value)} from ${constraint.sourceDefinitionId as string} (consumed)`);
  }
  return { boost, consumedIds };
}

/** One opponent card an agent may target with a rule-10.14 influence attempt. */
export interface AgentInfluenceTarget {
  readonly kind: 'character' | 'ally' | 'faction';
  readonly instanceId: CardInstanceId;
}

/**
 * The site cards standing for sites an agent is at or calls home: those named
 * by `siteNames` in the site alignment the agent's player moves with
 * ({@link agentSiteAlignment} of the opponent of `resourcePlayer`), falling
 * back to every version of the site when that alignment has none (e.g. a
 * Balrog player's agent at a site with no Balrog printing).
 */
function agentSiteDefs(
  state: GameState,
  resourcePlayer: GameState['players'][number],
  siteNames: readonly string[],
): SiteCard[] {
  const hazardPlayer = state.players.find(p => p.id !== resourcePlayer.id);
  const siteAlignment = hazardPlayer ? agentSiteAlignment(hazardPlayer.alignment) : undefined;
  const named = Object.values(state.cardPool).filter((d): d is SiteCard => isSiteCard(d) && siteNames.includes(d.name));
  return siteNames.flatMap(name => {
    const versions = named.filter(d => d.name === name);
    const own = versions.filter(d => d.alignment === siteAlignment);
    return own.length > 0 ? own : versions;
  });
}

/**
 * Whether `def` (an ally or faction of `resourcePlayer`) is playable at one of
 * the sites named `siteNames` as an agent of the opponent sees them (see
 * {@link agentSiteDefs}). Uses the engine's generic ally/faction playability
 * check {@link isCardPlayableAtSiteDef}, so a card playable in a region or at
 * a site type counts, not just one naming the site. Backs rule 10.14 (CoE
 * 8.5): a faction target must be playable at the agent's site ("at any site
 * where the faction could have been played", CRF), and a target playable at
 * one of the agent's home sites is treated as at home.
 */
export function isPlayableAtAgentSite(
  state: GameState,
  resourcePlayer: GameState['players'][number],
  def: CardDefinition,
  siteNames: readonly string[],
): boolean {
  return agentSiteDefs(state, resourcePlayer, siteNames).some(s => isCardPlayableAtSiteDef(def, s, state));
}

/** The rule-10.14 numbers of one agent influence attempt, before the roll. */
interface AgentInfluenceAttemptStats {
  /** Agent's direct influence: printed, +2 at a home site, plus its own conditional DI. */
  readonly influencerDI: number;
  /** Target mind / faction value (0 when {@link targetAtAgentHome}). */
  readonly targetMind: number;
  /** Unused direct influence of the character controlling the target. */
  readonly controllerDI: number;
  /** Bonus added to the hazard player's roll (+2 when {@link targetAtAgentHome}). */
  readonly rollBonus: number;
  /**
   * The target shares one of the agent's home sites: a character with the
   * same home site, an ally or faction playable at one of them. Allies carry
   * no printed home site, so their playable sites stand in for it — the
   * wording of Good Sense Revolts (dm-61) and Your Welcome Is Doubtful
   * (dm-104).
   */
  readonly targetAtAgentHome: boolean;
  /** Display name of the target, for logs and dice labels. */
  readonly targetName: string;
}

/**
 * Compute the rule-10.14 attempt numbers for an agent influencing one of the
 * opponent's cards — shared by the native `agent-tap-influence` ability
 * (Golodhros dm-14) and every hazard that grants an agent an attempt
 * (Twisted Tales dm-96, Good Sense Revolts dm-61, Will not Come Down dm-101,
 * Your Welcome Is Doubtful dm-104):
 *  - +2 direct influence while the agent is at one of its home sites, plus
 *    the agent's own conditional DI against the target (Lobelia dm-28).
 *  - A target at the agent's home (see
 *    {@link AgentInfluenceAttemptStats.targetAtAgentHome}) counts as mind /
 *    value 0 with +2 to the roll.
 *  - A faction must be playable at the agent's site, and one that "may not be
 *    influenced by an opponent" (Army of the Dead tw-193) is refused.
 *
 * Webs of Fear & Treachery (le-150) zeroes card-sourced influence
 * modifications: the defending controller's unused DI drops to its normal
 * value, while the rules-level home-site bonuses and the agent's own printed
 * DI modifiers survive.
 */
function computeAgentInfluenceAttempt(
  state: GameState,
  resourcePlayer: GameState['players'][number],
  agentDef: CharacterCard,
  agentSiteName: string | null,
  target: AgentInfluenceTarget,
  label: string,
): AgentInfluenceAttemptStats | { error: string } {
  const homesiteNames = parseHomesiteNames(agentDef.homesite ?? '');
  const isAtHome = agentSiteName !== null && homesiteNames.includes(agentSiteName);
  let influencerDI = agentDef.directInfluence ?? 0;
  if (isAtHome) {
    influencerDI += 2;
    logDetail(`${label}: agent ${agentDef.name} is at home site ${agentSiteName} → +2 DI (total: ${influencerDI})`);
  }
  const addConditionalDI = (ctx: Record<string, unknown>, against: string): void => {
    const diBonus = agentConditionalDirectInfluence(agentDef, ctx);
    if (!diBonus) return;
    influencerDI += diBonus;
    logDetail(`${label}: agent ${agentDef.name} +${diBonus} DI vs ${against} (total: ${influencerDI})`);
  };
  const controllerUnusedDI = (id: CardInstanceId): number => influenceModificationsNullified(state)
    ? normalUnusedDI(state, id, resourcePlayer, [], { reason: 'influence-check' })
    : availableDI(state, id, resourcePlayer);
  // "Playable at one of the agent's home sites" uses the same per-entry
  // matching as playing the card there (named site, site type, region, `when`
  // conditions — Roäc the Raven tw-320 is playable anywhere in Northern
  // Rhovanion), against the home-site versions the agent's player moves with.
  const atHome = (def: CardDefinition): boolean => isPlayableAtAgentSite(state, resourcePlayer, def, homesiteNames);

  let targetMind: number;
  let controllerDI = 0;
  let targetAtAgentHome: boolean;
  let targetName: string;

  if (target.kind === 'character') {
    const targetChar = resourcePlayer.characters[target.instanceId];
    if (!targetChar) return { error: 'Target character not found' };
    const targetDef = defById(state, targetChar.definitionId);
    if (!targetDef || !isCharacterCard(targetDef)) return { error: 'Target is not a character' };
    targetName = targetDef.name;
    addConditionalDI({ reason: 'influence-check', target: { race: targetDef.race } }, `${targetDef.race} ${targetDef.name}`);
    // A `control-restriction` overrides the influence-to-control threshold.
    targetMind = controlCostOf(state, targetChar, targetDef.mind ?? null) ?? 0;
    targetAtAgentHome = parseHomesiteNames(targetDef.homesite ?? '').some(h => homesiteNames.includes(h));
    if (targetChar.controlledBy !== 'general') controllerDI = controllerUnusedDI(targetChar.controlledBy);
  } else if (target.kind === 'ally') {
    const owner = characterEntries(resourcePlayer).find(([, c]) => c.allies.some(a => a.instanceId === target.instanceId));
    if (!owner) return { error: 'Target ally not found' };
    const [oppCharId, oppChar] = owner;
    const allyInst = oppChar.allies.find(a => a.instanceId === target.instanceId)!;
    const allyDef = defById(state, allyInst.definitionId);
    // A converted-creature ally (Ready to His Will) carries its mind on the
    // instance override; otherwise the target must be a real ally card.
    if (!allyInst.statOverride && (!allyDef || !isAllyCard(allyDef))) return { error: 'Target is not an ally' };
    targetName = allyDef?.name ?? (allyInst.instanceId as string);
    targetMind = allyEffectiveMind(state, allyInst, findCharacterCompany(resourcePlayer.companies, oppCharId));
    controllerDI = controllerUnusedDI(oppCharId);
    targetAtAgentHome = allyDef !== undefined && isAllyCard(allyDef) && atHome(allyDef);
  } else {
    const targetFaction = findById(resourcePlayer.cardsInPlay, target.instanceId);
    if (!targetFaction) return { error: 'Target faction not found' };
    const factionDef = defById(state, targetFaction.definitionId);
    if (!factionDef || !isFactionCard(factionDef)) return { error: 'Target is not a faction' };
    targetName = factionDef.name;
    if (factionDef.noOpponentInfluence) return { error: `${factionDef.name} may not be influenced by an opponent` };
    // Rule 10.14: the agent must be at a site where the faction is playable.
    if (agentSiteName === null || !isPlayableAtAgentSite(state, resourcePlayer, factionDef, [agentSiteName])) {
      return { error: `${factionDef.name} is not playable at ${agentSiteName ?? 'the agent\'s site'}` };
    }
    addConditionalDI({ reason: 'faction-influence-check', faction: { race: (factionDef as { race?: Race }).race } }, `faction ${factionDef.name}`);
    targetMind = factionDef.inPlayInfluenceNumber ?? factionDef.influenceNumber;
    targetAtAgentHome = atHome(factionDef);
  }

  if (targetAtAgentHome) {
    targetMind = 0;
    logDetail(`${label}: ${target.kind} ${targetName} is at ${agentDef.name}'s home site → mind/value = 0, +2 roll`);
  }
  return { influencerDI, targetMind, controllerDI, rollBonus: targetAtAgentHome ? 2 : 0, targetAtAgentHome, targetName };
}

/** How a particular source declares an agent influence attempt. */
interface AgentInfluenceDeclaration {
  /** Log / dice-label prefix: the granting card's name, or "Agent influence". */
  readonly label: string;
  /** Source of the `opponent-influence-defend` resolution. */
  readonly source: CardInstanceId;
  /** Applied to the state before the reveal (a granting hazard's own discard + hazard count). */
  readonly commit?: (state: GameState) => GameState;
  /** The granting card's own modifier to the attempt, given whether the target is at the agent's home. */
  readonly cardBonus?: (targetAtAgentHome: boolean) => number;
  /** The attempt succeeds without a roll when the target is at the agent's home (Twisted Tales dm-96). */
  readonly autoSuccessAtHomeSite?: boolean;
  /** "Unused general influence modification does not apply" (Will not Come Down dm-101). */
  readonly ignoreGeneralInfluenceModification?: boolean;
  /** A successful attempt returns the target to hand instead of discarding it (dm-101). */
  readonly returnToHandInsteadOfDiscard?: boolean;
}

/**
 * Declare a rule-10.14 influence attempt by one of the hazard player's agents
 * against one of the opponent's cards — the single path behind the native
 * `agent-tap-influence` ability and every hazard granting such an attempt.
 *
 * Computes the attempt via {@link computeAgentInfluenceAttempt}, applies the
 * granting card's `commit`, taps and reveals the agent (full rule-9.04 reveal,
 * {@link revealAgentForInfluence}; not an agent action, so `remainingActions`
 * is untouched), folds and consumes any boost banked on the agent by Good
 * Sense Revolts mode B ({@link foldAgentInfluenceBoost}), rolls unless the
 * attempt is automatic, and enqueues the standard `opponent-influence-defend`
 * resolution. Agents never reveal an identical card (`revealedCard: null`).
 */
function declareAgentInfluenceAttempt(
  state: GameState,
  hazardIndex: number,
  agent: AgentInPlay,
  agentDef: CharacterCard,
  target: AgentInfluenceTarget,
  decl: AgentInfluenceDeclaration,
): ReducerResult {
  const hazardPlayer = state.players[hazardIndex];
  const resourcePlayer = state.players[1 - hazardIndex];
  const agentSiteName = agentCurrentSiteName(state, agent, agentDef);
  const stats = computeAgentInfluenceAttempt(state, resourcePlayer, agentDef, agentSiteName, target, decl.label);
  if ('error' in stats) return { state, error: stats.error };

  const autoSuccess = stats.targetAtAgentHome && decl.autoSuccessAtHomeSite === true;
  const { boost: bankedBoost, consumedIds } = foldAgentInfluenceBoost(state, agent.character.instanceId, {
    reason: 'opponent-influence-check',
    target: { kind: target.kind },
  });
  const boostModifier = (decl.cardBonus?.(stats.targetAtAgentHome) ?? 0) + bankedBoost;

  const revealed = revealAgentForInfluence(decl.commit ? decl.commit(state) : state, hazardIndex, agent, agentSiteName);
  if ('error' in revealed) return { state, error: revealed.error };
  let newState: GameState = {
    ...revealed,
    activeConstraints: revealed.activeConstraints.filter(c => !consumedIds.includes(c.id as string)),
  };

  // An automatically successful attempt needs no attacker roll.
  let attackerRoll = 0;
  const effects: GameEffect[] = [];
  if (!autoSuccess) {
    const { roll, rng, cheatRollTotal } = roll2d6(newState);
    attackerRoll = roll.die1 + roll.die2 + stats.rollBonus;
    effects.push(diceRollEffect(hazardPlayer.name, roll, `${decl.label}: ${agentDef.name} influences ${stats.targetName}${stats.rollBonus > 0 ? ` (+${stats.rollBonus} bonus)` : ''}`));
    newState = { ...newState, rng, cheatRollTotal };
  }

  const opponentGI = effectiveGeneralInfluence(state, resourcePlayer.id, decl.ignoreGeneralInfluenceModification) - resourcePlayer.generalInfluenceUsed;
  const crossAlignmentPenalty = crossAlignmentInfluencePenalty(hazardPlayer.alignment, resourcePlayer.alignment);

  logDetail(`${decl.label}: ${agentDef.name} (at ${agentSiteName ?? '?'}) influences ${target.kind} ${stats.targetName} — roll ${attackerRoll}, DI ${stats.influencerDI}, GI ${opponentGI}, value ${stats.targetMind}, boost ${formatSignedNumber(boostModifier)}${autoSuccess ? ', AUTOMATIC SUCCESS' : ''}`);

  newState = enqueueResolution(newState, {
    source: decl.source,
    actor: resourcePlayer.id,
    scope: { kind: 'phase-step', phase: Phase.MovementHazard, step: 'play-hazards' },
    kind: {
      type: 'opponent-influence-defend',
      attempt: {
        influencerId: agent.character.instanceId,
        targetInstanceId: target.instanceId,
        targetKind: target.kind,
        targetPlayer: resourcePlayer.id,
        attackerRoll,
        influencerDI: stats.influencerDI,
        opponentGI,
        targetMind: stats.targetMind,
        controllerDI: stats.controllerDI,
        crossAlignmentPenalty,
        boostModifier,
        ...(autoSuccess ? { autoSuccess: true } : {}),
        revealedCard: null,
        ...(decl.returnToHandInsteadOfDiscard ? { returnToHandInsteadOfDiscard: true } : {}),
      },
    },
  });

  return { state: newState, effects };
}

/**
 * Handle `agent-influence-attempt`: an agent with the native
 * `agent-tap-influence` ability (Golodhros dm-14) taps to influence an
 * opponent's character, ally or faction (rule 10.14). Not an agent action
 * and not a hazard play — see {@link declareAgentInfluenceAttempt}.
 */
export function handleAgentInfluenceAttempt(
  state: GameState,
  action: GameAction,
  _mhState: MovementHazardPhaseState,
): ReducerResult {
  if (action.type !== 'agent-influence-attempt') return wrongActionType(state, action, 'agent-influence-attempt');
  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  const { hazardIndex, agent } = r;
  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) return { state, error: 'Agent definition not found' };
  const tapInfluenceEff = findCardEffect(agentDef, 'agent-tap-influence');
  if (!tapInfluenceEff) return { state, error: 'Agent does not have agent-tap-influence effect' };
  if (!tapInfluenceEff.targetKinds.includes(action.targetKind)) return { state, error: `${agentDef.name} may not influence a ${action.targetKind}` };
  if (agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped' };

  logDetail(`Agent influence attempt: ${agentDef.name} (agent-${agent.id as string}) → ${action.targetKind} ${action.targetInstanceId as string}`);
  return declareAgentInfluenceAttempt(state, hazardIndex, agent, agentDef,
    { kind: action.targetKind, instanceId: action.targetInstanceId },
    { label: 'Agent influence', source: agent.character.instanceId });
}

/**
 * Handle `agent-tap-attack` — an agent taps itself during the M/H phase to
 * attack the active company (e.g. The Grimburgoth dm-15, rule 10.14 analog).
 *
 * - Does NOT count as an agent action (remainingActions unchanged).
 * - Does NOT count against the hazard limit.
 * - Prowess computed before reveal (rule 9.06).
 * - Agent is revealed if face-down, then tapped.
 */
/**
 * Pre-reveal agent attack stats (rule 9.06): prowess from face-down/at-home/
 * wounded modifiers + the effect's bonus, plus the active company and its
 * destination site (for the reveal). Shared by the tap-attack and
 * tap-agent-at-site paths.
 */
function computeAgentAttackProwess(
  state: GameState,
  mhState: MovementHazardPhaseState,
  agent: AgentInPlay,
  agentDef: CharacterCard,
  prowessBonus: number,
): { prowess: number; body: number; isFaceDown: boolean; isAtHome: boolean; destSiteInst: SiteInPlay | null; company: Company } {
  const company = activeCompany(state)!;
  const destSiteInst = company?.destinationSite ?? company?.currentSite ?? null;
  let destSiteName: string | undefined;
  if (destSiteInst) {
    const destSiteDef = defById(state, destSiteInst.definitionId);
    if (destSiteDef && isSiteCard(destSiteDef)) destSiteName = destSiteDef.name;
  }
  const isFaceDown = !agent.revealed;
  const isWounded = agent.character.status === CardStatus.Inverted;
  const homesiteNames = parseHomesiteNames(agentDef.homesite ?? '');
  const isAtHome = destSiteName !== undefined && homesiteNames.includes(destSiteName);

  let prowess = agentDef.prowess;
  let body = agentDef.body;
  if (isWounded) prowess -= 2;
  if (isFaceDown && !isAtHome) prowess += 2;
  // Rule 3.iv.6.1: at its home site the agent also gets +1 body (both
  // face-down +5 and face-up +2 prowess tiers carry it) — mirrors the
  // site-phase declare-agent-attack path in reducer-site.ts.
  if (isFaceDown && isAtHome) { prowess += 5; body += 1; }
  if (!isFaceDown && isAtHome) { prowess += 2; body += 1; }
  prowess += prowessBonus;
  return { prowess, body, isFaceDown, isAtHome, destSiteInst, company };
}

/**
 * Reveal a face-down agent for an attack (returning prior stack sites to the
 * deck, binding the chosen home site or flagging EOT-discard when none), or
 * just tap an already-revealed agent. `markActed` additionally zeroes the
 * agent's `remainingActions` (the tap-agent-at-site path consumes the action;
 * the tap-attack path does not). Returns the new state or an error.
 */
function revealAgentForAttack(
  state: GameState,
  hazardIndex: number,
  hazardPlayer: GameState['players'][number],
  agent: AgentInPlay,
  agentInstanceId: CardInstanceId,
  isFaceDown: boolean,
  destSiteInst: SiteInPlay | null,
  homeSiteInstanceId: CardInstanceId | undefined,
  markActed: boolean,
): GameState | { error: string } {
  const acted = markActed ? { remainingActions: 0 } : {};
  if (!isFaceDown) {
    return updatePlayer(state, hazardIndex, p => ({
      ...p,
      agents: p.agents.map(a => a.character.instanceId === agentInstanceId
        ? { ...a, character: { ...a.character, status: CardStatus.Tapped as const }, ...acted }
        : a,
      ),
    }));
  }
  const currentSiteEntry = agent.siteStack.length > 0
    ? agent.siteStack[agent.siteStack.length - 1]
    : destSiteInst;
  const emptyStack = agent.siteStack.length === 0;
  // Traveled agent (non-empty stack): its current site card already sits on
  // top of its own stack — no deck card is needed, and the rule 4.2.2 / 9.04
  // reveal penalty ("discard at end of turn if revealed without a site") is
  // scoped to reveals AT A HOME SITE, so it never applies here. The earlier
  // code conflated the two cases: with a homeSiteInstanceId it deleted the
  // home-site deck card into nothing; without one it wrongly doomed the agent.
  if (!emptyStack) {
    const priorStackSites = agent.siteStack.slice(0, -1);
    const newSiteStack = [{ instanceId: currentSiteEntry!.instanceId, definitionId: currentSiteEntry!.definitionId, status: CardStatus.Untapped as const }];
    return updatePlayer(state, hazardIndex, p => ({
      ...p,
      agents: p.agents.map(a => a.character.instanceId === agentInstanceId
        ? { ...a, revealed: true, character: { ...a.character, status: CardStatus.Tapped as const }, siteStack: newSiteStack, ...acted }
        : a,
      ),
      siteDeck: [...p.siteDeck, ...priorStackSites],
    }));
  }
  if (homeSiteInstanceId) {
    const homeSiteCard = findById(hazardPlayer.siteDeck, homeSiteInstanceId);
    if (!homeSiteCard) {
      return { error: `Home site ${homeSiteInstanceId as string} not in hazard player's site deck` };
    }
    const priorStackSites = agent.siteStack.slice(0, -1);
    const newSiteStack = emptyStack
      ? [{ instanceId: homeSiteCard.instanceId, definitionId: homeSiteCard.definitionId, status: CardStatus.Untapped as const }]
      : [{ instanceId: currentSiteEntry!.instanceId, definitionId: currentSiteEntry!.definitionId, status: CardStatus.Untapped as const }];
    const returnedSites = emptyStack ? [] : priorStackSites;
    return updatePlayer(state, hazardIndex, p => ({
      ...p,
      agents: p.agents.map(a => a.character.instanceId === agentInstanceId
        ? { ...a, revealed: true, character: { ...a.character, status: CardStatus.Tapped as const }, siteStack: newSiteStack, ...acted }
        : a,
      ),
      siteDeck: [...removeById(p.siteDeck, homeSiteCard.instanceId), ...returnedSites],
    }));
  }
  // No home site — reveal without site, discard at EOT (rule 9.04)
  const priorStackSites = emptyStack ? [] : agent.siteStack.slice(0, -1);
  const newSiteStack = emptyStack
    ? []
    : [{ instanceId: currentSiteEntry!.instanceId, definitionId: currentSiteEntry!.definitionId, status: CardStatus.Untapped as const }];
  return updatePlayer(state, hazardIndex, p => ({
    ...p,
    agents: p.agents.map(a => a.character.instanceId === agentInstanceId
      ? { ...a, revealed: true, character: { ...a.character, status: CardStatus.Tapped as const }, siteStack: newSiteStack, ...acted, discardAtEndOfTurn: true }
      : a,
    ),
    siteDeck: [...p.siteDeck, ...priorStackSites],
  }));
}

/**
 * Declaring an influence attempt taps the agent and reveals it (rule 10.14).
 * A face-down agent's reveal runs the full rule 9.04 bookkeeping via
 * {@link revealAgentForAttack}: a traveled agent keeps only its top stack
 * site (prior sites return to the site deck), an at-home agent binds its home
 * site card from the site deck ("its starting site must be declared",
 * CoE 2.IV.vii.1), and a reveal with no site card available is flagged
 * discardAtEndOfTurn. An influence attempt carries no home-site choice, so
 * bind the site the agent was located at (`agentSiteName`).
 */
function revealAgentForInfluence(
  state: GameState,
  hazardIndex: number,
  agent: AgentInPlay,
  agentSiteName: string | null,
): GameState | { error: string } {
  const hazardPlayer = state.players[hazardIndex];
  const isFaceDown = !agent.revealed;
  const homeSiteInstanceId = isFaceDown && agent.siteStack.length === 0 && agentSiteName !== null
    ? hazardPlayer.siteDeck.find(s => {
        const d = defById(state, s.definitionId);
        return d && isSiteCard(d) && d.name === agentSiteName;
      })?.instanceId
    : undefined;
  return revealAgentForAttack(
    state, hazardIndex, hazardPlayer, agent, agent.character.instanceId,
    isFaceDown, null, homeSiteInstanceId, false,
  );
}

export function handleAgentTapAttack(
  state: GameState,
  action: GameAction,
  mhState: MovementHazardPhaseState,
): ReducerResult {
  if (action.type !== 'agent-tap-attack') return wrongActionType(state, action, 'agent-tap-attack');

  const hazardIndex = getPlayerIndex(state, action.player);
  const hazardPlayer = state.players[hazardIndex];

  const agentIdx = hazardPlayer.agents.findIndex(a => a.id === action.agentId);
  if (agentIdx === -1) return { state, error: 'Agent not found' };

  const agent = hazardPlayer.agents[agentIdx];
  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) return { state, error: 'Agent definition not found' };

  const tapAttackEff = (agentDef.effects ?? []).find(
    (e): e is AgentTapAttackEffect => e.type === 'agent-tap-attack',
  );
  if (!tapAttackEff) return { state, error: 'Agent does not have agent-tap-attack effect' };
  if (agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped' };

  const { prowess, body, isFaceDown, isAtHome, destSiteInst, company } =
    computeAgentAttackProwess(state, mhState, agent, agentDef, tapAttackEff.prowessBonus);
  logDetail(`Agent tap-attack "${agentDef.name}": prowess ${prowess} (faceDown: ${isFaceDown}, atHome: ${isAtHome}, bonus: +${tapAttackEff.prowessBonus})`);

  // Reveal agent if face-down; tap-attack does NOT consume an agent action.
  const revealed = revealAgentForAttack(
    state, hazardIndex, hazardPlayer, agent, agent.character.instanceId,
    isFaceDown, destSiteInst, action.homeSiteInstanceId, false,
  );
  if ('error' in revealed) return { state, error: revealed.error };
  const newState = revealed;

  // Rule 3.II.2.R3/B3: a Ringwraith or Balrog player treats agent hazard
  // attacks against their companies as detainment — mirrors the site-phase
  // declare-agent-attack path.
  const defendingAlignment = state.players[getPlayerIndex(state, state.activePlayer!)].alignment;
  const detainment = defendingAlignment === Alignment.Ringwraith || defendingAlignment === Alignment.Balrog;

  // Sudden Fury (dm-91): a turn-scoped `agent-attack-boost` bound to the
  // company's site adds strikes and makes the attacker choose defenders. The
  // single-target lock only applies to a 1-strike attack.
  const siteBoost = agentAttackSiteBoost(state, agentDef, destSiteInst?.definitionId);
  const strikesTotal = 1 + siteBoost.strikesBonus;
  const attackerAssigns = tapAttackEff.attackerAssigns === true || siteBoost.attackerChoosesDefenders;

  // Build CombatState
  const combat: CombatState = makeCombatState(newState, {
    attackSource: { type: 'agent', instanceId: agent.character.instanceId },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayer.id,
    strikesTotal,
    strikeProwess: prowess,
    creatureBody: body,
    assignmentPhase: attackerAssigns ? 'attacker' : 'defender',
    detainment,
    ...(attackerAssigns && strikesTotal === 1 ? { forceSingleTarget: true } : {}),
  });

  return {
    state: {
      ...newState,
      combat,
      phaseState: { ...mhState, hazardPlayerPassed: false, resourcePlayerPassed: false },
    },
  };
}

/**
 * Handle `agent-tap-grant-creature-keying` (Shadow out of the Dark dm-89): tap
 * a revealed agent bearing an `agent-tap-grant-creature-keying` permanent
 * event to unlock hazard-creature keying matching the effect's
 * `creatureFilter` at the agent's current site for the rest of the turn.
 *
 * Not an agent action (rule 4.1's option list is closed and this ability
 * isn't on it) — taps the agent without consuming `remainingActions` and
 * without charging a hazard slot. Installs a turn-scoped `site-flag`
 * constraint (gated to the acting player) bound to the agent's current
 * site's definition id; `grantsCreatureKeying`
 * (`legal-actions/movement-hazard.ts`) consults it for any subsequent
 * hazard-creature play against a company at that site this turn.
 */
export function handleAgentTapGrantCreatureKeying(
  state: GameState,
  action: GameAction,
): ReducerResult {
  if (action.type !== 'agent-tap-grant-creature-keying') return wrongActionType(state, action, 'agent-tap-grant-creature-keying');

  const r = resolveAgent(state, action.player, action.agentId);
  if ('error' in r) return { state, error: r.error };
  const { hazardIndex, hazardPlayer, agentIdx, agent } = r;

  if (!agent.revealed) return { state, error: 'Agent must be revealed' };
  if (agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped' };

  const sourceCard = findById(hazardPlayer.cardsInPlay, action.sourceInstanceId);
  if (!sourceCard || sourceCard.attachedToAgentId !== agent.id) {
    return { state, error: 'Source card is not attached to this agent' };
  }
  const sourceDef = defById(state, sourceCard.definitionId);
  if (!sourceDef) return { state, error: 'Source card definition not found' };
  const eff = findCardEffect(sourceDef, 'agent-tap-grant-creature-keying');
  if (!eff) return { state, error: `${sourceDef.name} does not have an agent-tap-grant-creature-keying effect` };

  if (agent.siteStack.length === 0) return { state, error: 'Agent has no current site' };
  const siteEntry = agent.siteStack[agent.siteStack.length - 1];
  const siteDef = defById(state, siteEntry.definitionId);
  if (!siteDef || !isSiteCard(siteDef)) return { state, error: 'Agent site definition not found' };
  const effSiteType = getEffectiveSiteType(state, siteEntry.definitionId, siteDef.siteType, siteEntry.instanceId);
  if (eff.excludeSiteTypes.includes(effSiteType)) {
    return { state, error: `${sourceDef.name} cannot be used at ${siteDef.name} (${effSiteType})` };
  }

  logDetail(`${sourceDef.name}: tapping ${agent.id as string} at "${siteDef.name}" — unlocking creature keying (flag "${eff.flag}")`);

  const newState = updateAgent(state, hazardIndex, agentIdx,
    a => ({ ...a, character: { ...a.character, status: CardStatus.Tapped } }));

  const finalState = addConstraint(newState, {
    source: sourceCard.instanceId,
    sourceDefinitionId: sourceCard.definitionId,
    scope: { kind: 'turn' },
    target: { kind: 'player', playerId: hazardPlayer.id },
    kind: { type: 'site-flag', flag: eff.flag as import('../types/pending.js').SiteFlag, siteDefinitionId: siteEntry.definitionId },
  });

  return { state: finalState };
}

/**
 * Handle a tap-agent-at-site hazard short-event (e.g. An Article Missing,
 * Cunning Foes). Resolves the effect directly without going through the chain:
 *  - Removes the card from hand and discards it (short event)
 *  - Reveals the targeted agent if face-down (applying face-down prowess
 *    modifiers before reveal, per rule 9.06)
 *  - Taps the agent and marks it as having acted this turn
 *  - Builds and sets CombatState so the M/H phase attack can proceed
 */
/**
 * Handle a Pilfer Anything Unwatched (as-33) hazard short-event: the hazard
 * player taps one of their own untapped agents and targets one opponent
 * character in play whose home site matches the agent's current site.
 *
 * Resolution (rule text):
 *  - Tap the agent, discard the short event, count it against the hazard limit.
 *  - Enqueue a generic `dice-check`: the hazard player rolls 2d6 (+5 when the
 *    agent's current site is also one of its home sites). If the total is
 *    strictly greater than the target's mind + 5, the character is returned to
 *    its owner's hand (with the option to transfer one item to a company-mate).
 *
 * Bypasses the chain (mirrors `handleTapAgentAtSite`); the roll and its
 * consequences run through the pending `dice-check` / `transfer-returned-item`
 * resolutions.
 */
export function handleAgentTapReturnCharacter(
  state: GameState,
  action: PlayHazardAction,
  mhState: MovementHazardPhaseState,
  hazardPlayer: GameState['players'][number],
  hazardIndex: number,
  handCard: GameState['players'][number]['hand'][number],
  def: CardDefinition,
  effect: AgentTapReturnCharacterEffect,
): ReducerResult {
  const agentInstanceId = action.agentInstanceId!;
  const targetCharacterId = action.targetCharacterId!;

  const agentIdx = hazardPlayer.agents.findIndex(a => a.character.instanceId === agentInstanceId);
  if (agentIdx === -1) return { state, error: `Agent ${agentInstanceId as string} not found` };
  const agent = hazardPlayer.agents[agentIdx];
  if (agent.character.status !== CardStatus.Untapped) return { state, error: 'Agent must be untapped' };
  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) return { state, error: 'Agent definition not found' };

  // The target character belongs to the hazard player's opponent (resource player).
  const resourceIndex = 1 - hazardIndex;
  const resourcePlayer = state.players[resourceIndex];
  const targetChar = resourcePlayer.characters[targetCharacterId];
  if (!targetChar) return { state, error: `Target character ${targetCharacterId as string} not found` };
  const targetDef = defById(state, targetChar.definitionId);
  if (!targetDef || !isCharacterCard(targetDef)) return { state, error: 'Target is not a character' };

  // The agent's current site: top of its site stack, or its first home site
  // when the stack is empty (a face-down agent sitting at home).
  const homesiteNames = parseHomesiteNames(agentDef.homesite ?? '');
  const agentSiteName = agentCurrentSiteName(state, agent, agentDef);
  const atHome = agentSiteName !== null && homesiteNames.includes(agentSiteName);

  const targetMind = targetChar.effectiveStats.mind ?? targetDef.mind ?? 0;
  const threshold = targetMind + effect.mindBonus;

  logDetail(`Pilfer Anything Unwatched: agent "${agentDef.name}" (site ${agentSiteName ?? '?'}, atHome=${atHome}) targeting "${targetDef.name}" (mind ${targetMind}); roll +${atHome ? effect.atHomeSiteBonus : 0} must be > ${threshold}`);

  // Tap the agent, discard the short event, count it against the hazard limit.
  let newState = updateAgent(commitHazardEventPlay(state, mhState, hazardIndex, handCard, def), hazardIndex, agentIdx,
    a => ({ ...a, character: { ...a.character, status: CardStatus.Tapped } }));

  // The hazard player rolls; on a pass the target returns to its owner's hand.
  newState = enqueueResolution(newState, {
    source: handCard.instanceId,
    actor: hazardPlayer.id,
    scope: { kind: 'phase-step', phase: Phase.MovementHazard, step: 'play-hazards' },
    kind: {
      type: 'dice-check',
      label: `${def.name}: ${targetDef.name}`,
      roller: hazardPlayer.id,
      modifiers: atHome ? [{ kind: 'constant', value: effect.atHomeSiteBonus }] : [],
      threshold,
      comparison: 'gt',
      onPass: { type: 'return-character-to-hand', allowItemTransfer: true },
      continuation: { kind: 'dequeue-only' },
      requireTargetPresent: true,
      targetCharacterId,
    },
  });

  return { state: newState };
}

/**
 * Shared opening of the hazard short-events that grant one of the hazard
 * player's own agents an influence attempt: locate the untapped agent named
 * by the play, check it against the card's `agentFilter`, and read the
 * target off the play (character, ally or faction) — which must be one of
 * the card's `targetKinds`.
 */
function grantedInfluenceAttempt(
  state: GameState,
  action: PlayHazardAction,
  hazardPlayer: GameState['players'][number],
  def: CardDefinition,
  targetKinds: readonly AgentInfluenceTarget['kind'][],
  agentFilter: AgentTapFactionInfluenceEffect['agentFilter'],
): { agent: AgentInPlay; agentDef: CharacterCard; target: AgentInfluenceTarget } | { error: string } {
  const agentInstanceId = action.agentInstanceId!;
  const agent = hazardPlayer.agents.find(a => a.character.instanceId === agentInstanceId);
  if (!agent) return { error: `Agent ${agentInstanceId as string} not found` };
  if (agent.character.status !== CardStatus.Untapped) return { error: 'Agent must be untapped' };
  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) return { error: 'Agent definition not found' };
  if (!agentMatchesFilter(agentDef, agentFilter)) {
    return { error: `${agentDef.name} does not match ${def.name}'s agent restriction` };
  }
  const target: AgentInfluenceTarget | undefined =
    action.targetCharacterId ? { kind: 'character', instanceId: action.targetCharacterId }
      : action.targetAllyId ? { kind: 'ally', instanceId: action.targetAllyId }
        : action.targetFactionInstanceId ? { kind: 'faction', instanceId: action.targetFactionInstanceId }
          : undefined;
  if (!target || !targetKinds.includes(target.kind)) return { error: `No valid ${def.name} influence target specified` };
  return { agent, agentDef, target };
}

/**
 * Handle the hazard short-events that tap one of the hazard player's own
 * untapped agents to make a rule-10.14 influence attempt (see
 * {@link declareAgentInfluenceAttempt}): the short event is discarded and
 * counts against the hazard limit, and the card's own modifiers ride along
 * as the attempt's `boostModifier`. Bypasses the chain; the outcome runs
 * through the standard `opponent-influence-defend` pending resolution.
 *
 *  - `agent-tap-faction-influence` — Twisted Tales (dm-96): a diplomat agent
 *    vs a faction playable at its site, +6; automatically successful when the
 *    faction is playable at the agent's home site.
 *  - `agent-tap-multi-influence` — Good Sense Revolts (dm-61, mode A) and
 *    Will not Come Down (dm-101): any agent vs an ally, faction or character;
 *    `attemptBonus`, or `attemptBonusAtHomeSite` when the target is at the
 *    agent's home; optionally ignoring the general-influence modification
 *    and returning the target to hand instead of discarding it.
 *  - `agent-tap-opponent-influence` — Your Welcome Is Doubtful (dm-104): vs
 *    a character or ally, +6 (+10 for a diplomat agent), +7 more when the
 *    target is at the agent's home.
 */
export function handleAgentGrantedInfluence(
  state: GameState,
  action: PlayHazardAction,
  mhState: MovementHazardPhaseState,
  hazardPlayer: GameState['players'][number],
  hazardIndex: number,
  handCard: GameState['players'][number]['hand'][number],
  def: CardDefinition,
  effect: AgentTapFactionInfluenceEffect | AgentTapMultiInfluenceEffect | AgentTapOpponentInfluenceEffect,
): ReducerResult {
  const granted = grantedInfluenceAttempt(state, action, hazardPlayer, def,
    effect.type === 'agent-tap-faction-influence' ? ['faction'] : effect.targetKinds,
    effect.type === 'agent-tap-multi-influence' ? undefined : effect.agentFilter);
  if ('error' in granted) return { state, error: granted.error };
  const { agent, agentDef, target } = granted;

  const isDiplomat = (agentDef.skills ?? []).includes(Skill.Diplomat);
  const cardBonus = (atHome: boolean): number => {
    switch (effect.type) {
      case 'agent-tap-faction-influence':
        return effect.attemptBonus;
      case 'agent-tap-multi-influence':
        return atHome && effect.attemptBonusAtHomeSite !== undefined ? effect.attemptBonusAtHomeSite : effect.attemptBonus;
      case 'agent-tap-opponent-influence':
        return (isDiplomat && effect.diplomatAttemptBonus !== undefined ? effect.diplomatAttemptBonus : effect.attemptBonus)
          + (atHome ? effect.homeSiteBonus ?? 0 : 0);
    }
  };

  return declareAgentInfluenceAttempt(state, hazardIndex, agent, agentDef, target, {
    label: def.name,
    source: handCard.instanceId,
    commit: s => commitHazardEventPlay(s, mhState, hazardIndex, handCard, def),
    cardBonus,
    autoSuccessAtHomeSite: effect.type === 'agent-tap-faction-influence' && effect.autoSuccessAtHomeSite === true,
    ignoreGeneralInfluenceModification: effect.type === 'agent-tap-multi-influence' && effect.ignoreGeneralInfluenceModification === true,
    returnToHandInsteadOfDiscard: effect.type === 'agent-tap-multi-influence' && effect.returnToHandInsteadOfDiscard === true,
  });
}

/**
 * Handle a Good Sense Revolts (dm-61, mode B) hazard short-event:
 * "Alternatively, modify an influence attempt by an agent by +4." Banks a
 * one-shot `check-modifier` {@link ActiveConstraint} on one of the hazard
 * player's own agents (any tap status — this mode does not itself tap or
 * reveal the target), consumed the next time that agent makes a qualifying
 * rule-10.14 attempt via {@link foldAgentInfluenceBoost} (native ability, or
 * this same card's own mode A). Mirrors Mine or No One's (ba-68), which banks
 * the identical constraint kind via the ordinary `add-constraint` play-option
 * apply — this card instead builds it directly because its target (the
 * hazard player's own agent) sits outside the play-target/play-option chain's
 * reach (CoE 2.IV.vii.3: hazard-event `play-target: "character"` targets the
 * *opponent's* characters, not the caster's own).
 */
export function handleAgentInfluenceBoost(
  state: GameState,
  action: PlayHazardAction,
  mhState: MovementHazardPhaseState,
  hazardPlayer: GameState['players'][number],
  hazardIndex: number,
  handCard: GameState['players'][number]['hand'][number],
  def: CardDefinition,
  effect: AgentInfluenceBoostEffect,
): ReducerResult {
  const agentInstanceId = action.agentInstanceId!;
  const agent = hazardPlayer.agents.find(a => a.character.instanceId === agentInstanceId);
  if (!agent) return { state, error: `Agent ${agentInstanceId as string} not found` };

  logDetail(`${def.name}: banking +${effect.attemptBonus} influence boost on agent ${agentInstanceId as string}`);

  const newState = addConstraint(commitHazardEventPlay(state, mhState, hazardIndex, handCard, def), {
    source: handCard.instanceId,
    sourceDefinitionId: def.id,
    scope: { kind: 'until-cleared' },
    target: { kind: 'character', characterId: agentInstanceId },
    kind: {
      type: 'check-modifier',
      check: 'influence',
      value: effect.attemptBonus,
      when: { reason: 'opponent-influence-check' },
    },
  });

  return { state: newState };
}

export function handleTapAgentAtSite(
  state: GameState,
  action: PlayHazardAction,
  mhState: MovementHazardPhaseState,
  hazardPlayer: GameState['players'][number],
  hazardIndex: number,
  handCard: GameState['players'][number]['hand'][number],
  def: CardDefinition,
  tapAgentEff: TapAgentEffect,
): ReducerResult {
  const agentInstanceId = action.agentInstanceId!;

  // Locate the agent
  const agent = hazardPlayer.agents.find(a => a.character.instanceId === agentInstanceId);
  if (!agent) return { state, error: `Agent ${agentInstanceId as string} not found` };

  const agentDef = defById(state, agent.character.definitionId);
  if (!agentDef || !isCharacterCard(agentDef)) {
    return { state, error: `Agent definition not found for ${agentInstanceId as string}` };
  }

  const { prowess, body, isFaceDown, isAtHome, destSiteInst, company } =
    computeAgentAttackProwess(state, mhState, agent, agentDef, tapAgentEff.prowessBonus);
  logDetail(`Tap-agent-at-site "${def.name}": agent "${agentDef.name}" prowess ${prowess} (faceDown: ${isFaceDown}, atHome: ${isAtHome}, bonus: +${tapAgentEff.prowessBonus})`);

  // Reveal agent if face-down; playing the card consumes the agent's action.
  const revealed = revealAgentForAttack(
    state, hazardIndex, hazardPlayer, agent, agentInstanceId,
    isFaceDown, destSiteInst, action.homeSiteInstanceId, true,
  );
  if ('error' in revealed) return { state, error: revealed.error };
  let stateAfterReveal = revealed;

  // take-prisoner-at-agent-home (To Get You Away dm-92): validate the
  // attacker's chosen prison site — the agent's own (post-reveal) site card
  // when that is one of its home sites, else a home-site card in the hazard
  // player's location deck.
  const takesPrisoner = tapAgentEff.strikeEffect === 'take-prisoner-at-agent-home';
  let agentPrisoner: CombatState['agentPrisoner'];
  if (takesPrisoner) {
    const prisonSiteId = action.prisonSiteInstanceId;
    if (!prisonSiteId) return { state, error: `${def.name}: a prison site (one of the agent's home sites) must be chosen` };
    const homesiteNames = parseHomesiteNames(agentDef.homesite ?? '');
    const revealedAgent = stateAfterReveal.players[hazardIndex].agents.find(a => a.character.instanceId === agentInstanceId);
    const agentSite = revealedAgent?.siteStack[revealedAgent.siteStack.length - 1];
    const prisonSite = agentSite?.instanceId === prisonSiteId
      ? agentSite
      : findById(stateAfterReveal.players[hazardIndex].siteDeck, prisonSiteId);
    const prisonSiteDef = prisonSite ? defById(state, prisonSite.definitionId) : undefined;
    if (!prisonSiteDef || !isSiteCard(prisonSiteDef) || !homesiteNames.includes(prisonSiteDef.name)) {
      return { state, error: `${def.name}: prison site ${prisonSiteId as string} is not an available home site of ${agentDef.name}` };
    }
    const rescue = tapAgentEff.rescueAttack ?? { strikes: 1, prowess: agentDef.prowess };
    agentPrisoner = {
      hostInstanceId: handCard.instanceId,
      agentInstanceId,
      prisonSiteInstanceId: prisonSiteId,
      rescueAttacks: [{ race: agentDef.race, strikes: rescue.strikes, prowess: rescue.prowess }],
    };
    logDetail(`Tap-agent-at-site "${def.name}": a successful strike takes the character prisoner at "${prisonSiteDef.name}" (rescue-attack: ${agentDef.race} ${rescue.strikes}×${rescue.prowess})`);
  }

  // --- Remove card from hand. A short-event is discarded; a prisoner-taking
  // permanent-event stays in play for the attack, becoming the prisoner's
  // hazard host on capture (discarded if the attack ends without one — see
  // `sweepUnusedAgentPrisonerHost`).
  const newHand = removeById(stateAfterReveal.players[hazardIndex].hand, handCard.instanceId);
  stateAfterReveal = updatePlayer(stateAfterReveal, hazardIndex, p => takesPrisoner
    ? { ...p, hand: newHand, cardsInPlay: [...p.cardsInPlay, { instanceId: handCard.instanceId, definitionId: handCard.definitionId, status: CardStatus.Untapped }] }
    : { ...p, hand: newHand, discardPile: [...p.discardPile, handCard] });

  // Rule 3.II.2.R3/B3: a Ringwraith or Balrog player treats agent hazard
  // attacks against their companies as detainment — mirrors the site-phase
  // declare-agent-attack path.
  const defendingAlignment = state.players[getPlayerIndex(state, state.activePlayer!)].alignment;
  const detainment = defendingAlignment === Alignment.Ringwraith || defendingAlignment === Alignment.Balrog;

  // Sudden Fury (dm-91): a turn-scoped `agent-attack-boost` bound to the
  // company's new site adds strikes and makes the attacker choose defenders.
  // The single-target lock only applies to a 1-strike attack.
  const siteBoost = agentAttackSiteBoost(state, agentDef, destSiteInst?.definitionId);
  const strikesTotal = 1 + siteBoost.strikesBonus;
  const attackerAssigns = tapAgentEff.attackerAssigns === true || siteBoost.attackerChoosesDefenders;

  // --- Build CombatState ---
  const combat: CombatState = makeCombatState(stateAfterReveal, {
    attackSource: { type: 'agent', instanceId: agentInstanceId },
    companyId: company.id,
    defendingPlayerId: state.activePlayer!,
    attackingPlayerId: hazardPlayer.id,
    strikesTotal,
    strikeProwess: prowess,
    creatureBody: body,
    assignmentPhase: attackerAssigns ? 'attacker' : 'defender',
    detainment,
    ...(attackerAssigns && strikesTotal === 1 ? { forceSingleTarget: true } : {}),
    ...(tapAgentEff.strikeEffect === 'discard-item' ? { strikeEffect: tapAgentEff.strikeEffect } : {}),
    ...(agentPrisoner ? { agentPrisoner } : {}),
  });

  return {
    state: {
      ...stateAfterReveal,
      combat,
      // The card counts against the hazard limit; the attack does not.
      phaseState: chargeHazardSlot(mhState, hasPlayFlag(def, 'no-hazard-limit')),
    },
  };
}

