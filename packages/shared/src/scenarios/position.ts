/**
 * @module scenarios/position
 *
 * Positions for testing the running app. A tester (often an agent working
 * through a browser) describes both sides of the table as JSON, with cards by
 * id or name, and plays on from there instead of playing until the cards
 * happen to fall that way. {@link parsePosition} checks the untrusted input,
 * {@link buildPosition} turns it into the content of a save file, which the
 * game server restores like any saved game.
 *
 * Unlike a scenario both seats are played by people (or by one person against
 * the Pseudo-AI), and either may be the active player. The game counts as
 * cheated, so it reaches neither the statistics nor the ratings.
 */

import type { CardDefinition } from '../types/cards.js';
import { isCharacterCard, isSiteCard } from '../types/cards.js';
import type { CardDefinitionId, PlayerId } from '../types/common.js';
import type { CharacterInPlay, GameState, PlayerState } from '../types/state.js';
import { Alignment, CardStatus } from '../types/index.js';
import { createGameQuickStart } from '../engine/init.js';
import { freshEndOfTurnPhaseState, freshSitePhaseState } from '../engine/state-factories.js';
import { recomputeDerived } from '../engine/recompute-derived.js';
import { accrueRevealedInstances } from '../engine/visibility.js';
import { addCardInPlay } from './placement.js';
import { cardPool, minter, phaseStateFor, placeCompanies, SCENARIO_HUMAN_ID, SCENARIO_OPPONENT_ID } from './build.js';
import type { ScenarioCharacter, ScenarioPhase } from './types.js';
import { ARAGORN, DAGGER_OF_WESTERNESSE, LEGOLAS, LORIEN, RIVENDELL } from '../card-ids.js';

const PHASES = ['untap', 'organization', 'long-event', 'site', 'end-of-turn'] as const;
type PositionPhase = ScenarioPhase | 'site' | 'end-of-turn';

/** A character of a position; `tapped` and `wounded` default to untapped. */
export interface TestCharacter extends ScenarioCharacter {
  readonly status: CardStatus;
}

/** One side of the table. Lists are in order: the first card of `playDeck` is drawn first. */
export interface TestSeat {
  readonly alignment: Alignment;
  readonly companies: readonly { readonly site: CardDefinitionId; readonly characters: readonly TestCharacter[] }[];
  readonly hand: readonly CardDefinitionId[];
  readonly sites: readonly CardDefinitionId[];
  readonly playDeck: readonly CardDefinitionId[];
  readonly discardPile: readonly CardDefinitionId[];
  readonly sideboard: readonly CardDefinitionId[];
  readonly cardsInPlay: readonly CardDefinitionId[];
}

/** A checked position. */
export interface TestPosition {
  readonly phase: PositionPhase;
  /** The seat whose turn it is: 0 is the player who asked, 1 the opponent. */
  readonly active: 0 | 1;
  readonly turn: number;
  readonly seed: number;
  /** Total of the next dice roll, 2-12; null leaves it to chance. */
  readonly nextRoll: number | null;
  readonly seats: readonly [TestSeat, TestSeat];
}

/** What a save file needs of a prepared position; see the game server's `GameSave`. */
export interface TestPositionSave {
  readonly state: Omit<GameState, 'cardPool'>;
  readonly nameToPlayerId: Readonly<Record<string, string>>;
}

/** More cards than any deck has. */
const MAX_LIST = 200;
/** Cards for a play deck left out, so that drawing doesn't end the game. */
const FILLER_DECK_SIZE = 30;

/** A card name without case, accents and punctuation. */
function plainName(name: string): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

let cardsByName: Map<string, string[]> | null = null;
function idsNamed(name: string): readonly string[] {
  if (!cardsByName) {
    cardsByName = new Map();
    for (const [id, card] of Object.entries(cardPool())) {
      const key = plainName(card.name);
      cardsByName.set(key, [...(cardsByName.get(key) ?? []), id]);
    }
  }
  return cardsByName.get(plainName(name)) ?? [];
}

/** The card types printed for each alignment, best first. */
const OWN_TYPES: Readonly<Record<Alignment, readonly string[]>> = {
  [Alignment.Wizard]: ['hero-'],
  [Alignment.Ringwraith]: ['minion-'],
  [Alignment.FallenWizard]: ['fallen-wizard-', 'hero-'],
  [Alignment.Balrog]: ['balrog-', 'minion-'],
};

/**
 * Which of several cards with one name a side means: its own alignment's
 * printing (a fallen wizard's is in The White Hand), else the first.
 */
function preferred(ids: readonly string[], alignment: Alignment): string | undefined {
  if (alignment === Alignment.FallenWizard) ids = [...ids].sort((a, b) => Number(b.startsWith('wh-')) - Number(a.startsWith('wh-')));
  for (const type of OWN_TYPES[alignment]) {
    const own = ids.find(id => cardPool()[id].cardType.startsWith(type));
    if (own) return own;
  }
  return ids[0];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads the parts of a position and collects what is wrong with them. */
class Reader {
  readonly problems: string[] = [];
  /** Alignment of the side being read, which decides between cards of one name. */
  private alignment = Alignment.Wizard;

  /** Refuse fields that would be ignored, such as a misspelt one. */
  fields(v: Record<string, unknown>, allowed: readonly string[], what: string): void {
    for (const key of Object.keys(v)) {
      if (!allowed.includes(key)) this.problems.push(`${what}: unknown field "${key}" (known: ${allowed.join(', ')})`);
    }
  }

  list(v: unknown, what: string): readonly unknown[] {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > MAX_LIST) {
      this.problems.push(`${what}: must be a list of at most ${MAX_LIST}`);
      return [];
    }
    return v;
  }

  /** A card by id or name, of the kind `fits` accepts. */
  card(v: unknown, what: string, kind = 'card', fits: (c: CardDefinition) => boolean = () => true): CardDefinitionId {
    if (typeof v !== 'string') {
      this.problems.push(`${what}: must be a card id or name`);
      return '' as CardDefinitionId;
    }
    const pool = cardPool();
    const id = preferred((Object.hasOwn(pool, v) ? [v] : idsNamed(v)).filter(c => fits(pool[c])), this.alignment);
    if (id !== undefined) return id as CardDefinitionId;
    this.problems.push(`${what}: no ${kind} "${v.slice(0, 80)}"`);
    return '' as CardDefinitionId;
  }

  cards(v: unknown, what: string): CardDefinitionId[] {
    return this.list(v, what).map((c, i) => this.card(c, `${what}[${i}]`));
  }

  sites(v: unknown, what: string): CardDefinitionId[] {
    return this.list(v, what).map((c, i) => this.card(c, `${what}[${i}]`, 'site', isSiteCard));
  }

  oneOf<T extends string>(v: unknown, values: readonly T[], fallback: T, what: string): T {
    if (v === undefined) return fallback;
    const found = values.find(x => x === v);
    if (found === undefined) this.problems.push(`${what}: must be one of ${values.join(', ')}`);
    return found ?? fallback;
  }

  whole(v: unknown, min: number, max: number, what: string): number | null {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) {
      this.problems.push(`${what}: must be a whole number from ${min} to ${max}`);
      return null;
    }
    return v;
  }

  character(v: unknown, what: string): TestCharacter {
    const c = isObject(v) ? v : { card: v };
    this.fields(c, ['card', 'status', 'items', 'hazards'], what);
    const status = this.oneOf(c.status, ['untapped', 'tapped', 'wounded'] as const, 'untapped', `${what}.status`);
    return {
      card: this.card(c.card, what, 'character', isCharacterCard),
      status: status === 'tapped' ? CardStatus.Tapped : status === 'wounded' ? CardStatus.Inverted : CardStatus.Untapped,
      items: this.cards(c.items, `${what}.items`),
      hazards: this.cards(c.hazards, `${what}.hazards`),
    };
  }

  seat(v: unknown, what: string): TestSeat {
    if (!isObject(v)) {
      this.problems.push(`${what}: must be an object`);
      return { alignment: Alignment.Wizard, companies: [], hand: [], sites: [], playDeck: [], discardPile: [], sideboard: [], cardsInPlay: [] };
    }
    this.fields(v, ['alignment', 'companies', 'hand', 'sites', 'playDeck', 'discardPile', 'sideboard', 'cardsInPlay'], what);
    this.alignment = this.oneOf(v.alignment, Object.values(Alignment), Alignment.Wizard, `${what}.alignment`);
    const companies = this.list(v.companies, `${what}.companies`).map((c, i) => {
      const at = `${what}.companies[${i}]`;
      const company = isObject(c) ? c : {};
      this.fields(company, ['site', 'characters'], at);
      const characters = this.list(company.characters, `${at}.characters`).map((ch, k) => this.character(ch, `${at}.characters[${k}]`));
      if (characters.length === 0) this.problems.push(`${at}: needs a character`);
      return { site: this.card(company.site, `${at}.site`, 'site', isSiteCard), characters };
    });
    if (companies.length === 0) this.problems.push(`${what}: needs a company`);
    return {
      alignment: this.alignment,
      companies,
      hand: this.cards(v.hand, `${what}.hand`),
      sites: this.sites(v.sites, `${what}.sites`),
      playDeck: v.playDeck === undefined
        ? Array.from({ length: FILLER_DECK_SIZE }, () => DAGGER_OF_WESTERNESSE)
        : this.cards(v.playDeck, `${what}.playDeck`),
      discardPile: this.cards(v.discardPile, `${what}.discardPile`),
      sideboard: this.cards(v.sideboard, `${what}.sideboard`),
      cardsInPlay: this.cards(v.cardsInPlay, `${what}.cardsInPlay`),
    };
  }
}

/** Read a position sent by a tester. Returns every problem found, or the position. */
export function parsePosition(raw: unknown): { readonly position: TestPosition } | { readonly problems: readonly string[] } {
  if (!isObject(raw)) return { problems: ['the position must be an object'] };
  const r = new Reader();
  r.fields(raw, ['phase', 'active', 'turn', 'seed', 'nextRoll', 'you', 'opponent'], 'position');
  const you = r.seat(raw.you, 'you');
  // A company somewhere out of the way, for a test about one side only.
  const away = you.companies.some(c => c.site === LORIEN) ? RIVENDELL : LORIEN;
  const opponent = r.seat(raw.opponent ?? { companies: [{ site: away, characters: [LEGOLAS] }] }, 'opponent');
  const position: TestPosition = {
    phase: r.oneOf(raw.phase, PHASES, 'organization', 'phase'),
    active: r.oneOf(raw.active, ['you', 'opponent'] as const, 'you', 'active') === 'you' ? 0 : 1,
    turn: r.whole(raw.turn, 1, 99, 'turn') ?? 2,
    seed: r.whole(raw.seed, 0, 2 ** 31 - 1, 'seed') ?? 1,
    nextRoll: r.whole(raw.nextRoll, 2, 12, 'nextRoll'),
    seats: [you, opponent],
  };
  return r.problems.length > 0 ? { problems: r.problems } : { position };
}

/** Build the save of a position for two players by name, the asking one first. */
export function buildPosition(position: TestPosition, names: readonly [string, string]): TestPositionSave {
  const ids: readonly [PlayerId, PlayerId] = [SCENARIO_HUMAN_ID, SCENARIO_OPPONENT_ID];
  const pool = cardPool();
  const quickSeat = (i: 0 | 1) => ({
    id: ids[i], name: names[i], alignment: position.seats[i].alignment,
    startingCharacters: [i === 0 ? ARAGORN : LEGOLAS], playDeck: [], siteDeck: [i === 0 ? RIVENDELL : LORIEN], sideboard: [],
  });
  const skeleton = createGameQuickStart({ players: [quickSeat(0), quickSeat(1)], seed: position.seed }, pool);
  const minters = [minter(ids[0] as string), minter(ids[1] as string)] as const;

  const seat = (i: 0 | 1): PlayerState => {
    const s = position.seats[i];
    const own = minters[i];
    const placed = placeCompanies(ids[i], s.companies, own, minters[1 - i]);
    const characters: Record<string, CharacterInPlay> = { ...placed.characters };
    placed.companies.forEach((company, c) => company.characters.forEach((id, k) => {
      characters[id as string] = { ...characters[id as string], status: s.companies[c].characters[k].status };
    }));
    return {
      ...skeleton.players[i],
      companies: placed.companies,
      characters,
      hand: s.hand.map(own.card),
      siteDeck: s.sites.map(own.card),
      playDeck: s.playDeck.map(own.card),
      discardPile: s.discardPile.map(own.card),
      sideboard: s.sideboard.map(own.card),
    };
  };

  const { phase } = position;
  let state: GameState = {
    ...skeleton,
    players: [seat(0), seat(1)],
    activePlayer: ids[position.active],
    startingPlayer: ids[0],
    phaseState: phase === 'site' ? freshSitePhaseState() : phase === 'end-of-turn' ? freshEndOfTurnPhaseState() : phaseStateFor(phase),
    turnNumber: position.turn,
    cheatRollTotal: position.nextRoll,
    cheated: true,
  };
  for (const i of [0, 1] as const) {
    for (const card of position.seats[i].cardsInPlay) state = addCardInPlay(state, i, card);
  }
  const { cardPool: _pool, ...saved } = recomputeDerived(accrueRevealedInstances(state));
  return { state: saved, nameToPlayerId: { [names[0].toLowerCase()]: ids[0], [names[1].toLowerCase()]: ids[1] } };
}
