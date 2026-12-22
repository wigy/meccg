/**
 * @module rules-page
 *
 * The "Rules" page: a search box over the Council of Elrond rules, fetched
 * from `GET /api/rules`. Results are shown as cards (id, section, text) and
 * the search runs debounced as the user types. {@link openRulesPage} takes an
 * optional prefilled query so other screens can deep-link into the rules.
 */

import { type ScreenId } from './app-state.js';
import { apiGet } from './api.js';
import { renderInline } from './changelog-render.js';
import { escapeHtml } from './html-utils.js';

/** Delay between the last keystroke and the search request. */
const DEBOUNCE_MS = 300;

/** A rule as returned by `GET /api/rules`. */
interface RuleResult {
  id: string;
  section: string;
  tag?: string;
  text: string;
}

let showScreenFn: ((id: ScreenId) => void) | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | undefined;
let searchSeq = 0;
/** Inputs that already have the debounced search listener. */
const boundInputs = new WeakSet<object>();

/** Register the showScreen callback. Called once during app init. */
export function setRulesPageCallbacks(showScreen: (id: ScreenId) => void): void {
  showScreenFn = showScreen;
}

/** Render a rule's markdown text: bullet lines become a list, other lines paragraphs. */
function renderRuleText(text: string): string {
  const out: string[] = [];
  let inList = false;
  for (const line of text.split('\n')) {
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${renderInline(bullet[1])}</li>`);
      continue;
    }
    if (inList) { out.push('</ul>'); inList = false; }
    if (line.trim()) out.push(`<p>${renderInline(line)}</p>`);
  }
  if (inList) out.push('</ul>');
  return out.join('');
}

/** Render one result card. */
function renderCard(r: RuleResult): string {
  const tag = r.tag ? ` <span class="rules-card-tag">${escapeHtml(r.tag)}</span>` : '';
  return `<div class="rules-card"><div class="rules-card-head"><strong class="rules-card-id">${escapeHtml(r.id)}</strong>${tag}`
    + ` <span class="rules-card-section">${escapeHtml(r.section)}</span></div>`
    + `<div class="rules-card-text">${renderRuleText(r.text)}</div></div>`;
}

/** Run a search now and render the results (stale responses are dropped). */
async function runSearch(query: string): Promise<void> {
  const listEl = document.getElementById('rules-page-list');
  if (!listEl) return;
  const q = query.trim();
  if (q.length < 2) {
    listEl.innerHTML = '<p class="lobby-empty">Type at least 2 characters to search the rules.</p>';
    return;
  }
  const seq = ++searchSeq;
  listEl.innerHTML = '<p class="lobby-empty">Searching...</p>';
  const r = await apiGet<{ results: RuleResult[] }>(`/api/rules?q=${encodeURIComponent(q)}`);
  if (seq !== searchSeq) return;
  if (!r.ok) {
    listEl.innerHTML = `<p class="lobby-empty">${escapeHtml(r.error ?? 'Failed to load rules')}</p>`;
    return;
  }
  listEl.innerHTML = r.data.results.length === 0
    ? '<p class="lobby-empty">No rules found.</p>'
    : r.data.results.map(renderCard).join('');
}

/** Show the rules page, optionally prefilled with (and immediately searching) `query`. */
export async function openRulesPage(query?: string): Promise<void> {
  showScreenFn?.('rules-screen');

  const input = document.getElementById('rules-page-search') as HTMLInputElement | null;
  if (input) {
    if (query !== undefined) input.value = query;
    if (!boundInputs.has(input)) {
      boundInputs.add(input);
      input.addEventListener('input', () => {
        clearTimeout(debounceTimer);
        debounceTimer = setTimeout(() => { void runSearch(input.value); }, DEBOUNCE_MS);
      });
    }
  }
  clearTimeout(debounceTimer);
  await runSearch(input?.value ?? query ?? '');
}
