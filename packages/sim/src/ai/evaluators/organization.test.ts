import { describe, test, expect } from 'vitest';
import type { CardDefinition, GameAction, PlayerView } from '@meccg/shared';
import { organizationEvaluator } from './organization.js';
import { hasDirectlyPlayableMovement } from './common.js';
import type { AiContext } from '../strategy.js';

// A major hero item playable only at ruins-and-lairs / shadow-hold / dark-hold
// sites (mirrors Hauberk of Bright Mail, tw-254).
const HAUBERK: CardDefinition = {
  cardType: 'hero-resource-item',
  subtype: 'major',
  playableAt: ['ruins-and-lairs', 'shadow-hold', 'dark-hold'],
  marshallingPoints: 2,
} as unknown as CardDefinition;

// A ruins-and-lairs site where the item can be played (mirrors Glittering
// Caves, tw-397).
const GLITTERING_CAVES: CardDefinition = {
  cardType: 'hero-site',
  name: 'Glittering Caves',
  siteType: 'ruins-and-lairs',
  playableResources: ['minor', 'major'],
  sitePath: [],
  resourceDraws: 2,
} as unknown as CardDefinition;

// A haven where the item cannot be played (mirrors Lórien, tw-408).
const LORIEN: CardDefinition = {
  cardType: 'hero-site',
  name: 'Lórien',
  siteType: 'haven',
  playableResources: [],
  sitePath: [],
  resourceDraws: 2,
} as unknown as CardDefinition;

const POOL: Record<string, CardDefinition> = {
  'tw-254': HAUBERK,
  'tw-397': GLITTERING_CAVES,
  'tw-408': LORIEN,
};

/** Build a minimal player view holding the item and a site deck. */
function makeView(siteDeck: { instanceId: string; definitionId: string }[]): PlayerView {
  return {
    self: {
      hand: [{ instanceId: 'h1', definitionId: 'tw-254' }],
      siteDeck,
      companies: [],
    },
  } as unknown as PlayerView;
}

function planMovement(destinationSite: string): GameAction {
  return { type: 'plan-movement', player: 'p2', companyId: 'company-p2-0', destinationSite } as unknown as GameAction;
}

const PASS: GameAction = { type: 'pass', player: 'p2' } as unknown as GameAction;

describe('hasDirectlyPlayableMovement', () => {
  test('true when a plan-movement targets a site where a hand resource can be played', () => {
    const view = makeView([{ instanceId: 's1', definitionId: 'tw-397' }]);
    const actions: GameAction[] = [planMovement('s1'), PASS];
    expect(hasDirectlyPlayableMovement(view, POOL, actions)).toBe(true);
  });

  test('false when the only reachable destination cannot host any hand resource', () => {
    const view = makeView([{ instanceId: 's2', definitionId: 'tw-408' }]);
    const actions: GameAction[] = [planMovement('s2'), PASS];
    expect(hasDirectlyPlayableMovement(view, POOL, actions)).toBe(false);
  });

  test('false when no plan-movement is offered', () => {
    const view = makeView([{ instanceId: 's1', definitionId: 'tw-397' }]);
    const actions: GameAction[] = [PASS];
    expect(hasDirectlyPlayableMovement(view, POOL, actions)).toBe(false);
  });
});

// Great Ship (tw-248): grants a hazard-cancel that only ever fires when the
// target company's site path contains a Coastal Sea region.
const GREAT_SHIP: CardDefinition = {
  id: 'tw-248',
  cardType: 'hero-resource-event',
  eventType: 'short',
} as unknown as CardDefinition;

// Landlocked site (mirrors Isengard, tw-404 — no coastal region in its path).
const ISENGARD: CardDefinition = {
  id: 'tw-404',
  cardType: 'hero-site',
  name: 'Isengard',
  siteType: 'ruins-and-lairs',
  sitePath: ['wilderness', 'border', 'border'],
  playableResources: [],
  resourceDraws: 2,
} as unknown as CardDefinition;

// Another landlocked site (mirrors Wellinghall, tw-437).
const WELLINGHALL: CardDefinition = {
  id: 'tw-437',
  cardType: 'hero-site',
  name: 'Wellinghall',
  siteType: 'free-hold',
  sitePath: ['wilderness', 'wilderness'],
  playableResources: [],
  resourceDraws: 1,
} as unknown as CardDefinition;

// A coastal site (mirrors Dol Amroth's path having a Coastal Sea region).
const COASTAL_SITE: CardDefinition = {
  id: 'coastal',
  cardType: 'hero-site',
  name: 'Coastal Site',
  siteType: 'free-hold',
  sitePath: ['wilderness', 'coastal'],
  playableResources: [],
  resourceDraws: 1,
} as unknown as CardDefinition;

const GREAT_SHIP_POOL: Record<string, CardDefinition> = {
  'tw-248': GREAT_SHIP,
  'tw-404': ISENGARD,
  'tw-437': WELLINGHALL,
  coastal: COASTAL_SITE,
};

function greatShipView(destinationDefId: string | null) {
  return {
    self: {
      hand: [{ instanceId: 'gs1', definitionId: 'tw-248' }],
      siteDeck: [],
      companies: [
        {
          id: 'company-p2-1',
          characters: ['c1'],
          currentSite: { instanceId: 's1', definitionId: 'tw-404', status: 'untapped' },
          destinationSite: destinationDefId
            ? { instanceId: 's2', definitionId: destinationDefId, status: 'untapped' }
            : null,
        },
      ],
    },
  } as unknown as PlayerView;
}

function playGreatShip(targetScoutInstanceId: string): GameAction {
  return {
    type: 'play-short-event',
    player: 'p2',
    cardInstanceId: 'gs1',
    targetScoutInstanceId,
  } as unknown as GameAction;
}

describe('organizationEvaluator Great Ship targeting', () => {
  // Regression: the AI tapped a character to play Great Ship on a company
  // whose current and destination sites are both landlocked (Isengard →
  // Wellinghall), wasting the card since its hazard-cancel can never fire
  // without a Coastal Sea region in the company's path.
  test('scores 0 when neither current nor destination site has a coastal path', () => {
    const view = greatShipView('tw-437');
    const context: AiContext = { view, cardPool: GREAT_SHIP_POOL, legalActions: [playGreatShip('c1')] };
    expect(organizationEvaluator.score(playGreatShip('c1'), context)).toBe(0);
  });

  test('scores positively when the destination site path includes coastal', () => {
    const view = greatShipView('coastal');
    const context: AiContext = { view, cardPool: GREAT_SHIP_POOL, legalActions: [playGreatShip('c1')] };
    expect(organizationEvaluator.score(playGreatShip('c1'), context)).toBeGreaterThan(0);
  });
});

// Halfling Strength (tw-253): can untap OR heal a *hobbit* only, via two
// separate play-options gated on the target's status.
const HALFLING_STRENGTH: CardDefinition = {
  cardType: 'hero-resource-event',
  eventType: 'short',
  effects: [
    { type: 'play-target', target: 'character', filter: { 'target.race': 'hobbit' } },
    {
      type: 'play-option',
      id: 'untap',
      when: { 'target.status': 'tapped' },
      apply: { type: 'set-character-status', status: 'untapped' },
    },
    {
      type: 'play-option',
      id: 'heal',
      when: { $and: [{ 'target.status': 'inverted' }, { phase: 'organization' }] },
      apply: { type: 'set-character-status', status: 'untapped' },
    },
  ],
} as unknown as CardDefinition;

const HOBBIT_CHAR: CardDefinition = { cardType: 'hero-character', race: 'hobbit' } as unknown as CardDefinition;
const MAN_CHAR: CardDefinition = { cardType: 'hero-character', race: 'man' } as unknown as CardDefinition;

const HEAL_ROUTING_POOL: Record<string, CardDefinition> = {
  'tw-253': HALFLING_STRENGTH,
  hobbit: HOBBIT_CHAR,
  man: MAN_CHAR,
  'tw-408': LORIEN,
};

describe('organizationEvaluator plan-movement wounded routing', () => {
  // Regression: a company with three wounded characters, only one of which
  // (a hobbit) can be healed in place by a hand card (Halfling Strength),
  // still needs the haven-routing bonus for the other two wounded characters.
  // hasHealingAvailable must require ALL wounded characters to have a
  // restore source, not just one, or the AI stops steering the whole company
  // toward a haven while two characters remain wounded.
  test('still boosts a haven destination when only one of several wounded characters can heal in place', () => {
    const view = {
      self: {
        hand: [{ instanceId: 'h1', definitionId: 'tw-253' }],
        siteDeck: [{ instanceId: 'lorien', definitionId: 'tw-408' }],
        characters: {
          sam: { instanceId: 'sam', definitionId: 'hobbit', status: 'inverted', items: [] },
          anborn: { instanceId: 'anborn', definitionId: 'man', status: 'inverted', items: [] },
          theoden: { instanceId: 'theoden', definitionId: 'man', status: 'inverted', items: [] },
        },
        companies: [
          { id: 'company-p2-0', characters: ['sam', 'anborn', 'theoden'] },
        ],
      },
    } as unknown as PlayerView;
    const action = planMovement('lorien');
    const context: AiContext = { view, cardPool: HEAL_ROUTING_POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(90);
  });
});

// A generic untap event with no target-race restriction (mirrors a card
// like Cram's untap effect, but as a hand card rather than an item).
const GENERIC_UNTAP: CardDefinition = {
  cardType: 'hero-resource-event',
  eventType: 'short',
  effects: [
    {
      type: 'play-option',
      id: 'untap',
      when: { 'target.status': 'tapped' },
      apply: { type: 'set-character-status', status: 'untapped' },
    },
  ],
} as unknown as CardDefinition;

const TAPPED_ROUTING_POOL: Record<string, CardDefinition> = {
  ...POOL,
  'tw-999': GENERIC_UNTAP,
};

describe('organizationEvaluator plan-movement tapped routing', () => {
  // Regression: the AI planned movement for a company carrying a tapped
  // character into a fresh site — exposing it to that site's automatic
  // attack at reduced prowess (CoE rule 3.iv.2: tapped defenders take -1) —
  // with no risk discount at all, unlike the existing wounded-routing logic
  // above (bug report: game msiyueqq-1r0j04, stateSeq 1417 — a tapped
  // Saruman was marched into a site auto-attack for no compensating benefit).
  function tappedView(hand: { instanceId: string; definitionId: string }[]): PlayerView {
    return {
      self: {
        hand,
        siteDeck: [{ instanceId: 's1', definitionId: 'tw-397' }],
        characters: {
          saruman: { instanceId: 'saruman', definitionId: 'man', status: 'tapped', items: [] },
        },
        companies: [
          { id: 'company-p2-0', characters: ['saruman'] },
        ],
      },
    } as unknown as PlayerView;
  }

  test('halves the score when the moving company has a tapped character with no untap source', () => {
    const view = tappedView([{ instanceId: 'h1', definitionId: 'tw-254' }]);
    const action = planMovement('s1');
    const context: AiContext = { view, cardPool: TAPPED_ROUTING_POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(20);
  });

  test('keeps the full score when the tapped character has an untap source in hand', () => {
    const view = tappedView([
      { instanceId: 'h1', definitionId: 'tw-254' },
      { instanceId: 'h2', definitionId: 'tw-999' },
    ]);
    const action = planMovement('s1');
    const context: AiContext = { view, cardPool: TAPPED_ROUTING_POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(41);
  });
});

describe('organizationEvaluator discard-character', () => {
  // Regression: an unscored discard-character action fell through to the
  // dispatcher's default weight (1), tying it with other weak actions and
  // letting the AI occasionally discard a healthy, undamaged character
  // (e.g. Glorfindel II) for no strategic reason.
  test('scores 0 — never voluntarily discard a character in play', () => {
    const action = { type: 'discard-character', player: 'p2', characterInstanceId: 'p2-102' } as unknown as GameAction;
    const context: AiContext = { view: makeView([]), cardPool: POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });
});

describe('organizationEvaluator activate-granted-action extra-region-movement', () => {
  // Regression: the AI activated Cram's extra-region-movement grant to reach
  // a site five regions away when five other sites were already legally
  // reachable within the base four-region limit — the flat "hazard removal"
  // weight (8) treated the item's one-time discard as worthwhile regardless
  // of whether the company could already move without it (bug report: game
  // msw40rsq-minsg3, stateSeq 33 — Rivendell to Edhellond via Cram, with
  // Glittering Caves/Isengard/Isle of the Ulond/Lórien/Moria all already
  // reachable for free).
  function extraRegionMovement(characterId: string): GameAction {
    return {
      type: 'activate-granted-action',
      player: 'p2',
      characterId,
      sourceCardId: 'p2-101',
      sourceCardDefinitionId: 'td-105',
      actionId: 'extra-region-movement',
      rollThreshold: 0,
    } as unknown as GameAction;
  }

  function companyView(): PlayerView {
    return {
      self: {
        hand: [],
        siteDeck: [],
        companies: [{ id: 'company-p2-0', characters: ['p2-103'] }],
      },
    } as unknown as PlayerView;
  }

  test('scores 0 when the company can already move without the extra distance', () => {
    const view = companyView();
    const action = extraRegionMovement('p2-103');
    const alreadyLegal = planMovement('s1');
    const context: AiContext = { view, cardPool: POOL, legalActions: [action, alreadyLegal] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });

  test('keeps the full weight when the company has no move without the extra distance', () => {
    const view = companyView();
    const action = extraRegionMovement('p2-103');
    const context: AiContext = { view, cardPool: POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(8);
  });
});

describe('organizationEvaluator pass suppression', () => {
  // Regression: a healthy company holding a playable item passed the
  // organization phase instead of declaring movement to a site where the
  // item could be played. Pass must score 0 when such a move is available.
  test('pass scores 0 when a productive movement is available', () => {
    const view = makeView([{ instanceId: 's1', definitionId: 'tw-397' }]);
    const context: AiContext = { view, cardPool: POOL, legalActions: [planMovement('s1'), PASS] };
    expect(organizationEvaluator.score(PASS, context)).toBe(0);
  });

  test('pass keeps its moderate weight when no productive movement is available', () => {
    const view = makeView([{ instanceId: 's2', definitionId: 'tw-408' }]);
    const context: AiContext = { view, cardPool: POOL, legalActions: [planMovement('s2'), PASS] };
    expect(organizationEvaluator.score(PASS, context)).toBe(5);
  });
});

describe('organizationEvaluator discard-character', () => {
  // Regression: with no case for 'discard-character', the dispatcher's flat
  // default weight (1) made discarding a healthy, useful character as likely
  // as any good play — the AI discarded Anborn (a follower at a haven, so
  // rule 3.22 legally allowed the discard) for no reason (bug report:
  // game msdenbx7-gcyhn5, stateSeq 376). The heuristic has no model of when
  // a voluntary discard is worth it, so it must score 0 until it does.
  function discardCharacter(characterInstanceId: string): GameAction {
    return { type: 'discard-character', player: 'p2', characterInstanceId } as unknown as GameAction;
  }

  test('scores 0 for discarding a character', () => {
    const view = makeView([]);
    const action = discardCharacter('anborn');
    const context: AiContext = { view, cardPool: POOL, legalActions: [action] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });
});

describe('organizationEvaluator rebuilding after losing every character', () => {
  // Regression: h1 vs h2, seed 32. A corruption check took the last character
  // out of play, leaving the player with no companies. Anborn (0 MP, prowess 2,
  // 0 DI) scored 2 against pass's flat 5, so the player passed every
  // organization phase from turn 48 to the 25000-decision limit — it could
  // never move, score, or end the game. With nothing in play, any character
  // must outrank passing.
  const ANBORN: CardDefinition = {
    cardType: 'hero-character',
    name: 'Anborn',
    prowess: 2,
    mind: 2,
    directInfluence: 0,
    marshallingPoints: 0,
  } as unknown as CardDefinition;

  const REBUILD_POOL: Record<string, CardDefinition> = { anborn: ANBORN, 'tw-408': LORIEN };

  /** A view holding Anborn in hand, with `characters` in play as given. */
  function rebuildView(charactersInPlay: Record<string, unknown>): PlayerView {
    return {
      self: {
        hand: [{ instanceId: 'c1', definitionId: 'anborn' }],
        siteDeck: [{ instanceId: 's1', definitionId: 'tw-408' }],
        generalInfluenceUsed: 0,
        characters: charactersInPlay,
        companies: Object.keys(charactersInPlay).length > 0
          ? [{ id: 'company-p2-0', characters: Object.keys(charactersInPlay) }]
          : [],
      },
    } as unknown as PlayerView;
  }

  const PLAY_ANBORN: GameAction = {
    type: 'play-character', player: 'p2', characterInstanceId: 'c1', atSite: 's1', controlledBy: 'general',
  } as unknown as GameAction;

  test('a low-stat character outranks pass when nothing is in play', () => {
    const view = rebuildView({});
    const context: AiContext = { view, cardPool: REBUILD_POOL, legalActions: [PLAY_ANBORN, PASS] };
    const playScore = organizationEvaluator.score(PLAY_ANBORN, context)!;
    expect(playScore).toBeGreaterThan(5);
    expect(organizationEvaluator.score(PASS, context)).toBe(0);
  });

  test('the bonus applies only while nothing is in play', () => {
    const view = rebuildView({ theoden: { instanceId: 'theoden', definitionId: 'anborn', status: 'inverted', items: [] } });
    const context: AiContext = { view, cardPool: REBUILD_POOL, legalActions: [PLAY_ANBORN, PASS] };
    expect(organizationEvaluator.score(PLAY_ANBORN, context)).toBe(2);
    expect(organizationEvaluator.score(PASS, context)).toBe(5);
  });
});

// A combat-only short event with no play-target — never counts as
// "playable at" any site (mirrors Dark Quarrels, tw-207).
const COMBAT_ONLY_EVENT: CardDefinition = {
  cardType: 'hero-resource-event',
  eventType: 'short',
} as unknown as CardDefinition;

const DRAW_ONLY_POOL: Record<string, CardDefinition> = {
  'tw-207': COMBAT_ONLY_EVENT,
  'tw-408': LORIEN,
};

describe('organizationEvaluator plan-movement draw-only fallback', () => {
  // Regression: game mt1hq0up-cuc6lz, stateSeq 144 — the AI's hand held only
  // combat-only short events (no site-targeted resource cards), so every
  // plan-movement candidate scored 0 (no direct play, and the haven-in-deck
  // bonus needs a hand card playable somewhere in the deck too). pass's flat
  // weight (5) then won every organization phase and the AI camped at
  // Rivendell for three consecutive turns instead of taking the free
  // resource draw at a perfectly safe haven.
  test('a safe haven with a resource-draw box outscores pass even with nothing directly playable', () => {
    const view = {
      self: {
        hand: [{ instanceId: 'h1', definitionId: 'tw-207' }],
        siteDeck: [{ instanceId: 's2', definitionId: 'tw-408' }],
        companies: [],
      },
    } as unknown as PlayerView;
    const action = planMovement('s2');
    const context: AiContext = { view, cardPool: DRAW_ONLY_POOL, legalActions: [action, PASS] };
    const moveScore = organizationEvaluator.score(action, context)!;
    const passScore = organizationEvaluator.score(PASS, context)!;
    expect(moveScore).toBeGreaterThan(passScore);
  });
});

// Two leader-keyword minion characters (mirrors le-45 Troll-chief and le-31
// Orc Captain) plus one non-leader (le-2 Belegorn).
const TROLL_CHIEF: CardDefinition = {
  cardType: 'minion-character',
  keywords: ['leader'],
} as unknown as CardDefinition;

const ORC_CAPTAIN: CardDefinition = {
  cardType: 'minion-character',
  keywords: ['leader'],
} as unknown as CardDefinition;

const BELEGORN: CardDefinition = {
  cardType: 'minion-character',
  keywords: [],
} as unknown as CardDefinition;

const DOL_GULDUR: CardDefinition = {
  cardType: 'minion-site',
  name: 'Dol Guldur',
  siteType: 'dark-hold',
  playableResources: [],
  sitePath: [],
} as unknown as CardDefinition;

const LEADER_POOL: Record<string, CardDefinition> = {
  'le-45': TROLL_CHIEF,
  'le-31': ORC_CAPTAIN,
  'le-2': BELEGORN,
  'le-dg': DOL_GULDUR,
};

function leaderStuckView() {
  return {
    self: {
      hand: [],
      siteDeck: [],
      characters: {
        trollChief: { instanceId: 'trollChief', definitionId: 'le-45', status: 'untapped', items: [] },
        orcCaptain: { instanceId: 'orcCaptain', definitionId: 'le-31', status: 'untapped', items: [] },
        belegorn: { instanceId: 'belegorn', definitionId: 'le-2', status: 'untapped', items: [] },
      },
      companies: [
        {
          id: 'company-p2-1',
          characters: ['trollChief', 'orcCaptain', 'belegorn'],
          currentSite: { instanceId: 'dg', definitionId: 'le-dg', status: 'untapped' },
        },
      ],
    },
  } as unknown as PlayerView;
}

function splitCompany(characterId: string): GameAction {
  return {
    type: 'split-company',
    player: 'p2',
    sourceCompanyId: 'company-p2-1',
    characterId,
  } as unknown as GameAction;
}

describe('organizationEvaluator split-company leader shedding', () => {
  // Regression: game mttrgt9q-d2jegf, stateSeq 467 — a minion company
  // carrying two leader-keyword characters (Troll-chief, Orc Captain) sat at
  // Dol Guldur (a dark-hold, not a haven) for 15 turns. Rule 3.26 blocks the
  // legal-action generator from offering ANY plan-movement for a company
  // with more than one leader outside a haven, so the company could never
  // move again — split-company must outscore pass to break the deadlock.
  test('scores splitting off an excess leader highly outside a haven', () => {
    const view = leaderStuckView();
    const action = splitCompany('trollChief');
    const context: AiContext = { view, cardPool: LEADER_POOL, legalActions: [action, PASS] };
    const splitScore = organizationEvaluator.score(action, context)!;
    const passScore = organizationEvaluator.score(PASS, context)!;
    expect(splitScore).toBeGreaterThan(passScore);
  });

  test('does not force a split for the non-leader character', () => {
    const view = leaderStuckView();
    const action = splitCompany('belegorn');
    const context: AiContext = { view, cardPool: LEADER_POOL, legalActions: [action, PASS] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });

  test('still splits at a haven, since two leaders block movement from there too', () => {
    const view = leaderStuckView();
    (view.self.companies[0] as { currentSite: unknown }).currentSite = {
      instanceId: 'haven', definitionId: 'le-haven', status: 'untapped',
    };
    const pool = { ...LEADER_POOL, 'le-haven': LORIEN };
    const action = splitCompany('trollChief');
    const context: AiContext = { view, cardPool: pool, legalActions: [action, PASS] };
    expect(organizationEvaluator.score(action, context)!).toBeGreaterThan(organizationEvaluator.score(PASS, context)!);
  });
});

// Indûr the Ringwraith (le-54), The Mouth (le-24) and Hador (le-16) — the
// stranded company of game mug20f0y-eqi6j0.
const INDUR: CardDefinition = {
  cardType: 'minion-character',
  race: 'ringwraith',
  keywords: [],
} as unknown as CardDefinition;

const THE_MOUTH: CardDefinition = {
  cardType: 'minion-character',
  race: 'man',
  keywords: [],
} as unknown as CardDefinition;

const HADOR: CardDefinition = {
  cardType: 'minion-character',
  race: 'dunadan',
  keywords: [],
} as unknown as CardDefinition;

const MINAS_MORGUL: CardDefinition = {
  cardType: 'minion-site',
  name: 'Minas Morgul',
  siteType: 'haven',
  playableResources: [],
  sitePath: [],
} as unknown as CardDefinition;

const RINGWRAITH_POOL: Record<string, CardDefinition> = {
  'le-54': INDUR,
  'le-24': THE_MOUTH,
  'le-16': HADOR,
  'le-390': MINAS_MORGUL,
};

function ringwraithMixedView() {
  return {
    self: {
      hand: [],
      siteDeck: [],
      characters: {
        indur: { instanceId: 'indur', definitionId: 'le-54', status: 'untapped', items: [], followers: [] },
        mouth: { instanceId: 'mouth', definitionId: 'le-24', status: 'untapped', items: [], followers: [] },
        hador: { instanceId: 'hador', definitionId: 'le-16', status: 'untapped', items: [], followers: [] },
      },
      companies: [
        {
          id: 'company-p2-1',
          characters: ['mouth', 'hador', 'indur'],
          currentSite: { instanceId: 'mm', definitionId: 'le-390', status: 'untapped' },
        },
      ],
    },
  } as unknown as PlayerView;
}

describe('organizationEvaluator Ringwraith company composition', () => {
  // Regression: game mug20f0y-eqi6j0, stateSeq 1224 — the AI merged Indûr the
  // Ringwraith with The Mouth and Hador at Minas Morgul. Rule 3.07 lets such a
  // mixed company exist only at a Darkhaven, so the engine offers it no
  // plan-movement at all; the AI never split it and the company sat at Minas
  // Morgul for the rest of the game.
  test('scores splitting the Ringwraith off a mixed company above pass', () => {
    const view = ringwraithMixedView();
    const action = splitCompany('indur');
    const context: AiContext = { view, cardPool: RINGWRAITH_POOL, legalActions: [action, PASS] };
    expect(organizationEvaluator.score(action, context)!).toBeGreaterThan(organizationEvaluator.score(PASS, context)!);
  });

  test('does not favour a split that leaves the Ringwraith still mixed', () => {
    const view = ringwraithMixedView();
    const action = splitCompany('hador');
    const context: AiContext = { view, cardPool: RINGWRAITH_POOL, legalActions: [action, PASS] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });

  test('never merges a Ringwraith company into a non-Ringwraith one', () => {
    const view = ringwraithMixedView();
    (view.self as { companies: unknown }).companies = [
      { id: 'company-p2-1', characters: ['indur'], currentSite: { instanceId: 'mm', definitionId: 'le-390', status: 'untapped' } },
      { id: 'company-p2-2', characters: ['mouth', 'hador'], currentSite: { instanceId: 'mm', definitionId: 'le-390', status: 'untapped' } },
    ];
    const action = {
      type: 'merge-companies', player: 'p2', sourceCompanyId: 'company-p2-1', targetCompanyId: 'company-p2-2',
    } as unknown as GameAction;
    const context: AiContext = { view, cardPool: RINGWRAITH_POOL, legalActions: [action, PASS] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });
});

describe('organizationEvaluator activate-granted-action return-self-to-hand', () => {
  // Regression: the AI returned its own I'll Report You (le-196) to hand and
  // immediately replayed it on the same leader, over and over within one
  // organization phase (bug report: game mx2qf1xu-0lwq7w, stateSeq 943-987).
  // The free return scored 8 (above pass 5) and the replay scored higher still.
  test('scores 0 so the AI never bounces its own permanent event to hand', () => {
    const view = { self: { hand: [], siteDeck: [], companies: [] } } as unknown as PlayerView;
    const action = {
      type: 'activate-granted-action',
      player: 'p2',
      characterId: 'p2-197',
      sourceCardId: 'p2-23',
      sourceCardDefinitionId: 'le-196',
      actionId: 'return-self-to-hand',
      rollThreshold: 0,
    } as unknown as GameAction;
    const pass = { type: 'pass', player: 'p2' } as unknown as GameAction;
    const context: AiContext = { view, cardPool: POOL, legalActions: [action, pass] };
    expect(organizationEvaluator.score(action, context)).toBe(0);
  });
});

describe('organizationEvaluator direct influence', () => {
  // Feature request: the AI almost never put characters under another
  // character's direct influence, so its general influence filled up and its
  // factions were exposed to Muster Disperses (discarded unless 2d6 + unused
  // general influence ≥ 11).
  const LEADER: CardDefinition = {
    cardType: 'hero-character', name: 'Aragorn', prowess: 6, mind: 9, directInfluence: 3, marshallingPoints: 3,
  } as unknown as CardDefinition;
  const HOBBIT: CardDefinition = {
    cardType: 'hero-character', name: 'Sam', prowess: 1, mind: 2, directInfluence: 0, marshallingPoints: 0,
  } as unknown as CardDefinition;
  const BIG: CardDefinition = {
    cardType: 'hero-character', name: 'Elrond', prowess: 4, mind: 8, directInfluence: 4, marshallingPoints: 3,
  } as unknown as CardDefinition;
  const RANGERS: CardDefinition = {
    cardType: 'hero-resource-faction', name: 'Rangers', influenceNumber: 10, marshallingPoints: 3,
    playableAt: [{ site: 'Bree' }],
  } as unknown as CardDefinition;
  const BREE: CardDefinition = {
    cardType: 'hero-site', name: 'Bree', siteType: 'border-hold', playableResources: [], sitePath: [],
  } as unknown as CardDefinition;
  const DI_POOL: Record<string, CardDefinition> = {
    leader: LEADER, hobbit: HOBBIT, big: BIG, rangers: RANGERS, bree: BREE, 'tw-408': LORIEN,
  };

  interface Setup {
    readonly hand?: readonly string[];
    readonly giUsed?: number;
    readonly samUnder?: 'general' | 'leader';
    readonly factionInPlay?: boolean;
    readonly site?: string;
  }

  /** Aragorn (DI 3) and Sam in one company, Sam held as given. */
  function diView(setup: Setup): PlayerView {
    const samUnder = setup.samUnder ?? 'general';
    const char = (id: string, definitionId: string, di: number, followers: string[], controlledBy: string) => ({
      instanceId: id, definitionId, status: 'untapped', items: [], allies: [], hazards: [],
      followers, controlledBy, effectiveStats: { directInfluence: di },
    });
    return {
      self: {
        alignment: 'wizard',
        hand: (setup.hand ?? []).map((d, i) => ({ instanceId: `h${i}`, definitionId: d })),
        siteDeck: [],
        generalInfluence: 20,
        generalInfluenceUsed: setup.giUsed ?? 9,
        cardsInPlay: setup.factionInPlay ? [{ instanceId: 'f1', definitionId: 'rangers' }] : [],
        characters: {
          aragorn: char('aragorn', 'leader', 3, samUnder === 'leader' ? ['sam'] : [], 'general'),
          sam: char('sam', 'hobbit', 0, [], samUnder === 'leader' ? 'aragorn' : 'general'),
        },
        companies: [{
          id: 'company-p2-0', characters: ['aragorn', 'sam'],
          currentSite: { instanceId: 's1', definitionId: setup.site ?? 'tw-408' }, destinationSite: null,
        }],
      },
    } as unknown as PlayerView;
  }

  const ctx = (view: PlayerView): AiContext => ({ view, cardPool: DI_POOL, legalActions: [PASS] });
  const playHobbit = (controlledBy: string): GameAction => ({
    type: 'play-character', player: 'p2', characterInstanceId: 'h0', atSite: 's1', controlledBy,
  } as unknown as GameAction);
  const moveSam = (controlledBy: string): GameAction => ({
    type: 'move-to-influence', player: 'p2', characterInstanceId: 'sam', controlledBy,
  } as unknown as GameAction);

  test('a direct-influence play outscores the same character under general influence', () => {
    const context = ctx(diView({ hand: ['hobbit'], samUnder: 'leader' }));
    const general = organizationEvaluator.score(playHobbit('general'), context)!;
    const follower = organizationEvaluator.score(playHobbit('aragorn'), context)!;
    expect(follower).toBeGreaterThan(general);
  });

  test('a direct-influence play is not penalised by a strained general pool', () => {
    const context = ctx(diView({ hand: ['hobbit'], giUsed: 19 }));
    expect(organizationEvaluator.score(playHobbit('general'), context)).toBe(1);
    expect(organizationEvaluator.score(playHobbit('aragorn'), context)!).toBeGreaterThan(3);
  });

  test('stacking a follower to shield a faction from Muster Disperses beats pass', () => {
    const context = ctx(diView({ factionInPlay: true, giUsed: 13 }));
    expect(organizationEvaluator.score(moveSam('aragorn'), context)!).toBeGreaterThan(5);
  });

  test('stacking a follower to make room for a character in hand beats pass', () => {
    // 7 free does not fit Elrond (mind 8); moving Sam (mind 2) frees enough.
    const context = ctx(diView({ hand: ['big'], giUsed: 13 }));
    expect(organizationEvaluator.score(moveSam('aragorn'), context)!).toBeGreaterThan(5);
  });

  test('stacking with no concrete benefit stays below pass, and un-stacking scores 0', () => {
    expect(organizationEvaluator.score(moveSam('aragorn'), ctx(diView({ giUsed: 4 })))!).toBeLessThan(5);
    expect(organizationEvaluator.score(moveSam('general'), ctx(diView({ samUnder: 'leader', giUsed: 4 })))).toBe(0);
  });

  test('never stacks under the influencer a faction attempt at the company site needs', () => {
    // Rangers (influence 10) at Bree: Aragorn must keep 3 free direct influence.
    const context = ctx(diView({ hand: ['rangers', 'big'], factionInPlay: true, giUsed: 13, site: 'bree' }));
    expect(organizationEvaluator.score(moveSam('aragorn'), context)).toBe(0);
  });

  test('un-stacks only to free the influencer for a planned faction attempt', () => {
    const context = ctx(diView({ hand: ['rangers'], samUnder: 'leader', giUsed: 4, site: 'bree' }));
    expect(organizationEvaluator.score(moveSam('general'), context)!).toBeGreaterThan(5);
  });

  test('a direct-influence play that starves a planned faction attempt loses to general influence', () => {
    const view = diView({ hand: ['hobbit', 'rangers'], giUsed: 4, site: 'bree' });
    const context = ctx(view);
    const general = organizationEvaluator.score(playHobbit('general'), context)!;
    const follower = organizationEvaluator.score(playHobbit('aragorn'), context)!;
    expect(general).toBeGreaterThan(follower);
  });
});
