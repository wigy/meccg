/**
 * @module dm-99.test
 *
 * Card test: Waylaid, Wounded, and Orc-dragged (dm-99)
 * Type: hazard-event (permanent)
 *
 * "Playable on a Hobbit facing a strike from an Orc attack. Target Hobbit
 * receives +2 prowess against the strike. If strike is successful, he is not
 * harmed and is taken prisoner at a Dark-hold [{D}], Shadow-hold [{S}], or
 * Ruins & Lairs [{R}]. If the Hobbit bears a ring, his player makes a roll at
 * the start of each of his untap phases—if the result is less than 7, discard
 * the ring. Rescue-attacks (3): Orcs — 3 strikes with 6 prowess, Orcs — 4
 * strikes with 7 prowess, Orcs — 5 strikes with 8 prowess."
 *
 * Engine support:
 *   - play-window { phase: "combat", step: "resolve-strike" }
 *   - play-target filter { "target.race": "hobbit", "attack.race": "orc" }
 *   - on-event self-enters-play-combat → modify-current-strike-prowess -2
 *     (the defender's +2 against this strike)
 *   - take-prisoner: rescue site drawn from a dark-hold, shadow-hold or
 *     ruins-and-lairs in the hazard player's location deck; the prisoner
 *     keeps its rings (default CoE 8.35); three fixed Orc rescue-attacks
 *   - untapRingDiscardRoll { threshold: 7 }: at the start of each of the
 *     prisoner's owner's untap phases, that player rolls once per ring the
 *     prisoner bears and discards the ring on a result below 7
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Phase, CardDefinitionId, CardInstanceId, Race, BILBO, ARAGORN, BARAD_DUR_MINION } from '../../index.js';
import type { PlayerState, ConstraintId, ActiveConstraint, HazardHost, GameState, CombatState } from '../../index.js';
import {
  LEGOLAS, RIVENDELL, LORIEN, MORIA, MINAS_TIRITH, BANDIT_LAIR,
  PRECIOUS_GOLD_RING, DAGGER_OF_WESTERNESSE,
  buildTestState, buildSitePhaseState, findCharInstanceId, companyIdAt,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  resetMint, dispatch, viableActions,
  makeShadowMHState,
} from '../test-helpers.js';

const WAYLAID = 'dm-99' as CardDefinitionId;

const orcStrikeState = (opts: {
  defender?: CardDefinitionId;
  race?: Race;
  hazardSiteDeck?: readonly CardDefinitionId[];
  strikeProwess?: number;
}) => {
  const defender = opts.defender ?? BILBO;
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    players: [
      { id: PLAYER_1, companies: [{ site: MORIA, characters: [defender] }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [WAYLAID], siteDeck: [...(opts.hazardSiteDeck ?? [BANDIT_LAIR])] },
    ],
    recompute: true,
  });
  const defenderId = findCharInstanceId(base, RESOURCE_PLAYER, defender);
  const combat: CombatState = {
    attackSource: { type: 'creature' as const, instanceId: 'fake-orc' as CardInstanceId },
    companyId: companyIdAt(base, RESOURCE_PLAYER),
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: 1,
    strikeProwess: opts.strikeProwess ?? 9,
    creatureBody: null,
    creatureRace: opts.race ?? Race.Orc,
    strikeAssignments: [{ characterId: defenderId, excessStrikes: 0, resolved: false }],
    currentStrikeIndex: 0,
    phase: 'resolve-strike' as const,
    assignmentPhase: 'done' as const,
    bodyCheckTarget: null,
    detainment: false,
  } as CombatState;
  const state: GameState = { ...base, combat, phaseState: makeShadowMHState() };
  return { state, defenderId };
};

const waylaidPlays = (state: GameState) => {
  const hand = state.players[HAZARD_PLAYER].hand;
  return viableActions(state, PLAYER_2, 'play-hazard').filter(a => {
    const id = (a.action as { cardInstanceId?: CardInstanceId }).cardInstanceId;
    return hand.find(c => c.instanceId === id)?.definitionId === WAYLAID;
  });
};

/** Play Waylaid on the struck Hobbit, then resolve the strike (tapping to fight) with a fixed roll. */
const playAndResolve = (state: GameState, roll: number): GameState => {
  const plays = waylaidPlays(state);
  expect(plays).toHaveLength(1);
  const afterPlay = dispatch(state, plays[0].action);
  const resolveActions = viableActions(afterPlay, PLAYER_1, 'resolve-strike');
  const tap = resolveActions.find(a => (a.action as { tapToFight?: boolean }).tapToFight === true) ?? resolveActions[0];
  return dispatch({ ...afterPlay, cheatRollTotal: roll }, tap.action);
};

describe('dm-99: Waylaid, Wounded, and Orc-dragged', () => {
  beforeEach(() => resetMint());

  // ---- Playability ----

  test('playable on a Hobbit facing an Orc strike', () => {
    const { state } = orcStrikeState({});
    expect(waylaidPlays(state)).toHaveLength(1);
  });

  test('not playable on a non-Hobbit facing an Orc strike', () => {
    const { state } = orcStrikeState({ defender: ARAGORN });
    expect(waylaidPlays(state)).toHaveLength(0);
  });

  test('not playable on a Hobbit facing a non-Orc strike', () => {
    const { state } = orcStrikeState({ race: Race.Troll });
    expect(waylaidPlays(state)).toHaveLength(0);
  });

  test('requires a Dark-hold, Shadow-hold or Ruins & Lairs rescue site in the hazard location deck', () => {
    expect(waylaidPlays(orcStrikeState({ hazardSiteDeck: [BARAD_DUR_MINION] }).state)).toHaveLength(1); // dark-hold
    resetMint();
    expect(waylaidPlays(orcStrikeState({ hazardSiteDeck: [MORIA] }).state)).toHaveLength(1); // shadow-hold
    resetMint();
    expect(waylaidPlays(orcStrikeState({ hazardSiteDeck: [BANDIT_LAIR] }).state)).toHaveLength(1); // ruins-and-lairs
    resetMint();
    expect(waylaidPlays(orcStrikeState({ hazardSiteDeck: [RIVENDELL] }).state)).toHaveLength(0); // haven only
  });

  // ---- +2 prowess against the strike ----

  test('target Hobbit receives +2 prowess against the strike', () => {
    const { state } = orcStrikeState({});
    const plays = waylaidPlays(state);
    const afterPlay = dispatch(state, plays[0].action);
    expect(afterPlay.combat!.strikeAssignments[0].strikeProwessBonus).toBe(2);
  });

  test('the +2 turns a would-be successful strike into a defeated one', () => {
    // Bilbo prowess 1 vs strike 9. Roll 7: 1 + 7 = 8 (strike succeeds without
    // the card); with +2 → 10 > 9, so Bilbo defeats the strike and is not captured.
    const { state, defenderId } = orcStrikeState({});
    const after = playAndResolve(state, 7);
    expect(after.hazardHosts).toHaveLength(0);
    expect(after.players[RESOURCE_PLAYER].characters[defenderId].status).not.toBe('inverted');
    expect(after.activeConstraints.some(c => c.kind.type === 'character-is-prisoner')).toBe(false);
  });

  // ---- Successful strike → taken prisoner ----

  test('on a successful strike the Hobbit is not wounded but taken prisoner; rings are kept, other items discarded', () => {
    const { state: base, defenderId } = orcStrikeState({ hazardSiteDeck: [BARAD_DUR_MINION] });
    const ringId = 'ring-1' as CardInstanceId;
    const daggerId = 'dagger-1' as CardInstanceId;
    const state: GameState = {
      ...base,
      players: base.players.map((p, i) => i !== RESOURCE_PLAYER ? p : {
        ...p,
        characters: {
          ...p.characters,
          [defenderId as string]: {
            ...p.characters[defenderId],
            items: [
              { instanceId: ringId, definitionId: PRECIOUS_GOLD_RING, status: 'untapped' as const },
              { instanceId: daggerId, definitionId: DAGGER_OF_WESTERNESSE, status: 'untapped' as const },
            ],
          },
        },
      }) as unknown as readonly [PlayerState, PlayerState],
    };

    const after = playAndResolve(state, 2); // 1 + 2 + 2 = 5 ≤ 9 → strike succeeds

    const bilbo = after.players[RESOURCE_PLAYER].characters[defenderId];
    expect(bilbo).toBeDefined();
    expect(bilbo.status).not.toBe('inverted');
    expect(after.hazardHosts).toHaveLength(1);
    expect(after.hazardHosts[0].prisoners).toContain(defenderId);
    expect(after.hazardHosts[0].hostCard.definitionId).toBe(WAYLAID);
    expect(after.hazardHosts[0].rescueSiteCard.definitionId).toBe(BARAD_DUR_MINION);
    expect(after.activeConstraints.some(
      c => c.kind.type === 'character-is-prisoner' && c.target.kind === 'character' && c.target.characterId === defenderId,
    )).toBe(true);
    expect(bilbo.items.map(i => i.instanceId)).toEqual([ringId]);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === daggerId)).toBe(true);
    expect(after.players[HAZARD_PLAYER].siteDeck.some(c => c.definitionId === BARAD_DUR_MINION)).toBe(false);
  });

  // ---- Rescue-attacks (3) ----

  test('rescue faces three Orc rescue-attacks: 3×6, 4×7, 5×8', () => {
    const base = buildSitePhaseState({ site: BANDIT_LAIR, characters: [ARAGORN] });
    const prisonerId = 'prisoner-bilbo' as CardInstanceId;
    const hostId = `${PLAYER_2 as string}-host1` as CardInstanceId;
    const siteInstanceId = base.players[RESOURCE_PLAYER].companies[0].currentSite!.instanceId;
    const prisonerConstraint: ActiveConstraint = {
      id: 'c-prisoner-waylaid' as ConstraintId,
      source: hostId,
      sourceDefinitionId: WAYLAID,
      scope: { kind: 'until-cleared' },
      target: { kind: 'character', characterId: prisonerId },
      kind: { type: 'character-is-prisoner', hostInstanceId: hostId },
    };
    const hazardHost: HazardHost = {
      hostCard: { instanceId: hostId, definitionId: WAYLAID },
      rescueSiteCard: { instanceId: siteInstanceId, definitionId: BANDIT_LAIR },
      prisoners: [prisonerId],
      ownedBy: PLAYER_2,
    };
    const aragornCharId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const aragorn = base.players[RESOURCE_PLAYER].characters[aragornCharId];
    const state: GameState = {
      ...base,
      players: base.players.map((p, i) => i !== RESOURCE_PLAYER ? p : {
        ...p,
        characters: {
          ...p.characters,
          [prisonerId as string]: { ...aragorn, instanceId: prisonerId, definitionId: BILBO, items: [], followers: [], controlledBy: 'general' },
        },
      }) as unknown as readonly [PlayerState, PlayerState],
      activeConstraints: [...base.activeConstraints, prisonerConstraint],
      hazardHosts: [hazardHost],
    };

    expect(viableActions(state, PLAYER_1, 'rescue-prisoner')).toHaveLength(1);
    const after = dispatch(state, { type: 'rescue-prisoner', player: PLAYER_1, hostInstanceId: hostId });
    expect(after.combat).not.toBeNull();
    expect(after.combat!.creatureRace).toBe('orc');
    expect(after.combat!.strikesTotal).toBe(3);
    expect(after.combat!.strikeProwess).toBe(6);
    expect(after.combat!.protectedFromStrikeAssignment).toContain(prisonerId);
  });

  // ---- Ring-loss roll at the start of each of the prisoner's untap phases ----

  const prisonerBeforeOwnersUntapPhase = (items: readonly { instanceId: CardInstanceId; definitionId: CardDefinitionId }[]) => {
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_2,
      players: [
        { id: PLAYER_1, companies: [{ site: MORIA, characters: [BILBO] }], hand: [], siteDeck: [RIVENDELL] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [BANDIT_LAIR] },
      ],
      recompute: true,
    });
    const bilboId = findCharInstanceId(base, RESOURCE_PLAYER, BILBO);
    const hostId = `${PLAYER_2 as string}-host1` as CardInstanceId;
    const siteInstanceId = base.players[RESOURCE_PLAYER].companies[0].currentSite!.instanceId;
    const prisonerConstraint: ActiveConstraint = {
      id: 'c-prisoner-waylaid-untap' as ConstraintId,
      source: hostId,
      sourceDefinitionId: WAYLAID,
      scope: { kind: 'until-cleared' },
      target: { kind: 'character', characterId: bilboId },
      kind: { type: 'character-is-prisoner', hostInstanceId: hostId },
    };
    const hazardHost: HazardHost = {
      hostCard: { instanceId: hostId, definitionId: WAYLAID },
      rescueSiteCard: { instanceId: siteInstanceId, definitionId: MORIA },
      prisoners: [bilboId],
      ownedBy: PLAYER_2,
    };
    const state: GameState = {
      ...base,
      players: base.players.map((p, i) => i !== RESOURCE_PLAYER ? p : {
        ...p,
        characters: {
          ...p.characters,
          [bilboId as string]: {
            ...p.characters[bilboId],
            items: items.map(it => ({ ...it, status: 'untapped' as const })),
          },
        },
      }) as unknown as readonly [PlayerState, PlayerState],
      activeConstraints: [...base.activeConstraints, prisonerConstraint],
      hazardHosts: [hazardHost],
      phaseState: {
        phase: Phase.EndOfTurn, step: 'signal-end',
        discardDone: [true, true], resetHandDone: [true, true],
      } as GameState['phaseState'],
    };
    return { state, bilboId };
  };

  const RING_ID = 'ring-1' as CardInstanceId;
  const DAGGER_ID = 'dagger-1' as CardInstanceId;

  test('entering the prisoner owner\'s untap phase enqueues a ring roll rolled by the prisoner\'s player', () => {
    const { state } = prisonerBeforeOwnersUntapPhase([
      { instanceId: RING_ID, definitionId: PRECIOUS_GOLD_RING },
      { instanceId: DAGGER_ID, definitionId: DAGGER_OF_WESTERNESSE },
    ]);
    const ended = dispatch(state, { type: 'pass', player: PLAYER_2 });

    expect(ended.phaseState.phase).toBe(Phase.Untap);
    expect(ended.activePlayer).toBe(PLAYER_1);
    // One roll for the ring only — the dagger is not a ring.
    expect(ended.pendingResolutions).toHaveLength(1);
    const res = ended.pendingResolutions[0];
    expect(res.actor).toBe(PLAYER_1);
    if (res.kind.type !== 'dice-check') throw new Error('expected dice-check');
    expect(res.kind.targetInstanceId).toBe(RING_ID);
    expect(viableActions(ended, PLAYER_1, 'resolve-dice-check')).toHaveLength(1);
    expect(viableActions(ended, PLAYER_2, 'resolve-dice-check')).toHaveLength(0);
  });

  test('no ring roll when the prisoner bears no ring', () => {
    const { state } = prisonerBeforeOwnersUntapPhase([{ instanceId: DAGGER_ID, definitionId: DAGGER_OF_WESTERNESSE }]);
    const ended = dispatch(state, { type: 'pass', player: PLAYER_2 });
    expect(ended.phaseState.phase).toBe(Phase.Untap);
    expect(ended.pendingResolutions).toHaveLength(0);
  });

  test('a roll below 7 discards the ring', () => {
    const { state, bilboId } = prisonerBeforeOwnersUntapPhase([{ instanceId: RING_ID, definitionId: PRECIOUS_GOLD_RING }]);
    const ended = dispatch(state, { type: 'pass', player: PLAYER_2 });
    const roll = viableActions(ended, PLAYER_1, 'resolve-dice-check')[0];
    const after = dispatch({ ...ended, cheatRollTotal: 6 }, roll.action);

    expect(after.players[RESOURCE_PLAYER].characters[bilboId].items).toHaveLength(0);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === RING_ID)).toBe(true);
    // Still a prisoner.
    expect(after.hazardHosts[0].prisoners).toContain(bilboId);
    expect(after.pendingResolutions).toHaveLength(0);
  });

  test('a roll of 7 or more keeps the ring', () => {
    const { state, bilboId } = prisonerBeforeOwnersUntapPhase([{ instanceId: RING_ID, definitionId: PRECIOUS_GOLD_RING }]);
    const ended = dispatch(state, { type: 'pass', player: PLAYER_2 });
    const roll = viableActions(ended, PLAYER_1, 'resolve-dice-check')[0];
    const after = dispatch({ ...ended, cheatRollTotal: 7 }, roll.action);

    expect(after.players[RESOURCE_PLAYER].characters[bilboId].items.map(i => i.instanceId)).toEqual([RING_ID]);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === RING_ID)).toBe(false);
  });
});
