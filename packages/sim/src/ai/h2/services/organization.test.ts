/**
 * @module ai/h2/services/organization.test
 *
 * The conditions that make the organization potential a potential, per spec
 * §5: one `Organization` per position, `valueOf` a function of the
 * arrangement as a *set*, and the "resources to play for all" gate falling
 * out of the matching's injectivity rather than out of a counting rule.
 */

import { describe, test, expect } from 'vitest';
import { CardStatus, loadCardPool } from '@meccg/shared';
import type { CardDefinition, CardInstanceId, PlayerView } from '@meccg/shared';
import { DEFAULT_TUNABLES, withTunable } from '../core/tunables.js';
import type { Commitment } from '../core/plan.js';
import { computeStanding } from './standing.js';
import { loadWinProbModel } from '../core/winprob.js';
import { loadScenario, scenarioView } from '../scenario-store.js';
import { testMarshallingPoints } from '../test-support.js';
import type { Arrangement } from './organization.js';
import { computeOrganization } from './organization.js';

const cardPool = loadCardPool();
const model = loadWinProbModel();

function organizationFor(
  scenarioId: string,
  commitment?: Commitment,
  pool: Readonly<Record<string, CardDefinition>> = cardPool,
) {
  const view = scenarioView(loadScenario(scenarioId));
  const standing = computeStanding(view, model, DEFAULT_TUNABLES);
  return {
    view,
    standing,
    organization: computeOrganization(view, pool, standing, DEFAULT_TUNABLES, commitment),
  };
}

/**
 * The pool with Mount Gundabad's automatic attack struck out. Both goals of
 * the `trailing-split-*` scenarios sit there, behind two Orc strikes no
 * singleton keeps a tap through — the tests about how a second goal prices a
 * split use this so the split they build can serve it at all.
 */
const unguardedGundabad: Readonly<Record<string, CardDefinition>> = {
  ...cardPool,
  'tw-416': { ...cardPool['tw-416'], automaticAttacks: [] } as unknown as CardDefinition,
};

describe('one Organization per position', () => {
  test('the memo is hit: recompute equals cached, by identity', () => {
    const view = scenarioView(loadScenario('organization/trailing-split-two-goals'));
    const standing = computeStanding(view, model, DEFAULT_TUNABLES);
    const first = computeOrganization(view, cardPool, standing, DEFAULT_TUNABLES, undefined);
    const second = computeOrganization(view, cardPool, standing, DEFAULT_TUNABLES, undefined);
    expect(second).toBe(first);
  });
});

describe('whole-board invariance', () => {
  test('valueOf of a permuted arrangement equals the original', () => {
    const { organization } = organizationFor('organization/trailing-split-two-goals');
    const current = organization.current();
    // Split the big company so the arrangement has several companies to
    // permute, then reverse everything reversible.
    const [big, ...rest] = [...current.companies].sort(
      (a, b) => b.characterIds.length - a.characterIds.length);
    const arrangement: Arrangement = {
      companies: [
        ...rest,
        { ...big, characterIds: big.characterIds.slice(0, 2) },
        { ...big, characterIds: big.characterIds.slice(2) },
      ],
    };
    const permuted: Arrangement = {
      companies: [...arrangement.companies].reverse().map(company => ({
        ...company,
        characterIds: [...company.characterIds].reverse(),
      })),
    };
    const original = organization.valueOf(arrangement);
    const shuffled = organization.valueOf(permuted);
    expect(shuffled.u).toBe(original.u);
    expect(shuffled.expectedTsd).toBe(original.expectedTsd);
    expect(shuffled.harmTsd).toBe(original.harmTsd);
    expect(shuffled.opportunityTsd).toBe(original.opportunityTsd);
    expect(shuffled.outcomes).toEqual(original.outcomes);
  });
});

describe('resources to play for all', () => {
  test('a spun-off company with no distinct goal adds no goal', () => {
    // One playable item in hand: the matching is injective over distinct
    // cards, so the second company can serve nothing the first could not.
    // The one goal is still served once; what moves is the harm term and,
    // with it, the goal's own site-harm discount — a lone character is
    // assigned one strike of the site's attack and takes the rest as −1s
    // (CoE 3.iii), so the company serving the goal prices it differently.
    const { organization } = organizationFor('organization/trailing-split-no-second-goal');
    const current = organization.current();
    const big = [...current.companies].sort(
      (a, b) => b.characterIds.length - a.characterIds.length)[0];
    const others = current.companies.filter(c => c !== big);
    const split: Arrangement = {
      companies: [
        ...others,
        { ...big, characterIds: [big.characterIds[0]] },
        { ...big, characterIds: big.characterIds.slice(1) },
      ],
    };
    const before = organization.valueOf(current);
    const after = organization.valueOf(split);
    expect(after.assignments.map(a => a.goal)).toEqual(before.assignments.map(a => a.goal));
    expect(after.assignments).toHaveLength(1);
    expect(after.harmTsd).not.toBeCloseTo(before.harmTsd, 3);
  });

  test('with a second goal in hand, the split company is credited for serving it', () => {
    const { organization } = organizationFor('organization/trailing-split-two-goals', undefined, unguardedGundabad);
    expect(organization.goals.length).toBeGreaterThanOrEqual(2);
    const current = organization.current();
    const big = [...current.companies].sort(
      (a, b) => b.characterIds.length - a.characterIds.length)[0];
    const others = current.companies.filter(c => c !== big);
    const split: Arrangement = {
      companies: [
        ...others,
        { ...big, characterIds: [big.characterIds[0]] },
        { ...big, characterIds: big.characterIds.slice(1) },
      ],
    };
    const before = organization.valueOf(current);
    const after = organization.valueOf(split);
    expect(before.assignments.length).toBe(1);
    expect(after.assignments.length).toBe(2);
    expect(after.opportunityTsd).toBeGreaterThan(before.opportunityTsd);
  });

  test('behind Mount Gundabad\'s Orcs the singleton serves nothing: both strikes tap him', () => {
    const { organization } = organizationFor('organization/trailing-split-two-goals');
    const current = organization.current();
    const big = [...current.companies].sort(
      (a, b) => b.characterIds.length - a.characterIds.length)[0];
    const others = current.companies.filter(c => c !== big);
    const split: Arrangement = {
      companies: [
        ...others,
        { ...big, characterIds: [big.characterIds[0]] },
        { ...big, characterIds: big.characterIds.slice(1) },
      ],
    };
    expect(organization.valueOf(split).assignments).toHaveLength(1);
  });
});

describe('the goal list', () => {
  test('a committed card is not also an opportunity', () => {
    const bare = organizationFor('organization/trailing-split-two-goals');
    const opportunityGoal = bare.organization.goals.find(g => !g.committed)!;
    expect(opportunityGoal).toBeDefined();

    const commitment: Commitment = {
      turn: bare.view.turnNumber,
      plans: [{
        id: `resources/${opportunityGoal.cardInstanceId as string}@${opportunityGoal.siteDefinitionId}`,
        module: 'resources',
        goal: {
          label: opportunityGoal.label,
          source: 'item',
          mp: 4,
          cardInstanceId: opportunityGoal.cardInstanceId as CardInstanceId,
          siteDefinitionId: opportunityGoal.siteDefinitionId,
        },
        payoffTsd: opportunityGoal.payoffTsd,
        deadline: bare.view.turnNumber + 6,
        requirements: [],
        steps: [],
      }],
      dropped: [],
    };
    const committed = computeOrganization(
      bare.view, cardPool, bare.standing, DEFAULT_TUNABLES, commitment);
    const forCard = committed.goals.filter(
      g => g.cardInstanceId === opportunityGoal.cardInstanceId);
    expect(forCard).toHaveLength(1);
    expect(forCard[0].committed).toBe(true);
    // Committed payoff is taken as-is — undiscounted.
    expect(forCard[0].discountedPayoffTsd).toBe(opportunityGoal.payoffTsd);
  });

  test('the cap binds deterministically and is reported', () => {
    const view = scenarioView(loadScenario('organization/trailing-split-two-goals'));
    const standing = computeStanding(view, model, DEFAULT_TUNABLES);
    const capped = withTunable(DEFAULT_TUNABLES, 'organizationGoalCap', 1);
    const organization = computeOrganization(view, cardPool, standing, capped, undefined);
    expect(organization.goals).toHaveLength(1);
    expect(organization.capBound).toBe(true);
    const value = organization.valueOf(organization.current());
    expect(JSON.stringify(value.rationale)).toContain('organizationGoalCap');
  });
});

// Bug report (game mtliimtw-yp56n5, turn 1, site phase): the AI sent Beorn to
// Thranduil's Halls to influence the Wood-elves and Legolas to Beorn's House
// to influence the Beornings — each losing the +2 direct-influence bonus his
// own card grants against the *other* faction. `bestFreeDi` was computed once
// per company from `effectiveStats.directInfluence` alone, which is identical
// for both DI-2 characters — the matching that decides `split-company` /
// `move-to-company` therefore could not tell the correctly-matched pairing
// from the swapped one and had no reason to prefer it.
describe('a company\'s free direct influence against a specific faction', () => {
  // Both sides already have a few points in every source, so a further
  // faction point still prices positive (at 0-0 the win-prob model reads flat
  // and every marginal is zero) without either faction being anywhere near
  // the CoE 10.3 diversity cap.
  const BALANCED = { character: 3, item: 3, faction: 3, ally: 3 };

  const BEORNINGS = 'test-beornings';
  const WOOD_ELVES = 'test-wood-elves';
  const BEORN = 'test-beorn';
  const LEGOLAS = 'test-legolas';
  const BEORNS_HOUSE = 'test-beorns-house';
  const THRANDUILS_HALLS = 'test-thranduils-halls';

  const POOL = {
    [BEORNINGS]: {
      name: 'Beornings', cardType: 'hero-resource-faction', marshallingPoints: 2,
      marshallingCategory: 'faction', influenceTarget: 9, playableAt: [{ site: 'Beorn’s House' }],
    },
    [WOOD_ELVES]: {
      name: 'Wood-elves', cardType: 'hero-resource-faction', marshallingPoints: 2,
      marshallingCategory: 'faction', influenceTarget: 9, playableAt: [{ site: 'Thranduil’s Halls' }],
    },
    [BEORN]: {
      name: 'Beorn', cardType: 'hero-character', marshallingPoints: 2, marshallingCategory: 'character',
      mind: 7, directInfluence: 2,
      effects: [{
        type: 'stat-modifier', stat: 'direct-influence', value: 2,
        when: { reason: 'faction-influence-check', 'faction.name': 'Beornings' },
      }],
    },
    [LEGOLAS]: {
      name: 'Legolas', cardType: 'hero-character', marshallingPoints: 2, marshallingCategory: 'character',
      mind: 6, directInfluence: 2,
      effects: [{
        type: 'stat-modifier', stat: 'direct-influence', value: 2,
        when: { reason: 'faction-influence-check', 'faction.name': 'Wood-elves' },
      }],
    },
    [BEORNS_HOUSE]: { name: 'Beorn’s House', cardType: 'hero-site', siteType: 'border-hold', playableResources: [] },
    [THRANDUILS_HALLS]: {
      name: 'Thranduil’s Halls', cardType: 'hero-site', siteType: 'border-hold', playableResources: [],
    },
  } as unknown as Readonly<Record<string, CardDefinition>>;

  /** A minimal untapped character in play, DI-2 either way — only the
   * bearer's own conditional effect (above) tells them apart. */
  function characterOf(instanceId: string, definitionId: string) {
    return {
      instanceId, definitionId, status: CardStatus.Untapped,
      items: [], allies: [], hazards: [], followers: [],
      effectiveStats: { prowess: 5, body: 8, directInfluence: 2, corruptionPoints: 0 },
    };
  }

  /** One character standing at Beorn's House, the other at Thranduil's Halls. */
  function viewWith(atBeornsHouse: 'beorn' | 'legolas'): PlayerView {
    const [houseCharacter, hallsCharacter] = atBeornsHouse === 'beorn'
      ? [{ id: 'beorn', def: BEORN }, { id: 'legolas', def: LEGOLAS }]
      : [{ id: 'legolas', def: LEGOLAS }, { id: 'beorn', def: BEORN }];
    return {
      self: {
        id: 'p1',
        alignment: 'wizard',
        marshallingPoints: testMarshallingPoints(BALANCED),
        hand: [
          { instanceId: 'card-beornings', definitionId: BEORNINGS },
          { instanceId: 'card-wood-elves', definitionId: WOOD_ELVES },
        ],
        characters: {
          [houseCharacter.id]: characterOf(houseCharacter.id, houseCharacter.def),
          [hallsCharacter.id]: characterOf(hallsCharacter.id, hallsCharacter.def),
        },
        companies: [
          {
            id: 'company-house', characters: [houseCharacter.id],
            currentSite: { instanceId: 'site-house', definitionId: BEORNS_HOUSE },
          },
          {
            id: 'company-halls', characters: [hallsCharacter.id],
            currentSite: { instanceId: 'site-halls', definitionId: THRANDUILS_HALLS },
          },
        ],
        cardsInPlay: [],
        siteDeck: [],
        generalInfluence: 20,
        generalInfluenceUsed: 0,
      },
      opponent: {
        marshallingPoints: testMarshallingPoints(BALANCED),
        characters: {}, cardsInPlay: [], discardPile: [], killPile: [], outOfPlayPile: [],
      },
      turnNumber: 1,
    } as unknown as PlayerView;
  }

  test('the matched pairing (each bearer at the faction he boosts) outscores the swapped one', () => {
    const model = loadWinProbModel();
    const matched = viewWith('beorn'); // Beorn at Beorn's House, Legolas at Thranduil's Halls
    const swapped = viewWith('legolas'); // Legolas at Beorn's House, Beorn at Thranduil's Halls

    const matchedOrg = computeOrganization(
      matched, POOL, computeStanding(matched, model, DEFAULT_TUNABLES), DEFAULT_TUNABLES, undefined);
    const swappedOrg = computeOrganization(
      swapped, POOL, computeStanding(swapped, model, DEFAULT_TUNABLES), DEFAULT_TUNABLES, undefined);

    const matchedValue = matchedOrg.valueOf(matchedOrg.current());
    const swappedValue = swappedOrg.valueOf(swappedOrg.current());

    // Pre-fix, `bestFreeDi` read only `effectiveStats.directInfluence` — 2 for
    // either character — so the two arrangements priced identically and the
    // matching had no way to prefer the one that actually lands the bonus.
    expect(matchedValue.opportunityTsd).toBeGreaterThan(swappedValue.opportunityTsd);

    const checkPOf = (value: typeof matchedValue, label: string): number =>
      value.assignments.find(a => a.goal.label.includes(label))!.p;
    expect(checkPOf(matchedValue, 'Beornings')).toBeGreaterThan(checkPOf(swappedValue, 'Beornings'));
    expect(checkPOf(matchedValue, 'Wood-elves')).toBeGreaterThan(checkPOf(swappedValue, 'Wood-elves'));
  });
});

describe('a company the engine will not let move', () => {
  /** Instance ID of the named character in the view. */
  function characterNamed(view: PlayerView, name: string): string {
    const character = Object.values(view.self.characters).find(
      c => (cardPool[c.definitionId] as unknown as { name?: string } | undefined)?.name === name);
    expect(character).toBeDefined();
    return character!.instanceId as string;
  }

  /** The current arrangement with `peeled` split out of its company. */
  function splitOff(arrangement: Arrangement, peeled: string): Arrangement {
    return {
      companies: arrangement.companies.flatMap(company =>
        (company.characterIds as readonly string[]).includes(peeled)
          ? [
            { ...company, characterIds: company.characterIds.filter(id => (id as string) !== peeled) },
            { ...company, characterIds: [peeled as CardInstanceId] },
          ]
          : [company]),
    };
  }

  test('two leaders: the stranded company serves nothing, and splitting a leader off scores above staying', () => {
    // Bug report muw4vwzc-b0h15y: Troll-chief and Orc Captain started in one
    // company at Dol Guldur, which can never declare movement (CoE 2.II.3.1.3).
    // The potential credited it with routes it could not walk and priced the
    // first split as pure extra harm, so the agent kept it together all game.
    const { view, organization } = organizationFor('organization/two-leaders-stranded');
    const current = organization.current();
    const before = organization.valueOf(current);
    expect(before.assignments).toHaveLength(0);

    const after = organization.valueOf(splitOff(current, characterNamed(view, 'Orc Captain')));
    expect(after.assignments.length).toBeGreaterThan(0);
    expect(after.u).toBeGreaterThan(before.u);
  });

  test('a Ringwraith with non-Ringwraiths: splitting part of the company off scores above staying', () => {
    // Same game, turn 14: Akhôrahil joined the stranded company, which now
    // breaks CoE 2.II.2.1.R3 too. The game is lost enough that W is flat, so
    // the expected TSD carries the comparison.
    const { view, organization } = organizationFor('organization/ringwraith-mixed-stranded');
    const current = organization.current();
    const before = organization.valueOf(current);
    expect(before.assignments).toHaveLength(0);

    const after = organization.valueOf(
      splitOff(current, characterNamed(view, 'Akhôrahil the Ringwraith')));
    expect(after.expectedTsd).toBeGreaterThan(before.expectedTsd);
    expect(after.u).toBeGreaterThanOrEqual(before.u);
  });

  test('a Ringwraith holding a follower: un-stacking him, and splitting the Ringwraith off, score above staying', () => {
    // Bug report 23d75d5a00096d79 (game mw4o7cmo-95owwb): Bûrat is Dwar's
    // follower, so a split of Dwar takes Bûrat along and the company stays
    // mixed. The stranded price peeled single characters — a floor no real
    // split reached — so every split scored below passing, as did moving
    // Bûrat to general influence, and the company never left Dol Guldur.
    const { view, organization } = organizationFor('organization/ringwraith-follower-stranded');
    const current = organization.current();
    const before = organization.valueOf(current);
    expect(before.assignments).toHaveLength(0);
    const dwar = characterNamed(view, 'Dwar the Ringwraith');
    const burat = characterNamed(view, 'Bûrat');
    expect(view.self.characters[dwar as CardInstanceId].followers).toContain(burat);

    // Un-stacking Bûrat makes the cheap split reachable.
    const unstacked: Arrangement = { ...current, controllers: { [burat]: 'general' } };
    expect(organization.valueOf(unstacked).u).toBeGreaterThan(before.u);

    // Splitting Dwar off as the engine does it — Bûrat goes with him — frees
    // the rest of the company, so it no longer scores below staying (it did:
    // the old floor was out of its reach). With no goal in reach here it ties.
    const withFollower: Arrangement = {
      companies: current.companies.flatMap(company => [
        { ...company, characterIds: company.characterIds.filter(id => id !== dwar && id !== burat) },
        { ...company, characterIds: [dwar, burat] as CardInstanceId[] },
      ]),
    };
    expect(organization.valueOf(withFollower).u).toBeGreaterThanOrEqual(before.u - 1e-12);

    // And once Bûrat is un-stacked, splitting Dwar alone is better still.
    const dwarAlone = organization.valueOf({ ...splitOff(current, dwar), controllers: { [burat]: 'general' } });
    expect(dwarAlone.u).toBeGreaterThan(organization.valueOf(withFollower).u);
  });
});

describe.each([
  // Discarded on arriving outside his regions (`company-arrives-at-site`).
  { name: 'Treebeard', definitionId: 'tw-353' },
  // Regression: a bug report (marric1976) described H2 going to great
  // lengths to play Mistress Lobelia, then moving her company to a site she
  // may not go to the very next turn, discarding her. Her restriction is a
  // `bearer-company-moves` discard gated on the destination, which
  // `allyLossOnArrival` only recognised in its `company-arrives-at-site` form
  // (Treebeard's), so her company was credited with goals that cost her.
  { name: 'Mistress Lobelia', definitionId: 'dm-178' },
])('allies pinned to their home regions ($name)', ({ definitionId }) => {
  // The scenario's board, with a restricted ally placed on one member of the
  // company that serves a goal somewhere the ally would be discarded.
  function pinned() {
    const base = scenarioView(loadScenario('organization/trailing-split-two-goals'));
    const standing0 = computeStanding(base, model, DEFAULT_TUNABLES);
    const plain = computeOrganization(base, cardPool, standing0, DEFAULT_TUNABLES, undefined);
    const current = plain.current();
    const served = plain.valueOf(current).assignments.find(a =>
      current.companies[a.companyIndex].characterIds.length >= 2
      && a.goal.siteDefinitionId !== undefined
      && a.goal.siteDefinitionId !== current.companies[a.companyIndex].currentSiteDefinitionId);
    expect(served).toBeDefined();
    const company = current.companies[served!.companyIndex];
    const holder = company.characterIds[0] as string;
    const view = JSON.parse(JSON.stringify(base)) as PlayerView;
    const character = view.self.characters[holder as CardInstanceId];
    (character.allies as unknown as { instanceId: string; definitionId: string; status: CardStatus }[])
      .push({ instanceId: 'test-pinned-ally', definitionId, status: CardStatus.Untapped });
    const standing = computeStanding(view, model, DEFAULT_TUNABLES);
    const organization = computeOrganization(view, cardPool, standing, DEFAULT_TUNABLES, undefined);
    return { organization, company, holder, goalId: served!.goal.id, plain, current };
  }

  test('the company keeping him is not credited with the goal, and leaving him behind is', () => {
    const { organization, company, holder, goalId, current } = pinned();
    const rest = current.companies.filter(c => c !== company);
    const together = organization.valueOf({ companies: [...rest, company] });
    const apart = organization.valueOf({
      companies: [
        ...rest,
        { ...company, characterIds: [holder as CardInstanceId] },
        { ...company, characterIds: company.characterIds.filter(id => (id as string) !== holder) },
      ],
    });
    const servesGoal = (value: typeof together) => value.assignments.some(a => a.goal.id === goalId);
    expect(servesGoal(together)).toBe(false);
    expect(servesGoal(apart)).toBe(true);
    expect(apart.opportunityTsd).toBeGreaterThan(together.opportunityTsd);
  });

  test('the same goal stays credited on a board with no restricted ally', () => {
    const { plain, current, goalId } = pinned();
    expect(plain.valueOf(current).assignments.some(a => a.goal.id === goalId)).toBe(true);
  });
});

describe('a site whose automatic attacks tap everyone who walks in', () => {
  // Game mwk7rt81, turn 24: the Old Troll split off on his own was credited
  // with Thong of Fire at Framsburg at 100% — but Framsburg's automatic attack
  // assigns its strike to him, he taps to face it, and nobody is left to tap
  // for the item.
  const scenarioId = 'organization/lone-troll-at-framsburg';
  const framsburgGoal = (label: string) => label.includes('Framsburg');

  function splitOffOldTroll() {
    const { view, organization } = organizationFor(scenarioId);
    const oldTroll = Object.values(view.self.characters).find(
      c => cardPool[c.definitionId]?.name === 'Old Troll')!;
    const current = organization.current();
    const home = current.companies.find(c => c.characterIds.includes(oldTroll.instanceId))!;
    const split: Arrangement = {
      companies: [
        ...current.companies.filter(c => c !== home),
        { ...home, characterIds: home.characterIds.filter(id => id !== oldTroll.instanceId) },
        { ...home, characterIds: [oldTroll.instanceId] },
      ],
    };
    return { organization, oldTroll, value: organization.valueOf(split) };
  }

  test('Framsburg\'s item is one of the goals', () => {
    const { organization } = organizationFor(scenarioId);
    expect(organization.goals.some(g => framsburgGoal(g.label))).toBe(true);
  });

  test('a company of the Old Troll alone is not credited with it', () => {
    const { value } = splitOffOldTroll();
    const lone = value.assignments.find(a => a.companyLabel === 'Old Troll');
    expect(lone === undefined || !framsburgGoal(lone.goal.label)).toBe(true);
  });

  test('a company that keeps a character untapped behind the attack still is', () => {
    const { organization } = organizationFor(scenarioId);
    const value = organization.valueOf(organization.current());
    expect(value.assignments.some(a => framsburgGoal(a.goal.label) && a.p > 0)).toBe(true);
  });
});
