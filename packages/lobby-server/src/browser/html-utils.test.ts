/**
 * @module html-utils.test
 *
 * `escapeHtml` must make untrusted text safe in element content and in
 * attribute values quoted with either `"` or `'`.
 */

import { describe, test, expect } from 'vitest';
import { escapeHtml } from './html-utils.js';

describe('escapeHtml', () => {
  test('escapes the HTML-significant characters', () => {
    expect(escapeHtml('<a href="x">&</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
  });

  test("escapes ' as &#39;", () => {
    expect(escapeHtml("Elrond's 'company'")).toBe('Elrond&#39;s &#39;company&#39;');
  });
});
