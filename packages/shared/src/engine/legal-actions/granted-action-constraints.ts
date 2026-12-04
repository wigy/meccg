/**
 * @module legal-actions/granted-action-constraints
 *
 * Emits `activate-granted-action` actions for every active
 * `granted-action` constraint in the given phase/window. The per-card
 * `grant-action` effects produce their actions through
 * {@link grantedActionActivations}; this module handles the parallel
 * path for actions granted *by a constraint* — Great Ship's
 * cancel-chain-entry, River's cancel-constraint, and any future card
 * whose effect is "while this constraint is in play, the bearer
 * company may tap a qualifying character to do X".
 */

import type {
  GameState,
  PlayerId,
  EvaluatedAction,
  Company,
  ActiveConstraint,
  CardInstanceId,
} from '../../index.js';
import { cardStatusToName } from '../../types/common.js';
import { matchesCondition } from '../../effects/condition-matcher.js';
import { logDetail } from './log.js';
import { isCharacterCard } from '../../types/cards.js';
import { canPayCost } from '../cost-evaluator.js';
import { cardName, playerById, defById, isCardNameEffectCanceled } from '../reducer-utils.js';
import { grantedAction } from './granted-action-emit.js';
import { enumerateGrantActionTargets } from './organization.js';

/**
 * Iterate every active `granted-action` constraint whose `phase` /
 * `window` match the given keys and which targets `company`. For each
 * qualifying constraint, evaluate the `when` condition per
 * untapped character in the company against a context containing
 * `actor` plus the caller-supplied `contextExtras`. Emit one
 * `activate-granted-action` per eligible (character, constraint) pair.
 */
export function emitGrantedActionConstraintActions(
  state: GameState,
  playerId: PlayerId,
  company: Company,
  phaseKey: string,
  windowKey: string | undefined,
  contextExtras: Record<string, unknown>,
): EvaluatedAction[] {
  const actions: EvaluatedAction[] = [];

  const matchingConstraints: ActiveConstraint[] = state.activeConstraints.filter(c => {
    if (c.kind.type !== 'granted-action') return false;
    // A constraint's phase gates where it fires. When absent, it's
    // eligible in any phase the emitter is invoked from (River).
    if (c.kind.phase !== undefined && c.kind.phase !== phaseKey) return false;
    if (windowKey !== undefined && c.kind.window !== undefined && c.kind.window !== windowKey) return false;
    if (c.target.kind !== 'company' || c.target.companyId !== company.id) return false;
    // "Cancels the effects of Great Ship" (The Reach of Ulmo dm-82): an
    // in-play `cancel-card-effects` naming the granting card suppresses the
    // grant — the same suppression `applyOneConstraint` applies to every
    // other constraint kind.
    if (isCardNameEffectCanceled(state, defById(state, c.sourceDefinitionId)?.name)) {
      logDetail(`granted-action "${c.kind.action}" from "${cardName(state, c.sourceDefinitionId, '?')}" suppressed by cancel-card-effects`);
      return false;
    }
    return true;
  });

  if (matchingConstraints.length === 0) return actions;

  const player = playerById(state, playerId);
  if (!player) return actions;

  for (const constraint of matchingConstraints) {
    if (constraint.kind.type !== 'granted-action') continue;
    const kind = constraint.kind;
    const sourceName = cardName(state, constraint.sourceDefinitionId, '?');

    // `discard: "named-card"` costs (Fifteen Birds in Five Firtrees dm-129:
    // "or you discard Eagle-mounts from your hand") aren't tied to any
    // character — `canPayCost` only gates on tap status, so check hand
    // presence once per constraint here before offering it to anyone.
    if (kind.cost.discard === 'named-card') {
      const hasCard = player.hand.some(c => cardName(state, c.definitionId, '') === kind.cost.discardCardName);
      if (!hasCard) {
        logDetail(`granted-action "${kind.action}" on ${sourceName}: no "${kind.cost.discardCardName ?? '?'}" in hand — not offered`);
        continue;
      }
    }

    for (const charInstId of company.characters) {
      const charId: CardInstanceId = charInstId;
      const char = player.characters[charId];
      if (!char) continue;

      if (!canPayCost(kind.cost, char)) continue;

      const charDef = defById(state, char.definitionId);
      const actorContext: Record<string, unknown> = {
        status: cardStatusToName(char.status),
        name: charDef && isCharacterCard(charDef) ? charDef.name : '',
        race: charDef && isCharacterCard(charDef) ? charDef.race : '',
        skills: charDef && isCharacterCard(charDef) ? charDef.skills : [],
      };

      const ctx: Record<string, unknown> = {
        actor: actorContext,
        ...contextExtras,
      };

      if (kind.when && !matchesCondition(kind.when, ctx)) {
        logDetail(`granted-action "${kind.action}" on ${sourceName}: when condition failed for ${charDef?.name ?? '?'}`);
        continue;
      }

      // Target-enumeration descriptor (Warm Now Be Heart and Limb td-163:
      // "each sage in company that taps may heal one character"): emit one
      // activation per (actor, candidate) pair instead of a single untargeted
      // activation. Candidates are recomputed live off the current state on
      // every call, so a character healed by an earlier-resolving sibling
      // activation (within the same legal-action computation cycle, i.e. after
      // its own dispatch) naturally drops out of later candidates' lists —
      // there is no separate snapshot to go stale.
      if (kind.targets) {
        const candidates = enumerateGrantActionTargets(state, player, charId, kind.targets);
        if (candidates.length === 0) {
          logDetail(`granted-action "${kind.action}" on ${sourceName}: no eligible target for ${charDef?.name ?? '?'}`);
          continue;
        }
        for (const candidate of candidates) {
          const candidateDef = defById(state, candidate.definitionId);
          logDetail(`granted-action "${kind.action}" available: ${charDef?.name ?? '?'} → ${candidateDef?.name ?? '?'} (source: ${sourceName})`);
          actions.push(grantedAction(
            playerId,
            charId,
            { instanceId: constraint.source, definitionId: constraint.sourceDefinitionId },
            kind.action,
            0,
            { targetCardId: candidate.instanceId },
          ));
        }
        continue;
      }

      logDetail(`granted-action "${kind.action}" available: ${charDef?.name ?? '?'} (source: ${sourceName})`);
      actions.push(grantedAction(
        playerId,
        charId,
        { instanceId: constraint.source, definitionId: constraint.sourceDefinitionId },
        kind.action,
        0,
      ));
    }
  }

  return actions;
}
