/**
 * @module legal-actions/long-event
 *
 * Legal actions during the long-event phase. The resource player may play
 * resource long-events and resource short-events from hand. At entry, the
 * engine already discarded the resource player's old resource long-events;
 * on pass, hazard long-events belonging to the opponent are discarded
 * automatically.
 *
 * When a resource short-event with interactive DSL effects (e.g.
 * `fetch-to-deck`) is played, the game enters an effect resolution
 * sub-flow driven by {@link GameState.pendingEffects}, which is handled
 * at the top level of {@link computeLegalActions}.
 *
 * Returns {@link EvaluatedAction} entries so the UI can highlight playable
 * cards and show reasons for non-playable ones.
 */

import type { GameState, PlayerId, EvaluatedAction, CardInstanceId, SitePhaseState } from '../../index.js';
import { matchesCondition } from '../../effects/condition-matcher.js';
import { hasPlayFlag } from '../../effects/play-flags.js';
import { isResourceEventCard, isSiteCard } from '../../types/cards.js';
import { CardStatus } from '../../types/common.js';
import { logHeading, logDetail } from './log.js';
import { notPlayable } from './action-builders.js';
import { hasSiteTransformModes, siteTransformShortEventActions } from './site-transform.js';
import { getPlayTargetEffect, getPlayOptionEffects, playerStateGateMet, grantedActionActivations, collectDiscardInPlayTargets, collectShortEventTargetPools, shortEventPlayActions, goldRingsInCompanyOf, eligiblePlayOptionTargets, playOptionActionsForCard, companyHazardDiscardActions, shortEventEntryGate, shortEventSiteAndAgentGate, shortEventCombatAndCouncilGate, discardModePairing, applyDiscardModePairings } from './organization.js';
import { playPermanentEventActions } from './organization-events.js';
import { findMoveEffectByShape } from '../reducer-move.js';
import { activeCompany, playerById, defById, getCardEffects, countCopiesInPlay, countCopiesDeclaredInChain, findPlayConditionEffect, isCardNameInPlayForPlayer, collectTapDiscardInPlayTargets, hasCardEffect, findCardEffect } from '../reducer-utils.js';
import { buildInPlayNames } from '../recompute-derived.js';
import { viableAction, passAction } from './evaluated.js';

/**
 * Computes the legal actions for the active player during the long-event phase.
 *
 * The resource player (active player) may play resource long-events and
 * resource short-events from hand. Non-event hand cards are annotated as
 * not-playable with a reason. Always includes pass to advance to the
 * Movement/Hazard phase.
 */
export function longEventActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  logHeading(`Long-event phase: computing actions for ${playerId as string}`);

  // Only the active (resource) player acts during the long-event phase
  if (playerId !== state.activePlayer) {
    logDetail('Not active player — no actions during long-event phase');
    return [];
  }

  const actions: EvaluatedAction[] = [];
  const player = playerById(state, playerId);
  if (!player) return [passAction(playerId)];

  // Track which hand cards have been evaluated so we can mark the rest not-playable
  const evaluatedInstances = new Set<string>();

  // Scan hand for resource events (long and short)
  for (const handCard of player.hand) {
    const cardInstanceId = handCard.instanceId;
    const def = defById(state, handCard.definitionId);
    if (!isResourceEventCard(def)) continue;

    if (def.eventType === 'long') {
      evaluatedInstances.add(cardInstanceId as string);

      // Check uniqueness: unique long-events can't be played if already in play
      if (def.unique) {
        const alreadyInPlay = state.players.some(p =>
          p.cardsInPlay.some(c => c.definitionId === def.id),
        );
        if (alreadyInPlay) {
          logDetail(`${def.name}: unique and already in play`);
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name} is unique and already in play`));
          continue;
        }
      }

      // Check duplication-limit with scope "game"
      let blocked = false;
      for (const effect of getCardEffects(def)) {
        if (effect.type !== 'duplication-limit' || effect.scope !== 'game') continue;
        const copiesInPlay = countCopiesInPlay(state, def.name)
          + countCopiesDeclaredInChain(state, def.name);
        if (copiesInPlay >= effect.max) {
          logDetail(`${def.name}: duplication limit reached (${copiesInPlay}/${effect.max})`);
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name} cannot be duplicated`));
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      // play-condition requires: "player-state" — a generic DSL condition
      // evaluated against the player's avatar/alignment context, mirroring
      // the short-event path below (The Great Eye as-85: "Playable if you
      // are Sauron" via player.playsAsSauron).
      if (!playerStateGateMet(state, player, playerId, def)) {
        logDetail(`${def.name}: play-condition player-state not satisfied`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: play conditions not met`));
        continue;
      }

      // play-condition requires: "card-in-play" — a named card must already be
      // in play for the playing player, mirroring the resource short-event /
      // permanent-event paths (organization.ts, organization-events.ts). Used
      // by Fog (tw-241): "Playable only if Gates of Morning is in play."
      const longCardInPlayCondition = findPlayConditionEffect(def, 'card-in-play');
      if (longCardInPlayCondition?.cardName
          && !isCardNameInPlayForPlayer(state, player, longCardInPlayCondition.cardName)) {
        logDetail(`${def.name}: play-condition card-in-play requires ${longCardInPlayCondition.cardName} in play`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires ${longCardInPlayCondition.cardName} in play`));
        continue;
      }

      logDetail(`Resource long-event playable: ${def.name} (${cardInstanceId as string})`);
      actions.push(viableAction({ type: 'play-long-event', player: playerId, cardInstanceId }));
    }
  }

  // Enumerate resource short events playable during long-event phase.
  // Rule 2.1.1: resource short-events may be played during any phase of the
  // player's turn unless restricted (e.g. by a play-window DSL effect).
  const shortEventActions = heroResourceShortEventActions(state, playerId, 'long-event');
  for (const ea of shortEventActions) {
    const a = ea.action as unknown as Record<string, unknown>;
    const id = a['cardInstanceId'];
    if (typeof id === 'string') evaluatedInstances.add(id);
  }
  actions.push(...shortEventActions);

  // Rule 2.1.1: resource permanent-events may also be played during any phase
  // of the player's turn, including the long-event phase — e.g. Echo of All
  // Joy (td-110), which is played onto a resource long-event once it is in
  // play (so it is typically played here, right after the target long-event
  // resolves onto the chain from the play-long-event action above).
  const permanentEventActions = playPermanentEventActions(state, playerId);
  for (const ea of permanentEventActions) {
    const a = ea.action as unknown as Record<string, unknown>;
    const id = a['cardInstanceId'];
    if (typeof id === 'string') evaluatedInstances.add(id);
  }
  actions.push(...permanentEventActions);

  // Mark remaining hand cards as not playable during long-event phase
  for (const handCard of player.hand) {
    if (evaluatedInstances.has(handCard.instanceId as string)) continue;
    actions.push(notPlayable(playerId, handCard.instanceId, 'Only resource events can be played during the long-event phase'));
  }

  // Rule 2.1.1: resource player may activate any-phase grant-actions (e.g. Cram untap-bearer)
  actions.push(...grantedActionActivations(state, playerId, 'anyPhase'));

  actions.push(passAction(playerId));
  const playableCount = actions.filter(a => a.viable).length - 1; // exclude pass
  logDetail(`Long-event phase: ${playableCount} playable events + pass, ${actions.length - playableCount - 1} not playable`);
  return actions;
}

/**
 * Enumerates resource short events (hero or minion) in the active player's
 * hand that are playable during the given phase. Encodes rule 2.1.1:
 * resource short-events may be played during any phase of the player's
 * turn unless a DSL `play-window` restricts them, they are combat-only,
 * or they require targets that aren't present.
 *
 * Used by the long-event and movement-hazard phase handlers. Returns
 * both viable `play-short-event` actions and `not-playable` annotations
 * (with reasons) for cards that were considered but rejected, so the UI
 * can explain why.
 */
export function heroResourceShortEventActions(
  state: GameState,
  playerId: PlayerId,
  currentPhase: string,
): EvaluatedAction[] {
  const player = playerById(state, playerId);
  if (!player) return [];
  const actions: EvaluatedAction[] = [];
  // CoE 2.1.1 default is "any phase of the resource player's own turn" — every
  // existing call site of this function already only runs for the resource
  // player's own turn (playerId === state.activePlayer). The sole exception is
  // the hazard-side branch of the M/H `play-hazards` step
  // (`movement-hazard.ts`), added for Sated Beast (td-149)-style cards that
  // carry `play-window: { crossTurn: true }` — playable during the opponent's
  // matching phase too. isOwnTurn distinguishes the two below.
  const isOwnTurn = state.activePlayer === playerId;
  const inPlayNames = buildInPlayNames(state);
  // Hand card → unpaired Crown of Flowers it is played with (discard mode only).
  const pairedCards = new Map<CardInstanceId, CardInstanceId>();

  for (const handCard of player.hand) {
    const cardInstanceId = handCard.instanceId;
    const def = defById(state, handCard.definitionId);
    if (!isResourceEventCard(def)) continue;
    const entry = shortEventEntryGate(state, player, playerId, cardInstanceId, def);
    if (entry) {
      actions.push(...entry);
      continue;
    }

    // Skip cards that declare a play-window restricting them to a
    // different phase/step (e.g. Stealth plays only at end-of-org).
    const playWindow = findCardEffect(def, 'play-window');
    if (!isOwnTurn) {
      // Called from the M/H hazard-side branch for the non-active player:
      // CoE 2.1.1's default window ("any phase of the resource player's own
      // turn") does not apply — only a card with an explicit `crossTurn`
      // allowance for this exact phase may be offered here. Skip everything
      // else silently (no notPlayable spam for the rest of the hand).
      if (!playWindow?.crossTurn || playWindow.phase !== currentPhase) continue;
    } else if (playWindow && !playWindow.crossTurn && playWindow.phase !== currentPhase) {
      const where = `${playWindow.phase ?? '?'}${playWindow.step ? '/' + playWindow.step : ''}`;
      logDetail(`${def.name}: play-window restricts it to ${where}, not playable in ${currentPhase} phase`);
      actions.push(notPlayable(playerId, cardInstanceId, `${def.name} can only be played during ${playWindow.phase ?? 'a different phase'}${playWindow.step ? ' (' + playWindow.step + ')' : ''}`));
      continue;
    }
    // A `crossTurn` window never restricts the owner's own-turn play (the
    // default any-phase allowance still applies there) — only the opponent's-
    // turn offering above is phase-gated.

    const siteOrAgent = shortEventSiteAndAgentGate(state, player, playerId, cardInstanceId, def, currentPhase);
    if (siteOrAgent) {
      actions.push(...siteOrAgent);
      continue;
    }

    // play-flag: "tapped-site-only" (Old Cache le-213, Swag le-236): only
    // playable on a company at an already-tapped site. Mirrors the gate in
    // the organization/site short-event path; without it, the combat
    // pre-assignment and between-strikes windows (which reuse this function)
    // offered the card during an automatic attack at a still-untapped site.
    if (hasPlayFlag(def, 'tapped-site-only')) {
      const siteState = currentPhase === 'site' ? state.phaseState as SitePhaseState : null;
      const company = siteState && siteState.step !== 'select-company'
        ? player.companies[siteState.activeCompanyIndex]
        : undefined;
      if (company?.currentSite?.status !== CardStatus.Tapped) {
        logDetail(`${def.name}: requires a company at a tapped site`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: site must be tapped`));
        continue;
      }
    }

    // play-condition requires: "player-state" — a generic DSL condition
    // evaluated against the player's avatar/alignment context. Mirrors the
    // organization-phase path so any-phase and chain-window plays honour the
    // same gate (The Dark Power as-79: "Playable if you are Sauron" via
    // player.playsAsSauron).
    if (!playerStateGateMet(state, player, playerId, def)) {
      logDetail(`${def.name}: play-condition player-state not satisfied`);
      actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: play conditions not met`));
      continue;
    }

    // Crown of Flowers (dm-121) pairing for a `when`-gated discard mode (The
    // Cock Crows tw-342 "if Gates of Morning is in play"): judge the card
    // against the Crown's reinterpreted in-play names; only its discard actions
    // survive, stamped with `cofInstanceId` (see `applyDiscardModePairings`).
    const pairing = discardModePairing(state, player, def, inPlayNames);
    if (pairing) pairedCards.set(cardInstanceId, pairing.cofInstanceId);
    const cardInPlayNames = pairing?.inPlayNames ?? inPlayNames;

    // Site-transform / automatic-attack strike-halving alternatives (Quiet
    // Lands tw-309) — see `siteTransformShortEventActions`.
    if (hasSiteTransformModes(def)) {
      actions.push(...siteTransformShortEventActions(state, player, playerId, handCard, def));
      continue;
    }

    // Combat-only cards (offered by the combat generators) and Sudden Call
    // (le-235).
    const combatOrCouncil = shortEventCombatAndCouncilGate(
      state, player, playerId, cardInstanceId, def, cardInPlayNames, true,
    );
    if (combatOrCouncil) {
      actions.push(...combatOrCouncil);
      continue;
    }

    // The sideboard-fetch mode that makes a discard optional is organization-
    // only, so an empty discard pool always blocks the card here.
    const playTarget = getPlayTargetEffect(def);
    const pools = collectShortEventTargetPools(state, playerId, def, playTarget, cardInPlayNames, {
      discardOptional: false,
      emptyRegionPoolBlocksCombinable: true,
    });
    if ('blockedReason' in pools) {
      actions.push(notPlayable(playerId, cardInstanceId, pools.blockedReason));
      continue;
    }

    // "Discard every matching card in play" (Wizard's River-horses tw-364:
    // "All Nazgûl events are discarded"). Unlike the single-target shape above
    // there is nothing to choose — the mode is simply not playable while
    // nothing in play matches the filter, so the Wizard is never asked to make
    // the corruption check for an empty sweep. A card whose other mode is a
    // combat cancel stays playable in that mode via the combat path.
    const discardAllInPlay = findMoveEffectByShape(def, 'filter-all', 'in-play', 'discard');
    if (discardAllInPlay?.filter) {
      const sweepTargets = collectDiscardInPlayTargets(state, discardAllInPlay.filter, playerId);
      if (sweepTargets.length === 0) {
        logDetail(`${def.name}: nothing in play matches the discard-all filter — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has nothing in play to discard`));
        continue;
      }
      logDetail(`${def.name}: discard-all mode would discard ${sweepTargets.length} card(s) in play`);
    }

    // Repeatable per-character tap-to-discard (Praise to Elbereth tw-305:
    // "For each of your characters ... cancel one Nazgûl event"). Not
    // playable when there is neither a live target to cancel nor an
    // unconditional secondary effect (the Doors of Night prowess bonus) to
    // fall back on — CoE 9.1 "may not play a card with no effect".
    const effects = getCardEffects(def);
    const tapDiscardEffect = effects.find(
      (e): e is import('../../types/effects.js').TapDiscardInPlayEffect => e.type === 'tap-discard-in-play',
    );
    if (tapDiscardEffect) {
      const opponent = state.players.find(p => p.id !== playerId);
      const hasUntappedCharacter = Object.values(player.characters).some(c => c.status === CardStatus.Untapped);
      const hasTapDiscardTarget = !!opponent && hasUntappedCharacter
        && collectTapDiscardInPlayTargets(state, opponent, tapDiscardEffect.filter).length > 0;
      const hasUnconditionalOnEventEffect = effects.some(e =>
        e.type === 'on-event' && e.event === 'self-enters-play'
        && (!e.when || matchesCondition(e.when, { inPlay: inPlayNames })));
      if (!hasTapDiscardTarget && !hasUnconditionalOnEventEffect) {
        logDetail(`${def.name}: no tap-discard target and no other active effect — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid target and no other effect right now`));
        continue;
      }
      logDetail(`${def.name}: playable (tap-discard target: ${hasTapDiscardTarget}, other effect: ${hasUnconditionalOnEventEffect})`);
    }

    // If the card has a play-target with a tap cost (e.g. Marvels Told taps
    // a sage), emit one action per eligible target. Otherwise emit a single
    // action with no target. The target pools (discard-in-play, region,
    // site, the sage's items) are crossed by the shared
    // {@link shortEventPlayActions}.
    const emitPlay = (sageId: CardInstanceId | undefined): number => {
      const emitted = shortEventPlayActions(
        state, player, playerId, cardInstanceId, def, pools, playTarget?.itemFilter, { tapTargetId: sageId },
      );
      actions.push(...emitted);
      return emitted.length;
    };

    // Cards with play-option effects (e.g. Many Turns and Doublings)
    // must go through the option path even when the play-target has a
    // tap cost, so the option's `when` gate is evaluated.
    const playOptions = getPlayOptionEffects(def);
    if (playOptions.length > 0 && playTarget) {
      const optionActions = [
        ...playOptionActionsForCard(
          state, player, playerId, cardInstanceId, def, playTarget, playOptions, currentPhase,
        ),
        // Alternative company-scoped discard mode (Poison of his Voice wh-48).
        ...companyHazardDiscardActions(state, player, playerId, cardInstanceId, def, playTarget),
      ];
      if (optionActions.length === 0) {
        logDetail(`${def.name}: no eligible play-option targets — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires a matching character and condition`));
      } else {
        actions.push(...optionActions);
      }
    } else if (playTarget && playTarget.cost?.tap === 'character') {
      // Allies count as characters for skill-only cards (CoE 2.V.2.2), but a
      // deck-search attack (Lucky Search tw-269) needs a real character: the
      // scout "takes control of" the revealed item and faces the strike from
      // his company, and the reducer looks him up among the company's
      // characters. Offering a scout ally (Gollum borne by Dori) was accepted
      // here and rejected by the reducer — "scout not in any company" — which
      // ended 5 of 800 gate games on challenge decks c/d.
      const needsCharacter = hasCardEffect(def, 'deck-search-attack');
      const targets = eligiblePlayOptionTargets(state, player, playTarget, true)
        .filter(id => !needsCharacter || player.characters[id] !== undefined);
      let offered = 0;
      for (const targetId of targets) offered += emitPlay(targetId);
      if (offered === 0) {
        logDetail(`${def.name}: no eligible targets — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `No eligible ${playTarget.target} to target`));
      }
    } else if (playTarget && playTarget.target === 'character' && def.effects?.some(
      e => e.type === 'on-event' && e.event === 'self-enters-play' && e.apply?.type === 'enqueue-gold-ring-test',
    )) {
      // Wizard's Test (tw-365) / Test of Fire (le-239) played outside the
      // organization/site phase (e.g. during movement/hazard, CoE 2.1.1's
      // "any phase of the resource player's own turn"): cross eligible
      // wizard/sage targets with gold rings borne by characters in their
      // company, mirroring the equivalent branch in organization.ts's
      // `playResourceShortEventActions`. Without this, the generic
      // character-target path below offers a bare `targetCharacterId`-only
      // action that the reducer's `enqueue-gold-ring-test` handler silently
      // fizzles for lack of a chosen ring — the player's corruption check
      // still fires (it only needs `targetCharacterId`), but the gold-ring
      // roll never happens.
      const offeredRings = new Set<CardInstanceId>();
      for (const sageId of eligiblePlayOptionTargets(state, player, playTarget, true)) {
        for (const ringId of goldRingsInCompanyOf(state, player, sageId)) {
          if (offeredRings.has(ringId)) continue;
          logDetail(`${def.name} playable on ${sageId as string} (ring ${ringId as string})`);
          actions.push(viableAction({
            type: 'play-short-event',
            player: playerId,
            cardInstanceId,
            targetCharacterId: sageId,
            targetGoldRingInstanceId: ringId,
          }));
          offeredRings.add(ringId);
        }
      }
      if (offeredRings.size === 0) {
        logDetail(`${def.name}: no eligible (sage × gold ring) pair — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires a sage and a gold ring in the same company`));
      }
    } else if (playTarget && playTarget.target === 'character') {
      const optionActions = playOptionActionsForCard(
        state, player, playerId, cardInstanceId, def, playTarget, getPlayOptionEffects(def), currentPhase,
      );
      if (optionActions.length === 0) {
        logDetail(`${def.name}: no eligible character targets — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires a matching character`));
      } else {
        actions.push(...optionActions);
      }
    } else if (playTarget && playTarget.target === 'company') {
      // Company-targeting resource short-events outside the org-phase
      // end-of-org window (e.g. Here Is a Snake! dm-137, played on a company
      // during its M/H phase). Mirrors the end-of-org company-target filter
      // shape (`company.atHaven` / `company.moving`) so both paths agree on
      // the same DSL context.
      // Only the active player's own moving/visiting company is a target, and
      // only while the M/H or site phase is the phase being enumerated.
      const targetCompany = playerId === state.activePlayer && state.phaseState.phase === currentPhase
        ? activeCompany(state)
        : undefined;
      if (!targetCompany) {
        logDetail(`${def.name}: no active company to target in this phase — not playable`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires an active company`));
      } else {
        let filterOk = true;
        if (playTarget.filter) {
          const siteDef = targetCompany.currentSite ? defById(state, targetCompany.currentSite.definitionId) : undefined;
          const siteType = siteDef && isSiteCard(siteDef) ? siteDef.siteType : '';
          const companyFilterCtx = {
            company: {
              atHaven: siteType === 'haven',
              moving: targetCompany.destinationSite !== null || !!targetCompany.specialMovement,
            },
          };
          filterOk = matchesCondition(playTarget.filter, companyFilterCtx);
        }
        if (!filterOk) {
          logDetail(`${def.name}: company filter not met`);
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name} cannot be played on this company`));
        } else {
          logDetail(`Resource short-event playable on company ${targetCompany.id as string}: ${def.name}`);
          actions.push(viableAction({ type: 'play-short-event', player: playerId, cardInstanceId, targetCompanyId: targetCompany.id }));
        }
      }
    } else {
      emitPlay(undefined);
    }
  }

  return applyDiscardModePairings(actions, pairedCards);
}

