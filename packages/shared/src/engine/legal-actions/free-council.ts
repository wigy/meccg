/**
 * @module legal-actions/free-council
 *
 * Legal actions during the Free Council (endgame) phase. All characters
 * must make corruption checks before final marshalling points are tallied.
 * Each player performs corruption checks in turn, starting with the player
 * who took the last turn. Characters already checked are tracked in
 * the phase state's `checkedCharacters` array.
 *
 * Per CoE rule 7.1.1, after a corruption check is declared but before it
 * resolves, other untapped characters in the same company may tap for
 * +1 support each. This is handled via the `pendingCheck` sub-state.
 */

import type { GameState, PlayerId, GameAction, CardInstanceId, FreeCouncilPhaseState, EvaluatedAction, ConstraintId } from '../../index.js';
import { formatSignedNumber } from '../../format-helpers.js';
import { requirePhaseState, isBalrogAvatarDef } from '../../state-utils.js';
import { isCharacterCard } from '../../types/cards.js';
import { CardStatus, Race } from '../../types/common.js';
import { Phase } from '../../types/state-phases.js';
import { collectCharacterEffects, resolveCheckModifier } from '../effects/index.js';
import { logDetail } from './log.js';
import { grantedActionActivations, modifyCorruptionCheckGrantActions } from './organization.js';
import { reactiveCorruptionCheckPlays, corruptionCheckModifierScope } from './pending.js';
import { characterPossessions, matchingCheckModifiers, sumCheckModifiers, isOptionalAutoPass, selectChosenCheckModifiers } from '../pending.js';
import { characterIds, findCharacterCompany, playerById, defById, isCorruptionCardDef, matchesDefinition, hasCardEffect, findCardEffect } from '../reducer-utils.js';
import { asViable as viable } from './evaluated.js';
import { isResourceEventCard } from '../../types/cards.js';
import { matchesCondition } from '../../effects/condition-matcher.js';
import { buildInPlayNames } from '../recompute-derived.js';
import { findMoveEffectByShape } from '../reducer-move.js';

export function freeCouncilActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const fcState = requirePhaseState(state, Phase.FreeCouncil);

  if (fcState.step === 'done') {
    return [];
  }

  // Grant-actions flagged `freeCouncil: true` (e.g. Magical Harp) are
  // available to both players during the corruption-checks step, not
  // only the player currently running their checks. Collect them up
  // front and append to every exit below.
  const grantActions = grantedActionActivations(state, playerId, 'freeCouncil');

  // Only the current player performs corruption checks
  if (playerId !== fcState.currentPlayer) {
    return grantActions;
  }

  const player = playerById(state, playerId);
  if (!player) return grantActions;

  // If a corruption check is pending (awaiting support), offer support actions.
  // Permanent events that modify a corruption check by a company character
  // (When I Know Anything td-166) are activatable in this same window: the
  // bearer taps to add +3 to the pending check, then makes a check himself.
  // Per CoE 10.3.i, either player may also take resource/character actions
  // that would reduce the checked character's corruption point total or
  // prevent it from being discarded (e.g. Halfling Strength's +4 modifier) —
  // the same reactive short-event scan the generic pending-resolution
  // corruption-check window uses.
  if (fcState.pendingCheck) {
    const modifierGrants = modifyCorruptionCheckGrantActions(state, playerId, fcState.pendingCheck.characterId);
    const checkedChar = player.characters[fcState.pendingCheck.characterId];
    const reactivePlays = checkedChar ? reactiveCorruptionCheckPlays(state, playerId, checkedChar) : [];
    return [...viable(supportActions(state, playerId, fcState)), ...reactivePlays, ...modifierGrants, ...grantActions];
  }

  const checked = new Set(fcState.checkedCharacters);
  const actions: GameAction[] = [];

  // Corruption check for each unchecked character in play. Ringwraiths and
  // the Balrog are immune to corruption (CoE 7.4 / 10.44: "each player makes
  // a corruption check for each of their non-Ringwraith, non-Balrog
  // characters") and never make one, at game end or otherwise.
  for (const charId of characterIds(player)) {
    if (checked.has(charId)) continue;
    const charInPlay = player.characters[charId];
    const charDef = defById(state, charInPlay.definitionId);
    if (isCharacterCard(charDef) && (charDef.race === Race.Ringwraith || isBalrogAvatarDef(charDef))) continue;
    const cp = charInPlay.effectiveStats.corruptionPoints;
    const company = findCharacterCompany(player.companies, charId);
    const companyCharCount = company ? company.characters.length : 1;
    const checkContext = { reason: 'corruption-check', company: { characterCount: companyCharCount } };
    let modifier = resolveCheckModifier(
      collectCharacterEffects(state, charInPlay, checkContext),
      'corruption',
      { company: { characterCount: companyCharCount } },
    );

    // Rule 10.05: a character in the same company as a Ringwraith or the
    // Balrog receives an additional +2 modifier to corruption checks.
    const hasCorruptingAvatar = company?.characters.some(cid => {
      const compChar = player.characters[cid];
      if (!compChar) return false;
      const compDef = defById(state, compChar.definitionId);
      return isCharacterCard(compDef) && (compDef.race === Race.Ringwraith || isBalrogAvatarDef(compDef));
    }) ?? false;
    if (hasCorruptingAvatar) {
      modifier += 2;
      logDetail(`Corruption check +2 (rule 10.05): company includes a Ringwraith/Balrog avatar`);
    }
    const possessions: CardInstanceId[] = characterPossessions(charInPlay);
    const ccNeed = cp + 1 - modifier;
    const ccParts = [`CP ${cp}`];
    if (modifier !== 0) ccParts.push(`modifier ${formatSignedNumber(modifier)}`);
    logDetail(`Corruption check available for '${charDef?.name ?? charId}' (CP ${cp}, modifier ${formatSignedNumber(modifier)})`);
    const cannotFail = freeCouncilCheckCannotFail(state, playerId, charId, modifier);
    if (cannotFail) logDetail(`Corruption check for '${charDef?.name ?? charId}' cannot fail — flagged for automatic resolution`);
    actions.push({
      type: 'corruption-check',
      player: playerId,
      characterId: charId,
      corruptionPoints: cp,
      corruptionModifier: modifier,
      possessions,
      need: ccNeed,
      explanation: `Need roll > ${cp - modifier} (${ccParts.join(', ')})${cannotFail ? ' — cannot fail' : ''}`,
      ...(cannotFail ? { cannotFail: true } : {}),
    });
    // "Any one corruption check … is automatically successful" (Nenya
    // tw-291): the player chooses which check spends it, so it is a separate
    // variant of the check. It keeps the plain check's `cannotFail` flag —
    // the client's automatic declaration must never spend the auto-pass.
    for (const constraint of matchingCheckModifiers(state, 'corruption', corruptionCheckModifierScope(state, player, charId))) {
      if (!isOptionalAutoPass(constraint)) continue;
      const sourceName = defById(state, constraint.sourceDefinitionId)?.name ?? (constraint.sourceDefinitionId as string);
      logDetail(`Corruption check for '${charDef?.name ?? charId}': optional auto-pass from ${sourceName} (constraint ${constraint.id}) offered`);
      actions.push({
        type: 'corruption-check',
        player: playerId,
        characterId: charId,
        corruptionPoints: cp,
        corruptionModifier: modifier,
        possessions,
        need: ccNeed,
        explanation: `Automatically successful (${sourceName})`,
        ...(cannotFail ? { cannotFail: true } : {}),
        autoPassConstraintId: constraint.id,
      });
    }
  }

  // CoE 10.3.i: discarding a corruption card from a character that has yet
  // to make its check reduces that character's corruption point total, so
  // short events that discard a hazard in play (The Cock Crows tw-342 with
  // Gates of Morning) are playable here — before the check is declared, so
  // the check is computed against the reduced total.
  const discardPlays = actions.length > 0 ? corruptionHazardDiscardPlays(state, playerId, checked) : [];

  // Pass advances to scoring only after all characters have been checked
  if (actions.length === 0) {
    actions.push({ type: 'pass', player: playerId });
    logDetail('Free Council: all characters checked, pass available');
  } else {
    logDetail(`Free Council: ${actions.length} character(s) available for corruption checks`);
  }
  return [...viable(actions), ...viable(discardPlays), ...grantActions];
}

/**
 * Resource short events in hand that discard a hazard in play (a `move`
 * from `in-play` to `discard` with `select: "target"`), offered once per
 * corruption card attached to one of the player's characters that has not
 * yet made its Free Council corruption check. Only corruption cards qualify:
 * per CRF 22 (End-of-Game) only resources that directly affect corruption
 * checks may be played during the Free Council.
 */
function corruptionHazardDiscardPlays(
  state: GameState,
  playerId: PlayerId,
  checked: ReadonlySet<string>,
): GameAction[] {
  const player = playerById(state, playerId);
  if (!player) return [];
  const actions: GameAction[] = [];
  const inPlayNames = buildInPlayNames(state);
  for (const handCard of player.hand) {
    const def = defById(state, handCard.definitionId);
    if (!isResourceEventCard(def) || def.eventType !== 'short') continue;
    const move = findMoveEffectByShape(def, 'target', 'in-play', 'discard');
    if (!move || move.targetScope) continue;
    if (move.when && !matchesCondition(move.when, { inPlay: inPlayNames })) continue;
    // Cards that also need a character to tap or target (Marvels Told's
    // sage) go through their own play-target flow, not this one.
    if (hasCardEffect(def, 'play-target')) continue;
    for (const charId of characterIds(player)) {
      if (checked.has(charId)) continue;
      for (const haz of player.characters[charId].hazards) {
        const hDef = defById(state, haz.definitionId);
        if (!hDef || !isCorruptionCardDef(hDef)) continue;
        if (move.filter && !matchesDefinition(hDef, move.filter)) continue;
        logDetail(`Free Council: ${def.name} playable to discard ${hDef.name} from ${charId as string} before its corruption check`);
        actions.push({
          type: 'play-short-event',
          player: playerId,
          cardInstanceId: handCard.instanceId,
          discardTargetInstanceId: haz.instanceId,
        });
      }
    }
  }
  return actions;
}

/**
 * Computes support actions for a pending corruption check.
 *
 * Eligible supporters are untapped characters in the same company as the
 * character making the check (excluding the check target itself).
 * Each tapped supporter adds +1 to the roll (CoE rule 7.1.1).
 * Pass is always available to resolve the check without further support.
 */
function supportActions(
  state: GameState,
  playerId: PlayerId,
  fcState: FreeCouncilPhaseState,
): GameAction[] {
  const pending = fcState.pendingCheck!;
  const player = playerById(state, playerId)!;
  const actions: GameAction[] = [];

  // Find the company containing the character making the check
  const company = findCharacterCompany(player.companies, pending.characterId);
  if (company) {
    for (const charId of company.characters) {
      if (charId === pending.characterId) continue;
      const charInPlay = player.characters[charId];
      if (!charInPlay) continue;
      if (charInPlay.status !== CardStatus.Untapped) continue;

      const charDef = defById(state, charInPlay.definitionId);
      const charName = charDef?.name ?? (charId as string);
      logDetail(`Support available: ${charName} can tap for +1 to corruption check`);
      actions.push({
        type: 'support-corruption-check',
        player: playerId,
        supportingCharacterId: charId,
      });
    }
  }

  // Item-sourced boost (Phial of Galadriel dm-176): the checking character's
  // own untapped items carrying `corruption-check-boost` may tap for their
  // own bonus, independent of company-mate support above.
  const checkingChar = player.characters[pending.characterId];
  if (checkingChar) {
    for (const item of checkingChar.items) {
      if (item.status !== CardStatus.Untapped) continue;
      const itemDef = defById(state, item.definitionId);
      const boostEffect = findCardEffect(itemDef, 'corruption-check-boost');
      if (!boostEffect) continue;
      logDetail(`Support available: ${itemDef?.name ?? (item.definitionId as string)} can tap for a corruption-check bonus`);
      actions.push({
        type: 'support-corruption-check',
        player: playerId,
        supportingItemInstanceId: item.instanceId,
      });
    }
  }

  logDetail(`Corruption check support: ${actions.length} supporter(s) available, pass to resolve`);
  // Pass resolves the pending check with accumulated support
  actions.push({ type: 'pass', player: playerId });
  return actions;
}

/** Lowest possible unmodified 2d6 corruption-check roll. */
const MIN_CORRUPTION_ROLL = 2;

/**
 * True when a Free Council corruption check for `characterId` cannot fail
 * whatever the dice show: even the minimum roll of 2, plus `baseModifier`
 * and every active corruption check-modifier constraint that will apply at
 * resolution (one-shot and lasting character-targeted ones, company- and
 * player-wide ones gated by their `when`), beats the character's corruption point
 * total (CoE 7.1). A constraint granting an automatic success also counts.
 *
 * Such a check has no decision in it — no support tap, reactive play or
 * ordering choice can change its outcome — so the engine resolves it
 * without opening a support window and the client may declare it
 * automatically (bug report a4886a38a7166660).
 */
export function freeCouncilCheckCannotFail(
  state: GameState,
  playerId: PlayerId,
  characterId: CardInstanceId,
  baseModifier: number,
  chosenAutoPassId?: ConstraintId,
): boolean {
  const player = playerById(state, playerId);
  const char = player?.characters[characterId];
  if (!player || !char) return false;
  const modifiers = selectChosenCheckModifiers(
    matchingCheckModifiers(state, 'corruption', corruptionCheckModifierScope(state, player, characterId)),
    chosenAutoPassId,
  );
  if (modifiers.some(c => c.target.kind !== 'company' && c.kind.autoPass)) return true;
  return MIN_CORRUPTION_ROLL + baseModifier + sumCheckModifiers(modifiers) > char.effectiveStats.corruptionPoints;
}
