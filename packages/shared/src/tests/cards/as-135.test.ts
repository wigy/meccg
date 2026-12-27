/**
 * @module as-135.test
 *
 * Card test: Troth-ring (as-135)
 * Type: minion-resource-item (minor), alignment ringwraith, non-unique.
 * Corruption points: 2.
 *
 * "Mind Ring. -1 to mind to a minimum of 1, -1 to all body checks against
 *  bearer. Cannot be duplicated on a given character."
 *
 * Rules & engine support:
 * | # | Rule                                         | Mechanism                                                        |
 * |---|----------------------------------------------|------------------------------------------------------------------|
 * | 1 | -1 to mind, floored at 1                     | stat-modifier stat:mind, value:-1, min:1                          |
 * | 2 | -1 to all body checks against bearer         | body-check-modifier value:-1 — summed by `bodyCheckRollModifier`  |
 * |   |   (combat body checks)                       |   in the combat body-check roll terms                            |
 * |   |   (non-combat body checks)                   |   `itemBodyCheckModifiers` appended to every non-combat           |
 * |   |                                              |   character body-check dice-check (Mount Slain, prisoner untap,  |
 * |   |                                              |   force-check-all-company, event-forced, le-159 checks)          |
 * | 3 | Cannot be duplicated on a given character    | duplication-limit scope:character, max:1                          |
 *
 * Fixtures (minion):
 *   CALENDAL (le-4)      elf, mind 6         — mind-reduction bearer
 *   LUITPRAND (le-23)    man, mind 1         — minimum-floor bearer / second ring target
 *   REN_RW (le-56)       Ringwraith avatar, body 10 — body-check bearer
 *   DANCING_SPIRE (as-143), CARN_DUM (le-359), DOL_GULDUR (le-367), MINAS_MORGUL (le-390) — minion sites
 *   Mount Slain (as-50) + Akhôrahil (tw-4), vs. Aragorn (tw-120) at Lond Galen (tw-407) —
 *     a hero card forcing a non-combat body check on the minion avatar.
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase, Alignment,
  buildMinionSitePhaseState, makeMHState, makeShadowMHState, makeBodyCheckCombat,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER, CardStatus,
  findCharInstanceId, findHandCardId, companyIdAt, setCharStatus, getCharacter,
  playCreatureHazardAndResolve, runCreatureCombat, resolveChain, executeAction,
  viableActions, dispatch,
} from '../test-helpers.js';
import { RegionType, SiteType, computeLegalActions } from '../../index.js';
import type { CardDefinitionId, GameState, PlayHeroResourceAction, PlayPermanentEventAction } from '../../index.js';

const TROTH_RING = 'as-135' as CardDefinitionId;
const CALENDAL = 'le-4' as CardDefinitionId;
const LUITPRAND = 'le-23' as CardDefinitionId;
const REN_RW = 'le-56' as CardDefinitionId;
const DANCING_SPIRE = 'as-143' as CardDefinitionId;
const CARN_DUM = 'le-359' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId;
const MINAS_MORGUL = 'le-390' as CardDefinitionId;
const MOUNT_SLAIN = 'as-50' as CardDefinitionId;
const AKHORAHIL = 'tw-4' as CardDefinitionId;
const ARAGORN = 'tw-120' as CardDefinitionId;
const LOND_GALEN = 'tw-407' as CardDefinitionId;
const LORIEN = 'tw-406' as CardDefinitionId;

describe('Troth-ring (as-135)', () => {
  beforeEach(() => resetMint());

  // ── Rule 1: -1 to mind, floored at 1 ───────────────────────────────────────

  test('reduces bearer mind by 1', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DANCING_SPIRE, characters: [{ defId: CALENDAL, items: [TROTH_RING] }] }], hand: [], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [LUITPRAND] }], hand: [], siteDeck: [DANCING_SPIRE] },
      ],
    });
    // Calendal's printed mind 6 → 5.
    expect(getCharacter(state, RESOURCE_PLAYER, CALENDAL).effectiveStats.mind).toBe(5);
  });

  test('does not reduce a mind-1 bearer below 1', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DANCING_SPIRE, characters: [{ defId: LUITPRAND, items: [TROTH_RING] }] }], hand: [], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [CALENDAL] }], hand: [], siteDeck: [DANCING_SPIRE] },
      ],
    });
    expect(getCharacter(state, RESOURCE_PLAYER, LUITPRAND).effectiveStats.mind).toBe(1);
  });

  // ── Rule 2a: -1 to combat body checks against the bearer ───────────────────

  test('without the ring, a combat body-check roll of 11 eliminates the body-10 bearer', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: CARN_DUM, characters: [REN_RW] }], hand: [], siteDeck: [MINAS_MORGUL] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LOND_GALEN, characters: [ARAGORN] }], hand: [], siteDeck: [] },
      ],
    });
    const renId = findCharInstanceId(base, RESOURCE_PLAYER, REN_RW);
    const ready: GameState = {
      ...setCharStatus(base, RESOURCE_PLAYER, REN_RW, CardStatus.Inverted),
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId: companyIdAt(base, RESOURCE_PLAYER), characterId: renId }),
      cheatRollTotal: 11,
    };
    const [bodyCheck] = viableActions(ready, PLAYER_2, 'body-check-roll');
    const after = dispatch(ready, bodyCheck.action);
    expect(after.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === renId)).toBe(true);
  });

  test('with the ring (-1), the same combat body-check roll of 11 lets the bearer survive', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: CARN_DUM, characters: [{ defId: REN_RW, items: [TROTH_RING] }] }], hand: [], siteDeck: [MINAS_MORGUL] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LOND_GALEN, characters: [ARAGORN] }], hand: [], siteDeck: [] },
      ],
    });
    const renId = findCharInstanceId(base, RESOURCE_PLAYER, REN_RW);
    const ready: GameState = {
      ...setCharStatus(base, RESOURCE_PLAYER, REN_RW, CardStatus.Inverted),
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId: companyIdAt(base, RESOURCE_PLAYER), characterId: renId }),
      cheatRollTotal: 11,
    };
    const [bodyCheck] = viableActions(ready, PLAYER_2, 'body-check-roll');
    const after = dispatch(ready, bodyCheck.action);
    // 11 - 1 = 10, not greater than body 10 → survives.
    expect(after.players[RESOURCE_PLAYER].outOfPlayPile.some(c => c.instanceId === renId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].companies[0].characters).toContain(renId);
  });

  // ── Rule 2b: -1 to non-combat body checks against the bearer ───────────────
  // Mount Slain (as-50) forces a standalone body check on the minion avatar:
  // eliminated if the roll exceeds body, otherwise discarded.

  test.each([
    { withRing: false, expectEliminated: true },
    { withRing: true, expectEliminated: false },
  ])('Mount Slain body check roll 11 vs body 10 (ring: $withRing) — eliminated: $expectEliminated', ({ withRing, expectEliminated }) => {
    const built = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: LOND_GALEN, characters: [ARAGORN] }], hand: [MOUNT_SLAIN], siteDeck: [LORIEN] },
        { id: PLAYER_2, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [withRing ? { defId: REN_RW, items: [TROTH_RING] } : REN_RW] }], hand: [AKHORAHIL], siteDeck: [MINAS_MORGUL] },
      ],
    });
    const state: GameState = {
      ...built,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Wilderness],
        resolvedSitePathNames: ['Harondor'],
        destinationSiteType: SiteType.RuinsAndLairs,
        destinationSiteName: 'Minas Morgul',
      }),
    };
    const inCombat = playCreatureHazardAndResolve(
      state, PLAYER_2, findHandCardId(state, HAZARD_PLAYER, AKHORAHIL), companyIdAt(state, RESOURCE_PLAYER),
      { method: 'region-name', value: 'Harondor' },
    );
    const faced = runCreatureCombat(inCombat, ARAGORN, 12, 2, true);
    const play = viableActions(faced, PLAYER_1, 'play-permanent-event').find(
      ea => (ea.action as PlayPermanentEventAction).cardInstanceId === findHandCardId(faced, RESOURCE_PLAYER, MOUNT_SLAIN),
    );
    expect(play).toBeDefined();
    const played = resolveChain(dispatch(faced, play!.action));
    const renId = findCharInstanceId(played, HAZARD_PLAYER, REN_RW);

    // The pending body check carries the ring's -1 only when it is borne.
    const check = played.pendingResolutions.find(r => r.kind.type === 'dice-check');
    expect(check?.kind.type).toBe('dice-check');
    const mods = check?.kind.type === 'dice-check' ? check.kind.modifiers : [];
    expect(mods.reduce((sum, m) => sum + (m.kind === 'constant' ? m.value : 0), 0)).toBe(withRing ? -1 : 0);

    const after = executeAction(played, PLAYER_2, 'resolve-dice-check', 11);
    expect(after.players[HAZARD_PLAYER].characters[renId]).toBeUndefined();
    // Eliminated → out-of-play pile; survived the check → discarded by Mount Slain.
    expect(after.players[HAZARD_PLAYER].outOfPlayPile.some(c => c.instanceId === renId)).toBe(expectEliminated);
    expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === renId)).toBe(!expectEliminated);
  });

  // ── Rule 3: cannot be duplicated on a given character ──────────────────────

  test('a second Troth-ring cannot be played on a character already bearing one', () => {
    const state = buildMinionSitePhaseState({
      site: DANCING_SPIRE,
      characters: [{ defId: CALENDAL, items: [TROTH_RING] }, LUITPRAND],
      hand: [TROTH_RING],
    });
    const calendalId = findCharInstanceId(state, RESOURCE_PLAYER, CALENDAL);
    const luitprandId = findCharInstanceId(state, RESOURCE_PLAYER, LUITPRAND);
    const handCopy = findHandCardId(state, RESOURCE_PLAYER, TROTH_RING);

    const plays = computeLegalActions(state, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-hero-resource'
        && (ea.action).cardInstanceId === handCopy)
      .map(ea => ea.action as PlayHeroResourceAction);

    expect(plays.some(a => a.attachToCharacterId === calendalId)).toBe(false);
    expect(plays.some(a => a.attachToCharacterId === luitprandId)).toBe(true);
  });
});
