/**
 * @module ai/h2/services/strike/ability
 *
 * What a character is worth striking **for his abilities**, rather than for his
 * prowess or his marshalling points.
 *
 * The attack model priced a strike target by two things: how likely it was to
 * beat the strike (`needAgainst`) and what harming it denied the opponent's
 * site phase (`denial`). Both are blind to the character's card text, and the
 * blindness has a name — Fatty Bolger (tw-495), prowess 1, body 8, who "can tap
 * to cancel a strike against another Hobbit in his company". The defender would
 * never assign him to a strike, so the old defender-assigns model never struck
 * him at all; and had it struck him, tapping him would have been priced as the
 * loss of a prowess-1 scout's resource play, which is close to nothing. Both
 * readings miss the point of aiming at him, which is that a *tapped* Fatty
 * cannot pay the tap that cancels strikes for the rest of the combat.
 *
 * So this classifies a character definition's effects into what striking him
 * takes away, and — deliberately — it classifies rather than prices. The output
 * is structural: which abilities he has, and what removes each one. Turning
 * that into TSD is `denial`'s job, because the conversion needs `Tunables` and
 * a `Standing`, and `rosterOf` (which attaches this to every strike target) has
 * neither and should not grow them.
 *
 * **What removes an ability.** Two answers, and the difference is the whole
 * reason to aim at a character rather than simply to kill him:
 *
 * - **A tap.** An ability costing `{ tap: "self" }` needs an untapped bearer to
 *   pay it. Tapping him is therefore as good as removing it for this combat,
 *   at a fraction of the prowess a kill would need. This is the Fatty case, and
 *   it is why a two-strike attack that chooses its targets is worth so much
 *   more than its prowess suggests.
 * - **Leaving play.** Everything the card was doing goes with it, tap-gated or
 *   passive. A wound is priced between the two: he is not gone, but he does not
 *   untap at the end of the turn, so the tap-gated abilities stay unavailable
 *   into the opponent's next turn as well.
 *
 * **What is deliberately not counted.** `stat-modifier` on a character is his
 * *own* stat — the DSL gives it no way to reach a company-mate, which is what
 * `company-modifier` is for, and no character in the pool carries one. Those
 * modifiers are already folded into `effectiveStats.prowess`, which `rosterOf`
 * reads straight onto the target, so counting them here would price the same
 * prowess twice. The same goes for `mp-modifier`: what a character's points are
 * worth on elimination is `denial`'s `characterMp`, not an ability.
 */

import type { CardDefinition, Condition } from '@meccg/shared';
import { matchesCondition } from '@meccg/shared';

/**
 * How an ability is taken away.
 *
 * Ordered by what it costs the attacker to achieve, which is also the order the
 * pricer credits them in: a tap is the cheapest thing a strike can do.
 */
export type AbilityRemoval =
  /** Needs an untapped bearer to pay `{ tap: "self" }`; a tap suffices. */
  | 'tap'
  /** Passive while the card is in play; only leaving play stops it. */
  | 'leaves-play';

/** One combat-relevant ability, and what removes it. */
export interface AbilityNote {
  /** The effect type it came from, which is what a reader wants to see. */
  readonly kind: string;
  /** What takes it away. */
  readonly removal: AbilityRemoval;
  /** Why this counts, for the rationale that spends it. */
  readonly reason: string;
}

/** The combat-relevant abilities a strike target carries. */
export interface CombatAbilities {
  /** Abilities a tap alone takes away. */
  readonly tapGated: readonly AbilityNote[];
  /** Abilities that persist until the card leaves play. */
  readonly passive: readonly AbilityNote[];
}

/** A target with no card text worth striking for. */
export const NO_ABILITIES: CombatAbilities = { tapGated: [], passive: [] };

/**
 * Effect types whose whole purpose is to blunt an attack.
 *
 * Listed by effect type rather than by card name, which is the project's
 * standing rule for this kind of table: a new card printing `cancel-strike` is
 * priced the day its data lands, without this module hearing about it.
 */
const COMBAT_EFFECTS: Readonly<Record<string, string>> = {
  'cancel-strike': 'can cancel a strike',
  'cancel-attack': 'can cancel an attack',
  'enemy-modifier': 'weakens attacking creatures',
  'agent-attack-modifier': 'weakens agent attacks',
  'flee-from-strike': 'can flee a strike',
};

/**
 * Check kinds that are resolved *inside* combat.
 *
 * A body check is the roll that decides whether a strike wounds or kills, so a
 * character who modifies one is defending the whole company against the strike
 * sequence. A corruption check is not combat, and its modifier is not counted.
 */
const COMBAT_CHECKS: ReadonlySet<string> = new Set(['body']);

/** The fields of an effect this needs, without depending on the whole DSL union. */
interface EffectShape {
  readonly type?: string;
  readonly cost?: { readonly tap?: string };
  readonly check?: string;
  readonly action?: string;
  readonly scope?: string;
  readonly target?: string;
  readonly filter?: Condition;
  readonly when?: Condition;
}

/**
 * The guards on a tap-to-cancel-a-strike ability a character carries.
 *
 * `combatAbilitiesOf` classifies the ability as tap-gated so that *removing* it
 * can be priced; this is the other half — the conditions under which the
 * defence can *spend* it, which the sequence enumeration needs to model the
 * defender tapping this character instead of rolling against a strike.
 */
export interface StrikeCancelGuard {
  /** Which struck company-mates it protects, or undefined for any of them. */
  readonly filter?: Condition;
  /** Which attacks it works against (enemy race), or undefined for all. */
  readonly when?: Condition;
}

/**
 * The tap-to-cancel-a-strike ability of a character definition, or null.
 *
 * Recognised in exactly the shape the engine's legal-action scan accepts
 * (`legal-actions/combat.ts`): a `cancel-strike` effect costing
 * `{ tap: "self" }` and targeting `other-in-company` — Fatty Bolger (tw-495),
 * who "can tap to cancel a strike against another Hobbit in his company". The
 * self-protecting item/ally variants are deliberately not returned: they ride
 * on the struck card itself and cancel only its own strike, which is a
 * different decision than spending a company-mate's tap.
 */
export function strikeCancelGuardOf(def: CardDefinition | undefined): StrikeCancelGuard | null {
  const effects = (def as unknown as { effects?: readonly EffectShape[] } | undefined)?.effects;
  if (!effects) return null;
  for (const effect of effects) {
    if (effect.type !== 'cancel-strike') continue;
    if (effect.cost?.tap !== 'self') continue;
    if (effect.target !== 'other-in-company') continue;
    return { filter: effect.filter, when: effect.when };
  }
  return null;
}

/**
 * Whether a cancel ability could be spent on a strike against `targetDef`.
 *
 * Mirrors the engine's own eligibility test (`legal-actions/combat.ts`): the
 * `when` condition is evaluated against the attack's race — only when one is
 * known, exactly as the engine only builds the enemy context when the combat
 * carries a creature race — and the `filter` against the struck character's
 * printed race, skills and name.
 */
export function cancelProtects(
  guard: StrikeCancelGuard,
  targetDef: CardDefinition | undefined,
  enemyRace?: string,
): boolean {
  if (guard.when) {
    const ctx: Record<string, unknown> = {};
    if (enemyRace !== undefined) ctx.enemy = { race: enemyRace };
    if (!matchesCondition(guard.when, ctx)) return false;
  }
  if (guard.filter) {
    if (!targetDef) return false;
    const def = targetDef as unknown as { race?: string; skills?: readonly string[]; name?: string };
    const target: Record<string, unknown> = {};
    if (def.race !== undefined) target.race = def.race;
    if (def.skills !== undefined) target.skills = def.skills;
    if (def.name !== undefined) target.name = def.name;
    if (!matchesCondition(guard.filter, { target })) return false;
  }
  return true;
}

/** The parts of a character in play that {@link selfStrikeCancelOf} reads. */
interface BearerShape {
  readonly definitionId: string;
  readonly items: readonly { readonly definitionId: string; readonly status: string }[];
  readonly allies: readonly { readonly definitionId: string; readonly status: string }[];
}

/** The parts of a combat that a `cancel-strike` `when` clause may read. */
interface CancelCombatShape {
  readonly attackSource: { readonly type: string };
  readonly creatureRace?: string;
  readonly creatureRaces?: readonly string[];
  readonly attackKeying?: readonly string[];
  readonly attackSiteKeyingTypes?: readonly string[];
  readonly attackKeyingRegionNames?: readonly string[];
}

/**
 * The name of an untapped item or ally a character bears that could tap to
 * cancel a strike of *this* combat against him, or null.
 *
 * Mirrors the engine's self-protecting scan (`selfCancelStrikeActions` in
 * `legal-actions/combat.ts`): a `cancel-strike` effect on the bearer's own
 * item or ally, costing `{ tap: "self" }`, with `target` absent or `"self"`,
 * whose `when` holds against the bearer and the attack's keying and race —
 * Elven Cloak (tw-225) against a creature keyed to Wilderness, Enruned Shield,
 * Noble Steed. The corruption-check variant (The One Ring) is left out: its
 * price is a check, not a tap, and is not modelled here.
 *
 * Without this the defence assigned a Giant keyed to Wilderness to an
 * unprotected character instead of to the dwarf wearing an Elven Cloak, who
 * would have cancelled it for the price of a tapped cloak (game
 * mxvqw4l2-bwc1gb seq 120).
 */
export function selfStrikeCancelOf(
  character: BearerShape,
  cardPool: Readonly<Record<string, CardDefinition>>,
  combat: CancelCombatShape,
): string | null {
  const bearerDef = cardPool[character.definitionId] as unknown as
    { race?: string; skills?: readonly string[]; name?: string } | undefined;
  let ctx: Record<string, unknown> | undefined;
  const contextFor = (): Record<string, unknown> => {
    if (ctx) return ctx;
    const attack: Record<string, unknown> = { source: combat.attackSource.type };
    if (combat.attackKeying && combat.attackKeying.length > 0) attack.keying = combat.attackKeying;
    if (combat.attackSiteKeyingTypes && combat.attackSiteKeyingTypes.length > 0) {
      attack.siteKeyingTypes = combat.attackSiteKeyingTypes;
    }
    if (combat.attackKeyingRegionNames && combat.attackKeyingRegionNames.length > 0) {
      attack.keyingRegionNames = combat.attackKeyingRegionNames;
    }
    ctx = {
      bearer: { skills: bearerDef?.skills ?? [], race: bearerDef?.race, name: bearerDef?.name },
      attack,
    };
    if (combat.creatureRace) {
      ctx.enemy = {
        race: combat.creatureRace,
        ...(combat.creatureRaces !== undefined ? { races: combat.creatureRaces } : {}),
      };
    }
    return ctx;
  };
  for (const card of [...character.items, ...character.allies]) {
    if (card.status !== 'untapped') continue;
    const def = cardPool[card.definitionId] as unknown as
      { name?: string; effects?: readonly EffectShape[] } | undefined;
    for (const effect of def?.effects ?? []) {
      if (effect.type !== 'cancel-strike') continue;
      if (effect.target && effect.target !== 'self') continue;
      if (effect.cost?.tap !== 'self') continue;
      if (effect.when && !matchesCondition(effect.when, contextFor())) continue;
      return def?.name ?? card.definitionId;
    }
  }
  return null;
}

/**
 * Whether this creature's own printed rule lets the **attacker** assign its
 * strikes ("Attacker chooses defending characters").
 *
 * The `scope: "all-attacks"` form of the same effect is a hazard *event*
 * granting the rule to every attack on the board rather than a creature
 * printing it for itself, and `chain-reducer.ts` draws the line in exactly this
 * place — so the same test is used here, and a creature is not credited with a
 * rule that some event elsewhere is providing.
 *
 * Nineteen creatures in the pool carry it, Cave-drake (le-66 / tw-020) among
 * them. The legacy `attackerChooses` column on the card data is null throughout
 * and is deliberately not read.
 */
export function attackerChoosesDefenders(def: CardDefinition | undefined): boolean {
  const effects = (def as unknown as { effects?: readonly EffectShape[] } | undefined)?.effects;
  if (!effects) return false;
  return effects.some(e => e.type === 'combat-attacker-chooses-defenders' && e.scope !== 'all-attacks');
}

/**
 * Whether an effect's cost requires the bearer to be untapped.
 *
 * `{ tap: "self" }` on a character *is* the character, so a tapped bearer can
 * no longer pay it. The other `tap` targets name someone else (`bearer` on an
 * item, a sage elsewhere in the company), and tapping this character does not
 * stop those — so they are passive as far as striking him goes.
 */
function needsUntapped(effect: EffectShape): boolean {
  return effect.cost?.tap === 'self';
}

/**
 * The combat abilities a character definition carries.
 *
 * A `grant-action` is included only when it is tap-gated. That is not a claim
 * that every tap-gated granted action matters in combat — most do not — but the
 * option it represents is genuinely lost when the bearer taps, and pricing the
 * whole family at one modest tunable is more honest than reading each apply
 * verb and guessing. The pricer names the tunable, so the assumption is visible
 * where it is spent rather than buried here.
 */
export function combatAbilitiesOf(def: CardDefinition | undefined): CombatAbilities {
  const effects = (def as unknown as { effects?: readonly EffectShape[] } | undefined)?.effects;
  if (!effects || effects.length === 0) return NO_ABILITIES;

  const tapGated: AbilityNote[] = [];
  const passive: AbilityNote[] = [];

  for (const effect of effects) {
    const type = effect.type;
    if (!type) continue;

    const combatReason = COMBAT_EFFECTS[type]
      ?? (type === 'check-modifier' && effect.check && COMBAT_CHECKS.has(effect.check)
        ? 'modifies body checks in combat'
        : type === 'grant-action' && needsUntapped(effect)
          ? 'has a tap-gated granted action'
          : null);
    if (!combatReason) continue;

    const note: AbilityNote = {
      kind: type,
      removal: needsUntapped(effect) ? 'tap' : 'leaves-play',
      reason: combatReason,
    };
    if (note.removal === 'tap') tapGated.push(note);
    else passive.push(note);
  }

  if (tapGated.length === 0 && passive.length === 0) return NO_ABILITIES;
  return { tapGated, passive };
}
