/**
 * @module card-effect-types-integrity
 *
 * Drift guard for card effect `type` strings. A mistyped type in card JSON
 * silently does nothing, and a type missing from the DSL doc or the engine
 * goes unnoticed. This keeps card JSON, `types/effects.ts` (`CardEffect`),
 * `docs/card-effects-dsl.md` and the engine source in agreement.
 */

import { describe, test, expect } from 'vitest';
import { pool, collectUsedEffectTypes, declaredEffectTypes, readDslDoc, engineSourceText } from './test-helpers.js';

const used = collectUsedEffectTypes(pool);

describe('Card effect type integrity', () => {
  test('every used effect type is declared in CardEffect', () => {
    const declared = declaredEffectTypes();
    const bad = [...used].filter(([t]) => !declared.has(t)).map(([t, ids]) => `"${t}" used by ${ids.join(', ')}`);
    expect(bad).toEqual([]);
  });

  test('every used effect type is documented in the DSL doc', () => {
    const doc = readDslDoc();
    const missing = [...used.keys()].filter(t => !doc.includes(`"type": "${t}"`) && !new RegExp(`^#+\\s.*\\b${t}\\b`, 'm').test(doc));
    expect(missing.map(t => `"${t}" (cards: ${used.get(t)!.join(', ')})`)).toEqual([]);
  });

  test('every used effect type is referenced by engine source', () => {
    const src = engineSourceText();
    const missing = [...used.keys()].filter(t => !src.includes(`'${t}'`) && !src.includes(`"${t}"`));
    expect(missing.map(t => `"${t}" (cards: ${used.get(t)!.join(', ')})`)).toEqual([]);
  });
});
