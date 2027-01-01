/**
 * @module ai/h2/modules/characters/characters.test
 *
 * A character is a score, a cost and a capability at once. These tests pin the
 * part that is exact — the points, priced per source — and the part that is
 * deliberately *not* priced, because reporting the mind cost without inventing
 * a value for what it displaces is the honest shape until the roster plan
 * exists.
 */

import { describe, test, expect } from 'vitest';
import { CardStatus, loadCardPool } from '@meccg/shared';
import type { CardDefinition, GameAction, PlayerView } from '@meccg/shared';
import type { ModuleContext } from '../../core/types.js';
import type { Commitment } from '../../core/plan.js';
import { DEFAULT_TUNABLES, withTunable } from '../../core/tunables.js';
import { computeStanding } from '../../services/standing.js';
import { testMarshallingPoints, testWinProbModel } from '../../test-support.js';
import { loadScenario, scenarioView } from '../../scenario-store.js';
import { loadWinProbModel } from '../../core/winprob.js';
import { charactersModule } from './characters.js';
import { musterDispersesExposure } from '../../services/organization.js';

const SCORER = 'tw-scorer';
const CHEAP = 'tw-cheap';
/** A faction an influence attempt could bring in — what free influence is *for*. */
const FACTION = 'tw-faction';
/** An avatar: `mind: null` is what `isAvatarCharacter` keys on, MP left at zero on purpose. */
const AVATAR = 'tw-avatar';
/** A low-mind follower to stack and un-stack. */
const FOLLOWER = 'tw-follower';
/** The site the company stands on, where the faction is playable. */
const SITE = 'tw-site';

const POOL = {
  [SCORER]: { cardType: 'hero-character', name: 'Elrond', marshallingPoints: 3, marshallingCategory: 'character', mind: 8 },
  [CHEAP]: { cardType: 'hero-character', name: 'A Hobbit', marshallingPoints: 0, marshallingCategory: 'character', mind: 1 },
  [FOLLOWER]: { cardType: 'hero-character', name: 'Bilbo', marshallingPoints: 0, marshallingCategory: 'character', mind: 2 },
  [FACTION]: {
    name: 'Rangers of the North', cardType: 'hero-resource-faction', marshallingPoints: 3,
    marshallingCategory: 'faction', influenceTarget: 10, playableAt: [{ site: 'Test Hold' }],
  },
  [AVATAR]: {
    name: 'Saruman', cardType: 'hero-character', marshallingPoints: 0, marshallingCategory: 'character', mind: null,
  },
  [SITE]: {
    name: 'Test Hold', cardType: 'hero-site', siteType: 'border-hold', playableResources: [],
  },
} as unknown as Readonly<Record<string, CardDefinition>>;

/** A play action naming a card in hand. */
function play(definitionId: string): GameAction {
  return { type: 'play-character', cardInstanceId: `card-${definitionId}` } as unknown as GameAction;
}

/**
 * A context with three characters in hand, a two-character company in play at
 * a site, and the follower either stacked under the influencer or held by
 * general influence — the two starting points of a `move-to-influence`.
 */
function contextWith(
  self: Record<string, number>,
  opponent: Record<string, number>,
  used = 4,
  follower: 'stacked' | 'general' = 'stacked',
): ModuleContext {
  const view = {
    self: {
      id: 'p1',
      marshallingPoints: testMarshallingPoints(self),
      hand: [SCORER, CHEAP, AVATAR].map(d => ({ instanceId: `card-${d}`, definitionId: d })),
      characters: {
        'held-1': {
          instanceId: 'held-1',
          definitionId: SCORER,
          status: CardStatus.Untapped,
          items: [], allies: [], hazards: [],
          followers: follower === 'stacked' ? ['held-2'] : [],
          effectiveStats: { prowess: 5, body: 7, directInfluence: 3, corruptionPoints: 0 },
        },
        'held-2': {
          instanceId: 'held-2',
          definitionId: FOLLOWER,
          status: CardStatus.Untapped,
          items: [], allies: [], hazards: [], followers: [],
          effectiveStats: { prowess: 1, body: 9, directInfluence: 0, corruptionPoints: 0 },
        },
      },
      companies: [{
        id: 'company',
        characters: ['held-1', 'held-2'],
        currentSite: { instanceId: 'site-1', definitionId: SITE },
      }],
      cardsInPlay: [],
      siteDeck: [],
      generalInfluence: 20,
      generalInfluenceUsed: used,
    },
    opponent: {
      marshallingPoints: testMarshallingPoints(opponent),
      characters: {}, cardsInPlay: [], discardPile: [], killPile: [], outOfPlayPile: [],
    },
    turnNumber: 20,
  } as unknown as PlayerView;
  return {
    view,
    cardPool: POOL,
    legalActions: [play(SCORER)],
    tunables: DEFAULT_TUNABLES,
    standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
  };
}

const BALANCED = { character: 3, item: 3, faction: 3, ally: 3 };

describe('playing a character', () => {
  test('is worth what a point in the character source is worth', () => {
    const evaluation = charactersModule.evaluate(play(SCORER), contextWith(BALANCED, BALANCED))!;
    expect(evaluation.expectedTsd).toBeGreaterThan(0);
  });

  test('is worth only its points as potential when the character source is capped', () => {
    // The cap reads the score as it stands; it lifts once another source
    // scores, so the points count at face value, discounted as potential.
    const capped = contextWith({ character: 8, item: 2, faction: 2, ally: 2 }, BALANCED);
    expect(capped.standing.marginal.character).toBe(0);
    const evaluation = charactersModule.evaluate(play(SCORER), capped)!;
    const points = (POOL[SCORER] as unknown as { marshallingPoints: number }).marshallingPoints;
    expect(evaluation.expectedTsd).toBeCloseTo(
      DEFAULT_TUNABLES.potentialDiscount * points + DEFAULT_TUNABLES.potentialDiscount * DEFAULT_TUNABLES.characterInPlayTsd, 5);
    expect(JSON.stringify(evaluation.rationale)).toContain('counted as potential instead');
  });

  test('a character with no points is worth its presence, not negative', () => {
    // Playing it costs mind, but mind is reported rather than priced — so the
    // module must not quietly charge for it. What it is worth is one more
    // character in play (`characterInPlayTsd`), discounted as potential.
    const evaluation = charactersModule.evaluate(play(CHEAP), contextWith(BALANCED, BALANCED))!;
    expect(evaluation.expectedTsd).toBeCloseTo(DEFAULT_TUNABLES.potentialDiscount * DEFAULT_TUNABLES.characterInPlayTsd, 5);
    expect(JSON.stringify(evaluation.rationale)).toContain('one more character in play');
  });

  test('reports the mind against what the pool has left, without pricing it', () => {
    const evaluation = charactersModule.evaluate(play(SCORER), contextWith(BALANCED, BALANCED, 13))!;
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('7 of 20 general influence free');
    expect(text).toContain('reported, not priced');
    expect(evaluation.assumptions.some(a => a.includes('reported but not priced'))).toBe(true);
  });

  // Bug report: an AI opponent never played their wizard (Saruman) across
  // several games. Saruman is the avatar (`mind: null`) and, like most
  // avatars, carries 0 marshalling points — its value is in what it unlocks,
  // not its MP. `characterPlayedThisTurn` (CoE 2.II.2) allows only one
  // character played per turn, so without a floor for the avatar, a
  // positive-MP non-avatar always won the slot and the avatar sat in hand for
  // the rest of the game (game msyie3gw-umgdub, turns 2-5).
  test('an avatar with no points still outscores a cheap non-avatar', () => {
    const context = contextWith(BALANCED, BALANCED);
    const avatarEval = charactersModule.evaluate(play(AVATAR), context)!;
    const cheapEval = charactersModule.evaluate(play(CHEAP), context)!;
    expect(avatarEval.expectedTsd).toBeGreaterThan(cheapEval.expectedTsd);
    expect(avatarEval.expectedTsd).toBeGreaterThan(0);
  });

  test('prices the avatar floor by the avatarInPlayTsd tunable, and only for the avatar', () => {
    const avatarEval = charactersModule.evaluate(play(AVATAR), contextWith(BALANCED, BALANCED))!;
    expect(avatarEval.expectedTsd).toBe(DEFAULT_TUNABLES.avatarInPlayTsd);
    const text = JSON.stringify(avatarEval.rationale);
    expect(text).toContain('avatar floor');
    expect(text).toContain('sideboard access');

    // A non-avatar gets no floor — only the presence every character has.
    const cheapEval = charactersModule.evaluate(play(CHEAP), contextWith(BALANCED, BALANCED))!;
    expect(cheapEval.expectedTsd).toBeCloseTo(DEFAULT_TUNABLES.potentialDiscount * DEFAULT_TUNABLES.characterInPlayTsd, 5);
  });
});

describe('the general influence reserve (off by default)', () => {
  // Strong players keep free general influence against Muster Disperses and
  // Call of Home. Gated against the Heuristics-1 agent, a reserve of 5 cost
  // 2–31 Elo per deck pair and 9 more, so it ships off; the mechanism stays.
  test('a play that would leave less than the reserve is not made', () => {
    const tunables = { ...DEFAULT_TUNABLES, generalInfluenceReserveSafe: 15, generalInfluenceReserveRisky: 15 };
    const context = { ...contextWith(BALANCED, BALANCED), tunables };
    const evaluation = charactersModule.evaluate(play(SCORER), context)!;
    expect(evaluation.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('not played');
  });
});

describe('whose influence a played character goes under', () => {
  /** Engine-shaped play of a hand card under `controlledBy`. */
  function playUnder(definitionId: string, controlledBy: string): GameAction {
    return {
      type: 'play-character', characterInstanceId: `card-${definitionId}`, atSite: 'site-1', controlledBy,
    } as unknown as GameAction;
  }

  /** The fixture with a 3-MP faction already in play. */
  function withFactionInPlay(context: ModuleContext): ModuleContext {
    (context.view.self as unknown as { cardsInPlay: unknown[] }).cardsInPlay
      .push({ instanceId: 'faction-1', definitionId: FACTION });
    return context;
  }

  test('a follower play beats the same character under general influence when nothing needs the holder', () => {
    const context = contextWith(BALANCED, BALANCED, 4, 'general');
    const general = charactersModule.evaluate(playUnder(CHEAP, 'general'), context)!;
    const follower = charactersModule.evaluate(playUnder(CHEAP, 'held-1'), context)!;
    expect(follower.utility).toBeGreaterThan(general.utility);
    expect(follower.expectedTsd - general.expectedTsd).toBeCloseTo(DEFAULT_TUNABLES.followerPlayTsd, 9);
    expect(JSON.stringify(follower.rationale)).toContain('whose influence holds him');
  });

  test('a general-influence play that crowds out a waiting MP character costs the headroom', () => {
    // 8 of 20 free fits Elrond (mind 8); the hobbit under general influence
    // leaves 7 and blocks him, under the leader's direct influence it does not.
    const context = contextWith(BALANCED, BALANCED, 12, 'general');
    const general = charactersModule.evaluate(playUnder(CHEAP, 'general'), context)!;
    const follower = charactersModule.evaluate(playUnder(CHEAP, 'held-1'), context)!;
    expect(follower.expectedTsd - general.expectedTsd).toBeGreaterThan(DEFAULT_TUNABLES.followerPlayTsd);
  });

  test('a general-influence play that exposes a faction to Muster Disperses costs the exposure', () => {
    // A hand with no MP character, so the headroom term is silent and only
    // the exposure separates the variants.
    const context = withFactionInPlay(contextWith(BALANCED, BALANCED, 12, 'general'));
    const self = context.view.self as unknown as { hand: { definitionId: string }[] };
    self.hand = self.hand.filter(card => card.definitionId === CHEAP);
    const general = charactersModule.evaluate(playUnder(CHEAP, 'general'), context)!;
    const follower = charactersModule.evaluate(playUnder(CHEAP, 'held-1'), context)!;
    expect(follower.expectedTsd - general.expectedTsd).toBeGreaterThan(DEFAULT_TUNABLES.followerPlayTsd);
    expect(JSON.stringify(general.rationale)).toContain('Muster Disperses');
  });

  test('the general-influence variant wins when the holder must keep his influence for a committed faction', () => {
    const base = contextWith(BALANCED, BALANCED, 4, 'general');
    (base.view.self.hand as unknown as { instanceId: string; definitionId: string }[])
      .push({ instanceId: `card-${FACTION}`, definitionId: FACTION });
    const commitment: Commitment = {
      turn: base.view.turnNumber,
      plans: [{
        id: `factions/card-${FACTION}@${SITE}`,
        module: 'factions',
        goal: {
          label: 'influence Rangers of the North at Test Hold',
          source: 'faction',
          mp: 3,
          cardInstanceId: `card-${FACTION}` as unknown as never,
          siteDefinitionId: SITE,
        },
        payoffTsd: 3,
        deadline: base.view.turnNumber + 6,
        requirements: [],
        steps: [],
      }],
      dropped: [],
    };
    const context = { ...base, commitment };
    const general = charactersModule.evaluate(playUnder(CHEAP, 'general'), context)!;
    const follower = charactersModule.evaluate(playUnder(CHEAP, 'held-1'), context)!;
    expect(general.utility).toBeGreaterThan(follower.utility);
  });

  test('Muster Disperses exposure falls as unused general influence rises, and is gone at 9', () => {
    const context = withFactionInPlay(contextWith(BALANCED, BALANCED));
    const exposure = (free: number): number =>
      musterDispersesExposure(context.view, context.cardPool, context.standing, DEFAULT_TUNABLES, free);
    expect(exposure(0)).toBeGreaterThan(0);
    for (let free = 0; free < 12; free++) expect(exposure(free + 1)).toBeLessThanOrEqual(exposure(free));
    expect(exposure(9)).toBe(0);
    expect(musterDispersesExposure(context.view, context.cardPool, context.standing,
      withTunable(DEFAULT_TUNABLES, 'giExposureWeight', 0), 0)).toBe(0);
  });
});

describe('changing controller', () => {
  // Engine-shaped: `move-to-influence` names the character and the new
  // controller (`'general'`, or the holder it becomes a follower of).
  const unstack = {
    type: 'move-to-influence', characterInstanceId: 'held-2', controlledBy: 'general',
  } as unknown as GameAction;
  const stack = {
    type: 'move-to-influence', characterInstanceId: 'held-2', controlledBy: 'held-1',
  } as unknown as GameAction;

  /** The faction card, appended to the fixture hand. */
  function withFactionInHand(context: ModuleContext): ModuleContext {
    const hand = context.view.self.hand as unknown as { instanceId: string; definitionId: string }[];
    hand.push({ instanceId: `card-${FACTION}`, definitionId: FACTION });
    return context;
  }

  test('moves no marshalling points, and with nothing to spend influence on it is free', () => {
    const evaluation = charactersModule.evaluate(unstack, contextWith(BALANCED, BALANCED))!;
    expect(evaluation.expectedTsd).toBeCloseTo(0, 9);
    expect(Math.abs(evaluation.utility)).toBeLessThan(1e-9);
    expect(JSON.stringify(evaluation.rationale)).toContain('marshalling points moved');
  });

  test('declines an action without the engine\'s controlledBy field', () => {
    const malformed = { type: 'move-to-influence', characterInstanceId: 'held-2' } as unknown as GameAction;
    expect(charactersModule.evaluate(malformed, contextWith(BALANCED, BALANCED))).toBeNull();
  });

  test('reports the direct influence at stake, since that is what factions spend', () => {
    const evaluation = charactersModule.evaluate(unstack, contextWith(BALANCED, BALANCED))!;
    expect(JSON.stringify(evaluation.rationale)).toContain('reducer-site.ts');
  });

  test('un-stacking toward a faction in hand prices positive', () => {
    // The follower's mind returns to the holder's direct influence, the
    // faction's check gets easier, and the matching's checkP pays for it.
    const context = withFactionInHand(contextWith(BALANCED, BALANCED));
    const evaluation = charactersModule.evaluate(unstack, context)!;
    expect(evaluation.utility).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('Rangers of the North');
  });

  test('stacking below a committed faction\'s need prices negative', () => {
    // "Leave direct influence free for factions" — priced, not hard-coded:
    // no reservation rule exists, the stacking simply drops checkP on a
    // committed plan's goal and loses more than the headroom it buys.
    const base = withFactionInHand(contextWith(BALANCED, BALANCED, 4, 'general'));
    const commitment: Commitment = {
      turn: base.view.turnNumber,
      plans: [{
        id: `factions/card-${FACTION}@${SITE}`,
        module: 'factions',
        goal: {
          label: 'influence Rangers of the North at Test Hold',
          source: 'faction',
          mp: 3,
          cardInstanceId: `card-${FACTION}` as unknown as never,
          siteDefinitionId: SITE,
        },
        payoffTsd: 3,
        deadline: base.view.turnNumber + 6,
        requirements: [],
        steps: [],
      }],
      dropped: [],
    };
    const evaluation = charactersModule.evaluate(stack, { ...base, commitment })!;
    expect(evaluation.utility).toBeLessThan(0);
  });

  test('stacking is credited when a blocked MP character waits in hand', () => {
    // 7 of 20 general influence free: Elrond (mind 8) does not fit. Stacking
    // the mind-2 follower under the influencer frees enough, and the
    // headroom term credits the arrangement for it.
    const context = contextWith(BALANCED, BALANCED, 13, 'general');
    const evaluation = charactersModule.evaluate(stack, context)!;
    expect(evaluation.utility).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('headroom');
  });

  test('stacking keeps room for an MP character still in the deck, when the deck is priced', () => {
    // The same 7 free and the same blocked Elrond, but in the deck instead of
    // the hand: humans stacked followers in 735 recorded windows to the AI's
    // 63, mostly with no character waiting to be played.
    const deckOnly = (weight: number): ModuleContext => {
      const context = contextWith(BALANCED, BALANCED, 13, 'general');
      const self = context.view.self as unknown as Record<string, unknown[]>;
      self.hand = self.hand.filter(card => (card as { definitionId: string }).definitionId !== SCORER);
      for (const pile of ['discardPile', 'sideboard', 'killPile', 'outOfPlayPile']) self[pile] = [];
      return {
        ...context,
        // A second Elrond-shaped card: the one in play is seen, so the deck's
        // copy of that definition would be counted out.
        cardPool: { ...POOL, 'tw-drawn': { ...POOL[SCORER], name: 'Glorfindel' } } as typeof POOL,
        tunables: withTunable(DEFAULT_TUNABLES, 'deckHeadroomWeight', weight),
        ownDeck: { playDeck: ['tw-drawn', CHEAP, CHEAP, CHEAP], draftPool: [] },
      };
    };
    const priced = charactersModule.evaluate(stack, deckOnly(1))!;
    const unpriced = charactersModule.evaluate(stack, deckOnly(0))!;
    expect(priced.utility).toBeGreaterThan(0);
    expect(JSON.stringify(priced.rationale)).toContain('still in the deck');
    expect(unpriced.utility).toBeLessThan(priced.utility);
  });

  test('stack and unstack are exactly free, at every posture', () => {
    // The same undo property the shape actions carry, for `move-to-influence`
    // pairs: the stack evaluated where the follower is general, the unstack
    // where he is stacked (the position the stack produces — the pool has his
    // mind back, the holder's direct influence is spent).
    for (const riskOverride of [undefined, 0.8, -0.8]) {
      const stackContext = withFactionInHand(contextWith(BALANCED, BALANCED, 6, 'general'));
      const unstackContext = withFactionInHand(contextWith(BALANCED, BALANCED, 4, 'stacked'));
      const stacked = charactersModule.evaluate(stack, {
        ...stackContext,
        standing: computeStanding(stackContext.view, testWinProbModel(), DEFAULT_TUNABLES, riskOverride),
      })!;
      const unstacked = charactersModule.evaluate(unstack, {
        ...unstackContext,
        standing: computeStanding(unstackContext.view, testWinProbModel(), DEFAULT_TUNABLES, riskOverride),
      })!;
      expect(Math.abs(stacked.utility + unstacked.utility),
        `risk ${riskOverride ?? 'fitted'}`).toBeLessThan(1e-9);
      expect(Math.abs(stacked.expectedTsd + unstacked.expectedTsd),
        `risk ${riskOverride ?? 'fitted'}`).toBeLessThan(1e-9);
    }
  });
});

describe('what it declines', () => {
  test('an action naming a character it cannot find', () => {
    const unknown = { type: 'play-character', cardInstanceId: 'nope' } as unknown as GameAction;
    expect(charactersModule.evaluate(unknown, contextWith(BALANCED, BALANCED))).toBeNull();
  });
});

describe('company shape', () => {
  test('splitting is priced by the harm the two shapes invite, and they differ', () => {
    // The hazard limit is the company size, so shape decides both how many
    // slots the opponent gets and what they are aimed at. A module that scored
    // every split alike would have no opinion about which character to send.
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const company = [...view.self.companies].sort((a, b) => b.characters.length - a.characters.length)[0];
    expect(company.characters.length).toBeGreaterThan(2);

    const scores = company.characters.map(characterId => charactersModule.evaluate({
      type: 'split-company', sourceCompanyId: company.id, characterId,
    } as unknown as GameAction, context)!.expectedTsd);
    expect(Math.max(...scores)).toBeGreaterThan(Math.min(...scores));
  });

  test('merging is the same comparison run the other way', () => {
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    if (view.self.companies.length < 2) return;
    const [a, b] = view.self.companies;
    const merged = charactersModule.evaluate({
      type: 'merge-companies', sourceCompanyId: a.id, targetCompanyId: b.id,
    } as unknown as GameAction, context);
    expect(merged).not.toBeNull();
    expect(JSON.stringify(merged!.rationale)).toContain('hazard slot');
  });

  test('merging A into B is worth exactly what merging B into A is', () => {
    // Same resulting company, so the same number. It was not: +2.61% one way
    // and +2.30% the other, because the harm model read the roster in list
    // order. That asymmetry is what let the agent loop.
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const context: ModuleContext = {
      view,
      cardPool: loadCardPool(),
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    if (view.self.companies.length < 2) return;
    const [a, b] = view.self.companies;
    const forward = charactersModule.evaluate({
      type: 'merge-companies', sourceCompanyId: a.id, targetCompanyId: b.id,
    } as unknown as GameAction, context)!;
    const backward = charactersModule.evaluate({
      type: 'merge-companies', sourceCompanyId: b.id, targetCompanyId: a.id,
    } as unknown as GameAction, context)!;
    expect(forward.expectedTsd).toBeCloseTo(backward.expectedTsd, 9);
  });

  test('splitting and merging the same pair are exact opposites', () => {
    // The property that stops the agent doing a thing and its undo forever:
    // shape utility has to be a difference of one potential over the whole
    // company set, so any accepted change strictly lowers it and the finitely
    // many shapes cannot be cycled.
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const company = [...view.self.companies].sort((a, b) => b.characters.length - a.characters.length)[0];
    expect(company.characters.length).toBeGreaterThan(1);
    const characterId = company.characters[0];

    const split = charactersModule.evaluate({
      type: 'split-company', sourceCompanyId: company.id, characterId,
    } as unknown as GameAction, context)!;

    // The merge that undoes it, evaluated against a view where the split has
    // happened: the two halves as separate companies.
    const departing = new Set<string>([characterId as string]);
    for (const follower of view.self.characters[characterId]?.followers ?? []) {
      departing.add(follower as string);
    }
    const stays = company.characters.filter(id => !departing.has(id as string));
    const goes = company.characters.filter(id => departing.has(id as string));
    const afterSplit = {
      ...view,
      self: {
        ...view.self,
        companies: [
          ...view.self.companies.filter(c => c.id !== company.id),
          { ...company, id: 'company-stay', characters: stays },
          { ...company, id: 'company-go', characters: goes },
        ],
      },
    } as unknown as typeof view;
    const mergeBack = charactersModule.evaluate({
      type: 'merge-companies', sourceCompanyId: 'company-go', targetCompanyId: 'company-stay',
    } as unknown as GameAction, { ...context, view: afterSplit })!;

    expect(mergeBack.expectedTsd).toBeCloseTo(-split.expectedTsd, 6);
  });

  test('declines a shape change it cannot resolve', () => {
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const context: ModuleContext = {
      view,
      cardPool: loadCardPool(),
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    expect(charactersModule.evaluate({
      type: 'merge-companies', sourceCompanyId: 'nope', targetCompanyId: 'also-nope',
    } as unknown as GameAction, context)).toBeNull();
  });
});

describe('the organization potential', () => {
  const cardPool = loadCardPool();
  // The shipped model: the potential integrates the real fitted curvature,
  // and these scenarios were built to exercise exactly that.
  const model = loadWinProbModel();

  /**
   * The pool with Mount Gundabad's automatic attack struck out: both goals of
   * the `trailing-split-*` scenarios sit behind two Orc strikes that tap any
   * singleton, so without this no split there serves a second goal at all.
   */
  const unguardedGundabad: Readonly<Record<string, CardDefinition>> = {
    ...cardPool,
    'tw-416': { ...cardPool['tw-416'], automaticAttacks: [] } as unknown as CardDefinition,
  };

  /** Context for a scenario at an optionally forced risk posture. */
  function scenarioContext(
    id: string,
    riskOverride?: number,
    pool: Readonly<Record<string, CardDefinition>> = cardPool,
  ): ModuleContext {
    const view = scenarioView(loadScenario(id));
    return {
      view,
      cardPool: pool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, model, DEFAULT_TUNABLES, riskOverride),
    };
  }

  /** The best split of the largest company, through the module. */
  function bestSplitUtility(context: ModuleContext): number {
    const company = [...context.view.self.companies].sort(
      (a, b) => b.characters.length - a.characters.length)[0];
    const utilities = company.characters.map(characterId => charactersModule.evaluate({
      type: 'split-company', sourceCompanyId: company.id, characterId,
    } as unknown as GameAction, context)!.utility);
    return Math.max(...utilities);
  }

  test('trailing with two goals: the second goal is what the split prices', () => {
    // Two playable items, two companies, two goals in parallel — and the
    // convex limb of W behind it. No branch says "am I trailing". Every split
    // this scenario offers spins off a singleton, and a singleton still
    // invites two hazards (the engine's min-2 hazard-limit floor), so the
    // absolute sign is a wash: the extra slot eats roughly what the second
    // item's discounted payoff adds. What must hold is the ordering — the
    // same spin-off with a second goal to serve beats one with none, and by
    // at least that goal's worth showing through.
    const withSecondGoal = bestSplitUtility(
      scenarioContext('organization/trailing-split-two-goals', undefined, unguardedGundabad));
    const withoutSecondGoal = bestSplitUtility(
      scenarioContext('organization/trailing-split-no-second-goal', undefined, unguardedGundabad));
    expect(withSecondGoal).toBeGreaterThan(withoutSecondGoal);
    expect(withSecondGoal).toBeGreaterThan(-0.005);
  });

  test('behind Mount Gundabad\'s Orcs the old tap rule prices no singleton split', () => {
    // Under the old rule (`exactTapOdds = 0`) a tap survives only when even a
    // roll of 2 at −3 cannot lose the strike, so two Orc strikes tap any lone
    // character before he can play anything and the spun-off singleton serves
    // nothing whether or not a second item is in hand.
    const oldRule = withTunable(DEFAULT_TUNABLES, 'exactTapOdds', 0);
    const withOldRule = (id: string): ModuleContext => {
      const context = scenarioContext(id);
      return { ...context, tunables: oldRule, standing: computeStanding(context.view, model, oldRule) };
    };
    const withSecondGoal = bestSplitUtility(withOldRule('organization/trailing-split-two-goals'));
    const withoutSecondGoal = bestSplitUtility(withOldRule('organization/trailing-split-no-second-goal'));
    expect(withSecondGoal).toBeCloseTo(withoutSecondGoal, 9);
  });

  test('behind Mount Gundabad\'s Orcs exact tap odds let a singleton serve the second goal', () => {
    // A prowess-5 singleton facing the Orcs' strike plus the excess one stays
    // untapped at 5 − 3 − 1 = 1 against 8 and keeps his tap on a 7 or better:
    // 58%, more likely than not. The second goal is reachable, so it shows
    // through in the split's price — but the Orcs still keep it from paying
    // for the split outright.
    const withSecondGoal = bestSplitUtility(scenarioContext('organization/trailing-split-two-goals'));
    const withoutSecondGoal = bestSplitUtility(scenarioContext('organization/trailing-split-no-second-goal'));
    expect(withSecondGoal).toBeGreaterThan(withoutSecondGoal);
    expect(withSecondGoal).toBeLessThan(0);
  });

  test('trailing with no second goal: the split is refused', () => {
    // "Resources to play for all": the spun-off company would serve nothing
    // distinct, so only the harm term moves, and it moves against.
    expect(bestSplitUtility(scenarioContext('organization/trailing-split-no-second-goal')))
      .toBeLessThan(0);
  });

  test('leading: the big company is kept', () => {
    expect(bestSplitUtility(scenarioContext('organization/leading-keeps-big-company')))
      .toBeLessThan(0);
  });

  test('reserve-di-for-faction: the offered stacking is refused by price', () => {
    // Stacking Elrond under Alatar frees 10 general influence — and spends
    // the direct influence the committed-to Rangers check needs. No
    // reservation rule anywhere: the checkP term simply prices the loss.
    const context = scenarioContext('organization/reserve-di-for-faction');
    const offered = (context.view as unknown as {
      legalActions: { viable: boolean; action: GameAction }[];
    }).legalActions.filter(e => e.viable && e.action.type === 'move-to-influence');
    expect(offered).toHaveLength(1);
    const evaluation = charactersModule.evaluate(offered[0].action, context)!;
    expect(evaluation.utility).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('Rangers of the North');
  });

  test('undo is exactly free, at every posture', () => {
    // The anti-oscillation property of spec §5, swept across the risk
    // postures — the new part relative to the old expectedTsd-only pins. A
    // scored *delta* would fail this under any convex posture by Jensen.
    for (const id of [
      'organization/leading-keeps-big-company',
      'organization/trailing-split-two-goals',
      'organization/trailing-split-no-second-goal',
    ]) {
      for (const riskOverride of [undefined, 0.8, -0.8]) {
        const context = scenarioContext(id, riskOverride);
        const view = context.view;
        const company = [...view.self.companies].sort(
          (a, b) => b.characters.length - a.characters.length)[0];
        const characterId = company.characters[0];
        const split = charactersModule.evaluate({
          type: 'split-company', sourceCompanyId: company.id, characterId,
        } as unknown as GameAction, context)!;

        const departing = new Set<string>([characterId as string]);
        for (const follower of view.self.characters[characterId]?.followers ?? []) {
          departing.add(follower as string);
        }
        const stays = company.characters.filter(c => !departing.has(c as string));
        const goes = company.characters.filter(c => departing.has(c as string));
        const afterSplit = {
          ...view,
          self: {
            ...view.self,
            companies: [
              ...view.self.companies.filter(c => c.id !== company.id),
              { ...company, id: 'company-stay', characters: stays },
              { ...company, id: 'company-go', characters: goes },
            ],
          },
        } as unknown as typeof view;
        const mergeBack = charactersModule.evaluate({
          type: 'merge-companies', sourceCompanyId: 'company-go', targetCompanyId: 'company-stay',
        } as unknown as GameAction, {
          ...context,
          view: afterSplit,
          standing: computeStanding(afterSplit, model, DEFAULT_TUNABLES, riskOverride),
        })!;

        expect(Math.abs(split.utility + mergeBack.utility),
          `${id} @ risk ${riskOverride ?? 'fitted'}`).toBeLessThan(1e-9);
        expect(Math.abs(split.expectedTsd + mergeBack.expectedTsd),
          `${id} @ risk ${riskOverride ?? 'fitted'}`).toBeLessThan(1e-9);
      }
    }
  });
});

describe('walking a character between companies', () => {
  test('is the same comparison as a split and a merge at once', () => {
    // `move-to-company` changes two companies' sizes together, so two hazard
    // limits move with it. It is the third operation of the same shape and
    // needs no third model — only the same potential.
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const context: ModuleContext = {
      view,
      cardPool: loadCardPool(),
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    if (view.self.companies.length < 2) return;
    const [source, target] = [...view.self.companies].sort(
      (a, b) => b.characters.length - a.characters.length);
    const evaluation = charactersModule.evaluate({
      type: 'move-to-company',
      player: view.self.id,
      characterInstanceId: source.characters[0],
      sourceCompanyId: source.id,
      targetCompanyId: target.id,
    } as unknown as GameAction, context);
    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation!.rationale)).toContain('hazard slot');
  });
});

describe('the CoE 3.47 general-influence overflow', () => {
  // Bug report on game my3pnord-6i2age: So You've Come Back (le-138) on Glóin
  // raised the other dwarves' minds, so the company stood at 24 general
  // influence against 20. The modular AI left its organization phase without
  // stacking anyone under Pallando's 10 direct influence, then settled the
  // overflow by removing Thorin II with Durin's Axe.
  const cardPool = loadCardPool();
  const model = loadWinProbModel();

  /** Context for a scenario, with the legal actions it offers. */
  function scenarioContext(id: string): ModuleContext {
    const view = scenarioView(loadScenario(id));
    return {
      view,
      cardPool,
      legalActions: [],
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, model, DEFAULT_TUNABLES),
    };
  }

  /** Instance ID of the named character in the view. */
  function characterNamed(view: PlayerView, name: string): string {
    const character = Object.values(view.self.characters).find(
      c => (cardPool[c.definitionId] as unknown as { name?: string } | undefined)?.name === name);
    expect(character).toBeDefined();
    return character!.instanceId as string;
  }

  test('stacking a character under Pallando settles the overflow and scores above standing pat', () => {
    const context = scenarioContext('organization/over-influence-stack-follower');
    const pallando = characterNamed(context.view, 'Pallando');
    const stacks = context.view.legalActions
      .filter(e => e.viable && e.action.type === 'move-to-influence'
        && (e.action as unknown as { controlledBy: string }).controlledBy === pallando)
      .map(e => ({ action: e.action, evaluation: charactersModule.evaluate(e.action, context)! }));
    expect(stacks.length).toBeGreaterThan(0);
    const thorin = characterNamed(context.view, 'Thorin II');
    const stackThorin = stacks.find(s =>
      (s.action as unknown as { characterInstanceId: string }).characterInstanceId === thorin);
    expect(stackThorin).toBeDefined();
    // Moving Thorin's 8 mind off the pool covers the 4-point deficit: the
    // potential credits it with the character the overflow would have taken.
    expect(stackThorin!.evaluation.utility).toBeGreaterThan(0);
    expect(stackThorin!.evaluation.expectedTsd).toBeGreaterThan(0);
  });

  test('the overflow removes the cheapest cover, never Thorin II with Durin\'s Axe', () => {
    const context = scenarioContext('organization/influence-overflow-discard');
    const ranked = context.view.legalActions
      .filter(e => e.viable && e.action.type === 'influence-overflow-discard')
      .map(e => ({ action: e.action, evaluation: charactersModule.evaluate(e.action, context)! }))
      .sort((a, b) => b.evaluation.utility - a.evaluation.utility);
    expect(ranked.length).toBeGreaterThan(1);
    const removed = (entry: typeof ranked[number]): string =>
      (entry.action as unknown as { characterInstanceId: string }).characterInstanceId;
    const thorin = characterNamed(context.view, 'Thorin II');
    const best = removed(ranked[0]);
    expect(best).not.toBe(thorin);
    // A single 1-MP dwarf whose raised mind covers the whole deficit.
    expect([characterNamed(context.view, 'Kíli'), characterNamed(context.view, 'Óin')]).toContain(best);
    const thorinEntry = ranked.find(entry => removed(entry) === thorin)!;
    expect(ranked[0].evaluation.utility).toBeGreaterThan(thorinEntry.evaluation.utility);
  });
});
