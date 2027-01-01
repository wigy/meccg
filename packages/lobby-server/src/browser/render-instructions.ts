/**
 * @module render-instructions
 *
 * Renders the pass/action button in the visual game view. Phase-step
 * instruction text was removed (it duplicated the phase meter); the only
 * surviving guidance — live targeting hints — now renders inside the phase
 * meter breadcrumb (see {@link module:render-phase-meter}).
 */

import type { PlayerView, GameAction, ActivateGrantedAction, CardInstanceId, TapTakeItemAction, FinishPeekDeckAction, ViewCard } from '@meccg/shared';
import { Phase, getTitleCharacter } from '@meccg/shared';
import { appState, cardPool } from './app-state.js';
import { passButtonLabel } from './pass-button-label.js';
import { classifyActionKind } from './button-classification.js';
import { showTooltipMenu } from './tooltip-menu.js';
import { buildGrantedActionMenuItems, ownCompanyNameResolver } from './company-modals.js';
import { showConfirm } from './dialog.js';
import { openPeekedDeckCards } from './render-piles.js';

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
 * Names of the player's own companies that could still plan movement this
 * Organization phase (i.e. have a viable `plan-movement` legal action), or
 * an empty list when `passAction` is not the Organization end-of-phase pass.
 *
 * Staying put is legal (CoE 2: each company *may* move to a new site), so the engine
 * correctly accepts the pass — but the "Next Phase" button is a single,
 * unconfirmed click and movement cannot be planned once Organization ends.
 * Improvement request d7099d8255852c34 (game my2efmfj-6iyey7): the player
 * repeatedly passed Organization without picking a destination for one or
 * all of their companies (turns 6 and 8) and had no way to go back.
 */
export function companiesWithoutPlannedMovement(passAction: GameAction, view: PlayerView): string[] {
  if (passAction.type !== 'pass' || view.phaseState.phase !== Phase.Organization) return [];
  if (view.activePlayer !== view.self.id) return [];
  const companyIds = new Set<string>();
  for (const ea of view.legalActions) {
    if (ea.viable && ea.action.type === 'plan-movement') companyIds.add(ea.action.companyId as string);
  }
  const names: string[] = [];
  for (const company of view.self.companies) {
    if (!companyIds.has(company.id as string)) continue;
    const titleChar = getTitleCharacter(company.characters, view.self.characters, cardPool);
    const titleName = titleChar ? cardPool[titleChar.definitionId as string]?.name : undefined;
    names.push(titleName ? `${titleName}'s company` : 'a company');
  }
  return names;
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

/** Name of the card behind instance `id`, if this client can resolve it. */
function cardNameOf(id: CardInstanceId): string | undefined {
  const defId = appState.lastInstanceLookup(id);
  return defId ? cardPool[defId as string]?.name : undefined;
}

/** Name of the card behind instance `id`, falling back to the raw id. */
function instanceName(id: CardInstanceId): string {
  return cardNameOf(id) ?? (id as string);
}

/** Name of card definition `defId`, falling back to the raw id. */
function definitionName(defId: string): string {
  return cardPool[defId]?.name ?? defId;
}

/** Hide both the bottom-tier pass button and the "Waiting…" indicator. */
function hidePassAndWaiting(btn: HTMLElement, waitingEl: HTMLElement | null): void {
  btn.classList.add('hidden');
  waitingEl?.classList.add('hidden');
}

/** Append an `enter-site-btn`-styled button sending `action` to `tier`. */
function appendChoiceButton(
  tier: HTMLElement | null,
  className: string,
  label: string,
  action: GameAction,
  onAction: (action: GameAction) => void,
): HTMLButtonElement {
  const choiceBtn = document.createElement('button');
  choiceBtn.className = `enter-site-btn ${className}`;
  choiceBtn.textContent = label;
  choiceBtn.onclick = () => onAction(action);
  tier?.appendChild(choiceBtn);
  return choiceBtn;
}

/** The legal action variant with type `T`. */
type ActionOf<T extends GameAction['type']> = Extract<GameAction, { type: T }>;

/**
 * A choice rendered as in-phase-tier buttons: the action types it covers and
 * how to render the viable actions of those types (in legal-action order).
 */
interface ChoiceEntry {
  readonly types: readonly GameAction['type'][];
  readonly render: (
    actions: readonly GameAction[],
    view: PlayerView,
    onAction: (action: GameAction) => void,
    tier: HTMLElement | null,
  ) => void;
}

/**
 * A {@link ChoiceEntry} rendering one button per viable action of `types`,
 * labelled by `label` (and tooltipped by `title`, when given).
 */
function oneButtonPer<T extends GameAction['type']>(
  types: readonly T[],
  className: string,
  label: (action: ActionOf<T>, view: PlayerView) => string,
  title?: (action: ActionOf<T>) => string,
): ChoiceEntry {
  return {
    types,
    render: (actions, view, onAction, tier) => {
      for (const action of actions) {
        const typed = action as ActionOf<T>;
        const choiceBtn = appendChoiceButton(tier, className, label(typed, view), action, onAction);
        if (title) choiceBtn.title = title(typed);
      }
    },
  };
}

/**
 * Render `entry` from the viable legal actions of its types into `tier`.
 * Returns true when at least one such action exists.
 */
function renderChoice(
  entry: ChoiceEntry,
  view: PlayerView,
  onAction: (action: GameAction) => void,
  tier: HTMLElement | null,
): boolean {
  const actions = view.legalActions
    .filter(ea => ea.viable && entry.types.includes(ea.action.type))
    .map(ea => ea.action);
  if (actions.length === 0) return false;
  entry.render(actions, view, onAction, tier);
  return true;
}

/**
 * Unhappy Blows (as-42): the company's owner must pick characters to return
 * to hand until their combined mind meets the rolled threshold
 * (`select-return-to-hand-character`, repeatable, no safe default), so each
 * candidate gets its own "Return <name>" button. The finalizing `pass`
 * (offered once the selected mind meets the threshold) is rendered by the
 * ordinary bottom-tier button. Bug report b8875b817a1ce939 (game
 * mvry8ilh-e14ten, seq 2029): "ai opponent played Unhappy blows, now game
 * frozen, no options for me to perform".
 */
const RETURN_TO_HAND_CHOICE = oneButtonPer(['select-return-to-hand-character'], 'return-to-hand-select-btn', (action, view) => {
  const defId = appState.lastInstanceLookup(action.characterInstanceId);
  const def = defId ? cardPool[defId as string] : undefined;
  const mind = view.self.characters[action.characterInstanceId]?.effectiveStats.mind
    ?? (def && 'mind' in def ? def.mind : null);
  return `Return ${def?.name ?? action.characterInstanceId as string}${mind !== null && mind !== undefined ? ` (mind ${mind})` : ''}`;
});

/**
 * Mirror of Galadriel (tw-282): after looking at the opponent's hand, the
 * card-player may choose to look at the top of their own or the opponent's
 * play deck (`choose-peek-deck`), or decline via the ordinary `pass`. Because
 * declining is always viable, `pass` becomes the primary button on its own;
 * these buttons sit alongside it. Bug report 76f10a4472a2479f (game
 * mud1o3t3-9noe2r, seq 796): "The only option the UI provided was to pass."
 */
const PEEK_DECK_CHOICE = oneButtonPer(['choose-peek-deck'], 'peek-deck-choice-btn',
  action => action.deckOwner === 'self' ? 'Look at Own Deck' : "Look at Opponent's Deck");

/**
 * The looked-at cards of a `finish-peek-deck` action, top-first, as they
 * appear in the viewer's own projection (which unmasks exactly these cards
 * for the looking player — see `unmaskPeekedDeckCards` in the game server).
 */
function peekedDeckCards(action: FinishPeekDeckAction, view: PlayerView): ViewCard[] {
  const deck = action.deckOwner === 'self' ? view.self.playDeck : view.opponent.playDeck;
  const byId = new Map(deck.map(c => [c.instanceId as string, c]));
  return action.cardInstanceIds
    .map(id => byId.get(id as string))
    .filter((c): c is ViewCard => c !== undefined);
}

/**
 * Key of the peek whose cards were last auto-shown, so the pile browser opens
 * once when the look starts rather than on every re-render.
 */
let lastAutoShownPeekKey: string | null = null;

/**
 * Mirror of Galadriel (tw-282), step 2: the player looks at the top cards of
 * the chosen play deck. The pile browser opens with the cards as soon as the
 * look starts; "View Looked-at Cards" reopens it, and "Done Looking" sends
 * `finish-peek-deck`, which shuffles the cards back on top. Bug report
 * 5c0f64e61057c7f1 (game mxr9odh1-5lfetw, seq 773): the cards used to be
 * shuffled the moment the deck was chosen, so they were never shown.
 */
const PEEK_DECK_VIEW_CHOICE: ChoiceEntry = {
  types: ['finish-peek-deck'],
  render: (actions, view, onAction, tier) => {
    const action = actions.find((a): a is FinishPeekDeckAction => a.type === 'finish-peek-deck');
    if (!action) return;
    const title = action.deckOwner === 'self' ? 'Top of Your Play Deck' : "Top of Opponent's Play Deck";
    const show = (): void => openPeekedDeckCards(title, peekedDeckCards(action, view), cardPool);
    const viewBtn = document.createElement('button');
    viewBtn.className = 'enter-site-btn peek-deck-view-btn';
    viewBtn.textContent = `View Looked-at Cards (${action.cardInstanceIds.length})`;
    viewBtn.onclick = show;
    tier?.appendChild(viewBtn);
    appendChoiceButton(tier, 'peek-deck-done-btn', 'Done Looking (Shuffle Back)', action, onAction);
    const key = `${view.stateSeq}:${action.cardInstanceIds.join(',')}`;
    if (lastAutoShownPeekKey !== key) {
      lastAutoShownPeekKey = key;
      show();
    }
  },
};

/**
 * Enduring Tales (dm-125): after a card is discarded from hand, its owner may
 * move it to the top of their play deck instead (`recycle-hand-discard`), or
 * leave it discarded via the ordinary `pass`. Declining is always viable, so
 * `pass` took the primary button and the recycle option had no control at
 * all. Bug report 9b1c1a91d30a9430 (game mxh3ox3i-jw32pt, seq 1223): "I was
 * unable to find a button" to put Lesser Spiders on the play deck.
 */
const RECYCLE_HAND_DISCARD_CHOICE = oneButtonPer(['recycle-hand-discard'], 'recycle-hand-discard-btn',
  action => `Put ${instanceName(action.cardInstanceId)} on Play Deck`,
  () => 'Enduring Tales: move the discarded card to the top of your play deck instead of the discard pile');

/**
 * Knowledge of the Enemy (dm-147): when the opponent discards a non-unique
 * hazard, the owner of a stored Knowledge of the Enemy may discard it to
 * remove that hazard from the game (`remove-hazard-from-game`). Declining is
 * the ordinary `pass`, so the removal needs its own button.
 */
const REMOVE_HAZARD_FROM_GAME_CHOICE = oneButtonPer(['remove-hazard-from-game'], 'remove-hazard-from-game-btn',
  action => `Remove ${instanceName(action.hazardInstanceId)} from game`,
  action => `Discard stored ${instanceName(action.storedCardInstanceId)} to remove the hazard from the game`);

/**
 * Monstrosity of Diverse Shape (ba-21): once per turn the hazard player may
 * replay a Wolf or Animal creature that already attacked the company from
 * their discard pile (`spawn-replay-creature`). The source is a permanent-event
 * in play and the creature sits in the discard pile, so no hand card or board
 * click carried the action and only Pass rendered. One button per creature ×
 * keying method now sits alongside Pass. Bug report c92eac4aa4c1c48b (game
 * mxnnwf0n-x3y607, seq 836): Watcher in the Water could not be replayed.
 */
const SPAWN_REPLAY_CREATURE_CHOICE = oneButtonPer(['spawn-replay-creature'], 'spawn-replay-creature-btn',
  action => {
    const creature = instanceName(action.creatureInstanceId);
    return action.keyedBy
      ? `Replay ${creature} (keyed by ${action.keyedBy.method}: ${action.keyedBy.value})`
      : `Replay ${creature}`;
  },
  action => `${instanceName(action.sourceInstanceId)}: play this creature again from your discard pile (counts against the hazard limit)`);

/**
 * Rule 10.13: after a successful influence attempt made by revealing an
 * identical card, the player may play the revealed card with the influencing
 * character (`play-revealed-card`). Only a hand-card click carried the action
 * and the decline read as the ordinary "Pass Resources", so players passed
 * twice believing nothing had happened. One button per way to play the card
 * now sits alongside the pass button. Bug report: game ms8t1uh3-07ahdy,
 * seq 585 (Celeborn kept in hand).
 */
const REVEALED_CARD_PLAY_CHOICE = oneButtonPer(['play-revealed-card'], 'revealed-card-play-btn',
  action => {
    const card = instanceName(action.cardInstanceId);
    if (!action.controlledBy) return `Play ${card}`;
    if (action.controlledBy === 'general') return `Play ${card} under general influence`;
    return `Play ${card} under ${instanceName(action.controlledBy)}`;
  },
  () => 'Rule 10.13: play the revealed card with the influencing character (no site tap, no influence check)');

/**
 * Mandatory choices with no safe default, tried in order while no pass-like
 * action is viable: the first one with a viable action is rendered and the
 * pass button and waiting indicator are hidden. Each is absent from the
 * pass-like whitelist on purpose, and each once left the panel with no
 * control at all (bug report ids per entry).
 */
const NO_PASS_CHOICES: readonly ChoiceEntry[] = [
  // Wizard's Test (tw-365): two rolls, then the player picks which total the
  // ring's test uses.
  oneButtonPer(['choose-gold-ring-test-roll'], 'gold-ring-choice-btn',
    action => `Use ${action.rollTotal}`, action => action.explanation),
  // The Great Hunt (wh-91): the controller picks which opponent pile reveals.
  oneButtonPer(['choose-great-hunt-source'], 'great-hunt-choice-btn',
    action => action.source === 'deck' ? 'Reveal Play Deck' : 'Reveal Discard Pile'),
  // The Hunt (dm-143): name one hazard creature among the candidates. The
  // action carries `definitionId`, so the label never resolves the creature
  // through the (possibly redacted) view of the opponent's piles.
  oneButtonPer(['choose-hunt-target'], 'hunt-target-choice-btn',
    action => `Name ${definitionName(action.definitionId as string)}`),
  // The Riddle Game (td-156): the opponent picks his riddler.
  oneButtonPer(['riddle-game-choose'], 'riddle-game-choice-btn',
    action => `Riddle with ${instanceName(action.characterInstanceId)}`),
  {
    // Riddling Talk (td-148): name any hazard card, blind (one action per
    // distinct name — hundreds), so a datalist-backed text input replaces
    // per-name buttons. Bug report ba0a081645567005 (game mxdv118k-mn4v96).
    types: ['riddling-guess'],
    render: (actions, _view, onAction, tier) => renderRiddlingGuessPicker(actions, tier, onAction),
  },
  // Token of Goodwill (dm-160): after the diplomat's passed corruption check,
  // pick the company item to discard for the offering roll. The bearer's name
  // tells identical items apart. Bug report: game my8g4nai-z1s53f, seq 149.
  oneButtonPer(['goodwill-attempt'], 'goodwill-attempt-choice-btn',
    (action, view) => {
      const itemId = action.itemInstanceId;
      if (!itemId) return 'Goodwill Attempt Fails';
      const bearer = Object.values(view.self.characters)
        .find(c => c.items.some(i => i.instanceId === itemId));
      const bearerPart = bearer ? ` (${instanceName(bearer.instanceId)})` : '';
      return `Discard ${instanceName(itemId)}${bearerPart} and roll`;
    },
    action => action.explanation),
  // Forced discard of a victim-chosen card (`force-discard-card`): Echoes of
  // the Song (wh-17), Rolled down to the Sea (wh-29). Bug report
  // 362df0456e01aa75 (game mxahfra8-6uedrd, seq 594).
  oneButtonPer(['force-discard-card'], 'force-discard-choice-btn',
    action => `Discard ${instanceName(action.cardInstanceId)}`),
  // Long Dark Reach (dm-70): pick the revealed creature that attacks — the
  // mirror of The Hunt. Bug report 83d850ee4f0f258d (game mtrpvojh-cfw2na).
  oneButtonPer(['choose-long-dark-reach-attacker'], 'long-dark-reach-choice-btn',
    action => `Attack with ${definitionName(action.definitionId as string)}`),
  // Desire All for Thy Belly (ba-16) step 1: show one revealed card from the
  // opponent's deck. Bug report 4e5fcb4311a5da27 (game mwdm9yf5-0n2hrq).
  oneButtonPer(['desire-choose-shown-card'], 'desire-show-card-btn',
    action => `Show ${instanceName(action.cardInstanceId)}`),
  // Desire All for Thy Belly (ba-16) step 2: the opponent picks the penalty.
  oneButtonPer(['desire-choose-penalty'], 'desire-penalty-btn',
    action => action.penalty === 'remove-from-game' ? 'Remove shown card from game' : 'Reduce hand size by one'),
  // CoE 3.47 general-influence overflow: remove one of the named characters.
  oneButtonPer(['influence-overflow-discard'], 'influence-overflow-discard-btn',
    action => `Remove ${instanceName(action.characterInstanceId)}`),
  RETURN_TO_HAND_CHOICE,
  PEEK_DECK_VIEW_CHOICE,
  // Call of Home / Pilfer Anything Unwatched (tw-18, as-33): give a returned
  // character's item to a company-mate, or leave it discarded. Bug report
  // fee86d3b1b398160 (game mt90y8eu-u0ndem, seq 52).
  oneButtonPer(['transfer-returned-item'], 'transfer-returned-item-btn',
    action => action.itemInstanceId && action.targetCharacterId
      ? `Give ${instanceName(action.itemInstanceId)} to ${instanceName(action.targetCharacterId)}`
      : 'Leave Discarded'),
  {
    // Leaf Brooch (dm-171): save a forced-discarded item by discarding an
    // offered substitute, or decline. Bug report 11322040de8c98af (game
    // mtw1m0pg-7lp8hj, seq 787): "I cant go on after playing The one ring."
    types: ['use-discard-substitute'],
    render: (actions, _view, onAction, tier) => {
      let declineItemName: string | undefined;
      let declineAmbiguous = false;
      let declineAction: GameAction | undefined;
      for (const action of actions) {
        if (action.type !== 'use-discard-substitute') continue;
        if (!action.itemInstanceId) {
          declineAction ??= action;
          continue;
        }
        const itemName = cardNameOf(action.itemInstanceId);
        if (declineItemName === undefined) declineItemName = itemName;
        else if (declineItemName !== itemName) declineAmbiguous = true;
        appendChoiceButton(tier, 'discard-substitute-choice-btn', `Save ${itemName ?? action.itemInstanceId as string}`, action, onAction);
      }
      if (declineAction) {
        const label = !declineAmbiguous && declineItemName ? `Discard ${declineItemName}` : 'Decline Substitute';
        appendChoiceButton(tier, 'discard-substitute-choice-btn', label, declineAction, onAction);
      }
    },
  },
  {
    // Elf-song (tw-223): each character at a Haven may remove one corruption
    // card; the decline button goes last. Bug report 31c41fd957ebe4c4 (game
    // mufvkgk8-f5s9w4, seq 538).
    types: ['remove-corruption-offer'],
    render: (actions, _view, onAction, tier) => {
      let declineAction: GameAction | undefined;
      for (const action of actions) {
        if (action.type !== 'remove-corruption-offer') continue;
        if (!action.corruptionInstanceId) {
          declineAction = action;
          continue;
        }
        appendChoiceButton(tier, 'corruption-offer-choice-btn', `Remove ${instanceName(action.corruptionInstanceId)}`, action, onAction);
      }
      if (declineAction) appendChoiceButton(tier, 'corruption-offer-choice-btn', 'Keep Corruption', declineAction, onAction);
    },
  },
  // The Windlord Found Me (dm-164): search a pile for a Wizard, or skip.
  // Bug report f0ce310d1b10f47f (game mvckr9fe-clofvk, seq 393).
  oneButtonPer(['play-wizard-from-search', 'skip-wizard-search'], 'wizard-search-choice-btn',
    action => action.type === 'play-wizard-from-search'
      ? `Play ${definitionName(action.wizardDefinitionId as string)} from ${action.source === 'play-deck' ? 'Play Deck' : 'Discard Pile'}`
      : 'Skip Wizard Search'),
  {
    // Gems of Arda (dm-170): tap a company character to play an item onto
    // him, or decline via `pass`.
    types: ['play-store-item-offer'],
    render: (actions, view, onAction, tier) => {
      for (const action of actions) {
        if (action.type !== 'play-store-item-offer') continue;
        const pile = action.source === 'hand' ? 'hand' : 'discard pile';
        appendChoiceButton(tier, 'store-item-play-choice-btn', `Tap ${instanceName(action.characterId)}: play ${instanceName(action.cardInstanceId)} from ${pile}`, action, onAction);
      }
      const decline = view.legalActions.find(ea => ea.viable && ea.action.type === 'pass');
      if (decline) appendChoiceButton(tier, 'store-item-play-choice-btn', 'Decline', decline.action, onAction);
    },
  },
  {
    // Chance of Being Lost (dm-49): the hazard player picks the replacement
    // site. Copies of one site are interchangeable, so each distinct
    // definition gets one button. Bug report 15140d0e02b8ae3d (game
    // mw3njyc8-tovajp, seq 157).
    types: ['swap-new-site-choice'],
    render: (actions, _view, onAction, tier) => {
      const offeredSites = new Set<string>();
      for (const action of actions) {
        if (action.type !== 'swap-new-site-choice') continue;
        const siteKey = (appState.lastInstanceLookup(action.replacementSiteInstanceId) ?? action.replacementSiteInstanceId) as string;
        if (offeredSites.has(siteKey)) continue;
        offeredSites.add(siteKey);
        appendChoiceButton(tier, 'swap-new-site-choice-btn', action.explanation, action, onAction);
      }
    },
  },
];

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
  const groups = new Map<string, { label: string; byCharacter: Map<string, TapTakeItemAction> }>();
  for (const ea of view.legalActions) {
    const action = ea.action;
    if (!ea.viable || action.type !== 'tap-take-item') continue;
    const itemName = cardNameOf(action.cardInstanceId) ?? 'item';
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
        label: `${instanceName(action.characterId)} taps`,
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
    hidePassAndWaiting(btn, document.getElementById('waiting-indicator'));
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
        const resolveCompanyName = ownCompanyNameResolver(view, cardPool);
        showTooltipMenu(specialBtn, buildGrantedActionMenuItems(grantedActions, onAction, cardNameOf, resolveCompanyName), { placement: 'over' });
      };
      specialTier.appendChild(specialBtn);
    }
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
    // Mandatory choices with no safe default pick are deliberately absent from
    // the pass-like whitelist above. Without a dedicated control we would fall
    // through to the "no pass action" case below, which hides both the pass
    // button and the waiting indicator (a viable action *does* exist), leaving
    // no visible control at all. Render the first matching choice instead; see
    // NO_PASS_CHOICES for the per-card history.
    for (const entry of NO_PASS_CHOICES) {
      if (renderChoice(entry, view, onAction, inPhaseTier)) {
        hidePassAndWaiting(btn, waitingEl);
        return;
      }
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
  } else if (companiesWithoutPlannedMovement(passAction, view).length > 0) {
    btn.onclick = () => {
      const names = companiesWithoutPlannedMovement(passAction, view);
      void showConfirm(
        `No destination selected for ${names.join(', ')}. End the Organization phase without moving ${names.length === 1 ? 'it' : 'them'}?`,
        { okLabel: 'Next Phase', cancelLabel: 'Keep Organizing' },
      ).then(ok => { if (ok) onAction(passAction); });
    };
  } else {
    btn.onclick = () => onAction(passAction);
  }

  // Optional extra choices alongside the pass button: Mirror of Galadriel's
  // deck peek, Unhappy Blows (as-42) once the selection meets the mind
  // threshold (the player may still return more characters), and Enduring
  // Tales' recycle of a card just discarded from hand.
  renderChoice(PEEK_DECK_CHOICE, view, onAction, inPhaseTier);
  renderChoice(RETURN_TO_HAND_CHOICE, view, onAction, inPhaseTier);
  renderChoice(RECYCLE_HAND_DISCARD_CHOICE, view, onAction, inPhaseTier);
  renderChoice(REMOVE_HAZARD_FROM_GAME_CHOICE, view, onAction, inPhaseTier);
  renderChoice(SPAWN_REPLAY_CREATURE_CHOICE, view, onAction, inPhaseTier);
  renderChoice(REVEALED_CARD_PLAY_CHOICE, view, onAction, inPhaseTier);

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
  input.placeholder = 'Name a card…';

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
