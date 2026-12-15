/**
 * @module legal-actions/item-draft
 *
 * Legal actions during the item draft phase. Each player assigns their
 * starting minor items to any character in their starting company.
 */

import type { GameState, PlayerId, EvaluatedAction } from '../../index.js';
import { ITEM_DRAFT_RULES, MAX_STARTING_ITEMS } from '../../rules/definitions/item-draft.js';
import { evaluateAction } from '../../rules/evaluator.js';
import { setupStepContext } from '../../state-utils.js';
import { isCharacterCard, isItemCard } from '../../types/cards.js';
import { SetupStep } from '../../types/state-phases.js';
import { hasPlayFlag } from '../../effects/play-flags.js';
import { hasCharacterPlayTargetEffect, matchesCharacterPlayTarget } from '../../stage-resource-characters.js';
import { logDetail } from './log.js';
import { defById, countStartingMinorItems, hasAgentSummonsEffect, isAgentCharacter, hasUnassignedMandatoryStageResource, findDuplicationLimitEffect, getCardEffects } from '../reducer-utils.js';
import { viableAction, passAction } from './evaluated.js';

export function itemDraftActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const ctx = setupStepContext(state, playerId, SetupStep.ItemDraft);
  if (!ctx) return [];
  const { step: setupStep, playerIndex } = ctx;
  const itemDraft = setupStep.itemDraftState[playerIndex];

  if (itemDraft.done) {
    logDetail(`Player already finished item assignment`);
    return [];
  }

  const player = state.players[playerIndex];
  const allCharIds = player.companies.flatMap(c => c.characters);
  // Only true minor items count toward the two-item budget; Stage resources
  // placed with a character (e.g. Thrall of the Voice) do not (CoE 1.7.F1 /
  // 1.9.F4 — see countStartingMinorItems).
  const assignedCount = countStartingMinorItems(state, player);
  logDetail(`${itemDraft.unassignedItems.length} unassigned item(s), ${assignedCount}/${MAX_STARTING_ITEMS} minor item(s) assigned, ${allCharIds.length} character(s) available`);

  const evaluated: EvaluatedAction[] = [];
  if (allCharIds.length === 0) {
    // No characters were drafted (both players may legally stop the draft
    // immediately) — items cannot be assigned, but the player must still be
    // able to pass so the setup can proceed.
    logDetail('No characters in starting companies — only pass is available');
    return [passAction(playerId)];
  }

  // Emit non-viable entries for already-assigned items (on characters)
  for (const char of Object.values(player.characters)) {
    for (const item of char.items) {
      const def = defById(state, item.definitionId);
      if (!def) continue;
      const action = { type: 'assign-starting-item' as const, player: playerId, itemDefId: item.definitionId, characterInstanceId: char.instanceId };
      evaluated.push({ action, viable: false, reason: `${def.name} is already assigned` });
      logDetail(`${def.name}: already assigned`);
    }
  }

  // Unassigned items: evaluate each through the rules engine
  const seenDefIds = new Set<string>();
  for (const itemCard of itemDraft.unassignedItems) {
    const defId = itemCard.definitionId;
    if (seenDefIds.has(defId as string)) {
      logDetail(`Skipping duplicate item instance ${itemCard.instanceId as string} (defId ${defId as string} already offered)`);
      continue;
    }
    seenDefIds.add(defId as string);
    const itemDef = defById(state, defId);
    const itemName = itemDef ? itemDef.name : defId as string;
    const isItem = isItemCard(itemDef);

    // A deferred Stage resource with a mandatory `play-target: character`
    // effect (Gandalf's Friend wh-98, Squire of the Hunt wh-95, etc. — see
    // applyDraftResults) has no rules-mandated "best" character, so the player
    // chooses which drafted character it attaches to, same as a minor item —
    // but only among characters it may actually target, and it never counts
    // against the two-minor-item budget or the item-only draft rules (it
    // isn't a minor item at all).
    if (!isItem) {
      const eligibleCharIds = allCharIds.filter(charId => {
        const charDef = defById(state, player.characters[charId]?.definitionId);
        return isCharacterCard(charDef) && matchesCharacterPlayTarget(charDef, itemDef);
      });
      logDetail(`Stage resource '${itemName}' can be assigned to ${eligibleCharIds.length}/${allCharIds.length} character(s) (CoE 1.9.F4)`);
      for (const charId of eligibleCharIds) {
        evaluated.push(viableAction({ type: 'assign-starting-item', player: playerId, itemDefId: defId, characterInstanceId: charId }));
      }
      continue;
    }

    const isHoard = isItem && (itemDef.keywords ?? []).includes('hoard');
    const noStartingCompany = isItemCard(itemDef) && hasPlayFlag(itemDef, 'no-starting-company');
    const context = {
      card: {
        name: itemName,
        isItem,
        unique: isItem ? itemDef.unique : false,
        isHoard,
        noStartingCompany,
      },
      ctx: {
        assignedCount,
        maxStartingItems: MAX_STARTING_ITEMS,
      },
    };

    // Evaluate against first character to get viability; if non-viable, emit one rejected entry
    const probeAction = { type: 'assign-starting-item' as const, player: playerId, itemDefId: defId, characterInstanceId: allCharIds[0] };
    const result = evaluateAction(probeAction, ITEM_DRAFT_RULES, context);

    if (!result.viable) {
      logDetail(`${itemName}: ${result.reason}`);
      evaluated.push(result);
      continue;
    }

    // "Playable only on an Orc or Troll" (Goblin Earth-plumb as-125) holds for
    // starting items too.
    const allowedCharIds = hasCharacterPlayTargetEffect(itemDef)
      ? allCharIds.filter(charId => {
        const charDef = defById(state, player.characters[charId]?.definitionId);
        return isCharacterCard(charDef) && matchesCharacterPlayTarget(charDef, itemDef);
      })
      : allCharIds;

    // "Cannot be duplicated on a given character" (Blazon of the Eye le-302):
    // a character already carrying a copy may not receive another one, even
    // during the starting item draft.
    const charDupLimit = findDuplicationLimitEffect(itemDef, 'character');
    const eligibleCharIds = charDupLimit
      ? allowedCharIds.filter(charId => {
        const copiesOnChar = (player.characters[charId]?.items ?? []).filter(i => i.definitionId === defId).length;
        if (copiesOnChar >= charDupLimit.max) {
          logDetail(`${itemName}: cannot be duplicated on character ${String(charId)} (${copiesOnChar} already attached)`);
          return false;
        }
        return true;
      })
      : allowedCharIds;

    logDetail(`Item '${itemName}' can be assigned to ${eligibleCharIds.length}/${allCharIds.length} character(s)`);
    for (const charId of eligibleCharIds) {
      evaluated.push(viableAction({ type: 'assign-starting-item', player: playerId, itemDefId: defId, characterInstanceId: charId }));
    }
  }

  // Offer starting-company-event placements. Cards "played with a starting
  // company in lieu of a minor item" normally sit in the play deck (Open to the
  // Summons wh-46, Orders from Lugbúrz as-94). Balrog-specific ones (Gangways
  // over the Fire ba-60, Orders from the Great Demon ba-70) are resource-events
  // with the `starting-item` keyword, so any left in the starting-company pool
  // are sunk to the sideboard during setup — scan there as well so they are
  // still offered rather than vanishing from the starting company.
  if (assignedCount < MAX_STARTING_ITEMS) {
    const seenEventDefIds = new Set<string>();
    for (const deckCard of [...player.playDeck, ...player.sideboard]) {
      const defId = deckCard.definitionId;
      if (seenEventDefIds.has(defId as string)) continue;
      const def = defById(state, defId);
      const isItem = isItemCard(def);
      const effects = isItem ? [] : getCardEffects(def);
      if (!effects.some(e => e.type === 'starting-company-placement')) continue;
      seenEventDefIds.add(defId as string);
      // Recruitment vehicle (Thrall of the Voice, wh-82) is "placed with a
      // character": offer one placement per character in the starting company,
      // so it attaches to that character and reduces its mind. Open to the
      // Summons (wh-46) is an agent-summons vehicle — it may only be placed with
      // an agent character ("place this card with the agent").
      const isRecruitmentVehicle = effects.some(e => e.type === 'recruitment-vehicle');
      const agentOnly = hasAgentSummonsEffect(def);
      // "Cannot be duplicated on a given character" (Open to the Summons
      // wh-46): a second copy may still be placed with the *company* (e.g. an
      // undrafted deck copy offered in lieu of a minor item — see below), but
      // never on a character that already carries one — regardless of whether
      // that first copy landed via the automatic draft-finalize pairing
      // (resolveThrallCharacterPairings) or an earlier place-starting-company-event.
      const charDupLimit = findDuplicationLimitEffect(def, 'character');
      for (const company of player.companies) {
        // Skip if already placed on this company
        const alreadyOnCompany = player.cardsInPlay.some(
          c => c.companyId === company.id && c.definitionId === defId,
        );
        if (alreadyOnCompany) continue;
        if (isRecruitmentVehicle) {
          const eligibleChars = company.characters.filter(charId => {
            if (agentOnly && !isAgentCharacter(defById(state, player.characters[charId]?.definitionId))) return false;
            if (charDupLimit) {
              const copiesOnChar = (player.characters[charId]?.items ?? []).filter(i => i.definitionId === defId).length;
              if (copiesOnChar >= charDupLimit.max) {
                logDetail(`${def?.name ?? defId as string}: cannot be duplicated on character ${String(charId)} (${copiesOnChar} already attached)`);
                return false;
              }
            }
            return true;
          });
          for (const charId of eligibleChars) {
            evaluated.push(viableAction({ type: 'place-starting-company-event', player: playerId, cardDefId: defId, companyId: company.id, targetCharacterInstanceId: charId }));
          }
          logDetail(`Recruitment vehicle '${def?.name ?? defId as string}' offered for ${eligibleChars.length} character(s) in company ${company.id as string}${agentOnly ? ' (agents only)' : ''}`);
        } else {
          evaluated.push(viableAction({ type: 'place-starting-company-event', player: playerId, cardDefId: defId, companyId: company.id }));
          logDetail(`Starting company event '${def?.name ?? defId as string}' offered for company ${company.id as string}`);
        }
      }
    }
  }

  // Pass — unless a mandatory Stage resource (CoE 1.9.F4) is still unassigned
  // and has a legal character to land on; passing must not be allowed to
  // discard it the way it discards leftover optional minor items.
  if (hasUnassignedMandatoryStageResource(state, player, itemDraft)) {
    logDetail('Pass withheld — a mandatory Stage resource still needs a character (CoE 1.9.F4)');
  } else {
    evaluated.push(passAction(playerId));
  }

  return evaluated;
}
