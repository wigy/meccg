/**
 * @module legal-actions/organization-events
 *
 * Event card play actions during the organization phase. Evaluates permanent
 * resource events (played directly to the table) and short events with
 * special play-as-resource effects (e.g. Twilight cancelling environments).
 */

import type {
  GameState,
  PlayerId,
  EvaluatedAction,
  CardInstanceId,
  CardDefinitionId,
  HeroResourceEventCard,
  MinionResourceEventCard,
  HazardEventCard,
  PlayTargetEffect,
  PlayerState,
  SiteCard,
  Company,
  SiteInPlay,
  CardDefinition,
} from '../../index.js';
import { matchesCondition } from '../../effects/condition-matcher.js';
import { cardsAttachedToCharacter } from '../../character-attachments.js';
import { hasPlayFlag } from '../../effects/play-flags.js';
import { isCharacterCard, isAvatarCharacter, isSiteCard, isFactionCard, isItemCard } from '../../types/cards.js';
import { CardStatus, Race } from '../../types/common.js';
import { Phase } from '../../types/state-phases.js';
import { getEffectiveSkills } from '../effects/index.js';
import { buildSiteFilterContext } from '../effective.js';
import { logDetail } from './log.js';
import { notPlayable } from './action-builders.js';
import { cardName, isSiteProtectedForPlayer, playerById, defById, countCopiesInPlay, countCopiesInPlayTargetedForDiscard, countCopiesDeclaredInChain, countPlayerHeldCopies, countAttachedInCompany, countCompanyBoundCopies, countCompanyBoundCopiesDeclaredInChain, countPermanentEventCopiesAtSite, countPermanentEventCopiesDeclaredInChainAtSite, countFactionAttachedCopies, defNamesOf, itemKeywordsOf, characterKeywordsOf, itemSubtypesOf, getCardEffects, isCardNameInPlayOrCharacters, isCardNameInPlayForPlayer, isCovertCompany, companyHasWizard, factionSiegeEligibleSites, findDuplicationLimitEffect, findPlayConditionEffect, findPlayConditionEffects, findFallenWizardAvatarName, keywordDiscardCandidates, namedDiscardCandidates, matchesCompanyContextCondition, isCompanyAtSite, isCompanyEventPlayProhibited, characterHomeSiteTypes, findPlayerAvatar, regionTypeCounts, activePlayerDeckSize, findCardEffect, hasCardEffect, countItemAttachedCopies } from '../reducer-utils.js';
import { wizardSpecificName } from '../fallen-wizard-specific.js';
import { buildPlayerStateContext, playerStateGateMet } from './organization.js';
import { buildFactionPlayableRegions } from '../recompute-derived.js';
import { isSetAsideCard, cardTargetsSetAside } from '../set-aside.js';
import { findEnvironmentTargets } from '../environment-targets.js';
import { isAtHomeDef } from '../legendary-hoard.js';
import { viableAction } from './evaluated.js';
import { countConstraintsFromDefinition } from '../pending.js';

/**
 * The combined count of a player's supporters for Girdle of Radagast (wh-110):
 * every ally in play (an ally borne by any of the player's characters) plus
 * every **unique faction** in play that can be played at a site in the anchor
 * Wizardhaven's region or an adjacent region. The parenthetical region
 * restriction on the card applies only to the factions, so allies always count.
 */
function girdleSupporterCount(
  state: GameState,
  player: PlayerState,
  siteDef: SiteCard,
): number {
  // Allies in play — allies attach to characters (CharacterInPlay.allies).
  let count = 0;
  for (const ch of Object.values(player.characters)) {
    count += ch.allies.length;
  }

  // Region set: the Wizardhaven's region plus its adjacent regions.
  const regionSet = new Set<string>();
  const anchorRegion = siteDef.region;
  if (anchorRegion) {
    regionSet.add(anchorRegion);
    for (const cardDef of Object.values(state.cardPool)) {
      const rc = cardDef as { cardType?: string; name?: string; adjacentRegions?: readonly string[] };
      if (rc.cardType === 'region' && rc.name === anchorRegion) {
        for (const adj of rc.adjacentRegions ?? []) regionSet.add(adj);
        break;
      }
    }
  }

  // Unique factions in play playable at a site in the region set.
  for (const c of player.cardsInPlay) {
    const def = defById(state, c.definitionId);
    if (!def || !isFactionCard(def) || !def.unique) continue;
    const playableRegions = buildFactionPlayableRegions(state, def);
    if (playableRegions.some(r => regionSet.has(r))) count++;
  }
  return count;
}

/**
 * Whether `company` contains an Orc or Troll character (MEWH §9). Half-orcs
 * carry `race: Orc`, so they are included.
 */
function companyHasOrcOrTroll(
  state: GameState,
  company: import('../../index.js').PlayerState['companies'][number],
  player: import('../../index.js').PlayerState,
): boolean {
  return company.characters.some(cId => {
    const ch = player.characters[cId];
    if (!ch) return false;
    const def = defById(state, ch.definitionId);
    return !!def && 'race' in def
      && ((def as { race: Race }).race === Race.Orc || (def as { race: Race }).race === Race.Troll);
  });
}

/**
 * Yields each of `player`'s companies whose current site resolves to a site
 * card matching the event's site play-target filter, paired with the resolved
 * site. Companies without a current site (or whose site does not resolve to a
 * site card) are skipped silently; a filter mismatch logs a detail line and
 * is skipped. Callers apply any further per-card gates on the yielded pairs.
 */
function* companiesAtMatchingSite(
  state: GameState,
  player: PlayerState,
  def: { name: string },
  sitePlayTarget: PlayTargetEffect,
): Generator<{ company: Company; currentSite: SiteInPlay; siteDefId: CardDefinitionId; siteDef: SiteCard }> {
  for (const company of player.companies) {
    if (!company.currentSite) continue;
    const currentSite = company.currentSite;
    const siteDefId = currentSite.definitionId;
    const siteDef = defById(state, siteDefId);
    if (!siteDef || !isSiteCard(siteDef)) continue;
    if (sitePlayTarget.filter) {
      const matchTarget = buildSiteFilterContext(state, siteDef, currentSite.instanceId);
      if (!matchesCondition(sitePlayTarget.filter, matchTarget)) {
        logDetail(`Permanent event ${def.name}: site ${siteDef.name} does not match play-target filter`);
        continue;
      }
    }
    yield { company, currentSite, siteDefId, siteDef };
  }
}

/**
 * Effect types that make a resource permanent-event unplayable through the
 * generic "play as a bare permanent event" paths (organization phase in
 * {@link playPermanentEventActions}, site phase in `legal-actions/site.ts`),
 * mapped to the log reason. Without these guards the generic untargeted
 * fallback would offer such a card in any phase (rule 2.1.1's "any phase"
 * allowance), letting it enter play loose with its mechanism never applied.
 *
 * - `convert-creature-to-ally` (Ready to His Will le-220, Memories of Old
 *   Torture ba-67): combat-only — playable solely in the defending player's
 *   assign-strikes window against an eligible creature attack, offered by
 *   `convertCreatureToAllyActions` (legal-actions/combat.ts).
 * - `combat-join-character` (Helm of Her Secrecy td-122): only playable
 *   bundled with its character while the company faces an attack, via
 *   `combatJoinCharacterActions` (legal-actions/combat-join-character.ts).
 * - `recruitment-vehicle` (Thrall of the Voice wh-82, Open to the Summons
 *   wh-46): "Instead of a normal character... bring into play one
 *   character... Place this card with the character." Only playable bundled
 *   with a character recruit via `play-character`'s `viaRecruitmentInstanceId`
 *   (see organization-characters.ts); played bare it would sit in
 *   `cardsInPlay` permanently spent with no character ever attached.
 * - `sacrifice-of-form` (Sacrifice of Form tw-321): narrow combat-only window
 *   — "played after strikes are assigned" (CRF 22), before any strike of that
 *   attack resolves, never in company-vs-company combat — enforced by
 *   `sacrificeOfFormActions` (legal-actions/combat.ts). This is exactly the
 *   "unless a rule or effect restricts them" carve-out of rule 2.1.1; played
 *   generically it would skip `handleSacrificeOfForm` entirely.
 */
const BUNDLED_OR_COMBAT_ONLY_PERMANENT_EVENT_REASONS: ReadonlyMap<string, string> = new Map([
  ['convert-creature-to-ally', 'convert-creature-to-ally is combat-only — not offered'],
  ['combat-join-character', 'combat-join-character — combat-only, not offered'],
  ['recruitment-vehicle', 'recruitment-vehicle — only playable bundled with a character recruit, not offered'],
  ['sacrifice-of-form', 'sacrifice-of-form — combat-only window, not offered'],
  ['cvcc-capture-off-to-side', 'cvcc-capture-off-to-side — company-vs-company combat only, not offered'],
]);

/**
 * If `def` carries an effect that restricts it to a bundled or combat-only
 * play mode (see {@link BUNDLED_OR_COMBAT_ONLY_PERMANENT_EVENT_REASONS}),
 * returns the log reason (ending in "not offered", for the caller to append
 * its context); otherwise `null`.
 */
export function bundledOrCombatOnlyPermanentEventReason(def: CardDefinition): string | null {
  for (const [effectType, reason] of BUNDLED_OR_COMBAT_ONLY_PERMANENT_EVENT_REASONS) {
    if (getCardEffects(def).some(e => e.type === effectType)) return reason;
  }
  return null;
}

/**
 * Legal `play-permanent-event` actions for a faction-targeting resource
 * permanent event (`play-target` target `'faction'` — Long Grievous Siege
 * ba-40): one action per qualifying own in-play faction, crossed with one
 * eligible location-deck site per `faction-siege` effect (CRF: "There must be
 * an eligible borderhold for this card to be played"). Emits a single
 * not-playable entry when no target qualifies.
 *
 * Shared by the organization-phase emitter and the site-phase emitter
 * (legal-actions/site.ts) so the card is never offered untargeted — rule
 * 2.1.1 lets resource permanent-events be played in any phase of the turn.
 */
export function factionTargetPermanentEventActions(
  state: GameState,
  player: PlayerState,
  cardInstanceId: CardInstanceId,
  def: CardDefinition,
  playTarget: PlayTargetEffect,
): EvaluatedAction[] {
  const playerId = player.id;
  const actions: EvaluatedAction[] = [];
  const factionDupLimit = findDuplicationLimitEffect(def, 'faction');
  const siege = getCardEffects(def).find(
    (e): e is import('../../types/effects.js').FactionSiegeEffect => e.type === 'faction-siege',
  );
  let anyTarget = false;
  for (const cip of player.cardsInPlay) {
    if (isSetAsideCard(cip)) continue;
    const factionDef = defById(state, cip.definitionId);
    if (!factionDef || !isFactionCard(factionDef)) continue;
    if (playTarget.filter) {
      const ctx = {
        target: {
          name: factionDef.name,
          race: factionDef.race,
          unique: factionDef.unique,
        },
      };
      if (!matchesCondition(playTarget.filter, ctx)) {
        logDetail(`Permanent event ${def.name}: faction ${factionDef.name} does not match play-target filter`);
        continue;
      }
    }
    if (factionDupLimit) {
      const copiesOnFaction = countFactionAttachedCopies(state, def.name, cip.instanceId);
      if (copiesOnFaction >= factionDupLimit.max) {
        logDetail(`Permanent event ${def.name}: duplication limit on faction ${factionDef.name} (${copiesOnFaction}/${factionDupLimit.max})`);
        continue;
      }
    }
    if (siege) {
      const eligibleSites = factionSiegeEligibleSites(state, player, factionDef, siege);
      if (eligibleSites.length === 0) {
        logDetail(`Permanent event ${def.name}: no eligible ${siege.siteType} in location deck for faction ${factionDef.name}`);
        continue;
      }
      for (const siteInst of eligibleSites) {
        anyTarget = true;
        logDetail(`Permanent event ${def.name}: playable on faction ${factionDef.name}, besieging ${defById(state, siteInst.definitionId)?.name ?? '?'}`);
        actions.push(viableAction({
          type: 'play-permanent-event', player: playerId, cardInstanceId,
          targetFactionInstanceId: cip.instanceId,
          besiegedSiteInstanceId: siteInst.instanceId,
        }));
      }
    } else {
      anyTarget = true;
      logDetail(`Permanent event ${def.name}: playable on faction ${factionDef.name}`);
      actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetFactionInstanceId: cip.instanceId }));
    }
  }
  if (!anyTarget) {
    logDetail(`Permanent event ${def.name}: no valid faction target`);
    actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid faction target`));
  }
  return actions;
}

/**
 * One `play-permanent-event` action per item borne by a character of the
 * given companies that a `play-target` `target: "item"` permanent event may
 * be played on (the Barrow-blade dm-119 / Free to Choose dm-133 shape), or a
 * single not-playable entry when no item qualifies. The `filter` is matched
 * against `{ target: { name, keywords, subtype, corruptionPoints } }` —
 * `corruptionPoints` is the item's **printed** value ("an item that normally
 * gives 3 corruption points or more"). A `duplication-limit` `scope: "item"`
 * caps copies per item, and `play-flag: tap-bearer-on-play` requires an
 * untapped bearer (the play taps him).
 *
 * Shared by the any-phase emitter ({@link playPermanentEventActions}) and the
 * site phase's play-resources step (`legal-actions/site.ts`).
 */
export function itemTargetPermanentEventActions(
  state: GameState,
  playerId: PlayerId,
  cardInstanceId: CardInstanceId,
  eventDef: CardDefinition,
  companies: readonly Company[],
): EvaluatedAction[] {
  const actions: EvaluatedAction[] = [];
  const player = playerById(state, playerId);
  const itemPlayTarget = getCardEffects(eventDef).find(
    (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'item',
  );
  if (!player || !itemPlayTarget) return actions;
  const itemDupLimit = findDuplicationLimitEffect(eventDef, 'item');
  const requiresUntappedBearer = hasPlayFlag(eventDef, 'tap-bearer-on-play');
  for (const company of companies) {
    for (const charId of company.characters) {
      const ch = player.characters[charId];
      if (!ch) continue;
      if (requiresUntappedBearer && ch.status !== CardStatus.Untapped) continue;
      for (const item of ch.items) {
        const itemDef = defById(state, item.definitionId);
        if (!itemDef || !isItemCard(itemDef)) continue;
        if (itemPlayTarget.filter) {
          const ctx: Record<string, unknown> = {
            target: {
              name: itemDef.name,
              keywords: (itemDef as { keywords?: readonly string[] }).keywords ?? [],
              subtype: (itemDef as { subtype?: string }).subtype,
              corruptionPoints: (itemDef as { corruptionPoints?: number }).corruptionPoints ?? 0,
            },
          };
          if (!matchesCondition(itemPlayTarget.filter, ctx)) {
            logDetail(`Permanent event ${eventDef.name}: item ${itemDef.name} (${item.instanceId as string}) does not match play-target filter`);
            continue;
          }
        }
        if (itemDupLimit && countItemAttachedCopies(state, item.instanceId, eventDef.name) >= itemDupLimit.max) {
          logDetail(`Permanent event ${eventDef.name}: item duplication limit reached on ${itemDef.name} (${item.instanceId as string})`);
          continue;
        }
        logDetail(`Permanent event ${eventDef.name}: playable on item ${itemDef.name} (${item.instanceId as string}) borne by ${cardName(state, ch.definitionId)}`);
        actions.push(viableAction({
          type: 'play-permanent-event', player: playerId, cardInstanceId,
          targetItemInstanceId: item.instanceId,
        }));
      }
    }
  }
  if (actions.length === 0) {
    logDetail(`Permanent event ${eventDef.name}: no eligible item target`);
    actions.push(notPlayable(playerId, cardInstanceId, `${eventDef.name}: no valid item target`));
  }
  return actions;
}

/**
 * Evaluates permanent-event resource cards in hand for play during organization.
 * Permanent resource events can be played directly to the table without a site.
 * Unique permanent events cannot be played if one with the same name is already in play.
 */
export function playPermanentEventActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const player = playerById(state, playerId)!;
  const actions: EvaluatedAction[] = [];

  for (const handCard of player.hand) {
    const cardInstanceId = handCard.instanceId;
    const rawDef = state.cardPool[handCard.definitionId] as HeroResourceEventCard | MinionResourceEventCard | HazardEventCard | undefined;

    // Great Secrets Buried There (dm-63): "you may play this card as a
    // resource on yourself … you and your opponent reverse roles." A
    // permanent hazard-event with `playable-as-resource` never targets a
    // character/site/company, so it is handled as its own minimal branch —
    // the generic hero/minion-resource-event logic below assumes that
    // cardType and would mis-cast this card's definition.
    if (
      rawDef
      && rawDef.cardType === 'hazard-event'
      && rawDef.eventType === 'permanent'
      && hasPlayFlag(rawDef, 'playable-as-resource')
    ) {
      const deckSizeCond = findPlayConditionEffect(rawDef, 'active-player-deck-size');
      if (deckSizeCond?.minDeckSize !== undefined) {
        const deckSize = activePlayerDeckSize(state);
        if (deckSize < deckSizeCond.minDeckSize) {
          logDetail(`${rawDef.name}: playable as a resource only with at least ${deckSizeCond.minDeckSize} cards in play deck (have ${deckSize})`);
          actions.push(notPlayable(playerId, cardInstanceId, `${rawDef.name}: requires at least ${deckSizeCond.minDeckSize} cards in your play deck`));
          continue;
        }
      }
      logDetail(`${rawDef.name}: playable as a resource on yourself`);
      actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId }));
      continue;
    }

    const def = rawDef as HeroResourceEventCard | MinionResourceEventCard | undefined;
    if (!def || (def.cardType !== 'hero-resource-event' && def.cardType !== 'minion-resource-event') || def.eventType !== 'permanent') continue;

    // Rule 5.F1 [FALLEN-WIZARD]: Stage resource permanent-events can only be
    // played during the organization phase. The exceptions are cards that
    // declare their own timing in their text (e.g. "Playable during the site
    // phase") — those target a site and are handled by the site-target branch
    // below. Stage permanent-events that target a character or have no target
    // (e.g. Wizard's Myrmidon wh-84) must not be offered during the
    // movement/hazard phase, where this function is also consulted under the
    // general "any phase" allowance of rule 2.1.1.
    // A permanent-event that declares its own `play-window` is offered only in
    // that window. No News of Our Riding (le-211) declares the after-attack
    // combat window (`phase: "combat"`, `step: "after-attack"`) and is offered
    // solely by the `post-attack-play-offer` resolution — never here, in any
    // phase this emitter is consulted for.
    // An `additional` window (Knowledge of the Enemy dm-147) is an extra play
    // opportunity on top of the ordinary paths, so it never restricts them.
    const playWindow = findCardEffect(def, 'play-window');
    if (playWindow && !playWindow.additional && playWindow.phase !== state.phaseState.phase) {
      logDetail(`Permanent event ${def.name}: play-window restricts it to the ${playWindow.phase} phase (current ${state.phaseState.phase})`);
      continue;
    }

    const bundledReason = bundledOrCombatOnlyPermanentEventReason(def);
    if (bundledReason) {
      logDetail(`Permanent event ${def.name}: ${bundledReason} here`);
      continue;
    }

    const isStageResource = (def as { alignment?: string }).alignment === 'stage';
    if (isStageResource && state.phaseState.phase !== Phase.Organization) {
      logDetail(`Stage permanent-event ${def.name}: only playable during the organization phase (current phase ${state.phaseState.phase})`);
      continue;
    }

    // A permanent-event carrying an `active-company` play-condition declares its
    // own site-phase timing (Delver's Harvest wh-65: "Playable during the site
    // phase if one of your companies enters the Deep Mines site."). Such a card
    // is offered only by the site-phase play path (legal-actions/site.ts),
    // never here — even during the organization phase.
    if (findPlayConditionEffect(def, 'active-company')) {
      logDetail(`Permanent event ${def.name}: site-phase timing (active-company play-condition) — not offered in this phase`);
      continue;
    }

    // play-condition: phase — the card's text names the phase(s) it may be
    // played in ("Playable on a leader during the organization phase" — No More
    // Nonsense le-210). Without this gate a permanent event is offered in the
    // organization phase, the M/H phase (rule 2.1.1) and the site phase alike.
    const phaseCondition = findPlayConditionEffect(def, 'phase');
    if (phaseCondition?.phases && !phaseCondition.phases.includes(state.phaseState.phase)) {
      logDetail(`Permanent event ${def.name}: playable only during [${phaseCondition.phases.join(', ')}] (current phase ${state.phaseState.phase})`);
      continue;
    }

    // Check uniqueness: unique permanent events can't be played if already in play
    if (def.unique) {
      const alreadyInPlay = countCopiesInPlay(state, def.name) > 0;
      if (alreadyInPlay) {
        logDetail(`Permanent event ${def.name}: unique and already in play`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} is unique and already in play`));
        continue;
      }
    }

    // Wizard-specific Stage resources (e.g. Truths of Doom wh-108 "Pallando
    // specific", The Forge-master wh-117 "Saruman specific") are bound to one
    // Fallen-wizard avatar (CoE 1.3.4). Per CoE 2.2.F2 they remain playable for
    // as long as that avatar has NOT been eliminated — the avatar need NOT be in
    // play, so the card can be played even before the Fallen-wizard is first
    // brought into play from the deck. `findFallenWizardAvatarName` resolves the
    // player's declared avatar whether it is in play or still in the
    // deck/hand/discard/sideboard, and returns undefined once it is eliminated.
    const requiredWizard = wizardSpecificName(def);
    if (requiredWizard) {
      const avatarName = findFallenWizardAvatarName(state, player);
      if (avatarName !== requiredWizard) {
        logDetail(`Permanent event ${def.name}: ${requiredWizard}-specific, but player's Fallen-wizard is ${avatarName ?? 'none / eliminated'}`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} is ${requiredWizard}-specific`));
        continue;
      }
    }

    // Check duplication-limit with scope "game": cannot play if a copy is already in play
    const dupLimit = findDuplicationLimitEffect(def, 'game');
    if (dupLimit) {
      // CRF 22 Annotation 11: an in-play copy that is currently being targeted
      // for discard by an unresolved chain entry (e.g. a Twilight canceling this
      // player's Gates of Morning) does not count — the replacement copy may be
      // played in response.
      const copiesInPlay = countCopiesInPlay(state, def.name)
        + countCopiesDeclaredInChain(state, def.name)
        - countCopiesInPlayTargetedForDiscard(state, def.name);
      if (copiesInPlay >= dupLimit.max) {
        logDetail(`Permanent event ${def.name}: cannot be duplicated (${copiesInPlay}/${dupLimit.max} in play)`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} cannot be duplicated`));
        continue;
      }
    }

    // Check duplication-limit with scope "turn": each play leaves a turn-scoped
    // marker constraint (recorded at declaration in `handlePlayPermanentEvent`),
    // so a copy already played this turn blocks another (The White Council wh-35).
    const turnDupLimit = findDuplicationLimitEffect(def, 'turn');
    if (turnDupLimit) {
      const playedThisTurn = countConstraintsFromDefinition(state, def.id, 'turn');
      if (playedThisTurn >= turnDupLimit.max) {
        logDetail(`Permanent event ${def.name}: cannot be duplicated on a given turn (${playedThisTurn} played this turn)`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} cannot be duplicated on a given turn`));
        continue;
      }
    }

    // Check duplication-limit with scope "player": each player independently limited
    const playerDupLimit = findDuplicationLimitEffect(def, 'player');
    if (playerDupLimit) {
      const copiesOwned = countPlayerHeldCopies(state, player, def.name);
      if (copiesOwned >= playerDupLimit.max) {
        logDetail(`Permanent event ${def.name}: player duplication limit reached (${copiesOwned}/${playerDupLimit.max})`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} cannot be duplicated by a given player`));
        continue;
      }
    }

    // play-condition: player-state — a generic DSL condition on the active
    // player's avatar/alignment/stage-point context. Used by Gatherer of
    // Loyalties (wh-70): "Playable if you have more than 3 stage points." and A
    // Strident Spawn (wh-61): "Playable if you are Pallando or Saruman and have
    // 6 or more stage points and a protected Wizardhaven."
    if (!playerStateGateMet(state, player, playerId, def)) {
      logDetail(`Permanent event ${def.name}: play-condition player-state not satisfied (stagePoints=${player.stagePoints})`);
      actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: play condition not met`));
      continue;
    }

    // play-condition: card-in-play — one or more named cards must already be in
    // the **playing player's own** play area (attachment-aware: `cardsInPlay`,
    // his characters, and the items/hazards they bear, so a stage
    // permanent-event placed "on the avatar" counts). An opponent's copy never
    // satisfies "if <card> is in play" on a resource permanent-event, mirroring
    // the faction gate in `legal-actions/site.ts`. Every such condition is
    // checked, so a card may require several named cards at once. Used by
    // Oromë's Warders (wh-94): "Playable on Alatar if Join the Hunt is in play."
    const cardInPlayConditions = findPlayConditionEffects(def, 'card-in-play');
    let missingRequiredCard: string | undefined;
    for (const cond of cardInPlayConditions) {
      if (cond.cardName && !isCardNameInPlayForPlayer(state, player, cond.cardName)) {
        missingRequiredCard = cond.cardName;
        break;
      }
    }
    if (missingRequiredCard) {
      logDetail(`Permanent event ${def.name}: play-condition card-in-play requires ${missingRequiredCard} in play`);
      actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires ${missingRequiredCard} in play`));
      continue;
    }

    // Wizard's Trove (wh-85) family: `play-with-stored-card` /
    // `storage-site-transfer`. Such a card is only playable in one of its
    // combo modes — never as a bare permanent event — so the branch always
    // `continue`s. Stage timing (organization phase only) was enforced above.
    const playWithStored = findCardEffect(def, 'play-with-stored-card');
    const storageTransfer = findCardEffect(def, 'storage-site-transfer');
    if (playWithStored || storageTransfer) {
      let anyMode = false;

      // Site matcher mirroring the site play-target context: the site
      // definition extended with `regionType` and `effectiveSiteType`, so
      // "one of your Wizardhavens [{H}]" filters match dynamically converted
      // sites (Hidden Haven wh-75 family) as well as printed havens.
      const siteMatchesFilter = (
        siteDefId: CardDefinitionId,
        filter: import('../../types/effects.js').Condition | undefined,
        siteInstanceId?: CardInstanceId,
      ): boolean => {
        const siteDef = defById(state, siteDefId);
        if (!siteDef || !isSiteCard(siteDef)) return false;
        if (!filter) return true;
        return matchesCondition(filter, buildSiteFilterContext(state, siteDef, siteInstanceId));
      };

      // Mode 1 — play-with-stored-card: the companion (e.g. The White Tree)
      // must be in hand, and the required card (e.g. Sapling of the White
      // Tree) must be stored (`storedAtSite`) at a filter-matching site.
      if (playWithStored) {
        const companion = player.hand.find(c => defById(state, c.definitionId)?.name === playWithStored.cardName);
        if (!companion) {
          logDetail(`Permanent event ${def.name}: companion "${playWithStored.cardName}" not in hand`);
        } else {
          for (const stored of player.killPile) {
            if (!stored.storedAtSite) continue;
            const storedDef = defById(state, stored.definitionId);
            if (storedDef?.name !== playWithStored.requiresStored) continue;
            if (!siteMatchesFilter(stored.storedAtSite, playWithStored.siteFilter)) {
              logDetail(`Permanent event ${def.name}: "${playWithStored.requiresStored}" is stored at ${stored.storedAtSite as string}, which does not match the site filter`);
              continue;
            }
            logDetail(`Permanent event ${def.name}: playable with "${playWithStored.cardName}" at ${stored.storedAtSite as string} — "${playWithStored.requiresStored}" is stored there`);
            anyMode = true;
            actions.push(viableAction({
              type: 'play-permanent-event',
              player: playerId,
              cardInstanceId,
              targetSiteDefinitionId: stored.storedAtSite,
              companionCardInstanceId: companion.instanceId,
            }));
          }
        }
      }

      // Mode 2 — storage-site-transfer: one action per (item, bearer) pair in
      // a company at a filter-matching site, for items that score their own
      // declared MP from storage (`storable-at` with `marshallingPoints` —
      // the "marshalling point card" reading).
      if (storageTransfer) {
        for (const company of player.companies) {
          if (!company.currentSite) continue;
          const siteDefId = company.currentSite.definitionId;
          if (!siteMatchesFilter(siteDefId, storageTransfer.siteFilter, company.currentSite.instanceId)) continue;
          for (const charInstId of company.characters) {
            const char = player.characters[charInstId];
            if (!char) continue;
            for (const item of char.items) {
              const itemDef = defById(state, item.definitionId);
              if (!itemDef) continue;
              const storable = findCardEffect(itemDef, 'storable-at');
              if (!storable || storable.marshallingPoints === undefined) continue;
              logDetail(`Permanent event ${def.name}: storage transfer of ${itemDef.name} to ${siteDefId as string}`);
              anyMode = true;
              actions.push(viableAction({
                type: 'play-permanent-event',
                player: playerId,
                cardInstanceId,
                targetSiteDefinitionId: siteDefId,
                storeItemInstanceId: item.instanceId,
                storeCharacterId: charInstId,
              }));
            }
          }
        }
      }

      if (!anyMode) {
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no valid play mode (stored-card combo or storage transfer)`));
      }
      continue;
    }

    // play-target DSL: cards targeting a site.
    const sitePlayTarget = def.effects?.find(
      (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'site',
    );
    if (sitePlayTarget) {
      // Rule 5.F1 [FALLEN-WIZARD]: Stage resource permanent-events are played
      // during the organization phase only. A site-targeting Stage resource
      // (The Fortress of Isen wh-68, Fortress of the Towers wh-69, Guarded
      // Haven wh-74, Double-dealing wh-66, Saruman's Machinery wh-120) is
      // offered here against any of the player's companies whose current site
      // matches the play-target filter; playing it binds the card to that site.
      // Caverns Unchoked (ba-51) is a Balrog resource permanent-event that
      // likewise declares organization-phase-on-site timing (via its
      // `surface-region-adjacency` effect). Non-Stage site-targeting permanent
      // events without such a marker (e.g. hero events erratated "Playable
      // during the site phase") are handled by the site phase instead.
      const isCavernsUnchoked = hasCardEffect(def, 'surface-region-adjacency');
      const orgPhaseSiteTiming = isStageResource || isCavernsUnchoked;

      // The White Tree (tw-348) is the sole card combining a site play-target
      // with a `discard-named-card` play-condition: "Sage only at Minas
      // Tirith. Playable only if you discard a Sapling of the White Tree…"
      // Unlike the site-tapping / attack-triggering events handled below (and
      // by legal-actions/site.ts), its text declares no site-phase timing, so
      // under rule 2.1.1 it is playable during any phase — it is evaluated
      // directly here rather than deferred to the site phase.
      const discardNamedCardCond = findPlayConditionEffect(def, 'discard-named-card');
      if (!orgPhaseSiteTiming && discardNamedCardCond?.cardName) {
        const targetCardName = discardNamedCardCond.cardName;
        const charPlayTarget = def.effects?.find(
          (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'character',
        );
        let anyPlayable = false;
        for (const { company, siteDefId, siteDef } of companiesAtMatchingSite(state, player, def, sitePlayTarget)) {
          const charFilter = charPlayTarget?.filter;
          if (charFilter) {
            const hasEligibleChar = company.characters.some(charId => {
              const ch = player.characters[charId];
              const charDef = ch && defById(state, ch.definitionId);
              if (!ch || !charDef || !isCharacterCard(charDef)) return false;
              const ctx = { target: { skills: getEffectiveSkills(state, ch, charDef) } };
              return matchesCondition(charFilter, ctx);
            });
            if (!hasEligibleChar) {
              logDetail(`Permanent event ${def.name}: no eligible character at ${siteDef.name}`);
              continue;
            }
          }

          const discardCandidates = namedDiscardCandidates(state, player, company, discardNamedCardCond);
          if (discardCandidates.length === 0) {
            logDetail(`Permanent event ${def.name}: no ${targetCardName} available to discard at ${siteDef.name}`);
            continue;
          }
          anyPlayable = true;
          for (const dc of discardCandidates) {
            logDetail(`Permanent event ${def.name}: playable at ${siteDef.name} (discard ${dc.instanceId as string} from ${dc.source})`);
            actions.push(viableAction({
              type: 'play-permanent-event', player: playerId, cardInstanceId,
              targetSiteDefinitionId: siteDefId,
              discardCardInstanceId: dc.instanceId,
            }));
          }
        }
        if (!anyPlayable) {
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no eligible site/character or no ${targetCardName} to discard`));
        }
        continue;
      }

      // Return of the King (tw-316): "Only playable in Minas Tirith and only
      // if Denethor II is not in play." Like The White Tree above, its text
      // declares no site-phase timing and it has no tapping/attack/transform
      // mechanics tying it to the site's play-resources step, so under rule
      // 2.1.1 it is playable during any phase as soon as the company is at
      // the matching site — evaluated directly here rather than deferred to
      // the site phase (which would wrongly require `enter-site` first even
      // though the card never asked for that). "At the matching site" per
      // rule 2.IV.5 excludes a company that moved there this turn but hasn't
      // yet reached its own site phase (see `isCompanyAtSite`) — a company
      // is "en route", not at any site, for the rest of the movement/hazard
      // phase after its site card is revealed.
      const cardNotInPlayConds = findPlayConditionEffects(def, 'card-not-in-play');
      if (!orgPhaseSiteTiming && cardNotInPlayConds.length > 0) {
        const charPlayTarget = def.effects?.find(
          (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'character',
        );
        let blockedByCardInPlay = false;
        for (const cond of cardNotInPlayConds) {
          if (cond.cardName && isCardNameInPlayOrCharacters(state, cond.cardName)) {
            logDetail(`Permanent event ${def.name}: blocked because ${cond.cardName} is in play`);
            actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: cannot be played while ${cond.cardName} is in play`));
            blockedByCardInPlay = true;
            break;
          }
        }
        if (blockedByCardInPlay) continue;

        let anyPlayable = false;
        for (const { company, siteDefId, siteDef } of companiesAtMatchingSite(state, player, def, sitePlayTarget)) {
          if (!isCompanyAtSite(state, player, company)) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} moved this turn and is not yet "at" its site (rule 2.IV.5)`);
            continue;
          }
          const charFilter = charPlayTarget?.filter;
          let targetCharacterId: CardInstanceId | undefined;
          if (charFilter) {
            const eligibleCharId = company.characters.find(charId => {
              const ch = player.characters[charId];
              const charDef = ch && defById(state, ch.definitionId);
              if (!ch || !charDef || !isCharacterCard(charDef)) return false;
              const ctx = { target: { name: charDef.name, skills: getEffectiveSkills(state, ch, charDef) } };
              return matchesCondition(charFilter, ctx);
            });
            if (!eligibleCharId) {
              logDetail(`Permanent event ${def.name}: no eligible character at ${siteDef.name}`);
              continue;
            }
            targetCharacterId = eligibleCharId;
          }
          anyPlayable = true;
          logDetail(`Permanent event ${def.name}: playable at ${siteDef.name}`);
          actions.push(viableAction({
            type: 'play-permanent-event', player: playerId, cardInstanceId,
            targetSiteDefinitionId: siteDefId,
            ...(targetCharacterId ? { targetCharacterId } : {}),
          }));
        }
        if (!anyPlayable) {
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no eligible site/character target`));
        }
        continue;
      }

      // Fireworks (dm-130): "Ritual. Playable on an untapped sage at a
      // tapped Border-hold [{B}] or Free-hold [{F}]." It is the sole card
      // combining a site play-target + character play-target with a
      // rolled `untap-target` effect. Its site-tapping siblings (Rescue
      // Prisoners tw-315, Andúril tw-192, Reforging tw-314, …) all print
      // "during the site phase" on their card text and are correctly
      // deferred to the site phase's play-resources step (legal-actions/
      // site.ts) below. Fireworks' text declares no such restriction, so
      // under rule 2.1.1 it is playable during any phase as long as the
      // sage is still untapped and the site is still tapped from an
      // earlier site phase — evaluated directly here, mirroring Return of
      // the King above. Like Return of the King, "at a tapped Border-hold"
      // excludes a company that is en route (CRF 22 Annotation 25, see
      // `isCompanyAtSite`): once a moving company's new site is revealed it
      // is not at any site — neither its stale origin nor its destination —
      // for the rest of the movement/hazard phase.
      if (!orgPhaseSiteTiming && findCardEffect(def, 'untap-target')?.roll) {
        const charPlayTarget = def.effects?.find(
          (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'character',
        );
        let anyPlayable = false;
        for (const { company, currentSite, siteDefId, siteDef } of companiesAtMatchingSite(state, player, def, sitePlayTarget)) {
          if (!isCompanyAtSite(state, player, company)) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} is en route and not at any site (CRF 22 Annotation 25)`);
            continue;
          }
          if (hasPlayFlag(def, 'tapped-site-only') && currentSite.status !== CardStatus.Tapped) {
            logDetail(`Permanent event ${def.name}: site ${siteDef.name} is not tapped`);
            continue;
          }
          const charFilter = charPlayTarget?.filter;
          if (charFilter) {
            // Emit one action per eligible character rather than picking the
            // first match — with multiple eligible sages in the company
            // (e.g. Bilbo and Pallando both untapped), the player must be
            // able to choose which one bears the card.
            const eligibleCharIds = company.characters.filter(charId => {
              const ch = player.characters[charId];
              const charDef = ch && defById(state, ch.definitionId);
              if (!ch || !charDef || !isCharacterCard(charDef)) return false;
              const ctx = { target: { name: charDef.name, skills: getEffectiveSkills(state, ch, charDef), status: ch.status } };
              return matchesCondition(charFilter, ctx);
            });
            if (eligibleCharIds.length === 0) {
              logDetail(`Permanent event ${def.name}: no eligible character at ${siteDef.name}`);
              continue;
            }
            anyPlayable = true;
            for (const targetCharacterId of eligibleCharIds) {
              logDetail(`Permanent event ${def.name}: playable at ${siteDef.name} (any phase, current ${state.phaseState.phase}, character ${targetCharacterId as string})`);
              actions.push(viableAction({
                type: 'play-permanent-event', player: playerId, cardInstanceId,
                targetSiteDefinitionId: siteDefId,
                targetCharacterId,
              }));
            }
            continue;
          }
          anyPlayable = true;
          logDetail(`Permanent event ${def.name}: playable at ${siteDef.name} (any phase, current ${state.phaseState.phase})`);
          actions.push(viableAction({
            type: 'play-permanent-event', player: playerId, cardInstanceId,
            targetSiteDefinitionId: siteDefId,
          }));
        }
        if (!anyPlayable) {
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no eligible site/character target`));
        }
        continue;
      }

      // Hall of Fire (dm-134): "Playable on a Haven [{H}]." Its effect is a
      // future trigger (`on-event: company-mh-end-at-site`) that fires later,
      // at the end of any company's movement/hazard phase at the bound haven
      // — playing the card itself needs neither an entered site nor a tap.
      // Like Return of the King / Fireworks above, its text declares no
      // site-phase timing, so under rule 2.1.1 it is playable during any
      // phase as long as a company is at a matching site — evaluated
      // directly here rather than deferred to the site phase.
      const havenRestoreTrigger = def.effects?.some(e => e.type === 'on-event' && e.event === 'company-mh-end-at-site');
      // Hidden Haven (wh-75): "Playable on a non-Dragon's lair Ruins & Lairs
      // in a Wilderness, Border-land, or Shadow-land." converts the site into
      // one of the player's Wizardhavens via a `wizardhaven-conversion`
      // constraint (`on-event: self-enters-play`). Its card text declares no
      // site-phase timing — under rule 2.1.1 it is playable during any phase
      // as long as a company is at a matching site, exactly like Return of
      // the King / Fireworks / Hall of Fire (game msnfzusi-73w1gh, seq
      // 725: the engine wrongly restricted it to the site phase, blocking it
      // during the organization phase for a company that had stayed put).
      const wizardhavenConversionTrigger = def.effects?.some(
        e => e.type === 'on-event' && e.event === 'self-enters-play'
          && e.apply.type === 'add-constraint' && e.apply.constraint === 'wizardhaven-conversion',
      );
      // Houses of Healing (td-125): "Playable on a Free-hold [{F}]. Site
      // becomes a Haven [{H}] for the purposes of healing." adds a
      // purpose-scoped `site-type-override` (`purpose: "healing"`). Like
      // Hidden Haven, its text declares no site-phase timing, so under rule
      // 2.1.1 it is playable during any phase (game muhitj63-yvcsmg, seq
      // 756: the engine wrongly restricted it to the site phase). The
      // general-purpose overrides (Rebuild the Town dm-155, Hold Rebuilt and
      // Repaired as-88) print "Playable during the site phase" and carry no
      // `purpose`, so they stay deferred to the site phase.
      const purposeSiteOverrideTrigger = def.effects?.some(
        e => e.type === 'on-event' && e.event === 'self-enters-play'
          && e.apply.type === 'add-constraint' && e.apply.constraint === 'site-type-override'
          && e.apply.purpose !== undefined,
      );
      if (!orgPhaseSiteTiming && (havenRestoreTrigger || wizardhavenConversionTrigger || purposeSiteOverrideTrigger)) {
        // play-condition: card-stored-at-site — Mallorn (dm-148): "Playable
        // at Bag End only if Earth of Galadriel's Orchard is stored there."
        // The named card must be in the player's marshalling-point pile with
        // `storedAtSite` bound to the target site (game mv4dh4bv-qtuwtm, seq
        // 965: Mallorn was played while the Earth was still carried as an item).
        const cardStoredAtSiteCond = findPlayConditionEffect(def, 'card-stored-at-site');
        let anyPlayable = false;
        for (const { siteDefId, siteDef } of companiesAtMatchingSite(state, player, def, sitePlayTarget)) {
          if (cardStoredAtSiteCond?.cardName) {
            const requiredName = cardStoredAtSiteCond.cardName;
            const stored = player.killPile.some(c =>
              c.storedAtSite === siteDefId && defById(state, c.definitionId)?.name === requiredName);
            if (!stored) {
              logDetail(`Permanent event ${def.name}: requires "${requiredName}" stored at ${siteDef.name} — not satisfied`);
              continue;
            }
          }
          anyPlayable = true;
          logDetail(`Permanent event ${def.name}: playable at ${siteDef.name} (any phase, current ${state.phaseState.phase})`);
          actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetSiteDefinitionId: siteDefId }));
        }
        if (!anyPlayable) {
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no eligible site target`));
        }
        continue;
      }

      if (!orgPhaseSiteTiming) {
        logDetail(`Permanent event ${def.name}: requires a site target — only playable during the site phase`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} can only be played during the site phase`));
        continue;
      }
      // Caverns Unchoked (ba-51) is "Playable ... during the organization
      // phase." Stage resources are already blocked outside the organization
      // phase above; block the non-stage Caverns Unchoked here too so the
      // rule-2.1.1 "any phase" allowance does not offer it during movement/hazard.
      if (isCavernsUnchoked && state.phaseState.phase !== Phase.Organization) {
        logDetail(`Permanent event ${def.name}: only playable during the organization phase (current ${state.phaseState.phase})`);
        continue;
      }

      // play-condition: site-protected — the bound site must already carry a
      // `site-protected` constraint owned by this player (Saruman's Machinery
      // wh-120: "Playable on your protected Isengard or The White Towers").
      const siteProtectedCond = findPlayConditionEffect(def, 'site-protected');
      const supportersInRegionCond = findPlayConditionEffect(def, 'supporters-in-region');
      const siteDupLimit = findDuplicationLimitEffect(def, 'site');
      let anySite = false;
      // The shared site play-target context (see `companiesAtMatchingSite`)
      // is the site definition plus its region type, its *effective* type
      // after any wizardhaven-conversion / site-type-override, and the
      // Wizardhaven / protected flags — so filters like Hidden Haven's region
      // gate or Guarded Haven's "your Wizardhaven [{H}]" match dynamically
      // converted sites.
      for (const { siteDefId, siteDef } of companiesAtMatchingSite(state, player, def, sitePlayTarget)) {
        if (siteProtectedCond) {
          const protectedForPlayer = isSiteProtectedForPlayer(state, siteDefId, playerId);
          if (!protectedForPlayer) {
            logDetail(`Permanent event ${def.name}: site ${siteDef.name} is not protected for ${playerId as string}`);
            continue;
          }
        }
        if (siteDupLimit) {
          const copiesAtSite = countPermanentEventCopiesAtSite(state, def.name, siteDefId)
            + countPermanentEventCopiesDeclaredInChainAtSite(state, def.name, siteDefId);
          if (copiesAtSite >= siteDupLimit.max) {
            logDetail(`Permanent event ${def.name}: site duplication limit reached at ${siteDef.name}`);
            continue;
          }
        }
        // play-condition: supporters-in-region — Girdle of Radagast (wh-110):
        // "… 6 allies and/or unique factions in play (the factions must be
        // playable at sites in the Wizardhaven's region or adjacent regions)."
        if (supportersInRegionCond?.min !== undefined) {
          const supporters = girdleSupporterCount(state, player, siteDef);
          if (supporters < supportersInRegionCond.min) {
            logDetail(`Permanent event ${def.name}: only ${supporters} supporter(s) for ${siteDef.name} region, need ${supportersInRegionCond.min}`);
            continue;
          }
        }
        anySite = true;
        logDetail(`Permanent event ${def.name}: playable on site ${siteDef.name}`);
        actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetSiteDefinitionId: siteDefId }));
      }
      if (!anySite) {
        logDetail(`Permanent event ${def.name}: no company at a matching site`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid site target`));
      }
      continue;
    }

    // play-condition: card-not-in-play — blocked if any named card is in play.
    // A card may declare several such conditions (Bade to Rule le-167 forbids
    // both The Lidless Eye le-203 and its sibling Sauron ba-43), so every
    // card-not-in-play condition is checked, not just the first.
    const cardNotInPlayConditions = getCardEffects(def).filter(
      (e): e is import('../../types/effects.js').PlayConditionEffect =>
        e.type === 'play-condition' && e.requires === 'card-not-in-play' && !!e.cardName,
    );
    let blockedByCardInPlay = false;
    for (const cardNotInPlayCondition of cardNotInPlayConditions) {
      const blockerName = cardNotInPlayCondition.cardName!;
      if (isCardNameInPlayOrCharacters(state, blockerName)) {
        logDetail(`Permanent event ${def.name}: blocked because ${blockerName} is in play`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: cannot be played while ${blockerName} is in play`));
        blockedByCardInPlay = true;
        break;
      }
    }
    if (blockedByCardInPlay) continue;

    // play-target DSL: character-targeting permanent events get one action per qualifying character
    const playTarget = def.effects?.find(
      (e): e is PlayTargetEffect => e.type === 'play-target',
    );

    // Item-targeting permanent events (Barrow-blade dm-119: "play this with
    // the Dagger [of Westernesse]") declare their own site-phase timing and
    // are handled entirely by the site-phase path (legal-actions/site.ts),
    // which validates the site-type play-condition, taps the bearer, and
    // attaches the card to a specific item. Excluded here so rule 2.1.1's
    // "any phase" allowance does not let it fall through to the generic
    // untargeted fallback below and be offered without a site or item.
    //
    // An item-targeting event that declares no site restriction (Free to
    // Choose dm-133: "Playable on an item that normally gives 3 corruption
    // points or more") is playable in any phase of the player's turn (rule
    // 2.1.1) on any item borne by one of their characters.
    if (playTarget?.target === 'item') {
      if (findPlayConditionEffect(def, 'site-type') || hasPlayFlag(def, 'tap-bearer-on-play')) {
        logDetail(`Permanent event ${def.name}: item-targeting with site-phase timing — only playable during the site phase`);
        continue;
      }
      actions.push(...itemTargetPermanentEventActions(state, playerId, cardInstanceId, def, player.companies));
      continue;
    }

    if (playTarget?.target === 'character') {
      const opposedRollEffect = def.effects?.find(
        (e): e is import('../../types/effects.js').OpposedRollEffect => e.type === 'opposed-roll',
      );
      const charDupLimit = findDuplicationLimitEffect(def, 'character');
      const companyDupLimit = findDuplicationLimitEffect(def, 'company');
      // play-condition: site-type — the character's company must be at one of the required site types
      const siteTypeCondition = findPlayConditionEffect(def, 'site-type');
      // play-condition: same-site-has-character-race — a company at the same site must have a character of the given race
      const sameSiteRaceCondition = findPlayConditionEffect(def, 'same-site-has-character-race');
      // play-condition: site-path — the character's own company must be the M/H phase's
      // currently-active *moving* company, and its resolved site path must satisfy the
      // condition (e.g. Herb-lore dm-136: "at least one Wilderness in his site path").
      // Combined with a `play-window { phase: "movement-hazard" }`, this realizes
      // "Playable on <character> while moving during his movement/hazard phase".
      const sitePathCondition = findPlayConditionEffect(def, 'site-path');
      // play-condition: company-context — a generic DSL condition on the target
      // character's company (To Fealty Sworn ba-33). No site-phase flags are
      // folded in here, so only site-independent alternatives can match.
      const companyContextCondition = findPlayConditionEffect(def, 'company-context');
      // The player's revealed avatar, so a `play-target` filter can express
      // "on your Ringwraith"/"on your Wizard" (While the Yellow Face Sleeps
      // le-255) as `target.isRevealedAvatar`. Ringwraith *followers* are
      // avatar-race characters too, but they are controlled by the revealed
      // avatar rather than being it — `findPlayerAvatar` returns only the
      // generally-controlled one, so followers never match.
      const revealedAvatarId = findPlayerAvatar(state, player)?.instanceId;
      // play-target `phases` — a per-mode phase gate (Bade to Rule le-167:
      // "Playable at a Darkhaven during the organization phase on your
      // Ringwraith. … Alternatively, playable if your Ringwraith is not in
      // play."). Outside the named phases the targeted candidates are not
      // offered, but the untargeted play-option fallback below keeps its
      // rule-2.1.1 any-phase allowance — so this cannot use the card-level
      // `play-condition requires:phase` gate, which would suppress both modes.
      const targetModeAllowed = !playTarget.phases
        || playTarget.phases.includes(state.phaseState.phase);
      if (!targetModeAllowed) {
        logDetail(`Permanent event ${def.name}: targeted mode playable only during [${playTarget.phases.join(', ')}] (current phase ${state.phaseState.phase}) — only the untargeted fallback may apply`);
      }
      let anyTarget = false;
      for (const company of targetModeAllowed ? player.companies : []) {
        if (companyContextCondition?.condition
          && !matchesCompanyContextCondition(state, player, company, companyContextCondition.condition)) {
          logDetail(`Permanent event ${def.name}: company ${company.id as string} does not satisfy company-context play-condition`);
          continue;
        }
        if (siteTypeCondition) {
          const siteDef = company.currentSite ? defById(state, company.currentSite.definitionId) : null;
          const companySiteType = siteDef && 'siteType' in siteDef ? (siteDef as { siteType: string }).siteType : null;
          if (!companySiteType || !siteTypeCondition.siteTypes?.includes(companySiteType)) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} not at required site type [${siteTypeCondition.siteTypes?.join(', ') ?? '?'}] (actual: ${companySiteType ?? 'none'})`);
            continue;
          }
        }
        if (sitePathCondition) {
          const mhPs = state.phaseState as import('../../types/state-phases.js').MovementHazardPhaseState;
          const isActiveMovingCompany = mhPs.phase === Phase.MovementHazard && mhPs.siteRevealed
            && player.companies[mhPs.activeCompanyIndex]?.id === company.id;
          if (!isActiveMovingCompany) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} is not the M/H phase's currently-moving company — site-path condition not evaluable`);
            continue;
          }
          const sitePathCtx = { sitePath: regionTypeCounts(mhPs.resolvedSitePath) };
          if (sitePathCondition.condition && !matchesCondition(sitePathCondition.condition, sitePathCtx)) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} site path does not satisfy site-path play-condition`);
            continue;
          }
        }
        if (sameSiteRaceCondition?.race) {
          const requiredRace = sameSiteRaceCondition.race;
          const companySiteId = company.currentSite?.definitionId;
          const racePresent = player.companies.some(otherCompany => {
            if (!companySiteId || otherCompany.currentSite?.definitionId !== companySiteId) return false;
            return otherCompany.characters.some(cId => {
              const ch = player.characters[cId];
              if (!ch) return false;
              const cDef = defById(state, ch.definitionId);
              return cDef && 'race' in cDef && (cDef as { race?: Race }).race === requiredRace;
            });
          });
          if (!racePresent) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} has no ${requiredRace} at the same site`);
            continue;
          }
        }
        if (companyDupLimit) {
          const copiesInCompany = countAttachedInCompany(state, player, company, def.name, 'items');
          if (copiesInCompany >= companyDupLimit.max) {
            logDetail(`Permanent event ${def.name}: company duplication limit reached (${copiesInCompany}/${companyDupLimit.max})`);
            continue;
          }
        }
        const companySkills = company.characters.flatMap(cId => {
          const ch = player.characters[cId];
          if (!ch) return [];
          const cDef = defById(state, ch.definitionId);
          return cDef && isCharacterCard(cDef) ? getEffectiveSkills(state, ch, cDef) : [];
        });
        // True if the company contains any character who can use shadow-magic:
        // ringwraiths can use it by default; others need the "shadow-magic" skill.
        const hasShadowMagicUser = company.characters.some(cId => {
          const ch = player.characters[cId];
          if (!ch) return false;
          const cDef = defById(state, ch.definitionId);
          if (!cDef || !isCharacterCard(cDef)) return false;
          if ((cDef as { race?: Race }).race === Race.Ringwraith) return true;
          return getEffectiveSkills(state, ch, cDef as { skills?: readonly string[] }).includes('shadow-magic');
        });
        for (const charId of company.characters) {
          const charData = player.characters[charId];
          if (!charData) continue;
          const charDef = defById(state, charData.definitionId);
          if (!charDef || !isCharacterCard(charDef)) continue;
          if (playTarget.filter) {
            const itemKeywords = itemKeywordsOf(state, charData.items);
            const itemNames = defNamesOf(state, charData.items);
            // Names of permanent/short events attached to this character via
            // `CardInPlay.attachedTo` (distinct from `items`/`itemNames` —
            // e.g. Sacrifice of Form tw-321 reattaches this way once its
            // Wizard returns to play; see `sacrifice-of-form.ts`). Lets a
            // play-target filter gate on "a Wizard with Sacrifice of Form"
            // (The White Wizard wh-36) via
            // `{ "target.attachedEventNames": { "$includes": "Sacrifice of Form" } }`.
            const attachedEventNames = defNamesOf(state, cardsAttachedToCharacter(player.cardsInPlay, charId));
            const ctx = {
              target: {
                race: charDef.race,
                status: charData.status,
                skills: getEffectiveSkills(state, charData, charDef),
                name: charDef.name,
                // Mind cost of the character (null for avatars). Lets a card
                // gate on the printed mind, e.g. Awaiting the Call (le-165)
                // "on a character with a mind of 6 or less".
                mind: charDef.mind,
                // Includes keywords granted by borne cards, e.g. leader from
                // By the Ringwraith's Word (le-174) for Smart and Secret (le-229).
                keywords: characterKeywordsOf(state, charData, charDef),
                itemKeywords,
                itemNames,
                attachedEventNames,
                isAvatar: isAvatarCharacter(charDef),
                isRevealedAvatar: revealedAvatarId === charId,
                // Printed site types of the character's home sites, so a filter
                // can gate on "who has a Border-hold or Free-hold as a home
                // site" (Faithless Steward as-83).
                homeSiteTypes: characterHomeSiteTypes(state, charDef),
                // King under the Mountain (td-126): the Dragon lair site
                // (definition id) where this character's company defeated an
                // at-home Dragon manifestation attack, if any — recorded in
                // `combat-finalize.ts`. Lets a `play-target` filter express
                // "if his company has defeated an at home Dragon manifestation
                // attack" as `{ "$exists": true }`.
                dragonAtHomeVictorySiteId: charData.dragonAtHomeVictorySiteId,
              },
              company: { skills: companySkills, hasShadowMagicUser },
            };
            if (!matchesCondition(playTarget.filter, ctx)) continue;
          }
          if (charDupLimit) {
            const copiesOnChar = charData.items.filter(item => {
              const iDef = defById(state, item.definitionId);
              return iDef && iDef.name === def.name;
            }).length;
            if (copiesOnChar >= charDupLimit.max) {
              logDetail(`Permanent event ${def.name}: duplication limit on ${charDef.name}`);
              continue;
            }
          }
          // opposed-roll (No More Nonsense le-210): "Choose another character
          // in the company and do the same." The second roller is picked at
          // play time, so cross this target with every *other* character in its
          // company; a company with no other character offers no play at all.
          if (opposedRollEffect?.opponent === 'chosen-company-member') {
            const others = company.characters.filter(otherId => otherId !== charId && player.characters[otherId]);
            if (others.length === 0) {
              logDetail(`Permanent event ${def.name}: ${charDef.name} has no other character in his company to roll against`);
              continue;
            }
            for (const otherId of others) {
              anyTarget = true;
              logDetail(`Permanent event ${def.name}: playable on ${charDef.name} opposed by ${cardName(state, player.characters[otherId].definitionId)}`);
              actions.push(viableAction({
                type: 'play-permanent-event', player: playerId, cardInstanceId,
                targetCharacterId: charId, opposedCharacterId: otherId,
              }));
            }
            continue;
          }
          anyTarget = true;
          logDetail(`Permanent event ${def.name}: playable on ${charDef.name}`);
          actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetCharacterId: charId }));
        }
      }
      if (!anyTarget) {
        // play-option { untargeted: true }: an alternative mode that needs no
        // character target at all when its `when` condition holds (Bade to
        // Rule le-167: "Alternatively, playable if your Ringwraith is not in
        // play."). Evaluated against the same player-state context as the
        // `player-state` play-condition above, since the option's `when`
        // describes the *player's* situation, not a specific target. The card
        // enters play bare in `cardsInPlay` and, for le-167, later attaches
        // itself via `on-event: avatar-enters-play`.
        const untargetedOption = def.effects?.find(
          (e): e is import('../../types/effects.js').PlayOptionEffect =>
            e.type === 'play-option' && e.untargeted === true,
        );
        const untargetedApplies = untargetedOption
          && (!untargetedOption.when || matchesCondition(untargetedOption.when, buildPlayerStateContext(state, player, playerId)));
        if (untargetedApplies) {
          logDetail(`Permanent event ${def.name}: no matching character target — untargeted play-option "${untargetedOption.id}" applies`);
          actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId }));
        } else {
          logDetail(`Permanent event ${def.name}: no valid target`);
          actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid target`));
        }
      }
      continue;
    }

    // play-target DSL: company-targeting permanent events get one action per qualifying company
    if (playTarget?.target === 'company') {
      // A company-bound event with a site-phase `play-window` ("Playable on a
      // company … during the site phase" — Into the Smoking Cone dm-146) is
      // playable only on the company taking its site phase, at its
      // play-resources step; `playResourcesActions` (legal-actions/site.ts)
      // offers it there.
      if (playWindow?.phase === Phase.Site) {
        logDetail(`Permanent event ${def.name}: site-phase company event — offered by the play-resources step, not here`);
        continue;
      }
      const companyDupLimit = findDuplicationLimitEffect(def, 'company');
      // MEWH §9: a Fallen-wizard may not play a hero resource permanent-event on
      // a company containing an Orc or Troll.
      const heroEventForFw = player.alignment === 'fallen-wizard'
        && (def as { alignment?: string }).alignment === 'wizard';
      let anyTarget = false;
      for (const company of player.companies) {
        if (!company.currentSite) continue;
        if (heroEventForFw && companyHasOrcOrTroll(state, company, player)) {
          logDetail(`Permanent event ${def.name}: hero resource cannot be played on company ${company.id as string} — contains an Orc/Troll (MEWH §9)`);
          continue;
        }
        // Stormcrow (td-73): "No such cards may be played on each Wizard's
        // company." A resource permanent-event played on the company as a whole
        // is barred from any company containing a prohibited race (a Wizard).
        if (isCompanyEventPlayProhibited(state, player, company)) {
          logDetail(`Permanent event ${def.name}: cannot be played on company ${company.id as string} — a Stormcrow-style effect prohibits company events there`);
          continue;
        }
        const siteDef = defById(state, company.currentSite.definitionId);
        if (!siteDef || !('siteType' in siteDef)) continue;
        const siteType = (siteDef as { siteType: string }).siteType;
        // Count members: characters + allies attached to all characters
        const allyCount = company.characters.reduce((sum, cId) => {
          const ch = player.characters[cId];
          return sum + (ch ? ch.allies.length : 0);
        }, 0);
        const memberCount = company.characters.length + allyCount;
        // Company duplication limit: check cardsInPlay bound to this company,
        // plus any not-yet-resolved copy still sitting on the chain (see
        // countCompanyBoundCopiesDeclaredInChain doc comment).
        if (companyDupLimit) {
          const existingCopies = countCompanyBoundCopies(state, def.name, company.id)
            + countCompanyBoundCopiesDeclaredInChain(state, def.name, company.id);
          if (existingCopies >= companyDupLimit.max) {
            logDetail(`Permanent event ${def.name}: company duplication limit reached on ${company.id as string} (${existingCopies}/${companyDupLimit.max})`);
            continue;
          }
        }
        if (playTarget.filter) {
          const overt = !isCovertCompany(company, player, state);
          const orcCount = company.characters.reduce((n, cId) => {
            const ch = player.characters[cId];
            if (!ch) return n;
            const cDef = defById(state, ch.definitionId);
            return n + (cDef && 'race' in cDef && (cDef as { race: Race }).race === Race.Orc ? 1 : 0);
          }, 0);
          const hasRingwraith = company.characters.some(cId => {
            const ch = player.characters[cId];
            if (!ch) return false;
            const cDef = defById(state, ch.definitionId);
            return cDef && 'race' in cDef && (cDef as { race: Race }).race === Race.Ringwraith;
          });
          const hasWizard = companyHasWizard(state, player, company);
          // Wondrous Maps (td-171) / Refuge (td-145): "on a company [not
          // already moving]" — a company that has already declared movement
          // (or special movement) this organization phase cannot also
          // declare movement to the resolving card itself.
          const moving = company.destinationSite !== null || !!company.specialMovement;
          const ctx = { target: { siteType, siteName: siteDef.name, memberCount, overt, orcCount, hasRingwraith, hasWizard, moving } };
          if (!matchesCondition(playTarget.filter, ctx)) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} filter not met (siteType=${siteType}, memberCount=${memberCount}, overt=${String(overt)}, orcCount=${orcCount}, hasRingwraith=${String(hasRingwraith)}, hasWizard=${String(hasWizard)}, moving=${String(moving)})`);
            continue;
          }
        }
        // play-condition: discard-keyword-card — "Playable on a company if the
        // company discards (for no effect) a Stolen Knowledge card it
        // controls" (Pass the Doors of Dol Guldur dm-154). Emit one action per
        // discardable candidate so the player picks which card is spent; a
        // company controlling none cannot play the card at all.
        const keywordDiscardCond = findPlayConditionEffect(def, 'discard-keyword-card');
        if (keywordDiscardCond) {
          const candidates = keywordDiscardCandidates(state, player, company, keywordDiscardCond);
          if (candidates.length === 0) {
            logDetail(`Permanent event ${def.name}: company ${company.id as string} controls no "${keywordDiscardCond.cardKeyword ?? '?'}" card to discard`);
            continue;
          }
          anyTarget = true;
          for (const candidate of candidates) {
            logDetail(`Permanent event ${def.name}: playable on company ${company.id as string} by discarding ${candidate.name} (${candidate.source})`);
            actions.push(viableAction({
              type: 'play-permanent-event', player: playerId, cardInstanceId,
              targetCompanyId: company.id,
              discardCardInstanceId: candidate.instanceId,
            }));
          }
          continue;
        }

        anyTarget = true;
        logDetail(`Permanent event ${def.name}: playable on company ${company.id as string} (siteType=${siteType}, memberCount=${memberCount})`);
        actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetCompanyId: company.id }));
      }
      if (!anyTarget) {
        logDetail(`Permanent event ${def.name}: no valid company target`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} requires a qualifying company`));
      }
      continue;
    }

    // play-target DSL: faction-targeting permanent events (Long Grievous Siege
    // ba-40) get one action per qualifying own in-play faction — crossed with
    // one eligible location-deck site per `faction-siege` effect (CRF: "There
    // must be an eligible borderhold for this card to be played").
    if (playTarget?.target === 'faction') {
      actions.push(...factionTargetPermanentEventActions(state, player, cardInstanceId, def, playTarget));
      continue;
    }

    // play-target DSL: long-event-targeting permanent events (Echo of All Joy
    // td-110) get one action per qualifying own in-play resource long-event.
    // The chosen instance rides on `targetLongEventInstanceId` and the resolved
    // card is bound via `CardInPlay.attachedToLongEvent`.
    if (playTarget?.target === 'long-event') {
      let anyTarget = false;
      for (const cip of player.cardsInPlay) {
        if (isSetAsideCard(cip)) continue;
        const longEventDef = defById(state, cip.definitionId);
        if (!longEventDef || longEventDef.cardType !== 'hero-resource-event' || longEventDef.eventType !== 'long') continue;
        if (playTarget.filter) {
          const ctx = { target: { name: longEventDef.name } };
          if (!matchesCondition(playTarget.filter, ctx)) {
            logDetail(`Permanent event ${def.name}: long-event ${longEventDef.name} does not match play-target filter`);
            continue;
          }
        }
        anyTarget = true;
        logDetail(`Permanent event ${def.name}: playable on long-event ${longEventDef.name}`);
        actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetLongEventInstanceId: cip.instanceId }));
      }
      if (!anyTarget) {
        logDetail(`Permanent event ${def.name}: no valid long-event target`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid long-event target`));
      }
      continue;
    }

    // play-target DSL: permanent-event-targeting resource permanent events
    // (Legendary Hoard td-127: "Playable on an at home Dragon
    // manifestation") get one action per qualifying in-play permanent-event
    // of *either* player. "Cannot be duplicated on a given Dragon" — a
    // `duplication-limit` scope "target" skips a target that already carries
    // a copy (in play or still declared on the chain).
    if (playTarget?.target === 'permanent-event') {
      const targetDupLimit = findDuplicationLimitEffect(def, 'target');
      let anyTarget = false;
      for (const owner of state.players) {
        for (const cip of owner.cardsInPlay) {
          if (isSetAsideCard(cip)) continue;
          const targetDef = defById(state, cip.definitionId);
          if (!targetDef || !('eventType' in targetDef) || targetDef.eventType !== 'permanent') continue;
          const ctx = {
            target: {
              name: targetDef.name,
              keywords: (targetDef as { keywords?: readonly string[] }).keywords ?? [],
              atHome: isAtHomeDef(targetDef),
              manifestId: (targetDef as { manifestId?: string }).manifestId,
            },
          };
          if (playTarget.filter && !matchesCondition(playTarget.filter, ctx)) continue;
          if (targetDupLimit) {
            const onTarget = state.players
              .flatMap(p => p.cardsInPlay)
              .filter(c => c.attachedTo === cip.instanceId && c.definitionId === handCard.definitionId).length
              + (state.chain?.entries ?? []).filter(e => !e.resolved && !e.negated && e.card?.definitionId === handCard.definitionId
                && e.payload.type === 'permanent-event' && e.payload.targetPermanentEventInstanceId === cip.instanceId).length;
            if (onTarget >= targetDupLimit.max) {
              logDetail(`Permanent event ${def.name}: ${targetDef.name} already carries ${onTarget} cop(ies) — cannot be duplicated on it`);
              continue;
            }
          }
          anyTarget = true;
          logDetail(`Permanent event ${def.name}: playable on ${owner.id as string}'s ${targetDef.name}`);
          actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId, targetPermanentEventInstanceId: cip.instanceId }));
        }
      }
      if (!anyTarget) {
        logDetail(`Permanent event ${def.name}: no valid permanent-event target`);
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name} has no valid target`));
      }
      continue;
    }

    logDetail(`Permanent event ${def.name}: playable`);
    actions.push(viableAction({ type: 'play-permanent-event', player: playerId, cardInstanceId }));
  }

  return actions;
}

/**
 * Evaluates short-event cards with `playable-as-resource` in hand (e.g. Twilight).
 * These cancel and discard an environment card in play. One action is offered per
 * valid (card, target) pair. If no environment is in play the card is not playable.
 */
export function playShortEventActions(state: GameState, playerId: PlayerId): EvaluatedAction[] {
  const player = playerById(state, playerId)!;
  const actions: EvaluatedAction[] = [];

  for (const handCard of player.hand) {
    const cardInstanceId = handCard.instanceId;
    const def = state.cardPool[handCard.definitionId] as HazardEventCard | undefined;
    if (!def || def.cardType !== 'hazard-event' || def.eventType !== 'short') continue;

    // Only cards with the playable-as-resource flag
    if (!hasPlayFlag(def, 'playable-as-resource')) continue;

    // Tookish Blood (tw-104) resource mode: "played as a resource card" on one
    // of the controller's own Hobbit characters, protecting it from discard /
    // return-to-hand for the rest of the turn. Offer one action per own
    // character matching the companion `play-target` filter (Hobbit).
    const protectEffect = findCardEffect(def, 'protect-from-removal');
    if (protectEffect) {
      const playTarget = getCardEffects(def).find(
        (e): e is PlayTargetEffect => e.type === 'play-target' && e.target === 'character',
      );
      let anyTarget = false;
      for (const [charId, charData] of Object.entries(player.characters)) {
        const charDef = defById(state, charData.definitionId);
        if (!charDef || !isCharacterCard(charDef)) continue;
        if (playTarget?.filter) {
          const ctx = {
            target: {
              race: charDef.race,
              skills: charDef.skills,
              name: charDef.name,
              possessions: defNamesOf(state, charData.items),
              itemKeywords: itemKeywordsOf(state, charData.items),
              itemSubtypes: itemSubtypesOf(state, charData.items),
            },
          };
          if (!matchesCondition(playTarget.filter, ctx)) continue;
        }
        anyTarget = true;
        logDetail(`Resource short event ${def.name}: can protect ${charDef.name} from removal this turn`);
        actions.push(viableAction({
          type: 'play-short-event',
          player: playerId,
          cardInstanceId,
          targetCharacterId: charId as CardInstanceId,
        }));
      }
      if (!anyTarget) {
        actions.push(notPlayable(playerId, cardInstanceId, `${def.name}: no eligible character to protect`));
      }
      continue;
    }

    // Find environment cards — in a player's cardsInPlay (permanent events
    // like Doors of Night / Gates of Morning), or declared earlier in the
    // same chain of effects.
    const envTargets = findEnvironmentTargets(state, { mayTargetSetAside: cardTargetsSetAside(def) });

    if (envTargets.length === 0) {
      logDetail(`Short event ${def.name}: no environment in play to cancel`);
      actions.push(notPlayable(playerId, cardInstanceId, 'No environment to cancel'));
      continue;
    }

    for (const target of envTargets) {
      const targetDef = state.cardPool[target.definitionId as CardDefinitionId];
      logDetail(`Short event ${def.name}: can cancel environment ${targetDef?.name ?? target.definitionId}`);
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
