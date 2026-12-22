/**
 * @module render-actions
 *
 * Renders the action button panel in the debug view.
 * Viable actions appear as clickable buttons; non-viable actions are
 * shown disabled with their rejection reason. The always-present `concede`
 * meta-action (see `withConcedeAction`) is tagged `.action-concede` so
 * keyboard-shortcuts.ts can exclude it from its auto-fire button set; every
 * human-only meta-action (concede and the early Free Council handshake, see
 * `isMetaAction`) is additionally tagged `.action-meta` for the same reason.
 */

import { attachWhy } from './why-popup.js';
import type { EvaluatedAction, CardDefinition, CardDefinitionId, CardInstanceId, GameAction } from '@meccg/shared';
import { describeAction, isMetaAction } from '@meccg/shared';
import { $, addJsonToggle } from './render-utils.js';
import { textToHtml, tagCardImages } from './render-text-format.js';

/** Render action buttons (viable actions clickable, non-viable shown disabled with reason). */
export function renderActions(
  evaluated: readonly EvaluatedAction[],
  cardPool: Readonly<Record<string, CardDefinition>>,
  onClick: (action: GameAction) => void,
  instanceLookup?: (id: CardInstanceId) => CardDefinitionId | undefined,
  companyNames?: Readonly<Record<string, string>>,
  playerNames?: Readonly<Record<string, string>>,
): void {
  const el = $('actions');
  el.innerHTML = '';

  // Viable actions first — clickable (pass first, regressive actions shown lighter)
  const viable = evaluated.filter(e => e.viable);
  viable.sort((a, b) => {
    const aPass = a.action.type === 'pass' || a.action.type === 'draft-stop' ? 0 : 1;
    const bPass = b.action.type === 'pass' || b.action.type === 'draft-stop' ? 0 : 1;
    return aPass - bPass;
  });
  for (const ea of viable) {
    const btn = document.createElement('button');
    const isRegress = 'regress' in ea.action && ea.action.regress;
    if (isRegress) btn.classList.add('action-regress');
    if (ea.action.type === 'concede') btn.classList.add('action-concede');
    if (isMetaAction(ea.action.type)) btn.classList.add('action-meta');
    btn.innerHTML = textToHtml(describeAction(ea.action, cardPool, instanceLookup, companyNames, playerNames));
    tagCardImages(btn, cardPool);
    addJsonToggle(btn, ea.action);
    btn.addEventListener('click', () => onClick(ea.action));
    el.appendChild(btn);
  }

  // No actions at all — show waiting indicator
  const nonViable = evaluated.filter(e => !e.viable);
  if (viable.length === 0) {
    const waiting = document.createElement('div');
    waiting.className = 'actions-waiting';
    waiting.textContent = 'Waiting…';
    el.appendChild(waiting);
  }

  // Non-viable actions — disabled with reason
  if (nonViable.length > 0) {
    for (const ea of nonViable) {
      const btn = document.createElement('button');
      btn.disabled = true;
      btn.title = ea.reason ?? '';
      btn.innerHTML = textToHtml(describeAction(ea.action, cardPool, instanceLookup, companyNames, playerNames))
        + (ea.reason ? ` <span class="action-reason">— ${ea.reason}</span>` : '');
      tagCardImages(btn, cardPool);
      addJsonToggle(btn, ea.action);
      if (ea.reason) {
        // Disabled buttons don't fire mouse events in all browsers: listen on a wrapper.
        btn.title = '';
        const wrap = document.createElement('span');
        wrap.className = 'why-wrap';
        wrap.appendChild(btn);
        attachWhy(wrap, 'Why not?', ea.reason);
        el.appendChild(wrap);
      } else {
        el.appendChild(btn);
      }
    }
  }
}
