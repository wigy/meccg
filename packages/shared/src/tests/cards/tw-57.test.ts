/**
 * @module tw-57.test
 *
 * Card test: Lure of Expedience (tw-57)
 * Type: hazard-event (permanent, character-targeting)
 * Effects: 6 (play-target character filter non-ringwraith/non-wizard/non-hobbit,
 *             on-guard-reveal trigger:resource-play,
 *             duplication-limit scope:character max:1,
 *             stat-modifier corruption-points +2,
 *             on-event character-gains-item force-check corruption,
 *             grant-action remove-self-on-roll cost:tap-bearer threshold:6)
 *
 * tw-57 is the TW original; le-122 is the LE reprint with identical text and
 * effects. This card carries `keywords: ["corruption"]` and `removalNumber: 5`
 * (the ">5" removal threshold, referenced by other hazard-removal cards).
 *
 * "Corruption. Playable on a non-Ringwraith, non-Wizard, non-Hobbit character.
 *  Target character receives 2 corruption points and makes a corruption check
 *  each time a character in his company gains an item (including a ring special
 *  item). During his organization phase, the character may tap to attempt to
 *  remove this card. Make a roll—if the result is greater than 5, discard this
 *  card. Cannot be duplicated on a given character."
 *
 * Engine Support:
 * | # | Feature                                  | Status      | Notes                                          |
 * |---|------------------------------------------|-------------|------------------------------------------------|
 * | 1 | Play from hand targeting character        | IMPLEMENTED | play-hazard with targetCharacterId             |
 * | 2 | Filter: non-ringwraith/wizard/hobbit      | IMPLEMENTED | play-target filter with $not $in               |
 * | 3 | +2 corruption points while attached       | IMPLEMENTED | stat-modifier corruption-points +2             |
 * | 4 | Corruption check on any company item gain | IMPLEMENTED | on-event character-gains-item force-check      |
 * | 5 | Tap to attempt removal (roll>5)           | IMPLEMENTED | grant-action remove-self-on-roll threshold 6   |
 * | 5b| Already-tapped: may still attempt at −3   | IMPLEMENTED | noTap variant offered per rule 10.08           |
 * | 6 | Cannot be duplicated on a character       | IMPLEMENTED | duplication-limit scope:character max:1        |
 * | 7 | Revealable from on-guard at a resource play| IMPLEMENTED | on-guard-reveal trigger:resource-play (CRF 22) |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, GIMLI, BILBO, ELROND, GANDALF,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  viableActions, CardStatus, dispatch, expectCharStatus, expectInDiscardPile,
  buildSitePhaseState, handCardId, companyIdAt, findCharInstanceId,
  attachHazardToChar, getCharacter, getHazardsOn,
  charIdAt, makeMHState, placeOnGuard, resolveChain,
  RESOURCE_PLAYER, HAZARD_PLAYER,
  DAGGER_OF_WESTERNESSE,
  makeSitePhase, runCardTriggeredAttackCombat,
} from '../test-helpers.js';
import type {
  ActivateGrantedAction,
  CardDefinitionId,
  PlayHazardAction,
  RevealOnGuardAction,
} from '../../index.js';
import { reduce } from '../../index.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { recomputeDerived } from '../../engine/recompute-derived.js';

const LURE_OF_EXPEDIENCE = 'tw-57' as CardDefinitionId;
const LUCKY_SEARCH = 'tw-269' as CardDefinitionId;

// Minion fixtures for race-filter tests.
const GORBAG = 'le-11' as CardDefinitionId;           // minion-character, orc
const ADUNAPHEL = 'le-50' as CardDefinitionId;        // minion-character, ringwraith
const DOL_GULDUR = 'le-367' as CardDefinitionId;      // minion-site, haven
const MINAS_MORGUL = 'le-390' as CardDefinitionId;    // minion-site, haven
const ETTENMOORS_MINION = 'le-373' as CardDefinitionId; // minion-site, ruins-and-lairs

describe('Lure of Expedience (tw-57)', () => {
  beforeEach(() => resetMint());

  // ── Effect: +2 corruption points while attached ───────────────────────────

  test('attached card adds 2 corruption points to the bearer', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    expect(getCharacter(base, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(0);

    const withCard = recomputeDerived(attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE));
    expect(getCharacter(withCard, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(2);
  });

  // ── Effect: play-target filter ─────────────────────────────────────────────

  test('can be played on non-wizard, non-ringwraith, non-hobbit characters (Aragorn/Legolas/Elrond eligible)', () => {
    // Company: Aragorn (man), Legolas (elf), Elrond (elf), Bilbo (hobbit), Gandalf (wizard)
    // Only Aragorn, Legolas, Elrond are eligible targets.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN, LEGOLAS, BILBO, ELROND, GANDALF] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [GIMLI] }], hand: [LURE_OF_EXPEDIENCE], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const stateAtPlayHazards = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const targets = new Set(
      computeLegalActions(stateAtPlayHazards, PLAYER_2)
        .filter(ea => ea.viable && ea.action.type === 'play-hazard')
        .map(ea => (ea.action as PlayHazardAction).targetCharacterId),
    );

    expect(targets).toEqual(new Set([
      findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN),
      findCharInstanceId(base, RESOURCE_PLAYER, LEGOLAS),
      findCharInstanceId(base, RESOURCE_PLAYER, ELROND),
    ]));
  });

  test('cannot be played on a hobbit (Bilbo)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [BILBO] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [LURE_OF_EXPEDIENCE], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const stateAtPlayHazards = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const playActions = computeLegalActions(stateAtPlayHazards, PLAYER_2)
      .filter(ea => ea.viable && ea.action.type === 'play-hazard');
    expect(playActions).toHaveLength(0);
  });

  test('cannot be played on a wizard (Gandalf)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [GANDALF] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [LURE_OF_EXPEDIENCE], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const stateAtPlayHazards = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const playActions = computeLegalActions(stateAtPlayHazards, PLAYER_2)
      .filter(ea => ea.viable && ea.action.type === 'play-hazard');
    expect(playActions).toHaveLength(0);
  });

  test('cannot be played on a ringwraith (Adûnaphel)', () => {
    // Swap roles — PLAYER_2 is the active resource player (ringwraiths);
    // PLAYER_1 is the hazard player trying to play Lure of Expedience.
    const base = buildTestState({
      activePlayer: PLAYER_2,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: DOL_GULDUR, characters: [GORBAG] }], hand: [LURE_OF_EXPEDIENCE], siteDeck: [ETTENMOORS_MINION] },
        { id: PLAYER_2, companies: [{ site: MINAS_MORGUL, characters: [ADUNAPHEL] }], hand: [], siteDeck: [ETTENMOORS_MINION] },
      ],
    });

    const stateAtPlayHazards = { ...base, phaseState: makeMHState({ activeCompanyIndex: 0 }) };
    const playActions = computeLegalActions(stateAtPlayHazards, PLAYER_1)
      .filter(ea => ea.viable && ea.action.type === 'play-hazard');
    expect(playActions).toHaveLength(0);
  });

  // ── Effect: duplication-limit ─────────────────────────────────────────────

  test('cannot be duplicated on the same character', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [LURE_OF_EXPEDIENCE], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const withOne = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const stateAtPlayHazards = { ...withOne, phaseState: makeMHState({ activeCompanyIndex: 0 }) };

    const playActions = computeLegalActions(stateAtPlayHazards, PLAYER_2)
      .filter(ea => ea.viable && ea.action.type === 'play-hazard');
    expect(playActions).toHaveLength(0);
  });

  // ── Effect: character-gains-item corruption check ─────────────────────────

  test('enqueues a corruption check for bearer when a company member gains an item', () => {
    // Aragorn (bearer of hazard) is in company with Legolas.
    // When Legolas gains a dagger → Aragorn must make a corruption check.
    const base = buildSitePhaseState({
      site: MORIA,
      characters: [ARAGORN, LEGOLAS],
      hand: [DAGGER_OF_WESTERNESSE],
    });

    const withHazard = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const daggerId = handCardId(withHazard, RESOURCE_PLAYER);
    const legolasId = findCharInstanceId(withHazard, RESOURCE_PLAYER, LEGOLAS);
    const compId = companyIdAt(withHazard, RESOURCE_PLAYER);

    const afterPlay = dispatch(withHazard, {
      type: 'play-hero-resource',
      player: PLAYER_1,
      cardInstanceId: daggerId,
      companyId: compId,
      attachToCharacterId: legolasId,
    });

    const pending = afterPlay.pendingResolutions.filter(
      r => r.actor === PLAYER_1 && r.kind.type === 'corruption-check',
    );
    expect(pending).toHaveLength(1);
    if (pending[0].kind.type === 'corruption-check') {
      // The corruption check targets the bearer (Aragorn), not the item gainer (Legolas)
      expect(pending[0].kind.characterId).toBe(charIdAt(withHazard, RESOURCE_PLAYER));
      expect(pending[0].kind.reason).toContain('Lure of Expedience');
    }
  });

  // Regression (game mxk3huve-rlq9wy): Thorin II took Emerald of the Mariner
  // via Lucky Search while Óin bore Lure of Expedience in the same company,
  // and Óin made no corruption check. An item taken by a Lucky Search scout
  // is "gained" just like a played item.
  test('enqueues a corruption check for bearer when a company member gains an item via Lucky Search', () => {
    const base = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN, GIMLI] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };
    const state = attachHazardToChar(base, RESOURCE_PLAYER, GIMLI, LURE_OF_EXPEDIENCE);
    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const gimliId = findCharInstanceId(state, RESOURCE_PLAYER, GIMLI);
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);

    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId
        && (ea.action as { targetScoutInstanceId?: unknown }).targetScoutInstanceId === aragornId,
    )!;
    expect(playAction).toBeDefined();
    let s = reduce(state, playAction.action).state;
    expect(s.combat).not.toBeNull();
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: ARAGORN, roll: 12 }]);
    expect(s.combat).toBeNull();
    expect(s.players[RESOURCE_PLAYER].characters[aragornId].items.map(i => i.definitionId))
      .toContain(DAGGER_OF_WESTERNESSE);

    const pending = s.pendingResolutions.filter(
      r => r.actor === PLAYER_1 && r.kind.type === 'corruption-check',
    );
    expect(pending).toHaveLength(1);
    if (pending[0].kind.type === 'corruption-check') {
      expect(pending[0].kind.characterId).toBe(gimliId);
      expect(pending[0].kind.reason).toContain('Lure of Expedience');
    }
  });

  test('enqueues a corruption check for bearer when the bearer itself gains an item', () => {
    // Aragorn (bearer of hazard) gains an item → Aragorn makes a corruption check.
    const base = buildSitePhaseState({
      site: MORIA,
      characters: [ARAGORN],
      hand: [DAGGER_OF_WESTERNESSE],
    });

    const withHazard = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const daggerId = handCardId(withHazard, RESOURCE_PLAYER);
    const aragornId = findCharInstanceId(withHazard, RESOURCE_PLAYER, ARAGORN);
    const compId = companyIdAt(withHazard, RESOURCE_PLAYER);

    const afterPlay = dispatch(withHazard, {
      type: 'play-hero-resource',
      player: PLAYER_1,
      cardInstanceId: daggerId,
      companyId: compId,
      attachToCharacterId: aragornId,
    });

    const pending = afterPlay.pendingResolutions.filter(
      r => r.actor === PLAYER_1 && r.kind.type === 'corruption-check',
    );
    expect(pending).toHaveLength(1);
    if (pending[0].kind.type === 'corruption-check') {
      expect(pending[0].kind.characterId).toBe(aragornId);
      expect(pending[0].kind.reason).toContain('Lure of Expedience');
    }
  });

  test('no corruption check on item gain when hazard is not attached', () => {
    const base = buildSitePhaseState({
      site: MORIA,
      characters: [ARAGORN],
      hand: [DAGGER_OF_WESTERNESSE],
    });

    const daggerId = handCardId(base, RESOURCE_PLAYER);
    const aragornId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const compId = companyIdAt(base, RESOURCE_PLAYER);

    const afterPlay = dispatch(base, {
      type: 'play-hero-resource',
      player: PLAYER_1,
      cardInstanceId: daggerId,
      companyId: compId,
      attachToCharacterId: aragornId,
    });

    const pending = afterPlay.pendingResolutions.filter(
      r => r.actor === PLAYER_1 && r.kind.type === 'corruption-check',
    );
    expect(pending).toHaveLength(0);
  });

  // ── On-guard reveal (CoE 2.V.6 / CRF 22) ─────────────────────────────────

  test('revealed from on-guard when an item is played: attaches to a legal target and forces a corruption check', () => {
    // CRF 22 (Lure of Expedience): "Can be played on-guard and will trigger a
    // corruption check when revealed in response to an item played."
    // Company: Aragorn (man — legal target), Bilbo (hobbit) and Gandalf
    // (wizard) are excluded by the card's play-target filter.
    const base = buildSitePhaseState({
      site: MORIA,
      characters: [ARAGORN, BILBO, GANDALF],
      hand: [DAGGER_OF_WESTERNESSE],
    });
    const { state: withOG, ogCard } = placeOnGuard(base, RESOURCE_PLAYER, 0, LURE_OF_EXPEDIENCE);

    const aragornId = findCharInstanceId(withOG, RESOURCE_PLAYER, ARAGORN);
    const afterPlay = dispatch(withOG, {
      type: 'play-hero-resource',
      player: PLAYER_1,
      cardInstanceId: handCardId(withOG, RESOURCE_PLAYER),
      companyId: companyIdAt(withOG, RESOURCE_PLAYER),
      attachToCharacterId: aragornId,
    });

    // The item play is intercepted by the on-guard window and the reveal is
    // offered — only on Aragorn (hobbit and wizard fail the filter).
    expect(afterPlay.pendingResolutions).toHaveLength(1);
    expect(afterPlay.pendingResolutions[0].kind.type).toBe('on-guard-window');
    const reveals = viableActions(afterPlay, PLAYER_2, 'reveal-on-guard');
    expect(reveals).toHaveLength(1);
    expect((reveals[0].action as RevealOnGuardAction).cardInstanceId).toBe(ogCard.instanceId);
    expect((reveals[0].action as RevealOnGuardAction).targetCharacterId).toBe(aragornId);

    // Reveal → chain; resolving it attaches Lure of Expedience to Aragorn.
    const resolved = recomputeDerived(resolveChain(dispatch(afterPlay, reveals[0].action)));
    expect(getHazardsOn(resolved, RESOURCE_PLAYER, ARAGORN).map(h => h.definitionId)).toEqual([LURE_OF_EXPEDIENCE]);
    expect(getCharacter(resolved, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(2);

    // The resource player passes to close the window: the deferred item play
    // resolves and the freshly attached Lure forces a corruption check.
    const afterPass = dispatch(resolved, { type: 'pass', player: PLAYER_1 });
    const checks = afterPass.pendingResolutions.filter(r => r.kind.type === 'corruption-check');
    expect(checks).toHaveLength(1);
    if (checks[0].kind.type === 'corruption-check') {
      expect(checks[0].kind.characterId).toBe(aragornId);
      expect(checks[0].kind.reason).toContain('Lure of Expedience');
    }
  });

  test('cannot be revealed from on-guard onto a company of only illegal targets', () => {
    // Bilbo (hobbit) and Gandalf (wizard) are both excluded by the filter, so
    // the on-guard window offers no reveal at all.
    const base = buildSitePhaseState({
      site: MORIA,
      characters: [BILBO, GANDALF],
      hand: [DAGGER_OF_WESTERNESSE],
    });
    const { state: withOG } = placeOnGuard(base, RESOURCE_PLAYER, 0, LURE_OF_EXPEDIENCE);

    const afterPlay = dispatch(withOG, {
      type: 'play-hero-resource',
      player: PLAYER_1,
      cardInstanceId: handCardId(withOG, RESOURCE_PLAYER),
      companyId: companyIdAt(withOG, RESOURCE_PLAYER),
      attachToCharacterId: findCharInstanceId(withOG, RESOURCE_PLAYER, BILBO),
    });

    expect(afterPlay.pendingResolutions[0].kind.type).toBe('on-guard-window');
    expect(viableActions(afterPlay, PLAYER_2, 'reveal-on-guard')).toHaveLength(0);
  });

  // ── Effect: tap bearer to attempt removal (roll > 5) ─────────────────────

  test('untapped bearer in Organization gets both standard (tap) and no-tap (−3) removal variants', () => {
    // Rule 10.08: untapped bearer gets the standard tap variant AND the no-tap -3 variant.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const withCard = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const actions = viableActions(withCard, PLAYER_1, 'activate-granted-action');
    expect(actions).toHaveLength(2);

    const standardAction = actions.find(ea => !(ea.action as ActivateGrantedAction).noTap)?.action as ActivateGrantedAction;
    expect(standardAction.actionId).toBe('remove-self-on-roll');
    expect(standardAction.rollThreshold).toBe(6);
    expect(standardAction.characterId).toBe(charIdAt(withCard, RESOURCE_PLAYER));

    const noTapAction = actions.find(ea => (ea.action as ActivateGrantedAction).noTap)?.action as ActivateGrantedAction;
    expect(noTapAction.actionId).toBe('remove-self-on-roll');
    expect(noTapAction.rollThreshold).toBe(6);
  });

  test.each([
    { label: 'successful removal roll (>5) discards the card', roll: 6, expectedHazards: 0 },
    { label: 'failed removal roll (<=5) keeps the card attached', roll: 5, expectedHazards: 1 },
  ])('$label; bearer taps either way', ({ roll, expectedHazards }) => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const withCard = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const cheated = { ...withCard, cheatRollTotal: roll };
    const actions = viableActions(cheated, PLAYER_1, 'activate-granted-action');
    const next = dispatch(cheated, actions[0].action);

    expectCharStatus(next, RESOURCE_PLAYER, ARAGORN, CardStatus.Tapped);
    expect(getHazardsOn(next, RESOURCE_PLAYER, ARAGORN)).toHaveLength(expectedHazards);
    if (expectedHazards === 0) {
      expectInDiscardPile(next, HAZARD_PLAYER, LURE_OF_EXPEDIENCE);
    } else {
      expect(getHazardsOn(next, RESOURCE_PLAYER, ARAGORN)[0].definitionId).toBe(LURE_OF_EXPEDIENCE);
    }
  });

  test('tapped bearer can still activate remove-self-on-roll via no-tap variant (−3 to roll, rule 10.08)', () => {
    // Rule 10.08: a tapped character may still attempt to remove a corruption
    // card by taking −3 to the roll instead of tapping.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const withCard = attachHazardToChar(base, RESOURCE_PLAYER, ARAGORN, LURE_OF_EXPEDIENCE);
    const aragornId = findCharInstanceId(withCard, RESOURCE_PLAYER, ARAGORN);
    const tapped: typeof withCard = {
      ...withCard,
      players: [
        {
          ...withCard.players[0],
          characters: {
            ...withCard.players[0].characters,
            [aragornId as string]: {
              ...withCard.players[0].characters[aragornId],
              status: CardStatus.Tapped,
            },
          },
        },
        withCard.players[1],
      ] as typeof withCard.players,
    };

    const actions = viableActions(tapped, PLAYER_1, 'activate-granted-action');
    expect(actions).toHaveLength(1);
    const action = actions[0].action as ActivateGrantedAction;
    expect(action.noTap).toBe(true);
    expect(action.rollThreshold).toBe(6);
    expect(action.characterId).toBe(aragornId);
  });
});
