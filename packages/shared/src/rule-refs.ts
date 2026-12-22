/**
 * @module rule-refs
 *
 * Extracts Council of Elrond rule references ("rule 10.16", "CoE 8.36") from
 * free text such as an action's non-viable reason or an engine log line, so
 * the UI can link each one to the Rules page.
 */

const RULE_REF = /\b(?:rules?|CoE)\s+([0-9]+(?:\.[0-9a-zA-Z]+)+)/gi;

/** Unique rule ids named in `text`, in order of first appearance. */
export function extractRuleRefs(text: string): string[] {
  const seen = new Set<string>();
  for (const m of text.matchAll(RULE_REF)) seen.add(m[1]);
  return [...seen];
}
