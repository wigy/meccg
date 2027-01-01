/**
 * @module position.test
 *
 * Positions testers prepare: reading untrusted JSON, and building a game that
 * goes on from there.
 */

import { describe, test, expect } from 'vitest';
import { ARAGORN, buildPosition, computeLegalActions, isSiteCard, loadCardPool, parsePosition, Phase, reduce } from '../../index.js';
import type { GameState, TestPosition } from '../../index.js';

const pool = loadCardPool();
const CAVE_DRAKE = Object.entries(pool).find(([id, c]) => id.startsWith('tw-') && c.name === 'Cave-drake')![0];

const basic = {
  you: { companies: [{ site: 'Moria', characters: ['Aragorn II'] }], hand: ['Glamdring'] },
};

function parsed(raw: unknown): TestPosition {
  const r = parsePosition(raw);
  if ('problems' in r) throw new Error(r.problems.join('\n'));
  return r.position;
}

function problems(raw: unknown): string {
  const r = parsePosition(raw);
  return 'problems' in r ? r.problems.join('\n') : '';
}

function build(raw: unknown): GameState {
  // Through JSON, as the save file is.
  const save = JSON.parse(JSON.stringify(buildPosition(parsed(raw), ['Tester', 'AI-Pseudo']))) as { state: GameState };
  return { ...save.state, cardPool: pool };
}

/** The id of the site with this name in the wizards' set. */
const heroSite = (name: string): string => Object.entries(pool).find(([id, c]) => id.startsWith('tw-') && c.name === name && isSiteCard(c))![0];

describe('parsePosition', () => {
  test('names every problem', () => {
    const text = problems({
      phase: 'combat', nextRoll: 13, hands: [],
      you: { companies: [{ site: 'Aragorn II', characters: [] }], hand: ['No Such Card', 7] },
    });
    for (const want of ['phase: must be one of', 'nextRoll: must be a whole number from 2 to 12', 'unknown field "hands"',
      'no site "Aragorn II"', 'companies[0]: needs a character', 'hand[0]: no card "No Such Card"', 'hand[1]: must be a card id or name']) {
      expect(text).toContain(want);
    }
    expect(problems(null)).toContain('must be an object');
    expect(problems({})).toContain('you: must be an object');
    expect(problems({ you: { companies: [{ site: heroSite('Moria'), characters: ['__proto__'] }] } })).toContain('no character "__proto__"');
    expect(problems({ you: { ...basic.you, hand: Array(1000).fill('Glamdring') } })).toContain('at most');
  });

  test('a shared name means the card for the side\'s alignment', () => {
    const site = (alignment: string, name: string): string => {
      const p = parsed({ you: { alignment, companies: [{ site: name, characters: ['Aragorn II'] }], hand: ['Gandalf', 'Cave-drake'] } });
      return pool[p.seats[0].companies[0].site].cardType;
    };
    expect(site('wizard', 'Moria')).toBe('hero-site');
    expect(site('ringwraith', 'Moria')).toBe('minion-site');
    expect(site('balrog', 'Moria')).toBe('balrog-site');
    expect(site('fallen-wizard', 'Moria')).toBe('hero-site');
    const hand = (alignment: string) => parsed({ you: { ...basic.you, alignment, hand: ['Gandalf', 'Cave-drake', 'as-160'] } }).seats[0].hand;
    expect(hand('wizard')).toEqual(['tw-156', 'tw-020', 'as-160']);
    expect(hand('fallen-wizard')[0]).toBe('wh-4');
  });

  test('reads names without accents and case, and ids', () => {
    const p = parsed({
      you: { companies: [{ site: heroSite('Moria'), characters: ['aragorn ii'] }] },
      opponent: { companies: [{ site: heroSite('Rivendell'), characters: ['legolas'] }], hand: [CAVE_DRAKE] },
    });
    expect(p.seats[0].companies[0].characters[0].card).toBe(ARAGORN);
    expect(p.seats[1].hand).toEqual([CAVE_DRAKE]);
  });
});

describe('buildPosition', () => {
  const you = { companies: [{ site: heroSite('Moria'), characters: [{ card: 'Aragorn II', status: 'tapped', items: ['Glamdring'] }] }], hand: ['Sting'], discardPile: ['Sting'] };

  test('places both sides, and the game counts as cheated', () => {
    const state = build({ you, opponent: { alignment: 'ringwraith', companies: [{ site: heroSite('Lórien'), characters: ['Legolas'] }], hand: [CAVE_DRAKE] }, nextRoll: 9, turn: 5 });
    expect(state).toMatchObject({ cheated: true, cheatRollTotal: 9, turnNumber: 5 });
    const [a, b] = state.players;
    expect(Object.values(a.characters)[0]).toMatchObject({ definitionId: ARAGORN, status: 'tapped' });
    expect(Object.values(a.characters)[0].items).toHaveLength(1);
    expect(a.hand).toHaveLength(1);
    expect(a.discardPile).toHaveLength(1);
    expect(a.playDeck.length).toBeGreaterThan(0);
    expect(b.alignment).toBe('ringwraith');
    expect(b.hand[0].definitionId).toBe(CAVE_DRAKE);
    const ids = state.players.flatMap(p => [...p.hand, ...p.playDeck, ...p.siteDeck, ...p.discardPile, ...Object.values(p.characters)].map(c => c.instanceId));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test.each(['untap', 'organization', 'long-event', 'site', 'end-of-turn'])('someone can act in %s, on either side\'s turn', (phase) => {
    for (const active of ['you', 'opponent']) {
      const state = build({ phase, active, you });
      const viable = state.players.flatMap(p => computeLegalActions(state, p.id).filter(a => a.viable).map(a => a.action));
      expect(viable.length).toBeGreaterThan(0);
      expect(reduce(state, viable[0]).error).toBeUndefined();
      expect(state.players.findIndex(p => p.id === state.activePlayer)).toBe(active === 'you' ? 0 : 1);
    }
  });

  test('the site phase lets a company enter its site', () => {
    const state = build({ phase: 'site', you });
    expect(state.phaseState.phase).toBe(Phase.Site);
    const types = computeLegalActions(state, state.activePlayer!).filter(a => a.viable).map(a => a.action.type);
    expect(types).toContain('select-company');
  });
});
