/**
 * @module dm-128.test
 *
 * Card test: Fate of the Ithil-stone (dm-128)
 * Type: hero-resource-event (permanent), alignment wizard, non-unique.
 * Marshalling points: 0 while in play, 7 miscellaneous once stored.
 *
 * Card text: "Playable on a company at Minas Tirith if the company discards
 * (for no effect) a Lost Knowledge card it controls. Tap this card if the
 * company plays a Palantír; this card never untaps. If this card is tapped,
 * invert it on the playing surface (rotate it 180°) if the company enters
 * Barad-dûr and plays a Stolen Knowledge card during the same site phase. If
 * this card is inverted, it can be stored at a Haven [{H}]—only if stored do
 * you receive its marshalling points. If stored, all Palantíri give one less
 * corruption point. Once inverted, no other copy of this card can be
 * inverted."
 *
 * Effects & engine support:
 * | # | Rule                                                       | Mechanism                                                                    |
 * |---|------------------------------------------------------------|------------------------------------------------------------------------------|
 * | 1 | Playable on a company at Minas Tirith (org or site phase)  | play-target company, filter `target.siteName`, `alsoSitePhase`               |
 * | 2 | … if the company discards a Lost Knowledge card             | play-condition discard-keyword-card `lost-knowledge`                          |
 * | 3 | Tap if the company plays a Palantír                         | tap-on-company-item-play, itemFilter keyword `palantir`                      |
 * | 4 | This card never untaps                                     | play-flag no-auto-untap                                                      |
 * | 5 | If tapped, invert when the company plays a Stolen Knowledge | invert-on-company-card-play, cardFilter keyword `stolen-knowledge`,          |
 * |   | card during its site phase at Barad-dûr                    | when `site.name` Barad-dûr                                                   |
 * | 6 | If inverted, storable at a Haven — only then 7 MP          | storable-at haven, requiresInverted, marshallingPoints 7                     |
 * | 7 | If stored, all Palantíri give one less corruption point    | in-play-item-modifier palantir -1 CP, activeWhileStored                      |
 * | 8 | Once inverted, no other copy can be inverted               | invert-on-company-card-play singletonLock                                    |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, buildSitePhaseState, resetMint, makePlayDeck,
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  addCardInPlay, addStoredCard, attachItemToChar,
  setInPlayCardStatus, inPlayCardStatus, getCharacter,
  companyIdAt, findCharInstanceId, findHandCardId,
  playPermanentEventAndResolve, openSiteAfterAttackWindow, resolveChain,
  viableActions, dispatch, recomputeDerived,
  ARAGORN, ELROND, LEGOLAS, RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
} from '../test-helpers.js';
import { Phase, CardStatus, Race } from '../../index.js';
import type {
  CardDefinitionId, CardInstanceId, GameState,
  PlayPermanentEventAction, StoreItemAction,
} from '../../index.js';

const FATE = 'dm-128' as CardDefinitionId;
const FATE_NAME = 'Fate of the Ithil-stone';
const LOST_TOME = 'dm-172' as CardDefinitionId;             // Lost Knowledge
const FORGOTTEN_SCROLLS = 'dm-169' as CardDefinitionId;     // Lost Knowledge
const DARK_NUMBERS = 'dm-123' as CardDefinitionId;          // Stolen Knowledge (after-attack, on a scout)
const DAGGER = 'tw-206' as CardDefinitionId;                // Dagger of Westernesse — not Lost Knowledge
const PALANTIR_MINAS_TIRITH = 'tw-299' as CardDefinitionId; // Palantír, 2 CP
const PALANTIR_ORTHANC = 'tw-300' as CardDefinitionId;      // Palantír, 2 CP
const BARAD_DUR = 'tw-374' as CardDefinitionId;             // hero Barad-dûr (Dark-hold)

describe('Fate of the Ithil-stone (dm-128)', () => {
  beforeEach(() => resetMint());

  // ─── Rules 1-2: on a company at Minas Tirith, discarding a Lost Knowledge card ──

  test('organization phase: playable at Minas Tirith by discarding a Lost Knowledge card, which goes to the discard pile', () => {
    const base = attachItemToChar(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: MINAS_TIRITH, characters: [ELROND] }], hand: [FATE], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] }), RESOURCE_PLAYER, ELROND, LOST_TOME);
    const state = attachItemToChar(base, RESOURCE_PLAYER, ELROND, DAGGER);
    const tomeId = getCharacter(state, RESOURCE_PLAYER, ELROND).items.find(i => i.definitionId === LOST_TOME)!.instanceId;
    const plays = viableActions(state, PLAYER_1, 'play-permanent-event');
    // Only the Lost Tome is a legal discard — the dagger is not Lost Knowledge.
    expect(plays).toHaveLength(1);
    const action = plays[0].action as PlayPermanentEventAction;
    expect(action.targetCompanyId).toBe(companyIdAt(state, RESOURCE_PLAYER));
    expect(action.discardCardInstanceId).toBe(tomeId);

    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId, undefined, {
      targetCompanyId: action.targetCompanyId,
      discardCardInstanceId: action.discardCardInstanceId,
    });
    const fate = after.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.definitionId === FATE);
    expect(fate?.companyId).toBe(companyIdAt(state, RESOURCE_PLAYER));
    expect(fate?.status).toBe(CardStatus.Untapped);
    const items = getCharacter(after, RESOURCE_PLAYER, ELROND).items;
    expect(items.some(i => i.instanceId === tomeId)).toBe(false);
    expect(items.some(i => i.definitionId === DAGGER)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === tomeId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
  });

  test('one play action per Lost Knowledge card the company controls', () => {
    let state = attachItemToChar(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: MINAS_TIRITH, characters: [ELROND] }], hand: [FATE], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] }), RESOURCE_PLAYER, ELROND, LOST_TOME);
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, FORGOTTEN_SCROLLS);
    const discards = viableActions(state, PLAYER_1, 'play-permanent-event')
      .map(ea => (ea.action as PlayPermanentEventAction).discardCardInstanceId);
    expect(discards).toHaveLength(2);
    expect(new Set(discards).size).toBe(2);
  });

  test('NOT playable at Minas Tirith without a Lost Knowledge card', () => {
    const state = attachItemToChar(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: MINAS_TIRITH, characters: [ELROND] }], hand: [FATE], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] }), RESOURCE_PLAYER, ELROND, DAGGER);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable on a company away from Minas Tirith', () => {
    const state = attachItemToChar(buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ELROND] }], hand: [FATE], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] }), RESOURCE_PLAYER, ELROND, LOST_TOME);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('site phase: also playable on the company at Minas Tirith, paying the same discard', () => {
    const state = attachItemToChar(
      buildSitePhaseState({ site: MINAS_TIRITH, characters: [ELROND], hand: [FATE] }),
      RESOURCE_PLAYER, ELROND, LOST_TOME,
    );
    const plays = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(plays).toHaveLength(1);
    const action = plays[0].action as PlayPermanentEventAction;
    expect(action.targetCompanyId).toBe(companyIdAt(state, RESOURCE_PLAYER));
    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId, undefined, {
      targetCompanyId: action.targetCompanyId,
      discardCardInstanceId: action.discardCardInstanceId,
    });
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.definitionId === FATE)).toBe(true);
    expect(getCharacter(after, RESOURCE_PLAYER, ELROND).items.some(i => i.definitionId === LOST_TOME)).toBe(false);

    // Without a Lost Knowledge card, or at another site: not playable.
    const noLore = buildSitePhaseState({ site: MINAS_TIRITH, characters: [ELROND], hand: [FATE] });
    expect(viableActions(noLore, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
    const elsewhere = attachItemToChar(
      buildSitePhaseState({ site: MORIA, characters: [ELROND], hand: [FATE] }),
      RESOURCE_PLAYER, ELROND, LOST_TOME,
    );
    expect(viableActions(elsewhere, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  // ─── Rule 3: tap when the company plays a Palantír ─────────────────────────

  test('playing a Palantír taps the card; playing a non-Palantír item does not', () => {
    const base = buildSitePhaseState({ site: MINAS_TIRITH, characters: [ELROND], hand: [PALANTIR_MINAS_TIRITH] });
    const state = addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER));
    const palId = findHandCardId(state, RESOURCE_PLAYER, PALANTIR_MINAS_TIRITH);
    const play = viableActions(state, PLAYER_1, 'play-hero-resource')
      .find(ea => (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === palId);
    expect(play).toBeDefined();
    const after = dispatch(state, play!.action);
    expect(getCharacter(after, RESOURCE_PLAYER, ELROND).items.some(i => i.definitionId === PALANTIR_MINAS_TIRITH)).toBe(true);
    expect(inPlayCardStatus(after, RESOURCE_PLAYER, FATE)).toBe(CardStatus.Tapped);

    const daggerBase = buildSitePhaseState({ site: MORIA, characters: [ELROND], hand: [DAGGER] });
    const daggerState = addCardInPlay(daggerBase, RESOURCE_PLAYER, FATE, companyIdAt(daggerBase, RESOURCE_PLAYER));
    const daggerId = findHandCardId(daggerState, RESOURCE_PLAYER, DAGGER);
    const daggerPlay = viableActions(daggerState, PLAYER_1, 'play-hero-resource')
      .find(ea => (ea.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === daggerId);
    expect(daggerPlay).toBeDefined();
    const afterDagger = dispatch(daggerState, daggerPlay!.action);
    expect(getCharacter(afterDagger, RESOURCE_PLAYER, ELROND).items.some(i => i.definitionId === DAGGER)).toBe(true);
    expect(inPlayCardStatus(afterDagger, RESOURCE_PLAYER, FATE)).toBe(CardStatus.Untapped);
  });

  // ─── Rule 4: never untaps ──────────────────────────────────────────────────

  test('a tapped copy stays tapped through its controller untap phase', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Untap,
      players: [
        { id: PLAYER_1, companies: [{ site: MINAS_TIRITH, characters: [ELROND] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] },
      ],
    });
    const tapped = setInPlayCardStatus(
      addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER)),
      RESOURCE_PLAYER, FATE, CardStatus.Tapped,
    );
    const after = dispatch(tapped, { type: 'untap', player: PLAYER_1 });
    expect(inPlayCardStatus(after, RESOURCE_PLAYER, FATE)).toBe(CardStatus.Tapped);
  });

  // ─── Rules 5 & 8: invert on a Stolen Knowledge play at Barad-dûr ─────────
  //
  // Each case: an Aragorn (scout) company in its site phase holds Dark Numbers
  // (Stolen Knowledge) and has just faced an Orc automatic-attack, so Dark
  // Numbers is played on Aragorn from the after-attack window.

  test.each([
    { label: 'a tapped copy at Barad-dûr inverts and claims the lock', site: BARAD_DUR, status: CardStatus.Tapped, copies: 1, locked: false, expected: [CardStatus.Inverted] },
    { label: 'an untapped copy at Barad-dûr does NOT invert', site: BARAD_DUR, status: CardStatus.Untapped, copies: 1, locked: false, expected: [CardStatus.Untapped] },
    { label: 'a tapped copy at another site (Moria) does NOT invert', site: MORIA, status: CardStatus.Tapped, copies: 1, locked: false, expected: [CardStatus.Tapped] },
    { label: 'with two tapped copies only one inverts (once inverted, no other copy can be)', site: BARAD_DUR, status: CardStatus.Tapped, copies: 2, locked: false, expected: [CardStatus.Inverted, CardStatus.Tapped] },
    { label: 'a tapped copy does NOT invert once another copy has already been inverted', site: BARAD_DUR, status: CardStatus.Tapped, copies: 1, locked: true, expected: [CardStatus.Tapped] },
  ])('$label', ({ site, status, copies, locked, expected }) => {
    let state: GameState = buildSitePhaseState({ site, characters: [ARAGORN], hand: [DARK_NUMBERS] });
    for (let i = 0; i < copies; i++) state = addCardInPlay(state, RESOURCE_PLAYER, FATE, companyIdAt(state, RESOURCE_PLAYER));
    state = setInPlayCardStatus(state, RESOURCE_PLAYER, FATE, status);
    if (locked) state = { ...state, singletonTapLocks: [FATE_NAME] };
    state = openSiteAfterAttackWindow(state, Race.Orc);

    const aragornId = findCharInstanceId(state, RESOURCE_PLAYER, ARAGORN);
    const play = viableActions(state, PLAYER_1, 'play-permanent-event')
      .find(ea => (ea.action as PlayPermanentEventAction).targetCharacterId === aragornId);
    expect(play).toBeDefined();
    const after = resolveChain(dispatch(state, play!.action));
    expect(getCharacter(after, RESOURCE_PLAYER, ARAGORN).items.some(i => i.definitionId === DARK_NUMBERS)).toBe(true);

    const statuses = after.players[RESOURCE_PLAYER].cardsInPlay
      .filter(c => c.definitionId === FATE)
      .map(c => c.status as string)
      .sort();
    expect(statuses).toEqual([...expected].map(x => x as string).sort());
    const lockClaimed = (after.singletonTapLocks ?? []).includes(FATE_NAME);
    expect(lockClaimed).toBe(locked || expected.includes(CardStatus.Inverted));
  });

  test('a Stolen Knowledge card played outside the site phase at Barad-dûr does NOT invert the card', () => {
    // Organization phase at Barad-dûr: Pass the Doors of Dol Guldur (a Stolen
    // Knowledge card) is played on the company by discarding Dark Numbers.
    const PASS_THE_DOORS = 'dm-154' as CardDefinitionId;
    let state = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: BARAD_DUR, characters: [ELROND] }], hand: [PASS_THE_DOORS], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] });
    state = attachItemToChar(state, RESOURCE_PLAYER, ELROND, DARK_NUMBERS);
    state = setInPlayCardStatus(
      addCardInPlay(state, RESOURCE_PLAYER, FATE, companyIdAt(state, RESOURCE_PLAYER)),
      RESOURCE_PLAYER, FATE, CardStatus.Tapped,
    );
    const action = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId, undefined, {
      targetCompanyId: action.targetCompanyId,
      discardCardInstanceId: action.discardCardInstanceId,
    });
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.definitionId === PASS_THE_DOORS)).toBe(true);
    expect(inPlayCardStatus(after, RESOURCE_PLAYER, FATE)).toBe(CardStatus.Tapped);
  });

  // ─── Rule 6: storable at a Haven only once inverted; MP only when stored ────

  test('an untapped or merely tapped copy at a Haven is NOT storable and scores nothing', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ELROND] }], hand: [], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] });
    const untapped = addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER));
    const tapped = recomputeDerived(setInPlayCardStatus(untapped, RESOURCE_PLAYER, FATE, CardStatus.Tapped));
    for (const state of [recomputeDerived(untapped), tapped]) {
      expect(viableActions(state, PLAYER_1, 'store-item')).toHaveLength(0);
      expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
    }
  });

  test('an inverted copy IS storable at a Haven and scores 7 misc MP once stored', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ELROND] }], hand: [], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] });
    const state = recomputeDerived(setInPlayCardStatus(
      addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER)),
      RESOURCE_PLAYER, FATE, CardStatus.Inverted,
    ));
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
    const cardId = state.players[RESOURCE_PLAYER].cardsInPlay.find(c => c.definitionId === FATE)!.instanceId;
    const storeActions = viableActions(state, PLAYER_1, 'store-item');
    expect(storeActions).toHaveLength(1);
    const storeAction = storeActions[0].action as StoreItemAction;
    expect(storeAction.itemInstanceId).toBe(cardId);

    const after = dispatch(state, storeAction);
    expect(after.players[RESOURCE_PLAYER].cardsInPlay.some(c => c.instanceId === cardId)).toBe(false);
    expect(after.players[RESOURCE_PLAYER].killPile.find(c => c.instanceId === cardId)?.storedAtSite).toBe(RIVENDELL);
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(7);
  });

  test('an inverted copy is NOT storable away from a Haven', () => {
    const base = buildTestState({ activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true, players: [{ id: PLAYER_1, companies: [{ site: MINAS_TIRITH, characters: [ELROND] }], hand: [], siteDeck: [MORIA], playDeck: makePlayDeck() }, { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [RIVENDELL] }] });
    const state = setInPlayCardStatus(
      addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER)),
      RESOURCE_PLAYER, FATE, CardStatus.Inverted,
    );
    expect(viableActions(state, PLAYER_1, 'store-item')).toHaveLength(0);
  });

  // ─── Rule 7: if stored, all Palantíri give one less corruption point ───────

  test('a stored copy reduces every Palantír by one corruption point; an unstored one does not', () => {
    let base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [], siteDeck: [MINAS_TIRITH] },
      ],
    });
    base = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, PALANTIR_ORTHANC); // 2 CP
    base = attachItemToChar(base, RESOURCE_PLAYER, ARAGORN, DAGGER);           // not a Palantír
    // "All Palantíri" — the opponent's too.
    base = attachItemToChar(base, HAZARD_PLAYER, LEGOLAS, PALANTIR_MINAS_TIRITH); // 2 CP
    base = recomputeDerived(base);
    const aragornBase = getCharacter(base, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints;
    const legolasBase = getCharacter(base, HAZARD_PLAYER, LEGOLAS).effectiveStats.corruptionPoints;

    const stored = recomputeDerived(addStoredCard(base, RESOURCE_PLAYER, FATE, RIVENDELL).state);
    expect(getCharacter(stored, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(aragornBase - 1);
    expect(getCharacter(stored, HAZARD_PLAYER, LEGOLAS).effectiveStats.corruptionPoints).toBe(legolasBase - 1);

    // In play — even inverted — but not stored: no reduction.
    const inPlay = recomputeDerived(setInPlayCardStatus(
      addCardInPlay(base, RESOURCE_PLAYER, FATE, companyIdAt(base, RESOURCE_PLAYER)),
      RESOURCE_PLAYER, FATE, CardStatus.Inverted,
    ));
    expect(getCharacter(inPlay, RESOURCE_PLAYER, ARAGORN).effectiveStats.corruptionPoints).toBe(aragornBase);
  });
});
