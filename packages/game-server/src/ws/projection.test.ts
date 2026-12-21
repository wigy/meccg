/**
 * @module projection.test
 *
 * Regression tests for {@link projectPlayerView} — the redaction boundary that
 * turns the omniscient server state into a per-player view.
 */

import { describe, test, expect } from 'vitest';
import {
  createGame, createGameQuickStart, reduce, loadCardPool, Alignment, UNKNOWN_SITE, UNKNOWN_CARD, CardStatus, PALLANDO, THE_GREAT_HUNT,
} from '@meccg/shared';
import type {
  GameState, GameConfig, GameAction, PlayerId, CardDefinitionId, CardInstanceId, CompanyId, ViewCard,
} from '@meccg/shared';
import { projectPlayerView, projectReplayView, projectGodReplayView, projectSpectatorView } from './projection.js';

const ALICE = 'p1' as PlayerId;
const BOB = 'p2' as PlayerId;
const HIDDEN_HAVEN = 'wh-75' as CardDefinitionId;
const BALIN = 'tw-123' as CardDefinitionId;
const ARAGORN = 'tw-120' as CardDefinitionId;
const WORTHY_HILLS = 'as-142' as CardDefinitionId; // non-lair Ruins & Lairs in a wilderness region
const RIVENDELL = 'tw-258' as CardDefinitionId;
const GLAMDRING = 'tw-244' as CardDefinitionId; // hero-resource-item

const pool = loadCardPool();

/** Apply actions in sequence, throwing on the first rejected one. */
function run(state: GameState, actions: readonly GameAction[]): GameState {
  for (const action of actions) {
    const result = reduce(state, action);
    if (result.error) throw new Error(`Action ${action.type} failed: ${result.error}`);
    state = result.state;
  }
  return state;
}

/** Instance id of a freshly-minted draft-pool card for player `idx`. */
function draftInst(state: GameState, idx: number, defId: CardDefinitionId): CardInstanceId {
  const step = state.phaseState;
  if (step.phase !== 'setup' || step.setupStep.step !== 'character-draft') throw new Error('not in draft');
  const card = step.setupStep.draftState[idx].pool.find(c => c.definitionId === defId);
  if (!card) throw new Error(`draft card ${defId} not found for player ${idx}`);
  return card.instanceId;
}

/** Instance id of a card in player `idx`'s site deck. */
function siteInst(state: GameState, idx: number, defId: CardDefinitionId): CardInstanceId {
  const card = state.players[idx].siteDeck.find(c => c.definitionId === defId);
  if (!card) throw new Error(`site ${defId} not found for player ${idx}`);
  return card.instanceId;
}

/** Build a game paused mid-character-draft with Alice's Hidden Haven paired to Worthy Hills. */
function pairedHiddenHavenGame(): { state: GameState; hh: CardInstanceId; site: CardInstanceId } {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.FallenWizard,
        draftPool: [HIDDEN_HAVEN, BALIN], playDeck: [], siteDeck: [WORTHY_HILLS], sideboard: [] },
      // Bob keeps an extra pool card so his own draft pool stays non-empty after
      // his pick — otherwise the client's findSelfIndex (real-cards heuristic)
      // can't tell which side is his.
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [ARAGORN, BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  let state = createGame(config, pool);
  const hh = draftInst(state, 0, HIDDEN_HAVEN);
  state = run(state, [
    { type: 'draft-pick', player: ALICE, characterInstanceId: hh },
    { type: 'draft-pick', player: BOB, characterInstanceId: draftInst(state, 1, ARAGORN) },
  ]);
  const site = siteInst(state, 0, WORTHY_HILLS);
  state = run(state, [{ type: 'select-stage-resource-site', player: ALICE, stageResourceInstanceId: hh, siteInstanceId: site }]);
  return { state, hh, site };
}

/** Find a site card by instance id in a projected (possibly redacted) site deck. */
function findSite(deck: readonly ViewCard[], id: CardInstanceId): ViewCard | undefined {
  return deck.find(c => c.instanceId === id);
}

describe('Hidden Haven draft reveal (CRF 22: site is brought out when revealed)', () => {
  test('the opponent sees the paired site identity in their view of the drafter site deck', () => {
    const { state, site } = pairedHiddenHavenGame();
    const bobView = projectPlayerView(state, BOB);
    // Alice (the drafter) is Bob's opponent. Her paired site must be revealed.
    const revealed = findSite(bobView.opponent.siteDeck, site);
    expect(revealed?.definitionId).toBe(WORTHY_HILLS);
  });

  test('the rest of the drafter site deck stays hidden to the opponent', () => {
    // Add an un-paired second site to Alice's deck; it must remain UNKNOWN_SITE.
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.FallenWizard,
          draftPool: [HIDDEN_HAVEN, BALIN], playDeck: [], siteDeck: [WORTHY_HILLS, RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
          draftPool: [ARAGORN, BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    let state = createGame(config, pool);
    const hh = draftInst(state, 0, HIDDEN_HAVEN);
    state = run(state, [
      { type: 'draft-pick', player: ALICE, characterInstanceId: hh },
      { type: 'draft-pick', player: BOB, characterInstanceId: draftInst(state, 1, ARAGORN) },
    ]);
    const paired = siteInst(state, 0, WORTHY_HILLS);
    const other = siteInst(state, 0, RIVENDELL);
    state = run(state, [{ type: 'select-stage-resource-site', player: ALICE, stageResourceInstanceId: hh, siteInstanceId: paired }]);

    const bobView = projectPlayerView(state, BOB);
    expect(findSite(bobView.opponent.siteDeck, paired)?.definitionId).toBe(WORTHY_HILLS);
    expect(findSite(bobView.opponent.siteDeck, other)?.definitionId).toBe(UNKNOWN_SITE);
  });

  test('the drafter still sees their own paired site (unchanged)', () => {
    const { state, site } = pairedHiddenHavenGame();
    const aliceView = projectPlayerView(state, ALICE);
    expect(findSite(aliceView.self.siteDeck, site)?.definitionId).toBe(WORTHY_HILLS);
  });

  test('spectators see the brought-out site for the drafter', () => {
    const { state, site } = pairedHiddenHavenGame();
    const spec = projectSpectatorView(state);
    // Alice is players[0], projected as the spectator "self".
    expect(findSite(spec.self.siteDeck, site)?.definitionId).toBe(WORTHY_HILLS);
  });

  test('before any pairing, no site is revealed to the opponent', () => {
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.FallenWizard,
          draftPool: [HIDDEN_HAVEN, BALIN], playDeck: [], siteDeck: [WORTHY_HILLS], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
          draftPool: [ARAGORN, BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    let state = createGame(config, pool);
    const hh = draftInst(state, 0, HIDDEN_HAVEN);
    state = run(state, [{ type: 'draft-pick', player: ALICE, characterInstanceId: hh }]);
    const site = siteInst(state, 0, WORTHY_HILLS);
    const bobView = projectPlayerView(state, BOB);
    expect(findSite(bobView.opponent.siteDeck, site)?.definitionId).toBe(UNKNOWN_SITE);
  });
});

/**
 * A bare two-player game whose player 0 (Alice) holds a two-card hand: one card
 * recorded in `revealedInstances` (as a reveal effect such as Rolled down to
 * the Sea, wh-29, would leave it) and one that is not. The reveal itself is not
 * under test here — the projection's honouring of `revealedInstances` is.
 */
function gameWithPartlyRevealedAliceHand(): {
  state: GameState;
  known: CardInstanceId;
  secret: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const known = 'p1-hand-known' as CardInstanceId;
  const secret = 'p1-hand-secret' as CardInstanceId;
  const state: GameState = {
    ...base,
    players: [
      { ...base.players[0], hand: [
        { instanceId: known, definitionId: ARAGORN },
        { instanceId: secret, definitionId: BALIN },
      ] },
      base.players[1],
    ],
    revealedInstances: { ...base.revealedInstances, [known]: ARAGORN },
    handRevealedInstances: { ...base.handRevealedInstances, [known]: ARAGORN },
  };
  return { state, known, secret };
}

describe('Revealed opponent hand cards (wh-29 Rolled down to the Sea)', () => {
  test('a hand card recorded as revealed is visible to the opponent; the rest stay hidden', () => {
    const { state, known, secret } = gameWithPartlyRevealedAliceHand();
    const bobView = projectPlayerView(state, BOB);
    const handById = (id: CardInstanceId): ViewCard | undefined =>
      bobView.opponent.hand.find(c => c.instanceId === id);
    expect(handById(known)?.definitionId).toBe(ARAGORN);
    expect(handById(secret)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test("the drafter still sees their own full hand (unchanged)", () => {
    const { state, known, secret } = gameWithPartlyRevealedAliceHand();
    const aliceView = projectPlayerView(state, ALICE);
    const handById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.self.hand.find(c => c.instanceId === id);
    expect(handById(known)?.definitionId).toBe(ARAGORN);
    expect(handById(secret)?.definitionId).toBe(BALIN);
  });
});

/**
 * Regression for bug d28b5032a916311d (game msefhs53-znd4eu, seq 364):
 * Ill-favoured Fellow (wh-5) was played into a company — a public zone, so
 * `accrueRevealedInstances` recorded its identity in `revealedInstances` — and
 * later returned to Alice's hand by a CoE 2.II.8 general-influence-overflow
 * discard. Because `revealedInstances` is append-only, the stale entry
 * persisted, and `buildOpponentView` reused that same map for hand redaction,
 * so Bob's view kept showing the real card instead of `UNKNOWN_CARD` even
 * though the character was back in Alice's private hand. Unlike a genuine
 * hand-reveal effect, this instance was never explicitly revealed while
 * sitting in the hand, so it must not appear in `handRevealedInstances`.
 */
function gameWithCharacterReturnedToHandAfterOverflow(): {
  state: GameState;
  returned: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const returned = 'p1-overflow-returned' as CardInstanceId;
  // Simulate the pre-overflow state: the character sits in `characters` (a
  // public zone), so accrual has already recorded it in `revealedInstances`.
  const inPlay: GameState = {
    ...base,
    players: [
      { ...base.players[0], characters: {
        [returned]: {
          instanceId: returned, definitionId: ARAGORN, status: CardStatus.Untapped,
          items: [], allies: [], hazards: [], followers: [], controlledBy: 'general',
          effectiveStats: { prowess: 4, body: 6, directInfluence: 0, corruptionPoints: 0 },
        },
      } },
      base.players[1],
    ],
  };
  const revealed = { ...inPlay, revealedInstances: { ...inPlay.revealedInstances, [returned]: ARAGORN } };
  // Now the influence-overflow-discard settles: the character leaves
  // `characters` and lands back in hand — `revealedInstances` is untouched
  // (append-only), and no explicit hand-reveal ever touched this instance.
  const state: GameState = {
    ...revealed,
    players: [
      { ...revealed.players[0], characters: {}, hand: [{ instanceId: returned, definitionId: ARAGORN }] },
      revealed.players[1],
    ],
  };
  return { state, returned };
}

describe('A character returned to hand by influence overflow stays hidden (CoE 2.II.8)', () => {
  test("the opponent's view redacts it even though it was once publicly in play", () => {
    const { state, returned } = gameWithCharacterReturnedToHandAfterOverflow();
    const bobView = projectPlayerView(state, BOB);
    const handById = (id: CardInstanceId): ViewCard | undefined =>
      bobView.opponent.hand.find(c => c.instanceId === id);
    expect(handById(returned)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test("the owner still sees their own hand fully (unchanged)", () => {
    const { state, returned } = gameWithCharacterReturnedToHandAfterOverflow();
    const aliceView = projectPlayerView(state, ALICE);
    const handById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.self.hand.find(c => c.instanceId === id);
    expect(handById(returned)?.definitionId).toBe(ARAGORN);
  });
});

/**
 * A bare two-player game with Bob's discard pile holding two cards (an
 * earlier-discarded one, buried, and a most-recently-discarded one, on top).
 * Alice optionally controls Pallando (tw-175), whose CRF 22 errata reveals
 * only the top card of an opponent's discard pile.
 */
function gameWithBobDiscardPile(aliceControlsPallando: boolean): {
  state: GameState;
  buried: CardInstanceId;
  top: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [PALLANDO], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const buried = 'p2-discard-buried' as CardInstanceId;
  const top = 'p2-discard-top' as CardInstanceId;
  const pallandoInstance = 'p1-pallando' as CardInstanceId;
  const state: GameState = {
    ...base,
    players: [
      aliceControlsPallando
        ? {
          ...base.players[0],
          characters: {
            ...base.players[0].characters,
            [pallandoInstance]: {
              instanceId: pallandoInstance,
              definitionId: PALLANDO,
              status: CardStatus.Untapped,
              items: [],
              allies: [],
              hazards: [],
              followers: [],
              controlledBy: 'general',
            },
          },
        }
        : base.players[0],
      { ...base.players[1], discardPile: [
        { instanceId: buried, definitionId: ARAGORN },
        { instanceId: top, definitionId: BALIN },
      ] },
    ],
  };
  return { state, buried, top };
}

describe("Pallando reveals the top of an opponent's discard pile (CRF 22)", () => {
  test('controlling Pallando reveals only the most recently discarded card', () => {
    const { state, buried, top } = gameWithBobDiscardPile(true);
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(BALIN);
    expect(pileById(buried)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test('without Pallando in play, the opponent discard pile stays fully hidden', () => {
    const { state, buried, top } = gameWithBobDiscardPile(false);
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(UNKNOWN_CARD);
    expect(pileById(buried)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test("Bob still sees his own discard pile in full (unchanged)", () => {
    const { state, buried, top } = gameWithBobDiscardPile(true);
    const bobView = projectPlayerView(state, BOB);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      bobView.self.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(BALIN);
    expect(pileById(buried)?.definitionId).toBe(ARAGORN);
  });

  test('Pallando does not re-hide a buried card an effect has explicitly revealed (dm-46)', () => {
    // Regression: the Pallando override rebuilt the opponent's discard pile
    // from scratch via hiddenPileRevealTop, ignoring handRevealedInstances —
    // clobbering the base view's reveal of cards Aware of their Ways (dm-46)
    // had drawn for a pick, and reproducing the "anonymous face-down stack
    // with no click targets" soft-lock that 2dca72f48 fixed for the
    // non-Pallando case.
    const { state: base, buried, top } = gameWithBobDiscardPile(true);
    const state: GameState = {
      ...base,
      handRevealedInstances: { ...base.handRevealedInstances, [buried]: ARAGORN },
    };
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    // Top card via Pallando, buried card via the explicit reveal — both visible.
    expect(pileById(top)?.definitionId).toBe(BALIN);
    expect(pileById(buried)?.definitionId).toBe(ARAGORN);
  });
});

/**
 * Same fixture shape as {@link gameWithBobDiscardPile}, but Alice's reveal
 * source is The Great Hunt (wh-91) sitting in her `cardsInPlay` rather than
 * Pallando as a character. Unlike Pallando, Great Hunt's "thereafter, your
 * opponent discards face-up" applies to every discard, not just the most
 * recent — {@link sweepGreatHuntDiscards} records each newly discarded card
 * in `handRevealedInstances` as it happens, so the fixture stamps that map
 * directly to simulate cards the engine has (or hasn't) already swept.
 */
const GREAT_HUNT_DISCARD_BURIED = 'p2-discard-buried' as CardInstanceId;
const GREAT_HUNT_DISCARD_TOP = 'p2-discard-top' as CardInstanceId;

function gameWithBobDiscardPileAndGreatHunt(
  aliceControlsGreatHunt: boolean,
  swept: readonly CardInstanceId[] = [],
): {
  state: GameState;
  buried: CardInstanceId;
  top: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const buried = GREAT_HUNT_DISCARD_BURIED;
  const top = GREAT_HUNT_DISCARD_TOP;
  const greatHuntInstance = 'p1-great-hunt' as CardInstanceId;
  const discardPile = [
    { instanceId: buried, definitionId: ARAGORN },
    { instanceId: top, definitionId: BALIN },
  ];
  const state: GameState = {
    ...base,
    handRevealedInstances: {
      ...base.handRevealedInstances,
      ...Object.fromEntries(
        discardPile.filter(c => swept.includes(c.instanceId)).map(c => [c.instanceId, c.definitionId]),
      ),
    },
    players: [
      aliceControlsGreatHunt
        ? {
          ...base.players[0],
          cardsInPlay: [
            ...base.players[0].cardsInPlay,
            { instanceId: greatHuntInstance, definitionId: THE_GREAT_HUNT, status: CardStatus.Untapped },
          ],
        }
        : base.players[0],
      { ...base.players[1], discardPile },
    ],
  };
  return { state, buried, top };
}

describe('The Great Hunt (wh-91) reveals every discard the engine has swept', () => {
  test('controlling The Great Hunt reveals every card the engine has swept, not just the top', () => {
    const { state, buried, top } = gameWithBobDiscardPileAndGreatHunt(true, [GREAT_HUNT_DISCARD_BURIED, GREAT_HUNT_DISCARD_TOP]);
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(BALIN);
    expect(pileById(buried)?.definitionId).toBe(ARAGORN);
  });

  test('a discard from before The Great Hunt entered play (never swept) stays hidden even while later discards are visible', () => {
    const { state, buried, top } = gameWithBobDiscardPileAndGreatHunt(true, [GREAT_HUNT_DISCARD_TOP]);
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(BALIN);
    expect(pileById(buried)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test('without The Great Hunt in play, the opponent discard pile stays fully hidden', () => {
    const { state, buried, top } = gameWithBobDiscardPileAndGreatHunt(false);
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(top)?.definitionId).toBe(UNKNOWN_CARD);
    expect(pileById(buried)?.definitionId).toBe(UNKNOWN_CARD);
  });
});

/**
 * A bare two-player game whose player 1 (Bob) discard pile holds three cards.
 * Two are stamped into `handRevealedInstances`, simulating what
 * chain-reducer.ts's `revealInstances` call does when Aware of their Ways
 * (dm-46) resolves and reveals a random subset of the opponent's discard pile
 * to the card-player; the third card was never revealed and must stay hidden.
 */
function gameWithBobDiscardPileAndAwareOfTheirWaysReveal(): {
  state: GameState;
  revealedA: CardInstanceId;
  revealedB: CardInstanceId;
  unrevealed: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const revealedA = 'p2-discard-revealed-a' as CardInstanceId;
  const revealedB = 'p2-discard-revealed-b' as CardInstanceId;
  const unrevealed = 'p2-discard-unrevealed' as CardInstanceId;
  const discardPile = [
    { instanceId: unrevealed, definitionId: ARAGORN },
    { instanceId: revealedA, definitionId: BALIN },
    { instanceId: revealedB, definitionId: BALIN },
  ];
  const state: GameState = {
    ...base,
    handRevealedInstances: {
      ...base.handRevealedInstances,
      [revealedA]: BALIN,
      [revealedB]: BALIN,
    },
    players: [
      base.players[0],
      { ...base.players[1], discardPile },
    ],
  };
  return { state, revealedA, revealedB, unrevealed };
}

describe('Aware of their Ways (dm-46) reveals only the drawn discard cards (bug report 154f251aebe7e9f4)', () => {
  test('the card-player sees the identity of the revealed discard-pile cards; the rest stay hidden', () => {
    const { state, revealedA, revealedB, unrevealed } = gameWithBobDiscardPileAndAwareOfTheirWaysReveal();
    const aliceView = projectPlayerView(state, ALICE);
    const pileById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.opponent.discardPile.find(c => c.instanceId === id);
    expect(pileById(revealedA)?.definitionId).toBe(BALIN);
    expect(pileById(revealedB)?.definitionId).toBe(BALIN);
    expect(pileById(unrevealed)?.definitionId).toBe(UNKNOWN_CARD);
  });
});

/**
 * A bare two-player game whose player 0 (Alice) has two cards sitting on top
 * of her play deck: one recorded in `revealedInstances` (as Revealed to all
 * Watchers, dm-85, leaves the set-aside cards it places back on the deck top
 * for the player to order) and one that is not.
 */
function gameWithPartlyRevealedAliceDeckTop(): {
  state: GameState;
  known: CardInstanceId;
  secret: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const known = 'p1-deck-known' as CardInstanceId;
  const secret = 'p1-deck-secret' as CardInstanceId;
  const state: GameState = {
    ...base,
    players: [
      { ...base.players[0], playDeck: [
        { instanceId: known, definitionId: ARAGORN },
        { instanceId: secret, definitionId: BALIN },
      ] },
      base.players[1],
    ],
    revealedInstances: { ...base.revealedInstances, [known]: ARAGORN },
    handRevealedInstances: { ...base.handRevealedInstances, [known]: ARAGORN },
  };
  return { state, known, secret };
}

describe('Revealed play-deck-top cards (dm-85 Revealed to all Watchers)', () => {
  // A card that was public earlier (played, then discarded) and has since been
  // shuffled back into the play deck by deck exhaustion stays in the monotonic
  // public record (revealedInstances), but the reshuffle cleared its deck
  // reveal. The owner must not see where it now sits in their deck.
  test('a once-public card shuffled back into the owner\'s deck is masked in their own view', () => {
    const { state, secret } = gameWithPartlyRevealedAliceDeckTop();
    const reshuffled: GameState = {
      ...state,
      revealedInstances: { ...state.revealedInstances, [secret]: BALIN },
    };
    const aliceView = projectPlayerView(reshuffled, ALICE);
    expect(aliceView.self.playDeck.find(c => c.instanceId === secret)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test('the deck owner sees the revealed top card so they can choose its order; the rest stay hidden', () => {
    const { state, known, secret } = gameWithPartlyRevealedAliceDeckTop();
    const aliceView = projectPlayerView(state, ALICE);
    const deckById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.self.playDeck.find(c => c.instanceId === id);
    expect(deckById(known)?.definitionId).toBe(ARAGORN);
    expect(deckById(secret)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test('the opponent also sees the revealed top card (it was made public when revealed)', () => {
    const { state, known, secret } = gameWithPartlyRevealedAliceDeckTop();
    const bobView = projectPlayerView(state, BOB);
    const deckById = (id: CardInstanceId): ViewCard | undefined =>
      bobView.opponent.playDeck.find(c => c.instanceId === id);
    expect(deckById(known)?.definitionId).toBe(ARAGORN);
    // The still-secret card is masked, and its real instance id is not sent
    // (masked opponent deck cards carry positional stand-in ids).
    expect(deckById(secret)).toBeUndefined();
    expect(bobView.opponent.playDeck.some(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });
});

/**
 * Regression for bug report 21880899decf2c40 (game msyie3gw-umgdub): Mistress
 * Lobelia (dm-178) grants "Tap to search your discard pile or play deck for
 * any one item, ally, or faction playable at her current site." The
 * `enqueue-pending-fetch` grant-action apply queues a `fetch-to-deck` pending
 * effect with `deck` among its sources but never records the matching
 * candidate in any reveal ledger, so `buildSelfView`'s play-deck redaction
 * kept it as `UNKNOWN_CARD` — the pile browser then had nothing to
 * distinguish, so it fell back to rendering a non-interactive stack of card
 * backs. The player reported being unable to see or pick a card at all, only
 * able to "abort this situation" via the auto-generated decline.
 *
 * Builds a bare state with a `fetch-to-deck` pending effect (sources `deck`
 * and `discard-pile`, matching only `hero-resource-item`) directly active for
 * Alice, with one matching card (Glamdring) and one non-matching card (Balin,
 * a character) sitting in her play deck.
 */
function gameWithPendingDeckSearchFetch(): {
  state: GameState;
  matching: CardInstanceId;
  nonMatching: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const matching = 'p1-deck-glamdring' as CardInstanceId;
  const nonMatching = 'p1-deck-balin' as CardInstanceId;
  const sourceCard = 'p1-lobelia' as CardInstanceId;
  const state: GameState = {
    ...base,
    activePlayer: ALICE,
    players: [
      { ...base.players[0], playDeck: [
        { instanceId: matching, definitionId: GLAMDRING },
        { instanceId: nonMatching, definitionId: BALIN },
      ] },
      base.players[1],
    ],
    pendingEffects: [
      {
        type: 'card-effect',
        cardInstanceId: sourceCard,
        effect: {
          type: 'fetch-to-deck',
          source: ['deck', 'discard-pile'],
          filter: { cardType: { $in: ['hero-resource-item'] } },
          count: 1,
          shuffle: true,
          to: 'hand',
        },
      },
    ],
  };
  return { state, matching, nonMatching };
}

describe('Mistress Lobelia-style grant-action deck fetch (bug 21880899decf2c40)', () => {
  test('the play-deck candidate a viable fetch-from-pile action targets is unmasked to its owner', () => {
    const { state, matching, nonMatching } = gameWithPendingDeckSearchFetch();
    const aliceView = projectPlayerView(state, ALICE);
    const deckById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.self.playDeck.find(c => c.instanceId === id);
    expect(deckById(matching)?.definitionId).toBe(GLAMDRING);
    expect(deckById(nonMatching)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test('the offered fetch-from-pile action targets the unmasked candidate', () => {
    const { state, matching } = gameWithPendingDeckSearchFetch();
    const aliceView = projectPlayerView(state, ALICE);
    const offered = aliceView.legalActions.some(
      ea => ea.viable && ea.action.type === 'fetch-from-pile'
        && ea.action.cardInstanceId === matching && ea.action.source === 'deck',
    );
    expect(offered).toBe(true);
  });

  test("the opponent's view of their own irrelevant play deck is unaffected (unchanged)", () => {
    const { state } = gameWithPendingDeckSearchFetch();
    const bobView = projectPlayerView(state, BOB);
    expect(bobView.opponent.playDeck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });
});

describe('Old Cache tap-take-item deck search (bug d43809ad260bf4fa)', () => {
  const companyId = 'company-p1-0' as CompanyId;
  const taker = 'p1-taker' as CardInstanceId;

  /** Alice resolves a `tap-take-item` effect allowing a play-deck pick, with one matching and one other deck card. */
  function gameWithPendingTapTakeItem(): { state: GameState; matching: CardInstanceId; nonMatching: CardInstanceId } {
    const { state, matching, nonMatching } = gameWithPendingDeckSearchFetch();
    const site = { instanceId: 'p1-site' as CardInstanceId, definitionId: RIVENDELL, status: CardStatus.Tapped };
    return {
      matching,
      nonMatching,
      state: {
        ...state,
        players: [
          {
            ...state.players[0],
            characters: {
              [taker as string]: { instanceId: taker, definitionId: ARAGORN, status: CardStatus.Untapped, items: [], allies: [], hazards: [] },
            } as unknown as GameState['players'][0]['characters'],
            companies: [{ id: companyId, characters: [taker], currentSite: site, onGuardCards: [] } as unknown as GameState['players'][0]['companies'][0]],
          },
          state.players[1],
        ],
        pendingEffects: [{
          type: 'card-effect',
          cardInstanceId: 'p1-old-cache' as CardInstanceId,
          companyId,
          effect: {
            type: 'tap-take-item',
            source: ['deck'],
            count: 2,
            filter: { cardType: 'hero-resource-item' },
          },
        }],
      },
    };
  }

  test('the play-deck item a tap-take-item action targets is unmasked to its owner only', () => {
    const { state, matching, nonMatching } = gameWithPendingTapTakeItem();
    const aliceView = projectPlayerView(state, ALICE);
    expect(aliceView.legalActions.some(
      ea => ea.viable && ea.action.type === 'tap-take-item' && ea.action.cardInstanceId === matching,
    )).toBe(true);
    const deckById = (id: CardInstanceId): ViewCard | undefined =>
      aliceView.self.playDeck.find(c => c.instanceId === id);
    expect(deckById(matching)?.definitionId).toBe(GLAMDRING);
    expect(deckById(nonMatching)?.definitionId).toBe(UNKNOWN_CARD);
    expect(projectPlayerView(state, BOB).opponent.playDeck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });
});

describe('Spectator redaction of draft hidden information', () => {
  const LEGOLAS = 'tw-158' as CardDefinitionId;

  function draftGame(): GameState {
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
          draftPool: [ARAGORN, BALIN], favourites: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
          draftPool: [LEGOLAS, BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    return createGame(config, pool);
  }

  test('spectators do not see either player\'s favourites during the character draft', () => {
    // Regression: the spectator redact helper spread the draft state and
    // replaced only pool/currentPick, keeping `favourites` — the players'
    // declared starting-company plan, which the player projection strips
    // from the opponent's copy.
    const state = draftGame();
    const spec = projectSpectatorView(state);
    const ps = spec.phaseState;
    if (ps.phase !== 'setup' || ps.setupStep.step !== 'character-draft') throw new Error('not in draft');
    expect(ps.setupStep.draftState[0].favourites).toBeUndefined();
    expect(ps.setupStep.draftState[1].favourites).toBeUndefined();
    // The pools stay hidden as before.
    expect(ps.setupStep.draftState[0].pool.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });

  test('spectators do not see either player\'s remaining pool during the character deck draft', () => {
    // Regression: redactPhaseForSpectator early-returned unchanged for the
    // character-deck-draft step, shipping both players' remainingPool with
    // real definition IDs — hidden future play-deck contents the player
    // projection hides from the opponent.
    let state = draftGame();
    state = run(state, [
      { type: 'draft-pick', player: ALICE, characterInstanceId: draftInst(state, 0, ARAGORN) },
      { type: 'draft-pick', player: BOB, characterInstanceId: draftInst(state, 1, LEGOLAS) },
      { type: 'draft-stop', player: ALICE },
      { type: 'draft-stop', player: BOB },
    ]);
    // Advance through the item draft if present (no pool items → may auto-skip).
    if (state.phaseState.phase === 'setup' && state.phaseState.setupStep.step === 'item-draft') {
      state = run(state, [
        { type: 'pass', player: ALICE },
        { type: 'pass', player: BOB },
      ]);
    }
    if (state.phaseState.phase !== 'setup' || state.phaseState.setupStep.step !== 'character-deck-draft') {
      throw new Error(`expected character-deck-draft, got ${JSON.stringify(state.phaseState.phase)}`);
    }

    const spec = projectSpectatorView(state);
    const ps = spec.phaseState;
    if (ps.phase !== 'setup' || ps.setupStep.step !== 'character-deck-draft') throw new Error('projection changed step');
    for (const seat of [0, 1] as const) {
      const poolCards = ps.setupStep.deckDraftState[seat].remainingPool;
      expect(poolCards.length).toBeGreaterThan(0);
      expect(poolCards.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    }
  });
});

describe('Item-draft redaction of undrafted pool characters', () => {
  const LEGOLAS = 'tw-158' as CardDefinitionId;

  const DAGGER = 'tw-206' as CardDefinitionId; // minor item — keeps the item-draft step from auto-skipping

  /** Game advanced to the item-draft step with one undrafted pool character each. */
  function itemDraftGame(): GameState {
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
          draftPool: [ARAGORN, BALIN, DAGGER], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
          draftPool: [LEGOLAS, BALIN, DAGGER], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    let state = createGame(config, pool);
    state = run(state, [
      { type: 'draft-pick', player: ALICE, characterInstanceId: draftInst(state, 0, ARAGORN) },
      { type: 'draft-pick', player: BOB, characterInstanceId: draftInst(state, 1, LEGOLAS) },
      { type: 'draft-stop', player: ALICE },
      { type: 'draft-stop', player: BOB },
    ]);
    if (state.phaseState.phase !== 'setup' || state.phaseState.setupStep.step !== 'item-draft') {
      throw new Error(`expected item-draft, got ${JSON.stringify(state.phaseState)}`);
    }
    return state;
  }

  test("the opponent's undrafted pool characters are hidden during the item draft", () => {
    // Regression: redactPhaseForPlayer had no item-draft branch, so the
    // step-level remainingPool — the very cards the next step shuffles into
    // the opponent's play deck (CoE 1.8) — was shipped with real definition
    // IDs. The previous step hid them as the draft pool and the next step
    // hides them as the deck-draft remainingPool; this step must too.
    const state = itemDraftGame();
    const aliceView = projectPlayerView(state, ALICE);
    const ps = aliceView.phaseState;
    if (ps.phase !== 'setup' || ps.setupStep.step !== 'item-draft') throw new Error('projection changed step');
    // Bob's leftover pool (seat 1) is hidden…
    expect(ps.setupStep.remainingPool[1].length).toBeGreaterThan(0);
    expect(ps.setupStep.remainingPool[1].every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    // …while Alice still sees her own.
    expect(ps.setupStep.remainingPool[0].some(c => c.definitionId === BALIN)).toBe(true);
  });

  test('spectators see neither remaining pool during the item draft', () => {
    const state = itemDraftGame();
    const spec = projectSpectatorView(state);
    const ps = spec.phaseState;
    if (ps.phase !== 'setup' || ps.setupStep.step !== 'item-draft') throw new Error('projection changed step');
    for (const seat of [0, 1] as const) {
      expect(ps.setupStep.remainingPool[seat].length).toBeGreaterThan(0);
      expect(ps.setupStep.remainingPool[seat].every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    }
  });
});

describe('Game ID exposed in the player view (for locating a save when filing a bug report)', () => {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.FallenWizard,
        draftPool: [HIDDEN_HAVEN, BALIN], playDeck: [], siteDeck: [WORTHY_HILLS], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [ARAGORN, BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const state = createGame(config, pool);

  test('a player view carries the same gameId as the underlying state', () => {
    const aliceView = projectPlayerView(state, ALICE);
    expect(aliceView.gameId).toBe(state.gameId);
  });

  test('a spectator view also carries the gameId', () => {
    const spectatorView = projectSpectatorView(state);
    expect(spectatorView.gameId).toBe(state.gameId);
  });
});

/**
 * A spectator watches a live game. On-guard cards sitting on the bottom
 * player's (p1's) companies were placed face-down by the OPPONENT — hidden
 * information no watcher may see the identity of until it is revealed. The
 * spectator "self" view is built from p1's raw companies, so without
 * redaction it leaks those face-down cards.
 */
describe('spectator on-guard redaction', () => {
  const ON_GUARD_HIDDEN = 'og-hidden' as CardInstanceId;
  const ON_GUARD_SHOWN = 'og-shown' as CardInstanceId;

  function gameWithOnGuardOnAlice(): GameState {
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Wizard, draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard, draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    const base = createGame(config, pool);
    // A minimal company on Alice bearing one unrevealed and one revealed
    // on-guard card. Only the fields the projection reads are populated.
    const company = {
      id: 'alice-co' as unknown,
      characters: [],
      currentSite: null,
      siteCardOwned: false,
      destinationSite: null,
      movementPath: [],
      moved: false,
      onGuardCards: [
        { instanceId: ON_GUARD_HIDDEN, definitionId: BALIN, revealed: false },
        { instanceId: ON_GUARD_SHOWN, definitionId: ARAGORN, revealed: true },
      ],
    };
    return {
      ...base,
      players: [
        { ...base.players[0], companies: [company] },
        base.players[1],
      ],
    } as unknown as GameState;
  }

  test('a spectator sees a face-down on-guard card as UNKNOWN_CARD, not its identity', () => {
    const spec = projectSpectatorView(gameWithOnGuardOnAlice());
    const og = spec.self.companies[0].onGuardCards;
    const hidden = og.find(c => c.instanceId === ON_GUARD_HIDDEN);
    const shown = og.find(c => c.instanceId === ON_GUARD_SHOWN);
    expect(hidden?.definitionId).toBe(UNKNOWN_CARD);
    // A revealed on-guard card is public and keeps its identity.
    expect(shown?.definitionId).toBe(ARAGORN);
  });
});

/**
 * A face-down agent belongs to the bottom player (p1), so buildSelfView would
 * show it in full — but a spectator is not its owner. Its card identity, the
 * cards it carries, and the sites it has visited are hidden information until
 * the agent is revealed; only that an agent exists (and how many sites it
 * holds) is public.
 */
describe('spectator face-down agent redaction', () => {
  const AGENT_CO = 'agent-co' as unknown;
  const AGENT_CHAR = 'agent-char-inst' as CardInstanceId;
  const VISITED_SITE = 'agent-visited-site' as CardInstanceId;

  function gameWithAgentOnAlice(revealed: boolean): GameState {
    const config: GameConfig = {
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Ringwraith, draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard, draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 42,
    };
    const base = createGame(config, pool);
    const agent = {
      id: AGENT_CO,
      character: {
        instanceId: AGENT_CHAR, definitionId: BALIN, status: CardStatus.Untapped,
        items: [], allies: [], hazards: [], followers: [], controlledBy: 'general',
      },
      revealed,
      siteStack: [{ instanceId: VISITED_SITE, definitionId: RIVENDELL, status: CardStatus.Untapped }],
      remainingActions: 1,
      inPlayAtTurnStart: true,
      attackedThisSitePhase: false,
      discardAtEndOfTurn: false,
    };
    return {
      ...base,
      players: [
        { ...base.players[0], agents: [agent] },
        base.players[1],
      ],
    } as unknown as GameState;
  }

  test('a spectator cannot see a face-down agent\'s identity or the sites it visited', () => {
    const spec = projectSpectatorView(gameWithAgentOnAlice(false));
    const agent = spec.self.agents[0];
    expect(agent.revealed).toBe(false);
    expect(agent.character.definitionId).toBe(UNKNOWN_CARD);
    // The count of visited sites is public; their identity is not.
    expect(agent.siteStack).toHaveLength(1);
    expect(agent.siteStack[0].definitionId).toBe(UNKNOWN_SITE);
  });

  test('a revealed agent is public and keeps its identity', () => {
    const spec = projectSpectatorView(gameWithAgentOnAlice(true));
    const agent = spec.self.agents[0];
    expect(agent.character.definitionId).toBe(BALIN);
    expect(agent.siteStack[0].definitionId).toBe(RIVENDELL);
  });
});

describe("The opponent's revealed cards are remembered (revealedInstances)", () => {
  // A played card sinks face down into a discard pile the view redacts, but
  // its identity was public when it was played. The view carries that memory
  // as `opponent.revealedCards`, restricted to cards the opponent owns.
  test('lists the opponent\'s once-public cards, even from the redacted discard pile', () => {
    const { state } = gameWithBobDiscardPile(false);
    // Engine-minted instance IDs are `<owner>-<n>` (see `ownerOf`).
    const played = 'p2-901' as CardInstanceId;
    const neverShown = 'p2-902' as CardInstanceId;
    const mine = 'p1-903' as CardInstanceId;
    const remembered: GameState = {
      ...state,
      players: [state.players[0], { ...state.players[1], discardPile: [
        { instanceId: played, definitionId: ARAGORN },
        { instanceId: neverShown, definitionId: BALIN },
      ] }],
      revealedInstances: { ...state.revealedInstances, [played]: ARAGORN, [mine]: BALIN },
    };
    const aliceView = projectPlayerView(remembered, ALICE);
    // The discard pile itself stays redacted...
    expect(aliceView.opponent.discardPile.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    // ...but the card that was public is remembered, and only Bob's cards are.
    const revealed = aliceView.opponent.revealedCards ?? [];
    expect(revealed).toContainEqual({ instanceId: played, definitionId: ARAGORN });
    expect(revealed.some(c => c.instanceId === neverShown)).toBe(false);
    expect(revealed.some(c => c.instanceId === mine)).toBe(false);
  });

  // Regression (sim leak check): once a remembered card went back into a
  // private zone — shuffled into the play deck by deck exhaustion, or returned
  // to hand — its real instance id in the record could be paired with the
  // masked hand/deck entries (which keep their instance ids), revealing the
  // card in hand and its position in a shuffled deck.
  test('a remembered card now in the opponent\'s hand or play deck keeps its identity but not its instance id', () => {
    const { state } = gameWithBobDiscardPile(false);
    const inDeck = 'p2-911' as CardInstanceId;
    const inHand = 'p2-912' as CardInstanceId;
    const shownInHand = 'p2-913' as CardInstanceId;
    const remembered: GameState = {
      ...state,
      players: [state.players[0], {
        ...state.players[1],
        playDeck: [{ instanceId: inDeck, definitionId: ARAGORN }, ...state.players[1].playDeck],
        hand: [{ instanceId: inHand, definitionId: BALIN }, { instanceId: shownInHand, definitionId: ARAGORN }],
      }],
      revealedInstances: { ...state.revealedInstances, [inDeck]: ARAGORN, [inHand]: BALIN, [shownInHand]: ARAGORN },
      // An explicit reveal of that hand card (e.g. Rolled down to the Sea).
      handRevealedInstances: { ...state.handRevealedInstances, [shownInHand]: ARAGORN },
    };
    const aliceView = projectPlayerView(remembered, ALICE);
    const revealed = aliceView.opponent.revealedCards ?? [];

    // The identities are still remembered…
    expect(revealed.filter(c => c.definitionId === ARAGORN)).toHaveLength(2);
    expect(revealed.some(c => c.definitionId === BALIN)).toBe(true);
    // …but no entry can be matched to the masked deck / hand card.
    expect(revealed.some(c => c.instanceId === inDeck)).toBe(false);
    expect(revealed.some(c => c.instanceId === inHand)).toBe(false);
    expect(aliceView.opponent.playDeck.some(c => c.instanceId === inDeck)).toBe(false);
    // A card an effect explicitly revealed in hand stays linked.
    expect(revealed).toContainEqual({ instanceId: shownInHand, definitionId: ARAGORN });
  });

  // Regression (sim leak check, seed 109102): a magic card Akhôrahil (le-51)
  // shuffles back into the deck at declaration is also a public chain entry;
  // its real id in the masked deck revealed where it now sits.
  test('masked opponent play-deck cards carry positional stand-in ids, not their real instance ids', () => {
    const { state } = gameWithBobDiscardPile(false);
    const onChainAndInDeck = 'p2-931' as CardInstanceId;
    const other = 'p2-932' as CardInstanceId;
    const withDeck: GameState = {
      ...state,
      players: [state.players[0], {
        ...state.players[1],
        playDeck: [{ instanceId: other, definitionId: BALIN }, { instanceId: onChainAndInDeck, definitionId: ARAGORN }],
      }],
      revealedInstances: { ...state.revealedInstances, [onChainAndInDeck]: ARAGORN },
    };
    const deck = projectPlayerView(withDeck, ALICE).opponent.playDeck;
    expect(deck).toHaveLength(2);
    expect(deck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    expect(deck.some(c => c.instanceId === onChainAndInDeck || c.instanceId === other)).toBe(false);
  });

  test('a remembered card now in the opponent\'s sideboard or face down on-guard is not linked by instance id', () => {
    const { state } = gameWithBobDiscardPile(false);
    const inSideboard = 'p2-921' as CardInstanceId;
    const onGuard = 'p2-922' as CardInstanceId;
    const aliceCompany = state.players[0].companies[0];
    const remembered: GameState = {
      ...state,
      players: [
        {
          ...state.players[0],
          companies: [
            { ...aliceCompany, onGuardCards: [{ instanceId: onGuard, definitionId: BALIN, revealed: false }] },
            ...state.players[0].companies.slice(1),
          ],
        },
        { ...state.players[1], sideboard: [{ instanceId: inSideboard, definitionId: ARAGORN }] },
      ],
      revealedInstances: { ...state.revealedInstances, [inSideboard]: ARAGORN, [onGuard]: BALIN },
    };
    const revealed = projectPlayerView(remembered, ALICE).opponent.revealedCards ?? [];

    expect(revealed.some(c => c.definitionId === ARAGORN)).toBe(true);
    expect(revealed.some(c => c.definitionId === BALIN)).toBe(true);
    expect(revealed.some(c => c.instanceId === inSideboard)).toBe(false);
    expect(revealed.some(c => c.instanceId === onGuard)).toBe(false);
  });
});

describe('Movement preview is private to its owner', () => {
  const QS_RIVENDELL = 'tw-421' as CardDefinitionId; // hero haven
  const QS_BREE = 'tw-378' as CardDefinitionId; // border-hold, nearest haven Rivendell
  const QS_LORIEN = 'tw-408' as CardDefinitionId;
  const quickStart = (): GameState => createGameQuickStart({
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard, startingCharacters: [ARAGORN],
        playDeck: [], siteDeck: [QS_RIVENDELL, QS_BREE], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard, startingCharacters: [BALIN],
        playDeck: [], siteDeck: [QS_LORIEN, QS_BREE], sideboard: [] },
    ],
    seed: 7,
  }, pool);

  test('the owner sees a preview for each of their own companies', () => {
    const state = quickStart();
    const view = projectPlayerView(state, ALICE);
    const companyId = state.players[0].companies[0].id as string;
    expect(Object.keys(view.self.movementPreview ?? {})).toEqual([companyId]);
    const bree = state.players[0].siteDeck.find(c => c.definitionId === QS_BREE)!;
    expect(view.self.movementPreview?.[companyId].destinations.some(d => d.instanceId === bree.instanceId)).toBe(true);
  });

  test("a player's view never carries the opponent's preview", () => {
    const state = quickStart();
    const view = projectPlayerView(state, BOB);
    const aliceCompany = state.players[0].companies[0].id as string;
    expect(view.self.movementPreview?.[aliceCompany]).toBeUndefined();
    expect(JSON.stringify(view.opponent)).not.toContain('movementPreview');
  });

  test('spectator and replay views carry no preview', () => {
    const state = quickStart();
    expect(projectSpectatorView(state).self.movementPreview).toBeUndefined();
    expect(projectReplayView(state, ALICE).self.movementPreview).toBeUndefined();
  });

  test('no preview during setup', () => {
    const state = createGame({
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Wizard, draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard, draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      ],
      seed: 3,
    }, pool);
    expect(projectPlayerView(state, ALICE).self.movementPreview).toBeUndefined();
  });
});

/**
 * Regression for bug report 5c0f64e61057c7f1 (game mxr9odh1-5lfetw, seq 773):
 * Mirror of Galadriel (tw-282) — "choose to look at the top five cards of any
 * one play deck". The chosen deck used to be shuffled at once, so the player
 * never saw the cards. A `peek-deck-view` pending resolution now holds the
 * look open, and its `finish-peek-deck` legal action unmasks the looked-at
 * cards in the looking player's view only.
 */
function gameWithPeekDeckView(deckOwnerIndex: number): {
  state: GameState;
  looked: CardInstanceId;
  below: CardInstanceId;
} {
  const config: GameConfig = {
    players: [
      { id: ALICE, name: 'Alice', alignment: Alignment.Wizard,
        draftPool: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
      { id: BOB, name: 'Bob', alignment: Alignment.Wizard,
        draftPool: [BALIN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [] },
    ],
    seed: 42,
  };
  const base = createGame(config, pool);
  const prefix = deckOwnerIndex === 0 ? 'p1' : 'p2';
  const looked = `${prefix}-deck-glamdring` as CardInstanceId;
  const below = `${prefix}-deck-balin` as CardInstanceId;
  const players = base.players.map((p, i) => i !== deckOwnerIndex ? p : {
    ...p,
    playDeck: [
      { instanceId: looked, definitionId: GLAMDRING },
      { instanceId: below, definitionId: BALIN },
    ],
  }) as unknown as GameState['players'];
  const state: GameState = {
    ...base,
    activePlayer: ALICE,
    players,
    pendingResolutions: [{
      id: 'r-peek' as GameState['pendingResolutions'][number]['id'],
      source: 'p1-mirror' as CardInstanceId,
      actor: ALICE,
      scope: { kind: 'phase', phase: base.phaseState.phase },
      kind: {
        type: 'peek-deck-view',
        deckOwnerIndex,
        lookedInstanceIds: [looked],
        sourceDefinitionId: 'tw-282' as CardDefinitionId,
      },
    }],
  };
  return { state, looked, below };
}

describe('Mirror of Galadriel deck look (bug 5c0f64e61057c7f1)', () => {
  test('looking at your own deck unmasks the looked-at card to you; the rest stay hidden', () => {
    const { state, looked, below } = gameWithPeekDeckView(0);
    const aliceView = projectPlayerView(state, ALICE);
    expect(aliceView.legalActions.some(ea => ea.viable && ea.action.type === 'finish-peek-deck')).toBe(true);
    const byId = (id: CardInstanceId): ViewCard | undefined => aliceView.self.playDeck.find(c => c.instanceId === id);
    expect(byId(looked)?.definitionId).toBe(GLAMDRING);
    expect(byId(below)?.definitionId).toBe(UNKNOWN_CARD);
  });

  test("the opponent does not see the card you look at in your deck", () => {
    const { state, looked } = gameWithPeekDeckView(0);
    const bobView = projectPlayerView(state, BOB);
    expect(bobView.opponent.playDeck.some(c => c.instanceId === looked)).toBe(false);
    expect(bobView.opponent.playDeck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });

  test("looking at the opponent's deck unmasks the looked-at card in your view of it", () => {
    const { state, looked, below } = gameWithPeekDeckView(1);
    const aliceView = projectPlayerView(state, ALICE);
    expect(aliceView.opponent.playDeck[0]).toEqual({ instanceId: looked, definitionId: GLAMDRING });
    expect(aliceView.opponent.playDeck[1].definitionId).toBe(UNKNOWN_CARD);
    expect(aliceView.opponent.playDeck.some(c => c.instanceId === below)).toBe(false);
    // The deck owner learns nothing new about their own deck.
    const bobView = projectPlayerView(state, BOB);
    expect(bobView.self.playDeck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });
});

describe('projectGodReplayView', () => {
  const GLAM = GLAMDRING;
  const SITE = 'tw-421' as CardDefinitionId;
  const godState = (): GameState => {
    const base = createGameQuickStart({
      players: [
        { id: ALICE, name: 'Alice', alignment: Alignment.Wizard, startingCharacters: [ARAGORN],
          playDeck: [], siteDeck: [SITE], sideboard: [] },
        { id: BOB, name: 'Bob', alignment: Alignment.Wizard, startingCharacters: [BALIN],
          playDeck: [], siteDeck: [SITE], sideboard: [] },
      ],
      seed: 7,
    }, pool);
    const bob = base.players[1];
    const card = (id: string, def: CardDefinitionId) => ({ instanceId: id as CardInstanceId, definitionId: def });
    return {
      ...base,
      players: [
        base.players[0],
        {
          ...bob,
          hand: [card('p2-901', GLAM)],
          playDeck: [card('p2-902', ARAGORN), card('p2-903', BALIN)],
          discardPile: [card('p2-904', GLAM)],
          sideboard: [card('p2-905', ARAGORN)],
          siteDeck: [card('p2-906', RIVENDELL)],
          companies: bob.companies.map((c, i) => i === 0
            ? { ...c, onGuardCards: [{ ...card('p2-907', BALIN), revealed: false }] }
            : c),
        },
      ],
    };
  };

  test("reveals the opponent's hidden piles with real ids, in deck order", () => {
    const view = projectGodReplayView(godState(), ALICE);
    expect(view.opponent.hand.map(c => c.definitionId)).toEqual([GLAM]);
    expect(view.opponent.playDeck.map(c => [c.instanceId, c.definitionId])).toEqual([['p2-902', ARAGORN], ['p2-903', BALIN]]);
    expect(view.opponent.siteDeck.map(c => c.definitionId)).toEqual([RIVENDELL]);
    expect(view.opponent.sideboard.map(c => c.definitionId)).toEqual([ARAGORN]);
    expect(view.opponent.discardPile.map(c => c.definitionId)).toEqual([GLAM]);
    expect(view.opponent.companies[0].onGuardCards.map(c => c.definitionId)).toEqual([BALIN]);
    expect(view.opponent.companies[0].onGuardCards.every(c => (c as { revealed?: boolean }).revealed === true)).toBe(true);
    expect(view.legalActions).toEqual([]);
  });

  test("reveals the self slot's play deck and on-guard cards, and replay still redacts", () => {
    const base = godState();
    const alice = base.players[0];
    const state: GameState = {
      ...base,
      players: [
        {
          ...alice,
          playDeck: [{ instanceId: 'p1-901' as CardInstanceId, definitionId: GLAM }],
          companies: alice.companies.map((c, i) => i === 0
            ? { ...c, onGuardCards: [{ instanceId: 'p1-902' as CardInstanceId, definitionId: BALIN, revealed: false }] }
            : c),
        },
        base.players[1],
      ],
    };
    const god = projectGodReplayView(state, ALICE);
    expect(god.self.playDeck.map(c => c.definitionId)).toEqual([GLAM]);
    expect(god.self.companies[0].onGuardCards.map(c => [c.definitionId, (c as { revealed?: boolean }).revealed])).toEqual([[BALIN, true]]);
    expect(projectReplayView(state, ALICE).self.playDeck.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    expect(projectReplayView(state, ALICE).self.companies[0].onGuardCards[0].definitionId).toBe(UNKNOWN_CARD);
    const redacted = projectReplayView(state, ALICE).opponent;
    expect(redacted.hand.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    expect(redacted.sideboard.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
    expect(redacted.companies[0].onGuardCards.every(c => c.definitionId === UNKNOWN_CARD)).toBe(true);
  });
});
