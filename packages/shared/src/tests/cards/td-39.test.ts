/**
 * @module td-39.test
 *
 * Card test: Known to an Ounce (td-39)
 * Type: hazard-event (permanent), non-unique
 *
 * Card text:
 *   "Playable on a site that contains a hoard or on a Dragon at home
 *    manifestation. If any item is played at the site or at the site
 *    associated with the Dragon at home manifestation, the site's
 *    automatic-attacks are again faced. Discard this card when the associated
 *    site or Dragon manifestation leaves play. Cannot be duplicated on a given
 *    site or Dragon manifestation."
 *
 * Effects:
 * | # | Effect Type       | Notes                                                              |
 * |---|-------------------|--------------------------------------------------------------------|
 * | 1 | play-target       | `site` filtered on `keywords $includes hoard`; `orPermanentEvent`   |
 * |   |                   | `target.atHome` — alternatively on a Dragon at-home manifestation   |
 * | 2 | site-item-trap    | no prowess bonus, no prisoner capture — item play re-faces all of   |
 * |   |                   | the site's (or the at-home Dragon's lair's) automatic-attacks       |
 * | 3 | duplication-limit | scope `site`, max 1                                                 |
 * | 4 | duplication-limit | scope `target`, max 1 (per Dragon manifestation)                    |
 *
 * "Discard when the associated site leaves play" is the site-attached orphan
 * sweep (`discardOrphanedSiteAttachedEvents`); "…or Dragon manifestation
 * leaves play" is `discardOrphanedPermanentEventAttachedTraps`.
 *
 * Playable: YES
 * Certified: 2026-12-03
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER, HAZARD_PLAYER,
  ARAGORN, LEGOLAS, DAGGER_OF_WESTERNESSE,
  RIVENDELL, LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, buildSitePhaseState, resetMint, dispatch, resolveChain, viableActions,
  makeMHState, addCardInPlay, pushCardInPlay, companyIdAt,
  Phase,
} from '../test-helpers.js';
import { CardStatus } from '../../index.js';
import { computeLegalActions } from '../../engine/legal-actions/index.js';
import { discardOrphanedPermanentEventAttachedTraps, discardOrphanedSiteAttachedEvents } from '../../engine/reducer-utils.js';
import type {
  CardDefinitionId, CardInPlay, CardInstanceId, GameState, PlayHazardAction, PlayHeroResourceAction, SitePhaseState,
} from '../../index.js';

const KNOWN_TO_AN_OUNCE = 'td-39' as CardDefinitionId;
const LONELY_MOUNTAIN = 'tw-428' as CardDefinitionId; // hoard; Smaug's lair; Dragon 1×14
const DANCING_SPIRE = 'tw-383' as CardDefinitionId;   // hoard; Daelomin's lair; Dragon 2×11
const SMAUG_AT_HOME = 'td-71' as CardDefinitionId;    // +Dragon 2×18/8 at The Lonely Mountain
const DOORS_OF_NIGHT = 'tw-28' as CardDefinitionId;

/** Instance id `addCardInPlay` mints for the first card in the hazard player's cardsInPlay. */
const AT_HOME_ID = `${PLAYER_2 as string}-1000` as CardInstanceId;
const KTAO_ID = 'ktao-1' as CardInstanceId;

const onSite = (siteDefId: CardDefinitionId): CardInPlay => ({
  instanceId: KTAO_ID, definitionId: KNOWN_TO_AN_OUNCE, status: CardStatus.Untapped, attachedToSite: siteDefId,
});
const onPermanentEvent = (target: CardInstanceId): CardInPlay => ({
  instanceId: KTAO_ID, definitionId: KNOWN_TO_AN_OUNCE, status: CardStatus.Untapped, attachedTo: target,
});

/** M/H state: player 1's company moves Rivendell → `dest`; player 2 holds Known to an Ounce. */
const mhState = (dest: CardDefinitionId): GameState => {
  const state = buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    players: [
      { id: PLAYER_1, companies: [{ site: RIVENDELL, characters: [ARAGORN], destinationSite: dest }], hand: [], siteDeck: [MINAS_TIRITH] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [KNOWN_TO_AN_OUNCE], siteDeck: [MINAS_TIRITH] },
    ],
  });
  return { ...state, phaseState: makeMHState({ hazardsPlayedThisCompany: 0, hazardLimitAtReveal: 4 }) };
};

/** Every `play-hazard` evaluation (viable or not) for Known to an Ounce. */
const ktaoPlays = (state: GameState) => {
  const handIds = new Set(state.players[HAZARD_PLAYER].hand
    .filter(c => c.definitionId === KNOWN_TO_AN_OUNCE).map(c => c.instanceId as string));
  return computeLegalActions(state, PLAYER_2).filter(ea =>
    ea.action.type === 'play-hazard' && handIds.has((ea.action).cardInstanceId as string));
};
const viablePlays = (state: GameState) => ktaoPlays(state).filter(ea => ea.viable).map(ea => ea.action as PlayHazardAction);

/** Site phase at `site` with Dagger of Westernesse in hand, the hazard player holding `hazardInPlay`. */
const sitePhase = (site: CardDefinitionId, hazardInPlay: (state: GameState) => GameState): GameState =>
  hazardInPlay(buildSitePhaseState({ site, hand: [DAGGER_OF_WESTERNESSE] }));

const playDagger = (state: GameState): GameState => {
  const plays = viableActions(state, PLAYER_1, 'play-hero-resource');
  expect(plays.length).toBeGreaterThan(0);
  return dispatch(state, plays[0].action as PlayHeroResourceAction);
};

describe('Known to an Ounce (td-39)', () => {
  beforeEach(() => resetMint());

  // ─── "Playable on a site that contains a hoard" ───────────────────────────

  test('playable on a destination site that contains a hoard; resolves bound to that site', () => {
    const state = mhState(LONELY_MOUNTAIN);
    const plays = viablePlays(state);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetSiteDefinitionId).toBe(LONELY_MOUNTAIN);

    const after = resolveChain(dispatch(state, plays[0]));
    const card = after.players[HAZARD_PLAYER].cardsInPlay.find(c => c.definitionId === KNOWN_TO_AN_OUNCE);
    expect(card).toBeDefined();
    expect(card!.attachedToSite).toBe(LONELY_MOUNTAIN);
    expect(card!.attachedTo).toBeUndefined();
  });

  test('not playable on a destination site without a hoard', () => {
    const state = mhState(MORIA);
    expect(viablePlays(state)).toHaveLength(0);
    const sitePlay = ktaoPlays(state).find(ea => (ea.action as PlayHazardAction).targetSiteDefinitionId === MORIA);
    expect(sitePlay?.viable).toBe(false);
  });

  // ─── "…or on a Dragon at home manifestation" ──────────────────────────────

  test('playable on an in-play at-home Dragon manifestation; resolves bound to it', () => {
    const state = addCardInPlay(mhState(MORIA), HAZARD_PLAYER, SMAUG_AT_HOME);
    const plays = viablePlays(state);
    expect(plays).toHaveLength(1);
    expect(plays[0].targetPermanentEventInstanceId).toBe(AT_HOME_ID);
    expect(plays[0].targetSiteDefinitionId).toBeUndefined();

    const after = resolveChain(dispatch(state, plays[0]));
    const card = after.players[HAZARD_PLAYER].cardsInPlay.find(c => c.definitionId === KNOWN_TO_AN_OUNCE);
    expect(card).toBeDefined();
    expect(card!.attachedTo).toBe(AT_HOME_ID);
    expect(card!.attachedToSite).toBeUndefined();
  });

  test('a non-at-home permanent-event is not a valid target', () => {
    const state = addCardInPlay(mhState(MORIA), HAZARD_PLAYER, DOORS_OF_NIGHT);
    expect(viablePlays(state)).toHaveLength(0);
  });

  test('both modes are offered when the destination has a hoard and an at-home Dragon is in play', () => {
    const state = addCardInPlay(mhState(DANCING_SPIRE), HAZARD_PLAYER, SMAUG_AT_HOME);
    const plays = viablePlays(state);
    expect(plays.map(p => p.targetSiteDefinitionId ?? p.targetPermanentEventInstanceId).sort())
      .toEqual([AT_HOME_ID, DANCING_SPIRE].sort());
  });

  // ─── "Cannot be duplicated on a given site or Dragon manifestation" ───────

  test('cannot be duplicated on a given site', () => {
    const state = pushCardInPlay(mhState(LONELY_MOUNTAIN), HAZARD_PLAYER, onSite(LONELY_MOUNTAIN));
    expect(viablePlays(state)).toHaveLength(0);
    const blocked = ktaoPlays(state).find(ea => (ea.action as PlayHazardAction).targetSiteDefinitionId === LONELY_MOUNTAIN);
    expect(blocked?.viable).toBe(false);
  });

  test('cannot be duplicated on a given Dragon manifestation', () => {
    const state = pushCardInPlay(addCardInPlay(mhState(MORIA), HAZARD_PLAYER, SMAUG_AT_HOME), HAZARD_PLAYER, onPermanentEvent(AT_HOME_ID));
    expect(viablePlays(state)).toHaveLength(0);
    const blocked = ktaoPlays(state).find(ea => (ea.action as PlayHazardAction).targetPermanentEventInstanceId === AT_HOME_ID);
    expect(blocked?.viable).toBe(false);
  });

  // ─── "If any item is played at the site … automatic-attacks are again faced" ──

  test('an item played at the bound site re-faces its automatic-attacks (unmodified, normal wounds)', () => {
    const state = sitePhase(LONELY_MOUNTAIN, s => pushCardInPlay(s, HAZARD_PLAYER, onSite(LONELY_MOUNTAIN)));
    const after = playDagger(state);
    expect(after.combat).not.toBeNull();
    expect(after.combat!.attackSource.type).toBe('automatic-attack');
    expect(after.combat!.creatureRace).toBe('dragon');
    expect(after.combat!.strikesTotal).toBe(1);
    expect(after.combat!.strikeProwess).toBe(14); // printed, no bonus
    expect(after.combat!.trollPursePrisoner).toBeUndefined(); // strikes wound normally
    const siteState = after.phaseState as SitePhaseState;
    expect(siteState.step).toBe('troll-purse-attacks');
    expect(siteState.trollPurseReface).toEqual({ hostInstanceId: KTAO_ID, prowessBonus: 0, resolved: 1 });
  });

  test('without Known to an Ounce, playing the item does not re-face the attacks', () => {
    const after = playDagger(buildSitePhaseState({ site: LONELY_MOUNTAIN, hand: [DAGGER_OF_WESTERNESSE] }));
    expect(after.combat).toBeNull();
    expect((after.phaseState as SitePhaseState).step).toBe('play-resources');
  });

  test('an item played at the at-home Dragon\'s lair re-faces all its automatic-attacks, including the at-home attack', () => {
    const state = sitePhase(LONELY_MOUNTAIN, s =>
      pushCardInPlay(addCardInPlay(s, HAZARD_PLAYER, SMAUG_AT_HOME), HAZARD_PLAYER, onPermanentEvent(AT_HOME_ID)));
    const after = playDagger(state);
    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikeProwess).toBe(14); // first: the printed lair attack
    expect(after.combat!.trollPursePrisoner).toBeUndefined();

    // Once the first re-faced combat is over, the next pass re-faces Smaug at Home's 2×18 attack.
    const next = dispatch({ ...after, combat: null }, { type: 'pass', player: PLAYER_1 });
    expect(next.combat).not.toBeNull();
    expect(next.combat!.strikesTotal).toBe(2);
    expect(next.combat!.strikeProwess).toBe(18);
    // …and after both, play resumes at play-resources.
    const done = dispatch({ ...next, combat: null }, { type: 'pass', player: PLAYER_1 });
    expect(done.combat).toBeNull();
    expect((done.phaseState as SitePhaseState).step).toBe('play-resources');
  });

  test('an item played at some other hoard site does not trigger a card bound to another Dragon', () => {
    const state = sitePhase(DANCING_SPIRE, s =>
      pushCardInPlay(addCardInPlay(s, HAZARD_PLAYER, SMAUG_AT_HOME), HAZARD_PLAYER, onPermanentEvent(AT_HOME_ID)));
    const after = playDagger(state);
    expect(after.combat).toBeNull();
    expect((after.phaseState as SitePhaseState).step).toBe('play-resources');
  });

  // ─── "Discard this card when the associated site or Dragon manifestation leaves play" ──

  test('discarded when the associated Dragon manifestation leaves play', () => {
    const base = sitePhase(MORIA, s =>
      pushCardInPlay(addCardInPlay(s, HAZARD_PLAYER, SMAUG_AT_HOME), HAZARD_PLAYER, onPermanentEvent(AT_HOME_ID)));
    // Still attached while the at-home card is in play.
    expect(discardOrphanedPermanentEventAttachedTraps(base).players[HAZARD_PLAYER].cardsInPlay
      .some(c => c.instanceId === KTAO_ID)).toBe(true);

    const atHome = base.players[HAZARD_PLAYER].cardsInPlay.find(c => c.instanceId === AT_HOME_ID)!;
    const gone: GameState = {
      ...base,
      players: base.players.map((p, i) => (i === HAZARD_PLAYER
        ? { ...p, cardsInPlay: p.cardsInPlay.filter(c => c.instanceId !== AT_HOME_ID), discardPile: [...p.discardPile, { instanceId: atHome.instanceId, definitionId: atHome.definitionId }] }
        : p)) as unknown as GameState['players'],
    };
    const swept = discardOrphanedPermanentEventAttachedTraps(gone);
    expect(swept.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === KTAO_ID)).toBe(false);
    expect(swept.players[HAZARD_PLAYER].discardPile.some(c => c.instanceId === KTAO_ID)).toBe(true);
  });

  test('discarded when the associated site leaves play', () => {
    // A company sits at the bound site: the card stays.
    const atSite = sitePhase(LONELY_MOUNTAIN, s => pushCardInPlay(s, HAZARD_PLAYER, onSite(LONELY_MOUNTAIN)));
    expect(discardOrphanedSiteAttachedEvents(atSite).players[HAZARD_PLAYER].cardsInPlay
      .some(c => c.instanceId === KTAO_ID)).toBe(true);

    // No company at the site any more (site card left play): the card is discarded.
    const elsewhere = sitePhase(MORIA, s => pushCardInPlay(s, HAZARD_PLAYER, onSite(LONELY_MOUNTAIN)));
    expect(companyIdAt(elsewhere, RESOURCE_PLAYER)).toBeDefined();
    const swept = discardOrphanedSiteAttachedEvents(elsewhere);
    expect(swept.players[HAZARD_PLAYER].cardsInPlay.some(c => c.instanceId === KTAO_ID)).toBe(false);
  });
});
