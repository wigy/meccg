import { describe, test, expect } from 'vitest';
import { extractRuleRefs } from '../rule-refs.js';

describe('extractRuleRefs', () => {
  test('single reference', () => {
    expect(extractRuleRefs('Not allowed by rule 10.16')).toEqual(['10.16']);
    expect(extractRuleRefs('(rule 5.21)')).toEqual(['5.21']);
  });
  test('multiple references in order', () => {
    expect(extractRuleRefs('see rule 10.16 and CoE 8.36, then rule 2.1')).toEqual(['10.16', '8.36', '2.1']);
  });
  test('case variations', () => {
    expect(extractRuleRefs('Rule 1.5, RULES 2.3, coe 4.4')).toEqual(['1.5', '2.3', '4.4']);
  });
  test('alphanumeric ids', () => {
    expect(extractRuleRefs('Rule 1.3.W1 applies')).toEqual(['1.3.W1']);
  });
  test('duplicates removed', () => {
    expect(extractRuleRefs('rule 10.16; again rule 10.16')).toEqual(['10.16']);
  });
  test('no reference', () => {
    expect(extractRuleRefs('Cannot play: no target')).toEqual([]);
  });
  test('bare number is not a reference', () => {
    expect(extractRuleRefs('it costs 10.16 points')).toEqual([]);
  });
});
