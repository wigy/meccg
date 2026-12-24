/**
 * @module faction-influence-modifier
 *
 * The single computation of the modifier applied to a faction influence
 * attempt (CoE 2.V.3: 2d6 + unused direct influence + modifications must
 * reach the faction's influence number). Three places need that number:
 *
 * - the declare-time `influence-attempt` legal action (`legal-actions/site.ts`),
 *   whose `need` the player sees before committing;
 * - the pending `faction-influence-roll` action and its live chain preview
 *   (`legal-actions/pending.ts`), shown while enhancers may still be played;
 * - the actual roll (`reducer-site.ts:resolveInfluenceAttemptRoll`).
 *
 * Each used to rebuild the total by hand and they drifted apart (player-wide
 * check-modifiers missing from the pending roll, character boosters' `when`
 * gate ignored by the previews, site-wide modifiers missing from the roll).
 * They now all call {@link factionInfluenceModifier}, so the displayed need
 * and the rolled total cannot disagree.
 */

import type { GameState, PlayerState, CardInstanceId, CardDefinitionId, RemoteFactionInfluence } from '../index.js';
import { formatSignedNumber } from '../format-helpers.js';
import { isCharacterCard, isAllyCard } from '../types/cards.js';
import type { FactionCard } from '../types/cards.js';
import { Alignment } from '../types/common.js';
import { logDetail } from './legal-actions/log.js';
import {
  buildBearerContext, collectCharacterEffects, collectCompanyAllyEffects, checkConditionalEffects,
  resolveCheckModifier, resolveAutoInfluenceFaction, resolveStatModifiers, getEffectiveSkills,
} from './effects/index.js';
import type { ResolverContext } from './effects/index.js';
import { availableDI, conditionalDISpentOnFollowers, normalUnusedDI } from './legal-actions/organization.js';
import { matchingCheckModifiers } from './pending.js';
import type { CheckModifierConstraint } from './pending.js';
import {
  buildFactionCheckContext, buildFactionControllerContext, characterHomeSiteRegions,
  collectFactionCardEffects, collectFactionInfluenceRestriction, collectGlobalCheckModifier,
  collectPlayerInPlayInfluenceEffects, defById, defNamesOf, findAttachment,
  influenceModificationsNullified, siteFactionInfluenceModifier,
} from './reducer-utils.js';

/** The outcome of {@link factionInfluenceModifier}. */
export interface FactionInfluenceModifier {
  /** Total added to the 2d6 roll (the need is influence # minus this). */
  readonly modifier: number;
  /** Human-readable breakdown of `modifier`, for action explanations. */
  readonly parts: readonly string[];
  /** Red Arrow (tw-312): the faction is influenced with no check at all. */
  readonly autoInfluence: boolean;
  /**
   * One-shot character-targeted influence boosters spent on this attempt —
   * including those suppressed by a `block-influence-boost` or nullified by
   * Webs of Fear & Treachery (le-150), which are spent for nothing. The
   * resolver consumes them; previews ignore this.
   */
  readonly spentBoosters: readonly CheckModifierConstraint[];
  /** The Dark Power (as-79): a failed check shuffles the faction into the play deck. */
  readonly shuffleFactionOnFailure: boolean;
  /** Lordly Presence (tw-267): a successful check draws a card. */
  readonly drawCardOnSuccess: boolean;
}

/**
 * Modifier for `influencerId` (a character, or an ally that "influences
 * factions as if a character" — Radagast's Black Bird wh-114) attempting to
 * influence `factionDef` at the site `siteDefId`. `bonusModifier` is the
 * declare-time bonus already paid for on the attempt (Palm to Palm support,
 * a Dragon "Roused" faction's item discard). `remote` carries the terms of
 * an attempt made through a `remote-faction-influence` event (Old Road
 * tw-294): its check modifier is added and, when it says so, the influencer's
 * direct influence is left out; `siteDefId` is then the remote faction site.
 * Returns null when the influencer is no longer in play.
 */
export function factionInfluenceModifier(
  state: GameState,
  player: PlayerState,
  factionDef: FactionCard,
  factionInstanceId: CardInstanceId,
  influencerId: CardInstanceId,
  siteDefId: CardDefinitionId | undefined,
  bonusModifier = 0,
  remote?: RemoteFactionInfluence,
): FactionInfluenceModifier | null {
  const ignoreDI = remote?.ignoresDirectInfluence === true;
  const charInPlay = player.characters[influencerId];
  const influencerAlly = charInPlay ? null : findAttachment(player, 'allies', influencerId);
  if (!charInPlay && !influencerAlly) return null;
  const charDef = defById(state, (charInPlay ?? influencerAlly!.attachment).definitionId);

  // Webs of Fear & Treachery (le-150): every card-sourced modification is
  // worth zero — only unused general influence and unused *normal* direct
  // influence (printed DI plus the influencer's own card text) survive.
  const nullifyMods = influenceModificationsNullified(state);
  let modifier = 0;
  const parts: string[] = [];
  const add = (value: number, label: string): void => {
    if (value === 0) return;
    modifier += value;
    parts.push(`${label} ${formatSignedNumber(value)}`);
  };
  let autoInfluence = false;
  const spentBoosters: CheckModifierConstraint[] = [];
  let shuffleFactionOnFailure = false;
  let drawCardOnSuccess = false;

  // Faction-influence-restriction environment (e.g. Mordor in Arms dm-72):
  // penalises faction influence at sites in named regions and may suppress
  // specific card boosts ("cannot be done with Muster"). No effect on a
  // minion (Ringwraith) influencer when so flagged.
  const siteRegion = (siteDefId ? defById(state, siteDefId) as { region?: string } | undefined : undefined)?.region;
  const { modifier: restrictionMod, blockedCardNames: blockedBoosts } = collectFactionInfluenceRestriction(
    state, siteRegion, player.alignment === Alignment.Ringwraith, factionDef);

  if (charInPlay && charDef && isCharacterCard(charDef)) {
    const resolverCtx: ResolverContext = {
      ...buildFactionCheckContext(state, factionDef),
      bearer: {
        ...buildBearerContext(charDef),
        skills: getEffectiveSkills(state, charInPlay, charDef),
        // The controller's MEWH §1 stage points (Fool's Bane wh-19).
        stagePoints: player.stagePoints,
        // Home-site regions, for standards keyed to them (Wild Horses wh-39).
        homesiteRegions: characterHomeSiteRegions(state, charDef),
        // Names of items borne — including character-attached permanent
        // events — so a standard can target a named card holder (Returned
        // Exiles td-146: "King under the Mountain Dwarf (+5)").
        itemNames: defNamesOf(state, charInPlay.items),
      },
      controller: buildFactionControllerContext(state, player.id),
    };

    const ownEffects = collectCharacterEffects(state, charInPlay, resolverCtx);
    const charEffects = [
      ...ownEffects,
      ...collectCompanyAllyEffects(state, charInPlay, resolverCtx),
      // Player-scoped ongoing bonuses from bare in-play permanent-events
      // (Great Army of the North ba-38).
      ...collectPlayerInPlayInfluenceEffects(state, player.id, resolverCtx),
      ...collectFactionCardEffects(state, factionDef, resolverCtx, factionInstanceId),
    ];
    // Under nullification only the influencer's own card text counts.
    const ownCardEffects = charEffects.filter(e => e.sourceInstance === influencerId);

    // Old Road (tw-294): "not modified by the influencing character's direct
    // influence" — neither unused DI nor DI bonuses count.
    const freeDI = ignoreDI
      ? 0
      : nullifyMods
        ? normalUnusedDI(state, influencerId, player, ownCardEffects, resolverCtx)
        : availableDI(state, influencerId, player);
    modifier += freeDI;
    parts.push(ignoreDI ? 'DI not counted' : nullifyMods ? `normal DI ${freeDI}` : `DI ${freeDI}`);

    add(resolveCheckModifier(nullifyMods ? ownCardEffects : charEffects, 'influence'), 'check bonus');

    // `freeDI` already carries every modifier baked into effective DI, so
    // only the faction-conditional ones borne by the character are folded in
    // here (see `checkConditionalEffects`); ally / player-scoped /
    // faction-card effects are never in effective DI and pass unfiltered.
    const diEffects = [...checkConditionalEffects(ownEffects), ...charEffects.slice(ownEffects.length)];
    const dslDI = nullifyMods || ignoreDI
      ? 0
      : resolveStatModifiers(diEffects, 'direct-influence', 0, resolverCtx)
        - conditionalDISpentOnFollowers(state, influencerId, player, diEffects, resolverCtx);
    add(dslDI, 'DI bonus');

    autoInfluence = resolveAutoInfluenceFaction(charEffects, factionDef.name);
    if (autoInfluence) parts.push('automatic');

    if (!nullifyMods) add(restrictionMod, 'region restriction');
    // Self-restriction printed on the faction card itself (e.g. Angmarim
    // as-58): "Muster has no effect on this attempt".
    for (const effect of factionDef.effects ?? []) {
      if (effect.type === 'block-influence-boost') for (const name of effect.blockCards) blockedBoosts.add(name);
    }

    // One-shot character boosters (e.g. Muster). A booster whose `when`
    // opts into another influence flavour (Mine or No One's ba-68 →
    // opponent-influence only) does not match this faction check and is left
    // in place for that path.
    for (const constraint of matchingCheckModifiers(state, 'influence', { characterId: influencerId, ctx: resolverCtx })) {
      spentBoosters.push(constraint);
      const boostSourceName = defById(state, constraint.sourceDefinitionId)?.name;
      if (boostSourceName && blockedBoosts.has(boostSourceName)) {
        logDetail(`Influence boost from "${boostSourceName}" suppressed by an influence restriction (spent, no effect)`);
        continue;
      }
      if (nullifyMods) {
        logDetail(`Influence boost from ${constraint.sourceDefinitionId as string} reduced to zero by nullification (spent)`);
        continue;
      }
      if (constraint.kind.prowessSubstitution) {
        // Threats (le-244): the unused DI contribution (free DI plus
        // conditional DI bonuses) is replaced by min(effective prowess, max).
        const substituted = Math.min(constraint.kind.prowessSubstitution.max, charInPlay.effectiveStats.prowess);
        modifier += substituted - freeDI - dslDI;
        parts.push(`prowess ${substituted} replaces DI ${freeDI + dslDI}`);
        continue;
      }
      add(constraint.kind.value, 'constraint bonus');
      if (constraint.kind.onFailure === 'shuffle-faction-into-deck') shuffleFactionOnFailure = true;
      if (constraint.kind.onSuccess === 'draw-card') drawCardOnSuccess = true;
    }
  } else if (charDef && isAllyCard(charDef)) {
    // An ally's printed DI is its "normal" direct influence, so it survives
    // nullification; it carries no per-character DSL bonuses.
    const allyDI = ignoreDI ? 0 : charDef.directInfluence ?? 0;
    modifier += allyDI;
    parts.push(ignoreDI ? 'DI not counted' : `DI ${allyDI}`);
    if (!nullifyMods) add(restrictionMod, 'region restriction');
  }

  if (!nullifyMods) {
    // Player-scoped influence check-modifiers (Terror Heralds Doom ba-78:
    // "+2 to all influence attempts this turn by any of your characters"):
    // apply to every attempt by the player's influencers, never consumed.
    for (const constraint of matchingCheckModifiers(state, 'influence', { playerId: player.id })) {
      add(constraint.kind.value, 'player-wide bonus');
    }
    if (siteDefId) {
      // Site-wide influence modifiers (Blasting Fire wh-51).
      for (const constraint of state.activeConstraints) {
        if (constraint.kind.type === 'influence-at-site-modifier' && constraint.kind.siteDefinitionId === siteDefId) {
          add(constraint.kind.value, 'site influence bonus');
        }
      }
      // People Diminished (ba-72) / Long Grievous Siege (ba-40): a bound
      // `site-lock` / `faction-siege` card at any version of this site.
      add(siteFactionInfluenceModifier(state, siteDefId), 'site lock');
    }
    // Game-wide ongoing modifier from a bare in-play event owned by either
    // player (Times Are Evil td-76), possibly race-gated on the faction
    // (Lord of the Carrock as-14).
    add(collectGlobalCheckModifier(state, 'influence', buildFactionCheckContext(state, factionDef)), 'game-wide');
    // Bonus paid at declaration (Palm to Palm dm-153 support, Smaug Roused
    // le-285 item discard).
    add(bonusModifier, 'paid bonus');
    // Old Road (tw-294): the event's own modification to the check.
    if (remote) add(remote.checkModifier, defById(state, remote.eventDefinitionId)?.name ?? 'event');
  } else {
    parts.push('all other modifications nullified');
  }

  logDetail(`Faction influence modifier for ${factionDef.name} by ${charDef?.name ?? influencerId as string}: ${formatSignedNumber(modifier)}${autoInfluence ? ' (automatic)' : ''} (${parts.join(', ')})`);
  return { modifier, parts, autoInfluence, spentBoosters, shuffleFactionOnFailure, drawCardOnSuccess };
}
