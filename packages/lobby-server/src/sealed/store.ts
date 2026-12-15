/**
 * @module sealed/store
 *
 * Sealed sessions: the products a player got, what came out of the opened ones,
 * and the deck built from them. One session per player, in
 * `~/.meccg/players/<name>/sealed.json`; the deck is a normal deck file with a
 * reserved id.
 *
 * A session lasts {@link SEALED_SESSION_DAYS} days. Until its first product is
 * opened it can be exchanged for one in another mode, since nothing has been
 * revealed; after that a new one can be started only once it has expired. An
 * expired session and its deck stay readable until then.
 *
 * The contents of a product are decided by a seed that is drawn when the session
 * starts. Seeds and unopened contents never leave the server.
 */

import { randomInt } from 'crypto';
import * as path from 'path';
import { SEALED_MODES, buildSealedDeck, loadCardPool, openProduct, sealedSites, validateDeck } from '@meccg/shared';
import type {
  CardDefinitionId, DeckList, DeckListEntry, ProductId, SealedModeId, SealedSessionView,
} from '@meccg/shared';
import { PLAYERS_DIR } from '../config.js';
import { loadCardPopularity } from './popularity.js';
import { readJson, writeJson } from '../json-store.js';
import {
  deletePlayerDeck, findOwnDeckById, getCurrentDeck, isSealedDeckId, savePlayerDeck, sealedDeckId, setCurrentDeck, toDirName,
} from '../players/store.js';

/** How long a sealed pool and its deck can be played. */
export const SEALED_SESSION_DAYS = 7;

/** A session as stored on disk. */
interface SealedSession {
  readonly modeId: SealedModeId;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly products: readonly {
    readonly productId: ProductId;
    /** Decides the contents, see `openProduct`. */
    readonly seed: number;
    /** The contents once opened. Kept so that later changes to the product tables cannot alter a pool. */
    readonly opened: readonly CardDefinitionId[] | null;
  }[];
}

/** The session after a successful request, or why the request was refused. */
export type SealedResult =
  | { readonly ok: true; readonly session: SealedSessionView }
  | { readonly ok: false; readonly status: 400 | 404 | 409; readonly error: string; readonly expiresAt?: string };

const NO_SESSION: SealedResult = { ok: false, status: 404, error: 'No sealed session' };

function sessionPath(player: string): string {
  return path.join(PLAYERS_DIR, toDirName(player), 'sealed.json');
}

function loadSession(player: string): SealedSession | null {
  return readJson<SealedSession>(sessionPath(player));
}

function isExpired(session: SealedSession, now: Date): boolean {
  return now.getTime() >= Date.parse(session.expiresAt);
}

function expiredError(session: SealedSession): SealedResult {
  return { ok: false, status: 409, error: 'This sealed pool has expired', expiresAt: session.expiresAt };
}

/** The session as its owner may see it: without seeds. */
function view(player: string, session: SealedSession, now: Date): SealedResult {
  const { modeId, createdAt, expiresAt, products } = session;
  return {
    ok: true,
    session: {
      modeId, createdAt, expiresAt,
      expired: isExpired(session, now),
      products: products.map(({ productId, opened }) => ({ productId, cards: opened })),
      deck: findOwnDeckById(player, sealedDeckId(player)),
    },
  };
}

/** The player's session, including an expired one that has not been replaced. */
export function getSealedSession(player: string, now = new Date()): SealedResult {
  const session = loadSession(player);
  return session ? view(player, session, now) : NO_SESSION;
}

/**
 * Start a session in the given mode. Deletes the previous session and its deck,
 * which is possible when that session is expired or still entirely unopened.
 */
export function startSealedSession(player: string, modeId: unknown, now = new Date()): SealedResult {
  if (typeof modeId !== 'string' || !Object.hasOwn(SEALED_MODES, modeId)) {
    return { ok: false, status: 400, error: 'Unknown sealed mode' };
  }
  const previous = loadSession(player);
  if (previous && !isExpired(previous, now) && previous.products.some(p => p.opened)) {
    return {
      ok: false, status: 409, expiresAt: previous.expiresAt,
      error: 'A new sealed pool can be opened when the current one expires',
    };
  }

  const deckId = sealedDeckId(player);
  deletePlayerDeck(player, deckId);
  const currentDeck = getCurrentDeck(player);
  if (currentDeck !== null && isSealedDeckId(player, currentDeck)) setCurrentDeck(player, null);

  const expiresAt = new Date(now.getTime() + SEALED_SESSION_DAYS * 24 * 60 * 60 * 1000);
  const session: SealedSession = {
    modeId: modeId as SealedModeId,
    createdAt: now.toISOString(),
    expiresAt: expiresAt.toISOString(),
    products: SEALED_MODES[modeId as SealedModeId].products
      .map(productId => ({ productId, seed: randomInt(0, 2 ** 32), opened: null })),
  };
  writeJson(sessionPath(player), session);
  return view(player, session, now);
}

/** Open one product. Opening it again changes nothing and returns the same session. */
export function openSealedProduct(player: string, index: number, now = new Date()): SealedResult {
  const session = loadSession(player);
  if (!session) return NO_SESSION;
  const product = session.products[index];
  if (!product) return { ok: false, status: 404, error: 'No such product' };
  if (product.opened) return view(player, session, now);
  if (isExpired(session, now)) return expiredError(session);

  const opened = openProduct(product.productId, product.seed);
  const updated = { ...session, products: session.products.map((p, i) => i === index ? { ...p, opened } : p) };
  writeJson(sessionPath(player), updated);
  return view(player, updated, now);
}

/**
 * Read one deck section from a request. Returns null unless it is a list of
 * known cards with positive whole quantities: a negative quantity could hide
 * surplus copies from the check against the opened cards.
 */
function parseSection(value: unknown): DeckListEntry[] | null {
  if (!Array.isArray(value)) return null;
  const cardPool = loadCardPool();
  const entries: DeckListEntry[] = [];
  for (const raw of value as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return null;
    const { card, qty, favourite } = raw as Partial<Record<keyof DeckListEntry, unknown>>;
    if (typeof card !== 'string' || !Object.hasOwn(cardPool, card)) return null;
    if (typeof qty !== 'number' || !Number.isInteger(qty) || qty < 1) return null;
    const { id, name } = cardPool[card];
    entries.push({ name, card: id, qty, ...(favourite === true ? { favourite } : {}) });
  }
  return entries;
}

/**
 * Save the deck built from the pool. An unfinished deck is accepted, since the
 * editor saves after every change; only cards that were not opened are refused.
 * Whether the deck is legal to play is checked when a game starts.
 *
 * Takes the card sections and notes from `body` and sets everything else itself,
 * the sites included: they are always all sites of the mode's side.
 */
export function saveSealedDeck(player: string, body: unknown, now = new Date()): SealedResult {
  const session = loadSession(player);
  if (!session) return NO_SESSION;
  if (isExpired(session, now)) return expiredError(session);
  if (session.products.some(p => !p.opened)) {
    return { ok: false, status: 409, error: 'Open all products before building a deck' };
  }

  const input = (typeof body === 'object' && body !== null ? body : {}) as Partial<Record<keyof DeckList, unknown>>;
  const playDeck = (typeof input.deck === 'object' && input.deck !== null ? input.deck : {}) as Partial<Record<keyof DeckList['deck'], unknown>>;
  const pool = parseSection(input.pool);
  const characters = parseSection(playDeck.characters);
  const hazards = parseSection(playDeck.hazards);
  const resources = parseSection(playDeck.resources);
  const sideboard = parseSection(input.sideboard);
  if (!pool || !characters || !hazards || !resources || !sideboard) {
    return { ok: false, status: 400, error: 'Malformed deck' };
  }

  const mode = SEALED_MODES[session.modeId];
  const deck: DeckList = {
    id: sealedDeckId(player),
    name: `Sealed — ${mode.name}`,
    alignment: mode.alignment,
    gameLength: 'sealed',
    sealed: { modeId: session.modeId, createdAt: session.createdAt },
    ...(typeof input.notes === 'string' ? { notes: input.notes } : {}),
    pool,
    deck: { characters, hazards, resources },
    sites: sealedSites(mode.alignment, loadCardPool()),
    sideboard,
  };
  const sealedPool = session.products.flatMap(p => p.opened ?? []);
  const notOpened = validateDeck(deck, loadCardPool(), { sealedPool }).find(e => e.code === 'not-opened');
  if (notOpened) return { ok: false, status: 400, error: notOpened.message };

  savePlayerDeck(player, deck);
  return view(player, session, now);
}

/** Replace the deck with one built from the pool automatically, the same way as the AI's. */
export function autoBuildSealedDeck(player: string, now = new Date()): SealedResult {
  const session = loadSession(player);
  if (!session) return NO_SESSION;
  const opened = session.products.flatMap(p => p.opened ?? []);
  const { alignment } = SEALED_MODES[session.modeId];
  const notes = findOwnDeckById(player, sealedDeckId(player))?.notes;
  return saveSealedDeck(player, { notes, ...buildSealedDeck(opened, alignment, loadCardPopularity(), loadCardPool()) }, now);
}
