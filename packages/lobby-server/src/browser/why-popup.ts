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

/** Group engine log lines (heading + indented detail/result lines) for the game log. */
export function groupEngineLog(lines: readonly string[]): { heading: string; details: string[] }[] {
  const groups: { heading: string; details: string[] }[] = [];
  for (const raw of lines) {
    const text = raw.replace(/^\[legal-actions\]\s?/, '');
    if (!text.trim()) continue;
    if (/^\s/.test(text) && groups.length > 0) groups[groups.length - 1].details.push(text.trim());
    else groups.push({ heading: text.trim(), details: [] });
  }
  return groups;
}

let tipEl: HTMLElement | null = null;
let tipTimer: ReturnType<typeof setTimeout> | undefined;

let tipOwner: HTMLElement | null = null;
let tipWatch: ReturnType<typeof setInterval> | undefined;

function hideTip(): void {
  clearTimeout(tipTimer);
  clearInterval(tipWatch);
  tipEl?.remove();
  tipEl = null;
  tipOwner = null;
}

/**
 * Make a non-viable element show its reason in a hover tooltip with a
 * "Why?" link that opens the popup. Right-click also opens the popup.
 */
export function attachWhy(el: HTMLElement, title: string, reason: string): void {
  const show = (): void => {
    clearTimeout(tipTimer);
    if (tipEl) {
      if (tipOwner === el && el.isConnected) return;
      hideTip();
    }
    const tip = document.createElement('div');
    tip.className = 'why-tooltip';
    tip.innerHTML = `<span class="why-tooltip-text">${escapeHtml(reason)}</span> `
      + `<a href="#" class="why-tooltip-link">Why?</a>`;
    tip.addEventListener('mouseenter', () => clearTimeout(tipTimer));
    tip.addEventListener('mouseleave', hideTip);
    tip.addEventListener('click', (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      hideTip();
      openWhyPopup({ title, reason });
    });
    document.body.appendChild(tip);
    tipEl = tip;
    tipOwner = el;
    // Re-renders remove the hovered element without a mouseleave; drop the stale tooltip.
    tipWatch = setInterval(() => {
      if (tipOwner && !tipOwner.isConnected) hideTip();
    }, 200);
    const r = el.getBoundingClientRect?.();
    if (r) {
      const tw = tip.offsetWidth || 0;
      const th = tip.offsetHeight || 0;
      const maxLeft = Math.max(4, window.innerWidth - tw - 4);
      tip.style.left = `${Math.min(Math.max(4, r.left), maxLeft)}px`;
      // Flip above the element when there is no room below (e.g. the hand arc).
      const below = r.bottom + 2;
      const top = below + th > window.innerHeight - 4 ? r.top - th - 2 : below;
      tip.style.top = `${Math.max(4, top)}px`;
    }
  };
  el.addEventListener('mouseenter', show);
  el.addEventListener('mouseleave', () => {
    clearTimeout(tipTimer);
    tipTimer = setTimeout(hideTip, 250);
  });
  el.addEventListener('contextmenu', (e: Event) => {
    e.preventDefault();
    hideTip();
    openWhyPopup({ title, reason });
  });
}
