/**
 * @module cli/sealed-decks
 *
 * Does the sealed deck builder pick well? Each pool is built into a deck twice:
 * by card popularity and by random preferences. The two decks play each other
 * with the same agent, in both seats with the same seed. Both are legal, of
 * minimum size and full of characters, so only the choice of cards differs.
 *
 * Usage:
 *   npm run sealed-decks -w @meccg/sim -- --mode le-4le [--pools 20] [--agent heuristic] [--seed 1]
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  SEALED_MODES, buildSealedDeck, createRng, loadCardPool, nextInt, nextRng, openProduct, popularityKey,
} from '@meccg/shared';
import type { CardPopularity, GroupPopularity, PopularityGroup, SealedModeId } from '@meccg/shared';
import { DECK_ALIGNMENT_MAP, expandEntries, favouriteIds } from '../decks.js';
import type { DeckEntry, DeckFile, LoadedDeck } from '../decks.js';
import { playGame } from '../runner.js';
import { cliPreamble, numberFlag, resolveAgent, stringFlag } from './common.js';

const USAGE = `sealed-decks — sealed decks built by card popularity against randomly chosen ones

Options:
  --mode <id>          ${Object.keys(SEALED_MODES).join(', ')} (required)
  --pools <n>          pools to open; each plays two games (default 20)
  --agent <spec>       the agent in both seats (default heuristic)
  --popularity <path>  statistics file (default ~/.meccg/card-popularity.json)
  --seed <n>           seed of the first pool (default 1)
  --max-decisions <n>  give up on a game after this many decisions (default 8000)
`;

const args = cliPreamble(USAGE);
const modeId = stringFlag(args, 'mode') as SealedModeId | undefined;
if (!modeId || !Object.hasOwn(SEALED_MODES, modeId)) {
  console.error(USAGE);
  process.exit(1);
}
const { alignment, products } = SEALED_MODES[modeId];
const pools = numberFlag(args, 'pools', 20);
const firstSeed = numberFlag(args, 'seed', 1);
const maxDecisions = numberFlag(args, 'max-decisions', 8000);
const agentSpec = stringFlag(args, 'agent') ?? 'heuristic';
const popularityFile = stringFlag(args, 'popularity') ?? path.join(os.homedir(), '.meccg', 'card-popularity.json');
const popularity = JSON.parse(fs.readFileSync(popularityFile, 'utf-8')) as CardPopularity;
const cardPool = loadCardPool();

/** Statistics in which every card has a random score. */
function randomPopularity(seed: number): CardPopularity {
  let rng = createRng(seed);
  const cards: Record<string, number> = {};
  for (const def of Object.values(cardPool)) [cards[popularityKey(def)], rng] = nextRng(rng);
  const group: GroupPopularity = { players: 0, cards, unseen: {} };
  return {
    builtAt: '', decks: 0,
    groups: { hero: group, minion: group, 'fallen-wizard': group, balrog: group, hazards: group } satisfies Record<PopularityGroup, GroupPopularity>,
  };
}

/** Build a deck in the form the runner takes. */
function build(opened: Parameters<typeof buildSealedDeck>[0], by: CardPopularity, name: string): LoadedDeck {
  const cards = buildSealedDeck(opened, alignment, by, cardPool);
  const entries = (list: typeof cards.pool): DeckEntry[] => [...list];
  const file: DeckFile = {
    id: name, name, alignment,
    pool: entries(cards.pool),
    deck: {
      characters: entries(cards.deck.characters), hazards: entries(cards.deck.hazards), resources: entries(cards.deck.resources),
    },
    sites: entries(cards.sites),
    sideboard: entries(cards.sideboard),
  };
  return {
    id: name, name, approved: false, alignment: DECK_ALIGNMENT_MAP[alignment], alignmentLabel: alignment,
    draftPool: expandEntries(file.pool),
    favourites: favouriteIds(file.pool),
    playDeck: [...expandEntries(file.deck.characters), ...expandEntries(file.deck.resources), ...expandEntries(file.deck.hazards)],
    siteDeck: expandEntries(file.sites),
    sideboard: expandEntries(file.sideboard ?? []),
    file,
  };
}

const tally = { popular: 0, random: 0, draw: 0, unfinished: 0 };
for (let seed = firstSeed; seed < firstSeed + pools; seed++) {
  // `openProduct` needs well-spread seeds.
  let rng = createRng(seed);
  const opened = products.flatMap(product => {
    let packSeed: number;
    [packSeed, rng] = nextInt(rng, 2 ** 32);
    return openProduct(product, packSeed);
  });
  const popular = build(opened, popularity, 'popular');
  const random = build(opened, randomPopularity(seed), 'random');
  for (const popularSeat of [0, 1]) {
    const { result, winnerIndex } = playGame({
      agents: [resolveAgent(agentSpec), resolveAgent(agentSpec)],
      decks: popularSeat === 0 ? [popular, random] : [random, popular],
      seed, maxDecisions, gameLength: 'sealed',
    });
    if (result.outcome !== 'completed') tally.unfinished++;
    else if (winnerIndex === null) tally.draw++;
    else if (winnerIndex === popularSeat) tally.popular++;
    else tally.random++;
    if (result.outcome !== 'completed') console.log(`pool ${seed}: ${result.outcome} after ${result.decisions} decisions ${JSON.stringify((result as { error?: unknown }).error ?? '')}`);
  }
}
console.log(JSON.stringify({ modeId, agent: agentSpec, ...tally }));
