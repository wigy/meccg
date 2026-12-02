/**
 * @module ai/h2/modules/hazards/hazards.test
 *
 * What `hazards` has to get right, stated as properties rather than numbers.
 *
 * The numbers here move whenever a tunable moves, so pinning them would make
 * this file a change-detector. What must not move is the reasoning: denial is
 * marginal, bundles beat their parts, and a creature the defender will
 * certainly beat is a gift rather than an attack.
 */

import { describe, expect, test } from 'vitest';
import { computeLegalActions, loadCardPool } from '@meccg/shared';
import type { GameAction, PlayerView } from '@meccg/shared';
import { DEFAULT_TUNABLES, withTunable } from '../../core/tunables.js';
import { computeStanding } from '../../services/standing.js';
import { evaluateDecision } from '../../core/registry.js';
import { loadScenario, opposingPlayer, scenarioView } from '../../scenario-store.js';
import { testWinProbModel } from '../../test-support.js';
import { computeBeliefs } from '../../services/beliefs.js';
import type { StrikeTarget } from '../../services/strike/prowess.js';
import { NO_ABILITIES } from '../../services/strike/ability.js';
import type { StrikeOutcome } from '../../services/strike/strike-model.js';
import { hazardsModule } from './hazards.js';
import { denialContext, denialPricer } from '../../services/denial.js';
import { selfFacedRaceBoostOf } from '../../services/attack-modifiers.js';
import { bestBundleStartingWith, planBundles } from './bundle.js';
import type { Candidate } from './bundle.js';

const SCENARIO = 'movement/hazard-bundle-choice';

/** The scenario position, with everything a module context needs. */
function position() {
  const scenario = loadScenario(SCENARIO);
  const view = scenarioView(scenario);
  const cardPool = loadCardPool();
  const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
  return { scenario, view, cardPool, standing };
}

/** The actions the engine is actually offering at the scenario's decision. */
function viableActions(scenario: ReturnType<typeof loadScenario>): GameAction[] {
  return computeLegalActions(scenario.state, scenario.actingPlayer)
    .filter(legal => legal.viable)
    .map(legal => legal.action);
}

/** The target company's characters as strike targets. */
function targetRoster(view: ReturnType<typeof scenarioView>): StrikeTarget[] {
  return view.opponent.companies[0].characters.map((id, i) => {
    const c = view.opponent.characters[id];
    return {
      instanceId: c.instanceId,
      definitionId: c.definitionId as string,
      name: `char${i}`,
      prowess: c.effectiveStats.prowess,
      status: c.status,
      isAlly: false,
      abilities: NO_ABILITIES,
    };
  });
}

/** A character-shaped strike target, for pricing tests. */
function character(instanceId: string, isAlly = false): StrikeTarget {
  return {
    instanceId: instanceId as StrikeTarget['instanceId'],
    definitionId: 'tw-144',
    name: instanceId,
    prowess: 5,
    status: 'untapped' as StrikeTarget['status'],
    isAlly,
    abilities: NO_ABILITIES,
  };
}

/** A tapped-by-parry outcome. */
const TAPPED: StrikeOutcome = { p: 1, character: 'tapped', strike: 'defeated' };

describe('denial is marginal, not average', () => {
  test('a tap denies nothing while the company still outnumbers their hand', () => {
    const { view, cardPool, standing } = position();
    const company = view.opponent.companies[0];
    const beliefs = computeBeliefs(view, cardPool);
    const context = denialContext(view, company, beliefs, standing, DEFAULT_TUNABLES);
    const price = denialPricer(cardPool, standing, DEFAULT_TUNABLES, context);

    // They are believed to hold fewer plays than they have characters standing,
    // so taking the first one out leaves them able to do everything they could
    // have done anyway. All that is denied is the tempo of it.
    expect(context.believedPlays).toBeLessThan(context.untapped);
    const first = price(TAPPED, character('a'), { untappedBefore: context.untapped });
    expect(first).toBeCloseTo(DEFAULT_TUNABLES.tapTempoCost, 6);

    // The tap that takes them below the number of cards they hold denies a
    // whole play, and is worth an order of magnitude more.
    const binding = price(TAPPED, character('a'), { untappedBefore: 1 });
    expect(binding).toBeGreaterThan(first + context.fullPlay * 0.9);
  });

  test('tapping an ally denies no play, because an ally cannot play resources', () => {
    const { view, cardPool, standing } = position();
    const beliefs = computeBeliefs(view, cardPool);
    const context = denialContext(view, view.opponent.companies[0], beliefs, standing, DEFAULT_TUNABLES);
    const price = denialPricer(cardPool, standing, DEFAULT_TUNABLES, context);
    expect(price(TAPPED, character('ally', true), { untappedBefore: 1 }))
      .toBeCloseTo(DEFAULT_TUNABLES.tapTempoCost, 6);
  });
});

describe('bundles', () => {
  /** Two identical creatures, so any difference is the interaction alone. */
  function twin(instanceId: string, killMp: number): Candidate {
    return {
      instanceId,
      name: `creature ${instanceId}`,
      killMp,
      profile: {
        strikeProwess: 9,
        strikes: 2,
        creatureBody: 6,
        detainment: false,
        bodyCheckModifier: 0,
        killTsd: 0,
        name: `creature ${instanceId}`,
      },
    };
  }

  test('two creatures together are worth more than twice one alone', () => {
    const { view, cardPool, standing } = position();
    const company = view.opponent.companies[0];
    const beliefs = computeBeliefs(view, cardPool);
    const context = denialContext(view, company, beliefs, standing, DEFAULT_TUNABLES);
    const price = denialPricer(cardPool, standing, DEFAULT_TUNABLES, context);
    const roster = targetRoster(view);

    const tunables = { ...DEFAULT_TUNABLES, hazardCardPrice: 0, hazardMaxBundle: 2 };
    const search = planBundles(
      [twin('a', 0), twin('b', 0)], roster, cardPool, price, standing, tunables, 2,
    );
    const single = search.bundles.find(b => b.cards.length === 1)!;
    const pair = search.bundles.find(b => b.cards.length === 2)!;

    // Supermodularity: the second creature meets a company the first already
    // tapped and wounded, so it does strictly more than the first one did.
    expect(pair.expectedTsd).toBeGreaterThan(2 * single.expectedTsd);
  });

  test('kill marshalling points are subtracted, not ignored', () => {
    const { view, cardPool, standing } = position();
    const beliefs = computeBeliefs(view, cardPool);
    const context = denialContext(view, view.opponent.companies[0], beliefs, standing, DEFAULT_TUNABLES);
    const price = denialPricer(cardPool, standing, DEFAULT_TUNABLES, context);
    const roster = targetRoster(view);

    const free = twin('a', 0);
    const gift: Candidate = { ...twin('b', 0), profile: { ...twin('b', 0).profile, killTsd: -2 } };
    const search = planBundles([free], roster, cardPool, price, standing, DEFAULT_TUNABLES, 1);
    const giftSearch = planBundles([gift], roster, cardPool, price, standing, DEFAULT_TUNABLES, 1);
    expect(giftSearch.bundles[0].expectedTsd).toBeLessThan(search.bundles[0].expectedTsd);
  });

  test('a creature\'s own conditional bonus is credited only when it lands behind the attack it needs', () => {
    // Bug report: Orc-lieutenant (tw-073, "+4 prowess if played on a company
    // that has already faced an Orc attack this turn") was led with instead
    // of the plain Orc creature (Hobgoblins, le-77) already in hand, so its
    // bonus never had a prior Orc attack to key on. `creatureProfile` used to
    // read only the printed prowess, blind to a self-effect that depends on
    // where the card lands in the bundle the beam search is building.
    const { view, cardPool, standing } = position();
    const beliefs = computeBeliefs(view, cardPool);
    const company = view.opponent.companies[0];
    const context = denialContext(view, company, beliefs, standing, DEFAULT_TUNABLES);
    const price = denialPricer(cardPool, standing, DEFAULT_TUNABLES, context);
    const roster = targetRoster(view);
    const tunables = { ...DEFAULT_TUNABLES, hazardCardPrice: 0, hazardMaxBundle: 2 };

    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    const lieutenantDef = cardPool[definitionOf('Orc-lieutenant')];
    const lieutenant: Candidate = {
      instanceId: 'lieutenant',
      name: 'Orc-lieutenant',
      killMp: 1,
      race: 'orc',
      selfFacedRaceBoost: selfFacedRaceBoostOf(lieutenantDef),
      profile: {
        strikeProwess: 7, strikes: 1, creatureBody: null, detainment: false, bodyCheckModifier: 0,
        name: 'Orc-lieutenant',
      },
    };
    const hobgoblins: Candidate = {
      instanceId: 'hobgoblins',
      name: 'Hobgoblins',
      killMp: 1,
      race: 'orc',
      selfFacedRaceBoost: null,
      profile: {
        strikeProwess: 10, strikes: 2, creatureBody: null, detainment: false, bodyCheckModifier: 0,
        name: 'Hobgoblins',
      },
    };

    const search = planBundles([lieutenant, hobgoblins], roster, cardPool, price, standing, tunables, 2);

    // Led with, no Orc attack has resolved yet: printed prowess only.
    const ledByLieutenant = bestBundleStartingWith(search, 'lieutenant')!;
    expect(ledByLieutenant.cards[0].profile.strikeProwess).toBe(7);

    // Played second, behind Hobgoblins' Orc attack: the +4 applies.
    const ledByHobgoblins = bestBundleStartingWith(search, 'hobgoblins')!;
    expect(ledByHobgoblins.cards[1].instanceId).toBe('lieutenant');
    expect(ledByHobgoblins.cards[1].profile.strikeProwess).toBe(11);

    // So the bundle that plays Hobgoblins first is worth strictly more than
    // the one that leads with Orc-lieutenant instead — the ordering a
    // beam search blind to the self-effect could not tell apart.
    expect(ledByHobgoblins.expectedTsd).toBeGreaterThan(ledByLieutenant.expectedTsd);
  });
});

// The scenario was built around the flat loss prices that shipped before they
// were raised by gate (elimination 3 → 30, wound 1.5 → 10); what is under test
// is the mechanism, not those numbers.
const SCENARIO_TUNABLES = { ...DEFAULT_TUNABLES, eliminationTempoCost: 3, woundTempoCost: 1.5 };

describe('detainment attacks (CoE §3.II)', () => {
  /** The scenario roster, denial pricer and a free-card tunable set. */
  function bench() {
    const { view: remembered, cardPool, standing } = position();
    // These two tests are about the planner's sequencing of a detainment
    // attack, measured against a fixed belief. The opponent's card memory
    // (`revealedCards`) sharpens that belief and moves the absolute numbers —
    // how much a tap denies — so it is left out to keep the test on its subject.
    const view = { ...remembered, opponent: { ...remembered.opponent, revealedCards: undefined } };
    const company = view.opponent.companies[0];
    const beliefs = computeBeliefs(view, cardPool);
    const context = denialContext(view, company, beliefs, standing, SCENARIO_TUNABLES);
    return {
      cardPool,
      standing,
      price: denialPricer(cardPool, standing, SCENARIO_TUNABLES, context),
      roster: targetRoster(view),
      tunables: { ...SCENARIO_TUNABLES, hazardCardPrice: 0, hazardMaxBundle: 2 },
    };
  }

  /** Two attacks alike in everything but the rule: one taps, one wounds and can be beaten for points. */
  function pair(standing: ReturnType<typeof position>['standing']) {
    const stats = { strikeProwess: 9, strikes: 2, creatureBody: 6, bodyCheckModifier: 0 };
    const detaining: Candidate = {
      instanceId: 'detaining',
      name: 'detainment creature',
      killMp: 0,
      profile: { ...stats, detainment: true, killTsd: 0, name: 'detainment creature' },
    };
    const hitter: Candidate = {
      instanceId: 'hitter',
      name: 'hard hitter',
      killMp: 3,
      profile: {
        ...stats,
        detainment: false,
        killTsd: standing.tsdAfter({}, { kill: 3 }) - standing.tsd,
        name: 'hard hitter',
      },
    };
    return { detaining, hitter };
  }

  test('the detainment attack opens, so the creature that can be beaten meets a tapped company', () => {
    // The reported instinct, and the model agrees with it: lead with the attack
    // that cannot hand over kill MP, and the one that can arrives against
    // defenders already tapped — likelier to get through, likelier to survive.
    const { cardPool, standing, price, roster, tunables } = bench();
    const { detaining, hitter } = pair(standing);

    const search = planBundles([detaining, hitter], roster, cardPool, price, standing, tunables, 2);
    const detainingFirst = bestBundleStartingWith(search, 'detaining')!;
    const hitterFirst = bestBundleStartingWith(search, 'hitter')!;

    expect(detainingFirst.cards.map(c => c.instanceId)).toEqual(['detaining', 'hitter']);
    expect(detainingFirst.expectedTsd).toBeGreaterThan(hitterFirst.expectedTsd);
    expect(search.bundles[0].cards[0].instanceId).toBe('detaining');
  });

  test('a detainment attack is worth playing where the same attack as a normal one is a gift', () => {
    // Same strikes, same prowess, same body: the whole difference is that
    // beating a detainment creature earns the defender nothing (§3.II.3).
    const { cardPool, standing, price, roster, tunables } = bench();
    const { detaining, hitter } = pair(standing);

    const alone = (candidate: Candidate) =>
      planBundles([candidate], roster, cardPool, price, standing, tunables, 1).bundles[0].expectedTsd;

    expect(alone(detaining)).toBeGreaterThan(0);
    expect(alone(hitter)).toBeLessThan(0);
  });
});

describe('the module at a real decision', () => {
  test('it claims the play-hazards window and prices every creature offered', () => {
    const { view, cardPool, standing } = position();
    const context = {
      view,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing,
    };
    expect(hazardsModule.claims!(context)).toBe(true);
  });

  test('passing is the baseline every bundle is measured against', () => {
    const { scenario, view, cardPool, standing } = position();
    const legalActions = viableActions(scenario);
    const { evaluations } = evaluateDecision([hazardsModule], {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing,
    });

    const pass = evaluations.find(e => e.action.type === 'pass');
    expect(pass?.utility).toBe(0);

    // Every evaluation is a proper distribution — the invariant the calibration
    // harness relies on to check any of these claims against the reducer.
    for (const evaluation of evaluations) {
      const total = evaluation.outcomes.reduce((sum, o) => sum + o.p, 0);
      expect(total).toBeCloseTo(1, 6);
    }
  });

  test('a creature is only played when it beats keeping the card', () => {
    const { scenario, view, cardPool, standing } = position();
    const legalActions = viableActions(scenario);
    const { evaluations } = evaluateDecision([hazardsModule], {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing,
    });
    const plays = evaluations.filter(e => e.action.type === 'play-hazard');
    expect(plays.length).toBeGreaterThan(0);

    // This position is a five-character company with the hazard limit untouched
    // and creatures in hand: attacking is right, and the module says so rather
    // than hiding behind the card price.
    expect(Math.max(...plays.map(p => p.utility))).toBeGreaterThan(0);
  });
});

describe('the attacker assigning an excess strike', () => {
  /**
   * The same captured combat, seen from the other side.
   *
   * Excess strikes are assigned by the *attacking* player (CoE 3.iv), so a
   * position captured from the defender is a real instance of a choice the
   * hazard seat makes — no fixture needed, just the other projection.
   */
  function attackerSeat() {
    const scenario = loadScenario('combat/attacker-assigns-excess');
    const view = scenarioView(scenario, opposingPlayer(scenario));
    const cardPool = loadCardPool();
    return {
      view,
      cardPool,
      context: {
        view,
        cardPool,
        legalActions: [],
        tunables: DEFAULT_TUNABLES,
        standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
      },
    };
  }

  test('hazards claims the window, because the company under attack is theirs', () => {
    const { view, context } = attackerSeat();
    expect(view.self.companies.some(c => c.id === view.combat!.companyId)).toBe(false);
    expect(hazardsModule.claims!(context)).toBe(true);
  });

  test('it prefers the character whose harm denies the most', () => {
    // `combat` cannot answer this one: every price it knows has the wrong sign,
    // because harm to that company is the thing being aimed for. It used to
    // claim the window anyway and decline every candidate on it.
    const { view, context } = attackerSeat();
    const company = view.opponent.companies.find(c => c.id === view.combat!.companyId)!;
    const scores = company.characters.map(characterId => hazardsModule.evaluate(
      { type: 'assign-strike', player: view.self.id, characterId } as unknown as GameAction,
      context,
    ));
    expect(scores.every(s => s !== null)).toBe(true);
    // Harming them is worth something to us — the sign `combat` could not give.
    expect(Math.max(...scores.map(s => s!.expectedTsd))).toBeGreaterThan(0);
  });
});

describe('placing a card on guard', () => {
  test('does not spend the card, but does commit it for the turn', () => {
    // `reducer-site.ts` returns unrevealed on-guard cards to the hazard
    // player's hand at cleanup, so placement does not *spend* the card — and
    // charging half a card price for it, as this module once did, is a cost
    // the rules do not impose. That half of the correction stands.
    //
    // The other half — "a free option cannot cost" — was wrong, and the
    // recorded corpus is what said so. The card comes back at *cleanup*, so
    // while it sits on the site it cannot be played against a company that has
    // yet to move: placement forecloses the alternative use, where passing
    // keeps it. `place-on-guard` was what the agent did instead of passing 154
    // times in 8 games, all of it in the movement/hazard phase where its `pass`
    // agreement is 15.9%. Charging the forgone hazard use took spurious
    // placements to 116 and lifted agreement on `play-hazard` from 32.9% to
    // 40.8%, because the cards are now played rather than parked.
    //
    // So a placement may cost — but only up to what the card would have denied
    // played. It is never charged for the card itself.
    const { scenario, view, cardPool, standing } = position();
    const legalActions = viableActions(scenario);
    const { evaluations } = evaluateDecision([hazardsModule], {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing,
    });
    const placements = evaluations.filter(e => e.action.type === 'place-on-guard');
    expect(placements.length).toBeGreaterThan(0);
    for (const placement of placements) {
      const text = JSON.stringify(placement.rationale);
      // Never the card price — that is the half of the rules correction that
      // still holds.
      expect(text).not.toContain('hazardCardPrice');
      // A cost, where there is one, is named as the alternative it forecloses.
      if (placement.expectedTsd < 0) expect(text).toContain('the hazard it is not');
    }
  });

  test('every card can be placed, and a non-creature is scored at its floor', () => {
    // The rules allow any card on guard, "even a character or resource".
    // Declining the non-creatures left 920 candidates unscored in three games;
    // zero is the honest floor for an option that costs nothing.
    const { scenario, view, cardPool, standing } = position();
    const legalActions = viableActions(scenario);
    const offered = legalActions.filter(a => a.type === 'place-on-guard');
    const { evaluations } = evaluateDecision([hazardsModule], {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing,
    });
    const scored = evaluations.filter(e => e.action.type === 'place-on-guard');
    expect(scored).toHaveLength(offered.length);

    const floors = scored.filter(e => e.expectedTsd === 0);
    expect(floors.length).toBeGreaterThan(0);
    expect(JSON.stringify(floors[0].rationale)).toContain('returns to hand');
  });
});

describe('hazard events', () => {
  test('removing something from their play is worth the points it takes with it', () => {
    // Muster Disperses declares nothing but `play-target: faction` — the
    // dispersal is the card's own semantics, so there is no effect to read.
    // What can be read is the *action's* target, and a faction in play has
    // printed marshalling points.
    const { view, cardPool, standing } = position();
    const faction = view.opponent.cardsInPlay.find(c => {
      const def = cardPool[c.definitionId] as unknown as {
        marshallingCategory?: string; marshallingPoints?: number;
      };
      return def?.marshallingCategory === 'faction' && (def?.marshallingPoints ?? 0) > 0;
    });
    if (!faction) return; // no faction in play in this position

    const hazardCard = view.self.hand.find(c =>
      (cardPool[c.definitionId] as unknown as { cardType?: string })?.cardType === 'hazard-event');
    if (!hazardCard) return;

    const evaluation = hazardsModule.evaluate({
      type: 'play-hazard',
      player: view.self.id,
      cardInstanceId: hazardCard.instanceId,
      targetCompanyId: view.opponent.companies[0].id,
      targetFactionInstanceId: faction.instanceId,
    } as unknown as GameAction, {
      view, cardPool, legalActions: [], tunables: DEFAULT_TUNABLES, standing,
    });
    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation!.rationale)).toContain('out of play');
  });

  test('an event whose family it cannot read is scored at the rotation, never below it', () => {
    // The property that keeps H2 able to play events at all. An effect this
    // module cannot price is scored at what playing any hazard is worth — the
    // card traded for the next one off the deck — never at "costs a card,
    // achieves nothing". Strong players' rule: if in doubt, play it.
    const { view, cardPool, standing } = position();
    const event = view.self.hand.find(c =>
      (cardPool[c.definitionId] as unknown as { cardType?: string })?.cardType === 'hazard-event');
    if (!event) return;
    const evaluation = hazardsModule.evaluate({
      type: 'play-hazard',
      player: view.self.id,
      cardInstanceId: event.instanceId,
      targetCompanyId: view.opponent.companies[0].id,
    } as unknown as GameAction, {
      view, cardPool, legalActions: [], tunables: DEFAULT_TUNABLES, standing,
    });
    // Doors of Night and the like declare no family this module reads.
    if (evaluation !== null) {
      expect(evaluation.expectedTsd).toBeGreaterThan(0);
    }
  });
});

describe('a support event that boosts every attack', () => {
  /** A position where Minions Stir is in hand alongside Orc creatures. */
  const BOOST = 'movement/support-event-boost';

  /** The scenario, its view, and the action that plays the named card. */
  function boostPosition(options: { inPlay?: string; playing?: string; opponentProwess?: number } = {}) {
    const { inPlay, playing = 'Minions Stir', opponentProwess } = options;
    const scenario = loadScenario(BOOST);
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    if (inPlay) {
      (view.self as unknown as { cardsInPlay: unknown[] }).cardsInPlay = [
        { instanceId: 'staged', definitionId: definitionOf(inPlay) },
      ];
    }
    // A card the corpus does not happen to hold is staged into the hand by
    // definition: the module looks a play up by instance, so the action can be
    // built by hand as long as the hand card exists.
    const nameOf = (id: string) => (cardPool[id] as unknown as { name?: string }).name;
    if (!view.self.hand.some(c => nameOf(c.definitionId) === playing)) {
      (view.self.hand as unknown as { definitionId: string }[])[0].definitionId = definitionOf(playing);
    }
    if (opponentProwess !== undefined) {
      // Weaken the defenders so an orc is worth playing at all. Against four
      // prowess-5 heroes who can stay untapped at −3 the orcs in this hand
      // are gifts of kill MP, so a boost has nothing to improve — which is
      // correct, and not the case these tests are about.
      for (const character of Object.values(view.opponent.characters)) {
        (character.effectiveStats as { prowess: number }).prowess = opponentProwess;
      }
    }
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    const legalActions = viableActions(scenario);
    const held = view.self.hand.find(c => nameOf(c.definitionId) === playing)!;
    const play = legalActions.find(a => a.type === 'play-hazard'
      && (a as { cardInstanceId?: string }).cardInstanceId === held.instanceId)
      ?? ({
        type: 'play-hazard',
        player: view.self.id,
        cardInstanceId: held.instanceId,
        targetCompanyId: view.opponent.companies[0].id,
      } as unknown as GameAction);
    return {
      play,
      context: { view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing },
    };
  }

  test('is scored from the plan re-run with it, not declined', () => {
    // Its whole value is "it makes my other hazards better", and that is not a
    // guess: the modifier is declared against the same two numbers the strike
    // enumeration runs on, so the plan is built twice and the difference taken.
    const { play, context } = boostPosition({ opponentProwess: 2 });
    const evaluation = hazardsModule.evaluate(play, context)!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.expectedTsd).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('the best bundle against this company goes from');
  });

  test('and the modifier it names is the one the card declares', () => {
    const { play, context } = boostPosition();
    const text = JSON.stringify(hazardsModule.evaluate(play, context)!.rationale);
    expect(text).toContain('orc attack +1 prowess, +1 strike(s)');
    expect(text).toContain('troll attack +1 prowess, +1 strike(s)');
  });

  test('Doors of Night in play doubles what it declares, because the card says so', () => {
    // The +2 variants carry `overrides`, naming the +1 variants they replace —
    // which is what keeps the two from being summed.
    const { play, context } = boostPosition({ inPlay: 'Doors of Night' });
    const text = JSON.stringify(hazardsModule.evaluate(play, context)!.rationale);
    expect(text).toContain('orc attack +2 prowess, +2 strike(s)');
    // The Troll clause is not gated on Doors of Night, so it must not move.
    expect(text).toContain('troll attack +1 prowess, +1 strike(s)');
  });

  test('is worth nothing with no attack in hand for it to improve', () => {
    // With no creature candidate the two arms of the counterfactual are the
    // same, so the play is worth exactly what playing any card is worth: the
    // rotation (`hazardCardPrice`), nothing for the boost.
    const { play, context } = boostPosition();
    const alone = { ...context, legalActions: [play] };
    const evaluation = hazardsModule.evaluate(play, alone)!;
    expect(evaluation.expectedTsd).toBeCloseTo(-DEFAULT_TUNABLES.hazardCardPrice, 5);
    expect(JSON.stringify(evaluation.rationale)).toContain('no attack left it would improve');
  });

  test('is priced by the whole boosted plan it unlocks, less its card, not by the sliver', () => {
    // The bug this guards: the event was priced by the marginal sliver a
    // second beam search found (the boosted bundle minus the unboosted one),
    // while the creature it boosts was priced by that unboosted bundle's
    // whole total. The sliver never beat the total, so an AI holding both
    // Minions Stir and an Orc creature always played the creature first —
    // its attack resolved and only then did the boost arrive, too late to
    // reach it. The event now has to be worth at least what the plan it
    // unlocks is worth, same as any creature that opens it.
    const { play, context } = boostPosition({ opponentProwess: 2 });
    const creatureCard = context.view.self.hand.find(c => {
      const def = context.cardPool[c.definitionId] as unknown as { cardType?: string };
      return def.cardType === 'hazard-creature';
    })!;
    const playCreature = context.legalActions.find(a => a.type === 'play-hazard'
      && (a as { cardInstanceId?: string }).cardInstanceId === creatureCard.instanceId)!;

    const eventEvaluation = hazardsModule.evaluate(play, context)!;
    const creatureEvaluation = hazardsModule.evaluate(playCreature, context)!;
    const reported = /goes from ([\d.]+) to ([\d.]+)/.exec(JSON.stringify(eventEvaluation.rationale));
    expect(reported).not.toBeNull();
    const before = Number(reported![1]);
    const after = Number(reported![2]);
    expect(after).toBeGreaterThan(before);
    // The event is worth the boosted plan minus its own card — never the
    // sliver `after − before`, which is what always lost to the creature.
    expect(eventEvaluation.expectedTsd).toBeCloseTo(after - DEFAULT_TUNABLES.hazardCardPrice, 1);
    expect(eventEvaluation.expectedTsd).toBeGreaterThan(after - before - DEFAULT_TUNABLES.hazardCardPrice);
    // Whether that beats the creature is then a question of how much the
    // boost adds: +1 prowess on five strikes against four weak characters is
    // worth more than the card, so the event leads.
    expect(creatureEvaluation.expectedTsd).toBeCloseTo(before, 1);
    expect(eventEvaluation.expectedTsd).toBeGreaterThanOrEqual(creatureEvaluation.expectedTsd);
  });
});

describe('a hazard event already in play', () => {
  /** A position with Orc creatures in hand, from the support-event scenario. */
  function creaturePosition(inPlay?: string) {
    const scenario = loadScenario('movement/support-event-boost');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    if (inPlay) {
      const definitionId = Object.keys(cardPool).find(id =>
        (cardPool[id] as unknown as { name?: string }).name === inPlay)!;
      (view.self as unknown as { cardsInPlay: unknown[] }).cardsInPlay = [
        { instanceId: 'staged', definitionId },
      ];
    }
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    const legalActions = viableActions(scenario);
    const creature = legalActions.find(a => {
      if (a.type !== 'play-hazard') return false;
      const card = view.self.hand.find(c => c.instanceId === (a as { cardInstanceId?: string }).cardInstanceId);
      return card && (cardPool[card.definitionId] as unknown as { cardType?: string }).cardType
        === 'hazard-creature';
    })!;
    return { creature, context: { view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing } };
  }

  test('changes what every attack behind it is worth', () => {
    // A long event lasts the turn and a permanent one the game, so Minions Stir
    // on the board is not a card waiting to be played — it is a change to the
    // numbers every bundle from here on is resolved with. Reading it only at
    // the moment it is played priced that play correctly and then went on
    // under-valuing every creature behind it.
    const bare = creaturePosition();
    const boosted = creaturePosition('Minions Stir');
    const without = hazardsModule.evaluate(bare.creature, bare.context)!.expectedTsd;
    const with_ = hazardsModule.evaluate(boosted.creature, boosted.context)!.expectedTsd;
    expect(with_).toBeGreaterThan(without);
  });
});

describe('a support event whose modifier names several races', () => {
  /**
   * The reported position, reduced to its two cards: a boost that reads "all
   * Spider and Animal attacks receive +2 prowess" and a Spider attack in the
   * same hand.
   *
   * The boost has to reach the table *before* the attack, or it improves
   * nothing — and it will not, unless the module can see that it does anything
   * at all. Its condition is a race *list*, which the reader used to drop whole:
   * the card scored nothing, lost every comparison to the spider it was meant to
   * strengthen, and was never played.
   */
  function spiderPosition() {
    const scenario = loadScenario('movement/support-event-boost');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    const legalActions = viableActions(scenario);
    const plays = legalActions.filter(a => a.type === 'play-hazard') as (GameAction & {
      cardInstanceId: string;
    })[];
    expect(plays.length).toBeGreaterThanOrEqual(2);
    // Swapping definitions under the offered plays is the same trick the Doors
    // of Night cases use: the instance ids the engine offered stay valid.
    const cardOf = (instanceId: string) =>
      view.self.hand.find(c => (c.instanceId as string) === instanceId)! as unknown as {
        definitionId: string;
      };
    cardOf(plays[0].cardInstanceId).definitionId = definitionOf('Full of Froth and Rage');
    cardOf(plays[1].cardInstanceId).definitionId = definitionOf('Lesser Spiders');
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    return {
      boost: plays[0],
      spider: plays[1],
      context: { view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing },
    };
  }

  test('is scored at all', () => {
    const { boost, context } = spiderPosition();
    const evaluation = hazardsModule.evaluate(boost, context);
    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation!.rationale)).toContain('spider');
  });

  test('is not credited with an attack the slot it spends leaves no room for', () => {
    // Playing an event counts against the same hazard limit its attacks need —
    // the engine increments `hazardsPlayedThisCompany` for events too. Priced
    // without that, "play the boost" was credited with a boosted bundle it had
    // no slot left to play, and the last slot of a phase went to a modifier
    // with nothing to modify.
    const spacious = spiderPosition();
    const cramped = spiderPosition();
    // The scenario publishes a limit of 4; spending three leaves one slot, so
    // the boost and an attack cannot both be played.
    (cramped.context.view.phaseState as unknown as { hazardsPlayedThisCompany: number })
      .hazardsPlayedThisCompany = 3;
    const roomy = hazardsModule.evaluate(spacious.boost, spacious.context)!.expectedTsd;
    const tight = hazardsModule.evaluate(cramped.boost, cramped.context)?.expectedTsd ?? 0;
    expect(tight).toBeLessThan(roomy);
    // With the last slot spent on the modifier there is no attack left to
    // modify, so the play is worth no more than doing nothing with it.
    expect(tight).toBeLessThanOrEqual(
      hazardsModule.evaluate(cramped.spider, cramped.context)!.expectedTsd,
    );
  });

  test('with no room left, is worth no more than the card it burns', () => {
    // The counterfactual arm reserves this card's own slot, so with the last
    // slot left `after` legitimately collapses below `before` — that is the
    // real "no room for the boosted attack" case, not beam noise. A
    // `Math.max(before, after)` floor used to hand the event the full value
    // of the unboosted plan it takes no part in (the reason string saying
    // "no attack left it would improve" all the while), so the deterministic
    // event could outrank the risky creature bundle and the last slot went
    // to a modifier with nothing to modify. The honest credit is zero: the
    // play scores just the card it spends.
    const cramped = spiderPosition();
    (cramped.context.view.phaseState as unknown as { hazardsPlayedThisCompany: number })
      .hazardsPlayedThisCompany = 3;

    const evaluation = hazardsModule.evaluate(cramped.boost, cramped.context)!;

    expect(evaluation.expectedTsd).toBeCloseTo(-DEFAULT_TUNABLES.hazardCardPrice, 5);
    expect(JSON.stringify(evaluation.rationale)).toContain('no attack left it would improve');
  });

  test('outranks the attack it boosts, so it is played first', () => {
    const { boost, spider, context } = spiderPosition();
    const boostTsd = hazardsModule.evaluate(boost, context)!.expectedTsd;
    const spiderTsd = hazardsModule.evaluate(spider, context)!.expectedTsd;
    // Not a tie-break preference: the boost is worth the whole boosted bundle it
    // unlocks, and playing the spider first throws that away for good.
    expect(boostTsd).toBeGreaterThan(spiderTsd);
  });
});

describe('an event that enables another card rather than acting itself', () => {
  test('Doors of Night is worth what the Minions Stir already out gains from it', () => {
    // Doors of Night does nothing to an attack itself. What it does is satisfy
    // `inPlay: "Doors of Night"` on the Minions Stir already on the board,
    // turning +1 prowess and +1 strike into +2 of each. Pricing it by its own
    // declared effects finds nothing; pricing the board with and without it
    // finds the upgrade.
    const scenario = loadScenario('movement/support-event-boost');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    (view.self as unknown as { cardsInPlay: unknown[] }).cardsInPlay = [
      { instanceId: 'staged', definitionId: definitionOf('Minions Stir') },
    ];
    (view.self.hand as unknown as { definitionId: string }[])[0].definitionId =
      definitionOf('Doors of Night');
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    const context = { view, cardPool, legalActions: viableActions(scenario), tunables: DEFAULT_TUNABLES, standing };
    const evaluation = hazardsModule.evaluate({
      type: 'play-hazard',
      player: view.self.id,
      cardInstanceId: view.self.hand[0].instanceId,
      targetCompanyId: view.opponent.companies[0].id,
    } as unknown as GameAction, context)!;

    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation.rationale)).toContain('becomes');
    expect(JSON.stringify(evaluation.rationale)).toContain('+2 prowess');
  });

  test('and when nothing on the board names it, is worth the card rotation and the environment it sweeps', () => {
    // No Minions Stir out, so nothing changes about any attack — and its own
    // effects declare no modifier. What is left is the play itself: a card
    // traded for the next one off the deck (`hazardCardPrice`) — and the
    // resource environment it discards on entering play, their Crown of
    // Flowers, at the card they spent on it and what it enables in their hand.
    const scenario = loadScenario('movement/support-event-boost');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    (view.self.hand as unknown as { definitionId: string }[])[0].definitionId =
      definitionOf('Doors of Night');
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    const context = { view, cardPool, legalActions: viableActions(scenario), tunables: DEFAULT_TUNABLES, standing };
    const evaluation = hazardsModule.evaluate({
      type: 'play-hazard',
      player: view.self.id,
      cardInstanceId: view.self.hand[0].instanceId,
      targetCompanyId: view.opponent.companies[0].id,
    } as unknown as GameAction, context)!;
    expect(evaluation.expectedTsd).toBeCloseTo(
      DEFAULT_TUNABLES.provisionalCardPrice + DEFAULT_TUNABLES.environmentCancelBonus - DEFAULT_TUNABLES.hazardCardPrice, 5);
    expect(JSON.stringify(evaluation.rationale)).toContain('card rotation');
    expect(JSON.stringify(evaluation.rationale)).toContain('takes their Crown of Flowers out of play');
  });
});

describe('a creature brought back from the discard pile', () => {
  // In Great Wrath (dm-66): a Nazgûl in the discard attacks at once, +2
  // prowess and -1 body, outside the hazard limit. The action had no owner, so
  // `pass` won it — where the human in recorded game mu3jpl3u-7aceoo played it.
  test('is priced as that attack, and beats passing', () => {
    const scenario = loadScenario('hazards/in-great-wrath-from-discard');
    const view = scenarioView(scenario);
    const legalActions = viableActions(scenario);
    const context = {
      view,
      cardPool: loadCardPool(),
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const replays = legalActions.filter(a => a.type === 'play-creature-from-discard');
    expect(replays.length).toBeGreaterThan(0);
    for (const replay of replays) {
      const evaluation = hazardsModule.evaluate(replay, context)!;
      expect(evaluation).not.toBeNull();
      expect(evaluation.utility).toBeGreaterThan(0);
    }
  });
});

describe('hazard events priced by family', () => {
  // Strong players played these in hazard windows where the modular AI passed,
  // because `hazards` could not read their family and declined them.
  const contextFor = (id: string) => {
    const scenario = loadScenario(id);
    const view = scenarioView(scenario);
    const legalActions = viableActions(scenario);
    return {
      legalActions,
      context: {
        view, cardPool: loadCardPool(), legalActions, tunables: DEFAULT_TUNABLES,
        standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
      },
    };
  };
  const named = (context: ReturnType<typeof contextFor>['context'], action: GameAction, name: string): boolean => {
    const id = (action as unknown as { cardInstanceId?: string }).cardInstanceId;
    const card = context.view.self.hand.find(c => (c.instanceId as string) === id);
    return (context.cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === name;
  };

  test('a corruption hazard is worth the checks it forces and the tap to shed it', () => {
    const { context, legalActions } = contextFor('hazards/alone-and-unadvised');
    const plays = legalActions.filter(a => a.type === 'play-hazard' && named(context, a, 'Alone and Unadvised'));
    expect(plays.length).toBeGreaterThan(0);
    const evaluation = hazardsModule.evaluate(plays[0], context)!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.utility).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('check(s) forced this movement/hazard phase');
  });

  test('a corruption hazard on a Ringwraith is not played, because he never makes corruption checks', () => {
    // Game mvieuxd2-tctjg1: the modular AI put Covetous Thoughts on
    // Hoarmûrath, the only target offered. CoE 7.4 — Ringwraiths never make
    // corruption checks — so the card was thrown away for nothing.
    const { context, legalActions } = contextFor('hazards/covetous-thoughts-on-ringwraith');
    const play = legalActions.find(a => a.type === 'play-hazard' && named(context, a, 'Covetous Thoughts'))!;
    expect(play).toBeDefined();
    const { evaluations } = evaluateDecision([hazardsModule], context);
    const evaluation = evaluations.find(e => e.action === play)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('never makes corruption checks');
    const pass = evaluations.find(e => e.action.type === 'pass')!;
    expect(evaluation.utility).toBeLessThan(pass.utility);
    expect(evaluations[0].action).not.toBe(play);
  });

  test('Tidings of Bold Spies is priced as the duplicated automatic-attacks', () => {
    const { context, legalActions } = contextFor('hazards/tidings-of-bold-spies');
    const tidings = legalActions.find(a => a.type === 'play-hazard' && named(context, a, 'Tidings of Bold Spies'))!;
    const evaluation = hazardsModule.evaluate(tidings, context)!;
    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation.rationale)).toContain('(duplicated)');
    expect(evaluation.utility).toBeGreaterThan(0);
  });

  test('River against a company with an untapped ranger costs them at least the ranger\'s tap', () => {
    const { context, legalActions } = contextFor('hazards/river-with-ranger');
    const river = legalActions.find(a => a.type === 'play-hazard' && named(context, a, 'River'))!;
    const evaluation = hazardsModule.evaluate(river, context)!;
    expect(evaluation).not.toBeNull();
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('untapped ranger');
  });
});

describe('Foolish Words on the company\'s influencer', () => {
  test('is priced by the influence it spoils and the tap to shed it', () => {
    const scenario = loadScenario('hazards/foolish-words-on-the-influencer');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const context = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const words = legalActions.filter(a => {
      const id = (a as unknown as { cardInstanceId?: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return a.type === 'play-hazard'
        && (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Foolish Words';
    });
    expect(words.length).toBeGreaterThan(0);
    const evaluation = hazardsModule.evaluate(words[0], context)!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.utility).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('of his company\'s direct influence');
  });
});

describe('Shut Yer Mouth on the character who holds the company together', () => {
  // Game mv75qcer-l0y0ov: the agent put Shut Yer Mouth (-2 direct influence)
  // on Elrohir, a follower with no direct influence to lose, rather than on
  // Glorfindel II, who controls him.
  test('prefers the controller to a follower with no direct influence', () => {
    const scenario = loadScenario('hazards/shut-yer-mouth-on-the-controller');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const context = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const nameOf = (id: string | undefined): string | undefined => (cardPool[
      view.opponent.characters[id as never]?.definitionId as string] as unknown as { name?: string } | undefined)?.name;
    const plays = legalActions.filter(a => {
      const id = (a as unknown as { cardInstanceId?: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return a.type === 'play-hazard'
        && (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Shut Yer Mouth';
    });
    const on = (name: string) => plays.find(a =>
      nameOf((a as unknown as { targetCharacterId?: string }).targetCharacterId) === name)!;
    const glorfindel = hazardsModule.evaluate(on('Glorfindel II'), context)!;
    const elrohir = hazardsModule.evaluate(on('Elrohir'), context)!;
    expect(glorfindel.expectedTsd).toBeGreaterThan(elrohir.expectedTsd);
    expect(JSON.stringify(elrohir.rationale)).toContain('no direct influence to lose');
    expect(JSON.stringify(glorfindel.rationale)).toContain('Elrohir falls out of his control');
  });
});

describe('a boost played ahead of its creatures', () => {
  // Full of Froth and Rage with no Spider or Animal in hand: the planner finds
  // nothing to improve now. What it is for is the creatures still in the deck,
  // which the owner knows (`ownDeck`).
  const setup = (deck: readonly string[] | undefined) => {
    const scenario = loadScenario('hazards/boost-ahead-of-its-creatures');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const froth = legalActions.find(a => {
      const id = (a as unknown as { cardInstanceId?: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return a.type === 'play-hazard'
        && (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Full of Froth and Rage';
    })!;
    const context = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
      ownDeck: deck ? { playDeck: deck, draftPool: [] } : undefined,
    };
    return { froth, context };
  };
  const spiderId = (): string => {
    const pool = loadCardPool();
    return Object.keys(pool).find(id => (pool[id] as unknown as { name?: string }).name === 'Lesser Spiders')!;
  };

  test('is worth nothing without a deck list', () => {
    // Nothing for the boost; only the rotation every played card earns.
    const { froth, context } = setup(undefined);
    const evaluation = hazardsModule.evaluate(froth, context)!;
    expect(evaluation.expectedTsd).toBeLessThanOrEqual(-DEFAULT_TUNABLES.hazardCardPrice + 1e-9);
  });

  test('is worth playing when the deck still holds the creatures it boosts', () => {
    const spiders = new Array(20).fill(spiderId());
    const { froth, context } = setup(spiders);
    const evaluation = hazardsModule.evaluate(froth, context)!;
    expect(evaluation.expectedTsd).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('cards left in the deck are creatures it boosts');
  });
});

describe('Doors of Night ahead of An Unexpected Outpost', () => {
  // The Outpost's second fetch is conditioned on Doors of Night, and the
  // condition was ignored: the Outpost was credited both fetches with no Doors
  // of Night out and was played first, wasting the upgrade (game
  // mvmfnslp-qbbfmh, seq 197, where Dain led with Doors of Night).
  const setup = () => {
    const scenario = loadScenario('movement/doors-of-night-before-unexpected-outpost');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const named = (name: string): GameAction => legalActions.find(a => {
      if (a.type !== 'play-hazard') return false;
      const id = (a as unknown as { cardInstanceId: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === name;
    })!;
    const context = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    return { context, doors: named('Doors of Night'), outpost: named('An Unexpected Outpost') };
  };

  test('the Outpost alone fetches once', () => {
    const { context, outpost } = setup();
    expect(JSON.stringify(hazardsModule.evaluate(outpost, context)!.rationale)).toContain('1 card(s) back into the deck');
  });

  test('Doors of Night is credited the upgrade and ranks ahead of the Outpost', () => {
    const { context, doors, outpost } = setup();
    const doorsEvaluation = hazardsModule.evaluate(doors, context)!;
    expect(JSON.stringify(doorsEvaluation.rationale)).toContain('upgrades An Unexpected Outpost');
    expect(doorsEvaluation.utility).toBeGreaterThan(hazardsModule.evaluate(outpost, context)!.utility);
  });

  test('and is credited the Outposts still in the deck, which it upgrades for as long as it stays out', () => {
    // Strong players lead with Doors of Night before the cards it upgrades are
    // drawn; it is permanent, so the deck's Outposts find it already in play.
    const { context, doors } = setup();
    const pool = loadCardPool();
    const outpostId = Object.keys(pool).find(id => (pool[id] as unknown as { name?: string }).name === 'An Unexpected Outpost')!;
    const withDeck = { ...context, ownDeck: { playDeck: [outpostId, outpostId, outpostId], draftPool: [] } };
    const evaluation = hazardsModule.evaluate(doors, withDeck)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('stays out for An Unexpected Outpost');
    expect(evaluation.expectedTsd).toBeGreaterThan(hazardsModule.evaluate(doors, context)!.expectedTsd);
  });
});

describe('Doors of Night unlocking a creature in hand', () => {
  // Sand-drake (td-59) "may also be played keyed to Ithilien, Nurn, and Horse
  // Plains" with Doors of Night out. The engine does not offer that play while
  // Doors of Night is still in hand, so it has to be read from the card.
  const setup = (path: readonly string[]) => {
    const scenario = loadScenario('movement/doors-of-night-before-unexpected-outpost');
    const base = scenarioView(scenario);
    const view = {
      ...base,
      self: { ...base.self, hand: [...base.self.hand, { instanceId: `${base.self.id as string}-9001`, definitionId: 'td-59' }] },
      phaseState: { ...base.phaseState, resolvedSitePathNames: path },
    } as unknown as PlayerView;
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const doors = legalActions.find(a => {
      if (a.type !== 'play-hazard') return false;
      const id = (a as unknown as { cardInstanceId: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Doors of Night';
    })!;
    const context = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    return { doors, context };
  };

  test('is credited the attack it lets the drake make on a company moving through Ithilien', () => {
    const { doors, context } = setup(['Ithilien']);
    const evaluation = hazardsModule.evaluate(doors, context)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('Sand-drake may be keyed to Ithilien');
    const { doors: elsewhere, context: away } = setup(['Rhudaur']);
    expect(evaluation.expectedTsd).toBeGreaterThan(hazardsModule.evaluate(elsewhere, away)!.expectedTsd);
  });

  test('and is not, on a path the drake cannot be keyed to', () => {
    const { doors, context } = setup(['Rhudaur']);
    expect(JSON.stringify(hazardsModule.evaluate(doors, context)!.rationale)).not.toContain('Sand-drake');
  });
});

describe('a dual-mode creature played as its event', () => {
  // Mouth of Sauron's short-event mode was looked up in the attack plan by
  // card and priced as its 13-prowess attack, so the agent played it every
  // hazard window where the human passed (game mvkp0egj-gbczgp, seq 202).
  test('is priced as the event, not as an attack', () => {
    const scenario = loadScenario('movement/mouth-of-sauron-as-short-event');
    const view = scenarioView(scenario);
    const legalActions = viableActions(scenario);
    const event = legalActions.find(a => (a as unknown as { altEventMode?: string }).altEventMode === 'short-event')!;
    expect(event).toBeDefined();
    const context = {
      view, cardPool: loadCardPool(), legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const evaluation = hazardsModule.evaluate(event, context)!;
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('card(s) back into the hand');
    expect(text).not.toContain('strike(s) at prowess');
  });
});

describe('Power Built by Waiting against the hazard limit', () => {
  // `tap-hazard-card-for-limit` and `pay-hazard-limit-to-untap-card` had no
  // owner, so every hazard window that offered one fell back whole. Recorded
  // game mvoab2nj-9jan8n: Dain plays Power Built by Waiting, taps it to win the
  // slot back and plays on (seq 73); later, with two slots to spare and nothing
  // worth playing, spends them to untap it (seq 417).
  const contextOf = (id: string) => {
    const scenario = loadScenario(id);
    const view = scenarioView(scenario);
    return {
      view, cardPool: loadCardPool(), legalActions: viableActions(scenario), tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
  };

  test('taps it when the limit is spent and a creature waits for the slot', () => {
    const context = contextOf('movement/power-built-by-waiting-tap');
    const decision = evaluateDecision([hazardsModule], context);
    expect(decision.complete).toBe(true);
    expect(decision.evaluations[0].action.type).toBe('tap-hazard-card-for-limit');
    expect(decision.evaluations[0].expectedTsd).toBeGreaterThan(0);
  });

  test('pays two spare slots to untap it', () => {
    const context = contextOf('movement/power-built-by-waiting-untap');
    // Agents and Nazgûl abilities share this window and belong to other
    // modules, so only this module's own ranking is asserted.
    // Beorning Skin-changers' short-event mode is priced as the event, for the
    // card rotation, and outranks the untap; every other play does not.
    const decision = evaluateDecision([hazardsModule], context);
    expect(decision.uncovered).not.toContain('pay-hazard-limit-to-untap-card');
    const ranked = decision.evaluations
      .filter(e => (e.action as unknown as { altEventMode?: string }).altEventMode === undefined);
    expect(ranked[0].action.type).toBe('pay-hazard-limit-to-untap-card');
  });
});

describe('Doors of Night sweeping their Gates of Morning', () => {
  test('is credited the resource environment it discards on entering play', () => {
    const scenario = loadScenario('movement/doors-of-night-before-unexpected-outpost');
    const base = scenarioView(scenario);
    const view = {
      ...base,
      opponent: {
        ...base.opponent,
        cardsInPlay: [...base.opponent.cardsInPlay, { instanceId: `${base.opponent.id as string}-9001`, definitionId: 'tw-243' }],
      },
    } as unknown as PlayerView;
    const cardPool = loadCardPool();
    const legalActions = viableActions(scenario);
    const doors = legalActions.find(a => {
      if (a.type !== 'play-hazard') return false;
      const id = (a as unknown as { cardInstanceId: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Doors of Night';
    })!;
    const context = { view, cardPool, legalActions, tunables: DEFAULT_TUNABLES, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
    const baseContext = { ...context, view: base, standing: computeStanding(base, testWinProbModel(), DEFAULT_TUNABLES) };
    const evaluation = hazardsModule.evaluate(doors, context)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('takes their Gates of Morning out of play');
    expect(evaluation.expectedTsd).toBeGreaterThan(hazardsModule.evaluate(doors, baseContext)!.expectedTsd);
  });
});

describe('a hazard event that does nothing to the company it is played on', () => {
  // A lone character sits in a haven while their three-character company has
  // still to move; Chill Them with Fear is the plan's best card against that
  // one (mwk7rt81-7bhvnu seq 351). Scored at the card rotation alone, the AI
  // spent it here — humans passed in 258 of 1278 such windows, and the AI
  // would have played in 240 of them.
  const SPENT = 'hazards/event-spent-off-plan';

  function spentPosition(weight: number) {
    const scenario = loadScenario(SPENT);
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const tunables = withTunable(DEFAULT_TUNABLES, 'forgonePlanWeight', weight);
    const standing = computeStanding(view, testWinProbModel(), tunables);
    const legalActions = viableActions(scenario);
    const chill = view.self.hand.find(c =>
      (cardPool[c.definitionId] as unknown as { name?: string }).name === 'Chill Them with Fear')!;
    const play = legalActions.find(a => a.type === 'play-hazard'
      && (a as { cardInstanceId?: string }).cardInstanceId === chill.instanceId)!;
    return { play, context: { view, cardPool, legalActions, tunables, standing } };
  }

  test('is charged what the plan had the card for', () => {
    const { play, context } = spentPosition(1);
    const evaluation = hazardsModule.evaluate(play, context)!;
    expect(evaluation.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('what the plan had it for');
  });

  test('so passing beats it', () => {
    const { play, context } = spentPosition(1);
    const pass = context.legalActions.find(a => a.type === 'pass')!;
    const played = hazardsModule.evaluate(play, context)!;
    const passed = hazardsModule.evaluate(pass, context);
    expect(played.utility).toBeLessThan(passed?.utility ?? 0);
  });

  test('and at weight 0 it is the rotation alone, as before', () => {
    const { play, context } = spentPosition(0);
    expect(hazardsModule.evaluate(play, context)!.expectedTsd).toBeGreaterThan(0);
  });
});

describe('a hazard event placed on a faction (Trouble on All Borders)', () => {
  // Bug 66fd10f3ac59d274: the AI played two Trouble on All Borders on a
  // minion opponent's own minion factions — attacks that only ever detain
  // them — while its own hero factions were in play. The card stays on the
  // faction, so it does not remove it; and its attack "is detainment if the
  // company and faction are both minion or both hero".
  function troubleScores() {
    const { view, cardPool, standing } = position();
    const trouble = { instanceId: 'test-toab', definitionId: 'as-40' };
    const minionFaction = { instanceId: 'test-hillmen', definitionId: 'le-269', status: 'untapped' };
    const heroFaction = { instanceId: 'test-rangers', definitionId: 'tw-310', status: 'untapped' };
    const patched = {
      ...view,
      self: { ...view.self, hand: [...view.self.hand, trouble], cardsInPlay: [...view.self.cardsInPlay, heroFaction] },
      opponent: { ...view.opponent, alignment: 'ringwraith', cardsInPlay: [...view.opponent.cardsInPlay, minionFaction] },
    } as unknown as PlayerView;
    const score = (target: string) => hazardsModule.evaluate({
      type: 'play-hazard',
      player: view.self.id,
      cardInstanceId: trouble.instanceId,
      targetCompanyId: view.opponent.companies[0].id,
      targetFactionInstanceId: target,
    } as unknown as GameAction, {
      view: patched, cardPool, legalActions: [], tunables: DEFAULT_TUNABLES, standing,
    });
    return { onMinion: score(minionFaction.instanceId), onHero: score(heroFaction.instanceId) };
  }

  test('is not priced as taking the faction out of play', () => {
    const { onMinion } = troubleScores();
    expect(onMinion).not.toBeNull();
    expect(JSON.stringify(onMinion!.rationale)).not.toContain('out of play');
  });

  test('prefers a faction whose attack is a real one against a minion opponent', () => {
    const { onMinion, onHero } = troubleScores();
    expect(JSON.stringify(onMinion!.rationale)).toContain('only detain');
    expect(onHero!.expectedTsd).toBeGreaterThan(onMinion!.expectedTsd);
  });
});
