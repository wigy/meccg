/**
 * @module creature-keying-bypass
 *
 * Shared matching for the `creature-keying-bypass` active constraint — the
 * "one <race> hazard creature may be played on this company / at this site
 * this turn, ignoring its normal keying" grant installed by hazard
 * short-events such as Dragon's Desolation (tw-29, company-bound) and Frenzy
 * of Madness (td-26, site-bound via `site-creature-keying-grant`).
 *
 * Both the legal-action emitter (`legal-actions/movement-hazard.ts`, which
 * offers the `keying-bypass` keying) and the reducer (`mh-hazard-play.ts`,
 * which consumes one charge when the creature is played) go through
 * {@link creatureKeyingBypassApplies} so the two never disagree about which
 * constraint authorizes a play.
 *
 * Also hosts {@link isCreaturePlayableAtSite}, the "hazard creature playable
 * at the site" test used for Frenzy of Madness's discard cost.
 */

import type { GameState, CreatureCard, SiteCard, Company, MovementHazardPhaseState } from '../index.js';
import type { ActiveConstraint } from '../types/pending.js';
import type { CompanyId } from '../types/common.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { buildInPlayNames } from './recompute-derived.js';
import { regionTypeCounts } from './reducer-utils.js';

/** Find a company (and its owning player's id) anywhere in the game state. */
function findCompany(state: GameState, companyId: CompanyId): { company: Company; ownerId: string } | undefined {
  for (const p of state.players) {
    const company = p.companies.find(c => c.id === companyId);
    if (company) return { company, ownerId: p.id as string };
  }
  return undefined;
}

/**
 * Whether a `creature-keying-bypass` constraint authorizes playing
 * `creatureDef` against the company `companyId`, with at least one charge
 * left. Company-bound constraints (Dragon's Desolation) match the target
 * company; site-bound ones (Frenzy of Madness: target `player` +
 * `siteDefinitionId`) match any of that player's companies whose effective
 * site — destination when moving, else current — is that site. An optional
 * `creatureName` restricts the grant to one named creature (Daelomin).
 */
export function creatureKeyingBypassApplies(
  state: GameState,
  constraint: ActiveConstraint,
  companyId: CompanyId,
  creatureDef: CreatureCard,
): boolean {
  const kind = constraint.kind;
  if (kind.type !== 'creature-keying-bypass') return false;
  if (kind.remainingPlays <= 0) return false;
  if (kind.race !== creatureDef.race) return false;
  if (kind.creatureName !== undefined && kind.creatureName !== creatureDef.name) return false;
  const target = constraint.target;
  if (target.kind === 'company') return target.companyId === companyId;
  if (target.kind === 'player' && kind.siteDefinitionId !== undefined) {
    const found = findCompany(state, companyId);
    if (!found || found.ownerId !== (target.playerId as string)) return false;
    const site = found.company.destinationSite ?? found.company.currentSite;
    return !!site && site.definitionId === kind.siteDefinitionId;
  }
  return false;
}

/**
 * Whether a hazard creature is "playable at the site": one of its printed
 * `keyedTo` entries whose `when` gate currently holds names the site's type
 * (`siteTypes`), the site itself (`siteNames`), or the site's region
 * (`siteInRegionNames`). Region-type / region-name keyings describe the path,
 * not the site, so they do not count. The `when` context mirrors the
 * on-guard reveal keying check (`inPlay` names + the site's own path counts).
 */
export function isCreaturePlayableAtSite(
  state: GameState,
  creatureDef: CreatureCard,
  siteDef: SiteCard,
): boolean {
  const keyCtx: Record<string, unknown> = {
    inPlay: buildInPlayNames(state),
    destinationSite: { sitePath: regionTypeCounts(siteDef.sitePath) },
  };
  return creatureDef.keyedTo.some(key => {
    if (key.when && !matchesCondition(key.when, keyCtx)) return false;
    return (key.siteTypes?.includes(siteDef.siteType) ?? false)
      || (key.siteNames?.includes(siteDef.name) ?? false)
      || (key.siteInRegionNames?.includes(siteDef.region) ?? false);
  });
}

/**
 * Build the condition context used by `site-path` play conditions (and by
 * per-mode `when` gates on `site-creature-keying-grant` options): the
 * company's resolved site-path region counts, destination site/region type,
 * moving flag and `inPlay` names.
 */
export function sitePathConditionContext(
  mhState: MovementHazardPhaseState,
  state?: GameState,
  targetCompany?: Company,
): Record<string, unknown> {
  const ctx: Record<string, unknown> = {
    sitePath: regionTypeCounts(mhState.resolvedSitePath),
    moving: targetCompany?.destinationSite != null,
  };
  if (mhState.destinationSiteType) {
    ctx['destinationSiteType'] = mhState.destinationSiteType;
  }
  // Expose the destination region type (the region the destination site sits
  // in) so play conditions can gate on it (e.g. Choking Shadows Mode B2).
  if (mhState.resolvedSitePath.length > 0) {
    ctx['destinationRegionType'] = mhState.resolvedSitePath[mhState.resolvedSitePath.length - 1];
  }
  if (state) {
    ctx['inPlay'] = buildInPlayNames(state);
  }
  if (state && targetCompany?.destinationSite) {
    const destDef = state.cardPool[targetCompany.destinationSite.definitionId] as { cardType?: string } | undefined;
    if (destDef?.cardType) {
      ctx['destinationSiteCardType'] = destDef.cardType;
    }
  }
  return ctx;
}
