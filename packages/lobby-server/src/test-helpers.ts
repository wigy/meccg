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
 * Parses the small YAML subset used by `qa-runner.yml`: nested
 * two-space-indented maps, scalars, quoted strings and `[]`.
 */
export function parseSimpleYaml(text: string): { [key: string]: YamlValue } {
  const root: { [key: string]: YamlValue } = {};
  const stack: { indent: number; map: { [key: string]: YamlValue } }[] = [{ indent: -1, map: root }];
  for (const line of text.split('\n')) {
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
      parent[m[1]] = scalar(m[2]);
    }
  }
  return root;
}
