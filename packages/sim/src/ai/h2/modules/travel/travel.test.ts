/**
 * @module ai/h2/modules/travel/travel.test
 *
 * `travel` had no test file until it owned four action types, which is longer
 * than it should have gone. These pin the properties that make its four answers
 * one model rather than four: cancelling costs exactly what travelling was
 * worth, a longer path costs more than a shorter one, and staying put is the
 * zero everything else is measured against.
 */

import { describe, expect, test } from 'vitest';
import { CardStatus, computeLegalActions, loadCardPool } from '@meccg/shared';
import type { CardInstanceId, CompanyId, GameAction } from '@meccg/shared';
import { ROUTE_STEP } from '../../core/plan.js';
import type { Plan, PlanStep } from '../../core/plan.js';
import { DEFAULT_TUNABLES } from '../../core/tunables.js';
import type { ModuleContext } from '../../core/types.js';
import { computeStanding } from '../../services/standing.js';
import { loadScenario, scenarioView } from '../../scenario-store.js';
import { testWinProbModel } from '../../test-support.js';
import { travelModule } from './travel.js';
import { NO_ABILITIES } from '../../services/strike/ability.js';
import { likelyTaps, pTapsAtLeast, untappedOdds } from '../../services/strike/taps.js';

/** An organization phase with companies, destinations and cards to play. */
const SCENARIO = 'organization/turn14-company-planning';

/** An organization phase where a company has already declared a destination. */
const REPLAN = 'organization/replanned-movement';

/** A site phase where a company must decide whether to enter its site. */
const ENTER = 'site/enter-or-pass';

/**
 * A wounded company at Moria choosing between Lórien (a haven one region
 * away) and Dead Marshes (a shadow-hold four regions away whose printed
 * automatic attack forces a corruption check on every character it wounds).
 */
const WOUNDED_VS_HAVEN = 'travel/wounded-company-shadow-hold-vs-haven';

/**
 * Fatty Bolger's company (carrying Treebeard) at Lórien, choosing between
 * Rivendell (outside the regions Treebeard may travel to — discards him on
 * arrival) and Glittering Caves (inside Gap of Isen, one of them), both
 * printing the same two-card resource draw.
 */
const ALLY_DISCARDED_ON_ARRIVAL = 'travel/ally-discarded-on-arrival';

/**
 * Both companies under Enchanted Stream (as-27) at the start of their
 * organization phase, so no movement is offered until each pays its tax
 * (game mvkp0egj-gbczgp, turn 16, where the AI passed instead every turn).
 */
const ENCHANTED_STREAM = 'travel/enchanted-stream-movement-tax';

/** The scenario as a module context. */
function position(id: string = SCENARIO): { context: ModuleContext; actions: GameAction[] } {
  const scenario = loadScenario(id);
  const view = scenarioView(scenario);
  const cardPool = loadCardPool();
  const actions = computeLegalActions(scenario.state, scenario.actingPlayer)
    .filter(legal => legal.viable)
    .map(legal => legal.action);
  return {
    actions,
    context: {
      view,
      cardPool,
      legalActions: actions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    },
  };
}

describe('where a company should go', () => {
  test('it claims the movement window and scores the destinations offered', () => {
    const { context, actions } = position();
    expect(travelModule.claims!(context)).toBe(true);
    const plans = actions.filter(a => a.type === 'plan-movement');
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) expect(travelModule.evaluate(plan, context)).not.toBeNull();
  });

  test('staying put is the zero every destination is measured against', () => {
    const { context } = position();
    const pass = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    expect(pass.expectedTsd).toBe(0);
  });

  test('destinations differ — a module that ranked them all alike would hand over', () => {
    const { context, actions } = position();
    const scores = actions
      .filter(a => a.type === 'plan-movement')
      .map(a => travelModule.evaluate(a, context)!.expectedTsd);
    expect(Math.max(...scores)).toBeGreaterThan(Math.min(...scores));
  });
});

describe('going back where the company has already been', () => {
  test('costs something, where it used to be free', () => {
    // The destination score reads the current hand and the printed site, and
    // neither changes when the company has been there before — so a revisit
    // scored exactly like a first visit. `route-compare` measured H2 returning
    // to a worked site 12 times in 64 recorded decisions against the human's 1.
    const { context, actions } = position();
    const plan = actions.find(a => a.type === 'plan-movement')!;
    const companyId = String((plan as unknown as { companyId?: string }).companyId);
    const site = context.view.self.siteDeck.find(
      c => (c.instanceId as string) === String((plan as unknown as { destinationSite?: string }).destinationSite),
    )!;

    const fresh = travelModule.evaluate(plan, context)!.expectedTsd;
    const returning = travelModule.evaluate(plan, {
      ...context,
      visited: { [companyId]: [site.definitionId as string] },
    })!.expectedTsd;
    expect(returning).toBeLessThan(fresh);
  });

  test('and only for the company that went there', () => {
    // History is per company: one company having worked a site says nothing
    // about what it is worth to another.
    const { context, actions } = position();
    const plan = actions.find(a => a.type === 'plan-movement')!;
    const site = context.view.self.siteDeck.find(
      c => (c.instanceId as string) === String((plan as unknown as { destinationSite?: string }).destinationSite),
    )!;

    const fresh = travelModule.evaluate(plan, context)!.expectedTsd;
    const elsewhere = travelModule.evaluate(plan, {
      ...context,
      visited: { 'some-other-company': [site.definitionId as string] },
    })!.expectedTsd;
    expect(elsewhere).toBe(fresh);
  });
});

describe('cancelling a move', () => {
  test('costs exactly what travelling there was worth', () => {
    // The property that keeps the two answers one model. If cancelling had its
    // own notion of staying put, the pair would eventually disagree about the
    // same choice — and nothing in the output would say which was wrong.
    const { context, actions } = position(REPLAN);
    const cancel = actions.find(a => a.type === 'cancel-movement');
    expect(cancel).toBeDefined();

    const companyId = (cancel as unknown as { companyId: string }).companyId;
    const company = context.view.self.companies.find(c => (c.id as string) === companyId)!;
    const planned = company.destinationSite!;
    const plan = {
      type: 'plan-movement', companyId, destinationSite: planned.instanceId,
    } as unknown as GameAction;

    const cancelled = travelModule.evaluate(cancel!, context)!;
    const travelled = travelModule.evaluate(plan, context)!;
    expect(cancelled.expectedTsd).toBeCloseTo(-travelled.expectedTsd, 9);
    expect(cancelled.expectedTsd).not.toBe(0);
  });

  test('declines a company with nothing planned', () => {
    const { context } = position(REPLAN);
    const company = context.view.self.companies.find(c => !c.destinationSite);
    if (!company) return;
    const action = { type: 'cancel-movement', companyId: company.id } as unknown as GameAction;
    expect(travelModule.evaluate(action, context)).toBeNull();
  });
});

describe('declaring a path', () => {
  const path = (regions: string[]): GameAction =>
    ({ type: 'declare-path', movementType: 'region', regionPath: regions } as unknown as GameAction);

  test('a longer route costs more than a shorter one', () => {
    const { context } = position();
    const short = travelModule.evaluate(path(['a']), context)!;
    const long = travelModule.evaluate(path(['a', 'b', 'c']), context)!;
    expect(long.expectedTsd).toBeLessThan(short.expectedTsd);
  });

  test('crossing nothing costs nothing', () => {
    const { context } = position();
    expect(travelModule.evaluate(path([]), context)!.expectedTsd).toBe(0);
  });

  test('the cost is scaled by what the opponent is believed to hold', () => {
    // Not by a hand-tuned region-danger table, which is what H1 carries and
    // what `exposure` deliberately refuses to provide.
    const { context } = position();
    const text = JSON.stringify(travelModule.evaluate(path(['a', 'b']), context)!.rationale);
    expect(text).toContain('holds a creature');
  });
});

describe('entering a site', () => {
  test('prices the attacks the site prints, against this company', () => {
    // The one decision where both halves are published: the site card carries
    // its automatic attacks, so this is `defence` run against the real thing
    // rather than against a median creature.
    const { context, actions } = position(ENTER);
    const enter = actions.find(a => a.type === 'enter-site');
    expect(enter).toBeDefined();
    const evaluation = travelModule.evaluate(enter!, context)!;
    expect(evaluation).not.toBeNull();
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('automatic attacks');
    expect(text).toContain('on-guard cards');
  });

  test('will not enter for nothing — a company with no taps left has nothing to gain', () => {
    // Entering commits the company to the site's attacks before a single
    // resource can be played (CoE 341-343). With every character tapped there
    // is no resource play to be had, so the attacks buy nothing at all.
    const { context, actions } = position(ENTER);
    const enter = actions.find(a => a.type === 'enter-site')!;
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    const entering = travelModule.evaluate(enter, context)!;
    expect(entering.expectedTsd).toBeLessThan(stay.expectedTsd);
  });
});

describe('a destination that discards a region-restricted ally on arrival', () => {
  // Regression: a bug report (marric1976, game mtvdgdqo-cs50sc, stateSeq 1003)
  // described H2 repeatedly sending a company carrying Treebeard to sites
  // outside the regions he may travel to (Fangorn, Rohan, Gap of Isen, Wold &
  // Foothills, Enedhwaith, Old Pûkel-land, Brown Lands, Anduin Vales,
  // Redhorn Gate — tw-353's own text), discarding him for no reason: an
  // equally good site inside those regions (Glittering Caves, printing the
  // same two-card draw as the site H2 actually chose) was on offer instead.
  // `destinationValue` priced what a destination drew and what it attacked
  // with, but never what arriving there cost an ally already travelling with
  // the company — so Rivendell (Rhudaur, outside the list) and Glittering
  // Caves (Gap of Isen, inside it) scored as if Treebeard were not there at
  // all.
  function planTo(context: ModuleContext, actions: GameAction[], destinationSite: string): GameAction {
    const found = actions.find(a => a.type === 'plan-movement'
      && (a as unknown as { companyId?: string }).companyId === 'company-p2-2'
      && (a as unknown as { destinationSite?: string }).destinationSite === destinationSite);
    if (!found) throw new Error(`no plan-movement offered to ${destinationSite}`);
    return found;
  }

  test('scores worse than an equally good site that does not discard the ally', () => {
    const { context, actions } = position(ALLY_DISCARDED_ON_ARRIVAL);
    const toRivendell = travelModule.evaluate(planTo(context, actions, 'p2-75'), context)!;
    const toGlitteringCaves = travelModule.evaluate(planTo(context, actions, 'p2-66'), context)!;
    expect(toRivendell.expectedTsd).toBeLessThan(toGlitteringCaves.expectedTsd);
  });

  test('names the discarded ally in the rationale', () => {
    const { context, actions } = position(ALLY_DISCARDED_ON_ARRIVAL);
    const toRivendell = travelModule.evaluate(planTo(context, actions, 'p2-75'), context)!;
    const text = JSON.stringify(toRivendell.rationale);
    expect(text).toContain('Treebeard');
    expect(text).toContain('discarded on arrival');
  });
});

describe('a destination\'s own automatic attacks', () => {
  /** The plan-movement action for a company, targeting a site by its printed name. */
  function planTo(context: ModuleContext, actions: GameAction[], siteName: string): GameAction {
    const found = actions.find(a => {
      if (a.type !== 'plan-movement') return false;
      const destinationSite = (a as unknown as { destinationSite?: string }).destinationSite;
      const site = context.view.self.siteDeck.find(c => (c.instanceId as string) === destinationSite);
      const name = site && (context.cardPool[site.definitionId] as unknown as { name?: string }).name;
      return name === siteName;
    });
    if (!found) throw new Error(`no plan-movement offered to ${siteName}`);
    return found;
  }

  test('lower a destination\'s score by what they would cost this company, not only a company that already entered', () => {
    // Dead Marshes prints "2 strikes with 8 prowess" — real harm to a company
    // already carrying wounded characters (each defends at −2 prowess for it),
    // and known the moment the site is a candidate destination, not only once
    // the company has already crossed three regions to reach it. Before this,
    // `destinationValue` counted what a site's printed resources were worth
    // without ever charging what its own printed attacks would cost to reach
    // them — the same harm `evaluateEnterSite` already prices, just one
    // decision too late to matter to the trip itself.
    const { context, actions } = position(WOUNDED_VS_HAVEN);
    const plan = planTo(context, actions, 'Dead Marshes');
    const destinationSite = (plan as unknown as { destinationSite: string }).destinationSite;
    const site = context.view.self.siteDeck.find(c => (c.instanceId as string) === destinationSite)!;

    const withAttack = travelModule.evaluate(plan, context)!;
    const disarmedPool = {
      ...context.cardPool,
      [site.definitionId]: { ...context.cardPool[site.definitionId], automaticAttacks: [] },
    };
    const withoutAttack = travelModule.evaluate(plan, { ...context, cardPool: disarmedPool })!;

    expect(withAttack.expectedTsd).toBeLessThan(withoutAttack.expectedTsd);
  });

  test('show up in the destination\'s rationale, not only in enter-site\'s', () => {
    const { context, actions } = position(WOUNDED_VS_HAVEN);
    const toShadowHold = travelModule.evaluate(planTo(context, actions, 'Dead Marshes'), context)!;
    const text = JSON.stringify(toShadowHold.rationale);
    expect(text).toContain('automatic attacks');
  });
});

describe('a detour to a starter-movement-adjacent haven', () => {
  // Regression: a company at Minas Tirith (tw-412) with a wounded character
  // and a committed resource-play plan sat still for turns 18-26 of a real
  // game (bug report, game mt7a24d0-qcbgun, stateSeq 1077) — `plan-movement`
  // to Lórien (tw-408, Minas Tirith's own `nearestHaven`, the closest place
  // to heal) always scored below `pass`. `travel`'s route-step pricing asks
  // `computeReach` how likely the company is to still complete the plan after
  // detouring, and `computeReach` reported the *region graph's* distance
  // between Minas Tirith (Anórien) and Lórien (Wold & Foothills) — three
  // regions apart — even though a company at either site reaches the other in
  // one starter-movement hop, same as the trip that got it there. This priced
  // the return as needing two region-crossings instead of the one it actually
  // costs.
  const COMPANY = 'company-p2-0' as CompanyId;
  const MINAS_TIRITH = 'tw-412';
  const LORIEN = 'tw-408';

  test('a nearest-haven detour prices the return as one hop, not the region graph\'s longer path', () => {
    const cardPool = loadCardPool();
    const plan: Plan = {
      id: 'test/plan',
      module: 'resources',
      goal: { label: 'play a card at Minas Tirith', source: 'item', mp: 5 },
      payoffTsd: 5,
      deadline: 32,
      requirements: [{
        kind: 'company-at-site', companyId: COMPANY, siteDefinitionId: MINAS_TIRITH, byTurn: 32,
      }],
      steps: [{ label: 'route step', p: 1, owner: 'travel', tag: ROUTE_STEP } satisfies PlanStep],
    };
    const action = {
      type: 'plan-movement', player: 'p2', companyId: COMPANY, destinationSite: 'lorien-inst',
    } as unknown as GameAction;
    const context: ModuleContext = {
      view: {
        turnNumber: 26,
        self: {
          companies: [{
            id: COMPANY,
            characters: [],
            currentSite: { instanceId: 'mt-inst', definitionId: MINAS_TIRITH, status: 'untapped' },
            destinationSite: null,
          }],
          characters: {},
          hand: [],
          siteDeck: [{ instanceId: 'lorien-inst', definitionId: LORIEN }],
        },
        opponent: {},
        phaseState: { phase: 'organization' },
      } as never,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: {} as never,
    };

    const probability = travelModule.planStepDelta!(action, plan, plan.steps[0], 0, context);
    // Same probability a plain one-region-away destination would get — not
    // the near-zero result the raw three-region graph distance produced.
    expect(probability).toBeCloseTo(DEFAULT_TUNABLES.planUnroutedReachProbability, 6);
  });

  test('a stop that brings a far site within one movement raises the route step', () => {
    const cardPool = loadCardPool();
    const WELLINGHALL = 'tw-437';
    const EDORAS = 'tw-394';
    const DOL_AMROTH = 'tw-386';
    const plan: Plan = {
      id: 'test/far',
      module: 'resources',
      goal: { label: 'play Knights of Dol Amroth', source: 'faction', mp: 3 },
      payoffTsd: 3,
      deadline: 32,
      requirements: [{ kind: 'company-at-site', companyId: COMPANY, siteDefinitionId: DOL_AMROTH, byTurn: 32 }],
      steps: [{ label: 'route step', p: 0.0625, owner: 'travel', tag: ROUTE_STEP } satisfies PlanStep],
    };
    const context = {
      view: {
        turnNumber: 9,
        self: {
          companies: [{
            id: COMPANY,
            characters: [],
            currentSite: { instanceId: 'well-inst', definitionId: WELLINGHALL, status: 'untapped' },
            destinationSite: null,
          }],
          characters: {},
          hand: [],
          siteDeck: [
            { instanceId: 'edoras-inst', definitionId: EDORAS },
            { instanceId: 'dol-amroth-inst', definitionId: DOL_AMROTH },
          ],
        },
        opponent: {},
        phaseState: { phase: 'organization' },
      } as never,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: {} as never,
    } as ModuleContext;
    const action = {
      type: 'plan-movement', player: 'p2', companyId: COMPANY, destinationSite: 'edoras-inst',
    } as unknown as GameAction;

    expect(travelModule.planStepDelta!(action, plan, plan.steps[0], 0, context))
      .toBeCloseTo(DEFAULT_TUNABLES.planUnroutedReachProbability, 6);
  });
});

describe('route danger from the creatures the opponent has shown', () => {
  // A deck repeats its creatures by theme, and a creature can only be played
  // where it can be keyed. With the opponent's shown cards remembered
  // (`opponent.revealedCards`), a region type none of them can reach is safer
  // than the flat per-region charge, and one they all key to is worse.
  const WILDERNESS = 'tw-440';
  const FREE = 'tw-445';
  const HOBGOBLINS = 'td-30'; // keyed to wilderness only
  const declare = (region: string): GameAction =>
    ({ type: 'declare-path', player: 'p1', movementType: 'region', regionPath: [region] } as unknown as GameAction);
  const withShown = (shown: readonly string[]): ModuleContext => {
    const { context } = position();
    const view = {
      ...context.view,
      opponent: {
        ...context.view.opponent,
        revealedCards: shown.map((definitionId, i) => ({ instanceId: `p2-9${i}`, definitionId })),
      },
    } as unknown as ModuleContext['view'];
    return { ...context, view, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
  };

  test('with no creature shown, every region costs the same', () => {
    const context = withShown([]);
    const wild = travelModule.evaluate(declare(WILDERNESS), context)!;
    const free = travelModule.evaluate(declare(FREE), context)!;
    expect(wild.expectedTsd).toBeCloseTo(free.expectedTsd, 9);
  });

  test('a region their creatures can be keyed to costs more than one they cannot reach', () => {
    const context = withShown([HOBGOBLINS, HOBGOBLINS, HOBGOBLINS, HOBGOBLINS]);
    const wild = travelModule.evaluate(declare(WILDERNESS), context)!;
    const free = travelModule.evaluate(declare(FREE), context)!;
    expect(wild.expectedTsd).toBeLessThan(free.expectedTsd);
    expect(JSON.stringify(wild.rationale)).toContain('creature(s) they have shown');
  });
});

describe('a haven-to-haven move', () => {
  // A haven prints no site path of its own; the route between two havens is
  // the origin's `havenPaths` entry. Read off the destination alone, every
  // such trip was "0 regions, already here" and charged no crossing — a free
  // move worth the destination's card draws, so the AI shuffled companies
  // between havens that strong players left where they stood.
  test('crosses the regions the origin lists for it', () => {
    const { context } = position();
    const company = context.view.self.companies[0];
    (company as unknown as { currentSite: { definitionId: string } }).currentSite = {
      ...company.currentSite!, definitionId: 'tw-421', // Rivendell
    };
    const move = {
      type: 'plan-movement', player: context.view.self.id, companyId: company.id, destinationSite: 'grey-havens',
    } as unknown as GameAction;
    const siteDeck = context.view.self.siteDeck as unknown as { instanceId: string; definitionId: string }[];
    siteDeck.push({ instanceId: 'grey-havens', definitionId: 'tw-399' });
    const evaluation = travelModule.evaluate(move, context)!;
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('free → wilderness → wilderness');
    expect(text).not.toContain('already here');
    // And it is pointless for its own sake: with nothing Grey Havens unlocks
    // that Rivendell does not and no reach gained, no draws or healing are
    // credited, so staying wins.
    expect(text).toContain('pointless');
    expect(evaluation.expectedTsd).toBeLessThan(0);
  });
});

describe('leaving a site the company could play at', () => {
  // Game mvdparjz-nnjb3o, turn 4: Troll-chief stood untapped at Barad-dûr
  // holding Orcs of Gorgoroth and Orcs of the Red Eye, both playable there.
  // Mount Doom offered only Blasting Fire, yet it outscored staying — staying
  // was priced at 0 as though nothing could be played by not moving — and the
  // company walked away from both factions.
  const LEAVING = 'travel/leaving-a-site-with-plays';
  const toMountDoom = {
    type: 'plan-movement', player: 'p2', companyId: 'company-p2-1', destinationSite: 'p2-81',
  } as unknown as GameAction;

  test('charges the plays staying would have banked', () => {
    const { context } = position(LEAVING);
    const evaluation = travelModule.evaluate(toMountDoom, context)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('plays given up here');
    expect(evaluation.expectedTsd).toBeLessThan(0);
  });

  test('so staying at Barad-dûr outranks walking to Mount Doom', () => {
    const { context } = position(LEAVING);
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    const leave = travelModule.evaluate(toMountDoom, context)!;
    expect(stay.utility).toBeGreaterThan(leave.utility);
  });
});

describe('a company standing on a site it has already tapped', () => {
  // Game mwk7rt81-7bhvnu, turn 6: Lieutenant of Dol Guldur's company of three,
  // nobody wounded, on a Mount Doom it had tapped. Staying plays nothing and
  // draws nothing, yet every move out was priced below staying by its region
  // crossing alone, and the company sat there two turns running.
  const SPENT = 'travel/stuck-on-a-spent-site';
  const toCirithUngol = {
    type: 'plan-movement', player: 'p2', companyId: 'company-p2-0', destinationSite: 'p2-107',
  } as unknown as GameAction;
  const toBaradDur = {
    type: 'plan-movement', player: 'p2', companyId: 'company-p2-0', destinationSite: 'p2-94',
  } as unknown as GameAction;
  const withShare = (share: number): ModuleContext => {
    const { context } = position(SPENT);
    return { ...context, tunables: { ...DEFAULT_TUNABLES, spentSiteExitShare: share } };
  };

  test('is not charged the cheapest crossing out, which staying only defers', () => {
    const evaluation = travelModule.evaluate(toCirithUngol, withShare(1))!;
    expect(JSON.stringify(evaluation.rationale)).toContain('staying only defers the cheapest way out');
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, withShare(1))!;
    expect(evaluation.utility).toBeGreaterThan(stay.utility);
  });

  test('with the credit off, the same move loses to staying — the recorded behaviour', () => {
    const evaluation = travelModule.evaluate(toCirithUngol, withShare(0))!;
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, withShare(0))!;
    expect(evaluation.utility).toBeLessThan(stay.utility);
  });

  test('a longer way out is still charged the crossing beyond the cheapest', () => {
    const near = travelModule.evaluate(toCirithUngol, withShare(1))!;
    const far = travelModule.evaluate(toBaradDur, withShare(1))!;
    expect(far.expectedTsd).toBeLessThan(near.expectedTsd);
  });

  test('a site the company could still play at is charged in full', () => {
    // The Barad-dûr company in `leaving-a-site-with-plays` stands untapped.
    const { context } = position('travel/leaving-a-site-with-plays');
    const toMountDoom = {
      type: 'plan-movement', player: 'p2', companyId: 'company-p2-1', destinationSite: 'p2-81',
    } as unknown as GameAction;
    const on = travelModule.evaluate(toMountDoom, context)!;
    const off = travelModule.evaluate(toMountDoom, {
      ...context, tunables: { ...DEFAULT_TUNABLES, spentSiteExitShare: 0 },
    })!;
    expect(on.expectedTsd).toBe(off.expectedTsd);
  });
});

describe('a healthy company idling at a haven', () => {
  // Bug report (marric1976, game mwqhmpk2-y4ho5m, stateSeq 1150): Balin's
  // company of four, nobody wounded, sat at Edhellond from turn 15 to turn 23
  // holding Scroll of Isildur. Staying healed no one and played nothing, yet
  // the trip to Tolfalas to play it was priced a hair below staying by its
  // region crossings, every turn.
  const IDLE = 'travel/idle-at-a-haven';
  const toTolfalas = (context: ModuleContext): GameAction => {
    const action = context.legalActions.find(a => {
      const fields = a as unknown as { companyId?: string; destinationSite?: string };
      if (a.type !== 'plan-movement' || fields.companyId !== 'company-p2-0') return false;
      const site = context.view.self.siteDeck.find(c => (c.instanceId as string) === fields.destinationSite);
      return site !== undefined && context.cardPool[site.definitionId as string]?.name === 'Tolfalas';
    });
    expect(action).toBeDefined();
    return action!;
  };

  test('is not charged the cheapest crossing out, which staying only defers', () => {
    const { context } = position(IDLE);
    const evaluation = travelModule.evaluate(toTolfalas(context), context)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('staying only defers the cheapest way out');
  });

  test('so it leaves for the site where it can play its item', () => {
    const { context } = position(IDLE);
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    const leave = travelModule.evaluate(toTolfalas(context), context)!;
    expect(leave.utility).toBeGreaterThan(stay.utility);
  });
});

describe('a company standing at a site its own automatic attacks would empty', () => {
  // Game mwd349zu-hn5s33: Pallando alone at an untapped Moria, holding
  // Wormsbane. Entering means four strikes at prowess 7 first, which leaves
  // nobody untapped to play it — `enter-site` priced it so and declined, turn
  // after turn — yet every move away was charged for "giving up" the
  // Wormsbane play, and the company never left.
  const MORIA = 'travel/parked-outside-moria';
  const toRivendell = (context: ModuleContext): GameAction => {
    const action = context.legalActions.find(a => {
      const fields = a as unknown as { companyId?: string; destinationSite?: string };
      if (a.type !== 'plan-movement' || fields.companyId !== 'company-p2-1') return false;
      const site = context.view.self.siteDeck.find(c => (c.instanceId as string) === fields.destinationSite);
      return site !== undefined && context.cardPool[site.definitionId as string]?.name === 'Rivendell';
    });
    expect(action).toBeDefined();
    return action!;
  };

  test('is not charged for plays the attacks would leave nobody to make', () => {
    const { context } = position(MORIA);
    const evaluation = travelModule.evaluate(toRivendell(context), context)!;
    expect(JSON.stringify(evaluation.rationale)).not.toContain('plays given up here');
  });

  test('and leaves, because staying there banks nothing', () => {
    const { context } = position(MORIA);
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    const leave = travelModule.evaluate(toRivendell(context), context)!;
    expect(leave.utility).toBeGreaterThan(stay.utility);
  });
});

describe('plays behind a site\'s automatic attacks', () => {
  // Bug report (Damian O_Dea, game mvj4blbj-kkinem, stateSeq 3286): Boromir II
  // entered The Lonely Mountain alone to play a hoard item. The Dragon's one
  // strike at 14 prowess had to be faced first, and the only character who
  // could tap for Enruned Shield had to tap to face it — so entering was all
  // risk and no reward, yet both the trip and the entry were priced as if the
  // item were playable.
  const ENTER_ALONE = 'travel/lone-character-behind-dragon';
  const PLAN_TO_LAIR = 'travel/lone-tap-to-dragon-lair';

  const fresh = {
    definitionId: 'none',
    status: CardStatus.Untapped,
    isAlly: false,
    abilities: NO_ABILITIES,
  };
  const plainAttack = { creatureBody: null, detainment: false, bodyCheckModifier: 0 };

  test('a strike that would beat a character fighting untapped costs his tap', () => {
    const boromir = { ...fresh, instanceId: 'p1-1' as CardInstanceId, name: 'Boromir', prowess: 6 };
    const dragon = { ...plainAttack, strikeProwess: 14, strikes: 1 };
    // At −3 he ties on 11 and wins on 12: 3 in 36 of keeping the tap.
    const odds = untappedOdds([boromir], [dragon], {});
    expect(pTapsAtLeast(odds, 1)).toBeCloseTo(3 / 36, 12);
    expect(likelyTaps(odds)).toBe(0);
  });

  test('a character strong enough to fight untapped keeps his tap', () => {
    const warrior = { ...fresh, instanceId: 'p1-1' as CardInstanceId, name: 'Warrior', prowess: 9 };
    const scout = { ...fresh, instanceId: 'p1-2' as CardInstanceId, name: 'Scout', prowess: 2 };
    const orcs = { ...plainAttack, strikeProwess: 7, strikes: 1 };
    expect(pTapsAtLeast(untappedOdds([warrior, scout], [orcs], {}), 2)).toBeCloseTo(1, 12);
  });

  test('a 58% chance of keeping a tap is counted, not rounded to nothing', () => {
    const hero = { ...fresh, instanceId: 'p1-1' as CardInstanceId, name: 'Hero', prowess: 5 };
    const orc = { ...plainAttack, strikeProwess: 9, strikes: 1 };
    const odds = untappedOdds([hero], [orc], {});
    expect(pTapsAtLeast(odds, 1)).toBeCloseTo(21 / 36, 12);
    expect(likelyTaps(odds)).toBe(1);
  });

  test('a lone character does not enter a Dragon\'s lair for an item he cannot tap to play', () => {
    const { context, actions } = position(ENTER_ALONE);
    const enter = actions.find(a => a.type === 'enter-site'
      && (a as unknown as { companyId: string }).companyId === 'company-p2-4')!;
    expect(enter).toBeDefined();
    const entering = travelModule.evaluate(enter, context)!;
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    expect(JSON.stringify(entering.rationale)).toContain('"label":"taps available","value":0');
    expect(entering.expectedTsd).toBeLessThan(stay.expectedTsd);
  });

  test('the trip to the lair does not bank the item either', () => {
    const { context, actions } = position(PLAN_TO_LAIR);
    const plan = actions.find(a => {
      if (a.type !== 'plan-movement') return false;
      const { companyId, destinationSite } = a as unknown as { companyId: string; destinationSite: string };
      const site = context.view.self.siteDeck.find(c => (c.instanceId as string) === destinationSite);
      return companyId === 'company-p2-4' && site?.definitionId === 'tw-428';
    });
    expect(plan).toBeDefined();
    const text = JSON.stringify(travelModule.evaluate(plan!, context)!.rationale);
    expect(text).toContain('"label":"taps available","value":0');
    expect(text).toContain('tapped facing the automatic attacks');
  });
});

describe('a company held by Enchanted Stream', () => {
  test('pays the movement tax rather than staying stranded', () => {
    // With movement locked behind the tax the module used to see nothing to
    // claim, and the fallback passed every organization phase — both of the
    // AI's companies sat under the hazard for the rest of the game.
    const { context, actions } = position(ENCHANTED_STREAM);
    expect(actions.some(a => a.type === 'plan-movement')).toBe(false);
    const pay = actions.find(a => a.type === 'pay-movement-tax'
      && (a as unknown as { companyId: string }).companyId === 'company-p2-0');
    expect(pay).toBeDefined();
    expect(travelModule.claims!(context)).toBe(true);
    const paying = travelModule.evaluate(pay!, context)!;
    const stay = travelModule.evaluate({ type: 'pass' } as unknown as GameAction, context)!;
    expect(paying.expectedTsd).toBeGreaterThan(stay.expectedTsd);
  });
});
