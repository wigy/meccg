/**
 * @module engine/ally-stats
 *
 * Effective-stat helpers for allies. Most allies derive their mind, prowess,
 * and body from their card definition (an {@link AllyCard}). A few allies are
 * created by an effect rather than played as ally cards — most notably a hazard
 * creature converted into an ally by *Ready to His Will* (le-220) — and carry
 * their stats on the {@link AllyInPlay} instance via `statOverride` because the
 * underlying card definition (a creature) has no ally stats.
 *
 * Every place that reads an ally's mind/prowess/body should go through these
 * helpers so the override is honoured identically on the read (legal-action)
 * and write (reducer) paths.
 */

import type { GameState } from '../types/state.js';
import type { AllyInPlay, Company } from '../types/state-cards.js';
import { defById, inPlayEffects } from './reducer-utils.js';
import { isAllyCard } from '../types/cards.js';
import { logDetail } from './legal-actions/log.js';

/**
 * Sum of every `company-modifier` (`appliesTo: "allies"`) bonus to `stat`
 * from permanent events bound to `company` — e.g. Fellowship (tw-240) "+1 to
 * prowess ... for all characters and allies in the company" or Palm to Palm
 * (dm-153) "+1 mind ... each ally". Allies don't flow through the character
 * effective-stats pipeline (`collectCompanyPermanentEventEffects` skips
 * `appliesTo: "allies"` effects), so the bonus is folded in here. Each bound
 * copy counts, so two Fellowships give +2, as they do for characters.
 * Effects gated by `when` are skipped: no ally bonus uses one today and the
 * condition context is character-shaped.
 */
function allyCompanyBonus(
  state: GameState,
  ally: AllyInPlay,
  company: Company,
  stat: 'mind' | 'prowess',
): number {
  let bonus = 0;
  for (const { card, def, effect } of inPlayEffects(state, 'company-modifier')) {
    if (card.companyId !== company.id) continue;
    if (effect.stat !== stat || effect.appliesTo !== 'allies') continue;
    if (effect.when) continue;
    const allyName = defById(state, ally.definitionId)?.name ?? (ally.definitionId as string);
    logDetail(`Ally ${allyName} ${stat} ${effect.value >= 0 ? '+' : ''}${effect.value} from ${def.name} (${card.instanceId as string})`);
    bonus += effect.value;
  }
  return bonus;
}

/**
 * Effective combat prowess of an ally: the instance `statOverride` if present,
 * otherwise the ally card definition's prowess (0 if the definition is not an
 * ally card), plus any `company-modifier` (`stat: "prowess"`, `appliesTo:
 * "allies"`) bonus from a permanent event bound to the ally's own company —
 * e.g. Fellowship (tw-240). `company` is the ally-bearing character's company
 * (omit when unknown to get the unmodified value).
 */
export function allyEffectiveProwess(state: GameState, ally: AllyInPlay, company?: Company): number {
  const base = ally.statOverride ? ally.statOverride.prowess : (() => {
    const def = defById(state, ally.definitionId);
    return isAllyCard(def) ? def.prowess : 0;
  })();
  if (!company) return base;
  return base + allyCompanyBonus(state, ally, company, 'prowess');
}

/**
 * Effective body of an ally for body checks: the instance `statOverride` if
 * present, otherwise the ally card definition's body. Returns `undefined` when
 * neither supplies a body so callers can apply their own default.
 */
export function allyEffectiveBody(state: GameState, ally: AllyInPlay): number | undefined {
  if (ally.statOverride) return ally.statOverride.body;
  const def = defById(state, ally.definitionId);
  return isAllyCard(def) ? def.body : undefined;
}

/**
 * Effective mind of an ally (used for influence checks, Stay Her Appetite,
 * etc.): the instance `statOverride` if present, otherwise the ally card
 * definition's mind (0 if the definition is not an ally card), plus any
 * `company-modifier` (`stat: "mind"`, `appliesTo: "allies"`) bonus from a
 * company-bound permanent event bound to the ally's own company — e.g. Palm
 * to Palm (dm-153): "The mind of each ... ally in the company is increased
 * by one." `company` is the ally-bearing character's company (omit when
 * unknown — e.g. an ally not currently in any company — to get the
 * unmodified value).
 */
export function allyEffectiveMind(state: GameState, ally: AllyInPlay, company?: Company): number {
  const base = ally.statOverride ? ally.statOverride.mind : (() => {
    const def = defById(state, ally.definitionId);
    return isAllyCard(def) ? def.mind : 0;
  })();
  if (!company) return base;
  return base + allyCompanyBonus(state, ally, company, 'mind');
}
