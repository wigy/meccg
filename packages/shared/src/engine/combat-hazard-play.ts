/**
 * @module combat-hazard-play
 *
 * Handles playing a hazard *during* combat (`handleCombatPlayHazard`) and the
 * take-prisoner capture mechanics it can trigger (`findTakePrisonerHazard`,
 * `bindPrisoner`, `applyTakePrisoner`, `applyTakePrisonerAtSite`), plus the
 * shared `getAttackSourceCard` lookup. Extracted wholesale from
 * `reducer-combat.ts`: this cluster calls no other `reducer-combat` function,
 * so relocating it shrinks the combat god-module without forming a cycle —
 * `reducer-combat` imports these handlers one-way from here.
 *
 * Pure relocation: the logic is unchanged from its previous home.
 */

import type { GameState, CombatState, GameAction, CardInstanceId, CardDefinition, HazardHost } from '../index.js';
import type { CharacterInPlay } from '../types/state-cards.js';
import type { ReducerResult } from './reducer-utils.js';
import type { TakePrisonerEffect } from '../types/effects.js';
import { getPlayerIndex } from '../state-utils.js';
import { isSiteCard, isCharacterCard } from '../types/cards.js';
import { CardStatus, Race } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { logDetail } from './legal-actions/log.js';
import { resolveInstanceId } from '../types/state.js';
import { defById, findById, findDuplicationLimitEffect, getOnEventEffects, isCombatReactiveShortEvent, removeById, ringwraithReclaimMark, toCardInstance, updateCharacter, updatePlayer, wrongActionType, findCardEffect, getCardEffects } from './reducer-utils.js';
import { isWardedAgainst } from './effects/index.js';
import { addConstraint } from './pending.js';
import { parseConstraintScope } from './constraint-kind.js';
import { holdableAttackCreatureInstanceId } from './held-creature.js';
import { chargeHazardLimit } from './hazard-limit.js';

/**
 * Look up the card definition for the attack source in combat.
 * For automatic attacks, returns the site card. For creature attacks —
 * including a creature attacking in place via The Hunt or Long Dark Reach —
 * returns the creature card definition.
 */
export function getAttackSourceCard(
  state: GameState,
  combat: CombatState,
): CardDefinition | undefined {
  if (combat.attackSource.type === 'automatic-attack') {
    const siteInstanceId = combat.attackSource.siteInstanceId;
    const siteDefId = resolveInstanceId(state, siteInstanceId);
    if (!siteDefId) return undefined;
    const siteDef = defById(state, siteDefId);
    return siteDef && isSiteCard(siteDef) ? siteDef : undefined;
  }
  if (combat.attackSource.type === 'creature' || combat.attackSource.type === 'played-auto-attack') {
    const creatureDefId = resolveInstanceId(state, combat.attackSource.instanceId);
    if (!creatureDefId) return undefined;
    return defById(state, creatureDefId);
  }
  // A hazard creature attacking in place out of a pile (The Hunt dm-143,
  // Long Dark Reach dm-70) attacks "normally": its own card text — e.g.
  // Giant Spiders' discard-on-equal body check — still applies.
  if (combat.attackSource.type === 'hunt-attack' || combat.attackSource.type === 'long-dark-reach-attack') {
    const creatureDefId = resolveInstanceId(state, combat.attackSource.creatureInstanceId);
    if (!creatureDefId) return undefined;
    return defById(state, creatureDefId);
  }
  return undefined;
}

/**
 * Applies a one-strike modifier to the current strike: `strikeDelta` to the
 * strike's prowess (stored as the inverse defender bonus in
 * `StrikeAssignment.strikeProwessBonus` — -1 to the strike is +1 to the
 * defender) and `bodyDelta` to the creature's body for this strike's own body
 * check (`StrikeAssignment.strikeCreatureBodyModifier`).
 */
function applyCurrentStrikeModifier(
  combat: CombatState,
  cardName: string,
  strikeDelta: number,
  bodyDelta: number,
): CombatState {
  const defenderProwessDelta = -strikeDelta;
  logDetail(`Combat play-hazard: "${cardName}" modifies current strike's prowess by ${strikeDelta} (defender ${defenderProwessDelta >= 0 ? '+' : ''}${defenderProwessDelta})${bodyDelta ? ` and its body by ${bodyDelta}` : ''}`);
  const newAssignments = combat.strikeAssignments.map((a, i) =>
    i === combat.currentStrikeIndex
      ? {
        ...a,
        strikeProwessBonus: (a.strikeProwessBonus ?? 0) + defenderProwessDelta,
        ...(bodyDelta ? { strikeCreatureBodyModifier: (a.strikeCreatureBodyModifier ?? 0) + bodyDelta } : {}),
      }
      : a,
  );
  return { ...combat, strikeAssignments: newAssignments };
}

/**
 * Play a hazard permanent-event from the attacker's hand during a
 * combat window (currently `resolve-strike`). Attaches the card to the
 * defender identified by `targetCharacterId` and applies any
 * `self-enters-play-combat` on-event effects it declares — notably
 * `modify-current-strike-prowess`, which adjusts the current strike's
 * prowess (Dragon's Curse: -1).
 *
 * The card's `play-window`, `play-condition` (combat-creature-race),
 * and `play-target.filter` are evaluated by the legal-action emitter
 * in `legal-actions/combat.ts`; the reducer trusts the action to be
 * legal and focuses on state transitions.
 */
export function handleCombatPlayHazard(
  state: GameState,
  action: GameAction,
  combat: CombatState,
): ReducerResult {
  if (action.type !== 'play-hazard') return wrongActionType(state, action, 'play-hazard');
  if (combat.phase !== 'resolve-strike') {
    return { state, error: `play-hazard during combat is only valid in resolve-strike (current: ${combat.phase})` };
  }
  if (action.player !== combat.attackingPlayerId) {
    return { state, error: 'only the attacking player may play hazards during combat' };
  }

  const hazardIndex = getPlayerIndex(state, action.player);
  const hazardPlayer = state.players[hazardIndex];
  const handCard = findById(hazardPlayer.hand, action.cardInstanceId);
  if (!handCard) return { state, error: 'card not in hand' };
  const def = defById(state, handCard.definitionId);

  // Left Behind (td-41): a hazard short-event that, "following the attack",
  // peels a non-Wizard character off into a separate company. It is not a
  // permanent-event, so it is handled before the permanent-event gate below.
  const leftBehindEffect = def
    ? findCardEffect(def, 'left-behind-split')
    : undefined;
  if (leftBehindEffect) {
    return handleLeftBehindPlay(state, action, combat, handCard, leftBehindEffect);
  }

  if (!def || def.cardType !== 'hazard-event') {
    return { state, error: 'only hazard permanent-events (or combat-reactive short events) may be played during combat' };
  }

  // Words of Power and Terror (tw-115) and similar cards are `short` events
  // played reactively during combat: they resolve immediately (add a
  // company-wide stat modifier, a one-strike prowess bonus, and/or a
  // post-combat forced kill) and discard, rather than attaching to a
  // character like a Dragon's Curse-style permanent event.
  const isCombatShortCompanyModifier = isCombatReactiveShortEvent(def);
  if (def.eventType !== 'permanent' && !isCombatShortCompanyModifier) {
    return { state, error: 'only hazard permanent-events (or combat-reactive short events) may be played during combat' };
  }

  // Wound of Long Burden (dm-102): a `permanent` hazard-event whose attach is
  // deferred until the targeted strike's outcome is known — discard
  // immediately like a combat-reactive short event, but track it via
  // `pendingCharacterCorruptionAttach` for `finalizeCombat` to reattach if the
  // strike wounds the target (see `AttachCorruptionOnStrikeWoundAction`).
  const deferredCorruptionAttach = getOnEventEffects(def, 'self-enters-play-combat')
    .some(e => e.apply.type === 'attach-corruption-on-strike-wound');

  const defenderIndex = getPlayerIndex(state, combat.defendingPlayerId);
  const defenderPlayer = state.players[defenderIndex];
  const targetCharId = action.targetCharacterId;
  if (!targetCharId) return { state, error: 'targetCharacterId required for combat hazard play' };
  const targetChar = defenderPlayer.characters[targetCharId];
  if (!targetChar) return { state, error: 'target character not in defending player' };

  // Remove card from hand
  const newHand = removeById(hazardPlayer.hand, handCard.instanceId);
  let newState: GameState = updatePlayer(state, hazardIndex, p => ({ ...p, hand: newHand }));

  // CoE rule 8.12: hazard actions taken during a strike sequence in the
  // opponent's M/H phase still count against the company's hazard limit.
  // (Combat during the site phase has no hazard-limit bookkeeping.)
  if (newState.phaseState.phase === Phase.MovementHazard) {
    const charge = chargeHazardLimit(state, newState.phaseState, combat.companyId, 'combat play-hazard');
    if ('error' in charge) return { state, error: charge.error };
    logDetail(`Combat play-hazard: counts against hazard limit (${charge.phaseState.hazardsPlayedThisCompany}/${charge.limit})`);
    newState = { ...newState, phaseState: charge.phaseState };
  }

  // Ward check: a matching ward on the target discards the curse to
  // the hazard player's discard pile instead of attaching it.
  if (isWardedAgainst(newState, defenderIndex, targetCharId, def)) {
    logDetail(`Combat play-hazard: "${def.name}" cancelled by ward on target — routing to attacker's discard`);
    newState = updatePlayer(newState, hazardIndex, p => ({
      ...p,
      discardPile: [...p.discardPile, toCardInstance(handCard)],
    }));
    return { state: newState };
  }

  if (isCombatShortCompanyModifier || deferredCorruptionAttach) {
    // Short event, or a permanent event with a deferred attach: discard
    // immediately — deferredCorruptionAttach is spliced back out onto the
    // target's hazards at finalizeCombat if the strike wounds them.
    logDetail(`Combat play-hazard: "${def.name}" resolves immediately and discards (${deferredCorruptionAttach ? 'deferred corruption attach' : 'combat-reactive short event'})`);
    newState = updatePlayer(newState, hazardIndex, p => ({
      ...p,
      discardPile: [...p.discardPile, toCardInstance(handCard)],
    }));
  } else {
    // Attach to target's hazards
    logDetail(`Combat play-hazard: attaching "${def.name}" to ${targetCharId as string}`);
    newState = updatePlayer(newState, defenderIndex, p => updateCharacter(p, targetCharId as string, c => ({
      ...c,
      hazards: [...c.hazards, { instanceId: handCard.instanceId, definitionId: handCard.definitionId, status: CardStatus.Untapped }],
    })));
  }

  // Apply self-enters-play-combat on-event effects declared by the card.
  // `workingCombat` threads state across iterations (a card may declare more
  // than one applicable effect, e.g. Fury of the Iron Crown's prowess bonus
  // and forced-kill schedule both fire from the same play).
  {
    let workingCombat: CombatState = combat;
    // Passion of Wrath (td-53): the hazard player chose one mutually-exclusive
    // `play-option` mode (emitted per option by `combatHazardPermanentPlays`).
    if (action.optionId) {
      const option = getCardEffects(def).find(e => e.type === 'play-option' && e.id === action.optionId);
      if (option?.type === 'play-option' && option.apply.type === 'modify-current-strike-prowess') {
        logDetail(`Combat play-hazard: "${def.name}" option "${option.id}"`);
        workingCombat = applyCurrentStrikeModifier(workingCombat, def.name, option.apply.value ?? 0, option.apply.bodyModifier ?? 0);
      } else {
        logDetail(`Combat play-hazard: "${def.name}" has no combat option "${action.optionId}" — fizzle`);
      }
    }
    for (const eff of getOnEventEffects(def, 'self-enters-play-combat')) {
      if (eff.apply.type === 'modify-current-strike-prowess') {
        // Adjusts the current strike's prowess via
        // combat.strikeAssignments[i].strikeProwessBonus. The bonus is added
        // to the defender's effective prowess (a -1 to the attacker's strike
        // prowess is equivalent to +1 to the defender), so the data carries a
        // negative `value` and the reducer flips sign.
        workingCombat = applyCurrentStrikeModifier(workingCombat, def.name, eff.apply.value ?? 0, eff.apply.bodyModifier ?? 0);
      } else if (eff.apply.type === 'add-constraint' && eff.apply.constraint === 'company-stat-modifier') {
        // Words of Power and Terror (tw-115): "Modify the prowesses of all
        // characters in a company attacked by a Nazgûl by -1 until the end
        // of the turn." Bound to the defending company, not the one struck
        // character targeted for hazard-limit/window bookkeeping.
        const stat = eff.apply.stat;
        const value = eff.apply.value;
        const scope = parseConstraintScope(eff.apply.scope ?? 'turn', combat.companyId);
        if (stat && (stat === 'prowess' || stat === 'body') && typeof value === 'number' && scope) {
          logDetail(`Combat play-hazard: "${def.name}" adds company-stat-modifier ${stat} ${value > 0 ? '+' : ''}${value} to company ${combat.companyId as string} (scope ${eff.apply.scope ?? 'turn'})`);
          newState = addConstraint(newState, {
            source: handCard.instanceId,
            sourceDefinitionId: handCard.definitionId,
            scope,
            target: { kind: 'company', companyId: combat.companyId },
            kind: { type: 'company-stat-modifier', stat, value },
          });
        } else {
          logDetail(`Combat play-hazard: "${def.name}" add-constraint(company-stat-modifier) missing/unsupported stat, value, or scope — fizzle`);
        }
      } else if (eff.apply.type === 'force-body-check-on-strike-failure') {
        // Dragon's Blood (td-14): record the item-keyword modifiers on the
        // current strike so resolveStrikeCore can compute the forced
        // character body check once the strike's outcome (success/tie vs.
        // wound) is known.
        logDetail(`Combat play-hazard: "${def.name}" will force a body check on ${targetCharId as string} if this strike fails`);
        const itemModifiers = eff.apply.itemModifiers;
        const newAssignments = workingCombat.strikeAssignments.map((a, i) =>
          i === workingCombat.currentStrikeIndex
            ? { ...a, forcedBodyCheckOnFailureItemMods: itemModifiers }
            : a,
        );
        workingCombat = { ...workingCombat, strikeAssignments: newAssignments };
        // "Cannot be duplicated on a given character" — this short event
        // discards immediately rather than attaching, so track copies via an
        // attack-scoped `attack-card-played` marker on the character instead
        // of `targetChar.hazards` (see the per-character duplication-limit
        // check in `combatHazardPermanentPlays`, `legal-actions/combat.ts`).
        if (findDuplicationLimitEffect(def, 'character')) {
          newState = addConstraint(newState, {
            source: handCard.instanceId,
            sourceDefinitionId: handCard.definitionId,
            scope: { kind: 'attack' },
            target: { kind: 'character', characterId: targetCharId },
            kind: { type: 'attack-card-played' },
          });
        }
      } else if (eff.apply.type === 'attach-corruption-on-strike-wound') {
        // Wound of Long Burden (dm-102): record the pending reattachment so
        // `finalizeCombat` can splice the card back out of the hazard
        // player's discard pile onto `targetCharId` if this specific strike
        // wounds them; otherwise it stays discarded.
        logDetail(`Combat play-hazard: "${def.name}" will attach to ${targetCharId as string} if this strike wounds him`);
        workingCombat = {
          ...workingCombat,
          pendingCharacterCorruptionAttach: {
            sourceCardInstanceId: handCard.instanceId,
            sourceCardDefinitionId: handCard.definitionId,
            ownerPlayerIndex: hazardIndex,
            targetCharacterId: targetCharId,
          },
        };
      } else if (eff.apply.type === 'hold-creature-if-strike-not-defeated'
        || eff.apply.type === 'hold-creature-if-character-eliminated') {
        // Foes Shall Fall (dm-59) / Bring Our Curses Home (dm-48): the card
        // is attached above; once the attack ends `settlePendingHeldCreature`
        // (held-creature.ts) either discards it or places the attacking
        // creature's card off to the side with it — keyed on the struck
        // character's strike (dm-59) or on any character being eliminated by
        // the attack (dm-48).
        const creatureInstanceId = holdableAttackCreatureInstanceId(workingCombat);
        if (creatureInstanceId) {
          const byElimination = eff.apply.type === 'hold-creature-if-character-eliminated';
          logDetail(byElimination
            ? `Combat play-hazard: "${def.name}" will hold the attacking creature if any character is eliminated by the attack`
            : `Combat play-hazard: "${def.name}" will hold the attacking creature if the strike against ${targetCharId as string} is not defeated`);
          workingCombat = {
            ...workingCombat,
            pendingHeldCreature: {
              hostInstanceId: handCard.instanceId,
              targetCharacterId: targetCharId,
              strikeIndex: workingCombat.currentStrikeIndex,
              creatureInstanceId,
              ...(byElimination ? { condition: 'character-eliminated' as const } : {}),
            },
          };
        }
      } else if (eff.apply.type === 'force-attacker-kill-on-resolution') {
        // Fury of the Iron Crown (tw-492): schedule the forced kill /
        // named-card offer for `finalizeCombat` to apply once this attack
        // resolves (see combat-finalize.ts).
        logDetail(`Combat play-hazard: "${def.name}" schedules forced attacker kill on resolution (exclude race: ${eff.apply.excludeRace ?? 'none'}, offer: ${eff.apply.offerCardName ?? 'none'})`);
        workingCombat = {
          ...workingCombat,
          forcedCreatureKillOnResolution: {
            excludeRace: eff.apply.excludeRace,
            offerCardName: eff.apply.offerCardName,
          },
        };
      }
    }
    newState = { ...newState, combat: workingCombat };
  }

  return { state: newState };
}

/**
 * Left Behind (td-41): the attacking (hazard) player plays this short-event on a
 * non-Wizard character in the defending company while it is facing an attack of
 * five or more strikes. The card does not modify the current strike; instead it
 * schedules a {@link PostAttackEffect} with `leftBehindSplit: true` so that, at
 * combat finalization, the character is peeled off into a separate company (see
 * `applyPostAttackEffects`). The card itself is discarded; playing it counts
 * against the company's hazard limit (rule 8.12).
 *
 * Playability (attacker's window, resolve-strike phase, five-strike threshold,
 * non-Wizard target) is enforced by the legal-action emitter `leftBehindActions`
 * in `legal-actions/combat.ts`; this reducer trusts the action and focuses on
 * state transitions.
 */
function handleLeftBehindPlay(
  state: GameState,
  action: Extract<GameAction, { type: 'play-hazard' }>,
  combat: CombatState,
  handCard: import('../types/state.js').CardInstance,
  effect: import('../types/effects.js').LeftBehindSplitEffect,
): ReducerResult {
  const attackStrikes = combat.strikesPerAttack ?? combat.strikesTotal;
  if (attackStrikes < effect.minStrikes) {
    return { state, error: `Left Behind requires an attack of ${effect.minStrikes}+ strikes (this attack has ${attackStrikes})` };
  }

  const hazardIndex = getPlayerIndex(state, action.player);
  const hazardPlayer = state.players[hazardIndex];
  const defenderIndex = getPlayerIndex(state, combat.defendingPlayerId);
  const defenderPlayer = state.players[defenderIndex];

  const targetCharId = action.targetCharacterId;
  if (!targetCharId) return { state, error: 'targetCharacterId required for Left Behind' };
  const targetChar = defenderPlayer.characters[targetCharId];
  if (!targetChar) return { state, error: 'Left Behind target not in defending player' };
  const targetDef = defById(state, targetChar.definitionId);
  if (!targetDef || !isCharacterCard(targetDef)) return { state, error: 'Left Behind target is not a character' };
  if (targetDef.race === Race.Wizard) return { state, error: 'Left Behind cannot target a Wizard' };
  // The target must belong to the company under attack.
  const defendingCompany = defenderPlayer.companies.find(c => c.id === combat.companyId);
  if (!defendingCompany || !defendingCompany.characters.includes(targetCharId)) {
    return { state, error: 'Left Behind target is not in the company facing the attack' };
  }

  // Remove the card from hand and discard it (a short-event resolves and is spent).
  const newHand = removeById(hazardPlayer.hand, handCard.instanceId);
  let newState: GameState = updatePlayer(state, hazardIndex, p => ({
    ...p,
    hand: newHand,
    discardPile: [...p.discardPile, handCard],
  }));

  // Rule 8.12: hazard actions during a strike sequence in the opponent's M/H
  // phase count against the company's hazard limit.
  if (newState.phaseState.phase === Phase.MovementHazard) {
    const charge = chargeHazardLimit(state, newState.phaseState, combat.companyId, 'Left Behind');
    if ('error' in charge) return { state, error: charge.error };
    logDetail(`Left Behind: counts against hazard limit (${charge.phaseState.hazardsPlayedThisCompany}/${charge.limit})`);
    newState = { ...newState, phaseState: charge.phaseState };
  }

  // Schedule the post-attack split. Guard against duplicates on the same target.
  const already = (combat.postAttackEffects ?? []).some(
    e => e.targetCharacterId === targetCharId && e.leftBehindSplit,
  );
  if (already) {
    logDetail(`Left Behind: ${targetDef.name} already scheduled to split — no-op`);
    return { state: newState };
  }
  logDetail(`Left Behind: scheduling ${targetDef.name} to split off into a separate company following the attack`);
  newState = {
    ...newState,
    combat: {
      ...combat,
      postAttackEffects: [
        ...(combat.postAttackEffects ?? []),
        { targetCharacterId: targetCharId, leftBehindSplit: true },
      ],
    },
  };
  return { state: newState };
}

// ---- Prisoner-taking helpers (Rule 8.35) ----

/**
 * Search `hazards` for a hazard card that carries a `take-prisoner` effect.
 * Returns the host card instance and the effect, or null if not found.
 */
export function findTakePrisonerHazard(
  state: GameState,
  _defPlayerIndex: number,
  hazards: readonly import('../types/state-cards.js').CardInPlay[],
): { hostCard: import('../types/state-cards.js').CardInstance; effect: TakePrisonerEffect } | null {
  for (const h of hazards) {
    const def = defById(state, h.definitionId);
    const eff = findCardEffect(def, 'take-prisoner');
    if (eff) return { hostCard: toCardInstance(h), effect: eff };
  }
  return null;
}

/**
 * Apply the prisoner-taking outcome for a character (CoE rule 8.35):
 *
 * 1. Draw the rescue site card from the hazard player's location deck
 *    (first matching site type found).
 * 2. Discard all non-ring items from the prisoner immediately.
 * 3. Revert followers to general influence (mind subtraction deferred
 *    to the next org phase — tracked by the constraint).
 * 4. Add `character-is-prisoner` active constraint on the character.
 * 5. Add the HazardHost record to `state.hazardHosts`.
 * 6. Remove the host card from the character's `hazards` list
 *    (it now lives in the HazardHost record).
 */
/**
 * Bind a defeated character as a prisoner (CoE 8.35): discard its non-ring
 * items (or, when `discardRings` is set, *all* its items — Spells of the
 * Barrow-wights dm-90 overrides the default rule that lets a prisoner keep
 * its rings) and all of its allies (CoE 3.III.3), revert its followers (and
 * itself) to general influence, remove it from its company (it is held off to
 * the side at the rescue site), add a
 * `character-is-prisoner` constraint pointing at `hostCard`, and append a
 * {@link HazardHost} record. Shared by the location-deck rescue-site path
 * ({@link applyTakePrisoner}) and the Troll-purse at-site path
 * ({@link applyTakePrisonerAtSite}); `removeHostFromHazards` strips the host
 * from the prisoner's hazards when the host moves into the HazardHost record
 * (the at-site host stays in cardsInPlay instead).
 */
function bindPrisoner(
  state: GameState,
  defPlayerIndex: number,
  charInstanceId: CardInstanceId,
  charData: CharacterInPlay,
  hostCard: import('../types/state-cards.js').CardInstance,
  rescueSiteCard: import('../types/state-cards.js').CardInstance,
  ownedBy: import('../types/common.js').PlayerId,
  removeHostFromHazards: boolean,
  logPrefix: string,
  discardRings = false,
): GameState {
  // A "ring" is any card carrying the `ring` keyword or the `gold-ring`
  // subtype (the MECCG definition of a ring; mirrors `isRing` in
  // `chain-reducer.ts`'s force-discard matcher).
  const retainedItems = discardRings ? [] : charData.items.filter(item => {
    const itemDef = defById(state, item.definitionId);
    if (!itemDef) return false;
    const keywords: readonly string[] = 'keywords' in itemDef ? (itemDef as { keywords?: readonly string[] }).keywords ?? [] : [];
    const subtype = 'subtype' in itemDef ? (itemDef as { subtype?: string }).subtype : undefined;
    return keywords.includes('ring') || subtype === 'gold-ring';
  });
  const discardedItems = charData.items.filter(item => !retainedItems.includes(item));
  if (discardedItems.length > 0) {
    logDetail(`${logPrefix}: discarding ${discardedItems.length} non-ring item(s) from prisoner ${charInstanceId as string}`);
  }
  // CoE 3.III.3: "Any other non-ring cards on the character taken prisoner
  // are immediately discarded" — this includes the allies it controls (allies
  // themselves cannot be taken prisoner, CoE 3.III.9), so they must not stay
  // in play scoring marshalling points while their controller is held.
  const discardedAllies = charData.allies;
  if (discardedAllies.length > 0) {
    logDetail(`${logPrefix}: discarding ${discardedAllies.length} ally(ies) from prisoner ${charInstanceId as string}`);
  }
  const followerIds = charData.followers;
  // If the prisoner was itself a direct-influence follower, its former
  // controller must stop paying for it — every other revert-to-general path
  // (handleMoveToInfluence, combat-strike elimination, press-gang) prunes the
  // controller's `followers` list, and directInfluenceLedger charges DI for
  // every id in that list regardless of the follower's own controlledBy. Left
  // stale, the controller pays the prisoner's mind in DI for the rest of the
  // game and is double-charged once the prisoner is rescued (its mind then
  // also counts against general influence).
  const formerControllerId = charData.controlledBy !== 'general' ? charData.controlledBy : null;
  const newCharData = {
    ...charData,
    items: retainedItems,
    allies: [],
    ...(removeHostFromHazards ? { hazards: charData.hazards.filter(h => h.instanceId !== hostCard.instanceId) } : {}),
    controlledBy: 'general' as const,
  };
  let newState = updatePlayer(state, defPlayerIndex, p => {
    const updatedChars: Record<CardInstanceId, CharacterInPlay> = { ...p.characters };
    updatedChars[charInstanceId] = newCharData;
    if (formerControllerId) {
      const controller = updatedChars[formerControllerId];
      if (controller) {
        updatedChars[formerControllerId] = { ...controller, followers: controller.followers.filter(id => id !== charInstanceId) };
      }
    }
    for (const followerId of followerIds) {
      const follower = updatedChars[followerId];
      if (follower && follower.controlledBy === charInstanceId) {
        // Prisoner-taking happens during combat, outside the controlling
        // player's organization phase — defer the freed follower's mind
        // subtraction from general influence (CoE rule 3.13).
        updatedChars[followerId] = { ...follower, controlledBy: 'general', influenceUnsubtracted: true, ...ringwraithReclaimMark(state, follower) };
      }
    }
    // A prisoner is held off to the side at the rescue site (CoE 3.III.1), not
    // with its former company: drop it from every company so it no longer
    // moves, faces strikes or counts toward company size. The card itself stays
    // in `characters`. An emptied company is pruned when the combat completes,
    // as for a character eliminated mid-combat.
    const companies = p.companies.map(c => (c.characters.includes(charInstanceId)
      ? { ...c, characters: c.characters.filter(id => id !== charInstanceId) }
      : c));
    return { ...p, characters: updatedChars, companies, discardPile: [...p.discardPile, ...discardedItems.map(i => toCardInstance(i)), ...discardedAllies.map(a => toCardInstance(a))] };
  });
  newState = addConstraint(newState, {
    source: hostCard.instanceId,
    sourceDefinitionId: hostCard.definitionId,
    scope: { kind: 'until-cleared' },
    target: { kind: 'character', characterId: charInstanceId },
    kind: { type: 'character-is-prisoner', hostInstanceId: hostCard.instanceId },
  });
  const newHost: HazardHost = { hostCard, rescueSiteCard, prisoners: [charInstanceId], ownedBy };
  return { ...newState, hazardHosts: [...newState.hazardHosts, newHost] };
}

export function applyTakePrisoner(
  state: GameState,
  defPlayerIndex: number,
  charInstanceId: CardInstanceId,
  takePrisonerResult: { hostCard: import('../types/state-cards.js').CardInstance; effect: TakePrisonerEffect },
): GameState {
  const { hostCard, effect } = takePrisonerResult;
  const hazardPlayerIndex = 1 - defPlayerIndex;
  const hazardPlayer = state.players[hazardPlayerIndex];

  // Find the rescue site card in the hazard player's location deck.
  const rescueSiteIdx = hazardPlayer.siteDeck.findIndex(site => {
    const siteDef = defById(state, site.definitionId);
    if (!siteDef || !('siteType' in siteDef)) return false;
    return effect.rescueSiteTypes.includes((siteDef as { siteType: string }).siteType);
  });
  if (rescueSiteIdx === -1) {
    // No rescue site available — this shouldn't happen if legal-action checks passed,
    // but handle gracefully by skipping prisoner-taking.
    logDetail(`take-prisoner: no rescue site found in hazard player's location deck — skipping`);
    return state;
  }

  const rescueSiteCard = hazardPlayer.siteDeck[rescueSiteIdx];
  logDetail(`take-prisoner: rescue site is ${rescueSiteCard.definitionId as string} (drawn from hazard player's location deck)`);

  // Remove rescue site from hazard player's location deck.
  const newHazardSiteDeck = [
    ...hazardPlayer.siteDeck.slice(0, rescueSiteIdx),
    ...hazardPlayer.siteDeck.slice(rescueSiteIdx + 1),
  ];

  const defPlayer = state.players[defPlayerIndex];
  const charData = defPlayer.characters[charInstanceId];
  if (!charData) return state;

  let newState = bindPrisoner(
    state, defPlayerIndex, charInstanceId, charData,
    hostCard, toCardInstance(rescueSiteCard), hazardPlayer.id, true, 'take-prisoner',
    effect.discardRings === true,
  );
  // Remove the rescue site from the hazard player's location deck.
  newState = updatePlayer(newState, hazardPlayerIndex, p => ({ ...p, siteDeck: newHazardSiteDeck }));

  logDetail(`take-prisoner: ${charInstanceId as string} is now a prisoner of ${hostCard.instanceId as string} at rescue site ${rescueSiteCard.definitionId as string}`);
  return newState;
}

/**
 * Apply the prisoner-taking outcome for a Troll-purse (dm-95) re-faced strike.
 *
 * Unlike {@link applyTakePrisoner}, the rescue site is the bound site itself
 * (the prisoner is "taken prisoner at the site") rather than a site drawn from
 * the hazard player's location deck, and the host card (Troll-purse) stays in
 * play attached to the site — it is a persistent trap that may take further
 * prisoners. As with the general prisoner rule (CoE 8.35) the prisoner's
 * non-ring items are discarded, followers revert to general influence, a
 * `character-is-prisoner` constraint is added, and a HazardHost record is
 * created so the prisoner is tracked (the rescue-attack equals the site's
 * automatic-attacks at the time of rescue).
 */
export function applyTakePrisonerAtSite(
  state: GameState,
  defPlayerIndex: number,
  charInstanceId: CardInstanceId,
  hostInstanceId: CardInstanceId,
  siteInstanceId: CardInstanceId,
): GameState {
  const hazardPlayerIndex = 1 - defPlayerIndex;
  const hazardPlayerState = state.players[hazardPlayerIndex];
  const defPlayer = state.players[defPlayerIndex];
  const charData = defPlayer.characters[charInstanceId];
  if (!charData) return state;

  // The host (Troll-purse) stays in the hazard player's cardsInPlay.
  const hostInPlay = hazardPlayerState.cardsInPlay.find(c => c.instanceId === hostInstanceId);
  if (!hostInPlay) {
    logDetail(`take-prisoner (Troll-purse): host ${hostInstanceId as string} not found in play — skipping`);
    return state;
  }
  const hostCard = toCardInstance(hostInPlay);

  // The rescue site is the bound site itself.
  const siteDefId = resolveInstanceId(state, siteInstanceId);
  if (!siteDefId) {
    logDetail(`take-prisoner (Troll-purse): site ${siteInstanceId as string} not resolvable — skipping`);
    return state;
  }
  const rescueSiteCard = { instanceId: siteInstanceId, definitionId: siteDefId };

  const newState = bindPrisoner(
    state, defPlayerIndex, charInstanceId, charData,
    hostCard, rescueSiteCard, hazardPlayerState.id, false, 'take-prisoner (Troll-purse)',
  );

  logDetail(`take-prisoner (Troll-purse): ${charInstanceId as string} is now a prisoner at site ${siteDefId as string}`);
  return newState;
}

/**
 * Apply the prisoner-taking outcome of a To Get You Away (dm-92) agent attack:
 * "the character is taken prisoner at one of the agent's home sites
 * (attacker's choice, regardless of site's location) and the agent returns to
 * the same site."
 *
 * The prison site was declared with the play (`prisonSiteInstanceId`): either
 * the agent's own site card (its site is already that home site — the agent
 * stays put) or a home-site card from the hazard player's location deck, in
 * which case the agent moves there (its previous site cards return to the
 * location deck). The card leaves the general play area and becomes the
 * prisoner's hazard host, carrying the capture-time rescue-attack (race of
 * the agent). Shares {@link bindPrisoner} with the other capture paths.
 */
export function applyTakePrisonerAtAgentHome(
  state: GameState,
  defPlayerIndex: number,
  charInstanceId: CardInstanceId,
  capture: NonNullable<CombatState['agentPrisoner']>,
): GameState {
  const hazardPlayerIndex = 1 - defPlayerIndex;
  const hazardPlayer = state.players[hazardPlayerIndex];
  const hostInPlay = hazardPlayer.cardsInPlay.find(c => c.instanceId === capture.hostInstanceId);
  if (!hostInPlay) {
    logDetail(`take-prisoner (agent home): host ${capture.hostInstanceId as string} no longer in play — skipping`);
    return state;
  }
  const agent = hazardPlayer.agents.find(a => a.character.instanceId === capture.agentInstanceId);
  const agentSite = agent?.siteStack[agent.siteStack.length - 1];

  let newState = state;
  let rescueSiteCard: import('../types/state-cards.js').CardInstance;
  if (agentSite?.instanceId === capture.prisonSiteInstanceId) {
    rescueSiteCard = { instanceId: agentSite.instanceId, definitionId: agentSite.definitionId };
    logDetail(`take-prisoner (agent home): agent already at its home site ${agentSite.definitionId as string} — stays there`);
  } else {
    const deckSite = findById(hazardPlayer.siteDeck, capture.prisonSiteInstanceId);
    if (!deckSite) {
      logDetail(`take-prisoner (agent home): prison site ${capture.prisonSiteInstanceId as string} not available — skipping`);
      return state;
    }
    rescueSiteCard = toCardInstance(deckSite);
    logDetail(`take-prisoner (agent home): agent returns to its home site ${deckSite.definitionId as string}`);
    newState = updatePlayer(newState, hazardPlayerIndex, p => ({
      ...p,
      siteDeck: [...removeById(p.siteDeck, deckSite.instanceId), ...(agent?.siteStack ?? [])],
      agents: p.agents.map(a => a.character.instanceId === capture.agentInstanceId
        ? { ...a, siteStack: [{ instanceId: deckSite.instanceId, definitionId: deckSite.definitionId, status: CardStatus.Untapped }] }
        : a),
    }));
  }

  newState = updatePlayer(newState, hazardPlayerIndex, p => ({
    ...p,
    cardsInPlay: p.cardsInPlay.filter(c => c.instanceId !== capture.hostInstanceId),
  }));
  const charData = newState.players[defPlayerIndex].characters[charInstanceId];
  if (!charData) return state;
  newState = bindPrisoner(
    newState, defPlayerIndex, charInstanceId, charData,
    toCardInstance(hostInPlay), rescueSiteCard, hazardPlayer.id, false, 'take-prisoner (agent home)',
  );
  newState = {
    ...newState,
    hazardHosts: newState.hazardHosts.map(h => h.hostCard.instanceId === capture.hostInstanceId
      ? { ...h, rescueAttacks: capture.rescueAttacks }
      : h),
  };
  logDetail(`take-prisoner (agent home): ${charInstanceId as string} is now a prisoner at ${rescueSiteCard.definitionId as string}`);
  return newState;
}

/**
 * Post-reduce sweep: when a To Get You Away (dm-92) agent attack ends (by any
 * teardown path — strikes resolved, attack canceled) without taking a
 * prisoner, the permanent-event that granted it is still in its player's
 * `cardsInPlay` with nothing to hold: discard it. Same prev/next `combat`
 * diff as the after-attack play window.
 */
export function sweepUnusedAgentPrisonerHost(prev: GameState, next: GameState): GameState {
  const capture = prev.combat?.agentPrisoner;
  if (!capture) return next;
  if (next.combat?.agentPrisoner?.hostInstanceId === capture.hostInstanceId) return next;
  const ownerIdx = next.players.findIndex(p => p.cardsInPlay.some(c => c.instanceId === capture.hostInstanceId));
  if (ownerIdx === -1) return next;
  logDetail(`take-prisoner (agent home): attack ended without a capture — discarding ${capture.hostInstanceId as string}`);
  return updatePlayer(next, ownerIdx, p => {
    const host = p.cardsInPlay.find(c => c.instanceId === capture.hostInstanceId)!;
    return {
      ...p,
      cardsInPlay: p.cardsInPlay.filter(c => c.instanceId !== capture.hostInstanceId),
      discardPile: [...p.discardPile, toCardInstance(host)],
    };
  });
}
