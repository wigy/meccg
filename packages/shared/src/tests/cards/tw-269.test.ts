/**
 * @module tw-269.test
 *
 * Card test: Lucky Search (tw-269)
 * Type: hero-resource-event (short)
 * Text: "Scout only. During the site phase, tap a scout at a tapped or untapped
 *   Shadow-hold [{S}] or Dark-hold [{D}]. Turn over cards from your play deck
 *   one at a time until: you reveal a non-special item (it cannot be a unique
 *   item already in play) or reach the end (does not exhaust the play deck).
 *   If you reveal such an item, the scout takes control of it. In any case,
 *   the scout faces a single strike attack with prowess equal to 3 plus the
 *   number of cards revealed. This attack/strike cannot be canceled. Discard
 *   the item if the scout is wounded. Reshuffle all revealed cards except the
 *   item back into the play deck."
 *
 * Effects:
 * | # | Effect Type        | Status | Notes                                              |
 * |---|--------------------|--------|----------------------------------------------------|
 * | 1 | play-window        | OK     | restricts card to site phase                       |
 * | 2 | play-target        | OK     | scout filter + tap cost + shadow/dark-hold filter  |
 * | 3 | site-type          | OK     | shadow-hold/dark-hold restriction via filter       |
 * | 4 | deck-search        | OK     | reveal cards until non-special item or deck end    |
 * | 5 | dynamic-atk        | OK     | prowess = 3 + revealed count, uncancelable         |
 * | 6 | item-acquisition   | OK     | scout takes control of item before the strike      |
 * | 7 | cond-discard       | OK     | item discarded if scout wounded                    |
 * | 8 | reshuffle          | OK     | non-item revealed cards reshuffled back to deck    |
 *
 * Not playable during combat (CoE 3.1.1: an action that would initiate
 * combat cannot be taken during combat).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS, FRODO,
  MORIA, LORIEN, MINAS_TIRITH, RIVENDELL,
  buildSitePhaseState, buildTestState, resetMint,
  handCardId,
  RESOURCE_PLAYER,
  findCharInstanceId,
  viableActions,
  runCardTriggeredAttackCombat,
  makeSitePhase,
  dispatch,
  attachSiteAutomaticAttackCombat,
} from '../test-helpers.js';
import { CardStatus, computeLegalActions, Phase, reduce } from '../../index.js';
import type { CardDefinitionId } from '../../index.js';
import { DAGGER_OF_WESTERNESSE, GLAMDRING, GOLLUM, SUN } from '../../card-ids.js';

const LUCKY_SEARCH = 'tw-269' as CardDefinitionId;
const THORIN_II = 'tw-183' as CardDefinitionId;
const ENRUNED_SHIELD = 'td-114' as CardDefinitionId;

describe('Lucky Search (tw-269)', () => {
  beforeEach(() => resetMint());

  // ── Play restriction: scout required ──────────────────────────────────────

  test('play-short-event offered for a scout in site phase at shadow-hold', () => {
    // Aragorn has the scout skill and MORIA is a shadow-hold.
    const state = buildSitePhaseState({
      characters: [ARAGORN],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(1);
  });

  test('not offered when company has no scout', () => {
    // Legolas is a warrior/diplomat only — Lucky Search should not be offered.
    const state = buildSitePhaseState({
      characters: [LEGOLAS],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(0);
  });

  test('one action offered per eligible scout when multiple scouts in company', () => {
    // Aragorn and Frodo both have the scout skill — two play-short-event
    // actions should be offered (one per scout tap target).
    const state = buildSitePhaseState({
      characters: [ARAGORN, FRODO],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(2);
  });

  test('not offered to a scout ally: the scout must be a character who can take the item', () => {
    // Gollum (tw-246) is a scout ally. Allies count as characters for
    // skill-only cards, but Lucky Search's scout takes control of an item and
    // is looked up among his company's characters — an ally can do neither.
    // It used to be offered (at the start of the site phase, before a company
    // is selected) and then rejected by the reducer, ending the game.
    const base = buildSitePhaseState({
      characters: [LEGOLAS],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });
    const legolasId = base.players[0].companies[0].characters[0];
    const legolas = base.players[0].characters[legolasId];
    const state = {
      ...base,
      phaseState: { ...base.phaseState, step: 'select-company' },
      players: [{
        ...base.players[0],
        characters: {
          ...base.players[0].characters,
          [legolasId]: {
            ...legolas,
            allies: [{ instanceId: 'p1-99' as never, definitionId: GOLLUM, status: CardStatus.Untapped }],
          },
        },
      }, base.players[1]],
    } as typeof base;

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const offered = computeLegalActions(state, PLAYER_1).filter(
      a => a.viable && a.action.type === 'play-short-event' && a.action.cardInstanceId === luckySearchId,
    );
    expect(offered).toHaveLength(0);
  });

  // ── Play-window: site phase only ──────────────────────────────────────────

  test('not playable during organization phase', () => {
    // Lucky Search declares play-window: site, so it must not appear as
    // viable during the organization phase even when a scout is in hand.
    const state = buildTestState({
      phase: Phase.Organization,
      activePlayer: PLAYER_1,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [LUCKY_SEARCH], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(0);
  });

  // ── Site-type restriction ─────────────────────────────────────────────────

  test('not offered when active company is at a haven (not shadow-hold or dark-hold)', () => {
    // RIVENDELL is a Haven — Lucky Search play-window requires shadow-hold or dark-hold.
    // The active company (index 0) is at Rivendell, so Lucky Search must be blocked
    // even though Aragorn has the scout skill.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [LUCKY_SEARCH], siteDeck: [MORIA] },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase({ step: 'enter-or-skip', siteEntered: false, activeCompanyIndex: 0 }),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(0);
  });

  test('not offered for active company at haven even when another company has scouts at shadow-hold', () => {
    // Reproduces the game-log bug: one company at haven (active, index 1),
    // another company at shadow-hold (index 0) with a scout. Lucky Search
    // must NOT be offered during the haven company's enter-or-skip step.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [
              { site: MORIA, characters: [ARAGORN] },
              { site: RIVENDELL, characters: [FRODO] },
            ],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
        ],
      }),
      phaseState: makeSitePhase({ step: 'enter-or-skip', siteEntered: false, activeCompanyIndex: 1 }),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const actions = computeLegalActions(state, PLAYER_1);
    const shortEvents = actions.filter(
      a => a.viable && a.action.type === 'play-short-event'
        && (a.action).cardInstanceId === luckySearchId,
    );

    expect(shortEvents).toHaveLength(0);
  });

  // ── Deck search + attack initiation ──────────────────────────────────────

  test('playing Lucky Search initiates a combat with prowess 3 + cards revealed', () => {
    // Deck: [SUN, SUN, DAGGER_OF_WESTERNESSE, ...]
    // Reveal 3 cards (SUN, SUN, Dagger). Attack prowess = 3 + 3 = 6.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [SUN, SUN, DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const playActions = viableActions(state, PLAYER_1, 'play-short-event').filter(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    );
    expect(playActions).toHaveLength(1);

    const result = reduce(state, playActions[0].action);
    expect(result.error).toBeUndefined();

    // Combat should be active after playing
    expect(result.state.combat).not.toBeNull();
    expect(result.state.combat?.attackSource.type).toBe('lucky-search-attack');
    // 3 cards revealed: SUN, SUN, DAGGER → prowess = 3 + 3 = 6
    expect(result.state.combat?.strikeProwess).toBe(6);
    expect(result.state.combat?.strikesTotal).toBe(1);
    expect(result.state.combat?.uncancelable).toBe(true);
    expect(result.state.combat?.companyId).toBe(
      state.players[RESOURCE_PLAYER].companies[0].id,
    );
    // The scout is named as the scout in the attack source
    const src = result.state.combat?.attackSource as { type: 'lucky-search-attack'; scoutInstanceId: unknown };
    expect(src.scoutInstanceId).toBe(aragornId);
  });

  test('attack/strike generated by Lucky Search cannot be canceled', () => {
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    const afterPlay = reduce(state, playAction.action);
    expect(afterPlay.error).toBeUndefined();
    expect(afterPlay.state.combat?.uncancelable).toBe(true);

    // Cancel-attack must not appear as a viable action
    const cancelActions = computeLegalActions(afterPlay.state, PLAYER_1).filter(
      a => a.viable && a.action.type === 'cancel-attack',
    );
    expect(cancelActions).toHaveLength(0);
  });

  test('attack prowess = 3 when deck is empty (no cards revealed)', () => {
    // Empty deck: 0 cards revealed → prowess = 3 + 0 = 3.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    const afterPlay = reduce(state, playAction.action);
    expect(afterPlay.error).toBeUndefined();
    expect(afterPlay.state.combat?.strikeProwess).toBe(3);
    const src = afterPlay.state.combat?.attackSource as { foundItemInstanceId: unknown };
    expect(src.foundItemInstanceId).toBeNull();
  });

  test('scout takes control of found item when not wounded', () => {
    // Deck: [DAGGER_OF_WESTERNESSE] — immediately found on first reveal.
    // Aragorn succeeds against the strike (roll high enough to avoid wound).
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    let s = reduce(state, playAction.action).state;
    expect(s.combat).not.toBeNull();

    // Run the attack: Aragorn succeeds (roll = 12, well above prowess 4)
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: ARAGORN, roll: 12 }]);
    expect(s.combat).toBeNull();

    // Aragorn should now have the Dagger attached
    const aragorn = s.players[RESOURCE_PLAYER].characters[aragornId];
    expect(aragorn.items).toHaveLength(1);
    expect(aragorn.items[0].definitionId).toBe(DAGGER_OF_WESTERNESSE);

    // Deck should be empty (item was the only card, now attached)
    expect(s.players[RESOURCE_PLAYER].playDeck).toHaveLength(0);
  });

  test('item is discarded if the scout is wounded by the Lucky Search attack', () => {
    // Use Frodo (prowess 1) so he can be wounded by the attack.
    // Deck: [DAGGER_OF_WESTERNESSE]. One card revealed → prowess = 3 + 1 = 4.
    // Frodo rolls 2: total = 2 + 1 = 3 < 4 → wounded. Body roll 2 ≤ 9 → survives.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [FRODO] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    let s = reduce(state, playAction.action).state;
    expect(s.combat).not.toBeNull();
    // Frodo total = 2 + 1 = 3 < 4 → wounded; body roll 2 ≤ 9 → survives
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: FRODO, roll: 2, bodyRoll: 2 }]);
    expect(s.combat).toBeNull();

    // Frodo should have NO items (Dagger discarded due to wound)
    const frodoId = findCharInstanceId(s, RESOURCE_PLAYER, FRODO);
    const frodo = s.players[RESOURCE_PLAYER].characters[frodoId];
    expect(frodo.items).toHaveLength(0);

    // Dagger should be in discard pile
    const daggerInDiscard = s.players[RESOURCE_PLAYER].discardPile.some(
      c => c.definitionId === DAGGER_OF_WESTERNESSE,
    );
    expect(daggerInDiscard).toBe(true);
  });

  // Regression (sim seed 98011, decks c vs i): the scout failed the strike
  // and then its body check. The item was "attached" to the eliminated
  // scout — a character no longer in play — and vanished from the game.
  test('item is discarded, not lost, if the scout is eliminated by the Lucky Search attack', () => {
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [FRODO, ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const frodoId = findCharInstanceId(state, RESOURCE_PLAYER, FRODO);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { targetScoutInstanceId?: unknown }).targetScoutInstanceId === frodoId,
    )!;
    let s = reduce(state, playAction.action).state;
    expect(s.combat).not.toBeNull();
    // Frodo total = 2 + 1 = 3 < 4 → wounded; body roll 12 > 9 → eliminated
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: FRODO, roll: 2, bodyRoll: 12 }]);
    expect(s.combat).toBeNull();
    expect(s.players[RESOURCE_PLAYER].characters[frodoId]).toBeUndefined();

    const daggerInDiscard = s.players[RESOURCE_PLAYER].discardPile.some(
      c => c.definitionId === DAGGER_OF_WESTERNESSE,
    );
    expect(daggerInDiscard).toBe(true);
  });

  // Regression (game mxgioc6i-0pin75): Thorin II played Lucky Search in a
  // company with Fíli; the attacker assigned the strike to Fíli, who was
  // wounded and eliminated, while Thorin kept the found item. The strike must
  // always go to the scout — it is never assigned (CRF Lucky Search ruling).
  test('strike goes straight to the scout, not to another company member', () => {
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [FRODO, ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const frodoId = findCharInstanceId(state, RESOURCE_PLAYER, FRODO);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { targetScoutInstanceId?: unknown }).targetScoutInstanceId === frodoId,
    )!;
    let s = reduce(state, playAction.action).state;

    // No strike-assignment window: the single strike is already on the scout.
    expect(s.combat?.phase).toBe('resolve-strike');
    expect(s.combat?.strikeAssignments.map(a => a.characterId)).toEqual([frodoId]);
    expect(viableActions(s, PLAYER_1, 'assign-strike')).toHaveLength(0);
    expect(viableActions(s, PLAYER_2, 'assign-strike')).toHaveLength(0);

    // Frodo total = 2 + 1 = 3 < 4 → wounded; body roll 2 → survives
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: FRODO, roll: 2, bodyRoll: 2 }]);
    expect(s.combat).toBeNull();
    expect(s.players[RESOURCE_PLAYER].characters[frodoId].items).toHaveLength(0);
    expect(s.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === DAGGER_OF_WESTERNESSE)).toBe(true);
  });

  test('all revealed non-item cards are reshuffled into the play deck', () => {
    // Deck: [SUN, SUN, DAGGER_OF_WESTERNESSE].
    // SUN (long-event, not an item) × 2 are revealed before the Dagger.
    // After combat (success), the 2 SUN cards go back to the deck.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [SUN, SUN, DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    let s = reduce(state, playAction.action).state;
    expect(s.combat).not.toBeNull();
    // prowess = 3 + 3 = 6 (SUN, SUN, Dagger revealed)
    expect(s.combat?.strikeProwess).toBe(6);

    // Aragorn succeeds (high roll)
    s = runCardTriggeredAttackCombat(s, [{ characterDefId: ARAGORN, roll: 12 }]);
    expect(s.combat).toBeNull();

    // The 2 SUN cards should be reshuffled into the deck; item goes to Aragorn
    const deck = s.players[RESOURCE_PLAYER].playDeck;
    expect(deck).toHaveLength(2);
    expect(deck.every(c => c.definitionId === SUN)).toBe(true);
  });

  test('unique item already in play is skipped during deck search', () => {
    // GLAMDRING is unique. If it's already equipped to Aragorn, the deck
    // search should skip it and continue until it finds another item or ends.
    // Deck: [GLAMDRING, DAGGER_OF_WESTERNESSE]. Glamdring is already on Aragorn.
    // Expected: skip Glamdring, find Dagger on 2nd reveal → prowess = 3 + 2 = 5.
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [{ defId: ARAGORN, items: [GLAMDRING] }] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [GLAMDRING, DAGGER_OF_WESTERNESSE],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const luckySearchId = handCardId(state, RESOURCE_PLAYER);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    )!;
    const afterPlay = reduce(state, playAction.action);
    expect(afterPlay.error).toBeUndefined();

    // Glamdring skipped (already in play), Dagger found on 2nd reveal → prowess = 3 + 2 = 5
    expect(afterPlay.state.combat?.strikeProwess).toBe(5);
    const src = afterPlay.state.combat?.attackSource as { foundItemInstanceId: unknown };
    expect(src.foundItemInstanceId).not.toBeNull();
  });

  // Regression (game mxh3ox3i-jw32pt): Thorin II found Enruned Shield with
  // Lucky Search but the Shield only reached him after the strike resolved,
  // so he could not tap it against the strike. "If you reveal such an item,
  // the scout takes control of it. In any case, the scout faces a single
  // strike attack" — the scout controls the item while facing the strike.
  test('scout controls the found item during the strike and can use it (Enruned Shield)', () => {
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [THORIN_II] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [SUN, ENRUNED_SHIELD],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const thorinId = findCharInstanceId(state, RESOURCE_PLAYER, THORIN_II);
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { targetScoutInstanceId?: unknown }).targetScoutInstanceId === thorinId,
    )!;
    const s = reduce(state, playAction.action).state;
    expect(s.combat?.phase).toBe('resolve-strike');

    // Thorin already controls the Shield while facing the strike
    const items = s.players[RESOURCE_PLAYER].characters[thorinId].items;
    expect(items.map(i => i.definitionId)).toEqual([ENRUNED_SHIELD]);
    expect(s.players[RESOURCE_PLAYER].playDeck.some(c => c.definitionId === ENRUNED_SHIELD)).toBe(false);

    // The Shield's tap-to-make-the-strike-ineffectual ability is offered
    const cancel = computeLegalActions(s, PLAYER_1).find(
      a => a.viable && a.action.type === 'cancel-strike',
    );
    expect(cancel).toBeDefined();
    expect((cancel!.action as { cancellerInstanceId: unknown }).cancellerInstanceId).toBe(items[0].instanceId);

    const after = dispatch(s, cancel!.action);
    expect(after.combat).toBeNull();

    // Thorin was not wounded, so he keeps the (now tapped) Shield; the
    // revealed Sun is reshuffled back into the play deck.
    const thorin = after.players[RESOURCE_PLAYER].characters[thorinId];
    expect(thorin.items.map(i => i.definitionId)).toEqual([ENRUNED_SHIELD]);
    expect(thorin.items[0].status).toBe(CardStatus.Tapped);
    expect(after.players[RESOURCE_PLAYER].playDeck.map(c => c.definitionId)).toEqual([SUN]);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === ENRUNED_SHIELD)).toBe(false);
  });

  test('a found weapon adds its prowess bonus against the Lucky Search strike', () => {
    const state = {
      ...buildTestState({
        phase: Phase.Site,
        activePlayer: PLAYER_1,
        players: [
          {
            id: PLAYER_1,
            companies: [{ site: MORIA, characters: [ARAGORN] }],
            hand: [LUCKY_SEARCH],
            siteDeck: [MINAS_TIRITH],
            playDeck: [GLAMDRING],
          },
          { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
        ],
      }),
      phaseState: makeSitePhase(),
    };

    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const before = state.players[RESOURCE_PLAYER].characters[aragornId].effectiveStats.prowess;
    const playAction = viableActions(state, PLAYER_1, 'play-short-event').find(
      ea => (ea.action as { targetScoutInstanceId?: unknown }).targetScoutInstanceId === aragornId,
    )!;
    const s = reduce(state, playAction.action).state;
    expect(s.combat?.phase).toBe('resolve-strike');
    const aragorn = s.players[RESOURCE_PLAYER].characters[aragornId];
    expect(aragorn.items.map(i => i.definitionId)).toEqual([GLAMDRING]);
    expect(aragorn.effectiveStats.prowess).toBeGreaterThan(before);
  });

  // ── CoE 3.1.1: not playable during combat ─────────────────────────────────

  test('not offered between strike sequences of an automatic-attack (CoE 3.1.1)', () => {
    // Regression (game my3pnord-6i2age, seq 139): during Moria's automatic-
    // attack, after Thorin II resolved his strike, Lucky Search was offered in
    // the between-strikes window (CoE 3.iv). Its attack replaced the combat in
    // progress, so the other characters never faced their assigned strikes.
    const base = buildSitePhaseState({
      characters: [ARAGORN, LEGOLAS],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });
    const aragornId = findCharInstanceId(base, RESOURCE_PLAYER, ARAGORN);
    const legolasId = findCharInstanceId(base, RESOURCE_PLAYER, LEGOLAS);
    const withCombat = attachSiteAutomaticAttackCombat(base, { strikesTotal: 2, strikeProwess: 9 });
    const state = {
      ...withCombat,
      combat: {
        ...withCombat.combat!,
        strikeAssignments: [
          { characterId: legolasId, excessStrikes: 0, resolved: true, result: 'success' as const },
          { characterId: aragornId, excessStrikes: 0, resolved: false },
        ],
        phase: 'choose-strike-order' as const,
        assignmentPhase: 'done' as const,
      },
    };
    const luckySearchId = handCardId(state, RESOURCE_PLAYER);

    // The defender still gets to pick the next strike.
    expect(viableActions(state, PLAYER_1, 'choose-strike-order')).toHaveLength(1);
    const plays = viableActions(state, PLAYER_1, 'play-short-event').filter(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    );
    expect(plays).toHaveLength(0);
  });

  test('not offered before strikes are assigned in an automatic-attack (CoE 3.1.1)', () => {
    const base = buildSitePhaseState({
      characters: [ARAGORN],
      site: MORIA,
      hand: [LUCKY_SEARCH],
    });
    const state = attachSiteAutomaticAttackCombat(base, { strikesTotal: 1, strikeProwess: 9 });
    const luckySearchId = handCardId(state, RESOURCE_PLAYER);

    const plays = viableActions(state, PLAYER_1, 'play-short-event').filter(
      ea => (ea.action as { cardInstanceId: unknown }).cardInstanceId === luckySearchId,
    );
    expect(plays).toHaveLength(0);
  });
});
