/**
 * @module ai/evaluators/organization
 *
 * Heuristic scoring for the Organization phase: untap, character recruiting,
 * company management, movement planning, permanent events.
 *
 * Strategy: prefer playing characters with high MP / prowess / DI; only plan
 * movement when there are hand cards playable at the destination; merge tiny
 * companies (never into a roster that could no longer move); split only to
 * shed a wound, or an excess leader / a Ringwraith-mixed roster that would
 * otherwise block all movement — otherwise never split (the AI lacks
 * planning depth to justify it).
 */

import type { CardInstanceId, GameAction } from '@meccg/shared';
import { CardStatus, GENERAL_INFLUENCE, Race, RegionType, isFactionCard } from '@meccg/shared';
import type { ActionEvaluator } from './types.js';
import type { AiContext } from '../strategy.js';
import {
  lookupDef,
  isCharacter,
  isSite,
  scoreDestinationSite,
  findSiteDef,
  isWounded,
  woundedCharactersInCompany,
  tappedCharactersInCompany,
  isHealingSite,
  hasHealingAvailable,
  hasUntapSource,
  storeItemMpGain,
  hasDirectlyPlayableMovement,
  resourcePlayableAt,
} from './common.js';

/** Definition ID of Great Ship (tw-248) — see the `play-short-event` case below. */
const GREAT_SHIP_ID = 'tw-248';

/**
 * Weight added to any `play-character` when the player has nothing in play.
 * Large enough to outrank `pass` (5) whatever the character's stats are —
 * see the company-less branch of `play-character` below.
 */
const REBUILD_BONUS = 100;

/**
 * True when the player has no characters in play at all.
 *
 * Such a player cannot move, score, or defend anything: every phase after the
 * organization phase has nothing to act on, so the only way back into the game
 * is to bring a character into play at a haven.
 */
function hasNoCharactersInPlay(view: AiContext['view']): boolean {
  return Object.keys(view.self.characters ?? {}).length === 0;
}

/**
 * Bonus for playing a character under another character's direct influence
 * instead of general influence. The engine offers both variants of the same
 * character with otherwise identical stats, so without it the two tied and
 * the general pool filled while leaders' direct influence sat idle — leaving
 * factions exposed to Muster Disperses (bug report: "AI almost never puts
 * characters under DI").
 */
const DIRECT_INFLUENCE_PLAY_BONUS = 3;

/**
 * Penalty for a direct-influence play that leaves the holder short of the
 * free direct influence a faction attempt planned this turn needs: the
 * general-influence variant of the same character then wins.
 */
const RESERVED_INFLUENCER_PENALTY = 5;

/**
 * Unused general influence that makes a faction safe from Muster Disperses:
 * it is discarded unless 2d6 + unused general influence ≥ 11, and the
 * lowest roll is 2.
 */
const SAFE_UNUSED_GENERAL_INFLUENCE = 9;

/**
 * Weight of a `move-to-influence` that stacks a general-influence character
 * under a holder's spare direct influence for a concrete reason (the freed
 * general influence lets a character in hand be played, or it shields a
 * faction in play). Above `pass` (5), below a good play (20+).
 */
const USEFUL_INFLUENCE_MOVE = 7;

/** The 2d6 roll an influence attempt is planned around. */
const EXPECTED_INFLUENCE_ROLL = 7;

/** Mind cost of a character in play, 0 for an avatar or unknown card. */
function mindInPlay(view: AiContext['view'], pool: AiContext['cardPool'], id: CardInstanceId): number {
  const ch = view.self.characters?.[id];
  const def = ch ? lookupDef(pool, ch.definitionId) : undefined;
  return isCharacter(def) ? def.mind ?? 0 : 0;
}

/**
 * A character's direct influence not already spent holding followers — what
 * an influence attempt or a new follower can use.
 */
function freeDirectInfluence(view: AiContext['view'], pool: AiContext['cardPool'], id: CardInstanceId): number {
  const ch = view.self.characters?.[id];
  if (!ch) return 0;
  const committed = (ch.followers ?? []).reduce((sum, f) => sum + mindInPlay(view, pool, f), 0);
  return (ch.effectiveStats?.directInfluence ?? 0) - committed;
}

/** The player's unused general influence. */
function freeGeneralInfluence(view: AiContext['view']): number {
  return (view.self.generalInfluence ?? GENERAL_INFLUENCE) - (view.self.generalInfluenceUsed ?? 0);
}

/** True when the player has a faction in play that Muster Disperses could target. */
function hasFactionInPlay(view: AiContext['view'], pool: AiContext['cardPool']): boolean {
  return (view.self.cardsInPlay ?? []).some(c => isFactionCard(lookupDef(pool, c.definitionId)));
}

/**
 * Free direct influence each character must keep for a faction attempt this
 * turn, by instance ID: for every faction in hand playable at a company's
 * current or destination site, the company's best untapped influencer must
 * keep `influenceNumber − 7` (the DI that makes an average roll succeed).
 * Characters absent from the map have no planned attempt to protect.
 */
function reservedDirectInfluence(
  view: AiContext['view'],
  pool: AiContext['cardPool'],
): Map<CardInstanceId, number> {
  const reserved = new Map<CardInstanceId, number>();
  const factions = view.self.hand
    .map(c => lookupDef(pool, c.definitionId))
    .filter(isFactionCard);
  if (factions.length === 0) return reserved;
  for (const company of view.self.companies ?? []) {
    const sites = [company.currentSite, company.destinationSite]
      .filter((s): s is NonNullable<typeof s> => s != null)
      .map(s => lookupDef(pool, s.definitionId))
      .filter(isSite);
    const need = factions
      .filter(f => sites.some(site => resourcePlayableAt(f, site, view.self.alignment)))
      .reduce((most, f) => Math.max(most, f.influenceNumber - EXPECTED_INFLUENCE_ROLL), -Infinity);
    if (need === -Infinity) continue;
    const untapped = company.characters
      .filter(id => view.self.characters?.[id]?.status === CardStatus.Untapped);
    if (untapped.length === 0) continue;
    const best = untapped.reduce((a, b) => (freeDirectInfluence(view, pool, b) > freeDirectInfluence(view, pool, a) ? b : a));
    reserved.set(best, Math.max(reserved.get(best) ?? 0, Math.max(0, need)));
  }
  return reserved;
}

/**
 * True when holding `mind` more under `holder` would leave him short of the
 * free direct influence a planned faction attempt needs.
 */
function starvesPlannedAttempt(
  view: AiContext['view'],
  pool: AiContext['cardPool'],
  holder: CardInstanceId,
  mind: number,
): boolean {
  const need = reservedDirectInfluence(view, pool).get(holder);
  if (need === undefined) return false;
  return freeDirectInfluence(view, pool, holder) - mind < need;
}

/**
 * Score a `move-to-influence`. Only one direction is ever worth doing for a
 * given position, so moves cannot loop:
 *
 * - **Stacking** a general-influence character under a holder's spare direct
 *   influence scores {@link USEFUL_INFLUENCE_MOVE} when the freed general
 *   influence lets a character waiting in hand be played, or a faction is in
 *   play with less than {@link SAFE_UNUSED_GENERAL_INFLUENCE} unused general
 *   influence (Muster Disperses) — unless the holder must keep that direct
 *   influence for a faction attempt planned this turn.
 * - **Un-stacking** to general influence scores the same only when it frees
 *   the holder's direct influence for exactly such a planned attempt — the
 *   case the stacking rule refuses, so the two never alternate.
 * - Anything else (moving between holders, regressive undos, no concrete
 *   benefit) scores at or below `pass`.
 */
function scoreMoveToInfluence(
  action: Extract<GameAction, { type: 'move-to-influence' }>,
  view: AiContext['view'],
  pool: AiContext['cardPool'],
): number {
  if (action.regress) return 0;
  const ch = view.self.characters?.[action.characterInstanceId];
  if (!ch) return 0;
  const mind = mindInPlay(view, pool, action.characterInstanceId);
  const freeGi = freeGeneralInfluence(view);

  if (action.controlledBy !== 'general') {
    if (ch.controlledBy !== 'general') return 0;
    if (starvesPlannedAttempt(view, pool, action.controlledBy, mind)) return 0;
    const unlocksHandCharacter = view.self.hand.some(c => {
      const def = lookupDef(pool, c.definitionId);
      if (!isCharacter(def)) return false;
      const handMind = def.mind ?? 0;
      return handMind > freeGi && handMind <= freeGi + mind;
    });
    const shieldsFaction = hasFactionInPlay(view, pool) && freeGi < SAFE_UNUSED_GENERAL_INFLUENCE;
    return unlocksHandCharacter || shieldsFaction ? USEFUL_INFLUENCE_MOVE : 2;
  }

  // Un-stacking: only to free the holder for a planned faction attempt.
  if (ch.controlledBy === 'general' || mind > freeGi) return 0;
  const holder = ch.controlledBy;
  const need = reservedDirectInfluence(view, pool).get(holder);
  if (need === undefined) return 0;
  const free = freeDirectInfluence(view, pool, holder);
  return free < need && free + mind >= need ? USEFUL_INFLUENCE_MOVE : 0;
}

/** Leader and Ringwraith/non-Ringwraith counts of a prospective company roster. */
interface RosterMakeup {
  readonly leaders: number;
  readonly ringwraiths: number;
  readonly others: number;
}

/** Tally the {@link RosterMakeup} of the given characters. */
function rosterMakeup(
  view: AiContext['view'],
  pool: AiContext['cardPool'],
  charIds: readonly CardInstanceId[],
): RosterMakeup {
  let leaders = 0;
  let ringwraiths = 0;
  let others = 0;
  for (const id of charIds) {
    const ch = view.self.characters[id];
    const def = ch ? lookupDef(pool, ch.definitionId) : undefined;
    if (!isCharacter(def)) continue;
    if (def.keywords?.includes('leader')) leaders++;
    if (def.race === Race.Ringwraith) ringwraiths++;
    else others++;
  }
  return { leaders, ringwraiths, others };
}

/**
 * True when a company with this roster may never declare movement: it holds
 * more than one leader (rule 3.26 — blocked even from a haven, see
 * `wouldViolateLeaderRestriction` in organization-companies.ts) or mixes a
 * Ringwraith with non-Ringwraith characters (rule 3.07 / 2.II.2.1.R3 — legal
 * only while sitting at a Darkhaven, so it can never leave one).
 */
function rosterCannotMove(makeup: RosterMakeup): boolean {
  return makeup.leaders > 1 || (makeup.ringwraiths > 0 && makeup.others > 0);
}

export const organizationEvaluator: ActionEvaluator = {
  phases: ['organization', 'untap'],

  score(action: GameAction, context: AiContext): number | null {
    const view = context.view;
    const pool = context.cardPool;

    switch (action.type) {
      case 'untap':
        return 100;

      case 'play-character': {
        // Founding a separate company at a haven is only worth it to protect
        // a company-bound card (e.g. Fellowship); keep the AI joining.
        if (action.newCompany) return 0;
        const card = view.self.hand.find(c => c.instanceId === action.characterInstanceId);
        if (!card) return 1;
        const def = lookupDef(pool, card.definitionId);
        if (!isCharacter(def)) return 1;
        const score = def.marshallingPoints * 5 + def.prowess + def.directInfluence * 2;
        const mind = def.mind ?? 0;
        let base: number;
        if (action.controlledBy === 'general') {
          // Penalize heavy minds when influence pool is already strained.
          const giUsed = view.self.generalInfluenceUsed;
          const headroom = (view.self.generalInfluence ?? GENERAL_INFLUENCE) - giUsed - mind;
          const penalty = headroom < 0 ? 50 : (headroom < 3 ? 5 : 0);
          base = Math.max(1, score - penalty);
        } else {
          // Under a holder's direct influence the general pool is untouched,
          // so no strain penalty — and the play beats its own general-
          // influence variant, unless it takes direct influence a faction
          // attempt planned this turn needs.
          const starves = starvesPlannedAttempt(view, pool, action.controlledBy, mind);
          // The floor drops to 0 when starving, so even a stat-less
          // character's general-influence variant (floored at 1) wins.
          base = starves
            ? Math.max(0, score - RESERVED_INFLUENCER_PENALTY)
            : score + DIRECT_INFLUENCE_PLAY_BONUS;
        }
        // With nothing in play, card stats decide *which* character to bring
        // back but not *whether* to: any character beats passing, because
        // passing forfeits every later phase. Without this, Anborn (0 MP, 2
        // prowess) scored 2 against pass's flat 5 and the company-less player
        // passed every organization phase for the rest of the game — the h1-vs-h2
        // seed 32 stalemate that ran out the 25000-decision limit.
        return hasNoCharactersInPlay(view) ? REBUILD_BONUS + base : base;
      }

      case 'play-permanent-event': {
        // Permanent events are typically free MPs / utility — strongly preferred.
        return 30;
      }

      case 'play-short-event': {
        // Great Ship's granted hazard-cancel only ever fires when the target
        // company's site path contains a Coastal Sea region (CoE rule on the
        // card). Tapping a character to play it on a landlocked company wastes
        // the card and the tap for zero benefit, so score those targets 0.
        // Approximate "could be coastal" via the current/destination site's
        // own sitePath (region types from the nearest haven) — the AI has no
        // visibility into the actual regions it will travel this turn.
        const card = view.self.hand.find(c => c.instanceId === action.cardInstanceId);
        const def = card ? lookupDef(pool, card.definitionId) : undefined;
        if (def?.id !== GREAT_SHIP_ID) return null;
        const targetCharId = action.targetScoutInstanceId ?? action.targetCharacterId;
        const company = targetCharId
          ? view.self.companies.find(c => c.characters.includes(targetCharId))
          : undefined;
        if (!company) return 0;
        const siteDefs = [company.currentSite, company.destinationSite]
          .filter((s): s is NonNullable<typeof s> => s !== null)
          .map(s => lookupDef(pool, s.definitionId));
        const hasCoastalPath = siteDefs.some(d => isSite(d) && d.sitePath.includes(RegionType.Coastal));
        return hasCoastalPath ? 15 : 0;
      }

      case 'plan-movement': {
        // Score the destination by how many of our hand cards become playable
        // there, the resource-draw box on the site card, minus a danger
        // penalty for the site type and traversed regions. Only move when
        // there is a concrete payoff — aimless travel wastes turns and
        // exposes the company to hazards for no gain.
        //
        // Wounded-routing: if the moving company carries a wounded
        // character and has no healing item/spell available, steer the
        // company toward a healing site (haven or heal-during-untap
        // location). Prefer healing destinations; penalize non-healing
        // ones to nudge the AI home before the wound compounds into a
        // body-check loss.
        const destDef = findSiteDef(view, pool, action.destinationSite);
        if (!destDef) return 1;
        const base = scoreDestinationSite(view, pool, destDef);
        const company = view.self.companies.find(c => c.id === action.companyId);
        if (!company) return base;
        const wounded = woundedCharactersInCompany(view, company);
        if (wounded.length > 0 && !hasHealingAvailable(view, pool, company)) {
          if (isHealingSite(destDef)) {
            return Math.max(base, 30) + wounded.length * 20;
          }
          return Math.max(1, Math.floor(base / 2));
        }

        // Tapped-routing: a tapped character fights the destination's
        // automatic attack at reduced prowess (CoE rule 3.iv.2 taps the
        // defender -1). With no hand/item untap source, marching them into a
        // fresh site's auto-attack raises the odds of the strike wounding
        // them for no compensating benefit — same risk shape as the wounded
        // case above, but no haven detour is needed since untapping happens
        // automatically at the next untap phase regardless of location (bug
        // report: AI moved a tapped Saruman/Sam Gamgee into site auto-attacks
        // with no risk discount, unlike wounded characters).
        const tapped = tappedCharactersInCompany(view, company);
        if (tapped.length > 0 && !hasUntapSource(view, pool, company)) {
          return Math.max(1, Math.floor(base / 2));
        }

        return base;
      }

      case 'cancel-movement':
        // Cancel a previously planned movement only when there is nothing
        // worth visiting — the dispatcher's normalization will handle that.
        return 1;

      case 'merge-companies': {
        // Merging is conservative — small bonus.
        const source = view.self.companies.find(c => c.id === action.sourceCompanyId);
        const target = view.self.companies.find(c => c.id === action.targetCompanyId);
        if (!source || !target) return 2;
        // Never build a company that can no longer move (two leaders, or a
        // Ringwraith mixed with other characters) — nothing here ever splits
        // it back apart unprompted (bug report: Ringwraith merged into a
        // company at Minas Morgul and never left it for 48 turns).
        const merged = rosterMakeup(view, pool, [...source.characters, ...target.characters]);
        if (rosterCannotMove(merged)) return 0;
        // Merging two singletons is good. Merging into a giant is bad (hazard limit).
        if (source.characters.length === 1 && target.characters.length <= 2) return 8;
        return 2;
      }

      case 'split-company': {
        // Default: don't split — the AI lacks the planning depth to
        // evaluate whether two separate travel plans justify the split.
        //
        // Exception 1 (below): when the source company has wounded and
        // healthy characters mixed, splitting lets the wounded group head to
        // a haven for healing while the healthy group keeps earning MPs.
        // Only enable the split if no in-company healing item/spell is
        // already available (that path is strictly cheaper).
        const source = view.self.companies.find(c => c.id === action.sourceCompanyId);
        if (!source) return 0;

        // Exception 2: a company holding more than one leader-keyword
        // character violates rule 3.26 ("a company can only contain one
        // leader unless at a haven") the moment it moves, so the legal-action
        // generator refuses to offer ANY plan-movement for it at all — even
        // from a haven (organization-companies.ts wouldViolateLeaderRestriction
        // / "has more than one leader — cannot declare movement at all"). With
        // the default score-0 above, such a company can never move again on
        // its own — the AI has no way to discover that shedding one leader
        // via split-company is the only way out. Score highly splitting off
        // one of the excess leaders so the resulting companies each hold at
        // most one (bug report: minion company stuck at Dol Guldur for 15
        // turns with both a Troll-chief and an Orc Captain, both `leader`).
        const makeup = rosterMakeup(view, pool, source.characters);
        if (makeup.leaders > 1) {
          const moverDef = lookupDef(pool, view.self.characters[action.characterId]?.definitionId ?? '');
          if (isCharacter(moverDef) && (moverDef.keywords?.includes('leader') ?? false)) return 25;
        }

        // Exception 3: rule 3.07 (2.II.2.1.R3) — "Characters in a
        // Ringwraith's company can only be other Ringwraiths, unless at a
        // Darkhaven." A company mixing a Ringwraith with other characters is
        // offered no plan-movement at all, so it is stranded at its Darkhaven
        // until the two groups are separated. Score highly any split that
        // leaves both resulting companies pure (bug report: game
        // mug20f0y-eqi6j0 — Indûr the Ringwraith, The Mouth and Hador sat at
        // Minas Morgul from turn 5 to the end of the game).
        if (makeup.ringwraiths > 0 && makeup.others > 0) {
          const mover = view.self.characters[action.characterId];
          const moving = new Set<CardInstanceId>([action.characterId, ...(mover?.followers ?? [])]);
          const moved = rosterMakeup(view, pool, [...moving]);
          const staying = rosterMakeup(view, pool, source.characters.filter(id => !moving.has(id)));
          const pure = (m: RosterMakeup) => m.ringwraiths === 0 || m.others === 0;
          if (pure(moved) && pure(staying)) return 25;
        }

        const wounded = woundedCharactersInCompany(view, source);
        if (wounded.length === 0 || wounded.length === source.characters.length) return 0;
        if (hasHealingAvailable(view, pool, source)) return 0;
        const movingChar = view.self.characters[action.characterId];
        if (!movingChar) return 0;
        // Score proportional to how many wounded characters are being
        // isolated from how many healthy ones. Only score the candidate
        // actions that actually cleave the two groups — moving a solo
        // wounded into a new company is the canonical heal-split.
        const movingIsWounded = isWounded(movingChar);
        const staying = source.characters.length - 1;
        if (staying <= 0) return 0;
        return movingIsWounded ? 15 : 10;
      }

      case 'discard-character':
        // This heuristic has no model of when giving up a character in play
        // is worth it (freeing mind, shedding a liability, etc.) — falling
        // through to the dispatcher's flat default weight made a legal-but-
        // unscored discard as likely as a good play, so the AI would
        // occasionally discard a perfectly healthy character for no reason.
        // Score 0 until the heuristic actually has a reason to volunteer one.
        return 0;

      case 'move-to-company':
        return 2;

      case 'move-to-influence':
        return scoreMoveToInfluence(action, view, pool);

      case 'store-item': {
        // Only store when it yields additional marshalling points. A
        // company-bound storable card (Pass the Doors of Dol Guldur dm-154) has
        // no bearer — it sits in `cardsInPlay` rather than on a character.
        const char = action.characterId ? view.self.characters[action.characterId] : undefined;
        const item = char?.items.find(i => i.instanceId === action.itemInstanceId);
        const definitionId = item?.definitionId
          ?? view.self.cardsInPlay.find(c => c.instanceId === action.itemInstanceId)?.definitionId;
        const gain = storeItemMpGain(pool, definitionId);
        return gain > 0 ? gain * 10 : 0;
      }

      case 'transfer-item':
        // Never shuffle items around — the AI lacks the tactical depth to
        // know when a transfer is beneficial, and random transfers just
        // waste actions.
        return 0;

      case 'activate-granted-action': {
        // Extra-region movement (Cram et al.) permanently discards a card to
        // extend how far a company can travel this turn. Nothing here can
        // judge whether a farther site is worth more than an already-
        // reachable one — the h2 AI's grants module explicitly declines to
        // price this same effect for the same reason. Only treat it as
        // valuable when it is the difference between moving and not moving
        // at all; otherwise it is the flat "hazard removal" weight applied
        // to an action that bought nothing (bug report: AI discarded Cram to
        // reach a site one region past several already-legal, free
        // destinations).
        if (action.actionId === 'extra-region-movement') {
          const company = view.self.companies.find(c => c.characters.includes(action.characterId));
          const canAlreadyMove = company != null
            && context.legalActions.some(a => a.type === 'plan-movement' && a.companyId === company.id);
          return canAlreadyMove ? 0 : 8;
        }
        // Returning one of our own permanent events to hand (command cards
        // like I'll Report You le-196, Great Shadow ba-62) gains nothing by
        // itself, and the replay is then the top-scored play — the AI looped
        // return/replay until the cycle guard tripped (bug report: game
        // mx2qf1xu-0lwq7w, stateSeq 943-987, eleven I'll Report You cycles in
        // one organization phase). Score it below pass so it is never chosen.
        if (action.actionId === 'return-self-to-hand') return 0;
        // Removing attached hazards is high value when likely to succeed.
        return 8;
      }

      case 'pass':
        // Never idle a company that could move to a site where a hand
        // resource becomes playable: declaring that movement always beats
        // passing the phase. Suppressing pass here (weight 0) removes the
        // residual sampling chance that left a healthy company holding a
        // playable item sitting still — the reported "it has a playable
        // item and healthy company but it does not move" bug.
        if (hasDirectlyPlayableMovement(view, pool, context.legalActions)) return 0;
        // Likewise never pass out of a rebuild: with no characters in play,
        // passing on a playable character forfeits the rest of the game.
        if (context.legalActions.some(a => a.type === 'play-character')
          && hasNoCharactersInPlay(view)) return 0;
        // Otherwise pass at a moderate weight: lower than a good play (which
        // scores 20+) but higher than mediocre busy-work, so the AI advances
        // the phase rather than thrashing on low-value moves.
        return 5;

      default:
        return null;
    }
  },
};
