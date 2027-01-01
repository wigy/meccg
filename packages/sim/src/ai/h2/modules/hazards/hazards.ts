/**
 * @module ai/h2/modules/hazards/hazards
 *
 * The `hazards` module — spending the hazard limit against a moving company.
 *
 * §3.4 argues that hazard play does not fit the per-action evaluation seam, and
 * this module is the concession to that argument rather than a denial of it.
 * Three properties force the shape:
 *
 * - **The objective is denial, not damage** — priced in `denial.ts`, capped by
 *   what the opponent could actually have done with the characters.
 * - **Value is supermodular** — so a bundle is resolved as one sequence of
 *   attacks against a degrading roster (`services/strike/sequence`), never as a
 *   sum of independent scores.
 * - **The budget is the hazard limit** — a knapsack, searched with a beam whose
 *   width is a stated tunable and whose truncation is reported.
 *
 * **Where this departs from the plan, and why.** §3.4 asks for a plan committed
 * to the module context and recomputed only on deviation. This module re-plans
 * on every action instead. The reason is that it turned out not to need the
 * cache: attacks resolve one at a time against the company, so the roster read
 * from the view *already* carries the damage the earlier hazards did, and the
 * marginal value of the next creature is therefore correct without remembering
 * anything. Caching would buy speed and cost the ability to say that. The
 * dribbling failure the plan worried about is still prevented, by the other
 * half of the design: an action is scored by the value of the best *bundle*
 * that starts with it, so a first creature that looks weak alone is still
 * played when the pair is worth it — and once it is played, supermodularity
 * makes the second one look better, not worse, so the plan is not abandoned
 * halfway.
 *
 * **It also owns one moment inside combat.** Excess strikes are assigned by the
 * *attacking* player (CoE 3.iv), so the hazard seat is asked which enemy
 * character eats the extra strike. `combat` cannot answer that — every price it
 * knows has the wrong sign, because harm to that company is the thing being
 * aimed for — and this module already has the model: it is a denial choice like
 * any other, and the answer is whoever it hurts them most to lose.
 *
 * **The board's own modifiers are part of every plan.** Minions Stir gives every
 * Orc attack +1 strike and +1 prowess, and the modifier is declared against the
 * same two numbers the strike enumeration runs on. A long event lasts the turn
 * and a permanent one the game, so once it is out those are simply the numbers —
 * `planFor` resolves every bundle with the modifiers the hazard events in play
 * declare. Reading them only at the moment such a card is *played* priced that
 * play correctly and then went on under-valuing every creature behind it.
 *
 * **So a support event is priced by one counterfactual: the board with it.** The
 * baseline is the plan as it stands; the other arm is the plan as it would be if
 * this card were in play, which picks up its own modifiers *and* every condition
 * on the board that names it. The event is worth the difference between the two
 * best bundles, and worth nothing when the hand holds no attack the modifier
 * would reach — the answer that keeps it out of an empty plan.
 *
 * That second half is the whole of Doors of Night. It does nothing to an attack
 * itself; what it does is satisfy `inPlay: "Doors of Night"` on the Minions Stir
 * already out, turning +1 of each into +2. Pricing it by its own declared
 * effects finds nothing and declines; pricing the board with and without it
 * finds the upgrade.
 *
 * **What it still does not do.** Hazard events outside the families above —
 * the company restrictions, the cancels, everything whose value is "the opponent
 * may not do X" — are declined, so a decision containing them is only partly
 * covered and the registry says so. A non-creature placed *on guard* is a
 * different case and is scored: placement is free, so zero is its floor rather
 * than a guess.
 */

import { Alignment, CardStatus, Phase, ownerOf } from '@meccg/shared';
import type {
  CardDefinition, CardInstanceId, CombatState, CreatureKeyingMatch, GameAction, OpponentCompanyView, PlayerView,
} from '@meccg/shared';
import type { Evaluation, H2Module, ModuleContext, Outcome, Rationale } from '../../core/types.js';
import { netTsdDelta } from '../../core/tsd.js';
import { leaf, node } from '../../core/rationale.js';
import { scoredEvaluation } from '../../core/evaluation.js';
import { memoizeOnFirst } from '../../core/memo.js';
import { computeBeliefs } from '../../services/beliefs.js';
import { computeExposure } from '../../services/exposure.js';
import { computeHazardPlan } from '../../services/hazard-plan.js';
import { attackIsDetainment } from '../../../detainment.js';
import { bodyOf, effectiveStrikeProwess, needAgainst, rosterOf } from '../../services/strike/prowess.js';
import { strikeOutcomes } from '../../services/strike/strike-model.js';
import type { StrikeTarget } from '../../services/strike/prowess.js';
import type { AttackProfile } from '../../services/strike/sequence.js';
import { attackerChoosesDefenders } from '../../services/strike/ability.js';
import type { Bundle, BundleSearch, Candidate } from './bundle.js';
import { corruptionHazardGain } from './corruption-hazard.js';
import { callOfHomeGain, directInfluencePenaltyGain, influencePenaltyGain, siteDenialGain } from './event-families.js';
import { automaticAttacksOf } from '../../services/defence.js';
import { bestBundleStartingWith, planBundles } from './bundle.js';
import { denialContext, denialPricer } from '../../services/denial.js';
import {
  ALL_RACES, attackBoostOf, boostFor, boostForRace, boostInPlay, conditionOf, facedRacesFromHistory, inPlayNamed,
  mergeBoosts, nameOfDefinition, sameBoost, selfFacedRaceBoostOf,
} from '../../services/attack-modifiers.js';
import { unseenDeckCards } from '../../services/deck-reach.js';
import type { AttackBoost } from '../../services/attack-modifiers.js';
import { couldMatch, environmentLoss } from '../../services/event-value.js';
import type { Effect } from '../../services/event-value.js';

/** Action types this module scores. */
const OWNED_ACTION_TYPES = [
  'play-hazard', 'place-on-guard', 'assign-strike', 'pass', 'play-creature-from-discard',
  'tap-hazard-card-for-limit', 'pay-hazard-limit-to-untap-card', 'discard-card-for-hazard-limit',
] as const;

/** Assumptions every hazard evaluation rests on. */
const ASSUMPTIONS: readonly string[] = [
  'attacks are assumed free of card-specific combat effects: the creature\'s printed strikes, '
  + 'prowess and body are modelled, its text is not — except detainment (CoE §3.II), which is '
  + 'predicted with the engine\'s own rule and so taps rather than wounds and offers no kill MP',
  'two boards can turn a predicted detainment attack back into a normal one and are not visible '
  + 'from this seat — a defender converting detainment attacks (Alatar wh-1) and a company\'s '
  + 'keyed-attacks-normal constraint (as-110) — so such an attack is under-valued, never over-',
  'the defender is assumed to answer each strike with its best available parrier and to spend no '
  + 'cards from hand — every strike event, dodge or cancel they hold makes the bundle worth less '
  + 'than this says',
  'a tap-to-cancel-a-strike ability on a character in the company (Fatty Bolger tw-495) IS '
  + 'modelled: the defence is assumed to spend the tap whenever facing the strike would cost it '
  + 'more, cancelling forfeits the attack\'s kill MP, and a spent canceller protects nobody for '
  + 'the rest of the bundle — what is not modelled is the defence assigning a protected character '
  + 'deliberately to bait a cheap cancel',
  'the defender is assumed to tap to fight every strike, which is the common choice but not the '
  + 'only one: a character who stays untapped at -3 prowess denies this bundle the tap it counts',
  'the bundle is priced against the company as it stands now; a hazard the opponent answers by '
  + 'cancelling the attack outright is not modelled',
  'on-guard placement is priced as the option it is — the card returns to hand unless revealed — '
  + 'discounted for the company never arriving, and not as a decision about the site it guards',
];

/**
 * The combat we are the *attacker* in, if this is one.
 *
 * Recognised by the company under attack not being ours: the defender's own
 * module gates on the opposite test, so the two windows cannot both be claimed.
 */
function attackingCombat(view: PlayerView): CombatState | null {
  const combat = view.combat;
  if (!combat) return null;
  if (view.self.companies.some(company => company.id === combat.companyId)) return null;
  return view.opponent.companies.some(company => company.id === combat.companyId) ? combat : null;
}

/** Whether the acting player is the hazard player in a live play-hazards step. */
function inHazardWindow(view: PlayerView): boolean {
  if (view.phaseState.phase !== Phase.MovementHazard) return false;
  const state = view.phaseState as unknown as { step?: string };
  return state.step === 'play-hazards';
}

/** The company whose movement/hazard phase is being resolved, from the hazard seat. */
function activeCompany(view: PlayerView): OpponentCompanyView | null {
  const state = view.phaseState as unknown as { activeCompanyIndex?: number };
  const index = state.activeCompanyIndex ?? 0;
  return view.opponent.companies[index] ?? view.opponent.companies[0] ?? null;
}

/**
 * Names of creature-sourced attacks already resolved this M/H sub-phase, the
 * same public history `deriveFacedRaces` (`reducer-utils.ts`) reads on the
 * engine side — public because both seats need to know which creatures key
 * off it (Wolf-riders td-86's `followsAttackRaces`).
 */
function hazardsEncounteredThisSubPhase(view: PlayerView): readonly string[] {
  return (view.phaseState as unknown as { hazardsEncountered?: readonly string[] }).hazardsEncountered ?? [];
}

/**
 * The creature card behind a `play-hazard`, or null when it is not a creature.
 *
 * `detainment` is not a field on the card — it falls out of the rule in §3.II
 * from the creature's keying, its race and who is defending, so it is predicted
 * per target company by `services/detainment` and passed in. It changes two
 * things here: the attack taps instead of wounding (the sequence enumeration's
 * business), and the kill marshalling points it puts on offer are zero (§3.II.3)
 * — a detainment creature is the one attack that cannot pay the defender for
 * beating it.
 */
function creatureProfile(
  cardPool: Readonly<Record<string, CardDefinition>>,
  definitionId: string,
  detainment: boolean,
): {
    profile: Omit<AttackProfile, 'killTsd' | 'killLabel'>;
    killMp: number;
    detainment: boolean;
    name: string;
    race?: string;
    selfFacedRaceBoost: ReturnType<typeof selfFacedRaceBoostOf>;
  } | null {
  const def = cardPool[definitionId] as unknown as {
    cardType?: string;
    name?: string;
    strikes?: number;
    prowess?: number;
    body?: number | null;
    killMarshallingPoints?: number;
    race?: string;
  } | undefined;
  if (!def || def.cardType !== 'hazard-creature') return null;
  return {
    name: def.name ?? definitionId,
    killMp: detainment ? 0 : def.killMarshallingPoints ?? 0,
    detainment,
    race: def.race,
    selfFacedRaceBoost: selfFacedRaceBoostOf(cardPool[definitionId]),
    profile: {
      strikeProwess: def.prowess ?? 0,
      strikes: def.strikes ?? 1,
      creatureBody: def.body ?? null,
      detainment,
      bodyCheckModifier: 0,
      name: def.name ?? definitionId,
      race: def.race,
      attackerChooses: attackerChoosesDefenders(cardPool[definitionId]),
    },
  };
}

/** How a defeated attack is described, which detainment changes (§3.II.3). */
function killLabelFor(name: string, killMp: number, detainment: boolean): string {
  return detainment
    ? `${name} beaten — a detainment attack, so no kill MP to the defender`
    : `${name} beaten — ${killMp} kill MP to the defender`;
}

/** Every creature in hand the engine is currently offering against a company. */

function candidatesFor(
  context: ModuleContext,
  company: OpponentCompanyView,
  killTsdOf: (killMp: number) => number,
  boost?: AttackBoost,
): Candidate[] {
  const { view, cardPool } = context;
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  for (const action of context.legalActions) {
    if (action.type !== 'play-hazard') continue;
    const play = action as unknown as {
      cardInstanceId: string; targetCompanyId: string; keyedBy?: CreatureKeyingMatch; altEventMode?: string;
    };
    if (play.targetCompanyId !== (company.id as string)) continue;
    // A dual-mode creature played as its event (Mouth of Sauron tw-65 as a
    // short-event) makes no attack, so it is no candidate for an attack plan.
    if (play.altEventMode !== undefined) continue;
    if (seen.has(play.cardInstanceId)) continue;
    const card = view.self.hand.find(c => (c.instanceId as string) === play.cardInstanceId);
    if (!card) continue;
    // The keying the engine offered this play under decides the §3.II.2 branch,
    // so it is read off the action rather than off the card: a creature keyed to
    // a Ruins & Lairs *and* to a Dark-hold is only detainment when the play used
    // the Dark-hold. One candidate is built per card, so a card offered under
    // several keyings is predicted from the first the engine listed — the
    // variants score alike either way, and which one is played is settled by the
    // tie-break rather than here.
    const detainment = attackIsDetainment(
      view, cardPool, company, card.definitionId as string, play.keyedBy,
    );
    const creature = creatureProfile(cardPool, card.definitionId as string, detainment);
    if (!creature) continue;
    seen.add(play.cardInstanceId);
    const added = boostFor(boost, cardPool, card.definitionId as string);
    candidates.push({
      instanceId: play.cardInstanceId,
      name: creature.name,
      killMp: creature.killMp,
      race: creature.race,
      selfFacedRaceBoost: creature.selfFacedRaceBoost,
      profile: {
        ...creature.profile,
        strikeProwess: creature.profile.strikeProwess + added.prowess,
        strikes: creature.profile.strikes + added.strikes,
        killTsd: killTsdOf(creature.killMp),
        killLabel: killLabelFor(creature.name, creature.killMp, creature.detainment),
      },
    });
  }
  return candidates;
}

/** Everything the module needs to price any action at this decision. */
interface Plan {
  readonly company: OpponentCompanyView;
  readonly roster: readonly StrikeTarget[];
  readonly search: BundleSearch;
  readonly detail: readonly Rationale[];
}

/**
 * Build the plan: roster, denial context, ranked bundles.
 *
 * Every attack is resolved with the modifiers the hazard events **already in
 * play** declare, because those are the numbers the engine will use. `boost`
 * replaces that with the counterfactual arm — the board as it would be if one
 * more card were played — so an event that makes the other hazards better is
 * priced by the difference between the two.
 */
function planFor(
  context: ModuleContext,
  company: OpponentCompanyView,
  boost?: AttackBoost | null,
  /**
   * Slots already spoken for beyond what the phase state records — one, when the
   * caller is pricing the *play* of a support event, because playing it spends a
   * slot of the same hazard limit the attacks behind it need (the engine counts
   * every hazard played against a company, events included).
   */
  reserved = 0,
  /**
   * Price these attacks alone instead of the hand's bundles, one slot each:
   * attacks that happen outside the hazard limit — a creature brought back from
   * the discard pile (In Great Wrath, dm-66), a site's automatic-attacks
   * duplicated (Tidings of Bold Spies).
   */
  only?: (killTsdOf: (killMp: number) => number) => readonly Candidate[],
): Plan {
  const { view, cardPool, standing, tunables } = context;
  const beliefs = computeBeliefs(view, cardPool);
  const exposure = computeExposure(view, cardPool);
  const denial = denialContext(view, company, beliefs, standing, tunables);
  const roster = rosterOf(company, view.opponent.characters, cardPool);
  const price = denialPricer(cardPool, standing, tunables, denial);

  // Kill MP goes to the *defender*, so it is a loss to us — which is why the
  // sign is flipped here and nowhere else. `standing` reports it as zero when
  // their kill source is already capped, in which case a creature they can beat
  // costs nothing but the card.
  const killTsdOf = (killMp: number): number =>
    (killMp > 0 ? standing.tsdAfter({}, { kill: killMp }) - standing.tsd : 0);

  const candidates = only
    ? only(killTsdOf)
    : candidatesFor(
      context, company, killTsdOf, boost ?? boostInPlay(context.view, context.cardPool) ?? undefined,
    );
  const limit = exposure.hazardLimit(company.id);
  const played = (view.phaseState as unknown as { hazardsPlayedThisCompany?: number })
    .hazardsPlayedThisCompany ?? 0;
  const slots = only ? candidates.length : Math.max(0, (limit ?? 0) - played - reserved);
  const initialFacedRaces = facedRacesFromHistory(hazardsEncounteredThisSubPhase(view), cardPool);
  const search = planBundles(candidates, roster, cardPool, price, standing, tunables, slots, initialFacedRaces);

  const detail: Rationale[] = [
    leaf('company', company.characters.length, {
      note: `${denial.untapped} untapped of ${company.characters.length}`,
    }),
    leaf('hazard limit', slots, {
      note: limit === null ? 'no limit published outside movement' : `${limit} at reveal, ${played} spent`,
    }),
    leaf('resource plays they are believed to hold', denial.believedPlays, {
      note: `${(beliefs.confidence * 100).toFixed(0)}% confidence, ${beliefs.observed} cards seen`,
    }),
    leaf('worth denying one resource play', denial.fullPlay, {
      unit: 'tsd',
      tunable: 'deniedPlayMp',
      note: denial.tapUtilisation >= 1
        ? 'every tap denies one — they hold a play for every character standing'
        : `only the last ${denial.believedPlays.toFixed(1)} taps deny one — they hold fewer `
          + `plays than the ${denial.untapped} characters standing`,
    }),
    leaf('bundles considered', search.bundles.length, {
      tunable: 'hazardBeamWidth',
      note: search.truncated ? 'beam truncated — the space was not searched exhaustively' : 'exhaustive',
    }),
  ];
  return { company, roster, search, detail };
}

/**
 * The plan for a company, built once per position rather than per candidate.
 *
 * The beam search does not depend on which card the caller is asking about —
 * `bestBundleStartingWith` reads the answer out of it — so planning inside
 * every `evaluate` meant one beam search per candidate for an identical result.
 * Keyed on the view, so the next decision replans; see `core/memo`.
 */
const buildPlan = memoizeOnFirst(
  (_view: PlayerView, context: ModuleContext, company: OpponentCompanyView): Plan =>
    planFor(context, company),
);

/** Turn a scored bundle into an evaluation of the action that opens it. */
function evaluateBundle(
  action: GameAction,
  plan: Plan,
  bundle: Bundle,
  context: ModuleContext,
  discount: number,
  headline: string,
  forgoneTsd = 0,
): Evaluation {
  const { standing } = context;
  const scaled = discount === 1
    ? bundle.outcomes
    : bundle.outcomes.map(o => ({ ...o, dtsd: o.dtsd * discount }));
  // A deterministic cost shifts every outcome equally, which is what keeps σ
  // — and so the risk posture's grip on the action — intact.
  const outcomes = forgoneTsd === 0
    ? scaled
    : scaled.map(o => ({ ...o, dtsd: o.dtsd - forgoneTsd }));
  const plannedWith = bundle.cards.slice(1);

  const detail: Rationale[] = [...plan.detail];
  detail.push(leaf('this card', bundle.cards[0].name, {
    note: `${bundle.cards[0].profile.strikes} strike(s) at prowess ${bundle.cards[0].profile.strikeProwess}`
      + (bundle.cards[0].profile.detainment
        ? ', a detainment attack — it taps rather than wounds, and no kill MP if beaten'
        : `, ${bundle.cards[0].killMp} kill MP if beaten`),
  }));
  if (plannedWith.length > 0) {
    detail.push(leaf('planned to follow with', plannedWith.map(c => c.name).join(', '), {
      note: 'scored as one sequence against a company that degrades between attacks',
    }));
  } else {
    detail.push(leaf('planned to follow with', 'nothing', {
      note: 'this card alone is the best use of the remaining hazard limit',
    }));
  }
  if (discount !== 1) {
    detail.push(leaf('on-guard discount', discount, {
      tunable: 'onGuardDiscount',
      note: 'costs no hazard limit, but may never fire',
    }));
  }
  if (forgoneTsd !== 0) {
    detail.push(leaf('the hazard it is not', forgoneTsd, {
      unit: 'tsd',
      note: 'what this card would have denied played against a company still to move',
    }));
  }

  return scoredEvaluation({
    action,
    module: 'hazards',
    outcomes,
    standing,
    headline,
    detail: [node('bundle', bundle.cards.map(c => c.name).join(' + '), detail)],
    assumptions: bundle.merged
      ? [...ASSUMPTIONS, 'the strike enumeration merged states to stay inside its cap, so the '
        + 'outcome list is a summary of the distribution rather than the whole of it']
      : ASSUMPTIONS,
  });
}

/**
 * The hazards module.
 *
 * It claims the play-hazards window and nothing else. Outside it, `pass` and
 * `play-hazard` mean different things and belong to other owners — which is
 * why the gate is on the phase step rather than on the action type.
 */
export const hazardsModule: H2Module = {
  name: 'hazards',
  ownedActionTypes: OWNED_ACTION_TYPES,

  claims(context: ModuleContext): boolean {
    if (attackingCombat(context.view) !== null) return true;
    if (!inHazardWindow(context.view)) return false;
    return activeCompany(context.view) !== null;
  },

  evaluate(action: GameAction, context: ModuleContext): Evaluation | null {
    const attacking = attackingCombat(context.view);
    if (attacking !== null) {
      return action.type === 'assign-strike'
        ? evaluateAssignStrike(action, context, attacking)
        : action.type === 'pass'
          ? passEvaluation(action, context)
          : null;
    }
    if (!inHazardWindow(context.view)) return null;

    if (action.type === 'pass') return passEvaluation(action, context);

    if (action.type === 'play-hazard') {
      const play = action as unknown as { cardInstanceId: string; targetCompanyId: string; altEventMode?: string };
      const company = context.view.opponent.companies.find(c => (c.id as string) === play.targetCompanyId);
      if (!company) return null;
      // The bundle is looked up by card, and a dual-mode creature is the same
      // card in both modes — so its event mode was priced as the 13-prowess
      // attack it is not making. Off a dark region the event is Mouth of
      // Sauron's only viable play, and the agent valued fetching one hazard
      // back from the discard at +15% win probability, every hazard window,
      // where the human who held it passed (game mvkp0egj-gbczgp).
      if (play.altEventMode !== undefined) return evaluateHazardEvent(action, context, company);
      const plan = buildPlan(context.view, context, company);
      const bundle = bestBundleStartingWith(plan.search, play.cardInstanceId);
      // Not a creature: it may still be an event this module can price, and if
      // it is not, saying nothing is what leaves the decision honestly
      // uncovered.
      if (!bundle) return evaluateHazardEvent(action, context, company);
      return evaluateBundle(action, plan, bundle, context, 1, `play ${bundle.cards[0].name}`);
    }

    if (action.type === 'place-on-guard') return evaluateOnGuard(action, context);

    if (action.type === 'play-creature-from-discard') return evaluateCreatureFromDiscard(action, context);

    if (action.type === 'tap-hazard-card-for-limit'
      || action.type === 'pay-hazard-limit-to-untap-card'
      || action.type === 'discard-card-for-hazard-limit') {
      return evaluateLimitCard(action, context);
    }

    return null;
  },
};

/**
 * Change the hazard limit against the moving company with a card in play —
 * tap Power Built by Waiting (as-34) for +1, spend two of the limit to untap
 * it, or discard a Dragon "At Home" card for +N.
 *
 * None of the three had an owner, so every hazard window that offered one fell
 * back whole: over the recent rated corpus strong players tapped Power Built by
 * Waiting 8 times and untapped it 5 where the agent passed. A slot of the limit
 * is worth exactly what the bundle search says it is, so the action is priced
 * as the best plan the changed limit allows, read off the same search that
 * prices the creatures re-run with the slots shifted. Against a `play-hazard`
 * opening the unchanged plan, it wins exactly when the slots it adds carry
 * more than the card held in reserve.
 *
 * The card's own state is the other side of the trade. An untapped Power Built
 * by Waiting is one future slot held in reserve, priced as a tap
 * (`tapTempoCost`): tapping spends it, untapping buys it back, so the agent
 * taps when the extra slot carries a creature worth more than that and pays to
 * untap when the two slots it gives up carry nothing. A discarded "At Home" is
 * a card spent (`provisionalCardPrice`).
 */
function evaluateLimitCard(action: GameAction, context: ModuleContext): Evaluation | null {
  const fields = action as unknown as { cardInstanceId?: string; targetCompanyId?: string };
  const { view, cardPool, tunables } = context;
  const company = view.opponent.companies.find(c => (c.id as string) === fields.targetCompanyId);
  const card = view.self.cardsInPlay.find(c => (c.instanceId as string) === fields.cardInstanceId);
  if (!company || !card) return null;
  const def = cardPool[card.definitionId] as unknown as {
    name?: string;
    effects?: readonly { type?: string; tapValue?: number; untapCost?: number; value?: number }[];
  } | undefined;
  const name = def?.name ?? (card.definitionId as string);
  const effect = def?.effects?.find(e => e.type === (action.type === 'discard-card-for-hazard-limit'
    ? 'discard-for-hazard-limit' : 'hazard-limit-swap'));
  if (!effect) return null;

  let slotChange: number;
  let cardTsd: number;
  let headline: string;
  let cardNote: string;
  if (action.type === 'tap-hazard-card-for-limit') {
    slotChange = effect.tapValue ?? 1;
    cardTsd = -tunables.tapTempoCost;
    headline = `tap ${name} for +${slotChange} hazard limit`;
    cardNote = 'the slot it held in reserve is spent — it stays tapped until paid for';
  } else if (action.type === 'pay-hazard-limit-to-untap-card') {
    slotChange = -(effect.untapCost ?? 2);
    cardTsd = tunables.tapTempoCost;
    headline = `spend ${-slotChange} hazard limit to untap ${name}`;
    cardNote = 'one slot held in reserve for a later company';
  } else {
    slotChange = effect.value ?? 0;
    cardTsd = -tunables.provisionalCardPrice;
    headline = `discard ${name} for +${slotChange} hazard limit`;
    cardNote = 'the card leaves play';
  }

  const base = buildPlan(view, context, company);
  // A raised limit opens plays the engine is refusing right now, and it lists
  // them — non-viable, for the limit alone. Without them the plan at an
  // exhausted limit had no creature to add and every tap priced at nothing,
  // where the human tapped and then played the Nazgûl the slot let in.
  const limitBlocked = slotChange > 0
    ? view.legalActions
      .filter(e => !e.viable && e.action.type === 'play-hazard' && e.reason?.startsWith('Hazard limit reached'))
      .map(e => e.action)
    : [];
  const changed = planFor(
    limitBlocked.length > 0 ? { ...context, legalActions: [...context.legalActions, ...limitBlocked] } : context,
    company, null, -slotChange,
  );
  const best = (search: BundleSearch): Bundle | null => search.bundles.reduce<Bundle | null>(
    (top, bundle) => (top === null || bundle.expectedTsd > top.expectedTsd ? bundle : top), null);
  const before = best(base.search);
  const after = best(changed.search);
  const beforeTsd = Math.max(0, before?.expectedTsd ?? 0);
  // Playing nothing is always open, so a plan is never worth less than zero.
  const afterOutcomes: readonly Outcome[] = after && after.expectedTsd > 0
    ? after.outcomes
    : [{ p: 1, label: 'play nothing further into this company', dtsd: 0 }];
  const outcomes = afterOutcomes.map(o => ({
    ...o,
    // Measured from here, like every candidate beside it: the plan that the
    // changed limit opens, which a `play-hazard` opening the unchanged plan is
    // then compared against — so the slot wins exactly when what it adds
    // beats what the card was holding in reserve.
    dtsd: netTsdDelta({ realized: o.dtsd, tempo: -cardTsd }, tunables),
  }));

  return scoredEvaluation({
    action,
    module: 'hazards',
    outcomes,
    standing: context.standing,
    headline,
    detail: [
      ...base.detail,
      leaf('hazard limit change', slotChange, { note: `${base.search.slots} slots → ${changed.search.slots}` }),
      leaf('best plan now', beforeTsd, {
        unit: 'tsd', note: before ? before.cards.map(c => c.name).join(' + ') : 'nothing to play',
      }),
      leaf('best plan after', Math.max(0, after?.expectedTsd ?? 0), {
        unit: 'tsd', note: after && after.expectedTsd > 0 ? after.cards.map(c => c.name).join(' + ') : 'nothing to play',
      }),
      leaf(name, cardTsd, { unit: 'tsd', tunable: action.type === 'discard-card-for-hazard-limit' ? 'provisionalCardPrice' : 'tapTempoCost', note: cardNote }),
    ],
    assumptions: [
      ...ASSUMPTIONS,
      'a slot is valued by the creatures it lets the plan add; hazard events a slot could carry are not counted',
    ],
  });
}

/**
 * Bring a creature back from the discard pile to attack at once — In Great
 * Wrath (dm-66): a Nazgûl in the discard attacks with +2 prowess and -1 body,
 * not counting against the hazard limit.
 *
 * It had no owner, so `pass` won on the baseline's zero and the AI never
 * replayed a Nazgûl this way, where the human in recorded game
 * mu3jpl3u-7aceoo did twice. Priced as that one attack against the target
 * company, with the same sequence model and card price as any creature from
 * hand; since it takes no slot, it is priced alone rather than as part of the
 * hand's bundle.
 */
function evaluateCreatureFromDiscard(action: GameAction, context: ModuleContext): Evaluation | null {
  const play = action as unknown as {
    cardInstanceId: string; creatureInstanceId: string; targetCompanyId: string; keyedBy?: CreatureKeyingMatch;
  };
  const { view, cardPool } = context;
  const company = view.opponent.companies.find(c => (c.id as string) === play.targetCompanyId);
  const creatureCard = view.self.discardPile.find(c => (c.instanceId as string) === play.creatureInstanceId);
  const driver = view.self.hand.find(c => (c.instanceId as string) === play.cardInstanceId);
  if (!company || !creatureCard || !driver) return null;
  const effect = ((cardPool[driver.definitionId] as unknown as {
    effects?: readonly { type?: string; prowessModifier?: number; bodyModifier?: number }[];
  } | undefined)?.effects ?? []).find(e => e.type === 'play-creature-from-discard');
  if (!effect) return null;
  const definitionId = creatureCard.definitionId as string;
  const detainment = attackIsDetainment(view, cardPool, company, definitionId, play.keyedBy);
  const creature = creatureProfile(cardPool, definitionId, detainment);
  if (!creature) return null;

  const plan = planFor(context, company, null, 0, killTsdOf => {
    const body = creature.profile.creatureBody;
    return [{
      instanceId: play.creatureInstanceId,
      name: creature.name,
      killMp: creature.killMp,
      race: creature.race,
      selfFacedRaceBoost: creature.selfFacedRaceBoost,
      profile: {
        ...creature.profile,
        strikeProwess: creature.profile.strikeProwess + (effect.prowessModifier ?? 0),
        creatureBody: body === null ? null : body + (effect.bodyModifier ?? 0),
        killTsd: killTsdOf(creature.killMp),
        killLabel: killLabelFor(creature.name, creature.killMp, creature.detainment),
      },
    }];
  });
  const bundle = bestBundleStartingWith(plan.search, play.creatureInstanceId);
  if (!bundle) return null;
  return evaluateBundle(action, plan, bundle, context, 1, `bring back ${creature.name} to attack`);
}

/** The do-nothing baseline, shared by both windows this module claims. */
function passEvaluation(action: GameAction, context: ModuleContext): Evaluation {
  return {
    action,
    module: 'hazards',
    outcomes: [{ p: 1, label: 'play nothing further into this company', dtsd: 0 }],
    expectedTsd: 0,
    sigmaTsd: 0,
    utility: 0,
    method: 'integrated',
    rationale: node('stop playing hazards', 0, [
      leaf('cards kept', context.view.self.hand.length, {
        note: 'the baseline — a hazard is only worth playing if it beats this',
      }),
    ], { unit: 'winprob' }),
    assumptions: ASSUMPTIONS,
  };
}

/**
 * Score giving one strike to one of *their* characters.
 *
 * The attacking player assigns excess strikes, so this is the hazard seat
 * choosing where the extra damage lands. It is the same denial question the
 * bundle planner answers, one strike at a time: the strike is going to happen,
 * and all that is being chosen is who faces it, so the whole evaluation is what
 * harming that particular character denies them.
 */
function evaluateAssignStrike(
  action: GameAction,
  context: ModuleContext,
  combat: CombatState,
): Evaluation | null {
  const { view, cardPool, standing, tunables } = context;
  const characterId = (action as unknown as { characterId?: string }).characterId;
  const company = view.opponent.companies.find(c => c.id === combat.companyId);
  if (!characterId || !company) return null;

  const roster = rosterOf(company, view.opponent.characters, cardPool);
  const target = roster.find(t => (t.instanceId as string) === characterId);
  if (!target) return null;

  const beliefs = computeBeliefs(view, cardPool);
  const denial = denialContext(view, company, beliefs, standing, tunables);
  const price = denialPricer(cardPool, standing, tunables, denial);
  const untappedBefore = roster.filter(
    t => !t.isAlly && t.status === CardStatus.Untapped,
  ).length;

  const excess = (action as unknown as { excess?: boolean }).excess === true;
  const need = needAgainst(target, cardPool, effectiveStrikeProwess(combat), {
    excessStrikes: excess ? 1 : 0,
  });
  const outcomes: Outcome[] = strikeOutcomes(
    { need, tapMode: 'always', bestOfTwo: false, bodyPenalty: 0 },
    {
      creatureBody: combat.creatureBody,
      detainment: combat.detainment,
      characterBody: bodyOf(target, cardPool),
      alreadyWounded: target.status === CardStatus.Inverted,
      bodyCheckModifier: combat.bodyCheckModifier ?? 0,
    },
  ).map(outcome => ({
    p: outcome.p,
    label: `${target.name}: ${outcome.strike} / ${outcome.character}`,
    dtsd: price(outcome, target, { untappedBefore }),
  }));
  const scored = standing.score(outcomes);

  return {
    action,
    module: 'hazards',
    outcomes,
    expectedTsd: scored.expectedTsd,
    sigmaTsd: scored.sigmaTsd,
    utility: scored.utility,
    method: scored.method,
    rationale: node(`strike ${target.name}`, scored.utility, [
      node('what harming him denies', scored.expectedTsd, [
        leaf('facing', target.name, { note: excess ? 'an excess strike, at -1 prowess' : 'an assigned strike' }),
        leaf('their roll needs', need, { unit: 'p', note: 'predicted, not published — the strike is not reached yet' }),
        leaf('characters still standing', untappedBefore, {
          note: `they hold about ${denial.believedPlays.toFixed(1)} resource play(s)`,
        }),
      ], { unit: 'tsd' }),
      scored.rationale,
    ], { unit: 'winprob' }),
    assumptions: [
      'the strike is going to happen; only who faces it is being chosen, so nothing here prices '
      + 'the attack as a whole',
      'the defender is assumed to tap to fight and to spend no cards answering it',
      ...ASSUMPTIONS,
    ],
  };
}


/**
 * What an event is worth for the numbers it changes, or null when it changes none.
 *
 * One counterfactual answers both halves of this. The baseline is the plan as
 * the board stands, with the modifiers the hazard events already in play
 * declare; the other arm is the plan as it would be **if this card were in
 * play** — which picks up its own modifiers *and* every condition on the board
 * that names it.
 *
 * That second half is the whole of Doors of Night. It does nothing to an attack
 * itself; what it does is satisfy `inPlay: "Doors of Night"` on the Minions Stir
 * already out, turning +1 prowess and +1 strike into +2 of each. Pricing it by
 * its own declared effects finds nothing and declines; pricing the board with
 * and without it finds the upgrade.
 *
 * The counterfactual arm is not memoised: it is one extra beam search, run for
 * the one candidate that asks, where the baseline is shared by every candidate
 * on the decision.
 */
function boostGain(
  def: CardDefinition | undefined,
  definitionId: string,
  context: ModuleContext,
  company: OpponentCompanyView,
): { tsd: number; reason: string } | null {
  const name = nameOfDefinition(def, definitionId);
  const current = boostInPlay(context.view, context.cardPool);
  const hypothetical = mergeBoosts(
    boostInPlay(context.view, context.cardPool, { hypothetical: name }),
    attackBoostOf(def, context.view, context.cardPool, name),
  );
  // Creatures in hand that only become playable here with this card out —
  // Sand-drake keyed to Ithilien once Doors of Night is in play.
  const unlocked = unlockedPlays(name, context, company);
  // Nothing about the attacks changes, so this is not the family. Saying so
  // lets the removal and recovery families have their turn.
  if (sameBoost(current, hypothetical) && unlocked.length === 0) return null;

  const before = buildPlan(context.view, context, company).search.bundles[0]?.expectedTsd ?? 0;
  // The counterfactual arm reserves the slot this card would spend. Without
  // that it priced the boosted bundle as if the event were free, which is worst
  // exactly where it matters most: with one slot left, "play the boost" was
  // credited with the attack the boost would have had no room for.
  const withUnlocked = unlocked.length === 0
    ? context
    : { ...context, legalActions: [...context.legalActions, ...unlocked.map(u => u.action)] };
  const after = planFor(withUnlocked, company, hypothetical, 1).search.bundles[0]?.expectedTsd ?? 0;
  const describe = (boost: AttackBoost | null): string => [...(boost?.entries() ?? [])]
    .map(([race, added]) => `${race === ALL_RACES ? 'every' : race} attack `
      + `${added.prowess >= 0 ? '+' : ''}${added.prowess} prowess, `
      + `${added.strikes >= 0 ? '+' : ''}${added.strikes} strike(s)`)
    .join('; ') || 'no modifier at all';
  const shift = [
    ...(sameBoost(current, hypothetical) ? [] : [current === null
      ? describe(hypothetical)
      : `${describe(current)} becomes ${describe(hypothetical)}`]),
    ...unlocked.map(u => `${u.name} may be keyed to ${u.keyedTo}`),
  ].join('; ');
  const future = futureBoostGain(def, hypothetical, context, company);
  const now = after - before > 0 ? after : 0;
  if (future) {
    return {
      tsd: now + future.tsd,
      reason: (now > 0
        ? `${shift} — the best bundle against this company goes from ${before.toFixed(1)} to ${after.toFixed(1)}`
        : `${shift} — nothing in hand it improves now`) + `; ${future.reason}`,
    };
  }
  return {
    // The value of playing this now is the *whole* boosted plan it unlocks —
    // the same total a bundle starting with the creature it boosts would
    // report, not the marginal sliver left after subtracting that plan's
    // unboosted value. Comparing the sliver against a creature's full bundle
    // total is why the event always lost that comparison and got played
    // second, after the attack it was supposed to improve had already
    // resolved.
    //
    // But only when the boosted arm actually beats the baseline. `after` is
    // built with this card's own slot reserved, so `after <= before` is the
    // real "no room / nothing left to improve" case — flooring it at
    // `before` (as an earlier beam-noise guard did) credited the event with
    // the whole existing plan it takes no part in, while the reason below
    // simultaneously reported that nothing would improve. The honest value
    // of that play is zero, exactly what the empty-hand case reports.
    tsd: after - before > 0 ? after : 0,
    reason: after - before > 0
      ? `${shift} — the best bundle against this company goes from ${before.toFixed(1)} to `
        + `${after.toFixed(1)}`
      : `${shift} — but the plan has no attack left it would improve`,
  };
}

/**
 * The creature plays in hand that this card's coming into play would unlock
 * against this company.
 *
 * Many creatures print a second keying for when Doors of Night is out —
 * Sand-drake "may also be played keyed to Ithilien, Nurn, and Horse Plains",
 * the Dragons to the sites of their lair regions. The engine offers a play
 * only under the keying that holds now, so with Doors of Night still in hand
 * those plays are simply absent from the legal actions, and the plan priced
 * the enabler as if they did not exist. This reads the gated alternatives
 * (`when: { inPlay: <this card> }`) against the company's resolved path the
 * way the engine's offer does — region names, region types with their counts,
 * and the destination site's region — and returns a play for each creature it
 * newly keys, as the engine would list it once the card is out.
 *
 * Read from the printed path: a path rewritten by environments (Choking
 * Shadows, Fell Winter) and the site-keyword alternatives are not followed, so
 * an unlock depending on those is missed rather than invented.
 */
function unlockedPlays(
  name: string,
  context: ModuleContext,
  company: OpponentCompanyView,
): { action: GameAction; name: string; keyedTo: string }[] {
  const { view, cardPool } = context;
  if (inPlayNamed(view, cardPool, name)) return [];
  const mh = view.phaseState as unknown as {
    phase?: string; resolvedSitePath?: readonly string[]; resolvedSitePathNames?: readonly string[];
    destinationSiteName?: string | null;
  };
  if (mh.phase !== Phase.MovementHazard || !mh.resolvedSitePath || !mh.resolvedSitePathNames) return [];
  const pathCounts = new Map<string, number>();
  for (const type of mh.resolvedSitePath) pathCounts.set(type, (pathCounts.get(type) ?? 0) + 1);
  const destinationRegion = mh.destinationSiteName
    ? (Object.values(cardPool).find(def => (def as unknown as { name?: string; region?: string }).name
      === mh.destinationSiteName && (def as unknown as { region?: string }).region !== undefined) as unknown as
      { region?: string } | undefined)?.region
    : undefined;
  const offered = new Set(context.legalActions
    .filter(a => a.type === 'play-hazard'
      && (a as unknown as { targetCompanyId?: string }).targetCompanyId === (company.id as string))
    .map(a => (a as unknown as { cardInstanceId: string }).cardInstanceId));
  const unlocked: { action: GameAction; name: string; keyedTo: string }[] = [];
  for (const card of view.self.hand) {
    if (offered.has(card.instanceId as string)) continue;
    const def = cardPool[card.definitionId] as unknown as {
      cardType?: string; name?: string;
      keyedTo?: readonly {
        regionTypes?: readonly string[]; regionNames?: readonly string[]; siteInRegionNames?: readonly string[];
        when?: Readonly<Record<string, unknown>>;
      }[];
    } | undefined;
    if (def?.cardType !== 'hazard-creature') continue;
    let keyedBy: CreatureKeyingMatch | null = null;
    for (const key of def.keyedTo ?? []) {
      if (keyedBy) break;
      const when = key.when;
      if (!when || Object.keys(when).length !== 1 || when.inPlay !== name) continue;
      const region = key.regionNames?.find(n => mh.resolvedSitePathNames!.includes(n));
      if (region) { keyedBy = { method: 'region-name', value: region }; break; }
      if (key.regionTypes && key.regionTypes.length > 0) {
        const needed = new Map<string, number>();
        for (const type of key.regionTypes) needed.set(type, (needed.get(type) ?? 0) + 1);
        const met = [...needed].find(([type, count]) => (pathCounts.get(type) ?? 0) >= count);
        if (met) { keyedBy = { method: 'region-type', value: met[0] }; break; }
      }
      if (destinationRegion && key.siteInRegionNames?.includes(destinationRegion)) {
        keyedBy = { method: 'site-in-region', value: destinationRegion };
      }
    }
    if (!keyedBy) continue;
    unlocked.push({
      action: {
        type: 'play-hazard',
        player: view.self.id,
        cardInstanceId: card.instanceId,
        targetCompanyId: company.id,
        keyedBy,
      } as unknown as GameAction,
      name: def.name ?? (card.definitionId as string),
      keyedTo: keyedBy.value,
    });
  }
  return unlocked;
}

/**
 * What a boost is worth to the creatures still in our own deck.
 *
 * A boost outlasts the attack in hand: a long event runs to the end of the
 * opponent's turn, a permanent one until it is discarded, and the hand is
 * refilled after every company. Strong players play one ahead of the creatures
 * it serves — Full of Froth and Rage with no Spider in hand — because they know
 * their deck is built around those creatures. The owner knows exactly what is
 * left to draw (`ownDeck`), so the same bet can be priced:
 *
 * - **Per attack**: the most common affected creature still in the deck,
 *   attacking this company with the boost and without, through the same
 *   sequence model as a creature in hand.
 * - **How often**: the share of affected creatures in the unseen deck times the
 *   draws over the boost's life — one refill per company still to move this
 *   turn for a long event, two a turn over `planHorizonTurns` for a permanent
 *   one — capped by the windows it lasts.
 * - Discounted as potential: none of it is on the table yet.
 *
 * Null without a deck list, or when nothing left in the deck is affected.
 */
function futureBoostGain(
  def: CardDefinition | undefined,
  boost: AttackBoost | null,
  context: ModuleContext,
  company: OpponentCompanyView,
): { tsd: number; reason: string } | null {
  const { view, cardPool, standing, tunables, ownDeck } = context;
  if (!ownDeck || !boost) return null;
  const unseen = unseenDeckCards(view, ownDeck);
  if (unseen.length === 0) return null;
  const affected = unseen.filter(id => {
    const card = cardPool[id] as unknown as { cardType?: string; race?: string } | undefined;
    if (card?.cardType !== 'hazard-creature') return false;
    const added = boostForRace(boost, card.race);
    return added.prowess !== 0 || added.strikes !== 0;
  });
  if (affected.length === 0) return null;
  const counts = new Map<string, number>();
  for (const id of affected) counts.set(id, (counts.get(id) ?? 0) + 1);
  const typical = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const creature = creatureProfile(cardPool, typical, false);
  if (!creature) return null;

  const eventType = (def as unknown as { eventType?: string } | undefined)?.eventType;
  const handled = new Set(((view.phaseState as unknown as { handledCompanyIds?: readonly string[] })
    .handledCompanyIds ?? []));
  const companiesLeft = view.opponent.companies
    .filter(c => c.id !== company.id && !handled.has(c.id as string)).length;
  const windows = eventType === 'permanent' ? tunables.planHorizonTurns : companiesLeft;
  const draws = eventType === 'permanent' ? 2 * tunables.planHorizonTurns : companiesLeft;
  const share = affected.length / unseen.length;
  const uses = Math.min(windows, draws * share);
  if (uses <= 0) return null;

  const attackOf = (boosted: boolean) => {
    const added = boosted ? boostForRace(boost, creature.race) : { prowess: 0, strikes: 0 };
    const killTsd = creature.killMp > 0 ? standing.tsdAfter({}, { kill: creature.killMp }) - standing.tsd : 0;
    const plan = planFor(context, company, null, 0, () => [{
      instanceId: 'future',
      name: creature.name,
      killMp: creature.killMp,
      race: creature.race,
      selfFacedRaceBoost: creature.selfFacedRaceBoost,
      profile: {
        ...creature.profile,
        strikeProwess: creature.profile.strikeProwess + added.prowess,
        strikes: creature.profile.strikes + added.strikes,
        killTsd,
        killLabel: killLabelFor(creature.name, creature.killMp, false),
      },
    }]);
    return plan.search.bundles[0]?.expectedTsd ?? 0;
  };
  const perAttack = Math.max(0, attackOf(true) - attackOf(false));
  if (perAttack <= 0) return null;
  const tsd = uses * perAttack * tunables.potentialDiscount;
  return {
    tsd,
    reason: `${affected.length} of the ${unseen.length} cards left in the deck are creatures it boosts `
      + `(mostly ${creature.name}); about ${uses.toFixed(1)} of them met while it lasts, `
      + `${perAttack.toFixed(1)} each — discounted as potential`,
  };
}

/**
 * What playing a hazard event here takes from the hazard plan: the marginal
 * the plan credits the card with against *another* company that has still to
 * move this phase.
 *
 * Without it an event that does nothing to this company was scored at the
 * card rotation alone (a small positive), so the AI spent the plan's best
 * card on a company sitting in a haven — Chill Them with Fear, worth 11 TSD
 * against their three-character company, thrown at a lone character who was
 * not moving (mwk7rt81-7bhvnu seq 351). Humans passed in 258 of the 1278
 * recorded windows where the AI would have played; the AI played in 240 of
 * those 258. On-guard placement already charges this cost the same way.
 */
function forgonePlanUse(
  instanceId: CardInstanceId,
  company: OpponentCompanyView,
  context: ModuleContext,
): { tsd: number; label: string } | null {
  const { view, cardPool, standing, tunables } = context;
  if (tunables.forgonePlanWeight <= 0) return null;
  const use = computeHazardPlan(view, cardPool, standing, tunables).worth(instanceId);
  if (!use || use.targetCompanyId === null || use.marginal <= 0) return null;
  if (use.targetCompanyId === (company.id as string)) return null;
  const handled = new Set((view.phaseState as unknown as { handledCompanyIds?: readonly string[] })
    .handledCompanyIds ?? []);
  if (handled.has(use.targetCompanyId)) return null;
  return { tsd: use.marginal * tunables.forgonePlanWeight, label: use.targetLabel };
}

/**
 * Score a hazard *event* — the half of hazard play that is not an attack.
 *
 * Two families can be priced, and they come from different places.
 *
 * **What the action targets.** Muster Disperses declares nothing but
 * `play-target: faction`; the dispersal is the card's own semantics, so there
 * is no effect to read. But the *action* names the faction, and a faction in
 * play has printed marshalling points — so what the play is worth is exactly
 * what those points are worth to the opponent, through `standing`, which
 * correctly says zero when their faction source is already capped.
 *
 * **What the effects declare.** An Unexpected Outpost moves cards from the
 * sideboard or discard back into the deck, which is the recovery family
 * `events` and `grants` both price, discounted again because a card put back in
 * the deck is further away than one put in hand.
 *
 * **What the effects do to the other hazards.** Minions Stir gives every Orc
 * attack +1 strike and +1 prowess, +2 of each while Doors of Night is in play.
 * Its whole value is "it makes my other hazards better", and that is not a
 * guess: the modifier is declared against the same two numbers the strike
 * enumeration runs on, so the plan is re-run with it applied and the difference
 * taken. It was the most-declined hazard event in the game — 59 candidates in
 * three self-play games, against Doors of Night's 46 — and a hazard side that
 * cannot value its own support events cannot build the Orc engine the deck is
 * for.
 *
 * Everything else is declined.
 */
function evaluateHazardEvent(
  action: GameAction,
  context: ModuleContext,
  company: OpponentCompanyView,
): Evaluation | null {
  const record = action as unknown as {
    cardInstanceId: string;
    targetFactionInstanceId?: string;
    targetStoredItemInstanceId?: string;
    targetCharacterId?: string;
    targetSiteDefinitionId?: string;
  };
  const { view, cardPool, standing, tunables } = context;
  const card = view.self.hand.find(c => (c.instanceId as string) === record.cardInstanceId);
  if (!card) return null;
  const def = cardPool[card.definitionId] as unknown as {
    name?: string; effects?: readonly { type?: string; to?: string; count?: number }[];
  } | undefined;
  const name = def?.name ?? (card.definitionId as string);

  const tidings = duplicatedAutoAttacks(action, context, company, cardPool[card.definitionId]);
  if (tidings) return tidings;

  let gain: { tsd: number; reason: string; wasted?: boolean } = boostGain(cardPool[card.definitionId], card.definitionId as string, context, company)
    ?? factionAttackGain(cardPool[card.definitionId], record.targetFactionInstanceId, context)
    ?? removalGain(cardPool[card.definitionId], record, context)
    ?? corruptionHazardGain(cardPool[card.definitionId], record.targetCharacterId as never, company, context)
    ?? siteDenialGain(cardPool[card.definitionId], record.targetSiteDefinitionId, company, context)
    ?? callOfHomeGain(cardPool[card.definitionId], record.targetCharacterId as never, context)
    ?? influencePenaltyGain(cardPool[card.definitionId], record.targetCharacterId as never, company, context)
    ?? directInfluencePenaltyGain(cardPool[card.definitionId], record.targetCharacterId as never, company, context)
    ?? recoveryGain(def?.effects ?? [], context)
    // No family prices it. What is left is the play itself — a card traded for
    // the next one off the deck at the hand reset — so it is scored at that,
    // not declined: "if in doubt, play it" (see `hazardCardPrice`).
    ?? { tsd: 0, reason: 'no effect this module prices — played for the card rotation' };

  const upgrade = handUpgradeGain(name, record.cardInstanceId, context);
  if (upgrade) gain = { tsd: gain.tsd + upgrade.tsd, reason: `${gain.reason}; ${upgrade.reason}` };
  const sweep = environmentSweepGain(cardPool[card.definitionId], context);
  if (sweep) gain = { tsd: gain.tsd + sweep.tsd, reason: `${gain.reason}; ${sweep.reason}` };
  const future = deckUpgradeGain(cardPool[card.definitionId], name, record.cardInstanceId, context, company);
  if (future) gain = { tsd: gain.tsd + future.tsd, reason: `${gain.reason}; ${future.reason}` };

  // A play that cannot do anything (a corruption hazard on a Ringwraith) buys
  // no rotation worth the card: kept, it waits for a target it can hurt.
  const wasted = 'wasted' in gain && gain.wasted === true;
  const cardPrice = wasted ? -tunables.hazardCardPrice : tunables.hazardCardPrice;
  const forgone = forgonePlanUse(card.instanceId, company, context);
  const dtsd = netTsdDelta({ realized: gain.tsd, tempo: cardPrice }, tunables) - (forgone?.tsd ?? 0);
  const outcomes: Outcome[] = [{ p: 1, label: `play ${name} — ${gain.reason}`, dtsd }];

  return scoredEvaluation({
    action,
    module: 'hazards',
    outcomes,
    standing,
    headline: `play ${name}`,
    detail: [
      node('the event', gain.tsd, [
        leaf('event', name),
        leaf('what it achieves', gain.tsd, { unit: 'tsd', note: gain.reason }),
        leaf('the card traded at the hand reset', cardPrice, {
          unit: 'tsd',
          tunable: 'hazardCardPrice',
          note: wasted
            ? 'thrown away on a target it cannot affect — kept, it waits for one it can'
            : 'drawn back before our turn — negative is the rotation it buys',
        }),
        ...(forgone
          ? [leaf('what the plan had it for', -forgone.tsd, {
            unit: 'tsd',
            tunable: 'forgonePlanWeight',
            note: `the hazard plan plays it against ${forgone.label}, still to move this turn`,
          })]
          : []),
      ], { unit: 'tsd' }),
    ],
    assumptions: [
      'a hazard event is priced by what the action targets or by the family its effects declare, '
      + 'never by its text: an event that also restricts or enables something is under-valued',
      'the hazard-limit slot it consumes is not charged — what else could have gone in that slot '
      + 'is the bundle planner\'s question, and it does not plan events',
      'an attack boost is priced against the hazards *in hand now*, and against this company only: '
      + 'a long event lasts the turn, so what it will be worth to cards not yet drawn and to '
      + 'companies not yet resolved is not counted',
      'a modifier whose condition this cannot read is dropped rather than assumed to hold, so an '
      + 'event gated on something unmodelled is under-valued rather than over-valued',
      ...ASSUMPTIONS,
    ],
  });
}

/**
 * Tidings of Bold Spies (le-143): the company faces its destination's
 * automatic-attacks again, "duplicated exactly", and none of them counts
 * against the hazard limit. Priced with the same sequence model as any
 * creature, one attack per automatic-attack; the bundle charges a card per
 * attack, so all but one of those card prices are handed back.
 */
function duplicatedAutoAttacks(
  action: GameAction,
  context: ModuleContext,
  company: OpponentCompanyView,
  def: CardDefinition | undefined,
): Evaluation | null {
  const effects = (def as unknown as { effects?: readonly { type?: string }[] } | undefined)?.effects ?? [];
  if (!effects.some(e => e.type === 'duplicate-site-auto-attacks')) return null;
  const destination = company.revealedDestinationSite?.definitionId as string | undefined;
  if (!destination) return null;
  const attacks = automaticAttacksOf(context.cardPool, destination);
  if (attacks.length === 0) return null;
  const ids = attacks.map((_, i) => `auto-attack-${i}`);
  const plan = planFor(context, company, null, 0, () => attacks.map((profile, i) => ({
    instanceId: ids[i],
    name: `${profile.name ?? 'automatic-attack'} (duplicated)`,
    killMp: 0,
    profile: { ...profile, killTsd: 0, killLabel: 'an automatic-attack beaten — no kill MP' },
  })));
  const bundle = bestBundleStartingWith(plan.search, ids[0]);
  if (!bundle) return null;
  const refund = context.tunables.hazardCardPrice * (bundle.cards.length - 1);
  return evaluateBundle(action, plan, bundle, context, 1, `duplicate the site's automatic-attacks`, -refund);
}

/** Whether an alignment is a minion one for detainment (Ringwraith or Balrog). */
function isMinionSide(alignment: Alignment | string | undefined): boolean {
  return alignment === Alignment.Ringwraith || alignment === Alignment.Balrog;
}

/**
 * Trouble on All Borders (as-40) and the like: a permanent event that sits on
 * a faction and gives the faction's attack to companies moving nearby. The
 * attack "is detainment if the company and faction are both minion or both
 * hero", so placed on a faction of the opponent's own side it only ever
 * detains them. Such a play is marked wasted — kept, the card waits for a
 * faction of the other side, whose attack is a real one (bug 66fd10f3ac59d274:
 * the AI played two on the opponent's minion factions while hero factions
 * were in play). A target of the other side falls through to the default
 * rotation score.
 */
function factionAttackGain(
  def: CardDefinition | undefined,
  targetFactionId: string | undefined,
  context: ModuleContext,
): { tsd: number; reason: string; wasted?: boolean } | null {
  if (!targetFactionId) return null;
  const effects = (def as unknown as { effects?: readonly { type?: string; detainmentMatchesAttachedFactionAlignment?: boolean }[] } | undefined)?.effects ?? [];
  if (!effects.some(e => e.type === 'ahunt-attack' && e.detainmentMatchesAttachedFactionAlignment)) return null;
  const { view, cardPool } = context;
  const target = [...view.self.cardsInPlay, ...view.opponent.cardsInPlay]
    .find(c => (c.instanceId as string) === targetFactionId);
  if (!target) return null;
  const faction = cardPool[target.definitionId] as unknown as { name?: string; alignment?: Alignment } | undefined;
  if (!faction?.alignment) return null;
  if (isMinionSide(faction.alignment) !== isMinionSide(view.opponent.alignment)) return null;
  return {
    tsd: 0,
    reason: `${faction.name ?? 'the faction'} is on their side — its attack would only detain them`,
    wasted: true,
  };
}

/**
 * What taking a named card out of the opponent's play is worth.
 *
 * An event that stays in play on its faction (an `ahunt-attack` carrier such
 * as Trouble on All Borders) does not remove it, so it is not priced here —
 * otherwise the faction's MP were credited as lost and the AI preferred the
 * opponent's factions as targets.
 */
function removalGain(
  def: CardDefinition | undefined,
  record: { targetFactionInstanceId?: string; targetStoredItemInstanceId?: string },
  context: ModuleContext,
): { tsd: number; reason: string } | null {
  const targetId = record.targetFactionInstanceId ?? record.targetStoredItemInstanceId;
  if (!targetId) return null;
  const effects = (def as unknown as { effects?: readonly { type?: string }[] } | undefined)?.effects ?? [];
  if (effects.some(e => e.type === 'ahunt-attack')) return null;
  const { view, cardPool, standing } = context;
  const target = view.opponent.cardsInPlay.find(c => (c.instanceId as string) === targetId);
  if (!target) return null;
  const printed = cardPool[target.definitionId] as unknown as {
    name?: string; marshallingPoints?: number; marshallingCategory?: string;
  } | undefined;
  const points = printed?.marshallingPoints ?? 0;
  if (points <= 0) return null;
  const source = printed?.marshallingCategory ?? 'misc';
  // They lose the points, so our differential *rises*: after minus now. The
  // reverse had every removal priced as a loss, so none was ever played.
  const tsd = standing.tsdAfter({}, { [source]: -points }) - standing.tsd;
  return {
    tsd,
    reason: tsd > 0
      ? `takes ${printed?.name ?? 'a card'} out of play — ${points} ${source} MP they lose`
      : `takes ${printed?.name ?? 'a card'} out of play, but that source is already capped for them`,
  };
}

/**
 * What an event that recycles cards into our own deck or hand is worth.
 *
 * A move with a `when` clause counts only where the clause holds — read with
 * the same `conditionOf` the attack boosts use, so an unreadable clause is
 * dropped rather than assumed. An Unexpected Outpost's second fetch is
 * conditioned on Doors of Night; counted regardless, it credited the Outpost
 * the doubled fetch with no Doors of Night out, so the agent played it first
 * and the upgrade was lost, where strong players lead with Doors of Night.
 * `hypothetical` is a card whose play is being priced, as in `boostInPlay`.
 */
function recoveryGain(
  effects: readonly { type?: string; to?: string; count?: number; when?: Readonly<Record<string, unknown>> }[],
  context: ModuleContext,
  hypothetical?: string,
): { tsd: number; reason: string } | null {
  const { view, cardPool, tunables } = context;
  const moves = effects.filter(e => e.type === 'move' && (e.to === 'deck' || e.to === 'hand')
    && (e.when === undefined || conditionOf(e.when, view, cardPool, hypothetical)?.applies === true));
  if (moves.length === 0) return null;
  const cards = moves.reduce((sum, move) => sum + (move.count ?? 1), 0);
  const toHand = moves.every(move => move.to === 'hand');
  // A card put back in the deck is further away than one put in hand, so it is
  // discounted again by the same factor every "might never happen" is.
  const each = toHand ? tunables.resourceDrawValue : tunables.resourceDrawValue * tunables.potentialDiscount;
  return {
    tsd: cards * each,
    reason: `${cards} card(s) back into the ${toHand ? 'hand' : 'deck'}, at `
      + `${each.toFixed(2)} each${toHand ? '' : ' — discounted for being a draw away'}`,
  };
}

/**
 * What playing a card is worth to the hazard events still in hand that name it.
 *
 * Doors of Night does nothing by itself to a company; its worth is the cards
 * whose text reads "if Doors of Night is in play". For each other hazard event
 * in hand whose recovery is larger with this card out than without, the card
 * is credited the *whole* upgraded recovery — the convention `boostGain` uses
 * for a boost and the creatures behind it, and for the same reason: crediting
 * only the difference left the enabler tied with the card it enables, and the
 * tie went to the card that wastes the upgrade by being played first.
 */
function handUpgradeGain(
  name: string,
  instanceId: string,
  context: ModuleContext,
): { tsd: number; reason: string } | null {
  const { view, cardPool } = context;
  if (inPlayNamed(view, cardPool, name)) return null;
  let tsd = 0;
  const upgraded: string[] = [];
  for (const card of view.self.hand) {
    if ((card.instanceId as string) === instanceId) continue;
    const effects = (cardPool[card.definitionId] as unknown as {
      effects?: readonly { type?: string; to?: string; count?: number; when?: Readonly<Record<string, unknown>> }[];
    } | undefined)?.effects ?? [];
    const without = recoveryGain(effects, context)?.tsd ?? 0;
    const withIt = recoveryGain(effects, context, name)?.tsd ?? 0;
    if (withIt <= without) continue;
    tsd += withIt;
    upgraded.push(nameOfDefinition(cardPool[card.definitionId], card.definitionId as string));
  }
  if (upgraded.length === 0) return null;
  return { tsd, reason: `upgrades ${upgraded.join(', ')} in hand, played after it` };
}

/**
 * What a hazard environment's sweep on entering play is worth: Doors of Night
 * discarding every resource environment of the opponent's, their Gates of
 * Morning first among them. Priced card by card by `environmentLoss`, the same
 * reading Twilight's cancel gets.
 *
 * Our own swept environments are not charged. Strong players play Doors of
 * Night over their own Gates of Morning and Star of High Hope (games
 * mvj6fman-f77xpi seq 444, mvjfm7kj-gi2ve3 seq 740); charged for them, the
 * modular AI stopped agreeing at both and agreed nowhere new. What those
 * players are buying is what Doors of Night does for their hazards beyond what
 * this module reads (the Ahunt Dragons), so the charge would only stand in for
 * a value still missing on the other side.
 */
function environmentSweepGain(
  def: CardDefinition | undefined,
  context: ModuleContext,
): { tsd: number; reason: string } | null {
  const effects = (def as unknown as {
    effects?: readonly { type?: string; event?: string; apply?: Effect }[];
  } | undefined)?.effects ?? [];
  const sweeps = effects.flatMap(e => (e.type === 'on-event' && e.event === 'self-enters-play' && e.apply
    && e.apply.type === 'move' && e.apply.to === 'discard' && e.apply.select === 'filter-all' ? [e.apply] : []));
  if (sweeps.length === 0) return null;
  const { view, cardPool } = context;
  const losses = [...view.self.cardsInPlay, ...view.opponent.cardsInPlay]
    .filter(card => ownerOf(card.instanceId) !== view.self.id)
    .filter(card => sweeps.some(sweep => couldMatch(sweep.filter, cardPool[card.definitionId])))
    .flatMap(card => {
      const loss = environmentLoss(card.instanceId, context);
      return loss ? [loss] : [];
    });
  if (losses.length === 0) return null;
  return { tsd: losses.reduce((sum, l) => sum + l.tsd, 0), reason: losses.map(l => l.reason).join('; ') };
}

/**
 * What a permanent event is worth to the cards it upgrades that are still to come.
 *
 * Strong players open with Doors of Night when nothing in hand reads it yet,
 * because the deck is built around the cards that do: a Minions Stir whose
 * +1 becomes +2, an Unexpected Outpost whose second fetch it unlocks. Priced
 * only against the board and the hand, it was worth nothing until those cards
 * turned up, so it was played last or not at all and the upgrades were lost
 * for every turn it waited.
 *
 * A permanent event stays out, so each such card is credited with what it
 * gains by finding the enabler already in play — the *difference*, not the
 * whole card, because the card would be played without it too:
 *
 * - **An attack boost** (in hand or in the deck): the boost it declares with
 *   the card in play minus without, priced by `futureBoostGain` against the
 *   creatures left in the deck, as for any boost.
 * - **A recovery** still in the deck (one in hand is `handUpgradeGain`'s):
 *   the recovery with the card in play minus without.
 *
 * A deck card counts by the chance it is drawn over `planHorizonTurns` — two
 * draws a turn, the same rate `futureBoostGain` uses — and the recovery is
 * discounted as potential (a boost's `futureBoostGain` already is).
 */
function deckUpgradeGain(
  def: CardDefinition | undefined,
  name: string,
  instanceId: string,
  context: ModuleContext,
  company: OpponentCompanyView,
): { tsd: number; reason: string } | null {
  const { view, cardPool, tunables, ownDeck } = context;
  if ((def as unknown as { eventType?: string } | undefined)?.eventType !== 'permanent') return null;
  if (inPlayNamed(view, cardPool, name)) return null;
  const unseen = ownDeck ? unseenDeckCards(view, ownDeck) : [];
  const copies = new Map<string, { hand: boolean; deck: number }>();
  for (const card of view.self.hand) {
    if ((card.instanceId as string) === instanceId) continue;
    copies.set(card.definitionId as string, { hand: true, deck: 0 });
  }
  for (const id of unseen) {
    const entry = copies.get(id) ?? { hand: false, deck: 0 };
    copies.set(id, { ...entry, deck: entry.deck + 1 });
  }
  const draws = 2 * tunables.planHorizonTurns;
  let tsd = 0;
  const upgraded: string[] = [];
  for (const [id, { hand, deck }] of copies) {
    const card = cardPool[id];
    if ((card as unknown as { cardType?: string } | undefined)?.cardType !== 'hazard-event') continue;
    const drawn = deck > 0 ? Math.min(1, deck * draws / unseen.length) : 0;
    let gain = 0;
    const without = attackBoostOf(card, view, cardPool);
    const withIt = attackBoostOf(card, view, cardPool, name);
    if (!sameBoost(without, withIt)) {
      const delta = new Map<string, { prowess: number; strikes: number }>();
      for (const race of new Set([...(without?.keys() ?? []), ...(withIt?.keys() ?? [])])) {
        const before = without?.get(race) ?? { prowess: 0, strikes: 0 };
        const after = withIt?.get(race) ?? { prowess: 0, strikes: 0 };
        delta.set(race, { prowess: after.prowess - before.prowess, strikes: after.strikes - before.strikes });
      }
      // One boost of a kind is out at a time, so a copy in hand is the one that counts.
      gain += (hand ? 1 : drawn) * (futureBoostGain(card, delta, context, company)?.tsd ?? 0);
    }
    // A recovery copy in hand is `handUpgradeGain`'s; the deck's copies are this one's.
    if (drawn > 0) {
      const effects = (card as unknown as {
        effects?: readonly { type?: string; to?: string; count?: number; when?: Readonly<Record<string, unknown>> }[];
      } | undefined)?.effects ?? [];
      const recovery = (recoveryGain(effects, context, name)?.tsd ?? 0) - (recoveryGain(effects, context)?.tsd ?? 0);
      gain += drawn * Math.max(0, recovery) * tunables.potentialDiscount;
    }
    if (gain <= 0) continue;
    tsd += gain;
    upgraded.push(`${nameOfDefinition(card, id)} (${[hand ? 'in hand' : '', drawn > 0 ? `${(100 * drawn).toFixed(0)}% to draw` : '']
      .filter(Boolean).join(', ')})`);
  }
  if (upgraded.length === 0) return null;
  return { tsd, reason: `stays out for ${upgraded.join(', ')}, better with it in play` };
}

/**
 * Score placing a card face down on the company's site.
 *
 * The rule that decides this one is in `reducer-site.ts`: an on-guard card that
 * is never revealed **goes back to the hazard player's hand** at cleanup. So
 * placement does not spend the card. It buys an option — the right to reveal it
 * during the site phase, when hazards otherwise cannot be played — and an option
 * that costs nothing is worth nothing or better.
 *
 * That is a correction rather than a refinement. This module used to charge half
 * a card for a placement (the bundle's card price times `onGuardDiscount`), a
 * cost the rules do not impose, which made placing look worse than passing.
 *
 * Two consequences:
 *
 * - **A creature** is worth what its attack would do if revealed, discounted by
 *   `onGuardDiscount` for the company never arriving or the reveal conditions
 *   never being met — and with no card price, because the card comes back.
 * - **Anything else** — and the rules allow any card, "even a character or
 *   resource" — is worth *at least* nothing, and this module cannot say more.
 *   What it does on reveal is its text, which is the DSL's to price. Scored at
 *   zero rather than declined, because zero is the honest floor for a free
 *   option and declining left 920 candidates unscored in three self-play games.
 */
function evaluateOnGuard(action: GameAction, context: ModuleContext): Evaluation | null {
  const place = action as unknown as { cardInstanceId: string };
  const company = activeCompany(context.view);
  if (!company) return null;
  const card = context.view.self.hand.find(c => (c.instanceId as string) === place.cardInstanceId);
  if (!card) return null;

  const { tunables } = context;
  // Only asked whether the card is a creature at all; the placement's own
  // profile — detainment included — is built by `placeOnly` below.
  const creature = creatureProfile(context.cardPool, card.definitionId as string, false);

  if (creature) {
    // Worth the attack it would make, with no card price: the card is only
    // spent if it is revealed and used.
    const plan = buildPlan(context.view, context, company);
    const free = { ...tunables, hazardCardPrice: 0 };
    const single = placeOnly({ ...context, tunables: free }, plan, place.cardInstanceId);
    if (!single) return null;
    // An option is never exercised at a loss. A creature whose reveal would
    // hand over more kill MP than it denies simply is not revealed, and the
    // card comes back — so its placement is worth the floor, not the negative.
    if (single.expectedTsd > 0) {
      // Placement does not spend the card — the rules return it at cleanup —
      // but it does **commit** it for the turn: a card sitting on a site is not
      // available to be played against a company that has yet to move. That
      // opportunity cost was missing, and it is the whole of the difference
      // between "an option that costs nothing" and one that costs the best
      // alternative use.
      //
      // It is the largest single disagreement with recorded human play:
      // `place-on-guard` is what the agent does instead of passing 154 times
      // in 8 games, all of it in the movement/hazard phase, against a `pass`
      // agreement of 15.9% there. An action modelled as free is one a
      // zero-baseline policy takes whenever it has any upside at all.
      //
      // `hazard-plan` already knows the number: the marginal this card
      // contributes to the turn's assignment if it is played rather than
      // placed. The two uses are mutually exclusive, so it is a cost and not a
      // double count.
      const forgone = Math.max(0, computeHazardPlan(
        context.view, context.cardPool, context.standing, tunables,
      ).worth(card.instanceId)?.marginal ?? 0);
      return evaluateBundle(
        action, plan, single, context, tunables.onGuardDiscount,
        `place ${single.cards[0].name} on guard`, forgone,
      );
    }
    return freeOption(
      action, context, single.cards[0].name,
      `revealing it would cost ${(-single.expectedTsd).toFixed(1)} more than it denies, so it `
      + 'would not be revealed — the option is simply never exercised',
    );
  }

  const name = context.cardPool[card.definitionId]?.name
    ?? (card.definitionId as string);
  return freeOption(
    action, context, name,
    'not a creature: what it would do on reveal is the card\'s text, which this module does not '
    + 'price. Zero is the floor for a free option, not an estimate',
  );
}

/** A placement worth exactly its floor: it costs nothing and may pay nothing. */
function freeOption(
  action: GameAction,
  context: ModuleContext,
  name: string,
  why: string,
): Evaluation {
  const outcomes: Outcome[] = [{
    p: 1,
    label: `place ${name} face down — it returns to hand unless it is revealed`,
    dtsd: 0,
  }];
  return scoredEvaluation({
    action,
    module: 'hazards',
    outcomes,
    standing: context.standing,
    headline: `place ${name} on guard`,
    detail: [
      node('a free option', 0, [
        leaf('card', name),
        leaf('cost of placing it', 0, {
          unit: 'tsd',
          note: 'an unrevealed on-guard card returns to hand at cleanup — the card is not spent',
        }),
        leaf('worth of revealing it', 0, { unit: 'tsd', note: why }),
      ], { unit: 'tsd' }),
    ],
    assumptions: [
      'a placement is priced as costing nothing, because an unrevealed on-guard card returns to '
      + 'hand; what placing it gives away by being there at all is not modelled',
      'an option is assumed never to be exercised at a loss, so a placement is never worth less '
      + 'than nothing — which is why the floor is zero rather than the reveal\'s value',
      ...ASSUMPTIONS,
    ],
  });
}

/** Score a lone card for on-guard when the hazard limit left no slot to plan it. */
function placeOnly(context: ModuleContext, plan: Plan, instanceId: string): Bundle | null {
  const { view, cardPool, standing, tunables } = context;
  const beliefs = computeBeliefs(view, cardPool);
  const denial = denialContext(view, plan.company, beliefs, standing, tunables);
  const price = denialPricer(cardPool, standing, tunables, denial);
  const killTsdOf = (killMp: number): number =>
    (killMp > 0 ? standing.tsdAfter({}, { kill: killMp }) - standing.tsd : 0);
  const card = view.self.hand.find(c => (c.instanceId as string) === instanceId);
  if (!card) return null;
  // No keying is declared by a placement — what the card would be revealed under
  // is not decided yet — so the detainment prediction falls back to the union of
  // the creature's keying, which is the engine's own fallback for a reveal.
  const detainment = attackIsDetainment(view, cardPool, plan.company, card.definitionId as string);
  const creature = creatureProfile(cardPool, card.definitionId as string, detainment);
  if (!creature) return null;
  const candidate: Candidate = {
    instanceId,
    name: creature.name,
    killMp: creature.killMp,
    race: creature.race,
    selfFacedRaceBoost: creature.selfFacedRaceBoost,
    profile: {
      ...creature.profile,
      killTsd: killTsdOf(creature.killMp),
      killLabel: killLabelFor(creature.name, creature.killMp, creature.detainment),
    },
  };
  const initialFacedRaces = facedRacesFromHistory(hazardsEncounteredThisSubPhase(view), cardPool);
  const search = planBundles([candidate], plan.roster, cardPool, price, standing, tunables, 1, initialFacedRaces);
  return search.bundles[0] ?? null;
}

/** Untapped characters in a company, exported for the module's own tests. */
export function untappedCount(view: PlayerView, company: OpponentCompanyView): number {
  let count = 0;
  for (const id of company.characters) {
    if (view.opponent.characters[id]?.status === CardStatus.Untapped) count++;
  }
  return count;
}
