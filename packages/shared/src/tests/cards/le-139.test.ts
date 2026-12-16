/**
 * @module le-139.test
 *
 * Card test: Something Has Slipped (le-139)
 * Type: hazard-event (permanent, company-targeting)
 * Text:
 *   "Playable on a company. If a character in the company becomes wounded,
 *    the prowess of each character in the company is modified by -2 for the
 *    rest of the turn. Discard this card during its organization phase if the
 *    company is at a Haven/Darkhaven [{H}]. Cannot be duplicated on a given
 *    company."
 *
 * CRF 22 rulings exercised here:
 *   - "The -2 applies for each character that is wounded." (cumulative)
 *   - "Wounding an ally triggers this card."
 *   - "You cannot «become wounded» if you are already wounded before the
 *     strike."
 *
 * Effects:
 * | # | Effect                                                       | Status |
 * |---|--------------------------------------------------------------|--------|
 * | 1 | play-target: company                                         | OK     |
 * | 2 | on-event: company-member-wounded → add-constraint            | OK     |
 * |   |   company-stat-modifier prowess -2, scope turn               |        |
 * | 3 | on-event: organization-phase-start discard at haven          | OK     |
 * | 4 | duplication-limit: scope company, max 1                      | OK     |
 *
 * The wound trigger fires from strike resolution (`combat-strike.ts` →
 * `applyCompanyMemberWoundedConstraints`) and from any non-strike wound
 * (e.g. Escape tw-229, via `applyCharacterStatusChange`), so the penalty is
 * live for any later strike of the same turn.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  RIVENDELL, LORIEN, MINAS_TIRITH,
  viableActions, getCharacter,
  companyIdAt, makeMHState, makeDoubleWildernessMHState,
  baseProwess,
  runActions, reduce, executeAction,
  playHazardAndResolve, playCreatureHazardAndResolve, runCreatureCombat,
  handCardId, findCharInstanceId, attachAllyToChar, setCharStatus,
  Alignment, CardStatus,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  MORIA, ELROND, makeCancelWindowCombat, dispatch, resolveChain,
} from '../test-helpers.js';
import type { CardInPlay, CardInstanceId, CardDefinitionId, GameState } from '../../index.js';
import { Race } from '../../index.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';
import { sweepExpired } from '../../engine/pending.js';

const SOMETHING_HAS_SLIPPED = 'le-139' as CardDefinitionId;
const ESCAPE = 'tw-229' as CardDefinitionId;        // cancels attack, wounds the target

// Minion fixtures
const GORBAG = 'le-11' as CardDefinitionId;        // orc, prowess 6, body 9
const ASTERNAK = 'le-1' as CardDefinitionId;       // man, prowess 5, body 7
const WAR_WOLF = 'le-157' as CardDefinitionId;     // minion ally, prowess 2, body 7
const GIANT = 'tw-39' as CardDefinitionId;         // creature, 1 strike, prowess 13, keyed {w}{w}

// Minion sites
const DOL_GULDUR = 'le-367' as CardDefinitionId;       // Darkhaven
const BAG_END_MINION = 'le-350' as CardDefinitionId;   // free-hold

const WILDERNESS_KEYING = { method: 'region-type' as const, value: 'wilderness' };

/** Card-in-play record binding a copy of le-139 to the given company. */
const slipped = (companyId: CardInPlay['companyId'], id = 'shs-1'): CardInPlay => ({
  instanceId: id as CardInstanceId,
  definitionId: SOMETHING_HAS_SLIPPED,
  status: CardStatus.Untapped,
  companyId,
});

/**
 * M/H state: a minion company (Gorbag + Asternak) moving through a
 * wilderness, Something Has Slipped bound to it, the hazard player holding
 * the given creatures.
 */
const mhWithSlipped = (hazardHand: CardDefinitionId[]): GameState => {
  const base = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site: BAG_END_MINION, characters: [GORBAG, ASTERNAK] }],
        hand: [],
        siteDeck: [DOL_GULDUR],
      },
      {
        id: PLAYER_2,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand: hazardHand,
        siteDeck: [MINAS_TIRITH],
      },
    ],
  });
  const companyId = companyIdAt(base, RESOURCE_PLAYER);
  return {
    ...base,
    players: [
      base.players[RESOURCE_PLAYER],
      { ...base.players[HAZARD_PLAYER], cardsInPlay: [slipped(companyId)] },
    ] as unknown as GameState['players'],
    phaseState: makeDoubleWildernessMHState({ hazardLimitAtReveal: 4 }),
  };
};

describe('Something Has Slipped (le-139)', () => {
  beforeEach(() => resetMint());

  // ── Playable on a company ──────────────────────────────────────────────────

  test('playable on a company; resolves into play bound to that company', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: BAG_END_MINION, characters: [GORBAG] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: RIVENDELL, characters: [ARAGORN] }],
          hand: [SOMETHING_HAS_SLIPPED],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });
    const ready = { ...state, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const actions = viableActions(ready, PLAYER_2, 'play-hazard');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as { targetCompanyId?: unknown }).targetCompanyId).toBe(companyId);

    const after = playHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId);
    const inPlay = after.players[HAZARD_PLAYER].cardsInPlay.find(c => c.definitionId === SOMETHING_HAS_SLIPPED);
    expect(inPlay?.companyId).toBe(companyId);
  });

  // ── Wound trigger: -2 prowess to every character in the company ───────────

  test('no penalty while nobody in the company is wounded', () => {
    const state = recomputeDerived(mhWithSlipped([]));
    expect(getCharacter(state, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(baseProwess(GORBAG));
    expect(getCharacter(state, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK));
  });

  test('a character becoming wounded gives every character in the company -2 prowess', () => {
    const ready = mhWithSlipped([GIANT]);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);

    // Gorbag (6) rolls 2 → 8 < Giant 13: wounded; body roll 2 ≤ 9 survives.
    const afterCombat = runCreatureCombat(afterChain, GORBAG, 2, 2);

    expect(getCharacter(afterCombat, RESOURCE_PLAYER, GORBAG).status).toBe(CardStatus.Inverted);
    expect(getCharacter(afterCombat, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(baseProwess(GORBAG) - 2);
    expect(getCharacter(afterCombat, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK) - 2);
    // A character outside the company is unaffected.
    expect(getCharacter(afterCombat, HAZARD_PLAYER, LEGOLAS).effectiveStats.prowess).toBe(baseProwess(LEGOLAS));
  });

  test('no penalty when the strike fails to wound', () => {
    const ready = mhWithSlipped([GIANT]);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);

    const afterCombat = runCreatureCombat(afterChain, GORBAG, 12, null);

    expect(getCharacter(afterCombat, RESOURCE_PLAYER, GORBAG).status).not.toBe(CardStatus.Inverted);
    expect(getCharacter(afterCombat, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK));
  });

  test('the -2 applies for each character wounded (cumulative, CRF)', () => {
    const ready = mhWithSlipped([GIANT, GIANT]);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);

    const chain1 = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);
    const afterFirst = runCreatureCombat(chain1, GORBAG, 2, 2);
    expect(getCharacter(afterFirst, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK) - 2);

    const chain2 = playCreatureHazardAndResolve(afterFirst, PLAYER_2, handCardId(afterFirst, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);
    const afterSecond = runCreatureCombat(chain2, ASTERNAK, 2, 2);

    expect(getCharacter(afterSecond, RESOURCE_PLAYER, ASTERNAK).status).toBe(CardStatus.Inverted);
    expect(getCharacter(afterSecond, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(baseProwess(GORBAG) - 4);
    expect(getCharacter(afterSecond, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK) - 4);
  });

  test('a character already wounded before the strike does not "become wounded" (CRF)', () => {
    const base = mhWithSlipped([GIANT]);
    // Gorbag is already wounded and Asternak tapped, so nobody is eligible
    // for the defender's assignment — the attacker puts the strike on Gorbag.
    const ready = setCharStatus(
      setCharStatus(base, RESOURCE_PLAYER, GORBAG, CardStatus.Inverted),
      RESOURCE_PLAYER, ASTERNAK, CardStatus.Tapped,
    );
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);

    const gorbagId = findCharInstanceId(afterChain, RESOURCE_PLAYER, GORBAG);
    // The defender has no eligible character and passes; the attacker assigns.
    const afterPass = reduce(afterChain, { type: 'pass', player: PLAYER_1 });
    expect(afterPass.error).toBeUndefined();
    const assignToGorbag = viableActions(afterPass.state, PLAYER_2, 'assign-strike')
      .find(a => (a.action as { characterId?: unknown }).characterId === gorbagId);
    expect(assignToGorbag).toBeDefined();
    let s = reduce(afterPass.state, assignToGorbag!.action).state;
    s = executeAction(s, PLAYER_1, 'resolve-strike', 2);
    // The strike hit (6 + 2 < 13): Gorbag faces a body check.
    expect(s.combat?.phase).toBe('body-check');
    s = executeAction(s, PLAYER_2, 'body-check-roll', 2);

    expect(s.activeConstraints.filter(c => c.source === ('shs-1' as CardInstanceId))).toHaveLength(0);
    expect(getCharacter(s, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK));
  });

  test('wounding an ally in the company triggers the penalty (CRF)', () => {
    const base = mhWithSlipped([GIANT]);
    const ready = attachAllyToChar(base, RESOURCE_PLAYER, GORBAG, WAR_WOLF);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    const gorbag = getCharacter(ready, RESOURCE_PLAYER, GORBAG);
    const wolfId = gorbag.allies[0].instanceId;
    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);

    const assigned = reduce(afterChain, { type: 'assign-strike', player: PLAYER_1, characterId: wolfId });
    expect(assigned.error).toBeUndefined();
    let s = executeAction(assigned.state, PLAYER_1, 'resolve-strike', 2);
    if (s.combat?.phase === 'body-check') s = executeAction(s, PLAYER_2, 'body-check-roll', 2);

    expect(getCharacter(s, RESOURCE_PLAYER, GORBAG).effectiveStats.prowess).toBe(baseProwess(GORBAG) - 2);
    expect(getCharacter(s, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK) - 2);
  });

  test('the penalty lasts only for the rest of the turn', () => {
    const ready = mhWithSlipped([GIANT]);
    const companyId = companyIdAt(ready, RESOURCE_PLAYER);
    const afterChain = playCreatureHazardAndResolve(ready, PLAYER_2, handCardId(ready, HAZARD_PLAYER), companyId, WILDERNESS_KEYING);
    const afterCombat = runCreatureCombat(afterChain, GORBAG, 2, 2);
    expect(getCharacter(afterCombat, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK) - 2);

    const nextTurn = recomputeDerived(sweepExpired(afterCombat, { kind: 'turn-end' }));
    expect(getCharacter(nextTurn, RESOURCE_PLAYER, ASTERNAK).effectiveStats.prowess).toBe(baseProwess(ASTERNAK));
    // The card itself stays in play.
    expect(nextTurn.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === SOMETHING_HAS_SLIPPED)).toBe(true);
  });

  test('a character wounded by Escape (no strike) still triggers the penalty', () => {
    // Regression (game mxpsd2lp-jp3co3): Escape cancelled Moria's orc
    // automatic-attack by wounding Orophin, but Elrond then faced the Balrog
    // attack at full prowess — Escape's wound bypassed the trigger.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [ARAGORN, ELROND] }], hand: [ESCAPE], siteDeck: [MINAS_TIRITH] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    const companyId = companyIdAt(base, RESOURCE_PLAYER);
    const withSlipped: GameState = {
      ...base,
      players: [
        base.players[RESOURCE_PLAYER],
        { ...base.players[HAZARD_PLAYER], cardsInPlay: [slipped(companyId)] },
      ] as unknown as GameState['players'],
    };
    const state = makeCancelWindowCombat(withSlipped, { creatureRace: Race.Orc });

    const escape = viableActions(state, PLAYER_1, 'cancel-attack')
      .find(ea => (ea.action as { targetCharacterId?: unknown }).targetCharacterId === findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN));
    expect(escape).toBeDefined();
    const after = recomputeDerived(resolveChain(dispatch(state, escape!.action)));

    expect(after.combat).toBeNull();
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).status).toBe(CardStatus.Inverted);
    expect(getCharacter(after, RESOURCE_PLAYER, ELROND).effectiveStats.prowess).toBe(baseProwess(ELROND) - 2);
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).effectiveStats.prowess).toBe(baseProwess(ARAGORN) - 2);
  });

  // ── Discard during organization phase at a Haven/Darkhaven ────────────────

  test.each([
    { label: 'discarded at organization phase start when company is at a Darkhaven', site: DOL_GULDUR, discarded: true },
    { label: 'stays in play when company is not at a Haven/Darkhaven', site: BAG_END_MINION, discarded: false },
  ])('$label', ({ site, discarded }) => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site, characters: [GORBAG] }],
          hand: [],
          siteDeck: [site === DOL_GULDUR ? BAG_END_MINION : DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: LORIEN, characters: [LEGOLAS] }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const withCard = {
      ...state,
      players: [
        state.players[RESOURCE_PLAYER],
        { ...state.players[HAZARD_PLAYER], cardsInPlay: [slipped(companyId)] },
      ] as typeof state.players,
    };

    const afterOrg = runActions(withCard, [
      { type: 'untap', player: PLAYER_1 },
      { type: 'pass', player: PLAYER_2 },
    ]);

    expect(afterOrg.phaseState.phase).toBe(Phase.Organization);
    expect(afterOrg.players[HAZARD_PLAYER].cardsInPlay.some(c => c.definitionId === SOMETHING_HAS_SLIPPED)).toBe(!discarded);
    expect(afterOrg.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === SOMETHING_HAS_SLIPPED)).toBe(discarded);
  });

  // ── Cannot be duplicated on a given company ───────────────────────────────

  test('cannot be duplicated on the same company', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: BAG_END_MINION, characters: [GORBAG] }],
          hand: [],
          siteDeck: [DOL_GULDUR],
        },
        {
          id: PLAYER_2,
          companies: [{ site: RIVENDELL, characters: [ARAGORN] }],
          hand: [SOMETHING_HAS_SLIPPED],
          siteDeck: [MINAS_TIRITH],
        },
      ],
    });
    const companyId = companyIdAt(state, RESOURCE_PLAYER);
    const withCopy = {
      ...state,
      players: [
        state.players[RESOURCE_PLAYER],
        { ...state.players[HAZARD_PLAYER], cardsInPlay: [slipped(companyId, 'shs-existing')] },
      ] as typeof state.players,
      phaseState: makeMHState({ activeCompanyIndex: 0 }),
    };

    expect(viableActions(withCopy, PLAYER_2, 'play-hazard')).toHaveLength(0);
  });
});
