/**
 * @module constraint-kind
 *
 * Builds the {@link ActiveConstraint} `kind` payload (and resolves the
 * active company's bound site) and parses the {@link ConstraintScope} for
 * every add-constraint apply — short events, permanent events, arrival
 * triggers and grant-action activations. Extracted from `chain-reducer.ts` into
 * this neutral leaf module — it depends only on `reducer-utils`, the state
 * helpers, and the type modules, and is imported by chain-reducer rather
 * than the reverse — so the shared apply dispatcher (`apply-dispatcher.ts`)
 * can reach it without forming an `apply-dispatcher` <-> `chain-reducer`
 * import cycle when add-constraint migrates onto the dispatcher.
 */

import type { GameState, CardInstanceId } from '../index.js';
import type { ActiveConstraint, ConstraintScope, SiteFlag } from '../types/pending.js';
import type { CardDefinitionId, CompanyId, PlayerId, Race, SiteType } from '../types/common.js';
import type { Company } from '../types/state-cards.js';
import type { TriggeredAction } from '../types/effects.js';
import { Alignment, RegionType } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { activePlayerState } from './reducer-utils.js';
import { resolveInstanceId } from '../types/state.js';

/**
 * Map a DSL constraint-scope name to a {@link ConstraintScope}, using
 * `companyId` for the company-bound scopes. The `next-*-phase` scopes are
 * stamped with the activating player and current turn (so the phase the
 * constraint was created in does not immediately sweep it) and resolve only
 * when `nextPhaseOwner` is supplied (grant-action activations). Returns null
 * for an unknown scope, a company-bound scope with no company, or a
 * `next-*-phase` scope without an owner. Shared by every add-constraint
 * applier (chain short-event arrival/self-enters-play, M/H arrival,
 * play-option, company-targeted short events, grant-actions).
 */
export function parseConstraintScope(
  scopeName: string | undefined,
  companyId: CompanyId | null,
  nextPhaseOwner?: { readonly playerId: PlayerId; readonly turnNumber: number },
): ConstraintScope | null {
  switch (scopeName) {
    case 'turn':
      return { kind: 'turn' };
    case 'until-cleared':
      return { kind: 'until-cleared' };
    case 'company-site-phase':
    case 'company-mh-phase':
      return companyId ? { kind: scopeName, companyId } : null;
    // Shifter of Hues (wh-115) / Book of Mazarbul (tw-201): "until your next
    // organization/untap phase" must survive the rest of this turn.
    case 'next-organization-phase':
    case 'next-untap-phase':
      return nextPhaseOwner
        ? { kind: scopeName, playerId: nextPhaseOwner.playerId, afterTurn: nextPhaseOwner.turnNumber }
        : null;
    default:
      return null;
  }
}

/**
 * Site-bound constraint flags that bind to the site the card is played on
 * (the explicit play-action site, else the active site-phase company's
 * current site). All produce one {@link SiteFlag} `site-flag` constraint with
 * the same `{ siteDefinitionId }` shape and resolution, differing only in the
 * flag — e.g. Rebuild the Town, Double-dealing (wh-66), Guarded Haven (wh-74) /
 * Fortress of Isen (wh-68), Saruman's Machinery (wh-120). The map key is the
 * DSL constraint name; the value is the {@link SiteFlag} it produces.
 */
const SITE_BOUND_FLAGS: Record<string, SiteFlag> = {
  'skip-automatic-attacks': 'skip-automatic-attacks',
  'wizardhaven-conversion': 'wizardhaven-conversion',
  'site-nothing-playable': 'site-nothing-playable-as-written',
  'cancel-attacks-at-site': 'cancel-attacks-at-site',
  'cross-alignment-resources-unlocked': 'cross-alignment-resources-unlocked',
  'site-protected': 'site-protected',
  'technology-item-unlocked': 'technology-item-unlocked',
  'site-untaps-during-untap-phase': 'site-untaps-during-untap-phase',
  'site-always-returns-to-deck': 'site-always-returns-to-deck',
  'dwarf-hold-override': 'dwarf-hold-override',
  'war-forges-item-unlocked': 'war-forges-item-unlocked',
};


/**
 * Optional resolution context for {@link buildConstraintKind}. Each field is
 * supplied only by the add-constraint paths that know it; a kind that needs a
 * field its caller did not supply returns null (fizzle).
 */
export interface ConstraintKindContext {
  /**
   * The site the constraint binds to, overriding the active-company fallback:
   * the play action's target site, a Stage resource's draft site, or a
   * grant-action source's bearer/attached site.
   */
  readonly explicitSiteDefId?: CardDefinitionId;
  /** The target company of a company-targeted resource short event. */
  readonly company?: Company;
  /** The acting character of a grant-action activation. */
  readonly characterId?: CardInstanceId;
}

/**
 * Build the {@link ActiveConstraint} `kind` payload for a supported
 * constraint name from an `add-constraint` apply. Returns null when the apply
 * is not an add-constraint, the constraint name is unknown, or required
 * fields (on the apply or in `ctx`) are missing. The single builder behind
 * every add-constraint path — chain short/permanent events, M/H arrival,
 * on-guard reveal, company-targeted short events (reducer-events) and
 * grant-action activations (grant-action-apply); path-specific side effects
 * and mode gates stay at the call sites.
 */
export function buildConstraintKind(
  state: GameState,
  apply: TriggeredAction,
  constraintKind: string,
  ctx: ConstraintKindContext = {},
): ActiveConstraint['kind'] | null {
  if (apply.type !== 'add-constraint') return null;
  const { explicitSiteDefId, company, characterId } = ctx;
  // Site-bound flags all resolve the played-at site and differ only in flag.
  const siteFlag = SITE_BOUND_FLAGS[constraintKind];
  if (siteFlag) {
    const siteDefId = explicitSiteDefId ?? activeCompanySiteDefId(state);
    if (!siteDefId) return null;
    return { type: 'site-flag', flag: siteFlag, siteDefinitionId: siteDefId };
  }
  switch (constraintKind) {
    case 'site-phase-do-nothing':
      // Only site-targeting sources (River, via `explicitSiteDefId`) bind the
      // restriction to a specific site; company-scoped sources (Beorn's
      // return-to-origin, Darkness Made by Malice) leave this unset so the
      // restriction follows the company regardless of destination.
      return { type: 'site-phase-do-nothing', ...(explicitSiteDefId ? { boundSiteDefinitionId: explicitSiteDefId } : {}) };
    // Payload-free kinds. Govern the Storms (wh-45) `cancel-return-and-site-tap`
    // cancels every hazard effect that would return the company to its site
    // of origin or tap its site (see `hasCancelReturnAndSiteTap`); Hiding's
    // `company-cannot-move` has its planned-movement side effect applied by
    // the reducer-events call site.
    case 'no-creature-hazards-on-company':
    case 'deny-scout-resources':
    case 'auto-attack-duplicate':
    case 'company-cannot-move':
    case 'cancel-return-and-site-tap':
    case 'cancel-character-discard':
    case 'can-use-palantir':
    case 'skip-untap-and-heal':
      return { type: constraintKind };
    case 'extra-mh-phase':
    case 'end-of-mh-heal-and-untap': {
      // Master of Esgaroth (td-135) / Healing of Nimrodel (dm-135): the
      // destination gate is stored on the constraint and evaluated when the
      // company's M/H phase ends, since the card is played before the move
      // resolves.
      const required = apply.requiresDestinationSiteType as SiteType | undefined;
      return { type: constraintKind, ...(required ? { requiresDestinationSiteType: required } : {}) };
    }
    case 'only-creatures-keyed-to-site': {
      // Secret Passage and Down Down to Goblin-town (destination gate),
      // Elf-path (path gates): gates are evaluated when hazard plays are
      // computed, since the card is played before the move resolves.
      const required = apply.requiresDestinationSiteType as SiteType | undefined;
      const { maxPathRegions, excludePathRegionTypes } = apply;
      return {
        type: 'only-creatures-keyed-to-site',
        ...(required ? { requiresDestinationSiteType: required } : {}),
        ...(maxPathRegions !== undefined ? { maxPathRegions } : {}),
        ...(excludePathRegionTypes ? { excludePathRegionTypes } : {}),
      };
    }
    case 'untap-on-site-reveal':
      // Washed and Refreshed (td-164): `value` carries the region threshold
      // (4); the untap count is computed when the site path is declared.
      if (typeof apply.value !== 'number') return null;
      return { type: 'untap-on-site-reveal', regionThreshold: apply.value };
    case 'no-creatures-keyed-to-site': {
      const unless = apply.unlessSiteRegionType as RegionType | undefined;
      return { type: 'no-creatures-keyed-to-site', ...(unless ? { unlessSiteRegionType: unless } : {}) };
    }
    case 'no-creatures-keyed-to-region-type':
      // Ford (tw-242): "No hazard creatures may be keyed by type to
      // Wilderness [{w}] against the ranger's company this turn."
      if (!apply.regionType) return null;
      return { type: 'no-creatures-keyed-to-region-type', regionType: apply.regionType };
    case 'dragon-ambush-window':
      return { type: 'dragon-ambush-window', ...(apply.creatureFilter ? { creatureFilter: apply.creatureFilter } : {}) };
    case 'auto-attack-prowess-boost': {
      const { value, siteType } = apply;
      if (value === undefined || !siteType) return null;
      return {
        type: 'attribute-modifier',
        attribute: 'auto-attack.prowess',
        op: 'add',
        value,
        filter: { 'site.type': siteType },
      };
    }
    case 'site-type-override': {
      const overrideType = apply.overrideType as SiteType | undefined;
      if (!overrideType) return null;
      const ps = state.phaseState;
      let siteDefinitionId: CardDefinitionId | null = explicitSiteDefId ?? null;
      if (siteDefinitionId === null && ps.phase === Phase.MovementHazard) {
        // M/H phase: resolve from active company's destination site
        const activeCompany = activePlayerState(state)?.companies[ps.activeCompanyIndex];
        if (activeCompany?.destinationSite?.instanceId) {
          siteDefinitionId = resolveInstanceId(state, activeCompany.destinationSite.instanceId) ?? null;
        }
        if (!siteDefinitionId && ps.destinationSiteName) {
          for (const [defId, d] of Object.entries(state.cardPool)) {
            const ct = (d as { cardType?: string }).cardType;
            if (ct?.includes('site') && d.name === ps.destinationSiteName) {
              siteDefinitionId = defId as CardDefinitionId;
              break;
            }
          }
        }
      } else if (siteDefinitionId === null) {
        // Site phase: resolve from active company's current site
        siteDefinitionId = activeCompanySiteDefId(state);
      }
      if (!siteDefinitionId) return null;
      // Houses of Healing (td-125): `purpose: 'healing'` makes this a
      // healing-only override — `getEffectiveSiteType` skips it, so only the
      // untap-phase haven-healing sweep honours it.
      // The White Tree (tw-348): `purpose: 'healing-and-hazards'` still lets
      // every general consumer of `getEffectiveSiteType` see the override
      // (hazard keying, movement, item/faction/ally playability, healing),
      // but flags it `excludesCharacterPlay` so character recruiting does not
      // treat the site as a haven.
      // Mallorn (dm-148): `purpose: 'healing-and-character-play'` is the
      // inverse — hidden from every general consumer (movement, hazard
      // keying, storage, item/faction/ally playability) but honoured by
      // healing and character recruiting.
      const purpose = apply.purpose;
      // Nature's Revenge (wh-27): "All versions of the site become Ruins &
      // Lairs" — scope the override by printed *name* so the hero, minion,
      // Fallen-wizard and Balrog printings of the location (distinct
      // definitions sharing a name) are all retyped, not just the one the
      // card was played on.
      const allVersions = apply.allVersions === true;
      const siteName = state.cardPool[siteDefinitionId]?.name;
      if (allVersions && siteName === undefined) return null;
      return {
        type: 'attribute-modifier',
        attribute: 'site.type',
        op: 'override',
        value: overrideType,
        filter: allVersions
          ? { 'site.name': siteName }
          : { 'site.definitionId': siteDefinitionId as string },
        ...(purpose === 'healing' ? { healingOnly: true } : {}),
        ...(purpose === 'healing-and-hazards' ? { excludesCharacterPlay: true } : {}),
        ...(purpose === 'healing-and-character-play' ? { characterPlayOnly: true } : {}),
      };
    }
    case 'region-type-override': {
      const overrideType = apply.overrideType as RegionType | undefined;
      let regionName = apply.regionName;
      if (!overrideType || !regionName) return null;
      // Special token: pick the destination region (last entry in the
      // resolved site-path names) for the active company. This lets a
      // short event declare "transform wherever the company is going"
      // without knowing specific region names at card-definition time.
      if (regionName === 'destination' && state.phaseState.phase === Phase.MovementHazard) {
        const mh = state.phaseState;
        if (mh.resolvedSitePathNames.length === 0) return null;
        regionName = mh.resolvedSitePathNames[mh.resolvedSitePathNames.length - 1];
      }
      // Special token: "treat one Wilderness as ..." (Choking Shadows) —
      // pick a region of the active company's site path whose printed type is
      // Wilderness, preferring the one nearest the destination.
      if (regionName === 'path-wilderness') {
        if (state.phaseState.phase !== Phase.MovementHazard) return null;
        const found = findPathRegionNameOfType(state, state.phaseState.resolvedSitePathNames, RegionType.Wilderness);
        if (!found) return null;
        regionName = found;
      }
      return {
        type: 'attribute-modifier',
        attribute: 'region.type',
        op: 'override',
        value: overrideType,
        filter: { 'region.name': regionName },
      };
    }
    case 'auto-attacks-detainment': {
      // "All automatic-attacks become detainment" (Hold Rebuilt and Repaired,
      // as-88). Resolve the bound site from the active company's current site
      // during the site phase and flag every automatic-attack at that site
      // (by definition id) as detainment for as long as the constraint lives.
      const siteDefId = activeCompanySiteDefId(state);
      if (!siteDefId) return null;
      return {
        type: 'attribute-modifier',
        attribute: 'auto-attack.detainment',
        op: 'override',
        value: 1,
        filter: { 'site.definitionId': siteDefId as string },
      };
    }
    case 'item-play-race-restriction': {
      // "Only Dwarves may play items at this site" (King under the Mountain
      // td-126). Resolves the bound site the same way as site-type-override:
      // an explicit site (the played-on site, or — for td-126 — the site
      // resolved from `siteFrom: 'dragon-at-home-victory'` in `chain-reducer`)
      // takes priority, falling back to the active company's current site.
      if (!apply.race) return null;
      const siteDefId = explicitSiteDefId ?? activeCompanySiteDefId(state);
      if (!siteDefId) return null;
      return { type: 'item-play-race-restriction', siteDefinitionId: siteDefId, race: apply.race };
    }
    case 'influence-at-site-modifier': {
      // Blasting Fire (wh-51): bound to the site the grant-action source's
      // bearer is at, which the caller supplies as `explicitSiteDefId`.
      if (!explicitSiteDefId) return null;
      return { type: 'influence-at-site-modifier', siteDefinitionId: explicitSiteDefId, value: apply.value ?? 0 };
    }
    case 'mirror-automatic-attacks': {
      // Whole Villages Roused (wh-31): only ever installed via the
      // company-arrives-at-site arrival trigger, so the destination site is
      // resolved exactly like site-type-override's M/H branch.
      if (state.phaseState.phase !== Phase.MovementHazard) return null;
      const activeCompany = activePlayerState(state)?.companies[state.phaseState.activeCompanyIndex];
      const siteInstanceId = activeCompany?.destinationSite?.instanceId;
      if (!siteInstanceId) return null;
      const siteDefId = resolveInstanceId(state, siteInstanceId);
      if (!siteDefId) return null;
      const siteDef = state.cardPool[siteDefId] as { name?: string; cardType?: string } | undefined;
      if (!siteDef?.name || (siteDef.cardType !== 'hero-site' && siteDef.cardType !== 'minion-site')) return null;

      // The "corresponding" site card: same printed name, the other alignment.
      const mirrorCardType = siteDef.cardType === 'hero-site' ? 'minion-site' : 'hero-site';
      const mirrorEntry = Object.entries(state.cardPool).find(
        ([, d]) => (d as { name?: string; cardType?: string }).name === siteDef.name
          && (d as { cardType?: string }).cardType === mirrorCardType,
      );
      if (!mirrorEntry) return null;
      const mirrorSiteDefinitionId = mirrorEntry[0] as CardDefinitionId;
      const prowessBoost = apply.value ?? 0;

      if (siteDef.cardType === 'hero-site') {
        // "The site has the automatic-attacks indicated on the corresponding
        // minion site card (detainment against hero companies)".
        const heroPlayer = state.players.find(
          p => p.alignment === Alignment.Wizard || p.alignment === Alignment.FallenWizard,
        );
        return {
          type: 'mirror-automatic-attacks',
          siteInstanceId,
          mirrorSiteDefinitionId,
          prowessBoost,
          ...(heroPlayer ? { detainmentAgainstPlayer: heroPlayer.id } : {}),
        };
      }
      // "The site has the automatic-attacks indicated on the corresponding
      // hero site card (detainment against overt companies)".
      return {
        type: 'mirror-automatic-attacks',
        siteInstanceId,
        mirrorSiteDefinitionId,
        prowessBoost,
        detainmentAgainstOvert: true,
      };
    }
    case 'hazard-limit-multiplier':
      if (typeof apply.value !== 'number') return null;
      return { type: constraintKind, value: apply.value };
    case 'hazard-limit-modifier': {
      // Optional `floor`, plus at most one path condition: `regionType`
      // (Fair Sailing tw-232, "Lost in X" tw-51: per region of that type in
      // the site path) or `regionNames` (Anduin River tw-191's no-tap mode:
      // once, if the destination site's region is listed). Consumed by
      // `snapshotHazardLimit`/`effectiveHazardLimit`.
      // `ifPathHasRegionType` (Fair Travels in Shadow-lands tw-236) applies
      // once if the site path has at least one region of that type.
      const { value, floor, regionType, ifPathHasRegionType, regionNames } = apply;
      if (typeof value !== 'number') return null;
      return {
        type: 'hazard-limit-modifier',
        value,
        ...(typeof floor === 'number' ? { floor } : {}),
        ...(regionType ? { perRegionType: regionType } : {}),
        ...(ifPathHasRegionType ? { whenPathHasRegionType: ifPathHasRegionType } : {}),
        ...(regionNames && regionNames.length > 0 ? { whenDestinationRegionIn: regionNames } : {}),
      };
    }
    case 'hazard-draw-multiplier':
      return { type: 'hazard-draw-multiplier', multiplier: typeof apply.value === 'number' ? apply.value : 2 };
    case 'hand-size-modifier':
      if (typeof apply.value !== 'number') return null;
      return { type: 'hand-size-modifier', value: apply.value };
    case 'auto-attack-race-duplicate':
      return apply.race ? { type: 'auto-attack-race-duplicate', race: apply.race } : null;
    case 'only-race-creatures-on-company':
      return apply.race ? { type: 'only-race-creatures-on-company', race: apply.race } : null;
    case 'region-adjacency-shortcut':
      // Anduin River (tw-191) and the "mountain-crossing" family's ranger-tap
      // mode; the call site picks the mode from the action shape.
      if (!apply.regionPairs || apply.regionPairs.length === 0) return null;
      return { type: 'region-adjacency-shortcut', pairs: apply.regionPairs };
    case 'region-shortcut': {
      const { pairs, requiredSkill, value, floor, race, strikes, prowess } = apply;
      if (!pairs || pairs.length === 0 || !requiredSkill || typeof value !== 'number' || typeof floor !== 'number') return null;
      return {
        type: 'region-shortcut',
        pairs,
        requiredSkill,
        ...(race && typeof strikes === 'number' && typeof prowess === 'number' ? { attack: { race, strikes, prowess } } : {}),
        hazardLimitReduction: { value, floor },
      };
    }
    case 'site-path-reduction': {
      // Hey! come merry dol! (td-124): "Each Wilderness [{w}] symbol in the
      // company's site path counts as half a Wilderness [{w}] … round down
      // the final result." Read when the company's path resolves.
      const halvings = apply.regionHalvings ?? [];
      const reductions = apply.regionReductions ?? {};
      if (halvings.length === 0 && Object.keys(reductions).length === 0) return null;
      return {
        type: 'site-path-reduction',
        reductions: reductions as Partial<Record<RegionType, number>>,
        ...(halvings.length > 0 ? { halve: halvings as RegionType[] } : {}),
      };
    }
    case 'storage-as-darkhaven':
      // Messenger of Mordor (le-204): "Any items and resource events with his
      // company that can be stored at a Darkhaven may now be so stored."
      // Bound to the site the target company occupies right now.
      if (!company?.currentSite) return null;
      return { type: 'storage-as-darkhaven', siteDefinitionId: company.currentSite.definitionId };
    case 'haven-return-option':
      // Great-road (tw-249) / Ancient Stair (dm-115): snapshot the target
      // company's origin haven for the end-of-turn return offer.
      if (!company?.currentSite) return null;
      return {
        type: 'haven-return-option',
        originHavenInstanceId: company.currentSite.instanceId,
        originHavenDefinitionId: company.currentSite.definitionId,
        originHavenStatus: company.currentSite.status,
        ...(apply.requiresMovedToKeyword ? { requiresMovedToKeyword: apply.requiresMovedToKeyword } : {}),
      };
    case 'company-stat-modifier': {
      // Company-targeted bonus for the rest of the turn to every character in
      // the target company (Orc-draughts style grant-actions, Drughu as-47).
      // An optional `constraintWhen` ("against attacks keyed to Wilderness
      // and during combat at Ruins & Lairs") is carried onto the constraint's
      // own `when` and re-evaluated by `collectCompanyStatModifierEffects`
      // every time the bonus is synthesised.
      const { stat, value, max, constraintWhen } = apply;
      if ((stat !== 'prowess' && stat !== 'body') || typeof value !== 'number') return null;
      return {
        type: 'company-stat-modifier',
        stat,
        value,
        ...(typeof max === 'number' ? { max } : {}),
        ...(constraintWhen ? { when: constraintWhen } : {}),
      };
    }
    case 'character-stat-modifier': {
      // Necklace of Silver and Pearls (td-141): "+3 direct influence and +5
      // mind to bearer until the end of the turn" — a turn-scoped bonus on the
      // activating character.
      const { stat, value, max } = apply;
      if (!characterId || !stat || typeof value !== 'number') return null;
      return {
        type: 'character-stat-modifier',
        stat,
        value,
        characterId,
        ...(typeof max === 'number' ? { max } : {}),
      };
    }
    case 'control-cost-override': {
      // Necklace of Silver and Pearls (td-141): "The bearer's additional mind
      // does not use any controlling influence" — freezes the influence-to-
      // control cost at the bearer's own printed mind, resolved at activation.
      if (!characterId) return null;
      const defId = resolveInstanceId(state, characterId);
      const charDef = defId ? state.cardPool[defId] as { mind?: number | null } | undefined : undefined;
      if (typeof charDef?.mind !== 'number') return null;
      return { type: 'control-cost-override', characterId, cost: charDef.mind };
    }
    case 'site-resource-unlocked':
      // Either a fixed site type (Records Unread as-130: Information at any
      // Shadow-hold) or a compound site condition (A Panoply of Wings wh-37:
      // Information at any non-Haven/non-Shadow-hold/non-Dark-hold Wilderness site).
      // Or the bearer's current site (Forgotten Scrolls dm-169: "at the site").
      if (typeof apply.subtype !== 'string') return null;
      if (apply.atBearerSite === true) {
        if (!explicitSiteDefId) return null;
        return { type: 'site-resource-unlocked', siteDefinitionId: explicitSiteDefId, subtype: apply.subtype };
      }
      if (typeof apply.siteType === 'string') {
        return { type: 'site-resource-unlocked', siteType: apply.siteType, subtype: apply.subtype };
      }
      if (apply.siteCondition) {
        return { type: 'site-resource-unlocked', siteCondition: apply.siteCondition, subtype: apply.subtype };
      }
      return null;
    case 'defeat-attack-strikes':
      // Liquid Fire (wh-52): all strikes of the next qualifying automatic-
      // attack automatically fail, with `value` (negative) penalizing the
      // resulting creature body checks; `excludeRaces` lists the races this
      // does not apply to (reducer-site.ts keeps the constraint for a later
      // qualifying attack).
      if (typeof apply.value !== 'number') return null;
      return { type: 'defeat-attack-strikes', bodyCheckModifier: apply.value, excludeRaces: apply.excludeRaces ?? [] };
    case 'check-modifier':
      // A one-shot roll modifier consumed the first time the targeted
      // character makes a matching check — e.g. When You Know More (dm-163),
      // When I Know Anything (td-166). `lasting` keeps it for the scope.
      if (typeof apply.check !== 'string' || typeof apply.value !== 'number') return null;
      return {
        type: 'check-modifier',
        check: apply.check,
        value: apply.value,
        ...(apply.autoPass ? { autoPass: true } : {}),
        ...(apply.lasting ? { lasting: true } : {}),
        ...(apply.constraintWhen ? { when: apply.constraintWhen } : {}),
      };
    case 'nazgul-boost-pending':
      if (!apply.race) return null;
      return {
        type: 'nazgul-boost-pending',
        race: apply.race,
        ...(apply.strikesModifier !== undefined ? { strikesModifier: apply.strikesModifier } : {}),
        ...(apply.prowessModifier !== undefined ? { prowessModifier: apply.prowessModifier } : {}),
        ...(apply.grantAttackerChoosesDefenders ? { grantAttackerChoosesDefenders: true as const } : {}),
        ...(apply.keyingRegionTypes ? { keyingRegionTypes: apply.keyingRegionTypes } : {}),
        ...(apply.keyingSiteTypes ? { keyingSiteTypes: apply.keyingSiteTypes } : {}),
      };
    case 'creature-attack-boost': {
      // Worm's Stench (td-88) / Wizard's Flame (tw-361): boosts matching
      // creature attacks against the target company for the rest of the
      // turn; `hazardCreaturesOnly` (Horses tw-260) limits it to hazard
      // creatures played against the company. An absent `race` matches every attack (see the resolver's
      // `collectCreatureAttackBoostEffects`).
      const race = (apply as { race?: Race | readonly Race[] }).race;
      return {
        type: 'creature-attack-boost',
        ...(race ? { race } : {}),
        prowess: apply.prowess ?? 0,
        strikes: apply.strikes ?? 0,
        ...(apply.hazardCreaturesOnly ? { hazardCreaturesOnly: true } : {}),
        ...(typeof apply.woundBodyModifier === 'number' ? { woundBodyModifier: apply.woundBodyModifier } : {}),
      };
    }
    case 'creature-type-no-hazard-limit':
      // Wraith-lord (dm-103): "Each Nazgûl so played does not count against
      // the hazard limit" — a fixed-race exemption on the target company
      // (Two or Three Tribes Present dm-97 builds the same kind from a
      // chosen race instead).
      if (!apply.race) return null;
      return { type: 'creature-type-no-hazard-limit', exemptRace: apply.race };
    case 'granted-action': {
      const payload = apply.grantedAction;
      if (!payload) return null;
      return {
        type: 'granted-action',
        action: payload.action,
        phase: payload.phase as Phase | undefined,
        window: payload.window,
        cost: payload.cost,
        when: payload.when,
        apply: payload.apply,
        ...(payload.targets ? { targets: payload.targets } : {}),
      };
    }
    default:
      return null;
  }
}

/**
 * Resolve the definition id of the site the active company currently occupies
 * during the site phase. Shared by the site-bound permanent-event constraints
 * (Hidden Haven's Wizardhaven conversion, playability suppression, and
 * attack cancellation), which all bind to "the site the card is played at".
 * Returns null outside the site phase or when the company has no current site.
 */
function activeCompanySiteDefId(
  state: GameState,
): CardDefinitionId | null {
  const ps = state.phaseState;
  if (ps.phase !== Phase.Site) return null;
  const activePlayer = activePlayerState(state);
  const company = activePlayer?.companies[ps.activeCompanyIndex];
  return company?.currentSite?.definitionId ?? null;
}

/**
 * Find the name of a region on a company's site path whose printed type is
 * `regionType`, searching from the destination region backwards. Region
 * types are read from the region cards because under starter movement the
 * type path (from site cards) is not index-parallel with the region names.
 * Returns `undefined` when no named region on the path has that type.
 */
function findPathRegionNameOfType(
  state: GameState,
  pathNames: readonly string[],
  regionType: RegionType,
): string | undefined {
  for (let i = pathNames.length - 1; i >= 0; i--) {
    const def = Object.values(state.cardPool).find(
      d => (d as { cardType?: string }).cardType === 'region' && d.name === pathNames[i],
    ) as { regionType?: RegionType } | undefined;
    if (def?.regionType === regionType) return pathNames[i];
  }
  return undefined;
}
