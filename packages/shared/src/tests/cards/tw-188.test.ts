/**
 * @module tw-188.test
 *
 * Card test: A Chance Meeting (tw-188)
 * Type: hero-resource-event (short, wizard alignment)
 *
 * Card text:
 *   "A non-Wizard character (even a Hobbit) may be brought into play with
 *    direct influence at any Free-hold [{F}], Border-hold [{B}], or Ruins &
 *    Lairs [{R}]. This does not count against the one character per turn limit.
 *    May be played on your turn during any phase the company is at a site."
 *
 * Modelled with a single `recruit-character` effect (controlledBy
 * "direct-influence", siteTypes Free-hold/Border-hold/Ruins & Lairs, filter
 * excluding Wizards, bypassOneCharacterLimit). The legal-action helper
 * `recruitViaEventActions` is wired into the untap, organization,
 * movement/hazard, site, and end-of-turn phase aggregators and emits a
 * `play-character` carrying `viaEventInstanceId` for each eligible (recruit,
 * qualifying site, DI controller) combination. `handlePlayCharacter` discards
 * the event card and skips the one-character-per-turn bookkeeping for such
 * plays.
 *
 * | # | Rule                                                          | Status |
 * |---|---------------------------------------------------------------|--------|
 * | 1 | A non-Wizard character may be brought in with direct influence | OK     |
 * | 2 | …at a Free-hold, Border-hold, or Ruins & Lairs (not a haven)   | OK     |
 * | 3 | Even a Hobbit                                                  | OK     |
 * | 3.1 | …even one with its own card-specific home-site-only restriction (Sam Gamgee, Bilbo) | OK |
 * | 4 | Wizards may not be brought in                                  | OK     |
 * | 5 | Requires a controller with enough unused direct influence      | OK     |
 * | 6 | Does not count against the one-character-per-turn limit        | OK     |
 * | 7 | Playable during any phase the company is at a site             | OK     |
 * | 8 | Recruit may not push the company past size seven (rule 2.II.3.1) | OK   |
 *
 * Playable: YES
 */

import { describe, test, expect, beforeEach } from 'vitest';
import {
  PLAYER_1, PLAYER_2, LORIEN, MORIA, RIVENDELL,
  resetMint, buildTestState, buildSitePhaseState, makeMHState, dispatch,
  getCharacter, viableActions,
  Phase, RESOURCE_PLAYER,
} from '../test-helpers.js';
import { computeLegalActions } from '../../index.js';
import type { CardDefinitionId, CardInstanceId, GameState } from '../../index.js';

const A_CHANCE_MEETING = 'tw-188' as CardDefinitionId;
const ELROND = 'tw-145' as CardDefinitionId;        // elf, mind 10, DI 4 — the controller
const EOWYN = 'tw-147' as CardDefinitionId;          // man, mind 2, DI 0 — non-Wizard recruit
const FATTY_BOLGER = 'tw-495' as CardDefinitionId;   // hobbit, mind 3 — "even a Hobbit"
const GANDALF = 'tw-156' as CardDefinitionId;        // wizard avatar — must not be recruitable
const BARLIMAN = 'tw-125' as CardDefinitionId;       // man, mind 1, DI 0 — a no-DI sole company member
const BAG_END = 'tw-372' as CardDefinitionId;        // free-hold
const BREE = 'tw-378' as CardDefinitionId;           // border-hold
const BANDIT_LAIR = 'tw-373' as CardDefinitionId;    // ruins-and-lairs
const FILLER = 'tw-155' as CardDefinitionId;         // Gamling — opponent filler
const SAM_GAMGEE = 'tw-180' as CardDefinitionId;     // hobbit, mind 4, DI 0 — card-specific home-site-only (Bag End)
const BILBO = 'tw-131' as CardDefinitionId;          // hobbit, mind 5, DI 1 — card-specific home-site-only (Bag End)
const THORIN_II = 'tw-183' as CardDefinitionId;      // dwarf
const OIN = 'tw-172' as CardDefinitionId;            // dwarf
const IORETH = 'td-93' as CardDefinitionId;          // dúnadan
const PALLANDO = 'tw-175' as CardDefinitionId;       // wizard avatar
const DAIN_II = 'tw-138' as CardDefinitionId;        // dwarf
const THRAIN_II = 'td-94' as CardDefinitionId;       // dwarf
const KILI = 'tw-167' as CardDefinitionId;           // dwarf, mind 3 — the recruit
const IRON_HILL_DWARF_HOLD = 'tw-403' as CardDefinitionId; // free-hold

/**
 * Recruit plays = viable play-character actions carrying viaEventInstanceId.
 * (Inline single-filter over the existing viableActions helper.)
 */
function buildOrg(site: CardDefinitionId, companyChars: CardDefinitionId[], hand: CardDefinitionId[]): GameState {
  return buildTestState({
    phase: Phase.Organization,
    activePlayer: PLAYER_1,
    recompute: true,
    players: [
      { id: PLAYER_1, companies: [{ site, characters: companyChars }], hand, siteDeck: [MORIA] },
      { id: PLAYER_2, companies: [{ site: LORIEN, characters: [FILLER] }], hand: [], siteDeck: [MORIA] },
    ],
  });
}

describe('A Chance Meeting (tw-188)', () => {
  beforeEach(() => resetMint());

  // ── Rules 1, 2, 5: recruit a non-Wizard with direct influence at an F/B/R ──

  test('emits a recruit play at a Free-hold under a controller with enough direct influence', () => {
    const state = buildOrg(BAG_END, [ELROND], [A_CHANCE_MEETING, EOWYN]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const eowynId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === EOWYN)!.instanceId;
    const elrondId = getCharacter(state, RESOURCE_PLAYER, ELROND).instanceId;
    const siteId = state.players[RESOURCE_PLAYER].companies[0].currentSite!.instanceId;

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .map(a => a.action as { characterInstanceId: CardInstanceId; controlledBy: CardInstanceId | 'general'; atSite: CardInstanceId; viaEventInstanceId?: CardInstanceId })
      .find(a => a.viaEventInstanceId === eventId && a.characterInstanceId === eowynId);

    expect(recruit).toBeDefined();
    // Controlled by Elrond's direct influence (not general influence).
    expect(recruit!.controlledBy).toBe(elrondId);
    // Entering play at the company's Free-hold site.
    expect(recruit!.atSite).toBe(siteId);
  });

  test('also works at a Border-hold and at a Ruins & Lairs', () => {
    for (const site of [BREE, BANDIT_LAIR]) {
      const state = buildOrg(site, [ELROND], [A_CHANCE_MEETING, EOWYN]);
      const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
      const recruit = viableActions(state, PLAYER_1, 'play-character')
        .filter(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
      expect(recruit.length).toBeGreaterThan(0);
    }
  });

  // ── Rule 2 (negative): not at a haven ───────────────────────────────────────

  test('does not emit a recruit play at a haven', () => {
    const state = buildOrg(RIVENDELL, [ELROND], [A_CHANCE_MEETING, EOWYN]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toHaveLength(0);
  });

  // ── Rule 3: even a Hobbit ───────────────────────────────────────────────────

  test('a Hobbit may be brought into play', () => {
    const state = buildOrg(BAG_END, [ELROND], [A_CHANCE_MEETING, FATTY_BOLGER]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const fattyId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === FATTY_BOLGER)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => {
        const act = a.action as { characterInstanceId: CardInstanceId; viaEventInstanceId?: CardInstanceId };
        return act.viaEventInstanceId === eventId && act.characterInstanceId === fattyId;
      });
    expect(recruit.length).toBeGreaterThan(0);
  });

  // ── Rule 3.1: overrides a character's own home-site-only restriction ────────

  // Regression: Bilbo (tw-131, "he may only be brought into play at his home
  // site [Bag End]") was reported unplayable via A Chance Meeting at a Ruins &
  // Lairs (The Lonely Mountain) — neither during the organization phase (the
  // company was away from any haven, at another Ruins & Lairs) nor during the
  // site phase once the company reached the Ruins & Lairs. The card's own text
  // says "even a Hobbit" precisely to lift a recruit's card-specific
  // home-site-only restriction, not just the general haven/home-site rule;
  // `recruitViaEventActions` previously left `home-site-only` enforced
  // unconditionally regardless of the event (no `recruit-character` effect
  // could ever lift it), so the recruit action never appeared.
  test('emits a recruit play for a home-site-only character away from its home site (Bilbo)', () => {
    // Bilbo's mind (5) exceeds Elrond's direct influence (4); Gandalf's DI
    // (10) covers it.
    const state = buildOrg(BANDIT_LAIR, [GANDALF], [A_CHANCE_MEETING, BILBO]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const bilboId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === BILBO)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => {
        const act = a.action as { characterInstanceId: CardInstanceId; viaEventInstanceId?: CardInstanceId };
        return act.viaEventInstanceId === eventId && act.characterInstanceId === bilboId;
      });
    expect(recruit.length).toBeGreaterThan(0);
  });

  test('also overrides Sam Gamgee\'s home-site-only restriction', () => {
    const state = buildOrg(BREE, [ELROND], [A_CHANCE_MEETING, SAM_GAMGEE]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const samId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === SAM_GAMGEE)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => {
        const act = a.action as { characterInstanceId: CardInstanceId; viaEventInstanceId?: CardInstanceId };
        return act.viaEventInstanceId === eventId && act.characterInstanceId === samId;
      });
    expect(recruit.length).toBeGreaterThan(0);
  });

  // ── Rule 4: Wizards are excluded ────────────────────────────────────────────

  test('a Wizard is never offered as a recruit', () => {
    const state = buildOrg(BAG_END, [ELROND], [A_CHANCE_MEETING, GANDALF]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const gandalfId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === GANDALF)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => {
        const act = a.action as { characterInstanceId: CardInstanceId; viaEventInstanceId?: CardInstanceId };
        return act.viaEventInstanceId === eventId && act.characterInstanceId === gandalfId;
      });
    expect(recruit).toHaveLength(0);
  });

  // ── Rule 5 (negative): no controller with enough direct influence ───────────

  test('no recruit when the company has no character with enough direct influence', () => {
    // Barliman (mind 1, DI 0) is the only company member: nobody can control a
    // mind-2 recruit under direct influence.
    const state = buildOrg(BAG_END, [BARLIMAN], [A_CHANCE_MEETING, EOWYN]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .filter(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toHaveLength(0);
  });

  // ── Rule 6: does not count against the one-character-per-turn limit ─────────

  test('resolving the recruit brings the character in, discards the event, and does not consume the turn slot', () => {
    const state = buildOrg(BAG_END, [ELROND], [A_CHANCE_MEETING, EOWYN]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const elrondId = getCharacter(state, RESOURCE_PLAYER, ELROND).instanceId;
    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId)!;

    const after = dispatch(state, recruit.action);

    // Éowyn is in play in the company at Bag End, controlled by Elrond's DI.
    const eowyn = getCharacter(after, RESOURCE_PLAYER, EOWYN);
    expect(eowyn).toBeDefined();
    expect(eowyn.controlledBy).toBe(elrondId);
    expect(getCharacter(after, RESOURCE_PLAYER, ELROND).followers).toContain(eowyn.instanceId);
    expect(after.players[RESOURCE_PLAYER].companies[0].characters).toContain(eowyn.instanceId);

    // The event card has gone to the discard pile and left the hand.
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
    expect(after.players[RESOURCE_PLAYER].hand.some(c => c.instanceId === eventId)).toBe(false);

    // The one-character-per-turn slot is NOT consumed.
    expect((after.phaseState as { characterPlayedThisTurn?: boolean }).characterPlayedThisTurn).toBe(false);
  });

  // ── Rule 5.1: not offered as a bare no-op play-short-event ───────────────────

  test('is never offered as a standalone play-short-event (rule 5.1 — no effect without a recruit target)', () => {
    const state = buildOrg(BREE, [ELROND], [A_CHANCE_MEETING, EOWYN]);
    const bareShortEvent = viableActions(state, PLAYER_1, 'play-short-event')
      .filter(a => (a.action as { cardInstanceId?: CardInstanceId }).cardInstanceId
        === state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId);
    expect(bareShortEvent).toHaveLength(0);
  });

  // ── Rule 7: playable during any phase the company is at a site ──────────────

  test('the recruit action is offered during the movement/hazard phase', () => {
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BAG_END, characters: [ELROND] }], hand: [A_CHANCE_MEETING, EOWYN], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [FILLER] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...base, phaseState: makeMHState({ step: 'play-hazards', activeCompanyIndex: 0 }) };
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeDefined();

    const after = dispatch(state, recruit!.action);
    expect(getCharacter(after, RESOURCE_PLAYER, EOWYN)).toBeDefined();
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
    // M/H phase state is preserved (no organization bookkeeping leaked in).
    expect(after.phaseState.phase).toBe(Phase.MovementHazard);
  });

  // Regression: reported as never offered during the untap phase even with
  // the event and a valid non-Wizard recruit (Bilbo) in hand and the company
  // sitting at a qualifying Ruins & Lairs site with no pending
  // `destinationSite` — the untap phase handler unconditionally marked every
  // hand card not-playable, with no wiring to `recruitViaEventActions` at
  // all. CRF 22: "May be played on your turn during any phase the company is
  // at a site" includes the untap phase, since per rule 2.IV.5 a company
  // remains "at" its site for the whole of the untap phase (well before any
  // new destination is revealed during this turn's own movement/hazard
  // phase).
  test('the recruit action is offered during the untap phase', () => {
    const state = buildTestState({
      phase: Phase.Untap,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BANDIT_LAIR, characters: [GANDALF] }], hand: [A_CHANCE_MEETING, BILBO], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [FILLER] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;
    const bilboId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === BILBO)!.instanceId;

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => {
        const act = a.action as { characterInstanceId: CardInstanceId; viaEventInstanceId?: CardInstanceId };
        return act.viaEventInstanceId === eventId && act.characterInstanceId === bilboId;
      });
    expect(recruit).toBeDefined();

    const after = dispatch(state, recruit!.action);
    expect(getCharacter(after, RESOURCE_PLAYER, BILBO)).toBeDefined();
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
    expect(after.phaseState.phase).toBe(Phase.Untap);
  });

  // Regression: rule 2.IV.5 — a company is not considered "at" its site card
  // from the moment its new site is revealed until immediately prior to its
  // site phase. A company with a pending `destinationSite` (mid-movement in
  // its own movement/hazard phase) must not qualify for this recruit even
  // though `currentSite` still names a qualifying Free-hold/Border-hold/
  // Ruins & Lairs site — the engine previously ignored `destinationSite` and
  // allowed the recruit while the company was still in transit.
  test('the recruit action is NOT offered while the company is mid-movement (pending destinationSite)', () => {
    const base = buildTestState({
      phase: Phase.MovementHazard,
      activePlayer: PLAYER_1,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BAG_END, characters: [ELROND], destinationSite: MORIA }], hand: [A_CHANCE_MEETING, EOWYN], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [FILLER] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const state: GameState = { ...base, phaseState: makeMHState({ step: 'play-hazards', activeCompanyIndex: 0 }) };
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeUndefined();
  });

  test('the recruit action is offered during the site phase', () => {
    const state = buildSitePhaseState({ characters: [ELROND], site: BAG_END, hand: [A_CHANCE_MEETING, EOWYN] });
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeDefined();

    const after = dispatch(state, recruit!.action);
    expect(getCharacter(after, RESOURCE_PLAYER, EOWYN)).toBeDefined();
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
    expect(after.phaseState.phase).toBe(Phase.Site);
  });

  // Regression: rule 2.IV.5 — a company is "at" its site card for the entire
  // site phase, from immediately before the company's site phases begin, not
  // only once a company has committed to entering. `recruitViaEventActions`
  // was wired into the site phase's 'play-resources' step only, so at the
  // earlier 'enter-or-skip' decision window (before the company commits to
  // facing automatic-attacks) the event fell through to a bare "cannot be
  // played during this step" not-playable entry instead of offering the
  // recruit.
  test('the recruit action is offered before the company commits to entering the site (enter-or-skip step)', () => {
    const state = buildSitePhaseState({ characters: [ELROND], site: BAG_END, hand: [A_CHANCE_MEETING, EOWYN] });
    const beforeEntry: GameState = {
      ...state,
      phaseState: { ...state.phaseState, step: 'enter-or-skip', siteEntered: false },
    };
    const eventId = beforeEntry.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = computeLegalActions(beforeEntry, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeDefined();
  });

  // Regression: offering the recruit at the earlier steps is only half of it —
  // the select-company and enter-or-skip reducers rejected the play they had
  // just advertised ("Expected 'select-company' during select-company step,
  // got 'play-character'"), which ended 60 of 200 m/p bench games.
  test.each(['select-company', 'enter-or-skip'] as const)(
    'the recruit offered at the %s step is accepted and leaves the step unchanged',
    step => {
      const state = buildSitePhaseState({ characters: [ELROND], site: BAG_END, hand: [A_CHANCE_MEETING, EOWYN] });
      const early: GameState = {
        ...state,
        phaseState: { ...state.phaseState, step, siteEntered: false },
      };
      const eventId = early.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

      const recruit = computeLegalActions(early, PLAYER_1)
        .filter(a => a.viable && a.action.type === 'play-character')
        .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
      expect(recruit).toBeDefined();

      const after = dispatch(early, recruit!.action);
      expect(getCharacter(after, RESOURCE_PLAYER, EOWYN)).toBeDefined();
      expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
      expect(after.phaseState.phase).toBe(Phase.Site);
      expect((after.phaseState as { step?: string }).step).toBe(step);
    },
  );

  // Regression: at a qualifying site with a viable recruit available, the
  // event card itself must not also show up as a spurious not-playable
  // action. `computeLegalActions`' catchall `fillNotPlayable` only checked
  // `cardInstanceId`/`characterInstanceId` when deciding which hand cards
  // had no legal-action coverage; the recruit's `play-character` actions
  // reference the event card solely via `viaEventInstanceId`, so the event
  // looked uncovered and got tagged "cannot be played during this step"
  // alongside its real, viable recruit actions — confusing a client that
  // reads the not-playable entry for the card it selected.
  test('does not also produce a not-playable entry for the event card when a recruit is viable', () => {
    const state = buildOrg(BREE, [ELROND], [A_CHANCE_MEETING, EOWYN]);
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeDefined();

    const notPlayable = computeLegalActions(state, PLAYER_1)
      .filter(a => !a.viable && a.action.type === 'not-playable')
      .find(a => (a.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === eventId);
    expect(notPlayable).toBeUndefined();
  });

  // Regression: playing A Chance Meeting during the end-of-turn phase (with
  // a non-Wizard character in hand and the company at a qualifying site)
  // offered only a bare no-op play-short-event, discarding the card with no
  // recruit ever happening — CRF 22's "any phase the company is at a site"
  // ruling was not wired into the end-of-turn phase aggregator.
  test('the recruit action is offered during the end-of-turn phase, not a bare no-op discard', () => {
    const state = buildTestState({
      activePlayer: PLAYER_1,
      phase: Phase.EndOfTurn,
      recompute: true,
      players: [
        { id: PLAYER_1, companies: [{ site: BAG_END, characters: [ELROND] }], hand: [A_CHANCE_MEETING, EOWYN], siteDeck: [MORIA] },
        { id: PLAYER_2, companies: [{ site: LORIEN, characters: [FILLER] }], hand: [], siteDeck: [MORIA] },
      ],
    });
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const bareShortEvent = viableActions(state, PLAYER_1, 'play-short-event')
      .filter(a => (a.action as { cardInstanceId?: CardInstanceId }).cardInstanceId === eventId);
    expect(bareShortEvent).toHaveLength(0);

    const recruit = viableActions(state, PLAYER_1, 'play-character')
      .find(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toBeDefined();

    const after = dispatch(state, recruit!.action);
    expect(getCharacter(after, RESOURCE_PLAYER, EOWYN)).toBeDefined();
    expect(after.players[RESOURCE_PLAYER].discardPile.some(c => c.instanceId === eventId)).toBe(true);
    expect(after.phaseState.phase).toBe(Phase.EndOfTurn);
  });

  // ── Rule 8: company size maximum of seven (rule 2.II.3.1 / 2.II.3.1.1) ────────

  // Regression (game mxpsd2lp-jp3co3): during the site phase at Iron Hill
  // Dwarf-hold, A Chance Meeting brought Kíli into a company of Thorin II,
  // Bilbo, Óin, Ioreth, Pallando, Dáin II and Thráin II — size 7 (six full
  // characters plus a half-counting Hobbit, rounded up). The recruit joins
  // that company directly, so it must respect the non-haven maximum of seven.
  test('no recruit into a company already at the maximum size of seven away from a haven', () => {
    const state = buildSitePhaseState({
      characters: [THORIN_II, BILBO, OIN, IORETH, PALLANDO, DAIN_II, THRAIN_II],
      site: IRON_HILL_DWARF_HOLD,
      hand: [A_CHANCE_MEETING, KILI],
    });
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'play-character')
      .filter(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit).toHaveLength(0);
  });

  test('a recruit that brings the company exactly to size seven is still offered', () => {
    const state = buildSitePhaseState({
      characters: [THORIN_II, OIN, IORETH, PALLANDO, DAIN_II, THRAIN_II],
      site: IRON_HILL_DWARF_HOLD,
      hand: [A_CHANCE_MEETING, KILI],
    });
    const eventId = state.players[RESOURCE_PLAYER].hand.find(c => c.definitionId === A_CHANCE_MEETING)!.instanceId;

    const recruit = computeLegalActions(state, PLAYER_1)
      .filter(a => a.viable && a.action.type === 'play-character')
      .filter(a => (a.action as { viaEventInstanceId?: CardInstanceId }).viaEventInstanceId === eventId);
    expect(recruit.length).toBeGreaterThan(0);
  });
});
