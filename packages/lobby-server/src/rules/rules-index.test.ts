/**
 * @module rules/rules-index.test
 *
 * Unit tests for the rules parser and search, on a small fixture and on the
 * real `docs/coe-rules.md`.
 */

import * as fs from 'fs';
import * as path from 'path';
import { describe, test, expect } from 'vitest';
import { parseRules, searchRules } from './rules-index.js';

const FIXTURE = `# Title

**9.9** Preamble rule that must be ignored.

## 1. Getting Ready

**1.3.2** The total mind of all agents cannot exceed 36.

**1.3.W1** **[HERO]** A Wizard player's avatar must be a Wizard.
- first bullet
- second bullet

### 1.I. Sub heading

## 2. The Turn

**1.3.3** Hazard limit applies to each company.

**2.1** The hazard limit is reached when the hazard limit counter is full.
`;

describe('parseRules', () => {
  const rules = parseRules(FIXTURE);

  test('ignores the preamble and reads ids and sections', () => {
    expect(rules.map(r => r.id)).toEqual(['1.3.2', '1.3.W1', '1.3.3', '2.1']);
    expect(rules[0].section).toBe('1. Getting Ready');
    expect(rules[2].section).toBe('2. The Turn');
  });

  test('extracts the tag and keeps bullet continuation', () => {
    expect(rules[1].tag).toBe('HERO');
    expect(rules[1].text).toBe("A Wizard player's avatar must be a Wizard.\n- first bullet\n- second bullet");
    expect(rules[0].tag).toBeUndefined();
  });

  test('a ### subheading ends the rule and does not change the section', () => {
    expect(rules[1].text).not.toContain('###');
    expect(rules.every(r => !r.text.includes('Sub heading'))).toBe(true);
    expect(rules[1].section).toBe('1. Getting Ready');
  });
});

describe('searchRules', () => {
  const rules = parseRules(FIXTURE);

  test('number query puts the exact id first, then children', () => {
    const more = parseRules(`## S\n\n**1.3** Parent rule.\n\n**1.3.1** Child.\n\n**1.30** Other.\n`);
    expect(searchRules(more, '1.3').map(r => r.id)).toEqual(['1.3', '1.3.1']);
  });

  test('word query needs all words and ranks early matches first', () => {
    expect(searchRules(rules, 'hazard limit').map(r => r.id)).toEqual(['1.3.3', '2.1']);
    expect(searchRules(rules, 'hazard avatar')).toEqual([]);
    expect(searchRules(rules, 'getting ready').map(r => r.id)).toEqual(['1.3.2', '1.3.W1']);
  });

  test('ranks matches in the id or first 80 characters above later ones', () => {
    const entries = parseRules(`## S\n\n**1.1** ${'x '.repeat(50)} hazard\n\n**1.2** hazard first\n`);
    expect(searchRules(entries, 'hazard').map(r => r.id)).toEqual(['1.2', '1.1']);
  });

  test('respects the limit', () => {
    expect(searchRules(rules, 'the', 1)).toHaveLength(1);
  });
});

describe('real rulebook', () => {
  const md = fs.readFileSync(path.join(__dirname, '../../../../docs/coe-rules.md'), 'utf-8');
  const rules = parseRules(md);

  test('contains known ids and no empty text', () => {
    const ids = rules.map(r => r.id);
    expect(ids).toContain('1.3.2');
    expect(ids).toContain('10.3');
    expect(ids).toContain('g.hav.3');
    expect(rules.every(r => r.text.length > 0)).toBe(true);
  });
});
