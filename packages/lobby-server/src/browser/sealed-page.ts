/**
 * @module sealed-page
 *
 * The Sealed page: pick a mode, open its products one by one, and look through
 * the opened cards. The state lives on the server; every request answers with
 * the whole session, which the page then draws again.
 */

import { SEALED_MODES, PRODUCTS, cardImageProxyPath } from '@meccg/shared';
import type { CardDefinitionId, ProductId, SealedModeId, SealedSessionView } from '@meccg/shared';
import { appState, cardPool, SEALED_EDITOR_ID, type FullDeck, type ScreenId } from './app-state.js';
import { apiGet, apiSend } from './api.js';
import { loadOpenCardRequests, requestCertification } from './card-requests.js';
import { downloadDeck } from './deck-utils.js';
import { showAlert, showConfirm, showDialog } from './dialog.js';
import { escapeHtml } from './html-utils.js';
import { loadDeckEditorBundle } from './lazy-load.js';
import { buildCardPreviewInfo } from './render-card-preview.js';
import {
  TIER_LABELS, formatTimeLeft, groupCards, productSize, revealTimes, summarizePool, type CardTier,
} from './sealed-view.js';

// Forward-declared showScreen, set by the lobby module at startup to
// avoid a circular dependency with lobby-screens.ts.
let showScreenFn: ((id: ScreenId) => void) | null = null;

/** Register the showScreen callback. Called once during app init. */
export function setSealedPageCallbacks(showScreen: (id: ScreenId) => void): void {
  showScreenFn = showScreen;
}

/** The player's session as last answered by the server, or null without one. */
let session: SealedSessionView | null = null;
/** True while the mode picker is shown over a session that can still be exchanged. */
let changingMode = false;
/** Products whose card list is unfolded. */
const unfolded = new Set<number>();
/** True while a request is running, so that a second click does nothing. */
let busy = false;

function root(): HTMLElement {
  return document.getElementById('sealed-content')!;
}

/** Show the page and load the player's session. */
export async function openSealedPage(): Promise<void> {
  showScreenFn?.('sealed-screen');
  installListeners();
  changingMode = false;
  root().innerHTML = '<p class="lobby-empty">Loading...</p>';
  const [r] = await Promise.all([
    apiGet<SealedSessionView>('/api/sealed'),
    loadOpenCardRequests(),
  ]);
  if (!r.ok && r.error !== 'No sealed session') {
    root().innerHTML = `<p class="lobby-empty">${escapeHtml(r.error ?? 'Failed to load your sealed pool')}</p>`;
    return;
  }
  session = r.ok ? r.data : null;
  render();
}

// ---- Drawing ----

/** A closed pack. The set decides its colours, see `.sealed-pack` in style.css. */
function packFace(productId: ProductId): string {
  const [set, kind] = productId.split('-');
  const name = PRODUCTS[productId].name.replace(/ (Booster|Starter Deck)$/, '');
  return `<span class="sealed-pack sealed-pack--${set} sealed-pack--${kind}">
    <span class="sealed-pack-name">${escapeHtml(name)}</span>
    <span class="sealed-pack-kind">${kind === 'starter' ? 'Starter Deck' : 'Booster'}</span>
    <span class="sealed-pack-count">${productSize(productId)} cards</span>
  </span>`;
}

function renderPicker(): string {
  const modes = (Object.keys(SEALED_MODES) as SealedModeId[]).map(id => {
    const { name, alignment, products } = SEALED_MODES[id];
    const cards = products.reduce((sum, product) => sum + productSize(product), 0);
    return `<section class="panel sealed-mode">
      <h3 class="panel-title">${escapeHtml(name)}</h3>
      <p class="sealed-mode-side">You play a ${alignment === 'hero' ? 'Wizard' : 'Ringwraith'}. ${products.length} packs, ${cards} cards.</p>
      <div class="sealed-mode-packs">${products.map(packFace).join('')}</div>
      <button type="button" class="lobby-play-btn" data-sealed-mode="${id}">Choose ${escapeHtml(name)}</button>
    </section>`;
  }).join('');
  const back = changingMode
    ? '<p class="sealed-actions"><button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-sealed-action="keep-mode">Keep my current packs</button></p>'
    : '';
  return `<p class="sealed-intro">Open a starter deck and four boosters, build a deck from what you find, and play it
    against other sealed decks. A pool lasts 7 days, and you can open one at a time.</p>
    ${back}<div class="sealed-modes">${modes}</div>`;
}

function cardThumb(id: CardDefinitionId): string {
  const def = cardPool[id];
  const uncertified = 'certified' in def && def.certified ? '' :
    '<span class="sealed-thumb-warning" title="Not certified yet: this card may not work fully in play">!</span>' +
    `<button type="button" class="sealed-certify-btn" data-sealed-certify="${id}"${
      appState.requestedCertifications.has(id) ? ' disabled>Requested' : '>Request Certification'}</button>`;
  return `<span class="sealed-thumb" tabindex="0" data-card-id="${id}" aria-label="${escapeHtml(def.name)}">
    <img src="${cardImageProxyPath(def) ?? '/images/card-back.jpg'}" alt="${escapeHtml(def.name)}" loading="lazy">${uncertified}
  </span>`;
}

function renderOpened({ products }: SealedSessionView): string {
  return products.map(({ productId, cards }, index) => {
    if (!cards) return '';
    const groups = [...groupCards(productId, cards)].reverse().map(group => `
      <h4 class="sealed-tier sealed-tier--${group.tier}">${TIER_LABELS[group.tier]} <span>${group.cards.length}</span></h4>
      <div class="sealed-thumbs">${group.cards.map(cardThumb).join('')}</div>`).join('');
    return `<details class="panel sealed-opened" data-sealed-product="${index}"${unfolded.has(index) ? ' open' : ''}>
      <summary>${escapeHtml(PRODUCTS[productId].name)} <span>${cards.length} cards</span></summary>${groups}
    </details>`;
  }).join('');
}

function renderSummary(current: SealedSessionView): string {
  const cards = current.products.flatMap(p => p.cards ?? []);
  const s = summarizePool(cards, current.modeId, cardPool);
  const items: [string, number][] = [
    ['Characters', s.characters], ['Resources', s.resources], ['Hazards', s.hazards],
    ['Sites', s.sites], ['Regions', s.regions], ['Other side', s.otherSide],
  ];
  return `<dl class="sealed-summary">${items.filter(([, count]) => count > 0)
    .map(([label, count]) => `<div><dt>${label}</dt><dd>${count}</dd></div>`).join('')}</dl>`;
}

function renderSession(current: SealedSessionView): string {
  const closed = current.products.filter(p => !p.cards).length;
  const opened = current.products.length - closed;
  const status = current.expired
    ? 'This pool has expired. Choose a mode below to open a new one.'
    : `${formatTimeLeft(current.expiresAt, new Date())} left to play with this pool.`;
  const packs = current.products.map(({ productId, cards }, index) => cards ? '' :
    `<button type="button" class="sealed-pack-btn" data-sealed-open="${index}"
      aria-label="Open ${escapeHtml(PRODUCTS[productId].name)}">${packFace(productId)}</button>`).join('');
  const hint = opened === 0
    ? `<p class="sealed-hint">Click a pack to open it. You can change the mode until you open the first one.</p>`
    : '';
  const actions = `<p class="sealed-actions">
      <button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-sealed-action="open-all">Open all ${closed === 1 ? '' : `${closed} `}now</button>
      ${opened === 0 ? '<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-sealed-action="change-mode">Change mode</button>' : ''}
    </p>`;
  const deckActions = closed > 0 || (current.expired && !current.deck) ? '' : `<p class="sealed-actions">
      <button type="button" class="lobby-play-btn${current.expired ? ' lobby-play-btn--secondary' : ''}" data-sealed-action="edit-deck">${
  current.expired ? 'View my deck' : current.deck ? 'Edit my deck' : 'Build a deck'}</button>
      ${current.deck && !current.expired ? '<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-sealed-action="play-deck">Play with it</button>' : ''}
      ${current.deck ? '<button type="button" class="lobby-play-btn lobby-play-btn--secondary" data-sealed-action="download-deck">Download my deck</button>' : ''}
    </p>`;
  return `<header class="sealed-header">
      <h2>${escapeHtml(SEALED_MODES[current.modeId].name)}</h2><p>${status}</p>
    </header>
    ${deckActions}
    ${current.expired ? `${renderPicker()}${opened > 0 ? '<h2 class="sealed-old-title">Your expired pool</h2>' : ''}`
    : closed > 0 ? `${hint}<div class="sealed-packs">${packs}</div>${actions}` : ''}
    ${opened > 0 ? renderSummary(current) + renderOpened(current) : ''}`;
}

function render(): void {
  clearPreview();
  root().innerHTML = !session || changingMode ? renderPicker() : renderSession(session);
}

// ---- Actions ----

/** Run a request that answers with the session. Returns whether it succeeded. */
async function update(url: string, body?: unknown): Promise<boolean> {
  const r = await apiSend<SealedSessionView>(url, 'POST', body);
  if (!r.ok) {
    await showAlert(r.error ?? 'Something went wrong. Please try again.');
    return false;
  }
  session = r.data;
  return true;
}

/** Ask before an expired pool is deleted, offering to download its deck first. */
async function confirmReplacement(deck: FullDeck | null): Promise<boolean> {
  if (!deck) {
    return showConfirm('Open a new pool? Your expired pool will be deleted.', { okLabel: 'Open a new pool', destructive: true });
  }
  const choice = await showDialog<'cancel' | 'download' | 'replace'>(
    'Open a new pool? Your expired pool and the deck you built from it will be deleted.',
    [
      { label: 'Cancel', value: 'cancel', className: 'app-dialog-btn-cancel' },
      { label: 'Delete them', value: 'replace', className: 'app-dialog-btn-cancel' },
      { label: 'Download deck and continue', value: 'download' },
    ],
    { enter: 'download', escape: 'cancel' },
  );
  if (choice === 'download') downloadDeck(deck);
  return choice !== 'cancel';
}

/** Open the deck editor on the sealed deck. */
async function editDeck(): Promise<void> {
  await loadDeckEditorBundle();
  await window.__meccg?.openDeckEditor?.(SEALED_EDITOR_ID);
}

/** Select the sealed deck for play and go to the lobby. */
async function playDeck(): Promise<void> {
  const r = await apiSend('/api/my-decks/current', 'PUT', { deckId: session!.deck!.id });
  if (!r.ok) { await showAlert(r.error ?? 'Failed to select the deck'); return; }
  document.getElementById('nav-lobby')?.click();
}

async function chooseMode(modeId: SealedModeId): Promise<void> {
  if (session?.expired && !await confirmReplacement(session.deck as FullDeck | null)) return;
  if (!await update('/api/sealed', { modeId })) return;
  changingMode = false;
  unfolded.clear();
  render();
  window.scrollTo({ top: 0 });
}

async function openOne(index: number): Promise<void> {
  if (!await update(`/api/sealed/open/${index}`)) return;
  const product = session?.products[index];
  if (product?.cards) await reveal(product.productId, product.cards);
  unfolded.clear();
  unfolded.add(index);
  render();
}

async function openRest(): Promise<void> {
  const closed = session?.products.flatMap((p, index) => p.cards ? [] : [index]) ?? [];
  for (const index of closed) {
    if (!await update(`/api/sealed/open/${index}`)) break;
  }
  render();
}

/** Run one action at a time. */
async function exclusively(action: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  root().classList.add('sealed-busy');
  try {
    await action();
  } finally {
    busy = false;
    root().classList.remove('sealed-busy');
  }
}

/** Update the certification buttons of every copy of a card, without redrawing the page. */
function refreshCertifyButtons(cardId: string): void {
  const requested = appState.requestedCertifications.has(cardId);
  for (const button of root().querySelectorAll<HTMLButtonElement>(`[data-sealed-certify="${cardId}"]`)) {
    button.textContent = requested ? 'Requested' : 'Request Certification';
    button.disabled = requested;
  }
}

// ---- Reveal ----

/**
 * Turn over the cards of a newly opened product, rares last. A click anywhere or
 * Escape shows all of them at once; after that the same closes the reveal.
 * Resolves when it is closed.
 */
function reveal(productId: ProductId, cards: readonly CardDefinitionId[]): Promise<void> {
  const groups = groupCards(productId, cards);
  const tiers = groups.flatMap((group): CardTier[] => group.cards.map(() => group.tier));
  const overlay = document.createElement('div');
  overlay.className = `sealed-reveal${cards.length > 20 ? ' sealed-reveal--many' : ''}`;
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', PRODUCTS[productId].name);
  overlay.innerHTML = `<h2>${escapeHtml(PRODUCTS[productId].name)}</h2>
    <div class="sealed-reveal-cards">${cards.map((id, i) => `
      <div class="sealed-flip sealed-flip--${tiers[i]}"><div class="sealed-flip-inner">
        <img class="sealed-flip-back" src="/images/card-back.jpg" alt="">
        <img class="sealed-flip-front" src="${cardImageProxyPath(cardPool[id]) ?? ''}" alt="${escapeHtml(cardPool[id].name)}">
      </div></div>`).join('')}</div>
    <button type="button" class="lobby-play-btn">Show all</button>`;
  const previousFocus = document.activeElement as HTMLElement | null;
  document.body.appendChild(overlay);
  const button = overlay.querySelector('button')!;
  button.focus();

  return new Promise(resolve => {
    const flips = [...overlay.querySelectorAll<HTMLElement>('.sealed-flip')];
    let finished = false;
    const finish = (): void => {
      finished = true;
      timers.forEach(clearTimeout);
      flips.forEach(flip => flip.classList.add('sealed-flip--open'));
      button.textContent = 'Continue';
    };
    const advance = (): void => {
      if (!finished) { finish(); return; }
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      previousFocus?.focus();
      resolve();
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      advance();
    };
    const times = revealTimes(groups);
    const timers = flips.map((flip, i) => window.setTimeout(() => {
      flip.classList.add('sealed-flip--open');
      if (i === flips.length - 1) finish();
    }, times[i]));
    document.addEventListener('keydown', onKey, true);
    overlay.addEventListener('click', advance);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
  });
}

// ---- Events ----

function clearPreview(): void {
  document.getElementById('sealed-preview')!.innerHTML = '';
}

/** Show the hovered or focused card enlarged, on the side away from it. */
function showPreview(target: EventTarget | null): void {
  const thumb = (target as HTMLElement | null)?.closest<HTMLElement>('[data-card-id]');
  clearPreview();
  if (!thumb) return;
  const preview = document.getElementById('sealed-preview')!;
  const rect = thumb.getBoundingClientRect();
  const onLeft = rect.left + rect.width / 2 < window.innerWidth / 2;
  preview.className = `deck-editor-preview ${onLeft ? 'preview-right' : 'preview-left'}`;
  preview.appendChild(buildCardPreviewInfo(cardPool[thumb.dataset.cardId!]));
}

/** Attach the page's listeners, once: its contents are redrawn, its root is not. */
function installListeners(): void {
  const el = root();
  if (el.dataset.listenersInstalled) return;
  el.dataset.listenersInstalled = 'true';
  el.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button');
    if (!button) return;
    const { sealedMode, sealedOpen, sealedAction, sealedCertify } = button.dataset;
    if (sealedMode) void exclusively(() => chooseMode(sealedMode as SealedModeId));
    else if (sealedOpen) void exclusively(() => openOne(Number(sealedOpen)));
    else if (sealedCertify) void requestCertification(sealedCertify, () => refreshCertifyButtons(sealedCertify));
    else if (sealedAction === 'open-all') void exclusively(openRest);
    else if (sealedAction === 'edit-deck') void exclusively(editDeck);
    else if (sealedAction === 'play-deck') void exclusively(playDeck);
    else if (sealedAction === 'download-deck') downloadDeck(session!.deck as FullDeck);
    else if (sealedAction === 'change-mode' || sealedAction === 'keep-mode') {
      changingMode = sealedAction === 'change-mode';
      render();
    }
  });
  // `toggle` does not bubble, hence the capturing listener.
  el.addEventListener('toggle', event => {
    const details = event.target as HTMLDetailsElement;
    const index = Number(details.dataset.sealedProduct);
    if (details.open) unfolded.add(index); else unfolded.delete(index);
  }, true);
  el.addEventListener('mouseover', event => showPreview(event.target));
  el.addEventListener('mouseleave', clearPreview);
  el.addEventListener('focusin', event => showPreview(event.target));
  el.addEventListener('focusout', clearPreview);
}
