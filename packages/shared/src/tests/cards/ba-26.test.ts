/**
 * @module ba-26.test
 *
 * Card test: Unabated in Malice (ba-26)
 * Type: hazard-event (short), non-unique
 *
 * Card text:
 *   "Playable on an automatic-attack or an attack from Shelob; does not
 *    count against the hazard limit. The attack receives +1 strike, +1
 *    prowess, and -2 body. The first attempt to cancel this attack instead
 *    cancels the effects of this card. Cannot be duplicated on a given
 *    attack."
 *
 * Effects:
 *   1. play-flag: no-hazard-limit — the buff never consumes a hazard slot
 *      (combat modify-attack plays are outside the M/H hazard-limit path).
 *   2. modify-attack (fromHand, player "attacker") — +1 strike, +1 prowess,
 *      -2 body; gated `when` = attack is automatic OR the attacker is Shelob;
 *      `firstCancelRemovesEffect: true` grants cancel protection.
 *   3. duplication-limit — scope "attack", max 1.
 *
 * Engine support:
 * | # | Rule                                               | Status      | Notes                                           |
 * |---|----------------------------------------------------|-------------|-------------------------------------------------|
 * | 1 | Playable on an automatic-attack                    | IMPLEMENTED | `attack.automatic` in from-hand `when` context  |
 * | 2 | Playable on an attack from Shelob                  | IMPLEMENTED | `enemy.name === "Shelob"` in `when` context     |
 * | 3 | Not playable on an ordinary creature attack        | IMPLEMENTED | `when` fails → action suppressed                |
 * | 4 | Attacker-only (defender cannot play)               | IMPLEMENTED | `player: "attacker"` gate                       |
 * | 5 | +1 strike / +1 prowess / -2 body                   | IMPLEMENTED | from-hand `strikesModifier`/prowess/body        |
 * | 6 | Does not count against the hazard limit            | IMPLEMENTED | combat modify-attack bypasses the limit path    |
 * | 7 | First cancel strips the buff, attack continues     | IMPLEMENTED | `cancelProtection` + `resolveCancelAttackEntry` |
 * | 8 | A later cancel then ends the attack normally       | IMPLEMENTED | protection consumed after the first attempt     |
 * | 9 | Cannot be duplicated on a given attack             | IMPLEMENTED | `duplication-limit` scope `attack`              |
 * | 10| Playable openly in M/H onto a moving company's     | IMPLEMENTED | `pending-attack-modifier` constraint (rule      |
 * |   | destination automatic-attack (rule 9.3.2.3)        |             | 9.3.2.3); consumed at auto-attack initiation    |
 * | 11| Duplicated (without being consumed) by Tidings of  | IMPLEMENTED | `duplicatePendingAttackModifier` in             |
 * |   | Bold Spies (CRF Digest #61/#103)                   |             | manifestations.ts, wired into chain-reducer.ts  |
 * | 12| Revealable on-guard at site entry (rule 2.V.i)     | IMPLEMENTED | reveal installs `pending-attack-modifier`       |
 *
 * Playable: YES.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  buildTestState, resetMint, Phase,
  viableActions, dispatch, nonViableOfType,
  makeCancelWindowCombat, makeMHState, placeOnGuard,
  buildHazardMovingState, buildHazardCompanyMHState, buildSitePhaseState, setupAutoAttackStep, playHazardAndResolve,
  PLAYER_1, PLAYER_2,
  ARAGORN, LEGOLAS,
  ORC_PATROL,
  MORIA, LORIEN, RIVENDELL, MINAS_TIRITH,
  RESOURCE_PLAYER, HAZARD_PLAYER,
} from '../test-helpers.js';
import { Alignment, Race, computeLegalActions, RegionType, SiteType } from '../../index.js';
import { resolveCancelAttackEntry } from '../../engine/combat-cancel.js';
import { addConstraint } from '../../engine/pending.js';
import type { CardDefinitionId, GameState, ModifyAttackAction, CardInstanceId, RevealOnGuardAction } from '../../index.js';

const UNABATED_IN_MALICE = 'ba-26' as CardDefinitionId;
const TIDINGS_OF_BOLD_SPIES = 'le-143' as CardDefinitionId;
const SHELOB = 'tw-86' as CardDefinitionId; // unique Spider, race "spider"

/** Base two-Wizard state with the hazard player (PLAYER_2) holding the given hand. */
function baseWithHazardHand(hand: CardDefinitionId[], resourceHand: CardDefinitionId[] = []): GameState {
  return buildTestState({
    activePlayer: PLAYER_1,
    phase: Phase.MovementHazard,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: Alignment.Wizard,
        companies: [{ site: MORIA, characters: [ARAGORN] }],
        hand: resourceHand,
        siteDeck: [MINAS_TIRITH],
      },
      {
        id: PLAYER_2,
        alignment: Alignment.Wizard,
        companies: [{ site: LORIEN, characters: [LEGOLAS] }],
        hand,
        siteDeck: [RIVENDELL],
      },
    ],
  });
}

describe('Unabated in Malice (ba-26)', () => {
  beforeEach(() => resetMint());

  // ─── Playability gate ───────────────────────────────────────────────────

  test('attacker can play it on a site automatic-attack', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });

    const actions = viableActions(combat, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
    const act = actions[0].action as ModifyAttackAction;
    expect(act.player).toBe(PLAYER_2);
    expect(act.cardInstanceId).toBe(combat.players[HAZARD_PLAYER].hand[0].instanceId);
  });

  test('attacker can reveal it from on-guard on a site automatic-attack', () => {
    // Regression (game mrahfk9s-eaeybx, seq 76): the hazard player placed
    // Unabated in Malice on-guard, but was never offered any chance to reveal
    // it when the company faced the site's automatic-attack. An on-guard hazard
    // event that affects the automatic-attack must be revealable on it
    // (rule 2.V.i), reusing the same from-hand modify-attack machinery.
    const base = baseWithHazardHand([]); // ba-26 not in hand — it is on-guard
    const combat0 = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });
    // Hazard player (PLAYER_2, the attacker) placed ba-26 on-guard on the
    // defending (PLAYER_1) company during the M/H phase.
    const { state: placed, ogCard } = placeOnGuard(combat0, RESOURCE_PLAYER, 0, UNABATED_IN_MALICE);
    const combat: GameState = { ...placed, combat: { ...placed.combat!, creatureBody: 9 } };

    // The attacker is offered the on-guard card as a modify-attack (reveal).
    const actions = viableActions(combat, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as ModifyAttackAction).cardInstanceId).toBe(ogCard.instanceId);

    // The defender is NOT offered it (attacker-only, and on-guard is the
    // hazard player's card).
    expect(viableActions(combat, PLAYER_1, 'modify-attack')).toHaveLength(0);

    // Revealing it applies +1 strike, +1 prowess, -2 body, removes it from the
    // on-guard zone, and discards it to the attacker's pile.
    const after = dispatch(combat, actions[0].action);
    expect(after.combat!.strikesTotal).toBe(2);
    expect(after.combat!.strikeProwess).toBe(13);
    expect(after.combat!.creatureBody).toBe(7);
    expect(after.players[RESOURCE_PLAYER].companies[0].onGuardCards).toHaveLength(0);
    expect(
      after.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === UNABATED_IN_MALICE),
    ).toBe(true);
    expect(after.combat!.cancelProtection).toBeDefined();
  });

  test('regression (game mv7t4jdd-mr0z3h, seq 66): revealable on-guard at site entry, before the automatic-attack can be canceled (rule 2.V.i)', () => {
    // Bug report: Unabated in Malice was placed on-guard, but at the
    // reveal-on-guard-attacks step the hazard player was not offered to reveal
    // it. The defender then canceled the automatic-attack outright (Many Turns
    // and Doublings) — had the card been revealed at site entry, its "first
    // attempt to cancel" clause would have absorbed that cancel instead.
    const site = buildSitePhaseState({ site: MORIA });
    const atReveal: GameState = {
      ...site,
      phaseState: { ...(site.phaseState), step: 'reveal-on-guard-attacks', siteEntered: false },
    };
    const { state, ogCard } = placeOnGuard(atReveal, RESOURCE_PLAYER, 0, UNABATED_IN_MALICE);

    const reveals = viableActions(state, PLAYER_2, 'reveal-on-guard');
    expect(reveals).toHaveLength(1);
    expect((reveals[0].action as RevealOnGuardAction).cardInstanceId).toBe(ogCard.instanceId);

    // Revealing it discards the card and arms a pending modifier for the
    // site's first automatic-attack.
    const revealed = dispatch(state, reveals[0].action);
    expect(revealed.players[RESOURCE_PLAYER].companies[0].onGuardCards).toHaveLength(0);
    expect(revealed.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === UNABATED_IN_MALICE)).toBe(true);
    expect(revealed.activeConstraints.some(c => c.kind.type === 'pending-attack-modifier')).toBe(true);

    // The automatic-attack (Moria: Orcs, 4 strikes / 7 prowess) carries the
    // buff and cancel protection from the moment it is initiated.
    let next = dispatch(revealed, { type: 'pass', player: PLAYER_2 });
    if (next.combat === null) next = dispatch(next, { type: 'pass', player: PLAYER_1 });
    expect(next.combat).not.toBeNull();
    expect(next.combat!.strikesTotal).toBe(5);
    expect(next.combat!.strikeProwess).toBe(8);
    expect(next.combat!.cancelProtection).toBeDefined();
  });

  test('NOT playable as an open hazard when the company has no declared destination', () => {
    // With no `destinationSite` on the company at all (the synthetic state
    // below never calls select-company/declare-path), there is no site for
    // Unabated in Malice to target under rule 9.3.2.3 — it must be played on
    // a live attack (via the combat modify-attack action) or placed on-guard.
    // See the "playable openly in M/H onto a moving company's destination
    // automatic-attack" tests below for the case where a destination *is*
    // declared and does carry an automatic-attack.
    const base = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.MovementHazard,
      players: [
        { id: PLAYER_1, alignment: Alignment.Wizard, companies: [{ site: RIVENDELL, characters: [ARAGORN] }], hand: [], siteDeck: [MORIA] },
        { id: PLAYER_2, alignment: Alignment.Wizard, companies: [{ site: LORIEN, characters: [LEGOLAS] }], hand: [UNABATED_IN_MALICE], siteDeck: [MINAS_TIRITH] },
      ],
    });
    const state: GameState = {
      ...base,
      phaseState: makeMHState({
        resolvedSitePath: [RegionType.Wilderness],
        destinationSiteType: SiteType.RuinsAndLairs,
      }),
    };
    const ba26Inst = state.players[HAZARD_PLAYER].hand[0].instanceId;

    // No viable open play-hazard is offered for Unabated in Malice.
    const viable = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === ba26Inst);
    expect(viable).toHaveLength(0);

    // It is explicitly gated non-viable (not merely absent from the list),
    // so the UI can explain why the open play is unavailable.
    const gated = nonViableOfType(computeLegalActions(state, PLAYER_2), 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === ba26Inst);
    expect(gated).toHaveLength(1);
  });

  test('playable openly in M/H onto a moving company\'s destination automatic-attack (rule 9.3.2.3)', () => {
    // Regression (bug report, game mu7hag2a-6wtkop, seq 277; CoE Rulings
    // Digest #61/#103): a hazard whose `modify-attack` gates on
    // `attack.automatic: true` may target an automatic-attack "at any time
    // while its site is in play" — not only once the attack is underway.
    // Moria has one automatic-attack (4 Orcs @ 7 prowess), so a company
    // moving there is a legal open-play target even with no live combat.
    const state = buildHazardMovingState(MORIA, 'Moria', [UNABATED_IN_MALICE]);
    const card = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === UNABATED_IN_MALICE)!;

    const viable = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === card.instanceId);
    expect(viable).toHaveLength(1);
  });

  test('playing it openly in M/H does not count against the hazard limit', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [UNABATED_IN_MALICE]);
    const card = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === UNABATED_IN_MALICE)!;
    const company = state.players[RESOURCE_PLAYER].companies[0];

    const after = playHazardAndResolve(state, PLAYER_2, card.instanceId, company.id);

    expect((after.phaseState as import('../../index.js').MovementHazardPhaseState).hazardsPlayedThisCompany).toBe(0);
    expect(after.players[HAZARD_PLAYER].hand).toHaveLength(0);
    expect(after.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === UNABATED_IN_MALICE)).toBe(true);
  });

  test('playing it openly in M/H installs a pending-attack-modifier constraint keyed to the destination site', () => {
    const state = buildHazardMovingState(MORIA, 'Moria', [UNABATED_IN_MALICE]);
    const card = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === UNABATED_IN_MALICE)!;
    const company = state.players[RESOURCE_PLAYER].companies[0];

    const after = playHazardAndResolve(state, PLAYER_2, card.instanceId, company.id);

    const pending = after.activeConstraints.find(c => c.kind.type === 'pending-attack-modifier');
    expect(pending).toBeDefined();
    if (pending?.kind.type !== 'pending-attack-modifier') throw new Error('unreachable');
    expect(pending.kind.strikesModifier).toBe(1);
    expect(pending.kind.prowessModifier).toBe(1);
    expect(pending.kind.bodyModifier).toBe(-2);
    expect(pending.kind.firstCancelRemovesEffect).toBe(true);
    expect(pending.kind.siteDefinitionId).toBe(MORIA);
    expect(pending.scope.kind).toBe('company-site-phase');
  });

  test('regression (game mxziko3c-8bkp4c, seq 513): playable openly in M/H onto a non-moving company\'s current-site automatic-attack', () => {
    // A company that stays at Moria (no destination declared) still faces
    // Moria's automatic-attack in its site phase, so the site is "in play"
    // for rule 9.3.2.3 and Unabated in Malice may target it.
    const state = buildHazardCompanyMHState({
      site: MORIA,
      characters: [ARAGORN],
      hazardHand: [UNABATED_IN_MALICE],
      phaseState: makeMHState({ hazardsPlayedThisCompany: 0, hazardLimitAtReveal: 4, destinationSiteName: 'Moria' }),
    });
    const card = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === UNABATED_IN_MALICE)!;
    const company = state.players[RESOURCE_PLAYER].companies[0];
    expect(company.destinationSite).toBeNull();

    const viable = viableActions(state, PLAYER_2, 'play-hazard')
      .filter(a => a.action.type === 'play-hazard' && a.action.cardInstanceId === card.instanceId);
    expect(viable).toHaveLength(1);

    const after = playHazardAndResolve(state, PLAYER_2, card.instanceId, company.id);
    const pending = after.activeConstraints.find(c => c.kind.type === 'pending-attack-modifier');
    if (pending?.kind.type !== 'pending-attack-modifier') throw new Error('expected a pending-attack-modifier');
    expect(pending.kind.siteDefinitionId).toBe(MORIA);
  });

  test('regression (game mx3azlk4-nwjkvo, seq 1358): not playable from hand on a site-phase automatic-attack (rule 3.i)', () => {
    // The hazard player played Unabated in Malice straight from hand on the
    // automatic-attack their opponent faced during the site phase. Per CoE
    // rule 3.i the hazard player may only take hazard actions before strike
    // assignment during a movement/hazard phase; in the site phase it can
    // only reach the automatic-attack as an on-guard reveal (rule 2.V.i).
    const siteState = buildSitePhaseState({ site: MORIA, opponentHand: [UNABATED_IN_MALICE] });
    const initiated = dispatch(setupAutoAttackStep(siteState), { type: 'pass', player: PLAYER_1 });

    expect(initiated.combat).not.toBeNull();
    expect(initiated.combat!.attackSource.type).toBe('automatic-attack');
    expect(initiated.combat!.phase).toBe('assign-strikes');
    expect(viableActions(initiated, PLAYER_2, 'modify-attack')).toHaveLength(0);
  });

  test('the site automatic-attack initiated afterward carries the buff and arms cancel protection', () => {
    // Install the pending modifier exactly as the M/H open play above does,
    // then verify the site phase's automatic-attack initiation consumes it.
    const siteState = buildSitePhaseState({ site: MORIA });
    const companyId = siteState.players[0].companies[0].id;
    const withPending = addConstraint(siteState, {
      source: 'ba26-src' as CardInstanceId,
      sourceDefinitionId: UNABATED_IN_MALICE,
      scope: { kind: 'company-site-phase', companyId },
      target: { kind: 'company', companyId },
      kind: { type: 'pending-attack-modifier', strikesModifier: 1, prowessModifier: 1, bodyModifier: -2, firstCancelRemovesEffect: true, siteDefinitionId: MORIA },
    });
    const initiated = dispatch(setupAutoAttackStep(withPending), { type: 'pass', player: PLAYER_1 });

    expect(initiated.combat).not.toBeNull();
    expect(initiated.combat!.strikesTotal).toBe(5);     // 4 + 1
    expect(initiated.combat!.strikeProwess).toBe(8);    // 7 + 1
    expect(initiated.combat!.cancelProtection).toBeDefined();
    expect(initiated.combat!.cancelProtection!.strikesModifier).toBe(1);
    expect(initiated.combat!.cancelProtection!.prowessModifier).toBe(1);
    expect(initiated.combat!.cancelProtection!.bodyModifier).toBe(-2);
    // The single-use constraint is consumed after the attack initiates.
    expect(initiated.activeConstraints.some(c => c.kind.type === 'pending-attack-modifier')).toBe(false);
  });

  test('regression (game mu85f4le-r74wq7, seq 240; CRF Digest #61/#103): Tidings of Bold Spies duplicates a pending Unabated in Malice, without consuming it', () => {
    // Bug report: the hazard player held Unabated in Malice while their
    // opponent's company moved toward Moria (an automatic-attack site), but
    // the open M/H play was never offered — forcing them to play Tidings of
    // Bold Spies first, which duplicated Moria's attack at its unboosted
    // stats (4 strikes / 7 prowess) instead of the CRF-mandated combo where
    // Unabated in Malice resolves on the automatic-attack *before* Tidings
    // duplicates it. Per CRF Digest #61/#103, the duplicate must carry
    // Unabated in Malice's buff, and the original constraint must survive so
    // it still applies to the real automatic-attack faced later.
    const state = buildHazardMovingState(MORIA, 'Moria', [UNABATED_IN_MALICE, TIDINGS_OF_BOLD_SPIES]);
    const company = state.players[RESOURCE_PLAYER].companies[0];
    const uim = state.players[HAZARD_PLAYER].hand.find(c => c.definitionId === UNABATED_IN_MALICE)!;
    const afterUiM = playHazardAndResolve(state, PLAYER_2, uim.instanceId, company.id);

    const tidings = afterUiM.players[HAZARD_PLAYER].hand.find(c => c.definitionId === TIDINGS_OF_BOLD_SPIES)!;
    const afterTidings = playHazardAndResolve(afterUiM, PLAYER_2, tidings.instanceId, company.id);

    // Moria's base auto-attack is 4 strikes / 7 prowess; Unabated in Malice's
    // +1 strike / +1 prowess / -2 body is duplicated onto the Tidings attack.
    expect(afterTidings.combat).not.toBeNull();
    expect(afterTidings.combat!.attackSource.type).toBe('tidings-attack');
    expect(afterTidings.combat!.strikesTotal).toBe(5);
    expect(afterTidings.combat!.strikeProwess).toBe(8);
    expect(afterTidings.combat!.cancelProtection).toBeDefined();
    expect(afterTidings.combat!.cancelProtection!.strikesModifier).toBe(1);
    expect(afterTidings.combat!.cancelProtection!.prowessModifier).toBe(1);
    expect(afterTidings.combat!.cancelProtection!.bodyModifier).toBe(-2);

    // The pending-attack-modifier constraint is NOT consumed by Tidings —
    // it still applies to the real automatic-attack faced later.
    expect(afterTidings.activeConstraints.some(c => c.kind.type === 'pending-attack-modifier')).toBe(true);
  });

  test('attacker can play it on an attack from Shelob', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      creatureDefId: SHELOB,
      creatureRace: Race.Spider,
      attackSourceType: 'creature',
      strikesTotal: 1,
      strikeProwess: 18,
    });

    const actions = viableActions(combat, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
  });

  test('attacker can play it on an on-guard-revealed Shelob attack (enemy.name gate)', () => {
    // Regression: buildPlayedModifyAttackContext resolved enemy.name only for
    // an in-play `creature` source, so a played modify-attack gated on
    // `enemy.name === "Shelob"` was never offered when Shelob attacked from
    // on-guard (attackSource type on-guard-creature). ba-26's `enemy.name`
    // branch of the `$or` gate must fire for an on-guard Shelob just as it
    // does for an in-play one.
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    // Place Shelob on-guard on the defending (PLAYER_1) company so its
    // instance resolves to the Shelob definition, then key the active attack
    // to that on-guard creature.
    const { state: placed, ogCard } = placeOnGuard(base, RESOURCE_PLAYER, 0, SHELOB, { revealed: true });
    const combat0 = makeCancelWindowCombat(placed, {
      creatureDefId: SHELOB,
      creatureRace: Race.Spider,
      attackSourceType: 'on-guard-creature',
      strikesTotal: 1,
      strikeProwess: 18,
    });
    const combat: GameState = {
      ...combat0,
      combat: { ...combat0.combat!, attackSource: { type: 'on-guard-creature', cardInstanceId: ogCard.instanceId } },
    };

    const actions = viableActions(combat, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
    expect((actions[0].action as ModifyAttackAction).cardInstanceId).toBe(combat.players[HAZARD_PLAYER].hand[0].instanceId);
  });

  test('NOT playable on an ordinary creature attack (not automatic, not Shelob)', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      creatureDefId: ORC_PATROL,
      creatureRace: Race.Orc,
      attackSourceType: 'creature',
      strikesTotal: 2,
      strikeProwess: 6,
    });

    const actions = viableActions(combat, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(0);
  });

  test('defender cannot play it (attacker-only effect)', () => {
    // ba-26 in the RESOURCE (defending) player's hand.
    const base = baseWithHazardHand([], [UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });

    const actions = viableActions(combat, PLAYER_1, 'modify-attack');
    expect(actions).toHaveLength(0);
  });

  test('does not count against the hazard limit (offered even at cap)', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });
    const atCap: GameState = {
      ...combat,
      phaseState: {
        ...(combat.phaseState as import('../../index.js').MovementHazardPhaseState),
        hazardsPlayedThisCompany: 5,
        hazardLimitAtReveal: 2,
      },
    };
    const actions = viableActions(atCap, PLAYER_2, 'modify-attack');
    expect(actions).toHaveLength(1);
  });

  // ─── The buff: +1 strike, +1 prowess, -2 body ───────────────────────────

  test('playing it adds +1 strike, +1 prowess, -2 body and discards the card', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat0 = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });
    // Give the attack a body value so the -2 body modifier is observable.
    const combat: GameState = { ...combat0, combat: { ...combat0.combat!, creatureBody: 9 } };

    const action = viableActions(combat, PLAYER_2, 'modify-attack')[0].action;
    const after = dispatch(combat, action);

    expect(after.combat).not.toBeNull();
    expect(after.combat!.strikesTotal).toBe(2);   // 1 + 1
    expect(after.combat!.strikeProwess).toBe(13);  // 12 + 1
    expect(after.combat!.creatureBody).toBe(7);    // 9 - 2
    expect(after.combat!.phase).toBe('assign-strikes');

    // Card moved from hand to hazard player's discard pile.
    expect(after.players[HAZARD_PLAYER].hand).toHaveLength(0);
    expect(
      after.players[HAZARD_PLAYER].discardPile.some(c => c.definitionId === UNABATED_IN_MALICE),
    ).toBe(true);

    // Cancel protection is now armed.
    expect(after.combat!.cancelProtection).toBeDefined();
    expect(after.combat!.cancelProtection!.strikesModifier).toBe(1);
    expect(after.combat!.cancelProtection!.prowessModifier).toBe(1);
    expect(after.combat!.cancelProtection!.bodyModifier).toBe(-2);
  });

  // ─── Duplication limit (scope: attack) ──────────────────────────────────

  test('cannot be duplicated on a given attack', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE, UNABATED_IN_MALICE]);
    const combat = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });

    // Both copies offered before either is played.
    expect(viableActions(combat, PLAYER_2, 'modify-attack')).toHaveLength(2);

    const first = viableActions(combat, PLAYER_2, 'modify-attack')[0].action;
    const after = dispatch(combat, first);

    // After one copy is played, the second copy is suppressed (attack-scoped
    // duplication limit reached).
    expect(after.players[HAZARD_PLAYER].hand).toHaveLength(1);
    expect(viableActions(after, PLAYER_2, 'modify-attack')).toHaveLength(0);
  });

  // ─── Cancel protection ──────────────────────────────────────────────────

  test('first attempt to cancel strips the buff and leaves the attack in play; a later cancel ends it', () => {
    const base = baseWithHazardHand([UNABATED_IN_MALICE]);
    const combat0 = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });
    const combat: GameState = { ...combat0, combat: { ...combat0.combat!, creatureBody: 9 } };

    const action = viableActions(combat, PLAYER_2, 'modify-attack')[0].action;
    const buffed = dispatch(combat, action);
    expect(buffed.combat!.strikesTotal).toBe(2);
    expect(buffed.combat!.strikeProwess).toBe(13);
    expect(buffed.combat!.creatureBody).toBe(7);

    // First cancellation: redirected to strip this card's effects. The attack
    // reverts to its original values and remains in play.
    const afterFirst = resolveCancelAttackEntry(buffed);
    expect(afterFirst.combat).not.toBeNull();
    expect(afterFirst.combat!.strikesTotal).toBe(1);
    expect(afterFirst.combat!.strikeProwess).toBe(12);
    expect(afterFirst.combat!.creatureBody).toBe(9);
    expect(afterFirst.combat!.cancelProtection).toBeUndefined();

    // Second cancellation: protection is spent, so the attack is cancelled.
    const afterSecond = resolveCancelAttackEntry(afterFirst);
    expect(afterSecond.combat).toBeNull();
  });

  test('an unprotected (unbuffed) automatic-attack is cancelled by the first cancel', () => {
    // Control: without the ba-26 buff there is no cancel protection, so the
    // first cancellation ends the attack immediately.
    const base = baseWithHazardHand([]);
    const combat = makeCancelWindowCombat(base, {
      attackSourceType: 'automatic-attack',
      creatureRace: Race.Orc,
      strikesTotal: 1,
      strikeProwess: 12,
    });
    expect(combat.combat!.cancelProtection).toBeUndefined();

    const afterCancel = resolveCancelAttackEntry(combat);
    expect(afterCancel.combat).toBeNull();
  });
});
