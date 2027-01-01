/**
 * @module render-hand
 *
 * Renders the player's hand and opponent's hand as card arcs in the visual view.
 * Handles all card-click interactions: direct plays, two-step selection flows
 * (item draft, play-character, faction influence, ally play), disambiguation
 * tooltips for short-events and hazard keying, and resource/item target menus.
 */

import type { PlayerView, CardDefinition, CardDefinitionId, CardInstanceId, CompanyId, GameAction, PlayHazardAction, CancelAttackAction, StoreItemInCacheAction } from '@meccg/shared';
import { cardImageProxyPath, viableActions, Phase, buildInstanceLookup, buildCompanyNames, describeArrivalMode } from '@meccg/shared';
import { appState } from './app-state.js';
import { getCachedInstanceLookup, setCachedInstanceLookup, findNonViableReason } from './render-text-format.js';
import {
  setTargetingInstruction,
  type RenderCacheSlot,
  type SelectionRenderCache,
  type SelectionSlot,
  itemDraftSlot,
  characterPlaySlot,
  factionInfluenceSlot,
  resourcePlaySlot,
  allyPlaySlot,
  hazardPlaySlot,
  opponentInfluenceSlot,
  shortEventSlot,
  cancelAttackSlot,
  permanentEventPlaySlot,
  longEventTargetSlot,
} from './render-selection-state.js';
import { findSelfIndex } from './render-debug-panels.js';
import { actionsOfTypeFor, permanentEventCardTargetId } from './render-utils.js';
import { combatButtonLabel } from './combat-button-label.js';
import { cancelAttackTargetNoun } from './cancel-attack-targets.js';
import { attachWhy } from './why-popup.js';
import { showCursorTooltipMenu, type TooltipMenuItem } from './tooltip-menu.js';
import { getFocusedCompanyId } from './company-view-state.js';
import { isPlainCharTargetShortEvent, characterChoiceName } from './short-event-targets.js';

// ---- Card action finders ----

/**
 * Find the legal action associated with a card in the hand arc, if any.
 * Actions that need no extra parameters beyond identifying the card are
 * returned directly -- clicking the card sends them immediately.
 *
 * Site-targeting permanent events are the one parametrised case handled here:
 * they offer one action per company at a matching site, and the returned action
 * defaults its target to `focusedSiteDefId` (the player's focused company's
 * site) so clicking the card plays it where the player has selected, not on an
 * arbitrary first company.
 *
 * Company-targeting permanent events (Orders from Lugbúrz as-94, Fellowship
 * tw-240, …) likewise offer one action per eligible company; the returned
 * action defaults its target to `focusedCompanyId` for the same reason.
 */
export function findCardAction(
  defId: CardDefinitionId,
  legalActions: readonly GameAction[],
  instanceLookup?: (id: CardInstanceId) => CardDefinitionId | undefined,
  focusedSiteDefId?: CardDefinitionId,
  focusedCompanyId?: CompanyId,
): GameAction | null {
  // Site-targeting permanent events (e.g. Double-dealing, The White Tree)
  // produce one play-permanent-event action per company whose current site
  // matches — one target per company. Clicking the card must not silently bind
  // it to whichever company happens to come first in the list; default the
  // target to the player's currently focused company's site so the action
  // matches what the player has selected on the board (bug 438d0869daf6313a).
  if (instanceLookup) {
    const siteEvents = legalActions.filter(
      a => a.type === 'play-permanent-event'
        && instanceLookup(a.cardInstanceId) === defId
        && a.targetSiteDefinitionId !== undefined,
    );
    if (siteEvents.length > 0) {
      if (focusedSiteDefId) {
        const focused = siteEvents.find(
          a => a.type === 'play-permanent-event' && a.targetSiteDefinitionId === focusedSiteDefId,
        );
        if (focused) return focused;
      }
      return siteEvents[0];
    }
    // Company-targeting permanent events: one action per eligible company.
    // Default to the focused company (during M/H that is the moving company)
    // instead of the first company in the list — Orders from Lugbúrz was
    // dropped on an already-moved company instead of the active one (bug
    // f8996b0586d7cbdc).
    if (focusedCompanyId) {
      const focused = legalActions.find(
        a => a.type === 'play-permanent-event'
          && instanceLookup(a.cardInstanceId) === defId
          && a.targetCompanyId === focusedCompanyId,
      );
      if (focused) return focused;
    }
  }
  for (const action of legalActions) {
    if (action.type === 'draft-pick' && instanceLookup
      && instanceLookup(action.characterInstanceId) === defId) return action;
    if (action.type === 'add-character-to-deck' && instanceLookup
      && instanceLookup(action.characterInstanceId) === defId) return action;
    if (action.type === 'select-starting-site' && instanceLookup
      && instanceLookup(action.siteInstanceId) === defId) return action;
    if (action.type === 'play-permanent-event' && instanceLookup
      && instanceLookup(action.cardInstanceId) === defId) return action;
    if (action.type === 'play-long-event' && instanceLookup
      && instanceLookup(action.cardInstanceId) === defId) return action;
  }
  return null;
}

/** Card types that represent allies. */
const ALLY_CARD_TYPES: ReadonlySet<string> = new Set(['hero-resource-ally', 'minion-resource-ally']);

/** Check whether a play-hero-resource action targets an ally card. */
function isAllyAction(
  action: GameAction,
  cardPool: Readonly<Record<string, CardDefinition>>,
): boolean {
  if (action.type !== 'play-hero-resource') return false;
  const instLookup = getCachedInstanceLookup();
  const defId = instLookup(action.cardInstanceId);
  if (!defId) return false;
  const def = cardPool[defId as string];
  return def !== undefined && ALLY_CARD_TYPES.has(def.cardType);
}

/**
 * Every legal action a hand card (by instance) offers, grouped by the click
 * flow that handles it. Each group is the card's actions of one type, matched
 * on the action field naming the card (`cardInstanceId` unless noted); groups
 * whose offer needs no target step (the bearer/company is fixed by a pending
 * resolution or the live attack) resolve to their single action or `null`.
 * A card without an instance ID offers nothing.
 *
 * Every hand-playable action type needs a group here: a card whose legal
 * action no group finds gets no click handler and renders as if unplayable
 * (the bug class behind e.g. Burglary td-103, Wormsbane with Necklace of
 * Girion dm-174, Ready to His Will le-220, Armory dm-116, The Gem-deeps dm-30).
 */
export function handCardActions(
  instanceId: CardInstanceId | null,
  legalActions: readonly GameAction[],
  cardPool: Readonly<Record<string, CardDefinition>>,
) {
  const of = <K extends GameAction['type']>(type: K | readonly K[], key?: string): Extract<GameAction, { type: K }>[] =>
    instanceId ? actionsOfTypeFor(legalActions, type, instanceId, key) : [];
  const permanentEvents = of('play-permanent-event');
  return {
    /** Short events; several entries when the card has several targets. */
    shortEvent: of('play-short-event'),
    /** Hazards; a creature has one entry per keying method. */
    hazard: of('play-hazard'),
    /** Creatures played from the discard pile (Exhalation of Decay dm-55), keyed like hazards. */
    creatureFromDiscard: of('play-creature-from-discard'),
    /** Attacks by an in-play Nazgûl permanent-event (Out of the Black Sky dm-77). */
    nazgulAttack: of('attack-nazgul-permanent-event'),
    /** The agent's play-agent-hazard (at most one). */
    agentHazard: of('play-agent-hazard', 'agentCardInstanceId')[0] ?? null,
    /** Ally plays, one per eligible untapped character. */
    ally: of('play-hero-resource').filter(a => isAllyAction(a, cardPool)),
    /** Non-ally resource/item plays, one per eligible bearer. */
    resource: of(['play-hero-resource', 'play-minor-item']).filter(a => !isAllyAction(a, cardPool)),
    /** Permanent events, all modes (a "Permanent-event/Short-event" such as Great Army of the North ba-38). */
    permanentEvent: permanentEvents,
    /** Character-targeting permanent events, one per eligible character. */
    permanentEventCharTarget: permanentEvents.filter(a => !!a.targetCharacterId),
    /** Long-event-targeting permanent events (Echo of All Joy td-110), one per own resource long-event. */
    permanentEventLongEventTarget: permanentEvents.filter(a => permanentEventCardTargetId(a) !== undefined),
    /**
     * Faction-targeting permanent events (Long Grievous Siege ba-40), one per
     * faction × Border-hold pair — the player must choose both (bug da623bb875f5f7a6).
     */
    permanentEventFactionTarget: permanentEvents.filter(a => !!a.targetFactionInstanceId),
    /** Faction influence attempts, one per eligible untapped character. */
    influence: of('influence-attempt', 'factionInstanceId'),
    /** Cancel-attacks, one per scout/character that can pay the cost. */
    cancelAttack: of('cancel-attack'),
    /**
     * From-hand modify-attacks (Morgul-knife tw-64, Dragon's Desolation tw-29);
     * in-play item/ally activations carry a `characterInstanceId` and are
     * clicked on the combat board instead.
     */
    modifyAttack: of('modify-attack').filter(a => !a.characterInstanceId),
    /**
     * Counters to an opponent's chain entry that would cancel the attack
     * (Black Vapour ba-14 roll, Great Fissure ba-61), one per target entry.
     */
    counterCancel: of(['counter-cancel-roll', 'counter-cancel-attack']),
    /** Strike events (dodge, reroll, prowess/body modifier). */
    strikeEvent: of('play-strike-event'),
    /** Rule 9.21 ring-play-offer (bearer fixed by the resolution). */
    ringAfterTest: of('play-ring-after-test', 'ringInstanceId')[0] ?? null,
    /** Item/ally placement offers (Necklace of Girion dm-174, Here, There, or Yonder td-123). */
    placementOffer: of(['play-item-placement-offer', 'play-ally-placement-offer'])[0] ?? null,
    /** Dragon-ambush-offer (Rumor of Wealth td-58): the ambushed company is fixed. */
    dragonAmbushOffer: of('play-dragon-ambush-creature')[0] ?? null,
    /** Dynamic site automatic-attack (The Gem-deeps dm-30, Framsburg td-175). */
    siteAutoAttack: of('play-site-auto-attack')[0] ?? null,
    /** Convert the attacking creature to an ally (Ready to His Will le-220), one per controller. */
    convertCreatureToAlly: of('convert-creature-to-ally'),
    /** Sacrifice of Form (tw-321): the sacrificed Wizard is fixed by the live attack. */
    sacrificeOfForm: of('play-sacrifice-of-form')[0] ?? null,
    /**
     * Untargeted pre-assignment combat short-events whose only parameter is
     * the card itself — the live attack fixes everything else: Many Foes He
     * Fought (td-131, `enable-multi-strike-option`) and strike-halving events
     * (`halve-strikes`). Clicking the card plays it directly.
     */
    combatAttackEvent: of(['enable-multi-strike-option', 'halve-strikes'])[0] ?? null,
    /** CoE 10.13 revealed-card plays; a character reveal offers one per controller. */
    revealedCardPlay: of('play-revealed-card'),
    /** Burglary (td-103), one per character that could make the attempt. */
    declareBurglary: of('declare-burglary'),
    /** Store the item under an in-play item cache (Armory dm-116), one per cache. */
    itemCacheStore: of('store-item-in-cache', 'itemInstanceId'),
    /** CoE 1.8.2 trades for a sideboard card against a Balrog opponent. */
    balrogSwap: of('swap-banned-vs-balrog'),
    /** Enter play replacing an in-play character (Strider ba-1, Folco Boffin dm-180). */
    characterReplace: of(['manifestation-swap', 'discard-to-recruit']),
    /** Place the card on-guard (CoE 2.IV.vii.4). */
    onGuard: of('place-on-guard')[0],
    /** Discard the card from hand. */
    discard: of('discard-card')[0],
    /** Reshuffle the card into the play deck (Sudden Call le-235). */
    reshuffle: of('reshuffle-card-from-hand')[0],
  };
}

/**
 * Menu label for a faction-targeting permanent-event choice: names the target
 * faction and, for a siege, the besieged Border-hold (e.g. "Orcs of Angmar —
 * besiege Bree").
 */
export function factionTargetChoiceLabel(
  action: GameAction,
  nameOf: (id: CardInstanceId) => string,
): string {
  if (action.type !== 'play-permanent-event' || !action.targetFactionInstanceId) return 'Play';
  const faction = nameOf(action.targetFactionInstanceId);
  return action.besiegedSiteInstanceId
    ? `${faction} \u2014 besiege ${nameOf(action.besiegedSiteInstanceId)}`
    : faction;
}

/**
 * Menu for a card a Balrog opponent has made unplayable (CoE 1.8.2): a
 * submenu naming every sideboard card it may be traded for, plus the
 * on-guard option when one is open — the card can still be bluffed
 * face-down instead of traded away.
 */
export function balrogSwapMenuItems(
  actions: readonly GameAction[],
  onAction: (action: GameAction) => void,
  onGuardAction: GameAction | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): TooltipMenuItem[] {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const items: TooltipMenuItem[] = [{
    label: 'Remove from the game: take a sideboard card',
    children: actions.flatMap(action => {
      if (action.type !== 'swap-banned-vs-balrog') return [];
      const defId = cachedInstanceLookup(action.sideboardCardInstanceId);
      const def = defId ? cardPool[defId as string] : undefined;
      return [{
        label: def ? def.name : action.sideboardCardInstanceId as string,
        onClick: () => onAction(action),
      }];
    }),
  }];
  if (onGuardAction) items.push({ label: 'Place on-guard', onClick: () => onAction(onGuardAction) });
  return items;
}

/**
 * Menu for a hand character that may replace an in-play character — one
 * entry per replaceable character, naming the character being removed from
 * the game (manifestation swap) or discarded (discard-to-recruit). Any
 * `extraItems` (e.g. the end-of-turn Discard choice, which would otherwise be
 * unreachable for the card) are appended after the replace entries.
 */
export function characterReplaceMenuItems(
  actions: readonly GameAction[],
  onAction: (action: GameAction) => void,
  cardPool: Readonly<Record<string, CardDefinition>>,
  extraItems: readonly TooltipMenuItem[] = [],
): TooltipMenuItem[] {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const items = actions.flatMap((action): TooltipMenuItem[] => {
    if (action.type !== 'manifestation-swap' && action.type !== 'discard-to-recruit') return [];
    const defId = cachedInstanceLookup(action.characterId);
    const name = (defId ? cardPool[defId as string]?.name : undefined) ?? (action.characterId as string);
    const label = action.type === 'manifestation-swap'
      ? `Replace ${name} (removed from the game)`
      : `Replace ${name} (discarded)`;
    return [{ label, onClick: () => onAction(action) }];
  });
  return [...items, ...extraItems];
}

/**
 * Menu for a hand character that can both be played normally (two-step
 * company targeting) and enter play by replacing an in-play character
 * (e.g. Sam Gamgee in hand while Folco Boffin dm-180 sits at a Haven). The
 * first entry starts the normal play-character flow; the remaining entries
 * are the {@link characterReplaceMenuItems}. Without this menu the normal
 * play flow shadowed the replacement, leaving it unreachable.
 */
export function playOrReplaceCharacterMenuItems(
  characterName: string,
  onPlayNormally: () => void,
  replaceActions: readonly GameAction[],
  onAction: (action: GameAction) => void,
  cardPool: Readonly<Record<string, CardDefinition>>,
): TooltipMenuItem[] {
  return [
    { label: `Play ${characterName} to a company`, onClick: onPlayNormally },
    ...characterReplaceMenuItems(replaceActions, onAction, cardPool),
  ];
}

/**
 * Check whether a card in the hand arc has assign-starting-item actions
 * (needs the two-step target selection flow).
 */
function isItemDraftCard(defId: CardDefinitionId, legalActions: readonly GameAction[]): boolean {
  return legalActions.some(a => a.type === 'assign-starting-item' && a.itemDefId === defId);
}

/**
 * Check whether a card in the hand arc has viable play-character actions
 * (needs the two-step company target selection flow).
 */
function isPlayCharacterCard(
  defId: CardDefinitionId,
  legalActions: readonly GameAction[],
  instanceLookup?: (id: CardInstanceId) => CardDefinitionId | undefined,
): boolean {
  return instanceLookup !== undefined && legalActions.some(
    a => a.type === 'play-character' && instanceLookup(a.characterInstanceId) === defId,
  );
}

/** A labelled menu entry for placing a hand item under an item cache. */
export interface ItemCacheStoreChoice {
  readonly label: string;
  readonly action: StoreItemInCacheAction;
}

/**
 * Build the click-menu entries for storing a hand item under an item cache.
 * Each entry names its host card ("Place under Armory"); when several hosts
 * share a name (two Armories in play) they are numbered so the player can
 * tell them apart.
 */
export function itemCacheStoreChoices(
  actions: readonly StoreItemInCacheAction[],
  instanceLookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): ItemCacheStoreChoice[] {
  const names = actions.map(a => {
    const hostDefId = instanceLookup(a.hostInstanceId);
    return (hostDefId ? cardPool[hostDefId as string]?.name : undefined) ?? 'item cache';
  });
  const seen = new Map<string, number>();
  return actions.map((action, i) => {
    const name = names[i];
    const duplicated = names.filter(n => n === name).length > 1;
    const ordinal = (seen.get(name) ?? 0) + 1;
    seen.set(name, ordinal);
    return { label: duplicated ? `Place under ${name} #${ordinal}` : `Place under ${name}`, action };
  });
}

/**
 * When a `discard-in-play` target is a hazard attached to a character
 * (stored in `character.hazards`), return the bearer character's display
 * name. Used to disambiguate action labels when two identical-named
 * hazards are attached to different characters — without the bearer name,
 * both buttons render with the same text ("Tap Sage, discard Foolish Words").
 * Returns null when the target is a non-attached in-play card (e.g. Eye of
 * Sauron in `cardsInPlay`), in which case no bearer disambiguation is needed.
 */
function findHazardBearerName(
  hazardInstanceId: CardInstanceId,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string | null {
  for (const chars of [view.self.characters, view.opponent.characters]) {
    for (const char of Object.values(chars)) {
      if (char.hazards.some(h => h.instanceId === hazardInstanceId)) {
        const charDef = cardPool[char.definitionId as string];
        return charDef ? charDef.name : null;
      }
    }
  }
  return null;
}

// ---- Disambiguation tooltips ----

/** A labelled choice for how to play (or otherwise dispose of) a short-event card. */
export interface ShortEventPlayChoice {
  readonly label: string;
  readonly action: GameAction;
}

/**
 * Append the "Discard" and "Place on-guard" choices to a short event's own
 * play choices, when the corresponding actions are legal. CoE 2.IV.vii.4 lets
 * the hazard player place any hand card — including one with its own short-
 * event play target(s) (e.g. Twilight cancelling an environment, Searching
 * Eye cancelling a scout effect) — face-down on-guard, so that choice must
 * never be silently dropped just because the card also has a play target
 * (the same defect previously fixed for agent and character-targeting hazard
 * cards; see agent-onguard-choice.test.ts and hazard-onguard-choice.test.ts).
 */
export function shortEventPlayChoices(
  playChoices: readonly ShortEventPlayChoice[],
  discardAction: GameAction | undefined,
  onGuardAction: GameAction | undefined,
  reshuffleAction?: GameAction,
): readonly ShortEventPlayChoice[] {
  const choices = [...playChoices];
  if (discardAction) choices.push({ label: 'Discard', action: discardAction });
  if (onGuardAction) choices.push({ label: 'Place on-guard', action: onGuardAction });
  if (reshuffleAction) choices.push({ label: 'Return to play deck', action: reshuffleAction });
  return choices;
}

/**
 * Label a strike-modifier card's `play-strike-event` actions for a
 * disambiguation menu. Reroll-mode cards (e.g. Swift Strokes, Lucky Strike)
 * offer two actions differing only by `tapToFight` — the defender's
 * independent CoE 3.iv.3 tap/stay-untapped choice, which the card's own text
 * doesn't override. Every other strike-modifier mode (cancel/dodge/default)
 * offers exactly one action per card instance, so this is only consulted
 * when there is more than one (bug report: clicking a reroll card always
 * tapped the character — the click handler dispatched the first legal
 * action unconditionally, silently dropping the stay-untapped option).
 */
export function strikeEventPlayChoices(actions: readonly GameAction[]): readonly ShortEventPlayChoice[] {
  const hasStayUntappedOption = actions.length > 1;
  return actions.map(action => ({ label: combatButtonLabel(action, hasStayUntappedOption), action }));
}

/**
 * Label the choices for a hand card that can counter an opponent's chain
 * entry canceling the attack (Black Vapour ba-14 `counter-cancel-roll`, Great
 * Fissure ba-61 `counter-cancel-attack`) — one per target entry, naming the
 * canceling card — plus any from-hand `modify-attack` alternative the same
 * card offers (Black Vapour's "+1 prowess to a Spider attack"). Without this
 * the hand renderer had no branch for counter-cancel actions, so Black Vapour
 * looked unplayable while Many Turns and Doublings was canceling a Shelob's
 * Brood attack (bug report 9c826ef5fa61c894).
 */
export function counterCancelChoices(
  counterActions: readonly GameAction[],
  modifyAttackActions: readonly GameAction[],
  nameOf: (id: CardInstanceId) => string,
): readonly ShortEventPlayChoice[] {
  const choices: ShortEventPlayChoice[] = [];
  for (const action of counterActions) {
    if (action.type === 'counter-cancel-roll') {
      choices.push({ label: `Counter ${nameOf(action.targetInstanceId)} (roll + attack prowess > 14)`, action });
    } else if (action.type === 'counter-cancel-attack') {
      choices.push({ label: `Counter ${nameOf(action.targetInstanceId)}`, action });
    }
  }
  for (const action of modifyAttackActions) {
    choices.push({ label: 'Modify the attack', action });
  }
  return choices;
}

/**
 * Build the choices for a hand card that offers an untargeted pre-assignment
 * combat event (`halve-strikes`, `enable-multi-strike-option`) alongside
 * untargeted `cancel-attack` actions — Dark Quarrels (tw-207): "Cancel one
 * attack by Orcs, Trolls, or Men. Alternatively, if Gates of Morning is in
 * play, the number of strikes … is reduced to half". Without a menu the
 * combat-event branch shadowed the cancel and clicking the card always halved
 * the strikes (bug report 6e69826487f0b95a). Returns a single choice when
 * there is no untargeted cancel to offer.
 */
export function combatAttackEventChoices(
  combatEventAction: GameAction,
  cancelAttackActions: readonly GameAction[],
): readonly ShortEventPlayChoice[] {
  const choices: ShortEventPlayChoice[] = [];
  for (const action of cancelAttackActions) {
    if (action.type !== 'cancel-attack' || action.scoutInstanceId || action.targetCharacterId) continue;
    choices.push({ label: 'Cancel the attack', action });
  }
  const eventLabel = combatEventAction.type === 'halve-strikes'
    ? 'Halve the strikes'
    : 'Enable multiple strikes';
  choices.push({ label: eventLabel, action: combatEventAction });
  return choices;
}

/**
 * Build the choices for a hand card whose only play-style action is a bare
 * `discard-card` (end-of-turn discard step, reset-hand step, movement-hazard
 * hand reduction). Routing the click through a tooltip menu — instead of
 * dispatching the discard immediately — turns a misclick into a dismissible
 * popup rather than an irrevocable discard (bug report: "Clicking cards at
 * not exactly the right time causes them to be immediately discarded").
 *
 * The `onGuardAction` parameter is defensive: whenever an on-guard action is
 * legal the card is normally routed through the hazard/short-event branches
 * earlier in the render chain, but if a future engine change emits both
 * without those, the on-guard choice must not be silently dropped (the same
 * defect class fixed by agent-onguard-choice.test.ts and friends).
 */
export function discardOnlyChoices(
  discardAction: GameAction | undefined,
  onGuardAction: GameAction | undefined,
  reshuffleAction?: GameAction,
): readonly ShortEventPlayChoice[] {
  const choices: ShortEventPlayChoice[] = [];
  if (discardAction) choices.push({ label: 'Discard', action: discardAction });
  if (onGuardAction) choices.push({ label: 'Place on-guard', action: onGuardAction });
  if (reshuffleAction) choices.push({ label: 'Return to play deck', action: reshuffleAction });
  return choices;
}

/**
 * Whether a short event offers both a character-tap mode and a
 * company-targeted mode (Anduin River tw-191: tap a ranger for the region
 * shortcut, or alternatively reduce the hazard limit by two). The hand card
 * must then open a mode menu: the click-a-character flow only reaches the
 * tap mode, leaving the no-tap mode unplayable.
 */
export function hasCompanyModeAlongsideScouts(actions: readonly GameAction[]): boolean {
  const shortEvents = actions.filter(a => a.type === 'play-short-event');
  return shortEvents.some(a => !!a.targetScoutInstanceId)
    && shortEvents.some(a => !a.targetScoutInstanceId && !!a.targetCompanyId);
}

/**
 * Label the `play-short-event` actions offered for a hand card, one label per
 * legal target combination. Exported (rather than inlined in
 * `showShortEventTargetMenu`) so the label logic — including the
 * gold-ring-test disambiguation below — is unit-testable without a DOM.
 */
export function buildShortEventTargetChoices(
  actions: readonly GameAction[],
  lookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
  view: PlayerView,
): readonly ShortEventPlayChoice[] {
  const playChoices: ShortEventPlayChoice[] = [];

  // Cancel-attack plays of the same card (Many Turns and Doublings td-132:
  // cancel a Wolves/Spiders/Animals/Undead attack, or alternatively decrease
  // the hazard limit) come first, so the menu offers both modes instead of
  // hiding the cancel behind the short-event targets (msg bb8b600f9815b9bc).
  for (const action of actions) {
    if (action.type !== 'cancel-attack') continue;
    const namedId = action.scoutInstanceId ?? action.targetCharacterId;
    const namedDefId = namedId ? lookup(namedId) : undefined;
    const namedDef = namedDefId ? cardPool[namedDefId as string] : undefined;
    const label = namedId
      ? `Cancel attack (${action.scoutInstanceId ? 'tap ' : ''}${namedDef ? namedDef.name : '?'})`
      : 'Cancel attack';
    playChoices.push({ label, action });
  }

  // "Permanent-event/Short-event" cards (Great Army of the North ba-38) offer
  // both a `play-permanent-event` and a `play-short-event` for the same card.
  // List the permanent-event mode first and name both modes, so the menu
  // doesn't render two indistinguishable "Play" buttons (msg b0f0abbaaaffed68).
  const hasPermanentMode = actions.some(a => a.type === 'play-permanent-event');
  // Every character named by a choice, so same-named non-unique characters
  // (several Orc Captains) get context in their labels instead of rendering as
  // identical "Play on Orc Captain" buttons.
  const charTargetIds: CardInstanceId[] = [];
  const transferDestIds: CardInstanceId[] = [];
  for (const a of actions) {
    if (a.type !== 'play-short-event') continue;
    if (a.targetCharacterId) charTargetIds.push(a.targetCharacterId);
    if (a.transferToCharacterId) transferDestIds.push(a.transferToCharacterId);
  }
  for (const action of actions) {
    if (action.type !== 'play-permanent-event') continue;
    playChoices.push({ label: 'Play as permanent-event', action });
  }

  // Company-targeted modes (Anduin River tw-191's no-tap mode) offered
  // alongside character-tap modes of the same card.
  const hasCompanyMode = actions.some(a => a.type === 'play-short-event' && !!a.targetCompanyId);
  const companyNames: Readonly<Record<string, string>> = hasCompanyMode
    ? buildCompanyNames(view.self.companies, view.self.characters, cardPool)
    : {};

  for (const action of actions) {
    if (action.type !== 'play-short-event') continue;

    let label: string;
    if (action.targetInstanceId) {
      // Canceling an environment
      const targetDefId = lookup(action.targetInstanceId);
      const targetDef = targetDefId ? cardPool[targetDefId as string] : undefined;
      const targetName = targetDef ? targetDef.name : '?';
      const chainEntry = view.chain?.entries.find(e => e.card?.instanceId === action.targetInstanceId);
      const ownerName = chainEntry
        ? (chainEntry.declaredBy === view.self.id ? 'You' : view.opponent.name)
        : null;
      label = ownerName ? `Cancel ${targetName} (${ownerName})` : `Cancel ${targetName}`;
    } else if (action.discardTargetInstanceId) {
      // Cards like Marvels Told: may tap a character AND force the discard
      // of an in-play card. The player must see and pick the discard target
      // rather than having the UI silently commit to the first match.
      const discardDefId = lookup(action.discardTargetInstanceId);
      const discardDef = discardDefId ? cardPool[discardDefId as string] : undefined;
      const discardName = discardDef ? discardDef.name : '?';
      // Two identical-named hazards (e.g. Foolish Words) can both be legal
      // discard targets when attached to different characters. Append the
      // bearer character's name so the two actions don't render as duplicates.
      const bearerName = findHazardBearerName(action.discardTargetInstanceId, view, cardPool);
      const discardLabel = bearerName ? `${discardName} (on ${bearerName})` : discardName;
      if (action.targetScoutInstanceId) {
        const scoutDefId = lookup(action.targetScoutInstanceId);
        const scoutDef = scoutDefId ? cardPool[scoutDefId as string] : undefined;
        const scoutName = scoutDef ? scoutDef.name : '?';
        label = `Tap ${scoutName}, discard ${discardLabel}`;
      } else {
        label = `Discard ${discardLabel}`;
      }
    } else if (action.targetScoutInstanceId) {
      // Targeting a scout (e.g. Stealth). When the card also offers a no-tap
      // company mode (Anduin River tw-191), say "Tap" so the two modes read
      // differently.
      const scoutDefId = lookup(action.targetScoutInstanceId);
      const scoutDef = scoutDefId ? cardPool[scoutDefId as string] : undefined;
      const scoutName = scoutDef ? scoutDef.name : '?';
      label = hasCompanyMode ? `Tap ${scoutName}` : scoutName;
    } else if (action.targetCharacterId) {
      // Character-targeted short events with no tap cost (e.g. Vilya on Elrond)
      const charName = characterChoiceName(action.targetCharacterId, view, cardPool, charTargetIds, lookup);
      // Gold-ring-test cards (Wizard's Test tw-365, Test of Fire le-239) offer
      // one action per gold ring in the target's company — same target
      // character, different targetGoldRingInstanceId. Without the ring's
      // name, two rings on the same sage render as two identical "Play on
      // <sage>" buttons with no way to tell them apart (bug report
      // 3e42ddb1e89ecb46).
      if (action.transferItemInstanceId && action.transferToCharacterId) {
        // Pledge of Conduct (td-144) transfer-item option: one action per
        // (item borne by the checked character, other company member) pair.
        // All such actions share the same targetCharacterId (the checked
        // character), so labeling by target alone renders indistinguishable
        // duplicate "Play on <checked character>" buttons — the player has
        // no way to tell which item goes to whom, which looked like the
        // card had no working click at all (msg c17f9b0031e78203).
        const itemDefId = lookup(action.transferItemInstanceId);
        const itemDef = itemDefId ? cardPool[itemDefId as string] : undefined;
        const itemName = itemDef ? itemDef.name : '?';
        const destName = characterChoiceName(action.transferToCharacterId, view, cardPool, transferDestIds, lookup);
        label = `Transfer ${itemName} to ${destName}`;
      } else if (action.targetGoldRingInstanceId) {
        const ringDefId = lookup(action.targetGoldRingInstanceId);
        const ringDef = ringDefId ? cardPool[ringDefId as string] : undefined;
        const ringName = ringDef ? ringDef.name : '?';
        label = `Play on ${charName} (${ringName})`;
      } else {
        label = `Play on ${charName}`;
      }
    } else if (action.targetCompanyId) {
      // Company-targeted play (Great-road, Anduin River tw-191's no-tap
      // "hazard limit reduced" mode): name the company, so one entry per
      // company is distinguishable.
      const company = view.self.companies.find(c => c.id === action.targetCompanyId);
      const siteDefId = company?.currentSite
        ? company.currentSite.definitionId ?? lookup(company.currentSite.instanceId)
        : undefined;
      const siteName = siteDefId ? cardPool[siteDefId as string]?.name : undefined;
      const companyName = companyNames[action.targetCompanyId as string] ?? 'company';
      label = siteName ? `Play on ${companyName} at ${siteName}` : `Play on ${companyName}`;
    } else {
      // No specific target — simple play with no disambiguation needed
      label = hasPermanentMode ? 'Play as short-event' : 'Play';
    }

    playChoices.push({ label, action });
  }

  return playChoices;
}

/**
 * Show a disambiguation tooltip near the clicked short-event card
 * when there are multiple valid targets. Each button names a target
 * environment; clicking it sends the corresponding action.
 */
/**
 * Show a disambiguation tooltip for short events with multiple targets or
 * when the player must choose between playing and discarding the card.
 * Each button describes the play option; a "Discard" button is appended
 * when `discardAction` is supplied, and a "Place on-guard" button when
 * `onGuardAction` is supplied.
 */
function showShortEventTargetMenu(
  event: MouseEvent,
  actions: readonly GameAction[],
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onAction: (action: GameAction) => void,
  discardAction?: GameAction,
  onGuardAction?: GameAction,
  reshuffleAction?: GameAction,
): void {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const playChoices = buildShortEventTargetChoices(actions, cachedInstanceLookup, cardPool, view);

  // Append "Discard" (end-of-turn voluntary discard, CoE 2.VI.i), "Place
  // on-guard" (CoE 2.IV.vii.4), and "Return to play deck" (reshuffle-from-hand
  // cards, e.g. Sudden Call) when legal, so none is silently dropped just
  // because the card also has a short-event play target.
  const choices = shortEventPlayChoices(playChoices, discardAction, onGuardAction, reshuffleAction);
  const items: TooltipMenuItem[] = choices.map(c => ({ label: c.label, onClick: () => onAction(c.action) }));

  showCursorTooltipMenu(event, items);
}

/**
 * The other choices offered alongside a character-targeting hazard play, so
 * {@link hazardPlayLabel} can tell same-named target characters apart.
 */
export interface HazardTargetContext {
  /** The player's view, for character controllers and company sites. */
  readonly view: PlayerView;
  /** Every target character named by the choices in the same menu. */
  readonly targetIds: readonly CardInstanceId[];
}

/**
 * Label one non-keyed `play-hazard` choice in the hazard play menu.
 *
 * Hazards offered once per target must name that target, or the menu shows
 * several indistinguishable "Play hazard" buttons: a character-targeting
 * hazard names the character, a faction-targeting hazard (Trouble on All
 * Borders as-40) names the faction, and an agent-targeting hazard (Never Seen Him
 * dm-74, Inner Cunning dm-68) names the agent through `agentNames` — the
 * agent-id → name map built by `buildAgentNames`. A hazard played by tapping
 * an agent names the tapped agent and, if it takes a prisoner, the prison site.
 * When `targetContext` is given, a target character whose name is shared with
 * another choice is told apart via {@link characterChoiceName}.
 */
export function hazardPlayLabel(
  action: PlayHazardAction,
  instanceLookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  agentNames: Readonly<Record<string, string>>,
  cardPool?: Readonly<Record<string, CardDefinition>>,
  targetContext?: HazardTargetContext,
): string {
  let label = 'Play hazard';
  if (action.targetCharacterId && cardPool) {
    const charDefId = instanceLookup(action.targetCharacterId);
    const charDef = charDefId ? cardPool[charDefId as string] : undefined;
    if (charDef && targetContext) {
      // Same-named target characters (several Orc Captains) get context.
      const name = characterChoiceName(
        action.targetCharacterId, targetContext.view, cardPool, targetContext.targetIds, instanceLookup,
      );
      label = `Play on ${name}`;
    } else {
      label = charDef ? `Play on ${charDef.name}` : `Play on ${action.targetCharacterId as string}`;
    }
  } else if (action.targetAgentId) {
    label = `Play on agent ${agentNames[action.targetAgentId as string] ?? 'agent'}`;
  } else if (action.targetFactionInstanceId && cardPool) {
    // Faction-targeting hazards (Trouble on All Borders as-40): one action
    // per eligible faction in play, so name the faction.
    const factionDefId = instanceLookup(action.targetFactionInstanceId);
    const factionDef = factionDefId ? cardPool[factionDefId as string] : undefined;
    label = `Play on ${factionDef?.name ?? (action.targetFactionInstanceId as string)}`;
  }
  // Creature-race-choice hazards (Two or Three Tribes Present dm-97): one
  // action per announceable creature type, so name the type — otherwise every
  // choice reads "Play hazard" and the player announces a type blindly.
  if (action.chosenCreatureRace) {
    const raceName = action.chosenCreatureRace.replace(/-/g, ' ');
    const raceLabel = raceName.charAt(0).toUpperCase() + raceName.slice(1);
    label = label === 'Play hazard'
      ? `Announce creature type: ${raceLabel}`
      : `${label} (creature type: ${raceLabel})`;
  }
  // Per-card play-options (Returned Beyond All Hope as-35): one action per
  // candidate card (e.g. each eligible creature in the discard pile), so name
  // the option and the card it picks — otherwise every choice reads "Play
  // hazard" and the player cannot tell which card they are taking.
  if (action.optionTargetInstanceId) {
    const optDefId = instanceLookup(action.optionTargetInstanceId);
    const optName = optDefId && cardPool ? cardPool[optDefId as string]?.name : undefined;
    const optionText = action.optionId ? action.optionId.replace(/-/g, ' ') : 'choose';
    label = `${label} (${optionText}: ${optName ?? (action.optionTargetInstanceId as string)})`;
  }
  // Tap-an-agent hazards (To Get You Away dm-92): one action per tappable
  // agent and, for take-prisoner strikes, per prison site — name both.
  if (action.agentInstanceId && cardPool) {
    const nameOf = (id: CardInstanceId): string | undefined => {
      const defId = instanceLookup(id);
      return defId ? cardPool[defId as string]?.name : undefined;
    };
    label = `${label} (tap agent ${nameOf(action.agentInstanceId) ?? 'agent'}`;
    if (action.prisonSiteInstanceId) {
      label = `${label}; prisoner held at ${nameOf(action.prisonSiteInstanceId) ?? 'a home site'}`;
    }
    label = `${label})`;
  }
  // Mutually-exclusive arrival modes (Choking Shadows tw-21): one action
  // per mode, so name the mode the hazard player is choosing.
  if (action.arrivalModeIndex !== undefined && cardPool) {
    const cardDefId = instanceLookup(action.cardInstanceId);
    const cardDef = cardDefId ? cardPool[cardDefId as string] : undefined;
    if (cardDef) label = `${label}: ${describeArrivalMode(cardDef, action.arrivalModeIndex)}`;
  }
  return label;
}

/**
 * Show a disambiguation tooltip for creature hazards with multiple keying
 * methods. Each button describes a keying match; clicking it sends the action.
 */
function showHazardKeyingMenu(
  event: MouseEvent,
  actions: readonly GameAction[],
  onAction: (action: GameAction) => void,
  onGuardAction?: GameAction,
  cardPool?: Readonly<Record<string, CardDefinition>>,
  view?: PlayerView,
): void {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const items: TooltipMenuItem[] = [];
  const targetContext: HazardTargetContext | undefined = view
    ? {
      view,
      targetIds: actions.flatMap(a => (a.type === 'play-hazard' && a.targetCharacterId ? [a.targetCharacterId] : [])),
    }
    : undefined;

  for (const action of actions) {
    if (action.type !== 'play-hazard' || !action.keyedBy) continue;
    items.push({
      label: `Keyed by ${action.keyedBy.method}: ${action.keyedBy.value}`,
      onClick: () => onAction(action),
    });
  }

  // Creature-from-discard plays (Exhalation of Decay dm-55): name the
  // discard-pile creature being brought into play, since the card in hand
  // (the event) is not itself the creature.
  for (const action of actions) {
    if (action.type !== 'play-creature-from-discard') continue;
    const creatureDefId = cachedInstanceLookup(action.creatureInstanceId);
    const creatureDef = creatureDefId && cardPool ? cardPool[creatureDefId as string] : undefined;
    const creatureName = creatureDef ? creatureDef.name : action.creatureInstanceId as string;
    const label = action.keyedBy
      ? `Bring back ${creatureName} (keyed by ${action.keyedBy.method}: ${action.keyedBy.value})`
      : `Bring back ${creatureName}`;
    items.push({ label, onClick: () => onAction(action) });
  }

  // Nazgûl permanent-event attacks (Out of the Black Sky dm-77): name the
  // in-play Nazgûl that attacks, since the card in hand is not the creature.
  for (const action of actions) {
    if (action.type !== 'attack-nazgul-permanent-event') continue;
    const nazgulDefId = cachedInstanceLookup(action.targetNazgulInstanceId);
    const nazgulDef = nazgulDefId && cardPool ? cardPool[nazgulDefId as string] : undefined;
    const nazgulName = nazgulDef ? nazgulDef.name : action.targetNazgulInstanceId as string;
    const label = action.keyedBy
      ? `Attack with ${nazgulName} (keyed by ${action.keyedBy.method}: ${action.keyedBy.value})`
      : `Attack with ${nazgulName}`;
    items.push({ label, onClick: () => onAction(action) });
  }

  // Non-keyed hazard events (single play action without keying)
  for (const action of actions) {
    if (action.type !== 'play-hazard' || action.keyedBy) continue;
    const label = hazardPlayLabel(action, cachedInstanceLookup, appState.lastCompanyNames, cardPool, targetContext);
    items.push({ label, onClick: () => onAction(action) });
  }

  if (onGuardAction) {
    items.push({ label: 'Place on-guard', onClick: () => onAction(onGuardAction) });
  }

  showCursorTooltipMenu(event, items);
}

/** A labelled choice for how to play an agent card from hand. */
export interface AgentPlayChoice {
  readonly label: string;
  readonly action: GameAction;
}

/**
 * Enumerate the ways an agent card in hand may be played. An agent may always be
 * played face-up as an agent (`play-agent-hazard`); CoE 2.IV.vii.4 additionally
 * lets the hazard player place any hand card — including an agent — face-down
 * on-guard, so when an on-guard action is available it must be offered too. The
 * on-guard option was previously dropped, so agents dispatched straight into
 * play with no way to bluff them on-guard.
 */
export function agentPlayChoices(
  agentHazardAction: GameAction,
  onGuardAction: GameAction | undefined,
): readonly AgentPlayChoice[] {
  const choices: AgentPlayChoice[] = [{ label: 'Play as agent', action: agentHazardAction }];
  if (onGuardAction) choices.push({ label: 'Place on-guard', action: onGuardAction });
  return choices;
}

/** A labelled choice for how to play a character-targeting hazard from hand. */
export interface CharTargetHazardChoice {
  readonly label: string;
  /**
   * The action to dispatch, or `null` to enter two-step character targeting
   * (the player then clicks the character to play the hazard on).
   */
  readonly action: GameAction | null;
}

/**
 * Enumerate the ways a character-targeting hazard in hand may be played. Such a
 * hazard (Lure of Expedience le-122, Dragon-sickness td-18, …) is normally played
 * by selecting it and then clicking a character. CoE 2.IV.vii.4 additionally lets
 * the hazard player place any hand card face-down on-guard, so when an on-guard
 * action is available it must be offered as an explicit, labelled choice.
 *
 * Previously the on-guard placement was reachable only by clicking the opponent
 * company's *site* card while the hazard was selected — an unlabelled shortcut
 * that read as "play the hazard here", so players could not find it at all. The
 * shortcut still works; this menu makes the option discoverable.
 *
 * A card may also carry `untargeted` play-options alongside its character
 * modes (Echoes of the Song wh-17: "your opponent must discard one stage
 * card" needs no target character). Those legal `play-hazard` actions have no
 * `targetCharacterId`, so character targeting can never reach them — each is
 * listed here as its own directly-dispatched choice.
 */
export function charTargetHazardPlayChoices(
  cardName: string,
  onGuardAction: GameAction | undefined,
  untargetedActions: readonly GameAction[] = [],
): readonly CharTargetHazardChoice[] {
  const choices: CharTargetHazardChoice[] = [{ label: `Play ${cardName} on a character`, action: null }];
  for (const action of untargetedActions) {
    const optionId = action.type === 'play-hazard' ? action.optionId : undefined;
    const optionLabel = optionId ? optionId.replace(/-/g, ' ') : 'without a target';
    choices.push({ label: `Play ${cardName}: ${optionLabel}`, action });
  }
  if (onGuardAction) choices.push({ label: 'Place on-guard', action: onGuardAction });
  return choices;
}

/**
 * Show a disambiguation menu for an agent card that may be played face-up as an
 * agent OR placed face-down on-guard.
 */
function showAgentPlayMenu(
  event: MouseEvent,
  choices: readonly AgentPlayChoice[],
  onAction: (action: GameAction) => void,
): void {
  const items: TooltipMenuItem[] = choices.map(c => ({
    label: c.label,
    onClick: () => onAction(c.action),
  }));
  showCursorTooltipMenu(event, items);
}

// ---- Hand card helpers ----

/** A card in the hand arc with definition and optional instance ID. */
interface HandCard {
  defId: CardDefinitionId;
  instanceId: CardInstanceId | null;
}

/** Get the list of card definition IDs to display in the hand arc. */
function getHandCards(view: PlayerView): HandCard[] {
  // During character draft, show the player's draft pool instead of hand
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'character-draft') {
    const draft = view.phaseState.setupStep;
    const selfIdx = findSelfIndex(draft.draftState[0].pool, draft.draftState[1].pool);
    return draft.draftState[selfIdx].pool.map(card => {
      return { defId: card.definitionId, instanceId: card.instanceId };
    });
  }
  // During character deck draft, show remaining pool characters
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'character-deck-draft') {
    const deckDraft = view.phaseState.setupStep.deckDraftState;
    const selfIdx = findSelfIndex(deckDraft[0].remainingPool, deckDraft[1].remainingPool);
    return deckDraft[selfIdx].remainingPool.map(card => {
      return { defId: card.definitionId, instanceId: card.instanceId };
    });
  }
  // During item draft, show remaining pool (undrafted characters) + unassigned items
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'item-draft') {
    const cards: HandCard[] = [];

    const step = view.phaseState.setupStep;
    // Remaining pool: undrafted characters (shown dimmed as non-items)
    for (const card of step.remainingPool[view.selfIndex]) {
      cards.push({ defId: card.definitionId, instanceId: card.instanceId });
    }

    // Unassigned items: only show this player's own items
    for (const card of step.itemDraftState[view.selfIndex].unassignedItems) {
      cards.push({ defId: card.definitionId, instanceId: card.instanceId });
    }

    // Starting-company-event cards (e.g. Orders from Lugbúrz as-94) are
    // offered via place-starting-company-event actions but live in the play
    // deck/sideboard, not itemDraftState.unassignedItems, so they were never
    // added to the hand arc at all -- the player had a legal action but no
    // card to click (bug 1b4955192d29fc33). Add them explicitly.
    const shownDefIds = new Set(cards.map(c => c.defId as string));
    for (const eventAction of viableActions(view.legalActions)) {
      if (eventAction.type !== 'place-starting-company-event') continue;
      if (shownDefIds.has(eventAction.cardDefId as string)) continue;
      shownDefIds.add(eventAction.cardDefId as string);
      const deckCard = [...view.self.playDeck, ...view.self.sideboard]
        .find(c => c.definitionId === eventAction.cardDefId);
      cards.push({ defId: eventAction.cardDefId, instanceId: deckCard?.instanceId ?? null });
    }

    return cards;
  }
  // During site selection, hand arc is empty — sites are shown in the site deck viewer
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'starting-site-selection') {
    return [];
  }
  // During character placement and deck shuffle, no hand cards
  if (view.phaseState.phase === 'setup'
    && (view.phaseState.setupStep.step === 'character-placement'
      || view.phaseState.setupStep.step === 'deck-shuffle')) {
    return [];
  }
  return view.self.hand.map(c => ({ defId: c.definitionId, instanceId: c.instanceId }));
}

// ---- Re-render helpers for two-step selection flows ----

/** Re-render hand and drafted areas using cached state (for item draft selection flow). */
function reRenderItemDraft(): void {
  const cache = itemDraftSlot.cache.get();
  if (!cache) return;
  const { view, cardPool, onAction } = cache;
  renderHand(view, cardPool, onAction);
  // Import renderDrafted dynamically to avoid circular dependency
  void import('./render-board.js').then(m => m.renderDrafted(view, cardPool, onAction));
}

/**
 * Re-render hand and company views after `allyPlaySlot`'s selection
 * changed from outside the hand-click flow (the discard-pile browser, for a
 * `grant-ally-play` `fromDiscard` grant such as Glove of Radagast wh-111).
 */
export function reRenderAllyPlaySelection(): void {
  reRenderFromCache(allyPlaySlot);
}

/**
 * Re-render hand and company views from a two-step selection flow's cached
 * render state (no-op when the flow has no cached state).
 */
function reRenderFromCache(slot: { readonly cache: RenderCacheSlot }): void {
  const cache = slot.cache.get();
  if (!cache) return;
  const { view, cardPool, onAction } = cache;
  renderHand(view, cardPool, onAction);
  // Import is circular-safe since renderCompanyViews is called as a function reference
  void import('./company-view.js').then(m => m.renderCompanyViews(view, cardPool, onAction));
}

/**
 * Keep a two-step selection flow consistent with the current legal actions.
 * While the flow is `active` (it has a viable action) and the hand is
 * interactive (`render` set), cache the render state and drop a selection that
 * is no longer `stillViable`; once the flow is inactive, drop both.
 */
function syncSelection<T>(
  slot: SelectionSlot<T>,
  active: boolean,
  stillViable: (id: T) => boolean,
  render: SelectionRenderCache | null,
): void {
  if (render && active) {
    slot.cache.set(render);
    const selected = slot.get();
    if (selected && !stillViable(selected)) slot.clear();
  } else if (!active) {
    if (slot.get()) slot.clear();
    else slot.set(null);
    slot.cache.set(null);
  }
}

/**
 * Wire a hand card as the first click of a two-step selection flow: it shows
 * green (selected) while it is `slot`'s selection and golden (playable)
 * otherwise. Clicking it toggles the selection — showing `instruction` and
 * running `onSelect` when selecting — then re-renders. Unless `interactive` with
 * an `id`, the card is styled but not clickable.
 */
function wireSelectToggle<T>(
  img: HTMLImageElement,
  slot: SelectionSlot<T>,
  id: T | null,
  interactive: boolean,
  instruction: string,
  reRender: () => void = () => reRenderFromCache(slot),
  onSelect?: () => void,
): void {
  const selected = slot.isSelected(id);
  img.className = selected ? 'hand-card hand-card-selected' : 'hand-card hand-card-playable';
  if (!interactive || id === null) return;
  img.addEventListener('click', () => {
    if (selected) slot.clear();
    else {
      slot.set(id);
      setTargetingInstruction(instruction);
      onSelect?.();
    }
    reRender();
  });
}

// ---- Main hand rendering ----

/** Render the player's hand (or draft pool) as an arc of card images in the visual view. */
export function renderHand(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onAction?: (action: GameAction) => void,
): void {
  // Refresh the shared instance lookup from the *current* view before
  // resolving any card names in the hand or its tooltips. This cache is
  // otherwise only repopulated when the debug panel renders, so during normal
  // play it lags behind the live view: a card an opponent just brought into
  // play — e.g. a hazard attached to one of our characters — is absent from a
  // stale lookup, so its name resolves to "?". This caused the Marvels Told
  // discard tooltip to read "Tap Saruman, discard ? (on Theoden)" instead of
  // naming Lure of Expedience (bug d06bedbd3fa71d6d).
  setCachedInstanceLookup(buildInstanceLookup(view));
  const cachedInstanceLookup = getCachedInstanceLookup();
  const el = document.getElementById('hand-arc');
  if (!el) return;
  el.innerHTML = '';
  if (view.phaseState.phase === Phase.GameOver) return;

  const cards = getHandCards(view);
  const total = cards.length;
  el.style.setProperty('--total', String(total));
  // Overlap cards more when there are many
  const margin = total > 7 ? -4 : -2.5;
  el.style.setProperty('--card-margin', `${margin}vh`);

  // Card images render into this wrapper, not directly into #hand-arc: the
  // scale-to-fit transform (fitHandArc, below) must land on the wrapper so
  // that #hand-arc itself never receives a `transform`, which would make it
  // the containing block for its `::before` hover catch-zone and break that
  // catch-zone's viewport-relative sizing (bug 312ca3add87e3ef7). Only
  // attached when there are cards, so `#hand-arc:not(:empty)` still tells the
  // CSS whether the hand is empty.
  const cardsEl = document.createElement('div');
  cardsEl.className = 'hand-arc-cards';
  if (total > 0) el.appendChild(cardsEl);

  // Spectators cannot act and must not see hand identities: render the bottom
  // player's hand as face-down backs, static — no play affordance, no
  // interactive hover — and skip all the play/selection wiring below.
  if (appState.spectating) {
    for (let i = 0; i < total; i++) {
      const img = document.createElement('img');
      img.src = '/images/card-back.jpg';
      img.alt = 'Hidden card';
      img.className = 'hand-card hand-card-static';
      img.style.setProperty('--i', String(i));
      cardsEl.appendChild(img);
    }
    return;
  }

  const viable = viableActions(view.legalActions);
  const render = onAction ? { view, cardPool, onAction } : null;

  // Item draft: an item stays selectable while it is still draftable
  syncSelection(itemDraftSlot,
    !!onAction && view.phaseState.phase === 'setup'
      && 'setupStep' in view.phaseState && view.phaseState.setupStep.step === 'item-draft',
    id => isItemDraftCard(id, viable), render);

  syncSelection(characterPlaySlot, viable.some(a => a.type === 'play-character'),
    id => viable.some(a => a.type === 'play-character' && a.characterInstanceId === id), render);

  syncSelection(factionInfluenceSlot, viable.some(a => a.type === 'influence-attempt'),
    id => viable.some(a => a.type === 'influence-attempt' && a.factionInstanceId === id), render);

  const isAllyPlay = (a: GameAction): boolean => a.type === 'play-hero-resource' && isAllyAction(a, cardPool);
  syncSelection(allyPlaySlot, viable.some(isAllyPlay),
    id => viable.some(a => isAllyPlay(a) && 'cardInstanceId' in a && a.cardInstanceId === id), render);

  const isResourcePlay = (a: GameAction): boolean =>
    (a.type === 'play-hero-resource' || a.type === 'play-minor-item') && !isAllyAction(a, cardPool);
  syncSelection(resourcePlaySlot, viable.some(isResourcePlay),
    id => viable.some(a => isResourcePlay(a) && 'cardInstanceId' in a && a.cardInstanceId === id), render);

  const isCharTargetPermanentEvent = (a: GameAction): boolean =>
    a.type === 'play-permanent-event' && 'targetCharacterId' in a && !!a.targetCharacterId;
  syncSelection(permanentEventPlaySlot, viable.some(isCharTargetPermanentEvent),
    id => viable.some(a => isCharTargetPermanentEvent(a) && 'cardInstanceId' in a && a.cardInstanceId === id), render);

  // Permanent-event long-event targeting (Echo of All Joy td-110): a card
  // played "on" one of the player's own in-play resource long-events must let
  // the player pick which one when more than one qualifies, instead of always
  // attaching to the first (bug e1b9f49abb624834 — a second Echo silently
  // attached to the same already-protected long-event, leaving a sibling copy
  // undefended and discarded).
  syncSelection(longEventTargetSlot, viable.some(a => permanentEventCardTargetId(a) !== undefined),
    id => viable.some(a => a.type === 'play-permanent-event' && a.cardInstanceId === id
      && permanentEventCardTargetId(a) !== undefined), render);

  const isCharTargetHazard = (a: GameAction): boolean =>
    a.type === 'play-hazard' && 'targetCharacterId' in a && !!a.targetCharacterId;
  syncSelection(hazardPlaySlot, viable.some(isCharTargetHazard),
    id => viable.some(a => isCharTargetHazard(a) && 'cardInstanceId' in a && a.cardInstanceId === id), render);

  syncSelection(opponentInfluenceSlot, viable.some(a => a.type === 'opponent-influence-attempt'),
    id => viable.some(a => a.type === 'opponent-influence-attempt' && a.influencingCharacterId === id), render);

  // Short-event targeting: scout characters, discard-only targets, or plain
  // character-targeted short events (Gifts as Given of Old le-188).
  syncSelection(shortEventSlot,
    viable.some(a => a.type === 'play-short-event'
      && (!!a.targetScoutInstanceId || !!a.discardTargetInstanceId || isPlainCharTargetShortEvent(a))),
    id => viable.some(a => a.type === 'play-short-event' && a.cardInstanceId === id), render);

  // Cancel-attack character targeting: a scout to tap (e.g. Concealment →
  // scout) or a named target character (e.g. Flatter a Foe's influence-check
  // maker, Escape's character to wound). Activates whenever any legal action
  // is a cancel-attack that names such a character, including the
  // single-candidate case — so the player always sees the character
  // highlighted before committing the action.
  syncSelection(cancelAttackSlot,
    viable.some(a => a.type === 'cancel-attack' && !!(a.scoutInstanceId || a.targetCharacterId)),
    id => viable.some(a => a.type === 'cancel-attack' && a.cardInstanceId === id), render);

  // The currently focused company's site, used to default site-targeting
  // permanent events (Double-dealing etc.) to the company the player has
  // selected rather than the first company in the list.
  const focusedCompanyId = getFocusedCompanyId();
  const focusedSiteDefId = focusedCompanyId
    ? view.self.companies.find(c => c.id === focusedCompanyId)?.currentSite?.definitionId
    : undefined;

  for (let i = 0; i < total; i++) {
    const { defId: cardDefId, instanceId: cardInstanceId } = cards[i];
    const def = cardPool[cardDefId as string];
    if (!def) continue;
    const imgPath = cardImageProxyPath(def);
    if (!imgPath) continue;

    const action = findCardAction(cardDefId, viable, cachedInstanceLookup, focusedSiteDefId, focusedCompanyId ?? undefined);
    const isItemDraft = isItemDraftCard(cardDefId, viable);
    const isPlayChar = isPlayCharacterCard(cardDefId, viable, cachedInstanceLookup);
    const {
      shortEvent: shortEventActions, hazard: hazardActions, creatureFromDiscard: creatureFromDiscardActions,
      nazgulAttack: nazgulAttackActions, agentHazard: agentHazardAction, ally: allyActions, resource: resourceActions,
      permanentEvent, permanentEventFactionTarget: permanentEventFactionTargetActions,
      influence: influenceActions, cancelAttack: cancelAttackActions, modifyAttack: modifyAttackActions,
      counterCancel: counterCancelActions,
      strikeEvent: strikeEventActions, ringAfterTest: ringAfterTestAction, placementOffer: placementOfferAction,
      dragonAmbushOffer: dragonAmbushOfferAction, siteAutoAttack: siteAutoAttackAction,
      convertCreatureToAlly: convertCreatureToAllyActions, sacrificeOfForm: sacrificeOfFormAction,
      combatAttackEvent: combatAttackEventAction,
      revealedCardPlay: revealedCardPlayActions, declareBurglary: declareBurglaryActions,
      itemCacheStore: itemCacheStoreActions, balrogSwap: balrogSwapActions, characterReplace: characterReplaceActions,
      onGuard: onGuardAction, discard: discardAction, reshuffle: reshuffleAction, ...cardActions
    } = handCardActions(cardInstanceId, viable, cardPool);
    const isShortEvent = shortEventActions.length > 0;
    // A "Permanent-event/Short-event" card (Great Army of the North ba-38) is
    // offered as both a short-event and a permanent-event; the short-event
    // branch below must not shadow the permanent-event mode.
    const permanentModeActions = isShortEvent ? permanentEvent : [];
    const isHazard = hazardActions.length > 0 || creatureFromDiscardActions.length > 0 || nazgulAttackActions.length > 0;
    const isAgentHazard = agentHazardAction !== null;
    const isAlly = allyActions.length > 0;
    const isResource = resourceActions.length > 0;
    const isPermanentEventWithCharTarget = cardActions.permanentEventCharTarget.length > 1;
    const isPermanentEventWithLongEventTarget = cardActions.permanentEventLongEventTarget.length > 1;
    const isPermanentEventWithFactionTarget = permanentEventFactionTargetActions.length > 1;
    const isInfluence = influenceActions.length > 0;
    const isCancelAttack = cancelAttackActions.length > 0;
    const isModifyAttack = modifyAttackActions.length > 0;
    const isCounterCancel = counterCancelActions.length > 0;
    const isStrikeEvent = strikeEventActions.length > 0;
    const isRingAfterTest = ringAfterTestAction !== null;
    const isPlacementOffer = placementOfferAction !== null;
    const isDragonAmbushOffer = dragonAmbushOfferAction !== null;
    const isSiteAutoAttack = siteAutoAttackAction !== null;
    const isConvertCreatureToAlly = convertCreatureToAllyActions.length > 0;
    const isSacrificeOfForm = sacrificeOfFormAction !== null;
    const isCombatAttackEvent = combatAttackEventAction !== null;
    const isRevealedCardPlay = revealedCardPlayActions.length > 0;
    const isDeclareBurglary = declareBurglaryActions.length > 0;
    const isItemCacheStore = itemCacheStoreActions.length > 0;
    // Starting-company events (Orders from Lugbúrz as-94, Thrall of the Voice
    // wh-82) are keyed by definition: during the item draft they may have no instance.
    const startingCompanyEventActions = actionsOfTypeFor(viable, 'place-starting-company-event', cardDefId, 'cardDefId');
    const isStartingCompanyEvent = startingCompanyEventActions.length > 0;
    const nonViableReason = !action && !isItemDraft && !isPlayChar && !isShortEvent && !isHazard && !isAgentHazard && !isAlly && !isResource && !isPermanentEventWithCharTarget && !isPermanentEventWithLongEventTarget && !isPermanentEventWithFactionTarget && !isInfluence && !isCancelAttack && !isModifyAttack && !isCounterCancel && !isStrikeEvent && !isRingAfterTest && !isPlacementOffer && !isDragonAmbushOffer && !isSiteAutoAttack && !isConvertCreatureToAlly && !isSacrificeOfForm && !isCombatAttackEvent && !isRevealedCardPlay && !isDeclareBurglary && !isItemCacheStore && !discardAction && !onGuardAction && !isStartingCompanyEvent && !reshuffleAction
      ? findNonViableReason(cardDefId, view.legalActions, cachedInstanceLookup)
      : undefined;
    const isHazardSelected = hazardPlaySlot.isSelected(cardInstanceId);

    const img = document.createElement('img');
    img.src = imgPath;
    img.alt = def.name;
    img.dataset.cardId = cardDefId as string;
    if (cardInstanceId) img.dataset.instanceId = cardInstanceId as string;
    img.style.setProperty('--i', String(i));

    if (isItemDraft) {
      // Item draft two-step flow: click to select, then click a target character
      img.dataset.defId = cardDefId as string;
      wireSelectToggle(img, itemDraftSlot, cardDefId, !!onAction,
        `Click a highlighted character to assign ${def.name}`, reRenderItemDraft);
    } else if (isPlayChar && characterReplaceActions.length > 0 && !characterPlaySlot.isSelected(cardInstanceId)) {
      // The character can be played normally AND can replace an in-play
      // character (Folco Boffin dm-180 discard-to-recruit, Strider ba-1
      // manifestation swap). Offer both via a menu so the replacement is not
      // shadowed by the normal play flow.
      img.className = 'hand-card hand-card-playable';
      if (onAction && cardInstanceId) {
        img.addEventListener('click', (e) => {
          showCursorTooltipMenu(e, playOrReplaceCharacterMenuItems(def.name, () => {
            characterPlaySlot.set(cardInstanceId);
            setTargetingInstruction(`Click a highlighted company to play ${def.name}`);
            void import('./company-view.js').then(m => m.switchToAllCompanies());
            reRenderFromCache(characterPlaySlot);
          }, characterReplaceActions, onAction, cardPool));
        });
      }
    } else if (isPlayChar) {
      // Play-character two-step flow: click to select, then click a target company
      wireSelectToggle(img, characterPlaySlot, cardInstanceId, !!onAction,
        `Click a highlighted company to play ${def.name}`, undefined,
        () => void import('./company-view.js').then(m => m.switchToAllCompanies()));
    } else if (isShortEvent) {
      // Check if this short-event targets characters (e.g. Stealth → scout)
      const hasScoutTargets = shortEventActions.some(
        a => a.type === 'play-short-event' && a.targetScoutInstanceId,
      );
      const hasDiscardTargets = shortEventActions.some(
        a => a.type === 'play-short-event' && a.discardTargetInstanceId,
      );
      // When the card is also discardable from hand (e.g. end-of-turn
      // voluntary discard, CoE 2.VI.i), placeable on-guard (CoE 2.IV.vii.4),
      // or reshuffleable back into the play deck (e.g. Sudden Call, le-235 —
      // CRF 22 "you may reshuffle this card into your play deck at any time
      // that it is in your hand"), always show a disambiguation menu so the
      // player can choose instead of silently dispatching just the
      // short-event play (the same defect class previously fixed for agent
      // and hazard cards).
      // Likewise when the same card can also cancel the live attack (Many
      // Turns and Doublings td-132), list the cancel alongside the
      // short-event targets rather than shadowing it.
      // Likewise when the card can alternatively be played as a
      // permanent-event (Great Army of the North ba-38).
      // Likewise when a scout-tapping card also has a company-targeted mode
      // (Anduin River tw-191: tap a ranger for the region shortcut, or
      // alternatively reduce the hazard limit). The character-click flow
      // below only reaches the tap mode, so the no-tap mode was unplayable.
      const hasCompanyModeWithScouts = hasCompanyModeAlongsideScouts(shortEventActions);
      if (discardAction || onGuardAction || reshuffleAction || isCancelAttack || permanentModeActions.length > 0
        || hasCompanyModeWithScouts) {
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          img.addEventListener('click', (e) => {
            showShortEventTargetMenu(
              e, [...cancelAttackActions, ...permanentModeActions, ...shortEventActions], view, cardPool, onAction,
              discardAction, onGuardAction, reshuffleAction,
            );
          });
        }
      } else if (hasDiscardTargets && !hasScoutTargets) {
        // Cards with only discard targets (no scout tap) use the two-step
        // highlight-and-click flow: select the card, then click the target.
        // Cards with both discard AND scout targets (e.g. Marvels Told) still
        // use the disambiguation menu because the tap-target choice must also
        // be shown.
        wireSelectToggle(img, shortEventSlot, cardInstanceId, !!onAction, `Click a highlighted card to play ${def.name}`);
      } else if (hasDiscardTargets) {
        // Scout + discard combination: show disambiguation menu
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          img.addEventListener('click', (e) => {
            showShortEventTargetMenu(e, shortEventActions, view, cardPool, onAction);
          });
        }
      } else if (
        (shortEventActions.length > 0
          && shortEventActions.every(isPlainCharTargetShortEvent)
          && new Set(shortEventActions.map(a => a.targetCharacterId)).size > 1)
        || (hasScoutTargets && shortEventActions.length > 1)
      ) {
        // Character-targeted short events (Gifts as Given of Old le-188): the
        // player clicks the character on the board rather than picking from a
        // menu, so several same-named characters (non-unique Orc Captains)
        // can't be confused. Several play-options on one character show a
        // small menu on that character (company-block.ts). Scout-tapping
        // short events with several targets use the same two-step flow.
        wireSelectToggle(img, shortEventSlot, cardInstanceId, !!onAction, `Click a highlighted character to play ${def.name}`);
      } else {
        // Single target plays directly, multiple environment targets show tooltip
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          if (shortEventActions.length === 1) {
            img.addEventListener('click', () => onAction(shortEventActions[0]));
          } else {
            img.addEventListener('click', (e) => {
              showShortEventTargetMenu(e, shortEventActions, view, cardPool, onAction);
            });
          }
        }
      }
    } else if (isHazard) {
      // Check if this hazard has character-targeting actions (e.g. corruption hazards)
      const charTargetActions = hazardActions.filter(
        a => a.type === 'play-hazard' && 'targetCharacterId' in a && a.targetCharacterId,
      );
      const hasCharTargets = charTargetActions.length > 0;
      // Untargeted play-options on a character-targeting card (Echoes of the
      // Song wh-17's stage-card discard) are not reachable by clicking a
      // character, so the menu below must offer them explicitly.
      const untargetedHazardActions = hasCharTargets
        ? hazardActions.filter(a => a.type === 'play-hazard' && !('targetCharacterId' in a && a.targetCharacterId))
        : [];
      // Two-step targeting: hazard targets characters AND can be placed on-guard
      if (hasCharTargets && onGuardAction) {
        img.className = isHazardSelected
          ? 'hand-card hand-card-selected'
          : 'hand-card hand-card-playable';
        if (onAction && cardInstanceId) {
          const instId = cardInstanceId;
          const dispatch = onAction;
          const enterTargeting = (): void => {
            hazardPlaySlot.set(instId, onGuardAction);
            setTargetingInstruction(
              `Click a character to play ${def.name}, or a site to place it on-guard`,
            );
            reRenderFromCache(hazardPlaySlot);
          };
          img.addEventListener('click', (e) => {
            // Clicking the already-selected card cancels the targeting mode.
            if (isHazardSelected) {
              hazardPlaySlot.clear();
              reRenderFromCache(hazardPlaySlot);
              return;
            }
            // Both plays are legal, so neither may be assumed: offer them by name.
            const choices = charTargetHazardPlayChoices(def.name, onGuardAction, untargetedHazardActions);
            showCursorTooltipMenu(e, choices.map(c => ({
              label: c.label,
              onClick: () => (c.action ? dispatch(c.action) : enterTargeting()),
            })));
          });
        }
      } else {
        // No character targets, or no on-guard: use original menu/direct play
        img.className = 'hand-card hand-card-playable';
        const playActions = [...hazardActions, ...creatureFromDiscardActions, ...nazgulAttackActions];
        if (onAction) {
          if (playActions.length === 1 && !onGuardAction) {
            img.addEventListener('click', () => onAction(playActions[0]));
          } else {
            img.addEventListener('click', (e) => {
              showHazardKeyingMenu(e, playActions, onAction, onGuardAction, cardPool, view);
            });
          }
        }
      }
    } else if (isAgentHazard) {
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        // An agent may be played face-up OR placed face-down on-guard
        // (CoE 2.IV.vii.4). Offer a menu when both apply; otherwise dispatch.
        const choices = agentPlayChoices(agentHazardAction, onGuardAction);
        if (choices.length > 1) {
          img.addEventListener('click', (e) => {
            showAgentPlayMenu(e, choices, onAction);
          });
        } else {
          img.addEventListener('click', () => onAction(choices[0].action));
        }
      }
    } else if (isAlly) {
      // Ally play: single target plays directly, multiple targets use two-step character targeting
      if (allyActions.length === 1) {
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          img.addEventListener('click', () => onAction(allyActions[0]));
        }
      } else {
        wireSelectToggle(img, allyPlaySlot, cardInstanceId, !!onAction, `Click an untapped character to control ${def.name}`);
      }
    } else if (isResource) {
      // Resource/item play: single target plays directly, multiple targets use two-step character targeting
      if (resourceActions.length === 1) {
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          img.addEventListener('click', () => onAction(resourceActions[0]));
        }
      } else {
        wireSelectToggle(img, resourcePlaySlot, cardInstanceId, !!onAction, `Click an untapped character to bear ${def.name}`);
      }
    } else if (isRingAfterTest) {
      // Ring-play-offer (Rule 9.21): the bearer is fixed by the pending
      // resolution, so clicking the card plays it directly — no target step.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const ringAction = ringAfterTestAction;
        img.addEventListener('click', () => onAction(ringAction));
      }
    } else if (isPlacementOffer) {
      // Item/ally placement offer (Necklace of Girion dm-174, Here, There, or
      // Yonder td-123): the bearer is fixed by the pending resolution, so
      // clicking the card plays it directly — no target step.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const offerAction = placementOfferAction;
        img.addEventListener('click', () => onAction(offerAction));
      }
    } else if (isDragonAmbushOffer) {
      // Dragon-ambush-offer (Rumor of Wealth td-58): the ambushed company is
      // fixed by the pending resolution, so clicking the card plays it
      // directly against that company — no target step.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const dragonAction = dragonAmbushOfferAction;
        img.addEventListener('click', () => onAction(dragonAction));
      }
    } else if (isSiteAutoAttack) {
      // Dynamic site automatic-attack (The Gem-deeps dm-30, Framsburg
      // td-175): the attacked company is fixed by the site phase, so
      // clicking the card plays it directly — no target step.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const autoAttackAction = siteAutoAttackAction;
        img.addEventListener('click', () => onAction(autoAttackAction));
      }
    } else if (isConvertCreatureToAlly) {
      // Ready to His Will (le-220): the creature is fixed by the live attack;
      // only the controlling character varies. A single candidate plays
      // directly, several show a menu naming each character.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        if (convertCreatureToAllyActions.length === 1) {
          const convertAction = convertCreatureToAllyActions[0];
          img.addEventListener('click', () => onAction(convertAction));
        } else {
          img.addEventListener('click', (e) => {
            const items: TooltipMenuItem[] = convertCreatureToAllyActions.map(a => {
              const charDefId = cachedInstanceLookup(a.controllingCharacterId);
              const charName = (charDefId ? cardPool[charDefId as string]?.name : undefined) ?? 'character';
              return { label: charName, onClick: () => onAction(a) };
            });
            showCursorTooltipMenu(e, items);
          });
        }
      }
    } else if (isSacrificeOfForm) {
      // Sacrifice of Form (tw-321): the Wizard being sacrificed is fixed by
      // the live attack (the sole Wizard avatar in the defending company),
      // so clicking the card plays it directly — no target step.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const sacrificeAction = sacrificeOfFormAction;
        img.addEventListener('click', () => onAction(sacrificeAction));
      }
    } else if (isCombatAttackEvent) {
      // Many Foes He Fought (td-131) / strike-halving events: played on the
      // live attack before strikes are assigned, no target step. Without this
      // branch the card rendered dimmed although the engine offered it
      // (bug report 66ef1e33c728d760).
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const choices = combatAttackEventChoices(combatAttackEventAction, cancelAttackActions);
        if (choices.length === 1) {
          const combatEventAction = choices[0].action;
          img.addEventListener('click', () => onAction(combatEventAction));
        } else {
          img.addEventListener('click', (e) => {
            showCursorTooltipMenu(e, choices.map(c => ({ label: c.label, onClick: () => onAction(c.action) })));
          });
        }
      }
    } else if (isRevealedCardPlay) {
      // Influence-reveal-play offer (Rule 10.13): an item, ally, or faction
      // reveal has exactly one action and plays directly; a character reveal
      // may offer several controlledBy choices (general influence, or a
      // company member's direct influence), so show a menu to disambiguate.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        if (revealedCardPlayActions.length === 1) {
          const revealAction = revealedCardPlayActions[0];
          img.addEventListener('click', () => onAction(revealAction));
        } else {
          img.addEventListener('click', (e) => {
            const items: TooltipMenuItem[] = revealedCardPlayActions.map(a => {
              const controlledBy = a.type === 'play-revealed-card' ? a.controlledBy : undefined;
              let label = 'General influence';
              if (controlledBy && controlledBy !== 'general') {
                const controllerDefId = cachedInstanceLookup(controlledBy);
                label = (controllerDefId ? cardPool[controllerDefId as string]?.name : undefined) ?? 'Direct influence';
              }
              return { label, onClick: () => onAction(a) };
            });
            showCursorTooltipMenu(e, items);
          });
        }
      }
    } else if (isDeclareBurglary) {
      // Burglary (td-103): a single character in company plays directly;
      // multiple eligible characters (or multiple copies of the card, see
      // `getDeclareBurglaryActions`) show a disambiguation menu naming each
      // character, matching the menu shown when clicking the character
      // itself in `company-block.ts`.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        if (declareBurglaryActions.length === 1) {
          const burglaryAction = declareBurglaryActions[0];
          img.addEventListener('click', () => onAction(burglaryAction));
        } else {
          img.addEventListener('click', (e) => {
            const items: TooltipMenuItem[] = declareBurglaryActions.map(a => {
              const charDefId = cachedInstanceLookup(a.characterInstanceId);
              const charName = (charDefId ? cardPool[charDefId as string]?.name : undefined) ?? 'character';
              return { label: charName, onClick: () => onAction(a) };
            });
            showCursorTooltipMenu(e, items);
          });
        }
      }
    } else if (isItemCacheStore) {
      // Item cache (Armory dm-116): place a minor item from hand under the
      // cache during organization. Always confirm via a menu naming the host
      // so a misclick doesn't silently tuck the item away.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        img.addEventListener('click', (e) => {
          const items: TooltipMenuItem[] = itemCacheStoreChoices(itemCacheStoreActions, cachedInstanceLookup, cardPool)
            .map(c => ({ label: c.label, onClick: () => onAction(c.action) }));
          showCursorTooltipMenu(e, items);
        });
      }
    } else if (isInfluence) {
      // Faction influence two-step flow: click to select, then click a character in company
      wireSelectToggle(img, factionInfluenceSlot, cardInstanceId, !!onAction, `Click an untapped character to influence ${def.name}`);
    } else if (isCancelAttack) {
      const hasScoutTarget = cancelAttackActions.some(
        (a): a is CancelAttackAction => a.type === 'cancel-attack' && !!a.scoutInstanceId,
      );
      const hasCharacterTarget = cancelAttackActions.some(
        (a): a is CancelAttackAction => a.type === 'cancel-attack' && !!a.targetCharacterId,
      );
      if (!hasScoutTarget && !hasCharacterTarget) {
        // Costless untargeted cancel-attack (e.g. Dark Quarrels): single-step dispatch
        img.className = 'hand-card hand-card-playable';
        if (onAction) {
          img.addEventListener('click', () => onAction(cancelAttackActions[0]));
        }
      } else {
        // Two-step character targeting flow: click card to select, then click the
        // highlighted character in the combat view. Used for all cancel-attacks that
        // tap a scout (e.g. Concealment) or name a target character (e.g. Flatter a
        // Foe's influence-check maker, Escape's character to wound), including the
        // single-candidate case, so the player always sees — and chooses — which
        // character the card is played on before committing.
        const noun = hasScoutTarget
          ? cancelAttackTargetNoun('effects' in def ? def.effects : undefined)
          : 'character';
        wireSelectToggle(img, cancelAttackSlot, cardInstanceId, !!onAction, `Click a highlighted ${noun} to play ${def.name}`);
      }
    } else if (isCounterCancel) {
      // Counter an opponent's cancel of the attack (Black Vapour ba-14,
      // Great Fissure ba-61): a single counter plays directly; several
      // targets, or a modify-attack alternative, show a menu.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const nameOf = (id: CardInstanceId): string => {
          const targetDefId = cachedInstanceLookup(id);
          return (targetDefId ? cardPool[targetDefId as string]?.name : undefined) ?? (id as string);
        };
        const choices = counterCancelChoices(counterCancelActions, modifyAttackActions, nameOf);
        if (choices.length === 1) {
          const counterAction = choices[0].action;
          img.addEventListener('click', () => onAction(counterAction));
        } else {
          img.addEventListener('click', (e) => {
            showCursorTooltipMenu(e, choices.map(c => ({ label: c.label, onClick: () => onAction(c.action) })));
          });
        }
      }
    } else if (isModifyAttack) {
      // From-hand modify-attack (e.g. Morgul-knife tw-64): no extra target —
      // clicking the card plays it directly on the live attack.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        const modifyAction = modifyAttackActions[0];
        img.addEventListener('click', () => onAction(modifyAction));
      }
    } else if (isPermanentEventWithCharTarget) {
      // Permanent-event character targeting: two-step flow (click card, then click target character)
      wireSelectToggle(img, permanentEventPlaySlot, cardInstanceId, !!onAction, `Click a character to attach ${def.name}`);
    } else if (isPermanentEventWithLongEventTarget) {
      // Permanent-event long-event targeting (Echo of All Joy td-110):
      // two-step flow (click card, then click a target long-event in play)
      wireSelectToggle(img, longEventTargetSlot, cardInstanceId, !!onAction,
        `Click a highlighted card in play to attach ${def.name}`);
    } else if (isPermanentEventWithFactionTarget) {
      // Faction-targeting permanent events (Long Grievous Siege ba-40): one
      // action per faction × Border-hold — let the player pick instead of
      // firing the first (bug da623bb875f5f7a6).
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        img.addEventListener('click', (e) => {
          const nameOf = (id: CardInstanceId): string => {
            const targetDefId = cachedInstanceLookup(id);
            return (targetDefId ? cardPool[targetDefId as string]?.name : undefined) ?? (id as string);
          };
          const items: TooltipMenuItem[] = permanentEventFactionTargetActions.map(a => ({
            label: factionTargetChoiceLabel(a, nameOf),
            onClick: () => onAction(a),
          }));
          showCursorTooltipMenu(e, items);
        });
      }
    } else if (isStrikeEvent) {
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        if (strikeEventActions.length === 1) {
          img.addEventListener('click', () => onAction(strikeEventActions[0]));
        } else {
          img.addEventListener('click', (e) => {
            const items: TooltipMenuItem[] = strikeEventPlayChoices(strikeEventActions)
              .map(c => ({ label: c.label, onClick: () => onAction(c.action) }));
            showCursorTooltipMenu(e, items);
          });
        }
      }
    } else if (isStartingCompanyEvent) {
      // Starting-company events (Orders from Lugbúrz as-94, Open to the
      // Summons wh-46): usually a single action bound to the sole starting
      // company, dispatched directly. Recruitment vehicles (Thrall of the
      // Voice wh-82) offer one action per eligible character target instead,
      // so disambiguate with the same cursor menu used for strike events.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        if (startingCompanyEventActions.length === 1) {
          img.addEventListener('click', () => onAction(startingCompanyEventActions[0]));
        } else {
          img.addEventListener('click', (e) => {
            const items: TooltipMenuItem[] = startingCompanyEventActions.map(a => {
              const targetCharId = a.type === 'place-starting-company-event' ? a.targetCharacterInstanceId : undefined;
              const targetDefId = targetCharId ? cachedInstanceLookup(targetCharId) : undefined;
              const targetName = targetDefId ? cardPool[targetDefId as string]?.name : undefined;
              return { label: targetName ?? def.name, onClick: () => onAction(a) };
            });
            showCursorTooltipMenu(e, items);
          });
        }
      }
    } else if (action) {
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        // Re-resolve the target site from the focused company at click time,
        // not render time: switching the board's focused company (nav arrows)
        // only re-renders the company view, not the hand, so a click handler
        // bound to the site captured at the last hand render would silently
        // fire against whichever company was focused back then instead of the
        // one currently shown — e.g. Chambers in the Royal Court (wh-97) got
        // bound to Beorn's House although the player had since navigated to
        // Gandalf's company at a different site (bug 82494cdd1062223c).
        img.addEventListener('click', () => {
          const liveFocusedCompanyId = getFocusedCompanyId();
          const liveFocusedSiteDefId = liveFocusedCompanyId
            ? view.self.companies.find(c => c.id === liveFocusedCompanyId)?.currentSite?.definitionId
            : undefined;
          onAction(findCardAction(cardDefId, viable, cachedInstanceLookup, liveFocusedSiteDefId, liveFocusedCompanyId ?? undefined) ?? action);
        });
      }
    } else if (characterReplaceActions.length > 0) {
      // Manifestation swap / discard-to-recruit: the hand character enters
      // play in place of an in-play character (Strider → Aragorn II). Always
      // confirm via menu — the replaced card leaves play irrevocably.
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        img.addEventListener('click', (e) => {
          // End-of-turn discard step: the card may also just be discarded
          // (Folco Boffin dm-180 at a Haven with a Hobbit in hand), so keep
          // the discard choices reachable alongside the replace entries.
          const extra: TooltipMenuItem[] = discardOnlyChoices(discardAction, onGuardAction, reshuffleAction)
            .map(c => ({ label: c.label, onClick: () => onAction(c.action) }));
          showCursorTooltipMenu(e, characterReplaceMenuItems(characterReplaceActions, onAction, cardPool, extra));
        });
      }
    } else if (discardAction || reshuffleAction) {
      // Never dispatch discard/reshuffle straight from the click: a misclick
      // during the end-of-turn / reset-hand / hand-reduction discard steps
      // would otherwise irrevocably discard the card, and a reshuffle-only
      // card (e.g. Sudden Call outside its short-event window) deserves the
      // same confirm-via-menu treatment rather than an instant dispatch. Open
      // the same cursor tooltip used for every other hand-card disambiguation
      // so the player confirms their choice (or dismisses by clicking
      // elsewhere).
      img.className = 'hand-card hand-card-playable';
      if (onAction) {
        img.addEventListener('click', (e) => {
          const items: TooltipMenuItem[] = discardOnlyChoices(discardAction, onGuardAction, reshuffleAction)
            .map(c => ({ label: c.label, onClick: () => onAction(c.action) }));
          showCursorTooltipMenu(e, items);
        });
      }
    } else if (balrogSwapActions.length > 0) {
      // CoE 1.8.2: against a Balrog opponent this card cannot be played, so it
      // keeps the dimmed styling of a card with no play — but it is not dead
      // weight: clicking offers the trade of it for any one sideboard card.
      img.className = 'hand-card hand-card-dimmed';
      if (nonViableReason) {
        attachWhy(img, def.name, nonViableReason);
      }
      if (onAction) {
        img.addEventListener('click', (e) => {
          showCursorTooltipMenu(e, balrogSwapMenuItems(balrogSwapActions, onAction, onGuardAction, cardPool));
        });
      }
    } else if (onGuardAction) {
      // CoE 2.IV.vii.4 lets the hazard player place *any* hand card on-guard
      // (bluffing allowed), so this branch matches every card in hand whenever
      // an on-guard slot is open — glowing them all would drown out the cards
      // that are genuinely playable. Keep the dimmed styling of a card with no
      // real play, but stay clickable so the on-guard menu is still reachable.
      img.className = 'hand-card hand-card-dimmed';
      if (onAction) {
        img.addEventListener('click', (e) => {
          showHazardKeyingMenu(e, [], onAction, onGuardAction, cardPool, view);
        });
      }
    } else {
      img.className = 'hand-card hand-card-dimmed';
      if (nonViableReason) {
        attachWhy(img, def.name, nonViableReason);
      }
    }
    cardsEl.appendChild(img);
  }

  // The fan's natural width grows linearly with the card count (fixed per-card
  // advance), so a large hand overflows the centered arc and the leftmost /
  // rightmost cards run off the screen edges. Measure the laid-out width and,
  // only when it would overflow, scale the whole arc down to fit — preserving
  // card size, margins, and fan shape for normal hands.
  fitHandArc(cardsEl, total, margin);
}

/**
 * Shrink the hand arc to fit the viewport width when it would otherwise
 * overflow. Uses each card's untransformed layout width (offsetWidth ignores
 * the rotate/translate) so the estimate is independent of the fan rotation,
 * then applies a uniform scale anchored at the bottom centre.
 */
function fitHandArc(el: HTMLElement, total: number, marginVh: number): void {
  el.style.transformOrigin = 'bottom center';
  const firstCard = el.firstElementChild as HTMLElement | null;
  const cardWidthPx = firstCard?.offsetWidth ?? 0;
  if (total === 0 || cardWidthPx === 0) {
    el.style.transform = '';
    return;
  }
  const marginPx = (marginVh / 100) * window.innerHeight;
  const contentPx = total * cardWidthPx + total * 2 * marginPx;
  // Leave a little breathing room and headroom for the rotation-induced spread.
  const availablePx = window.innerWidth * 0.9;
  const scale = Math.min(1, availablePx / contentPx);
  el.style.transform = scale < 1 ? `scale(${scale})` : '';
}

// ---- Opponent hand ----

/** Get the opponent's cards to display: draft pool during draft, card backs otherwise. */
function getOpponentCards(view: PlayerView): { cards: CardDefinitionId[]; hidden: boolean } {
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'character-draft') {
    const draft = view.phaseState.setupStep;
    const oppIdx = 1 - findSelfIndex(draft.draftState[0].pool, draft.draftState[1].pool);
    // Opponent pool is redacted — create placeholder array of the right length for card backs
    return { cards: Array.from({ length: draft.draftState[oppIdx].pool.length }, () => 'unknown-card' as CardDefinitionId), hidden: true };
  }
  // During character deck draft, show opponent's remaining pool as card backs
  if (view.phaseState.phase === 'setup' && view.phaseState.setupStep.step === 'character-deck-draft') {
    const deckDraft = view.phaseState.setupStep.deckDraftState;
    const oppIdx = 1 - findSelfIndex(deckDraft[0].remainingPool, deckDraft[1].remainingPool);
    return { cards: Array.from({ length: deckDraft[oppIdx].remainingPool.length }, () => 'unknown-card' as CardDefinitionId), hidden: true };
  }
  // During character placement and deck shuffle, no hand cards for either player
  if (view.phaseState.phase === 'setup'
    && (view.phaseState.setupStep.step === 'character-placement'
      || view.phaseState.setupStep.step === 'deck-shuffle')) {
    return { cards: [], hidden: true };
  }
  // Outside draft, show card backs for each card in opponent's hand, except
  // any instance an effect has revealed (e.g. Palantír of Amon Sûl's peek),
  // which the server already resolves to its real definitionId in the view.
  return { cards: view.opponent.hand.map(c => c.definitionId), hidden: false };
}

/** Render the opponent's hand (or draft pool) as an arc at the top of the visual view. */
export function renderOpponentHand(view: PlayerView, cardPool: Readonly<Record<string, CardDefinition>>): void {
  const el = document.getElementById('opponent-arc');
  if (!el) return;
  el.innerHTML = '';
  if (view.phaseState.phase === Phase.GameOver) return;

  const { cards, hidden } = getOpponentCards(view);
  const total = cards.length;
  el.style.setProperty('--total', String(total));
  const margin = total > 7 ? -4 : -2.5;
  el.style.setProperty('--card-margin', `${margin}vh`);

  for (let i = 0; i < total; i++) {
    const img = document.createElement('img');
    if (hidden || (cards[i] as string) === 'unknown-card') {
      img.src = '/images/card-back.jpg';
      img.alt = 'Hidden card';
    } else {
      const def = cardPool[cards[i] as string];
      if (!def) continue;
      const imgPath = cardImageProxyPath(def);
      if (!imgPath) continue;
      img.src = imgPath;
      img.alt = def.name;
      img.dataset.cardId = cards[i] as string;
    }
    img.className = 'opponent-card';
    img.style.setProperty('--i', String(i));
    el.appendChild(img);
  }
}
