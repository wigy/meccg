/**
 * @module render-instructions
 *
 * Renders the pass/action button in the visual game view. Phase-step
 * instruction text was removed (it duplicated the phase meter); the only
 * surviving guidance — live targeting hints — now renders inside the phase
 * meter breadcrumb (see {@link module:render-phase-meter}).
 */

import type { PlayerView, GameAction, ActivateGrantedAction, CardInstanceId, TapTakeItemAction } from '@meccg/shared';
import { Phase, getTitleCharacter } from '@meccg/shared';
import { appState, cardPool } from './app-state.js';
import { passButtonLabel } from './pass-button-label.js';
import { classifyActionKind } from './button-classification.js';
import { showTooltipMenu } from './tooltip-menu.js';
import { buildGrantedActionMenuItems, ownCompanyNameResolver } from './company-modals.js';
import { showConfirm } from './dialog.js';
import { toggleGameMap } from './map-open.js';

/**
 * True when `passAction` is `draft-stop` and this player has drafted zero
 * characters so far. CoE 1.9's third stopping criterion ("no longer wishes
 * to reveal characters") makes stopping at zero legal, but the bottom-bar
 * pass button is otherwise a single, unconfirmed click that fires from round
 * 1 onward — indistinguishable from every other "Continue"/"Done" press
 * elsewhere in the game. Unlike those, this one forfeits the entire starting
 * company for the rest of the game. Bug report 0b915a2afa9ff659 (game
 * mugai8un-ar1rpa, seq 2): the player's very first action was `draft-stop`
 * with nothing drafted, six seconds into the game — far too fast to be a
 * deliberate "I want zero characters" choice, and with no way to undo it
 * once the round resolved.
 */
function isEmptyCharacterDraftStop(passAction: GameAction, view: PlayerView): boolean {
  if (passAction.type !== 'draft-stop') return false;
  if (view.phaseState.phase !== 'setup' || view.phaseState.setupStep.step !== 'character-draft') return false;
  return view.phaseState.setupStep.draftState[view.selfIndex].drafted.length === 0;
}

/**
 * Remove every child of the tier container `id` (a no-op if the container is
 * missing or already empty). Used to clear the middle and top tiers before
 * rebuilding them from the current legal actions — unlike the previous
 * per-class removal list, a button placed in a tier is guaranteed to be
 * cleaned up on the next render without needing its own cleanup entry.
 */
function clearTier(id: string): HTMLElement | null {
  const el = document.getElementById(id);
  if (el) [...el.children].forEach(child => child.remove());
  return el;
}

/**
 * Render one "Return <name>" button per viable
 * `select-return-to-hand-character` action (Unhappy Blows, as-42) into
 * `tier`. The selection is repeatable and has no safe default, so each
 * candidate gets its own button; the finalizing `pass` (offered once the
 * selected mind meets the threshold) is rendered by the ordinary bottom-tier
 * button. Returns true when at least one button was rendered.
 */
function renderReturnToHandButtons(
  view: PlayerView,
  onAction: (action: GameAction) => void,
  tier: HTMLElement | null,
): boolean {
  let rendered = false;
  for (const ea of view.legalActions) {
    const selectAction = ea.action;
    if (!ea.viable || selectAction.type !== 'select-return-to-hand-character') continue;
    const defId = appState.lastInstanceLookup(selectAction.characterInstanceId);
    const def = defId ? cardPool[defId as string] : undefined;
    const mind = view.self.characters[selectAction.characterInstanceId]?.effectiveStats.mind
      ?? (def && 'mind' in def ? def.mind : null);
    const returnBtn = document.createElement('button');
    returnBtn.className = 'enter-site-btn return-to-hand-select-btn';
    returnBtn.textContent = `Return ${def?.name ?? selectAction.characterInstanceId as string}${mind !== null && mind !== undefined ? ` (mind ${mind})` : ''}`;
    returnBtn.onclick = () => onAction(selectAction);
    tier?.appendChild(returnBtn);
    rendered = true;
  }
  return rendered;
}

/** Player-facing name of the pile a `tap-take-item` action takes its item from. */
const TAP_TAKE_SOURCE_LABELS: Readonly<Record<TapTakeItemAction['source'], string>> = {
  deck: 'play deck',
  'discard-pile': 'discard pile',
  sideboard: 'sideboard',
};

/**
 * Render the picks of a `tap-take-item` sub-flow (Old Cache le-213, Swag
 * le-236) into `tier`: one "Take <item>" button per distinct item and pile.
 * When several characters could tap for that item, clicking it opens a menu
 * naming them; a lone eligible character is picked directly. Identical copies
 * in one pile are interchangeable, so they share a button, which keeps the
 * stack short when many characters × items are legal.
 *
 * `pass` is always viable alongside these picks, so it took the primary button
 * while the picks had no control at all, leaving a player no way to use the
 * card. Bug report d43809ad260bf4fa (game mw1105wx-bfxx58, seq 2756): Old Cache
 * resolved, Pass was the only option on screen, and the event was discarded
 * with nothing taken.
 */
function renderTapTakeItemButtons(
  view: PlayerView,
  onAction: (action: GameAction) => void,
  tier: HTMLElement | null,
): void {
  const nameOf = (id: CardInstanceId): string | undefined => {
    const defId = appState.lastInstanceLookup(id);
    return defId ? cardPool[defId as string]?.name : undefined;
  };
  const groups = new Map<string, { label: string; byCharacter: Map<string, TapTakeItemAction> }>();
  for (const ea of view.legalActions) {
    const action = ea.action;
    if (!ea.viable || action.type !== 'tap-take-item') continue;
    const itemName = nameOf(action.cardInstanceId) ?? 'item';
    const key = `${itemName}|${action.source}`;
    const group = groups.get(key) ?? { label: `Take ${itemName} (${TAP_TAKE_SOURCE_LABELS[action.source]})`, byCharacter: new Map<string, TapTakeItemAction>() };
    if (!group.byCharacter.has(action.characterId as string)) group.byCharacter.set(action.characterId as string, action);
    groups.set(key, group);
  }
  for (const { label, byCharacter } of groups.values()) {
    const actions = [...byCharacter.values()];
    const takeBtn = document.createElement('button');
    takeBtn.className = 'enter-site-btn tap-take-item-btn';
    takeBtn.textContent = label;
    takeBtn.onclick = () => {
      if (actions.length === 1) {
        onAction(actions[0]);
        return;
      }
      showTooltipMenu(takeBtn, actions.map(action => ({
        label: `${nameOf(action.characterId) ?? (action.characterId as string)} taps`,
        onClick: () => onAction(action),
      })), { placement: 'over' });
    };
    tier?.appendChild(takeBtn);
  }
}

/** Render the pass/stop button in the visual view if a pass-like action is available. */
export function renderPassButton(view: PlayerView, onAction: (action: GameAction) => void): void {
  const btn = document.getElementById('pass-btn') as HTMLButtonElement | null;
  if (!btn) return;

  // Clear the middle (in-phase-pass) and top (special) tiers before
  // rebuilding them from the current legal actions. The bottom tier's only
  // dynamic content is #pass-btn itself, toggled via the "hidden" class
  // rather than removed, so it is left alone here.
  const inPhaseTier = clearTier('tier-in-phase-pass');
  const specialTier = clearTier('tier-special');

  // Spectators never act: hide both the pass button and the "Waiting…" box
  // (which would otherwise show permanently, since they have no legal actions).
  if (appState.spectating) {
    btn.classList.add('hidden');
    document.getElementById('waiting-indicator')?.classList.add('hidden');
    return;
  }

  // Top tier: card-granted actions (e.g. Carambor-style taps), otherwise
  // only reachable via portrait click. Rendered here in addition to that
  // affordance — not a replacement — so the fixed slot always exists once
  // any such ability is viable, and multiple simultaneously-viable
  // abilities collapse into one menu instead of one button apiece.
  if (specialTier) {
    const grantedActionEvals = view.legalActions.filter(
      ea => ea.viable && classifyActionKind(ea.action.type) === 'special',
    );
    if (grantedActionEvals.length > 0) {
      const grantedActions = grantedActionEvals.map(ea => ea.action as ActivateGrantedAction);
      const specialBtn = document.createElement('button');
      specialBtn.className = 'special-action-btn';
      specialBtn.textContent = 'Special ▾';
      specialBtn.onclick = () => {
        const resolveName = (id: CardInstanceId): string | undefined => {
          const defId = appState.lastInstanceLookup(id);
          return defId ? cardPool[defId as string]?.name : undefined;
        };
        const resolveCompanyName = ownCompanyNameResolver(view, cardPool);
        showTooltipMenu(specialBtn, buildGrantedActionMenuItems(grantedActions, onAction, resolveName, resolveCompanyName), { placement: 'over' });
      };
      specialTier.appendChild(specialBtn);
    }
  }

  // While a discard choice is pending (end-of-turn discard, hand reduction,
  // reset-hand), offer a "Map" button: players often want to check where
  // their companies could go next turn before deciding what to discard. The
  // map opens with the "Possible moves" layer on.
  if (specialTier && view.self.movementPreview
    && view.legalActions.some(ea => ea.viable && ea.action.type === 'discard-card')) {
    const mapBtn = document.createElement('button');
    mapBtn.className = 'special-action-btn discard-map-btn';
    mapBtn.textContent = 'Map';
    mapBtn.title = 'Show possible moves on the map (End)';
    mapBtn.onclick = () => { toggleGameMap(true); };
    specialTier.appendChild(mapBtn);
  }

  // A corruption-check action only belongs on the generic bottom button when
  // it is the sole option: when several characters are simultaneously
  // eligible (e.g. Free Council's declare step, or Ren the Unclean's
  // selectable order), the player must choose which character checks by
  // clicking their portrait (see company-block.ts) — surfacing an arbitrary
  // one here as a "Roll" button would silently bypass that choice.
  const corruptionCheckCount = view.legalActions.filter(ea => ea.viable && ea.action.type === 'corruption-check').length;

  // Find a viable end-of-phase action (including chain priority pass) for the
  // bottom tier. `classifyActionKind` centralizes the whitelist of action
  // types this tier accepts (see button-classification.ts).
  const passEval = view.legalActions.find(ea =>
    ea.viable && classifyActionKind(ea.action.type) === 'end-of-phase'
    && !(ea.action.type === 'corruption-check' && corruptionCheckCount !== 1));
  const passAction = passEval?.action;
  const waitingEl = document.getElementById('waiting-indicator');
  if (!passAction) {
    // Wizard's Test (tw-365) makes two rolls, then the player chooses which
    // rolled total the ring's test uses — `choose-gold-ring-test-roll` has no
    // "default" pick (like the Free Council corruption-check case below), so
    // it is deliberately absent from the pass-like whitelist above rather
    // than having the generic button silently grab one option. Render one
    // button per rolled total instead of hiding the whole panel.
    const chooseTotalEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'choose-gold-ring-test-roll');
    if (chooseTotalEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of chooseTotalEvals) {
        const chooseAction = ea.action;
        if (chooseAction.type !== 'choose-gold-ring-test-roll') continue;
        const chooseBtn = document.createElement('button');
        chooseBtn.className = 'enter-site-btn gold-ring-choice-btn';
        chooseBtn.textContent = `Use ${chooseAction.rollTotal}`;
        chooseBtn.title = chooseAction.explanation;
        chooseBtn.onclick = () => onAction(chooseAction);
        inPhaseTier?.appendChild(chooseBtn);
      }
      return;
    }

    // The Great Hunt (wh-91): the controller chooses whether the opponent
    // reveals from their play deck or discard pile (`choose-great-hunt-source`).
    // Like the gold-ring choice above, there is no safe default pile to pick
    // silently, so it is deliberately absent from the pass-like whitelist —
    // render one button per offered pile instead of hiding the whole panel.
    const greatHuntSourceEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'choose-great-hunt-source');
    if (greatHuntSourceEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of greatHuntSourceEvals) {
        const chooseAction = ea.action;
        if (chooseAction.type !== 'choose-great-hunt-source') continue;
        const chooseBtn = document.createElement('button');
        chooseBtn.className = 'enter-site-btn great-hunt-choice-btn';
        chooseBtn.textContent = chooseAction.source === 'deck' ? 'Reveal Play Deck' : 'Reveal Discard Pile';
        chooseBtn.onclick = () => onAction(chooseAction);
        inPhaseTier?.appendChild(chooseBtn);
      }
      return;
    }

    // The Hunt (dm-143): the controller names one hazard-creature instance
    // among the candidates `findHuntCandidates` found in the opponent's play
    // deck/discard pile (`choose-hunt-target`). Like the two choices above,
    // there is no safe default creature to name silently, so it is
    // deliberately absent from the pass-like whitelist — render one button
    // per named candidate instead of hiding the whole panel. The action
    // carries `definitionId` directly (see `ChooseHuntTargetAction`), so the
    // label never needs to resolve the creature's identity through the
    // acting player's own (possibly still-redacted) view of the opponent's
    // deck/discard pile.
    const huntTargetEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'choose-hunt-target');
    if (huntTargetEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of huntTargetEvals) {
        const chooseAction = ea.action;
        if (chooseAction.type !== 'choose-hunt-target') continue;
        const creatureName = cardPool[chooseAction.definitionId as string]?.name ?? chooseAction.definitionId as string;
        const chooseBtn = document.createElement('button');
        chooseBtn.className = 'enter-site-btn hunt-target-choice-btn';
        chooseBtn.textContent = `Name ${creatureName}`;
        chooseBtn.onclick = () => onAction(chooseAction);
        inPhaseTier?.appendChild(chooseBtn);
      }
      return;
    }

    // Riddling Talk (td-148), after a successful riddling roll: the player
    // names any hazard card, blind, hoping it is in the opponent's hand
    // (`riddling-guess`, one action per distinct hazard name — hundreds of
    // them). One button per name would flood the panel, so render a text
    // input backed by a <datalist> of the offered names plus a "Name card"
    // button that sends the action whose name matches the typed text. Bug
    // report ba0a081645567005 (game mxdv118k-mn4v96, seq 233): neither this
    // step nor the preceding `riddling-attempt` roll had any UI.
    const riddlingGuessEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'riddling-guess');
    if (riddlingGuessEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      renderRiddlingGuessPicker(riddlingGuessEvals.map(ea => ea.action), inPhaseTier, onAction);
      return;
    }

    // Forced discard of one card of the victim's choice (`force-discard-card`
    // pending resolution): Echoes of the Song (wh-17) makes the opponent
    // discard a stage card, Rolled down to the Sea (wh-29) a ring. The
    // candidates may sit in hand, on a character, or in the general
    // cards-in-play row, and no board affordance existed for any of them —
    // the pass button hid and, since viable actions did exist, the
    // "Waiting…" indicator was suppressed too, leaving no control on screen.
    // Bug report 362df0456e01aa75 (game mxahfra8-6uedrd, seq 594): "When
    // playing to remove Stage Card, we don't get anyway to remove one."
    // There is no safe default card to discard, so render one button per
    // candidate.
    const forceDiscardEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'force-discard-card');
    if (forceDiscardEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of forceDiscardEvals) {
        const discardAction = ea.action;
        if (discardAction.type !== 'force-discard-card') continue;
        const defId = appState.lastInstanceLookup(discardAction.cardInstanceId);
        const cardName = (defId ? cardPool[defId as string]?.name : undefined) ?? discardAction.cardInstanceId as string;
        const discardBtn = document.createElement('button');
        discardBtn.className = 'enter-site-btn force-discard-choice-btn';
        discardBtn.textContent = `Discard ${cardName}`;
        discardBtn.onclick = () => onAction(discardAction);
        inPhaseTier?.appendChild(discardBtn);
      }
      return;
    }

    // Long Dark Reach (dm-70): the card-player names one eligible creature
    // revealed from the top of their own play deck to immediately attack the
    // targeted company (`choose-long-dark-reach-attacker`). Mechanically the
    // mirror of The Hunt above — same mandatory no-default choice, same
    // `definitionId`-carrying action shape (`ChooseLongDarkReachAttackerAction`
    // deliberately mirrors `ChooseHuntTargetAction`) — so it gets the same
    // treatment: one button per eligible candidate instead of falling through
    // to the "no pass action" branch below, which hides both the pass button
    // and the waiting indicator (a viable action does exist) and leaves no
    // visible control at all. Bug report 83d850ee4f0f258d (game
    // mtrpvojh-cfw2na, seq 98): "revealed a dragon (Bairanax) I should be able
    // to play, but clicking on it (or any other card) does nothing."
    const longDarkReachEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'choose-long-dark-reach-attacker');
    if (longDarkReachEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of longDarkReachEvals) {
        const chooseAction = ea.action;
        if (chooseAction.type !== 'choose-long-dark-reach-attacker') continue;
        const creatureName = cardPool[chooseAction.definitionId as string]?.name ?? chooseAction.definitionId as string;
        const chooseBtn = document.createElement('button');
        chooseBtn.className = 'enter-site-btn long-dark-reach-choice-btn';
        chooseBtn.textContent = `Attack with ${creatureName}`;
        chooseBtn.onclick = () => onAction(chooseAction);
        inPhaseTier?.appendChild(chooseBtn);
      }
      return;
    }

    // Desire All for Thy Belly (ba-16), step 1: the card-player must choose
    // one of the cards revealed from the top of the OPPONENT's play deck to
    // show (`desire-choose-shown-card`, mandatory, no pass). Those cards sit
    // in the opponent's play deck, which has no pile-picking flow, so render
    // one button per revealed card instead of falling through to the "no pass
    // action" branch below (which hides every control). Bug report
    // 4e5fcb4311a5da27 (game mwdm9yf5-0n2hrq, seq 841): "i can see four cards
    // from my opponents deck, but from there the game is stuck".
    const desireShowEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'desire-choose-shown-card');
    if (desireShowEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of desireShowEvals) {
        const showAction = ea.action;
        if (showAction.type !== 'desire-choose-shown-card') continue;
        const defId = appState.lastInstanceLookup(showAction.cardInstanceId);
        const name = defId ? cardPool[defId as string]?.name : undefined;
        const showBtn = document.createElement('button');
        showBtn.className = 'enter-site-btn desire-show-card-btn';
        showBtn.textContent = `Show ${name ?? showAction.cardInstanceId as string}`;
        showBtn.onclick = () => onAction(showAction);
        inPhaseTier?.appendChild(showBtn);
      }
      return;
    }

    // Desire All for Thy Belly (ba-16), step 2: the opponent must choose the
    // penalty — remove the shown card from the game, or permanently reduce
    // their hand size by one (`desire-choose-penalty`, mandatory, no pass).
    const desirePenaltyEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'desire-choose-penalty');
    if (desirePenaltyEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of desirePenaltyEvals) {
        const penaltyAction = ea.action;
        if (penaltyAction.type !== 'desire-choose-penalty') continue;
        const penaltyBtn = document.createElement('button');
        penaltyBtn.className = 'enter-site-btn desire-penalty-btn';
        penaltyBtn.textContent = penaltyAction.penalty === 'remove-from-game'
          ? 'Remove shown card from game'
          : 'Reduce hand size by one';
        penaltyBtn.onclick = () => onAction(penaltyAction);
        inPhaseTier?.appendChild(penaltyBtn);
      }
      return;
    }

    // CoE 3.47 general-influence overflow: the player left their organization
    // phase over their general influence and must remove one of several
    // named characters (`influence-overflow-discard`). Like the two choices
    // above, there is no safe default to auto-pick, so render one button per
    // candidate rather than falling through to the "no pass action" branch
    // below — which hides both the pass button and the waiting indicator
    // (since a viable action *does* exist), leaving no visible control at all.
    const overflowDiscardEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'influence-overflow-discard');
    if (overflowDiscardEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of overflowDiscardEvals) {
        const discardAction = ea.action;
        if (discardAction.type !== 'influence-overflow-discard') continue;
        const defId = appState.lastInstanceLookup(discardAction.characterInstanceId);
        const charName = defId ? cardPool[defId as string]?.name : undefined;
        const discardBtn = document.createElement('button');
        discardBtn.className = 'enter-site-btn influence-overflow-discard-btn';
        discardBtn.textContent = `Remove ${charName ?? discardAction.characterInstanceId as string}`;
        discardBtn.onclick = () => onAction(discardAction);
        inPhaseTier?.appendChild(discardBtn);
      }
      return;
    }

    // Unhappy Blows (as-42): the company's owner must pick characters to
    // return to hand until their combined mind meets the rolled threshold
    // (`select-return-to-hand-character`, repeatable). Until it is met no
    // `pass` exists, so without this branch we fell through to the "no pass
    // action" case below and hid the whole panel — bug report
    // b8875b817a1ce939 (game mvry8ilh-e14ten, seq 2029): "ai opponent played
    // Unhappy blows, now game frozen, no options for me to perform".
    if (renderReturnToHandButtons(view, onAction, inPhaseTier)) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      return;
    }

    // Call of Home / Pilfer Anything Unwatched (tw-18, as-33): a character
    // returned to hand may have one held item transferred to a company-mate
    // (`transfer-returned-item`) instead of it staying discarded. Like the
    // three choices above, declining is not a privileged default — the
    // player must actively choose which mate (if any) receives the item —
    // so it is deliberately absent from the pass-like whitelist. Render one
    // button per item/mate pair plus a "Leave Discarded" button rather than
    // falling through to the "no pass action" branch below, which would hide
    // the panel entirely while these actions are viable — bug report
    // fee86d3b1b398160 (game mt90y8eu-u0ndem, seq 52): "Game froze after
    // opponent successfully played Call of Home on my Círdan. No option to
    // move game state forward."
    const transferReturnedItemEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'transfer-returned-item');
    if (transferReturnedItemEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of transferReturnedItemEvals) {
        const transferAction = ea.action;
        if (transferAction.type !== 'transfer-returned-item') continue;
        const transferBtn = document.createElement('button');
        transferBtn.className = 'enter-site-btn transfer-returned-item-btn';
        if (transferAction.itemInstanceId && transferAction.targetCharacterId) {
          const itemDefId = appState.lastInstanceLookup(transferAction.itemInstanceId);
          const itemName = itemDefId ? cardPool[itemDefId as string]?.name : undefined;
          const targetDefId = appState.lastInstanceLookup(transferAction.targetCharacterId);
          const targetName = targetDefId ? cardPool[targetDefId as string]?.name : undefined;
          transferBtn.textContent = `Give ${itemName ?? transferAction.itemInstanceId as string} to ${targetName ?? transferAction.targetCharacterId as string}`;
        } else {
          transferBtn.textContent = 'Leave Discarded';
        }
        transferBtn.onclick = () => onAction(transferAction);
        inPhaseTier?.appendChild(transferBtn);
      }
      return;
    }

    // Leaf Brooch (dm-171) discard-substitute-offer: a non-special item about
    // to be forced-discarded may be saved by discarding a substitute item
    // instead. Like transfer-returned-item above, declining is not a
    // privileged default — the substitute is a company asset the player must
    // actively choose to spend — so it is deliberately absent from the
    // pass-like whitelist. Render one "Save" button per offered item plus a
    // decline button rather than falling through to the "no pass action"
    // branch below, which would hide the panel entirely while these actions
    // are viable, leaving no visible way to continue after playing a tested
    // gold ring (e.g. The One Ring). Bug report 11322040de8c98af (game
    // mtw1m0pg-7lp8hj, seq 787): "I cant go on after playing The one ring."
    const discardSubstituteEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'use-discard-substitute');
    if (discardSubstituteEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      let declineItemName: string | undefined;
      let declineAmbiguous = false;
      for (const ea of discardSubstituteEvals) {
        const useAction = ea.action;
        if (useAction.type !== 'use-discard-substitute') continue;
        if (!useAction.itemInstanceId) continue;
        const itemDefId = appState.lastInstanceLookup(useAction.itemInstanceId);
        const itemName = itemDefId ? cardPool[itemDefId as string]?.name : undefined;
        if (declineItemName === undefined) declineItemName = itemName;
        else if (declineItemName !== itemName) declineAmbiguous = true;
        const saveBtn = document.createElement('button');
        saveBtn.className = 'enter-site-btn discard-substitute-choice-btn';
        saveBtn.textContent = `Save ${itemName ?? useAction.itemInstanceId as string}`;
        saveBtn.onclick = () => onAction(useAction);
        inPhaseTier?.appendChild(saveBtn);
      }
      const declineAction = discardSubstituteEvals
        .map(ea => ea.action)
        .find((a): a is Extract<GameAction, { type: 'use-discard-substitute' }> => a.type === 'use-discard-substitute' && !a.itemInstanceId);
      if (declineAction) {
        const declineBtn = document.createElement('button');
        declineBtn.className = 'enter-site-btn discard-substitute-choice-btn';
        declineBtn.textContent = !declineAmbiguous && declineItemName ? `Discard ${declineItemName}` : 'Decline Substitute';
        declineBtn.onclick = () => onAction(declineAction);
        inPhaseTier?.appendChild(declineBtn);
      }
      return;
    }

    // Elf-song (tw-223) remove-corruption-offer: when Elf-song enters play,
    // each character at a Haven "may" remove one corruption card. Like
    // use-discard-substitute above, declining is not a privileged default, so
    // it is deliberately absent from the pass-like whitelist. Render one
    // "Remove <card>" button per corruption card plus a "Keep Corruption"
    // decline button rather than falling through to the "no pass action"
    // branch below, which would hide the panel entirely while these actions
    // are viable. Bug report 31c41fd957ebe4c4 (game mufvkgk8-f5s9w4, seq 538):
    // "played [Elf-song] during long event, and now there is no other
    // possible action to do. game seems 'stuck'".
    const corruptionOfferEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'remove-corruption-offer');
    if (corruptionOfferEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      let declineAction: GameAction | undefined;
      for (const ea of corruptionOfferEvals) {
        const offerAction = ea.action;
        if (offerAction.type !== 'remove-corruption-offer') continue;
        if (!offerAction.corruptionInstanceId) {
          declineAction = offerAction;
          continue;
        }
        const corruptionDefId = appState.lastInstanceLookup(offerAction.corruptionInstanceId);
        const corruptionName = corruptionDefId ? cardPool[corruptionDefId as string]?.name : undefined;
        const removeBtn = document.createElement('button');
        removeBtn.className = 'enter-site-btn corruption-offer-choice-btn';
        removeBtn.textContent = `Remove ${corruptionName ?? offerAction.corruptionInstanceId as string}`;
        removeBtn.onclick = () => onAction(offerAction);
        inPhaseTier?.appendChild(removeBtn);
      }
      if (declineAction) {
        const decline = declineAction;
        const declineBtn = document.createElement('button');
        declineBtn.className = 'enter-site-btn corruption-offer-choice-btn';
        declineBtn.textContent = 'Keep Corruption';
        declineBtn.onclick = () => onAction(decline);
        inPhaseTier?.appendChild(declineBtn);
      }
      return;
    }

    // The Windlord Found Me (dm-164) wizard-search-on-store: storing the card
    // at a Haven lets the player search their play deck or discard pile for a
    // Wizard (`play-wizard-from-search`) or decline (`skip-wizard-search`).
    // Neither type is in the pass-like whitelist, so without this branch the
    // panel hid entirely while these actions were viable. Bug report
    // f0ce310d1b10f47f (game mvckr9fe-clofvk, seq 393): "stored this card at
    // rivendel during organization phase and the game froze".
    const wizardSearchEvals = view.legalActions.filter(ea => ea.viable
      && (ea.action.type === 'play-wizard-from-search' || ea.action.type === 'skip-wizard-search'));
    if (wizardSearchEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      for (const ea of wizardSearchEvals) {
        const searchAction = ea.action;
        const searchBtn = document.createElement('button');
        searchBtn.className = 'enter-site-btn wizard-search-choice-btn';
        if (searchAction.type === 'play-wizard-from-search') {
          const wizardName = cardPool[searchAction.wizardDefinitionId as string]?.name ?? searchAction.wizardDefinitionId as string;
          const pile = searchAction.source === 'play-deck' ? 'Play Deck' : 'Discard Pile';
          searchBtn.textContent = `Play ${wizardName} from ${pile}`;
        } else {
          searchBtn.textContent = 'Skip Wizard Search';
        }
        searchBtn.onclick = () => onAction(searchAction);
        inPhaseTier?.appendChild(searchBtn);
      }
      return;
    }

    // Gems of Arda (dm-170) store-item-play-offer: after storing the card the
    // player may tap a company character to play an item onto him
    // (`play-store-item-offer`) or decline (`pass`). The play choice is not in
    // the pass-like whitelist, so render one button per candidate alongside
    // a decline button.
    const storePlayEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'play-store-item-offer');
    if (storePlayEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      const nameOf = (id: CardInstanceId): string => {
        const defId = appState.lastInstanceLookup(id);
        return (defId ? cardPool[defId as string]?.name : undefined) ?? (id as string);
      };
      for (const ea of storePlayEvals) {
        const playAction = ea.action;
        if (playAction.type !== 'play-store-item-offer') continue;
        const playBtn = document.createElement('button');
        playBtn.className = 'enter-site-btn store-item-play-choice-btn';
        const pile = playAction.source === 'hand' ? 'hand' : 'discard pile';
        playBtn.textContent = `Tap ${nameOf(playAction.characterId)}: play ${nameOf(playAction.cardInstanceId)} from ${pile}`;
        playBtn.onclick = () => onAction(playAction);
        inPhaseTier?.appendChild(playBtn);
      }
      const decline = view.legalActions.find(ea => ea.viable && ea.action.type === 'pass');
      if (decline) {
        const declineBtn = document.createElement('button');
        declineBtn.className = 'enter-site-btn store-item-play-choice-btn';
        declineBtn.textContent = 'Decline';
        declineBtn.onclick = () => onAction(decline.action);
        inPhaseTier?.appendChild(declineBtn);
      }
      return;
    }

    // Chance of Being Lost (dm-49): after a passed roll the hazard player must
    // pick the moving company's replacement site (`swap-new-site-choice`). The
    // choice is mandatory with no default, so it is absent from the pass-like
    // whitelist; without this branch the panel hid entirely while these actions
    // were viable. Havens can hold several copies of one site, and those copies
    // are interchangeable, so each distinct card definition gets one button.
    // Bug report 15140d0e02b8ae3d (game mw3njyc8-tovajp, seq 157): "Im stuck".
    const swapSiteEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'swap-new-site-choice');
    if (swapSiteEvals.length > 0) {
      btn.classList.add('hidden');
      waitingEl?.classList.add('hidden');
      const offeredSites = new Set<string>();
      for (const ea of swapSiteEvals) {
        const swapAction = ea.action;
        if (swapAction.type !== 'swap-new-site-choice') continue;
        const siteKey = (appState.lastInstanceLookup(swapAction.replacementSiteInstanceId) ?? swapAction.replacementSiteInstanceId) as string;
        if (offeredSites.has(siteKey)) continue;
        offeredSites.add(siteKey);
        const swapBtn = document.createElement('button');
        swapBtn.className = 'enter-site-btn swap-new-site-choice-btn';
        swapBtn.textContent = swapAction.explanation;
        swapBtn.onclick = () => onAction(swapAction);
        inPhaseTier?.appendChild(swapBtn);
      }
      return;
    }

    // Tutorial enter-or-skip:the script demands entering the site, so the
    // gate demoted the normal Skip (pass) to non-viable — which would hide
    // the whole button pair. Show the familiar Enter/Skip controls anyway:
    // Enter live, Skip disabled with the tutorial reason as its tooltip.
    if (view.tutorial && view.phaseState.phase === Phase.Site && view.phaseState.step === 'enter-or-skip') {
      const enterEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'enter-site');
      const gatedSkip = view.legalActions.find(ea => !ea.viable && ea.action.type === 'pass');
      if (enterEval && gatedSkip) {
        btn.classList.remove('hidden');
        btn.textContent = 'Enter';
        btn.onclick = () => onAction(enterEval.action);
        const skipBtn = document.createElement('button');
        skipBtn.id = 'enter-site-btn';
        skipBtn.className = 'enter-site-btn';
        skipBtn.textContent = 'Skip';
        skipBtn.disabled = true;
        skipBtn.title = 'reason' in gatedSkip && typeof gatedSkip.reason === 'string' ? gatedSkip.reason : '';
        inPhaseTier?.appendChild(skipBtn);
        waitingEl?.classList.add('hidden');
        return;
      }
    }
    btn.classList.add('hidden');
    const hasViable = view.legalActions.some(ea => ea.viable);
    waitingEl?.classList.toggle('hidden', hasViable);
    return;
  }
  waitingEl?.classList.add('hidden');

  // Choose label based on action type and phase
  const label = passButtonLabel(passAction, view);

  btn.textContent = label;
  btn.classList.remove('hidden');
  if (isEmptyCharacterDraftStop(passAction, view)) {
    btn.onclick = () => {
      void showConfirm(
        'Stop drafting with no characters? You will start the game with an empty company.',
        { okLabel: 'Stop Drafting', cancelLabel: 'Keep Drafting', destructive: true },
      ).then(ok => { if (ok) onAction(passAction); });
    };
  } else {
    btn.onclick = () => onAction(passAction);
  }

  // Mirror of Galadriel (tw-282): after looking at the opponent's hand, the
  // card-player may choose to look at the top of their own or the opponent's
  // play deck (`choose-peek-deck`), or decline via the ordinary `pass`
  // action ("You may …"). Because declining is always viable here, `pass`
  // satisfies the whitelist above and becomes the primary button on its own
  // — `choose-peek-deck` has no dedicated branch, so its two options never
  // got a button and only "Pass" appeared. Bug report 76f10a4472a2479f (game
  // mud1o3t3-9noe2r, seq 796): "The UI did not give me an option to look at
  // either play book. The only option the UI provided was to pass." Add a
  // button per offered deck alongside the existing Pass button.
  const peekDeckEvals = view.legalActions.filter(ea => ea.viable && ea.action.type === 'choose-peek-deck');
  for (const ea of peekDeckEvals) {
    const peekAction = ea.action;
    if (peekAction.type !== 'choose-peek-deck') continue;
    const peekBtn = document.createElement('button');
    peekBtn.className = 'enter-site-btn peek-deck-choice-btn';
    peekBtn.textContent = peekAction.deckOwner === 'self' ? 'Look at Own Deck' : "Look at Opponent's Deck";
    peekBtn.onclick = () => onAction(peekAction);
    inPhaseTier?.appendChild(peekBtn);
  }

  // Unhappy Blows (as-42): once the selection meets the mind threshold the
  // `pass` (finalize) button appears, but the player may still return more
  // characters ("any number ... whose total mind equals or exceeds").
  renderReturnToHandButtons(view, onAction, inPhaseTier);

  renderTapTakeItemButtons(view, onAction, inPhaseTier);

  // When the primary button is a non-pass action (e.g. Draw) and a pass action
  // also exists, show a secondary Pass button so both options are available.
  if (passAction.type !== 'pass') {
    const secondaryPass = view.legalActions.find(ea => ea.viable && ea.action.type === 'pass');
    if (secondaryPass) {
      const passBtn2 = document.createElement('button');
      passBtn2.id = 'secondary-pass-btn';
      passBtn2.className = 'enter-site-btn'; // reuse same styling
      passBtn2.textContent = passButtonLabel(secondaryPass.action, view);
      passBtn2.onclick = () => onAction(secondaryPass.action);
      inPhaseTier?.appendChild(passBtn2);
    }
  }

  // During untap phase, add hazard sideboard buttons for the hazard player
  if (view.phaseState.phase === Phase.Untap && view.activePlayer !== view.self.id) {
    const toDiscardEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'start-hazard-sideboard-to-discard');
    if (toDiscardEval) {
      const toDiscardBtn = document.createElement('button');
      toDiscardBtn.className = 'enter-site-btn hazard-sb-btn';
      toDiscardBtn.textContent = 'Hazards to Discard';
      toDiscardBtn.onclick = () => onAction(toDiscardEval.action);
      inPhaseTier?.appendChild(toDiscardBtn);
    }
    const toDeckEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'start-hazard-sideboard-to-deck');
    if (toDeckEval) {
      const toDeckBtn = document.createElement('button');
      toDeckBtn.className = 'enter-site-btn hazard-sb-btn';
      toDeckBtn.textContent = 'Hazard to Deck';
      toDeckBtn.onclick = () => onAction(toDeckEval.action);
      inPhaseTier?.appendChild(toDeckBtn);
    }
  }

  // During signal-end, add a "Call Council" button if available
  if (view.phaseState.phase === Phase.EndOfTurn && view.phaseState.step === 'signal-end') {
    const councilEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'call-free-council');
    if (councilEval) {
      const councilBtn = document.createElement('button');
      councilBtn.id = 'call-council-btn';
      councilBtn.className = 'enter-site-btn';
      councilBtn.textContent = 'Call Council';
      councilBtn.onclick = () => onAction(councilEval.action);
      inPhaseTier?.appendChild(councilBtn);
    }
  }

  // During declare-company-attack, render Attack button(s) for each target.
  // With one target the Attack button becomes primary (most expected action),
  // and Skip CvCC is demoted to a secondary slot. With multiple targets all
  // Attack buttons are added as secondary slots alongside the Skip CvCC primary.
  if (!view.combat && view.phaseState.phase === Phase.Site && view.phaseState.step === 'declare-company-attack') {
    const attackEvals = view.legalActions.filter(
      ea => ea.viable && ea.action.type === 'declare-company-attack',
    );
    if (attackEvals.length === 1) {
      btn.textContent = 'Attack';
      btn.onclick = () => onAction(attackEvals[0].action);

      const skipBtn = document.createElement('button');
      skipBtn.id = 'skip-cvcc-btn';
      skipBtn.className = 'enter-site-btn';
      skipBtn.textContent = 'Skip CvCC';
      skipBtn.onclick = () => onAction(passAction);
      inPhaseTier?.appendChild(skipBtn);
    } else if (attackEvals.length > 1) {
      // Several opponent companies share the site: label each button with the
      // target company's title character so the player can tell them apart.
      for (const atk of attackEvals) {
        const action = atk.action;
        if (action.type !== 'declare-company-attack') continue;
        const target = view.opponent.companies.find(c => c.id === action.targetCompanyId);
        const titleChar = target ? getTitleCharacter(target.characters, view.opponent.characters, cardPool) : undefined;
        const titleName = titleChar ? cardPool[titleChar.definitionId as string]?.name : undefined;
        const attackBtn = document.createElement('button');
        attackBtn.className = 'enter-site-btn cvcc-attack-btn';
        attackBtn.textContent = titleName ? `Attack ${titleName}'s company` : 'Attack';
        attackBtn.onclick = () => onAction(action);
        inPhaseTier?.appendChild(attackBtn);
      }
    }
  }

  // During play-site-auto-attack (The Under-leas dm-40, The Gem-deeps dm-30,
  // Framsburg td-175 …) the hazard player may play one eligible creature from
  // hand as the site's automatic-attack. The hand card is clickable, but with
  // only a generic pass button on the bar nothing pointed the player at it,
  // so the option went unnoticed and was passed away (bug report
  // ce4387311a155b37: Cave-drake at The Under-leas). Offer one explicit
  // button per eligible creature alongside the "Skip Auto-attack" pass.
  if (view.phaseState.phase === Phase.Site && view.phaseState.step === 'play-site-auto-attack') {
    for (const ea of view.legalActions) {
      const action = ea.action;
      if (!ea.viable || action.type !== 'play-site-auto-attack') continue;
      const handCard = view.self.hand.find(c => c.instanceId === action.cardInstanceId);
      const name = handCard ? cardPool[handCard.definitionId as string]?.name : undefined;
      const playBtn = document.createElement('button');
      playBtn.className = 'enter-site-btn';
      playBtn.textContent = name ? `Play ${name} as auto-attack` : 'Play auto-attack';
      playBtn.onclick = () => onAction(action);
      inPhaseTier?.appendChild(playBtn);
    }
  }

  // During enter-or-skip, promote "Enter" to the primary pass button slot
  // (bottom-most, triggered by the Enter key) and demote "Skip" to the
  // secondary slot above it. Entering the site is the usual choice, so it
  // should be the default that Enter fires.
  if (view.phaseState.phase === Phase.Site && view.phaseState.step === 'enter-or-skip') {
    const enterEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'enter-site');
    if (enterEval) {
      btn.textContent = 'Enter';
      btn.onclick = () => onAction(enterEval.action);

      const skipBtn = document.createElement('button');
      skipBtn.id = 'enter-site-btn';
      skipBtn.className = 'enter-site-btn';
      skipBtn.textContent = 'Skip';
      skipBtn.onclick = () => onAction(passAction);
      inPhaseTier?.appendChild(skipBtn);
    }
  }
}

/**
 * Render the Riddling Talk (td-148) name-a-card picker into `container`:
 * a text input with a `<datalist>` of every offered name, and a "Name card"
 * button. The button (or Enter in the input) sends the `riddling-guess`
 * action whose `guessedCardName` matches the typed text case-insensitively;
 * an unmatched entry only flags the input as invalid.
 */
function renderRiddlingGuessPicker(
  actions: readonly GameAction[],
  container: HTMLElement | null,
  onAction: (action: GameAction) => void,
): void {
  if (!container) return;
  const byName = new Map<string, GameAction>();
  for (const action of actions) {
    if (action.type !== 'riddling-guess') continue;
    byName.set(action.guessedCardName.toLowerCase(), action);
  }

  const listId = 'riddling-guess-names';
  const datalist = document.createElement('datalist');
  datalist.id = listId;
  for (const action of actions) {
    if (action.type !== 'riddling-guess') continue;
    const option = document.createElement('option');
    option.value = action.guessedCardName;
    datalist.appendChild(option);
  }

  const input = document.createElement('input');
  input.className = 'riddling-guess-input';
  input.setAttribute('list', listId);
  input.placeholder = 'Name a hazard card…';

  const submit = (): void => {
    const match = byName.get(input.value.trim().toLowerCase());
    if (!match) {
      input.classList.add('invalid');
      return;
    }
    input.classList.remove('invalid');
    onAction(match);
  };

  input.onkeydown = (ev: KeyboardEvent) => { if (ev.key === 'Enter') submit(); };

  const nameBtn = document.createElement('button');
  nameBtn.className = 'enter-site-btn riddling-guess-btn';
  nameBtn.textContent = 'Name card';
  nameBtn.onclick = submit;

  container.appendChild(datalist);
  container.appendChild(input);
  container.appendChild(nameBtn);
}
