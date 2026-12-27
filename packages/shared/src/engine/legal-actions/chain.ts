/**
 * @module legal-actions/chain
 *
 * Computes legal actions when a chain of effects is active.
 *
 * When `state.chain` is non-null, {@link computeLegalActions} delegates here
 * instead of to the phase-specific handler. This module determines what the
 * priority player can declare in response (playable cards, pass) while
 * respecting the chain's restriction mode.
 *
 * During the `'resolving'` mode, no player actions are needed — the reducer
 * auto-advances resolution. This function only returns actions during the
 * `'declaring'` mode for the player who currently has priority.
 */

import type { GameState, PlayerId, EvaluatedAction, PassChainPriorityAction, CardInstanceId, CardDefinitionId, HazardEventCard } from '../../index.js';
import { hasPlayFlag } from '../../effects/play-flags.js';
import { getPlayerIndex } from '../../state-utils.js';
import { CardStatus } from '../../types/common.js';
import { Phase } from '../../types/state-phases.js';
import type { OnEventEffect, ForceReturnToOriginEffect, GrantActionEffect, ReturnChainEntryCardToHandAction } from '../../types/effects.js';
import { isSiteCard, isCharacterCard } from '../../types/cards.js';
import { matchesCondition } from '../../effects/condition-matcher.js';
import { cardStatusToName } from '../../types/common.js';
import { logDetail } from './log.js';
import { activeCompanyAt, playerById, getCardEffects, defById, companyById, pendingChainCards, countUnresolvedChainHazards, mostRecentUnresolvedHazardTargetsCompany, onGuardEventDuplicationBlocked, hasCardEffect, findCardEffect } from '../reducer-utils.js';
import { companyContainsBalrogAvatar } from '../../state-utils.js';
import { emitGrantedActionConstraintActions } from './granted-action-constraints.js';
import { heroResourceShortEventActions } from './long-event.js';
import { playPermanentEventActions } from './organization-events.js';
import { findEnvironmentTargets } from '../environment-targets.js';
import { cardTargetsSetAside } from '../set-aside.js';
import { grantedAction } from './granted-action-emit.js';
import { factionInfluenceRollPreview } from './pending.js';
import { viableAction } from './evaluated.js';
import { hazardLimitStatus } from '../hazard-limit.js';
import { hazardShortEventChainResponses } from './movement-hazard.js';

/**
 * Returns the legal actions available to the given player while a chain
 * of effects is active. Only the priority player may act during the
 * declaring phase; during resolution the reducer auto-advances.
 */
export function chainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain!;

  // During resolution, the reducer auto-advances — no player input needed
  if (chain.mode === 'resolving') {
    logDetail(`Chain is resolving — no actions for player ${playerId as string}`);
    return [];
  }

  const actions: EvaluatedAction[] = [];

  // Preview the eventual faction-influence-roll while its chain entry is
  // still unresolved, so both players see the current need/breakdown before
  // priority to play an enhancer passes (see `factionInfluenceRollPreview`).
  const influencePreview = factionInfluenceRollPreview(state);
  if (influencePreview) actions.push(influencePreview);

  // Only the priority player may act
  if (playerId !== chain.priority) {
    logDetail(`Player ${playerId as string} does not have chain priority — no actions`);
    return actions;
  }

  // Short-event response actions (e.g. Twilight canceling an environment)
  if (chain.restriction === 'normal') {
    actions.push(...playShortEventChainActions(state, playerId));
    actions.push(...playSkillCancelChainActions(state, playerId));
    actions.push(...playReturnChainEntryCardActions(state, playerId));
    actions.push(...resourceEventChainActions(state, playerId));
    actions.push(...hazardShortEventChainResponses(state, playerId));
  }

  // On-guard reveal: hazard player may reveal on-guard events during
  // an influence-attempt chain (rule 2.V.6)
  if (chain.restriction === 'normal') {
    actions.push(...onGuardRevealChainActions(state, playerId));
  }

  // Goldberry and similar allies: tap to cancel a force-return-to-origin chain entry
  if (chain.restriction === 'normal' && state.phaseState.phase === Phase.MovementHazard) {
    actions.push(...cancelReturnToOriginChainActions(state, playerId));
  }

  // The Great Eye (as-85): discard an in-play cancel-hazard-event-play card to
  // negate an opponent's unresolved hazard-event entry before it resolves.
  if (chain.restriction === 'normal') {
    actions.push(...cancelHazardEventChainActions(state, playerId));
  }

  // Black Vapour (ba-14): the attacking (hazard) player may counter an
  // opponent's chain entry that would cancel a Spider (or matching-race) attack.
  if (chain.restriction === 'normal' && state.combat != null) {
    actions.push(...counterCancelRollChainActions(state, playerId));
  }

  // Great Fissure (ba-61): the Balrog attacker may counter-cancel an opponent's
  // chain entry that would cancel their company-vs-company attack.
  if (chain.restriction === 'normal') {
    actions.push(...counterCancelAttackChainActions(state, playerId));
  }

  // Granted-action constraints (Great Ship, and any future card whose
  // effect is "company may tap to cancel a hazard during M/H chain").
  if (chain.restriction === 'normal' && state.phaseState.phase === Phase.MovementHazard) {
    const mhState = state.phaseState;
    const playerIndex = getPlayerIndex(state, playerId);
    const company = state.players[playerIndex].companies[mhState.activeCompanyIndex];
    if (company) {
      const hazardCount = countUnresolvedChainHazards(state);
      // Great Ship (tw-248) only cancels "a hazard that targets the company or
      // an entity associated with the company" — untargeted long-events like
      // Wake of War (tw-108) must not qualify.
      const targetsCompany = mostRecentUnresolvedHazardTargetsCompany(state);
      actions.push(...emitGrantedActionConstraintActions(state, playerId, company, 'movement-hazard', 'chain-declaring', {
        path: mhState.resolvedSitePath,
        chain: { hazardCount, targetsCompany },
      }));
      // Tom Bombadil (tw-350) / Leaflock (tw-265): an in-play ally taps itself
      // to cancel a hazard when its company is moving to one of the ally's
      // home regions.
      const destDef = company.destinationSite ? defById(state, company.destinationSite.definitionId) : undefined;
      const destinationRegion = destDef && isSiteCard(destDef) ? destDef.region : undefined;
      actions.push(...emitAllyCancelChainActions(state, playerId, company, hazardCount, destinationRegion, targetsCompany));
      // Enchanted Stream (as-27): a hazard being played that carries its own
      // "a <skill> in the company may tap to cancel this card before it
      // resolves" grant-action. Offered to the active (resource) player.
      actions.push(...emitHazardSelfCancelBySkillActions(state, playerId, company));
    }
  }

  // The priority player can always pass
  const passPriority: PassChainPriorityAction = {
    type: 'pass-chain-priority',
    player: playerId,
  };
  actions.push(viableAction(passPriority));

  logDetail(`Chain declaring: player ${playerId as string} has ${actions.length} action(s) (pass${actions.length > 1 ? ' + responses' : ' only'})`);

  return actions;
}

/**
 * Emit `activate-granted-action` cancel-chain-entry activations for in-play
 * allies carrying a static `grant-action` with `action: "cancel-chain-entry"`
 * (Tom Bombadil tw-350, Leaflock tw-265).
 *
 * Unlike Great Ship (a turn-scoped granted-action *constraint* that taps a
 * character in the company — {@link emitGrantedActionConstraintActions}), these
 * allies tap *themselves* to cancel a hazard being played against the active
 * moving company. Eligibility:
 *  - the ally is an untapped ally in the active company,
 *  - there is at least one unresolved hazard on the chain (`hazardCount > 0`),
 *  - the ally's grant-action `when` matches a context exposing the active
 *    company's destination region, the chain hazard count, and whether the
 *    most-recent unresolved hazard actually targets the company or an
 *    entity associated with it ({@link mostRecentUnresolvedHazardTargetsCompany}) —
 *    both cards' text requires this, ruling out untargeted hazard long-events
 *    like Wake of War (tw-108).
 *
 * The reducer path is the shared `handleGrantActionApply`: the cost
 * `{ tap: "self" }` taps the ally in place (source ≠ bearer character) and the
 * `cancel-chain-entry` apply negates the most-recent unresolved hazard entry.
 * These grant-actions are deliberately excluded from the generic per-phase
 * scanner (`extractGrantActions`), so this chain-declaring emitter is their
 * only source — a chain cancellation is meaningless outside an active chain.
 */
function emitAllyCancelChainActions(
  state: GameState,
  playerId: PlayerId,
  company: import('../../index.js').Company,
  hazardCount: number,
  destinationRegion: string | undefined,
  targetsCompany: boolean,
): EvaluatedAction[] {
  const actions: EvaluatedAction[] = [];
  if (hazardCount === 0) return actions;

  const player = playerById(state, playerId);
  if (!player) return actions;

  const ctx = { destinationRegion, chain: { hazardCount, targetsCompany } };

  for (const charInstId of company.characters) {
    const char = player.characters[charInstId];
    if (!char) continue;
    for (const ally of char.allies) {
      if (ally.status !== CardStatus.Untapped) continue;
      const allyDef = defById(state, ally.definitionId);
      const cancelEffects = getCardEffects(allyDef).filter(
        (e): e is GrantActionEffect =>
          e.type === 'grant-action' && e.action === 'cancel-chain-entry'
          && e.apply?.type === 'cancel-chain-entry',
      );
      for (const effect of cancelEffects) {
        if (effect.when && !matchesCondition(effect.when, ctx)) {
          logDetail(`Ally cancel-chain (${allyDef?.name ?? '?'}): when not met (destination region: ${destinationRegion ?? 'none'})`);
          continue;
        }
        logDetail(`Ally cancel-chain available: ${allyDef?.name ?? '?'} may tap to cancel a hazard (destination region ${destinationRegion ?? 'none'})`);
        actions.push(grantedAction(playerId, charInstId, ally, 'cancel-chain-entry', 0));
      }
    }
  }
  return actions;
}

/**
 * Emit `activate-granted-action` cancel-chain-entry activations for an
 * unresolved hazard chain entry whose **own** source card carries a static
 * `grant-action` with `action: "cancel-chain-entry"` gated on the *acting
 * character's* skills — Enchanted Stream (as-27): "A ranger in the company can
 * tap to cancel this card before it resolves."
 *
 * Unlike Tom Bombadil (an in-play ally that cancels *other* hazards —
 * {@link emitAllyCancelChainActions}), here the grant lives on the hazard being
 * played, and the canceller is an untapped **character** in the target (active)
 * company whose printed skills satisfy the grant's `when` (`actor.skills`).
 * Only the active/resource player — whose company is the target — is offered
 * the cancel. The shared `handleGrantActionApply` → `cancel-chain-entry` path
 * negates the most-recent unresolved hazard entry (this card) and returns it to
 * its owner's discard, and the `{ tap: "character" }` cost taps the ranger.
 */
function emitHazardSelfCancelBySkillActions(
  state: GameState,
  playerId: PlayerId,
  company: import('../../index.js').Company,
): EvaluatedAction[] {
  const chain = state.chain;
  if (!chain) return [];
  // Only the active (resource) player, whose company is under attack, may use a
  // character in that company to cancel the hazard before it resolves.
  if (state.activePlayer !== playerId) return [];
  const player = playerById(state, playerId);
  if (!player) return [];

  const actions: EvaluatedAction[] = [];
  for (const { card, def } of pendingChainCards(state)) {
    const grant = getCardEffects(def).find(
      (e): e is GrantActionEffect =>
        e.type === 'grant-action'
        && e.action === 'cancel-chain-entry'
        && e.apply?.type === 'cancel-chain-entry',
    );
    if (!grant) continue;

    for (const charInstId of company.characters) {
      const char = player.characters[charInstId];
      if (!char || char.status !== CardStatus.Untapped) continue;
      const charDef = defById(state, char.definitionId);
      const actorCtx = {
        actor: {
          status: cardStatusToName(char.status),
          name: charDef && isCharacterCard(charDef) ? charDef.name : '',
          race: charDef && isCharacterCard(charDef) ? charDef.race : '',
          skills: charDef && isCharacterCard(charDef) ? charDef.skills : [],
        },
      };
      if (grant.when && !matchesCondition(grant.when, actorCtx)) continue;
      logDetail(`Hazard self-cancel: ${charDef && isCharacterCard(charDef) ? charDef.name : '?'} may tap to cancel "${def?.name ?? (card.definitionId as string)}" before it resolves`);
      actions.push(grantedAction(playerId, charInstId, card, 'cancel-chain-entry', 0));
    }
  }
  return actions;
}

/**
 * During chain declaring, the priority player may play short-event cards
 * with `playable-as-resource` (e.g. Twilight) to cancel an environment.
 * Targets include environments in cardsInPlay and unresolved
 * chain entries with the environment keyword.
 */
function playShortEventChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const player = playerById(state, playerId)!;
  const actions: EvaluatedAction[] = [];

  for (const handCard of player.hand) {
    const cardInstanceId = handCard.instanceId;
    const def = state.cardPool[handCard.definitionId] as HazardEventCard | undefined;
    if (!def || def.cardType !== 'hazard-event' || def.eventType !== 'short') continue;
    if (!hasPlayFlag(def, 'playable-as-resource')) continue;

    const envTargets = findEnvironmentTargets(state, { mayTargetSetAside: cardTargetsSetAside(def) });

    for (const target of envTargets) {
      const targetDef = state.cardPool[target.definitionId as CardDefinitionId];
      logDetail(`Chain response: ${def.name} can cancel ${targetDef?.name ?? target.definitionId}`);
      actions.push(viableAction({
        type: 'play-short-event',
        player: playerId,
        cardInstanceId,
        targetInstanceId: target.instanceId,
      }));
    }
  }

  return actions;
}

/**
 * During chain declaring, the priority player may play a hazard short
 * event whose `on-event: self-enters-play` apply is
 * `cancel-chain-entry` with `select: 'target'` and a `requiredSkill`
 * and/or `filter` restriction. Emits one `play-short-event` action per
 * eligible target — an unresolved chain entry whose source card carries
 * at least one effect with a matching `requiredSkill` (Searching Eye
 * canceling scout-skill cards like Concealment, A Nice Place to Hide,
 * Stealth before they resolve), and/or whose entry context matches the
 * apply's `filter` condition. The filter context exposes the target
 * card's identity (`target.cardType`, `target.eventType`, `target.name`)
 * and the declaring player's alignment (`declaredBy.alignment`) — Ire of
 * the East (wh-24) uses it to cancel "one minion short-event played by a
 * Fallen-wizard earlier in the same chain of effects".
 *
 * CoE rule 2.1.2: hazards are only playable during the opponent's
 * movement/hazard phase. Cards lacking the `playable-any-time` play-flag
 * (Many Sorrows Befall td-46, Searching Eye, Wrath of the West) are only
 * offered to the hazard player during the M/H phase; Blind to the West and
 * Ire of the East ("This card can be played at any time") carry the flag.
 */
function playSkillCancelChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  if (!state.chain) return [];
  const player = playerById(state, playerId)!;
  const pending = pendingChainCards(state);
  const actions: EvaluatedAction[] = [];
  const inOpponentMH = state.phaseState.phase === Phase.MovementHazard && state.activePlayer !== playerId;

  for (const handCard of player.hand) {
    const def = defById(state, handCard.definitionId);
    if (!def || def.cardType !== 'hazard-event') continue;
    const hazDef = def;
    if (hazDef.eventType !== 'short') continue;
    const effects = getCardEffects(hazDef);

    const cancelEffect = effects.find(
      (e): e is OnEventEffect & { apply: import('../../types/effects.js').CancelChainEntryAction } =>
        e.type === 'on-event'
        && e.event === 'self-enters-play'
        && e.apply?.type === 'cancel-chain-entry'
        && e.apply?.select === 'target'
        && (typeof e.apply?.requiredSkill === 'string' || e.apply?.filter != null),
    );
    if (!cancelEffect) continue;
    if (!inOpponentMH && !hasPlayFlag(hazDef, 'playable-any-time')) {
      logDetail(`Chain response: ${hazDef.name} is a hazard — only playable during the opponent's movement/hazard phase (CoE 2.1.2)`);
      continue;
    }
    const requiredSkill = cancelEffect.apply.requiredSkill;
    const filter = cancelEffect.apply.filter;

    for (const { entry, card, def: targetDef } of pending) {
      if (card.instanceId === handCard.instanceId) continue;
      if (requiredSkill != null) {
        const hasSkill = getCardEffects(targetDef).some(
          e => (e as { requiredSkill?: string }).requiredSkill === requiredSkill,
        );
        if (!hasSkill) continue;
      }
      if (filter != null) {
        const declaredByPlayer = playerById(state, entry.declaredBy);
        const entryCtx = {
          target: {
            cardType: targetDef?.cardType,
            eventType: (targetDef as { eventType?: string } | undefined)?.eventType,
            name: targetDef?.name,
          },
          declaredBy: { alignment: declaredByPlayer?.alignment },
        };
        if (!matchesCondition(filter, entryCtx)) {
          logDetail(`Chain response: ${hazDef.name} — entry "${targetDef?.name ?? (card.definitionId as string)}" does not match filter (cardType ${targetDef?.cardType ?? '?'}, declaredBy ${declaredByPlayer?.alignment ?? '?'})`);
          continue;
        }
      }

      logDetail(`Chain response: ${hazDef.name} can cancel ${targetDef?.name ?? card.definitionId}${requiredSkill != null ? ` (requires ${requiredSkill})` : ''}`);
      actions.push(viableAction({
        type: 'play-short-event',
        player: playerId,
        cardInstanceId: handCard.instanceId,
        targetInstanceId: card.instanceId,
      }));
    }
  }

  return actions;
}

/**
 * During chain declaring, the priority player may play a hazard short event
 * whose `on-event: self-enters-play` apply is `return-chain-entry-card-to-hand`
 * (Morgul-horse tw-63) — moving the targeted entry's card back to its own
 * hand instead of leaving it in the discard pile, without disturbing the
 * entry's own effect resolution.
 *
 * Per CRF ruling, Morgul-horse "must be declared after tapping the Nazgûl is
 * declared and before it resolves" by its own controller — so only entries
 * `entry.declaredBy === playerId` are offered (you may only rescue your own
 * tapped Nazgûl), and only when the entry's card is still actually sitting
 * in that player's discard pile (excluding a live creature attack or a
 * permanent-event still entering play, neither of which has been discarded
 * yet — see `handleTapAltPermanentEvent`, which discards the Nazgûl at the
 * moment its tap conversion is declared).
 */
function playReturnChainEntryCardActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  if (!state.chain) return [];
  const player = playerById(state, playerId);
  if (!player) return [];
  const pending = pendingChainCards(state);
  const actions: EvaluatedAction[] = [];

  for (const handCard of player.hand) {
    const def = defById(state, handCard.definitionId);
    if (!def || def.cardType !== 'hazard-event') continue;
    const hazDef = def;
    if (hazDef.eventType !== 'short') continue;
    const effects = getCardEffects(hazDef);

    const returnEffect = effects.find(
      (e): e is OnEventEffect & { apply: ReturnChainEntryCardToHandAction } =>
        e.type === 'on-event'
        && e.event === 'self-enters-play'
        && e.apply?.type === 'return-chain-entry-card-to-hand'
        && e.apply?.select === 'target',
    );
    if (!returnEffect) continue;
    const filter = returnEffect.apply.filter;

    for (const { entry, card, def: targetDef } of pending) {
      if (card.instanceId === handCard.instanceId) continue;
      if (entry.declaredBy !== playerId) continue;
      if (!player.discardPile.some(c => c.instanceId === card.instanceId)) continue;
      if (filter != null) {
        const entryCtx = {
          target: {
            cardType: targetDef?.cardType,
            eventType: (targetDef as { eventType?: string } | undefined)?.eventType,
            name: targetDef?.name,
            keywords: (targetDef as { keywords?: readonly string[] } | undefined)?.keywords,
          },
        };
        if (!matchesCondition(filter, entryCtx)) {
          logDetail(`Chain response: ${hazDef.name} — entry "${targetDef?.name ?? (card.definitionId as string)}" does not match filter`);
          continue;
        }
      }

      logDetail(`Chain response: ${hazDef.name} can return ${targetDef?.name ?? card.definitionId} to hand`);
      actions.push(viableAction({
        type: 'play-short-event',
        player: playerId,
        cardInstanceId: handCard.instanceId,
        targetInstanceId: card.instanceId,
      }));
    }
  }

  return actions;
}

/**
 * During M/H chain declaring, allies with `cancel-chain-return-to-origin`
 * (e.g. Goldberry) may tap to negate an unresolved chain entry that is
 * tagged with `force-return-to-origin`.
 *
 * Only the resource (active) player benefits. Only untapped allies qualify.
 * One action is emitted per (ally, target entry) pair.
 */
function cancelReturnToOriginChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const mhState = state.phaseState as import('../../index.js').MovementHazardPhaseState;

  // Only the resource (active) player may use this ability
  if (state.activePlayer !== playerId) return [];

  const { playerIndex, company } = activeCompanyAt(state, mhState.activeCompanyIndex);
  if (!company) return [];

  // Collect unresolved chain entries carrying force-return-to-origin
  const returnEntries: { instanceId: CardInstanceId; defName: string }[] = [];
  for (const { card, def } of pendingChainCards(state)) {
    const hasTag = getCardEffects(def).some(
      (eff): eff is ForceReturnToOriginEffect => eff.type === 'force-return-to-origin',
    );
    if (hasTag) {
      returnEntries.push({
        instanceId: card.instanceId,
        defName: def?.name ?? (card.definitionId as string),
      });
    }
  }
  if (returnEntries.length === 0) return [];

  const actions: EvaluatedAction[] = [];
  const player = state.players[playerIndex];

  for (const charId of company.characters) {
    const charData = player.characters[charId];
    if (!charData) continue;
    for (const ally of charData.allies ?? []) {
      const allyDef = defById(state, ally.definitionId);
      const hasCancelEffect = hasCardEffect(allyDef, 'cancel-chain-return-to-origin');
      if (!hasCancelEffect) continue;
      const allyName = allyDef?.name ?? (ally.definitionId as string);
      if (ally.status !== CardStatus.Untapped) {
        logDetail(`cancel-chain-return-to-origin: ${allyName} is tapped, cannot act`);
        continue;
      }
      for (const entry of returnEntries) {
        logDetail(`cancel-chain-return-to-origin: ${allyName} can cancel "${entry.defName}"`);
        actions.push(viableAction({
          type: 'cancel-return-to-origin',
          player: playerId,
          allyInstanceId: ally.instanceId,
          targetInstanceId: entry.instanceId,
        }));
      }
    }
  }

  return actions;
}

/**
 * The Great Eye (as-85): during chain declaring, the priority player may
 * discard one of their in-play cards carrying `cancel-hazard-event-play` to
 * negate an unresolved hazard *event* entry (short, long, or permanent event —
 * never a creature) declared by the opponent, before it resolves. An event
 * revealed from on-guard (`payload.fromOnGuard`) is not a legal target —
 * "this cannot be used against an on-guard card".
 *
 * Emits one `cancel-hazard-event` action per (in-play source, target entry)
 * pair. The reducer path is {@link handleCancelHazardEvent} in
 * `chain-reducer.ts`: the source card moves to its owner's discard and the
 * entry is negated (its card is routed to the declarer's discard by the
 * chain-completion flush).
 */
function cancelHazardEventChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain;
  if (!chain) return [];
  const player = playerById(state, playerId);
  if (!player) return [];

  // Sources: the player's in-play cards carrying cancel-hazard-event-play.
  const sources = player.cardsInPlay.filter(c =>
    hasCardEffect(defById(state, c.definitionId), 'cancel-hazard-event-play'),
  );
  if (sources.length === 0) return [];

  // Targets: unresolved, un-negated opponent-declared hazard-event entries
  // not revealed from on-guard.
  const targets: { instanceId: CardInstanceId; name: string }[] = [];
  for (const { entry, card, def } of pendingChainCards(state)) {
    if (entry.declaredBy === playerId) continue;
    if (def?.cardType !== 'hazard-event') continue;
    if ((entry.payload.type === 'short-event' || entry.payload.type === 'permanent-event')
        && entry.payload.fromOnGuard) {
      logDetail(`cancel-hazard-event: "${def.name}" was revealed from on-guard — not a legal target`);
      continue;
    }
    targets.push({ instanceId: card.instanceId, name: def.name });
  }
  if (targets.length === 0) return [];

  const actions: EvaluatedAction[] = [];
  for (const source of sources) {
    const sourceName = defById(state, source.definitionId)?.name
      ?? (source.definitionId as string);
    for (const target of targets) {
      logDetail(`cancel-hazard-event: ${sourceName} may be discarded to cancel "${target.name}"`);
      actions.push(viableAction({
        type: 'cancel-hazard-event',
        player: playerId,
        cardInstanceId: source.instanceId,
        targetInstanceId: target.instanceId,
      }));
    }
  }
  return actions;
}

/**
 * Instance ids of the pending (unresolved, un-negated) chain entries declared
 * by `playerId`'s opponent whose card carries a `cancel-attack` effect — the
 * entries that would cancel the attack, and so are the targets of a counter
 * (Black Vapour ba-14, Great Fissure ba-61).
 */
function opponentCancelAttackEntries(state: GameState, playerId: PlayerId): CardInstanceId[] {
  return pendingChainCards(state)
    .filter(({ entry, def }) => entry.declaredBy !== playerId
      && getCardEffects(def).some(eff => eff.type === 'cancel-attack'))
    .map(({ card }) => card.instanceId);
}

/**
 * Great Fissure (ba-61): during a chain, the Balrog player whose company is
 * attacking an opponent's company (CvCC) may play a resource short-event
 * carrying `cancel-chain-attack-cancel` from hand to negate an unresolved chain
 * entry — declared by the opponent — that would cancel that attack (carries a
 * `cancel-attack` effect).
 *
 * Emits one `counter-cancel-attack` action per (hand card, target entry) pair.
 * Only offered to the CvCC attacker whose attacking company contains The Balrog.
 */
function counterCancelAttackChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain;
  if (!chain) return [];
  const combat = state.combat;
  if (!combat || !combat.isCvCC || combat.attackSource.type !== 'company-attack') return [];
  // Only the attacking player may counter-cancel a cancel of their own attack.
  if (combat.attackingPlayerId !== playerId) return [];

  const player = playerById(state, playerId);
  if (!player) return [];

  // The attack must be by The Balrog's company.
  const attackingCompany = companyById(player.companies, combat.attackSource.attackingCompanyId);
  if (!attackingCompany || !companyContainsBalrogAvatar(state, player, attackingCompany)) return [];

  const cancelEntries = opponentCancelAttackEntries(state, playerId);
  if (cancelEntries.length === 0) return [];

  const actions: EvaluatedAction[] = [];
  for (const handCard of player.hand) {
    const def = defById(state, handCard.definitionId);
    if (!hasCardEffect(def, 'cancel-chain-attack-cancel')) continue;
    for (const targetInstanceId of cancelEntries) {
      logDetail(`counter-cancel-attack: ${def?.name ?? (handCard.definitionId as string)} can negate an opponent's cancel-attack on the chain`);
      actions.push(viableAction({
        type: 'counter-cancel-attack',
        player: playerId,
        cardInstanceId: handCard.instanceId,
        targetInstanceId,
      }));
    }
  }
  return actions;
}

/**
 * During M/H (or organization) chain declaring, the resource (active) player
 * may play resource events they would normally be allowed to play during that
 * phase, as a response on the chain:
 *
 * - Resource short events — e.g. Many Turns and Doublings to decrease the
 *   hazard limit (CoE rule 2.IV.iii.1: active condition checked at resolution).
 *   Delegated to {@link heroResourceShortEventActions}.
 * - Resource permanent events — e.g. Gates of Morning (tw-243). Rule 2.1.1
 *   allows resource permanent-events to be played during *any* phase of the
 *   player's turn, including as a chain response. This is the window in which
 *   the moving player responds to a Twilight canceling their Gates of Morning
 *   by replaying it (CRF 22 Annotation 11 — see
 *   {@link countCopiesInPlayTargetedForDiscard}). Delegated to
 *   {@link playPermanentEventActions}, whose reducer (`handlePlayPermanentEvent`)
 *   already pushes the card onto the active chain.
 */
function resourceEventChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  if (state.phaseState.phase === Phase.MovementHazard) {
    if (state.activePlayer !== playerId) return [];
    return [
      ...playPermanentEventActions(state, playerId),
      ...heroResourceShortEventActions(state, playerId, 'movement-hazard'),
    ];
  }
  if (state.phaseState.phase === Phase.Organization) {
    if (state.activePlayer !== playerId) return [];
    return playPermanentEventActions(state, playerId);
  }
  if (state.phaseState.phase === Phase.Site) {
    return siteInfluenceChainResourceEventActions(state, playerId);
  }
  return [];
}

/**
 * Black Vapour (ba-14): during a combat chain, the attacking (hazard) player
 * may counter an opponent-declared chain entry that would cancel a creature
 * attack of a matching race (Spider). Emits one `counter-cancel-roll` action
 * per (source card, target cancel entry) pair.
 *
 * Sources are the attacker's hand plus any unrevealed on-guard cards on the
 * defending company (the hazard player owns them) that carry a
 * `counter-cancel-attack-roll` effect — the "may be revealed as an on-guard
 * card" clause. Only offered while the attack's race is one the card can
 * counter and at least one opponent cancel-attack entry is unresolved. When
 * the effect sets `uniqueOnly`, the attacking creature's card definition
 * must also be `unique` (`combat.creatureUnique`) — used by Prowess of Age
 * (td-55) Mode A, an instant (no-roll) counter restricted to "a unique
 * Dragon manifestation".
 */
function counterCancelRollChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain;
  const combat = state.combat;
  if (!chain || !combat) return [];
  // Only the attacking player may counter a cancel of their own attack.
  if (combat.attackingPlayerId !== playerId) return [];
  const attackRace = combat.creatureRace;

  const player = playerById(state, playerId);
  if (!player) return [];

  const cancelEntries = opponentCancelAttackEntries(state, playerId);
  if (cancelEntries.length === 0) return [];

  // Candidate source cards: hand + unrevealed on-guard cards on the defender.
  // A from-hand play counts against the hazard limit during the opponent's
  // M/H phase (CoE 8.12); an on-guard reveal was charged when it was placed.
  const hazardLimit = hazardLimitStatus(state, combat.companyId);
  const candidates: { instanceId: CardInstanceId; definitionId: CardDefinitionId; fromHand: boolean }[] =
    player.hand.map(c => ({ instanceId: c.instanceId, definitionId: c.definitionId, fromHand: true }));
  const defender = playerById(state, combat.defendingPlayerId);
  const defendingCompany = defender ? companyById(defender.companies, combat.companyId) : undefined;
  if (defendingCompany) {
    for (const og of defendingCompany.onGuardCards) {
      if (og.revealed) continue;
      candidates.push({ instanceId: og.instanceId, definitionId: og.definitionId, fromHand: false });
    }
  }

  const actions: EvaluatedAction[] = [];
  for (const c of candidates) {
    const def = defById(state, c.definitionId);
    const rollEffect = findCardEffect(def, 'counter-cancel-attack-roll');
    if (!rollEffect) continue;
    if (attackRace === undefined || !rollEffect.race.includes(attackRace)) {
      logDetail(`counter-cancel-roll: ${def?.name ?? (c.definitionId as string)} cannot counter a "${attackRace ?? 'raceless'}" attack`);
      continue;
    }
    if (rollEffect.uniqueOnly && combat.creatureUnique !== true) {
      logDetail(`counter-cancel-roll: ${def?.name ?? (c.definitionId as string)} requires a unique manifestation attack — this attack is not unique`);
      continue;
    }
    for (const targetInstanceId of cancelEntries) {
      if (c.fromHand && hazardLimit?.reached) {
        logDetail(`counter-cancel-roll: ${def?.name ?? (c.definitionId as string)} blocked — hazard limit reached (${hazardLimit.played}/${hazardLimit.limit})`);
        actions.push({
          action: { type: 'counter-cancel-roll', player: playerId, cardInstanceId: c.instanceId, targetInstanceId },
          viable: false,
          reason: 'Hazard limit reached',
        });
        continue;
      }
      logDetail(`counter-cancel-roll: ${def?.name ?? (c.definitionId as string)} may counter cancel entry ${targetInstanceId as string}`);
      actions.push(viableAction({ type: 'counter-cancel-roll', player: playerId, cardInstanceId: c.instanceId, targetInstanceId }));
    }
  }
  return actions;
}

/**
 * During site-phase chain declaring for an influence-attempt, the player
 * who declared the attempt may play resource short events to boost the
 * influence check (e.g. A Friend or Three, CoE rule 8.3 step 6).
 *
 * The faction card is already in the chain (removed from hand upon declaration),
 * so this is the correct window for boost events.
 */
function siteInfluenceChainResourceEventActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain!;
  const infEntry = chain.entries.find(
    e => !e.resolved && !e.negated && e.payload.type === 'influence-attempt',
  );
  if (!infEntry) return [];
  // Only the player who declared the influence attempt may respond with resource events
  if (infEntry.declaredBy !== playerId) return [];
  return heroResourceShortEventActions(state, playerId, 'site');
}

/**
 * On-guard reveal actions during chain declaring for influence-attempt chains.
 *
 * The hazard player (opponent of the influence-attempt declarer) may reveal
 * on-guard hazard events that affect the company, just like the old
 * awaitingOnGuardReveal window but now as part of the chain response.
 */
function onGuardRevealChainActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const chain = state.chain!;

  // Only relevant when the chain has an influence-attempt entry
  const infEntry = chain.entries.find(e => e.payload.type === 'influence-attempt' && !e.resolved);
  if (!infEntry) return [];

  // Only the hazard player (opponent of declarer) can reveal on-guard
  if (playerId === infEntry.declaredBy) return [];

  // Must be in the site phase to access on-guard cards
  if (state.phaseState.phase !== Phase.Site) return [];
  const siteState = state.phaseState;

  const resourcePlayer = playerById(state, infEntry.declaredBy)!;
  const company = resourcePlayer.companies[siteState.activeCompanyIndex];
  if (!company) return [];

  const actions: EvaluatedAction[] = [];

  for (const ogCard of company.onGuardCards) {
    if (ogCard.revealed) continue;
    const def = defById(state, ogCard.definitionId);
    if (!def || def.cardType !== 'hazard-event') continue;

    // Per CoE rule 2.V.6, only hazard events that directly affect the
    // company (or an influence check) may be revealed from on-guard.
    // Cards must declare an on-guard-reveal effect with the matching trigger.
    const hasInfluenceTrigger = getCardEffects(def).some(
      (e: { type: string; trigger?: string }) =>
        e.type === 'on-guard-reveal' && e.trigger === 'influence-attempt',
    );
    if (!hasInfluenceTrigger) {
      logDetail(`Chain on-guard reveal: "${def.name}" skipped — no influence-attempt trigger`);
      continue;
    }
    if (onGuardEventDuplicationBlocked(state, def)) continue;

    // Character-targeting events get one action per character
    const isCharTargeting = getCardEffects(def).some(
      (e: { type: string; target?: string }) => e.type === 'play-target' && e.target === 'character',
    );
    if (isCharTargeting) {
      for (const charId of company.characters) {
        logDetail(`Chain on-guard reveal: "${def.name}" targeting ${charId as string}`);
        actions.push(viableAction({
          type: 'reveal-on-guard',
          player: playerId,
          cardInstanceId: ogCard.instanceId,
          targetCharacterId: charId,
        }));
      }
    } else {
      logDetail(`Chain on-guard reveal: "${def.name}" eligible`);
      actions.push(viableAction({
        type: 'reveal-on-guard',
        player: playerId,
        cardInstanceId: ogCard.instanceId,
      }));
    }
  }

  return actions;
}


