/**
 * @module apprentice.test
 *
 * The expert-iteration apprentice (item C1 of
 * specs/2026-12-01-ai-player-improvement-plan.md): card vectors come from
 * printed content, the TS forward pass matches the PyTorch trainer on the
 * committed fixture, the exporter's targets address the right candidates,
 * and the apprentice plays legal moves. Whether it plays *well* is a gate's
 * question.
 *
 * The fixture `test-fixtures/apprentice-mini-weights.json` is a `--dims mini`
 * net trained on a two-game smoke export; regenerate it with
 * `train/train_exit.py --dims mini` if the feature spec, the content layout
 * or the network changes. Reprinting a card the fixture's samples reference
 * is not one of those: each fixture carries the content rows the trainer
 * read, so the self-test stays a runtime-parity check.
 */

import { describe, test, expect } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { loadCardPool } from '@meccg/shared';
import type { CardDefinition } from '@meccg/shared';
import {
  buildCardVocab, buildCardContentTable, cardContentVector, CARD_CONTENT_NAMES, CARD_CONTENT_WIDTH,
} from './features/index.js';
import {
  loadApprenticeModel, buildApprenticeModel, runApprenticeSelfTest, createApprenticeAgent,
} from './agents/apprentice-agent.js';
import type { ApprenticeWeightsFile } from './agents/apprentice-agent.js';
import { createMcAgent, shortlist } from './agents/mc-agent.js';
import { createHeuristicAgent } from './agents/heuristic-agent.js';
import { rootTargets, heuristicPrior, PRIOR_WIDTH } from './exit-data.js';
import { playGame } from './runner.js';
import { loadDeck } from './decks.js';
import type { Agent, AgentContext, AgentDecision } from './types.js';

const FIXTURE = path.join(__dirname, '..', 'test-fixtures', 'apprentice-mini-weights.json');
/** A mini net that also reads Heuristics 1's prior (`priorWidth` 3). */
const PRIOR_FIXTURE = path.join(__dirname, '..', 'test-fixtures', 'apprentice-prior-mini-weights.json');
const ENCODING_FIXTURES = {
  id: path.join(__dirname, '..', 'test-fixtures', 'apprentice-id-mini-weights.json'),
  both: path.join(__dirname, '..', 'test-fixtures', 'apprentice-both-mini-weights.json'),
} as const;
const POOL = loadCardPool();
const DECKS: [ReturnType<typeof loadDeck>, ReturnType<typeof loadDeck>] =
  [loadDeck('challenge-deck-a'), loadDeck('challenge-deck-b')];

describe('card content vectors', () => {
  test('one row per vocabulary index, row 0 empty, every row the declared width', () => {
    const vocab = buildCardVocab(POOL);
    const table = buildCardContentTable(POOL, vocab);
    expect(table).toHaveLength(vocab.size + 1);
    expect(table[0].every(v => v === 0)).toBe(true);
    for (const row of table) expect(row).toHaveLength(CARD_CONTENT_WIDTH);
    expect(CARD_CONTENT_NAMES).toHaveLength(CARD_CONTENT_WIDTH);
  });

  test('a card is described by what is printed on it', () => {
    // Cave-drake: a two-strike dragon creature keyed to wilderness, whose
    // attacker chooses defending characters.
    const row = cardContentVector(POOL['tw-020']);
    const at = (name: string): number => row[CARD_CONTENT_NAMES.indexOf(name)];
    expect(at('type:hazard-creature')).toBe(1);
    expect(at('type:hero-character')).toBe(0);
    expect(at('strikes')).toBeCloseTo(2 / 5);
    expect(at('prowess')).toBeCloseTo(10 / 10);
    expect(at('race:dragon')).toBe(1);
    expect(at('keyed-region:wilderness')).toBe(1);
    expect(at('effect:combat-attacker-chooses-defenders')).toBe(1);
  });
});

describe('the apprentice network', () => {
  test('the TS forward pass reproduces the trainer on the fixture', () => {
    const model = loadApprenticeModel(FIXTURE, POOL);
    expect(runApprenticeSelfTest(model)).toBeLessThan(1e-4);
  });

  test('a net that reads the prior reproduces the trainer too', () => {
    const model = loadApprenticeModel(PRIOR_FIXTURE, POOL);
    expect(model.file.priorWidth).toBe(PRIOR_WIDTH);
    expect(runApprenticeSelfTest(model)).toBeLessThan(1e-4);
  });

  test.each(['id', 'both'] as const)('a net with %s card vectors reproduces the trainer too', encoding => {
    const model = loadApprenticeModel(ENCODING_FIXTURES[encoding], POOL);
    expect(model.file.cardEncoding).toBe(encoding);
    expect(model.cardId).not.toBeNull();
    expect(model.cardLin === null).toBe(encoding === 'id');
    expect(runApprenticeSelfTest(model)).toBeLessThan(1e-4);
  });

  test('editing a card the samples reference is not mistaken for forward-pass drift', () => {
    // The self-test asks whether this forward pass reproduces the trainer, so
    // it replays on the rows the trainer read. Reprinting a sampled card —
    // Saruman's Palantír ability becoming a tap action, say — changes what the
    // agent sees at the table, which is the point of content vectors, and must
    // not read as the two runtimes disagreeing.
    const file = JSON.parse(fs.readFileSync(PRIOR_FIXTURE, 'utf-8')) as ApprenticeWeightsFile;
    const sampled = Object.keys(file.selfTestContent ?? {}).map(Number);
    expect(sampled.length).toBeGreaterThan(0);
    const vocab = buildCardVocab(POOL);
    // Row `i` of the content table describes vocabulary index `i`; index 0 is
    // "no card", so a sampled index `i > 0` is `vocab.ids[i - 1]`.
    const edited = sampled.find(index => index > 0)!;
    const id = vocab.ids[edited - 1];
    // Any reprint that moves a content column will do, and `unique` is a
    // column of every card type's row. Read untyped, the way the content
    // vector itself reads a definition: not every card type declares it.
    const printed = POOL[id] as unknown as Record<string, unknown>;
    const reprint = { ...printed, unique: printed.unique !== true } as unknown as CardDefinition;
    const pool: Record<string, CardDefinition> = { ...POOL, [id]: reprint };
    expect(cardContentVector(reprint)).not.toEqual(cardContentVector(POOL[id]));
    expect(runApprenticeSelfTest(buildApprenticeModel(file, pool, vocab))).toBeLessThan(1e-4);
  });

  test('a self-test content row of the wrong width is refused', () => {
    const file = JSON.parse(fs.readFileSync(PRIOR_FIXTURE, 'utf-8')) as ApprenticeWeightsFile;
    const broken = { ...file, selfTestContent: { ...file.selfTestContent, 1: [0, 1, 2] } };
    expect(() => runApprenticeSelfTest(buildApprenticeModel(broken, POOL)))
      .toThrow(/content row 1 is 3 wide/);
  });

  test('plays a game returning only legal actions', () => {
    const run = playGame({
      agents: [createApprenticeAgent(FIXTURE), createHeuristicAgent()],
      decks: DECKS,
      seed: 4242,
      maxDecisions: 300,
    });
    // The runner ends the game as an engine error if an agent returns an
    // action outside the legal set.
    expect(run.result.outcome === 'completed' || run.result.outcome === 'decision-limit').toBe(true);
  }, 120_000);

  test('with a candidate cap it picks only from Heuristics 1\'s shortlist', () => {
    const apprentice = createApprenticeAgent(FIXTURE, { maxCandidates: 2 });
    const h1 = createHeuristicAgent();
    let checked = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const decision = apprentice.chooseAction(context);
        if (decision.considered) {
          expect(shortlist(context, h1, 2)).toContain(decision.action);
          checked++;
        }
        return decision;
      },
    };
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 4243, maxDecisions: 200 });
    expect(checked).toBeGreaterThan(0);
  }, 120_000);
});

describe('Heuristics 1 prior', () => {
  test('one row per candidate: weight share, tie flag, rank', () => {
    let checked = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const prior = heuristicPrior(context);
        expect(prior).toHaveLength(context.view.legalActions.length);
        const weighed = prior.filter(row => row[0] !== 0 || row[1] !== 0 || row[2] !== 0);
        if (weighed.length >= 2) {
          for (const row of prior) {
            expect(row).toHaveLength(PRIOR_WIDTH);
            expect(row[0]).toBeLessThanOrEqual(1);
            expect(row[2]).toBeGreaterThanOrEqual(0);
            expect(row[2]).toBeLessThanOrEqual(1);
          }
          // The top-ranked candidate carries the largest weight and the tie flag.
          const top = prior.find(row => row[2] === 1)!;
          expect(top[1]).toBe(1);
          expect(top[0]).toBe(Math.max(...prior.map(row => row[0])));
          // Asking again gives the same answer: the prior has no state.
          expect(heuristicPrior(context)).toEqual(prior);
          checked++;
        }
        return createHeuristicAgent().chooseAction(context);
      },
    };
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 91, maxDecisions: 120 });
    expect(checked).toBeGreaterThan(0);
  }, 120_000);
});

describe('expert-iteration targets', () => {
  test('root targets address the searched candidates in the view', () => {
    const mc = createMcAgent({ rollouts: 2, maxCandidates: 4, horizonTurns: 1 });
    let checked = 0;
    const probe: Agent = {
      name: 'probe',
      chooseAction(context: AgentContext): AgentDecision {
        const decision = mc.chooseAction(context);
        const targets = rootTargets(context, decision);
        if (decision.search && targets.length >= 2 && checked < 5) {
          for (const [index, mean, count] of targets) {
            const searched = decision.search.actions.indexOf(context.view.legalActions[index].action);
            expect(searched).toBeGreaterThanOrEqual(0);
            expect(mean).toBe(decision.search.means[searched]);
            expect(count).toBe(decision.search.counts[searched]);
          }
          checked++;
        }
        return decision;
      },
    };
    playGame({ agents: [probe, createHeuristicAgent()], decks: DECKS, seed: 77, maxDecisions: 120 });
    expect(checked).toBeGreaterThan(0);
  }, 300_000);
});
