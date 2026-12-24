/**
 * @module tw-190.test
 *
 * Card test: Align Palantír (tw-190)
 * Type: hero-resource-event (permanent)
 * Effects: 4 (play-target, duplication-limit, on-event bearer-company-moves, on-event host-item-stored)
 *
 * "Sage only. Playable on a Palantír with a sage in the company. Bearer
 *  now has the ability to use the Palantír. If the Palantír is stored,
 *  this card is stored too. Discard Align Palantír if the company
 *  carrying the Palantír moves. Cannot be duplicated on a given Palantír."
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2,
  Phase, CardStatus,
  SARUMAN, ARAGORN, LEGOLAS,
  PALANTIR_OF_ORTHANC,
  LORIEN, MORIA, MINAS_TIRITH,
  buildTestState, resetMint,
  viableActions, viableFor, dispatch, makePlayDeck,
  playPermanentEventAndResolve,
  findCharInstanceId, getCharacter, makeMHState, RESOURCE_PLAYER,
  makeShadowMHState, makeBodyCheckCombat, setCharStatus, companyIdAt,
  recomputeDerived, buildSitePhaseState,
} from '../test-helpers.js';
import type {
  PlayPermanentEventAction,
  ActivateGrantedAction,
  CardDefinitionId,
} from '../../index.js';
import type { StoreItemAction } from '../../types/actions-organization.js';
import type { CorruptionCheckAction } from '../../types/actions-universal.js';
import { ISENGARD } from '../../index.js';

const ALIGN_PALANTIR = 'tw-190' as CardDefinitionId;
const BILBO = 'tw-131' as CardDefinitionId; // hobbit scout/sage
const PALANTIR_OF_MINAS_TIRITH = 'tw-299' as CardDefinitionId;
const MINAS_TIRITH_HERO = 'tw-412' as CardDefinitionId;
const PALANTIR_OF_ANNUMINAS = 'tw-297' as CardDefinitionId;

describe('Align Palantír (tw-190)', () => {
  beforeEach(() => resetMint());

  // ── Card definition ──


  // ── Effect 1: play-target (sage + palantír required) ──

  test('playable on character bearing Palantír when sage is in company', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: SARUMAN, items: [PALANTIR_OF_ORTHANC] }] }],
          hand: [ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions.length).toBe(1);
    const action = actions[0].action as PlayPermanentEventAction;
    expect(action.targetCharacterId).toBeDefined();
  });

  test('playable during the site phase on a sage bearing Palantír of Minas Tirith (bug mxy49zzw-fvsk28)', () => {
    // Bilbo plays Palantír of Minas Tirith at Minas Tirith, then Align
    // Palantír from hand in the same site phase (rule 2.1.1). The site-phase
    // emitter previously omitted target.itemKeywords and company.skills from
    // the play-target filter context, so the card was never offered.
    const base = buildSitePhaseState({
      site: MINAS_TIRITH_HERO,
      characters: [{ defId: BILBO, items: [PALANTIR_OF_MINAS_TIRITH] }],
      hand: [ALIGN_PALANTIR],
    });
    const state = { ...base, phaseState: { ...base.phaseState, resourcePlayed: true } } as typeof base;
    const bilboId = findCharInstanceId(state, RESOURCE_PLAYER, BILBO);

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as PlayPermanentEventAction).targetCharacterId).toBe(bilboId);
  });

  test('a sage bearing two Palantíri chooses which one to align, and each needs its own copy (bug my0hlh55-b8wcjb)', () => {
    // Bilbo bears both Palantír of Annúminas and Palantír of Minas Tirith.
    // Align Palantír is played on a Palantír, not on the character: the
    // play offers one choice per Palantír, grants use of the chosen one
    // only, and leaves the other open for a second Align Palantír.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: BILBO, items: [PALANTIR_OF_ANNUMINAS, PALANTIR_OF_MINAS_TIRITH] }] }],
          hand: [ALIGN_PALANTIR, ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });
    const bilboId = findCharInstanceId(state, RESOURCE_PLAYER, BILBO);
    const bilbo = state.players[RESOURCE_PLAYER].characters[bilboId];
    const annuminasId = bilbo.items.find(i => i.definitionId === PALANTIR_OF_ANNUMINAS)!.instanceId;
    const minasTirithId = bilbo.items.find(i => i.definitionId === PALANTIR_OF_MINAS_TIRITH)!.instanceId;
    const [firstAlign, secondAlign] = state.players[RESOURCE_PLAYER].hand;

    const firstPlays = viableActions(state, PLAYER_1, 'play-permanent-event')
      .map(ea => ea.action as PlayPermanentEventAction)
      .filter(a => a.cardInstanceId === firstAlign.instanceId);
    expect(firstPlays.map(a => a.targetItemInstanceId).sort()).toEqual([annuminasId, minasTirithId].sort());
    expect(firstPlays.every(a => a.targetCharacterId === bilboId)).toBe(true);

    const after = playPermanentEventAndResolve(state, PLAYER_1, firstAlign.instanceId, bilboId, { targetItemInstanceId: minasTirithId });
    const aligned = after.players[RESOURCE_PLAYER].characters[bilboId].items.find(i => i.instanceId === firstAlign.instanceId);
    expect(aligned?.hostItemInstanceId).toBe(minasTirithId);

    // Only the aligned Palantír is usable.
    const granted = viableActions(after, PLAYER_1, 'activate-granted-action')
      .map(ea => ea.action as ActivateGrantedAction);
    expect(granted.some(a => a.sourceCardId === minasTirithId)).toBe(true);
    expect(granted.some(a => a.sourceCardId === annuminasId)).toBe(false);

    // The second copy may still be played — on the other Palantír only.
    const secondPlays = viableActions(after, PLAYER_1, 'play-permanent-event')
      .map(ea => ea.action as PlayPermanentEventAction)
      .filter(a => a.cardInstanceId === secondAlign.instanceId);
    expect(secondPlays.map(a => a.targetItemInstanceId)).toEqual([annuminasId]);
  });

  test('NOT playable during the site phase when the company has no sage', () => {
    const state = buildSitePhaseState({
      site: MINAS_TIRITH_HERO,
      characters: [{ defId: ARAGORN, items: [PALANTIR_OF_MINAS_TIRITH] }],
      hand: [ALIGN_PALANTIR],
    });
    expect(viableActions(state, PLAYER_1, 'play-permanent-event')).toHaveLength(0);
  });

  test('NOT playable when no Palantír item on character', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [SARUMAN] }],
          hand: [ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions.length).toBe(0);
  });

  test('NOT playable when no sage in company', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: ARAGORN, items: [PALANTIR_OF_ORTHANC] }] }],
          hand: [ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions.length).toBe(0);
  });

  test('reducer places Align Palantír into character items on resolution', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: SARUMAN, items: [PALANTIR_OF_ORTHANC] }] }],
          hand: [ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    const action = actions[0].action as PlayPermanentEventAction;
    const charId = action.targetCharacterId!;

    const after = playPermanentEventAndResolve(state, PLAYER_1, action.cardInstanceId, charId);

    // Card should be in character's items
    const char = after.players[0].characters[charId];
    expect(char).toBeDefined();
    const alignItem = char.items.find(i => i.definitionId === ALIGN_PALANTIR);
    expect(alignItem).toBeDefined();

    // Card should NOT be in hand
    expect(after.players[0].hand.some(c => c.definitionId === ALIGN_PALANTIR)).toBe(false);
  });

  // ── Effect 2: duplication-limit (per character, max 1) ──

  test('cannot play a second Align Palantír on the same character', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: SARUMAN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [ALIGN_PALANTIR],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'play-permanent-event');
    expect(actions.length).toBe(0);
  });

  // ── Bearer enables Palantír use ──

  test('Align Palantír enables palantir-fetch-discard for non-sage characters', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: ARAGORN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
          discardPile: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const palantirActions = actions.filter(ea =>
      (ea.action as ActivateGrantedAction).actionId === 'palantir-fetch-discard',
    );
    expect(palantirActions.length).toBe(1);
  });

  test('without Align Palantír, non-sage cannot use Palantír', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{ defId: ARAGORN, items: [PALANTIR_OF_ORTHANC] }],
          }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
          discardPile: [MORIA],
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [LORIEN] },
      ],
    });

    const actions = viableActions(state, PLAYER_1, 'activate-granted-action');
    const palantirActions = actions.filter(ea =>
      (ea.action as ActivateGrantedAction).actionId === 'palantir-fetch-discard',
    );
    expect(palantirActions.length).toBe(0);
  });

  // ── Effect 3: on-event bearer-company-moves → discard-self ──

  test('Align Palantír is discarded when its company moves', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: SARUMAN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [],
          siteDeck: [ISENGARD],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    // Set up destination site
    const destCard = base.players[0].siteDeck[0];
    const withDest = {
      ...base,
      players: [
        {
          ...base.players[0],
          companies: [{
            ...base.players[0].companies[0],
            destinationSite: { instanceId: destCard.instanceId, definitionId: destCard.definitionId, status: CardStatus.Untapped },
          }],
        },
        base.players[1],
      ] as typeof base.players,
    };

    const mhState = makeMHState({ activeCompanyIndex: 0 });
    const stateAtMH = { ...withDest, phaseState: mhState };

    // Verify Align Palantír is currently on the character
    const sarumanId = findCharInstanceId(stateAtMH, RESOURCE_PLAYER, SARUMAN);
    const charBefore = getCharacter(stateAtMH, RESOURCE_PLAYER, SARUMAN);
    expect(charBefore.items.some(i => i.definitionId === ALIGN_PALANTIR)).toBe(true);

    // Both players pass → M/H completes, company moves
    const afterResourcePass = dispatch(stateAtMH, { type: 'pass', player: PLAYER_1 });
    const afterHazardPass = dispatch(afterResourcePass, { type: 'pass', player: PLAYER_2 });

    // Align Palantír should be discarded from character's items
    const charAfter = afterHazardPass.players[0].characters[sarumanId];
    expect(charAfter.items.some(i => i.definitionId === ALIGN_PALANTIR)).toBe(false);

    // Align Palantír should be in discard pile
    expect(afterHazardPass.players[0].discardPile.some(c => c.definitionId === ALIGN_PALANTIR)).toBe(true);

    // Palantír of Orthanc should still be on the character
    expect(charAfter.items.some(i => i.definitionId === PALANTIR_OF_ORTHANC)).toBe(true);
  });

  test('Align Palantír NOT discarded when company stays (no destination)', () => {
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: SARUMAN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [],
          siteDeck: [ISENGARD],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    // No destination set — company is staying
    const mhState = makeMHState({ activeCompanyIndex: 0 });
    const stateAtMH = { ...base, phaseState: mhState };

    const afterResourcePass = dispatch(stateAtMH, { type: 'pass', player: PLAYER_1 });
    const afterHazardPass = dispatch(afterResourcePass, { type: 'pass', player: PLAYER_2 });

    // Align Palantír should still be on the character
    const sarumanId = findCharInstanceId(stateAtMH, RESOURCE_PLAYER, SARUMAN);
    const charAfter = afterHazardPass.players[0].characters[sarumanId];
    expect(charAfter.items.some(i => i.definitionId === ALIGN_PALANTIR)).toBe(true);
  });

  // ── Effect 4: on-event host-item-stored (CRF 22: "If the Palantír is stored, this card is stored too") ──

  test('Align Palantír is stored alongside its Palantír when the Palantír is stored at a Haven', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: SARUMAN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    const sarumanId = findCharInstanceId(state, RESOURCE_PLAYER, SARUMAN);
    const charBefore = getCharacter(state, RESOURCE_PLAYER, SARUMAN);
    const palantirInstId = charBefore.items.find(i => i.definitionId === PALANTIR_OF_ORTHANC)!.instanceId;

    const stores = viableFor(state, PLAYER_1)
      .filter(a => a.action.type === 'store-item') as { action: StoreItemAction }[];
    const storeAction = stores.find(a => a.action.itemInstanceId === palantirInstId);
    expect(storeAction).toBeDefined();

    const after = dispatch(state, storeAction!.action);

    // Both the Palantír and Align Palantír leave the bearer's items.
    const charAfter = after.players[0].characters[sarumanId];
    expect(charAfter.items.some(i => i.definitionId === PALANTIR_OF_ORTHANC)).toBe(false);
    expect(charAfter.items.some(i => i.definitionId === ALIGN_PALANTIR)).toBe(false);

    // Align Palantír is not lost — it lands in the marshalling point (kill) pile too.
    expect(after.players[0].killPile.some(c => c.definitionId === PALANTIR_OF_ORTHANC)).toBe(true);
    expect(after.players[0].killPile.some(c => c.definitionId === ALIGN_PALANTIR)).toBe(true);

    // Stored Align Palantír scores its printed 2 misc marshalling points
    // (CRF 22: "If the Palantir is stored, this card is stored too") via its
    // `mp-in-pile` effect, same as the Palantír itself scores item MP.
    const recomputed = recomputeDerived(after);
    expect(recomputed.players[0].marshallingPoints.misc).toBe(2);
  });

  // ── CoE 7.1: corruption check when storing must count Align Palantír's own CP too ──

  test('corruption check for storing the Palantír counts Align Palantír\'s corruption points too', () => {
    // Palantír of Orthanc (2 CP) + Align Palantír (2 CP) stored together must
    // produce a corruption check against 4 CP, not just the Palantír's own 2 —
    // CoE 7.1's "corruption point total" sums every card the bearer controls,
    // and Align Palantír leaves with it (CRF 22: "If the Palantír is stored,
    // this card is stored too").
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [{
              defId: SARUMAN,
              items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR],
            }],
          }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    const charBefore = getCharacter(state, RESOURCE_PLAYER, SARUMAN);
    const palantirInstId = charBefore.items.find(i => i.definitionId === PALANTIR_OF_ORTHANC)!.instanceId;

    const stores = viableFor(state, PLAYER_1)
      .filter(a => a.action.type === 'store-item') as { action: StoreItemAction }[];
    const storeAction = stores.find(a => a.action.itemInstanceId === palantirInstId);
    expect(storeAction).toBeDefined();

    const after = dispatch(state, storeAction!.action);

    const checks = viableActions(after, PLAYER_1, 'corruption-check')
      .map(ea => ea.action as CorruptionCheckAction);
    expect(checks.length).toBe(1);
    expect(checks[0].corruptionPoints).toBe(4);
  });

  // ── Bearer's corruption point total includes Align Palantír's CP ──

  test('bearer\'s effective corruption points include Align Palantír\'s 2 CP', () => {
    // Palantír of Orthanc (2 CP) + Align Palantír (2 CP) → 4 CP. Align
    // Palantír sits in the bearer's items list but is a permanent event, so
    // the item-only CP sum previously dropped it and showed only 2.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.Organization,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{ site: LORIEN, characters: [{ defId: SARUMAN, items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR] }] }],
          hand: [],
          siteDeck: [MORIA],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MINAS_TIRITH, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    expect(getCharacter(state, RESOURCE_PLAYER, SARUMAN).effectiveStats.corruptionPoints).toBe(4);
  });

  // ── CoE rule 3.I.2: elimination — only true items are salvageable ──

  test('Align Palantír is NOT salvageable when its bearer is eliminated — discarded immediately', () => {
    // Saruman bears Palantír of Orthanc + Align Palantír; Aragorn is an
    // unwounded companion. Saruman fails a body check and is eliminated.
    // Per CoE 3.I.2, only true items may be transferred to the unwounded
    // companion — Align Palantír (a permanent event, not an item) must be
    // discarded immediately along with any other non-item, non-follower cards.
    const state = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          companies: [{
            site: LORIEN,
            characters: [
              { defId: SARUMAN, items: [PALANTIR_OF_ORTHANC, ALIGN_PALANTIR] },
              ARAGORN,
            ],
          }],
          hand: [],
          siteDeck: [MINAS_TIRITH],
          playDeck: makePlayDeck(),
        },
        { id: PLAYER_2, companies: [{ site: MORIA, characters: [LEGOLAS] }], hand: [], siteDeck: [MORIA] },
      ],
    });

    const sarumanId = findCharInstanceId(state, RESOURCE_PLAYER, SARUMAN);
    const companyId = companyIdAt(state, RESOURCE_PLAYER);

    const woundedState = setCharStatus(state, RESOURCE_PLAYER, SARUMAN, CardStatus.Inverted);
    const readyState = {
      ...woundedState,
      phaseState: makeShadowMHState(),
      combat: makeBodyCheckCombat({ companyId, characterId: sarumanId }),
      cheatRollTotal: 12,
    };
    const nextState = dispatch(readyState, { type: 'body-check-roll', player: PLAYER_2, need: 10, explanation: 'test' });

    // Only the Palantír itself is offered for salvage — Align Palantír is not.
    expect(nextState.combat).toBeDefined();
    expect(nextState.combat!.phase).toBe('item-salvage');
    expect(nextState.combat!.salvageItems).toHaveLength(1);
    expect(nextState.combat!.salvageItems![0].definitionId).toBe(PALANTIR_OF_ORTHANC);

    // Align Palantír already went to the discard pile, not the salvage pool.
    expect(nextState.players[RESOURCE_PLAYER].discardPile.some(c => c.definitionId === ALIGN_PALANTIR)).toBe(true);
  });
});
