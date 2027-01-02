/**
 * @module markdown
 *
 * Minimal Markdown-to-HTML renderer for displaying mail message bodies.
 * Supports headings, bold, italic, inline code, code blocks, images,
 * links, unordered/ordered lists, tables, and paragraphs. Output is sanitized to
 * prevent XSS — no raw HTML passes through.
 */

import { escapeHtml } from './html-utils.js';

/** URL schemes a rendered link or image may use. */
const SAFE_SCHEMES = new Set(['http', 'https', 'mailto']);

/**
 * Check a link or image URL written in Markdown and return the URL to put
 * into the `href`/`src` attribute, or `null` when it must not be used.
 *
 * Accepted are `http:`, `https:` and `mailto:` URLs (scheme matched
 * case-insensitively) and scheme-less relative URLs: those starting with
 * `/`, `#` or `?`, or with a path character and no `:` before the first `/`.
 * Everything else (`javascript:`, `data:`, `vbscript:`, ...) is refused.
 *
 * Browsers ignore ASCII whitespace and control characters inside a scheme
 * (`java\tscript:` runs as `javascript:`), so they are stripped before the
 * scheme is matched, and a URL containing non-whitespace control characters
 * is refused outright.
 */
export function safeUrl(raw: string): string | null {
  // eslint-disable-next-line no-control-regex -- control characters are what is being refused
  if (/[\u0000-\u0008\u000B\u000E-\u001F\u007F]/.test(raw)) return null;
  // eslint-disable-next-line no-control-regex -- strips ASCII whitespace and controls
  const url = raw.replace(/[\u0000-\u0020\u007F]/g, '');
  if (url === '') return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  if (scheme) return SAFE_SCHEMES.has(scheme[1].toLowerCase()) ? url : null;
  if (/^[/#?]/.test(url)) return url;
  if (!/^[A-Za-z0-9._~!$&'()*+,;=%@-]/.test(url)) return null;
  const slash = url.indexOf('/');
  const beforeSlash = slash === -1 ? url : url.slice(0, slash);
  return beforeSlash.includes(':') ? null : url;
}

/** Where inline markdown is being rendered. */
interface InlineContext {
  /** Inside a link's text: no further links, images or auto-links. */
  readonly inLink: boolean;
}

const TOP: InlineContext = { inLink: false };
const IN_LINK: InlineContext = { inLink: true };

const IMAGE = /^!\[([^\]]*)\]\(([^)\s]+)\)/;
const LINK = /^\[([^\]]+)\]\(([^)\s]+)\)/;
const BARE_URL = /^https?:\/\/[^\s<]+/;

/** An anchor to `url` (already checked) around the rendered `inner` HTML. */
function anchor(url: string, inner: string): string {
  return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener">${inner}</a>`;
}

/**
 * Render the text of an inline code span: escaped, with bare URLs still
 * auto-linked (outside link text), but no other formatting.
 */
function renderCode(text: string, ctx: InlineContext): string {
  if (ctx.inLink) return escapeHtml(text);
  let out = '';
  let plain = '';
  let i = 0;
  while (i < text.length) {
    const m = (text[i] === 'h') ? BARE_URL.exec(text.slice(i)) : null;
    if (m) {
      out += escapeHtml(plain) + anchor(m[0], escapeHtml(m[0]));
      plain = '';
      i += m[0].length;
    } else {
      plain += text[i];
      i++;
    }
  }
  return out + escapeHtml(plain);
}

/**
 * Render inline markdown (code, images, links, bare URLs, bold, italic)
 * within a line.
 *
 * The raw text is tokenised left to right and every piece is escaped as it
 * is emitted, so no rule ever runs over HTML another rule produced: a URL
 * can never capture generated tags, and attribute values are always built
 * from the raw URL through `escapeHtml`, after `safeUrl` has approved it.
 */
function renderInline(text: string, ctx: InlineContext = TOP): string {
  let out = '';
  let plain = '';
  const flush = (): void => {
    out += escapeHtml(plain);
    plain = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    const rest = text.slice(i);

    // Inline code: `...` (contents not formatted further)
    if (ch === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        out += `<code>${renderCode(text.slice(i + 1, close), ctx)}</code>`;
        i = close + 1;
        continue;
      }
    }

    // Image: ![alt](url)
    if (ch === '!' && !ctx.inLink) {
      const m = IMAGE.exec(rest);
      if (m) {
        flush();
        const url = safeUrl(m[2]);
        out += url === null
          ? escapeHtml(m[1])
          : `<img src="${escapeHtml(url)}" alt="${escapeHtml(m[1])}" class="md-image">`;
        i += m[0].length;
        continue;
      }
    }

    // Link: [text](url), text may hold bold, italic or code but no links
    if (ch === '[' && !ctx.inLink) {
      const m = LINK.exec(rest);
      if (m) {
        flush();
        const inner = renderInline(m[1], IN_LINK);
        const url = safeUrl(m[2]);
        out += url === null ? inner : anchor(url, inner);
        i += m[0].length;
        continue;
      }
    }

    // Bare http(s) URL
    if (ch === 'h' && !ctx.inLink) {
      const m = BARE_URL.exec(rest);
      if (m) {
        flush();
        out += anchor(m[0], escapeHtml(m[0]));
        i += m[0].length;
        continue;
      }
    }

    if (ch === '*') {
      // Bold: **text**
      if (text[i + 1] === '*') {
        const close = text.indexOf('**', i + 3);
        if (close !== -1) {
          flush();
          out += `<strong>${renderInline(text.slice(i + 2, close), ctx)}</strong>`;
          i = close + 2;
          continue;
        }
      }
      // Italic: *text*
      const close = text.indexOf('*', i + 2);
      if (close !== -1) {
        flush();
        out += `<em>${renderInline(text.slice(i + 1, close), ctx)}</em>`;
        i = close + 1;
        continue;
      }
    }

    plain += ch;
    i++;
  }
  flush();
  return out;
}

/** Render a markdown string to sanitized HTML. */
export function renderMarkdown(source: string): string {
  const lines = source.split('\n');
  const html: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++; // skip closing ```
      html.push(`<pre><code>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      html.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i++;
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line)) {
      html.push('<ul>');
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        html.push(`<li>${renderInline(lines[i].replace(/^[-*]\s+/, ''))}</li>`);
        i++;
      }
      html.push('</ul>');
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      html.push('<ol>');
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        html.push(`<li>${renderInline(lines[i].replace(/^\d+\.\s+/, ''))}</li>`);
        i++;
      }
      html.push('</ol>');
      continue;
    }

    // Table
    if (line.includes('|') && line.trim().startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
        // Skip separator rows (e.g. |---|---|)
        if (cells.every(c => /^[-: ]+$/.test(c))) {
          i++;
          continue;
        }
        rows.push(cells);
        i++;
      }
      if (rows.length > 0) {
        const headerCells = rows[0].map(c => `<th>${renderInline(c)}</th>`).join('');
        const bodyRows = rows.slice(1).map(row =>
          `<tr>${row.map(c => `<td>${renderInline(c)}</td>`).join('')}</tr>`
        ).join('\n');
        html.push(`<table><thead><tr>${headerCells}</tr></thead><tbody>\n${bodyRows}\n</tbody></table>`);
      }
      continue;
    }

    // Blank line
    if (line.trim() === '') {
      i++;
      continue;
    }

    // Paragraph
    html.push(`<p>${renderInline(line)}</p>`);
    i++;
  }

  return html.join('\n');
}
