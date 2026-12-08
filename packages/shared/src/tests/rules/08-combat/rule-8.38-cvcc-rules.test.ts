/**
 * @module rule-8.38-cvcc-rules
 *
 * CoE Rules — Section 8: Combat
 * Rule 8.38: Company vs Company Combat
 *
 * Source: docs/coe-rules.txt
 */

/*
 * RULING:
 *
 * Company vs. Company Combat (CvCC) is considered a single attack with one strike for each member of the attacking company. During the attack, the attacking player can only play resources that affect a strike during a strike sequence; the defending (hazard) player may take resource/character actions even though it is not that player's turn, but only if the action has an effect that would cancel the attack OR that would affect a strike during a strike sequence. Strikes are assigned by the defending player assigning strikes to their own untapped characters, then the attacking player assigning strikes from their own remaining untapped characters, then the defending player assigning strikes to any of their own remaining characters.
 */

import { describe, test, expect, beforeEach } from 'vitest';
import { Phase, CardDefinitionId, Alignment, CompanyId, CardStatus, THE_MITHRIL_COAT } from '../../../index.js';
import {
  buildTestState, PLAYER_1, PLAYER_2, resetMint,
  dispatch, viableActions, assertEveryInstanceReachable, withCharacterEliminated, addCardInPlay, HAZARD_PLAYER,
} from '../../test-helpers.js';
import type { CharacterEntry } from '../../test-helpers.js';
import type { SitePhaseState } from '../../../index.js';

const ARAGORN = 'tw-120' as CardDefinitionId;
const DENETHOR = 'tw-140' as CardDefinitionId;  // Denethor II: prowess 3, body 6
const MAUHUR = 'as-2' as CardDefinitionId;      // Mauhúr: prowess 6, body 9 (minion)
const PERCHEN = 'as-4' as CardDefinitionId;
const MORIA = 'tw-d21' as CardDefinitionId;
const MORIA_AS = 'as-169' as CardDefinitionId;  // Weathertop ruins-and-lairs (minion site)
const RIVENDELL = 'tw-d01' as CardDefinitionId;
const EAGLES_EYRIE_HERO = 'tw-391' as CardDefinitionId;
const EAGLES_EYRIE_MINION = 'as-144' as CardDefinitionId;
const ORC_BRAWLER = 'le-30' as CardDefinitionId;      // Orc Brawler: prowess 3, body 8, "Discard on a body check result of 7 or 8."
const ANCIENT_BLACK_AXE = 'as-122' as CardDefinitionId; // "Warrior only: +3 prowess (to a maximum of 11); -1 to strike's body"
const PALLANDO_SOUL_KEEPER = 'as-17' as CardDefinitionId; // "the next non-Ringwraith minion discarded from play is instead eliminated"

/** Build a site-phase state where both players are at the same site. */
function buildCvCCState(opts: {
  siteEntered?: boolean;
  opponentInteraction?: 'influence' | 'attack' | null;
  p1Characters?: CharacterEntry[];
  p2Characters?: CharacterEntry[];
  p1Alignment?: Alignment;
  p2Alignment?: Alignment;
  sameSite?: boolean;
}) {
  const p1Site = MORIA;
  const p2Site = opts.sameSite === false ? RIVENDELL : MORIA;

  const state = buildTestState({
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      {
        id: PLAYER_1,
        alignment: opts.p1Alignment ?? Alignment.Wizard,
        companies: [{ site: p1Site, characters: opts.p1Characters ?? [ARAGORN, DENETHOR] }],
        hand: [],
        siteDeck: [RIVENDELL],
      },
      {
        id: PLAYER_2,
        alignment: opts.p2Alignment ?? Alignment.Ringwraith,
        companies: [{ site: p2Site, characters: opts.p2Characters ?? [PERCHEN] }],
        hand: [],
        siteDeck: [MORIA_AS],
      },
    ],
    phase: Phase.Site,
  });

  const sitePhaseState: SitePhaseState = {
    phase: Phase.Site,
    step: 'play-resources',
    activeCompanyIndex: 0,
    handledCompanyIds: [],
    siteEntered: opts.siteEntered ?? true,
    resourcePlayed: false,
    minorItemAvailable: false,
    hoardBountyAvailable: false,
    thoroughSearchAvailable: false,
    declaredAgentAttack: null,
    automaticAttacksResolved: 0,
    awaitingOnGuardReveal: false,
    pendingResourceAction: null,
    opponentInteractionThisTurn: opts.opponentInteraction ?? null,
    pendingOpponentInfluence: null,
  };

  return { ...state, phaseState: sitePhaseState };
}

describe('Rule 8.38 — Company vs Company Combat', () => {
  beforeEach(() => resetMint());

  test('CvCC: passing play-resources at same site transitions to declare-company-attack step', () => {
    const state = buildCvCCState({ siteEntered: true });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).toBe('declare-company-attack');
  });

  test('CvCC: declare-company-attack action offered when companies are at the same site', () => {
    const state = buildCvCCState({ siteEntered: true });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const actions = viableActions(afterPass, PLAYER_1, 'declare-company-attack');
    expect(actions.length).toBe(1);
  });

  test('CvCC: pass is offered in declare-company-attack step (player can skip)', () => {
    const state = buildCvCCState({ siteEntered: true });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const passActions = viableActions(afterPass, PLAYER_1, 'pass');
    expect(passActions.length).toBeGreaterThan(0);
  });

  test('CvCC: declare-company-attack NOT offered when the active company has no characters left', () => {
    // Regression (random self-play, seed 661001): a solo attacker eliminated
    // by the site's automatic-attack body check leaves an empty company that
    // the site-phase machine still walks through its steps. The
    // declare-company-attack emitter offered an attack from that empty
    // company, which the reducer is guaranteed to reject ("Attacking company
    // has no characters") — an offered-then-rejected action that halts
    // engine-driven play. Only the pass may be offered.
    const state = buildCvCCState({ siteEntered: true });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).toBe('declare-company-attack');

    // The active company's characters are wiped out (moved to the
    // out-of-play pile, keeping every instance reachable in state).
    const p1 = afterPass.players[0];
    const company = p1.companies[0];
    const removedChars = company.characters.map(id => {
      const ch = p1.characters[id];
      return { instanceId: ch.instanceId, definitionId: ch.definitionId };
    });
    const remainingCharacters = { ...p1.characters };
    for (const id of company.characters) delete remainingCharacters[id];
    const wiped = {
      ...afterPass,
      players: [
        {
          ...p1,
          characters: remainingCharacters,
          companies: [{ ...company, characters: [] }],
          outOfPlayPile: [...p1.outOfPlayPile, ...removedChars],
        },
        afterPass.players[1],
      ] as typeof afterPass.players,
    };

    expect(viableActions(wiped, PLAYER_1, 'declare-company-attack')).toHaveLength(0);
    expect(viableActions(wiped, PLAYER_1, 'pass').length).toBeGreaterThan(0);
  });

  test('CvCC: one strike per attacking character (strikesTotal = company size)', () => {
    // Aragorn + Bilbo = 2 attackers → 2 strikes
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN, DENETHOR] });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareActions = viableActions(afterPass, PLAYER_1, 'declare-company-attack');
    expect(declareActions.length).toBe(1);

    const targetCompanyId = (declareActions[0].action as { targetCompanyId: CompanyId }).targetCompanyId;
    const attackingCompanyId = state.players[0].companies[0].id;

    const afterDeclare = dispatch(afterPass, {
      type: 'declare-company-attack',
      player: PLAYER_1,
      attackingCompanyId,
      targetCompanyId,
    });

    expect(afterDeclare.combat).not.toBeNull();
    expect(afterDeclare.combat?.strikesTotal).toBe(2); // one per attacking character
    expect(afterDeclare.combat?.isCvCC).toBe(true);
  });

  test('CvCC: three-phase strike assignment: defender assigns untapped first', () => {
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN], p2Characters: [PERCHEN] });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(afterPass, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    const afterDeclare = dispatch(afterPass, declareAction);

    // After declaration, combat is assign-strikes, defender phase
    expect(afterDeclare.combat?.phase).toBe('assign-strikes');
    expect(afterDeclare.combat?.assignmentPhase).toBe('defender');

    // Defender (PLAYER_2) can assign their untapped character
    const defAssign = viableActions(afterDeclare, PLAYER_2, 'assign-strike');
    expect(defAssign.length).toBeGreaterThan(0);

    // Attacker (PLAYER_1) cannot assign yet
    const atkAssign = viableActions(afterDeclare, PLAYER_1, 'assign-strike');
    expect(atkAssign.length).toBe(0);
  });

  test('CvCC: after defender passes, transitions to attacker assignment phase', () => {
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN], p2Characters: [PERCHEN] });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(afterPass, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    const afterDeclare = dispatch(afterPass, declareAction);
    const afterDefenderPass = dispatch(afterDeclare, { type: 'pass', player: PLAYER_2 });

    expect(afterDefenderPass.combat?.assignmentPhase).toBe('attacker');
  });

  test('CvCC: attacker pairs untapped character with defender; pass is offered when done', () => {
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN], p2Characters: [PERCHEN] });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(afterPass, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    const afterDeclare = dispatch(afterPass, declareAction);
    const afterDefenderPass = dispatch(afterDeclare, { type: 'pass', player: PLAYER_2 });

    // Attacker can now assign their untapped character
    const atkAssign = viableActions(afterDefenderPass, PLAYER_1, 'assign-strike');
    expect(atkAssign.length).toBeGreaterThan(0);
  });

  test('CvCC: no CvCC offered when company has not entered the site', () => {
    const state = buildCvCCState({ siteEntered: false });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    // Should advance directly to next company, not declare-company-attack
    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).not.toBe('declare-company-attack');
  });

  test('CvCC: no CvCC offered after an influence attempt this turn', () => {
    const state = buildCvCCState({ siteEntered: true, opponentInteraction: 'influence' });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).not.toBe('declare-company-attack');
  });

  test('CvCC: no CvCC offered after a prior CvCC attack this turn', () => {
    const state = buildCvCCState({ siteEntered: true, opponentInteraction: 'attack' });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).not.toBe('declare-company-attack');
  });

  test('CvCC: no CvCC offered when companies are at different sites', () => {
    const state = buildCvCCState({ siteEntered: true, sameSite: false });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });

    const ps = afterPass.phaseState as SitePhaseState;
    expect(ps.step).not.toBe('declare-company-attack');
  });

  test('CvCC: opponentInteractionThisTurn set to attack after declaring CvCC', () => {
    const state = buildCvCCState({ siteEntered: true });
    const afterPass = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(afterPass, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    const afterDeclare = dispatch(afterPass, declareAction);

    const ps = afterDeclare.phaseState as SitePhaseState;
    expect(ps.opponentInteractionThisTurn).toBe('attack');
  });

  test('CvCC: declare-company-attack succeeds when companies are at hero/minion versions of the same site', () => {
    // Regression: game mpwmana3-ufoini — ringwraith at Eagles\' Eyrie minion (as-144)
    // and wizard at Eagles\' Eyrie hero (tw-391). Legal actions correctly offered the
    // attack, but the reducer rejected it with "Target company is not at the same site"
    // because it compared definitionIds instead of site names.
    const state = buildTestState({
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        {
          id: PLAYER_1,
          alignment: Alignment.Ringwraith,
          companies: [{ site: EAGLES_EYRIE_MINION, characters: [PERCHEN] }],
          hand: [],
          siteDeck: [],
        },
        {
          id: PLAYER_2,
          alignment: Alignment.Wizard,
          companies: [{ site: EAGLES_EYRIE_HERO, characters: [ARAGORN] }],
          hand: [],
          siteDeck: [],
        },
      ],
      phase: Phase.Site,
    });

    const sitePhaseState: SitePhaseState = {
      phase: Phase.Site,
      step: 'play-resources',
      activeCompanyIndex: 0,
      handledCompanyIds: [],
      siteEntered: true,
      resourcePlayed: false,
      minorItemAvailable: false,
      hoardBountyAvailable: false,
      thoroughSearchAvailable: false,
      declaredAgentAttack: null,
      automaticAttacksResolved: 0,
      awaitingOnGuardReveal: false,
      pendingResourceAction: null,
      opponentInteractionThisTurn: null,
      pendingOpponentInfluence: null,
    };

    const s = { ...state, phaseState: sitePhaseState };
    const afterPass = dispatch(s, { type: 'pass', player: PLAYER_1 });
    expect((afterPass.phaseState as SitePhaseState).step).toBe('declare-company-attack');

    const declareAction = viableActions(afterPass, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    const afterDeclare = dispatch(afterPass, declareAction);

    // Combat must start — the reducer must not reject the action
    expect(afterDeclare.combat).not.toBeNull();
    expect(afterDeclare.combat?.isCvCC).toBe(true);
  });

  test('CvCC: defending character eliminated by a strike awards its MP to the attacker as kill MP', () => {
    // Rule bullet above: "Company vs. Company Combat - Each character defeated
    // by a strike is wounded and must make a body check. If the character is
    // eliminated, it counts as kill MPs for the opposing player."
    // Regression: game mt21uvpn-8if830 — PLAYER_1 (attacker) eliminated a
    // defending character in CvCC but received no kill MP; eliminateCombatantFromStrike
    // unconditionally sent the eliminated character to the defender's own
    // outOfPlayPile instead of the attacker's killPile.
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN], p2Characters: [PERCHEN] });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);

    // Defender passes without assigning — leaves Perchen for the attacker to pair with.
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });

    // Attacker assigns Aragorn to strike Perchen.
    const atkAssign = viableActions(s, PLAYER_1, 'assign-strike');
    s = dispatch(s, atkAssign[0].action);

    const perchenId = s.players[1].companies[0].characters[0];

    // Attacker taps to fight at full prowess; force the roll to the max so
    // Aragorn (prowess 6) beats Perchen (prowess 3) regardless of RNG.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 12 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });

    expect(s.combat?.phase).toBe('body-check');
    expect(s.combat?.bodyCheckTarget).toBe('character');

    // Force the body check roll high enough to eliminate Perchen (body 9).
    s = { ...s, cheatRollTotal: 12 };
    const bodyCheckActions = viableActions(s, PLAYER_1, 'body-check-roll');
    expect(bodyCheckActions.length).toBeGreaterThan(0);
    s = dispatch(s, bodyCheckActions[0].action);

    expect(s.combat).toBeNull();
    expect(s.players[0].killPile.some(c => c.instanceId === perchenId)).toBe(true);
    expect(s.players[1].outOfPlayPile.some(c => c.instanceId === perchenId)).toBe(false);
    // Regression: game mvr2dm4y-1uc0h1 — eliminated characters reached the
    // killPile but the MP tally only scored creatures there, so the attacker
    // still had 0 kill MP. Perchen is worth 2 MP.
    expect(s.players[0].marshallingPoints.kill).toBe(2);
  });

  test('CvCC: attacking character body check uses effective body, not printed body', () => {
    // Regression: handleBodyCheckRoll's attacker-character branch read the
    // printed body from the card definition, while the defending-character
    // branch checks effectiveStats.body — so a body modifier (The Mithril-coat
    // +3, Akhôrahil tw-4's -1) protected/exposed a character when defending
    // but was silently ignored when the same character attacked in CvCC.
    const state = buildCvCCState({
      siteEntered: true,
      p1Characters: [{ defId: DENETHOR, items: [THE_MITHRIL_COAT] }],
      p2Characters: [MAUHUR],
    });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);

    // Defender passes without assigning — leaves Mauhúr for the attacker to pair with.
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    const atkAssign = viableActions(s, PLAYER_1, 'assign-strike');
    s = dispatch(s, atkAssign[0].action);

    const denethorId = s.players[0].companies[0].characters[0];
    // Denethor II: printed body 6, +3 from The Mithril-coat → effective body 9.
    expect(s.players[0].characters[denethorId].effectiveStats.body).toBe(9);

    // The cheat total is consumed by the first (attacker's) roll, so force it
    // to the minimum: Denethor II totals 2 + prowess 3 = 5, while Mauhúr's
    // worst case is 2 + prowess 6 = 8 — the defender wins regardless of RNG
    // and the attacker is wounded and must make a body check.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });

    expect(s.combat?.phase).toBe('body-check');
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');

    // The defender rolls the attacker's body check; the quoted need must be
    // computed from effective body 9 (need 10+), not printed body 6.
    s = { ...s, cheatRollTotal: 8 };
    const bodyCheckActions = viableActions(s, PLAYER_2, 'body-check-roll');
    expect(bodyCheckActions.length).toBeGreaterThan(0);
    expect((bodyCheckActions[0].action as { need: number }).need).toBe(10);

    // Roll 8: above printed body 6, at or below effective body 9 → survives.
    s = dispatch(s, bodyCheckActions[0].action);
    expect(s.players[0].characters[denethorId]).toBeDefined();
    expect(s.players[0].characters[denethorId].status).toBe(CardStatus.Inverted);
    expect(s.players[1].killPile.some(c => c.instanceId === denethorId)).toBe(false);
  });

  test('CvCC: already-wounded attacking character gets +1 on its body check (CoE 3.I)', () => {
    // Regression: resolveStrikeCvCC recorded the pre-strike wounded status
    // only for the defender, so the attacker-character body check never got
    // the CoE rule 3.I +1 for a character that was already wounded before the
    // strike — a roll exactly at the attacker's body wrongly let them survive.
    const state = buildCvCCState({
      siteEntered: true,
      p1Characters: [{ defId: DENETHOR, status: CardStatus.Inverted }],
      p2Characters: [MAUHUR],
    });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);

    // Defender assigns untapped Mauhúr against the wounded attacker.
    const defAssign = viableActions(s, PLAYER_2, 'assign-strike');
    expect(defAssign.length).toBeGreaterThan(0);
    s = dispatch(s, defAssign[0].action);

    const denethorId = s.players[0].companies[0].characters[0];

    // Force the attacker's roll to the minimum: wounded Denethor II totals
    // 2 + (prowess 3 - 2 wounded) = 3, while Mauhúr's worst case is
    // 2 + prowess 6 = 8 — the defender wins regardless of RNG.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });

    expect(s.combat?.phase).toBe('body-check');
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');

    // The quoted need accounts for the +1: body 6 → need 6+ instead of 7+.
    s = { ...s, cheatRollTotal: 6 };
    const bodyCheckActions = viableActions(s, PLAYER_2, 'body-check-roll');
    expect(bodyCheckActions.length).toBeGreaterThan(0);
    expect((bodyCheckActions[0].action as { need: number }).need).toBe(6);

    // Roll 6 + 1 (already wounded) = 7 > body 6 → eliminated, kill MP to the
    // defender. Without the +1 the roll would tie the body and wrongly spare
    // the attacker.
    s = dispatch(s, bodyCheckActions[0].action);
    expect(s.players[0].characters[denethorId]).toBeUndefined();
    expect(s.players[1].killPile.some(c => c.instanceId === denethorId)).toBe(true);
  });

  test('CvCC: eliminating an attacking character disposes its items, not drops them', () => {
    // Regression: the attacker-character body-check elimination pushed only the
    // character card to the defender's kill pile and deleted the character
    // record — its attached items (which live only on that record) vanished
    // from the game state entirely (no-card-disappears invariant violation).
    const state = buildCvCCState({
      siteEntered: true,
      p1Characters: [{ defId: DENETHOR, items: [THE_MITHRIL_COAT] }],
      p2Characters: [MAUHUR],
    });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);

    const denethorId = s.players[0].companies[0].characters[0];
    const coatId = s.players[0].characters[denethorId].items[0].instanceId;

    // Defender passes, attacker pairs Denethor II against Mauhúr.
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    const atkAssign = viableActions(s, PLAYER_1, 'assign-strike');
    s = dispatch(s, atkAssign[0].action);

    // Minimum attacker roll: Denethor II 2 + prowess 3 = 5 < Mauhúr 2 + 6 = 8 —
    // the defender wins and Denethor II is wounded, then body-checked.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');

    // Force the body check high enough to eliminate: Denethor II printed body 6,
    // +3 Mithril-coat → effective 9; roll 12 > 9 → eliminated.
    s = { ...s, cheatRollTotal: 12 };
    const bodyCheckActions = viableActions(s, PLAYER_2, 'body-check-roll');
    s = dispatch(s, bodyCheckActions[0].action);

    // Denethor II eliminated to the defender's kill pile.
    expect(s.players[0].characters[denethorId]).toBeUndefined();
    expect(s.players[1].killPile.some(c => c.instanceId === denethorId)).toBe(true);
    // The Mithril-coat did not vanish — it lands in the attacker's discard pile.
    expect(s.players[0].discardPile.some(c => c.instanceId === coatId)).toBe(true);
    // Belt-and-braces: every minted instance is still reachable somewhere.
    assertEveryInstanceReachable(s);
  });

  test('CvCC: an attacking minion character is discarded on its printed discard number (CoE 3.I.3)', () => {
    // Regression: the attacker-character body check only compared the roll
    // with the body, skipping the printed discard numbers the defending side
    // honours — Orc Brawler (le-30, "Discard on a body check result of 7 or
    // 8") survived a body check of 8 against body 8 when it attacked.
    const state = buildCvCCState({
      siteEntered: true,
      p1Alignment: Alignment.Ringwraith,
      p2Alignment: Alignment.Wizard,
      p1Characters: [ORC_BRAWLER],
      p2Characters: [ARAGORN],
    });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'assign-strike')[0].action);

    const brawlerId = s.players[0].companies[0].characters[0];

    // Minimum attacker roll: Orc Brawler 2 + prowess 3 = 5 < Aragorn II's
    // worst case 2 + 6 = 8 — the defender wins and Orc Brawler body-checks.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');

    // Roll 8: not above body 8, but a printed discard result → discarded to
    // its own player's discard pile; no kill MP for the defender.
    s = { ...s, cheatRollTotal: 8 };
    s = dispatch(s, viableActions(s, PLAYER_2, 'body-check-roll')[0].action);
    expect(s.players[0].characters[brawlerId]).toBeUndefined();
    expect(s.players[0].discardPile.some(c => c.instanceId === brawlerId)).toBe(true);
    expect(s.players[1].killPile.some(c => c.instanceId === brawlerId)).toBe(false);
    assertEveryInstanceReachable(s);
  });

  test('CvCC: a defending minion discarded by its body check under Pallando the Soul-keeper gives the attacker kill points', () => {
    // CRF 22 (Pallando the Soul-Keeper): "If a minion character would be
    // discarded during CvCC due to a body check and Pallando the Soul-Keeper
    // is in play, the character is instead eliminated and the player rolling
    // the body check receives kill points." Regression: the defending side
    // sent the eliminated character to its owner's out-of-play pile, so the
    // attacker (who rolls that body check) got no kill points.
    let s = dispatch(addCardInPlay(buildCvCCState({
      siteEntered: true,
      p1Characters: [ARAGORN],
      p2Characters: [ORC_BRAWLER],
    }), HAZARD_PLAYER, PALLANDO_SOUL_KEEPER), { type: 'pass', player: PLAYER_1 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'declare-company-attack')[0].action);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'assign-strike')[0].action);
    const brawlerId = s.players[1].companies[0].characters[0];

    // Attacker 12 + Aragorn II's prowess 6 = 18 > Orc Brawler's best case
    // 12 + 3 = 15 — the attacker wins and Orc Brawler body-checks.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 12 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('character');

    // Roll 8: Orc Brawler's printed discard result ("Discard on a body check
    // result of 7 or 8") — the Soul-keeper turns the discard into an
    // elimination, credited to the attacking player who rolled the check.
    s = { ...s, cheatRollTotal: 8 };
    s = dispatch(s, viableActions(s, PLAYER_1, 'body-check-roll')[0].action);
    expect(s.players[1].characters[brawlerId]).toBeUndefined();
    expect(s.players[0].killPile.some(c => c.instanceId === brawlerId)).toBe(true);
    expect(s.players[1].outOfPlayPile.some(c => c.instanceId === brawlerId)).toBe(false);
    expect(s.players[1].discardPile.some(c => c.instanceId === brawlerId)).toBe(false);
    // "Discard when a minion is so eliminated."
    expect(s.players[1].cardsInPlay.some(c => c.definitionId === PALLANDO_SOUL_KEEPER)).toBe(false);
    assertEveryInstanceReachable(s);
  });

  test('CvCC: the defending character\'s weapon lowers the attacking character\'s body', () => {
    // Both sides face strikes in CvCC (CoE 3.V.5). Regression: an attacking
    // bearer's Ancient Black Axe (as-122, "-1 to strike's body") lowered the
    // defending character's body, but a defending bearer's axe never lowered
    // the body of the attacking character whose strike it defeated.
    const state = buildCvCCState({
      siteEntered: true,
      p1Characters: [DENETHOR],
      p2Characters: [{ defId: MAUHUR, items: [ANCIENT_BLACK_AXE] }],
    });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    const declareAction = viableActions(s, PLAYER_1, 'declare-company-attack')[0].action as {
      type: 'declare-company-attack'; player: typeof PLAYER_1; attackingCompanyId: CompanyId; targetCompanyId: CompanyId;
    };
    s = dispatch(s, declareAction);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'assign-strike')[0].action);

    const denethorId = s.players[0].companies[0].characters[0];

    // Minimum attacker roll: Denethor II 2 + prowess 3 = 5 < Mauhúr's worst
    // case 2 + 9 (6 + 3 axe) = 11 — the defender wins.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');

    // Roll 6 > Denethor II's body 6 - 1 (axe) = 5 → eliminated, kill MP to
    // the defender. Without the axe the roll would tie body 6 and spare him.
    s = { ...s, cheatRollTotal: 6 };
    s = dispatch(s, viableActions(s, PLAYER_2, 'body-check-roll')[0].action);
    expect(s.players[0].characters[denethorId]).toBeUndefined();
    expect(s.players[1].killPile.some(c => c.instanceId === denethorId)).toBe(true);
  });

  test('CvCC: the quoted body-check need includes the opposing weapon, on both sides', () => {
    // Regression: bodyCheckActions computed `need` from the checked
    // character's body alone, while the resolver also lowers it by the
    // opposing character's weapon (Ancient Black Axe as-122: "-1 to strike's
    // body") — the player was quoted need 7+ for a check that eliminates on 6.

    // Attacking side: Denethor II (body 6) loses to a defending axe-bearer.
    let s = dispatch(buildCvCCState({
      siteEntered: true,
      p1Characters: [DENETHOR],
      p2Characters: [{ defId: MAUHUR, items: [ANCIENT_BLACK_AXE] }],
    }), { type: 'pass', player: PLAYER_1 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'declare-company-attack')[0].action);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'assign-strike')[0].action);
    // Attacker 2 + 3 = 5 < Mauhúr's worst case 2 + 9 = 11 — the defender wins.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 2 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('attacker-character');
    const attackerCheck = viableActions(s, PLAYER_2, 'body-check-roll');
    expect(attackerCheck).toHaveLength(1);
    // Body 6 - 1 (axe) = 5 → need 6+.
    expect((attackerCheck[0].action as { need: number }).need).toBe(6);

    // Defending side: an attacking axe-bearer defeats Denethor II (body 6).
    s = dispatch(buildCvCCState({
      siteEntered: true,
      p1Alignment: Alignment.Ringwraith,
      p2Alignment: Alignment.Wizard,
      p1Characters: [{ defId: MAUHUR, items: [ANCIENT_BLACK_AXE] }],
      p2Characters: [DENETHOR],
    }), { type: 'pass', player: PLAYER_1 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'declare-company-attack')[0].action);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'assign-strike')[0].action);
    const defenderId = s.players[1].companies[0].characters[0];
    // Attacker 12 + 9 = 21 > Denethor II's best case 12 + 3 = 15 — the attacker wins.
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_1, tapToFight: true, need: 2, explanation: '' });
    s = { ...s, cheatRollTotal: 12 };
    s = dispatch(s, { type: 'resolve-strike', player: PLAYER_2, tapToFight: true, need: 2, explanation: '' });
    expect(s.combat?.bodyCheckTarget).toBe('character');
    const defenderCheck = viableActions(s, PLAYER_1, 'body-check-roll');
    expect(defenderCheck).toHaveLength(1);
    expect((defenderCheck[0].action as { need: number }).need).toBe(6);

    // The quoted need is the resolution: a roll of 6 eliminates Denethor II.
    s = { ...s, cheatRollTotal: 6 };
    s = dispatch(s, defenderCheck[0].action);
    expect(s.players[1].characters[defenderId]).toBeUndefined();
  });

  test('CvCC: an attacker eliminated before assignment takes its strike with it', () => {
    // Regression (sim seed 116): a two-character company declared an attack
    // (2 strikes), then one attacker was eliminated by its own player's
    // A Malady Without Healing before strikes were assigned. The defender
    // paired the remaining attacker in defender-any, but the engine still
    // waited for a second pairing that no attacker could make: no player had
    // a viable action and the game deadlocked.
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN, DENETHOR], p2Characters: [PERCHEN, MAUHUR] });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'declare-company-attack')[0].action);
    expect(s.combat?.strikesTotal).toBe(2);

    const [aragornId, denethorId] = s.players[0].companies[0].characters;
    s = withCharacterEliminated(s, 0, denethorId);

    // Defender and attacker both pass without pairing → defender-any.
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    s = dispatch(s, { type: 'pass', player: PLAYER_1 });
    expect(s.combat?.assignmentPhase).toBe('defender-any');

    // The defender pairs the one remaining attacker: assignment is complete.
    const pairings = viableActions(s, PLAYER_2, 'assign-strike');
    expect(pairings.every(a => (a.action as { attackingCharacterId?: string }).attackingCharacterId === aragornId)).toBe(true);
    s = dispatch(s, pairings[0].action);
    expect(s.combat?.assignmentPhase).toBe('done');
    expect(s.combat?.strikesTotal).toBe(1);
    expect(s.combat?.phase).toBe('resolve-strike');
  });

  test('CvCC: defender-any offers pass when its last unpaired attacker has left the company', () => {
    const state = buildCvCCState({ siteEntered: true, p1Characters: [ARAGORN, DENETHOR], p2Characters: [PERCHEN, MAUHUR] });
    let s = dispatch(state, { type: 'pass', player: PLAYER_1 });
    s = dispatch(s, viableActions(s, PLAYER_1, 'declare-company-attack')[0].action);
    const denethorId = s.players[0].companies[0].characters[1];

    // Defender passes; the attacker pairs one character and passes, leaving
    // Denethor II unpaired → defender-any.
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    const aragornPairing = viableActions(s, PLAYER_1, 'assign-strike')
      .find(a => (a.action as { attackingCharacterId?: string }).attackingCharacterId !== denethorId)!;
    s = dispatch(s, aragornPairing.action);
    s = dispatch(s, { type: 'pass', player: PLAYER_1 });
    expect(s.combat?.assignmentPhase).toBe('defender-any');

    // Denethor II leaves the company: nothing is left to pair, so the
    // defender's only action is to pass, which ends the assignment.
    s = withCharacterEliminated(s, 0, denethorId);
    expect(viableActions(s, PLAYER_2, 'assign-strike')).toHaveLength(0);
    expect(viableActions(s, PLAYER_2, 'pass')).toHaveLength(1);
    s = dispatch(s, { type: 'pass', player: PLAYER_2 });
    expect(s.combat?.assignmentPhase).toBe('done');
    expect(s.combat?.strikesTotal).toBe(1);
  });
});
