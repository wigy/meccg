/**
 * @module ai/h2/modules/events/events.test
 *
 * The module reads a card's declared effects and prices the families it
 * recognises, so the tests are about the boundary: a recognised family is
 * scored from what the card says, and an unrecognised one is *declined* rather
 * than charged for the card it would spend.
 *
 * That second property is the one worth guarding. Charging for the card and
 * crediting nothing would make H2 refuse to play any event in the game, which
 * is worse than having no opinion — and it is exactly the trap the on-guard
 * pricing fell into until the rules were checked.
 *
 * The counterpart is the third group below: two cases where the module can
 * *prove* the play achieves nothing — a card that declares no effect at all,
 * and a removal with nothing in play to remove — and refusing is then an
 * opinion rather than a guess. The line between "cannot read it" and "there is
 * nothing to read" is the whole of this file's difficulty.
 */

import { describe, expect, test } from 'vitest';
import { computeLegalActions, loadCardPool } from '@meccg/shared';
import type { GameAction, PlayerView } from '@meccg/shared';
import type { ModuleContext } from '../../core/types.js';
import { DEFAULT_TUNABLES } from '../../core/tunables.js';
import { computeStanding } from '../../services/standing.js';
import { loadScenario, scenarioView } from '../../scenario-store.js';
import {
  testCharacter, testCombatView, testMarshallingPoints, testWinProbModel,
} from '../../test-support.js';
import { eventsModule } from './events.js';
import { ALL_MODULES, evaluateDecision } from '../../core/registry.js';

/** A recovery event: brings a card back from the discard pile. */
const RECOVERY = 'ev-recovery';
/** An event whose effect this module has no family for. */
const OPAQUE = 'ev-opaque';
/** An event that declares only how it may be played — Twilight's shape. */
const INERT = 'ev-inert';
/** An event that discards a hazard event from play — Marvels Told's shape. */
const REMOVAL = 'ev-removal';
/** A hazard long-event, the thing a removal is actually aimed at. */
const LONG_HAZARD = 'hz-long';
/** A corrupting hazard *attached to a character* — a different thing entirely. */
const ATTACHED_HAZARD = 'hz-attached';
/**
 * A corruption hazard-event attached to a character — Lure of Nature's real
 * shape (`cardType: hazard-event`, unlike {@link ATTACHED_HAZARD}'s
 * `hazard-creature`), so it actually matches a removal's `cardType:
 * hazard-event` filter and reaches {@link findInPlay}'s attached branch.
 */
const ATTACHED_EVENT = 'hz-attached-event';

/** A Short Rest (td-95): a resource *long* event, the family nobody owned. */
const SHORT_REST = 'ev-short-rest';
/** Dark Tryst (as-80): "draw three cards and remove this card from the game". */
const DARK_TRYST = 'ev-dark-tryst';
/** A site two wilderness regions out, drawing two cards on arrival. */
const SITE = 'site-two-regions';
/**
 * The one short event `combat` shares this action type for: dm-124's shape, a
 * plain company-wide prowess boost gated on race.
 */
const COMPANY_BOOST = 'ev-company-boost';
/**
 * The same family carrying a cost and a requirement — Wizard's Fire's shape.
 * `combat` cannot price it either, so it stays with this module.
 */
const GATED_BOOST = 'ev-gated-boost';

/** An Ahunt long-event — Itangast Ahunt's attack. */
const AHUNT = 'hz-ahunt';
/** A hazard permanent-event boosting Orc, Troll and Man attacks — Scimitars of Steel's shape. */
const SCIMITARS = 'hz-scimitars';
/** A dwarf warrior, the stronger defender of the company the Ahunt attacks. */
const DWARF = 'ch-dwarf';
/** A sage with no prowess, his follower. */
const SAGE = 'ch-sage';

const POOL = {
  [SHORT_REST]: {
    cardType: 'hero-resource-event',
    name: 'A Short Rest',
    eventType: 'long',
    effects: [{
      type: 'draw-modifier',
      draw: 'resource',
      value: '4 - sitePath.regionCount',
      min: 0,
      when: {
        $and: [
          { movementType: { $in: ['region', 'starter'] } },
          { 'sitePath.regionCount': { $gt: 0 } },
          { 'sitePath.regionCount': { $lt: 4 } },
        ],
      },
    }],
  },
  [DARK_TRYST]: {
    cardType: 'minion-resource-event',
    name: 'Dark Tryst',
    effects: [{ type: 'draw-cards', count: 3, removeFromGame: true }],
  },
  [SITE]: {
    cardType: 'hero-site',
    name: 'Wilderness Ruin',
    siteType: 'ruins-and-lairs',
    sitePath: ['wilderness', 'wilderness'],
    resourceDraws: 2,
  },
  [RECOVERY]: {
    cardType: 'hero-resource-event',
    name: 'Smoke Rings',
    effects: [{ type: 'move', select: 'target', from: ['sideboard', 'discard'], to: 'deck', count: 1 }],
  },
  [OPAQUE]: {
    cardType: 'hero-resource-event',
    name: 'Stealth',
    effects: [
      { type: 'play-window', phase: 'organization' },
      { type: 'on-event', event: 'something-specific' },
    ],
  },
  [INERT]: {
    cardType: 'hazard-event',
    name: 'Twilight',
    keywords: ['environment'],
    effects: [
      { type: 'play-flag', flag: 'playable-as-resource' },
      { type: 'play-flag', flag: 'no-hazard-limit' },
    ],
  },
  [REMOVAL]: {
    cardType: 'hero-resource-event',
    name: 'Marvels Told',
    effects: [
      { type: 'play-target', target: 'character', cost: { tap: 'character' } },
      {
        type: 'move',
        select: 'target',
        from: 'in-play',
        to: 'discard',
        filter: { $and: [{ cardType: 'hazard-event' }, { eventType: { $in: ['permanent', 'long'] } }] },
      },
    ],
  },
  [COMPANY_BOOST]: {
    cardType: 'hero-resource-event',
    name: 'The Dwarves Are upon You!',
    effects: [
      { type: 'company-combat-boost', stat: 'prowess', value: 2, filter: { 'target.race': 'dwarf' } },
      { type: 'company-combat-boost', stat: 'body', value: -1, filter: { 'target.race': 'dwarf' } },
      { type: 'duplication-limit', scope: 'company' },
    ],
  },
  [GATED_BOOST]: {
    cardType: 'hero-resource-event',
    name: 'Wizard’s Fire',
    effects: [
      { type: 'company-combat-boost', stat: 'prowess', value: 5, requiredRace: 'wizard', cost: { corruptionCheck: 3 } },
    ],
  },
  [LONG_HAZARD]: { cardType: 'hazard-event', name: 'Minions Stir', eventType: 'long', effects: [] },
  [ATTACHED_HAZARD]: {
    cardType: 'hazard-creature',
    name: 'Lure of Nature',
    effects: [{ type: 'stat-modifier', stat: 'corruption-points', value: 5 }],
  },
  [ATTACHED_EVENT]: {
    cardType: 'hazard-event',
    name: 'Lure of Nature',
    eventType: 'permanent',
    effects: [{ type: 'stat-modifier', stat: 'corruption-points', value: 5 }],
  },
  [AHUNT]: {
    cardType: 'hazard-event',
    name: 'Itangast Ahunt',
    eventType: 'long',
    effects: [{
      type: 'ahunt-attack', regionNames: ['Northern Rhovanion'], strikes: 4, prowess: 16, body: 7, race: 'dragon',
    }],
  },
  [SCIMITARS]: {
    cardType: 'hazard-event',
    name: 'Scimitars of Steel',
    eventType: 'permanent',
    effects: [{
      type: 'stat-modifier', stat: 'prowess', value: 1, target: 'all-attacks',
      when: { 'enemy.race': { $in: ['orc', 'troll', 'man'] } },
    }],
  },
  [DWARF]: {
    cardType: 'hero-character', name: 'Gimli', race: 'dwarf', skills: ['warrior'],
    prowess: 5, body: 8, mind: 6, directInfluence: 2, marshallingPoints: 2,
  },
  [SAGE]: {
    cardType: 'hero-character', name: 'Sage', race: 'dunadan', skills: ['sage'],
    prowess: 0, body: 5, mind: 2, directInfluence: 0, marshallingPoints: 1,
  },
} as unknown as ModuleContext['cardPool'];

/** A context holding both events in hand. */
function context(): ModuleContext {
  const view = {
    self: {
      id: 'p1',
      marshallingPoints: testMarshallingPoints({ character: 3, item: 3 }),
      hand: [
        { instanceId: 'c-recovery', definitionId: RECOVERY },
        { instanceId: 'c-opaque', definitionId: OPAQUE },
        { instanceId: 'c-inert', definitionId: INERT },
        { instanceId: 'c-removal', definitionId: REMOVAL },
        { instanceId: 'c-short-rest', definitionId: SHORT_REST },
        { instanceId: 'c-dark-tryst', definitionId: DARK_TRYST },
        { instanceId: 'c-company-boost', definitionId: COMPANY_BOOST },
        { instanceId: 'c-gated-boost', definitionId: GATED_BOOST },
      ],
      playDeck: [],
      sideboard: [],
      discardPile: [],
      characters: {},
      companies: [],
      cardsInPlay: [],
      generalInfluence: 20,
      generalInfluenceUsed: 0,
    },
    opponent: {
      marshallingPoints: testMarshallingPoints({ character: 3, item: 3 }),
      characters: {},
      cardsInPlay: [],
      companies: [],
      hand: [],
      discardPile: [],
      killPile: [],
      outOfPlayPile: [],
    },
    turnNumber: 12,
    phaseState: { phase: 'organization' },
  } as unknown as PlayerView;
  return {
    view,
    cardPool: POOL,
    legalActions: [],
    tunables: DEFAULT_TUNABLES,
    standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
  };
}

/** Playing one of the two events in hand. */
const play = (instanceId: string): GameAction =>
  ({ type: 'play-short-event', player: 'p1', cardInstanceId: instanceId } as unknown as GameAction);

/**
 * Playing a removal event with the specific in-play target the engine's
 * legal-action generator already chose for this action — the one-action-per-
 * target shape Marvels Told, Voices of Malice, Ancient Secrets and The Cock
 * Crows all use.
 */
const playDiscarding = (instanceId: string, discardTargetInstanceId: string): GameAction =>
  ({
    type: 'play-short-event', player: 'p1', cardInstanceId: instanceId, discardTargetInstanceId,
  } as unknown as GameAction);

/** Playing a resource long event, which is a different action type entirely. */
const playLong = (instanceId: string): GameAction =>
  ({ type: 'play-long-event', player: 'p1', cardInstanceId: instanceId } as unknown as GameAction);

/** A context whose one company is two wilderness regions from its destination. */
function movingContext(): ModuleContext {
  const moving = context();
  (moving.view.self as unknown as { characters: Record<string, unknown> }).characters = {
    'ch-1': {
      instanceId: 'ch-1', definitionId: 'ch-1-def', status: 'untapped',
      items: [], allies: [], hazards: [], followers: [],
    },
  };
  (moving.view.self as unknown as { companies: unknown[] }).companies = [{
    id: 'co-1',
    characters: ['ch-1'],
    currentSite: { instanceId: 'here', definitionId: SITE },
    destinationSite: { instanceId: 'there', definitionId: SITE },
    moved: false,
  }];
  return moving;
}

describe('a family it recognises', () => {
  test('a card recovered is worth what a draw is worth, and says it is a floor', () => {
    const evaluation = eventsModule.evaluate(play('c-recovery'), context())!;
    expect(evaluation).not.toBeNull();
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('back to deck');
    // Priced as a floor, because the card is chosen rather than drawn.
    expect(text).toContain('a floor');
  });

  test('the card it spends is charged at the shadow price', () => {
    const evaluation = eventsModule.evaluate(play('c-recovery'), context())!;
    expect(JSON.stringify(evaluation.rationale)).toContain('the card it spends');
  });
});

describe('a resource long event', () => {
  test('is scored at all, which it was not: no evaluator in the codebase owned the action', () => {
    // The regression this guards is total rather than numerical. `play-long-event`
    // was absent from every module's `ownedActionTypes` *and* from Heuristics 1's
    // switch, so the ranking on a long-event decision held one candidate — the
    // baseline's `pass`, at zero — and both agents passed the phase in every
    // game either had ever played.
    expect(eventsModule.ownedActionTypes).toContain('play-long-event');
    expect(eventsModule.evaluate(playLong('c-short-rest'), movingContext())).not.toBeNull();
  });

  test('A Short Rest is worth the cards it adds to the company that is moving', () => {
    // Two regions crossed, so `4 - 2` extra cards on top of the printed two —
    // which beats the one card the play spends, so the module prefers it to
    // passing. That preference is the whole point: the card exists to multiply
    // a turn's draws and was previously unplayable by construction.
    const evaluation = eventsModule.evaluate(playLong('c-short-rest'), movingContext())!;
    expect(evaluation.expectedTsd).toBeGreaterThan(0);
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('2 extra card(s)');
    expect(text).toContain('1 moving company');
  });

  test('and worth nothing on a turn where no company moves, which is a fact not a discount', () => {
    // A draw-modifier pays on a company that draws. With nothing moving there
    // is no draw to modify, so the play spends a card for nothing and the
    // module says so rather than declining.
    const evaluation = eventsModule.evaluate(playLong('c-short-rest'), context())!;
    expect(evaluation.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('nothing is moving this turn');
  });
});

describe('a card that draws straight off the deck', () => {
  test('Dark Tryst is worth the three cards it draws', () => {
    const deep = context();
    (deep.view.self as unknown as { playDeck: unknown[] }).playDeck =
      Array.from({ length: 20 }, (_, i) => ({ instanceId: `d-${i}`, definitionId: 'unknown' }));
    const evaluation = eventsModule.evaluate(play('c-dark-tryst'), deep)!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.expectedTsd).toBeGreaterThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('3 card(s) drawn');
  });

  test('and only what the deck can actually supply', () => {
    // The draw stops at exhaustion, and the deck's size is the one thing about
    // it the view reports honestly. A card promising three from a deck of one
    // must not be priced at three.
    const shallow = context();
    (shallow.view.self as unknown as { playDeck: unknown[] }).playDeck = [
      { instanceId: 'd-0', definitionId: 'unknown' },
    ];
    const evaluation = eventsModule.evaluate(play('c-dark-tryst'), shallow)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('the deck holds only that many');
  });

  test('and nothing when the hand is reset before the cards can be used', () => {
    // Movement/hazard resets the hand to hand size after every company, and the
    // end of turn does the same; a draw before either ends on the same eight
    // cards. Humans in the recorded games played Dark Tryst in 1.3% of
    // long-event windows against 14–19% in organization and the site phase.
    const at = (phaseState: unknown): ModuleContext => {
      const base = context();
      (base.view.self as unknown as { playDeck: unknown[] }).playDeck =
        Array.from({ length: 20 }, (_, i) => ({ instanceId: `d-${i}`, definitionId: 'unknown' }));
      return { ...base, view: { ...base.view, phaseState } as unknown as PlayerView };
    };
    for (const phaseState of [
      { phase: 'long-event' },
      { phase: 'movement-hazard', step: 'play-hazards' },
      { phase: 'end-of-turn', step: 'discard' },
    ]) {
      const evaluation = eventsModule.evaluate(play('c-dark-tryst'), at(phaseState))!;
      expect(evaluation.expectedTsd).toBeLessThan(0);
      expect(JSON.stringify(evaluation.rationale)).toContain('reset to hand size');
    }
    // After the end-of-turn reset the three cards are kept into the next turn.
    const after = eventsModule.evaluate(play('c-dark-tryst'), at({ phase: 'end-of-turn', step: 'signal-end' }))!;
    expect(after.expectedTsd).toBeGreaterThan(0);
  });
});

describe('a family it does not', () => {
  test('is declined, not charged', () => {
    // The property that keeps H2 able to play events at all: an effect this
    // module cannot read leaves the decision uncovered rather than scored at
    // "costs a card, achieves nothing".
    expect(eventsModule.evaluate(play('c-opaque'), context())).toBeNull();
  });

  test('and so is an action naming a card that is not in hand', () => {
    expect(eventsModule.evaluate(play('not-held'), context())).toBeNull();
  });
});

describe('a card that will do nothing', () => {
  test('one whose whole effect list says how it may be played is refused, not declined', () => {
    // Twilight: two `play-flag`s and no effect at all. Its printed text cancels
    // an environment card; the DSL does not say so, and the engine plays what
    // the DSL declares. Spending a card for nothing is worse than passing, and
    // that is an opinion the module can defend rather than a guess.
    const evaluation = eventsModule.evaluate(play('c-inert'), context())!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('declares no effect');
  });

  test('an unfamiliar effect type still counts as an effect, so the card is declined', () => {
    // The conservative half of the rule: only the listed declaration types are
    // treated as saying nothing happens. Anything else — including a type this
    // module has never seen — makes it decline rather than call the card inert.
    expect(eventsModule.evaluate(play('c-opaque'), context())).toBeNull();
  });

  test('a removal with nothing in play to remove is refused', () => {
    // Every short event in the pool that discards something from play targets a
    // hazard event in play. With none in play the card resolves for nothing.
    expect(eventsModule.evaluate(play('c-removal'), context())!.expectedTsd).toBeLessThan(0);
  });

  test('and the same removal is declined once there is something it could reach', () => {
    // With a target, what the card is worth is what *that* card was doing —
    // which is the thing this module cannot price, so it says nothing.
    const withTarget = context();
    (withTarget.view.opponent as unknown as { cardsInPlay: unknown[] }).cardsInPlay = [
      { instanceId: 'in-play-1', definitionId: LONG_HAZARD },
    ];
    expect(eventsModule.evaluate(play('c-removal'), withTarget)).toBeNull();
  });

  test('a removal named at a hazard attached to the opponent\'s own character is refused, not credited', () => {
    // Regression: The Cock Crows was played by the AI targeting a corruption
    // card (Lure of Nature) attached to the *opponent's* character. Discarding
    // it relieves the opponent, not us — the engine correctly still offers
    // both players' attached hazards as legal targets (the legal-action
    // generator is not scoped to one side), but the module that used to
    // price "the best reachable card" board-wide, blind to which target this
    // specific action names, credited the action as if it helped us. It must
    // instead recognise that this named target sits on the opponent's side
    // and price it at zero, so the game's action-selection prefers passing
    // over spending a card to help the opponent.
    const opponentCorrupted = context();
    (opponentCorrupted.view.opponent as { characters: Record<string, unknown> }).characters = {
      victim: {
        instanceId: 'victim',
        definitionId: 'victim-def',
        effectiveStats: { corruptionPoints: 5 },
        items: [], allies: [], followers: [],
        hazards: [{ instanceId: 'h1', definitionId: ATTACHED_EVENT }],
      },
    };
    const evaluation = eventsModule.evaluate(playDiscarding('c-removal', 'h1'), opponentCorrupted)!;
    expect(evaluation).not.toBeNull();
    expect(evaluation.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(evaluation.rationale)).toContain('we do not control');
  });

  test('a removal is never priced as corruption relief on our own characters', () => {
    // The branch this replaced read the same `move from in-play to discard` and
    // credited the corruption of an attached hazard on one of our characters —
    // a different effect, on a different target, that no card in this family
    // has. A corrupted character of ours must not make the card look good.
    const corrupted = context();
    (corrupted.view.self as { characters: Record<string, unknown> }).characters = {
      bearer: {
        instanceId: 'bearer',
        definitionId: 'bearer-def',
        effectiveStats: { corruptionPoints: 5 },
        items: [], allies: [], followers: [],
        hazards: [{ instanceId: 'h1', definitionId: ATTACHED_HAZARD }],
      },
    };
    expect(eventsModule.evaluate(play('c-removal'), corrupted)!.expectedTsd).toBeLessThan(0);
  });
});

describe('discarding something that was making every attack worse', () => {
  /**
   * A real position with our own companies, Orcs in their discard and a hazard
   * event on the board — the only shape in which a removal has anything this
   * module can price.
   */
  function removalPosition(inPlay?: string, owner?: 'self' | 'opponent') {
    const scenario = loadScenario('organization/replanned-movement');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    (view.opponent as unknown as { discardPile: unknown[] }).discardPile = [
      { instanceId: 'shown-1', definitionId: definitionOf('Orc-warband') },
      { instanceId: 'shown-2', definitionId: definitionOf('Orc-guard') },
      { instanceId: 'shown-3', definitionId: definitionOf('Orc-watch') },
    ];
    // Instance IDs carry their owner as a prefix (`ownerOf`), whichever zone
    // the engine files the card under.
    const instanceId = owner === undefined
      ? 'staged'
      : `${(owner === 'self' ? view.self.id : view.opponent.id) as string}-99`;
    (view.opponent as unknown as { cardsInPlay: unknown[] }).cardsInPlay = inPlay
      ? [{ instanceId, definitionId: definitionOf(inPlay) }]
      : [];
    (view.self.hand as unknown as { definitionId: string }[])[0].definitionId =
      definitionOf('Marvels Told');
    const standing = computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES);
    return {
      held: view.self.hand[0],
      instanceId,
      context: {
        view, cardPool, legalActions: [], tunables: DEFAULT_TUNABLES, standing,
      } as ModuleContext,
    };
  }

  test('is worth the harm it stops', () => {
    // Minions Stir gives every Orc coming at our companies +1 strike and +1
    // prowess. Taking it off the board is worth exactly the harm that stops,
    // which `defence` already computes from the other direction.
    const { held, context } = removalPosition('Minions Stir');
    const evaluation = eventsModule.evaluate(play(held.instanceId), context)!;
    expect(evaluation).not.toBeNull();
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('Minions Stir');
    expect(text).toContain('back to their printed numbers');
  });

  test('but not when the hazard is one we played ourselves', () => {
    // Regression (game muh6o722-9rz4vc): The Cock Crows was offered against the
    // player's own Full of Froth and Rage, and the relief to our companies read
    // as pure gain at every priority window. We put the hazard there to hurt
    // the opponent; discarding it is not a gift to us.
    const ours = removalPosition('Minions Stir', 'self');
    const own = eventsModule.evaluate(playDiscarding(ours.held.instanceId, ours.instanceId), ours.context)!;
    expect(own.expectedTsd).toBeLessThan(0);
    expect(JSON.stringify(own.rationale)).toContain('our own hazard');

    const theirs = removalPosition('Minions Stir', 'opponent');
    const relief = eventsModule.evaluate(playDiscarding(theirs.held.instanceId, theirs.instanceId), theirs.context)!;
    expect(JSON.stringify(relief.rationale)).toContain('back to their printed numbers');
  });

  test('counts the automatic-attacks a company is walking into, not only the creatures', () => {
    // Regression (game mvy8h3au-b3sdfm): Saruman's company was moving to
    // Isengard, whose Wolves Wake of War raises from 3 strikes at 7 prowess.
    // The opponent had shown only Orcs, so the typical creature never felt
    // Wake of War, its discard was priced at nothing, and Marvels Told threw
    // the AI's own Minions Stir instead.
    const theirs = removalPosition('Wake of War', 'opponent');
    const { view, cardPool } = theirs.context;
    const isengard = Object.keys(cardPool).find(id => {
      const def = cardPool[id] as unknown as { name?: string; automaticAttacks?: unknown[] };
      return def.name === 'Isengard' && (def.automaticAttacks?.length ?? 0) > 0;
    })!;
    (view as unknown as { phaseState: unknown }).phaseState = { phase: 'movement-hazard' };
    (view as unknown as { activePlayer: unknown }).activePlayer = view.self.id;
    const [first, ...rest] = view.self.companies;
    (view.self as unknown as { companies: unknown[] }).companies = [
      { ...first, destinationSite: { instanceId: 'dest-isengard', definitionId: isengard, status: 'untapped' } },
      ...rest,
    ];
    const relief = eventsModule.evaluate(playDiscarding(theirs.held.instanceId, theirs.instanceId), theirs.context)!;
    expect(relief).not.toBeNull();
    expect(relief.expectedTsd).toBeGreaterThan(0);
    expect(JSON.stringify(relief.rationale)).toContain('Wake of War');
  });

  test('credits rescuing our prisoner when the target is its hazard host', () => {
    // Regression (game my67ry5k-ma07qp): under Gates of Morning the AI spent
    // The Cock Crows on Scimitars of Steel while the opponent's Troll-purse
    // held Elrond prisoner. Discarding the host rescues him (CoE 3.III.8) and
    // swings his character points from negative to positive (CoE 3.III.4).
    const position = removalPosition('Scimitars of Steel', 'opponent');
    const { view, cardPool } = position.context;
    const definitionOf = (name: string) => Object.keys(cardPool).find(id =>
      (cardPool[id] as unknown as { name?: string }).name === name)!;
    const purseId = `${view.opponent.id as string}-60`;
    const elrondId = `${view.self.id as string}-101`;
    (view.opponent as unknown as { cardsInPlay: unknown[] }).cardsInPlay.push(
      { instanceId: purseId, definitionId: definitionOf('Troll-purse'), status: 'untapped' },
    );
    (view.self.characters as unknown as Record<string, unknown>)[elrondId] = {
      instanceId: elrondId, definitionId: definitionOf('Elrond'), status: 'untapped',
      items: [], allies: [], hazards: [], followers: [], controlledBy: 'general',
      effectiveStats: { prowess: 7, body: 9, directInfluence: 4, corruptionPoints: 0 },
    };
    (view as unknown as { activeConstraints: unknown[] }).activeConstraints = [{
      id: 'c-prisoner', source: purseId, sourceDefinitionId: definitionOf('Troll-purse'),
      addedInPhase: 'site', scope: { kind: 'until-cleared' },
      target: { kind: 'character', characterId: elrondId },
      kind: { type: 'character-is-prisoner', hostInstanceId: purseId },
    }];
    // The score at the time: Elrond's -3 on our side, the opponent well ahead.
    (view.self as unknown as { marshallingPoints: unknown }).marshallingPoints =
      testMarshallingPoints({ character: -2, kill: 1 });
    (view.opponent as unknown as { marshallingPoints: unknown }).marshallingPoints =
      testMarshallingPoints({ character: 6, item: 5, kill: 4 });
    position.context = {
      ...position.context, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };

    const rescue = eventsModule.evaluate(playDiscarding(position.held.instanceId, purseId), position.context)!;
    expect(rescue).not.toBeNull();
    expect(JSON.stringify(rescue.rationale)).toContain('rescues our prisoner(s) Elrond');
    expect(rescue.expectedTsd).toBeGreaterThan(0);

    // Without the prisoner the same Troll-purse frees nothing and is not credited.
    (view as unknown as { activeConstraints: unknown[] }).activeConstraints = [];
    const empty = eventsModule.evaluate(playDiscarding(position.held.instanceId, purseId), position.context);
    expect(empty?.expectedTsd ?? 0).toBeLessThan(rescue.expectedTsd);
  });

  test('and says the play achieves nothing when the filter reaches nothing', () => {
    // Doors of Night carries the environment keyword, which this card's filter
    // excludes, so there is nothing reachable at all — and the module says the
    // play achieves nothing rather than inventing a value for it.
    const { held, context } = removalPosition('Doors of Night');
    const evaluation = eventsModule.evaluate(play(held.instanceId), context)!;
    expect(evaluation.expectedTsd).toBeLessThan(0);
  });
});

describe('a bonus to a corruption check already pending', () => {
  test('is priced, so the check decision is fully covered', () => {
    // Regression (game mv741tp6-ai5cnz): A Friend or Three's corruption option
    // was a family the module could not read, so the event was declined and
    // the decision fell back while the winning human played the card on
    // Glóin's pending check — and twice more, once at the Free Council.
    const scenario = loadScenario('events/friend-or-three-corruption-boost');
    const view = scenarioView(scenario);
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool: loadCardPool(),
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const boost = legalActions.find(a => a.type === 'play-short-event'
      && (a as unknown as { optionId?: string }).optionId === 'corruption-check-boost')!;
    expect(boost).toBeDefined();
    const evaluation = eventsModule.evaluate(boost, context)!;
    expect(evaluation).not.toBeNull();
    expect(JSON.stringify(evaluation.rationale)).toContain('on a check needing 3');
    expect(evaluateDecision(ALL_MODULES, context).uncovered).not.toContain('play-short-event');
  });
});

describe('an event that makes its target check for corruption', () => {
  test('is charged for the check it forces', () => {
    // Regression (game mv74l794-dn391b): Vilya's "Elrond makes a corruption
    // check modified by -3" was not priced, so its three cards back to the deck
    // read as pure gain and the modular AI played it at every window the
    // winning human held it through. At corruption 2 the check fails on 2d6 ≤ 5,
    // and failing costs Elrond.
    const scenario = loadScenario('events/vilya-forced-check');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const vilya = legalActions.find(a => {
      if (a.type !== 'play-short-event') return false;
      const held = view.self.hand.find(c => c.instanceId === (a as unknown as { cardInstanceId: string }).cardInstanceId);
      return (cardPool[held!.definitionId] as unknown as { name: string }).name === 'Vilya';
    })!;
    expect(vilya).toBeDefined();
    const evaluation = eventsModule.evaluate(vilya, context)!;
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('the corruption check it forces');
    expect(text).toContain('modified by -3');
    expect(evaluation.expectedTsd).toBeLessThan(0);
  });
});

describe('an event that returns hazards to the opponent\'s hand', () => {
  test('with nothing on the company to return, is worth only the check it forces', () => {
    // Regression (game my0cqvxj-7jcfmb seq 181): Wizard Uncloaked's "return
    // all hazard permanent-events on characters in your Wizard's company to
    // opponent's hand" was read as a card recovered to *our* hand, worth a
    // draw, and its -2 corruption check was not charged. So the modular AI
    // played it on a lone Saruman carrying no hazards at all, and the double 1
    // eliminated him.
    const scenario = loadScenario('events/wizard-uncloaked-nothing-to-return');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const uncloaked = legalActions.find(a => {
      if (a.type !== 'play-short-event') return false;
      const held = view.self.hand.find(c => c.instanceId === (a as unknown as { cardInstanceId: string }).cardInstanceId);
      return (cardPool[held!.definitionId] as unknown as { name: string }).name === 'Wizard Uncloaked';
    })!;
    expect(uncloaked).toBeDefined();
    const evaluation = eventsModule.evaluate(uncloaked, context)!;
    const text = JSON.stringify(evaluation.rationale);
    expect(text).toContain('nothing on that company it could return');
    expect(text).toContain('the corruption check it forces');
    expect(text).toContain('modified by -2');
    expect(evaluation.expectedTsd).toBeLessThan(0);
  });
});

describe('discarding a corruption card from our own character', () => {
  test('is priced by the corruption it relieves', () => {
    // Regression (game mv58g9u2-4shp4p): Marvels Told named at Alone and
    // Unadvised on our own Náin was declined — a removal's relief was read
    // only off `defence` — so the play fell back while the winning human made
    // it, as winning humans did in eleven recorded decisions.
    const scenario = loadScenario('events/discard-own-corruption');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const ownHazards = new Set(Object.values(view.self.characters)
      .flatMap(character => character.hazards.map(h => h.instanceId as string)));
    const removals = legalActions.filter(a => a.type === 'play-short-event'
      && ownHazards.has((a as unknown as { discardTargetInstanceId?: string }).discardTargetInstanceId ?? ''));
    expect(removals.length).toBeGreaterThan(0);
    for (const removal of removals) {
      const evaluation = eventsModule.evaluate(removal, context)!;
      expect(evaluation).not.toBeNull();
      expect(JSON.stringify(evaluation.rationale)).toContain('from our own character');
      expect(evaluation.expectedTsd).toBeGreaterThan(0);
    }
  });
});

describe('a card with a removal mode and a recovery mode', () => {
  test('is priced by the removal when the action names a card to discard', () => {
    // Regression (game mvv75dqs-d3mo1z seq 533): Ancient Secrets either
    // discards a hazard permanent-event or, in organization, shuffles two
    // sideboard resources into the deck. Each movement/hazard action named one
    // of our own hazard permanents, yet every one was priced as the two-card
    // recovery, so the AI would throw away its own Reaching Shadow where the
    // human passed — 78 such windows in that game alone.
    const scenario = loadScenario('events/ancient-secrets-own-hazard');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable)
      .map(legal => legal.action);
    const context: ModuleContext = {
      view,
      cardPool,
      legalActions,
      tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const discards = legalActions.filter(a => a.type === 'play-short-event'
      && (a as unknown as { discardTargetInstanceId?: string }).discardTargetInstanceId !== undefined);
    expect(discards.length).toBeGreaterThan(0);
    for (const discard of discards) {
      const evaluation = eventsModule.evaluate(discard, context);
      const text = JSON.stringify(evaluation?.rationale ?? null);
      expect(text).not.toContain('back to deck');
      expect(evaluation?.expectedTsd ?? 0).toBeLessThanOrEqual(0);
    }
  });
});

describe('the one short-event family combat shares this type for', () => {
  // `play-short-event` has two owners, and which of them gets a plain
  // `company-combat-boost` must be stated in both rather than left to the
  // order `ALL_MODULES` lists them in — `resolveModules` reorders that array
  // for any `h2:<modules>` spec naming them the other way round, and this
  // module cannot read the family at all.
  test('a plain company-combat-boost is declined, so `combat` can price it against the attack', () => {
    expect(eventsModule.claimsAction!(play('c-company-boost'), context())).toBe(false);
  });

  test('every other short event is still this module\'s', () => {
    for (const instanceId of ['c-recovery', 'c-opaque', 'c-inert', 'c-removal']) {
      expect(eventsModule.claimsAction!(play(instanceId), context())).toBe(true);
    }
  });

  test('a boost carrying a cost or a requirement stays here: nothing can price it either', () => {
    // Wizard's Fire's shape. `combat` declines it for the same reading, so the
    // card is uncovered exactly as it was before the split existed — what must
    // not happen is one module declining it on the assumption the other took
    // it.
    expect(eventsModule.claimsAction!(play('c-gated-boost'), context())).toBe(true);
    expect(eventsModule.evaluate(play('c-gated-boost'), context())).toBeNull();
  });

  test('a long event is never claimed by combat, so the gate leaves them alone', () => {
    expect(eventsModule.claimsAction!(playLong('c-short-rest'), context())).toBe(true);
  });
});

describe('a recovery that chooses its card', () => {
  // Smoke Rings was priced as one random draw against the card it spends — a
  // tie with passing — though it brings back the best card in the sideboard
  // (game mvjfm7kj-gi2ve3, seq 380, where Narishma played it).
  test('is worth the best card on offer, and beats passing', () => {
    const scenario = loadScenario('organization/smoke-rings-fetches-best-card');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(e => e.viable).map(e => e.action);
    const context: ModuleContext = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const smoke = legalActions.find(a => {
      const id = (a as unknown as { cardInstanceId?: string }).cardInstanceId;
      const card = view.self.hand.find(c => (c.instanceId as string) === id);
      return a.type === 'play-short-event'
        && (cardPool[card?.definitionId as string] as unknown as { name?: string } | undefined)?.name === 'Smoke Rings';
    })!;
    const evaluation = eventsModule.evaluate(smoke, context)!;
    expect(JSON.stringify(evaluation.rationale)).toContain('the best on offer is');
    expect(evaluation.utility).toBeGreaterThan(0);
  });
});

describe('an influence boost before the roll', () => {
  // Muster and its kin were unpriced while an influence attempt waited on the
  // chain, so the decision fell back to a pass where strong players boosted
  // the roll (game mvj6fman-f77xpi, seq 840: Thranduil at need 7).
  const setup = () => {
    const scenario = loadScenario('site/muster-before-influence-roll');
    const view = scenarioView(scenario);
    const cardPool = loadCardPool();
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(e => e.viable).map(e => e.action);
    const context: ModuleContext = {
      view, cardPool, legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    const roll = view.legalActions.map(e => e.action).find(a => a.type === 'faction-influence-roll') as unknown as
      { influencingCharacterId: string };
    const boosts = legalActions.filter(a => (a as unknown as { optionId?: string }).optionId === 'influence-boost');
    return { context, roll, boosts };
  };
  const target = (action: GameAction): string => (action as unknown as { targetCharacterId: string }).targetCharacterId;

  test('the whole window is priced and the boost on the influencer comes first', () => {
    const { context, roll } = setup();
    const decision = evaluateDecision(ALL_MODULES, context);
    expect(decision.complete).toBe(true);
    expect(target(decision.evaluations[0].action)).toBe(roll.influencingCharacterId);
  });

  test('a boost on anyone else earns nothing', () => {
    const { context, roll, boosts } = setup();
    const elsewhere = boosts.find(a => target(a) !== roll.influencingCharacterId)!;
    expect(JSON.stringify(eventsModule.evaluate(elsewhere, context)!.rationale))
      .toContain('not making the influence check');
  });
});

describe('Twilight on an environment', () => {
  // Twilight's cancel is the engine's, offered per environment in
  // `targetInstanceId`; the DSL only says how it may be played, so it was
  // priced at the card it spends. Position: game mvnhp11q-o23csi (seq 1070),
  // the acting player's own movement, with environments added to the board.
  const SCENARIO = 'movement/gates-of-morning-for-the-cock-crows';
  const setup = (mine: boolean, theirTurn = false) => {
    const scenario = loadScenario(SCENARIO);
    const base = scenarioView(scenario);
    const id = (side: 'self' | 'opponent', n: string) => `${base[side].id as string}-${n}`;
    const side = mine ? 'self' : 'opponent';
    const environment = [
      { instanceId: id(side, '9001'), definitionId: 'tw-28' },
      { instanceId: id(side, '9002'), definitionId: 'tw-61' },
    ];
    const view = {
      ...base,
      activePlayer: theirTurn ? base.opponent.id : base.self.id,
      self: {
        ...base.self,
        hand: [...base.self.hand, { instanceId: id('self', '9003'), definitionId: 'tw-106' }],
        cardsInPlay: mine ? [...base.self.cardsInPlay, ...environment] : base.self.cardsInPlay,
      },
      opponent: {
        ...base.opponent,
        cardsInPlay: mine ? base.opponent.cardsInPlay : [...base.opponent.cardsInPlay, ...environment],
      },
    } as unknown as PlayerView;
    const twilight = {
      type: 'play-short-event', player: base.self.id, cardInstanceId: id('self', '9003'),
      targetInstanceId: id(side, '9001'),
    } as unknown as GameAction;
    const legalActions = computeLegalActions(scenario.state, scenario.actingPlayer)
      .filter(legal => legal.viable).map(legal => legal.action);
    const context: ModuleContext = {
      view, cardPool: loadCardPool(), legalActions, tunables: DEFAULT_TUNABLES,
      standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES),
    };
    return { twilight, context };
  };

  test('on their Doors of Night is worth the Minions Stir upgrade it takes off our companies, and the card', () => {
    const { twilight, context } = setup(false);
    const evaluation = eventsModule.evaluate(twilight, context)!;
    expect(JSON.stringify(evaluation.rationale)).toMatch(/takes their Doors of Night out of play — [0-9.]+ of harm off our companies/);
    expect(evaluation.utility).toBeGreaterThan(0);
  });

  test('on our own Doors of Night in our own turn is worth the harm it was doing to our companies', () => {
    // What strong players do: Doors of Night against their movement, then
    // Twilight on it in their own turn (game mvjum705-ua2jlu, seq 165).
    const { twilight, context } = setup(true);
    const evaluation = eventsModule.evaluate(twilight, context)!;
    expect(JSON.stringify(evaluation.rationale))
      .toMatch(/takes our own Doors of Night out of play before our movement — [0-9.]+ of harm off our companies/);
    expect(evaluation.utility).toBeGreaterThan(0);
  });

  test('on our own Doors of Night in our own turn is played even when nothing we can see reads it', () => {
    // Most of what Doors of Night does is in the opponent's hand; strong
    // players cancel their own before moving whatever the board shows.
    const { twilight, context } = setup(true);
    const bare = {
      ...context,
      view: {
        ...context.view,
        self: { ...context.view.self, cardsInPlay: context.view.self.cardsInPlay.filter(c => c.definitionId !== 'tw-61') },
      },
    } as ModuleContext;
    const evaluation = eventsModule.evaluate(twilight, { ...bare, standing: computeStanding(bare.view, testWinProbModel(), DEFAULT_TUNABLES) })!;
    expect(JSON.stringify(evaluation.rationale)).toContain('what it enables in their hand');
    expect(evaluation.utility).toBeGreaterThan(0);
  });

  test('on our own Doors of Night in their turn is not played: it is working for our attacks', () => {
    const { twilight, context } = setup(true, true);
    const evaluation = eventsModule.evaluate(twilight, context)!;
    expect(JSON.stringify(evaluation.rationale)).not.toContain('of harm off our companies');
    expect(evaluation.utility).toBeLessThan(0);
  });
});

describe('discarding the Ahunt that is attacking our company', () => {
  // Regression (game myb86w9u-dqiups seq 865): our own Itangast Ahunt was
  // attacking Gimli's company, and Marvels Told went on the opponent's
  // Scimitars of Steel — which does nothing to a Dragon — because a discard of
  // our own hazard was priced at 0 before anything looked at the combat.
  // Discarding the Ahunt ends its attack (CoE 9.4.1).
  const AHUNT_ID = 'p1-94';
  const SCIMITARS_ID = 'p2-36';
  const COMBAT = {
    attackSource: { type: 'ahunt', longEventInstanceId: AHUNT_ID },
    companyId: 'co-1',
    defendingPlayerId: 'p1',
    attackingPlayerId: 'p2',
    strikesTotal: 4,
    strikeProwess: 16,
    creatureBody: 7,
    creatureRace: 'dragon',
    phase: 'assign-strikes',
    strikeAssignments: [],
    currentStrikeIndex: 0,
    detainment: false,
  };
  /** Gimli's company with his sage follower, and the two hazards in play. */
  const COMPANY = {
    company: { id: 'co-1', siteDefinitionId: SITE },
    characters: [testCharacter('p1-159', DWARF, 5, 8), testCharacter('p1-162', SAGE, 0, 5)],
    selfInPlay: [{ instanceId: AHUNT_ID, definitionId: AHUNT }],
    opponentInPlay: [{ instanceId: SCIMITARS_ID, definitionId: SCIMITARS }],
  };

  test('is preferred to discarding a hazard that does nothing to the attack', () => {
    const view = testCombatView(context().view, {
      ...COMPANY,
      combat: COMBAT,
    });
    const position = { ...context(), view, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
    const ahunt = eventsModule.evaluate(playDiscarding('c-removal', AHUNT_ID), position)!;
    const scimitars = eventsModule.evaluate(playDiscarding('c-removal', SCIMITARS_ID), position);
    expect(ahunt).not.toBeNull();
    expect(ahunt.expectedTsd).toBeGreaterThan(0);
    expect(ahunt.expectedTsd).toBeGreaterThan(scimitars?.expectedTsd ?? Number.NEGATIVE_INFINITY);
  });

  test('and says it ends the attack', () => {
    const view = testCombatView(context().view, {
      ...COMPANY,
      combat: COMBAT,
    });
    const position = { ...context(), view, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
    const ahunt = eventsModule.evaluate(playDiscarding('c-removal', AHUNT_ID), position)!;
    const text = JSON.stringify(ahunt.rationale);
    expect(text).toContain('ends its attack');
    expect(text).toContain('Itangast Ahunt');
  });

  test('but with no attack in progress it is still our own hazard', () => {
    const view = testCombatView(context().view, {
      ...COMPANY,
      combat: null,
    });
    const position = { ...context(), view, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
    const quiet = eventsModule.evaluate(playDiscarding('c-removal', AHUNT_ID), position)!;
    expect(JSON.stringify(quiet.rationale)).toContain('our own hazard');
  });

  test('nor when the Ahunt is attacking the opponent\'s company', () => {
    const view = testCombatView(context().view, {
      ...COMPANY,
      combat: { ...COMBAT, companyId: 'co-theirs', defendingPlayerId: 'p2', attackingPlayerId: 'p1' },
    });
    const position = { ...context(), view, standing: computeStanding(view, testWinProbModel(), DEFAULT_TUNABLES) };
    const theirs = eventsModule.evaluate(playDiscarding('c-removal', AHUNT_ID), position)!;
    expect(JSON.stringify(theirs.rationale)).toContain('our own hazard');
  });
});
