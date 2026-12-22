/**
 * @module rules/rules-index
 *
 * Pure parser and search for the Council of Elrond rules (`docs/coe-rules.md`).
 * {@link parseRules} turns the markdown into one {@link RuleEntry} per
 * `**id** text` rule; {@link searchRules} looks entries up by rule number or
 * by words.
 */

/** One numbered rule of the rulebook. */
export interface RuleEntry {
  /** Rule number from the leading bold token, e.g. `1.3.2`, `1.3.W1`, `g.hav.3`. */
  id: string;
  /** The nearest preceding `## ` heading, e.g. `1. Getting Ready to Play`. */
  section: string;
  /** Alignment tag such as `HERO` (from a `**[HERO]**` marker), when present. */
  tag?: string;
  /** Paragraph text plus following lines, markdown kept, tag marker removed. */
  text: string;
}

const RULE_LINE = /^\*\*([0-9a-zA-Z.]+)\*\*\s/;
const TAG = /^\*\*\[([^\]]+)\]\*\*\s*/;

/** Parse the rules markdown. Text before the first `## ` heading is ignored. */
export function parseRules(markdown: string): RuleEntry[] {
  const entries: RuleEntry[] = [];
  let section: string | null = null;
  let current: { id: string; section: string; lines: string[] } | null = null;

  const flush = (): void => {
    if (!current) return;
    let text = current.lines.join('\n').trim();
    let tag: string | undefined;
    const m = TAG.exec(text);
    if (m) {
      tag = m[1];
      text = text.slice(m[0].length).trim();
    }
    entries.push({ id: current.id, section: current.section, ...(tag ? { tag } : {}), text });
    current = null;
  };

  for (const line of markdown.split(/\r?\n/)) {
    const heading = /^(#{1,6})\s+(.*\S)\s*$/.exec(line);
    if (heading) {
      flush();
      if (heading[1] === '##') section = heading[2];
      continue;
    }
    if (section === null) continue;
    const rule = RULE_LINE.exec(line);
    if (rule) {
      flush();
      current = { id: rule[1], section, lines: [line.slice(rule[0].length)] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  flush();
  return entries.filter(e => e.text.length > 0);
}

/**
 * Search the rules. A rule-number query (letters/digits with a dot) returns the
 * exact id first, then ids below it. Otherwise every word must occur
 * (case-insensitively) in the text or section; entries rank by how many words
 * occur in the id or the first 80 characters, then by document order.
 */
export function searchRules(entries: readonly RuleEntry[], query: string, limit = 50): RuleEntry[] {
  const q = query.trim();
  if (!q) return [];
  if (/^[0-9a-z.]+$/i.test(q) && q.includes('.')) {
    const lower = q.toLowerCase();
    const exact = entries.filter(e => e.id.toLowerCase() === lower);
    const below = entries.filter(e => e.id.toLowerCase().startsWith(lower + '.'));
    return [...exact, ...below].slice(0, limit);
  }
  const words = q.toLowerCase().split(/\s+/);
  const scored: { entry: RuleEntry; score: number; index: number }[] = [];
  entries.forEach((entry, index) => {
    const text = entry.text.toLowerCase();
    const section = entry.section.toLowerCase();
    if (!words.every(w => text.includes(w) || section.includes(w))) return;
    const head = `${entry.id} ${text.slice(0, 80)}`.toLowerCase();
    scored.push({ entry, score: words.filter(w => head.includes(w)).length, index });
  });
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, limit).map(s => s.entry);
}
