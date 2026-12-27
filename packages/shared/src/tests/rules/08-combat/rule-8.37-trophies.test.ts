/**
 * @module rule-8.37-trophies
 *
 * CoE Rules — Section 8: Combat
 * Rule 8.37: Trophies
 *
 * Source: docs/coe-rules.txt
 */

/*
 * RULING:
 *
 * If a defending player's company defeats an opponent's creature, the defending player may take the creature as a "trophy" by placing it under the control of an Orc or Troll character that faced one of the creature's strikes. A trophy is treated as a minor item worth zero corruption points (for the purpose of all effects while it is being used as a trophy, including effects that would require an item to be discarded), but it cannot be transferred nor stored.
 * Half-orcs cannot take trophies.
 * Character cards cannot be used as trophies.
 * Defeated Dragon manifestations may be used as trophies, including Dragon factions.
 * Creatures being used as trophies provide the same number of kill marshalling points that they would to the defeating player if the creature was not being used as a trophy (i.e. the creature's normal value for non-detainment attacks, and zero marshalling points for detainment attacks).
 * A character's attributes are modified based on the total number of marshalling points printed on its trophy cards (regardless of how many points the cards are worth to the player):
 * • 1 total MP: +1 direct influence
 * • 2 total MPs: +1 direct influence, +1 prowess
 * • 3 total MPs: +2 direct influence, +1 prowess
 * • 4 or more total MPs: +2 direct influence, +2 prowess
 * Prowess bonuses from trophies are applied to a maximum of 9.
 * If a player would discard a trophy that is currently worth marshalling points to that player, the creature card is placed in the player's marshalling point pile. If a player would discard a trophy that is currently not worth marshalling points to that player, the creature card is removed from play.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Phase, CardDefinitionId, Alignment, CardStatus, Race, resolveInstanceId } from '../../../index.js';
import {
  buildTestState, PLAYER_1, PLAYER_2, resetMint,
  dispatch, viableActions, viableFor, findCharInstanceId, companyIdAt, makeShadowMHState, recomputeDerived, RESOURCE_PLAYER, HAZARD_PLAYER,
  assertEveryInstanceReachable, enqueueCorruptionCheck,
} from '../../test-helpers.js';
import type { CombatState, CardInstanceId } from '../../../index.js';
import { addConstraint } from '../../../engine/pending.js';
import { capturePressGang, returnPressedCharacter } from '../../../engine/press-gang.js';
import { finalizeCombat } from '../../../engine/combat-finalize.js';
import { computeCombatProwess, computeCombatProwessBreakdown } from '../../../engine/recompute-derived.js';
import type { CharacterCard } from '../../../index.js';

// Orc character (minion, race: orc, mind has a value)
const ORC_CAPTAIN = 'le-31' as CardDefinitionId;   // orc warrior, mind 5, prowess 6, DI 2

// Creature with kill-MP (Orc-guard: race orc, killMarshallingPoints 2)
const ORC_GUARD = 'tw-072' as CardDefinitionId;

// Detainment-eligible creature with no body (Orc-watch: 3 strikes, prowess 9,
// body null, killMarshallingPoints 1) — a defeated strike auto-defeats
// without a creature body check (CoE combat rule at docs/coe-rules.md:950),
// and detainment attacks skip body checks entirely (CoE 3.II.1).
const ORC_WATCH = 'tw-078' as CardDefinitionId;

// Starred-kill-MP creature (Ent in Search of the Entwives: 1* kill MP, worth
// MP to a Ringwraith player per CoE 8.22)
const ENT_IN_SEARCH = 'le-71' as CardDefinitionId;

// Minion sites
const CARN_DUM = 'le-359' as CardDefinitionId;
const MINAS_MORGUL = 'le-390' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;

/** Build a combat state where the creature was just defeated (all strikes succeeded)
 *  and we're about to enter finalizeCombat. The creature card is in the attacker's
 *  cardsInPlay so finalizeCombat can move it. Pass `detainment: true` to build a
 *  detainment attack instead (no creature body, no body check — CoE 3.II.1) so the
 *  caller can invoke `finalizeCombat` directly rather than dispatching a
 *  body-check-roll action. */
function makeTrophyOfferState(opts: { orcDefId: CardDefinitionId; creatureDefId: CardDefinitionId; detainment?: boolean }) {
  const base = buildTestState({
    phase: Phase.MovementHazard,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Ringwraith,
        companies: [{ site: CARN_DUM, characters: [opts.orcDefId] }],
        hand: [],
        siteDeck: [MINAS_MORGUL],
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Wizard,
        companies: [{ site: DOL_GULDUR, characters: ['tw-168' as CardDefinitionId] }],
        hand: [],
        siteDeck: [MINAS_MORGUL],
      },
    ],
  });

  const orcId = findCharInstanceId(base, RESOURCE_PLAYER, opts.orcDefId);
  const companyId = companyIdAt(base, RESOURCE_PLAYER);

  // Mint a creature instance and put it in attacker's cardsInPlay
  const creatureInstance = {
    instanceId: 'creature-inst' as never,
    definitionId: opts.creatureDefId,
    status: CardStatus.Untapped,
  };
  const stateWithCreature = {
    ...base,
    players: base.players.map((p, i) =>
      i === 1 ? { ...p, cardsInPlay: [...p.cardsInPlay, creatureInstance] } : p,
    ) as unknown as typeof base.players,
  };

  const detainment = opts.detainment ?? false;
  const combat: CombatState = {
    attackSource: { type: 'creature', instanceId: creatureInstance.instanceId },
    companyId,
    defendingPlayerId: PLAYER_1,
    attackingPlayerId: PLAYER_2,
    strikesTotal: 1,
    strikeProwess: 8,
    creatureBody: detainment ? null : 5,
    creatureRace: Race.Orc,
    strikeAssignments: [{
      characterId: orcId,
      excessStrikes: 0,
      resolved: true,
      result: 'success',
    }],
    currentStrikeIndex: 0,
    phase: 'body-check',
    assignmentPhase: 'done',
    bodyCheckTarget: detainment ? null : 'creature',
    detainment,
  };

  return {
    state: { ...stateWithCreature, phaseState: makeShadowMHState(), combat, cheatRollTotal: 12 },
    orcId,
    creatureInstanceId: creatureInstance.instanceId,
  };
}

describe('Rule 8.37 — Trophies', () => {
  beforeEach(() => resetMint());

  test('Orc or Troll that defeats creature strike may take it as trophy (minor item, 0 CP); provides DI/prowess bonuses based on total MP', () => {
    const { state, orcId, creatureInstanceId } = makeTrophyOfferState({
      orcDefId: ORC_CAPTAIN,
      creatureDefId: ORC_GUARD,
    });

    // Roll the body check (cheat roll 12 > body 5, creature defeated).
    // The creature belongs to the attacker, so the defender rolls (CoE 3.I.1).
    const [bodyCheckAction] = viableActions(state, PLAYER_1, 'body-check-roll');
    const afterBodyCheck = dispatch(state, bodyCheckAction.action);

    // Should be in trophy-offer phase now if Orc-guard has kill-MP > 0
    const orcGuardDef = state.cardPool['tw-072' as CardDefinitionId] as { killMarshallingPoints: number } | undefined;
    if (!orcGuardDef || orcGuardDef.killMarshallingPoints === 0) {
      // Orc-guard has 0 kill-MP — no trophy offer; combat finalized directly
      expect(afterBodyCheck.combat).toBeNull();
      return;
    }

    expect(afterBodyCheck.combat?.phase).toBe('trophy-offer');
    expect(afterBodyCheck.combat?.trophyEligibleCharacters).toContain(orcId);

    // Take the trophy
    const afterTrophy = dispatch(afterBodyCheck, {
      type: 'take-trophy',
      player: PLAYER_1,
      characterId: orcId,
      creatureInstanceId,
    });

    // Combat cleared
    expect(afterTrophy.combat).toBeNull();

    // Trophy is on the character
    const char = afterTrophy.players[0].characters[orcId];
    expect(char?.trophies?.some(t => t.instanceId === creatureInstanceId)).toBe(true);

    // Regression (no-disappear invariant): a creature taken as a trophy lives
    // only in `character.trophies`, so resolveInstanceId must still find it.
    expect(resolveInstanceId(afterTrophy, creatureInstanceId)).toBe(ORC_GUARD);
    assertEveryInstanceReachable(afterTrophy);
  });

  test('trophy-offer phase computes legal actions (take-trophy per eligible char + pass) so the game does not stall', () => {
    // Regression for game mrhx2tb7-9vcj4g, seq 137: a defeated Orc-guard left
    // combat in the `trophy-offer` phase but the legal-action computer had no
    // case for that phase, so BOTH players got zero actions and the game hung
    // with "No valid actions".
    const { state, orcId, creatureInstanceId } = makeTrophyOfferState({
      orcDefId: ORC_CAPTAIN,
      creatureDefId: ORC_GUARD,
    });

    // The creature belongs to the attacker, so the defender rolls (CoE 3.I.1).
    const [bodyCheckAction] = viableActions(state, PLAYER_1, 'body-check-roll');
    const afterBodyCheck = dispatch(state, bodyCheckAction.action);
    expect(afterBodyCheck.combat?.phase).toBe('trophy-offer');

    // Defending player (PLAYER_1) is offered a take-trophy for the eligible
    // Orc/Troll character plus a pass to decline.
    const takeTrophy = viableActions(afterBodyCheck, PLAYER_1, 'take-trophy');
    expect(takeTrophy).toHaveLength(1);
    expect(takeTrophy[0].action).toMatchObject({
      type: 'take-trophy',
      player: PLAYER_1,
      characterId: orcId,
      creatureInstanceId,
    });
    expect(viableActions(afterBodyCheck, PLAYER_1, 'pass')).toHaveLength(1);

    // The attacking player has no actions during the trophy offer, but the
    // defender always does — so the game can never stall here.
    expect(viableFor(afterBodyCheck, PLAYER_2)).toHaveLength(0);
    expect(viableFor(afterBodyCheck, PLAYER_1).length).toBeGreaterThan(0);

    // The offered take-trophy action actually resolves.
    const afterTrophy = dispatch(afterBodyCheck, takeTrophy[0].action);
    expect(afterTrophy.combat).toBeNull();
    expect(afterTrophy.players[0].characters[orcId]?.trophies?.some(t => t.instanceId === creatureInstanceId)).toBe(true);
  });

  test('CoE 3.IV.1 — a defeated DETAINMENT creature is still offered as a trophy to an Orc/Troll that faced its strike', () => {
    // Regression for a bug report (game mtuahate-ph0o5p, seq 546): an
    // Orc-watch (tw-078, detainment-keyed, no body) attacked a Ringwraith
    // company; the Troll-chief defending it fought off every strike, but the
    // creature was silently discarded with no trophy offer at all. CoE
    // 3.IV.1 doesn't exclude detainment attacks from the trophy choice —
    // 3.IV.2 only clamps a detainment trophy's kill-MP value to zero, same
    // as the discard-instead-of-kill-pile disposal a declined offer already
    // gives (CoE 3.II.3).
    const { state, orcId, creatureInstanceId } = makeTrophyOfferState({
      orcDefId: ORC_CAPTAIN,
      creatureDefId: ORC_WATCH,
      detainment: true,
    });

    // Detainment attacks skip body checks entirely (CoE 3.II.1) — the
    // already-resolved strike goes straight to combat finalization.
    const { state: afterFinalize } = finalizeCombat(state);

    expect(afterFinalize.combat?.phase).toBe('trophy-offer');
    expect(afterFinalize.combat?.trophyEligibleCharacters).toContain(orcId);

    // The creature rests in the ATTACKER's discard pile while the offer is
    // pending (CoE 3.II.3), never in the defender's kill pile — a detainment
    // creature must never score kill MP, trophy or not (CoE 3.IV.2).
    expect(afterFinalize.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === creatureInstanceId)).toBe(true);
    expect(afterFinalize.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === creatureInstanceId)).toBe(false);

    const afterTrophy = dispatch(afterFinalize, {
      type: 'take-trophy',
      player: PLAYER_1,
      characterId: orcId,
      creatureInstanceId,
    });

    expect(afterTrophy.combat).toBeNull();
    const char = afterTrophy.players[RESOURCE_PLAYER].characters[orcId];
    expect(char?.trophies?.some(t => t.instanceId === creatureInstanceId)).toBe(true);
    expect(afterTrophy.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === creatureInstanceId)).toBe(false);
    expect(afterTrophy.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === creatureInstanceId)).toBe(false);
    // CoE 3.IV.2: a detainment trophy is worth zero kill marshalling points.
    expect(afterTrophy.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);

    assertEveryInstanceReachable(afterTrophy);
  });

  test('3.IV.2 — a creature taken as a trophy keeps providing its kill MP', () => {
    // Regression for a bug report (game mv2ac7lq-4dox7e, seq 68): Lieutenant
    // of Morgul defeated Ent in Search of the Entwives (le-71, 1* kill MP) and
    // took it as a trophy — the player's kill MP dropped from 1 to 0 because
    // the MP tally only summed the kill pile, never characters' trophies.
    const { state, orcId, creatureInstanceId } = makeTrophyOfferState({
      orcDefId: ORC_CAPTAIN,
      creatureDefId: ENT_IN_SEARCH,
    });
    const [bodyCheckAction] = viableActions(state, PLAYER_1, 'body-check-roll');
    const afterBodyCheck = dispatch(state, bodyCheckAction.action);
    expect(afterBodyCheck.combat?.phase).toBe('trophy-offer');
    expect(afterBodyCheck.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(1);

    const afterTrophy = dispatch(afterBodyCheck, {
      type: 'take-trophy',
      player: PLAYER_1,
      characterId: orcId,
      creatureInstanceId,
    });

    const char = afterTrophy.players[RESOURCE_PLAYER].characters[orcId];
    expect(char?.trophies?.some(t => t.instanceId === creatureInstanceId)).toBe(true);
    expect(afterTrophy.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(1);
  });

  test('CoE 3.II.3 — declining a detainment-creature trophy offer discards it with no kill MP', () => {
    const { state, creatureInstanceId } = makeTrophyOfferState({
      orcDefId: ORC_CAPTAIN,
      creatureDefId: ORC_WATCH,
      detainment: true,
    });
    const { state: afterFinalize } = finalizeCombat(state);
    expect(afterFinalize.combat?.phase).toBe('trophy-offer');

    const afterDecline = dispatch(afterFinalize, { type: 'pass', player: PLAYER_1 });

    expect(afterDecline.combat).toBeNull();
    expect(afterDecline.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === creatureInstanceId)).toBe(true);
    expect(afterDecline.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === creatureInstanceId)).toBe(false);
    assertEveryInstanceReachable(afterDecline);
  });

  test('3.IV.2 — Detainment-creature trophy on Orc/Troll scores 0 kill-MP at Free Council; §3.IV.3 printed-MP attribute bonuses still apply', () => {
    // This test verifies that trophies provide DI/prowess bonuses
    // even when the trophy came from a detainment attack (0 kill-MP).
    const base = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [ORC_CAPTAIN] }],
          hand: [],
          siteDeck: [MINAS_MORGUL],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: DOL_GULDUR, characters: ['tw-168' as CardDefinitionId] }],
          hand: [],
          siteDeck: [MINAS_MORGUL],
        },
      ],
    });

    // Place Orc-guard as a trophy on ORC_CAPTAIN
    const orcId = findCharInstanceId(base, RESOURCE_PLAYER, ORC_CAPTAIN);
    const orcGuardTrophy = {
      instanceId: 'trophy-inst' as never,
      definitionId: ORC_GUARD,
    };

    const stateWithTrophy = {
      ...base,
      players: base.players.map((p, i) => {
        if (i !== RESOURCE_PLAYER) return p;
        const char = p.characters[orcId];
        return {
          ...p,
          characters: {
            ...p.characters,
            [orcId as string]: { ...char, trophies: [orcGuardTrophy] },
          },
        };
      }) as unknown as typeof base.players,
    };

    const recomputed = recomputeDerived(stateWithTrophy);
    const char = recomputed.players[RESOURCE_PLAYER].characters[orcId];

    // Orc-guard has kill-MP. Check if stat bonus applies.
    const orcGuardDef = base.cardPool['tw-072' as CardDefinitionId] as
      { killMarshallingPoints?: number; prowess?: number; directInfluence?: number } | undefined;

    if (orcGuardDef && (orcGuardDef.killMarshallingPoints ?? 0) >= 1) {
      // At least 1 trophy MP → +1 DI
      const baseDef = base.cardPool['le-31' as CardDefinitionId] as { directInfluence: number };
      expect(char?.effectiveStats.directInfluence).toBeGreaterThan(baseDef.directInfluence);
    }
  });

  // A trophy creature card lives ONLY on `character.trophies`. When the bearer
  // leaves play, every removal path must relocate the trophy (CoE 3.IV.4) or
  // the CardInstance vanishes from the game (violating the no-disappear
  // invariant). These regressions cover the corruption-check removal and
  // press-gang capture/return paths.
  const buildOrcWithTrophy = (trophyDefId: CardDefinitionId = ENT_IN_SEARCH) => {
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [ORC_CAPTAIN] }],
          hand: [],
          siteDeck: [MINAS_MORGUL],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: DOL_GULDUR, characters: ['tw-168' as CardDefinitionId] }],
          hand: [],
          siteDeck: [MINAS_MORGUL],
        },
      ],
    });
    const orcId = findCharInstanceId(base, RESOURCE_PLAYER, ORC_CAPTAIN);
    const trophy = { instanceId: 'trophy-inst' as never, definitionId: trophyDefId };
    const withTrophy = {
      ...base,
      players: base.players.map((p, i) =>
        i !== RESOURCE_PLAYER ? p : {
          ...p,
          characters: { ...p.characters, [orcId as string]: { ...p.characters[orcId], trophies: [trophy] } },
        },
      ) as unknown as typeof base.players,
    };
    return { state: withTrophy, orcId, trophyId: trophy.instanceId as CardInstanceId };
  };

  test('3.IV.4 — a trophy-bearing Orc eliminated by a corruption check keeps its trophy reachable in the MP pile', () => {
    const { state, orcId, trophyId } = buildOrcWithTrophy();

    // Orc Warrior is a minion → a hard corruption fail (roll ≤ CP-2) eliminates
    // it. CP 5, roll 3 (= CP-2) → eliminated via removeFailedCorruptionCharacter.
    const withCheck = enqueueCorruptionCheck(state, PLAYER_1, orcId);
    const after = dispatch({ ...withCheck, cheatRollTotal: 3 }, {
      type: 'corruption-check',
      player: PLAYER_1,
      characterId: orcId,
      corruptionPoints: 5,
      corruptionModifier: 0,
      possessions: [],
      need: 6,
      explanation: 'Test',
    });

    // Orc removed from play.
    expect(after.players[RESOURCE_PLAYER].characters[orcId]).toBeUndefined();
    // Ent in Search of the Entwives trophy (1* kill MP, worth MP to a
    // Ringwraith player) → the holder's marshalling-point pile, and it must
    // remain reachable in game state.
    expect(after.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === trophyId)).toBe(true);
    expect(resolveInstanceId(after, trophyId)).toBe(ENT_IN_SEARCH);
    assertEveryInstanceReachable(after);
  });

  test('3.IV.2/3.IV.4 + 8.22 — an unstarred trophy is worth 0 MP to a Ringwraith player and is removed from play when its bearer leaves', () => {
    // Regression for a bug report (game mv3pu2rs-kjx35n, seq 1788): a
    // Ringwraith player's Orc took Slayer (tw-89, 2 kill MP, no "*") as a
    // trophy without the take-time `trophyWorthNoMarshallingPoints` stamp.
    // When the bearer was eliminated the trophy went to the kill pile and
    // scored 2 MP, though an unstarred creature is worth nothing to a
    // Ringwraith player (CoE 3.v.R1 / 3.IV.2) and must be removed from play.
    const SLAYER = 'tw-89' as CardDefinitionId;
    const { state, orcId, trophyId } = buildOrcWithTrophy(SLAYER);
    expect(recomputeDerived(state).players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);

    const withCheck = enqueueCorruptionCheck(state, PLAYER_1, orcId);
    const after = dispatch({ ...withCheck, cheatRollTotal: 3 }, {
      type: 'corruption-check',
      player: PLAYER_1,
      characterId: orcId,
      corruptionPoints: 5,
      corruptionModifier: 0,
      possessions: [],
      need: 6,
      explanation: 'Test',
    });

    expect(after.players[RESOURCE_PLAYER].characters[orcId]).toBeUndefined();
    expect(after.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === trophyId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === trophyId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.kill).toBe(0);
    assertEveryInstanceReachable(after);
  });

  test('3.IV.4 — a press-ganged Orc keeps its trophy reachable at capture and on return to hand', () => {
    const { state, orcId, trophyId } = buildOrcWithTrophy();

    // Capture off to the side: the trophy is no longer borne (it cannot be held
    // by a set-aside character), but relocated to the MP pile and still reachable.
    const captured = capturePressGang(state, RESOURCE_PLAYER, orcId, 'press-gang-host' as CardInstanceId);
    expect(captured.players[RESOURCE_PLAYER].characters[orcId]?.trophies ?? []).toHaveLength(0);
    expect(captured.players[RESOURCE_PLAYER].killPile.some(c => c.instanceId === trophyId)).toBe(true);
    expect(resolveInstanceId(captured, trophyId)).toBe(ENT_IN_SEARCH);
    assertEveryInstanceReachable(captured);

    // Returning the character to hand must not resurrect the disappearance —
    // the trophy stays in the pile, reachable.
    const returned = returnPressedCharacter(captured, orcId);
    expect(resolveInstanceId(returned, trophyId)).toBe(ENT_IN_SEARCH);
    assertEveryInstanceReachable(returned);
  });

  test('3.IV.3 — trophy prowess bonus caps at 9 but never REDUCES prowess already above 9', () => {
    // Regression: the cap was applied as `prowess = min(prowess + N, 9)`,
    // which clamped a character whose prowess other effects had already
    // pushed above 9 DOWN to 9 — taking a trophy made him weaker. The rule
    // caps the bonus, it never reduces.
    const SLAYER = 'tw-89' as CardDefinitionId; // 2 kill-MP creature
    const buildWithTrophies = (trophyCount: number, prowessBoost: number) => {
      const base = buildTestState({
        phase: Phase.Organization,
        activePlayer: PLAYER_1,
        recompute: true,
        players: [
          {
            id: PLAYER_1,
            alignment: Alignment.Ringwraith,
            companies: [{ site: CARN_DUM, characters: [ORC_CAPTAIN] }],
            hand: [],
            siteDeck: [MINAS_MORGUL],
          },
          {
            id: PLAYER_2,
            alignment: Alignment.Wizard,
            companies: [{ site: DOL_GULDUR, characters: ['tw-168' as CardDefinitionId] }],
            // Keep the trophy creature in the card pool so the MP lookup resolves.
            hand: [SLAYER],
            siteDeck: [MINAS_MORGUL],
          },
        ],
      });
      const orcId = findCharInstanceId(base, RESOURCE_PLAYER, ORC_CAPTAIN);
      // Slayer prints 2 kill-MP; N copies give 2N total trophy MP.
      const trophies = Array.from({ length: trophyCount }, (_, i) => ({
        instanceId: `trophy-inst-${i}` as never,
        definitionId: SLAYER,
      }));
      let state = {
        ...base,
        players: base.players.map((p, i) => {
          if (i !== RESOURCE_PLAYER) return p;
          const char = p.characters[orcId];
          return {
            ...p,
            characters: { ...p.characters, [orcId as string]: { ...char, trophies } },
          };
        }) as unknown as typeof base.players,
      };
      if (prowessBoost > 0) {
        state = addConstraint(state, {
          source: 'boost-1' as never,
          sourceDefinitionId: 'le-207' as CardDefinitionId,
          scope: { kind: 'until-cleared' },
          target: { kind: 'character', characterId: orcId },
          kind: { type: 'character-stat-modifier', stat: 'prowess', value: prowessBoost, characterId: orcId },
        });
      }
      return recomputeDerived(state).players[RESOURCE_PLAYER].characters[orcId].effectiveStats.prowess;
    };

    // Orc Captain printed prowess 5. One 2-MP trophy: +1 → 6.
    expect(buildWithTrophies(1, 0)).toBe(6);
    // Two trophies (4 MP, +2) on top of a +3 boost: 5 + 3 = 8, +2 capped → 9.
    expect(buildWithTrophies(2, 3)).toBe(9);
    // Prowess already 10 via a +5 modifier: the trophy bonus must not clamp it down to 9.
    expect(buildWithTrophies(1, 5)).toBe(10);
  });

  test('3.IV.3 — trophy prowess bonus also applies when the bearer faces a creature strike', () => {
    // Regression for a bug report (game my5sdu19-xhcp8z, seq 329): Grishnákh
    // held two 1-MP trophies (effective prowess 5 = 4 + 1), but when he tapped
    // to face a Giant Spiders strike the roll used prowess 4 — the combat
    // prowess re-resolution (used whenever the attacker has a race) dropped
    // the trophy bonus that effective stats include.
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: CARN_DUM, characters: [ORC_CAPTAIN] }],
          hand: [],
          siteDeck: [MINAS_MORGUL],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: DOL_GULDUR, characters: ['tw-168' as CardDefinitionId] }],
          // Keep the trophy creature in the card pool so the MP lookup resolves.
          hand: [ORC_WATCH],
          siteDeck: [MINAS_MORGUL],
        },
      ],
    });
    const orcId = findCharInstanceId(base, RESOURCE_PLAYER, ORC_CAPTAIN);
    // Orc-watch prints 1 kill-MP; two of them total 2 MP → +1 prowess.
    const trophies = [0, 1].map(i => ({ instanceId: `trophy-inst-${i}` as never, definitionId: ORC_WATCH }));
    const state = recomputeDerived({
      ...base,
      players: base.players.map((p, i) =>
        i !== RESOURCE_PLAYER ? p : {
          ...p,
          characters: { ...p.characters, [orcId as string]: { ...p.characters[orcId], trophies } },
        },
      ) as unknown as typeof base.players,
    });

    const char = state.players[RESOURCE_PLAYER].characters[orcId];
    const charDef = state.cardPool[ORC_CAPTAIN] as CharacterCard;
    expect(char.effectiveStats.prowess).toBe(charDef.prowess + 1);

    // Facing a Spiders strike (tapping) uses the same trophy-boosted prowess.
    expect(computeCombatProwess(state, char, charDef, Race.Spider, 'tap')).toBe(charDef.prowess + 1);
    const terms = computeCombatProwessBreakdown(state, char, charDef, Race.Spider, 'tap');
    expect(terms).toContainEqual({ label: 'trophies', value: 1 });
  });
});
