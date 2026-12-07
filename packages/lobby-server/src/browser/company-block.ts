/**
 * @module company-block
 *
 * Renders a complete company block: name label, site area, and character
 * columns. Builds the click handler logic for two-step interactions
 * (influence reassignment, item transfer, company move, merge, corruption
 * checks, and opponent influence).
 *
 * Also contains the dummy company block renderer (for empty sites) and
 * the cards-in-play row renderer (permanent resources, factions, events).
 */

import type {
  PlayerView,
  GameAction,
  CardDefinition,
  CardInstanceId,
  CharacterInPlay,
  Company,
  OpponentCompanyView,
  MoveToInfluenceAction,
  TransferItemAction,
  StoreItemAction,
  SplitCompanyAction,
  MoveToCompanyAction,
  MergeCompaniesAction,
  StartSideboardToDeckAction,
  StartSideboardToDiscardAction,
  CorruptionCheckAction,
  SupportCorruptionCheckAction,
  RestoreCharacterByEffectAction,
  TapCharacterByEffectAction,
  ActivateGrantedAction,
  OpponentInfluenceAttemptAction,
  InfluenceAttemptAction,
  PlayShortEventAction,
  PlayPermanentEventAction,
  SelectCardBearerAction,
  DeclareAgentAttackAction,
  TapAltPermanentEventAction,
  PayEventMaintenanceAction,
  ActivateOrgFetchAction,
  DiscardCharacterOrgAction,
  DiscardItemFromCompanyAction,
  PlayHazardAction,
  CardInPlay,
  DeclareBurglaryAction,
  SideboardWithNazgulAction,
  RunHomeAction,
} from '@meccg/shared';
import { cardImageProxyPath, isAttachedToPresentSite, cardsAttachedToCompany, isAttachedToPresentCompany, isAttachedToPresentCharacter, Phase, CardStatus, viableActions, getTitleCharacter } from '@meccg/shared';
import type { CardDefinitionId } from '@meccg/shared';
import { createCardImage, createCardImageFromDefId, inPlayCardDefs, storedCardDefs, actionsOfTypeFor, permanentEventCardTargetId } from './render-utils.js';
import { isPlainCharTargetShortEvent } from './short-event-targets.js';
import { getSelectedFactionForInfluence, clearFactionInfluenceSelection, getSelectedResourceForPlay, clearResourcePlaySelection, getSelectedAllyForPlay, clearAllyPlaySelection, getSelectedHazardForPlay, clearHazardPlaySelection, getSelectedInfluencerForOpponent, setSelectedInfluencerForOpponent, clearOpponentInfluenceSelection, getSelectedShortEvent, clearShortEventSelection, setTargetingInstruction, getSelectedPermanentEventForPlay, clearPermanentEventPlaySelection, getSelectedPermanentEventForLongEventTarget, clearPermanentEventLongEventTargetSelection, getSelectedTapAltPermanentEvent, setSelectedTapAltPermanentEvent, clearTapAltPermanentEventSelection } from './render.js';
import {
  getCachedInstanceLookup,
  getInfluenceMoveSourceId, setInfluenceMoveSourceId,
  getTransferItemSourceId, setTransferItemSourceId,
  getTransferItemFromCharId, setTransferItemFromCharId,
  getCompanyMoveSourceId, setCompanyMoveSourceId,
  setCompanyMoveSourceCompanyId,
  getMergeSourceCompanyId, setMergeSourceCompanyId,
  getLastView, getLastOnAction,
  rerender,
} from './company-view-state.js';
import { renderSiteArea } from './company-site.js';
import { renderCharacterColumn } from './company-character.js';
import { getHazardLimitLabel } from './render-player-names.js';
import { showCharacterActionTooltip, showGrantedActionTooltip, ownCompanyNameResolver, showInPlayGrantedActionMenu, buildGrantedActionMenuItems, showOpponentInfluenceMenu, GRANTED_ACTION_LABELS } from './company-modals.js';
import { showTooltipMenu, type TooltipMenuItem } from './tooltip-menu.js';
import { resolveItemClick, isSelfDiscardGrantedAction, type BlockedMoveToInfluence } from './company-actions.js';
import { switchToAllCompanies } from './company-view.js';
import { showConfirm } from './dialog.js';
import { setSelectedResourceForPlay } from './render-selection-state.js';
import { findSetAsideItemPlayActions } from './set-aside-item-play.js';

/**
 * All viable influence-attempt actions for a given (faction, character) pair.
 *
 * A faction carrying a `leader-control` effect (LE "Orcs of Udûn"-style
 * factions such as Stone Trolls le-288) yields two influence-attempt variants
 * for an eligible Orc/Troll leader: a plain influence (taps the site) and one
 * with {@link InfluenceAttemptAction.placeUnderLeaderControl} (placing the
 * faction under the leader's control, leaving the site untapped). Both variants
 * share the same faction and influencing character, so the UI must present them
 * as a choice rather than silently firing the first one. Returns all matching
 * variants (usually one, occasionally two).
 */
export function findInfluenceVariants(
  viable: readonly GameAction[],
  factionInstanceId: CardInstanceId,
  charInstanceId: CardInstanceId,
): InfluenceAttemptAction[] {
  return viable.filter(
    (a): a is InfluenceAttemptAction =>
      a.type === 'influence-attempt'
      && a.factionInstanceId === factionInstanceId
      && a.influencingCharacterId === charInstanceId,
  );
}

/**
 * Human-readable label for an influence-attempt variant, used when the UI must
 * disambiguate several variants for the same (faction, character) pair:
 * the plain attempt, the leader-control variant (Stone Trolls le-288), the
 * discard-an-item-for-a-bonus variants of the Dragon "Roused" factions
 * (Itangast Roused as-117: discard a major item +4 / a greater item +8), and
 * the tap-in-support variants (Palm to Palm dm-153). Every label names what
 * the variant costs and the roll it needs so the options are distinguishable.
 *
 * @param nameOf Resolves a card instance (item or character) to its name.
 */
export function influenceVariantLabel(
  action: InfluenceAttemptAction,
  nameOf: (id: CardInstanceId) => string = id => id as string,
): string {
  const need = `need ${action.need}+`;
  if (action.placeUnderLeaderControl) {
    return `Place under leader's control (site not tapped, ${need})`;
  }
  if (action.discardForBonus) {
    const bonus = action.discardForBonus.value;
    return `Discard ${nameOf(action.discardForBonus.itemInstanceId)} for ${bonus >= 0 ? '+' : ''}${bonus} (tap site, ${need})`;
  }
  if (action.supportCharacterId) {
    return `${nameOf(action.supportCharacterId)} taps in support (tap site, ${need})`;
  }
  return `Influence (tap site, ${need})`;
}

/**
 * All viable `play-hazard` actions for the given hand card targeting the
 * given character. A hazard card that declares multiple mutually-exclusive
 * `play-option` effects (e.g. Weariness of the Heart's prowess-penalty vs.
 * corruption-check options) yields one legal action per option — the click
 * handler must present all of them as a choice rather than silently firing
 * whichever one `.find()` happens to hit first.
 */
export function findHazardVariants(
  viable: readonly GameAction[],
  cardInstanceId: CardInstanceId,
  charInstanceId: CardInstanceId,
): PlayHazardAction[] {
  return viable.filter(
    (a): a is PlayHazardAction =>
      a.type === 'play-hazard'
      && a.cardInstanceId === cardInstanceId
      && 'targetCharacterId' in a
      && a.targetCharacterId === charInstanceId,
  );
}

/**
 * All viable `play-permanent-event` actions for the given hand card targeting
 * the given character. A card with an `opposed-roll` against a chosen
 * company member (No More Nonsense le-210) yields one action per opposed
 * character; the click handler must let the player choose among them rather
 * than silently firing the first one.
 */
export function findPermanentEventVariants(
  viable: readonly GameAction[],
  cardInstanceId: CardInstanceId,
  charInstanceId: CardInstanceId,
): PlayPermanentEventAction[] {
  return viable.filter(
    (a): a is PlayPermanentEventAction =>
      a.type === 'play-permanent-event'
      && a.cardInstanceId === cardInstanceId
      && a.targetCharacterId === charInstanceId,
  );
}

/**
 * Menu label for a play-permanent-event variant: names the opposed character
 * when the variants differ by who the target rolls against.
 */
export function permanentEventVariantLabel(
  action: PlayPermanentEventAction,
  nameOf: (id: CardInstanceId) => string,
): string {
  if (!action.opposedCharacterId) return 'Play';
  return `Roll against ${nameOf(action.opposedCharacterId)}`;
}

/**
 * Human-readable label for a play-hazard variant, used when the UI must
 * disambiguate multiple `play-option` effects on the same target.
 */
export function hazardVariantLabel(action: PlayHazardAction): string {
  if (!action.optionId) return 'Play';
  return action.optionId.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
}

/**
 * Get the display name for a company based on its title character and current site.
 * Returns e.g. "Aragorn's Company at Rivendell" or "Company" if no title character found.
 */
/**
 * The company's title character, picked among standalone characters only. A
 * follower renders nested under its controller's column (and the company
 * name should match the leftmost column), so a follower must not win the
 * (mind, MP, prowess, name) tie-break — e.g. Dori (prowess 3) under
 * Halbarad (prowess 0, both mind 1) used to be picked as title character
 * and rendered twice: once as the title column and once nested under her
 * controller. Falls back to the full character list when every member is a
 * follower (not reachable in practice — a follower's controller is in the
 * same list and is itself standalone).
 */
function titleCharacterOf(
  company: { readonly characters: readonly CardInstanceId[] },
  charMap: Readonly<Record<string, CharacterInPlay>>,
  cardPool: Readonly<Record<string, CardDefinition>>,
): CharacterInPlay | undefined {
  const present = new Set(company.characters as readonly string[]);
  const followers = new Set<string>();
  for (const id of company.characters) {
    const char = charMap[id as string];
    if (!char) continue;
    for (const fId of char.followers) {
      if (present.has(fId as string)) followers.add(fId as string);
    }
  }
  const standalone = company.characters.filter(id => !followers.has(id as string));
  return getTitleCharacter(standalone.length > 0 ? standalone : company.characters, charMap, cardPool);
}

function getCompanyName(
  company: Company | OpponentCompanyView,
  charMap: Readonly<Record<string, CharacterInPlay>>,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const titleChar = titleCharacterOf(company, charMap, cardPool);
  if (!titleChar) return 'Company';
  const def = cardPool[titleChar.definitionId as string];
  if (!def) return 'Company';
  const name = def.name;
  // Simple possessive: add 's or just ' for names ending in s
  const possessive = name.endsWith('s') ? `${name}'` : `${name}'s`;
  let label = `${possessive} Company`;

  // Append site info: "moving to [destination]" if moving, otherwise "at [current site]"
  const destSite = 'destinationSite' in company ? company.destinationSite
    : 'revealedDestinationSite' in company ? company.revealedDestinationSite
    : null;
  if (destSite) {
    const destDefId = cachedInstanceLookup(destSite.instanceId);
    if (destDefId) {
      const destDef = cardPool[destDefId as string];
      if (destDef) {
        label += ` moving to ${destDef.name}`;
      }
    }
  } else if (company.currentSite) {
    const siteDefId = cachedInstanceLookup(company.currentSite.instanceId);
    if (siteDefId) {
      const siteDef = cardPool[siteDefId as string];
      if (siteDef) {
        label += ` at ${siteDef.name}`;
      }
    }
  }

  return label;
}

/**
 * The "selected card → click a character to target it" modes of
 * `buildCombinedClick`, in priority order. Each mode reads its selection from
 * the render selection state, lists the viable actions that play the selected
 * card on the clicked character, and clears the selection once one fires.
 * A mode with an active selection but no match makes the character
 * unclickable (no fall-through to the ordinary character actions).
 */
interface CharacterTargetingMode {
  readonly selected: () => CardInstanceId | null;
  readonly clear: () => void;
  readonly find: (viable: readonly GameAction[], selected: CardInstanceId, charInstId: CardInstanceId) => readonly GameAction[];
  /**
   * Menu label when several actions match. `nameOf` resolves a character
   * instance to its card name (for variants that differ by a second
   * character, e.g. No More Nonsense's opposed character).
   */
  readonly label?: (action: GameAction, nameOf: (id: CardInstanceId) => string) => string;
}

/**
 * Menu label for one of several short-event plays on the same clicked
 * character: the play-option name (e.g. "influence boost"), or a plain "Play".
 */
function shortEventVariantLabel(a: PlayShortEventAction): string {
  return a.optionId ? a.optionId.replace(/-/g, ' ') : 'Play';
}

/** The first viable action matching `pred`, as a 0- or 1-element list. */
function firstMatch(viable: readonly GameAction[], pred: (a: GameAction) => boolean): readonly GameAction[] {
  const action = viable.find(pred);
  return action ? [action] : [];
}

const CHARACTER_TARGETING_MODES: readonly CharacterTargetingMode[] = [
  // Short-event character targeting: a scout to tap (e.g. Stealth) or a
  // plain target character (e.g. Gifts as Given of Old le-188). A card with
  // several play-options yields one action per option on the same character
  // → menu naming the option.
  {
    selected: getSelectedShortEvent,
    clear: clearShortEventSelection,
    find: (viable, selected, charInstId) => viable.filter(
      a => a.type === 'play-short-event' && a.cardInstanceId === selected
        && (a.targetScoutInstanceId === charInstId
          || (isPlainCharTargetShortEvent(a) && a.targetCharacterId === charInstId)),
    ),
    label: a => shortEventVariantLabel(a as PlayShortEventAction),
  },
  // Faction influence targeting: plain vs. leader-control variants
  {
    selected: getSelectedFactionForInfluence,
    clear: clearFactionInfluenceSelection,
    find: findInfluenceVariants,
    label: (a, nameOf) => influenceVariantLabel(a as InfluenceAttemptAction, nameOf),
  },
  // Ally play targeting: click an untapped character to control the selected ally
  {
    selected: getSelectedAllyForPlay,
    clear: clearAllyPlaySelection,
    find: (viable, selected, charInstId) => firstMatch(viable,
      a => a.type === 'play-hero-resource' && a.cardInstanceId === selected && a.attachToCharacterId === charInstId,
    ),
  },
  // Resource/item play targeting: click an untapped character to bear the selected resource
  {
    selected: getSelectedResourceForPlay,
    clear: clearResourcePlaySelection,
    find: (viable, selected, charInstId) => firstMatch(viable,
      a => (a.type === 'play-hero-resource' || a.type === 'play-minor-item')
        && a.cardInstanceId === selected && a.attachToCharacterId === charInstId,
    ),
  },
  // Permanent-event character targeting: click a character to apply the selected permanent event
  {
    selected: getSelectedPermanentEventForPlay,
    clear: clearPermanentEventPlaySelection,
    // A card that rolls against "another character in the company" (No More
    // Nonsense le-210) yields one variant per opposed character → menu.
    find: findPermanentEventVariants,
    label: (a, nameOf) => permanentEventVariantLabel(a as PlayPermanentEventAction, nameOf),
  },
  // Tap-alt-permanent-event character targeting: after clicking an in-play
  // creature-permanent-event (e.g. Adûnaphel tw-2), click any eligible
  // character — of either player — to tap it. The target may belong to the
  // opponent, so this mode runs for both self and opponent columns.
  {
    selected: getSelectedTapAltPermanentEvent,
    clear: clearTapAltPermanentEventSelection,
    find: (viable, selected, charInstId) => {
      const action = findTapAltPermanentEventTarget(viable, selected, charInstId);
      return action ? [action] : [];
    },
  },
  // Hazard character targeting: click a character to play the hazard on them.
  // A card with several `play-option` effects (Weariness of the Heart's
  // prowess vs. corruption-check) yields one variant per option → menu.
  {
    selected: getSelectedHazardForPlay,
    clear: clearHazardPlaySelection,
    find: findHazardVariants,
    label: a => hazardVariantLabel(a as PlayHazardAction),
  },
];

/**
 * Render a complete company block: name label, site area, character columns.
 * Used at both scales via the --company-scale CSS variable.
 */
export function renderCompanyBlock(
  company: Company | OpponentCompanyView,
  charMap: Readonly<Record<string, CharacterInPlay>>,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  owner: 'self' | 'opponent',
  options?: {
    hideTitle?: boolean;
    /**
     * Rendered as the single focused company. The green glow that marks the
     * active company in the overview grid is dropped there (CSS) in favour of
     * an "Active" badge on the site card — see {@link renderSiteArea}.
     */
    singleView?: boolean;
    hasLegalMovement?: boolean;
    onAction?: (action: GameAction) => void;
    /** Map from character instance ID to move-to-influence actions for that character. */
    influenceActions?: Map<string, MoveToInfluenceAction[]>;
    /**
     * Map from character instance ID to the move-to-influence entries the
     * engine reported as blocked, with reasons. A character with only blocked
     * moves stays clickable so the action tooltip can explain why.
     */
    blockedInfluenceActions?: Map<string, BlockedMoveToInfluence[]>;
    /** Map from item instance ID to transfer-item actions for that item. */
    transferActions?: Map<string, TransferItemAction[]>;
    /** Map from item instance ID to store-item action for that item. */
    storeItemActions?: Map<string, StoreItemAction>;
    /** Map from item instance ID to discard-item-from-company action for that item (Brigands, An Article Missing). */
    discardItemFromCompanyActions?: Map<string, DiscardItemFromCompanyAction>;
    /** Map from character instance ID to split-company actions for that character. */
    splitActions?: Map<string, SplitCompanyAction>;
    /** Map from character instance ID to move-to-company actions for that character. */
    moveToCompanyActions?: Map<string, MoveToCompanyAction[]>;
    /** Map from source company ID to merge-companies actions for that company. */
    mergeActions?: Map<string, MergeCompaniesAction[]>;
    /** Map from avatar character instance ID to sideboard intent actions. */
    sideboardIntentActions?: Map<string, (StartSideboardToDeckAction | StartSideboardToDiscardAction)[]>;
    /** Map from character instance ID to corruption-check action. */
    corruptionCheckActions?: Map<string, CorruptionCheckAction>;
    /** Map from character instance ID to support-corruption-check action. */
    supportCorruptionCheckActions?: Map<string, SupportCorruptionCheckAction>;
    /** Map from character instance ID to restore-character-by-effect action (Hall of Fire). */
    restoreCharacterActions?: Map<string, RestoreCharacterByEffectAction>;
    /** Map from character instance ID to tap-character-by-effect action (Tolfalas, Himring, Stench of Mordor). */
    tapCharacterByEffectActions?: Map<string, TapCharacterByEffectAction>;
    /** Map from character instance ID to declare-burglary actions (Burglary, td-103). */
    declareBurglaryActions?: Map<string, DeclareBurglaryAction[]>;
    /** Map from source card instance ID to activate-granted-action actions. */
    grantedActions?: Map<string, ActivateGrantedAction[]>;
    /** Map from character instance ID to select-card-bearer action. */
    selectCardBearerActions?: Map<string, SelectCardBearerAction>;
    /** Map from character instance ID to discard-character action (CoE rule 3.22). */
    discardCharacterActions?: Map<string, DiscardCharacterOrgAction>;
    /**
     * Shared set of site instance ids already rendered in the current
     * all-companies overview pass, forwarded to {@link renderSiteArea} so a
     * site shared by sibling companies gets a company-scoped
     * `data-instance-id` on repeat occurrences (stable FLIP identity).
     */
    renderedSiteInstances?: Set<string>;
  },
): HTMLElement {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const lastView = getLastView();
  const _lastOnAction = getLastOnAction();
  const influenceMoveSourceId = getInfluenceMoveSourceId();
  const transferItemSourceId = getTransferItemSourceId();
  const transferItemFromCharId = getTransferItemFromCharId();
  const companyMoveSourceId = getCompanyMoveSourceId();
  const mergeSourceCompanyId = getMergeSourceCompanyId();

  const block = document.createElement('div');
  const isSelfTurn = view.activePlayer !== null && view.activePlayer === view.self.id;
  // Free Council used to be excluded from dimming because `activePlayer`
  // wasn't kept in sync with the corruption-check sub-turn (fixed by
  // reducer-free-council.ts's pass handler), which left dimming stuck on
  // the first checker. Now that activePlayer tracks the current checker,
  // dimming the other side makes it clear whose corruption checks are
  // being resolved instead of showing both companies as equally active.
  let isInactive = (owner === 'self' && !isSelfTurn) || (owner === 'opponent' && isSelfTurn);

  // During M/H or Site phase (after select-company), dim all companies except the active one
  if (view.phaseState.phase === Phase.MovementHazard || view.phaseState.phase === Phase.Site) {
    const mhOrSite = view.phaseState;
    if (mhOrSite.step !== 'select-company') {
      const resourceCompanies = isSelfTurn ? view.self.companies : view.opponent.companies;
      const activeCompany = resourceCompanies[mhOrSite.activeCompanyIndex];
      if (activeCompany && company.id !== activeCompany.id) {
        isInactive = true;
      }
    }
  }

  block.className = isInactive ? 'company-block company-block--inactive' : 'company-block company-block--active';
  block.dataset.companyId = company.id as string;

  // Company name (omitted in single-company view)
  if (!options?.hideTitle) {
    const nameEl = document.createElement('div');
    nameEl.className = `company-name company-name--${owner}`;
    nameEl.textContent = getCompanyName(company, charMap, view, cardPool);
    block.appendChild(nameEl);

    // Moved badge
    if (company.moved) {
      const movedBadge = document.createElement('span');
      movedBadge.className = 'company-moved-badge';
      movedBadge.textContent = '\u2713'; // checkmark
      nameEl.appendChild(movedBadge);
    }

    // Remaining hazard-limit badge: shown on the currently active company's
    // block during play-hazards, so the value sits directly on the company
    // it applies to in the all-companies overview grid (the top-left
    // #opponent-hazard-limit chip is also visible there, but is not tied to
    // a particular block).
    if (view.phaseState.phase === Phase.MovementHazard && view.phaseState.step === 'play-hazards') {
      const resourceCompanies = isSelfTurn ? view.self.companies : view.opponent.companies;
      const activeCompany = resourceCompanies[view.phaseState.activeCompanyIndex];
      if (activeCompany && company.id === activeCompany.id) {
        const hazardLimit = getHazardLimitLabel(view, cardPool);
        if (hazardLimit !== null) {
          const hazardLimitBadge = document.createElement('span');
          hazardLimitBadge.className = 'company-hazard-limit-badge';
          hazardLimitBadge.textContent = `HL ${hazardLimit}`;
          nameEl.appendChild(hazardLimitBadge);
        }
      }
    }
  }

  // Cards row: site on the left, then characters
  const row = document.createElement('div');
  row.className = 'company-row';

  // Site area (leftmost)
  // During declare-agent-attack step, find agents threatening the active company's site
  let agentAttackActions: DeclareAgentAttackAction[] | undefined;
  if (view.phaseState.phase === Phase.Site && view.phaseState.step === 'declare-agent-attack' && options?.onAction) {
    const siteState = view.phaseState;
    const isSelfTurn = view.activePlayer !== null && view.activePlayer === view.self.id;
    const resourceCompanies = isSelfTurn ? view.self.companies : view.opponent.companies;
    const activeCompany = resourceCompanies[siteState.activeCompanyIndex];
    if (activeCompany && company.id === activeCompany.id) {
      agentAttackActions = viableActions(view.legalActions).filter(
        (a): a is DeclareAgentAttackAction => a.type === 'declare-agent-attack',
      );
    }
  }

  row.appendChild(renderSiteArea(company, view, cardPool, {
    hasLegalMovement: options?.hasLegalMovement,
    onAction: options?.onAction,
    grantedActions: options?.grantedActions,
    agentAttackActions,
    cardsInPlay: owner === 'self' ? view.self.cardsInPlay : view.opponent.cardsInPlay,
    renderedSiteInstances: options?.renderedSiteInstances,
    activeBadge: options?.singleView === true && !isInactive,
  }));

  // Characters — title character always rendered first (leftmost after site).
  // Followers are rendered nested under their controlling character, not as
  // separate columns, so collect follower IDs to skip in the main loop.
  //
  // Direct influence (controlledBy/followers) is independent of physical
  // company membership (CoE 2.II.2.2) — e.g. Seized by Terror (dm-88) can
  // split a follower off into its own company while it remains under its
  // controller's direct influence. Only nest a follower under its controller
  // here if it is still physically present in *this* company; otherwise it
  // renders as its own standalone column in its actual company, and nesting
  // it here too would show the same character in two companies at once.
  const companyCharacterIds = new Set(company.characters as readonly string[]);
  const followerIds = new Set<string>();
  for (const charInstId of company.characters) {
    const char = charMap[charInstId as string];
    if (!char) continue;
    for (const fId of char.followers) {
      if (companyCharacterIds.has(fId as string)) followerIds.add(fId as string);
    }
  }
  /** Restrict a character's followers to those physically present in this company. */
  const withPresentFollowers = (char: CharacterInPlay): CharacterInPlay =>
    char.followers.some(fId => !companyCharacterIds.has(fId as string))
      ? { ...char, followers: char.followers.filter(fId => companyCharacterIds.has(fId as string)) }
      : char;

  const titleChar = titleCharacterOf(company, charMap, cardPool);

  /** Build the influence click handler for a character, if applicable. */
  const buildInfluenceClick = (charInstId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    if (!options?.influenceActions || !options.onAction) return undefined;
    const onAction = options.onAction;
    const actions = options.influenceActions.get(charInstId as string);

    if (influenceMoveSourceId) {
      // Targeting mode: this character is a valid controller target
      const targetAction = viableActions(lastView!.legalActions).find(
        a => a.type === 'move-to-influence'
          && a.characterInstanceId === influenceMoveSourceId
          && a.controlledBy === charInstId,
      ) as MoveToInfluenceAction | undefined;
      if (targetAction) {
        return {
          cls: 'company-card--influence-target',
          handler: (e) => {
            e.stopPropagation();
            setInfluenceMoveSourceId(null);
            setTargetingInstruction(null);
            onAction(targetAction);
          },
        };
      }
      // Source character itself — clicking again deselects
      if (charInstId === influenceMoveSourceId) {
        return {
          cls: 'company-card--influence-selected',
          handler: (e) => {
            e.stopPropagation();
            setInfluenceMoveSourceId(null);
            setTargetingInstruction(null);
            rerender();
          },
        };
      }
      return undefined;
    }

    if (!actions || actions.length === 0) {
      // Only blocked moves: keep the character clickable (no glow) so the
      // action tooltip can show why each reassignment is not allowed.
      const blocked = options.blockedInfluenceActions?.get(charInstId as string);
      if (!blocked || blocked.length === 0) return undefined;
      return { cls: '', handler: (e) => { e.stopPropagation(); } };
    }

    // All actions are regress — still clickable but no glow
    const allRegress = actions.every(a => a.regress);
    const cls = allRegress ? '' : 'company-card--influence-source';

    if (actions.length === 1 && actions[0].controlledBy === 'general') {
      // Single option: move to GI — mark as available but don't auto-execute.
      // The tooltip (shown by buildCombinedClick) will let the user confirm.
      const action = actions[0];
      return {
        cls,
        handler: (e) => {
          e.stopPropagation();
          onAction(action);
        },
      };
    }

    // Multiple options (or to-DI): enter targeting mode
    return {
      cls,
      handler: (e) => {
        e.stopPropagation();
        setInfluenceMoveSourceId(charInstId);
        const sourceDefId = cachedInstanceLookup(charInstId);
        const sourceName = sourceDefId ? cardPool[sourceDefId as string]?.name : undefined;
        setTargetingInstruction(
          `Click a highlighted character to reassign ${sourceName ?? 'character'} influence`,
        );
        rerender();
      },
    };
  };

  /**
   * Card name of a character instance in this block (or, via the instance
   * lookup, any other visible card such as a carried item), for menu labels.
   */
  const characterName = (id: CardInstanceId): string => {
    const defId = charMap[id as string]?.definitionId ?? cachedInstanceLookup(id);
    return (defId && cardPool[defId as string]?.name) ?? (id as string);
  };

  /**
   * A selected hand/in-play card looking for a target takes priority over
   * everything else: `instId` — a top-level character, a follower, or an
   * attached ally (allies are treated as characters for "skill only" cards
   * per CoE rule 2.V.2.2, e.g. Stealth tapping a scout ally like Gollum) —
   * is clickable only when a viable action targets it with the selected
   * card. Shared by {@link buildCombinedClick} (characters/followers) and
   * {@link buildHazardClick} (allies/hazards) so both surfaces answer the
   * same "does the selected card target this instance?" question.
   */
  const buildTargetingModeClick = (instId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    for (const mode of CHARACTER_TARGETING_MODES) {
      const selected = mode.selected();
      if (!selected) continue;
      const matches = mode.find(viableActions(view.legalActions), selected, instId);
      if (matches.length === 0) return undefined;
      return {
        cls: 'company-card--influence-target',
        handler: (e) => {
          e.stopPropagation();
          // A single match fires immediately. Several (plain vs. leader-control
          // faction influence, e.g. Stone Trolls le-288) require a choice — show
          // a tooltip menu so the player can place the faction under the
          // Orc/Troll leader's control instead of always tapping the site.
          if (matches.length === 1) {
            mode.clear();
            options?.onAction?.(matches[0]);
            return;
          }
          showTooltipMenu(
            e.target as HTMLElement,
            matches.map(action => ({
              label: mode.label?.(action, characterName) ?? action.type,
              onClick: () => {
                mode.clear();
                options?.onAction?.(action);
              },
            })),
            { placement: 'auto' },
          );
        },
      };
    }
    return undefined;
  };

  /**
   * Discard-target short event: highlight and click the target card. Shared by
   * items and hazards since a discard-target short event can name either.
   */
  const buildDiscardTargetClick = (instId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    const selectedSE = getSelectedShortEvent();
    if (!selectedSE || !options?.onAction) return undefined;
    const seAction = viableActions(view.legalActions).find(
      (a): a is PlayShortEventAction => a.type === 'play-short-event'
        && a.cardInstanceId === selectedSE
        && a.discardTargetInstanceId === instId,
    );
    if (!seAction) return undefined;
    return {
      cls: 'company-card--influence-target',
      handler: (e) => {
        e.stopPropagation();
        clearShortEventSelection();
        options.onAction!(seAction);
      },
    };
  };

  /**
   * Build the item click handler for an item on a character, if applicable.
   *
   * An item can simultaneously be storable at the current site, transferable
   * to another character, AND carry its own granted action (e.g. Cram is both
   * transferable and grants untap-bearer / extra-region-movement) — all
   * options are merged into one menu so none is silently hidden behind another.
   */
  const buildItemClick = (itemInstId: CardInstanceId, charInstId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    const discardClick = buildDiscardTargetClick(itemInstId);
    if (discardClick) return discardClick;

    if (!options?.onAction) return undefined;
    const onAction = options.onAction;

    // Forced discard (e.g. Brigands, An Article Missing): a pending
    // resolution requires the defending player to pick one company item to
    // lose. While this is pending, it is the *only* legal action for the
    // player, so it always takes priority over any other item interaction.
    const forcedDiscardAction = options.discardItemFromCompanyActions?.get(itemInstId as string);
    if (forcedDiscardAction) {
      const itemDefId = cachedInstanceLookup(itemInstId);
      const itemName = itemDefId ? cardPool[itemDefId as string]?.name : undefined;
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          void showConfirm(`Discard ${itemName ?? 'this item'}?`).then(ok => {
            if (ok) onAction(forcedDiscardAction);
          });
        },
      };
    }

    if (transferItemSourceId) {
      // We're in targeting mode — clicking a character card is the target, not items
      // Items during targeting mode: the selected item gets a green highlight
      if (itemInstId === transferItemSourceId) {
        return {
          cls: 'company-card--transfer-selected',
          handler: (e) => {
            e.stopPropagation();
            setTransferItemSourceId(null);
            setTransferItemFromCharId(null);
            setTargetingInstruction(null);
            rerender();
          },
        };
      }
      return undefined;
    }

    // Not in targeting mode — gather the item's possible actions.
    const storeAction = options.storeItemActions?.get(itemInstId as string);
    const hasStore = !!storeAction && storeAction.characterId === charInstId;
    const transferActions = options.transferActions?.get(itemInstId as string) ?? [];
    const grantedActions = options.grantedActions?.get(itemInstId as string) ?? [];

    const resolution = resolveItemClick(grantedActions, hasStore ? storeAction : undefined, transferActions);
    if (resolution.kind === 'none') return undefined;

    const itemDefId = cachedInstanceLookup(itemInstId);
    const itemName = itemDefId ? cardPool[itemDefId as string]?.name : undefined;
    const resolveName = (id: CardInstanceId): string | undefined => {
      const defId = cachedInstanceLookup(id);
      return defId ? cardPool[defId as string]?.name : undefined;
    };

    /** Enter spatial targeting mode so the player picks a recipient character. */
    const enterTransferMode = (): void => {
      setTransferItemSourceId(itemInstId);
      setTransferItemFromCharId(charInstId);
      setTargetingInstruction(
        `Click a highlighted character to receive ${itemName ?? 'item'}`,
      );
      rerender();
    };

    // More than one option available — present a menu so the player explicitly
    // chooses instead of one option being forced or silently hidden.
    if (resolution.kind === 'menu') {
      const menuItems: TooltipMenuItem[] = [
        ...buildGrantedActionMenuItems(grantedActions, onAction, resolveName),
        ...(hasStore ? [{ label: 'Store at site', onClick: () => onAction(storeAction) }] : []),
        ...(transferActions.length > 0 ? [{ label: `Transfer ${itemName ?? 'item'}`, onClick: enterTransferMode }] : []),
      ];
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          showTooltipMenu(e.currentTarget as HTMLElement, menuItems, { placement: 'auto' });
        },
      };
    }

    // Only a granted action is available — commit it directly, unless its
    // cost discards the card itself: that loss can't be undone, so a
    // misclick (bug report 95b2e034703ec1d0: Secret Book as-131 discarded
    // instantly by one accidental click) needs a confirmation first.
    if (resolution.kind === 'granted') {
      const action = resolution.action;
      const needsConfirm = isSelfDiscardGrantedAction(action, cardPool);
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          if (!needsConfirm) {
            onAction(action);
            return;
          }
          const actionLabel = GRANTED_ACTION_LABELS[action.actionId] ?? action.actionId;
          void showConfirm(`Discard ${itemName ?? 'this card'} (${actionLabel})?`).then(ok => {
            if (ok) onAction(action);
          });
        },
      };
    }

    // Only storing is available — a misclick would remove the item from play
    // for the rest of the game with no way to undo it, so confirm first
    // (bug report e05a8c55854c7e12: store-item fired instantly on click).
    if (resolution.kind === 'store') {
      const action = resolution.action;
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          void showConfirm(`Store ${itemName ?? 'this item'} at this site?`).then(ok => {
            if (ok) onAction(action);
          });
        },
      };
    }

    // Only transferring is available — always enter targeting mode, even with a
    // single target, so the player confirms explicitly.
    const allRegress = transferActions.every(a => a.regress);
    const cls = allRegress ? '' : 'company-card--transfer-source';
    return {
      cls,
      handler: (e) => {
        e.stopPropagation();
        enterTransferMode();
      },
    };
  };

  /** Build click handler for cards with granted actions (hazards, or bearer-less in-play cards), or for allies eligible as a "skill only" card target (e.g. Stealth tapping a scout ally). */
  const buildHazardClick = (instId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    // Discard-target short events (The Cock Crows, Marvels Told, ...) name a
    // hazard's own instance id via `discardTargetInstanceId`, never via
    // `targetScoutInstanceId` — so this must be checked before
    // CHARACTER_TARGETING_MODES below. That check's short-event mode only
    // matches `targetScoutInstanceId`, so for a hazard (never a valid scout
    // target) it always resolves to zero matches and returns `undefined`,
    // shadowing the correct discard-target click and leaving the card
    // unhighlighted and unclickable (bug report 2fd37e5fc884babb: The Cock
    // Crows highlighted Balrog of Moria in cardsInPlay but not Lure of
    // Expedience attached to a character as a hazard).
    const discardClick = buildDiscardTargetClick(instId);
    if (discardClick) return discardClick;

    if (CHARACTER_TARGETING_MODES.some(mode => mode.selected())) {
      return buildTargetingModeClick(instId);
    }

    // Bill the Pony (tw-198): at end of turn the engine offers `run-home`
    // keyed by the ally's own instance id — discard him to replace the
    // company's site with the nearest haven. It is not an
    // `activate-granted-action`, so without this check the ally card had no
    // click affordance and the option was reachable only from the debug
    // action panel.
    const runHomeAction = viableActions(view.legalActions).find(
      (a): a is RunHomeAction => a.type === 'run-home' && a.allyInstanceId === instId,
    );
    const runHomeOnAction = options?.onAction;
    if (runHomeAction && runHomeOnAction) {
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          runHomeOnAction(runHomeAction);
        },
      };
    }

    if (!options?.onAction || !options.grantedActions) return undefined;
    const actions = options.grantedActions.get(instId as string);
    if (!actions || actions.length === 0) return undefined;
    const onAction = options.onAction;
    if (actions.length === 1) {
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          onAction(actions[0]);
        },
      };
    }
    return {
      cls: 'company-card--transfer-source',
      handler: (e) => {
        e.stopPropagation();
        const anchor = e.currentTarget as HTMLElement;
        showGrantedActionTooltip(anchor, actions, onAction);
      },
    };
  };

  /** Build the character click handler for transfer targeting, if applicable. */
  const buildTransferTargetClick = (charInstId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    if (!transferItemSourceId || !transferItemFromCharId || !options?.onAction) return undefined;
    const onAction = options.onAction;

    // Find the transfer action for this target character
    const targetAction = viableActions(lastView!.legalActions).find(
      a => a.type === 'transfer-item'
        && a.itemInstanceId === transferItemSourceId
        && a.fromCharacterId === transferItemFromCharId
        && a.toCharacterId === charInstId,
    ) as TransferItemAction | undefined;

    if (targetAction) {
      return {
        cls: 'company-card--transfer-target',
        handler: (e) => {
          e.stopPropagation();
          setTransferItemSourceId(null);
          setTransferItemFromCharId(null);
          setTargetingInstruction(null);
          onAction(targetAction);
        },
      };
    }
    return undefined;
  };

  /** Build click handler for split/move-company actions on a character. */
  const buildCompanyMoveClick = (charInstId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    if (!options?.onAction) return undefined;

    // In company-move targeting mode, this character is the source — clicking deselects
    if (companyMoveSourceId === charInstId) {
      return {
        cls: 'company-card--influence-selected',
        handler: (e) => {
          e.stopPropagation();
          setCompanyMoveSourceId(null);
          setCompanyMoveSourceCompanyId(null);
          setTargetingInstruction(null);
          rerender();
        },
      };
    }

    const splitAction = options.splitActions?.get(charInstId as string);
    const moveActions = options.moveToCompanyActions?.get(charInstId as string);
    if (!splitAction && (!moveActions || moveActions.length === 0)) return undefined;

    const allRegress = [
      ...(splitAction ? [splitAction] : []),
      ...(moveActions ?? []),
    ].every(a => 'regress' in a && a.regress);
    const cls = allRegress ? '' : 'company-card--influence-source';

    // Always show tooltip menu for character actions
    return {
      cls,
      handler: (e) => {
        e.stopPropagation();
        showCharacterActionTooltip(e.target as HTMLElement, charInstId, cardPool, {
          ...options,
          companyId: company.id,
        });
      },
    };
  };

  /** Check if a character is the title character of this company. */
  const isTitleChar = (charInstId: CardInstanceId): boolean =>
    titleChar !== undefined && titleChar.instanceId === charInstId;

  /** Get merge actions for this company if the character is the title character. */
  const getMergeActionsForChar = (charInstId: CardInstanceId): MergeCompaniesAction[] | undefined => {
    if (!isTitleChar(charInstId)) return undefined;
    const acts = options?.mergeActions?.get(company.id as string);
    return acts && acts.length > 0 ? acts : undefined;
  };

  /** Combine all character click handlers into one: if one action type, take it; if multiple, show tooltip. */
  const buildCombinedClick = (charInstId: CardInstanceId): { cls: string; handler: (e: Event) => void } | undefined => {
    // A selected hand/in-play card looking for a character target takes
    // priority over everything else: the character is clickable only when a
    // viable action targets it with the selected card.
    if (CHARACTER_TARGETING_MODES.some(mode => mode.selected())) {
      return buildTargetingModeClick(charInstId);
    }

    // Opponent influence targeting: selected influencer deselects on re-click
    const selectedOppInfluencer = getSelectedInfluencerForOpponent();
    if (selectedOppInfluencer) {
      if (selectedOppInfluencer === charInstId) {
        return {
          cls: 'company-card--influence-selected',
          handler: (e) => {
            e.stopPropagation();
            clearOpponentInfluenceSelection();
            rerender();
          },
        };
      }
      // Other own characters are not clickable during opponent targeting
      return undefined;
    }

    // Transfer targeting takes priority when active
    if (transferItemSourceId) return buildTransferTargetClick(charInstId);

    // Company-move targeting: no character actions, just waiting for company click
    if (companyMoveSourceId) {
      // Source character deselects on click
      if (companyMoveSourceId === charInstId) return buildCompanyMoveClick(charInstId);
      return undefined;
    }

    // Merge targeting: no character actions, just waiting for company click
    if (mergeSourceCompanyId) return undefined;

    // Influence targeting takes priority when active
    if (influenceMoveSourceId) return buildInfluenceClick(charInstId);

    // Gather all action types available for this character
    const influenceResult = buildInfluenceClick(charInstId);
    const companyResult = buildCompanyMoveClick(charInstId);
    const mergeActionsForChar = getMergeActionsForChar(charInstId);
    const sideboardIntents = options?.sideboardIntentActions?.get(charInstId as string);
    const hasSideboard = sideboardIntents && sideboardIntents.length > 0;
    const ccAction = options?.corruptionCheckActions?.get(charInstId as string);
    const ccSupportAction = options?.supportCorruptionCheckActions?.get(charInstId as string);
    const restoreAction = options?.restoreCharacterActions?.get(charInstId as string);
    const tapByEffectAction = options?.tapCharacterByEffectActions?.get(charInstId as string);
    const burglaryActionsForChar = options?.declareBurglaryActions?.get(charInstId as string) ?? [];
    const hasBurglary = burglaryActionsForChar.length > 0;
    const bearerAction = options?.selectCardBearerActions?.get(charInstId as string);
    const discardAction = options?.discardCharacterActions?.get(charInstId as string);
    // Grant-actions declared directly on the character card itself (e.g.
    // Gandalf's test-gold-ring, tw-156) are keyed by the character's own
    // instance ID, same as attached items/hazards are keyed by their own ID.
    const grantedActionsForChar = options?.grantedActions?.get(charInstId as string) ?? [];
    const hasGrantedActions = grantedActionsForChar.length > 0;

    // Check for opponent influence actions
    const oppInfluenceActions = viableActions(view.legalActions).filter(
      (a): a is OpponentInfluenceAttemptAction =>
        a.type === 'opponent-influence-attempt' && a.influencingCharacterId === charInstId,
    );
    const hasOppInfluence = oppInfluenceActions.length > 0;

    // Count how many action types are available
    const actionTypes = [influenceResult, companyResult, mergeActionsForChar, hasSideboard, ccAction, ccSupportAction, restoreAction, tapByEffectAction, hasBurglary, hasOppInfluence, bearerAction, hasGrantedActions, discardAction].filter(Boolean).length;

    if (actionTypes === 0) return undefined;

    // Determine if merge actions are all regressive
    const mergeAllRegress = mergeActionsForChar
      ? mergeActionsForChar.every(a => a.regress)
      : true;
    const mergeCls = mergeActionsForChar && !mergeAllRegress ? 'company-card--influence-source' : '';

    // Multiple types — always show tooltip for disambiguation
    if (actionTypes > 1) {
      const cls = influenceResult?.cls || companyResult?.cls || mergeCls
        || (hasSideboard ? 'company-card--influence-source' : '')
        || (ccAction ? 'company-card--influence-source' : '')
        || (hasBurglary ? 'company-card--influence-source' : '')
        || (hasGrantedActions ? 'company-card--transfer-source' : '');
      return {
        cls,
        handler: (e) => {
          e.stopPropagation();
          showCharacterActionTooltip(e.target as HTMLElement, charInstId, cardPool, {
            ...options!,
            companyId: company.id,
          });
        },
      };
    }

    // Single type: opponent influence — enter targeting mode to select opponent's card
    if (hasOppInfluence) {
      const charDefId = cachedInstanceLookup(charInstId);
      const charName = charDefId ? cardPool[charDefId as string]?.name : undefined;
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          setSelectedInfluencerForOpponent(charInstId);
          setTargetingInstruction(
            `Click an opponent's card to attempt influence with ${charName ?? 'character'}`,
          );
          // Switch to all-companies view so opponent cards are visible
          switchToAllCompanies();
          rerender();
        },
      };
    }

    // Single type: merge only — enter merge flow directly
    if (mergeActionsForChar) {
      return {
        cls: mergeCls,
        handler: (e) => {
          e.stopPropagation();
          if (mergeActionsForChar.length === 1) {
            options!.onAction!(mergeActionsForChar[0]);
          } else {
            setMergeSourceCompanyId(company.id);
            setTargetingInstruction('Click a company to join into');
            switchToAllCompanies();
            rerender();
          }
        },
      };
    }

    // Single type: sideboard access — if only one intent, execute directly; otherwise show tooltip
    if (hasSideboard) {
      if (sideboardIntents.length === 1) {
        return {
          cls: 'company-card--influence-source',
          handler: (e) => {
            e.stopPropagation();
            options!.onAction!(sideboardIntents[0]);
          },
        };
      }
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          showCharacterActionTooltip(e.target as HTMLElement, charInstId, cardPool, {
            ...options!,
            companyId: company.id,
          });
        },
      };
    }

    // Single type: corruption check — execute directly
    if (ccAction) {
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          options!.onAction!(ccAction);
        },
      };
    }

    // Single type: corruption check support — tap to support
    if (ccSupportAction) {
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          options!.onAction!(ccSupportAction);
        },
      };
    }

    // Single type: restore-character-by-effect (Hall of Fire) — tap to untap/heal
    if (restoreAction) {
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          options!.onAction!(restoreAction);
        },
      };
    }

    // Single type: tap-character-by-effect (Tolfalas, Himring, Stench of
    // Mordor) — tap to satisfy the mandatory reveal-tap
    if (tapByEffectAction) {
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          options!.onAction!(tapByEffectAction);
        },
      };
    }

    // Single type: declare-burglary (Burglary, td-103) — tap character and site
    // to attempt burglary in lieu of facing automatic-attacks. Always show the
    // confirmation menu rather than firing on the bare click, even when only
    // one card/character combination exists: declining the automatic-attack
    // is an optional, consequential choice, and the character's portrait is
    // otherwise inert during this step, so an ordinary "click my character"
    // gesture (e.g. to line them up to face the attack normally) must not
    // silently commit to burglary instead. Bug report 7ad0fe0eb17bfee2 (game
    // mu7ik4td-ewl6us, seq 773): "I decided to take the auto att by Pallando.
    // But the burglary auto inserted itself."
    if (hasBurglary) {
      return {
        cls: 'company-card--influence-source',
        handler: (e) => {
          e.stopPropagation();
          showCharacterActionTooltip(e.target as HTMLElement, charInstId, cardPool, {
            ...options!,
            companyId: company.id,
          });
        },
      };
    }

    // Single type: select-card-bearer — tap character to bear the permanent event
    if (bearerAction) {
      return {
        cls: 'company-card--influence-target',
        handler: (e) => {
          e.stopPropagation();
          options!.onAction!(bearerAction);
        },
      };
    }

    // Single type: granted action(s) declared on the character card itself —
    // commit directly if there's only one target, otherwise show a menu
    // (mirrors buildHazardClick's handling of attached-card grant-actions).
    if (hasGrantedActions) {
      const onAction = options!.onAction!;
      if (grantedActionsForChar.length === 1) {
        const onlyAction = grantedActionsForChar[0];
        return {
          cls: 'company-card--transfer-source',
          handler: (e) => {
            e.stopPropagation();
            onAction(onlyAction);
          },
        };
      }
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          showGrantedActionTooltip(e.currentTarget as HTMLElement, grantedActionsForChar, onAction, undefined, ownCompanyNameResolver(view, cardPool));
        },
      };
    }

    // Single type: discard character (rule 3.22) — irreversible, so confirm first
    // (same guard as store-item/self-discard granted actions above).
    if (discardAction) {
      const charDefId = cachedInstanceLookup(charInstId);
      const charName = charDefId ? cardPool[charDefId as string]?.name : undefined;
      return {
        cls: 'company-card--transfer-source',
        handler: (e) => {
          e.stopPropagation();
          void showConfirm(`Discard ${charName ?? 'this character'}?`).then(ok => {
            if (ok) options!.onAction!(discardAction);
          });
        },
      };
    }

    // Single type: company-move only
    if (companyResult && !influenceResult) return companyResult;

    // Single type: influence only — show tooltip so the user confirms
    if (influenceResult && !companyResult) {
      return {
        cls: influenceResult.cls,
        handler: (e) => {
          e.stopPropagation();
          showCharacterActionTooltip(e.target as HTMLElement, charInstId, cardPool, {
            ...options!,
            companyId: company.id,
          });
        },
      };
    }

    return influenceResult ?? companyResult;
  };

  // Definitions of every card in play, either player's: an `in-play-item-modifier`
  // (Scorba at Home td-65, Itangast at Home td-38, Rumor of the One le-224)
  // raises the corruption points of matching items regardless of who played it,
  // so the item CP badges must take both sides into account. A modifier may also
  // spare some players (Bane of the Ithil-stone tw-13 skips minion players), so
  // the badges also need the alignment of this company's controlling player.
  const inPlayDefs = inPlayCardDefs(view, cardPool);
  const storedDefs = storedCardDefs(view, cardPool);
  const bearerAlignment = owner === 'self' ? view.self.alignment : view.opponent.alignment;

  // Character-attached permanent/short events (CardInPlay.attachedTo — e.g. a
  // corruption card, or Flee from Strike once it stays in play on the fleeing
  // character) render inline with their bearer, alongside items/allies/
  // hazards, instead of the flat cards-in-play row (see renderCardsInPlayRow).
  // Either player's card may be bound here (a hazard corruption card targets
  // the opponent's character), so both players' cardsInPlay are consulted,
  // mirroring the company-attachments strip below.
  const attachedEventCandidates: readonly CardInPlay[] = [...view.self.cardsInPlay, ...view.opponent.cardsInPlay];
  const renderAttachedEvent = (card: CardInPlay): HTMLElement | null =>
    renderInPlayCardImage(card, view, cardPool, options?.onAction);

  if (titleChar) {
    row.appendChild(renderCharacterColumn(withPresentFollowers(titleChar), cardPool, true, charMap, buildCombinedClick(titleChar.instanceId), buildCombinedClick, buildItemClick, buildHazardClick, inPlayDefs, bearerAlignment, attachedEventCandidates, renderAttachedEvent, storedDefs));
  }
  for (const charInstId of company.characters) {
    if (followerIds.has(charInstId as string)) continue;
    const char = charMap[charInstId as string];
    if (!char) continue;
    if (titleChar && char.instanceId === titleChar.instanceId) continue;
    row.appendChild(renderCharacterColumn(withPresentFollowers(char), cardPool, false, charMap, buildCombinedClick(charInstId), buildCombinedClick, buildItemClick, buildHazardClick, inPlayDefs, bearerAlignment, attachedEventCandidates, renderAttachedEvent, storedDefs));
  }

  // Company-targeting permanent events bound to this company (e.g. Fellowship,
  // Going Ever Under Dark) render inside the company block — they sit with the
  // company on the physical table, not in the flat cards-in-play row (which
  // excludes them; see renderCardsInPlayRow). Either player's card may be
  // bound here (hazard permanents target the opponent's companies), so both
  // players' cardsInPlay are consulted.
  const companyBound = [
    ...cardsAttachedToCompany(view.self.cardsInPlay, company.id),
    ...cardsAttachedToCompany(view.opponent.cardsInPlay, company.id),
  ];
  if (companyBound.length > 0) {
    const strip = document.createElement('div');
    strip.className = 'company-attachments';
    for (const card of companyBound) {
      const img = renderInPlayCardImage(card, view, cardPool, options?.onAction);
      if (!img) continue;
      img.classList.add('company-card--company-attachment');
      strip.appendChild(img);
    }
    if (strip.childElementCount > 0) row.appendChild(strip);
  }

  block.appendChild(row);

  return block;
}

/**
 * Render a dummy company block for a site from the site deck where
 * no company exists yet. Shows the site card with an "empty company" label.
 */
export function renderDummyCompanyBlock(
  siteInstanceId: CardInstanceId,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): HTMLElement {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const block = document.createElement('div');
  block.className = 'company-block';

  const siteDefId = cachedInstanceLookup(siteInstanceId);
  const siteDef = siteDefId ? cardPool[siteDefId as string] : undefined;
  const siteName = siteDef?.name ?? 'Unknown site';

  // Company name
  const nameEl = document.createElement('div');
  nameEl.className = 'company-name company-name--self';
  nameEl.textContent = `New company at ${siteName}`;
  block.appendChild(nameEl);

  // Cards row: just the site card
  const row = document.createElement('div');
  row.className = 'company-row';

  if (siteDef) {
    const area = document.createElement('div');
    area.className = 'company-site-area';
    const imgPath = cardImageProxyPath(siteDef);
    if (imgPath) {
      area.appendChild(createCardImage(siteDefId as string, siteDef, imgPath, 'company-card company-card--site', siteInstanceId as string));
    }
    row.appendChild(area);
  }
  block.appendChild(row);

  return block;
}

/**
 * Render the cards-in-play row for both players.
 * Shows permanent resources, factions, and other general cards on the table.
 * Positioned at the top of the board above the company overview.
 */
/**
 * Find a viable hazard-limit-swap activation (Power Built by Waiting as-34)
 * for the given card-in-play instance.
 *
 * The hazard player may `tap-hazard-card-for-limit` (tap the card for
 * +hazard limit) or, once it is tapped, `pay-hazard-limit-to-untap-card`
 * (spend hazard limit to untap it). Both actions reference the card by
 * `cardInstanceId`; this returns whichever is currently viable, or `null`.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render.
 */
export function findCardsInPlayTapAction(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): GameAction | null {
  return actionsOfTypeFor(
    actions,
    ['tap-hazard-card-for-limit', 'pay-hazard-limit-to-untap-card'] as const,
    cardInstanceId,
  )[0] ?? null;
}

/**
 * Find a viable `discard-card-for-hazard-limit` activation for the given
 * card-in-play instance (the Dragon "At Home" permanent events, e.g. Daelomin
 * at Home td-11).
 *
 * During the opponent's movement/hazard phase the hazard player may discard the
 * card from play — not against the hazard limit — to increase the hazard limit
 * against the active company. The action is fully specified (it targets the
 * active company), so the board can fire it immediately on click.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and the
 * behaviour can be regression-tested without a full DOM render.
 */
export function findDiscardForHazardLimitAction(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): GameAction | null {
  return actionsOfTypeFor(actions, 'discard-card-for-hazard-limit', cardInstanceId)[0] ?? null;
}

/**
 * Find the viable `activate-org-fetch` activation for the given card-in-play
 * instance (A Strident Spawn wh-61: "During your organization phase, you may
 * take one Half-orc character from your discard pile to your hand").
 *
 * The engine offers at most one such action per source card; firing it
 * enqueues the shared pick-one-or-pass fetch flow, so the board only needs to
 * dispatch the action itself. Without this the card had no board affordance
 * and the ability was only reachable from the debug action panel (bug
 * report d9f80cd5e5f57819).
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render.
 */
export function findOrgPhaseFetchAction(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): ActivateOrgFetchAction | null {
  return actionsOfTypeFor(actions, 'activate-org-fetch', cardInstanceId)[0] ?? null;
}

/**
 * Find the viable `tap-alt-permanent-event` activations for an in-play
 * dual-mode creature-permanent-event (Adûnaphel tw-2, Ûvatha tw-107).
 *
 * Tapping the card during the opponent's movement/hazard phase turns it into a
 * short-event. The engine emits one action per eligible target for a
 * `tap-character` on-tap effect (tw-2 — one per untapped character of either
 * player) or a single targetless action otherwise (tw-107). Returns all such
 * actions for the card so the renderer can decide between an immediate fire and
 * a two-step character-target selection.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and the
 * behaviour can be regression-tested without a full DOM render.
 */
export function findTapAltPermanentEventActions(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): TapAltPermanentEventAction[] {
  return actionsOfTypeFor(actions, 'tap-alt-permanent-event', cardInstanceId);
}

/**
 * Find the viable `sideboard-with-nazgul` activations for an in-play,
 * untapped Nazgûl permanent-event (CoE rule 2.IV.vii.5, e.g. Hoarmûrath of
 * Dír tw-44). Tapping and discarding the Nazgûl accesses the hazard player's
 * sideboard — the engine offers one action per destination ('discard',
 * always available; 'deck', only when the play deck is large enough).
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render.
 */
export function findSideboardWithNazgulActions(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): SideboardWithNazgulAction[] {
  return actionsOfTypeFor(actions, 'sideboard-with-nazgul', cardInstanceId);
}

/**
 * Board-menu label for a `sideboard-with-nazgul` activation. Names the Nazgûl
 * being given up and the destination, so the entry reads distinctly from the
 * Nazgûl's own "tap → becomes a short-event" ability in the same menu.
 *
 * Exported so the menu text can be regression-tested.
 */
export function sideboardWithNazgulMenuLabel(action: SideboardWithNazgulAction, nazgulName: string): string {
  return action.destination === 'deck'
    ? `Tap & discard ${nazgulName}: fetch 1 hazard to play deck`
    : `Tap & discard ${nazgulName}: fetch hazards to discard pile`;
}

/**
 * Start a `tap-alt-permanent-event` from a board click. A targetless tap
 * (Ûvatha tw-107) fires immediately; a tap that needs a character (Adûnaphel
 * tw-2) toggles the two-step character-targeting selection instead.
 *
 * @param instanceId - The in-play creature-permanent-event being tapped.
 * @param tapAltActions - Its viable tap actions (one per target character).
 * @param isSelected - Whether the card is already selected for targeting
 *   (a repeat click then cancels the selection).
 * @param onAction - Dispatches a chosen action.
 */
function beginTapAltPermanentEvent(
  instanceId: CardInstanceId,
  tapAltActions: readonly TapAltPermanentEventAction[],
  isSelected: boolean,
  onAction: (action: GameAction) => void,
): void {
  const withTarget = tapAltActions.filter(a => a.targetCharacterId);
  if (withTarget.length === 0) {
    // No character to choose (e.g. tw-107): fire the single action.
    clearTapAltPermanentEventSelection();
    onAction(tapAltActions[0]);
    return;
  }
  // Toggle the two-step character-targeting selection.
  setSelectedTapAltPermanentEvent(isSelected ? null : instanceId);
  setTargetingInstruction(isSelected ? null : 'Click a character to tap');
  rerender();
}

/**
 * Find the viable `activate-granted-action` activations granted by a bare
 * in-play card (a `cardsInPlay` entry with no bearer), e.g. The Lidless Eye
 * (le-203) / Sauron (ba-43) offering `sauron-sideboard-fetch` and
 * `sauron-peek-hand` during the controller's organization phase.
 *
 * Such a permanent has no activating character, so the engine self-references
 * the source instance in both `characterId` and `sourceCardId` and puts the
 * chosen card (a sideboard card to fetch, a hand card to discard) in
 * `targetCardId` — one action per candidate. Returns every activation whose
 * source is this card so the renderer can highlight it and offer the choice.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and the
 * behaviour can be regression-tested without a full DOM render.
 */
export function findInPlayGrantedActions(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): ActivateGrantedAction[] {
  return actionsOfTypeFor(actions, 'activate-granted-action', cardInstanceId, 'sourceCardId');
}

/**
 * Find the viable `pay-event-maintenance` actions for the in-play event
 * `cardInstanceId` is the upkeep source of (Thrice Outnumbered le-142,
 * Balance Between Powers dm-118). One action per way to resolve the current
 * stage — give the card up, decline to bid, or discard one of the actor's
 * matching hand cards — all keyed to the same `sourceInstanceId`.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render.
 */
export function findEventMaintenanceActions(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): PayEventMaintenanceAction[] {
  return actionsOfTypeFor(actions, 'pay-event-maintenance', cardInstanceId, 'sourceInstanceId');
}

/**
 * Build the tooltip menu label for one `pay-event-maintenance` action.
 * `discard-self` and `decline` both name the source event itself (`sourceName`);
 * `discard-from-hand` names whichever hand card that specific action pays
 * with, resolved through the cached instance lookup.
 */
export function eventMaintenanceActionLabel(
  action: PayEventMaintenanceAction,
  sourceName: string,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  if (action.paymentType === 'discard-self') return `Discard ${sourceName}`;
  if (action.paymentType === 'decline') return 'Decline';
  const handDefId = getCachedInstanceLookup()(action.cardInstanceId);
  const handName = handDefId ? cardPool[handDefId as string]?.name : undefined;
  return `Discard ${handName ?? 'card'} from hand`;
}

/** A Summons from Long Sleep (as-39) slot action: reserve or play the reserved creature. */
export type SummonsFromLongSleepAction = Extract<GameAction, { type: 'reserve-creature' | 'play-reserved-creature' }>;

/**
 * Find the viable Summons from Long Sleep (as-39) slot actions for the given
 * card-in-play instance: one `reserve-creature` per Dragon/Drake in hand (slot
 * empty) and the `play-reserved-creature` variants (one per keying match) once
 * a creature is reserved. Both reference the in-play card through
 * `sourceCardInstanceId`.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render. Without
 * this neither action had any UI affordance — the card could be played but
 * never used (bug report 1d452f3f0db6495d).
 */
export function findSummonsFromLongSleepActions(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
): SummonsFromLongSleepAction[] {
  return actionsOfTypeFor(
    actions,
    ['reserve-creature', 'play-reserved-creature'] as const,
    cardInstanceId,
    'sourceCardInstanceId',
  );
}

/**
 * Build the tooltip menu label for one Summons from Long Sleep slot action.
 * `reserve-creature` names the hand creature (resolved through `defIdOf`);
 * `play-reserved-creature` names the keying when the engine offers several.
 */
export function summonsFromLongSleepActionLabel(
  action: SummonsFromLongSleepAction,
  cardPool: Readonly<Record<string, CardDefinition>>,
  defIdOf: (id: CardInstanceId) => CardDefinitionId | undefined,
): string {
  if (action.type === 'reserve-creature') {
    const defId = defIdOf(action.cardInstanceId);
    const name = defId ? cardPool[defId as string]?.name : undefined;
    return `Reserve ${name ?? 'creature'}`;
  }
  return action.keyedBy
    ? `Play reserved creature (keyed by ${action.keyedBy.method}: ${action.keyedBy.value})`
    : 'Play reserved creature';
}

/**
 * Resolve the `tap-alt-permanent-event` action that taps `targetCharacterId`
 * using the already-selected in-play permanent-event `cardInstanceId`, or
 * `null` if no such target is offered. Backs the second click of the two-step
 * targeting flow (e.g. Adûnaphel tw-2 tapping any one character).
 */
export function findTapAltPermanentEventTarget(
  actions: readonly GameAction[],
  cardInstanceId: CardInstanceId,
  targetCharacterId: CardInstanceId,
): TapAltPermanentEventAction | null {
  return (
    findTapAltPermanentEventActions(actions, cardInstanceId).find(
      a => a.targetCharacterId === targetCharacterId,
    ) ?? null
  );
}

/**
 * Find the viable `opponent-influence-attempt` actions by `selectedInfluencer`
 * that target this in-play card (a `cardsInPlay` entry with no bearer — most
 * commonly a faction, the only kind of card an opponent-influence attempt can
 * target that never sits inside a company block).
 *
 * Character/ally/item targets live inside a rendered company block and are
 * wired by `addOpponentInfluenceTargets` on that block; a bare `cardsInPlay`
 * permanent has no such block, so the flat cards-in-play row needs its own
 * lookup to make it a valid second click of the targeting flow.
 *
 * Exported so the cards-in-play renderer can wire a board click handler and
 * the behaviour can be regression-tested without a full DOM render.
 */
export function findOpponentInfluenceTargetActions(
  actions: readonly GameAction[],
  selectedInfluencer: CardInstanceId,
  targetInstanceId: CardInstanceId,
): OpponentInfluenceAttemptAction[] {
  return actionsOfTypeFor(actions, 'opponent-influence-attempt', selectedInfluencer, 'influencingCharacterId')
    .filter(a => a.targetInstanceId === targetInstanceId);
}

/**
 * Render a single in-play permanent (a `cardsInPlay` entry) as a board card
 * image with its interactive affordances wired: short-event discard-target
 * highlighting, opponent-influence targeting, dual-mode creature-permanent
 * tap, hazard-limit tap/untap, and discard-for-hazard-limit. Shared by the
 * flat cards-in-play row and the per-company attachments strip so a
 * company-bound permanent keeps the same click behaviour wherever it renders.
 *
 * When the card carries `attachedToSite` (e.g. *No Strangers at this Time*
 * as-51), the returned element is wrapped in a `.company-card-wrapper` with a
 * `.company-card-site-badge` naming the bound site, so a card that has fallen
 * into the flat cards-in-play row (its site no longer occupied by a company —
 * see `renderCardsInPlayRow`) still shows which site it belongs to. Cards
 * rendered inside a company block are bound by `companyId`, not
 * `attachedToSite`, so this only fires in practice from the flat-row call
 * site — computed here anyway to keep the logic in one place. The
 * site-attachments strip in `renderSiteArea` (company-site.ts) renders the
 * same cards directly beneath their bound site, so the badge would be
 * redundant there — that call site passes `showSiteBadge: false` to suppress
 * it while still picking up every click affordance this function wires up.
 *
 * Returns `null` when the card image cannot be created.
 */
export function renderInPlayCardImage(
  card: { readonly instanceId: CardInstanceId; readonly definitionId: CardDefinitionId; readonly status?: string; readonly attachedToSite?: CardDefinitionId; readonly attachedTo?: CardInstanceId },
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onAction?: (action: GameAction) => void,
  options?: { readonly showSiteBadge?: boolean },
): HTMLElement | null {
  const img = createCardImageFromDefId(card.definitionId, cardPool, 'company-card', card.instanceId as string);
  if (!img) return null;
  if (card.status === CardStatus.Tapped) img.classList.add('company-card--tapped');
  const selectedSE = getSelectedShortEvent();
  // Highlight as discard target when a short event with discardTargetInstanceId is selected
  if (selectedSE && onAction) {
    const seAction = viableActions(view.legalActions).find(
      (a): a is PlayShortEventAction => a.type === 'play-short-event'
        && a.cardInstanceId === selectedSE
        && a.discardTargetInstanceId === card.instanceId,
    );
    if (seAction) {
      img.classList.add('company-card--influence-target');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        clearShortEventSelection();
        onAction(seAction);
      });
    }
  }
  else if (onAction && getSelectedInfluencerForOpponent()) {
    const selectedInfluencer = getSelectedInfluencerForOpponent()!;
    const oppInfluenceActions = findOpponentInfluenceTargetActions(
      viableActions(view.legalActions), selectedInfluencer, card.instanceId,
    );
    if (oppInfluenceActions.length > 0) {
      img.classList.add('company-card--influence-target');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (oppInfluenceActions.length === 1) {
          clearOpponentInfluenceSelection();
          onAction(oppInfluenceActions[0]);
        } else {
          showOpponentInfluenceMenu(e, oppInfluenceActions, onAction);
        }
      });
    }
  }
  else if (onAction && getSelectedPermanentEventForLongEventTarget()) {
    // Long-event-targeting permanent event selected from hand (Echo of All
    // Joy td-110): highlight own in-play resource long-events this specific
    // action can attach to, and dispatch on click. Without this the player
    // had no way to pick which long-event a second protector attached to —
    // it silently bound to whichever instance the engine listed first (bug
    // e1b9f49abb624834).
    const selectedHandCard = getSelectedPermanentEventForLongEventTarget()!;
    const targetAction = viableActions(view.legalActions).find(
      (a): a is PlayPermanentEventAction => a.type === 'play-permanent-event'
        && a.cardInstanceId === selectedHandCard
        && permanentEventCardTargetId(a) === card.instanceId,
    );
    if (targetAction) {
      img.classList.add('company-card--influence-target');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        clearPermanentEventLongEventTargetSelection();
        onAction(targetAction);
      });
    }
  }
  else if (onAction) {
    // Dual-mode creature-permanent-events (Adûnaphel tw-2, Ûvatha tw-107):
    // clicking the in-play card taps it ("becomes a short-event"). For a
    // tap-character on-tap effect (tw-2) the tap needs a target character, so
    // clicking selects the card and highlights eligible characters for a
    // second click; otherwise (tw-107, whose follow-up is a pending flow) the
    // single action fires immediately. Without this the only way to tap was
    // the debug action panel — the card was untappable from the board.
    const tapAltActions = findTapAltPermanentEventActions(viableActions(view.legalActions), card.instanceId);
    // Power Built by Waiting (as-34) and similar hazard-limit-swap permanents:
    // clicking the card-in-play taps it for +hazard limit, or (when tapped)
    // spends hazard limit to untap it. Without this the only way to activate
    // the card was the debug action panel — it was invisible on the board.
    const tapAction = findCardsInPlayTapAction(viableActions(view.legalActions), card.instanceId);
    // Dragon "At Home" permanents (Daelomin at Home td-11): clicking the
    // in-play card discards it for +hazard limit against the active company.
    // Without this the only way to trigger the discard was the debug action
    // panel — the card had no board affordance.
    const discardForLimitAction = findDiscardForHazardLimitAction(viableActions(view.legalActions), card.instanceId);
    // Org-phase fetch permanents (A Strident Spawn wh-61): clicking the
    // in-play card fires the once-per-turn discard-pile-to-hand fetch. Without
    // this the card had no board affordance and the ability was only
    // reachable from the debug action panel.
    const orgFetchAction = findOrgPhaseFetchAction(viableActions(view.legalActions), card.instanceId);
    // Bearer-less granted actions (The Lidless Eye le-203 / Sauron ba-43:
    // sideboard-fetch and peek-opponent's-hand): the permanent itself is the
    // source, so clicking it opens the ability menu. Without this the card was
    // never highlighted and the ability was only reachable from the debug
    // action panel.
    const grantedActions = findInPlayGrantedActions(viableActions(view.legalActions), card.instanceId);
    // Event-maintenance upkeep (Thrice Outnumbered le-142, Balance Between
    // Powers dm-118): clicking the maintained permanent offers every way to
    // resolve the current stage — give it up, decline to bid, or discard a
    // matching hand card. Without this the player had no affordance at all:
    // the pass button's whitelist doesn't cover `pay-event-maintenance`
    // either, so the game looked frozen (bug fc2f6484500c88f1).
    const maintenanceActions = findEventMaintenanceActions(viableActions(view.legalActions), card.instanceId);
    // Sideboarding with a Nazgûl (rule 2.IV.vii.5, Hoarmûrath of Dír tw-44):
    // clicking the in-play, untapped Nazgûl permanent-event taps and discards
    // it to access the hazard sideboard — the hazard-side analogue of tapping
    // an avatar to access the resource sideboard. Without this the card had
    // no board affordance and the ability was only reachable from the debug
    // action panel (bug report d758b623d2af1fb2).
    const sideboardWithNazgulActs = findSideboardWithNazgulActions(viableActions(view.legalActions), card.instanceId);
    // Summons from Long Sleep (as-39): clicking the in-play card reserves a
    // Dragon/Drake from hand into its slot or plays the reserved creature.
    // Without this neither action had a board affordance (bug report
    // 1d452f3f0db6495d).
    const summonsActs = findSummonsFromLongSleepActions(viableActions(view.legalActions), card.instanceId);
    // Items stored under an Armory (dm-116): the engine offers them as
    // `play-hero-resource` with `fromSetAside: true`, but the item sits in
    // cardsInPlay rather than in hand, so without this the stored card had no
    // board affordance and could not be played (bug report 9742326039defd14).
    // A single bearer plays directly; several enter the ordinary two-step
    // resource-play character targeting.
    const setAsideItemActs = findSetAsideItemPlayActions(viableActions(view.legalActions), card.instanceId);
    if (setAsideItemActs.length > 0) {
      const isSelected = getSelectedResourceForPlay() === card.instanceId;
      img.classList.add('company-card--movable');
      if (isSelected) img.classList.add('company-card--influence-source');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (setAsideItemActs.length === 1) {
          clearResourcePlaySelection();
          onAction(setAsideItemActs[0]);
          return;
        }
        if (isSelected) {
          clearResourcePlaySelection();
        } else {
          setSelectedResourceForPlay(card.instanceId);
          const itemName = cardPool[card.definitionId as string]?.name ?? 'the item';
          setTargetingInstruction(`Click an untapped character to bear ${itemName}`);
        }
        rerender();
      });
    } else if (tapAltActions.length > 0 && sideboardWithNazgulActs.length > 0) {
      // A Nazgûl with both its own tap ability and sideboard access (rule
      // 2.IV.vii.5): the click must offer both, or the tap ability shadows
      // the fetch and the player can't pick which Nazgûl to discard.
      const isSelected = getSelectedTapAltPermanentEvent() === card.instanceId;
      img.classList.add('company-card--movable');
      if (isSelected) img.classList.add('company-card--influence-source');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isSelected) {
          // Second click on a card awaiting a tap target cancels the selection.
          clearTapAltPermanentEventSelection();
          rerender();
          return;
        }
        const nazgulName = cardPool[card.definitionId as string]?.name ?? 'Nazgûl';
        showTooltipMenu(
          img,
          [
            {
              label: `Tap ${nazgulName}: becomes a short-event`,
              onClick: () => beginTapAltPermanentEvent(card.instanceId, tapAltActions, false, onAction),
            },
            ...sideboardWithNazgulActs.map(action => ({
              label: sideboardWithNazgulMenuLabel(action, nazgulName),
              onClick: () => onAction(action),
            })),
          ],
          { placement: 'auto' },
        );
      });
    } else if (tapAltActions.length > 0) {
      const isSelected = getSelectedTapAltPermanentEvent() === card.instanceId;
      img.classList.add('company-card--movable');
      if (isSelected) img.classList.add('company-card--influence-source');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        beginTapAltPermanentEvent(card.instanceId, tapAltActions, isSelected, onAction);
      });
    } else if (tapAction) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        onAction(tapAction);
      });
    } else if (discardForLimitAction) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        onAction(discardForLimitAction);
      });
    } else if (orgFetchAction) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        onAction(orgFetchAction);
      });
    } else if (grantedActions.length > 0) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        showInPlayGrantedActionMenu(img, grantedActions, cardPool, onAction);
      });
    } else if (maintenanceActions.length > 0) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (maintenanceActions.length === 1) {
          onAction(maintenanceActions[0]);
          return;
        }
        const sourceName = cardPool[card.definitionId as string]?.name ?? 'the card';
        showTooltipMenu(
          img,
          maintenanceActions.map(action => ({
            label: eventMaintenanceActionLabel(action, sourceName, cardPool),
            onClick: () => onAction(action),
          })),
          { placement: 'auto' },
        );
      });
    } else if (sideboardWithNazgulActs.length > 0) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sideboardWithNazgulActs.length === 1) {
          onAction(sideboardWithNazgulActs[0]);
          return;
        }
        const nazgulName = cardPool[card.definitionId as string]?.name ?? 'Nazgûl';
        showTooltipMenu(
          img,
          sideboardWithNazgulActs.map(action => ({
            label: sideboardWithNazgulMenuLabel(action, nazgulName),
            onClick: () => onAction(action),
          })),
          { placement: 'auto' },
        );
      });
    } else if (summonsActs.length > 0) {
      img.classList.add('company-card--movable');
      img.addEventListener('click', (e) => {
        e.stopPropagation();
        if (summonsActs.length === 1) {
          onAction(summonsActs[0]);
          return;
        }
        const defIdOf = getCachedInstanceLookup();
        showTooltipMenu(
          img,
          summonsActs.map(action => ({
            label: summonsFromLongSleepActionLabel(action, cardPool, defIdOf),
            onClick: () => onAction(action),
          })),
          { placement: 'auto' },
        );
      });
    }
  }

  if (card.attachedToSite && options?.showSiteBadge !== false) {
    const siteName = cardPool[card.attachedToSite as string]?.name;
    if (siteName) {
      img.dataset.attachedSiteName = siteName;
      return wrapWithBadge(img, siteName);
    }
  }

  // A permanent event placed on a faction (Trouble on All Borders as-40)
  // stays in the flat cards-in-play row — the faction is not a character —
  // so name the faction it sits on, as the site badge does for a siege.
  const factionName = attachedFactionName(card.attachedTo, cardPool);
  if (factionName) {
    img.dataset.attachedFactionName = factionName;
    return wrapWithBadge(img, factionName);
  }

  return img;
}

/** Wrap an in-play card image with a caption badge beneath it. */
function wrapWithBadge(img: HTMLElement, text: string): HTMLElement {
  const wrapper = document.createElement('div');
  wrapper.className = 'company-card-wrapper';
  wrapper.appendChild(img);
  const badge = document.createElement('div');
  badge.className = 'company-card-site-badge';
  badge.textContent = text;
  badge.title = text;
  wrapper.appendChild(badge);
  return wrapper;
}

/**
 * Name of the faction a card in play is attached to (`CardInPlay.attachedTo`),
 * or `undefined` when it is not attached or attached to a non-faction.
 */
export function attachedFactionName(
  attachedTo: CardInstanceId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string | undefined {
  if (!attachedTo) return undefined;
  const defId = getCachedInstanceLookup()(attachedTo);
  const def = defId ? cardPool[defId as string] : undefined;
  if (!def || !def.cardType.endsWith('-faction')) return undefined;
  return def.name;
}

export function renderCardsInPlayRow(
  container: HTMLElement,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onAction?: (action: GameAction) => void,
): void {
  // Cards bound to a site occupied by one of a player's companies are rendered
  // beneath that site (see renderSiteArea), and cards bound to a rendered
  // company are shown inside that company's block (see renderCompanyBlock),
  // so drop both from the flat row to avoid showing them twice. Bound cards
  // whose site/company is not on the board stay here.
  const cachedInstanceLookup = getCachedInstanceLookup();
  const presentSiteDefIds = (companies: readonly (Company | OpponentCompanyView)[]): Set<string> => {
    const ids = new Set<string>();
    for (const c of companies) {
      if (!c.currentSite) continue;
      const defId = cachedInstanceLookup(c.currentSite.instanceId);
      if (defId) ids.add(defId as string);
    }
    return ids;
  };
  const selfPresent = presentSiteDefIds(view.self.companies);
  const oppPresent = presentSiteDefIds(view.opponent.companies);
  const presentCompanyIds = new Set<string>(
    [...view.self.companies, ...view.opponent.companies].map(c => c.id as string),
  );
  // Cards attached to a character (CardInPlay.attachedTo) render inline with
  // that character (see renderCompanyBlock) rather than in this flat row —
  // otherwise a corruption card or a short-event like Flee from Strike that
  // stays in play would show up as a detached card floating at the top of the
  // board instead of visibly tied to its bearer.
  const presentCharacterIds = new Set<string>([
    ...Object.keys(view.self.characters),
    ...Object.keys(view.opponent.characters),
  ]);
  const selfCards = view.self.cardsInPlay.filter(c =>
    !isAttachedToPresentSite(c, selfPresent) && !isAttachedToPresentCompany(c, presentCompanyIds)
    && !isAttachedToPresentCharacter(c, presentCharacterIds));
  const oppCards = view.opponent.cardsInPlay.filter(c =>
    !isAttachedToPresentSite(c, oppPresent) && !isAttachedToPresentCompany(c, presentCompanyIds)
    && !isAttachedToPresentCharacter(c, presentCharacterIds));
  if (selfCards.length === 0 && oppCards.length === 0) return;

  const row = document.createElement('div');
  row.className = 'cards-in-play-row';

  const renderGroup = (cards: readonly { instanceId: CardInstanceId; definitionId: CardDefinitionId; status?: string; attachedToSite?: CardDefinitionId; attachedTo?: CardInstanceId }[], className: string) => {
    if (cards.length === 0) return;
    const group = document.createElement('div');
    group.className = className;
    for (const card of cards) {
      const img = renderInPlayCardImage(card, view, cardPool, onAction);
      if (img) group.appendChild(img);
    }
    row.appendChild(group);
  };

  renderGroup(selfCards, 'cards-in-play-group');
  renderGroup(oppCards, 'cards-in-play-group');
  // Shrink the row so every card stays on screen (see cardsInPlayRowScale).
  const cardCount = selfCards.length + oppCards.length;
  const groupCount = (selfCards.length > 0 ? 1 : 0) + (oppCards.length > 0 ? 1 : 0);
  const win = (globalThis as { window?: { innerWidth?: number; innerHeight?: number } }).window;
  row.style.setProperty('--company-scale', String(
    cardsInPlayRowScale(cardCount, groupCount, win?.innerWidth ?? 0, win?.innerHeight ?? 0),
  ));
  container.appendChild(row);
}

/** Default `--company-scale` of the flat cards-in-play row. */
const CARDS_IN_PLAY_ROW_MAX_SCALE = 0.6;
/** Smallest scale the row shrinks to (hover preview keeps tiny cards readable); past this the groups wrap. */
const CARDS_IN_PLAY_ROW_MIN_SCALE = 0.15;
/** Card image width / height (matches the 420/587 card aspect in style.css). */
const CARD_ASPECT = 420 / 587;
/** `--card-table-height` as a fraction of the viewport height (24vh). */
const CARD_TABLE_HEIGHT_VH = 0.24;
/** Root font size used to convert the row's rem paddings/gaps to px. */
const REM_PX = 16;

/**
 * Compute the `--company-scale` for the flat cards-in-play row so that all
 * `cardCount` cards (split across `groupCount` groups) fit within the
 * viewport width on a single line. The row is a non-wrapping, centred flex
 * line, so at the fixed 0.6 scale a player with many permanent events and
 * set-aside items (e.g. ~30 cards) pushed cards off both screen edges where
 * they could not be seen or scrolled to. Returns the default 0.6 when
 * everything fits, otherwise the largest scale that fits, never below
 * {@link CARDS_IN_PLAY_ROW_MIN_SCALE} (the CSS lets groups wrap beyond that).
 *
 * Exported for unit testing (pure — no DOM access).
 */
export function cardsInPlayRowScale(
  cardCount: number,
  groupCount: number,
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (cardCount <= 0 || viewportWidth <= 0 || viewportHeight <= 0) return CARDS_IN_PLAY_ROW_MAX_SCALE;
  // Row padding (1rem each side) + per-group padding (0.8rem each side) +
  // inter-group gaps (1.5rem) + inter-card gaps (0.4rem), plus a small margin.
  const overheadPx = REM_PX * (2 + 1.6 * groupCount + 1.5 * Math.max(0, groupCount - 1)
    + 0.4 * Math.max(0, cardCount - groupCount) + 1);
  const cardWidthAtScale1 = viewportHeight * CARD_TABLE_HEIGHT_VH * CARD_ASPECT;
  const fit = (viewportWidth - overheadPx) / (cardCount * cardWidthAtScale1);
  const scale = Math.floor(Math.min(CARDS_IN_PLAY_ROW_MAX_SCALE, fit) * 100) / 100;
  return Math.max(CARDS_IN_PLAY_ROW_MIN_SCALE, scale);
}
