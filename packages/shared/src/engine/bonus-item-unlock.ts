/**
 * @module bonus-item-unlock
 *
 * Resolves the `bonus-item-unlocked` card effect ({@link BonusItemUnlockedEffect}):
 * cards that make an item playable at the active site that the site (or the
 * item's own text) would not otherwise allow — Saruman's Machinery (wh-120),
 * War-forges (wh-83), Thing Stolen (le-243) and both Hermit's Hills (dm-32,
 * le-382). The effect is declared on the granting card, but the unlock itself
 * lives in state as a constraint or a site-phase flag (the granting card may
 * already be in the discard pile, as Thing Stolen is), so the declarations are
 * collected once from the card pool and each one's `unlockedBy` marker is
 * checked against the current state.
 *
 * Shared by the legal-action layer (`legal-actions/site.ts`, which offers the
 * play) and the reducer (`reducer-site.ts`, which records a once-per-site-phase
 * bonus play and leaves the site untapped).
 */

import type { GameState } from '../index.js';
import type { CardDefinition } from '../types/cards.js';
import type { CardDefinitionId, CompanyId, PlayerId } from '../types/common.js';
import type { BonusItemUnlockedEffect } from '../types/effects.js';
import type { SitePhaseState } from '../types/state-phases.js';
import { getCardEffects, hasSiteFlagForPlayer, matchesDefinition } from './reducer-utils.js';

/** A `bonus-item-unlocked` declaration together with the name of the card declaring it. */
export interface BonusItemUnlock {
  /** The declared effect. */
  readonly effect: BonusItemUnlockedEffect;
  /** Name of the declaring card, for logging. */
  readonly sourceName: string;
}

const declarationsByPool = new WeakMap<object, readonly BonusItemUnlock[]>();

/** Every `bonus-item-unlocked` declaration in the card pool (cached per pool object). */
function declaredUnlocks(state: GameState): readonly BonusItemUnlock[] {
  const cached = declarationsByPool.get(state.cardPool);
  if (cached) return cached;
  const found: BonusItemUnlock[] = [];
  for (const def of Object.values(state.cardPool)) {
    for (const effect of getCardEffects(def)) {
      if (effect.type === 'bonus-item-unlocked') found.push({ effect, sourceName: def.name });
    }
  }
  declarationsByPool.set(state.cardPool, found);
  return found;
}

/**
 * The bonus-item unlocks currently open for `companyId` (owned by `playerId`)
 * at the site `siteDefId` during the site phase `siteState`: the unlock's
 * marker is present and its once-per-site-phase allowance (if any) is not yet
 * spent. Callers narrow the result per item with {@link unlocksForItem}.
 */
export function openBonusItemUnlocks(
  state: GameState,
  siteState: SitePhaseState,
  siteDefId: CardDefinitionId | undefined,
  companyId: CompanyId,
  playerId: PlayerId,
): readonly BonusItemUnlock[] {
  return declaredUnlocks(state).filter(({ effect }) => {
    if (effect.oncePerSitePhase && siteState[effect.oncePerSitePhase] === true) return false;
    const by = effect.unlockedBy;
    if ('sitePhaseFlag' in by) return siteState[by.sitePhaseFlag] === true;
    if (by.constraint === 'technology-item-unlocked' || by.constraint === 'war-forges-item-unlocked') {
      return hasSiteFlagForPlayer(state.activeConstraints, by.constraint, siteDefId, playerId);
    }
    return state.activeConstraints.some(
      c => c.kind.type === by.constraint && c.target.kind === 'company' && c.target.companyId === companyId,
    );
  });
}

/** The open unlocks (from {@link openBonusItemUnlocks}) whose `itemFilter` matches `itemDef`. */
export function unlocksForItem(unlocks: readonly BonusItemUnlock[], itemDef: CardDefinition): readonly BonusItemUnlock[] {
  return unlocks.filter(u => matchesDefinition(itemDef, u.effect.itemFilter));
}
