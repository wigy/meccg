/**
 * @module html-utils
 *
 * Small HTML helpers shared by the lobby browser UI modules.
 */

import type { PlayerGame } from '@meccg/shared';

/**
 * Escapes the HTML-significant characters `&`, `<`, `>`, `"` and `'` so that
 * untrusted text can be safely interpolated into element content and into
 * both double- and single-quoted attribute values.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Format an ISO datetime as a locale-friendly date + time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

/** Format a duration in seconds as `1h 04m` / `12m 30s` / `45s`. */
export function formatDuration(seconds: number | null): string {
  if (seconds == null) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  if (m > 0) return `${m}m ${String(s).padStart(2, '0')}s`;
  return `${s}s`;
}

/**
 * Fall back to an em dash for missing values; booleans render as `Yes` / `No`.
 */
export function orDash(value: string | number | boolean | null | undefined): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return value == null || value === '' ? '—' : String(value);
}

/**
 * How a completed game was decided, in words. Shared by the scoreboard
 * game list and the admin user detail so both pages read the same.
 */
export function formatWinReason(game: PlayerGame): string {
  if (game.result === 'draw') return 'Draw';
  if (game.winReason === 'one-ring') {
    return game.winCard ? `The One Ring (${game.winCard})` : 'The One Ring';
  }
  if (game.winReason === 'marshalling-points') return 'Marshalling points';
  if (game.winReason === 'concession') return 'Conceded';
  return orDash(game.winReason);
}
