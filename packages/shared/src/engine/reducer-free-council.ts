/**
 * @module reducer-free-council
 *
 * Free Council phase handlers for the game reducer. Covers corruption checks
 * during Free Council, final scoring, and game completion.
 *
 * Per CoE rule 7.1.1, after a corruption check is declared but before it
 * resolves, other untapped characters in the same company may tap for +1
 * support each. The two-step flow is: declare check (stored in
 * `pendingCheck`) → tap supporters → pass to resolve.
 */

import type { GameState, CardInstance, CardInstanceId, FreeCouncilPhaseState, PlayerId, GameAction, WinReason, CardDefinitionId, UniqueCardReveal } from '../index.js';
import { formatSignedNumber } from '../format-helpers.js';
import { getPlayerIndex, computeTournamentScore, requirePhaseState } from '../state-utils.js';
import { CardStatus, Alignment } from '../types/common.js';
import { Phase } from '../types/state-phases.js';
import { logHeading, logDetail } from './legal-actions/log.js';
import { resolveInstanceId, ownerOf } from '../types/state.js';
import { resolveDef } from './effects/index.js';
import { isCharacterCard } from '../types/cards.js';
import type { ReducerResult } from './reducer-utils.js';
import { modifyCorruptionCheckGrantActions } from './legal-actions/organization.js';
import { reactiveCorruptionCheckPlays } from './legal-actions/pending.js';
import { freeCouncilCheckCannotFail } from './legal-actions/free-council.js';
import { rollDiceForPlayer, classifyCorruptionOutcome, clonePlayers, cleanupEmptyCompanies, updatePlayer, updateCharacter, findCharacterCompany, playerById, defById, toCardInstance, hasEliminatedAvatar, findCardEffect } from './reducer-utils.js';
import { handleGrantActionApply } from './grant-action-apply.js';
import { freeOrDiscardFollowers } from './follower-dispersal.js';
import { matchesCondition } from '../effects/condition-matcher.js';
import { partitionLeavingTrophies } from './trophy-dispersal.js';
import { dispatchShortEventByCardType } from './reducer-events.js';
import { removeConstraint, addConstraint, characterPossessions } from './pending.js';


/**
 * Handles actions during the Free Council phase.
 *
 * During 'corruption-checks' step, each player performs corruption checks
 * for their characters in turn. When both players have finished (or passed),
 * final scores are computed and the game transitions to Game Over.
 *
 * Corruption checks follow a two-step flow:
 * 1. Player declares a corruption check (stored in `pendingCheck`)
 * 2. Other untapped characters in the same company may tap for +1 support
 * 3. Player passes to resolve the check with accumulated support
 */
export function handleFreeCouncil(state: GameState, action: GameAction): ReducerResult {
  const fcState = requirePhaseState(state, Phase.FreeCouncil);

  // Handle support tapping for a pending corruption check (CoE 7.1.1)
  if (action.type === 'support-corruption-check') {
    return handleSupportCorruptionCheck(state, action, fcState);
  }

  // A corruption-check-window grant-action (When I Know Anything td-166: tap
  // sage to add +3 to the pending check, then make a check) is activatable
  // during the support window. It rides the shared grant-action reducer,
  // which adds the +3 check-modifier constraint and enqueues the sage's own
  // corruption check; the pending Free Council check stays open and reads the
  // constraint when it resolves.
  if (action.type === 'activate-granted-action') {
    return handleGrantActionApply(state, action);
  }

  // Handle corruption check declaration — enters support window
  if (action.type === 'corruption-check') {
    return handleDeclareCorruptionCheck(state, action, fcState);
  }

  if (action.type === 'pass') {
    // If a check is pending, resolve it with accumulated support
    if (fcState.pendingCheck) {
      return resolveCorruptionCheck(state, fcState);
    }

    if (fcState.firstPlayerDone) {
      // Both players done — compute final scores and transition to Game Over
      logDetail(`Free Council: both players finished corruption checks → computing final scores`);
      return { state: endGame(state, { kind: 'marshalling-points' }) };
    }

    // Switch to the other player for their corruption checks
    const currentIndex = getPlayerIndex(state, fcState.currentPlayer);
    const otherIndex = currentIndex === 0 ? 1 : 0;
    const otherPlayer = state.players[otherIndex].id;

    logDetail(`Free Council: ${action.player as string} done with corruption checks → switching to ${otherPlayer as string}`);
    return {
      state: {
        ...state,
        // Keep `activePlayer` (used broadly by the UI for "whose turn" display,
        // e.g. render-player-names.ts) in sync with the corruption-checks
        // sub-turn — otherwise the turn highlight sticks on the first checker
        // for the rest of Free Council, making the other player's actionable
        // turn look like the opponent is still thinking.
        activePlayer: otherPlayer,
        phaseState: {
          ...fcState,
          currentPlayer: otherPlayer,
          checkedCharacters: [],
          firstPlayerDone: true,
          pendingCheck: null,
        },
      },
    };
  }

  // A pending corruption-check resolution offers reactive short events
  // (Halfling Strength, A Friend or Three, and friends) from the actor's
  // hand, and the Free Council phase runs corruption checks too (CoE
  // 7.1.1) — so the offer is legal here, but this reducer used to route
  // every play-short-event unconditionally to the hazard-event handler,
  // which silently discarded resource events like A Friend or Three
  // without ever applying their check-modifier constraint. Dispatch by
  // the card's actual type, same as every other phase reducer.
  if (action.type === 'play-short-event') {
    logDetail('Free Council: routing reactive short-event play to the shared handler');
    return dispatchShortEventByCardType(state, action);
  }

  return { state, error: `Unexpected action '${action.type}' in Free Council phase` };
}

/**
 * Declares a corruption check — stores it as pending so that other
 * untapped characters in the same company can tap for support, and so
 * either player can play resource/character actions that would reduce the
 * check or prevent a discard (CoE 10.3.i), before the dice roll resolves.
 *
 * If none of those reactive options are available, or the check cannot
 * fail whatever the roll, it resolves immediately to avoid an unnecessary
 * pass step.
 */
function handleDeclareCorruptionCheck(
  state: GameState,
  action: GameAction,
  fcState: FreeCouncilPhaseState,
): ReducerResult {
  if (action.type !== 'corruption-check') return { state, error: 'Expected corruption-check' };

  const player = playerById(state, action.player)!;
  const charDef = resolveDef(state, action.characterId);
  const charName = charDef?.name ?? '?';

  logDetail(`Free Council: corruption check declared for ${charName}`);

  const newFcState: FreeCouncilPhaseState = {
    ...fcState,
    pendingCheck: {
      characterId: action.characterId,
      corruptionPoints: action.corruptionPoints,
      corruptionModifier: action.corruptionModifier,
      possessions: action.possessions,
      need: action.need,
      explanation: action.explanation,
      supportCount: 0,
    },
  };

  // A check that cannot fail whatever the roll has nothing to decide —
  // tapping supporters or playing reactive cards would only waste them —
  // so resolve it straight away instead of opening the support window.
  if (freeCouncilCheckCannotFail(state, action.player, action.characterId, action.corruptionModifier)) {
    logDetail(`Free Council: corruption check for ${charName} cannot fail — resolving immediately`);
    return resolveCorruptionCheck({ ...state, phaseState: newFcState }, newFcState);
  }

  // Check if there are any eligible supporters (untapped characters in same company)
  const company = findCharacterCompany(player.companies, action.characterId);
  let hasEligibleSupporter = false;
  if (company) {
    for (const cid of company.characters) {
      if (cid === action.characterId) continue;
      const c = player.characters[cid];
      if (c && c.status === CardStatus.Untapped) {
        hasEligibleSupporter = true;
        break;
      }
    }
  }

  // CoE 10.3.i: reactive short-event plays (Halfling Strength's +4 modifier
  // and friends) and in-play grant activations (When I Know Anything td-166)
  // are also legal in this window — the check must stay open for them even
  // when no untapped company mate can tap in support. Evaluated against the
  // state with `newFcState` already applied so `pending.corruptionCheckTargetsMe`
  // (read from phaseState.pendingCheck, not the generic queue) sees the check.
  const stateWithPending = { ...state, phaseState: newFcState };
  const checkedChar = player.characters[action.characterId];
  const hasReactivePlay = checkedChar
    ? reactiveCorruptionCheckPlays(stateWithPending, action.player, checkedChar).length > 0
    : false;
  const hasModifierGrant = modifyCorruptionCheckGrantActions(stateWithPending, action.player, action.characterId).length > 0;

  if (!hasEligibleSupporter && !hasReactivePlay && !hasModifierGrant) {
    // No reactive options available — resolve immediately
    logDetail(`Free Council: no eligible supporters or reactive plays for ${charName} — resolving immediately`);
    return resolveCorruptionCheck(stateWithPending, newFcState);
  }

  logDetail(`Free Council: support window open for ${charName}`);
  return { state: stateWithPending };
}

/**
 * Taps a character to support a pending corruption check.
 * The supporter must be untapped and in the same company as the
 * character making the check. Each supporter adds +1 to the roll.
 */
function handleSupportCorruptionCheck(
  state: GameState,
  action: GameAction,
  fcState: FreeCouncilPhaseState,
): ReducerResult {
  if (action.type !== 'support-corruption-check') return { state, error: 'Expected support-corruption-check' };

  const playerIndex = getPlayerIndex(state, action.player);

  // Item-sourced boost (Phial of Galadriel dm-176): taps its own bearer's
  // item for a flat bonus, banked as a one-shot `check-modifier` constraint
  // that `resolveCorruptionCheck` below already consumes generically (the
  // same path When I Know Anything td-166 uses) — distinct from the fixed
  // +1-per-tap `supportCount` counter the character-support path below uses.
  if (action.supportingItemInstanceId !== undefined) {
    const checkingCharacterId = fcState.pendingCheck!.characterId;
    const player = playerById(state, action.player);
    const bearer = player?.characters[checkingCharacterId];
    if (!bearer) return { state, error: 'support-corruption-check: checking character not found' };
    const itemIndex = bearer.items.findIndex(it => it.instanceId === action.supportingItemInstanceId);
    if (itemIndex < 0) return { state, error: 'support-corruption-check: item not found on checking character' };
    const item = bearer.items[itemIndex];
    if (item.status !== CardStatus.Untapped) return { state, error: 'support-corruption-check: item is not untapped' };
    const itemDef = defById(state, item.definitionId);
    const boostEffect = findCardEffect(itemDef, 'corruption-check-boost');
    if (!boostEffect) return { state, error: 'support-corruption-check: item has no corruption-check-boost effect' };
    logDetail(`Free Council: ${itemDef?.name ?? (item.definitionId as string)} taps for ${formatSignedNumber(boostEffect.value)} to corruption check`);
    let boostState = updatePlayer(state, playerIndex, p =>
      updateCharacter(p, checkingCharacterId, ch => ({
        ...ch,
        items: ch.items.map((it, i) => i === itemIndex ? { ...it, status: CardStatus.Tapped } : it),
      })));
    boostState = addConstraint(boostState, {
      source: item.instanceId,
      sourceDefinitionId: item.definitionId,
      target: { kind: 'character', characterId: checkingCharacterId },
      kind: { type: 'check-modifier', check: 'corruption', value: boostEffect.value },
      scope: { kind: 'phase', phase: Phase.FreeCouncil },
    });
    return { state: boostState };
  }

  const supportingCharacterId = action.supportingCharacterId;
  if (supportingCharacterId === undefined) return { state, error: 'support-corruption-check: no supporting character or item specified' };
  const supporterDef = resolveDef(state, supportingCharacterId);
  const supporterName = supporterDef?.name ?? (supportingCharacterId as string);

  logDetail(`Free Council: ${supporterName} taps to support corruption check — +1`);

  // Tap the supporter
  const newState = updatePlayer(state, playerIndex, p =>
    updateCharacter(p, supportingCharacterId, c => ({ ...c, status: CardStatus.Tapped })),
  );

  return {
    state: {
      ...newState,
      phaseState: {
        ...fcState,
        pendingCheck: {
          ...fcState.pendingCheck!,
          supportCount: fcState.pendingCheck!.supportCount + 1,
        },
      },
    },
  };
}

/**
 * Resolves a pending corruption check by rolling 2d6 with the
 * accumulated support modifier. The character is checked off and
 * the result applied (pass, discard, or eliminate).
 */
function resolveCorruptionCheck(
  state: GameState,
  fcState: FreeCouncilPhaseState,
): ReducerResult {
  const pending = fcState.pendingCheck!;
  const playerIndex = getPlayerIndex(state, fcState.currentPlayer);

  // Fold in (and consume) any one-shot corruption check-modifier constraints
  // targeting the checked character — e.g. the +3 a sage added via When I Know
  // Anything (td-166). These are added during the support window after the
  // check was declared, so they are read at resolution time rather than from
  // the frozen `pending.corruptionModifier`.
  let effectModifier = 0;
  let autoPass = false;
  for (const constraint of [...state.activeConstraints]) {
    if (constraint.kind.type === 'check-modifier'
        && constraint.kind.check === 'corruption'
        && constraint.target.kind === 'character'
        && constraint.target.characterId === pending.characterId) {
      effectModifier += constraint.kind.value;
      if (constraint.kind.autoPass) autoPass = true;
      // A `lasting` modifier (Shifter of Hues wh-115) applies to every check
      // in its scope and is never consumed.
      if (constraint.kind.lasting) {
        logDetail(`Free Council: lasting check-modifier ${formatSignedNumber(constraint.kind.value)} from constraint ${constraint.id as string} applied, not consumed`);
        continue;
      }
      logDetail(`Free Council: consuming one-shot check-modifier ${formatSignedNumber(constraint.kind.value)} from constraint ${constraint.id as string}${constraint.kind.autoPass ? ' (auto-pass)' : ''}`);
      state = removeConstraint(state, constraint.id);
    }
  }

  // Company-scoped corruption check-modifier constraints: applied to every
  // matching corruption check by a character in the *targeted* company, and
  // NOT consumed (they persist for their scope). The constraint's optional
  // `when` narrows which of the company's characters benefit, evaluated
  // against the checking character — Ren the Ringwraith (le-56) modifies
  // checks "by minions" and carries a `minion-character` gate; Shifter of
  // Hues (wh-115) aids "the characters in one company" wholesale and carries
  // none. Mirror of the generic corruption-check path (legal-actions/pending.ts).
  const fcCompany = findCharacterCompany(
    state.players[playerIndex].companies, pending.characterId,
  );
  const fcCharDef = resolveDef(state, pending.characterId);
  if (fcCompany && isCharacterCard(fcCharDef)) {
    const fcTargetCtx = {
      target: {
        cardType: fcCharDef.cardType,
        race: fcCharDef.race,
        name: fcCharDef.name,
      },
    } as Record<string, unknown>;
    for (const constraint of state.activeConstraints) {
      if (constraint.kind.type !== 'check-modifier') continue;
      if (constraint.kind.check !== 'corruption') continue;
      if (constraint.target.kind !== 'company') continue;
      if (constraint.target.companyId !== fcCompany.id) continue;
      if (constraint.kind.when && !matchesCondition(constraint.kind.when, fcTargetCtx)) {
        logDetail(`Free Council: company-wide corruption check-modifier from constraint ${constraint.id as string} does not apply to ${fcCharDef.name}`);
        continue;
      }
      effectModifier += constraint.kind.value;
      logDetail(`Free Council: company-wide corruption check-modifier ${formatSignedNumber(constraint.kind.value)} from constraint ${constraint.id as string}`);
    }
  }

  const player = state.players[playerIndex];
  const char = player.characters[pending.characterId];
  const charDef = resolveDef(state, pending.characterId);
  const charName = charDef?.name ?? '?';
  // Re-derive CP and possessions from live state rather than the snapshot
  // frozen into `pendingCheck` at declare time: the support window allows
  // reactive plays that change both — Pledge of Conduct (td-144) moves an
  // item to a company mate, lowering the checked character's CP and taking
  // the item out of the set discarded on failure. Resolving from the stale
  // snapshot rolled against the old CP and pushed the transferred item into
  // the discard pile while it still sat on the new bearer (duplicating the
  // instance). Mirrors the generic corruption-check path, whose roll action
  // recomputes both every time legal actions are generated.
  const cp = char.effectiveStats.corruptionPoints;
  const possessions = characterPossessions(char);
  const modifier = pending.corruptionModifier + pending.supportCount + effectModifier;

  const { roll, rollEffect, state: rolledState } = rollDiceForPlayer(state, playerIndex, `Corruption: ${charName}`);
  const total = roll.die1 + roll.die2 + modifier;
  const modStr = modifier !== 0 ? ` ${formatSignedNumber(modifier)}` : '';
  const supportStr = pending.supportCount > 0 ? ` (includes +${pending.supportCount} support)` : '';
  logDetail(`Free Council corruption check for ${charName}: rolled ${roll.die1} + ${roll.die2}${modStr} = ${total} vs CP ${cp}${supportStr}`);

  const newPlayers = clonePlayers(rolledState);

  const newChecked = [...fcState.checkedCharacters, pending.characterId as string];
  const newFcBase = { ...fcState, checkedCharacters: newChecked, pendingCheck: null };

  // Classify against the controlling player's alignment (CoE 7.1 / 7.1.F1): a
  // minion character or the Fallen-wizard avatar *taps and succeeds* on a roll
  // of CP or CP-1 rather than failing.
  let outcome = classifyCorruptionOutcome(charDef, player.alignment, total, cp);
  if (autoPass && outcome !== 'success') {
    logDetail(`Free Council corruption check for ${charName} auto-passed (Ancient Black Axe) — overriding outcome '${outcome}' to 'success'`);
    outcome = 'success';
  }

  if (outcome === 'success' || outcome === 'tap-success') {
    if (outcome === 'tap-success') {
      // The character taps but stays in play; the check counts as a success.
      // Only an untapped character changes state — an already-tapped or wounded
      // character stays as it is (you cannot tap it "further").
      const tappedChars = { ...newPlayers[playerIndex].characters };
      const tappedChar = tappedChars[pending.characterId];
      if (tappedChar && tappedChar.status === CardStatus.Untapped) {
        tappedChars[pending.characterId] = { ...tappedChar, status: CardStatus.Tapped };
      }
      newPlayers[playerIndex] = { ...newPlayers[playerIndex], characters: tappedChars };
      logDetail(`Free Council corruption check (${total} within 1 of ${cp}) — ${charName} taps and the check is considered successful (CoE 7.1)`);
    } else {
      logDetail(`Free Council corruption check passed (${total} > ${cp})`);
    }
    return {
      state: {
        ...rolledState,
        players: newPlayers,
        phaseState: newFcBase,
      },
      effects: [rollEffect],
    };
  }

  // Failed — character is discarded or eliminated
  const newCharacters = { ...player.characters };
  delete newCharacters[pending.characterId];

  const newCompanies = player.companies.map(c => ({
    ...c,
    characters: c.characters.filter(id => id !== pending.characterId),
  }));

  // Followers revert to general influence with the mind subtraction deferred
  // to the player's next organization phase (CoE 2.II.2.2.3). The Free Council
  // (CoE 7.1) is not the organization phase, so — like every other mid-turn
  // controller loss — the freed follower is not charged on the spot.
  freeOrDiscardFollowers(state, newCharacters, char, 'free-council-corruption-removal');

  // Dispatch hazards on this character to their owner's discard pile
  for (const hazard of char.hazards) {
    logDetail(`Free Council: discarding hazard ${hazard.instanceId as string} from ${charName}`);
    const hazOwner = ownerOf(hazard.instanceId);
    const hazOwnerIdx = newPlayers.findIndex(p => p.id === hazOwner);
    const safeIdx = hazOwnerIdx !== -1 ? hazOwnerIdx : 1 - playerIndex;
    newPlayers[safeIdx] = { ...newPlayers[safeIdx], discardPile: [...newPlayers[safeIdx].discardPile, toCardInstance(hazard)] };
  }

  // Separate hazards (owned by opponent) from non-hazard possessions (owned by
  // resource player). The character's *attached* hazards were already routed
  // to their owner's discard pile by the char.hazards loop above — and the
  // live `possessions` list is characterPossessions (items + allies +
  // hazards), so those same instance IDs appear here too. Skip them, or each
  // attached hazard would be pushed to the discard pile twice (duplicating
  // the instance).
  const attachedHazardIds = new Set(char.hazards.map(h => h.instanceId as string));
  const hazardPlayerIndex = playerIndex === 0 ? 1 : 0;
  const hazardPossessions: CardInstance[] = [];
  const nonHazardPossessions: CardInstance[] = [];
  for (const id of possessions) {
    if (attachedHazardIds.has(id as string)) continue;
    const hazOwner = ownerOf(id) as string;
    const defId = resolveInstanceId(state, id)!;
    if (hazOwner === (state.players[hazardPlayerIndex].id as string)) {
      logDetail(`Discarding hazard ${id as string} to hazard player`);
      hazardPossessions.push({ instanceId: id, definitionId: defId });
    } else {
      nonHazardPossessions.push({ instanceId: id, definitionId: defId });
    }
  }

  // Route hazards to the hazard player's discard
  if (hazardPossessions.length > 0) {
    newPlayers[hazardPlayerIndex] = {
      ...newPlayers[hazardPlayerIndex],
      discardPile: [...newPlayers[hazardPlayerIndex].discardPile, ...hazardPossessions],
    };
  }

  // Trophies live only on the bearer's `trophies` list — disperse them per
  // CoE 3.IV.4 (MP-worth → marshalling-point pile, otherwise removed from
  // play), or the creature CardInstance would vanish with the removed
  // character (violating the "no card instance may ever disappear" invariant)
  // and its kill MP would be lost from the final score.
  const { toKillPile: trophyKill, toOutOfPlay: trophyOop } =
    partitionLeavingTrophies(state, char, 'free-council corruption removal');

  if (outcome === 'discard') {
    // Roll == CP or CP-1 on a hero character: it and its possessions are discarded
    logDetail(`Free Council corruption check FAILED (${total} within 1 of ${cp}) — discarding ${charName}`);
    const toDiscard: CardInstance[] = [
      { instanceId: pending.characterId, definitionId: char.definitionId },
      ...nonHazardPossessions,
    ];
    newPlayers[playerIndex] = {
      ...newPlayers[playerIndex],
      characters: newCharacters,
      companies: newCompanies,
      discardPile: [...newPlayers[playerIndex].discardPile, ...toDiscard],
      killPile: [...newPlayers[playerIndex].killPile, ...trophyKill],
      outOfPlayPile: [...newPlayers[playerIndex].outOfPlayPile, ...trophyOop],
    };
    // (Attached hazards were already discarded to their owners above.)
  } else {
    // outcome === 'eliminate': hard fail (≥2 below CP) or a Wizard avatar on any
    // failure — character eliminated, possessions discarded.
    logDetail(`Free Council corruption check FAILED (outcome eliminate, ${total} vs CP ${cp}) — eliminating ${charName}`);
    newPlayers[playerIndex] = {
      ...newPlayers[playerIndex],
      characters: newCharacters,
      companies: newCompanies,
      outOfPlayPile: [...player.outOfPlayPile, { instanceId: pending.characterId, definitionId: char.definitionId }, ...trophyOop],
      killPile: [...newPlayers[playerIndex].killPile, ...trophyKill],
      discardPile: [...newPlayers[playerIndex].discardPile, ...nonHazardPossessions],
    };
    // (Attached hazards were already discarded to their owners above.)
  }

  return {
    state: cleanupEmptyCompanies({
      ...rolledState,
      players: newPlayers,
      phaseState: newFcBase,
    }),
    effects: [rollEffect],
  };
}

/**
 * Collects the names of all unique cards a player has in play, for CoE
 * 10.3.v (unique card reveal) matching. `cardsInPlay` only holds cards not
 * attached to a character (factions, permanent events, unattached
 * resources) — characters themselves plus the items and allies attached to
 * them live in `characters` instead, so both sources must be scanned or a
 * unique character/item/ally in play (e.g. Gimli) is invisible to the reveal
 * check.
 */
function collectUniqueNamesInPlay(state: GameState, player: GameState['players'][number]): Set<string> {
  const names = new Set<string>();
  const addIfUnique = (definitionId: CardDefinitionId): void => {
    const def = defById(state, definitionId);
    if (!def || !('name' in def) || !('unique' in def) || !(def as { unique: boolean }).unique) return;
    // CoE 10.3.v: the match must be against a unique card "that is giving
    // their opponent at least one marshalling point" — a 0-MP unique
    // (a permanent event, a misc resource) can never cost its controller a
    // deduction.
    const mp = 'marshallingPoints' in def ? (def as { marshallingPoints: number }).marshallingPoints : 0;
    if (mp < 1) return;
    names.add((def as { name: string }).name);
  };
  for (const card of player.cardsInPlay) addIfUnique(card.definitionId);
  for (const [charId, character] of Object.entries(player.characters)) {
    // A pressed character (Press-gang ba-22) or a No Better Use (ba-41)
    // capture gives its player NEGATIVE character MP (CoE 8.35 scoring) — it
    // is not "giving at least one marshalling point", so it cannot be
    // matched either.
    const pressed = state.activeConstraints.some(
      c => (c.kind.type === 'character-pressed' || c.kind.type === 'character-captured-by-bearer')
        && c.target.kind === 'character' && (c.target.characterId as string) === charId,
    );
    if (!pressed) addIfUnique(character.definitionId);
    for (const item of character.items) addIfUnique(item.definitionId);
    for (const ally of character.allies) addIfUnique(ally.definitionId);
  }
  return names;
}

/**
 * True when a hand card qualifies for the CoE 10.3.v reveal: a unique card
 * "that would normally give the revealing player marshalling points when
 * played" — i.e. it carries a positive printed MP value of its own. Hazards
 * never qualify (CoE 10.4: a player gets no MP from hazards they play), and
 * neither do 0-MP uniques.
 */
function qualifiesForUniqueReveal(state: GameState, definitionId: CardDefinitionId): string | undefined {
  const def = defById(state, definitionId);
  if (!def || !('name' in def) || !('unique' in def) || !(def as { unique: boolean }).unique) return undefined;
  const mp = 'marshallingPoints' in def ? (def as { marshallingPoints: number }).marshallingPoints : 0;
  if (mp < 1) return undefined;
  return (def as { name: string }).name;
}

/**
 * Computes final tournament scores for both players.
 *
 * Applies steps 2-4 (via computeTournamentScore), step 6 (avatar elimination
 * penalty), and step 5 (unique card reveal). Returns the per-player adjusted
 * scores keyed by index, plus the list of step-5 matches applied (so the
 * result screen can explain each -1 adjustment). The winner determination
 * (step 7) is left to {@link endGame}, which may force a winner on a One
 * Ring win.
 */
function computeFinalScores(state: GameState): { score0: number; score1: number; uniqueCardReveals: UniqueCardReveal[] } {
  const p0 = state.players[0];
  const p1 = state.players[1];

  // Step 6: the -5 misc MP penalty for an eliminated avatar (CoE rule 2.2 /
  // 10.3.vi) is already folded into each player's running misc tally by
  // recomputeDerived (see hasEliminatedAvatar), so it flows through
  // computeTournamentScore here without a separate subtraction. Keeping it in a
  // single place means the live MP display and the final score never diverge.
  let score0 = computeTournamentScore(p0.marshallingPoints, p1.marshallingPoints);
  let score1 = computeTournamentScore(p1.marshallingPoints, p0.marshallingPoints);
  if (hasEliminatedAvatar(state, 0)) logDetail(`Player ${p0.name} has an eliminated avatar — -5 misc penalty already in running total`);
  if (hasEliminatedAvatar(state, 1)) logDetail(`Player ${p1.name} has an eliminated avatar — -5 misc penalty already in running total`);

  // MELE §6 step 5: Unique card reveal — scan each player's hand for unique
  // resource cards whose name matches a unique card the *opponent* has in play.
  // Each match reduces the opponent's final total by 1 (automatic, non-interactive).
  const uniqueCardReveals: UniqueCardReveal[] = [];
  const uniqueNamesInPlay0 = collectUniqueNamesInPlay(state, p0);
  const uniqueNamesInPlay1 = collectUniqueNamesInPlay(state, p1);
  for (const handCard of p0.hand) {
    const name = qualifiesForUniqueReveal(state, handCard.definitionId);
    if (name !== undefined && uniqueNamesInPlay1.has(name)) {
      logDetail(`Unique card reveal: ${p0.name} has unplayed "${name}" matching opponent's MP-giving in-play copy — opponent -1 MP`);
      score1 -= 1;
      uniqueCardReveals.push({ revealedBy: p0.id, penalizedPlayer: p1.id, cardId: handCard.definitionId });
    }
  }
  for (const handCard of p1.hand) {
    const name = qualifiesForUniqueReveal(state, handCard.definitionId);
    if (name !== undefined && uniqueNamesInPlay0.has(name)) {
      logDetail(`Unique card reveal: ${p1.name} has unplayed "${name}" matching opponent's MP-giving in-play copy — opponent -1 MP`);
      score0 -= 1;
      uniqueCardReveals.push({ revealedBy: p1.id, penalizedPlayer: p0.id, cardId: handCard.definitionId });
    }
  }

  logHeading(`Final scores: ${p0.name} = ${score0}, ${p1.name} = ${score1}`);

  return { score0, score1, uniqueCardReveals };
}

/**
 * Builds the terminal {@link Phase.GameOver} state and records how the game
 * was decided.
 *
 * Final scores are always computed (for the result screen). For a normal
 * endgame (`forcedWinner` undefined) the higher score wins — the CoE §10.3
 * behaviour. For a One Ring win (`reason.kind === 'one-ring'`) the caller
 * passes `forcedWinner`; that player wins regardless of score, per MELE §1.
 *
 * This is the single, well-logged code path through which every game ends —
 * all four One Ring alignment paths funnel through here with a forced winner.
 *
 * A concession can land mid-chain, mid-combat, or mid-pending-resolution;
 * without clearing that sub-state, legal-action computation (which checks
 * chain/combat/pending state ahead of `phase`) would keep exposing those
 * actions after the game has already ended. Clearing them here makes
 * Game Over unconditionally terminal for every end-game path.
 */
export function endGame(
  state: GameState,
  reason: WinReason,
  forcedWinner?: PlayerId,
): GameState {
  const p0 = state.players[0];
  const p1 = state.players[1];
  const { score0, score1, uniqueCardReveals } = computeFinalScores(state);

  let winner: PlayerId | null;
  if (forcedWinner !== undefined) {
    winner = forcedWinner;
    const winnerName = playerById(state, winner)?.name ?? '?';
    if (reason.kind === 'concession') {
      const concederName = playerById(state, reason.concededBy)?.name ?? '?';
      logHeading(`${concederName} concedes — ${winnerName} wins`);
    } else {
      logHeading(`The One Ring decides the game — ${winnerName} wins (${reason.kind === 'one-ring' ? reason.alignment : reason.kind})`);
    }
  } else {
    winner = null;
    if (score0 > score1) winner = p0.id;
    else if (score1 > score0) winner = p1.id;

    if (winner) {
      const winnerName = playerById(state, winner)?.name ?? '?';
      logDetail(`Winner: ${winnerName}`);
    } else {
      logDetail(`Game ended in a tie`);
    }
  }

  if (state.chain != null || state.combat != null || state.pendingEffects.length > 0 || state.pendingResolutions.length > 0) {
    logDetail('Clearing in-flight chain/combat/pending state — game has ended');
  }

  return {
    ...state,
    chain: null,
    combat: null,
    pendingEffects: [],
    pendingResolutions: [],
    earlyCouncilProposal: null,
    phaseState: {
      phase: Phase.GameOver,
      winner,
      finalScores: {
        [p0.id as string]: score0,
        [p1.id as string]: score1,
      },
      finishedPlayers: [],
      winReason: reason,
      uniqueCardReveals,
    },
  };
}

/**
 * Destroys The One Ring borne by one of `owner`'s characters: the item is
 * removed from its bearer and placed in the owner's out-of-play pile (the
 * terminal, unrecyclable pile — "destroyed", not merely discarded).
 *
 * The Ring is located by the `the-one-ring` card keyword rather than by
 * definition id, so both the hero and any equivalent printing resolve. The
 * Ring is unique, so at most one item can match; the loop is written over all
 * characters anyway so the sweep is total and idempotent.
 */
function destroyTheOneRing(state: GameState, owner: PlayerId): GameState {
  const playerIndex = getPlayerIndex(state, owner);
  const destroyed: CardInstance[] = [];
  const players = clonePlayers(state);
  const player = players[playerIndex];
  const characters = { ...player.characters };

  for (const charId of Object.keys(characters) as CardInstanceId[]) {
    const char = characters[charId];
    const rings = char.items.filter(item => {
      const def = defById(state, item.definitionId);
      return !!def && 'keywords' in def
        && ((def as { keywords?: readonly string[] }).keywords ?? []).includes('the-one-ring');
    });
    if (rings.length === 0) continue;
    destroyed.push(...rings.map(toCardInstance));
    characters[charId] = { ...char, items: char.items.filter(item => !rings.includes(item)) };
  }

  if (destroyed.length === 0) {
    logDetail('The One Ring is destroyed — no Ring found in play, nothing to remove');
    return state;
  }

  for (const ring of destroyed) {
    logDetail(`The One Ring is destroyed — removing ${defById(state, ring.definitionId)?.name ?? (ring.definitionId as string)} from the game`);
  }
  players[playerIndex] = {
    ...player,
    characters,
    outOfPlayPile: [...player.outOfPlayPile, ...destroyed],
  };
  return { ...state, players };
}

/**
 * Ends the game as a One Ring win (CoE rule 10.39) for `winner`.
 *
 * Convenience wrapper around {@link endGame} that derives the
 * {@link WinReason} alignment from the winning player and records the
 * triggering `card` (or `null` for the Ringwraith positional win). This is
 * the single entry point every alignment's win path funnels through —
 * positional (Ringwraith), card-on-play (Gollum's Fate / Challenge the
 * Power), corruption-check success (Cracks of Doom), and end-of-turn scan
 * (A New Ringlord).
 *
 * `destroysOneRing` mirrors the `win-game` apply's field: the two cards that
 * print "The One Ring is destroyed" remove the Ring from the game *before*
 * {@link endGame} computes final scores, so the destroyed Ring contributes no
 * marshalling points to the result screen.
 */
export function oneRingWin(
  state: GameState,
  winner: PlayerId,
  card: CardDefinitionId | null,
  destroysOneRing = false,
): GameState {
  const player = playerById(state, winner);
  const alignment = player?.alignment ?? Alignment.Wizard;
  const afterDestroy = destroysOneRing ? destroyTheOneRing(state, winner) : state;
  return endGame(afterDestroy, { kind: 'one-ring', alignment, card }, winner);
}

// ---- Combat sub-state handlers ----

/**
 * Dispatch a combat action to the appropriate handler based on the
 * current combat sub-phase.
 */
