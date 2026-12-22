/**
 * @module why-popup
 *
 * Read-only "Why?" popup explaining a non-viable action (its engine reason)
 * or a game-log entry (its detail lines). Every rule number named in the text
 * becomes a link to the Rules page. Closes on Escape or a click outside.
 */

import { extractRuleRefs } from '@meccg/shared';
import { escapeHtml } from './html-utils.js';
import { openRulesPage } from './rules-page.js';

/** Content of a Why? popup. */
export interface WhyPopupOptions {
  title: string;
  reason: string;
  details?: string[];
}

let closeCurrent: (() => void) | null = null;

/** Open the Why? popup, replacing any popup already open. */
export function openWhyPopup(opts: WhyPopupOptions): void {
  closeCurrent?.();
  const details = opts.details ?? [];
  const refs = extractRuleRefs([opts.reason, ...details].join('\n'));

  const overlay = document.createElement('div');
  overlay.className = 'why-popup-overlay';
  const lines = details.map(d => `<li>${escapeHtml(d)}</li>`).join('');
  overlay.innerHTML = `<div class="why-popup" role="dialog">`
    + `<h3 class="why-popup-title">${escapeHtml(opts.title)}</h3>`
    + (opts.reason ? `<p class="why-popup-reason">${escapeHtml(opts.reason)}</p>` : '')
    + (lines ? `<ul class="why-popup-details">${lines}</ul>` : '')
    + (refs.length ? `<div class="why-popup-rules">${refs.map(r =>
      `<a href="#" class="why-popup-rule" data-rule="${escapeHtml(r)}">Rule ${escapeHtml(r)}</a>`).join(' ')}</div>` : '')
    + `</div>`;

  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') close();
  };
  function close(): void {
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (closeCurrent === close) closeCurrent = null;
  }
  closeCurrent = close;

  overlay.addEventListener('click', (e: Event) => {
    const target = e.target as HTMLElement | null;
    const link = target?.closest?.('.why-popup-rule') as HTMLElement | null;
    if (link) {
      e.preventDefault();
      const id = link.dataset.rule ?? '';
      close();
      void openRulesPage(id);
    } else if (target === overlay) {
      close();
    }
  });
  document.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

/**
 * Make a dimmed card show its reason with a Why? affordance: the tooltip
 * hints at it and a right-click (long-press) opens the popup.
 */
export function attachWhy(el: HTMLElement, title: string, reason: string): void {
  el.title = `${reason} — right-click for Why?`;
  el.addEventListener('contextmenu', (e: Event) => {
    e.preventDefault();
    openWhyPopup({ title, reason });
  });
}
