/**
 * @module render-chain
 *
 * Renders the chain of effects panel in the visual view.
 * Shows chain entries in LIFO order with card thumbnails, descriptions,
 * and status badges (resolved/negated).
 */

import type { PlayerView, CardDefinition, CardDefinitionId, CardInstanceId, GameAction, ChainEntry, ActivateGrantedAction, PlayShortEventAction } from '@meccg/shared';
import { cardImageProxyPath, viableActions } from '@meccg/shared';
import { getCachedInstanceLookup } from './render-text-format.js';
import { buildGrantedActionMenuItems } from './company-modals.js';
import { showTooltipMenu, type TooltipMenuItem } from './tooltip-menu.js';
import { isPlainCharTargetShortEvent, characterChoiceName } from './short-event-targets.js';

/**
 * Render the chain of effects panel in the visual view.
 *
 * When a chain is active, displays a floating panel on the right side
 * showing all chain entries in LIFO order (top = resolves first),
 * the current mode (declaring/resolving), and who has priority.
 */
export function renderChainPanel(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  onAction: (action: GameAction) => void,
): void {
  const panel = document.getElementById('chain-panel');
  if (!panel) return;

  const chain = view.chain;
  if (!chain) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }

  panel.classList.remove('hidden');
  panel.innerHTML = '';

  // Header: mode and priority
  const header = document.createElement('div');
  header.className = 'chain-header';
  const modeLabel = chain.mode === 'declaring' ? 'Declaring' : 'Resolving';
  const isSelfPriority = chain.priority === view.self.id;
  const priorityName = isSelfPriority ? view.self.name : view.opponent.name;
  header.innerHTML = `<span class="chain-title">Chain of Effects</span>`
    + `<span class="chain-mode chain-mode--${chain.mode}">${modeLabel}</span>`;
  panel.appendChild(header);

  if (chain.mode === 'declaring') {
    const priorityEl = document.createElement('div');
    priorityEl.className = 'chain-priority';
    priorityEl.innerHTML = isSelfPriority
      ? '<span class="chain-priority--self">Your priority</span>'
      : `<span class="chain-priority--opp">${priorityName}'s priority</span>`;
    panel.appendChild(priorityEl);
  }

  // Chain entries in LIFO order (last entry = top of stack = resolves first)
  const entries = [...chain.entries].reverse();
  const list = document.createElement('div');
  list.className = 'chain-entries';

  for (const entry of entries) {
    const row = document.createElement('div');
    row.className = 'chain-entry';
    if (entry.resolved) row.classList.add('chain-entry--resolved');
    if (entry.negated) row.classList.add('chain-entry--negated');
    // Instance ID for FLIP animation tracking
    if (entry.card) {
      row.dataset.instanceId = entry.card.instanceId as string;
    }

    // Card thumbnail
    const thumb = createChainThumb(entry.card?.definitionId ?? null, cardPool);
    row.appendChild(thumb);

    // Card name and payload description
    const desc = document.createElement('span');
    desc.className = 'chain-entry__desc';
    desc.innerHTML = formatChainEntry(entry, view, cardPool);
    row.appendChild(desc);

    // Status badge
    if (entry.negated) {
      const status = document.createElement('span');
      status.className = 'chain-entry__status chain-entry__status--negated';
      status.textContent = 'negated';
      row.appendChild(status);
    } else if (entry.resolved) {
      const status = document.createElement('span');
      status.className = 'chain-entry__status chain-entry__status--resolved';
      status.textContent = 'resolved';
      row.appendChild(status);
    }

    list.appendChild(row);
  }
  panel.appendChild(list);

  // Nested chain indicator
  if (chain.parentChain) {
    const nested = document.createElement('div');
    nested.className = 'chain-nested';
    nested.textContent = `Sub-chain (${chain.restriction})`;
    panel.appendChild(nested);
  }

  // Granted-action responses (e.g. Tom Bombadil's tap-to-cancel-hazard):
  // while a chain is active, `activate-granted-action` in the legal-action
  // list can only be a chain-declaring response (computeLegalActions
  // delegates exclusively to chainActions() whenever state.chain is set), so
  // every viable entry here is safe to surface as a response button. Without
  // this, the only way to use such an ability was to click the granting
  // card's attachment thumbnail on the board underneath this panel — a panel
  // that is centered over the board and easily hides or blocks that click
  // (bug report d00c49d6dd482faf, game mslnyzrf-6taab0, seq 448: Tom
  // Bombadil's cancel was legal but unreachable behind the panel).
  if (isSelfPriority) {
    const grantedActionResponses = viableActions(view.legalActions).filter(
      (a): a is ActivateGrantedAction => a.type === 'activate-granted-action',
    );
    if (grantedActionResponses.length > 0) {
      const cachedInstanceLookup = getCachedInstanceLookup();
      const getCharacterName = (id: CardInstanceId): string | undefined =>
        resolveInstanceName(id, cachedInstanceLookup, cardPool);
      const items = buildGrantedActionMenuItems(grantedActionResponses, onAction, getCharacterName);
      for (const item of items) {
        const responseBtn = document.createElement('button');
        responseBtn.className = 'chain-response-btn';
        responseBtn.textContent = item.label;
        responseBtn.onclick = () => {
          if (item.children && item.children.length > 0) {
            showTooltipMenu(responseBtn, item.children);
            return;
          }
          item.onClick?.();
        };
        panel.appendChild(responseBtn);
      }
    }

    // Character-targeted short-event responses (e.g. Muster tw-288 boosting
    // the influencing character's check): normally played by selecting the
    // card in hand and clicking the highlighted character on the board, but
    // the panel is centered over the board and can hide or block that very
    // character (bug report bf0eea15a8da4d15, game mxi1przy-8ghuy4, seq 904:
    // Muster on Thranduil was legal but Thranduil could not be clicked). List
    // them here too so the response is always reachable.
    const items = buildShortEventResponseItems(view, cardPool, getCachedInstanceLookup(), onAction);
    for (const item of items) {
      const responseBtn = document.createElement('button');
      responseBtn.className = 'chain-response-btn';
      responseBtn.textContent = item.label;
      responseBtn.onclick = () => {
        if (item.children && item.children.length > 0) {
          showTooltipMenu(responseBtn, item.children);
          return;
        }
        item.onClick?.();
      };
      panel.appendChild(responseBtn);
    }
  }

  // Pass Priority button, duplicated here alongside the bottom-right action
  // panel button (see render-instructions.ts): the chain panel is where the
  // player is already looking to decide whether to respond, so a copy of
  // the action to stop responding belongs next to it too.
  if (isSelfPriority) {
    const passEval = view.legalActions.find(ea => ea.viable && ea.action.type === 'pass-chain-priority');
    if (passEval) {
      const passBtn = document.createElement('button');
      passBtn.id = 'chain-pass-btn';
      passBtn.className = 'chain-pass-btn';
      passBtn.textContent = 'Pass Priority';
      passBtn.onclick = () => onAction(passEval.action);
      panel.appendChild(passBtn);
    }
  }
}

/**
 * Chain-panel response buttons for viable character-targeted short events
 * (see {@link isPlainCharTargetShortEvent}), one per hand card. A card with a
 * single target fires directly; a card with several targets (or play-options)
 * opens a menu naming each target character (and the option, when the card
 * offers more than one).
 *
 * Exported for unit testing.
 */
export function buildShortEventResponseItems(
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
  instanceLookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  onAction: (action: GameAction) => void,
): TooltipMenuItem[] {
  const byCard = new Map<string, PlayShortEventAction[]>();
  for (const a of viableActions(view.legalActions)) {
    if (!isPlainCharTargetShortEvent(a)) continue;
    const key = a.cardInstanceId as string;
    const group = byCard.get(key) ?? [];
    group.push(a);
    byCard.set(key, group);
  }

  const items: TooltipMenuItem[] = [];
  for (const [cardId, actions] of byCard) {
    const cardName = resolveInstanceName(cardId as CardInstanceId, instanceLookup, cardPool);
    if (actions.length === 1) {
      const only = actions[0];
      const targetName = resolveInstanceName(only.targetCharacterId!, instanceLookup, cardPool);
      items.push({ label: `Play ${cardName} on ${targetName}`, onClick: () => onAction(only) });
      continue;
    }
    const targetIds = actions.map(a => a.targetCharacterId!);
    const showOption = new Set(actions.map(a => a.optionId)).size > 1;
    items.push({
      label: `Play ${cardName}…`,
      children: actions.map(a => {
        const name = characterChoiceName(a.targetCharacterId!, view, cardPool, targetIds, instanceLookup);
        const option = showOption && a.optionId ? ` (${a.optionId.replace(/-/g, ' ')})` : '';
        return { label: `${name}${option}`, onClick: () => onAction(a) };
      }),
    });
  }
  return items;
}

/**
 * Format a single chain entry into HTML for the chain panel.
 * Shows the card name (if known) and a description of the payload type,
 * including the target for short-events.
 */
function formatChainEntry(
  entry: ChainEntry,
  view: PlayerView,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  const cachedInstanceLookup = getCachedInstanceLookup();
  const cardName = resolveCardName(entry.card?.definitionId ?? null, cardPool);
  const declarer = entry.declaredBy === view.self.id ? 'You' : view.opponent.name;

  switch (entry.payload.type) {
    case 'short-event': {
      const targetName = entry.payload.targetInstanceId
        ? resolveInstanceName(entry.payload.targetInstanceId, cachedInstanceLookup, cardPool)
        : null;
      const arrow = targetName ? ` <span class="chain-arrow">\u2192</span> ${targetName}` : '';
      return `<span class="chain-card-name">${cardName}</span>${arrow}`
        + `<span class="chain-declarer">${declarer}</span>`;
    }
    case 'creature':
    case 'nazgul-permanent-event-attack':
      return `<span class="chain-card-name">${cardName}</span>`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'corruption-card':
      return `<span class="chain-card-name">${cardName}</span>`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'passive-condition':
      return `<span class="chain-card-name">${cardName}</span>`
        + ` <span class="chain-trigger">(${entry.payload.trigger})</span>`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'activated-ability':
      return `<span class="chain-card-name">${cardName}</span> ability`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'on-guard-reveal':
      return `<span class="chain-card-name">${cardName}</span> on-guard`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'body-check':
      return `<span class="chain-card-name">${cardName}</span> body check`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'permanent-event':
      return `<span class="chain-card-name">${cardName}</span>`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'long-event':
      return `<span class="chain-card-name">${cardName}</span>`
        + `<span class="chain-declarer">${declarer}</span>`;
    case 'influence-attempt': {
      const charName = resolveInstanceName(entry.payload.influencingCharacterId, cachedInstanceLookup, cardPool);
      return `<span class="chain-card-name">${cardName}</span>`
        + ` <span class="chain-arrow">\u2192</span> ${charName} influence`
        + `<span class="chain-declarer">${declarer}</span>`;
    }
  }
}

/** Create a small card thumbnail for a chain entry row. */
function createChainThumb(
  defId: CardDefinitionId | null,
  cardPool: Readonly<Record<string, CardDefinition>>,
): HTMLElement {
  const img = document.createElement('img');
  img.className = 'chain-entry__thumb';
  if (defId) {
    const def = cardPool[defId as string];
    if (def) {
      const imgPath = cardImageProxyPath(def);
      if (imgPath) {
        img.src = imgPath;
        img.alt = def.name;
        img.dataset.cardId = defId as string;
        return img;
      }
    }
  }
  img.src = '/images/card-back.jpg';
  img.alt = 'Unknown card';
  return img;
}

/** Resolve a card definition ID to its display name. */
function resolveCardName(
  defId: CardDefinitionId | null,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  if (!defId) return 'Unknown';
  const def = cardPool[defId as string];
  return def ? def.name : (defId as string);
}

/** Resolve a card instance ID to its display name via instance lookup. */
function resolveInstanceName(
  instanceId: CardInstanceId,
  instanceLookup: (id: CardInstanceId) => CardDefinitionId | undefined,
  cardPool: Readonly<Record<string, CardDefinition>>,
): string {
  const defId = instanceLookup(instanceId);
  if (!defId) return '?';
  return resolveCardName(defId, cardPool);
}
