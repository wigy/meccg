/**
 * @module test-helpers
 * Shared helpers for lobby-server tests.
 */

/** A parsed YAML value: scalar, empty list, or nested map. */
export type YamlValue = string | number | YamlValue[] | { [key: string]: YamlValue };

function scalar(raw: string): YamlValue {
  const v = raw.trim();
  if (v === '[]') return [];
  if (/^".*"$/.test(v)) return v.slice(1, -1);
  if (/^-?\d+$/.test(v)) return Number(v);
  return v;
}

/**
 * Parses the small YAML subset used by `shipwerk.yml`: nested
 * two-space-indented maps, scalars, quoted strings and `[]`. The text of a
 * `|` block (the project's icon) is skipped.
 */
export function parseSimpleYaml(text: string): { [key: string]: YamlValue } {
  const root: { [key: string]: YamlValue } = {};
  const stack: { indent: number; map: { [key: string]: YamlValue } }[] = [{ indent: -1, map: root }];
  let block = -1; // indent of the key whose `|` block is being skipped to its end
  for (const line of text.split('\n')) {
    if (block >= 0 && (!line.trim() || line.length - line.trimStart().length > block)) continue;
    block = -1;
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line.trim());
    if (!m) throw new Error(`Unsupported YAML line: ${line}`);
    while (stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1].map;
    if (m[2] === '') {
      const child: { [key: string]: YamlValue } = {};
      parent[m[1]] = child;
      stack.push({ indent, map: child });
    } else {
      if (m[2] === '|') block = indent;
      parent[m[1]] = scalar(m[2]);
    }
  }
  return root;
}
