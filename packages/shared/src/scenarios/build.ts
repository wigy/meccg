/**
 * @module scenarios/build
 *
 * Turns a {@link ScenarioDefinition} into a playable {@link GameState}.
 *
 * The skeleton comes from the engine's own game creation
 * (`createGameQuickStart`, which yields a valid turn-1 state with every field
 * at its starting value). Both seats' cards are then placed from the scenario
 * data with owner-prefixed instance ids (`p1-3`, `p2-0`, ...), the way the
 * engine mints them, so `ownerOf` works for every card. The human is seat
 * `p1` and the active player; the opponent (`p2`) is a fixed passive seat
 * played by the game server's ScenarioController.
 *
 * The result is deterministic: it depends only on the definition (the game id
 * is derived from the scenario id; the server replaces it with a unique one).
 */

import type { CardDefinition } from '../types/cards.js';
import type { CardDefinitionId, CardInstanceId, CompanyId } from '../types/common.js';
import type { PlayerId } from '../types/common.js';
import type { GameState, CardInstance, CharacterInPlay, Company, PlayerState, ItemInPlay } from '../types/state.js';
import { Alignment, CardStatus, Phase } from '../types/index.js';
import { loadCardPool } from '../data/index.js';
import { createGameQuickStart } from '../engine/init.js';
import { freshCharacterInPlay, freshUntapPhaseState } from '../engine/state-factories.js';
import { recomputeDerived } from '../engine/recompute-derived.js';
import { accrueRevealedInstances } from '../engine/visibility.js';
import { addCardInPlay, addCardToHand } from './placement.js';
import type { ScenarioCompany, ScenarioDefinition, ScenarioPhase } from './types.js';
import { ARAGORN, LEGOLAS, DAGGER_OF_WESTERNESSE, RIVENDELL, LORIEN } from '../card-ids.js';

/** Seat of the human player in every scenario. */
export const SCENARIO_HUMAN_ID = 'p1' as PlayerId;
/** Seat of the passive opponent in every scenario. */
export const SCENARIO_OPPONENT_ID = 'p2' as PlayerId;

/** Options for {@link buildScenarioState}. */
export interface BuildScenarioOptions {
  /** Display name of the human seat. Defaults to `You`. */
  readonly humanName?: string;
  /** Display name of the opponent seat. Defaults to `Opponent`. */
  readonly opponentName?: string;
}

/** Cards in the opponent's hand and play deck: harmless, the passive opponent never plays them. */
const OPPONENT_FILLER = DAGGER_OF_WESTERNESSE;
const OPPONENT_HAND_SIZE = 8;
const OPPONENT_DECK_SIZE = 20;

let cachedPool: Readonly<Record<string, CardDefinition>> | null = null;
/** The card pool, loaded once. */
export function cardPool(): Readonly<Record<string, CardDefinition>> {
  cachedPool ??= loadCardPool();
  return cachedPool;
}

/** Mints the cards of one seat; see {@link minter}. */
export interface Minter {
  readonly card: (definitionId: CardDefinitionId) => CardInstance;
  readonly id: () => CardInstanceId;
}

/** Hands out `<playerId>-<n>` instance ids for one seat. */
export function minter(prefix: string): Minter {
  let counter = 0;
  const id = (): CardInstanceId => `${prefix}-${counter++}` as CardInstanceId;
  return { id, card: definitionId => ({ instanceId: id(), definitionId }) };
}

/** The starting phase state of a scenario. */
export function phaseStateFor(phase: ScenarioPhase): GameState['phaseState'] {
  switch (phase) {
    case 'untap':
      return freshUntapPhaseState();
    case 'long-event':
      return { phase: Phase.LongEvent };
    case 'organization':
      return {
        phase: Phase.Organization,
        characterPlayedThisTurn: false,
        sideboardFetchedThisTurn: 0,
        sideboardFetchDestination: null,
      } as GameState['phaseState'];
  }
}

/**
 * Place a seat's companies: their sites, characters, items and attached
 * hazards. Hazards come from the other side of the table, so `other` mints
 * them.
 */
export function placeCompanies(
  playerId: PlayerId,
  setups: readonly ScenarioCompany[],
  own: Minter,
  other: Minter,
): { companies: Company[]; characters: Record<string, CharacterInPlay> } {
  const characters: Record<string, CharacterInPlay> = {};
  const companies = setups.map((c, index): Company => {
    const site = own.card(c.site);
    const ids: CardInstanceId[] = [];
    for (const ch of c.characters) {
      const card = own.card(ch.card);
      ids.push(card.instanceId);
      const items: ItemInPlay[] = (ch.items ?? []).map(item => ({ ...own.card(item), status: CardStatus.Untapped }));
      const base = freshCharacterInPlay(card, 'general', items);
      characters[card.instanceId as string] = {
        ...base, hazards: (ch.hazards ?? []).map(h => ({ ...other.card(h), status: CardStatus.Untapped })),
      };
    }
    return {
      id: `company-${playerId as string}-${index}` as CompanyId,
      characters: ids,
      currentSite: { ...site, status: CardStatus.Untapped },
      siteCardOwned: true,
      destinationSite: null,
      movementPath: [],
      moved: false,
      siteOfOrigin: null,
      onGuardCards: [],
      hazards: [],
    };
  });
  return { companies, characters };
}

/**
 * Check a scenario's data without building it. Returns a list of problems
 * (empty when valid): unknown card ids, an empty company, a missing haven.
 */
export function validateScenario(def: ScenarioDefinition): string[] {
  const pool = cardPool();
  const problems: string[] = [];
  const known = (id: CardDefinitionId, what: string): void => {
    if (!pool[id as string]) problems.push(`${what}: unknown card ${id as string}`);
  };
  const { setup } = def;
  if (setup.companies.length === 0) problems.push('no companies');
  for (const [i, company] of setup.companies.entries()) {
    known(company.site, `company ${i} site`);
    if (company.characters.length === 0) problems.push(`company ${i} has no characters`);
    for (const ch of company.characters) {
      known(ch.card, `company ${i} character`);
      for (const item of ch.items ?? []) known(item, `${ch.card as string} item`);
      for (const hz of ch.hazards ?? []) known(hz, `${ch.card as string} hazard`);
    }
  }
  for (const id of setup.hand) known(id, 'hand');
  for (const id of setup.sites) known(id, 'sites');
  for (const id of setup.playDeck) known(id, 'play deck');
  for (const id of setup.cardsInPlay ?? []) known(id, 'cards in play');
  return problems;
}

/**
 * Build the starting {@link GameState} of a scenario.
 *
 * @throws Error when the definition fails {@link validateScenario}.
 */
export function buildScenarioState(def: ScenarioDefinition, opts: BuildScenarioOptions = {}): GameState {
  const problems = validateScenario(def);
  if (problems.length > 0) throw new Error(`Invalid scenario '${def.id}': ${problems.join('; ')}`);
  const { setup } = def;
  const pool = cardPool();

  // The engine's own game creation provides the skeleton; the seats' cards
  // are replaced below with the scenario's.
  const skeleton = createGameQuickStart({
    players: [
      {
        id: SCENARIO_HUMAN_ID, name: opts.humanName ?? 'You', alignment: Alignment.Wizard,
        startingCharacters: [ARAGORN], playDeck: [], siteDeck: [RIVENDELL], sideboard: [],
      },
      {
        id: SCENARIO_OPPONENT_ID, name: opts.opponentName ?? 'Opponent', alignment: Alignment.Wizard,
        startingCharacters: [LEGOLAS], playDeck: [], siteDeck: [LORIEN], sideboard: [],
      },
    ],
    seed: def.seed,
  }, pool);

  const human = minter(SCENARIO_HUMAN_ID as string);
  const opponent = minter(SCENARIO_OPPONENT_ID as string);

  // Human: companies, characters, items and attached hazards.
  const { companies, characters } = placeCompanies(SCENARIO_HUMAN_ID, setup.companies, human, opponent);

  const humanPlayer: PlayerState = {
    ...skeleton.players[0],
    hand: [],
    playDeck: setup.playDeck.map(human.card),
    siteDeck: setup.sites.map(human.card),
    companies,
    characters,
  };

  // Opponent: one company at a haven the human is not at (so the two never
  // share a site), a filler hand and deck. It only ever passes.
  const oppLeader = opponent.card(LEGOLAS);
  const humanSites = new Set(setup.companies.map(c => c.site));
  const oppSite = opponent.card(humanSites.has(LORIEN) ? RIVENDELL : LORIEN);
  const opponentPlayer: PlayerState = {
    ...skeleton.players[1],
    hand: Array.from({ length: OPPONENT_HAND_SIZE }, () => opponent.card(OPPONENT_FILLER)),
    playDeck: Array.from({ length: OPPONENT_DECK_SIZE }, () => opponent.card(OPPONENT_FILLER)),
    siteDeck: [],
    companies: [{
      id: `company-${SCENARIO_OPPONENT_ID as string}-0` as CompanyId,
      characters: [oppLeader.instanceId],
      currentSite: { ...oppSite, status: CardStatus.Untapped },
      siteCardOwned: true,
      destinationSite: null,
      movementPath: [],
      moved: false,
      siteOfOrigin: null,
      onGuardCards: [],
      hazards: [],
    }],
    characters: { [oppLeader.instanceId as string]: freshCharacterInPlay(oppLeader) },
  };

  let state: GameState = {
    ...skeleton,
    gameId: `scenario-${def.id}`,
    players: [humanPlayer, opponentPlayer],
    activePlayer: SCENARIO_HUMAN_ID,
    startingPlayer: SCENARIO_HUMAN_ID,
    phaseState: phaseStateFor(setup.phase),
    turnNumber: 1,
  };

  for (const defId of setup.hand) state = addCardToHand(state, 0, defId, human.id());
  for (const defId of setup.cardsInPlay ?? []) state = addCardInPlay(state, 0, defId);

  return recomputeDerived(accrueRevealedInstances(state));
}
