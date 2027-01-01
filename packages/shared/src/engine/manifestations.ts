/**
 * @module manifestations
 *
 * Manifestation-chain state derivation for the Dragons expansion (and any
 * future multi-form entity such as Aragorn or Gollum manifestations).
 *
 * A **manifestation chain** is a set of cards that together represent
 * multiple in-game forms of one entity — for Dragons, the basic creature
 * (e.g. Smaug), the Ahunt long-event, and the At-Home permanent-event.
 * Every card in one chain carries the same {@link ManifestId} (by
 * convention the basic form's definition id).
 *
 * Chain-level state is derived from the eliminated pile, not stored
 * separately. Rationale: a second source of truth would be easy to drift
 * from pile contents; deriving keeps the no-card-disappears invariant
 * load-bearing (see `feedback_no_card_disappears`). See the expansion plan
 * §4.3 for the design discussion.
 */

import type {
  AutomaticAttack,
  CancelAutoAttacksSiteRule,
  CardDefinition,
  CardEffect,
  CardInstance,
  DragonAtHomeEffect,
  GameState,
  HazardEventCard,
  ManifestId,
  PlayerState,
  SiteCard,
} from '../index.js';
import type { CardDefinitionId, CardInstanceId, CompanyId } from '../types/common.js';
import { Race } from '../types/common.js';
import { hasPlayFlag } from '../effects/play-flags.js';
import { matchesCondition, matchesContext } from '../effects/condition-matcher.js';
import { buildInPlayNames } from './recompute-derived.js';
import { ownerOf, resolveInstanceId } from '../types/state.js';
import { isBalrogAvatarDef } from '../state-utils.js';
import { logDetail } from './legal-actions/log.js';
import { addConstraint, removeConstraint } from './pending.js';
import { cardName, defById, getCardEffects, matchesDefinition, toCardInstance } from './reducer-utils.js';
import { isFactionCard, isSiteCard } from '../types/cards.js';
import { factionRaceToAttackType, normalizeCreatureRace } from './effects/index.js';
import { resolveSiteInstanceTransform } from './effective.js';
import { hoardHeldManifestIds, isAtHomeHoarded } from './legendary-hoard.js';

/**
 * Extracts a card definition's {@link ManifestId} if it has one.
 * Returns `undefined` for cards that are not part of any manifestation
 * chain (every non-Dragon card today, and most future cards).
 */
export function manifestIdOf(def: CardDefinition | undefined): ManifestId | undefined {
  if (!def) return undefined;
  return (def as { manifestId?: ManifestId }).manifestId;
}

/**
 * True when two card definitions are manifestations of the same entity via
 * the `manifestId` chain tag. The tag may be one-sided (glossary: "if a card
 * indicates that it is the manifestation of another card, the latter is also
 * considered a manifestation of the former"), so the comparison is symmetric:
 * `a` tagging `b`'s id, `b` tagging `a`'s id, or both tagging the same chain.
 *
 * Same-name duplicates are deliberately NOT treated as manifestations here —
 * they are the plain uniqueness check's concern, and non-unique characters
 * (three copies of the same Orc) must not collide.
 */
export function sameManifestationEntity(
  a: CardDefinition | undefined,
  b: CardDefinition | undefined,
): boolean {
  if (!a || !b) return false;
  const ma = manifestIdOf(a);
  const mb = manifestIdOf(b);
  if (ma !== undefined && (ma === b.id || ma === mb)) return true;
  if (mb !== undefined && mb === a.id) return true;
  return false;
}

/**
 * Glossary rule g.man.1: only one manifestation of an entity can be in play,
 * regardless of the cards' alignment. Returns the name of an in-play
 * character (either player) that is a manifestation of the same entity as
 * `def` (e.g. Strider ba-1 blocks a normal play of Aragorn II tw-120, and
 * vice versa), or `null` when nothing blocks.
 *
 * Scans characters only: hazard-side chain sisters (Balrog of Moria tw-12
 * vs The Balrog ba-3, Nazgûl permanent-events vs Ringwraiths) leave play
 * when the character enters via their own discard-on-play rules — the
 * "unless the current manifestation would leave play … when the new
 * manifestation is played" clause of g.man.1. The sanctioned path around
 * this block for characters is the `manifestation-swap` action, where the
 * old manifestation is removed from the game as part of the play.
 */
export function manifestationOfEntityInPlay(
  state: GameState,
  def: CardDefinition,
): string | null {
  const nameOf = (d: CardDefinition): string => d.name ?? (d.id as string);
  for (const player of state.players) {
    // Characters in play.
    for (const char of Object.values(player.characters)) {
      const charDef = defById(state, char.definitionId);
      if (charDef && sameManifestationEntity(charDef, def)) return nameOf(charDef);
      // Allies attached to a character (a manifestation may be an ally, e.g.
      // Mistress Lobelia dm-178 — a hero-resource-ally manifestation of the
      // same entity as the hazard agent Lobelia dm-28).
      for (const ally of char.allies) {
        const allyDef = defById(state, ally.definitionId);
        if (allyDef && sameManifestationEntity(allyDef, def)) return nameOf(allyDef);
      }
    }
    // Agents in play (a manifestation may be a hazard agent).
    for (const agent of player.agents) {
      const agentDef = defById(state, agent.character.definitionId);
      if (agentDef && sameManifestationEntity(agentDef, def)) return nameOf(agentDef);
    }
  }
  return null;
}

/**
 * Companion to {@link manifestationOfEntityInPlay} that scans the two players'
 * `cardsInPlay` (in-play factions, permanent-events, long-events) for a card
 * that is a manifestation of the same entity as `def`. Used for faction
 * manifestation uniqueness (g.man.1): a Dragons "Roused" faction such as Smaug
 * Roused (le-285) cannot be played while another form of the same Dragon — its
 * Ahunt long-event, At-Home permanent-event, or another Roused faction — is
 * already in play on either side. Returns the blocking card's name, or `null`.
 */
export function manifestationInCardsInPlay(
  state: GameState,
  def: CardDefinition,
): string | null {
  const nameOf = (d: CardDefinition): string => d.name ?? (d.id as string);
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const cardDef = defById(state, card.definitionId);
      if (cardDef && sameManifestationEntity(cardDef, def)) return nameOf(cardDef);
    }
  }
  return null;
}

/**
 * Full g.man.1 gate for playing a character: a manifestation of the same
 * entity in play blocks the play — whether it is a character-side form
 * ({@link manifestationOfEntityInPlay}) or a hazard/event-side form sitting in
 * either player's `cardsInPlay` (e.g. Lady of the Golden Wood as-13 as a
 * permanent-event blocks playing the character Galadriel tw-153).
 *
 * The rule's "unless the current manifestation would leave play … when the new
 * manifestation is played" clause is honoured for `cardsInPlay` sisters in two
 * directions:
 *
 * - the character being played carries an `on-event: self-enters-play` discard
 *   `move` whose filter matches that sister (The Balrog ba-3 discards Balrog of
 *   Moria tw-12 on entering play, so tw-12 in play does not bar playing ba-3);
 * - the *sister itself* carries a `discard-self-when` whose condition becomes
 *   true once this character is in play (Gandalf the White Rider as-11:
 *   "Discard this card if Gandalf comes into play" — so the in-play White Rider
 *   never bars playing Gandalf; the post-action sweep discards it instead).
 *
 * Returns the blocking card's name, or `null` when nothing blocks.
 */
export function blockingManifestationForCharacterPlay(
  state: GameState,
  def: CardDefinition,
): string | null {
  const inCharacters = manifestationOfEntityInPlay(state, def);
  if (inCharacters) return inCharacters;
  const nameOf = (d: CardDefinition): string => d.name ?? (d.id as string);
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const sisterDef = defById(state, card.definitionId);
      if (!sisterDef || !sameManifestationEntity(sisterDef, def)) continue;
      // "Would leave play when the new manifestation is played": the new
      // character discards the sister via a self-enters-play move apply.
      const sisterLeavesOnPlay = getCardEffects(def).some(e =>
        e.type === 'on-event'
        && e.event === 'self-enters-play'
        && e.apply.type === 'move'
        && e.apply.to === 'discard'
        && e.apply.filter !== undefined
        && matchesDefinition(sisterDef, e.apply.filter));
      if (sisterLeavesOnPlay) continue;
      // …or the sister's own `discard-self-when` fires once this character is
      // in play. Evaluated against a hypothetical context in which the played
      // character has already joined the in-play characters; a condition over
      // any other context path simply fails to match, so the sister keeps
      // blocking (the conservative default).
      const hypothetical = {
        charactersInPlayAnywhere: [...charactersInPlayNames(state), nameOf(def)],
      };
      const sisterYields = getCardEffects(sisterDef).some(e =>
        e.type === 'discard-self-when' && matchesCondition(e.condition, hypothetical));
      if (!sisterYields) return nameOf(sisterDef);
    }
  }
  return null;
}

/**
 * The terminal off-board piles — cards here are gone for good. The
 * discard pile is intentionally excluded: a routine end-of-LE-phase
 * discard of an Ahunt is just that one instance expiring, not the
 * Dragon being defeated, so it must not break the chain or sweep
 * sisters. Cards actively *removed from play* by an effect end up in
 * `outOfPlayPile`, which IS terminal.
 */
function chainCardInPile(state: GameState, m: ManifestId, pile: readonly CardInstance[]): boolean {
  for (const card of pile) {
    const def = defById(state, card.definitionId);
    if (manifestIdOf(def) === m) return true;
  }
  return false;
}

/**
 * Returns true iff any card from the chain identified by `m` has been
 * defeated (`killPile`) or eliminated (`outOfPlayPile`). Discard piles
 * are NOT consulted: an Ahunt expiring at end-of-long-event is a
 * normal lifecycle event, not a defeat — the Dragon's other
 * manifestations remain valid and the lair keeps its auto-attack.
 *
 * The scan is O(total terminal-pile size) with a tag check.
 */
export function isManifestationDefeated(state: GameState, m: ManifestId): boolean {
  // Legendary Hoard (td-127): a Dragon held inverted under a hoard is out of
  // play pending the hoard's discard — its chain counts as defeated.
  if (hoardHeldManifestIds(state).has(m as string)) return true;
  for (const player of state.players) {
    if (chainCardInPile(state, m, player.outOfPlayPile)) return true;
    if (chainCardInPile(state, m, player.killPile)) return true;
  }
  return false;
}

/**
 * Defeat-cascade pass (METD §4.2). When any manifestation card lands
 * in a terminal off-board pile (`killPile` for defeats, `outOfPlayPile`
 * for elimination/removal-from-play), every sister card of the same
 * chain that is still in play is swept into the **owning** player's
 * `outOfPlayPile`. This blocks further plays of the chain (via
 * {@link isManifestationDefeated}) and removes lair augmentations
 * (because no `dragon-at-home` permanent-event remains in `cardsInPlay`).
 *
 * Routine discards (long-event expiry, hand-size discards) are
 * intentionally not a trigger — they don't break the chain.
 *
 * The pass is idempotent — running it twice is a no-op once the cascade
 * is fully resolved. Owner is derived from the instance ID prefix via
 * {@link ownerOf}, so cross-player sweeps land in the correct
 * player's pile (preserving the no-card-disappears invariant and the
 * §4.1 MP attribution rule).
 */
export function applyManifestationCascade(state: GameState): GameState {
  // Identify every chain that has a card in a terminal off-board pile.
  const removed = new Set<string>();
  for (const player of state.players) {
    for (const pile of [player.outOfPlayPile, player.killPile]) {
      for (const card of pile) {
        const def = defById(state, card.definitionId);
        const m = manifestIdOf(def);
        if (m) removed.add(m as string);
      }
    }
  }
  for (const m of hoardHeldManifestIds(state)) removed.add(m);
  if (removed.size === 0) return state;

  // Sweep in-play sister cards. Each gets routed to its owner's
  // outOfPlayPile based on the instance ID prefix.
  const players = state.players.map(p => ({ ...p, cardsInPlay: [...p.cardsInPlay], characters: { ...p.characters } }));
  const additions: Record<string, CardInstance[]> = {};
  let changed = false;
  for (let pi = 0; pi < players.length; pi++) {
    const p = players[pi];
    const keep: typeof p.cardsInPlay = [];
    for (const card of p.cardsInPlay) {
      const def = defById(state, card.definitionId);
      const m = manifestIdOf(def);
      if (m && removed.has(m as string)) {
        const owner = ownerOf(card.instanceId) as string;
        (additions[owner] ??= []).push(toCardInstance(card));
        changed = true;
      } else {
        keep.push(card);
      }
    }
    p.cardsInPlay = keep;
  }
  if (!changed) return state;
  // Apply additions to the matching player's outOfPlayPile.
  const finalPlayers = players.map(p => {
    const adds = additions[p.id as string];
    if (!adds || adds.length === 0) return p;
    return { ...p, outOfPlayPile: [...p.outOfPlayPile, ...adds] };
  }) as unknown as readonly [PlayerState, PlayerState];
  return { ...state, players: finalPlayers };
}

/**
 * Returns a site's automatic-attacks filtered for the current game state.
 *
 * - If the site is a Dragon lair (`lairOf` set) and that Dragon is
 *   defeated, the site's Dragon-typed printed attacks are suppressed.
 * - Any in-play "At-Home" permanent-event for the same Dragon appends an
 *   additional Dragon attack, *unless* the matching Ahunt long-event is
 *   also in play (the rule's "Unless [Dragon] Ahunt is in play" clause).
 *
 * Callers in reducer-site / legal-actions should always use this instead
 * of reading `siteDef.automaticAttacks` directly, so all manifestation
 * gating lives in one place.
 */
export function getActiveAutoAttacks(
  state: GameState,
  siteDef: SiteCard,
  siteInstanceId?: CardInstanceId,
): readonly AutomaticAttack[] {
  const lairOf = (siteDef as { lairOf?: ManifestId }).lairOf;

  let printed: readonly AutomaticAttack[] = siteDef.automaticAttacks;

  if (lairOf) {
    if (isManifestationDefeated(state, lairOf)) {
      // Dragon defeated → strip its Dragon-typed printed attacks. Other
      // attacks on the same site (rare) are left intact.
      printed = printed.filter(a => normalizeCreatureRace(a.creatureType) !== Race.Dragon);
    }

    // Augment with any in-play At-Home effect for this manifestation,
    // unless the matching Ahunt is also in play.
    if (!isAhuntInPlay(state, lairOf)) {
      const augments = collectAtHomeAttacks(state, lairOf);
      if (augments.length > 0) printed = [...printed, ...augments];
    }
  }

  // `cancel-auto-attacks` scope 'printed' — Rhosgobel (as-159): "If the
  // Wizard card Radagast is in play, the automatic-attacks are removed."
  // Strips all of the site's *printed* automatic-attacks while the rule's
  // `when` condition holds. Applied before hazard augments so attacks added
  // to the site by hazard effects are unaffected.
  const printedCancelRule = findCancelAutoAttacksRule(siteDef, 'printed');
  if (printedCancelRule && printed.length > 0 && cancelAutoAttacksConditionMet(state, printedCancelRule)) {
    logDetail(`cancel-auto-attacks (printed): condition met — all ${printed.length} printed automatic-attack(s) at ${siteDef.name} removed`);
    printed = [];
  }

  // Augment with any permanent-event-auto-attack effects targeting this site.
  const peAugments = collectPermanentEventAttacks(state, siteDef);
  let combined: readonly AutomaticAttack[] = peAugments.length === 0 ? printed : [...printed, ...peAugments];

  // FEAR! FIRE! FOES! (as-29) Mode A: turn-scoped `extra-automatic-attack`
  // constraints append one additional real automatic-attack to the specific
  // site *instance* they were created at (matched by instance id, not
  // definition id, so only the targeted company's site is augmented).
  if (siteInstanceId) {
    const extras = state.activeConstraints.filter(
      c => c.kind.type === 'extra-automatic-attack' && c.kind.siteInstanceId === siteInstanceId,
    );
    for (const c of extras) {
      if (c.kind.type !== 'extra-automatic-attack') continue;
      logDetail(`extra-automatic-attack: appending ${c.kind.attack.creatureType || 'no-type'} attack (${c.kind.attack.strikes} strikes, ${c.kind.attack.prowess} prowess${c.kind.attack.forceDetainment ? ', detainment' : ''}) at ${siteDef.name}`);
      combined = [...combined, c.kind.attack];
    }
  }

  // MEBA: "If The Balrog is in play or has been defeated, ignore all Balrog
  // automatic-attacks (i.e., at The Under-gates)." Strip Balrog-typed attacks
  // (e.g. The Under-gates dm-38, 2×16) once the Balrog avatar has entered play
  // or has been defeated/eliminated.
  if (combined.some(a => normalizeCreatureRace(a.creatureType) === Race.Balrog) && isBalrogInPlayOrDefeated(state)) {
    const before = combined.length;
    combined = combined.filter(a => normalizeCreatureRace(a.creatureType) !== Race.Balrog);
    logDetail(`MEBA: Balrog in play or defeated — ${before - combined.length} Balrog automatic-attack(s) at ${siteDef.name} ignored`);
  }

  // `cancel-auto-attacks` scope 'first' — The Under-gates (dm-38 / as-165):
  // "If Balrog of Moria is in play ... the first automatic attack is
  // canceled." Removes the first attack of the combined list while the
  // rule's `when` condition holds.
  const firstCancelRule = findCancelAutoAttacksRule(siteDef, 'first');
  if (firstCancelRule && combined.length > 0 && cancelAutoAttacksConditionMet(state, firstCancelRule)) {
    combined = combined.slice(1);
    logDetail(`cancel-auto-attacks (first): condition met — first attack at ${siteDef.name} canceled`);
  }

  // Vile Fumes (wh-54): a `replace-automatic-attacks` constraint matching
  // this site definition replaces the entire attack list with its single
  // bespoke attack (Gas). "Its normal automatic-attacks are replaced with:
  // Gas …". Applies to all versions of the site (matched by definition ID).
  const replace = state.activeConstraints.find(
    c => c.kind.type === 'replace-automatic-attacks' && c.kind.siteDefinitionId === siteDef.id,
  );
  if (replace && replace.kind.type === 'replace-automatic-attacks') {
    const a = replace.kind.attack;
    logDetail(`replace-automatic-attacks: ${siteDef.name} automatic-attacks replaced with ${a.creatureType} (${a.strikes} strike, ${a.prowess} prowess${a.uncancelable ? ', uncancelable' : ''})`);
    // Map the constraint's `uncancelable`/`eachCharacter` flags onto the
    // shared combat-rule strings consumed by `handleSiteAutomaticAttacks`.
    const combatRules: string[] = [];
    if (a.uncancelable) combatRules.push('cannot-be-canceled');
    if (a.eachCharacter) combatRules.push('each-character');
    return [{
      creatureType: a.creatureType,
      strikes: a.strikes,
      prowess: a.prowess,
      ...(a.body !== undefined ? { body: a.body } : {}),
      ...(combatRules.length > 0 ? { combatRules } : {}),
    }];
  }

  // Whole Villages Roused (wh-31): a `mirror-automatic-attacks` constraint
  // matching this site *instance* (not definition id — only the visiting
  // company's own copy is affected, for this turn only) replaces the entire
  // attack list with the corresponding site card's (other alignment, same
  // name) automatic-attacks, each boosted by the constraint's prowessBoost
  // and carrying its baked-in detainment mode.
  const mirror = siteInstanceId
    ? state.activeConstraints.find(
      c => c.kind.type === 'mirror-automatic-attacks' && c.kind.siteInstanceId === siteInstanceId,
    )
    : undefined;
  if (mirror && mirror.kind.type === 'mirror-automatic-attacks') {
    const mirrorKind = mirror.kind;
    const mirrorDef = state.cardPool[mirrorKind.mirrorSiteDefinitionId] as SiteCard | undefined;
    const mirrorAttacks = mirrorDef?.automaticAttacks ?? [];
    logDetail(`mirror-automatic-attacks: ${siteDef.name} automatic-attacks replaced with ${mirrorDef?.name ?? mirrorKind.mirrorSiteDefinitionId as string}'s ${mirrorAttacks.length} attack(s), +${mirrorKind.prowessBoost} prowess`);
    return mirrorAttacks.map(a => ({
      ...a,
      prowess: a.prowess + mirrorKind.prowessBoost,
      ...(mirrorKind.detainmentAgainstPlayer !== undefined ? { detainmentAgainstPlayer: mirrorKind.detainmentAgainstPlayer } : {}),
      ...(mirrorKind.detainmentAgainstOvert ? { detainmentAgainstOvert: true } : {}),
    }));
  }

  // Roots of the Earth (ba-74): a `site-instance-transform` strips all
  // automatic-attacks from the associated Darkhaven instance and adds an Orcs
  // 5/9 auto-attack to every other version. Lord and Usurper (ba-65): both the
  // associated and the other versions lose their Dwarf auto-attacks
  // (`removeAutoAttacksByRace`), and the other versions additionally gain an
  // Orcs 4/7 attack. Requires the queried site instance to distinguish the two.
  const transform = resolveSiteInstanceTransform(state, siteDef.id, siteInstanceId);
  if (transform) {
    const roleCfg = transform.role === 'associated'
      ? transform.effect.associated
      : transform.effect.others;
    if (transform.role === 'associated' && transform.effect.associated.removeAllAutoAttacks) {
      logDetail(`site-instance-transform: ${siteDef.name} is the associated ${transform.effect.associated.siteType} — all automatic-attacks removed`);
      return [];
    }
    if (roleCfg.removeAutoAttacksByRace) {
      const race = roleCfg.removeAutoAttacksByRace;
      const before = combined.length;
      combined = combined.filter(a => normalizeCreatureRace(a.creatureType) !== race);
      logDetail(`site-instance-transform: ${transform.role} version of ${siteDef.name} loses ${before - combined.length} ${race} automatic-attack(s)`);
    }
    if (transform.role === 'other' && transform.effect.others.addAutoAttack) {
      const add = transform.effect.others.addAutoAttack;
      logDetail(`site-instance-transform: other version of ${siteDef.name} gains ${add.creatureType} auto-attack (${add.strikes} strikes, ${add.prowess} prowess)`);
      combined = [...combined, { creatureType: add.creatureType, strikes: add.strikes, prowess: add.prowess }];
    }
  }

  return combined;
}

/**
 * The site's `cancel-auto-attacks` rule of the given scope, if any. One rule
 * per scope is honored — a site declaring several of the same scope only has
 * its first considered, matching the pre-DSL behavior.
 */
function findCancelAutoAttacksRule(
  siteDef: SiteCard,
  scope: 'printed' | 'first',
): CancelAutoAttacksSiteRule | undefined {
  return getCardEffects(siteDef).find(
    (e): e is CancelAutoAttacksSiteRule =>
      e.type === 'site-rule' && e.rule === 'cancel-auto-attacks' && e.scope === scope,
  );
}

/**
 * Evaluates a `cancel-auto-attacks` rule's `when` condition against the
 * card-name context `{ inPlayAnywhere, charactersInPlayAnywhere,
 * defeatedAnywhere }` — the same name lists the player-state context
 * exposes, so a site condition reads identically to a card condition
 * ("while Radagast is in play", "while Balrog of Moria is in play", "once
 * Balrog of Moria has been defeated").
 */
function cancelAutoAttacksConditionMet(state: GameState, rule: CancelAutoAttacksSiteRule): boolean {
  return matchesContext(rule.when, {
    inPlayAnywhere: buildInPlayNames(state),
    charactersInPlayAnywhere: charactersInPlayNames(state),
    defeatedAnywhere: defeatedNames(state),
  });
}

/**
 * The card names of every card in either player's `killPile` or
 * `outOfPlayPile` — the terminal piles a card lands in once defeated or
 * removed from play (see {@link isManifestationDefeated}). Exposed to the
 * DSL as `defeatedAnywhere` so a site condition can say "once has been
 * defeated" without the effect staying tied to the card's continued
 * presence in play. The Under-gates (dm-38 / as-165): "If Balrog of Moria
 * is in play or if it ... has been defeated, the first automatic attack is
 * canceled" — the "is in play" half reads `inPlayAnywhere`, the "has been
 * defeated" half reads this.
 */
function defeatedNames(state: GameState): readonly string[] {
  const names: string[] = [];
  for (const player of state.players) {
    for (const card of [...player.killPile, ...player.outOfPlayPile]) {
      const def = defById(state, card.definitionId);
      if (def && 'name' in def) names.push(def.name);
    }
  }
  return names;
}

/**
 * The card names of every character in play, for either player.
 *
 * Names rather than definition ids, so all printings of one character count as
 * the same person (Gandalf is hero Wizard tw-156 and Fallen-wizard wh-4;
 * Radagast is tw-178 / wh-8). Exposed to the DSL as `charactersInPlayAnywhere`
 * in the player-state context, which is what lets a card say "discard this card
 * if <character> comes into play" (Gandalf the White Rider as-11) — the
 * `inPlay` / `inPlayAnywhere` name lists cover `cardsInPlay` only and never see
 * characters.
 */
export function charactersInPlayNames(state: GameState): readonly string[] {
  const names: string[] = [];
  for (const player of state.players) {
    for (const char of Object.values(player.characters)) {
      const name = defById(state, char.definitionId)?.name;
      if (name !== undefined) names.push(name);
    }
  }
  return names;
}

/**
 * MEBA: true once The Balrog avatar has entered play (present in any player's
 * `characters`) or has been defeated/eliminated (present in any player's
 * `outOfPlayPile`). Backs the rule that Balrog automatic-attacks are ignored
 * from that point on.
 */
function isBalrogInPlayOrDefeated(state: GameState): boolean {
  for (const player of state.players) {
    for (const char of Object.values(player.characters)) {
      if (isBalrogAvatarDef(defById(state, char.definitionId))) return true;
    }
    for (const card of player.outOfPlayPile) {
      if (isBalrogAvatarDef(defById(state, card.definitionId))) return true;
    }
  }
  return false;
}

/**
 * True iff a long-event sharing the given manifestation id is in play
 * for either player. For Dragon chains this means "the Ahunt is up".
 */
function isAhuntInPlay(state: GameState, m: ManifestId): boolean {
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const def = defById(state, card.definitionId);
      if (manifestIdOf(def) !== m) continue;
      if ((def as HazardEventCard | undefined)?.eventType === 'long') return true;
    }
  }
  return false;
}

/**
 * Returns true when a `reduce-attacks-to-one` permanent event (i.e. *Forewarned
 * Is Forearmed*) in either player's cardsInPlay applies to the attack.
 *
 * The card says "*Any* creature or other hazard" and "*Any* non-Dragon Lair
 * site", and is not played on a company, so it reduces attacks whichever player
 * controls it (CoE 5.3.1). That includes attacks made by its own controller.
 *
 * Pass `site` when reducing a site's automatic-attacks: CoE 9.3.5 stops a hero
 * resource event affecting a minion site, and vice versa, so an opponent's copy
 * of the opposing alignment is ignored there. The defender's own copy still
 * applies, which keeps CoE 9.3.F2 (a Fallen-wizard's hero resources may affect
 * automatic-attacks on their minion sites). Creature attacks have no such limit.
 */
export function isReduceAttacksToOneInPlay(
  state: GameState,
  site?: { readonly def: SiteCard; readonly defendingPlayerIndex: number },
): boolean {
  for (let playerIndex = 0; playerIndex < state.players.length; playerIndex++) {
    for (const card of state.players[playerIndex].cardsInPlay) {
      const def = defById(state, card.definitionId);
      if (!def || !hasPlayFlag(def, 'reduce-attacks-to-one')) continue;
      if (
        site && playerIndex !== site.defendingPlayerIndex
        && 'alignment' in def && alignmentsOppose(def.alignment, site.def.alignment)
      ) {
        logDetail(`Forewarned Is Forearmed: ${def.alignment} copy held by opponent cannot affect ${site.def.alignment} site "${site.def.name}" (CoE 9.3.5)`);
        continue;
      }
      return true;
    }
  }
  return false;
}

/**
 * True when one alignment is hero and the other minion, the pairing CoE 9.3.5
 * keeps apart. Balrog sites count as minion, as a Balrog player's location deck
 * is built from minion sites (CoE 1.4.B1). Fallen-wizard cards oppose neither.
 */
function alignmentsOppose(a: string, b: string): boolean {
  const isMinion = (alignment: string) => alignment === 'ringwraith' || alignment === 'balrog';
  return (a === 'wizard' && isMinion(b)) || (isMinion(a) && b === 'wizard');
}

/**
 * Collects `permanent-event-auto-attack` augmentations targeting the given site
 * from all cards currently in any player's cardsInPlay. These are Spawn-type
 * hazard events (e.g. Balrog of Moria TW-12, Monstrosity of Diverse Shape BA-21)
 * that explicitly list site IDs they augment. Unlike dragon-at-home, these are
 * not gated by any manifestation chain — they augment any listed site regardless.
 */
function collectPermanentEventAttacks(state: GameState, siteDef: SiteCard): AutomaticAttack[] {
  const out: AutomaticAttack[] = [];
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const def = defById(state, card.definitionId);
      const effects = (def as { effects?: readonly CardEffect[] } | undefined)?.effects;
      if (!effects) continue;
      for (const e of effects) {
        if (e.type === 'faction-siege') {
          // Long Grievous Siege (ba-40): every version of the besieged site
          // (matched by printed name — hero/minion twins use distinct
          // definition ids) gains an additional automatic-attack whose type
          // derives from the target faction's race. The attack is detainment
          // against the siege controller's own companies only.
          if (card.attachedToSite === undefined || card.pendingTriggerAttack) continue;
          const boundDef = defById(state, card.attachedToSite);
          if (!boundDef || boundDef.name !== siteDef.name) continue;
          const factionEntry = state.players
            .flatMap(p => p.cardsInPlay)
            .find(c => c.instanceId === card.attachedTo);
          const factionDef = factionEntry ? defById(state, factionEntry.definitionId) : undefined;
          if (!factionDef || !isFactionCard(factionDef)) continue;
          const creatureType = factionRaceToAttackType(factionDef.race);
          logDetail(`faction-siege: ${cardName(state, card.definitionId, '?')} adds ${creatureType} auto-attack (${e.attack.strikes} strikes, ${e.attack.prowess} prowess, detainment vs ${player.id as string}) at ${siteDef.name}`);
          out.push({
            creatureType,
            strikes: e.attack.strikes,
            prowess: e.attack.prowess,
            sourceInstanceId: card.instanceId,
            detainmentAgainstPlayer: player.id,
          });
          continue;
        }
        if (e.type !== 'permanent-event-auto-attack') continue;
        const eff = e;
        // Match either an explicitly listed site definition (Spawn-type events),
        // or, when `siteType` is set, every site of that printed type (Fell
        // Winter le-111: "Each Border-hold receives an additional auto-attack"),
        // or, when `boundSite` is set, every version of the site the card was
        // played on (Nature's Revenge wh-27) — matched by printed name, since
        // the hero/minion/FW/Balrog printings are distinct definitions.
        const matchesById = eff.siteIds.includes(siteDef.id);
        const matchesByType = eff.siteType !== undefined && siteDef.siteType === eff.siteType;
        let matchesByBinding = false;
        if (eff.boundSite && card.attachedToSite !== undefined && !card.pendingTriggerAttack) {
          matchesByBinding = defById(state, card.attachedToSite)?.name === siteDef.name;
        }
        if (!matchesById && !matchesByType && !matchesByBinding) continue;
        out.push({
          creatureType: eff.attack.creatureType,
          strikes: eff.attack.strikes,
          prowess: eff.attack.prowess,
          body: eff.attack.body,
          combatRules: eff.attack.combatRules,
          sourceInstanceId: card.instanceId,
        });
      }
    }
  }
  return out;
}

/**
 * Collects every `dragon-at-home` augmentation attack contributed by
 * in-play permanent-events whose `manifestId` matches.
 */
function collectAtHomeAttacks(state: GameState, m: ManifestId): AutomaticAttack[] {
  const out: AutomaticAttack[] = [];
  for (const player of state.players) {
    for (const card of player.cardsInPlay) {
      const def = defById(state, card.definitionId);
      if (manifestIdOf(def) !== m) continue;
      const effects = (def as { effects?: readonly { type: string }[] }).effects;
      if (!effects) continue;
      for (const e of effects) {
        if (e.type === 'dragon-at-home') {
          const attack = (e as DragonAtHomeEffect).attack;
          // Printed combat rules (Eärcaraxë at Home td-22: "attacker chooses
          // defending characters") plus Legendary Hoard (td-127): "Target
          // Dragon's automatic-attack cannot be cancelled."
          const combatRules = [
            ...(attack.combatRules ?? []),
            ...(isAtHomeHoarded(state, card.instanceId) && !attack.combatRules?.includes('cannot-be-canceled')
              ? ['cannot-be-canceled'] : []),
          ];
          out.push({
            creatureType: attack.creatureType,
            strikes: attack.strikes,
            prowess: attack.prowess,
            ...(attack.body !== undefined ? { body: attack.body } : {}),
            // King under the Mountain (td-126): lets `finalizeCombat`
            // identify this attack as the augmented "at home" attack (as
            // opposed to the lair's baseline printed attack) by resolving
            // this instance's definition and checking for a `dragon-at-home`
            // effect — mirrors `collectPermanentEventAttacks`'s `sourceInstanceId`.
            sourceInstanceId: card.instanceId,
            ...(combatRules.length > 0 ? { combatRules } : {}),
          });
        }
      }
    }
  }
  return out;
}

/** Base attack numbers {@link consumePendingAttackModifier} adjusts. */
export interface PendingAttackModifierBase {
  readonly strikesTotal: number;
  readonly strikeProwess: number;
  readonly creatureBody: number | null;
}

/** Result of consuming a `pending-attack-modifier` constraint. */
export interface PendingAttackModifierResult extends PendingAttackModifierBase {
  readonly state: GameState;
  readonly cancelProtection?: {
    readonly sourceInstanceId: CardInstanceId;
    readonly strikesModifier: number;
    readonly prowessModifier: number;
    readonly bodyModifier: number;
  };
}

/**
 * Shared math for {@link consumePendingAttackModifier} and
 * {@link duplicatePendingAttackModifier}: finds the `pending-attack-modifier`
 * constraint targeting `companyId`/`siteDefinitionId` (if any) and applies
 * its deltas to `base` exactly as the live combat `modify-attack` action
 * would. `consume` controls whether the constraint is removed from state —
 * see the two wrappers for when each is appropriate.
 */
function applyPendingAttackModifier(
  state: GameState,
  companyId: CompanyId,
  siteDefinitionId: CardDefinitionId,
  base: PendingAttackModifierBase,
  consume: boolean,
): PendingAttackModifierResult {
  const constraint = state.activeConstraints.find(
    c => c.target.kind === 'company'
      && c.target.companyId === companyId
      && c.kind.type === 'pending-attack-modifier'
      && c.kind.siteDefinitionId === siteDefinitionId,
  );
  if (!constraint || constraint.kind.type !== 'pending-attack-modifier') {
    return { ...base, state };
  }
  const { strikesModifier, prowessModifier, bodyModifier, firstCancelRemovesEffect } = constraint.kind;
  const newStrikesTotal = strikesModifier !== 0 ? Math.max(1, base.strikesTotal + strikesModifier) : base.strikesTotal;
  const appliedStrikesDelta = newStrikesTotal - base.strikesTotal;
  const newStrikeProwess = base.strikeProwess + prowessModifier;
  const newCreatureBody = base.creatureBody === null ? null : base.creatureBody + bodyModifier;
  logDetail(`${consume ? 'Consuming' : 'Duplicating'} pending-attack-modifier from "${cardName(state, constraint.sourceDefinitionId, '?')}": strikes ${base.strikesTotal} → ${newStrikesTotal}, prowess ${base.strikeProwess} → ${newStrikeProwess}, creature body ${base.creatureBody ?? 'n/a'} → ${newCreatureBody ?? 'n/a'}`);
  const nextState = consume ? removeConstraint(state, constraint.id) : state;
  return {
    state: nextState,
    strikesTotal: newStrikesTotal,
    strikeProwess: newStrikeProwess,
    creatureBody: newCreatureBody,
    ...(firstCancelRemovesEffect
      ? {
          cancelProtection: {
            sourceInstanceId: constraint.source,
            strikesModifier: appliedStrikesDelta,
            prowessModifier,
            bodyModifier,
          },
        }
      : {}),
  };
}

/**
 * Consumes the first `pending-attack-modifier` constraint (Unabated in
 * Malice ba-26, played openly in M/H onto a not-yet-initiated site
 * automatic-attack — see {@link ../types/pending.js}) targeting `companyId`
 * and bound to `siteDefinitionId`, applying its deltas to `base` exactly as
 * the live combat `modify-attack` action would. Returns `base` unchanged
 * (with the input `state`) when no such constraint exists.
 *
 * Called from `reducer-site.ts`'s site phase automatic-attack initiation —
 * the real automatic-attack, which single-use-consumes the constraint. A
 * Tidings of Bold Spies duplicate created *before* the real attack instead
 * calls {@link duplicatePendingAttackModifier}, which does not consume it:
 * per CoE Rulings Digest #61/#103, "the original auto[matic]-attack is
 * still affected by Unabated in Malice, because [it] has not been canceled
 * (and can't be until the site phase)" — the same modifier applies again
 * when the real automatic-attack is later faced.
 */
export function consumePendingAttackModifier(
  state: GameState,
  companyId: CompanyId,
  siteDefinitionId: CardDefinitionId,
  base: PendingAttackModifierBase,
): PendingAttackModifierResult {
  return applyPendingAttackModifier(state, companyId, siteDefinitionId, base, true);
}

/**
 * Duplicates (without consuming) the first `pending-attack-modifier`
 * constraint targeting `companyId`/`siteDefinitionId` onto `base` — used by
 * Tidings of Bold Spies (le-143) when it duplicates a site's not-yet-faced
 * automatic-attack into an immediate M/H-phase attack. Per CoE Rulings
 * Digest #61/#103, a modifier already pending on that automatic-attack (e.g.
 * Unabated in Malice, played earlier this M/H phase) is duplicated onto the
 * Tidings attack too, but the constraint itself is left in place so it still
 * applies to the real automatic-attack later, even if this duplicate's copy
 * of the effect is subsequently canceled.
 */
export function duplicatePendingAttackModifier(
  state: GameState,
  companyId: CompanyId,
  siteDefinitionId: CardDefinitionId,
  base: PendingAttackModifierBase,
): PendingAttackModifierResult {
  return applyPendingAttackModifier(state, companyId, siteDefinitionId, base, false);
}

/**
 * Installs a `pending-attack-modifier` constraint (see
 * {@link consumePendingAttackModifier}) for a from-hand `modify-attack`
 * hazard-event (Unabated in Malice ba-26) played openly during the M/H
 * phase directly onto the destination company's site automatic-attack,
 * rather than on a live combat.
 */
export function installPendingAttackModifier(
  state: GameState,
  companyId: CompanyId,
  siteDefinitionId: CardDefinitionId,
  sourceInstanceId: CardInstanceId,
  sourceDefinitionId: CardDefinitionId,
  modifier: {
    readonly strikesModifier: number;
    readonly prowessModifier: number;
    readonly bodyModifier: number;
    readonly firstCancelRemovesEffect: boolean;
  },
): GameState {
  return addConstraint(state, {
    source: sourceInstanceId,
    sourceDefinitionId,
    scope: { kind: 'company-site-phase', companyId },
    target: { kind: 'company', companyId },
    kind: {
      type: 'pending-attack-modifier',
      strikesModifier: modifier.strikesModifier,
      prowessModifier: modifier.prowessModifier,
      bodyModifier: modifier.bodyModifier,
      firstCancelRemovesEffect: modifier.firstCancelRemovesEffect,
      siteDefinitionId,
    },
  });
}

/**
 * The manifestation entities an attack in combat is "an attack by a
 * manifestation of" — every {@link ManifestId} the attack's source card
 * belongs to (its own definition id plus its `manifestId` chain tag).
 * Exposed to combat play-target filters as `attack.manifestationOf`, so
 * `{ "attack.manifestationOf": { "$includes": "tw-90" } }` matches "an attack
 * by a manifestation of Smaug" (Passion of Wrath td-53).
 *
 * - Hazard-creature attacks (played, on-guard, attacking in place via The
 *   Hunt / Long Dark Reach): the creature card (Smaug tw-90).
 * - Ahunt long-event attacks: the long-event (Smaug Ahunt td-70).
 * - Site automatic-attacks: only the augmented attack an in-play
 *   "<Dragon> at Home" permanent-event contributes (Smaug at Home td-71) —
 *   g.man.3: a lair's printed Dragon automatic-attack is not a
 *   manifestation.
 *
 * Returns `[]` for any other attack source.
 */
export function attackManifestationIds(
  state: GameState,
  combat: import('../index.js').CombatState,
): readonly string[] {
  const source = combat.attackSource;
  let sourceInstanceId: CardInstanceId | undefined;
  switch (source.type) {
    case 'creature':
    case 'played-auto-attack':
      sourceInstanceId = source.instanceId;
      break;
    case 'on-guard-creature':
      sourceInstanceId = source.cardInstanceId;
      break;
    case 'hunt-attack':
    case 'long-dark-reach-attack':
      sourceInstanceId = source.creatureInstanceId;
      break;
    case 'ahunt':
      sourceInstanceId = source.longEventInstanceId;
      break;
    case 'automatic-attack': {
      const siteDefId = resolveInstanceId(state, source.siteInstanceId);
      const siteDef = siteDefId ? defById(state, siteDefId) : undefined;
      if (!siteDef || !isSiteCard(siteDef)) return [];
      const aa = getActiveAutoAttacks(state, siteDef, source.siteInstanceId)[source.attackIndex];
      const atHomeId = aa?.sourceInstanceId;
      if (!atHomeId) return [];
      const atHomeDefId = resolveInstanceId(state, atHomeId);
      const atHomeDef = atHomeDefId ? defById(state, atHomeDefId) : undefined;
      if (!getCardEffects(atHomeDef).some(e => e.type === 'dragon-at-home')) return [];
      sourceInstanceId = atHomeId;
      break;
    }
    default:
      return [];
  }
  const defId = resolveInstanceId(state, sourceInstanceId);
  const def = defId ? defById(state, defId) : undefined;
  if (!def) return [];
  const m = manifestIdOf(def);
  return m && m !== def.id ? [def.id as string, m as string] : [def.id as string];
}
