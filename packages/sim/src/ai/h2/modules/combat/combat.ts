/**
 * @module ai/h2/modules/combat/combat
 *
 * The `combat` module — the strike window.
 *
 * This is the first Heuristics-2 evaluation module, and it is deliberately the
 * first: a strike is closed-form. The engine publishes the modified 2d6 target
 * on every option it offers, so the probability of each outcome is exact
 * rather than estimated, and the only judgement left is what each outcome is
 * worth. That makes the module's claims checkable against the reducer, which
 * is the property H1's weights can never have.
 *
 * It owns the defender's decisions inside one strike: tap to fight or stay
 * untapped, tap a companion to support, tap a card to cancel the strike, and
 * play a strike event from hand. Our
 * own hand cards are in scope from the start (plan §3.3) — they are the main
 * lever a defender has over a bad attack, and H1's blindness to them is why it
 * loses characters it did not have to lose. A card is only spent when the TSD
 * it saves beats its shadow price.
 *
 * It also owns the attack-level decisions — cancelling the attack,
 * cancel-by-tap, halving strikes, assigning a strike to a target — for as
 * long as `assignmentPhase` has not reached `'done'`. Cancel-by-tap is priced
 * as the whole plan the engine allows (up to `cancelByTapRemaining` cancels,
 * tapping the characters worth least untapped, then facing what is left),
 * because the first cancel already forfeits the kill MP and one cancel at a
 * time never sees the cheaper "cancel two" line (game my7rxgcv-4ujrim,
 * seqs 818/823/827). That window can
 * reopen after a strike already has a target (a multi-attack creature such
 * as Assassin, tw-8, assigns every strike up front, and CRF 22 lets it be
 * cancelled by tap even after facing an earlier strike), so this is not the
 * same split as "is there a current strike" — see the `evaluate` dispatch.
 *
 * What is *not* modelled is recorded on every evaluation: the attacker is
 * assumed to play nothing into the defence (the `hand-cards` belief
 * refinement of §8 relaxes that).
 */

import type { CardDefinition, CardInstanceId, CombatState, GameAction, PlayerView } from '@meccg/shared';
import { CardStatus } from '@meccg/shared';
import type { Evaluation, H2Module, ModuleContext, Outcome, Rationale } from '../../core/types.js';
import type { Tunables } from '../../core/tunables.js';
import { netTsdDelta } from '../../core/tsd.js';
import { pBodyCheckFailed } from '../../core/dice.js';
import { leaf, node } from '../../core/rationale.js';
import type { Standing } from '../../services/standing.js';
import type { StrikeOption, StrikeOutcome, StrikeSituation, TapMode } from '../../services/strike/strike-model.js';
import { strikeOutcomes } from '../../services/strike/strike-model.js';
import type { EliminationCost } from './mp-value.js';
import { attackStillDefeatable, eliminationCost, killMpOnOffer, strikeCompletesTheAttack } from './mp-value.js';
import type { StrikeTarget } from '../../services/strike/prowess.js';
import { DEFAULT_BODY, bodyOf as bodyOfTarget, predictedNeed, strikeTargets } from '../../services/strike/prowess.js';
import { attackerChoiceAt, resolveSequentially } from '../../services/strike/sequence.js';
import type { CharacterValue } from '../../services/character-value.js';
import { computeCharacterValue } from '../../services/character-value.js';
import { cancelAttackPrice } from '../../services/cancel-price.js';
import { plainCompanyBoostOf } from '../../services/company-boost.js';

/**
 * Action types this module scores.
 *
 * `body-check-roll` is deliberately absent: the *attacking* player rolls every
 * body check in creature combat, including the one against our own character
 * (`handleBodyCheckRoll`), so a defending module would never be offered it —
 * and the only case where the defender does roll is a CvCC check against an
 * attacking character, where the value of failing is inverted. Claiming it
 * would be claiming a decision this module does not model.
 */
const OWNED_ACTION_TYPES = [
  // The strike window.
  'resolve-strike',
  'play-strike-event',
  'support-strike',
  'cancel-strike',
  'tap-item-for-strike',
  // The attack window, before any strike is resolved.
  'assign-strike',
  'choose-strike-order',
  'cancel-attack',
  'cancel-by-tap',
  'halve-strikes',
  'modify-attack',
  // Only the company-combat-boost short events `companyBoostOf` can read —
  // see `claimsAction`; every other short event stays with `events`.
  'play-short-event',
  'pass',
] as const;

/** Combat sub-phases this module covers. */
const OWNED_COMBAT_PHASES = new Set(['resolve-strike', 'assign-strikes', 'choose-strike-order']);

/** Everything derived once per decision and shared by every candidate. */
interface StrikeContext {
  readonly view: PlayerView;
  readonly cardPool: Readonly<Record<string, CardDefinition>>;
  readonly tunables: Tunables;
  readonly standing: Standing;
  readonly combat: CombatState;
  /** The character (or ally) facing the current strike. */
  readonly targetId: CardInstanceId;
  /** Fixed properties of the strike being resolved. */
  readonly situation: StrikeSituation;
  /** MP consequence of losing the struck character. */
  readonly elimination: EliminationCost;
  /** TSD gained by banking the attack's kill MP, or 0 when there is none. */
  readonly killTsd: number;
  /** Kill MP on offer, for the rationale. */
  readonly killMp: number;
  /** Whether defeating this strike would complete the attack. */
  readonly completesAttack: boolean;
  /** Whether the attack can still be defeated at all. */
  readonly stillDefeatable: boolean;
  /** Whether the target was already tapped or wounded before this strike. */
  readonly alreadyTappedOrWounded: boolean;
  /** False before assignment, when there is no strike to be about yet. */
  readonly hasCurrentStrike: boolean;
  /** What tapping or losing each character forgoes, beyond its MP. */
  readonly characterValue: CharacterValue;
  /** The actions on offer, for decisions that price a plan across them. */
  readonly legalActions: readonly GameAction[];
}

/** Find a character or ally in the acting player's company by instance ID. */
function findTargetStatus(view: PlayerView, targetId: CardInstanceId): CardStatus | null {
  const character = view.self.characters[targetId];
  if (character) return character.status;
  for (const host of Object.values(view.self.characters)) {
    for (const ally of host.allies) if (ally.instanceId === targetId) return ally.status;
  }
  return null;
}

/** Printed body of a character or ally definition. */
function bodyOf(cardPool: Readonly<Record<string, CardDefinition>>, view: PlayerView, targetId: CardInstanceId): number {
  const character = view.self.characters[targetId];
  const definitionId = character?.definitionId
    ?? Object.values(view.self.characters)
      .flatMap(host => host.allies)
      .find(ally => ally.instanceId === targetId)?.definitionId;
  const def = definitionId ? cardPool[definitionId] : undefined;
  const body = (def as unknown as { body?: number } | undefined)?.body;
  return typeof body === 'number' ? body : DEFAULT_BODY;
}

/** Character IDs of the company under attack. */
function companyCharacters(view: PlayerView, combat: CombatState): readonly CardInstanceId[] {
  return view.self.companies.find(c => c.id === combat.companyId)?.characters ?? [];
}

/** Build the per-decision context, or null when this is not our strike to face. */
function buildContext(context: ModuleContext): StrikeContext | null {
  const { view, cardPool, tunables, standing } = context;
  const combat = view.combat;
  if (!combat || combat.defendingPlayerId !== view.self.id) return null;

  const killMp = killMpOnOffer(cardPool, combat, view);
  const shared = {
    view,
    cardPool,
    tunables,
    standing,
    combat,
    killTsd: killMp > 0 ? standing.tsdAfter({ kill: killMp }) - standing.tsd : 0,
    killMp,
    stillDefeatable: attackStillDefeatable(combat),
    legalActions: context.legalActions,
    characterValue: computeCharacterValue(view, cardPool, standing, tunables),
  };

  // Before assignment there is no strike to be about. The attack-level
  // decisions still need the standing, the kill MP and the roster, so the
  // context is built without a target and the strike-window paths decline.
  const strike = combat.strikeAssignments[combat.currentStrikeIndex];
  const status = strike ? findTargetStatus(view, strike.characterId) : null;
  if (!strike || status === null) {
    return {
      ...shared,
      hasCurrentStrike: false,
      targetId: '' as CardInstanceId,
      situation: {
        creatureBody: combat.creatureBody,
        detainment: combat.detainment,
        characterBody: DEFAULT_BODY,
        alreadyWounded: false,
        bodyCheckModifier: combat.bodyCheckModifier ?? 0,
      },
      elimination: { delta: {}, characterMp: 0, lostItemMp: 0, salvageableItems: 0, carriedItems: 0 },
      completesAttack: false,
      alreadyTappedOrWounded: false,
    };
  }

  return {
    ...shared,
    hasCurrentStrike: true,
    targetId: strike.characterId,
    situation: {
      creatureBody: combat.creatureBody,
      detainment: combat.detainment,
      characterBody: bodyOf(cardPool, view, strike.characterId),
      alreadyWounded: status === CardStatus.Inverted,
      bodyCheckModifier: combat.bodyCheckModifier ?? 0,
    },
    elimination: eliminationCost(view, cardPool, strike.characterId, companyCharacters(view, combat)),
    completesAttack: strikeCompletesTheAttack(combat),
    alreadyTappedOrWounded: status !== CardStatus.Untapped,
  };
}

/** TSD delta of one joint strike outcome, and the terms that produced it. */
function outcomeValue(context: StrikeContext, outcome: StrikeOutcome, extraTempo: number): number {
  const { tunables } = context;
  let realized = 0;
  let potential = 0;
  let tempo = extraTempo;

  switch (outcome.character) {
    case 'untapped':
      break;
    case 'tapped':
      // What this particular character's tap forgoes — the service knows that
      // an already-tapped one forgoes nothing, and that the company's best
      // influencer forgoes an influence attempt.
      tempo += context.characterValue.tapCost(context.targetId).tsd;
      break;
    case 'wounded':
      if (!context.situation.alreadyWounded) tempo += tunables.woundTempoCost;
      break;
    case 'eliminated':
      realized += context.standing.tsdAfter(context.elimination.delta) - context.standing.tsd;
      tempo += context.characterValue.lossCost(context.targetId).tsd;
      break;
  }

  if (outcome.strike === 'defeated' && context.killTsd > 0 && context.stillDefeatable) {
    // All-or-nothing per CoE 3.v: the points are banked only when this defeat
    // completes the attack. Otherwise they are unlocked, not earned, and the
    // potential discount is what stops a single parry reading as income.
    if (context.completesAttack) realized += context.killTsd;
    else potential += context.killTsd;
  }

  return netTsdDelta({ realized, potential, tempo }, tunables);
}

// ---- The attack window: before any strike is resolved ----

/**
 * Price one projected strike outcome for one target, without the kill-MP term.
 *
 * Kill MP is all-or-nothing across the whole attack, so crediting it per
 * strike would pay for the same points once per strike. {@link killTerm}
 * carries it instead.
 */
function priceProjectedOutcome(
  context: StrikeContext,
  outcome: StrikeOutcome,
  target: StrikeTarget,
): number {
  const { tunables } = context;
  let realized = 0;
  let tempo = 0;
  switch (outcome.character) {
    case 'untapped':
      break;
    case 'tapped':
      if (target.status === CardStatus.Untapped) tempo += context.characterValue.tapCost(target.instanceId).tsd;
      break;
    case 'wounded':
      if (target.status !== CardStatus.Inverted) tempo += tunables.woundTempoCost;
      break;
    case 'eliminated': {
      const cost = eliminationCost(context.view, context.cardPool, target.instanceId, companyCharacters(context.view, context.combat));
      realized += context.standing.tsdAfter(cost.delta) - context.standing.tsd;
      tempo += context.characterValue.lossCost(target.instanceId).tsd;
      break;
    }
  }
  return netTsdDelta({ realized, tempo }, tunables);
}

/** Ways a candidate changes how the rest of the attack is faced. */
interface FacingOverrides {
  /**
   * Whether the attack can still be wholly defeated. False once a strike is
   * cancelled rather than defeated: `combat-finalize.ts` awards the kill only
   * when every assigned strike carries `result: 'success'`, so a cancel-by-tap
   * takes the kill MP off the table for good.
   */
  readonly defeatable?: boolean;
  /**
   * Let the attacker pick every target, whatever the attack prints. This is
   * what declining to assign does: CoE 3.iii hands the remaining strikes to
   * the opponent, who assigns them to the characters not yet assigned one.
   */
  readonly attackerChooses?: boolean;
}

/**
 * The distribution of facing `strikeCount` more strikes of this attack,
 * resolved in sequence so the company's condition carries between them.
 */
function facingOutcomes(
  context: StrikeContext,
  strikeCount: number,
  forced?: readonly StrikeTarget[],
  overrides: FacingOverrides = {},
): { outcomes: Outcome[]; merged: boolean; opening: readonly { target: StrikeTarget; need: number }[] } {
  const defeatable = context.stillDefeatable && (overrides.defeatable ?? true);
  const result = resolveSequentially(
    context.view,
    context.cardPool,
    context.combat,
    strikeCount,
    (outcome, target) => priceProjectedOutcome(context, outcome, target),
    {
      maxStates: context.tunables.attackStateCap,
      forced,
      attackerChooses: overrides.attackerChooses,
      // The attacker's posture is the mirror of ours: `lambda` is `1 − 2W` for
      // whoever it is computed for, so the seat facing us reads `−lambda`.
      // Predicting a lazier opponent than the one `hazards` actually runs would
      // make every attacker-chooses creature look safer than it is.
      attackerChoice: attackerChoiceAt(
        { lambda: -context.standing.risk.lambda }, context.tunables,
      ),
      // Exact rather than convolved: a sequence knows whether every strike was
      // defeated, which is the all-or-nothing condition the points depend on.
      killTsd: defeatable ? context.killTsd : 0,
      killLabel: context.killMp > 0 ? `attack beaten, ${context.killMp} kill MP` : undefined,
    },
  );
  return { outcomes: [...result.outcomes], merged: result.merged, opening: result.opening };
}

/**
 * How many strikes of this attack are still to come.
 *
 * While the attack is still being *assigned* nothing has resolved yet, so the
 * whole attack is still to come — the strikes neither player has allocated
 * included. Counting only the assignments made so far read a six-strike attack
 * as a one-strike one the moment the defender assigned their first character,
 * which is the shape every one of these decisions has: the assignment window
 * stays open, and the strikes that have not been handed out are exactly what
 * the decision is about.
 */
function remainingStrikes(combat: CombatState): number {
  // In the cancel-by-tap sub-phase every strike is already assigned, and the
  // window reopens after attacks were faced (game my7rxgcv-4ujrim, seqs 823
  // and 827), so `strikesTotal` would count strikes that already resolved.
  if (combat.assignmentPhase === 'cancel-by-tap' && combat.strikeAssignments.length > 0) {
    return combat.strikeAssignments
      .filter(a => !a.resolved)
      .reduce((sum, a) => sum + 1 + a.excessStrikes, 0);
  }
  if (combat.phase === 'assign-strikes' || combat.strikeAssignments.length === 0) {
    return combat.strikesTotal;
  }
  return combat.strikeAssignments.filter(a => !a.resolved).length;
}

/**
 * Strikes of this attack that neither player has allocated to a character.
 *
 * `excessStrikes` counts the strikes piled onto an already-assigned character
 * beyond the first, so one assignment accounts for `1 + excessStrikes` of the
 * attack's total.
 */
function unallocatedStrikes(combat: CombatState): number {
  const allocated = combat.strikeAssignments.reduce((sum, a) => sum + 1 + a.excessStrikes, 0);
  return Math.max(0, combat.strikesTotal - allocated);
}

/**
 * The targets of the strikes already assigned, in assignment order.
 *
 * These are settled: whatever is decided now, those strikes land on those
 * characters. They open the projected sequence so that the strikes still being
 * argued over are priced against the attack as it actually stands, rather than
 * against one where every strike is still up for grabs.
 */
function assignedTargets(context: StrikeContext): StrikeTarget[] {
  const targets = strikeTargets(context.view, context.cardPool, context.combat);
  const settled: StrikeTarget[] = [];
  for (const assignment of context.combat.strikeAssignments) {
    if (assignment.resolved) continue;
    const target = targets.find(t => t.instanceId === assignment.characterId);
    if (!target) continue;
    for (let i = 0; i < 1 + assignment.excessStrikes; i++) settled.push(target);
  }
  return settled;
}

/**
 * Whether we are the seat still holding this attack's strike assignment.
 *
 * `handleCombatPass` reads a defender's `pass` here as "Defender passed — n
 * strike(s) remaining, attacker assigns". So in this one window passing is not
 * a way of declining to act on the attack: it is a way of letting the opponent
 * choose who takes what is left of it. CvCC assigns in three phases with
 * different rules (CoE 8.38) and is left to the branch that already models it.
 */
function defenderIsAssigning(combat: CombatState): boolean {
  return combat.phase === 'assign-strikes'
    && combat.assignmentPhase === 'defender'
    && combat.isCvCC !== true
    && unallocatedStrikes(combat) > 0;
}

/** Assumptions the projected-attack evaluations add to the module's own. */
const ATTACK_ASSUMPTIONS: readonly string[] = [
  'strike targets are projected from effective prowess, which misses modifiers keyed to the '
  + 'attacker\'s race (measured at within 1 on the corpus); the engine publishes the exact target '
  + 'once the strike is reached',
  'the defence answers each strike with its best remaining parrier, except where the attack '
  + 'carries "attacker chooses defending characters", in which case the attacker picks the '
  + 'target worth most to him — greedily when he is ahead, searching the rest of the attack '
  + 'when he is behind',
];

/** What keeping the assignment assumes about the strikes still unallocated. */
const KEPT_ASSUMPTIONS: readonly string[] = [
  'the strikes still unallocated are priced as if the defence assigns those too, which overstates '
  + 'an attack with more strikes than the company has characters — those spill back to the attacker',
];

/** What handing the assignment over assumes about the attacker. */
const HANDED_OVER_ASSUMPTIONS: readonly string[] = [
  'passing is priced as the attacker assigning every unallocated strike as well as he can, which '
  + 'is the strongest play open to him rather than the one he will necessarily find',
  'the attacker\'s pick is priced in the defending seat\'s own ledger, so conceding the '
  + 'assignment on purpose — to have him spare the one character the company still needs '
  + 'untapped, and take a more vulnerable one instead — is a reason to pass this model cannot '
  + 'produce',
];

/** Human-readable label for a joint outcome. */
function outcomeLabel(context: StrikeContext, outcome: StrikeOutcome): string {
  const character = outcome.character === 'untapped' ? 'unharmed' : outcome.character;
  switch (outcome.strike) {
    case 'defeated':
      return context.completesAttack && context.killMp > 0
        ? `strike defeated — attack beaten, ${context.killMp} kill MP; character ${character}`
        : `strike defeated; character ${character}`;
    case 'survived': return `parried but the attack survives its body check; character ${character}`;
    case 'tie': return `tie — ineffectual (CoE 8.19); character ${character}`;
    case 'struck': return `strike gets through; character ${character}`;
  }
}

/** Convert strike outcomes into the common-currency distribution. */
function toOutcomes(context: StrikeContext, raw: readonly StrikeOutcome[], extraTempo: number): Outcome[] {
  return raw.map(outcome => ({
    p: outcome.p,
    label: outcomeLabel(context, outcome),
    dtsd: outcomeValue(context, outcome, extraTempo),
  }));
}

/** The rationale shared by every strike-facing option. */
function strikeRationale(
  context: StrikeContext,
  option: StrikeOption,
  raw: readonly StrikeOutcome[],
  label: string,
  extra: readonly Rationale[],
): Rationale {
  const { situation } = context;
  const win = raw.filter(o => o.strike === 'defeated' || o.strike === 'survived').reduce((s, o) => s + o.p, 0);
  const tie = raw.filter(o => o.strike === 'tie').reduce((s, o) => s + o.p, 0);
  const eliminated = raw.filter(o => o.character === 'eliminated').reduce((s, o) => s + o.p, 0);

  const children: Rationale[] = [
    leaf('need on 2d6', option.need, { note: 'published by the engine on the action' }),
    leaf('P(parry)', win, { unit: 'p', note: option.bestOfTwo ? 'better of two rolls' : 'single roll' }),
    leaf('P(tie)', tie, { unit: 'p', note: 'CoE 3.iv.7 — ineffectual, not a defeat' }),
  ];
  if (situation.creatureBody !== null) {
    children.push(leaf('P(attack body check fails | parry)', pBodyCheckFailed(situation.creatureBody), {
      unit: 'p',
      note: `body ${situation.creatureBody}; only a failed check defeats the strike (CoE 3.iv.7)`,
    }));
  }
  children.push(node('if the strike gets through', eliminated, [
    leaf('character body', situation.characterBody + option.bodyPenalty, {
      note: option.bodyPenalty ? `printed ${situation.characterBody}, modified ${option.bodyPenalty}` : 'printed',
    }),
    leaf('already wounded', situation.alreadyWounded ? 1 : 0, { note: '+1 on the body check (CoE 3.I)' }),
    leaf('MP lost on elimination', -(context.elimination.characterMp + context.elimination.lostItemMp), {
      unit: 'mp',
      note: `character ${context.elimination.characterMp}, items ${context.elimination.lostItemMp} of ${context.elimination.carriedItems}`
        + ` (${context.elimination.salvageableItems} salvageable, CoE 3.I.2)`,
    }),
    leaf('elimination cost', context.characterValue.lossCost(context.targetId).tsd, {
      unit: 'tsd',
      tunable: 'eliminationTempoCost',
      note: context.characterValue.lossCost(context.targetId).reason,
    }),
  ], { unit: 'p' }));

  if (context.killMp > 0) {
    children.push(leaf('kill MP if the whole attack is defeated', context.killTsd, {
      unit: 'tsd',
      note: context.completesAttack
        ? 'this strike would complete it'
        : `${context.combat.strikesTotal} strikes — discounted as potential`,
      tunable: context.completesAttack ? undefined : 'potentialDiscount',
    }));
  }
  const tapPrice = context.characterValue.tapCost(context.targetId);
  children.push(leaf('tap cost', tapPrice.tsd, {
    unit: 'tsd', tunable: 'tapTempoCost', note: tapPrice.reason,
  }));
  children.push(leaf('wound tempo', context.tunables.woundTempoCost, { unit: 'tsd', tunable: 'woundTempoCost' }));
  children.push(...extra);

  return node(label, option.need, children);
}

/** Assumptions every evaluation from this module rests on. */
const ASSUMPTIONS: readonly string[] = [
  'the attacker plays no cards into this combat',
  'a tap is priced by the character-value service, which charges the influence attempt a tap '
  + 'forfeits — but only for the company\'s best influencer, and it does not yet know whether a '
  + 'faction is actually reachable at the destination',
  'marshalling-point loss is computed from printed card values, without the engine\'s alignment clamps',
  'item and global body-check modifiers are not modelled',
];

/** Build a complete evaluation from a strike option. */
function evaluateOption(
  context: StrikeContext,
  action: GameAction,
  option: StrikeOption,
  label: string,
  extraTempo: number,
  extraRationale: readonly Rationale[],
  extraAssumptions: readonly string[] = [],
): Evaluation {
  const raw = strikeOutcomes(option, context.situation);
  const outcomes = toOutcomes(context, raw, extraTempo);
  const scored = context.standing.score(outcomes);
  return {
    action,
    module: 'combat',
    outcomes,
    expectedTsd: scored.expectedTsd,
    sigmaTsd: scored.sigmaTsd,
    utility: scored.utility,
    method: scored.method,
    rationale: node(label, scored.utility, [
      strikeRationale(context, option, raw, 'strike', extraRationale),
      scored.rationale,
    ], { unit: 'winprob' }),
    assumptions: [...ASSUMPTIONS, ...extraAssumptions],
  };
}

/**
 * The structured outcome distribution the module claims for a strike action,
 * or null when the action is not one it models with dice.
 *
 * Exported for the calibration harness (§6.2), which replays the same action
 * through the real reducer and checks these probabilities. It is deliberately
 * the same code path the evaluation uses: a harness that measured a
 * reimplementation would only prove the two agreed with each other.
 */
export function claimedStrikeOutcomes(action: GameAction, context: ModuleContext): readonly StrikeOutcome[] | null {
  const ctx = buildContext(context);
  if (!ctx) return null;
  const option = strikeOptionFor(action, ctx, context);
  return option ? strikeOutcomes(option, ctx.situation) : null;
}

/** The strike option an action represents, or null if it is not one. */
function strikeOptionFor(action: GameAction, ctx: StrikeContext, context?: ModuleContext): StrikeOption | null {
  if (action.type === 'support-strike' && context) {
    // A support tap does not resolve the strike; the claim is about the strike
    // that follows it, faced by tapping to fight one point lower.
    const base = bestResolveNeed(context);
    return base === null ? null : { need: Math.max(2, base - 1), tapMode: 'always', bestOfTwo: false, bodyPenalty: 0 };
  }
  const need = (action as unknown as { need?: number }).need;
  if (typeof need !== 'number') return null;
  if (action.type === 'resolve-strike') {
    const tapToFight = (action as unknown as { tapToFight?: boolean }).tapToFight === true;
    return { need, tapMode: tapToFight ? 'always' : 'tie-only', bestOfTwo: false, bodyPenalty: 0 };
  }
  if (action.type === 'play-strike-event') {
    const cardInstanceId = (action as unknown as { cardInstanceId?: CardInstanceId }).cardInstanceId;
    const modifier = cardInstanceId ? strikeModifierOf(ctx, cardInstanceId) : null;
    if (!modifier) return null;
    return {
      need,
      tapMode: modifier.dodge ? 'never' : 'always',
      bestOfTwo: modifier.reroll,
      bodyPenalty: modifier.bodyPenalty,
    };
  }
  return null;
}

/** The `strike-modifier` effect of a hand card, if it carries one. */
function strikeModifierOf(
  context: StrikeContext,
  cardInstanceId: CardInstanceId,
): { dodge: boolean; reroll: boolean; bodyPenalty: number } | null {
  const card = context.view.self.hand.find(c => c.instanceId === cardInstanceId);
  const def = card ? context.cardPool[card.definitionId] : undefined;
  const effects = (def as unknown as { effects?: readonly { type: string; dodge?: true; reroll?: true; bodyPenalty?: number }[] } | undefined)?.effects;
  const effect = effects?.find(e => e.type === 'strike-modifier');
  if (!effect) return null;
  return { dodge: effect.dodge === true, reroll: effect.reroll === true, bodyPenalty: effect.bodyPenalty ?? 0 };
}

/** The best `need` currently on offer for simply facing the strike. */
function bestResolveNeed(context: ModuleContext): number | null {
  let best: number | null = null;
  for (const action of context.legalActions) {
    if (action.type !== 'resolve-strike') continue;
    const need = (action as unknown as { need?: number }).need;
    if (typeof need !== 'number') continue;
    if (best === null || need < best) best = need;
  }
  return best;
}

/** Wrap a distribution into a complete evaluation. */
function evaluationFrom(
  context: StrikeContext,
  action: GameAction,
  label: string,
  outcomes: readonly Outcome[],
  detail: readonly Rationale[],
  assumptions: readonly string[],
): Evaluation {
  const scored = context.standing.score(outcomes);
  return {
    action,
    module: 'combat',
    outcomes,
    expectedTsd: scored.expectedTsd,
    sigmaTsd: scored.sigmaTsd,
    utility: scored.utility,
    method: scored.method,
    rationale: node(label, scored.utility, [...detail, scored.rationale], { unit: 'winprob' }),
    assumptions,
  };
}

/**
 * Score the decisions taken before any strike resolves.
 *
 * Passing here *is* facing the attack, so it carries the attack's whole
 * distribution while cancelling carries a near-certain small cost. That is
 * what makes the two comparable — and it is why cancelling a big attack on a
 * strong company can come out negative: the attack was a gift of kill MP, the
 * observation §3.4 of the plan turns into the `hazards` module's sign
 * correction.
 */
function evaluateAttackWindow(action: GameAction, context: StrikeContext): Evaluation | null {
  const { combat, tunables } = context;
  const remaining = remainingStrikes(combat);

  /** The distribution of facing `count` strikes, with its rationale. */
  const facing = (
    count: number,
    label: string,
    forced?: readonly StrikeTarget[],
    overrides: FacingOverrides = {},
  ): { outcomes: Outcome[]; detail: Rationale[] } => {
    const { outcomes, merged, opening } = facingOutcomes(context, count, forced, overrides);
    const detail: Rationale[] = [
      leaf('strikes faced', count, { note: `${combat.strikesTotal} in the attack, ${remaining} still to come` }),
      leaf('resolved in sequence', 1, {
        note: 'each strike lands on the company the previous one left behind',
      }),
      ...opening.map((strike, i) => leaf(
        `strike ${i + 1} → ${strike.target.name}`,
        strike.need,
        { note: 'projected need on 2d6 along the likeliest line' },
      )),
    ];
    if (context.killMp > 0) {
      detail.push(leaf('kill MP if every strike is defeated', context.killTsd, {
        unit: 'tsd',
        note: 'banked only on the branches where none got through',
      }));
    }
    if (merged) {
      detail.push(leaf('states merged', context.tunables.attackStateCap, {
        tunable: 'attackStateCap',
        note: 'the sequence exceeded the cap and states were merged — this enumeration is not exhaustive',
      }));
    }
    return { outcomes, detail: [node(label, count, detail)] };
  };

  switch (action.type) {
    case 'pass': {
      // Two different decisions wear this action type in the attack window, and
      // only one of them is "decline to act". In the defender's own assignment
      // step, passing hands every unallocated strike to the attacker — who then
      // picks the targets, exactly as an attacker-chooses creature does. Priced
      // as the attack the defence would have arranged for itself, it came out
      // at or above every `assign-strike` by construction: the sequence answers
      // each strike with the best remaining parrier either way, so forcing one
      // onto a named character could only ever score lower. Over ten recorded
      // human games the AI answered 33 of the 86 assignment decisions the human
      // answered by assigning with a pass instead.
      if (defenderIsAssigning(combat)) {
        const settled = assignedTargets(context);
        // How much of that choice the attacker is credited with is a tunable,
        // so the change is answerable in a gate without a second tree. At one
        // he assigns as well as he can; at zero the projection is the old one,
        // and in between the two distributions are mixed — which is a model of
        // an attacker who does not always find the best use of what he was
        // given, not a dial for making the number come out.
        const pessimism = Math.min(1, Math.max(0, tunables.handedAssignmentPessimism));
        const handed = facing(remaining, 'let the attacker assign the rest', settled, { attackerChooses: true });
        // Pricing alone still leaves the decision to a coin flip, because the
        // two candidates *tie* whenever the attacker's pick and the defence's
        // best parrier name the same character — which they do whenever one
        // character is left unassigned, and which was every remaining
        // disagreement of this shape on the corpus. They are not really equal:
        // whatever the attacker would do with the assignment the defender could
        // have done to himself, so the choice set a pass gives away is a subset
        // of the one it keeps and keeping it cannot come out worse. That
        // dominance is what this margin writes down — small enough never to
        // overturn a difference the enumeration resolved, strictly positive so
        // the tie goes to the seat that keeps the choice.
        const conceded = tunables.concededAssignmentTsd * pessimism;
        const concession = leaf('conceded the choice', conceded, {
          unit: 'tsd',
          tunable: 'concededAssignmentTsd',
          note: 'the defence could have made the attacker\'s assignment itself, so a tie keeps it',
        });
        /** The projection, with the concession charged against every outcome. */
        const charged = (outcomes: readonly Outcome[]): Outcome[] =>
          outcomes.map(o => ({ ...o, dtsd: o.dtsd - conceded }));
        if (pessimism >= 1) {
          return evaluationFrom(context, action, 'hand the assignment to the attacker',
            charged(handed.outcomes), [...handed.detail, concession],
            [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS, ...HANDED_OVER_ASSUMPTIONS]);
        }
        const kept = facing(remaining, 'face the attack', settled);
        const mixed = [
          ...kept.outcomes.map(o => ({ ...o, p: o.p * (1 - pessimism) })),
          ...handed.outcomes.map(o => ({ ...o, p: o.p * pessimism })),
        ].filter(o => o.p > 0);
        return evaluationFrom(context, action, 'hand the assignment to the attacker',
          charged(mixed),
          [leaf('attacker uses the assignment', pessimism, {
            tunable: 'handedAssignmentPessimism',
            note: 'weight on the attacker\'s own choice of targets',
          }), ...kept.detail, ...handed.detail, concession],
          [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS, ...HANDED_OVER_ASSUMPTIONS]);
      }
      // Declining to cancel means taking the attack as it stands.
      const { outcomes, detail } = facing(remaining, 'face the attack', assignedTargets(context));
      return evaluationFrom(context, action, 'take the attack', outcomes, detail,
        [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS]);
    }

    case 'cancel-attack': {
      // The attack simply does not happen. What it costs is what the action
      // names — see `services/cancel-price`.
      const price = cancelAttackPrice(action, context.characterValue, tunables,
        id => nameOfInstance(context, id));
      return evaluationFrom(context, action, 'cancel the attack',
        [{ p: 1, label: 'the attack is cancelled before it is assigned', dtsd: -price.tsd }],
        price.parts,
        [...ASSUMPTIONS, 'a cancelling card is priced at the flat provisional card price']);
    }

    case 'cancel-by-tap': {
      // Priced as the whole cancel plan, not one cancel at a time. Assassin
      // (tw-8) allows up to two cancels, and the first already gives up the
      // kill MP, so "cancel two, face one" costs only one more tap than
      // "cancel one, face two" — a line the one-cancel pricing never saw, and
      // which lost to keeping the kill-MP chance (game my7rxgcv-4ujrim, seqs
      // 818, 823 and 827: the AI passed all three windows and Radagast was
      // wounded by the last strike). What is left is what is left *of the
      // assignment*: a creature that pre-assigns every strike to one
      // character is still pointed at that character after a cancel. A
      // cancelled attack is never defeated, so the kill MP goes with the
      // first cancel (`attackStillDefeatable` reads `anyAttackCanceled` for
      // the windows that follow).
      const fields = action as unknown as { characterId?: CardInstanceId; strikeCharacterId?: CardInstanceId };
      const tapperId = fields.characterId;
      const perAttack = combat.strikesPerAttack ?? 1;
      const tapperName = tapperId ? nameOfInstance(context, tapperId) : 'a companion';
      const priceOf = (id: CardInstanceId | undefined): { tsd: number; reason: string } =>
        id ? context.characterValue.tapCost(id) : { tsd: tunables.tapTempoCost, reason: 'unknown tapper — flat tempo' };
      // `tapCost` is flat for every companion that forfeits no influence attempt
      // or resource play, and the plan taps the same cheapest companions for
      // whichever candidate is chosen, so the candidates would tie and the pick
      // would be arbitrary. A hair of the *chosen* character's own strength
      // breaks the tie toward the one worth least untapped — a weak fighter
      // with little influence (Halbarad) over the one who supports the next
      // strike (Legolas, Beorn). Too small to overturn what `tapCost` found.
      const TIE_BREAK_TSD = 0.001;
      const chosenStats = tapperId ? context.view.self.characters[tapperId]?.effectiveStats : undefined;
      const tieBreak = chosenStats ? TIE_BREAK_TSD * (chosenStats.prowess + chosenStats.directInfluence) : 0;

      // The strikeCharacterId form (Carrion Feeders) stays a single cancel.
      let maxCancels = 1;
      let others: { id: CardInstanceId; tsd: number; reason: string }[] = [];
      if (tapperId && fields.strikeCharacterId === undefined) {
        const seen = new Set<CardInstanceId>([tapperId]);
        for (const offered of context.legalActions) {
          if (offered.type !== 'cancel-by-tap') continue;
          const other = offered as unknown as { characterId?: CardInstanceId; strikeCharacterId?: CardInstanceId };
          if (!other.characterId || other.strikeCharacterId !== undefined || seen.has(other.characterId)) continue;
          seen.add(other.characterId);
          others.push({ id: other.characterId, ...priceOf(other.characterId) });
        }
        others = others.sort((a, b) => a.tsd - b.tsd);
        const attacksToCome = Math.ceil(remaining / perAttack);
        maxCancels = Math.max(1, Math.min(combat.cancelByTapRemaining ?? 1, 1 + others.length, attacksToCome));
      }

      let best: { k: number; evaluation: Evaluation } | null = null;
      for (let k = 1; k <= maxCancels; k++) {
        const taps = [
          (() => {
            const own = priceOf(tapperId);
            return {
              id: tapperId, name: tapperName, tsd: own.tsd + (own.tsd > 0 ? tieBreak : 0),
              reason: own.tsd > 0 ? `${own.reason}; a hair more for the stronger fighter and influencer` : own.reason,
            };
          })(),
          ...others.slice(0, k - 1).map(o => ({ id: o.id, name: nameOfInstance(context, o.id), tsd: o.tsd, reason: o.reason })),
        ];
        const tapTotal = taps.reduce((sum, t) => sum + t.tsd, 0);
        const cancelledStrikes = k * perAttack;
        const { outcomes, detail } = facing(
          Math.max(0, remaining - cancelledStrikes), 'face what is left',
          assignedTargets(context).slice(cancelledStrikes), { defeatable: false });
        const evaluation = evaluationFrom(context, action,
          `tap ${tapperName} to cancel ${k} attack(s)`,
          outcomes.map(o => ({ ...o, dtsd: o.dtsd - tapTotal })),
          [
            ...detail,
            ...taps.map(t => leaf('tap cost', t.tsd, { unit: 'tsd', tunable: 'tapTempoCost', note: `${t.name} taps — ${t.reason}` })),
            leaf('cancels planned', k, {
              note: 'later cancels are taken in the next window, with the cheapest characters then offered',
            }),
            ...(context.killMp > 0 && context.stillDefeatable
              ? [leaf('kill MP forfeited', context.killTsd, { unit: 'tsd', note: 'a cancelled strike is never defeated, so the attack cannot be beaten' })]
              : []),
          ],
          [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS,
            'cancels beyond the first are assumed to be made with the cheapest characters still offered']);
        if (best === null || evaluation.utility > best.evaluation.utility) best = { k, evaluation };
      }
      return best ? best.evaluation : null;
    }

    case 'halve-strikes': {
      const reduced = reducedStrikeCount(context, action);
      if (reduced === null) return null;
      // The engine offers this only before any strike is assigned, so the
      // settled opening is empty; taking it from the same place as every other
      // branch is what keeps that true rather than assumed.
      const { outcomes, detail } = facing(
        reduced, 'face the reduced attack', assignedTargets(context).slice(0, reduced));
      const price = tunables.provisionalCardPrice;
      return evaluationFrom(context, action,
        `reduce the attack to ${reduced} strike(s)`,
        outcomes.map(o => ({ ...o, dtsd: o.dtsd - price })),
        [...detail, leaf('card price', price, { unit: 'tsd', tunable: 'provisionalCardPrice' })],
        [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS]);
    }

    case 'modify-attack': {
      // A weaker attack, bought with a card or a tap. Priced as facing the same
      // attack with the modifier applied, which is the comparison `pass` and
      // `assign-strike` already make — before this the type had no owner, and
      // the defence never used a Black Arrow or a Vanish in Sunlight! that the
      // human, in the recorded games, reached for first.
      const modification = attackModification(context, action);
      if (!modification) return null;
      const weakened: StrikeContext = {
        ...context,
        combat: {
          ...combat,
          strikeProwess: combat.strikeProwess + modification.prowess,
          creatureBody: combat.creatureBody === null ? null : combat.creatureBody + modification.body,
        },
      };
      const { outcomes, opening } = facingOutcomes(weakened, remaining, assignedTargets(context));
      return evaluationFrom(context, action,
        `weaken the attack with ${modification.name}`,
        outcomes.map(o => ({ ...o, dtsd: o.dtsd - modification.cost })),
        [
          leaf('prowess', modification.prowess, { note: `${combat.strikeProwess} → ${combat.strikeProwess + modification.prowess}` }),
          ...(modification.body !== 0 && combat.creatureBody !== null
            ? [leaf('body', modification.body, { note: `${combat.creatureBody} → ${combat.creatureBody + modification.body}` })]
            : []),
          ...opening.map((strike, i) => leaf(`strike ${i + 1} → ${strike.target.name}`, strike.need, {
            note: 'projected need on 2d6 against the weakened attack',
          })),
          leaf('what it costs', modification.cost, { unit: 'tsd', note: modification.costReason }),
        ],
        [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS,
          'a card with several modifier modes is priced at its weakest one — which mode the engine applies '
          + 'depends on conditions (another card in play) this does not read'],
      );
    }

    case 'play-short-event': {
      // A company-combat-boost event (The Dwarves Are upon You!): the same
      // attack, faced by a company whose matching characters fight at the
      // boosted prowess for the whole of it. Unowned, the event made the
      // assignment window uncovered and the decision fell back whole — the
      // agent cancelled the attack or simply assigned where the winning human
      // played the boost (game mvjum705-ua2jlu, six times across two games).
      const boost = companyBoostOf(context, action);
      if (!boost) return null;
      const boosted: StrikeContext = { ...context, view: boostedView(context.view, boost) };
      // `facing` closes over the unboosted context, so the sequence is resolved
      // here against the boosted one.
      const { outcomes, opening } = facingOutcomes(boosted, remaining, assignedTargets(boosted));
      const cost = context.tunables.provisionalCardPrice;
      return evaluationFrom(context, action, `play ${boost.name}`,
        outcomes.map(o => ({ ...o, dtsd: o.dtsd - cost })),
        [
          leaf('prowess', boost.prowess, { note: `for ${boost.boosted.length} of the company: ${boost.boosted.join(', ')}` }),
          ...opening.map((strike, i) => leaf(`strike ${i + 1} → ${strike.target.name}`, strike.need, {
            note: 'projected need on 2d6 with the boost',
          })),
          leaf('card price', cost, { unit: 'tsd', tunable: 'provisionalCardPrice', note: 'the event is spent' }),
        ],
        [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS,
          'a body modifier the event also gives the boosted characters is not modelled — the strike '
          + 'model reads printed body — so a boost that costs body is valued slightly high'],
      );
    }

    case 'assign-strike': {
      // Scored on the whole attack, because the alternative on the table is
      // `pass` — which is the whole attack. Pricing one strike against two
      // would make assigning look good for no reason but its smaller scope.
      const target = targetOfAction(context, action);
      if (!target) return null;
      const { outcomes, detail } = facing(
        remaining, 'face the attack', [...assignedTargets(context), target]);
      return evaluationFrom(context, action, `give this strike to ${target.name}`,
        outcomes, detail,
        [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS,
          ...(defenderIsAssigning(combat) ? KEPT_ASSUMPTIONS : [])]);
    }

    default:
      return null;
  }
}

/**
 * Score resolving one particular assigned strike next.
 *
 * Reached from `evaluate` *before* the current-strike branch, because at the
 * `choose-strike-order` step there is deliberately no current strike — picking
 * one is the decision. Handling it only in the strike-window switch meant the
 * module claimed the decision and then declined every candidate on it, 124
 * times in three self-play games, which reads in `coverage` exactly like an
 * action type nobody owns.
 *
 * Every candidate here is a strike that is going to happen; only the order
 * differs. Under the independence assumption the order genuinely does not
 * matter — the real value of ordering comes from the degradation that
 * assumption drops, which is why this is the weakest thing the module says.
 */
function evaluateStrikeOrder(action: GameAction, context: StrikeContext): Evaluation | null {
  const target = targetOfAction(context, action);
  if (!target) return null;
  const need = predictedNeed(target, context.cardPool, context.combat);
  const raw = strikeOutcomes(
    { need, tapMode: 'always', bestOfTwo: false, bodyPenalty: 0 },
    situationFor(context, target),
  );
  return evaluationFrom(context, action, `resolve ${target.name}'s strike next`,
    raw.map(outcome => ({
      p: outcome.p,
      label: `${target.name}: ${outcome.strike} / ${outcome.character}`,
      dtsd: priceProjectedOutcome(context, outcome, target),
    })),
    [
      leaf('facing', target.name),
      leaf('projected need on 2d6', need, { note: 'the engine publishes the exact target once the strike is reached' }),
    ],
    [...ASSUMPTIONS, ...ATTACK_ASSUMPTIONS,
      'ordering is scored per strike; with strikes priced independently the order does not change the total']);
}

/** The printed name of a character or ally in the defending company. */
function nameOfInstance(context: StrikeContext, instanceId: CardInstanceId): string {
  return strikeTargets(context.view, context.cardPool, context.combat)
    .find(t => t.instanceId === instanceId)?.name ?? (instanceId as string);
}

/**
 * The strike target an action names, if it is one of ours.
 *
 * `choose-strike-order` names the strike by its **index into
 * `strikeAssignments`**; its `characterId` is documented as "informational, for
 * UI display" and the engine frequently omits it. Reading only that optional
 * field made the module decline the ordering decision 124 times in three games
 * — the same shape of bug as `characters` reading `cardInstanceId` where the
 * action carries `characterInstanceId`, and just as invisible, because a
 * declining module looks exactly like an unowned action type.
 */
function targetOfAction(context: StrikeContext, action: GameAction): StrikeTarget | undefined {
  const record = action as unknown as { characterId?: CardInstanceId; strikeIndex?: number };
  const fromIndex = typeof record.strikeIndex === 'number'
    ? context.combat.strikeAssignments[record.strikeIndex]?.characterId
    : undefined;
  const characterId = fromIndex ?? record.characterId;
  if (!characterId) return undefined;
  return strikeTargets(context.view, context.cardPool, context.combat)
    .find(t => t.instanceId === characterId);
}

/** The fixed properties of a strike aimed at one target. */
function situationFor(context: StrikeContext, target: StrikeTarget): StrikeSituation {
  return {
    creatureBody: context.combat.creatureBody,
    detainment: context.combat.detainment,
    characterBody: bodyOfTarget(target, context.cardPool),
    alreadyWounded: target.status === CardStatus.Inverted,
    bodyCheckModifier: context.combat.bodyCheckModifier ?? 0,
  };
}

/** What a `modify-attack` action would do to the attack, and what it costs. */
interface AttackModification {
  readonly name: string;
  readonly prowess: number;
  readonly body: number;
  readonly cost: number;
  readonly costReason: string;
}

/** The `modify-attack` effect fields this reads; any other shape is declined. */
interface ModifyAttackFields {
  readonly type?: string;
  readonly fromHand?: boolean;
  readonly fromAltPermanentEvent?: boolean;
  readonly player?: string;
  readonly cost?: { readonly tap?: string };
  readonly prowessModifier?: number;
  readonly bodyModifier?: number;
  readonly prowessModifierExpr?: unknown;
  readonly discardIfBearerNot?: { readonly race?: readonly string[] };
}

/** Effect keys whose meaning this prices; an effect carrying any other is declined. */
const PRICED_MODIFY_KEYS = new Set([
  'type', 'fromHand', 'player', 'cost', 'prowessModifier', 'bodyModifier', 'when', 'discardIfBearerNot',
]);

/**
 * Read a defender's `modify-attack`: a card played from hand (Vanish in
 * Sunlight!) or an item tapped by its bearer (Black Arrow). Other shapes —
 * a Nazgûl permanent event tapped, an on-guard reveal, a modifier computed by
 * expression or one that also changes the strike count — are declined rather
 * than guessed at.
 */
function attackModification(context: StrikeContext, action: GameAction): AttackModification | null {
  const record = action as unknown as { cardInstanceId?: CardInstanceId; characterInstanceId?: CardInstanceId };
  if (!record.cardInstanceId) return null;
  const { view, cardPool, tunables } = context;
  const inHand = view.self.hand.find(c => c.instanceId === record.cardInstanceId);
  const bearer = record.characterInstanceId ? view.self.characters[record.characterInstanceId] : undefined;
  const item = bearer?.items.find(i => i.instanceId === record.cardInstanceId);
  const definitionId = inHand?.definitionId ?? item?.definitionId;
  if (!definitionId) return null;
  const def = cardPool[definitionId] as unknown as { name?: string; effects?: readonly ModifyAttackFields[] } | undefined;
  const fromHand = inHand !== undefined;
  const modes = (def?.effects ?? []).filter(e => e.type === 'modify-attack'
    && (fromHand ? e.fromHand === true : e.fromHand !== true && e.fromAltPermanentEvent !== true)
    && (e.player === undefined || e.player === 'defender'));
  if (modes.length === 0) return null;
  if (modes.some(e => Object.keys(e).some(key => !PRICED_MODIFY_KEYS.has(key)))) return null;
  // Several modes are gated by conditions this does not read (Vanish in
  // Sunlight! is -4 with Gates of Morning in play, -2 otherwise): the weakest.
  const mode = modes.reduce((weakest, e) =>
    Math.abs(e.prowessModifier ?? 0) < Math.abs(weakest.prowessModifier ?? 0) ? e : weakest);
  const prowess = mode.prowessModifier ?? 0;
  const body = mode.bodyModifier ?? 0;
  if (prowess >= 0 && body >= 0) return null;
  const name = def?.name ?? definitionId;

  if (fromHand) {
    return {
      name, prowess, body,
      cost: tunables.provisionalCardPrice,
      costReason: 'the card played from hand',
    };
  }
  // An item tapped: it untaps with its bearer next turn. Black Arrow is also
  // discarded when its bearer is not of a named race.
  const races = mode.discardIfBearerNot?.race;
  const bearerRace = bearer ? (cardPool[bearer.definitionId] as unknown as { race?: string } | undefined)?.race : undefined;
  const discarded = races !== undefined && (bearerRace === undefined || !races.includes(bearerRace));
  return {
    name, prowess, body,
    cost: tunables.tapTempoCost + (discarded ? tunables.provisionalCardPrice : 0),
    costReason: discarded
      ? 'the item taps, and is discarded because its bearer is not of the race it names'
      : 'the item taps until its bearer untaps',
  };
}

/** What paying a `cancel-strike` costs, and the name of the card that pays it. */
interface StrikeCanceller {
  readonly name: string;
  readonly cost: number;
  readonly costReason: string;
}

/**
 * Read the card a `cancel-strike` taps: an item or ally protecting its own
 * bearer (Shadow-cloak, Enruned Shield) or a company-mate tapping for another
 * (Fatty Bolger). A cancel paid with a corruption check instead of a tap (The
 * One Ring) is declined rather than priced as a tap.
 */
function strikeCancellerOf(context: StrikeContext, action: GameAction): StrikeCanceller | null {
  const cancellerId = (action as unknown as { cancellerInstanceId?: CardInstanceId }).cancellerInstanceId;
  if (!cancellerId) return null;
  const { view, cardPool, tunables } = context;
  const asCharacter = view.self.characters[cancellerId];
  const carried = asCharacter ? undefined : Object.values(view.self.characters)
    .flatMap(host => [...host.items, ...host.allies])
    .find(card => card.instanceId === cancellerId);
  const definitionId = asCharacter?.definitionId ?? carried?.definitionId;
  if (!definitionId) return null;
  const def = cardPool[definitionId] as unknown as { name?: string; effects?: readonly { type?: string; cost?: { tap?: string } }[] } | undefined;
  const effect = def?.effects?.find(e => e.type === 'cancel-strike');
  if (effect?.cost?.tap !== 'self') return null;
  const name = def?.name ?? definitionId;
  if (asCharacter) {
    const tap = context.characterValue.tapCost(cancellerId);
    return { name, cost: tap.tsd, costReason: `${name} taps — ${tap.reason}` };
  }
  return { name, cost: tunables.tapTempoCost, costReason: 'the card taps until its bearer untaps' };
}

/** A company-combat-boost short event this module can price, read off the hand card. */
interface CompanyBoost {
  readonly name: string;
  readonly prowess: number;
  /** Names of the characters it boosts, for the rationale. */
  readonly boosted: readonly string[];
  readonly ids: readonly CardInstanceId[];
}

/**
 * Read a `company-combat-boost` event in hand against the company in this
 * combat, or null when its shape is one this cannot price exactly.
 *
 * Which shapes those are is `services/company-boost`'s answer rather than this
 * module's, because `events` has to decline exactly the same set — see the
 * `claimsAction` gate on both modules. What is added here is the part that is
 * combat's own: which characters of the company being attacked the boost
 * reaches.
 */
function companyBoostOf(context: StrikeContext, action: GameAction): CompanyBoost | null {
  const { view, cardPool, combat } = context;
  const plain = plainCompanyBoostOf(view, cardPool, action);
  if (!plain) return null;
  const company = view.self.companies.find(c => c.id === combat.companyId);
  const ids = (company?.characters ?? []).filter(id => {
    const character = view.self.characters[id];
    const printed = cardPool[character?.definitionId as string] as unknown as { race?: string } | undefined;
    return character !== undefined && (plain.race === undefined || printed?.race === plain.race);
  });
  return {
    name: plain.name,
    prowess: plain.prowess,
    ids,
    boosted: ids.map(id => nameOfInstance(context, id)),
  };
}

/** The view with a boost's characters fighting at their boosted prowess. */
function boostedView(view: PlayerView, boost: CompanyBoost): PlayerView {
  const characters = { ...view.self.characters };
  for (const id of boost.ids) {
    const character = characters[id];
    characters[id] = {
      ...character,
      effectiveStats: { ...character.effectiveStats, prowess: character.effectiveStats.prowess + boost.prowess },
    };
  }
  return { ...view, self: { ...view.self, characters } };
}

/** An item on the struck character that boosts this one strike, as `tap-item-for-strike` names it. */
interface StrikeBooster {
  readonly name: string;
  /** The tap-to-fight need with the bonus applied, published by the engine. */
  readonly need: number;
  readonly prowessBonus: number;
  /** Added to the attacker's body for this strike's body check (negative helps). */
  readonly bodyModifier: number;
  readonly cost: number;
  readonly costReason: string;
}

/**
 * Read a `tap-item-for-strike` candidate: the item's `modify-attack`
 * (current-strike) effect and what using it spends — a tap until the bearer
 * untaps (Shield of Iron-bound Ash), or the card itself (Arrows Shorn of
 * Ebony), priced as `cancel-strike` and `play-strike-event` price theirs.
 */
function strikeBoosterOf(context: StrikeContext, action: GameAction): StrikeBooster | null {
  const fields = action as unknown as { cardInstanceId?: CardInstanceId; need?: number };
  if (!fields.cardInstanceId || typeof fields.need !== 'number') return null;
  const { view, cardPool, tunables } = context;
  const item = Object.values(view.self.characters)
    .flatMap(host => host.items)
    .find(card => card.instanceId === fields.cardInstanceId);
  const def = item ? cardPool[item.definitionId] as unknown as {
    name?: string;
    effects?: readonly {
      type?: string; scope?: string; prowessModifier?: number; bodyModifier?: number;
      cost?: { tap?: string; discard?: string };
    }[];
  } | undefined : undefined;
  const effect = def?.effects?.find(e => e.type === 'modify-attack' && e.scope === 'current-strike');
  if (!item || !effect) return null;
  const discarded = effect.cost?.discard === 'self';
  return {
    name: def?.name ?? item.definitionId,
    need: fields.need,
    prowessBonus: effect.prowessModifier ?? 0,
    bodyModifier: effect.bodyModifier ?? 0,
    cost: discarded ? tunables.provisionalCardPrice : tunables.tapTempoCost,
    costReason: discarded ? 'the item is discarded' : 'the item taps until its bearer untaps',
  };
}

/** Strikes the attack would be left with after a `halve-strikes` card. */
function reducedStrikeCount(context: StrikeContext, action: GameAction): number | null {
  const cardInstanceId = (action as unknown as { cardInstanceId?: CardInstanceId }).cardInstanceId;
  const card = cardInstanceId ? context.view.self.hand.find(c => c.instanceId === cardInstanceId) : undefined;
  const def = card ? context.cardPool[card.definitionId] : undefined;
  const effect = (def as unknown as { effects?: readonly { type: string; op?: string; value?: number; min?: number }[] } | undefined)
    ?.effects?.find(e => e.type === 'halve-strikes');
  if (!effect) return null;
  const total = context.combat.strikesTotal;
  // Mirrors `handleHalveStrikes`: halve and round up, or subtract to a floor.
  return effect.op === 'subtract'
    ? Math.max(effect.min ?? 1, total - (effect.value ?? 2))
    : Math.ceil(total / 2);
}

/**
 * The strike-window module. Claims a decision only when every candidate is one
 * of its own actions *and* the game is in a strike it is defending — combat is
 * a phase-independent sub-state, so phase alone would not identify it.
 */
export const combatModule: H2Module = {
  name: 'combat',
  ownedActionTypes: OWNED_ACTION_TYPES,

  claims(context: ModuleContext): boolean {
    // A context gate, not a coverage check: is this a combat we are
    // defending, in a sub-phase this module models? Whether the module covers
    // every candidate is the registry's question, not this one's.
    const combat = context.view.combat;
    if (!combat || !OWNED_COMBAT_PHASES.has(combat.phase)) return false;
    if (combat.defendingPlayerId !== context.view.self.id) return false;
    // And is the company under attack actually ours? Excess strikes are
    // assigned by the *attacking* player (CoE 3.iv), so this step is offered to
    // the hazard seat too — where every one of this module's prices has the
    // wrong sign, because harm to that company is what we are trying to cause.
    // Claiming it and then declining left the decision looking, in `coverage`,
    // exactly like an action type nobody owns.
    return context.view.self.companies.some(company => company.id === combat.companyId);
  },

  claimsAction(action: GameAction, context: ModuleContext): boolean {
    if (action.type !== 'play-short-event') return true;
    // `play-short-event` is shared with `events`, which declines this family
    // for the same reading (`services/company-boost`), so the split between
    // the two modules does not depend on which of them the registry lists
    // first. A boost is priced against the attack as a whole, so this module
    // takes it only in the window where the whole attack is still to come.
    const ctx = buildContext(context);
    if (!ctx || (ctx.combat.assignmentPhase === 'done' && ctx.hasCurrentStrike)) return false;
    return companyBoostOf(ctx, action) !== null;
  },

  evaluate(action: GameAction, context: ModuleContext): Evaluation | null {
    const ctx = buildContext(context);
    if (!ctx) return null;

    // Ordering is decided when no strike is current yet, so it is dispatched
    // ahead of that split rather than inside the strike window.
    if (action.type === 'choose-strike-order') return evaluateStrikeOrder(action, ctx);

    // The attack-level window (cancel the attack, cancel one strike by
    // tapping a companion, halve the strike count, or assign a strike to a
    // target) stays open until `assignmentPhase` reaches `'done'` — it does
    // not close the moment a strike gets a target. A multi-attack creature
    // that assigns every strike up front (e.g. Assassin, tw-8, which the
    // engine forces onto a single target) leaves `hasCurrentStrike` true
    // for the whole cancel-by-tap sub-phase, even though CRF 22 explicitly
    // allows tapping to cancel "even after a strike is assigned and after
    // facing another attack." Gating on `hasCurrentStrike` alone made every
    // such `cancel-by-tap` candidate fall through to the switch below,
    // where it is unowned and silently dropped — so the AI never weighed
    // cancelling against `support-strike`, which stays cheaper only because
    // the strike it leaves standing can still wound.
    if (ctx.combat.assignmentPhase !== 'done') return evaluateAttackWindow(action, ctx);
    if (!ctx.hasCurrentStrike) return evaluateAttackWindow(action, ctx);

    switch (action.type) {
      case 'resolve-strike': {
        const need = (action as unknown as { need?: number }).need;
        const tapToFight = (action as unknown as { tapToFight?: boolean }).tapToFight === true;
        if (typeof need !== 'number') return null;
        const tapMode: TapMode = tapToFight ? 'always' : 'tie-only';
        return evaluateOption(
          ctx,
          action,
          { need, tapMode, bestOfTwo: false, bodyPenalty: 0 },
          tapToFight ? 'tap to fight' : 'stay untapped',
          0,
          [leaf('tap mode', tapToFight ? 'taps on any non-wounding result' : 'stays untapped, at −3 prowess (CoE 3.iv.3)')],
        );
      }

      case 'play-strike-event': {
        const need = (action as unknown as { need?: number }).need;
        const cardInstanceId = (action as unknown as { cardInstanceId?: CardInstanceId }).cardInstanceId;
        if (typeof need !== 'number' || !cardInstanceId) return null;
        const modifier = strikeModifierOf(ctx, cardInstanceId);
        if (!modifier) return null;
        const tapMode: TapMode = modifier.dodge ? 'never' : 'always';
        return evaluateOption(
          ctx,
          action,
          { need, tapMode, bestOfTwo: modifier.reroll, bodyPenalty: modifier.bodyPenalty },
          modifier.dodge ? 'dodge the strike' : modifier.reroll ? 'reroll the strike' : 'play a strike event',
          // The card is spent whatever the dice say, so its price is charged
          // against every outcome rather than only the ones that go well.
          ctx.tunables.provisionalCardPrice,
          [leaf('card price', ctx.tunables.provisionalCardPrice, {
            unit: 'tsd',
            tunable: 'provisionalCardPrice',
            note: 'flat placeholder until the `hand` module prices cards (plan §3.5)',
          })],
          ['the spent card had no better use later — a flat price, not a shadow price'],
        );
      }

      case 'support-strike': {
        const need = bestResolveNeed(context);
        if (need === null) return null;
        const supporterId = (action as unknown as { supportingCharacterId?: CardInstanceId }).supportingCharacterId;
        // CoE 3.iv.4: each supporter taps for +1 prowess, which lowers the
        // target by one. The value of supporting is the improved strike minus
        // the supporter's tap — priced by the same character-value service as
        // every other tap in this module, so supporting with the company's
        // best influencer is not as cheap as supporting with a spare hand.
        const supporterTap = supporterId ? ctx.characterValue.tapCost(supporterId) : { tsd: ctx.tunables.tapTempoCost, reason: 'unknown supporter — flat tempo' };
        const supported: StrikeOption = { need: Math.max(2, need - 1), tapMode: 'always', bestOfTwo: false, bodyPenalty: 0 };
        return evaluateOption(
          ctx,
          action,
          supported,
          'tap a companion to support',
          supporterTap.tsd,
          [
            leaf('support bonus', 1, { note: 'CoE 3.iv.4 — +1 prowess, one lower on the die' }),
            leaf('supporter tapped', supporterId ? nameOfInstance(ctx, supporterId) : 'unknown', {
              tunable: 'tapTempoCost',
              note: `cannot tap again this site phase — ${supporterTap.reason}`,
            }),
          ],
          ['the supported strike is then faced by tapping to fight'],
        );
      }

      case 'tap-item-for-strike': {
        const booster = strikeBoosterOf(ctx, action);
        if (!booster) return null;
        // The item does not resolve the strike; it lowers the target of the
        // one that follows, which the bearer still faces either tapping to
        // fight or staying untapped at −3 — so the item is worth whichever of
        // those is better once the bonus is on. Unowned, the decision fell
        // back whole and the item was never used: strong players tapped
        // Shield of Iron-bound Ash on 8 strikes in ten rated games where the
        // agent faced the same strike bare.
        const plainUntapped = context.legalActions.find(a => a.type === 'resolve-strike'
          && (a as unknown as { tapToFight?: boolean }).tapToFight !== true) as unknown as { need?: number } | undefined;
        const boosted: StrikeContext = booster.bodyModifier === 0 || ctx.situation.creatureBody === null
          ? ctx
          : { ...ctx, situation: { ...ctx.situation, creatureBody: ctx.situation.creatureBody + booster.bodyModifier } };
        const extra = [
          leaf('item bonus', booster.prowessBonus, { note: `${booster.name}: +${booster.prowessBonus} prowess against this strike` }),
          ...(booster.bodyModifier !== 0
            ? [leaf('attacker body', booster.bodyModifier, { note: 'applies to the body check if the strike is defeated' })]
            : []),
          leaf('item spent', booster.cost, { unit: 'tsd', note: booster.costReason }),
        ];
        const options = [evaluateOption(boosted, action,
          { need: booster.need, tapMode: 'always', bestOfTwo: false, bodyPenalty: 0 },
          `use ${booster.name}, then tap to fight`, booster.cost, extra)];
        if (typeof plainUntapped?.need === 'number') {
          options.push(evaluateOption(boosted, action,
            { need: Math.max(2, plainUntapped.need - booster.prowessBonus), tapMode: 'tie-only', bestOfTwo: false, bodyPenalty: 0 },
            `use ${booster.name}, then stay untapped`, booster.cost, extra));
        }
        return options.reduce((best, option) => (option.utility > best.utility ? option : best));
      }

      case 'cancel-strike': {
        const canceller = strikeCancellerOf(ctx, action);
        if (!canceller) return null;
        // The strike simply does not resolve: the bearer is neither tapped nor
        // wounded, so the only cost is the tap that pays for it. Facing the
        // strike instead carries its whole distribution, which is what makes
        // the two comparable — before this the type had no owner, and the
        // defence faced a 12-prowess Barrow-wight untapped rather than tap the
        // Shadow-cloak its bearer carried (game mvdparjz-nnjb3o, turn 4).
        const forfeited = ctx.killMp > 0 && ctx.stillDefeatable;
        return evaluationFrom(ctx, action, `tap ${canceller.name} to cancel the strike`,
          [{ p: 1, label: 'the strike is cancelled', dtsd: -canceller.cost }],
          [
            leaf('tap cost', canceller.cost, { unit: 'tsd', note: canceller.costReason }),
            ...(forfeited
              ? [leaf('kill MP forfeited', ctx.killTsd, { unit: 'tsd', note: 'a cancelled strike is never defeated, so the attack cannot be beaten' })]
              : []),
          ],
          ASSUMPTIONS);
      }

      case 'pass':
        // Offered only when the strike's target has already left play, so the
        // strike is skipped: a certain, valueless action.
        return {
          action,
          module: 'combat',
          outcomes: [{ p: 1, label: 'the strike is skipped — its target has left play', dtsd: 0 }],
          expectedTsd: 0,
          sigmaTsd: 0,
          utility: 0,
          method: 'integrated',
          rationale: leaf('skip the strike', 0, { unit: 'tsd', note: 'no target remains' }),
          assumptions: ASSUMPTIONS,
        };

      default:
        return null;
    }
  },
};
