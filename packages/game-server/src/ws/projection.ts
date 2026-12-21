/**
 * @module projection
 *
 * Transforms the full, omniscient {@link GameState} into a per-player
 * {@link PlayerView} that hides information the requesting player should
 * not see.
 *
 * In MECCG, hidden information includes the opponent's hand contents, their
 * play deck order, and their planned movement destinations. The projection
 * layer enforces this boundary so the client can safely display everything
 * it receives without leaking secrets.
 *
 * Design note: the projection is computed on every state change and sent
 * over WebSocket. It is intentionally cheap — just object mapping, no deep
 * copies of large structures.
 */

import type {
  GameState,
  PlayerState,
  PlayerView,
  SelfView,
  OpponentView,
  OpponentCompanyView,
  OpponentAgentView,
  ViewCard,
  PlayerId,
  CardInstance,
  CardInstanceId,
  CardDefinitionId,
  PhaseState,
  DraftPlayerState,
  CharacterDeckDraftPlayerState,
} from '@meccg/shared';
import { UNKNOWN_CARD, UNKNOWN_SITE, getPlayerIndex, Phase, effectiveGeneralInfluence, ownerOf, hasCardEffect } from '@meccg/shared';
import { computeLegalActions, stampActionIds, defenderCombatProwess, computeMovementPreview } from '@meccg/shared';
import type { EvaluatedAction } from '@meccg/shared';

/** Convert a pile of card instances to view cards (structurally identical). */
function toViewCards(pile: readonly CardInstance[]): ViewCard[] {
  return pile.map(c => ({ instanceId: c.instanceId, definitionId: c.definitionId }));
}

/** Redacts a pile of card instances: keeps real instance IDs, replaces definition with UNKNOWN_CARD. */
function hiddenCardPile(pile: readonly { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId }[]): readonly ViewCard[] {
  return pile.map(c => ({ instanceId: c.instanceId, definitionId: UNKNOWN_CARD }));
}

/**
 * Redacts a pile like {@link hiddenCardPile}, but keeps the true identity of
 * any instance whose identity is already public per
 * {@link GameState.handRevealedInstances}. Used for the opponent's hand and
 * play deck so that a card a reveal effect has made public (e.g. Rolled down
 * to the Sea, wh-29, which forces the opponent to reveal his whole hand)
 * stays visible to the player who saw it, while freshly drawn cards the
 * opponent picked up afterwards remain hidden. Deliberately narrower than
 * {@link GameState.revealedInstances}: a card merely passing through an
 * unrelated public zone (e.g. a character played into a company, later
 * returned to hand by a general-influence overflow) must not leak here.
 */
function revealedCardPile(
  pile: readonly { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId }[],
  revealed: GameState['handRevealedInstances'] | undefined,
): readonly ViewCard[] {
  return pile.map(c =>
    revealed?.[c.instanceId] !== undefined
      ? { instanceId: c.instanceId, definitionId: c.definitionId }
      : { instanceId: c.instanceId, definitionId: UNKNOWN_CARD },
  );
}

/**
 * Unmasks the play-deck instances a player's own `fetch-from-pile` or
 * `tap-take-item` legal actions currently target with `source: 'deck'`.
 *
 * {@link buildSelfView}'s play-deck redaction only unmasks identities already
 * recorded in {@link GameState.revealedInstances} (e.g. Revealed to all
 * Watchers, dm-85). A grant-action fetch that can pull from the play deck
 * (Mistress Lobelia dm-178, Palantír of Amon Sûl tw-296, etc. — any
 * `enqueue-pending-fetch` apply with `deck` among its sources) never records
 * that reveal, so the candidate stayed masked: the pile browser then rendered
 * an undifferentiated stack of card backs with no way to see, or click,
 * the one legal pick — reported as "can't figure out how to use it, the
 * only way out is to decline". Since `legalActions` is already computed by
 * the time `buildSelfView` runs, unmask exactly the instances the player's
 * own viable `fetch-from-pile` actions reference in their own play deck —
 * no persisted state change, so it never leaks to the opponent or outlives
 * the fetch itself. `tap-take-item` (Old Cache le-213, Swag le-236) searches
 * the play deck the same way, so its candidates need the same unmasking or the
 * player cannot tell which item they would be taking.
 */
function unmaskOwnDeckFetchCandidates(
  playDeckView: readonly ViewCard[],
  realPlayDeck: readonly CardInstance[],
  legalActions: readonly EvaluatedAction[],
): readonly ViewCard[] {
  const candidateIds = new Set(
    legalActions
      .filter((ea): ea is EvaluatedAction & { action: { type: 'fetch-from-pile' | 'tap-take-item'; source: string; cardInstanceId: CardInstanceId } } =>
        ea.viable && (ea.action.type === 'fetch-from-pile' || ea.action.type === 'tap-take-item')
        && (ea.action as { source: string }).source === 'deck')
      .map(ea => ea.action.cardInstanceId as string),
  );
  if (candidateIds.size === 0) return playDeckView;
  const realDefById = new Map(realPlayDeck.map(c => [c.instanceId as string, c.definitionId]));
  return playDeckView.map(c =>
    candidateIds.has(c.instanceId as string)
      ? { instanceId: c.instanceId, definitionId: realDefById.get(c.instanceId as string) ?? c.definitionId }
      : c,
  );
}

/**
 * Unmasks the play-deck cards a player is currently looking at via their own
 * viable `finish-peek-deck` legal action (Mirror of Galadriel, tw-282: "look
 * at the top five cards of any one play deck"). The look is private to the
 * card-player, so it is never recorded in the public reveal maps; driving the
 * unmasking from the viewer's own legal actions (like
 * {@link unmaskOwnDeckFetchCandidates}) keeps it out of the opponent's view
 * and limits it to the look itself. Works on either deck: the opponent deck
 * view carries positional stand-in ids (see {@link maskOpponentDeckIds}), so
 * cards are matched by position against the real deck and get their real id
 * back. Bug report 5c0f64e61057c7f1 (game mxr9odh1-5lfetw, seq 773): the
 * player chose their own deck but never got to see the five cards.
 */
function unmaskPeekedDeckCards(
  playDeckView: readonly ViewCard[],
  realPlayDeck: readonly CardInstance[],
  legalActions: readonly EvaluatedAction[],
): readonly ViewCard[] {
  const peekedIds = new Set<string>();
  for (const ea of legalActions) {
    if (ea.viable && ea.action.type === 'finish-peek-deck') {
      for (const id of ea.action.cardInstanceIds) peekedIds.add(id as string);
    }
  }
  if (peekedIds.size === 0) return playDeckView;
  return playDeckView.map((c, i) => {
    const real = realPlayDeck[i];
    return real && peekedIds.has(real.instanceId as string)
      ? { instanceId: real.instanceId, definitionId: real.definitionId }
      : c;
  });
}

/**
 * Redacts a discard pile like {@link hiddenCardPile}, but keeps the true
 * identity of the top (most recently discarded) card. Used when the viewing
 * player controls Pallando (tw-175): CRF 22 rules that Pallando "can only see
 * the top card of an opponent's discard pile" — not the whole pile.
 *
 * Cards explicitly revealed via `handRevealedInstances` (e.g. Aware of their
 * Ways dm-46 drawing buried discard cards for a pick) stay revealed: this
 * override narrows the default redaction's *hidden* set only for the top
 * card, it must never re-hide what an effect has already revealed.
 */
function hiddenPileRevealTop(
  pile: readonly { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId }[],
  revealed: GameState['handRevealedInstances'] | undefined,
): readonly ViewCard[] {
  return pile.map((c, i) =>
    i === pile.length - 1 || revealed?.[c.instanceId] !== undefined
      ? { instanceId: c.instanceId, definitionId: c.definitionId }
      : { instanceId: c.instanceId, definitionId: UNKNOWN_CARD },
  );
}

/**
 * Site instance IDs in `playerIndex`'s site deck whose identity is currently
 * public to everyone, even though the card still lives in that otherwise-hidden
 * deck. During the character draft a Hidden Haven (wh-75) paired to a Ruins &
 * Lairs "brings out" that site when revealed (CRF 22: "you must bring out your
 * starting site when you reveal Hidden Haven"), so the opponent may see which
 * site it names. Empty in every other phase, so site decks stay fully hidden.
 */
function publicSiteInstanceIds(state: GameState, playerIndex: number): ReadonlySet<string> {
  const ids = new Set<string>();
  if (state.phaseState.phase === Phase.Setup && state.phaseState.setupStep.step === 'character-draft') {
    for (const pairing of state.phaseState.setupStep.draftState[playerIndex].stageResourceSites ?? []) {
      ids.add(pairing.siteInstanceId as string);
    }
  }
  return ids;
}

/** Redacts a site pile to UNKNOWN_SITE but keeps the identity of sites listed in `publicIds`. */
function redactSitePile(pile: readonly CardInstance[], publicIds: ReadonlySet<string>): readonly ViewCard[] {
  return pile.map(c => publicIds.has(c.instanceId as string)
    ? { instanceId: c.instanceId, definitionId: c.definitionId }
    : { instanceId: c.instanceId, definitionId: UNKNOWN_SITE });
}

/**
 * The view fields that are identical across the self, opponent, and
 * spectator-self projections: public per-player metadata plus the derived
 * general influence (the single call site for `effectiveGeneralInfluence`).
 * The fields that differ between views — the redacted piles, companies, and
 * agents — stay in each builder's own literal.
 */
function commonViewFields(state: GameState, player: PlayerState) {
  return {
    id: player.id,
    name: player.name,
    alignment: player.alignment,
    wizard: player.wizard,
    characters: player.characters,
    cardsInPlay: player.cardsInPlay,
    marshallingPoints: player.marshallingPoints,
    callableMarshallingPoints: player.callableMarshallingPoints,
    generalInfluenceUsed: player.generalInfluenceUsed,
    generalInfluence: effectiveGeneralInfluence(state, player.id),
    stagePoints: player.stagePoints,
    deckExhaustionCount: player.deckExhaustionCount,
    lastDiceRoll: player.lastDiceRoll,
  };
}

/**
 * Builds the "self" portion of a player's view. The player can see their
 * own hand contents (resolved to definition IDs), discard pile, site deck,
 * sideboard, companies, and characters — but only the *size* of their play
 * deck (not its order), except for any instance a reveal effect has shown
 * in the deck per {@link GameState.handRevealedInstances} (e.g. Revealed to
 * all Watchers, dm-85's set-aside cards — the player must still be able to
 * tell those apart to choose their order). Every reshuffle clears those
 * entries, so once-public cards shuffled back in stay masked.
 */
function buildSelfView(state: GameState, player: PlayerState): SelfView {
  // Redact on-guard card identities — the resource player must not see
  // what the hazard player placed face-down at their companies.
  // Revealed cards keep their identity; unrevealed cards are hidden.
  const companies = player.companies.map(c =>
    c.onGuardCards.length > 0
      ? { ...c, onGuardCards: c.onGuardCards.map(og => og.revealed ? og : { ...og, definitionId: UNKNOWN_CARD }) }
      : c,
  );
  return {
    ...commonViewFields(state, player),
    hand: toViewCards(player.hand),
    // Unmask only cards an effect revealed *in the deck* (handRevealedInstances,
    // which every reshuffle clears via forgetDeckReveals) — not the monotonic
    // public record (revealedInstances): after a deck-exhaustion reshuffle the
    // player must not see where their once-public cards now sit.
    playDeck: revealedCardPile(player.playDeck, state.handRevealedInstances),
    discardPile: toViewCards(player.discardPile),
    siteDeck: toViewCards(player.siteDeck),
    siteDiscardPile: toViewCards(player.siteDiscardPile),
    sideboard: toViewCards(player.sideboard),
    killPile: toViewCards(player.killPile),
    outOfPlayPile: toViewCards(player.outOfPlayPile),
    companies,
    agents: player.agents,
  };
}

/**
 * Builds the "opponent" portion of a player's view. Hides the opponent's
 * hand contents, play deck, site deck, sideboard, and discard pile
 * (represented as arrays of {@link UNKNOWN_INSTANCE} / {@link UNKNOWN_CARD}
 * — cards are discarded face-down per the CoE glossary), except for any
 * discard-pile instance already made public per
 * {@link GameState.handRevealedInstances} (e.g. Aware of their Ways, dm-46,
 * which reveals a random subset of the opponent's discard pile so the
 * card-player may choose one to remove from the game — without this, the
 * chosen instances stayed `UNKNOWN_CARD` in the card-player's own view,
 * so the pile browser rendered them as an anonymous face-down stack with no
 * click targets), and redacts planned movement destinations to a boolean
 * `hasPlannedMovement` flag.
 * Public information — characters in play, company locations — is passed
 * through. {@link projectPlayerView} layers on top of this for exceptions
 * that depend on the *viewing* player's own state, such as Pallando's
 * top-of-discard-pile visibility.
 */
function buildOpponentView(state: GameState, player: PlayerState): OpponentView {
  const companies: OpponentCompanyView[] = player.companies.map(c => ({
    id: c.id,
    characters: c.characters,
    currentSite: c.currentSite,
    siteCardOwned: c.siteCardOwned,
    hasPlannedMovement: c.destinationSite !== null,
    revealedDestinationSite: null,
    moved: c.moved,
    onGuardCards: c.onGuardCards.map(og =>
      og.revealed
        ? { instanceId: og.instanceId, definitionId: og.definitionId, revealed: true }
        : { instanceId: og.instanceId, definitionId: UNKNOWN_CARD },
    ),
  }));

  // Redact agent identity when face-down: resource player sees only that
  // an agent exists and how many sites it has accumulated.
  const agents: OpponentAgentView[] = player.agents.map(a => ({
    id: a.id,
    characterInstanceId: a.revealed ? a.character.instanceId : null,
    characterDefinitionId: a.revealed ? a.character.definitionId : null,
    revealed: a.revealed,
    siteStackSize: a.siteStack.length,
    actedThisTurn: a.remainingActions <= 0,
  }));

  return {
    ...commonViewFields(state, player),
    hand: revealedCardPile(player.hand, state.handRevealedInstances),
    playDeck: maskOpponentDeckIds(revealedCardPile(player.playDeck, state.handRevealedInstances), player.id),
    siteDeck: redactSitePile(player.siteDeck, publicSiteInstanceIds(state, getPlayerIndex(state, player.id))),
    discardPile: revealedCardPile(player.discardPile, state.handRevealedInstances),
    siteDiscardPile: toViewCards(player.siteDiscardPile),
    killPile: toViewCards(player.killPile),
    outOfPlayPile: toViewCards(player.outOfPlayPile),
    sideboard: hiddenCardPile(player.sideboard),
    companies,
    agents,
    revealedCards: opponentRevealedCards(state, player),
  };
}

/**
 * Masked opponent play-deck cards get positional stand-in ids instead of
 * their real instance ids. A real id can be joined with the same id
 * appearing publicly elsewhere in the view — e.g. a magic card Akhôrahil
 * (le-51) shuffles back into the deck the moment it is declared is also a
 * public chain entry — revealing where that card now sits in the shuffled
 * deck. Masking only the publicly-known cards would not help (the odd
 * stand-in itself would mark the position), so every masked card gets one.
 * Cards an effect explicitly revealed in the deck keep their real id (they
 * are already unmasked by {@link revealedCardPile}), so actions targeting
 * them still resolve.
 */
function maskOpponentDeckIds(deck: readonly ViewCard[], owner: PlayerId): ViewCard[] {
  return deck.map((c, i) =>
    c.definitionId === UNKNOWN_CARD
      ? { instanceId: `${owner as string}-deck-${i}` as CardInstanceId, definitionId: UNKNOWN_CARD }
      : c,
  );
}

/**
 * The opponent's public record (`revealedCards`): every card of theirs whose
 * identity has been public at some point this game. A remembered card may
 * since have gone back into a private zone — shuffled into the play deck by
 * deck exhaustion, returned to hand, moved to the sideboard, placed face down
 * on-guard, or played as a face-down agent. Its identity stays in the record (the
 * table saw it), but its real instance id must not: the opponent's hand and
 * play deck (and those other zones) are sent as instance ids with the
 * identity masked, so pairing a record entry with one of those ids would
 * reveal the card in hand, where it now sits in a shuffled deck, or what a
 * face-down card is. Such entries get an opaque stand-in id
 * instead, unless an explicit effect revealed the card in that zone
 * ({@link GameState.handRevealedInstances}).
 */
function opponentRevealedCards(state: GameState, player: PlayerState): ViewCard[] {
  const hiddenIds = new Set<string>(
    [...player.hand, ...player.playDeck]
      .filter(c => state.handRevealedInstances?.[c.instanceId] === undefined)
      .map(c => c.instanceId as string),
  );
  // The other face-down zones: the sideboard, on-guard cards not yet revealed
  // (placed on the *viewer's* companies), and face-down agents.
  for (const c of player.sideboard) hiddenIds.add(c.instanceId as string);
  for (const p of state.players) {
    for (const co of p.companies) {
      for (const og of co.onGuardCards) {
        if (!og.revealed && ownerOf(og.instanceId) === player.id) hiddenIds.add(og.instanceId as string);
      }
    }
  }
  for (const a of player.agents) if (!a.revealed) hiddenIds.add(a.character.instanceId as string);
  let masked = 0;
  return Object.entries(state.revealedInstances)
    .filter(([instanceId]) => ownerOf(instanceId as CardInstanceId) === player.id)
    .map(([instanceId, definitionId]) => ({
      instanceId: (hiddenIds.has(instanceId) ? `${player.id as string}-remembered-${masked++}` : instanceId) as CardInstanceId,
      definitionId,
    }));
}

/**
 * Projects the full game state into a single player's view.
 *
 * Determines which player is "self" and which is "opponent" based on the
 * provided player ID, builds the appropriate sub-views, attaches the
 * current phase state and legal action list, and returns the composite
 * {@link PlayerView} ready for serialisation and transmission.
 *
 * @param state - The authoritative server-side game state.
 * @param playerId - The player requesting their view.
 * @returns A redacted {@link PlayerView} safe to send to the client.
 */
/**
 * Projects the game state for a spectator who sees both players as opponents.
 * No hands, site decks, or sideboards are visible — only public information.
 */
export function projectSpectatorView(state: GameState): PlayerView {
  const p1 = state.players[0];
  const p2 = state.players[1];

  // The bottom player's companies are shown raw below (public info: sites,
  // characters, planned movement), but their on-guard cards are the OPPONENT's
  // face-down hazards — hidden information no one but that opponent may see.
  // buildSelfView redacts these; the spectator "self" slot must too, or a
  // watcher sees the face-down bluffs on p1's companies.
  const p1Companies = p1.companies.map(c =>
    c.onGuardCards.length > 0
      ? { ...c, onGuardCards: c.onGuardCards.map(og => (og.revealed ? og : { ...og, definitionId: UNKNOWN_CARD })) }
      : c,
  );

  // A face-down agent's identity, its carried cards, and the sites it has
  // visited are all hidden information — the opponent view exposes only that
  // one exists and how many sites it holds. The bottom player owns these
  // agents, so buildSelfView shows them raw, but a spectator is not the owner:
  // redact a face-down agent's card identity, attachments, and the identity of
  // every site in its stack (the count, which is public, is preserved). A
  // revealed agent is public and passes through.
  const p1Agents = p1.agents.map(a =>
    a.revealed
      ? a
      : {
        ...a,
        character: { ...a.character, definitionId: UNKNOWN_CARD, items: [], allies: [], hazards: [], followers: [] },
        siteStack: a.siteStack.map(s => ({ ...s, definitionId: UNKNOWN_SITE })),
      },
  );

  const _self = buildOpponentView(state, p1);
  // Reveal the opponent-side player's planned movement to spectators. The
  // bottom player (p1, projected as "self" from raw companies) already carries
  // its own destinationSite, so spectators see both planned region paths — just
  // as each player sees their own during the Organization phase.
  const opponentBase = buildOpponentView(state, p2);
  const opponent: OpponentView = {
    ...opponentBase,
    companies: opponentBase.companies.map((c, i) => ({
      ...c,
      revealedDestinationSite: p2.companies[i]?.destinationSite ?? null,
    })),
  };

  return {
    self: {
      ...commonViewFields(state, p1),
      // Spectators see that the bottom player holds a hand (as face-down backs)
      // but never its card identities — hands stay hidden information.
      hand: hiddenCardPile(p1.hand),
      playDeck: hiddenCardPile(p1.playDeck),
      discardPile: [],
      // Only sites whose identity is currently public (a brought-out Hidden
      // Haven site during the draft); the rest of p1's site deck stays hidden.
      siteDeck: redactSitePile(p1.siteDeck, publicSiteInstanceIds(state, 0))
        .filter(c => c.definitionId !== UNKNOWN_SITE),
      siteDiscardPile: [],
      sideboard: [],
      killPile: [],
      outOfPlayPile: [],
      companies: p1Companies,
      agents: p1Agents,
    },
    opponent,
    activePlayer: state.activePlayer,
    phaseState: redactPhaseForSpectator(state.phaseState),
    combat: state.combat,
    combatProwess: defenderCombatProwess(state),
    chain: state.chain,
    pendingEffects: state.pendingEffects,
    turnNumber: state.turnNumber,
    earlyCouncilProposal: state.earlyCouncilProposal ?? null,
    selfIndex: 0,
    startingPlayer: state.startingPlayer,
    gameId: state.gameId,
    stateSeq: state.stateSeq,
    legalActions: [],
    activeConstraints: state.activeConstraints,
    cheated: state.cheated,
  };
}

/**
 * Redacts phase-specific state for spectators. During the character draft,
 * pools, picks, and starting minor items are hidden — spectators only see
 * the round number, what's been drafted (public after reveal), and set-aside.
 */
/**
 * Redacts draft state for a player: own pool/drafted visible,
 * opponent's pool and pick hidden, but opponent's drafted visible
 * (public info after reveal).
 */
function redactPhaseForPlayer(phaseState: PhaseState, selfIndex: number): PhaseState {
  if (phaseState.phase !== 'setup') return phaseState;

  const opponentIndex = 1 - selfIndex;
  const step = phaseState.setupStep;

  if (step.step === 'character-draft') {
    const newDraftState: [DraftPlayerState, DraftPlayerState] = [
      step.draftState[0],
      step.draftState[1],
    ];
    const oppPool = step.draftState[opponentIndex].pool;
    newDraftState[opponentIndex] = {
      ...step.draftState[opponentIndex],
      pool: hiddenCardPile(oppPool),
      // Show that opponent has picked (face-down) without revealing what
      currentPick: step.draftState[opponentIndex].currentPick !== null ? { instanceId: step.draftState[opponentIndex].currentPick.instanceId, definitionId: UNKNOWN_CARD } : null,
      // Which characters the opponent's deck is built around is their plan, not
      // public information — and their pool is hidden here anyway.
      favourites: undefined,
      // drafted stays visible — it's public after reveal
    };
    return { ...phaseState, setupStep: { ...step, draftState: newDraftState } };
  }

  // The item-draft step carries both players' undrafted pool characters
  // (`remainingPool`) — the very cards the NEXT step shuffles into each
  // player's play deck (CoE 1.8). Their identities are hidden deck contents
  // already during this step (see engine/visibility.ts), so the opponent's
  // half must be hidden exactly like the character-deck-draft pool below.
  if (step.step === 'item-draft') {
    const newRemainingPool: [readonly CardInstance[], readonly CardInstance[]] = [
      step.remainingPool[0],
      step.remainingPool[1],
    ];
    newRemainingPool[opponentIndex] = hiddenCardPile(step.remainingPool[opponentIndex]);
    return { ...phaseState, setupStep: { ...step, remainingPool: newRemainingPool } };
  }

  if (step.step === 'character-deck-draft') {
    const newDeckDraftState: [CharacterDeckDraftPlayerState, CharacterDeckDraftPlayerState] = [
      step.deckDraftState[0],
      step.deckDraftState[1],
    ];
    newDeckDraftState[opponentIndex] = {
      ...step.deckDraftState[opponentIndex],
      remainingPool: hiddenCardPile(step.deckDraftState[opponentIndex].remainingPool),
    };
    return { ...phaseState, setupStep: { ...step, deckDraftState: newDeckDraftState } };
  }

  return phaseState;
}

/**
 * Redacts draft state for spectators: both players' drafted and
 * set-aside are visible, but pools, picks, favourites, and the
 * deck-draft remaining pools are hidden — a spectator sees at most what
 * either player sees of the other, never more.
 */
function redactPhaseForSpectator(phaseState: PhaseState): PhaseState {
  if (phaseState.phase !== 'setup') return phaseState;

  if (phaseState.setupStep.step === 'character-draft') {
    const step = phaseState.setupStep;
    const redact = (d: DraftPlayerState): DraftPlayerState => ({
      ...d,
      pool: hiddenCardPile(d.pool),
      // drafted stays visible — it's public after reveal
      currentPick: null,
      // The players' plans, hidden from each other — and from spectators.
      favourites: undefined,
    });

    return {
      ...phaseState,
      setupStep: { ...step, draftState: [redact(step.draftState[0]), redact(step.draftState[1])] },
    };
  }

  // Leftover pool characters are shuffled into the play deck — knowing them is
  // knowing hidden deck contents, so both players' remaining pools are hidden
  // from spectators exactly as each is from the opponent. The item-draft step
  // carries the same pools at step level.
  if (phaseState.setupStep.step === 'item-draft') {
    const step = phaseState.setupStep;
    return {
      ...phaseState,
      setupStep: {
        ...step,
        remainingPool: [hiddenCardPile(step.remainingPool[0]), hiddenCardPile(step.remainingPool[1])],
      },
    };
  }

  if (phaseState.setupStep.step === 'character-deck-draft') {
    const step = phaseState.setupStep;
    const redact = (d: CharacterDeckDraftPlayerState): CharacterDeckDraftPlayerState => ({
      ...d,
      remainingPool: hiddenCardPile(d.remainingPool),
    });
    return {
      ...phaseState,
      setupStep: { ...step, deckDraftState: [redact(step.deckDraftState[0]), redact(step.deckDraftState[1])] },
    };
  }

  return phaseState;
}

/**
 * Shared body of {@link projectPlayerView} and {@link projectReplayView}: the
 * full seat projection with its per-card redactions, parameterised only by the
 * legal-action list to attach. Splitting it out lets the replay viewer reuse
 * the exact redaction rules a live player saw without paying for a legal-action
 * computation it would never offer.
 */
function buildPlayerView(
  state: GameState,
  playerId: PlayerId,
  legalActions: PlayerView['legalActions'],
): PlayerView {
  const selfIndex = getPlayerIndex(state, playerId);
  const opponentIndex = 1 - selfIndex;

  const selfPlayer = state.players[selfIndex];
  const opponentPlayer = state.players[opponentIndex];

  let self = buildSelfView(state, selfPlayer);
  self = { ...self, playDeck: unmaskOwnDeckFetchCandidates(self.playDeck, selfPlayer.playDeck, legalActions) };
  self = { ...self, playDeck: unmaskPeekedDeckCards(self.playDeck, selfPlayer.playDeck, legalActions) };
  let opponent = buildOpponentView(state, opponentPlayer);
  opponent = { ...opponent, playDeck: unmaskPeekedDeckCards(opponent.playDeck, opponentPlayer.playDeck, legalActions) };

  // Reveal the active company's destination site to the opponent when the
  // site has been revealed during this company's M/H sub-phase.
  if (state.phaseState.phase === Phase.MovementHazard) {
    const mhState = state.phaseState;
    if (mhState.siteRevealed && state.activePlayer !== playerId) {
      const activeCompany = opponentPlayer.companies[mhState.activeCompanyIndex];
      if (activeCompany?.destinationSite) {
        opponent = {
          ...opponent,
          companies: opponent.companies.map((c, i) =>
            i === mhState.activeCompanyIndex
              ? { ...c, revealedDestinationSite: activeCompany.destinationSite }
              : c,
          ),
        };
      }
    }
  }

  // The hazard player (non-active) can see on-guard cards they placed on
  // the opponent's companies. Reveal full identities in the opponent view.
  if (state.activePlayer !== playerId) {
    const hasOnGuard = opponentPlayer.companies.some(c => c.onGuardCards.length > 0);
    if (hasOnGuard) {
      opponent = {
        ...opponent,
        companies: opponent.companies.map((c, i) => ({
          ...c,
          onGuardCards: opponentPlayer.companies[i].onGuardCards.map(og => ({ instanceId: og.instanceId, definitionId: og.definitionId, revealed: og.revealed })),
        })),
      };
    }
  }

  // The Great Hunt (wh-91) needs no handling here: the engine reveals every
  // newly discarded card via {@link sweepGreatHuntDiscards} (growing
  // `handRevealedInstances`), which `buildOpponentView`'s discard-pile
  // redaction already consults.
  if (Object.values(selfPlayer.characters).some(c =>
    hasCardEffect(state.cardPool[c.definitionId], 'reveal-opponent-discard-top'))) {
    // `reveal-opponent-discard-top` (Pallando tw-175, CRF 22): the controlling
    // player can see only the top card of the opponent's discard pile
    // (discards happen one at a time, so each is seen as it is discarded).
    opponent = { ...opponent, discardPile: hiddenPileRevealTop(opponentPlayer.discardPile, state.handRevealedInstances) };
  }

  const redactedPhase = redactPhaseForPlayer(state.phaseState, selfIndex);

  return {
    self,
    opponent,
    activePlayer: state.activePlayer,
    phaseState: redactedPhase,
    combat: state.combat,
    combatProwess: defenderCombatProwess(state),
    chain: state.chain,
    pendingEffects: state.pendingEffects,
    turnNumber: state.turnNumber,
    earlyCouncilProposal: state.earlyCouncilProposal ?? null,
    selfIndex,
    startingPlayer: state.startingPlayer,
    gameId: state.gameId,
    stateSeq: state.stateSeq,
    legalActions,
    activeConstraints: state.activeConstraints,
    cheated: state.cheated,
  };
}

/**
 * Projects the full game state into `playerId`'s {@link PlayerView}.
 * Callers that already computed the player's legal actions (the headless
 * simulator checks who can act before projecting) may pass them to avoid
 * computing them twice.
 */
export function projectPlayerView(
  state: GameState,
  playerId: PlayerId,
  legalActions: readonly EvaluatedAction[] = computeLegalActions(state, playerId),
): PlayerView {
  const view = buildPlayerView(state, playerId, stampActionIds(legalActions));
  const movementPreview = movementPreviewFor(state, playerId);
  return movementPreview ? { ...view, self: { ...view.self, movementPreview } } : view;
}

/** Phases in which the companies are on the board and may move again later. */
const MOVEMENT_PREVIEW_PHASES: ReadonlySet<Phase> = new Set([
  Phase.Untap,
  Phase.Organization,
  Phase.LongEvent,
  Phase.MovementHazard,
  Phase.Site,
  Phase.EndOfTurn,
]);

/**
 * The owning player's informational movement preview (see
 * {@link SelfView.movementPreview}). Derived from the player's own private
 * site deck, so it is attached only to that player's live view — never to the
 * opponent's, a spectator's, or a replay. Omitted during setup and once the
 * game is over, when no further movement is possible.
 */
function movementPreviewFor(state: GameState, playerId: PlayerId): SelfView['movementPreview'] {
  if (!MOVEMENT_PREVIEW_PHASES.has(state.phaseState.phase)) return undefined;
  return computeMovementPreview(state, playerId);
}

/**
 * Projects a recorded state for the replay viewer, from `playerId`'s seat.
 *
 * Identical redaction to {@link projectPlayerView} — a replay shows what that
 * seat could actually see at the time, not the omniscient state — but with an
 * empty legal-action list: a replay is read-only, so recomputing the actions
 * would only cost time and risk surfacing clickable buttons that cannot act.
 */
export function projectReplayView(state: GameState, playerId: PlayerId): PlayerView {
  return buildPlayerView(state, playerId, []);
}

/**
 * Projects a recorded state for the replay viewer's "god view" of a finished
 * game: seat `playerId`'s own piles as in {@link projectReplayView}, plus every
 * hidden pile of the opponent — hand, play deck (in deck order), site deck,
 * discard pile, sideboard and on-guard cards — as real cards, with no masking
 * or stand-in ids. Legal actions stay empty. Callers must only use this for
 * games that are over.
 */
export function projectGodReplayView(state: GameState, playerId: PlayerId): PlayerView {
  const view = buildPlayerView(state, playerId, []);
  const selfPlayer = state.players[getPlayerIndex(state, playerId)];
  const opponentPlayer = state.players[1 - getPlayerIndex(state, playerId)];
  // `revealed: true` makes the board draw on-guard cards face-up.
  const faceUpOnGuard = (cards: typeof selfPlayer.companies[number]['onGuardCards']) =>
    cards.map(og => ({ ...og, revealed: true }));
  return {
    ...view,
    self: {
      ...view.self,
      playDeck: toViewCards(selfPlayer.playDeck),
      companies: view.self.companies.map((c, i) => ({
        ...c,
        onGuardCards: faceUpOnGuard(selfPlayer.companies[i].onGuardCards),
      })),
    },
    opponent: {
      ...view.opponent,
      hand: toViewCards(opponentPlayer.hand),
      playDeck: toViewCards(opponentPlayer.playDeck),
      siteDeck: toViewCards(opponentPlayer.siteDeck),
      discardPile: toViewCards(opponentPlayer.discardPile),
      sideboard: toViewCards(opponentPlayer.sideboard),
      companies: view.opponent.companies.map((c, i) => ({
        ...c,
        onGuardCards: faceUpOnGuard(opponentPlayer.companies[i].onGuardCards),
      })),
    },
  };
}
