/**
 * @module as-96.test
 *
 * Card test: Padding Feet (as-96)
 * Type: minion-resource-event (permanent), alignment: ringwraith, 3 MP (misc,
 * only once stored).
 *
 * Text:
 *   "Playable during the site phase on a lone scout minion (no other
 *    characters or allies in his company) at the same site as an opponent
 *    hero company containing a Hobbit. Also playable on a lone minion
 *    controlling Stinker (discard this card if Stinker leaves the company).
 *    If during a following site phase target character is at the same site as
 *    the Hobbit, tap this card (site must be entered). This card never
 *    untaps. If then during a following site phase, target character is at
 *    the same site as the Hobbit, invert this card (rotate it 180˚) (site must
 *    be entered). If inverted, this card may be stored at a Darkhaven
 *    [{DH}]—only if stored do you receive its marshalling points. Cannot be
 *    included in a Balrog's deck."
 *
 * Modeling:
 *  - `play-window` site + `play-target` character whose filter reads the NEW
 *    site-phase play-target context fields `company.characterCount`,
 *    `company.allyCount`, `company.allyNames` and
 *    `company.sameSiteOpponentHeroRaces` (`legal-actions/site.ts`): either a
 *    lone scout with no allies, or a lone character whose only ally is
 *    Stinker — in both cases at the same site (by name) as an opponent hero
 *    company containing a Hobbit.
 *  - NEW `discard-self-when-ally-leaves` (`allyName: "Stinker"`): the play
 *    resolution binds the card to the Stinker in the company
 *    (`ItemInPlay.boundToAllyInstanceId`); `sweepAllyBoundItems` discards it
 *    once that Stinker leaves the company.
 *  - NEW `progress-on-site-entry` (condition `site.opponentHeroRaces
 *    $includes hobbit`): when the bearer's company enters its site, the card
 *    advances untapped → tapped → inverted (`applySiteEntryProgress`).
 *  - `play-flag: no-auto-untap` — "This card never untaps".
 *  - `storable-at` (`siteTypes: ["haven"]`, `requiresInverted`, 3 MP) —
 *    `requiresInverted` is now honoured for character-borne cards too.
 *  - `deck-restriction` excluded from Balrog decks (rule 1.23, covered by
 *    `rule-1.23-balrog-banned-cards.test.ts`).
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, RESOURCE_PLAYER,
  CardStatus,
  resetMint,
  buildMinionSitePhaseState,
  buildTestState,
  attachAllyToChar,
  atSiteEnterOrSkip,
  viableActions, dispatch, resolveChain,
  getCharacter, setItemStatus,
  ARAGORN,
} from '../test-helpers.js';
import { Alignment, Phase, reduce } from '../../index.js';
import type { CardDefinitionId, GameState, PlayPermanentEventAction, StoreItemAction } from '../../index.js';

const PADDING_FEET = 'as-96' as CardDefinitionId;
const PERCHEN = 'as-4' as CardDefinitionId; // minion scout
const BURAT = 'as-1' as CardDefinitionId; // minion, not a scout
const STINKER = 'le-154' as CardDefinitionId;
const WAR_WOLF = 'le-157' as CardDefinitionId;
const FRODO = 'tw-152' as CardDefinitionId; // hero Hobbit
const MOUNT_GRAM_MINION = 'le-394' as CardDefinitionId; // no minion auto-attacks
const MOUNT_GRAM_HERO = 'tw-415' as CardDefinitionId;
const DOL_GULDUR = 'le-367' as CardDefinitionId; // Darkhaven

const heroWithHobbit = { alignment: Alignment.Wizard, site: MOUNT_GRAM_HERO, characters: [FRODO] };

const paddingFeetOn = (state: GameState, charDef: CardDefinitionId) =>
  getCharacter(state, RESOURCE_PLAYER, charDef).items.find(i => i.definitionId === PADDING_FEET);

describe('Padding Feet (as-96)', () => {
  beforeEach(() => resetMint());

  // ── Playability ───────────────────────────────────────────────────────────

  test('playable on a lone scout at the same site as an opponent hero company with a Hobbit', () => {
    const state = buildMinionSitePhaseState({
      characters: [PERCHEN], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const plays = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(plays).toHaveLength(1);
    const after = resolveChain(dispatch(state, plays[0].action));
    const card = paddingFeetOn(after, PERCHEN);
    expect(card?.status).toBe(CardStatus.Untapped);
    expect(card?.boundToAllyInstanceId).toBeUndefined();
    // No marshalling points until stored.
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
  });

  test('not playable when the opponent company at the site has no Hobbit', () => {
    const state = buildMinionSitePhaseState({
      characters: [PERCHEN], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET],
      opponent: { alignment: Alignment.Wizard, site: MOUNT_GRAM_HERO, characters: [ARAGORN] },
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not playable when the Hobbit company is at a different site', () => {
    const state = buildMinionSitePhaseState({
      characters: [PERCHEN], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET],
      opponent: { alignment: Alignment.Wizard, site: 'tw-421' as CardDefinitionId, characters: [FRODO] },
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not playable on a non-scout without Stinker', () => {
    const state = buildMinionSitePhaseState({
      characters: [BURAT], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not playable on a scout who is not alone (another character in the company)', () => {
    const state = buildMinionSitePhaseState({
      characters: [PERCHEN, BURAT], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not playable on a scout with an ally in his company', () => {
    const base = buildMinionSitePhaseState({
      characters: [PERCHEN], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const state = attachAllyToChar(base, RESOURCE_PLAYER, PERCHEN, WAR_WOLF);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('not playable during the organization phase', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: MOUNT_GRAM_MINION, characters: [PERCHEN] }], hand: [PADDING_FEET], siteDeck: [DOL_GULDUR] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MOUNT_GRAM_HERO, characters: [FRODO] }], hand: [], siteDeck: [] },
      ],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  // ── Stinker mode ──────────────────────────────────────────────────────────

  test('playable on a lone non-scout minion controlling Stinker, and bound to Stinker', () => {
    const base = buildMinionSitePhaseState({
      characters: [BURAT], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const state = attachAllyToChar(base, RESOURCE_PLAYER, BURAT, STINKER);
    const plays = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(plays).toHaveLength(1);
    const after = resolveChain(dispatch(state, plays[0].action));
    const stinker = getCharacter(after, RESOURCE_PLAYER, BURAT).allies.find(a => a.definitionId === STINKER)!;
    expect(paddingFeetOn(after, BURAT)?.boundToAllyInstanceId).toBe(stinker.instanceId);
  });

  test('not playable on a minion controlling Stinker plus another ally', () => {
    const base = buildMinionSitePhaseState({
      characters: [BURAT], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const state = attachAllyToChar(attachAllyToChar(base, RESOURCE_PLAYER, BURAT, STINKER), RESOURCE_PLAYER, BURAT, WAR_WOLF);
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('discarded when Stinker leaves the company', () => {
    const base = buildMinionSitePhaseState({
      characters: [BURAT], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const state = attachAllyToChar(base, RESOURCE_PLAYER, BURAT, STINKER);
    const play = viableActions(state, PLAYER_1, 'play-permanent-event')[0].action as PlayPermanentEventAction;
    const played = resolveChain(dispatch(state, play));
    expect(paddingFeetOn(played, BURAT)).toBeDefined();

    // Stinker leaves (moved to the discard pile by some effect); any reducer
    // step runs the sweep.
    const p = played.players[RESOURCE_PLAYER];
    const burat = getCharacter(played, RESOURCE_PLAYER, BURAT);
    const stinker = burat.allies.find(a => a.definitionId === STINKER)!;
    const withoutStinker: GameState = {
      ...played,
      players: [
        {
          ...p,
          characters: { ...p.characters, [burat.instanceId as string]: { ...burat, allies: [] } },
          discardPile: [...p.discardPile, { instanceId: stinker.instanceId, definitionId: stinker.definitionId }],
        },
        played.players[1],
      ] as unknown as GameState['players'],
    };
    const after = dispatch(withoutStinker, { type: 'pass', player: PLAYER_1 });
    expect(paddingFeetOn(after, BURAT)).toBeUndefined();
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === play.cardInstanceId)).toBe(true);
  });

  test('a copy played on a lone scout (no Stinker) is never discarded for lacking Stinker', () => {
    const state = buildMinionSitePhaseState({
      characters: [PERCHEN], site: MOUNT_GRAM_MINION, hand: [PADDING_FEET], opponent: heroWithHobbit,
    });
    const played = resolveChain(dispatch(state, viableActions(state, PLAYER_1, 'play-permanent-event')[0].action));
    const after = dispatch(played, { type: 'pass', player: PLAYER_1 });
    expect(paddingFeetOn(after, PERCHEN)).toBeDefined();
  });

  // ── Tap / invert on following site phases ─────────────────────────────────

  test('entering the site with the Hobbit present taps the card, and a later entry inverts it', () => {
    let state = buildMinionSitePhaseState({
      characters: [{ defId: PERCHEN, items: [PADDING_FEET] }], site: MOUNT_GRAM_MINION, opponent: heroWithHobbit,
    });
    const companyId = state.players[RESOURCE_PLAYER].companies[0].id;
    state = atSiteEnterOrSkip(state);
    const tapped = dispatch(state, { type: 'enter-site', player: PLAYER_1, companyId });
    expect(paddingFeetOn(tapped, PERCHEN)?.status).toBe(CardStatus.Tapped);

    // Further actions within the same site phase do not advance it again.
    const sameSitePhase = dispatch(tapped, { type: 'pass', player: PLAYER_1 });
    expect(paddingFeetOn(sameSitePhase, PERCHEN)?.status).toBe(CardStatus.Tapped);

    // A following site phase: enter again → inverted.
    const nextPhase = atSiteEnterOrSkip(tapped);
    const inverted = dispatch(nextPhase, { type: 'enter-site', player: PLAYER_1, companyId });
    expect(paddingFeetOn(inverted, PERCHEN)?.status).toBe(CardStatus.Inverted);
  });

  test('entering a site without the Hobbit present does not tap the card', () => {
    let state = buildMinionSitePhaseState({
      characters: [{ defId: PERCHEN, items: [PADDING_FEET] }], site: MOUNT_GRAM_MINION,
      opponent: { alignment: Alignment.Wizard, site: MOUNT_GRAM_HERO, characters: [ARAGORN] },
    });
    const companyId = state.players[RESOURCE_PLAYER].companies[0].id;
    state = atSiteEnterOrSkip(state);
    const after = dispatch(state, { type: 'enter-site', player: PLAYER_1, companyId });
    expect(paddingFeetOn(after, PERCHEN)?.status).toBe(CardStatus.Untapped);
  });

  test('not entering the site (doing nothing) does not tap the card', () => {
    let state = buildMinionSitePhaseState({
      characters: [{ defId: PERCHEN, items: [PADDING_FEET] }], site: MOUNT_GRAM_MINION, opponent: heroWithHobbit,
    });
    state = atSiteEnterOrSkip(state);
    const after = dispatch(state, { type: 'pass', player: PLAYER_1 });
    expect(paddingFeetOn(after, PERCHEN)?.status).toBe(CardStatus.Untapped);
  });

  test('never untaps during the untap phase', () => {
    let state = buildTestState({
      activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true,
      players: [
        { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [{ defId: PERCHEN, items: [PADDING_FEET] }] }], hand: [], siteDeck: [] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MOUNT_GRAM_HERO, characters: [FRODO] }], hand: [], siteDeck: [] },
      ],
    });
    state = setItemStatus(state, RESOURCE_PLAYER, PERCHEN, PADDING_FEET, CardStatus.Tapped);
    const inUntap = {
      ...state,
      phaseState: {
        phase: Phase.Untap,
        untapped: false,
        hazardSideboardDestination: null,
        hazardSideboardFetched: 0,
        hazardSideboardAccessed: false,
        resourcePlayerPassed: false,
        hazardPlayerPassed: false,
      } as typeof state.phaseState,
    };
    const after = dispatch(inUntap, { type: 'untap', player: PLAYER_1 });
    expect(paddingFeetOn(after, PERCHEN)?.status).toBe(CardStatus.Tapped);
  });

  // ── Storage at a Darkhaven ────────────────────────────────────────────────

  const atDarkhaven = (status: CardStatus) => setItemStatus(buildTestState({
    activePlayer: PLAYER_1, phase: Phase.Organization, recompute: true,
    players: [
      { id: PLAYER_1, alignment: Alignment.Ringwraith, companies: [{ site: DOL_GULDUR, characters: [{ defId: PERCHEN, items: [PADDING_FEET] }] }], hand: [], siteDeck: [] },
      { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: MOUNT_GRAM_HERO, characters: [FRODO] }], hand: [], siteDeck: [] },
    ],
  }), RESOURCE_PLAYER, PERCHEN, PADDING_FEET, status);

  test('an inverted copy may be stored at a Darkhaven for 3 marshalling points', () => {
    const state = atDarkhaven(CardStatus.Inverted);
    expect(state.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(0);
    const stores = viableActions(state, PLAYER_1, 'store-item')
      .filter(a => (a.action as StoreItemAction).itemInstanceId === paddingFeetOn(state, PERCHEN)!.instanceId);
    expect(stores).toHaveLength(1);
    const after = dispatch(state, stores[0].action);
    expect(paddingFeetOn(after, PERCHEN)).toBeUndefined();
    expect(after.players[RESOURCE_PLAYER].marshallingPoints.misc).toBe(3);
  });

  test('a tapped (not yet inverted) copy cannot be stored', () => {
    const state = atDarkhaven(CardStatus.Tapped);
    const cardId = paddingFeetOn(state, PERCHEN)!.instanceId;
    expect(viableActions(state, PLAYER_1, 'store-item')
      .filter(a => (a.action as StoreItemAction).itemInstanceId === cardId)).toHaveLength(0);
    const charId = getCharacter(state, RESOURCE_PLAYER, PERCHEN).instanceId;
    const result = reduce(state, { type: 'store-item', player: PLAYER_1, itemInstanceId: cardId, characterId: charId });
    expect(result.error).toMatch(/must be inverted/);
  });
});
