/**
 * @module explain-position.test
 *
 * The one-shot explain process behind the replay viewer's Ask AI: argument
 * parsing, a fixture log record explained for a seat, and the failure outcomes
 * the lobby turns into an error exit.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { setEngineConsoleLog } from '@meccg/shared';
import { explainPosition, parseExplainArgs } from './explain-position.js';

setEngineConsoleLog(false);

let dir: string;
let seat: string;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meccg-explain-position-'));
  // Read straight from the sim sources: the built package does not ship the JSON.
  const scenario = JSON.parse(fs.readFileSync(
    path.join(__dirname, '../../sim/src/ai/h2/scenarios/combat/assign-two-strikes.json'), 'utf-8',
  )) as { actingPlayer: string; state: unknown };
  seat = scenario.actingPlayer;
  const entry = {
    ts: new Date(0).toISOString(), event: 'state', stateSeq: 7, turn: 1, phase: 'combat',
    activePlayer: seat, state: scenario.state,
  };
  fs.writeFileSync(path.join(dir, 'fixture-1.jsonl'), JSON.stringify(entry) + '\n');
  process.env.GAME_LOG_DIR = dir;
});

afterAll(() => {
  delete process.env.GAME_LOG_DIR;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('parseExplainArgs', () => {
  test('reads every flag', () => {
    expect(parseExplainArgs(['--game', 'g-1', '--seq', '12', '--seat', 'p2', '--agent', 'mc:ms=2000/turns=2']))
      .toEqual({ game: 'g-1', seq: 12, seat: 'p2', agent: 'mc:ms=2000/turns=2' });
  });

  test('rejects a missing flag or a non-numeric seq', () => {
    expect(() => parseExplainArgs(['--seq', '1', '--seat', 'p1', '--agent', 'h2'])).toThrow('--game');
    expect(() => parseExplainArgs(['--game', 'g', '--seq', 'x', '--seat', 'p1', '--agent', 'h2'])).toThrow('--seq');
    expect(() => parseExplainArgs(['--game', 'g', '--seq', '1', '--agent', 'h2'])).toThrow('--seat');
    expect(() => parseExplainArgs(['--game', 'g', '--seq', '1', '--seat', 'p1'])).toThrow('--agent');
  });
});

describe('explainPosition', () => {
  const base = (over: Record<string, string> = {}): string[] => {
    const a = { game: 'fixture-1', seq: '7', seat, agent: 'heuristic', ...over };
    return ['--game', a.game, '--seq', a.seq, '--seat', a.seat, '--agent', a.agent];
  };

  test('a fixture record explains with non-empty lines', () => {
    const out = explainPosition(base());
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.agent).toBe('heuristic');
      expect(out.lines.length).toBeGreaterThan(0);
      expect(out.elapsedMs).toBeGreaterThanOrEqual(0);
    }
  });

  test('an unknown seq fails without leaking the log path', () => {
    const out = explainPosition(base({ seq: '99' }));
    expect(out.ok).toBe(false);
    if (!out.ok) {
      expect(out.message).toContain('stateSeq 99');
      expect(out.message).not.toContain(dir);
    }
  });

  test('an unknown seat fails', () => {
    expect(explainPosition(base({ seat: 'nobody' }))).toEqual({ ok: false, message: 'no seat "nobody" in this game' });
  });

  test('bad arguments and an unknown agent fail', () => {
    expect(explainPosition([]).ok).toBe(false);
    expect(explainPosition(base({ agent: 'no-such-agent' })).ok).toBe(false);
  });
});
